import { describe, expect, it } from 'vitest';
import { templateElementLabel } from './templateLabels';
import { VERTICAL_SERIES_TEMPLATE } from '../stores/templates/verticalSeriesTemplate';

describe('templateElementLabel', () => {
  it('keeps a built-in rename on a copy of the format', () => {
    const copy = { ...VERTICAL_SERIES_TEMPLATE, id: 'copy-1', category: 'user' as const };
    expect(templateElementLabel(VERTICAL_SERIES_TEMPLATE, 'newAct')).toBe('Episode');
    expect(templateElementLabel(copy, 'newAct')).toBe('Episode');
  });

  it('leaves other copies with the usual name', () => {
    const rules = { ...VERTICAL_SERIES_TEMPLATE.rules, newAct: { ...VERTICAL_SERIES_TEMPLATE.rules.newAct, label: 'New Act' } };
    expect(templateElementLabel({ id: 'x', category: 'user', rules }, 'newAct')).toBe('New Act');
  });
});
