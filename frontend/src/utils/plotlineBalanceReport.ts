/**
 * Plotline Balance, for Tools → Analytics → Reports: how much of the script
 * each plotline (utils/plotlines) carries, where it starts and ends, and the
 * longest stretch it is away for.
 */
import type { ReportTable } from '../plugins/registry';
import { t } from '../i18n';
import { plotlineIdsOf } from './plotlines';
import { collectReportScript, formatEighths, type ReportInput, type ReportScene } from './scriptReports';
import { formatSceneDuration } from './scriptTiming';

interface PlacedScene extends ReportScene {
  plotlineIds: string[];
  /** Pages and screen time before the scene. */
  startEighths: number;
  startSeconds: number;
}

interface PlotlineGap {
  eighths: number;
  /** The plotline's scenes on either side of it. */
  before: ReportScene;
  after: ReportScene;
}

const sumOf = (scenes: ReportScene[], key: 'eighths' | 'seconds') => scenes.reduce((n, scene) => n + scene[key], 0);

/** The script's scenes in order, each with where it starts. Omitted scenes are not in the script any more. */
function placedScenes(input: ReportInput): PlacedScene[] {
  const { scenes, preamble } = collectReportScript(input.doc, input.timing);
  let { eighths, seconds } = preamble;
  const placed: PlacedScene[] = [];
  for (const scene of scenes) {
    const attrs = input.doc.content?.[scene.nodeIndex]?.attrs;
    if (attrs?.omitted === true) continue;
    placed.push({ ...scene, plotlineIds: plotlineIdsOf(attrs), startEighths: eighths, startSeconds: seconds });
    eighths += scene.eighths;
    seconds += scene.seconds;
  }
  return placed;
}

/** The most pages between two of a plotline's scenes, or null when it is never away. The first of equal gaps. */
function longestGap(scenes: PlacedScene[]): PlotlineGap | null {
  let longest: PlotlineGap | null = null;
  for (let i = 1; i < scenes.length; i++) {
    const before = scenes[i - 1];
    const after = scenes[i];
    const eighths = after.startEighths - before.startEighths - before.eighths;
    if (eighths > (longest?.eighths ?? 0)) longest = { eighths, before, after };
  }
  return longest;
}

export function plotlineBalanceReport(input: ReportInput): ReportTable {
  const plotlines = input.plotlines ?? [];
  const scenes = placedScenes(input);
  const total = sumOf(scenes, 'eighths');
  const known = new Set(plotlines.map((plotline) => plotline.id));
  const loose = scenes.filter((scene) => !scene.plotlineIds.some((id) => known.has(id)));

  const size = (own: ReportScene[]) => {
    const eighths = sumOf(own, 'eighths');
    return [
      own.length, formatEighths(eighths), total > 0 ? `${((eighths / total) * 100).toFixed(1)}%` : '0%',
      formatSceneDuration(sumOf(own, 'seconds')),
    ];
  };
  const place = (scene: PlacedScene, seconds: number) =>
    t('messages:reports.plotlines.place', { number: scene.number, time: formatSceneDuration(seconds) });
  const numbers = (own: ReportScene[]) => own.map((scene) => scene.number).join(', ');

  const rows = plotlines.map((plotline) => {
    const own = scenes.filter((scene) => scene.plotlineIds.includes(plotline.id));
    const last = own[own.length - 1];
    const gap = longestGap(own);
    return [
      plotline.name.trim() || t('story:timeline.plotlineCap'), ...size(own),
      last ? place(own[0], own[0].startSeconds) : '',
      last ? place(last, last.startSeconds + last.seconds) : '',
      gap ? formatEighths(gap.eighths) : '',
      gap ? `${gap.before.number} – ${gap.after.number}` : '',
      numbers(own),
    ];
  });
  if (plotlines.length && loose.length) {
    rows.push([t('story:timeline.noPlotline'), ...size(loose), '', '', '', '', numbers(loose)]);
  }

  return {
    title: t('messages:reports.plotlines.label'),
    summary: plotlines.length
      ? t('messages:reports.plotlines.summary', { plotlines: plotlines.length, scenes: scenes.length, without: loose.length })
      : t('messages:reports.plotlines.empty'),
    columns: [
      t('story:timeline.plotlineCap'), t('messages:reports.locations.columns.scenes'), t('messages:reports.scenes.columns.length'),
      t('messages:reports.plotlines.columns.share'), t('messages:reports.scenes.columns.estTime'),
      t('messages:reports.plotlines.columns.starts'), t('messages:reports.plotlines.columns.ends'),
      t('messages:reports.plotlines.columns.gap'), t('messages:reports.plotlines.columns.between'),
      t('messages:reports.locations.columns.sceneNumbers'),
    ],
    rows,
    notes: plotlines.length ? [t('messages:reports.plotlines.note')] : undefined,
  };
}
