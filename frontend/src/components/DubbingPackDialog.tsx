/**
 * File → Export → Dialogue List and Dubbing Pack…
 *
 * Which parts to include, the language of the dub and how the finished
 * programme counts time; see utils/dubbingPack for what each part holds.
 */
import React, { useEffect, useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { useLocationStore } from '../stores/locationStore';
import { useProjectStore } from '../stores/projectStore';
import { dialogueEvents } from '../utils/dialogueList';
import { documentLanguage } from '../utils/documentLanguage';
import { rateLabel, saveDialogueListDapt, saveDubbingWorkbook, type DubbingOptions, type DubbingScript } from '../utils/dubbingPack';
import { languageName } from '../utils/languageNames';
import { SCRIPT_LANGUAGES } from '../utils/scriptLanguages';
import { activeTimingOptions } from '../utils/scriptTiming';
import { FRAME_RATES, parseTimecode } from '../utils/timecode';

interface Props {
  /** The script as it exports, suggestions left out. */
  doc: JSONContent;
  onClose: () => void;
}

const PARTS = ['dialogueList', 'glossary', 'asRecorded'] as const;
type Part = (typeof PARTS)[number];

const DubbingPackDialog: React.FC<Props> = ({ doc, onClose }) => {
  const { t } = useTranslation(['dialogs', 'common']);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const projectId = useProjectStore((s) => s.currentProject?.id);
  const loadLocations = useLocationStore((s) => s.load);
  useEffect(() => { if (projectId) void loadLocations(projectId); }, [projectId, loadLocations]);

  const [parts, setParts] = useState<Record<Part, boolean>>({ dialogueList: true, glossary: true, asRecorded: true });
  const [target, setTarget] = useState('');
  const [rateId, setRateId] = useState('24');
  const [start, setStart] = useState('01:00:00:00');
  const [busy, setBusy] = useState(false);

  const events = useMemo(() => dialogueEvents(doc), [doc]);
  const untimed = events.filter((e) => e.start === null).length;
  const rate = FRAME_RATES.find((r) => r.id === rateId) ?? FRAME_RATES[0];
  const startFrame = parseTimecode(start, rate);
  const label: Record<Part, [string, string]> = {
    dialogueList: [t('dubbing.list'), t('dubbing.listHint')],
    glossary: [t('dubbing.glossary'), t('dubbing.glossaryHint')],
    asRecorded: [t('dubbing.asRecorded'), t('dubbing.asRecordedHint')],
  };

  const save = async (write: (script: DubbingScript, options: DubbingOptions) => Promise<string | null>) => {
    if (startFrame === null) return;
    setBusy(true);
    try {
      const s = useEditorStore.getState();
      const places = useLocationStore.getState();
      const name = await write({
        doc,
        characterProfiles: s.characterProfiles,
        tags: s.tags,
        tagCategories: s.tagCategories,
        timing: activeTimingOptions(s.pageLayout),
        locations: places.projectId === projectId ? places.locations : [],
      }, {
        ...parts, title: documentTitle || 'Untitled', language: documentLanguage(doc), target: target || null, rate, startFrame,
      });
      if (name) showToast(t('pitch.saved', { name }), 'success');
    } catch (err) {
      console.error('[dubbing] could not save the dubbing pack', err);
      showToast(t('dubbing.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const ready = events.length > 0 && startFrame !== null && !busy;
  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box submission-dialog dubbing-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="dubbing-title">
        <div className="dialog-header" id="dubbing-title">{t('dubbing.title')}</div>
        <div className="dialog-body submission-body">
          <p className="submission-intro">{t('dubbing.intro')}</p>
          <fieldset className="dubbing-parts">
            <legend className="props-label">{t('dubbing.include')}</legend>
            {PARTS.map((part) => (
              <label key={part} className="submission-check">
                <input type="checkbox" checked={parts[part]} aria-describedby={`dubbing-${part}-hint`}
                  onChange={(e) => setParts({ ...parts, [part]: e.target.checked })} />
                <span>
                  {label[part][0]}
                  <span className="dubbing-hint" id={`dubbing-${part}-hint`}>{label[part][1]}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="props-grid">
            <div className="props-field">
              <label className="props-label" htmlFor="dubbing-target">{t('dubbing.target')}</label>
              <Select id="dubbing-target" className="props-input" value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="">{t('dubbing.noTarget')}</option>
                {SCRIPT_LANGUAGES.filter((l) => l.code).map((l) => <option key={l.code} value={l.code!}>{languageName(l.code!)}</option>)}
              </Select>
            </div>
            <div className="props-field">
              <label className="props-label" htmlFor="dubbing-rate">{t('dubbing.frameRate')}</label>
              <Select id="dubbing-rate" className="props-input" value={rateId} onChange={(e) => setRateId(e.target.value)}>
                {FRAME_RATES.map((r) => <option key={r.id} value={r.id}>{rateLabel(r)}</option>)}
              </Select>
            </div>
            <div className="props-field">
              <label className="props-label" htmlFor="dubbing-start">{t('dubbing.start')}</label>
              <input id="dubbing-start" className="props-input" dir="ltr" value={start} onChange={(e) => setStart(e.target.value)}
                aria-invalid={startFrame === null} aria-describedby={startFrame === null ? 'dubbing-start-error' : undefined} />
            </div>
          </div>
          {startFrame === null && <p className="submission-note" id="dubbing-start-error" role="alert">{t('dubbing.startInvalid')}</p>}
          {events.length === 0 && <p className="submission-note">{t('dubbing.empty')}</p>}
          {untimed > 0 && <p className="submission-note">{t('dubbing.untimed', { number: untimed })}</p>}
          <p className="submission-intro dubbing-dapt">{t('dubbing.daptHint')}</p>
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:close')}</button>
          <button onClick={() => { void save(saveDialogueListDapt); }} disabled={!ready}>{t('dubbing.saveDapt')}</button>
          <button className="dialog-primary" onClick={() => { void save(saveDubbingWorkbook); }} disabled={!ready || !PARTS.some((p) => parts[p])}>{t('dubbing.saveExcel')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default DubbingPackDialog;
