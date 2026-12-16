/**
 * Moving Beat Board photos out of the script into the project's files, one
 * photo at a time, with each one's progress and status (#406; the why is in
 * utils/beatPictures).
 *
 * When a photo is large, the writer is asked first: compress it (fitted inside
 * 2000 px, as JPEG) or keep the original. Either way every photo is its own
 * job, shown in the Beat Board pictures panel (components/BeatPictureUploads)
 * as waiting, compressing, uploading, uploaded or failed, with a reason and a
 * Retry. A photo stays inside the script until its upload has succeeded, so a
 * failure, a closed app or a switch to another script loses nothing: the next
 * open of the script offers what is still waiting.
 *
 * In a project on this device the upload is to the device's own store, and
 * cloud sync then sends each file separately with its own sync status; in a
 * cloud project it goes to the cloud directly.
 */
import { create } from 'zustand';
import { api, ApiError, quotaKind } from './api';
import { cloudApi, CloudUnreachable } from './cloudApi';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import {
  attachUploadedPicture, dataUrlToFile, pictureFileName, worthCompressing, type PendingBeatPicture,
} from '../utils/beatPictures';
import { compressPicture } from '../utils/compressPicture';

export type PictureJobStatus = 'waiting' | 'compressing' | 'uploading' | 'done' | 'failed';
/** Why an upload failed, in terms the writer can act on. */
export type PictureUploadProblem = 'tooLarge' | 'quota' | 'network' | 'other';

export interface PictureJob extends PendingBeatPicture {
  projectId: string;
  scriptId: string | null;
  compress: boolean;
  status: PictureJobStatus;
  /** The size actually uploaded, once known (smaller than `bytes` when compressed). */
  uploadedBytes?: number;
  problem?: PictureUploadProblem;
}

export interface PictureUploadState {
  /** Large photos waiting for the writer to choose: compress, or keep the originals. */
  choice: { projectId: string; scriptId: string | null; pictures: PendingBeatPicture[] } | null;
  jobs: PictureJob[];
  panelOpen: boolean;
  running: boolean;
}

export const usePictureUploadStore = create<PictureUploadState>(() => ({
  choice: null, jobs: [], panelOpen: false, running: false,
}));

const set = usePictureUploadStore.setState;
const get = usePictureUploadStore.getState;

/** Photos the writer chose not to upload yet, by beat and photo, until the app restarts. */
const declined = new Set<string>();
const keyOf = (picture: Pick<PendingBeatPicture, 'beatId' | 'dataUrl'>) =>
  `${picture.beatId}|${picture.dataUrl.length}|${picture.dataUrl.slice(-32)}`;

export function problemOfUpload(error: unknown): PictureUploadProblem {
  if (error instanceof CloudUnreachable || error instanceof TypeError) return 'network';
  if (error instanceof ApiError) {
    if (error.status === 413 || quotaKind(error) === 'upload') return 'tooLarge';
    if (error.status === 402) return 'quota';
    if (error.status >= 500 || error.status === 408 || error.status === 429) return 'network';
  }
  return 'other';
}

const current = () => {
  const { currentProject, currentScriptId } = useProjectStore.getState();
  return { projectId: currentProject?.id ?? null, scriptId: currentScriptId };
};

/**
 * Photos still inside the script of the open project: upload them, asking
 * first when any is large. Ones already queued, or put off by the writer in
 * this session, are left alone.
 */
export function offerBeatPictures(projectId: string, scriptId: string | null, pictures: PendingBeatPicture[]): void {
  const queued = new Set(get().jobs.filter(job => job.status !== 'done').map(keyOf));
  const waitingChoice = new Set((get().choice?.pictures ?? []).map(keyOf));
  const fresh = pictures.filter(p => !queued.has(keyOf(p)) && !waitingChoice.has(keyOf(p)) && !declined.has(keyOf(p)));
  if (!fresh.length) return;
  if (worthCompressing(fresh)) {
    const previous = get().choice;
    const same = previous && previous.projectId === projectId && previous.scriptId === scriptId;
    set({ choice: { projectId, scriptId, pictures: [...(same ? previous.pictures : []), ...fresh] } });
    return;
  }
  enqueue(projectId, scriptId, fresh, false);
}

/** The writer's answer to the question about large photos. */
export function chooseCompression(compress: boolean): void {
  const choice = get().choice;
  if (!choice) return;
  set({ choice: null, panelOpen: true });
  enqueue(choice.projectId, choice.scriptId, choice.pictures, compress);
}

/** Not now: the photos stay inside the script, as before, and are offered again next time the app starts. */
export function putOffChoice(): void {
  for (const picture of get().choice?.pictures ?? []) declined.add(keyOf(picture));
  set({ choice: null });
}

function enqueue(projectId: string, scriptId: string | null, pictures: PendingBeatPicture[], compress: boolean) {
  const keys = new Set(pictures.map(keyOf));
  // Photos already uploaded drop off, so the count is of this batch and what still waits or failed.
  const kept = get().jobs.filter(job => !keys.has(keyOf(job)) && job.status !== 'done');
  set({
    jobs: [...kept, ...pictures.map(p => ({ ...p, projectId, scriptId, compress, status: 'waiting' as const }))],
  });
  void run();
}

const update = (job: PictureJob, changes: Partial<PictureJob>) =>
  set({ jobs: get().jobs.map(j => (keyOf(j) === keyOf(job) ? { ...j, ...changes } : j)) });

/** Try one failed photo again, compressing it this time if asked. */
export function retryPicture(job: PictureJob, compress = job.compress): void {
  update(job, { status: 'waiting', problem: undefined, compress });
  void run();
}

export function retryFailedPictures(): void {
  set({ jobs: get().jobs.map(j => (j.status === 'failed' ? { ...j, status: 'waiting' as const, problem: undefined } : j)) });
  void run();
}

export function setPicturePanelOpen(open: boolean): void {
  // Closing it when everything is uploaded clears the list.
  const finished = get().jobs.every(job => job.status === 'done');
  set(open ? { panelOpen: true } : { panelOpen: false, ...(finished ? { jobs: [] } : {}) });
}

async function uploadOne(job: PictureJob): Promise<void> {
  const original = dataUrlToFile(job.dataUrl, pictureFileName(job.label, /^data:([^;,]+)/.exec(job.dataUrl)?.[1] ?? 'image/jpeg'));
  let file = original;
  if (job.compress) {
    update(job, { status: 'compressing' });
    try {
      file = await compressPicture(original);
    } catch (error) {
      // A photo this browser cannot draw is uploaded as it is rather than not at all.
      console.warn('[beat pictures] could not compress, uploading the original', job.beatId, error);
    }
  }
  update(job, { status: 'uploading', uploadedBytes: file.size });
  const client = useProjectStore.getState().isCloudProject(job.projectId) ? cloudApi : api;
  const asset = await client.uploadAsset(job.projectId, file, ['beat-image']);
  if (!asset?.id) throw new Error('The upload returned no file');
  const beats = attachUploadedPicture(useEditorStore.getState().beats, job.beatId, job.dataUrl, {
    id: asset.id, filename: asset.filename ?? file.name,
  });
  // Not an undo step: the beat shows the same photo, only stored apart from the script.
  if (beats) useEditorStore.setState({ beats });
}

/** Works through the waiting photos one at a time, while their script is open. */
async function run(): Promise<void> {
  if (get().running) return;
  set({ running: true });
  try {
    for (;;) {
      const here = current();
      const job = get().jobs.find(j => j.status === 'waiting' && j.projectId === here.projectId && j.scriptId === here.scriptId);
      if (!job) break;
      try {
        await uploadOne(job);
        update(job, { status: 'done' });
      } catch (error) {
        console.warn('[beat pictures] upload failed', job.beatId, error);
        update(job, { status: 'failed', problem: problemOfUpload(error) });
      }
    }
    // Photos of a script no longer open wait inside it for its next open.
    const here = current();
    const jobs = get().jobs.filter(j => j.status !== 'waiting' || (j.projectId === here.projectId && j.scriptId === here.scriptId));
    // Small photos uploaded without a question leave nothing behind once done;
    // a failure, or the panel the writer opened, stays.
    const allDone = jobs.every(j => j.status === 'done');
    set({ jobs: allDone && !get().panelOpen ? [] : jobs });
  } finally {
    set({ running: false });
  }
}

/** Upload totals for the panel: photos uploaded, and bytes (counting each photo once it is done). */
export function pictureProgress(jobs: readonly PictureJob[]) {
  const total = jobs.reduce((sum, job) => sum + (job.uploadedBytes ?? job.bytes), 0);
  const sent = jobs.filter(job => job.status === 'done').reduce((sum, job) => sum + (job.uploadedBytes ?? job.bytes), 0);
  return {
    done: jobs.filter(job => job.status === 'done').length,
    failed: jobs.filter(job => job.status === 'failed').length,
    total: jobs.length,
    fraction: total > 0 ? sent / total : 0,
  };
}

/** For tests: forget everything. */
export function resetPictureUploads(): void {
  declined.clear();
  set({ choice: null, jobs: [], panelOpen: false, running: false });
}
