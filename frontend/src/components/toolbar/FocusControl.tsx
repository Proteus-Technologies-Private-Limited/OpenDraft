/** Focus Mode on a bar, with its options behind ▾: the same ones as View › Focus Mode. */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { FaBullseye } from 'react-icons/fa';
import { useEditorFields } from '../../stores/editorStore';
import type { ToolbarLabelMode } from '../../utils/toolbarLayout';
import BarPopover from './BarPopover';

const FocusControl: React.FC<{ label: ToolbarLabelMode }> = ({ label }) => {
  const { t } = useTranslation(['menu', 'toolbar']);
  const s = useEditorFields(
    'focusMode', 'setFocusMode', 'focusTypewriter', 'setFocusTypewriter', 'focusStrip', 'setFocusStrip', 'focusPlain', 'setFocusPlain',
    'focusSound', 'setFocusSound', 'focusDim', 'setFocusDim', 'focusTypewriterMark', 'setFocusTypewriterMark',
  );
  const name = t('menu:view.focusMode');
  const check = (text: string, on: boolean, set: (on: boolean) => void) => (
    <label className="toolbar-views-option"><input type="checkbox" checked={on} onChange={() => set(!on)} />{text}</label>
  );
  const radio = <T extends string>(group: string, text: string, value: T, current: T, set: (value: T) => void, disabled = false) => (
    <label className="toolbar-views-option">
      <input type="radio" name={`focus-${group}`} checked={current === value} disabled={disabled} onChange={() => set(value)} />{text}
    </label>
  );
  return (
    <div className="toolbar-group">
      <button type="button" className="toolbar-btn" title={name} aria-label={label === 'icon' ? name : undefined} aria-pressed={s.focusMode}
        onClick={() => s.setFocusMode(!s.focusMode)}>
        {label !== 'text' && <FaBullseye />}
        {(label === 'text' || label === 'both') && <span className="toolbar-btn-label">{name}</span>}
      </button>
      <BarPopover label={t('toolbar:layout.labels.focusOptions')}>
        {() => (
          <>
            {check(t('menu:view.typewriterScrolling'), s.focusTypewriter, s.setFocusTypewriter)}
            {check(t('menu:view.focusStrip'), s.focusStrip, s.setFocusStrip)}
            {check(t('menu:view.focusPlain'), s.focusPlain, s.setFocusPlain)}
            {check(t('menu:view.focusSound'), s.focusSound, s.setFocusSound)}
            <div className="toolbar-views-sep" />
            {radio('dim', t('menu:view.noDimming'), 'off', s.focusDim, s.setFocusDim)}
            {radio('dim', t('menu:view.dimAllButCurrentElement'), 'element', s.focusDim, s.setFocusDim)}
            {radio('dim', t('menu:view.dimAllButCurrentScene'), 'scene', s.focusDim, s.setFocusDim)}
            <div className="toolbar-views-sep" />
            {radio('mark', t('menu:view.typewriterMarkOff'), 'off', s.focusTypewriterMark, s.setFocusTypewriterMark, !s.focusTypewriter)}
            {radio('mark', t('menu:view.typewriterMarkUnderline'), 'underline', s.focusTypewriterMark, s.setFocusTypewriterMark, !s.focusTypewriter)}
            {radio('mark', t('menu:view.typewriterMarkFrame'), 'frame', s.focusTypewriterMark, s.setFocusTypewriterMark, !s.focusTypewriter)}
          </>
        )}
      </BarPopover>
    </div>
  );
};

export default FocusControl;
