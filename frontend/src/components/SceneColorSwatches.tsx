import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The scene colours, in rainbow order, then black, white and none.
 *
 * One list for the Synopsis dialog and the Navigator's inline strip, so a
 * colour picked in either is a colour the other shows as chosen.
 */
const SCENE_COLORS: ReadonlyArray<{ value: string; name: SceneColorName }> = [
  { value: '#8b5cf6', name: 'violet' },
  { value: '#4f46e5', name: 'indigo' },
  { value: '#2563eb', name: 'blue' },
  { value: '#059669', name: 'green' },
  { value: '#eab308', name: 'yellow' },
  { value: '#f97316', name: 'orange' },
  { value: '#ef4444', name: 'red' },
  { value: '#000000', name: 'black' },
  { value: '#ffffff', name: 'white' },
  { value: '', name: 'none' },
];

type SceneColorName = 'violet' | 'indigo' | 'blue' | 'green' | 'yellow' | 'orange' | 'red' | 'black' | 'white' | 'none';

interface SceneColorSwatchesProps {
  value: string;
  /** `source` says whether a listed swatch or the custom picker chose it. */
  onChange: (color: string, source: 'preset' | 'custom') => void;
  /** Offer the system colour picker as well. */
  allowCustom?: boolean;
  /**
   * Report a custom colour when it is chosen rather than for every shade it
   * passes through while dragged. Most pickers choose once, on closing; some
   * systems' pickers choose with every shade.
   */
  customOnClose?: boolean;
  /** Smaller swatches, for the Navigator row. */
  compact?: boolean;
  className?: string;
  /** Focus the chosen swatch on mount, so the strip can be used from the keyboard. */
  autoFocus?: boolean;
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
}

/** Normalised for comparison: stored colours come from many places and cases. */
const same = (a: string, b: string) => (a || '').toLowerCase() === (b || '').toLowerCase();

const SceneColorSwatches: React.FC<SceneColorSwatchesProps> = ({
  value, onChange, allowCustom = true, customOnClose = false, compact = false, className = '', autoFocus = false, onKeyDown,
}) => {
  const customRef = useRef<HTMLInputElement>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => { onChangeRef.current = onChange; });
  // React's onChange on a colour input is the native `input` event, sent while
  // dragging; the native `change` event is the choice. Closing the picker can
  // send one with nothing picked, so a choice counts only after an `input`.
  useEffect(() => {
    const input = customRef.current;
    if (!customOnClose || !input) return;
    let picked = false;
    // Each opening starts afresh, so the last colour can be picked again.
    const open = () => { picked = false; input.value = input.defaultValue; };
    const pick = () => { picked = true; };
    const commit = () => { if (picked) onChangeRef.current(input.value, 'custom'); };
    input.addEventListener('click', open);
    input.addEventListener('input', pick);
    input.addEventListener('change', commit);
    return () => {
      input.removeEventListener('click', open);
      input.removeEventListener('input', pick);
      input.removeEventListener('change', commit);
    };
  }, [customOnClose, allowCustom]);
  const { t } = useTranslation(['story', 'common']);
  const isCustom = !!value && !SCENE_COLORS.some((c) => same(c.value, value));
  return (
    <div
      className={`synopsis-color-swatches${compact ? ' synopsis-color-swatches--compact' : ''} ${className}`.trim()}
      role="radiogroup"
      aria-label={t('synopsis.sceneColor')}
      onKeyDown={(e) => {
        // A radio group moves with the arrow keys.
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
          const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="radio"]'));
          const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
          if (at >= 0) {
            e.preventDefault();
            const forward = e.key === 'ArrowRight' || e.key === 'ArrowDown';
            const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
            const step = (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && rtl ? (forward ? -1 : 1) : (forward ? 1 : -1);
            buttons[(at + step + buttons.length) % buttons.length].focus();
          }
        }
        onKeyDown?.(e);
      }}
    >
      {SCENE_COLORS.map((c) => {
        const selected = same(c.value, value);
        const name = t(`synopsis.colors.${c.name}`);
        return (
          <button
            key={c.name}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={name}
            className={`synopsis-color-swatch${selected ? ' active' : ''}${c.value ? '' : ' synopsis-color-swatch--none'}`}
            style={c.value ? { background: c.value } : undefined}
            onClick={(e) => { e.stopPropagation(); onChange(c.value, 'preset'); }}
            title={name}
            tabIndex={selected || (!value && !c.value) || (isCustom && c.name === 'violet') ? 0 : -1}
            autoFocus={autoFocus && (selected || (isCustom && c.name === 'violet'))}
          />
        );
      })}
      {allowCustom && (
        <label
          className={`synopsis-color-custom${isCustom ? ' active' : ''}`}
          title={t('synopsis.customColor')}
          style={isCustom ? { background: value } : undefined}
          onClick={(e) => e.stopPropagation()}
        >
          <input
            type="color"
            aria-label={t('synopsis.customColor')}
            {...(customOnClose
              // Uncontrolled here, or React would put the value back after each shade while the picker is open.
              ? { defaultValue: value && /^#[0-9a-f]{6}$/i.test(value) ? value : '#000000' }
              : { value: value && /^#[0-9a-f]{6}$/i.test(value) ? value : '#000000' })}
            ref={customRef}
            onChange={(e) => { if (!customOnClose) onChange(e.target.value, 'custom'); }}
          />
          <span aria-hidden="true">+</span>
        </label>
      )}
    </div>
  );
};

export default SceneColorSwatches;
