/**
 * Scene Status report, for Tools → Analytics → Reports: every scene with its
 * status and the script's scene fields (utils/sceneStatus), and how many
 * scenes stand at each status.
 */
import type { ReportTable } from '../plugins/registry';
import { collectReportScenes, formatEighths, plural, type ReportInput } from './scriptReports';
import { readSceneDetails, sceneFieldValue, SCENE_DETAILS_ATTR } from './sceneDetails';
import { activeSceneFieldSetup, sceneFieldName, sceneStatusName, statusById } from './sceneStatus';
import { t } from '../i18n';

export function sceneStatusReport(input: ReportInput): ReportTable {
  const setup = activeSceneFieldSetup(input.sceneFieldSetup);
  const scenes = collectReportScenes(input.doc, input.timing).map((scene) => ({
    scene,
    details: readSceneDetails(input.doc.content?.[scene.nodeIndex]?.attrs?.[SCENE_DETAILS_ATTR]),
  }));
  const counts = new Map<string, number>();
  let none = 0;
  const rows = scenes.map(({ scene, details }) => {
    const status = statusById(setup, details.status);
    if (status) counts.set(status.id, (counts.get(status.id) ?? 0) + 1);
    else none++;
    return [
      scene.number,
      scene.heading,
      status ? sceneStatusName(status) : '',
      ...setup.fields.map((f) => sceneFieldValue(details.fields, f.id)),
      formatEighths(scene.eighths),
    ];
  });
  const parts = setup.statuses
    .filter((s) => counts.has(s.id))
    .map((s) => t('messages:reports.sceneStatus.count', { status: sceneStatusName(s), count: counts.get(s.id) }));
  if (none) parts.push(t('messages:reports.sceneStatus.noStatusCount', { count: none }));
  return {
    title: t('messages:reports.sceneStatus.label'),
    summary: [plural(scenes.length, 'scene'), ...parts].join(' · '),
    columns: [
      t('messages:reports.scenes.columns.scene'),
      t('messages:reports.scenes.columns.heading'),
      t('messages:reports.sceneStatus.columns.status'),
      ...setup.fields.map(sceneFieldName),
      t('messages:reports.scenes.columns.length'),
    ],
    rows,
    repeatColumns: 2,
  };
}
