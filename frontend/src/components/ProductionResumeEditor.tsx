import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  isPlaySection, newResumeEntry, RESUME_KINDS, RESUME_SECTIONS,
  type ResumeEntry, type ResumeKind, type ResumeSection,
} from '../utils/playSubmission';

/** The playwright's production resume, one row an entry, in the Submission Package of a stage script. */
const ProductionResumeEditor: React.FC<{
  entries: ResumeEntry[];
  /** The play being sent, to start the first entry from. */
  playTitle: string;
  onChange: (entries: ResumeEntry[]) => void;
}> = ({ entries, playTitle, onChange }) => {
  const { t } = useTranslation('dialogs');
  const update = (id: string, patch: Partial<ResumeEntry>) =>
    onChange(entries.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)));
  // Another production of the same play is the likeliest next row.
  const last = entries[entries.length - 1];
  const add = () => onChange([
    ...entries,
    last ? newResumeEntry(last.section, isPlaySection(last.section) ? last.title : '') : newResumeEntry('fullLength', playTitle),
  ]);

  return (
    <section className="submission-resume" aria-labelledby="submission-resume-title">
      <h3 id="submission-resume-title">{t('submission.play.resumeTitle')}</h3>
      <p className="submission-intro">{t('submission.play.resumeHint')}</p>
      {entries.length > 0 && (
        <div className="submission-resume-table">
          <div className="submission-resume-row submission-resume-header" aria-hidden="true">
            <span>{t('submission.play.column.section')}</span>
            <span>{t('submission.play.column.title')}</span>
            <span>{t('submission.play.column.kind')}</span>
            <span>{t('submission.play.column.where')}</span>
            <span>{t('submission.play.column.year')}</span>
            <span />
          </div>
          {entries.map((entry, i) => (
            <div key={entry.id} className="submission-resume-row" role="group"
              aria-label={entry.title.trim() || t('submission.play.entry', { number: i + 1 })}>
              <select className="props-input" aria-label={t('submission.play.column.section')} value={entry.section}
                onChange={(e) => update(entry.id, { section: e.target.value as ResumeSection })}>
                {RESUME_SECTIONS.map((section) => (
                  <option key={section} value={section}>{t(`submission.play.section.${section}`)}</option>
                ))}
              </select>
              <input className="props-input" aria-label={t('submission.play.column.title')} placeholder={t('submission.play.column.title')} value={entry.title}
                onChange={(e) => update(entry.id, { title: e.target.value })} />
              {isPlaySection(entry.section) ? (
                <select className="props-input" aria-label={t('submission.play.column.kind')} value={entry.kind}
                  onChange={(e) => update(entry.id, { kind: e.target.value as ResumeKind })}>
                  {RESUME_KINDS.map((kind) => <option key={kind} value={kind}>{t(`submission.play.kind.${kind}`)}</option>)}
                </select>
              ) : <span />}
              <input className="props-input" aria-label={t('submission.play.column.where')} placeholder={t('submission.play.column.where')} value={entry.where}
                onChange={(e) => update(entry.id, { where: e.target.value })} />
              <input className="props-input" aria-label={t('submission.play.column.year')} placeholder={t('submission.play.column.year')} value={entry.year}
                onChange={(e) => update(entry.id, { year: e.target.value })} />
              <button type="button" className="props-submissions-remove" aria-label={t('submission.play.remove')}
                title={t('submission.play.remove')} onClick={() => onChange(entries.filter((other) => other.id !== entry.id))}>
                &times;
              </button>
            </div>
          ))}
        </div>
      )}
      <button type="button" className="props-submissions-add" onClick={add}>{t('submission.play.add')}</button>
    </section>
  );
};

export default ProductionResumeEditor;
