/**
 * The music cue sheet of a finished film or episode: each piece in the order
 * it is heard, with its writers, publishers, use and length, which a
 * broadcaster sends to the collecting societies so that they can pay them.
 *
 * Its fields and the letters after each origin and use are those of the PRS
 * for Music cue sheet: music the characters hear, opening and closing music
 * are featured (F) and all other is background (B). Not to be confused with a
 * stage manager's cues.
 *
 * Saved with the script as `_musicCueSheet` (utils/saveContent); null until
 * something is added. Nothing in it changes the script, and what the script
 * says of its music is only offered (musicInScript in utils/clearanceReport).
 */
import type { ReportTable } from '../plugins/registry';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { t } from '../i18n';
import { formatDate, formatList, formatNumber } from '../i18n/format';
import { uuid } from './uuid';

/** Composer, author of the words, both, arranger. */
export const WRITER_ROLES = ['C', 'A', 'CA', 'AR'] as const;
export type WriterRole = (typeof WRITER_ROLES)[number];

/** Where the music comes from, by its letter on the sheet: performed live, commercial recording, video, library, commissioned. */
export const MUSIC_ORIGINS = ['X', 'L', 'C', 'P', 'V'] as const;
export type MusicOrigin = (typeof MUSIC_ORIGINS)[number];

export const MUSIC_USES = ['background', 'featured', 'opening', 'closing', 'logo'] as const;
export type MusicUse = (typeof MUSIC_USES)[number];
/** A logo is heard at the start or the end, so it is featured as they are. */
const letterOf = (use: MusicUse) => (use === 'background' ? 'B' : 'F');

export const PUBLISHING = ['unpublished', 'publicDomain'] as const;
export type Publishing = (typeof PUBLISHING)[number];

export const PRODUCTION_FIELDS = [
  'episode', 'episodeNumber', 'otherTitles', 'company', 'productionNumber', 'country', 'year', 'director', 'cast', 'channel', 'firstShown', 'preparedBy',
] as const;
export type ProductionField = (typeof PRODUCTION_FIELDS)[number];

/** A writer or a publisher of a piece. */
export interface RightsHolder {
  id: string;
  name: string;
  /** The collecting society: PRS, ASCAP… */
  society: string;
  /** The number the societies know them by (IPI, once CAE). */
  ipi: string;
  /** Per cent. */
  share?: number;
}
export interface MusicWriter extends RightsHolder { role: WriterRole | '' }

const CUE_TEXT = ['title', 'iswc', 'performer', 'label', 'isrc', 'scene', 'found'] as const;
/** `scene` is where it is in the script, as typed, and `found` what the script calls it when it was added from there. */
export interface MusicCue extends Record<(typeof CUE_TEXT)[number], string> {
  id: string;
  writers: MusicWriter[];
  publishers: RightsHolder[];
  /** Set when the piece has no publisher, or no copyright. */
  publishing: Publishing | '';
  origin: MusicOrigin | '';
  use: MusicUse | '';
  vocals: 'vocal' | 'instrumental' | '';
  /** Seconds from the start of the programme, or on its timecode. */
  start?: number;
  /** How long it is heard, in seconds. */
  seconds?: number;
}

export interface MusicCueSheet {
  production: Partial<Record<ProductionField, string>> & { seconds?: number };
  cues: MusicCue[];
}

export const EMPTY_SHEET: MusicCueSheet = { production: {}, cues: [] };

/** Whether this format is for something filmed or broadcast, which is what a cue sheet is for. */
export const hasMusicCues = (template: Pick<FormattingTemplate, 'scriptTypeGroup'> | null | undefined): boolean =>
  !['Stage', 'Prose', 'Comics'].includes(template?.scriptTypeGroup ?? '');

// ── Reading ─────────────────────────────────────────────────────────────────

type Raw = Record<string, unknown>;
const record = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? v as Raw : {});
const records = (v: unknown): Raw[] => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === 'object' && !Array.isArray(x));
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const oneOf = <T extends string>(v: unknown, known: readonly T[]): T | '' => known.find((k) => k === v) ?? '';
const amount = (v: unknown, most = Infinity): number | undefined => (typeof v === 'number' && v >= 0 && v <= most ? v : undefined);
/** The entry without the fields named, so what a newer version added is kept. */
const others = (raw: Raw, known: readonly string[]): Raw => Object.fromEntries(Object.entries(raw).filter(([k]) => !known.includes(k)));
const optional = <K extends string>(key: K, value: number | undefined) => (value === undefined ? {} : { [key]: value }) as Partial<Record<K, number>>;

const readHolder = (raw: Raw): RightsHolder => ({
  ...others(raw, ['share']),
  id: str(raw.id) || uuid(), name: str(raw.name), society: str(raw.society), ipi: str(raw.ipi),
  ...optional('share', amount(raw.share, 100)),
});

const readCue = (raw: Raw): MusicCue => ({
  ...others(raw, ['start', 'seconds']),
  id: str(raw.id) || uuid(),
  ...Object.fromEntries(CUE_TEXT.map((k) => [k, str(raw[k])])) as Record<(typeof CUE_TEXT)[number], string>,
  writers: records(raw.writers).map((w) => ({ ...readHolder(w), role: oneOf(w.role, WRITER_ROLES) })),
  publishers: records(raw.publishers).map(readHolder),
  publishing: oneOf(raw.publishing, PUBLISHING),
  origin: oneOf(raw.origin, MUSIC_ORIGINS),
  use: oneOf(raw.use, MUSIC_USES),
  vocals: oneOf(raw.vocals, ['vocal', 'instrumental'] as const),
  ...optional('start', amount(raw.start)),
  ...optional('seconds', amount(raw.seconds)),
});

export const newCue = (values: Partial<MusicCue> = {}): MusicCue => ({ ...readCue({}), ...values, id: uuid() });
export const newHolder = (): RightsHolder => readHolder({});
export const newWriter = (): MusicWriter => ({ ...newHolder(), role: 'CA' });

/** A sheet as a file or a collaborator sent it, made safe to use; null when it holds nothing. */
export function normalizeMusicCueSheet(value: unknown): MusicCueSheet | null {
  let raw = value;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  const sheet = record(raw);
  const saved = record(sheet.production);
  const production: MusicCueSheet['production'] = {
    ...others(saved, [...PRODUCTION_FIELDS, 'seconds']),
    ...Object.fromEntries(PRODUCTION_FIELDS.flatMap((k) => (str(saved[k]) ? [[k, str(saved[k])]] : []))),
    ...optional('seconds', amount(saved.seconds)),
  };
  const cues = records(sheet.cues).map(readCue);
  const rest = others(sheet, ['production', 'cues']);
  return cues.length || Object.keys(production).length || Object.keys(rest).length ? { ...rest, production, cues } : null;
}

// ── Times ───────────────────────────────────────────────────────────────────

/**
 * Seconds from "1:23", "1:02:03" or a timecode with frames, "01:02:03:12",
 * whose frames are dropped. Half a second and more counts as a whole one, as
 * the societies ask. A number alone is seconds, but "3.45" is not a time: it
 * is as likely to be meant as 3:45. Undefined for nothing typed, null when it
 * is not a time.
 */
export function parseClock(text: string): number | null | undefined {
  const typed = text.trim();
  if (!typed) return undefined;
  if (/^\d{1,5}$/.test(typed)) return Number(typed);
  const m = /^(?:(\d{1,2}):)?(\d{1,3}):([0-5]?\d)([.,]\d+|[:;]\d{2})?$/.exec(typed);
  // Three numbers are hours, minutes and seconds, so frames need all four.
  const frames = /^[:;]/.test(m?.[4] ?? '');
  if (!m || (m[1] ? Number(m[2]) > 59 : frames)) return null;
  const part = frames ? 0 : Number((m[4] ?? '0').replace(',', '.'));
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Math.round(Number(m[3]) + part);
}

/** "1:23", and "1:02:03" from an hour on or when `hours` asks for them. */
export function formatClock(seconds: number, hours = false): string {
  const total = Math.round(seconds);
  const [h, m, s] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  const two = (n: number) => String(n).padStart(2, '0');
  return h || hours ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

export const totalMusic = (cues: MusicCue[]) => cues.reduce((sum, cue) => sum + (cue.seconds ?? 0), 0);

// ── What to look at ─────────────────────────────────────────────────────────

const named = <T extends RightsHolder>(holders: T[]) => holders.filter((h) => h.name.trim());

/** The labels of what a society cannot do without and the cue does not have yet. */
export function missingFrom(cue: MusicCue): string[] {
  return ([
    ['title', cue.title.trim()],
    ['writers', named(cue.writers).length],
    ['publishers', named(cue.publishers).length || cue.publishing],
    ['origin', cue.origin],
    ['use', cue.use],
    ['length', cue.seconds],
  ] as const).flatMap(([field, value]) => (value ? [] : [t(`tools:musicCues.${field}`)]));
}

const ISRC = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;

/** What to look into about a cue, the one above it given. */
export function cueWarnings(cue: MusicCue, above?: MusicCue): string[] {
  const out: string[] = [];
  const missing = missingFrom(cue);
  if (missing.length) out.push(t('tools:musicCues.missing', { fields: formatList(missing) }));
  const holders = [...named(cue.writers), ...named(cue.publishers)];
  if (holders.length && holders.every((h) => h.share !== undefined)) {
    const sum = (side: RightsHolder[]) => named(side).reduce((all, h) => all + h.share!, 0);
    const [writers, publishers] = [sum(cue.writers), sum(cue.publishers)];
    const total = writers + publishers;
    // Some societies count writers and publishers as one whole, others as two. Thirds never quite add up.
    const whole = (share: number) => Math.abs(share - 100) < 0.1;
    if (!whole(total) && !(whole(writers) && whole(publishers))) {
      out.push(t('tools:musicCues.shares', { total: formatNumber(total, { maximumFractionDigits: 2 }) }));
    }
  }
  if (cue.isrc.trim() && !ISRC.test(cue.isrc.replace(/[\s-]/g, '').toUpperCase())) out.push(t('tools:musicCues.isrcFormat'));
  if (cue.start !== undefined && above?.start !== undefined && cue.start < above.start) out.push(t('tools:musicCues.order'));
  return out;
}

const titleKey = (title: string) => title.trim().toLowerCase().replace(/’/g, "'");

/** The script's music that is not on the sheet yet. */
export function notOnSheet<T extends { name: string }>(found: T[], sheet: MusicCueSheet): T[] {
  const listed = new Set(sheet.cues.flatMap((cue) => [titleKey(cue.title), titleKey(cue.found)]));
  return found.filter(({ name }) => !listed.has(titleKey(name)));
}

/** A cue for each scene that names each piece, in the order of the script; what is in no scene comes last. */
export const cuesFrom = (found: Array<{ name: string; scenes: Array<{ number: string; index: number }> }>): MusicCue[] =>
  found.flatMap(({ name, scenes }) => (scenes.length ? scenes : [{ number: '', index: Infinity }]).map((scene) => ({ name, scene })))
    .sort((a, b) => (a.scene.index === b.scene.index ? 0 : a.scene.index - b.scene.index))
    .map(({ name, scene }) => newCue({ title: name, found: name, scene: scene.number }));

/** A holder given a name the sheet already has, with the society and number it has there. */
export function withKnownDetails<T extends RightsHolder>(holder: T, sheet: MusicCueSheet): T {
  if (holder.society || holder.ipi || !holder.name.trim()) return holder;
  const known = sheet.cues.flatMap((cue) => [...cue.writers, ...cue.publishers])
    .find((h) => h.id !== holder.id && h.name === holder.name && (h.society || h.ipi));
  return known ? { ...holder, society: known.society, ipi: known.ipi } : holder;
}

/**
 * The sheet once a name on it has been typed to its end. Not sooner: on the way
 * to a longer name it can be another company's, whose number would then be paid.
 */
export function withNameDone(sheet: MusicCueSheet, holderId: string): MusicCueSheet {
  const done = <T extends RightsHolder>(list: T[]) => list.map((h) => (h.id === holderId ? withKnownDetails(h, sheet) : h));
  return { ...sheet, cues: sheet.cues.map((cue) => ({ ...cue, writers: done(cue.writers), publishers: done(cue.publishers) })) };
}

// ── The sheet ───────────────────────────────────────────────────────────────

const holderLine = (holder: RightsHolder, role = '') => [
  `${holder.name.trim()}${role && ` (${role})`}`,
  holder.society.trim(),
  holder.share === undefined ? '' : `${formatNumber(holder.share, { maximumFractionDigits: 2 })}%`,
  holder.ipi.trim() && `IPI ${holder.ipi.trim()}`,
].filter(Boolean).join(' · ');

export const originLabel = (origin: MusicOrigin) => `${t(`tools:musicCues.origins.${origin}`)} (${origin})`;
export const musicUseLabel = (use: MusicUse) => `${t(`tools:musicCues.uses.${use}`)} (${letterOf(use)})`;

/** Its columns, with what each has of a cue and its share of a PDF page. One that is `extra` is left out while it is empty. */
const columns = (): Array<{ label: string; share: number; of: (cue: MusicCue, index: number) => string | number; extra?: boolean }> => [
  { label: t('tools:musicCues.number'), share: 4, of: (_cue, i) => i + 1 },
  { label: t('tools:musicCues.title'), share: 14, of: (cue) => cue.title.trim() },
  { label: 'ISWC', share: 9, of: (cue) => cue.iswc.trim(), extra: true }, // i18n-ignore: name of a code
  { label: t('tools:musicCues.writers'), share: 19, of: (cue) => named(cue.writers).map((w) => holderLine(w, w.role)).join('\n') },
  {
    label: t('tools:musicCues.publishers'), share: 16,
    of: (cue) => [
      ...named(cue.publishers).map((p) => holderLine(p)),
      ...(cue.publishing && !(cue.publishing === 'unpublished' && named(cue.publishers).length) ? [t(`tools:musicCues.publishingKinds.${cue.publishing}`)] : []),
    ].join('\n'),
  },
  { label: t('tools:musicCues.performer'), share: 11, of: (cue) => cue.performer.trim(), extra: true },
  { label: t('tools:musicCues.label'), share: 10, of: (cue) => cue.label.trim(), extra: true },
  { label: 'ISRC', share: 10, of: (cue) => cue.isrc.trim(), extra: true }, // i18n-ignore: name of a code
  { label: t('tools:musicCues.origin'), share: 10, of: (cue) => cue.origin && originLabel(cue.origin) },
  { label: t('tools:musicCues.use'), share: 10, of: (cue) => [cue.use && musicUseLabel(cue.use), cue.vocals && t(`tools:musicCues.${cue.vocals}`)].filter(Boolean).join('\n') },
  { label: t('tools:musicCues.start'), share: 7, of: (cue) => (cue.start === undefined ? '' : formatClock(cue.start, true)), extra: true },
  { label: t('tools:musicCues.end'), share: 7, of: (cue) => (cue.start === undefined || !cue.seconds ? '' : formatClock(cue.start + cue.seconds, true)), extra: true },
  { label: t('tools:musicCues.length'), share: 7, of: (cue) => (cue.seconds ? formatClock(cue.seconds) : '') },
];

/** A saved day in the writer's language, or as it was typed when it is not a date. */
const dayText = (day: string) => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? formatDate(new Date(`${day}T12:00:00`), { dateStyle: 'medium' }) : day);

/** Each production detail that was filled in, with its label. */
function productionLines({ production, cues }: MusicCueSheet): Array<[label: string, value: string]> {
  const lines = PRODUCTION_FIELDS.map((field): [string, string] => {
    const value = (production[field] ?? '').trim();
    return [t(`tools:musicCues.fields.${field}`), field === 'firstShown' ? dayText(value) : value];
  });
  lines.push([t('tools:musicCues.runningTime'), production.seconds ? formatClock(production.seconds, true) : '']);
  lines.push([t('tools:musicCues.musicTime'), totalMusic(cues) ? formatClock(totalMusic(cues), true) : '']);
  return lines.filter(([, value]) => value);
}

/** The cues, one row each, with the production's details under them for a file that has no other place for them. */
export function musicCueSheetReport(sheet: MusicCueSheet | null, { details = true } = {}): ReportTable {
  const { cues } = sheet ?? EMPTY_SHEET;
  const shown = columns().map((col) => ({ ...col, cells: cues.map(col.of) })).filter((col) => !col.extra || col.cells.some(Boolean));
  const unfinished = cues.flatMap((cue, i) => (missingFrom(cue).length ? [String(i + 1)] : []));
  return {
    title: t('tools:musicCues.sheet'),
    summary: cues.length ? t('tools:musicCues.summary', { cues: cues.length, length: formatClock(totalMusic(cues), true) }) : t('tools:musicCues.empty'),
    columns: shown.map((col) => col.label),
    rows: cues.map((_, i) => shown.map((col) => col.cells[i])),
    columnShares: shown.map((col) => col.share),
    notes: [
      ...(details && sheet ? productionLines(sheet).map(([label, value]) => `${label}: ${value}`) : []),
      // A sheet sent in part has to say so.
      ...(unfinished.length ? [t('tools:musicCues.incomplete', { cues: formatList(unfinished) })] : []),
    ],
  };
}

/** The sheet to send: the production, then its music. */
export function musicCueSheetTables(sheet: MusicCueSheet, scriptTitle: string): ReportTable[] {
  const music = musicCueSheetReport(sheet, { details: false });
  return [
    {
      title: music.title,
      columns: [t('tools:musicCues.production'), ''],
      rows: [[t('tools:musicCues.title'), scriptTitle], ...productionLines(sheet)],
      columnShares: [25, 75],
    },
    { ...music, title: t('tools:musicCues.music') },
  ];
}
