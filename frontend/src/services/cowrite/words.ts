/** What the invite-code dialogs share: the name last used, and why it did not work. */
import { t } from '../../i18n';
import { useSettingsStore } from '../../stores/settingsStore';
import { CowriteError, type CowriteProblem } from './protocol';

const NAME_KEY = 'opendraft:cowriteName';

export function loadCowriteName(): string {
  let saved: string | null = null;
  try { saved = localStorage.getItem(NAME_KEY); } catch { /* private window */ }
  return saved || useSettingsStore.getState().collabAuth.user?.displayName || '';
}

export function saveCowriteName(name: string): void {
  try { localStorage.setItem(NAME_KEY, name); } catch { /* asked again next time */ }
}

const PROBLEM_KEYS = {
  unreachable: 'collab:cowrite.problem.unreachable',
  notOffered: 'collab:cowrite.problem.notOffered',
  notOpen: 'collab:cowrite.problem.notOpen',
  full: 'collab:cowrite.problem.full',
  refused: 'collab:cowrite.problem.refused',
  insecure: 'collab:cowrite.problem.insecure',
  codeLimit: 'collab:cowrite.problem.codeLimit',
} as const satisfies Record<CowriteProblem, string>;

export function cowriteProblemText(err: unknown): string {
  if (!(err instanceof CowriteError)) return t(PROBLEM_KEYS.refused);
  return t(PROBLEM_KEYS[err.problem], { limit: err.limit });
}
