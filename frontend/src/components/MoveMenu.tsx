/**
 * The way to move a card, strip or row without dragging it (WCAG 2.1.1 and
 * 2.5.7): one small button beside the drag handle.
 *
 *  - Pressing it opens a list of places to move to — earlier, later, to the
 *    start or end, to another column or day. One click or tap does it.
 *  - With the button focused, Alt+arrows move the item one place and
 *    Alt+Home/End to the ends, without opening the list.
 *
 * Every move is announced, so a screen-reader user hears where the item went.
 * The list is portalled and fixed beside the button, so a card's own
 * overflow cannot clip it.
 */
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { FaArrowsAltV } from 'react-icons/fa';
import { modalPortalContainer } from '../utils/modalAccessibility';
import { t as translate } from '../i18n';
import { interfaceIsRtl, moveStepForKey, type MoveStep } from '../utils/listMoves';

export interface MoveOption {
  label: string;
  run: () => void;
  disabled?: boolean;
  /** Draw a divider above this option. */
  separatorBefore?: boolean;
}

interface Props {
  /** What is being moved, as a screen reader should name it ("Scene 3: INT. KITCHEN"). */
  itemLabel: string;
  options: MoveOption[];
  /** Alt+arrows on the button. Leave out where only the list makes sense. */
  onStep?: (step: MoveStep) => void;
  /** The parent moves focus to the item's new place itself, after it re-renders.
   *  Set where rows are keyed by position, so this button would stay behind. */
  parentFocuses?: boolean;
  className?: string;
}

const MoveMenu: React.FC<Props> = ({ itemLabel, options, onStep, parentFocuses, className }) => {
  const { t } = useTranslation('a11y');
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<React.CSSProperties | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const r = trigger.current.getBoundingClientRect();
    // The window the button is in, which may be a panel's own.
    const view = trigger.current.ownerDocument.defaultView ?? window;
    const below = view.innerHeight - r.bottom;
    const style: React.CSSProperties = { position: 'fixed', zIndex: 10050, maxHeight: Math.max(160, Math.min(360, Math.max(below, r.top) - 12)) };
    if (below >= 200 || below >= r.top) style.top = r.bottom + 4; else style.bottom = view.innerHeight - r.top + 4;
    if (interfaceIsRtl()) style.right = Math.max(8, view.innerWidth - r.right); else style.left = Math.max(8, Math.min(r.left, view.innerWidth - 248));
    setPos(style);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!list.current?.contains(target) && !trigger.current?.contains(target)) close(false);
    };
    const doc = trigger.current?.ownerDocument ?? document;
    doc.addEventListener('pointerdown', onDown, true);
    return () => doc.removeEventListener('pointerdown', onDown, true);
  }, [open, pos, close]);

  const onTriggerKey = (e: React.KeyboardEvent) => {
    if (!onStep) return;
    const step = moveStepForKey(e.nativeEvent, interfaceIsRtl());
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    onStep(step);
    // The item re-renders in its new place; keep the keyboard on its button.
    if (!parentFocuses) requestAnimationFrame(() => trigger.current?.focus());
  };

  const onListKey = (e: React.KeyboardEvent) => {
    const items = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    const at = items.indexOf(e.currentTarget.ownerDocument.activeElement as HTMLButtonElement);
    let next = -1;
    if (e.key === 'ArrowDown') next = (at + 1) % items.length;
    else if (e.key === 'ArrowUp') next = (at - 1 + items.length) % items.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
    else if (e.key === 'Tab') { close(false); return; }
    else return;
    e.preventDefault();
    e.stopPropagation();
    items[next]?.focus();
  };

  const choose = (option: MoveOption) => {
    if (option.disabled) return;
    close(true);
    option.run();
  };

  const label = t('move.moveItem', { item: itemLabel });
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={`move-menu-trigger${className ? ` ${className}` : ''}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-keyshortcuts={onStep ? 'Alt+ArrowUp Alt+ArrowDown Alt+Home Alt+End' : undefined}
        title={onStep ? t('move.hint') : label}
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={onTriggerKey}
      >
        <FaArrowsAltV aria-hidden="true" />
      </button>
      {open && pos && createPortal(
        <div ref={list} id={id} className="move-menu-list" role="menu" aria-label={label} style={pos} onKeyDown={onListKey}
          onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
          {options.map((option, i) => (
            <React.Fragment key={`${i}-${option.label}`}>
              {option.separatorBefore && <div className="move-menu-separator" role="separator" />}
              <button type="button" role="menuitem" className="move-menu-item" disabled={option.disabled} onClick={() => choose(option)}>
                {option.label}
              </button>
            </React.Fragment>
          ))}
        </div>,
        modalPortalContainer(trigger.current?.ownerDocument),
      )}
    </>
  );
};

export default MoveMenu;

/** The usual list: earlier, later, to the start, to the end. */
// eslint-disable-next-line react-refresh/only-export-components -- Belongs with the component that shows it.
export function stepOptions(
  index: number,
  length: number,
  move: (step: MoveStep) => void,
): MoveOption[] {
  return [
    { label: translate('a11y:move.earlier'), run: () => move('earlier'), disabled: index <= 0 },
    { label: translate('a11y:move.later'), run: () => move('later'), disabled: index >= length - 1 },
    { label: translate('a11y:move.first'), run: () => move('first'), disabled: index <= 0 },
    { label: translate('a11y:move.last'), run: () => move('last'), disabled: index >= length - 1 },
  ];
}
