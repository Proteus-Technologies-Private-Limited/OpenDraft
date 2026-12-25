/**
 * The Writer Contributions report in Tools → Analytics → Reports
 * (utils/writerContributions): the writer says which earlier drafts to
 * compare and who wrote each, and the report follows.
 */
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { JSONContent } from '@tiptap/react';
import { api } from '../services/api';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { draftText } from '../utils/draftTree';
import { contributionReport, traceScript, type ContributionView, type TracedScript } from '../utils/writerContributions';
import { loadWriterDrafts, refOf, saveWriterDrafts, type WriterDraft } from '../utils/writerDrafts';
import type { ReportChoice } from '../components/ReportBrowser';
import WriterDraftsSetup from '../components/WriterDraftsSetup';

/** The text of an earlier draft; throws when it is gone or cannot be read. */
async function readDraft(draft: WriterDraft, projectId: string | undefined, scriptId: string | null): Promise<JSONContent> {
  if (draft.kind === 'draft') {
    const tree = useEditorStore.getState().draftTree;
    if (!tree?.drafts.some((d) => d.id === draft.id && d.id !== tree.currentId)) throw new Error('draft not found');
    return draftText(tree, draft.id, { type: 'doc', content: [] });
  }
  if (!projectId || !scriptId) throw new Error('script not saved');
  const { content } = draft.kind === 'version'
    ? await api.getScriptAtVersion(projectId, draft.id, scriptId)
    : await api.getScript(projectId, draft.id);
  if (!content) throw new Error('script is empty');
  return { type: 'doc', content: (content as JSONContent).content ?? [] };
}

/** The report as a choice in the Reports dialog. */
export function useWriterContributions(doc: JSONContent): ReportChoice {
  const { t } = useTranslation(['messages', 'tools']);
  const projectId = useProjectStore((s) => s.currentProject?.id);
  const scriptId = useProjectStore((s) => s.currentScriptId);
  const [value, setValue] = useState(() => loadWriterDrafts(scriptId));
  const [view, setView] = useState<ContributionView>('writers');
  // Renaming a writer or changing the view reuses the comparison, which is the slow part.
  const traced = useRef<{ key: string; doc: JSONContent; script: Promise<TracedScript> } | null>(null);

  return useMemo(() => {
    const trace = () => {
      const key = JSON.stringify(value.drafts.map(refOf));
      if (traced.current?.key === key && traced.current.doc === doc) return traced.current.script;
      const script = Promise.all(value.drafts.map(async (draft) => {
        try {
          return await readDraft(draft, projectId, scriptId);
        } catch (err) {
          console.error('[reports] could not read an earlier draft', err);
          throw new Error(t('tools:contributions.unreadable', { draft: draft.name }));
        }
      })).then((drafts) => traceScript(drafts, doc));
      const entry = { key, doc, script };
      traced.current = entry;
      // A draft that could not be read is tried again next time.
      script.catch(() => { if (traced.current === entry) traced.current = null; });
      return script;
    };
    return {
      key: 'builtin:writer-contributions',
      label: t('reports.contributions.label'),
      description: t('reports.contributions.description'),
      build: async () => contributionReport(
        await trace(), [...value.drafts, { name: t('tools:contributions.now'), writer: value.writer }], view),
      controls: <WriterDraftsSetup value={value} view={view} onView={setView}
        onChange={(next) => { setValue(next); saveWriterDrafts(scriptId, next); }} />,
    };
  }, [doc, projectId, scriptId, t, value, view]);
}
