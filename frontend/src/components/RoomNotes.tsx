/**
 * Writers' room notes: what is still to do from every session, by person, and
 * the sessions themselves, latest first, one open at a time. Shown on the
 * project's Room Notes tab and, over a script, beside the ideas in Tools →
 * Idea Inbox. See utils/roomNotes.
 */
import React, { useEffect, useId, useMemo, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { useTranslation } from 'react-i18next';
import { useRoomNotesStore } from '../stores/roomNotesStore';
import { useLanguage } from '../i18n/useLanguage';
import { projectApi } from '../services/projectApi';
import type { ScriptMeta } from '../services/api';
import { episodeLabels, episodeScripts } from '../utils/seriesReports';
import { dayLabel, dayOf, isAbout, newSession, openSteps, roomPeople, sessionName, sortSessions, type RoomSession, type RoomStep } from '../utils/roomNotes';
import { uuid } from '../utils/uuid';
import { PluginSlot } from './PluginSlot';
import Select from './Select';
import { DraftText } from './StoryPanelParts';
import { showToast } from './Toast';

interface Props {
  projectId: string;
  /** The open script, when the notes are shown over it. */
  editor?: Editor | null;
  scriptId?: string | null;
}

interface EpisodeName { id: string; title: string }

const RoomNotes: React.FC<Props> = ({ projectId, editor = null, scriptId = null }) => {
  const { t } = useTranslation(['story', 'common', 'menu']);
  const { isRtl } = useLanguage();
  const current = useRoomNotesStore((s) => s.projectId === projectId);
  const stored = useRoomNotesStore((s) => s.sessions);
  const ready = useRoomNotesStore((s) => s.ready) && current;
  const error = useRoomNotesStore((s) => s.error);
  const { load, change, remove } = useRoomNotesStore.getState();
  const sessions = useMemo(() => (current ? stored : []), [current, stored]);
  const [scripts, setScripts] = useState<ScriptMeta[]>([]);
  const [about, setAbout] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const names = useId();

  useEffect(() => {
    let live = true;
    const read = () => {
      void load(projectId);
      projectApi.listScripts(projectId).then((list) => { if (live) setScripts(list); })
        .catch((err) => console.warn('[room notes] could not list the scripts', err));
    };
    read();
    // Sessions written down on another device show when the writer comes back to this one.
    const shown = () => { if (!document.hidden) read(); };
    document.addEventListener('visibilitychange', shown);
    return () => { live = false; document.removeEventListener('visibilitychange', shown); };
  }, [projectId, load]);

  const episodes = useMemo<EpisodeName[]>(() => {
    const list = episodeScripts(scripts);
    const labels = episodeLabels(list.map((s) => s.title));
    return list.map((s, i) => ({ id: s.id, title: labels[i] }));
  }, [scripts]);
  const filter = episodes.some((e) => e.id === about) ? about : '';
  const shown = useMemo(() => sortSessions(sessions).filter((s) => !filter || isAbout(s, filter)), [sessions, filter]);
  const todo = useMemo(() => openSteps(sessions, filter), [sessions, filter]);
  const people = useMemo(() => roomPeople(sessions), [sessions]);
  const today = dayOf(new Date());

  const save = async (apply: (list: RoomSession[]) => RoomSession[]): Promise<boolean> => {
    try {
      await change(projectId, apply);
      return true;
    } catch (err) {
      console.error('[room notes] could not save', err);
      showToast(t('room.saveFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
      return false;
    }
  };

  const edit = (id: string, apply: (session: RoomSession) => RoomSession) =>
    save((list) => list.map((s) => (s.id === id ? apply(s) : s)));

  const editStep = (id: string, step: RoomStep, values: Partial<RoomStep>) =>
    edit(id, (s) => ({ ...s, steps: s.steps.map((x) => (x.id === step.id ? { ...x, ...values } : x)) }));

  const add = async () => {
    setAdding(true);
    const session = newSession(uuid(), new Date(), sortSessions(sessions)[0]);
    const episode = filter || (episodes.some((e) => e.id === scriptId) ? scriptId : null);
    if (episode) session.script_ids = [episode];
    if (await save((list) => [...list, session])) setOpenId(session.id);
    setAdding(false);
  };

  const del = async (session: RoomSession) => {
    try {
      const gone = await remove(projectId, session);
      showToast(t('room.deleted'), 'info', {
        label: t('menu:edit.undo'),
        run: () => { void save((list) => (list.some((s) => s.id === gone.id) ? list : [...list, gone])); },
      });
    } catch (err) {
      console.error('[room notes] could not delete', err);
      showToast(t('room.saveFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  };

  // A step ticked off leaves the list, so a slip of the finger can be put back.
  const finish = async (session: RoomSession, step: RoomStep) => {
    if (!await editStep(session.id, step, { done: true })) return;
    showToast(t('room.stepDone', { step: step.text }), 'success', {
      label: t('menu:edit.undo'),
      run: () => { void editStep(session.id, step, { done: false }); },
    });
  };

  const due = (step: RoomStep) => step.due && (
    <span className={!step.done && step.due < today ? 'room-late' : undefined}>
      {t(!step.done && step.due < today ? 'room.wasDue' : 'room.dueOn', { date: dayLabel(step.due) })}
    </span>
  );

  return (
    <div className="idea-inbox room-notes">
      <datalist id={names}>{people.map((who) => <option key={who} value={who} />)}</datalist>
      <div className="room-bar">
        <button type="button" className="sp-btn sp-btn-primary" disabled={!ready || adding} onClick={() => { void add(); }}>{t('room.new')}</button>
        {episodes.length > 1 && sessions.length > 0 && (
          <Select className="sp-select" value={filter} aria-label={t('room.show')} onChange={(e) => setAbout(e.target.value)}>
            <option value="">{t('room.allEpisodes')}</option>
            {episodes.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
          </Select>
        )}
      </div>
      {current && error && <p role="alert">{t('room.loadFailed', { message: error })}</p>}

      {todo.length > 0 && (
        <section aria-label={t('room.next')}>
          <h3 className="idea-group">{t('room.next')} <span className="sp-sec-count">{todo.reduce((n, g) => n + g.steps.length, 0)}</span></h3>
          {todo.map(({ who, steps }) => (
            <div key={who} className="room-person">
              <h4>{who || t('room.nobody')}</h4>
              <ul className="idea-list">
                {steps.map(({ session, step }) => (
                  <li key={step.id} className="room-todo">
                    <label>
                      <Tick checked={false} onTick={() => finish(session, step)} />
                      <span>{step.text}</span>
                    </label>
                    <span className="idea-place">
                      {due(step)}
                      {episodes.some((e) => e.id === step.script_id) && <span>{episodes.find((e) => e.id === step.script_id)!.title}</span>}
                      <button type="button" className="sp-link-btn" onClick={() => setOpenId(session.id)}>{sessionName(session, episodes)}</button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {ready && (
        <section aria-label={t('room.sessions')}>
          <h3 className="idea-group">{t('room.sessions')} <span className="sp-sec-count">{shown.length}</span></h3>
          {sessions.length === 0 && <p className="sp-note">{t('room.empty')}</p>}
          <ul className="idea-list">
            {shown.map((session) => {
              const open = openId === session.id;
              const left = session.steps.filter((s) => !s.done).length;
              return (
                <li key={session.id} className="idea-row" ref={open ? intoView : undefined}>
                  <button type="button" className="room-session" aria-expanded={open} onClick={() => setOpenId(open ? null : session.id)}>
                    <span className="room-caret" aria-hidden="true">{open ? '▾' : isRtl ? '◂' : '▸'}</span>
                    <span className="room-session-name">{sessionName(session, episodes)}</span>
                    {left > 0 && <span className="sp-sec-count">{t('room.left', { open: left })}</span>}
                  </button>
                  {open && (
                    <SessionForm projectId={projectId} session={session} episodes={episodes} names={names} editor={editor}
                      onEdit={(apply) => edit(session.id, apply)} onStep={(step, values) => editStep(session.id, step, values)}
                      onDelete={() => { void del(session); }} />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
};

/** A session opened from the steps above can be far down the list. */
const intoView = (row: HTMLElement | null) => row?.scrollIntoView?.({ block: 'nearest' });

const SessionForm: React.FC<{
  projectId: string;
  session: RoomSession;
  episodes: EpisodeName[];
  /** The id of the list of names already used. */
  names: string;
  editor: Editor | null;
  onEdit: (apply: (session: RoomSession) => RoomSession) => Promise<boolean>;
  onStep: (step: RoomStep, values: Partial<RoomStep>) => Promise<boolean>;
  onDelete: () => void;
}> = ({ projectId, session, episodes, names, editor, onEdit, onStep, onDelete }) => {
  const { t } = useTranslation(['story', 'common']);
  const draft = useRoomNotesStore((s) => s.drafts[session.id]);
  const unsaved = useRoomNotesStore((s) => s.unsaved);
  const { typeNotes, saveNotes } = useRoomNotesStore.getState();
  const notes = draft?.text ?? session.notes;
  const [what, setWhat] = useState('');
  const [who, setWho] = useState('');
  const [due, setDue] = useState('');
  const [adding, setAdding] = useState(false);
  const notesId = useId();

  const addStep = async () => {
    if (!what.trim() || adding) return;
    setAdding(true);
    const step: RoomStep = { id: uuid(), text: what.trim(), who: who.trim(), due, script_id: '', done: false };
    if (await onEdit((s) => ({ ...s, steps: [...s.steps, step] }))) {
      setWhat('');
      setWho('');
      setDue('');
    }
    setAdding(false);
  };

  const link = (id: string, on: boolean) =>
    onEdit((s) => ({ ...s, script_ids: on ? [...s.script_ids.filter((x) => x !== id), id] : s.script_ids.filter((x) => x !== id) }));

  return (
    <div className="room-form">
      <div className="idea-file">
        <label className="room-day">{t('room.date')}
          <DayInput value={session.date} onCommit={(date) => { void onEdit((s) => ({ ...s, date })); }} />
        </label>
        <label>{t('room.title')}
          <DraftText value={session.title} placeholder={t('room.titleHint')} onCommit={(title) => { void onEdit((s) => ({ ...s, title: title.trim() })); }} />
        </label>
      </div>
      <div className="idea-file">
        <label>{t('room.present')}
          <DraftText value={session.present} onCommit={(present) => { void onEdit((s) => ({ ...s, present: present.trim() })); }} />
        </label>
      </div>
      {episodes.length > 0 && (
        <fieldset className="room-episodes">
          <legend>{t('room.episodes')}</legend>
          {episodes.map((e) => (
            <label key={e.id}>
              <Tick checked={session.script_ids.includes(e.id)} onTick={(on) => link(e.id, on)} />
              {e.title}
            </label>
          ))}
        </fieldset>
      )}
      <label className="room-label" htmlFor={notesId}>{t('room.notes')}</label>
      <textarea id={notesId} className="sp-textarea room-text" rows={8} value={notes}
        onChange={(e) => typeNotes(projectId, session, e.target.value)} onBlur={() => { void saveNotes(projectId); }} />
      <PluginSlot slot="text-field" props={{
        editor,
        insertText: (spoken: string) => {
          const now = useRoomNotesStore.getState().drafts[session.id]?.text ?? session.notes;
          typeNotes(projectId, session, now.trim() ? `${now.trimEnd()} ${spoken}` : spoken);
        },
      }} />
      {draft && unsaved && <p role="alert">{t('room.unsaved', { message: unsaved })}</p>}

      <h4 className="room-label">{t('room.next')}</h4>
      <ul className="idea-list">
        {session.steps.map((step) => (
          <li key={step.id} className={`room-step${step.done ? ' room-step-done' : ''}`}>
            <Tick checked={step.done} label={t('room.markDone', { step: step.text })} onTick={(done) => onStep(step, { done })} />
            <DraftText className="room-what" value={step.text} aria-label={t('room.what')}
              onCommit={(value) => { if (!value.trim()) return false; void onStep(step, { text: value.trim() }); }} />
            <DraftText className="room-who" value={step.who} list={names} placeholder={t('room.who')} aria-label={t('room.who')}
              onCommit={(value) => { void onStep(step, { who: value.trim() }); }} />
            <DayInput value={step.due} label={t('room.due')} onCommit={(value) => { void onStep(step, { due: value }); }} />
            {episodes.length > 1 && (
              <Select className="sp-select room-step-episode" value={episodes.some((e) => e.id === step.script_id) ? step.script_id : ''}
                aria-label={t('room.stepEpisode')} onChange={(e) => { void onStep(step, { script_id: e.target.value }); }}>
                <option value="">{t('room.noEpisode')}</option>
                {episodes.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
              </Select>
            )}
            <button type="button" className="sp-icon-btn" title={t('room.removeStep')} aria-label={t('room.removeStep')}
              onClick={() => { void onEdit((s) => ({ ...s, steps: s.steps.filter((x) => x.id !== step.id) })); }}>
              &times;
            </button>
          </li>
        ))}
      </ul>
      <form className="room-step" onSubmit={(e) => { e.preventDefault(); void addStep(); }}>
        <input type="text" className="sp-input room-what" value={what} placeholder={t('room.whatHint')} aria-label={t('room.what')} onChange={(e) => setWhat(e.target.value)} />
        <input type="text" className="sp-input room-who" value={who} list={names} placeholder={t('room.who')} aria-label={t('room.who')} onChange={(e) => setWho(e.target.value)} />
        <input type="date" className="sp-input room-date" value={due} aria-label={t('room.due')} onChange={(e) => setDue(e.target.value)} />
        <button type="submit" className="sp-btn" disabled={!what.trim() || adding}>{t('room.addStep')}</button>
      </form>
      <button type="button" className="sp-btn room-delete" onClick={onDelete}>{t('room.delete')}</button>
    </div>
  );
};

/** A tick that shows at once and is taken back if it could not be saved. */
const Tick: React.FC<{ checked: boolean; label?: string; onTick: (on: boolean) => Promise<unknown> }> = ({ checked, label, onTick }) => {
  const [saving, setSaving] = useState<boolean | null>(null);
  return (
    <input type="checkbox" checked={saving ?? checked} aria-label={label}
      onChange={(e) => {
        setSaving(e.target.checked);
        void onTick(e.target.checked).finally(() => setSaving(null));
      }} />
  );
};

/** A day that is saved once it is whole: typing a year passes through the years 2, 20 and 202. */
const DayInput: React.FC<{ value: string; label?: string; onCommit: (day: string) => void }> = ({ value, label, onCommit }) => {
  const [typed, setTyped] = useState<string | null>(null);
  const commit = (day: string) => { if (day !== value) onCommit(day); };
  return (
    <input type="date" className="sp-input room-date" value={typed ?? value} aria-label={label}
      onChange={(e) => {
        setTyped(e.target.value);
        if (e.target.value >= '1900') commit(e.target.value);
      }}
      onBlur={() => {
        if (typed !== null) commit(typed);
        setTyped(null);
      }} />
  );
};

export default RoomNotes;
