/**
 * Delivery for Table Read: what a parenthetical such as "(whispering)" or
 * "(angry)" asks of the voice.
 *
 * Voices that take directions in words (Gemini, OpenAI) are given the
 * parenthetical itself. The rest need it as something they understand: a named
 * style (Azure), an audio tag (ElevenLabs v3 and v4), or, for voices that
 * cannot act at all, a change of speed, pitch and loudness.
 *
 * Most parentheticals are not deliveries: "(to John)", "(into phone)",
 * "(seeing the angry crowd)". A clause counts only when it opens with the
 * delivery, so those leave the line as it was. What
 * follows it must carry on from it ("angry at her", "laughing hysterically"):
 * in "(quick beat)", "(bright light)" and "(screaming child offstage)" the
 * word describes something else.
 */

export interface VoiceAdjustment {
  /** Multiplies the read's speed. */
  rate: number;
  /** Multiplies the voice's pitch. */
  pitch: number;
  /** 0–1, for engines that can play a line more quietly. */
  volume: number;
}

export interface Delivery {
  id: string;
  adjust: VoiceAdjustment;
  /** Azure speaking styles that suit it, best first. */
  azureStyles: readonly string[];
  /** ElevenLabs v3/v4 audio tag, without the brackets (https://elevenlabs.io/blog/elevenlabs-audio-tags-list; plain words work too). */
  tag: string;
}

export const NO_ADJUSTMENT: VoiceAdjustment = { rate: 1, pitch: 1, volume: 1 };

interface DeliveryRule extends Delivery {
  /** How the delivery is written, in English, Spanish, French and Portuguese. Matched without accents. */
  words: RegExp;
}

// i18n-ignore-start: words writers type in parentheticals, matched rather than shown.
/** What may follow a delivery and still belong to it: an adverb, or a word that leads on to whom or how. */
const CARRIES_ON = '(?:\\p{L}+(?:ly|mente|ment)|to|at|into|in|with|through|about|over|under|as|but|because|for|by|now|again|still|too|enough|hard|out'
  + '|a|al|con|en|para|por|hacia|como|au|aux|avec|dans|pour|sur|com|em|ao|no|na)';

const rule = (
  id: string, [rate, pitch, volume]: [number, number, number], azureStyles: string[], tag: string, words: string,
): DeliveryRule => ({ id, adjust: { rate, pitch, volume }, azureStyles, tag, words: new RegExp(`^(?:${words})(?:$| ${CARRIES_ON}(?![\\p{L}\\p{N}]))`, 'u') });

const RULES: readonly DeliveryRule[] = [
  rule('whisper', [0.9, 0.95, 0.45], ['whispering'], 'whispers',
    'whisper(?:s|ed|ing)?|sotto(?: voce)?|(?:under|below) (?:his|her|their|my|your) breath'
    + '|susurr(?:a|ando|o)|en voz baja|chuchot(?:e|ant)|a voix basse|em voz baixa|sussurr(?:a|ando)|cochich(?:a|ando)'),
  rule('quiet', [0.93, 0.97, 0.65], ['gentle', 'calm'], 'quietly',
    'quiet(?:ly)?|softly|hushed|(?:soft|low)(?: voice| tone)?|murmur(?:s|ed|ing)?|mumbl(?:es|ed|ing)|mutter(?:s|ed|ing)?|gentl[ey]|tender(?:ly)?'
    + '|to (?:himself|herself|themselves|themself|self|myself)|(?:barely|hardly) audible'
    + '|suave(?:mente)?|murmur(?:a|ando|e|ant)|para si(?: mism[oa]| mesm[oa])?|doucement|pour (?:lui|elle)-meme|baixinho'),
  rule('shout', [1.08, 1.15, 1], ['shouting', 'angry'], 'shouts',
    'shout(?:s|ed|ing)?|yell(?:s|ed|ing)?|scream(?:s|ed|ing)?|holler(?:s|ed|ing)?|bellow(?:s|ed|ing)?|roar(?:s|ed|ing)?'
    + '|calling out|louder|loudly|loud(?: voice)?|at the top of (?:his|her|their) (?:lungs|voice)'
    + '|grit(?:a|ando)|a gritos|cri(?:e|ant)|hurl(?:e|ant)|aos gritos|berrando'),
  rule('angry', [1.07, 0.95, 1], ['angry', 'unfriendly', 'disgruntled'], 'angry',
    'ang(?:er|ry|rily|ered)|furious(?:ly)?|mad|enraged|livid|irate|seething|fuming|snap(?:s|ped|ping)|irritated|annoyed|bitter(?:ly)?'
    + '|enfadad[oa]|enojad[oa]|furios[oa]|en colere|fach[ee]e?|furieu(?:x|se)|zangad[oa]|com raiva|irritad[oa]'),
  rule('cry', [0.87, 1.05, 0.85], ['sad', 'depressed'], 'crying',
    'voice (?:breaking|cracking)|cry(?:ing)?|cries|sob(?:s|bed|bing)|weep(?:s|ing|y)?|tearful(?:ly)?|(?:in|through|near|close to) tears|tearing up|chok(?:ed|ing) up'
    + '|llor(?:a|ando)|entre lagrimas|en pleurs|pleur(?:e|ant)|chor(?:a|ando)|em lagrimas'),
  rule('sad', [0.88, 0.94, 0.85], ['sad', 'depressed'], 'sad',
    'sad(?:ly|dened)?|heartbroken|mournful(?:ly)?|dejected(?:ly)?|depressed|defeated|crestfallen|somber(?:ly)?|sombre(?:ly)?|grieving'
    + '|triste(?:mente|ment)?|con tristeza|com tristeza'),
  rule('laugh', [1.05, 1.08, 1], ['cheerful'], 'laughs',
    'laugh(?:s|ed|ing)?|chuckl(?:es|ed|ing)|giggl(?:es|ed|ing)|cackl(?:es|ed|ing)|r(?:ie|iendo|iant|indo)|en riant'),
  rule('excited', [1.13, 1.12, 1], ['excited', 'cheerful'], 'excited',
    'excited(?:ly)?|thrilled|ecstatic(?:ally)?|enthusiastic(?:ally)?|eager(?:ly)?|elated|emocionad[oa]|entusiasmad[oa]|excite[e]?|animad[oa]'),
  rule('happy', [1.04, 1.07, 1], ['cheerful', 'friendly'], 'happy',
    'happ(?:y|ily)|cheer(?:ful|fully|y|ily)|joy(?:ful|fully|ous|ously)|bright(?:ly)?|delighted|smil(?:e|es|ing)|grin(?:s|ning)|playful(?:ly)?'
    + '|feliz|contento|contenta|alegre(?:mente)?|sonriendo|joyeu(?:x|se)|heureu(?:x|se)|souriant|sorrindo'),
  rule('afraid', [1.1, 1.1, 0.8], ['fearful', 'terrified'], 'nervous',
    'afraid|scared|frightened|terrified|fearful(?:ly)?|nervous(?:ly)?|anxious(?:ly)?|panick(?:ed|ing|y)|trembling|stammer(?:s|ing)|stutter(?:s|ing)'
    + '|asustad[oa]|aterrad[oa]|nervios[oa]|con miedo|effraye[e]?|apeure[e]?|nerveu(?:x|se)|assustad[oa]|nervos[oa]|com medo'),
  rule('sarcastic', [0.93, 0.96, 1], [], 'sarcastic',
    'sarcastic(?:ally)?|sarcasm|dry|dryly|drily|deadpan|wry(?:ly)?|ironic(?:ally)?|mocking(?:ly)?|sardonic(?:ally)?'
    + '|sarcastic[oa]|con sarcasmo|ironic[oa]|sarcastique|ironique|com sarcasmo'),
  rule('calm', [0.93, 0.98, 0.95], ['calm', 'gentle'], 'calm',
    'calm(?:ly|er)?|soothing(?:ly)?|reassuring(?:ly)?|patiently|patient|evenly|even|calmad[oa]|con calma|calmement|calme|calm[oa]|com calma'),
  rule('tired', [0.85, 0.94, 0.85], ['depressed'], 'tired',
    'tired(?:ly)?|exhausted|wear(?:y|ily)|sleep(?:y|ily)|groggy|groggily|drunk(?:enly)?|slurring|weakly|weak|cansad[oa]|fatigue[e]?|epuise[e]?'),
  rule('fast', [1.25, 1.03, 1], [], 'rushed',
    'faster|quicker|quickly|(?:fast|quick)|rapid(?:ly)?|hurried(?:ly)?|rushed|rushing|urgent(?:ly)?|frantic(?:ally)?|breathless(?:ly)?'
    + '|rapido|deprisa|de prisa|vite|rapidement|rapidamente|depressa|urgente'),
  rule('slow', [0.78, 0.98, 1], [], 'slowly',
    'slower|slowly|(?:slow|deliberate|measured)|deliberately|haltingly|hesitant(?:ly)?|hesitating|lento|lentamente|despacio|lentement|devagar'),
];

/** Words that come before a delivery without changing which one it is. */
const LEAD_IN = /^(?:(?:very|so|too|a (?:little|bit|touch)|slightly|almost|nearly|suddenly|now|still|then|and|but|more|even|really|half|increasingly|visibly|clearly|in an?|with an?|with|muy|mas|un poco|casi|de repente|tres|plus|presque|soudain|muito|mais|um pouco|quase)[ -]+)+/u;
// i18n-ignore-end

/** The delivery a parenthetical asks for, or null when it asks for none. */
export function deliveryOf(direction: string | null | undefined): Delivery | null {
  if (!direction) return null;
  const clauses = direction
    .normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .split(/[^\p{L}\p{N}'\s-]+|\s-+\s|\s(?:and|but|then|yet|y|et|e|puis)\s/u);
  for (const clause of clauses) {
    const said = clause.trim().replace(/\s+/g, ' ');
    // As written first: "in tears" and "even" would lose their meaning with the lead-in cut off.
    const hit = RULES.find((r) => r.words.test(said)) ?? RULES.find((r) => r.words.test(said.replace(LEAD_IN, '')));
    if (hit) return hit;
  }
  return null;
}

/** What a voice that cannot act does with the parenthetical instead. */
export function adjustmentFor(direction: string | null | undefined): VoiceAdjustment {
  return deliveryOf(direction)?.adjust ?? NO_ADJUSTMENT;
}
