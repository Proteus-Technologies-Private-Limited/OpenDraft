/**
 * Who reads what in a Table Read: the narrator, and a voice per character.
 *
 * A voice the writer picked on the character profile always wins. Everyone
 * else is cast automatically from the voices left over — in the writer's
 * language where there is a choice, matching the gender, age, accent and tone
 * on the profile when the engine says what a voice is, and each character a
 * different voice for as long as there are voices to go round.
 */
import type { CharacterProfile, CharacterVoice, VoiceSlot } from '../../stores/editorStore';
import type { EngineKind, VoiceInfo } from './types';
import type { ReadLine } from './script';
import { profileSound, voiceFit } from './profileVoice';

export interface Casting {
  narrator: string | null;
  bySpeaker: Map<string, string | null>;
  /** What each automatic choice was based on, so the next casting can keep it. */
  automatic: Map<string, AutomaticVoice>;
}

interface AutomaticVoice {
  id: string;
  /** The gender and sound it was chosen for: the character is recast when this changes. */
  castFor: string;
}

/** 'female' / 'male' from whatever the writer typed in the profile's Gender field. */
export function genderOf(text: string | undefined): 'female' | 'male' | undefined {
  const t = (text || '').trim().toLowerCase();
  if (!t) return undefined;
  if (/^(f|female|woman|girl|she|her)\b/.test(t)) return 'female';
  if (/^(m|male|man|boy|he|him)\b/.test(t)) return 'male';
  return undefined;
}

const HE = /\b(he|him|his|himself)\b/gi;
const SHE = /\b(she|her|hers|herself)\b/gi;

/**
 * Gender of each speaking character, read off the action lines that
 * introduce them: "MARCUS WEBB (40s) enters, shaking rain off his umbrella.
 * He spots Sarah…". Counts the pronouns after the character's name in
 * capitals, in the first action line that has it, and only calls it when
 * one side clearly wins. A guess for casting, never shown as fact.
 */
export function inferGenders(lines: ReadLine[], speakers: string[]): Map<string, 'female' | 'male'> {
  const out = new Map<string, 'female' | 'male'>();
  const action = lines.filter((l) => l.kind === 'action');
  for (const name of speakers) {
    if (!name) continue;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}\\b`);
    const intro = action.find((l) => re.test(l.text));
    if (!intro) continue;
    const after = intro.text.slice(intro.text.search(re));
    const he = (after.match(HE) || []).length;
    const she = (after.match(SHE) || []).length;
    if (he > she) out.set(name, 'male');
    else if (she > he) out.set(name, 'female');
  }
  return out;
}

export function slotOf(kind: EngineKind): VoiceSlot {
  return kind === 'ai' ? 'ai' : 'system';
}

/** Primary language subtag, lowercased: 'en-GB' → 'en'. */
function langOf(tag: string): string {
  return (tag || '').toLowerCase().split(/[-_]/)[0];
}

export function castVoices(args: {
  kind: EngineKind;
  voices: VoiceInfo[];
  /** Character keys in the order they first speak. */
  speakers: string[];
  profiles: CharacterProfile[];
  narrator: CharacterVoice;
  /** e.g. navigator.language */
  preferredLang: string;
  /** Genders read off the script (inferGenders); the profile's Gender field wins. */
  inferred?: Map<string, 'female' | 'male'>;
  /** The automatic voices of the last casting, kept where they still suit. */
  previous?: Casting['automatic'];
}): Casting {
  const { kind, voices, speakers, profiles, preferredLang } = args;
  const slot = slotOf(kind);
  const ids = new Set(voices.map((v) => v.id));
  const want = langOf(preferredLang);

  // Voices in the writer's language first; the rest only if there are none.
  // Voices that report no language at all (AI providers) count as a match.
  // Novelty voices and presets are for choosing by hand, never for casting.
  const reading = voices.filter((v) => !v.novelty && !v.preset);
  const candidates = reading.length ? reading : voices;
  const inLang = candidates.filter((v) => !v.lang || langOf(v.lang) === want);
  const pool = inLang.length ? inLang : candidates;

  const narratorChoice = args.narrator[slot];
  const narrator = narratorChoice && ids.has(narratorChoice)
    ? narratorChoice
    : pool[0]?.id ?? null;

  const profileByName = new Map(profiles.map((p) => [p.name.toUpperCase(), p]));
  const bySpeaker = new Map<string, string | null>();
  const used = new Set<string>();
  if (narrator) used.add(narrator);

  // Explicit choices first, so automatic casting steers around them.
  for (const name of speakers) {
    const chosen = profileByName.get(name)?.voice?.[slot];
    if (chosen && ids.has(chosen)) {
      bySpeaker.set(name, chosen);
      used.add(chosen);
    }
  }

  // How many characters each gender has been given so far, so that cast
  // members whose gender nobody knows alternate rather than all landing on
  // whichever voices happen to be listed first.
  const genderCount = { female: 0, male: 0 };
  for (const id of bySpeaker.values()) {
    const g = voices.find((v) => v.id === id)?.gender;
    if (g) genderCount[g]++;
  }

  const automatic: Casting['automatic'] = new Map();
  const give = (name: string, voice: VoiceInfo | undefined, castFor: string) => {
    const id = voice?.id ?? narrator;
    bySpeaker.set(name, id);
    if (id) {
      used.add(id);
      automatic.set(name, { id, castFor });
    }
    if (voice?.gender) genderCount[voice.gender]++;
  };

  const toCast = speakers.filter((name) => !bySpeaker.has(name)).map((name) => {
    const profile = profileByName.get(name);
    const gender = genderOf(profile?.gender) ?? args.inferred?.get(name);
    const sound = profileSound(profile);
    return { name, gender, sound, castFor: JSON.stringify([gender, sound]) };
  });

  // Then whoever had a voice already, so a character added to the script does
  // not move everyone after them on to another voice.
  const spokenFor = new Set(used);
  const waiting = toCast.filter(({ name, castFor }) => {
    const before = args.previous?.get(name);
    const voice = before?.castFor === castFor ? pool.find((v) => v.id === before.id && !spokenFor.has(v.id)) : undefined;
    if (voice) give(name, voice, castFor);
    return !voice;
  });

  const fitsGender = (gender: string | undefined, v: VoiceInfo) => !gender || !v.gender || v.gender === gender;

  // Characters a voice here was made for pick before the rest, or the only
  // Irish voice could go to someone who does not need it. Where no free voice
  // matches the profile, the order of speaking stands.
  const free = pool.filter((v) => !used.has(v.id));
  const suited = new Set(waiting.filter(({ gender, sound }) =>
    free.some((v) => fitsGender(gender, v) && voiceFit(sound, v) > 0)));
  const inOrder = [...waiting.filter((c) => suited.has(c)), ...waiting.filter((c) => !suited.has(c))];

  let cursor = 0;
  for (const { name, gender, sound, castFor } of inOrder) {
    const fits = (v: VoiceInfo) => fitsGender(gender, v);
    const fresh = pool.filter((v) => !used.has(v.id));
    // Out of unused voices: reuse, still respecting gender where known, but
    // never the narrator unless it is the only voice there is.
    const reusable = bestOf(pool.filter((v) => v.id !== narrator && fits(v)), (v) => voiceFit(sound, v));
    const lessUsed: 'female' | 'male' = genderCount.female <= genderCount.male ? 'female' : 'male';
    // With no gender to go by, the less used one settles a tie between voices.
    const unused = gender
      ? bestOf(fresh.filter((v) => v.gender === gender), (v) => voiceFit(sound, v))
      : bestOf(fresh, (v) => voiceFit(sound, v) + (v.gender === lessUsed ? 0.5 : 0));
    const pick =
      unused[0] ??
      bestOf(fresh.filter(fits), (v) => voiceFit(sound, v))[0] ??
      (reusable.length ? reusable[cursor++ % reusable.length] : pool[0]);
    give(name, pick, castFor);
  }

  return { narrator, bySpeaker, automatic };
}

/** The voices that share the highest score, in the order the engine lists them. */
function bestOf(voices: VoiceInfo[], score: (v: VoiceInfo) => number): VoiceInfo[] {
  const scores = voices.map(score);
  const top = Math.max(...scores);
  return voices.filter((_, i) => scores[i] === top);
}

/**
 * The automatic voices that can be saved on the profiles, as [character, voice id].
 * A character with a voice chosen already is left out, even when that voice is
 * missing here: it is kept for the computer that has it. So is a casting left
 * over from another voice source, whose voices are not in `voices`.
 *
 * An AI voice that was itself saved this way is offered again once the writer
 * has moved to another provider: nobody chose it, and it cannot be used there.
 */
export function voicesToKeep(
  casting: Record<string, string | null>, voices: VoiceInfo[], speakers: string[], profiles: CharacterProfile[], slot: VoiceSlot,
): [string, string][] {
  const providerOf = (id: string) => id.split(':')[0];
  return speakers.flatMap((name): [string, string][] => {
    const id = casting[name];
    if (!id || !voices.some((v) => v.id === id)) return [];
    const voice = profiles.find((p) => p.name === name)?.voice;
    const saved = voice?.[slot];
    const outdated = slot === 'ai' && !!saved && saved === voice?.keptAi && providerOf(saved) !== providerOf(id);
    return !saved || outdated ? [[name, id]] : [];
  });
}

/** The profile's voices with the writer's choice for one source set, or cleared for Automatic. */
export function withChosenVoice(voice: CharacterVoice | undefined, slot: VoiceSlot, id: string | undefined): CharacterVoice {
  const next = { ...voice };
  if (id) next[slot] = id;
  else delete next[slot];
  if (slot === 'ai') delete next.keptAi;
  return next;
}

/** The profile's voices with an automatic one saved into them. */
export function withKeptVoice(voice: CharacterVoice | undefined, slot: VoiceSlot, id: string): CharacterVoice {
  return { ...voice, [slot]: id, ...(slot === 'ai' ? { keptAi: id } : {}) };
}
