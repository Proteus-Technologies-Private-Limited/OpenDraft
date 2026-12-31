/**
 * Tools → Analytics → Music Cue Sheet…: each piece of music in the finished
 * film or episode with who wrote and published it, how it is used and for how
 * long (utils/musicCueSheet). Music the script names is offered, never added
 * unasked. The sheet is saved from here as a PDF or a CSV.
 */
import React, { useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { JSONContent } from '@tiptap/react';
import { FaArrowDown, FaArrowUp, FaExclamationTriangle, FaTimes } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { activeTimingOptions } from '../utils/scriptTiming';
import { musicInScript } from '../utils/clearanceReport';
import { readingLanguage } from '../utils/documentLanguage';
import { whileSameScript } from '../utils/sameScript';
import { saveReport, saveTablesPdf } from '../utils/reportExport';
import {
  EMPTY_SHEET, MUSIC_ORIGINS, MUSIC_USES, PRODUCTION_FIELDS, PUBLISHING, WRITER_ROLES, cueWarnings, cuesFrom, formatClock, musicCueSheetReport, musicCueSheetTables,
  newCue, newHolder, newWriter, notOnSheet, originLabel, parseClock, totalMusic, musicUseLabel, withNameDone,
  type MusicCue, type MusicCueSheet, type MusicOrigin, type MusicUse, type MusicWriter, type Publishing, type RightsHolder, type WriterRole,
} from '../utils/musicCueSheet';
import '../styles/musicCueSheet.css';

interface Props {
  /** The script without its suggested changes. */
  doc: JSONContent;
  onClose: () => void;
}

/** Collecting societies offered while typing; any other can be typed. Names, so not translated. */
const SOCIETIES = ['AKM', 'APRA AMCOS', 'ASCAP', 'BMI', 'Buma/Stemra', 'GEMA', 'GMR', 'IMRO', 'IPRS', 'JASRAC', 'KODA', 'PRS', 'SABAM', 'SACEM', 'SESAC', 'SGAE', 'SIAE', 'SOCAN', 'STIM', 'SUISA', 'TEOSTO', 'TONO'];

const Field: React.FC<{ label: string; value: string; onChange: (value: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'>> =
  ({ label, value, onChange, className, ...props }) => (
    <label className={className}>
      <span>{label}</span>
      <input type="text" autoComplete="off" {...props} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );

const Choice: React.FC<{ label: string; value: string; none: string; options: ReadonlyArray<readonly [string, string]>; onChange: (value: string) => void }> =
  ({ label, value, none, options, onChange }) => (
    <label>
      <span>{label}</span>
      <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{none}</option>
        {options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </Select>
    </label>
  );

/** A time, read when the writer is done typing it; what is not a time is put back as it was, with a message. */
const TimeField: React.FC<{ label: string; seconds?: number; hours?: boolean; onChange: (seconds: number | undefined) => void }> = ({ label, seconds, hours = false, onChange }) => {
  const { t } = useTranslation('messages');
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text === null) return;
    const typed = parseClock(text);
    if (typed === null) showToast(`${label}: ${t('av.durationInvalid')}`, 'info');
    else onChange(typed);
    setText(null);
  };
  return (
    <Field className="music-cues-short" label={label} placeholder={hours ? '0:00:00' : '0:00'} value={text ?? (seconds === undefined ? '' : formatClock(seconds, hours))}
      onChange={setText} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />
  );
};

const MusicCueSheetDialog: React.FC<Props> = ({ doc, onClose }) => {
  const { t } = useTranslation(['tools', 'common', 'menu', 'projects', 'settings']);
  const id = useId();
  const sheet = useEditorStore((s) => s.musicCueSheet) ?? EMPTY_SHEET;
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const [cueId, setCueId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { cues, production } = sheet;
  const at = Math.max(0, cues.findIndex((c) => c.id === cueId));
  const cue: MusicCue | undefined = cues[at];

  const inScript = useMemo(() => {
    const { characterProfiles, tags, tagCategories, pageLayout } = useEditorStore.getState();
    return musicInScript({ doc, characterProfiles, tags, tagCategories, timing: activeTimingOptions(pageLayout), language: readingLanguage(doc) });
  }, [doc]);
  const offered = notOnSheet(inScript, sheet);

  /** Change the sheet as it is now, which a collaborator or the last keystroke may have moved on. */
  const change = (edit: (now: MusicCueSheet) => MusicCueSheet) => {
    const { musicCueSheet, setMusicCueSheet } = useEditorStore.getState();
    setMusicCueSheet(edit(musicCueSheet ?? EMPTY_SHEET));
  };
  const editCue = (edit: Partial<MusicCue> | ((c: MusicCue) => MusicCue)) => {
    const { id: editing } = cue!;
    change((now) => ({ ...now, cues: now.cues.map((c) => (c.id !== editing ? c : typeof edit === 'function' ? edit(c) : { ...c, ...edit })) }));
  };
  const setProduction = (edit: MusicCueSheet['production']) => change((now) => ({ ...now, production: { ...now.production, ...edit } }));

  const add = (added: MusicCue[], after = cues.length) => {
    change((now) => ({ ...now, cues: [...now.cues.slice(0, after), ...added, ...now.cues.slice(after)] }));
    setCueId(added[0].id);
  };
  /** The same piece heard again: all but when and for how long. */
  const repeatCue = () => {
    const again = newCue({ ...structuredClone(cue!), start: undefined, seconds: undefined, scene: '' });
    add([again], at + 1);
  };
  const move = (by: number) => change((now) => {
    const from = now.cues.findIndex((c) => c.id === cue!.id);
    const next = now.cues.filter((c) => c.id !== cue!.id);
    next.splice(Math.max(0, from + by), 0, now.cues[from]);
    return { ...now, cues: next };
  });
  const cueName = (c: MusicCue, index: number) => c.title.trim() || t('musicCues.cue', { number: index + 1 });
  const removeCue = () => {
    const removed = cue!;
    change((now) => ({ ...now, cues: now.cues.filter((c) => c.id !== removed.id) }));
    setCueId((cues[at + 1] ?? cues[at - 1])?.id ?? null);
    showToast(t('projects:season.removed', { name: cueName(removed, at) }), 'info', {
      label: t('menu:edit.undo'),
      run: whileSameScript(() => change((now) => (now.cues.some((c) => c.id === removed.id) ? now : { ...now, cues: [...now.cues.slice(0, at), removed, ...now.cues.slice(at)] }))),
    });
  };

  // A field still being typed in is kept when the sheet is saved or closed.
  const settle = () => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); };
  const close = () => { settle(); onClose(); };
  const save = async (kind: 'pdf' | 'csv') => {
    settle();
    const now = useEditorStore.getState().musicCueSheet ?? EMPTY_SHEET;
    const title = t('musicCues.sheet');
    setBusy(true);
    try {
      const saved = kind === 'pdf'
        ? await saveTablesPdf(musicCueSheetTables(now, documentTitle), title, documentTitle)
        : await saveReport(musicCueSheetReport(now), 'csv', documentTitle);
      if (saved) showToast(t('reports.exported', { title }), 'success');
    } catch (err) {
      console.error('[music cue sheet] export failed', err);
      showToast(t('reports.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const setHolder = <T extends RightsHolder>(list: T[], holder: T, edit: Partial<T>) =>
    list.map((h) => (h.id !== holder.id ? h : { ...h, ...edit }));
  const nameBefore = useRef('');
  const holderRow = (holder: RightsHolder, placeholder: string, edit: (values: Partial<RightsHolder>) => void, remove: () => void, role?: React.ReactNode) => (
    <div className="music-cues-holder" key={holder.id}>
      <Field className="music-cues-wide" label={t('common:name')} list={`${id}-names`} placeholder={placeholder} value={holder.name} onChange={(name) => edit({ name })}
        onFocus={() => { nameBefore.current = holder.name; }} onBlur={() => { if (holder.name !== nameBefore.current) change((now) => withNameDone(now, holder.id)); }} />
      {role}
      <Field className="music-cues-short" label={t('musicCues.society')} list={`${id}-societies`} value={holder.society} onChange={(society) => edit({ society })} />
      <Field className="music-cues-share" label={t('musicCues.share')} type="number" min={0} max={100} step="any" value={holder.share === undefined ? '' : String(holder.share)}
        onChange={(value) => edit({ share: value === '' ? undefined : Math.min(100, Math.max(0, Number(value))) })} />
      <Field className="music-cues-short" label={t('musicCues.ipi')} inputMode="numeric" value={holder.ipi} onChange={(ipi) => edit({ ipi })} />
      <button type="button" className="music-cues-icon" aria-label={t('musicCues.removeName', { name: holder.name.trim() || t('common:untitled') })}
        title={t('common:remove')} onClick={remove}><FaTimes /></button>
    </div>
  );
  const warnings = cue ? cueWarnings(cue, cues[at - 1]) : [];
  const none = '—';

  return (
    <ModalOverlay className="dialog-overlay" onClick={close}>
      <div className="dialog-box music-cues" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} onClick={(e) => e.stopPropagation()}>
        <div className="dialog-header" id={`${id}-title`}>{t('musicCues.sheet')}</div>
        <div className="dialog-body">
          <p className="music-cues-hint">{t('musicCues.about')}</p>
          <details className="music-cues-production">
            <summary>{t('musicCues.production')}</summary>
            <div className="music-cues-grid">
              {PRODUCTION_FIELDS.map((field) => (
                <Field key={field} label={t(`musicCues.fields.${field}`)} type={field === 'firstShown' ? 'date' : 'text'}
                  value={production[field] ?? ''} onChange={(value) => setProduction({ [field]: value })} />
              ))}
              <TimeField label={t('musicCues.runningTime')} hours seconds={production.seconds} onChange={(seconds) => setProduction({ seconds })} />
            </div>
          </details>

          {offered.length > 0 && (
            <section className="music-cues-offered" aria-label={t('musicCues.inScript')}>
              <div className="music-cues-heading">
                <h3>{t('musicCues.inScript')}</h3>
                {offered.length > 1 && <button type="button" className="dialog-btn" onClick={() => add(cuesFrom(offered))}>{t('musicCues.addAll')}</button>}
              </div>
              <ul>
                {offered.map((piece) => (
                  <li key={piece.name}>
                    <span>{piece.name}{piece.scenes.length > 0 && <small> · {t('musicCues.scenes', { scenes: piece.scenes.map((scene) => scene.number).join(', ') })}</small>}</span>
                    <button type="button" className="dialog-btn" aria-label={t('musicCues.addNamed', { name: piece.name })} onClick={() => add(cuesFrom([piece]))}>{t('common:add')}</button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="music-cues-columns">
            <section aria-label={t('musicCues.music')}>
              {cues.length > 0 ? (
                <ol className="music-cues-list">
                  {cues.map((c, i) => (
                    <li key={c.id}>
                      <button type="button" aria-current={c === cue || undefined} onClick={() => setCueId(c.id)}>
                        <b>{i + 1}</b>
                        <span>{cueName(c, i)}</span>
                        {cueWarnings(c, cues[i - 1]).length > 0 && <FaExclamationTriangle className="music-cues-warn" role="img" aria-label={t('common:warning')} />}
                        <span className="music-cues-length">{c.seconds ? formatClock(c.seconds) : none}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              ) : <p className="music-cues-hint">{t('musicCues.empty')}</p>}
              <div className="music-cues-heading">
                <button type="button" className="dialog-btn" onClick={() => add([newCue()])}>{t('musicCues.addCue')}</button>
                {cues.length > 0 && <span className="music-cues-hint">{t('musicCues.musicTime')}: {formatClock(totalMusic(cues), true)}</span>}
              </div>
            </section>

            {cue && (
              <section className="music-cues-edit" aria-label={cueName(cue, at)} key={cue.id}>
                <div className="music-cues-heading">
                  <h3>{t('musicCues.cue', { number: at + 1 })}</h3>
                  <button type="button" className="music-cues-icon" disabled={at === 0} aria-label={t('settings:macros.moveUp')} title={t('settings:macros.moveUp')} onClick={() => move(-1)}><FaArrowUp /></button>
                  <button type="button" className="music-cues-icon" disabled={at === cues.length - 1} aria-label={t('settings:macros.moveDown')} title={t('settings:macros.moveDown')} onClick={() => move(1)}><FaArrowDown /></button>
                  <button type="button" className="dialog-btn" title={t('musicCues.useAgainTip')} onClick={repeatCue}>{t('musicCues.useAgain')}</button>
                  <button type="button" className="dialog-btn" onClick={removeCue}>{t('common:remove')}</button>
                </div>
                <div className="music-cues-warnings" aria-live="polite">{warnings.map((w) => <p key={w}>{w}</p>)}</div>
                <div className="music-cues-row">
                  <Field className="music-cues-wide" label={t('musicCues.title')} value={cue.title} onChange={(title) => editCue({ title })} />
                  <TimeField label={t('musicCues.length')} seconds={cue.seconds} onChange={(seconds) => editCue({ seconds })} />
                  <TimeField label={t('musicCues.start')} hours seconds={cue.start} onChange={(start) => editCue({ start })} />
                  <Field className="music-cues-share" label={t('shootLog.scene')} value={cue.scene} onChange={(scene) => editCue({ scene })} />
                </div>
                <div className="music-cues-choices">
                  <Choice label={t('musicCues.use')} none={none} value={cue.use} options={MUSIC_USES.map((u) => [u, musicUseLabel(u)] as const)} onChange={(use) => editCue({ use: use as MusicUse | '' })} />
                  <Choice label={t('musicCues.vocals')} none={none} value={cue.vocals}
                    options={(['vocal', 'instrumental'] as const).map((v) => [v, t(`musicCues.${v}`)] as const)} onChange={(vocals) => editCue({ vocals: vocals as MusicCue['vocals'] })} />
                  <Choice label={t('musicCues.origin')} none={none} value={cue.origin} options={MUSIC_ORIGINS.map((o) => [o, originLabel(o)] as const)} onChange={(origin) => editCue({ origin: origin as MusicOrigin | '' })} />
                </div>

                <fieldset>
                  <legend>{t('musicCues.writers')}</legend>
                  {cue.writers.map((w) => holderRow(w, t('musicCues.writerPlaceholder'),
                    (values) => editCue((c) => ({ ...c, writers: setHolder<MusicWriter>(c.writers, w, values) })),
                    () => editCue((c) => ({ ...c, writers: c.writers.filter((x) => x.id !== w.id) })),
                    <Choice label={t('musicCues.role')} none={none} value={w.role} options={WRITER_ROLES.map((r) => [r, `${t(`musicCues.roles.${r}`)} (${r})`] as const)}
                      onChange={(role) => editCue((c) => ({ ...c, writers: setHolder<MusicWriter>(c.writers, w, { role: role as WriterRole | '' }) }))} />))}
                  <button type="button" className="dialog-btn" onClick={() => editCue((c) => ({ ...c, writers: [...c.writers, newWriter()] }))}>{t('musicCues.addWriter')}</button>
                </fieldset>
                <fieldset>
                  <legend>{t('musicCues.publishers')}</legend>
                  {cue.publishers.map((p) => holderRow(p, '',
                    (values) => editCue((c) => ({ ...c, publishers: setHolder(c.publishers, p, values) })),
                    () => editCue((c) => ({ ...c, publishers: c.publishers.filter((x) => x.id !== p.id) }))))}
                  <div className="music-cues-heading">
                    <button type="button" className="dialog-btn" onClick={() => editCue((c) => ({ ...c, publishers: [...c.publishers, newHolder()] }))}>{t('musicCues.addPublisher')}</button>
                    {PUBLISHING.map((kind) => (
                      <label key={kind} className="music-cues-check">
                        <input type="checkbox" checked={cue.publishing === kind} onChange={(e) => editCue({ publishing: e.target.checked ? kind : '' as Publishing | '' })} />
                        {t(`musicCues.publishingKinds.${kind}`)}
                      </label>
                    ))}
                  </div>
                </fieldset>

                <div className="music-cues-grid">
                  <Field label={t('musicCues.performer')} value={cue.performer} onChange={(performer) => editCue({ performer })} />
                  <Field label={t('musicCues.label')} value={cue.label} onChange={(label) => editCue({ label })} />
                  <Field label="ISRC" /* i18n-ignore: name of a code */ title={t('musicCues.isrcTip')} value={cue.isrc} onChange={(isrc) => editCue({ isrc })} />
                  <Field label="ISWC" /* i18n-ignore: name of a code */ title={t('musicCues.iswcTip')} value={cue.iswc} onChange={(iswc) => editCue({ iswc })} />
                </div>
              </section>
            )}
          </div>
          <datalist id={`${id}-names`}>
            {[...new Set(cues.flatMap((c) => [...c.writers, ...c.publishers]).map((h) => h.name.trim()).filter(Boolean))].map((name) => <option key={name} value={name} />)}
          </datalist>
          <datalist id={`${id}-societies`}>{SOCIETIES.map((name) => <option key={name} value={name} />)}</datalist>
        </div>
        <div className="dialog-footer">
          <button type="button" className="dialog-btn" disabled={busy || !cues.length} onClick={() => void save('pdf')}>{t('reports.exportPdf')}</button>
          <button type="button" className="dialog-btn" disabled={busy || !cues.length} onClick={() => void save('csv')}>{t('reports.exportCsv')}</button>
          <div style={{ flex: 1 }} />
          <button type="button" className="dialog-btn dialog-btn-primary" onClick={close}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default MusicCueSheetDialog;
