/**
 * Tools → Analytics → Check Before Upload, for a stage script: the limits of
 * the call for plays, typed in by the writer, and where the play is outside
 * them (utils/playCheck).
 */
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { useSubmissionDetails } from '../hooks/useSubmissionDetails';
import { formatNumber } from '../i18n/format';
import { pageRanges } from '../utils/printCheck';
import {
  EMPTY_CALL, NAME_RULES, PLAY_MEASURES, asksForAnything, checkPlay, loadPlayCall, playFacts, playWriter, readLimit, savePlayCall,
  type NameRule, type PlayCall, type PlayFinding, type PlayMeasure, type PlayRange,
} from '../utils/playCheck';
import { wordCount } from '../utils/submissionPackage';
import type { UploadScript } from '../utils/uploadCheck';

const LEVELS = ['fix', 'advice', 'ok'] as const;

interface Props {
  script: UploadScript;
  onExport: () => void;
  onClose: () => void;
}

const LimitBox: React.FC<{ value: number | null; label: string; onChange: (value: number | null) => void }> = ({ value, label, onChange }) => (
  <input className="props-input" type="number" min={1} step={1} inputMode="numeric" aria-label={label}
    value={value ?? ''} onChange={(e) => onChange(readLimit(e.target.value))} />
);

const PlayCheckDialog: React.FC<Props> = ({ script, onExport, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const json = useMemo(() => script.doc.toJSON(), [script]);
  const facts = useMemo(() => playFacts(script, json), [script, json]);
  const { details } = useSubmissionDetails(json);
  const [call, setCall] = useState<PlayCall>(loadPlayCall);
  // The writer's own figures, where they know better than the script does.
  const [minutes, setMinutes] = useState<number | null>(facts.minutes);
  const [actors, setActors] = useState<number | null>(facts.actors);

  const change = (next: PlayCall) => {
    setCall(next);
    savePlayCall(next);
  };
  const changeLimit = (measure: PlayMeasure, end: keyof PlayRange, value: number | null) =>
    change({ ...call, [measure]: { ...call[measure], [end]: value } });

  const measured = {
    minutes: minutes ?? facts.minutes, actors: actors ?? facts.actors, pages: facts.pages,
    synopsis: wordCount(details?.synopsis ?? ''),
    timed: minutes !== null && minutes !== facts.minutes,
  };
  // The project's details arrive a moment later, and without them a synopsis would seem to be missing.
  const findings = details ? checkPlay(script, json, call, measured, facts.characterPage, playWriter(json, details)) : [];

  const rangeText = ({ min, max }: PlayRange) => {
    if (min !== null && max !== null) return min === max ? formatNumber(min) : t('playCheck.range.between', { min: formatNumber(min), max: formatNumber(max) });
    return min !== null ? t('playCheck.range.atLeast', { min: formatNumber(min) }) : t('playCheck.range.atMost', { max: formatNumber(max ?? 0) });
  };
  const message = ({ id, value, range }: PlayFinding) =>
    t(`playCheck.findings.${id}`, value === undefined || !range ? {} : { value: formatNumber(value), range: rangeText(range) });
  const thisPlay = (measure: PlayMeasure) => {
    const label = `${t(`playCheck.measures.${measure}`)}: ${t('playCheck.thisPlay')}`;
    if (measure === 'minutes') return <LimitBox value={minutes} label={label} onChange={setMinutes} />;
    if (measure === 'actors') return <LimitBox value={actors} label={label} onChange={setActors} />;
    return formatNumber(measured[measure]);
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box pdf-export-dialog print-check-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="play-check-title"
      >
        <div className="dialog-header" id="play-check-title">{t('playCheck.title')}</div>
        <div className="dialog-body pdf-export-body">
          <p className="pdf-export-hint">{t('playCheck.intro')}</p>
          <table className="play-check-limits">
            <thead>
              <tr>
                <td />
                <th scope="col">{t('playCheck.atLeast')}</th>
                <th scope="col">{t('playCheck.atMost')}</th>
                <th scope="col">{t('playCheck.thisPlay')}</th>
              </tr>
            </thead>
            <tbody>
              {PLAY_MEASURES.map((measure) => {
                const name = t(`playCheck.measures.${measure}`);
                return (
                  <tr key={measure}>
                    <th scope="row">{name}</th>
                    <td><LimitBox value={call[measure].min} label={`${name}: ${t('playCheck.atLeast')}`} onChange={(v) => changeLimit(measure, 'min', v)} /></td>
                    <td><LimitBox value={call[measure].max} label={`${name}: ${t('playCheck.atMost')}`} onChange={(v) => changeLimit(measure, 'max', v)} /></td>
                    <td>{thisPlay(measure)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="pdf-export-hint">{t('playCheck.figures')}</p>
          <label className="pdf-export-check">
            <input type="checkbox" checked={call.characterPage} onChange={(e) => change({ ...call, characterPage: e.target.checked })} />
            <span>{t('playCheck.characterPage')}</span>
          </label>
          <label className="pdf-export-field">
            <span>{t('playCheck.name')}</span>
            <Select aria-label={t('playCheck.name')} value={call.name} onChange={(e) => change({ ...call, name: e.target.value as NameRule })}>
              {NAME_RULES.map((rule) => <option key={rule} value={rule}>{t(`playCheck.names.${rule}`)}</option>)}
            </Select>
          </label>
          <p className="print-check-verdict" role="status">
            {!asksForAnything(call) ? t('playCheck.empty')
              : details && t(findings.some((f) => f.level === 'fix') ? 'playCheck.needsFixing' : 'playCheck.ready')}
          </p>
          {LEVELS.map((level) => {
            const group = findings.filter((f) => f.level === level);
            return group.length > 0 && (
              <section key={level} className={`print-check-group ${level}`}>
                <h3>{t(`printCheck.levels.${level}`)}</h3>
                <ul>
                  {group.map((f) => (
                    <li key={f.id}>
                      {message(f)}
                      {f.pages.length > 0 && <span className="print-check-pages">{t('uploadCheck.pages', { pages: pageRanges(f.pages) })}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          <p className="pdf-export-hint">{t('playCheck.limits')}</p>
        </div>
        <div className="dialog-actions">
          <button onClick={() => change(EMPTY_CALL)} disabled={!asksForAnything(call)}>{t('playCheck.clear')}</button>
          <button onClick={onClose}>{t('common:close')}</button>
          <button className="dialog-primary" onClick={onExport}>{t('uploadCheck.export')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default PlayCheckDialog;
