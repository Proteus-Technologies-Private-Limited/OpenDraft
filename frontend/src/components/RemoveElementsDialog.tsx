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
import { api } from '../services/api';
import { cloudApi } from '../services/cloudApi';
import { buildSaveContent } from '../utils/saveContent';
import { showToast } from './Toast';
import {
  countElements, DIALOGUE_ONLY, REMOVABLE_ELEMENTS, removeElementsTransaction, type RemovableElement,
} from '../utils/removeElements';

export default function RemoveElementsDialog({ editor, onClose }: { editor: Editor | null; onClose(): void }) {
  const { t } = useTranslation(['tools', 'editor', 'common']);
  const navigate = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);
  const doc = useEditorDoc(editor);
  const noteCount = useEditorStore((s) => s.notes.length + s.generalNotes.length);
  const title = useEditorStore((s) => s.documentTitle);
  const project = useProjectStore((s) => s.currentProject);
  const [titles, setTitles] = useState<string[]>(() => useProjectStore.getState().scripts.map((s) => s.title));
  // With Suggest Changes on, removing here proposes the deletions for review.
  const suggesting = useSuggestModeStore((s) => s.suggesting);
  const editable = !!editor && !editor.isDestroyed && editor.isEditable;
  const [chosen, setChosen] = useState<Set<RemovableElement>>(new Set());
  const [notes, setNotes] = useState(false);
  const [mode, setMode] = useState<'here' | 'copy'>(editable ? 'here' : 'copy');
  const [copyName, setCopyName] = useState(() => t('removeElements.copyName', { title: title || t('common:untitled') }));
  const [busy, setBusy] = useState(false);

  // The project's script list is only loaded on its page, so it is fetched here.
  useEffect(() => {
    if (!project) return;
    let live = true;
    const client = useProjectStore.getState().isCloudProject(project.id) ? cloudApi : api;
    client.listScripts(project.id)
      .then((list) => { if (live) setTitles(list.map((s) => s.title)); })
      .catch((err) => console.warn('[remove elements] could not list the scripts', err));
    return () => { live = false; };
  }, [project]);
  const [problem, setProblem] = useState<string | null>(null);

  const counts = useMemo(() => (doc ? countElements(doc) : {}), [doc]);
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
    if (noteCount > 0) setNotes(true);
    setMode('copy');
  };

  const removing = [...chosen].reduce((sum, type) => sum + (counts[type] ?? 0), 0);
  const nothing = removing === 0 && !(mode === 'copy' && notes);
  const canCopy = !!project;
  const name = copyName.trim();
  const nameProblem = mode !== 'copy' ? null
    : !name ? t('removeElements.nameEmpty')
      : titles.some((s) => s.trim().toLowerCase() === name.toLowerCase()) ? t('removeElements.nameTaken', { title: name })
        : null;

  const apply = async () => {
    if (!editor || editor.isDestroyed || nothing) return;
    setProblem(null);
    const tr = removeElementsTransaction(editor.state, chosen, mode === 'copy' && notes);
    if (!tr) {
      setProblem(t('removeElements.wouldEmpty'));
      return;
    }
    if (mode === 'here') {
      editor.view.dispatch(tr.scrollIntoView());
      showToast(suggesting ? t('removeElements.suggested', { count: removing }) : t('removeElements.removed', { count: removing }), 'success');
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
      const client = useProjectStore.getState().isCloudProject(project.id) ? cloudApi : api;
      const created = await client.createScript(project.id, { title: name, content });
      showToast(t('removeElements.copied', { title: name }), 'success');
      onClose();
      navigate(`/project/${project.id}/edit/${created.meta.id}`);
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
              {suggesting ? t('removeElements.hereSuggest') : t('removeElements.here')}
            </label>
            <label>
              <input type="radio" name="remove-elements-where" checked={mode === 'copy'} disabled={!canCopy} onChange={() => setMode('copy')} />
              {t('removeElements.copy')}
            </label>
            {!canCopy && <p className="remove-elements-hint">{t('removeElements.copyNeedsProject')}</p>}
            {mode === 'copy' && canCopy && (
              <label className="remove-elements-name">
                {t('removeElements.copyNameLabel')}
                <input type="text" value={copyName} onChange={(e) => setCopyName(e.target.value)} aria-invalid={!!nameProblem} />
              </label>
            )}
            {mode === 'copy' && canCopy && nameProblem && <p className="remove-elements-hint" role="alert">{nameProblem}</p>}
          </fieldset>
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
      <div className="dialog-actions">
        <button type="button" onClick={onClose}>{t('common:cancel')}</button>
        <button type="button" className="primary" onClick={apply} disabled={nothing || busy || (mode === 'here' ? !editable : !canCopy || !!nameProblem)}>
          {mode === 'here' ? (suggesting ? t('removeElements.suggest') : t('removeElements.remove')) : t('removeElements.makeCopy')}
        </button>
      </div>
    </dialog>
  );
}
