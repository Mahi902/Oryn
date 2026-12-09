
/* ═══════════════════════════════════════════════════════
   MAGIC TYPING — handwrite on the page, get typed text.
   Enabled from Assistive Writing → Magic Typing (under Dictation).
   • Ink is recognised (browser handwriting API when present, otherwise
     Google Input Tools) and inserted where it was written.
   • Font matching: text takes the surrounding characters' font/size/bold/italic.
   • Colours: ink colour becomes text colour (first swatch = Auto).
   • Dynamic items: a long horizontal line → divider, a drawn grid → table.
   • Wide screens get a popup at the bottom, small screens a banner on top.
   Inserted with execCommand so undo, autosave and collab see normal edits.
═══════════════════════════════════════════════════════ */
(function(){
  'use strict';
  var LS = 'sc_magic_v1';
  var COLORS = ['#1a1a1a', '#e53935', '#1e66f5', '#2e9d4f', '#f59f00', '#8e44ad'];
  var SIZES = [2, 4, 7, 11];
  var LANGS = [['en','English'],['bn','বাংলা'],['hi','हिन्दी'],['ar','العربية'],['es','Español'],['fr','Français'],['de','Deutsch']];
  var DELAYS = [[700,'Fast (0.7s)'],[1200,'Normal (1.2s)'],[2000,'Slow (2s)']];
  var settings = { enabled:false, smart:true, tb:true, font:true, dyn:true, lang:'en', delay:1200, size:4, color:COLORS[0] };
  try { var raw = JSON.parse(localStorage.getItem(LS) || 'null'); if (raw && typeof raw === 'object') for (var k in settings) if (k in raw) settings[k] = raw[k]; } catch (e) {}
  function save(){ try { localStorage.setItem(LS, JSON.stringify(settings)); } catch (e) {} }

  function $(id){ return document.getElementById(id); }
  function toast(m, t){ if (typeof showToast === 'function') showToast(m, t || 'info'); }
  function viewOnly(){ var c = document.body.classList; return c.contains('viewing-mode') || c.contains('sc-view-only'); }
  function inEditor(n){ var ea = $('editorArea'); return !!(ea && n && ea.contains(n.nodeType === 1 ? n : n.parentNode)); }
  function editableOf(n){
    var el = n && (n.nodeType === 1 ? n : n.parentElement); if (!el) return null;
    el = el.closest('[contenteditable]');
    return (el && el.getAttribute('contenteditable') !== 'false') ? el : null;
  }
  function esc(s){ return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  function isAuto(c){ return !c || c.toLowerCase() === COLORS[0]; }
  function ic(name, size){ return '<span class="material-symbols-outlined" data-dwi="' + name + '"' + (size ? ' style="font-size:' + size + 'px"' : '') + '>' + name + '</span>'; }
  function setIcon(el, name){ if (!el) return; el.textContent = name; el.setAttribute('data-dwi', name); }

  /* ── caret memory (fallback when ink lands outside any text) ── */
  var savedRange = null;
  document.addEventListener('selectionchange', function(){
    var s = getSelection(); if (!s || !s.rangeCount) return;
    var r = s.getRangeAt(0);
    if (inEditor(r.startContainer) && editableOf(r.startContainer)) savedRange = r.cloneRange();
  });
  function rangeAt(x, y){
    var r = null;
    try {
      if (document.caretRangeFromPoint) r = document.caretRangeFromPoint(x, y);
      else if (document.caretPositionFromPoint) { var p = document.caretPositionFromPoint(x, y); if (p) { r = document.createRange(); r.setStart(p.offsetNode, p.offset); r.collapse(true); } }
    } catch (e) {}
    if (r && inEditor(r.startContainer) && editableOf(r.startContainer)) return r;
    return savedRange ? savedRange.cloneRange() : null;
  }
  function placeCaret(r){
    var ed = editableOf(r.startContainer); if (!ed) return null;
    try { ed.focus({ preventScroll:true }); } catch (e) {}
    var s = getSelection(); s.removeAllRanges(); s.addRange(r);
    return ed;
  }
  function charBefore(){
    var s = getSelection(); if (!s || !s.rangeCount) return '';
    var r = s.getRangeAt(0), n = r.startContainer, o = r.startOffset;
    return (n.nodeType === 3 && o > 0) ? n.nodeValue.charAt(o - 1) : '';
  }

  /* ── ink canvas ── */
  var canvas, ctx, strokes = [], cur = null, timer = null, busy = false, active = false;
  function mkCanvas(){
    canvas = document.createElement('canvas'); canvas.id = 'scMagicCanvas';
    document.body.appendChild(canvas); ctx = canvas.getContext('2d'); sizeCanvas();
    window.addEventListener('resize', function(){ sizeCanvas(); syncLayout(); });
  }
  function sizeCanvas(){
    if (!canvas) return;
    var d = window.devicePixelRatio || 1;
    canvas.width = innerWidth * d; canvas.height = innerHeight * d;
    canvas.style.width = innerWidth + 'px'; canvas.style.height = innerHeight + 'px';
    ctx.setTransform(d, 0, 0, d, 0, 0); redraw();
  }
  function drawStroke(s){
    var p = s.pts; ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineWidth = s.size; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (p.length === 1) { ctx.beginPath(); ctx.arc(p[0].x, p[0].y, s.size / 2, 0, 6.2832); ctx.fill(); return; }
    ctx.beginPath(); ctx.moveTo(p[0].x, p[0].y);
    for (var i = 1; i < p.length - 1; i++) { var mx = (p[i].x + p[i+1].x) / 2, my = (p[i].y + p[i+1].y) / 2; ctx.quadraticCurveTo(p[i].x, p[i].y, mx, my); }
    ctx.lineTo(p[p.length-1].x, p[p.length-1].y); ctx.stroke();
  }
  function redraw(){
    if (!ctx) return; ctx.clearRect(0, 0, innerWidth, innerHeight);
    strokes.forEach(drawStroke); if (cur) drawStroke(cur);
  }
  function measure(s){
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, len = 0, i, p = s.pts;
    for (i = 0; i < p.length; i++) {
      if (p[i].x < x0) x0 = p[i].x; if (p[i].x > x1) x1 = p[i].x;
      if (p[i].y < y0) y0 = p[i].y; if (p[i].y > y1) y1 = p[i].y;
      if (i) len += Math.hypot(p[i].x - p[i-1].x, p[i].y - p[i-1].y);
    }
    s.x0 = x0; s.y0 = y0; s.x1 = x1; s.y1 = y1; s.w = x1 - x0; s.h = y1 - y0; s.cx = (x0 + x1) / 2; s.cy = (y0 + y1) / 2; s.len = len;
    s.chord = Math.hypot(p[p.length-1].x - p[0].x, p[p.length-1].y - p[0].y);
  }

  /* ── pointer handling ── */
  function drawable(e){
    if (!active) return false;
    var t = e.target; if (!t || !t.closest) return false;
    if (t.closest('#scMagicPanel,#scMagicBar,.toolbar,.modal,.mbox')) return false;
    var pg = t.closest('.page'); return !!(pg && inEditor(pg));
  }
  function pt(e){ return { x:e.clientX, y:e.clientY, t:e.timeStamp }; }
  /* two-finger scroll: touch pointers are tracked; with 2+ fingers down the page scrolls instead of drawing */
  var touches = {}, scrolling = false, lastMid = null, scroller = null;
  function touchList(){ return Object.keys(touches).map(function(k){ return touches[k]; }); }
  function mid(){ var l = touchList(), x = 0, y = 0; l.forEach(function(t){ x += t.x; y += t.y; }); return { x:x / l.length, y:y / l.length }; }
  function findScroller(){
    var el = $('editorArea');
    while (el && el !== document.body && el !== document.documentElement) {
      var cs = getComputedStyle(el);
      if (/(auto|scroll)/.test(cs.overflowY + cs.overflowX) && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) return el;
      el = el.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }
  function clampTo(pg, x, y){
    var r = pg.getBoundingClientRect();
    return { x:Math.min(Math.max(x, r.left), r.right), y:Math.min(Math.max(y, r.top), r.bottom) };
  }
  document.addEventListener('pointerdown', function(e){
    if (active && e.pointerType === 'touch' && !(e.target.closest && e.target.closest('#scMagicPanel,#scMagicBar,.toolbar,.modal,.mbox'))) {
      touches[e.pointerId] = { x:e.clientX, y:e.clientY };
      if (touchList().length >= 2) {
        if (!scrolling) { scrolling = true; scroller = findScroller(); }
        lastMid = mid();
        if (cur) { cur = null; redraw(); }     /* drop the half-drawn stroke from the first finger */
        e.preventDefault(); e.stopPropagation(); return;
      }
    }
    if (scrolling) { e.preventDefault(); e.stopPropagation(); return; }
    if (!drawable(e) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault(); e.stopPropagation();
    if (busy) return;
    clearTimeout(timer);
    var pg = e.target.closest('.page');
    cur = { pts:[pt(e)], color:settings.color, size:settings.size, page:pg };
    redraw();
  }, true);
  document.addEventListener('pointermove', function(e){
    if (touches[e.pointerId]) { touches[e.pointerId].x = e.clientX; touches[e.pointerId].y = e.clientY; }
    if (scrolling) {
      e.preventDefault(); e.stopPropagation();
      if (touchList().length < 2) return;
      var m = mid(), dx = m.x - lastMid.x, dy = m.y - lastMid.y; lastMid = m;
      if (scroller) {
        var bx = scroller.scrollLeft, by = scroller.scrollTop;
        scroller.scrollLeft = bx - dx; scroller.scrollTop = by - dy;
        var mx = bx - scroller.scrollLeft, my = by - scroller.scrollTop;   /* actual movement */
        if ((mx || my) && !busy) { strokes.forEach(function(s){ s.pts.forEach(function(p){ p.x += mx; p.y += my; }); measure(s); }); redraw(); }
      }
      return;
    }
    if (!cur) return; e.preventDefault();
    var list = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
    if (!list.length) list = [e];
    list.forEach(function(ev){
      var p = pt(ev);
      if (cur.page) { var c = clampTo(cur.page, p.x, p.y); p.x = c.x; p.y = c.y; }   /* ink stays inside the page */
      cur.pts.push(p);
    });
    redraw();
  }, true);
  function endStroke(e){
    if (e && touches[e.pointerId]) {
      delete touches[e.pointerId];
      if (!touchList().length) { scrolling = false; lastMid = null; }
      else if (scrolling) lastMid = mid();
    }
    if (!cur) return;
    var s = cur; cur = null; measure(s); strokes.push(s); redraw();
    clearTimeout(timer); timer = setTimeout(process, settings.delay);
    setStatus('Reading…soon');
  }
  document.addEventListener('pointerup', endStroke, true);
  document.addEventListener('pointercancel', endStroke, true);
  document.addEventListener('selectstart', function(e){ if (active && cur) e.preventDefault(); }, true);
  document.addEventListener('scroll', function(){ if (active && !scrolling && strokes.length && !busy) { clearTimeout(timer); strokes = []; cur = null; redraw(); setStatus('Ready'); } }, true);

  /* ── shape recognition (dynamic items) ── */
  function lineKind(s){
    if (s.pts.length < 2 || s.len < 1 || s.chord / s.len < 0.85) return null;
    if (s.w >= 60 && s.h <= Math.max(12, s.w * 0.12)) return 'h';
    if (s.h >= 60 && s.w <= Math.max(12, s.h * 0.12)) return 'v';
    return null;
  }
  function cluster(vals, tol){
    vals = vals.slice().sort(function(a, b){ return a - b; });
    var out = [];
    vals.forEach(function(v){ var l = out[out.length - 1]; if (l && v - l.last <= tol) { l.sum += v; l.n++; l.last = v; } else out.push({ sum:v, n:1, last:v }); });
    return out.length;
  }
  function detectShapes(list){
    var acts = [], hl = [], vl = [];
    list.forEach(function(s){ var k = lineKind(s); s.kind = k; if (k === 'h') hl.push(s); else if (k === 'v') vl.push(s); });
    if (hl.length >= 2 && vl.length >= 2) {
      var x0 = Math.min.apply(0, hl.map(function(s){ return s.x0; }).concat(vl.map(function(s){ return s.x0; })));
      var y0 = Math.min.apply(0, vl.map(function(s){ return s.y0; }).concat(hl.map(function(s){ return s.y0; })));
      var x1 = Math.max.apply(0, hl.map(function(s){ return s.x1; }).concat(vl.map(function(s){ return s.x1; })));
      var y1 = Math.max.apply(0, vl.map(function(s){ return s.y1; }).concat(hl.map(function(s){ return s.y1; })));
      var rows = cluster(hl.map(function(s){ return s.cy; }), Math.max(16, (y1 - y0) * 0.06)) - 1;
      var cols = cluster(vl.map(function(s){ return s.cx; }), Math.max(16, (x1 - x0) * 0.06)) - 1;
      if (rows >= 1 && cols >= 1) {
        rows = Math.min(rows, 15); cols = Math.min(cols, 10);
        acts.push({ t:'table', rows:rows, cols:cols, x:x0 + 2, y:y0 + 2 });
        return { acts:acts, rest:list.filter(function(s){ return !s.kind && !(s.cx > x0 && s.cx < x1 && s.cy > y0 && s.cy < y1); }) };
      }
    }
    if (hl.length && hl.length === list.length) {
      var best = hl.reduce(function(a, b){ return b.w > a.w ? b : a; });
      if (best.w >= 120) { acts.push({ t:'hr', x:best.x0 + 2, y:best.cy }); return { acts:acts, rest:[] }; }
    }
    return { acts:acts, rest:list };
  }

  /* ── handwriting recognition ── */
  var nativeRec = null;
  async function recogNative(list, lang){
    if (!('createHandwritingRecognizer' in navigator) || typeof HandwritingStroke === 'undefined') return null;
    try {
      if (!nativeRec || nativeRec._l !== lang) { nativeRec = await navigator.createHandwritingRecognizer({ languages:[lang] }); nativeRec._l = lang; }
      var d = nativeRec.startDrawing({ recognitionType:'text' });
      list.forEach(function(s){ var st = new HandwritingStroke(); s.pts.forEach(function(p){ st.addPoint({ x:p.x, y:p.y, t:p.t }); }); d.addStroke(st); });
      var r = await d.getPrediction(); d.clear();
      return (r && r[0] && r[0].text) || null;
    } catch (e) { nativeRec = null; return null; }
  }
  async function recogWeb(list, lang){
    var x0 = Math.min.apply(0, list.map(function(s){ return s.x0; })), y0 = Math.min.apply(0, list.map(function(s){ return s.y0; }));
    var x1 = Math.max.apply(0, list.map(function(s){ return s.x1; })), y1 = Math.max.apply(0, list.map(function(s){ return s.y1; }));
    var t0 = list[0].pts[0].t;
    var ink = list.map(function(s){ return [s.pts.map(function(p){ return Math.round(p.x - x0 + 10); }), s.pts.map(function(p){ return Math.round(p.y - y0 + 10); }), s.pts.map(function(p){ return Math.max(0, Math.round(p.t - t0)); })]; });
    var body = { options:'enable_pre_space', requests:[{ writing_guide:{ writing_area_width:Math.ceil(x1 - x0) + 20, writing_area_height:Math.ceil(y1 - y0) + 20 }, ink:ink, language:lang }] };
    var res = await fetch('https://inputtools.google.com/request?itc=' + lang + '-t-i0-handwrit&app=demopage', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) });
    var j = await res.json();
    if (!j || j[0] !== 'SUCCESS') throw new Error('recognition failed');
    return (j[1] && j[1][0] && j[1][0][1] && j[1][0][1][0]) || '';
  }
  async function recognize(list){
    var t = await recogNative(list, settings.lang);
    if (t == null) t = await recogWeb(list, settings.lang);
    return (t || '').replace(/\s+/g, ' ').trim();
  }

  /* ── lines → colour segments ── */
  function groupLines(list){
    var sorted = list.slice().sort(function(a, b){ return a.cy - b.cy; }), lines = [];
    sorted.forEach(function(s){
      var l = lines[lines.length - 1];
      if (l) { var pad = (l.y1 - l.y0) * 0.1; if (s.cy >= l.y0 - pad && s.cy <= l.y1 + pad) { l.items.push(s); l.y0 = Math.min(l.y0, s.y0); l.y1 = Math.max(l.y1, s.y1); return; } }
      lines.push({ items:[s], y0:s.y0, y1:s.y1 });
    });
    return lines.map(function(l){
      l.items.sort(function(a, b){ return a.cx - b.cx; });
      var segs = [];
      l.items.forEach(function(s){ var g = segs[segs.length - 1]; if (g && g.color === s.color) g.strokes.push(s); else segs.push({ color:s.color, strokes:[s] }); });
      return { segs:segs, x0:Math.min.apply(0, l.items.map(function(s){ return s.x0; })), cy:(l.y0 + l.y1) / 2, h:l.y1 - l.y0 };
    });
  }
  function baseFont(){
    var pc = document.querySelector('#editorArea .page-content');
    return pc ? getComputedStyle(pc).fontFamily : 'sans-serif';
  }

  /* ── insertion ── */
  function afterInsert(ed){
    try { if (ed) ed.dispatchEvent(new Event('input', { bubbles:true })); } catch (e) {}
    try { if (typeof scheduleAutoSave === 'function') scheduleAutoSave(); } catch (e) {}
  }
  function insertText(range, segs){
    var ed = placeCaret(range); if (!ed) return;
    segs.forEach(function(sg){
      var txt = sg.text, ch = charBefore();
      if (ch && !/\s/.test(ch) && !/[(\[]/.test(ch) && !/^[,.;:!?)\]%…]/.test(txt)) document.execCommand('insertText', false, ' ');
      var style = '';
      if (!isAuto(sg.color)) style += 'color:' + sg.color + ';';
      if (!settings.font) style += 'font-family:' + baseFont().replace(/"/g, "'") + ';font-size:' + sg.size + 'px;font-weight:normal;font-style:normal;';
      if (style) document.execCommand('insertHTML', false, '<span style="' + style + '">' + esc(txt) + '</span>');
      else document.execCommand('insertText', false, txt);
    });
    afterInsert(ed);
  }
  function insertHr(range){
    var ed = placeCaret(range); if (!ed) return;
    document.execCommand('insertHTML', false, '<hr style="border:none;border-top:2px solid #ccc;margin:12px 0">');
    try { if (typeof wireHr === 'function') document.querySelectorAll('#editorArea .page-content hr').forEach(wireHr); } catch (e) {}
    afterInsert(ed);
  }
  function insertTable(range, rows, cols){
    var ed = placeCaret(range); if (!ed) return;
    var h = '<table style="border-collapse:collapse;width:100%;margin:10px 0;border:1px solid #ccc"><tbody>';
    for (var r = 0; r < rows; r++) { h += '<tr>'; for (var c = 0; c < cols; c++) h += '<td style="border:1px solid #ccc;padding:6px 8px;min-width:40px;background:#ffffff;">&nbsp;</td>'; h += '</tr>'; }
    h += '</tbody></table><p><br></p>';
    document.execCommand('insertHTML', false, h);
    afterInsert(ed);
  }


  /* ── Smart Correction ──
     1) stray ink: tiny taps/dots that sit away from any writing are dropped before recognition
        (dots of "i", full stops and colons next to real strokes are kept)
     2) recognised text: accidental dots inside words, doubled/misplaced punctuation, leading dots,
        and accidental spaces inside words ("h e l l o", "he llo") are repaired.
     Uses the Assistive Writing dictionary when it is loaded, otherwise a built-in common-word list. */
  var SHORT = ' a i am an as at be by do go he if in is it me my no of oh ok on or so to up us we ';
  var COMMON = {};
  ('the be to of and a in that have it for not on with he as you do at this but his by from they we say her she or an will my one all would there their what so up out if about who get which go me when make can like time no just him know take people into year your good some could them see other than then now look only come its over think also back after use two how our work first well way even new want because any these give day most us is are was were been has had did said am here hello world thing things home house name write words word text page line hand paper pen note notes today tomorrow yesterday please thanks thank sorry yes okay right left under between through where why again against before below above during while each both few more much many such own same too very every never always often something someone everything anything nothing nobody everyone another school friend friends family mother father brother sister love life water food night morning evening week month long little great small large high old young big different important next last still should must might shall may does done made went came took gave got put let man woman child children city country world part place case point number group problem fact hand eye head face door room street story student book question answer example during without within along around across behind beyond toward until since although though however therefore because already almost enough really maybe simple sentence letter letters correct correction typing magic dictation document editor sugarcane').split(' ').forEach(function(w){ if (w) COMMON[w] = 1; });
  function dictOn(){ return typeof AW !== 'undefined' && AW && AW.dictLoaded && AW.dictionary; }
  function isWord(w){
    w = w.toLowerCase();
    if (w.length <= 2) return SHORT.indexOf(' ' + w + ' ') >= 0;
    return !!(COMMON[w] || (dictOn() && AW.dictionary.has(w)));
  }
  var TLD = /^(com|org|net|edu|gov|io|co|bd|uk|us|in|app|dev|ai|me|html?|css|js|py|md|pdf|txt|docx?|xlsx?|pptx?|png|jpe?g|gif|svg|json|xml|zip)$/i;
  var ABBR = /^(mr|mrs|ms|dr|prof|vs|etc|approx|inc|ltd|st|no|fig|eq|vol|pp?|sr|jr|www)$/i;

  function fixDots(t){
    for (var n = 0; n < 6; n++) {
      var before = t;
      t = t.replace(/\b([A-Za-z]+)\.([A-Za-z]+)\b/g, function(m, a, b){
        if (a.length === 1 && b.length === 1) return m;                  /* a.m  p.m  e.g  i.e  U.S */
        if (/^[A-Z]$/.test(a) || ABBR.test(a) || TLD.test(b)) return m;  /* J.Smith, Dr.Who, site.com */
        var j = a + b;
        if (j.length >= 3 && isWord(j)) return j;                        /* hel.lo → hello */
        if (!isWord(a) && !isWord(b) && j.length >= 4 && !dictOn()) return j;
        return m;
      });
      if (t === before) break;
    }
    return t;
  }
  function fixSpaces(t){
    var toks = t.split(/\s+/).filter(Boolean).map(function(r){
      var m = /^([^A-Za-z0-9]*)([A-Za-z]*)([^A-Za-z]*)$/.exec(r);
      return m && m[2] ? { lead:m[1], core:m[2], trail:m[3], ok:true } : { raw:r, ok:false };
    });
    var out = [], i = 0, MAXN = 20;
    while (i < toks.length) {
      var a = toks[i], done = false;
      if (a.ok) {
        for (var j = Math.min(toks.length - 1, i + MAXN - 1); j > i && !done; j--) {
          var ok = true, parts = [], frag = 0, single = 0;
          for (var k = i; k <= j; k++) {
            var tk = toks[k];
            if (!tk.ok || (k > i && tk.lead) || (k < j && tk.trail)) { ok = false; break; }
            parts.push(tk.core); if (!isWord(tk.core)) frag++; if (tk.core.length === 1) single++;
          }
          if (!ok) continue;
          if (parts.every(function(x){ return /^[A-Z]$/.test(x); })) continue;   /* U S A stays an acronym */
          var joined = parts.join(''), cnt = j - i + 1;
          var good = (joined.length >= 2 && isWord(joined) && frag >= 1)
                  || (cnt >= 4 && single === cnt && !dictOn() && joined !== joined.toUpperCase());   /* "h e l l o" with no dictionary */
          if (!good) continue;
          var res = joined === joined.toUpperCase() && joined.length > 1 ? joined : joined.charAt(0) + joined.slice(1).toLowerCase();
          if (parts[0].charAt(0) === parts[0].charAt(0).toLowerCase()) res = res.charAt(0).toLowerCase() + res.slice(1);
          out.push({ lead:a.lead, core:res, trail:toks[j].trail, ok:true });
          i = j + 1; done = true;
        }
      }
      if (!done) { out.push(a); i++; }
    }
    return out.map(function(o){ return o.ok ? o.lead + o.core + o.trail : o.raw; }).join(' ');
  }
  function fixPunct(t){
    t = t.replace(/\s+([.,;:!?])/g, '$1');                      /* "hello ." → "hello." */
    t = t.replace(/\.{4,}/g, '...').replace(/([^.]|^)\.\.(?!\.)/g, '$1.');   /* .. → .   ....→ ... */
    t = t.replace(/([!?])\./g, '$1').replace(/\.([!?])/g, '$1');
    t = t.replace(/([,;:])\./g, '$1').replace(/\.([,;:])/g, '$1');
    t = t.replace(/^[\s.,;:]+/, '');                               /* leading stray dot */
    return t.replace(/\s{2,}/g, ' ').trim();
  }
  function smartFix(t){
    if (!settings.smart || !t) return t;
    try { return fixPunct(fixSpaces(fixDots(t))); } catch (e) { return t; }
  }
  function cleanStrokes(list){
    var sizes = list.map(function(s){ return Math.max(s.w, s.h); }).filter(function(v){ return v >= 10; }).sort(function(a, b){ return a - b; });
    var ref = sizes.length ? sizes[Math.floor(sizes.length / 2)] : 0;
    var tinyMax = Math.max(5, ref * 0.14), lenMax = Math.max(10, ref * 0.4);
    var isTiny = function(s){ return Math.max(s.w, s.h) <= tinyMax && s.len <= lenMax; };
    var big = list.filter(function(s){ return !isTiny(s); });
    if (!big.length) return [];                                   /* only taps/dots: nothing to read */
    var reach = Math.max(ref * 1.2, 24);
    return list.filter(function(s){
      if (!isTiny(s)) return true;
      return big.some(function(b){
        var dx = Math.max(b.x0 - s.cx, 0, s.cx - b.x1), dy = Math.max(b.y0 - s.cy, 0, s.cy - b.y1);
        return Math.hypot(dx, dy) <= reach;
      });
    });
  }

  /* ── main pipeline ── */
  async function process(){
    timer = null;
    if (busy || !strokes.length || !active) return;
    busy = true; setStatus('Recognising…');
    var batch = strokes.slice(), jobs = [], failed = false;
    if (settings.smart) {
      try { if (typeof loadDictionary === 'function' && typeof AW !== 'undefined' && !AW.dictLoaded && !AW.dictLoading) loadDictionary(); } catch (e) {}
      batch = cleanStrokes(batch);
      if (!batch.length) { strokes = []; cur = null; redraw(); busy = false; setStatus('Ignored a stray mark'); return; }
    }
    try {
      var shapes = settings.dyn ? detectShapes(batch) : { acts:[], rest:batch };
      shapes.acts.forEach(function(a){ a.range = rangeAt(a.x, a.y); jobs.push(a); });
      if (shapes.rest.length) {
        var lines = groupLines(shapes.rest);
        var first = lines[0], range = rangeAt(first.x0 + 1, first.cy);
        var segs = [];
        for (var li = 0; li < lines.length; li++) {
          var L = lines[li], size = Math.max(11, Math.min(36, Math.round(L.h * 0.7)));
          for (var si = 0; si < L.segs.length; si++) {
            var g = L.segs[si], txt = smartFix(await recognize(g.strokes));
            if (txt) segs.push({ text:txt, color:g.color, size:size });
          }
        }
        if (segs.length) jobs.push({ t:'text', range:range, segs:segs }); else failed = true;
      }
    } catch (err) {
      console.error('[MagicTyping]', err);
      toast('Couldn’t reach the handwriting service. Check your connection and try again.', 'error'); failed = false; jobs = [];
    }
    strokes = []; cur = null; redraw(); busy = false;
    var done = '';
    jobs.forEach(function(j){
      if (!j.range) { toast('Click in the document first so Magic Typing knows where to write.', 'info'); return; }
      try {
        if (j.t === 'text') { insertText(j.range, j.segs); done = j.segs.map(function(s){ return s.text; }).join(' '); }
        else if (j.t === 'hr') { insertHr(j.range); done = 'Divider added'; }
        else if (j.t === 'table') { insertTable(j.range, j.rows, j.cols); done = 'Table ' + j.rows + '×' + j.cols + ' added'; }
      } catch (e) { console.error('[MagicTyping]', e); }
    });
    if (failed && !jobs.length) toast('Couldn’t read that. Try writing a little larger or more slowly.', 'info');
    setStatus(done ? '“' + (done.length > 40 ? done.slice(0, 40) + '…' : done) + '”' : 'Ready');
  }

  /* ── popup (wide) + banner (small) — Snippets styles ── */
  var panel, bar, btn;
  function penUI(){
    var wrap = document.createDocumentFragment(), sizes = document.createElement('div'), cols = document.createElement('div');
    sizes.className = 'mg-group mg-sizes'; cols.className = 'mg-group mg-colors';
    SIZES.forEach(function(s){
      var b = document.createElement('button'); b.type = 'button'; b.className = 'mg-pen'; b.dataset.size = s; b.title = 'Pen size ' + s;
      b.innerHTML = '<i style="width:' + (s + 3) + 'px;height:' + (s + 3) + 'px"></i>';
      b.addEventListener('click', function(){ settings.size = s; save(); syncPen(); });
      sizes.appendChild(b);
    });
    COLORS.forEach(function(c, i){
      var b = document.createElement('button'); b.type = 'button'; b.className = 'mg-sw' + (i === 0 ? ' auto' : ''); b.dataset.color = c;
      b.style.background = c; b.title = i === 0 ? 'Auto (matches the text)' : c;
      b.addEventListener('click', function(){ settings.color = c; save(); syncPen(); });
      cols.appendChild(b);
    });
    var ci = document.createElement('input'); ci.type = 'color'; ci.className = 'mg-custom'; ci.title = 'Custom colour'; ci.value = '#ff5722';
    ci.addEventListener('input', function(){ settings.color = ci.value; save(); syncPen(); });
    cols.appendChild(ci);
    wrap.appendChild(sizes); wrap.appendChild(cols);
    return { sizes:sizes, cols:cols };
  }
  function build(){
    panel = document.createElement('div');
    panel.id = 'scMagicPanel'; panel.className = 'snippet-panel'; panel.setAttribute('role', 'status'); panel.setAttribute('aria-live', 'polite');
    panel.innerHTML =
      '<div class="snippet-panel-head"><span class="snippet-panel-title">Magic Typing <span id="mgStatus"></span></span>' +
      '<button type="button" class="snippet-panel-close" id="mgClose" title="Stop Magic Typing">' + ic('close') + '</button></div>' +
      '<div class="mg-body"><div class="mg-row"><span class="mg-lbl">Pen</span><span id="mgSizeSlot"></span></div>' +
      '<div class="mg-row"><span class="mg-lbl">Colour</span><span id="mgColSlot"></span></div></div>' +
      '<div class="snippet-panel-hint" id="mgHint"></div>' +
      '<div class="snippet-panel-foot"><button type="button" class="snippet-panel-btn" id="mgUndo">' + ic('undo', 15) + '<span>Undo stroke</span></button>' +
      '<button type="button" class="snippet-panel-btn" id="mgClear">' + ic('delete', 15) + '<span>Clear</span></button>' +
      '<button type="button" class="snippet-panel-btn primary" id="mgStop">' + ic('check', 15) + 'Done</button></div>';
    document.body.appendChild(panel);
    var p = penUI(); $('mgSizeSlot').appendChild(p.sizes); $('mgColSlot').appendChild(p.cols);

    bar = document.createElement('div');
    bar.id = 'scMagicBar'; bar.className = 'snippet-toolbar'; bar.setAttribute('role', 'status'); bar.setAttribute('aria-live', 'polite');
    bar.innerHTML = '<span class="snippet-toolbar-label">Magic</span><div class="snippet-toolbar-chips" id="mgBarChips"></div>' +
      '<button type="button" class="snippet-toolbar-add" id="mgBarUndo" title="Undo stroke">' + ic('undo', 16) + '</button>' +
      '<button type="button" class="snippet-toolbar-done" id="mgBarStop" title="Done">' + ic('check', 16) + 'Done</button>';
    var sn = $('snippetToolbar'), dbar = $('scDictBar');
    var anchor = dbar || sn;
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(bar, anchor.nextSibling);
    else { var tb = document.querySelector('.toolbar'); if (tb && tb.parentNode) tb.parentNode.insertBefore(bar, tb.nextSibling); else document.body.appendChild(bar); }
    var q = penUI(); $('mgBarChips').appendChild(q.sizes); $('mgBarChips').appendChild(q.cols);
    var st = document.createElement('span'); st.className = 'mg-stat'; st.id = 'mgBarStat'; $('mgBarChips').appendChild(st);

    [panel, bar].forEach(function(el){ el.addEventListener('mousedown', function(e){ if (!(e.target.closest && e.target.closest('input[type=color]'))) e.preventDefault(); }); });
    ['mgClose'].forEach(function(id){ $(id).addEventListener('click', function(){ stop(); }); });
    ['mgStop', 'mgBarStop'].forEach(function(id){ $(id).addEventListener('click', finish); });
    ['mgUndo', 'mgBarUndo'].forEach(function(id){ $(id).addEventListener('click', undoStroke); });
    $('mgClear').addEventListener('click', function(){ clearInk(); });
    syncPen();
  }
  function syncPen(){
    document.querySelectorAll('#scMagicPanel .mg-pen,#scMagicBar .mg-pen').forEach(function(b){ b.classList.toggle('on', +b.dataset.size === settings.size); });
    document.querySelectorAll('#scMagicPanel .mg-sw,#scMagicBar .mg-sw').forEach(function(b){ b.classList.toggle('on', b.dataset.color.toLowerCase() === (settings.color || '').toLowerCase()); });
  }
  function setStatus(t){
    var a = $('mgStatus'), b = $('mgBarStat'), h = $('mgHint');
    if (a) a.textContent = t === 'Ready' ? '' : t;
    if (b) b.textContent = t;
    if (h) h.textContent = settings.dyn ? 'Write anywhere. Draw a long line for a divider, or a grid for a table.' : 'Write anywhere on the page. It’s typed in where you wrote.';
  }
  function syncLayout(){
    if (!panel) return;
    var sp = $('snippetPanel'), dp = $('scDictPanel'), off = 0;
    if (sp && sp.classList.contains('open') && sp.offsetHeight) off += sp.offsetHeight + 12;
    if (dp && dp.classList.contains('open') && dp.offsetHeight) off += dp.offsetHeight + 12;
    panel.style.bottom = off ? (off + 22) + 'px' : '';
    var h = 0, on = false;
    ['snippetToolbar', 'scDictBar', 'scMagicBar'].forEach(function(id){ var e = $(id); if (e && e.classList.contains('open') && e.offsetHeight) { h += e.offsetHeight; on = true; } });
    document.body.classList.toggle('sc-snippet-bar-on', on);
    if (on) document.documentElement.style.setProperty('--sc-snippet-h', h + 'px');
  }
  function undoStroke(){ if (busy) return; clearTimeout(timer); strokes.pop(); redraw(); if (strokes.length) timer = setTimeout(process, settings.delay); else setStatus('Ready'); }
  function clearInk(){ if (busy) return; clearTimeout(timer); strokes = []; cur = null; redraw(); setStatus('Ready'); }

  /* ── lifecycle ── */
  function start(){
    if (!settings.enabled) { toast('Magic Typing is off. Turn it on in the sidebar under Assistive Writing first.', 'error'); return; }
    if (active) return;
    if (viewOnly()) { toast('Switch to Editing mode to use Magic Typing.', 'error'); return; }
    if (!panel) build();
    if (!canvas) mkCanvas();
    active = true; strokes = []; cur = null; busy = false;
    document.body.classList.add('sc-magic-on'); panel.classList.add('open'); bar.classList.add('open');
    if (btn) { btn.classList.add('active'); btn.setAttribute('aria-pressed', 'true'); }
    sizeCanvas(); setStatus('Ready'); syncLayout(); syncStart();
  }
  function stop(){
    active = false; clearTimeout(timer); strokes = []; cur = null; busy = false; touches = {}; scrolling = false; redraw();
    document.body.classList.remove('sc-magic-on');
    if (panel) { panel.classList.remove('open'); bar.classList.remove('open'); syncLayout(); }
    if (btn) { btn.classList.remove('active'); btn.setAttribute('aria-pressed', 'false'); }
    syncStart();
  }
  async function finish(){
    if (strokes.length && !busy) { clearTimeout(timer); await process(); }
    stop();
  }
  function toggle(){ active ? finish() : start(); }

  /* ── sidebar ── */
  function syncStart(){
    var l = $('mgStartLbl'); if (l) l.textContent = active ? 'Stop Magic Typing' : 'Start Magic Typing';
  }
  function applyToolbar(){
    if (!btn) return;
    btn.style.display = (settings.enabled && settings.tb) ? '' : 'none';
    try { window.dispatchEvent(new Event('resize')); } catch (e) {}
  }
  function syncUi(){
    var set = function(id, v){ var el = $(id); if (el) el.checked = !!v; };
    set('awMagic', settings.enabled); set('mgSmart', settings.smart); set('mgFont', settings.font); set('mgDyn', settings.dyn); set('mgTb', settings.tb);
    var p = $('awMagicPanel'); if (p) p.style.display = settings.enabled ? '' : 'none';
    var l = $('mgLang'); if (l) l.value = settings.lang;
    var d = $('mgDelay'); if (d) d.value = String(settings.delay);
    syncStart(); if (panel) setStatus('Ready');
  }
  function setEnabled(v){
    settings.enabled = !!v; if (!settings.enabled) stop();
    save(); applyToolbar(); syncUi();
  }
  function initSidebar(){
    var l = $('mgLang'); if (l) { l.innerHTML = LANGS.map(function(x){ return '<option value="' + x[0] + '">' + x[1] + '</option>'; }).join(''); l.addEventListener('change', function(){ settings.lang = this.value; nativeRec = null; save(); }); }
    var d = $('mgDelay'); if (d) { d.innerHTML = DELAYS.map(function(x){ return '<option value="' + x[0] + '">' + x[1] + '</option>'; }).join(''); d.addEventListener('change', function(){ settings.delay = +this.value; save(); }); }
    $('awMagic').addEventListener('change', function(){ setEnabled(this.checked); });
    $('mgSmart').addEventListener('change', function(){ settings.smart = this.checked; save(); if (this.checked) { try { if (typeof loadDictionary === 'function' && typeof AW !== 'undefined') loadDictionary(); } catch (e) {} } });
    $('mgFont').addEventListener('change', function(){ settings.font = this.checked; save(); });
    $('mgDyn').addEventListener('change', function(){ settings.dyn = this.checked; save(); setStatus('Ready'); });
    $('mgTb').addEventListener('change', function(){ settings.tb = this.checked; save(); applyToolbar(); });
    $('mgStartBtn').addEventListener('click', toggle);
    syncUi();
    var _t = window.toggleAssistiveWriting;
    if (typeof _t === 'function') window.toggleAssistiveWriting = function(){ var r = _t.apply(this, arguments); syncUi(); return r; };
  }

  btn = $('tbMagicBtn');
  if (btn) btn.addEventListener('click', toggle);
  if ($('awMagic')) initSidebar();
  applyToolbar();
  document.addEventListener('keydown', function(e){
    if (settings.enabled && e.ctrlKey && e.altKey && !e.shiftKey && !e.metaKey && e.code === 'KeyM') { e.preventDefault(); toggle(); }
    else if (e.key === 'Escape' && active && !busy) stop();
  }, true);
  document.addEventListener('visibilitychange', function(){ if (document.hidden && active) stop(); });
  window.SCMagic = { openSettings:function(){ syncUi(); if (typeof openMdl === 'function') openMdl('magicMdl'); }, toggle:toggle, start:start, stop:stop, isActive:function(){ return active; }, setEnabled:setEnabled };
})();
