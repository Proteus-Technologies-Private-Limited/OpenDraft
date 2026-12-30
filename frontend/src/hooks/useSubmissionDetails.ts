import { useEffect, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { projectApi } from '../services/projectApi';
import type { ProjectInfo, ProjectProperties } from '../services/api';
import { submissionDetails, type SubmissionDetails } from '../utils/submissionPackage';

/**
 * The details a submission or a pitch is built from: the project as it is
 * saved now, not as it was when the editor opened it, then the title page.
 * Without a saved project nothing can be written back, and the details still
 * start from what the editor holds.
 */
export function useSubmissionDetails(doc: JSONContent) {
  const projectId = useProjectStore((s) => s.currentProject?.id);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [properties, setProperties] = useState<Partial<ProjectProperties> | null>(null);
  const [details, setDetails] = useState<SubmissionDetails | null>(null);
  useEffect(() => {
    let cancelled = false;
    const genres = useEditorStore.getState().scriptProfile.genres;
    // i18n-ignore: the script's own name when it has none, as every export names it
    const fallbackTitle = documentTitle || 'Untitled';
    const load = projectId
      ? projectApi.getProject(projectId).then(
        (fresh) => ({ fresh, properties: fresh.properties }),
        () => ({ fresh: null, properties: useProjectStore.getState().currentProject?.properties ?? null }),
      )
      : Promise.resolve({ fresh: null, properties: null });
    void load.then(({ fresh, properties }) => {
      if (cancelled) return;
      setProject(fresh);
      setProperties(properties);
      setDetails(submissionDetails(doc, properties, fallbackTitle, genres));
    });
    return () => { cancelled = true; };
  }, [doc, projectId, documentTitle]);

  const setDetail = (key: keyof SubmissionDetails, value: string) =>
    setDetails((prev) => (prev ? { ...prev, [key]: value } : prev));

  return { project, setProject, properties, details, setDetail };
}
