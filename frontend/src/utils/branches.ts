/**
 * Branching in an interactive script: where each choice leads.
 *
 * Three elements carry it, all custom elements of the Interactive Script
 * format (stores/templates/interactiveTemplate):
 *
 * - Choice: what the player can pick. Choices one under another are offered
 *   together; any other line between two of them starts a new set.
 * - Go To: the story carries on in another scene without asking.
 * - Ending: one of the ways the story ends, by name.
 *
 * A Choice or Go To keeps where it leads, and its conditions, in one `branch`
 * attribute. The destination is the scene heading's stable id
 * (utils/beatScenes), so it survives renaming, renumbering and moving the
 * scene, and a copied scene leaves the links on the original. A condition is a
 * name the writer gives something that is true or not ("has the key"): a
 * choice can make it true or not true, and another can be offered only then.
 *
 * `readFlow` works the whole script out from that: every scene, the ways out of it, and
 * its endings. The branch map, its checks, playing the script through and the
 * Choices report are all built on it. It reads a plain JSON script, so
 * anything else that needs the branches can use it without the editor.
 */
import type { JSONContent } from '@tiptap/react';
import type { Node as PmNode } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { CHOICE_ID, ENDING_ID, GO_TO_ID, type FormattingTemplate, type StarterNode } from '../stores/formattingTypes';
import { INTERACTIVE_ID } from '../stores/templates/interactiveTemplate';
import { ensureSceneUid, linkableScenes, SCENE_UID_ATTR, sceneUidOf, type LinkableScene } from './beatScenes';
import { jsonBlockText, singleLine } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { scenePlaceNumber } from './scenePlace';
import { uuid } from './uuid';

export const BRANCH_ATTR = 'branch';

/** `to` of a choice that carries on with the lines below the choices. */
export const BELOW = 'below';

/** A condition by name, and whether it is, or is made, true. */
export interface Condition {
  name: string;
  is: boolean;
}

export interface Branch {
  /** The scene's id, BELOW, or '' while nothing is chosen. */
  to: string;
  /** Offered (or followed) only when all of these hold. */
  needs: Condition[];
  /** What taking it changes. */
  sets: Condition[];
}

/** Conditions are one and the same whatever their capitals and spacing. */
export const conditionKey = (name: string) => singleLine(name).replace(/\s+/gu, ' ').trim().toLocaleLowerCase();

function readConditions(raw: unknown): Condition[] {
  if (!Array.isArray(raw)) return [];
  const out = new Map<string, Condition>();
  for (const item of raw as Array<Partial<Condition> | null>) {
    const name = typeof item?.name === 'string' ? item.name.trim() : '';
    if (name) out.set(conditionKey(name), { name, is: item?.is !== false });
  }
  return [...out.values()];
}

/** The branch an element carries, whatever a file or collaborator sent. */
export function readBranch(raw: unknown): Branch {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  return { to: typeof r.to === 'string' ? r.to : '', needs: readConditions(r.needs), sets: readConditions(r.sets) };
}

/** What to store for a branch: only what it says, or null for nothing. */
export function branchAttr(branch: Branch): Partial<Branch> | null {
  const { to, needs, sets } = readBranch(branch);
  const out: Partial<Branch> = { ...(to ? { to } : {}), ...(needs.length ? { needs } : {}), ...(sets.length ? { sets } : {}) };
  return Object.keys(out).length ? out : null;
}

/** Which branching element this is, if it is one. */
export function branchKind(type: string | undefined, attrs: Record<string, unknown> | null | undefined): 'choice' | 'goTo' | 'ending' | null {
  if (type !== 'customElement') return null;
  const id = attrs?.customTypeId;
  return id === CHOICE_ID ? 'choice' : id === GO_TO_ID ? 'goTo' : id === ENDING_ID ? 'ending' : null;
}

/** Whether the format is Interactive Script, or a writer's copy of it. */
export function isInteractiveFormat(tpl: Pick<FormattingTemplate, 'id' | 'rules'>): boolean {
  return tpl.id === INTERACTIVE_ID || !!tpl.rules[CHOICE_ID]?.enabled;
}

/** Whether a script has any branching in it, whatever its format. */
export function hasBranches(doc: JSONContent | null | undefined): boolean {
  return (doc?.content ?? []).some((node) => branchKind(node.type, node.attrs) !== null);
}

/** The same for the open script. */
export function docHasBranches(doc: PmNode): boolean {
  for (let i = 0; i < doc.childCount; i++) {
    const node = doc.child(i);
    if (branchKind(node.type.name, node.attrs)) return true;
  }
  return false;
}

/** A copy of a format's outline whose scenes have ids of their own, with the links to them kept. */
export function withFreshSceneIds(nodes: readonly StarterNode[]): StarterNode[] {
  const ids = new Map<string, string>();
  for (const node of nodes) {
    const uid = sceneUidOf(node.attrs);
    if (uid) ids.set(uid, uuid());
  }
  if (!ids.size) return [...nodes];
  return nodes.map((node) => {
    const uid = sceneUidOf(node.attrs);
    if (uid) return { ...node, attrs: { ...node.attrs, [SCENE_UID_ATTR]: ids.get(uid) } };
    const raw = node.attrs?.[BRANCH_ATTR];
    if (!raw) return node;
    const branch = readBranch(raw);
    return { ...node, attrs: { ...node.attrs, [BRANCH_ATTR]: branchAttr({ ...branch, to: ids.get(branch.to) ?? branch.to }) } };
  });
}

// ── Where a choice leads, as printed ────────────────────────────────────────

export interface TargetStyle {
  /** The page shows scene numbers, so a destination has its number too. */
  numbers: boolean;
  /** The format prints scene headings in capitals. */
  capitals: boolean;
}

interface HeadingNode {
  uid: string | null;
  text: string;
  number: unknown;
}

function printedTargets(headings: readonly HeadingNode[], style: TargetStyle): Map<string, string> {
  const out = new Map<string, string>();
  for (const { uid, text, number } of headings) {
    const heading = singleLine(text).trim();
    if (!uid || !heading || out.has(uid)) continue;
    const printed = style.numbers && number != null && String(number).trim() ? `${String(number).trim()}. ${heading}` : heading;
    // As Ink and Twine write a jump, and in characters every script font has.
    out.set(uid, `-> ${style.capitals ? printed.toUpperCase() : printed}`);
  }
  return out;
}

/** What to print after each top-level Choice and Go To whose scene is in the script, by position. */
export function branchTargets(doc: PmNode, style: TargetStyle): Map<number, string> {
  const links: Array<[number, string]> = [];
  const headings: HeadingNode[] = [];
  doc.forEach((node, offset) => {
    if (node.type.name === 'sceneHeading') {
      headings.push({ uid: sceneUidOf(node.attrs), text: node.textContent, number: node.attrs.sceneNumber });
      return;
    }
    const kind = branchKind(node.type.name, node.attrs);
    if (kind !== 'choice' && kind !== 'goTo') return;
    const { to } = readBranch(node.attrs[BRANCH_ATTR]);
    if (to) links.push([offset, to]);
  });
  const out = new Map<number, string>();
  if (!links.length) return out;
  const labels = printedTargets(headings, style);
  for (const [pos, to] of links) {
    const label = labels.get(to);
    if (label) out.set(pos, label);
  }
  return out;
}

/** An element's text with its destination after it, as the page has it. */
export const withTarget = (text: string, target: string | undefined) => (target ? `${text}${text.trim() ? ' ' : ''}${target}` : text);

/**
 * A copy of the script with each destination written out after its Choice or
 * Go To, for the files and paper that leave the app: only an OpenDraft script
 * can carry the link itself. The link is taken off a line that has it in
 * words, so pages counted from the copy don't make room for it twice. The same
 * script when nothing is linked.
 */
export function withPrintedTargets(doc: JSONContent, style: TargetStyle): JSONContent {
  if (!hasBranches(doc)) return doc;
  const labels = printedTargets((doc.content ?? []).filter((n) => n.type === 'sceneHeading')
    .map((n) => ({ uid: sceneUidOf(n.attrs), text: jsonBlockText(n), number: n.attrs?.sceneNumber })), style);
  return {
    ...doc,
    content: (doc.content ?? []).map((node) => {
      const kind = branchKind(node.type, node.attrs);
      const branch = readBranch(node.attrs?.[BRANCH_ATTR]);
      const label = kind === 'choice' || kind === 'goTo' ? labels.get(branch.to) : undefined;
      if (!label) return node;
      return { ...node, attrs: { ...node.attrs, [BRANCH_ATTR]: branchAttr({ ...branch, to: '' }) }, content: [...(node.content ?? []), { type: 'text', text: withTarget(jsonBlockText(node), label).slice(jsonBlockText(node).length) }] };
    }),
  };
}

// ── The flow of the whole script ────────────────────────────────────────────

/** One way out of a scene. */
export interface FlowExit {
  kind: 'choice' | 'goTo' | 'next';
  /** Index of the line among the script's top-level elements; -1 for running on into the next scene. */
  block: number;
  text: string;
  /** Index of the scene it goes to; null for BELOW, or when it goes nowhere. */
  to: number | null;
  /** The lines below the choices come next. */
  below: boolean;
  /** Nothing chosen yet, or a scene that is no longer in the script. */
  problem: 'unlinked' | 'gone' | null;
  needs: Condition[];
  sets: Condition[];
}

/** What a scene is made of, in order. */
export type FlowStep =
  | { kind: 'lines'; blocks: number[] }
  | { kind: 'choices'; exits: FlowExit[] }
  | { kind: 'goTo'; exit: FlowExit }
  | { kind: 'ending'; block: number; text: string };

/** A scene, or the lines above the first one. */
export interface FlowScene {
  /** '' for the lines above the first scene. */
  heading: string;
  number: string;
  /** Index of its heading, or of its first line. */
  block: number;
  steps: FlowStep[];
  /** The ways out that can be reached, in order. */
  exits: FlowExit[];
  endings: Array<{ block: number; text: string }>;
  /** The script stops here with no Ending to say so. */
  runsOut: boolean;
  /** The first line nothing leads to, because everything above it goes elsewhere. */
  unreachedLine: number | null;
}

export interface Flow {
  scenes: FlowScene[];
}

const textOf = (node: JSONContent) => singleLine(jsonBlockText(node)).replace(/\s+/gu, ' ').trim();

/** The script's scenes and the ways between them. */
export function readFlow(doc: JSONContent): Flow {
  const blocks = doc.content ?? [];
  const drafts: Array<{ heading: string; number: string; uid: string | null; block: number; body: number[] }> = [];
  const seen = new Set<string>();
  let place = 0;
  blocks.forEach((node, block) => {
    const type = node.type ?? '';
    if (type === 'titlePage' || isNonPrintingType(type)) return;
    // An empty heading is no scene yet, as everywhere else (utils/beatScenes linkableScenes).
    if (type === 'sceneHeading' && textOf(node)) {
      let uid = sceneUidOf(node.attrs);
      if (uid && seen.has(uid)) uid = null;
      if (uid) seen.add(uid);
      const number = node.attrs?.sceneNumber;
      drafts.push({
        heading: textOf(node), uid, block, body: [],
        number: number != null && String(number).trim() ? String(number) : scenePlaceNumber(place),
      });
      place++;
      return;
    }
    const kind = branchKind(type, node.attrs);
    const linked = kind === 'choice' || kind === 'goTo' ? !!node.attrs?.[BRANCH_ATTR] : false;
    if (!linked && !textOf(node) && type !== 'screenplayImage') return;
    if (!drafts.length) drafts.push({ heading: '', number: '', uid: null, block, body: [] });
    drafts[drafts.length - 1].body.push(block);
  });
  const byUid = new Map(drafts.flatMap((d, i) => (d.uid ? [[d.uid, i] as const] : [])));

  const exitOf = (kind: 'choice' | 'goTo', block: number): FlowExit => {
    const { to, needs, sets } = readBranch(blocks[block].attrs?.[BRANCH_ATTR]);
    const below = to === BELOW && kind === 'choice';
    const scene = byUid.get(to) ?? null;
    return {
      kind, block, text: textOf(blocks[block]), to: scene, below, needs, sets,
      problem: below || scene !== null ? null : to && to !== BELOW ? 'gone' : 'unlinked',
    };
  };

  return {
    scenes: drafts.map(({ heading, number, block, body }, index) => {
      const steps: FlowStep[] = [];
      for (const at of body) {
        const node = blocks[at];
        const kind = branchKind(node.type, node.attrs);
        const last = steps[steps.length - 1];
        if (kind === 'choice') {
          if (last?.kind === 'choices') last.exits.push(exitOf('choice', at));
          else steps.push({ kind: 'choices', exits: [exitOf('choice', at)] });
        } else if (kind === 'goTo') steps.push({ kind: 'goTo', exit: exitOf('goTo', at) });
        else if (kind === 'ending') steps.push({ kind: 'ending', block: at, text: textOf(node) });
        else if (last?.kind === 'lines') last.blocks.push(at);
        else steps.push({ kind: 'lines', blocks: [at] });
      }

      const scene: FlowScene = { heading, number, block, steps, exits: [], endings: [], runsOut: false, unreachedLine: null };
      // `on`: the story can come this far. `maybe`: only a link still to be made could tell.
      let on = true;
      let maybe = false;
      for (const step of steps) {
        if (!on) {
          if (!maybe) {
            scene.unreachedLine = step.kind === 'lines' ? step.blocks[0] : step.kind === 'choices' ? step.exits[0].block
              : step.kind === 'goTo' ? step.exit.block : step.block;
          }
          // Lines below unfinished choices still count as part of the scene.
          if (!maybe) break;
        }
        if (step.kind === 'choices') {
          scene.exits.push(...step.exits);
          // With every choice conditional there may be none to offer, and the story carries on.
          on = step.exits.some((e) => e.below) || step.exits.every((e) => e.needs.length > 0);
          maybe = !on && step.exits.some((e) => e.problem);
        } else if (step.kind === 'goTo') {
          scene.exits.push(step.exit);
          on = step.exit.needs.length > 0;
          maybe = !on && !!step.exit.problem;
        } else if (step.kind === 'ending') {
          scene.endings.push({ block: step.block, text: step.text });
          on = false;
          maybe = false;
        }
      }
      if (on) {
        if (index + 1 < drafts.length) {
          scene.exits.push({ kind: 'next', block: -1, text: '', to: index + 1, below: false, problem: null, needs: [], sets: [] });
        } else scene.runsOut = true;
      }
      return scene;
    }),
  };
}

/** The scenes the story can get to from its start, whatever the conditions. */
export function reachedScenes({ scenes }: Flow): Set<number> {
  const reached = new Set<number>(scenes.length ? [0] : []);
  for (const at of reached) for (const { to } of scenes[at].exits) if (to !== null) reached.add(to);
  return reached;
}

/** Every condition the script names, as first written, in order. */
export function conditionNames(doc: JSONContent): string[] {
  const out = new Map<string, string>();
  for (const node of doc.content ?? []) {
    const kind = branchKind(node.type, node.attrs);
    if (kind !== 'choice' && kind !== 'goTo') continue;
    const { needs, sets } = readBranch(node.attrs?.[BRANCH_ATTR]);
    for (const { name } of [...sets, ...needs]) if (!out.has(conditionKey(name))) out.set(conditionKey(name), name);
  }
  return [...out.values()];
}

// ── Checks ──────────────────────────────────────────────────────────────────

export type BranchCheck = 'unlinked' | 'gone' | 'emptyChoice' | 'neverOffered' | 'unreached' | 'unreachedLines' | 'noWayOut' | 'runsOut';

export interface BranchFinding {
  check: BranchCheck;
  /** Index of its scene. */
  scene: number;
  /** The line to go to, among the script's top-level elements. */
  block: number;
  text: string;
  /** For neverOffered: the condition nothing makes true. */
  condition?: string;
}

/** What to look at before the script is played: loose ends, and places nobody can get to or out of. */
export function branchFindings(flow: Flow): BranchFinding[] {
  const { scenes } = flow;
  const out: BranchFinding[] = [];
  const links = scenes.flatMap((scene, index) => scene.steps
    .flatMap((step) => (step.kind === 'choices' ? step.exits : step.kind === 'goTo' ? [step.exit] : []))
    .map((exit) => ({ exit, index })));
  // An ordinary script has no branches to check.
  if (!links.length) return out;

  const madeTrue = new Set(links.flatMap(({ exit }) => exit.sets.filter((c) => c.is).map((c) => conditionKey(c.name))));
  for (const { exit, index } of links) {
    const at = { scene: index, block: exit.block, text: exit.text };
    if (exit.problem) out.push({ check: exit.problem, ...at });
    if (exit.kind === 'choice' && !exit.text) out.push({ check: 'emptyChoice', ...at });
    const never = exit.needs.find((c) => c.is && !madeTrue.has(conditionKey(c.name)));
    if (never) out.push({ check: 'neverOffered', ...at, condition: never.name });
  }

  const reached = reachedScenes(flow);
  const heading = (index: number) => ({ scene: index, block: scenes[index].block, text: '' });
  scenes.forEach((scene, index) => {
    if (!reached.has(index)) out.push({ check: 'unreached', ...heading(index) });
    if (scene.unreachedLine !== null) out.push({ check: 'unreachedLines', scene: index, block: scene.unreachedLine, text: '' });
    if (scene.runsOut && reached.has(index)) out.push({ check: 'runsOut', ...heading(index) });
  });

  // A scene can finish if it ends, may yet (a link still to be made), or leads to one that can.
  const finishes = new Set(scenes.flatMap((s, i) => (s.endings.length || s.runsOut || s.exits.some((e) => e.problem) ? [i] : [])));
  for (let grew = true; grew;) {
    grew = false;
    scenes.forEach((s, i) => {
      if (!finishes.has(i) && s.exits.some((e) => e.to !== null && finishes.has(e.to))) { finishes.add(i); grew = true; }
    });
  }
  // One finding for each closed loop, at the first of its scenes.
  const told = new Set<number>();
  scenes.forEach((_, index) => {
    if (!reached.has(index) || finishes.has(index) || told.has(index)) return;
    out.push({ check: 'noWayOut', ...heading(index) });
    const loop = new Set([index]);
    for (const at of loop) for (const { to } of scenes[at].exits) if (to !== null) loop.add(to);
    loop.forEach((i) => told.add(i));
  });
  return out.sort((a, b) => a.block - b.block);
}

// ── Playing it through ──────────────────────────────────────────────────────

/** The conditions that are true so far, by key. */
export type Truths = ReadonlySet<string>;

export const holds = (needs: readonly Condition[], truths: Truths) => needs.every((c) => truths.has(conditionKey(c.name)) === c.is);

export function withSets(truths: Truths, sets: readonly Condition[]): Truths {
  if (!sets.length) return truths;
  const next = new Set(truths);
  for (const c of sets) {
    if (c.is) next.add(conditionKey(c.name));
    else next.delete(conditionKey(c.name));
  }
  return next;
}

/** Where the player is: a scene, and the step in it to carry on from. */
export interface PlayPoint {
  scene: number;
  step: number;
  truths: Truths;
}

/** What the player sees from a point until they have to do something. */
export interface PlayStretch {
  /** The lines played, as indexes among the script's top-level elements. */
  blocks: number[];
  stop:
    | { kind: 'choices'; exits: FlowExit[]; after: number }
    /** The story goes on in another scene; `exit` is the Go To, or null when it only runs on. */
    | { kind: 'move'; to: number; exit: FlowExit | null }
    | { kind: 'ending'; text: string }
    /** A Go To that leads nowhere yet. */
    | { kind: 'stuck'; exit: FlowExit }
    | { kind: 'end' };
}

export function playFrom({ scenes }: Flow, { scene, step, truths }: PlayPoint): PlayStretch {
  const blocks: number[] = [];
  const { steps } = scenes[scene];
  for (let at = step; at < steps.length; at++) {
    const now = steps[at];
    if (now.kind === 'lines') blocks.push(...now.blocks);
    else if (now.kind === 'ending') return { blocks, stop: { kind: 'ending', text: now.text } };
    else if (now.kind === 'choices') {
      if (now.exits.some((e) => holds(e.needs, truths))) return { blocks, stop: { kind: 'choices', exits: now.exits, after: at + 1 } };
    } else if (holds(now.exit.needs, truths)) {
      return { blocks, stop: now.exit.to === null ? { kind: 'stuck', exit: now.exit } : { kind: 'move', to: now.exit.to, exit: now.exit } };
    }
  }
  return { blocks, stop: scene + 1 < scenes.length ? { kind: 'move', to: scene + 1, exit: null } : { kind: 'end' } };
}

// ── The map ─────────────────────────────────────────────────────────────────

export interface MapPlace {
  column: number;
  row: number;
}

/**
 * Where each scene goes on the map: a column for how few steps it takes to get
 * there, scenes that follow the same one kept near each other, and the
 * scenes nothing leads to on rows of their own below.
 */
export function layOutFlow(flow: Flow): { places: MapPlace[]; columns: number; rows: number; reachedRows: number } {
  const { scenes } = flow;
  const depth = new Map<number, number>(scenes.length ? [[0, 0]] : []);
  const from = new Map<number, number[]>();
  for (const [at, d] of depth) {
    for (const { to } of scenes[at].exits) {
      if (to === null) continue;
      if (!depth.has(to)) depth.set(to, d + 1);
      if (depth.get(to) === d + 1) from.set(to, [...(from.get(to) ?? []), at]);
    }
  }
  const byColumn: number[][] = [];
  depth.forEach((d, i) => { (byColumn[d] ??= []).push(i); });
  const places: MapPlace[] = [];
  for (const column of byColumn) {
    const wish = (i: number) => {
      const parents = from.get(i) ?? [];
      return parents.length ? parents.reduce((sum, p) => sum + places[p].row, 0) / parents.length : 0;
    };
    const wishes = new Map(column.map((i) => [i, wish(i)]));
    column.sort((a, b) => wishes.get(a)! - wishes.get(b)! || a - b);
    column.forEach((i, row) => { places[i] = { column: depth.get(i)!, row }; });
  }
  const reachedRows = Math.max(0, ...byColumn.map((c) => c.length));
  const columns = Math.max(byColumn.length, scenes.length > depth.size ? 4 : 0);
  let loose = 0;
  scenes.forEach((_, i) => {
    if (depth.has(i)) return;
    places[i] = { column: loose % columns, row: reachedRows + Math.floor(loose / columns) };
    loose++;
  });
  return { places, columns, rows: reachedRows + Math.ceil(loose / Math.max(columns, 1)), reachedRows };
}

// ── Changing it ─────────────────────────────────────────────────────────────

/** Position of the top-level Choice or Go To at `pos`, or null. */
export function branchLineAt(doc: PmNode, pos: number): number | null {
  const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  const start = $pos.depth ? $pos.before(1) : $pos.pos;
  const node = doc.nodeAt(start);
  const kind = node ? branchKind(node.type.name, node.attrs) : null;
  return kind === 'choice' || kind === 'goTo' ? start : null;
}

/**
 * A destination a line has as typed text: a script that comes back from Final
 * Draft or Word has "-> INT. CELLAR" in the words of its choice, not as a link.
 * Only one that names a scene of the script counts. `from` is where it starts
 * in the line, with the space before it.
 */
export function typedTarget(doc: PmNode, line: PmNode): { from: number; scene: LinkableScene } | null {
  const text = line.textBetween(0, line.content.size, undefined, '\ufffc');
  const arrow = text.lastIndexOf('->');
  if (arrow < 0) return null;
  const plain = (s: string) => singleLine(s).replace(/\s+/gu, ' ').trim().toUpperCase();
  const typed = plain(text.slice(arrow + 2));
  if (!typed) return null;
  const scenes = linkableScenes(doc);
  const numbered = scenes.find((s) => `${s.number}. ${plain(s.heading)}` === typed);
  // The scenes may have been renumbered since, or not have come back with numbers.
  const unnumbered = typed.replace(/^[^\s.]*\d[^\s.]*\. /u, '');
  const scene = numbered ?? scenes.find((s) => plain(s.heading) === typed) ?? scenes.find((s) => plain(s.heading) === unnumbered);
  return scene ? { from: text.slice(0, arrow).trimEnd().length, scene } : null;
}

/** Where to lead: a scene by its id, a new one by its heading, the lines below, or nowhere. */
export type BranchDestination = { uid: string } | { newHeading: string } | typeof BELOW | null;

/**
 * Save a Choice's or Go To's destination and conditions, making the scene when
 * it is a new one. One undo step. A scene without an id gets it beforehand,
 * from `ensureSceneUid`, so that Undo leaves the id to whatever else uses it.
 */
export function setBranchTransaction(
  state: EditorState, pos: number, destination: BranchDestination, conditions: Pick<Branch, 'needs' | 'sets'>,
): Transaction | null {
  if (branchLineAt(state.doc, pos) !== pos) return null;
  const tr = state.tr;
  let to = '';
  if (destination === BELOW) to = BELOW;
  else if (destination && 'uid' in destination) to = destination.uid;
  else if (destination) {
    const { sceneHeading, action } = state.schema.nodes;
    to = uuid();
    tr.insert(state.doc.content.size, [
      sceneHeading.create({ [SCENE_UID_ATTR]: to }, state.schema.text(destination.newHeading)),
      action.create(),
    ]);
  }
  const line = state.doc.nodeAt(pos)!;
  const typed = to ? typedTarget(state.doc, line) : null;
  // The page writes the destination after the line, so typed there too it would be twice.
  if (typed) tr.delete(pos + 1 + typed.from, pos + 1 + line.content.size);
  return tr.setNodeAttribute(pos, BRANCH_ATTR, branchAttr({ to, ...conditions }));
}

/** The same, to a scene by its heading's position. False when the line or the scene isn't there. */
export function linkToScene(
  view: { readonly state: EditorState; dispatch: (tr: Transaction) => void }, pos: number, scenePos: number, conditions: Pick<Branch, 'needs' | 'sets'>,
): boolean {
  if (branchLineAt(view.state.doc, pos) !== pos) return false;
  const given = ensureSceneUid(view.state, scenePos);
  if (!given) return false;
  if (given.tr) view.dispatch(given.tr);
  const tr = setBranchTransaction(view.state, pos, { uid: given.uid }, conditions);
  if (!tr) return false;
  view.dispatch(tr);
  return true;
}

/** The position of the scene a branch goes to, or null. */
export function branchScenePos(doc: PmNode, to: string): number | null {
  return to && to !== BELOW ? linkableScenes(doc).find((s) => s.uid === to)?.pos ?? null : null;
}
