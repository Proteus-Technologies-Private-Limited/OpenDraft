import { create } from 'zustand';
import { getApiBase } from '../config';
import { useSettingsStore } from '../stores/settingsStore';
import type { CollabAuth, CollabUser } from '../stores/settingsStore';
import { platformFetch } from './platform';
import { authedFetch, accessTokenExpired, refreshAccessToken } from './authedFetch';
import { getDeviceInfo, getDeviceId } from './deviceId';
import { markSignedUp } from './accountMarker';
import { clearSignedOutAccount } from './signedOutAccount';
import { t } from '../i18n';
import { looksLikeEmail } from '../utils/emailAddress';

// ── URL helpers ──

function getCollabHttpBase(): string {
  const wsUrl = useSettingsStore.getState().collabServerUrl;
  return wsUrl.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:');
}

// ── HTTP helpers ──

/** Convert `TypeError: Failed to fetch` (network / CORS) into an actionable
 *  message. Browsers give the same opaque error regardless of the root cause;
 *  a generic "cannot reach server" is more useful than "Failed to fetch". */
function wrapNetworkError(err: unknown, where: string): Error {
  if (err instanceof TypeError) {
    return new Error(t('messages:cloud.cannotReachNamed', { where }));
  }
  return err instanceof Error ? err : new Error(String(err));
}

/** An error the server answered with — `status` tells a refused refresh
 *  token (401) apart from a busy or broken server (429, 5xx). */
export class AuthHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** The server refuses a malformed request with a bare "Invalid input", and
 *  sometimes the fields it objected to. Say which one to fix instead. */
function invalidInputMessage(details: unknown): string {
  const fields = details && typeof details === 'object' ? Object.keys(details) : [];
  if (fields.includes('email')) return t('collab:login.toast.invalidEmail');
  return t('collab:login.toast.invalidDetails');
}

async function parseError(res: Response, fallbackLabel: string): Promise<AuthHttpError> {
  try {
    const body = await res.json();
    const msg = body?.error || body?.detail?.error || body?.detail?.message
      || body?.detail || body?.message;
    if (msg === 'Invalid input' && res.status === 400) {
      return new AuthHttpError(invalidInputMessage(body?.details ?? body?.detail?.details), res.status);
    }
    if (typeof msg === 'string') return new AuthHttpError(msg, res.status);
    return new AuthHttpError(`${fallbackLabel} error ${res.status}`, res.status);
  } catch {
    return new AuthHttpError(`${fallbackLabel} error ${res.status}`, res.status);
  }
}

/**
 * Auth HTTP — routes through the Python backend at /api/auth/*, which proxies
 * to the collab server. The frontend only needs to reach its own backend;
 * network/CORS issues with the collab host are surfaced as a clean 502 by the
 * backend rather than a raw browser "Failed to fetch".
 */
async function backendAuthRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const base = getApiBase();
  if (!base) {
    throw new Error(t('messages:cloud.notConfigured'));
  }
  const url = `${base}/auth${path}`;
  let res: Response;
  try {
    // platformFetch tunnels through Tauri's http_fetch invoke when running
    // inside a WebView, sidestepping the WKWebView/Android-WebView mixed-
    // content block on plain HTTP backends.
    res = await platformFetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Id': getDeviceId(),
        ...options?.headers,
      },
    });
  } catch (err) {
    throw wrapNetworkError(err, 'the OpenDraft backend');
  }
  if (!res.ok) throw await parseError(res, 'Auth');
  return res.json();
}

async function backendAuthRequestRaw(path: string, options?: RequestInit): Promise<Response> {
  const base = getApiBase();
  if (!base) {
    throw new Error(t('messages:cloud.notConfigured'));
  }
  const url = `${base}/auth${path}`;
  try {
    return await platformFetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Id': getDeviceId(),
        ...options?.headers,
      },
    });
  } catch (err) {
    throw wrapNetworkError(err, 'the OpenDraft backend');
  }
}

/** Same as backendAuthRequest but attaches the bearer token and refreshes on 401. */
async function backendAuthedRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const base = getApiBase();
  if (!base) {
    throw new Error(t('messages:cloud.notConfigured'));
  }
  const url = `${base}/auth${path}`;
  let res: Response;
  try {
    res = await authedFetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Id': getDeviceId(),
        ...options?.headers,
      },
    });
  } catch (err) {
    throw wrapNetworkError(err, 'the OpenDraft backend');
  }
  if (!res.ok) throw await parseError(res, 'Auth');
  return res.json();
}

/**
 * Collab-server HTTP without sign-in — used only for reset-document, which
 * carries the room's own invite. Close-document and revoke-my-sessions go
 * through collabAuthedRequest. Auth
 * endpoints go through backendAuthRequest above.
 */
async function collabRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const base = getCollabHttpBase();
  let res: Response;
  try {
    res = await platformFetch(`${base}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...options?.headers },
    });
  } catch (err) {
    throw wrapNetworkError(err, 'the collaboration server');
  }
  if (!res.ok) throw await parseError(res, 'Collab');
  return res.json();
}

async function collabAuthedRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const base = getCollabHttpBase();
  let res: Response;
  try {
    res = await authedFetch(`${base}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...options?.headers },
    });
  } catch (err) {
    throw wrapNetworkError(err, 'the collaboration server');
  }
  if (!res.ok) throw await parseError(res, 'Collab');
  return res.json();
}

// ── API types ──

export interface AuthResponse {
  user: CollabUser;
  accessToken: string;
  refreshToken: string;
}

/** Returned by /login when 2FA is on and the device is new — instead of
 *  tokens, the server gives us a challengeId and emails the user a code. */
export interface DeviceChallengeResponse {
  deviceVerificationRequired: true;
  challengeId: string;
  message?: string;
}

export type LoginResponse = AuthResponse | DeviceChallengeResponse;

/** /login answers 404 "User not found" for an email with no account. Match the
 *  message too, so a misconfigured API base (FastAPI's bare 404 "Not Found")
 *  isn't mistaken for a missing account. */
export function isUnknownAccountError(err: unknown): boolean {
  const e = err as { status?: number; message?: string } | null;
  return Boolean(e && e.status === 404 && /user not found/i.test(e.message || ''));
}

export function isDeviceChallenge(r: LoginResponse): r is DeviceChallengeResponse {
  return (r as DeviceChallengeResponse).deviceVerificationRequired === true;
}

export interface CollabServerConfig {
  googleEnabled: boolean;
  emailVerificationRequired: boolean;
  /** Whether outbound SMTP is configured. When false, 2FA cannot be enabled. */
  smtpConfigured?: boolean;
}

export interface DeviceRecord {
  deviceId: string;
  deviceName: string;
  platform: string | null;
  userAgent: string | null;
  ipAddress: string | null;
  trusted: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
  current: boolean;
}

function isDeviceRecord(value: unknown): value is DeviceRecord {
  if (!value || typeof value !== 'object') return false;
  const device = value as Partial<DeviceRecord>;
  return typeof device.deviceId === 'string'
    && typeof device.deviceName === 'string'
    && (device.platform === null || typeof device.platform === 'string')
    && (device.userAgent === null || typeof device.userAgent === 'string')
    && (device.ipAddress === null || typeof device.ipAddress === 'string')
    && typeof device.trusted === 'boolean'
    && typeof device.firstSeenAt === 'string'
    && typeof device.lastSeenAt === 'string'
    && typeof device.current === 'boolean';
}

// ── API methods ──

/** The address as it will be sent, refused here when it plainly is not one,
 *  so the writer hears which field to fix rather than the server's "Invalid input". */
function checkedEmail(raw: string): string {
  const email = raw.trim();
  if (!looksLikeEmail(email)) throw new Error(t('collab:login.toast.invalidEmail'));
  return email;
}

export const collabAuthApi = {
  register: async (email: string, password: string, displayName: string) =>
    backendAuthRequest<AuthResponse>('/register', {
      method: 'POST',
      body: JSON.stringify({ email: checkedEmail(email), password, displayName, device: getDeviceInfo() }),
    }),

  login: async (email: string, password: string) =>
    backendAuthRequest<LoginResponse>('/login', {
      method: 'POST',
      body: JSON.stringify({ email: checkedEmail(email), password, device: getDeviceInfo() }),
    }),

  /** Confirm a new-device 2FA challenge with the emailed 6-digit code. */
  verifyDevice: (challengeId: string, code: string) =>
    backendAuthRequest<AuthResponse>('/verify-device', {
      method: 'POST',
      body: JSON.stringify({ challengeId, code }),
    }),

  /** Ask the server to send a fresh new-device verification code. Returns the
   *  new challengeId — old codes are invalidated server-side. */
  resendDeviceChallenge: (challengeId: string) =>
    backendAuthRequest<{ challengeId: string; message?: string }>('/resend-device-challenge', {
      method: 'POST',
      body: JSON.stringify({ challengeId }),
    }),

  refresh: (refreshToken: string) =>
    backendAuthRequest<{ accessToken: string; refreshToken: string }>('/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    }),

  logout: (refreshToken: string) =>
    backendAuthRequest<{ message: string }>('/logout', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    }),

  verifyEmail: (code: string) =>
    backendAuthedRequest<{ message: string }>('/verify-email', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  /** Unauthenticated magic-link verification: used by the /verify route and
   * by the OTP dialog when the user has no session token yet. Returns a fresh
   * token pair so the frontend can log the user in on link-click. */
  verifyEmailLink: (email: string, code: string) =>
    backendAuthRequest<AuthResponse>('/verify-email-link', {
      method: 'POST',
      body: JSON.stringify({ email, code }),
    }),

  resendVerification: () =>
    backendAuthedRequest<{ message: string }>('/resend-verification', {
      method: 'POST',
    }),

  loginWithGoogle: (idToken: string) =>
    backendAuthRequest<AuthResponse>('/google', {
      method: 'POST',
      body: JSON.stringify({ idToken, device: getDeviceInfo() }),
    }),

  /** Change the password for the authenticated user. Server also revokes
   *  every refresh token, so the client must re-login afterwards. */
  changePassword: (currentPassword: string, newPassword: string) =>
    backendAuthedRequest<{ message: string }>('/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  /** Request a password-reset email. The server replies with a generic
   *  "if an account exists, an email was sent" message regardless of whether
   *  the address is registered — do not surface differently in the UI. */
  forgotPassword: async (email: string) =>
    backendAuthRequest<{ message: string }>('/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: checkedEmail(email) }),
    }),

  /** Consume a reset token from the emailed link and set a new password.
   *  All refresh tokens are revoked server-side, so other devices will need
   *  to sign in again. */
  resetPassword: (token: string, newPassword: string) =>
    backendAuthRequest<{ message: string }>('/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, newPassword }),
    }),

  setTwoFactorEnabled: (enabled: boolean) =>
    backendAuthedRequest<{ user: CollabUser }>('/two-factor', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),

  listDevices: async (): Promise<DeviceRecord[]> => {
    const response = await backendAuthedRequest<{ devices?: unknown } | null>('/devices');
    const devices = response?.devices;
    if (!Array.isArray(devices) || !devices.every(isDeviceRecord)) {
      throw new Error('Invalid signed-in devices response');
    }
    return devices;
  },

  revokeDevice: (deviceId: string) =>
    backendAuthedRequest<{ message: string }>(
      `/devices/${encodeURIComponent(deviceId)}`,
      { method: 'DELETE' },
    ),

  /** Permanently delete the authenticated user's account (Apple Guideline 5.1.1(v)).
   *  For password accounts, supply the current password; for Google-only
   *  accounts, supply confirmation: 'DELETE'. After this returns 200 the
   *  caller MUST clear local auth state — the access token still references
   *  a user that no longer exists. */
  deleteAccount: async (opts: { password?: string; confirmation?: string }) => {
    const res = await backendAuthRequestRaw('/account', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${useSettingsStore.getState().collabAuth.accessToken ?? ''}` },
      body: JSON.stringify(opts),
    });
    if (!res.ok) throw await parseError(res, 'Auth');
    return res.json() as Promise<{ message: string }>;
  },

  getMe: () =>
    backendAuthedRequest<CollabUser>('/me'),

  getServerConfig: () =>
    backendAuthRequest<CollabServerConfig>('/config'),

  /** Test reachability of the *collab* server directly (used by Settings to
   * show connection status for the websocket host). Auth flows don't depend
   * on this — they go through the backend proxy. */
  testConnection: async (): Promise<boolean> => {
    try {
      const base = getCollabHttpBase();
      const res = await platformFetch(`${base}/health`);
      return res.ok;
    } catch {
      return false;
    }
  },

  /** Reset a document's persisted Yjs state on the collab server (called by host before starting a new session) */
  resetDocument: (documentName: string, token: string) =>
    collabRequest<{ status: string }>('/api/reset-document', {
      method: 'POST',
      body: JSON.stringify({ documentName, token }),
    }),

  /** Close all connections for a document (called by host after ending a session).
   *  Sent signed in: a room whose invites are still live closes only for its host. */
  closeDocument: (documentName: string) =>
    collabAuthedRequest<{ status: string }>('/api/close-document', {
      method: 'POST',
      body: JSON.stringify({ documentName }),
    }),

  /** Revoke all collab sessions created by the authenticated user (called on logout) */
  revokeMyCollabSessions: () =>
    collabAuthedRequest<{ message: string }>('/api/collab/my-sessions', { method: 'DELETE' }),
};

// ── Helper: make sure we hold a usable access token ──

/**
 * `ok`          — signed in with an access token that is good to use.
 * `signed-out`  — no session; ask the user to sign in.
 * `unavailable` — still signed in, but the token could not be renewed just
 *                 now (rate limit, server down, offline). Asking for a
 *                 password here would look like being signed out; say
 *                 "try again" instead.
 */
export type CollabAuthStatus = 'ok' | 'signed-out' | 'unavailable';

/** Shown when the session is fine but could not be renewed right now. */
export function collabAuthUnavailableMessage(): string {
  return t('messages:cloud.renewUnavailable');
}

/**
 * @deprecated English only. Callers should use `collabAuthUnavailableMessage()`,
 * which follows the interface language.
 */
// i18n-ignore kept so existing importers compile; superseded by collabAuthUnavailableMessage()
export const COLLAB_AUTH_UNAVAILABLE_MESSAGE =
  'Could not reach the OpenDraft server to renew your sign-in. Please try again in a moment.';

/**
 * Check the user is signed in, renewing an expired access token first.
 * Access tokens last minutes; the refresh token lasts days — an expired
 * access token is routine, not a reason to sign out. Only a refresh token
 * the server refuses ends the session. Never throws.
 */
export async function ensureCollabAuthenticated(): Promise<CollabAuthStatus> {
  try {
    const { collabAuth } = useSettingsStore.getState();
    if (!collabAuth.accessToken && !collabAuth.refreshToken) return 'signed-out';
    if (collabAuth.accessToken && !accessTokenExpired(collabAuth.accessToken)) return 'ok';
    if (!collabAuth.refreshToken) {
      console.log('[collabAuth] Access token expired and no refresh token, clearing auth');
      useSettingsStore.getState().clearCollabAuth();
      return 'signed-out';
    }
    if (await refreshAccessToken()) return 'ok';
    // A refused refresh token is cleared; one that survived just could not
    // be renewed right now.
    return useSettingsStore.getState().collabAuth.refreshToken ? 'unavailable' : 'signed-out';
  } catch (err) {
    console.error('[collabAuth] could not check the session:', err);
    return useSettingsStore.getState().collabAuth.refreshToken ? 'unavailable' : 'signed-out';
  }
}

// ── Helper: re-read the signed-in account ──

/**
 * Read the signed-in account again from the server, so a change made elsewhere
 * (the email verified on another device, a new display name) shows here without
 * signing in again. A failed read leaves the session exactly as it was: no
 * sign-out, and the session is not marked unverified. The answer is dropped if
 * the writer signed out or switched account while it was on its way.
 * Returns the account as stored afterwards, or null when it could not be read.
 */
export async function refreshSignedInUser(): Promise<CollabUser | null> {
  const asked = useSettingsStore.getState().collabAuth;
  if (!asked.accessToken || !asked.user) return null;
  let fresh: CollabUser;
  try {
    fresh = await collabAuthApi.getMe();
  } catch (err) {
    console.warn('[collabAuth] could not re-read the signed-in account:', err);
    return null;
  }
  const current = useSettingsStore.getState().collabAuth;
  if (!current.accessToken || !current.user || current.user.id !== asked.user.id || fresh?.id !== asked.user.id) {
    return null;
  }
  // The backend's /me leaves out fields only the collab server knows (two-factor).
  const user: CollabUser = { ...current.user, ...fresh };
  if (user.emailVerified !== current.user.emailVerified || user.displayName !== current.user.displayName
    || user.email !== current.user.email) {
    useSettingsStore.getState().setCollabAuth({ ...current, user });
  }
  return user;
}

// ── Helper: handle auth response and store tokens ──

export function handleAuthResponse(response: AuthResponse): CollabAuth {
  const auth: CollabAuth = {
    accessToken: response.accessToken,
    refreshToken: response.refreshToken,
    user: response.user,
  };
  console.log('[collabAuth] Authenticated as', auth.user?.displayName);
  useSettingsStore.getState().setCollabAuth(auth);
  // Every sign-in and sign-up path ends here, so this is the one place that
  // needs to remember an account exists on this device.
  markSignedUp();
  clearSignedOutAccount();
  return auth;
}

/**
 * Callback set by ScreenplayEditor to tear down an active collab session.
 * Called by performLogout before revoking tokens.
 */
let _onLogoutCollabTeardown: (() => Promise<void>) | null = null;

export function setLogoutCollabTeardown(fn: (() => Promise<void>) | null): void {
  _onLogoutCollabTeardown = fn;
}

/**
 * Callback set by ScreenplayEditor to flush pending saves for a cloud file
 * and close the editor back to a blank document. Called by performLogout
 * *before* the access token is revoked so the final save still authenticates.
 * Without this, the editor's auto-save loop keeps firing after signout and
 * every PUT returns 401.
 */
let _onLogoutEditorReset: (() => Promise<void>) | null = null;

export function setLogoutEditorReset(fn: (() => Promise<void>) | null): void {
  _onLogoutEditorReset = fn;
}

/** How long sign-out waits on the server to revoke tokens and invites. Both
 *  are best-effort, and a busy or unreachable server should not keep the user
 *  staring at "Signing out…". */
const LOGOUT_SERVER_TIMEOUT_MS = 5_000;

/** True while a sign-out is running, so every Sign out button can show it. */
export const useSigningOut = create<{ signingOut: boolean }>(() => ({ signingOut: false }));

let _logoutInFlight: Promise<void> | null = null;

/** Settles when `work` does or after `ms`, whichever is first. Never throws. */
async function settleWithin(work: Promise<unknown>, ms: number, what: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), ms);
  });
  try {
    const outcome = await Promise.race([work.then(() => 'done' as const), timeout]);
    if (outcome === 'timeout') console.warn(`[logout] ${what} did not answer within ${ms} ms; signing out anyway`);
  } catch (err) {
    console.warn(`[logout] ${what} failed; signing out anyway:`, err);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sign out. A second call while one is running joins it rather than running
 * the teardown twice.
 */
export function performLogout(): Promise<void> {
  if (_logoutInFlight) return _logoutInFlight;
  useSigningOut.setState({ signingOut: true });
  _logoutInFlight = runLogout().finally(() => {
    _logoutInFlight = null;
    useSigningOut.setState({ signingOut: false });
  });
  return _logoutInFlight;
}

async function runLogout(): Promise<void> {
  const { collabAuth, clearCollabAuth } = useSettingsStore.getState();

  // 1. End any active collab session in the editor
  if (_onLogoutCollabTeardown) {
    try {
      await _onLogoutCollabTeardown();
    } catch (err) {
      console.warn('[logout] ending the collab session failed; signing out anyway:', err);
    }
  }

  // 2. Flush any pending cloud save and reset the editor to a blank file.
  //    Runs while the access token is still valid.
  if (_onLogoutEditorReset) {
    try {
      await _onLogoutEditorReset();
    } catch (err) {
      console.warn('[logout] resetting the editor failed; signing out anyway:', err);
    }
  }

  // 3. Revoke all collab invite links this user created on the server, and
  // 4. revoke the refresh token. Independent and best-effort, so they run
  //    side by side under one time limit.
  const serverCleanup: Promise<void>[] = [];
  if (collabAuth.accessToken) {
    serverCleanup.push(settleWithin(
      collabAuthApi.revokeMyCollabSessions(), LOGOUT_SERVER_TIMEOUT_MS, 'revoking collab invites',
    ));
  }
  if (collabAuth.refreshToken) {
    serverCleanup.push(settleWithin(
      collabAuthApi.logout(collabAuth.refreshToken), LOGOUT_SERVER_TIMEOUT_MS, 'revoking the refresh token',
    ));
  }
  await Promise.all(serverCleanup);

  // 5. Clear local auth state
  clearCollabAuth({ deliberate: true });
}
