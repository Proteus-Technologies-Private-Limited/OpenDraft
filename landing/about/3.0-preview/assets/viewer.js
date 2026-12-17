/*
 * Shows one mockup on the page and keeps it sized to the window.
 * <main id="stage" data-board="Main" data-w="1440" data-h="900" data-fit="both|width|phone">
 */
(function () {
  'use strict';
  var stage = document.getElementById('stage');
  var board = document.getElementById('board');
  var name = stage.getAttribute('data-board');
  var W = +stage.getAttribute('data-w');
  var H = +stage.getAttribute('data-h');
  var fit = stage.getAttribute('data-fit') || 'width';
  var props = {};

  function bar() { var b = document.querySelector('.mk-bar'); return b ? b.offsetHeight : 0; }

  // A link can pick a choice in the top bar, as in desktop/?frame=mac
  var query = new URLSearchParams(location.search);
  query.forEach(function (value, key) {
    var pick = document.querySelector('input[type="radio"][data-prop="' + key.replace(/[^\w-]/g, '') + '"][value="' + value.replace(/[^\w-]/g, '') + '"]');
    if (pick) pick.checked = true;
  });

  // Turns the controls in the top bar into props on the mockup.
  Array.prototype.forEach.call(document.querySelectorAll('[data-prop]'), function (el) {
    var key = el.getAttribute('data-prop');
    var read = function () {
      if (el.type === 'checkbox') props[key] = el.checked;
      else if (el.checked !== false) props[key] = el.value;
    };
    if (el.type === 'radio' && !el.checked) { /* only the checked one counts */ } else read();
    el.addEventListener('change', function () { read(); mount(); });
  });

  function mount() { DCLite.mount(name, board, props); }

  function sizeBoard() {
    var vw = document.documentElement.clientWidth;
    var vh = window.innerHeight - bar();
    var pad = vw < 600 ? 8 : 16;
    var aw = vw - pad * 2;
    var ah = vh - pad * 2;
    if (fit === 'phone') return sizePhone(vw, aw, ah, pad);
    // Real size where the window is wide enough. The page scrolls rather
    // than shrinking the mockup to the window's height, and on a small
    // screen it stops shrinking at half size and scrolls sideways instead.
    var s = Math.min(1, aw / W);
    if (fit === 'both') s = Math.max(s, 0.5);
    s = Math.max(s, 0.2);
    stage.classList.remove('mk-stack');
    board.style.transform = 'scale(' + s + ')';
    board.style.width = W + 'px';
    board.style.height = H + 'px';
    stage.style.setProperty('--bw', Math.round(W * s) + 'px');
    stage.style.setProperty('--bh', Math.round(H * s) + 'px');
  }

  // The phone prototype: side by side when it fits well enough, otherwise the
  // phone on top, sized to the screen, and the notes and device list under it.
  function sizePhone(vw, aw, ah, pad) {
    var s = Math.min(1, aw / W);
    if (s >= 0.8) {
      stage.classList.remove('mk-stack', 'mk-full');
      board.style.transform = 'scale(' + s + ')';
      board.style.width = W + 'px';
      board.style.height = H + 'px';
      stage.style.setProperty('--bw', Math.round(W * s) + 'px');
      stage.style.setProperty('--bh', Math.round(H * s) + 'px');
      return;
    }
    stage.classList.add('mk-stack');
    board.style.transform = '';
    board.style.width = '';
    board.style.height = '';
    stage.style.removeProperty('--bw');
    stage.style.removeProperty('--bh');
    var area = board.querySelector(':scope > div > div:nth-child(2)');
    var dev = area && area.firstElementChild;
    if (!dev) return;
    var fw = dev.offsetWidth + 24;   // the frame's ring sits outside it
    // On a phone the mockup's screen fills the width, at about real size, and
    // the page scrolls for the rest. Elsewhere the frame fits the width.
    var full = vw < 480 && dev.offsetWidth <= 440;
    stage.classList.toggle('mk-full', full);
    var ds = full ? Math.min(1, vw / dev.offsetWidth) : Math.min(1, (aw - 8) / fw);
    ds = Math.max(ds, 0.3);
    stage.style.setProperty('--ds', ds.toFixed(4));
    stage.style.setProperty('--fw', dev.offsetWidth);
    stage.style.setProperty('--fh', dev.offsetHeight);
  }

  mount();
  sizeBoard();
  window.addEventListener('resize', sizeBoard);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(sizeBoard);
  if (fit === 'phone' && window.MutationObserver) {
    // A new device puts a new frame in place: measure it again.
    var area = board.querySelector(':scope > div > div:nth-child(2)');
    if (area) {
      new MutationObserver(function () { if (stage.classList.contains('mk-stack')) sizeBoard(); })
        .observe(area, { childList: true });
    }
  }
})();
