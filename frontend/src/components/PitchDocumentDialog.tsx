/**
 * File → Export → Pitch Document…
 *
 * The submission details to pitch from (kept on the project when the writer
 * asks), a series' own pages and the characters to show, saved as a landscape
 * PDF; see
 * utils/pitchDocument.
 */
import React, { useMemo, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import SubmissionDetailField from './SubmissionDetailField';
import { showToast } from './Toast';
import { useSubmissionDetails } from '../hooks/useSubmissionDetails';
import { useEditorStore } from '../stores/editorStore';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { useProjectStore } from '../stores/projectStore';
import { pluginRegistry } from '../plugins/registry';
import { confirmAction } from '../utils/confirmAction';
import { projectApi } from '../services/projectApi';
import { packageProjectProperties, type SubmissionDetails } from '../utils/submissionPackage';
import {
  PITCH_CHOICES_KEY, pitchedCharacters, pitchesAsSeries, readPitchChoices, withCharacter, withSeries, type PitchChoices,
} from '../utils/pitchChoices';
import { pitchCharacters, pitchDocumentPdf, type PitchText } from '../utils/pitchDocument';
import { seriesPitchOf, startsAsSeries, SERIES_FIELDS, type SeriesPitch } from '../utils/seriesPitch';
import { assetPictureUrl } from '../utils/imageAsset';
import { computeSceneTiming, formatRuntime } from '../utils/scriptTiming';

interface Props {
  /** The script as it exports, suggestions left out. */
  doc: JSONContent;
  pages: number;
  /** False where the script can't be changed: what is chosen lasts until the dialog closes. */
  canKeep: boolean;
  onClose: () => void;
}

const FIELDS: (keyof SubmissionDetails)[] = ['title', 'author', 'genre', 'logline', 'comparables', 'synopsis', 'bio', 'contact', 'representation'];

const PitchDocumentDialog: React.FC<Props> = ({ doc, pages, canKeep: canChoose, onClose }) => {
  const { t } = useTranslation(['dialogs', 'common']);
  const { project, setProject, properties, details, setDetail } = useSubmissionDetails(doc);
  const profiles = useEditorStore((s) => s.characterProfiles);
  const projectId = useProjectStore((s) => s.currentProject?.id);
  const candidates = useMemo(
    () => pitchCharacters(doc, profiles, (assetId) => (projectId ? assetPictureUrl(projectId, assetId) : null)),
    [doc, profiles, projectId],
  );
  const keptChoices = usePluginDataStore((s) => s.data[PITCH_CHOICES_KEY]);
  const [ownChoices, setOwnChoices] = useState<PitchChoices | null>(null);
  const choices = ownChoices ?? readPitchChoices(keptChoices);
  const choose = (next: PitchChoices) => {
    if (canChoose) pluginRegistry.setDocumentData(PITCH_CHOICES_KEY, Object.keys(next).length ? next : undefined);
    else setOwnChoices(next);
  };
  const picked = pitchedCharacters(choices, candidates);
  const seriesFormat = useFormattingTemplateStore((s) => s.getActiveTemplate().forSeries);
  const [seriesEdits, setSeriesEdits] = useState<Partial<SeriesPitch>>({});
  const series: SeriesPitch = { ...seriesPitchOf(properties), ...seriesEdits };
  const start = [seriesPitchOf(properties), seriesFormat, properties?.format] as const;
  const asSeries = pitchesAsSeries(choices, ...start);
  const [saveToProject, setSaveToProject] = useState(true);
  const [busy, setBusy] = useState(false);

  const canKeep = !!project && saveToProject;
  // Edits made, and how many of them the project has.
  const edits = useRef(0);
  const keptEdits = useRef(0);

  /** Keep the details on the project, and the series pages the writer changed, printed or not. */
  const keep = async (): Promise<boolean> => {
    if (!project || !details) return false;
    const upTo = edits.current;
    try {
      let updated = await projectApi.updateProject(project.id, { properties: packageProjectProperties(project.properties, details, true, null) });
      if (Object.keys(seriesEdits).length) updated = await projectApi.changeSeriesPitch(project.id, seriesEdits);
      setProject(updated);
      if (useProjectStore.getState().currentProject?.id === updated.id) useProjectStore.getState().setCurrentProject(updated);
      keptEdits.current = upTo;
      return true;
    } catch (err) {
      console.error('[pitch] could not keep the details on the project', err);
      showToast(t('pitch.keepFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
      return false;
    }
  };

  /** Closing keeps what was written, and asks before losing what it can't keep. */
  const close = async () => {
    if (busy) return;
    if (edits.current > keptEdits.current) {
      setBusy(true);
      const safe = (canKeep && await keep()) || await confirmAction(t('pitch.closeConfirm'));
      setBusy(false);
      if (!safe) return;
    }
    onClose();
  };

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
        { details, length, characters: picked, series: asSeries ? series : null },
        text,
      );
      const { sanitizeExportFilename } = await import('../utils/exportFilename');
      const { saveFile } = await import('../utils/fileOps');
      const name = `${sanitizeExportFilename(details.title)} - ${t('pitch.fileSuffix')}.pdf`;
      if (!(await saveFile(bytes, name, [{ name: 'PDF', extensions: ['pdf'] }]))) return;
      showToast(t('pitch.saved', { name }), 'success');
      if (canKeep) await keep();
    } catch (err) {
      console.error('[pitch] could not make the pitch document', err);
      showToast(t('pitch.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={() => { void close(); }}>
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
                    <SubmissionDetailField key={key} name={key} details={details} onChange={(name, value) => { edits.current += 1; setDetail(name, value); }} idPrefix="pitch"
                      hint={key === 'comparables' ? t('submission.field.comparablesHint') : key === 'representation' ? t('submission.field.representationHint') : undefined} />
                  ))}
                </div>
                <label className="submission-check">
                  <input type="checkbox" checked={asSeries} onChange={(e) => choose(withSeries(choices, e.target.checked, startsAsSeries(...start)))} />
                  {t('pitch.series.include')}
                </label>
                {asSeries && (
                  <div className="props-grid pitch-series">
                    {SERIES_FIELDS.map((key) => (
                      <div key={key} className="props-field props-field-wide">
                        <label className="props-label" htmlFor={`pitch-series-${key}`}>{t(`pitch.series.${key}`)}</label>
                        <textarea id={`pitch-series-${key}`} className="props-textarea" rows={3} value={series[key]}
                          placeholder={t(`pitch.series.${key}Hint`)}
                          onChange={(e) => { const { value } = e.target; edits.current += 1; setSeriesEdits((prev) => ({ ...prev, [key]: value })); }} />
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
                      <input type="checkbox" checked={picked.includes(c)} onChange={() => choose(withCharacter(choices, candidates, c.name))} />
                      {[c.name, c.role].filter(Boolean).join(' · ')}
                    </label>
                  ))}
                <p className="submission-note">{t('pitch.charactersHint')} {t('pitch.castingHint')}</p>
              </section>
            </div>
          )}
        </div>
        <div className="dialog-actions">
          <button onClick={() => { void close(); }} disabled={busy}>{t('common:close')}</button>
          <button className="dialog-primary" onClick={() => { void save(); }} disabled={!details || busy}>{t('pitch.save')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default PitchDocumentDialog;
