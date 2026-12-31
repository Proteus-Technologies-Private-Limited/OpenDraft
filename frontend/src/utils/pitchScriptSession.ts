/**
 * An open Pitch to Read Aloud form, kept in step with the script's document
 * data. The whole pitch is one entry there, so in a live session what another
 * writer keeps is merged into this form part by part before this form writes
 * again (utils/pitchScript mergePitchScripts).
 */
import { pluginRegistry } from '../plugins/registry';
import { PITCH_SCRIPT_KEY, mergePitchScripts, readPitchScript, samePitchScript, type PitchScript } from './pitchScript';

export class PitchScriptSession {
  private script: PitchScript;
  /** The draft this form opened on. The project can change meanwhile, which is not a change to the pitch. */
  private opening: PitchScript;
  /** The pitch as this form and the script last agreed on it. */
  private base: PitchScript;
  /** The script's entry as last read or written. */
  private seen: unknown;
  /** The pitch as it would be drafted now. */
  private draft: PitchScript;
  private listeners = new Set<() => void>();
  private unsubscribe: (() => void) | null = null;

  constructor(draft: PitchScript) {
    this.draft = draft;
    this.opening = draft;
    this.seen = pluginRegistry.getDocumentData(PITCH_SCRIPT_KEY);
    this.script = readPitchScript(this.seen) ?? draft;
    this.base = this.script;
  }

  readonly getScript = (): PitchScript => this.script;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (!this.unsubscribe) {
      this.unsubscribe = pluginRegistry.subscribeDocumentData(() => this.receive());
      this.receive();
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size) return;
      this.unsubscribe?.();
      this.unsubscribe = null;
    };
  };

  setDraft(draft: PitchScript): void {
    this.draft = draft;
  }

  change(edit: (script: PitchScript) => PitchScript): void {
    this.show(edit(this.script));
  }

  /** Back to a new draft. */
  startAgain(): void {
    this.opening = this.draft;
    this.show(this.draft);
  }

  /** Keep the changes in the script. A draft nobody changed is not kept, so it goes on following the pitch. Throws when it can't be kept. */
  keep(): void {
    if (samePitchScript(this.script, this.base)) return;
    const before = this.base;
    this.base = this.script;
    try {
      pluginRegistry.setDocumentData(PITCH_SCRIPT_KEY, samePitchScript(this.script, this.opening) ? undefined : this.script);
    } catch (err) {
      this.base = before;
      throw err;
    }
  }

  private receive(): void {
    const raw = pluginRegistry.getDocumentData(PITCH_SCRIPT_KEY);
    if (raw === this.seen) return;
    this.seen = raw;
    const read = readPitchScript(raw);
    // What this form has just written.
    if (samePitchScript(read ?? this.opening, this.base)) return;
    // Without an entry, another writer started again.
    if (!read) this.opening = this.draft;
    const theirs = read ?? this.draft;
    const merged = mergePitchScripts(this.base, this.script, theirs);
    this.base = theirs;
    this.show(merged);
  }

  private show(script: PitchScript): void {
    this.script = script;
    this.listeners.forEach((listener) => listener());
  }
}
