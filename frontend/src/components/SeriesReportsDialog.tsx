/**
 * A project's Series Reports…: its scripts read together as the episodes of
 * one series (utils/seriesReports), in the shared ReportBrowser — who is in
 * which episode, the locations that recur, and each episode's length.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ScriptMeta, ScriptResponse } from '../services/api';
import { SERIES_REPORTS, type Episode, type UnreadEpisode } from '../utils/seriesReports';
import { seasonReport, type SeasonItem } from '../utils/seasonBoard';
import { savedTimingOptions } from '../utils/scriptTiming';
import { useSeriesBible } from '../hooks/useSeriesBible';
import { useRoomNotesStore } from '../stores/roomNotesStore';
import ReportBrowser, { type ReportChoice } from './ReportBrowser';

interface Props {
  project: { id: string; shared?: unknown };
  projectName: string;
  /** The project's episodes in its order (utils/seriesReports, episodeScripts). With none, only the room's own reports are offered. */
  scripts: ScriptMeta[];
  readScript: (scriptId: string) => Promise<ScriptResponse>;
  /** The Season Board, when the project has one (utils/seasonBoard). */
  season?: SeasonItem[];
  /** All the project's scripts, for the titles of the board's episodes. */
  titles: ScriptMeta[];
  startWithSeason?: boolean;
  onClose: () => void;
}

const SeriesReportsDialog: React.FC<Props> = ({ project, projectName, scripts: opened, readScript, season, titles, startWithSeason, onClose }) => {
  const { t } = useTranslation(['projects', 'story']);
  // The episodes as they were when the dialog opened: the project list
  // refreshing in the background must not read every script again.
  const [scripts] = useState(opened);
  const [episodes, setEpisodes] = useState<Episode[] | null>(null);
  const [done, setDone] = useState(0);
  const [unread, setUnread] = useState<UnreadEpisode[]>([]);

  // Read once, one script at a time, as the batch export does.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const read: Episode[] = [];
      const failed: UnreadEpisode[] = [];
      for (const [i, meta] of scripts.entries()) {
        try {
          const { content } = await readScript(meta.id);
          const saved = (content ?? { type: 'doc', content: [] }) as Record<string, unknown>;
          read.push({ id: meta.id, title: meta.title, doc: saved, timing: savedTimingOptions(saved) });
        } catch (err) {
          console.error('[series reports] could not read', meta.title, err);
          failed.push({ id: meta.id, title: meta.title });
        }
        if (cancelled) return;
        setDone(i + 1);
      }
      setUnread(failed);
      setEpisodes(read);
    })();
    return () => { cancelled = true; };
  }, [scripts, readScript]);

  const bible = useSeriesBible(project);
  const own = !project.shared;
  const room = useRoomNotesStore((s) => (own && s.projectId === project.id ? s.sessions : undefined));
  const roomError = useRoomNotesStore((s) => (own && s.projectId === project.id ? s.error : null));
  useEffect(() => {
    if (own) void useRoomNotesStore.getState().load(project.id);
  }, [own, project.id]);
  const choices = useMemo<ReportChoice[]>(() => [...SERIES_REPORTS.filter((r) => (r.ownerOnly ? own && (scripts.length > 0 || !!room?.length) : scripts.length > 0)).map((r) => ({
    key: r.id,
    label: r.label,
    description: r.description,
    build: (part?: string) => r.build(episodes ?? [], bible?.entries, part, unread, room),
    parts: r.parts ? () => r.parts!(episodes ?? [], room) : undefined,
  })), ...(season ? [{
    key: 'season',
    label: t('season.report'),
    description: t('season.reportDescription'),
    build: () => seasonReport(season, titles),
  }] : [])], [scripts, episodes, unread, bible, room, own, season, titles, t]);

  return (
    <ReportBrowser
      title={t('seriesReports.title')}
      choices={choices}
      initial={startWithSeason ? 'season' : scripts.length ? 'characters' : season ? 'season' : 'room-notes'}
      sourceTitle={projectName}
      pending={episodes ? undefined : t('seriesReports.loading', { done, total: scripts.length })}
      notice={[
        unread.length ? t('seriesReports.leftOut', { titles: unread.map((s) => s.title).join(', ') }) : '',
        roomError ? t('story:room.loadFailed', { message: roomError }) : '',
      ].filter(Boolean).join(' ') || undefined}
      onClose={onClose}
    />
  );
};

export default SeriesReportsDialog;
