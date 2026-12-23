/**
 * A talking book: the script's text and a Table Read recording of it in one
 * EPUB 3, joined by Media Overlays (SMIL) so a reader that plays them
 * highlights each line as it is spoken, and one that does not still has the
 * whole text and the audio.
 *
 * Each scene is a chapter with its own XHTML page, its own MP3 and the SMIL
 * file that pairs every line on the page with its stretch of the audio. The
 * package says so in its accessibility metadata (synchronizedAudioText), so a
 * catalogue or library can find the book by it.
 */
import JSZip from 'jszip';
import type { LineKind } from '../services/tts/script';
import { escapeXml as esc } from './epubExporter';
import { uuid } from './uuid';

export interface TalkingBookLine {
  kind: LineKind;
  text: string;
  /** The character's cue as written, for a speech. */
  cue: string | null;
  /** Seconds into the chapter's audio. */
  begin: number;
  end: number;
}

export interface TalkingBookChapter {
  title: string;
  /** MP3 of the chapter. */
  audio: Uint8Array;
  /** Seconds. */
  duration: number;
  lines: TalkingBookLine[];
}

export interface TalkingBookOptions {
  title: string;
  author?: string;
  language: string;
  /** Heading of the table of contents. */
  contentsLabel: string;
  /** Reading direction: sets every page's `dir` and the spine's page progression. */
  direction?: 'ltr' | 'rtl';
  /** One sentence for the accessibility summary, in the book's language. */
  summary: string;
  /** Fixed for tests; a fresh one otherwise. */
  identifier?: string;
  modified?: Date;
}

/** The class a reading system puts on the line being spoken. */
const ACTIVE_CLASS = '-epub-media-overlay-active';

const STYLE = `body { font-family: serif; line-height: 1.5; margin: 0 5%; }
h1 { margin: 2em 0 1em; page-break-before: always; text-transform: uppercase; font-size: 1.1em; }
p { margin: 0 0 1em; }
.character { margin: 1em 0 0; margin-inline-start: 35%; text-transform: uppercase; }
.dialogue, .lyrics { margin: 0 20% 1em; }
.lyrics { font-style: italic; }
.parenthetical { margin: 0; margin-inline: 28% 30%; }
.transition { text-align: end; text-transform: uppercase; }
.heading { text-align: center; text-transform: uppercase; }
.character + .dialogue, .character + .lyrics, .character + .parenthetical, .parenthetical + .dialogue { margin-top: 0; }
.${ACTIVE_CLASS} { background-color: #ffe58a; color: #000; }
`;

const SPEECH = new Set<LineKind>(['dialogue', 'lyrics', 'parenthetical']);

/** SMIL clock value: seconds with millisecond precision. */
const clip = (s: number) => `${Math.max(0, s).toFixed(3)}s`;

/** EPUB's media:duration: h:mm:ss.fff. */
export function clockValue(seconds: number): string {
  const ms = Math.round(Math.max(0, seconds) * 1000);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = (ms % 60_000) / 1000;
  return `${h}:${String(m).padStart(2, '0')}:${s.toFixed(3).padStart(6, '0')}`;
}

/**
 * A chapter's page. Every spoken line gets an id the SMIL points at; a
 * speech whose cue was not read aloud still shows the cue above it, unsynced,
 * so the page reads as a script.
 */
function chapterBody(ch: TalkingBookChapter, n: number): { body: string; ids: string[] } {
  const ids: string[] = [];
  const parts: string[] = [];
  const headingRead = ch.lines[0]?.kind === 'sceneHeading';
  if (!headingRead) parts.push(`<h1>${esc(ch.title)}</h1>`);
  let cueShown: string | null = null;
  ch.lines.forEach((line, i) => {
    const id = `c${n}l${i + 1}`;
    ids.push(id);
    if (line.kind === 'sceneHeading') {
      parts.push(`<h1 id="${id}">${esc(line.text)}</h1>`);
      cueShown = null;
      return;
    }
    if (line.kind === 'character') {
      parts.push(`<p id="${id}" class="character">${esc(line.text)}</p>`);
      cueShown = line.cue;
      return;
    }
    if (SPEECH.has(line.kind)) {
      if (line.cue && line.cue !== cueShown) parts.push(`<p class="character">${esc(line.cue)}</p>`);
      cueShown = line.cue;
    } else {
      cueShown = null;
    }
    parts.push(`<p id="${id}" class="${line.kind}">${esc(line.text)}</p>`);
  });
  return { body: parts.join('\n'), ids };
}

const xhtml = (title: string, lang: string, body: string, dir?: 'ltr' | 'rtl') => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${esc(lang)}" lang="${esc(lang)}"${dir ? ` dir="${dir}"` : ''}>
<head><meta charset="UTF-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>${body}</body>
</html>
`;

/** The script and its recording as an EPUB 3 talking book. */
export async function buildTalkingBook(chapters: TalkingBookChapter[], options: TalkingBookOptions): Promise<Uint8Array> {
  const title = options.title.trim() || 'Untitled' /* i18n-ignore: e-book metadata, never shown in the app */;
  const lang = options.language || 'en';
  const id = options.identifier ?? `urn:uuid:${uuid()}`;
  const modified = (options.modified ?? new Date()).toISOString().replace(/\.\d+Z$/, 'Z');
  const name = (i: number) => `chapter-${i + 1}`;

  const zip = new JSZip();
  // The mimetype entry must come first and be stored uncompressed.
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`);
  zip.file('OEBPS/style.css', STYLE);

  chapters.forEach((ch, i) => {
    const { body, ids } = chapterBody(ch, i + 1);
    zip.file(`OEBPS/${name(i)}.xhtml`, xhtml(ch.title, lang, body, options.direction));
    // MP3 is already compressed: deflating it again only costs time.
    zip.file(`OEBPS/audio/${name(i)}.mp3`, ch.audio, { compression: 'STORE' });
    // Each clip runs on to where the next line starts, so a reader keeps the
    // pause between lines rather than running them together.
    const pars = ch.lines.map((line, k) =>
      `<par id="${ids[k]}p"><text src="${name(i)}.xhtml#${ids[k]}"/><audio src="audio/${name(i)}.mp3" clipBegin="${clip(line.begin)}" clipEnd="${clip(Math.max(line.end, ch.lines[k + 1]?.begin ?? ch.duration))}"/></par>`,
    ).join('\n    ');
    zip.file(`OEBPS/${name(i)}.smil`, `<?xml version="1.0" encoding="UTF-8"?>
<smil xmlns="http://www.w3.org/ns/SMIL" xmlns:epub="http://www.idpf.org/2007/ops" version="3.0">
  <body>
    <seq id="${name(i)}-seq" epub:textref="${name(i)}.xhtml" epub:type="chapter">
    ${pars}
    </seq>
  </body>
</smil>
`);
  });

  const navItems = chapters.map((ch, i) => `<li><a href="${name(i)}.xhtml">${esc(ch.title)}</a></li>`).join('');
  zip.file('OEBPS/nav.xhtml', xhtml(options.contentsLabel, lang,
    `<nav epub:type="toc" id="toc"><h1>${esc(options.contentsLabel)}</h1><ol>${navItems}</ol></nav>`, options.direction));
  const navPoints = chapters.map((ch, i) =>
    `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(ch.title)}</text></navLabel><content src="${name(i)}.xhtml"/></navPoint>`).join('\n    ');
  zip.file('OEBPS/toc.ncx', `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="${esc(id)}"/></head>
  <docTitle><text>${esc(title)}</text></docTitle>
  <navMap>
    ${navPoints}
  </navMap>
</ncx>
`);

  const total = chapters.reduce((n, ch) => n + ch.duration, 0);
  const durations = chapters.map((ch, i) =>
    `<meta property="media:duration" refines="#mo${i + 1}">${clockValue(ch.duration)}</meta>`).join('\n    ');
  const manifest = chapters.map((_, i) => [
    `<item id="c${i + 1}" href="${name(i)}.xhtml" media-type="application/xhtml+xml" media-overlay="mo${i + 1}"/>`,
    `<item id="mo${i + 1}" href="${name(i)}.smil" media-type="application/smil+xml"/>`,
    `<item id="a${i + 1}" href="audio/${name(i)}.mp3" media-type="audio/mpeg"/>`,
  ].join('\n    ')).join('\n    ');
  const spine = chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('');
  const creator = options.author?.trim() ? `\n    <dc:creator>${esc(options.author.trim())}</dc:creator>` : '';
  zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${esc(lang)}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${esc(id)}</dc:identifier>
    <dc:title>${esc(title)}</dc:title>${creator}
    <dc:language>${esc(lang)}</dc:language>
    <meta property="dcterms:modified">${modified}</meta>
    <meta property="media:duration">${clockValue(total)}</meta>
    ${durations}
    <meta property="media:active-class">${ACTIVE_CLASS}</meta>
    <meta property="schema:accessMode">textual</meta>
    <meta property="schema:accessMode">auditory</meta>
    <meta property="schema:accessModeSufficient">textual</meta>
    <meta property="schema:accessModeSufficient">auditory</meta>
    <meta property="schema:accessModeSufficient">textual,auditory</meta>
    <meta property="schema:accessibilityFeature">synchronizedAudioText</meta>
    <meta property="schema:accessibilityFeature">structuralNavigation</meta>
    <meta property="schema:accessibilityFeature">tableOfContents</meta>
    <meta property="schema:accessibilityFeature">readingOrder</meta>
    <meta property="schema:accessibilityHazard">none</meta>
    <meta property="schema:accessibilitySummary">${esc(options.summary)}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
    ${manifest}
  </manifest>
  <spine toc="ncx"${options.direction ? ` page-progression-direction="${options.direction}"` : ''}>${spine}</spine>
</package>
`);

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/epub+zip' });
}
