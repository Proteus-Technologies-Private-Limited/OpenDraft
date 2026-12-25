/**
 * Tools → Analytics → Reports…
 *
 * The built-in production reports (utils/scriptReports) and any a plugin
 * registers, for the open script, in the shared ReportBrowser.
 */
import React, { useMemo } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { useEditorStore } from '../stores/editorStore';
import { pluginRegistry } from '../plugins/registry';
import { reportsFor, type ReportInput } from '../utils/scriptReports';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { analyzeScriptHealth, healthOptionsForFormat, scriptLengthFor } from '../utils/scriptHealth';
import { accessibilityHealthOptions } from '../utils/accessibilityInput';
import { similarNamesHealthOptions } from '../utils/similarNamesInput';
import { docJSON } from '../hooks/useEditorTransactions';
import { useOpenScripts, useOwnProject, useSeriesBible } from '../hooks/useSeriesBible';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { STORY_BIBLE_KEY, readStoryBible } from '../utils/storyBible';
import { activeTimingOptions } from '../utils/scriptTiming';
import { readOtherEpisodes } from '../services/otherEpisodes';
import ReportBrowser, { type ReportChoice } from './ReportBrowser';

interface Props {
  editor: Editor | null;
  isCollabGuest?: boolean;
  onClose: () => void;
}

const ReportsDialog: React.FC<Props> = ({ editor, isCollabGuest = false, onClose }) => {
  const { t } = useTranslation(['tools', 'common', 'projects']);
  const documentTitle = useEditorStore((s) => s.documentTitle);

  const bible = useSeriesBible(useOwnProject(isCollabGuest));
  const openDoc = editor ? docJSON(editor.state.doc) : null;
  const scripts = useOpenScripts(openDoc, bible?.projectId ?? null);

  const choices = useMemo<ReportChoice[]>(() => {
    const editorDoc = editor?.state.doc;
    const doc = editorDoc ? docJSON(editorDoc) : { type: 'doc', content: [] };
    const templateId = useFormattingTemplateStore.getState().getActiveTemplate().id;
    const builtIn = reportsFor(doc, templateId).map((r): ReportChoice => {
      const input = (part?: string): ReportInput => {
        const s = useEditorStore.getState();
        const template = useFormattingTemplateStore.getState().getActiveTemplate();
        const healthOptions = r.id === 'script-health'
          ? healthOptionsForFormat(template.rules, s.sceneNumbersVisible, s.notes, scriptLengthFor(template, s.scriptPageCount)) : undefined;
        return {
          doc,
          characterProfiles: s.characterProfiles,
          tags: s.tags,
          tagCategories: s.tagCategories,
          timing: activeTimingOptions(s.pageLayout),
          notes: s.notes,
          generalNotes: s.generalNotes,
          healthFindings: healthOptions && editorDoc
            ? analyzeScriptHealth(editorDoc, { ...healthOptions, ...accessibilityHealthOptions(editorDoc), ...similarNamesHealthOptions() }) : undefined,
          healthDialogueChecks: healthOptions?.dialogueChecks,
          shootingSchedule: s.shootingSchedule,
          productionContacts: s.productionContacts,
          budget: s.budget,
          sceneFieldSetup: s.sceneFieldSetup,
          knowledge: [
            { entries: bible?.entries ?? [], scripts: scripts.series },
            { entries: readStoryBible(usePluginDataStore.getState().data[STORY_BIBLE_KEY]), scripts: scripts.own },
          ],
          title: s.documentTitle,
          part,
        };
      };
      return {
        key: `builtin:${r.id}`,
        label: r.label,
        description: r.description,
        build: async (part) => {
          const asked = input(part);
          if (!asked.budget || !r.id.startsWith('budget')) return r.build(asked);
          // Another episode's schedule can have this script's scenes on it.
          const { scriptId, scripts, unread } = await readOtherEpisodes();
          const table = r.build({ ...asked, scriptId: scriptId ?? undefined, otherEpisodes: scripts });
          return unread.length
            ? { ...table, summary: [table.summary, t('projects:seriesReports.leftOut', { titles: unread.join(', ') })].filter(Boolean).join(' · ') } : table;
        },
        parts: r.parts ? () => r.parts!(input()) : undefined,
      };
    });
    const fromPlugins = pluginRegistry.getReports().map((r): ReportChoice => ({
      key: `plugin:${r.id}`,
      label: r.label,
      description: r.description,
      // Plugins may mutate their input. Never expose the shared document cache.
      build: () => r.build({ editor, doc: editorDoc?.toJSON() ?? { type: 'doc', content: [] }, title: useEditorStore.getState().documentTitle }),
    }));
    return [...builtIn, ...fromPlugins];
  }, [editor, bible, scripts, t]);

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
