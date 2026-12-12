/**
 * The first-run Welcome dialog links to the website in a browser, where the
 * web app owns open-draft.com's root and a first visit lands on the editor,
 * and nowhere else: an installed app needs no way to the downloads.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import '../i18n';

const platform = vi.hoisted(() => ({ web: true }));
vi.mock('../services/platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/platform')>()),
  isWeb: () => platform.web,
}));

import WelcomeDialog from './WelcomeDialog';
import { BLOG_URL, DOWNLOAD_APPS_URL, WEBSITE_URL } from '../services/siteLinks';

const render = () => renderToStaticMarkup(createElement(WelcomeDialog, { onChoice: () => {} }));

describe('WelcomeDialog website links', () => {
  beforeEach(() => { platform.web = true; });

  it('links to the website, the app downloads and the blog in a browser', () => {
    const html = render();
    expect(html).toContain('class="welcome-links"');
    for (const url of [WEBSITE_URL, DOWNLOAD_APPS_URL, BLOG_URL]) {
      expect(html).toContain(`href="${url}"`);
    }
    // In a new tab, so the editor behind the dialog stays put.
    expect(html.match(/target="_blank" rel="noopener noreferrer"/g)).toHaveLength(3);
    expect(html).toContain('>About OpenDraft</a>');
    expect(html).toContain('>Get the free apps</a>');
    expect(html).toContain('>Blog</a>');
  });

  it('keeps the existing footer', () => {
    expect(render()).toContain('Explore features in the menus above');
  });

  it('shows no website links in an installed app', () => {
    platform.web = false;
    const html = render();
    expect(html).not.toContain('welcome-links');
    expect(html).not.toContain('open-draft.com');
    expect(html).toContain('Explore features in the menus above');
  });
});
