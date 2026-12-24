import React, { useState, useEffect } from 'react';
import { ModalOverlay } from './ModalOverlay';
import { Trans, useTranslation } from 'react-i18next';
import { createPortal } from 'react-dom';
import { collabAuthApi, handleAuthResponse, isDeviceChallenge, isUnknownAccountError } from '../services/collabAuth';
import type { CollabServerConfig } from '../services/collabAuth';
import { hasSignedUpBefore } from '../services/accountMarker';
import { readSignedOutAccount } from '../services/signedOutAccount';
import { initDemoInfo, isDemoMode } from '../services/demoInfo';
import { showToast } from './Toast';
import { FaEye, FaEyeSlash } from 'react-icons/fa';
import { t as tr } from '../i18n';

interface CollabLoginDialogProps {
  onClose: () => void;
  onSuccess: () => void;
  /** Offered where this dialog stands in the way of co-writing, not of signing in. */
  onUseInviteCode?: () => void;
}

// Optional: remember the email only (never the password). Refreshes across
// sign-in sessions as a convenience; the refresh token handles "stay signed
// in" so there's no reason to keep the password on the device.
const REMEMBERED_EMAIL_KEY = 'opendraft:rememberedEmail';

function loadRememberedEmail(): string {
  try { return localStorage.getItem(REMEMBERED_EMAIL_KEY) || ''; } catch { return ''; }
}

function saveRememberedEmail(email: string) {
  try { localStorage.setItem(REMEMBERED_EMAIL_KEY, email); } catch { /* ignore */ }
}

function clearRememberedEmail() {
  try { localStorage.removeItem(REMEMBERED_EMAIL_KEY); } catch { /* ignore */ }
}

const CollabLoginDialog: React.FC<CollabLoginDialogProps> = ({ onClose, onSuccess, onUseInviteCode }) => {
  const { t } = useTranslation(['collab', 'common']);
  const savedEmail = loadRememberedEmail();
  // The account whose session ended on its own (expired, refused) — offered
  // back first, so a signed-out writer returns to the account holding their
  // scripts instead of guessing at another email.
  const [sessionEndedEmail] = useState(readSignedOutAccount);
  const initialEmail = sessionEndedEmail || savedEmail;

  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [loading, setLoading] = useState(false);
  const [serverConfig, setServerConfig] = useState<CollabServerConfig | null>(null);
  // Demo-mode flag comes from the backend (DEMO_MODE env var), not from a URL
  // string match. Triggers a re-render once initDemoInfo resolves.
  const [isDemoServer, setIsDemoServer] = useState<boolean>(isDemoMode());

  // Login fields — pre-fill email only
  const [loginEmail, setLoginEmail] = useState(initialEmail);
  const [loginPassword, setLoginPassword] = useState('');

  // Register fields — pre-fill email only
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState(savedEmail);
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');

  // Remember email (never the password)
  const [rememberEmail, setRememberEmail] = useState(!!savedEmail);

  // Password visibility toggles
  const [showLoginPw, setShowLoginPw] = useState(false);
  const [showRegPw, setShowRegPw] = useState(false);
  const [showRegConfirm, setShowRegConfirm] = useState(false);

  // New-device 2FA challenge — set when /login returns a challenge instead
  // of tokens. Replaces the email/password fields with a code-entry form.
  const [pendingChallenge, setPendingChallenge] = useState<{ challengeId: string; email: string } | null>(null);
  const [deviceCode, setDeviceCode] = useState('');

  // Forgot-password state — when the user clicks "Forgot password?" we swap
  // the login form for an email-entry form. After submitting, we show a
  // generic "if an account exists, an email was sent" confirmation.
  const [forgotMode, setForgotMode] = useState<'form' | 'sent' | null>(null);
  const [forgotEmail, setForgotEmail] = useState(initialEmail);

  // First visit on this device → tell them Sign In needs an account first.
  // After a sign-in that failed for want of one → say so, naming the email.
  const [knownUser] = useState(hasSignedUpBefore);
  const [noAccountEmail, setNoAccountEmail] = useState<string | null>(null);

  const goToCreateAccount = (email?: string) => {
    if (email) setRegEmail(email);
    setNoAccountEmail(null);
    setForgotMode(null);
    setTab('register');
  };

  useEffect(() => {
    // One-time migration: purge the legacy key that stored email+password in
    // plaintext. The email-only replacement is under opendraft:rememberedEmail.
    try { localStorage.removeItem('opendraft:collabSavedCreds'); } catch { /* ignore */ }
    collabAuthApi.getServerConfig().then(setServerConfig).catch(() => {});
    initDemoInfo().then((info) => setIsDemoServer(Boolean(info.demo))).catch(() => {});
  }, []);

  const handleLogin = async () => {
    if (!loginEmail || !loginPassword) return;
    setLoading(true);
    try {
      const response = await collabAuthApi.login(loginEmail, loginPassword);
      if (isDeviceChallenge(response)) {
        setPendingChallenge({ challengeId: response.challengeId, email: loginEmail });
        setDeviceCode('');
        showToast(response.message || t('login.toast.deviceCodeSent'), 'info');
        return;
      }
      handleAuthResponse(response);
      if (rememberEmail) saveRememberedEmail(loginEmail);
      else clearRememberedEmail();
      showToast(t('login.toast.signedIn'), 'success');
      onSuccess();
    } catch (err: any) {
      if (isUnknownAccountError(err)) {
        setNoAccountEmail(loginEmail);
        showToast(t('login.toast.noAccount'), 'error');
        if (isDemoServer) showToast(t('login.toast.demoReset'), 'info');
      } else {
        showToast(err?.message || t('login.toast.loginFailed'), 'error');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyDevice = async () => {
    if (!pendingChallenge || deviceCode.length !== 6) return;
    setLoading(true);
    try {
      const response = await collabAuthApi.verifyDevice(pendingChallenge.challengeId, deviceCode);
      handleAuthResponse(response);
      if (rememberEmail) saveRememberedEmail(pendingChallenge.email);
      showToast(t('login.toast.deviceVerified'), 'success');
      setPendingChallenge(null);
      setDeviceCode('');
      onSuccess();
    } catch (err: any) {
      showToast(err.message || t('login.toast.verificationFailed'), 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleResendDeviceCode = async () => {
    if (!pendingChallenge) return;
    setLoading(true);
    try {
      const r = await collabAuthApi.resendDeviceChallenge(pendingChallenge.challengeId);
      // Server invalidates the old code and returns a fresh challengeId.
      setPendingChallenge({ challengeId: r.challengeId, email: pendingChallenge.email });
      setDeviceCode('');
      showToast(r.message || t('login.toast.newCodeSent'), 'success');
    } catch (err: any) {
      showToast(err.message || t('login.toast.resendFailed'), 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    if (!regEmail || !regPassword || !regName) return;
    if (regPassword !== regConfirm) {
      showToast(t('login.toast.passwordMismatch'), 'error');
      return;
    }
    if (regPassword.length < 8) {
      showToast(t('login.toast.passwordShort'), 'error');
      return;
    }
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(regPassword)) {
      showToast(t('login.toast.passwordWeak'), 'error');
      return;
    }
    setLoading(true);
    try {
      const response = await collabAuthApi.register(regEmail, regPassword, regName);
      handleAuthResponse(response);
      if (rememberEmail) saveRememberedEmail(regEmail);
      else clearRememberedEmail();
      showToast(t('login.toast.accountCreated'), 'success');
      onSuccess();
    } catch (err: any) {
      showToast(err.message || t('login.toast.registrationFailed'), 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!forgotEmail) return;
    setLoading(true);
    try {
      const r = await collabAuthApi.forgotPassword(forgotEmail);
      // Server returns the generic message regardless of whether the email
      // is registered. Show its message verbatim — don't second-guess it.
      showToast(r.message || t('login.toast.resetSent'), 'success');
      setForgotMode('sent');
    } catch (err: any) {
      showToast(err.message || t('login.toast.resetFailed'), 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    try {
      await loadGoogleScript();
      const idToken = await getGoogleIdToken();
      const response = await collabAuthApi.loginWithGoogle(idToken);
      handleAuthResponse(response);
      showToast(t('login.toast.googleSignedIn'), 'success');
      onSuccess();
    } catch (err: any) {
      showToast(err.message || t('login.toast.googleFailed'), 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      if (tab === 'login' && forgotMode === 'form') handleForgotPassword();
      else if (tab === 'login' && pendingChallenge) handleVerifyDevice();
      else if (tab === 'login') handleLogin();
      else handleRegister();
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  // Portal to <body> so position:fixed escapes any ancestor positioning
  // context. On iOS WKWebView the menu-bar's overflow:scroll container
  // confines fixed children to its bounds, which made the dialog open but
  // appear off-screen / clipped — so it looked like the tap did nothing.
  return createPortal(
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box"
        style={{ maxWidth: 440 }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="dialog-header">
          {t('login.title')}
        </div>

        <div className="dialog-body">
          <p style={{ margin: '0 0 16px', fontSize: 14, color: 'var(--fd-text-muted)' }}>
            {t('login.intro')}
          </p>

          {isDemoServer && (
            <div className="settings-demo-notice" style={{ marginBottom: 16 }}>
              <Trans ns="collab" i18nKey="login.demoNotice" components={{ strong: <strong /> }} />
            </div>
          )}

          <div className="settings-auth-tabs">
            <button
              className={`settings-auth-tab ${tab === 'login' ? 'active' : ''}`}
              onClick={() => { setTab('login'); setForgotMode(null); }}
            >
              {t('login.signIn')}
            </button>
            <button
              className={`settings-auth-tab ${tab === 'register' ? 'active' : ''}`}
              onClick={() => { setTab('register'); setForgotMode(null); }}
            >
              {t('login.createAccount')}
            </button>
          </div>

          {tab === 'login' ? (
            forgotMode === 'form' ? (
              <div className="settings-auth-form">
                <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--fd-text-muted)' }}>
                  {t('login.forgotIntro')}
                </p>
                <div className="settings-field">
                  <label>{t('login.email')}</label>
                  <input
                    className="dialog-input"
                    type="email"
                    autoComplete="email"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder={t('login.emailPlaceholder')}
                    autoFocus
                  />
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    className="dialog-btn dialog-btn-primary settings-auth-submit"
                    onClick={handleForgotPassword}
                    disabled={!forgotEmail || loading}
                  >
                    {loading ? t('login.sending') : t('login.sendResetLink')}
                  </button>
                  <button
                    className="dialog-btn"
                    onClick={() => setForgotMode(null)}
                    disabled={loading}
                  >
                    {t('login.backToSignIn')}
                  </button>
                </div>
              </div>
            ) : forgotMode === 'sent' ? (
              <div className="settings-auth-form">
                <p style={{ margin: '0 0 12px', fontSize: 13 }}>
                  <Trans ns="collab" i18nKey="login.resetSent" values={{ email: forgotEmail }} components={{ strong: <strong /> }} />
                </p>
                <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--fd-text-muted)' }}>
                  {t('login.resetSentHint')}
                </p>
                <button
                  className="dialog-btn dialog-btn-primary settings-auth-submit"
                  onClick={() => setForgotMode(null)}
                >
                  {t('login.backToSignIn')}
                </button>
              </div>
            ) : pendingChallenge ? (
              <div className="settings-auth-form">
                <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--fd-text-muted)' }}>
                  <Trans ns="collab" i18nKey="login.deviceIntro" values={{ email: pendingChallenge.email }} components={{ strong: <strong /> }} />
                </p>
                <div className="settings-field">
                  <label>{t('login.verificationCode')}</label>
                  <input
                    className="dialog-input settings-verify-input"
                    value={deviceCode}
                    onChange={(e) => setDeviceCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    maxLength={6}
                    autoFocus
                  />
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    className="dialog-btn dialog-btn-primary settings-auth-submit"
                    onClick={handleVerifyDevice}
                    disabled={deviceCode.length !== 6 || loading}
                  >
                    {loading ? t('login.verifying') : t('login.verifyDevice')}
                  </button>
                  <button
                    className="dialog-btn"
                    onClick={handleResendDeviceCode}
                    disabled={loading}
                  >
                    {t('login.resendCode')}
                  </button>
                  <button
                    className="dialog-btn"
                    onClick={() => { setPendingChallenge(null); setDeviceCode(''); }}
                    disabled={loading}
                  >
                    {t('common:cancel')}
                  </button>
                </div>
              </div>
            ) : (
            <div className="settings-auth-form">
              {noAccountEmail ? (
                <div className="settings-auth-notice" role="alert">
                  <span>
                    <Trans ns="collab" i18nKey="login.noAccount" values={{ email: noAccountEmail }} components={{ strong: <strong /> }} />
                  </span>
                  <button type="button" className="settings-auth-notice-action" onClick={() => goToCreateAccount(noAccountEmail)}>
                    {t('login.createAccount')}
                  </button>
                </div>
              ) : sessionEndedEmail ? (
                <div className="settings-auth-notice" role="status">
                  <span>
                    <Trans ns="collab" i18nKey="login.sessionEnded" values={{ email: sessionEndedEmail }} components={{ strong: <strong /> }} />
                  </span>
                  <button
                    type="button"
                    className="settings-auth-notice-action"
                    onClick={() => {
                      // The field starts with the ended session's email, but the
                      // writer may have typed the account they actually mean.
                      setForgotEmail(loginEmail.trim() || sessionEndedEmail);
                      setForgotMode('form');
                    }}
                  >
                    {t('login.forgotPassword')}
                  </button>
                </div>
              ) : !knownUser && (
                <div className="settings-auth-notice">
                  <span>{t('login.newUserNotice')}</span>
                  <button type="button" className="settings-auth-notice-action" onClick={() => goToCreateAccount(loginEmail)}>
                    {t('login.createAccount')}
                  </button>
                </div>
              )}
              <div className="settings-field">
                <label>{t('login.email')}</label>
                <input
                  className="dialog-input"
                  type="email"
                  autoComplete="email"
                  value={loginEmail}
                  onChange={(e) => { setLoginEmail(e.target.value); setNoAccountEmail(null); }}
                  placeholder={t('login.emailPlaceholder')}
                  autoFocus
                />
              </div>
              <div className="settings-field">
                <label>{t('login.password')}</label>
                <div className="password-input-wrapper">
                  <input
                    className="dialog-input"
                    type={showLoginPw ? 'text' : 'password'}
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder={t('login.passwordPlaceholder')}
                  />
                  <button
                    type="button"
                    className="password-toggle-btn"
                    onClick={() => setShowLoginPw(!showLoginPw)}
                    tabIndex={-1}
                    aria-label={showLoginPw ? t('login.hidePassword') : t('login.showPassword')}
                  >
                    {showLoginPw ? <FaEyeSlash /> : <FaEye />}
                  </button>
                </div>
                <button
                  type="button"
                  className="collab-forgot-link"
                  onClick={() => {
                    // Carry whatever they've typed into the email field over,
                    // so the most common case (typo'd password) needs no extra
                    // typing in the reset form.
                    setForgotEmail(loginEmail || savedEmail);
                    setForgotMode('form');
                  }}
                >
                  {t('login.forgotPassword')}
                </button>
              </div>
              <button
                className="dialog-btn dialog-btn-primary settings-auth-submit"
                onClick={handleLogin}
                disabled={!loginEmail || !loginPassword || loading}
              >
                {loading ? t('login.signingIn') : t('login.signIn')}
              </button>
            </div>
            )
          ) : (
            <div className="settings-auth-form">
              <div className="settings-field">
                <label>{t('login.displayName')}</label>
                <input
                  className="dialog-input"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder={t('login.namePlaceholder')}
                  autoFocus
                />
              </div>
              <div className="settings-field">
                <label>{t('login.email')}</label>
                <input
                  className="dialog-input"
                  type="email"
                  autoComplete="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder={t('login.emailPlaceholder')}
                />
              </div>
              <div className="settings-field">
                <label>{t('login.password')}</label>
                <div className="password-input-wrapper">
                  <input
                    className="dialog-input"
                    type={showRegPw ? 'text' : 'password'}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder={t('login.passwordHint')}
                  />
                  <button
                    type="button"
                    className="password-toggle-btn"
                    onClick={() => setShowRegPw(!showRegPw)}
                    tabIndex={-1}
                    aria-label={showRegPw ? t('login.hidePassword') : t('login.showPassword')}
                  >
                    {showRegPw ? <FaEyeSlash /> : <FaEye />}
                  </button>
                </div>
              </div>
              <div className="settings-field">
                <label>{t('login.confirmPassword')}</label>
                <div className="password-input-wrapper">
                  <input
                    className="dialog-input"
                    type={showRegConfirm ? 'text' : 'password'}
                    value={regConfirm}
                    onChange={(e) => setRegConfirm(e.target.value)}
                    placeholder={t('login.confirmPlaceholder')}
                  />
                  <button
                    type="button"
                    className="password-toggle-btn"
                    onClick={() => setShowRegConfirm(!showRegConfirm)}
                    tabIndex={-1}
                    aria-label={showRegConfirm ? t('login.hidePassword') : t('login.showPassword')}
                  >
                    {showRegConfirm ? <FaEyeSlash /> : <FaEye />}
                  </button>
                </div>
              </div>
              <button
                className="dialog-btn dialog-btn-primary settings-auth-submit"
                onClick={handleRegister}
                disabled={!regEmail || !regPassword || !regName || loading}
              >
                {loading ? t('login.creatingAccount') : t('login.createAccount')}
              </button>
            </div>
          )}

          <div className="collab-remember-section">
            <label className="collab-remember-label">
              <input
                type="checkbox"
                checked={rememberEmail}
                onChange={(e) => {
                  setRememberEmail(e.target.checked);
                  if (!e.target.checked) clearRememberedEmail();
                }}
              />
              {t('login.rememberEmail')}
            </label>
            <p className="collab-remember-hint">
              {t('login.rememberHint')}
            </p>
          </div>

          {serverConfig?.googleEnabled && (
            <div className="settings-google-section">
              <div className="settings-divider"><span>{t('login.or')}</span></div>
              <button
                className="dialog-btn settings-google-btn"
                onClick={handleGoogleLogin}
                disabled={loading}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" style={{ marginRight: 8 }}>
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"/>
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                </svg>
                {loading ? t('login.signingIn') : t('login.signInWithGoogle')}
              </button>
            </div>
          )}
        </div>

        <div className="dialog-footer">
          {onUseInviteCode && (
            <button className="dialog-btn" onClick={onUseInviteCode}>{t('cowrite.useCodeNoAccount')}</button>
          )}
          <div style={{ flex: 1 }} />
          <button className="dialog-btn" onClick={onClose}>{t('common:cancel')}</button>
        </div>
      </div>
    </ModalOverlay>,
    document.body,
  );
};

// ── Google helpers ──

function loadGoogleScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if ((window as any).google?.accounts) { resolve(); return; }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(tr('collab:login.google.loadFailed')));
    document.head.appendChild(script);
  });
}

function getGoogleIdToken(): Promise<string> {
  return new Promise((resolve, reject) => {
    const google = (window as any).google;
    if (!google?.accounts?.id) { reject(new Error(tr('collab:login.google.notLoaded'))); return; }
    google.accounts.id.initialize({
      client_id: '',
      callback: (response: any) => {
        if (response.credential) resolve(response.credential);
        else reject(new Error(tr('collab:login.google.noCredential')));
      },
    });
    google.accounts.id.prompt((n: any) => {
      if (n.isNotDisplayed() || n.isSkippedMoment()) {
        reject(new Error(tr('collab:login.google.cancelled')));
      }
    });
  });
}

export default CollabLoginDialog;
