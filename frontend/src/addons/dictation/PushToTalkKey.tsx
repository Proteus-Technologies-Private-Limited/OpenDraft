import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/core';
import { FaMicrophone } from 'react-icons/fa';
import { showToast } from '../../components/Toast';
import { useProjectStore } from '../../stores/projectStore';
import { matchesShortcut } from '../../utils/shortcuts';
import { onDeactivate } from './lifecycle';
import { createPushToTalk, pushToTalkAvailable, shortcutTaken } from './pushToTalk';
import { disposeLocalRecognition } from './services/local';
import { isDictating } from './services/start';
import { loadSettings } from './settings';
import './DictationDialog.css';

const MODIFIERS = ['Meta', 'Control', 'Alt', 'Shift'];

/** Listens for the push-to-talk keys while a script is open; draws only while a phrase is under way. */
export default function PushToTalkKey({ editor }: { editor: Editor | null }) {
  const project = useProjectStore((s) => s.currentProject?.id);
  const script = useProjectStore((s) => s.currentScriptId);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!editor || editor.isDestroyed || !pushToTalkAvailable()) return;
    const talk = createPushToTalk(editor, {
      status: setStatus,
      hint: (text) => showToast(text),
      problem: (text) => showToast(text, 'error'),
    });
    let heldCode = '';
    const down = (e: KeyboardEvent) => {
      if (talk.isHeld() && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        talk.cancel();
        return;
      }
      const spec = loadSettings().pushToTalk;
      if (!spec || !matchesShortcut(e, spec) || editor.isDestroyed || !editor.view.hasFocus() || shortcutTaken(spec)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      heldCode = e.code;
      talk.press();
    };
    // A Mac does not report a letter coming up while Command is down, so
    // letting go of a modifier ends the phrase as well.
    const up = (e: KeyboardEvent) => {
      if (e.code === heldCode || MODIFIERS.includes(e.key)) talk.release();
    };
    // Another window or tab has the keyboard now and the key's release will not be seen.
    const away = () => talk.release();
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', away);
    document.addEventListener('visibilitychange', away);
    const unsubscribe = onDeactivate(talk.cancel);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', away);
      document.removeEventListener('visibilitychange', away);
      unsubscribe();
      talk.cancel();
    };
  }, [editor, project, script]);

  // The loaded model outlives a switch between scripts, but not leaving the editor.
  useEffect(() => () => { if (!isDictating()) disposeLocalRecognition(); }, []);

  return createPortal(
    <div className="push-to-talk" role="status" aria-live="polite">
      {status !== null && <span className="push-to-talk-pill"><FaMicrophone aria-hidden="true" /><span>{status}</span></span>}
    </div>,
    document.body,
  );
}
