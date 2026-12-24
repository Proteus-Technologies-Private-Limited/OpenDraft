/**
 * File → Versions → Drafts: the script's draft tree, with up to three drafts
 * open side by side and scrolling together (utils/draftTree, utils/linkedScroll).
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor, JSONContent } from '@tiptap/react';
import { loadDraftIntoEditor } from '../editor/loadDraft';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import { useEditorStore } from '../stores/editorStore';
import { confirmAction } from '../utils/confirmAction';
import {
  deleteDraft, draftRows, draftText, findDraft, firstDraft, nextNumber, renameDraft, startDraft, switchDraft,
  type DraftKind, type DraftTree,
} from '../utils/draftTree';
import { matchedLines, matchingHeight, type Column } from '../utils/linkedScroll';
import { jsonBlockText } from '../utils/nodeText';
import { relativeTime } from '../utils/relativeTime';
import { computeScriptDiff, type ScriptDiffResult, type WordDiff } from '../utils/scriptDiff';
import { ModalOverlay } from './ModalOverlay';
import { WordDiffView } from './ScriptDiffView';
import { showToast } from './Toast';
import '../styles/drafts.css';

const MAX_PANES = 3;

/** How far down a pane the line kept level with the other panes is. */
const LEVEL_AT = 0.25;

type MarkKind = 'added' | 'cut' | 'changed' | 'moved';
interface LineMark {
  kind: MarkKind;
  words?: WordDiff[] | null;
  /** Which side of the comparison this pane is, for the changed words. */
  side: 'a' | 'b';
}

const SYMBOLS: Record<MarkKind, string> = { added: '+', cut: '−', changed: '~', moved: '↕' };

/** What changed in a pane's lines, against the pane before it and after it. A
 *  line new since the draft before is shown as that, even if the next cuts it. */
function lineMarks(before: ScriptDiffResult | undefined, after: ScriptDiffResult | undefined): Map<number, LineMark> {
  const marks = new Map<number, LineMark>();
  for (const block of after?.blocks ?? []) {
    if (block.type === 'deleted') marks.set(block.oldIndex, { kind: 'cut', side: 'a' });
    else if (block.type === 'modified') marks.set(block.oldIndex, { kind: 'changed', side: 'a', words: block.wordDiffs });
    else if (block.type === 'moved') marks.set(block.oldIndex, { kind: 'moved', side: 'a' });
  }
  for (const block of before?.blocks ?? []) {
    if (block.type === 'added') marks.set(block.newIndex, { kind: 'added', side: 'b' });
    else if (block.type === 'modified') marks.set(block.newIndex, { kind: 'changed', side: 'b', words: block.wordDiffs });
    else if (block.type === 'moved') marks.set(block.newIndex, { kind: 'moved', side: 'b' });
  }
  return marks;
}

/** The text lines of a block: itself, or each line inside a container such as
 *  dual dialogue, an AV row or the title page. */
function textBlocks(block: JSONContent): JSONContent[] {
  const inner = (block.content ?? []).filter((child) => child.type !== 'text' && child.type !== 'hardBreak');
  return inner.some((child) => Array.isArray(child.content)) ? inner.flatMap(textBlocks) : [block];
}

function countWords(doc: JSONContent): number {
  let count = 0;
  for (const block of doc.content ?? []) {
    if (block.type === 'titlePage') continue;
    for (const line of textBlocks(block)) count += jsonBlockText(line).split(/\s+/).filter(Boolean).length;
  }
  return count;
}

const DraftLines = React.memo(function DraftLines({ doc, marks }: { doc: JSONContent; marks: Map<number, LineMark> | null }) {
  const { t } = useTranslation('collab');
  const names: Record<MarkKind, string> = {
    added: t('drafts.added'), cut: t('drafts.cut'), changed: t('drafts.changed'), moved: t('diff.moved'),
  };
  return (
    <>
      {(doc.content ?? []).map((block, i) => {
        const mark = marks?.get(i);
        const lines = textBlocks(block);
        return (
          <div key={i} className={`draft-line${mark ? ` draft-line-${mark.kind}` : ''}`}>
            {lines.map((line, k) => (
              <div key={k} className={`draft-el draft-el-${line.type}`}>
                {mark && k === 0 && <span className="draft-line-mark" role="img" aria-label={names[mark.kind]} title={names[mark.kind]}>{SYMBOLS[mark.kind]}</span>}
                {mark?.words && lines.length === 1
                  ? <WordDiffView diffs={mark.words} side={mark.side} />
                  : jsonBlockText(line) || '\u00a0'}
              </div>
            ))}
          </div>
        );
      })}
    </>
  );
});

function columnOf(pane: HTMLElement): Column {
  const lines = pane.children;
  return { topOf: (index) => (lines[index] as HTMLElement | undefined)?.offsetTop ?? 0, end: pane.scrollHeight };
}

interface Props {
  editor: Editor;
  /** A live session shares one text, so its drafts cannot be switched. */
  live: boolean;
  onClose: () => void;
}

const DraftsDialog: React.FC<Props> = ({ editor, live, onClose }) => {
  const { t } = useTranslation(['collab', 'common']);
  const saved = useEditorStore((s) => s.draftTree);
  const originFormat = useEditorStore((s) => s.documentOrigin?.format);
  const liveNode = editor.state.doc;
  const liveDoc = useMemo(() => liveNode.toJSON() as JSONContent, [liveNode]);
  // Until the writer starts a second draft, the script alone is shown as the first.
  const [initial] = useState(() => firstDraft(liveDoc, t('drafts.draftName', { n: 1 })));
  const tree = saved ?? initial;
  const current = findDraft(tree, tree.currentId);

  const [selectedId, setSelectedId] = useState(tree.currentId);
  const selected = findDraft(tree, selectedId) ?? current;
  const [shown, setShown] = useState<string[]>(() => [current?.parentId, tree.currentId].filter((id): id is string => !!id));
  const [renaming, setRenaming] = useState<string | null>(null);
  const [linked, setLinked] = useState(true);
  const [showChanges, setShowChanges] = useState(true);

  const nameOf = (id: string | null) => findDraft(tree, id)?.name || t('drafts.unnamed');

  const store = (next: DraftTree) => {
    const state = useEditorStore.getState();
    state.setDraftTree(next);
    if (state.saveStatus === 'idle' || state.saveStatus === 'saved') state.setSaveStatus('unsaved');
  };

  /** Make `next`'s current draft the one in the editor. */
  const open = (next: DraftTree, text: JSONContent): boolean => {
    try {
      loadDraftIntoEditor(editor, text);
    } catch (err) {
      console.error('[drafts] could not open the draft:', err);
      showToast(t('drafts.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
      return false;
    }
    store(next);
    return true;
  };

  const workOn = (id: string) => {
    const now = editor.getJSON() as JSONContent;
    if (open(switchDraft(tree, id, now), draftText(tree, id, now))) {
      showToast(t('drafts.switched', { name: nameOf(id) }), 'success');
    }
  };

  const start = (fromId: string, kind: DraftKind) => {
    const now = editor.getJSON() as JSONContent;
    const name = t(kind === 'pass' ? 'drafts.passName' : 'drafts.draftName', { n: nextNumber(tree, kind) });
    const next = startDraft(tree, fromId, kind, name, now);
    // From the current draft the text is already in the editor.
    if (fromId === tree.currentId) store(next);
    else if (!open(next, draftText(tree, fromId, now))) return;
    setSelectedId(next.currentId);
    setShown([fromId, next.currentId]);
    setRenaming(next.currentId);
  };

  const rename = (id: string, name: string) => {
    setRenaming(null);
    const trimmed = name.trim();
    if (trimmed && trimmed !== findDraft(tree, id)?.name) store(renameDraft(tree, id, trimmed));
  };

  const remove = async (id: string) => {
    if (!await confirmAction(t('drafts.deleteConfirm', { name: nameOf(id) }))) return;
    store(deleteDraft(useEditorStore.getState().draftTree ?? tree, id));
    setSelectedId(tree.currentId);
  };

  const toggleShown = (id: string) => setShown((ids) => (
    ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id].slice(-MAX_PANES)
  ));

  const rows = useMemo(() => {
    const words = new Map(tree.drafts.map((d) => [d.id, countWords(draftText(tree, d.id, liveDoc))]));
    return draftRows(tree).map((row) => ({ ...row, words: words.get(row.draft.id) ?? 0 }));
  }, [tree, liveDoc]);

  // ── Side by side ──
  const panes = useMemo(() => tree.drafts
    .filter((d) => shown.includes(d.id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((d) => ({ id: d.id, doc: withoutSuggestionsJSON(draftText(tree, d.id, liveDoc)) })), [tree, shown, liveDoc]);
  const diffs = useMemo(() => panes.slice(1).map((pane, i) => computeScriptDiff(panes[i].doc, pane.doc)), [panes]);
  const pairs = useMemo(() => diffs.map((diff) => matchedLines(diff.blocks)), [diffs]);
  const marks = useMemo(() => panes.map((_, i) => lineMarks(diffs[i - 1], diffs[i])), [panes, diffs]);

  const bodies = useRef<(HTMLDivElement | null)[]>([]);
  /** Where linked scrolling put each pane, to tell its scroll events from the writer's. */
  const placed = useRef(new Map<HTMLElement, number>());

  const alignTo = useCallback((from: number) => {
    const source = bodies.current[from];
    if (!source) return;
    const follow = (step: 1 | -1) => {
      let y = source.scrollTop + source.clientHeight * LEVEL_AT;
      for (let i = from; bodies.current[i] && bodies.current[i + step] && pairs[step === 1 ? i : i - 1]; i += step) {
        const here = bodies.current[i]!;
        const there = bodies.current[i + step]!;
        y = matchingHeight(pairs[step === 1 ? i : i - 1], step === 1 ? 0 : 1, y, columnOf(here), columnOf(there));
        const before = there.scrollTop;
        there.scrollTop = source.scrollTop <= 0 ? 0 : y - there.clientHeight * LEVEL_AT;
        if (there.scrollTop !== before) placed.current.set(there, there.scrollTop);
      }
    };
    follow(1);
    follow(-1);
  }, [pairs]);

  const onPaneScroll = (index: number, pane: HTMLElement) => {
    const put = placed.current.get(pane);
    placed.current.delete(pane);
    if (!linked || (put !== undefined && Math.abs(put - pane.scrollTop) < 2)) return;
    alignTo(index);
  };

  const isCurrent = selected?.id === tree.currentId;

  return (
    <ModalOverlay
      className="script-diff-overlay drafts-overlay"
      dialogLabel={t('drafts.title')}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="script-diff-view drafts-view">
        <div className="script-diff-header">
          <h2 className="drafts-title">{t('drafts.title')}</h2>
          <div className="script-diff-controls">
            <button
              type="button" className={`script-diff-mode-btn${linked ? ' active' : ''}`} aria-pressed={linked}
              onClick={() => { if (!linked) alignTo(0); setLinked(!linked); }}
            >{t('drafts.linkScroll')}</button>
            <button
              type="button" className={`script-diff-mode-btn${showChanges ? ' active' : ''}`} aria-pressed={showChanges}
              onClick={() => setShowChanges(!showChanges)}
            >{t('drafts.showChanges')}</button>
            <button type="button" className="script-diff-close" onClick={onClose} aria-label={t('common:close')} title={t('common:close')}>×</button>
          </div>
        </div>
        <div className="drafts-body">
          <aside className="drafts-side" aria-label={t('drafts.title')}>
            <p className="drafts-note">{t('drafts.intro')}</p>
            {originFormat && originFormat !== 'odraft' && <p className="drafts-note drafts-warning">{t('drafts.fileNote')}</p>}
            <ul className="drafts-list">
              {rows.map(({ draft, depth, words }) => (
                <li
                  key={draft.id}
                  className={`drafts-row${draft.id === selected?.id ? ' selected' : ''}`}
                  style={{ '--draft-depth': depth } as React.CSSProperties}
                >
                  <input
                    type="checkbox" checked={shown.includes(draft.id)} onChange={() => toggleShown(draft.id)}
                    aria-label={t('drafts.show', { name: nameOf(draft.id) })} title={t('drafts.show', { name: nameOf(draft.id) })}
                  />
                  {renaming === draft.id ? (
                    <input
                      className="dialog-input drafts-rename" autoFocus defaultValue={draft.name} aria-label={t('drafts.nameLabel')}
                      onFocus={(e) => e.target.select()}
                      onBlur={(e) => rename(draft.id, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
                        if (e.key === 'Escape') { e.stopPropagation(); setRenaming(null); }
                      }}
                    />
                  ) : (
                    <button
                      type="button" className="drafts-name" aria-pressed={draft.id === selected?.id}
                      onClick={() => setSelectedId(draft.id)} onDoubleClick={() => setRenaming(draft.id)}
                    >
                      <span className="drafts-name-text">
                        <bdi>{nameOf(draft.id)}</bdi>
                        {draft.id === tree.currentId && <span className="drafts-current">{t('drafts.current')}</span>}
                      </span>
                      <span className="drafts-meta">
                        {[
                          t('drafts.words', { n: words }),
                          relativeTime(draft.createdAt),
                          draft.parentId && findDraft(tree, draft.parentId) ? t('drafts.basedOn', { name: nameOf(draft.parentId) }) : '',
                        ].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {selected && (
              <div className="drafts-actions" role="group" aria-label={nameOf(selected.id)}>
                {!isCurrent && (
                  <button type="button" className="dialog-btn dialog-btn-primary" disabled={live} onClick={() => workOn(selected.id)}>
                    {t('drafts.workOn')}
                  </button>
                )}
                <button type="button" className="dialog-btn" disabled={live && !isCurrent} onClick={() => start(selected.id, 'draft')}>
                  {t('drafts.newDraft')}
                </button>
                <button type="button" className="dialog-btn" disabled={live && !isCurrent} onClick={() => start(selected.id, 'pass')}>
                  {t('drafts.newPass')}
                </button>
                <button type="button" className="dialog-btn" onClick={() => setRenaming(selected.id)}>{t('common:rename')}</button>
                {!isCurrent && (
                  <button type="button" className="dialog-btn" onClick={() => { void remove(selected.id); }}>{t('common:delete')}</button>
                )}
              </div>
            )}
            {live && <p className="drafts-note">{t('drafts.liveSession')}</p>}
          </aside>
          <div className="drafts-panes">
            {panes.length === 0 && <p className="drafts-empty">{t('drafts.pickDrafts')}</p>}
            {panes.map((pane, i) => (
              <section key={pane.id} className="drafts-pane" aria-label={nameOf(pane.id)}>
                <h3 className="drafts-pane-title">
                  <bdi>{nameOf(pane.id)}</bdi>
                  {pane.id === tree.currentId && <span className="drafts-current">{t('drafts.current')}</span>}
                </h3>
                <div
                  className="drafts-pane-text" tabIndex={0} role="region" aria-label={nameOf(pane.id)}
                  ref={(el) => { bodies.current[i] = el; }}
                  onScroll={(e) => onPaneScroll(i, e.currentTarget)}
                >
                  <DraftLines doc={pane.doc} marks={showChanges ? marks[i] : null} />
                </div>
              </section>
            ))}
          </div>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default DraftsDialog;
