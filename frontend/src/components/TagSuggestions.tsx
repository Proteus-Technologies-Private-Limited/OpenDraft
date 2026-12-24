import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { useEditorStore } from '../stores/editorStore';
import { acceptTagSuggestions, scriptIsEnglish } from '../utils/acceptTagSuggestions';
import { findTagSuggestions, type TagSuggestion } from '../utils/tagSuggestions';
import { builtInCategoryName } from '../utils/tagCategoryName';

interface TagSuggestionsProps {
  editor: Editor;
  onNavigate: (pos: number) => void;
}

/** The Production Tags panel's Suggestions tab: what could be tagged, to accept or turn down. */
const TagSuggestions: React.FC<TagSuggestionsProps> = ({ editor, onNavigate }) => {
  const { t } = useTranslation('story');
  const tags = useEditorStore((s) => s.tags);
  const tagCategories = useEditorStore((s) => s.tagCategories);
  const dismissed = useEditorStore((s) => s.dismissedTagSuggestions);
  const setDismissed = useEditorStore((s) => s.setDismissedTagSuggestions);
  const language = useEditorStore((s) => s.scriptProfile.language);
  const [openKey, setOpenKey] = useState<string | null>(null);
  /** The category picked for a suggestion in place of its own, by key. */
  const [chosenCategory, setChosenCategory] = useState<Record<string, string>>({});
  const [status, setStatus] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  // Read off the script once the typing pauses, which must not wait for it.
  const current = editor.state.doc;
  const [doc, setDoc] = useState(current);
  useEffect(() => {
    if (current === doc) return;
    const timer = setTimeout(() => setDoc(current), 400);
    return () => clearTimeout(timer);
  }, [current, doc]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the writer's language setting is read from the store
  const english = useMemo(() => scriptIsEnglish(doc), [doc, language]);
  const suggestions = useMemo(
    () => findTagSuggestions({ doc, tags, tagCategories, dismissed, english }),
    [doc, tags, tagCategories, dismissed, english],
  );

  // The button just pressed goes with its row, so the keyboard stays in the list.
  const done = useCallback((message: string) => {
    setStatus(message);
    listRef.current?.focus({ preventScroll: true });
  }, []);

  const accept = (chosen: TagSuggestion[]) => {
    const count = acceptTagSuggestions(editor, chosen.map((s) => s.key), english, chosenCategory);
    setDoc(editor.state.doc);
    done(t('tags.suggestions.tagged', {
      name: chosen.map((s) => s.name).join(', '), occurrences: t('tags.occurrenceCount', { count }),
    }));
  };

  const dismiss = (suggestion: TagSuggestion) => {
    setDismissed([...dismissed, suggestion.key]);
    done(t('tags.suggestions.dismissed', { name: suggestion.name }));
  };

  return (
    <div className="tags-panel-list" ref={listRef} tabIndex={-1} role="region" aria-label={t('tags.tabSuggestions')}>
      <p className="annotation-panel-actions annotation-panel-hint">
        {english ? t('tags.suggestions.intro') : t('tags.suggestions.introOtherLanguage')}
      </p>
      <div className="a11y-only" role="status">{status}</div>
      {suggestions.length === 0 && <div className="tags-panel-empty">{t('tags.suggestions.none')}</div>}
      {tagCategories.map((cat) => {
        const items = suggestions.filter((s) => s.categoryId === cat.id);
        if (!items.length) return null;
        const category = builtInCategoryName(t, cat);
        return (
          <div key={cat.id} className="tags-category-section">
            <div className="tags-suggest-category">
              <span className="tags-category-swatch" style={{ background: cat.color }} />
              <span className="tags-category-name">{category}</span>
              <button
                type="button"
                className="tags-suggest-accept"
                onClick={() => accept(items)}
                aria-label={t('tags.suggestions.tagAllIn', { category })}
              >
                {t('tags.suggestions.tagAll')}
              </button>
            </div>
            {items.map((item) => {
              const open = openKey === item.key;
              return (
                <div key={item.key} className="tags-item-wrap">
                  <div className="tags-item tags-suggest-item">
                    <button
                      type="button"
                      className="tags-suggest-name"
                      aria-expanded={open}
                      onClick={() => setOpenKey(open ? null : item.key)}
                    >
                      <span aria-hidden="true">{open ? '\u25BE' : '\u25B8'}</span> {item.name}
                    </button>
                    <span className="tags-entity-occ-count" title={t('tags.occurrenceCount', { count: item.mentions.length })}>
                      {item.mentions.length}
                    </span>
                    <button
                      type="button"
                      className="tags-suggest-accept"
                      onClick={() => accept([item])}
                      aria-label={t('tags.suggestions.tagNamed', { name: item.name })}
                    >
                      {t('tags.suggestions.tag')}
                    </button>
                    <button
                      type="button"
                      className="tags-item-delete tags-suggest-dismiss"
                      onClick={() => dismiss(item)}
                      title={t('tags.suggestions.dismiss')}
                      aria-label={t('tags.suggestions.dismissNamed', { name: item.name })}
                    >
                      &times;
                    </button>
                  </div>
                  {open && (
                    <div className="tags-item-detail">
                      {!item.tagId && (
                        <label className="tags-suggest-as">
                          {t('tags.suggestions.category')}
                          <select
                            value={chosenCategory[item.key] ?? cat.id}
                            onChange={(e) => setChosenCategory((prev) => ({ ...prev, [item.key]: e.target.value }))}
                          >
                            {tagCategories.map((c) => (
                              <option key={c.id} value={c.id}>{builtInCategoryName(t, c)}</option>
                            ))}
                          </select>
                        </label>
                      )}
                      {item.mentions.map((m) => (
                        <button
                          type="button"
                          key={m.from}
                          className="tags-suggest-mention"
                          onClick={() => onNavigate(m.from)}
                          title={t('tags.gotoOccurrence')}
                        >
                          <span>{m.before}<mark>{m.text}</mark>{m.after}</span>
                          {m.sceneName && <span className="tags-suggest-scene">{m.sceneName}</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
      {dismissed.length > 0 && (
        <button type="button" className="dialog-btn tags-suggest-restore" onClick={() => { setDismissed([]); done(t('tags.suggestions.restored')); }}>
          {t('tags.suggestions.restore')}
        </button>
      )}
    </div>
  );
};

export default TagSuggestions;
