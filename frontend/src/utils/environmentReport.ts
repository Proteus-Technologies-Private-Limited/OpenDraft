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

/** Weather and fire in an English description, each under the name it is listed by. */
const WORDS: ReadonlyArray<{ kind: 'weather' | 'fire'; name: string; pattern: RegExp }> = [
  { kind: 'weather', name: 'Rain', pattern: /\b(?:rain(?:s|ing|storms?|fall)?|downpours?|drizzl(?:e|es|ing)|thunderstorms?)\b(?!-|\s+(?:check|coats?|boots?|jackets?|gear|gutters?|forests?|barrels?|of|bullets|blows|punches|kisses)\b)/giu },
  { kind: 'weather', name: 'Snow', pattern: /\b(?:snow(?:s|ing|falls?|storms?|flakes?|drifts?)?|blizzards?|sleet)\b(?!-(?:capped|white)|\s+(?:globes?|cones?|white|leopards?|tires?|boots?)\b)/giu },
  { kind: 'fire', name: 'Explosion', pattern: /\b(?:explosions?|explod(?:es?|ed|ing)(?!\s+(?:in|into|with)\s+(?:laughter|applause|cheers|tears|anger|rage|joy|fury)\b)|detonat(?:es|ed|ion)|blows up(?!\s+(?:a|an|the|another)\s+(?:\w+\s+)?balloons?)|fireballs?)\b/giu },
  {
    kind: 'fire', name: 'Fire',
    pattern: /\b(?:on fire|(?:catch|catches|caught|catching) fire|sets? fire to|flames|ablaze|inferno|bonfires?|campfires?|wildfires?|burn(?:s|ed|ing)? down|(?:a|the|their|roaring|raging|crackling) fire(?!-|\s+(?:alarms?|brigade|chief|crews?|department|doors?|drill|engines?|escapes?|exits?|extinguishers?|fighters?|hoses?|hydrants?|house|marshal|pit|stations?|trucks?|in (?:his|her|their) (?:eyes?|belly|heart))\b))\b/giu,
  },
];
/** The tag categories an effect can be filed under, and the words that say which kind a tag is; its name is about nothing else, so "Fire" alone will do. */
const EFFECT_CATEGORIES = new Set(['special-effects', 'mechanical-fx', 'vfx', 'stunts']);
const WEATHER_TAG = /\b(?:rain\w*|downpour|drizzle|thunderstorm|storm|snow\w*|blizzard|sleet|hail)\b/i;
const FIRE_TAG = /\b(?:fires?|fireballs?|flames?|burn(?:s|ing)?|ablaze|bonfires?|campfires?|inferno|explo\w+|detonat\w+|blast|blows? up|pyro\w*)\b/i;

function impactKind({ categoryId, name, text = '' }: { categoryId: string; name: string; text?: string }): Kind | undefined {
  const words = `${name} ${text}`;
  if (categoryId === 'extras') return 'crowds';
  if (categoryId === 'vehicles') return CRAFT.test(words) ? 'travel' : undefined;
  if (!EFFECT_CATEGORIES.has(categoryId)) return undefined;
  if (FIRE_TAG.test(words)) return 'fire';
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
    for (const { name, pattern } of WORDS) {
      for (const match of text.matchAll(pattern)) {
        const from = pos + 1 + match.index;
        const to = from + match[0].length;
        // A tagged word is the writer's to name; the tag speaks for it.
        const tagged = doc.type.schema.marks.productionTag && doc.rangeHasMark(from, to, doc.type.schema.marks.productionTag);
        // Rain and Blaze can be people.
        const person = /^\p{Lu}/u.test(match[0]) && names.has(cueName(match[0]));
        if (tagged || person || turnedDown.some((m) => m.from < to && m.to > from)) continue;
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
    if (place && /INT|EXT/.test(scene.prefix) && !ADDRESS.test(location) && (CRAFT.test(location) || (outside && REMOTE.test(location)))) {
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
