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
