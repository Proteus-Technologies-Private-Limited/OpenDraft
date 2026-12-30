/**
 * The setups and payoffs in the project's other scripts, for the open one:
 * null while they are being read, undefined where there are none to read (a
 * script in no project, or one the writer joined as a guest).
 */
import { useEffect, useMemo } from 'react';
import { useProjectStore } from '../stores/projectStore';
import { storySeriesOf, useStorySeriesStore } from '../stores/storySeriesStore';
import type { StorySeries } from '../utils/setupPayoff';
import { useOwnProject } from './useSeriesBible';

/** `wanted` holds back reading every script until something needs it. */
export function useStorySeries(isCollabGuest: boolean, wanted: boolean): StorySeries | null | undefined {
  const project = useOwnProject(isCollabGuest);
  const openId = useProjectStore((s) => s.currentScriptId);
  const key = useStorySeriesStore((s) => s.key);
  const scripts = useStorySeriesStore((s) => s.scripts);
  const status = useStorySeriesStore((s) => s.status);
  const projectId = project?.id;
  useEffect(() => {
    if (wanted && projectId && openId) void useStorySeriesStore.getState().load(projectId, openId);
  }, [wanted, projectId, openId]);
  return useMemo(
    () => (wanted && project && openId ? storySeriesOf({ key, scripts, status }, project, openId) : undefined),
    [wanted, project, openId, key, scripts, status],
  );
}
