/**
 * A project's Rename Across Scripts…: a character or a location renamed in
 * every script of the project (utils/projectRename), each change previewed
 * first. Cues and scene headings are chosen to start with; other mentions are
 * listed for the writer to choose, as in a script's own Rename Character.
 *
 * Scripts are read when the dialog opens and read again just before they are
 * changed: one that changed in between (edited elsewhere) is left alone and
 * named, rather than overwritten. Live scripts are left out — their text is
 * the collaboration session's, renamed there.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import type { LocationEntry, ScriptMeta, ScriptResponse } from '../services/api';
import { characterKey } from '../utils/nodeText';
import { normalizeLocationName } from '../utils/locationData';
import {
  applyRenameChanges, findRenameChanges, locationRenamePatch, namesInScript, type RenameChange, type RenameKind,
} from '../utils/projectRename';

interface Props {
  scripts: ScriptMeta[];
  readScript: (scriptId: string) => Promise<ScriptResponse>;
  saveScript: (scriptId: string, content: Record<string, unknown>) => Promise<unknown>;
  locations: {
    list: () => Promise<LocationEntry[]>;
    update: (id: string, patch: Partial<LocationEntry>) => Promise<unknown>;
  };
  /** Scripts whose text is a live session's, and so not renamed here. */
  isLive: (script: ScriptMeta) => boolean;
  onRenamed: () => void;
  onClose: () => void;
}

interface Loaded {
  meta: ScriptMeta;
  content: Record<string, unknown>;
}

const keyOf = (scriptId: string, change: RenameChange) => `${scriptId}|${change.id}`;

const ProjectRenameDialog: React.FC<Props> = ({ scripts, readScript, saveScript, locations, isLive, onRenamed, onClose }) => {
  const { t } = useTranslation(['projects', 'tools', 'common']);
  const [loaded, setLoaded] = useState<Loaded[] | null>(null);
  const [done, setDone] = useState(0);
  const [unread, setUnread] = useState<string[]>([]);
  const [kind, setKind] = useState<RenameKind>('character');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const editable = useMemo(() => scripts.filter((s) => !isLive(s)), [scripts, isLive]);
  const live = scripts.filter((s) => isLive(s)).map((s) => s.title);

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
      .map((script) => ({ script, changes: findRenameChanges(script.content, kind, from, target) }))
      .filter((s) => s.changes.length > 0)
    : []), [loaded, from, target, error, kind]);

  // Cues and headings are chosen to start with; mentions are the writer's to choose.
  useEffect(() => {
    setChosen(new Set(preview.flatMap(({ script, changes }) =>
      changes.filter((c) => c.kind !== 'mention').map((c) => keyOf(script.meta.id, c)))));
  }, [preview]);

  const mentions = preview.flatMap(({ script, changes }) => changes.filter((c) => c.kind === 'mention').map((c) => keyOf(script.meta.id, c)));
  const toggle = (key: string) => setChosen((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });
  const mergeInto = kind === 'character' && !!target && normalize(target) !== normalize(from) && names.character.includes(normalize(target));

  const rename = async () => {
    if (!loaded || error) return;
    setBusy(true);
    const renamed: string[] = [];
    const moved: string[] = [];
    const failed: string[] = [];
    let places = 0;
    try {
      for (const script of loaded) {
        const ids = new Set(findRenameChanges(script.content, kind, from, target)
          .filter((c) => chosen.has(keyOf(script.meta.id, c))).map((c) => c.id));
        const result = applyRenameChanges(script.content, kind, from, target, ids);
        if (!result.changed) continue;
        try {
          // Read again: a script changed since the preview is not overwritten.
          const fresh = await readScript(script.meta.id);
          if (JSON.stringify(fresh.content ?? {}) !== JSON.stringify(script.content)) {
            moved.push(script.meta.title);
            continue;
          }
          await saveScript(script.meta.id, result.content);
          renamed.push(script.meta.title);
          places += result.changed;
        } catch (err) {
          console.error('[rename] could not save', script.meta.title, err);
          failed.push(script.meta.title);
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
      if (renamed.length) {
        onRenamed();
        showToast(t('projectRename.done', { scripts: renamed.length, places }), 'success');
      }
      if (moved.length) showToast(t('projectRename.changedSince', { titles: moved.join(', ') }), 'error');
      if (failed.length) showToast(t('projectRename.failed', { titles: failed.join(', ') }), 'error');
      if (!moved.length && !failed.length) onClose();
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
              {kind === 'character' && from.trim() && target && !error && <p className="project-rename-note">{t('tools:renameCharacter.summary.moves')}</p>}
              {from.trim() && target && !error && (preview.length === 0 ? (
                <p className="project-rename-note">{t('projectRename.none')}</p>
              ) : (
                <>
                  <div className="project-rename-summary">
                    <span>{t('projectRename.summary', { scripts: preview.length, chosen: chosen.size })}</span>
                    {mentions.length > 0 && (
                      <span className="story-export-all">
                        <button type="button" disabled={busy} onClick={() => setChosen((prev) => new Set([...prev, ...mentions]))}>{t('projectRename.allMentions')}</button>
                        <button type="button" disabled={busy} onClick={() => setChosen((prev) => new Set([...prev].filter((k) => !mentions.includes(k))))}>{t('projectRename.noMentions')}</button>
                      </span>
                    )}
                  </div>
                  <div className="project-rename-preview" aria-label={t('tools:renameCharacter.mentionsLabel')}>
                    {preview.map(({ script, changes }) => (
                      <section key={script.meta.id}>
                        <h4>{script.meta.title}</h4>
                        <ul>
                          {changes.map((change) => {
                            const key = keyOf(script.meta.id, change);
                            return (
                              <li key={key}>
                                <label>
                                  <input type="checkbox" checked={chosen.has(key)} disabled={busy} onChange={() => toggle(key)} />
                                  <span className={`project-rename-kind-label project-rename-${change.kind}`}>{kindLabel(change)}</span>
                                  {snippet(change)}
                                </label>
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    ))}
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
            disabled={busy || !loaded || !!error || !from.trim() || unchanged || chosen.size === 0}
          >
            {t('projectRename.apply')}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default ProjectRenameDialog;
