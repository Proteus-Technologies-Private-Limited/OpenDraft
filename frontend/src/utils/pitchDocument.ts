/**
 * File → Export → Pitch Document…: the project on a few landscape pages to
 * send or present: a cover with the logline, the story, the script at a
 * glance, its characters with their pictures, and the writer. A series adds
 * its world, its tone, season one and the seasons after it. A page with
 * nothing to say is left out.
 *
 * The details are the submission details (utils/submissionPackage), the series
 * pages are kept on the project, and the characters come from their profiles.
 */
import type { jsPDF } from 'jspdf';
import type { JSONContent } from '@tiptap/react';
import type { CharacterProfile } from '../stores/editorStore';
import { CHARACTERS_PER_PAGE } from './pitchChoices';
import { SERIES_FIELDS, type SeriesPitch } from './seriesPitch';
import type { SubmissionDetails } from './submissionPackage';
import { computeCharacterDialogue } from './scriptStatistics';
import { characterKey } from './nodeText';
import { plainText } from './scriptReports';
import { embedUnicodeFonts, requiredUnicodeFaces, type StyledText } from './pdfUnicodeFont';
import { pdfTextKit } from './pdfTextKit';
import { setDocumentInfo } from './pdfDocumentInfo';
import { fitPicture, type LoadedPicture } from './storyboardPdf';

export interface PitchCharacter {
  name: string;
  role: string;
  age: string;
  /** Who to picture in the part. */
  castingLine?: string;
  description: string;
  imageUrl: string | null;
}

export interface PitchContent {
  details: SubmissionDetails;
  /** "110 pages · about 1h 50m", or empty. */
  length: string;
  characters: PitchCharacter[];
  /** Left out when the script is pitched on its own. */
  series?: SeriesPitch | null;
}

export interface PitchText {
  writtenBy: (author: string) => string;
  story: string;
  logline: string;
  synopsis: string;
  glance: string;
  genre: string;
  length: string;
  comparables: string;
  characters: string;
  castingLine: (who: string) => string;
  /** The headings of the series pages. */
  series: SeriesPitch;
  writer: string;
  contact: string;
  representation: string;
  page: (number: number, total: number) => string;
}

export type PitchPictureLoader = (url: string) => Promise<LoadedPicture>;

const ROLE_ORDER = ['lead', 'supporting', 'featured'];
/** Leads first, and parts without a role last. */
export const roleRank = (role: string) => {
  const i = ROLE_ORDER.indexOf(role.trim().toLowerCase());
  return i < 0 ? ROLE_ORDER.length : i;
};

/**
 * The characters worth a place in a pitch, leads first and then by how much
 * they speak: everyone who speaks, and anyone with a profile that says
 * something about them.
 */
export function pitchCharacters(
  doc: JSONContent,
  profiles: CharacterProfile[],
  imageUrl: (assetId: string) => string | null,
): PitchCharacter[] {
  // Cues are upper-case and may carry an extension ("SAM (YOUNG)"); profiles
  // keep the writer's spelling. Both are matched by the same key, so one
  // character is listed once.
  const lines = new Map<string, number>();
  const spoken = new Map<string, string>();
  for (const c of computeCharacterDialogue(doc, profiles)) {
    const key = characterKey(c.name);
    if (!key) continue;
    lines.set(key, (lines.get(key) ?? 0) + c.lineCount);
    if (!spoken.has(key)) spoken.set(key, c.name);
  }
  const byKey = new Map(profiles.map((p) => [characterKey(p.name), p]));
  const keys = new Set([
    ...lines.keys(),
    ...profiles.filter((p) => p.role || p.description || p.arc || p.castingLine || p.images?.length).map((p) => characterKey(p.name)),
  ]);
  keys.delete('');
  return [...keys]
    .map((key) => {
      const profile = byKey.get(key);
      return {
        key,
        name: profile?.name ?? spoken.get(key) ?? key,
        role: profile?.role ?? '',
        age: profile?.age ?? '',
        castingLine: profile?.castingLine?.trim(),
        description: plainText(profile?.description ?? '') || plainText(profile?.arc ?? ''),
        imageUrl: profile?.images?.[0] ? imageUrl(profile.images[0]) : null,
      };
    })
    .sort((a, b) => roleRank(a.role) - roleRank(b.role) || (lines.get(b.key) ?? 0) - (lines.get(a.key) ?? 0))
    .map(({ key: _key, ...character }) => character);
}

const MARGIN = 54;
const ACCENT: [number, number, number] = [44, 82, 130];
const MUTED = 110;
const CARD_GAP = 24;
const PORTRAIT = { w: 96, h: 120 };

export async function pitchDocumentPdf(content: PitchContent, text: PitchText, load?: PitchPictureLoader): Promise<Uint8Array> {
  const { details, characters, series } = content;
  const loadPicture = load ?? (async (url: string) => (await import('./imageAsset')).loadImageData(url));
  const { default: JsPDF } = await import('jspdf');
  const pdf: jsPDF = new JsPDF({ unit: 'pt', format: 'letter', orientation: 'landscape' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const usable = pageW - MARGIN * 2;
  const bottom = pageH - MARGIN;

  const pictures = new Map<string, LoadedPicture>();
  for (const url of new Set(characters.map((c) => c.imageUrl).filter((u): u is string => !!u))) {
    pictures.set(url, await loadPicture(url).catch(() => null));
  }

  const comparables = details.comparables.trim();
  const glance = [
    [text.genre, details.genre.trim()],
    [text.length, content.length],
    [text.comparables, comparables],
  ].filter(([, value]) => value);
  const writer = [details.bio, details.contact, details.representation].some((v) => v.trim());

  const seriesPages = series ? SERIES_FIELDS.filter((key) => series[key].trim()) : [];

  const drawn: StyledText[] = [
    { text: details.title, bold: true },
    { text: text.writtenBy(details.author) },
    { text: details.logline, italic: true },
    ...[details.synopsis, details.bio, details.contact, details.representation, ...glance.flat(), text.page(1, 1)].map((t) => ({ text: t })),
    ...[text.story, text.logline, text.synopsis, text.glance, text.characters, text.writer, text.contact, text.representation]
      .map((t) => ({ text: t, bold: true })),
    ...seriesPages.flatMap((key) => [{ text: text.series[key], bold: true }, { text: series?.[key] ?? '' }]),
    ...characters.flatMap((c) => [{ text: c.name, bold: true }, { text: c.castingLine ? text.castingLine(c.castingLine) : '', italic: true }, { text: [c.role, c.age].join(' ') }, { text: c.description }]),
  ].map((item) => ({ ...item, sans: true }));
  const fonts = await embedUnicodeFonts(pdf, requiredUnicodeFaces(drawn), 0);
  const { write, wrap } = await pdfTextKit(pdf, fonts);

  let first = true;
  let y = MARGIN;
  const newPage = () => {
    if (!first) pdf.addPage();
    first = false;
    y = MARGIN;
  };
  const heading = (label: string) => {
    newPage();
    pdf.setFillColor(...ACCENT);
    pdf.rect(MARGIN, y, 40, 3, 'F');
    pdf.setTextColor(...ACCENT);
    pdf.setFontSize(22);
    write(label, MARGIN, y + 30, 'bold');
    pdf.setTextColor(0);
    y += 52;
  };
  /** A label never sits alone at the foot of a page: with less than three lines' room under it, it starts the next one. */
  const label = (name: string, again: string, x = MARGIN, size = 13) => {
    if (y + 18 + size * 1.45 * 3 > bottom) heading(again);
    pdf.setTextColor(...ACCENT);
    pdf.setFontSize(10);
    write(name.toLocaleUpperCase(), x, y + 10, 'bold');
    pdf.setTextColor(0);
    y += 18;
  };
  /** One line of `body`, cut short with an ellipsis when it is wider than `width`. */
  const fitted = (body: string, width: number, style: 'normal' | 'bold' | 'italic', maxLines = 1): string[] => {
    const lines = wrap(body, width, style);
    if (lines.length <= maxLines) return lines;
    const kept = lines.slice(0, maxLines);
    let last = `${kept[maxLines - 1]}…`;
    while (last.length > 1 && wrap(last, width, style).length > 1) last = `${last.slice(0, -2)}…`;
    kept[maxLines - 1] = last;
    return kept;
  };
  /** Paragraphs that run on to a fresh page under the same heading when they fill this one. */
  const flow = (body: string, size: number, again: string, x = MARGIN, width = usable, gap = size * 0.6) => {
    pdf.setFontSize(size);
    const lineH = size * 1.45;
    for (const para of body.split(/\n+/).map((p) => p.trim()).filter(Boolean)) {
      for (const line of wrap(para, width, 'normal')) {
        if (y + lineH > bottom) { heading(again); pdf.setFontSize(size); }
        write(line, x, y + size, 'normal');
        y += lineH;
      }
      y += gap;
    }
  };

  // Cover.
  newPage();
  pdf.setFillColor(...ACCENT);
  pdf.rect(0, 0, pageW, 10, 'F');
  pdf.setFontSize(40);
  const titleLines = wrap(details.title, usable, 'bold');
  let cy = pageH * 0.36 - ((titleLines.length - 1) * 46) / 2;
  titleLines.forEach((line) => { write(line, pageW / 2, cy, 'bold', { align: 'center' }); cy += 46; });
  pdf.setFontSize(13);
  pdf.setTextColor(MUTED);
  if (details.genre.trim()) { write(details.genre.trim(), pageW / 2, cy, 'normal', { align: 'center' }); cy += 22; }
  if (details.author.trim()) { write(text.writtenBy(details.author.trim()), pageW / 2, cy, 'normal', { align: 'center' }); cy += 22; }
  pdf.setTextColor(0);
  if (details.logline.trim()) {
    cy += 24;
    pdf.setFontSize(15);
    for (const line of wrap(details.logline.trim(), usable * 0.75, 'italic')) {
      write(line, pageW / 2, cy, 'italic', { align: 'center' });
      cy += 22;
    }
  }

  if (details.synopsis.trim() || details.logline.trim()) {
    heading(text.story);
    if (details.logline.trim()) { label(text.logline, text.story); flow(details.logline, 13, text.story); y += 8; }
    if (details.synopsis.trim()) { label(text.synopsis, text.story, MARGIN, 12); flow(details.synopsis, 12, text.story); }
  }

  const seriesPage = (key: keyof SeriesPitch) => {
    if (!series || !seriesPages.includes(key)) return;
    heading(text.series[key]);
    flow(series[key], 13, text.series[key]);
  };
  seriesPage('world');
  seriesPage('tone');

  if (glance.length) {
    heading(text.glance);
    for (const [name, value] of glance) { label(name, text.glance); flow(value, 13, text.glance); y += 6; }
  }

  if (characters.length) {
    const withPictures = characters.some((c) => c.imageUrl);
    const cardW = (usable - CARD_GAP) / 2;
    const cardH = (bottom - MARGIN - 52 - CARD_GAP) / 2;
    characters.forEach((c, i) => {
      if (i % CHARACTERS_PER_PAGE === 0) heading(text.characters);
      const x = MARGIN + (i % 2) * (cardW + CARD_GAP);
      const top = MARGIN + 52 + Math.floor((i % CHARACTERS_PER_PAGE) / 2) * (cardH + CARD_GAP);
      let tx = x;
      if (withPictures) {
        pdf.setDrawColor(200);
        pdf.setLineWidth(0.5);
        pdf.rect(x, top, PORTRAIT.w, PORTRAIT.h);
        const picture = c.imageUrl ? pictures.get(c.imageUrl) : null;
        if (picture) {
          const box = fitPicture(picture.width, picture.height, PORTRAIT.w, PORTRAIT.h);
          try { pdf.addImage(picture.dataUrl, 'PNG', x + box.x, top + box.y, box.w, box.h); } catch { /* drawn as an empty frame */ }
        }
        tx += PORTRAIT.w + 14;
      }
      const tw = x + cardW - tx;
      let ty = top;
      pdf.setFontSize(15);
      for (const line of fitted(c.name, tw, 'bold', 2)) { write(line, tx, ty + 14, 'bold'); ty += 19; }
      ty += 3;
      const meta = [c.role, c.age].filter((v) => v.trim()).join(' · ');
      if (meta) {
        pdf.setFontSize(10);
        pdf.setTextColor(MUTED);
        write(fitted(meta, tw, 'normal')[0], tx, ty + 10, 'normal');
        pdf.setTextColor(0);
        ty += 18;
      }
      if (c.castingLine) {
        pdf.setFontSize(10.5);
        for (const line of fitted(text.castingLine(c.castingLine), tw, 'italic', 2)) { write(line, tx, ty + 10.5, 'italic'); ty += 15; }
        ty += 4;
      }
      if (c.description) {
        pdf.setFontSize(10.5);
        const lineH = 10.5 * 1.4;
        const lines = wrap(c.description, tw, 'normal');
        const room = Math.max(1, Math.floor((top + cardH - ty) / lineH));
        if (lines.length > room) {
          lines.length = room;
          lines[room - 1] = `${lines[room - 1].replace(/\s*\S*$/, '')}…`;
        }
        lines.forEach((line, n) => write(line, tx, ty + 10.5 + n * lineH, 'normal'));
      }
    });
  }

  seriesPage('seasonOne');
  seriesPage('laterSeasons');

  if (writer) {
    heading(text.writer);
    if (details.bio.trim()) { flow(details.bio, 12, text.writer); y += 8; }
    const half = (usable - CARD_GAP) / 2;
    const blocks = ([[text.contact, details.contact], [text.representation, details.representation]] as const)
      .filter(([, value]) => value.trim());
    // Side by side when both fit on what is left of a page, after a fresh
    // page if need be; one under the other, flowing on, when they don't.
    pdf.setFontSize(11);
    const lineH = 11 * 1.45;
    const height = (value: string) => 18 + value.split(/\n+/).map((p) => p.trim()).filter(Boolean)
      .reduce((sum, para) => sum + wrap(para, half, 'normal').length * lineH, 0);
    // At least the room label() keeps under a label (three lines), or it would
    // start a page of its own for each block and split the pair.
    const tallest = Math.max(18 + 3 * lineH, ...blocks.map(([, value]) => height(value)));
    if (y + tallest > bottom && MARGIN + 52 + tallest <= bottom) heading(text.writer);
    if (y + tallest <= bottom) {
      const top = y;
      let end = y;
      blocks.forEach(([name, value], i) => {
        y = top;
        const x = MARGIN + i * (half + CARD_GAP);
        label(name, text.writer, x, 11);
        flow(value, 11, text.writer, x, half, 0);
        end = Math.max(end, y);
      });
      y = end;
    } else {
      for (const [name, value] of blocks) { label(name, text.writer, MARGIN, 11); flow(value, 11, text.writer, MARGIN, usable, 0); y += 8; }
    }
  }

  const total = pdf.getNumberOfPages();
  for (let n = 2; n <= total; n++) {
    pdf.setPage(n);
    pdf.setFontSize(8.5);
    pdf.setTextColor(MUTED);
    write(fitted(details.title, usable - 120, 'normal')[0] ?? '', MARGIN, pageH - MARGIN / 2, 'normal');
    write(text.page(n, total), pageW - MARGIN, pageH - MARGIN / 2, 'normal', { align: 'right' });
    pdf.setTextColor(0);
  }
  setDocumentInfo(pdf, { title: details.title, author: details.author, language: null, encrypted: false });
  return new Uint8Array(pdf.output('arraybuffer'));
}
