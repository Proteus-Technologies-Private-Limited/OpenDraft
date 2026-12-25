/**
 * Cast & Crew, opened from the Shooting Schedule and from a call sheet: who
 * plays each character and the crew, with phone, email and the dates they can
 * work, saved with the script (utils/productionContacts). Call sheets list the actors beside their
 * characters and the crew in a table of its own.
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaCalendarAlt } from 'react-icons/fa';
import '../styles/shootingSchedule.css';
import { ModalOverlay } from './ModalOverlay';
import { useEditorStore } from '../stores/editorStore';
import {
  newContact, newPeriod, uncastCharacters, type AvailabilityPeriod, type ContactDepartment, type ProductionContact,
} from '../utils/productionContacts';
import { scheduleUnits, unitKey } from '../utils/shootingSchedule';
import { unitName } from '../utils/scriptReports';

interface Props {
  /** The script's characters, in cast-number order, for "Add the Characters". */
  characters: string[];
  onClose: () => void;
}

const FIELDS = ['role', 'name', 'phone', 'email'] as const;

const CastCrewDialog: React.FC<Props> = ({ characters, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const contacts = useEditorStore((s) => s.productionContacts);
  const setContacts = useEditorStore((s) => s.setProductionContacts);
  const units = scheduleUnits(useEditorStore((s) => s.shootingSchedule));
  const [datesFor, setDatesFor] = useState<string | null>(null);
  const uncast = uncastCharacters(contacts, characters);

  // Read at the moment of the change, so two edits in one tick do not undo each other.
  const current = () => useEditorStore.getState().productionContacts;
  const edit = (id: string, patch: Partial<ProductionContact>) =>
    setContacts(current().map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const remove = (id: string) => setContacts(current().filter((c) => c.id !== id));
  const add = (department: ContactDepartment) => setContacts([...current(), newContact(department)]);
  const addCharacters = () => setContacts([...current(), ...uncastCharacters(current(), characters).map((c) => newContact('cast', c))]);

  // A new period is kept here until it has a date, so opening the calendar or pressing Add saves nothing.
  const [draft, setDraft] = useState<AvailabilityPeriod | null>(null);
  /** The schedule's units, and the one the person has when no day has it any more. */
  const unitOptions = ({ unit }: ProductionContact) =>
    (unit === undefined || units.some((u) => unitKey(u) === unitKey(unit)) ? units : [...units, unit]);
  const periodsOf = (id: string) => current().find((c) => c.id === id)?.availability ?? [];
  const addPeriod = () => setDraft((d) => d ?? newPeriod());
  const editPeriod = (id: string, periodId: string, patch: Partial<AvailabilityPeriod>) => {
    if (draft?.id === periodId) {
      const next = { ...draft, ...patch };
      if (next.from || next.to) {
        edit(id, { availability: [...periodsOf(id), next] });
        setDraft(null);
      } else setDraft(next);
      return;
    }
    edit(id, { availability: periodsOf(id).map((p) => (p.id === periodId ? { ...p, ...patch } : p)) });
  };
  const removePeriod = (id: string, periodId: string) => {
    if (draft?.id === periodId) setDraft(null);
    else edit(id, { availability: periodsOf(id).filter((p) => p.id !== periodId) });
  };
  const toggleDates = (c: ProductionContact) => {
    const opening = datesFor !== c.id;
    setDraft(opening && !c.availability?.length ? newPeriod() : null);
    setDatesFor(opening ? c.id : null);
  };

  const dates = (c: ProductionContact) => (
    <div className="cast-crew-dates">
      <p className="schedule-summary">{t('castCrew.availability.hint')}</p>
      {[...(c.availability ?? []), ...(draft ? [draft] : [])].map((p) => (
        <div key={p.id} className="cast-crew-period" role="group" aria-label={t('castCrew.availability.kind')}>
          <select value={p.kind} aria-label={t('castCrew.availability.kind')}
            onChange={(e) => editPeriod(c.id, p.id, { kind: e.target.value as AvailabilityPeriod['kind'] })}>
            <option value="unavailable">{t('castCrew.availability.unavailable')}</option>
            <option value="available">{t('castCrew.availability.available')}</option>
          </select>
          <label><span>{t('castCrew.availability.from')}</span>
            <input type="date" value={p.from} onChange={(e) => editPeriod(c.id, p.id, { from: e.target.value })} /></label>
          <label><span>{t('castCrew.availability.to')}</span>
            <input type="date" value={p.to} min={p.from || undefined} onChange={(e) => editPeriod(c.id, p.id, { to: e.target.value })} /></label>
          {p.kind === 'unavailable' && (
            <input className="cast-crew-period-note" value={p.note} placeholder={t('castCrew.availability.note')}
              aria-label={t('castCrew.availability.note')} onChange={(e) => editPeriod(c.id, p.id, { note: e.target.value })} />
          )}
          <button type="button" className="cast-crew-remove" onClick={() => removePeriod(c.id, p.id)}
            aria-label={t('castCrew.availability.remove')} title={t('castCrew.availability.remove')}>×</button>
        </div>
      ))}
      <div className="cast-crew-add">
        <button type="button" onClick={addPeriod}>{t('castCrew.availability.add')}</button>
      </div>
    </div>
  );

  const section = (department: ContactDepartment) => {
    const rows = contacts.filter((c) => c.department === department);
    // Which unit someone works on, once the schedule has more than one, or they have one already.
    const byUnit = department === 'crew' && (units.length > 1 || rows.some((c) => c.unit !== undefined));
    const label = (field: (typeof FIELDS)[number]) =>
      t(`castCrew.${field === 'role' ? `role.${department}` : field}` as 'castCrew.name');
    return (
      <section className="cast-crew-section" aria-labelledby={`cast-crew-${department}`}>
        <h3 id={`cast-crew-${department}`}>{t(`castCrew.${department}` as 'castCrew.cast')}</h3>
        {rows.length === 0 ? <p className="schedule-empty">{t(`castCrew.empty.${department}` as 'castCrew.empty.cast')}</p> : (
          <table>
            <thead><tr>{FIELDS.map((f) => <th key={f}>{label(f)}</th>)}{byUnit && <th>{t('schedule.unit')}</th>}<th /><th /></tr></thead>
            <tbody>
              {rows.map((c, i) => {
                const removeLabel = c.name.trim() || c.role.trim()
                  ? t('castCrew.remove', { name: c.name.trim() || c.role.trim() })
                  : t('castCrew.removeRow', { number: i + 1 });
                const datesLabel = t('castCrew.availability.open', { name: c.name.trim() || c.role.trim() || String(i + 1) });
                const datesOpen = datesFor === c.id;
                return (
                <React.Fragment key={c.id}>
                <tr>
                  {FIELDS.map((f) => (
                    <td key={f}>
                      <input
                        type={f === 'email' ? 'email' : f === 'phone' ? 'tel' : 'text'}
                        value={c[f]}
                        aria-label={label(f)}
                        onChange={(e) => edit(c.id, { [f]: e.target.value })}
                      />
                    </td>
                  ))}
                  {byUnit && (
                    <td>
                      <select value={c.unit === undefined ? '*' : unitKey(c.unit)} aria-label={t('schedule.unit')}
                        onChange={(e) => edit(c.id, { unit: e.target.value === '*' ? undefined : unitOptions(c).find((u) => unitKey(u) === e.target.value) })}>
                        <option value="*">{t('schedule.allUnits')}</option>
                        {unitOptions(c).map((u) => <option key={unitKey(u)} value={unitKey(u)}>{unitName(u)}</option>)}
                      </select>
                    </td>
                  )}
                  <td>
                    <button type="button" className={`cast-crew-remove cast-crew-calendar${c.availability?.some((p) => p.from || p.to) ? ' has-dates' : ''}`}
                      aria-expanded={datesOpen} onClick={() => toggleDates(c)}
                      aria-label={datesLabel} title={datesLabel}><FaCalendarAlt aria-hidden="true" /></button>
                  </td>
                  <td>
                    <button type="button" className="cast-crew-remove" onClick={() => remove(c.id)}
                      aria-label={removeLabel} title={removeLabel}>×</button>
                  </td>
                </tr>
                {datesOpen && <tr><td colSpan={FIELDS.length + (byUnit ? 3 : 2)}>{dates(c)}</td></tr>}
                </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="cast-crew-add">
          <button type="button" onClick={() => add(department)}>{t(`castCrew.add.${department}` as 'castCrew.add.cast')}</button>
          {department === 'cast' && uncast.length > 0 && (
            <button type="button" onClick={addCharacters}>{t('castCrew.addCharacters', { count: uncast.length })}</button>
          )}
        </div>
      </section>
    );
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box cast-crew" role="dialog" aria-modal="true" aria-labelledby="cast-crew-title"
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
        <div className="dialog-header" id="cast-crew-title">{t('castCrew.title')}</div>
        <div className="dialog-body">
          <p className="schedule-summary">{t('castCrew.intro')}</p>
          {section('cast')}
          {section('crew')}
        </div>
        <div className="dialog-footer">
          <div style={{ flex: 1 }} />
          <button type="button" className="dialog-btn dialog-btn-primary" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default CastCrewDialog;
