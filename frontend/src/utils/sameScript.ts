/**
 * An Undo offered in a message outlives the window it came from, and by the
 * time it is pressed another script may be open.
 */
import { spellChecker } from '../editor/spellchecker';
import { useProjectStore } from '../stores/projectStore';

/**
 * `run`, but only while the script open now is still the open one. A script
 * that was never saved has no id, so the documents opened since are counted too.
 */
export function whileSameScript(run: () => void): () => void {
  const opened = spellChecker.getDocumentGeneration();
  const id = useProjectStore.getState().currentScriptId;
  return () => {
    if (spellChecker.getDocumentGeneration() === opened && useProjectStore.getState().currentScriptId === id) run();
  };
}
