/**
 * File → Export → Pitch to Read Aloud…
 *
 * What to say over the slides of the Pitch Document: each part with who says
 * it, the slide to change to and when it starts, saved in large type as a PDF
 * or a Word document. It is drafted from the pitch and, once changed, kept in
 * the script; see utils/pitchScript.
 */
import React, { useMemo, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { FaArrowDown, FaArrowUp, FaTimes } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { showToast } from './Toast';
import { useSubmissionDetails } from '../hooks/useSubmissionDetails';
import { pluginRegistry } from '../plugins/registry';
import { tagPdfsOn } from '../stores/accessibilityStore';
import { useEditorStore } from '../stores/editorStore';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { confirmAction } from '../utils/confirmAction';
import { scriptLanguage } from '../utils/pdfDocumentInfo';
import { pitchCharacters } from '../utils/pitchDocument';
import {
  PACE_RANGE, PITCH_SCRIPT_KEY, READING_SIZE, draftPitchScript, nextId, pitchScriptReport, pitchTiming, readPitchScript, speakerName,
  takeTurns, withoutSpeaker, type PitchScript, type PitchTurn,
} from '../utils/pitchScript';
import { formatClock } from '../utils/podcastExport';
import { computeSceneTiming, formatRuntime } from '../utils/scriptTiming';
import { seriesPitchOf, startsAsSeries } from '../utils/seriesPitch';
import '../styles/pitchScript.css';

interface Props {
  /** The script as it exports, suggestions left out. */
  doc: JSONContent;
  pages: number;
  /** False where the script can't be changed: the pitch can be saved to a file, but not kept in the script. */
  canKeep: boolean;
  onClose: () => void;
}

/** As many as the Pitch Document starts with, on one page. */
const FIRST_CHARACTERS = 4;

/** Tall enough to show the words as they wrap, up to eight lines. */
const rowsFor = (text: string) =>
  Math.min(8, Math.max(2, text.split('\n').reduce((rows, line) => rows + Math.max(1, Math.ceil(line.length / 100)), 0)));

const PitchScriptDialog: React.FC<Props> = ({ doc, pages, canKeep, onClose }) => {
  const { t } = useTranslation('dialogs');
  const { details, properties } = useSubmissionDetails(doc);
  const profiles = useEditorStore((s) => s.characterProfiles);
  const scriptTypeGroup = useFormattingTemplateStore((s) => s.getActiveTemplate().scriptTypeGroup);
  const draft = useMemo(() => {
    if (!details) return null;
    const series = seriesPitchOf(properties);
    return draftPitchScript({
      details,
      length: pages > 0 ? formatRuntime(computeSceneTiming(doc).totalSeconds) : '',
      characters: pitchCharacters(doc, profiles, () => null).slice(0, FIRST_CHARACTERS),
      series: startsAsSeries(series, scriptTypeGroup, properties?.format) ? series : null,
    }, {
      opening: (title) => t('pitchScript.opening', { title }),
      cover: t('pitchScript.cover'),
      story: t('pitch.story'),
      glance: t('pitch.glance'),
      characters: t('pitch.characters'),
      castingLine: (who) => t('pitch.castingLine', { who }),
      series: {
        world: t('pitch.series.world'), tone: t('pitch.series.tone'),
        seasonOne: t('pitch.series.seasonOne'), laterSeasons: t('pitch.series.laterSeasons'),
      },
      writer: t('submission.summary.bio'),
    });
  }, [details, properties, doc, pages, profiles, scriptTypeGroup, t]);
  // The form opens once, on the draft as it is then.
  return details && draft && (
    <PitchScriptForm canKeep={canKeep} onClose={onClose} draft={draft} title={details.title} author={details.author} />
  );
};

const PitchScriptForm: React.FC<Pick<Props, 'canKeep' | 'onClose'> & { draft: PitchScript; title: string; author: string }> = (
  { canKeep, onClose, draft, title, author },
) => {
  const { t, i18n } = useTranslation(['dialogs', 'common']);
  const [script, setScript] = useState<PitchScript>(() => readPitchScript(pluginRegistry.getDocumentData(PITCH_SCRIPT_KEY)) ?? draft);
  // Typed freely and used once it is a pace someone could speak at.
  const [paceText, setPaceText] = useState(String(script.pace));
  const [busy, setBusy] = useState(false);
  const timing = pitchTiming(script);
  const unnamed = (number: number) => t('pitchScript.speaker', { number });
  const several = script.speakers.length > 1;
  const set = (patch: Partial<PitchScript>) => setScript((prev) => ({ ...prev, ...patch }));
  const setTurn = (id: string, patch: Partial<PitchTurn>) =>
    setScript((prev) => ({ ...prev, turns: prev.turns.map((turn) => (turn.id === id ? { ...turn, ...patch } : turn)) }));

  // Kept as each field is left as well as on closing. A draft nobody changed
  // is not kept, so it goes on following the pitch.
  const toKeep = (value: PitchScript) => (JSON.stringify(value) === JSON.stringify(draft) ? undefined : value);
  const kept = useRef(JSON.stringify(toKeep(script)));
  const keep = (value: PitchScript) => {
    if (!canKeep) return;
    const next = toKeep(value);
    const json = JSON.stringify(next);
    if (json === kept.current) return;
    try {
      pluginRegistry.setDocumentData(PITCH_SCRIPT_KEY, next);
      kept.current = json;
    } catch (err) {
      console.error('[pitchScript] could not keep the pitch in the script', err);
      showToast(t('pitchScript.keepFailed'), 'error');
    }
  };
  const close = () => {
    if (busy) return;
    keep(script);
    onClose();
  };
  const startAgain = async () => {
    if (!(await confirmAction(t('pitchScript.clearConfirm')))) return;
    setScript(draft);
    setPaceText(String(draft.pace));
    keep(draft);
  };

  const addSpeaker = () => set({ speakers: [...script.speakers, { id: nextId('s', script.speakers), name: '' }] });
  const addTurn = () => {
    // The next in the rotation after whoever speaks last.
    const last = script.speakers.findIndex((s) => s.id === script.turns[script.turns.length - 1]?.speaker);
    const speaker = script.speakers[(last + 1) % script.speakers.length].id;
    set({ turns: [...script.turns, { id: nextId('t', script.turns), slide: '', speaker, text: '' }] });
  };
  const move = (i: number, by: 1 | -1) => {
    const turns = [...script.turns];
    [turns[i], turns[i + by]] = [turns[i + by], turns[i]];
    set({ turns });
  };

  const save = async (kind: 'pdf' | 'docx') => {
    setBusy(true);
    try {
      keep(script);
      const heading = t('pitchScript.title');
      const report = pitchScriptReport(script, { title, author }, {
        heading,
        title: t('submission.field.title'),
        length: t('pitch.length'),
        lengthValue: (time, pace) => t('pitchScript.lengthValue', { time, pace }),
        speakers: t('pitchScript.speakers'),
        speaker: unnamed,
        slide: (name) => t('pitchScript.slideCue', { name }),
      });
      const { pageLayout } = useEditorStore.getState();
      const options = {
        page: { width: pageLayout.pageWidth, height: pageLayout.pageHeight },
        language: scriptLanguage(script.turns.map((turn) => turn.text).join('\n')) ?? i18n.language,
        rtl: i18n.dir() === 'rtl',
        listSize: READING_SIZE,
      };
      const [{ coveragePdf, coverageDocx }, { sanitizeExportFilename }, { saveFile }] = await Promise.all([
        import('../utils/scriptCoverageExport'), import('../utils/exportFilename'), import('../utils/fileOps'),
      ]);
      const data = kind === 'pdf'
        ? await coveragePdf(report, { ...options, tagged: tagPdfsOn(), pageLabel: (number, total) => t('pitch.page', { number, total }) })
        : new Uint8Array(await (await coverageDocx(report, options)).arrayBuffer());
      const name = `${sanitizeExportFilename(title)} - ${heading}.${kind}`;
      // i18n-ignore: format / brand name
      const filter = kind === 'pdf' ? { name: 'PDF', extensions: ['pdf'] } : { name: 'Microsoft Word', extensions: ['docx'] };
      if (await saveFile(data, name, [filter])) showToast(t('pitch.saved', { name }), 'success');
    } catch (err) {
      console.error('[pitchScript] could not make the file', err);
      showToast(t('pitchScript.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const spare = script.minutes === null ? null : script.minutes * 60 - timing.total;

  return (
    <ModalOverlay className="dialog-overlay" onClick={close}>
      <div className="dialog-box submission-dialog pitch-script-dialog" onClick={(e) => e.stopPropagation()} onBlur={() => keep(script)}
        role="dialog" aria-modal="true" aria-labelledby="pitch-script-title">
        <div className="dialog-header" id="pitch-script-title">{t('pitchScript.title')}</div>
        <div className="dialog-body submission-body">
          <p className="submission-intro">{t('pitchScript.intro')} {canKeep ? t('pitchScript.keptNote') : t('pitchScript.notKeptNote')}</p>
          <div className="pitch-script-setup">
            <section aria-labelledby="pitch-script-speakers">
              <h3 id="pitch-script-speakers">{t('pitchScript.speakers')}</h3>
              {script.speakers.map((speaker, i) => (
                <div key={speaker.id} className="pitch-script-speaker">
                  <input className="props-input" dir="auto" value={speaker.name} placeholder={unnamed(i + 1)}
                    aria-label={t('pitchScript.speakerName', { number: i + 1 })}
                    onChange={(e) => {
                      const { value } = e.target;
                      set({ speakers: script.speakers.map((s) => (s.id === speaker.id ? { ...s, name: value } : s)) });
                    }} />
                  <span className="pitch-script-clock">{formatClock(timing.speakers[speaker.id])}</span>
                  {several && (
                    <button className="pitch-script-icon" onClick={() => setScript((prev) => withoutSpeaker(prev, speaker.id))}
                      aria-label={t('pitchScript.removeSpeaker', { name: speakerName(script, speaker.id, unnamed) })}><FaTimes /></button>
                  )}
                </div>
              ))}
              <div className="pitch-script-buttons">
                <button onClick={addSpeaker}>{t('pitchScript.addSpeaker')}</button>
                {several && (
                  <button onClick={() => set({ turns: takeTurns(script.turns, script.speakers) })} title={t('pitchScript.takeTurnsTip')}>
                    {t('pitchScript.takeTurns')}
                  </button>
                )}
              </div>
            </section>
            <section aria-labelledby="pitch-script-time">
              <h3 id="pitch-script-time">{t('pitchScript.time')}</h3>
              <p className="pitch-script-total" aria-live="polite">
                <strong>{formatClock(timing.total)}</strong>
                {spare !== null && (
                  <span className={spare < 0 ? 'pitch-script-over' : undefined}>
                    {spare < 0 ? t('pitchScript.over', { time: formatClock(-spare) }) : t('pitchScript.spare', { time: formatClock(spare) })}
                  </span>
                )}
              </p>
              <div className="props-grid">
                <div className="props-field">
                  <label className="props-label" htmlFor="pitch-script-pace">{t('pitchScript.pace')}</label>
                  <input id="pitch-script-pace" className="props-input" type="number" min={PACE_RANGE[0]} max={PACE_RANGE[1]} value={paceText}
                    onChange={(e) => {
                      setPaceText(e.target.value);
                      const pace = Number(e.target.value);
                      if (pace >= PACE_RANGE[0] && pace <= PACE_RANGE[1]) set({ pace });
                    }}
                    onBlur={() => setPaceText(String(script.pace))} />
                </div>
                <div className="props-field">
                  <label className="props-label" htmlFor="pitch-script-minutes">{t('pitchScript.minutes')}</label>
                  <input id="pitch-script-minutes" className="props-input" type="number" min={1} value={script.minutes ?? ''}
                    onChange={(e) => { const minutes = Number(e.target.value); set({ minutes: minutes > 0 ? minutes : null }); }} />
                </div>
              </div>
              <p className="submission-hint">{t('pitchScript.timeHint')}</p>
            </section>
          </div>
          <ol className="pitch-script-turns">
            {script.turns.map((turn, i) => (
              <li key={turn.id} className={turn.slide.trim() ? 'pitch-script-turn new-slide' : 'pitch-script-turn'}>
                <div className="pitch-script-head">
                  <span className="pitch-script-clock">{formatClock(timing.turns[i].start)}</span>
                  <label className="pitch-script-slide">
                    <span>{t('pitchScript.slide')}</span>
                    <input className="props-input" dir="auto" value={turn.slide} placeholder={i ? t('pitchScript.sameSlide') : undefined}
                      onChange={(e) => setTurn(turn.id, { slide: e.target.value })} />
                  </label>
                  {several && (
                    <Select aria-label={t('pitchScript.whoSays', { number: i + 1 })} value={turn.speaker}
                      onChange={(e) => setTurn(turn.id, { speaker: e.target.value })}>
                      {script.speakers.map((s) => <option key={s.id} value={s.id}>{speakerName(script, s.id, unnamed)}</option>)}
                    </Select>
                  )}
                  <button className="pitch-script-icon" onClick={() => move(i, -1)} disabled={i === 0}
                    aria-label={t('pitchScript.moveUp', { number: i + 1 })}><FaArrowUp /></button>
                  <button className="pitch-script-icon" onClick={() => move(i, 1)} disabled={i === script.turns.length - 1}
                    aria-label={t('pitchScript.moveDown', { number: i + 1 })}><FaArrowDown /></button>
                  <button className="pitch-script-icon" onClick={() => set({ turns: script.turns.filter((other) => other.id !== turn.id) })}
                    aria-label={t('pitchScript.removeTurn', { number: i + 1 })}><FaTimes /></button>
                </div>
                <textarea className="props-textarea" dir="auto" rows={rowsFor(turn.text)} value={turn.text}
                  aria-label={t('pitchScript.words', { number: i + 1 })} placeholder={t('pitchScript.wordsHint')}
                  onChange={(e) => setTurn(turn.id, { text: e.target.value })} />
              </li>
            ))}
          </ol>
          <div className="pitch-script-buttons"><button onClick={addTurn}>{t('pitchScript.addTurn')}</button></div>
        </div>
        <div className="dialog-actions">
          <button onClick={() => { void startAgain(); }} disabled={busy}>{t('pitchScript.clear')}</button>
          <button onClick={close} disabled={busy}>{t('common:close')}</button>
          <button onClick={() => { void save('docx'); }} disabled={busy}>{t('coverage.saveWord')}</button>
          <button className="dialog-primary" onClick={() => { void save('pdf'); }} disabled={busy}>{t('pitch.save')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default PitchScriptDialog;
