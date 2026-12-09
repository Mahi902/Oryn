
/* ═══════════════════════════════════════════════════════
   FORMAT PAINTER
   Click: copy the formatting at the caret/selection, then select text
   to paint it (one-shot). Double-click: stays on until Esc or a click
   on the button. Ctrl+Alt+C copies formatting, Ctrl+Alt+V pastes it
   onto the current selection.
   Copied: bold, italic, underline, strikethrough, font, size, text
   colour, highlight. Links, sub/superscript, paragraph styles and
   widgets (images, tables, banners, form fields) are left alone.
═══════════════════════════════════════════════════════ */
(function(){
  'use strict';
  var btn = document.getElementById('tbPainterBtn');
  var stored = null, armed = false, sticky = false, lastClick = 0, painting = false, touchTimer = null;

  function toast(m, t){ if (typeof showToast === 'function') showToast(m, t || 'info'); }
  function viewOnly(){ var c = document.body.classList; return c.contains('viewing-mode') || c.contains('sc-view-only'); }
  function inEditor(n){
    var ea = document.getElementById('editorArea'); if (!ea || !n) return false;
    return ea.contains(n.nodeType === 1 ? n : n.parentNode);
  }
  function editableOf(n){
    var el = n && (n.nodeType === 1 ? n : n.parentElement); if (!el) return null;
    el = el.closest('[contenteditable]');
    return (el && el.getAttribute('contenteditable') !== 'false') ? el : null;
  }
  function liveRange(){
    var s = window.getSelection();
    if (s && s.rangeCount) { var r = s.getRangeAt(0); if (inEditor(r.startContainer) && editableOf(r.startContainer)) return r; }
    return null;
  }

  /* ── colour helpers ── */
  function parseRGBA(c){
    var m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/.exec(c || '');
    return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
  }
  function toHex(c){
    var p = parseRGBA(c); if (!p) return null;
    function h(v){ return ('0' + v.toString(16)).slice(-2); }
    return '#' + h(p.r) + h(p.g) + h(p.b);
  }

  /* ── reading formatting ── */
  function firstTextEl(range){
    if (range.collapsed) { var n = range.startContainer; return n.nodeType === 3 ? n.parentElement : n; }
    var root = range.commonAncestorContainer;
    if (root.nodeType === 3) return root.parentElement;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function(t){ return (t.nodeValue.trim() && range.intersectsNode(t)) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT; }
    });
    var t = w.nextNode();
    return t ? t.parentElement : (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement);
  }
  function highlightOf(el, ed){
    for (var e = el; e && e !== ed; e = e.parentElement) {
      var p = parseRGBA(getComputedStyle(e).backgroundColor);
      if (p && p.a > 0.01) return toHex(getComputedStyle(e).backgroundColor);
    }
    return null;
  }
  function readFormat(range){
    var el = firstTextEl(range); if (!el) return null;
    var cs = getComputedStyle(el), ed = editableOf(el);
    function q(c){ try { return !!document.queryCommandState(c); } catch (e) { return false; } }
    return {
      bold: q('bold'), italic: q('italic'), underline: q('underline'), strikeThrough: q('strikeThrough'),
      family: cs.fontFamily, sizePx: parseFloat(cs.fontSize) || 16,
      color: toHex(cs.color), bg: highlightOf(el, ed)
    };
  }

  /* ── stripping existing inline formatting from the target ── */
  var UNWRAP = { B: 1, STRONG: 1, I: 1, EM: 1, U: 1, S: 1, STRIKE: 1, FONT: 1, MARK: 1, BIG: 1, SMALL: 1, INS: 1 };
  function protectedSel(){ return (typeof _SC_CLEAR_FMT_PROTECTED === 'string') ? _SC_CLEAR_FMT_PROTECTED : 'img,table,svg,canvas,[contenteditable]'; }
  // Returns how many wrappers were (or, in dry-run, would be) removed.
  function strip(node, dry){
    if (!node || node.nodeType !== 1) return 0;
    if (node.matches(protectedSel())) return 0;
    var n = 0, kids = Array.prototype.slice.call(node.childNodes);
    for (var i = 0; i < kids.length; i++) n += strip(kids[i], dry);
    var plainSpan = node.tagName === 'SPAN' && !node.className && !node.id &&
      !Array.prototype.some.call(node.attributes, function(a){ return a.name.indexOf('data-') === 0; });
    if (UNWRAP[node.tagName] || plainSpan) {
      n++;
      if (!dry && node.parentNode) {
        var par = node.parentNode;
        while (node.firstChild) par.insertBefore(node.firstChild, node);
        par.removeChild(node);
      }
    }
    return n;
  }

  /* ── painting ── */
  function curRange(fallback){
    var s = window.getSelection();
    return (s && s.rangeCount) ? s.getRangeAt(0).cloneRange() : fallback;
  }
  function selectNodes(first, last){
    try {
      var r = document.createRange(); r.setStartBefore(first); r.setEndAfter(last);
      var s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    } catch (e) {}
  }
  function applyStyle(range, prop, val){
    var touched = (typeof _applyStyleToRange === 'function') ? _applyStyleToRange(range, prop, val) : [];
    try { if (typeof syncSnippetStyle === 'function') syncSnippetStyle(range, prop, val); } catch (e) {}
    if (touched.length) selectNodes(touched[0], touched[touched.length - 1]);
    return touched;
  }
  function fmtCmd(cmd, val){
    if (typeof applyFormatCmd === 'function') applyFormatCmd(cmd, val); else document.execCommand(cmd, false, val);
  }
  function paint(range){
    if (!stored || painting) return;
    var ed = editableOf(range.startContainer); if (!ed) return;
    if (viewOnly()) { toast('Switch to Editing mode to paint formatting.', 'error'); disarm(); return; }
    painting = true;
    try {
      var sel = window.getSelection();
      // 1. remove the target's own inline formatting (only if there is any)
      var probe = range.cloneContents(), n = 0;
      Array.prototype.slice.call(probe.childNodes).forEach(function(c){ n += strip(c, true); });
      if (n) {
        var frag = range.extractContents();
        Array.prototype.slice.call(frag.childNodes).forEach(function(c){ strip(c, false); });
        var kids = Array.prototype.slice.call(frag.childNodes);
        range.insertNode(frag);
        if (kids.length) selectNodes(kids[0], kids[kids.length - 1]);
      }
      // 2. toggles: only flip what differs from the copied format
      ['bold', 'italic', 'underline', 'strikeThrough'].forEach(function(cmd){
        var now = false; try { now = !!document.queryCommandState(cmd); } catch (e) {}
        if (now !== !!stored[cmd]) fmtCmd(cmd);
      });
      // 3. font family and size (the editor's own span-based helpers)
      var r = curRange(range), el = firstTextEl(r), cs = el && getComputedStyle(el);
      if (cs && cs.fontFamily !== stored.family) { applyStyle(r, 'fontFamily', stored.family); r = curRange(range); el = firstTextEl(r); cs = el && getComputedStyle(el); }
      if (cs && Math.abs((parseFloat(cs.fontSize) || 0) - stored.sizePx) > 0.4) {
        applyStyle(r, 'fontSize', (Math.round(stored.sizePx * 0.75 * 2) / 2) + 'pt');
        r = curRange(range); el = firstTextEl(r); cs = el && getComputedStyle(el);
      }
      // 4. colours
      if (cs && stored.color && toHex(cs.color) !== stored.color) fmtCmd('foreColor', stored.color);
      if (stored.bg) {
        var r2 = curRange(range), el2 = firstTextEl(r2);
        if (el2 && highlightOf(el2, ed) !== stored.bg) fmtCmd('hiliteColor', stored.bg);
      }
      ed.dispatchEvent(new Event('input', { bubbles: true }));
      if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
    } catch (err) {
      console.error('[FormatPainter]', err);
      toast('Couldn’t paint that selection.', 'error');
    }
    setTimeout(function(){ painting = false; }, 60);
  }

  /* ── state ── */
  function syncUI(){
    document.body.classList.toggle('sc-fp-armed', armed);
    if (!btn) return;
    btn.classList.toggle('active', armed);
    btn.classList.toggle('sdp-locked', armed && sticky);
    btn.setAttribute('aria-pressed', armed ? 'true' : 'false');
  }
  function capture(){
    var r = liveRange();
    if (!r) { toast('Click in the text you want to copy formatting from first.', 'info'); return false; }
    stored = readFormat(r);
    return !!stored;
  }
  function arm(){
    if (viewOnly()) { toast('Switch to Editing mode to use Format Painter.', 'error'); return; }
    if (!capture()) return;
    armed = true; sticky = false; syncUI();
    toast('Format copied. Select text to paint it. Double-click the button to keep painting.', 'info');
  }
  function disarm(){ armed = false; sticky = false; syncUI(); if (touchTimer) { clearTimeout(touchTimer); touchTimer = null; } }

  function tryPaintSelection(){
    if (!armed) return;
    if (viewOnly()) { disarm(); return; }
    var r = liveRange(); if (!r || r.collapsed) return;
    paint(r.cloneRange());
    if (!sticky) disarm();
  }

  /* ── wiring ── */
  if (btn) {
    btn.addEventListener('click', function(){
      var now = Date.now();
      if (armed && now - lastClick < 400) {           // double-click: keep painting
        sticky = true; lastClick = 0; syncUI();
        toast('Format Painter is locked on. Press Esc or click the button to stop.', 'info');
        return;
      }
      lastClick = now;
      if (armed) { disarm(); return; }
      arm();
    });
  }
  // mouse: paint when the drag/double-click selection is released inside the editor
  document.addEventListener('mouseup', function(e){
    if (!armed || !e.target || !e.target.closest || !e.target.closest('#editorArea')) return;
    setTimeout(tryPaintSelection, 0);
  }, true);
  // touch: selection handles keep moving, so wait until it settles
  function settle(){ if (touchTimer) clearTimeout(touchTimer); touchTimer = setTimeout(function(){ touchTimer = null; tryPaintSelection(); }, 450); }
  document.addEventListener('touchend', function(e){
    if (!armed || !e.target || !e.target.closest || !e.target.closest('#editorArea')) return;
    settle();
  }, true);
  document.addEventListener('selectionchange', function(){ if (touchTimer) settle(); });

  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape' && armed) { disarm(); return; }
    if (e.ctrlKey && e.altKey && !e.shiftKey && !e.metaKey) {
      if (e.code === 'KeyC') { e.preventDefault(); if (capture()) toast('Format copied.', 'info'); }
      else if (e.code === 'KeyV') {
        e.preventDefault();
        if (!stored) { toast('Nothing copied yet. Press Ctrl+Alt+C on formatted text first.', 'info'); return; }
        var r = liveRange();
        if (!r || r.collapsed) { toast('Select the text to paint the format onto.', 'info'); return; }
        paint(r.cloneRange());
      }
    }
  }, true);

  window.SCFormatPainter = { arm: arm, disarm: disarm, isArmed: function(){ return armed; }, paintSelection: function(){ var r = liveRange(); if (r && !r.collapsed) paint(r.cloneRange()); } };
})();
