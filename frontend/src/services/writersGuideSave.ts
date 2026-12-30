/** Saves what was written in the Writers' Guide window, reading the project past any older copy of it. */
import type { ProjectInfo } from './api';
import { projectApi } from './projectApi';
import { guideSaves, type GuideField, type GuideTexts } from '../utils/writersGuide';

/**
 * Only the pages given are written. The premise and the pages about the series
 * are two saves, so `kept` is told what each one stored: when the second
 * fails, the first is not sent again.
 */
export async function saveWritersGuide(
  projectId: string, sent: Partial<GuideTexts>, kept: (stored: ProjectInfo, fields: GuideField[]) => void,
): Promise<void> {
  const { premise, pages } = guideSaves(sent);
  const premiseFields = Object.keys(premise) as GuideField[];
  const pageFields = Object.keys(pages) as GuideField[];
  if (premiseFields.length) {
    const { properties } = await projectApi.getProject(projectId);
    kept(await projectApi.updateProject(projectId, { properties: { ...properties, ...premise } }), premiseFields);
  }
  if (pageFields.length) kept(await projectApi.changeSeriesPitch(projectId, pages), pageFields);
}
