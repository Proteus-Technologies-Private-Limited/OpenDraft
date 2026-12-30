/**
 * Table Read preferences (issue #131): which voices read the script, and how.
 *
 * Kept per device in localStorage, not in the script. Voice providers and
 * their keys belong to the writer's machine or browser, not to a document that
 * may be shared; per-character voices are the exception and live on the
 * character profile, so they travel with the script.
 *
 * API keys never leave the browser except in requests to the provider the
 * writer configured — OpenDraft's own servers never see them.
 */
import { create } from 'zustand';
import type { CharacterVoice } from './editorStore';

export type AiProviderId = 'kokoro' | 'gemini' | 'openai' | 'elevenlabs' | 'azure' | 'openai-compatible';

export interface AiProviderInfo {
  id: AiProviderId;
  label: string;
  /** Placeholder for the key field; '' = this provider takes no key. */
  keyHint: string;
  keyUrl?: string;
  /** Runs on this device: the script is never sent anywhere. */
  local?: boolean;
  /** A key is optional (a self-hosted server may not ask for one). */
  keyOptional?: boolean;
  /** One line on cost, shown under the provider list. */
  cost: string;
}

// i18n-ignore-start: English defaults. VoiceProviderSettings looks the shown label, cost and key hint up by provider id.
export const AI_PROVIDERS: AiProviderInfo[] = [
  {
    id: 'kokoro', label: 'Kokoro — free, runs on this device', keyHint: '', local: true,
    cost: 'Free, with no account. English voices only.',
  },
  {
    id: 'gemini', label: 'Google Gemini', keyHint: 'Gemini API key', keyUrl: 'https://aistudio.google.com/apikey',
    cost: 'Free tier with a Google account (with daily limits); paid tier billed by Google.',
  },
  {
    id: 'openai', label: 'OpenAI', keyHint: 'sk-…', keyUrl: 'https://platform.openai.com/api-keys',
    cost: 'Paid, billed by OpenAI.',
  },
  {
    id: 'elevenlabs', label: 'ElevenLabs', keyHint: 'xi-api-key', keyUrl: 'https://elevenlabs.io/app/settings/api-keys',
    cost: 'Small free allowance each month; paid plans beyond it.',
  },
  {
    id: 'azure', label: 'Microsoft Azure Speech', keyHint: 'Speech resource key', keyUrl: 'https://portal.azure.com/#create/Microsoft.CognitiveServicesSpeechServices',
    cost: 'Free tier of 500,000 characters a month; paid beyond it.',
  },
  {
    id: 'openai-compatible', label: 'OpenAI-compatible server', keyHint: 'Optional', keyOptional: true,
    cost: 'Whatever your server costs — free when it runs on your own machine.',
  },
];
// i18n-ignore-end

/** Realtime models. OpenAI's text-to-speech models (tts-1, gpt-4o-mini-tts …) shut down on January 6, 2027. */
export const OPENAI_MODELS = ['gpt-realtime-2.1-mini', 'gpt-realtime-2.1'] as const;
export const ELEVENLABS_MODELS = ['eleven_multilingual_v2', 'eleven_v4', 'eleven_v3', 'eleven_flash_v2_5', 'eleven_turbo_v2_5'] as const;
export const GEMINI_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'] as const;

/** Which engine family reads the script on a platform that offers both. */
export type EnginePreference = 'system' | 'ai';

/** Run Lines: how the rehearsed character's lines are shown while rehearsing. */
export type RehearsalMask = 'show' | 'initials' | 'hidden';
export const REHEARSAL_MASKS: readonly RehearsalMask[] = ['show', 'initials', 'hidden'];

export interface TableReadOptions {
  readSceneHeadings: boolean;
  readAction: boolean;
  readParentheticals: boolean;
  /** Voices that cannot act change speed, pitch and loudness for "(whispering)", "(angry)" … */
  adjustForDirections: boolean;
  readTransitions: boolean;
  /** Say the character's name before each speech, as a narrator would. */
  announceCharacters: boolean;
  /** Scroll the script to keep the line being read on screen. */
  followScript: boolean;
  /** 0.5–2; 1 is each engine's normal speed. */
  rate: number;
  /** Run Lines: how the rehearsed character's lines are shown. */
  rehearsalMask: RehearsalMask;
  /** Run Lines: move on by itself once the line has been said, by listening to the microphone. */
  rehearsalListen: boolean;
  /**
   * Extra seconds of silence after each line, for a listener who needs more
   * time between lines (WCAG 2.2.1). 0 keeps the natural pauses.
   */
  lineGap: number;
}

/** The pauses offered between lines, in seconds. */
export const LINE_GAPS = [0, 1, 2, 3, 5] as const;

/**
 * A voice on a speech server of the writer's own, saved under a name with the
 * settings it is read with, to give to a character in the cast.
 */
export interface VoicePreset {
  /**
   * What a character's voice refers to, as `preset:<id>`. Made from the first
   * name (presetIdFor), so a preset with the same name on another computer
   * reads the same characters, and renaming one keeps its characters.
   */
  id: string;
  name: string;
  /** Up to and including /v1. */
  baseUrl: string;
  key: string;
  model: string;
  voice: string;
  /** The server's own speed setting; the Table Read slider comes on top. */
  speed: number;
  /** Anything else the server takes, sent with every line ("exaggeration": 0.7). */
  extra: Record<string, unknown>;
}

export const PRESET_PREFIX = 'preset:';
/** What OpenAI's speech API accepts, and the servers that copy it. */
export const PRESET_SPEED = { min: 0.25, max: 4 } as const;

export interface VoiceSettingsState {
  enginePreference: EnginePreference;
  /**
   * The writer has picked a voice source. Only consulted in a browser, where
   * Table Read asks before it reads anything; the app starts on the device's
   * voices without asking.
   */
  engineChosen: boolean;
  aiProvider: AiProviderId | '';
  apiKeys: Partial<Record<AiProviderId, string>>;
  openaiModel: string;
  elevenlabsModel: string;
  geminiModel: string;
  /** Azure region of the Speech resource, e.g. 'eastus'. */
  azureRegion: string;
  /** Base URL of an OpenAI-compatible speech server, up to and including /v1. */
  compatibleBaseUrl: string;
  compatibleModel: string;
  /** Voices to offer when the compatible server cannot list its own. */
  compatibleVoices: string;
  /** Offered beside the voices of whichever AI provider is chosen. */
  voicePresets: VoicePreset[];
  /** The voice for scene headings, action and transitions. */
  narratorVoice: CharacterVoice;
  options: TableReadOptions;

  setEnginePreference: (p: EnginePreference) => void;
  setAiProvider: (p: AiProviderId | '') => void;
  setApiKey: (p: AiProviderId, key: string) => void;
  setOpenaiModel: (m: string) => void;
  setElevenlabsModel: (m: string) => void;
  setGeminiModel: (m: string) => void;
  setAzureRegion: (r: string) => void;
  setCompatibleBaseUrl: (url: string) => void;
  setCompatibleModel: (m: string) => void;
  setCompatibleVoices: (v: string) => void;
  /** Add a preset, or replace the one with its id. */
  saveVoicePreset: (preset: VoicePreset) => void;
  removeVoicePreset: (id: string) => void;
  setNarratorVoice: (slot: keyof CharacterVoice, id: string | undefined) => void;
  setOptions: (patch: Partial<TableReadOptions>) => void;
}

const STORAGE_KEY = 'opendraft:tableRead';

export const DEFAULT_TABLE_READ_OPTIONS: TableReadOptions = {
  readSceneHeadings: true,
  readAction: true,
  readParentheticals: false,
  adjustForDirections: false,
  readTransitions: true,
  announceCharacters: false,
  followScript: true,
  rate: 1,
  rehearsalMask: 'initials',
  rehearsalListen: false,
  lineGap: 0,
};

type Persisted = Omit<VoiceSettingsState,
  | 'setEnginePreference' | 'setAiProvider' | 'setApiKey' | 'setOpenaiModel'
  | 'setElevenlabsModel' | 'setGeminiModel' | 'setAzureRegion' | 'setCompatibleBaseUrl' | 'setCompatibleModel'
  | 'setCompatibleVoices' | 'saveVoicePreset' | 'removeVoicePreset' | 'setNarratorVoice' | 'setOptions'>;

const DEFAULTS: Persisted = {
  enginePreference: 'system',
  engineChosen: false,
  aiProvider: '',
  apiKeys: {},
  openaiModel: OPENAI_MODELS[0],
  elevenlabsModel: ELEVENLABS_MODELS[0],
  geminiModel: GEMINI_MODELS[0],
  azureRegion: '',
  compatibleBaseUrl: 'http://localhost:8880/v1',
  compatibleModel: 'kokoro',
  compatibleVoices: '',
  voicePresets: [],
  narratorVoice: {},
  options: DEFAULT_TABLE_READ_OPTIONS,
};

function clampGap(gap: unknown): number {
  const n = typeof gap === 'number' && Number.isFinite(gap) ? gap : 0;
  return Math.min(10, Math.max(0, n));
}

function clampRate(rate: unknown): number {
  const n = typeof rate === 'number' && Number.isFinite(rate) ? rate : 1;
  return Math.min(2, Math.max(0.5, n));
}

function clampSpeed(speed: unknown): number {
  const n = typeof speed === 'number' && Number.isFinite(speed) ? speed : 1;
  return Math.min(PRESET_SPEED.max, Math.max(PRESET_SPEED.min, n));
}

/** The id for a new preset called `name`, free among `taken`. */
export function presetIdFor(name: string, taken: string[]): string {
  // ":" and "." are left out because a voice picker cuts an unknown voice's id there to show it.
  const base = name.normalize('NFC').toLowerCase().replace(/[\s:.]+/g, ' ').trim() || 'voice';
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base} ${n}`;
  return id;
}

/** The stored presets, without any that could not be read with or whose id is taken. */
function loadPresets(raw: unknown): VoicePreset[] {
  if (!Array.isArray(raw)) return [];
  const out: VoicePreset[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const text = (k: string) => (typeof r[k] === 'string' ? (r[k] as string) : '');
    if (!text('id') || !text('baseUrl') || !text('voice') || out.some((p) => p.id === r.id)) continue;
    out.push({
      id: text('id'),
      name: text('name') || text('id'),
      baseUrl: text('baseUrl'),
      key: text('key'),
      model: text('model'),
      voice: text('voice'),
      speed: clampSpeed(r.speed),
      extra: r.extra && typeof r.extra === 'object' && !Array.isArray(r.extra) ? (r.extra as Record<string, unknown>) : {},
    });
  }
  return out;
}

/** Read the stored settings, falling back field by field so one bad value cannot wipe the rest. */
export function loadVoiceSettings(raw: string | null): Persisted {
  if (!raw) return { ...DEFAULTS };
  let parsed: Record<string, unknown>;
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object') return { ...DEFAULTS };
    parsed = value as Record<string, unknown>;
  } catch {
    return { ...DEFAULTS };
  }
  const str = (k: keyof Persisted, fallback: string) =>
    typeof parsed[k] === 'string' ? (parsed[k] as string) : fallback;
  const providers = AI_PROVIDERS.map((p) => p.id) as string[];
  const provider = str('aiProvider', '');
  const keys: Partial<Record<AiProviderId, string>> = {};
  if (parsed.apiKeys && typeof parsed.apiKeys === 'object') {
    for (const [k, v] of Object.entries(parsed.apiKeys as Record<string, unknown>)) {
      if (providers.includes(k) && typeof v === 'string') keys[k as AiProviderId] = v;
    }
  }
  const narrator: CharacterVoice = {};
  if (parsed.narratorVoice && typeof parsed.narratorVoice === 'object') {
    const nv = parsed.narratorVoice as Record<string, unknown>;
    if (typeof nv.system === 'string') narrator.system = nv.system;
    if (typeof nv.ai === 'string') narrator.ai = nv.ai;
  }
  const opts = { ...DEFAULT_TABLE_READ_OPTIONS };
  if (parsed.options && typeof parsed.options === 'object') {
    const o = parsed.options as Record<string, unknown>;
    for (const k of Object.keys(DEFAULT_TABLE_READ_OPTIONS) as (keyof TableReadOptions)[]) {
      if (k === 'rate' || k === 'rehearsalMask' || k === 'lineGap') continue;
      if (typeof o[k] === 'boolean') (opts as Record<string, unknown>)[k] = o[k];
    }
    opts.rate = clampRate(o.rate);
    opts.lineGap = clampGap(o.lineGap);
    if (REHEARSAL_MASKS.includes(o.rehearsalMask as RehearsalMask)) opts.rehearsalMask = o.rehearsalMask as RehearsalMask;
  }
  return {
    enginePreference: parsed.enginePreference === 'ai' ? 'ai' : 'system',
    engineChosen: parsed.engineChosen === true,
    aiProvider: providers.includes(provider) ? (provider as AiProviderId) : '',
    apiKeys: keys,
    // A model saved before OpenAI retired it moves to the one that replaced it.
    openaiModel: (OPENAI_MODELS as readonly string[]).includes(str('openaiModel', '')) ? str('openaiModel', '') : DEFAULTS.openaiModel,
    elevenlabsModel: str('elevenlabsModel', DEFAULTS.elevenlabsModel),
    geminiModel: str('geminiModel', DEFAULTS.geminiModel),
    azureRegion: str('azureRegion', ''),
    compatibleBaseUrl: str('compatibleBaseUrl', DEFAULTS.compatibleBaseUrl),
    compatibleModel: str('compatibleModel', DEFAULTS.compatibleModel),
    compatibleVoices: str('compatibleVoices', ''),
    voicePresets: loadPresets(parsed.voicePresets),
    narratorVoice: narrator,
    options: opts,
  };
}

function initial(): Persisted {
  try {
    return loadVoiceSettings(localStorage.getItem(STORAGE_KEY));
  } catch {
    return { ...DEFAULTS };
  }
}

function persist(state: VoiceSettingsState) {
  const out: Persisted = {
    enginePreference: state.enginePreference,
    engineChosen: state.engineChosen,
    aiProvider: state.aiProvider,
    apiKeys: state.apiKeys,
    openaiModel: state.openaiModel,
    elevenlabsModel: state.elevenlabsModel,
    geminiModel: state.geminiModel,
    azureRegion: state.azureRegion,
    compatibleBaseUrl: state.compatibleBaseUrl,
    compatibleModel: state.compatibleModel,
    compatibleVoices: state.compatibleVoices,
    voicePresets: state.voicePresets,
    narratorVoice: state.narratorVoice,
    options: state.options,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(out));
  } catch (err) {
    console.warn('[tableRead] could not save voice settings:', err);
  }
}

export const useVoiceSettingsStore = create<VoiceSettingsState>((set, get) => {
  const update = (patch: Partial<Persisted>) => {
    set(patch);
    persist(get());
  };
  return {
    ...initial(),
    setEnginePreference: (p) => update({ enginePreference: p, engineChosen: true }),
    setAiProvider: (p) => update({ aiProvider: p }),
    setApiKey: (p, key) => update({ apiKeys: { ...get().apiKeys, [p]: key.trim() } }),
    setOpenaiModel: (m) => update({ openaiModel: m }),
    setElevenlabsModel: (m) => update({ elevenlabsModel: m }),
    setGeminiModel: (m) => update({ geminiModel: m }),
    // Accepts "East US" or "eastus"; Azure's endpoints use the bare form.
    setAzureRegion: (r) => update({ azureRegion: r.trim().toLowerCase().replace(/\s+/g, '') }),
    // Kept as typed: this runs on every keystroke, and dropping a trailing "/"
    // here ate each slash of "http://…/v1" as it was typed. The engine drops
    // the trailing slash where it builds a request.
    setCompatibleBaseUrl: (url) => update({ compatibleBaseUrl: url.trim() }),
    setCompatibleModel: (m) => update({ compatibleModel: m.trim() }),
    setCompatibleVoices: (v) => update({ compatibleVoices: v }),
    saveVoicePreset: (preset) => {
      const list = get().voicePresets;
      update({
        voicePresets: list.some((p) => p.id === preset.id)
          ? list.map((p) => (p.id === preset.id ? preset : p))
          : [...list, preset],
      });
    },
    removeVoicePreset: (id) => update({ voicePresets: get().voicePresets.filter((p) => p.id !== id) }),
    setNarratorVoice: (slot, id) => {
      const next = { ...get().narratorVoice };
      if (id) next[slot] = id;
      else delete next[slot];
      update({ narratorVoice: next });
    },
    setOptions: (patch) => {
      const merged = { ...get().options, ...patch };
      merged.rate = clampRate(merged.rate);
      update({ options: merged });
    },
  };
});

/** True when the configured AI provider has what it needs to make a request. */
export function isAiProviderConfigured(
  s: Pick<VoiceSettingsState, 'aiProvider' | 'apiKeys' | 'compatibleBaseUrl'> & Partial<Pick<VoiceSettingsState, 'azureRegion'>>,
): boolean {
  if (!s.aiProvider) return false;
  if (s.aiProvider === 'kokoro') return true;
  if (s.aiProvider === 'openai-compatible') return /^https?:\/\//i.test(s.compatibleBaseUrl);
  if (s.aiProvider === 'azure') return !!s.apiKeys.azure && !!s.azureRegion;
  return !!s.apiKeys[s.aiProvider];
}

/** Whether the provider sends the script's text off this device. */
export function providerIsRemote(id: AiProviderId | ''): boolean {
  return !!id && !AI_PROVIDERS.find((p) => p.id === id)?.local;
}

/** Whether any of these voices is a preset set up on this device. */
export function usesVoicePreset(presets: VoicePreset[], voiceIds: (string | null | undefined)[]): boolean {
  return presets.some((p) => voiceIds.includes(PRESET_PREFIX + p.id));
}
