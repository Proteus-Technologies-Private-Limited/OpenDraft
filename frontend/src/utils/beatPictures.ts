/**
 * Beat Board photos as project files (#406).
 *
 * A photo picked for a beat used to stay inside the script as a full-size
 * data: URL, a third larger than the file itself. A handful of phone photos
 * made the script tens of megabytes, sent whole on every cloud save and
 * fetched whole on every open, until a save stalled partway and sync kept
 * retrying it without a word, and the script could no longer be opened from
 * the cloud.
 *
 * In a project, a beat's photo is now one of the project's files, like a
 * picture in the script: the beat keeps its asset id, the script stays small,
 * and each photo syncs on its own with its own status. A beat still holding a
 * data: URL is a photo waiting to become a file; the script carries it until
 * the upload succeeds, so nothing is lost when an upload fails or the app
 * closes halfway, and the next open picks it up again.
 */
import type { BeatInfo } from '../stores/editorStore';

/** A photo larger than this is worth offering to compress before it is uploaded. */
export const SUGGEST_COMPRESS_BYTES = 2 * 1024 * 1024;
/** Compressing fits a photo inside this many pixels on its longer side… */
export const COMPRESS_MAX_EDGE = 2000;
/** …at this JPEG quality: no visible loss on a beat card, or on a full-screen view. */
export const COMPRESS_QUALITY = 0.85;

/** A beat photo still inside the script, waiting to become a project file. */
export interface PendingBeatPicture {
  beatId: string;
  /** What the writer knows it as: the beat's title, or its place on the board. */
  label: string;
  dataUrl: string;
  /** The decoded size of the photo, near enough. */
  bytes: number;
}

const DATA_IMAGE = /^data:image\/[\w.+-]+;base64,/i;

export const isInlinePicture = (url: unknown): url is string => typeof url === 'string' && DATA_IMAGE.test(url);

/** The decoded size of a base64 data: URL, without decoding it. */
export function dataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return 0;
  const base64 = dataUrl.length - comma - 1;
  const padding = dataUrl.endsWith('==') ? 2 : dataUrl.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64 * 3) / 4) - padding);
}

/** The beats whose photo is still inside the script, in board order. */
export function pendingBeatPictures(beats: readonly BeatInfo[], untitled: (index: number) => string): PendingBeatPicture[] {
  const out: PendingBeatPicture[] = [];
  beats.forEach((beat, index) => {
    if (!isInlinePicture(beat.imageUrl)) return;
    out.push({
      beatId: beat.id,
      label: beat.title.trim() || untitled(index + 1),
      dataUrl: beat.imageUrl,
      bytes: dataUrlBytes(beat.imageUrl),
    });
  });
  return out;
}

/** Whether any of them is large enough that the writer should be offered compression. */
export const worthCompressing = (pictures: readonly Pick<PendingBeatPicture, 'bytes'>[]) =>
  pictures.some(picture => picture.bytes > SUGGEST_COMPRESS_BYTES);

/**
 * The beats with one photo moved into the project's files. Only while the beat
 * still holds the very photo that was uploaded: one the writer changed or
 * removed in the meantime is theirs, and the upload is left unused.
 */
export function attachUploadedPicture(
  beats: readonly BeatInfo[], beatId: string, dataUrl: string, asset: { id: string; filename: string },
): BeatInfo[] | null {
  const beat = beats.find(b => b.id === beatId);
  if (!beat || beat.imageUrl !== dataUrl) return null;
  return beats.map(b => (b.id === beatId ? { ...b, imageUrl: '', imageAssetId: asset.id, imageFilename: asset.filename } : b));
}

/** What a beat card's picture loads from (hooks/useImageSrc). */
export function beatPictureSource(beat: Pick<BeatInfo, 'imageUrl' | 'imageAssetId' | 'imageFilename'>, projectId: string | null) {
  const assetId = beat.imageUrl ? null : beat.imageAssetId || null;
  return {
    src: beat.imageUrl || null,
    // Against the open project, which holds the script's files on every device
    // it syncs to. With no project open (an .odraft opened on its own), its
    // pictures were put in the scratch store under the same ids.
    assetId: projectId ? assetId : null,
    projectId: assetId && projectId ? projectId : null,
    scratchId: projectId ? null : assetId,
    filename: beat.imageFilename || null,
  };
}

export const hasBeatPicture = (beat: Pick<BeatInfo, 'imageUrl' | 'imageAssetId'>) => !!(beat.imageUrl || beat.imageAssetId);

/** The size a photo is drawn at when compressed: inside COMPRESS_MAX_EDGE, never enlarged. */
export function compressedDimensions(width: number, height: number, maxEdge = COMPRESS_MAX_EDGE) {
  const longest = Math.max(width, height);
  if (longest <= maxEdge || longest <= 0) return { width, height };
  const scale = maxEdge / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The bytes of a data: URL, as a file to upload. */
export function dataUrlToFile(dataUrl: string, name: string): File {
  const comma = dataUrl.indexOf(',');
  const mime = /^data:([^;,]+)/.exec(dataUrl)?.[1] ?? 'application/octet-stream';
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], name, { type: mime });
}

/** A file name for a beat's photo, from its label and type. */
export function pictureFileName(label: string, mime: string): string {
  const ext = mime === 'image/jpeg' ? 'jpg' : (mime.split('/')[1] || 'img').replace(/[^a-z0-9]/gi, '');
  const stem = [...label].map(c => (c.charCodeAt(0) < 32 ? ' ' : c)).join('').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'beat';
  return `${stem}.${ext}`;
}
