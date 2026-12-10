/**
 * /read/:token — a reader copy, for anyone with its link.
 *
 * No account and no editor: the script as the writer froze it, or for a live
 * copy as they last saved it, laid out like a page, and on any paragraph a
 * place to leave the writer a note. A copy the writer has stopped sharing, or
 * one past its expiry, says so instead.
 *
 * Plugin slots: `reader-gate` stands in for the message when the server
 * refuses the copy (401 or 403), for a plugin's own check; its `retry` loads
 * the copy again, with any headers the plugin passes. `reader-page` is drawn
 * at the top of a copy.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { ApiError } from '../services/api';
import { errorCode, readerCopies, readerFailure, type ReaderCopy, type ReaderFailure } from '../services/readerCopies';
import { PluginSlot } from './PluginSlot';
import { useSlotFilled } from './pluginSlotPanels';
import '../styles/readerCopies.css';

const NAME_KEY = 'opendraft:readerName';

const ReaderPage: React.FC = () => {
  const { token = '' } = useParams<{ token: string }>();
  const { t } = useTranslation(['dialogs', 'common']);
  const [copy, setCopy] = useState<ReaderCopy | null>(null);
  const [failure, setFailure] = useState<ReaderFailure | null>(null);
  // Sent with every request once a `reader-gate` plugin supplies them.
  const [headers, setHeaders] = useState<Record<string, string> | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const gated = useSlotFilled('reader-gate');
  const [open, setOpen] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [name, setName] = useState(() => { try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; } });
  const [sent, setSent] = useState<Set<number>>(new Set());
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

  const send = async (paragraph: number) => {
    if (!draft.trim() || !copy) return;
    setSending(true);
    setSendError(null);
    setNotice(null);
    try {
      await readerCopies.sendFeedback(token, paragraph, draft, name, headers, copy.blocks[paragraph]?.text);
      try { localStorage.setItem(NAME_KEY, name); } catch { /* not kept: the reader types it again */ }
      setSent((prev) => new Set(prev).add(paragraph));
      setDraft('');
      setOpen(null);
    } catch (err) {
      console.warn('[reader] could not send feedback', err);
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 409 && errorCode(err) === 'changed') {
        // A live copy saved again, and this paragraph changed: show the script
        // as it is now. The note stays in the box for the reader to place again.
        setOpen(null);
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

  return (
    <main className="reader-page">
      <PluginSlot slot="reader-page" props={{ token, copy }} />
      <header className="reader-page-header">
        <h1>{copy.title || t('readerPage.untitled')}</h1>
        <p>{copy.mode === 'live' ? t('readerPage.live') : t('readerPage.frozen', { date: new Date(copy.created_at).toLocaleString() })}</p>
        {copy.expires_at && <p>{t('readerPage.expires', { date: new Date(copy.expires_at).toLocaleString() })}</p>}
        <p className="reader-page-hint">{t('readerPage.hint')}</p>
        {notice && <p className="reader-page-notice" role="status">{notice}</p>}
      </header>
      <article className="reader-script">
        {copy.blocks.map((block, index) => (
          <div key={index} className={`reader-block reader-${block.type}${open === index ? ' open' : ''}`}>
            <button type="button" className="reader-block-text" aria-expanded={open === index}
              aria-label={t('readerPage.commentOn', { text: block.text.slice(0, 60) })}
              onClick={() => { setOpen(open === index ? null : index); setSendError(null); }}>
              {block.text}
              {sent.has(index) && <span className="reader-block-sent">{t('readerPage.sentBadge')}</span>}
            </button>
            {open === index && (
              <form className="reader-feedback" onSubmit={(e) => { e.preventDefault(); void send(index); }}>
                <textarea value={draft} maxLength={2000} autoFocus aria-label={t('readerPage.feedbackLabel')}
                  placeholder={t('readerPage.feedbackPlaceholder')} onChange={(e) => setDraft(e.target.value)} />
                <input value={name} maxLength={80} aria-label={t('readerPage.nameLabel')} placeholder={t('readerPage.namePlaceholder')}
                  onChange={(e) => setName(e.target.value)} />
                {sendError && <p className="reader-feedback-error" role="alert">{sendError}</p>}
                <div className="reader-feedback-actions">
                  <button type="button" onClick={() => setOpen(null)}>{t('common:cancel')}</button>
                  <button type="submit" disabled={sending || !draft.trim()}>{t('readerPage.send')}</button>
                </div>
              </form>
            )}
          </div>
        ))}
      </article>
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
