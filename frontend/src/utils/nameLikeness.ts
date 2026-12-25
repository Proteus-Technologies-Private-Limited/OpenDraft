/** How alike two names are, by letters and by rough sound. Dictation and Script Health share these. */

/**
 * Letters only, without case or accents. With `keepSigns`, the vowel signs of
 * scripts such as Devanagari stay, since they tell names apart there (सीमा and
 * सोम); only the accents of the Latin, Greek and Cyrillic alphabets go.
 */
export function fold(text: string, keepSigns = false): string {
  const base = text.normalize('NFD').toLowerCase().replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/đ/g, 'd').replace(/ß/g, 'ss');
  return keepSigns
    ? base.replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}\p{M}]/gu, '')
    : base.replace(/[^\p{L}\p{N}]/gu, '');
}

/** Roughly how folded text sounds: its consonants, and the vowel it ends on. Empty outside the Latin alphabet. */
export function soundOf(folded: string): string {
  if (!/^[a-z]+$/.test(folded)) return '';
  const body = folded
    .replace(/^(?:kn|gn|pn)/, 'n').replace(/^wr/, 'r').replace(/^x/, 's').replace(/^gh/, 'g')
    .replace(/ph/g, 'f').replace(/gh/g, '').replace(/chr/g, 'kr').replace(/sch|sh|tch|ch/g, 'X').replace(/th/g, 't')
    .replace(/dg/g, 'j').replace(/c(?=[eiy])/g, 's').replace(/ck|c|qu|q/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's')
    .replace(/g(?=[eiy])/g, 'j');
  const ending = body.length < 3 ? '' : /ah?$/.test(body) ? 'A' : /(?:[iy]|ie|ee|ey)$/.test(body) ? 'I' : /ow?$/.test(body) ? 'O' : '';
  const consonants = (/^[aeiouy]/.test(body) ? 'V' : '')
    + body.replace(/(?!^)h/g, '').replace(/w(?![aeiouy])/g, '').replace(/[aeiouy]+/g, '');
  return consonants.replace(/(.)\1+/g, '$1') + ending;
}

/** How many letters to add, drop or change to turn one into the other. */
export function lettersApart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

/** 1 for the same letters, 0 for nothing in common. */
export function likeness(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  return longest ? 1 - lettersApart(a, b) / longest : 0;
}
