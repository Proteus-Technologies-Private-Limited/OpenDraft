/**
 * Build-time plugins: compile plugins that live in other repositories into
 * this build of the app — web, desktop and mobile alike.
 *
 * Set OPENDRAFT_PLUGINS to one or more plugin entry modules (separated by the
 * platform's path delimiter, `:` on macOS/Linux and `;` on Windows; absolute,
 * or relative to frontend/). Each entry registers its plugin with
 * `pluginRegistry.register()` when imported. main.tsx imports them all, first,
 * through the `virtual:opendraft-plugins` module, so every plugin is in the
 * registry before the app renders:
 *
 *   OPENDRAFT_PLUGINS=../../OD-Sidekick/src/register.ts npm run build
 *   OPENDRAFT_PLUGINS=$PWD/../OD-Sidekick/src/register.ts frontend/node_modules/.bin/tauri build
 *
 * Unset — every normal build — the virtual module is empty and the app is
 * exactly as before.
 *
 * The plugin's code is compiled in, never fetched at run time, so it is part
 * of the reviewed binary (App Store guideline 2.5.2 forbids downloading code).
 *
 * A plugin imports `@core/…` for core's modules, and its package imports
 * (`react`, `@tiptap/pm/state`, `react-i18next` …) are resolved from this
 * app's node_modules, as if core had imported them: one copy of React and of
 * ProseMirror in the bundle, whatever the plugin's own folder holds. A package
 * the app does not have is taken from the plugin's own node_modules, so a
 * plugin can bring dependencies of its own (run `npm ci` in its folder first).
 * When one of those dependencies imports a package that must be shared
 * (`isSharedSingleton`: React, TipTap/ProseMirror, i18next, the router, Yjs),
 * core's copy is used for that too.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizePath, type Plugin } from 'vite';

const FRONTEND = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(FRONTEND, 'src');
const VIRTUAL_ID = 'virtual:opendraft-plugins';
const RESOLVED_VIRTUAL_ID = '\0' + VIRTUAL_ID;

/** The plugin entry files OPENDRAFT_PLUGINS names, checked to exist. */
export function buildTimePluginEntries(value = process.env.OPENDRAFT_PLUGINS): string[] {
  const entries = (value ?? '')
    .split(path.delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => path.resolve(FRONTEND, entry));
  const missing = entries.filter((entry) => !fs.existsSync(entry));
  if (missing.length) {
    throw new Error(`OPENDRAFT_PLUGINS names a plugin entry that does not exist: ${missing.join(', ')}`);
  }
  return entries;
}

/** The folder a plugin lives in: the nearest one above its entry with a package.json. */
function pluginRoot(entry: string): string {
  let dir = path.dirname(entry);
  while (dir !== path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
    dir = path.dirname(dir);
  }
  return path.dirname(entry);
}

function isBareImport(source: string): boolean {
  return !/^(\.|\/|\\|\0|[a-zA-Z]:|virtual:|node:)/.test(source) && !source.startsWith('@core/');
}

/**
 * A test for "is this module one of the plugins' own files (not one of their
 * node_modules)?".
 *
 * Vite's module ids always use `/`, but `path.resolve` gives `\` on Windows,
 * so both sides go through Vite's `normalizePath` (`normalize`, swappable for
 * tests) and are compared with `/`.
 */
export function pluginFileMatcher(
  roots: string[],
  normalize: (p: string) => string = normalizePath,
  { dependencies = false }: { dependencies?: boolean } = {},
): (file: string) => boolean {
  const prefixes = roots.map((root) => normalize(root).replace(/\/+$/, '') + '/');
  return (file: string) => {
    const id = normalize(file);
    if (!prefixes.some((prefix) => id.startsWith(prefix))) return false;
    return dependencies ? id.includes('/node_modules/') : !id.includes('/node_modules/');
  };
}

/**
 * Packages that only work when the whole app shares one copy: two Reacts give
 * "Invalid hook call", two ProseMirrors "Adding different instances of a keyed
 * plugin", and two i18nexts, routers or Yjs miss each other's state.
 *
 * A plugin's own files already get every package from core first. This list
 * is for the packages a plugin brings: npm 7+ installs their peer dependencies
 * (react for react-dropzone, @tiptap/pm for a TipTap extension) into the
 * plugin's node_modules, and without it those imports would find that copy.
 */
const SHARED_SINGLETON = /^(?:react|react-dom|react-i18next|i18next|react-router|react-router-dom|yjs|y-prosemirror|@tiptap\/[^/]+|prosemirror-[^/]+)(?:\/|$)/;

export function isSharedSingleton(source: string): boolean {
  return SHARED_SINGLETON.test(source);
}

export function buildTimePlugins(entries = buildTimePluginEntries()): Plugin {
  const roots = [...new Set(entries.map(pluginRoot))].filter((root) => !FRONTEND.startsWith(root + path.sep) && root !== FRONTEND);
  const inPlugin = pluginFileMatcher(roots);
  const inPluginDependency = pluginFileMatcher(roots, normalizePath, { dependencies: true });
  const coreImporter = path.join(SRC, 'main.tsx');

  return {
    name: 'opendraft:build-time-plugins',
    enforce: 'pre',
    config() {
      if (!entries.length) return;
      // Plugin folders sit outside frontend/; the dev server may serve them.
      return { server: { fs: { allow: [FRONTEND, ...roots] } } };
    },
    configResolved(config) {
      if (entries.length) {
        config.logger.info(`OpenDraft: building with ${entries.length} plugin${entries.length === 1 ? '' : 's'}: ${entries.join(', ')}`);
      }
    },
    async resolveId(source, importer, options) {
      if (source === VIRTUAL_ID) return RESOLVED_VIRTUAL_ID;
      if (!importer || !entries.length) return null;
      const from = importer.split('?')[0];
      if (inPluginDependency(from)) {
        // A package the plugin brought: only the shared singletons are moved
        // to core's copy, and only when core has that package. Everything
        // else resolves as npm installed it, so the package keeps the versions
        // of its other dependencies it was built against.
        if (!isBareImport(source) || !isSharedSingleton(source)) return null;
        return this.resolve(source, coreImporter, { ...options, skipSelf: true });
      }
      if (!inPlugin(from)) return null;
      if (source.startsWith('@core/')) {
        return this.resolve(path.join(SRC, source.slice('@core/'.length)), importer, { ...options, skipSelf: true });
      }
      if (!isBareImport(source)) return null;
      const resolved = await this.resolve(source, coreImporter, { ...options, skipSelf: true });
      if (resolved) return resolved;
      // A package core does not have (a plugin's own OCR engine, say) comes
      // from the plugin's own node_modules. Packages core does have never get
      // here, so React, ProseMirror and i18next still exist only once.
      const own = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (!own) {
        this.warn(`"${source}", imported by the plugin file ${from}, is installed neither in OpenDraft nor in the plugin's own node_modules.`);
      }
      return own;
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_ID) return null;
      if (!entries.length) return '// No build-time plugins (OPENDRAFT_PLUGINS is not set).\nexport {};\n';
      return `${entries.map((entry) => `import ${JSON.stringify(normalizePath(entry))};`).join('\n')}\nexport {};\n`;
    },
  };
}
