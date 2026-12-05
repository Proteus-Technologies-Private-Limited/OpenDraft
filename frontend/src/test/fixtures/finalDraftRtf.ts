/**
 * An RTF laid out the way Final Draft exports one: Courier Final Draft fonts,
 * zero page margins with every indent on the paragraph, Word's list-numbering
 * groups, "at least" line spacing (\sl180\slmult0), action at two right
 * indents, and each element's text as the writer typed it — a cue in mixed
 * case, a heading in lower case — since the capitals come from the element's
 * style, which the export leaves out. The words are made up; the structure is
 * that of a real production draft.
 */

const HEADER = '{\\rtf1\\ansi\\ansicpg1252\\uc1 \\deff0\\deflang1033\\deflangfe1033'
  + '{\\fonttbl{\\f0\\froman\\fcharset0\\fprq2{\\*\\panose 02020603050405020304}Times New Roman;}'
  + '{\\f28\\fnil\\fcharset77\\fprq0{\\*\\panose 00000000000000000000}CourierFinalDraft-Regular;}}\n'
  + '{\\colortbl;\\red0\\green0\\blue0;}'
  + '{\\stylesheet{\\ql \\li0\\ri0\\widctlpar\\aspalpha\\aspnum\\faauto\\adjustright\\rin0\\lin0\\itap0 \\fs24\\lang1033 \\snext0 Normal;}'
  + '{\\*\\cs10 \\additive Default Paragraph Font;}}{\\*\\revtbl {Unknown;}}'
  + '{\\info{\\title Pre-title sequence:}{\\author writer}{\\operator writer}}'
  + '\\paperw12240\\paperh15840\\margl0\\margr0\\margt1440\\margb1440 \\widowctrl\\ftnbj\\aenddoc\\noxlattoyen\\viewkind1\\viewscale100 '
  + '\\fet0\\sectd \\linex0\\endnhere\\sectdefaultcl '
  + '{\\*\\pnseclvl1\\pnucrm\\pnstart1\\pnindent720\\pnhang{\\pntxta .}}'
  + '{\\*\\pnseclvl2\\pnucltr\\pnstart1\\pnindent720\\pnhang{\\pntxta .}}\n';

const PARA = (props: string) => `\\pard\\plain \\ql ${props}\\sl180\\slmult0\\nowidctlpar\\faauto\\itap0 \\fs24\\lang1033 `;

/** One paragraph group as Final Draft writes it: the settings, then the text in the screenplay font. */
const block = (props: string, ...texts: string[]) =>
  `${PARA(props)}{\\f28 ${texts.map((text) => `${text}\n\\par `).join('')}}`;

export const fd = {
  action: (text: string, right = 1100) => block(`\\li2160\\ri${right}\\sb240\\rin${right}\\lin2160`, text),
  heading: (text: string) => `${PARA('\\li2160\\ri1100\\sb240\\rin1100\\lin2160')}{\\f28\\ul ${text}\n\\par }`,
  cue: (name: string) => block('\\li5040\\ri1460\\sb240\\rin1460\\lin5040', name),
  paren: (text: string) => block('\\fi-140\\li4320\\ri3980\\rin3980\\lin4320', text),
  dialogue: (text: string) => block('\\li3600\\ri3260\\rin3260\\lin3600', text),
  transition: (text: string) => `\\pard \\qr \\li7920\\ri1440\\sb240\\sl180\\slmult0\\nowidctlpar\\faauto\\rin1440\\lin7920\\itap0 {\\f28 ${text}\n\\par }`,
  card: (...lines: string[]) =>
    `\\pard \\qc \\li2160\\ri1100\\sb240\\sl240\\slmult0\\nowidctlpar\\faauto\\rin1100\\lin2160\\itap0 {\\f28\\fs36\\ul ${lines.join('\n\\par ')}}{\\f28\\fs28 \n\\par }`,
  /** Action and, in the same group, a cue the writer typed with the action's settings. */
  actionThenCue: (text: string, name: string) => block('\\li2160\\ri1100\\sb240\\rin1100\\lin2160', text, name),
};

/** A whole draft: the parts given, wrapped in a Final Draft header. */
export const finalDraftRtf = (...parts: string[]) => `${HEADER}${parts.join('')}}`;

/** Action long enough to wrap over several lines at either right indent. */
export const longAction = (n: number) =>
  `Scene ${n}. The corridor runs on past rows of sealed doors, each one a door to a room no one is in, `
  + `and so it is: a lamp, a cot, a cup on a tin box, a map of a town by a sea, a coat on a peg, `
  + `and on it a tag in a hand we do not know at all.`;
