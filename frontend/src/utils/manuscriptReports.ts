/**
 * Three reports on a novel or story, for Tools → Analytics → Reports:
 *  - Chapter Lengths: the chapters side by side, with a bar for each.
 *  - Same-Length Sentences: runs of narration whose sentences are all about as
 *    long as each other, which read as a drone.
 *  - Dialogue Tags: what follows the speech ("said", "whispered"), how often,
 *    and with which adverbs.
 *
 * In the prose formats a chapter is the Scene Heading and a part is New Act
 * (stores/templates/manuscriptTemplate). They read the script as it prints:
 * pending suggestions and omitted chapters are left out.
 */
import type { JSONContent } from '@tiptap/react';
import type { ReportTable } from '../plugins/registry';
import { isTitlePageRuleId, TEXT_MESSAGE_ID, type FormattingTemplate } from '../stores/formattingTypes';
import { MANUSCRIPT_SCENE_BREAK } from '../stores/templates/manuscriptTemplate';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import { formatNumber } from '../i18n/format';
import { t } from '../i18n';
import { sentencesOf } from './characterVoicesReport';
import { jsonBlockText, singleLine } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { elementIdOf } from './pageBreaks';
import { countWords as countSpaced, type ReportInput } from './scriptReports';
import { isUnspaced, splitWords } from './textSegmentation';
import { countTags, speechSpans, usesSingleQuotes, type Span } from './dialogueTags';

export const isProse = (template: Pick<FormattingTemplate, 'scriptTypeGroup'>) => template.scriptTypeGroup === 'Prose';

interface Paragraph {
  text: string;
  speech: Span[];
  page: string;
  /** Follows a scene break. */
  newScene: boolean;
  /** Not prose to read for rhythm or tags: a text message, or "THE END". */
  apart: boolean;
}

interface Chapter {
  title: string;
  part: string;
  page: string;
  paragraphs: Paragraph[];
}

/** The chapters with text or a heading; what comes before the first heading is one with no title. */
function readChapters(input: ReportInput): Chapter[] {
  const chapters: Chapter[] = [];
  let part = '';
  let current: Chapter | null = null;
  let omitted = false;
  let newScene = false;
  (withoutSuggestionsJSON(input.doc).content ?? []).forEach((node: JSONContent, i) => {
    const type = node.type ?? '';
    const id = elementIdOf({ type, attrs: node.attrs });
    if (type === 'titlePage' || isTitlePageRuleId(id) || isNonPrintingType(type)) return;
    const text = jsonBlockText(node).trim();
    const page = input.pages?.[i] ?? '';
    if (id === 'sceneHeading' || id === 'newAct') {
      if (!text) return;
      omitted = id === 'sceneHeading' && node.attrs?.omitted === true;
      newScene = false;
      current = null;
      if (id === 'newAct') part = singleLine(text);
      else if (!omitted) chapters.push(current = { title: singleLine(text), part, page, paragraphs: [] });
      return;
    }
    if (id === MANUSCRIPT_SCENE_BREAK) { newScene = true; return; }
    if (!text || omitted) return;
    if (!current) chapters.push(current = { title: '', part, page, paragraphs: [] });
    current.paragraphs.push({ text, speech: [], page, newScene: newScene && current.paragraphs.length > 0, apart: id === TEXT_MESSAGE_ID || id === 'endOfAct' });
    newScene = false;
  });
  const prose = chapters.flatMap((c) => c.paragraphs).filter((p) => !p.apart);
  const single = usesSingleQuotes(prose.map((p) => p.text));
  for (const p of prose) p.speech = speechSpans(p.text, single);
  return chapters;
}

/** As the title page counts them, except in writing without spaces, which would be one word a line. */
const countWords = (text: string) => (isUnspaced(text) ? splitWords(text).length : countSpaced(text));

const chapterName = (chapter: Chapter) => chapter.title || t('messages:reports.chapterLengths.untitled');
const wordsIn = (chapter: Chapter) => chapter.paragraphs.reduce((n, p) => n + countWords(p.text), 0);
const percent = (share: number, digits = 0) => formatNumber(share, { style: 'percent', maximumFractionDigits: digits });

// ── Chapter lengths ─────────────────────────────────────────────────────────

export function chapterLengthsReport(input: ReportInput): ReportTable {
  const chapters = readChapters(input);
  const words = chapters.map(wordsIn);
  const total = words.reduce((a, b) => a + b, 0);
  // An epigraph or a page before the first heading is no chapter to number or to average, unless it is all there is.
  const counted = (chapter: Chapter) => !!chapter.title || !chapters.some((other) => other.title);
  const measured = words.filter((_, i) => counted(chapters[i]));
  const average = measured.length ? measured.reduce((a, b) => a + b, 0) / measured.length : 0;
  let number = 0;
  const parts = chapters.some((c) => c.part);
  const paged = !!input.pages;
  const spoken = (chapter: Chapter) => chapter.paragraphs
    .reduce((n, p) => n + p.speech.reduce((m, s) => m + countWords(p.text.slice(s.from, s.to)), 0), 0);
  return {
    title: t('messages:reports.chapterLengths.label'),
    summary: t('messages:reports.chapterLengths.summary', {
      chapters: formatNumber(measured.length), words: formatNumber(total), average: formatNumber(Math.round(average)),
    }),
    columns: [
      t('messages:reports.notes.columns.number'),
      ...(parts ? [t('messages:reports.chapterLengths.columns.part')] : []),
      t('messages:reports.chapterLengths.columns.chapter'),
      ...(paged ? [t('messages:reports.firstPages.columns.page')] : []),
      t('messages:reports.scenes.columns.words'), t('messages:reports.chapterLengths.columns.compared'),
      t('messages:reports.chapterLengths.columns.dialogue'), t('messages:reports.wordUsage.columns.scenes'),
    ],
    rows: chapters.map((chapter, i) => [
      counted(chapter) ? ++number : '', ...(parts ? [chapter.part] : []), chapterName(chapter), ...(paged ? [chapter.page] : []),
      words[i],
      average && counted(chapter) ? percent(words[i] / average) : '',
      percent(words[i] ? spoken(chapter) / words[i] : 0),
      chapter.paragraphs.length ? 1 + chapter.paragraphs.filter((p) => p.newScene).length : 0,
    ]),
    numberFormat: {},
    barColumn: 2 + Number(parts) + Number(paged),
    columnShares: [4, ...(parts ? [14] : []), 24, ...(paged ? [6] : []), 26, 12, 10, 8],
    notes: [t('messages:reports.chapterLengths.note')],
  };
}

// ── Same-length sentences ───────────────────────────────────────────────────

/** A run has at least this many sentences, the longest at most this many words longer than the shortest. */
export const RUN_SENTENCES = 4;
export const RUN_SPREAD = 3;

/** Stands for the speech in a paragraph while its sentences are told apart: a letter no manuscript has. */
const SPEECH = '\u16DF';

interface Sentence { text: string; words: number }

/** The paragraph's sentences; null for one with speech in it, which has a rhythm of its own. */
function narration({ text, speech, apart }: Paragraph): Array<Sentence | null> {
  if (apart) return [null];
  let masked = '';
  let from = 0;
  for (const span of speech) {
    // A speech that ends its own sentence ends this one, unless a tag carries it on.
    const ends = /[.!?…]["”’'»“]?$/.test(text.slice(span.from, span.to)) && !/^\s*\p{Ll}/u.test(text.slice(span.to));
    masked += text.slice(from, span.from) + SPEECH + (ends ? '.' : '');
    from = span.to;
  }
  return sentencesOf(masked + text.slice(from)).map((s) => (s.includes(SPEECH) ? null
    : { text: s, words: splitWords(s).length }));
}

/** The longest runs, left to right, none sharing a sentence with the next. */
export function sameLengthRuns<T extends { words: number }>(sentences: readonly T[]): T[][] {
  const runs: T[][] = [];
  let start = 0;
  while (start + RUN_SENTENCES <= sentences.length) {
    let end = start;
    let low = Infinity;
    let high = 0;
    while (end < sentences.length) {
      low = Math.min(low, sentences[end].words);
      high = Math.max(high, sentences[end].words);
      if (high - low > RUN_SPREAD) break;
      end++;
    }
    if (end - start >= RUN_SENTENCES) {
      runs.push(sentences.slice(start, end));
      start = end;
    } else {
      start++;
    }
  }
  return runs;
}

export function sentenceRunsReport(input: ReportInput): ReportTable {
  const paged = !!input.pages;
  const rows: Array<Array<string | number>> = [];
  let sentences = 0;
  let words = 0;
  for (const chapter of readChapters(input)) {
    let stretch: Array<Sentence & { page: string }> = [];
    const end = () => {
      for (const run of sameLengthRuns(stretch)) {
        rows.push([chapterName(chapter), ...(paged ? [run[0].page] : []), run.length, run.map((s) => s.words).join(', '), run.map((s) => s.text).join(' ')]);
      }
      stretch = [];
    };
    for (const paragraph of chapter.paragraphs) {
      if (paragraph.newScene) end();
      for (const sentence of narration(paragraph)) {
        if (!sentence) { end(); continue; }
        sentences++;
        words += sentence.words;
        stretch.push({ ...sentence, page: paragraph.page });
      }
    }
    end();
  }
  return {
    title: t('messages:reports.sentenceRuns.label'),
    summary: t('messages:reports.sentenceRuns.summary', {
      runs: formatNumber(rows.length), sentences: formatNumber(sentences),
      average: formatNumber(sentences ? words / sentences : 0, { maximumFractionDigits: 1 }),
    }),
    columns: [
      t('messages:reports.chapterLengths.columns.chapter'),
      ...(paged ? [t('messages:reports.firstPages.columns.page')] : []),
      t('messages:reports.sentenceRuns.columns.sentences'), t('messages:reports.sentenceRuns.columns.lengths'), t('messages:reports.elements.columns.text'),
    ],
    rows,
    columnShares: [16, ...(paged ? [6] : []), 9, 15, 54],
    notes: [t('messages:reports.sentenceRuns.note', { least: RUN_SENTENCES, spread: RUN_SPREAD })],
  };
}

// ── Dialogue tags ───────────────────────────────────────────────────────────

export function dialogueTagsReport(input: ReportInput): ReportTable {
  const title = t('messages:reports.dialogueTags.label');
  const paged = !!input.pages;
  const columns = [
    t('messages:reports.dialogueTags.columns.tag'), t('messages:reports.dialogueTags.columns.kind'), t('messages:reports.wordUsage.columns.uses'), t('messages:reports.contributions.columns.share'), t('messages:reports.dialogueTags.columns.adverbs'),
    t('messages:reports.dialogueTags.columns.first'), ...(paged ? [t('messages:reports.firstPages.columns.page')] : []), t('messages:reports.dialogueTags.columns.example'),
  ];
  // The verbs are English ones. A text too short to tell its language is tried.
  if (input.language && !/^en\b/i.test(input.language)) {
    return { title, summary: t('messages:reports.dialogueTags.englishOnly'), columns, rows: [] };
  }
  const paragraphs = readChapters(input).flatMap((chapter) => chapter.paragraphs.map((p) => ({ ...p, chapter: chapterName(chapter) })));
  const { tags, speeches, tagged } = countTags(paragraphs);
  const uses = tags.reduce((n, tag) => n + tag.uses, 0);
  const plain = tags.filter((tag) => tag.kind === 'plain').reduce((n, tag) => n + tag.uses, 0);
  const adverbs = tags.reduce((n, tag) => n + [...tag.adverbs.values()].reduce((a, b) => a + b, 0), 0);
  const kinds = { plain: t('messages:reports.dialogueTags.plain'), speaking: t('messages:reports.dialogueTags.speaking'), action: t('messages:reports.dialogueTags.action') };
  return {
    title,
    summary: t('messages:reports.dialogueTags.summary', {
      speeches: formatNumber(speeches), tagged: percent(speeches ? tagged / speeches : 0),
      plain: percent(uses ? plain / uses : 0), adverbs: formatNumber(adverbs),
    }),
    columns,
    rows: tags.map((tag) => [
      tag.verb, kinds[tag.kind], tag.uses, percent(tag.uses / uses, 1),
      [...tag.adverbs].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([word, n]) => (n > 1 ? `${word} (${n})` : word)).join(', '),
      tag.first.chapter, ...(paged ? [tag.first.page] : []), tag.example,
    ]),
    numberFormat: {},
    columnShares: [11, 13, 6, 7, 18, 14, ...(paged ? [6] : []), 32],
    notes: [t('messages:reports.dialogueTags.note')],
  };
}
