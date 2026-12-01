/** The selected paragraph through the script's checkpoints, with a way to put an
 *  earlier text back (utils/paragraphHistory). */
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor, JSONContent } from '@tiptap/react';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { api } from '../services/api';
import { useProjectStore } from '../stores/projectStore';
import { diffWords } from '../utils/scriptDiff';
import { jsonBlockText } from '../utils/nodeText';
import { paragraphTrail, type ParagraphHistory } from '../utils/paragraphHistory';
import '../styles/paragraphHistory.css';

/** How far back the history reads: each checkpoint is a full copy of the script to compare. */
const MAX_CHECKPOINTS = 50;

const ParagraphHistoryDialog: React.FC<{ editor: Editor; onClose: () => void }> = ({ editor, onClose }) => {
  const { t } = useTranslation(['dialogs', 'common']);
  const projectId = useProjectStore((s) => s.currentProject?.id);
  const scriptId = useProjectStore((s) => s.currentScriptId);
  // The paragraph as it was when the dialog opened: a restore only replaces that.
  const [opened] = useState(() => {
    const index = editor.state.selection.$from.index(0);
    return { index, node: editor.state.doc.maybeChild(index), doc: editor.getJSON() as JSONContent };
  });
  const [history, setHistory] = useState<ParagraphHistory | null>(null);
  const [reading, setReading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const current = opened.node ? jsonBlockText(opened.doc.content?.[opened.index] ?? {}).trim() : '';

  useEffect(() => {
    if (!projectId || !scriptId || !opened.node) return;
    let cancelled = false;
    (async () => {
      try {
        const versions = (await api.getVersions(projectId, scriptId)).slice(0, MAX_CHECKPOINTS);
        const trail = paragraphTrail(opened.doc, opened.index);
        if (!cancelled) setHistory(trail.history());
        for (const version of versions) {
          let doc: JSONContent | null = null;
          try {
            doc = (await api.getScriptAtVersion(projectId, version.hash, scriptId)).content as JSONContent | null;
          } catch (err) {
            if (!/404|not found/i.test(err instanceof Error ? err.message : String(err))) throw err;
          }
          if (cancelled) return;
          // A null doc means the script was not in this checkpoint, nor in any older one.
          const more = trail.add({ ...version, doc });
          setHistory(trail.history());
          if (!more) break;
          // Let the page paint and take input between full-script comparisons.
          await new Promise((resolve) => setTimeout(resolve, 0));
          if (cancelled) return;
        }
      } catch (err) {
        console.error('[history] could not read the paragraph history:', err);
        if (!cancelled) setError(t('paragraphHistory.failed'));
      } finally {
        if (!cancelled) setReading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [projectId, scriptId, opened, t]);

  const restore = (node: JSONContent) => {
    const { doc } = editor.state;
    const there = doc.maybeChild(opened.index);
    // Text and element, not node identity: an attribute set meanwhile (a scene id, a
    // revision mark) leaves the paragraph the writer chose to replace as it was.
    if (!opened.node || !there || there.type !== opened.node.type || there.textContent !== opened.node.textContent) {
      showToast(t('paragraphHistory.changedMeanwhile'), 'error');
      return;
    }
    let pos = 0;
    for (let i = 0; i < opened.index; i++) pos += doc.child(i).nodeSize;
    try {
      // Only the element and text come back; the paragraph keeps what it carries
      // now (scene id and number, revision marks), so links to it still hold.
      const restored = editor.schema.nodeFromJSON({ type: node.type, content: node.content, attrs: there.attrs });
      editor.view.dispatch(editor.state.tr.replaceWith(pos, pos + there.nodeSize, restored).scrollIntoView());
      editor.commands.focus();
      showToast(t('paragraphHistory.restored'), 'success');
      onClose();
    } catch (err) {
      console.error('[history] could not restore the paragraph:', err);
      showToast(t('paragraphHistory.failed'), 'error');
    }
  };

  const body = !projectId || !scriptId ? <p>{t('paragraphHistory.unsaved')}</p>
    : !opened.node ? <p>{t('paragraphHistory.noParagraph')}</p>
    : error && !history ? <p role="alert">{error}</p>
    : !history ? <p role="status">{t('paragraphHistory.loading')}</p>
    : (
      <>
        <div className="paragraph-history-now">
          <span className="paragraph-history-label">{t('paragraphHistory.now')}</span>
          <p>{current || '—'}</p>
        </div>
        {!reading && !error && history.revisions.length === 0 && <p className="paragraph-history-note">{t('paragraphHistory.noChanges')}</p>}
        <ol className="paragraph-history-list">
          {history.revisions.map((revision) => (
            <li key={revision.checkpoint.hash}>
              <div className="paragraph-history-meta">
                <span className="paragraph-history-label">
                  {t('paragraphHistory.asOf', {
                    message: revision.checkpoint.message || revision.checkpoint.short_hash,
                    date: new Date(revision.checkpoint.date).toLocaleString(),
                  })}
                </span>
                {revision.alsoIn > 0 && (
                  <span className="paragraph-history-also">{t('paragraphHistory.alsoIn', { count: revision.alsoIn })}</span>
                )}
              </div>
              <p className="paragraph-history-text">
                {diffWords(revision.text, current).map((part, i) => (
                  part.kind === 'added' ? null
                    : <span key={i} className={part.kind === 'removed' ? 'paragraph-history-was' : undefined}>{part.text}</span>
                ))}
              </p>
              <button type="button" className="dialog-btn" onClick={() => restore(revision.node)}>
                {t('paragraphHistory.restore')}
              </button>
            </li>
          ))}
        </ol>
        {reading && <p role="status" className="paragraph-history-note">{t('paragraphHistory.loading')}</p>}
        {/* What was read before the failure stays listed above it. */}
        {error && <p role="alert" className="paragraph-history-note">{error}</p>}
        {history.addedAfter && (
          <p className="paragraph-history-note">
            {t('paragraphHistory.addedAfter', { message: history.addedAfter.message || history.addedAfter.short_hash })}
          </p>
        )}
      </>
    );

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box paragraph-history" role="dialog" aria-modal="true" aria-labelledby="paragraph-history-title"
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
        <div className="dialog-header" id="paragraph-history-title">{t('paragraphHistory.title')}</div>
        <div className="dialog-body">{body}</div>
        <div className="dialog-footer">
          <div style={{ flex: 1 }} />
          <button type="button" className="dialog-btn" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default ParagraphHistoryDialog;
