/**
 * Camera details for a Shot element: size, angle, movement, lens, how long it
 * takes to set up, and a storyboard frame.
 *
 * Kept on the shot node itself (`shotDetails`), like the costume a shot shows,
 * so moving, copying or cutting a shot takes its details with it and the
 * Shot List report reads them where the shot is.
 *
 * The frame is the shot node's own image attributes — `assetId`, `projectId`,
 * `scratchId`, `filename`, `src` — the shape an inserted picture has. So
 * everything that finds a document's pictures by those attributes (moving
 * them into a project on first save, backups, .odraft and ZIP packing, the
 * scratch store's sweep) finds a shot's frame too, with nothing new to learn.
 *
 * Size, angle and movement are stored as short ids and shown translated; an id
 * this version does not know (from a later one) is kept and shown as it is.
 */
import { t } from '../i18n';

export const SHOT_DETAILS_ATTR = 'shotDetails';

/** A storyboard frame: an image the asset store holds, named as an image node names it. */
export interface ShotFrame {
  assetId?: string | null;
  projectId?: string | null;
  scratchId?: string | null;
  filename?: string | null;
  src?: string | null;
}

export interface ShotDetails {
  size?: string;
  angle?: string;
  movement?: string;
  lens?: string;
  /** Minutes to set the shot up. */
  setup?: number;
}

/** The shot node attributes that name its frame. */
export const SHOT_FRAME_ATTRS = ['assetId', 'projectId', 'scratchId', 'filename', 'src'] as const;

/** Standard shot sizes, widest last. The id is the abbreviation crews use. */
export const SHOT_SIZES = ['ECU', 'CU', 'MCU', 'MS', 'MLS', 'LS', 'ELS', 'OTS', 'POV', 'INSERT', 'TWO'] as const;
export const SHOT_ANGLES = ['eye', 'high', 'low', 'overhead', 'dutch', 'ground'] as const;
export const SHOT_MOVEMENTS = ['static', 'pan', 'tilt', 'dolly', 'track', 'crane', 'handheld', 'steadicam', 'zoom', 'drone'] as const;

export type ShotField = 'size' | 'angle' | 'movement';
export const SHOT_CHOICES: Record<ShotField, readonly string[]> = {
  size: SHOT_SIZES,
  angle: SHOT_ANGLES,
  movement: SHOT_MOVEMENTS,
};

/** The longest setup a shot records, in minutes: a full day. */
const MAX_SETUP = 24 * 60;
const MAX_TEXT = 60;

const text = (v: unknown): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().slice(0, MAX_TEXT);
  return s || undefined;
};

/** A shot's frame from its node attributes, or null when it has none. */
export function shotFrameOf(attrs: Record<string, unknown> | null | undefined): ShotFrame | null {
  if (!attrs) return null;
  const str = (k: string) => (typeof attrs[k] === 'string' && attrs[k] ? (attrs[k] as string) : null);
  const frame: ShotFrame = {
    assetId: str('assetId'), projectId: str('projectId'), scratchId: str('scratchId'),
    filename: str('filename'), src: str('src'),
  };
  return frame.assetId || frame.scratchId || frame.src ? frame : null;
}

/** The node attributes for a frame; null clears them all. */
export function shotFrameAttrs(frame: ShotFrame | null): Record<(typeof SHOT_FRAME_ATTRS)[number], string | null> {
  return {
    assetId: frame?.assetId ?? null, projectId: frame?.projectId ?? null, scratchId: frame?.scratchId ?? null,
    filename: frame?.filename ?? null, src: frame?.src ?? null,
  };
}

/** A shot's details from its attribute, whatever shape it arrives in; {} for none. */
export function readShotDetails(raw: unknown): ShotDetails {
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return {}; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const o = value as Record<string, unknown>;
  const out: ShotDetails = {};
  const size = text(o.size); if (size) out.size = size;
  const angle = text(o.angle); if (angle) out.angle = angle;
  const movement = text(o.movement); if (movement) out.movement = movement;
  const lens = text(o.lens); if (lens) out.lens = lens;
  if (typeof o.setup === 'number' && Number.isFinite(o.setup) && o.setup > 0) out.setup = Math.min(MAX_SETUP, Math.round(o.setup));
  return out;
}

/** The attribute value for these details: null when there are none. */
export function shotDetailsAttr(details: ShotDetails): ShotDetails | null {
  const clean = readShotDetails(details);
  return Object.keys(clean).length ? clean : null;
}

/** Details with one field changed; an empty value removes it. */
export function withShotDetail<K extends keyof ShotDetails>(details: ShotDetails, key: K, value: ShotDetails[K] | '' | null): ShotDetails {
  const next = { ...details };
  if (value === '' || value === null || value === undefined) delete next[key];
  else next[key] = value as ShotDetails[K];
  return next;
}

const CHOICE_LABELS: Record<ShotField, Record<string, () => string>> = {
  size: {
    ECU: () => t('messages:shotDetails.size.ECU'),
    CU: () => t('messages:shotDetails.size.CU'),
    MCU: () => t('messages:shotDetails.size.MCU'),
    MS: () => t('messages:shotDetails.size.MS'),
    MLS: () => t('messages:shotDetails.size.MLS'),
    LS: () => t('messages:shotDetails.size.LS'),
    ELS: () => t('messages:shotDetails.size.ELS'),
    OTS: () => t('messages:shotDetails.size.OTS'),
    POV: () => t('messages:shotDetails.size.POV'),
    INSERT: () => t('messages:shotDetails.size.INSERT'),
    TWO: () => t('messages:shotDetails.size.TWO'),
  },
  angle: {
    eye: () => t('messages:shotDetails.angle.eye'),
    high: () => t('messages:shotDetails.angle.high'),
    low: () => t('messages:shotDetails.angle.low'),
    overhead: () => t('messages:shotDetails.angle.overhead'),
    dutch: () => t('messages:shotDetails.angle.dutch'),
    ground: () => t('messages:shotDetails.angle.ground'),
  },
  movement: {
    static: () => t('messages:shotDetails.movement.static'),
    pan: () => t('messages:shotDetails.movement.pan'),
    tilt: () => t('messages:shotDetails.movement.tilt'),
    dolly: () => t('messages:shotDetails.movement.dolly'),
    track: () => t('messages:shotDetails.movement.track'),
    crane: () => t('messages:shotDetails.movement.crane'),
    handheld: () => t('messages:shotDetails.movement.handheld'),
    steadicam: () => t('messages:shotDetails.movement.steadicam'),
    zoom: () => t('messages:shotDetails.movement.zoom'),
    drone: () => t('messages:shotDetails.movement.drone'),
  },
};

/** The translated name of a size, angle or movement id; an unknown id as it is. */
export function shotChoiceLabel(field: ShotField, id: string): string {
  const label = Object.prototype.hasOwnProperty.call(CHOICE_LABELS[field], id) ? CHOICE_LABELS[field][id] : null;
  if (!label) return id;
  try {
    return label() || id;
  } catch (err) {
    console.warn('[shotDetails] could not translate', field, id, err);
    return id;
  }
}

/** Minutes as the report shows them: 45 min, 1 h 30 min. */
export function formatSetup(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return t('messages:shotDetails.minutes', { count: m });
  if (m === 0) return t('messages:shotDetails.hours', { count: h });
  return t('messages:shotDetails.hoursMinutes', { hours: h, minutes: m });
}
