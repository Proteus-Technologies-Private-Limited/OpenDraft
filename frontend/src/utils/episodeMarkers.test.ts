import { describe, it, expect } from 'vitest';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { Slice } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import { testSchema, block, doc } from '../test/screenplaySchema';
import { createEpisodeMarkersPlugin } from '../editor/extensions/EpisodeMarkers';
import { STAGE_PLAY_TEMPLATE } from '../stores/templates/stagePlayTemplate';
import { VERTICAL_SERIES_ID, VERTICAL_SERIES_TEMPLATE } from '../stores/templates/verticalSeriesTemplate';
import {
  collectEpisodes, hookTargetAt, isEpisodeFormat, listEpisodeMarkers, paywallTargetAt, toggleHook, togglePaywall,
} from './episodeMarkers';
import { episodesReport } from './episodesReport';
import { reportsFor, type ReportInput } from './scriptReports';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';

const marked = (type: string, text: string, episodeMarker: string) => ({ ...block(type, text), attrs: { episodeMarker } });
const script = (...blocks: Parameters<typeof doc>) => testSchema.nodeFromJSON(doc(...blocks));

function state(...blocks: Parameters<typeof doc>) {
  return EditorState.create({ schema: testSchema, doc: script(...blocks), plugins: [createEpisodeMarkersPlugin()] });
}
const markers = (s: EditorState) => listEpisodeMarkers(s.doc).map((m) => [m.marker, s.doc.nodeAt(m.pos)!.textContent]);
const posOf = (s: EditorState, text: string) => {
  let at = -1;
  s.doc.descendants((node, pos) => { if (at < 0 && node.isTextblock && node.textContent === text) at = pos + 1; });
  return at;
};

const threeEpisodes = () => state(
  block('newAct', 'EPISODE 1'), block('action', 'She opens the letter.'),
  block('newAct', 'EPISODE 2'), block('action', 'He is alive.'),
  block('newAct', 'EPISODE 3'), block('action', 'The door locks.'),
);

describe('episode markers', () => {
  it('marks a line as a hook and takes it off again', () => {
    let s = threeEpisodes();
    const at = posOf(s, 'He is alive.');
    s = s.apply(toggleHook(s.tr, hookTargetAt(s.doc, at)!));
    expect(markers(s)).toEqual([['hook', 'He is alive.']]);
    s = s.apply(toggleHook(s.tr, hookTargetAt(s.doc, at)!));
    expect(markers(s)).toEqual([]);
  });

  it('puts the paywall on the heading of the episode the cursor is in, and only on one', () => {
    let s = threeEpisodes();
    s = s.apply(togglePaywall(s.tr, paywallTargetAt(s.doc, posOf(s, 'He is alive.'))!));
    expect(markers(s)).toEqual([['paywall', 'EPISODE 2']]);
    s = s.apply(togglePaywall(s.tr, paywallTargetAt(s.doc, posOf(s, 'The door locks.'))!));
    expect(markers(s)).toEqual([['paywall', 'EPISODE 3']]);
    s = s.apply(togglePaywall(s.tr, paywallTargetAt(s.doc, posOf(s, 'EPISODE 3'))!));
    expect(markers(s)).toEqual([]);
  });

  it('has no paywall target before the first episode and no hook on an episode heading', () => {
    const s = state(block('action', 'Teaser.'), block('newAct', 'EPISODE 1'));
    expect(paywallTargetAt(s.doc, 2)).toBeNull();
    expect(hookTargetAt(s.doc, posOf(s, 'EPISODE 1'))).toBeNull();
  });

  it('keeps one marker when a marked line is split, whichever end', () => {
    for (const [offset, left] of [[4, 'She '], [0, 'She opens.']] as const) {
      let s = state(marked('action', 'She opens.', 'hook'));
      s = s.apply(s.tr.split(1 + offset));
      expect(markers(s)).toEqual([['hook', left]]);
    }
  });

  it('lets the writer mark two lines in a row', () => {
    let s = state(marked('action', 'One.', 'hook'), block('action', 'Two.'));
    s = s.apply(toggleHook(s.tr, hookTargetAt(s.doc, posOf(s, 'Two.'))!));
    expect(markers(s)).toHaveLength(2);
  });

  it('pastes a copied episode without a second paywall, and a cut one with it', () => {
    const episode = script(marked('newAct', 'EPISODE 2', 'paywall'), marked('action', 'Hook.', 'hook'));
    const paste = (s: EditorState) => {
      const plugin = s.plugins[0];
      const slice = plugin.props.transformPasted!.call(plugin, new Slice(episode.content, 0, 0), { state: s } as EditorView, false);
      return listEpisodeMarkers(testSchema.nodes.doc.create(null, slice.content)).map((m) => m.marker);
    };
    expect(paste(state(marked('newAct', 'EPISODE 2', 'paywall')))).toEqual(['hook']);
    expect(paste(threeEpisodes())).toEqual(['paywall', 'hook']);
  });

  it('starts a new line without the marker when Enter is pressed at the end', () => {
    const attr = testSchema.nodes.action.spec.attrs?.episodeMarker;
    expect(attr?.default).toBeNull();
    let s = state(marked('action', 'She opens.', 'hook'));
    s = s.apply(s.tr.setSelection(TextSelection.atEnd(s.doc)));
    s = s.apply(s.tr.split(s.selection.from));
    expect(markers(s)).toEqual([['hook', 'She opens.']]);
  });

  it('is offered for Vertical Series and a copy of it, not other formats with acts', () => {
    expect(isEpisodeFormat(VERTICAL_SERIES_TEMPLATE)).toBe(true);
    expect(isEpisodeFormat({ ...VERTICAL_SERIES_TEMPLATE, id: 'mine' })).toBe(true);
    expect(isEpisodeFormat(STAGE_PLAY_TEMPLATE)).toBe(false);
  });
});

describe('episodes report', () => {
  const input = (...blocks: Parameters<typeof doc>): ReportInput => ({
    doc: doc(...blocks), characterProfiles: [], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS,
  });

  it('lists each episode with its hooks, when they land and which side of the paywall it is on', () => {
    const report = episodesReport(input(
      block('newAct', 'EPISODE 1'), marked('action', 'She opens the letter.', 'hook'),
      block('action', 'A long walk.'), marked('action', 'He is alive.', 'hook'),
      block('newAct', 'EPISODE 2'), block('action', 'Nothing.'),
      marked('newAct', 'EPISODE 3', 'paywall'), marked('dialogue', 'Run.', 'hook'),
    ));
    expect(report.rows.map((r) => [r[0], r[1], r[4]])).toEqual([
      ['1', 'EPISODE 1', 'Free'], ['2', 'EPISODE 2', 'Free'], ['3', 'EPISODE 3', 'Paid'],
    ]);
    expect(report.rows[0][3]).toMatch(/^0:0\d She opens the letter\. · 0:0\d He is alive\.$/);
    expect(report.rows[1][3]).toBe('No hook marked');
    expect(report.summary).toBe('Episodes: 3 · Without a hook: 1 · Free before the paywall: 2');
  });

  it('times a hook from the start of its own episode', () => {
    const filler = Array.from({ length: 30 }, () => block('action', 'Something happens here.'));
    const episodes = collectEpisodes(doc(
      block('newAct', 'EPISODE 1'), ...filler, block('newAct', 'EPISODE 2'), marked('action', 'Bang.', 'hook'),
    ), DEFAULT_TIMING_OPTIONS);
    expect(episodes[0].seconds).toBeGreaterThan(30);
    expect(episodes[1].hooks[0].atSeconds).toBeLessThan(6);
  });

  it('finds a hook in dual dialogue and one before the first episode', () => {
    const report = episodesReport(input(
      marked('action', 'Teaser.', 'hook'),
      block('newAct', 'EPISODE 1'),
      { type: 'dualDialogue', content: [
        { type: 'dualDialogueColumn', content: [block('character', 'A'), marked('dialogue', 'Now!', 'hook')] },
        { type: 'dualDialogueColumn', content: [block('character', 'B'), block('dialogue', 'No!')] },
      ] },
    ));
    expect(report.rows.map((r) => [r[0], r[1], r[4]])).toEqual([['', 'Before the first episode', ''], ['1', 'EPISODE 1', '']]);
    expect(report.rows[1][3]).toContain('Now!');
    expect(report.summary).toContain('No paywall marked');
  });

  it('is listed for Vertical Series and for a script with markers', () => {
    const ids = (d: ReturnType<typeof doc>, template: string) => reportsFor(d, template).map((r) => r.id);
    expect(ids(doc(block('action', 'x')), VERTICAL_SERIES_ID)).toContain('episodes');
    expect(ids(doc(marked('action', 'x', 'hook')), 'mine')).toContain('episodes');
    expect(ids(doc(block('newAct', 'ACT ONE')), '__one_hour_drama__')).not.toContain('episodes');
    const copy = { ...VERTICAL_SERIES_TEMPLATE, id: 'my-copy' };
    expect(reportsFor(doc(block('action', 'x')), copy).map((r) => r.id)).toContain('episodes');
  });
});
