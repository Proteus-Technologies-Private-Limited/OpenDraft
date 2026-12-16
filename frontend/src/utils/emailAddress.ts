/**
 * A light check that an email address is worth sending to the server.
 *
 * The server's own check is stricter and stays the authority; this one only
 * catches what a writer can see and fix before a round trip: a missing "@",
 * a comma or space where a dot belongs, nothing after the last dot.
 */
const PLAUSIBLE_EMAIL = /^[^\s@,;:<>()[\]"]+@[^\s@,;:<>()[\]"]+\.[^\s@,;:<>()[\]".]{2,}$/;

export function looksLikeEmail(raw: string): boolean {
  const email = raw.trim();
  if (email.length > 255) return false;
  if (!PLAUSIBLE_EMAIL.test(email)) return false;
  const domain = email.slice(email.lastIndexOf('@') + 1);
  return !domain.startsWith('.') && !domain.includes('..');
}
