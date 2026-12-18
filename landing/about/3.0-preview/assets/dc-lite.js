/*
 * dc-lite.js: a small, standalone player for the OpenDraft 3.0 UX mockups.
 *
 * The mockups were drawn as "design component" files: an HTML template with
 * {{ holes }}, <sc-if>, <sc-for> and <dc-import>, plus a small logic class
 * (class Component extends DCLogic { renderVals() { ... } }). This file turns
 * one of those files into a live Preact component, so the mockups run on a
 * plain web page with no editor around them.
 *
 * Needs window.preact (preact.min.js, MIT) loaded first, and the mockup
 * sources registered with DCLite.register(name, sourceText).
 */
(function () {
  'use strict';
  var P = window.preact;
  if (!P) throw new Error('dc-lite needs preact');
  var h = P.h, Fragment = P.Fragment;

  var sources = {};   // name -> source text of Name.dc.html
  var compiled = {};  // name -> { tpl, Cls, defaults }
  var headDone = {};  // name -> true once its <helmet> went into <head>

  var HOLE = /\{\{\s*([^}]*?)\s*\}\}/g;
  var WHOLE = /^\s*\{\{\s*([^}]*?)\s*\}\}\s*$/;

  function lookup(path, scope) {
    if (path === 'true') return true;
    if (path === 'false') return false;
    if (path === 'null') return null;
    if (path === 'undefined' || path === '') return undefined;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    var m = /^(['"])(.*)\1$/.exec(path);
    if (m) return m[2];
    var parts = path.split('.');
    var head = parts[0];
    var v;
    for (var i = scope.length - 1; i >= 0; i--) {
      var s = scope[i];
      if (s != null && Object.prototype.hasOwnProperty.call(s, head)) { v = s[head]; break; }
      if (i === 0 && s != null) v = s[head];
    }
    for (var j = 1; j < parts.length; j++) {
      if (v == null) return undefined;
      v = v[parts[j]];
    }
    return v;
  }

  function asText(v) {
    if (v == null || v === true || v === false) return '';
    return String(v);
  }

  function interp(str, scope) {
    return str.replace(HOLE, function (_, p) { return asText(lookup(p, scope)); });
  }

  function camel(name) {
    return name.replace(/-([a-z])/g, function (_, c) { return c.toUpperCase(); });
  }

  // ---- template: parsed once, kept as a light tree -------------------------

  function toTpl(node) {
    if (node.nodeType === 3) {
      var t = node.nodeValue;
      if (t.indexOf('{{') < 0) return { k: 't', text: t };
      var w = WHOLE.exec(t);
      return w ? { k: 'h', path: w[1] } : { k: 'i', text: t };
    }
    if (node.nodeType !== 1) return null;
    var tag = node.localName;
    var attrs = [];
    for (var i = 0; i < node.attributes.length; i++) {
      var a = node.attributes[i];
      if (a.name.indexOf('hint-') === 0) continue;
      var wm = WHOLE.exec(a.value);
      attrs.push({ name: a.name, raw: !!wm, path: wm ? wm[1] : null, value: a.value, holes: !wm && a.value.indexOf('{{') >= 0 });
    }
    var kids = [];
    var src = tag === 'template' ? node.content : node;
    for (var c = src.firstChild; c; c = c.nextSibling) {
      var k = toTpl(c);
      if (k) kids.push(k);
    }
    return { k: 'e', tag: tag, svg: node.namespaceURI === 'http://www.w3.org/2000/svg', attrs: attrs, kids: kids };
  }

  function attrVal(a, scope) {
    if (a.raw) return lookup(a.path, scope);
    if (a.holes) return interp(a.value, scope);
    return a.value;
  }

  function buildKids(kids, scope, out) {
    for (var i = 0; i < kids.length; i++) {
      var r = build(kids[i], scope);
      if (r == null) continue;
      if (Array.isArray(r)) { for (var j = 0; j < r.length; j++) out.push(r[j]); } else out.push(r);
    }
    return out;
  }

  var TEXTY = { text: 1, search: 1, email: 1, url: 1, tel: 1, password: 1, number: 1, range: 1, '': 1 };

  function build(t, scope) {
    if (t.k === 't') return t.text;
    if (t.k === 'i') return interp(t.text, scope);
    if (t.k === 'h') return asText(lookup(t.path, scope));
    var tag = t.tag;
    var i, a;
    if (tag === 'sc-if') {
      var cond;
      for (i = 0; i < t.attrs.length; i++) if (t.attrs[i].name === 'value') cond = attrVal(t.attrs[i], scope);
      return cond ? buildKids(t.kids, scope, []) : null;
    }
    if (tag === 'sc-for') {
      var list = [], as = 'item';
      for (i = 0; i < t.attrs.length; i++) {
        a = t.attrs[i];
        if (a.name === 'list') list = attrVal(a, scope) || [];
        else if (a.name === 'as') as = a.value;
      }
      var out = [];
      for (var n = 0; n < list.length; n++) {
        var frame = { $index: n };
        frame[as] = list[n];
        buildKids(t.kids, scope.concat([frame]), out);
      }
      return out;
    }
    if (tag === 'dc-import') {
      var props = {}, nm = null;
      for (i = 0; i < t.attrs.length; i++) {
        a = t.attrs[i];
        if (a.name === 'name') nm = a.value;
        else props[camel(a.name)] = attrVal(a, scope);
      }
      return h(component(nm), props);
    }
    if (tag === 'helmet') return null;
    var p = {};
    var isInput = tag === 'input' || tag === 'textarea';
    var type = '';
    for (i = 0; i < t.attrs.length; i++) if (t.attrs[i].name === 'type') type = String(attrVal(t.attrs[i], scope) || '').toLowerCase();
    for (i = 0; i < t.attrs.length; i++) {
      a = t.attrs[i];
      var name = a.name;
      var v = attrVal(a, scope);
      if (name.length > 2 && name[0] === 'o' && name[1] === 'n') {
        if (typeof v !== 'function') continue;
        // React's onChange fires on every keystroke for text fields and sliders.
        if (name === 'onchange' && (tag === 'textarea' || (tag === 'input' && TEXTY[type]))) name = 'oninput';
        p[name] = v;
        continue;
      }
      if (name === 'value' && isInput && !a.raw && !a.holes) { p.defaultValue = v; continue; }
      if (name === 'classname') name = 'class';
      if (name === 'htmlfor') name = 'for';
      if (v === false || v == null) continue;
      p[name] = v;
    }
    var kids = buildKids(t.kids, scope, []);
    if (tag === 'textarea' && kids.length && p.value === undefined && p.defaultValue === undefined) {
      p.defaultValue = kids.join('');
      kids = [];
    }
    return h(tag, p, kids.length ? kids : undefined);
  }

  // ---- one file -> one component ------------------------------------------

  function addHelmet(name, helmet) {
    if (headDone[name] || !helmet) return;
    headDone[name] = true;
    var nodes = Array.prototype.slice.call(helmet.childNodes);
    nodes.forEach(function (n) {
      if (n.nodeType !== 1) return;
      var copy;
      if (n.localName === 'style') {
        copy = document.createElement('style');
        copy.textContent = n.textContent;
      } else if (n.localName === 'link') {
        var href = n.getAttribute('href') || '';
        if (document.querySelector('link[href="' + href.replace(/"/g, '\\"') + '"]')) return;
        copy = document.createElement('link');
        for (var i = 0; i < n.attributes.length; i++) copy.setAttribute(n.attributes[i].name, n.attributes[i].value);
      } else return;
      copy.setAttribute('data-dc', name);
      document.head.appendChild(copy);
    });
  }

  function compile(name) {
    if (compiled[name]) return compiled[name];
    var text = sources[name];
    if (text == null) throw new Error('No mockup file named ' + name);
    var doc = new DOMParser().parseFromString(text, 'text/html');
    var xdc = doc.querySelector('x-dc');
    var helmet = xdc.querySelector('helmet');
    var kids = [];
    for (var c = xdc.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 1 && c.localName === 'helmet') continue;
      var k = toTpl(c);
      if (k) kids.push(k);
    }
    var tpl = { k: 'e', tag: '#root', kids: kids };
    var scriptEl = doc.querySelector('script[data-dc-script]');
    var defaults = {};
    try {
      var decl = JSON.parse((scriptEl && scriptEl.getAttribute('data-props')) || '{}');
      Object.keys(decl).forEach(function (key) {
        if (key.charAt(0) !== '$' && decl[key] && 'default' in decl[key]) defaults[key] = decl[key]['default'];
      });
    } catch (e) { /* no tweaks */ }

    var Base = function (props) { DCLogic.call(this, props); };
    Base.prototype = Object.create(DCLogic.prototype);
    Base.prototype.constructor = Base;
    Base.prototype.__name = name;
    Base.prototype.__tpl = tpl;
    Base.prototype.__helmet = helmet;
    var logic = scriptEl ? scriptEl.textContent : 'class Component extends DCLogic {}';
    var Cls = new Function('DCLogic', '"use strict";\n' + logic + '\n;return Component;')(classOf(Base));
    compiled[name] = { tpl: tpl, Cls: Cls, defaults: defaults };
    return compiled[name];
  }

  // A real ES class that extends Base, so "class Component extends DCLogic"
  // and its super(props) calls work.
  function classOf(Base) {
    return new Function('Base', 'return class extends Base {};')(Base);
  }

  function DCLogic(props) {
    P.Component.call(this, props);
    this.state = this.state || {};
  }
  DCLogic.prototype = Object.create(P.Component.prototype);
  DCLogic.prototype.constructor = DCLogic;
  DCLogic.prototype.renderVals = function () { return {}; };
  DCLogic.prototype.render = function () {
    addHelmet(this.__name, this.__helmet);
    var vals = this.renderVals() || {};
    var kids = buildKids(this.__tpl.kids, [vals], []);
    return h(Fragment, null, kids);
  };

  function component(name) {
    return compile(name).Cls;
  }

  window.DCLite = {
    register: function (name, text) { sources[name] = text; },
    defaults: function (name) { return Object.assign({}, compile(name).defaults); },
    mount: function (name, el, props) {
      var c = compile(name);
      P.render(h(c.Cls, Object.assign({}, c.defaults, props || {})), el);
    }
  };
})();
