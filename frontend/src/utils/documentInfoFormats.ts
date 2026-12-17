/**
 * The script's language (utils/documentLanguage) through the two text formats
 * a script most often round-trips through, so an accessible export made after
 * a trip through Final Draft or a Fountain app still declares it:
 *
 * - FDX: an `<OpenDraftDocumentInfo Language="fr"/>` element after
 *   `<Content>`, as plugin data rides (utils/pluginData). Final Draft ignores
 *   elements it does not know.
 * - Fountain: a `Language: fr` line on the title page. The format's title page
 *   is open key/value pairs, and other apps pass over a key they do not use.
 *
 * The title travels on the title page in both, and alt text on pictures,
 * which neither format can hold.
 */
import { cleanLanguageTag as languageTag } from './languageNames';

const FDX_ELEMENT = 'OpenDraftDocumentInfo';
const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The FDX lines that carry `language`; none without one. */
export function documentInfoFdxLines(language: string | null | undefined): string[] {
  const tag = languageTag(language);
  return tag ? [`  <${FDX_ELEMENT} Language="${escapeAttr(tag)}"/>`] : [];
}

/** The language an FDX document carries; null for other apps' files. */
export function readFdxLanguage(xmlDoc: Document): string | null {
  const root = xmlDoc.documentElement;
  const holder = root ? Array.from(root.childNodes).find((n): n is Element => n.nodeType === 1 && (n as Element).tagName === FDX_ELEMENT) : undefined;
  return languageTag(holder?.getAttribute('Language'));
}

/** A Fountain title-page `Language:` value, when it is one language tag and nothing else ("Language: none of it" is not). */
export function fountainLanguageValue(value: string): string | null {
  const v = value.trim();
  return /\s/.test(v) ? null : languageTag(v);
}

/** The `Language:` a Fountain title page gives, or null. */
export function fountainLanguage(text: string): string | null {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  if (!/^[A-Za-z][A-Za-z ]*:/.test(lines[0] ?? '')) return null;
  for (const line of lines) {
    if (!line.trim()) break;
    const m = /^language:(.*)$/i.exec(line);
    const tag = m ? fountainLanguageValue(m[1]) : null;
    if (tag) return tag;
  }
  return null;
}
