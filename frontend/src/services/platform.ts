/**
 * Platform detection utilities.
 *
 * Determines whether we are running as:
 *  - a plain web app in the browser,
 *  - a Tauri desktop app (macOS / Windows / Linux), or
 *  - a Tauri mobile app (iOS / Android).
 *
 * On mobile Tauri the Python sidecar backend is unavailable, so the
 * frontend uses a local SQLite database for storage instead of HTTP.
 */

/** True when running inside any Tauri WebView (desktop or mobile). */
export function isTauri(): boolean {
  return !!(window as any).__TAURI_INTERNALS__;
}

/** True when running inside a Tauri *mobile* WebView (iOS or Android). */
export function isMobileTauri(): boolean {
  if (!isTauri()) return false;
  const ua = navigator.userAgent || '';
  // iPadOS 13+ sends a desktop-class UA ("Macintosh") so also check touch
  return /android/i.test(ua) || /iphone|ipad|ipod/i.test(ua) ||
    (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
}

/**
 * Opens a URL outside the app — the system browser.
 *
 * `window.open` is only right in a browser tab. Inside the iOS web view it
 * returns null and nothing happens, and the Android one takes the whole app
 * down with it, which is how the manual's "Read online" link behaved on both.
 * Tauri opens it through the platform instead: an Intent on Android,
 * UIApplication on iOS, the desktop's default browser elsewhere.
 */
export async function openExternal(url: string): Promise<void> {
  if (!isTauri()) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  const { openUrl } = await import('@tauri-apps/plugin-opener');
  await openUrl(url);
}

/** True when running as a Tauri desktop app (has sidecar backend). */
export function isDesktopTauri(): boolean {
  return isTauri() && !isMobileTauri();
}

/** How File → Print reaches a printer on this platform. */
export type PrintRoute =
  /** The web view's own print dialog. Desktop and browsers. */
  | 'dialog'
  /** iOS: the exported PDF, handed to the share sheet that carries AirPrint. */
  | 'ios-share-sheet'
  /** Android: the exported PDF, handed to the system print service. */
  | 'android-print-service';

/**
 * Where Print has to send the script, because neither mobile web view can open
 * a print dialog of its own.
 *
 * iOS is the loud failure (issue #97): Tauri swaps `window.print()` for an
 * invoke of `plugin:webview|print` but registers that command on desktop only,
 * so the call rejects with "not allowed by ACL". Granting the permission would
 * not help — there is no iOS implementation behind it, wry's print is
 * macOS-only. AirPrint is reached from the share sheet instead.
 *
 * Android is the quiet one: Tauri leaves `window.print()` alone there, and
 * Android's WebView — unlike Chrome for Android — simply does not implement
 * it, so Print has always been a menu item that did nothing at all. Android
 * prints through PrintManager, which takes a document rather than a page, so
 * that route hands it the same PDF.
 *
 * Both are given the file File → Export → PDF produces, so what comes out of
 * the printer is what the writer would have got out of the exporter.
 */
export function printRoute(): PrintRoute {
  if (isTauri()) {
    const os = getOS();
    if (os === 'ios') return 'ios-share-sheet';
    if (os === 'android') return 'android-print-service';
  }
  return 'dialog';
}

/** True when running as a plain browser web app (no Tauri). */
export function isWeb(): boolean {
  return !isTauri();
}

/** Detects the OS from the user agent. */
export function getOS(): 'macos' | 'windows' | 'linux' | 'android' | 'ios' | 'unknown' {
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  // iPadOS 13+ uses a desktop-class user agent containing "Macintosh".
  // Detect it via touch support — real Macs have maxTouchPoints === 0.
  if (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return 'ios';
  if (/macintosh|mac os x/i.test(ua)) return 'macos';
  if (/windows/i.test(ua)) return 'windows';
  if (/linux/i.test(ua)) return 'linux';
  return 'unknown';
}

/**
 * Whether the app has to draw its own text-selection handles (issue #108).
 *
 * iPadOS puts no selection grabbers on a range selected inside this web view:
 * the text highlights and that is all, so neither end of the selection can be
 * nudged without starting again. Every other web view on the device is left
 * alone — Android's draws its own, and so does Safari, and a second pair drawn
 * over those would be two live handles at each end.
 */
export function needsSelectionHandles(): boolean {
  return isTauri() && getOS() === 'ios';
}

/** iPadOS can send a desktop-class user agent. Touch distinguishes it from a Mac. */
export function isIpad(): boolean {
  const ua = navigator.userAgent || '';
  if (/iphone|ipod/i.test(ua)) return false;
  if (/ipad/i.test(ua)) return true;
  return /macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
}

/** Whether to offer Apple Pencil handwriting input on this device. */
export const supportsApplePencil = isIpad;

/**
 * Whether this device can show more than one OpenDraft window (issue #63).
 *
 * Always true on desktop. On mobile it has to be asked of the platform: iPadOS
 * can tile a second scene but iPhone cannot, and Android needs API 32+. Where
 * the answer is no, a second window would simply cover the document the writer
 * was editing with no way back, so "New Window" is hidden instead.
 */
export async function supportsMultipleWindows(): Promise<boolean> {
  if (!isTauri()) return false;
  if (isDesktopTauri()) return true;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<boolean>('supports_multiple_windows');
  } catch (err) {
    // An older build without the command, or the check failed: offering a
    // window that cannot open is worse than not offering one.
    console.warn('[platform] could not check multi-window support:', err);
    return false;
  }
}

/**
 * Whether user-facing text must not name another mobile platform.
 *
 * App Review rejects an iOS or Mac App Store build that mentions Android
 * anywhere a user can see it — release notes, help text, the user manual —
 * under guideline 2.3.10. So the iOS and macOS apps leave out wording that
 * names Android (`<NotOnApple>` in release notes, `data-platform="android"` in
 * the manual). The Mac download shares the Mac App Store's frontend, so it is
 * covered too; nobody on a Mac misses an Android fix. The browser and every
 * other app keep the full text.
 */
export function hidesOtherMobilePlatforms(): boolean {
  if (!isTauri()) return false;
  const os = getOS();
  return os === 'ios' || os === 'macos';
}

/** True when the window uses a custom titlebar (decorations: false).
 *  On Tauri desktop the MenuBar acts as the titlebar with window controls. */
export function hasCustomTitlebar(): boolean {
  return isDesktopTauri();
}

/**
 * Platform-aware fetch that works around Tauri's mixed-content restriction.
 *
 * The Tauri WebView loads from https://tauri.localhost, so browser fetch()
 * to plain http:// addresses (collab server, local backends) is blocked by
 * WKWebView as mixed content.  On Tauri we route through a Rust command
 * that uses curl; on web we use standard fetch().
 */
/**
 * Read a header value from any of the three shapes RequestInit.headers can
 * take: Headers, Record<string,string>, or [name,value][]. The previous
 * implementation only handled the plain-object form, which silently dropped
 * the Authorization header that authedFetch attaches via `new Headers()` —
 * resulting in a 401 storm on every authed request from Tauri.
 */
function pickHeader(headers: HeadersInit | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const lower = name.toLowerCase();
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    return headers.get(name) ?? undefined;
  }
  if (Array.isArray(headers)) {
    const hit = headers.find(([k]) => String(k).toLowerCase() === lower);
    return hit ? hit[1] : undefined;
  }
  for (const [k, v] of Object.entries(headers as Record<string, string>)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

/**
 * Flatten any of the three RequestInit.headers shapes into a plain object.
 *
 * Content-Type and Authorization keep their dedicated invoke parameters, so
 * they are left out here; every other header used to be silently dropped on
 * the way through the Rust side, which is how `X-Device-Id` went missing on
 * desktop and mobile.
 */
function collectExtraHeaders(headers: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  const skip = new Set(['content-type', 'authorization']);
  const add = (k: string, v: string) => {
    if (!skip.has(String(k).toLowerCase())) out[String(k)] = String(v);
  };
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    headers.forEach((v, k) => add(k, v));
  } else if (Array.isArray(headers)) {
    for (const [k, v] of headers) add(k, v);
  } else {
    for (const [k, v] of Object.entries(headers as Record<string, string>)) add(k, v);
  }
  return out;
}

/** Seconds a picture upload or download may take (see http_fetch in lib.rs). */
const BINARY_TRANSFER_TIMEOUT_SECS = 300;

/**
 * The `Accept` a picture download sends. On the desktop and mobile apps it is
 * what earns the request {@link BINARY_TRANSFER_TIMEOUT_SECS} instead of the
 * usual 10 s — `http_fetch` has no other way to tell a picture from an API
 * call before the bytes arrive. Every route that fetches image bytes (the
 * editor's pictures, the exporters', device sync) must send it, or a few-MB
 * picture over a slow connection fails at 10 s.
 */
export const PICTURE_ACCEPT = 'image/*, application/octet-stream';

/** Bytes to base64 in chunks, so a large picture does not overflow the call stack. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function base64ToBytes(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * A body that is not a string (FormData, Blob, bytes) as base64, with the
 * Content-Type the platform gives it — for FormData, multipart with its
 * boundary. `http_fetch` used to take string bodies only, so every multipart
 * upload from the desktop and mobile apps arrived empty.
 */
async function encodeBinaryBody(body: BodyInit): Promise<{ base64: string; contentType: string | null }> {
  const request = new Request('https://opendraft.invalid/', { method: 'POST', body });
  const bytes = new Uint8Array(await request.arrayBuffer());
  return { base64: bytesToBase64(bytes), contentType: request.headers.get('Content-Type') };
}

/** Statuses whose Response may not carry a body (the constructor throws). */
const NULL_BODY_STATUS = new Set([101, 103, 204, 205, 304]);

/** What `platformFetch` answers when a download passes `maxBytes`. */
export const PAYLOAD_TOO_LARGE = 413;

export interface PlatformFetchOptions extends RequestInit {
  /**
   * The longest body to take, for a download of unknown size. In the apps the
   * reading stops past it, so the file is never held whole, and the answer is
   * an empty {@link PAYLOAD_TOO_LARGE}. A browser reads it all (the caller checks).
   */
  maxBytes?: number;
  /**
   * Seconds the apps wait for the whole answer, in place of the usual 10 (300
   * for pictures); `http_fetch` caps it at 600. A browser has no limit of its own.
   */
  timeoutSecs?: number;
}

export async function platformFetch(url: string, options?: PlatformFetchOptions): Promise<Response> {
  if (!isTauri()) return fetch(url, options);

  const method = options?.method || 'GET';
  console.log(`[platformFetch] ${method} ${url} (via Tauri invoke)`);

  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const raw = options?.body;
    let contentType = pickHeader(options?.headers, 'Content-Type');
    let bodyBase64: string | undefined;
    if (raw != null && typeof raw !== 'string') {
      const encoded = await encodeBinaryBody(raw);
      bodyBase64 = encoded.base64;
      contentType = contentType ?? encoded.contentType ?? undefined;
    }
    // A picture on its way in or out gets longer than the usual budget
    // (PICTURE_ACCEPT is how a download says so).
    const accept = pickHeader(options?.headers, 'Accept') ?? '';
    const binaryTransfer = bodyBase64 !== undefined || /octet-stream|image\//i.test(accept);
    const result = await invoke<{
      status: number; body: string; encoding?: string; content_type?: string | null; content_disposition?: string | null; too_large?: boolean;
    }>('http_fetch', {
      url,
      method,
      body: typeof raw === 'string' ? raw : undefined,
      bodyBase64,
      contentType,
      authorization: pickHeader(options?.headers, 'Authorization'),
      headers: collectExtraHeaders(options?.headers),
      timeoutSecs: options?.timeoutSecs ?? (binaryTransfer ? BINARY_TRANSFER_TIMEOUT_SECS : undefined),
      maxBytes: options?.maxBytes,
    });
    if (result.too_large) {
      console.log(`[platformFetch] ${method} ${url} → over ${options?.maxBytes} bytes, not read`);
      return new Response(null, { status: PAYLOAD_TOO_LARGE });
    }

    const binary = result.encoding === 'base64';
    console.log(`[platformFetch] ${method} ${url} → ${result.status} (${result.body.length} ${binary ? 'base64 chars' : 'bytes'})`);

    const body = NULL_BODY_STATUS.has(result.status) ? null
      : binary ? base64ToBytes(result.body) : result.body;
    return new Response(body as BodyInit | null, {
      status: result.status,
      headers: {
        'Content-Type': result.content_type || 'application/json',
        ...(result.content_disposition ? { 'Content-Disposition': result.content_disposition } : {}),
      },
    });
  } catch (err) {
    console.error(`[platformFetch] ${method} ${url} → invoke FAILED:`, err);
    throw err;
  }
}
