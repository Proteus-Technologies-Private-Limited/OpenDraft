/**
 * Plays a Table Read: walks the script line by line, gives each line to the
 * voice cast for it, and keeps the live preview and the editor highlight on
 * the word being spoken (issue #131).
 *
 * One read runs at a time. Every control — pause, skip, a speed change — ends
 * the line in flight through its AbortSignal and, where the read carries on,
 * starts a new run from the right place. Pausing remembers the word the voice
 * had reached, so Resume picks up there instead of from the top of the line.
 */
import type { Editor } from '@tiptap/react';
import type { Transaction } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Mapping, StepMap } from '@tiptap/pm/transform';
import { useEditorStore } from '../../stores/editorStore';
import { useTableReadStore, NARRATOR_KEY } from '../../stores/tableReadStore';
import { useVoiceSettingsStore } from '../../stores/voiceSettingsStore';
import { tableReadPluginKey, type TableReadMeta } from '../../editor/extensions/TableReadHighlight';
import { profilePronunciations } from './pronunciations';
import { buildReadLines, lineIndexAt, spokenRangeToDoc, spokenRangeToText, type ReadLine } from './script';
import { useLocationStore } from '../../stores/locationStore';
import { castVoices, inferGenders, type Casting } from './voiceAssign';
import { activeEngineKind, engineFor, NeedsProviderError } from './engines';
import { LineNotReadError, MAX_SKIPPED_IN_A_ROW, type TtsEngine, type VoiceInfo } from './types';
import { listenForLine, listeningSupported, lineOwner, ownedRanges, turnEnd } from './rehearsal';
import { NO_ADJUSTMENT, adjustmentFor, type VoiceAdjustment } from './delivery';
import { t } from '../../i18n';
import { AndroidBackgroundRead, backgroundReadError, hasAndroidBackgroundRead, releaseAndroidBackgroundRead, type BackgroundState } from './androidBackground';

/** Silence after a line, by what kind of line it was. */
const PAUSE_AFTER: Partial<Record<ReadLine['kind'], number>> = {
  sceneHeading: 450,
  heading: 450,
  transition: 450,
  action: 250,
  character: 60,
  parenthetical: 120,
};
const DEFAULT_PAUSE = 200;

/** The silence after a line: its natural pause, plus the writer's own gap (Table Read options). */
function pauseAfter(line: ReadLine): number {
  return (PAUSE_AFTER[line.kind] ?? DEFAULT_PAUSE) + (useVoiceSettingsStore.getState().options.lineGap || 0) * 1000;
}
/** How many lines ahead to fetch for engines that synthesise remotely. */
const PREFETCH_AHEAD = 2;
/** How long the writer has to stop typing before the panel takes up what they wrote. */
const FOLLOW_EDITS_MS = 400;

let editorRef: Editor | null = null;
let engine: TtsEngine | null = null;
let voices: VoiceInfo[] = [];
let controller: AbortController | null = null;
let runId = 0;
/** Spoken-text index of the word the voice reached in the current line. */
let reached = 0;
/** Where the current line starts, kept valid across edits made during a read. */
let anchor: number | null = null;
let stale = false;
let detachEditor: (() => void) | null = null;
let followTimer: ReturnType<typeof setTimeout> | null = null;
let nativeRead: AndroidBackgroundRead | null = null;
/** Maps the displayed line snapshot through edits until it is rebuilt. Keep
 * it across pause/disposal so an explicit jump can resolve its own target. */
let lineMapping = new Mapping();
let nativePreparation: Promise<unknown> = Promise.resolve();
/** Run Lines: ends the wait on the rehearsed character's speech. */
let turnDone: (() => void) | null = null;

const store = () => useTableReadStore.getState();

function readOptions() {
  const o = useVoiceSettingsStore.getState().options;
  return {
    readSceneHeadings: o.readSceneHeadings,
    readAction: o.readAction,
    readParentheticals: o.readParentheticals,
    readTransitions: o.readTransitions,
    announceCharacters: o.announceCharacters,
    pronunciations: profilePronunciations(useEditorStore.getState().characterProfiles, useLocationStore.getState().locations),
  };
}

function speakersOf(lines: ReadLine[]): string[] {
  const seen: string[] = [];
  for (const l of lines) if (l.speaker && !seen.includes(l.speaker)) seen.push(l.speaker);
  return seen;
}

/** The automatic voices given since the panel opened, so edits do not recast everyone. */
let automaticVoices: Casting['automatic'] | undefined;

function cast(lines: ReadLine[]): Casting {
  const kind = store().engineKind ?? activeEngineKind();
  const settings = useVoiceSettingsStore.getState();
  const casting = castVoices({
    kind,
    voices,
    speakers: speakersOf(lines),
    inferred: inferGenders(lines, speakersOf(lines)),
    profiles: useEditorStore.getState().characterProfiles,
    narrator: settings.narratorVoice,
    preferredLang: typeof navigator !== 'undefined' ? navigator.language : 'en',
    previous: automaticVoices,
  });
  automaticVoices = casting.automatic;
  const record: Record<string, string | null> = { [NARRATOR_KEY]: casting.narrator };
  for (const [k, v] of casting.bySpeaker) record[k] = v;
  store().patch({ casting: record });
  return casting;
}

/** Narrator for everything but speech; parentheticals are directions, so the narrator reads those too. */
function voiceFor(line: ReadLine, casting: Casting): string | null {
  if (line.speaker && (line.kind === 'dialogue' || line.kind === 'lyrics')) {
    return casting.bySpeaker.get(line.speaker) ?? casting.narrator;
  }
  return casting.narrator;
}

/** Delivery note for the narrator, for voices that take one. */
const NARRATOR_STYLE = 'Neutral, measured narration of a screenplay at a table read';

/** Plain text of a profile's rich-text field. */
function plain(html: string | undefined): string {
  if (!html) return '';
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The parenthetical directing a speech. */
function directionFor(line: ReadLine): string | undefined {
  return line.speaker && (line.kind === 'dialogue' || line.kind === 'lyrics') ? line.direction ?? undefined : undefined;
}

/** What voices that cannot act do for the parenthetical, if the writer has turned that on. */
function adjustFor(line: ReadLine): VoiceAdjustment {
  return useVoiceSettingsStore.getState().options.adjustForDirections ? adjustmentFor(directionFor(line)) : NO_ADJUSTMENT;
}

/**
 * How a line should be delivered: the parenthetical that directs it, and the
 * speech pattern on the character's profile. Only engines that take a
 * delivery instruction (Gemini, OpenAI) use it; it is never read aloud.
 */
function styleFor(line: ReadLine): string | undefined {
  if (!(line.speaker && (line.kind === 'dialogue' || line.kind === 'lyrics'))) return NARRATOR_STYLE;
  const profile = useEditorStore.getState().characterProfiles.find((p) => p.name === line.speaker);
  const parts = [directionFor(line), plain(profile?.speechPattern)].filter((p): p is string => !!p);
  const style = parts.join('; ');
  return style ? style.slice(0, 300) : undefined;
}

function highlight(meta: TableReadMeta) {
  const ed = editorRef;
  if (!ed || ed.isDestroyed) return;
  try {
    const tr = ed.state.tr.setMeta(tableReadPluginKey, meta).setMeta('addToHistory', false);
    ed.view.dispatch(tr);
  } catch (err) {
    console.warn('[tableRead] could not update the highlight:', err);
  }
}

/** Keep the line being read on screen, without fighting a writer who scrolled away on purpose mid-line. */
function follow(line: ReadLine) {
  const ed = editorRef;
  if (!ed || ed.isDestroyed || !useVoiceSettingsStore.getState().options.followScript) return;
  try {
    const dom = ed.view.nodeDOM(line.from - 1);
    const el = dom instanceof HTMLElement ? dom : (dom?.parentElement ?? null);
    if (!el) return;
    const scroller = el.closest('.editor-main') as HTMLElement | null;
    const view = scroller?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
    const rect = el.getBoundingClientRect();
    // The panel covers the bottom of the editor; treat that strip as off screen.
    const panel = document.querySelector('.table-read-panel') as HTMLElement | null;
    const bottom = panel ? Math.min(view.bottom, panel.getBoundingClientRect().top) : view.bottom;
    if (rect.top < view.top + 40 || rect.bottom > bottom - 40) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  } catch (err) {
    console.warn('[tableRead] could not scroll to the line:', err);
  }
}

/**
 * Where a transaction moved things. Live co-writing replaces the whole document
 * with each edit, which would send every position to the end of the script, so
 * there it is the part that really differs.
 */
function movedBy(transaction: Transaction): Mapping {
  const sync = transaction.getMeta('y-sync$') as { isChangeOrigin?: boolean } | undefined;
  if (!sync?.isChangeOrigin) return transaction.mapping;
  const before = transaction.before.content;
  const after = transaction.doc.content;
  const start = before.findDiffStart(after);
  const end = before.findDiffEnd(after);
  if (start === null || !end) return new Mapping();
  // Repeated text can make the two ends overlap; push them back past the start.
  const overlap = Math.max(0, start - Math.min(end.a, end.b));
  return new Mapping([new StepMap([start, end.a + overlap - start, end.b + overlap - start])]);
}

/** Take up edits in the panel once the writer stops typing. */
function followEdits() {
  if (followTimer) clearTimeout(followTimer);
  followTimer = setTimeout(() => {
    followTimer = null;
    try {
      takeUpEdits();
    } catch (err) {
      console.warn('[tableRead] could not take up the edits to the script:', err);
    }
  }, FOLLOW_EDITS_MS);
}

/**
 * Show the script as it is now, on the same line as before. A read under way
 * takes up edits itself, at its next line; a background read keeps the script
 * it was given until Resume. The editor is left alone: marking it here could
 * blur a rehearsed speech as it is being typed.
 */
function takeUpEdits() {
  const ed = editorRef;
  const s = store();
  if (!ed || ed.isDestroyed || !stale || nativeRead || s.status === 'playing' || s.status === 'loading') return;
  const deleted = (l: ReadLine) => lineMapping.mapResult(l.from).deletedAcross;
  const lines = buildReadLines(ed.state.doc, readOptions());
  const lost = !!s.rehearsing && !lines.some((l) => l.speaker === s.rehearsing);
  // The cue may only be half retyped: wait, rather than end the rehearsal.
  if (lost && s.lines.some((l) => l.speaker === s.rehearsing && !deleted(l))) return;
  const line = s.lines[s.current];
  // A blank script, or another one in its place, has no line to stay on.
  const current = !line || s.lines.every(deleted) ? startLine(lines, ed) : lineIndexAt(lines, lineMapping.map(line.from));
  lineMapping = new Mapping();
  stale = false;
  reached = 0;
  if (anchor !== null) anchor = lines[current]?.from ?? null;
  store().patch({
    lines, current, word: null,
    ...(lost ? { rehearsing: null } : {}),
    ...(!lines.length && s.status === 'paused' ? { status: 'idle' as const } : {}),
  });
  if (lost) applyHidden();
  // New characters need a voice. Before the voices have loaded, prepare() casts them.
  if (engine) cast(lines);
}

function attach(editor: Editor) {
  if (editorRef === editor) return;
  detachEditor?.();
  editorRef = editor;
  const onTransaction = ({ transaction }: { transaction: Transaction }) => {
    if (!transaction.docChanged) return;
    stale = true;
    followEdits();
    const moved = movedBy(transaction);
    if (anchor !== null) anchor = moved.map(anchor);
    lineMapping.appendMapping(moved);
    // Sync and its appended housekeeping keep the native snapshot playing.
    // Still map the anchor and suppress obsolete highlights until a rebuild.
    const origin = transaction.getMeta('appendedTransaction') as Transaction | undefined;
    const sync = (origin ?? transaction).getMeta('y-sync$') as { isChangeOrigin?: boolean; isUndoRedoOperation?: boolean } | undefined;
    const localUndo = sync?.isUndoRedoOperation || transaction.getMeta('history$');
    if ((sync?.isChangeOrigin && !sync.isUndoRedoOperation) || (!localUndo && transaction.getMeta('addToHistory') === false)) {
      if (nativeRead) {
        store().patch({ word: null });
        highlight({ block: null, word: null });
      }
      return;
    }
    // Discard the immutable native snapshot on edits. A remote Play must not
    // resume obsolete text; Resume in the panel rebuilds from this anchor.
    const nativePending = controller && hasAndroidBackgroundRead() && activeEngineKind() === 'system';
    if ((nativeRead || nativePending) && (store().status === 'playing' || store().status === 'loading')) {
      abortCurrent();
      store().patch({ status: 'paused', word: null });
      highlight({ block: null, word: null });
    } else if (nativeRead) {
      abortCurrent();
      highlight({ block: null, word: null });
    }
  };
  editor.on('transaction', onTransaction);
  // Edits made during a read are still to be taken up when it pauses or ends.
  const unsubscribe = useTableReadStore.subscribe((state, previous) => {
    if (stale && state.status !== previous.status) followEdits();
  });
  detachEditor = () => {
    editor.off('transaction', onTransaction);
    unsubscribe();
    if (followTimer) clearTimeout(followTimer);
    followTimer = null;
    detachEditor = null;
  };
}

/** Rebuild the lines from the document as it is now. */
function refreshLines(): ReadLine[] {
  const ed = editorRef;
  if (!ed || ed.isDestroyed) return store().lines;
  const lines = buildReadLines(ed.state.doc, readOptions());
  lineMapping = new Mapping();
  stale = false;
  // A new, imported or sample script that doesn't have the rehearsed
  // character ends the rehearsal rather than hiding a stranger's lines.
  const who = store().rehearsing;
  if (who && !lines.some((l) => l.speaker === who)) {
    store().patch({ rehearsing: null, yourTurn: null, revealed: false, listening: false });
  }
  store().patch({ lines });
  applyHidden();
  return lines;
}

/**
 * Run Lines: hide the rehearsed character's speeches in the script, unless
 * they are shown in full, or the writer revealed the one they are on.
 */
function applyHidden() {
  const s = store();
  const mask = useVoiceSettingsStore.getState().options.rehearsalMask;
  if (!s.rehearsing || mask === 'show') { highlight({ hidden: null }); return; }
  let ranges = ownedRanges(s.lines, s.rehearsing);
  if (s.yourTurn && s.revealed) {
    const from = s.lines[s.yourTurn.start]?.from ?? -1;
    const to = s.lines[s.yourTurn.end]?.to ?? -1;
    ranges = ranges.filter((r) => r.from < from || r.to > to);
  }
  // The lines are from before any edit since they were built; follow those
  // edits so the blur lands on the same speeches.
  if (stale) {
    ranges = ranges
      .map((r) => ({ from: lineMapping.map(r.from, 1), to: lineMapping.map(r.to, -1) }))
      .filter((r) => r.to > r.from);
  }
  highlight({ hidden: ranges });
}

/**
 * Run Lines: wait while the writer says their speech, lines `start`–`end`.
 * Next ends the wait; with listening on, so does the microphone hearing the
 * line said and then quiet. Aborting the read ends it too.
 */
async function awaitTurn(signal: AbortSignal, start: number, end: number): Promise<void> {
  store().patch({ yourTurn: { start, end }, revealed: false, word: null });
  applyHidden();
  const listening = new AbortController();
  const listen = useVoiceSettingsStore.getState().options.rehearsalListen && listeningSupported();
  try {
    await new Promise<void>((resolve) => {
      turnDone = resolve;
      if (signal.aborted) { resolve(); return; }
      signal.addEventListener('abort', () => resolve(), { once: true });
      if (!listen) return;
      store().patch({ listening: true });
      listenForLine(listening.signal).then(resolve, (err) => {
        // No microphone: the read still waits, for Next. A failure that
        // arrives after the turn is over says nothing about this one.
        console.warn('[tableRead] could not listen for the line:', err);
        if (listening.signal.aborted) return;
        store().patch({ listening: false, error: t('tools:tableRead.rehearse.micFailed') });
      });
    });
  } finally {
    listening.abort();
    turnDone = null;
    store().patch({ yourTurn: null, revealed: false, listening: false });
    applyHidden();
  }
}

/** Run Lines: the writer has said their line; carry on. */
export function continueTurn() {
  turnDone?.();
}

/** Run Lines: show the line the writer is on, whatever the mask. */
export function revealTurn() {
  if (!store().yourTurn) return;
  store().patch({ revealed: true });
  applyHidden();
}

/** Run Lines: rehearse `who` (a character key), or stop rehearsing with null. */
export function setRehearsing(who: string | null) {
  const s = store();
  if (s.rehearsing === who) return;
  const playing = s.status === 'playing' || s.status === 'loading';
  if (playing) abortCurrent();
  store().patch({ rehearsing: who, yourTurn: null, revealed: false, listening: false, error: null });
  applyHidden();
  if (playing && editorRef) void run(store().current, 0);
}

/** Run Lines: re-apply the mask after it changes. */
export function refreshRehearsal() {
  applyHidden();
}

function abortCurrent() {
  runId++;
  turnDone?.();
  controller?.abort();
  controller = null;
  nativeRead?.dispose();
  nativeRead = null;
}

function syncNativeRead(state: BackgroundState) {
  const previous = store();
  const status = state.status;
  const index = Number.isInteger(state.index) ? state.index! : store().current;
  const line = store().lines[index];
  if (!line || index < 0 || index >= store().lines.length) return;
  const start = Math.max(0, Math.min(line.spoken.length, state.offset ?? 0));
  const end = Math.max(start, Math.min(line.spoken.length, state.end ?? start));
  reached = start;
  // Native playback can advance while collaborators edit. Resume must rebuild
  // at that newly reached line, mapped into the current document.
  anchor = lineMapping.map(line.from);
  const word = end > start && !stale ? spokenRangeToText(line, start, end) : null;
  store().patch({ status, current: index, word, error: status === 'error' ? backgroundReadError() : null });
  if (status === 'idle' || status === 'error') {
    highlight({ block: null, word: null });
    nativeRead?.dispose(); nativeRead = null; controller = null;
  } else if (!stale) {
    highlight({ block: { from: line.from, to: line.to }, word: end > start ? spokenRangeToDoc(line, start, end) : null });
    if (status === 'playing' && (previous.current !== index || previous.status === 'loading')) follow(line);
  }
}

async function ensureEngine(): Promise<TtsEngine> {
  const kind = activeEngineKind();
  if (engine && store().engineKind === kind && engine.kind === kind) return engine;
  const found = await engineFor(kind);
  engine = found.engine;
  voices = found.voices;
  store().patch({ engineKind: kind, engineLabel: found.engine.label, voices: found.voices });
  return engine;
}

/** What an export needs to record the script as a read would sound. */
export interface ReadVoicing {
  engine: TtsEngine;
  lines: ReadLine[];
  voiceFor: (line: ReadLine) => string | null;
  styleFor: (line: ReadLine) => string | undefined;
  /** The parenthetical alone, for providers that take it as a style or a tag. */
  directionFor: (line: ReadLine) => string | undefined;
  /** Milliseconds of silence after the line, as a read leaves it. */
  pauseAfter: (line: ReadLine) => number;
}

/**
 * The lines a read would speak, with the voice and delivery note for each,
 * cast exactly as the Table Read panel casts them.
 */
export async function readVoicing(doc: PMNode): Promise<ReadVoicing> {
  const eng = await ensureEngine();
  const lines = buildReadLines(doc, readOptions());
  const casting = cast(lines);
  return { engine: eng, lines, voiceFor: (line) => voiceFor(line, casting), styleFor, directionFor, pauseAfter };
}

/** Forget the engine, so the next read picks up changed settings. */
export function resetEngine() {
  engine?.dispose?.();
  engine = null;
  voices = [];
  store().patch({ engineKind: null, engineLabel: '', voices: [] });
}

async function run(startIndex: number, startOffset: number, targetPosition?: number) {
  abortCurrent();
  // An explicit jump chooses a different anchor from ordinary Resume. Set it
  // before awaiting voices so any intervening edits map that target too.
  if (targetPosition !== undefined) anchor = targetPosition;
  // Speeches written since the script was last marked are hidden from here on.
  if (store().rehearsing) applyHidden();
  const myRun = runId;
  const ac = new AbortController();
  controller = ac;
  const alive = () => myRun === runId && !ac.signal.aborted;

  let lines = store().lines;
  let i = startIndex;
  let offset = startOffset;
  let skipped = 0;
  store().patch({ status: engine ? 'playing' : 'loading', error: null });

  try {
    const eng = await ensureEngine();
    if (!alive()) return;
    // Run Lines waits between lines, which the background read can't do.
    if (hasAndroidBackgroundRead() && eng.id === 'native' && !store().rehearsing) {
      await nativePreparation;
      if (!alive()) return;
      if (stale) {
        const at = anchor; lines = refreshLines(); if (at !== null) i = lineIndexAt(lines, at); offset = 0;
      }
      if (!lines.length) { store().patch({ status: 'idle' }); return; }
      i = Math.max(0, Math.min(i, lines.length - 1));
      offset = Math.max(0, Math.min(offset, lines[i].spoken.length));
      anchor = lines[i].from; reached = offset;
      store().patch({ current: i, word: null });
      const casting = cast(lines);
      const rate = useVoiceSettingsStore.getState().options.rate;
      const background = new AndroidBackgroundRead((state) => { if (alive()) syncNativeRead(state); });
      nativeRead = background;
      try {
        await background.start(lines.map((line) => {
          const adjust = adjustFor(line);
          return { text: line.spoken, voice: voiceFor(line, casting), rate: rate * adjust.rate, pitch: adjust.pitch, gap: pauseAfter(line) };
        }), i, offset);
      } catch { throw new Error(backgroundReadError()); }
      return;
    }
    store().patch({ status: 'playing' });
    while (alive()) {
      if (stale && anchor !== null) {
        // The script was edited mid-read: rebuild, and find our place again.
        const at = anchor;
        lines = refreshLines();
        i = lineIndexAt(lines, at);
        offset = 0;
      }
      if (i >= lines.length) break;
      const line = lines[i];
      const who = store().rehearsing;
      if (who && lineOwner(line) === who) {
        // Run Lines: the writer's own speech. Wait for them instead of reading it.
        const end = turnEnd(lines, i, who);
        anchor = line.from;
        reached = 0;
        store().patch({ current: i });
        highlight({ block: { from: line.from, to: line.to }, word: null });
        follow(line);
        await awaitTurn(ac.signal, i, end);
        if (!alive()) return;
        if (stale) {
          // Edited while waiting: find the end of this speech in the new lines.
          const at = lineMapping.map(lines[end].from);
          lines = refreshLines();
          const idx = lineIndexAt(lines, at);
          i = lines[idx] && lineOwner(lines[idx]) === who ? turnEnd(lines, idx, who) + 1 : idx + 1;
          anchor = lines[i]?.from ?? null;
        } else {
          i = end + 1;
        }
        offset = 0;
        continue;
      }
      const casting = cast(lines);
      const voiceId = voiceFor(line, casting);
      const rate = useVoiceSettingsStore.getState().options.rate;
      anchor = line.from;
      reached = offset;
      store().patch({ current: i, word: null });
      highlight({ block: { from: line.from, to: line.to }, word: null });
      follow(line);

      const text = line.spoken.slice(offset);
      const base = offset;
      // Ask for this line before queueing the ones after it: an engine that
      // works one line at a time (Kokoro) would otherwise make the current
      // line wait behind the next two.
      const speaking = eng.speak(text, {
        voiceId,
        rate,
        pitch: 1,
        style: styleFor(line),
        direction: directionFor(line),
        adjust: adjustFor(line),
        lang: line.lang ?? null,
        signal: ac.signal,
        onWord: (s, e) => {
          if (!alive()) return;
          reached = base + s;
          store().patch({ word: spokenRangeToText(line, base + s, base + e) });
          highlight({ word: spokenRangeToDoc(line, base + s, base + e) });
        },
      });
      if (eng.prefetch) {
        for (let k = 1; k <= PREFETCH_AHEAD && i + k < lines.length; k++) {
          const next = lines[i + k];
          eng.prefetch(next.spoken, { voiceId: voiceFor(next, casting), rate, pitch: 1, style: styleFor(next), direction: directionFor(next) });
        }
      }
      try {
        await speaking;
        skipped = 0;
      } catch (err) {
        if (!(err instanceof LineNotReadError)) throw err;
        if (!alive()) return;
        // Several in a row is not about one line: stop rather than run silently through the script.
        if (++skipped >= MAX_SKIPPED_IN_A_ROW) throw err;
        store().patch({ error: t('messages:tts.lineSkipped', { provider: err.provider, line: line.spoken.length > 80 ? `${line.spoken.slice(0, 80)}…` : line.spoken }) });
      }
      if (!alive()) return;
      offset = 0;
      i++;
      await new Promise((r) => setTimeout(r, pauseAfter(line)));
    }
    if (alive()) {
      // Reached the end of the script.
      store().patch({ status: 'idle', word: null, current: 0 });
      highlight({ block: null, word: null });
      controller = null;
    }
  } catch (err) {
    if (!alive()) return;
    nativeRead?.dispose(); nativeRead = null;
    controller = null;
    if (err instanceof NeedsProviderError) {
      store().patch({ status: 'idle', needsProvider: true, error: null });
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    console.error('[tableRead] read stopped:', err);
    store().patch({ status: 'error', error: message, word: null });
  }
}

/**
 * Where a read starts: the line at the cursor — unless the cursor is on the
 * last line, which is where a freshly opened script leaves it, and a read
 * that starts by finishing would be no read at all.
 */
function startLine(lines: ReadLine[], editor: Editor): number {
  if (!lines.length) return 0;
  const at = lineIndexAt(lines, editor.state.selection.from);
  return at >= lines.length - 1 ? 0 : at;
}

/** Load the script into the panel without starting a read. */
export function prepare(editor: Editor) {
  attach(editor);
  automaticVoices = undefined;
  const lines = refreshLines();
  store().patch({ current: startLine(lines, editor), word: null });
  if (hasAndroidBackgroundRead() && !nativeRead) {
    nativePreparation = releaseAndroidBackgroundRead().catch(() => {});
  }
  // Find the voices now, so the cast list and the pickers can show who reads
  // whom before the first Play. A missing provider is not an error yet — the
  // writer has not asked to hear anything.
  ensureEngine()
    .then(() => cast(store().lines))
    .catch((err) => {
      if (!(err instanceof NeedsProviderError)) console.info('[tableRead] voices not ready yet:', err);
    });
}

/** Start reading at `index`, or at the cursor when not given. */
export function play(editor: Editor, index?: number) {
  // `index` points into the panel's line list, which edits since it was built
  // may have moved. Follow that line through them, as jumpTo does — but only
  // for this editor's snapshot; a new editor's document shares no positions.
  const previous = store().lines[index ?? -1];
  const target = previous && editorRef === editor && stale ? lineMapping.map(previous.from) : null;
  attach(editor);
  const lines = refreshLines();
  if (!lines.length) {
    store().patch({ status: 'error', error: 'There is nothing to read — the script has no lines Table Read can speak with the current settings.' });
    return;
  }
  const at = target !== null ? lineIndexAt(lines, target) : index ?? startLine(lines, editor);
  void run(Math.max(0, Math.min(at, lines.length - 1)), 0);
}

export function pause() {
  if (nativeRead) {
    void nativeRead.command('pause').catch(() => store().patch({ status: 'error', error: backgroundReadError() }));
    store().patch({ status: 'paused' });
    return;
  }
  if (store().status !== 'playing') return;
  abortCurrent();
  store().patch({ status: 'paused' });
}

export function resume() {
  const s = store();
  if (s.status !== 'paused' || !editorRef) return;
  if (nativeRead && !stale) { void nativeRead.command('play').catch(() => store().patch({ status: 'error', error: backgroundReadError() })); return; }
  if (stale) {
    // Edited while paused: start the current line again rather than mid-word.
    void run(s.current, 0);
    return;
  }
  void run(s.current, reached);
}

export function stop() {
  abortCurrent();
  turnDone?.();
  engine?.dispose?.();
  reached = 0;
  anchor = null;
  store().patch({ status: 'idle', word: null });
  highlight({ block: null, word: null });
}

/** Jump to a line; keeps playing if a read is under way. */
export function jumpTo(index: number) {
  const s = store();
  if (!s.lines.length) return;
  const i = Math.max(0, Math.min(index, s.lines.length - 1));
  if (nativeRead && !stale && s.status === 'playing') {
    void nativeRead.command('jump', i).catch(() => store().patch({ status: 'error', error: backgroundReadError() }));
    return;
  }
  const targetPosition = lineMapping.map(s.lines[i].from);
  if (s.status === 'playing' || s.status === 'loading') {
    void run(i, 0, targetPosition);
    return;
  }
  abortCurrent();
  reached = 0;
  const refresh = stale;
  const lines = refresh ? refreshLines() : s.lines;
  if (!lines.length) {
    anchor = null;
    store().patch({ current: 0, word: null, status: 'idle' });
    highlight({ block: null, word: null });
    return;
  }
  const current = refresh ? lineIndexAt(lines, targetPosition) : i;
  const line = lines[current];
  anchor = line.from;
  store().patch({ current, word: null, status: s.status === 'error' ? 'idle' : s.status });
  highlight({ block: { from: line.from, to: line.to }, word: null });
  if (store().rehearsing) applyHidden();
  follow(line);
}

export function step(delta: number) {
  jumpTo(store().current + delta);
}

/** First line of the next (+1) or previous (-1) scene; -1 from mid-scene goes to this scene's start. */
export function stepScene(delta: 1 | -1) {
  const { lines, current } = store();
  if (!lines.length) return;
  const scene = lines[current]?.sceneIndex ?? -1;
  if (delta > 0) {
    const next = lines.findIndex((l) => l.sceneIndex > scene);
    if (next >= 0) jumpTo(next);
    return;
  }
  const startOfThis = lines.findIndex((l) => l.sceneIndex === scene);
  const target = startOfThis < current ? scene : scene - 1;
  const idx = lines.findIndex((l) => l.sceneIndex === target);
  jumpTo(idx >= 0 ? idx : 0);
}

/** Apply a change in speed, voice or read settings to the line being read now. */
export function restartCurrentLine() {
  const s = store();
  if (s.status !== 'playing') return;
  void run(s.current, reached);
}

/** Rebuild the lines after the read settings change, keeping our place. */
export function rebuild() {
  if (!editorRef) return;
  const s = store();
  // The current line comes from the old snapshot; map it through any edits
  // since, or a collaborator's insert above would move the read backwards.
  const line = s.lines[s.current];
  const at = line ? lineMapping.map(line.from) : editorRef.state.selection.from;
  const lines = refreshLines();
  const idx = lines.length ? lineIndexAt(lines, at) : 0;
  if (s.status === 'playing') {
    void run(idx, 0);
  } else {
    if (nativeRead) { abortCurrent(); reached = 0; }
    store().patch({ current: idx, word: null });
  }
}

/** Say a short sample in a voice, for choosing one. Stops any read under way. */
export async function previewVoice(kind: 'system' | 'ai', voiceId: string | null, sample: string): Promise<void> {
  if (store().status === 'playing') pause();
  abortCurrent();
  const ac = new AbortController();
  controller = ac;
  const found = await engineFor(kind);
  await found.engine.speak(sample, {
    voiceId,
    rate: useVoiceSettingsStore.getState().options.rate,
    pitch: 1,
    signal: ac.signal,
  });
  if (controller === ac) controller = null;
}

/** Called when the editor goes away or the panel closes. */
export function teardown() {
  // The blur belongs to an open Table Read: closing it (or the editor going
  // away) shows the script in full again, with no control left to undo it.
  store().patch({ rehearsing: null, yourTurn: null, revealed: false, listening: false });
  highlight({ hidden: null });
  stop();
  detachEditor?.();
  editorRef = null;
}
