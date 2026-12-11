/**
 * Tools → Storyboard: picture frames for each scene, and for each shot within
 * it (utils/storyboard). Frames are kept on the scene heading or shot, so they
 * move with the scene and never print.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { registerModal } from '../utils/modalAccessibility';
import { docJSON, useEditorDoc } from '../hooks/useEditorTransactions';
import { useImageSrc } from '../hooks/useImageSrc';
import { useProjectStore } from '../stores/projectStore';
import { useSuggestModeStore } from '../stores/suggestModeStore';
import { hasAvContent } from '../utils/avDocument';
import { pickImageFile } from '../utils/avFrame';
import { buildImageAttrs } from '../utils/insertImage';
import { api } from '../services/api';
import { goToPosition } from '../utils/storyPanels';
import { uuid } from '../utils/uuid';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { savePdf } from '../utils/reportExport';
import { storyboardToPdf } from '../utils/storyboardPdf';
import {
  changeFrame, collectStoryboard, followPosition, frameCount, moveFrame, writeStoryboard, type StoryboardFrame,
} from '../utils/storyboard';

interface FrameProps {
  frame: StoryboardFrame;
  index: number;
  count: number;
  editable: boolean;
  onCaption(caption: string): void;
  onMove(by: number): void;
  onRemove(): void;
}

function Frame({ frame, index, count, editable, onCaption, onMove, onRemove }: FrameProps) {
  const { t, i18n } = useTranslation('tools');
  const { url, missing } = useImageSrc(frame);
  const caption = frame.caption;
  // Earlier is to the right in a right-to-left language.
  const [back, ahead] = i18n.dir() === 'rtl' ? ['▶', '◀'] : ['◀', '▶'];
  const number = t('storyboard.frameNumber', { number: index + 1 });
  return (
    <li className="storyboard-frame">
      <div className="storyboard-picture">
        {url ? <img src={url} alt={caption || number} loading="lazy" /> : <span>{missing ? t('storyboard.missing') : ''}</span>}
      </div>
      {editable ? (
        <textarea
          aria-label={t('storyboard.captionFor', { frame: number })}
          placeholder={t('storyboard.captionPlaceholder')}
          value={caption}
          rows={2}
          dir="auto"
          // Written to the script as you type, so closing the dialog (Esc too) loses nothing.
          onChange={(e) => onCaption(e.target.value)}
        />
      ) : (
        caption && <p className="storyboard-caption" dir="auto">{caption}</p>
      )}
      {editable && (
        <span className="storyboard-frame-buttons">
          <button type="button" onClick={() => onMove(-1)} disabled={index === 0} aria-label={t('storyboard.earlier', { frame: number })}>{back}</button>
          <button type="button" onClick={() => onMove(1)} disabled={index === count - 1} aria-label={t('storyboard.later', { frame: number })}>{ahead}</button>
          <button type="button" onClick={onRemove} aria-label={t('storyboard.removeFrame', { frame: number })}>{t('storyboard.remove')}</button>
        </span>
      )}
    </li>
  );
}

export default function StoryboardDialog({ editor, onClose }: { editor: Editor | null; onClose(): void }) {
  const { t } = useTranslation(['tools', 'common', 'messages', 'menu']);
  const dialog = useRef<HTMLDialogElement>(null);
  const restoreFocus = useRef(true);
  const mounted = useRef(true);
  const doc = useEditorDoc(editor);
  const project = useProjectStore((s) => s.currentProject);
  // Suggest Changes tracks text, not frames, so frames wait until it is off.
  const suggesting = useSuggestModeStore((s) => s.suggesting);
  const [busy, setBusy] = useState(false);
  const [withFramesOnly, setWithFramesOnly] = useState(false);
  const [exporting, setExporting] = useState(false);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const editable = !!editor && !editor.isDestroyed && editor.isEditable && !!project && !suggesting;
  const scenes = useMemo(() => (doc ? collectStoryboard(doc) : []), [doc]);
  const av = useMemo(() => !!doc && hasAvContent(docJSON(doc)), [doc]);
  const shown = withFramesOnly ? scenes.filter((s) => s.frames.length || s.shots.some((shot) => shot.frames.length)) : scenes;

  useEffect(() => {
    const opener = document.activeElement;
    const element = dialog.current;
    mounted.current = true;
    element?.showModal();
    const unregister = element ? registerModal(element) : () => {};
    return () => {
      mounted.current = false;
      element?.close();
      unregister();
      if (restoreFocus.current && opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  // Read at the moment of the change: the script may have become read-only, or Suggest Changes come on.
  const canEdit = () => !!editor && !editor.isDestroyed && editor.isEditable && !useSuggestModeStore.getState().suggesting;

  const change = (frameId: string, edit: (frames: StoryboardFrame[], index: number) => StoryboardFrame[], history = true) => {
    if (!editor || !canEdit()) return;
    try {
      changeFrame(editor, frameId, edit, { history });
    } catch (err) {
      console.error('[storyboard] could not change the frames', err);
      showToast(t('storyboard.changeFailed'), 'error');
    }
  };

  const addFrame = async (pos: number) => {
    if (!editor || !canEdit()) return;
    setBusy(true);
    // The writer can keep editing while the picture is picked and stored; the frame follows its scene or shot.
    const target = followPosition(editor, pos);
    // A picture stored but not yet in a frame: closed, made read-only or its scene deleted during the upload.
    let unused: { projectId: string; assetId: string } | null = null;
    try {
      const file = await pickImageFile();
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        showToast(t('messages:avFrame.notImage'), 'error');
        return;
      }
      // Checked again before anything is stored: a picture with nowhere to go would only take up room.
      const stillWanted = () => mounted.current && canEdit();
      if (!stillWanted()) return;
      if (target.current() === null) throw new Error(t('storyboard.targetGone'));
      const image = await buildImageAttrs(file, ['storyboard']);
      if (!image.assetId || !image.projectId) throw new Error(t('storyboard.notStored'));
      unused = { projectId: image.projectId, assetId: image.assetId };
      const at = target.current();
      if (!stillWanted()) return;
      if (at === null) throw new Error(t('storyboard.targetGone'));
      const frame: StoryboardFrame = { id: uuid(), assetId: image.assetId, projectId: image.projectId, filename: image.filename, caption: '' };
      writeStoryboard(editor, at, (frames) => [...frames, frame]);
      unused = null;
    } catch (err) {
      console.error('[storyboard] could not add the frame', err);
      showToast(t('storyboard.addFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      target.stop();
      if (unused) api.deleteAsset(unused.projectId, unused.assetId).catch((err) => console.warn('[storyboard] could not remove the unused picture', err));
      if (mounted.current) setBusy(false);
    }
  };

  const exportPdf = async () => {
    setExporting(true);
    try {
      const bytes = await storyboardToPdf(scenes, documentTitle, {
        title: t('storyboard.title'),
        frame: (number) => t('storyboard.frameNumber', { number }),
        missing: t('storyboard.missing'),
        page: (number, total) => t('storyboard.page', { number, total }),
      });
      if (await savePdf(bytes, t('storyboard.title'), documentTitle)) showToast(t('storyboard.exported'), 'success');
    } catch (err) {
      console.error('[storyboard] export failed', err);
      showToast(t('storyboard.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setExporting(false);
    }
  };

  const visit = (pos: number) => {
    restoreFocus.current = false;
    onClose();
    goToPosition(editor, pos + 1);
  };

  const strip = (pos: number, frames: StoryboardFrame[]) => (
    <>
      {frames.length > 0 && (
        <ol className="storyboard-frames">
          {frames.map((frame, i) => (
            <Frame
              key={frame.id}
              frame={frame}
              index={i}
              count={frames.length}
              editable={editable}
              // Kept out of Undo, as other scene details are: a step per keystroke would bury the script's own edits.
              onCaption={(caption) => change(frame.id, (list) => list.map((f) => (f.id === frame.id ? { ...f, caption } : f)), false)}
              onMove={(by) => change(frame.id, (list, at) => moveFrame(list, at, at + by))}
              onRemove={() => change(frame.id, (list) => list.filter((f) => f.id !== frame.id))}
            />
          ))}
        </ol>
      )}
      {editable && (
        <button type="button" className="storyboard-add" onClick={() => addFrame(pos)} disabled={busy}>
          {t('storyboard.addFrame')}
        </button>
      )}
    </>
  );

  return (
    <dialog ref={dialog} className="external-save-review storyboard-dialog" aria-labelledby="storyboard-title"
      aria-describedby="storyboard-intro" onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <h2 id="storyboard-title">{t('storyboard.title')}</h2>
      <p id="storyboard-intro">{t('storyboard.intro')}</p>
      {!project && <p>{t('storyboard.needsProject')}</p>}
      {project && editor && !editor.isEditable && <p>{t('storyboard.readOnly')}</p>}
      {project && editor?.isEditable && suggesting && <p>{t('storyboard.suggesting')}</p>}
      {av && <p>{t('storyboard.avNote', { command: t('menu:format.addReplaceFrame') })}</p>}
      {scenes.length === 0 ? (
        <p>{t('storyboard.noScenes')}</p>
      ) : (
        <>
          <div className="storyboard-controls">
            <span role="status">{busy ? t('storyboard.adding') : t('storyboard.count', { frames: frameCount(scenes), scenes: scenes.length })}</span>
            <label>
              <input type="checkbox" checked={withFramesOnly} onChange={(e) => setWithFramesOnly(e.target.checked)} />
              {t('storyboard.withFramesOnly')}
            </label>
          </div>
          {shown.map((scene) => (
            <section key={`scene-${scenes.indexOf(scene)}`} className="storyboard-scene" aria-label={scene.heading || t('storyboard.untitledScene')}>
              <h3>
                <button type="button" className="storyboard-heading" onClick={() => visit(scene.pos)} title={t('storyboard.goTo')} dir="auto">
                  {scene.number && <span className="storyboard-number">{scene.number}</span>}
                  {scene.heading || t('storyboard.untitledScene')}
                </button>
              </h3>
              {strip(scene.pos, scene.frames)}
              {scene.shots.map((shot, shotIndex) => (
                <div key={`shot-${shotIndex}`} className="storyboard-shot">
                  <h4>
                    <button type="button" className="storyboard-heading" onClick={() => visit(shot.pos)} title={t('storyboard.goTo')} dir="auto">
                      {shot.text || t('storyboard.untitledShot')}
                    </button>
                  </h4>
                  {strip(shot.pos, shot.frames)}
                </div>
              ))}
            </section>
          ))}
        </>
      )}
      <div className="dialog-actions">
        <button type="button" onClick={exportPdf} disabled={exporting || frameCount(scenes) === 0}>
          {exporting ? t('storyboard.exporting') : t('storyboard.exportPdf')}
        </button>
        <button type="button" onClick={onClose}>{t('common:close')}</button>
      </div>
    </dialog>
  );
}
