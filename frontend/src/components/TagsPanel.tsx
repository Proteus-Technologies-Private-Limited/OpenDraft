import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { panelCloseDelay, useDelayedUnmount, useSwipeDismiss } from '../hooks/useTouch';
import { useEditorStore, type TagPanelTarget } from '../stores/editorStore';
import { useEditorDoc, useEditorSelector } from '../hooks/useEditorTransactions';
import { annotationText, pendingTagForRange, readAnnotationSelection } from '../utils/annotationSelection';
import { INTIMACY_CATEGORY_ID, INTIMACY_REQUIREMENTS, intimacyRequirementLabel, readIntimacyRequirements } from '../utils/intimacy';
import { PanelPopoutButton } from './PanelPopout';

interface TagsPanelProps {
  editor: Editor | null;
  style?: React.CSSProperties;
}

/** An occurrence of a tag entity found by scanning the document. */
interface TagOccurrence {
  tagId: string;
  text: string;
  from: number;
  to: number;
  sceneId: string | null;
  sceneName: string | null;
  elementType: string;
}

/** Built-in categories are stored under their English name; only the label shown is looked up by id. */
function builtInCategoryName(t: TFunction<['story', 'common']>, cat: { id: string; name: string; isBuiltIn?: boolean }): string {
  if (!cat.isBuiltIn) return cat.name;
  switch (cat.id) {
    case 'cast': return t('tags.category.cast');
    case 'extras': return t('tags.category.extras');
    case 'stunts': return t('tags.category.stunts');
    case 'intimacy': return t('tags.category.intimacy');
    case 'vehicles': return t('tags.category.vehicles');
    case 'props': return t('tags.category.props');
    case 'special-effects': return t('tags.category.specialEffects');
    case 'costumes': return t('tags.category.costumes');
    case 'makeup': return t('tags.category.makeup');
    case 'animals': return t('tags.category.animals');
    case 'animal-handler': return t('tags.category.animalHandler');
    case 'music': return t('tags.category.music');
    case 'sound': return t('tags.category.sound');
    case 'set-dressing': return t('tags.category.setDressing');
    case 'greenery': return t('tags.category.greenery');
    case 'special-equipment': return t('tags.category.specialEquipment');
    case 'security': return t('tags.category.security');
    case 'additional-labor': return t('tags.category.additionalLabor');
    case 'vfx': return t('tags.category.vfx');
    case 'optical-fx': return t('tags.category.opticalFx');
    case 'mechanical-fx': return t('tags.category.mechanicalFx');
    default: return cat.name;
  }
}

const TagsPanel: React.FC<TagsPanelProps> = ({ editor, style }) => {
  const { t } = useTranslation(['story', 'common']);
  const {
    tagCategories,
    tags,
    addTag,
    updateTag,
    deleteTag,
    addTagCategory,
    deleteTagCategory,
    tagsVisible,
    setTagsVisible,
    tagsPanelOpen,
    toggleTagsPanel,
    pendingTagSelection,
    setPendingTagSelection,
    tagPanelTarget,
    setTagPanelTarget,
  } = useEditorStore();
  const selectedText = useEditorSelector(tagsPanelOpen ? editor : null, readAnnotationSelection, null, 'the tag selection');

  const [activeTab, setActiveTab] = useState<'view' | 'manage'>('view');
  const [expandedCats, setExpandedCats] = useState<Set<string>>(new Set());
  const [expandedTagId, setExpandedTagId] = useState<string | null>(null);
  const tagItemRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // View-tab: which entity's occurrences are shown
  const [viewExpandedTagId, setViewExpandedTagId] = useState<string | null>(null);
  const [tagToReveal, setTagToReveal] = useState<TagPanelTarget | null>(null);

  // Ref-based handler for the Create button — bypasses React event delegation
  // to work around iOS WebKit swallowing touch events during keyboard dismiss.
  const createBtnRef = useRef<HTMLButtonElement>(null);
  const createActionRef = useRef<(() => void) | null>(null);

  // Pending-selection step: null → pick category → pick entity or create new
  const [pendingCategoryId, setPendingCategoryId] = useState<string | null>(null);
  const [newEntityName, setNewEntityName] = useState('');

  const [showAddForm, setShowAddForm] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState('#6fa8dc');


  // ── Scan document for tag occurrences ─────────────────────────────────

  const occurrences = useMemo((): TagOccurrence[] => {
    if (!editor) return [];
    const { doc, schema } = editor.state;
    const markType = schema.marks.productionTag;
    if (!markType) return [];

    const result: TagOccurrence[] = [];

    // Pre-build scene index: for each node offset → which scene it falls in
    const sceneRanges: Array<{ id: string; name: string; from: number }> = [];
    let sceneIdx = 0;
    doc.descendants((node, pos) => {
      if (node.type.name === 'sceneHeading') {
        sceneRanges.push({
          id: `scene-${sceneIdx}`,
          name: node.textContent || t('tags.untitledScene'),
          from: pos,
        });
        sceneIdx++;
      }
    });

    const getScene = (pos: number) => {
      let scene: { id: string; name: string } | null = null;
      for (const s of sceneRanges) {
        if (s.from <= pos) scene = { id: s.id, name: s.name };
        else break;
      }
      return scene;
    };

    doc.descendants((node, pos) => {
      if (!node.isText) return;
      for (const mark of node.marks) {
        if (mark.type === markType && mark.attrs.tagId) {
          const scene = getScene(pos);
          // Determine element type from parent node
          const resolved = doc.resolve(pos);
          const parentType = resolved.parent.type.name;
          result.push({
            tagId: mark.attrs.tagId as string,
            text: node.textContent,
            from: pos,
            to: pos + node.nodeSize,
            sceneId: scene?.id ?? null,
            sceneName: scene?.name ?? null,
            elementType: parentType,
          });
        }
      }
    });

    return result;
  }, [editor, editor?.state.doc, t]);

  // Group occurrences by tagId
  const occurrencesByTag = useMemo(() => {
    const map = new Map<string, TagOccurrence[]>();
    for (const occ of occurrences) {
      const list = map.get(occ.tagId);
      if (list) list.push(occ);
      else map.set(occ.tagId, [occ]);
    }
    return map;
  }, [occurrences]);

  // Auto-switch to Manage tab when the writer starts creating a tag.
  useEffect(() => {
    if (pendingTagSelection) setActiveTab('manage');
  }, [pendingTagSelection]);

  useEffect(() => {
    if (!tagsPanelOpen || !tagPanelTarget) return;
    const tag = tags.find(item => item.id === tagPanelTarget.id);
    setTagPanelTarget(null);
    if (!tag) return;

    setPendingTagSelection(null);
    setActiveTab(tagPanelTarget.edit ? 'manage' : 'view');
    setExpandedCats((prev) => {
      const next = new Set(prev);
      next.add(tag.categoryId);
      return next;
    });
    if (tagPanelTarget.edit) setExpandedTagId(tag.id);
    else setViewExpandedTagId(tag.id);
    setTagToReveal(tagPanelTarget);
  }, [tagsPanelOpen, tagPanelTarget, tags, setTagPanelTarget, setPendingTagSelection]);

  useEffect(() => {
    if (!tagToReveal) return;
    const row = tagItemRefs.current.get(tagToReveal.id);
    row?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (tagToReveal.edit) row?.querySelector<HTMLTextAreaElement>('.tags-item-notes')?.focus();
  }, [tagToReveal]);

  // Reset pending category when pending selection changes
  useEffect(() => {
    setPendingCategoryId(null);
    setNewEntityName('');
  }, [pendingTagSelection]);

  // ── Group tags by category ────────────────────────────────────────────

  const tagsByCategory = useMemo(() => {
    const map = new Map<string, typeof tags>();
    for (const cat of tagCategories) {
      const items = tags.filter((t) => t.categoryId === cat.id);
      if (items.length > 0) map.set(cat.id, items);
    }
    return map;
  }, [tags, tagCategories]);


  const toggleCategory = useCallback((catId: string) => {
    setExpandedCats((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId);
      else next.add(catId);
      return next;
    });
  }, []);

  // ── Navigate to a specific occurrence ─────────────────────────────────

  const handleNavigateToOccurrence = useCallback(
    (pos: number) => {
      if (!editor) return;
      editor.chain().focus().setTextSelection(pos).run();
      const coords = editor.view.coordsAtPos(pos);
      const editorMain = document.querySelector('.editor-main');
      if (editorMain && coords) {
        const rect = editorMain.getBoundingClientRect();
        const scrollTo = editorMain.scrollTop + (coords.top - rect.top) - rect.height / 3;
        editorMain.scrollTo({ top: scrollTo, behavior: 'auto' });
      }
    },
    [editor],
  );

  // Navigate to first occurrence of an entity
  const handleNavigateToTag = useCallback(
    (tagId: string) => {
      const occs = occurrencesByTag.get(tagId);
      if (occs && occs.length > 0) {
        handleNavigateToOccurrence(occs[0].from);
      }
    },
    [occurrencesByTag, handleNavigateToOccurrence],
  );

  // ── Remove a single occurrence (mark) ─────────────────────────────────

  const handleRemoveOccurrence = useCallback(
    (tagId: string, from: number, to: number) => {
      if (!editor) return;
      const { schema } = editor.state;
      const markType = schema.marks.productionTag;
      if (!markType) return;

      editor.chain().command(({ tr }) => {
        // Remove mark in the given range
        tr.doc.nodesBetween(from, to, (node, pos) => {
          if (!node.isText) return;
          const mark = node.marks.find(
            (m) => m.type === markType && m.attrs.tagId === tagId,
          );
          if (mark) {
            tr.removeMark(pos, pos + node.nodeSize, mark);
          }
        });
        return true;
      }).run();

      // If this was the last occurrence, also remove the entity
      const remaining = occurrencesByTag.get(tagId);
      if (!remaining || remaining.length <= 1) {
        deleteTag(tagId);
      }
    },
    [editor, occurrencesByTag, deleteTag],
  );

  // ── Delete an entire entity (all occurrences) ─────────────────────────

  const handleDeleteEntity = useCallback(
    (tagId: string) => {
      if (editor) {
        const { doc, schema } = editor.state;
        const markType = schema.marks.productionTag;
        if (markType) {
          editor.chain().command(({ tr }) => {
            doc.descendants((node, pos) => {
              if (!node.isText) return;
              const mark = node.marks.find(
                (m) => m.type === markType && m.attrs.tagId === tagId,
              );
              if (mark) {
                tr.removeMark(pos, pos + node.nodeSize, mark);
              }
            });
            return true;
          }).run();
        }
      }
      deleteTag(tagId);
    },
    [editor, deleteTag],
  );

  // ── Pending tag flow: step 1 = pick category, step 2 = pick or create entity ─

  const handlePickCategory = useCallback((catId: string) => {
    setPendingCategoryId(catId);
    setNewEntityName(pendingTagSelection?.text.slice(0, 80) || '');
  }, [pendingTagSelection]);

  const currentPendingSelection = useCallback(() => {
    if (!editor?.isEditable || !pendingTagSelection) return null;
    if (annotationText(editor.state.doc, pendingTagSelection) === pendingTagSelection.text) {
      return pendingTagSelection;
    }
    setPendingTagSelection(null);
    return null;
  }, [editor, pendingTagSelection, setPendingTagSelection]);

  /** Apply a production tag mark to the pending selection range. */
  const applyTagMark = useCallback(
    (from: number, to: number, tagId: string, categoryId: string, color: string) => {
      if (!editor) return;
      const markType = editor.schema.marks.productionTag;
      if (!markType) return;
      // Use raw dispatch (works without focus), then emit 'update' so
      // React/TipTap re-renders and the useMemo recomputes occurrences.
      const { tr } = editor.state;
      tr.addMark(from, to, markType.create({ tagId, categoryId, color }));
      editor.view.dispatch(tr);
      // Force TipTap to notify React listeners
      editor.emit('update', { editor, transaction: tr });
    },
    [editor],
  );

  const handleAddToExistingEntity = useCallback(
    (entity: typeof tags[0]) => {
      const range = currentPendingSelection();
      if (!range) return;
      const { from, to } = range;
      const cat = tagCategories.find((c) => c.id === entity.categoryId);
      const color = cat?.color || '#9370DB';

      applyTagMark(from, to, entity.id, entity.categoryId, color);

      setExpandedCats((prev) => {
        const next = new Set(prev);
        next.add(entity.categoryId);
        return next;
      });
      setExpandedTagId(entity.id);
      setPendingTagSelection(null);
      setPendingCategoryId(null);
    },
    [currentPendingSelection, tagCategories, setPendingTagSelection, applyTagMark],
  );

  /** Create a NEW entity from pending selection */
  const newEntityNameRef = useRef(newEntityName);
  newEntityNameRef.current = newEntityName;
  const handleCreateNewEntity = useCallback(
    (categoryId: string) => {
      const range = currentPendingSelection();
      if (!range) return;
      const { from, to, elementType, sceneId } = range;
      const text = range.text.slice(0, 80);
      const cat = tagCategories.find((c) => c.id === categoryId);
      const color = cat?.color || '#9370DB';
      const entityName = newEntityNameRef.current.trim() || text;

      const tagId = addTag({ categoryId, text, name: entityName, notes: '', sceneId, elementType });

      try {
        applyTagMark(from, to, tagId, categoryId, color);
      } catch {
        deleteTag(tagId);
        setPendingTagSelection(null);
        return;
      }

      setExpandedCats((prev) => {
        const next = new Set(prev);
        next.add(categoryId);
        return next;
      });
      setExpandedTagId(tagId);
      setPendingTagSelection(null);
      setPendingCategoryId(null);
    },
    [currentPendingSelection, tagCategories, addTag, deleteTag, setPendingTagSelection, applyTagMark],
  );

  const handleCancelPending = useCallback(() => {
    setPendingTagSelection(null);
    setPendingCategoryId(null);
  }, [setPendingTagSelection]);

  // Keep createActionRef in sync with current closure values
  createActionRef.current = pendingCategoryId
    ? () => handleCreateNewEntity(pendingCategoryId)
    : null;

  // Native event listener on the Create button — iOS WebKit sometimes
  // swallows React synthetic events during keyboard dismiss.
  useEffect(() => {
    const btn = createBtnRef.current;
    if (!btn) return;
    const handler = (e: Event) => {
      e.preventDefault();
      createActionRef.current?.();
    };
    btn.addEventListener('touchstart', handler, { passive: false });
    return () => btn.removeEventListener('touchstart', handler);
  }, [pendingCategoryId]);

  const handleAddCategory = useCallback(() => {
    if (!newCatName.trim()) return;
    addTagCategory(newCatName.trim(), newCatColor);
    setNewCatName('');
    setNewCatColor('#6fa8dc');
    setShowAddForm(false);
  }, [newCatName, newCatColor, addTagCategory]);

  const { shouldRender, animationState } = useDelayedUnmount(tagsPanelOpen, panelCloseDelay());
  // Its lists are read off the document, so a selection that moves needs no render.
  useEditorDoc(editor, shouldRender);
  const panelRef = useRef<HTMLDivElement>(null);
  useSwipeDismiss(panelRef, { direction: 'right', onDismiss: toggleTagsPanel, enabled: shouldRender });

  if (!shouldRender) return null;

  const panelClass = animationState === 'entered'
    ? 'panel-open' : animationState === 'exiting' ? 'panel-closing' : '';

  // Entities in the currently-selected pending category
  const pendingCatEntities = pendingCategoryId
    ? tags.filter((tg) => tg.categoryId === pendingCategoryId)
    : [];
  const hasNewSelection = selectedText && (
    !pendingTagSelection
    || selectedText.from !== pendingTagSelection.from
    || selectedText.to !== pendingTagSelection.to
    || selectedText.text !== pendingTagSelection.text
  );

  return (
    <div ref={panelRef} className={`tags-panel ${panelClass}`} style={style}>
      <div className="tags-panel-header">
        <span className="tags-panel-title">{t('tags.title')}</span>
        <span className="tags-panel-count">{tags.length}</span>
        <button
          className={`tags-visibility-btn${tagsVisible ? ' active' : ''}`}
          onClick={() => setTagsVisible(!tagsVisible)}
          title={tagsVisible ? t('tags.hideHighlights') : t('tags.showHighlights')}
          aria-label={tagsVisible ? t('tags.hideHighlights') : t('tags.showHighlights')}
        >
          {tagsVisible ? (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 3C4.36 3 1.26 5.28 0 8.5c1.26 3.22 4.36 5.5 8 5.5s6.74-2.28 8-5.5C14.74 5.28 11.64 3 8 3zm0 9.17c-1.84 0-3.33-1.49-3.33-3.33S6.16 5.5 8 5.5s3.33 1.49 3.33 3.33S9.84 12.17 8 12.17zm0-5.34a2 2 0 100 4 2 2 0 000-4z"/></svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M13.36 11.35l2.06 2.06-.71.71L.65 0.06l.71-.71 2.68 2.68C5.19 1.38 6.55 1 8 1c3.64 0 6.74 2.28 8 5.5a9.77 9.77 0 01-2.64 3.85zM8 3.5c-1.1 0-2.12.53-2.75 1.4l1.18 1.18A2 2 0 018 4.83a2 2 0 012 2c0 .23-.04.44-.1.65l1.18 1.18c.87-.63 1.4-1.65 1.4-2.75A3.33 3.33 0 008 3.5zm-4.65.82L5.12 6.1a3.33 3.33 0 004.28 4.28l1.25 1.25C9.56 12.22 8.82 12.5 8 12.5c-3.64 0-6.74-2.28-8-5.5a9.77 9.77 0 013.35-3.68z"/></svg>
          )}
        </button>
        <PanelPopoutButton panel="tags" className="tags-panel-close" />
        <button
          className="tags-panel-close"
          onClick={toggleTagsPanel}
          title={t('common:close')}
          aria-label={t('tags.closePanel')}
        >
          &times;
        </button>
      </div>

      {editor && selectedText && hasNewSelection && (
        <div className="annotation-panel-actions">
          <button type="button" className="dialog-btn" onMouseDown={event => event.preventDefault()} onClick={() => {
            const pending = pendingTagForRange(editor.state.doc, selectedText);
            if (pending?.text === selectedText.text) setPendingTagSelection(pending);
          }}>
            {t('tags.createTag')}
          </button>
        </div>
      )}
      {editor?.isEditable && !selectedText && !pendingTagSelection && (
        <p className="annotation-panel-actions annotation-panel-hint">{t('tags.selectText')}</p>
      )}

      {/* ── Tab bar ──────────────────────────────────────────────────── */}
      <div className="tags-tab-bar">
        <button
          className={`tags-tab${activeTab === 'view' ? ' tags-tab-active' : ''}`}
          onClick={() => setActiveTab('view')}
        >
          {t('tags.tabView')}
        </button>
        <button
          className={`tags-tab${activeTab === 'manage' ? ' tags-tab-active' : ''}`}
          onClick={() => setActiveTab('manage')}
        >
          {t('tags.tabManage')}
          {pendingTagSelection && <span className="tags-tab-dot" />}
        </button>
      </div>


      {/* ════════════════════════════════════════════════════════════════
           VIEW TAB — clean read-only browse, click to navigate
         ════════════════════════════════════════════════════════════════ */}
      {activeTab === 'view' && (
        <div className="tags-panel-list">
          {tags.length === 0 ? (
            <div className="tags-panel-empty">
              {t('tags.empty')}
            </div>
          ) : (
            tagCategories.map((cat) => {
              const entities = tagsByCategory.get(cat.id) || [];
              if (entities.length === 0) return null;
              const isExpanded = expandedCats.has(cat.id);
              const totalOccs = entities.reduce(
                (sum, e) => sum + (occurrencesByTag.get(e.id)?.length || 0), 0,
              );
              return (
                <div key={cat.id} className="tags-category-section">
                  <div
                    className="tags-category-header"
                    onClick={() => toggleCategory(cat.id)}
                  >
                    <span className="tags-category-swatch" style={{ background: cat.color }} />
                    <span className="tags-category-name">{builtInCategoryName(t, cat)}</span>
                    <span className="tags-category-count" title={t('tags.countsTitle', { entities: t('tags.entityCount', { count: entities.length }), occurrences: t('tags.occurrenceCount', { count: totalOccs }) })}>
                      {entities.length}
                    </span>
                    <span className={`tags-category-chevron${isExpanded ? ' expanded' : ''}`}>&#9662;</span>
                  </div>

                  {isExpanded && (
                    <div className="tags-category-items">
                      {entities.map((entity) => {
                        const entityOccs = occurrencesByTag.get(entity.id) || [];
                        const isViewExpanded = viewExpandedTagId === entity.id;
                        return (
                          <div key={entity.id} className="tags-item-wrap" ref={el => {
                            if (el) tagItemRefs.current.set(entity.id, el);
                            else tagItemRefs.current.delete(entity.id);
                          }}>
                            <div className="tags-item">
                              <span
                                className="tags-item-text tags-entity-name"
                                onClick={() => handleNavigateToTag(entity.id)}
                                title={t('tags.firstOccurrence')}
                              >
                                {entity.name}
                              </span>
                              <span className="tags-entity-occ-count" title={t('tags.occurrenceCount', { count: entityOccs.length })}>
                                {entityOccs.length}
                              </span>
                              {entity.notes && (
                                <span className="tags-item-has-notes" title={t('tags.hasNotes')}>*</span>
                              )}
                              {entityOccs.length > 1 && (
                                <button
                                  className="tags-item-expand"
                                  onClick={() => setViewExpandedTagId(isViewExpanded ? null : entity.id)}
                                  title={isViewExpanded ? t('tags.hideOccurrences') : t('tags.showOccurrences')}
                                  aria-label={isViewExpanded ? t('tags.hideOccurrencesFor', { name: entity.name }) : t('tags.showOccurrencesFor', { name: entity.name })}
                                >
                                  {isViewExpanded ? '\u25B4' : '\u25BE'}
                                </button>
                              )}
                            </div>
                            {/* Read-only occurrence list */}
                            {isViewExpanded && entityOccs.length > 1 && (
                              <div className="tags-item-detail">
                                <div className="tags-occ-list" style={{ marginTop: 0, borderTop: 'none', paddingTop: 0 }}>
                                  {entityOccs.map((occ, i) => (
                                    <div key={`${occ.from}-${i}`} className="tags-occ-item">
                                      <span
                                        className="tags-occ-text"
                                        onClick={() => handleNavigateToOccurrence(occ.from)}
                                        title={t('tags.gotoOccurrence')}
                                      >
                                        &ldquo;{occ.text.slice(0, 40)}{occ.text.length > 40 ? '...' : ''}&rdquo;
                                      </span>
                                      {occ.sceneName && (
                                        <span className="tags-occ-scene">{occ.sceneName.slice(0, 30)}</span>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
           MANAGE TAB — add/edit/delete tags and categories
         ════════════════════════════════════════════════════════════════ */}
      {activeTab === 'manage' && (
        <>
          {/* ── Pending tag selection: step 1 — pick category ─────────── */}
          {pendingTagSelection && !pendingCategoryId && (
            <div className="tags-pending">
              <div className="tags-pending-header">
                <span>{t('tags.pendingTag', { text: `${pendingTagSelection.text.slice(0, 40)}${pendingTagSelection.text.length > 40 ? '...' : ''}` })}</span>
                <button
                  className="tags-pending-cancel"
                  onClick={handleCancelPending}
                  aria-label={t('tags.cancelPending')}
                >
                  &times;
                </button>
              </div>
              <div className="tags-pending-label">{t('tags.selectCategory')}</div>
              <div className="tags-pending-list">
                {tagCategories.map((cat) => (
                  <div
                    key={cat.id}
                    className="tags-pending-item"
                    onClick={() => handlePickCategory(cat.id)}
                  >
                    <span className="tags-category-swatch" style={{ background: cat.color }} />
                    <span>{builtInCategoryName(t, cat)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── Pending tag selection: step 2 — pick entity or create ─── */}
          {pendingTagSelection && pendingCategoryId && (
            <div className="tags-pending">
              <div className="tags-pending-header">
                <span>
                  {t('tags.pendingTarget', {
                    category: (() => { const c = tagCategories.find((c2) => c2.id === pendingCategoryId); return c ? builtInCategoryName(t, c) : ''; })(),
                    text: `${pendingTagSelection.text.slice(0, 30)}${pendingTagSelection.text.length > 30 ? '...' : ''}`,
                  })}
                </span>
                <button
                  className="tags-pending-cancel"
                  onClick={handleCancelPending}
                  aria-label={t('tags.cancelPending')}
                >
                  &times;
                </button>
              </div>

              <div className="tags-entity-create">
                <div className="tags-pending-label">{t('tags.createNew')}</div>
                <div className="tags-entity-create-row">
                  <input
                    className="tags-entity-name-input"
                    type="text"
                    value={newEntityName}
                    onChange={(e) => setNewEntityName(e.target.value)}
                    placeholder={t('tags.entityPlaceholder')}
                    aria-label={t('tags.newEntityName')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newEntityName.trim()) {
                        if (pendingCategoryId) handleCreateNewEntity(pendingCategoryId);
                      }
                    }}
                  />
                  <button
                    ref={createBtnRef}
                    className="tags-entity-create-btn"
                    onClick={() => { if (pendingCategoryId) handleCreateNewEntity(pendingCategoryId); }}
                  >
                    {t('tags.create')}
                  </button>
                </div>
              </div>

              {pendingCatEntities.length > 0 && (
                <>
                  <div className="tags-pending-label tags-pending-separator">{t('tags.addToExisting')}</div>
                  <div className="tags-pending-list">
                    {pendingCatEntities.map((entity) => {
                      const occCount = occurrencesByTag.get(entity.id)?.length || 0;
                      return (
                        <div
                          key={entity.id}
                          className="tags-pending-item tags-entity-pick"
                          onClick={() => handleAddToExistingEntity(entity)}
                        >
                          <span className="tags-entity-pick-name">{entity.name}</span>
                          <span className="tags-entity-pick-count">{occCount}</span>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              <button
                className="tags-pending-back"
                onClick={() => setPendingCategoryId(null)}
              >
                {t('tags.backToCategories')}
              </button>
            </div>
          )}

          {/* ── Editable tag list (hidden during pending selection) ───── */}
          <div className="tags-panel-list" style={pendingTagSelection ? { display: 'none' } : undefined}>
            {tagCategories.length === 0 ? (
              <div className="tags-panel-empty">{t('tags.noCategories')}</div>
            ) : (
              tagCategories.map((cat) => {
                const entities = tagsByCategory.get(cat.id) || [];
                const isExpanded = expandedCats.has(cat.id);
                const totalOccs = entities.reduce(
                  (sum, e) => sum + (occurrencesByTag.get(e.id)?.length || 0), 0,
                );
                return (
                  <div key={cat.id} className={`tags-category-section${entities.length === 0 ? ' tags-cat-empty' : ''}`}>
                    <div
                      className="tags-category-header"
                      onClick={() => entities.length > 0 && toggleCategory(cat.id)}
                    >
                      <span className="tags-category-swatch" style={{ background: cat.color }} />
                      <span className="tags-category-name">{builtInCategoryName(t, cat)}</span>
                      {entities.length > 0 && (
                        <span className="tags-category-count" title={t('tags.countsTitle', { entities: t('tags.entityCount', { count: entities.length }), occurrences: t('tags.occurrenceCount', { count: totalOccs }) })}>
                          {entities.length}
                        </span>
                      )}
                      {!cat.isBuiltIn && (
                        <button
                          className="tags-item-delete"
                          onClick={(e) => { e.stopPropagation(); deleteTagCategory(cat.id); }}
                          title={t('tags.deleteCategory')}
                          aria-label={t('tags.deleteCategoryNamed', { name: builtInCategoryName(t, cat) })}
                        >
                          &times;
                        </button>
                      )}
                      {entities.length > 0 && (
                        <span className={`tags-category-chevron${isExpanded ? ' expanded' : ''}`}>&#9662;</span>
                      )}
                    </div>

                    {isExpanded && entities.length > 0 && (
                      <div className="tags-category-items">
                        {entities.map((entity) => {
                          const entityOccs = occurrencesByTag.get(entity.id) || [];
                          const isEntityExpanded = expandedTagId === entity.id;
                          return (
                            <div
                              key={entity.id}
                              className={`tags-item-wrap${isEntityExpanded ? ' tags-item-editing' : ''}`}
                              ref={el => {
                                if (el) tagItemRefs.current.set(entity.id, el);
                                else tagItemRefs.current.delete(entity.id);
                              }}
                            >
                              <div className="tags-item">
                                <span
                                  className="tags-item-text tags-entity-name"
                                  onClick={() => setExpandedTagId(isEntityExpanded ? null : entity.id)}
                                  title={t('tags.clickToEdit')}
                                >
                                  {entity.name}
                                </span>
                                <span className="tags-entity-occ-count" title={t('tags.occurrenceCount', { count: entityOccs.length })}>
                                  {entityOccs.length}
                                </span>
                                <button
                                  className="tags-item-delete"
                                  onClick={() => handleDeleteEntity(entity.id)}
                                  title={t('tags.deleteEntity')}
                                  aria-label={t('tags.deleteEntityNamed', { name: entity.name })}
                                >
                                  &times;
                                </button>
                              </div>

                              {isEntityExpanded && (
                                <div className="tags-item-detail">
                                  <div className="tags-entity-name-row">
                                    <label className="tags-detail-label">{t('tags.name')}</label>
                                    <input
                                      className="tags-entity-name-edit"
                                      type="text"
                                      value={entity.name}
                                      onChange={(e) => updateTag(entity.id, { name: e.target.value })}
                                      aria-label={t('tags.editNameFor', { name: entity.name })}
                                    />
                                  </div>
                                  {cat.id === INTIMACY_CATEGORY_ID && (
                                    <fieldset className="tags-intimacy">
                                      <legend className="tags-detail-label">{t('tags.intimacy.requirements')}</legend>
                                      {INTIMACY_REQUIREMENTS.map((requirement) => {
                                        const current = readIntimacyRequirements(entity.intimacy);
                                        return (
                                          <label key={requirement}>
                                            <input
                                              type="checkbox"
                                              checked={current.includes(requirement)}
                                              onChange={(e) => updateTag(entity.id, {
                                                intimacy: e.target.checked
                                                  ? [...current, requirement]
                                                  : current.filter((r) => r !== requirement),
                                              })}
                                            />
                                            {intimacyRequirementLabel(requirement)}
                                          </label>
                                        );
                                      })}
                                    </fieldset>
                                  )}
                                  <textarea
                                    className="tags-item-notes"
                                    value={entity.notes}
                                    onChange={(e) => updateTag(entity.id, { notes: e.target.value })}
                                    placeholder={t('tags.notesPlaceholder')}
                                    rows={3}
                                    aria-label={t('tags.notesFor', { name: entity.name })}
                                  />
                                  {entityOccs.length > 0 && (
                                    <div className="tags-occ-list">
                                      <div className="tags-detail-label">{t('tags.occurrencesHeading', { count: entityOccs.length })}</div>
                                      {entityOccs.map((occ, i) => (
                                        <div key={`${occ.from}-${i}`} className="tags-occ-item">
                                          <span
                                            className="tags-occ-text"
                                            onClick={() => handleNavigateToOccurrence(occ.from)}
                                            title={t('tags.gotoOccurrence')}
                                          >
                                            &ldquo;{occ.text.slice(0, 40)}{occ.text.length > 40 ? '...' : ''}&rdquo;
                                          </span>
                                          {occ.sceneName && (
                                            <span className="tags-occ-scene">{occ.sceneName.slice(0, 30)}</span>
                                          )}
                                          <button
                                            className="tags-occ-remove"
                                            onClick={() => handleRemoveOccurrence(occ.tagId, occ.from, occ.to)}
                                            title={t('tags.removeOccurrence')}
                                            aria-label={t('tags.removeOccurrenceOf', { name: entity.name })}
                                          >
                                            &times;
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Add custom category */}
          {showAddForm ? (
            <div className="tags-add-form">
              <input
                type="text"
                className="tags-add-input"
                placeholder={t('tags.categoryPlaceholder')}
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddCategory()}
                autoFocus
                aria-label={t('tags.newCategoryName')}
              />
              <input
                type="color"
                className="tags-add-color"
                value={newCatColor}
                onChange={(e) => setNewCatColor(e.target.value)}
                aria-label={t('tags.newCategoryColor')}
              />
              <button className="tags-add-ok" onClick={handleAddCategory}>{t('common:add')}</button>
              <button className="tags-add-cancel" onClick={() => setShowAddForm(false)}>{t('common:cancel')}</button>
            </div>
          ) : (
            <button className="tags-add-btn" onClick={() => setShowAddForm(true)}>
              {t('tags.addCategory')}
            </button>
          )}
        </>
      )}
    </div>
  );
};

export default TagsPanel;
