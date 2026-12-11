/**
 * The Bechdel test, for Tools → Analytics → Reports: does the script have two
 * named women who talk to each other about something other than a man?
 *
 * Who is a woman comes from the gender written in each character's profile.
 * A conversation is a run of speeches in one scene spoken only by women, at
 * least two of them; it is about a man when a line names a male character or
 * uses one of the words listed for men. Both word lists are read in English
 * and in the app's language, so a profile written in either counts.
 */
import type { JSONContent } from '@tiptap/react';
import type { ReportTable } from '../plugins/registry';
import { characterMatcher, collectReportScenes, type ReportInput } from './scriptReports';
import { characterKey, jsonBlockText } from './nodeText';
import { t } from '../i18n';

export interface BechdelScene {
  number: string;
  heading: string;
  /** The women who speak in a conversation here, in order of first line. */
  women: string[];
  /** Conversations between two or more women in the scene. */
  conversations: number;
  /** A line of the first conversation that is not about a man, or empty. */
  passingLine: string;
}

export interface BechdelResult {
  /** Women with a profile who have at least one line. */
  women: string[];
  scenes: BechdelScene[];
}

type WordList = 'messages:reports.bechdel.femaleWords' | 'messages:reports.bechdel.maleWords' | 'messages:reports.bechdel.manWords';

const words = (key: WordList): string[] => [t(key, { lng: 'en' }), t(key)]
  .flatMap((list) => list.split(/[,،、]/))
  .map((w) => w.trim().normalize('NFC').toLocaleLowerCase())
  .filter(Boolean);

/** Words as the lists hold them: composed (NFC), lower case, with their combining marks (Indic vowel signs among them). */
const tokens = (text: string) => text.normalize('NFC').toLocaleLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

function genderOf(gender: string, female: Set<string>, male: Set<string>): 'female' | 'male' | '' {
  const found = tokens(gender);
  if (found.some((w) => female.has(w))) return 'female';
  if (found.some((w) => male.has(w))) return 'male';
  return '';
}

interface Speech { speaker: string; text: string }

/** Speeches in the scene in order; anything but a cue, parenthetical or dialogue ends one. */
function speechesIn(nodes: JSONContent[]): Speech[] {
  const out: Speech[] = [];
  let speaker = '';
  const visit = (node: JSONContent) => {
    const type = node.type || '';
    if (type === 'dualDialogue' || type === 'dualDialogueColumn') {
      for (const child of node.content ?? []) visit(child);
    } else if (type === 'character') {
      speaker = characterKey(jsonBlockText(node));
    } else if (type === 'dialogue' && speaker) {
      out.push({ speaker, text: jsonBlockText(node) });
    } else if (type !== 'parenthetical') {
      speaker = '';
    }
  };
  nodes.forEach(visit);
  return out;
}

export function bechdelTest(input: ReportInput): BechdelResult {
  const female = new Set(words('messages:reports.bechdel.femaleWords'));
  const male = new Set(words('messages:reports.bechdel.maleWords'));
  const aboutWords = new Set(words('messages:reports.bechdel.manWords'));
  const women = new Set<string>();
  const menNamed: Array<(text: string) => boolean> = [];
  for (const p of input.characterProfiles) {
    const name = characterKey(p.name);
    if (!name) continue;
    const g = genderOf(p.gender ?? '', female, male);
    if (g === 'female') women.add(name);
    else if (g === 'male') menNamed.push(characterMatcher(name));
  }
  const aboutAMan = (text: string) => tokens(text).some((w) => aboutWords.has(w)) || menNamed.some((named) => named(text));

  const doc = input.doc.content ?? [];
  const reportScenes = collectReportScenes(input.doc, input.timing);
  const scenes: BechdelScene[] = [];
  const spoke = new Set<string>();
  reportScenes.forEach((scene, i) => {
    const end = reportScenes[i + 1]?.nodeIndex ?? doc.length;
    const runs: Speech[][] = [];
    let run: Speech[] = [];
    for (const speech of speechesIn(doc.slice(scene.nodeIndex + 1, end))) {
      spoke.add(speech.speaker);
      if (women.has(speech.speaker)) {
        run.push(speech);
      } else {
        runs.push(run);
        run = [];
      }
    }
    runs.push(run);
    const conversations = runs.filter((r) => new Set(r.map((s) => s.speaker)).size >= 2);
    if (!conversations.length) return;
    const there: string[] = [];
    for (const s of conversations.flat()) if (!there.includes(s.speaker)) there.push(s.speaker);
    const passing = conversations.find((r) => !r.some((s) => aboutAMan(s.text)));
    scenes.push({
      number: scene.number,
      heading: scene.heading,
      women: there,
      conversations: conversations.length,
      passingLine: passing ? passing[0].text : '',
    });
  });
  return { women: [...women].filter((w) => spoke.has(w)), scenes };
}

export function bechdelReport(input: ReportInput): ReportTable {
  const { women, scenes } = bechdelTest(input);
  const passes = scenes.filter((s) => s.passingLine).length;
  const summary = women.length < 2
    ? t('messages:reports.bechdel.fewWomen')
    : !scenes.length
      ? t('messages:reports.bechdel.noConversation')
      : passes
        ? t('messages:reports.bechdel.passes', { scenes: passes })
        : t('messages:reports.bechdel.onlyMen');
  return {
    title: t('messages:reports.bechdel.label'),
    summary,
    columns: [
      t('messages:reports.scenes.columns.scene'), t('messages:reports.scenes.columns.heading'), t('messages:reports.bechdel.columns.women'),
      t('messages:reports.bechdel.columns.conversations'), t('messages:reports.bechdel.columns.passes'), t('messages:reports.bechdel.columns.line'),
    ],
    rows: scenes.map((s) => [
      s.number, s.heading, s.women.join(', '), s.conversations,
      s.passingLine ? t('common:yes') : t('common:no'), s.passingLine,
    ]),
    repeatColumns: 2,
  };
}
