import { describe, it, expect } from 'vitest';
import { testSchema, block, doc } from '../test/screenplaySchema';
import { outlineBlocks, pagesCovered } from './parallelOutline';

const script = (...content: Parameters<typeof doc>) => testSchema.nodeFromJSON(doc(...content));

describe('outlineBlocks', () => {
  it('runs each card from its heading to the block before the next one', () => {
    const blocks = outlineBlocks(script(
      block('action', 'FADE IN:'),
      block('sceneHeading', 'INT. A'),
      block('action', 'One.'),
      block('action', 'Two.'),
      block('sceneHeading', 'INT. B'),
    ));
    expect(blocks.map((b) => [b.kind, b.index, b.label, b.firstNode, b.lastNode])).toEqual([
      ['scene', 0, 'INT. A', 1, 3],
      ['scene', 1, 'INT. B', 4, 4],
    ]);
  });

  it('gives an act break a card of its own, so the scene before it stops there', () => {
    const blocks = outlineBlocks(script(
      block('sceneHeading', 'INT. A'),
      block('action', 'One.'),
      block('newAct', 'ACT TWO'),
      block('sceneHeading', 'INT. B'),
    ));
    expect(blocks.map((b) => [b.kind, b.label, b.firstNode, b.lastNode])).toEqual([
      ['scene', 'INT. A', 0, 1],
      ['act', 'ACT TWO', 2, 2],
      ['scene', 'INT. B', 3, 3],
    ]);
  });

  it('has no cards for a script with no scenes', () => {
    expect(outlineBlocks(script(block('action', 'Notes.')))).toEqual([]);
  });
});

describe('pagesCovered', () => {
  const starts = [{ top: 1000, pageNumber: 2 }, { top: 2000, pageNumber: 3 }, { top: 3000, pageNumber: 4 }];

  it('is page 1 before the first break', () => {
    expect(pagesCovered(100, 900, starts)).toEqual([1, 1]);
    expect(pagesCovered(100, 900, [])).toEqual([1, 1]);
  });

  it('spans every page a scene runs onto', () => {
    expect(pagesCovered(500, 2500, starts)).toEqual([1, 3]);
  });

  it('leaves out a page the scene only reaches the edge of', () => {
    expect(pagesCovered(500, 1000, starts)).toEqual([1, 1]);
    expect(pagesCovered(1100, 2000.3, starts)).toEqual([2, 2]);
  });

  it('starts on the new page when a scene opens it', () => {
    expect(pagesCovered(1000, 1500, starts)).toEqual([2, 2]);
  });

  it('counts from the script, not the title page', () => {
    const titled = [{ top: 1000, pageNumber: 1 }, { top: 2000, pageNumber: 2 }];
    expect(pagesCovered(1200, 2400, titled)).toEqual([1, 2]);
  });
});
