import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { paragraphAt, paragraphHistory, paragraphTrail, type Checkpoint } from './paragraphHistory';

const el = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });
const doc = (...nodes: JSONContent[]): JSONContent => ({ type: 'doc', content: nodes });
const at = (hash: string, content: JSONContent | null): Checkpoint =>
  ({ hash, short_hash: hash, message: `checkpoint ${hash}`, date: '', doc: content });

const now = doc(
  el('sceneHeading', 'INT. KITCHEN - NIGHT'),
  el('action', 'Maya grips the knife and waits.'),
  el('character', 'MAYA'),
  el('dialogue', 'You came back for it.'),
);

describe('paragraph history', () => {
  it('finds the paragraph in an older draft that moved and changed around it', () => {
    const older = doc(
      el('sceneHeading', 'INT. KITCHEN - NIGHT'),
      el('action', 'A kettle screams.'),
      el('action', 'Maya grips the knife.'),
      el('character', 'MAYA'),
      el('dialogue', 'You came back.'),
    );
    expect(paragraphAt(older, now, 1)).toEqual(el('action', 'Maya grips the knife.'));
    expect(paragraphAt(older, now, 3)).toEqual(el('dialogue', 'You came back.'));
  });

  it('lists each different earlier text once, newest first, and where the paragraph began', () => {
    const history = paragraphHistory(now, 3, [
      at('c4', now),
      at('c3', doc(el('sceneHeading', 'INT. KITCHEN - NIGHT'), el('character', 'MAYA'), el('dialogue', 'You came back.'))),
      at('c2', doc(el('sceneHeading', 'INT. KITCHEN - NIGHT'), el('character', 'MAYA'), el('dialogue', 'You came back.'))),
      at('c1', doc(el('sceneHeading', 'INT. KITCHEN - NIGHT'), el('character', 'MAYA'), el('dialogue', 'Back again.'))),
      at('c0', doc(el('sceneHeading', 'INT. KITCHEN - NIGHT'))),
    ]);
    expect(history.revisions.map((r) => [r.checkpoint.hash, r.text, r.alsoIn])).toEqual([
      ['c3', 'You came back.', 1],
      ['c1', 'Back again.', 0],
    ]);
    expect(history.addedAfter?.hash).toBe('c0');
  });

  it('stops at a checkpoint the script was not in', () => {
    const history = paragraphHistory(now, 1, [at('c1', null)]);
    expect(history).toEqual({ revisions: [], addedAfter: expect.objectContaining({ hash: 'c1' }) });
  });

  it('can be followed one checkpoint at a time, showing what it has so far', () => {
    const trail = paragraphTrail(now, 1);
    expect(trail.add(at('c1', doc(el('sceneHeading', 'INT. KITCHEN - NIGHT'), el('action', 'Maya grips the knife.'))))).toBe(true);
    const first = trail.history();
    expect(first.revisions.map((r) => r.text)).toEqual(['Maya grips the knife.']);
    expect(trail.add(at('c2', doc(el('sceneHeading', 'INT. KITCHEN - NIGHT'), el('action', 'Maya grips the knife.'))))).toBe(true);
    expect(first.revisions[0].alsoIn).toBe(0); // an earlier snapshot is not changed under the dialog
    expect(trail.history().revisions[0].alsoIn).toBe(1);
    expect(trail.add(at('c3', null))).toBe(false);
    expect(trail.add(at('c4', now))).toBe(false);
    expect(trail.history().addedAfter?.hash).toBe('c3');
  });
});
