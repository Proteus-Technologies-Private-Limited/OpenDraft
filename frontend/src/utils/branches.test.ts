/**
 * Choices, jumps and endings of an interactive script: the flow read from
 * them, its checks, playing it, and the destinations on the page and in files.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { EditorState, type Transaction } from '@tiptap/pm/state';
import { history, undo } from '@tiptap/pm/history';
import { block, doc, testSchema } from '../test/screenplaySchema';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { DEFAULT_PAGE_LAYOUT, useEditorStore } from '../stores/editorStore';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';
import { INTERACTIVE_ID, INTERACTIVE_TEMPLATE } from '../stores/templates/interactiveTemplate';
import { buildTemplateHints, computeBreaks, computeSceneLengths } from '../editor/pagination';
import { buildBranchDecorations } from '../editor/extensions/Branches';
import {
  BELOW, branchAttr, branchFindings, branchTargets, conditionNames, isInteractiveFormat, layOutFlow, linkToScene, playFrom, readBranch, readFlow,
  reachedScenes, setBranchTransaction, typedTarget, withFreshSceneIds, withPrintedTargets, withSets, type Branch,
} from './branches';
import { branchesReport } from './branchesReport';
import { linkableScenes } from './beatScenes';
import { exportFDX } from './fdxExporter';
import { templateColumns } from './speechBeside';
import { exportFountain } from './fountainExporter';
import { parseFountain } from './fountainParser';
import { reportsFor, type ReportInput } from './scriptReports';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';

const scene = (heading: string, uid?: string, sceneNumber?: string): JSONContent => (
  { ...block('sceneHeading', heading), attrs: { ...(uid ? { sceneUid: uid } : {}), ...(sceneNumber ? { sceneNumber } : {}) } });
const line = (customTypeId: string, text: string, branch?: Partial<Branch>): JSONContent => (
  { ...(text ? block('customElement', text) : block('customElement')), attrs: { customTypeId, customLabel: customTypeId, ...(branch ? { branch } : {}) } });
const choice = (text: string, to?: string, more: Partial<Branch> = {}) => line('choice', text, to || Object.keys(more).length ? { ...(to ? { to } : {}), ...more } : undefined);
const goTo = (to?: string, more: Partial<Branch> = {}) => line('goTo', '', { ...(to ? { to } : {}), ...more });
const ending = (text: string) => line('ending', text);
const action = (text: string) => block('action', text);
const KEY = { name: 'has the key', is: true };

/** Hall -> cellar (needs the key) or kitchen; kitchen gives the key and goes back. */
const house = () => doc(
  scene('INT. HALL', 'hall'), action('Two doors.'), choice('Try the cellar', 'cellar', { needs: [KEY] }), choice('Go to the kitchen', 'kitchen'),
  scene('INT. CELLAR', 'cellar'), action('Dark.'), ending('Found'),
  scene('INT. KITCHEN', 'kitchen'), choice('Take the key', BELOW, { sets: [KEY] }), choice('Leave it', 'hall'),
  action('It is cold.'), goTo('hall'),
);
const checks = (...content: JSONContent[]) => branchFindings(readFlow(doc(...content))).map((f) => [f.check, f.scene]);

describe('the flow of a script', () => {
  it('reads every way out of each scene', () => {
    const { scenes } = readFlow(house());
    expect(scenes.map((s) => s.heading)).toEqual(['INT. HALL', 'INT. CELLAR', 'INT. KITCHEN']);
    expect(scenes[0].exits.map((e) => [e.text, e.to])).toEqual([['Try the cellar', 1], ['Go to the kitchen', 2]]);
    expect(scenes[1].endings.map((e) => e.text)).toEqual(['Found']);
    expect(scenes[2].exits.map((e) => [e.kind, e.to, e.below])).toEqual([['choice', null, true], ['choice', 0, false], ['goTo', 0, false]]);
    expect(branchFindings(readFlow(house()))).toEqual([]);
  });

  it('runs a scene without choices on into the next, and an ordinary script has nothing to check', () => {
    const flow = readFlow(doc(scene('ONE'), action('a'), scene('TWO'), action('b')));
    expect(flow.scenes[0].exits.map((e) => [e.kind, e.to])).toEqual([['next', 1]]);
    expect(flow.scenes[1].runsOut).toBe(true);
    expect(branchFindings(flow)).toEqual([]);
  });

  it('follows the scene, not its place or its name', () => {
    const script = house();
    const [hall, cellar, kitchen] = [script.content!.slice(0, 4), script.content!.slice(4, 7), script.content!.slice(7)];
    const moved = readFlow(doc(...hall, ...kitchen, { ...scene('INT. VAULT', 'cellar') }, ...cellar.slice(1)));
    expect(moved.scenes[0].exits[0].to).toBe(2);
    expect(moved.scenes[2].heading).toBe('INT. VAULT');
  });

  it('gives a link to the first of two scenes with one id, and copes with nonsense in the attribute', () => {
    const flow = readFlow(doc(scene('A', 'a'), choice('x', 'b'), scene('B', 'b'), scene('B AGAIN', 'b')));
    expect(flow.scenes[0].exits[0].to).toBe(1);
    expect(readBranch('junk')).toEqual({ to: '', needs: [], sets: [] });
    expect(readBranch({ to: 4, needs: [null, { name: ' ' }, { name: 'Key' }, { name: 'key', is: false }] }).needs).toEqual([{ name: 'key', is: false }]);
    expect(branchAttr({ to: '', needs: [], sets: [] })).toBeNull();
  });

  it('starts with the lines above the first scene', () => {
    const flow = readFlow(doc(action('Black.'), scene('ONE', 'one'), ending('x')));
    expect(flow.scenes[0]).toMatchObject({ heading: '', block: 0 });
    expect(flow.scenes[0].exits[0].to).toBe(1);
  });
});

describe('checks', () => {
  it('points out links that are missing or lead nowhere', () => {
    expect(checks(scene('A', 'a'), choice('x'), choice('y', 'deleted'), choice('', 'a'))).toEqual([['unlinked', 0], ['gone', 0], ['emptyChoice', 0]]);
  });

  it('points out scenes and lines nobody reaches', () => {
    expect(checks(scene('A'), choice('x', 'c'), action('Never seen.'), scene('B'), ending('b'), scene('C', 'c'), ending('c')))
      .toEqual([['unreachedLines', 0], ['unreached', 1]]);
  });

  it('keeps quiet about lines below choices still to be linked', () => {
    expect(checks(scene('A'), choice('x'), action('More.'), ending('end'))).toEqual([['unlinked', 0]]);
  });

  it('carries on below when every choice depends on something', () => {
    const flow = readFlow(doc(scene('A'), choice('x', 'c', { needs: [KEY] }), action('Seen.'), scene('C', 'c'), ending('c')));
    expect(flow.scenes[0].unreachedLine).toBeNull();
    expect(flow.scenes[0].exits.map((e) => e.kind)).toEqual(['choice', 'next']);
  });

  it('points out a choice nothing can unlock, whatever the capitals', () => {
    const script = (name: string) => [scene('A', 'a'), choice('x', 'b', { needs: [KEY] }), choice('y', 'b', { sets: [{ name, is: true }] }), scene('B', 'b'), ending('b')];
    expect(checks(...script('has a map'))).toEqual([['neverOffered', 0]]);
    expect(checks(...script('Has  the KEY'))).toEqual([]);
  });

  it('points out a loop once, and a script that just stops', () => {
    expect(checks(scene('A', 'a'), choice('x', 'b'), choice('out', 'c'), scene('B', 'b'), goTo('b2'), scene('B2', 'b2'), goTo('b'), scene('C', 'c'), action('Stop.')))
      .toEqual([['noWayOut', 1], ['runsOut', 3]]);
  });
});

describe('playing it through', () => {
  it('holds back a choice until its condition is true', () => {
    const flow = readFlow(house());
    const first = playFrom(flow, { scene: 0, step: 0, truths: new Set() });
    expect(first.blocks).toEqual([1]);
    expect(first.stop.kind).toBe('choices');
    const kitchen = playFrom(flow, { scene: 2, step: 0, truths: new Set() });
    if (kitchen.stop.kind !== 'choices') throw new Error('expected choices');
    const truths = withSets(new Set(), kitchen.stop.exits[0].sets);
    const after = playFrom(flow, { scene: 2, step: kitchen.stop.after, truths });
    expect(after).toMatchObject({ blocks: [10], stop: { kind: 'move', to: 0 } });
    expect([...truths]).toEqual(['has the key']);
    expect(playFrom(flow, { scene: 1, step: 0, truths }).stop).toEqual({ kind: 'ending', text: 'Found' });
    expect(conditionNames(house())).toEqual(['has the key']);
  });

  it('passes choices that cannot be offered, and stops at a jump that leads nowhere', () => {
    const flow = readFlow(doc(scene('A'), choice('x', 'a', { needs: [KEY] }), action('On.'), goTo()));
    expect(playFrom(flow, { scene: 0, step: 0, truths: new Set() })).toMatchObject({ blocks: [2], stop: { kind: 'stuck' } });
  });
});

describe('the map', () => {
  it('puts scenes in columns by steps, and the ones nothing leads to below', () => {
    const flow = readFlow(doc(scene('A', 'a'), choice('x', 'b'), choice('y', 'd'), scene('B', 'b'), goTo('d'), scene('C', 'c'), goTo('a'), scene('D', 'd'), ending('d')));
    const { places, reachedRows, rows } = layOutFlow(flow);
    expect(places.map((p) => p.column)).toEqual([0, 1, 0, 1]);
    expect([...reachedScenes(flow)].sort()).toEqual([0, 1, 3]);
    expect([reachedRows, rows, places[2].row]).toEqual([2, 3, 2]);
    expect(new Set(places.map((p) => `${p.column},${p.row}`)).size).toBe(4);
  });
});

describe('changing a link', () => {
  const state = (...content: JSONContent[]) => EditorState.create({ schema: testSchema, doc: testSchema.nodeFromJSON(doc(...content)) });
  const posOf = (s: EditorState, index: number) => { let pos = 0; for (let i = 0; i < index; i++) pos += s.doc.child(i).nodeSize; return pos; };

  /** A view without a page, whose Undo works. */
  const viewOf = (...content: JSONContent[]) => {
    const view = {
      state: EditorState.create({ schema: testSchema, doc: testSchema.nodeFromJSON(doc(...content)), plugins: [history()] }),
      dispatch(tr: Transaction) { view.state = view.state.apply(tr); },
    };
    return view;
  };

  it('gives the scene an id and links to it, and Undo takes back only the link', () => {
    const view = viewOf(scene('A'), choice('x'), scene('B'), action('b'));
    expect(linkToScene(view, posOf(view.state, 1), posOf(view.state, 2), { needs: [KEY], sets: [] })).toBe(true);
    expect(readFlow(view.state.doc.toJSON()).scenes[0].exits[0]).toMatchObject({ to: 1, needs: [KEY], problem: null });
    const uid = linkableScenes(view.state.doc)[1].uid;
    expect(uid).toBeTruthy();
    // A beat may have been linked to the scene by the same id since.
    undo(view.state, view.dispatch);
    expect(view.state.doc.child(1).attrs.branch).toBeNull();
    expect(linkableScenes(view.state.doc)[1].uid).toBe(uid);
  });

  it('puts the link in place of the destination another program brought back as text', () => {
    const back = (text: string) => {
      const view = viewOf(scene('A'), choice(text), scene('Int. Cellar - Night', undefined, '7'), action('b'));
      linkToScene(view, posOf(view.state, 1), posOf(view.state, 2), { needs: [], sets: [] });
      return view.state.doc.child(1).textContent;
    };
    expect(back('Open the door -> INT. CELLAR - NIGHT')).toBe('Open the door');
    expect(back('Open the door -> 7. INT. CELLAR - NIGHT')).toBe('Open the door');
    expect(back('Open the door -> 12A. INT. CELLAR - NIGHT')).toBe('Open the door');
    expect(back('-> INT. CELLAR - NIGHT')).toBe('');
    // Not a scene of this script, so the writer's own words.
    expect(back('Open the door -> freedom')).toBe('Open the door -> freedom');
    const s = state(scene('A'), choice('Go -> A'), choice('Stay'));
    expect(typedTarget(s.doc, s.doc.child(1))).toMatchObject({ from: 2, scene: { index: 0 } });
    expect(typedTarget(s.doc, s.doc.child(2))).toBeNull();
  });

  it('makes a new scene at the end', () => {
    const s = state(scene('A'), choice('x'));
    const next = s.apply(setBranchTransaction(s, posOf(s, 1), { newHeading: 'THE ROOF' }, { needs: [], sets: [] })!);
    expect(readFlow(next.doc.toJSON()).scenes.map((x) => x.heading)).toEqual(['A', 'THE ROOF']);
    expect(readFlow(next.doc.toJSON()).scenes[0].exits[0].to).toBe(1);
  });

  it('refuses a line that is not a choice', () => {
    const s = state(scene('A'), action('x'));
    expect(setBranchTransaction(s, posOf(s, 1), BELOW, { needs: [], sets: [] })).toBeNull();
  });
});

describe('the format', () => {
  it('starts with a linked example whose ids are its own', () => {
    const [one, two] = [0, 1].map(() => doc(...(withFreshSceneIds(INTERACTIVE_TEMPLATE.starterDocument!) as JSONContent[])));
    expect(branchFindings(readFlow(one))).toEqual([]);
    expect(readFlow(one).scenes[0].exits.map((e) => e.to)).toEqual([1, 2]);
    expect(one.content![4].attrs!.sceneUid).not.toBe(two.content![4].attrs!.sceneUid);
    expect(INTERACTIVE_TEMPLATE.starterDocument![4].attrs!.sceneUid).toBe('door');
  });

  it('is known by its Choice element, so a copy of it is too', () => {
    expect(isInteractiveFormat(INTERACTIVE_TEMPLATE)).toBe(true);
    expect(isInteractiveFormat({ ...INTERACTIVE_TEMPLATE, id: 'mine' })).toBe(true);
    expect(isInteractiveFormat(INDUSTRY_STANDARD_TEMPLATE)).toBe(false);
  });
});

describe('the page and the files', () => {
  const style = { numbers: true, capitals: true };
  beforeEach(() => { useFormattingTemplateStore.setState({ activeTemplateId: INTERACTIVE_ID }); });
  afterEach(() => { useFormattingTemplateStore.setState({ activeTemplateId: null }); useEditorStore.setState({ sceneNumbersVisible: false }); });

  it('writes the destination after the line, with its number only when numbers show', () => {
    const script = doc(scene('A'), choice('Jump', 'b'), goTo('b'), choice('Stay', BELOW), choice('?'), scene('int. barn', 'b', '7'));
    const texts = (json: JSONContent) => json.content!.map((n) => (n.content ?? []).map((c) => c.text).join(''));
    expect(texts(withPrintedTargets(script, style)).slice(1, 5)).toEqual(['Jump -> 7. INT. BARN', '-> 7. INT. BARN', 'Stay', '?']);
    expect(texts(withPrintedTargets(script, { numbers: false, capitals: false }))[1]).toBe('Jump -> int. barn');
    const plain = doc(scene('A'), action('x'));
    expect(withPrintedTargets(plain, style)).toBe(plain);
  });

  it('counts the destination in the length of the page', () => {
    const long = 'INT. THE VERY LONG CORRIDOR UNDER THE OLD OPERA HOUSE - NIGHT';
    const script = (to?: string) => testSchema.nodeFromJSON(doc(scene('A'), choice('Take the corridor', to), scene(long, 'b')));
    const lengths = (to?: string) => computeSceneLengths(script(to), DEFAULT_PAGE_LAYOUT, buildTemplateHints(INTERACTIVE_TEMPLATE));
    expect(lengths('b')[0]).toBeGreaterThan(lengths()[0]);
    expect([...branchTargets(script('b'), style).values()]).toEqual([`-> ${long}`]);
  });

  it('counts the destination once in a script that has it in words', () => {
    const long = 'INT. THE VERY LONG CORRIDOR UNDER THE OLD OPERA HOUSE - NIGHT';
    const choices = Array.from({ length: 70 }, () => choice('Take the corridor', 'b', { needs: [KEY] }));
    const script = doc(scene('A'), ...choices, scene(long, 'b'));
    const pages = (json: JSONContent) => computeBreaks(testSchema.nodeFromJSON(json), DEFAULT_PAGE_LAYOUT, buildTemplateHints(INTERACTIVE_TEMPLATE)).pageCount;
    const printed = withPrintedTargets(script, { numbers: false, capitals: true });
    expect(pages(printed)).toBe(pages(script));
    expect(branchTargets(testSchema.nodeFromJSON(printed), style).size).toBe(0);
    expect(readBranch(printed.content![1].attrs!.branch)).toEqual({ to: '', needs: [KEY], sets: [] });
    expect(readBranch(script.content![1].attrs!.branch).to).toBe('b');
  });

  it('prints choices and jumps in their own column', () => {
    expect(templateColumns(INTERACTIVE_TEMPLATE)).toMatchObject({ choice: [2, 7.5], goTo: [2, 7.5] });
  });

  it('draws a button on every choice and a destination on the linked ones', () => {
    const state = EditorState.create({ schema: testSchema, doc: testSchema.nodeFromJSON(house()) });
    // 5 choices and jumps, all but the one that carries on below linked: a button, a destination and a class each.
    expect(buildBranchDecorations(state, style).find()).toHaveLength(5 + 4 * 2);
  });

  it('names the elements in a Final Draft file, and never makes a choice a character in Fountain', () => {
    const script = withPrintedTargets(doc(scene('A', 'a'), choice('RUN', 'a'), goTo('a'), ending('DEAD')), style);
    // Read back by fdxParser in the app; it is built on querySelector, which this suite has no DOM for.
    const fdx = exportFDX(
      script, 'Test', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { template: INTERACTIVE_TEMPLATE },
    );
    for (const type of ['Choice', 'Go To', 'Ending']) {
      expect(fdx).toContain(`<Paragraph Type="${type}"`);
      // Final Draft only knows an element of ours that the file describes.
      expect(fdx).toContain(`<ElementSettings Type="${type}"`);
    }
    const back = parseFountain(exportFountain(doc(scene('INT. A'), choice('RUN'), choice('HIDE'), ending('DEAD'))));
    expect((back.content ?? []).map((n) => n.type)).toEqual(['sceneHeading', 'action', 'action', 'action']);
  });
});

describe('the report', () => {
  const input = (script: JSONContent): ReportInput => ({ doc: script, characterProfiles: [], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS });

  it('lists every choice with its conditions and destination', () => {
    const table = branchesReport(input(house()));
    expect(table.rows).toHaveLength(6);
    expect(table.rows[0].slice(1)).toEqual(['Choice', 'Try the cellar', 'has the key', '2. INT. CELLAR', '', '']);
    expect(table.rows[3].slice(4)).toEqual(['The lines below the choices', 'has the key', '']);
  });

  it('gives a scene with a problem and no choices a row', () => {
    const table = branchesReport(input(doc(scene('A'), choice('x', 'c'), scene('B'), action('b'), scene('C', 'c'), ending('c'))));
    expect(table.rows.find((r) => r[0] === '2. B')![6]).toBe('No choice leads to this scene.');
  });

  it('is offered for interactive scripts only', () => {
    const ids = (script: JSONContent, tpl: Parameters<typeof reportsFor>[1]) => reportsFor(script, tpl).map((r) => r.id);
    expect(ids(doc(action('x')), INDUSTRY_STANDARD_TEMPLATE)).not.toContain('branches');
    expect(ids(doc(action('x')), INTERACTIVE_TEMPLATE)).toContain('branches');
    expect(ids(house(), INDUSTRY_STANDARD_TEMPLATE)).toContain('branches');
  });
});
