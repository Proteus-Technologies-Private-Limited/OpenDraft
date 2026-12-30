/**
 * File → Export → Story and Production → Distribution List: the people the
 * script goes to, which draft each of them has, and every send. OpenDraft does
 * not send email, so it makes the copies (PdfSecurityDialog) and gives the
 * addresses, and the writer records what went out.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaTimes } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import type { DistributionCopies } from './PdfSecurityDialog';
import SendFields from './SendFields';
import { showToast } from './Toast';
import { formatList, formatNumber } from '../i18n/format';
import type { ScriptMeta } from '../services/api';
import { projectApi } from '../services/projectApi';
import { scriptApi } from '../services/scriptApi';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { confirmAction } from '../utils/confirmAction';
import {
  activePeople, addPeople, draftsByPerson, emailAddresses, emptyDistribution, groupsOf, inGroup, normalizeDistribution, personName,
  recordSend, removePeople, sendsInOrder, statusOf,
  type Distribution, type DistributionPerson, type DistributionSend, type NewPerson, type PersonStatus,
} from '../utils/distribution';
import { readPeople } from '../utils/distributionPeople';
import { distributionReport, draftLabel, sendDate, sendLine } from '../utils/distributionReport';
import { saveReport } from '../utils/reportExport';
import { episodeScripts } from '../utils/seriesReports';
import { canRecord, currentSendDetails } from '../utils/sendDetails';
import '../styles/distribution.css';

interface Props {
  /** Make a watermarked copy for each of these people; saving them records the send. */
  onMakeCopies: (copies: DistributionCopies) => void;
  onClose: () => void;
}

/** In a live session there is no list to show: it is not shared, so the script's owner has none there either. */
export const DistributionUnavailable: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box" role="dialog" aria-modal="true" aria-labelledby="distribution-title" aria-describedby="distribution-live"
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
        <div className="dialog-header" id="distribution-title">{t('distribution.title')}</div>
        <div className="dialog-body"><p id="distribution-live">{t('distribution.live')}</p></div>
        <div className="dialog-actions">
          <button type="button" className="dialog-primary" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

/** Change the list as it is at that moment, so two edits in one tick do not undo each other. */
const change = (edit: (d: Distribution) => Distribution) => {
  const store = useEditorStore.getState();
  store.setDistribution(edit(store.distribution ?? emptyDistribution()));
};

const DistributionDialog: React.FC<Props> = ({ onMakeCopies, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const saved = useEditorStore((s) => s.distribution);
  const title = useEditorStore((s) => s.documentTitle);
  const list = useMemo(() => saved ?? emptyDistribution(), [saved]);
  const people = useMemo(() => activePeople(list), [list]);
  const drafts = useMemo(() => draftsByPerson(list), [list]);
  const removed = list.people.filter((p) => p.removed);
  const groups = groupsOf(people);

  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [status, setStatus] = useState<PersonStatus | ''>('');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [details, setDetails] = useState(currentSendDetails);

  const find = query.trim().toLowerCase();
  const shown = people.filter((p) => (!find || `${p.name}\n${p.email}`.toLowerCase().includes(find))
    && (!group || inGroup(p, group)) && (!status || statusOf(drafts.get(p.id)!) === status));
  const selected = people.filter((p) => chosen.has(p.id));
  const allShown = shown.length > 0 && shown.every((p) => chosen.has(p.id));

  const choose = (ids: readonly string[], on: boolean) => setChosen((was) => {
    const next = new Set(was);
    for (const id of ids) { if (on) next.add(id); else next.delete(id); }
    return next;
  });
  const edit = (id: string, patch: Partial<DistributionPerson>) =>
    change((d) => ({ ...d, people: d.people.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  const remove = (ids: readonly string[]) => {
    change((d) => removePeople(d, new Set(ids)));
    choose(ids, false);
  };

  const record = () => {
    change((d) => recordSend(d, details, selected.map((p) => p.id)));
    showToast(t('distribution.recorded', { number: formatNumber(selected.length) }), 'success');
    setChosen(new Set());
  };
  const copyEmails = async () => {
    const addresses = emailAddresses(selected);
    const without = selected.filter((p) => !p.email.trim()).length;
    try {
      await navigator.clipboard.writeText(addresses.join(', '));
      showToast([
        t('distribution.emailsCopied', { number: formatNumber(addresses.length) }),
        without ? t('distribution.withoutEmail', { number: formatNumber(without) }) : '',
      ].filter(Boolean).join(' '), 'success');
    } catch (err) {
      console.warn('[distribution] could not copy the addresses', err);
      showToast(t('distribution.copyFailed'), 'error');
    }
  };
  const exportReport = async (kind: 'csv' | 'pdf') => {
    try {
      await saveReport(distributionReport(list), kind, title);
    } catch (err) {
      showToast(t('reports.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  };

  const statusText = (p: DistributionPerson) => {
    const mine = drafts.get(p.id)!;
    const now = statusOf(mine);
    if (now === 'nothing') return <span className="distribution-status">{t('distribution.nothing')}</span>;
    return (
      <span className="distribution-status">
        {draftLabel(mine.latest!)} · {sendDate(mine.latest!.date)}
        {now === 'behind' && (
          <strong className="distribution-behind">{t('distribution.notReceived', { drafts: formatList(mine.missing.map(draftLabel)) })}</strong>
        )}
      </span>
    );
  };

  const FIELDS = [['name', t('castCrew.name')], ['email', t('castCrew.email')], ['group', t('distribution.group')]] as const;
  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box distribution-dialog" role="dialog" aria-modal="true" aria-labelledby="distribution-title"
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
        <div className="dialog-header" id="distribution-title">{t('distribution.title')}</div>
        <div className="dialog-body">
          <p className="distribution-hint">{t('distribution.intro')}</p>
          <AddPeople startOpen={people.length === 0} />

          {people.length === 0 ? <p className="distribution-hint">{t('distribution.empty')}</p> : (
            <>
              <div className="distribution-filters">
                <input type="search" value={query} placeholder={t('distribution.search')} aria-label={t('distribution.search')}
                  onChange={(e) => setQuery(e.target.value)} />
                {groups.length > 0 && (
                  <select value={group} aria-label={t('distribution.group')} onChange={(e) => setGroup(e.target.value)}>
                    <option value="">{t('distribution.allGroups')}</option>
                    {groups.map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                )}
                <select value={status} aria-label={t('distribution.latest')} onChange={(e) => setStatus(e.target.value as PersonStatus | '')}>
                  <option value="">{t('distribution.everyone')}</option>
                  <option value="behind">{t('distribution.behind')}</option>
                  <option value="nothing">{t('distribution.nothing')}</option>
                  <option value="current">{t('distribution.current')}</option>
                </select>
              </div>
              <div className="distribution-people">
                <table>
                  <thead>
                    <tr>
                      <th><input type="checkbox" checked={allShown} aria-label={t('distribution.selectAll')} title={t('distribution.selectAll')}
                        onChange={(e) => choose(shown.map((p) => p.id), e.target.checked)} /></th>
                      {FIELDS.map(([field, label]) => <th key={field}>{label}</th>)}
                      <th>{t('distribution.latest')}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((p) => {
                      const name = personName(p);
                      return (
                        <tr key={p.id}>
                          <td><input type="checkbox" checked={chosen.has(p.id)} aria-label={t('distribution.select', { name })}
                            onChange={(e) => choose([p.id], e.target.checked)} /></td>
                          {FIELDS.map(([field, label]) => (
                            <td key={field}><input type={field === 'email' ? 'email' : 'text'} value={p[field]} aria-label={label}
                              onChange={(e) => edit(p.id, { [field]: e.target.value })} /></td>
                          ))}
                          <td>{statusText(p)}</td>
                          <td><button type="button" className="distribution-remove" onClick={() => remove([p.id])}
                            aria-label={t('castCrew.remove', { name })} title={t('castCrew.remove', { name })}><FaTimes /></button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {shown.length === 0 && <p className="distribution-hint">{t('distribution.noMatch')}</p>}
              </div>
              <p className="distribution-selected">
                <span role="status">{t('distribution.selected', { number: formatNumber(selected.length) })}</span>
                {selected.length > 0 && (
                  <>
                    <button type="button" className="distribution-link" onClick={() => setChosen(new Set())}>{t('distribution.clear')}</button>
                    <button type="button" className="distribution-link" onClick={() => remove(selected.map((p) => p.id))}>{t('distribution.removeSelected')}</button>
                  </>
                )}
              </p>

              {selected.length > 0 && (
                <section className="distribution-send" aria-labelledby="distribution-send-title">
                  <h3 id="distribution-send-title">{t('distribution.sendTitle')}</h3>
                  <SendFields value={details} onChange={(patch) => setDetails((d) => ({ ...d, ...patch }))} />
                  {!canRecord(details) && <p className="distribution-hint" role="status">{t('distribution.needsDraft')}</p>}
                  <div className="distribution-buttons">
                    <button type="button" disabled={!canRecord(details)}
                      onClick={() => onMakeCopies({ people: selected.map((p) => ({ id: p.id, name: personName(p) })), details })}>
                      {t('distribution.makeCopies')}
                    </button>
                    <button type="button" disabled={!selected.some((p) => p.email.trim())} onClick={() => void copyEmails()}>{t('distribution.copyEmails')}</button>
                    <button type="button" className="dialog-primary" disabled={!canRecord(details)} onClick={record}>{t('distribution.record')}</button>
                  </div>
                </section>
              )}
            </>
          )}

          {list.sends.length > 0 && (
            <section aria-labelledby="distribution-sends-title">
              <h3 id="distribution-sends-title">{t('distribution.sends')}</h3>
              {sendsInOrder(list).reverse().map((s) => <SendEntry key={s.id} send={s} people={list.people} />)}
            </section>
          )}
          {removed.length > 0 && (
            <details>
              <summary>{t('distribution.removed', { number: formatNumber(removed.length) })}</summary>
              <ul className="distribution-names">
                {removed.map((p) => (
                  <li key={p.id}>{personName(p)}
                    <button type="button" className="distribution-link" aria-label={`${t('distribution.putBack')}: ${personName(p)}`}
                      onClick={() => edit(p.id, { removed: undefined })}>{t('distribution.putBack')}</button>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {saved && (
            <div className="distribution-private">
              <p className="distribution-hint">{t('distribution.private')}</p>
              <label>
                <input type="checkbox" checked={!!list.includeInExports} onChange={(e) => change((d) => ({ ...d, includeInExports: e.target.checked }))} />
                {t('distribution.include')}
              </label>
            </div>
          )}
        </div>
        <div className="dialog-footer">
          <button type="button" disabled={people.length === 0} onClick={() => void exportReport('csv')}>{t('reports.exportCsv')}</button>
          <button type="button" disabled={people.length === 0} onClick={() => void exportReport('pdf')}>{t('reports.exportPdf')}</button>
          <div style={{ flex: 1 }} />
          <button type="button" className="dialog-primary" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

/** One send: what it was, to correct, and who it went to. */
const SendEntry: React.FC<{ send: DistributionSend; people: DistributionPerson[] }> = ({ send, people }) => {
  const { t } = useTranslation(['tools']);
  const [open, setOpen] = useState(false);
  const names = new Map(people.map((p) => [p.id, personName(p)]));
  const edit = (patch: Partial<DistributionSend>) =>
    change((d) => ({ ...d, sends: d.sends.map((s) => (s.id === send.id ? { ...s, ...patch } : s)) }));
  const remove = async () => {
    if (await confirmAction(t('distribution.confirmRemoveSend'))) change((d) => ({ ...d, sends: d.sends.filter((s) => s.id !== send.id) }));
  };
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {sendLine(send)}
      </summary>
      {open && (
        <>
          <SendFields value={send} onChange={edit} />
          <ul className="distribution-names">
            {send.to.map((id) => (
              <li key={id}>{names.get(id)}
                <button type="button" className="distribution-remove" aria-label={t('castCrew.remove', { name: names.get(id) })}
                  title={t('castCrew.remove', { name: names.get(id) })} onClick={() => edit({ to: send.to.filter((x) => x !== id) })}><FaTimes /></button>
              </li>
            ))}
          </ul>
          <button type="button" className="distribution-link" onClick={() => void remove()}>{t('distribution.removeSend')}</button>
        </>
      )}
    </details>
  );
};

/** Typed or pasted people, those in Cast & Crew, or the ones another script in the project goes to. */
const AddPeople: React.FC<{ startOpen: boolean }> = ({ startOpen }) => {
  const { t } = useTranslation(['tools']);
  const contacts = useEditorStore((s) => s.productionContacts);
  const project = useProjectStore((s) => s.currentProject);
  const scriptId = useProjectStore((s) => s.currentScriptId);
  const projectId = project?.id;
  const [open, setOpen] = useState(startOpen);
  const [typed, setTyped] = useState('');
  const [message, setMessage] = useState('');
  const [scripts, setScripts] = useState<ScriptMeta[]>([]);

  useEffect(() => {
    if (!projectId || !open) return;
    let cancelled = false;
    projectApi.listScripts(projectId)
      .then((all) => { if (!cancelled) setScripts(episodeScripts(all).filter((s) => s.id !== scriptId)); })
      .catch((err) => console.warn('[distribution] could not list the project\'s scripts', err));
    return () => { cancelled = true; };
  }, [projectId, scriptId, open]);

  const add = (added: readonly NewPerson[]) => {
    const count = () => activePeople(useEditorStore.getState().distribution ?? emptyDistribution()).length;
    const before = count();
    change((d) => addPeople(d, added));
    setMessage(t('distribution.added', { number: formatNumber(count() - before) }));
  };
  const crew = contacts.filter((c) => c.name.trim() || c.email.trim());
  const copyFrom = async (id: string) => {
    const from = scripts.find((s) => s.id === id);
    if (!projectId || !from) return;
    try {
      const theirs = normalizeDistribution((await scriptApi.getScript(projectId, id)).content?._distribution);
      if (theirs) add(activePeople(theirs));
      else setMessage(t('distribution.noList', { title: from.title }));
    } catch (err) {
      console.error('[distribution] could not read', from.title, err);
      setMessage(t('distribution.readFailed', { title: from.title }));
    }
  };

  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{t('distribution.addPeople')}</summary>
      <label className="distribution-hint" htmlFor="distribution-add">{t('distribution.addHint')}</label>
      <textarea id="distribution-add" rows={3} value={typed} placeholder={t('distribution.addExample')} onChange={(e) => setTyped(e.target.value)} />
      <div className="distribution-buttons">
        <button type="button" disabled={!typed.trim()} onClick={() => { add(readPeople(typed)); setTyped(''); }}>{t('distribution.add')}</button>
        {crew.length > 0 && (
          <button type="button" onClick={() => add(crew.map((c) => ({ name: c.name, email: c.email, group: t(c.department === 'cast' ? 'castCrew.cast' : 'castCrew.crew') })))}>
            {t('distribution.fromCastCrew')}
          </button>
        )}
        {scripts.length > 0 && (
          <select value="" aria-label={t('distribution.fromScript')} onChange={(e) => void copyFrom(e.target.value)}>
            <option value="">{t('distribution.fromScript')}</option>
            {scripts.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        )}
      </div>
      <p className="distribution-hint" role="status">{message}</p>
    </details>
  );
};

export default DistributionDialog;
