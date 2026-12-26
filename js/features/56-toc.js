/* Table of contents: built from H1–H6, kept in sync, clickable in editor and PDF.
   Each row is its own block so auto pagination can flow a long list across pages. */
(function () {
  var ROWS = '#editorArea .page-content > .sc-toc';
  var HEADS = 'h1,h2,h3,h4,h5,h6';
  var lastRange = null, timer = null;

  function pages() { return [].slice.call(document.querySelectorAll('#editorArea .page-content')); }
  function uid() { return 'h' + Math.random().toString(36).slice(2, 9); }

  function collect() {
    var out = [], seen = {};
    pages().forEach(function (pc, i) {
      pc.querySelectorAll(HEADS).forEach(function (h) {
        var text = h.textContent.replace(/\s+/g, ' ').trim();
        if (!text) return;
        /* copied or split headings can share an id */
        if (!h.dataset.tocId || seen[h.dataset.tocId]) h.dataset.tocId = uid();
        seen[h.dataset.tocId] = 1;
        out.push({ id: h.dataset.tocId, level: +h.tagName[1], text: text, page: i + 1 });
      });
    });
    return out;
  }

  function el(tag, css, text) {
    var n = document.createElement(tag);
    n.style.cssText = css;
    if (text != null) n.textContent = text;
    return n;
  }

  function makeRow(e, min) {
    var p = el('p', 'margin:0;padding:2px 0 2px ' + (e.level - min) * 18 + 'px');
    p.className = 'sc-toc';
    p.contentEditable = 'false';
    var a = el('a', 'display:flex;align-items:baseline;gap:6px;color:inherit;text-decoration:none;cursor:pointer');
    a.href = '#toc-' + e.id;
    a.dataset.tocTarget = e.id;
    a.dataset.tocPage = e.page;
    a.appendChild(el('span', 'min-width:0', e.text));
    a.appendChild(el('span', 'flex:1;min-width:16px;border-bottom:1px dotted currentColor;opacity:.5'));
    a.appendChild(el('span', '', String(e.page)));
    p.appendChild(a);
    return p;
  }

  function titleRow() {
    var p = el('p', 'margin:0 0 6px;font-size:18pt;font-weight:700', 'Contents');
    p.className = 'sc-toc';
    p.dataset.tocTitle = '1';
    return p;
  }

  function signature(list) { return JSON.stringify(list.map(function (e) { return [e.id, e.level, e.text, e.page]; })); }

  function currentSignature() {
    return JSON.stringify([].map.call(document.querySelectorAll(ROWS + ' a[data-toc-target]'), function (a) {
      return [a.dataset.tocTarget, +a.dataset.tocLevel, a.firstChild.textContent, +a.dataset.tocPage];
    }));
  }

  function build(list) {
    var min = Math.min.apply(null, list.map(function (e) { return e.level; }));
    return list.map(function (e) {
      var row = makeRow(e, min);
      row.firstChild.dataset.tocLevel = e.level;
      return row;
    });
  }

  function reflow(pc) { if (typeof autoPaginate === 'function') autoPaginate(pc); }

  function sync() {
    /* a few passes: a longer list can push headings to later pages */
    for (var pass = 0; pass < 3; pass++) {
      var old = [].slice.call(document.querySelectorAll(ROWS + ':not([data-toc-title])'));
      if (!old.length) return;
      var list = collect();
      if (!list.length || signature(list) === currentSignature()) return;
      var first = old[0], host = first.parentNode;
      build(list).forEach(function (r) { host.insertBefore(r, first); });
      old.forEach(function (r) { r.remove(); });
      reflow(host);
    }
  }

  window.insertTOC = function () {
    var say = function (m, t) { if (typeof showToast === 'function') showToast(m, t); };
    if (document.querySelector(ROWS)) { sync(); say('Table of contents updated', 'success'); return; }
    var list = collect();
    if (!list.length) { say('Add a heading (H1–H6) first', 'error'); return; }
    var all = pages(), host = all[0], before = host && host.firstChild;
    if (lastRange) {
      var n = lastRange.startContainer;
      var pc = all.filter(function (p) { return p.contains(n); })[0];
      if (pc) {
        host = pc;
        if (n === pc) before = pc.childNodes[lastRange.startOffset] || null;
        else { while (n.parentNode !== pc) n = n.parentNode; before = n.nextSibling; }
      }
    }
    if (!host) return;
    [titleRow()].concat(build(list)).forEach(function (r) { host.insertBefore(r, before); });
    var tail = el('p', ''); tail.appendChild(document.createElement('br'));
    host.insertBefore(tail, before);
    reflow(host);
    sync();
  };

  document.addEventListener('selectionchange', function () {
    var s = window.getSelection();
    if (!s.rangeCount) return;
    var n = s.anchorNode, e = n && (n.nodeType === 1 ? n : n.parentElement);
    if (e && e.closest('#editorArea .page-content')) lastRange = s.getRangeAt(0).cloneRange();
  });

  document.addEventListener('click', function (ev) {
    var a = ev.target.closest && ev.target.closest('a[data-toc-target]');
    if (!a) return;
    ev.preventDefault();
    ev.stopPropagation();
    var h = document.querySelector('#editorArea [data-toc-id="' + a.dataset.tocTarget + '"]');
    if (h) h.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, true);

  function watch() {
    var area = document.getElementById('editorArea');
    if (!area) return;
    new MutationObserver(function () {
      clearTimeout(timer);
      timer = setTimeout(sync, 700);
    }).observe(area, { childList: true, characterData: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch);
  else watch();
})();
