import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Text from '@tiptap/extension-text';
import type { Node as PMNode } from '@tiptap/pm/model';
import { EditorState, type Plugin, type Transaction } from '@tiptap/pm/state';
import { Action, Character, SceneHeading } from './extensions';
import { StoryLinks, storyLinksPluginKey } from './extensions/StoryLinks';
import type { CharacterProfile } from '../stores/editorStore';
import { NO_STORY_NAMES, buildStoryNames } from '../utils/storyLinks';

const schema = getSchema([Document, Text, Action, Character, SceneHeading]);
const [plugin] = StoryLinks.config.addProseMirrorPlugins!.call({} as never) as Plugin[];

const namesOf = (...names: string[]) => buildStoryNames({
  profiles: names.map((name) => ({ name }) as CharacterProfile), speaking: [], locations: [], headingLocations: [], bible: [],
});

/** A script the test edits: `run` applies one transaction. */
function script(...lines: [string, string][]) {
  const doc: PMNode = schema.node('doc', null, lines.map(([type, text]) => schema.node(type, null, [schema.text(text)])));
  let state = EditorState.create({ doc, plugins: [plugin] });
  return {
    get doc() { return state.doc; },
    run(change: (tr: Transaction) => Transaction) { state = state.apply(change(state.tr)); },
    linked: () => storyLinksPluginKey.getState(state)!.decorations.find()
      .sort((a, b) => a.from - b.from).map((d) => state.doc.textBetween(d.from, d.to)),
  };
}

describe('StoryLinks', () => {
  it('underlines names in the text, not in cues or headings, and nothing until it is on', () => {
    const s = script(['sceneHeading', 'INT. MAYA’S ROOM - DAY'], ['action', 'Maya meets Joe.'], ['character', 'MAYA']);
    const before = s.doc;
    expect(s.linked()).toEqual([]);
    s.run((tr) => tr.setMeta(storyLinksPluginKey, namesOf('MAYA', 'JOE')));
    expect(s.linked()).toEqual(['Maya', 'Joe']);
    s.run((tr) => tr.setMeta(storyLinksPluginKey, NO_STORY_NAMES));
    expect(s.linked()).toEqual([]);
    expect(s.doc).toBe(before);
  });

  it('follows edits: a name typed, broken, split and joined', () => {
    const s = script(['action', 'Rain. Joe waits.'], ['action', 'Joe leaves.']);
    s.run((tr) => tr.setMeta(storyLinksPluginKey, namesOf('MAYA', 'JOE')));
    s.run((tr) => tr.insertText('Maya', 1));
    expect(s.linked()).toEqual(['Joe', 'Joe']); // "MayaRain" is not Maya
    s.run((tr) => tr.insertText(' ', 5));
    expect(s.linked()).toEqual(['Maya', 'Joe', 'Joe']);
    s.run((tr) => tr.split(3));
    expect(s.linked()).toEqual(['Joe', 'Joe']);
    s.run((tr) => tr.join(4));
    expect(s.linked()).toEqual(['Maya', 'Joe', 'Joe']);
    s.run((tr) => tr.delete(0, s.doc.child(0).nodeSize));
    expect(s.linked()).toEqual(['Joe']);
  });

  it('drops the underline from a line that becomes a cue', () => {
    const s = script(['action', 'Joe'], ['action', 'Joe']);
    s.run((tr) => tr.setMeta(storyLinksPluginKey, namesOf('JOE')));
    s.run((tr) => tr.setNodeMarkup(0, schema.nodes.character));
    expect(s.linked()).toEqual(['Joe']);
  });
});
