/**
 * A ▾ button on a bar and what it opens: the more-formatting, Focus and Zoom
 * menus. It opens towards the script (down from the toolbar, up from the
 * footer), stays inside the window, and closes on a click outside or Escape,
 * which hands the keyboard back to the button.
 */
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FaCaretDown } from 'react-icons/fa';
import { placeClearOf } from '../../utils/placeClearOf';
import { modalPortalContainer } from '../../utils/modalAccessibility';

interface Props {
  /** What the button and the popup are called. */
  label: string;
  /** The button's face; only the arrow when not given. */
  face?: React.ReactNode;
  className?: string;
  popupClassName?: string;
  children: (close: () => void) => React.ReactNode;
  onOpenChange?: (open: boolean) => void;
  /** Keep what it opens off the words selected in the script, so a change to them can be seen. */
  clearOfSelection?: boolean;
}

const EDGE = 8;

/** Where the words selected in the script are on screen. */
function selectedWords(): DOMRect | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  const at = range.commonAncestorContainer;
  const element = at instanceof Element ? at : at.parentElement;
  return element?.closest('.ProseMirror') ? range.getBoundingClientRect() : null;
}

const BarPopover: React.FC<Props> = ({ label, face, className = '', popupClassName = '', children, onOpenChange, clearOfSelection }) => {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<React.CSSProperties>({ visibility: 'hidden' });
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const id = useId();
  const change = (next: boolean) => { setOpen(next); onOpenChange?.(next); };
  const close = () => change(false);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const button = trigger.current?.getBoundingClientRect();
      const box = popup.current;
      if (!button || !box) return;
      const rtl = getComputedStyle(trigger.current!).direction === 'rtl';
      const wanted = rtl ? button.right - box.offsetWidth : button.left;
      const left = Math.max(EDGE, Math.min(wanted, window.innerWidth - box.offsetWidth - EDGE));
      const up = button.top > window.innerHeight / 2;
      const words = clearOfSelection ? selectedWords() : null;
      if (words) {
        const spot = { left, top: up ? button.top - 4 - box.offsetHeight : button.bottom + 4, width: box.offsetWidth, height: box.offsetHeight };
        const free = placeClearOf(words, spot, { width: window.innerWidth, height: window.innerHeight });
        setAt({ ...free, maxHeight: window.innerHeight - free.top - EDGE });
        return;
      }
      setAt(up
        ? { left, bottom: window.innerHeight - button.top + 4, maxHeight: button.top - EDGE * 2 }
        : { left, top: button.bottom + 4, maxHeight: window.innerHeight - button.bottom - EDGE * 2 });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, clearOfSelection]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element;
      if (trigger.current?.contains(target) || popup.current?.contains(target)) return;
      // A drop-down or colour picker opened from here draws outside the popup.
      if (target.closest?.('.od-select-popup, .font-picker-popup, .color-picker-popup')) return;
      setOpen(false);
      onOpenChange?.(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      setOpen(false);
      onOpenChange?.(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey); };
  }, [open, onOpenChange]);

  return (
    <>
      <button ref={trigger} type="button" className={`toolbar-btn bar-popover-btn${face ? ' has-face' : ''}${open ? ' active' : ''} ${className}`}
        title={label} aria-label={label} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          const keyboard = e.detail === 0;
          change(!open);
          if (!open && keyboard) requestAnimationFrame(() => popup.current?.querySelector<HTMLElement>('button:not(:disabled), input, select')?.focus());
        }}>
        {face}<FaCaretDown aria-hidden="true" className="bar-popover-arrow" />
      </button>
      {open && createPortal(
        <div ref={popup} id={id} role="dialog" aria-label={label} className={`bar-popover ${popupClassName}`} style={at}>
          {children(close)}
        </div>,
        modalPortalContainer(),
      )}
    </>
  );
};

export default BarPopover;
