/**
 * Tools → Analytics → Reports…
 *
 * The built-in production reports (utils/scriptReports) and any a plugin
 * registers, for the open script, in the shared ReportBrowser.
 */
import React, { useMemo, useState } from 'react';
import type { Editor, JSONContent } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { useEditorStore } from '../stores/editorStore';
import { pluginRegistry } from '../plugins/registry';
import { reportsFor } from '../utils/scriptReports';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { analyzeScriptHealth, healthOptionsForFormat, scriptLengthFor } from '../utils/scriptHealth';
import { accessibilityHealthOptions } from '../utils/accessibilityInput';
import { docJSON } from '../hooks/useEditorTransactions';
import { activeTimingOptions } from '../utils/scriptTiming';
import ReportBrowser, { type ReportChoice } from './ReportBrowser';
import { useWriterContributions } from '../hooks/useWriterContributions';

interface Props {
  editor: Editor | null;
  onClose: () => void;
}

const ReportsDialog: React.FC<Props> = ({ editor, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const documentTitle = useEditorStore((s) => s.documentTitle);

  // The script as it was when the dialog opened, so every report reads the same text.
  const [editorDoc] = useState(() => editor?.state.doc);
  const [doc] = useState<JSONContent>(() => (editorDoc ? docJSON(editorDoc) : { type: 'doc', content: [] }));
  const contributions = useWriterContributions(doc);

  const listed = useMemo(() => {
    const templateId = useFormattingTemplateStore.getState().getActiveTemplate().id;
    const builtIn = reportsFor(doc, templateId).map((r): ReportChoice => ({
      key: `builtin:${r.id}`,
      label: r.label,
      description: r.description,
      build: () => {
        const s = useEditorStore.getState();
        const template = useFormattingTemplateStore.getState().getActiveTemplate();
        const healthOptions = r.id === 'script-health'
          ? healthOptionsForFormat(template.rules, s.sceneNumbersVisible, s.notes, scriptLengthFor(template, s.scriptPageCount)) : undefined;
        return r.build({
          doc,
          characterProfiles: s.characterProfiles,
          tags: s.tags,
          tagCategories: s.tagCategories,
          timing: activeTimingOptions(s.pageLayout),
          notes: s.notes,
          generalNotes: s.generalNotes,
          healthFindings: healthOptions && editorDoc
            ? analyzeScriptHealth(editorDoc, { ...healthOptions, ...accessibilityHealthOptions(editorDoc) }) : undefined,
          healthDialogueChecks: healthOptions?.dialogueChecks,
          shootingSchedule: s.shootingSchedule,
          sceneFieldSetup: s.sceneFieldSetup,
        });
      },
    }));
    const fromPlugins = pluginRegistry.getReports().map((r): ReportChoice => ({
      key: `plugin:${r.id}`,
      label: r.label,
      description: r.description,
      // Plugins may mutate their input. Never expose the shared document cache.
      build: () => r.build({ editor, doc: editorDoc?.toJSON() ?? { type: 'doc', content: [] }, title: useEditorStore.getState().documentTitle }),
    }));
    return { builtIn, fromPlugins };
  }, [editor, editorDoc, doc]);
  const choices = useMemo<ReportChoice[]>(
    () => [...listed.builtIn, contributions, ...listed.fromPlugins], [listed, contributions]);

  return (
    <ReportBrowser
      title={t('reports.title')}
      choices={choices}
      initial="builtin:scenes"
      sourceTitle={documentTitle}
      onClose={onClose}
    />
  );
};

export default ReportsDialog;
