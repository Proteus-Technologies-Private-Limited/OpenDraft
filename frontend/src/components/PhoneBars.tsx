/**
 * The script screen's bars on a phone (hooks/usePhoneBars). The top one goes
 * back to the project and names the script; the menu button at its end is the
 * floating one Hidden mode has (MenuBar.tsx), with every menu in it. The
 * bottom one holds the writer's own choice of panels and tools, and More,
 * which has all the others. Press and hold it to change them.
 */
import type { Editor } from '@tiptap/react';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { FaChevronLeft, FaEllipsisH, FaPuzzlePiece, FaSlidersH, FaCog, FaShareAlt, FaTerminal, FaRedo, FaTimes, FaUndo } from 'react-icons/fa';
import { useEditorFields } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { useEditorSelector } from '../hooks/useEditorTransactions';
import { leaveEditor } from '../services/pendingSave';
import { pluginRegistry, resolvePluginText } from '../plugins/registry';
import { requestAppCommand, type AppCommand } from '../utils/appCommands';
import { togglePanel, usePanelOpen } from '../utils/panelActions';
import { BUILT_IN_PANELS } from '../utils/workspaceLayout';
import { PHONE_MORE_CONTROLS, STATUS_ITEM_IDS, TOOLBAR_PANEL_PREFIX } from '../utils/toolbarLayout';
import { ModalOverlay } from './ModalOverlay';
import { FooterControls } from './Toolbar';
import { StatusItem } from './StatusItems';
import { PLUGIN_PANEL_OPEN_EVENT } from './PluginPanelTabs';
import BarPopover from './toolbar/BarPopover';
import { panelIcon, usePanelLabel, useToolbarItemMeta } from './toolbar/toolbarMeta';

const history = (editor: Editor | null) => {
  try { return { undo: !!editor && editor.can().undo(), redo: !!editor && editor.can().redo() }; } catch { return { undo: false, redo: false }; }
};

export const PhoneTopBar: React.FC<{ editor: Editor | null }> = ({ editor }) => {
  const { t } = useTranslation(['toolbar', 'menu']);
  const navigate = useNavigate();
  const project = useProjectStore((s) => s.currentProject);
  const can = useEditorSelector(editor, history, { undo: false, redo: false }, 'what can be undone');
  const back = project ? project.name : t('menu:file.manageProjects').replace(/(…|\.\.\.)$/, '');
  return (
    <div className="phone-top">
      <button type="button" className="phone-btn" aria-label={back} title={back}
        onClick={() => { void leaveEditor(() => navigate(project ? `/project/${project.id}` : '/projects')); }}><FaChevronLeft aria-hidden="true" /></button>
      <button type="button" className="phone-btn" aria-label={t('layout.labels.undo')} disabled={!can.undo} onMouseDown={(e) => e.preventDefault()}
        onClick={() => { try { editor?.chain().focus().undo().run(); } catch { /* nothing to undo */ } }}><FaUndo aria-hidden="true" /></button>
      <button type="button" className="phone-btn" aria-label={t('layout.labels.redo')} disabled={!can.redo} onMouseDown={(e) => e.preventDefault()}
        onClick={() => { try { editor?.chain().focus().redo().run(); } catch { /* nothing to redo */ } }}><FaRedo aria-hidden="true" /></button>
      <BarPopover label={t('layout.phone.scriptDetails')} className="phone-title" popupClassName="phone-details"
        face={<><StatusItem id="status-title" editor={null} lead={false} /><StatusItem id="status-save" editor={null} lead={false} /></>}>
        {() => STATUS_ITEM_IDS.map((id) => <div key={id} className="phone-detail"><StatusItem id={id} editor={editor} lead={false} /></div>)}
      </BarPopover>
    </div>
  );
};

function PanelTab({ panel }: { panel: string }) {
  const open = usePanelOpen(panel);
  const { t } = useTranslation('toolbar');
  const label = usePanelLabel()(panel);
  const name = panel === 'notes' ? t('layout.labels.notes') : label;
  return (
    <button type="button" className={`phone-tab${open ? ' active' : ''}`} aria-pressed={open} onClick={() => togglePanel(panel)}>
      {panelIcon(panel)}<span>{name}</span>
    </button>
  );
}

/** Everything that is not on the bottom bar: the panels, the add-ons and the toolbar's controls. */
function MoreSheet({ editor, onClose, onCustomise }: { editor: Editor | null; onClose: () => void; onCustomise: () => void }) {
  const { t } = useTranslation(['toolbar', 'menu']);
  // What the top bar holds on a larger screen.
  const actions: [AppCommand, React.ReactNode, string][] = [
    ['command-palette', <FaTerminal />, t('layout.phone.commands')],
    ['share', <FaShareAlt />, t('menu:titleBar.share')],
    ['settings', <FaCog />, t('menu:tools.systemSettings').replace(/(…|\.\.\.)$/, '')],
  ];
  const addOns = pluginRegistry.getPanels('right-sidebar');
  return createPortal(
    <ModalOverlay className="dialog-overlay phone-sheet-overlay" dialogLabel={t('layout.phone.more')} onClick={onClose}
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onClose(); } }}>
      <div className="phone-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="phone-sheet-head">
          <h2>{t('layout.phone.more')}</h2>
          <button type="button" className="phone-btn" aria-label={t('layout.close')} onClick={onClose}><FaTimes aria-hidden="true" /></button>
        </div>
        <div className="phone-sheet-body">
          <div className="phone-sheet-grid phone-sheet-actions">
            {actions.map(([command, icon, label]) => (
              <button key={command} type="button" className="phone-tab" onClick={() => { onClose(); requestAppCommand(command); }}>
                {icon}<span>{label}</span>
              </button>
            ))}
          </div>
          <h3>{t('layout.toolbarTab.groups.panels')}</h3>
          <div className="phone-sheet-grid" onClick={(e) => { if ((e.target as Element).closest('button')) onClose(); }}>
            {BUILT_IN_PANELS.filter((panel) => panel !== 'add-ons').map((panel) => <PanelTab key={panel} panel={panel} />)}
            {addOns.map((entry) => (
              <button key={entry.id} type="button" className="phone-tab"
                onClick={() => document.dispatchEvent(new CustomEvent(PLUGIN_PANEL_OPEN_EVENT, { detail: { panelId: entry.id } }))}>
                {entry.icon ? <span aria-hidden="true">{entry.icon}</span> : <FaPuzzlePiece />}<span>{resolvePluginText(entry.labelKey, entry.label)}</span>
              </button>
            ))}
          </div>
          <h3>{t('layout.tabs.toolbar')}</h3>
          <div className="phone-sheet-controls" onClick={(e) => {
            // These open something behind the sheet, or change the script's view.
            if ((e.target as Element).closest('[data-item="document"] button, [data-item="title-page"] button, [data-item="production"] button, [data-item="add-note"] button, [data-item="search"] button')) onClose();
          }}>
            <FooterControls editor={editor} items={PHONE_MORE_CONTROLS} />
          </div>
        </div>
        <button type="button" className="phone-sheet-customise" onClick={() => { onClose(); onCustomise(); }}>
          <FaSlidersH aria-hidden="true" /> {t('layout.customiseBars')}
        </button>
      </div>
    </ModalOverlay>,
    document.body,
  );
}

const HOLD_MS = 500;

export const PhoneTabBar: React.FC<{ editor: Editor | null; editorMain: HTMLElement | null }> = ({ editor, editorMain }) => {
  const { t } = useTranslation('toolbar');
  const { toolbarLayout, setLayoutDialog, setSearchOpen, zoomPanelOpen, setZoomPanelOpen, pageCount } = useEditorFields(
    'toolbarLayout', 'setLayoutDialog', 'setSearchOpen', 'zoomPanelOpen', 'setZoomPanelOpen', 'pageCount');
  const meta = useToolbarItemMeta();
  const [more, setMore] = useState(false);
  const [reading, setReading] = useState(false);
  const hold = useRef<{ timer?: ReturnType<typeof setTimeout>; fired: boolean }>({ fired: false });
  const customise = () => setLayoutDialog('phone');

  // Scrolling on through the script puts the bar away; scrolling back, or
  // coming to either end, brings it out again. Only a scroll by hand does: one
  // the app makes (a found word, a jump to a scene) would take the bar away
  // just as the writer reaches for it.
  useEffect(() => {
    if (!editorMain) return;
    let last = editorMain.scrollTop;
    let byHand = false;
    const onHand = (e: Event) => { byHand = e.target instanceof Node && editorMain.contains(e.target); };
    const onScroll = () => {
      const top = editorMain.scrollTop;
      const end = top + editorMain.clientHeight >= editorMain.scrollHeight - 80;
      if (top < 40 || end || top < last - 12) setReading(false);
      else if (byHand && top > last + 12) setReading(true);
      if (Math.abs(top - last) > 12) last = top;
    };
    const hands = ['touchstart', 'pointerdown', 'wheel'] as const;
    for (const type of hands) document.addEventListener(type, onHand, { passive: true, capture: true });
    editorMain.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      for (const type of hands) document.removeEventListener(type, onHand, { capture: true });
      editorMain.removeEventListener('scroll', onScroll);
    };
  }, [editorMain]);
  useEffect(() => () => clearTimeout(hold.current.timer), []);

  const holding = {
    onPointerDown: () => {
      hold.current.fired = false;
      clearTimeout(hold.current.timer);
      hold.current.timer = setTimeout(() => { hold.current.fired = true; customise(); }, HOLD_MS);
    },
    onPointerUp: () => clearTimeout(hold.current.timer),
    onPointerCancel: () => clearTimeout(hold.current.timer),
    onPointerLeave: () => clearTimeout(hold.current.timer),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    // The press that opened the dialog is not also a tap on the button under it.
    onClickCapture: (e: React.MouseEvent) => { if (hold.current.fired) { e.preventDefault(); e.stopPropagation(); hold.current.fired = false; } },
  };

  const scrub = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!editorMain || (e.type === 'pointermove' && !e.currentTarget.hasPointerCapture(e.pointerId))) return;
    if (e.type === 'pointerdown') { e.currentTarget.setPointerCapture(e.pointerId); return; }
    const box = editorMain.getBoundingClientRect();
    const share = Math.max(0, Math.min(1, (e.clientY - box.top) / box.height));
    editorMain.scrollTo({ top: share * (editorMain.scrollHeight - editorMain.clientHeight) });
  };

  const tab = (id: string) => {
    if (id.startsWith(TOOLBAR_PANEL_PREFIX)) return <PanelTab key={id} panel={id.slice(TOOLBAR_PANEL_PREFIX.length)} />;
    if (id === 'command') {
      return <button key={id} type="button" className="phone-tab" onClick={() => requestAppCommand('command-palette')}>
        <FaTerminal /><span>{t('layout.phone.commands')}</span></button>;
    }
    const { icon } = meta(id);
    return id === 'zoom'
      ? <button key={id} type="button" className={`phone-tab${zoomPanelOpen ? ' active' : ''}`} aria-pressed={zoomPanelOpen} onClick={() => setZoomPanelOpen(!zoomPanelOpen)}>{icon}<span>{meta(id).label}</span></button>
      : <button key={id} type="button" className="phone-tab" onClick={() => setSearchOpen(true)}>{icon}<span>{t('layout.labels.find')}</span></button>;
  };

  return (
    <>
      {reading && pageCount > 1 && (
        <button type="button" className="phone-page-pill" aria-label={t('layout.phone.scrub')} onPointerDown={scrub} onPointerMove={scrub}>
          <StatusItem id="status-page" editor={editor} lead={false} />
        </button>
      )}
      <nav className={`phone-tabs${reading ? ' is-away' : ''}`} inert={reading || undefined} aria-label={t('layout.phone.bar')} {...holding}>
        {(toolbarLayout.phoneBar ?? []).map(tab)}
        <button type="button" className="phone-tab" aria-haspopup="dialog" aria-expanded={more} onClick={() => setMore(true)}><FaEllipsisH /><span>{t('layout.phone.more')}</span></button>
      </nav>
      {more && <MoreSheet editor={editor} onClose={() => setMore(false)} onCustomise={customise} />}
    </>
  );
};
