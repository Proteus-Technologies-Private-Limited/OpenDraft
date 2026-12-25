/** Device-only preferences. Never included in scripts or collaboration. */
import { canonicalSpec } from '../../utils/keyboardShortcuts';
export type Engine = 'local' | 'browser' | 'device';
export interface DictationSettings { engine: Engine; language: string; commands: boolean; /** Leave out sounds such as "um". */ fillers: boolean; /** Shortcut spec held down to dictate; '' when off. */ pushToTalk: string }
const KEY = 'opendraft:addon:dictation';
export const DEFAULT_SETTINGS: DictationSettings = { engine: 'local', language: 'en', commands: false, fillers: false, pushToTalk: '' };
export function loadSettings(): DictationSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      engine: ['local', 'browser', 'device'].includes(saved.engine) ? saved.engine : 'local',
      language: typeof saved.language === 'string' && /^[a-z]{2}(?:-[A-Za-z]{2,4})?$/.test(saved.language) ? saved.language : 'en',
      commands: saved.commands === true,
      fillers: saved.fillers === true,
      pushToTalk: typeof saved.pushToTalk === 'string' ? canonicalSpec(saved.pushToTalk) : DEFAULT_SETTINGS.pushToTalk,
    };
  } catch { return { ...DEFAULT_SETTINGS }; }
}
export function saveSettings(settings: DictationSettings): void { localStorage.setItem(KEY, JSON.stringify(settings)); }
export function forgetSettings(): void { localStorage.removeItem(KEY); }
