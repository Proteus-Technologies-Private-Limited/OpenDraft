/**
 * A project's Rename Across Scripts…: a character or a location renamed in
 * every script of the project (utils/projectRename), each change previewed
 * first. Each script is ticked as a whole; its list of changes opens for
 * choosing them one by one. Cues and scene headings are chosen to start with;
 * other mentions are listed for the writer to choose, as in a script's own
 * Rename Character.
 *
 * The scripts are those of the moment the dialog opened, and the ticks stay
 * as the writer left them while the project list refreshes behind it. Each
 * script is read again just before it is changed: one that changed in
 * between, or is open in an editor, is left alone and named, rather than
 * overwritten. Live scripts are left out — their text is the collaboration
 * session's, renamed there. Where the project keeps versions, it is checked
 * in first, so the rename can be undone from Versions.
 *
 * After a rename that left some scripts alone, the dialog stays open on what
 * is left: the renamed scripts drop out of it, and one that changed is shown
 * as it is now, so Rename can simply be clicked again.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import type { LocationEntry, ScriptMeta, ScriptResponse } from '../services/api';
import { characterKey } from '../utils/nodeText';
import { locationNamed, normalizeLocationName } from '../utils/locationData';
import { readRevisionState } from '../utils/revisionState';
import {
  applyRenameChanges, characterDetailChanges, findRenameChanges, locationRenamePatch, namesInScript, remainingAfterRename, renamesCharacterData, renameVersionId,
  type RenameChange, type RenameKind,
} from '../utils/projectRename';

interface Props {
  scripts: ScriptMeta[];
  readScript: (scriptId: string) => Promise<ScriptResponse>;
  saveScript: (scriptId: string, content: Record<string, unknown>) => Promise<unknown>;
  locations: {
    list: () => Promise<LocationEntry[]>;
    update: (id: string, patch: Partial<LocationEntry>) => Promise<unknown>;
  };
  /** Rename the character in the Story Bible entries the project's scripts share. */
  renameInBible: (from: string, to: string) => Promise<void>;
  /** Scripts whose text is a live session's, and so not renamed here. */
  isLive: (script: ScriptMeta) => boolean;
  /** Whether a script is open in an editor, here or in another window. */
  isOpen: (scriptId: string) => Promise<boolean>;
  /**
   * Check the project in, so the rename can be undone from Versions. Absent
   * where the project's versions are not kept with its scripts.
   */
  checkin?: (message: string) => Promise<unknown>;
  onRenamed: () => void;
  onClose: () => void;
}

interface Loaded {
  meta: ScriptMeta;
  content: Record<string, unknown>;
}

const keyOf = (scriptId: string, change: RenameChange) => `${scriptId}|${change.id}`;

const ProjectRenameDialog: React.FC<Props> = ({ scripts: opened, readScript, saveScript, locations, renameInBible, isLive, isOpen, checkin, onRenamed, onClose }) => {
  const { t } = useTranslation(['projects', 'tools', 'story', 'common']);
  // The scripts as they were when the dialog opened: a refresh of the project
  // list must not read them again and lose the writer's ticks.
  const [scripts] = useState(opened);
  const [loaded, setLoaded] = useState<Loaded[] | null>(null);
  const [records, setRecords] = useState<LocationEntry[]>([]);
  const [done, setDone] = useState(0);
  const [unread, setUnread] = useState<string[]>([]);
  const [kind, setKind] = useState<RenameKind>('character');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  // The writer's own ticks, by change; anything not ticked by hand follows its kind.
  const [ticks, setTicks] = useState<Map<string, boolean>>(new Map());
  // The rename already kept in Versions. Rename clicked again for what an
  // earlier click left alone needs no second version: the first one holds the
  // project from before either click, and a second would hold it half renamed
  // under the same name.
  const versionedRename = useRef<string | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const editable = useMemo(() => scripts.filter((s) => !isLive(s)), [scripts, isLive]);
  const live = scripts.filter((s) => isLive(s)).map((s) => s.title);

  useEffect(() => {
    locations.list().then(setRecords, (err) => console.error('[rename] could not read the Location Database', err));
    // Read once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A different name to rename starts its choices afresh.
  useEffect(() => {
    setTicks(new Map());
    setSkipped(new Set());
  }, [kind, from]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const read: Loaded[] = [];
      const failed: string[] = [];
      for (const [i, meta] of editable.entries()) {
        try {
          const response = await readScript(meta.id);
          read.push({ meta, content: (response.content ?? { type: 'doc', content: [] }) as Record<string, unknown> });
        } catch (err) {
          console.error('[rename] could not read', meta.title, err);
          failed.push(meta.title);
        }
        if (cancelled) return;
        setDone(i + 1);
      }
      setUnread(failed);
      setLoaded(read);
    })();
    return () => { cancelled = true; };
  }, [editable, readScript]);

  const names = useMemo(() => {
    const characters = new Set<string>();
    const places = new Set<string>();
    for (const script of loaded ?? []) {
      const found = namesInScript(script.content);
      found.characters.forEach((n) => characters.add(n));
      found.locations.forEach((n) => places.add(n));
    }
    return { character: [...characters].sort(), location: [...places].sort() };
  }, [loaded]);

  const target = to.trim().replace(/\s+/g, ' ');
  const normalize = (name: string) => (kind === 'character' ? characterKey(name) : normalizeLocationName(name));
  const error = !target
    ? t('tools:renameCharacter.enterName')
    : kind === 'character' && /[()]/.test(target) ? t('tools:renameCharacter.noExtensions') : null;
  const unchanged = !!target && normalize(target) === normalize(from);

  const preview = useMemo(() => (loaded && from.trim() && target && !error
    ? loaded
      .map((script) => ({
        script,
        changes: findRenameChanges(script.content, kind, from, target),
        details: kind === 'character' ? characterDetailChanges(script.content, from, target) : 0,
        revision: readRevisionState(script.content).revisionMode,
      }))
      .filter((s) => s.changes.length > 0 || s.details > 0)
    : []), [loaded, from, target, error, kind]);

  // Cues and headings are chosen to start with; mentions are the writer's to choose.
  const ticked = (scriptId: string, change: RenameChange) => ticks.get(keyOf(scriptId, change)) ?? change.kind !== 'mention';
  const chosenIn = (scriptId: string, changes: RenameChange[]) =>
    new Set(skipped.has(scriptId) ? [] : changes.filter((c) => ticked(scriptId, c)).map((c) => c.id));
  const plan = preview.map((item) => {
    const chosen = chosenIn(item.script.meta.id, item.changes);
    const details = !skipped.has(item.script.meta.id) && item.details > 0 && renamesCharacterData(item.changes, chosen);
    return { ...item, chosen, keepsDetails: item.details > 0 && !skipped.has(item.script.meta.id) && !details, changing: chosen.size > 0 || details };
  });
  const chosenCount = plan.reduce((n, p) => n + p.chosen.size, 0);
  const changingScripts = plan.filter((p) => p.changing).length;

  const setTick = (keys: string[], value: boolean) => setTicks((prev) => {
    const next = new Map(prev);
    keys.forEach((key) => next.set(key, value));
    return next;
  });
  const toggleScript = (scriptId: string) => setSkipped((prev) => {
    const next = new Set(prev);
    if (next.has(scriptId)) next.delete(scriptId);
    else next.add(scriptId);
    return next;
  });
  const mentions = preview.flatMap(({ script, changes }) => changes.filter((c) => c.kind === 'mention').map((c) => keyOf(script.meta.id, c)));
  const mergeInto = kind === 'character' && !!target && normalize(target) !== normalize(from) && names.character.includes(normalize(target));
  const mergeLocation = kind === 'location' && !!target && normalize(target) !== normalize(from) && !!locationNamed(records, target);

  const rename = async () => {
    if (!loaded || error) return;
    setBusy(true);
    const renamed: string[] = [];
    const renamedIds = new Set<string>();
    // A script that changed since it was read, as it is now.
    const refreshed = new Map<string, Record<string, unknown>>();
    const moved: string[] = [];
    const open: string[] = [];
    const failed: string[] = [];
    let places = 0;
    try {
      // What each script becomes, checked before anything is written.
      const writes: Array<{ meta: ScriptMeta; content: Record<string, unknown>; changed: number }> = [];
      for (const { script, chosen, changing } of plan) {
        if (!changing) continue;
        const result = applyRenameChanges(script.content, kind, from, target, chosen);
        if (!result.changed) continue;
        try {
          // An open editor would save its own copy over the rename.
          if (await isOpen(script.meta.id)) {
            open.push(script.meta.title);
            continue;
          }
          // Read again: a script changed since the preview is not overwritten.
          const fresh = await readScript(script.meta.id);
          if (JSON.stringify(fresh.content ?? {}) !== JSON.stringify(script.content)) {
            moved.push(script.meta.title);
            refreshed.set(script.meta.id, (fresh.content ?? { type: 'doc', content: [] }) as Record<string, unknown>);
            continue;
          }
          writes.push({ meta: script.meta, content: result.content, changed: result.changed });
        } catch (err) {
          console.error('[rename] could not check', script.meta.title, err);
          failed.push(script.meta.title);
        }
      }
      const renameId = renameVersionId(kind, from, target);
      let versioned = versionedRename.current === renameId;
      if (writes.length && checkin && !versioned) {
        try {
          await checkin(t('projectRename.versionMessage', { from: normalize(from), to: normalize(target) }));
          versioned = true;
          versionedRename.current = renameId;
        } catch (err) {
          // Storage that keeps no versions refuses; the rename goes ahead.
          console.warn('[rename] no version recorded before renaming', err);
        }
      }
      for (const write of writes) {
        try {
          await saveScript(write.meta.id, write.content);
          renamed.push(write.meta.title);
          renamedIds.add(write.meta.id);
          places += write.changed;
        } catch (err) {
          console.error('[rename] could not save', write.meta.title, err);
          failed.push(write.meta.title);
        }
      }
      if (kind === 'location' && renamed.length) {
        try {
          const patch = locationRenamePatch(await locations.list(), from, target);
          if (patch) await locations.update(patch.id, patch.patch);
        } catch (err) {
          console.error('[rename] could not update the Location Database', err);
          showToast(t('projectRename.locationsFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
        }
      }
      // The shared entries follow once no script is left with the old name.
      const everywhere = !live.length && !unread.length && !moved.length && !open.length && !failed.length
        && plan.every((p) => p.changing && !p.keepsDetails);
      if (kind === 'character' && renamed.length && everywhere) {
        try {
          await renameInBible(from, target);
        } catch (err) {
          console.error('[rename] could not update the shared Story Bible', err);
          showToast(t('story:storyBible.series.saveFailed'), 'error');
        }
      }
      if (renamed.length) {
        onRenamed();
        showToast(t(versioned ? 'projectRename.doneVersioned' : 'projectRename.done', { scripts: renamed.length, places }), 'success');
      }
      if (moved.length) showToast(t('projectRename.changedSince', { titles: moved.join(', ') }), 'error');
      if (open.length) showToast(t('projectRename.openElsewhere', { titles: open.join(', ') }), 'error');
      if (failed.length) showToast(t('projectRename.failed', { titles: failed.join(', ') }), 'error');
      if (!moved.length && !open.length && !failed.length) {
        onClose();
        return;
      }
      // Staying open on what is left, so Rename can be clicked again.
      const left = remainingAfterRename(loaded, ticks, renamedIds, refreshed);
      setLoaded(left.scripts);
      setTicks(left.ticks);
    } finally {
      setBusy(false);
    }
  };

  const kindLabel = (change: RenameChange) => t(`projectRename.kind.${change.kind}`);
  const snippet = (change: RenameChange) => {
    const before = change.context.slice(Math.max(0, change.contextOffset - 40), change.contextOffset);
    const after = change.context.slice(change.contextOffset + change.text.length, change.contextOffset + change.text.length + 40);
    return (
      <span className="project-rename-context">
        {change.contextOffset > 40 ? '…' : ''}{before}
        <del>{change.text}</del><ins>{change.replacement}</ins>
        {after}{change.contextOffset + change.text.length + 40 < change.context.length ? '…' : ''}
      </span>
    );
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={() => { if (!busy) onClose(); }}>
      <div
        className="dialog-box project-rename-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-rename-title"
      >
        <div className="dialog-header" id="project-rename-title">{t('projectRename.title')}</div>
        <div className="dialog-body project-rename-body">
          <p className="project-rename-intro">{t('projectRename.intro')}</p>
          {!loaded ? (
            <p className="project-rename-note" role="status">{t('projectRename.loading', { done, total: editable.length })}</p>
          ) : (
            <>
              <fieldset className="project-rename-kind">
                <legend>{t('projectRename.what')}</legend>
                {(['character', 'location'] as RenameKind[]).map((k) => (
                  <label key={k}>
                    <input type="radio" name="project-rename-kind" checked={kind === k} disabled={busy}
                      onChange={() => { setKind(k); setFrom(''); }} />
                    {t(`projectRename.${k}`)}
                  </label>
                ))}
              </fieldset>
              <div className="props-grid">
                <div className="props-field">
                  <label className="props-label" htmlFor="project-rename-from">{t('projectRename.from')}</label>
                  <input id="project-rename-from" className="props-input" list="project-rename-names" value={from}
                    disabled={busy} onChange={(e) => setFrom(e.target.value)} />
                  <datalist id="project-rename-names">
                    {names[kind].map((n) => <option key={n} value={n} />)}
                  </datalist>
                </div>
                <div className="props-field">
                  <label className="props-label" htmlFor="project-rename-to">{t('projectRename.to')}</label>
                  <input id="project-rename-to" className="props-input" value={to} disabled={busy} onChange={(e) => setTo(e.target.value)} />
                </div>
              </div>
              {from.trim() && to && error && <p className="project-rename-note" role="alert">{error}</p>}
              {mergeInto && <p className="project-rename-note">{t('tools:renameCharacter.merge', { target: normalize(target), name: normalize(from) })}</p>}
              {mergeLocation && <p className="project-rename-note">{t('projectRename.locationMerge', { target: normalize(target), name: normalize(from) })}</p>}
              {kind === 'character' && from.trim() && target && !error && <p className="project-rename-note">{t('tools:renameCharacter.summary.moves')}</p>}
              {from.trim() && target && !error && (preview.length === 0 ? (
                <p className="project-rename-note">{t('projectRename.none')}</p>
              ) : (
                <>
                  <div className="project-rename-summary">
                    <span>{t('projectRename.summary', { scripts: changingScripts, chosen: chosenCount })}</span>
                    {mentions.length > 0 && (
                      <span className="story-export-all">
                        <button type="button" disabled={busy} onClick={() => setTick(mentions, true)}>{t('projectRename.allMentions')}</button>
                        <button type="button" disabled={busy} onClick={() => setTick(mentions, false)}>{t('projectRename.noMentions')}</button>
                      </span>
                    )}
                  </div>
                  <div className="project-rename-preview" aria-label={t('tools:renameCharacter.mentionsLabel')}>
                    {plan.map(({ script, changes, chosen, keepsDetails, details, revision }) => {
                      const included = !skipped.has(script.meta.id);
                      return (
                        <section key={script.meta.id}>
                          <label className="project-rename-script">
                            <input type="checkbox" checked={included} disabled={busy} onChange={() => toggleScript(script.meta.id)} />
                            <span className="project-rename-script-title">{script.meta.title}</span>
                            {changes.length > 0 && <span className="project-rename-script-count">{t('projectRename.scriptCount', { chosen: chosen.size, total: changes.length })}</span>}
                          </label>
                          {included && changes.length === 0 && details > 0 && <p className="project-rename-script-note">{t('projectRename.detailsOnly')}</p>}
                          {included && keepsDetails && <p className="project-rename-script-note">{t('projectRename.detailsKept')}</p>}
                          {included && revision && changes.length > 0 && <p className="project-rename-script-note">{t('projectRename.revisionMarked')}</p>}
                          {included && changes.length > 0 && (
                            <details>
                              <summary>{t('projectRename.eachChange')}</summary>
                              <ul>
                                {changes.map((change) => {
                                  const key = keyOf(script.meta.id, change);
                                  return (
                                    <li key={key}>
                                      <label>
                                        <input type="checkbox" checked={ticked(script.meta.id, change)} disabled={busy}
                                          onChange={(e) => setTick([key], e.target.checked)} />
                                        <span className={`project-rename-kind-label project-rename-${change.kind}`}>{kindLabel(change)}</span>
                                        {snippet(change)}
                                      </label>
                                    </li>
                                  );
                                })}
                              </ul>
                            </details>
                          )}
                        </section>
                      );
                    })}
                  </div>
                </>
              ))}
              {live.length > 0 && <p className="project-rename-note">{t('projectRename.live', { titles: live.join(', ') })}</p>}
              {unread.length > 0 && <p className="project-rename-note">{t('projectRename.unread', { titles: unread.join(', ') })}</p>}
            </>
          )}
        </div>
        <div className="dialog-actions">
          <button onClick={onClose} disabled={busy}>{t('common:cancel')}</button>
          <button
            className="dialog-primary"
            onClick={() => { void rename(); }}
            disabled={busy || !loaded || !!error || !from.trim() || unchanged || changingScripts === 0}
          >
            {t('projectRename.apply')}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default ProjectRenameDialog;
