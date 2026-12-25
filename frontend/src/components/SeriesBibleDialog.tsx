/**
 * A project's Series Bible…: the Story Bible entries its scripts share,
 * opened from the project instead of from one script. The scripts are read
 * once, for their characters, their scenes and where each entry is named.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { JSONContent } from '@tiptap/react';
import type { ProjectInfo, ScriptMeta, ScriptResponse } from '../services/api';
import { namesInScript } from '../utils/projectRename';
import { scenesNaming } from '../utils/storyBible';
import { knowledgeScenes } from '../utils/storyKnowledge';
import { showToast } from './Toast';
import StoryBibleDialog, { type SeriesSource } from './StoryBibleDialog';

interface Props {
  project: ProjectInfo;
  /** The project's episodes in its order (utils/seriesReports, episodeScripts). */
  scripts: ScriptMeta[];
  readScript: (scriptId: string) => Promise<ScriptResponse>;
  onClose: () => void;
}

const SeriesBibleDialog: React.FC<Props> = ({ project, scripts: opened, readScript, onClose }) => {
  const { t } = useTranslation(['projects']);
  // The episodes as they were when the dialog opened, as Series Reports keeps them.
  const [scripts] = useState(opened);
  const [docs, setDocs] = useState<Map<string, JSONContent>>(new Map());

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const read = new Map<string, JSONContent>();
      const failed: string[] = [];
      for (const meta of scripts) {
        try {
          const { content } = await readScript(meta.id);
          read.set(meta.id, (content ?? { type: 'doc', content: [] }) as JSONContent);
        } catch (err) {
          console.error('[series bible] could not read', meta.title, err);
          failed.push(meta.title);
        }
        if (cancelled) return;
      }
      setDocs(read);
      if (failed.length) showToast(t('seriesReports.leftOut', { titles: failed.join(', ') }), 'error');
    })();
    return () => { cancelled = true; };
  }, [scripts, readScript, t]);

  const series = useMemo<SeriesSource>(() => ({
    project,
    scripts: scripts.map((s) => {
      const doc = docs.get(s.id);
      return { id: s.id, title: s.title, scenes: doc ? knowledgeScenes(doc) : null };
    }),
    characters: [...new Set([...docs.values()].flatMap((doc) => namesInScript(doc).characters))],
    scenesNaming: (name) => scripts.flatMap((s) => {
      const doc = docs.get(s.id);
      const scenes = doc ? scenesNaming(doc, name) : [];
      return scenes.length ? [{ title: s.title, scenes }] : [];
    }),
  }), [project, scripts, docs]);

  return <StoryBibleDialog editor={null} series={series} onClose={onClose} />;
};

export default SeriesBibleDialog;
