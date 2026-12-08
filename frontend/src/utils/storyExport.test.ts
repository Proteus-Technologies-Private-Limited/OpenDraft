/**
 * File → Export → Outline… and Beat Board…: the parts the writer picks from,
 * and the Markdown and printable document made of them.
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import type { BeatColumn, BeatInfo } from '../stores/editorStore';
import {
  beatBoardParts, markdownText, numberedScenes, outlineGroupings, outlineParts, storyDocument, storyMarkdown,
  type StoryBlock,
} from './storyExport';

const text = (s: string) => (s ? [{ type: 'text', text: s }] : []);
const scene = (heading: string, attrs: Record<string, unknown> = {}): JSONContent => ({ type: 'sceneHeading', attrs, content: text(heading) });
const action = (s: string): JSONContent => ({ type: 'action', content: text(s) });
const act = (actNumber: number, customName = ''): JSONContent => ({ type: 'newAct', attrs: { actNumber, customName }, content: [] });
const section = (title: string, level = 1, synopsis = ''): JSONContent => ({ type: 'section', attrs: { level, synopsis }, content: text(title) });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

const SCRIPT = doc(
  scene('EXT. HARBOUR - DAWN', { synopsis: 'Maya finds the boat.' }),
  act(1),
  scene('INT. LIGHTHOUSE - DAY', { sequenceId: 'q1', sequenceName: 'The Climb' }),
  action('She climbs.'),
  scene('', {}),
  scene('INT. LAMP ROOM - DAY', { sequenceId: 'q1', sequenceName: 'The Climb', sceneNumber: '3A' }),
  act(2, 'THE STORM'),
  scene('EXT. CLIFF - NIGHT', { synopsis: 'The lamp\ngoes out.' }),
);

const scenesOf = (blocks: StoryBlock[]) => blocks.flatMap((b) => (b.type === 'scene' ? [b] : []));

describe('outline', () => {
  it('offers the groupings the script has', () => {
    expect(outlineGroupings(SCRIPT)).toEqual(['acts', 'scenes']);
    expect(outlineGroupings(doc(section('Setup'), scene('INT. A - DAY')))).toEqual(['sections', 'scenes']);
    expect(outlineGroupings(doc(scene('INT. A - DAY')))).toEqual(['scenes']);
  });

  it('lists scenes by act, with their numbers, sequences and synopses', () => {
    const parts = outlineParts(SCRIPT, 'acts');
    expect(parts.map((p) => p.label)).toEqual(['Before Act One', 'ACT ONE', 'THE STORM']);
    expect(parts[0].blocks).toEqual([
      { type: 'heading', level: 1, text: 'Before Act One' },
      { type: 'scene', number: '1', heading: 'EXT. HARBOUR - DAWN', synopsis: 'Maya finds the boat.', sceneIndex: 0 },
    ]);
    expect(parts[1].blocks).toEqual([
      { type: 'heading', level: 1, text: 'ACT ONE' },
      { type: 'heading', level: 2, text: 'The Climb' },
      { type: 'scene', number: '2', heading: 'INT. LIGHTHOUSE - DAY', synopsis: '', sceneIndex: 1 },
      // The empty heading is left out, and the number the script locked is kept.
      { type: 'scene', number: '3A', heading: 'INT. LAMP ROOM - DAY', synopsis: '', sceneIndex: 3 },
    ]);
    expect(scenesOf(parts[2].blocks)).toEqual([
      { type: 'scene', number: '5', heading: 'EXT. CLIFF - NIGHT', synopsis: 'The lamp goes out.', sceneIndex: 4 },
    ]);
  });

  it('lists scenes by section, nested, each scene once, with scenes before any section first', () => {
    const script = doc(
      scene('INT. PROLOGUE - DAY'),
      section('Setup', 1, 'Who Maya is.'),
      scene('INT. A - DAY'),
      section('Inciting incident', 2),
      scene('INT. B - DAY'),
      section('Confrontation'),
      scene('INT. C - DAY'),
    );
    const parts = outlineParts(script, 'sections');
    expect(parts.map((p) => p.label)).toEqual(['Before the first section', 'Setup', 'Confrontation']);
    expect(parts[1].blocks).toEqual([
      { type: 'heading', level: 1, text: 'Setup' },
      { type: 'text', text: 'Who Maya is.' },
      { type: 'scene', number: '2', heading: 'INT. A - DAY', synopsis: '', sceneIndex: 1 },
      { type: 'heading', level: 2, text: 'Inciting incident' },
      { type: 'scene', number: '3', heading: 'INT. B - DAY', synopsis: '', sceneIndex: 2 },
    ]);
    const all = parts.flatMap((p) => scenesOf(p.blocks));
    expect(all.map((s) => s.number)).toEqual(['1', '2', '3', '4']);
  });

  it('lists every scene in order without groups', () => {
    const [part] = outlineParts(SCRIPT, 'scenes');
    expect(scenesOf(part.blocks).map((b) => b.number)).toEqual(['1', '2', '3A', '5']);
  });
});

describe('beat board', () => {
  const column = (id: string, title: string, position: number): BeatColumn => ({ id, title, position, width: 0 });
  const beat = (id: string, columnId: string, position: number, extra: Partial<BeatInfo> = {}): BeatInfo => ({
    id, title: `Beat ${id}`, description: '', columnId, position, color: '', imageUrl: '',
    cardWidth: 0, cardHeight: 0, x: 0, y: 0, imageHeight: 0, ...extra,
  });

  it('follows the board: columns by position, cards by position, linked scenes by number', () => {
    const script = doc(scene('INT. A - DAY', { sceneUid: 'u1' }), scene('INT. B - DAY', { sceneUid: 'u2', sceneNumber: '2A' }));
    const parts = beatBoardParts(
      [column('c2', 'Act Two', 1), column('c1', 'Act One', 0)],
      [
        beat('b', 'c1', 1, { description: 'She leaves.', sceneIds: ['u2', 'gone'] }),
        beat('a', 'c1', 0, { title: '  Opening  ', sceneIds: ['u1'] }),
        beat('c', 'c2', 0),
      ],
      numberedScenes(script),
    );
    expect(parts.map((p) => p.label)).toEqual(['Act One', 'Act Two']);
    expect(parts[0].blocks).toEqual([
      { type: 'heading', level: 1, text: 'Act One' },
      { type: 'beat', title: 'Opening', description: '', scenes: ['1'] },
      { type: 'beat', title: 'Beat b', description: 'She leaves.', scenes: ['2A', 'missing scene'] },
    ]);
    expect(parts[1].blocks).toHaveLength(2);
  });

  it('names a copied scene id by the first scene that has it', () => {
    const script = doc(scene('INT. A - DAY', { sceneUid: 'u1' }), scene('INT. A COPY - DAY', { sceneUid: 'u1' }));
    expect(numberedScenes(script)).toEqual([{ uid: 'u1', number: '1' }, { uid: null, number: '2' }]);
  });
});

describe('Markdown', () => {
  it('keeps what the writer typed from turning into markup', () => {
    expect(markdownText('# not a heading')).toBe('\\# not a heading');
    expect(markdownText('1. not a list')).toBe('1\\. not a list');
    expect(markdownText('- not a bullet')).toBe('\\- not a bullet');
    expect(markdownText('*stars* and _lines_ and <b>')).toBe('\\*stars\\* and \\_lines\\_ and \\<b\\>');
    expect(markdownText('INT. HOUSE - DAY')).toBe('INT. HOUSE - DAY');
  });

  it('writes the outline under its title, with headings by level', () => {
    const md = storyMarkdown('Harbour: Outline', outlineParts(SCRIPT, 'acts').slice(1, 3));
    expect(md).toBe([
      '# Harbour: Outline',
      '## ACT ONE',
      '### The Climb',
      '**2.** INT. LIGHTHOUSE - DAY',
      '**3A.** INT. LAMP ROOM - DAY',
      '## THE STORM',
      '**5.** EXT. CLIFF - NIGHT  \nThe lamp goes out.',
    ].join('\n\n') + '\n');
  });

  it('writes beats with their description and linked scenes', () => {
    const md = storyMarkdown('Board', [{
      key: 'c', label: 'Act One',
      blocks: [
        { type: 'heading', level: 1, text: 'Act One' },
        { type: 'beat', title: 'Opening', description: 'Line one\nLine two', scenes: ['1', '2A'] },
        { type: 'beat', title: '', description: '', scenes: [] },
      ],
    }]);
    expect(md).toBe([
      '# Board',
      '## Act One',
      '**Opening**  \nLine one  \nLine two  \n*Scenes: 1, 2A*',
      '**Untitled beat**',
    ].join('\n\n') + '\n');
  });
});

describe('printable document', () => {
  it('is General lines, with typed line breaks kept as breaks', () => {
    const printed = storyDocument('Board', [{
      key: 'c', label: 'Act One',
      blocks: [
        { type: 'heading', level: 1, text: 'Act One' },
        { type: 'beat', title: 'Opening', description: 'Line one\nLine two', scenes: ['1'] },
      ],
    }]);
    expect(printed.content?.every((node) => node.type === 'general')).toBe(true);
    expect(printed.content?.[0].content).toEqual([{ type: 'text', text: 'BOARD', marks: [{ type: 'bold' }] }]);
    expect(printed.content).toContainEqual({
      type: 'general',
      content: [{ type: 'text', text: 'Line one' }, { type: 'hardBreak' }, { type: 'text', text: 'Line two' }],
    });
    expect(printed.content).toContainEqual({
      type: 'general',
      content: [{ type: 'text', text: 'Scenes: 1', marks: [{ type: 'italic' }] }],
    });
  });
});
