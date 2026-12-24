/**
 * File → Export → Audio Description Script (.ttml).
 *
 * A first draft of the script an audio describer records: what is seen,
 * placed in the gaps between the lines of dialogue so it never talks over
 * them. Each run of scene headings and action between two speeches becomes
 * one description, timed on the runtime estimate (utils/scriptTiming) like
 * the subtitle export, so its times are to be synced to the cut.
 *
 * Saved as a W3C DAPT document (Dubbing and Audio description Profiles of
 * TTML2), the TTML2 profile that audio description tools read: a
 * pre-recording script whose events represent non-text visual content.
 *
 * A description that takes longer to say than its gap is kept whole and
 * marked in the file, so the describer can shorten it; nothing is cut.
 * Radio plays, podcasts and AV scripts get no audio description: an audio
 * script has nothing to see, and an AV script's video column already says it.
 */
import type { JSONContent } from '@tiptap/react';
import { t } from '../i18n';
import { extractAvBodies } from './avDocument';
import { jsonBlockText } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { scriptLanguage } from './pdfDocumentInfo';
import { elementTimeline, type TimingOptions } from './scriptTiming';

export interface DescriptionCue {
  start: number;
  end: number;
  text: string;
  /** Seconds the description takes to say at the describer's pace. */
  spokenSeconds: number;
}

/** A describer's usual pace, about 160 words a minute. */
export const DESCRIPTION_WORDS_PER_MINUTE = 160;

const SPEECH = new Set(['character', 'parenthetical', 'dialogue', 'lyrics', 'dualDialogue']);
/** What a describer says nothing about: edits, act breaks and the title page. */
const UNSEEN = new Set(['transition', 'newAct', 'endOfAct', 'titlePage', 'section', 'castList', 'showEpisode']);

export const DAPT_PROFILE = 'http://www.w3.org/ns/ttml/profile/dapt1.0/content';

/** Short words a heading keeps in lower case unless they start a part: "Top of the Stairs". */
const SMALL_WORDS = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);

/**
 * "INT. JOE'S DINER - NIGHT" read as a describer would say it: "Joe's Diner.
 * Night." Every word keeps a capital, since a heading is mostly names.
 */
export function describeHeading(heading: string): string {
  const place = heading
    .replace(/^\s*(?:INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?)\s+/i, '')
    .replace(/\s*#.*#\s*$/, '')
    .trim();
  const titleCase = (part: string) => part.toLowerCase().split(/\s+/)
    .map((word, i) => (i > 0 && SMALL_WORDS.has(word) ? word : word.replace(/\p{L}/u, (c) => c.toUpperCase())))
    .join(' ');
  return place
    .split(/\s+[-–—]+\s+/)
    .map((part) => titleCase(part.trim()))
    .filter(Boolean)
    .map((part) => (/[.!?]$/.test(part) ? part : `${part}.`))
    .join(' ');
}

/** An edit typed as action or a shot ("CUT TO:", "FADE OUT.", "SMASH CUT TO BLACK."): nothing a viewer sees to describe. */
export function isTransitionText(text: string): boolean {
  return /^(?:FADE (?:IN|OUT|TO BLACK|TO WHITE)|(?:[A-Z]+ )*CUT(?: TO(?: BLACK)?)?|DISSOLVE(?: TO)?|WIPE(?: TO)?|IRIS (?:IN|OUT)|BACK TO(?: SCENE)?|INTERCUT(?: WITH)?|END (?:FLASHBACK|MONTAGE|OF [A-Z ]+)|THE END)[:.]?$/.test(text.trim());
}

export function wordsIn(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** Each run of what is seen between two speeches, as one description over the gap it leaves. */
export function audioDescriptionCues(doc: JSONContent, opts?: TimingOptions): DescriptionCue[] {
  const content = doc.content ?? [];
  const cues: DescriptionCue[] = [];
  let open: DescriptionCue | null = null;
  for (const timing of elementTimeline(doc, opts)) {
    const node = content[timing.index];
    const type = node.type ?? '';
    if (SPEECH.has(type)) { open = null; continue; }
    if (UNSEEN.has(type) || isNonPrintingType(type)) continue;
    const raw = jsonBlockText(node).replace(/\s+/g, ' ').trim();
    const text = type === 'sceneHeading' ? describeHeading(raw) : raw;
    if (!text || isTransitionText(raw)) continue;
    if (!open) {
      open = { start: timing.startSeconds, end: timing.startSeconds, text: '', spokenSeconds: 0 };
      cues.push(open);
    }
    open.end = timing.startSeconds + timing.seconds;
    open.text = open.text ? `${open.text} ${text}` : text;
    open.spokenSeconds = (wordsIn(open.text) / DESCRIPTION_WORDS_PER_MINUTE) * 60;
  }
  return cues;
}

/** True when a description takes longer to say than its gap. */
export const overruns = (cue: DescriptionCue) => cue.spokenSeconds > cue.end - cue.start + 1e-9;

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const seconds = (s: number) => `${(Math.round(Math.max(0, s) * 1000) / 1000).toFixed(3)}s`;

/** The descriptions as a DAPT (TTML2) audio description script. */
export function formatAudioDescription(cues: DescriptionCue[], opts: { title: string; language?: string }): string {
  // BCP 47 "undetermined" when the script's language is not clear.
  const lang = opts.language || 'und';
  const events = cues.map((cue, i) => {
    const note = overruns(cue)
      ? `\n      <ttm:desc daptm:descType="x-overrun">${escapeXml(t('messages:export.audioDescriptionOverrun', {
        needed: (Math.round(cue.spokenSeconds * 10) / 10).toString(),
        gap: (Math.round((cue.end - cue.start) * 10) / 10).toString(),
      }))}</ttm:desc>`
      : '';
    return `    <div xml:id="ad${i + 1}" begin="${seconds(cue.start)}" end="${seconds(cue.end)}" daptm:represents="visual.nonText">${note}
      <p>${escapeXml(cue.text)}</p>
    </div>`;
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<tt xmlns="http://www.w3.org/ns/ttml"',
    '    xmlns:ttp="http://www.w3.org/ns/ttml#parameter"',
    '    xmlns:ttm="http://www.w3.org/ns/ttml#metadata"',
    '    xmlns:daptm="http://www.w3.org/ns/ttml/profile/dapt#metadata"',
    `    ttp:contentProfiles="${DAPT_PROFILE}"`,
    `    xml:lang="${escapeXml(lang)}"`,
    '    daptm:langSrc=""',
    '    daptm:scriptRepresents="visual.nonText"',
    '    daptm:scriptType="preRecording">',
    '  <head>',
    '    <metadata>',
    `      <ttm:title>${escapeXml(opts.title)}</ttm:title>`,
    '    </metadata>',
    '  </head>',
    '  <body>',
    ...events,
    '  </body>',
    '</tt>',
    '',
  ].join('\n');
}

/** Saves the script, and says how many descriptions need shortening to fit. */
export async function downloadAudioDescription(doc: JSONContent, title: string, options: { audioOnly?: boolean } = {}): Promise<number> {
  if (options.audioOnly) throw new Error(t('messages:export.audioDescriptionAudio'));
  if (extractAvBodies(doc).length > 0) throw new Error(t('messages:export.audioDescriptionAv'));
  const cues = audioDescriptionCues(doc);
  if (!cues.length) throw new Error(t('messages:export.audioDescriptionEmpty'));
  const language = scriptLanguage((doc.content ?? []).map((n) => jsonBlockText(n)).join('\n')) ?? undefined;
  const { sanitizeExportFilename } = await import('./exportFilename');
  const { saveFile } = await import('./fileOps');
  await saveFile(formatAudioDescription(cues, { title, language }), `${sanitizeExportFilename(title)} AD.ttml`,
    [{ name: 'TTML', extensions: ['ttml', 'xml'] }]); // i18n-ignore: format name
  return cues.filter(overruns).length;
}
