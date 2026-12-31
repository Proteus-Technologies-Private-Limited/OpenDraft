import { writeRichClipboard, type CopiedAs } from './clipboardCommands';

/** Copy plain text, also where the browser has no clipboard API (a page over plain http). */
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  // An open dialog takes the focus back from anything outside it, and only a focused field is copied.
  const focused = document.activeElement;
  const host = [...document.querySelectorAll('[aria-modal="true"]')].pop() ?? document.body;
  host.appendChild(textarea);
  textarea.focus({ preventScroll: true });
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();
  if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  if (!copied) throw new Error('The browser did not copy the text');
}

/** Copy formatted text with a plain version beside it, and say which of them was copied. */
export async function copyRichText(html: string, text: string): Promise<CopiedAs> {
  if (navigator.clipboard && window.isSecureContext) {
    const copied = await writeRichClipboard(html, text);
    if (copied) return copied;
  }
  const holder = document.createElement('div');
  holder.innerHTML = html;
  holder.style.position = 'fixed';
  holder.style.opacity = '0';
  document.body.appendChild(holder);
  try {
    const selection = window.getSelection();
    selection?.removeAllRanges();
    const range = document.createRange();
    range.selectNodeContents(holder);
    selection?.addRange(range);
    return document.execCommand('copy') ? 'formatted' : null;
  } finally {
    holder.remove();
  }
}
