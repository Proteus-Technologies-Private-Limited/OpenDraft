/**
 * Template selection and management dialog for per-document template assignment.
 * Opened from Format > Formatting Template... in the menu bar.
 *
 * Templates are categorized as:
 * - System Standard: read-only templates (e.g. Industry Standard) — cannot be edited or deleted
 * - User Defined: custom templates created by the user — fully editable
 *
 * Applying a format to a script with content asks first: FormatChangeDialog
 * says what will change, resolves conflicts (disabled elements, locked
 * formatting), offers act breaks, and the change can be undone from its toast.
 * An empty script takes the format — and its starting outline — at once.
 */

import React, { useState, useEffect } from 'react';
import { ModalOverlay } from './ModalOverlay';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { templateDescription, templateName } from '../utils/templateLabels';
import { useFormattingTemplateStore, SYSTEM_TEMPLATES, SYSTEM_TEMPLATE_LIST, findTemplate, applyDocumentTemplate } from '../stores/formattingTemplateStore';
import { INDUSTRY_STANDARD_ID } from '../stores/formattingTypes';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';
import type { FormattingTemplate } from '../stores/formattingTypes';
import TemplateEditorDialog from './TemplateEditorDialog';
import FormatChangeDialog from './FormatChangeDialog';
import SampleTemplateDialog from './SampleTemplateDialog';
import { detectTemplateConflicts } from '../utils/templateConflicts';
import { setFormat } from '../utils/formatChange';
import { adoptTemplatePageLayout, adoptTemplateSceneNumbers } from '../utils/applyScriptFormat';
import { openTextOrBinaryFile } from '../utils/fileOps';
import { binaryImportExtensions, importFilters } from '../utils/importScreenplay';
import { readSample, type SampleLayout } from '../utils/sampleTemplate';
import { offersActBreaks } from '../utils/actStructure';
import { showToast } from './Toast';
import { useSettingsStore } from '../stores/settingsStore';

import { parseTemplateSnapshot, sameTemplateDefinition } from '../utils/templateSnapshot';
import { confirmAction } from '../utils/confirmAction';

const DOCUMENT_FORMAT = '__document_format_selection__';

/** Brings a template just made from a sample into view: it is added at the end of the list. */
const showCreated = (item: HTMLElement | null) => item?.scrollIntoView({ block: 'nearest' });

interface TemplateSelectDialogProps {
  editor: Editor | null;
  onClose: () => void;
}

const TemplateSelectDialog: React.FC<TemplateSelectDialogProps> = ({ editor, onClose }) => {
  const { t } = useTranslation(['templates', 'common']);
  const {
    templates,
    activeTemplateId,
    documentTemplate,
    unreadableTemplateSnapshot,
    loadTemplates,
    createTemplate,
    updateTemplate,
    deleteTemplate,
    duplicateTemplate,
  } = useFormattingTemplateStore();

  const defaultScriptFormat = useSettingsStore((s) => s.defaultScriptFormat);

  const libraryTemplate = findTemplate(documentTemplate?.id);
  const showDocumentTemplate = !!documentTemplate && (!libraryTemplate || !sameTemplateDefinition(documentTemplate, libraryTemplate));
  const documentIsActive = !!documentTemplate && !libraryTemplate;
  const [selection, setSelection] = useState<{ id: string | null } | null>(null);
  const selectedId = selection && (selection.id !== DOCUMENT_FORMAT || showDocumentTemplate)
    ? selection.id : documentIsActive ? DOCUMENT_FORMAT : activeTemplateId;
  const setSelectedId = (id: string | null) => setSelection({ id });
  const [editingDocument, setEditingDocument] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<FormattingTemplate | null>(null);
  const [pendingChange, setPendingChange] = useState<{ from: FormattingTemplate; template: FormattingTemplate; isDocument: boolean } | null>(null);

  const [sample, setSample] = useState<{ fileName: string; layout: SampleLayout } | null>(null);
  const [readingSample, setReadingSample] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);

  useEffect(() => { loadTemplates(); }, [loadTemplates]);

  /** Pick a script and show the layout read from it. */
  const handleFromSample = async () => {
    let fileName = '';
    try {
      const file = await openTextOrBinaryFile(importFilters(), binaryImportExtensions());
      if (!file) return;
      fileName = file.name;
      setReadingSample(true);
      const layout = await readSample(file.name, file.bytes ?? file.text ?? '');
      if (!layout.scenes && !layout.acts.length) {
        showToast(t('sample.nothing', { file: fileName }), 'error');
        return;
      }
      setSample({ fileName, layout });
    } catch (err) {
      console.error('[TemplateSelectDialog] could not read the sample script', err);
      showToast(t('sample.failed', { file: fileName, message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setReadingSample(false);
    }
  };

  // Resolve which ID is currently the "active" one (null = Industry Standard)
  const resolvedActiveId = activeTemplateId || INDUSTRY_STANDARD_ID;
  // The script's own format is selected, so Apply would re-apply it.
  const reapplying = !documentIsActive && selectedId !== DOCUMENT_FORMAT
    && (selectedId || INDUSTRY_STANDARD_ID) === resolvedActiveId;

  // Resolve the selected template object — checks system templates first, then user-created.
  const getSelectedTemplate = (): FormattingTemplate => {
    if (selectedId === DOCUMENT_FORMAT && documentTemplate) return documentTemplate;
    if (!selectedId || selectedId === INDUSTRY_STANDARD_ID) {
      return INDUSTRY_STANDARD_TEMPLATE;
    }
    if (SYSTEM_TEMPLATES[selectedId]) return SYSTEM_TEMPLATES[selectedId];
    return templates.find((tpl) => tpl.id === selectedId) || INDUSTRY_STANDARD_TEMPLATE;
  };

  /** Returns true if the editor doc has no user-authored content (single empty paragraph or empty). */
  const isEmptyDoc = (): boolean => {
    if (!editor || editor.isDestroyed) return false;
    const doc = editor.state.doc;
    if (doc.childCount === 0) return true;
    if (doc.childCount === 1 && doc.firstChild?.textContent === '') return true;
    return false;
  };

  /** An empty script: take the format at once and seed its starting outline. */
  const applyToEmptyScript = (template: FormattingTemplate) => {
    const previous = useFormattingTemplateStore.getState().getActiveTemplate();
    if (!setFormat(template, template === documentTemplate)) {
      showToast(t('select.invalidDocumentApplied'), 'error');
      return;
    }
    if (isEmptyDoc()) {
      adoptTemplatePageLayout(template, previous);
      adoptTemplateSceneNumbers(template);
    }
    if (template.starterDocument && template.starterDocument.length > 0 && editor && !editor.isDestroyed && isEmptyDoc()) {
      try {
        editor.chain().focus().setContent({ type: 'doc', content: template.starterDocument as unknown as Record<string, unknown>[] }).run();
      } catch (err) {
        console.warn('[TemplateSelectDialog] failed to seed starter document', err);
      }
    }
    onClose();
  };

  /**
   * Make this template the format a new script starts on — the answer to "can I
   * set my own template as the default?" put where the writer made the
   * template, rather than only in Script Format Preferences.
   *
   * Being the default implies being one of the offered formats, so it is added
   * to the enabled list as well. It does not silence the New Screenplay picker:
   * a writer with several formats enabled means the next script could be any of
   * them, so the question is still asked with this answer already selected.
   */
  const toggleDefaultForNewScripts = (tpl: FormattingTemplate) => {
    const settings = useSettingsStore.getState();
    if (settings.defaultScriptFormat === tpl.id) {
      settings.setDefaultScriptFormat(null);
      showToast(t('select.noLongerDefault'), 'success');
      return;
    }
    if (!settings.enabledScriptFormats.includes(tpl.id)) {
      settings.setEnabledScriptFormats([...settings.enabledScriptFormats, tpl.id]);
    }
    settings.setDefaultScriptFormat(tpl.id);
    showToast(t('select.nowDefault', { name: templateName(tpl) }), 'success');
  };

  const handleApply = () => {
    const template = getSelectedTemplate();
    const isDocument = template === documentTemplate;

    if (!editor || editor.isDestroyed || isEmptyDoc()) {
      applyToEmptyScript(template);
      return;
    }

    // Re-apply (the format already in use): brings the script back in line —
    // lines that break the format's rules (say, after the template was edited
    // to lock or drop an element) and the act breaks a format written in acts
    // expects. If there is nothing of the sort, say so rather than ask.
    const current = useFormattingTemplateStore.getState().getActiveTemplate();
    if (!isDocument && template.id === current.id && sameTemplateDefinition(template, current)) {
      let worthAsking = true;
      try {
        worthAsking = detectTemplateConflicts(editor, template).hasConflicts
          || (editor.isEditable && offersActBreaks(template, editor.getJSON()));
      } catch (err) {
        console.warn('[TemplateSelectDialog] could not check the script against its format; asking anyway', err);
      }
      if (!worthAsking) {
        showToast(t('select.alreadyMatches', { name: templateName(template) }), 'info');
        onClose();
        return;
      }
    }

    setPendingChange({ from: current, template, isDocument });
  };

  // Split templates by category — SYSTEM_TEMPLATE_LIST owns the canonical order of script-type templates.
  const systemTemplates: FormattingTemplate[] = SYSTEM_TEMPLATE_LIST;
  const userTemplates: FormattingTemplate[] = templates.filter((tpl) => tpl.category !== 'system');

  const renderTemplateItem = (tpl: FormattingTemplate) => {
    const isSystem = tpl.category === 'system';
    const isSelected = (tpl.id === INDUSTRY_STANDARD_ID && (!selectedId || selectedId === INDUSTRY_STANDARD_ID))
      || tpl.id === selectedId;
    const isCurrent = !documentIsActive && tpl.id === resolvedActiveId;
    const isDefault = tpl.id === defaultScriptFormat;
    return (
      <div
        key={tpl.id}
        ref={tpl.id === createdId ? showCreated : undefined}
        className={`template-select-item${isSelected ? ' selected' : ''}`}
        onClick={() => setSelectedId(tpl.id)}
      >
        <div className="template-select-item-info">
          <span className="template-select-item-name">
            {templateName(tpl)}
            {isCurrent && <span className="template-select-current-badge">{t('select.currentBadge')}</span>}
            {isDefault && <span className="template-select-default-badge">{t('format.defaultBadge')}</span>}
          </span>
          <span className={`template-select-mode-badge template-select-mode-${tpl.mode}`}>
            {tpl.mode === 'enforce' ? t('select.modeEnforce') : t('select.modeOverride')}
          </span>
        </div>
        {tpl.description && (
          <span className="template-select-item-desc">{templateDescription(tpl)}</span>
        )}
        {/* Actions: any format can be made the one new scripts start on;
            system = duplicate only, user = edit/duplicate/delete */}
        <div className="template-select-item-actions" onClick={(e) => e.stopPropagation()}>
          <button
            className={`dialog-btn dialog-btn-sm${isDefault ? ' dialog-btn-primary' : ''}`}
            title={isDefault
              ? t('format.defaultTooltipClear')
              : t('format.defaultTooltipSet')}
            onClick={() => toggleDefaultForNewScripts(tpl)}
          >
            {isDefault ? t('format.isDefault') : t('format.makeDefault')}
          </button>
          {isSystem ? (
            <button
              className="dialog-btn dialog-btn-sm"
              onClick={async () => {
                const dup = await duplicateTemplate(tpl.id);
                setEditingTemplate(dup);
              }}
            >
              {t('select.duplicate')}
            </button>
          ) : (
            <>
              <button
                className="dialog-btn dialog-btn-sm"
                onClick={() => setEditingTemplate(tpl)}
              >
                {t('common:edit')}
              </button>
              <button
                className="dialog-btn dialog-btn-sm"
                onClick={async () => {
                  await duplicateTemplate(tpl.id);
                  showToast(t('select.duplicated'), 'success');
                }}
              >
                {t('select.duplicate')}
              </button>
              <button
                className="dialog-btn dialog-btn-sm dialog-btn-danger"
                onClick={async () => {
                  if (await confirmAction(t('select.confirmDelete', { name: templateName(tpl) }))) {
                    await deleteTemplate(tpl.id);
                    if (selectedId === tpl.id) setSelectedId(INDUSTRY_STANDARD_ID);
                    showToast(t('select.deleted'), 'success');
                  }
                }}
              >
                {t('common:delete')}
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <ModalOverlay className="template-select-overlay" onClick={onClose}>
      <div className="template-select-dialog template-select-dialog-wide" onClick={(e) => e.stopPropagation()}>
        <h3>{t('select.title')}</h3>
        <p className="template-select-hint">
          {t('select.hint')}
        </p>

        {unreadableTemplateSnapshot != null && <p className="template-select-hint" role="alert">{t('select.unreadable')}</p>}

        {/* Template list */}
        <div className="template-select-list">
          {showDocumentTemplate && documentTemplate && <>
            <div className="template-select-category">{t('select.thisDocument')}</div>
            <div className={`template-select-item document-template-card${selectedId === DOCUMENT_FORMAT ? ' selected' : ''}`}>
              <div className="template-select-item-info">
                <button className="dialog-btn" onClick={() => setSelectedId(DOCUMENT_FORMAT)}>{documentTemplate.name} {documentIsActive && <span className="template-select-current-badge">{t('select.currentBadge')}</span>}</button>
                <span className="template-select-hint">{libraryTemplate
                  ? (Date.parse(libraryTemplate.updatedAt) > Date.parse(documentTemplate.updatedAt)
                    ? t('select.libraryNewer')
                    : Date.parse(documentTemplate.updatedAt) > Date.parse(libraryTemplate.updatedAt)
                      ? t('select.savedNewer')
                      : t('select.libraryInUse'))
                  : t('select.savedWithScript')}</span>
              </div>
              <div className="template-select-item-actions">
                <button className="dialog-btn dialog-btn-sm" onClick={() => { setEditingDocument(true); setEditingTemplate(libraryTemplate || documentTemplate); }}>{libraryTemplate ? t('select.editCurrent') : t('select.editDocument')}</button>
                <button className="dialog-btn dialog-btn-sm" onClick={async () => {
                  try {
                    const copy = await createTemplate({
                      ...JSON.parse(JSON.stringify(documentTemplate)),
                      name: `${documentTemplate.name} (Copy)`, // i18n-ignore: stored as the new template's name
                      category: 'user',
                    });
                    setSelectedId(copy.id);
                    showToast(t('select.copied'), 'success');
                  } catch (err) {
                    console.warn('[TemplateSelectDialog] could not copy the document format', err);
                    showToast(
                      err instanceof Error ? err.message : t('select.copyFailed'),
                      'error',
                    );
                  }
                }}>{t('select.saveToMine')}</button>
              </div>
            </div>
          </>}
          {/* Script formats (system templates) */}
          <div className="template-select-category">{t('select.scriptFormats')}</div>
          {systemTemplates.map(tpl => renderTemplateItem(tpl))}

          {/* User Defined section */}
          <div className="template-select-category">{t('select.userDefined')}</div>
          {userTemplates.length === 0 ? (
            <div className="template-select-empty">{t('select.noCustom')}</div>
          ) : (
            userTemplates.map(tpl => renderTemplateItem(tpl))
          )}
        </div>

        {/* Template management buttons */}
        <div className="template-select-management">
          <button
            className="dialog-btn dialog-btn-primary"
            onClick={async () => {
              const created = await createTemplate({ name: 'New Template' /* i18n-ignore: stored as the new template's name */ });
              setEditingTemplate(created);
            }}
          >
            {t('select.create')}
          </button>
          <button className="dialog-btn" title={t('sample.buttonTip')} disabled={readingSample} onClick={() => { void handleFromSample(); }}>
            {t('sample.title')}…
          </button>
        </div>

        {/* Actions */}
        <div className="template-select-actions">
          <button className="dialog-btn" onClick={onClose}>{t('common:cancel')}</button>
          {/* The same button, named for what it does: picking the script's own
              format re-applies it rather than switching. */}
          {reapplying ? (
            <button className="dialog-btn dialog-btn-primary" title={t('select.reapplyTip')} onClick={handleApply}>{t('select.reapply')}</button>
          ) : (
            <button className="dialog-btn dialog-btn-primary" onClick={handleApply}>{t('common:apply')}</button>
          )}
        </div>

        {/* Template Editor sub-dialog */}
        {editingTemplate && (
          <TemplateEditorDialog
            template={editingTemplate}
            editor={editor}
            onSave={async (updated) => {
              if (!parseTemplateSnapshot(updated, updated.id)) {
                showToast(t('select.invalidSettings'), 'error');
                return;
              }
              if (editingDocument) {
                if (!applyDocumentTemplate(updated)) {
                  showToast(t('select.invalidDocumentSaved'), 'error');
                  return;
                }
                setSelectedId(DOCUMENT_FORMAT);
              } else await updateTemplate(updated.id, updated);
              setEditingDocument(false);
              setEditingTemplate(null);
              showToast(t('select.saved'), 'success');
            }}
            onCancel={() => { setEditingTemplate(null); setEditingDocument(false); }}
          />
        )}

        {sample && (
          <SampleTemplateDialog
            fileName={sample.fileName}
            sample={sample.layout}
            onCancel={() => setSample(null)}
            onCreate={async (template) => {
              const created = await createTemplate(template);
              setSample(null);
              setSelectedId(created.id);
              setCreatedId(created.id);
              showToast(t('sample.created', { apply: t('common:apply'), makeDefault: t('format.makeDefault') }), 'success');
            }}
          />
        )}

        {/* Confirm the change: what it does, conflicts, act breaks */}
        {pendingChange && editor && (
          <FormatChangeDialog
            editor={editor}
            from={pendingChange.from}
            to={pendingChange.template}
            isDocumentTemplate={pendingChange.isDocument}
            onCancel={() => setPendingChange(null)}
            onApplied={() => { setPendingChange(null); onClose(); }}
          />
        )}
      </div>
    </ModalOverlay>
  );
};

export default TemplateSelectDialog;
