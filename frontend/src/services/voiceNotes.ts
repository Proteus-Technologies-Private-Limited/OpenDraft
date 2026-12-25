/**
 * Recording a voice note for a scene, saving it, and reading it back
 * (utils/voiceNotes).
 *
 * One recording at a time, for the scene it was started on: the writer can
 * move about the script while it runs. A recording that could not be saved is
 * kept until it is saved or thrown away, and one whose scene is gone when it
 * is saved stays in the project's assets.
 */
import type { Editor } from '@tiptap/core';
import { create } from 'zustand';
import { showToast } from '../components/Toast';
import { t } from '../i18n';
import { useProjectStore } from '../stores/projectStore';
import { ensureSceneUid, linkableScenes } from '../utils/beatScenes';
import { openFileBytes } from '../utils/fileOps';
import { assetInCloud, assetPictureUrl } from '../utils/imageAsset';
import { withVoiceNotes } from '../utils/sceneDetails';
import { writeSceneDetails } from '../utils/storyPanels';
import { canEditScript } from '../utils/storyboardUpload';
import { uuid } from '../utils/uuid';
import { AUDIO_TYPES, voiceNotesIn, type VoiceNote } from '../utils/voiceNotes';
import { api } from './api';
import { authedFetch } from './authedFetch';
import { cloudApi } from './cloudApi';
import { PICTURE_ACCEPT, isTauri } from './platform';
import { assetBytesReader, mimeFor } from './snapshotAssets';
import { listeningSupported } from './tts/rehearsal';

/** A recording nobody stops ends here, and is saved. */
export const MAX_MINUTES = 10;
/** Plenty for speech, and small enough for a phone's connection. */
const BITS_PER_SECOND = 48_000;
/** Best first: every current browser and phone plays the first, but not all of them record it. */
const FORMATS = [
  { type: 'audio/mp4;codecs=mp4a.40.2', ext: 'm4a' },
  { type: 'audio/webm;codecs=opus', ext: 'webm' },
  { type: 'audio/ogg;codecs=opus', ext: 'ogg' },
  { type: 'audio/mp4', ext: 'm4a' },
];

/** The scene a voice note is for. */
export interface VoiceNoteTarget {
  editor: Editor;
  projectId: string;
  scriptId: string | null;
  sceneUid: string;
  /** Number and heading, for the writer. */
  scene: string;
}
interface Clip { file: File; seconds: number }

interface VoiceNoteState {
  status: 'idle' | 'starting' | 'recording' | 'saving' | 'failed';
  target: VoiceNoteTarget | null;
  /** When recording began, by Date.now(). */
  startedAt: number;
  /** Why the recording could not be saved. */
  error: string;
}
const IDLE: VoiceNoteState = { status: 'idle', target: null, startedAt: 0, error: '' };
export const useVoiceNoteStore = create<VoiceNoteState>(() => IDLE);
const set = useVoiceNoteStore.setState;
const get = useVoiceNoteStore.getState;

let recorder: MediaRecorder | null = null;
let discarded = false;
let unsaved: Clip | null = null;

/** Whether this device can record here. */
export function canRecord(): boolean {
  return listeningSupported() && typeof MediaRecorder !== 'undefined';
}

/** The scene at `pos` as a target, giving its heading a stable id if it has none. */
export function voiceNoteTarget(editor: Editor, projectId: string, pos: number): VoiceNoteTarget | null {
  const given = canEditScript(editor) ? ensureSceneUid(editor.state, pos) : null;
  if (!given) return null;
  if (given.tr) editor.view.dispatch(given.tr);
  const scene = linkableScenes(editor.state.doc).find((s) => s.uid === given.uid);
  if (!scene) return null;
  return { editor, projectId, scriptId: useProjectStore.getState().currentScriptId, sceneUid: given.uid, scene: `${scene.number}. ${scene.heading}` };
}

/** Put a note on its scene. False when that scene cannot take it any more. */
export function attachVoiceNote({ editor, scriptId, sceneUid }: VoiceNoteTarget, note: VoiceNote): boolean {
  // A copy of a script has the same scene ids, so the script has to be the same one too.
  if (!canEditScript(editor) || useProjectStore.getState().currentScriptId !== scriptId) return false;
  const scene = linkableScenes(editor.state.doc).find((s) => s.uid === sceneUid);
  if (!scene) return false;
  writeSceneDetails(editor, scene.pos, (d) => withVoiceNotes(d, (notes) => (
    [...notes.filter((n) => n.id !== note.id), note].sort((a, b) => a.created.localeCompare(b.created)))));
  return true;
}

/** Write what a recording says on every scene that has it (a copied scene shares its original's), unless it has text by now. */
export function writeOutVoiceNote(editor: Editor, noteId: string, text: string): void {
  if (!canEditScript(editor)) return;
  const at: number[] = [];
  editor.state.doc.forEach((node, pos) => {
    if (node.type.name === 'sceneHeading' && voiceNotesIn(node.attrs).some((n) => n.id === noteId && !n.text)) at.push(pos);
  });
  for (const pos of at) {
    writeSceneDetails(editor, pos, (d) => withVoiceNotes(d, (notes) => notes.map((n) => (n.id === noteId ? { ...n, text } : n))));
  }
}

export async function startRecording(target: VoiceNoteTarget): Promise<void> {
  if (get().status !== 'idle') return;
  set({ ...IDLE, status: 'starting', target });
  const waiting = () => get().status === 'starting' && get().target === target;
  let stream: MediaStream | null = null;
  const release = () => stream?.getTracks().forEach((track) => track.stop());
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    if (!waiting()) { release(); return; }
    begin(target, stream, release);
  } catch (err) {
    release();
    if (!waiting()) return;
    set(IDLE);
    console.warn('[voice notes] could not record', err);
    showToast(startProblem(err), 'error');
  }
}

function begin(target: VoiceNoteTarget, stream: MediaStream, release: () => void): void {
  const format = FORMATS.find((f) => MediaRecorder.isTypeSupported(f.type));
  const own = new MediaRecorder(stream, { ...(format ? { mimeType: format.type } : {}), audioBitsPerSecond: BITS_PER_SECOND });
  const chunks: Blob[] = [];
  const startedAt = Date.now();
  own.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
  // Also when the microphone is unplugged or taken away: what was recorded until then is saved.
  own.onstop = () => {
    clearTimeout(limit);
    unsubscribe();
    release();
    recorder = null;
    if (discarded) { set(IDLE); return; }
    if (!chunks.length) {
      set(IDLE);
      showToast(t('story:voiceNotes.nothing'), 'error');
      return;
    }
    const type = (own.mimeType || format?.type || '').split(';')[0];
    const ext = format?.ext ?? Object.keys(AUDIO_TYPES).find((key) => AUDIO_TYPES[key] === type) ?? 'webm';
    void save(target, {
      file: new File(chunks, `${t('story:voiceNotes.one')} ${fileStamp(new Date(startedAt))}.${ext}`, { type: type || AUDIO_TYPES[ext] }),
      seconds: Math.max(1, Math.round((Date.now() - startedAt) / 1000)),
    });
  };
  // In pieces, so an error part way keeps what came before it.
  own.start(1000);
  discarded = false;
  recorder = own;
  set({ status: 'recording', startedAt });
  // Another script in the editor: what was said so far belongs to the one before it.
  const unsubscribe = useProjectStore.subscribe((s) => { if (s.currentScriptId !== target.scriptId) stopRecording(); });
  const limit = setTimeout(() => {
    showToast(t('story:voiceNotes.limit', { minutes: MAX_MINUTES }), 'info');
    stopRecording();
  }, MAX_MINUTES * 60_000);
}

/** Stop and save; while the microphone is still being asked for, just stop. */
export function stopRecording(): void {
  if (get().status === 'starting') set(IDLE);
  if (get().status === 'recording' && recorder && recorder.state !== 'inactive') {
    set({ status: 'saving' });
    recorder.stop();
  }
}

/** Throw away the recording under way, or the one that could not be saved. */
export function discardRecording(): void {
  discarded = true;
  unsaved = null;
  if (recorder && recorder.state !== 'inactive') recorder.stop();
  else if (get().status !== 'saving') set(IDLE);
}

export async function retrySaving(): Promise<void> {
  const { status, target } = get();
  if (status === 'failed' && target && unsaved) await save(target, unsaved);
}

/** Add an audio file the writer already has, such as one from a phone's recorder. */
export async function addAudioFile(target: VoiceNoteTarget): Promise<void> {
  if (get().status !== 'idle') return;
  try {
    const picked = await openFileBytes([{ name: t('story:voiceNotes.title'), extensions: Object.keys(AUDIO_TYPES) }]);
    if (!picked || get().status !== 'idle') return;
    const type = mimeFor(picked.name);
    // Some pickers show every file, whatever they were asked for.
    if (!type.startsWith('audio/')) throw new Error(t('story:voiceNotes.notAudio'));
    const file = new File([picked.content], picked.name, { type });
    set({ ...IDLE, status: 'saving', target });
    await save(target, { file, seconds: await lengthOf(file) });
  } catch (err) {
    console.warn('[voice notes] could not add the file', err);
    showToast(err instanceof Error ? err.message : String(err), 'error');
  }
}

async function save(target: VoiceNoteTarget, clip: Clip): Promise<void> {
  set({ ...IDLE, status: 'saving', target });
  try {
    const client = assetInCloud(target.projectId) ? cloudApi : api;
    const asset = await client.uploadAsset(target.projectId, clip.file, ['voice-note']);
    if (!asset?.id) throw new Error('The upload returned no file');
    unsaved = null;
    const attached = attachVoiceNote(target, {
      id: uuid(), assetId: asset.id, projectId: target.projectId, filename: asset.filename ?? clip.file.name,
      seconds: clip.seconds, created: new Date().toISOString(), text: '',
    });
    set(IDLE);
    if (!attached) showToast(t('story:voiceNotes.sceneGone', { scene: target.scene }), 'info');
  } catch (err) {
    console.error('[voice notes] could not save the recording', err);
    unsaved = clip;
    const error = err instanceof Error ? err.message : String(err);
    set({ ...IDLE, status: 'failed', target, error });
    showToast(t('story:voiceNotes.failed', { message: error }), 'error');
  }
}

/** The recording's bytes. Throws when they cannot be read. */
export async function readVoiceNote(note: VoiceNote): Promise<Blob> {
  // A script restored into another project brings its recordings along but still names the old project.
  const projects = new Set([note.projectId, useProjectStore.getState().currentProject?.id ?? ''].filter(Boolean));
  let problem: unknown = new Error(t('story:voiceNotes.missing'));
  for (const projectId of projects) {
    try {
      const readBytes = isTauri() && !assetInCloud(projectId) ? assetBytesReader(api) : null;
      if (readBytes) return new Blob([await readBytes(projectId, note.assetId) as BlobPart], { type: mimeFor(note.filename) });
      const res = await authedFetch(assetPictureUrl(projectId, note.assetId, note.filename), { headers: { Accept: PICTURE_ACCEPT } });
      if (res.ok) return await res.blob();
      console.warn(`[voice notes] the server answered ${res.status} for recording ${note.assetId}`);
    } catch (err) {
      problem = err;
    }
  }
  throw problem;
}

function startProblem(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return t('story:voiceNotes.denied');
  if (name === 'NotFoundError') return t('story:voiceNotes.noMicrophone');
  return t('story:voiceNotes.cannotRecord', { message: err instanceof Error ? err.message : String(err) });
}

/** "2026-12-25 15.04.09", in the writer's time; a colon cannot be in a file name on every system. */
function fileStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}.${pad(date.getMinutes())}.${pad(date.getSeconds())}`;
}

/** An audio file's length in seconds, or 0 when it does not say. */
function lengthOf(file: File): Promise<number> {
  return new Promise((resolve) => {
    const audio = document.createElement('audio');
    const url = URL.createObjectURL(file);
    const done = (seconds: number) => {
      clearTimeout(timer);
      audio.onloadedmetadata = audio.onerror = null;
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(seconds) ? seconds : 0);
    };
    const timer = setTimeout(() => done(0), 5000);
    audio.onloadedmetadata = () => done(audio.duration);
    audio.onerror = () => done(0);
    audio.preload = 'metadata';
    audio.src = url;
  });
}

// Closing the page would lose a recording that is not saved yet.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (event) => { if (get().status !== 'idle') event.preventDefault(); });
}
