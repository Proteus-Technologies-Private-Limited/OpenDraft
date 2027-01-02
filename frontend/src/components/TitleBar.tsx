/**
 * What the top bar holds beside the menus: the script's name and whether it is
 * saved, the command search, Share and Settings. Each can be taken off in
 * View > Layout > Customise (ToolbarLayoutState.titleHidden); everything here
 * is also in the menus, whose items these buttons run.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { FaCog, FaShareAlt, FaTerminal } from 'react-icons/fa';
import { useEditorStore } from '../stores/editorStore';
import { showsTitleItem } from '../utils/toolbarLayout';
import { findMenuItem } from '../utils/commandPalette';
import type { MenuItem, MenuSection } from './MenuBar';
import { StatusItem } from './StatusItems';
import BarPopover from './toolbar/BarPopover';

/** What Share offers: write together, or send a copy to read. */
const SHARE_COMMANDS = ['tools.collaborate', 'tools.joinCollaboration', 'file.readerCopies'];

/** The script's name and its save light, in the middle of the bar. */
export const TitleDocument: React.FC = () => {
  const layout = useEditorStore((s) => s.toolbarLayout);
  return (
    <div className="title-document">
      {showsTitleItem(layout, 'document') && <span className="title-document-name"><StatusItem id="status-title" editor={null} lead={false} /></span>}
      {showsTitleItem(layout, 'save') && <span className="title-document-save"><StatusItem id="status-save" editor={null} lead={false} /></span>}
    </div>
  );
};

interface ControlsProps {
  menus: Pick<MenuSection, 'items'>[];
  /** Share and the script's name belong to an open script. */
  inEditor: boolean;
  commandKeys?: string;
  onCommand: () => void;
}

/** Find a command, Share and Settings, before the account. */
export const TitleControls: React.FC<ControlsProps> = ({ menus, inEditor, commandKeys, onCommand }) => {
  const { t } = useTranslation('menu');
  const layout = useEditorStore((s) => s.toolbarLayout);
  const share = SHARE_COMMANDS.map((id) => findMenuItem(menus, id)).filter((item): item is MenuItem => !!item);
  const settings = findMenuItem(menus, 'tools.systemSettings');
  const sharing = share.some((item) => item.checked);
  return (
    <>
      {showsTitleItem(layout, 'command') && (
        <button type="button" className="title-command" aria-label={t('help.commandPalette').replace(/(…|\.\.\.)$/, '')}
          title={t('titleBar.commandTip')} onMouseDown={(e) => e.preventDefault()} onClick={onCommand}>
          <FaTerminal aria-hidden="true" />
          <span className="title-command-text">{t('help.commandPalette')}</span>
          {commandKeys && <kbd>{commandKeys}</kbd>}
        </button>
      )}
      {inEditor && share.length > 0 && showsTitleItem(layout, 'share') && (
        <BarPopover label={t('titleBar.shareTip')} className={`title-share${sharing ? ' is-live' : ''}`}
          face={<><FaShareAlt aria-hidden="true" /><span>{t('titleBar.share')}</span></>}>
          {(close) => share.map((item) => (
            <button key={item.id} type="button" className="toolbar-views-action" disabled={item.disabled} title={item.title}
              onClick={() => { close(); item.action?.(); }}>
              <span className="toolbar-views-icon">{item.icon}</span>{item.label}
            </button>
          ))}
        </BarPopover>
      )}
      {settings && showsTitleItem(layout, 'settings') && (
        <button type="button" className="title-settings" aria-label={settings.label.replace(/(…|\.\.\.)$/, '')} title={settings.label.replace(/(…|\.\.\.)$/, '')}
          onClick={() => settings.action?.()}><FaCog aria-hidden="true" /></button>
      )}
    </>
  );
};
