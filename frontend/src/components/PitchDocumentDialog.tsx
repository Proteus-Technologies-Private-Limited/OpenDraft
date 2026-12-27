/**
 * File → Export → Pitch Document…
 *
 * The submission details to pitch from (kept on the project when the writer
 * asks), a series' own pages and the characters to show, saved as a landscape
 * PDF; see
 * utils/pitchDocument.
 */
import React, { useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import SubmissionDetailField from './SubmissionDetailField';
import { showToast } from './Toast';
import { useSubmissionDetails } from '../hooks/useSubmissionDetails';
import { useEditorStore } from '../stores/editorStore';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { useProjectStore } from '../stores/projectStore';
import { projectApi } from '../services/projectApi';
import { api } from '../services/api';
import { packageProjectProperties, type SubmissionDetails } from '../utils/submissionPackage';
import { pitchCharacters, pitchDocumentPdf, type PitchText } from '../utils/pitchDocument';
import { seriesPitchOf, seriesPitchProperties, startsAsSeries, SERIES_FIELDS, type SeriesPitch } from '../utils/seriesPitch';
import { computeSceneTiming, formatRuntime } from '../utils/scriptTiming';

interface Props {
  /** The script as it exports, suggestions left out. */
  doc: JSONContent;
  pages: number;
  onClose: () => void;
}

/** As many as fit on one page of the document. */
const FIRST_CHOSEN = 4;
const FIELDS: (keyof SubmissionDetails)[] = ['title', 'author', 'genre', 'logline', 'comparables', 'synopsis', 'bio', 'contact', 'representation'];

const PitchDocumentDialog: React.FC<Props> = ({ doc, pages, onClose }) => {
  const { t } = useTranslation(['dialogs', 'common']);
  const { project, setProject, properties, details, setDetail } = useSubmissionDetails(doc);
  const profiles = useEditorStore((s) => s.characterProfiles);
  const projectId = useProjectStore((s) => s.currentProject?.id);
  const candidates = useMemo(
    () => pitchCharacters(doc, profiles, (assetId) => (projectId ? api.getAssetUrl(projectId, assetId) : null)),
    [doc, profiles, projectId],
  );
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const picked = chosen ?? new Set(candidates.slice(0, FIRST_CHOSEN).map((c) => c.name));
  const toggle = (name: string) => {
    const next = new Set(picked);
    if (next.has(name)) next.delete(name); else next.add(name);
    setChosen(next);
  };
  const scriptTypeGroup = useFormattingTemplateStore((s) => s.getActiveTemplate().scriptTypeGroup);
  const [seriesEdits, setSeriesEdits] = useState<Partial<SeriesPitch>>({});
  const [seriesChoice, setSeriesChoice] = useState<boolean | null>(null);
  const series: SeriesPitch = { ...seriesPitchOf(properties), ...seriesEdits };
  const asSeries = seriesChoice ?? startsAsSeries(seriesPitchOf(properties), scriptTypeGroup, properties?.format);
  const [saveToProject, setSaveToProject] = useState(true);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!details) return;
    setBusy(true);
    try {
      const text: PitchText = {
        writtenBy: (author) => t('submission.summary.writtenBy', { author }),
        story: t('pitch.story'),
        logline: t('submission.summary.logline'),
        synopsis: t('submission.summary.synopsis'),
        glance: t('pitch.glance'),
        genre: t('submission.field.genre'),
        length: t('pitch.length'),
        comparables: t('submission.summary.comparables'),
        characters: t('pitch.characters'),
        castingLine: (who) => t('pitch.castingLine', { who }),
        series: {
          world: t('pitch.series.world'), tone: t('pitch.series.tone'),
          seasonOne: t('pitch.series.seasonOne'), laterSeasons: t('pitch.series.laterSeasons'),
        },
        writer: t('submission.summary.bio'),
        contact: t('submission.summary.contact'),
        representation: t('submission.summary.representation'),
        page: (number, total) => t('pitch.page', { number, total }),
      };
      const length = pages > 0
        ? t('pitch.lengthValue', { pages: t('submission.pages', { count: pages }), runtime: formatRuntime(computeSceneTiming(doc).totalSeconds) })
        : '';
      const bytes = await pitchDocumentPdf(
        { details, length, characters: candidates.filter((c) => picked.has(c.name)), series: asSeries ? series : null },
        text,
      );
      const { sanitizeExportFilename } = await import('../utils/exportFilename');
      const { saveFile } = await import('../utils/fileOps');
      const name = `${sanitizeExportFilename(details.title)} - ${t('pitch.fileSuffix')}.pdf`;
      if (!(await saveFile(bytes, name, [{ name: 'PDF', extensions: ['pdf'] }]))) return;
      showToast(t('pitch.saved', { name }), 'success');
      if (project && saveToProject) {
        try {
          const updated = await projectApi.updateProject(project.id, {
            properties: { ...packageProjectProperties(project.properties, details, true, null), ...(asSeries ? seriesPitchProperties(series) : {}) },
          });
          setProject(updated);
          if (useProjectStore.getState().currentProject?.id === updated.id) useProjectStore.getState().setCurrentProject(updated);
        } catch (err) {
          console.error('[pitch] could not keep the details on the project', err);
          showToast(t('submission.logFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
        }
      }
    } catch (err) {
      console.error('[pitch] could not make the pitch document', err);
      showToast(t('pitch.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box submission-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="pitch-heading">
        <div className="dialog-header" id="pitch-heading">{t('pitch.title')}</div>
        <div className="dialog-body submission-body">
          <p className="submission-intro">{t('pitch.intro')}</p>
          {details && (
            <div className="submission-columns">
              <section className="submission-details" aria-labelledby="pitch-about">
                <h3 id="pitch-about">{t('submission.about')}</h3>
                <div className="props-grid">
                  {FIELDS.map((key) => (
                    <SubmissionDetailField key={key} name={key} details={details} onChange={setDetail} idPrefix="pitch"
                      hint={key === 'comparables' ? t('submission.field.comparablesHint') : key === 'representation' ? t('submission.field.representationHint') : undefined} />
                  ))}
                </div>
                <label className="submission-check">
                  <input type="checkbox" checked={asSeries} onChange={(e) => setSeriesChoice(e.target.checked)} />
                  {t('pitch.series.include')}
                </label>
                {asSeries && (
                  <div className="props-grid pitch-series">
                    {SERIES_FIELDS.map((key) => (
                      <div key={key} className="props-field props-field-wide">
                        <label className="props-label" htmlFor={`pitch-series-${key}`}>{t(`pitch.series.${key}`)}</label>
                        <textarea id={`pitch-series-${key}`} className="props-textarea" rows={3} value={series[key]}
                          placeholder={t(`pitch.series.${key}Hint`)}
                          onChange={(e) => { const { value } = e.target; setSeriesEdits((prev) => ({ ...prev, [key]: value })); }} />
                      </div>
                    ))}
                  </div>
                )}
                {!details.logline.trim() && <p className="submission-note">{t('submission.needsLogline')}</p>}
                {project && (
                  <label className="submission-check">
                    <input type="checkbox" checked={saveToProject} onChange={(e) => setSaveToProject(e.target.checked)} />
                    {t('submission.saveToProject')}
                  </label>
                )}
              </section>
              <section className="submission-package" aria-labelledby="pitch-characters">
                <h3 id="pitch-characters">{t('pitch.characters')}</h3>
                {candidates.length === 0
                  ? <p className="submission-note">{t('pitch.noCharacters')}</p>
                  : candidates.map((c) => (
                    <label key={c.name} className="submission-check">
                      <input type="checkbox" checked={picked.has(c.name)} onChange={() => toggle(c.name)} />
                      {[c.name, c.role].filter(Boolean).join(' · ')}
                    </label>
                  ))}
                <p className="submission-note">{t('pitch.charactersHint')} {t('pitch.castingHint')}</p>
              </section>
            </div>
          )}
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:close')}</button>
          <button className="dialog-primary" onClick={() => { void save(); }} disabled={!details || busy}>{t('pitch.save')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default PitchDocumentDialog;
