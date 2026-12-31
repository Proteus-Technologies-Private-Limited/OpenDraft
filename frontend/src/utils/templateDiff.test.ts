/**
 * What a format switch will change, as the confirmation dialog lists it.
 *
 * The case that prompted it: Film Screenplay → 1-Hour TV Drama on a finished
 * film script changes almost nothing on the page, and a writer read that as a
 * switch that failed. The diff has to say so plainly — and every pair of
 * built-in formats has to differ in some way the writer is told about, or a
 * future format could silently become a copy of another.
 */

import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import { countElements, diffTemplates } from './templateDiff';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';
import { ONE_HOUR_DRAMA_TEMPLATE } from '../stores/templates/oneHourDramaTemplate';
import { MULTICAM_SITCOM_TEMPLATE } from '../stores/templates/multicamSitcomTemplate';
import { HALF_HOUR_SINGLE_CAM_TEMPLATE } from '../stores/templates/halfHourSingleCamTemplate';
import { INTERACTIVE_TEMPLATE } from '../stores/templates/interactiveTemplate';
import { VERTICAL_SERIES_TEMPLATE } from '../stores/templates/verticalSeriesTemplate';
import { actOutline } from './actStructure';
import { SYSTEM_TEMPLATE_LIST } from '../stores/formattingTemplateStore';
import type { FormattingTemplate } from '../stores/formattingTypes';

const para = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });

/** A small film script: two scenes, dialogue, a transition. */
const FILM: JSONContent = {
  type: 'doc',
  content: [
    para('sceneHeading', 'INT. KITCHEN - NIGHT'),
    para('action', 'Rain on the window.'),
    para('character', 'MARA'),
    para('dialogue', 'You came back.'),
    para('transition', 'CUT TO:'),
    para('sceneHeading', 'EXT. STREET - CONTINUOUS'),
    para('action', 'She runs.'),
  ],
};

describe('countElements', () => {
  it('counts elements at any depth, custom elements by their id', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        para('sceneHeading', 'INT. A - DAY'),
        { type: 'dualDialogue', content: [
          { type: 'dualDialogueColumn', content: [para('character', 'A'), para('dialogue', 'Hi.')] },
          { type: 'dualDialogueColumn', content: [para('character', 'B'), para('dialogue', 'Hey.')] },
        ] },
        { type: 'customElement', attrs: { customTypeId: 'sfx' }, content: [{ type: 'text', text: 'BANG' }] },
      ],
    };
    const counts = countElements(doc);
    expect(counts.get('character')).toBe(2);
    expect(counts.get('dialogue')).toBe(2);
    expect(counts.get('sfx')).toBe(1);
    expect(counts.has('dualDialogue')).toBe(false);
  });
});

describe('diffTemplates', () => {
  it('Film → 1-Hour Drama: only the scene-heading spacing differs on a film script', () => {
    const diff = diffTemplates(INDUSTRY_STANDARD_TEMPLATE, ONE_HOUR_DRAMA_TEMPLATE, FILM);
    expect(diff.elements.map((e) => e.id)).toEqual(['sceneHeading']);
    expect(diff.elements[0].count).toBe(2);
    expect(diff.elements[0].changes).toEqual([{ field: 'marginTop', from: 24, to: 12 }]);
    // Acts start on a new page — but the script has no acts, so nothing moves.
    expect(diff.forcedBreaks.added).toEqual([{ id: 'newAct', label: 'New Act', count: 0 }]);
    expect(diff.pageTime).toBeNull();
    expect(diff.mode).toEqual({ from: 'enforce', to: 'override' });
    expect(diff.noVisibleChange).toBe(false);
  });

  it('reads as no visible change once the document pins its own scene-heading spacing', () => {
    const diff = diffTemplates(INDUSTRY_STANDARD_TEMPLATE, ONE_HOUR_DRAMA_TEMPLATE, FILM, { sceneHeadingSpacePinned: true });
    expect(diff.elements).toEqual([]);
    expect(diff.noVisibleChange).toBe(true);
  });

  it('lists only elements the script contains', () => {
    const onlyAction: JSONContent = { type: 'doc', content: [para('action', 'Nothing else.')] };
    const diff = diffTemplates(INDUSTRY_STANDARD_TEMPLATE, MULTICAM_SITCOM_TEMPLATE, onlyAction);
    expect(diff.elements.every((e) => e.id === 'action')).toBe(true);
  });

  it('a forced page break shows once the script has the element', () => {
    const diff = diffTemplates(INDUSTRY_STANDARD_TEMPLATE, MULTICAM_SITCOM_TEMPLATE, FILM);
    const sceneBreak = diff.forcedBreaks.added.find((b) => b.id === 'sceneHeading');
    expect(sceneBreak?.count).toBe(2);
    expect(diff.pageTime).toEqual({ from: 60, to: 30 });
    expect(diff.noVisibleChange).toBe(false);
  });

  it('shows a first-line indent change', () => {
    const indented: FormattingTemplate = { ...INDUSTRY_STANDARD_TEMPLATE, firstLineIndent: { action: 0.5 } };
    const diff = diffTemplates(INDUSTRY_STANDARD_TEMPLATE, indented, FILM);
    expect(diff.elements.find((e) => e.id === 'action')?.changes)
      .toEqual([{ field: 'firstLineIndent', from: 0, to: 0.5 }]);
    expect(diff.noVisibleChange).toBe(false);
  });

  it('switching to the same format changes nothing', () => {
    const diff = diffTemplates(ONE_HOUR_DRAMA_TEMPLATE, ONE_HOUR_DRAMA_TEMPLATE, FILM);
    expect(diff.elements).toEqual([]);
    expect(diff.forcedBreaks).toEqual({ added: [], removed: [] });
    expect(diff.noVisibleChange).toBe(true);
  });

  it('leaves elements the target disables to the conflict check', () => {
    const noTransitions: FormattingTemplate = {
      ...INDUSTRY_STANDARD_TEMPLATE,
      rules: {
        ...INDUSTRY_STANDARD_TEMPLATE.rules,
        transition: { ...INDUSTRY_STANDARD_TEMPLATE.rules.transition, enabled: false, leftIndent: 1 },
      },
    };
    const diff = diffTemplates(INDUSTRY_STANDARD_TEMPLATE, noTransitions, FILM);
    expect(diff.elements.find((e) => e.id === 'transition')).toBeUndefined();
  });

  it('every pair of built-in formats differs in something the writer is told', () => {
    // A script with one of every element, so no difference can hide.
    const ids = new Set(SYSTEM_TEMPLATE_LIST.flatMap((t) => Object.keys(t.rules)));
    const everything: JSONContent = {
      type: 'doc',
      content: [...ids].filter((id) => !id.includes(':')).map((id) => para(id, 'X')),
    };
    // The two single-camera teleplays share one page by design and differ only
    // in their act pattern (checked below), which no restyle has to report.
    // So do the vertical series and the interactive script: they differ in
    // which elements they have, and a missing one is reported as a conflict.
    const samePage = [
      new Set([ONE_HOUR_DRAMA_TEMPLATE, HALF_HOUR_SINGLE_CAM_TEMPLATE]),
      new Set([VERTICAL_SERIES_TEMPLATE, INTERACTIVE_TEMPLATE]),
    ];
    for (const from of SYSTEM_TEMPLATE_LIST) {
      for (const to of SYSTEM_TEMPLATE_LIST) {
        if (from === to || samePage.some((pair) => pair.has(from) && pair.has(to))) continue;
        const diff = diffTemplates(from, to, everything);
        const told = diff.elements.length + diff.forcedBreaks.added.length + diff.forcedBreaks.removed.length
          + (diff.pageTime ? 1 : 0) + (diff.lineSpacing ? 1 : 0) + (diff.mode ? 1 : 0);
        expect(told, `${from.name} → ${to.name}`).toBeGreaterThan(0);
      }
    }
    expect(actOutline(HALF_HOUR_SINGLE_CAM_TEMPLATE)).not.toEqual(actOutline(ONE_HOUR_DRAMA_TEMPLATE));
    expect(INTERACTIVE_TEMPLATE.rules.choice).toBeDefined();
    expect(VERTICAL_SERIES_TEMPLATE.rules.choice).toBeUndefined();
  });
});
