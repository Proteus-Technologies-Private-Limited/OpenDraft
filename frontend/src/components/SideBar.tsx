/**
 * The side bar: a strip of icons at the window's end edge, one for each panel
 * the layout places on that side and each add-on panel (WorkspaceLayout.sideBar).
 * An icon opens its panel beside the script and closes it again. The button at
 * the foot chooses what the strip shows and in what order.
 */
import React, { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { FaArrowDown, FaArrowUp, FaPuzzlePiece, FaSlidersH, FaThumbtack } from 'react-icons/fa';
import { pluginRegistry, resolvePluginText } from '../plugins/registry';
import { useEditorFields } from '../stores/editorStore';
import { togglePanel, usePanelOpen } from '../utils/panelActions';
import {
  BUILT_IN_PANELS, hidePanel, isNavigatorPanel, movePanelToNewGroup, placeOfPanel, setSideBar, shiftSideBarPanel, sideBarPanels,
} from '../utils/workspaceLayout';
import { PLUGIN_PANEL_CLOSE_EVENT, PLUGIN_PANEL_OPEN_EVENT } from './PluginPanelTabs';
import BarPopover from './toolbar/BarPopover';
import { panelIcon, usePanelLabel } from './toolbar/toolbarMeta';

let cachedKey = '';
let cached = pluginRegistry.getPanels('right-sidebar');
/** The add-on panels, as the same array until they change. */
function addOnPanels() {
  const next = pluginRegistry.getPanels('right-sidebar');
  const key = next.map((p) => p.id).join(' ');
  if (key !== cachedKey) { cachedKey = key; cached = next; }
  return cached;
}
const subscribe = (listener: () => void) => pluginRegistry.subscribe(listener);

function RailButton({ name, open, icon, onClick }: { name: string; open: boolean; icon: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" className={`side-bar-btn${open ? ' active' : ''}`} aria-pressed={open} aria-label={name} title={name}
      onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{icon}</button>
  );
}

function PanelIcon({ panel }: { panel: string }) {
  const name = usePanelLabel()(panel);
  return <RailButton name={name} open={usePanelOpen(panel)} icon={panelIcon(panel)} onClick={() => togglePanel(panel)} />;
}

/** Arrow keys walk the strip, as in any toolbar. */
function onKeyDown(event: React.KeyboardEvent<HTMLElement>) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!step && event.key !== 'Home' && event.key !== 'End') return;
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (at + step! + buttons.length) % buttons.length;
  buttons[next].focus();
}

const SideBar: React.FC<{ openAddOn: string | null; customisable: boolean }> = ({ openAddOn, customisable }) => {
  const { t } = useTranslation(['toolbar', 'menu']);
  const { workspaceLayout: layout, setWorkspaceLayout, setLayoutDialog } = useEditorFields('workspaceLayout', 'setWorkspaceLayout', 'setLayoutDialog');
  const panelLabel = usePanelLabel();
  const addOns = useSyncExternalStore(subscribe, addOnPanels, addOnPanels);
  const panels = sideBarPanels(layout).filter((panel) => panel !== 'add-ons');
  // What could be on the strip but is not: side panels left out of the layout.
  const off = BUILT_IN_PANELS.filter((panel) => !isNavigatorPanel(panel) && panel !== 'add-ons' && panel !== 'table-read'
    && placeOfPanel(layout, panel) === 'hidden');

  return (
    <div className="side-bar" role="toolbar" aria-orientation="vertical" aria-label={t('toolbar:layout.sideBar.title')} onKeyDown={onKeyDown}>
      {panels.map((panel) => <PanelIcon key={panel} panel={panel} />)}
      {addOns.length > 0 && panels.length > 0 && <div className="side-bar-sep" role="separator" />}
      {addOns.map((entry) => {
        const open = openAddOn === entry.id;
        return <RailButton key={entry.id} name={resolvePluginText(entry.labelKey, entry.label)} open={open}
          icon={entry.icon ? <span aria-hidden="true">{entry.icon}</span> : <FaPuzzlePiece />}
          onClick={() => document.dispatchEvent(new CustomEvent(open ? PLUGIN_PANEL_CLOSE_EVENT : PLUGIN_PANEL_OPEN_EVENT, { detail: { panelId: entry.id } }))} />;
      })}
      <div className="side-bar-space" />
      <RailButton name={t('toolbar:layout.sideBar.keepOpen')} open={!layout.onePanel} icon={<FaThumbtack aria-hidden="true" />}
        onClick={() => setWorkspaceLayout(setSideBar(layout, { onePanel: !layout.onePanel }))} />
      {customisable && (
        <BarPopover label={t('toolbar:layout.sideBar.customise')} className="side-bar-btn" face={<FaSlidersH aria-hidden="true" />} popupClassName="bar-popover-side-bar">
          {(close) => (
            <>
              {panels.map((panel, index) => (
                <div key={panel} className="side-bar-choice">
                  <label className="toolbar-views-option">
                    <input type="checkbox" checked onChange={() => setWorkspaceLayout(hidePanel(layout, panel))} />
                    <span className="toolbar-views-icon">{panelIcon(panel)}</span>{panelLabel(panel)}
                  </label>
                  <button type="button" className="layout-icon-btn" disabled={index === 0} aria-label={t('toolbar:layout.panelsTab.moveUp', { name: panelLabel(panel) })}
                    onClick={() => setWorkspaceLayout(shiftSideBarPanel(layout, panel, -1))}><FaArrowUp aria-hidden="true" /></button>
                  <button type="button" className="layout-icon-btn" disabled={index === panels.length - 1} aria-label={t('toolbar:layout.panelsTab.moveDown', { name: panelLabel(panel) })}
                    onClick={() => setWorkspaceLayout(shiftSideBarPanel(layout, panel, 1))}><FaArrowDown aria-hidden="true" /></button>
                </div>
              ))}
              {off.map((panel) => (
                <label key={panel} className="toolbar-views-option">
                  <input type="checkbox" checked={false} onChange={() => setWorkspaceLayout(movePanelToNewGroup(layout, panel, 'end'))} />
                  <span className="toolbar-views-icon">{panelIcon(panel)}</span>{panelLabel(panel)}
                </label>
              ))}
              <div className="toolbar-views-sep" />
              <label className="toolbar-views-option">
                <input type="checkbox" checked={!!layout.onePanel} onChange={() => setWorkspaceLayout(setSideBar(layout, { onePanel: !layout.onePanel }))} />
                {t('toolbar:layout.sideBar.onePanel')}
              </label>
              <button type="button" className="toolbar-views-action" onClick={() => { close(); setLayoutDialog('panels'); }}>
                {t('toolbar:layout.editLayouts')}
              </button>
            </>
          )}
        </BarPopover>
      )}
    </div>
  );
};

export default SideBar;
