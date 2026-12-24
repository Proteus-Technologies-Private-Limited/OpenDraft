/**
 * File → Export → Dialogue List and Dubbing Pack…
 *
 * What a dubbing studio or a streamer asks for with a finished script, as one
 * Excel workbook with a sheet for each part the writer ticks:
 *  - the dialogue list: every line with its timecodes, speaker and notes, and
 *    the text on screen (utils/dialogueList);
 *  - the names glossary, "key names and phrases" to a translator: characters,
 *    places and the other names said aloud, how to say them, and a blank
 *    column for the agreed translation;
 *  - the as-recorded script: the same lines with blank columns for the
 *    translation and for the words the actor recorded.
 *
 * The dialogue list can also be saved as a W3C DAPT document (Dubbing and
 * Audio description Profiles of TTML2), the open format for dubbing scripts:
 * an original-language transcript, one event per line.
 *
 * Pure apart from the two save functions: script data in, tables out.
 */
import { t } from '../i18n';
import type { LocationEntry } from '../services/api';
import { sheetsToXlsx, xmlEscape, type XlsxSheet } from './avSpreadsheet';
import { DAPT_PROFILE } from './audioDescription';
import { dialogueEvents, eventNotes, type DialogueEvent } from './dialogueList';
import { baseLanguage, languageName } from './languageNames';
import { normalizeLocationName } from './locationData';
import { jsonBlockText } from './nodeText';
import { collectReportScenes, cueName, knownCharacters, plainText, silentAppearances, type ReportInput } from './scriptReports';
import { formatTimecodeAt, type FrameRate } from './timecode';

export interface DubbingOptions {
  title: string;
  /** The script's own language, when it is known. */
  language: string | null;
  /** The language it is dubbed into; null leaves the columns unnamed. */
  target: string | null;
  rate: FrameRate;
  /** The frame the programme starts on. */
  startFrame: number;
  dialogueList: boolean;
  glossary: boolean;
  asRecorded: boolean;
}

export interface DubbingScript extends ReportInput {
  locations: readonly LocationEntry[];
}

// ── The names glossary ──────────────────────────────────────────────────────

export interface GlossaryEntry {
  name: string;
  kind: 'person' | 'place' | 'other';
  gender: string;
  say: string;
  /** The scene it first turns up in. */
  first: string;
  notes: string;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A name as the script writes it in a sentence: cues and headings are in
 * capitals, so MCKENNA is "McKenna" when the action says so. Left as it is
 * when the script never writes it another way.
 */
export function writtenForm(name: string, text: string): string {
  const found = text.matchAll(new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRegExp(name)})(?![\\p{L}\\p{N}])`, 'giu'));
  // "McKENNA" is a half-way form a cue leaves; the one with the fewest capitals is the sentence's.
  const capitals = (form: string) => form.match(/\p{Lu}/gu)?.length ?? 0;
  let best = name;
  for (const [, , form] of found) {
    if (/^[^\p{L}]*\p{Lu}/u.test(form) && capitals(form) < capitals(best)) best = form;
  }
  return best;
}

/** Capitalised in English whatever they mean, and no name to agree on. */
const CALENDAR = new Set(('monday tuesday wednesday thursday friday saturday sunday january february march april may june july '
  + 'august september october november december').split(' '));
/** Full stops that end no sentence: "Mr. Chen". */
const ABBREVIATION = /\b(Mr|Mrs|Ms|Mx|Dr|St|Jr|Sr|Prof|Rev|Capt|Lt|Sgt|Col|Gen|Det|Insp)\./g;
const JOINING = new Set(['of', 'the', '&', 'de', 'la', 'du', 'van', 'von']);

/**
 * Names said in dialogue that are neither a character nor a place: companies,
 * products, invented words. A name is a run of capitalised words inside a
 * sentence, said at least twice in all. A single word the script also writes in lower
 * case ("Mom", or a word shouted in capitals) is not one. German capitalises
 * every noun, so a German script gets none.
 */
export function otherNames(lines: readonly string[], known: ReadonlySet<string>, language: string | null): string[] {
  if (baseLanguage(language) === 'de') return [];
  const lower = new Set<string>();
  const runs: { words: string[]; opens: boolean }[] = [];
  for (const line of lines) {
    for (const sentence of line.replace(ABBREVIATION, '$1').split(/[.!?…:;"“”«»()[\]\n]+|\s[–—-]+\s|[–—]|--+/)) {
      let run: string[] = [];
      let opens = false;
      const close = () => {
        while (run.length && JOINING.has(run[run.length - 1])) run.pop();
        if (run.length) runs.push({ words: run, opens });
        run = [];
      };
      sentence.split(/\s+/).filter(Boolean).forEach((raw, i) => {
        const word = raw.replace(/^[^\p{L}\p{N}&]+|[^\p{L}\p{N}&]+$/gu, '').replace(/['’]s$/i, '');
        if (/^\p{Ll}/u.test(word)) lower.add(word.toLowerCase());
        const capital = /^\p{Lu}/u.test(word) && !/^I(?:['’]\p{L}+)?$/u.test(word);
        if (capital && !run.length) opens = i === 0;
        if (capital || (run.length && JOINING.has(word))) run.push(word);
        else close();
        // A comma ends a name: "Acme, Globex" is two.
        if (/[,]$/.test(raw)) close();
      });
      close();
    }
  }

  // The first word of a sentence has a capital whatever it is. It belongs to the
  // name only when the same run is said again: "Northern Star", not "Then Globex".
  const said = new Map<string, number>();
  for (const { words } of runs) said.set(words.join(' '), (said.get(words.join(' ')) ?? 0) + 1);
  const counts = new Map<string, number>();
  const inside = new Set<string>();
  for (const { words, opens } of runs) {
    const whole = words.length === 1 || (said.get(words.join(' '))! > 1 && !lower.has(words[0].toLowerCase()));
    const kept = opens && !whole ? words.slice(1) : words;
    const name = kept.slice(kept.findIndex((w) => !JOINING.has(w))).join(' ');
    counts.set(name, (counts.get(name) ?? 0) + 1);
    if (!opens || words.length > 1) inside.add(name);
  }
  return [...counts]
    .filter(([name, count]) => {
      const words = name.toLowerCase().split(' ');
      if (count < 2 || !inside.has(name) || known.has(name.toUpperCase())) return false;
      if (words.every((w) => known.has(w.toUpperCase()) || CALENDAR.has(w))) return false;
      return words.length > 1 || (words[0].length > 1 && !lower.has(words[0]));
    })
    .map(([name]) => name)
    .sort((a, b) => a.localeCompare(b));
}

export function glossaryEntries(script: DubbingScript, events: readonly DialogueEvent[], language: string | null): GlossaryEntry[] {
  const scenes = collectReportScenes(script.doc, script.timing);
  const text = (script.doc.content ?? []).map((n) => jsonBlockText(n)).join('\n');
  const profiles = new Map(script.characterProfiles.map((p) => [cueName(p.name), p]));

  const people = new Set([...events.map((e) => e.speaker), ...knownCharacters(script, scenes)].filter(Boolean));
  const silent = silentAppearances(scenes, people, script.tags);
  const firstScene = (name: string) => {
    const seen = [...scenes.filter((s) => s.speakers.includes(name)), ...(silent.get(name) ?? [])];
    return seen.length ? seen.reduce((a, b) => (b.index < a.index ? b : a)).number : events.find((e) => e.speaker === name)?.scene ?? '';
  };
  const characters = [...people].map((name): GlossaryEntry => {
    const p = profiles.get(name);
    return {
      name: writtenForm(name, text), kind: 'person', gender: p?.gender ?? '', say: p?.pronunciation ?? '', first: firstScene(name),
      notes: [p?.role, p?.age, plainText(p?.description ?? '')].filter(Boolean).join('; '),
    };
  });

  const places = new Map<string, GlossaryEntry>();
  const placeWords = new Set<string>();
  for (const scene of scenes) {
    const place = normalizeLocationName(scene.location);
    if (!place) continue;
    const record = script.locations.find((l) => [l.name, ...(l.aliases ?? [])].some((n) => normalizeLocationName(n) === place));
    const key = record ? normalizeLocationName(record.name) : place;
    for (const n of [key, place, ...(record?.aliases ?? [])]) placeWords.add(normalizeLocationName(n));
    if (places.has(key)) continue;
    places.set(key, {
      name: writtenForm(key, text), kind: 'place', gender: '', say: record?.pronunciation ?? '', first: scene.number,
      notes: [record?.fullName, plainText(record?.description ?? '')].filter((n) => n && normalizeLocationName(n) !== key).join('; '),
    });
  }

  const known = new Set([...people, ...placeWords]);
  for (const name of people) for (const word of name.split(/\s+/)) known.add(word);
  const spoken = events.filter((e) => !e.onScreenText);
  const others = otherNames(spoken.map((e) => e.text), known, language).map((name): GlossaryEntry => ({
    name, kind: 'other', gender: '', say: '', notes: '', first: spoken.find((e) => e.text.includes(name))?.scene ?? '',
  }));

  return [...characters, ...places.values(), ...others];
}

// ── The sheets ──────────────────────────────────────────────────────────────

const kindLabel = (kind: GlossaryEntry['kind']) => (
  kind === 'person' ? t('messages:reports.characters.columns.character')
    : kind === 'place' ? t('messages:reports.locations.columns.location')
      : t('dialogs:dubbing.otherName'));

const speakerOf = (e: DialogueEvent) => (e.onScreenText ? t('dialogs:dubbing.onScreenText') : e.speaker);

/** The workbook's sheets: what it is and how it is timed, then each part that was ticked. */
export function dubbingSheets(script: DubbingScript, options: DubbingOptions): XlsxSheet[] {
  const events = dialogueEvents(script.doc, script.timing);
  const at = (seconds: number | null) => (seconds === null ? '' : formatTimecodeAt(seconds, options.rate, options.startFrame));
  const inTarget = (label: string) => (options.target ? `${label} (${languageName(options.target)})` : label);
  const notes = t('messages:reports.breakdown.columns.notes');
  const character = t('messages:reports.characters.columns.character');
  const timing = [t('dialogs:dubbing.in'), t('dialogs:dubbing.out')];

  const sheets: XlsxSheet[] = [{
    name: t('dialogs:dubbing.about'),
    grid: [
      [t('dialogs:dubbing.script'), options.title],
      ...(options.language ? [[t('dialogs:dubbing.originalLanguage'), languageName(options.language)]] : []),
      ...(options.target ? [[t('dialogs:dubbing.target'), languageName(options.target)]] : []),
      [t('dialogs:dubbing.frameRate'), rateLabel(options.rate)],
      [t('dialogs:dubbing.start'), at(0)],
      [t('dialogs:dubbing.times'), t('dialogs:dubbing.estimate')],
    ],
  }];
  if (options.dialogueList) {
    sheets.push({
      name: t('dialogs:dubbing.list'),
      grid: [
        ['#', ...timing, t('messages:reports.scenes.columns.scene'), character, t('dialogs:dubbing.seen'), t('dialogs:dubbing.original'), notes],
        ...events.map((e, i) => [
          String(i + 1), at(e.start), at(e.end), e.scene, speakerOf(e),
          e.onScreenText ? '' : e.offScreen ? t('dialogs:dubbing.off') : t('dialogs:dubbing.on'),
          e.text, eventNotes(e, options.language),
        ]),
      ],
    });
  }
  if (options.glossary) {
    sheets.push({
      name: t('dialogs:dubbing.glossary'),
      grid: [
        [t('dialogs:dubbing.name'), t('dialogs:dubbing.kind'), inTarget(t('dialogs:dubbing.translation')), t('dialogs:dubbing.say'),
          t('messages:reports.characters.columns.gender'), t('dialogs:dubbing.first'), notes],
        ...glossaryEntries(script, events, options.language).map((g) => [g.name, kindLabel(g.kind), '', g.say, g.gender, g.first, g.notes]),
      ],
    });
  }
  if (options.asRecorded) {
    sheets.push({
      name: t('dialogs:dubbing.asRecorded'),
      grid: [
        ['#', ...timing, character, t('dialogs:dubbing.original'), inTarget(t('dialogs:dubbing.translation')), inTarget(t('dialogs:dubbing.recorded')), notes],
        ...events.map((e, i) => [String(i + 1), at(e.start), at(e.end), speakerOf(e), e.text, '', '', eventNotes(e, options.language)]),
      ],
    });
  }
  return sheets;
}

export const rateLabel = (rate: FrameRate): string =>
  (rate.drop ? t('dialogs:dubbing.dropFrame', { rate: rate.id.replace('-drop', '') }) : rate.id);

// ── DAPT ────────────────────────────────────────────────────────────────────

const seconds = (s: number) => `${(Math.round(Math.max(0, s) * 1000) / 1000).toFixed(3)}s`;

/** The dialogue list as a DAPT original-language transcript. Its clock starts with the programme, at zero. */
export function dialogueListToDapt(events: readonly DialogueEvent[], opts: { title: string; language: string | null }): string {
  // BCP 47 "undetermined" when the script's language is not clear.
  const lang = xmlEscape(opts.language || 'und');
  const speakers = [...new Set(events.map((e) => e.speaker).filter(Boolean))];
  const agent = new Map(speakers.map((name, i) => [name, `character${i + 1}`]));
  const body = events.map((e, i) => {
    const attrs = [
      `xml:id="line${i + 1}"`,
      ...(e.start !== null && e.end !== null ? [`begin="${seconds(e.start)}"`, `end="${seconds(e.end)}"`] : []),
      `daptm:represents="${e.onScreenText ? 'visual.text' : 'audio.dialogue'}"`,
      ...(e.speaker ? [`ttm:agent="${agent.get(e.speaker)}"`] : []),
      ...(e.offScreen ? ['daptm:onScreen="OFF"'] : []),
    ];
    // Text is original when its source language is its own language.
    const own = e.language ? ` xml:lang="${xmlEscape(e.language)}" daptm:langSrc="${xmlEscape(e.language)}"` : '';
    return [
      `    <div ${attrs.join(' ')}>`,
      ...e.notes.map((note) => `      <ttm:desc daptm:descType="x-note">${xmlEscape(note)}</ttm:desc>`),
      `      <p${own}>${xmlEscape(e.text)}</p>`,
      '    </div>',
    ].join('\n');
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<tt xmlns="http://www.w3.org/ns/ttml"',
    '    xmlns:ttp="http://www.w3.org/ns/ttml#parameter"',
    '    xmlns:ttm="http://www.w3.org/ns/ttml#metadata"',
    '    xmlns:daptm="http://www.w3.org/ns/ttml/profile/dapt#metadata"',
    `    ttp:contentProfiles="${DAPT_PROFILE}"`,
    `    xml:lang="${lang}"`,
    `    daptm:langSrc="${lang}"`,
    `    daptm:scriptRepresents="${events.some((e) => e.onScreenText) ? 'audio.dialogue visual.text' : 'audio.dialogue'}"`,
    '    daptm:scriptType="originalTranscript">',
    '  <head>',
    '    <metadata>',
    `      <ttm:title>${xmlEscape(opts.title)}</ttm:title>`,
    ...speakers.map((name) => `      <ttm:agent type="character" xml:id="${agent.get(name)}"><ttm:name type="alias">${xmlEscape(name)}</ttm:name></ttm:agent>`),
    '    </metadata>',
    '  </head>',
    '  <body>',
    ...body,
    '  </body>',
    '</tt>',
    '',
  ].join('\n');
}

// ── Saving ──────────────────────────────────────────────────────────────────

/** Ask where to save the workbook and write it. The file's name, or null when the writer cancelled. */
export async function saveDubbingWorkbook(script: DubbingScript, options: DubbingOptions): Promise<string | null> {
  const blob = await sheetsToXlsx(dubbingSheets(script, options));
  const { sanitizeExportFilename } = await import('./exportFilename');
  const { saveFile } = await import('./fileOps');
  const name = `${sanitizeExportFilename(options.title)} - ${t('dialogs:dubbing.fileSuffix')}.xlsx`;
  return await saveFile(new Uint8Array(await blob.arrayBuffer()), name, [{ name: 'Excel', extensions: ['xlsx'] }]) ? name : null;
}

/** Ask where to save the dialogue list as DAPT and write it. The file's name, or null when the writer cancelled. */
export async function saveDialogueListDapt(script: DubbingScript, options: DubbingOptions): Promise<string | null> {
  const { sanitizeExportFilename } = await import('./exportFilename');
  const { saveFile } = await import('./fileOps');
  const name = `${sanitizeExportFilename(options.title)} - ${t('dialogs:dubbing.list')}.ttml`;
  const text = dialogueListToDapt(dialogueEvents(script.doc, script.timing), options);
  return await saveFile(text, name, [{ name: 'TTML', extensions: ['ttml', 'xml'] }]) ? name : null; // i18n-ignore: format name
}
