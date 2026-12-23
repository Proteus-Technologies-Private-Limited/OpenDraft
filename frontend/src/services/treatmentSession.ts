/**
 * Loading and saving for the treatment editor.
 *
 * Goes through scriptApi, as the screenplay editor does: on the desktop and
 * mobile apps plain `api` is the library on this device, where a treatment in
 * a cloud project does not exist ("Script not found").
 */
import { t } from '../i18n';
import { useProjectStore } from '../stores/projectStore';
import { docHasAnyText } from '../utils/docText';
import type { ScriptResponse } from './api';
import { keepDeletedCloudScript, resolveOfflineCloudConflict } from './offlineCloud';
import { scriptApi } from './scriptApi';

export interface TreatmentDraft {
  title: string;
  content: Record<string, unknown>;
}

export interface ConflictChoice {
  kind: 'cloud' | 'device' | 'merged';
  /** The merge, or this device's version when it is not simply what is on screen. */
  content?: Record<string, unknown>;
  /** Letting the text of a treatment deleted from the cloud go has to be asked for. */
  whenDeleted?: 'remove' | 'refuse';
}

export interface SettledConflict {
  result: 'resolved' | 'removed';
  /** The version kept is not the one on screen, so the editor has to load it.
   *  Nothing more is saved until it has. */
  reload: boolean;
  /** Why the title could not be saved, which does not stop the text being settled. */
  renameError?: unknown;
}

export interface TreatmentSession {
  load: () => Promise<ScriptResponse>;
  /** Record what the editor shows once it has loaded. Nothing is saved before
   *  this: an editor whose load failed is blank, and must not replace the text. */
  opened: (draft: TreatmentDraft) => void;
  /** Save what changed since the last save. Throws when any of it could not be
   *  saved; that part is tried again by the next save. */
  save: (draft: TreatmentDraft) => Promise<void>;
  /** Settle a cloud conflict. Works from what is on screen rather than saving it
   *  first: a save the conflict itself makes impossible would leave no way out.
   *  Throws when it could not be settled, and saving then goes on as before. */
  settle: (draft: TreatmentDraft, choice: ConflictChoice) => Promise<SettledConflict>;
  /** Save a treatment deleted from the cloud as a new one there, and let the old
   *  one go. Returns the new treatment's id. */
  keepAsNew: (draft: TreatmentDraft) => Promise<string>;
}

export function openTreatmentSession(projectId: string, scriptId: string): TreatmentSession {
  let saved: { title: string; body: string } | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const write = async ({ title, content }: TreatmentDraft): Promise<void> => {
    if (!saved) return;
    const body = JSON.stringify(content);
    const renamed = title !== saved.title;
    const edited = body !== saved.body;
    if (!renamed && !edited) return;

    if (!useProjectStore.getState().isCloudScript(projectId, scriptId)) {
      await scriptApi.saveScript(projectId, scriptId, { title, content });
      saved = { title, body };
      return;
    }
    // Only a save of the text alone is kept on the device while offline. A
    // rename needs the cloud, so it goes by itself and cannot hold up the text.
    const failures: unknown[] = [];
    if (edited) {
      try {
        await scriptApi.saveScript(projectId, scriptId, { content });
        saved = { ...saved, body };
      } catch (error) { failures.push(error); }
    }
    if (renamed) {
      try {
        await scriptApi.saveScript(projectId, scriptId, { title });
        saved = { ...saved, title };
      } catch (error) { failures.push(error); }
    }
    if (failures.length) throw failures[0];
  };

  // One at a time, so each step is compared with what the last one stored, and
  // no save still under way can land on top of a settled conflict.
  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = queue.then(work);
    queue = run.catch(() => {});
    return run;
  }

  /** What is on screen, unless it is blank: then the stored text is what counts. */
  const textOf = (draft: TreatmentDraft) => docHasAnyText(draft.content) ? draft.content : undefined;

  const settle = async (draft: TreatmentDraft, { kind, content, whenDeleted = 'refuse' }: ConflictChoice): Promise<SettledConflict> => {
    const text = content ?? textOf(draft);
    if (kind === 'device' && !text && saved && docHasAnyText(JSON.parse(saved.body))) {
      throw new Error(t('story:treatment.cloud.blankUpload'));
    }
    let renameError: unknown;
    if (saved && draft.title !== saved.title) {
      try {
        await scriptApi.saveScript(projectId, scriptId, { title: draft.title });
        saved = { ...saved, title: draft.title };
      } catch (error) { renameError = error; }
    }
    const result = await resolveOfflineCloudConflict(projectId, scriptId, kind, text, undefined, whenDeleted);
    const onScreen = JSON.stringify(draft.content);
    const reload = kind !== 'device' || JSON.stringify(text) !== onScreen;
    // An autosave still waiting would put the old text over the version kept.
    if (reload) saved = null;
    else if (saved) saved = { ...saved, body: onScreen };
    return { result, reload, ...(renameError !== undefined && { renameError }) };
  };

  return {
    load: async () => {
      const script = await scriptApi.getScript(projectId, scriptId);
      // Shared since the project page listed it: only a live session can edit it.
      if (script.live) throw new Error(t('projects:view.sharedTreatment'));
      return script;
    },
    opened: ({ title, content }) => { saved = { title, body: JSON.stringify(content) }; },
    save: (draft) => enqueue(() => write(draft)),
    settle: (draft, choice) => enqueue(() => settle(draft, choice)),
    keepAsNew: (draft) => enqueue(async () => {
      const id = await keepDeletedCloudScript(projectId, scriptId, draft.title, textOf(draft));
      saved = null;
      return id;
    }),
  };
}
