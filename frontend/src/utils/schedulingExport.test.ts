/**
 * The Scheduling Export (.sex) file: the bytes Movie Magic Screenwriter writes
 * for the same scenes, tags by category, and text in Mac Roman.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

const { schedulingExport, toMacRoman } = await import('./schedulingExport');
const { DEFAULT_TIMING_OPTIONS } = await import('./scriptTiming');
const { DEFAULT_TAG_CATEGORIES } = await import('../stores/editorStore');

const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, ...(attrs ? { attrs } : {}), content: text ? [{ type: 'text', text }] : [] });
const tagged = (text: string, tagId: string): JSONContent => ({ type: 'text', text, marks: [{ type: 'productionTag', attrs: { tagId } }] });
const tag = (id: string, categoryId: string, name: string) => ({ id, categoryId, name, text: name, notes: '', sceneId: null, elementType: 'action' });
const action = (...content: JSONContent[]): JSONContent => ({ type: 'action', content });
const input = (content: JSONContent[], tags: unknown[] = [], tagCategories = DEFAULT_TAG_CATEGORIES) => ({
  doc: { type: 'doc', content } as JSONContent, characterProfiles: [], tags: tags as never, tagCategories, timing: DEFAULT_TIMING_OPTIONS,
});

/** Read the file back by its record lengths, which is how a wrong length shows. */
function records(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe('SSI*');
  const out: Array<{ kind: number; scene: number; data: Uint8Array }> = [];
  let at = 4;
  while (at < bytes.length) {
    expect(view.getUint16(at)).toBe(0x23);
    const length = view.getUint32(at + 2);
    out.push({ kind: view.getUint16(at + 6), scene: view.getUint16(at + 8), data: bytes.subarray(at + 10, at + 6 + length) });
    at += 6 + length;
  }
  expect(at).toBe(bytes.length);
  return out;
}
const ascii = (data: Uint8Array) => String.fromCharCode(...data);
function read(bytes: Uint8Array) {
  const all = records(bytes);
  const categories = ascii(all[0].data).split('\0').slice(0, -1);
  return {
    categories,
    headings: all.filter((r) => r.kind === 1).map((r) => ascii(r.data)),
    eighths: all.filter((r) => r.kind === 3).map((r) => new DataView(r.data.buffer, r.data.byteOffset, 4).getUint32(0)),
    elements: all.filter((r) => r.kind === 2).map((r) => [r.scene, categories[(r.data[0] << 8) | r.data[1]], ascii(r.data.subarray(2))]),
  };
}

describe('the scheduling export', () => {
  it('writes the bytes Screenwriter writes for the same scenes', () => {
    // Screenwriterv6-02.sex, from github.com/thorsted/PRONOM_Research: 362 bytes, two scenes, one speaker.
    const sample = Uint8Array.from(atob(
      'U1NJKgAjAAAA4gAAAABDYXN0IE1lbWJlcnMARXh0cmFzAFN0dW50cwBWZWhpY2xlcwBQcm9wcwBTcGVjaWFsIEVmZmVjdHMAQ29zdHVtZXMATW'
      + 'FrZXVwAExpdmVzdG9jawBBbmltYWwgSGFuZGxlcgBNdXNpYwBTb3VuZABTZXQgRHJlc3NpbmcAR3JlZW5lcnkAU3BlY2lhbCBFcXVpcG1lbnQA'
      + 'U2VjdXJpdHkAQWRkaXRpb25hbCBMYWJvcgBPcHRpY2FsIEZYAE1lY2hhbmljYWwgRlgATWlzY2VsbGFuZW91cwBOb3RlcwAAIwAAABsAAQABMQ'
      + 'kxCUVYVC4gU1BBQ0UgLSBOSUdIVAAAIwAAAAgAAwABAAAAAwAjAAAADgACAAEAAE1BVEhFU09OACMAAAAnAAEAAjIJMglJTlQuIEZPUkVOU0lD'
      + 'IExBQk9SQVRPUlkgLSBEQVkAACMAAAAIAAMAAgAAAAI='), (c) => c.charCodeAt(0));
    const line = (n: number) => Array.from({ length: n }, () => T('action', 'Dust.'));
    const { bytes } = schedulingExport(input([
      T('sceneHeading', 'EXT. SPACE - NIGHT'), ...line(7), T('character', 'MATHESON (V.O.)'), T('dialogue', 'We shall have it.'),
      T('sceneHeading', 'INT. FORENSIC LABORATORY - DAY'), ...line(5),
    ]), [1, 2]);
    expect(read(bytes).eighths).toEqual([3, 2]);
    expect(Array.from(bytes)).toEqual(Array.from(sample));
  });

  it('files each tagged element under its category, once a scene, adding categories the format lacks', () => {
    const custom = [...DEFAULT_TAG_CATEGORIES, { id: 'c1', name: 'Drones', color: '#000000', isBuiltIn: false }, { id: 'c2', name: 'notes', color: '#000000', isBuiltIn: false }];
    const { bytes, scenes } = schedulingExport(input([
      T('sceneHeading', 'INT. BARN - DAY', { sceneNumber: '12A', sceneDetails: { present: ['ELLEN'], costumes: {}, lookId: null, setting: '' } }),
      action(tagged('gun', 'g1'), T('x', ' ').content![0], tagged('Gun', 'g2'), tagged('horse', 'h'), tagged('drone', 'd'), tagged('kiss', 'k'), tagged('late', 'n')),
      T('sceneHeading', 'EXT. YARD - DAY'), action(tagged('gun', 'g1')),
    ], [tag('g1', 'props', 'Gun'), tag('g2', 'props', 'gun'), tag('h', 'animals', 'Horse'), tag('d', 'c1', 'Drone'), tag('k', 'intimacy', 'Kiss'), tag('n', 'c2', 'Late light')], custom), ['4', '4A']);
    const file = read(bytes);
    expect(scenes).toBe(2);
    expect(file.headings).toEqual(['12A\t4\tINT. BARN - DAY\0', '2\t4A\tEXT. YARD - DAY\0']);
    expect(file.elements).toEqual(expect.arrayContaining([
      [1, 'Cast Members', 'ELLEN'], [1, 'Livestock', 'Horse'], [1, 'Drones', 'Drone'], [1, 'Intimacy', 'Kiss'], [1, 'Notes', 'Late light'],
    ]));
    expect(file.elements.filter(([scene, category]) => scene === 1 && category === 'Props')).toHaveLength(1);
    expect(file.elements.filter(([scene]) => scene === 2)).toEqual([[2, 'Props', 'Gun']]);
    expect(file.categories).toHaveLength(23);
  });

  it('keeps each scene’s own page when an empty heading stands before it', () => {
    const { bytes } = schedulingExport(input([T('sceneHeading', ''), T('sceneHeading', 'EXT. QUAY - DAY')]), [1, 7]);
    expect(read(bytes).headings).toEqual(['1\t7\tEXT. QUAY - DAY\0']);
  });

  it('counts a long scene in eighths, past a page', () => {
    const { bytes } = schedulingExport(input([T('sceneHeading', 'EXT. QUAY - DAY'), ...Array.from({ length: 60 }, () => T('action', 'Fog.'))]), [1]);
    expect(read(bytes).eighths[0]).toBeGreaterThan(8);
  });

  it('gives an omitted scene no length', () => {
    const { bytes } = schedulingExport(input([T('sceneHeading', 'OMITTED', { omitted: true, sceneNumber: '4' }), T('sceneHeading', 'EXT. QUAY - DAY')]), [1, 1]);
    expect(read(bytes).eighths).toEqual([0, 1]);
  });

  it('writes no scenes for a script without any', () => {
    expect(schedulingExport(input([T('action', 'Fog.')]), []).scenes).toBe(0);
  });
});

describe('Mac Roman text', () => {
  it('keeps Western European letters and says nothing changed', () => {
    expect(toMacRoman('Ana’s CAFÉ')).toEqual({ bytes: [0x41, 0x6e, 0x61, 0xd5, 0x73, 0x20, 0x43, 0x41, 0x46, 0x83], changed: false });
  });
  it('simplifies letters outside it and says so', () => {
    expect(toMacRoman('Łukasz Dvořák').changed).toBe(true);
    expect(String.fromCharCode(...toMacRoman('Łuna Ř').bytes)).toBe('Luna R');
    expect(String.fromCharCode(...toMacRoman('Иван').bytes)).toBe('????');
  });
  it('keeps a tab or a line break from ending a field early', () => {
    expect(String.fromCharCode(...toMacRoman('A\tB\u0000C\nD').bytes)).toBe('A B C D');
  });
});
