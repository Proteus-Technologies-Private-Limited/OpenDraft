import { beforeEach, describe, expect, it, vi } from 'vitest';
import { spellChecker } from '../editor/spellchecker';
import { useProjectStore } from '../stores/projectStore';
import { whileSameScript } from './sameScript';

describe('an Undo left on screen', () => {
  beforeEach(() => useProjectStore.getState().setCurrentScriptId(null));

  it('runs while the script is still open', () => {
    const run = vi.fn();
    whileSameScript(run)();
    expect(run).toHaveBeenCalledOnce();
  });
  it('does nothing in another saved script', () => {
    const run = vi.fn();
    useProjectStore.getState().setCurrentScriptId('a');
    const undo = whileSameScript(run);
    useProjectStore.getState().setCurrentScriptId('b');
    undo();
    expect(run).not.toHaveBeenCalled();
  });
  it('does nothing in another script when neither was ever saved', () => {
    const run = vi.fn();
    const undo = whileSameScript(run);
    spellChecker.beginDocument();
    undo();
    expect(run).not.toHaveBeenCalled();
  });
});
