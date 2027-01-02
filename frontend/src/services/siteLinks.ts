/**
 * OpenDraft's website, as the app links to it.
 *
 * The web app owns the root of https://open-draft.com, and the website sits
 * beside it under /about/, /blog/ and /user-manual/ (deploy/site.d). Someone
 * who lands on the editor has no other way to find the site, so Help and the
 * first-run Welcome dialog link here. Absolute URLs, because a desktop or
 * mobile build, or a self-hosted web app, has no website of its own.
 */

export const SITE_ORIGIN = 'https://open-draft.com';

/** The landing page: what OpenDraft is, its features and downloads. */
export const WEBSITE_URL = `${SITE_ORIGIN}/about/`;

/** The landing page's download section (desktop and mobile apps). */
export const DOWNLOAD_APPS_URL = `${WEBSITE_URL}#download`;

export const BLOG_URL = `${SITE_ORIGIN}/blog/`;

/**
 * The published user manual, for "read online" links. 3.x's own address:
 * /user-manual/ shows the latest stable release's manual, which is 2.x until
 * 3.0.0 is out (docs/RELEASE.md, "The 2.x and 3.0 lines").
 */
export const MANUAL_SITE_URL = `${SITE_ORIGIN}/user-manual/3/`;
