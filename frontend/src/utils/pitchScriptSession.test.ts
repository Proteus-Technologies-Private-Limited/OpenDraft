/** Two open Pitch to Read Aloud forms on one script, as in a live session. */
import { beforeEach, describe, expect, it } from 'vitest';
import { pluginRegistry } from '../plugins/registry';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { PITCH_SCRIPT_KEY, readPitchScript, type PitchScript } from './pitchScript';
import { PitchScriptSession } from './pitchScriptSession';

const draftOf = (...texts: string[]): PitchScript => ({
  speakers: [{ id: 's1', name: 'Ann' }], pace: 140, minutes: null,
  turns: texts.map((text, i) => ({ id: `part${i + 1}`, slide: '', speaker: 's1', text })),
});
const draft = draftOf('One.', 'Two.', 'Three.');
const write = (id: string, text: string) => (script: PitchScript): PitchScript =>
  ({ ...script, turns: script.turns.map((turn) => (turn.id === id ? { ...turn, text } : turn)) });
const open = (from = draft) => {
  const session = new PitchScriptSession(from);
  session.subscribe(() => {});
  return session;
};
const texts = (script: PitchScript | null) => script?.turns.map((turn) => turn.text);
const stored = () => readPitchScript(pluginRegistry.getDocumentData(PITCH_SCRIPT_KEY));

beforeEach(() => usePluginDataStore.setState({ data: {} }));

describe('an open pitch to read aloud', () => {
  it("shows what another writer kept, and keeps it when this one's part is kept", () => {
    const [a, b] = [open(), open()];
    a.change(write('part1', 'By A.'));
    a.keep();
    expect(texts(b.getScript())).toEqual(['By A.', 'Two.', 'Three.']);
    b.change(write('part3', 'By B.'));
    b.keep();
    expect(texts(stored())).toEqual(['By A.', 'Two.', 'By B.']);
    expect(texts(a.getScript())).toEqual(['By A.', 'Two.', 'By B.']);
  });

  it('keeps what is still being typed when another writer keeps a change', () => {
    const [a, b] = [open(), open()];
    b.change(write('part3', 'Half a sen'));
    a.change(write('part1', 'By A.'));
    a.keep();
    expect(texts(b.getScript())).toEqual(['By A.', 'Two.', 'Half a sen']);
    b.keep();
    expect(texts(stored())).toEqual(['By A.', 'Two.', 'Half a sen']);
  });

  it('follows another writer who starts again', () => {
    const [a, b] = [open(), open()];
    a.change(write('part1', 'By A.'));
    a.keep();
    a.startAgain();
    a.keep();
    expect(stored()).toBeNull();
    expect(texts(b.getScript())).toEqual(['One.', 'Two.', 'Three.']);
    b.keep();
    expect(stored()).toBeNull();
  });

  it('does not keep a pitch nobody changed when the project changes under it', () => {
    const session = open();
    session.setDraft(draftOf('One.', 'A new profile.', 'Three.'));
    session.keep();
    expect(pluginRegistry.getDocumentData(PITCH_SCRIPT_KEY)).toBeUndefined();
    session.startAgain();
    session.keep();
    expect(texts(session.getScript())).toEqual(['One.', 'A new profile.', 'Three.']);
    expect(pluginRegistry.getDocumentData(PITCH_SCRIPT_KEY)).toBeUndefined();
  });

  it('keeps a changed pitch, and drops it once it is changed back', () => {
    const session = open();
    session.change(write('part2', 'New.'));
    session.keep();
    expect(texts(stored())).toEqual(['One.', 'New.', 'Three.']);
    session.change(write('part2', 'Two.'));
    session.keep();
    expect(stored()).toBeNull();
  });
});
