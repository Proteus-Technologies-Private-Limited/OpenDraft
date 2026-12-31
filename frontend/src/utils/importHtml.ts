/**
 * Reading the HTML other screenwriting apps store their scripts as — Celtx
 * (.celtx) and StudioBinder (.sbx).
 *
 * A small tag scanner rather than DOMParser: the element lists are flat, the
 * HTML is not always well formed, and nothing from an imported file should
 * reach a DOM. Only text and bold, italic and underline come out.
 */
import type { TextRun } from './importArchive';

const INLINE_MARKS: Record<string, string> = {
  b: 'bold',
  strong: 'bold',
  i: 'italic',
  em: 'italic',
  u: 'underline',
};

/**
 * A paragraph's inline HTML as marked text runs.
 *
 * Whitespace collapses as a browser would collapse it — Celtx puts a newline
 * after every <br> in its source — and only <br> breaks a line. Bold, italic
 * and underline come from their tags or from a span's inline style; any other
 * tag (the cast-member spans Celtx wraps names in, for one) keeps its text and
 * loses the tag.
 */
export function inlineRuns(html: string): TextRun[] {
  const runs: TextRun[] = [];
  // Each open element and the marks it added, so a closing tag undoes its own.
  const stack: Array<{ tag: string; marks: string[] }> = [];
  const active = () => stack.flatMap((s) => s.marks);

  const tokenPattern = /<\/?([a-zA-Z][\w:-]*)([^>]*)>|([^<]+)/g;
  let token: RegExpExecArray | null;
  while ((token = tokenPattern.exec(html))) {
    if (token[3] !== undefined) {
      const text = decodeEntities(token[3].replace(/[ \t\r\n\f]+/g, ' '));
      if (text) runs.push({ text, marks: active() });
      continue;
    }
    const tag = token[1].toLowerCase();
    const closing = token[0].startsWith('</');
    if (tag === 'br') {
      runs.push({ text: '\n', marks: [] });
      continue;
    }
    if (closing) {
      const at = stack.map((s) => s.tag).lastIndexOf(tag);
      if (at >= 0) stack.splice(at);
      continue;
    }
    if (/\/\s*$/.test(token[2])) continue;
    const marks: string[] = [];
    if (INLINE_MARKS[tag]) marks.push(INLINE_MARKS[tag]);
    const style = parseAttributes(token[2]).style ?? '';
    if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(style)) marks.push('bold');
    if (/font-style\s*:\s*italic/i.test(style)) marks.push('italic');
    if (/text-decoration[^;]*underline/i.test(style)) marks.push('underline');
    stack.push({ tag, marks });
  }

  // Trim each line of the paragraph, as the page shows it: collapsed space at
  // either side of a <br>, and the <br> Celtx ends every paragraph with.
  const text = runs.map((r) => r.text).join('');
  const lines = text.split('\n').map((l) => l.trim());
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  while (lines.length > 0 && lines[0] === '') lines.shift();
  return retext(runs, lines.join('\n'));
}

/**
 * Re-apply `target` — the runs' text with whitespace trimmed out — to the runs'
 * marks. `target` is the runs' text with characters only ever removed, so it
 * is walked against the original in step.
 */
function retext(runs: TextRun[], target: string): TextRun[] {
  const out: TextRun[] = [];
  let t = 0;
  for (const run of runs) {
    let kept = '';
    // By index, as `target` is: for…of would give an emoji as one character.
    for (let i = 0; i < run.text.length; i++) {
      if (t < target.length && target[t] === run.text[i]) {
        kept += run.text[i];
        t++;
      }
    }
    if (kept) out.push({ text: kept, marks: run.marks });
  }
  return out;
}

/** Lower-cased attribute names → raw values. */
export function parseAttributes(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const pattern = /([^\s=/>]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(source))) {
    attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return attrs;
}

/** HTML's names for U+00A0 to U+00FF, in order. Case matters: &eacute; is é and &Eacute; is É. */
const LATIN_1_ENTITIES = (
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute ' +
  'micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring ' +
  'AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml ' +
  'times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil ' +
  'egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ' +
  'ugrave uacute ucirc uuml yacute thorn yuml'
).split(' ');

const NAMED_ENTITIES = new Map<string, string>([
  ...LATIN_1_ENTITIES.map((name, i): [string, string] => [name, String.fromCharCode(0xa0 + i)]),
  ['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"],
  ['mdash', '—'], ['ndash', '–'], ['hellip', '…'], ['bull', '•'], ['trade', '™'], ['euro', '€'],
  ['lsquo', '‘'], ['rsquo', '’'], ['ldquo', '“'], ['rdquo', '”'], ['sbquo', '‚'], ['bdquo', '„'], ['lsaquo', '‹'], ['rsaquo', '›'],
  ['OElig', 'Œ'], ['oelig', 'œ'], ['Scaron', 'Š'], ['scaron', 'š'], ['Yuml', 'Ÿ'],
]);

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (whole, ref: string) => {
    if (ref[0] === '#') {
      const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES.get(ref) ?? NAMED_ENTITIES.get(ref.toLowerCase()) ?? whole;
  });
}
