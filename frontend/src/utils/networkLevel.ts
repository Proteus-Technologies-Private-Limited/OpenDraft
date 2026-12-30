/**
 * Script Health's network standards check: what a broadcast or basic cable
 * network usually cuts, for the level the writer says the script is meant for.
 *
 * - Language is looked for where the audience hears or reads it: dialogue,
 *   lyrics, text messages, and words in quotation marks in the action (a sign).
 * - Nudity, sex and graphic violence are looked for in what is shown.
 *
 * English only, by fixed words. Networks publish no list and each has its own
 * standards department, so these are the clear cases: words now common on
 * broadcast (damn, hell, bitch) are left alone, and slurs are not covered.
 */
import type { Node as PmNode } from '@tiptap/pm/model';
import { TEXT_MESSAGE_ID, type FormattingTemplate } from '../stores/formattingTypes';
import { useEditorStore } from '../stores/editorStore';
import { scriptIsEnglish } from './acceptTagSuggestions';
import { styleBlocks } from './houseStyle';
import type { NetworkLevel } from './scriptProfile';

export type NetworkCheck = 'broadcastLanguage' | 'broadcastNudity' | 'broadcastViolence' | 'cableLanguage' | 'cableNudity';

export interface NetworkFinding {
  check: NetworkCheck;
  /** The first of the words. */
  position: number;
  /** The words found in this paragraph or speech, each once. */
  reference: string;
  excerpt: string;
  /** For cableLanguage, which is rationed: how many such words the script has. */
  total?: number;
}

/** Whole words. What stands before one is matched as a group: Safari before 16.4 cannot read a lookbehind. */
const words = (...patterns: string[]) => new RegExp(`(^|[^\\p{L}\\p{N}])(?:${patterns.join('|')})(?![\\p{L}\\p{N}])`, 'giu');

const STRONGEST = ['\\p{L}*fuck\\p{L}*', 'cunt(?:s|y|ish)?', 'cock[ -]?suck(?:ers?|ing)'];
const STRONG = [
  '(?:(?:bull|horse|chicken|dog|bat|ape|dip|jack|dumb)[ -]?)?shit(?:s|e|ty|tier|tiest|ting|ted|ter|less|loads?|heads?|holes?|show|storm|bags?|faced?)?',
  'assholes?', 'tits', 'titt(?:y|ies)',
];

/** "The naked eye", "nude heels" and "a topless Jeep" show nobody. */
const NOBODY = '(?![ -]+(?:eyes?|truth|ambition|flames?|bulbs?|lights?|branch(?:es)?|trees?|steel|blades?|aggression|fear|greed|lipstick|heels|pumps|tights|stockings|nail|jeeps?|cars?|convertibles?|roadsters?|trucks?|vans?|buggy))';
const PARTLY = /(?:^|[^\p{L}])(?:half|semi)[ -]$/iu;
const NUDITY = [
  `(?:naked|nude|topless)${NOBODY}`, '(?:full(?:-| )frontal )?nudity', 'full(?:-| )frontal', '(?:bare|exposed|naked) (?:breasts?|buttocks|genitals)',
  'penis(?:es)?', 'vaginas?', 'genitals?', 'genitalia', 'nipples',
  'masturbat(?:es?|ed|ing|ion)', 'orgasms?', 'oral sex', 'blow ?jobs?', 'ejaculat(?:es?|ed|ing|ion)', 'thrusts? into (?:her|him|them)',
];
/** "Has a sex life" is no scene. */
const SEX = ['(?:have|has|had|having) (?:\\p{L}+ )?sex(?![ -]+(?:lives|life|appeal|drive|ed|education|symbol|change|shop|scandal|tapes?|toys?|therap\\p{L}+|addict\\p{L}*|offenders?))', '(?:make|makes|made|making) love', 'fuck(?:s|ed|ing)?'];

const VIOLENCE = [
  'decapitat(?:es?|ed|ing|ion)', 'behead(?:s|ed|ing)?', 'disembowel(?:s|l?ed|l?ing)?', 'eviscerat(?:es?|ed|ing|ion)',
  'dismember(?:s|ed|ing|ment)?', 'mutilat(?:es?|ed|ing|ion)', 'impal(?:es?|ed|ing)', 'entrails', 'intestines', 'viscera',
  'severed (?:heads?|arms?|hands?|legs?|foot|feet|fingers?|limbs?|ears?|tongues?)',
  '(?:slits?|slitting|slashes) (?:his|her|their|the \\p{L}+[’\']s) throats?', 'throats? (?:is |are )?(?:slit|slashed)',
  '(?:blood|brains?|guts|gore) (?:spurts?|sprays?|gushes|splatters?|spatters?|spills?|spurting|spraying|gushing|splattering|erupts?|explodes?)',
  '(?:heads?|skulls?) (?:explodes?(?! with)|bursts?(?! (?:out|through|into|in|up|from|above|past|onto|free|with))|caves? in|splits? open|cracks? open)', 'gouges? out',
];

type Rules = { spoken: [NetworkCheck, RegExp]; shown: [NetworkCheck, RegExp][] };
/** Premium cable and streaming allow graphic content, so there is nothing to look for. */
const RULES: Record<NetworkLevel, Rules | null> = {
  broadcast: {
    spoken: ['broadcastLanguage', words(...STRONGEST, ...STRONG)],
    shown: [['broadcastNudity', words(...NUDITY, ...SEX)], ['broadcastViolence', words(...VIOLENCE)]],
  },
  basicCable: { spoken: ['cableLanguage', words(...STRONGEST)], shown: [['cableNudity', words(...NUDITY)]] },
  premium: null,
};

const QUOTED = /"[^"\n]*"|“[^”\n]*”/gu;
const isTextMessage = (node: PmNode | null) => node?.type.name === 'customElement' && node.attrs.customTypeId === TEXT_MESSAGE_ID;

export function networkFindings(doc: PmNode, level: NetworkLevel): NetworkFinding[] {
  const rules = RULES[level];
  if (!rules) return [];
  const findings: NetworkFinding[] = [];
  let total = 0;
  for (const { type, text, pos } of styleBlocks(doc, false, ['shot'])) {
    const add = (check: NetworkCheck, found: { at: number; word: string }[]) => {
      if (!found.length) return;
      const reference = [...new Set(found.map(({ word }) => word.replace(/\s+/gu, ' ').toLowerCase()))].join(', ');
      findings.push({ check, position: pos + found[0].at, reference, excerpt: excerptFrom(text, found[0].at) });
    };
    const matches = (pattern: RegExp, within = text, from = 0) =>
      [...within.matchAll(pattern)]
        .map((m) => ({ at: m.index + m[1].length, word: m[0].slice(m[1].length) }))
        .filter(({ at }) => !PARTLY.test(within.slice(Math.max(0, at - 6), at)))
        .map(({ at, word }) => ({ at: from + at, word }));

    const [language, strong] = rules.spoken;
    if (type === 'parenthetical') continue;
    const spoken = type === 'dialogue' || type === 'lyrics' || isTextMessage(doc.nodeAt(pos - 1));
    const heard = spoken ? matches(strong) : [...text.matchAll(QUOTED)].flatMap((quote) => matches(strong, quote[0], quote.index));
    total += heard.length;
    add(language, heard);
    if (!spoken) for (const [check, pattern] of rules.shown) add(check, matches(pattern, text.replace(QUOTED, (quote) => ' '.repeat(quote.length))));
  }
  return findings.map((finding) => (finding.check === 'cableLanguage' ? { ...finding, total } : finding));
}

/** The text from a little before the word, when it stands too far in to be seen in a shortened excerpt. */
function excerptFrom(text: string, at: number): string {
  const read = text.replaceAll('\uFFFC', ' ');
  if (at < 120) return read;
  const start = read.indexOf(' ', at - 60);
  return `…${read.slice(start >= 0 && start < at ? start + 1 : at)}`;
}

/** Network standards are for television; a feature has none. */
export const networkLevelApplies = (template: Pick<FormattingTemplate, 'scriptTypeGroup'>) => template.scriptTypeGroup === 'TV';

/** The network part of Script Health's options: none until the writer picks a level, or where the check does not apply. */
export function networkHealthOptions(
  doc: PmNode, template: Pick<FormattingTemplate, 'scriptTypeGroup'>, level = useEditorStore.getState().scriptProfile.networkLevel,
): { networkLevel?: NetworkLevel } {
  return level && networkLevelApplies(template) && scriptIsEnglish(doc) ? { networkLevel: level } : {};
}
