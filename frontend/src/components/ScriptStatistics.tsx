import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '../i18n/format';
import type { Editor } from '@tiptap/react';
import { docJSON, useEditorDoc } from '../hooks/useEditorTransactions';
import { useEditorStore } from '../stores/editorStore';
import {
  computeOverviewStats,
  computeCharacterDialogue,
  computeGenderBreakdown,
  computeSceneBreakdown,
  computePacingData,
  computeCharacterPresence,
  computeCharacterInteractions,
  sortPresence,
  type PresenceOrder,
} from '../utils/scriptStatistics';
import { computeSceneTiming, formatRuntime, formatSceneDuration, getTimingColor } from '../utils/scriptTiming';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell,
  PieChart, Pie, Legend,
  AreaChart, Area,
} from 'recharts';
import '../styles/statistics.css';
import WritingHeatmap from './WritingHeatmap';
import Select from './Select';

interface Props {
  editor: Editor;
}

/** The presence map shows this many characters until the writer asks for everyone. */
const PRESENCE_ROWS = 20;
/** The interaction grid compares the characters in the most scenes; more would not fit a dialog. */
const INTERACTION_CHARACTERS = 12;

/** Opaque, from pale to mid blue, so the dark ink on it stays readable in every theme. */
const interactionFill = (strength: number) => {
  const mix = (pale: number, strong: number) => Math.round(pale + (strong - pale) * strength);
  return `rgb(${mix(219, 96)}, ${mix(234, 165)}, ${mix(254, 250)})`;
};
const PRESENCE_ORDERS: PresenceOrder[] = ['scenes', 'first', 'last', 'dialogue', 'name'];
/** A dot's size by how much the character says in the scene: a line, a few, or a lot. */
const dotSize = (speeches: number) => (speeches >= 4 ? 12 : speeches >= 2 ? 9 : 6);

const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16'];

const ScriptStatistics: React.FC<Props> = ({ editor }) => {
  const { t } = useTranslation(['tools', 'common', 'messages']);
  const { characterProfiles, pageCount, setStatisticsOpen, statisticsScrollTo, setStatisticsScrollTo } = useEditorStore();

  const doc = docJSON(useEditorDoc(editor) ?? editor.state.doc);

  const overview = useMemo(() => computeOverviewStats(doc, pageCount), [doc, pageCount]);
  const charDialogue = useMemo(() => computeCharacterDialogue(doc, characterProfiles), [doc, characterProfiles]);
  const genderStats = useMemo(() => computeGenderBreakdown(charDialogue), [charDialogue]);
  const sceneBreakdown = useMemo(() => computeSceneBreakdown(doc), [doc]);
  const pacingData = useMemo(() => computePacingData(doc), [doc]);
  const charPresence = useMemo(() => computeCharacterPresence(doc, characterProfiles), [doc, characterProfiles]);
  const [presenceOrder, setPresenceOrder] = useState<PresenceOrder>('scenes');
  const [presenceAll, setPresenceAll] = useState(false);
  const [presenceTip, setPresenceTip] = useState<{ name: string; text: string } | null>(null);
  const presenceRows = useMemo(() => {
    const sorted = sortPresence(charPresence, presenceOrder);
    return presenceAll ? sorted : sorted.slice(0, PRESENCE_ROWS);
  }, [charPresence, presenceOrder, presenceAll]);
  const interactionCast = useMemo(
    () => sortPresence(charPresence, 'scenes').slice(0, INTERACTION_CHARACTERS),
    [charPresence],
  );
  const interactions = useMemo(
    () => computeCharacterInteractions(doc, interactionCast.map((cp) => cp.name)),
    [doc, interactionCast],
  );
  const neverTogether = useMemo(
    () => interactionCast.flatMap((a, i) => interactionCast.slice(i + 1).flatMap((b, k) =>
      interactions.shared[i][i + 1 + k] === 0
        ? [{ key: `${i}:${i + 1 + k}`, label: t('statistics.interactions.pair', { a: a.name, b: b.name }) }]
        : [])),
    [interactionCast, interactions, t],
  );
  const [interactionTip, setInteractionTip] = useState<{ name: string; text: string } | null>(null);
  const timingResult = useMemo(() => computeSceneTiming(doc), [doc]);

  const sceneHeadings = useMemo(() => pacingData.map((d) => d.heading), [pacingData]);

  useEffect(() => {
    if (!statisticsScrollTo) return;
    const id = statisticsScrollTo;
    const timer = setTimeout(() => {
      const el = document.getElementById(id);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setStatisticsScrollTo(null);
    }, 50);
    return () => clearTimeout(timer);
  }, [statisticsScrollTo, setStatisticsScrollTo]);

  return (
    <div className="stats-panel">
      <div className="stats-header">
        <h2 className="stats-title">{t('statistics.title')}</h2>
        <button className="stats-close" onClick={() => setStatisticsOpen(false)} title={t('common:close')}>&times;</button>
      </div>

      <div className="stats-content">
        {/* A. Overview Cards */}
        <div className="stats-overview-cards">
          <div className="stats-card">
            <div className="stats-card-value">{overview.totalPages}</div>
            <div className="stats-card-label">{t('statistics.cards.pages')}</div>
            <div className="stats-card-sub">{t('statistics.cards.estimated', { time: timingResult.totalSeconds > 0 ? formatRuntime(timingResult.totalSeconds) : formatRuntime(overview.estimatedRuntime * 60) })}</div>
          </div>
          <div className="stats-card">
            <div className="stats-card-value">{overview.totalScenes}</div>
            <div className="stats-card-label">{t('statistics.cards.scenes')}</div>
            <div className="stats-card-sub">{t('statistics.cards.averageSceneLength', { value: overview.averageSceneLength.toFixed(1) })}</div>
          </div>
          <div className="stats-card">
            <div className="stats-card-value">{overview.totalCharacters}</div>
            <div className="stats-card-label">{t('statistics.cards.characters')}</div>
            <div className="stats-card-sub">{t('statistics.cards.dialogueLines', { count: overview.totalDialogueLines })}</div>
          </div>
          <div className="stats-card">
            <div className="stats-card-value">{formatNumber(overview.totalWords)}</div>
            <div className="stats-card-label">{t('statistics.cards.words')}</div>
            <div className="stats-card-sub">{t('statistics.cards.perPage', { count: overview.totalPages > 0 ? Math.round(overview.totalWords / overview.totalPages) : 0 })}</div>
          </div>
        </div>

        {/* B. Dialogue Distribution */}
        <WritingHeatmap editor={editor} />

        <div className="stats-section">
          <h3 className="stats-section-title">{t('statistics.dialogue.title')}</h3>
          <div className="stats-dialogue-chart">
            {charDialogue.length > 0 ? (
              <ResponsiveContainer width="100%" height={Math.max(200, charDialogue.slice(0, 15).length * 28)}>
                <BarChart data={charDialogue.slice(0, 15)} layout="vertical" margin={{ left: 100, right: 20, top: 5, bottom: 5 }}>
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={95} />
                  <Tooltip
                    formatter={((value: any, name: any) => [
                      name === 'wordCount' ? t('statistics.dialogue.wordsValue', { count: Number(value) }) : `${Number(value).toFixed(1)}%`,
                      name === 'wordCount' ? t('statistics.dialogue.wordsLabel') : t('statistics.dialogue.percentOfDialogue'),
                    ]) as any}
                    contentStyle={{ background: '#1a1a1a', border: '1px solid #333', borderRadius: 4, fontSize: 12 }}
                  />
                  <Bar dataKey="wordCount" name="wordCount" radius={[0, 3, 3, 0]}>
                    {charDialogue.slice(0, 15).map((entry, idx) => (
                      <Cell key={entry.name} fill={entry.color || COLORS[idx % COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="stats-empty">{t('statistics.dialogue.empty')}</div>
            )}
          </div>
          {charDialogue.length > 0 && (
            <table className="stats-table">
              <thead>
                <tr>
                  <th>{t('statistics.dialogue.columns.character')}</th>
                  <th>{t('statistics.dialogue.columns.lines')}</th>
                  <th>{t('statistics.dialogue.columns.words')}</th>
                  <th>{t('statistics.dialogue.columns.percentDialogue')}</th>
                  <th>{t('statistics.dialogue.columns.scenes')}</th>
                  <th>{t('statistics.dialogue.columns.role')}</th>
                </tr>
              </thead>
              <tbody>
                {charDialogue.map((c) => (
                  <tr key={c.name}>
                    <td>
                      <span className="stats-color-dot" style={{ background: c.color || '#666' }} />
                      {c.name}
                    </td>
                    <td>{c.lineCount}</td>
                    <td>{c.wordCount}</td>
                    <td>{c.dialoguePercentage.toFixed(1)}%</td>
                    <td>{c.sceneCount}</td>
                    <td>{c.role || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* C. Gender Analysis */}
        {genderStats.length > 0 && (
          <div className="stats-section">
            <h3 className="stats-section-title">{t('statistics.gender.title')}</h3>
            <div className="stats-gender-row">
              <div className="stats-gender-chart">
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart>
                    <Pie
                      data={genderStats}
                      dataKey="wordCount"
                      nameKey="gender"
                      cx="50%"
                      cy="50%"
                      innerRadius={40}
                      outerRadius={75}
                      paddingAngle={2}
                      label={({ gender, dialoguePercentage }: any) => `${gender} ${Number(dialoguePercentage).toFixed(0)}%`}
                    >
                      {genderStats.map((_, idx) => (
                        <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={((value: any) => [t('statistics.dialogue.wordsValue', { count: Number(value) }), t('statistics.series.dialogue')]) as any}
                      contentStyle={{ background: '#1a1a1a', border: '1px solid #333', borderRadius: 4, fontSize: 12 }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <table className="stats-table stats-gender-table">
                <thead>
                  <tr><th>{t('statistics.gender.columns.gender')}</th><th>{t('statistics.gender.columns.characters')}</th><th>{t('statistics.gender.columns.lines')}</th><th>{t('statistics.gender.columns.words')}</th><th>%</th></tr>
                </thead>
                <tbody>
                  {genderStats.map((g, idx) => (
                    <tr key={g.gender}>
                      <td>
                        <span className="stats-color-dot" style={{ background: COLORS[idx % COLORS.length] }} />
                        {g.gender}
                      </td>
                      <td>{g.characters}</td>
                      <td>{g.lineCount}</td>
                      <td>{g.wordCount}</td>
                      <td>{g.dialoguePercentage.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* D. Scene Breakdown — 2×2 grid */}
        <div className="stats-section">
          <h3 className="stats-section-title">{t('statistics.scenes.title')}</h3>
          <div className="stats-breakdown-grid">
            {/* INT vs EXT */}
            <div className="stats-mini-chart">
              <div className="stats-mini-title">{t('statistics.scenes.interiorExterior')}</div>
              <ResponsiveContainer width="100%" height={160}>
                <PieChart>
                  <Pie
                    data={[
                      { name: 'INT.', value: sceneBreakdown.intCount },
                      { name: 'EXT.', value: sceneBreakdown.extCount },
                      { name: 'INT./EXT.', value: sceneBreakdown.intExtCount },
                    ].filter((d) => d.value > 0)}
                    dataKey="value"
                    nameKey="name"
                    cx="50%" cy="50%" outerRadius={55}
                    label={({ name, value }: any) => `${name} ${value}`}
                  >
                    <Cell fill="#3b82f6" />
                    <Cell fill="#10b981" />
                    <Cell fill="#f59e0b" />
                  </Pie>
                  <Tooltip contentStyle={{ background: '#1a1a1a', border: '1px solid #333', borderRadius: 4, fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>

            {/* DAY vs NIGHT */}
            <div className="stats-mini-chart">
              <div className="stats-mini-title">{t('statistics.scenes.timeOfDay')}</div>
              <ResponsiveContainer width="100%" height={160}>
                <PieChart>
                  <Pie
                    data={[
                      { name: t('statistics.scenes.day'), value: sceneBreakdown.dayCount },
                      { name: t('statistics.scenes.night'), value: sceneBreakdown.nightCount },
                      { name: t('statistics.scenes.other'), value: sceneBreakdown.otherTimeCount },
                    ].filter((d) => d.value > 0)}
                    dataKey="value"
                    nameKey="name"
                    cx="50%" cy="50%" outerRadius={55}
                    label={({ name, value }: any) => `${name} ${value}`}
                  >
                    <Cell fill="#f59e0b" />
                    <Cell fill="#6366f1" />
                    <Cell fill="#94a3b8" />
                  </Pie>
                  <Tooltip contentStyle={{ background: '#1a1a1a', border: '1px solid #333', borderRadius: 4, fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>

            {/* Scene Length Distribution */}
            <div className="stats-mini-chart">
              <div className="stats-mini-title">{t('statistics.scenes.lengthDistribution')}</div>
              <ResponsiveContainer width="100%" height={160}>
                <BarChart data={sceneBreakdown.sceneLengthBuckets} margin={{ left: 0, right: 10, top: 5, bottom: 5 }}>
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} allowDecimals={false} />
                  <Tooltip contentStyle={{ background: '#1a1a1a', border: '1px solid #333', borderRadius: 4, fontSize: 12 }} />
                  <Bar dataKey="count" fill="#8b5cf6" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Location Frequency */}
            <div className="stats-mini-chart">
              <div className="stats-mini-title">{t('statistics.scenes.topLocations')}</div>
              {sceneBreakdown.locationFrequency.length > 0 ? (
                <ResponsiveContainer width="100%" height={160}>
                  <BarChart data={sceneBreakdown.locationFrequency.slice(0, 8)} layout="vertical" margin={{ left: 80, right: 10, top: 5, bottom: 5 }}>
                    <XAxis type="number" tick={{ fontSize: 10 }} allowDecimals={false} />
                    <YAxis type="category" dataKey="location" tick={{ fontSize: 9 }} width={75} />
                    <Tooltip contentStyle={{ background: '#1a1a1a', border: '1px solid #333', borderRadius: 4, fontSize: 12 }} />
                    <Bar dataKey="count" fill="#14b8a6" radius={[0, 3, 3, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="stats-empty">{t('statistics.scenes.noLocations')}</div>
              )}
            </div>
          </div>
        </div>

        {/* E. Pacing Chart */}
        {pacingData.length > 0 && (
          <div className="stats-section">
            <h3 className="stats-section-title">{t('statistics.pacing.title')}</h3>
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={pacingData} margin={{ left: 10, right: 10, top: 5, bottom: 5 }}>
                <XAxis
                  dataKey="sceneIndex"
                  tick={{ fontSize: 10 }}
                  tickFormatter={(v: any) => t('statistics.pacing.sceneShort', { number: Number(v) + 1 })}
                />
                <YAxis tick={{ fontSize: 10 }} label={{ value: t('statistics.dialogue.wordsLabel'), angle: -90, position: 'insideLeft', fontSize: 10 }} />
                <Tooltip
                  labelFormatter={(v: any) => sceneHeadings[v as number] || t('statistics.pacing.sceneLabel', { number: pacingData[v as number]?.number ?? (v as number) + 1 })}
                  formatter={((value: any, name: any) => [t('statistics.dialogue.wordsValue', { count: Number(value) }), name === 'dialogueWords' ? t('statistics.series.dialogue') : t('statistics.series.action')]) as any}
                  contentStyle={{ background: '#1a1a1a', border: '1px solid #333', borderRadius: 4, fontSize: 12 }}
                />
                <Area type="monotone" dataKey="dialogueWords" stackId="1" stroke="#3b82f6" fill="#3b82f680" name="dialogueWords" />
                <Area type="monotone" dataKey="actionWords" stackId="1" stroke="#f59e0b" fill="#f59e0b80" name="actionWords" />
                <Legend formatter={(value: any) => (value === 'dialogueWords' ? t('statistics.series.dialogue') : t('statistics.series.action'))} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* F. Character Presence Map */}
        {charPresence.length > 0 && (
          <div className="stats-section">
            <h3 className="stats-section-title">{t('statistics.presence.title')}</h3>
            <div className="stats-presence-controls">
              <label>
                {t('statistics.presence.order')}
                <Select value={presenceOrder} onChange={(e) => setPresenceOrder(e.target.value as PresenceOrder)}>
                  {PRESENCE_ORDERS.map((order) => (
                    <option key={order} value={order}>{{
                      scenes: t('statistics.presence.orders.scenes'),
                      first: t('statistics.presence.orders.first'),
                      last: t('statistics.presence.orders.last'),
                      dialogue: t('statistics.presence.orders.dialogue'),
                      name: t('statistics.presence.orders.name'),
                    }[order]}</option>
                  ))}
                </Select>
              </label>
              {charPresence.length > PRESENCE_ROWS && (
                <label>
                  <input type="checkbox" checked={presenceAll} onChange={(e) => setPresenceAll(e.target.checked)} />
                  {t('statistics.presence.showEveryone', { count: charPresence.length })}
                </label>
              )}
            </div>
            <div className="stats-presence-scroll">
              <table className="stats-presence-table">
                <thead>
                  <tr>
                    <th className="stats-presence-name-col">{t('statistics.dialogue.columns.character')}</th>
                    <th className="stats-presence-absence-col" title={t('statistics.presence.absenceTip')}>{t('statistics.presence.absence')}</th>
                    {pacingData.map((scene, i) => (
                      <th key={i} className="stats-presence-scene-col" title={scene.heading}>
                        {scene.number}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {presenceRows.map((cp) => {
                    const gap = cp.longestAbsence;
                    const inGap = (i: number) => !!gap && i >= gap.from && i < gap.from + gap.length;
                    const absenceTip = gap ? t('statistics.presence.absenceRange', { from: pacingData[gap.from].number, to: pacingData[gap.from + gap.length - 1].number }) : undefined;
                    return (
                      <tr key={cp.name}>
                        <td className="stats-presence-name-col">
                          <span className="stats-color-dot" style={{ background: cp.color || '#666' }} />
                          {cp.name}
                        </td>
                        <td
                          className="stats-presence-absence-col"
                          title={absenceTip}
                          aria-label={absenceTip}
                          onClick={() => absenceTip && setPresenceTip({ name: cp.name, text: absenceTip })}
                        >
                          {gap ? t('messages:reports.count.scene', { count: gap.length }) : '—'}
                        </td>
                        {cp.scenes.map((present, i) => {
                          const tip = present ? t('statistics.presence.cellTip', {
                            scene: pacingData[i].number,
                            speeches: t('statistics.presence.speeches', { count: cp.speeches[i] }),
                            words: t('statistics.dialogue.wordsValue', { count: cp.words[i] }),
                          }) : undefined;
                          return (
                            <td
                              key={i}
                              className={`stats-presence-cell${inGap(i) ? ' stats-presence-gap' : ''}`}
                              title={tip}
                              aria-label={tip}
                              onClick={() => tip && setPresenceTip({ name: cp.name, text: tip })}
                            >
                              {present && (
                                <span
                                  className="stats-presence-dot"
                                  style={{ background: cp.color || '#3b82f6', width: dotSize(cp.speeches[i]), height: dotSize(cp.speeches[i]) }}
                                />
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {/* Tooltips never show on touch: a tapped cell's details appear here instead. */}
            <p className="stats-presence-tip" aria-live="polite">
              {presenceTip && <><strong>{presenceTip.name}</strong> {presenceTip.text}</>}
            </p>
          </div>
        )}

        {/* G. Character Interactions */}
        {interactionCast.length > 1 && (
          <div className="stats-section" id="stats-interactions">
            <h3 className="stats-section-title">{t('statistics.interactions.title')}</h3>
            <p className="stats-interactions-hint">{t('statistics.interactions.hint')}</p>
            <div className="stats-presence-scroll">
              <table className="stats-presence-table stats-interactions-table">
                <thead>
                  <tr>
                    <td className="stats-presence-name-col" />
                    {interactionCast.map((cp) => (
                      <th key={cp.name} scope="col" className="stats-interactions-head" title={cp.name}>
                        <span>{cp.name}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {interactionCast.map((a, i) => (
                    <tr key={a.name}>
                      <th scope="row" className="stats-presence-name-col">
                        <span className="stats-color-dot" style={{ background: a.color || '#666' }} />
                        {a.name}
                      </th>
                      {interactionCast.map((b, j) => {
                        const together = interactions.shared[i][j];
                        const own = i === j;
                        const name = own ? a.name : t('statistics.interactions.pair', { a: a.name, b: b.name });
                        const tip = own
                          ? t('statistics.interactions.ownTip', { scenes: together })
                          : together
                            ? t('statistics.interactions.pairTip', {
                                scenes: together,
                                exchanges: interactions.exchanges[i][j],
                                first: pacingData[interactions.firstTogether[i][j]].number,
                              })
                            : t('statistics.interactions.apart');
                        const strength = own ? 0 : together / Math.max(1, Math.min(interactions.shared[i][i], interactions.shared[j][j]));
                        return (
                          <td
                            key={b.name}
                            className={`stats-interactions-cell${own ? ' stats-interactions-own' : together ? ' stats-interactions-fill' : ''}`}
                            style={own || !together ? undefined : { background: interactionFill(strength) }}
                          >
                            <button
                              type="button"
                              className="stats-interactions-button"
                              title={`${name}: ${tip}`}
                              aria-label={`${name}: ${tip}`}
                              onClick={() => setInteractionTip({ name, text: tip })}
                            >
                              {own ? '' : together || ''}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="stats-presence-tip" aria-live="polite">
              {interactionTip && <><strong>{interactionTip.name}</strong> {interactionTip.text}</>}
            </p>
            {neverTogether.length > 0 && (
              <div className="stats-interactions-never">
                <strong id="stats-interactions-never">{t('statistics.interactions.never')}</strong>
                <ul aria-labelledby="stats-interactions-never">
                  {neverTogether.map((pair) => <li key={pair.key}>{pair.label}</li>)}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* H. Timing Report */}
        {timingResult.scenes.length > 0 && (
          <div className="stats-section" id="stats-timing-report">
            <h3 className="stats-section-title">{t('statistics.timing.title', { time: formatRuntime(timingResult.totalSeconds) })}</h3>
            <table className="stats-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t('statistics.timing.columns.scene')}</th>
                  <th>{t('statistics.series.dialogue')}</th>
                  <th>{t('statistics.series.action')}</th>
                  <th>{t('statistics.timing.columns.estimate')}</th>
                  <th>{t('statistics.timing.columns.cumulative')}</th>
                </tr>
              </thead>
              <tbody>
                {timingResult.scenes.map((st) => (
                  <tr key={st.sceneIndex}>
                    <td>{st.sceneIndex + 1}</td>
                    <td style={{ maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {st.heading}
                    </td>
                    <td>{formatSceneDuration(st.breakdown.dialogueSeconds)}</td>
                    <td>{formatSceneDuration(st.breakdown.actionSeconds)}</td>
                    <td style={{ color: getTimingColor(st.finalSeconds), fontWeight: 600 }}>
                      {formatSceneDuration(st.finalSeconds)}
                      {st.overrideSeconds != null && <span title={t('statistics.timing.manualOverride')}> *</span>}
                    </td>
                    <td>{formatRuntime(st.cumulativeSeconds)}</td>
                  </tr>
                ))}
                <tr style={{ fontWeight: 700, borderTop: '2px solid var(--fd-border)' }}>
                  <td></td>
                  <td>{t('statistics.timing.total')}</td>
                  <td></td>
                  <td></td>
                  <td>{formatRuntime(timingResult.totalSeconds)}</td>
                  <td></td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default ScriptStatistics;
