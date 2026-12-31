import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import '../i18n';
import { MergeConflictDialog } from './MergeConflictDialog';

const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

function render(treatment: boolean, device: string, cloud: string): string {
  return renderToStaticMarkup(createElement(MergeConflictDialog, {
    title: 'Harbour', base: doc('before'), device: doc(device), cloud: doc(cloud), treatment,
    onResolve: async () => {}, onClose: () => {},
  })).replace(/<[^>]+>/g, ' ');
}

describe('what the merge window calls the document', () => {
  it('is a treatment when it is one, with and without choices to make', () => {
    const both = render(true, 'here', 'there') + render(true, 'here', 'before');
    expect(both).toContain('Start of the treatment');
    expect(both).toContain('the merged treatment is ready to save');
    expect(both).toContain('Save merged treatment');
    expect(both).toContain('as a new treatment');
    expect(both).not.toMatch(/screenplay|script/i);
  });

  it('stays a script otherwise', () => {
    const text = render(false, 'here', 'there');
    expect(text).toContain('Save merged script');
    expect(text).toContain('as a new screenplay');
    expect(text).not.toMatch(/treatment/i);
  });
});

describe('a line note changed on both sides', () => {
  it('is named, with what each side says was said', () => {
    const copy = (said?: string) => ({
      ...doc('before'),
      _lineNotes: {
        notes: [{ id: 'a', date: '2026-12-10', kind: 'swapped', character: 'ANNA', text: 'Good morning.', before: '', nth: 0, scene: '', page: '', ...(said ? { said } : {}) }],
        includeInExports: false,
      },
    });
    const text = renderToStaticMarkup(createElement(MergeConflictDialog, {
      title: 'Harbour', base: copy(), device: copy('Evening'), cloud: copy('Night'), onResolve: async () => {}, onClose: () => {},
    })).replace(/<[^>]+>/g, ' ');
    expect(text).toContain('Line note: Good morning.');
    expect(text).toMatch(/ANNA · Said “Evening”/);
    expect(text).toMatch(/ANNA · Said “Night”/);
    expect(text).not.toContain('{');
  });
});
