/**
 * Text alternatives for the pictures a writer puts in a project (ATAG B.2.3,
 * WCAG 1.1.1), and the language a script is written in (WCAG 3.1.1).
 *
 * Every picture — an image in the script or on its title page, a storyboard
 * frame, a beat's image, a mood-board card, a character's or a location's
 * photo — keeps the same two fields beside its asset reference:
 *
 * - `alt`: what the picture shows, for someone who cannot see it.
 * - `decorative`: the writer says it adds nothing a reader would miss, so
 *   screen readers skip it and no description is asked for.
 *
 * Both are optional, so every older document and every older build reads the
 * picture exactly as before. A picture with neither is "not described" and
 * Script Health lists it (utils/scriptHealth).
 */

/** The longest description kept: a description, not an essay. */
export const MAX_ALT_LENGTH = 1000;

export interface AltText {
  alt: string;
  decorative: boolean;
}

/** A description as stored: one line, trimmed, capped. */
export function cleanAlt(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_ALT_LENGTH);
}

/** The description and decorative flag of anything that might carry them. */
export function readAltText(raw: unknown, keys: { alt?: string; decorative?: string } = {}): AltText {
  if (!raw || typeof raw !== 'object') return { alt: '', decorative: false };
  const r = raw as Record<string, unknown>;
  return { alt: cleanAlt(r[keys.alt ?? 'alt']), decorative: r[keys.decorative ?? 'decorative'] === true };
}

/**
 * A picture's file name is not a description, whatever field it landed in:
 * "IMG_2041.JPG" tells a listener nothing. Some uploads used to put it there.
 */
export function looksLikeFileName(alt: string): boolean {
  return /^[^\s/\\]+\.(?:png|jpe?g|gif|webp|heic|heif|bmp|svg|tiff?|avif)$/i.test(alt.trim());
}

/** True when the picture is described, or marked as decorative. */
export function isDescribed(text: AltText): boolean {
  return text.decorative || (!!text.alt && !looksLikeFileName(text.alt));
}

/**
 * What an exported `alt` says: the description, or nothing for a decorative
 * picture — and nothing for one never described, which a reader then skips
 * rather than hearing a file name.
 */
export function exportAlt(text: AltText): string {
  return text.decorative || looksLikeFileName(text.alt) ? '' : text.alt;
}

/** The attributes to keep on a record, leaving the defaults off so older files read the same. */
export function altFields(text: Partial<AltText>): Partial<AltText> {
  const alt = cleanAlt(text.alt);
  return { ...(alt ? { alt } : {}), ...(text.decorative ? { decorative: true } : {}) };
}

/** A plausible BCP 47 language tag ("fr", "pt-BR", "zh-Hant"), or null. */
export function languageTag(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const tag = raw.trim().replace(/_/g, '-');
  return /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(tag) ? tag : null;
}

/** The fields as the writer typed them, for a text box: reading through `cleanAlt` would eat a space as it is typed. */
export function editableAltText(raw: unknown, keys: { alt?: string; decorative?: string } = {}): AltText {
  if (!raw || typeof raw !== 'object') return { alt: '', decorative: false };
  const r = raw as Record<string, unknown>;
  const alt = r[keys.alt ?? 'alt'];
  return { alt: typeof alt === 'string' ? alt : '', decorative: r[keys.decorative ?? 'decorative'] === true };
}

/**
 * Alt text for a list of pictures held as asset ids (a character's or a
 * location's photos), keyed by asset id. Only described or decorative
 * pictures have an entry.
 */
export type AltTextMap = Record<string, Partial<AltText>>;

/** A stored map, made safe: string keys, and only entries that say something. */
export function cleanAltMap(raw: unknown): AltTextMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: AltTextMap = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!id || !value || typeof value !== 'object') continue;
    const r = value as Record<string, unknown>;
    const entry = {
      ...(typeof r.alt === 'string' && r.alt ? { alt: r.alt.slice(0, MAX_ALT_LENGTH) } : {}),
      ...(r.decorative === true ? { decorative: true } : {}),
    };
    if (Object.keys(entry).length) out[id] = entry;
  }
  return out;
}

/** The map with one picture's entry replaced, or dropped when it says nothing. */
export function setAltEntry(map: AltTextMap | undefined, id: string, text: AltText): AltTextMap {
  const next = { ...(map ?? {}) };
  delete next[id];
  if (text.alt || text.decorative) next[id] = { ...(text.alt ? { alt: text.alt } : {}), ...(text.decorative ? { decorative: true } : {}) };
  return next;
}

/** The map for pictures given new ids (a project copied or imported). */
export function remapAltMap(map: unknown, to: (id: string) => string): AltTextMap {
  const out: AltTextMap = {};
  for (const [id, entry] of Object.entries(cleanAltMap(map))) out[to(id)] = entry;
  return out;
}

/**
 * A picture's alt text as Word keeps it (`wp:docPr`): the description is what
 * Word's Alt Text pane shows and screen readers read; a decorative picture,
 * or one never described, gets none.
 */
export function docxAltText(text: AltText, name: string): { name: string; description: string; title: string } {
  const alt = exportAlt(text);
  return { name, description: alt, title: alt };
}
