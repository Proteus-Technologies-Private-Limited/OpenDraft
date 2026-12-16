/**
 * What the writer sees of Beat Board photos on their way into the project's
 * files (#406): the question about large photos, each photo's status, and the
 * chip left when the panel is hidden.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

await import('../i18n');
const { BeatPictureUploadsView } = await import('./BeatPictureUploads');

type State = Parameters<typeof BeatPictureUploadsView>[0];
let state: State;
const html = () => renderToStaticMarkup(createElement(BeatPictureUploadsView, state));
const MB = 1024 * 1024;
const job = (label: string, status: string, extra: object = {}) => ({
  beatId: label, label, dataUrl: `data:image/png;base64,${label}`, bytes: 3 * MB,
  projectId: 'p', scriptId: 's', compress: false, status, ...extra,
});

beforeEach(() => { state = { choice: null, jobs: [], panelOpen: false }; });

describe('Beat Board picture uploads', () => {
  it('shows nothing when no photo is on its way', () => {
    expect(html()).toBe('');
  });

  it('asks about large photos, listing each with its size', () => {
    state = { ...state,
      choice: { projectId: 'p', scriptId: 's', pictures: [
        { beatId: 'a', label: 'Opening', dataUrl: 'data:x', bytes: 6 * MB },
        { beatId: 'b', label: 'Beat 2', dataUrl: 'data:y', bytes: 200 * 1024 },
      ] },
    };
    const out = html();
    expect(out).toContain('Large pictures on the Beat Board');
    expect(out).toContain('6.2 MB in all');
    expect(out).toContain('Opening');
    expect(out).toContain('6.0 MB');
    expect(out).toContain('Compress and upload');
    expect(out).toContain('Keep originals');
    expect(out).toContain('Not now');
  });

  it('shows each photo’s status, with a way to retry one that failed', () => {
    state = { ...state,
      panelOpen: true,
      jobs: [
        job('Opening', 'done', { uploadedBytes: 900 * 1024 }),
        job('Midpoint', 'uploading'),
        job('Finale', 'failed', { problem: 'tooLarge' }),
        job('Coda', 'failed', { problem: 'network', compress: true }),
      ] as never,
    };
    const out = html();
    expect(out).toContain('1 of 4 uploaded');
    expect(out).toContain('Uploaded · 900 KB');
    expect(out).toContain('Uploading…');
    expect(out).toContain('Too large to upload');
    expect(out).toContain('Compress and retry');
    expect(out).toContain('Could not reach the server');
    expect(out).toContain('Retry failed uploads');
    expect(out).not.toMatch(/beatBoard\.|{{/);
  });

  it('leaves a chip with the count when the panel is hidden', () => {
    state = { ...state, panelOpen: false, jobs: [job('Opening', 'done'), job('Finale', 'waiting')] as never };
    expect(html()).toContain('Pictures 1/2');
  });
});
