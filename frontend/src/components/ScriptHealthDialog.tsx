import { useEffect, useMemo, useRef, useState, useId } from 'react';
import { registerModal } from '../utils/modalAccessibility';
import type { Editor } from '@tiptap/react';
import type { Node as PmNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { useTranslation } from 'react-i18next';
import { useEditorDoc } from '../hooks/useEditorTransactions';
import { useEditorStore } from '../stores/editorStore';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { useLocationStore } from '../stores/locationStore';
import { accessibilityHealthOptions, accessibilitySwitch } from '../utils/accessibilityInput';
import { actionLinesHealthOptions, actionLinesSwitch } from '../utils/actionLinesInput';
import { similarNamesHealthOptions, similarNamesSwitch } from '../utils/similarNamesInput';
import { readTalkingLimit, setTalkingLimits, talkingLimits, talkingScenesHealthOptions, talkingScenesSwitch, TALKING_LIMIT_RANGE } from '../utils/talkingScenesInput';
import type { TalkingLimits } from '../utils/talkingScenes';
import { networkHealthOptions, networkLevelApplies } from '../utils/networkLevel';
import { NETWORK_LEVELS, type NetworkLevel } from '../utils/scriptProfile';
import { analyzeScriptHealth, healthOptionsForFormat, scriptLengthFor, type HealthFinding } from '../utils/scriptHealth';
import { healthFindingMessage, reportToCsv, scriptHealthReport } from '../utils/scriptReports';
import { sanitizeExportFilename } from '../utils/exportFilename';
import { useStorySeries } from '../hooks/useStorySeries';
import { allRead, useStorySeriesStore } from '../stores/storySeriesStore';
import { saveFile } from '../utils/fileOps';
import Select from './Select';

const PREVIEW_LIMIT = 300;

/** A limit of the talking scenes check. What can't be used is left out until the field is left, then put back. */
function LimitField({ limit, label, value, onChange }: { limit: keyof TalkingLimits; label: string; value: number; onChange(value: number): void }) {
  const [text, setText] = useState(String(value));
  return (
    <label className="shorten-limit">
      {label}
      <input type="number" {...TALKING_LIMIT_RANGE[limit]} value={text} onBlur={() => setText(String(value))}
        onChange={(event) => {
          setText(event.target.value);
          const next = readTalkingLimit(limit, event.target.value);
          if (next !== null) onChange(next);
        }} />
    </label>
  );
}

export default function ScriptHealthDialog({ editor, isCollabGuest = false, onClose }: { editor: Editor | null; isCollabGuest?: boolean; onClose(): void }) {
  const { t } = useTranslation(['tools', 'common']);
  const dialog = useRef<HTMLDialogElement>(null);
  const restoreFocus = useRef(true);
  const doc = useEditorDoc(editor);
  const notes = useEditorStore((state) => state.notes);
  const sceneNumbersVisible = useEditorStore((state) => state.sceneNumbersVisible);
  const documentTitle = useEditorStore((state) => state.documentTitle);
  const pageCount = useEditorStore((state) => state.scriptPageCount);
  const template = useFormattingTemplateStore((state) => state.getActiveTemplate());
  const findingId = useId();
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean; doc: PmNode | null } | null>(null);
  const [busy, setBusy] = useState(false);
  // The project's pictures and the script's language, for the accessibility checks.
  const beats = useEditorStore((state) => state.beats);
  const boards = useEditorStore((state) => state.visualBoards);
  const characters = useEditorStore((state) => state.characterProfiles);
  const profile = useEditorStore((state) => state.scriptProfile);
  const locations = useLocationStore((state) => state.locations);
  const [accessibilityOn, setAccessibilityOn] = useState(accessibilitySwitch.isOn);
  const [similarNamesOn, setSimilarNamesOn] = useState(similarNamesSwitch.isOn);
  const series = useStorySeries(isCollabGuest, notes.some((note) => note.storyRole));
  const [actionLinesOn, setActionLinesOn] = useState(actionLinesSwitch.isOn);
  const [talkingScenesOn, setTalkingScenesOn] = useState(talkingScenesSwitch.isOn);
  const [limits, setLimits] = useState(talkingLimits);
  const pageLayout = useEditorStore((state) => state.pageLayout);
  const networkLevel = profile.networkLevel;
  const options = useMemo(() => ({
    series,
    ...healthOptionsForFormat(template.rules, sceneNumbersVisible, notes, scriptLengthFor(template, pageCount)),
    ...(doc ? networkHealthOptions(doc, template, networkLevel) : {}),
    ...(doc ? accessibilityHealthOptions(doc, accessibilityOn) : {}),
    ...similarNamesHealthOptions(similarNamesOn),
    ...(doc ? actionLinesHealthOptions(doc, template, actionLinesOn) : {}),
    ...talkingScenesHealthOptions(template, talkingScenesOn, limits),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the project data is read through accessibilityHealthOptions, similarNamesHealthOptions, actionLinesHealthOptions and talkingScenesHealthOptions; these name it as a dependency
  }), [series, template, sceneNumbersVisible, notes, pageCount, doc, accessibilityOn, similarNamesOn, actionLinesOn, networkLevel, talkingScenesOn, limits, pageLayout, beats, boards, characters, profile, locations]);
  const unread = useStorySeriesStore((state) => !allRead(state));
  const actionLinesSkipped = actionLinesOn && !options.actionLines;
  const talkingScenesSkipped = talkingScenesOn && !options.talkingScenes;
  const changeLimit = (limit: keyof TalkingLimits) => (value: number) => {
    const next = { ...limits, [limit]: value };
    setTalkingLimits(next);
    setLimits(next);
  };
  const { findings, error } = useMemo(() => {
    try {
      return { findings: doc ? analyzeScriptHealth(doc, options) : [], error: null };
    } catch (failure) {
      // An optional report must not take down the editor on malformed metadata.
      return { findings: [], error: failure instanceof Error ? failure.message : String(failure) };
    }
  }, [doc, options]);
  // Keep an operation's result through a racing refresh; the next document
  // edit clears it. In particular, never silently discard an export failure.
  const visibleFeedback = feedback && feedback.doc === doc ? feedback : null;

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

  const current = () => {
    if (!editor || editor.isDestroyed || editor.state.doc !== doc) {
      setFeedback({ text: t('scriptHealth.changed'), doc: editor?.state.doc ?? null });
      return false;
    }
    return true;
  };
  const visit = (finding: HealthFinding) => {
    if (!current() || !editor || !doc) return;
    restoreFocus.current = false;
    dialog.current?.close();
    onClose();
    if (finding.position === null) {
      const state = useEditorStore.getState();
      if (finding.noteId) {
        state.setNoteFilter({ elementType: null, contextLabel: null, color: null, noteId: finding.noteId ?? null });
        if (!state.scriptNotesOpen) state.toggleScriptNotes();
      }
      return;
    }
    const position = Math.min(Math.max(finding.position, 0), doc.content.size);
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.near(doc.resolve(position))).scrollIntoView());
    // Once the dialog is gone: the page behind it cannot take focus before.
    requestAnimationFrame(() => { if (!editor.isDestroyed) editor.view.focus(); });
  };
  const networkLabels: Record<NetworkLevel, string> = {
    broadcast: t('scriptHealth.networkBroadcast'),
    basicCable: t('scriptHealth.networkBasicCable'),
    premium: t('scriptHealth.networkPremium'),
  };
  const summary = t('scriptHealth.summary', { count: findings.length });
  const exportCsv = async () => {
    if (error || !current()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const table = scriptHealthReport(findings, options.dialogueChecks);
      // i18n-ignore: keep the same disk-name fallback as ReportsDialog
      const name = sanitizeExportFilename(`${documentTitle.trim() || 'Untitled'} - ${table.title}`);
      const saved = await saveFile(reportToCsv(table), `${name}.csv`, [{ name: 'CSV', extensions: ['csv'] }]);
      if (saved) setFeedback({ text: t('reports.exported', { title: table.title }), doc: editor?.state.doc ?? null });
    } catch (error) {
      console.error('[script-health] export failed', error);
      setFeedback({ text: t('reports.exportFailed', { message: error instanceof Error ? error.message : String(error) }), error: true, doc: editor?.state.doc ?? null });
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} className="external-save-review script-health-dialog" aria-labelledby="script-health-title"
      aria-describedby={`script-health-intro${!options.dialogueChecks ? ' script-health-scope' : ''}`} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <h2 id="script-health-title">{t('scriptHealth.title')}</h2>
      <p id="script-health-intro">{t('scriptHealth.intro')}</p>
      {!options.dialogueChecks && <p id="script-health-scope">{t('scriptHealth.dialogueSkipped')}</p>}
      {error ? <p role="alert">{t('reports.buildFailed', { message: error })}</p> : <p id="script-health-summary" role="status">{summary}</p>}
      {!error && !findings.length && <p>{doc ? t('scriptHealth.clean') : t('scriptHealth.changed')}</p>}
      {series === null && <p role="status">{t('scriptHealth.readingScripts')}</p>}
      {series && unread && <p>{t('scriptHealth.scriptsUnread')}</p>}
      <p>{t('scriptHealth.excerpts')}</p>
      {networkLevelApplies(template) && <>
        <div className="script-health-network">
          <label htmlFor="script-health-network">{t('scriptHealth.networkLevel')}</label>
          <Select id="script-health-network" value={networkLevel ?? ''} disabled={!editor?.isEditable}
            aria-describedby={networkLevel ? 'script-health-network-note' : undefined}
            onChange={(event) => useEditorStore.getState().updateScriptProfile({ networkLevel: (event.target.value || undefined) as NetworkLevel | undefined })}>
            <option value="">{t('scriptHealth.networkNone')}</option>
            {NETWORK_LEVELS.map((level) => <option key={level} value={level}>{networkLabels[level]}</option>)}
          </Select>
        </div>
        {networkLevel && <p id="script-health-network-note">{!options.networkLevel ? t('scriptHealth.networkSkipped')
          : networkLevel === 'premium' ? t('scriptHealth.networkPremiumNote') : t('scriptHealth.networkNote')}</p>}
      </>}
      <label className="script-health-switch">
        <input type="checkbox" checked={accessibilityOn}
          onChange={(event) => { accessibilitySwitch.set(event.target.checked); setAccessibilityOn(event.target.checked); }} />
        {t('scriptHealth.accessibilityChecks')}
      </label>
      <label className="script-health-switch">
        <input type="checkbox" checked={similarNamesOn}
          onChange={(event) => { similarNamesSwitch.set(event.target.checked); setSimilarNamesOn(event.target.checked); }} />
        {t('scriptHealth.similarNamesCheck')}
      </label>
      <label className="script-health-switch">
        <input type="checkbox" checked={actionLinesOn} aria-describedby={actionLinesSkipped ? 'script-health-action-lines' : undefined}
          onChange={(event) => { actionLinesSwitch.set(event.target.checked); setActionLinesOn(event.target.checked); }} />
        {t('scriptHealth.actionLinesCheck')}
      </label>
      {actionLinesSkipped && <p id="script-health-action-lines">{t('scriptHealth.actionLinesSkipped')}</p>}
      <label className="script-health-switch">
        <input type="checkbox" checked={talkingScenesOn} aria-describedby={talkingScenesSkipped ? 'script-health-talking' : undefined}
          onChange={(event) => { talkingScenesSwitch.set(event.target.checked); setTalkingScenesOn(event.target.checked); }} />
        {t('scriptHealth.talkingScenesCheck')}
      </label>
      {talkingScenesSkipped && <p id="script-health-talking">{t('scriptHealth.talkingScenesSkipped')}</p>}
      {options.talkingScenes && <div className="script-health-limits">
        <LimitField limit="speechLines" label={t('scriptHealth.speechLinesLimit')} value={limits.speechLines} onChange={changeLimit('speechLines')} />
        <LimitField limit="dialoguePages" label={t('scriptHealth.dialoguePagesLimit')} value={limits.dialoguePages} onChange={changeLimit('dialoguePages')} />
      </div>}
      {visibleFeedback && <p role={visibleFeedback.error ? 'alert' : 'status'}>{visibleFeedback.text}</p>}
      <ol className="script-health-findings">
        {findings.slice(0, PREVIEW_LIMIT).map((finding, index) => (
          <li key={`${finding.check}:${finding.position}:${index}`}>
            <strong id={`${findingId}-${index}-message`}>{healthFindingMessage(finding)}</strong>
            <span id={`${findingId}-${index}-context`} className="script-health-context" dir="auto">{finding.scene ?? t('scriptHealth.noScene')}</span>
            {finding.excerpt && <p id={`${findingId}-${index}-excerpt`} dir="auto">{finding.excerpt}</p>}
            {(finding.position !== null || finding.noteId) && <button type="button" onClick={() => visit(finding)}
              aria-describedby={`${findingId}-${index}-message ${findingId}-${index}-context${finding.excerpt ? ` ${findingId}-${index}-excerpt` : ''}`}>
              {finding.position === null && finding.noteId ? t('scriptHealth.openNotes') : t('scriptHealth.jump')}
            </button>}
          </li>
        ))}
      </ol>
      {findings.length > PREVIEW_LIMIT && <p>{t('reports.previewLimit', { shown: PREVIEW_LIMIT, total: findings.length })}</p>}
      <div className="dialog-actions">
        <button type="button" onClick={onClose}>{t('common:close')}</button>
        <button type="button" onClick={() => { void exportCsv(); }} disabled={!doc || !!error || busy}>{t('reports.exportCsv')}</button>
      </div>
    </dialog>
  );
}
