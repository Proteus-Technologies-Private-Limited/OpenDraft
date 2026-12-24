import React, { useRef, useCallback, useEffect } from 'react';
import DOMPurify from 'dompurify';
import { useTranslation } from 'react-i18next';

interface MiniRichTextProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  /** Minimum height in px */
  minHeight?: number;
  /** Name for screen readers, where no label is tied to the field. */
  label?: string;
}

const PURIFY_CONFIG = {
  ALLOWED_TAGS: ['b', 'i', 'u', 'strong', 'em', 'ul', 'li', 'br', 'div', 'span', 'p'],
  ALLOWED_ATTR: ['style'],
};

/**
 * Lightweight rich text editor for character profile fields.
 * Uses contentEditable with execCommand for B / I / U / bullet list.
 * Stores content as HTML string.
 */
const MiniRichText: React.FC<MiniRichTextProps> = ({
  value,
  onChange,
  placeholder = '',
  minHeight = 60,
  label,
}) => {
  const { t } = useTranslation('toolbar');
  const editorRef = useRef<HTMLDivElement>(null);
  // The last value typed here. Compared by value rather than flagged: leaving
  // the field reports a value that may be no change, and a flag left standing
  // would then hide the next change from outside.
  const typed = useRef<string | null>(null);

  // Sync external value → DOM (only when value changes externally)
  useEffect(() => {
    if (value === typed.current) return;
    typed.current = null;
    const el = editorRef.current;
    if (el && el.innerHTML !== value) {
      el.innerHTML = DOMPurify.sanitize(value, PURIFY_CONFIG);
    }
  }, [value]);

  const handleInput = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    typed.current = el.innerHTML;
    onChange(el.innerHTML);
  }, [onChange]);

  const exec = useCallback((cmd: string, val?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, val);
    // Trigger update
    handleInput();
  }, [handleInput]);

  const isActive = useCallback((cmd: string): boolean => {
    return document.queryCommandState(cmd);
  }, []);

  // Prevent losing focus on toolbar click
  const handleToolbarMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
  }, []);

  return (
    <div className="mini-rt-wrapper">
      <div className="mini-rt-toolbar" onMouseDown={handleToolbarMouseDown}>
        <button
          className={`mini-rt-btn${isActive('bold') ? ' active' : ''}`}
          onClick={() => exec('bold')}
          title={t('richText.bold')}
          type="button"
        >
          <strong>B</strong>
        </button>
        <button
          className={`mini-rt-btn${isActive('italic') ? ' active' : ''}`}
          onClick={() => exec('italic')}
          title={t('richText.italic')}
          type="button"
        >
          <em>I</em>
        </button>
        <button
          className={`mini-rt-btn${isActive('underline') ? ' active' : ''}`}
          onClick={() => exec('underline')}
          title={t('richText.underline')}
          type="button"
        >
          <u>U</u>
        </button>
        <span className="mini-rt-sep" />
        <button
          className={`mini-rt-btn${isActive('insertUnorderedList') ? ' active' : ''}`}
          onClick={() => exec('insertUnorderedList')}
          title={t('richText.bulletList')}
          type="button"
        >
          &#8226;
        </button>
      </div>
      <div
        ref={editorRef}
        className="mini-rt-editor"
        contentEditable
        role={label ? 'textbox' : undefined}
        aria-multiline={label ? true : undefined}
        aria-label={label}
        data-placeholder={placeholder}
        onInput={handleInput}
        onBlur={handleInput}
        style={{ minHeight }}
      />
    </div>
  );
};

export default MiniRichText;
