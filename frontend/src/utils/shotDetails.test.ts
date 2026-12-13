/**
 * A shot's camera details (utils/shotDetails): how they are read and kept on
 * the shot node, and what the Shot List report makes of them and of the
 * shot's storyboard frames.
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { shotListReport } from './continuityReports';
import type { ReportInput } from './scriptReports';
import {
  readShotDetails, shotDetailsAttr, withShotDetail, shotChoiceLabel, formatSetup,
} from './shotDetails';
import { testSchema } from '../test/screenplaySchema';

const shot = (text: string, attrs: Record<string, unknown> = {}): JSONContent => ({ type: 'shot', attrs, content: [{ type: 'text', text }] });
const input = (content: JSONContent[]): ReportInput => ({
  doc: { type: 'doc', content },
  characterProfiles: [], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS,
});
const heading: JSONContent = { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. LAB - NIGHT' }] };

describe('shot details', () => {
  it('keeps what is valid and drops what is not', () => {
    expect(readShotDetails({ size: ' CU ', angle: 'low', movement: '', lens: '35mm', setup: 44.6, extra: 1 }))
      .toEqual({ size: 'CU', angle: 'low', lens: '35mm', setup: 45 });
    expect(readShotDetails('{"size":"MS"}')).toEqual({ size: 'MS' });
    expect(readShotDetails('not json')).toEqual({});
    expect(readShotDetails({ setup: -5 })).toEqual({});
    expect(readShotDetails({ setup: 99999 }).setup).toBe(1440);
  });

  it('stores nothing for no details, and an emptied field is removed', () => {
    expect(shotDetailsAttr({})).toBeNull();
    expect(withShotDetail({ size: 'CU', lens: '50mm' }, 'lens', '')).toEqual({ size: 'CU' });
  });

  it('names sizes, angles and movements, and shows an unknown id as it is', () => {
    expect(shotChoiceLabel('size', 'CU')).toBe('CU – Close-up');
    expect(shotChoiceLabel('movement', 'dolly')).toBe('Dolly');
    expect(shotChoiceLabel('angle', 'worm')).toBe('worm');
    expect(formatSetup(45)).toBe('45 min');
    expect(formatSetup(120)).toBe('2 h');
    expect(formatSetup(90)).toBe('1 h 30 min');
  });

  it('are kept on the shot node', () => {
    const node = testSchema.nodeFromJSON(shot('CLOSE ON MAYA', { shotDetails: { size: 'CU' } }));
    expect(readShotDetails(node.attrs.shotDetails)).toEqual({ size: 'CU' });
  });
});

describe('the Shot List report', () => {
  it('reads as it always did when no shot records camera details or a storyboard frame', () => {
    const table = shotListReport(input([heading, shot('CLOSE ON A DIAL')]));
    expect(table.columns).toHaveLength(5);
    expect(table.rows).toEqual([['1', 1, 'CLOSE ON A DIAL', '', '']]);
    expect(table.rowImages).toBeUndefined();
    expect(table.summary).toBe('1 shot · 1 scene');
  });

  it('adds the camera columns, the total setup time and each shot’s first storyboard frame', () => {
    const table = shotListReport(input([
      heading,
      shot('CLOSE ON A DIAL', { shotDetails: { size: 'CU', angle: 'high', movement: 'static', lens: '100mm', setup: 30 } }),
      shot('WIDE: THE LAB', { shotDetails: { size: 'LS', setup: 60 }, storyboard: [
        { id: 'f1', assetId: 'a2', projectId: 'p1', filename: 'a2.png', caption: '' },
        { id: 'f2', assetId: 'a3', projectId: 'p1', filename: 'a3.png', caption: '' },
      ] }),
    ]));
    expect(table.columns.slice(2, 7)).toEqual(['Size', 'Angle', 'Movement', 'Lens', 'Setup']);
    expect(table.rows).toEqual([
      ['1', 1, 'CU – Close-up', 'High angle', 'Static', '100mm', '30 min', 'CLOSE ON A DIAL', '', ''],
      ['1', 2, 'LS – Long / wide shot', '', '', '', '1 h', 'WIDE: THE LAB', '', ''],
    ]);
    expect(table.summary).toBe('2 shots · 1 scene · 1 h 30 min setup');
    expect(table.rowImages?.[0]).toBeNull();
    expect(table.rowImages?.[1]).toContain('a2');
    expect(table.repeatColumns).toBe(2);
  });
});
