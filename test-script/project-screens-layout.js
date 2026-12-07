// Layout check for the Projects list and an open project on phones, tablets
// and foldables. Evaluate it in the app's web view, e.g.
//   node test-script/android-webview-eval.mjs "$(cat test-script/project-screens-layout.js)" emulator-5560
//   python3 test-script/sim_webinspector.py --file test-script/project-screens-layout.js
// It reports: the viewport, whether the page scrolls sideways, every control
// of the project screens that runs off the screen, and any touch target
// smaller than 40px on a coarse pointer. An open page menu or sync panel is
// checked too, so open one first to test it.
(() => {
  try {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const coarse = matchMedia('(pointer: coarse)').matches;
    const SEL = [
      '.project-list-title-area', '.project-switch', '.project-switch-btn', '.split-btn',
      '.project-card', '.project-card-row > .more-btn', '.drag-grip',
      '.project-view-header', '.project-view-heading', '.project-view-header-actions',
      '.device-sync-chip', '.device-sync-popover', '.page-menu-trigger', '.page-menu-list',
      '.page-menu-item', '.project-scripts-toolbar', '.project-scripts-toolbar-end',
      '.script-item-actions > .more-btn', '.script-card-actions > .more-btn',
      '.script-actions-dropdown', '.item-color-row-swatches',
    ];
    const TAP = [
      '.project-switch-btn', '.split-btn > *', '.project-card-row > .more-btn', '.drag-grip',
      '.device-sync-chip', '.page-menu-trigger', '.page-menu-item',
      '.script-item-actions > .more-btn', '.script-card-actions > .more-btn',
      '.script-actions-dropdown button.dropdown-item', '.view-toggle-btn',
    ];
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
    };
    const name = (el) => el.className && typeof el.className === 'string'
      ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.')
      : el.tagName.toLowerCase();
    const offscreen = [];
    const counts = {};
    for (const sel of SEL) {
      const els = [...document.querySelectorAll(sel)].filter(visible);
      if (els.length) counts[sel] = els.length;
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.left < -1 || r.right > vw + 1) {
          offscreen.push({ sel, el: name(el), left: Math.round(r.left), right: Math.round(r.right), text: (el.textContent || '').trim().slice(0, 30) });
        }
      }
    }
    const small = [];
    if (coarse) {
      for (const sel of TAP) {
        for (const el of [...document.querySelectorAll(sel)].filter(visible)) {
          const r = el.getBoundingClientRect();
          if (r.height < 39.5 || r.width < 31.5) {
            small.push({ sel, w: Math.round(r.width), h: Math.round(r.height), text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24) });
          }
        }
      }
    }
    // Two controls of the header or toolbars drawn over each other.
    const overlaps = [];
    for (const box of ['.project-view-header', '.project-scripts-toolbar', '.project-list-header']) {
      const root = document.querySelector(box);
      if (!root) continue;
      const kids = [...root.querySelectorAll('button, select, h1, h2, .od-select')].filter(visible)
        .filter((el) => !el.closest('.page-menu-list, .device-sync-popover'));
      for (let i = 0; i < kids.length; i++) {
        for (let j = i + 1; j < kids.length; j++) {
          if (kids[i].contains(kids[j]) || kids[j].contains(kids[i])) continue;
          const a = kids[i].getBoundingClientRect();
          const b = kids[j].getBoundingClientRect();
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 2 && oy > 2) overlaps.push([box, name(kids[i]), name(kids[j])]);
        }
      }
    }
    return {
      vw, vh, coarse,
      screen: document.querySelector('.project-view') ? 'project' : document.querySelector('.project-list-page') ? 'list' : 'other',
      sideScroll: document.documentElement.scrollWidth > vw + 1,
      counts, offscreen, small: small.slice(0, 20), overlaps: overlaps.slice(0, 20),
    };
  } catch (e) {
    return { error: String(e && e.stack || e) };
  }
})()
