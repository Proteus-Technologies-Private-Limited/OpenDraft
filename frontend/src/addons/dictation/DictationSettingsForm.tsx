import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PluginSettingsProps } from '../../plugins/registry';
import { formatNumber } from '../../i18n/format';
import { availableEngines, engineName, enginePrivacy, localCaptureProblem } from './capabilities';
import ShortcutField from '../../components/ShortcutField';
import { pushToTalkAvailable, shortcutTaken } from './pushToTalk';
import { availableModels, modelMiB, type SpeechModel } from './services/models';
import { PAUSE_MS, loadSettings, saveSettings, type Engine, type Pause } from './settings';
export default function DictationSettingsForm({ registerSave }: PluginSettingsProps) {
  const { t } = useTranslation('addons');
  const engines = availableEngines();
  const [settings, setSettings] = useState(() => {
    const saved = loadSettings();
    return { ...saved, engine: engines.includes(saved.engine) ? saved.engine : engines[0] ?? 'local' };
  });
  const [error, setError] = useState('');
  useEffect(() => {
    registerSave(() => {
      if (!availableEngines().includes(settings.engine)) { setError(t('dictation.settings.noEngine')); return false; }
      try { saveSettings(settings); return true; }
      catch (err) { setError(t('dictation.settings.saveFailed', { error: String(err) })); return false; }
    });
  }, [settings, registerSave, t]);
  const languages: Record<string, string> = {
    en: t('dictation.languages.en'), pl: t('dictation.languages.pl'), fr: t('dictation.languages.fr'),
    de: t('dictation.languages.de'), es: t('dictation.languages.es'), it: t('dictation.languages.it'),
    pt: t('dictation.languages.pt'), ja: t('dictation.languages.ja'),
  };
  return <div className="dictation-settings">
    <label style={{ display: 'block' }}>{t('dictation.settings.engine')} <select aria-label={t('dictation.settings.engine')} value={settings.engine} onChange={e => setSettings({ ...settings, engine: e.target.value as Engine })}>
      {engines.map(engine => <option key={engine} value={engine}>{engine !== 'local' ? t('dictation.settings.engineMayLeave', { name: engineName(engine) }) : engineName(engine)}</option>)}
    </select></label>
    {engines.length ? <p>{enginePrivacy(settings.engine)}</p> : <p role="alert">{localCaptureProblem() ?? t('dictation.settings.noEngineBrowser')}</p>}
    {settings.engine === 'local' && engines.includes('local') && <>
      <label style={{ display: 'block', marginTop: 12 }}>{t('dictation.model.label')} <select aria-label={t('dictation.model.label')} aria-describedby="dictation-model-hint" value={settings.model} onChange={e => setSettings({ ...settings, model: e.target.value as SpeechModel })}>
        {availableModels().map(model => <option key={model} value={model}>{t(`dictation.model.${model}`, { size: formatNumber(modelMiB(model)) })}</option>)}
      </select></label>
      <p id="dictation-model-hint">{t('dictation.model.hint')}</p>
    </>}
    <label style={{ display: 'block', marginTop: 12 }}>{t('dictation.settings.language')} <select aria-label={t('dictation.settings.language')} value={settings.language} onChange={e => setSettings({ ...settings, language: e.target.value })}>
      {Object.entries(languages).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
    </select></label>
    <label style={{ display: 'block', marginTop: 12 }}><input type="checkbox" checked={settings.commands} onChange={e => setSettings({ ...settings, commands: e.target.checked })} /> {t('dictation.settings.commands')}</label>
    <p>{t('dictation.settings.commandsHint')}</p>
    <label style={{ display: 'block', marginTop: 12 }}><input type="checkbox" checked={settings.fillers} onChange={e => setSettings({ ...settings, fillers: e.target.checked })} /> {t('dictation.settings.fillers')}</label>
    <p>{t('dictation.settings.fillersHint')}</p>
    {engines.length > 0 && pushToTalkAvailable() && <>
      <label htmlFor="dictation-push-to-talk" style={{ display: 'block', marginTop: 12 }}>{t('dictation.pushToTalk.label')}</label>
      <ShortcutField id="dictation-push-to-talk" value={settings.pushToTalk} onChange={pushToTalk => setSettings(s => ({ ...s, pushToTalk }))} />
      {shortcutTaken(settings.pushToTalk) && <p className="settings-hint settings-hint-warning" role="status">{t('dictation.pushToTalk.clash')}</p>}
      <p>{t('dictation.pushToTalk.hint')}</p>
    </>}
    {settings.engine === 'local' && engines.includes('local') && <>
      <label style={{ display: 'block', marginTop: 12 }}>{t('dictation.handsFree.pause')} <select aria-label={t('dictation.handsFree.pause')} value={settings.pause} onChange={e => setSettings({ ...settings, pause: e.target.value as Pause })}>
        {(Object.keys(PAUSE_MS) as Pause[]).map(pause => <option key={pause} value={pause}>{t(`dictation.handsFree.pauses.${pause}`, { seconds: formatNumber(PAUSE_MS[pause] / 1000) })}</option>)}
      </select></label>
      <p>{t('dictation.handsFree.pauseHint')}</p>
    </>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
