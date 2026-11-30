/**
 * /read/:token — a frozen reader copy, for anyone with its link.
 *
 * No account and no editor: the script as the writer froze it, laid out like a
 * page, and on any paragraph a place to leave the writer a note. A copy the
 * writer has stopped sharing says so instead.
 */
import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../services/api';
import { readerCopies, type ReaderCopy } from '../services/readerCopies';
import '../styles/readerCopies.css';

const NAME_KEY = 'opendraft:readerName';

const ReaderPage: React.FC = () => {
  const { token = '' } = useParams<{ token: string }>();
  const { t } = useTranslation(['dialogs', 'common']);
  const [copy, setCopy] = useState<ReaderCopy | null>(null);
  const [failure, setFailure] = useState<'gone' | 'error' | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [name, setName] = useState(() => { try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; } });
  const [sent, setSent] = useState<Set<number>>(new Set());
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    readerCopies.read(token)
      .then((result) => { if (!cancelled) { setCopy(result); document.title = result.title || t('readerPage.untitled'); } })
      .catch((err) => { if (!cancelled) setFailure(err instanceof ApiError && err.status === 404 ? 'gone' : 'error'); });
    return () => { cancelled = true; };
  }, [token, t]);

  const send = async (paragraph: number) => {
    if (!draft.trim()) return;
    setSending(true);
    setSendError(null);
    try {
      await readerCopies.sendFeedback(token, paragraph, draft, name);
      try { localStorage.setItem(NAME_KEY, name); } catch { /* not kept: the reader types it again */ }
      setSent((prev) => new Set(prev).add(paragraph));
      setDraft('');
      setOpen(null);
    } catch (err) {
      console.warn('[reader] could not send feedback', err);
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 404) setFailure('gone');
      else setSendError(t(status === 429 ? 'readerPage.tooMany' : status === 503 ? 'readerPage.busy' : 'readerPage.sendFailed'));
    } finally {
      setSending(false);
    }
  };

  if (failure) {
    return (
      <main className="reader-page reader-page--message">
        <p>{t(failure === 'gone' ? 'readerPage.gone' : 'readerPage.loadFailed')}</p>
      </main>
    );
  }
  if (!copy) return <main className="reader-page reader-page--message"><p role="status">{t('readerPage.loading')}</p></main>;

  return (
    <main className="reader-page">
      <header className="reader-page-header">
        <h1>{copy.title || t('readerPage.untitled')}</h1>
        <p>{t('readerPage.frozen', { date: new Date(copy.created_at).toLocaleString() })}</p>
        <p className="reader-page-hint">{t('readerPage.hint')}</p>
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
    </main>
  );
};

export default ReaderPage;
