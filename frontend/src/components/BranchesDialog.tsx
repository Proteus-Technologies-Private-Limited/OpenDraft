/**
 * Tools → Branch Map: an interactive script seen whole. The map draws every
 * scene and the ways between them, Check lists loose ends and places nobody
 * can get to or out of, and Play Through runs the story as a player would
 * (utils/branches).
 */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '@tiptap/react';
import type { JSONContent } from '@tiptap/core';
import { ModalOverlay } from './ModalOverlay';
import { StoryPanelTabs } from './StoryPanelParts';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import { useEditorDoc } from '../hooks/useEditorTransactions';
import {
  branchFindings, conditionKey, conditionNames, holds, layOutFlow, playFrom, readFlow, reachedScenes, withSets,
  type Flow, type FlowExit, type PlayPoint, type Truths,
} from '../utils/branches';
import { conditionsText, exitLabel, findingText, sceneLabel } from '../utils/branchesReport';
import { jsonBlockText, textBlocks } from '../utils/nodeText';
import { goToPosition } from '../utils/storyPanels';
import '../styles/drafts.css';
import '../styles/branches.css';

const BOX = { width: 184, height: 66, across: 76, down: 26, pad: 20 };
const boxAt = (column: number, row: number) => ({
  x: BOX.pad + column * (BOX.width + BOX.across), y: BOX.pad + row * (BOX.height + BOX.down),
});

const NOTHING_TRUE: Truths = new Set<string>();
const START: PlayPoint = { scene: 0, step: 0, truths: NOTHING_TRUE };

/** Where each top-level element starts, kept on it so it is still known once suggestions are taken out. */
function withPositions(editor: Editor): JSONContent {
  const json = editor.getJSON();
  let pos = 0;
  return {
    ...json,
    content: (json.content ?? []).map((node, i) => {
      const at = pos;
      pos += editor.state.doc.child(i).nodeSize;
      return { ...node, attrs: { ...node.attrs, branchPos: at } };
    }),
  };
}

function BranchMap({ flow, selected, onSelect, onOpen }: { flow: Flow; selected: number; onSelect: (scene: number) => void; onOpen: (block: number) => void }) {
  const { t } = useTranslation(['story', 'editor']);
  const arrow = useId();
  const { places, columns, rows, reachedRows } = useMemo(() => layOutFlow(flow), [flow]);
  const reached = useMemo(() => reachedScenes(flow), [flow]);
  // Scenes nothing leads to sit below a line of their own.
  const gap = reachedRows < rows ? 34 : 0;
  const at = places.map(({ column, row }) => {
    const box = boxAt(column, row);
    return { x: box.x, y: box.y + (row >= reachedRows ? gap : 0) };
  });
  const width = BOX.pad * 2 + columns * BOX.width + (columns - 1) * BOX.across;
  const height = BOX.pad * 2 + rows * BOX.height + (rows - 1) * BOX.down + gap;

  const lines = flow.scenes.flatMap((scene, from) => {
    const seen = new Set<number>();
    return scene.exits.flatMap((exit) => {
      const { to } = exit;
      if (to === null || seen.has(to)) return [];
      seen.add(to);
      const [a, b] = [at[from], at[to]];
      const [y1, y2] = [a.y + BOX.height / 2, b.y + BOX.height / 2];
      const across = places[to].column - places[from].column;
      const forward = across > 0;
      // Down or up a column goes round the left of the boxes between, and back to an earlier scene goes underneath.
      const d = !across && to !== from
        ? `M ${a.x} ${y1} C ${a.x - BOX.across * 0.6} ${y1}, ${b.x - BOX.across * 0.6} ${y2}, ${b.x} ${y2}`
        : forward
          ? `M ${a.x + BOX.width} ${y1} C ${a.x + BOX.width + BOX.across / 2} ${y1}, ${b.x - BOX.across / 2} ${y2}, ${b.x} ${y2}`
          : `M ${a.x + BOX.width / 2} ${a.y + BOX.height} C ${a.x + BOX.width / 2} ${a.y + BOX.height + 34}, ${b.x + BOX.width / 2} ${b.y + BOX.height + 34}, ${b.x + BOX.width / 2 + (to === from ? 24 : 0)} ${b.y + BOX.height}`;
      return [{ key: `${from}-${to}`, d, back: to <= from && !forward, lit: from === selected || to === selected, next: exit.kind === 'next' }];
    });
  });

  const scene = flow.scenes[selected];
  const into = flow.scenes.flatMap((s, i) => s.exits.filter((e) => e.to === selected).map((exit) => ({ exit, i })));
  const exitText = (exit: FlowExit) => exit.text || t(exit.kind === 'next' ? 'branches.runsOn' : exit.kind === 'goTo' ? 'editor:elements.goTo' : 'branches.noText');
  const sceneButton = (index: number) => (
    <button type="button" className="branch-link" onClick={() => onSelect(index)}>{sceneLabel(flow.scenes[index])}</button>
  );
  return (
    <div className="branch-map-body">
      <div className="branch-map" dir="ltr" role="group" aria-label={t('branches.map')}>
        <div className="branch-map-sheet" style={{ width, height }}>
          <svg width={width} height={height} aria-hidden="true">
            <defs>
              {['', '-lit'].map((kind) => (
                <marker key={kind} id={`${arrow}${kind}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto">
                  <path d="M 0 0 L 8 4 L 0 8 z" className={`branch-arrow${kind}`} />
                </marker>
              ))}
            </defs>
            {[...lines].sort((a, b) => Number(a.lit) - Number(b.lit)).map((line) => (
              <path key={line.key} d={line.d} markerEnd={`url(#${arrow}${line.lit ? '-lit' : ''})`}
                className={`branch-line${line.lit ? ' lit' : ''}${line.back ? ' back' : ''}`} />
            ))}
          </svg>
          {gap > 0 && (
            <div className="branch-map-loose" style={{ top: boxAt(0, reachedRows).y }}>{t('branches.nothingLeads')}</div>
          )}
          {flow.scenes.map((s, i) => {
            const tags = [
              ...(i === 0 ? [t('branches.start')] : []),
              ...(s.endings.length ? [t('branches.ending')] : []),
              ...(s.exits.some((e) => e.problem) ? [t('branches.loose')] : []),
            ];
            return (
              <button
                key={i} type="button" title={sceneLabel(s)} aria-pressed={i === selected}
                className={`branch-box${s.endings.length ? ' ending' : ''}${reached.has(i) ? '' : ' unreached'}${s.exits.some((e) => e.problem) ? ' loose' : ''}`}
                style={{ left: at[i].x, top: at[i].y, width: BOX.width, height: BOX.height }}
                onClick={() => onSelect(i)} onDoubleClick={() => onOpen(s.block)}
              >
                <span className="branch-box-heading">{sceneLabel(s)}</span>
                {tags.length > 0 && <span className="branch-box-tags">{tags.join(' · ')}</span>}
              </button>
            );
          })}
        </div>
      </div>
      {scene && (
        <aside className="branch-side" aria-label={sceneLabel(scene)} aria-live="polite">
          <h3 dir="auto">{sceneLabel(scene)}</h3>
          <button type="button" className="dialog-btn" onClick={() => onOpen(scene.block)}>{t('branches.goToScene')}</button>
          <h4>{t('branches.waysIn')}</h4>
          {selected === 0 && <p>{t('branches.startsHere')}</p>}
          {!into.length && selected > 0 && <p>{t('branches.nothingLeads')}</p>}
          <ul>{into.map(({ exit, i }, k) => <li key={k}>{sceneButton(i)}<span dir="auto">{exitText(exit)}</span></li>)}</ul>
          <h4>{t('branches.waysOut')}</h4>
          <ul>
            {scene.exits.map((exit, k) => (
              <li key={k}>
                <span dir="auto">{exitText(exit)}</span>
                {exit.to !== null ? sceneButton(exit.to) : <em>{exitLabel(flow, exit)}</em>}
                {exit.needs.length > 0 && <small dir="auto">{t('branches.onlyIf', { conditions: conditionsText(exit.needs) })}</small>}
                {exit.sets.length > 0 && <small dir="auto">{t('branches.makes', { conditions: conditionsText(exit.sets) })}</small>}
              </li>
            ))}
            {scene.endings.map((e, k) => <li key={`e${k}`}><span dir="auto">{e.text || t('branches.noText')}</span><em>{t('branches.ending')}</em></li>)}
            {scene.runsOut && <li><em>{t('branches.scriptEnds')}</em></li>}
          </ul>
        </aside>
      )}
    </div>
  );
}

function PlayThrough({ flow, doc, names, onOpen }: { flow: Flow; doc: JSONContent; names: readonly string[]; onOpen: (block: number) => void }) {
  const { t } = useTranslation(['story', 'common']);
  const [trail, setTrail] = useState<PlayPoint[]>([START]);
  const page = useRef<HTMLDivElement>(null);
  const point = trail[trail.length - 1];
  const { blocks, stop } = playFrom(flow, point);
  const scene = flow.scenes[point.scene];
  // Each stretch is read from its top, and the keyboard starts there too.
  useEffect(() => {
    if (page.current) page.current.scrollTop = 0;
    if (trail.length > 1) page.current?.focus({ preventScroll: true });
  }, [trail]);

  const go = (next: PlayPoint) => setTrail((before) => [...before, next]);
  const take = (exit: FlowExit, after: number) => {
    const truths = withSets(point.truths, exit.sets);
    if (exit.below) go({ scene: point.scene, step: after, truths });
    else if (exit.to !== null) go({ scene: exit.to, step: 0, truths });
  };
  const trueNow = names.filter((name) => point.truths.has(conditionKey(name)));
  return (
    <div className="branch-play">
      <div className="branch-play-bar">
        <button type="button" className="dialog-btn" disabled={trail.length < 2} onClick={() => setTrail((before) => before.slice(0, -1))}>{t('common:back')}</button>
        <button type="button" className="dialog-btn" disabled={trail.length < 2} onClick={() => setTrail([START])}>{t('branches.startOver')}</button>
        <button type="button" className="dialog-btn" onClick={() => onOpen(blocks[0] ?? scene.block)}>{t('branches.goToScene')}</button>
        <span className="branch-play-true" dir="auto">
          {names.length > 0 && (trueNow.length ? t('branches.trueNow', { conditions: conditionsText(trueNow.map((name) => ({ name, is: true }))) }) : t('branches.nothingTrue'))}
        </span>
      </div>
      <div className="branch-play-page" ref={page} tabIndex={-1} aria-live="polite">
        <div className="branch-play-script">
          {point.step === 0 && scene.heading && <div className="draft-el draft-el-sceneHeading">{sceneLabel(scene)}</div>}
          {blocks.flatMap((block) => textBlocks(doc.content![block]).map((line, k) => (
            <div key={`${block}-${k}`} className={`draft-el draft-el-${line.type}`}>{jsonBlockText(line)}</div>
          )))}
        </div>
        <div className="branch-play-next">
          {stop.kind === 'choices' && stop.exits.map((exit) => {
            const offered = holds(exit.needs, point.truths);
            const linked = exit.below || exit.to !== null;
            return (
              <div key={exit.block}>
                <button type="button" className="branch-play-choice" dir="auto" disabled={!offered || !linked} onClick={() => take(exit, stop.after)}>
                  {exit.text || t('branches.noText')}
                </button>
                {!offered && <small dir="auto">{t('branches.onlyIf', { conditions: conditionsText(exit.needs) })}</small>}
                {!linked && <small>{exitLabel(flow, exit)}</small>}
              </div>
            );
          })}
          {stop.kind === 'move' && (
            <button type="button" className="branch-play-choice" dir="auto"
              onClick={() => go({ scene: stop.to, step: 0, truths: withSets(point.truths, stop.exit?.sets ?? []) })}>
              {t('branches.continueTo', { scene: sceneLabel(flow.scenes[stop.to]) })}
            </button>
          )}
          {stop.kind === 'stuck' && <p>{t('branches.goToStuck')}</p>}
          {stop.kind === 'ending' && <p className="branch-play-ending" dir="auto">{stop.text || t('branches.ending')}</p>}
          {(stop.kind === 'ending' || stop.kind === 'end') && (
            <p>{t('branches.played', { count: new Set(trail.map((p) => p.scene)).size, total: flow.scenes.length })}</p>
          )}
        </div>
      </div>
    </div>
  );
}

interface Props {
  editor: Editor;
  onClose: () => void;
}

const BranchesDialog: React.FC<Props> = ({ editor, onClose }) => {
  const { t } = useTranslation(['story', 'common']);
  const id = useId();
  const live = useEditorDoc(editor);
  const doc = useMemo(
    () => (live ? withoutSuggestionsJSON(withPositions(editor)) : { type: 'doc', content: [] }),
    // The editor's document is read through withPositions.
    [live, editor],
  );
  const flow = useMemo(() => readFlow(doc), [doc]);
  const findings = useMemo(() => branchFindings(flow), [flow]);
  const names = useMemo(() => conditionNames(doc), [doc]);
  const [tab, setTab] = useState<'map' | 'check' | 'play'>('map');
  const [selected, setSelected] = useState(0);
  const branched = flow.scenes.some((s) => s.steps.some((step) => step.kind !== 'lines'));

  const open = (block: number) => {
    const pos = doc.content?.[block]?.attrs?.branchPos as number | undefined;
    onClose();
    // Once the dialog is gone: the page behind it cannot take focus before.
    if (pos !== undefined) requestAnimationFrame(() => goToPosition(editor, pos + 1));
  };
  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box branches-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} onClick={(e) => e.stopPropagation()}>
        <div className="dialog-header" id={`${id}-title`}>{t('branches.title')}</div>
        {!branched || !flow.scenes.length ? (
          <div className="dialog-body"><p>{t('branches.empty')}</p></div>
        ) : (
          <>
            <StoryPanelTabs value={tab} onChange={setTab} label={t('branches.title')} tabs={[
              { id: 'map', label: t('branches.map') },
              { id: 'check', label: <>{t('branches.check')}{findings.length > 0 && <span className="sp-tab-count">{findings.length}</span>}</> },
              { id: 'play', label: t('branches.play') },
            ]} />
            {tab === 'map' && <BranchMap flow={flow} selected={Math.min(selected, flow.scenes.length - 1)} onSelect={setSelected} onOpen={open} />}
            {tab === 'check' && (
              <div className="branch-checks">
                <p role="status">{findings.length ? t('branches.toCheck', { count: findings.length }) : t('branches.allGood')}</p>
                <ul>
                  {findings.map((f, i) => (
                    <li key={i}>
                      <button type="button" onClick={() => open(f.block)}>
                        <strong dir="auto">{sceneLabel(flow.scenes[f.scene])}{f.text ? ` · ${f.text}` : ''}</strong>
                        <span dir="auto">{findingText(f)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {/* A new play for a changed script: where the player stood may be gone. */}
            {tab === 'play' && <PlayThrough key={flow.scenes.length} flow={flow} doc={doc} names={names} onOpen={open} />}
          </>
        )}
        <div className="dialog-actions"><button type="button" onClick={onClose}>{t('common:close')}</button></div>
      </div>
    </ModalOverlay>
  );
};

export default BranchesDialog;
