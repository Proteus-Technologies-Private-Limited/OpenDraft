/** A scene's voice notes, in Scene Details: record one, play it, and write down what it says. */
import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { useTranslation } from 'react-i18next';
import { FaMicrophone, FaPlay, FaStop } from 'react-icons/fa';
import { formatDate } from '../i18n/format';
import {
  addAudioFile, attachVoiceNote, canRecord, discardRecording, readVoiceNote, retrySaving, startRecording, stopRecording,
  useVoiceNoteStore, voiceNoteTarget, writeOutVoiceNote, type VoiceNoteTarget,
} from '../services/voiceNotes';
import { withVoiceNotes, type SceneDetails } from '../utils/sceneDetails';
import { clockTime, type VoiceNote } from '../utils/voiceNotes';
import { PluginSlot } from './PluginSlot';
import { DraftText } from './StoryPanelParts';
import { showToast } from './Toast';

interface Props {
  editor: Editor;
  projectId: string;
  scenePos: number;
  notes: VoiceNote[];
  canEdit: boolean;
  onChange: (change: (d: SceneDetails) => SceneDetails) => void;
}

const VoiceNotes: React.FC<Props> = ({ editor, projectId, scenePos, notes, canEdit, onChange }) => {
  const { t } = useTranslation(['story', 'menu']);
  const busy = useVoiceNoteStore((s) => s.status !== 'idle');
  if (!notes.length && !canEdit && !busy) return null;

  const changeNotes = (change: (list: VoiceNote[]) => VoiceNote[]) => onChange((d) => withVoiceNotes(d, change));
  const withTarget = (act: (target: VoiceNoteTarget) => void) => {
    const target = voiceNoteTarget(editor, projectId, scenePos);
    if (target) act(target);
    else showToast(t('sceneDetails.saveFailed'), 'error');
  };
  const remove = (note: VoiceNote) => withTarget((target) => {
    changeNotes((list) => list.filter((n) => n.id !== note.id));
    showToast(t('voiceNotes.removed'), 'info', {
      label: t('menu:edit.undo'),
      run: () => { if (!attachVoiceNote(target, note)) showToast(t('sceneDetails.saveFailed'), 'error'); },
    });
  });

  return (
    <div className="voice-notes">
      <div className="sp-sec">{t('voiceNotes.title')} {notes.length > 0 && <span className="sp-sec-count">{notes.length}</span>}</div>
      {notes.length > 0 && (
        <ul className="idea-list">
          {notes.map((note) => (
            <NoteRow key={note.id} editor={editor} note={note} canEdit={canEdit} onRemove={() => remove(note)}
              onText={(text) => changeNotes((list) => list.map((n) => (n.id === note.id ? { ...n, text: text.trim() } : n)))} />
          ))}
        </ul>
      )}
      <Recording />
      {canEdit && !busy && (projectId ? (
        <div className="voice-note-actions">
          {canRecord() && (
            <button type="button" className="sp-btn" onClick={() => withTarget((target) => { void startRecording(target); })}>
              <FaMicrophone aria-hidden="true" /> {t('voiceNotes.record')}
            </button>
          )}
          <button type="button" className="sp-btn" onClick={() => withTarget((target) => { void addAudioFile(target); })}>
            {t('voiceNotes.addFile')}
          </button>
        </div>
      ) : <p className="sp-note">{t('voiceNotes.needsProject')}</p>)}
    </div>
  );
};

/** The recording under way, whichever scene it is for, or the one still to be saved. */
const Recording: React.FC = () => {
  const { t } = useTranslation('story');
  const { status, target, startedAt, error } = useVoiceNoteStore();
  // Closing the panel hides that the microphone is on, so it goes off and what was said is saved.
  useEffect(() => stopRecording, []);
  if (status === 'idle') return null;
  const scene = target?.scene ?? '';
  return (
    <div className="voice-note-recording">
      {status === 'recording' && <span className="voice-note-dot" aria-hidden="true" />}
      {status === 'recording' && <Clock since={startedAt} />}
      {status === 'failed'
        ? <span role="alert">{t('voiceNotes.failed', { message: error })}</span>
        : (
          <span role="status">
            {status === 'starting' ? t('voiceNotes.starting') : status === 'saving' ? t('voiceNotes.saving') : t('voiceNotes.recordingFor', { scene })}
          </span>
        )}
      {status === 'recording' && (
        <button type="button" className="sp-btn sp-btn-primary" onClick={stopRecording}>
          <FaStop aria-hidden="true" /> {t('voiceNotes.stop')}
        </button>
      )}
      {status === 'failed' && (
        <button type="button" className="sp-btn sp-btn-primary" onClick={() => { void retrySaving(); }}>{t('voiceNotes.retry')}</button>
      )}
      {status !== 'saving' && (
        <button type="button" className="sp-btn" onClick={discardRecording}>{t('voiceNotes.discard')}</button>
      )}
    </div>
  );
};

const Clock: React.FC<{ since: number }> = ({ since }) => {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  return <span className="voice-note-time">{clockTime((now - since) / 1000)}</span>;
};

const NoteRow: React.FC<{
  editor: Editor; note: VoiceNote; canEdit: boolean; onText: (text: string) => void; onRemove: () => void;
}> = ({ editor, note, canEdit, onText, onRemove }) => {
  const { t } = useTranslation('story');
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const play = async () => {
    setLoading(true);
    setError('');
    try {
      const clip = await readVoiceNote(note);
      if (live.current) setUrl(URL.createObjectURL(clip));
    } catch (err) {
      console.warn('[voice notes] could not read the recording', err);
      if (live.current) setError(t('voiceNotes.missing'));
    } finally {
      if (live.current) setLoading(false);
    }
  };
  const when = note.created ? formatDate(note.created, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

  return (
    <li className="voice-note">
      <div className="voice-note-row">
        {!url && (
          <button type="button" className="sp-btn" disabled={loading} onClick={() => { void play(); }}
            aria-label={t('voiceNotes.playNamed', { when })}>
            <FaPlay aria-hidden="true" /> {t('voiceNotes.play')}
          </button>
        )}
        <span className="voice-note-when">{[when, note.seconds ? clockTime(note.seconds) : ''].filter(Boolean).join(' · ')}</span>
        {canEdit && (
          <button type="button" className="sp-icon-btn" title={t('voiceNotes.remove')} aria-label={t('voiceNotes.remove')} onClick={onRemove}>
            &times;
          </button>
        )}
      </div>
      {url && <Player url={url} label={t('voiceNotes.playNamed', { when })} onError={() => { setUrl(''); setError(t('voiceNotes.cannotPlay')); }} />}
      {error && <div role="alert">{error}</div>}
      {canEdit
        ? <DraftText multiline rows={1} value={note.text} placeholder={t('voiceNotes.textPlaceholder')} aria-label={t('voiceNotes.text')} onCommit={onText} />
        : note.text && <p className="voice-note-text">{note.text}</p>}
      {canEdit && !note.text && (
        <PluginSlot slot="audio-clip" props={{
          editor,
          readClip: () => readVoiceNote(note),
          insertText: (text: string) => writeOutVoiceNote(editor, note.id, text),
        }} />
      )}
    </li>
  );
};

const Player: React.FC<{ url: string; label: string; onError: () => void }> = ({ url, label, onError }) => {
  const ref = useRef<HTMLAudioElement>(null);
  const start = () => {
    ref.current?.play().catch((err) => console.warn('[voice notes] press play again', err));
  };
  // A recorded file may not say how long it is; going to its end makes the browser find out.
  const measuring = useRef(false);
  return (
    <audio
      ref={ref} src={url} controls aria-label={label} onError={onError}
      onLoadedMetadata={(e) => {
        if (Number.isFinite(e.currentTarget.duration)) { start(); return; }
        measuring.current = true;
        e.currentTarget.currentTime = Number.MAX_SAFE_INTEGER;
      }}
      onDurationChange={(e) => {
        if (!measuring.current || !Number.isFinite(e.currentTarget.duration)) return;
        measuring.current = false;
        e.currentTarget.currentTime = 0;
        start();
      }}
    />
  );
};

export default VoiceNotes;
