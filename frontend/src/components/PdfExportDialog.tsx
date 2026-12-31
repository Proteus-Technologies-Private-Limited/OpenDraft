/**
 * File → Export → PDF: what goes into the file.
 *
 * The exporter always had the flags — title page, scene numbers, watermark —
 * but only the menu and the saved document settings could reach them. This
 * dialog puts the ones a writer asks for at export time in one place, plus the
 * two things the file needs: a range of scenes, and one scene per page.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModalOverlay } from './ModalOverlay';
import { useTranslation } from 'react-i18next';
import type { JSONContent } from '@tiptap/react';
import { hasMarks } from '../utils/promptBook';
import { useEditorStore } from '../stores/editorStore';
import { useSettingsStore } from '../stores/settingsStore';
import Select from './Select';
import CharacterHighlightPicker from './CharacterHighlightPicker';
import ContentCredentialsOption from './ContentCredentialsOption';
import BlindCopyOption from './BlindCopyOption';
import type { Writer } from '../utils/writerNames';
import { sceneRangeDocument, sceneSelectionDocument } from '../utils/pdfSceneExport';
import { isPdfPageColors, type PdfPageColors } from '../utils/pdfScreenColors';
import type { AiStatement } from '../utils/contentCredentials';
import type { FrontPageChoice } from '../utils/frontPages';
import { collectMusicalNumbers } from '../utils/musicalNumbers';

export interface PdfExportChoice {
  /** "range" exports from → to; "pick" exports exactly `selectedScenes`. */
  mode: 'range' | 'pick';
  /** 0-based scene indices; inclusive. Used in range mode. */
  fromIndex: number;
  toIndex: number;
  /** 0-based scene indices in pick mode. */
  selectedScenes: number[];
  includeTitlePage: boolean;
  pageNumbers: boolean;
  sceneNumbers: boolean;
  oneScenePerPage: boolean;
  watermark: boolean;
  watermarkText: string;
  /** Print text colours and highlights (#226). */
  textColors: boolean;
  /** Act and sequence colour bands in the margin (utils/structureBands). */
  structureBands: boolean;
  /** The lists that go between the title page and page 1 (utils/frontPages). */
  frontPages: FrontPageChoice;
  /** The setups logged on set, as lines down the script (utils/shootLog). */
  linedScript: boolean;
  /** A prompt copy: the cues and blocking beside smaller pages (utils/promptCopyPdf). */
  promptCopy: boolean;
  /** Only the first this many pages (an excerpt); null for every page. */
  firstPages: number | null;
  /** Characters whose lines are highlighted, in the order chosen. */
  highlightCharacters: string[];
  /** Large print, after RNIB's clear print guidance (utils/largePrint). */
  largePrint: boolean;
  /** White paper, or the page colors of Dark Pages or Midnight (utils/pdfScreenColors). */
  pageColors: PdfPageColors;
  /** Sign the file (utils/contentCredentials), saying this about AI; null leaves it unsigned. */
  contentCredentials: AiStatement | null;
  /** Leave this writer out of the title page, header, footer, file name and properties (utils/blindCopy); null for an ordinary copy. */
  blindCopy: Writer | null;
}

/** What a Black List excerpt runs to, and the number the field opens on. */
const DEFAULT_FIRST_PAGES = 100;

interface Props {
  /** The document being exported, to look for the writer's name in. */
  doc: JSONContent;
  /**
   * The scene headings of the document being exported, captured from the same
   * JSON the exporter will lay out. A pending suggested heading is not in it,
   * so the numbers here cannot shift against the file.
   */
  scenes: string[];
  /** The characters who speak in it, for "Highlight lines of". */
  characters: string[];
  onClose: () => void;
  onExport: (choice: PdfExportChoice) => void;
}

const PdfExportDialog: React.FC<Props> = ({ doc, scenes, characters, onClose, onExport }) => {
  const { t } = useTranslation(['tools', 'common']);
  const includeTitlePageInOutput = useEditorStore((s) => s.includeTitlePageInOutput);
  const sceneNumbersVisible = useEditorStore((s) => s.sceneNumbersVisible);
  const structureBandsVisible = useEditorStore((s) => s.structureBandsVisible);

  const lastIndex = Math.max(0, scenes.length - 1);
  const [mode, setMode] = useState<'range' | 'pick'>('range');
  const [fromIndex, setFromIndex] = useState(0);
  const [toIndex, setToIndex] = useState(lastIndex);
  const [picked, setPicked] = useState<Set<number>>(() => new Set(scenes.map((_, index) => index)));
  const [pickQuery, setPickQuery] = useState('');
  const pickListRef = useRef<HTMLDivElement | null>(null);
  const [includeTitlePage, setIncludeTitlePage] = useState(includeTitlePageInOutput);
  const [pageNumbers, setPageNumbers] = useState(true);
  const [sceneNumbers, setSceneNumbers] = useState(sceneNumbersVisible);
  const [oneScenePerPage, setOneScenePerPage] = useState(false);
  const rememberedBands = useSettingsStore((s) => s.pdfStructureBands);
  const setPdfStructureBands = useSettingsStore((s) => s.setPdfStructureBands);
  const [structureBands, setStructureBands] = useState(rememberedBands ?? structureBandsVisible);
  const hasRevisions = useEditorStore((s) => s.revisionHistory.length > 0);
  const [frontPages, setFrontPages] = useState<FrontPageChoice>({ cast: false, songs: false, ranges: false, sets: false, revisions: false });
  const hasSongs = useMemo(() => collectMusicalNumbers(doc).length > 0, [doc]);
  const hasSetups = useEditorStore((s) => !!s.shootLog?.setups.length);
  const [linedScript, setLinedScript] = useState(false);
  const hasPrompts = useEditorStore((s) => hasMarks(s.promptBook));
  const [promptCopy, setPromptCopy] = useState(false);
  const [watermark, setWatermark] = useState(false);
  // i18n-ignore: watermark text is written into the PDF, so it stays as it always was
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL');
  // Opens on the writer's last answer; saved when they export, not on every
  // tick, so a dialog they cancel leaves the remembered choice alone.
  const rememberedTextColors = useSettingsStore((s) => s.pdfTextColors);
  const setPdfTextColors = useSettingsStore((s) => s.setPdfTextColors);
  const [textColors, setTextColors] = useState(rememberedTextColors);
  const [largePrint, setLargePrint] = useState(false);
  const [firstPagesOnly, setFirstPagesOnly] = useState(false);
  const [firstPages, setFirstPages] = useState(String(DEFAULT_FIRST_PAGES));
  const firstPageCount = Math.floor(Number(firstPages));
  const firstPagesInvalid = firstPagesOnly && !(firstPageCount >= 1);
  const [highlightCharacters, setHighlightCharacters] = useState<string[]>([]);
  const [pageColors, setPageColors] = useState<PdfPageColors>('paper');
  const [contentCredentials, setContentCredentials] = useState<AiStatement | null>(null);

  const [blind, setBlind] = useState(false);
  /** Who a blind copy leaves out, once the project and the title page have been read. */
  const [writer, setWriter] = useState<Writer | null>(null);
  /** The scenes a blind copy will hold, and where each is in the script. */
  const blindScenes = useMemo(() => {
    if (!blind) return null;
    const indices = mode === 'pick'
      ? [...picked].sort((a, b) => a - b)
      : Array.from({ length: toIndex - fromIndex + 1 }, (_, i) => fromIndex + i);
    return {
      indices,
      doc: mode === 'pick'
        ? sceneSelectionDocument(doc, { scenes: indices, oneScenePerPage: false })
        : sceneRangeDocument(doc, { from: fromIndex, to: toIndex, oneScenePerPage: false }),
    };
  }, [blind, mode, picked, fromIndex, toIndex, doc]);

  const options = useMemo(() => scenes.map((heading, index) => ({
    value: String(index),
    label: `${index + 1}. ${heading || t('pdfExport.untitledScene')}`,
  })), [scenes, t]);

  /** The pick list narrowed by the search field. All / None act on what is
   *  shown, so "None" after searching clears only the matches. */
  const visibleOptions = useMemo(() => {
    const query = pickQuery.trim().toLowerCase();
    if (!query) return options;
    return options.filter((option) => option.label.toLowerCase().includes(query));
  }, [options, pickQuery]);
  const visibleIndices = useMemo(
    () => visibleOptions.map((option) => Number(option.value)),
    [visibleOptions],
  );

  // A narrowed list starts at its first match. Leaving the old offset would put
  // the first results above the top edge of a long script's list.
  useEffect(() => {
    if (pickListRef.current) pickListRef.current.scrollTop = 0;
  }, [pickQuery]);

  const selectVisible = () => {
    setPicked((current) => new Set([...current, ...visibleIndices]));
  };

  const clearVisible = () => {
    setPicked((current) => {
      const next = new Set(current);
      for (const index of visibleIndices) next.delete(index);
      return next;
    });
  };

  const changeFrom = (value: string) => {
    const next = Number(value);
    setFromIndex(next);
    if (next > toIndex) setToIndex(next);
  };

  const changeTo = (value: string) => {
    const next = Number(value);
    setToIndex(next);
    if (next < fromIndex) setFromIndex(next);
  };

  const togglePick = (index: number) => {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index); else next.add(index);
      return next;
    });
  };

  const frontPageOptions: Array<{ key: keyof FrontPageChoice; label: string }> = [
    ...(characters.length > 0 ? [{ key: 'cast' as const, label: t('pdfExport.frontPages.cast') }] : []),
    ...(hasSongs ? [
      { key: 'songs' as const, label: t('pdfExport.frontPages.songs') },
      { key: 'ranges' as const, label: t('pdfExport.frontPages.ranges') },
    ] : []),
    ...(scenes.length > 0 ? [{ key: 'sets' as const, label: t('pdfExport.frontPages.sets') }] : []),
    ...(hasRevisions ? [{ key: 'revisions' as const, label: t('pdfExport.frontPages.revisions') }] : []),
  ];

  const nothingPicked = mode === 'pick' && picked.size === 0;

  const exportNow = () => {
    if (textColors !== rememberedTextColors) setPdfTextColors(textColors);
    if (structureBands !== rememberedBands) setPdfStructureBands(structureBands);
    onExport({
      mode,
      fromIndex,
      toIndex,
      selectedScenes: [...picked].sort((a, b) => a - b),
      includeTitlePage,
      pageNumbers,
      sceneNumbers,
      oneScenePerPage,
      watermark,
      watermarkText,
      textColors,
      structureBands,
      frontPages,
      linedScript,
      promptCopy,
      firstPages: firstPagesOnly ? firstPageCount : null,
      highlightCharacters,
      largePrint,
      pageColors,
      contentCredentials,
      blindCopy: blind ? writer : null,
    });
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box pdf-export-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pdf-export-title"
      >
        <div className="dialog-header" id="pdf-export-title">{t('pdfExport.title')}</div>
        <div className="dialog-body pdf-export-body">
          {scenes.length > 0 ? (
            <div className="pdf-export-section">
              <div className="pdf-export-mode" role="group" aria-label={t('pdfExport.whichScenes')}>
                <button
                  type="button"
                  className={mode === 'range' ? 'active' : ''}
                  onClick={() => setMode('range')}
                >
                  {t('pdfExport.range')}
                </button>
                <button
                  type="button"
                  className={mode === 'pick' ? 'active' : ''}
                  onClick={() => setMode('pick')}
                >
                  {t('pdfExport.pickScenes')}
                </button>
              </div>

              {mode === 'range' ? (
                <div className="pdf-export-range">
                  <label>
                    <span>{t('pdfExport.from')}</span>
                    <Select aria-label={t('pdfExport.from')} value={String(fromIndex)} onChange={(e) => changeFrom(e.target.value)}>
                      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </Select>
                  </label>
                  <label>
                    <span>{t('pdfExport.to')}</span>
                    <Select aria-label={t('pdfExport.to')} value={String(toIndex)} onChange={(e) => changeTo(e.target.value)}>
                      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </Select>
                  </label>
                </div>
              ) : (
                <div className="pdf-export-picks">
                  <input
                    className="pdf-export-search"
                    type="text"
                    placeholder={t('pdfExport.searchScenesPlaceholder')}
                    value={pickQuery}
                    onChange={(e) => setPickQuery(e.target.value)}
                    aria-label={t('pdfExport.searchScenes')}
                  />
                  <div className="pdf-export-pick-actions">
                    <span>
                      {t('pdfExport.selectedCount', { selected: picked.size, total: scenes.length })}
                      {visibleOptions.length !== scenes.length ? ` \u00b7 ${t('pdfExport.shownCount', { count: visibleOptions.length })}` : ''}
                    </span>
                    <button type="button" onClick={selectVisible} title={t('pdfExport.selectAllShown')}>{t('pdfExport.all')}</button>
                    <button type="button" onClick={clearVisible} title={t('pdfExport.clearAllShown')}>{t('common:none')}</button>
                  </div>
                  <div className="pdf-export-pick-list" ref={pickListRef}>
                    {visibleOptions.length === 0 ? (
                      <p className="pdf-export-no-match">{t('pdfExport.noMatch', { query: pickQuery })}</p>
                    ) : visibleOptions.map((option) => {
                      const index = Number(option.value);
                      return (
                        <label key={option.value} className="pdf-export-check">
                          <input
                            type="checkbox"
                            checked={picked.has(index)}
                            onChange={() => togglePick(index)}
                          />
                          <span>{option.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="pdf-export-empty">{t('pdfExport.noScenes')}</p>
          )}

          <div className="pdf-export-checks">
            <label className="pdf-export-check">
              <input type="checkbox" checked={includeTitlePage} onChange={(e) => setIncludeTitlePage(e.target.checked)} />
              <span>{t('pdfExport.titlePage')}</span>
            </label>
            <label className="pdf-export-check">
              <input type="checkbox" checked={pageNumbers} onChange={(e) => setPageNumbers(e.target.checked)} />
              <span>{t('pdfExport.pageNumbers')}</span>
            </label>
            <label className="pdf-export-check">
              <input type="checkbox" checked={sceneNumbers} onChange={(e) => setSceneNumbers(e.target.checked)} />
              <span>{t('pdfExport.sceneNumbers')}</span>
            </label>
            <label className="pdf-export-check">
              <input type="checkbox" checked={oneScenePerPage} onChange={(e) => setOneScenePerPage(e.target.checked)} />
              <span>{t('pdfExport.oneScenePerPage')}</span>
            </label>
            <label className="pdf-export-check">
              <input type="checkbox" checked={textColors} onChange={(e) => setTextColors(e.target.checked)} />
              <span>{t('pdfExport.textColors')}</span>
            </label>
            <label className="pdf-export-check">
              <input type="checkbox" checked={structureBands} onChange={(e) => setStructureBands(e.target.checked)} />
              <span>{t('pdfExport.structureColors')}</span>
            </label>
            {hasSetups && (
              <label className="pdf-export-check">
                <input type="checkbox" checked={linedScript} onChange={(e) => setLinedScript(e.target.checked)} />
                <span>{t('shootLog.pdfOption')}</span>
              </label>
            )}
            {hasPrompts && (
              <label className="pdf-export-check">
                <input type="checkbox" checked={promptCopy} onChange={(e) => setPromptCopy(e.target.checked)} />
                <span>{t('promptBook.pdfOption')}</span>
              </label>
            )}
            <label className="pdf-export-check" title={t('largePrint.help')}>
              <input type="checkbox" checked={largePrint} onChange={(e) => setLargePrint(e.target.checked)} />
              <span>{t('largePrint.option')}</span>
            </label>
            <label className="pdf-export-check">
              <input type="checkbox" checked={watermark} onChange={(e) => setWatermark(e.target.checked)} />
              <span>{t('pdfExport.watermark')}</span>
            </label>
            <label className="pdf-export-check">
              <input type="checkbox" checked={firstPagesOnly} onChange={(e) => setFirstPagesOnly(e.target.checked)} />
              <span>{t('pdfExport.firstPages')}</span>
            </label>
            <label className="pdf-export-check">
              <input type="checkbox" checked={blind} onChange={(e) => setBlind(e.target.checked)} />
              <span>{t('pdfExport.blind.option')}</span>
            </label>
          </div>

          {blindScenes && (
            <BlindCopyOption
              doc={doc}
              exported={blindScenes.doc}
              sceneLabel={(index) => options[blindScenes.indices[index]]?.label ?? ''}
              includeTitlePage={includeTitlePage}
              watermark={watermark ? watermarkText : ''}
              signed={contentCredentials !== null}
              writer={writer}
              onChange={setWriter}
            />
          )}

          {frontPageOptions.length > 0 && (
            <div className="pdf-export-front" role="group" aria-labelledby="pdf-export-front-title" aria-describedby="pdf-export-front-hint">
              <div id="pdf-export-front-title">{t('pdfExport.frontPages.title')}</div>
              <div className="pdf-export-checks">
                {frontPageOptions.map(({ key, label }) => (
                  <label key={key} className="pdf-export-check">
                    <input type="checkbox" checked={frontPages[key]}
                      onChange={(e) => setFrontPages((current) => ({ ...current, [key]: e.target.checked }))} />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <p className="pdf-export-hint" id="pdf-export-front-hint">{t('pdfExport.frontPages.hint')}{hasSongs && ` ${t('pdfExport.frontPages.rangesHint')}`}</p>
            </div>
          )}

          {firstPagesOnly && (
            <div className="pdf-export-field">
              <span>{t('pdfExport.firstPagesCount')}</span>
              <input
                aria-label={t('pdfExport.firstPagesCount')}
                type="number"
                min={1}
                step={1}
                value={firstPages}
                onChange={(e) => setFirstPages(e.target.value)}
                title={t('pdfExport.firstPagesHint')}
              />
            </div>
          )}
          <CharacterHighlightPicker characters={characters} value={highlightCharacters} onChange={setHighlightCharacters} />

          <div className="pdf-export-field">
            <label htmlFor="pdf-export-page-colors">{t('pdfExport.pageColors')}</label>
            <Select id="pdf-export-page-colors" value={pageColors} aria-describedby="pdf-export-page-colors-hint"
              onChange={(e) => { if (isPdfPageColors(e.target.value)) setPageColors(e.target.value); }}>
              <option value="paper">{t('pdfExport.pageColorsPaper')}</option>
              <option value="dark-pages">{t('pdfExport.pageColorsDark')}</option>
              <option value="midnight">{t('pdfExport.pageColorsMidnight')}</option>
            </Select>
          </div>
          {pageColors !== 'paper' && (
            <p className="pdf-export-hint" id="pdf-export-page-colors-hint">{t('pdfExport.pageColorsHint')}</p>
          )}

          {watermark && (
            <div className="pdf-export-field">
              <span>{t('pdfExport.watermarkText')}</span>
              <input
                aria-label={t('pdfExport.watermarkText')}
                type="text"
                value={watermarkText}
                onChange={(e) => setWatermarkText(e.target.value)}
                placeholder="CONFIDENTIAL" /* i18n-ignore: example of text written into the PDF */
                autoFocus
              />
            </div>
          )}

          <ContentCredentialsOption value={contentCredentials} onChange={setContentCredentials} />

          <p className="pdf-export-hint">
            {t('pdfExport.hint')}
          </p>
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:cancel')}</button>
          <button className="dialog-primary" onClick={exportNow} disabled={nothingPicked || (watermark && !watermarkText.trim()) || firstPagesInvalid || (blind && !writer)}>
            {t('pdfExport.export')}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default PdfExportDialog;
