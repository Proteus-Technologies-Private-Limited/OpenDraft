import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import type { CharacterProfile } from '../stores/editorStore';
import { readSceneDetails, withStudyNote } from './sceneDetails';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { readStudy, studyLines, studyReport, studyScenes, studySequences, studyToKeep, type StudyLabels } from './scriptStudy';

const n = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent =>
  ({ type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });

const heist = { sequenceId: 's1', sequenceName: 'The heist', sequenceColor: '#64748b' };
const doc: JSONContent = {
  type: 'doc',
  content: [
    n('sceneHeading', 'INT. BANK - DAY', {
      synopsis: 'Ana cases the bank.', ...heist, plotlines: ['a'],
      sceneDetails: { plotPoint: 'Opening', theme: 'Money is freedom.', arcs: { ANA: 'Sure of herself' } },
    }),
    n('action', 'Marble. Quiet.'),
    n('character', 'ANA'),
    n('dialogue', 'One minute.'),
    n('sceneHeading', 'INT. CUT - DAY', { omitted: true, synopsis: 'Gone.' }),
    n('sceneHeading', 'EXT. ALLEY - NIGHT', { ...heist, plotlines: ['a', 'b'], sceneDetails: { arcs: { ANA: 'Shaken' } } }),
    { type: 'dualDialogue', content: [
      { type: 'dualDialogueColumn', content: [n('character', 'ANA'), n('dialogue', 'Run.')] },
      { type: 'dualDialogueColumn', content: [n('character', 'BEN'), n('dialogue', 'Where?')] },
    ] },
  ],
};
const scenes = () => studyScenes(doc, DEFAULT_TIMING_OPTIONS);

const labels: StudyLabels = {
  title: 'Study', scriptTitle: 'Title', reader: 'Reader', length: 'Length', whole: 'Whole',
  text: { firstRead: 'First', change: 'Change', themes: 'Themes', style: 'Style' },
  sequences: 'Sequences', plotPoints: 'Points', plotlines: 'Plotlines', changes: 'Changes',
  themeInScenes: 'Theme', sceneByScene: 'Scenes', unnamed: 'Unnamed',
  place: (scene, page) => `Scene ${scene}${page ? `, page ${page}` : ''}`,
  span: (list) => `Scenes: ${list}`,
};

describe('script study', () => {
  it('reads what the scenes already hold, and leaves out an omitted scene', () => {
    const read = scenes();
    expect(read.map((s) => s.scene.heading)).toEqual(['INT. BANK - DAY', 'EXT. ALLEY - NIGHT']);
    expect(read[0]).toMatchObject({ synopsis: 'Ana cases the bank.', plotPoint: 'Opening', theme: 'Money is freedom.', plotlineIds: ['a'] });
    expect(read[1].characters).toEqual(['ANA', 'BEN']);
    expect(studySequences(read).map((s) => s.name)).toEqual(['The heist']);
  });

  it('lists a scene’s lines up to the next heading, both sides of a dual dialogue included', () => {
    expect(studyLines(doc, 0).map((l) => l.text)).toEqual(['INT. BANK - DAY', 'Marble. Quiet.', 'ANA', 'One minute.']);
    expect(studyLines(doc, 5).map((l) => l.text)).toEqual(['EXT. ALLEY - NIGHT', 'ANA', 'Run.', 'BEN', 'Where?']);
  });

  it('keeps only what was written, and nothing at all for an untouched study', () => {
    expect(readStudy({ locked: 'yes', firstRead: '  ', themes: 'Greed', other: 1 })).toEqual({ themes: 'Greed' });
    expect(studyToKeep({ locked: undefined, style: ' ' })).toBeUndefined();
    expect(studyToKeep({ locked: true })).toEqual({ locked: true });
    expect(readStudy('x')).toEqual({});
  });

  it('exports each part that has something in it', () => {
    const report = studyReport({
      title: 'Heist', reader: '', length: '2 pages', study: { firstRead: 'Tense.' }, scenes: scenes(),
      plotlines: [{ id: 'a', name: 'A Story', color: '#fff' }, { id: 'unused', name: 'C Story', color: '#fff' }],
      profiles: [{ name: 'Ana' } as CharacterProfile], pages: ['1', '1', '1', '1', '2', '2', '3'],
    }, labels);
    const part = (heading: string) => report.lists!.find((l) => l.heading === heading)?.list;
    expect(report.facts.map((f) => f.label)).toEqual(['Title', 'Length']);
    expect(part('Whole')).toEqual([{ name: 'First', about: 'Tense.' }]);
    expect(part('Sequences')).toEqual([{ name: 'The heist', about: 'Scenes: 1, 3' }]);
    expect(part('Points')).toEqual([{ name: 'Opening', about: 'Scene 1, page 1: INT. BANK - DAY\nAna cases the bank.' }]);
    expect(part('Plotlines')).toEqual([{ name: 'A Story', about: 'Scenes: 1, 3' }]);
    expect(part('Changes')).toEqual([{ name: 'Ana', about: 'Scene 1, page 1: Sure of herself\nScene 3, page 2: Shaken' }]);
    expect(part('Scenes')).toHaveLength(2);
    const bare = studyReport({ title: '', reader: '', length: '', study: {}, scenes: [], plotlines: [], profiles: [], pages: [] }, labels);
    expect(bare.lists).toEqual([]);
  });

  it('keeps a scene’s plot point on one line and clears a blank note', () => {
    const details = withStudyNote(readSceneDetails(null), 'plotPoint', ' No way\nback ');
    expect(readSceneDetails(details).plotPoint).toBe('No way back');
    expect(withStudyNote(details, 'plotPoint', 'No way back')).toBe(details);
    expect(readSceneDetails(withStudyNote(details, 'plotPoint', '  '))).not.toHaveProperty('plotPoint');
  });
});
