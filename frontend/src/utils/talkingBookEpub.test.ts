import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { DOMParser } from '@xmldom/xmldom';
import { buildTalkingBook, clockValue, type TalkingBookChapter } from './talkingBookEpub';

const opts = {
  title: 'Harbour Lights', language: 'en', contentsLabel: 'Contents', summary: 'Text & audio.',
  identifier: 'urn:uuid:test', modified: new Date('2026-12-09T10:00:00.123Z'),
};

const audio = new Uint8Array([0xff, 0xf3, 1, 2, 3]);
const scene: TalkingBookChapter = {
  title: 'INT. KITCHEN - NIGHT',
  audio,
  duration: 6,
  lines: [
    { kind: 'sceneHeading', text: 'INT. KITCHEN - NIGHT', cue: null, begin: 0, end: 1.5 },
    { kind: 'action', text: 'Rain on the glass.', cue: null, begin: 2.4, end: 3 },
    { kind: 'dialogue', text: 'You came back.', cue: 'ANNA (O.S.)', begin: 3.4, end: 4.2 },
    { kind: 'dialogue', text: 'I <never> left.', cue: 'BEN', begin: 4.6, end: 5.6 },
  ],
};
const opening: TalkingBookChapter = {
  title: 'Harbour Lights', audio, duration: 2,
  lines: [{ kind: 'action', text: 'Black.', cue: null, begin: 0, end: 1 }],
};

const parse = (xml: string) => {
  const errors: string[] = [];
  const doc = new DOMParser({ onError: (level, msg) => { if (level !== 'warning') errors.push(msg); } }).parseFromString(xml, 'application/xml');
  expect(errors).toEqual([]);
  return doc;
};

describe('clockValue', () => {
  it('writes h:mm:ss.fff', () => {
    expect(clockValue(0)).toBe('0:00:00.000');
    expect(clockValue(62.5)).toBe('0:01:02.500');
    expect(clockValue(3725.0004)).toBe('1:02:05.000');
  });
});

describe('buildTalkingBook', () => {
  it('pairs every line with its stretch of the chapter audio, keeping the pause after it', async () => {
    const zip = await JSZip.loadAsync(await buildTalkingBook([opening, scene], opts));
    expect(Object.keys(zip.files)[0]).toBe('mimetype');
    const smil = await zip.file('OEBPS/chapter-2.smil')!.async('string');
    const pars = Array.from(parse(smil).getElementsByTagName('par'));
    expect(pars.map((p) => {
      const text = p.getElementsByTagName('text')[0];
      const a = p.getElementsByTagName('audio')[0];
      return [text.getAttribute('src'), a.getAttribute('src'), a.getAttribute('clipBegin'), a.getAttribute('clipEnd')];
    })).toEqual([
      ['chapter-2.xhtml#c2l1', 'audio/chapter-2.mp3', '0.000s', '2.400s'],
      ['chapter-2.xhtml#c2l2', 'audio/chapter-2.mp3', '2.400s', '3.400s'],
      ['chapter-2.xhtml#c2l3', 'audio/chapter-2.mp3', '3.400s', '4.600s'],
      ['chapter-2.xhtml#c2l4', 'audio/chapter-2.mp3', '4.600s', '6.000s'],
    ]);
    expect(await zip.file('OEBPS/audio/chapter-2.mp3')!.async('uint8array')).toEqual(audio);
  });

  it('gives every synced line an id on the page, and shows unread cues above their speeches', async () => {
    const zip = await JSZip.loadAsync(await buildTalkingBook([opening, scene], opts));
    const page = parse(await zip.file('OEBPS/chapter-2.xhtml')!.async('string'));
    for (const id of ['c2l1', 'c2l2', 'c2l3', 'c2l4']) expect(page.getElementById(id)).not.toBeNull();
    const ps = Array.from(page.getElementsByTagName('p')).map((p) => [p.getAttribute('class'), p.textContent]);
    expect(ps).toEqual([
      ['action', 'Rain on the glass.'],
      ['character', 'ANNA (O.S.)'],
      ['dialogue', 'You came back.'],
      ['character', 'BEN'],
      ['dialogue', 'I <never> left.'],
    ]);
    // The opening chapter had no scene heading read, so its title is a heading of its own.
    const first = await zip.file('OEBPS/chapter-1.xhtml')!.async('string');
    expect(first).toContain('<h1>Harbour Lights</h1>');
  });

  it('declares the overlays, their durations and the synchronised-audio accessibility feature', async () => {
    const zip = await JSZip.loadAsync(await buildTalkingBook([opening, scene], opts));
    const opf = parse(await zip.file('OEBPS/content.opf')!.async('string'));
    const items = Array.from(opf.getElementsByTagName('item'));
    const byId = (id: string) => items.find((i) => i.getAttribute('id') === id)!;
    expect(byId('c2').getAttribute('media-overlay')).toBe('mo2');
    expect(byId('mo2').getAttribute('media-type')).toBe('application/smil+xml');
    expect(byId('a2').getAttribute('media-type')).toBe('audio/mpeg');
    const metas = Array.from(opf.getElementsByTagName('meta')).map((m) => [m.getAttribute('property'), m.getAttribute('refines'), m.textContent]);
    expect(metas).toContainEqual(['media:duration', null, '0:00:08.000']);
    expect(metas).toContainEqual(['media:duration', '#mo2', '0:00:06.000']);
    expect(metas).toContainEqual(['media:active-class', null, '-epub-media-overlay-active']);
    expect(metas).toContainEqual(['schema:accessibilityFeature', null, 'synchronizedAudioText']);
    expect(metas).toContainEqual(['schema:accessibilitySummary', null, 'Text & audio.']);
    const css = await zip.file('OEBPS/style.css')!.async('string');
    expect(css).toContain('.-epub-media-overlay-active');
  });

  it('writes the reading direction on every page and the spine for a right-to-left script', async () => {
    const zip = await JSZip.loadAsync(await buildTalkingBook([opening], { ...opts, language: 'ar', direction: 'rtl' }));
    expect(await zip.file('OEBPS/chapter-1.xhtml')!.async('string')).toContain('xml:lang="ar" lang="ar" dir="rtl"');
    expect(await zip.file('OEBPS/nav.xhtml')!.async('string')).toContain('dir="rtl"');
    expect(await zip.file('OEBPS/content.opf')!.async('string')).toContain('<spine toc="ncx" page-progression-direction="rtl">');
  });
});
