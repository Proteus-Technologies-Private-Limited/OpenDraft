/**
 * File → Export → Podcast Chapters and Transcript: the episode's chapters with
 * their titles and times, and its transcript (see utils/podcastExport).
 *
 * Whatever was typed is kept in the script however the dialog is closed.
 */
import React, { useId, useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { showToast } from './Toast';
import { pluginRegistry } from '../plugins/registry';
import { copyText } from '../utils/copyText';
import { documentLanguage } from '../utils/documentLanguage';
import { sanitizeExportFilename } from '../utils/exportFilename';
import { saveFile, type FileFilter } from '../utils/fileOps';
import {
  PODCAST_KEY, chapterWarnings, chaptersJson, chaptersText, episodeChapters, episodeOutline, episodeTiming, formatClock,
  readPodcastSettings, savedPodcast, transcriptFile, transcriptSpeeches,
  type ChapterEdit, type PodcastSettings, type TranscriptFormat,
} from '../utils/podcastExport';

interface Props {
  /** The script as it exports, suggestions left out. */
  doc: JSONContent;
  documentTitle: string;
  onClose: () => void;
}

const FORMATS: Record<TranscriptFormat, FileFilter> = {
  vtt: { name: 'WebVTT', extensions: ['vtt'] },
  srt: { name: 'SubRip', extensions: ['srt'] },
  html: { name: 'HTML', extensions: ['html'] },
};

const PodcastExportDialog: React.FC<Props> = ({ doc, documentTitle, onClose }) => {
  const { t } = useTranslation(['dialogs', 'common']);
  const id = useId();
  const outline = useMemo(() => episodeOutline(doc), [doc]);
  const [opened] = useState<PodcastSettings>(() => readPodcastSettings(pluginRegistry.getDocumentData(PODCAST_KEY), outline.chapters));
  const [settings, setSettings] = useState(opened);
  const [format, setFormat] = useState<TranscriptFormat>('vtt');
  const [sounds, setSounds] = useState(true);
  const [busy, setBusy] = useState(false);

  const timing = useMemo(() => episodeTiming(outline, settings), [outline, settings]);
  const chapters = useMemo(() => episodeChapters(outline, settings, timing.at), [outline, settings, timing]);
  const speeches = useMemo(() => transcriptSpeeches(doc, timing.at, sounds), [doc, timing, sounds]);
  const warnings = timing.ok ? chapterWarnings(chapters) : [];
  const title = documentTitle || 'Untitled';

  const failed = (err: unknown) => {
    console.error('[podcast export] failed:', err);
    showToast(t('podcast.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
  };
  /** Keep what was typed in the script, which is only touched when it changed here. */
  const keep = () => {
    if (settings !== opened) pluginRegistry.setDocumentData(PODCAST_KEY, savedPodcast(settings, outline.chapters));
  };
  const close = () => {
    if (busy) return;
    try { keep(); } catch (err) { failed(err); return; }
    onClose();
  };
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try { keep(); await work(); } catch (err) { failed(err); } finally { setBusy(false); }
  };
  const copyChapters = () => run(async () => {
    await copyText(chaptersText(chapters));
    showToast(t('podcast.copied'), 'success');
  });
  const saveChapters = () => run(() => saveFile(
    chaptersJson(chapters, title), `${sanitizeExportFilename(title)}.chapters.json`, [{ name: 'JSON', extensions: ['json'] }],
  ));
  const saveTranscript = () => run(() => saveFile(
    transcriptFile(speeches, format, { title, chapters, language: documentLanguage(doc) }),
    `${sanitizeExportFilename(title)}.${format}`, [FORMATS[format]],
  ));

  /** Change one chapter; a field set to undefined follows the script again. */
  const edit = (i: number, change: ChapterEdit) => setSettings((prev) => ({
    ...prev,
    edits: prev.edits.map((e, at) => (at === i ? JSON.parse(JSON.stringify({ ...e, ...change })) as ChapterEdit : e)),
  }));
  const problemText = (problem: 'format' | 'order') => t(problem === 'format' ? 'podcast.badTime' : 'podcast.badOrder');

  const clock = (key: 'start' | 'length', label: string, placeholder: string) => {
    const problem = timing.problems[key];
    return (
      <>
        <label className="pdf-export-field">
          <span>{label}</span>
          <input dir="ltr" value={settings[key]} placeholder={placeholder}
            aria-invalid={!!problem} aria-describedby={problem ? `${id}-${key}-note` : undefined}
            onChange={(e) => { const { value } = e.target; setSettings((prev) => ({ ...prev, [key]: value })); }} />
        </label>
        {problem && <p className="dialog-error" id={`${id}-${key}-note`}>{problemText(problem)}</p>}
      </>
    );
  };

  const row = (i: number) => {
    const chapter = outline.chapters[i];
    const change = settings.edits[i];
    const off = i > 0 && !!change.skip;
    const problem = timing.problems.chapters[i];
    const name = change.title?.trim() || chapter.title;
    return (
      <li key={i} className="podcast-chapter">
        <input type="checkbox" checked={!off} disabled={i === 0} aria-label={t('podcast.include', { title: name })}
          onChange={(e) => edit(i, { skip: e.target.checked ? undefined : true })} />
        <input className="podcast-chapter-time" dir="ltr" aria-label={t('podcast.timeOf', { title: name })}
          value={i === 0 ? formatClock(0) : change.time ?? formatClock(timing.at(chapter.estimate))} readOnly={i === 0}
          aria-invalid={!!problem} aria-describedby={problem ? `${id}-time-${i}` : undefined}
          onChange={(e) => edit(i, { time: e.target.value })}
          onBlur={() => { if (change.time !== undefined && !change.time.trim()) edit(i, { time: undefined }); }} />
        <input className="podcast-chapter-title" dir="auto" aria-label={t('podcast.titleOf', { number: i + 1 })}
          value={change.title ?? chapter.title} disabled={off}
          onChange={(e) => edit(i, { title: e.target.value })}
          onBlur={() => { if (change.title !== undefined && !change.title.trim()) edit(i, { title: undefined }); }} />
        {problem && <p className="dialog-error" id={`${id}-time-${i}`}>{problemText(problem)}</p>}
      </li>
    );
  };

  const ready = timing.ok && !busy;
  return (
    <ModalOverlay className="dialog-overlay" onClick={close}>
      <div
        className="dialog-box pdf-export-dialog book-details-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
      >
        <div className="dialog-header" id={`${id}-title`}>{t('podcast.title')}</div>
        <div className="dialog-body pdf-export-body">
          <p className="pdf-export-hint">{t('podcast.intro')}</p>
          {clock('start', t('podcast.start'), formatClock(0))}
          {clock('length', t('podcast.length'), formatClock(timing.at(outline.total)))}

          <h3 className="podcast-heading">{t('podcast.chapters')}</h3>
          {outline.chapters.length
            ? <ol className="podcast-chapters">{outline.chapters.map((_, i) => row(i))}</ol>
            : <p className="pdf-export-empty">{t('podcast.empty')}</p>}
          <p className="pdf-export-hint">{t('podcast.chaptersHint')}</p>
          {outline.chapters.length > 0 && warnings.map((w) => (
            <p key={w} className="pdf-export-hint podcast-warning">{t(w === 'few' ? 'podcast.few' : 'podcast.close')}</p>
          ))}
          <div className="book-details-links">
            <button type="button" onClick={() => { void copyChapters(); }} disabled={!ready || !chapters.length}>{t('podcast.copy')}</button>
            <button type="button" onClick={() => { void saveChapters(); }} disabled={!ready || !chapters.length}>{t('podcast.saveChapters')}</button>
          </div>

          <h3 className="podcast-heading">{t('podcast.transcript')}</h3>
          <div className="pdf-export-field">
            <label htmlFor={`${id}-format`}>{t('podcast.format')}</label>
            <Select id={`${id}-format`} className="props-input" value={format} onChange={(e) => setFormat(e.target.value as TranscriptFormat)}>
              <option value="vtt">{t('podcast.vtt')}</option>
              <option value="srt">SubRip (.srt)</option>{/* i18n-ignore: format name */}
              <option value="html">{t('podcast.html')}</option>
            </Select>
          </div>
          <label className="pdf-export-check">
            <input type="checkbox" checked={sounds} onChange={(e) => setSounds(e.target.checked)} />
            <span>{t('podcast.sounds')}</span>
          </label>
          <p className="pdf-export-hint">{t('podcast.transcriptHint')}</p>
        </div>
        <div className="dialog-actions book-details-actions">
          <button onClick={close} disabled={busy}>{t('common:close')}</button>
          <button className="dialog-primary" onClick={() => { void saveTranscript(); }} disabled={!ready || !speeches.length}>{t('podcast.saveTranscript')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default PodcastExportDialog;
