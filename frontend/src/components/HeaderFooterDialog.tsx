import React, { useCallback, useId, useMemo, useRef, useState } from 'react';
import { ModalOverlay } from './ModalOverlay';
import { useTranslation } from 'react-i18next';
import {
  useEditorStore,
  DEFAULT_PAGE_LAYOUT,
  resolveHeaderFooter,
  resolveHFFields,
} from '../stores/editorStore';
import type { PageLayout, HeaderFooterContent } from '../stores/editorStore';

export type HeaderFooterBand = 'header' | 'footer';

interface HeaderFooterDialogProps {
  onClose: () => void;
  /** Which band to put the caret in when the dialog opens — set when the user
   *  arrives here from the "Header & Footer Settings…" affordance on an
   *  in-place band rather than from the menu. */
  focusBand?: HeaderFooterBand;
}

/** Insertable dynamic fields, in the order Final Draft lists them. */
// The tokens are what gets stored in the template; their labels and hints are looked up by token when drawn.
const FIELD_TOKENS = ['{page}', '{pages}', '{title}', '{date}', '{revision}', '{act-scene-page}'] as const;

function ptToIn(pt: number): number {
  return +(pt / 72).toFixed(3);
}

function inToPt(inches: number): number {
  return Math.round(inches * 72);
}

const POSITIONS: Array<{ key: keyof HeaderFooterContent }> = [
  { key: 'left' },
  { key: 'center' },
  { key: 'right' },
];

const HeaderFooterDialog: React.FC<HeaderFooterDialogProps> = ({ onClose, focusBand }) => {
  const { t } = useTranslation(['format', 'common']);
  const fieldPrefix = useId();
  const fieldText = (token: (typeof FIELD_TOKENS)[number]): { label: string; hint: string } => {
    switch (token) {
      case '{page}': return { label: t('headerFooter.field.page.label'), hint: t('headerFooter.field.page.hint') };
      case '{pages}': return { label: t('headerFooter.field.pages.label'), hint: t('headerFooter.field.pages.hint') };
      case '{title}': return { label: t('headerFooter.field.title.label'), hint: t('headerFooter.field.title.hint') };
      case '{date}': return { label: t('headerFooter.field.date.label'), hint: t('headerFooter.field.date.hint') };
      case '{revision}': return { label: t('headerFooter.field.revision.label'), hint: t('headerFooter.field.revision.hint') };
      case '{act-scene-page}': return { label: t('headerFooter.field.actScenePage.label'), hint: t('headerFooter.field.actScenePage.hint') };
    }
  };
  const positionLabel = (key: keyof HeaderFooterContent): string =>
    key === 'left' ? t('headerFooter.position.left') : key === 'center' ? t('headerFooter.position.center') : t('headerFooter.position.right');
  const { pageLayout, setPageLayout, documentTitle, revisionColor, pageCount } = useEditorStore();

  // Work on a full, gap-free copy so a document saved before any of these
  // fields existed edits as though it had the defaults all along.
  const [layout, setLayout] = useState<PageLayout>(() => ({
    ...pageLayout,
    ...resolveHeaderFooter(pageLayout),
  }));

  // The input the caret was last in, so an "Insert" button knows where to go.
  const lastFocused = useRef<{ band: HeaderFooterBand; pos: keyof HeaderFooterContent } | null>(
    focusBand ? { band: focusBand, pos: 'right' } : null,
  );
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const refKey = (band: HeaderFooterBand, pos: keyof HeaderFooterContent) => `${band}.${pos}`;

  const hf = resolveHeaderFooter(layout);

  const setField = useCallback(
    <K extends keyof PageLayout>(key: K, value: PageLayout[K]) => {
      setLayout((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  const setBandField = useCallback(
    (band: HeaderFooterBand, pos: keyof HeaderFooterContent, value: string) => {
      const key = band === 'header' ? 'headerContent' : 'footerContent';
      setLayout((prev) => ({ ...prev, [key]: { ...prev[key], [pos]: value } }));
    },
    [],
  );

  /** Insert a token at the caret of the last-focused slot, defaulting to the
   *  header's right slot — where the page number lives by convention. */
  const insertField = useCallback(
    (token: string) => {
      const target = lastFocused.current ?? { band: 'header' as const, pos: 'right' as const };
      const input = inputRefs.current[refKey(target.band, target.pos)];
      const key = target.band === 'header' ? 'headerContent' : 'footerContent';
      setLayout((prev) => {
        const current = prev[key][target.pos] ?? '';
        const start = input?.selectionStart ?? current.length;
        const end = input?.selectionEnd ?? current.length;
        const next = current.slice(0, start) + token + current.slice(end);
        // Restore the caret after the inserted token once React has repainted.
        requestAnimationFrame(() => {
          try {
            input?.focus();
            input?.setSelectionRange(start + token.length, start + token.length);
          } catch {
            /* the input may have unmounted — the value is still committed */
          }
        });
        return { ...prev, [key]: { ...prev[key], [target.pos]: next } };
      });
    },
    [],
  );

  // "Show on first page" is a view of the start-page number rather than its own
  // stored flag: the first script page carries `startingPageNumber`, so the band
  // shows there exactly when it starts at or before that number.
  const firstPrinted = hf.startingPageNumber;
  const showsOnFirst = (band: HeaderFooterBand): boolean =>
    (band === 'header' ? hf.headerStartPage : hf.footerStartPage) <= firstPrinted;

  const toggleFirstPage = useCallback(
    (band: HeaderFooterBand, checked: boolean) => {
      const key = band === 'header' ? 'headerStartPage' : 'footerStartPage';
      setLayout((prev) => {
        const first = resolveHeaderFooter(prev).startingPageNumber;
        return { ...prev, [key]: checked ? first : first + 1 };
      });
    },
    [],
  );

  const handleApply = useCallback(() => {
    setPageLayout(layout);
    onClose();
  }, [layout, setPageLayout, onClose]);

  const handleReset = useCallback(() => {
    setLayout((prev) => ({
      ...prev,
      headerContent: { ...DEFAULT_PAGE_LAYOUT.headerContent },
      footerContent: { ...DEFAULT_PAGE_LAYOUT.footerContent },
      headerStartPage: DEFAULT_PAGE_LAYOUT.headerStartPage,
      footerStartPage: DEFAULT_PAGE_LAYOUT.footerStartPage,
      startingPageNumber: DEFAULT_PAGE_LAYOUT.startingPageNumber,
      headerMargin: DEFAULT_PAGE_LAYOUT.headerMargin,
      footerMargin: DEFAULT_PAGE_LAYOUT.footerMargin,
    }));
  }, []);

  // Preview the first two script pages — the pair that shows what the start-page
  // and starting-number settings actually do.
  const preview = useMemo(() => {
    const total = Math.max(1, pageCount || 1) + hf.startingPageNumber - 1;
    return [firstPrinted, firstPrinted + 1].map((printed) => ({
      printed,
      header:
        printed >= hf.headerStartPage
          ? (['left', 'center', 'right'] as const).map((p) =>
              resolveHFFields(hf.headerContent[p], printed, total, documentTitle, revisionColor),
            )
          : null,
      footer:
        printed >= hf.footerStartPage
          ? (['left', 'center', 'right'] as const).map((p) =>
              resolveHFFields(hf.footerContent[p], printed, total, documentTitle, revisionColor),
            )
          : null,
    }));
  }, [hf, firstPrinted, pageCount, documentTitle, revisionColor]);

  const renderBand = (band: HeaderFooterBand) => {
    const content = band === 'header' ? hf.headerContent : hf.footerContent;
    const startKey = band === 'header' ? 'headerStartPage' : 'footerStartPage';
    const marginKey = band === 'header' ? 'headerMargin' : 'footerMargin';
    const startValue = band === 'header' ? hf.headerStartPage : hf.footerStartPage;
    const marginLabel = band === 'header' ? t('headerFooter.distanceFromTop') : t('headerFooter.distanceFromBottom');

    return (
      <div className="hf-section">
        <div className="hf-section-title">{band === 'header' ? t('headerFooter.header') : t('headerFooter.footer')}</div>
        <div className="hf-slot-row">
          {POSITIONS.map(({ key }) => (
            <label key={key} className="hf-slot">
              <span className="hf-slot-label">{positionLabel(key)}</span>
              <input
                ref={(el) => {
                  inputRefs.current[refKey(band, key)] = el;
                }}
                value={content[key]}
                placeholder="—"
                onFocus={() => {
                  lastFocused.current = { band, pos: key };
                }}
                onChange={(e) => setBandField(band, key, e.target.value)}
                autoFocus={focusBand === band && key === 'right'}
              />
            </label>
          ))}
        </div>
        <label className="hf-check">
          <input
            type="checkbox"
            checked={showsOnFirst(band)}
            onChange={(e) => toggleFirstPage(band, e.target.checked)}
          />
          <span>{t('headerFooter.showOnFirst')}</span>
        </label>
        <div className="hf-row-pair">
          <div className="hf-row">
            <label htmlFor={`${fieldPrefix}-${band}-field-0`}>{t('headerFooter.startShowing')}</label>
            <input id={`${fieldPrefix}-${band}-field-0`}
              type="number"
              step="1"
              min="1"
              max="9999"
              value={startValue}
              onChange={(e) => setField(startKey, Math.max(1, parseInt(e.target.value, 10) || 1))}
            />
          </div>
          <div className="hf-row">
            <label htmlFor={`${fieldPrefix}-${band}-field-1`}>{marginLabel}</label>
            <input id={`${fieldPrefix}-${band}-field-1`}
              type="number"
              step="0.05"
              min="0"
              max="2"
              value={ptToIn(layout[marginKey])}
              onChange={(e) => setField(marginKey, inToPt(parseFloat(e.target.value) || 0))}
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box hf-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={t('headerFooter.ariaLabel')}
      >
        <div className="dialog-header">{t('headerFooter.title')}</div>
        <div className="dialog-body">
          <div className="hf-fields">
            <span className="hf-fields-label">{t('headerFooter.insertField')}</span>
            {FIELD_TOKENS.map((token) => (
              <button
                key={token}
                type="button"
                className="hf-field-btn"
                title={t('headerFooter.fieldTitle', { token, hint: fieldText(token).hint })}
                onMouseDown={(e) => e.preventDefault() /* keep the caret in the input */}
                onClick={() => insertField(token)}
              >
                {fieldText(token).label}
              </button>
            ))}
          </div>

          {renderBand('header')}
          {renderBand('footer')}

          <div className="hf-section">
            <div className="hf-section-title">{t('headerFooter.pageNumbering')}</div>
            <div className="hf-row">
              <label htmlFor={`${fieldPrefix}-field-2`}>{t('headerFooter.startNumbering')}</label>
              <input id={`${fieldPrefix}-field-2`}
                type="number"
                step="1"
                min="1"
                max="9999"
                value={hf.startingPageNumber}
                onChange={(e) =>
                  setField('startingPageNumber', Math.max(1, parseInt(e.target.value, 10) || 1))
                }
              />
            </div>
            <div className="hf-hint">
              {t('headerFooter.numberingHint')}
            </div>
          </div>

          <div className="hf-section">
            <div className="hf-section-title">{t('headerFooter.preview')}</div>
            <div className="hf-preview">
              {preview.map((p) => (
                <div key={p.printed} className="hf-preview-page">
                  <div className="hf-preview-band">
                    {p.header
                      ? p.header.map((text, i) => (
                          <span key={i} className={`hf-preview-slot hf-preview-slot-${i}`}>
                            {text}
                          </span>
                        ))
                      : null}
                  </div>
                  <div className="hf-preview-body" aria-hidden="true" />
                  <div className="hf-preview-band">
                    {p.footer
                      ? p.footer.map((text, i) => (
                          <span key={i} className={`hf-preview-slot hf-preview-slot-${i}`}>
                            {text}
                          </span>
                        ))
                      : null}
                  </div>
                  <div className="hf-preview-caption">
                    {p.printed === firstPrinted ? t('headerFooter.firstScriptPage') : t('headerFooter.pageN', { number: p.printed })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="dialog-actions">
          <button className="page-setup-reset" onClick={handleReset}>
            {t('headerFooter.resetDefault')}
          </button>
          <div className="page-setup-spacer" />
          <button onClick={onClose}>{t('common:cancel')}</button>
          <button className="dialog-primary" onClick={handleApply}>
            {t('common:apply')}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default HeaderFooterDialog;
