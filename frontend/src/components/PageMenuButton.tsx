import React, { useEffect, useRef, useState } from 'react';
import { FaChevronDown } from 'react-icons/fa';
import type { MenuItem } from './MenuBar';

/**
 * A button on a page that opens a list of commands: the open project's
 * Project ▾, the Scripts tab's + New ▾, the projects list's + New Project ▾.
 *
 * It takes the same MenuItem list as the menu bar, so a screen can hand one
 * list to both and the two never drift apart. An item with children opens in
 * place beneath it rather than flying out, which works the same with a mouse,
 * a keyboard and a finger.
 */
export interface PageMenuItem extends MenuItem {
  /** A second, quieter line under the label. */
  hint?: string;
}

interface PageMenuButtonProps {
  label: React.ReactNode;
  items: PageMenuItem[];
  /** The button's class: `project-action-btn` (default) or `project-new-btn`. */
  className?: string;
  /** Which edge the list lines up with. */
  align?: 'left' | 'right';
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
}

const PageMenuButton: React.FC<PageMenuButtonProps> = ({
  label, items, className = 'project-action-btn', align = 'left', ariaLabel, title, disabled,
}) => {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        ref.current?.querySelector<HTMLButtonElement>('.page-menu-trigger')?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const run = (item: PageMenuItem) => {
    if (item.disabled || !item.action) return;
    setOpen(false);
    try {
      item.action();
    } catch (err) {
      console.error('[menu] command failed:', item.label, err);
    }
  };

  const renderItems = (list: PageMenuItem[], depth: number): React.ReactNode =>
    list.map((item, i) => {
      if (item.separator) return <div key={`sep-${depth}-${i}`} className="dropdown-separator" role="separator" />;
      const key = `${depth}-${i}-${item.label}`;
      if (item.children && item.children.length > 0) {
        const isOpen = expanded === key;
        return (
          <React.Fragment key={key}>
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              className={`page-menu-item${isOpen ? ' expanded' : ''}`}
              disabled={item.disabled}
              title={item.title}
              onClick={() => setExpanded(isOpen ? null : key)}
            >
              {item.icon && <span className="page-menu-icon">{item.icon}</span>}
              <span className="page-menu-label">{item.label}</span>
              <span className="page-menu-arrow" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
            </button>
            {isOpen && <div className="page-menu-group" role="group">{renderItems(item.children, depth + 1)}</div>}
          </React.Fragment>
        );
      }
      return (
        <button
          key={key}
          type="button"
          role="menuitem"
          className="page-menu-item"
          disabled={item.disabled}
          title={item.title}
          onClick={() => run(item)}
        >
          {item.icon && <span className="page-menu-icon">{item.icon}</span>}
          <span className="page-menu-label">
            {item.label}
            {item.hint && <span className="page-menu-hint">{item.hint}</span>}
          </span>
        </button>
      );
    });

  return (
    <div className="page-menu" ref={ref}>
      <button
        type="button"
        className={`${className} page-menu-trigger`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        onClick={() => { setExpanded(null); setOpen((v) => !v); }}
      >
        {label}
        <FaChevronDown className="page-menu-chevron" aria-hidden="true" />
      </button>
      {open && (
        <div className={`page-menu-list page-menu-list--${align}`} role="menu">
          {renderItems(items, 0)}
        </div>
      )}
    </div>
  );
};

export default PageMenuButton;
