/**
 * What the top bar holds beside the menus: the script's name and whether it is
 * saved, the command search, Share and Settings. Each can be taken off in
 * View > Layout > Customise (ToolbarLayoutState.titleHidden); everything here
 * is also in the menus, whose items these buttons run.
 */
import React from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { FaCog, FaColumns, FaShareAlt, FaTerminal, FaTimes } from 'react-icons/fa';
import { useEditorStore } from '../stores/editorStore';
import { showsTitleItem } from '../utils/toolbarLayout';
import { findMenuItem } from '../utils/commandPalette';
import type { MenuItem, MenuSection } from './MenuBar';
import { StatusItem } from './StatusItems';
import BarPopover from './toolbar/BarPopover';
import { ModalOverlay } from './ModalOverlay';

/** What Share offers: write together, or send a copy to read. */
const SHARE_COMMANDS = ['tools.collaborate', 'tools.joinCollaboration', 'file.readerCopies'];

const shareItems = (menus: Pick<MenuSection, 'items'>[]): MenuItem[] =>
  SHARE_COMMANDS.map((id) => findMenuItem(menus, id)).filter((item): item is MenuItem => !!item);

/** What Share offers on a phone, opened from More. */
export const PhoneShareSheet: React.FC<{ menus: Pick<MenuSection, 'items'>[]; onClose: () => void }> = ({ menus, onClose }) => {
  const { t } = useTranslation(['menu', 'toolbar']);
  return createPortal(
    <ModalOverlay className="dialog-overlay phone-sheet-overlay" dialogLabel={t('titleBar.share')} onClick={onClose}
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onClose(); } }}>
      <div className="phone-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="phone-sheet-head">
          <h2>{t('titleBar.share')}</h2>
          <button type="button" className="phone-btn" aria-label={t('toolbar:layout.close')} onClick={onClose}><FaTimes aria-hidden="true" /></button>
        </div>
        <div className="phone-sheet-body">
          {shareItems(menus).map((item) => (
            <button key={item.id} type="button" className="phone-sheet-choice" disabled={item.disabled} title={item.title}
              onClick={() => { onClose(); item.action?.(); }}>
              <span aria-hidden="true">{item.icon}</span>{item.label}
            </button>
          ))}
        </div>
      </div>
    </ModalOverlay>,
    document.body,
  );
};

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
  onSettings: () => void;
}

/** Find a command, Share and Settings, before the account. */
export const TitleControls: React.FC<ControlsProps> = ({ menus, inEditor, commandKeys, onCommand, onSettings }) => {
  const { t } = useTranslation(['menu', 'toolbar']);
  const typingSideBar = useEditorStore((s) => s.typingSideBar);
  const setTypingSideBar = useEditorStore((s) => s.setTypingSideBar);
  const layout = useEditorStore((s) => s.toolbarLayout);
  const share = shareItems(menus);
  const settingsName = t('tools.systemSettings').replace(/(…|\.\.\.)$/, '');
  const sharing = share.some((item) => item.checked);
  return (
    <>
      {inEditor && typingSideBar && (
        <button type="button" className="title-settings" aria-pressed={typingSideBar === 'shown'} aria-label={t('toolbar:layout.sideBar.show')}
          title={t('toolbar:layout.sideBar.show')} onMouseDown={(e) => e.preventDefault()}
          onClick={() => setTypingSideBar(typingSideBar === 'shown' ? 'away' : 'shown')}><FaColumns aria-hidden="true" /></button>
      )}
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
      {showsTitleItem(layout, 'settings') && (
        <button type="button" className="title-settings" aria-label={settingsName} title={settingsName} onClick={onSettings}><FaCog aria-hidden="true" /></button>
      )}
    </>
  );
};
