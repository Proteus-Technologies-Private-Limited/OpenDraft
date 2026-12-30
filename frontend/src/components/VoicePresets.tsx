/**
 * Voice presets for Table Read: a voice on a speech server of the writer's
 * own, saved under a name with its address and settings. Every preset is
 * offered in the cast beside the chosen provider's voices, so one read can mix
 * servers and a character keeps the exact voice that was tuned for them.
 */
import React, { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PRESET_PREFIX, PRESET_SPEED, presetIdFor, useVoiceSettingsStore, type VoicePreset } from '../stores/voiceSettingsStore';
import { AiEngine, listServerVoices, primeAudioPlayback } from '../services/tts/aiEngine';
import { confirmAction } from '../utils/confirmAction';
import Select from './Select';

/** Where common servers answer when they are started as their own instructions say. */
const SERVERS: { name: string; baseUrl: string; model: string; extra?: Record<string, unknown> }[] = [
  { name: 'Kokoro-FastAPI', baseUrl: 'http://localhost:8880/v1', model: 'kokoro' },
  { name: 'VoiceStudio', baseUrl: 'http://localhost:3900/v1', model: 'tts-1' },
  { name: 'Chatterbox TTS API', baseUrl: 'http://localhost:4123/v1', model: 'tts-1', extra: { exaggeration: 0.5, cfg_weight: 0.5, temperature: 0.8 } },
];

/** A preset as it is typed: numbers and extra settings are still text. */
interface Draft extends Omit<VoicePreset, 'speed' | 'extra'> {
  speed: string;
  extra: string;
}

const extraText = (extra: Record<string, unknown> | undefined) =>
  (extra && Object.keys(extra).length ? JSON.stringify(extra, null, 2) : '');

function isWebAddress(text: string): boolean {
  try {
    return /^https?:$/.test(new URL(text).protocol);
  } catch {
    return false;
  }
}

const VoicePresets: React.FC<{
  /** What the test says. */
  sample: string;
  /** The engine in use was built with the old presets. */
  onChanged: () => void;
}> = ({ sample, onChanged }) => {
  const { t } = useTranslation(['settings', 'common']);
  const s = useVoiceSettingsStore();
  const uid = useId();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [listed, setListed] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState<'test' | 'list' | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  // An answer that arrives after the form has moved on belongs to another preset.
  const asked = useRef(0);

  const edit = (next: Draft | null) => {
    asked.current++;
    setDraft(next);
    setListed([]);
    setBusy(null);
    setMessage(null);
  };
  const set = (patch: Partial<Draft>) => {
    setDraft((d) => d && { ...d, ...patch });
    // Another server has other voices.
    if ('baseUrl' in patch || 'key' in patch) {
      asked.current++;
      setBusy(null);
      setListed([]);
    }
    setMessage(null);
  };

  const add = () => edit({
    id: '', name: '', baseUrl: s.compatibleBaseUrl, key: s.apiKeys['openai-compatible'] ?? '',
    model: s.compatibleModel, voice: '', speed: '1', extra: '',
  });

  const startFrom = (name: string) => {
    const server = SERVERS.find((x) => x.name === name);
    if (server) set({ baseUrl: server.baseUrl, key: '', model: server.model, voice: '', extra: extraText(server.extra) });
  };

  /** The draft as a preset, or what is still wrong with it. */
  const read = (d: Draft): VoicePreset | string => {
    const name = d.name.trim();
    const baseUrl = d.baseUrl.trim();
    const voice = d.voice.trim();
    const speed = Number(d.speed);
    if (!name) return t('voice.presets.needName');
    if (!isWebAddress(baseUrl)) return t('voice.presets.needAddress');
    if (!voice) return t('voice.presets.needVoice');
    if (!d.speed.trim() || !(speed >= PRESET_SPEED.min && speed <= PRESET_SPEED.max)) return t('voice.presets.needSpeed', PRESET_SPEED);
    let extra: unknown = {};
    try {
      if (d.extra.trim()) extra = JSON.parse(d.extra);
    } catch {
      extra = null;
    }
    if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return t('voice.presets.needExtra');
    return {
      id: d.id || presetIdFor(name, s.voicePresets.map((p) => p.id)),
      name, baseUrl, key: d.key.trim(), model: d.model.trim(), voice, speed,
      extra: extra as Record<string, unknown>,
    };
  };

  const save = () => {
    if (!draft) return;
    const preset = read(draft);
    if (typeof preset === 'string') {
      setMessage({ ok: false, text: preset });
      return;
    }
    s.saveVoicePreset(preset);
    onChanged();
    edit(null);
  };

  /** Run one request for the form, and show how it ended unless the form has changed since. */
  const ask = async (kind: 'test' | 'list', job: () => Promise<{ ok: boolean; text: string } | null>) => {
    const mine = ++asked.current;
    setBusy(kind);
    setMessage(null);
    let result: { ok: boolean; text: string } | null;
    try {
      result = await job();
    } catch (err) {
      console.warn('[tableRead] voice preset request failed:', err);
      result = { ok: false, text: err instanceof Error ? err.message : String(err) };
    }
    if (mine !== asked.current) return;
    setBusy(null);
    setMessage(result);
  };

  const test = () => {
    if (!draft) return;
    const preset = read(draft);
    if (typeof preset === 'string') {
      setMessage({ ok: false, text: preset });
      return;
    }
    // Inside the click, so Safari allows the audio later.
    primeAudioPlayback();
    void ask('test', async () => {
      const engine = new AiEngine({ ...s, voicePresets: [preset] });
      await engine.speak(sample, { voiceId: PRESET_PREFIX + preset.id, rate: 1, pitch: 1, signal: new AbortController().signal });
      return { ok: true, text: t('voice.presets.testOk') };
    });
  };

  const list = () => {
    if (!draft) return;
    const { baseUrl, key } = draft;
    const mine = asked.current + 1;
    void ask('list', async () => {
      const voices = await listServerVoices({ baseUrl, key: key.trim() });
      if (!voices.length) return { ok: false, text: t('voice.presets.noList') };
      if (mine === asked.current) {
        setListed(voices);
        setDraft((d) => d && { ...d, voice: d.voice || voices[0].id });
      }
      return null;
    });
  };

  const remove = async (preset: VoicePreset) => {
    if (!(await confirmAction(t('voice.presets.confirmRemove', { name: preset.name })))) return;
    s.removeVoicePreset(preset.id);
    onChanged();
  };

  const field = (name: string) => `${uid}-${name}`;

  return (
    <section className="voice-presets" aria-labelledby={field('title')}>
      <div className="voice-presets-title" id={field('title')}>{t('voice.presets.title')}</div>
      <div className="settings-hint">{t('voice.presets.hint')}</div>

      {s.voicePresets.length > 0 && (
        <ul className="voice-presets-list">
          {s.voicePresets.map((p) => (
            <li key={p.id}>
              <span className="voice-presets-name">{p.name}</span>
              <span className="voice-presets-detail" dir="ltr">{p.voice} · {p.baseUrl}</span>
              <button
                type="button"
                aria-label={t('voice.presets.editNamed', { name: p.name })}
                onClick={() => edit({ ...p, speed: String(p.speed), extra: extraText(p.extra) })}
              >
                {t('common:edit')}
              </button>
              <button type="button" aria-label={t('voice.presets.removeNamed', { name: p.name })} disabled={draft?.id === p.id} onClick={() => void remove(p)}>
                {t('common:remove')}
              </button>
            </li>
          ))}
        </ul>
      )}

      {!draft && <button type="button" onClick={add}>{t('voice.presets.add')}</button>}

      {draft && (
        // Keyed, so moving from one preset to another starts the form afresh.
        <div className="voice-presets-form" key={draft.id}>
          {!draft.id && (
            <div className="settings-row">
              <label htmlFor={field('from')}>{t('voice.presets.startFrom')}</label>
              <Select id={field('from')} value={SERVERS.find((x) => x.baseUrl === draft.baseUrl)?.name ?? ''} onChange={(e) => startFrom(e.target.value)}>
                <option value="">{t('voice.presets.otherServer')}</option>
                {SERVERS.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
              </Select>
            </div>
          )}
          <div className="settings-row">
            <label htmlFor={field('name')}>{t('common:name')}</label>
            <input id={field('name')} type="text" autoFocus value={draft.name} placeholder={t('voice.presets.namePlaceholder')} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div className="settings-row">
            <label htmlFor={field('url')}>{t('voice.serverAddress')}</label>
            <input id={field('url')} type="url" spellCheck={false} value={draft.baseUrl} onChange={(e) => set({ baseUrl: e.target.value })} />
          </div>
          <div className="settings-row">
            <label htmlFor={field('key')}>{t('voice.apiKeyOptional')}</label>
            <input id={field('key')} type="password" autoComplete="off" spellCheck={false} value={draft.key} onChange={(e) => set({ key: e.target.value })} />
          </div>
          <div className="settings-row">
            <label htmlFor={field('model')}>{t('voice.model')}</label>
            <input id={field('model')} type="text" spellCheck={false} value={draft.model} onChange={(e) => set({ model: e.target.value })} />
          </div>
          <div className="settings-row">
            <label htmlFor={field('voice')}>{t('voicePicker.voice')}</label>
            <div className="voice-provider-key-row">
              {listed.length ? (
                <Select id={field('voice')} value={draft.voice} onChange={(e) => set({ voice: e.target.value })}>
                  {!listed.some((v) => v.id === draft.voice) && <option value={draft.voice}>{draft.voice}</option>}
                  {listed.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                </Select>
              ) : (
                <input id={field('voice')} type="text" spellCheck={false} value={draft.voice} onChange={(e) => set({ voice: e.target.value })} />
              )}
              <button type="button" onClick={list} disabled={busy !== null}>
                {busy === 'list' ? t('common:loading') : t('voice.presets.list')}
              </button>
            </div>
          </div>
          <div className="settings-row">
            <label htmlFor={field('speed')}>{t('voice.presets.speed')}</label>
            <input id={field('speed')} type="number" min={PRESET_SPEED.min} max={PRESET_SPEED.max} step={0.05} value={draft.speed} onChange={(e) => set({ speed: e.target.value })} />
          </div>
          <div className="settings-row">
            <label htmlFor={field('extra')}>{t('voice.presets.extra')}</label>
            <textarea id={field('extra')} rows={5} dir="ltr" spellCheck={false} value={draft.extra} placeholder='{ "temperature": 0.8 }' /* i18n-ignore: JSON */ onChange={(e) => set({ extra: e.target.value })} />
            <div className="settings-hint">{t('voice.presets.extraHint')}</div>
          </div>
          <div className="settings-row voice-provider-test">
            <button type="button" onClick={save}>{t('common:save')}</button>
            <button type="button" onClick={test} disabled={busy !== null}>{busy === 'test' ? t('voice.testing') : t('voice.test')}</button>
            <button type="button" onClick={() => edit(null)}>{t('common:cancel')}</button>
            {message && <span className={message.ok ? 'voice-provider-ok' : 'voice-provider-error'} role="status">{message.text}</span>}
          </div>
        </div>
      )}
    </section>
  );
};

export default VoicePresets;
