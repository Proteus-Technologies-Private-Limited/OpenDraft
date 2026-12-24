import { writeClipboard } from './clipboardCommands';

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
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

/** Copy formatted text with a plain version beside it. False when nothing was copied. */
export async function copyRichText(html: string, text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) return writeClipboard(html, text);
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
    return document.execCommand('copy');
  } finally {
    holder.remove();
  }
}
