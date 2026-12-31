import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaDownload } from 'react-icons/fa';
import {
  buildPageSelection,
  sceneRanges,
  scenesWithCharacter,
  speakingCharacters,
  type PageChoice,
} from '../../utils/pageSelection';
import { exportPDF } from '../../utils/pdfExporter';
import { withLargePrint } from '../../utils/largePrint';
import { isForTheScreen } from '../../utils/actionLinesInput';
import { savedTimingOptions } from '../../utils/scriptTiming';
import type { LoadedScript } from './toolTypes';
import CharacterHighlightPicker from '../CharacterHighlightPicker';
import SelfTapeLimitCheck from '../SelfTapeLimitCheck';

interface Props {
  loaded: LoadedScript;
  onError: (msg: string | null) => void;
}

type Mode = 'sides' | 'character' | 'location';

const SidesToolPanel: React.FC<Props> = ({ loaded, onError }) => {
  const { t } = useTranslation(['tools', 'common']);
  const scenes = useMemo(() => sceneRanges(loaded.doc), [loaded.doc]);
  const characters = useMemo(() => speakingCharacters(loaded.doc), [loaded.doc]);
  const locations = useMemo(
    () => [...new Set(scenes.map((s) => s.location).filter(Boolean))].sort(),
    [scenes],
  );

  const timing = useMemo(() => (isForTheScreen(loaded.template ?? {})
    ? savedTimingOptions({ _templateId: loaded.templateId, ...loaded.payload, _pageLayout: loaded.pageLayout })
    : null), [loaded]);

  const [mode, setMode] = useState<Mode>('sides');
  const [chosen, setChosen] = useState<Set<number>>(() => new Set(scenes.length > 0 ? [0] : []));
  const [crossOut, setCrossOut] = useState(true);
  const [character, setCharacter] = useState(characters[0] ?? '');
  const [location, setLocation] = useState(locations[0] ?? '');
  const [twoUp, setTwoUp] = useState(false);
  const [largePrint, setLargePrint] = useState(false);
  const [highlight, setHighlight] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setChosen(new Set(scenes.length > 0 ? [0] : []));
    setCharacter(characters[0] ?? '');
    setLocation(locations[0] ?? '');
    setHighlight([]);
  }, [characters, locations, scenes]);

  const toggleScene = (index: number) => {
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const addScenesFor = (name: string) => {
    if (!name) return;
    setChosen((prev) => new Set([...prev, ...scenesWithCharacter(loaded.doc, name)]));
  };

  const built = useMemo(() => {
    const choice: PageChoice = mode === 'sides'
      ? { mode: 'sides', scenes: chosen, crossOut }
      : mode === 'character'
        ? { mode: 'character', character }
        : { mode: 'location', location };
    return buildPageSelection(loaded.doc, choice, { twoUp });
  }, [character, chosen, crossOut, loaded.doc, location, mode, twoUp]);

  const handleExport = useCallback(async () => {
    if (!built) return;
    onError(null);
    setBusy(true);
    try {
      await exportPDF(loaded.doc, `${loaded.title} - ${built.suffix}`, ...withLargePrint(largePrint, loaded.pageLayout, {
        template: loaded.template,
        sceneNumbersVisible: loaded.sceneNumbersVisible,
        documentTitle: loaded.title,
        includeTitlePage: false,
        pageSelection: built.selection,
        highlightCharacters: highlight,
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onError(t('tools:webTools.exportFailed', { error: msg }));
    } finally {
      setBusy(false);
    }
  }, [built, highlight, largePrint, loaded.doc, loaded.pageLayout, loaded.sceneNumbersVisible, loaded.template, loaded.title, onError, t]);

  return (
    <section className="od-tools-panel">
      <h2>{t('tools:sides.title')}</h2>

      <div className="od-tools-inline-radios" role="radiogroup" aria-label={t('tools:sides.whatToPrint')}>
        {([
          ['sides', t('tools:sides.modes.sides')],
          ['character', t('tools:sides.modes.character')],
          ['location', t('tools:sides.modes.location')],
        ] as Array<[Mode, string]>).map(([m, label]) => (
          <label key={m}>
            <input type="radio" name="web-sides-mode" checked={mode === m} onChange={() => setMode(m)} />
            <span>{label}</span>
          </label>
        ))}
      </div>

      {mode === 'sides' && (
        <div className="od-tools-form-col" style={{ marginTop: 14 }}>
          <p className="od-tools-muted">{t('tools:sides.help')}</p>
          {characters.length > 0 && (
            <div className="od-tools-inline-row">
              <span>{t('tools:sides.addEveryScene')}</span>
              <select
                value={character}
                onChange={(e) => setCharacter(e.target.value)}
                aria-label={t('tools:sides.character')}
              >
                {characters.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <button type="button" className="od-tools-btn-secondary" onClick={() => addScenesFor(character)}>
                {t('common:add')}
              </button>
            </div>
          )}

          <div className="od-tools-scene-list" role="group" aria-label={t('tools:sides.scenes')}>
            {scenes.length === 0 && <p className="od-tools-muted">{t('tools:sides.noSceneHeadings')}</p>}
            {scenes.map((s) => (
              <label key={s.index} className="od-tools-check">
                <input type="checkbox" checked={chosen.has(s.index)} onChange={() => toggleScene(s.index)} />
                <span>{`${s.number}. ${s.heading}`}</span>
              </label>
            ))}
          </div>

          <label className="od-tools-check">
            <input type="checkbox" checked={crossOut} onChange={(e) => setCrossOut(e.target.checked)} />
            <span>{t('tools:sides.crossOut')}</span>
          </label>
          {timing && <SelfTapeLimitCheck doc={loaded.doc} scenes={chosen} timing={timing} rowClass="od-tools-field" helpClass="od-tools-muted" />}
        </div>
      )}

      {mode === 'character' && (
        <div className="od-tools-form-col" style={{ marginTop: 14 }}>
          {characters.length === 0 ? (
            <p className="od-tools-muted">{t('tools:sides.noCharacters')}</p>
          ) : (
            <label className="od-tools-field">
              <span>{t('tools:sides.character')}</span>
              <select value={character} onChange={(e) => setCharacter(e.target.value)}>
                {characters.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          )}
        </div>
      )}

      {mode === 'location' && (
        <div className="od-tools-form-col" style={{ marginTop: 14 }}>
          {locations.length === 0 ? (
            <p className="od-tools-muted">{t('tools:sides.noLocations')}</p>
          ) : (
            <label className="od-tools-field">
              <span>{t('tools:sides.location')}</span>
              <select value={location} onChange={(e) => setLocation(e.target.value)}>
                {locations.map((loc) => <option key={loc} value={loc}>{loc}</option>)}
              </select>
            </label>
          )}
        </div>
      )}

      <div style={{ marginTop: 12 }}>
        <label className="od-tools-check">
          <input type="checkbox" checked={twoUp && !largePrint} disabled={largePrint} onChange={(e) => setTwoUp(e.target.checked)} />
          <span>{t('tools:sides.twoUp')}</span>
        </label>
        <label className="od-tools-check">
          <input type="checkbox" checked={largePrint} onChange={(e) => setLargePrint(e.target.checked)} aria-describedby="web-sides-large-print-help" />
          <span>{t('tools:largePrint.option')}</span>
        </label>
        {largePrint && <p className="od-tools-muted" id="web-sides-large-print-help">{t('tools:largePrint.help')}</p>}
      </div>

      <div style={{ marginTop: 12 }}>
        <CharacterHighlightPicker characters={characters} value={highlight} onChange={setHighlight} />
      </div>

      <div style={{ marginTop: 16 }}>
        <button
          type="button"
          className="od-tools-btn-primary"
          disabled={!built || busy}
          onClick={() => void handleExport()}
        >
          <FaDownload />
          <span>{busy ? t('tools:sides.exporting') : t('tools:sides.exportPdf')}</span>
        </button>
      </div>
    </section>
  );
};

export default SidesToolPanel;
