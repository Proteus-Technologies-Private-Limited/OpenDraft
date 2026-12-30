/**
 * Who else the script's text is sent to when it is read aloud here, for the
 * confidentiality notices: the chosen provider, and the writer's own speech
 * server when a voice preset has been given to the narrator or a character.
 */
import { useTranslation } from 'react-i18next';
import { useEditorStore } from '../stores/editorStore';
import { AI_PROVIDERS, isAiProviderConfigured, providerIsRemote, usesVoicePreset, useVoiceSettingsStore } from '../stores/voiceSettingsStore';
import { activeEngineKind } from '../services/tts/engines';

export function useRemoteVoices(): string | null {
  const { t, i18n } = useTranslation('tools');
  const s = useVoiceSettingsStore();
  const profiles = useEditorStore((e) => e.characterProfiles);
  if (activeEngineKind(s) !== 'ai') return null;
  const names: string[] = [];
  const ownServer = s.aiProvider === 'openai-compatible';
  if (providerIsRemote(s.aiProvider) && !ownServer) {
    names.push(AI_PROVIDERS.find((p) => p.id === s.aiProvider)?.label ?? t('tableRead.theProvider'));
  }
  const presetCast = isAiProviderConfigured(s)
    && usesVoicePreset(s.voicePresets, [s.narratorVoice.ai, ...profiles.map((p) => p.voice?.ai)]);
  if (ownServer || presetCast) names.push(t('tableRead.yourSpeechServer'));
  return names.length ? new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(names) : null;
}
