/**
 * Screenplay import from Rich Text Format.
 *
 * A screenplay saved as RTF (Final Draft, Movie Magic, Word, Fade In) keeps no
 * element types: it keeps what a printed page shows, each paragraph's indents,
 * alignment and spacing. So the paragraphs are laid out here the way they would
 * print, in Courier at their own size, and the printed lines go through the same
 * reading as a PDF's (pdfImport): the indent says cue, dialogue or
 * parenthetical, and what a line says tells a scene heading from action. The
 * import preview then lets the writer correct a whole indent at once.
 *
 * Only what affects that reading is interpreted: paragraph indents (direct, from
 * a paragraph style, by leading tabs, or first-line), alignment, space before
 * and after, page breaks, font size, capitals, and the text itself with its
 * escapes, code page (double-byte ones included) and Unicode. Fonts, colours,
 * pictures and binary data, headers, footers, hidden text and fields' codes are
 * skipped; table cells become paragraphs of their own.
 */
import { screenplayFromPdfPages, type ParsedPdfScreenplay, type PdfLine, type PdfPageText } from './pdfImport';
import { t } from '../i18n';

const TWIPS_PER_POINT = 20;

/** Destinations whose text is not part of the document body. */
const SKIPPED = new Set([
  'fonttbl', 'colortbl', 'info', 'pict', 'object', 'header', 'headerl', 'headerr', 'headerf',
  'footer', 'footerl', 'footerr', 'footerf', 'footnote', 'fldinst', 'listtable', 'listoverridetable', 'rsidtbl',
  'xmlnstbl', 'generator', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'filetbl', 'revtbl',
  'bkmkstart', 'bkmkend', 'shppict', 'nonshppict', 'background', 'pgdsctbl',
]);

/** Control words that stand for one character. */
const SYMBOLS: Record<string, string> = {
  tab: '\t', emdash: '—', endash: '–', lquote: '‘', rquote: '’', ldblquote: '“',
  rdblquote: '”', bullet: '•', emspace: ' ', enspace: ' ', qmspace: ' ', line: '\n',
};

/** Code pages whose characters take two bytes, by the names TextDecoder knows them by. */
const DOUBLE_BYTE: Record<number, string> = { 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5' };

interface Paragraph {
  text: string;
  /** Twips from the left margin; `first` is added on the first line. */
  left: number;
  right: number;
  first: number;
  align: 'l' | 'r' | 'c' | 'j';
  before: number;
  after: number;
  /** Font size in points. */
  size: number;
  pageBreakBefore: boolean;
}

interface Document {
  paragraphs: Paragraph[];
  paperWidth: number;
  paperHeight: number;
  marginLeft: number;
  marginRight: number;
  marginTop: number;
  marginBottom: number;
  defaultTab: number;
}

type ParaProps = Pick<Paragraph, 'left' | 'right' | 'first' | 'align' | 'before' | 'after' | 'pageBreakBefore'>;
/** What a paragraph style (\sN in the stylesheet) sets. */
interface Style { para: ParaProps; caps: boolean; size: number }
interface State {
  skip: boolean;
  hidden: boolean;
  caps: boolean;
  size: number;
  uc: number;
  para: ParaProps;
  /** Inside the stylesheet: control words describe styles, text names them. */
  styles: boolean;
  /** This group is one style of the stylesheet, numbered `styleId`. */
  styleEntry: boolean;
  styleId: number;
}

const plainPara = (): ParaProps => ({ left: 0, right: 0, first: 0, align: 'l', before: 0, after: 0, pageBreakBefore: false });

function decoderFor(codepage: number): TextDecoder {
  try {
    return new TextDecoder(DOUBLE_BYTE[codepage] ?? `windows-${codepage}`);
  } catch {
    return new TextDecoder('windows-1252');
  }
}

/** The paragraphs of an RTF document, with what decides their layout. */
export function readRtf(source: string): Document {
  if (!/^\s*\{\\rtf/.test(source)) throw new Error(t('messages:import.rtfInvalid'));
  const doc: Document = {
    paragraphs: [], paperWidth: 12240, paperHeight: 15840, marginLeft: 1800, marginRight: 1800,
    marginTop: 1440, marginBottom: 1440, defaultTab: 720,
  };
  let codepage = 1252;
  let decoder = decoderFor(codepage);
  let state: State = {
    skip: false, hidden: false, caps: false, size: 12, uc: 1, para: plainPara(), styles: false, styleEntry: false, styleId: 0,
  };
  const stack: State[] = [];
  const styles = new Map<number, Style>();
  let text = '';
  /** Characters still to drop after a \u, its fallback for older readers. It ends with the group. */
  let fallback = 0;
  /** Bytes of the current code page waiting to be decoded together: a double-byte character spans two. */
  let bytes: number[] = [];
  let pendingBreak = false;
  /** The group just opened, until its first control word says whether it is a destination. */
  let groupStart = false;

  const silent = () => state.skip || state.hidden || state.styles;
  const flush = () => {
    if (!bytes.length) return;
    const chars = decoder.decode(new Uint8Array(bytes));
    bytes = [];
    text += state.caps ? chars.toUpperCase() : chars;
  };
  const emit = (chars: string) => {
    if (silent()) return;
    if (fallback > 0) { fallback -= 1; return; }
    // An ASCII byte can be the second half of a double-byte character.
    if (bytes.length && DOUBLE_BYTE[codepage] && chars.length === 1 && chars.charCodeAt(0) < 0x80) {
      bytes.push(chars.charCodeAt(0));
      return;
    }
    flush();
    text += state.caps ? chars.toUpperCase() : chars;
  };
  const emitByte = (byte: number) => {
    if (silent()) return;
    if (fallback > 0) { fallback -= 1; return; }
    bytes.push(byte);
  };
  const endParagraph = () => {
    flush();
    doc.paragraphs.push({ ...state.para, text, size: state.size, pageBreakBefore: state.para.pageBreakBefore || pendingBreak });
    text = '';
    pendingBreak = false;
  };

  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '{') {
      flush();
      stack.push(state);
      state = { ...state, para: { ...state.para }, styleEntry: state.styles };
      if (state.styleEntry) Object.assign(state, { para: plainPara(), caps: false, size: 12, styleId: 0 });
      groupStart = true;
      fallback = 0;
      i++;
      continue;
    }
    if (ch === '}') {
      flush();
      const closing = state;
      state = stack.pop() ?? state;
      if (closing.styleEntry && !closing.skip) styles.set(closing.styleId, { para: closing.para, caps: closing.caps, size: closing.size });
      groupStart = false;
      fallback = 0;
      i++;
      continue;
    }
    if (ch === '\r' || ch === '\n') { i++; continue; }
    if (ch !== '\\') {
      // A byte above ASCII written as is, not escaped: it is in the document's code page.
      if (ch.charCodeAt(0) >= 0x80 && ch.charCodeAt(0) <= 0xff) emitByte(ch.charCodeAt(0));
      else emit(ch);
      groupStart = false;
      i++;
      continue;
    }
    // A control symbol or a control word.
    const next = source[i + 1] ?? '';
    if (next === '*') {
      // An ignorable destination: unknown to this reader by definition.
      state.skip = true;
      i += 2;
      continue;
    }
    if (next === "'") {
      const byte = parseInt(source.slice(i + 2, i + 4), 16);
      if (!Number.isNaN(byte)) emitByte(byte);
      i += 4;
      groupStart = false;
      continue;
    }
    if (!/[a-z]/i.test(next)) {
      // \\ \{ \} and the special spaces and hyphens.
      if (next === '~') emit(' ');
      else if (next === '_') emit('-');
      else if (next !== '-' && next !== '\r' && next !== '\n') emit(next);
      else if ((next === '\r' || next === '\n') && !silent()) endParagraph();
      i += 2;
      groupStart = false;
      continue;
    }
    const match = /^([a-z]+)(-?\d+)? ?/i.exec(source.slice(i + 1, i + 40));
    if (!match) { i++; continue; }
    i += 1 + match[0].length;
    const word = match[1];
    const arg = match[2] === undefined ? null : Number(match[2]);
    const wasStart = groupStart;
    groupStart = false;
    // Binary data: its bytes are not RTF, in a skipped picture or not.
    if (word === 'bin') { i += Math.max(0, arg ?? 0); continue; }
    if (wasStart && SKIPPED.has(word)) { state.skip = true; continue; }
    if (wasStart && word === 'stylesheet') { state.styles = true; continue; }
    if (word === 'fldrslt') continue;
    if (state.skip) continue;
    if (word !== 'u' && !SYMBOLS[word]) flush();
    switch (word) {
      case 'ansicpg': if (arg) { codepage = arg; decoder = decoderFor(arg); } break;
      case 'paperw': if (arg) doc.paperWidth = arg; break;
      case 'paperh': if (arg) doc.paperHeight = arg; break;
      case 'margl': if (arg !== null) doc.marginLeft = arg; break;
      case 'margr': if (arg !== null) doc.marginRight = arg; break;
      case 'margt': if (arg !== null) doc.marginTop = arg; break;
      case 'margb': if (arg !== null) doc.marginBottom = arg; break;
      case 'deftab': if (arg) doc.defaultTab = arg; break;
      case 'pard': state.para = plainPara(); break;
      case 'plain': state.caps = false; state.hidden = false; state.size = 12; break;
      case 's': {
        if (state.styles) { state.styleId = arg ?? 0; break; }
        // A paragraph style first, then the paragraph's own settings after it.
        const style = styles.get(arg ?? 0);
        if (style) Object.assign(state, { para: { ...style.para }, caps: style.caps, size: style.size });
        break;
      }
      case 'li': state.para.left = arg ?? 0; break;
      case 'ri': state.para.right = arg ?? 0; break;
      case 'fi': state.para.first = arg ?? 0; break;
      case 'ql': state.para.align = 'l'; break;
      case 'qr': state.para.align = 'r'; break;
      case 'qc': state.para.align = 'c'; break;
      case 'qj': state.para.align = 'j'; break;
      case 'sb': state.para.before = arg ?? 0; break;
      case 'sa': state.para.after = arg ?? 0; break;
      case 'pagebb': state.para.pageBreakBefore = true; break;
      case 'fs': state.size = (arg ?? 24) / 2; break;
      case 'caps': state.caps = arg !== 0; break;
      case 'v': state.hidden = arg !== 0; break;
      case 'uc': state.uc = arg ?? 1; break;
      case 'u': {
        if (arg === null) break;
        emit(String.fromCharCode(arg < 0 ? arg + 65536 : arg));
        fallback = silent() ? 0 : state.uc;
        break;
      }
      // A table cell is a paragraph of its own: two columns of dialogue must not run together.
      case 'par': case 'sect': case 'cell': if (!silent()) endParagraph(); break;
      case 'page':
        if (text.trim()) endParagraph();
        pendingBreak = true;
        break;
      default:
        if (word in SYMBOLS) emit(SYMBOLS[word]);
    }
  }
  flush();
  if (text.trim()) endParagraph();
  return doc;
}

/**
 * The document as printed pages of lines, in the shape the PDF reader takes:
 * word-wrapped in Courier at each paragraph's size, with its spacing and its
 * blank paragraphs as blank lines, and a new page at a break or a full page.
 */
export function layOutRtf(doc: Document): PdfPageText[] {
  const width = doc.paperWidth / TWIPS_PER_POINT;
  const height = doc.paperHeight / TWIPS_PER_POINT;
  const top = doc.marginTop / TWIPS_PER_POINT;
  const bottom = height - doc.marginBottom / TWIPS_PER_POINT;
  const pages: PdfPageText[] = [];
  let lines: PdfLine[] = [];
  let y = top;
  const newPage = () => {
    if (lines.length) pages.push({ width, height, lines });
    lines = [];
    y = top;
  };

  for (const para of doc.paragraphs) {
    if (para.pageBreakBefore && lines.length) newPage();
    const size = para.size || 12;
    const charW = size * 0.6;
    // Leading tabs indent the paragraph, as they do in a word processor.
    const tabs = /^\t*/.exec(para.text)?.[0].length ?? 0;
    const body = para.text.slice(tabs).replace(/\t/g, ' ');
    const left = (doc.marginLeft + para.left) / TWIPS_PER_POINT;
    const right = width - (doc.marginRight + para.right) / TWIPS_PER_POINT;
    const firstLeft = left + (para.first + tabs * doc.defaultTab) / TWIPS_PER_POINT;
    y += para.before / TWIPS_PER_POINT;
    if (!body.trim()) {
      y += size; // a blank paragraph is a blank line
      continue;
    }
    let firstLine = true;
    const place = (row: string[]) => {
      const start = firstLine ? firstLeft : left;
      const textLine = row.join(' ');
      const used = textLine.length * charW;
      const x = para.align === 'r' ? right - used : para.align === 'c' ? start + (right - start - used) / 2 : start;
      if (y + size > bottom) newPage();
      y += size;
      lines.push({ y, fontSize: size, segments: [{ x, xEnd: x + used, text: textLine }] });
      firstLine = false;
    };
    for (const hard of body.split('\n')) {
      const words = hard.trim().split(/\s+/).filter(Boolean);
      if (!words.length) { y += size; continue; }
      let row: string[] = [];
      for (const word of words) {
        const start = firstLine ? firstLeft : left;
        if (row.length && start + [...row, word].join(' ').length * charW > right + 0.01) {
          place(row);
          row = [];
        }
        row.push(word);
      }
      place(row);
    }
    y += para.after / TWIPS_PER_POINT;
  }
  newPage();
  return pages;
}

/**
 * The file's bytes as one character each. RTF is ASCII apart from what its
 * code page says and `\bin` data, both of which the reader takes as bytes;
 * reading the file as UTF-8 would merge or replace them.
 */
function bytesAsText(data: ArrayBuffer | Uint8Array): string {
  const view = data instanceof Uint8Array ? data : new Uint8Array(data);
  let out = '';
  for (let at = 0; at < view.length; at += 0x8000) out += String.fromCharCode(...view.subarray(at, at + 0x8000));
  return out;
}

export function parseRtfScreenplay(data: ArrayBuffer | Uint8Array | string): ParsedPdfScreenplay {
  const pages = layOutRtf(readRtf(typeof data === 'string' ? data : bytesAsText(data)));
  if (!pages.length) throw new Error(t('messages:import.rtfNoText'));
  return screenplayFromPdfPages(pages);
}
