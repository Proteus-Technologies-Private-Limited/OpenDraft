/**
 * Tools → Story Bible…
 *
 * The world of the script beyond its characters, by category (props, places,
 * cultures, magic, history, or the writer's own): each entry has a
 * description, its category's details, links to other entries and to
 * characters, who knows it, and the scenes that name it (utils/storyBible); a
 * story question also has a working answer to lock and the scenes that show it.
 * An entry is kept with the script, so it is saved, exported and shared with
 * it, or with the project, for every script in it (utils/seriesBible).
 *
 * Opened from a project (`series`) there is no script: only the shared
 * entries show, read against all of the project's scripts.
 */
import React, { useEffect, useMemo, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { FaLayerGroup, FaLock, FaPlus, FaTimes, FaTrashAlt } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import StoryBibleKnowledge from './StoryBibleKnowledge';
import StoryBibleQuestion from './StoryBibleQuestion';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { useProjectStore } from '../stores/projectStore';
import { useSeriesBibleStore } from '../stores/seriesBibleStore';
import { useSuggestModeStore } from '../stores/suggestModeStore';
import { useOpenScripts, useOwnProject, useSeriesBible } from '../hooks/useSeriesBible';
import { docJSON } from '../hooks/useEditorTransactions';
import { pluginRegistry } from '../plugins/registry';
import { moveBibleEntry } from '../services/moveBibleEntry';
import { StoryBibleUnsupportedError } from '../services/projectApi';
import { confirmAction } from '../utils/confirmAction';
import { ensureSceneUid } from '../utils/beatScenes';
import { characterKey, topLevelPos } from '../utils/nodeText';
import { allEntries, setLinkedAcross, setLinkNoteAcross, type BibleLists } from '../utils/seriesBible';
import type { KnowledgeScene, KnowledgeScript } from '../utils/storyKnowledge';
import { goToPosition } from '../utils/storyPanels';
import {
  BIBLE_KINDS, STORY_BIBLE_KEY, characterNoteKey, entryContains, entryFields, groupEntries, linkNote, newBibleEntry, ownCategories,
  putEntry, readStoryBible, relatedEntries, removeEntry, scenesNaming, storyBibleValue, withCategory, withDetail, withLinkNote,
  withoutCharacter, type BibleEntry, type BibleKind, type MentionScene,
} from '../utils/storyBible';

/** The project's scripts, read, for its Story Bible opened outside any of them. */
export interface SeriesSource {
  project: { id: string; shared?: unknown };
  scripts: Array<KnowledgeScript & { id: string }>;
  characters: string[];
  scenesNaming: (name: string) => Array<{ title: string; scenes: MentionScene[] }>;
}

interface Props {
  editor: Editor | null;
  isCollabGuest?: boolean;
  series?: SeriesSource;
  /** Save the open script; resolves to whether it was. */
  onSave?: () => Promise<boolean>;
  onClose: () => void;
  /** The entry to open on; the first one when not given. */
  initialId?: string;
}

const NO_ENTRIES: BibleEntry[] = [];
const readScriptBible = () => readStoryBible(usePluginDataStore.getState().data[STORY_BIBLE_KEY]);

const StoryBibleDialog: React.FC<Props> = ({ editor, isCollabGuest = false, series, onSave, onClose, initialId }) => {
  const { t } = useTranslation(['story', 'common']);
  const raw = usePluginDataStore((s) => s.data[STORY_BIBLE_KEY]);
  const scriptEntries = useMemo(() => (series ? NO_ENTRIES : readStoryBible(raw)), [raw, series]);
  const ownProject = useOwnProject(isCollabGuest);
  const shared = useSeriesBible(series ? series.project : ownProject);
  const sharedEntries = shared?.entries ?? NO_ENTRIES;
  const entries = useMemo(() => allEntries({ script: scriptEntries, series: sharedEntries }), [scriptEntries, sharedEntries]);
  const profiles = useEditorStore((s) => s.characterProfiles);
  const speaking = useEditorStore((s) => s.characters);
  const [selectedId, setSelectedId] = useState<string | null>(initialId ?? null);
  const [query, setQuery] = useState('');
  const [version, setVersion] = useState(0);
  const suggesting = useSuggestModeStore((s) => s.suggesting) && !series;
  const readOnly = !!editor && !editor.isEditable;
  const scriptEditable = !readOnly && !suggesting && !series;
  const sharedEditable = !!shared?.editable && shared.status === 'ready' && !readOnly && !suggesting;
  const selected = entries.find((e) => e.id === selectedId) ?? entries[0] ?? null;
  const isShared = (id: string | undefined) => !!id && sharedEntries.some((e) => e.id === id);
  const inSeries = isShared(selected?.id);
  const editable = inSeries ? sharedEditable : scriptEditable;

  useEffect(() => {
    if (!editor) return;
    const bump = () => setVersion((v) => v + 1);
    editor.on('update', bump);
    return () => { editor.off('update', bump); };
  }, [editor]);

  // Read the list afresh for every change: a field's blur saves just before
  // the click that caused it, and that click must not undo it. False when the
  // change could not be made.
  const changeScript = (edit: (list: BibleEntry[]) => BibleEntry[]): boolean => {
    if (series || (editor && !editor.isEditable) || useSuggestModeStore.getState().suggesting) return false;
    const before = readScriptBible();
    const next = edit(before);
    if (JSON.stringify(next) === JSON.stringify(before)) return true;
    try {
      pluginRegistry.setDocumentData(STORY_BIBLE_KEY, storyBibleValue(next));
      return true;
    } catch (err) {
      console.error('[StoryBible] could not save', err);
      showToast(t('storyBible.saveFailed'), 'error');
      return false;
    }
  };
  /** Resolves to whether the change was saved. */
  const changeSeries = async (edit: (list: BibleEntry[]) => BibleEntry[]): Promise<boolean> => {
    if (!shared || !sharedEditable) return false;
    const before = useSeriesBibleStore.getState().entries;
    if (JSON.stringify(edit(before)) === JSON.stringify(before)) return true;
    try {
      await useSeriesBibleStore.getState().change(shared.projectId, edit);
      return true;
    } catch (err) {
      console.error('[StoryBible] could not save the shared entries', err);
      showToast(t(err instanceof StoryBibleUnsupportedError ? 'storyBible.series.unsupported' : 'storyBible.series.saveFailed'), 'error');
      return false;
    }
  };
  /** Change the list the selected entry is in. */
  const change = (edit: (list: BibleEntry[]) => BibleEntry[]) => {
    if (inSeries) void changeSeries(edit);
    else changeScript(edit);
  };
  /** Make a change to a link, which either list can hold. */
  const changeLink = (edit: (lists: BibleLists) => BibleLists) => {
    const script = readScriptBible();
    void changeSeries((list) => edit({ script: series ? [] : script, series: list }).series);
    changeScript((list) => edit({ script: list, series: useSeriesBibleStore.getState().entries }).script);
  };
  const move = (id: string, to: 'script' | 'series') => {
    if (!scriptEditable || !sharedEditable || !onSave) return;
    const { currentScriptId } = useProjectStore.getState();
    void moveBibleEntry(id, to, {
      script: { id: currentScriptId ?? undefined, title: useEditorStore.getState().documentTitle },
      isOpen: () => useProjectStore.getState().currentScriptId === currentScriptId,
      read: readScriptBible,
      change: changeScript,
      save: onSave,
    }, { read: () => useSeriesBibleStore.getState().entries, change: changeSeries });
  };
  const edit = (to: (entry: BibleEntry) => BibleEntry) => {
    if (!selected) return;
    const id = selected.id;
    change((list) => list.map((e) => (e.id === id ? to(e) : e)));
  };
  const update = (patch: Partial<BibleEntry>) => edit((e) => ({ ...e, ...patch }));
  const remove = async (entry: BibleEntry) => {
    // A shared one goes from scripts that are not on screen.
    if (inSeries && !(await confirmAction(t('storyBible.series.confirmDelete', { name: entry.name || t('storyBible.untitled') })))) return;
    change((list) => removeEntry(list, entry.id));
    setSelectedId(null);
  };
  const add = () => {
    const entry = newBibleEntry('', selected?.kind ?? 'item', selected?.category);
    // Beside the one that is open, or wherever a new one can be kept.
    if (sharedEditable && (inSeries || !scriptEditable)) void changeSeries((list) => putEntry(list, entry));
    else changeScript((list) => putEntry(list, entry));
    setSelectedId(entry.id);
    setQuery('');
  };

  const mentions = useMemo(
    () => (editor && selected?.name.trim() ? scenesNaming(editor.getJSON(), selected.name) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- version stands for the document
    [editor, selected?.name, version],
  );
  const seriesMentions = useMemo(() => (series && selected?.name.trim() ? series.scenesNaming(selected.name) : []), [series, selected?.name]);
  const doc = useMemo(
    () => (editor ? docJSON(editor.state.doc) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- version stands for the document
    [editor, version],
  );
  const open = useOpenScripts(doc, series ? null : shared?.projectId ?? null);
  const characters = useMemo(
    () => [...new Set([
      ...(series ? series.characters : [...profiles.map((p) => p.name), ...speaking, ...open.own.flatMap((o) => (o.scenes ?? []).flatMap((scene) => [...scene.speech.keys()]))]).map(characterKey),
      // Characters of other episodes, once a shared entry names them.
      ...sharedEntries.flatMap((e) => [...e.characters, ...(e.knownBy ?? []).map((k) => k.character)]),
    ].filter(Boolean))].sort(),
    [profiles, speaking, series, sharedEntries, open],
  );
  const knowledgeScripts = series ? series.scripts : inSeries ? open.series : open.own;
  const sceneUid = (scene: KnowledgeScene): string | null => {
    if (!editor) return scene.uid;
    const pos = topLevelPos(editor.state.doc, scene.nodeIndex);
    const given = pos === null ? null : ensureSceneUid(editor.state, pos);
    if (given?.tr) editor.view.dispatch(given.tr);
    return given?.uid ?? null;
  };
  const goTo = (nodeIndex: number) => {
    if (!editor) return;
    const pos = topLevelPos(editor.state.doc, nodeIndex);
    if (pos === null) return;
    onClose();
    goToPosition(editor, pos + 1);
  };

  const kindLabel = (kind: BibleKind) => t(`storyBible.kinds.${kind}`);
  const untitled = t('storyBible.untitled');
  const q = query.trim().toLocaleLowerCase();
  const shown = entries.filter((e) => !q || entryContains(e, q));
  const categories = ownCategories(entries);
  const related = selected ? relatedEntries(entries, selected.id) : [];
  const linkable = selected ? entries.filter((e) => e.id !== selected.id && !related.includes(e)) : [];
  // A question's answer has its own place, with the lock.
  const fields = selected ? entryFields(selected).filter((f) => selected.kind !== 'question' || f !== 'answer') : [];
  const freeCharacters = selected ? characters.filter((c) => !selected.characters.includes(c)) : [];

  const noteInput = (name: string, note: string, save: (note: string) => void) => (
    <input
      className="dialog-input"
      defaultValue={note}
      placeholder={t('storyBible.linkNote')}
      aria-label={t('storyBible.linkNoteFor', { name })}
      readOnly={!editable}
      onBlur={(e) => save(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box story-bible-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="story-bible-title"
      >
        <div className="dialog-header" id="story-bible-title">{t(series ? 'storyBible.series.title' : 'storyBible.title')}</div>
        <div className="dialog-body story-bible-body">
          <div className="story-bible-side">
            {readOnly && <p className="story-tool-note">{t('storyTools.readOnly')}</p>}
            {!readOnly && suggesting && <p className="story-tool-note">{t('storyTools.suggesting')}</p>}
            {shared?.status === 'failed' && <p className="story-tool-note">{t('storyBible.series.loadFailed')}</p>}
            {shared && !shared.editable && (series || sharedEntries.length > 0) && <p className="story-tool-note">{t('storyBible.series.ownerOnly')}</p>}
            <div className="story-bible-tools">
              <input
                className="dialog-input"
                type="search"
                value={query}
                placeholder={t('storyBible.search')}
                aria-label={t('storyBible.search')}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button type="button" className="dialog-btn" onClick={add} disabled={!scriptEditable && !sharedEditable}><FaPlus /> {t('storyBible.add')}</button>
            </div>
            {entries.length === 0 ? (
              <p className="reports-empty">{t(series ? 'storyBible.series.empty' : 'storyBible.empty')}</p>
            ) : (
              <ul className="reports-list story-bible-list" role="listbox" aria-label={t(series ? 'storyBible.series.title' : 'storyBible.title')}>
                {groupEntries(shown).flatMap((group) => [
                  <li key={`kind-${group.kind}-${group.category ?? ''}`} className="story-bible-kind" role="presentation">
                    {group.category ?? kindLabel(group.kind)}
                  </li>,
                  ...group.entries.map((e) => (
                    <li
                      key={e.id}
                      role="option"
                      aria-selected={e.id === selected?.id}
                      tabIndex={0}
                      className={e.id === selected?.id ? 'selected' : ''}
                      onClick={() => setSelectedId(e.id)}
                      onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setSelectedId(e.id); } }}
                    >
                      <span className="reports-list-label">
                        {e.name || untitled}
                        {!series && isShared(e.id) && <FaLayerGroup className="story-bible-shared" title={t('storyBible.series.shared')} aria-label={t('storyBible.series.shared')} />}
                        {e.kind === 'question' && e.answerLocked && <FaLock className="story-bible-shared" title={t('storyBible.question.locked')} aria-label={t('storyBible.question.locked')} />}
                      </span>
                      {e.description && <span className="reports-list-desc">{e.description}</span>}
                    </li>
                  )),
                ])}
              </ul>
            )}
          </div>
          {selected && (
            <div className="story-bible-entry" key={selected.id}>
              <div className="story-bible-row">
                <input
                  className="dialog-input story-bible-name"
                  defaultValue={selected.name}
                  placeholder={t('storyBible.name')}
                  aria-label={t('storyBible.name')}
                  autoFocus={!selected.name && editable}
                  readOnly={!editable}
                  onBlur={(e) => update({ name: e.target.value.trim() })}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                />
                <Select
                  value={selected.category ? `own:${selected.category}` : selected.kind}
                  disabled={!editable}
                  aria-label={t('storyBible.kind')}
                  onChange={(e) => {
                    const { value } = e.target;
                    edit((x) => (value.startsWith('own:') ? withCategory(x, 'other', value.slice(4)) : withCategory(x, value as BibleKind)));
                  }}
                >
                  {BIBLE_KINDS.map((kind) => <option key={kind} value={kind}>{kindLabel(kind)}</option>)}
                  {categories.length > 0 && (
                    <optgroup label={t('storyBible.ownCategories')}>
                      {categories.map((c) => <option key={c} value={`own:${c}`}>{c}</option>)}
                    </optgroup>
                  )}
                </Select>
                <button
                  type="button"
                  className="dialog-btn story-bible-delete"
                  title={t('storyBible.delete')}
                  aria-label={t('storyBible.delete')}
                  disabled={!editable}
                  onClick={() => { void remove(selected); }}
                >
                  <FaTrashAlt />
                </button>
              </div>
              {selected.kind === 'other' && (
                <div className="story-bible-fields">
                  <label>
                    <span>{t('storyBible.ownCategory')}</span>
                    <input
                      key={`category-${selected.category ?? ''}`}
                      className="dialog-input"
                      defaultValue={selected.category ?? ''}
                      readOnly={!editable}
                      onBlur={(e) => { const name = e.target.value; edit((x) => withCategory(x, 'other', name, categories.filter((c) => c !== x.category))); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                    />
                  </label>
                </div>
              )}
              {!series && shared && (
                <label className="story-bible-scope">
                  {t('storyBible.series.keepIn')}
                  <Select
                    value={inSeries ? 'series' : 'script'}
                    disabled={!scriptEditable || !sharedEditable}
                    onChange={(e) => move(selected.id, e.target.value as 'script' | 'series')}
                  >
                    <option value="script">{t('storyBible.series.thisScript')}</option>
                    <option value="series">{t('storyBible.series.wholeProject')}</option>
                  </Select>
                </label>
              )}
              <textarea
                className="dialog-input story-bible-description"
                defaultValue={selected.description}
                placeholder={t('storyBible.description')}
                aria-label={t('storyBible.description')}
                rows={6}
                readOnly={!editable}
                onBlur={(e) => update({ description: e.target.value })}
              />

              {selected.kind === 'question' && (
                <StoryBibleQuestion
                  entry={selected}
                  scripts={knowledgeScripts}
                  shared={inSeries}
                  editable={editable}
                  sceneUid={sceneUid}
                  onEdit={edit}
                  onGoTo={editor ? goTo : undefined}
                />
              )}

              {fields.length > 0 && (
                <div className="story-bible-fields">
                  {fields.map((field) => (
                    <label key={field}>
                      <span>{t(`storyBible.fields.${field}`)}</span>
                      <textarea
                        className="dialog-input story-bible-description"
                        defaultValue={selected.details?.[field] ?? ''}
                        rows={2}
                        readOnly={!editable}
                        onBlur={(e) => { const text = e.target.value; edit((x) => withDetail(x, field, text)); }}
                      />
                    </label>
                  ))}
                </div>
              )}

              <h3>{t('storyBible.links')}</h3>
              <div className="story-bible-links">
                {related.map((e) => (
                  <div key={e.id} className="story-bible-link">
                    <span className="story-bible-chip">
                      <button type="button" className="story-bible-chip-name" onClick={() => setSelectedId(e.id)}>{e.name || untitled}</button>
                      <button type="button" disabled={!editable} aria-label={t('storyBible.unlink', { name: e.name || untitled })} onClick={() => changeLink((lists) => setLinkedAcross(lists, selected.id, e.id, false))}><FaTimes /></button>
                    </span>
                    {noteInput(e.name || untitled, linkNote(entries, selected.id, e.id), (note) => changeLink((lists) => setLinkNoteAcross(lists, selected.id, e.id, note)))}
                  </div>
                ))}
                {selected.characters.map((c) => (
                  <div key={c} className="story-bible-link">
                    <span className="story-bible-chip is-character">
                      <span className="story-bible-chip-name">{c}</span>
                      <button type="button" disabled={!editable} aria-label={t('storyBible.unlink', { name: c })} onClick={() => edit((x) => withoutCharacter(x, c))}><FaTimes /></button>
                    </span>
                    {noteInput(c, selected.linkNotes?.[characterNoteKey(c)] ?? '', (note) => edit((x) => withLinkNote(x, characterNoteKey(c), note)))}
                  </div>
                ))}
                {editable && (linkable.length > 0 || freeCharacters.length > 0) && (
                  <Select
                    value=""
                    aria-label={t('storyBible.linkTo')}
                    onChange={(e) => {
                      const [kind, value] = [e.target.value.slice(0, 2), e.target.value.slice(2)];
                      if (kind === 'e:') changeLink((lists) => setLinkedAcross(lists, selected.id, value, true));
                      if (kind === 'c:') update({ characters: [...new Set([...selected.characters, value])] });
                    }}
                  >
                    <option value="">{t('storyBible.linkTo')}</option>
                    {linkable.length > 0 && (
                      <optgroup label={t('storyBible.entries')}>
                        {linkable.map((e) => <option key={e.id} value={`e:${e.id}`}>{e.name || untitled}</option>)}
                      </optgroup>
                    )}
                    {freeCharacters.length > 0 && (
                      <optgroup label={t('storyBible.characters')}>
                        {freeCharacters.map((c) => <option key={c} value={`c:${c}`}>{c}</option>)}
                      </optgroup>
                    )}
                  </Select>
                )}
              </div>

              <StoryBibleKnowledge
                entry={selected}
                scripts={knowledgeScripts}
                shared={inSeries}
                characters={characters}
                editable={editable}
                sceneUid={sceneUid}
                onChange={(knownBy) => update({ knownBy: knownBy.length ? knownBy : undefined })}
              />

              {/* A question is seldom in the script word for word. */}
              {(selected.kind !== 'question' || seriesMentions.length > 0 || mentions.length > 0) && (
                <>
                  <h3>{t('storyBible.appearsIn')}</h3>
                  {seriesMentions.map(({ title, scenes }, i) => (
                    <React.Fragment key={i}>
                      <h4>{title}</h4>
                      <ul className="story-bible-scenes">
                        {scenes.map((m) => <li key={m.nodeIndex}><span className="character-arcs-num">{m.number}</span> {m.heading}</li>)}
                      </ul>
                    </React.Fragment>
                  ))}
                  {seriesMentions.length > 0 ? null : mentions.length === 0 ? (
                    <p className="story-bible-none">{t('storyBible.notNamed')}</p>
                  ) : (
                    <ul className="story-bible-scenes">
                      {mentions.map((m) => (
                        <li key={m.nodeIndex}>
                          <button type="button" onClick={() => goTo(m.nodeIndex)}>
                            <span className="character-arcs-num">{m.number}</span> {m.heading}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="dialog-primary" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default StoryBibleDialog;
