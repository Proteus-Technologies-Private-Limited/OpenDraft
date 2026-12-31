/**
 * Tools → House Style: choose how this script handles serial commas, numbers,
 * dashes and preferred spellings, and see where it departs from that
 * (utils/houseStyle). Fixes are made one at a time, or a whole rule at once
 * where the rule leaves no doubt.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import type { Node as PmNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { useTranslation } from 'react-i18next';
import { registerModal } from '../utils/modalAccessibility';
import { useEditorDoc } from '../hooks/useEditorTransactions';
import { useEditorStore } from '../stores/editorStore';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { confirmAction } from '../utils/confirmAction';
import { documentLanguage } from '../utils/documentLanguage';
import { openTextFile, saveFile } from '../utils/fileOps';
import {
  applyStyleFixes, checkHouseStyle, chicagoStyle, mergeWords, shownContext, shownFix, STYLE_CHECKS, styleFromFile, styleToFile, wordsFromText,
  wordsToText, type StyleCheck, type StyleFinding,
} from '../utils/houseStyle';
import { EMPTY_STYLE, STYLE_RULE_IDS, STYLE_RULES, type HouseStyle, type WordChoice } from '../utils/houseStyleData';
import { refusedByWordsLock } from '../utils/wordsLock';

const PREVIEW_LIMIT = 100;
const CHICAGO = 'Chicago 18'; // i18n-ignore: the manual's name and edition.
const WORD_SAMPLE = 'OK = okay, O.K.'; // i18n-ignore: a sample entry.
const STYLE_FILE = 'House Style.json'; // i18n-ignore: the same in every language, so a shared style is recognisable.

/** Spaces matter in some rules, so a finding that is only spaces shows them. */
const visible = (text: string) => (/^[ \u00a0]+$/.test(text) ? '␣'.repeat(text.length) : text);

interface WordDraft {
  text: string;
  base: readonly WordChoice[];
}

export default function HouseStyleDialog({ editor, onClose }: { editor: Editor | null; onClose(): void }) {
  const { t } = useTranslation(['tools', 'common']);
  const dialog = useRef<HTMLDialogElement>(null);
  const restoreFocus = useRef(true);
  const doc = useEditorDoc(editor);
  const style = useEditorStore((s) => s.houseStyle);
  const setStyle = useEditorStore((s) => s.setHouseStyle);
  const profiles = useEditorStore((s) => s.characterProfiles);
  const language = useEditorStore((s) => s.scriptProfile.language);
  const prose = useFormattingTemplateStore((s) => s.getActiveTemplate().scriptTypeGroup === 'Prose');
  const id = useId();
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  // The word list as the writer is typing it, and the list they started from. A
  // ref as well, since Escape can close the dialog before the box loses focus.
  const [draft, setDraftState] = useState<WordDraft | null>(null);
  const draftNow = useRef<WordDraft | null>(null);
  const setDraft = (next: WordDraft | null) => { draftNow.current = next; setDraftState(next); };
  const [badLines, setBadLines] = useState<string[]>([]);
  const editable = !!editor && !editor.isDestroyed && editor.isEditable;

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

  // The rules are about English. A script whose language is unclear gets them.
  const english = useMemo(() => {
    const found = editor && !editor.isDestroyed && doc ? documentLanguage(editor.getJSON()) : null;
    return !found || /^en\b/i.test(found);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `language` is read inside documentLanguage
  }, [editor, doc, language]);

  const { groups, total, error } = useMemo(() => {
    const byCheck = new Map<StyleCheck, StyleFinding[]>();
    if (!doc || !style) return { groups: byCheck, total: 0, error: null };
    try {
      const findings = checkHouseStyle(doc, style, { english, names: profiles.map((p) => p.name) });
      for (const finding of findings) {
        const list = byCheck.get(finding.check);
        if (list) list.push(finding);
        else byCheck.set(finding.check, [finding]);
      }
      return { groups: byCheck, total: findings.length, error: null };
    } catch (failure) {
      console.error('[house-style] check failed', failure);
      return { groups: byCheck, total: 0, error: failure instanceof Error ? failure.message : String(failure) };
    }
  }, [doc, style, english, profiles]);

  const change = (part: Partial<HouseStyle>) => {
    setStatus(null);
    setStyle({ ...(useEditorStore.getState().houseStyle ?? EMPTY_STYLE), ...part });
  };

  const start = async (next: HouseStyle) => {
    const now = useEditorStore.getState().houseStyle;
    if (now && (now.words.length || Object.keys(now.rules).length) && !(await confirmAction(t('houseStyle.confirmReplace')))) return;
    // What was left alone stays left alone.
    setStyle({ ...next, ignored: now?.ignored ?? [] });
    setDraft(null);
    setBadLines([]);
    setStatus(null);
  };

  const commitWords = () => {
    const typed = draftNow.current;
    if (!typed) return;
    const { words, bad } = wordsFromText(typed.text);
    setBadLines(bad);
    // Lines that are not entries yet stay in the box to be put right.
    setDraft(bad.length ? { text: typed.text, base: words } : null);
    const now = useEditorStore.getState().houseStyle?.words ?? [];
    const merged = mergeWords(typed.base, words, now);
    if (wordsToText(merged) !== wordsToText(now)) change({ words: merged });
  };

  const close = () => {
    commitWords();
    onClose();
  };

  const openStyle = async () => {
    try {
      const file = await openTextFile([{ name: 'JSON', extensions: ['json'] }]);
      if (!file) return;
      const opened = styleFromFile(file.content);
      if (opened) await start(opened);
      else setStatus({ text: t('houseStyle.badFile'), error: true });
    } catch (failure) {
      setStatus({ text: t('houseStyle.fileFailed', { message: failure instanceof Error ? failure.message : String(failure) }), error: true });
    }
  };

  const saveStyle = async () => {
    if (!style) return;
    try {
      const saved = await saveFile(styleToFile(style), STYLE_FILE, [{ name: 'JSON', extensions: ['json'] }], { countsAsExport: false });
      if (saved) setStatus({ text: t('houseStyle.saved') });
    } catch (failure) {
      setStatus({ text: t('houseStyle.fileFailed', { message: failure instanceof Error ? failure.message : String(failure) }), error: true });
    }
  };

  // Positions belong to the document that was checked.
  const current = (checked: PmNode | null) => !!editor && !editor.isDestroyed && editor.state.doc === checked;

  const fix = (findings: StyleFinding[]) => {
    if (!editor || !editable || !current(doc) || refusedByWordsLock()) return;
    const tr = editor.state.tr;
    const made = applyStyleFixes(tr, findings);
    if (!made) return;
    editor.view.dispatch(tr);
    setStatus({ text: t('houseStyle.fixed', { n: made }) });
  };

  const visit = (finding: StyleFinding) => {
    if (!editor || !current(doc)) return;
    restoreFocus.current = false;
    dialog.current?.close();
    onClose();
    const { state } = editor;
    editor.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, finding.from, finding.to)).scrollIntoView());
    // The page behind a modal cannot take focus until the dialog is gone.
    requestAnimationFrame(() => { if (!editor.isDestroyed) editor.view.focus(); });
  };

  const leave = (finding: StyleFinding) => {
    const now = useEditorStore.getState().houseStyle;
    if (now) change({ ignored: [...now.ignored, finding.key] });
  };

  const label = (check: StyleCheck) => t(`houseStyle.checks.${check}`);

  return (
    <dialog ref={dialog} className="external-save-review script-health-dialog house-style-dialog" aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-intro`} onCancel={(event) => { event.preventDefault(); close(); }}>
      <h2 id={`${id}-title`}>{t('houseStyle.title')}</h2>
      <p id={`${id}-intro`}>{t('houseStyle.intro')}</p>
      {!editable && <p>{t('houseStyle.readOnly')}</p>}
      <div className="house-style-start" role="group" aria-label={t('houseStyle.startFrom')}>
        <button type="button" disabled={!editable} onClick={() => { void start(chicagoStyle(prose)); }}>{CHICAGO}</button>
        <button type="button" disabled={!editable} onClick={() => { void start(EMPTY_STYLE); }}>{t('houseStyle.own')}</button>
        <button type="button" disabled={!editable} onClick={() => { void openStyle(); }}>{t('houseStyle.open')}</button>
        <button type="button" disabled={!style} onClick={() => { void saveStyle(); }}>{t('houseStyle.save')}</button>
      </div>
      <p className="house-style-hint">{prose ? t('houseStyle.chicagoHint') : `${t('houseStyle.chicagoHint')} ${t('houseStyle.scriptHint')}`}</p>
      {!english && <p>{t('houseStyle.notEnglish')}</p>}
      {status && <p role={status.error ? 'alert' : 'status'}>{status.text}</p>}

      {style && (
        <>
          <details className="house-style-section">
            <summary>{t('houseStyle.rules')}</summary>
            <div className="house-style-rules">
              {STYLE_RULE_IDS.map((rule) => (
                <label key={rule}>
                  <span>{label(rule)}</span>
                  <select value={style.rules[rule] ?? ''} disabled={!editable}
                    onChange={(event) => {
                      const rules = { ...style.rules };
                      if (event.target.value) rules[rule] = event.target.value;
                      else delete rules[rule];
                      change({ rules });
                    }}>
                    <option value="">{t('common:off')}</option>
                    {Object.entries(STYLE_RULES[rule]).map(([choice, sample]) => <option key={choice} value={choice}>{sample}</option>)}
                  </select>
                </label>
              ))}
            </div>
            {!prose && (
              <label>
                <input type="checkbox" checked={style.skipDialogue} disabled={!editable} onChange={(event) => change({ skipDialogue: event.target.checked })} />
                {t('houseStyle.skipDialogue')}
              </label>
            )}
          </details>
          <details className="house-style-section">
            <summary>{t('houseStyle.wordList', { n: style.words.length })}</summary>
            <p id={`${id}-words-hint`}>{t('houseStyle.wordHint')} <code dir="ltr">{WORD_SAMPLE}</code></p>
            <textarea aria-label={label('words')} aria-describedby={`${id}-words-hint`} value={draft?.text ?? wordsToText(style.words)} readOnly={!editable} rows={10}
              spellCheck={false} dir="auto" onChange={(event) => setDraft({ text: event.target.value, base: draft?.base ?? style.words })} onBlur={commitWords} />
            {badLines.length > 0 && <p role="alert">{t('houseStyle.badLines', { lines: badLines.slice(0, 5).join(' · ') })}</p>}
          </details>

          {error ? <p role="alert">{t('reports.buildFailed', { message: error })}</p>
            : <p role="status"><strong>{total ? t('houseStyle.found', { n: total }) : t('houseStyle.clean')}</strong></p>}
          {STYLE_CHECKS.map((check) => {
            const findings = groups.get(check);
            if (!findings) return null;
            const certain = findings.filter((f) => f.fix !== null && !f.unsure);
            return (
              <details key={check} className="house-style-section">
                <summary>{label(check)} ({findings.length})</summary>
                {certain.length > 1 && (
                  <button type="button" disabled={!editable} onClick={() => fix(certain)}>{t('houseStyle.fixAll', { n: certain.length })}</button>
                )}
                {findings.some((f) => f.unsure) && <p>{t('houseStyle.unsure')}</p>}
                <ol className="script-health-findings">
                  {findings.slice(0, PREVIEW_LIMIT).map((f, index) => (
                    <li key={`${f.from}:${index}`}>
                      <p id={`${id}-${check}-${index}`} className="shorten-excerpt" dir="auto">
                        {shownContext(f).before}<mark>{visible(f.found)}</mark>{shownContext(f).after}
                      </p>
                      {f.fix === null ? <span>{t('houseStyle.reword')}</span>
                        : <span>{t('houseStyle.change')} <strong dir="auto">{visible(shownFix(f))}</strong></span>}
                      {f.scene && <span className="script-health-context" dir="auto">{f.scene}</span>}
                      <span className="shorten-buttons" role="group" aria-labelledby={`${id}-${check}-${index}`}>
                        {f.fix !== null && <button type="button" disabled={!editable} onClick={() => fix([f])}>{t('houseStyle.fix')}</button>}
                        <button type="button" disabled={!editable} onClick={() => leave(f)}>{t('houseStyle.leave')}</button>
                        <button type="button" onClick={() => visit(f)}>{t('scriptHealth.jump')}</button>
                      </span>
                    </li>
                  ))}
                </ol>
                {findings.length > PREVIEW_LIMIT && <p>{t('houseStyle.preview', { shown: PREVIEW_LIMIT, total: findings.length })}</p>}
              </details>
            );
          })}
          {style.ignored.length > 0 && (
            <p>
              {t('houseStyle.left', { n: style.ignored.length })}{' '}
              <button type="button" disabled={!editable} onClick={() => change({ ignored: [] })}>{t('houseStyle.showLeft')}</button>
            </p>
          )}
        </>
      )}
      <div className="dialog-actions">
        <button type="button" onClick={close}>{t('common:close')}</button>
      </div>
    </dialog>
  );
}
