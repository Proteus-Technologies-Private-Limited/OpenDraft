/**
 * File → Export → Script Coverage…
 *
 * A reader's report on the open script, filled in from what the script and
 * its project already say and saved as a PDF or a Word document. What the
 * reader writes is kept in the script, so it can be finished later; see
 * utils/scriptCoverage.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { showToast } from './Toast';
import { useSubmissionDetails } from '../hooks/useSubmissionDetails';
import { pluginRegistry } from '../plugins/registry';
import { currentNoteAuthor, useEditorStore } from '../stores/editorStore';
import { tagPdfsOn } from '../stores/accessibilityStore';
import { formatDate } from '../i18n/format';
import { confirmAction } from '../utils/confirmAction';
import { pitchCharacters } from '../utils/pitchDocument';
import { activeTemplate } from '../utils/printStyle';
import { scriptLanguage } from '../utils/pdfDocumentInfo';
import { computeSceneTiming, formatRuntime } from '../utils/scriptTiming';
import { templateName } from '../utils/templateLabels';
import {
  COVERAGE_BUDGETS, COVERAGE_DETAILS, COVERAGE_KEY, COVERAGE_RATINGS, COVERAGE_SCORES, COVERAGE_VERDICTS, MAX_AREAS, MAX_AREA_NAME,
  areaLabel, coverageDate, coverageReport, coverageToKeep, newArea, openCoverage, readCoverage, sameAreas, setStartingAreas,
  standardAreas, startingAreas, withAreas,
  type Coverage, type CoverageDetail, type CoverageField, type CoverageLabels, type CoverageText, type CoverageVerdict,
  type RatedArea,
} from '../utils/scriptCoverage';

interface Props {
  /** The script as it exports, suggestions left out. */
  doc: JSONContent;
  pages: number;
  /** False where the script can't be changed: the report can be saved to a file, but not kept in the script. */
  canKeep: boolean;
  onClose: () => void;
}

/** The characters a reader would name: more than this is a cast list. */
const MAIN_CHARACTERS = 8;
const TEXT_ROWS: Record<CoverageText, number> = { logline: 2, synopsis: 7, comments: 9 };

/** The draft as the title page gives it, with its date. */
function titlePageDraft(doc: JSONContent): string {
  const attrs = doc.content?.find((node) => node.type === 'titlePage' && node.attrs?.field === 'title')?.attrs ?? {};
  return [attrs.tpDraft, attrs.tpDraftDate].filter((v) => typeof v === 'string' && v.trim()).join(', ');
}

const ScriptCoverageDialog: React.FC<Props> = ({ doc, pages, canKeep, onClose }) => {
  const { details } = useSubmissionDetails(doc);
  const filled = useMemo(() => {
    if (!details) return null;
    const template = activeTemplate();
    return {
      title: details.title, author: details.author, genre: details.genre, logline: details.logline, synopsis: details.synopsis,
      comparables: details.comparables,
      format: template ? templateName(template) : '',
      draft: titlePageDraft(doc),
      reader: currentNoteAuthor(),
      date: coverageDate(),
    };
  }, [details, doc]);
  // The form opens once, on the details as they are then.
  return filled && <CoverageForm doc={doc} pages={pages} canKeep={canKeep} onClose={onClose} filled={filled} />;
};

const CoverageForm: React.FC<Props & { filled: Partial<Record<CoverageField, string>> }> = ({ doc, pages, canKeep, onClose, filled }) => {
  const { t, i18n } = useTranslation(['dialogs', 'common']);
  const profiles = useEditorStore((s) => s.characterProfiles);
  const [starting, setStarting] = useState(startingAreas);
  const [coverage, setCoverage] = useState<Coverage>(() => openCoverage(filled, readCoverage(pluginRegistry.getDocumentData(COVERAGE_KEY)), starting));
  const [editingAreas, setEditingAreas] = useState(false);
  const gridRef = useRef<HTMLTableElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  // The area just added, to put the cursor in once its row is there.
  const added = useRef<string | null>(null);
  useEffect(() => {
    if (!added.current) return;
    gridRef.current?.querySelector<HTMLInputElement>(`#coverage-area-${added.current}`)?.focus();
    added.current = null;
  }, [coverage.areas]);
  const [busy, setBusy] = useState(false);
  const characters = useMemo(() => pitchCharacters(doc, profiles, () => null).slice(0, MAIN_CHARACTERS), [doc, profiles]);
  const set = (patch: Partial<Coverage>) => setCoverage((prev) => ({ ...prev, ...patch }));

  // Kept as each field is left as well as on closing, so a long report
  // survives the app being closed under it. Written only when it changed.
  const kept = useRef(JSON.stringify(coverageToKeep(coverage, filled, starting)));
  const keep = (value: Coverage) => {
    if (!canKeep) return;
    const next = coverageToKeep(value, filled, starting);
    const json = JSON.stringify(next);
    if (json === kept.current) return;
    try {
      pluginRegistry.setDocumentData(COVERAGE_KEY, next);
      kept.current = json;
    } catch (err) {
      console.error('[coverage] could not keep the report in the script', err);
      showToast(t('coverage.keepFailed'), 'error');
    }
  };
  const close = () => {
    if (busy) return;
    keep(coverage);
    onClose();
  };
  const clear = async () => {
    if (!(await confirmAction(t('coverage.clearConfirm')))) return;
    const empty = openCoverage(filled, null, starting);
    setCoverage(empty);
    keep(empty);
  };

  const setAreas = (areas: RatedArea[]) => setCoverage((prev) => withAreas(prev, areas));
  const addArea = () => {
    const area = newArea(coverage.areas);
    added.current = area.id;
    setAreas([...coverage.areas, area]);
  };
  const removeArea = (id: string) => {
    setAreas(coverage.areas.filter((area) => area.id !== id));
    addRef.current?.focus();
  };
  const renameArea = (id: string, name: string) =>
    setAreas(coverage.areas.map((area) => (area.id === id ? { id, name } : area)));
  const startWithAreas = () => {
    try {
      setStartingAreas(coverage.areas);
      setStarting(startingAreas());
      showToast(t('coverage.areasRemembered'), 'success');
    } catch (err) {
      console.error('[coverage] could not remember the areas', err);
      showToast(t('coverage.areasNotRemembered'), 'error');
    }
  };

  const verdictLabel = (verdict: CoverageVerdict) => t(`coverage.verdict.${verdict}`);
  const labels: CoverageLabels = {
    title: t('coverage.title'),
    detail: {
      title: t('submission.field.title'), author: t('submission.field.author'), genre: t('submission.field.genre'),
      format: t('coverage.format'), draft: t('coverage.draft'), setting: t('coverage.setting'), period: t('coverage.period'),
      comparables: t('submission.field.comparables'),
      reader: t('coverage.reader'), date: t('coverage.date'),
    },
    text: { logline: t('submission.field.logline'), synopsis: t('submission.field.synopsis'), comments: t('coverage.comments') },
    length: t('pitch.length'),
    ratings: t('coverage.ratings'),
    area: {
      premise: t('coverage.area.premise'), structure: t('coverage.area.structure'), character: t('coverage.area.character'),
      dialogue: t('coverage.area.dialogue'), pacing: t('coverage.area.pacing'), marketability: t('coverage.area.marketability'),
    },
    rating: {
      excellent: t('coverage.rating.excellent'), good: t('coverage.rating.good'), fair: t('coverage.rating.fair'), poor: t('coverage.rating.poor'),
    },
    scriptVerdict: t('coverage.scriptVerdict'),
    writerVerdict: t('coverage.writerVerdict'),
    verdict: {
      pass: verdictLabel('pass'), weakConsider: verdictLabel('weakConsider'), consider: verdictLabel('consider'),
      strongConsider: verdictLabel('strongConsider'), recommend: verdictLabel('recommend'),
    },
    score: t('coverage.score'),
    scoreValue: (score) => t('coverage.scoreValue', { score }),
    budget: t('coverage.budget'),
    budgetLevel: { low: t('coverage.budgetLevel.low'), medium: t('coverage.budgetLevel.medium'), high: t('coverage.budgetLevel.high') },
    characters: t('pitch.characters'),
    page: (number, total) => t('pitch.page', { number, total }),
    formatDate: (date) => formatDate(date, { dateStyle: 'long' }),
  };

  const save = async (kind: 'pdf' | 'docx') => {
    setBusy(true);
    try {
      keep(coverage);
      const length = pages > 0
        ? t('pitch.lengthValue', { pages: t('submission.pages', { count: pages }), runtime: formatRuntime(computeSceneTiming(doc).totalSeconds) })
        : '';
      const report = coverageReport(coverage, length, characters, labels);
      const { pageLayout } = useEditorStore.getState();
      const options = {
        page: { width: pageLayout.pageWidth, height: pageLayout.pageHeight },
        language: scriptLanguage([coverage.logline, coverage.synopsis, coverage.comments].join('\n')) ?? i18n.language,
        rtl: i18n.dir() === 'rtl',
      };
      const [{ coveragePdf, coverageDocx }, { sanitizeExportFilename }, { saveFile }] = await Promise.all([
        import('../utils/scriptCoverageExport'), import('../utils/exportFilename'), import('../utils/fileOps'),
      ]);
      const data = kind === 'pdf'
        ? await coveragePdf(report, { ...options, tagged: tagPdfsOn(), pageLabel: labels.page })
        : new Uint8Array(await (await coverageDocx(report, options)).arrayBuffer());
      const name = `${sanitizeExportFilename(coverage.title)} - ${labels.title}.${kind}`;
      // i18n-ignore: format / brand name
      const filter = kind === 'pdf' ? { name: 'PDF', extensions: ['pdf'] } : { name: 'Microsoft Word', extensions: ['docx'] };
      if (await saveFile(data, name, [filter])) showToast(t('pitch.saved', { name }), 'success');
    } catch (err) {
      console.error('[coverage] could not make the report', err);
      showToast(t('coverage.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const detail = (field: CoverageDetail) => (
    <div key={field} className="props-field">
      <label className="props-label" htmlFor={`coverage-${field}`}>{labels.detail[field]}</label>
      <input id={`coverage-${field}`} className="props-input" type={field === 'date' ? 'date' : 'text'} value={coverage[field]}
        onChange={(e) => set({ [field]: e.target.value })} />
    </div>
  );
  const text = (field: CoverageText) => (
    <div className="props-field">
      <label className="props-label" htmlFor={`coverage-${field}`}>{labels.text[field]}</label>
      <textarea id={`coverage-${field}`} className="props-textarea" dir="auto" rows={TEXT_ROWS[field]} value={coverage[field]}
        placeholder={field === 'comments' ? t('coverage.commentsHint') : undefined} onChange={(e) => set({ [field]: e.target.value })} />
    </div>
  );
  const nameOf = (area: RatedArea) => areaLabel(area, labels) || t('coverage.newArea');
  const verdict = (field: 'scriptVerdict' | 'writerVerdict') => (
    <div className="props-field">
      <span className="props-label" aria-hidden="true">{labels[field]}</span>
      <Select aria-label={labels[field]} value={coverage[field] ?? ''}
        onChange={(e) => set({ [field]: COVERAGE_VERDICTS.find((v) => v === e.target.value) ?? null })}>
        <option value="">{t('coverage.verdict.none')}</option>
        {COVERAGE_VERDICTS.map((v) => <option key={v} value={v}>{labels.verdict[v]}</option>)}
      </Select>
    </div>
  );

  return (
    <ModalOverlay className="dialog-overlay" onClick={close}>
      <div className="dialog-box submission-dialog" onClick={(e) => e.stopPropagation()} onBlur={() => keep(coverage)}
        role="dialog" aria-modal="true" aria-labelledby="coverage-title-bar">
        <div className="dialog-header" id="coverage-title-bar">{t('coverage.title')}</div>
        <div className="dialog-body submission-body">
          <p className="submission-intro">{t('coverage.intro')} {canKeep ? t('coverage.keptNote') : t('coverage.notKeptNote')}</p>
          <div className="submission-columns">
            <section aria-labelledby="coverage-about">
              <h3 id="coverage-about">{t('submission.about')}</h3>
              <div className="props-grid">
                {COVERAGE_DETAILS.map(detail)}
                <div className="props-field">
                  <span className="props-label" aria-hidden="true">{labels.budget}</span>
                  <Select aria-label={labels.budget} value={coverage.budget ?? ''}
                    onChange={(e) => set({ budget: COVERAGE_BUDGETS.find((b) => b === e.target.value) ?? null })}>
                    <option value="">{t('coverage.budgetLevel.none')}</option>
                    {COVERAGE_BUDGETS.map((b) => <option key={b} value={b}>{labels.budgetLevel[b]}</option>)}
                  </Select>
                </div>
              </div>
              {characters.length > 0 && (
                <label className="submission-check">
                  <input type="checkbox" checked={coverage.characters} onChange={(e) => set({ characters: e.target.checked })} />
                  {t('coverage.includeCharacters')}
                </label>
              )}
            </section>
            <section className="submission-package" aria-labelledby="coverage-ratings">
              <h3 id="coverage-ratings">{labels.ratings}</h3>
              <table className="coverage-grid" ref={gridRef} aria-labelledby="coverage-ratings">
                <thead>
                  <tr>
                    <td />
                    {COVERAGE_RATINGS.map((rating) => <th key={rating} scope="col">{labels.rating[rating]}</th>)}
                    <th scope="col">{t('coverage.rating.none')}</th>
                  </tr>
                </thead>
                <tbody>
                  {coverage.areas.map((area) => (
                    <tr key={area.id}>
                      <th scope="row">
                        {editingAreas ? (
                          <span className="coverage-area-edit">
                            <input id={`coverage-area-${area.id}`} className="props-input" dir="auto" maxLength={MAX_AREA_NAME}
                              aria-label={t('coverage.areaName', { area: nameOf(area) })} placeholder={nameOf({ id: area.id })}
                              value={area.name ?? areaLabel(area, labels)} onChange={(e) => renameArea(area.id, e.target.value)} />
                            <button type="button" aria-label={t('coverage.removeArea', { area: nameOf(area) })}
                              title={t('coverage.removeArea', { area: nameOf(area) })} onClick={() => removeArea(area.id)}>&times;</button>
                          </span>
                        ) : nameOf(area)}
                      </th>
                      {([...COVERAGE_RATINGS, undefined]).map((rating) => (
                        <td key={rating ?? 'none'}>
                          <label>
                            <input type="radio" name={`coverage-${area.id}`} checked={coverage.ratings[area.id] === rating}
                              aria-label={`${nameOf(area)}: ${rating ? labels.rating[rating] : t('coverage.rating.none')}`}
                              onChange={() => {
                                const ratings = { ...coverage.ratings };
                                if (rating) ratings[area.id] = rating; else delete ratings[area.id];
                                set({ ratings });
                              }} />
                          </label>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="coverage-area-actions">
                {editingAreas && (
                  <>
                    <button type="button" ref={addRef} onClick={addArea} disabled={coverage.areas.length >= MAX_AREAS}>{t('coverage.addArea')}</button>
                    <button type="button" onClick={() => setAreas(standardAreas())} disabled={sameAreas(coverage.areas, standardAreas())}>
                      {t('coverage.standardAreas')}
                    </button>
                    <button type="button" onClick={startWithAreas} disabled={sameAreas(coverage.areas, starting)}>{t('coverage.rememberAreas')}</button>
                  </>
                )}
                <button type="button" aria-expanded={editingAreas} onClick={() => setEditingAreas(!editingAreas)}>
                  {editingAreas ? t('coverage.areasDone') : t('coverage.editAreas')}
                </button>
              </div>
              {verdict('scriptVerdict')}
              {verdict('writerVerdict')}
              <div className="props-field">
                <span className="props-label" aria-hidden="true">{labels.score}</span>
                <Select aria-label={labels.score} value={coverage.score ?? ''}
                  onChange={(e) => set({ score: COVERAGE_SCORES.find((s) => String(s) === e.target.value) ?? null })}>
                  <option value="">{t('coverage.scoreNone')}</option>
                  {COVERAGE_SCORES.map((s) => <option key={s} value={s}>{labels.scoreValue(s)}</option>)}
                </Select>
              </div>
            </section>
          </div>
          <div className="coverage-texts">
            {text('logline')}
            {text('synopsis')}
            {text('comments')}
          </div>
        </div>
        <div className="dialog-actions">
          <button onClick={() => { void clear(); }} disabled={busy}>{t('coverage.clear')}</button>
          <button onClick={close} disabled={busy}>{t('common:close')}</button>
          <button onClick={() => { void save('docx'); }} disabled={busy}>{t('coverage.saveWord')}</button>
          <button className="dialog-primary" onClick={() => { void save('pdf'); }} disabled={busy}>{t('pitch.save')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default ScriptCoverageDialog;
