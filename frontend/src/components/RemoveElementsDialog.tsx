/**
 * Tools → Remove Elements: take every element of chosen types out of the
 * script (utils/removeElements), in place as one undoable step, or into a
 * copy such as a dialogue-only script for a table read.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { registerModal } from '../utils/modalAccessibility';
import { useEditorDoc } from '../hooks/useEditorTransactions';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { useSuggestModeStore } from '../stores/suggestModeStore';
import { REVIEW_SNAPSHOT_KEY } from '../utils/reviewSave';
import { EditorState } from '@tiptap/pm/state';
import { api } from '../services/api';
import { cloudApi } from '../services/cloudApi';
import { offlineCloud } from '../services/offlineCloud';
import { buildSaveContent } from '../utils/saveContent';
import { showToast } from './Toast';
import {
  countElements, withoutSuggestionsDoc, DIALOGUE_ONLY, REMOVABLE_ELEMENTS, removedCount, removeElementsTransaction, type RemovableElement,
} from '../utils/removeElements';
import { refusedByWordsLock } from '../utils/wordsLock';

export default function RemoveElementsDialog({ editor, isCollabGuest = false, onClose }: {
  editor: Editor | null;
  /** A collaboration guest edits the host's script and cannot add scripts to a project here. */
  isCollabGuest?: boolean;
  onClose(): void;
}) {
  const { t } = useTranslation(['tools', 'editor', 'common']);
  const navigate = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);
  const doc = useEditorDoc(editor);
  const noteCount = useEditorStore((s) => s.notes.length + s.generalNotes.length);
  const title = useEditorStore((s) => s.documentTitle);
  const project = useProjectStore((s) => s.currentProject);
  const [titles, setTitles] = useState<string[]>(() => useProjectStore.getState().scripts.map((s) => s.title));
  // Suggest Changes cannot propose deleting whole elements, so removing here waits until it is off.
  const suggesting = useSuggestModeStore((s) => s.suggesting);
  const canEdit = () => !!editor && !editor.isDestroyed && editor.isEditable && !useSuggestModeStore.getState().suggesting;
  const editable = !!editor && !editor.isDestroyed && editor.isEditable && !suggesting;
  const canCopy = !!project && !isCollabGuest && (project.shared?.can_create_scripts ?? true);
  const [chosen, setChosen] = useState<Set<RemovableElement>>(new Set());
  const [notes, setNotes] = useState(false);
  const [mode, setMode] = useState<'here' | 'copy'>(editable || !canCopy ? 'here' : 'copy');
  const [copyName, setCopyName] = useState(() => t('removeElements.copyName', { title: title || t('common:untitled') }));
  const [busy, setBusy] = useState(false);

  // The project's script list is only loaded on its page, so it is fetched here.
  useEffect(() => {
    if (!project || !canCopy) return;
    let live = true;
    const client = useProjectStore.getState().isCloudProject(project.id) ? offlineCloud : api;
    client.listScripts(project.id)
      .then((list) => { if (live) setTitles(list.map((s) => s.title)); })
      .catch((err) => console.warn('[remove elements] could not list the scripts', err));
    return () => { live = false; };
  }, [project, canCopy]);
  const [problem, setProblem] = useState<string | null>(null);
  // A message about the last attempt goes once the choice it was about changes.
  useEffect(() => setProblem(null), [chosen, notes, mode, copyName]);

  // A copy is made from the script without pending suggestions, so it is counted that way too.
  const counts = useMemo(() => (doc ? countElements(mode === 'copy' ? withoutSuggestionsDoc(doc) : doc) : {}), [doc, mode]);
  const present = REMOVABLE_ELEMENTS.filter((type) => counts[type]);
  const label = (type: RemovableElement) =>
    type === 'screenplayImage' ? t('removeElements.images') : t(`editor:elements.${type}`);

  useEffect(() => {
    const opener = document.activeElement;
    const element = dialog.current;
    element?.showModal();
    const unregister = element ? registerModal(element) : () => {};
    return () => {
      element?.close();
      unregister();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  const toggle = (type: RemovableElement, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(type); else next.delete(type);
    setChosen(next);
  };

  const dialogueOnly = () => {
    setChosen(new Set(DIALOGUE_ONLY.filter((type) => counts[type])));
    if (noteCount > 0 && canCopy) setNotes(true);
    if (canCopy) setMode('copy');
  };

  const removing = [...chosen].reduce((sum, type) => sum + (counts[type] ?? 0), 0);
  const nothing = removing === 0 && !(mode === 'copy' && notes);
  const name = copyName.trim();
  const nameProblem = mode !== 'copy' ? null
    : !name ? t('removeElements.nameEmpty')
      : titles.some((s) => s.trim().toLowerCase() === name.toLowerCase()) ? t('removeElements.nameTaken', { title: name })
        : null;

  const disabled = nothing || busy || (mode === 'here' ? !editable : !canCopy || !!nameProblem);

  const apply = async () => {
    if (!editor || editor.isDestroyed || disabled) return;
    if (mode === 'here' && refusedByWordsLock()) return;
    setProblem(null);
    const source = mode === 'copy'
      ? EditorState.create({ doc: withoutSuggestionsDoc(editor.state.doc) })
      : editor.state;
    const tr = removeElementsTransaction(source, chosen, mode === 'copy' && notes);
    if (!tr) {
      setProblem(t('removeElements.wouldEmpty'));
      return;
    }
    // An element alone in an AV cell or a dual dialogue column stays, or its row or column would break.
    const removed = removedCount(source.doc, tr.doc, chosen);
    if (removed === 0 && !(mode === 'copy' && notes)) {
      setProblem(t('removeElements.allKept'));
      return;
    }
    const removedText = removed < removing
      ? t('removeElements.removedSomeKept', { count: removed, kept: removing - removed })
      : t('removeElements.removed', { count: removed });
    if (mode === 'here') {
      // The script may have become read-only, or Suggest Changes come on, since the dialog opened.
      if (!canEdit()) return;
      editor.view.dispatch(tr.scrollIntoView());
      showToast(removedText, 'success');
      onClose();
      return;
    }
    if (!project || nameProblem) return;
    setBusy(true);
    try {
      const content: Record<string, unknown> = { ...buildSaveContent(editor), ...tr.doc.toJSON() };
      if (notes) Object.assign(content, { _notes: [], _generalNotes: [] });
      // The copy starts its own history: the original's pending review is not its own.
      delete content[REVIEW_SNAPSHOT_KEY];
      const store = useProjectStore.getState();
      const cloud = store.isCloudProject(project.id);
      const created = await (cloud ? cloudApi : api).createScript(project.id, { title: name, content });
      if (cloud) store.markCloudScript(project.id, created.meta.id);
      const path = `/project/${project.id}/edit/${created.meta.id}`;
      onClose();
      // Unsaved edits here stay put: the copy is offered rather than opened over them.
      const status = useEditorStore.getState().saveStatus;
      if (status === 'unsaved' || status === 'error') {
        showToast(t('removeElements.copiedUnsaved', { title: name }), 'success', { label: t('removeElements.openCopy'), run: () => navigate(path) });
      } else {
        showToast(t('removeElements.copied', { title: name }), 'success');
        navigate(path);
      }
    } catch (err) {
      console.error('[remove elements] could not make the copy', err);
      // An error the API layer already told the writer about is not repeated.
      if (err && typeof err === 'object' && (err as { handled?: unknown }).handled === true) return;
      setProblem(t('removeElements.copyFailed', { message: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} className="external-save-review remove-elements-dialog" aria-labelledby="remove-elements-title"
      aria-describedby="remove-elements-intro" onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <h2 id="remove-elements-title">{t('removeElements.title')}</h2>
      <p id="remove-elements-intro">{t('removeElements.intro')}</p>
      {present.length === 0 && noteCount === 0 ? (
        <p>{t('removeElements.none')}</p>
      ) : (
        <>
          <button type="button" onClick={dialogueOnly}>{t('removeElements.dialogueOnly')}</button>
          <fieldset className="remove-elements-types">
            <legend>{t('removeElements.typesLegend')}</legend>
            {present.map((type) => (
              <label key={type}>
                <input type="checkbox" checked={chosen.has(type)} onChange={(e) => toggle(type, e.target.checked)} />
                {t('removeElements.item', { name: label(type), count: counts[type] })}
              </label>
            ))}
            {noteCount > 0 && (
              <label>
                <input type="checkbox" checked={notes} disabled={mode !== 'copy'} onChange={(e) => setNotes(e.target.checked)} />
                {t('removeElements.notes', { count: noteCount })}
              </label>
            )}
            {noteCount > 0 && mode !== 'copy' && <p className="remove-elements-hint">{t('removeElements.notesCopyOnly')}</p>}
          </fieldset>
          <fieldset className="remove-elements-where">
            <legend>{t('removeElements.whereLegend')}</legend>
            <label>
              <input type="radio" name="remove-elements-where" checked={mode === 'here'} disabled={!editable} onChange={() => setMode('here')} />
              {t('removeElements.here')}
            </label>
            {suggesting && <p className="remove-elements-hint">{t('removeElements.notWhileSuggesting')}</p>}
            <label>
              <input type="radio" name="remove-elements-where" checked={mode === 'copy'} disabled={!canCopy} onChange={() => setMode('copy')} />
              {t('removeElements.copy')}
            </label>
            {!canCopy && <p className="remove-elements-hint">{project ? t('removeElements.copyNotAllowed') : t('removeElements.copyNeedsProject')}</p>}
            {mode === 'copy' && canCopy && (
              <label className="remove-elements-name">
                {t('removeElements.copyNameLabel')}
                <input type="text" value={copyName} onChange={(e) => setCopyName(e.target.value)} aria-invalid={!!nameProblem}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void apply(); } }} />
              </label>
            )}
            {mode === 'copy' && canCopy && nameProblem && <p className="remove-elements-hint" role="alert">{nameProblem}</p>}
          </fieldset>
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
      <div className="dialog-actions">
        <button type="button" onClick={onClose}>{t('common:cancel')}</button>
        <button type="button" className="primary" onClick={apply} disabled={disabled}>
          {mode === 'here' ? t('removeElements.remove') : t('removeElements.makeCopy')}
        </button>
      </div>
    </dialog>
  );
}
