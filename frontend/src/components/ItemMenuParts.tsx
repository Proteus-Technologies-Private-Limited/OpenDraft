import React from 'react';
import { useTranslation } from 'react-i18next';
import { FaGripVertical, FaThumbtack } from 'react-icons/fa';

/**
 * Pieces shared by the projects list's cards and a project's script rows and
 * cards: the colours an item can be marked with, the row of swatches in its
 * ⋮ menu, the pin shown beside a pinned name and the grip that drags it in
 * Custom Order.
 */

const ITEM_COLORS = [
  '#e06060', '#e89b4f', '#f4d35e', '#6abf69',
  '#4a9eff', '#6fa8dc', '#b58ee0', '#9370DB',
  '#e06c9f', '#d4a373', '#95a5a6', '',
];

/** "Color" and a row of swatches, inside an item's ⋮ menu. */
export const ColorSwatchRow: React.FC<{ value?: string | null; onPick: (color: string) => void }> = ({ value, onPick }) => {
  const { t } = useTranslation('projects');
  return (
    <div className="item-color-row" role="group" aria-label={t('list.color')}>
      <div className="item-color-row-label">{t('list.color')}</div>
      <div className="item-color-row-swatches">
        {ITEM_COLORS.map((c) => {
          const selected = (value || '') === c;
          return (
            <button
              key={c || 'none'}
              type="button"
              role="menuitemradio"
              aria-checked={selected}
              className={`color-picker-swatch${selected ? ' selected' : ''}`}
              style={{ backgroundColor: c || '#555' }}
              onClick={() => onPick(c)}
              title={c || t('list.noColor')}
              aria-label={c || t('list.noColor')}
            >
              {!c && <span className="color-none-x" aria-hidden="true">&#x2715;</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
};

/** The small pin beside a pinned item's name. */
export const PinnedMark: React.FC = () => {
  const { t } = useTranslation('projects');
  return <FaThumbtack className="item-pinned-mark" role="img" aria-label={t('list.pinnedMark')} />;
};

/**
 * The handle that drags an item in Custom Order. `dragProps` are dnd-kit's
 * attributes and listeners, spread onto the button.
 */
export const DragGrip: React.FC<{ dragProps: Record<string, unknown> }> = ({ dragProps }) => {
  const { t } = useTranslation('projects');
  return (
    <button
      type="button"
      className="drag-handle drag-grip"
      title={t('list.dragToReorder')}
      aria-label={t('list.dragToReorder')}
      onClick={(e) => e.stopPropagation()}
      {...dragProps}
    >
      <FaGripVertical aria-hidden="true" />
    </button>
  );
};
