import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import JSZip from 'jszip';
import {
  DEFAULT_NOVEL_CHOICES, isNovelTemplate, linesText, loadNovelChoices, novelQueryLetter, openingDocument, openingFileLabel, openingText, pageEndBlocks, saveNovelChoices, synopsisDocument, withoutTextColours,
} from './novelSubmission';
import { packageFileNames, type SubmissionDetails } from './submissionPackage';
import { renderDocx } from './docxExporter';
import { withLineSpacing } from './lineSpacing';
import { jsonBodyWordCount } from './titlePageWordCount';
import { DEFAULT_PAGE_LAYOUT } from '../stores/editorStore';
import { MANUSCRIPT_TEMPLATE, SHORT_STORY_TEMPLATE } from '../stores/templates/manuscriptTemplate';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';

const DETAILS: SubmissionDetails = {
  title: 'The Harbour Light', author: 'Jane Doe', genre: 'Mystery', logline: 'A keeper finds the lamp out.',
  comparables: 'The Lighthouse, The Dry', synopsis: 'Mara keeps the light.\n\nShe put it out herself.', bio: 'Jane lives by the sea.',
  contact: 'jane@example.com', representation: 'An Agent',
};

const block = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent =>
  ({ type, ...(attrs ? { attrs } : {}), content: text ? [{ type: 'text', text }] : [] });
const chapter = (text: string) => block('sceneHeading', text);
const para = (text: string) => block('action', text);
const sceneBreak = () => block('customElement', '#', { customTypeId: 'sceneBreak' });
const text = (doc: JSONContent) => (doc.content ?? []).map((node) => node.content?.[0]?.text ?? '');

const NOVEL: JSONContent = {
  type: 'doc',
  content: [
    block('titlePage', 'The Harbour Light', { field: 'title', tpTitle: 'The Harbour Light' }),
    block('newAct', 'Part One'),
    chapter('One'), para('First one.'), sceneBreak(), para('First two.'),
    chapter('Two'), para('Second.'), sceneBreak(), para(''),
    block('note', 'fix this'),
    block('newAct', 'Part Two'),
    chapter('Three'), para('Third.'),
  ],
};

describe('which scripts are novels', () => {
  it('is the Manuscript, not a short story or a screenplay', () => {
    expect(isNovelTemplate(MANUSCRIPT_TEMPLATE)).toBe(true);
    expect(isNovelTemplate(SHORT_STORY_TEMPLATE)).toBe(false);
    expect(isNovelTemplate(INDUSTRY_STANDARD_TEMPLATE)).toBe(false);
  });
});

describe('the choices kept for the next query', () => {
  beforeEach(() => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => { stored.set(key, value); },
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('starts from the whole manuscript as a PDF', () => {
    expect(loadNovelChoices()).toEqual({ opening: { kind: 'whole', count: 3 }, fileType: 'pdf' });
  });

  it('remembers the amount and the file type', () => {
    saveNovelChoices({ opening: { kind: 'pages', count: 50 }, fileType: 'docx' });
    expect(loadNovelChoices()).toEqual({ opening: { kind: 'pages', count: 50 }, fileType: 'docx' });
  });

  it('reads damaged storage as the defaults', () => {
    localStorage.setItem('opendraft:novelSubmission', '{broken');
    expect(loadNovelChoices()).toEqual(DEFAULT_NOVEL_CHOICES);
    localStorage.setItem('opendraft:novelSubmission', '{"opening":{"kind":"words","count":-2},"fileType":"rtf"}');
    expect(loadNovelChoices()).toEqual(DEFAULT_NOVEL_CHOICES);
  });
});

describe('the opening', () => {
  it('stops after the chapters asked for, without what hangs before the next one', () => {
    expect(text(openingDocument(NOVEL, { kind: 'chapters', count: 1 }, []))).toEqual(
      ['The Harbour Light', 'Part One', 'One', 'First one.', '#', 'First two.']);
    expect(text(openingDocument(NOVEL, { kind: 'chapters', count: 2 }, [])).at(-1)).toBe('Second.');
  });

  it('is the manuscript itself when it has no more than was asked for', () => {
    expect(openingDocument(NOVEL, { kind: 'chapters', count: 3 }, [])).toBe(NOVEL);
    expect(openingDocument(NOVEL, { kind: 'pages', count: 50 }, [4])).toBe(NOVEL);
    expect(openingDocument(NOVEL, { kind: 'whole', count: 1 }, [4])).toBe(NOVEL);
  });

  it('ends with the last paragraph that ends within the pages', () => {
    // Page 1 runs out inside "First two."; page 2 ends before Part Two.
    const ends = [5, 11];
    expect(text(openingDocument(NOVEL, { kind: 'pages', count: 1 }, ends)).at(-1)).toBe('First one.');
    expect(text(openingDocument(NOVEL, { kind: 'pages', count: 2 }, ends)).at(-1)).toBe('Second.');
  });

  it('sends a paragraph longer than the pages rather than nothing', () => {
    const doc = { type: 'doc', content: [para('Very long.'), para('Next.')] };
    expect(text(openingDocument(doc, { kind: 'pages', count: 1 }, [0, 0, 1]))).toEqual(['Very long.']);
  });

  it('reads page ends from the pagination, the title page aside', () => {
    const at = (nodeIndex: number, isTitlePage = false) =>
      ({ nodeIndex, isTitlePage, offset: 0, nodeSize: 1, pageNumber: 1, linesOnPage: 1, isDialogueSplit: false, characterName: '' });
    expect(pageEndBlocks({ breaks: [at(1, true), at(5), at(11)] })).toEqual([5, 11]);
  });

  it('counts the words of the text alone', () => {
    // Part One, One, First one., #, First two., Two, Second., #, Part Two, Three, Third.
    expect(jsonBodyWordCount(NOVEL)).toBe(15);
  });

  it('pastes as paragraphs with a blank line between them', () => {
    expect(openingText(openingDocument(NOVEL, { kind: 'chapters', count: 1 }, []), 'x'))
      .toBe('Part One\n\nOne\n\nFirst one.\n\n#\n\nFirst two.\n');
  });

  it('names its file for what is sent', () => {
    expect(openingFileLabel({ kind: 'chapters', count: 1 })).toBe('First Chapter');
    expect(openingFileLabel({ kind: 'pages', count: 50 })).toBe('First 50 Pages');
    const names = packageFileNames(DETAILS, { anonymous: false, recipient: '' }, { novel: { extension: 'docx', opening: 'First 3 Chapters' } });
    expect(names.script).toBe('The Harbour Light - Jane Doe - First 3 Chapters.docx');
    expect(names.synopsis).toBe('The Harbour Light - Jane Doe - Synopsis.docx');
    const blind = packageFileNames(DETAILS, { anonymous: true, recipient: '' }, { novel: { extension: 'txt', opening: '' } });
    expect([blind.script, blind.synopsis]).toEqual(['The Harbour Light.txt', 'The Harbour Light - Synopsis.txt']);
  });
});

describe('the synopsis', () => {
  it('names the book, its writer and its length, then tells the story', () => {
    expect(linesText(synopsisDocument(DETAILS, 84_600, false))).toBe([
      'THE HARBOUR LIGHT', 'Written by Jane Doe', 'Mystery · about 85,000 words', '', 'SYNOPSIS',
      '', 'Mara keeps the light.', '', 'She put it out herself.', '',
    ].join('\n'));
  });

  it('leaves the writer out of a blind read', () => {
    expect(linesText(synopsisDocument(DETAILS, 84_600, true))).not.toContain('Jane');
  });

  it('is single-spaced in Word while the manuscript is double-spaced', async () => {
    const xml = async (template: typeof MANUSCRIPT_TEMPLATE) => {
      const bytes = await renderDocx(synopsisDocument(DETAILS, 0, false), 'x', DEFAULT_PAGE_LAYOUT, { template });
      return (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string');
    };
    expect(await xml(MANUSCRIPT_TEMPLATE)).toContain('w:line="480"');
    const single = await xml(withLineSpacing(MANUSCRIPT_TEMPLATE, 1));
    expect(single).not.toContain('w:line="480"');
    expect(single).toContain('Times New Roman');
  });
});

describe('the query letter', () => {
  const facts = { recipient: 'Ms Quay', words: 84_600, synopsisIncluded: true, opening: { kind: 'chapters', count: 3 } as const };

  it('gives the book, its length, the story, the writer and what is included', () => {
    expect(novelQueryLetter(DETAILS, facts)).toBe([
      'Dear Ms Quay,',
      'I’m looking for representation for my novel, The Harbour Light (Mystery). It is complete at about 85,000 words.',
      DETAILS.logline,
      'Comparable titles: The Lighthouse, The Dry.',
      DETAILS.bio,
      'A synopsis is included. The opening chapters are included. May I send you the full manuscript? Thank you for your time.',
      'Best regards,\nJane Doe\nAn Agent',
    ].join('\n\n') + '\n');
  });

  it('says only what is true of the package', () => {
    expect(novelQueryLetter({ ...DETAILS, representation: '' }, facts)).toContain('Jane Doe\njane@example.com');
    const none = novelQueryLetter({ ...DETAILS, genre: '' }, { ...facts, synopsisIncluded: false, opening: null, words: 0 });
    expect(none).toContain('for my novel, The Harbour Light.');
    expect(none).not.toMatch(/included|words/);
    expect(novelQueryLetter(DETAILS, { ...facts, opening: { kind: 'chapters', count: 1 } })).toContain('The opening pages are included.');
    const whole = novelQueryLetter(DETAILS, { ...facts, opening: { kind: 'whole', count: 3 } });
    expect(whole).toContain('The manuscript is included. Thank you');
    expect(whole).not.toContain('May I send');
  });
});

it('drops the writer’s colours and keeps the rest of the formatting', () => {
  const marks = [{ type: 'bold' }, { type: 'highlight', attrs: { color: '#ff0' } }, { type: 'textStyle', attrs: { color: 'red', fontFamily: 'Arial' } }];
  expect(withoutTextColours({ type: 'doc', content: [{ type: 'text', text: 'a', marks }] }).content?.[0].marks)
    .toEqual([{ type: 'bold' }, { type: 'textStyle', attrs: { color: null, fontFamily: 'Arial' } }]);
});
