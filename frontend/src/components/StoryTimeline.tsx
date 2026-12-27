/**
 * View → Story Timeline
 *
 * The script's plotlines as rows across its scenes, each scene as wide as its
 * screen time (utils/storyTimeline). Click a scene in a row to put it in that
 * plotline or take it out; click a scene number to go to it. Plotlines are
 * named, coloured and removed in the column on the left, which also says how
 * much of the script, and how many beats, each one carries. Beats linked to
 * scenes on the Beat Board (utils/beatScenes) show in a row of their own,
 * under the scenes they are linked to. Setups and payoffs marked in the
 * script's notes (utils/setupPayoff) show in a row of their own, each setup
 * joined to its payoffs by an arc. Cause and effect between scenes
 * (utils/storyCauses) shows as arrows in a row of its own: pick a scene number
 * to say which scenes it leads to, which lead to it, and where it happens in
 * the story. Story order lays the scenes out as the events happen instead of
 * as the script tells them. While the timeline is new to a script, a short
 * guide says what each row is for.
 *
 * A dialog over the editor rather than a view in its place, because putting a
 * scene in a plotline is an edit to its scene heading, and the editor has to
 * be there to make it. On a desktop it can pop out into a window of its own
 * (PanelPopout.tsx), as the 'story-timeline' panel.
 */
import React, { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useModalAccessibility } from '../hooks/useModalAccessibility';
import { ModalOverlay } from './ModalOverlay';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { noteColorHex, useEditorStore, type NoteInfo } from '../stores/editorStore';
import { PLOTLINE_COLORS, type Plotline } from '../utils/plotlines';
import {
  plotlineSummary,
  removePlotlineFromScenesTransaction,
  timelineScenes,
  timelineStoryLinks,
  toggleScenePlotlineTransaction,
  type TimelineScene,
  type TimelineSetup,
} from '../utils/storyTimeline';
import { storyLinkLabel } from '../utils/setupPayoff';
import { useStorySeries } from '../hooks/useStorySeries';
import { formatList } from '../i18n/format';
import { activeTimingOptions, formatSceneDuration } from '../utils/scriptTiming';
import { beatsByScene } from '../utils/beatScenes';
import { causeLinks, causeLinkTransaction, causeScenes, storyOrder, storyPlaceChoices, storyPlaceTransaction, STORY_START } from '../utils/storyCauses';
import { PanelPopoutButton } from './PanelPopout';
import { PanelPlaceContext, STORY_TIMELINE_PANEL } from './panelPlace';

interface Props {
  editor: Editor;
  onClose: () => void;
  isCollabGuest?: boolean;
  docked?: boolean;
  /** Drawn in a panel window of its own, filling it. */
  windowed?: boolean;
  /** Whether the dialog may pop out into a window (a desktop with docks). */
  canPopOut?: boolean;
}

const ORDER_KEY = 'opendraft:storyTimelineOrder';
const TIPS_KEY = 'opendraft:storyTimelineTipsHidden';
const CAUSES_KEY = 'opendraft:storyTimelineCauses';
function readFlag(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writeFlag(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* private mode: kept for this session only */ }
}
/** Where cause-and-effect arrows start and end in their row, and how high they may rise. */
const CAUSE_DOT_Y = 29;
const CAUSE_ARC_MAX = 24;

/** Narrowest a scene is drawn, so a short scene can still be clicked. */
const MIN_SCENE_PX = 18;
/** Width given to each second of screen time once a script is too long to fit
 *  the dialog — a minute is 36px — so the track scrolls with scenes still
 *  sized by screen time instead of all shrinking to MIN_SCENE_PX. */
const PX_PER_SECOND = 0.6;
/** Where the setup and payoff dots sit in their row, and how high an arc between them may rise. */
const LINK_DOT_Y = 27;
const LINK_ARC_MAX = 22;

interface StoryMarker { note: NoteInfo; kind: 'setup' | 'payoff'; linked: boolean; elsewhere?: string[] }

const isPaid = (setup: TimelineSetup<NoteInfo>) => setup.payoffs.length > 0 || setup.elsewhere.length > 0;

const StoryTimeline: React.FC<Props> = ({ editor, onClose, isCollabGuest = false, docked = false, windowed = false, canPopOut = false }) => {
  const { t } = useTranslation(['story', 'common']);
  const plotlines = useEditorStore((s) => s.plotlines);
  const beats = useEditorStore((s) => s.beats);
  const notes = useEditorStore((s) => s.notes);
  const pageLayout = useEditorStore((s) => s.pageLayout);
  const addPlotline = useEditorStore((s) => s.addPlotline);
  const updatePlotline = useEditorStore((s) => s.updatePlotline);
  const deletePlotline = useEditorStore((s) => s.deletePlotline);
  const rootRef = useRef<HTMLDivElement>(null);
  const [colorPickerFor, setColorPickerFor] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Plotline | null>(null);
  const [view, setView] = useState<'script' | 'story'>(() => (readFlag(ORDER_KEY) === 'story' ? 'story' : 'script'));
  const [tipsHidden, setTipsHidden] = useState(() => readFlag(TIPS_KEY) === '1');
  // The scene picked in the Cause and effect row, whose links show below the
  // rows: by its id, or its place for a scene with none, so an edit elsewhere
  // in the script (or a collaborator's) never moves the pick to another scene.
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [causesOn, setCausesOn] = useState(() => readFlag(CAUSES_KEY) === '1');
  const inline = docked || windowed;
  // For the pop-out button: in its window it goes back to the dialog; the
  // dialog pops out as a docked panel would.
  const place = useContext(PanelPlaceContext);
  const popPlace = useMemo(() => (windowed ? place : { where: 'dock' as const }), [windowed, place]);

  // Redraw on every change to the script — a collaborator's included.
  const [docVersion, setDocVersion] = useState(0);
  useEffect(() => {
    const bump = () => setDocVersion((v) => v + 1);
    editor.on('update', bump);
    return () => { editor.off('update', bump); };
  }, [editor]);

  const scenes = useMemo<TimelineScene[]>(
    () => timelineScenes(editor.state.doc, activeTimingOptions(pageLayout)),
    // docVersion stands for editor.state.doc, which is not a React value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor, docVersion, pageLayout],
  );
  // The same scenes as above, in the same order, with their stable ids and links.
  const causes = useMemo(
    () => causeScenes(editor.state.doc),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor, docVersion],
  );
  const sceneUids = useMemo(() => causes.map((s) => s.uid), [causes]);
  const order = useMemo(
    () => (causes.length === scenes.length ? storyOrder(causes) : scenes.map((s) => s.index)),
    [causes, scenes],
  );
  const links = useMemo(() => (causes.length === scenes.length ? causeLinks(causes, order) : []), [causes, scenes, order]);
  const outOfOrder = links.filter((l) => l.effectFirst).length;
  const movedInStory = causes.some((c) => c.storyAfter);
  // The scenes as drawn: as the script tells them, or as the story happens.
  const shown = useMemo(() => (view === 'story' ? order.map((i) => scenes[i]).filter(Boolean) : scenes), [view, order, scenes]);
  const shownAt = useMemo(() => {
    const at: number[] = [];
    shown.forEach((s, i) => { at[s.index] = i; });
    return at;
  }, [shown]);
  const linkedScenes = useMemo(() => new Set(links.flatMap((l) => [l.from, l.to])), [links]);
  const keyOf = (i: number) => causes[i]?.uid ?? `@${scenes[i]?.pos}`;
  const selected = useMemo(() => {
    if (selectedKey === null) return null;
    const i = selectedKey.startsWith('@')
      ? scenes.findIndex((s) => `@${s.pos}` === selectedKey)
      : causes.findIndex((c) => c.uid === selectedKey);
    return i >= 0 ? i : null;
  }, [selectedKey, scenes, causes]);
  const setSelected = (i: number | null) => setSelectedKey(i === null ? null : keyOf(i));
  const pick = selected !== null && selected < scenes.length ? scenes[selected] : null;
  // The row is shown once the script uses it, or the writer asks for it.
  const showCauses = links.length > 0 || movedInStory || causesOn;
  const placeChoices = useMemo(() => (selected === null ? new Set<number>() : storyPlaceChoices(causes, selected)), [causes, selected]);
  const linkedBeats = useMemo(() => beatsByScene(beats), [beats]);
  const beatsAt = (s: TimelineScene) => {
    const uid = sceneUids[s.index];
    return (uid && linkedBeats.get(uid)) || [];
  };
  const linkedBeatCount = useMemo(() => {
    const live = new Set(sceneUids.filter(Boolean));
    return beats.filter((b) => (b.sceneIds ?? []).some((id) => live.has(id))).length;
  }, [beats, sceneUids]);
  const series = useStorySeries(isCollabGuest, notes.some((n) => n.storyRole));
  const storyLinks = useMemo(
    () => timelineStoryLinks(editor.state.doc, scenes, notes, series),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor, docVersion, scenes, notes, series],
  );
  const markersByScene = useMemo(() => {
    const byScene = new Map<number, StoryMarker[]>();
    const add = (scene: number, marker: StoryMarker) => byScene.set(scene, [...(byScene.get(scene) ?? []), marker]);
    for (const setup of storyLinks.setups) {
      add(setup.scene, { note: setup.note, kind: 'setup', linked: isPaid(setup), elsewhere: setup.elsewhere.map((e) => e.title) });
      for (const payoff of setup.payoffs) add(payoff.scene, { note: payoff.note, kind: 'payoff', linked: true });
    }
    for (const { note, scene, setup } of storyLinks.outsidePayoffs) {
      add(scene, { note, kind: 'payoff', linked: true, elsewhere: [setup?.title ?? note.setupScript ?? ''] });
    }
    for (const payoff of storyLinks.orphanPayoffs) add(payoff.scene, { note: payoff.note, kind: 'payoff', linked: false });
    return byScene;
  }, [storyLinks]);
  const unpaidSetups = storyLinks.setups.filter((setup) => !isPaid(setup)).length;
  // Arcs are drawn between the centres of the ruler's scene cells, measured
  // after layout because a cell's width comes from flex and its minimum.
  const rulerRef = useRef<HTMLDivElement>(null);
  const [sceneCentres, setSceneCentres] = useState<number[]>([]);
  useLayoutEffect(() => {
    const ruler = rulerRef.current;
    // Only the arcs and arrows need the cells' places.
    if (!ruler || (!markersByScene.size && !(showCauses && links.length))) return;
    const measure = () => {
      const left = ruler.getBoundingClientRect().left;
      setSceneCentres(Array.from(ruler.children, (cell) => {
        const box = cell.getBoundingClientRect();
        return box.left - left + box.width / 2;
      }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(ruler);
    return () => observer.disconnect();
  }, [shown, markersByScene, showCauses, links.length]);
  const centreOf = (index: number) => sceneCentres[shownAt[index]];
  const totalSeconds = scenes.reduce((n, s) => n + s.seconds, 0);
  const unassigned = scenes.filter((s) => !s.plotlineIds.some((id) => plotlines.some((p) => p.id === id)));

  useEffect(() => {
    // In a window of its own, keys reach that window, not the editor's.
    const win = rootRef.current?.ownerDocument.defaultView ?? window;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
      if (docked && !rootRef.current?.contains(e.target as Node)) return;
      if (pendingDelete) { e.preventDefault(); setPendingDelete(null); return; }
      if (selected !== null) { e.preventDefault(); setSelected(null); return; }
      if (windowed) return;
      e.preventDefault();
      onClose();
    };
    win.addEventListener('keydown', onKey);
    return () => win.removeEventListener('keydown', onKey);
  }, [docked, windowed, onClose, pendingDelete, selected]);


  // A version from history is read-only, and so is its timeline.
  useModalAccessibility(rootRef, !inline);
  const editable = editor.isEditable;

  const toggle = (scene: TimelineScene, plotlineId: string) => {
    if (!editable) return;
    const tr = toggleScenePlotlineTransaction(editor.state, scene.pos, plotlineId);
    if (tr) editor.view.dispatch(tr);
  };

  const goTo = (scene: TimelineScene) => {
    if (!inline) onClose();
    editor.chain().focus().setTextSelection(scene.pos + 1).scrollIntoView().run();
  };

  const link = (cause: TimelineScene, effect: TimelineScene, on: boolean) => {
    if (!editable) return;
    const tr = causeLinkTransaction(editor.state, cause.pos, effect.pos, on);
    if (tr) editor.view.dispatch(tr);
  };
  const placeInStory = (scene: TimelineScene, value: string) => {
    if (!editable) return;
    const after = value === '' ? null : value === STORY_START ? STORY_START : Number(value);
    const tr = storyPlaceTransaction(editor.state, scene.pos, after);
    if (tr) editor.view.dispatch(tr);
  };
  const changeView = (next: 'script' | 'story') => {
    setView(next);
    writeFlag(ORDER_KEY, next);
  };
  const hideTips = () => {
    setTipsHidden(true);
    writeFlag(TIPS_KEY, '1');
  };

  const confirmDelete = () => {
    if (!pendingDelete) return;
    const tr = removePlotlineFromScenesTransaction(editor.state, pendingDelete.id);
    if (tr) editor.view.dispatch(tr);
    deletePlotline(pendingDelete.id);
    setPendingDelete(null);
  };

  const markerLine = (m: StoryMarker) => {
    const label = storyLinkLabel(m.note) || t('timeline.untitledNote');
    const scripts = formatList([...new Set(m.elsewhere)].filter(Boolean));
    if (scripts) return t(m.kind === 'setup' ? 'timeline.setupElsewhereLine' : 'timeline.payoffElsewhereLine', { label, scripts });
    if (m.kind === 'setup') return t(m.linked ? 'timeline.setupLine' : 'timeline.unpaidSetupLine', { label });
    return t(m.linked ? 'timeline.payoffLine' : 'timeline.orphanPayoffLine', { label });
  };
  const sceneTitle = (s: TimelineScene) => t('timeline.sceneTitle', { number: s.number, heading: s.heading, duration: formatSceneDuration(s.seconds) });
  // Every row lays its scenes out the same way, so the columns line up.
  const cellStyle = (s: TimelineScene): React.CSSProperties => ({
    flex: `${Math.max(s.seconds, 1)} 0 0`,
    minWidth: MIN_SCENE_PX,
  });
  // Room for every scene at its screen-time width. Sized only to fit them at
  // MIN_SCENE_PX, a feature-length script left no width over to share out by
  // screen time, and every scene came out the same.
  const trackMinWidth = useMemo(
    () => scenes.reduce((w, s) => w + Math.max(MIN_SCENE_PX, s.seconds * PX_PER_SECOND), 0),
    [scenes],
  );
  const trackStyle: React.CSSProperties = { minWidth: trackMinWidth };
  const causeTitle = (s: TimelineScene) => {
    const effects = links.filter((l) => l.from === s.index).map((l) => scenes[l.to]?.number);
    const from = links.filter((l) => l.to === s.index).map((l) => scenes[l.from]?.number);
    return [
      sceneTitle(s),
      effects.length ? t('timeline.leadsToList', { scenes: effects.join(', ') }) : '',
      from.length ? t('timeline.causedByList', { scenes: from.join(', ') }) : '',
      links.some((l) => l.effectFirst && (l.from === s.index || l.to === s.index)) ? t('timeline.effectFirst') : '',
    ].filter(Boolean).join('\n');
  };
  const placeValue = (s: TimelineScene) => {
    const after = causes[s.index]?.storyAfter ?? '';
    if (!after || after === STORY_START) return after;
    const anchor = causes.findIndex((c) => c.uid === after);
    return anchor >= 0 && anchor !== s.index ? String(scenes[anchor]?.pos ?? '') : '';
  };
  // What the timeline can show that this script does not use yet.
  const tips = [
    plotlines.length === 0 && 'plotlines' as const,
    linkedBeatCount === 0 && 'beats' as const,
    markersByScene.size === 0 && 'links' as const,
    links.length === 0 && 'causes' as const,
    !movedInStory && 'order' as const,
  ].filter((tip) => tip !== false);

  return (
    <div ref={rootRef} className={windowed ? 'story-timeline-window' : docked ? 'story-timeline-dock' : 'dialog-overlay'} onClick={inline ? undefined : onClose}>
      <div
        className="dialog-box story-timeline"
        onClick={(e) => { e.stopPropagation(); setColorPickerFor(null); }}
        role={inline ? 'region' : 'dialog'}
        aria-modal={inline ? undefined : true}
        aria-labelledby="story-timeline-title"
      >
        <div className="dialog-header story-timeline-header">
          <span id="story-timeline-title">{t('timeline.title')}</span>
          <span className="story-timeline-meta">
            {t('timeline.meta', { scenes: t('timeline.sceneCount', { count: scenes.length }), duration: formatSceneDuration(totalSeconds) })}
          </span>
          {scenes.length > 0 && movedInStory && (
            <div className="story-timeline-order" role="group" aria-label={t('timeline.order')}>
              {(['script', 'story'] as const).map((v) => (
                <button key={v} type="button" aria-pressed={view === v} className={view === v ? 'active' : undefined}
                  onClick={() => changeView(v)} title={v === 'story' ? t('timeline.storyOrderTip') : undefined}>
                  {t(v === 'story' ? 'timeline.storyOrder' : 'timeline.scriptOrder')}
                </button>
              ))}
            </div>
          )}
          {(windowed || canPopOut) && (
            <PanelPlaceContext.Provider value={popPlace}>
              <PanelPopoutButton panel={STORY_TIMELINE_PANEL} className="story-timeline-popout" />
            </PanelPlaceContext.Provider>
          )}
        </div>

        <div className="story-timeline-body">
          {scenes.length === 0 ? (
            <p className="story-timeline-empty">{t('timeline.empty')}</p>
          ) : (
            <div className="story-timeline-grid">
              {/* Left: the plotlines */}
              <div className="story-timeline-labels">
                <div className="story-timeline-label story-timeline-ruler-label">{t('timeline.scene')}</div>
                {linkedBeatCount > 0 && (
                  <div className="story-timeline-label story-timeline-beats-label">
                    <span>{t('timeline.beats')}</span>
                    <span className="story-timeline-sum">{t('timeline.linked', { count: linkedBeatCount })}</span>
                  </div>
                )}
                {markersByScene.size > 0 && (
                  <div className="story-timeline-label story-timeline-links-label">
                    <span>{t('timeline.setupsPayoffs')}</span>
                    <span className="story-timeline-sum">
                      {t('timeline.setupsSummary', { setups: storyLinks.setups.length, unpaid: unpaidSetups })}
                    </span>
                  </div>
                )}
                {showCauses && (
                <div className="story-timeline-label story-timeline-causes-label">
                    <span>{t('timeline.causes')}</span>
                    <span className={`story-timeline-sum${outOfOrder ? ' warn' : ''}`}>
                      {outOfOrder
                        ? t('timeline.causesOutOfOrder', { links: links.length, wrong: outOfOrder })
                        : t('timeline.causesSummary', { links: links.length })}
                    </span>
                  </div>
                )}
                {plotlines.map((p) => {
                  const sum = plotlineSummary(scenes, p.id);
                  const beatCount = beats.filter((b) => b.plotlineIds?.includes(p.id)).length;
                  return (
                    <div key={p.id} className="story-timeline-label">
                      <div className="story-timeline-swatch-wrap">
                        <button
                          className="story-timeline-swatch"
                          style={{ background: p.color }}
                          onClick={(e) => { e.stopPropagation(); setColorPickerFor(colorPickerFor === p.id ? null : p.id); }}
                          title={t('timeline.colour')}
                          aria-label={t('timeline.colourOf', { name: p.name || t('timeline.plotlineLower') })}
                        />
                        {colorPickerFor === p.id && (
                          <div className="story-timeline-colors" onClick={(e) => e.stopPropagation()}>
                            {PLOTLINE_COLORS.map((c) => (
                              <button
                                key={c}
                                className={`story-timeline-color${p.color === c ? ' active' : ''}`}
                                style={{ background: c }}
                                onClick={() => { updatePlotline(p.id, { color: c }); setColorPickerFor(null); }}
                                aria-label={c}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="story-timeline-label-text">
                        <input
                          className="story-timeline-name"
                          value={p.name}
                          onChange={(e) => updatePlotline(p.id, { name: e.target.value })}
                          placeholder={t('timeline.plotlineName')}
                          aria-label={t('timeline.plotlineName')}
                        />
                        <span className="story-timeline-sum">
                          {beatCount > 0
                            ? t('timeline.summaryWithBeats', { scenes: t('timeline.sceneCount', { count: sum.scenes }), duration: formatSceneDuration(sum.seconds), beats: t('timeline.beatCount', { count: beatCount }) })
                            : t('timeline.summary', { scenes: t('timeline.sceneCount', { count: sum.scenes }), duration: formatSceneDuration(sum.seconds) })}
                        </span>
                      </div>
                      <button
                        className="story-timeline-delete"
                        onClick={() => setPendingDelete(p)}
                        title={t('timeline.deletePlotlineTitle')}
                        aria-label={t('timeline.deleteNamed', { name: p.name || t('timeline.plotlineLower') })}
                      >
                        &times;
                      </button>
                    </div>
                  );
                })}
                {plotlines.length > 0 && (
                  <div className="story-timeline-label story-timeline-unassigned-label">
                    <span>{t('timeline.noPlotline')}</span>
                    <span className="story-timeline-sum">
                      {t('timeline.sceneCount', { count: unassigned.length })}
                    </span>
                  </div>
                )}
                <button className="story-timeline-add" onClick={() => addPlotline()}>{t('timeline.addPlotline')}</button>
                {!links.length && !movedInStory && (
                  <button className="story-timeline-add" aria-pressed={causesOn}
                    onClick={() => { const on = !causesOn; setCausesOn(on); writeFlag(CAUSES_KEY, on ? '1' : ''); if (!on) setSelected(null); }}>
                    {t(causesOn ? 'timeline.hideCauses' : 'timeline.showCauses')}
                  </button>
                )}
              </div>

              {/* Right: the scenes, by screen time */}
              <div className="story-timeline-tracks">
                <div ref={rulerRef} className="story-timeline-track story-timeline-ruler" style={trackStyle}>
                  {shown.map((s) => (
                    <button
                      key={s.pos}
                      className={`story-timeline-ruler-cell${selected === s.index ? ' selected' : ''}${causes[s.index]?.storyAfter ? ' moved' : ''}`}
                      style={cellStyle(s)}
                      onClick={() => goTo(s)}
                      title={t('timeline.goToScene', { scene: sceneTitle(s) })}
                    >
                      {s.number}
                    </button>
                  ))}
                </div>
                {linkedBeatCount > 0 && (
                  <div className="story-timeline-track story-timeline-beats" style={trackStyle} role="group" aria-label={t('timeline.linkedBeats')}>
                    {shown.map((s) => {
                      const here = beatsAt(s);
                      if (!here.length) return <span key={s.pos} className="story-timeline-beat-cell empty" style={cellStyle(s)} />;
                      return (
                        <button
                          key={s.pos}
                          className="story-timeline-beat-cell"
                          style={cellStyle(s)}
                          onClick={() => goTo(s)}
                          title={t('timeline.beatsTitle', { scene: sceneTitle(s), beats: here.map((b) => `• ${b.title || t('timeline.untitledBeat')}`).join('\n') })}
                          aria-label={t('timeline.beatsAtScene', { count: here.length, number: s.number })}
                        >
                          {here.slice(0, 3).map((b) => (
                            <span key={b.id} className="story-timeline-beat" style={b.color ? { background: b.color } : undefined} />
                          ))}
                          {here.length > 3 && <span className="story-timeline-beat-more">+{here.length - 3}</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
                {markersByScene.size > 0 && (
                  <div className="story-timeline-track story-timeline-links" style={trackStyle} role="group" aria-label={t('timeline.setupsPayoffs')}>
                    {shown.map((s) => {
                      const here = markersByScene.get(s.index);
                      if (!here) return <span key={s.pos} className="story-timeline-beat-cell empty" style={cellStyle(s)} />;
                      return (
                        <button
                          key={s.pos}
                          className="story-timeline-link-cell"
                          style={cellStyle(s)}
                          onClick={() => goTo(s)}
                          title={t('timeline.linksTitle', { scene: sceneTitle(s), items: here.map(markerLine).join('\n') })}
                          aria-label={t('timeline.linksAtScene', { number: s.number })}
                        >
                          {here.slice(0, 3).map((m) => (
                            <span
                              key={m.note.id}
                              className={`story-timeline-${m.kind}${m.linked ? '' : ' unlinked'}`}
                              style={{ '--link-colour': noteColorHex(m.note.color) } as React.CSSProperties}
                            />
                          ))}
                          {here.length > 3 && <span className="story-timeline-beat-more">+{here.length - 3}</span>}
                        </button>
                      );
                    })}
                    {sceneCentres.length === scenes.length && (
                      <svg className="story-timeline-arcs" aria-hidden="true">
                        {storyLinks.setups.flatMap((setup) => setup.payoffs
                          .filter((payoff) => payoff.scene !== setup.scene)
                          .map((payoff) => {
                            const from = centreOf(setup.scene);
                            const to = centreOf(payoff.scene);
                            const rise = Math.min(LINK_ARC_MAX, 6 + Math.abs(to - from) / 8);
                            return (
                              <path
                                key={`${setup.note.id}:${payoff.note.id}`}
                                className={shownAt[payoff.scene] < shownAt[setup.scene] ? 'backwards' : undefined}
                                d={`M ${from} ${LINK_DOT_Y} C ${from} ${LINK_DOT_Y - rise}, ${to} ${LINK_DOT_Y - rise}, ${to} ${LINK_DOT_Y}`}
                                stroke={noteColorHex(setup.note.color)}
                              />
                            );
                          }))}
                      </svg>
                    )}
                  </div>
                )}
 
                {showCauses && (
                <div className="story-timeline-track story-timeline-causes" style={trackStyle} role="group" aria-label={t('timeline.causes')}>
                    {shown.map((s) => (
                      <button
                        key={s.pos}
                        className={`story-timeline-cause-cell${linkedScenes.has(s.index) ? ' linked' : ''}${selected === s.index ? ' selected' : ''}`}
                        style={cellStyle(s)}
                        onClick={() => setSelected(selected === s.index ? null : s.index)}
                        aria-pressed={selected === s.index}
                        aria-label={t('timeline.causesAtScene', { number: s.number })}
                        title={causeTitle(s)}
                      >
                        <span className="story-timeline-cause-dot" />
                      </button>
                    ))}
                    {sceneCentres.length === shown.length && links.length > 0 && (
                      <svg className="story-timeline-arcs story-timeline-cause-arrows" aria-hidden="true">
                        <defs>
                          <marker id="story-cause-head" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                            <path d="M 0 0 L 8 4 L 0 8 z" />
                          </marker>
                        </defs>
                        {links.map((l) => {
                          const from = centreOf(l.from);
                          const to = centreOf(l.to);
                          const rise = Math.min(CAUSE_ARC_MAX, 6 + Math.abs(to - from) / 8);
                          const on = selected === l.from || selected === l.to;
                          return (
                            <path
                              key={`${l.from}:${l.to}`}
                              className={`${l.effectFirst ? 'backwards' : ''}${on ? ' on' : ''}`}
                              d={`M ${from} ${CAUSE_DOT_Y} C ${from} ${CAUSE_DOT_Y - rise}, ${to} ${CAUSE_DOT_Y - rise}, ${to} ${CAUSE_DOT_Y - 3}`}
                              markerEnd="url(#story-cause-head)"
                            />
                          );
                        })}
                      </svg>
                    )}
                  </div>
                )}
                {plotlines.map((p) => (
                  <div key={p.id} className="story-timeline-track" style={trackStyle} role="group" aria-label={p.name || t('timeline.plotlineCap')}>
                    {shown.map((s) => {
                      const on = s.plotlineIds.includes(p.id);
                      return (
                        <button
                          key={s.pos}
                          className={`story-timeline-cell${on ? ' on' : ''}`}
                          style={{ ...cellStyle(s), ...(on ? { background: p.color, borderColor: p.color } : {}) }}
                          onClick={() => toggle(s, p.id)}
                          disabled={!editable}
                          aria-pressed={on}
                          title={t(on ? 'timeline.cellOn' : 'timeline.cellOff', { scene: sceneTitle(s), name: p.name || t('timeline.thisPlotline') })}
                        />
                      );
                    })}
                  </div>
                ))}
                {plotlines.length > 0 && (
                  <div className="story-timeline-track story-timeline-unassigned" style={trackStyle}>
                    {shown.map((s) => (
                      <span
                        key={s.pos}
                        className={`story-timeline-cell${unassigned.includes(s) ? ' gap' : ''}`}
                        style={cellStyle(s)}
                        title={unassigned.includes(s) ? t('timeline.inNoPlotline', { scene: sceneTitle(s) }) : undefined}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
          {pick && (
            <section className="story-timeline-scene" aria-label={t('timeline.sceneHeader', { number: pick.number, heading: pick.heading })}>
              <div className="story-timeline-scene-head">
                <strong>{t('timeline.sceneHeader', { number: pick.number, heading: pick.heading })}</strong>
                <button type="button" onClick={() => goTo(pick)}>{t('timeline.goTo')}</button>
                <button type="button" className="story-timeline-scene-close" onClick={() => setSelected(null)}
                  aria-label={t('common:close')} title={t('common:close')}>&times;</button>
              </div>
              {([['leadsTo', links.filter((l) => l.from === pick.index).map((l) => l.to)],
                 ['causedBy', links.filter((l) => l.to === pick.index).map((l) => l.from)]] as const).map(([kind, others]) => (
                <div key={kind} className="story-timeline-scene-row">
                  <span className="story-timeline-scene-label">{t(kind === 'leadsTo' ? 'timeline.leadsTo' : 'timeline.causedBy')}</span>
                  {others.length === 0 && <span className="story-timeline-sum">{t('timeline.noLinks')}</span>}
                  {others.map((i) => (
                    <span key={i} className="story-timeline-chip" title={scenes[i].heading}>
                      <button type="button" className="story-timeline-chip-scene" onClick={() => setSelected(i)}>
                        {t('timeline.sceneOption', { number: scenes[i].number, heading: scenes[i].heading })}
                      </button>
                      {editable && (
                        <button type="button" className="story-timeline-chip-remove"
                          aria-label={t('timeline.removeLink', { number: scenes[i].number })}
                          onClick={() => (kind === 'leadsTo' ? link(pick, scenes[i], false) : link(scenes[i], pick, false))}>&times;</button>
                      )}
                    </span>
                  ))}
                  {editable && (
                    <select value="" aria-label={t(kind === 'leadsTo' ? 'timeline.addEffect' : 'timeline.addCause')}
                      onChange={(e) => {
                        const other = scenes[Number(e.target.value)];
                        if (!other) return;
                        if (kind === 'leadsTo') link(pick, other, true);
                        else link(other, pick, true);
                      }}>
                      <option value="">{t(kind === 'leadsTo' ? 'timeline.addEffect' : 'timeline.addCause')}</option>
                      {scenes.filter((o) => o.index !== pick.index && !others.includes(o.index)).map((o) => (
                        <option key={o.pos} value={o.index}>{t('timeline.sceneOption', { number: o.number, heading: o.heading })}</option>
                      ))}
                    </select>
                  )}
                </div>
              ))}
              <label className="story-timeline-scene-row">
                <span className="story-timeline-scene-label">{t('timeline.storyPlace')}</span>
                <select value={placeValue(pick)} disabled={!editable} onChange={(e) => placeInStory(pick, e.target.value)}>
                  <option value="">{t('timeline.asInScript')}</option>
                  <option value={STORY_START}>{t('timeline.atStart')}</option>
                  {scenes.filter((o) => o.index !== pick.index && (placeChoices.has(o.index) || placeValue(pick) === String(o.pos))).map((o) => (
                    <option key={o.pos} value={o.pos}>{t('timeline.afterScene', { scene: t('timeline.sceneOption', { number: o.number, heading: o.heading }) })}</option>
                  ))}
                </select>
              </label>
            </section>
          )}
          {scenes.length > 0 && plotlines.length === 0 && !tipsHidden && (
            <section className="story-timeline-guide" aria-labelledby="story-timeline-guide-title">
              <div className="story-timeline-guide-head">
                <strong id="story-timeline-guide-title">{t('timeline.guide.title')}</strong>
                <button type="button" onClick={hideTips}>{t('timeline.guide.hide')}</button>
              </div>
              <ul>
                {tips.map((tip) => <li key={tip}>{t(`timeline.guide.${tip}`)}</li>)}
              </ul>
            </section>
          )}
        </div>

        <div className="dialog-actions">
          <button className="dialog-primary" onClick={onClose}>{t('common:done')}</button>
        </div>
      </div>

      {pendingDelete && (
        <ModalOverlay className="dialog-overlay" onClick={(e) => { e.stopPropagation(); setPendingDelete(null); }}>
          <div className="dialog-box" onClick={(e) => e.stopPropagation()}>
            <div className="dialog-header">{t('timeline.deleteHeader')}</div>
            <div className="dialog-body">
              <p style={{ margin: 0 }}>
                {t('timeline.deleteConfirm', { name: pendingDelete.name || t('timeline.thisPlotline') })}
              </p>
            </div>
            <div className="dialog-actions">
              <button onClick={() => setPendingDelete(null)}>{t('common:cancel')}</button>
              <button className="dialog-primary" style={{ background: '#c0392b' }} onClick={confirmDelete}>{t('common:delete')}</button>
            </div>
          </div>
        </ModalOverlay>
      )}
    </div>
  );
};

export default StoryTimeline;
