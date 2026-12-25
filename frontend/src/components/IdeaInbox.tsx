/**
 * The Idea Inbox: a box to write an idea in, the ideas not filed yet, and the
 * filed ones under their scripts. Shown on the project's Ideas tab and, with
 * the open script's editor, in Tools → Idea Inbox. See utils/ideaInbox.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { useTranslation } from 'react-i18next';
import { useIdeaStore } from '../stores/ideaStore';
import { projectApi } from '../services/projectApi';
import { scriptApi } from '../services/scriptApi';
import type { IdeaEntry, ScriptMeta } from '../services/api';
import { formatDate } from '../i18n/format';
import { linkableScenes, type LinkableScene } from '../utils/beatScenes';
import { fileIdea, newIdea, sceneOfIdea, scenesInContent, sortIdeas, type NumberedIdeaScene } from '../utils/ideaInbox';
import { uuid } from '../utils/uuid';
import { settleIdeaScenes, withSceneUid } from './ideaScenes';
import { PluginSlot } from './PluginSlot';
import { useSlotFilled } from './pluginSlotPanels';
import Select from './Select';
import { DraftText } from './StoryPanelParts';
import { showToast } from './Toast';

interface Props {
  projectId: string;
  /** The open script, when the inbox is shown over it. */
  editor?: Editor | null;
  scriptId?: string | null;
}

const draftKey = (projectId: string) => `opendraft:ideaDraft:${projectId}`;
const readDraft = (projectId: string): string => {
  try { return localStorage.getItem(draftKey(projectId)) ?? ''; } catch { return ''; }
};

const IdeaInbox: React.FC<Props> = ({ projectId, editor = null, scriptId = null }) => {
  const { t } = useTranslation(['story', 'common', 'menu']);
  const loadedFor = useIdeaStore((s) => s.projectId);
  const allIdeas = useIdeaStore((s) => s.ideas);
  const error = useIdeaStore((s) => s.error);
  const load = useIdeaStore((s) => s.load);
  const change = useIdeaStore((s) => s.change);
  const ideas = useMemo(() => (loadedFor === projectId ? allIdeas : []), [loadedFor, projectId, allIdeas]);
  const [scripts, setScripts] = useState<ScriptMeta[] | null>(null);
  const [text, setText] = useState(() => readDraft(projectId));
  const [adding, setAdding] = useState(false);
  const [filing, setFiling] = useState<string | null>(null);
  const canSpeak = useSlotFilled('text-field');
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let live = true;
    const read = () => {
      void load(projectId);
      projectApi.listScripts(projectId).then((list) => { if (live) setScripts(list); })
        .catch((err) => console.warn('[ideas] could not list the scripts', err));
    };
    read();
    // Ideas added on another device show when the writer comes back to this one.
    const shown = () => { if (!document.hidden) read(); };
    document.addEventListener('visibilitychange', shown);
    return () => { live = false; document.removeEventListener('visibilitychange', shown); };
  }, [projectId, load]);

  useEffect(() => {
    if (editor && !editor.isDestroyed && scriptId) settleIdeaScenes(editor, projectId, scriptId, ideas);
  }, [editor, projectId, scriptId, ideas]);

  // What is typed is kept until it is stored, so an idea written with no connection is not lost.
  useEffect(() => {
    try {
      if (text) localStorage.setItem(draftKey(projectId), text);
      else localStorage.removeItem(draftKey(projectId));
    } catch { /* the box still holds it */ }
  }, [projectId, text]);

  const save = async (apply: (list: IdeaEntry[]) => IdeaEntry[]): Promise<boolean> => {
    try {
      await change(projectId, apply);
      return true;
    } catch (err) {
      console.error('[ideas] could not save', err);
      showToast(t('ideas.saveFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
      return false;
    }
  };

  const add = async () => {
    if (!text.trim() || adding) return;
    setAdding(true);
    const idea = newIdea(uuid(), text, new Date());
    if (await save((list) => [...list, idea])) setText('');
    setAdding(false);
    box.current?.focus();
  };

  const edit = (id: string, value: string) => {
    if (!value.trim()) return false;
    void save((list) => list.map((i) => (i.id === id ? { ...i, text: value.trim() } : i)));
  };

  const remove = async (idea: IdeaEntry) => {
    if (!await save((list) => list.filter((i) => i.id !== idea.id))) return;
    showToast(t('ideas.deleted'), 'info', {
      label: t('menu:edit.undo'),
      run: () => { void save((list) => (list.some((i) => i.id === idea.id) ? list : [...list, idea])); },
    });
  };

  const file = async (idea: IdeaEntry, target: string, scene: NumberedIdeaScene | LinkableScene | null) => {
    const placed = scene && editor && 'pos' in scene ? withSceneUid(editor, scene) : scene;
    const place = target ? { scriptId: target, scene: placed } : null;
    if (await save((list) => list.map((i) => (i.id === idea.id ? fileIdea(i, place) : i)))) setFiling(null);
  };

  const sorted = useMemo(() => sortIdeas(ideas, scripts ?? []), [ideas, scripts]);
  const openScenes = editor && !editor.isDestroyed ? linkableScenes(editor.state.doc) : null;

  const row = (idea: IdeaEntry, filed: boolean) => {
    const known = filed && idea.script_id === scriptId ? openScenes : null;
    const scene = known ? sceneOfIdea(idea, known) : null;
    const heading = scene?.heading ?? idea.scene_heading;
    return (
      <li key={idea.id} className="idea-row">
        <DraftText multiline className="idea-text" value={idea.text} aria-label={t('ideas.idea')} onCommit={(value) => edit(idea.id, value)} />
        <div className="idea-row-foot">
          <span className="idea-place">
            {filed
              ? !heading ? t('ideas.wholeScript') : known && !scene ? t('ideas.sceneGone', { scene: heading }) : heading
              : formatDate(idea.created, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
          </span>
          <button type="button" className="sp-btn" aria-expanded={filing === idea.id}
            disabled={!scripts?.length} onClick={() => setFiling(filing === idea.id ? null : idea.id)}>
            {filed ? t('ideas.move') : t('ideas.fileUnder')}
          </button>
          <button type="button" className="sp-icon-btn" title={t('ideas.delete')} aria-label={t('ideas.delete')} onClick={() => { void remove(idea); }}>
            &times;
          </button>
        </div>
        {filing === idea.id && scripts && (
          <FileForm projectId={projectId} idea={idea} filed={filed} scripts={scripts} editor={editor} scriptId={scriptId}
            onFile={(target, chosen) => { void file(idea, target, chosen); }} onCancel={() => setFiling(null)} />
        )}
      </li>
    );
  };

  return (
    <div className="idea-inbox">
      <form className="idea-new" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <textarea
          ref={box}
          className="sp-textarea"
          rows={3}
          value={text}
          aria-label={t('ideas.newIdea')}
          placeholder={t('ideas.placeholder')}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) { e.preventDefault(); void add(); }
          }}
        />
        <div className="idea-new-actions">
          <PluginSlot slot="text-field" props={{
            editor,
            insertText: (spoken: string) => setText((now) => (now.trim() ? `${now.trimEnd()} ${spoken}` : spoken)),
          }} />
          {!canSpeak && <span className="sp-note">{t('ideas.voiceHint')}</span>}
          <button type="submit" className="sp-btn sp-btn-primary idea-add" disabled={!text.trim() || adding}>{t('ideas.add')}</button>
        </div>
      </form>

      {error && <p role="alert">{t('ideas.loadFailed', { message: error })}</p>}

      {/* Until the scripts are listed, a filed idea cannot be told from one whose script is gone. */}
      {scripts && (
        <>
          <h3 className="idea-group">{t('ideas.unsorted')} <span className="sp-sec-count">{sorted.unsorted.length}</span></h3>
          {sorted.unsorted.length
            ? <ul className="idea-list">{sorted.unsorted.map((idea) => row(idea, false))}</ul>
            : <p className="sp-note">{t('ideas.empty')}</p>}
          {sorted.filed.map((group) => (
            <React.Fragment key={group.scriptId}>
              <h3 className="idea-group">{group.title} <span className="sp-sec-count">{group.ideas.length}</span></h3>
              <ul className="idea-list">{group.ideas.map((idea) => row(idea, true))}</ul>
            </React.Fragment>
          ))}
        </>
      )}
    </div>
  );
};

const FileForm: React.FC<{
  projectId: string;
  idea: IdeaEntry;
  filed: boolean;
  scripts: ScriptMeta[];
  editor: Editor | null;
  scriptId: string | null;
  onFile: (scriptId: string, scene: NumberedIdeaScene | LinkableScene | null) => void;
  onCancel: () => void;
}> = ({ projectId, idea, filed, scripts, editor, scriptId, onFile, onCancel }) => {
  const { t } = useTranslation(['story', 'common', 'menu']);
  const [target, setTarget] = useState(() => (filed ? idea.script_id : scripts.find((s) => s.id === scriptId)?.id ?? scripts[0].id));
  const [read, setRead] = useState<{ scriptId: string; scenes: NumberedIdeaScene[]; failed: boolean } | null>(null);
  // The scene picked for a script; until one is, the scene it is in or the cursor's.
  const [picked, setPicked] = useState<{ scriptId: string; index: string } | null>(null);
  const isOpen = !!editor && !editor.isDestroyed && target === scriptId;

  useEffect(() => {
    if (!target || isOpen) return;
    let live = true;
    scriptApi.getScript(projectId, target).then(
      (script) => { if (live) setRead({ scriptId: target, scenes: scenesInContent(script.content), failed: false }); },
      (err) => {
        console.warn('[ideas] could not read the script’s scenes', err);
        if (live) setRead({ scriptId: target, scenes: [], failed: true });
      },
    );
    return () => { live = false; };
  }, [projectId, target, isOpen]);

  const scenes: Array<NumberedIdeaScene | LinkableScene> = isOpen ? linkableScenes(editor.state.doc)
    : read?.scriptId === target ? read.scenes : [];
  const suggested = (): string => {
    if (filed && target === idea.script_id) return String(sceneOfIdea(idea, scenes)?.index ?? '');
    if (!isOpen) return '';
    const head = editor.state.selection.head;
    return String(linkableScenes(editor.state.doc).filter((s) => s.pos <= head).pop()?.index ?? '');
  };
  const scene = picked?.scriptId === target ? picked.index : suggested();
  const loading = !!target && !isOpen && read?.scriptId !== target;

  return (
    <div className="idea-file">
      <label>
        {t('ideas.script')}
        <Select className="sp-select" value={target} onChange={(e) => setTarget(e.target.value)}>
          {filed && <option value="">{t('ideas.unsorted')}</option>}
          {scripts.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
        </Select>
      </label>
      {target && (
        <label>
          {t('ideas.scene')}
          <Select className="sp-select" value={scene} disabled={loading} onChange={(e) => setPicked({ scriptId: target, index: e.target.value })}>
            <option value="">{t('ideas.wholeScript')}</option>
            {scenes.map((s) => <option key={s.index} value={String(s.index)}>{`${s.number}. ${s.heading}`}</option>)}
          </Select>
        </label>
      )}
      {read?.failed && read.scriptId === target && <span role="alert">{t('ideas.scenesFailed')}</span>}
      <div className="idea-file-actions">
        <button type="button" className="sp-btn sp-btn-primary" disabled={loading}
          onClick={() => onFile(target, scenes.find((s) => String(s.index) === scene) ?? null)}>
          {t('ideas.file')}
        </button>
        <button type="button" className="sp-btn" onClick={onCancel}>{t('common:cancel')}</button>
      </div>
    </div>
  );
};

export default IdeaInbox;
