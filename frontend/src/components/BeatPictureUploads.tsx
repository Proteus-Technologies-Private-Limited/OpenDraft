/**
 * Beat Board photos on their way into the project's files (#406;
 * services/beatPictureUpload): the question asked when photos are large
 * (compress, keep the originals, or not now), and the panel that shows each
 * photo's progress and status, with Retry for one that failed. Hidden, the
 * panel leaves a small chip with the count, so uploads go on while the writer works.
 */
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import {
  chooseCompression, pictureProgress, putOffChoice, retryFailedPictures, retryPicture, setPicturePanelOpen,
  usePictureUploadStore, type PictureJob, type PictureUploadState,
} from '../services/beatPictureUpload';
import { COMPRESS_MAX_EDGE, SUGGEST_COMPRESS_BYTES } from '../utils/beatPictures';
import { formatBytes } from '../services/userManual';
import '../styles/beatPictures.css';

function StatusText({ job }: { job: PictureJob }) {
  const { t } = useTranslation('story');
  if (job.status === 'failed') {
    return <span className="beat-pictures-status failed">{t(`beatBoard.pictures.problem.${job.problem ?? 'other'}`)}</span>;
  }
  if (job.status === 'done') {
    return <span className="beat-pictures-status done">{t('beatBoard.pictures.status.done', { size: formatBytes(job.uploadedBytes ?? job.bytes) })}</span>;
  }
  return <span className={`beat-pictures-status ${job.status}`}>{t(`beatBoard.pictures.status.${job.status}`)}</span>;
}

type ViewProps = Pick<PictureUploadState, 'choice' | 'jobs' | 'panelOpen'>;

export default function BeatPictureUploads() {
  const choice = usePictureUploadStore(s => s.choice);
  const jobs = usePictureUploadStore(s => s.jobs);
  const panelOpen = usePictureUploadStore(s => s.panelOpen);
  return <BeatPictureUploadsView choice={choice} jobs={jobs} panelOpen={panelOpen} />;
}

/** The question, the panel or the chip, for the given state. */
export function BeatPictureUploadsView({ choice, jobs, panelOpen }: ViewProps) {
  const { t } = useTranslation(['story', 'common']);
  const progress = pictureProgress(jobs);
  const busy = jobs.some(job => job.status !== 'done' && job.status !== 'failed');

  if (choice) {
    const total = choice.pictures.reduce((sum, p) => sum + p.bytes, 0);
    return (
      <ModalOverlay className="dialog-overlay" onClick={putOffChoice} dialogLabel={t('beatBoard.pictures.askTitle')}>
        <div className="dialog-box beat-pictures-ask" role="dialog" aria-modal="true" aria-labelledby="beat-pictures-ask-title"
          onClick={event => event.stopPropagation()}>
          <div className="dialog-header" id="beat-pictures-ask-title">{t('beatBoard.pictures.askTitle')}</div>
          <div className="dialog-body">
            <p>{t('beatBoard.pictures.askBody', { size: formatBytes(total) })}</p>
            <ul className="beat-pictures-list">
              {choice.pictures.map(p => (
                <li key={p.beatId}>
                  <span className="beat-pictures-name">{p.label}</span>
                  <span className={`beat-pictures-size${p.bytes > SUGGEST_COMPRESS_BYTES ? ' large' : ''}`}>{formatBytes(p.bytes)}</span>
                </li>
              ))}
            </ul>
            <p className="beat-pictures-hint">{t('beatBoard.pictures.askHint', { pixels: COMPRESS_MAX_EDGE.toLocaleString() })}</p>
          </div>
          <div className="dialog-footer beat-pictures-footer">
            <button type="button" className="dialog-btn" onClick={putOffChoice}>{t('beatBoard.pictures.notNow')}</button>
            <div className="beat-pictures-spacer" />
            <button type="button" className="dialog-btn" onClick={() => chooseCompression(false)}>{t('beatBoard.pictures.keepOriginals')}</button>
            <button type="button" className="dialog-btn dialog-btn-primary" autoFocus onClick={() => chooseCompression(true)}>
              {t('beatBoard.pictures.compress')}
            </button>
          </div>
        </div>
      </ModalOverlay>
    );
  }

  if (!jobs.length) return null;

  if (!panelOpen) {
    return (
      <button type="button" className={`beat-pictures-chip${progress.failed ? ' failed' : ''}`} onClick={() => setPicturePanelOpen(true)}>
        {t('beatBoard.pictures.chip', { done: progress.done, total: progress.total })}
      </button>
    );
  }

  return (
    <aside className="beat-pictures-panel" aria-label={t('beatBoard.pictures.panelTitle')}>
      <header className="beat-pictures-header">
        <h2>{t('beatBoard.pictures.panelTitle')}</h2>
        <button type="button" className="beat-pictures-close" onClick={() => setPicturePanelOpen(false)}
          aria-label={busy ? t('beatBoard.pictures.hide') : t('common:close')}>×</button>
      </header>
      <div className="beat-pictures-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={Math.round(progress.fraction * 100)}>
        <div className="beat-pictures-progress-fill" style={{ width: `${Math.round(progress.fraction * 100)}%` }} />
      </div>
      <p className="beat-pictures-count">{t('beatBoard.pictures.progress', { done: progress.done, total: progress.total })}</p>
      <ul className="beat-pictures-list">
        {jobs.map(job => (
          <li key={`${job.beatId}|${job.dataUrl.length}`}>
            <span className="beat-pictures-name">{job.label}</span>
            <StatusText job={job} />
            {job.status === 'failed' && (
              <span className="beat-pictures-actions">
                {job.problem === 'tooLarge' && !job.compress ? (
                  <button type="button" className="project-action-btn" onClick={() => retryPicture(job, true)}>
                    {t('beatBoard.pictures.compressRetry')}
                  </button>
                ) : (
                  <button type="button" className="project-action-btn" onClick={() => retryPicture(job)}>
                    {t('beatBoard.pictures.retry')}
                  </button>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
      {progress.failed > 1 && (
        <div className="beat-pictures-footer">
          <button type="button" className="dialog-btn" onClick={retryFailedPictures}>{t('beatBoard.pictures.retryFailed')}</button>
        </div>
      )}
      {busy && <p className="beat-pictures-hint">{t('beatBoard.pictures.keepsGoing')}</p>}
    </aside>
  );
}
