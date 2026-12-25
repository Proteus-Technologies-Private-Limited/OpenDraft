import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { jspdfWithoutExtras } from '../../vite.jspdf';

const plugin = jspdfWithoutExtras();
const resolve = plugin.resolveId as unknown as (source: string, importer?: string) => string | null;
const load = plugin.load as unknown as (id: string) => string | null;
const JSPDF = '/app/node_modules/jspdf/dist/jspdf.es.min.js';

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path) ? [path] : [];
  });
}

describe('jsPDF without html2canvas and canvg', () => {
  it("replaces jsPDF's own imports of them", () => {
    for (const name of ['html2canvas', 'canvg']) {
      const id = resolve(name, JSPDF);
      expect(id).toBeTruthy();
      expect(load(id!)).toContain(`${name} is not part of this build`);
    }
  });

  it('leaves everything else alone', () => {
    expect(resolve('dompurify', JSPDF)).toBeNull();
    expect(resolve('html2canvas', '/addons/Example/src/register.ts')).toBeNull();
    expect(load('/app/src/main.tsx')).toBeNull();
  });

  it('is safe because nothing calls the methods that need them', () => {
    const callers = sources(join(__dirname, '..'))
      .filter((path) => /\.addSvgAsImage\(|\b(?:doc|pdf|jsPDF)\.html\(/.test(readFileSync(path, 'utf8')));
    expect(callers).toEqual([]);
  });
});
