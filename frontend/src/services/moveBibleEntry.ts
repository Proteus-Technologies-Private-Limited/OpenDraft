/**
 * Moving a Story Bible entry between the open script and its project.
 *
 * The two are saved separately, so the entry is put, and saved, where it is
 * going before it is taken from where it was: whatever fails or closes in
 * between, it is in at least one of them. An entry left in both shows once,
 * as the shared one (utils/seriesBible, allEntries).
 *
 * A save can take a while, and the writer, a co-writer or another script can
 * change either list meanwhile. So every step edits its list as it is by
 * then, and a change made to the copy that goes is carried to the one that stays.
 */
import { removeEntry, type BibleEntry } from '../utils/storyBible';
import { forSeries, putInScript, putInSeries, takeFromScript, withChanges, type HomeScript } from '../utils/seriesBible';

type Edit = (list: BibleEntry[]) => BibleEntry[];

/** The open script's own list. */
export interface ScriptBible {
  script: HomeScript;
  /** Whether the script the move began in is still the open one. */
  isOpen: () => boolean;
  read: () => BibleEntry[];
  /** False when the change could not be made. */
  change: (edit: Edit) => boolean;
  /** Save the script; resolves to whether it was. */
  save: () => Promise<boolean>;
}

/** The project's shared list. */
export interface SharedBible {
  read: () => BibleEntry[];
  /** Resolves to whether the change was saved; one that was not is taken back. */
  change: (edit: Edit) => Promise<boolean>;
}

let moves: Promise<unknown> = Promise.resolve();

/** Move an entry, after any move still under way. */
export function moveBibleEntry(id: string, to: 'script' | 'series', own: ScriptBible, shared: SharedBible): Promise<void> {
  const move = moves.then(() => (to === 'series' ? toSeries(id, own, shared) : toScript(id, own, shared)));
  moves = move.catch(() => undefined);
  return move;
}

const find = (list: BibleEntry[], id: string) => list.find((e) => e.id === id);

async function toSeries(id: string, own: ScriptBible, shared: SharedBible): Promise<void> {
  if (!own.isOpen()) return;
  const script = own.read();
  const entry = find(script, id);
  if (!entry) return;
  const sent = forSeries(entry, own.script);
  if (!await shared.change((list) => putInSeries(list, sent, script)) || !own.isOpen()) return;
  // Changed in the script by a co-writer, who cannot see the shared copy.
  const now = find(own.read(), id);
  if (now && JSON.stringify(now) !== JSON.stringify(entry)) {
    const after = forSeries(now, own.script);
    const carried = await shared.change((list) => list.map((e) => (e.id === id ? withChanges(e, sent, after) : e)));
    if (!carried || !own.isOpen()) return;
  }
  own.change((list) => takeFromScript(list, id));
}

async function toScript(id: string, own: ScriptBible, shared: SharedBible): Promise<void> {
  if (!own.isOpen()) return;
  const series = shared.read();
  const entry = find(series, id);
  if (!entry || !own.change((list) => putInScript(list, id, series))) return;
  // Only the entry goes: what the script's other entries link to is still shared.
  const undo = () => own.change((list) => list.filter((e) => e.id !== id));
  if (!await own.save()) {
    if (own.isOpen()) undo();
    return;
  }
  let removed: BibleEntry | undefined;
  const gone = await shared.change((list) => {
    removed = find(list, id);
    return removeEntry(list, id);
  });
  if (!own.isOpen()) return;
  if (!gone) {
    undo();
    await own.save();
    return;
  }
  // Changed as the shared entry while the script was being saved.
  if (removed && JSON.stringify(removed) !== JSON.stringify(entry)) {
    const after = removed;
    own.change((list) => list.map((e) => (e.id === id ? withChanges(e, entry, after) : e)));
    await own.save();
  }
}
