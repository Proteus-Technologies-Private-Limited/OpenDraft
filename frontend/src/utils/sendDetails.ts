/** What a send of the open script would say: its draft, its revision colour, and today. */
import { findRevisionColor } from '../editor/revisionColors';
import { useEditorStore } from '../stores/editorStore';
import { sendsInOrder, todayIso, type SendDetails } from './distribution';
import { findDraft } from './draftTree';

export function currentSendDetails(): SendDetails {
  const { draftTree, distribution, revisionMode, revisionColor } = useEditorStore.getState();
  const last = distribution ? sendsInOrder(distribution).at(-1) : undefined;
  return {
    date: todayIso(),
    draft: (draftTree && findDraft(draftTree, draftTree.currentId)?.name) || last?.draft || '',
    color: revisionMode ? findRevisionColor(revisionColor)?.name ?? '' : '',
    kind: 'script',
    note: '',
  };
}

/** A send needs something to call the draft by, and its day. */
export const canRecord = (details: SendDetails): boolean => !!details.date && !!(details.draft.trim() || details.color);
