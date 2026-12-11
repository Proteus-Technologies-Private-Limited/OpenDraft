// QA driver for the post-2.18.0 feature pass. Injected into the app's web
// view (Chrome via Playwright, Android via CDP, iOS via webinspector), it
// drives the real UI through the DOM and reports what it found.
// Usage: evaluate this file, then `await QA.<step>()`.
window.QA = (() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = (el) => (el?.getAttribute?.('aria-label') || el?.textContent || '').replace(/\s+/g, ' ').trim();
  const visible = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';

  async function waitFor(fn, timeout = 8000, what = 'condition') {
    const end = Date.now() + timeout;
    let last;
    while (Date.now() < end) {
      try { last = typeof fn === 'string' ? document.querySelector(fn) : fn(); } catch (e) { last = null; }
      if (last && (!(last instanceof Element) || visible(last))) return last;
      await sleep(120);
    }
    throw new Error(`timed out waiting for ${typeof fn === 'string' ? fn : what}`);
  }

  /** The visible element matching `selector` whose text includes `label` (exact when `exact`). */
  function find(selector, label, exact = false) {
    const want = label.toLowerCase();
    return [...document.querySelectorAll(selector)].find((el) => {
      if (!visible(el)) return false;
      const t = text(el).toLowerCase();
      return exact ? t === want : t.includes(want);
    }) || null;
  }

  async function click(selectorOrEl, label, exact) {
    const el = typeof selectorOrEl === 'string'
      ? await waitFor(() => (label === undefined ? document.querySelector(selectorOrEl) : find(selectorOrEl, label, exact)), 8000, `${selectorOrEl} "${label ?? ''}"`)
      : selectorOrEl;
    el.scrollIntoView?.({ block: 'center' });
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0 }));
    }
    el.click();
    await sleep(250);
    return el;
  }

  function setValue(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /** Type into a field as a person would: focus it, change it, leave it. */
  async function type(el, value) {
    el.focus();
    setValue(el, value);
    await sleep(100);
    el.blur();
    // A page without focus (a driven emulator or simulator) fires no focus
    // events; send the one React listens for, as leaving the field would.
    if (!document.hasFocus()) el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    await sleep(300);
  }

  function setChecked(el, checked) {
    if (el.checked !== checked) el.click();
  }

  async function go(path) {
    history.pushState({}, '', path);
    dispatchEvent(new PopStateEvent('popstate'));
    await sleep(1200);
  }

  /** Open a menu-bar menu and choose an item (and sub-item). */
  async function menu(name, ...items) {
    await click('.menu-bar button, .menu-bar [role=menuitem]', name, true);
    for (const item of items) {
      await click('.menu-dropdown [role=menuitem], .menu-dropdown button, .menu-dropdown li', item);
    }
  }

  const dialog = () => [...document.querySelectorAll('[role=dialog], .dialog-box')].filter(visible).pop() || null;
  const dialogText = () => text(dialog());
  const toasts = () => [...document.querySelectorAll('.toast, [class*=toast]')].filter(visible).map(text);
  const editor = () => document.querySelector('.ProseMirror')?.editor;

  const errors = [];
  if (!window.__qaErrorsHooked) {
    window.__qaErrorsHooked = true;
    window.addEventListener('error', (e) => errors.push(String(e.message)));
    window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason?.message || e.reason)));
  }

  return { sleep, text, visible, waitFor, find, click, setValue, type, setChecked, go, menu, dialog, dialogText, toasts, editor, errors, results: {} };
})();
'qa-lib loaded';
