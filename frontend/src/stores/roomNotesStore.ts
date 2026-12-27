/**
 * The project's writers' room notes, shared by the project's Room Notes tab,
 * Tools → Idea Inbox and the Series Reports (utils/roomNotes).
 *
 * As with the Idea Inbox, each change is made to the list as it is stored at
 * that moment, one save at a time.
 *
 * A session's notes are typed for as long as the room sits, so they are saved
 * as the writer pauses rather than when they leave the box, and kept on the
 * device until then: closing the window or losing the connection mid-session
 * loses nothing.
 */
import { create } from 'zustand';
import { wakeDeviceProjectSync } from '../services/deviceProjectSync';
import { projectApi, RoomNotesUnsupportedError } from '../services/projectApi';
import { t } from '../i18n';
import { keptWith, putAround, readRoomNotes, type NotesAround, type RoomSession } from '../utils/roomNotes';

/** Notes typed and not stored yet. */
interface NotesDraft {
  text: string;
  /** The stored notes it was typed over, to tell when they have changed elsewhere. */
  base: string;
  /** The session as last seen, put back if it was deleted elsewhere meanwhile. */
  session: RoomSession;
  /** What saves that failed had sent: one whose reply was lost may be stored all the same. */
  tried?: Tried[];
}
/** Notes as sent, and the part of them that was not typed here. */
interface Tried extends NotesAround { notes: string }
type Drafts = Record<string, NotesDraft>;

interface RoomNotesState {
  projectId: string | null;
  sessions: RoomSession[];
  /** False until the project's sessions have been read once. */
  ready: boolean;
  error: string | null;
  /** By session id, for the project shown. */
  drafts: Drafts;
  /** Why the typed notes could not be stored, until they are. */
  unsaved: string | null;
  load: (projectId: string) => Promise<void>;
  /** Store a change. Rejects when it could not be stored. */
  change: (projectId: string, apply: (sessions: RoomSession[]) => RoomSession[]) => Promise<void>;
  /** Take what was typed in a session's notes, and store it at the next pause. */
  typeNotes: (projectId: string, session: RoomSession, text: string) => void;
  /** Store the typed notes now. Never rejects: they stay a draft, and `unsaved` says why. */
  saveNotes: (projectId: string) => Promise<void>;
  /** Delete a session with anything typed in it, and return it as it was. Rejects when it could not be deleted. */
  remove: (projectId: string, session: RoomSession) => Promise<RoomSession>;
}

const PAUSE_MS = 1500;

const draftKey = (projectId: string) => `opendraft:roomNotesDraft:${projectId}`;
function readDrafts(projectId: string): Drafts {
  try { return JSON.parse(localStorage.getItem(draftKey(projectId)) ?? '{}') as Drafts; } catch { return {}; }
}
function keepDrafts(projectId: string, drafts: Drafts) {
  try {
    if (Object.keys(drafts).length) localStorage.setItem(draftKey(projectId), JSON.stringify(drafts));
    else localStorage.removeItem(draftKey(projectId));
  } catch { /* the box still holds it */ }
}

/** A draft put into the notes as they are stored now, keeping what was written on another device since. */
function withDraft(stored: string, draft: NotesDraft): Tried {
  const around = draft.tried?.find((sent) => sent.notes === stored)
    ?? (stored === draft.text ? { before: '', after: '' } : keptWith(draft.base, stored));
  return { before: around.before, after: around.after, notes: putAround(draft.text, around) };
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

let queue: Promise<unknown> = Promise.resolve();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export const useRoomNotesStore = create<RoomNotesState>((set, get) => {
  /** After the saves under way, so a slow read never puts back an older list. */
  const inTurn = <T,>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work);
    queue = run.catch(() => {});
    return run;
  };
  const draftsOf = (projectId: string) => (get().projectId === projectId ? get().drafts : readDrafts(projectId));
  const setDrafts = (projectId: string, drafts: Drafts) => {
    if (get().projectId === projectId) set({ drafts });
    keepDrafts(projectId, drafts);
  };
  const store = async (projectId: string, apply: (sessions: RoomSession[]) => RoomSession[]) => {
    let sessions: RoomSession[];
    try {
      sessions = await projectApi.changeRoomNotes(projectId, apply);
    } catch (err) {
      throw err instanceof RoomNotesUnsupportedError ? new Error(t('story:room.serverTooOld')) : err;
    }
    wakeDeviceProjectSync(projectId);
    if (get().projectId === projectId) set({ sessions, ready: true, error: null });
  };
  const stopTimer = (projectId: string) => {
    clearTimeout(timers.get(projectId));
    timers.delete(projectId);
  };

  return {
    projectId: null,
    sessions: [],
    ready: false,
    error: null,
    drafts: {},
    unsaved: null,

    load: (projectId) => {
      if (get().projectId !== projectId) set({ projectId, sessions: [], ready: false, error: null, drafts: readDrafts(projectId), unsaved: null });
      return inTurn(async () => {
        try {
          const project = await projectApi.getProject(projectId);
          if (get().projectId !== projectId) return;
          set({ sessions: readRoomNotes(project.properties?.room_notes), ready: true, error: null });
        } catch (err) {
          console.warn('[room notes] could not load', err);
          if (get().projectId === projectId) set({ error: message(err) });
          return;
        }
        // Notes left from a session that could not be stored at the time.
        if (Object.keys(get().drafts).length && !timers.has(projectId)) void get().saveNotes(projectId);
      });
    },

    change: (projectId, apply) => inTurn(() => store(projectId, apply)),

    typeNotes: (projectId, session, text) => {
      const drafts = draftsOf(projectId);
      setDrafts(projectId, { ...drafts, [session.id]: { ...(drafts[session.id] ?? { base: session.notes }), text, session } });
      stopTimer(projectId);
      timers.set(projectId, setTimeout(() => { void get().saveNotes(projectId); }, PAUSE_MS));
    },

    saveNotes: (projectId) => {
      stopTimer(projectId);
      return inTurn(async () => {
        // Read in turn, so a save that waited for another sends what is typed now.
        const sent = draftsOf(projectId);
        if (!Object.keys(sent).length) return;
        const stored = new Map<string, Tried>();
        try {
          await store(projectId, (list) => {
            stored.clear();
            const missing = Object.values(sent).filter((d) => !list.some((s) => s.id === d.session.id)).map((d) => d.session);
            return [...list, ...missing].map((s) => {
              const draft = sent[s.id];
              if (!draft) return s;
              const saved = withDraft(s.notes, draft);
              stored.set(s.id, saved);
              return { ...s, notes: saved.notes };
            });
          });
        } catch (err) {
          console.error('[room notes] could not save the notes', err);
          setDrafts(projectId, Object.fromEntries(Object.entries(draftsOf(projectId)).map(([id, draft]) => {
            const attempt = stored.get(id);
            return [id, attempt ? { ...draft, tried: [...(draft.tried ?? []), attempt] } : draft];
          })));
          if (get().projectId === projectId) set({ unsaved: message(err) });
          return;
        }
        // What was typed while the save was on its way is still to be stored.
        const left: Drafts = {};
        for (const [id, draft] of Object.entries(draftsOf(projectId))) {
          const saved = stored.get(id);
          if (!saved) left[id] = draft;
          else if (draft.text !== sent[id].text) left[id] = { session: draft.session, base: saved.notes, text: putAround(draft.text, saved) };
        }
        setDrafts(projectId, left);
        if (get().projectId === projectId) set({ unsaved: null });
      });
    },

    remove: (projectId, session) => inTurn(async () => {
      // As it is stored now: notes saved a moment ago are not in the copy on screen yet.
      let gone = session;
      await store(projectId, (list) => {
        gone = list.find((s) => s.id === session.id) ?? session;
        return list.filter((s) => s.id !== session.id);
      });
      // In the same turn, or a save waiting behind this one would put the session back.
      const { [session.id]: draft, ...rest } = draftsOf(projectId);
      setDrafts(projectId, rest);
      return draft ? { ...gone, notes: withDraft(gone.notes, draft).notes } : gone;
    }),
  };
});
