/**
 * What a character profile says about how they sound — age, accent, tone —
 * and how well a voice fits it. Table Read uses this to cast characters
 * whose voice the writer has not chosen.
 *
 * Voices describe themselves loosely: ElevenLabs has age and accent labels,
 * Gemini one word of character, system voices often only a language tag. So
 * this only ranks voices against each other; a voice that says nothing about
 * itself is neither favoured nor ruled out.
 */
import type { CharacterProfile } from '../../stores/editorStore';
import type { VoiceInfo } from './types';

const AGE_BANDS = ['child', 'young', 'middle', 'old'] as const;
type AgeBand = typeof AGE_BANDS[number];

export interface SoundsLike {
  age?: AgeBand;
  accents: string[];
  tones: string[];
}

/** Accent, the words for it, and the region of a language tag that implies it. */
const ACCENTS: [accent: string, words: RegExp, region?: string][] = [
  ['british', /\b(british|english accent|cockney|estuary|posh|received pronunciation|rp|london(er)?)\b/i, 'gb'],
  ['scottish', /\b(scottish|scots|glaswegian|gbsct|scotland)\b/i],
  ['welsh', /\b(welsh|gbwls)\b/i],
  ['irish', /\b(irish|dublin(er)?)\b/i, 'ie'],
  ['southern', /\b(southern|texan|deep south)\b/i],
  ['american', /\b(american|new yorker|brooklyn|midwestern|southern|texan|deep south)\b/i, 'us'],
  ['australian', /\b(australian|aussie)\b/i, 'au'],
  ['newzealand', /\b(new zealand(er)?|kiwi)\b/i, 'nz'],
  ['canadian', /\b(canadian|qu[eé]b[eé]cois)\b/i, 'ca'],
  ['indian', /\bindian\b/i, 'in'],
  ['southafrican', /\bsouth african\b/i, 'za'],
  ['nigerian', /\bnigerian\b/i, 'ng'],
  ['kenyan', /\bkenyan\b/i, 'ke'],
  ['mexican', /\bmexican\b/i, 'mx'],
  ['argentinian', /\bargentin(e|ian|ean)\b/i, 'ar'],
  ['colombian', /\bcolombian\b/i, 'co'],
  ['castilian', /\bcastilian\b/i, 'es'],
  ['brazilian', /\bbrazilian\b/i, 'br'],
];

/** Words writers and voice providers use for the same quality. */
const TONES: [tone: string, words: RegExp][] = [
  ['gravelly', /\b(gravel\w*|rasp\w*|gruff\w*|husky|hoarse)\b/i],
  ['soft', /\b(soft\w*|gentle|gently|hushed|timid\w*|meek\w*)\b/i],
  ['breathy', /\bbreathy\b/i],
  ['warm', /\b(warm\w*|friendly|motherly|fatherly)\b/i],
  ['smooth', /\b(smooth\w*|velvety?|silky|suave)\b/i],
  ['bright', /\b(bright\w*|upbeat|cheer(y|ful\w*)|lively|bubbly|energetic\w*|excitable|perky)\b/i],
  ['firm', /\b(firm\w*|stern\w*|authoritative\w*|commanding|confident\w*)\b/i],
  ['calm', /\b(calm\w*|measured|relaxed|easy-?going|laid-?back|casual\w*)\b/i],
  ['deep', /\b(deep|low-pitched|baritone)\b/i],
  ['learned', /\b(knowledgeable|informative|scholarly|professorial|academic)\b/i],
];

const matching = (table: [string, RegExp, string?][], text: string) =>
  table.filter(([, words]) => words.test(text)).map(([name]) => name);

/** "40s", "late 30s", "8", "teenage", "elderly" → the band a voice would be sold as. */
function ageBand(text: string): AgeBand | undefined {
  const t = text.trim().toLowerCase();
  const n = /\d+/.exec(t);
  if (n) {
    const years = Number(n[0]);
    return years < 13 ? 'child' : years < 30 ? 'young' : years < 60 ? 'middle' : 'old';
  }
  if (/\b(child\w*|kid|toddler|infant)\b/.test(t)) return 'child';
  if (/\b(teen\w*|adolescent|young\w*|youth\w*|twenties)\b/.test(t)) return 'young';
  if (/\b(middle[-_ ]?aged?|mature|thirties|forties|fifties)\b/.test(t)) return 'middle';
  if (/\b(old|elderly|senior|aged|grandm\w*|grandp\w*|sixties|seventies|eighties|nineties)\b/.test(t)) return 'old';
  return undefined;
}

export function profileSound(profile: CharacterProfile | undefined): SoundsLike {
  if (!profile) return { accents: [], tones: [] };
  const speech = (profile.speechPattern || '').replace(/<[^>]*>/g, ' ');
  // A field of the writer's own, such as "Accent: Irish".
  const own = Object.entries(profile.traits ?? {})
    .filter(([field]) => /accent|dialect|voice/i.test(field))
    .map(([, value]) => value);
  const text = [speech, ...own].join('; ');
  return { age: ageBand(profile.age || ''), accents: matching(ACCENTS, text), tones: matching(TONES, text) };
}

/** Has the profile anything to match a voice by? */
export function saysHowTheySound(s: SoundsLike): boolean {
  return !!s.age || s.accents.length > 0 || s.tones.length > 0;
}

function voiceSound(v: VoiceInfo): SoundsLike {
  const text = `${v.name}, ${v.detail ?? ''}, ${v.lang}`;
  const region = /[-_]([a-z]{2})(?=[-_]|$)/i.exec(v.lang)?.[1].toLowerCase();
  const accents = matching(ACCENTS, text);
  for (const [accent, , of] of ACCENTS) {
    if (of && of === region && !accents.includes(accent)) accents.push(accent);
  }
  return { age: ageBand(`${v.name}, ${v.detail ?? ''}`.replace(/\d+/g, '')), accents, tones: matching(TONES, v.detail ?? '') };
}

/** How well a voice fits: 0 when nothing is known, higher is better, below 0 is a poor match. */
export function voiceFit(wanted: SoundsLike, voice: VoiceInfo): number {
  if (!saysHowTheySound(wanted)) return 0;
  const has = voiceSound(voice);
  let fit = 4 * wanted.accents.filter((a) => has.accents.includes(a)).length
    + wanted.tones.filter((t) => has.tones.includes(t)).length;
  if (wanted.age && has.age) {
    const apart = Math.abs(AGE_BANDS.indexOf(wanted.age) - AGE_BANDS.indexOf(has.age));
    fit += apart === 0 ? 2 : apart === 1 ? 0 : -2;
  }
  return fit;
}
