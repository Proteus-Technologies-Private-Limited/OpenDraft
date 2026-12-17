/**
 * Tools → Teleprompter: the script full screen, scrolling at a steady speed
 * for reading to camera or into a microphone. Mirror flips it for a
 * beam-splitter prompter; the line across the screen is where to read.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { FaMinus, FaPause, FaPlay, FaPlus, FaTimes, FaUndo } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { prompterLines, prompterSpeakers } from '../utils/prompterScript';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import { singleKeyShortcutsOn, useAccessibilityStore } from '../stores/accessibilityStore';

interface Props {
  editor: Editor | null;
  onClose: () => void;
}

interface PrompterSettings {
  speed: number;
  size: number;
  mirror: boolean;
  spokenOnly: boolean;
}

const STORAGE_KEY = 'opendraft-teleprompter';
const DEFAULTS: PrompterSettings = { speed: 40, size: 48, mirror: false, spokenOnly: false };
const SPEED = { min: 5, max: 200, step: 5 };
const SIZE = { min: 24, max: 120, step: 4 };

const clamp = (n: number, { min, max }: { min: number; max: number }) => Math.min(max, Math.max(min, n));

function loadSettings(): PrompterSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<PrompterSettings>;
    return {
      speed: clamp(Number(saved.speed) || DEFAULTS.speed, SPEED),
      size: clamp(Number(saved.size) || DEFAULTS.size, SIZE),
      mirror: saved.mirror === true,
      spokenOnly: saved.spokenOnly === true,
    };
  } catch {
    return DEFAULTS;
  }
}

const TeleprompterView: React.FC<Props> = ({ editor, onClose }) => {
  const { t } = useTranslation(['tools', 'common', 'a11y']);
  const [settings, setSettings] = useState(loadSettings);
  const [speaker, setSpeaker] = useState('');
  const [playing, setPlaying] = useState(false);
  const singleKeys = useAccessibilityStore((s) => s.singleKeyShortcuts);
  const scroller = useRef<HTMLDivElement>(null);

  // What the script reads with pending suggestions left out, as the exports do.
  const doc = useMemo(() => (editor ? withoutSuggestionsJSON(editor.getJSON()) : { type: 'doc', content: [] }), [editor]);
  const speakers = useMemo(() => prompterSpeakers(doc), [doc]);
  const lines = useMemo(() => prompterLines(doc, { spokenOnly: settings.spokenOnly, speaker }), [doc, settings.spokenOnly, speaker]);

  const change = (patch: Partial<PrompterSettings>) => setSettings((s) => ({ ...s, ...patch }));
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* a private window keeps the defaults */ }
  }, [settings]);

  // scrollTop is whole pixels, so the position is kept fractionally here.
  useEffect(() => {
    const el = scroller.current;
    if (!playing || !el) return;
    let position = el.scrollTop;
    let shown = el.scrollTop;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      // Page Up/Down, the wheel or a drag moved it since the last frame:
      // carry on from there rather than jump back.
      if (Math.abs(el.scrollTop - shown) > 1) position = el.scrollTop;
      position += (settings.speed * (now - last)) / 1000;
      last = now;
      el.scrollTop = position;
      shown = el.scrollTop;
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) { setPlaying(false); return; }
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, settings.speed]);

  useEffect(() => { scroller.current?.focus({ preventScroll: true }); }, []);

  const restart = () => {
    setPlaying(false);
    if (scroller.current) scroller.current.scrollTop = 0;
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement;
    // Sliders, checkboxes and the speaker list keep their own keys, and a
    // focused button keeps Space and Enter.
    if (target.closest('input, select, textarea, [role="listbox"], [role="combobox"]')) return;
    if (target.closest('button') && (e.key === ' ' || e.key === 'Enter')) return;
    const page = (scroller.current?.clientHeight ?? 0) * 0.8;
    // Space, + and − are bare keys: Settings › Accessibility can turn them off (WCAG 2.1.4).
    if ((e.key === ' ' || e.key === '+' || e.key === '=' || e.key === '-') && !singleKeyShortcutsOn()) return;
    if (e.key === ' ') setPlaying((p) => !p);
    else if (e.key === 'ArrowUp') change({ speed: clamp(settings.speed + SPEED.step, SPEED) });
    else if (e.key === 'ArrowDown') change({ speed: clamp(settings.speed - SPEED.step, SPEED) });
    else if (e.key === '+' || e.key === '=') change({ size: clamp(settings.size + SIZE.step, SIZE) });
    else if (e.key === '-') change({ size: clamp(settings.size - SIZE.step, SIZE) });
    else if (e.key === 'PageDown') scroller.current?.scrollBy({ top: page });
    else if (e.key === 'PageUp') scroller.current?.scrollBy({ top: -page });
    else if (e.key === 'Home') restart();
    else return;
    e.preventDefault();
  };

  return (
    <ModalOverlay className="teleprompter" role="dialog" aria-modal="true" dialogLabel={t('teleprompter.title')}
      onKeyDown={onKeyDown} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {/* One box for everything: the modal treats the overlay's first child as
          the dialog and makes its siblings inert, so the scroller lives inside it. */}
      <div className="teleprompter-box">
      <div className="teleprompter-controls">
        <button type="button" className="teleprompter-btn" onClick={() => setPlaying((p) => !p)} aria-label={playing ? t('teleprompter.pause') : t('teleprompter.play')} title={playing ? t('teleprompter.pause') : t('teleprompter.play')}>
          {playing ? <FaPause /> : <FaPlay />}
        </button>
        <button type="button" className="teleprompter-btn" onClick={restart} aria-label={t('teleprompter.restart')} title={t('teleprompter.restart')}><FaUndo /></button>
        <label>
          {t('teleprompter.speed')}
          <input type="range" min={SPEED.min} max={SPEED.max} step={SPEED.step} value={settings.speed}
            aria-valuetext={t('a11y:timing.speedValue', { speed: settings.speed })} onChange={(e) => change({ speed: Number(e.target.value) })} />
        </label>
        <label>
          {t('teleprompter.size')}
          <input type="range" min={SIZE.min} max={SIZE.max} step={SIZE.step} value={settings.size} onChange={(e) => change({ size: Number(e.target.value) })} />
        </label>
        <label>
          <input type="checkbox" checked={settings.mirror} onChange={(e) => change({ mirror: e.target.checked })} />
          {t('teleprompter.mirror')}
        </label>
        <label>
          <input type="checkbox" checked={settings.spokenOnly} onChange={(e) => change({ spokenOnly: e.target.checked })} />
          {t('teleprompter.spokenOnly')}
        </label>
        {speakers.length > 0 && (
          <Select value={speaker} aria-label={t('teleprompter.speaker')} onChange={(e) => setSpeaker(e.target.value)}>
            <option value="">{t('teleprompter.everyone')}</option>
            {speakers.map((name) => <option key={name} value={name}>{name}</option>)}
          </Select>
        )}
        <button type="button" className="teleprompter-btn" onClick={() => change({ speed: clamp(settings.speed - SPEED.step, SPEED) })}
          disabled={settings.speed <= SPEED.min} aria-label={t('a11y:timing.slower')} title={t('a11y:timing.slower')}><FaMinus /></button>
        <button type="button" className="teleprompter-btn" onClick={() => change({ speed: clamp(settings.speed + SPEED.step, SPEED) })}
          disabled={settings.speed >= SPEED.max} aria-label={t('a11y:timing.faster')} title={t('a11y:timing.faster')}><FaPlus /></button>
        <span className="teleprompter-keys">{singleKeys ? t('teleprompter.keys') : t('a11y:timing.prompterKeysNoSingle')}</span>
        <button type="button" className="teleprompter-btn teleprompter-close" onClick={onClose} aria-label={t('common:close')} title={t('common:close')}><FaTimes /></button>
      </div>
      <div className="teleprompter-guide" aria-hidden="true" />
      <div ref={scroller} className="teleprompter-scroll" tabIndex={0} onClick={() => setPlaying((p) => !p)}>
        <div className={`teleprompter-text${settings.mirror ? ' mirrored' : ''}`} style={{ fontSize: settings.size }} dir="auto">
          {lines.length === 0
            ? <p className="teleprompter-line">{t('teleprompter.empty')}</p>
            : lines.map((line, i) => <p key={i} className={`teleprompter-line ${line.kind}`} dir="auto">{line.text}</p>)}
        </div>
      </div>
      </div>
    </ModalOverlay>
  );
};

export default TeleprompterView;
