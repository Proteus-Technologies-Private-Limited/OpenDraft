/**
 * The project's Season tab: its episodes against its storylines, a cell for
 * what happens to each storyline in each episode, and the stage each episode
 * has reached (utils/seasonBoard). Nothing here needs a script; an episode can
 * be given one once it is written.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useTranslation } from 'react-i18next';
import { FaExternalLinkAlt } from 'react-icons/fa';
import { useLanguage } from '../i18n/useLanguage';
import type { ScriptMeta } from '../services/api';
import { useSeasonStore } from '../stores/seasonStore';
import {
  addItem, changeItem, episodeName, episodesWith, MAX_EPISODES, moveItem, newEpisode, newSeason, newStoryline, readSeason,
  removeItem, restoreItem, SEASON_STAGES, setBeat, setUpSeason, storylineName, type Season, type SeasonEdit, type SeasonEpisode,
  type SeasonStage,
} from '../utils/seasonBoard';
import { episodeScripts } from '../utils/seriesReports';
import { DragGrip } from './ItemMenuParts';
import Select from './Select';
import { DraftText } from './StoryPanelParts';
import { showToast } from './Toast';

interface Props {
  projectId: string;
  scripts: ScriptMeta[];
  onOpenScript: (scriptId: string) => void;
  /** Show the board among the Series Reports, which save it as PDF or CSV. */
  onExport: () => void;
}

const SeasonBoard: React.FC<Props> = ({ projectId, scripts, onOpenScript, onExport }) => {
  const { t } = useTranslation(['projects', 'common', 'menu']);
  const { isRtl } = useLanguage();
  const loadedFor = useSeasonStore((s) => s.projectId);
  const items = useSeasonStore((s) => s.items);
  const status = useSeasonStore((s) => s.status);
  const error = useSeasonStore((s) => s.error);
  const load = useSeasonStore((s) => s.load);
  const change = useSeasonStore((s) => s.change);
  const save = useSeasonStore((s) => s.save);
  const season = useMemo(() => readSeason(items), [items]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => {
    void load(projectId);
    // What was planned on another device shows when the writer comes back to this one.
    const shown = () => { if (!document.hidden) void load(projectId); };
    document.addEventListener('visibilitychange', shown);
    return () => document.removeEventListener('visibilitychange', shown);
  }, [projectId, load]);

  const edit = (apply: SeasonEdit) => { void change(projectId, apply); };
  const remove = (id: string, name: string) => {
    const before = items;
    edit(removeItem(id));
    showToast(t('season.removed', { name }), 'info', { label: t('menu:edit.undo'), run: () => edit(restoreItem(id, before)) });
  };
  const dropped = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) edit(moveItem(String(active.id), String(over.id)));
  };

  if (loadedFor !== projectId || status === 'loading') return <p className="project-tab-empty" role="status">{t('view.loading')}</p>;
  if (status === 'failed') {
    return (
      <p className="season-error" role="alert">
        {t('season.loadFailed', { message: error })}{' '}
        <button type="button" className="sp-btn" onClick={() => { void load(projectId); }}>{t('common:retry')}</button>
      </p>
    );
  }

  const unsaved = error && (
    <p className="season-error" role="alert">
      {t('season.notSaved', { message: error })}{' '}
      <button type="button" className="sp-btn" onClick={() => { void save(projectId); }}>{t('common:retry')}</button>
    </p>
  );

  if (!season.episodes.length && !season.storylines.length) {
    return (
      <div className="season-board">
        {unsaved}
        <SeasonSetUp scripts={episodeScripts(scripts)} onSetUp={(count) => edit(setUpSeason(newSeason(count, episodeScripts(scripts))))} />
      </div>
    );
  }

  return (
    <div className="season-board">
      {unsaved}
      <div className="season-bar">
        <ul className="season-stages" aria-label={t('season.stages')}>
          {SEASON_STAGES.map((stage) => (
            <li key={stage} data-stage={stage}>
              {t(`season.stage.${stage}`)} <strong>{season.episodes.filter((e) => e.stage === stage).length}</strong>
            </li>
          ))}
        </ul>
        <button type="button" className="sp-btn" onClick={() => edit(addItem(newEpisode()))}>+ {t('season.addEpisode')}</button>
        <button type="button" className="sp-btn" onClick={() => edit(addItem(newStoryline(season.storylines)))}>+ {t('season.addStoryline')}</button>
        <button type="button" className="sp-btn" onClick={onExport}>{t('season.export')}</button>
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={dropped}>
        <div className="season-scroll">
          <table className="season-grid">
            <thead>
              <tr>
                <th scope="col" className="season-episode">{t('seriesReports.columns.episode')}</th>
                {season.storylines.map((storyline, i) => {
                  const name = storylineName(storyline);
                  const previous = season.storylines[i - 1];
                  const next = season.storylines[i + 1];
                  return (
                    <th key={storyline.id} scope="col" style={{ borderTopColor: storyline.color }}>
                      <div className="season-row">
                        <input type="color" value={storyline.color} aria-label={t('season.colorOf', { name })} title={t('season.colorOf', { name })}
                          onChange={(e) => edit(changeItem(storyline.id, { color: e.target.value }))} />
                        <DraftText value={storyline.name} placeholder={t('season.storyline')} aria-label={t('season.nameOf', { number: i + 1 })}
                          onCommit={(value) => edit(changeItem(storyline.id, { name: value.trim() }))} />
                        <button type="button" className="sp-icon-btn" aria-label={t('season.remove', { name })} title={t('season.remove', { name })}
                          onClick={() => remove(storyline.id, name)}>&times;</button>
                      </div>
                      <div className="season-row season-used">
                        <span>{t('season.usedIn', { used: episodesWith(season, storyline.id), total: season.episodes.length })}</span>
                        <button type="button" className="sp-icon-btn" disabled={!previous} aria-label={t('season.moveBack', { name })}
                          title={t('season.moveBack', { name })} onClick={() => previous && edit(moveItem(storyline.id, previous.id))}>{isRtl ? '›' : '‹'}</button>
                        <button type="button" className="sp-icon-btn" disabled={!next} aria-label={t('season.moveForward', { name })}
                          title={t('season.moveForward', { name })} onClick={() => next && edit(moveItem(storyline.id, next.id))}>{isRtl ? '‹' : '›'}</button>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              <SortableContext items={season.episodes.map((e) => e.id)} strategy={verticalListSortingStrategy}>
                {season.episodes.map((episode, i) => (
                  <EpisodeRow key={episode.id} season={season} episode={episode} index={i} scripts={scripts}
                    onEdit={edit} onRemove={remove} onOpenScript={onOpenScript} />
                ))}
              </SortableContext>
            </tbody>
          </table>
        </div>
      </DndContext>
    </div>
  );
};

const EpisodeRow: React.FC<{
  season: Season;
  episode: SeasonEpisode;
  index: number;
  scripts: ScriptMeta[];
  onEdit: (edit: SeasonEdit) => void;
  onRemove: (id: string, name: string) => void;
  onOpenScript: (scriptId: string) => void;
}> = ({ season, episode, index, scripts, onEdit, onRemove, onOpenScript }) => {
  const { t } = useTranslation('projects');
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: episode.id });
  const name = episodeName(episode, index, scripts);
  // A script that was deleted leaves the episode without one.
  const script = scripts.find((s) => s.id === episode.script_id);
  return (
    <tr ref={setNodeRef} className={isDragging ? 'dragging' : undefined} style={{ transform: CSS.Translate.toString(transform), transition }}>
      <th scope="row" className="season-episode">
        <div className="season-row">
          <DragGrip dragProps={{ ...attributes, ...listeners }} />
          <span className="season-number">{index + 1}</span>
          <DraftText value={episode.title} placeholder={episodeName({ ...episode, title: '' }, index, scripts)} aria-label={t('season.titleOf', { name: t('season.episodeNumber', { number: index + 1 }) })}
            onCommit={(value) => onEdit(changeItem(episode.id, { title: value.trim() }))} />
          <button type="button" className="sp-icon-btn" aria-label={t('season.remove', { name })} title={t('season.remove', { name })}
            onClick={() => onRemove(episode.id, name)}>&times;</button>
        </div>
        <div className="season-row season-choices">
          <span className="season-dot" data-stage={episode.stage} aria-hidden="true" />
          <Select className="sp-select" value={episode.stage} aria-label={t('season.stageOf', { name })}
            onChange={(e) => onEdit(changeItem(episode.id, { stage: e.target.value as SeasonStage }))}>
            {SEASON_STAGES.map((stage) => <option key={stage} value={stage}>{t(`season.stage.${stage}`)}</option>)}
          </Select>
          <Select className="sp-select" value={script?.id ?? ''} disabled={!scripts.length} aria-label={t('season.scriptOf', { name })}
            onChange={(e) => onEdit(changeItem(episode.id, { script_id: e.target.value }))}>
            <option value="">{t('season.noScript')}</option>
            {scripts.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </Select>
          {script && (
            <button type="button" className="sp-icon-btn" aria-label={t('season.openScript', { name })} title={t('season.openScript', { name })}
              onClick={() => onOpenScript(script.id)}><FaExternalLinkAlt aria-hidden="true" /></button>
          )}
        </div>
      </th>
      {season.storylines.map((storyline) => {
        const beat = season.beat(episode.id, storyline.id);
        const label = storylineName(storyline);
        return (
          <td key={storyline.id} data-storyline={label} className={beat ? 'filled' : undefined} style={{ '--storyline': storyline.color } as React.CSSProperties}>
            <DraftText multiline rows={3} value={beat} aria-label={`${name}: ${label}`}
              onCommit={(value) => onEdit(setBeat(episode.id, storyline.id, value))} />
          </td>
        );
      })}
    </tr>
  );
};

const SeasonSetUp: React.FC<{ scripts: ScriptMeta[]; onSetUp: (count: number) => void }> = ({ scripts, onSetUp }) => {
  const { t } = useTranslation('projects');
  const [count, setCount] = useState(String(Math.max(10, scripts.length)));
  return (
    <form className="season-set-up" onSubmit={(e) => { e.preventDefault(); onSetUp(Number(count)); }}>
      <p>{t('season.about')}{scripts.length > 0 && ` ${t('season.scriptsFirst')}`}</p>
      <label>
        {t('seriesReports.columns.episodes')}
        <input className="sp-input" type="number" min={Math.max(1, scripts.length)} max={Math.max(MAX_EPISODES, scripts.length)} required
          value={count} onChange={(e) => setCount(e.target.value)} />
      </label>
      <button type="submit" className="sp-btn sp-btn-primary">{t('season.setUp')}</button>
    </form>
  );
};

export default SeasonBoard;
