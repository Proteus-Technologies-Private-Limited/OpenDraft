/**
 * vite.plugins.ts: which modules count as a build-time plugin's own files
 * (and so get `@core/…` and package imports resolved from core).
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildTimePluginEntries, buildTimePlugins, isSharedSingleton, pluginFileMatcher } from '../../vite.plugins';

/** What Vite's normalizePath does on Windows: backslashes to `/`, then posix-normalized. */
const windowsNormalize = (p: string) => path.posix.normalize(p.replace(/\\/g, '/'));

describe('build-time plugin files', () => {
  it('matches Vite’s forward-slash ids against a Windows root', () => {
    const inPlugin = pluginFileMatcher(['C:\\work\\OD-Sidekick'], windowsNormalize);
    expect(inPlugin('C:/work/OD-Sidekick/src/register.ts')).toBe(true);
    expect(inPlugin('C:\\work\\OD-Sidekick\\src\\panel.tsx')).toBe(true);
    expect(inPlugin('C:/work/OD-Sidekick-other/src/x.ts')).toBe(false);
    expect(inPlugin('C:/work/OpenDraft/frontend/src/main.tsx')).toBe(false);
    expect(inPlugin('C:/work/OD-Sidekick/node_modules/react/index.js')).toBe(false);
  });

  it('matches POSIX paths as before', () => {
    const inPlugin = pluginFileMatcher(['/work/OD-Sidekick/']);
    expect(inPlugin('/work/OD-Sidekick/src/register.ts')).toBe(true);
    expect(inPlugin('/work/OD-Sidekick')).toBe(false);
    expect(inPlugin('/work/OD-SidekickX/src/a.ts')).toBe(false);
  });

  it('builds as before when OPENDRAFT_PLUGINS is unset', async () => {
    expect(buildTimePluginEntries('')).toEqual([]);
    const plugin = buildTimePlugins([]);
    const load = plugin.load as (id: string) => string | null;
    expect(load('\0virtual:opendraft-plugins')).toContain('export {};');
    expect(load('\0virtual:opendraft-plugins')).not.toContain('import ');
    const resolveId = plugin.resolveId as (s: string, i?: string, o?: object) => Promise<unknown>;
    expect(await resolveId.call({}, '@core/plugins/registry', '/anywhere/x.ts', {})).toBeNull();
  });
});

describe('a build-time plugin’s package imports', () => {
  const root = '/work/OD-Scribe';
  const pluginFile = `${root}/src/ocr/tesseract.ts`;
  /** A Vite plugin context whose resolver knows `core` packages from core and `own` from the plugin. */
  function context(core: string[], own: string[]) {
    const warnings: string[] = [];
    const asked: string[] = [];
    return {
      warnings,
      asked,
      ctx: {
        warn: (message: string) => warnings.push(message),
        resolve: async (source: string, importer: string) => {
          const fromPlugin = importer.startsWith(root);
          asked.push(`${source} from ${fromPlugin ? 'plugin' : 'core'}`);
          const known = fromPlugin ? own : core;
          return known.includes(source) ? { id: `${fromPlugin ? root : '/core'}/node_modules/${source}/index.js` } : null;
        },
      },
    };
  }
  const resolver = () =>
    buildTimePlugins([`${root}/src/register.ts`]).resolveId as unknown as (
      this: unknown, s: string, i: string, o: object,
    ) => Promise<{ id: string } | null>;

  it('come from core when core has them, so there is one copy of React', async () => {
    const { ctx, warnings } = context(['react'], ['react']);
    await expect(resolver().call(ctx, 'react', pluginFile, {})).resolves.toEqual({ id: '/core/node_modules/react/index.js' });
    expect(warnings).toEqual([]);
  });

  it('come from the plugin’s own node_modules when core does not have them, without a warning', async () => {
    const { ctx, warnings, asked } = context(['react'], ['tesseract.js']);
    await expect(resolver().call(ctx, 'tesseract.js', pluginFile, {})).resolves.toEqual({
      id: `${root}/node_modules/tesseract.js/index.js`,
    });
    expect(asked).toEqual(['tesseract.js from core', 'tesseract.js from plugin']);
    expect(warnings).toEqual([]);
  });

  it('warn when neither has them', async () => {
    const { ctx, warnings } = context([], []);
    await expect(resolver().call(ctx, 'left-pad', pluginFile, {})).resolves.toBeNull();
    expect(warnings[0]).toContain('"left-pad"');
  });
});

describe('packages a build-time plugin brings', () => {
  // An entry at the folder's top, so the plugin's root (no package.json in
  // this fake tree) is the folder and its node_modules sit inside it.
  const root = '/work/OD-Scribe';
  const dependencyFile = `${root}/node_modules/react-dropzone/dist/index.js`;
  function context(core: string[]) {
    const asked: string[] = [];
    return {
      asked,
      ctx: {
        warn: () => undefined,
        resolve: async (source: string, importer: string) => {
          asked.push(`${source} from ${importer.startsWith(root) ? 'plugin' : 'core'}`);
          return !importer.startsWith(root) && core.includes(source) ? { id: `/core/node_modules/${source}/index.js` } : null;
        },
      },
    };
  }
  const resolver = () =>
    buildTimePlugins([`${root}/register.ts`]).resolveId as unknown as (
      this: unknown, s: string, i: string, o: object,
    ) => Promise<{ id: string } | null>;

  it('use core’s React and ProseMirror, not the peer copies npm put beside them', async () => {
    const { ctx } = context(['react', '@tiptap/pm/state']);
    await expect(resolver().call(ctx, 'react', dependencyFile, {})).resolves.toEqual({ id: '/core/node_modules/react/index.js' });
    await expect(resolver().call(ctx, '@tiptap/pm/state', dependencyFile, {})).resolves.toEqual({
      id: '/core/node_modules/@tiptap/pm/state/index.js',
    });
  });

  it('resolve everything else as npm installed it', async () => {
    const { ctx, asked } = context(['attr-accept']);
    await expect(resolver().call(ctx, 'attr-accept', dependencyFile, {})).resolves.toBeNull();
    await expect(resolver().call(ctx, './utils.js', dependencyFile, {})).resolves.toBeNull();
    expect(asked).toEqual([]);
  });

  it('fall back to their own copy of a shared package core does not have', async () => {
    const { ctx } = context([]);
    await expect(resolver().call(ctx, '@tiptap/extension-table', dependencyFile, {})).resolves.toBeNull();
  });

  it('know which packages must be shared', () => {
    for (const name of ['react', 'react-dom/client', 'react/jsx-runtime', '@tiptap/pm/state', '@tiptap/react', 'prosemirror-view', 'i18next', 'react-i18next', 'yjs', 'react-router-dom']) {
      expect(isSharedSingleton(name), name).toBe(true);
    }
    for (const name of ['react-dropzone', 'reactive', 'tesseract.js', 'i18next-http-backend', '@tiptapx/thing']) {
      expect(isSharedSingleton(name), name).toBe(false);
    }
  });
});
