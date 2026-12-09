import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FaDownload, FaFileUpload, FaLock, FaPlay, FaStop, FaArrowRight } from 'react-icons/fa';
import logoUrl from '../assets/opendraft-icon.svg';
import {
  DEFAULT_PAGE_LAYOUT,
  useEditorStore,
  type BeatColumn,
  type BeatInfo,
  type CharacterProfile,
} from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import {
  importAccept,
  isBinaryImportExtension,
  extensionOf,
  parseScreenplayImport,
  isImportCancelled,
} from '../utils/importScreenplay';
import {
  SAMPLE_SCRIPTS,
  applySampleMetadataToStores,
  getSampleScript,
  type SampleScriptId,
} from '../utils/sampleScripts';
import {
  analyzeScreenplayDocument,
  formatToolDuration,
} from '../utils/screenplayToolAnalysis';
import { stashSessionDoc } from '../utils/sessionDoc';
import '../styles/screenplayTools.css';

export type ScreenplayToolsMode = 'convert' | 'timer';

interface LoadedScript {
  title: string;
  formatLabel: string;
  doc: JSONContent;
  warnings: string[];
  characterProfiles: CharacterProfile[];
  beats: BeatInfo[];
  beatColumns: BeatColumn[];
  templateId: string | null;
  sampleId: SampleScriptId | null;
  sourceName: string;
}

const PACING_KEYS: Record<string, 'pacingBrisk' | 'pacingStandard' | 'pacingMeasured'> = {
  brisk: 'pacingBrisk',
  standard: 'pacingStandard',
  measured: 'pacingMeasured',
};

const ScreenplayToolsPage: React.FC<{ initialMode?: ScreenplayToolsMode }> = ({
  initialMode = 'convert',
}) => {
  const { t } = useTranslation(['tools', 'common']);
  const navigate = useNavigate();
  const location = useLocation();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<ScreenplayToolsMode>(initialMode);
  const [dragging, setDragging] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [loading, setLoading] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<LoadedScript | null>(null);

  // Table Read preview via browser speechSynthesis
  const [reading, setReading] = useState(false);
  const [readIndex, setReadIndex] = useState<number>(0);
  const readingRef = useRef(false);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (location.pathname === '/') {
      navigate(initialMode === 'timer' ? '/script-timer' : '/convert', { replace: true });
    }
  }, [initialMode, location.pathname, navigate]);

  const stopSpeech = useCallback(() => {
    readingRef.current = false;
    setReading(false);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  useEffect(() => () => stopSpeech(), [stopSpeech]);

  const analysis = useMemo(() => {
    if (!loaded) return null;
    return analyzeScreenplayDocument(loaded.doc, loaded.characterProfiles);
  }, [loaded]);

  const loadFile = useCallback(async (file: File) => {
    stopSpeech();
    setErrorMsg(null);
    setLoading(true);
    try {
      const ext = extensionOf(file.name);
      const data = isBinaryImportExtension(ext)
        ? await file.arrayBuffer()
        : await file.text();
      const imported = await parseScreenplayImport(file.name, data, {
        hydrateStores: true,
        reviewPurpose: 'import',
      });
      const store = useEditorStore.getState();
      const fallbackTitle = file.name.replace(/\.[^.]+$/, '') || 'Untitled';
      setLoaded({
        title: imported.title || fallbackTitle,
        formatLabel: imported.formatLabel,
        doc: imported.doc,
        warnings: imported.warnings,
        characterProfiles: store.characterProfiles,
        beats: store.beats,
        beatColumns: store.beatColumns,
        templateId: useFormattingTemplateStore.getState().activeTemplateId,
        sampleId: null,
        sourceName: file.name,
      });
    } catch (err) {
      if (!isImportCancelled(err)) {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMsg(t('tools:webTools.importFailed', { error: msg }));
      }
    } finally {
      setLoading(false);
    }
  }, [stopSpeech, t]);

  const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void loadFile(file);
  }, [loadFile]);

  const handleDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void loadFile(file);
  }, [loadFile]);

  const handleAnalyzePastedText = useCallback(async () => {
    if (!pastedText.trim()) return;
    stopSpeech();
    setErrorMsg(null);
    setLoading(true);
    try {
      const imported = await parseScreenplayImport('script.fountain', pastedText, {
        hydrateStores: true,
      });
      const store = useEditorStore.getState();
      setLoaded({
        title: imported.title || 'Untitled Screenplay',
        formatLabel: imported.formatLabel,
        doc: imported.doc,
        warnings: imported.warnings,
        characterProfiles: store.characterProfiles,
        beats: store.beats,
        beatColumns: store.beatColumns,
        templateId: null,
        sampleId: null,
        sourceName: 'script.fountain',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(t('tools:webTools.importFailed', { error: msg }));
    } finally {
      setLoading(false);
    }
  }, [pastedText, stopSpeech, t]);

  const handleLoadSample = useCallback((id: SampleScriptId) => {
    stopSpeech();
    setErrorMsg(null);
    const sample = getSampleScript(id);
    applySampleMetadataToStores(sample);
    setLoaded({
      title: sample.title,
      formatLabel: 'OpenDraft Sample',
      doc: sample.doc,
      warnings: [],
      characterProfiles: sample.characterProfiles,
      beats: sample.beats,
      beatColumns: sample.beatColumns,
      templateId: sample.templateId,
      sampleId: sample.id,
      sourceName: `${sample.id}.odraft`,
    });
  }, [stopSpeech]);

  const handleExport = useCallback(async (target: 'fdx' | 'pdf' | 'fountain' | 'docx') => {
    if (!loaded) return;
    setErrorMsg(null);
    setExportingFormat(target);
    try {
      if (target === 'fdx') {
        const { downloadFDX } = await import('../utils/fdxExporter');
        await downloadFDX(
          loaded.doc,
          loaded.title,
          loaded.characterProfiles,
          undefined,
          undefined,
          loaded.beats,
          loaded.beatColumns,
          DEFAULT_PAGE_LAYOUT,
        );
      } else if (target === 'fountain') {
        const { downloadFountain } = await import('../utils/fountainExporter');
        await downloadFountain(loaded.doc, loaded.title);
      } else if (target === 'pdf') {
        const { downloadPDF } = await import('../utils/pdfExporter');
        await downloadPDF(loaded.doc, loaded.title, DEFAULT_PAGE_LAYOUT);
      } else {
        const { downloadDocx } = await import('../utils/docxExporter');
        await downloadDocx(loaded.doc, loaded.title, DEFAULT_PAGE_LAYOUT);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(t('tools:webTools.exportFailed', { error: msg }));
    } finally {
      setExportingFormat(null);
    }
  }, [loaded, t]);

  const handleOpenInEditor = useCallback(() => {
    if (!loaded) return;
    stopSpeech();
    const projectStore = useProjectStore.getState();
    projectStore.setCurrentProject(null);
    projectStore.setCurrentScriptId(null);

    if (loaded.sampleId) {
      applySampleMetadataToStores(getSampleScript(loaded.sampleId));
    } else {
      const editorStore = useEditorStore.getState();
      editorStore.setDocumentTitle(loaded.title);
      editorStore.setImportedSource({ name: loaded.sourceName, format: loaded.formatLabel });
      useFormattingTemplateStore.getState().setActiveTemplateId(loaded.templateId);
    }

    try {
      localStorage.setItem('opendraft:welcomed', 'true');
    } catch { /* private mode */ }
    stashSessionDoc({ doc: loaded.doc, projectId: null, scriptId: null });
    navigate('/');
  }, [loaded, navigate, stopSpeech]);

  const handlePlayPreview = useCallback(() => {
    if (!analysis || analysis.speakableLines.length === 0) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setErrorMsg(t('tools:webTools.speechUnavailable'));
      return;
    }

    window.speechSynthesis.cancel();
    readingRef.current = true;
    setReading(true);
    const lines = analysis.speakableLines.slice(0, 40);

    const speakNext = (idx: number) => {
      if (!readingRef.current || idx >= lines.length) {
        readingRef.current = false;
        setReading(false);
        return;
      }
      setReadIndex(idx);
      const utterance = new SpeechSynthesisUtterance(lines[idx].spokenText);
      utterance.onend = () => speakNext(idx + 1);
      utterance.onerror = () => {
        readingRef.current = false;
        setReading(false);
      };
      window.speechSynthesis.speak(utterance);
    };

    speakNext(0);
  }, [analysis, t]);

  const switchMode = useCallback((next: ScreenplayToolsMode) => {
    setMode(next);
    navigate(next === 'timer' ? '/script-timer' : '/convert', { replace: true });
  }, [navigate]);

  const sampleLabelFor = (id: SampleScriptId): string => {
    if (id === 'short-film') return t('tools:webTools.sampleShortFilm');
    if (id === 'tv-pilot') return t('tools:webTools.sampleTvPilot');
    if (id === 'stage-play') return t('tools:webTools.sampleStagePlay');
    return t('tools:webTools.sampleThriller');
  };

  const converterSection = loaded && (
    <section className="od-tools-panel">
      <h2>{t('tools:webTools.exportHeading')}</h2>
      <div className="od-tools-export-grid">
        <button
          type="button"
          className="od-tools-export-btn"
          disabled={exportingFormat !== null}
          onClick={() => void handleExport('fdx')}
        >
          <span>{exportingFormat === 'fdx' ? t('tools:webTools.converting') : t('tools:webTools.exportFdx')}</span>
          <FaDownload />
        </button>
        <button
          type="button"
          className="od-tools-export-btn"
          disabled={exportingFormat !== null}
          onClick={() => void handleExport('pdf')}
        >
          <span>{exportingFormat === 'pdf' ? t('tools:webTools.converting') : t('tools:webTools.exportPdf')}</span>
          <FaDownload />
        </button>
        <button
          type="button"
          className="od-tools-export-btn"
          disabled={exportingFormat !== null}
          onClick={() => void handleExport('fountain')}
        >
          <span>{exportingFormat === 'fountain' ? t('tools:webTools.converting') : t('tools:webTools.exportFountain')}</span>
          <FaDownload />
        </button>
        <button
          type="button"
          className="od-tools-export-btn"
          disabled={exportingFormat !== null}
          onClick={() => void handleExport('docx')}
        >
          <span>{exportingFormat === 'docx' ? t('tools:webTools.converting') : t('tools:webTools.exportDocx')}</span>
          <FaDownload />
        </button>
      </div>
    </section>
  );

  const timerSection = loaded && analysis && (
    <section className="od-tools-panel">
      <h2>{t('tools:webTools.timerTab')}</h2>
      <div className="od-tools-stats-grid">
        <div className="od-tools-stat-card">
          <div className="od-tools-stat-label">{t('tools:webTools.runtimeLabel')}</div>
          <div className="od-tools-stat-value">{formatToolDuration(analysis.timing.totalSeconds)}</div>
        </div>
        <div className="od-tools-stat-card">
          <div className="od-tools-stat-label">{t('tools:statistics.cards.pages')}</div>
          <div className="od-tools-stat-value">{analysis.overview.totalPages}</div>
        </div>
        <div className="od-tools-stat-card">
          <div className="od-tools-stat-label">{t('tools:statistics.cards.scenes')}</div>
          <div className="od-tools-stat-value">{analysis.overview.totalScenes}</div>
          <div className="od-tools-stat-sub">
            {`INT ${analysis.sceneBreakdown.intCount} · EXT ${analysis.sceneBreakdown.extCount} · ${t('tools:statistics.scenes.day')} ${analysis.sceneBreakdown.dayCount} · ${t('tools:statistics.scenes.night')} ${analysis.sceneBreakdown.nightCount}`}
          </div>
        </div>
        <div className="od-tools-stat-card">
          <div className="od-tools-stat-label">{t('tools:statistics.cards.characters')}</div>
          <div className="od-tools-stat-value">{analysis.overview.totalCharacters}</div>
          <div className="od-tools-stat-sub">
            {`${analysis.overview.totalWords} ${t('tools:statistics.cards.words')}`}
          </div>
        </div>
      </div>

      <div className="od-tools-pacing-row">
        {analysis.pacingPreviews.map((p) => (
          <span key={p.id} className="od-tools-pill">
            {`${t(`tools:webTools.${PACING_KEYS[p.id] ?? 'pacingStandard'}`)}: ${formatToolDuration(p.seconds)}`}
          </span>
        ))}
      </div>

      {analysis.speakableLines.length > 0 && (
        <div className="od-tools-read-box">
          <div>
            <strong>{t('tools:webTools.tableReadPreview')}</strong>
            <div className="od-tools-read-line">
              {reading && analysis.speakableLines[readIndex]
                ? analysis.speakableLines[readIndex].displayText
                : analysis.speakableLines[0].displayText}
            </div>
          </div>
          {reading ? (
            <button type="button" className="od-tools-btn-secondary" onClick={stopSpeech}>
              <FaStop />
              <span>{t('tools:webTools.stopPreview')}</span>
            </button>
          ) : (
            <button type="button" className="od-tools-btn-secondary" onClick={handlePlayPreview}>
              <FaPlay />
              <span>{t('tools:webTools.playPreview')}</span>
            </button>
          )}
        </div>
      )}

      <div className="od-tools-two-col">
        <div className="od-tools-table-wrap">
          <h3>{t('tools:statistics.dialogue.title')}</h3>
          {analysis.characters.length === 0 ? (
            <p>{t('tools:statistics.dialogue.empty')}</p>
          ) : (
            <table className="od-tools-table">
              <thead>
                <tr>
                  <th>{t('tools:statistics.dialogue.columns.character')}</th>
                  <th>{t('tools:statistics.dialogue.columns.lines')}</th>
                  <th>{t('tools:statistics.dialogue.columns.words')}</th>
                  <th>{t('tools:statistics.dialogue.columns.percentDialogue')}</th>
                </tr>
              </thead>
              <tbody>
                {analysis.characters.slice(0, 10).map((c) => (
                  <tr key={c.name}>
                    <td>{c.name}</td>
                    <td>{c.lineCount}</td>
                    <td>{c.wordCount}</td>
                    <td>{`${Math.round(c.dialoguePercentage)}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="od-tools-table-wrap">
          <h3>{t('tools:webTools.sceneColumn')}</h3>
          {analysis.timing.scenes.length === 0 ? (
            <p>{t('tools:webTools.noScenes')}</p>
          ) : (
            <table className="od-tools-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t('tools:webTools.sceneColumn')}</th>
                  <th>{t('tools:webTools.timeColumn')}</th>
                  <th>{t('tools:webTools.cumulativeColumn')}</th>
                </tr>
              </thead>
              <tbody>
                {analysis.timing.scenes.slice(0, 15).map((sc) => (
                  <tr key={`${sc.sceneIndex}-${sc.heading}`}>
                    <td>{sc.sceneIndex + 1}</td>
                    <td>{sc.heading}</td>
                    <td>{formatToolDuration(sc.finalSeconds)}</td>
                    <td>{formatToolDuration(sc.cumulativeSeconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  );

  return (
    <div className="od-tools-page">
      <nav className="od-tools-nav">
        <div className="od-tools-nav-inner">
          <a href="/about/" className="od-tools-brand">
            <img src={logoUrl} alt="" />
            {/* i18n-ignore: brand name */}
            <span>OpenDraft</span>
          </a>

          <div className="od-tools-tabs">
            <button
              type="button"
              className={`od-tools-tab${mode === 'convert' ? ' active' : ''}`}
              onClick={() => switchMode('convert')}
            >
              {t('tools:webTools.converterTab')}
            </button>
            <button
              type="button"
              className={`od-tools-tab${mode === 'timer' ? ' active' : ''}`}
              onClick={() => switchMode('timer')}
            >
              {t('tools:webTools.timerTab')}
            </button>
          </div>

          <button type="button" className="od-tools-nav-cta" onClick={() => navigate('/')}>
            <span>{t('tools:webTools.openEditor')}</span>
            <FaArrowRight />
          </button>
        </div>
      </nav>

      <main className="od-tools-main">
        <header className="od-tools-hero">
          <div className="od-tools-privacy">
            <FaLock />
            <span>{t('tools:webTools.privacyBadge')}</span>
          </div>
          <h1>
            {mode === 'timer' ? t('tools:webTools.timerHeading') : t('tools:webTools.convertHeading')}
          </h1>
          <p>
            {mode === 'timer' ? t('tools:webTools.timerSubheading') : t('tools:webTools.convertSubheading')}
          </p>
        </header>

        <div className="od-tools-input-card">
          <div
            className={`od-tools-dropzone${dragging ? ' dragging' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <h2>{t('tools:webTools.dropTitle')}</h2>
            <p>{t('tools:webTools.dropFormats')}</p>
            <input
              ref={fileInputRef}
              type="file"
              accept={importAccept()}
              onChange={handleFileInput}
              style={{ display: 'none' }}
            />
            <div className="od-tools-actions-row">
              <button
                type="button"
                className="od-tools-btn-primary"
                disabled={loading}
                onClick={() => fileInputRef.current?.click()}
              >
                <FaFileUpload />
                <span>{t('tools:webTools.chooseFile')}</span>
              </button>
              <button
                type="button"
                className="od-tools-btn-secondary"
                onClick={() => setPasteOpen((v) => !v)}
              >
                {t('tools:webTools.pasteToggle')}
              </button>
            </div>
          </div>

          {pasteOpen && (
            <div className="od-tools-paste-box">
              <textarea
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder={t('tools:webTools.pastePlaceholder')}
              />
              <div>
                <button
                  type="button"
                  className="od-tools-btn-primary"
                  disabled={loading || !pastedText.trim()}
                  onClick={() => void handleAnalyzePastedText()}
                >
                  {t('tools:webTools.analyzeText')}
                </button>
              </div>
            </div>
          )}

          <div className="od-tools-samples">
            <span className="od-tools-samples-label">{t('tools:webTools.samplesLabel')}</span>
            {SAMPLE_SCRIPTS.map((s) => (
              <button
                key={s.id}
                type="button"
                className="od-tools-sample-chip"
                onClick={() => handleLoadSample(s.id)}
              >
                {sampleLabelFor(s.id)}
              </button>
            ))}
          </div>

          {errorMsg && <div className="od-tools-error">{errorMsg}</div>}
        </div>

        {loaded && (
          <div className="od-tools-results">
            {loaded.warnings.length > 0 && (
              <div className="od-tools-warning">{loaded.warnings.join(' · ')}</div>
            )}

            <div className="od-tools-script-bar">
              <div className="od-tools-script-meta">
                <h2 className="od-tools-script-title">{loaded.title}</h2>
                <span className="od-tools-format-badge">{loaded.formatLabel}</span>
              </div>
              <button type="button" className="od-tools-btn-primary" onClick={handleOpenInEditor}>
                <span>{t('tools:webTools.openInEditor')}</span>
                <FaArrowRight />
              </button>
            </div>

            {mode === 'timer' ? (
              <>
                {timerSection}
                {converterSection}
              </>
            ) : (
              <>
                {converterSection}
                {timerSection}
              </>
            )}
          </div>
        )}
      </main>

      <footer className="od-tools-footer">
        <a href="/about/#download">{t('tools:webTools.downloadAppCta')}</a>
      </footer>
    </div>
  );
};

export default ScreenplayToolsPage;
