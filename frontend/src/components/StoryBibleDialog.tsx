/**
 * Tools → Story Bible…
 *
 * The world of the script beyond its characters: props, places, rules,
 * groups and lore, each with a description, links to other entries and to
 * characters, and the scenes that name it (utils/storyBible). Kept with the
 * script, so it is saved, exported and shared with it.
 */
import React, { useEffect, useMemo, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { FaPlus, FaTimes, FaTrashAlt } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { useSuggestModeStore } from '../stores/suggestModeStore';
import { pluginRegistry } from '../plugins/registry';
import { characterKey, topLevelPos } from '../utils/nodeText';
import { goToPosition } from '../utils/storyPanels';
import {
  BIBLE_KINDS, STORY_BIBLE_KEY, newBibleEntry, putEntry, readStoryBible, relatedEntries, removeEntry, scenesNaming,
  setLinked, storyBibleValue, type BibleEntry, type BibleKind,
} from '../utils/storyBible';

interface Props {
  editor: Editor | null;
  onClose: () => void;
  /** The entry to open on; the first one when not given. */
  initialId?: string;
}

const StoryBibleDialog: React.FC<Props> = ({ editor, onClose, initialId }) => {
  const { t } = useTranslation(['story', 'common']);
  const raw = usePluginDataStore((s) => s.data[STORY_BIBLE_KEY]);
  const entries = useMemo(() => readStoryBible(raw), [raw]);
  const profiles = useEditorStore((s) => s.characterProfiles);
  const speaking = useEditorStore((s) => s.characters);
  const characters = useMemo(
    () => [...new Set([...profiles.map((p) => p.name), ...speaking].map(characterKey).filter(Boolean))].sort(),
    [profiles, speaking],
  );
  const [selectedId, setSelectedId] = useState<string | null>(initialId ?? null);
  const [query, setQuery] = useState('');
  const [version, setVersion] = useState(0);
  const suggesting = useSuggestModeStore((s) => s.suggesting);
  const readOnly = !!editor && !editor.isEditable;
  const editable = !readOnly && !suggesting;
  const selected = entries.find((e) => e.id === selectedId) ?? entries[0] ?? null;

  useEffect(() => {
    if (!editor) return;
    const bump = () => setVersion((v) => v + 1);
    editor.on('update', bump);
    return () => { editor.off('update', bump); };
  }, [editor]);

  // Read the list afresh for every change: a field's blur saves just before
  // the click that caused it, and that click must not undo it.
  const change = (edit: (list: BibleEntry[]) => BibleEntry[]) => {
    if ((editor && !editor.isEditable) || useSuggestModeStore.getState().suggesting) return;
    const before = readStoryBible(usePluginDataStore.getState().data[STORY_BIBLE_KEY]);
    const next = edit(before);
    if (JSON.stringify(next) === JSON.stringify(before)) return;
    try {
      pluginRegistry.setDocumentData(STORY_BIBLE_KEY, storyBibleValue(next));
    } catch (err) {
      console.error('[StoryBible] could not save', err);
      showToast(t('storyBible.saveFailed'), 'error');
    }
  };
  const update = (patch: Partial<BibleEntry>) => {
    if (!selected) return;
    const id = selected.id;
    change((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  };
  const add = () => {
    const entry = newBibleEntry('', selected?.kind ?? 'item');
    change((list) => putEntry(list, entry));
    setSelectedId(entry.id);
    setQuery('');
  };

  const mentions = useMemo(
    () => (editor && selected?.name.trim() ? scenesNaming(editor.getJSON(), selected.name) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- version stands for the document
    [editor, selected?.name, version],
  );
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
  const shown = entries.filter((e) => !q || e.name.toLocaleLowerCase().includes(q) || e.description.toLocaleLowerCase().includes(q));
  const related = selected ? relatedEntries(entries, selected.id) : [];
  const linkable = selected ? entries.filter((e) => e.id !== selected.id && !related.includes(e)) : [];
  const freeCharacters = selected ? characters.filter((c) => !selected.characters.includes(c)) : [];

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box story-bible-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="story-bible-title"
      >
        <div className="dialog-header" id="story-bible-title">{t('storyBible.title')}</div>
        <div className="dialog-body story-bible-body">
          <div className="story-bible-side">
            {readOnly && <p className="story-tool-note">{t('storyTools.readOnly')}</p>}
            {!readOnly && suggesting && <p className="story-tool-note">{t('storyTools.suggesting')}</p>}
            <div className="story-bible-tools">
              <input
                className="dialog-input"
                type="search"
                value={query}
                placeholder={t('storyBible.search')}
                aria-label={t('storyBible.search')}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button type="button" className="dialog-btn" onClick={add} disabled={!editable}><FaPlus /> {t('storyBible.add')}</button>
            </div>
            {entries.length === 0 ? (
              <p className="reports-empty">{t('storyBible.empty')}</p>
            ) : (
              <ul className="reports-list story-bible-list" role="listbox" aria-label={t('storyBible.title')}>
                {BIBLE_KINDS.flatMap((kind) => {
                  const group = shown.filter((e) => e.kind === kind);
                  if (!group.length) return [];
                  return [
                    <li key={`kind-${kind}`} className="story-bible-kind" role="presentation">{kindLabel(kind)}</li>,
                    ...group.map((e) => (
                      <li
                        key={e.id}
                        role="option"
                        aria-selected={e.id === selected?.id}
                        tabIndex={0}
                        className={e.id === selected?.id ? 'selected' : ''}
                        onClick={() => setSelectedId(e.id)}
                        onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setSelectedId(e.id); } }}
                      >
                        <span className="reports-list-label">{e.name || untitled}</span>
                        {e.description && <span className="reports-list-desc">{e.description}</span>}
                      </li>
                    )),
                  ];
                })}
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
                <Select value={selected.kind} disabled={!editable} aria-label={t('storyBible.kind')} onChange={(e) => update({ kind: e.target.value as BibleKind })}>
                  {BIBLE_KINDS.map((kind) => <option key={kind} value={kind}>{kindLabel(kind)}</option>)}
                </Select>
                <button
                  type="button"
                  className="dialog-btn story-bible-delete"
                  title={t('storyBible.delete')}
                  aria-label={t('storyBible.delete')}
                  disabled={!editable}
                  onClick={() => { change((list) => removeEntry(list, selected.id)); setSelectedId(null); }}
                >
                  <FaTrashAlt />
                </button>
              </div>
              <textarea
                className="dialog-input story-bible-description"
                defaultValue={selected.description}
                placeholder={t('storyBible.description')}
                aria-label={t('storyBible.description')}
                rows={6}
                readOnly={!editable}
                onBlur={(e) => update({ description: e.target.value })}
              />

              <h3>{t('storyBible.links')}</h3>
              <div className="story-bible-chips">
                {related.map((e) => (
                  <span key={e.id} className="story-bible-chip">
                    <button type="button" className="story-bible-chip-name" onClick={() => setSelectedId(e.id)}>{e.name || untitled}</button>
                    <button type="button" disabled={!editable} aria-label={t('storyBible.unlink', { name: e.name || untitled })} onClick={() => change((list) => setLinked(list, selected.id, e.id, false))}><FaTimes /></button>
                  </span>
                ))}
                {selected.characters.map((c) => (
                  <span key={c} className="story-bible-chip is-character">
                    <span className="story-bible-chip-name">{c}</span>
                    <button type="button" disabled={!editable} aria-label={t('storyBible.unlink', { name: c })} onClick={() => update({ characters: selected.characters.filter((x) => x !== c) })}><FaTimes /></button>
                  </span>
                ))}
                {editable && (linkable.length > 0 || freeCharacters.length > 0) && (
                  <Select
                    value=""
                    aria-label={t('storyBible.linkTo')}
                    onChange={(e) => {
                      const [kind, value] = [e.target.value.slice(0, 2), e.target.value.slice(2)];
                      if (kind === 'e:') change((list) => setLinked(list, selected.id, value, true));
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

              <h3>{t('storyBible.appearsIn')}</h3>
              {mentions.length === 0 ? (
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
