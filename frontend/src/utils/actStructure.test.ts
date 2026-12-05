/**
 * Act breaks for a script that already has pages.
 *
 * The act names come from each format's own starting outline, the default plan
 * divides scenes by page count, and the insertions only ever add New Act / End
 * of Act markers at scene boundaries — never touching the writer's text.
 */

import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import {
  actOutline, addActToPlan, buildActInsertions, defaultActPlan, FALLBACK_OUTLINE, hasActBreaks,
  nextActName, numberedActName, scriptScenes, validateActPlan,
} from './actStructure';
import type { ActOutline } from './actStructure';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';
import { ONE_HOUR_DRAMA_TEMPLATE } from '../stores/templates/oneHourDramaTemplate';
import { MULTICAM_SITCOM_TEMPLATE } from '../stores/templates/multicamSitcomTemplate';
import { STAGE_PLAY_TEMPLATE } from '../stores/templates/stagePlayTemplate';

const para = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });

/** `n` scenes, each a heading and one line of action. */
function script(n: number, opts: { titlePage?: boolean; fadeIn?: boolean } = {}): JSONContent {
  const content: JSONContent[] = [];
  if (opts.titlePage) content.push({ type: 'titlePage', attrs: { field: 'title' }, content: [{ type: 'text', text: 'TITLE' }] });
  if (opts.fadeIn) content.push(para('action', 'FADE IN:'));
  for (let i = 1; i <= n; i++) {
    content.push(para('sceneHeading', `INT. ROOM ${i} - DAY`));
    content.push(para('action', `Scene ${i}.`));
  }
  return { type: 'doc', content };
}

const DRAMA = actOutline(ONE_HOUR_DRAMA_TEMPLATE)!;

describe('actOutline', () => {
  it('reads the drama outline: TEASER, ACT ONE…, TAG', () => {
    expect(DRAMA).toEqual({ opener: 'TEASER', closer: 'TAG', prefix: 'ACT ', style: 'words', endPrefix: 'END OF ' });
  });

  it('reads the sitcom outline: COLD OPEN … TAG', () => {
    expect(actOutline(MULTICAM_SITCOM_TEMPLATE)).toMatchObject({ opener: 'COLD OPEN', closer: 'TAG', style: 'words' });
  });

  it('reads roman numerals from the stage play', () => {
    const outline = actOutline(STAGE_PLAY_TEMPLATE)!;
    expect(outline).toMatchObject({ opener: null, closer: null, prefix: 'ACT ', style: 'roman' });
    expect(numberedActName(outline, 4)).toBe('ACT IV');
  });

  it('is null for a format without acts', () => {
    expect(actOutline(INDUSTRY_STANDARD_TEMPLATE)).toBeNull();
  });
});

describe('numberedActName / nextActName', () => {
  it('spells acts out in words, then digits past twenty', () => {
    expect(numberedActName(DRAMA, 3)).toBe('ACT THREE');
    expect(numberedActName(DRAMA, 21)).toBe('ACT 21');
  });

  it('continues after the highest numbered act in the plan', () => {
    const plan = [{ name: 'TEASER', startScene: 0 }, { name: 'ACT ONE', startScene: 1 }, { name: 'ACT TWO', startScene: 2 }];
    expect(nextActName(DRAMA, plan)).toBe('ACT THREE');
  });
});

describe('scriptScenes', () => {
  it('skips the title page and empty headings, and adopts matching page estimates', () => {
    const doc = script(3, { titlePage: true });
    doc.content!.push({ type: 'sceneHeading' });
    const scenes = scriptScenes(doc, [2, 1, 3]);
    expect(scenes.firstContentIndex).toBe(1);
    expect(scenes.scenes.map((s) => s.nodeIndex)).toEqual([1, 3, 5]);
    expect(scenes.scenes.map((s) => s.startPage)).toEqual([1, 3, 4]);
    expect(scenes.totalPages).toBe(6);
  });

  it('counts each scene as a page when the estimates do not line up', () => {
    expect(scriptScenes(script(3), [5]).scenes.map((s) => s.pages)).toEqual([1, 1, 1]);
  });
});

describe('defaultActPlan', () => {
  it('a 60-page drama: teaser, five acts, tag', () => {
    const scenes = scriptScenes(script(30), Array(30).fill(2));
    const plan = defaultActPlan(DRAMA, scenes, 60);
    expect(plan.map((e) => e.name)).toEqual(['TEASER', 'ACT ONE', 'ACT TWO', 'ACT THREE', 'ACT FOUR', 'ACT FIVE', 'TAG']);
    expect(plan[0].startScene).toBe(0);
    expect(plan[1].startScene).toBe(1);
    expect(plan[plan.length - 1].startScene).toBe(29);
    expect(validateActPlan(plan)).toBeNull();
  });

  it('a sitcom runs two acts', () => {
    const scenes = scriptScenes(script(10), Array(10).fill(4.5));
    const plan = defaultActPlan(actOutline(MULTICAM_SITCOM_TEMPLATE)!, scenes, 30);
    expect(plan.map((e) => e.name)).toEqual(['COLD OPEN', 'ACT ONE', 'ACT TWO', 'TAG']);
  });

  it('never gives an act no scenes, however short the script', () => {
    for (let n = 1; n <= 8; n++) {
      const plan = defaultActPlan(DRAMA, scriptScenes(script(n)), 60);
      expect(validateActPlan(plan), `${n} scenes`).toBeNull();
      expect(plan.length).toBeLessThanOrEqual(n);
    }
  });

  it('a script without scenes becomes one act', () => {
    expect(defaultActPlan(DRAMA, scriptScenes({ type: 'doc', content: [para('action', 'Hi.')] }), 60))
      .toEqual([{ name: 'TEASER', startScene: 0 }]);
  });
});

describe('addActToPlan', () => {
  it('adds the next act before the TAG, halfway through the act it splits', () => {
    const plan = [{ name: 'TEASER', startScene: 0 }, { name: 'ACT ONE', startScene: 1 }, { name: 'TAG', startScene: 11 }];
    expect(addActToPlan(DRAMA, plan, 12)).toEqual([
      { name: 'TEASER', startScene: 0 }, { name: 'ACT ONE', startScene: 1 },
      { name: 'ACT TWO', startScene: 6 }, { name: 'TAG', startScene: 11 },
    ]);
  });

  it('appends at the end when there is no closer', () => {
    const outline = actOutline(STAGE_PLAY_TEMPLATE)!;
    expect(addActToPlan(outline, [{ name: 'ACT I', startScene: 0 }], 4))
      .toEqual([{ name: 'ACT I', startScene: 0 }, { name: 'ACT II', startScene: 2 }]);
  });

  it('splits the longest act when the last one has a single scene, and renumbers', () => {
    // The plan from the report: ACT TWO starts on the last scene.
    const plan = [{ name: 'TEASER', startScene: 0 }, { name: 'ACT ONE', startScene: 1 }, { name: 'ACT TWO', startScene: 11 }];
    expect(addActToPlan(DRAMA, plan, 12)).toEqual([
      { name: 'TEASER', startScene: 0 }, { name: 'ACT ONE', startScene: 1 },
      { name: 'ACT TWO', startScene: 6 }, { name: 'ACT THREE', startScene: 11 },
    ]);
  });

  it('keeps the names a writer chose', () => {
    const plan = [{ name: 'THE HEIST', startScene: 0 }, { name: 'ACT TWO', startScene: 5 }];
    expect(addActToPlan(DRAMA, plan, 6)).toEqual([
      { name: 'THE HEIST', startScene: 0 }, { name: 'ACT TWO', startScene: 2 }, { name: 'ACT THREE', startScene: 5 },
    ]);
  });

  it('never splits the teaser or the tag, and is null when no act can be split', () => {
    const plan = [{ name: 'TEASER', startScene: 0 }, { name: 'ACT ONE', startScene: 3 }, { name: 'TAG', startScene: 4 }];
    expect(addActToPlan(DRAMA, plan, 8)).toBeNull();
    expect(addActToPlan(DRAMA, [{ name: 'ACT ONE', startScene: 0 }, { name: 'TAG', startScene: 1 }], 2)).toBeNull();
  });
});

describe('validateActPlan', () => {
  it('needs names and scenes in order', () => {
    expect(validateActPlan([])).toBe('empty');
    expect(validateActPlan([{ name: ' ', startScene: 0 }])).toBe('unnamed');
    expect(validateActPlan([{ name: 'A', startScene: 0 }, { name: 'B', startScene: 3 }, { name: 'C', startScene: 3 }])).toBe('order');
  });
});

describe('buildActInsertions', () => {
  it('opens the first act after the title page, before FADE IN:, and closes every act', () => {
    const doc = script(3, { titlePage: true, fadeIn: true });
    const plan = [{ name: 'ACT ONE', startScene: 0 }, { name: 'ACT TWO', startScene: 2 }];
    const insertions = buildActInsertions(doc, plan, DRAMA);
    expect(insertions).toEqual([
      { index: 1, nodes: [para('newAct', 'ACT ONE')] },
      { index: 6, nodes: [para('endOfAct', 'END OF ACT ONE'), para('newAct', 'ACT TWO')] },
      { index: 8, nodes: [para('endOfAct', 'END OF ACT TWO')] },
    ]);
  });

  it('adds no closing markers for a format that closes no acts', () => {
    const outline: ActOutline = { ...FALLBACK_OUTLINE, endPrefix: null };
    const insertions = buildActInsertions(script(2), [{ name: 'ACT ONE', startScene: 0 }], outline);
    expect(insertions).toEqual([{ index: 0, nodes: [para('newAct', 'ACT ONE')] }]);
  });

  it('inserts nothing for an invalid plan', () => {
    expect(buildActInsertions(script(2), [{ name: '', startScene: 0 }], DRAMA)).toEqual([]);
  });
});

describe('hasActBreaks', () => {
  it('spots a New Act at the top level', () => {
    expect(hasActBreaks(script(2))).toBe(false);
    expect(hasActBreaks({ type: 'doc', content: [para('newAct', 'ACT ONE')] })).toBe(true);
  });
});
