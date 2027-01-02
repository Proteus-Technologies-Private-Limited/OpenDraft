import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { useGoBack } from '../hooks/useGoBack';
import { useSettingsStore } from '../stores/settingsStore';
import { collabAuthApi, handleAuthResponse, performLogout, isDeviceChallenge, isUnknownAccountError, refreshSignedInUser, useSigningOut } from '../services/collabAuth';
import type { CollabServerConfig, DeviceRecord } from '../services/collabAuth';
import { hasSignedUpBefore } from '../services/accountMarker';
import { readSignedOutAccount } from '../services/signedOutAccount';
import { initDemoInfo, isDemoMode } from '../services/demoInfo';
import { showToast } from './Toast';
import { getApiBase } from '../config';
import { getDeviceId } from '../services/deviceId';
import BackupSettingsSection from './BackupSettingsSection';
import AccountUsage from './AccountUsage';
import AddOnsSettingsSection, { addOnName, useAddOns } from './AddOnsSettingsSection';
import SaveSettingsSection from './SaveSettingsSection';
import VoiceProviderSettings from './VoiceProviderSettings';
import { isMacPlatform } from '../utils/shortcuts';
import ShortcutField from './ShortcutField';
import MacroSettingsSection from './MacroSettingsSection';
import KeyboardShortcutsSection from './KeyboardShortcutsSection';
import SmartTypeSettingsSection from './SmartTypeSettingsSection';
import AccessibilitySettingsSection from './AccessibilitySettingsSection';
import ThemeSettingsSection from './ThemeSettingsSection';
import { useEditorFields } from '../stores/editorStore';
import UserManualDialog from './UserManualDialog';
import { printRoute, isTauri as isTauriApp } from '../services/platform';
import Select from './Select';
import { requestScriptSetting, SCRIPT_SETTINGS } from '../services/scriptSettings';
import { t as translate } from '../i18n';
import { useLanguage } from '../i18n/useLanguage';
import { formatDateTime } from '../i18n/format';
import { buildLanguageOptions } from './languageOptions';
import { LANGUAGES } from '../i18n/languages';
import { confirmAction } from '../utils/confirmAction';
import { canRequestReview, openStoreReviewPage } from '../services/storeReview';

// The value stored is `hours`; the words shown for it are built from unit and count when rendering.
const EXPIRY_OPTIONS: { hours: number; unit: 'minutes' | 'hours' | 'days'; count: number }[] = [
  { hours: 0.5, unit: 'minutes', count: 30 },
  { hours: 1, unit: 'hours', count: 1 },
  { hours: 6, unit: 'hours', count: 6 },
  { hours: 12, unit: 'hours', count: 12 },
  { hours: 24, unit: 'hours', count: 24 },
  { hours: 48, unit: 'hours', count: 48 },
  { hours: 168, unit: 'days', count: 7 },
  { hours: 720, unit: 'days', count: 30 },
];

// Same shape as Date.toLocaleString() in English, written in the interface language.
const FULL_DATE_TIME: Intl.DateTimeFormatOptions = {
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
};

// The word the writer types to confirm deleting the account. The server checks for this exact value, so it is data and is never translated.
const DELETE_WORD = 'DELETE';

/**
 * The page is split into these panes, picked from the sidebar. The pane is
 * kept in the URL hash (/settings#saving) so a menu item can open the one it
 * means, and Back still leaves Settings in one step (the hash is replaced, not
 * pushed). The server addresses sit last, under Advanced: few writers ever
 * change them.
 */
const PANES = ['language', 'general', 'appearance', 'accessibility', 'shortcuts', 'saving', 'writing', 'export', 'account', 'addons', 'advanced'] as const;
type Pane = (typeof PANES)[number];

// Older links that named a part of a pane rather than the pane itself.
const HASH_ALIASES: Record<string, Pane> = { macros: 'writing', smarttype: 'writing', backups: 'saving', themes: 'appearance' };

function paneFromHash(hash: string): Pane {
  const id = hash.replace(/^#/, '').toLowerCase();
  if ((PANES as readonly string[]).includes(id)) return id as Pane;
  return HASH_ALIASES[id] ?? 'general';
}

const PANE_ICONS: Record<Pane, string> = {
  language: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  appearance: 'M12 21a9 9 0 1 1 9-9c0 2-1.5 3-3 3h-2a2 2 0 0 0-1.5 3.3c.6 1 0 2.7-2.5 2.7zM7.5 11h.01M10 7.5h.01M14.5 7.5h.01M17 11h.01',
  shortcuts: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M8 14h8',
  general: 'M4 7h9m4 0h3M4 17h3m4 0h9M15 5v4M9 15v4',
  accessibility: 'M12 5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM5 8l7 1.5L19 8M12 9.5V14l-3 7M12 14l3 7',
  saving: 'M5 4h11l3 3v13H5zM8 4v5h8V4M8 20v-6h8v6',
  writing: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  export: 'M7 9V4h10v5M6 18H4v-7h16v7h-2M7 14h10v6H7z',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5',
  addons: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.5 13v7M13 16.5h7',
  advanced: 'M4 5h16v6H4zM4 13h16v6H4zM8 8h.01M8 16h.01',
};

const SettingsPage: React.FC = () => {
  const { t } = useTranslation(['settings', 'common', 'menu']);
  const [manualPage, setManualPage] = useState<string | null>(null);
  const { selectionBubble, setSelectionBubble } = useEditorFields('selectionBubble', 'setSelectionBubble');
  const { preference: languagePreference, setLanguage } = useLanguage();
  const languageOptions = buildLanguageOptions((language) => t('language.system', { language }));
  const expiryLabel = (o: (typeof EXPIRY_OPTIONS)[number]): string =>
    o.unit === 'minutes' ? t('invite.expiryMinutes', { count: o.count })
      : o.unit === 'hours' ? t('invite.expiryHours', { count: o.count })
        : t('invite.expiryDays', { count: o.count });
  const goBack = useGoBack();
  const location = useLocation();
  const navigate = useNavigate();
  const pane = paneFromHash(location.hash);
  const addOns = useAddOns();
  const [search, setSearch] = useState('');
  const [languageFilter, setLanguageFilter] = useState('');
  const paneRef = useRef<HTMLDivElement>(null);
  const {
    collabServerUrl, setCollabServerUrl,
    collabAuth, defaultInviteExpiry, setDefaultInviteExpiry,
    elementMenuOnEnter, setElementMenuOnEnter,
    smartPunctuation, setSmartPunctuation,
    autoMergeEdits, setAutoMergeEdits,
    printViaPdf, setPrintViaPdf,
    docxExactHighlights, setDocxExactHighlights,
    elementMenuShortcut, setElementMenuShortcut,
  } = useSettingsStore();

  // ── Local form state ──
  const signingOut = useSigningOut((s) => s.signingOut);
  const [urlInput, setUrlInput] = useState(collabServerUrl);
  const [connectionStatus, setConnectionStatus] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle');

  // OpenDraft Cloud (HTTP backend) URL — distinct from the collab WebSocket
  // server. On Tauri custom schemes the same-origin default doesn't work, so
  // the user must point at a real backend (e.g. https://opendraft.duckdns.org/api).
  const CLOUD_API_KEY = 'opendraft:cloudApiUrl';
  const [cloudApiInput, setCloudApiInput] = useState<string>(() => {
    try {
      const stored = localStorage.getItem(CLOUD_API_KEY);
      if (stored) return stored;
    } catch { /* ignore */ }
    // No stored value — pre-fill with the live default so users see the actual
    // server the app will hit, not just a faded placeholder. Show it as the
    // bare server root: `/api` is appended automatically (normalizeApiBase), so
    // both forms resolve to the same base, and the placeholder, the help text
    // above and this value should not disagree about which one to show.
    return getApiBase().replace(/\/api$/, '');
  });
  const [cloudApiStatus, setCloudApiStatus] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle');

  // Auth forms — remember email only; never store password.
  // Migrate away from the legacy password-storing key on first render.
  useEffect(() => {
    try { localStorage.removeItem('opendraft:collabSavedCreds'); } catch { /* ignore */ }
  }, []);
  const savedEmail = (() => {
    try { return localStorage.getItem('opendraft:rememberedEmail') || ''; } catch { return ''; }
  })();
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [loginEmail, setLoginEmail] = useState(() => readSignedOutAccount() || savedEmail);
  const [loginPassword, setLoginPassword] = useState('');
  const [regEmail, setRegEmail] = useState(savedEmail);
  // First visit on this device → Sign In needs an account first. After a
  // sign-in that failed for want of one → say so, naming the email.
  const [knownUser] = useState(hasSignedUpBefore);
  const [noAccountEmail, setNoAccountEmail] = useState<string | null>(null);
  const goToCreateAccount = (email?: string) => {
    if (email) setRegEmail(email);
    setNoAccountEmail(null);
    setAuthTab('register');
  };
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [regName, setRegName] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [rememberEmail, setRememberEmail] = useState(!!savedEmail);

  // Email verification
  const [verifyCode, setVerifyCode] = useState('');
  const [verifying, setVerifying] = useState(false);

  // New-device 2FA challenge (only set when /login returns a challenge)
  const [pendingChallenge, setPendingChallenge] = useState<{ challengeId: string; email: string } | null>(null);
  const [deviceCode, setDeviceCode] = useState('');
  const [verifyingDevice, setVerifyingDevice] = useState(false);

  // Account management state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  const [twoFactorBusy, setTwoFactorBusy] = useState(false);

  const [devices, setDevices] = useState<DeviceRecord[] | null>(null);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [devicesFailed, setDevicesFailed] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [deleting, setDeleting] = useState(false);
  // Cloud screenplay inventory — populated when the delete dialog opens so we
  // can warn the user about exactly what they'll lose. Empty array = none on
  // file; null = not loaded yet (or load failed and we proceed with the
  // generic warning).
  const [cloudInventory, setCloudInventory] = useState<{ projects: number; scripts: number } | null>(null);
  const [inventoryLoading, setInventoryLoading] = useState(false);

  // Google OAuth
  const [serverConfig, setServerConfig] = useState<CollabServerConfig | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);

  // Load server config when URL is saved
  useEffect(() => {
    if (collabServerUrl) {
      collabAuthApi.getServerConfig().then(setServerConfig).catch(() => setServerConfig(null));
    }
  }, [collabServerUrl]);

  const isLoggedIn = Boolean(collabAuth.accessToken && collabAuth.user);
  // The stored account is a copy from the last sign-in or check. Until the
  // server has confirmed the session, don't tell the writer their email is
  // unverified: it may have been verified on another device since.
  const authVerified = useSettingsStore((s) => s.authVerified);
  const showUnverified = isLoggedIn && authVerified && !collabAuth.user!.emailVerified;
  const signedInUserId = collabAuth.user?.id;
  useEffect(() => {
    if (signedInUserId) void refreshSignedInUser();
  }, [signedInUserId]);

  // The account whose session ended on its own (expired or refused). Read
  // per render: the session can end while this page is open. Offered back in
  // the email field so the writer returns to the account with their scripts.
  const sessionEndedEmail = isLoggedIn ? null : readSignedOutAccount();
  const [sendingReset, setSendingReset] = useState(false);
  useEffect(() => {
    if (sessionEndedEmail) setLoginEmail((current) => current || sessionEndedEmail);
  }, [sessionEndedEmail]);

  const handleResetSessionEndedPassword = async () => {
    // The field starts with the ended session's email, but the writer may have
    // typed the account they actually mean; reset that one.
    const email = loginEmail.trim() || sessionEndedEmail;
    if (!email) return;
    setSendingReset(true);
    try {
      const r = await collabAuthApi.forgotPassword(email);
      showToast(r.message || t('auth.resetSent'), 'success');
    } catch (err: any) {
      console.error('[SettingsPage] password reset request failed:', err);
      showToast(err?.message || t('auth.resetFailed'), 'error');
    } finally {
      setSendingReset(false);
    }
  };
  // Demo flag comes from the backend's DEMO_MODE env var (see /api/demo-info).
  const [isDemoServer, setIsDemoServer] = useState<boolean>(isDemoMode());
  useEffect(() => {
    initDemoInfo().then((info) => setIsDemoServer(Boolean(info.demo))).catch(() => {});
  }, []);

  // ── URL handlers ──

  const handleSaveUrl = () => {
    const trimmed = urlInput.trim();
    if (!trimmed.startsWith('ws://') && !trimmed.startsWith('wss://')) {
      showToast(t('collabServer.urlInvalid'), 'error');
      return;
    }
    setCollabServerUrl(trimmed);
    showToast(t('collabServer.urlSaved'), 'success');
  };

  const handleSaveCloudApi = () => {
    const trimmed = cloudApiInput.trim().replace(/\/+$/, '');
    if (trimmed && !/^https?:\/\//.test(trimmed)) {
      showToast(t('cloud.urlInvalid'), 'error');
      return;
    }
    try {
      if (trimmed) localStorage.setItem(CLOUD_API_KEY, trimmed);
      else localStorage.removeItem(CLOUD_API_KEY);
      showToast(t('cloud.urlSaved'), 'success');
    } catch {
      showToast(t('cloud.saveFailed'), 'error');
    }
  };

  const handleTestCloudApi = async () => {
    const trimmed = cloudApiInput.trim().replace(/\/+$/, '');
    if (!trimmed) { setCloudApiStatus('fail'); return; }
    setCloudApiStatus('testing');
    try {
      // The Python backend exposes /api/demo-info even without auth, so it's a
      // safe reachability probe. Route through platformFetch so the same
      // mixed-content tunnel the real cloud calls use is exercised here —
      // otherwise the test passes/fails on a different code path than the
      // actual login/projects requests.
      const { platformFetch } = await import('../services/platform');
      const probe = trimmed.endsWith('/api') ? `${trimmed}/demo-info` : `${trimmed}/api/demo-info`;
      const res = await platformFetch(probe);
      setCloudApiStatus(res.ok ? 'ok' : 'fail');
    } catch {
      setCloudApiStatus('fail');
    }
    setTimeout(() => setCloudApiStatus('idle'), 3000);
  };

  const handleTestConnection = async () => {
    setConnectionStatus('testing');
    // Test the URL currently in the input field, not the last saved value
    try {
      const { platformFetch } = await import('../services/platform');
      const httpUrl = urlInput.trim().replace(/^wss:/, 'https:').replace(/^ws:/, 'http:');
      const res = await platformFetch(`${httpUrl}/health`);
      setConnectionStatus(res.ok ? 'ok' : 'fail');
      if (!res.ok) {
        showToast(t('collabServer.httpStatus', { status: res.status }), 'error');
      }
    } catch (err: any) {
      console.error('[SettingsPage] Test connection failed:', err);
      setConnectionStatus('fail');
      const msg = typeof err === 'string' ? err : (err?.message || String(err));
      showToast(t('collabServer.connectionError', { error: msg }), 'error');
    }
    setTimeout(() => setConnectionStatus('idle'), 5000);
  };

  // ── Auth handlers ──

  const handleLogin = async () => {
    if (!loginEmail || !loginPassword) return;
    setAuthLoading(true);
    try {
      const response = await collabAuthApi.login(loginEmail, loginPassword);
      if (isDeviceChallenge(response)) {
        // 2FA enabled and this device is new — server emailed a code instead
        // of issuing tokens. Hand off to the device-verification UI.
        setPendingChallenge({ challengeId: response.challengeId, email: loginEmail });
        setDeviceCode('');
        showToast(response.message || t('auth.deviceCodeEmailed'), 'info');
        return;
      }
      handleAuthResponse(response);
      try {
        if (rememberEmail) localStorage.setItem('opendraft:rememberedEmail', loginEmail);
        else localStorage.removeItem('opendraft:rememberedEmail');
      } catch { /* ignore quota/private-mode errors */ }
      showToast(t('auth.loggedIn'), 'success');
      setLoginEmail('');
      setLoginPassword('');
    } catch (err: any) {
      if (isUnknownAccountError(err)) {
        setNoAccountEmail(loginEmail);
        showToast(t('auth.noAccountToast'), 'error');
        if (isDemoServer) showToast(t('auth.demoReset'), 'info');
      } else {
        showToast(err?.message || t('auth.loginFailed'), 'error');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyDevice = async () => {
    if (!pendingChallenge || deviceCode.length !== 6) return;
    setVerifyingDevice(true);
    try {
      const response = await collabAuthApi.verifyDevice(pendingChallenge.challengeId, deviceCode);
      handleAuthResponse(response);
      try {
        if (rememberEmail) localStorage.setItem('opendraft:rememberedEmail', pendingChallenge.email);
      } catch { /* ignore */ }
      showToast(t('auth.deviceVerified'), 'success');
      setPendingChallenge(null);
      setDeviceCode('');
      setLoginEmail('');
      setLoginPassword('');
    } catch (err: any) {
      showToast(err.message || t('auth.verificationFailed'), 'error');
    } finally {
      setVerifyingDevice(false);
    }
  };

  const handleResendDeviceCode = async () => {
    if (!pendingChallenge) return;
    setVerifyingDevice(true);
    try {
      const r = await collabAuthApi.resendDeviceChallenge(pendingChallenge.challengeId);
      // Server invalidates the old code and returns a fresh challengeId.
      setPendingChallenge({ challengeId: r.challengeId, email: pendingChallenge.email });
      setDeviceCode('');
      showToast(r.message || t('auth.newCodeSent'), 'success');
    } catch (err: any) {
      showToast(err.message || t('auth.resendCodeFailed'), 'error');
    } finally {
      setVerifyingDevice(false);
    }
  };

  const handleRegister = async () => {
    if (!regEmail || !regPassword || !regName) return;
    if (regPassword !== regConfirm) {
      showToast(t('auth.passwordsMismatch'), 'error');
      return;
    }
    if (regPassword.length < 8) {
      showToast(t('auth.passwordTooShort'), 'error');
      return;
    }
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(regPassword)) {
      showToast(t('auth.passwordWeak'), 'error');
      return;
    }
    setAuthLoading(true);
    try {
      const response = await collabAuthApi.register(regEmail, regPassword, regName);
      handleAuthResponse(response);
      try {
        if (rememberEmail) localStorage.setItem('opendraft:rememberedEmail', regEmail);
        else localStorage.removeItem('opendraft:rememberedEmail');
      } catch { /* ignore */ }
      showToast(
        response.user.emailVerified
          ? t('auth.accountCreated')
          : t('auth.accountCreatedVerify'),
        'success',
      );
      setRegEmail('');
      setRegPassword('');
      setRegConfirm('');
      setRegName('');
    } catch (err: any) {
      showToast(err.message || t('auth.registrationFailed'), 'error');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (!serverConfig?.googleEnabled) return;
    setGoogleLoading(true);
    try {
      // Load Google Identity Services script dynamically
      await loadGoogleScript();
      const idToken = await getGoogleIdToken();
      const response = await collabAuthApi.loginWithGoogle(idToken);
      handleAuthResponse(response);
      showToast(t('auth.googleSignedIn'), 'success');
    } catch (err: any) {
      showToast(err.message || t('auth.googleFailed'), 'error');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleVerifyEmail = async () => {
    if (verifyCode.length !== 6) return;
    setVerifying(true);
    try {
      await collabAuthApi.verifyEmail(verifyCode);
      // Update local user state
      const user = await collabAuthApi.getMe();
      useSettingsStore.getState().setCollabAuth({
        ...collabAuth,
        user: user,
      });
      showToast(t('auth.emailVerified'), 'success');
      setVerifyCode('');
    } catch (err: any) {
      showToast(err.message || t('auth.verificationFailed'), 'error');
    } finally {
      setVerifying(false);
    }
  };

  const handleResendVerification = async () => {
    try {
      await collabAuthApi.resendVerification();
      showToast(t('auth.verificationSent'), 'success');
    } catch (err: any) {
      // Refused because the address is already verified (on another device,
      // say): show that instead of a failure.
      const refreshed = await refreshSignedInUser();
      if (refreshed?.emailVerified) {
        showToast(t('auth.emailVerified'), 'success');
        return;
      }
      showToast(err.message || t('auth.resendFailed'), 'error');
    }
  };

  const handleLogout = async () => {
    await performLogout();
    showToast(t('auth.signedOut'), 'success');
  };

  // ── Account: change password ──
  const handleChangePassword = async () => {
    if (!currentPassword || !newPassword || !newPasswordConfirm) return;
    if (newPassword !== newPasswordConfirm) {
      showToast(t('account.newPasswordsMismatch'), 'error');
      return;
    }
    if (newPassword.length < 8 || !/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(newPassword)) {
      showToast(t('account.newPasswordWeak'), 'error');
      return;
    }
    setChangingPassword(true);
    try {
      await collabAuthApi.changePassword(currentPassword, newPassword);
      // Server revokes every refresh token — sign the user out so they
      // re-authenticate with the new password.
      showToast(t('account.passwordChanged'), 'success');
      setCurrentPassword('');
      setNewPassword('');
      setNewPasswordConfirm('');
      await performLogout();
    } catch (err: any) {
      showToast(err.message || t('account.changePasswordFailed'), 'error');
    } finally {
      setChangingPassword(false);
    }
  };

  // ── Account: two-factor toggle ──
  const handleToggleTwoFactor = async (enabled: boolean) => {
    setTwoFactorBusy(true);
    try {
      const r = await collabAuthApi.setTwoFactorEnabled(enabled);
      useSettingsStore.getState().setCollabAuth({
        ...useSettingsStore.getState().collabAuth,
        user: r.user,
      });
      showToast(
        enabled
          ? t('account.twoFactorOnToast')
          : t('account.twoFactorOffToast'),
        'success',
      );
    } catch (err: any) {
      showToast(err.message || t('account.twoFactorFailed'), 'error');
    } finally {
      setTwoFactorBusy(false);
    }
  };

  // ── Account: devices list ──
  // `quiet`: the automatic load when the Account pane opens says it failed in
  // the list itself rather than with a toast, which would otherwise appear on
  // every visit while the server is down. Refresh still toasts.
  const refreshDevices = useCallback(async (quiet = false) => {
    setDevicesLoading(true);
    setDevicesFailed(false);
    try {
      const list = await collabAuthApi.listDevices();
      setDevices(list);
    } catch (err: any) {
      console.error('[SettingsPage] Loading signed-in devices failed:', err);
      if (!quiet) showToast(err.message || t('account.devices.loadFailed'), 'error');
      setDevicesFailed(true);
      setDevices([]);
    } finally {
      setDevicesLoading(false);
    }
  }, [t]);

  useEffect(() => {
    // The device list is fetched the first time the Account pane is shown.
    if (pane === 'account' && isLoggedIn && devices === null && !devicesLoading) {
      void refreshDevices(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pane, isLoggedIn]);

  const handleRevokeDevice = async (deviceId: string) => {
    if (deviceId === getDeviceId()) {
      showToast(t('account.devices.useSignOut'), 'error');
      return;
    }
    if (!(await confirmAction(t('account.devices.revokeConfirm')))) return;
    try {
      await collabAuthApi.revokeDevice(deviceId);
      showToast(t('account.devices.revoked'), 'success');
      await refreshDevices();
    } catch (err: any) {
      showToast(err.message || t('account.devices.revokeFailed'), 'error');
    }
  };

  // ── Account: delete account (Apple Guideline 5.1.1(v)) ──
  const cloudPortalLink = (() => {
    const base = getApiBase();
    if (!base) return '';
    return base.replace(/\/api\/?$/, '');
  })();

  // Load the user's cloud screenplay count when the user opens the delete
  // dialog so the warning can name the actual amount they're about to lose.
  // Best-effort: if the cloud is unreachable or returns 401 we leave the
  // generic warning in place — better to under-warn than block the deletion
  // flow on a network hiccup.
  const loadCloudInventory = useCallback(async () => {
    setInventoryLoading(true);
    setCloudInventory(null);
    try {
      const { cloudApi } = await import('../services/cloudApi');
      const projects = await cloudApi.listProjects();
      let scripts = 0;
      // The list endpoint already returns project metadata; counting scripts
      // is a per-project API hop. Limit it to the first 25 projects so we
      // don't make a long sequence of requests in the worst case — anything
      // past that is good enough as an "X+ screenplays" warning.
      const sample = projects.slice(0, 25);
      for (const p of sample) {
        try {
          const list = await cloudApi.listScripts(p.id, false);
          scripts += list.length;
        } catch { /* ignore per-project failure */ }
      }
      setCloudInventory({ projects: projects.length, scripts });
    } catch {
      setCloudInventory(null);
    } finally {
      setInventoryLoading(false);
    }
  }, []);

  const handleOpenDelete = () => {
    setDeleteOpen(true);
    void loadCloudInventory();
  };

  const handleDeleteAccount = async () => {
    if (!collabAuth.user) return;
    if (deleteConfirmation !== DELETE_WORD) {
      showToast(t('account.delete.typeToConfirm', { word: DELETE_WORD }), 'error');
      return;
    }
    setDeleting(true);
    try {
      // Always send both fields when present — the server picks the right one
      // based on whether the account has a password set. We can't tell from
      // the client because /auth/me doesn't expose that detail.
      const opts: { password?: string; confirmation?: string } = {
        confirmation: deleteConfirmation,
      };
      if (deletePassword) opts.password = deletePassword;
      await collabAuthApi.deleteAccount(opts);
      showToast(t('account.delete.deleted'), 'success');
      setDeleteOpen(false);
      setDeletePassword('');
      setDeleteConfirmation('');
      // Clear local auth state — the access token now references a deleted user.
      useSettingsStore.getState().clearCollabAuth({ deliberate: true });
    } catch (err: any) {
      showToast(err.message || t('account.delete.failed'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleLanguageChange = async (value: string) => {
    try {
      // The Select hands back a string; only a known preference reaches setLanguage.
      const known = languageOptions.find((o) => o.value === value);
      if (!known) return;
      await setLanguage(known.value);
    } catch (err) {
      console.error('[SettingsPage] Changing the language failed:', err);
      showToast(t('language.failed'), 'error');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent, action: () => void) => {
    if (e.key === 'Enter') action();
  };

  const paneLabel: Record<Pane, string> = {
    language: t('language.title'),
    appearance: t('nav.appearance'),
    shortcuts: t('shortcuts.title'),
    general: t('nav.general'),
    accessibility: translate('a11y:settings.title'),
    saving: t('nav.saving'),
    writing: t('nav.writing'),
    export: t('nav.export'),
    account: t('nav.account'),
    addons: t('addOns.title'),
    advanced: t('nav.advanced'),
  };
  const paneDescription: Record<Pane, string> = {
    language: t('language.description'),
    appearance: t('nav.appearanceDesc'),
    shortcuts: t('nav.shortcutsDesc'),
    general: t('nav.generalDesc'),
    accessibility: translate('a11y:settings.description'),
    saving: t('nav.savingDesc'),
    writing: t('nav.writingDesc'),
    export: t('nav.exportDesc'),
    account: t('nav.accountDesc'),
    addons: t('addOns.description'),
    advanced: t('nav.advancedDesc'),
  };
  const languageQuery = languageFilter.trim().toLocaleLowerCase();
  const shownLanguages = languageOptions.filter((o) => !languageQuery
    || [o.label, LANGUAGES.find((l) => l.code === o.value)?.englishName ?? ''].some((name) => name.toLocaleLowerCase().includes(languageQuery)));
  const showPrinting = printRoute() === 'dialog';
  const showStoreReview = canRequestReview();
  const aboutLabel = t('menu:help.aboutOpenDraft');
  const rateLabel = t('menu:help.rateOpenDraft');
  // What the search box matches in each pane, beside its name: the headings and main labels inside it.
  const paneTerms: Record<Pane, string[]> = {
    language: [...LANGUAGES.map((l) => l.englishName), ...languageOptions.map((o) => o.label)],
    appearance: [t('themes.title'), t('themes.pick'), t('themes.colorPages'), t('themes.new')],
    shortcuts: [t('shortcuts.resetAll')],
    general: [
      t('editing.title'), t('editing.menuOnEnter'), t('editing.smartPunctuation'), t('editing.shortcut'),
      ...(showStoreReview ? [aboutLabel, rateLabel] : []),
    ],
    accessibility: [
      translate('a11y:settings.contrast'), translate('a11y:menu.textSpacing'), translate('a11y:menu.announceNavigation'),
      translate('a11y:menu.singleKeyShortcuts'), translate('a11y:menu.whereAmI'), translate('a11y:settings.seeing'),
    ],
    saving: [
      t('saving.title'), t('saving.library'), t('saving.every'), t('saving.projectFolders'), t('saving.newProjectsIn'),
      t('saving.projectsFolder'), t('saving.fileFormat'), translate('backup:backupSettings.title'),
      translate('backup:backupSettings.enable'), translate('backup:backupSettings.folder'),
      translate('backup:backupSettings.includeImages'), t('cloudSync.title'), t('cloudSync.autoMerge'),
    ],
    writing: [
      t('smartType.title'), t('smartType.fields.scenePrefixes.label'), t('smartType.fields.times.label'),
      t('smartType.fields.characterExtensions.label'), t('smartType.fields.shots.label'), t('smartType.fields.transitions.label'),
      t('macros.title'), t('tableRead.title'), t('voice.provider'),
    ],
    export: [
      ...(showPrinting ? [t('printing.title'), t('printing.viaPdf')] : []),
      t('wordExport.title'), t('wordExport.exactHighlights'),
    ],
    account: [
      t('auth.title'), t('auth.signIn'), t('auth.createAccount'), t('account.title'), t('account.twoFactor'),
      t('account.changePassword'), t('account.devices.title'), t('account.delete.title'), t('invite.title'), t('invite.expiry'),
    ],
    addons: addOns.map(addOnName),
    advanced: [t('collabServer.title'), t('collabServer.serverUrl'), t('cloud.title'), t('cloud.apiUrl')],
  };
  // Add-ons is listed only when one is installed; its pane would be empty otherwise.
  const visiblePanes = PANES.filter((p) => p !== 'addons' || addOns.length > 0);
  const current: Pane = visiblePanes.includes(pane) ? pane : 'general';
  const query = search.trim().toLocaleLowerCase();
  const listedPanes = query
    ? visiblePanes.filter((p) => [paneLabel[p], paneDescription[p], ...paneTerms[p]]
      .some((text) => text.toLocaleLowerCase().includes(query)))
    : visiblePanes;
  // Opened from a script: its own settings are listed first, and open over it.
  const fromScript = !!(location.state as { fromScript?: boolean } | null)?.fromScript;
  const scriptSettings = (fromScript ? SCRIPT_SETTINGS : [])
    .map((item) => ({ command: item.command, label: translate(item.label).replace(/(…|\.\.\.)$/, '') }))
    .filter((item) => !query || item.label.toLocaleLowerCase().includes(query));
  const openScriptSetting = (command: string) => { requestScriptSetting(command); goBack(); };

  const openPane = (next: Pane) => {
    navigate({ pathname: location.pathname, search: location.search, hash: next }, { replace: true, state: location.state });
    // Focus stays on the sidebar button, so the keyboard can carry on through
    // the list. On a narrow window the list sits above the pane, so bring the
    // pane into view instead of leaving it below the fold.
    if (window.matchMedia('(max-width: 760px)').matches) {
      requestAnimationFrame(() => paneRef.current?.scrollIntoView({ block: 'start' }));
    }
  };

  return (
    <div className="settings-page">
      <div className="settings-header">
        <button className="settings-back-btn" onClick={goBack} title={t('page.back')}>
          &larr;
        </button>
        <h1>{t('page.title')}</h1>
      </div>
      {manualPage && <UserManualDialog initialSlug={manualPage} onClose={() => setManualPage(null)} />}

      <div className="settings-layout">
        <nav className="settings-nav" aria-label={t('nav.label')}>
          {/* Its own form: Chrome groups form-less fields together, and would
              otherwise fill a saved email in here as the "username" for the
              password fields on the Account pane. */}
          <form className="settings-search" role="search" autoComplete="off" onSubmit={(e) => e.preventDefault()}>
            <svg className="settings-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <input
              type="search"
              name="settings-search"
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
              className="dialog-input settings-search-input"
              aria-label={t('nav.search')}
              placeholder={t('nav.search')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (listedPanes.length > 0 || scriptSettings.length > 0)) {
                  if (listedPanes.length > 0) openPane(listedPanes[0]); else openScriptSetting(scriptSettings[0].command);
                }
                else if (e.key === 'Escape' && search) { e.stopPropagation(); setSearch(''); }
              }}
            />
          </form>
          {scriptSettings.length > 0 && (
            <>
              <h2 className="settings-nav-heading">{t('nav.thisScript')}</h2>
              <ul className="settings-nav-list settings-nav-script">
                {scriptSettings.map((item) => (
                  <li key={item.command}>
                    <button type="button" className="settings-nav-item" onClick={() => openScriptSetting(item.command)}>
                      <span>{item.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {listedPanes.length > 0 && <h2 className="settings-nav-heading">{t('nav.app')}</h2>}
            </>
          )}
          {listedPanes.length === 0 && scriptSettings.length > 0 ? null : listedPanes.length === 0 ? (
            <p className="settings-nav-empty" role="status">{t('nav.noMatch', { query: search.trim() })}</p>
          ) : (
            <ul className="settings-nav-list">
              {listedPanes.map((p) => (
                <li key={p}>
                  <button
                    type="button"
                    className="settings-nav-item"
                    aria-current={p === current ? 'page' : undefined}
                    onClick={() => openPane(p)}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d={PANE_ICONS[p]} />
                    </svg>
                    <span>{paneLabel[p]}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>

        <div className="settings-content" ref={paneRef}>
          <div className="settings-pane-head">
            <h2 className="settings-pane-title">{paneLabel[current]}</h2>
            <p className="settings-pane-desc">{paneDescription[current]}</p>
          </div>

          {current === 'language' && (
              <section className="settings-section">
                <input type="search" className="dialog-input settings-language-filter" aria-label={t('language.filter')} placeholder={t('language.filter')}
                  value={languageFilter} onChange={(e) => setLanguageFilter(e.target.value)} />
                <div className="language-grid" role="radiogroup" aria-label={t('language.title')}>
                  {shownLanguages.map((opt) => {
                    const selected = opt.value === languagePreference;
                    const english = LANGUAGES.find((l) => l.code === opt.value)?.englishName;
                    return (
                      // i18n-ignore: a language is listed under its own name, never translated
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`language-tile${selected ? ' selected' : ''}`}
                        lang={opt.lang}
                        dir={opt.dir}
                        onClick={() => { void handleLanguageChange(opt.value); }}
                      >
                        <span className="language-tile-name">{opt.label}</span>
                        {english && english !== opt.label && <span className="language-tile-sub" lang="en" dir="ltr">{english}</span>}
                      </button>
                    );
                  })}
                </div>
              </section>
          )}

          {current === 'general' && (
            <>
      {/* ── Editing ── */}
              <section className="settings-section">
                <h3 className="settings-section-title">{t('editing.title')}</h3>
                <p className="settings-section-desc">
                  {t('editing.description')}
                </p>

                <div className="settings-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={elementMenuOnEnter}
                      onChange={(e) => setElementMenuOnEnter(e.target.checked)}
                    />{' '}
                    {t('editing.menuOnEnter')}
                  </label>
                  <div className="settings-hint">
                    {t('editing.menuOnEnterHint')}
                  </div>
                </div>

                <div className="settings-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={smartPunctuation}
                      onChange={(e) => setSmartPunctuation(e.target.checked)}
                    />{' '}
                    {t('editing.smartPunctuation')}
                  </label>
                  <div className="settings-hint">
                    {t('editing.smartPunctuationHint')}
                  </div>
                </div>

                <div className="settings-row">
                  <label htmlFor="element-menu-shortcut">{t('editing.shortcut')}</label>
                  <ShortcutField
                    id="element-menu-shortcut"
                    value={elementMenuShortcut}
                    onChange={setElementMenuShortcut}
                  />
                  <div className="settings-hint">
                    {isMacPlatform() ? t('editing.shortcutHintMac') : t('editing.shortcutHintOther')}
                  </div>
                </div>
              </section>

            </>
          )}

          {current === 'appearance' && <ThemeSettingsSection />}
          {current === 'appearance' && (
            <section className="settings-section">
              <div className="settings-row">
                <label>
                  <input type="checkbox" checked={selectionBubble} onChange={(e) => setSelectionBubble(e.target.checked)} />{' '}
                  {t('bubble.label')}
                </label>
              </div>
            </section>
          )}
          {current === 'shortcuts' && <KeyboardShortcutsSection />}

          {current === 'general' && showStoreReview && (
            <section className="settings-section">
              <h3 className="settings-section-title">{aboutLabel}</h3>
              <button type="button" className="dialog-btn" onClick={() => { void openStoreReviewPage(); }}>
                {rateLabel}
              </button>
            </section>
          )}

          {current === 'accessibility' && (
            <AccessibilitySettingsSection onOpenManual={() => setManualPage('accessibility.html')} />
          )}

          {current === 'saving' && (
            <>
              <SaveSettingsSection />
              <BackupSettingsSection />

      {/* ── Syncing with the cloud: two-sided changes (docs/cloud-sync-merge.md) ── */}
              <section className="settings-section">
                <h3 className="settings-section-title">{t('cloudSync.title')}</h3>
                <p className="settings-section-desc">
                  {t('cloudSync.description')}
                </p>

                <div className="settings-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={autoMergeEdits}
                      onChange={(e) => setAutoMergeEdits(e.target.checked)}
                    />{' '}
                    {t('cloudSync.autoMerge')}
                  </label>
                  <div className="settings-hint">
                    {t('cloudSync.autoMergeHint')}
                  </div>
                </div>
              </section>
            </>
          )}

          {current === 'writing' && (
            <>
              <SmartTypeSettingsSection />
              <MacroSettingsSection />
      {/* ── Table Read (issue #131) ── */}
              <section className="settings-section">
                <h3 className="settings-section-title">{t('tableRead.title')}</h3>
                <p className="settings-section-desc">
                  {isTauriApp() ? t('tableRead.descriptionDevice') : t('tableRead.descriptionComputer')}
                </p>
                <VoiceProviderSettings />
              </section>
            </>
          )}

          {current === 'export' && (
            <>
      {/* ── Printing ──
                  Only where there is a choice to make. iPad, iPhone and Android have
                  no print dialog of their own — printRoute() explains why — so they
                  print the PDF whatever this says, and a switch that changed nothing
                  would be worse than no switch at all. */}
              {showPrinting && (
              <section className="settings-section">
                <h3 className="settings-section-title">{t('printing.title')}</h3>
                <p className="settings-section-desc">
                  {t('printing.description')}
                </p>

                <div className="settings-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={printViaPdf}
                      onChange={(e) => setPrintViaPdf(e.target.checked)}
                    />{' '}
                    {t('printing.viaPdf')}
                  </label>
                  <div className="settings-hint">
                    {t('printing.viaPdfHint')}
                  </div>
                </div>
              </section>
              )}

      {/* ── Word export (#226) ──
                  Every platform exports Word, so unlike Printing this is always shown. */}
              <section className="settings-section">
                <h3 className="settings-section-title">{t('wordExport.title')}</h3>
                <p className="settings-section-desc">
                  {t('wordExport.description')}
                </p>

                <div className="settings-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={docxExactHighlights}
                      onChange={(e) => setDocxExactHighlights(e.target.checked)}
                    />{' '}
                    {t('wordExport.exactHighlights')}
                  </label>
                  <div className="settings-hint">
                    {t('wordExport.exactHighlightsHint')}
                  </div>
                </div>
              </section>
            </>
          )}

          {current === 'account' && (
            <>
      {/* ── Collab Account ── */}
              <section className="settings-section">
                <h3 className="settings-section-title">{t('auth.title')}</h3>
                <p className="settings-section-desc">
                  {t('auth.description')}
                </p>

                {isDemoServer && (
                  <div className="settings-demo-notice">
                    <Trans ns="settings" i18nKey="auth.demoNotice" components={{ strong: <strong /> }} />
                  </div>
                )}

                {isLoggedIn ? (
                  <div className="settings-auth-card">
                    <div className="settings-user-info">
                      <div className="settings-user-avatar">
                        {collabAuth.user!.displayName.charAt(0).toUpperCase()}
                      </div>
                      <div className="settings-user-details">
                        <div className="settings-user-name">{collabAuth.user!.displayName}</div>
                        <div className="settings-user-email">{collabAuth.user!.email}</div>
                        {showUnverified && (
                          <div className="settings-email-unverified">{t('auth.emailNotVerified')}</div>
                        )}
                      </div>
                      <button
                        className="dialog-btn settings-logout-btn"
                        onClick={handleLogout}
                        disabled={signingOut}
                        aria-busy={signingOut}
                      >
                        {signingOut ? t('auth.signingOut') : t('auth.signOut')}
                      </button>
                    </div>

                    {/* Email verification form */}
                    {showUnverified && (
                      <div className="settings-verify-section">
                        <p className="settings-verify-text">
                          {t('auth.enterCode')}
                        </p>
                        <div className="settings-verify-row">
                          <input
                            className="dialog-input settings-verify-input"
                            value={verifyCode}
                            onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="000000"
                            maxLength={6}
                            onKeyDown={(e) => handleKeyDown(e, handleVerifyEmail)}
                          />
                          <button
                            className="dialog-btn dialog-btn-primary"
                            onClick={handleVerifyEmail}
                            disabled={verifyCode.length !== 6 || verifying}
                          >
                            {verifying ? t('auth.verifying') : t('auth.verify')}
                          </button>
                          <button className="dialog-btn" onClick={handleResendVerification}>
                            {t('auth.resend')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="settings-auth-card">
                    <div className="settings-auth-tabs">
                      <button
                        className={`settings-auth-tab ${authTab === 'login' ? 'active' : ''}`}
                        onClick={() => setAuthTab('login')}
                      >
                        {t('auth.signIn')}
                      </button>
                      <button
                        className={`settings-auth-tab ${authTab === 'register' ? 'active' : ''}`}
                        onClick={() => setAuthTab('register')}
                      >
                        {t('auth.createAccount')}
                      </button>
                    </div>

                    {authTab === 'login' ? (
                      pendingChallenge ? (
                        <div className="settings-auth-form">
                          <div className="settings-verify-text">
                            <Trans
                              ns="settings"
                              i18nKey="auth.deviceChallenge"
                              values={{ email: pendingChallenge.email }}
                              components={{ strong: <strong /> }}
                            />
                          </div>
                          <div className="settings-field">
                            <label>{t('auth.verificationCode')}</label>
                            <input
                              className="dialog-input settings-verify-input"
                              value={deviceCode}
                              onChange={(e) => setDeviceCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                              placeholder="000000"
                              maxLength={6}
                              autoFocus
                              onKeyDown={(e) => handleKeyDown(e, handleVerifyDevice)}
                            />
                          </div>
                          <div className="settings-verify-row">
                            <button
                              className="dialog-btn dialog-btn-primary"
                              onClick={handleVerifyDevice}
                              disabled={deviceCode.length !== 6 || verifyingDevice}
                            >
                              {verifyingDevice ? t('auth.verifying') : t('auth.verifyDevice')}
                            </button>
                            <button
                              className="dialog-btn"
                              onClick={handleResendDeviceCode}
                              disabled={verifyingDevice}
                            >
                              {t('auth.resendCode')}
                            </button>
                            <button
                              className="dialog-btn"
                              onClick={() => { setPendingChallenge(null); setDeviceCode(''); }}
                              disabled={verifyingDevice}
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
                              <Trans ns="settings" i18nKey="auth.noAccount" values={{ email: noAccountEmail }} components={{ strong: <strong /> }} />
                            </span>
                            <button type="button" className="settings-auth-notice-action" onClick={() => goToCreateAccount(noAccountEmail)}>
                              {t('auth.createAccount')}
                            </button>
                          </div>
                        ) : sessionEndedEmail ? (
                          <div className="settings-auth-notice" role="status">
                            <span>
                              <Trans ns="settings" i18nKey="auth.sessionEnded" values={{ email: sessionEndedEmail }} components={{ strong: <strong /> }} />
                            </span>
                            <button
                              type="button"
                              className="settings-auth-notice-action"
                              onClick={handleResetSessionEndedPassword}
                              disabled={sendingReset}
                            >
                              {t('auth.forgotPassword')}
                            </button>
                          </div>
                        ) : !knownUser && (
                          <div className="settings-auth-notice">
                            <span>{t('auth.newUserNotice')}</span>
                            <button type="button" className="settings-auth-notice-action" onClick={() => goToCreateAccount(loginEmail)}>
                              {t('auth.createAccount')}
                            </button>
                          </div>
                        )}
                        <div className="settings-field">
                          <label>{t('auth.email')}</label>
                          <input
                            className="dialog-input"
                            type="email"
                            autoComplete="email"
                            value={loginEmail}
                            onChange={(e) => { setLoginEmail(e.target.value); setNoAccountEmail(null); }}
                            placeholder={t('auth.emailPlaceholder')}
                            onKeyDown={(e) => handleKeyDown(e, handleLogin)}
                          />
                        </div>
                        <div className="settings-field">
                          <label>{t('auth.password')}</label>
                          <input
                            className="dialog-input"
                            type="password"
                            value={loginPassword}
                            onChange={(e) => setLoginPassword(e.target.value)}
                            placeholder={t('auth.password')}
                            onKeyDown={(e) => handleKeyDown(e, handleLogin)}
                          />
                        </div>
                        <button
                          className="dialog-btn dialog-btn-primary settings-auth-submit"
                          onClick={handleLogin}
                          disabled={!loginEmail || !loginPassword || authLoading}
                        >
                          {authLoading ? t('auth.signingIn') : t('auth.signIn')}
                        </button>
                      </div>
                      )
                    ) : (
                      <div className="settings-auth-form">
                        <div className="settings-field">
                          <label>{t('auth.displayName')}</label>
                          <input
                            className="dialog-input"
                            value={regName}
                            onChange={(e) => setRegName(e.target.value)}
                            placeholder={t('auth.namePlaceholder')}
                          />
                        </div>
                        <div className="settings-field">
                          <label>{t('auth.email')}</label>
                          <input
                            className="dialog-input"
                            type="email"
                            autoComplete="email"
                            value={regEmail}
                            onChange={(e) => setRegEmail(e.target.value)}
                            placeholder={t('auth.emailPlaceholder')}
                          />
                        </div>
                        <div className="settings-field">
                          <label>{t('auth.password')}</label>
                          <input
                            className="dialog-input"
                            type="password"
                            value={regPassword}
                            onChange={(e) => setRegPassword(e.target.value)}
                            placeholder={t('auth.passwordPlaceholder')}
                          />
                        </div>
                        <div className="settings-field">
                          <label>{t('auth.confirmPassword')}</label>
                          <input
                            className="dialog-input"
                            type="password"
                            value={regConfirm}
                            onChange={(e) => setRegConfirm(e.target.value)}
                            placeholder={t('auth.confirmPasswordPlaceholder')}
                            onKeyDown={(e) => handleKeyDown(e, handleRegister)}
                          />
                        </div>
                        <button
                          className="dialog-btn dialog-btn-primary settings-auth-submit"
                          onClick={handleRegister}
                          disabled={!regEmail || !regPassword || !regName || authLoading}
                        >
                          {authLoading ? t('auth.creatingAccount') : t('auth.createAccount')}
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
                            try {
                              if (!e.target.checked) localStorage.removeItem('opendraft:rememberedEmail');
                            } catch { /* ignore */ }
                          }}
                        />
                        {t('auth.rememberEmail')}
                      </label>
                      <p className="collab-remember-hint">
                        {t('auth.rememberHint')}
                      </p>
                    </div>

                    {/* Google sign-in */}
                    {serverConfig?.googleEnabled && (
                      <div className="settings-google-section">
                        <div className="settings-divider">
                          <span>{t('auth.or')}</span>
                        </div>
                        <button
                          className="dialog-btn settings-google-btn"
                          onClick={handleGoogleLogin}
                          disabled={googleLoading}
                        >
                          <svg viewBox="0 0 24 24" width="18" height="18" style={{ marginRight: 8 }}>
                            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"/>
                            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                          </svg>
                          {googleLoading ? t('auth.signingIn') : t('auth.signInWithGoogle')}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>

      {/* ── Account & Security (signed-in users only) ── */}
              {isLoggedIn && (
                <section className="settings-section">
                  <h3 className="settings-section-title">{t('account.title')}</h3>
                  <p className="settings-section-desc">
                    {t('account.description')}
                  </p>

                  <div className="settings-auth-card">
                      <AccountUsage />
                      {/* Two-factor toggle */}
                      <div className="settings-account-block">
                        <div className="settings-account-row">
                          <div>
                            <div className="settings-account-title">{t('account.twoFactor')}</div>
                            <div className="settings-account-hint">
                              {t('account.twoFactorHint')}
                            </div>
                            {serverConfig && serverConfig.smtpConfigured === false && (
                              <div
                                className="settings-account-hint"
                                style={{ color: 'var(--fd-warning, #b85c00)', marginTop: 4 }}
                              >
                                {t('account.smtpMissing')}
                              </div>
                            )}
                          </div>
                          <label className="settings-switch">
                            <input
                              type="checkbox"
                              checked={Boolean(collabAuth.user?.twoFactorEnabled)}
                              disabled={
                                twoFactorBusy ||
                                (serverConfig?.smtpConfigured === false &&
                                  !collabAuth.user?.twoFactorEnabled)
                              }
                              onChange={(e) => handleToggleTwoFactor(e.target.checked)}
                            />
                            <span>{collabAuth.user?.twoFactorEnabled ? t('common:on') : t('common:off')}</span>
                          </label>
                        </div>
                      </div>

                      {/* Change password */}
                      <div className="settings-account-block">
                        <div className="settings-account-title">{t('account.changePassword')}</div>
                        <div className="settings-account-hint">
                          {t('account.changePasswordHint')}
                        </div>
                        <div className="settings-field">
                          <label>{t('account.currentPassword')}</label>
                          <input
                            className="dialog-input"
                            type="password"
                            value={currentPassword}
                            onChange={(e) => setCurrentPassword(e.target.value)}
                            placeholder={t('account.currentPasswordPlaceholder')}
                            autoComplete="current-password"
                          />
                        </div>
                        <div className="settings-field">
                          <label>{t('account.newPassword')}</label>
                          <input
                            className="dialog-input"
                            type="password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder={t('auth.passwordPlaceholder')}
                            autoComplete="new-password"
                          />
                        </div>
                        <div className="settings-field">
                          <label>{t('account.confirmNewPassword')}</label>
                          <input
                            className="dialog-input"
                            type="password"
                            value={newPasswordConfirm}
                            onChange={(e) => setNewPasswordConfirm(e.target.value)}
                            placeholder={t('account.repeatNewPassword')}
                            autoComplete="new-password"
                          />
                        </div>
                        <button
                          className="dialog-btn dialog-btn-primary"
                          onClick={handleChangePassword}
                          disabled={!currentPassword || !newPassword || !newPasswordConfirm || changingPassword}
                        >
                          {changingPassword ? t('account.updating') : t('account.updatePassword')}
                        </button>
                      </div>

                      {/* Devices */}
                      <div className="settings-account-block">
                        <div className="settings-account-row">
                          <div>
                            <div className="settings-account-title">{t('account.devices.title')}</div>
                            <div className="settings-account-hint">
                              {t('account.devices.hint')}
                            </div>
                          </div>
                          <button className="dialog-btn" onClick={() => { void refreshDevices(); }} disabled={devicesLoading}>
                            {devicesLoading ? t('account.devices.loading') : t('account.devices.refresh')}
                          </button>
                        </div>
                        {devicesLoading && devices === null ? (
                          <div className="settings-account-hint">{t('account.devices.loadingList')}</div>
                        ) : devicesFailed ? (
                      <div className="settings-account-hint" role="alert">{t('account.devices.loadFailed')}</div>
                    ) : (devices || []).length === 0 ? (
                          <div className="settings-account-hint">{t('account.devices.none')}</div>
                        ) : (
                          <ul className="settings-device-list">
                            {(devices || []).map((d) => (
                              <li key={d.deviceId} className="settings-device-row">
                                <div className="settings-device-info">
                                  <div className="settings-device-name">
                                    {d.deviceName}
                                    {d.current && <span className="settings-device-current"> {t('account.devices.thisDevice')}</span>}
                                  </div>
                                  <div className="settings-device-meta">
                                    {d.platform || t('account.devices.unknownPlatform')}
                                    {d.ipAddress ? ` · ${d.ipAddress}` : ''}
                                  </div>
                                  <div className="settings-device-meta">
                                    {t('account.devices.lastSeen', { date: formatDateTime(d.lastSeenAt, FULL_DATE_TIME) })}
                                  </div>
                                </div>
                                {!d.current && (
                                  <button
                                    className="dialog-btn dialog-btn-danger"
                                    onClick={() => handleRevokeDevice(d.deviceId)}
                                  >
                                    {t('account.devices.revoke')}
                                  </button>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                  </div>
                </section>
              )}

      {/* ── Invite Defaults ── */}
              <section className="settings-section">
                <h3 className="settings-section-title">{t('invite.title')}</h3>
                <p className="settings-section-desc">
                  {t('invite.description')}
                </p>

                <div className="settings-row">
                  <label htmlFor="settings-invite-expiry">{t('invite.expiry')}</label>
                  <Select
                    id="settings-invite-expiry"
                    className="dialog-input settings-select"
                    value={defaultInviteExpiry}
                    onChange={(e) => setDefaultInviteExpiry(Number(e.target.value))}
                  >
                    {EXPIRY_OPTIONS.map((opt) => (
                      <option key={opt.hours} value={opt.hours}>
                        {expiryLabel(opt)}
                      </option>
                    ))}
                  </Select>
                </div>
              </section>

              {/* ── Delete account (signed-in users only), last in the pane ── */}
              {isLoggedIn && (
                <section className="settings-section">
                  <div className="settings-auth-card">
                      {/* Delete account (Apple Guideline 5.1.1(v)) */}
                      <div className="settings-account-block settings-account-danger">
                        <div className="settings-account-title">{t('account.delete.title')}</div>
                        <div className="settings-account-hint">
                          {t('account.delete.hint')}
                        </div>
                        {!deleteOpen ? (
                          <button
                            className="dialog-btn dialog-btn-danger"
                            onClick={handleOpenDelete}
                          >
                            {t('account.delete.open')}
                          </button>
                        ) : (
                          <div className="settings-delete-confirm">
                            <div className="settings-delete-warning">
                              <strong>{t('account.delete.before')}</strong>{' '}
                              {inventoryLoading ? (
                                t('account.delete.checking')
                              ) : cloudInventory && (cloudInventory.projects > 0 || cloudInventory.scripts > 0) ? (
                                <Trans
                                  ns="settings"
                                  i18nKey="account.delete.found"
                                  values={{
                                    projects: t('account.delete.projects', { count: cloudInventory.projects }),
                                    screenplays: cloudInventory.scripts > 0
                                      ? `${t('account.delete.screenplays', { count: cloudInventory.scripts })} `
                                      : '',
                                  }}
                                  components={{ strong: <strong />, em: <em /> }}
                                />
                              ) : (
                                t('account.delete.generic')
                              )}
                              {cloudPortalLink && (
                                <>
                                  {' '}
                                  <Trans
                                    ns="settings"
                                    i18nKey="account.delete.portal"
                                    values={{ url: cloudPortalLink }}
                                    components={{ link: <a href={cloudPortalLink} target="_blank" rel="noreferrer" /> }}
                                  />
                                </>
                              )}
                            </div>

                            <div className="settings-field">
                              <label>{t('account.delete.passwordLabel')}</label>
                              <input
                                className="dialog-input"
                                type="password"
                                value={deletePassword}
                                onChange={(e) => setDeletePassword(e.target.value)}
                                placeholder={t('account.delete.passwordPlaceholder')}
                                autoComplete="current-password"
                              />
                            </div>

                            <div className="settings-field">
                              <label><Trans ns="settings" i18nKey="account.delete.typeLabel" values={{ word: DELETE_WORD }} components={{ strong: <strong /> }} /></label>
                              <input
                                className="dialog-input"
                                value={deleteConfirmation}
                                onChange={(e) => setDeleteConfirmation(e.target.value)}
                                placeholder={DELETE_WORD}
                              />
                            </div>

                            <div className="settings-verify-row">
                              <button
                                className="dialog-btn dialog-btn-danger"
                                onClick={handleDeleteAccount}
                                disabled={deleting || deleteConfirmation !== DELETE_WORD}
                              >
                                {deleting ? t('account.delete.deleting') : t('account.delete.confirm')}
                              </button>
                              <button
                                className="dialog-btn"
                                onClick={() => {
                                  setDeleteOpen(false);
                                  setDeletePassword('');
                                  setDeleteConfirmation('');
                                }}
                                disabled={deleting}
                              >
                                {t('common:cancel')}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                  </div>
                </section>
              )}
            </>
          )}

          {current === 'addons' && <AddOnsSettingsSection embedded />}

          {current === 'advanced' && (
            <>
              <div className="settings-demo-notice settings-advanced-note">{t('nav.advancedNote')}</div>
      {/* ── Collaboration Server URL ── */}
              <section className="settings-section">
                <h3 className="settings-section-title">{t('collabServer.title')}</h3>
                <p className="settings-section-desc">
                  <Trans ns="settings" i18nKey="collabServer.description" components={{ code: <code /> }} />
                </p>

                <div className="settings-row">
                  <label htmlFor="settings-collab-url">{t('collabServer.serverUrl')}</label>
                  <div className="settings-url-row">
                    <input
                      id="settings-collab-url"
                      className="dialog-input settings-url-input"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="wss://collab.open-draft.com"
                      onKeyDown={(e) => handleKeyDown(e, handleSaveUrl)}
                    />
                    <button className="dialog-btn dialog-btn-primary" onClick={handleSaveUrl}>
                      {t('common:save')}
                    </button>
                    <button
                      className="dialog-btn"
                      onClick={handleTestConnection}
                      disabled={connectionStatus === 'testing'}
                    >
                      {connectionStatus === 'testing' ? t('collabServer.testing') :
                        connectionStatus === 'ok' ? t('collabServer.connected') :
                          connectionStatus === 'fail' ? t('collabServer.failed') : t('collabServer.test')}
                    </button>
                  </div>
                  {connectionStatus === 'ok' && (
                    <div className="settings-status settings-status-ok">{t('collabServer.reachable')}</div>
                  )}
                  {connectionStatus === 'fail' && (
                    <div className="settings-status settings-status-fail">{t('collabServer.unreachable')}</div>
                  )}
                  {urlInput.startsWith('wss://') && (
                    <div className="settings-hint">{t('collabServer.tls')}</div>
                  )}
                  {urlInput.startsWith('ws://') && (
                    <div className="settings-hint">{t('collabServer.noEncryption')}</div>
                  )}
                </div>
              </section>

      {/* ── OpenDraft Cloud API URL ── */}
              <section className="settings-section">
                <h3 className="settings-section-title">{t('cloud.title')}</h3>
                <p className="settings-section-desc">
                  <Trans ns="settings" i18nKey="cloud.description" components={{ code: <code /> }} />
                </p>

                <div className="settings-row">
                  <label htmlFor="settings-cloud-url">{t('cloud.apiUrl')}</label>
                  <div className="settings-url-row">
                    <input
                      id="settings-cloud-url"
                      className="dialog-input settings-url-input"
                      value={cloudApiInput}
                      onChange={(e) => setCloudApiInput(e.target.value)}
                      placeholder="https://open-draft.com"
                      onKeyDown={(e) => handleKeyDown(e, handleSaveCloudApi)}
                    />
                    <button className="dialog-btn dialog-btn-primary" onClick={handleSaveCloudApi}>
                      {t('common:save')}
                    </button>
                    <button
                      className="dialog-btn"
                      onClick={handleTestCloudApi}
                      disabled={cloudApiStatus === 'testing'}
                    >
                      {cloudApiStatus === 'testing' ? t('collabServer.testing') :
                        cloudApiStatus === 'ok' ? t('cloud.reachable') :
                          cloudApiStatus === 'fail' ? t('collabServer.failed') : t('collabServer.test')}
                    </button>
                  </div>
                  {cloudApiStatus === 'ok' && (
                    <div className="settings-status settings-status-ok">{t('collabServer.reachable')}</div>
                  )}
                  {cloudApiStatus === 'fail' && (
                    <div className="settings-status settings-status-fail">{t('collabServer.unreachable')}</div>
                  )}
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

// ── Google Identity Services helpers ──

function loadGoogleScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if ((window as any).google?.accounts) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(translate('settings:auth.googleScriptFailed')));
    document.head.appendChild(script);
  });
}

function getGoogleIdToken(): Promise<string> {
  return new Promise((resolve, reject) => {
    const google = (window as any).google;
    if (!google?.accounts?.id) {
      reject(new Error(translate('settings:auth.googleNotLoaded')));
      return;
    }

    google.accounts.id.initialize({
      client_id: '', // Will be filled from server config
      callback: (response: any) => {
        if (response.credential) {
          resolve(response.credential);
        } else {
          reject(new Error(translate('settings:auth.googleNoCredential')));
        }
      },
    });

    google.accounts.id.prompt((notification: any) => {
      if (notification.isNotDisplayed() || notification.isSkippedMoment()) {
        reject(new Error(translate('settings:auth.googleCancelled')));
      }
    });
  });
}

export default SettingsPage;
