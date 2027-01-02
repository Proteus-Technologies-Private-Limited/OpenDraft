import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { searchCommands, type PaletteCommand } from '../utils/commandPalette';
import '../styles/commandPalette.css';

interface CommandPaletteProps {
  commands: PaletteCommand[];
  onRun: (command: PaletteCommand) => void;
  onClose: () => void;
  /** Opens Find for the script itself, which this box does not search. */
  onFindInScript?: () => void;
}

const PAGE = 8;

/** A search box over every menu command (issue #634). The keyboard stays in the box; the arrows move the choice. */
const CommandPalette: React.FC<CommandPaletteProps> = ({ commands, onRun, onClose, onFindInScript }) => {
  const { t } = useTranslation('menu');
  const id = useId();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const results = useMemo(() => searchCommands(commands, query), [commands, query]);
  // The list is live, so it can shrink under the choice.
  const current = Math.min(selected, results.length - 1);
  const optionId = (index: number) => `${id}-option-${index}`;

  useLayoutEffect(() => {
    listRef.current?.children[current]?.scrollIntoView({ block: 'nearest' });
  }, [current, query]);

  const run = (command: PaletteCommand | undefined) => {
    if (command && !command.item.disabled) onRun(command);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Enter and the arrows belong to the input method while it is composing.
    if (e.nativeEvent.isComposing || !results.length) return;
    const last = results.length - 1;
    const next = {
      ArrowDown: current === last ? 0 : current + 1,
      ArrowUp: current === 0 ? last : current - 1,
      PageDown: Math.min(current + PAGE, last),
      PageUp: Math.max(current - PAGE, 0),
    }[e.key];
    if (next !== undefined) {
      e.preventDefault();
      setSelected(next);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(results[current]);
    }
  };

  const title = t('help.commandPalette').replace(/(…|\.\.\.)$/, '');

  return createPortal(
    <ModalOverlay className="dialog-overlay command-palette-overlay" dialogLabel={title} onClick={onClose}>
      <div className="dialog-box command-palette" onClick={(e) => e.stopPropagation()}>
        <div className="command-palette-box">
        <span className="command-palette-chip" aria-hidden="true">{t('palette.commands')}</span>
        <input
          type="text"
          role="combobox"
          aria-label={title}
          aria-expanded={results.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={results.length ? optionId(current) : undefined}
          className="command-palette-input"
          placeholder={t('help.commandPalette')}
          value={query}
          autoFocus
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          onChange={(e) => { setQuery(e.target.value); setSelected(0); }}
          onKeyDown={onKeyDown}
        />
        </div>
        <ul id={`${id}-list`} ref={listRef} role="listbox" aria-label={title} className="command-palette-list">
          {results.map(({ id: key, label, path, item }, index) => (
            <li
              key={key}
              id={optionId(index)}
              role="option"
              aria-selected={index === current}
              aria-checked={item.checked}
              aria-disabled={item.disabled || undefined}
              className="command-palette-item"
              title={item.title}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => run(results[index])}
            >
              <span className="command-palette-icon" aria-hidden="true">{item.icon}</span>
              <span className="command-palette-text">
                <span className="command-palette-label">{item.checked ? `✓ ${label}` : label}</span>
                <span className="command-palette-path">{path.join(' › ')}</span>
              </span>
              {item.shortcut && <span className="command-palette-keys">{item.shortcut}</span>}
            </li>
          ))}
        </ul>
        {onFindInScript && (
          <div className="command-palette-foot">
            <span>{t('palette.commandsOnly')}</span>
            <button type="button" onClick={onFindInScript}>{t('palette.findInScript')}</button>
          </div>
        )}
        <div role="status" className={results.length ? undefined : 'command-palette-empty'}>
          {results.length ? '' : t('palette.nothing', { query: query.trim() })}
        </div>
      </div>
    </ModalOverlay>,
    document.body,
  );
};

export default CommandPalette;
