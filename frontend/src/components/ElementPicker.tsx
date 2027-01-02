import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ELEMENT_LABELS, type ElementType } from '../stores/editorStore';
import { elementDescription } from '../editor/elementLabels';
import { templateElementLabel } from '../utils/templateLabels';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { AV_SCRIPT_TEMPLATE } from '../stores/templates/avScriptTemplate';
import { pickerElementTypes } from '../utils/elementPickerOrder';
import { formatShortcut } from '../utils/shortcuts';
import { elementShortcutSpec } from '../utils/keyboardShortcuts';
import { useSettingsStore } from '../stores/settingsStore';
import { placeAtCaret, visibleViewport } from '../utils/caretPopup';

/** `.element-picker`'s own limit in screenplay.css. */
const MAX_HEIGHT = 320;

interface ElementPickerProps {
  position: { top: number; left: number };
  defaultType: ElementType;
  /** When provided, overrides the template-derived element list (used inside AV cells). */
  availableTypes?: ElementType[];
  onSelect: (type: ElementType) => void;
  /**
   * "Never mind the type — just give me another blank line." (issue #100)
   * Absent when the menu was opened on a line that already has text, where a
   * blank line is not what any of these rows could mean: Enter then accepts
   * the highlighted row straight away, as an ordinary menu does.
   */
  onInsertBlankLine?: () => void;
  /**
   * "Start the next AV row." Present only when the menu opened inside an AV
   * cell, where the list above offers the cell's paragraph types but says
   * nothing about rows — the gap issue #116 reported. Enter and Tab still do
   * this on a hardware keyboard; on an iPhone or iPad this row is the way.
   */
  onInsertAvRow?: () => void;
  onDismiss: () => void;
}

const ElementPicker: React.FC<ElementPickerProps> = ({
  position, defaultType, availableTypes, onSelect, onInsertBlankLine, onInsertAvRow, onDismiss,
}) => {
  const { t } = useTranslation('editor');
  const activeTemplate = useFormattingTemplateStore((s) => s.getActiveTemplate());
  const shortcutOverrides = useSettingsStore((s) => s.shortcutOverrides);
  const orderedTypes = useMemo<ElementType[]>(
    () => {
      // Caller-supplied list (e.g. AV cell context) wins outright.
      if (availableTypes && availableTypes.length > 0) return availableTypes;
      return pickerElementTypes(activeTemplate, defaultType);
    },
    [defaultType, activeTemplate, availableTypes],
  );

  // Resolve a display label: built-in label first, then template-rule label,
  // then the AV template's, and only then the raw id. Custom-element ids
  // (avShot, sceneCharacters, etc.) only have labels in template rules — and
  // the AV paragraph types have them ONLY in the AV template, so an AV body
  // inside a screenplay listed four rows reading "avPara", "avShot",
  // "avDirection", "avGraphic". `Insert AV Columns` works in any script, so
  // that was the ordinary case, not an exotic one.
  const labelFor = (type: ElementType): string =>
    (ELEMENT_LABELS[type] ? templateElementLabel(activeTemplate, type) : '')
    || activeTemplate.rules[type]?.label
    || AV_SCRIPT_TEMPLATE.rules[type]?.label
    || String(type);
  const [selectedIndex, setSelectedIndex] = useState(0);
  // Enter opened this menu, so Enter cannot also mean "accept the highlighted
  // row" — that left the writer no keystroke for "just another blank line"
  // (issue #100). Until an arrow key or the pointer picks a row, Enter still
  // means what it means everywhere else: insert a line.
  const [hasNavigated, setHasNavigated] = useState(!onInsertBlankLine);
  // Pointer hover is highlight only, never navigation: on iPad an Apple Pencil
  // hovering over the menu raises mouseenter without the writer choosing
  // anything, and that must not quietly turn Enter back into "accept". The
  // hover is drawn by CSS in its own, quieter style, so it never looks like a
  // second selected row beside the keyboard's.
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Scroll selected item into view
  useEffect(() => {
    itemRefs.current[selectedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  // Adjust position to stay within viewport
  const [adjustedPos, setAdjustedPos] = useState<{ top: number; left: number; maxHeight?: number }>(position);
  useEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    setAdjustedPos(placeAtCaret(position, { width: el.offsetWidth, height: Math.min(MAX_HEIGHT, el.scrollHeight + 2) }, visibleViewport()));
  }, [position]);

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    // Only intercept keys when focus is in the editor (or body), not in other panels
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        e.stopPropagation();
        setHasNavigated(true);
        setSelectedIndex(i => (hasNavigated ? Math.min(i + 1, orderedTypes.length - 1) : i));
        break;
      case 'ArrowUp':
        e.preventDefault();
        e.stopPropagation();
        setHasNavigated(true);
        setSelectedIndex(i => (hasNavigated ? Math.max(i - 1, 0) : i));
        break;
      case 'Enter':
        e.preventDefault();
        e.stopPropagation();
        if (hasNavigated || !onInsertBlankLine) onSelect(orderedTypes[selectedIndex]);
        else onInsertBlankLine();
        break;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        onDismiss();
        break;
      default:
        // Any typing key dismisses the picker and passes through to editor
        onDismiss();
        break;
    }
  }, [selectedIndex, hasNavigated, orderedTypes, onSelect, onInsertBlankLine, onDismiss]);

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [handleKeyDown]);

  // Click outside to dismiss
  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onDismiss();
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [onDismiss]);

  return (
    <div
      className="element-picker"
      ref={menuRef}
      style={{ top: adjustedPos.top, left: adjustedPos.left, maxHeight: adjustedPos.maxHeight && Math.min(MAX_HEIGHT, adjustedPos.maxHeight) }}
    >
      <div className="element-picker-header">{t('elementPicker.header')}</div>
      {orderedTypes.map((type, i) => {
        // The menu only opens on a blank line, so the row the line is already
        // on cannot mean "convert" — it means one more line of this element.
        // Say so, rather than leaving it to be discovered (issue #100).
        const shortcut = elementShortcutSpec(type, shortcutOverrides);
        const hint = [
          type === defaultType && onInsertBlankLine ? t('elementPicker.blankLineHint') : '',
          hasNavigated && i === selectedIndex ? '\u23CE' : '',
        ].filter(Boolean).join(' ');
        return (
        <div
          key={type}
          ref={el => { itemRefs.current[i] = el; }}
          className={`element-picker-item${hasNavigated && i === selectedIndex ? ' selected' : ''}`}
          onMouseDown={(e) => { e.preventDefault(); onSelect(type); }}
          title={elementDescription(type)}
        >
          <span className="element-picker-label">{labelFor(type)}</span>
          {/* The shortcut has its own column: the hint column is reserved for
              "blank line" and the Return arrow, and sharing it changed the
              menu's width as the selection moved. */}
          <span className="element-picker-shortcut">{shortcut ? formatShortcut(shortcut) : ''}</span>
          {/* Always rendered, even empty: the hint column is reserved width, so
              a hint appearing or moving between rows never resizes the menu. */}
          <span className="element-picker-hint">{hint}</span>
        </div>
        );
      })}
      {onInsertBlankLine && (
        <div
          className="element-picker-blank"
          onMouseDown={(e) => { e.preventDefault(); onInsertBlankLine(); }}
          title={t('elementPicker.blankLineTitle')}
        >
          <span className="element-picker-label">{t('elementPicker.blankLine')}</span>
          <span className="element-picker-hint">{hasNavigated ? '' : '\u23CE'}</span>
        </div>
      )}
      {onInsertAvRow && (
        <div
          className="element-picker-blank"
          onMouseDown={(e) => { e.preventDefault(); onInsertAvRow(); }}
          title={t('elementPicker.newAvRowTitle')}
        >
          <span className="element-picker-label">{t('elementPicker.newAvRow')}</span>
          <span className="element-picker-hint" />
        </div>
      )}
    </div>
  );
};

export default ElementPicker;
