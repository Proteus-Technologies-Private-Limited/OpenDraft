import { describe, expect, it } from 'vitest';
import { applyAccessibility, contrastIsMore, DEFAULT_ACCESSIBILITY, parseAccessibility } from '../stores/accessibilityStore';
import { basicColor } from './colorNames';
import { sprintLeft } from './writingGoals';
import { voiceForLanguage } from '../services/tts/webSpeechEngine';

describe('accessibility preferences', () => {
  it('reads each field on its own, so one bad value keeps the rest', () => {
    expect(parseAccessibility(null)).toEqual(DEFAULT_ACCESSIBILITY);
    expect(parseAccessibility('not json')).toEqual(DEFAULT_ACCESSIBILITY);
    expect(parseAccessibility(JSON.stringify({ contrast: 'loud', textSpacing: true, singleKeyShortcuts: 'no', largeToolbarIcons: 1 })))
      .toEqual({ ...DEFAULT_ACCESSIBILITY, textSpacing: true });
    expect(parseAccessibility(JSON.stringify({ contrast: 'more', announceNavigation: false })))
      .toEqual({ ...DEFAULT_ACCESSIBILITY, contrast: 'more', announceNavigation: false });
    expect(parseAccessibility(JSON.stringify({ caretColor: 'red; x' }))).toEqual(DEFAULT_ACCESSIBILITY);
    expect(parseAccessibility(JSON.stringify({ caretColor: '#00AA33' })).caretColor).toBe('#00AA33');
  });

  it('follows the system contrast only when asked to', () => {
    expect(contrastIsMore('system', true)).toBe(true);
    expect(contrastIsMore('system', false)).toBe(false);
    expect(contrastIsMore('standard', true)).toBe(false);
    expect(contrastIsMore('more', false)).toBe(true);
  });

  it('puts the visual preferences on the root element', () => {
    const attrs: Record<string, string> = {};
    const vars: Record<string, string> = {};
    const root = {
      setAttribute: (k: string, v: string) => { attrs[k] = v; },
      style: {
        setProperty: (k: string, v: string | null) => { vars[k] = v ?? ''; },
        removeProperty: (k: string) => { const v = vars[k] ?? ''; delete vars[k]; return v; },
      },
    };
    applyAccessibility({ ...DEFAULT_ACCESSIBILITY, contrast: 'system', textSpacing: true, largeToolbarIcons: true, caretColor: '#e11d48' }, root, true);
    expect(attrs).toEqual({ 'data-contrast': 'more', 'data-text-spacing': 'on', 'data-large-icons': 'on', 'data-reading-font': 'script' });
    expect(vars).toEqual({ '--od-caret-color': '#e11d48' });
    // The default is standard, even when the system asks for more contrast.
    applyAccessibility(DEFAULT_ACCESSIBILITY, root, true);
    expect(attrs).toEqual({ 'data-contrast': 'standard', 'data-text-spacing': 'off', 'data-large-icons': 'off', 'data-reading-font': 'script' });
    expect(vars).toEqual({});
    applyAccessibility({ ...DEFAULT_ACCESSIBILITY, readingFont: 'opendyslexic' }, root, false);
    expect(attrs['data-reading-font']).toBe('opendyslexic');
  });

  it('keeps a reading font it knows, and the script font otherwise', () => {
    expect(parseAccessibility(JSON.stringify({ readingFont: 'atkinson' })).readingFont).toBe('atkinson');
    expect(parseAccessibility(JSON.stringify({ readingFont: 'Comic Sans' })).readingFont).toBe('script');
  });
});

describe('colour names', () => {
  it('names the app’s swatches as people would', () => {
    expect(basicColor('#8b5cf6')).toBe('violet');
    expect(basicColor('#4f46e5')).toBe('indigo');
    expect(basicColor('#2563eb')).toBe('blue');
    expect(basicColor('#059669')).toBe('green');
    expect(basicColor('#eab308')).toBe('yellow');
    expect(basicColor('#f97316')).toBe('orange');
    expect(basicColor('#ef4444')).toBe('red');
    expect(basicColor('#000000')).toBe('black');
    expect(basicColor('#ffffff')).toBe('white');
    expect(basicColor('#64748b')).toBe('grey');
    expect(basicColor('#0d9488')).toBe('teal');
    expect(basicColor('#f9a8d4')).toBe('pink');
    expect(basicColor('#7c4a1e')).toBe('brown');
  });

  it('refuses what is not a colour', () => {
    expect(basicColor('')).toBeNull();
    expect(basicColor('blue')).toBeNull();
    expect(basicColor(null)).toBeNull();
  });
});

describe('sprint time left', () => {
  it('holds still while paused', () => {
    const sprint = { endsAt: 10_000, durationMs: 10_000, words: 0, noBackspace: false };
    expect(sprintLeft(sprint, 4_000)).toBe(6_000);
    expect(sprintLeft({ ...sprint, pausedAt: 4_000 }, 9_000)).toBe(6_000);
    expect(sprintLeft(sprint, 12_000)).toBe(0);
  });
});

describe('a voice for a marked language', () => {
  const voices = [{ lang: 'en-US', name: 'A' }, { lang: 'fr-CA', name: 'B' }, { lang: 'fr-FR', name: 'C' }];
  it('keeps the cast voice when it speaks the language', () => {
    expect(voiceForLanguage(voices, voices[1], 'fr')).toBe(voices[1]);
  });
  it('prefers an exact match, then the same language, then the cast voice', () => {
    expect(voiceForLanguage(voices, voices[0], 'fr-FR')).toBe(voices[2]);
    expect(voiceForLanguage(voices, voices[0], 'fr')).toBe(voices[1]);
    expect(voiceForLanguage(voices, voices[0], 'ja')).toBe(voices[0]);
    expect(voiceForLanguage(voices, voices[0], null)).toBe(voices[0]);
  });
});

describe('more time between lines and in sprints', () => {
  it('keeps the Table Read pause between lines within bounds', async () => {
    const { loadVoiceSettings } = await import('../stores/voiceSettingsStore');
    expect(loadVoiceSettings(JSON.stringify({ options: { lineGap: 3 } })).options.lineGap).toBe(3);
    expect(loadVoiceSettings(JSON.stringify({ options: { lineGap: 99 } })).options.lineGap).toBe(10);
    expect(loadVoiceSettings(JSON.stringify({ options: { lineGap: 'x' } })).options.lineGap).toBe(0);
    expect(loadVoiceSettings(null).options.lineGap).toBe(0);
  });

  it('pauses, resumes and extends a sprint without losing time', async () => {
    const { useWritingGoalsStore } = await import('../stores/writingGoalsStore');
    const store = useWritingGoalsStore.getState();
    store.startSprint(10, false, 0);
    useWritingGoalsStore.getState().pauseSprint(60_000);
    useWritingGoalsStore.getState().resumeSprint(300_000);
    let sprint = useWritingGoalsStore.getState().sprint!;
    expect(sprint.pausedAt).toBeUndefined();
    expect(sprint.endsAt).toBe(600_000 + 240_000);
    useWritingGoalsStore.getState().extendSprint(5);
    sprint = useWritingGoalsStore.getState().sprint!;
    expect(sprint.endsAt).toBe(840_000 + 300_000);
    expect(sprint.durationMs).toBe(900_000);
    useWritingGoalsStore.getState().endSprint();
  });

  it('moves a sprint with breaks on to its break, and ends after the last sprint', async () => {
    const { useWritingGoalsStore } = await import('../stores/writingGoalsStore');
    const store = useWritingGoalsStore.getState();
    store.startSprint(10, false, 0, { minutes: 5, rounds: 2 });
    expect(store.advanceSprint(600_000)).toMatchObject({ endsAt: 900_000, rounds: { round: 2, of: 2, onBreak: true } });
    expect(store.advanceSprint(900_000)).toMatchObject({ endsAt: 1_500_000, rounds: { round: 2, onBreak: false } });
    expect(store.advanceSprint(1_500_000)).toBeNull();
    expect(useWritingGoalsStore.getState().sprint).toBeNull();
    store.startSprint(10, false, 0, { minutes: 0, rounds: 4 });
    expect(useWritingGoalsStore.getState().sprint!.rounds).toBeUndefined();
    store.endSprint();
  });
});

describe('reading fonts', () => {
  it('ships every face the stylesheet asks for', async () => {
    const { readFileSync, existsSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const css = readFileSync(resolve(__dirname, '../styles/screenplay.css'), 'utf8');
    const files = [...css.matchAll(/url\('\/fonts\/((?:atkinson-hyperlegible-mono|OpenDyslexicMono)[^']+)'\)/g)].map((m) => m[1]);
    expect(files.length).toBe(9);
    for (const file of files) expect(existsSync(resolve(__dirname, '../../public/fonts', file)), file).toBe(true);
  });
});
