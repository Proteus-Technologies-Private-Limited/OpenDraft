/**
 * Tools → Shorten Script: the lines the script can lose without changing its
 * margins (utils/shortenScript). Extra spaces between words are closed up on
 * request; short last lines are listed for the writer to trim as they choose.
 */
import { useEffect, useMemo, useRef, useState, useId } from 'react';
import type { Editor } from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';
import { useTranslation } from 'react-i18next';
import { registerModal } from '../utils/modalAccessibility';
import { useEditorDoc } from '../hooks/useEditorTransactions';
import { useFootnotePlan } from '../hooks/useFootnotePlan';
import { useEditorStore } from '../stores/editorStore';
import { useSuggestModeStore } from '../stores/suggestModeStore';
import { activeTemplateHints } from '../editor/pagination';
import {
  closeUpSpacesIn, DEFAULT_SHORT_LINE_CHARS, findShortenings, type ShortenFinding, type ShortenResult,
} from '../utils/shortenScript';

const PREVIEW_LIMIT = 300;
const EXCERPT_CHARS = 120;
const MAX_LIMIT = 30;

const excerpt = (text: string) => (text.length > EXCERPT_CHARS ? `${text.slice(0, EXCERPT_CHARS)}…` : text);

export default function ShortenScriptDialog({ editor, onClose }: { editor: Editor | null; onClose(): void }) {
  const { t } = useTranslation(['tools', 'common', 'menu']);
  const dialog = useRef<HTMLDialogElement>(null);
  const restoreFocus = useRef(true);
  const doc = useEditorDoc(editor);
  const pageLayout = useEditorStore((s) => s.pageLayout);
  const plan = useFootnotePlan(editor);
  const listId = useId();
  const [maxChars, setMaxChars] = useState(DEFAULT_SHORT_LINE_CHARS);
  const [status, setStatus] = useState<string | null>(null);
  const editable = !!editor && !editor.isDestroyed && editor.isEditable;
  // A suggestion leaves the spaces in the text until it is accepted, so nothing would close up.
  const suggesting = useSuggestModeStore((st) => st.suggesting);
  const canCloseUp = editable && !suggesting;

  const { result, error } = useMemo((): { result: ShortenResult | null; error: string | null } => {
    if (!doc) return { result: null, error: null };
    try {
      return { result: findShortenings(doc, pageLayout, activeTemplateHints(), { maxChars, plan }), error: null };
    } catch (failure) {
      console.error('[shorten] could not measure the script', failure);
      return { result: null, error: failure instanceof Error ? failure.message : String(failure) };
    }
  }, [doc, pageLayout, maxChars, plan]);

  useEffect(() => {
    const opener = document.activeElement;
    const element = dialog.current;
    element?.showModal();
    const unregister = element ? registerModal(element) : () => {};
    return () => {
      element?.close();
      unregister();
      if (restoreFocus.current && opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  const spaces = result?.findings.filter((f) => f.kind === 'spaces') ?? [];
  const shortLines = result?.findings.filter((f) => f.kind === 'shortLine') ?? [];

  const visit = (finding: ShortenFinding) => {
    if (!editor || editor.isDestroyed || !doc) return;
    const node = editor.state.doc.maybeChild(finding.index);
    if (!node) return;
    restoreFocus.current = false;
    onClose();
    // A short last line is at the end of the paragraph; extra spaces anywhere in it.
    const position = finding.kind === 'shortLine' ? finding.pos + node.nodeSize - 1 : finding.pos + 1;
    const state = editor.state;
    editor.view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(position))).scrollIntoView());
    editor.view.focus();
  };

  const closeUp = (findings: ShortenFinding[]) => {
    if (!editor || editor.isDestroyed || !canCloseUp) return;
    const tr = editor.state.tr;
    const removed = closeUpSpacesIn(editor.state.doc, findings.map((f) => f.index), (from, to) => { tr.delete(from, to); });
    if (removed === 0) return;
    editor.view.dispatch(tr.scrollIntoView());
    setStatus(t('shorten.closedUp', { count: removed }));
  };

  const scene = (finding: ShortenFinding) => finding.scene ?? t('scriptHealth.noScene');
  const textOf = (finding: ShortenFinding) => doc?.maybeChild(finding.index)?.textContent ?? '';

  return (
    <dialog ref={dialog} className="external-save-review script-health-dialog shorten-script-dialog" aria-labelledby="shorten-title"
      aria-describedby="shorten-intro" onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <h2 id="shorten-title">{t('shorten.title')}</h2>
      <p id="shorten-intro">{t('shorten.intro')}</p>
      {error && <p role="alert">{t('shorten.failed', { message: error })}</p>}
      {result && (
        <ul className="shorten-pages" role="status">
          <li>{t('shorten.pagesNow', { count: result.pagesNow })}</li>
          {spaces.length > 0 && <li>{t('shorten.pagesSpaces', { count: result.pagesWithoutSpaces })}</li>}
          {shortLines.length > 0 && <li>{t('shorten.pagesAll', { count: result.pagesWithAll })}</li>}
        </ul>
      )}
      {status && <p role="status">{status}</p>}
      {!editable ? <p>{t('shorten.readOnly')}</p> : suggesting && <p>{t('shorten.suggesting', { mode: t('menu:tools.suggestChanges'), menu: t('menu:tools.tools') })}</p>}

      <section aria-labelledby={`${listId}-spaces`}>
        <h3 id={`${listId}-spaces`}>{t('shorten.spacesHeading')}</h3>
        <p>{spaces.length > 0 ? t('shorten.spacesIntro') : t('shorten.noSpaces')}</p>
        {spaces.length > 0 && (
          <>
            <button type="button" onClick={() => closeUp(spaces)} disabled={!canCloseUp}>{t('shorten.fixAll')}</button>
            <ol className="script-health-findings">
              {spaces.slice(0, PREVIEW_LIMIT).map((f) => (
                <li key={`s${f.index}`}>
                  <strong>{t('shorten.spacesCount', { count: f.spaces })}</strong>
                  <span className="script-health-context" dir="auto">{scene(f)}</span>
                  <p className="shorten-excerpt" dir="auto">{excerpt(textOf(f))}</p>
                  <span className="shorten-buttons">
                    <button type="button" onClick={() => closeUp([f])} disabled={!canCloseUp}>{t('shorten.fix')}</button>
                    <button type="button" onClick={() => visit(f)}>{t('scriptHealth.jump')}</button>
                  </span>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>

      <section aria-labelledby={`${listId}-short`}>
        <h3 id={`${listId}-short`}>{t('shorten.shortHeading')}</h3>
        <label className="shorten-limit">
          {t('shorten.limit')}
          <input
            type="number"
            min={1}
            max={MAX_LIMIT}
            value={maxChars}
            onChange={(e) => {
              const n = Math.round(Number(e.target.value));
              if (Number.isFinite(n)) setMaxChars(Math.min(MAX_LIMIT, Math.max(1, n)));
            }}
          />
        </label>
        <p>{shortLines.length > 0 ? t('shorten.shortIntro') : t('shorten.noShort')}</p>
        {shortLines.length > 0 && (
          <ol className="script-health-findings">
            {shortLines.slice(0, PREVIEW_LIMIT).map((f) => (
              <li key={`l${f.index}`}>
                <strong dir="auto">{t('shorten.lastLine', { text: f.lastLine })}</strong>
                <span className="script-health-context" dir="auto">
                  {t('shorten.chars', { count: f.chars })} · {scene(f)}
                </span>
                <button type="button" onClick={() => visit(f)}>{t('scriptHealth.jump')}</button>
              </li>
            ))}
          </ol>
        )}
      </section>
      {(spaces.length > PREVIEW_LIMIT || shortLines.length > PREVIEW_LIMIT) && (
        <p>{t('reports.previewLimit', { shown: PREVIEW_LIMIT, total: Math.max(spaces.length, shortLines.length) })}</p>
      )}

      <div className="dialog-actions">
        <button type="button" onClick={onClose}>{t('common:close')}</button>
      </div>
    </dialog>
  );
}
