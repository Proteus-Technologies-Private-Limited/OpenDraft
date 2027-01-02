// First: plugins compiled in at build time (OPENDRAFT_PLUGINS, see
// vite.plugins.ts) must be registered before anything renders. Empty unless set.
import 'virtual:opendraft-plugins';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.tsx';
import { initStorage } from './services/api';
import { startOfflineCloudSync } from './services/offlineCloud';
import { startDeviceProjectSync } from './services/deviceProjectSync';
import { initScratchAssets } from './services/scratchAssets';
import { scheduleScratchSweep } from './services/scratchSweep';
import { initDemoInfo } from './services/demoInfo';
import { getOS, isTauri } from './services/platform';
import { isPhoneDevice, watchPhoneDevice, PHONE_DEVICE_CHANGE_EVENT } from './utils/phoneDevice';
import { useEditorStore } from './stores/editorStore';
import { initCustomFonts } from './services/customFonts';
import { detectDeviceFonts } from './utils/deviceFonts';
import { applyAppearance, applyNativeTheme, readAppearance } from './utils/appearance';
import { applyColorTheme, findTheme, readColorThemeState } from './utils/colorThemes';
import { initAccessibility } from './stores/accessibilityStore';
import { initI18n } from './i18n';
import { loadRuntimePlugins } from './plugins/runtimeLoader';
import { watchFoldPosture, isFoldableDevice } from './utils/foldPosture';
import { recordSession } from './services/storeReview';
import { nativeKeyboardTop } from './utils/softKeyboard';
import { installDialogFallback } from './utils/dialogFallback';

/**
 * Keep the `ios-windowed` class in sync with whether the app is running in an
 * iPadOS window rather than full-screen.
 *
 * iPadOS draws its own window-management control — the three-dot pill — inside
 * the top-leading corner of a windowed app, on top of the app's own content,
 * and it is not reported through the safe-area insets.  The menu bar has to
 * reserve room for it or the File menu sits underneath it and cannot be
 * tapped.  Full-screen apps have no such control, so the gutter is applied
 * only where it is needed.
 *
 * iPadOS exposes no "am I in a window" API, so infer it from geometry: a
 * full-screen app fills the screen in BOTH axes, while Split View, Slide Over
 * and a free-floating window never do.
 *
 * Matching on width alone was not enough. A window dragged out to the full
 * width of the screen but left short of its height is still a window, still
 * carries the pill, and was being read as full-screen — so the gutter
 * collapsed and the control landed on top of the File menu. Both axes have to
 * span before the app can conclude there is no window frame around it.
 *
 * iPhone never has a window frame, so it is excluded outright: a hair of
 * measurement noise there would otherwise indent the menu bar for a control
 * that does not exist.
 */
function trackIpadWindowMode(): void {
  const TOLERANCE_PX = 2;

  const isWindowed = (): boolean => {
    // iPadOS reports a desktop-class UA, so an iPad is told from a Mac by its
    // touch points, and from an iPhone by name.
    const ua = navigator.userAgent || '';
    const isIpad = /ipad/i.test(ua)
      || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    if (!isIpad) return false;

    const screenW = window.screen?.width || 0;
    const screenH = window.screen?.height || 0;
    // No screen metrics to compare against — assume full-screen rather than
    // indenting the menu bar for a control that may not be there.
    if (!screenW || !screenH) return false;

    const near = (a: number, b: number) => Math.abs(a - b) <= TOLERANCE_PX;
    const long = Math.max(screenW, screenH);
    const short = Math.min(screenW, screenH);
    const w = window.innerWidth;
    const h = window.innerHeight;
    // Either orientation, but the window has to fill the screen in both axes.
    const spansScreen = (near(w, long) && near(h, short))
      || (near(w, short) && near(h, long));
    return !spansScreen;
  };

  const apply = () => {
    document.documentElement.classList.toggle('ios-windowed', isWindowed());
  };

  window.addEventListener('resize', apply);
  window.addEventListener('orientationchange', apply);
  apply();
}

async function init() {
  // Safari 15.0–15.3 has no <dialog>. A failure here costs those windows, not the app.
  try { installDialogFallback(); } catch (err) { console.error('Could not set up the dialog fallback:', err); }

  // Apply the remembered appearance before first render to avoid a flash.
  applyAppearance(readAppearance());
  const colorThemes = readColorThemeState();
  applyColorTheme(findTheme(colorThemes.active, colorThemes.custom), colorThemes.pages);
  initAccessibility();
  // Not awaited: the native popups only need it by the time one is opened.
  void applyNativeTheme(readAppearance());

  // Platform class for the safe-area rules in screenplay.css.  viewport-fit
  // now lives in the static meta tag in index.html — patching it here ran too
  // late on iOS, which reads the tag once at first layout.
  const platformOS = getOS();
  if (platformOS === 'android') document.documentElement.classList.add('android');
  if (platformOS === 'ios') document.documentElement.classList.add('ios');
  // Phone-sized touch chrome (screenplay.css), independent of the view layout
  // the writer picks: a phone is fingers on a small screen either way.
  if (isPhoneDevice()) document.documentElement.classList.add('phone');
  // ...and kept current, for a browser that changes what it reports under an
  // open page (DevTools device mode). The toolbar re-measures what fits on
  // the event, since its buttons change size without its width changing.
  watchPhoneDevice((phone) => {
    // Confirmed foldables update chrome together with the debounced posture,
    // after readers have captured their place and before the layout reflows.
    if (isFoldableDevice()) return;
    document.documentElement.classList.toggle('phone', phone);
    useEditorStore.getState().followDevice(phone);
    window.dispatchEvent(new Event(PHONE_DEVICE_CHANGE_EVENT));
  });

  watchFoldPosture((state) => {
    if (isFoldableDevice()) {
      document.documentElement.classList.toggle('phone', state.size === 'phone');
      useEditorStore.getState().followFoldPosture();
      window.dispatchEvent(new Event(PHONE_DEVICE_CHANGE_EVENT));
    }
  });

  // The iOS app's WKWebView has none of the browser fold APIs, so ask the
  // native side to report the hinge (iOS 27.1+, foldable iPhones). Its reports
  // arrive as NATIVE_FOLD_EVENT, which the watcher above already listens for;
  // elsewhere the command answers false and nothing changes.
  if (platformOS === 'ios' && isTauri()) {
    void import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke<boolean>('fold_watch_start'))
      .catch((error) => console.error('[fold] Could not start native posture reports:', error));
  }

  // One more launch toward asking for a store rating (a no-op off the phone
  // apps). Counters stay on this device; see services/storeReview.ts.
  try {
    recordSession();
  } catch (error) {
    console.warn('[storeReview] could not count this launch:', error);
  }

  // Only the native app has iPadOS window controls drawn over it — a Split
  // View Safari tab showing the web build has the browser's chrome instead,
  // and would get an indented menu bar for a control that is not there.
  if (platformOS === 'ios' && isTauri()) trackIpadWindowMode();

  // Track the visual viewport height as a CSS variable so dialogs/overlays can
  // shrink when the soft keyboard appears. Android WebView's `dvh` unit is
  // unreliable for keyboard insets, but `visualViewport.height` is accurate.
  //
  // On an iPhone the same height also sizes the whole app (html.ios.phone in
  // screenplay.css). iOS does not shrink the page for the keyboard; it scrolls
  // the document instead, until the caret clears it — which on a phone carried
  // the menu bar up under the Dynamic Island with nothing to bring it back.
  // Fitting the app above the keyboard and pinning the document at the top
  // leaves the editor's own scroller as the only thing that moves, which is
  // what ProseMirror already scrolls to keep the caret in view.
  //
  // The Android app has the same problem by a different route (a Play Store
  // review: "when I open the keyboard and scroll, the top menu goes away").
  // Its windows are edge to edge, so the keyboard never resizes the WebView.
  // Current WebViews shrink only the visual viewport and then pan the whole
  // page up to show the caret — scrollY stays 0, but the menu bar slides
  // under the status bar and off the screen. Older ones shrink nothing and
  // leave the caret behind the keyboard. Both get the iPhone treatment: the
  // app ends where the keyboard begins (taken from the activity's inset
  // report when the viewport does not say), and a pan is undone.
  const root = document.documentElement;
  const isIosPhone = () => root.classList.contains('ios') && root.classList.contains('phone');
  const isAndroid = () => root.classList.contains('android');
  // An iPad or an open foldable while the script is being typed in: its bars end at the keyboard too.
  const isIosTabletWriting = () => root.classList.contains('ios') && !!document.querySelector('.app-container.is-tablet-writing');
  // The apps lock page zoom (index.html), but a mobile browser may zoom the
  // page anyway (iOS Safari ignores user-scalable=no). A reader who has done
  // so is panning on purpose: undoing that pan would snap the view back.
  const isPinchZoomed = () => (window.visualViewport?.scale ?? 1) > 1.01;
  const pinDocument = () => {
    if (isPinchZoomed()) return;
    if (isIosPhone() || isIosTabletWriting()) {
      if (window.scrollY !== 0 || (window.visualViewport?.offsetTop ?? 0) !== 0) window.scrollTo(0, 0);
    } else if (isAndroid() && (window.visualViewport?.offsetTop ?? 0) > 0) {
      // window.scrollTo moves only the layout viewport, which is already at
      // the top; scrolling an element into view moves the visual one too.
      try {
        document.querySelector('.app-container')?.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
      } catch (err) {
        console.warn('[keyboard] could not bring the menu bar back into view:', err);
      }
    }
  };
  // The caret is scrolled into view when it is tapped, while the editor is
  // still full height; the keyboard then takes the bottom half away. Once the
  // app has shrunk, bring the caret back above it.
  const revealCaret = () => {
    try {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const node = sel.focusNode;
      const el = node && (node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement);
      const scroller = el?.closest('.editor-main');
      if (!el || !scroller) return;
      let rect = sel.getRangeAt(0).getBoundingClientRect();
      // A collapsed range can report an empty box (WebKit, empty lines).
      if (rect.top === 0 && rect.bottom === 0) rect = el.getBoundingClientRect();
      const box = scroller.getBoundingClientRect();
      // Less on a short screen, where twice that is taller than what shows.
      const margin = Math.min(48, box.height / 4);
      if (rect.bottom > box.bottom - margin) scroller.scrollTop += rect.bottom - (box.bottom - margin);
      else if (rect.top < box.top + margin) scroller.scrollTop -= box.top + margin - rect.top;
    } catch (err) {
      console.warn('[keyboard] could not reveal the caret:', err);
    }
  };
  // A phone on its side with the keyboard up has little over 100px left. The
  // top bar steps aside there (workspaceLayout.css), or no line of the script shows.
  const TIGHT_HEIGHT = 220;
  let lastHeight = 0;
  let revealTimer: ReturnType<typeof setTimeout> | undefined;
  const updateViewportHeight = () => {
    const vv = window.visualViewport;
    // In layout pixels: a pinch-zoomed page shrinks the visual viewport by its
    // scale, which is not a keyboard and must not resize the layout.
    let h = vv ? vv.height * (vv.scale || 1) : window.innerHeight;
    if (isAndroid()) {
      const keyboardTop = nativeKeyboardTop(window);
      if (keyboardTop !== null) h = Math.min(h, keyboardTop);
      // Any shortfall is the keyboard: the height is unscaled and the app has
      // no browser toolbar to collapse. 8px: below any keyboard, above rounding.
      const open = window.innerHeight - h > 8;
      root.classList.toggle('keyboard-open', open);
      root.classList.toggle('keyboard-tight', open && h < TIGHT_HEIGHT);
      root.style.setProperty('--vv-height', `${h}px`);
      pinDocument();
      if (open && h !== lastHeight) {
        clearTimeout(revealTimer);
        revealTimer = setTimeout(revealCaret, 120);
      }
      lastHeight = h;
      return;
    }
    root.style.setProperty('--vv-height', `${h}px`);
    if (isIosPhone()) {
      // The keyboard covers the home indicator, so its inset is not owed.
      // 120px: more than any browser toolbar collapsing, less than a keyboard.
      // Zoomed, iOS reports innerHeight in visual pixels, so measure against
      // the layout viewport, which neither the zoom nor the keyboard changes.
      const full = isPinchZoomed() ? root.clientHeight : window.innerHeight;
      const open = !!vv && full - h > 120;
      root.classList.toggle('keyboard-open', open);
      root.classList.toggle('keyboard-tight', open && h < TIGHT_HEIGHT);
      pinDocument();
      // The keyboard animates in over several resizes; check once it settles.
      if (open && h !== lastHeight) {
        clearTimeout(revealTimer);
        revealTimer = setTimeout(revealCaret, 120);
      }
    } else if (root.classList.contains('ios')) {
      // A tablet or an open foldable: the bars make room while the keyboard is
      // up. The strip a hardware keyboard leaves on screen is shorter than this.
      const open = !!vv && !isPinchZoomed() && window.innerHeight - h > 120;
      root.classList.toggle('keyboard-open', open);
      // The bars for writing are drawn once the class is seen, so look after that.
      clearTimeout(revealTimer);
      if (open) revealTimer = setTimeout(() => { if (isIosTabletWriting()) { pinDocument(); revealCaret(); } }, 120);
    }
    lastHeight = h;
  };
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', updateViewportHeight);
    window.visualViewport.addEventListener('scroll', updateViewportHeight);
  }
  window.addEventListener('resize', updateViewportHeight);
  // The Android activities report the keyboard where the viewport cannot.
  window.addEventListener('opendraft:keyboardchange', updateViewportHeight);
  window.addEventListener('scroll', pinDocument, { passive: true });
  // The app's own frame hides what overflows it, which still lets the browser
  // scroll it to show a selection (iOS does as the keyboard closes on a found
  // word). Nobody can scroll it back, and the top bar stays under the clock.
  window.addEventListener('scroll', (event) => {
    const frame = event.target;
    if (frame instanceof HTMLElement && frame.classList.contains('app-container') && frame.scrollTop !== 0) frame.scrollTop = 0;
  }, { passive: true, capture: true });
  updateViewportHeight();

  // The interface language, before anything can show text. English is bundled;
  // the writer's own language is one small chunk away. A failure leaves the
  // app in English rather than stopping it.
  try {
    await initI18n();
  } catch (err) {
    console.error('[i18n] could not start; the app will stay in English', err);
  }

  // On Tauri (desktop + mobile) this swaps the HTTP api with local SQLite.
  // On web it is a no-op — the Python backend is used as-is.
  // initStorage() handles its own timeout and fallback internally —
  // no additional wrapping needed here.
  await initStorage();
  startOfflineCloudSync();
  startDeviceProjectSync();

  // Where images go for a document that has no project yet, so the bytes never
  // sit inside the document (and never inside a recovery snapshot). Awaited:
  // once it resolves, image URLs resolve synchronously on Tauri.
  await initScratchAssets();
  // Housekeeping for images left behind by abandoned documents. Deliberately
  // late and idle — a delayed sweep costs disk, a hasty one costs a picture.
  scheduleScratchSweep();

  // Bring back the writer's own TTF/OTF fonts, and work out which of the
  // registry's system faces this machine actually has, before the first
  // document renders — otherwise a script written in an installed font shows
  // Courier for a frame. Neither can stop the app starting.
  initCustomFonts().catch((err) => console.warn('[fonts] custom fonts unavailable:', err));

  // Measuring a few hundred families is a few hundred canvas calls on the main
  // thread — nothing next to a document, but no reason to make first paint wait
  // for it either.
  const findDeviceFonts = () => {
    try {
      detectDeviceFonts();
    } catch (err) {
      console.warn('[fonts] device font detection failed:', err);
    }
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(findDeviceFonts, { timeout: 4000 });
  else setTimeout(findDeviceFonts, 1200);

  // Fetch the backend's demo-mode flag once so CollabLoginDialog/SettingsPage
  // can decide whether to show demo warnings. Non-blocking best-effort.
  // Browser only: the apps keep scripts in local SQLite and need no server at
  // launch, so this would be a request to open-draft.com on every start (and a
  // 10 s timeout offline). Both dialogs fetch the flag themselves when opened.
  if (!isTauri()) initDemoInfo().catch(() => {});

  // Set initial native window title on desktop (for macOS Window menu)
  import('./services/platform').then(({ isDesktopTauri }) => {
    if (!isDesktopTauri()) return;
    import('@tauri-apps/api/core').then(({ invoke }) => {
      invoke('set_window_title', { title: 'Untitled Screenplay' }).catch(() => {});
    });
  });

  // Plugins installed on the server (backend/plugins/<id>/), web only. Before
  // the first render, so their panels, menus and editor extensions are there
  // from the start; a missing, slow or broken plugin is logged and skipped,
  // and this never waits longer than a few seconds.
  try {
    await loadRuntimePlugins();
  } catch (err) {
    console.error('[plugins] runtime plugins were not loaded', err);
  }

  // Clear the loading-timeout diagnostic (and remove overlay if it fired early)
  if ((window as any)._renderTimeout) clearTimeout((window as any)._renderTimeout);
  const fatalOverlay = document.getElementById('_fatal');
  if (fatalOverlay) fatalOverlay.remove();

  // Retire the "OpenDraft failed to start" overlay for the rest of the
  // session: from here on a stray error or rejection is a fault inside a
  // running app, and a full-screen overlay with no way out of it would strand
  // the writer in their document (issue #97). See the flag's note in
  // index.html.
  (window as any).__odBooted = true;

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </StrictMode>,
  );
}

init().catch((err) => {
  console.error('Fatal init error:', err);
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:99999;background:#1a1a2e;color:#ff6b6b;font:14px/1.6 monospace;padding:40px;white-space:pre-wrap;';
  d.textContent = 'OpenDraft failed to start:\n\n' + (err?.stack || err?.message || String(err));
  document.body.appendChild(d);
});
