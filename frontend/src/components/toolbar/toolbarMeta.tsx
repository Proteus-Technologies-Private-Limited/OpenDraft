/**
 * Names, descriptions and icons for every toolbar control and workspace
 * panel, shared by the bars, the Views menu and the Layout dialog.
 */
import React, { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FaUndo, FaParagraph, FaFont, FaTextHeight, FaBold, FaAlignLeft, FaSearch, FaStickyNote,
  FaFileAlt, FaFile, FaListOl, FaColumns, FaThLarge, FaAdjust, FaSearchPlus, FaCompass,
  FaList, FaRegFileAlt, FaMapMarkerAlt, FaSitemap, FaBookmark, FaUsers, FaTags, FaMapMarkedAlt, FaClipboardList,
  FaComments, FaUserEdit, FaPuzzlePiece, FaPlay,
  FaHeading, FaSave, FaClock, FaSpellCheck, FaHistory, FaBullseye, FaHashtag,
  FaProjectDiagram, FaImages, FaBullseye as FaFocus, FaCommentMedical, FaItalic,
} from 'react-icons/fa';
import { pluginRegistry, resolvePluginText } from '../../plugins/registry';
import { TOOLBAR_PANEL_PREFIX, TOOLBAR_PLUGIN_PREFIX } from '../../utils/toolbarLayout';
import { isNavigatorPanel, WORKSPACE_PRESET_IDS } from '../../utils/workspaceLayout';
import { useEditorFields } from '../../stores/editorStore';

export interface ItemMeta {
  label: string;
  description: string;
  icon: React.ReactNode;
}

const ITEM_ICONS: Record<string, React.ReactNode> = {
  'undo-redo': <FaUndo />,
  element: <FaParagraph />,
  font: <FaFont />,
  'font-size': <FaTextHeight />,
  basics: <FaItalic />,
  format: <FaBold />,
  align: <FaAlignLeft />,
  search: <FaSearch />,
  notes: <FaStickyNote />,
  'add-note': <FaCommentMedical />,
  'view-switch': <FaThLarge />,
  focus: <FaFocus />,
  document: <FaFile />,
  'title-page': <FaFileAlt />,
  production: <FaListOl />,
  views: <FaColumns />,
  layout: <FaThLarge />,
  theme: <FaAdjust />,
  zoom: <FaSearchPlus />,
  navigator: <FaCompass />,
  'status-title': <FaHeading />,
  'status-save': <FaSave />,
  'status-element': <FaParagraph />,
  'status-acts': <FaSitemap />,
  'status-runtime': <FaClock />,
  'status-words': <FaSpellCheck />,
  'status-revision': <FaHistory />,
  'status-progress': <FaBullseye />,
  'status-page': <FaHashtag />,
};

/** Translation key of each built-in control under toolbar:layout.items. */
const ITEM_KEYS: Record<string, 'undoRedo' | 'element' | 'font' | 'fontSize' | 'format' | 'align' | 'search' | 'notes'
  | 'basics' | 'addNote' | 'viewSwitch' | 'focus'
  | 'document' | 'titlePage' | 'production' | 'views' | 'layout' | 'theme' | 'zoom' | 'navigator'
  | 'statusTitle' | 'statusSave' | 'statusElement' | 'statusActs' | 'statusRuntime' | 'statusWords'
  | 'statusRevision' | 'statusProgress' | 'statusPage'> = {
  'undo-redo': 'undoRedo', element: 'element', font: 'font', 'font-size': 'fontSize', format: 'format',
  basics: 'basics', 'add-note': 'addNote', 'view-switch': 'viewSwitch', focus: 'focus',
  align: 'align', search: 'search', notes: 'notes', document: 'document', 'title-page': 'titlePage',
  production: 'production', views: 'views', layout: 'layout', theme: 'theme', zoom: 'zoom', navigator: 'navigator',
  'status-title': 'statusTitle', 'status-save': 'statusSave', 'status-element': 'statusElement', 'status-acts': 'statusActs',
  'status-runtime': 'statusRuntime', 'status-words': 'statusWords', 'status-revision': 'statusRevision',
  'status-progress': 'statusProgress', 'status-page': 'statusPage',
};

const PANEL_ICONS: Record<string, React.ReactNode> = {
  scenes: <FaList />,
  pages: <FaRegFileAlt />,
  locations: <FaMapMarkerAlt />,
  structure: <FaSitemap />,
  bookmarks: <FaBookmark />,
  notes: <FaStickyNote />,
  characters: <FaUsers />,
  tags: <FaTags />,
  'location-db': <FaMapMarkedAlt />,
  'scene-details': <FaClipboardList />,
  tuner: <FaComments />,
  suggestions: <FaUserEdit />,
  'add-ons': <FaPuzzlePiece />,
  'table-read': <FaPlay />,
  'story-timeline': <FaProjectDiagram />,
  'visual-boards': <FaImages />,
};

/** The name of a panel, as the View menu and the docks show it. */
export function usePanelLabel(): (panel: string) => string {
  const { t } = useTranslation(['story', 'menu', 'toolbar']);
  return useCallback((panel: string) => {
    if (isNavigatorPanel(panel)) return t(`story:navigator.tabs.${panel}`);
    switch (panel) {
      case 'notes': return t('menu:view.notesPanel');
      case 'characters': return t('menu:view.characters');
      case 'tags': return t('menu:view.tags');
      case 'location-db': return t('toolbar:layout.panels.locationDb');
      case 'scene-details': return t('menu:view.sceneDetails');
      case 'tuner': return t('menu:view.dialogueTuner');
      case 'suggestions': return t('menu:view.suggestions');
      case 'add-ons': return t('menu:pluginPanels.tabs');
      case 'table-read': return t('menu:tools.tableRead');
      case 'story-timeline': return t('story:timeline.title');
      case 'visual-boards': return t('story:boards.title');
      default: break;
    }
    if (panel.startsWith('plugin:')) {
      const entry = pluginRegistry.getPanels('right-sidebar').find((p) => `plugin:${p.id}` === panel);
      if (entry) return resolvePluginText(entry.labelKey, entry.label);
    }
    return panel;
  }, [t]);
}

export function panelIcon(panel: string): React.ReactNode {
  return PANEL_ICONS[panel] ?? <FaPuzzlePiece />;
}

/** Name, description and icon of any toolbar control. */
export function useToolbarItemMeta(): (id: string) => ItemMeta {
  const { t } = useTranslation('toolbar');
  const panelLabel = usePanelLabel();
  return useCallback((id: string): ItemMeta => {
    if (id.startsWith(TOOLBAR_PANEL_PREFIX)) {
      const panel = id.slice(TOOLBAR_PANEL_PREFIX.length);
      const label = panelLabel(panel);
      return { label, description: t('layout.items.panel.description', { panel: label }), icon: panelIcon(panel) };
    }
    if (id.startsWith(TOOLBAR_PLUGIN_PREFIX)) {
      const entry = pluginRegistry.getPanels('toolbar').find((p) => `${TOOLBAR_PLUGIN_PREFIX}${p.id}` === id);
      const label = entry ? resolvePluginText(entry.labelKey, entry.label) : id.slice(TOOLBAR_PLUGIN_PREFIX.length);
      return { label, description: t('layout.items.plugin.description'), icon: <FaPuzzlePiece /> };
    }
    const key = ITEM_KEYS[id];
    if (!key) return { label: id, description: '', icon: <FaPuzzlePiece /> };
    return {
      label: t(`layout.items.${key}.label`),
      description: t(`layout.items.${key}.description`),
      icon: ITEM_ICONS[id] ?? <FaPuzzlePiece />,
    };
  }, [t, panelLabel]);
}

/** The workspace layouts a writer can switch to: the built-in ones, then their own. */
export function useWorkspaceLayoutChoices(): { id: string; label: string }[] {
  const { t } = useTranslation('toolbar');
  const { savedWorkspaceLayouts } = useEditorFields('savedWorkspaceLayouts');
  return useMemo(() => [
    ...WORKSPACE_PRESET_IDS.map((id) => ({ id, label: t(`layout.presets.${id}`) })),
    ...savedWorkspaceLayouts.map((saved) => ({ id: saved.id, label: saved.label })),
  ], [t, savedWorkspaceLayouts]);
}
