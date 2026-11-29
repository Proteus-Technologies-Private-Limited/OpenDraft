/**
 * File → Share a Reader Copy…
 *
 * Freeze the script as it stands into a copy on the writer's cloud account and
 * share its link (services/readerCopies). The writer sees each copy's link, the
 * feedback readers left on its paragraphs, and can stop sharing it.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor, JSONContent } from '@tiptap/react';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { dispatchApiEvent } from '../services/api';
import { readerCopies, readerLink, type ReaderCopySummary, type ReaderFeedback } from '../services/readerCopies';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { useSettingsStore } from '../stores/settingsStore';
import '../styles/readerCopies.css';

const without = <T,>(map: Record<string, T>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(map).filter(([k]) => k !== key));

const ReaderCopiesDialog: React.FC<{ editor: Editor; onClose: () => void }> = ({ editor, onClose }) => {
  const { t } = useTranslation(['dialogs', 'common']);
  const signedIn = useSettingsStore((s) => Boolean(s.collabAuth.accessToken && s.collabAuth.user && s.authVerified));
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const projectId = useProjectStore((s) => s.currentProject?.id);
  const scriptId = useProjectStore((s) => s.currentScriptId);
  const [copies, setCopies] = useState<ReaderCopySummary[] | null>(null);
  const [thisScript, setThisScript] = useState(Boolean(scriptId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, ReaderFeedback[] | 'loading'>>({});
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setCopies(await readerCopies.list());
    } catch (err) {
      console.error('[reader copies] could not list them', err);
      setError(t('readerCopies.loadFailed'));
    }
  }, [t]);
  useEffect(() => { if (signedIn) void load(); }, [signedIn, load]);

  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      const made = await readerCopies.create(documentTitle || t('readerPage.untitled'), editor.getJSON() as JSONContent,
        { ...(projectId ? { project_id: projectId } : {}), ...(scriptId ? { script_id: scriptId } : {}) });
      setCopies((prev) => [made, ...(prev ?? [])]);
      await copyLink(made.token);
    } catch (err) {
      console.error('[reader copies] could not make one', err);
      setError(err instanceof Error ? err.message : t('readerCopies.makeFailed'));
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async (token: string) => {
    try {
      await navigator.clipboard.writeText(readerLink(token));
      showToast(t('readerCopies.linkCopied'), 'success');
    } catch {
      // The link is shown in its box to copy by hand.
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
      setError(t('readerCopies.feedbackFailed'));
    }
  };

  const revoke = async (token: string) => {
    setConfirming(null);
    try {
      const updated = await readerCopies.revoke(token);
      setCopies((prev) => (prev ?? []).map((c) => (c.token === token ? updated : c)));
      showToast(t('readerCopies.revoked'), 'success');
    } catch (err) {
      console.error('[reader copies] could not stop sharing', err);
      setError(t('readerCopies.revokeFailed'));
    }
  };

  const shown = (copies ?? []).filter((c) => !thisScript || c.source.script_id === scriptId);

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
              <button type="button" className="dialog-btn dialog-btn-primary" disabled={busy} onClick={() => void make()}>
                {t('readerCopies.make')}
              </button>
              {error && <p className="reader-copies-error" role="alert">{error}</p>}
              {scriptId && (
                <label className="reader-copy-meta" style={{ display: 'block', marginTop: 12 }}>
                  <input type="checkbox" checked={thisScript} onChange={(e) => setThisScript(e.target.checked)} />
                  {' '}{t('readerCopies.thisScriptOnly')}
                </label>
              )}
              {copies === null ? <p role="status">{t('readerCopies.loading')}</p>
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
                                onFocus={(e) => e.target.select()} />
                              <button type="button" className="dialog-btn" onClick={() => void copyLink(copy.token)}>{t('readerCopies.copyLink')}</button>
                            </div>
                          )}
                          <div className="reader-copy-actions">
                            <button type="button" className="dialog-btn" disabled={copy.feedback_count === 0}
                              aria-expanded={Boolean(items)} onClick={() => void toggleFeedback(copy.token)}>
                              {t(items ? 'readerCopies.hideFeedback' : 'readerCopies.showFeedback')}
                            </button>
                            {!copy.revoked_at && (confirming === copy.token ? (
                              <>
                                <button type="button" className="dialog-btn" onClick={() => void revoke(copy.token)}>{t('readerCopies.confirmStop')}</button>
                                <button type="button" className="dialog-btn" onClick={() => setConfirming(null)}>{t('common:cancel')}</button>
                              </>
                            ) : (
                              <button type="button" className="dialog-btn" onClick={() => setConfirming(copy.token)}>{t('readerCopies.stop')}</button>
                            ))}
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
