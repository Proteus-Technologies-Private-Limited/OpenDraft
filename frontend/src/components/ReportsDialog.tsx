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
import { reportsFor, type ReportInput } from '../utils/scriptReports';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { analyzeScriptHealth, healthOptionsForFormat, scriptLengthFor } from '../utils/scriptHealth';
import { accessibilityHealthOptions } from '../utils/accessibilityInput';
import { actionLinesHealthOptions } from '../utils/actionLinesInput';
import { similarNamesHealthOptions } from '../utils/similarNamesInput';
import { docJSON } from '../hooks/useEditorTransactions';
import { useOpenScripts, useOwnProject, useSeriesBible } from '../hooks/useSeriesBible';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { STORY_BIBLE_KEY, readStoryBible } from '../utils/storyBible';
import { readingLanguage } from '../utils/documentLanguage';
import { printedPages } from '../utils/printedPages';
import { activeTimingOptions } from '../utils/scriptTiming';
import { readOtherEpisodes } from '../services/otherEpisodes';
import { readStorySeries } from '../stores/storySeriesStore';
import type { StorySeries } from '../utils/setupPayoff';
import ReportBrowser, { type ReportChoice } from './ReportBrowser';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import { useWriterContributions } from '../hooks/useWriterContributions';

interface Props {
  editor: Editor | null;
  isCollabGuest?: boolean;
  onClose: () => void;
}

const ReportsDialog: React.FC<Props> = ({ editor, isCollabGuest = false, onClose }) => {
  const { t } = useTranslation(['tools', 'common', 'projects']);
  const documentTitle = useEditorStore((s) => s.documentTitle);

  // The script as it was when the dialog opened, so every report reads the same text.
  const [editorDoc] = useState(() => editor?.state.doc);
  const [doc] = useState<JSONContent>(() => (editorDoc ? docJSON(editorDoc) : { type: 'doc', content: [] }));
  const contributions = useWriterContributions(doc);
  const ownProject = useOwnProject(isCollabGuest);
  const bible = useSeriesBible(ownProject);
  const scripts = useOpenScripts(editorDoc ? doc : null, bible?.projectId ?? null);

  const listed = useMemo(() => {
    const builtIn = reportsFor(doc, useFormattingTemplateStore.getState().getActiveTemplate()).map((r): ReportChoice => {
      const input = (part?: string, series?: StorySeries): ReportInput => {
        const s = useEditorStore.getState();
        const template = useFormattingTemplateStore.getState().getActiveTemplate();
        const healthOptions = r.id === 'script-health'
          ? healthOptionsForFormat(template.rules, s.sceneNumbersVisible, s.notes, scriptLengthFor(template, s.scriptPageCount)) : undefined;
        // Its pages are the printed script's, so it reads the script as it prints.
        const printed = r.id === 'clearance' && editorDoc ? withoutSuggestionsJSON(doc) : null;
        return {
          doc: printed ?? doc,
          ...(printed && editorDoc ? { pages: printedPages(editorDoc.type.schema.nodeFromJSON(printed), s.pageLayout), language: readingLanguage(printed) } : {}),
          characterProfiles: s.characterProfiles,
          tags: s.tags,
          tagCategories: s.tagCategories,
          timing: activeTimingOptions(s.pageLayout),
          notes: s.notes,
          generalNotes: s.generalNotes,
          healthFindings: healthOptions && editorDoc
            ? analyzeScriptHealth(editorDoc, { ...healthOptions, series, ...accessibilityHealthOptions(editorDoc), ...similarNamesHealthOptions(), ...actionLinesHealthOptions(editorDoc, template) }) : undefined,
          healthDialogueChecks: healthOptions?.dialogueChecks,
          shootingSchedule: s.shootingSchedule,
          productionContacts: s.productionContacts,
          budget: s.budget,
          plotlines: s.plotlines,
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
          if (r.id === 'script-health' && useEditorStore.getState().notes.some((n) => n.storyRole)) {
            const { series, unread } = await readStorySeries(ownProject);
            const table = r.build(input(part, series));
            return unread ? { ...table, summary: [table.summary, t('scriptHealth.scriptsUnread')].filter(Boolean).join(' ') } : table;
          }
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
    return { builtIn, fromPlugins };
  }, [editor, editorDoc, doc, bible, scripts, ownProject, t]);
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
