/**
 * What a script stores about its house style (`_houseStyle`), and reading it
 * back. The editor store needs this at startup; the checker itself
 * (utils/houseStyle) loads with its dialog.
 */

// i18n-ignore-start: the choices are samples of written English, the language the rules are for
/** Each rule's choices, by the sample that names it. `off` is always one too. */
export const STYLE_RULES = {
  serialComma: { use: 'red, white, and blue', omit: 'red, white and blue' },
  numbers: { hundred: 'zero – one hundred', ten: 'zero – ten', nine: 'zero – nine' },
  sentenceNumber: { words: 'Twelve came.' },
  percent: { word: '5 percent', symbol: '5%' },
  time: { periods: '10 a.m.', lower: '10 am', upper: '10 AM' },
  decades: { plain: '1980s' },
  dash: { em: 'one—two', en: 'one – two' },
  ellipsis: { spaced: 'well . . . no', character: 'well… no', dots: 'well... no' },
  quotes: { curly: '“Don’t”', straight: '"Don\'t"' },
  quotePunctuation: { inside: '“Yes,” / “No.”' },
  sentenceSpace: { one: 'End. Next', two: 'End.  Next' },
  initials: { spaced: 'J. K. Lee', closed: 'J.K. Lee' },
  possessive: { s: 'James’s', apostrophe: 'James’' },
  consistency: { on: 'email / e-mail' },
} as const;
// i18n-ignore-end

export type StyleRule = keyof typeof STYLE_RULES;
export const STYLE_RULE_IDS = Object.keys(STYLE_RULES) as StyleRule[];

export interface WordChoice {
  use: string;
  avoid: string[];
}

export interface HouseStyle {
  /** The choice made for each rule; a rule that is absent is off. */
  rules: Partial<Record<StyleRule, string>>;
  words: WordChoice[];
  /** Leave Dialogue, Parenthetical and Lyrics alone: people don't talk to a style guide. */
  skipDialogue: boolean;
  /** Findings the writer chose to leave, by `findingKey`. */
  ignored: string[];
}

export const EMPTY_STYLE: HouseStyle = { rules: {}, words: [], skipDialogue: false, ignored: [] };

const MAX_WORDS = 2000;
const MAX_IGNORED = 5000;
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);

/** A stored or opened style, with anything it should not hold dropped; null when it is not one. */
export function normalizeHouseStyle(value: unknown): HouseStyle | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (!raw.rules && !raw.words) return null;
  const chosen = (raw.rules && typeof raw.rules === 'object' ? raw.rules : {}) as Record<string, unknown>;
  const rules: HouseStyle['rules'] = {};
  for (const id of STYLE_RULE_IDS) {
    const choice = chosen[id];
    if (typeof choice === 'string' && Object.hasOwn(STYLE_RULES[id], choice)) rules[id] = choice;
  }
  const words = (Array.isArray(raw.words) ? raw.words : []).flatMap((w): WordChoice[] => {
    const use = typeof w?.use === 'string' ? w.use.trim() : '';
    const avoid = strings(w?.avoid).map((a) => a.trim()).filter((a) => a && a !== use);
    return use && avoid.length ? [{ use, avoid }] : [];
  }).slice(0, MAX_WORDS);
  return { rules, words, skipDialogue: raw.skipDialogue === true, ignored: strings(raw.ignored).slice(-MAX_IGNORED) };
}
