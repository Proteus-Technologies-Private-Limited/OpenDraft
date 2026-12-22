/**
 * Loading and saving for the treatment editor.
 *
 * Goes through scriptApi, as the screenplay editor does: on the desktop and
 * mobile apps plain `api` is the library on this device, where a treatment in
 * a cloud project does not exist ("Script not found").
 */
import { t } from '../i18n';
import { useProjectStore } from '../stores/projectStore';
import type { ScriptResponse } from './api';
import { scriptApi } from './scriptApi';

export interface TreatmentDraft {
  title: string;
  content: Record<string, unknown>;
}

export interface TreatmentSession {
  load: () => Promise<ScriptResponse>;
  /** Record what the editor shows once it has loaded. Nothing is saved before
   *  this: an editor whose load failed is blank, and must not replace the text. */
  opened: (draft: TreatmentDraft) => void;
  /** Save what changed since the last save. Throws when any of it could not be
   *  saved; that part is tried again by the next save. */
  save: (draft: TreatmentDraft) => Promise<void>;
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

  return {
    load: async () => {
      const script = await scriptApi.getScript(projectId, scriptId);
      // Shared since the project page listed it: only a live session can edit it.
      if (script.live) throw new Error(t('projects:view.sharedTreatment'));
      return script;
    },
    opened: ({ title, content }) => { saved = { title, body: JSON.stringify(content) }; },
    save: (draft) => {
      // One at a time, so each save is compared with what the last one stored.
      const run = queue.then(() => write(draft));
      queue = run.catch(() => {});
      return run;
    },
  };
}
