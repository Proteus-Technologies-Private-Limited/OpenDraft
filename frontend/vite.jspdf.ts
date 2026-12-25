import type { Plugin } from 'vite'

/**
 * jsPDF without the two libraries OpenDraft never reaches.
 *
 * jsPDF loads html2canvas for `doc.html()` and canvg for `addSvgAsImage()`.
 * Nothing here calls either: every page is drawn line by line. Vite cannot
 * know that, so it put both in the app, about 350 KB no one could load.
 *
 * Only jsPDF's own imports are replaced. An add-on that imports html2canvas
 * itself still gets the real one. To start using `doc.html()` or
 * `addSvgAsImage()`, take its library out of EXTRAS.
 */
const EXTRAS = new Set(['html2canvas', 'canvg'])
const STUB = '\0jspdf-extra:'

export function jspdfWithoutExtras(): Plugin {
  return {
    name: 'opendraft:jspdf-without-extras',
    enforce: 'pre',
    apply: 'build',
    resolveId(source, importer) {
      if (!EXTRAS.has(source) || !importer) return null
      return /[\\/]node_modules[\\/]jspdf[\\/]/.test(importer) ? STUB + source : null
    },
    load(id) {
      if (!id.startsWith(STUB)) return null
      const message = `${id.slice(STUB.length)} is not part of this build (frontend/vite.jspdf.ts)`
      // Throws while loading, so jsPDF's promise rejects with the reason.
      return `throw new Error(${JSON.stringify(message)});\nexport default undefined;\n`
    },
  }
}
