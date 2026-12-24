/** The BBC Radio Drama and BBC Radio Sitcom formats (stores/templates/bbcRadioTemplates). */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { SYSTEM_TEMPLATES, SYSTEM_TEMPLATE_LIST, useFormattingTemplateStore } from './formattingTemplateStore';
import { DEFAULT_PAGE_LAYOUT } from './editorStore';
import {
  BBC_RADIO_DRAMA_ID, BBC_RADIO_DRAMA_TEMPLATE, BBC_RADIO_SITCOM_ID, BBC_RADIO_SITCOM_TEMPLATE,
} from './templates/bbcRadioTemplates';
import { RADIO_PLAY_TEMPLATE } from './templates/radioPlayTemplate';
import { elementNumberOf, numberingRulesOf, withElementNumbers } from '../utils/elementNumbers';
import { besideSpeechIds, templateColumns } from '../utils/speechBeside';
import { lineMultiplierFor } from '../utils/lineSpacing';
import { templateName } from '../utils/templateLabels';
import type { FormattingTemplate } from './formattingTypes';

const BOTH: Array<[string, FormattingTemplate, string]> = [
  [BBC_RADIO_DRAMA_ID, BBC_RADIO_DRAMA_TEMPLATE, 'BBC Radio Drama'],
  [BBC_RADIO_SITCOM_ID, BBC_RADIO_SITCOM_TEMPLATE, 'BBC Radio Sitcom'],
];

const line = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });
const cue = (id: string, text: string): JSONContent =>
  ({ type: 'customElement', attrs: { customTypeId: id }, content: [{ type: 'text', text }] });

/** Two scenes, with every kind of cue between the speeches of the first. */
const SCRIPT: JSONContent = {
  type: 'doc',
  content: [
    line('sceneHeading', 'SCENE 1.'),
    cue('musicCue', 'GRAMS: SIGNATURE TUNE.'),
    line('character', 'BETH'), line('dialogue', 'One.'),
    cue('soundEffect', 'F/X: A DOOR SLAMS.'),
    line('character', 'TOM'), line('parenthetical', '(OFF)'), line('dialogue', 'Two.'),
    cue('atmos', 'ATMOS: A CAFE.'),
    line('sceneHeading', 'SCENE 2.'),
    line('character', 'BETH'), line('dialogue', 'Three.'),
  ],
};

function labels(template: FormattingTemplate): Array<string | null> {
  const doc = withElementNumbers(SCRIPT, { visible: true, sceneNumbersVisible: true, rules: numberingRulesOf(template.rules) });
  return doc.content!.map((n) => elementNumberOf(n) ?? null);
}

describe.each(BOTH)('%s', (id, template, name) => {
  beforeEach(() => useFormattingTemplateStore.setState({ activeTemplateId: id }));
  afterEach(() => useFormattingTemplateStore.setState({ activeTemplateId: null }));

  it('is offered under Audio beside Radio Play', () => {
    expect(SYSTEM_TEMPLATES[id]).toBe(template);
    expect(SYSTEM_TEMPLATE_LIST).toContain(template);
    expect(template.scriptTypeGroup).toBe('Audio');
    expect(templateName(template)).toBe(name);
  });

  it('is an A4 page with the page number at the foot, and every column inside its margins', () => {
    const layout = { ...DEFAULT_PAGE_LAYOUT, ...template.pageLayout };
    expect([layout.pageWidth, layout.pageHeight]).toEqual([8.27, 11.69]);
    expect(layout.headerContent.right).toBe('');
    expect(layout.footerContent.center).toBe('-{page}-');
    for (const r of Object.values(template.rules)) {
      if (!r.enabled || r.id.startsWith('titlePage:') || ['section', 'note', 'avBlock'].includes(r.id)) continue;
      expect(r.leftIndent, r.id).toBeGreaterThanOrEqual(layout.leftMargin);
      expect(r.rightIndent, r.id).toBeLessThanOrEqual(layout.pageWidth - layout.rightMargin + 0.001);
    }
  });

  it('sets the speech beside the name on the columns of the BBC sample', () => {
    expect([...besideSpeechIds(template)].sort()).toEqual(['dialogue', 'lyrics', 'parenthetical']);
    const columns = templateColumns(template)!;
    expect(columns.character[0]).toBe(1);
    expect(columns.dialogue).toEqual([3, 7.5]);
    expect(columns.action).toEqual([3.5, 7.5]);
    expect(lineMultiplierFor(template, 'dialogue')).toBe(1.75);
  });

  it('sends Enter and Tab only to elements it offers', () => {
    for (const r of Object.values(template.rules)) {
      if (!r.enabled) continue;
      for (const next of [r.nextOnEnter, r.nextOnTab]) {
        if (next) expect(template.rules[next]?.enabled, `${r.id} → ${next}`).toBe(true);
      }
    }
  });

  it('opens on a sample that uses only elements it offers', () => {
    for (const n of template.starterDocument!) {
      const elementId = n.type === 'customElement' ? String(n.attrs!.customTypeId) : n.type;
      expect(template.rules[elementId]?.enabled, elementId).toBe(true);
      if (n.type === 'customElement') expect(n.attrs!.customLabel).toBe(template.rules[elementId].label);
    }
  });
});

describe('BBC radio numbering', () => {
  it('drama numbers the speeches alone, starting again at each scene', () => {
    expect(labels(BBC_RADIO_DRAMA_TEMPLATE)).toEqual([
      null, null, '1', null, null, '2', null, null, null, null, '1', null,
    ]);
  });

  it('sitcom numbers speeches and cues in one run, starting again at each scene', () => {
    expect(labels(BBC_RADIO_SITCOM_TEMPLATE)).toEqual([
      null, '1', '2', null, '3', '4', null, null, '5', null, '1', null,
    ]);
  });
});

describe('BBC radio cues', () => {
  it('drama sets them on the right, sitcom in bold from the name column', () => {
    for (const id of ['soundEffect', 'musicCue', 'atmos']) {
      expect(BBC_RADIO_DRAMA_TEMPLATE.rules[id]).toMatchObject({ leftIndent: 3.5, bold: false, underline: true });
      expect(BBC_RADIO_SITCOM_TEMPLATE.rules[id]).toMatchObject({ leftIndent: 1, bold: true, underline: true });
    }
  });

  it('Tab after a cue goes on with the speech in a drama, and to another kind of cue in a sitcom', () => {
    const cues = ['soundEffect', 'musicCue', 'atmos'];
    expect(cues.map((id) => BBC_RADIO_DRAMA_TEMPLATE.rules[id].nextOnTab)).toEqual(['dialogue', 'dialogue', 'dialogue']);
    expect(cues.map((id) => BBC_RADIO_SITCOM_TEMPLATE.rules[id].nextOnTab)).toEqual(['musicCue', 'atmos', 'soundEffect']);
  });

  it('leaves Radio Play as it was, and keeps its cue elements', () => {
    expect(RADIO_PLAY_TEMPLATE.rules.character.speechBeside).toBeUndefined();
    expect(RADIO_PLAY_TEMPLATE.rules.soundEffect.numbering).toBeUndefined();
    expect(BBC_RADIO_DRAMA_TEMPLATE.rules.soundEffect).toBeDefined();
    expect(BBC_RADIO_DRAMA_TEMPLATE.rules.musicCue).toBeDefined();
  });
});
