/**
 * File → Export → Submission Package…: the details it starts from, the
 * script's title page for an anonymous read or a representative, the one-page
 * summary, the query letter and the names of the files.
 */
import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_PAGE_LAYOUT } from '../stores/editorStore';
import type { ProjectProperties } from '../services/api';
import { buildTitlePageBlocks, titlePageLines } from './titlePageBlocks';
import { jsonBlockText } from './nodeText';
import {
  onePagerDocument, packageFileNames, packageProjectProperties, packageZip, projectFieldsOf, queryLetter, readingCopyOptions,
  anonymousLayout, layoutHasOwnText, summaryLayout, titlePageOwnLines, representationOf, submissionDetails, submissionLogEntry, submissionScript, wordCount, type SubmissionDetails,
} from './submissionPackage';
import { writerNames } from './writerNames';

const TITLE_PAGE = {
  tpTitle: 'The Harbour Light',
  tpWrittenBy: 'Jane Doe',
  tpContact: 'jane@example.com\n555 0100',
  tpCopyright: '© 2026 Jane Doe',
  tpDraft: 'Second draft',
};
const body: JSONContent[] = [
  { type: 'sceneHeading', content: [{ type: 'text', text: 'EXT. HARBOUR - DAWN' }] },
  { type: 'action', content: [{ type: 'text', text: 'Fog.' }] },
];
const script = (): JSONContent => ({
  type: 'doc',
  content: [...(buildTitlePageBlocks(TITLE_PAGE, DEFAULT_PAGE_LAYOUT) as JSONContent[]), ...body],
});
/** The title page's lines, as text. */
const pageText = (doc: JSONContent) =>
  (doc.content ?? []).filter((n) => n.type === 'titlePage').map(jsonBlockText).filter(Boolean).join('\n');

const PROPS: Partial<ProjectProperties> = {
  genre: 'Thriller',
  logline: 'A lighthouse keeper’s daughter must keep the light burning through a storm.',
  synopsis: 'Maya finds the lighthouse empty.',
  comparables: 'Jaws meets The Others',
  bio: 'Jane writes for radio.',
  agent_name: 'Sam Reed',
  agent_contact: 'sam@agency.example',
  manager_name: 'Ana Ruiz',
  manager_contact: '',
};

const DETAILS: SubmissionDetails = {
  title: 'The Harbour Light',
  author: 'Jane Doe',
  genre: 'Thriller',
  logline: 'A lighthouse keeper’s daughter must keep the light burning through a storm.',
  comparables: 'Jaws meets The Others',
  synopsis: 'Maya finds the lighthouse empty.',
  bio: 'Jane writes for radio.',
  contact: 'jane@example.com',
  representation: 'Sam Reed\nsam@agency.example',
};

describe('details', () => {
  it('takes the project first and the title page for what the project leaves blank', () => {
    expect(submissionDetails(script(), PROPS, 'Untitled')).toEqual({
      title: 'The Harbour Light',
      author: 'Jane Doe',
      genre: 'Thriller',
      logline: PROPS.logline,
      comparables: 'Jaws meets The Others',
      synopsis: 'Maya finds the lighthouse empty.',
      bio: 'Jane writes for radio.',
      contact: 'jane@example.com\n555 0100',
      representation: 'Sam Reed\nsam@agency.example\n\nAna Ruiz',
    });
  });

  it('works for a script outside a project, with the script’s genres', () => {
    const details = submissionDetails({ type: 'doc', content: body }, null, 'Night Swim', ['Drama', 'Mystery']);
    expect(details).toMatchObject({ title: 'Night Swim', author: '', genre: 'Drama, Mystery', representation: '' });
  });

  it('keeps on the project only the writer’s own details', () => {
    expect(Object.keys(projectFieldsOf(DETAILS)).sort()).toEqual(
      ['author', 'bio', 'comparables', 'contact', 'genre', 'logline', 'synopsis'],
    );
    expect(representationOf(null)).toBe('');
  });
});

describe('the script', () => {
  it('is unchanged when nothing asks for a change', () => {
    const doc = script();
    expect(submissionScript(doc, { anonymous: false, contact: null }, DEFAULT_PAGE_LAYOUT)).toBe(doc);
  });

  it('leaves the writer off an anonymous title page, and keeps the body', () => {
    const doc = submissionScript(script(), { anonymous: true, contact: null }, DEFAULT_PAGE_LAYOUT);
    const text = pageText(doc);
    expect(text).toContain('The Harbour Light');
    expect(text).toContain('Second draft');
    expect(text).not.toMatch(/Jane|jane@|Written by|©/);
    expect(doc.content?.slice(-2)).toEqual(body);
  });

  it('puts the representative’s contact in place of the writer’s', () => {
    const text = pageText(submissionScript(script(), { anonymous: false, contact: 'Sam Reed\nsam@agency.example' }, DEFAULT_PAGE_LAYOUT));
    expect(text).toContain('Sam Reed\nsam@agency.example');
    expect(text).toContain('Jane Doe');
    expect(text).not.toContain('jane@example.com');
  });

  it('keeps a designed title page’s layout, taking out only the writer’s lines', () => {
    const line = (field: string, text: string): JSONContent =>
      ({ type: 'titlePage', attrs: { field, tpCustom: true }, content: [{ type: 'text', text }] });
    const designed: JSONContent = {
      type: 'doc',
      content: [line('title', 'NIGHT SWIM'), line('author', 'by Jane Doe'), line('contact', 'jane@example.com'), line('contact', '555 0100'), ...body],
    };
    expect(pageText(submissionScript(designed, { anonymous: true, contact: null }, DEFAULT_PAGE_LAYOUT))).toBe('NIGHT SWIM');
    const withRep = submissionScript(designed, { anonymous: false, contact: 'Sam Reed\nsam@agency.example' }, DEFAULT_PAGE_LAYOUT);
    expect(pageText(withRep)).toBe('NIGHT SWIM\nby Jane Doe\nSam Reed\nsam@agency.example');
    expect(withRep.content?.[2].attrs).toEqual({ field: 'contact', tpCustom: true });
  });

  const lines = (doc: JSONContent) => (doc.content ?? []).filter((n) => n.type === 'titlePage')
    .reduce((sum, n) => sum + jsonBlockText(n).split('\n').length, 0);

  it('keeps the source, the writer’s formatting and the page’s length on an anonymous page', () => {
    const page = buildTitlePageBlocks({ ...TITLE_PAGE, tpBasedOn: 'Based on the novel by Ann Lee' }, DEFAULT_PAGE_LAYOUT) as JSONContent[];
    const draft = page.find((n) => n.attrs?.field === 'draft')!;
    draft.content = [{ type: 'text', text: 'Second draft', marks: [{ type: 'bold' }] }];
    const doc = submissionScript({ type: 'doc', content: [...page, ...body] }, { anonymous: true, contact: null }, DEFAULT_PAGE_LAYOUT);
    expect(pageText(doc)).toContain('Based on the novel by Ann Lee');
    expect(pageText(doc)).not.toMatch(/Jane|Written by/);
    expect(doc.content?.find((n) => n.attrs?.field === 'draft')?.content?.[0].marks).toEqual([{ type: 'bold' }]);
    expect(lines(doc)).toBe(lines({ content: page }));
    const title = doc.content?.find((n) => n.attrs?.field === 'title');
    expect(title?.attrs).not.toHaveProperty('tpWrittenBy');
    expect(title?.attrs).not.toHaveProperty('tpContact');
  });

  it('keeps the contact line’s formatting and the page’s length when the representative replaces it', () => {
    const page = buildTitlePageBlocks(TITLE_PAGE, DEFAULT_PAGE_LAYOUT) as JSONContent[];
    const contact = page.find((n) => n.attrs?.field === 'contact')!;
    contact.content = [{ type: 'text', text: 'jane@example.com\n555 0100', marks: [{ type: 'italic' }] }];
    const doc = submissionScript({ type: 'doc', content: [...page, ...body] }, { anonymous: false, contact: 'Sam Reed\nBright Agency\nsam@agency.example' }, DEFAULT_PAGE_LAYOUT);
    const replaced = doc.content?.find((n) => n.attrs?.field === 'contact');
    expect(jsonBlockText(replaced)).toBe('Sam Reed\nBright Agency\nsam@agency.example');
    expect(replaced?.content?.filter((c) => c.type === 'text').every((c) => c.marks?.[0].type === 'italic')).toBe(true);
    expect(lines(doc)).toBe(lines({ content: page }));
  });

  it('adds the representative’s contact to a title page that had none', () => {
    const noContact = { ...TITLE_PAGE, tpContact: '' };
    const page = buildTitlePageBlocks(noContact, DEFAULT_PAGE_LAYOUT) as JSONContent[];
    const doc = submissionScript({ type: 'doc', content: [...page, ...body] }, { anonymous: false, contact: 'Sam Reed' }, DEFAULT_PAGE_LAYOUT);
    const fields = (doc.content ?? []).map((n) => n.attrs?.field).filter((f) => f && f !== 'blank');
    expect(fields).toEqual(['title', 'author', 'draft', 'contact', 'copyright']);
    expect(lines(doc)).toBe(lines({ content: page }));

    const bare = buildTitlePageBlocks({ tpTitle: 'NIGHT SWIM', tpWrittenBy: 'Jane Doe' }, DEFAULT_PAGE_LAYOUT) as JSONContent[];
    const added = submissionScript({ type: 'doc', content: [...bare, ...body] }, { anonymous: false, contact: 'Sam Reed' }, DEFAULT_PAGE_LAYOUT);
    expect(pageText(added)).toBe('NIGHT SWIM\nWritten by\nJane Doe\nSam Reed');
    expect(lines(added)).toBeLessThanOrEqual(lines({ content: buildTitlePageBlocks({ ...TITLE_PAGE }, DEFAULT_PAGE_LAYOUT) as JSONContent[] }));
    expect(added.content?.slice(-2)).toEqual(body);
  });

  it('leaves the writer out of the header and footer of an anonymous copy', () => {
    const layout = {
      ...DEFAULT_PAGE_LAYOUT,
      headerContent: { left: 'Jane Doe', center: '{title}', right: '{page}.' },
      footerContent: { left: 'Draft', center: '', right: 'JANE@EXAMPLE.COM' },
    };
    const clean = anonymousLayout(layout, DETAILS);
    expect(clean.headerContent).toEqual({ left: '', center: '{title}', right: '{page}.' });
    expect(clean.footerContent).toEqual({ left: 'Draft', center: '', right: '' });
    expect(layoutHasOwnText(clean)).toBe(true);
    expect(layoutHasOwnText(DEFAULT_PAGE_LAYOUT)).toBe(false);
  });

  it('prints as a clean reading copy, footed with the recipient when asked', () => {
    const options = readingCopyOptions({ documentFont: 'Courier Prime', documentTitle: 'The Harbour Light' }, 'Bright Lane Pictures');
    expect(options).toMatchObject({
      sceneNumbersVisible: false, showRevisionMarks: false, textColors: false, footnotes: null, includeTitlePage: true,
      watermark: { text: 'Bright Lane Pictures', style: 'footer' },
    });
    expect(readingCopyOptions({}, null).watermark).toBeNull();
    // A locked script keeps its page numbers (12A), as in Export Scripts.
    expect(readingCopyOptions({}, null)).not.toHaveProperty('pageLabels');
  });
});

describe('the one-page summary', () => {
  const text = (doc: JSONContent) => (doc.content ?? []).map(jsonBlockText).join('\n');

  it('carries the pitch, the writer and how to reach them', () => {
    const summary = text(onePagerDocument(DETAILS, false, 102));
    expect(summary).toContain('THE HARBOUR LIGHT\nWritten by Jane Doe\nThriller · 102 pages');
    for (const part of ['LOGLINE', DETAILS.logline, 'COMPARABLE TITLES', 'SYNOPSIS', 'ABOUT THE WRITER', 'REPRESENTATION', 'Sam Reed', 'CONTACT', 'jane@example.com']) {
      expect(summary).toContain(part);
    }
  });

  it('leaves the writer out when anonymous, and skips what is blank', () => {
    const summary = text(onePagerDocument({ ...DETAILS, comparables: '' }, true, 1));
    expect(summary).not.toMatch(/Jane|Sam Reed|jane@|ABOUT THE WRITER|CONTACT|COMPARABLE/);
    expect(summary).toContain('Thriller · 1 page');
  });
});

describe('the query letter', () => {
  it('is short, addressed to the recipient, with the logline at its centre', () => {
    const letter = queryLetter(DETAILS, 'Ms Reyes', 102);
    expect(letter).toBe([
      'Dear Ms Reyes,',
      'I’m looking for representation for The Harbour Light, a Thriller script (102 pages).',
      DETAILS.logline,
      'Comparable titles: Jaws meets The Others.',
      'Jane writes for radio.',
      'May I send you the script?',
      'Best regards,\nJane Doe\nSam Reed\nsam@agency.example',
    ].join('\n\n') + '\n');
    expect(wordCount(letter)).toBeLessThan(250);
  });

  it('leaves the greeting for the writer to fill in, and does without a genre', () => {
    const letter = queryLetter({ ...DETAILS, genre: '', comparables: '', bio: '', representation: '' }, ' ', 90);
    expect(letter.startsWith('Dear [Name],\n\nI’m looking for representation for The Harbour Light, a script of 90 pages.')).toBe(true);
    expect(letter.endsWith('Best regards,\nJane Doe\njane@example.com\n')).toBe(true);
  });

  it('counts words, not punctuation', () => {
    expect(wordCount('Dear Ms Reyes, — I’m 1 writer.')).toBe(6);
  });
});

describe('files', () => {
  it('names the script after its writer, unless anonymous, and the package after its recipient', () => {
    expect(packageFileNames(DETAILS, { anonymous: false, recipient: 'Bright Lane: Pictures' })).toEqual({
      zip: 'The Harbour Light - Submission Package - Bright Lane Pictures.zip',
      script: 'The Harbour Light - Jane Doe.pdf',
      onePager: 'The Harbour Light - One-Page Summary.pdf',
      letter: 'The Harbour Light - Query Letter.txt',
      resume: 'Jane Doe - Production Resume.pdf',
      synopsis: 'The Harbour Light - Jane Doe - Synopsis.pdf',
    });
    expect(packageFileNames({ ...DETAILS, author: '' }, { anonymous: false, recipient: '' }).script).toBe('The Harbour Light.pdf');
    expect(packageFileNames(DETAILS, { anonymous: true, recipient: '' })).toMatchObject({
      zip: 'The Harbour Light - Submission Package.zip',
      script: 'The Harbour Light.pdf',
    });
  });

  it('puts every chosen file in the ZIP', async () => {
    const data = await packageZip([{ name: 'a.txt', data: 'Dear Ms Reyes' }, { name: 'b.pdf', data: new Uint8Array([37, 80, 68, 70]) }]);
    const zip = await JSZip.loadAsync(data);
    expect(Object.keys(zip.files).sort()).toEqual(['a.txt', 'b.pdf']);
    expect(await zip.file('a.txt')!.async('string')).toBe('Dear Ms Reyes');
  });

  it('logs the package on the project', () => {
    expect(submissionLogEntry(' Bright Lane ', ['a.pdf', 'b.txt'], new Date(2026, 11, 5), 'id1')).toEqual({
      id: 'id1', date: '2026-12-05', submitted_to: 'Bright Lane', type: 'Query package', status: 'Prepared', notes: 'Files: a.pdf, b.txt',
    });
  });
});

describe('the project', () => {
  const current = {
    ...PROPS, author: 'J. Doe', contact: 'old@example.com', director: 'Kim Lee',
    submissions: [{ id: 's0', date: '2026-11-01', submitted_to: 'Earlier', type: '', status: '', notes: '' }],
  } as ProjectProperties;
  const entry = submissionLogEntry('Bright Lane', ['a.pdf'], new Date(2026, 11, 5), 's1');

  it('keeps the writer’s details and logs the package, leaving everything else as it was', () => {
    const next = packageProjectProperties(current, DETAILS, true, entry);
    expect(next).toMatchObject({ author: 'Jane Doe', contact: 'jane@example.com', director: 'Kim Lee', agent_name: 'Sam Reed' });
    expect(next.submissions.map((s) => s.id)).toEqual(['s0', 's1']);
  });

  it('changes nothing it was not asked to', () => {
    expect(packageProjectProperties(current, DETAILS, false, null)).toEqual(current);
  });
});

describe('a blind read, second review', () => {
  const NAMES = writerNames({ author: 'Jane Doe', contact: 'jane@example.com\n555 0100' });
  const lineCountOf = (doc: JSONContent) => (doc.content ?? []).filter((n) => n.type === 'titlePage' || n.type === 'screenplayImage')
    .reduce((sum, n) => sum + (n.type === 'screenplayImage' ? Number(n.attrs?.heightLines) : jsonBlockText(n).split('\n').length), 0);

  it('blanks every line that names the writer, not only the writer’s own fields', () => {
    const page = buildTitlePageBlocks({ ...TITLE_PAGE, tpBasedOn: 'Based on the novel by Jane Doe', tpNotes: 'A Jane Doe Production' }, DEFAULT_PAGE_LAYOUT) as JSONContent[];
    const doc = submissionScript({ type: 'doc', content: [...page, ...body] }, { anonymous: true, contact: null, writerNames: NAMES }, DEFAULT_PAGE_LAYOUT);
    expect(pageText(doc)).not.toMatch(/jane|555 0100/i);
    expect(pageText(doc)).toContain('Second draft');
    expect(lineCountOf(doc)).toBe(lineCountOf({ content: page }));
    const title = doc.content?.find((n) => n.attrs?.field === 'title');
    expect(title?.attrs).not.toHaveProperty('tpNotes');
    expect(title?.attrs).not.toHaveProperty('tpBasedOn');
  });

  it('looks for the writer as the title page names them, whatever the package details say', () => {
    const page = buildTitlePageBlocks({ ...TITLE_PAGE, tpNotes: 'Jane Doe\njane@example.com' }, DEFAULT_PAGE_LAYOUT) as JSONContent[];
    // The details were changed in the dialog (a pen name), so they no longer name Jane Doe.
    const penName = writerNames({ author: 'J. D. Harbour', contact: '' });
    const doc = submissionScript({ type: 'doc', content: [...page, ...body] }, { anonymous: true, contact: null, writerNames: penName }, DEFAULT_PAGE_LAYOUT);
    expect(pageText(doc)).not.toMatch(/jane/i);
  });

  it('keeps a source that names someone else', () => {
    const page = buildTitlePageBlocks({ ...TITLE_PAGE, tpBasedOn: 'Based on the novel by Ann Lee' }, DEFAULT_PAGE_LAYOUT) as JSONContent[];
    const doc = submissionScript({ type: 'doc', content: [...page, ...body] }, { anonymous: true, contact: null, writerNames: NAMES }, DEFAULT_PAGE_LAYOUT);
    expect(pageText(doc)).toContain('Based on the novel by Ann Lee');
  });

  it('blanks a line typed on a designed page that names the writer', () => {
    const line = (field: string, text: string): JSONContent => ({ type: 'titlePage', attrs: { field, tpCustom: true }, content: [{ type: 'text', text }] });
    const designed: JSONContent = { type: 'doc', content: [line('title', 'NIGHT SWIM'), line('blank', 'A jane doe production'), line('blank', 'Draft for the fellowship'), ...body] };
    const doc = submissionScript(designed, { anonymous: true, contact: null, writerNames: NAMES }, DEFAULT_PAGE_LAYOUT);
    expect(pageText(doc)).toBe('NIGHT SWIM\nDraft for the fellowship');
    // What is left beyond the title is for the writer to check.
    expect(titlePageOwnLines(doc)).toBe(1);
  });

  it('gives the summary the script’s page without its header and footer', () => {
    const layout = { ...DEFAULT_PAGE_LAYOUT, headerContent: { left: 'Jane Doe', center: '', right: '{page}.' }, footerContent: { left: '', center: 'Draft', right: '' } };
    const summary = summaryLayout(layout);
    expect(summary.headerContent).toEqual({ left: '', center: '', right: '' });
    expect(summary.footerContent).toEqual({ left: '', center: '', right: '' });
    expect(summary.pageHeight).toBe(layout.pageHeight);
    expect(layoutHasOwnText(summary)).toBe(false);
  });

  it('makes room for the representative’s contact below a title page picture by its real height', () => {
    const page = buildTitlePageBlocks({ tpTitle: 'NIGHT SWIM', tpWrittenBy: 'Jane Doe' }, DEFAULT_PAGE_LAYOUT) as JSONContent[];
    const image: JSONContent = { type: 'screenplayImage', attrs: { heightLines: 20 } };
    const withImage = [...page, image];
    const doc = submissionScript({ type: 'doc', content: [...withImage, ...body] }, { anonymous: false, contact: 'Sam Reed' }, DEFAULT_PAGE_LAYOUT);
    const before = lineCountOf({ content: withImage });
    // The contact goes below the picture and still on the page: the blank lines before it count the picture's 20 lines.
    const all = lineCountOf(doc);
    expect(all).toBeGreaterThan(before);
    expect(all).toBe(titlePageLines(DEFAULT_PAGE_LAYOUT).pageLines);
  });
});
