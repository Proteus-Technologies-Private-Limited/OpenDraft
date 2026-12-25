/**
 * The script's breakdown as a Scheduling Export (.sex) file, the one format
 * that carries tagged elements into both Movie Magic Scheduling and Gorilla
 * Scheduling. Both read .fdx as well, but Movie Magic takes only headings and
 * speaking characters from it.
 *
 * The format has no published description. What is written here is what
 * Movie Magic Screenwriter 6 writes, read from the sample files in
 * github.com/thorsted/PRONOM_Research (Submissions/Screenwriter). All numbers
 * are big-endian. After the four bytes `SSI*` the file is a run of records:
 *
 *   u16 0x0023, u32 length of what follows, u16 kind, u16 scene (from 1), data
 *
 *   kind 0, scene 0   the category names, each ended by a zero byte
 *   kind 1            "number TAB page TAB heading", ended by a zero byte
 *   kind 3            u32 length of the scene, in eighths of a page
 *   kind 2            u16 category (from 0), then the element's name to the end
 *
 * Two readings rest on samples whose scenes are under a page and whose scene
 * and page numbers agree: that the second field of a heading is its page, and
 * that kind 3 is one number of eighths and not a page count beside a remainder.
 *
 * Text is Mac Roman, so other letters lose their accents or become "?".
 */
import { collectReportScenes, scheduleScenes, type ReportInput } from './scriptReports';
import { sceneCast, taggedElements } from './breakdownSheets';

/** Screenwriter's categories, in its order, with the built-in tag category that belongs in each. */
const CATEGORIES: ReadonlyArray<readonly [name: string, tagCategoryId?: string]> = [
  ['Cast Members', 'cast'],
  ['Extras', 'extras'],
  ['Stunts', 'stunts'],
  ['Vehicles', 'vehicles'],
  ['Props', 'props'],
  ['Special Effects', 'special-effects'],
  ['Costumes', 'costumes'],
  ['Makeup', 'makeup'],
  ['Livestock', 'animals'],
  ['Animal Handler', 'animal-handler'],
  ['Music', 'music'],
  ['Sound', 'sound'],
  ['Set Dressing', 'set-dressing'],
  ['Greenery', 'greenery'],
  ['Special Equipment', 'special-equipment'],
  ['Security', 'security'],
  ['Additional Labor', 'additional-labor'],
  ['Optical FX', 'optical-fx'],
  ['Mechanical FX', 'mechanical-fx'],
  ['Miscellaneous'],
  ['Notes'],
];

const RECORD = 0x0023;
const KIND = { categories: 0, heading: 1, element: 2, length: 3 } as const;

const MAC_ROMAN_HIGH = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»…\u00a0ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\uf8ffÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';
/** Letters whose stroke is part of them, so taking the accent off finds nothing. */
const PLAIN: Record<string, string> = { ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ħ: 'h', Ħ: 'H', ð: 'd', Ð: 'D', þ: 'th', Þ: 'Th', ẞ: 'SS' };

function macRomanByte(char: string): number | null {
  const code = char.codePointAt(0)!;
  if (code < 0x80) return code;
  const at = MAC_ROMAN_HIGH.indexOf(char);
  return at < 0 ? null : 0x80 + at;
}

/** `text` in Mac Roman, and whether any letter had to change to fit. */
export function toMacRoman(text: string): { bytes: number[]; changed: boolean } {
  let changed = false;
  const bytes: number[] = [];
  // A tab or a zero byte would end the field early.
  // eslint-disable-next-line no-control-regex
  for (const char of text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().normalize('NFC')) {
    const byte = macRomanByte(char);
    if (byte !== null) { bytes.push(byte); continue; }
    changed = true;
    const plain = PLAIN[char] ?? char.normalize('NFD').replace(/\p{M}/gu, '');
    for (const letter of plain) bytes.push(macRomanByte(letter) ?? 0x3f);
  }
  return { bytes, changed };
}

const u16 = (n: number) => [(n >>> 8) & 0xff, n & 0xff];
const u32 = (n: number) => [...u16(n >>> 16), ...u16(n)];

export interface SchedulingExport {
  bytes: Uint8Array;
  scenes: number;
  /** True when some letters are not in the format's alphabet and were simplified. */
  lettersChanged: boolean;
}

/**
 * The breakdown of every scene, in script order.
 *
 * @param pages The page each top-level scene heading starts on, in document
 *   order, empty headings included (editor/pagination sceneStartPages).
 */
export function schedulingExport(input: ReportInput, pages: ReadonlyArray<string | number>): SchedulingExport {
  const out: number[] = [...'SSI*'].map((c) => c.charCodeAt(0));
  let lettersChanged = false;
  const text = (value: string) => {
    const { bytes, changed } = toMacRoman(value);
    if (changed) lettersChanged = true;
    return bytes;
  };
  const record = (kind: number, scene: number, data: number[]) => {
    out.push(...u16(RECORD), ...u32(data.length + 4), ...u16(kind), ...u16(scene));
    for (const byte of data) out.push(byte);
  };

  const names = CATEGORIES.map(([name]) => name);
  const byId = new Map(CATEGORIES.flatMap(([, id], i) => (id ? [[id, i] as const] : [])));
  /** The category's place in the file, adding it when neither the format nor the script has listed it. */
  const place = (id: string, name: string) => {
    const known = byId.get(id);
    if (known !== undefined) return known;
    const label = name.trim() || id;
    const same = names.findIndex((n) => n.toUpperCase() === label.toUpperCase());
    const index = same < 0 ? names.push(label) - 1 : same;
    byId.set(id, index);
    return index;
  };

  const casts = scheduleScenes(input).map((s) => s.cast);
  const scenes = collectReportScenes(input.doc, input.timing).map((scene, i) => {
    const elements = new Map<string, { category: number; name: string }>();
    const add = (category: number, name: string) => {
      const key = `${category}\u0000${name.toUpperCase()}`;
      if (name.trim() && !elements.has(key)) elements.set(key, { category, name });
    };
    for (const name of sceneCast(scene, casts[i] ?? scene.speakers)) add(0, name);
    for (const group of taggedElements(scene, input)) {
      const category = place(group.id, group.category);
      for (const item of group.items) add(category, item);
    }
    return { scene, elements: [...elements.values()] };
  });

  record(KIND.categories, 0, names.flatMap((name) => [...text(name), 0]));

  const headings = new Map<number, number>();
  (input.doc.content ?? []).forEach((node, index) => {
    if (node.type === 'sceneHeading') headings.set(index, headings.size);
  });
  scenes.forEach(({ scene, elements }, i) => {
    const tab = 9;
    const page = pages[headings.get(scene.nodeIndex) ?? -1] ?? '';
    record(KIND.heading, i + 1, [...text(scene.number), tab, ...text(String(page)), tab, ...text(scene.heading), 0]);
    // An omitted scene keeps its number in the schedule but takes no time to shoot.
    const omitted = input.doc.content?.[scene.nodeIndex]?.attrs?.omitted === true;
    record(KIND.length, i + 1, u32(omitted ? 0 : scene.eighths));
    for (const { category, name } of elements) record(KIND.element, i + 1, [...u16(category), ...text(name)]);
  });
  return { bytes: Uint8Array.from(out), scenes: scenes.length, lettersChanged };
}
