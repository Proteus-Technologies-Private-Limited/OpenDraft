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
import { talkingScenesHealthOptions } from '../utils/talkingScenesInput';
import { networkHealthOptions } from '../utils/networkLevel';
import { docJSON } from '../hooks/useEditorTransactions';
import { useOpenScripts, useOwnProject, useSeriesBible } from '../hooks/useSeriesBible';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { STORY_BIBLE_KEY, readStoryBible } from '../utils/storyBible';
import { readingLanguage } from '../utils/documentLanguage';
import { pageSpans, scriptPages } from '../utils/printedPages';
import { CHANGE_TIMES, DEFAULT_CHANGE_TIME } from '../utils/actorSceneReport';
import { untaggedCosts } from '../utils/costlyScenesReport';
import { untaggedImpact } from '../utils/environmentReport';
import { findTagSuggestions } from '../utils/tagSuggestions';
import { scriptIsEnglish } from '../utils/acceptTagSuggestions';
import { activeTimingOptions, formatSceneDuration } from '../utils/scriptTiming';
import { readOtherEpisodes } from '../services/otherEpisodes';
import { readStorySeries } from '../stores/storySeriesStore';
import type { StorySeries } from '../utils/setupPayoff';
import ReportBrowser, { type ReportChoice } from './ReportBrowser';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import VoicePairPicker from './VoicePairPicker';
import WriterSplitDialog from './WriterSplitDialog';
import { canEditScript } from '../utils/storyboardUpload';
import { useWriterContributions } from '../hooks/useWriterContributions';

interface Props {
  editor: Editor | null;
  isCollabGuest?: boolean;
  onClose: () => void;
}

const ReportsDialog: React.FC<Props> = ({ editor, isCollabGuest = false, onClose }) => {
  const { t } = useTranslation(['tools', 'common', 'projects', 'story', 'messages']);
  const documentTitle = useEditorStore((s) => s.documentTitle);

  // The script as it was when the dialog opened, so every report reads the same text.
  // Read again after scenes are given to writers from here (WriterSplitDialog).
  const [editorDoc, setEditorDoc] = useState(() => editor?.state.doc);
  const readAgain = () => setEditorDoc(editor?.state.doc);
  const doc = useMemo<JSONContent>(() => (editorDoc ? docJSON(editorDoc) : { type: 'doc', content: [] }), [editorDoc]);
  const [splitting, setSplitting] = useState(false);
  const [voices, setVoices] = useState<string[]>();
  const [changeTime, setChangeTime] = useState<number>(DEFAULT_CHANGE_TIME);
  // The other window changes this one too, and its reports count by it.
  const sceneFieldSetup = useEditorStore((s) => s.sceneFieldSetup);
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
        // Their pages are the printed script's, so they read the script as it prints.
        const printed = r.printedPages && editorDoc ? withoutSuggestionsJSON(doc) : null;
        const printedDoc = printed && editorDoc ? editorDoc.type.schema.nodeFromJSON(printed) : null;
        const suggestions = (dismissed: readonly string[]) => (printedDoc
          ? findTagSuggestions({ doc: printedDoc, tags: s.tags, tagCategories: s.tagCategories, dismissed, english: scriptIsEnglish(printedDoc) }) : []);
        return {
          doc: printed ?? doc,
          ...(printed ? { language: readingLanguage(printed) } : {}),
          ...(printedDoc && r.id !== 'actor-scene' ? scriptPages(printedDoc, s.pageLayout) : {}),
          ...(printedDoc && r.id === 'costly-scenes' ? {
            untagged: untaggedCosts(printedDoc, suggestions(s.dismissedTagSuggestions)),
          } : {}),
          ...(printedDoc && r.id === 'environment' ? {
            untagged: untaggedImpact(printedDoc, suggestions([]), s.dismissedTagSuggestions, scriptIsEnglish(printedDoc)),
          } : {}),
          ...(printedDoc && r.id === 'actor-scene' ? { pageSpans: pageSpans(printedDoc, s.pageLayout), changeTime } : {}),
          characterProfiles: s.characterProfiles,
          tags: s.tags,
          tagCategories: s.tagCategories,
          timing: activeTimingOptions(s.pageLayout),
          notes: s.notes,
          generalNotes: s.generalNotes,
          healthFindings: healthOptions && editorDoc
            ? analyzeScriptHealth(editorDoc, { ...healthOptions, series, ...networkHealthOptions(editorDoc, template), ...accessibilityHealthOptions(editorDoc), ...similarNamesHealthOptions(), ...actionLinesHealthOptions(editorDoc, template), ...talkingScenesHealthOptions(template) }) : undefined,
          healthDialogueChecks: healthOptions?.dialogueChecks,
          shootingSchedule: s.shootingSchedule,
          productionContacts: s.productionContacts,
          budget: s.budget,
          shootLog: s.shootLog,
          musicCueSheet: s.musicCueSheet,
          promptBook: s.promptBook,
          distribution: s.distribution,
          lineNotes: s.lineNotes,
          plotlines: s.plotlines,
          sceneFieldSetup,
          knowledge: [
            { entries: bible?.entries ?? [], scripts: scripts.series },
            { entries: readStoryBible(usePluginDataStore.getState().data[STORY_BIBLE_KEY]), scripts: scripts.own },
          ],
          title: s.documentTitle,
          voicePair: voices,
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
          // Not shared in a live session, so an empty table would read as nobody being on the list.
          if (isCollabGuest && r.id.startsWith('distribution')) return { ...r.build(asked), summary: t('distribution.live') };
          if (isCollabGuest && r.id === 'line-notes') return { ...r.build(asked), summary: t('lineNotes.live') };
          if (!asked.budget || !r.id.startsWith('budget')) return r.build(asked);
          // Another episode's schedule can have this script's scenes on it.
          const { scriptId, scripts, unread } = await readOtherEpisodes();
          const table = r.build({ ...asked, scriptId: scriptId ?? undefined, otherEpisodes: scripts });
          return unread.length
            ? { ...table, summary: [table.summary, t('projects:seriesReports.leftOut', { titles: unread.join(', ') })].filter(Boolean).join(' · ') } : table;
        },
        parts: r.parts ? () => r.parts!(input()) : undefined,
        whole: r.whole,
        controls: r.id === 'writer-split' && canEditScript(editor) ? (
          <button type="button" className="sp-btn reports-control" onClick={() => setSplitting(true)}>{t('story:writerSplit.open')}</button>
        ) : r.id === 'character-voices' ? <VoicePairPicker doc={doc} value={voices} onChange={setVoices} /> : r.id === 'actor-scene' ? (
          <label className="reports-part">
            <span>{t('messages:reports.actorScene.changeTime')}</span>
            <select value={changeTime} onChange={(e) => setChangeTime(Number(e.target.value))}>
              {CHANGE_TIMES.map((seconds) => <option key={seconds} value={seconds}>{formatSceneDuration(seconds)}</option>)}
            </select>
          </label>
        ) : undefined,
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
  }, [editor, editorDoc, doc, bible, scripts, isCollabGuest, sceneFieldSetup, ownProject, voices, changeTime, t]);
  const choices = useMemo<ReportChoice[]>(
    () => [...listed.builtIn, contributions, ...listed.fromPlugins], [listed, contributions]);

  return (
    <>
      <ReportBrowser
        title={t('reports.title')}
        choices={choices}
        initial="builtin:scenes"
        sourceTitle={documentTitle}
        onClose={onClose}
      />
      {splitting && editor && (
        <WriterSplitDialog editor={editor} onClose={() => { setSplitting(false); readAgain(); }} onTakenBack={readAgain} />
      )}
    </>
  );
};

export default ReportsDialog;
