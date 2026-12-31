/**
 * Actor and Scene Chart, for Tools → Analytics → Reports: the first breakdown
 * of a play. Who is on stage on each page (utils/stagePresence), which parts
 * one actor can play, and where there is too little time to change.
 */
import type { ReportTable } from '../plugins/registry';
import { t } from '../i18n';
import { formatList } from '../i18n/format';
import type { ReportInput, ReportPart } from './scriptReports';
import { elementTimeline, formatSceneDuration } from './scriptTiming';
import { cueName } from './scriptStatistics';
import { cleanCostumes } from './characterCostumes';
import type { PageSpans } from './printedPages';
import { readStagePlay, type StagePart, type StagePlay, type StageScene } from './stagePresence';

/** How long an actor is given to change, in seconds, and what can be chosen. */
export const CHANGE_TIMES = [30, 60, 120, 180, 300] as const;
export const DEFAULT_CHANGE_TIME = 120;

// ── Time off stage ──────────────────────────────────────────────────────────

/** A stretch an actor is busy for: on stage, or heard from off it. */
interface Busy {
  part: string;
  scene: StageScene;
  from: number;
  to: number;
  start: number;
  end: number;
  /** Heard only, so there is nothing to change into. */
  voice: boolean;
}

/** From one stretch to the next: `seconds` is how long the actor has, Infinity over an act break. */
interface Change {
  off: Busy;
  on: Busy;
  seconds: number;
}

type Clash = { kind: 'together'; change: Change } | { kind: 'short'; change: Change; count: number } | null;

function busyStretches(play: StagePlay, input: ReportInput): Map<string, Busy[]> {
  const times = new Map(elementTimeline(input.doc, input.timing).map((e) => [e.index, e]));
  // An empty line plays no time; the end of the line before it is where it is.
  const startOf = (at: number) => {
    for (let i = at; i >= 0; i--) {
      const time = times.get(i);
      if (time) return i === at ? time.startSeconds : time.startSeconds + time.seconds;
    }
    return 0;
  };
  const endOf = (at: number) => startOf(at) + (times.get(at)?.seconds ?? 0);
  const sceneAt = (at: number) => play.scenes.find((s) => at >= s.from && at <= s.to)!;
  const out = new Map<string, Busy[]>();
  for (const part of play.parts) {
    const make = (from: number, to: number, voice: boolean): Busy =>
      ({ part: part.name, scene: sceneAt(from), from, to, start: startOf(from), end: endOf(to), voice });
    const on = part.on.map((s) => make(s.from, s.to, false));
    const heard = part.heard.filter((h) => !part.on.some((s) => h.from <= s.to && h.to >= s.from)).map((h) => make(h.from, h.to, true));
    out.set(part.name, [...on, ...heard].sort((a, b) => a.from - b.from));
  }
  return out;
}

/** The time between two stretches; an act break is long enough for any change. */
const between = (off: Busy, on: Busy): Change =>
  ({ off, on, seconds: off.scene.act !== on.scene.act ? Infinity : Math.max(0, on.start - off.end) });

/** Whether one actor can play two parts: they are never on at once, and every change between them is long enough. */
function clashOf(a: Busy[], b: Busy[], need: number): Clash {
  const all = [...a, ...b].sort((x, y) => x.from - y.from || x.to - y.to);
  let shortest: Change | null = null;
  let count = 0;
  let latest: Busy | null = null;
  // The last they were on stage; a voice from off needs no change.
  let seen: Busy | null = null;
  for (const next of all) {
    if (latest && latest.part !== next.part && next.from <= latest.to) {
      return { kind: 'together', change: { off: latest, on: next, seconds: 0 } };
    }
    if (!next.voice) {
      const change = seen && seen.part !== next.part ? between(seen, next) : null;
      if (change && change.seconds < need) {
        count++;
        if (!shortest || change.seconds < shortest.seconds) shortest = change;
      }
      seen = next;
    }
    if (!latest || next.to >= latest.to) latest = next;
  }
  return shortest ? { kind: 'short', change: shortest, count } : null;
}

// ── Doubling ────────────────────────────────────────────────────────────────

/** How many plans the search for a smaller cast may try before it keeps the best it has. */
const SEARCH_STEPS = 20000;

/**
 * The parts shared out between as few actors as the search finds, in the
 * order the actors first come on. `units` are parts already given to one actor;
 * no plan can use fewer than `atLeast` actors, so the search stops there.
 */
export function shareParts(units: string[][], clashes: (a: string, b: string) => boolean, atLeast = 1): string[][] {
  const n = units.length;
  const clash = units.map((a, i) => units.map((b, j) => i !== j && a.some((x) => b.some((y) => clashes(x, y)))));
  const degree = clash.map((row) => row.filter(Boolean).length);
  const actor = new Array<number>(n).fill(-1);
  let best: number[] = units.map((_, i) => i);
  let bestCount = n;
  let steps = 0;
  const place = (placed: number, used: number) => {
    if (used >= bestCount || bestCount <= atLeast || steps++ > SEARCH_STEPS) return;
    if (placed === n) {
      best = [...actor];
      bestCount = used;
      return;
    }
    // The part with the fewest actors left to it goes next.
    let pick = -1;
    let most = -1;
    for (let i = 0; i < n; i++) {
      if (actor[i] >= 0) continue;
      const taken = new Set(clash[i].flatMap((c, j) => (c && actor[j] >= 0 ? [actor[j]] : []))).size;
      if (taken > most || (taken === most && degree[i] > degree[pick])) { pick = i; most = taken; }
    }
    for (let a = 0; a <= used; a++) {
      if (clash[pick].some((c, j) => c && actor[j] === a)) continue;
      actor[pick] = a;
      place(placed + 1, Math.max(used, a + 1));
      actor[pick] = -1;
    }
  };
  place(0, 0);
  const cast = new Map<number, string[]>();
  units.forEach((names, i) => cast.set(best[i], [...(cast.get(best[i]) ?? []), ...names]));
  return [...cast.values()];
}

/** The parts the cast list puts together, joined when a part is in two of its lines, and every other part on its own. */
function castUnits(play: StagePlay): string[][] {
  const units: string[][] = play.parts.map((part) => [part.name]);
  for (const names of play.castTogether) {
    const joined = units.filter((unit) => unit.some((name) => names.includes(name)));
    units.splice(units.indexOf(joined[0]), 1, joined.flat());
    for (const unit of joined.slice(1)) units.splice(units.indexOf(unit), 1);
  }
  return units;
}

// ── Pages ───────────────────────────────────────────────────────────────────

/** Pages for a script with no page layout to hand, from its length. */
function estimatedPages(input: ReportInput): PageSpans {
  const blocks = (input.doc.content ?? []).map((): [number, number] => [1, 1]);
  const timeline = elementTimeline(input.doc, { ...input.timing, pageTimeSeconds: 60, pacingMultiplier: 1 });
  let page = 1;
  let next = 0;
  for (const { index, startSeconds, seconds } of timeline) {
    for (; next < index; next++) blocks[next] = [page, page];
    const first = Math.floor(startSeconds / 60) + 1;
    page = Math.max(first, Math.ceil((startSeconds + seconds) / 60));
    blocks[index] = [first, page];
    next = index + 1;
  }
  for (; next < blocks.length; next++) blocks[next] = [page, page];
  return { blocks, labels: Array.from({ length: page }, (_, i) => String(i + 1)) };
}

interface Row {
  scene: StageScene;
  page: number;
}

/** A row for each page, and another where a scene starts partway down one. */
function pageRows(play: StagePlay, pages: PageSpans): Row[] {
  return play.scenes.flatMap((scene) => {
    const from = pages.blocks[scene.from][0];
    const to = Math.max(from, pages.blocks[scene.to][1]);
    return Array.from({ length: to - from + 1 }, (_, i) => ({ scene, page: from + i }));
  });
}

// ── The report ──────────────────────────────────────────────────────────────

interface Reading {
  input: ReportInput;
  play: StagePlay;
  pages: PageSpans;
  busy: Map<string, Busy[]>;
  need: number;
  clash: (a: string, b: string) => Clash;
  actors: string[][];
}

function readChart(input: ReportInput): Reading {
  const play = readStagePlay(input);
  const busy = busyStretches(play, input);
  const need = input.changeTime ?? DEFAULT_CHANGE_TIME;
  const known = new Map<string, Clash>();
  const clash = (a: string, b: string): Clash => {
    const key = a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
    let found = known.get(key);
    if (found === undefined) known.set(key, found = clashOf(busy.get(a)!, busy.get(b)!, need));
    return found;
  };
  return {
    input, play, busy, need, clash, pages: input.pageSpans ?? estimatedPages(input),
    actors: shareParts(castUnits(play), (a, b) => clash(a, b) !== null, mostAtOnce(play)),
  };
}

const labelOf = (pages: PageSpans, page: number) => pages.labels[page - 1] ?? String(page);

/** Who is there on one page of one scene: X with a line, o without, v heard from off stage. */
function markOf(part: StagePart, { scene, page }: Row, pages: PageSpans): string {
  const onPage = (from: number, to: number) => from <= scene.to && to >= scene.from
    && pages.blocks[from][0] <= page && pages.blocks[to][1] >= page;
  if (part.speaks.some((s) => onPage(s.from, s.to))) return 'X';
  if (part.on.some((s) => onPage(s.from, s.to))) return 'o';
  return part.heard.some((s) => onPage(s.from, s.to)) ? 'v' : '';
}

/** The most people on stage at one moment. */
function mostAtOnce(play: StagePlay): number {
  const starts = play.parts.flatMap((part) => part.on.map((s) => s.from));
  return Math.max(0, ...starts.map((at) => play.parts.filter((part) => part.on.some((s) => s.from <= at && s.to >= at)).length));
}

const actorName = (i: number) => t('messages:reports.actorScene.actor', { number: i + 1 });
const minutes = (seconds: number) => formatSceneDuration(seconds);
const sceneName = (scene: StageScene) => [scene.actTitle, scene.title].filter(Boolean).join(', ');

function summaryOf({ play, actors }: Reading): string {
  if (!play.parts.length) return t('messages:reports.actorScene.empty');
  return [
    t('messages:reports.actorScene.parts', { number: play.parts.length }),
    t('messages:reports.actorScene.actors', { number: actors.length }),
    t('messages:reports.actorScene.atOnce', { number: mostAtOnce(play) }),
  ].join(' \u00b7 ');
}

/** What the chart was made from, and what it cannot know. */
function notesOf({ input, play, need }: Reading, more: string[] = []): string[] {
  if (!play.parts.length) return [];
  return [
    ...more,
    t(play.readsDirections ? 'messages:reports.actorScene.method' : 'messages:reports.actorScene.methodNoDirections'),
    t('messages:reports.actorScene.casting', { time: minutes(need) }),
    ...(play.missing.length ? [t('messages:reports.actorScene.missing', { names: formatList(play.missing) })] : []),
    ...(input.pageSpans ? [] : [t('messages:reports.actorScene.estimated')]),
  ];
}

function pageChart(reading: Reading): ReportTable {
  const { play, pages, actors } = reading;
  const acts = play.scenes.some((scene) => scene.actTitle);
  const shared = actors.flatMap((names, i) => (names.length > 1 ? [`${actorName(i)}: ${names.join(', ')}`] : []));
  return {
    title: t('messages:reports.actorScene.label'),
    summary: summaryOf(reading),
    columns: [
      t('messages:reports.actorScene.columns.page'),
      ...(acts ? [t('messages:reports.musicalNumbers.columns.act')] : []),
      t('messages:reports.musicalNumbers.columns.scene'),
      t('messages:reports.actorScene.columns.onStage'),
      ...play.parts.map((part) => part.name),
    ],
    rows: play.parts.length ? pageRows(play, pages).map((row) => {
      const marks = play.parts.map((part) => markOf(part, row, pages));
      return [
        labelOf(pages, row.page), ...(acts ? [row.scene.actTitle] : []), row.scene.title,
        marks.filter((mark) => mark === 'X' || mark === 'o').length, ...marks,
      ];
    }) : [],
    repeatColumns: acts ? 3 : 2,
    notes: notesOf(reading, [
      t('messages:reports.actorScene.marks'),
      ...(shared.length ? [t('messages:reports.actorScene.plan', { list: shared.join('; ') })] : []),
    ]),
  };
}

function doublingTable(reading: Reading): ReportTable {
  const { play, pages, actors, clash } = reading;
  const rows = pageRows(play, pages);
  const byName = new Map(play.parts.map((part) => [part.name, part]));
  return {
    title: t('messages:reports.actorScene.doubling'),
    summary: summaryOf(reading),
    columns: [
      t('messages:reports.actorScene.columns.actor'), t('messages:reports.actorScene.columns.part'),
      t('messages:reports.actorScene.columns.pages'), t('messages:reports.locations.columns.scenes'),
      t('messages:reports.actorScene.columns.canDouble'), t('messages:reports.actorScene.columns.tooShort'),
    ],
    rows: actors.flatMap((names, i) => names.map((name) => {
      const part = byName.get(name)!;
      const others = play.parts.filter((other) => other !== part).map((other) => ({ name: other.name, clash: clash(name, other.name) }));
      const there = rows.filter((row) => ['X', 'o'].includes(markOf(part, row, pages)));
      return [
        actorName(i), name, new Set(there.map((row) => row.page)).size, new Set(there.map((row) => row.scene.index)).size,
        others.filter((other) => !other.clash).map((other) => other.name).join(', '),
        others.filter((other) => other.clash?.kind === 'short').map((other) => other.name).join(', '),
      ];
    })),
    columnShares: [11, 16, 9, 9, 32, 23],
    notes: notesOf(reading),
  };
}

/** Changes of costume a part makes between two scenes, from the costumes picked in Scene Details. */
function costumeChanges({ input, play, busy }: Reading): Array<{ change: Change; from: string; to: string }> {
  const out: Array<{ change: Change; from: string; to: string }> = [];
  for (const [name, stretches] of busy) {
    const profile = input.characterProfiles.find((p) => cueName(p.name) === name);
    const names = new Map(cleanCostumes(profile?.costumes).map((c) => [c.id, c.name]));
    const worn = (scene: StageScene) => (scene.details?.costumes[name] ?? []).flatMap((ref) => names.get(ref.costumeId) ?? []);
    const on = stretches.filter((s) => !s.voice);
    let last: { at: Busy; costume: string } | undefined;
    for (const scene of play.scenes) {
      const here = on.filter((s) => s.scene === scene);
      if (!here.length) continue;
      const costumes = worn(scene);
      if (last && costumes.length && costumes[0] !== last.costume) out.push({ change: between(last.at, here[0]), from: last.costume, to: costumes[0] });
      // A scene with no costume picked leaves them as they were.
      const costume: string | undefined = costumes[costumes.length - 1] ?? last?.costume;
      last = costume ? { at: here[here.length - 1], costume } : undefined;
    }
  }
  return out;
}

function changesTable(reading: Reading): ReportTable {
  const { play, pages, clash, need } = reading;
  // Where on a page a change starts and ends.
  const place = (at: number, scene: StageScene, end: 0 | 1) =>
    t('messages:reports.actorScene.place', { page: labelOf(pages, pages.blocks[at][end]), scene: sceneName(scene) || '\u2013' });
  const row = (why: string, from: string, to: string, { off, on, seconds }: Change, count: number) =>
    [why, from, to, place(off.to, off.scene, 1), place(on.from, on.scene, 0), minutes(seconds), count];
  const stated: ReportTable['rows'] = [];
  const possible: Array<{ seconds: number; row: Array<string | number> }> = [];
  const together = new Set(play.castTogether.flatMap((names) => names.flatMap((a) => names.map((b) => `${a}\u0000${b}`))));
  play.parts.forEach((a, i) => play.parts.slice(i + 1).forEach((b) => {
    const found = clash(a.name, b.name);
    if (!found) return;
    const { off, on } = found.change;
    if (together.has(`${a.name}\u0000${b.name}`)) {
      stated.push(found.kind === 'short'
        ? row(t('messages:reports.actorScene.castList'), off.part, on.part, found.change, found.count)
        : [t('messages:reports.actorScene.castList'), a.name, b.name, place(on.from, on.scene, 0), '', t('messages:reports.actorScene.together'), '']);
    } else if (found.kind === 'short') {
      possible.push({
        seconds: found.change.seconds,
        row: row(t('messages:reports.actorScene.couldDouble'), off.part, on.part, found.change, found.count),
      });
    }
  }));
  const costumes = costumeChanges(reading).filter(({ change }) => change.seconds < need)
    .map(({ change, from, to }) => row(t('messages:reports.actorScene.costume'), `${change.off.part}: ${from}`, `${change.on.part}: ${to}`, change, 1));
  const rows = [...stated, ...costumes, ...possible.sort((a, b) => a.seconds - b.seconds).map((p) => p.row)];
  return {
    title: t('messages:reports.actorScene.changes'),
    summary: play.parts.length ? t('messages:reports.actorScene.changesSummary', { number: rows.length, time: minutes(need) }) : summaryOf(reading),
    columns: [
      t('messages:reports.actorScene.columns.why'), t('messages:reports.actorScene.columns.from'), t('messages:reports.actorScene.columns.to'),
      t('messages:reports.actorScene.columns.off'), t('messages:reports.actorScene.columns.on'),
      t('messages:reports.actorScene.columns.time'), t('messages:reports.actorScene.columns.count'),
    ],
    rows,
    columnShares: [17, 17, 17, 18, 18, 8, 8],
    notes: notesOf(reading),
  };
}

export const actorSceneParts = (): ReportPart[] => [
  { id: 'doubling', label: t('messages:reports.actorScene.doubling') },
  { id: 'changes', label: t('messages:reports.actorScene.changes') },
];

export function actorSceneReport(input: ReportInput): ReportTable {
  const reading = readChart(input);
  if (input.part === 'doubling') return doublingTable(reading);
  if (input.part === 'changes') return changesTable(reading);
  return pageChart(reading);
}
