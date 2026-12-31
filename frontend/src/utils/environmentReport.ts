/**
 * Environmental Impact, for Tools → Analytics → Reports: the scenes likely to
 * weigh most on the environment when they are shot, in page order, why, and a
 * way to write each one lighter. What to look for follows Ecoprod's
 * sustainability guide for screenwriters (2026): travel, night shoots, rain
 * and snow, fire, crowds and places used only once.
 *
 * It is built the way Costly Scenes is, from the headings, the breakdown tags
 * and what the description has that is not tagged yet. It points to scenes to
 * talk about; it does not measure a footprint.
 */
import type { Node as PMNode } from '@tiptap/pm/model';
import type { ReportTable } from '../plugins/registry';
import { placeOf, scenesWithReasons, untaggedCosts, type UntaggedItem } from './costlyScenesReport';
import { cueName, formatEighths, type ReportInput, type ReportPart, type ReportTemplate } from './scriptReports';
import { DESCRIPTION, speakerNames, type TagSuggestion } from './tagSuggestions';
import { t } from '../i18n';

const KINDS = ['travel', 'nightExteriors', 'weather', 'fire', 'crowds', 'oneOffLocations'] as const;
type Kind = (typeof KINDS)[number];

/** Aircraft and boats: what a unit has to hire, fuel and follow. */
const CRAFT = /\b(?:helicopters?|choppers?|(?:private |fighter )?jets?(?! ski)|(?:sea|air|aero)?planes?|aircraft|hot[- ]air balloons?|yachts?|(?:speed|sail|motor|house)?boats?|ships?|ferry|ferries|submarines?)\b/i;
/** Places that are hard to bring a unit to, or easily harmed by one. */
const REMOTE = /\b(?:mountains?|mountainside|mountaintop|summit|cliffs?|islands?|glacier|desert|jungle|rain ?forest|ocean|sea|swamp|canyon|volcano|tundra|arctic|antarctica|wilderness)\b/i;
/** What makes a name with one of those words an ordinary address: OCEAN AVENUE, BOAT HOUSE. */
const ADDRESS = /\b(?:avenue|ave|street|st|road|rd|drive|boulevard|blvd|lane|house|shop|store|yard|terminal|club|hotel|motel|inn|bar|restaurant|diner|cafe|café|school|hospital)\b/i;
/** A road that runs through such a place, and a room of a boat: DESERT ROAD, SHIP'S BAR. */
const NOT_ADDRESS = /\b(?:(?:mountain|cliff|island|desert|jungle|rain ?forest|swamp|tundra|arctic|wilderness) (?:road|rd)|(?:yacht|boat|ship|ferry|plane|jet|submarine)['’]s \w+)\b/gi;

/** Whether one part of a heading names something `words` looks for: ISLAND in "ISLAND - BEACH HOUSE". */
const namesPlace = (location: string, words: RegExp) => location.split(/\s*[–—,]+\s*|\s+[-/]+\s*|\s*[-/]+\s+/)
  .some((part) => words.test(part) && !ADDRESS.test(part.replace(NOT_ADDRESS, '')));

const any = (...words: string[]) => `(?:${words.join('|')})`;
/** "Fire" before one of these is a thing or a job, not a blaze. */
const FIRE_THINGS = `fires?(?:-|\\s+${any('alarms?', 'ants?', 'axes?', 'bells?', 'blankets?', 'brigades?', 'buckets?', 'captains?', 'chiefs?', 'codes?', 'crews?', 'curtains?',
  'departments?', 'doors?', 'drills?', 'engines?', 'escapes?', 'exits?', 'extinguishers?', 'fighters?', 'hazards?', 'hoses?', 'hydrants?', 'houses?', 'inspectors?',
  'irons?', 'lanes?', 'marshals?', 'pits?', 'poles?', 'pokers?', 'safety', 'sales?', 'stairs?', 'stations?', 'trucks?', 'wardens?')}\\b)`;
/** Shooting: "machine gun fire". */
const GUNS = any('gun', 'guns', 'rifle', 'pistol', 'cannon', 'artillery', 'mortar', 'sniper', 'enemy', 'covering', 'suppressing', 'return', 'friendly', 'hostile');
/** What a fire can be called without it being anything else. */
const FIRE_LOOKS = any('small', 'big', 'huge', 'little', 'large', 'low', 'roaring', 'raging', 'crackling', 'blazing', 'dying', 'log', 'wood', 'coal', 'electrical', 'kitchen', 'forest',
  'brush', 'trash', 'barrel', 'oil', 'grease', 'warm', 'fierce', 'massive', 'enormous', 'burning', 'distant', 'growing', 'spreading', 'smoldering', 'smouldering', 'glowing', 'cooking',
  'house', 'car', 'building', 'barn', 'cabin', 'engine');
/** What only a fire does: "Fire engulfs the barn." */
const FIRE_ACTS = any('engulf', 'spread', 'burn', 'rage', 'roar', 'crackle', 'lick', 'consume', 'sweep', 'climb', 'erupt', 'blaze', 'leap', 'glow', 'flicker', 'race', 'rise',
  'devour', 'swallow', 'dance', 'surround', 'billow', 'destroy', 'gut', 'light');
const FEELINGS = any('laughter', 'applause', 'cheers', 'tears', 'anger', 'rage', 'joy', 'fury', 'excitement', 'giggles', 'song', 'colou?r', 'light', 'energy',
  'activity', 'notifications', 'questions', 'noise');
/** Big things that are blown up on purpose. A photo or a balloon is not one. */
const TARGETS = any('cars?', 'trucks?', 'vans?', 'bus', 'buses', 'trains?', 'planes?', 'helicopters?', 'boats?', 'ships?', 'tanks?', 'bridges?', 'buildings?', 'houses?', 'warehouses?',
  'barns?', 'depots?', 'factory', 'station', 'dams?', 'towers?', 'walls?', 'gates?', 'doors?', 'safe', 'vault', 'bunkers?', 'base', 'lab', 'laboratory');
/** People who burst out or lose their temper; characters with lines are known by name. */
const PERSON = /\b(?:I|he|she|they|we|you|who|dad|daddy|mom|mum|mother|father|brother|sister|wife|husband|boss|coach|man|men|woman|women|boy|girl|kid|guy|crowd|audience|fans|team)$/i;
const ADVERB = /\s+(?:\w+ly|then|just|almost)$/i;

interface WordRule {
  kind: 'weather' | 'fire';
  name: string;
  pattern: RegExp;
  /** What must not stand just before the match. */
  notAfter?: RegExp;
  /** Whether a person doing it means something else: "Marcus explodes." */
  notPeople?: boolean;
}

/**
 * Weather and fire in an English description, each under the name it is listed
 * by. The words before a match are checked apart from the pattern: older
 * Safari cannot read a lookbehind.
 */
const WORDS: readonly WordRule[] = [
  { kind: 'weather', name: 'Rain', pattern: /\b(?:rain(?:s|ing|storms?|fall)?|downpours?|drizzl(?:e|es|ing)|thunderstorms?)\b(?!-|\s+(?:check|coats?|boots?|jackets?|gear|gutters?|forests?|barrels?|of|bullets|blows|punches|kisses)\b)/giu,
    notAfter: /\b(?:tears|bullets|arrows|debris|blows|punches|sparks|embers|ash|glass|shells|bombs|missiles|rocks|petals|confetti|money)\s+$/i },
  { kind: 'weather', name: 'Snow', pattern: /\b(?:snow(?:s|ing|falls?|storms?|flakes?|drifts?)?|blizzards?|sleet)\b(?!-(?:capped|white)|\s+(?:globes?|cones?|white|leopards?|tires?|boots?)\b)/giu },
  { kind: 'fire', name: 'Explosion', pattern: new RegExp(`\\b(?:explosions?(?!\\s+of\\s+${FEELINGS}\\b)|detonat(?:es|ed|ion)|fireballs?)\\b`, 'giu') },
  {
    kind: 'fire', name: 'Explosion', notPeople: true,
    pattern: new RegExp(`\\bexplod(?:es?|ed|ing)\\b(?!\\s+(?:through|past|at|towards?|out of|onto|(?:in|with)\\s+${FEELINGS}\\b`
      + `|into(?!\\s+(?:a\\s+)?(?:\\w+\\s+)?(?:flames?|fire|fireball|ball|pieces|fragments|shards|splinters|dust|smithereens)\\b))\\b)`, 'giu'),
  },
  { kind: 'fire', name: 'Explosion', notPeople: true, pattern: /\b(?:blows|blew|blowing) up(?=\s*(?:[.,;:!?…–—-]|$)|\s+(?:and|as|behind|before|in (?:a|flames))\b)/giu },
  { kind: 'fire', name: 'Explosion', pattern: new RegExp(`\\b(?:blows?|blew|blowing) up\\s+(?:(?:a|an|the|his|her|their|another|that|this)\\s+)?(?:\\w+\\s+)?${TARGETS}\\b`, 'giu') },
  { kind: 'fire', name: 'Fire', pattern: /\b(?:on fire|(?:catch|catches|caught|catching) fire|sets? fire to|inferno|bonfires?|campfires?|wildfires?)\b/giu },
  { kind: 'fire', name: 'Fire', pattern: new RegExp(`\\b(?:burning ${TARGETS}|${TARGETS} (?:is|are) burning)\\b`, 'giu') },
  { kind: 'fire', name: 'Fire', pattern: /\bflames\b(?!\s+of\s+(?:the\s+)?(?:candles?|passion)\b)/giu, notAfter: /\b(?:candle|candles|candle['’]s|candles['’]|stove|burner|gas|lighter|match|old)\s+$/i },
  { kind: 'fire', name: 'Fire', pattern: /\bablaze\b/giu, notAfter: /\beyes\s+$/i },
  { kind: 'fire', name: 'Fire', pattern: /\bburn(?:s|ed|ing)? down\b/giu, notAfter: /\b(?:candles?|cigarettes?|cigar|match)\s+$/i },
  // The fire itself, by what stands before it, what it does, or a sentence that opens with it.
  {
    kind: 'fire', name: 'Fire',
    pattern: new RegExp(`\\b(?:(?:a|an|the|another|this|that|two|three|several)\\s+(?:(?:${FIRE_LOOKS}|open)\\s+)*|(?:by|around|beside|near)\\s+(?:his|her|their)\\s+|${FIRE_LOOKS}\\s+`
      + `|(?:wall|ball|ring|sea|curtain|column|river|sheet|tongues?|pillar|jets?|streams?)\\s+of\\s+)(?!${FIRE_THINGS})fires?\\b(?!\\s+in\\s+(?:his|her|their|my|your)\\s+(?:eyes?|belly|heart|soul|voice)\\b)`, 'giu'),
  },
  { kind: 'fire', name: 'Fire', pattern: new RegExp(`\\bfires?\\s+(?:\\w+ly\\s+)?${FIRE_ACTS}(?:s|es|d|ed|ing(?=\\s*[.,]|\\s+(?:in|on|across|through|up|along|behind|around|everywhere)\\b))?\\b`, 'giu'), notAfter: new RegExp(`\\b(?:${GUNS}|to|men|soldiers|they|we)\\s+$`, 'i') },
  { kind: 'fire', name: 'Fire', pattern: /\bfires?(?=\s*[,.]|\s+(?:everywhere|all around|and smoke)\b)/giu, notAfter: /[^.!?…\s]["”’)]*\s*$/ },
];
/** The tag categories an effect can be filed under, and the words that say which kind a tag is; its name is about nothing else, so "Fire" alone will do. */
const EFFECT_CATEGORIES = new Set(['special-effects', 'mechanical-fx', 'vfx', 'stunts']);
const WEATHER_TAG = /\b(?:rain\w*|downpour|drizzle|thunderstorm|storm|snow\w*|blizzard|sleet|hail(?:storm)?)\b(?!\s+of\b)/i;
const FIRE_TAG = /\b(?:fires?|fireballs?|flames?|burn(?:s|ing)?|ablaze|bonfires?|campfires?|inferno|explo\w+|detonat\w+|blast|blows? up|pyro\w*)\b/i;
const NOT_FIRE_TAG = new RegExp(`\\b(?:${FIRE_THINGS}|${GUNS}\\s+fire\\b)`, 'gi');

function impactKind({ categoryId, name, text = '' }: { categoryId: string; name: string; text?: string }): Kind | undefined {
  const words = `${name} ${text}`;
  if (categoryId === 'extras') return 'crowds';
  if (categoryId === 'vehicles') return CRAFT.test(words) ? 'travel' : undefined;
  if (!EFFECT_CATEGORIES.has(categoryId)) return undefined;
  if (FIRE_TAG.test(words.replace(NOT_FIRE_TAG, ' '))) return 'fire';
  return WEATHER_TAG.test(words) ? 'weather' : undefined;
}

/**
 * What the description has that weighs on the environment and is not tagged.
 * Crowds, aircraft and boats are the ones Suggested Tags finds. Weather and
 * fire are looked for here too, because "Rain hammers the roof" is not a thing
 * to tag but still has to be made. `suggestions` holds the turned-down ones
 * as well, so what the writer turned down stays out.
 */
export function untaggedImpact(doc: PMNode, suggestions: readonly TagSuggestion[], dismissed: readonly string[], english: boolean): UntaggedItem[] {
  const isDismissed = (s: TagSuggestion) => dismissed.includes(s.key);
  const items = untaggedCosts(doc, suggestions.filter((s) => !isDismissed(s) && (s.categoryId === 'extras' || s.categoryId === 'vehicles' || s.tagId)));
  if (!english) return items;
  const turnedDown = suggestions.filter(isDismissed).flatMap((s) => s.mentions);
  const names = speakerNames(doc);
  doc.descendants((node, pos, parent) => {
    if (!node.isTextblock) return true;
    if (!DESCRIPTION.has(node.type.name) || (node.type.name === 'avPara' && parent?.attrs.side === 'audio')) return false;
    // One character for each position, so a match can be found in the document again.
    const text = node.textBetween(0, node.content.size, '', ' ');
    for (const { name, pattern, notAfter, notPeople } of WORDS) {
      for (const match of text.matchAll(pattern)) {
        const from = pos + 1 + match.index;
        const to = from + match[0].length;
        // A tagged word is the writer's to name; the tag speaks for it.
        const tagged = doc.type.schema.marks.productionTag && doc.rangeHasMark(from, to, doc.type.schema.marks.productionTag);
        // Rain can be a person, and a person can explode.
        const isPerson = (word: string) => /^\p{Lu}/u.test(word) && names.has(cueName(word));
        const before = text.slice(0, match.index);
        const subject = before.trimEnd().replace(ADVERB, '');
        if (isPerson(match[0]) || notAfter?.test(before)
          || (notPeople && (PERSON.test(subject) || isPerson(/[\p{L}\p{M}'’-]+$/u.exec(subject)?.[0] ?? '')))) continue;
        if (tagged || turnedDown.some((m) => m.from < to && m.to > from)) continue;
        items.push({ categoryId: 'special-effects', name, nodeIndex: doc.resolve(from).index(0) });
      }
    }
    return false;
  });
  return items;
}

function scenesWithImpact(input: ReportInput) {
  return scenesWithReasons<Kind>(input, impactKind).map(({ scene, reasons }) => {
    const place = placeOf(scene);
    const location = scene.location || scene.heading;
    const outside = /EXT/.test(scene.prefix);
    // "MONTAGE - HELICOPTERS" is no place to go to.
    if (place && /INT|EXT/.test(scene.prefix) && (namesPlace(location, CRAFT) || (outside && namesPlace(location, REMOTE)))) {
      reasons.set('travel', [...new Set([place, ...(reasons.get('travel') ?? [])])]);
    }
    // "Rain*" adds nothing beside a tag called "Rain machine".
    for (const [kind, names] of reasons) {
      const tagged = names.filter((name) => !name.endsWith('*')).map((name) => name.toLowerCase());
      reasons.set(kind, names.filter((name) => !name.endsWith('*') || !tagged.some((other) => other.includes(name.slice(0, -1).toLowerCase()))));
    }
    return { scene, reasons };
  });
}

const kindLabel = (kind: Kind) => (kind === 'travel' || kind === 'weather' || kind === 'fire'
  ? t(`messages:reports.environment.kinds.${kind}`) : t(`messages:reports.costlyScenes.kinds.${kind}`));

/** The formats that are filmed. A play, a radio script or a novel has no shoot to make lighter. */
export const isFilmed = (template: ReportTemplate) => !['Stage', 'Audio', 'Prose', 'Comics'].includes(template.scriptTypeGroup ?? '');

/** The kinds some scene has. */
export function environmentParts(input: ReportInput): ReportPart[] {
  const scenes = scenesWithImpact(input);
  return KINDS.filter((kind) => scenes.some(({ reasons }) => reasons.has(kind))).map((id) => ({ id, label: kindLabel(id) }));
}

export function environmentReport(input: ReportInput): ReportTable {
  const all = scenesWithImpact(input);
  const one = KINDS.find((kind) => kind === input.part);
  const listed = all.filter(({ reasons }) => (one ? reasons.has(one) : reasons.size > 0));
  const { pages } = input;
  const columns = [
    ...(pages ? [t('messages:reports.schedule.columns.pages')] : []),
    t('messages:reports.scenes.columns.scene'), t('messages:reports.scenes.columns.heading'), t('messages:reports.scenes.columns.length'),
    t('messages:reports.costlyScenes.reasons'), t('messages:reports.environment.lighter'),
  ];
  return {
    title: [t('messages:reports.environment.label'), one && kindLabel(one)].filter(Boolean).join(' · '),
    summary: [
      t('messages:reports.costlyScenes.summary', {
        costly: listed.length, scenes: all.length, length: formatEighths(listed.reduce((n, { scene }) => n + scene.eighths, 0)),
      }),
      ...(one ? [] : KINDS.flatMap((kind) => {
        const n = listed.filter(({ reasons }) => reasons.has(kind)).length;
        return n ? [`${kindLabel(kind)}: ${n}`] : [];
      })),
    ].join(' · '),
    columns,
    // A row for each reason, so what to do about it stands beside it.
    rows: listed.flatMap(({ scene, reasons }) => KINDS.filter((kind) => (one ? kind === one : reasons.has(kind))).map((kind) => [
      ...(pages ? [pages[scene.nodeIndex] ?? ''] : []),
      scene.number, scene.heading, formatEighths(scene.eighths),
      `${kindLabel(kind)} (${reasons.get(kind)!.join(', ')})`, t(`messages:reports.environment.ideas.${kind}`),
    ])),
    columnShares: [...(pages ? [6] : []), 6, 28, 7, 24, 35],
    notes: [
      t('messages:reports.environment.about'),
      ...(listed.some(({ reasons }) => [...reasons.values()].flat().some((name) => name.endsWith('*'))) ? [t('messages:reports.environment.untagged')] : []),
    ],
  };
}
