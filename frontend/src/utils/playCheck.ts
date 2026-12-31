/**
 * Tools → Analytics → Check Before Upload, for a stage script: the open play
 * against what one theatre's or contest's call for plays asks for.
 *
 * Calls differ too much for a list of rules like the screenplay sites' in
 * utils/uploadCheck: one wants a single page, the next an evening for eight
 * actors. So the writer types in the call's limits, and an empty one is not
 * checked. The limits are kept on this device for the next play.
 */
import type { JSONContent } from '@tiptap/react';
import type { Node as PmNode } from '@tiptap/pm/model';
import { computeBreaks } from '../editor/pagination';
import { resolveHeaderFooter } from '../stores/editorStore';
import { STAGE_FRONT_MATTER } from '../stores/templates/stagePlayTemplate';
import { startPages } from './lockedPages';
import { jsonBlockText } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { titlePageAuthor } from './pdfDocumentInfo';
import { speakingCharacters } from './playSubmission';
import { computeSceneTiming } from './scriptTiming';
import type { UploadFinding, UploadScript } from './uploadCheck';
import { bandWithoutWriter, isContactLine, nameFinder, namesInStory, writerNames, type Writer } from './writerNames';

export const PLAY_MEASURES = ['minutes', 'pages', 'actors', 'synopsis'] as const;
export type PlayMeasure = (typeof PLAY_MEASURES)[number];

export interface PlayRange {
  min: number | null;
  max: number | null;
}

/** Where the call lets the writer's name appear; `any` when it does not say. */
export const NAME_RULES = ['any', 'titlePage', 'nowhere'] as const;
export type NameRule = (typeof NAME_RULES)[number];

/** What a call asks for. */
export interface PlayCall extends Record<PlayMeasure, PlayRange> {
  characterPage: boolean;
  name: NameRule;
}

const STORAGE_KEY = 'opendraft:playCall';
const NO_RANGE: PlayRange = { min: null, max: null };
export const EMPTY_CALL: PlayCall = {
  minutes: NO_RANGE, pages: NO_RANGE, actors: NO_RANGE, synopsis: NO_RANGE, characterPage: false, name: 'any',
};

/** A limit as typed: a whole number from 1, or none. */
export function readLimit(value: unknown): number | null {
  const number = Math.floor(Number(value));
  return Number.isFinite(number) && number >= 1 ? number : null;
}

export function loadPlayCall(): PlayCall {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    const range = (measure: PlayMeasure): PlayRange => ({ min: readLimit(saved?.[measure]?.min), max: readLimit(saved?.[measure]?.max) });
    return {
      minutes: range('minutes'), pages: range('pages'), actors: range('actors'), synopsis: range('synopsis'),
      characterPage: saved?.characterPage === true,
      name: NAME_RULES.includes(saved?.name) ? saved.name : 'any',
    };
  } catch {
    return EMPTY_CALL;
  }
}

export function savePlayCall(call: PlayCall): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(call)); } catch { /* storage full or blocked */ }
}

const hasLimit = ({ min, max }: PlayRange) => min !== null || max !== null;
export const asksForAnything = (call: PlayCall) =>
  PLAY_MEASURES.some((measure) => hasLimit(call[measure])) || call.characterPage || call.name !== 'any';

export interface PlayFacts {
  /** Estimated running time, without the pages before the play. */
  minutes: number;
  /** Pages of the play itself: calls count neither the title page nor the character page. */
  pages: number;
  /** One for each line of the character page, or for each speaking character without one. */
  actors: number;
  /** `example`: a new play's own sample names are still there. */
  characterPage: 'none' | 'example' | 'written';
}

const EXAMPLE_CAST = new Set(STAGE_FRONT_MATTER.filter(({ type }) => type === 'castList').map((node) => jsonBlockText(node as JSONContent)));
const FRONT_MATTER = new Set(['frontMatterHeading', 'placeAndTime']);

/** Where the play starts: after the title page, the characters, and the place and time. */
function playStart(nodes: readonly JSONContent[], titleEnd: number): number {
  const firstCue = nodes.findIndex(({ type }) => type === 'character' || type === 'dualDialogue');
  const before = firstCue < 0 ? nodes : nodes.slice(0, firstCue);
  const lastCast = before.map(({ type }) => type).lastIndexOf('castList');
  if (lastCast < 0) return titleEnd;
  let start = lastCast + 1;
  while (start < nodes.length && (FRONT_MATTER.has(String(nodes[start].attrs?.customTypeId)) || !jsonBlockText(nodes[start]).trim())) start++;
  return start;
}

export function playFacts(script: UploadScript, json: JSONContent): PlayFacts {
  const nodes = json.content ?? [];
  const { pageCount, breaks } = computeBreaks(script.doc, script.layout, script.hints, script.footnotes);
  const start = playStart(nodes, breaks.find((brk) => brk.isTitlePage)?.nodeIndex ?? 0);
  const pageOf = startPages(script.doc.childCount, breaks);
  const play = { ...json, content: nodes.slice(start) };

  const cast = nodes.filter(({ type }) => type === 'castList').map((node) => jsonBlockText(node).trim()).filter(Boolean);
  const own = cast.filter((line) => !EXAMPLE_CAST.has(line));
  const seconds = computeSceneTiming(play).totalSeconds;
  return {
    minutes: seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 0,
    pages: pageCount - Math.max(0, (pageOf[start] ?? pageCount + 1) - 1),
    actors: own.length || speakingCharacters(json),
    characterPage: own.length ? 'written' : cast.length ? 'example' : 'none',
  };
}

/** The writer as the project has them and as the title page credits them: a pen name may be on only one. */
export function playWriter(json: JSONContent, project: Writer): Writer {
  const page = (json.content ?? []).filter((node) => node.type === 'titlePage');
  return {
    author: [project.author, titlePageAuthor(page)].filter(Boolean).join('\n'),
    contact: [project.contact, ...page.map((node) => (node.attrs?.field === 'contact' ? jsonBlockText(node) : String(node.attrs?.tpContact ?? '')))]
      .filter(Boolean).join('\n'),
  };
}

/** The printed lines of a block, each side of a dual dialogue on its own. */
function printedLines(block: PmNode): string[] {
  if (block.isTextblock) return [block.textBetween(0, block.content.size, ' ', ' ')];
  const lines: string[] = [];
  block.forEach((child) => { lines.push(...printedLines(child)); });
  return lines;
}

export type PlayFindingId =
  | PlayMeasure | 'noSynopsis'
  | 'characterPage' | 'noCharacterPage' | 'exampleCharacterPage'
  | 'nameOk' | 'writerUnknown' | 'writerTitlePage' | 'writerHeader' | 'writerScript';

export interface PlayFinding extends Pick<UploadFinding, 'level' | 'pages'> {
  id: PlayFindingId;
  /** What the play has, and the limits it was held to. */
  value?: number;
  range?: PlayRange;
}

function nameFindings(script: UploadScript, json: JSONContent, writer: Writer, rule: NameRule): PlayFinding[] {
  if (!writerNames(writer).length) return [{ id: 'writerUnknown', level: 'advice', pages: [] }];
  const found: PlayFinding[] = [];
  const { doc, layout } = script;
  const { breaks } = computeBreaks(doc, layout, script.hints, script.footnotes);
  const pageOf = startPages(doc.childCount, breaks);

  if (rule === 'nowhere' && script.titlePage) {
    // A city from the writer's address counts only on a line of its own: a title may have it too.
    const onPage = nameFinder(namesInStory(writer));
    const namesThem = (node: JSONContent) => {
      const text = jsonBlockText(node);
      const field = node.attrs?.field;
      if (field === 'contact') return !!text.trim();
      return onPage(text) || (field !== 'title' && isContactLine(text, writer));
    };
    if ((json.content ?? []).some((node, index) => pageOf[index] === 0 && namesThem(node))) found.push({ id: 'writerTitlePage', level: 'fix', pages: [] });
  }

  const { headerContent, footerContent } = resolveHeaderFooter(layout);
  const bands = [headerContent, footerContent].flatMap(({ left, center, right }) => [left, center, right])
    .map((text) => text.replace(/\{title\}/g, script.title));
  // Only the words count: taking a band apart can also drop a separator with nothing beside it.
  const words = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, '');
  if (bands.some((text) => words(bandWithoutWriter(text, writer)) !== words(text))) found.push({ id: 'writerHeader', level: 'fix', pages: [] });

  const inStory = nameFinder(namesInStory(writer));
  const pages = new Set<number>();
  doc.forEach((block, _offset, index) => {
    if (pageOf[index] === 0 || isNonPrintingType(block.type.name)) return;
    if (printedLines(block).some(inStory)) pages.add(pageOf[index]);
  });
  if (pages.size) found.push({ id: 'writerScript', level: 'fix', pages: [...pages].sort((a, b) => a - b) });
  return found.length ? found : [{ id: 'nameOk', level: 'ok', pages: [] }];
}

/** An estimated running time this close to a limit may be on the right side of it when read aloud. */
const ESTIMATE_MARGIN = 0.1;

export interface PlayMeasured extends Record<PlayMeasure, number> {
  /** The running time is the writer's own, not the estimate. */
  timed: boolean;
}

export function checkPlay(
  script: UploadScript, json: JSONContent, call: PlayCall, measured: PlayMeasured,
  characterPage: PlayFacts['characterPage'], writer: Writer,
): PlayFinding[] {
  const findings: PlayFinding[] = [];
  for (const measure of PLAY_MEASURES) {
    const asked = call[measure];
    if (!hasLimit(asked)) continue;
    // Typed the wrong way round, the two numbers still say what is meant.
    const range = asked.min !== null && asked.max !== null && asked.min > asked.max ? { min: asked.max, max: asked.min } : asked;
    const value = measured[measure];
    if (measure === 'synopsis' && value === 0) {
      findings.push({ id: 'noSynopsis', level: 'fix', pages: [] });
      continue;
    }
    const within = (margin: number) => value >= (range.min ?? 0) * (1 - margin) && value <= (range.max ?? Infinity) * (1 + margin);
    const close = measure === 'minutes' && !measured.timed && within(ESTIMATE_MARGIN);
    findings.push({ id: measure, level: within(0) ? 'ok' : close ? 'advice' : 'fix', pages: [], value, range });
  }
  if (call.characterPage) {
    if (characterPage === 'written') findings.push({ id: 'characterPage', level: 'ok', pages: [] });
    else findings.push({ id: characterPage === 'none' ? 'noCharacterPage' : 'exampleCharacterPage', level: 'fix', pages: [] });
  }
  if (call.name !== 'any') findings.push(...nameFindings(script, json, writer, call.name));
  return findings;
}
