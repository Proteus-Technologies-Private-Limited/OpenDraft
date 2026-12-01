/**
 * File → Share a Reader Copy…
 *
 * Freeze the script as it stands into a copy on the writer's cloud account and
 * share its link (services/readerCopies). The writer sees each copy's link, the
 * feedback readers left on its paragraphs, and can stop sharing it.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor, JSONContent } from '@tiptap/react';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { ApiError, dispatchApiEvent } from '../services/api';
import { readerCopies, readerLink, type ReaderCopySummary, type ReaderFeedback } from '../services/readerCopies';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { useSettingsStore } from '../stores/settingsStore';
import '../styles/readerCopies.css';

const without = <T,>(map: Record<string, T>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(map).filter(([k]) => k !== key));

type Failure = 'readerCopies.makeFailed' | 'readerCopies.loadFailed' | 'readerCopies.feedbackFailed'
  | 'readerCopies.revokeFailed' | 'readerCopies.deleteNoteFailed' | 'readerCopies.deleteFailed';

/** What went wrong, in the writer's language; null when another dialog (sign-in, quota) already said so. */
function failureKey(err: unknown, fallback: Failure) {
  if (err instanceof ApiError) {
    if (err.handled) return null;
    if (err.status === 503) return 'readerCopies.busy' as const;
    if (err.status === 413) return 'readerCopies.tooLong' as const;
  }
  return fallback;
}

const ReaderCopiesDialog: React.FC<{ editor: Editor; onClose: () => void }> = ({ editor, onClose }) => {
  const { t } = useTranslation(['dialogs', 'common']);
  const signedIn = useSettingsStore((s) => Boolean(s.collabAuth.accessToken && s.collabAuth.user && s.authVerified));
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const projectId = useProjectStore((s) => s.currentProject?.id);
  const scriptId = useProjectStore((s) => s.currentScriptId);
  const [copies, setCopies] = useState<ReaderCopySummary[] | 'failed' | null>(null);
  const [thisScript, setThisScript] = useState(Boolean(scriptId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copyByHand, setCopyByHand] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, ReaderFeedback[] | 'loading'>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const linkFields = useRef(new Map<string, HTMLInputElement>());

  const fail = useCallback((err: unknown, fallback: Failure) => {
    const key = failureKey(err, fallback);
    setError(key && t(key));
  }, [t]);

  const load = useCallback(async () => {
    setCopies(null);
    try {
      setCopies(await readerCopies.list());
    } catch (err) {
      console.error('[reader copies] could not list them', err);
      setCopies('failed');
      fail(err, 'readerCopies.loadFailed');
    }
  }, [fail]);
  useEffect(() => { if (signedIn) void load(); }, [signedIn, load]);

  const make = async () => {
    if (!scriptId) return;
    setBusy(true);
    setError(null);
    try {
      const made = await readerCopies.create(documentTitle || t('readerPage.untitled'), editor.getJSON() as JSONContent,
        { ...(projectId ? { project_id: projectId } : {}), script_id: scriptId });
      setCopies((prev) => [made, ...(Array.isArray(prev) ? prev : [])]);
      await copyLink(made.token);
    } catch (err) {
      console.error('[reader copies] could not make one', err);
      fail(err, 'readerCopies.makeFailed');
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async (token: string) => {
    try {
      await navigator.clipboard.writeText(readerLink(token));
      setCopyByHand(null);
      showToast(t('readerCopies.linkCopied'), 'success');
    } catch (err) {
      console.warn('[reader copies] could not copy the link', err);
      setCopyByHand(token);
      // Select the link for copying by hand, once its row is on screen.
      requestAnimationFrame(() => {
        const field = linkFields.current.get(token);
        field?.focus();
        field?.select();
      });
    }
  };

  const toggleFeedback = async (token: string) => {
    if (feedback[token]) {
      setFeedback((prev) => without(prev, token));
      return;
    }
    setFeedback((prev) => ({ ...prev, [token]: 'loading' }));
    try {
      const result = await readerCopies.feedback(token);
      setFeedback((prev) => ({ ...prev, [token]: result.feedback }));
    } catch (err) {
      console.error('[reader copies] could not read the feedback', err);
      setFeedback((prev) => without(prev, token));
      fail(err, 'readerCopies.feedbackFailed');
    }
  };

  const deleteNote = async (token: string, id: string) => {
    try {
      const updated = await readerCopies.deleteFeedback(token, id);
      setCopies((prev) => (Array.isArray(prev) ? prev.map((c) => (c.token === token ? updated : c)) : prev));
      setFeedback((prev) => {
        const items = prev[token];
        return Array.isArray(items) ? { ...prev, [token]: items.filter((item) => item.id !== id) } : prev;
      });
    } catch (err) {
      console.error('[reader copies] could not delete a note', err);
      fail(err, 'readerCopies.deleteNoteFailed');
    }
  };

  const revoke = async (token: string) => {
    setConfirming(null);
    try {
      const updated = await readerCopies.revoke(token);
      setCopies((prev) => (Array.isArray(prev) ? prev.map((c) => (c.token === token ? updated : c)) : prev));
      showToast(t('readerCopies.revoked'), 'success');
    } catch (err) {
      console.error('[reader copies] could not stop sharing', err);
      fail(err, 'readerCopies.revokeFailed');
    }
  };

  const forget = async (token: string) => {
    setConfirming(null);
    try {
      await readerCopies.forget(token);
      setCopies((prev) => (Array.isArray(prev) ? prev.filter((c) => c.token !== token) : prev));
      setFeedback((prev) => without(prev, token));
    } catch (err) {
      console.error('[reader copies] could not delete a copy', err);
      fail(err, 'readerCopies.deleteFailed');
    }
  };

  const shown = (Array.isArray(copies) ? copies : []).filter((c) => !thisScript || c.source.script_id === scriptId);

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box reader-copies" role="dialog" aria-modal="true" aria-labelledby="reader-copies-title"
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
        <div className="dialog-header" id="reader-copies-title">{t('readerCopies.title')}</div>
        <div className="dialog-body">
          <p className="reader-copies-intro">{t('readerCopies.intro')}</p>
          {!signedIn ? (
            <>
              <p>{t('readerCopies.signIn')}</p>
              <button type="button" className="dialog-btn dialog-btn-primary"
                onClick={() => dispatchApiEvent('opendraft:auth-required')}>{t('readerCopies.signInButton')}</button>
            </>
          ) : (
            <>
              <button type="button" className="dialog-btn dialog-btn-primary" disabled={busy || !scriptId} onClick={() => void make()}>
                {t('readerCopies.make')}
              </button>
              {!scriptId && <p className="reader-copy-meta">{t('readerCopies.saveFirst')}</p>}
              {error && <p className="reader-copies-error" role="alert">{error}</p>}
              {copyByHand && <p className="reader-copy-meta" role="status">{t('readerCopies.copyByHand')}</p>}
              {scriptId && (
                <label className="reader-copy-meta" style={{ display: 'block', marginTop: 12 }}>
                  <input type="checkbox" checked={thisScript} onChange={(e) => setThisScript(e.target.checked)} />
                  {' '}{t('readerCopies.thisScriptOnly')}
                </label>
              )}
              {copies === null ? <p role="status">{t('readerCopies.loading')}</p>
                : copies === 'failed' ? (
                  <button type="button" className="dialog-btn" onClick={() => { setError(null); void load(); }}>{t('readerCopies.retry')}</button>
                )
                : shown.length === 0 ? <p className="reader-copies-empty">{t('readerCopies.empty')}</p>
                : (
                  <ul className="reader-copies-list">
                    {shown.map((copy) => {
                      const items = feedback[copy.token];
                      return (
                        <li key={copy.token}>
                          <div className="reader-copy-head">
                            <span className="reader-copy-title">{copy.title}</span>
                            <span className="reader-copy-meta">
                              {t('readerCopies.made', { date: new Date(copy.created_at).toLocaleString() })}
                              {' · '}{t('readerCopies.feedbackCount', { count: copy.feedback_count })}
                              {copy.revoked_at && <> · {t('readerCopies.notShared')}</>}
                            </span>
                          </div>
                          {!copy.revoked_at && (
                            <div className="reader-copy-link">
                              <input readOnly value={readerLink(copy.token)} aria-label={t('readerCopies.link')}
                                ref={(field) => { if (field) linkFields.current.set(copy.token, field); else linkFields.current.delete(copy.token); }}
                                onFocus={(e) => e.target.select()} />
                              <button type="button" className="dialog-btn" onClick={() => void copyLink(copy.token)}>{t('readerCopies.copyLink')}</button>
                            </div>
                          )}
                          <div className="reader-copy-actions">
                            <button type="button" className="dialog-btn" disabled={copy.feedback_count === 0 && !items}
                              aria-expanded={Boolean(items)} onClick={() => void toggleFeedback(copy.token)}>
                              {t(items ? 'readerCopies.hideFeedback' : 'readerCopies.showFeedback')}
                            </button>
                            {confirming === copy.token ? (
                              <>
                                <button type="button" className="dialog-btn"
                                  onClick={() => void (copy.revoked_at ? forget(copy.token) : revoke(copy.token))}>
                                  {t(copy.revoked_at ? 'readerCopies.confirmDelete' : 'readerCopies.confirmStop')}
                                </button>
                                <button type="button" className="dialog-btn" onClick={() => setConfirming(null)}>{t('common:cancel')}</button>
                              </>
                            ) : (
                              <button type="button" className="dialog-btn" onClick={() => setConfirming(copy.token)}>
                                {t(copy.revoked_at ? 'readerCopies.delete' : 'readerCopies.stop')}
                              </button>
                            )}
                          </div>
                          {items === 'loading' && <p role="status" className="reader-copy-meta">{t('readerCopies.loading')}</p>}
                          {Array.isArray(items) && (
                            <ul className="reader-copy-feedback">
                              {items.map((item) => (
                                <li key={item.id}>
                                  {item.paragraph_text && <blockquote>{item.paragraph_text}</blockquote>}
                                  <span>{item.text}</span>
                                  <span className="reader-copy-meta">
                                    {item.name || t('readerCopies.anonymous')} · {new Date(item.created_at).toLocaleString()}
                                    {' '}
                                    <button type="button" className="dialog-btn" onClick={() => void deleteNote(copy.token, item.id)}>
                                      {t('readerCopies.deleteNote')}
                                    </button>
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
            </>
          )}
        </div>
        <div className="dialog-footer">
          <div style={{ flex: 1 }} />
          <button type="button" className="dialog-btn" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default ReaderCopiesDialog;
