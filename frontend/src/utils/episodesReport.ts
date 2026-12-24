/**
 * Episodes report, for Tools → Analytics → Reports: each episode of a vertical
 * series with its running time, its hooks and when they land, and which side of
 * the paywall it is on (utils/episodeMarkers).
 */
import type { ReportTable } from '../plugins/registry';
import { t } from '../i18n';
import { collectEpisodes } from './episodeMarkers';
import type { ReportInput } from './scriptReports';
import { formatSceneDuration } from './scriptTiming';

export function episodesReport(input: ReportInput): ReportTable {
  const all = collectEpisodes(input.doc, input.timing);
  const episodes = all.filter((episode) => !episode.lead);
  const hasPaywall = episodes.some((episode) => episode.paid);
  const counts = {
    episodes: episodes.length,
    missing: episodes.filter((episode) => !episode.hooks.length).length,
    free: episodes.filter((episode) => !episode.paid).length,
  };
  return {
    title: t('messages:reports.episodes.label'),
    summary: hasPaywall
      ? t('messages:reports.episodes.summary', counts)
      : t('messages:reports.episodes.summaryNoPaywall', counts),
    columns: [
      '#',
      t('messages:reports.episodes.columns.episode'),
      t('messages:reports.scenes.columns.estTime'),
      t('messages:reports.episodes.columns.hooks'),
      t('messages:reports.episodes.columns.access'),
    ],
    rows: all.map((episode) => [
      episode.lead ? '' : String(episodes.indexOf(episode) + 1),
      episode.lead ? t('messages:reports.episodes.beforeFirst') : episode.heading,
      formatSceneDuration(episode.seconds),
      episode.hooks.length
        ? episode.hooks.map((hook) => `${formatSceneDuration(hook.atSeconds)} ${hook.text}`).join(' · ')
        : t('messages:reports.episodes.noHook'),
      !hasPaywall || episode.lead ? '' : episode.paid ? t('messages:reports.episodes.paid') : t('messages:reports.episodes.free'),
    ]),
    repeatColumns: 2,
  };
}
