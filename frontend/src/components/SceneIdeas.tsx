/** The ideas filed under a scene, in Scene Details, and a way to file another there. */
import React, { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { useTranslation } from 'react-i18next';
import { useIdeaStore } from '../stores/ideaStore';
import { useProjectStore } from '../stores/projectStore';
import { isSharedProjectId, type IdeaEntry, type ScriptMeta } from '../services/api';
import { projectApi } from '../services/projectApi';
import { linkableScenes } from '../utils/beatScenes';
import { fileIdea, hasScene, sceneOfIdea, sortIdeas } from '../utils/ideaInbox';
import { takeCharacters } from '../utils/textSegmentation';
import { settleIdeaScenes, withSceneUid } from './ideaScenes';
import Select from './Select';
import { showToast } from './Toast';

/** The start of an idea, to tell it apart in a list. */
const shortText = (text: string) => {
  const line = text.replace(/\s+/g, ' ');
  const start = takeCharacters(line, 70);
  return start.length < line.length ? `${start}…` : line;
};

const SceneIdeas: React.FC<{ editor: Editor; projectId: string; scenePos: number }> = ({ editor, projectId, scenePos }) => {
  const { t } = useTranslation('story');
  const scriptId = useProjectStore((s) => s.currentScriptId);
  const loadedFor = useIdeaStore((s) => s.projectId);
  const ideas = useIdeaStore((s) => s.ideas);
  const load = useIdeaStore((s) => s.load);
  const change = useIdeaStore((s) => s.change);
  // The inbox belongs to the project's owner.
  const mine = !!projectId && !!scriptId && !isSharedProjectId(projectId);

  const [listed, setListed] = useState<{ projectId: string; scripts: ScriptMeta[] } | null>(null);

  useEffect(() => {
    if (!mine) return;
    let live = true;
    void load(projectId);
    projectApi.listScripts(projectId).then((scripts) => { if (live) setListed({ projectId, scripts }); })
      .catch((err) => console.warn('[ideas] could not list the scripts', err));
    return () => { live = false; };
  }, [mine, projectId, load]);
  useEffect(() => {
    if (mine && loadedFor === projectId && !editor.isDestroyed) settleIdeaScenes(editor, projectId, scriptId, ideas);
  }, [mine, loadedFor, editor, projectId, scriptId, ideas]);

  if (!mine || loadedFor !== projectId || editor.isDestroyed) return null;
  const scenes = linkableScenes(editor.state.doc);
  const scene = scenes.find((s) => s.pos === scenePos);
  if (!scene) return null;
  const here = ideas.filter((i) => i.script_id === scriptId && hasScene(i) && sceneOfIdea(i, scenes)?.pos === scenePos);
  // With the scripts listed, an idea whose script was deleted is waiting too, as in the inbox.
  const waiting = listed?.projectId === projectId
    ? sortIdeas(ideas.filter((i) => i.script_id !== scriptId), listed.scripts).unsorted
    : ideas.filter((i) => !i.script_id);
  if (!here.length && !waiting.length) return null;

  const place = (idea: IdeaEntry | undefined, filed: boolean) => {
    if (!idea) return;
    const target = filed ? { scriptId, scene: withSceneUid(editor, scene) } : null;
    change(projectId, (list) => list.map((i) => (i.id === idea.id ? fileIdea(i, target) : i))).catch((err) => {
      console.error('[ideas] could not save', err);
      showToast(t('ideas.saveFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    });
  };

  return (
    <>
      <div className="sp-sec">{t('ideas.sceneSection')} <span className="sp-sec-count">{here.length}</span></div>
      {here.length > 0 && (
        <ul className="idea-list">
          {here.map((idea) => (
            <li key={idea.id} className="idea-row idea-row-scene">
              <span className="idea-text">{idea.text}</span>
              <button type="button" className="sp-icon-btn" title={t('ideas.unfile')} aria-label={t('ideas.unfile')} onClick={() => place(idea, false)}>
                &times;
              </button>
            </li>
          ))}
        </ul>
      )}
      {waiting.length > 0 && (
        <Select className="sp-select sp-select-dashed" value="" aria-label={t('ideas.pick')}
          onChange={(e) => place(waiting.find((i) => i.id === e.target.value), true)}>
          <option value="">{t('ideas.pick')}</option>
          {waiting.map((i) => <option key={i.id} value={i.id}>{shortText(i.text)}</option>)}
        </Select>
      )}
    </>
  );
};

export default SceneIdeas;
