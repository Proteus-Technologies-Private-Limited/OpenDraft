/** Layout › Phone: what the bar at the foot of a phone shows, and in what order. */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { FaArrowDown, FaArrowUp, FaTerminal } from 'react-icons/fa';
import { PHONE_BAR_MAX, PHONE_BAR_TOOLS, shiftPhoneItem, TOOLBAR_PANEL_PREFIX, togglePhoneItem, type ToolbarLayoutState } from '../../utils/toolbarLayout';
import { BUILT_IN_PANELS } from '../../utils/workspaceLayout';
import { useToolbarItemMeta } from '../toolbar/toolbarMeta';

const CHOICES = [...BUILT_IN_PANELS.filter((panel) => panel !== 'add-ons').map((panel) => `${TOOLBAR_PANEL_PREFIX}${panel}`), ...PHONE_BAR_TOOLS];

const PhoneTab: React.FC<{ state: ToolbarLayoutState; setState: (next: ToolbarLayoutState) => void }> = ({ state, setState }) => {
  const { t } = useTranslation('toolbar');
  const meta = useToolbarItemMeta();
  const shown = state.phoneBar ?? [];
  const face = (id: string) => id === 'command'
    ? { icon: <FaTerminal />, label: t('layout.phone.commands') }
    : { icon: meta(id).icon, label: id === 'search' ? t('layout.labels.find') : meta(id).label };
  const row = (id: string, index: number) => {
    const { icon, label } = face(id);
    const on = index >= 0;
    return (
      <div key={id} className="side-bar-choice">
        <label className="toolbar-views-option">
          <input type="checkbox" checked={on} disabled={on ? shown.length === 1 : shown.length >= PHONE_BAR_MAX} onChange={() => setState(togglePhoneItem(state, id))} />
          <span className="toolbar-views-icon">{icon}</span>{label}
        </label>
        {on && <>
          <button type="button" className="layout-icon-btn" disabled={index === 0} aria-label={t('layout.panelsTab.moveUp', { name: label })}
            onClick={() => setState(shiftPhoneItem(state, id, -1))}><FaArrowUp aria-hidden="true" /></button>
          <button type="button" className="layout-icon-btn" disabled={index === shown.length - 1} aria-label={t('layout.panelsTab.moveDown', { name: label })}
            onClick={() => setState(shiftPhoneItem(state, id, 1))}><FaArrowDown aria-hidden="true" /></button>
        </>}
      </div>
    );
  };
  return (
    <div className="layout-phone">
      <p>{t('layout.phone.hint', { count: PHONE_BAR_MAX })}</p>
      {shown.map(row)}
      {CHOICES.filter((id) => !shown.includes(id)).map((id) => row(id, -1))}
    </div>
  );
};

export default PhoneTab;
