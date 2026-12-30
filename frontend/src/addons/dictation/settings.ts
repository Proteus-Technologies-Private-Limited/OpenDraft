/** Device-only preferences. Never included in scripts or collaboration. */
import { canonicalSpec } from '../../utils/keyboardShortcuts';
import { SPEECH_MODELS, type SpeechModel } from './services/models';
export type Engine = 'local' | 'browser' | 'device';
export type Pause = 'short' | 'normal' | 'long';
/** Hands-free: how long a silence ends a phrase. */
export const PAUSE_MS: Record<Pause, number> = { short: 600, normal: 1200, long: 2500 };
export interface DictationSettings { engine: Engine; /** Which Whisper the local engine runs. */ model: SpeechModel; language: string; commands: boolean; /** Leave out sounds such as "um". */ fillers: boolean; /** Shortcut spec held down to dictate; '' when off. */ pushToTalk: string; pause: Pause }
const KEY = 'opendraft:addon:dictation';
export const DEFAULT_SETTINGS: DictationSettings = { engine: 'local', model: 'base', language: 'en', commands: false, fillers: false, pushToTalk: '', pause: 'normal' };
export function loadSettings(): DictationSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    // Settings from before there was a choice stay on the model already downloaded, which may be needed offline.
    const unset: SpeechModel = saved.engine === 'local' ? 'tiny' : DEFAULT_SETTINGS.model;
    return {
      engine: ['local', 'browser', 'device'].includes(saved.engine) ? saved.engine : 'local',
      model: Object.keys(SPEECH_MODELS).includes(saved.model) ? saved.model : unset,
      language: typeof saved.language === 'string' && /^[a-z]{2}(?:-[A-Za-z]{2,4})?$/.test(saved.language) ? saved.language : 'en',
      commands: saved.commands === true,
      fillers: saved.fillers === true,
      pushToTalk: typeof saved.pushToTalk === 'string' ? canonicalSpec(saved.pushToTalk) : DEFAULT_SETTINGS.pushToTalk,
      pause: Object.keys(PAUSE_MS).includes(saved.pause) ? saved.pause : DEFAULT_SETTINGS.pause,
    };
  } catch { return { ...DEFAULT_SETTINGS }; }
}
export function saveSettings(settings: DictationSettings): void { localStorage.setItem(KEY, JSON.stringify(settings)); }
export function forgetSettings(): void { localStorage.removeItem(KEY); }
