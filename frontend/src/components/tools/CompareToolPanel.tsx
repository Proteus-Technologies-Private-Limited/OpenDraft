import React, { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaFileUpload } from 'react-icons/fa';
import { importAccept, isImportCancelled } from '../../utils/importScreenplay';
import { getSampleScript, SAMPLE_SCRIPTS, type SampleScriptId } from '../../utils/sampleScripts';
import ScriptDiffView from '../ScriptDiffView';
import { loadScriptFromFile, type LoadedScript } from './toolTypes';

interface Props {
  initialDraftA?: LoadedScript | null;
  onError: (msg: string | null) => void;
}

const CompareToolPanel: React.FC<Props> = ({ initialDraftA = null, onError }) => {
  const { t } = useTranslation(['tools', 'common']);
  const inputARef = useRef<HTMLInputElement | null>(null);
  const inputBRef = useRef<HTMLInputElement | null>(null);
  const [draftA, setDraftA] = useState<LoadedScript | null>(initialDraftA);
  const [draftB, setDraftB] = useState<LoadedScript | null>(null);
  const [busySlot, setBusySlot] = useState<'A' | 'B' | null>(null);

  const pickFile = useCallback(async (slot: 'A' | 'B', file: File) => {
    onError(null);
    setBusySlot(slot);
    try {
      const loaded = await loadScriptFromFile(file);
      if (slot === 'A') setDraftA(loaded);
      else setDraftB(loaded);
    } catch (err) {
      if (!isImportCancelled(err)) {
        const msg = err instanceof Error ? err.message : String(err);
        onError(t('tools:webTools.importFailed', { error: msg }));
      }
    } finally {
      setBusySlot(null);
    }
  }, [onError, t]);

  const loadSamplePair = useCallback((id: SampleScriptId) => {
    onError(null);
    const sample = getSampleScript(id);
    const base: LoadedScript = {
      title: `${sample.title} (v1)`,
      formatLabel: 'Sample',
      doc: sample.doc,
      warnings: [],
      characterProfiles: sample.characterProfiles,
      beats: sample.beats,
      beatColumns: sample.beatColumns,
      tags: [],
      tagCategories: [],
      shootingSchedule: [],
      templateId: sample.templateId,
      sampleId: sample.id,
      sourceName: `${sample.id}-v1.odraft`,
    };
    const revisedContent = [...(sample.doc.content ?? [])];
    const firstDialogueIdx = revisedContent.findIndex((n) => n.type === 'dialogue');
    if (firstDialogueIdx >= 0) {
      revisedContent[firstDialogueIdx] = {
        ...revisedContent[firstDialogueIdx],
        // i18n-ignore: sample screenplay revision line
        content: [{ type: 'text', text: 'Wait — check the back exit before anyone sees us.' }],
      };
    }
    revisedContent.push({
      type: 'action',
      // i18n-ignore: sample screenplay revision line
      content: [{ type: 'text', text: 'A distant siren echoes down the empty block.' }],
    });
    setDraftA(base);
    setDraftB({
      ...base,
      title: `${sample.title} (v2)`,
      doc: { ...sample.doc, content: revisedContent },
      sourceName: `${sample.id}-v2.odraft`,
    });
  }, [onError]);

  return (
    <div className="od-tools-results">
      <div className="od-tools-two-col">
        <div className="od-tools-panel">
          <h2>{t('tools:webTools.draftALabel')}</h2>
          <p className="od-tools-muted">
            {draftA ? `${draftA.title} (${draftA.formatLabel})` : t('tools:webTools.noDraftYet')}
          </p>
          <input
            ref={inputARef}
            type="file"
            accept={importAccept()}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void pickFile('A', f);
            }}
            style={{ display: 'none' }}
          />
          <button
            type="button"
            className="od-tools-btn-secondary"
            disabled={busySlot !== null}
            onClick={() => inputARef.current?.click()}
          >
            <FaFileUpload />
            <span>{t('tools:webTools.pickDraftFile')}</span>
          </button>
        </div>

        <div className="od-tools-panel">
          <h2>{t('tools:webTools.draftBLabel')}</h2>
          <p className="od-tools-muted">
            {draftB ? `${draftB.title} (${draftB.formatLabel})` : t('tools:webTools.noDraftYet')}
          </p>
          <input
            ref={inputBRef}
            type="file"
            accept={importAccept()}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void pickFile('B', f);
            }}
            style={{ display: 'none' }}
          />
          <button
            type="button"
            className="od-tools-btn-secondary"
            disabled={busySlot !== null}
            onClick={() => inputBRef.current?.click()}
          >
            <FaFileUpload />
            <span>{t('tools:webTools.pickDraftFile')}</span>
          </button>
        </div>
      </div>

      <div className="od-tools-samples">
        <span className="od-tools-samples-label">{t('tools:webTools.samplesLabel')}</span>
        {SAMPLE_SCRIPTS.slice(0, 2).map((s) => (
          <button
            key={s.id}
            type="button"
            className="od-tools-sample-chip"
            onClick={() => loadSamplePair(s.id)}
          >
            {s.id === 'short-film' ? t('tools:webTools.sampleShortFilm') : t('tools:webTools.sampleThriller')}
          </button>
        ))}
      </div>

      {draftA && draftB && (
        <div className="od-tools-diff-frame">
          <ScriptDiffView
            docA={draftA.doc}
            docB={draftB.doc}
            labelA={draftA.title}
            labelB={draftB.title}
          />
        </div>
      )}
    </div>
  );
};

export default CompareToolPanel;
