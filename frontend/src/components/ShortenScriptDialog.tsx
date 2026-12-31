/**
 * Tools → Shorten Script: the lines the script can lose without changing its
 * margins (utils/shortenScript). Extra spaces between words are closed up on
 * request; short last lines are listed for the writer to trim as they choose.
 */
import { useEffect, useMemo, useRef, useState, useId, type ReactNode } from 'react';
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
  closeUpSpacesIn, DEFAULT_SHORT_LINE_CHARS, EXTRA_SPACES, findShortenings, type ShortenFinding, type ShortenResult,
} from '../utils/shortenScript';
import { refusedByWordsLock } from '../utils/wordsLock';

const PREVIEW_LIMIT = 300;
const EXCERPT_CHARS = 120;
const MAX_LIMIT = 30;

/** The paragraph's opening, with each space that would come out marked. */
function SpacesExcerpt({ text, label }: { text: string; label: string }) {
  const shown = text.length > EXCERPT_CHARS ? text.slice(0, EXCERPT_CHARS) : text;
  const parts: ReactNode[] = [];
  let from = 0;
  for (const m of shown.matchAll(EXTRA_SPACES)) {
    const at = m.index! + m[1].length;
    parts.push(shown.slice(from, at), <mark key={at} className="shorten-space" title={label}>{' '}</mark>);
    from = at + 1;
  }
  parts.push(shown.slice(from), shown === text ? '' : '…');
  return <p className="shorten-excerpt" dir="auto">{parts}</p>;
}

export default function ShortenScriptDialog({ editor, onClose }: { editor: Editor | null; onClose(): void }) {
  const { t } = useTranslation(['tools', 'common', 'menu']);
  const dialog = useRef<HTMLDialogElement>(null);
  const restoreFocus = useRef(true);
  const doc = useEditorDoc(editor);
  const pageLayout = useEditorStore((s) => s.pageLayout);
  const plan = useFootnotePlan(editor);
  const listId = useId();
  const [maxChars, setMaxChars] = useState(DEFAULT_SHORT_LINE_CHARS);
  const [limitText, setLimitText] = useState(String(DEFAULT_SHORT_LINE_CHARS));
  const pagesLocked = useEditorStore((s) => s.pageLabels !== null);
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

  // A finding names its paragraph by index and position; both must still agree.
  const nodeOf = (finding: ShortenFinding) => {
    if (!editor || editor.isDestroyed) return null;
    const node = editor.state.doc.maybeChild(finding.index);
    return node && editor.state.doc.nodeAt(finding.pos) === node ? node : null;
  };

  const visit = (finding: ShortenFinding) => {
    const node = nodeOf(finding);
    if (!editor || !node) return;
    restoreFocus.current = false;
    onClose();
    // A short last line is at the end of the paragraph; extra spaces anywhere in it.
    const position = finding.kind === 'shortLine' ? finding.pos + node.nodeSize - 1 : finding.pos + 1;
    const state = editor.state;
    editor.view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(position))).scrollIntoView());
    editor.view.focus();
  };

  const closeUp = (findings: ShortenFinding[]) => {
    if (!editor || editor.isDestroyed || !canCloseUp || refusedByWordsLock()) return;
    const current = findings.filter((f) => nodeOf(f)?.textContent === f.lastLine);
    const tr = editor.state.tr;
    const removed = closeUpSpacesIn(editor.state.doc, current.map((f) => f.index), (from, to) => { tr.delete(from, to); });
    if (removed === 0) return;
    editor.view.dispatch(tr.scrollIntoView());
    setStatus(t('shorten.closedUp', { count: removed }));
  };

  const scene = (finding: ShortenFinding) => finding.scene ?? t('scriptHealth.noScene');
  const commitLimit = () => {
    const n = Math.round(Number(limitText));
    const next = Number.isFinite(n) && limitText.trim() ? Math.min(MAX_LIMIT, Math.max(1, n)) : maxChars;
    setMaxChars(next);
    setLimitText(String(next));
  };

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
      {result && pagesLocked && <p>{t('shorten.locked')}</p>}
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
                  <SpacesExcerpt text={f.lastLine} label={t('shorten.spaceMark')} />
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
            value={limitText}
            onChange={(e) => setLimitText(e.target.value)}
            onBlur={commitLimit}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitLimit(); } }}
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
        <p>{t('shorten.previewLimit', { shown: PREVIEW_LIMIT, total: Math.max(spaces.length, shortLines.length) })}</p>
      )}

      <div className="dialog-actions">
        <button type="button" onClick={onClose}>{t('common:close')}</button>
      </div>
    </dialog>
  );
}
