/** The selected paragraph through the script's checkpoints, and the lines cut
 *  since them, with a way to put either back (utils/paragraphHistory). */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor, JSONContent } from '@tiptap/react';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { api } from '../services/api';
import { useProjectStore } from '../stores/projectStore';
import { diffWords } from '../utils/scriptDiff';
import { jsonBlockText, topLevelPos } from '../utils/nodeText';
import { lineHistories, type CutPassage, type ParagraphHistory, type ParagraphRevision } from '../utils/paragraphHistory';
import { putBackTransaction } from '../utils/putBackLines';
import { refusedByWordsLock } from '../utils/wordsLock';
import '../styles/paragraphHistory.css';

/** How far back the history reads: each checkpoint is a full copy of the script to compare. */
const MAX_CHECKPOINTS = 50;
/** How many cut passages are listed at a time. */
const CUTS_SHOWN = 50;

const TABS = ['paragraph', 'cuts'] as const;
type Tab = (typeof TABS)[number];

/** A line's earlier texts, with the words that differ from `current` marked. */
const Revisions: React.FC<{
  revisions: ParagraphRevision[];
  current: string;
  onRestore?: (revision: ParagraphRevision) => void;
}> = ({ revisions, current, onRestore }) => {
  const { t } = useTranslation('dialogs');
  return (
    <ol className="paragraph-history-list">
      {revisions.map((revision) => (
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
          {revision.movedFrom && (
            <div className="paragraph-history-also">{t('paragraphHistory.wasIn', { scene: revision.movedFrom })}</div>
          )}
          {revision.cutAfter && <div className="paragraph-history-also">{t('paragraphHistory.cutThenBack')}</div>}
          <p className="paragraph-history-text">
            {diffWords(revision.text, current).map((part, i) => (
              part.kind === 'added' ? null
                : <span key={i} className={part.kind === 'removed' ? 'paragraph-history-was' : undefined}>{part.text}</span>
            ))}
          </p>
          {onRestore && revision.text !== current && (
            <button type="button" className="dialog-btn" onClick={() => onRestore(revision)}>
              {t('paragraphHistory.restore')}
            </button>
          )}
        </li>
      ))}
    </ol>
  );
};

/** The passages cut from the script, each with where it was and its earlier texts. */
const CutLines: React.FC<{ cuts: CutPassage[]; reading: boolean; onPutBack?: (passage: CutPassage) => void }> = ({ cuts, reading, onPutBack }) => {
  const { t } = useTranslation('dialogs');
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(CUTS_SHOWN);
  const wanted = search.trim().toLocaleLowerCase();
  const found = wanted
    ? cuts.filter((c) => c.lines.some((line) => [line, ...line.history.revisions].some((l) => l.text.toLocaleLowerCase().includes(wanted))))
    : cuts;
  if (cuts.length === 0) return reading ? null : <p className="paragraph-history-note">{t('paragraphHistory.noCuts')}</p>;
  return (
    <>
      <input type="search" className="paragraph-history-search" value={search} placeholder={t('paragraphHistory.findCut')}
        aria-label={t('paragraphHistory.findCut')} onChange={(e) => { setSearch(e.target.value); setShown(CUTS_SHOWN); }} />
      {found.length === 0 && !reading && <p className="paragraph-history-note">{t('paragraphHistory.noCutFound')}</p>}
      <ol className="paragraph-history-list">
        {found.slice(0, shown).map((passage) => (
          <li key={passage.id}>
            <div className="paragraph-history-meta">
              <span className="paragraph-history-label">
                {t('paragraphHistory.cutAfter', {
                  message: passage.lastIn.message || passage.lastIn.short_hash,
                  date: new Date(passage.lastIn.date).toLocaleString(),
                })}
              </span>
              {passage.scene && <span className="paragraph-history-also">{t('paragraphHistory.wasIn', { scene: passage.scene })}</span>}
            </div>
            {passage.cue && <p className="paragraph-history-text paragraph-history-cue">{jsonBlockText(passage.cue)}</p>}
            {passage.lines.map((line, i) => (
              <React.Fragment key={i}>
                <p className="paragraph-history-text">{line.text}</p>
                {line.history.revisions.length > 0 && (
                  <details className="paragraph-history-earlier">
                    <summary>{t('paragraphHistory.earlierText')}</summary>
                    <Revisions revisions={line.history.revisions} current={line.text} />
                  </details>
                )}
              </React.Fragment>
            ))}
            {onPutBack && (
              <button type="button" className="dialog-btn" onClick={() => onPutBack(passage)}>{t('paragraphHistory.putBack')}</button>
            )}
          </li>
        ))}
      </ol>
      {found.length > shown && (
        <button type="button" className="dialog-btn" onClick={() => setShown(shown + CUTS_SHOWN)}>{t('paragraphHistory.showMore')}</button>
      )}
    </>
  );
};

const ParagraphHistoryDialog: React.FC<{ editor: Editor; onClose: () => void }> = ({ editor, onClose }) => {
  const { t } = useTranslation(['dialogs', 'common']);
  const projectId = useProjectStore((s) => s.currentProject?.id);
  const scriptId = useProjectStore((s) => s.currentScriptId);
  // The paragraph as it was when the dialog opened: a restore only replaces that.
  const [opened] = useState(() => {
    const index = editor.state.selection.$from.index(0);
    return { index, node: editor.state.doc.maybeChild(index), script: editor.state.doc, doc: editor.getJSON() as JSONContent };
  });
  const [tab, setTab] = useState<Tab>('paragraph');
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const [histories] = useState(() => lineHistories(opened.doc));
  // How many checkpoints `histories` holds: it grows in place as they are read.
  const [read, setRead] = useState(0);
  const [reading, setReading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const current = opened.node ? jsonBlockText(opened.doc.content?.[opened.index] ?? {}).trim() : '';

  useEffect(() => {
    if (!projectId || !scriptId) return;
    let cancelled = false;
    (async () => {
      try {
        const versions = (await api.getVersions(projectId, scriptId)).slice(0, MAX_CHECKPOINTS);
        for (const version of versions) {
          let doc: JSONContent | null = null;
          try {
            doc = (await api.getScriptAtVersion(projectId, version.hash, scriptId)).content as JSONContent | null;
          } catch (err) {
            if (!/404|not found/i.test(err instanceof Error ? err.message : String(err))) throw err;
          }
          if (cancelled) return;
          // A null doc means the script was not in this checkpoint, nor in any older one.
          const more = histories.add({ ...version, doc });
          setRead((n) => n + 1);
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
  }, [projectId, scriptId, histories, t]);

  const history = useMemo<ParagraphHistory | null>(
    () => (read ? histories.line(opened.index) : null), [histories, opened, read]);
  const cuts = useMemo(() => (tab === 'cuts' && read ? histories.cuts() : []), [histories, read, tab]);
  const canEdit = editor.isEditable;

  const restore = (node: JSONContent) => {
    if (refusedByWordsLock()) return;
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

  const putBack = (passage: CutPassage) => {
    if (refusedByWordsLock()) return;
    try {
      const tr = putBackTransaction(editor.state, passage, opened.script);
      if (!tr) {
        showToast(t('paragraphHistory.scriptChanged'), 'error');
        return;
      }
      const at = tr.mapping.maps[0].map(topLevelPos(editor.state.doc, passage.after + 1) ?? editor.state.doc.content.size, -1);
      editor.view.dispatch(tr);
      editor.chain().setTextSelection(at + 1).scrollIntoView().focus().run();
      showToast(t('paragraphHistory.backIn'), 'success');
      onClose();
    } catch (err) {
      console.error('[history] could not put the cut lines back:', err);
      showToast(t('paragraphHistory.putBackFailed'), 'error');
    }
  };

  const paragraph = !opened.node ? <p>{t('paragraphHistory.noParagraph')}</p> : (
    <>
      <div className="paragraph-history-now">
        <span className="paragraph-history-label">{t('paragraphHistory.now')}</span>
        <p>{current || '—'}</p>
      </div>
      {!reading && !error && !history?.revisions.length && <p className="paragraph-history-note">{t('paragraphHistory.noChanges')}</p>}
      {history && <Revisions revisions={history.revisions} current={current} onRestore={canEdit ? (r) => restore(r.node) : undefined} />}
      {/* Only once all is read: an older checkpoint can still turn out to have it. */}
      {!reading && history?.addedAfter && (
        <p className="paragraph-history-note">
          {t('paragraphHistory.addedAfter', { message: history.addedAfter.message || history.addedAfter.short_hash })}
        </p>
      )}
    </>
  );

  const body = !projectId || !scriptId ? <p>{t('paragraphHistory.unsaved')}</p> : (
    <>
      <div className="paragraph-history-tabs" role="tablist" aria-label={t('paragraphHistory.title')}>
        {TABS.map((id) => (
          <button key={id} ref={(el) => { tabRefs.current[id] = el; }} type="button" role="tab"
            id={`paragraph-history-tab-${id}`} aria-controls="paragraph-history-panel"
            aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} className={tab === id ? 'is-on' : ''}
            onClick={() => setTab(id)}
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
              e.preventDefault();
              const next = e.key === 'Home' ? TABS[0] : e.key === 'End' ? TABS[1] : TABS[1 - TABS.indexOf(id)];
              setTab(next);
              tabRefs.current[next]?.focus();
            }}>
            {t(id === 'cuts' ? 'paragraphHistory.cutLines' : 'paragraphHistory.thisParagraph')}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="paragraph-history-panel" aria-labelledby={`paragraph-history-tab-${tab}`}>
        {tab === 'cuts'
          ? <CutLines cuts={cuts} reading={reading || !!error} onPutBack={canEdit ? putBack : undefined} />
          : paragraph}
        {reading && <p role="status" className="paragraph-history-note">{t('paragraphHistory.loading')}</p>}
        {/* What was read before the failure stays listed above it. */}
        {error && <p role="alert" className="paragraph-history-note">{error}</p>}
      </div>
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
