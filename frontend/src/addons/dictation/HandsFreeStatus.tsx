import { useEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/core';
import { useTranslation } from 'react-i18next';
import { FaMicrophone } from 'react-icons/fa';
import { showToast } from '../../components/Toast';
import { useProjectStore } from '../../stores/projectStore';
import { useTableReadStore } from '../../stores/tableReadStore';
import { modalPortalContainer, subscribeModalLayers } from '../../utils/modalAccessibility';
import { useHandsFree } from './handsFree';
import { onDeactivate } from './lifecycle';
import { disposeLocalRecognition } from './services/local';
import { isDictating } from './services/start';
import './DictationDialog.css';

/** Another window or a dialog is in front, so what is said is not meant for the script. */
const awayFromScript = () => !document.hasFocus() || modalPortalContainer() !== document.body;
const cancel = () => useHandsFree.getState().cancel();

/** Shows that the microphone is on, with a way to turn it off, and ends hands-free with the script. */
export default function HandsFreeStatus({ editor }: { editor: Editor | null }) {
  const { t } = useTranslation('addons');
  const project = useProjectStore((s) => s.currentProject?.id);
  const script = useProjectStore((s) => s.currentScriptId);
  const status = useHandsFree((s) => s.status);
  const stop = useHandsFree((s) => s.stop);
  const reading = useTableReadStore((s) => s.status === 'playing');
  const on = status !== null;
  // Everything behind an open dialog is inert, and Stop has to keep working.
  const container = useSyncExternalStore(subscribeModalLayers, modalPortalContainer);

  useEffect(() => {
    const unsubscribe = onDeactivate(cancel);
    return () => { unsubscribe(); cancel(); };
  }, [editor]);
  // An untitled script gets its id when it is first saved, and is still the same script.
  const open = useRef({ project, script });
  useEffect(() => {
    const before = open.current;
    open.current = { project, script };
    if (before.script && (before.script !== script || before.project !== project)) useHandsFree.getState().scriptReplaced();
  }, [project, script]);
  useEffect(() => () => { if (!isDictating()) disposeLocalRecognition(); }, []);
  useEffect(() => {
    if (!on) return;
    const hide = () => {
      if (!document.hidden) return;
      showToast(t('dictation.status.hidden'));
      stop();
    };
    const look = () => useHandsFree.getState().setAway(awayFromScript());
    look();
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('blur', look);
    window.addEventListener('focus', look);
    // A dialog takes the focus when it opens and gives it back when it closes.
    document.addEventListener('focusin', look);
    const unsubscribe = subscribeModalLayers(look);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('blur', look);
      window.removeEventListener('focus', look);
      document.removeEventListener('focusin', look);
      unsubscribe();
    };
  }, [on, stop, t]);

  return createPortal(
    <div className="push-to-talk">
      {/* Only on and off are announced: a screen reader's voice would reach the microphone. */}
      <span className="dictation-announcement" role="status">{on ? t('dictation.handsFree.on') : ''}</span>
      {on && (
        <span className="push-to-talk-pill">
          <FaMicrophone aria-hidden="true" />
          <span>{reading ? t('dictation.handsFree.tableRead') : status}</span>
          <button type="button" onClick={stop}>{t('dictation.handsFree.stop')}</button>
        </span>
      )}
    </div>,
    container,
  );
}
