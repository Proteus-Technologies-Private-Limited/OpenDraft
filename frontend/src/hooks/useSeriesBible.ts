/**
 * The Story Bible shared by the open script's project, and the project's
 * scripts in its order, for the Story Bible and the reports beside it.
 * Null where there is no project of the writer's to share with: a script not
 * saved in one, or one they joined as someone's guest.
 */
import { useEffect, useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import type { ScriptMeta } from '../services/api';
import { projectApi } from '../services/projectApi';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { useSeriesBibleStore } from '../stores/seriesBibleStore';
import type { BibleEntry } from '../utils/storyBible';
import { knowledgeScenes, type KnowledgeScript } from '../utils/storyKnowledge';
import { episodeScripts } from '../utils/seriesReports';

export interface SeriesBible {
  projectId: string;
  entries: BibleEntry[];
  status: 'loading' | 'ready' | 'failed';
  /** False in a project someone else owns: its properties are theirs to change. */
  editable: boolean;
}

const NONE: BibleEntry[] = [];

export function useSeriesBible(project: { id: string; shared?: unknown } | null): SeriesBible | null {
  const projectId = project?.id ?? null;
  const editable = !project?.shared;
  const held = useSeriesBibleStore((s) => s.projectId);
  const entries = useSeriesBibleStore((s) => s.entries);
  const status = useSeriesBibleStore((s) => s.status);
  useEffect(() => {
    if (projectId) void useSeriesBibleStore.getState().load(projectId);
  }, [projectId]);
  return useMemo(() => (projectId ? {
    projectId,
    entries: held === projectId ? entries : NONE,
    status: held === projectId ? status : 'loading',
    editable,
  } : null), [projectId, held, entries, status, editable]);
}

/** The open script's project, unless the writer is a guest in someone else's. */
export function useOwnProject(isCollabGuest: boolean) {
  const project = useProjectStore((s) => s.currentProject);
  return isCollabGuest ? null : project;
}

/**
 * The scripts the open one's Story Bible is read against: every script of the
 * project in its order, only the open one with its scenes, and the open one
 * alone for its own entries.
 */
export function useOpenScripts(doc: JSONContent | null, projectId: string | null): { own: KnowledgeScript[]; series: KnowledgeScript[] } {
  const scriptId = useProjectStore((s) => s.currentScriptId);
  const title = useEditorStore((s) => s.documentTitle);
  const [listed, setListed] = useState<{ projectId: string; scripts: ScriptMeta[] } | null>(null);
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    projectApi.listScripts(projectId).then(
      (scripts) => { if (!cancelled) setListed({ projectId, scripts: episodeScripts(scripts) }); },
      (err) => console.error('[series bible] could not list the project’s scripts', err),
    );
    return () => { cancelled = true; };
  }, [projectId]);
  return useMemo(() => {
    const open: KnowledgeScript = { ...(projectId && scriptId ? { id: scriptId } : {}), title, scenes: doc ? knowledgeScenes(doc) : [] };
    const others = listed && listed.projectId === projectId ? listed.scripts : [];
    const series = others.map((s): KnowledgeScript => (s.id === scriptId ? open : { id: s.id, title: s.title, scenes: null }));
    return { own: [open], series: series.includes(open) ? series : [...series, open] };
  }, [doc, projectId, scriptId, title, listed]);
}
