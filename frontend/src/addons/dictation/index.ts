import { createElement } from 'react';
import { FaMicrophone } from 'react-icons/fa';
import type { OpenDraftPlugin } from '../../plugins/registry';
import { PLUGIN_PANEL_OPEN_EVENT } from '../../components/PluginPanelTabs';
import { t } from '../../i18n';
import { hidesOtherMobilePlatforms } from '../../services/platform';
import DictationPanel from './panel';
import DictateButton from './DictateButton';
import WriteOutButton from './WriteOutButton';
import PushToTalkKey from './PushToTalkKey';
import HandsFreeStatus from './HandsFreeStatus';
import DictationSettingsForm from './DictationSettingsForm';
import { forgetSettings } from './settings';
import { stopDictation } from './lifecycle';
import { disposeLocalRecognition } from './services/local';
const dictation: OpenDraftPlugin = {
  id: 'dictation', version: '1.0.0', optIn: true,
  // Getters, so the text is looked up when it is shown and follows the interface language.
  get name() { return t('addons:dictation.plugin.name'); },
  get description() { return t('addons:dictation.plugin.description'); },
  // iOS and macOS get wording without Android in it — App Review rejects an
  // Apple build that names another mobile platform (guideline 2.3.10).
  get privacy() {
    return hidesOtherMobilePlatforms()
      ? t('addons:dictation.plugin.privacyApple')
      : t('addons:dictation.plugin.privacy');
  },
  settings: DictationSettingsForm,
  onDeactivate: ({ forgetSettings: forget }) => {
    stopDictation(); disposeLocalRecognition();
    if (forget) forgetSettings();
  },
  panels: [{ id: 'dictation-panel', slot: 'right-sidebar', get label() { return t('addons:dictation.plugin.name'); }, component: DictationPanel }, {
    // Mounted while a script is open, which is when the key should work.
    id: 'dictation-push-to-talk', slot: 'status-bar', get label() { return t('addons:dictation.pushToTalk.label'); }, component: PushToTalkKey,
  }, {
    id: 'dictation-hands-free', slot: 'status-bar', get label() { return t('addons:dictation.handsFree.title'); }, component: HandsFreeStatus,
  }, {
    id: 'dictation-text-field', slot: 'text-field', get label() { return t('addons:dictation.field.speak'); }, component: DictateButton,
  }, {
    id: 'dictation-audio-clip', slot: 'audio-clip', get label() { return t('addons:dictation.clip.write'); }, component: WriteOutButton,
  }],
  menuItems: [{
    id: 'dictation-open', section: 'Tools', get label() { return t('addons:dictation.plugin.menu'); }, icon: createElement(FaMicrophone), order: 10,
    disabled: ({ editor }) => !editor || !editor.isEditable,
    action: () => document.dispatchEvent(new CustomEvent(PLUGIN_PANEL_OPEN_EVENT, { detail: { panelId: 'dictation-panel' } })),
  }],
};
export default dictation;
