/**
 * The Musical Numbers list a musical's front matter carries: every song, by
 * act and scene, with who sings it.
 *
 * A song starts at a Song Title element (the Musical template's `songTitle`)
 * and runs to the next song, scene or act. Its singers are the characters
 * whose cues introduce lyrics inside it — a duet set side by side as dual
 * dialogue included.
 */
import type { JSONContent } from '@tiptap/react';
import { jsonBlockText, singleLine } from './nodeText';
import { cueName } from './scriptStatistics';
import { SONG_TITLE_ID } from '../stores/templates/musicalTemplate';

export interface MusicalNumber {
  /** 1-based, in script order. */
  number: number;
  /** The act's heading as written ("ACT I"), or '' before the first act. */
  act: string;
  /** The scene's heading as written ("SCENE 2"), or '' before the first scene. */
  scene: string;
  title: string;
  /** Which top-level block of the script its title is. */
  nodeIndex: number;
  /** In order of first lyric. */
  singers: string[];
}

export function collectMusicalNumbers(doc: JSONContent): MusicalNumber[] {
  const songs: MusicalNumber[] = [];
  let act = '';
  let scene = '';
  let song: MusicalNumber | null = null;
  let speaker = '';
  let nodeIndex = 0;

  const visit = (node: JSONContent) => {
    const type = node.type || '';
    if (type === 'dualDialogue' || type === 'dualDialogueColumn') {
      node.content?.forEach(visit);
      speaker = '';
      return;
    }
    const text = singleLine(jsonBlockText(node)).trim();
    if (type === 'newAct') { act = text; scene = ''; song = null; speaker = ''; return; }
    if (type === 'sceneHeading') { scene = text; song = null; speaker = ''; return; }
    if (type === 'customElement' && node.attrs?.customTypeId === SONG_TITLE_ID) {
      song = { number: songs.length + 1, act, scene, title: text, nodeIndex, singers: [] };
      songs.push(song);
      speaker = '';
      return;
    }
    if (type === 'character') { speaker = cueName(text); return; }
    if (type === 'lyrics') {
      if (song && speaker && !song.singers.includes(speaker)) song.singers.push(speaker);
      return;
    }
    if (type !== 'parenthetical' && type !== 'dialogue') speaker = '';
  };
  doc.content?.forEach((node, index) => { nodeIndex = index; visit(node); });
  return songs;
}
