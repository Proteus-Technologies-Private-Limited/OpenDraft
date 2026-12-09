/**
 * Pure client-side analysis helpers for the free web utilities (/convert,
 * /script-timer): runtime estimation, scene/character breakdown, and a
 * lightweight Table Read preview extractor directly from ProseMirror JSON.
 */
import type { JSONContent } from '@tiptap/react';
import type { CharacterProfile } from '../stores/editorStore';
import { jsonBlockText, singleLine } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import {
  computeOverviewStats,
  computeCharacterDialogue,
  computeSceneBreakdown,
  type OverviewStats,
  type CharacterDialogueStats,
  type SceneBreakdownStats,
} from './scriptStatistics';
import {
  computeSceneTiming,
  pacingPreviewSeconds,
  DEFAULT_TIMING_OPTIONS,
  type TimingOptions,
  type TimingResult,
} from './scriptTiming';

export interface SpeakablePreviewLine {
  index: number;
  kind: 'sceneHeading' | 'action' | 'dialogue' | 'parenthetical' | 'transition';
  speaker: string | null;
  displayText: string;
  spokenText: string;
}

export interface ScreenplayToolAnalysis {
  timing: TimingResult;
  pacingPreviews: Array<{ id: string; seconds: number }>;
  estimatedPages: number;
  overview: OverviewStats;
  characters: CharacterDialogueStats[];
  sceneBreakdown: SceneBreakdownStats;
  speakableLines: SpeakablePreviewLine[];
}

export function formatToolDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  return `${secs}s`;
}

function cleanCueName(raw: string): string {
  return singleLine(raw)
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sceneHeadingToSpeech(heading: string): string {
  return heading
    .replace(/^INT\.?\s*\/\s*EXT\.?\s+/i, 'Interior exterior, ')
    .replace(/^EXT\.?\s*\/\s*INT\.?\s+/i, 'Exterior interior, ')
    .replace(/^INT\.?\s+/i, 'Interior, ')
    .replace(/^EXT\.?\s+/i, 'Exterior, ')
    .replace(/\s+-\s+/g, ', ');
}

function extractDialogueColumnLines(
  colNodes: JSONContent[] | undefined,
  out: SpeakablePreviewLine[],
): void {
  let activeSpeaker: string | null = null;
  for (const node of colNodes ?? []) {
    const type = node.type || '';
    const text = singleLine(jsonBlockText(node));
    if (!text) continue;
    if (type === 'character') {
      activeSpeaker = cleanCueName(text);
    } else if (type === 'parenthetical') {
      out.push({
        index: out.length,
        kind: 'parenthetical',
        speaker: activeSpeaker,
        displayText: text,
        spokenText: text.replace(/^\(|\)$/g, ''),
      });
    } else if (type === 'dialogue' || type === 'lyrics') {
      const prefix = activeSpeaker ? `${activeSpeaker}: ` : '';
      out.push({
        index: out.length,
        kind: 'dialogue',
        speaker: activeSpeaker,
        displayText: text,
        spokenText: `${prefix}${text}`,
      });
    }
  }
}

export function buildSpeakablePreviewLines(doc: JSONContent): SpeakablePreviewLine[] {
  const out: SpeakablePreviewLine[] = [];
  let activeSpeaker: string | null = null;

  for (const node of doc.content ?? []) {
    const type = node.type || '';
    if (type === 'titlePage' || type === 'screenplayImage' || isNonPrintingType(type)) continue;

    if (type === 'dualDialogue') {
      for (const col of node.content ?? []) {
        extractDialogueColumnLines(col.content, out);
      }
      activeSpeaker = null;
      continue;
    }

    const text = singleLine(jsonBlockText(node));
    if (!text) continue;

    if (type === 'sceneHeading') {
      activeSpeaker = null;
      out.push({
        index: out.length,
        kind: 'sceneHeading',
        speaker: null,
        displayText: text,
        spokenText: sceneHeadingToSpeech(text),
      });
    } else if (type === 'character') {
      activeSpeaker = cleanCueName(text);
    } else if (type === 'parenthetical') {
      out.push({
        index: out.length,
        kind: 'parenthetical',
        speaker: activeSpeaker,
        displayText: text,
        spokenText: text.replace(/^\(|\)$/g, ''),
      });
    } else if (type === 'dialogue' || type === 'lyrics') {
      out.push({
        index: out.length,
        kind: 'dialogue',
        speaker: activeSpeaker,
        displayText: text,
        spokenText: activeSpeaker ? `${activeSpeaker}: ${text}` : text,
      });
    } else if (type === 'transition') {
      activeSpeaker = null;
      out.push({
        index: out.length,
        kind: 'transition',
        speaker: null,
        displayText: text,
        spokenText: text,
      });
    } else {
      activeSpeaker = null;
      out.push({
        index: out.length,
        kind: 'action',
        speaker: null,
        displayText: text,
        spokenText: text,
      });
    }
  }

  return out;
}

export function analyzeScreenplayDocument(
  doc: JSONContent,
  characterProfiles: CharacterProfile[] = [],
  timingOptions: TimingOptions = DEFAULT_TIMING_OPTIONS,
): ScreenplayToolAnalysis {
  const timing = computeSceneTiming(doc, timingOptions);
  const pacingPreviews = pacingPreviewSeconds(doc, timingOptions);
  const pageTime = timingOptions.pageTimeSeconds || DEFAULT_TIMING_OPTIONS.pageTimeSeconds;
  const estimatedPages = timing.totalSeconds > 0
    ? Math.max(1, Math.ceil(timing.totalSeconds / pageTime))
    : 0;
  const overview = computeOverviewStats(doc, estimatedPages);
  const characters = computeCharacterDialogue(doc, characterProfiles);
  const sceneBreakdown = computeSceneBreakdown(doc);
  const speakableLines = buildSpeakablePreviewLines(doc);

  return {
    timing,
    pacingPreviews,
    estimatedPages,
    overview,
    characters,
    sceneBreakdown,
    speakableLines,
  };
}
