/**
 * Confirm a format change on a script that already has content.
 *
 * Opened from Format ▸ Formatting Template… → Apply. Nothing changes until the
 * writer confirms. The dialog says what the switch will actually do to this
 * script (utils/templateDiff), resolves any conflicts the old dialog handled
 * (TemplateConflictSections), and — when the new format is written in acts and
 * the script has none — offers to add act breaks at scene boundaries
 * (ActStructureEditor). After applying, a toast offers Undo.
 *
 * See docs/FORMAT_SWITCHING_PLAN.md for why: a switch that changes nothing
 * visible looked like a switch that had failed.
 */

import React, { useMemo, useState } from 'react';
import type { Editor } from '@tiptap/react';
import type { JSONContent } from '@tiptap/core';
import { Trans, useTranslation } from 'react-i18next';
import { t as i18nT } from '../i18n';
import { ModalOverlay } from './ModalOverlay';
import TemplateConflictSections from './TemplateConflictSections';
import ActStructureEditor from './ActStructureEditor';
import { showToast } from './Toast';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { resolveFootnotes, useEditorStore } from '../stores/editorStore';
import { useSuggestModeStore } from '../stores/suggestModeStore';
import { templateName } from '../utils/templateLabels';
import { diffTemplates } from '../utils/templateDiff';
import type { FieldChange, TemplateDiff } from '../utils/templateDiff';
import { detectTemplateConflicts, getEnabledElementOptions } from '../utils/templateConflicts';
import type { TemplateConflicts } from '../utils/templateConflicts';
import { actOutline, defaultActPlan, offersActBreaks, validateActPlan } from '../utils/actStructure';
import type { ActPlanEntry } from '../utils/actStructure';
import { becomesScript, runOnSpeakers } from '../utils/scriptment';
import type { ProseBecomes } from '../utils/scriptment';
import ScriptmentSection from './ScriptmentSection';
import { applyFormatChange, scenesForActs } from '../utils/formatChange';
import { refusedByWordsLock } from '../utils/wordsLock';

interface FormatChangeDialogProps {
  editor: Editor;
  from: FormattingTemplate;
  to: FormattingTemplate;
  /** True when `to` is the script's own saved format rather than a library one. */
  isDocumentTemplate: boolean;
  onCancel: () => void;
  /** Called after the change is applied, so the caller can close too. */
  onApplied: () => void;
}

const EMPTY_CONFLICTS: TemplateConflicts = { disabledElements: [], formattingViolations: [], hasConflicts: false };


function formatNumber(value: number, digits: number): string {
  return Number(value.toFixed(digits)).toString();
}

/** One rule change as a readable phrase: "Left indent 1.5″ → 2″". */
function describeChange(change: FieldChange): string {
  const { field, from, to } = change;
  const value = (v: FieldChange['from']): string => {
    if (v === null) return i18nT('templates:change.value.default');
    switch (field) {
      case 'leftIndent':
      case 'rightIndent':
      case 'firstLineIndent':
        return `${formatNumber(Number(v), 2)}″`;
      case 'marginTop':
        return formatNumber(Number(v) / 12, 1);
      case 'lineHeight':
        return `${formatNumber(Number(v), 2)}×`;
      case 'fontSize':
        return `${formatNumber(Number(v), 1)} pt`;
      case 'textAlign':
        return i18nT(`templates:change.align.${String(v) as 'left' | 'center' | 'right' | 'justify'}`);
      case 'textTransform':
        return i18nT(`templates:change.case.${String(v) as 'uppercase' | 'lowercase' | 'none'}`);
      case 'bold':
      case 'italic':
      case 'underline':
      case 'strikethrough':
      case 'numbering':
        return v ? i18nT('templates:change.value.on') : i18nT('templates:change.value.off');
      default:
        return String(v);
    }
  };
  const values = { from: value(from), to: value(to) };
  switch (field) {
    case 'leftIndent': return i18nT('templates:change.field.leftIndent', values);
    case 'rightIndent': return i18nT('templates:change.field.rightIndent', values);
    case 'firstLineIndent': return i18nT('templates:change.field.firstLineIndent', values);
    case 'textAlign': return i18nT('templates:change.field.textAlign', values);
    case 'marginTop': return i18nT('templates:change.field.marginTop', values);
    case 'lineHeight': return i18nT('templates:change.field.lineHeight', values);
    case 'textTransform': return i18nT('templates:change.field.textTransform', values);
    case 'bold': return i18nT('templates:change.field.bold', values);
    case 'italic': return i18nT('templates:change.field.italic', values);
    case 'underline': return i18nT('templates:change.field.underline', values);
    case 'strikethrough': return i18nT('templates:change.field.strikethrough', values);
    case 'fontFamily': return i18nT('templates:change.field.fontFamily', values);
    case 'fontSize': return i18nT('templates:change.field.fontSize', values);
    case 'numbering': return i18nT('templates:change.field.numbering', values);
  }
}

function DiffList({ diff }: { diff: TemplateDiff }) {
  const general: string[] = [];
  if (diff.lineSpacing) {
    general.push(i18nT('templates:change.lineSpacing', { from: formatNumber(diff.lineSpacing.from, 2), to: formatNumber(diff.lineSpacing.to, 2) }));
  }
  for (const b of diff.forcedBreaks.added) {
    general.push(b.count > 0
      ? i18nT('templates:change.breakAdded', { label: b.label, count: b.count })
      : i18nT('templates:change.breakAddedNone', { label: b.label }));
  }
  for (const b of diff.forcedBreaks.removed) {
    if (b.count > 0) general.push(i18nT('templates:change.breakRemoved', { label: b.label, count: b.count }));
  }
  if (diff.pageTime) {
    general.push(i18nT('templates:change.pageTime', { from: diff.pageTime.from, to: diff.pageTime.to }));
  }
  if (diff.mode) {
    general.push(diff.mode.to === 'enforce' ? i18nT('templates:change.modeEnforce') : i18nT('templates:change.modeOverride'));
  }

  if (!diff.elements.length && !general.length) return null;
  return (
    <ul className="format-change-list">
      {diff.elements.map((el) => (
        <li key={el.id}>
          <span className="format-change-element">{i18nT('templates:change.elementWithCount', { label: el.label, count: el.count })}</span>
          <span className="format-change-detail">{el.changes.map((c) => describeChange(c)).join(' · ')}</span>
        </li>
      ))}
      {general.map((line) => <li key={line}><span className="format-change-detail">{line}</span></li>)}
    </ul>
  );
}

const FormatChangeDialog: React.FC<FormatChangeDialogProps> = ({
  editor, from, to, isDocumentTemplate, onCancel, onApplied,
}) => {
  const { t } = useTranslation(['templates', 'common', 'messages']);
  const sceneHeadingSpacePinned = useEditorStore((s) => typeof s.sceneHeadingSpaceBefore === 'number');

  // Read the script once: the dialog is modal, so it cannot change underneath.
  const json = useMemo<JSONContent>(() => {
    try { return editor.getJSON(); } catch (err) {
      console.error('[FormatChangeDialog] could not read the script', err);
      return { type: 'doc', content: [] };
    }
  }, [editor]);

  const diff = useMemo(
    () => diffTemplates(from, to, json, { sceneHeadingSpacePinned }),
    [from, to, json, sceneHeadingSpacePinned],
  );

  const [conflicts, setConflicts] = useState<TemplateConflicts>(() => {
    try { return detectTemplateConflicts(editor, to); } catch (err) {
      console.error('[FormatChangeDialog] could not check the script against the format', err);
      return EMPTY_CONFLICTS;
    }
  });
  const [fixConflicts, setFixConflicts] = useState(true);

  const outline = useMemo(() => actOutline(to), [to]);
  // Act breaks change the text, so a script open read-only is not offered them.
  const actsOffered = useMemo(() => editor.isEditable && offersActBreaks(to, json), [editor, to, json]);
  // Re-applying the format the script already uses: the dialog is about what
  // re-applying fixes (conflicts), adds (act breaks) or, if the template's
  // definition moved on, restyles.
  const reapply = !isDocumentTemplate && from.id === to.id;
  const script = useMemo(() => scenesForActs(json), [json]);
  const [plan, setPlan] = useState<ActPlanEntry[]>(
    () => (outline ? defaultActPlan(outline, script, to.pageTimeSeconds ?? 60) : []),
  );
  const [addActs, setAddActs] = useState(true);
  // A scriptment on its way to being a script: its run-on speech becomes dialogue.
  // One line becoming several is more than a suggestion can hold, so not while suggesting.
  const suggesting = useSuggestModeStore((s) => s.suggesting);
  const scriptment = editor.isEditable && !suggesting && becomesScript(from, to);
  const speakers = useMemo(() => (scriptment ? runOnSpeakers(editor.state.doc) : []), [scriptment, editor]);
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(new Set());
  const [prose, setProse] = useState<ProseBecomes>('action');
  const [notesInFdx, setNotesInFdx] = useState(() => !!resolveFootnotes(useEditorStore.getState().pageLayout).nonPrintingInFdx);
  const spoken = speakers.map((s) => s.name).filter((name) => !leftOut.has(name));
  const rewrites = scriptment && (spoken.length > 0 || prose === 'note');
  const planProblem = actsOffered && addActs ? validateActPlan(plan) : null;
  // Act breaks are all a re-apply would do: the title says so, and a toggle
  // would only be a second Cancel.
  const actsOnly = reapply && actsOffered && !conflicts.hasConflicts && diff.noVisibleChange;
  const nothingToDo = reapply && diff.noVisibleChange
    && !(actsOffered && addActs) && !(conflicts.hasConflicts && fixConflicts);

  const fromName = templateName(from);
  const toName = templateName(to);

  const handleConfirm = () => {
    // The format alone leaves the words as they are; these don't.
    if (((conflicts.hasConflicts && fixConflicts) || (actsOffered && addActs) || rewrites) && refusedByWordsLock()) return;
    const result = applyFormatChange(editor, {
      template: to,
      isDocumentTemplate,
      conflicts: conflicts.hasConflicts && fixConflicts ? conflicts : null,
      acts: actsOffered && addActs && outline ? { plan, outline } : null,
      scriptment: rewrites ? { prose, speakers: spoken } : null,
      notesInFdx: rewrites && prose === 'note' ? notesInFdx : undefined,
    });
    if (!result.ok) {
      showToast(t('select.invalidDocumentApplied'), 'error');
      return;
    }
    const message = result.scriptmentFailed ? t('scriptment.failed', { name: toName }) : reapply
      ? (result.actsAdded ? t('change.reappliedWithActs', { name: toName }) : t('change.reapplied', { name: toName }))
      : result.actsAdded
        ? t('change.doneWithActs', { name: toName })
        : t('change.done', { name: toName });
    showToast(message, result.scriptmentFailed ? 'error' : 'success', {
      label: t('change.undo'),
      run: () => {
        const outcome = result.undo();
        if (outcome === 'stale') { showToast(t('change.undoStale'), 'info'); return; }
        if (reapply) {
          if (outcome === 'full') showToast(t('change.reapplyUndone'), 'success');
          else if (outcome === 'formatOnly') showToast(t('change.reapplyUndoneEdited'), 'info');
        } else if (outcome === 'full') showToast(t('change.undone', { name: fromName }), 'success');
        else if (outcome === 'formatOnly') showToast(t('change.undoneFormatOnly', { name: fromName }), 'info');
      },
    });
    onApplied();
  };

  return (
    <ModalOverlay className="template-conflict-overlay" onClick={onCancel}>
      <div
        className="template-conflict-dialog format-change-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="format-change-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="format-change-title">{reapply ? t('change.reapplyTitle', { name: toName }) : t('change.title', { name: toName })}</h3>
        {reapply ? (
          <p className="template-conflict-desc">{t('change.reapplyIntro', { name: toName })}</p>
        ) : (
          <p className="template-conflict-desc">
            <Trans
              ns="templates"
              i18nKey="change.intro"
              values={{ from: fromName, to: toName }}
              components={{ strong: <strong /> }}
            />
          </p>
        )}

        {/* A re-apply restyles nothing unless the template changed since. */}
        {!(reapply && diff.noVisibleChange) && (
          <div className="template-conflict-section">
            <h4>{t('change.whatChanges')}</h4>
            {diff.noVisibleChange && !rewrites && (
              <p className="template-conflict-section-desc format-change-same">
                {actsOffered ? t('change.noVisibleActs', { from: fromName }) : t('change.noVisible', { from: fromName })}
              </p>
            )}
            <DiffList diff={diff} />
          </div>
        )}

        {conflicts.hasConflicts && (
          <>
            <label className="template-conflict-checkbox format-change-toggle">
              <input type="checkbox" checked={fixConflicts} onChange={(e) => setFixConflicts(e.target.checked)} />
              <span>{t('change.fixConflicts')}</span>
            </label>
            <TemplateConflictSections
              conflicts={conflicts}
              enabledElements={getEnabledElementOptions(to)}
              onChange={setConflicts}
              disabled={!fixConflicts}
            />
          </>
        )}

        {scriptment && (
          <ScriptmentSection speakers={speakers} leftOut={leftOut} onLeftOut={setLeftOut} prose={prose} onProse={setProse}
            notesInFdx={notesInFdx} onNotesInFdx={setNotesInFdx} />
        )}

        {actsOffered && outline && (
          <div className="template-conflict-section">
            {!actsOnly && <h4>{t('acts.title')}</h4>}
            <p className="template-conflict-section-desc">{t('acts.descOffered', { name: toName, newAct: t('messages:elements.newAct'), endOfAct: t('messages:elements.endOfAct') })}</p>
            {!actsOnly && (
              <label className="template-conflict-checkbox format-change-toggle">
                <input type="checkbox" checked={addActs} onChange={(e) => setAddActs(e.target.checked)} />
                <span>{t('acts.addToggle')}</span>
              </label>
            )}
            {addActs && (
              <ActStructureEditor outline={outline} script={script} plan={plan} onChange={setPlan} />
            )}
          </div>
        )}

        <p className="template-conflict-section-desc format-change-undo-note">{t('change.undoNote')}</p>

        <div className="template-conflict-actions">
          <button type="button" className="dialog-btn" onClick={onCancel}>{t('common:cancel')}</button>
          <button
            type="button"
            className="dialog-btn dialog-btn-primary"
            disabled={!!planProblem || nothingToDo}
            onClick={handleConfirm}
          >
            {reapply ? t('select.reapply') : t('change.confirm')}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default FormatChangeDialog;
