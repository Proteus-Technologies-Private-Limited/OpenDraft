/**
 * Act-scene-page numbers for the `{act-scene-page}` header field: II-1-51 is
 * page 51, in the first scene of Act II — how stage plays number their pages.
 *
 * Acts count New Act elements; scenes count Scene Headings and start again at
 * each act. A page takes the act and scene in effect at its top, including the
 * headings that open it, so a page starting with ACT II and its first scene
 * reads II-1. A part the script does not have is left out: 51 before any act
 * or scene, II-51 on an act's page before its first scene.
 */

import { roman } from './actStructure';
import { isNonPrintingType } from './nonPrinting';

export const ACT_SCENE_PAGE_FIELD = '{act-scene-page}';

export interface ActScene {
  /** 1-based act, or 0 before the first act. */
  act: number;
  /** 1-based scene within the act, or 0 before its first scene. */
  scene: number;
}

/**
 * The act and scene at the top of each script page.
 *
 * `pageOf(i)` is the script page (1-based) the top-level node at index `i`
 * starts on, or 0 for the title page. Pages must not decrease along the
 * document. Returns one entry per page, index 0 for page 1.
 */
export function actScenesByPage(
  nodes: readonly { type?: string }[],
  pageOf: (index: number) => number,
  pageCount: number,
): ActScene[] {
  const out: ActScene[] = [];
  let act = 0;
  let scene = 0;
  const step = (type: string) => {
    if (type === 'newAct') { act++; scene = 0; } else if (type === 'sceneHeading') scene++;
  };
  let i = 0;
  for (let page = 1; page <= pageCount; page++) {
    while (i < nodes.length && pageOf(i) < page) step(nodes[i++].type ?? '');
    // The headings that open this page count towards it.
    while (i < nodes.length && pageOf(i) === page) {
      const id = nodes[i].type ?? '';
      if (id !== 'newAct' && id !== 'sceneHeading' && !isNonPrintingType(id)) break;
      step(id);
      i++;
    }
    out.push({ act, scene });
  }
  return out;
}

/** "II-1-51", leaving out an act or scene the page does not have. */
export function formatActScenePage(position: ActScene | null | undefined, page: number | string): string {
  const parts: string[] = [];
  if (position?.act) parts.push(roman(position.act));
  if (position?.scene) parts.push(String(position.scene));
  parts.push(String(page));
  return parts.join('-');
}

/** True when a header or footer prints `{act-scene-page}`. */
export function usesActScenePage(layout: {
  headerContent?: { left: string; center: string; right: string };
  footerContent?: { left: string; center: string; right: string };
} | undefined): boolean {
  const slots = [layout?.headerContent, layout?.footerContent]
    .flatMap((c) => (c ? [c.left, c.center, c.right] : []));
  return slots.some((text) => text?.toLowerCase().includes(ACT_SCENE_PAGE_FIELD));
}

/**
 * The script page each top-level node starts on, from the editor's page
 * breaks. Nodes above the first break are on the title page when that break
 * is the title page's, and on page 1 otherwise.
 */
export function pageOfFromBreaks(
  breaks: readonly { nodeIndex: number; pageNumber: number; isTitlePage: boolean }[],
): (index: number) => number {
  const before = breaks[0]?.isTitlePage ? 0 : 1;
  return (index) => {
    let page = before;
    for (const b of breaks) {
      if (b.nodeIndex > index) break;
      page = b.pageNumber;
    }
    return page;
  };
}
