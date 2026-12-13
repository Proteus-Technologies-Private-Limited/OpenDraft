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
/** Code pages TextDecoder knows by another name than windows-N: UTF-8, and the Mac's (\mac, \ansicpg10000). */
const NAMED: Record<number, string> = { 65001: 'utf-8', 10000: 'macintosh', ...DOUBLE_BYTE };
/** Windows-1252's 0x80–0x9F, which some TextDecoders read as Latin-1's control characters. */
const CP1252_HIGH = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ';

/** The first byte of a two-byte character in a double-byte code page. */
function isLeadByte(codepage: number, byte: number): boolean {
  if (!DOUBLE_BYTE[codepage]) return false;
  return codepage === 932 ? (byte >= 0x81 && byte <= 0x9f) || (byte >= 0xe0 && byte <= 0xfc) : byte >= 0x81 && byte <= 0xfe;
}

/**
 * Whether the bytes written as is (not as \'xx escapes) in a file that is one
 * byte per character read as UTF-8, as many writers that name no code page
 * produce. Decided once for the whole file: any run of an accented capital and
 * a curly quote is valid UTF-8 on its own ("JOSÉ’S"), a whole file rarely is.
 */
function rawBytesAreUtf8(source: string): boolean {
  // Above 0xFF: not one byte per character.
  if (!/[\x80-\xff]/.test(source) || /[\u0100-\uffff]/.test(source)) return false;
  const bytes = new Uint8Array(source.length);
  for (let at = 0; at < source.length; at++) bytes[at] = source.charCodeAt(at);
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Bytes in the document's code page; Windows-1252, RTF's default, when it is unknown. */
function decodeBytes(bytes: Uint8Array, codepage: number): string {
  if (codepage !== 1252) {
    try {
      return new TextDecoder(NAMED[codepage] ?? `windows-${codepage}`).decode(bytes);
    } catch {
      // An unknown code page: read as Windows-1252.
    }
  }
  return Array.from(bytes, (byte) => (byte >= 0x80 && byte <= 0x9f ? CP1252_HIGH[byte - 0x80] : String.fromCharCode(byte))).join('');
}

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
  /** A character cue (markCues): kept on the same page as the start of its speech. */
  cue?: boolean;
}

export interface Document {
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
/** What a style's own control words set, so a value equal to the default still wins over its parent's. */
type StyleKey = keyof ParaProps | 'caps' | 'size';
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
  /** The style this one is based on (\sbasedon), whose settings it starts from. */
  basedOn: number | null;
  /** In a stylesheet entry: what its own control words set. */
  styleSet: readonly StyleKey[];
}

const plainPara = (): ParaProps => ({ left: 0, right: 0, first: 0, align: 'l', before: 0, after: 0, pageBreakBefore: false });

/** The settings a style's own control words set (`set`), over those of the style it is based on. */
function inherit(own: Style, set: readonly StyleKey[], parent: Style | undefined): Style {
  if (!parent) return own;
  const para = { ...parent.para };
  for (const key of set) {
    if (key !== 'caps' && key !== 'size') Object.assign(para, { [key]: own.para[key] });
  }
  return {
    para,
    caps: set.includes('caps') ? own.caps : parent.caps,
    size: set.includes('size') ? own.size : parent.size,
  };
}

/** The paragraphs of an RTF document, with what decides their layout. */
export function readRtf(source: string): Document {
  if (!/^\s*\{\\rtf/.test(source)) throw new Error(t('messages:import.rtfInvalid'));
  const doc: Document = {
    paragraphs: [], paperWidth: 12240, paperHeight: 15840, marginLeft: 1800, marginRight: 1800,
    marginTop: 1440, marginBottom: 1440, defaultTab: 720,
  };
  let codepage = 1252;
  /** The document names its code page (\ansicpgN, \mac); otherwise bytes written as is may be UTF-8. */
  let named = false;
  const rawUtf8 = rawBytesAreUtf8(source);
  let state: State = {
    skip: false, hidden: false, caps: false, size: 12, uc: 1, para: plainPara(), styles: false, styleEntry: false, styleId: 0,
    basedOn: null, styleSet: [],
  };
  const stack: State[] = [];
  const styles = new Map<number, Style>();
  let text = '';
  /** Characters still to drop after a \u, its fallback for older readers. It ends with the group. */
  let fallback = 0;
  /** The fallback ended on the first byte of a double-byte character: its second byte goes too. */
  let fallbackHalf = false;
  let skipTrail = false;
  /** Bytes of the current code page waiting to be decoded together: a double-byte character spans two. */
  let bytes: number[] = [];
  /** Whether `bytes` were written as is rather than as \'xx escapes; the two are decoded apart. */
  let bytesRaw = false;
  let pendingBreak = false;
  /** The group just opened, until its first control word says whether it is a destination. */
  let groupStart = false;

  const silent = () => state.skip || state.hidden || state.styles;
  const flush = () => {
    if (!bytes.length) return;
    // Escapes are always in the code page; bytes written as is are UTF-8 when
    // the document names no code page and the whole file reads as UTF-8.
    const chars = decodeBytes(new Uint8Array(bytes), bytesRaw && rawUtf8 && !named ? 65001 : codepage);
    bytes = [];
    text += state.caps ? chars.toUpperCase() : chars;
  };
  const emit = (chars: string) => {
    if (silent()) return;
    if (skipTrail && chars.length === 1 && chars.charCodeAt(0) < 0x80) { skipTrail = false; return; }
    skipTrail = false;
    if (fallback > 0) { fallback -= 1; return; }
    // An ASCII byte can be the second half of a double-byte character.
    if (bytes.length && DOUBLE_BYTE[codepage] && chars.length === 1 && chars.charCodeAt(0) < 0x80) {
      bytes.push(chars.charCodeAt(0));
      return;
    }
    flush();
    text += state.caps ? chars.toUpperCase() : chars;
  };
  const emitByte = (byte: number, raw: boolean) => {
    if (silent()) return;
    if (skipTrail) { skipTrail = false; return; }
    if (fallback > 0) {
      // \ucN counts bytes, but some writers count a double-byte fallback as one.
      fallbackHalf = fallbackHalf ? false : isLeadByte(codepage, byte);
      fallback -= 1;
      if (fallback === 0 && fallbackHalf) { skipTrail = true; fallbackHalf = false; }
      return;
    }
    if (bytes.length && bytesRaw !== raw) flush();
    bytesRaw = raw;
    bytes.push(byte);
  };
  /** In a stylesheet entry, note that its own control words set `key`. */
  const styleSets = (key: StyleKey) => {
    if (state.styleEntry) state.styleSet = [...state.styleSet, key];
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
      if (state.styleEntry) Object.assign(state, { para: plainPara(), caps: false, size: 12, styleId: 0, basedOn: null, styleSet: [] });
      skipTrail = false;
      groupStart = true;
      fallback = 0;
      i++;
      continue;
    }
    if (ch === '}') {
      flush();
      const closing = state;
      state = stack.pop() ?? state;
      if (closing.styleEntry && !closing.skip) {
        const own = { para: closing.para, caps: closing.caps, size: closing.size };
        styles.set(closing.styleId, closing.basedOn === null || closing.basedOn === closing.styleId
          ? own : inherit(own, closing.styleSet, styles.get(closing.basedOn)));
      }
      skipTrail = false;
      groupStart = false;
      fallback = 0;
      i++;
      continue;
    }
    if (ch === '\r' || ch === '\n') { i++; continue; }
    if (ch !== '\\') {
      // A byte above ASCII written as is, not escaped: it is in the document's code page.
      if (ch.charCodeAt(0) >= 0x80 && ch.charCodeAt(0) <= 0xff) emitByte(ch.charCodeAt(0), true);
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
      if (!Number.isNaN(byte)) emitByte(byte, false);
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
      case 'ansicpg': if (arg) { codepage = arg; named = true; } break;
      case 'mac': codepage = 10000; named = true; break;
      case 'sbasedon': if (state.styles) state.basedOn = arg; break;
      case 'paperw': if (arg) doc.paperWidth = arg; break;
      case 'paperh': if (arg) doc.paperHeight = arg; break;
      case 'margl': if (arg !== null) doc.marginLeft = arg; break;
      case 'margr': if (arg !== null) doc.marginRight = arg; break;
      case 'margt': if (arg !== null) doc.marginTop = arg; break;
      case 'margb': if (arg !== null) doc.marginBottom = arg; break;
      case 'deftab': if (arg) doc.defaultTab = arg; break;
      case 'pard': state.para = plainPara(); break;
      case 'plain': state.caps = false; state.hidden = false; state.size = 12; styleSets('caps'); styleSets('size'); break;
      case 's': {
        if (state.styles) { state.styleId = arg ?? 0; break; }
        // A paragraph style first, then the paragraph's own settings after it.
        const style = styles.get(arg ?? 0);
        if (style) Object.assign(state, { para: { ...style.para }, caps: style.caps, size: style.size });
        break;
      }
      case 'li': state.para.left = arg ?? 0; styleSets('left'); break;
      case 'ri': state.para.right = arg ?? 0; styleSets('right'); break;
      case 'fi': state.para.first = arg ?? 0; styleSets('first'); break;
      case 'ql': state.para.align = 'l'; styleSets('align'); break;
      case 'qr': state.para.align = 'r'; styleSets('align'); break;
      case 'qc': state.para.align = 'c'; styleSets('align'); break;
      case 'qj': state.para.align = 'j'; styleSets('align'); break;
      case 'sb': state.para.before = arg ?? 0; styleSets('before'); break;
      case 'sa': state.para.after = arg ?? 0; styleSets('after'); break;
      case 'pagebb': state.para.pageBreakBefore = true; styleSets('pageBreakBefore'); break;
      case 'fs': state.size = (arg ?? 24) / 2; styleSets('size'); break;
      case 'caps': state.caps = arg !== 0; styleSets('caps'); break;
      case 'v': state.hidden = arg !== 0; break;
      case 'uc': state.uc = arg ?? 1; break;
      case 'u': {
        if (arg === null) break;
        emit(String.fromCharCode(arg < 0 ? arg + 65536 : arg));
        fallback = silent() ? 0 : state.uc;
        fallbackHalf = false;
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

  doc.paragraphs.forEach((para, index) => {
    if (para.pageBreakBefore && lines.length) newPage();
    const size = para.size || 12;
    // A cue with no room for the first line of its speech goes over with it.
    const speech = para.cue ? doc.paragraphs[index + 1] : undefined;
    if (speech && lines.length && y + (para.before + speech.before) / TWIPS_PER_POINT + size + (speech.size || 12) > bottom) {
      newPage();
    }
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
      return;
    }
    let firstLine = true;
    const place = (row: string[]) => {
      const start = firstLine ? firstLeft : left;
      const textLine = row.join(' ');
      const used = textLine.length * charW;
      const x = para.align === 'r' ? right - used : para.align === 'c' ? start + (right - start - used) / 2 : start;
      if (y + size > bottom) newPage();
      y += size;
      lines.push({ y, fontSize: size, segments: [{ x, xEnd: x + used, text: textLine }], paragraphStart: firstLine,
        ...(para.align === 'c' ? { centred: true } : {}) });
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
  });
  newPage();
  return pages;
}

/**
 * The file's bytes as one character each. RTF is ASCII apart from what its
 * code page says and `\bin` data, both of which the reader takes as bytes;
 * reading the file as UTF-8 would merge or replace them.
 */
export function bytesAsText(data: ArrayBuffer | Uint8Array): string {
  const view = data instanceof Uint8Array ? data : new Uint8Array(data);
  let out = '';
  for (let at = 0; at < view.length; at += 0x8000) out += String.fromCharCode(...view.subarray(at, at + 0x8000));
  return out;
}

/**
 * Character cues, found by where they sit, put in capitals and kept with
 * their speech. Screenwriting apps keep a cue the way the writer typed it
 * ("Technician") and show it in capitals through the element's style, which an
 * RTF does not carry; a PDF prints the capitals, and that is what the layout
 * reading looks for. A cue is a short line set further in than the action,
 * with the speech straight after it, less indented and with no space before
 * it. A cue typed with the action's settings, at the action's indent, is told
 * by its capitals and the speech under it, and moved to the cue column.
 */
export function markCues(doc: Document): void {
  // The action's column: the leftmost one, where headings and action sit.
  const lefts = doc.paragraphs.filter((para) => para.align === 'l' && para.text.trim()).map((para) => para.left);
  if (!lefts.length) return;
  const action = Math.min(...lefts);
  const speechAfter = (i: number, below: number) => {
    const next = doc.paragraphs[i + 1];
    return !!next && next.before === 0 && next.left > action && next.left < below && !!next.text.trim();
  };
  const short = (para: Paragraph) => {
    const text = para.text.trim();
    return !!text && !text.startsWith('(') && text.length <= 50 && !text.includes('\n') && para.align === 'l';
  };
  const columns = new Map<number, number>();
  doc.paragraphs.forEach((para, i) => {
    if (!short(para) || para.left <= action || !speechAfter(i, para.left)) return;
    para.text = para.text.toUpperCase();
    para.cue = true;
    columns.set(para.left, (columns.get(para.left) ?? 0) + 1);
  });
  const cueLeft = [...columns].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (cueLeft === undefined) return;
  doc.paragraphs.forEach((para, i) => {
    const text = para.text.trim();
    if (para.cue || para.left !== action || !short(para) || text.length > 30 || text !== text.toUpperCase()
      || /[.!?:]$/.test(text) || !speechAfter(i, cueLeft)) return;
    para.left = cueLeft;
    para.first = 0;
    para.cue = true;
  });
}

/** Elements a screenplay shows in capitals, as their style does in the app that wrote the file. */
const CAPITALISED = new Set(['sceneHeading', 'character', 'transition', 'shot']);

export function parseRtfScreenplay(data: ArrayBuffer | Uint8Array | string): ParsedPdfScreenplay {
  return screenplayFromRtfDocuments([readRtf(typeof data === 'string' ? data : bytesAsText(data))]);
}

/**
 * Several RTF documents read as one script, one after another, on the first
 * one's page: a Scrivener project keeps each scene in a file of its own.
 */
export function screenplayFromRtfDocuments(docs: Document[]): ParsedPdfScreenplay {
  if (!docs.length) throw new Error(t('messages:import.rtfNoText'));
  docs.forEach(markCues);
  const doc: Document = { ...docs[0], paragraphs: docs.flatMap((d) => d.paragraphs) };
  const pages = layOutRtf(doc);
  if (!pages.length) throw new Error(t('messages:import.rtfNoText'));
  const parsed = screenplayFromPdfPages(pages);
  for (const node of parsed.doc.content ?? []) {
    if (!CAPITALISED.has(node.type ?? '')) continue;
    for (const child of node.content ?? []) if (child.type === 'text' && child.text) child.text = child.text.toUpperCase();
  }
  return parsed;
}
