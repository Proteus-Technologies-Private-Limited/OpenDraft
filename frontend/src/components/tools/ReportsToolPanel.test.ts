/** The web Reports tool: a report's notes are on screen, and it reads the loaded script in its own language. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import ReportsToolPanel from './ReportsToolPanel';
import { loadScriptFromText } from './toolTypes';
import { useEditorStore } from '../../stores/editorStore';

// The panel opens on the first report it lists.
vi.mock('../../utils/scriptReports', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/scriptReports')>();
  return { ...actual, reportsFor: () => actual.BUILT_IN_REPORTS.filter((r) => r.id === 'clearance') };
});

it('shows that the Clearance List is not a clearance, and reads a German script as German', async () => {
  const loaded = await loadScriptFromText('INT. HAUS - TAG\n\nDer Hund liegt auf dem Boden und die Katze ist nicht da.\n\nANNA\nIch habe auch noch einen Brief, und wir sind mit dem Zug da.\n');
  // The language of the script open in the editor is not this one's.
  useEditorStore.setState((s) => ({ scriptProfile: { ...s.scriptProfile, language: 'en' } }));
  const html = renderToStaticMarkup(createElement(ReportsToolPanel, { loaded, onError: () => {} }));
  expect(html).toContain('not a clearance');
  expect(html).toContain('were not looked for');
  expect(html).toContain('<td>ANNA</td>');
  expect(html).not.toContain('<td>Zug</td>');
});
