/**
 * Edit → Insert Symbol…: the characters a script needs that a keyboard makes
 * hard to type (utils/symbols), one click each, put in at the cursor. The
 * dialog stays open for the next one; the last used come first.
 */
import React, { useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { insertAtCursor } from './insertAtCursor';
import { SYMBOL_GROUPS, recentSymbols, rememberSymbol, type SymbolGroup } from '../utils/symbols';

interface Props {
  editor: Editor | null;
  onClose: () => void;
}

const SymbolPickerDialog: React.FC<Props> = ({ editor, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const [recent, setRecent] = useState<string[]>(recentSymbols);
  const groupLabel: Record<SymbolGroup, string> = {
    punctuation: t('symbols.groups.punctuation'),
    letters: t('symbols.groups.letters'),
    music: t('symbols.groups.music'),
    currency: t('symbols.groups.currency'),
    math: t('symbols.groups.math'),
    arrows: t('symbols.groups.arrows'),
  };

  const insert = (symbol: string) => {
    if (insertAtCursor(editor, symbol)) setRecent(rememberSymbol(symbol));
  };
  const grid = (symbols: string[]) => (
    <div className="symbol-grid">
      {symbols.map((symbol) => (
        <button key={symbol} type="button" className="symbol-btn" onClick={() => insert(symbol)} title={`U+${symbol.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`}>
          {symbol}
        </button>
      ))}
    </div>
  );

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box symbol-picker-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="symbol-picker-title">
        <div className="dialog-header" id="symbol-picker-title">{t('symbols.title')}</div>
        <div className="dialog-body symbol-picker-body">
          <p className="symbol-picker-note">{t('symbols.intro')}</p>
          {recent.length > 0 && (
            <section>
              <h4>{t('symbols.groups.recent')}</h4>
              {grid(recent)}
            </section>
          )}
          {SYMBOL_GROUPS.map((group) => (
            <section key={group.id}>
              <h4>{groupLabel[group.id]}</h4>
              {grid(group.symbols)}
            </section>
          ))}
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default SymbolPickerDialog;
