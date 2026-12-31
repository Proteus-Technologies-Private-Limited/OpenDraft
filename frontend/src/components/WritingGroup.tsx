/**
 * A writing group's rota: whose pages are due, how long they may be, and who
 * still owes notes (utils/writingGroup). The second tab of File → Versions →
 * Share a Reader Copy, because that is how the pages go out and the notes come
 * back: the writer's own turn can be linked to one of their reader copies, and
 * whoever left notes on it under a member's name is ticked off.
 */
import React, { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useEditorStore } from '../stores/editorStore';
import { useWritingGroupStore } from '../stores/writingGroupStore';
import { useLanguage } from '../i18n/useLanguage';
import { formatList } from '../i18n/format';
import { readerCopies, readerLink, type ReaderCopySummary } from '../services/readerCopies';
import { copyText } from '../utils/copyText';
import { dayLabel, dayOf } from '../utils/roomNotes';
import { uuid } from '../utils/uuid';
import {
  duePages, editTurn, GROUP_LIMITS, hearFrom, isFinished, markSent, memberName, memberNamed, newTurn, nextMeetingDate,
  noteTally, overCap, owedNotes, owing, pagesDue, planRound, restoreMeeting, restoreMember, rotaText, setGiven,
  type GroupMeeting, type GroupTurn, type WritingGroup as Group,
} from '../utils/writingGroup';
import Select from './Select';
import { DayInput, DraftText } from './StoryPanelParts';
import { showToast } from './Toast';

interface Props {
  /** The writer's reader copies, or null while there are none to choose from. */
  copies: ReaderCopySummary[] | null;
  scriptId: string | null;
}

const WritingGroup: React.FC<Props> = ({ copies, scriptId }) => {
  const { t } = useTranslation(['dialogs', 'common', 'menu', 'story']);
  const { isRtl } = useLanguage();
  const group = useWritingGroupStore((s) => s.group);
  const { change, reload } = useWritingGroupStore.getState();
  const [name, setName] = useState('');
  const [start, setStart] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [showFinished, setShowFinished] = useState(false);
  // Names on a reader copy's notes that belong to nobody in the group, by the copy's token.
  const [others, setOthers] = useState<Record<string, string[]>>({});
  const [checkFailed, setCheckFailed] = useState(false);
  const today = dayOf(new Date());

  useEffect(() => reload(), [reload]);

  const save = (apply: (group: Group) => Group): boolean => {
    try {
      change(apply);
      return true;
    } catch (err) {
      console.error('[writing group] could not save', err);
      showToast(t('story:scriptProfile.saveFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
      return false;
    }
  };

  /** Save something that takes part of the rota away, and offer it back. */
  const removing = (message: string, apply: (group: Group) => Group, restore: (now: Group, before: Group) => Group) => {
    let before = group;
    if (!save((g) => { before = g; return apply(g); })) return;
    showToast(message, 'info', { label: t('menu:edit.undo'), run: () => { save((now) => restore(now, before)); } });
  };

  // Look for new notes on every linked copy somebody still owes notes on.
  const waiting = group.meetings.flatMap((m) => m.turns)
    .filter((turn) => owing(turn).length > 0 && copies?.some((c) => c.token === turn.copy)).map((turn) => turn.copy).join(' ');
  useEffect(() => {
    if (!waiting) return;
    let live = true;
    const tokens = waiting.split(' ');
    void Promise.allSettled(tokens.map((token) => readerCopies.feedback(token))).then((results) => {
      if (!live) return;
      const names = new Map<string, string[]>();
      results.forEach((result, i) => {
        if (result.status === 'fulfilled') names.set(tokens[i], [...new Set(result.value.feedback.map((item) => item.name.trim()))]);
        else console.error('[writing group] could not read the notes on a reader copy', result.reason);
      });
      setCheckFailed(names.size < tokens.length);
      const { group: now, change: apply } = useWritingGroupStore.getState();
      setOthers(Object.fromEntries([...names].map(([token, list]) =>
        [token, list.filter((n) => !memberNamed(now.members, n)).map((n) => n || t('readerCopies.anonymous'))])));
      const heard = (g: Group): Group => ({
        ...g, meetings: g.meetings.map((m) => ({ ...m, turns: m.turns.map((turn) => hearFrom(g, turn, names.get(turn.copy) ?? [])) })),
      });
      if (JSON.stringify(heard(now)) === JSON.stringify(now)) return;
      try {
        apply(heard);
      } catch (err) {
        console.error('[writing group] could not save who gave notes', err);
      }
    });
    return () => { live = false; };
  }, [waiting, t]);

  const addMember = () => {
    if (!name.trim()) return;
    if (save((g) => ({ ...g, members: [...g.members, { id: uuid(), name: name.trim() }] }))) setName('');
  };

  const plan = () => {
    const from = start || nextMeetingDate(group, today);
    if (save((g) => planRound(g, from))) setStart('');
  };

  const send = async () => {
    try {
      await copyText(rotaText(group, readerLink));
      showToast(t('writingGroup.copied'), 'success');
    } catch (err) {
      console.error('[writing group] could not copy the rota', err);
      showToast(t('menu:toasts.copyFailed'), 'error');
    }
  };

  const due = duePages(group);
  const owed = owedNotes(group);
  const current = group.meetings.filter((m) => !isFinished(m, today));
  const finished = group.meetings.filter((m) => isFinished(m, today)).reverse();

  const rows = (meetings: GroupMeeting[]) => (
    <ul className="idea-list">
      {meetings.map((meeting) => {
        const open = openId === meeting.id;
        return (
          <li key={meeting.id} className="idea-row">
            <button type="button" className="room-session" aria-expanded={open} onClick={() => setOpenId(open ? null : meeting.id)}>
              <span className="room-caret" aria-hidden="true">{open ? '▾' : isRtl ? '◂' : '▸'}</span>
              <span className="room-session-name">{dayLabel(meeting.date)}</span>
              <span className="sp-sec-count">{formatList(meeting.turns.map((turn) => memberName(group, turn.writer)))}</span>
            </button>
            {open && (
              <MeetingForm group={group} meeting={meeting} copies={copies} scriptId={scriptId} others={others} save={save}
                onDelete={() => removing(t('writingGroup.meetingDeleted'),
                  (g) => ({ ...g, meetings: g.meetings.filter((m) => m.id !== meeting.id) }), (now, before) => restoreMeeting(now, before, meeting.id))} />
            )}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="idea-inbox room-notes writing-group">
      <p className="reader-copies-intro">{t('writingGroup.intro')}</p>

      {due.length > 0 && (
        <section aria-label={t('writingGroup.pagesDue')}>
          <h3 className="idea-group">{t('writingGroup.pagesDue')}</h3>
          <ul className="idea-list">
            {due.map(({ meeting, due: day, writers }) => (
              <li key={meeting.id} className="room-todo">
                <button type="button" className="sp-link-btn" onClick={() => setOpenId(meeting.id)}>
                  {formatList(writers.map((id) => memberName(group, id)))}
                </button>
                <span className="idea-place">
                  <span className={day < today ? 'room-late' : undefined}>
                    {t(day < today ? 'story:room.wasDue' : 'story:room.dueOn', { date: dayLabel(day) })}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {owed.length > 0 && (
        <section aria-label={t('writingGroup.notesOwed')}>
          <h3 className="idea-group">{t('writingGroup.notesOwed')}</h3>
          <ul className="idea-list">
            {owed.map(({ reader, owed: list }) => (
              <li key={reader} className="room-todo">
                <strong>{memberName(group, reader)}</strong>
                <span className="idea-place">
                  {list.map(({ writer, date }) => (
                    <span key={`${writer} ${date}`} className={date < today ? 'room-late' : undefined}>
                      {memberName(group, writer)} ({t(date < today ? 'story:room.wasDue' : 'story:room.dueOn', { date: dayLabel(date) })})
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {checkFailed && <p className="sp-note" role="status">{t('writingGroup.checkFailed')}</p>}
      {(due.length > 0 || owed.length > 0) && (
        <button type="button" className="sp-btn" onClick={() => { void send(); }}>{t('writingGroup.copy')}</button>
      )}

      {group.members.length > 1 && (
        <section aria-label={t('writingGroup.meetings')}>
          <h3 className="idea-group">{t('writingGroup.meetings')}</h3>
          {rows(current)}
          <div className="room-step writing-group-day">
            <label className="writing-group-field">{t('writingGroup.nextMeeting')}
              <DayInput value={start || nextMeetingDate(group, today)} onCommit={setStart} />
            </label>
            <button type="button" className="sp-btn sp-btn-primary" onClick={plan}>{t('writingGroup.plan')}</button>
          </div>
          {finished.length > 0 && (
            <button type="button" className="sp-link-btn" aria-expanded={showFinished} onClick={() => setShowFinished(!showFinished)}>
              {t('writingGroup.finished')}
            </button>
          )}
          {showFinished && rows(finished)}
        </section>
      )}

      <section aria-label={t('writingGroup.members')}>
        <h3 className="idea-group">{t('writingGroup.members')}</h3>
        <ul className="idea-list">
          {group.members.map((member) => {
            const tally = noteTally(group, member.id);
            return (
              <li key={member.id} className="room-step">
                <DraftText className="room-what" value={member.name} aria-label={t('common:name')} onCommit={(value) => {
                  if (!value.trim()) return false;
                  return save((g) => ({ ...g, members: g.members.map((m) => (m.id === member.id ? { ...m, name: value.trim() } : m)) }));
                }} />
                {tally.asked > 0 && <span className="sp-note">{t('writingGroup.tally', tally)}</span>}
                <button type="button" className="sp-icon-btn" title={t('story:sceneStatus.remove', { name: member.name })} aria-label={t('story:sceneStatus.remove', { name: member.name })}
                  onClick={() => removing(t('writingGroup.removed', { name: member.name }),
                    (g) => ({ ...g, members: g.members.filter((m) => m.id !== member.id) }), (now, before) => restoreMember(now, before, member.id))}>
                  &times;
                </button>
              </li>
            );
          })}
        </ul>
        <form className="room-step" onSubmit={(e) => { e.preventDefault(); addMember(); }}>
          <input type="text" className="sp-input room-what" value={name} placeholder={t('common:name')} aria-label={t('common:name')}
            onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="sp-btn" disabled={!name.trim()}>{t('common:add')}</button>
        </form>
      </section>

      {group.members.length > 0 && (
        <section aria-label={t('writingGroup.rules')}>
          <h3 className="idea-group">{t('writingGroup.rules')}</h3>
          <div className="writing-group-rules">
            <label className="writing-group-field">{t('writingGroup.me')}
              <Select className="sp-select" value={group.me} onChange={(e) => { const me = e.target.value; save((g) => ({ ...g, me })); }}>
                <option value="">{t('common:none')}</option>
                {group.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </Select>
            </label>
            {(Object.keys(GROUP_LIMITS) as Array<keyof typeof GROUP_LIMITS>).map((rule) => (
              <label key={rule} className="writing-group-field">{t(`writingGroup.${rule}`)}
                <WholeNumber value={group[rule]} range={GROUP_LIMITS[rule]} blankZero={rule === 'pageCap'} placeholder={rule === 'pageCap' ? t('writingGroup.noCap') : undefined}
                  onCommit={(value) => save((g) => ({ ...g, [rule]: value }))} />
              </label>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

/** A whole number within a range; anything else typed is put back. An empty field is 0 where 0 is allowed. */
const WholeNumber: React.FC<{
  value: number;
  range: readonly [number, number];
  /** Show 0 as an empty field. */
  blankZero?: boolean;
  placeholder?: string;
  label?: string;
  onCommit: (value: number) => boolean;
}> = ({ value, range: [min, max], blankZero, placeholder, label, onCommit }) => (
  <DraftText className="writing-group-number" inputMode="numeric" value={blankZero && value === 0 ? '' : String(value)} placeholder={placeholder} aria-label={label}
    onCommit={(typed) => {
      const next = Number(typed.trim());
      return Number.isInteger(next) && next >= min && next <= max && onCommit(next);
    }} />
);

const MeetingForm: React.FC<{
  group: Group;
  meeting: GroupMeeting;
  copies: ReaderCopySummary[] | null;
  scriptId: string | null;
  others: Record<string, string[]>;
  save: (apply: (group: Group) => Group) => boolean;
  onDelete: () => void;
}> = ({ group, meeting, copies, scriptId, others, save, onDelete }) => {
  const { t } = useTranslation(['dialogs', 'common', 'story', 'tools']);
  const ids = useId();
  const pageCount = useEditorStore((s) => s.pageCount);

  const edit = (apply: (meeting: GroupMeeting) => GroupMeeting) =>
    save((g) => ({ ...g, meetings: g.meetings.map((m) => (m.id === meeting.id ? apply(m) : m)) }));
  const onTurn = (writer: string, apply: (turn: GroupTurn, group: Group) => GroupTurn) =>
    save((g) => editTurn(g, meeting.id, writer, (turn) => apply(turn, g)));

  const link = (turn: GroupTurn, token: string) => {
    // The open script's length is only a start: a writer may ask for notes on part of it.
    const ofOpenScript = Boolean(scriptId) && copies?.find((c) => c.token === token)?.source.script_id === scriptId;
    onTurn(turn.writer, (now, g) => ({
      ...(token ? markSent(g, now, true) : now),
      copy: token,
      heard: token === now.copy ? now.heard : [],
      pages: now.pages || (ofOpenScript ? pageCount : 0),
    }));
  };

  const free = group.members.filter((m) => !meeting.turns.some((turn) => turn.writer === m.id));
  return (
    <div className="room-form">
      <div className="room-step writing-group-day">
        <label className="writing-group-field">{t('story:room.date')}
          <DayInput value={meeting.date} onCommit={(date) => { if (date) edit((m) => ({ ...m, date })); }} />
        </label>
        <span className="sp-note">{t('writingGroup.pagesDue')} {t('story:room.dueOn', { date: dayLabel(pagesDue(group, meeting)) })}</span>
      </div>
      {meeting.turns.map((turn) => {
        const writer = memberName(group, turn.writer);
        // Pages taken back keep their copy and notes for when they are sent again, but show neither.
        const copy = turn.sent ? turn.copy : '';
        const unknown = others[copy] ?? [];
        return (
          <fieldset key={turn.writer} className="writing-group-turn">
            <legend>{writer}</legend>
            <div className="room-step">
              <label className="writing-group-tick">
                <input type="checkbox" checked={turn.sent} onChange={(e) => { const sent = e.target.checked; onTurn(turn.writer, (now, g) => markSent(g, now, sent)); }} />
                {t('writingGroup.sent')}
              </label>
              <label className="writing-group-field">{t('tools:statistics.cards.pages')}
                <WholeNumber value={turn.pages} range={[0, 9999]} blankZero onCommit={(pages) => onTurn(turn.writer, (now) => ({ ...now, pages }))} />
              </label>
              {overCap(group, turn.pages) && <span className="room-late" role="status">{t('writingGroup.overCap', { cap: group.pageCap })}</span>}
              {!turn.sent && (
                <button type="button" className="sp-icon-btn" title={t('story:sceneStatus.remove', { name: writer })} aria-label={t('story:sceneStatus.remove', { name: writer })}
                  onClick={() => edit((m) => ({ ...m, turns: m.turns.filter((x) => x.writer !== turn.writer) }))}>
                  &times;
                </button>
              )}
            </div>
            {turn.writer === group.me && copies && (copies.length > 0 || turn.copy) && (
              <div className="room-step">
                <label className="writing-group-field" htmlFor={`${ids}-copy`}>{t('writingGroup.copyLabel')}
                  <Select id={`${ids}-copy`} className="sp-select" value={copy} onChange={(e) => link(turn, e.target.value)}>
                    <option value="">{t('common:none')}</option>
                    {turn.copy && !copies.some((c) => c.token === turn.copy) && <option value={turn.copy}>{t('writingGroup.copyGone')}</option>}
                    {copies.filter((c) => !c.revoked_at || c.token === turn.copy).map((c) => (
                      <option key={c.token} value={c.token}>{`${c.title} · ${dayLabel(dayOf(new Date(c.created_at)))}`}</option>
                    ))}
                  </Select>
                </label>
              </div>
            )}
            {turn.writer === group.me && !(copies && copies.length > 0) && !turn.copy && <p className="sp-note">{t('writingGroup.copyHint')}</p>}
            {turn.sent && turn.readers.length > 0 && (
              <fieldset className="room-episodes">
                <legend>{t('writingGroup.gave')}</legend>
                {turn.readers.map((reader) => (
                  <label key={reader}>
                    <input type="checkbox" checked={turn.given.includes(reader)}
                      onChange={(e) => { const given = e.target.checked; onTurn(turn.writer, (now) => setGiven(now, reader, given)); }} />
                    {memberName(group, reader)}
                  </label>
                ))}
              </fieldset>
            )}
            {unknown.length > 0 && <p className="sp-note">{t('writingGroup.others', { names: formatList(unknown) })}</p>}
          </fieldset>
        );
      })}
      <div className="room-step">
        {free.length > 0 && (
          <Select className="sp-select writing-group-add" value="" aria-label={t('writingGroup.addWriter')}
            onChange={(e) => { const id = e.target.value; if (id) edit((m) => ({ ...m, turns: [...m.turns, newTurn(id)] })); }}>
            <option value="">{t('writingGroup.addWriter')}</option>
            {free.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
        )}
        <button type="button" className="sp-btn" onClick={onDelete}>{t('writingGroup.deleteMeeting')}</button>
      </div>
    </div>
  );
};

export default WritingGroup;
