/** Script, Index Cards, Beat Board and Outline side by side on a bar: one click each. */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { FaListUl, FaRegFileAlt, FaStream, FaTh } from 'react-icons/fa';
import { useEditorFields } from '../../stores/editorStore';
import { currentMainView, setMainView, type MainView } from '../../utils/panelActions';
import type { ToolbarLabelMode } from '../../utils/toolbarLayout';

const ViewSwitch: React.FC<{ label: ToolbarLabelMode; onDone?: () => void }> = ({ label, onDone }) => {
  const { t } = useTranslation(['toolbar', 'menu']);
  const open = useEditorFields('indexCardsOpen', 'beatBoardOpen', 'outlineOpen');
  const view = currentMainView(open);
  const views: { id: MainView; name: string; icon: React.ReactNode }[] = [
    { id: 'script', name: t('toolbar:layout.views.script'), icon: <FaRegFileAlt /> },
    { id: 'index-cards', name: t('menu:view.indexCards'), icon: <FaTh /> },
    { id: 'beat-board', name: t('menu:view.beatBoard'), icon: <FaStream /> },
    { id: 'outline', name: t('menu:view.outline'), icon: <FaListUl /> },
  ];
  return (
    <div className="toolbar-group view-switch" role="group" aria-label={t('toolbar:layout.views.view')}>
      {views.map(({ id, name, icon }) => (
        <button key={id} type="button" className={`toolbar-btn view-switch-btn${view === id ? ' active' : ''}`} aria-pressed={view === id}
          title={name} aria-label={name} onClick={() => { setMainView(id); onDone?.(); }}>
          {label !== 'text' && icon}
          {(label === 'text' || label === 'both') && <span className="toolbar-btn-label">{name}</span>}
        </button>
      ))}
    </div>
  );
};

export default ViewSwitch;
