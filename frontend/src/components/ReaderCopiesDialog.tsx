/**
 * File → Versions → Share a Reader Copy…
 *
 * Share the script by a link on the writer's cloud account
 * (services/readerCopies): a frozen copy of it as it stands (the default), or
 * a live one that always shows it as last saved, with an optional expiry. The
 * writer sees each copy's link and the feedback readers left, can add that to
 * the open script's notes (utils/readerFeedbackNotes), change the copy's
 * expiry and stop sharing it. A copy can open with the draft's stage and the
 * writer's questions, so readers know which notes would help.
 *
 * A second tab keeps the rota of the writer's group (WritingGroup), whose notes
 * come back on these copies.
 *
 * Plugin slot `reader-copy-row` is drawn under each copy, with `{ copy, refresh }`.
 * When a plugin's gate refuses the writer with a 403 and a `detail.message`,
 * that message is shown in place of the generic failure.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor, JSONContent } from '@tiptap/react';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { ApiError, dispatchApiEvent } from '../services/api';
import {
  errorCode, expiryChoiceFor, expiryTime, readCreditPreference, readerCopies, readerLink, refusalMessage, requestOf,
  writeCreditPreference, QUESTIONS_MAX, READER_STAGES,
  type Expiry, type ExpiryChoice, type ReaderCopyMode, type ReaderCopySummary, type ReaderFeedback, type ReaderRequest, type ReaderStage,
} from '../services/readerCopies';
import { cloudCounterpart, supportsDeviceSync } from '../services/deviceProjectSync';
import { PluginSlot } from './PluginSlot';
import { StoryPanelTabs } from './StoryPanelParts';
import WritingGroup from './WritingGroup';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { addedFeedbackIds, addFeedbackNotes } from '../utils/readerFeedbackNotes';
import { useSettingsStore } from '../stores/settingsStore';
import '../styles/readerCopies.css';

const without = <T,>(map: Record<string, T>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(map).filter(([k]) => k !== key));

type Failure = 'readerCopies.makeFailed' | 'readerCopies.loadFailed' | 'readerCopies.feedbackFailed'
  | 'readerCopies.revokeFailed' | 'readerCopies.deleteNoteFailed' | 'readerCopies.deleteFailed'
  | 'readerCopies.expiryFailed' | 'readerCopies.questionsFailed' | 'readerCopies.creditFailed';

const NO_EXPIRY: Expiry = { choice: 'never', date: '' };
const NO_REQUEST: ReaderRequest = { stage: null, questions: '' };

/** Today's date where the writer is, for the date field's lower bound. */
function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

const ExpiryPicker: React.FC<{ value: Expiry; onChange: (value: Expiry) => void; id: string }> = ({ value, onChange, id }) => {
  const { t } = useTranslation('dialogs');
  return (
    <span className="reader-copy-expiry">
      <label htmlFor={`${id}-choice`}>{t('readerCopies.expiryLabel')}</label>
      <select id={`${id}-choice`} value={value.choice} onChange={(e) => onChange({ ...value, choice: e.target.value as ExpiryChoice })}>
        <option value="never">{t('readerCopies.expiryNever')}</option>
        <option value="7">{t('readerCopies.expiry7')}</option>
        <option value="30">{t('readerCopies.expiry30')}</option>
        <option value="date">{t('readerCopies.expiryDate')}</option>
      </select>
      {value.choice === 'date' && (
        <input type="date" min={today()} value={value.date} aria-label={t('readerCopies.expiryDateLabel')}
          onChange={(e) => onChange({ ...value, date: e.target.value })} />
      )}
    </span>
  );
};

const RequestFields: React.FC<{ value: ReaderRequest; onChange: (value: ReaderRequest) => void; id: string }> = ({ value, onChange, id }) => {
  const { t } = useTranslation('dialogs');
  return (
    <div className="reader-copy-request">
      <span className="reader-copy-expiry">
        <label htmlFor={`${id}-stage`}>{t('readerCopies.stageLabel')}</label>
        <select id={`${id}-stage`} value={value.stage ?? ''}
          onChange={(e) => onChange({ ...value, stage: (e.target.value || null) as ReaderStage | null })}>
          <option value="">{t('readerCopies.stageNone')}</option>
          {READER_STAGES.map((stage) => <option key={stage} value={stage}>{t(`readerStages.${stage}`)}</option>)}
        </select>
      </span>
      <label htmlFor={`${id}-questions`}>{t('readerCopies.questionsLabel')}</label>
      <textarea id={`${id}-questions`} rows={3} dir="auto" value={value.questions} maxLength={QUESTIONS_MAX}
        placeholder={t('readerCopies.questionsPlaceholder')}
        onChange={(e) => onChange({ ...value, questions: e.target.value })} />
    </div>
  );
};

/** The paragraph a note is on, with the words the reader selected in it marked. */
const QuotedParagraph: React.FC<{ item: ReaderFeedback }> = ({ item }) => {
  const text = item.paragraph_text ?? '';
  const { quote } = item;
  if (!quote) return <>{text}</>;
  const at = text.startsWith(quote, item.quote_start ?? 0) ? item.quote_start ?? 0 : text.indexOf(quote);
  // Past the part of a long paragraph the server keeps.
  if (at < 0) return <mark>{quote}</mark>;
  return <>{text.slice(0, at)}<mark>{quote}</mark>{text.slice(at + quote.length)}</>;
};

/** What went wrong, in the writer's language; null when another dialog (sign-in, quota) already said so. */
function failureKey(err: unknown, fallback: Failure, live = false) {
  if (err instanceof ApiError) {
    if (err.handled) return null;
    if (err.status === 503) return 'readerCopies.busy' as const;
    if (err.status === 413) return 'readerCopies.tooLong' as const;
    if (live && fallback === 'readerCopies.makeFailed' && errorCode(err) === 'live_source_missing') return 'readerCopies.liveUnavailable' as const;
  }
  return fallback;
}

const ReaderCopiesDialog: React.FC<{ editor: Editor; onClose: () => void }> = ({ editor, onClose }) => {
  const { t } = useTranslation(['dialogs', 'common']);
  const signedIn = useSettingsStore((s) => Boolean(s.collabAuth.accessToken && s.collabAuth.user && s.authVerified));
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const projectId = useProjectStore((s) => s.currentProject?.id);
  const scriptId = useProjectStore((s) => s.currentScriptId);
  const notes = useEditorStore((s) => s.notes);
  const generalNotes = useEditorStore((s) => s.generalNotes);
  const inNotes = useMemo(() => addedFeedbackIds([...notes, ...generalNotes]), [notes, generalNotes]);
  const [copies, setCopies] = useState<ReaderCopySummary[] | 'failed' | null>(null);
  const [tab, setTab] = useState<'copies' | 'group'>('copies');
  const [thisScript, setThisScript] = useState(Boolean(scriptId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copyByHand, setCopyByHand] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, ReaderFeedback[] | 'loading'>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const [mode, setMode] = useState<ReaderCopyMode>('frozen');
  const [expiry, setExpiry] = useState<Expiry>(NO_EXPIRY);
  const [showCredit, setShowCredit] = useState(() => readCreditPreference());
  // The copy whose expiry is being changed, the choice so far, and the one it opened with.
  const [editing, setEditing] = useState<{ token: string; expiry: Expiry; initial: Expiry } | null>(null);
  const [request, setRequest] = useState<ReaderRequest>(NO_REQUEST);
  // The copy whose stage and questions are being changed.
  const [asking, setAsking] = useState<{ token: string; request: ReaderRequest } | null>(null);
  const linkFields = useRef(new Map<string, HTMLInputElement>());

  const fail = useCallback((err: unknown, fallback: Failure, live = false) => {
    // A plugin that refuses the writer says why; show that rather than "could not".
    const refused = refusalMessage(err);
    if (refused) {
      setError(refused);
      return;
    }
    const key = failureKey(err, fallback, live);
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
    const expiresAt = expiryTime(expiry);
    if (expiresAt === undefined) {
      setError(t('readerCopies.expiryPast'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // On the server a device project is its synced cloud counterpart: a
      // live copy is read from there, so one that does not sync cannot have one.
      const sourceProject = projectId && supportsDeviceSync() ? await cloudCounterpart(projectId) : projectId;
      if (mode === 'live' && !sourceProject) {
        setError(t('readerCopies.liveUnavailable'));
        return;
      }
      const made = await readerCopies.create(documentTitle || t('readerPage.untitled'), editor.getJSON() as JSONContent,
        { ...(sourceProject ? { project_id: sourceProject } : {}), script_id: scriptId }, { mode, expiresAt, showCredit, request });
      setCopies((prev) => [made, ...(Array.isArray(prev) ? prev : [])]);
      await copyLink(made.token);
    } catch (err) {
      console.error('[reader copies] could not make one', err);
      fail(err, 'readerCopies.makeFailed', mode === 'live');
    } finally {
      setBusy(false);
    }
  };

  const saveExpiry = async () => {
    if (!editing) return;
    // Unchanged: keep the copy's own expiry, not the end of the day it shows.
    if (editing.expiry.choice === editing.initial.choice && editing.expiry.date === editing.initial.date) {
      setEditing(null);
      return;
    }
    const expiresAt = expiryTime(editing.expiry);
    if (expiresAt === undefined) {
      setError(t('readerCopies.expiryPast'));
      return;
    }
    setError(null);
    try {
      const updated = await readerCopies.setExpiry(editing.token, expiresAt);
      setCopies((prev) => (Array.isArray(prev) ? prev.map((c) => (c.token === updated.token ? updated : c)) : prev));
      setEditing(null);
    } catch (err) {
      console.error('[reader copies] could not change the expiry', err);
      fail(err, 'readerCopies.expiryFailed');
    }
  };

  const saveRequest = async () => {
    if (!asking) return;
    setError(null);
    try {
      const updated = await readerCopies.setRequest(asking.token, asking.request);
      setCopies((prev) => (Array.isArray(prev) ? prev.map((c) => (c.token === updated.token ? updated : c)) : prev));
      setAsking(null);
    } catch (err) {
      console.error('[reader copies] could not change the questions', err);
      fail(err, 'readerCopies.questionsFailed');
    }
  };

  const updateCreditPref = (next: boolean) => {
    setShowCredit(next);
    writeCreditPreference(next);
  };

  const toggleCopyCredit = async (token: string, next: boolean) => {
    setError(null);
    try {
      const updated = await readerCopies.setCredit(token, next);
      setCopies((prev) => (Array.isArray(prev) ? prev.map((c) => (c.token === updated.token ? updated : c)) : prev));
    } catch (err) {
      console.error('[reader copies] could not update the reader page credit', err);
      fail(err, 'readerCopies.creditFailed');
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

  const addToNotes = (copy: ReaderCopySummary, items: ReaderFeedback[]) => {
    const added = addFeedbackNotes(editor, items, copy.paragraphs, {
      anonymous: t('readerCopies.anonymous'),
      title: t('readerCopies.noteTitle'),
      about: (quote, text) => `${t('pdfNotes.on', { text: quote })}\n\n${text}`,
    });
    showToast(t('pdfNotes.added', added), 'success');
    const { scriptNotesOpen, toggleScriptNotes } = useEditorStore.getState();
    if (!scriptNotesOpen) toggleScriptNotes();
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
        <StoryPanelTabs value={tab} onChange={setTab} label={t('readerCopies.title')}
          tabs={[{ id: 'copies', label: t('readerCopies.title') }, { id: 'group', label: t('writingGroup.title') }]} />
        <div className="dialog-body">
          {tab === 'copies' && <p className="reader-copies-intro">{t('readerCopies.intro')}</p>}
          {tab === 'group' ? <WritingGroup copies={signedIn && Array.isArray(copies) ? copies : null} scriptId={scriptId} />
          : !signedIn ? (
            <>
              <p>{t('readerCopies.signIn')}</p>
              <button type="button" className="dialog-btn dialog-btn-primary"
                onClick={() => dispatchApiEvent('opendraft:auth-required')}>{t('readerCopies.signInButton')}</button>
            </>
          ) : (
            <>
              {scriptId && (
                <div className="reader-copy-options">
                  <fieldset className="reader-copy-mode">
                    <legend>{t('readerCopies.modeLabel')}</legend>
                    <label>
                      <input type="radio" name="reader-copy-mode" checked={mode === 'frozen'} onChange={() => setMode('frozen')} />
                      {' '}{t('readerCopies.modeFrozen')}
                      <span className="reader-copy-meta"> — {t('readerCopies.modeFrozenHint')}</span>
                    </label>
                    <label>
                      <input type="radio" name="reader-copy-mode" checked={mode === 'live'} onChange={() => setMode('live')} />
                      {' '}{t('readerCopies.modeLive')}
                      <span className="reader-copy-meta"> — {t('readerCopies.modeLiveHint')}</span>
                    </label>
                  </fieldset>
                  <RequestFields id="reader-copy-new" value={request} onChange={setRequest} />
                  <ExpiryPicker id="reader-copy-new-expiry" value={expiry} onChange={setExpiry} />
                  <label className="reader-copy-credit">
                    <input type="checkbox" checked={showCredit} onChange={(e) => updateCreditPref(e.target.checked)} />
                    {' '}{t('readerCopies.creditLabel')}
                  </label>
                </div>
              )}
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
                      const asked = requestOf(copy);
                      const canAdd = copy.source.script_id === scriptId && editor.isEditable;
                      return (
                        <li key={copy.token}>
                          <div className="reader-copy-head">
                            <span className="reader-copy-title">{copy.title}</span>
                            <span className="reader-copy-meta">
                              {t('readerCopies.made', { date: new Date(copy.created_at).toLocaleString() })}
                              {' · '}{t('readerCopies.feedbackCount', { count: copy.feedback_count })}
                              {asked.stage && <> · {t(`readerStages.${asked.stage}`)}</>}
                              {copy.mode === 'live' && <> · {t('readerCopies.liveBadge')}</>}
                              {copy.revoked_at ? <> · {t('readerCopies.notShared')}</>
                                : copy.expires_at && <> · {t(copy.expired ? 'readerCopies.expiredOn' : 'readerCopies.expiresOn',
                                  { date: new Date(copy.expires_at).toLocaleString() })}</>}
                            </span>
                          </div>
                          {asked.questions && <p className="reader-copy-questions" dir="auto">{asked.questions}</p>}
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
                            {!copy.revoked_at && editing?.token !== copy.token && (
                              <button type="button" className="dialog-btn"
                                onClick={() => {
                                  const initial = expiryChoiceFor(copy.expires_at);
                                  setEditing({ token: copy.token, expiry: initial, initial });
                                }}>
                                {t('readerCopies.changeExpiry')}
                              </button>
                            )}
                            {!copy.revoked_at && asking?.token !== copy.token && (
                              <button type="button" className="dialog-btn" onClick={() => setAsking({ token: copy.token, request: asked })}>
                                {t('readerCopies.changeQuestions')}
                              </button>
                            )}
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
                          {!copy.revoked_at && (
                            <label className="reader-copy-credit reader-copy-meta">
                              <input type="checkbox" checked={Boolean(copy.show_credit)}
                                onChange={(e) => void toggleCopyCredit(copy.token, e.target.checked)} />
                              {' '}{t('readerCopies.creditLabel')}
                            </label>
                          )}
                          {editing?.token === copy.token && (
                            <div className="reader-copy-actions">
                              <ExpiryPicker id={`reader-copy-expiry-${copy.token}`} value={editing.expiry}
                                onChange={(next) => setEditing({ ...editing, expiry: next })} />
                              <button type="button" className="dialog-btn" onClick={() => void saveExpiry()}>{t('readerCopies.saveExpiry')}</button>
                              <button type="button" className="dialog-btn" onClick={() => setEditing(null)}>{t('common:cancel')}</button>
                            </div>
                          )}
                          {asking?.token === copy.token && !copy.revoked_at && (
                            <div className="reader-copy-asking">
                              <RequestFields id={`reader-copy-${copy.token}`} value={asking.request}
                                onChange={(next) => setAsking({ ...asking, request: next })} />
                              <div className="reader-copy-actions">
                                <button type="button" className="dialog-btn" onClick={() => void saveRequest()}>{t('common:save')}</button>
                                <button type="button" className="dialog-btn" onClick={() => setAsking(null)}>{t('common:cancel')}</button>
                              </div>
                            </div>
                          )}
                          <PluginSlot slot="reader-copy-row" props={{ copy, refresh: load }} />
                          {items === 'loading' && <p role="status" className="reader-copy-meta">{t('readerCopies.loading')}</p>}
                          {Array.isArray(items) && canAdd && items.some((item) => !inNotes.has(item.id)) && (
                            <div className="reader-copy-actions reader-copy-add">
                              <button type="button" className="dialog-btn" onClick={() => addToNotes(copy, items)}>
                                {t('readerCopies.addAllToNotes')}
                              </button>
                            </div>
                          )}
                          {Array.isArray(items) && (
                            <ul className="reader-copy-feedback">
                              {items.map((item) => (
                                <li key={item.id}>
                                  <blockquote>
                                    {item.paragraph === null ? t('readerCopies.onWholeScript') : <QuotedParagraph item={item} />}
                                  </blockquote>
                                  <span>{item.text}</span>
                                  <span className="reader-copy-meta">
                                    {item.name || t('readerCopies.anonymous')} · {new Date(item.created_at).toLocaleString()}
                                    {inNotes.has(item.id) && <> · {t('readerCopies.inNotes')}</>}
                                    {' '}
                                    {canAdd && !inNotes.has(item.id) && (
                                      <>
                                        <button type="button" className="dialog-btn" onClick={() => addToNotes(copy, [item])}>
                                          {t('readerCopies.addToNotes')}
                                        </button>
                                        {' '}
                                      </>
                                    )}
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
