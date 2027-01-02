import { peekSessionDoc } from '../utils/sessionDoc';
import { isProjectsScreen } from '../utils/reviewScreens';
import { useEditorStore } from '../stores/editorStore';
import { useVoiceNoteStore } from './voiceNotes';

// A close handler that saves on a best-effort basis cannot authorize restart.
// The mounted editor also knows about untitled drafts and live collaboration.
let editorReady: (() => boolean) | null = null;

export function setUpdateGuard(ready: () => boolean): () => void {
  editorReady = ready;
  return () => { if (editorReady === ready) editorReady = null; };
}

export function safeToRestart(path: string): boolean {
  if (useVoiceNoteStore.getState().status !== 'idle') return false;
  const status = useEditorStore.getState().saveStatus;
  if (status !== 'idle' && status !== 'saved') return false;
  if (peekSessionDoc()) return false;
  if (editorReady) return editorReady();
  // Other editors (including treatments) have independent save timers.
  return isProjectsScreen(path);
}

export async function stageDesktopUpdate(version: string, report: (percent: number) => void): Promise<boolean> {
  const { Channel, invoke } = await import('@tauri-apps/api/core');
  const progress = new Channel<number>(report);
  return invoke<boolean>('stage_desktop_update', { version, progress });
}

export async function installDesktopUpdate(version: string): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  if (!safeToRestart(window.location.pathname)) throw 'busy';
  // Prevent edits between the last safety check and the native bundle swap.
  const root = document.getElementById('root');
  if (!root) throw 'busy';
  root.inert = true;
  try {
    await invoke('install_desktop_update', { version });
  } finally {
    root.inert = false;
  }
}
