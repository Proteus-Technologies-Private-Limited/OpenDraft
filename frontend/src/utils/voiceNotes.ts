/**
 * Voice notes: short recordings about a scene, kept in its details
 * (utils/sceneDetails) so they move with it.
 *
 * The recording itself is a file in the project's assets, as a storyboard
 * picture is; the scene holds its id, its length, when it was made, and what
 * it says once somebody writes that down. Recording and playing them is
 * services/voiceNotes.
 */

export interface VoiceNote {
  id: string;
  /** The recording, in the project's assets. */
  assetId: string;
  /** The project that has it. */
  projectId: string;
  /** The name its file is stored under. */
  filename: string;
  /** Length in whole seconds; 0 when it could not be read. */
  seconds: number;
  /** When it was recorded or added, as an ISO date. */
  created: string;
  /** What it says; '' until it is written down. */
  text: string;
}

/** What an audio file is, by its extension. Also the files that can be added as a voice note. */
export const AUDIO_TYPES: Record<string, string> = {
  m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', mp3: 'audio/mpeg', wav: 'audio/wav',
  webm: 'audio/webm', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac',
};

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** A scene's voice notes, whatever the file or a collaborator sent; one without a recording is dropped. */
export function readVoiceNotes(raw: unknown): VoiceNote[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.flatMap((item): VoiceNote[] => {
    if (!item || typeof item !== 'object') return [];
    const r = item as Record<string, unknown>;
    const id = text(r.id);
    const assetId = text(r.assetId);
    if (!id || !assetId || seen.has(id)) return [];
    seen.add(id);
    const seconds = typeof r.seconds === 'number' && Number.isFinite(r.seconds) && r.seconds > 0 ? Math.round(r.seconds) : 0;
    return [{ id, assetId, projectId: text(r.projectId), filename: text(r.filename), seconds, created: text(r.created), text: text(r.text) }];
  });
}

/** The voice notes in a scene heading's attributes. */
export function voiceNotesIn(attrs: Record<string, unknown> | null | undefined): VoiceNote[] {
  const details = attrs?.sceneDetails;
  return details && typeof details === 'object' ? readVoiceNotes((details as Record<string, unknown>).voiceNotes) : [];
}

/** "1:05", or "1:02:05" past an hour. */
export function clockTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const pad = (n: number) => String(n).padStart(2, '0');
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  return `${hours ? `${hours}:${pad(minutes)}` : minutes}:${pad(whole % 60)}`;
}
