/**
 * /read/:token — a reader copy, for anyone with its link.
 *
 * No account and no editor: the script as the writer froze it, or for a live
 * copy as they last saved it, laid out like a page, with a place to leave the
 * writer a note on any paragraph, on words selected in one, or on the whole
 * script. It opens with the draft's stage and the writer's questions, if they
 * gave any. A copy the writer has stopped sharing, or one past its expiry, says
 * so instead.
 *
 * Plugin slots: `reader-gate` stands in for the message when the server
 * refuses the copy (401 or 403), for a plugin's own check; its `retry` loads
 * the copy again, with any headers the plugin passes. `reader-page` is drawn
 * at the top of a copy.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { FaRegCommentDots } from 'react-icons/fa';
import { ApiError } from '../services/api';
import { errorCode, readerCopies, readerFailure, requestOf, type ReaderCopy, type ReaderFailure } from '../services/readerCopies';
import { watchReaderSelection, type ReaderSelection } from '../utils/readerSelection';
import { PluginSlot } from './PluginSlot';
import { useSlotFilled } from './pluginSlotPanels';
import '../styles/readerCopies.css';

const NAME_KEY = 'opendraft:readerName';

/** What a note is on: a paragraph, by its place in the copy, or the whole script. */
type Target = number | 'script';

const ReaderPage: React.FC = () => {
  const { token = '' } = useParams<{ token: string }>();
  const { t } = useTranslation(['dialogs', 'common']);
  const [copy, setCopy] = useState<ReaderCopy | null>(null);
  const [failure, setFailure] = useState<ReaderFailure | null>(null);
  // Sent with every request once a `reader-gate` plugin supplies them.
  const [headers, setHeaders] = useState<Record<string, string> | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const gated = useSlotFilled('reader-gate');
  const [open, setOpen] = useState<Target | null>(null);
  // The words the open note is on, when it is not on the whole paragraph.
  const [quote, setQuote] = useState<{ text: string; start: number } | null>(null);
  const [selected, setSelected] = useState<ReaderSelection | null>(null);
  const [draft, setDraft] = useState('');
  const [name, setName] = useState(() => { try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; } });
  const [sent, setSent] = useState<Set<Target>>(new Set());
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  // Said at the top after a live copy is reloaded because it changed under a note.
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setFailure(null);
    readerCopies.read(token, headers)
      .then((result) => { if (!cancelled) { setCopy(result); document.title = result.title || t('readerPage.untitled'); } })
      .catch((err) => {
        if (cancelled) return;
        console.warn('[reader] could not load the copy', err);
        setCopy(null);
        setFailure(readerFailure(err));
      });
    return () => { cancelled = true; };
  }, [token, t, headers, attempt]);

  const retry = useCallback((next?: Record<string, string>) => {
    if (next) setHeaders(next);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!copy) return;
    return watchReaderSelection((index) => copy.blocks[index]?.text, setSelected);
  }, [copy]);

  const openNote = (target: Target | null, words: { text: string; start: number } | null = null) => {
    setOpen(target);
    setQuote(words);
    setSendError(null);
  };

  const openSelected = () => {
    if (!selected || !copy) return;
    const { paragraph, text, start } = selected;
    openNote(paragraph, text === copy.blocks[paragraph]?.text.trim() ? null : { text, start });
    setSelected(null);
    window.getSelection()?.removeAllRanges();
  };

  const send = async (target: Target) => {
    if (!draft.trim() || !copy) return;
    setSending(true);
    setSendError(null);
    setNotice(null);
    try {
      await readerCopies.sendFeedback(token, target === 'script' ? null
        : { paragraph: target, seen: copy.blocks[target].text, ...(quote ? { quote } : {}) }, draft, name, headers);
      try { localStorage.setItem(NAME_KEY, name); } catch { /* not kept: the reader types it again */ }
      setSent((prev) => new Set(prev).add(target));
      setDraft('');
      openNote(null);
    } catch (err) {
      console.warn('[reader] could not send feedback', err);
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 409 && errorCode(err) === 'changed') {
        // A live copy saved again, and this paragraph changed: show the script
        // as it is now. The note stays in the box for the reader to place again.
        openNote(null);
        setSent(new Set());
        setNotice(t('readerPage.changed'));
        retry();
      } else if ([401, 403, 404, 410].includes(status)) setFailure(readerFailure(err));
      else setSendError(t(status === 429 ? 'readerPage.tooMany' : status === 503 ? 'readerPage.busy' : 'readerPage.sendFailed'));
    } finally {
      setSending(false);
    }
  };

  if (failure && typeof failure === 'object' && gated) {
    return (
      <main className="reader-page reader-page--message">
        <PluginSlot slot="reader-gate" props={{ token, status: failure.status, detail: failure.detail, retry }} />
      </main>
    );
  }
  if (failure) {
    const message = typeof failure === 'object' ? 'readerPage.refused'
      : failure === 'gone' ? 'readerPage.gone' : failure === 'expired' ? 'readerPage.expired' : 'readerPage.loadFailed';
    return (
      <main className="reader-page reader-page--message">
        <p>{t(message)}</p>
      </main>
    );
  }
  if (!copy) return <main className="reader-page reader-page--message"><p role="status">{t('readerPage.loading')}</p></main>;

  const asked = requestOf(copy);

  const noteForm = (target: Target) => (
    <form className="reader-feedback" onSubmit={(e) => { e.preventDefault(); void send(target); }}>
      <textarea value={draft} maxLength={2000} autoFocus
        aria-label={target === 'script' ? t('readerPage.wholeScript')
          : quote ? t('readerPage.commentOn', { text: quote.text }) : t('readerPage.feedbackLabel')}
        placeholder={t(target === 'script' ? 'readerPage.wholeScriptPlaceholder' : 'readerPage.feedbackPlaceholder')}
        onChange={(e) => setDraft(e.target.value)} />
      <input value={name} maxLength={80} aria-label={t('readerPage.nameLabel')} placeholder={t('readerPage.namePlaceholder')}
        onChange={(e) => setName(e.target.value)} />
      {sendError && <p className="reader-feedback-error" role="alert">{sendError}</p>}
      <div className="reader-feedback-actions">
        <button type="button" onClick={() => openNote(null)}>{t('common:cancel')}</button>
        <button type="submit" disabled={sending || !draft.trim()}>{t('readerPage.send')}</button>
      </div>
    </form>
  );

  return (
    <main className="reader-page">
      <PluginSlot slot="reader-page" props={{ token, copy }} />
      <header className="reader-page-header">
        <h1>{copy.title || t('readerPage.untitled')}</h1>
        <p>{copy.mode === 'live' ? t('readerPage.live') : t('readerPage.frozen', { date: new Date(copy.created_at).toLocaleString() })}</p>
        {copy.expires_at && <p>{t('readerPage.expires', { date: new Date(copy.expires_at).toLocaleString() })}</p>}
        <p className="reader-page-hint">{t('readerPage.hint')} {t('readerPage.hintSelect')}</p>
        {notice && <p className="reader-page-notice" role="status">{notice}</p>}
      </header>
      {(asked.stage || asked.questions) && (
        <section className="reader-request" aria-labelledby="reader-request-title">
          <h2 id="reader-request-title">{t('readerPage.requestTitle')}</h2>
          {asked.stage && <p>{t('readerPage.stage', { stage: t(`readerStages.${asked.stage}`) })}</p>}
          {asked.questions && <p className="reader-request-questions" dir="auto">{asked.questions}</p>}
        </section>
      )}
      <article className="reader-script">
        {copy.blocks.map((block, index) => (
          <div key={index} className={`reader-block reader-${block.type}${open === index ? ' open' : ''}`}>
            {/* The text is for the pointer and for selecting in; the button beside it is for the keyboard and screen readers. */}
            <div className="reader-block-line">
              <div className="reader-block-text" data-paragraph={index}
                onClick={(e) => {
                  // The end of a drag or a double click selects words instead.
                  if (e.detail > 1 || !window.getSelection()?.isCollapsed) return;
                  openNote(open === index ? null : index);
                }}>
                {open === index && quote ? (
                  <>
                    {block.text.slice(0, quote.start)}
                    <mark>{quote.text}</mark>
                    {block.text.slice(quote.start + quote.text.length)}
                  </>
                ) : block.text}
              </div>
              <button type="button" className="reader-block-comment" aria-expanded={open === index}
                aria-label={t('readerPage.commentOn', { text: block.text.slice(0, 60) })}
                onClick={() => openNote(open === index ? null : index)}>
                <FaRegCommentDots aria-hidden="true" />
              </button>
            </div>
            {sent.has(index) && <span className="reader-block-sent">{t('readerPage.sentBadge')}</span>}
            {open === index && noteForm(index)}
          </div>
        ))}
      </article>
      <section className="reader-whole-script">
        {/* The questions again, where a reader who has finished answers them. */}
        {open === 'script' && asked.questions && <p className="reader-request-questions" dir="auto">{asked.questions}</p>}
        {open === 'script' ? noteForm('script') : (
          <button type="button" onClick={() => openNote('script')}>{t('readerPage.wholeScript')}</button>
        )}
        {sent.has('script') && <span className="reader-block-sent">{t('readerPage.sentBadge')}</span>}
      </section>
      {selected && (
        <div className="reader-selection-bar" data-selection-bar>
          {/* Kept from taking the focus, which would clear the selection it is about. */}
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={openSelected}>
            {t('readerPage.commentOn', { text: selected.text.length > 60 ? `${selected.text.slice(0, 60)}…` : selected.text })}
          </button>
        </div>
      )}
      {copy.show_credit && (
        <footer className="reader-page-footer">
          <Trans
            i18nKey="readerPage.writtenIn"
            ns="dialogs"
            components={{
              brand: <a href="https://open-draft.com" target="_blank" rel="noopener noreferrer" />,
            }}
          />
        </footer>
      )}
    </main>
  );
};

export default ReaderPage;
