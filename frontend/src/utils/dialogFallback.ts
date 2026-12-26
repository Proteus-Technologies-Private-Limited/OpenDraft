/**
 * `<dialog>.showModal()` for WebKit older than Safari 15.4, which has no dialog
 * element at all: there the tag is an unknown inline element, and the first
 * call threw and took the whole app down with it.
 *
 * It covers what the app's native dialogs rely on: hidden until opened, drawn
 * over the app, Escape sent as `cancel`, and focus and clicks kept inside.
 * Nothing is added beside the dialog, because React may take the dialog away
 * without calling `close()`; one that has left the page simply stops counting.
 *
 * Does nothing where the browser has its own.
 */
import { focusableElements, isTopModal } from './modalAccessibility';

type FallbackDialog = HTMLElement & { returnValue?: string };

const open: { dialog: FallbackDialog; opener: Element | null }[] = [];

// `:where()` adds no specificity, so the app's own rules still win, as they do
// over a browser's built-in sheet. The height matters: `dvh` arrived in 15.4
// too, so the `100dvh` limits in screenplay.css are dropped and a long dialog
// would run off the screen. The shadow stands in for `::backdrop`.
const STYLE = `
:where(dialog) { display: block; position: fixed; inset: 0; margin: auto; width: fit-content; height: fit-content;
  max-height: calc(var(--vv-height, 100vh) - 2rem - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
  overflow: auto; z-index: 2147483647; box-shadow: 0 0 0 200vmax rgba(0, 0, 0, .6); }
dialog:not([open]) { display: none !important; }
`;

function topDialog(): FallbackDialog | null {
  while (open.length && !open[open.length - 1].dialog.isConnected) open.pop();
  return open[open.length - 1]?.dialog ?? null;
}

function focusInside(dialog: FallbackDialog, last = false): void {
  const items = focusableElements(dialog);
  const target = last ? items[items.length - 1] : items[0];
  if (target) { target.focus(); return; }
  if (!dialog.hasAttribute('tabindex')) dialog.tabIndex = -1;
  dialog.focus();
}

function showModal(this: FallbackDialog): void {
  if (!this.isConnected) throw new DOMException('The dialog is not in the page.', 'InvalidStateError');
  topDialog();
  if (open.some((entry) => entry.dialog === this)) return;
  open.push({ dialog: this, opener: document.activeElement });
  this.setAttribute('open', '');
  this.setAttribute('role', 'dialog');
  this.setAttribute('aria-modal', 'true');
  if (!this.contains(document.activeElement)) focusInside(this);
}

function close(this: FallbackDialog, returnValue?: string): void {
  const index = open.findIndex((entry) => entry.dialog === this);
  const [entry] = index < 0 ? [] : open.splice(index, 1);
  if (returnValue !== undefined) this.returnValue = returnValue;
  if (!this.hasAttribute('open')) return;
  this.removeAttribute('open');
  this.removeAttribute('aria-modal');
  if (entry?.opener instanceof HTMLElement && entry.opener.isConnected) entry.opener.focus();
  this.dispatchEvent(new Event('close'));
}

/** The app behind an open dialog takes no clicks. A click made by code, such as a download link's, still goes through. */
function keepPointerInside(event: Event): void {
  const dialog = topDialog();
  if (!dialog || !event.isTrusted || (event.target instanceof Node && dialog.contains(event.target))) return;
  event.stopPropagation();
  if (event.cancelable) event.preventDefault();
}

function onFocusIn(event: FocusEvent): void {
  const dialog = topDialog();
  if (dialog && event.target instanceof Node && !dialog.contains(event.target)) focusInside(dialog);
}

function onKeyDown(event: KeyboardEvent): void {
  const dialog = topDialog();
  // A popup or a window opened inside the dialog answers its own keys first.
  if (!dialog || event.defaultPrevented || event.isComposing || !isTopModal(dialog)) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) close.call(dialog);
  } else if (event.key === 'Tab') {
    const items = focusableElements(dialog);
    const edge = event.shiftKey ? items[0] : items[items.length - 1];
    if (items.length && document.activeElement !== edge && dialog.contains(document.activeElement)) return;
    event.preventDefault();
    focusInside(dialog, event.shiftKey);
  }
}

/** Call before the first render. Returns whether the fallback was needed. */
export function installDialogFallback(): boolean {
  const sample = document.createElement('dialog') as Partial<HTMLDialogElement>;
  if (typeof sample.showModal === 'function') return false;
  Object.defineProperties(Object.getPrototypeOf(sample), {
    showModal: { value: showModal, writable: true, configurable: true },
    close: { value: close, writable: true, configurable: true },
  });
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.prepend(style);
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'touchstart', 'touchend']) {
    window.addEventListener(type, keepPointerInside, { capture: true, passive: false });
  }
  window.addEventListener('focusin', onFocusIn);
  window.addEventListener('keydown', onKeyDown);
  return true;
}
