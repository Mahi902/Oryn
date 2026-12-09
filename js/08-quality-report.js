
/* ── Quality Report ───────────────────────────────────────────────────────────
   Scores the open document out of 100 from ~150 checks. Every check is worth 1–3 points;
   a few are penalty checks that can only subtract (e.g. far too many images per page).
   Percentage = points earned ÷ points available (checks that don't apply are skipped).
   It runs locally on the document already in the page — nothing is sent anywhere.
   Lazy-loaded pages are read without hydrating them. ── */
(function () {
  if (window.SCQuality) return;
  var LS_AUTO = 'sc_qr_auto', LAYOUT_PAGES = 80, DEBOUNCE = 1800;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var sum = function (a, f) { var t = 0; for (var i = 0; i < a.length; i++) t += f ? f(a[i]) : a[i]; return t; };
  var r1 = function (n) { return Math.round(n * 10) / 10; };
  var NA = function (why) { return ['na', why || 'Not applicable to this document']; };

  /* ── colour helpers ── */
  var NAMED = { black: [0,0,0], white: [255,255,255], red: [255,0,0], green: [0,128,0], blue: [0,0,255], yellow: [255,255,0], gray: [128,128,128], grey: [128,128,128], orange: [255,165,0], purple: [128,0,128], silver: [192,192,192], navy: [0,0,128], maroon: [128,0,0], teal: [0,128,128], lime: [0,255,0], aqua: [0,255,255], fuchsia: [255,0,255], pink: [255,192,203], brown: [165,42,42] };
  function rgbOf(s) {
    if (!s) return null; s = String(s).trim().toLowerCase();
    var m = /^#([0-9a-f]{3})$/.exec(s);
    if (m) { var h = m[1]; return [parseInt(h[0]+h[0],16), parseInt(h[1]+h[1],16), parseInt(h[2]+h[2],16), 1]; }
    m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
    if (m) { var n = parseInt(m[1],16); return [n>>16&255, n>>8&255, n&255, m[2] ? parseInt(m[2],16)/255 : 1]; }
    m = /^rgba?\(([^)]+)\)$/.exec(s);
    if (m) { var p = m[1].split(/[ ,\/]+/).filter(Boolean).map(parseFloat); if (p.length >= 3 && !p.some(isNaN)) return [p[0],p[1],p[2], p.length > 3 ? p[3] : 1]; }
    if (NAMED[s]) return NAMED[s].concat(1);
    return null;
  }
  function lum(c) { var a = [c[0],c[1],c[2]].map(function (v) { v /= 255; return v <= .03928 ? v/12.92 : Math.pow((v+.055)/1.055, 2.4); }); return .2126*a[0] + .7152*a[1] + .0722*a[2]; }
  function contrast(a, b) { var l1 = lum(a), l2 = lum(b); if (l1 < l2) { var t = l1; l1 = l2; l2 = t; } return (l1+.05)/(l2+.05); }

  /* ── text helpers ── */
  var WORD_RE = /[\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*/gu;
  var wl = function (t) { return t.match(WORD_RE) || []; };
  var txt = function (el) { return ((el && el.textContent) || '').replace(/\s+/g, ' ').trim(); };
  var STOP = {};
  'a an the and or but if of to in on at by for with from as is are was were be been it its this that these those i you he she we they my your our their me him her us them not no so do does did have has had will would can could should may might than then there here what which who whom when where why how about into over under up down out off just also very more most some any each other such only own same too s t don'.split(' ').forEach(function (w) { STOP[w] = 1; });
  function syl(w) { w = w.toLowerCase().replace(/[^a-z]/g, ''); if (!w) return 0; if (w.length <= 3) return 1; w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, ''); var m = w.match(/[aeiouy]{1,2}/g); return m ? m.length : 1; }
  var ABBR = /\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|No|Fig|Inc|Ltd|Co)\./g;
  function splitSent(t) {
    t = t.replace(ABBR, '$1\u2024').replace(/\be\.g\./gi, 'e\u2024g\u2024').replace(/\bi\.e\./gi, 'i\u2024e\u2024').replace(/\b([A-Za-z])\.(?=[A-Za-z]\.)/g, '$1\u2024');
    return t.replace(/([.!?\u0964\u2026]+["\u201d')\]]*)\s+/g, '$1\u0001').split('\u0001').map(function (s) { return s.replace(/\u2024/g, '.').trim(); }).filter(function (s) { return wl(s).length >= 3; });
  }
  function luhn(d) { var s = 0, alt = false; for (var i = d.length - 1; i >= 0; i--) { var n = +d[i]; if (alt) { n *= 2; if (n > 9) n -= 9; } s += n; alt = !alt; } return s % 10 === 0; }

  /* ── reading the document (never mutates it) ── */
  var BLK = /^(P|DIV|LI|H[1-6]|BLOCKQUOTE|PRE|TD|TH|TR|UL|OL|TABLE|THEAD|TBODY|SECTION|ARTICLE|HEADER|FOOTER|FIGURE|FIGCAPTION|DL|DT|DD)$/;
  var SKIP_CLS = ['watermark', 'image-resize-handle', 'page-break-ui', 'sc-remote-caret', 'sc-page-restricted-overlay', 'katex', 'spell-pop'];
  function skipEl(e) {
    var t = e.tagName;
    if (t === 'SCRIPT' || t === 'STYLE' || t === 'NOSCRIPT' || t === 'CANVAS' || t === 'svg' || t === 'SVG') return true;
    var cl = e.classList; if (cl) for (var i = 0; i < SKIP_CLS.length; i++) if (cl.contains(SKIP_CLS[i])) return true;
    return false;
  }
  function blocksOf(root, pi) {
    var out = [], buf = '';
    function flush(el) {
      if (!buf) return;
      var raw = buf.replace(/\u00a0/g, ' '); buf = '';
      var t = raw.replace(/\s+/g, ' ').trim();
      if (t) out.push({ raw: raw, t: t, el: el, tag: (el && el.tagName) || 'DIV', pg: pi, w: wl(t) });
    }
    (function walk(n, cur) {
      var ch = n.childNodes;
      for (var i = 0; i < ch.length; i++) {
        var c = ch[i];
        if (c.nodeType === 3) { buf += c.nodeValue; continue; }
        if (c.nodeType !== 1 || skipEl(c)) continue;
        var tg = c.tagName;
        if (tg === 'BR') { flush(cur); continue; }
        if (BLK.test(tg)) { flush(cur); walk(c, c); flush(c); } else walk(c, cur);
      }
    })(root, root);
    flush(root);
    return out;
  }
  function parseHTML(h) { try { return new DOMParser().parseFromString('<body>' + h + '</body>', 'text/html').body; } catch (e) { return document.createElement('div'); } }
  function fontPt(el) {
    var v = el && el.style && el.style.fontSize; if (!v) return 0;
    var m = /([\d.]+)\s*(pt|px|em|rem|%)?/.exec(v); if (!m) return 0;
    var n = parseFloat(m[1]), u = m[2] || 'px';
    return u === 'pt' ? n : u === 'px' ? n * .75 : u === '%' ? n * .12 : n * 12;
  }
  var isBoldEl = function (el) { return el.tagName === 'B' || el.tagName === 'STRONG' || /bold|^[6-9]00$/.test((el.style && el.style.fontWeight) || ''); };
  function headLevel(b) {
    var m = /^H([1-6])$/.exec(b.tag); if (m) return +m[1];
    if (b.t.length > 100 || b.w.length > 14 || /[.!?,;:]$/.test(b.t) || /^(LI|TD|TH|TR|TABLE|UL|OL)$/.test(b.tag)) return 0;
    var el = b.el, best = 0, bold = false;
    for (var d = 0; el && d < 5; d++, el = el.firstElementChild) {
      if (txt(el).length < b.t.length * .9) break;
      best = Math.max(best, fontPt(el)); if (isBoldEl(el)) bold = true;
    }
    return best >= 24 ? 1 : best >= 18 ? 2 : (best >= 16 || (bold && best >= 13.5)) ? 3 : 0;
  }
  var PROSE_NOT = /^(LI|TD|TH|TR|TABLE|UL|OL)$/;
  var isEnglishy = function (c) { return c.latin >= .75 && c.proseWords >= 100; };

  function build() {
    var area = $('editorArea'), c = { ok: !!area };
    if (!area) return c;
    var pgEls = [].slice.call(area.querySelectorAll('.page-outer > .page'));
    if (!pgEls.length) pgEls = [].slice.call(area.querySelectorAll('.page'));
    c.pages = []; c.blocks = []; c.imgs = []; c.tables = []; c.links = []; c.lists = [];
    pgEls.forEach(function (pg, i) {
      var pc = pg.querySelector('.page-content'); if (!pc) return;
      var live = pc._lz == null, root = live ? pc : parseHTML(pc._lz), bl = blocksOf(root, i);
      var P = { el: pg, pc: pc, root: root, live: live, blocks: bl, idx: i, hd: txt(pg.querySelector('.page-header-area')), ft: txt(pg.querySelector('.page-footer-area')), wm: txt(pg.querySelector('.watermark')) };
      P.words = sum(bl, function (b) { return b.w.length; });
      c.pages.push(P);
      bl.forEach(function (b) { b.h = headLevel(b); b.hTag = /^H[1-6]$/.test(b.tag) ? +b.tag[1] : 0; c.blocks.push(b); });
      [].forEach.call(root.querySelectorAll('img'), function (im) { if (!im.closest || !im.closest('.watermark,.image-resize-handle')) c.imgs.push({ el: im, live: live, pg: i, pc: pc }); });
      [].forEach.call(root.querySelectorAll('table'), function (t) { c.tables.push({ el: t, live: live, pc: pc }); });
      [].forEach.call(root.querySelectorAll('a'), function (a) { c.links.push(a); });
      [].forEach.call(root.querySelectorAll('ul,ol'), function (l) { c.lists.push(l); });
    });
    c.nPages = c.pages.length;
    c.title = (($('docTitle') || {}).value || '').trim();
    c.hasTitle = !!c.title && !/^(untitled( document)?|new document|document ?\d*|doc ?\d*)$/i.test(c.title);
    c.text = c.blocks.map(function (b) { return b.t; }).join('\n');
    c.clean = c.text.replace(/\S*(?:@|:\/\/|www\.)\S*/g, ' ');
    c.words = []; c.blocks.forEach(function (b) { for (var i = 0; i < b.w.length; i++) c.words.push(b.w[i]); });
    c.nW = c.words.length;
    c.heads = c.blocks.filter(function (b) { return b.h; });
    c.prose = c.blocks.filter(function (b) { return !b.h && !PROSE_NOT.test(b.tag) && b.w.length >= 6; });
    c.proseWords = sum(c.prose, function (b) { return b.w.length; });
    c.sents = [];
    c.prose.forEach(function (b) { splitSent(b.t).forEach(function (s) { c.sents.push({ s: s, n: wl(s).length, b: b }); }); });
    var letters = (c.text.match(/\p{L}/gu) || []).length, lat = (c.text.match(/[A-Za-z\u00C0-\u024F]/g) || []).length;
    c.latin = letters ? lat / letters : 0;
    c.en = isEnglishy(c);
    c.live = c.pages.filter(function (p) { return p.live; }).slice(0, LAYOUT_PAGES);
    c.liveImgs = c.imgs.filter(function (i) { return i.live; }).slice(0, 400);
    c.page0 = c.live[0];
    return c;
  }

  /* inline-style helpers shared by several checks */
  function inlineStats(c) {
    if (c._ins) return c._ins;
    var fonts = {}, sizes = {}, colors = {}, tiny = 99, tinyN = 0, boldLen = 0, italLen = 0, undLen = 0, hiLen = 0, aligns = {}, justN = 0, alN = 0;
    c.pages.forEach(function (P) {
      var inH = function (e) { return e.closest && e.closest('h1,h2,h3,h4,h5,h6,th'); };
      [].forEach.call(P.root.querySelectorAll('*'), function (e) {
        if (skipEl(e)) return;
        var st = e.style; if (!st) return;
        var own = txt(e);
        if (st.fontFamily) fonts[st.fontFamily.split(',')[0].replace(/["']/g, '').trim().toLowerCase()] = 1;
        if (e.tagName === 'FONT' && e.getAttribute('face')) fonts[e.getAttribute('face').split(',')[0].trim().toLowerCase()] = 1;
        if (st.fontSize) { sizes[st.fontSize.trim()] = 1; var pt = fontPt(e); if (pt && own.length >= 3) { if (pt < tiny) tiny = pt; if (pt < 9) tinyN++; } }
        if (st.color && own.length >= 3) { var rc = rgbOf(st.color); if (rc) { var k = rc[0] + ',' + rc[1] + ',' + rc[2]; colors[k] = (colors[k] || 0) + own.length; } }
        var p = e.parentElement, pb = p && p.closest && p.closest('b,strong,[style*="font-weight"]');
        if (isBoldEl(e) && !inH(e) && !(pb && isBoldEl(pb))) boldLen += own.length;
        if ((e.tagName === 'I' || e.tagName === 'EM' || st.fontStyle === 'italic') && !(p && p.closest && p.closest('i,em'))) italLen += own.length;
        if ((e.tagName === 'U' || /underline/.test(st.textDecoration || st.textDecorationLine || '')) && !e.closest('a')) undLen += own.length;
        if ((e.tagName === 'MARK' || (st.backgroundColor && !/transparent|rgba\(0, 0, 0, 0\)/.test(st.backgroundColor))) && !/^(TD|TH|TR|TABLE|DIV|P)$/.test(e.tagName)) hiLen += own.length;
        if (BLK.test(e.tagName) && own && !/^(TD|TH|TR|TABLE|UL|OL)$/.test(e.tagName)) {
          var al = (st.textAlign || e.getAttribute('align') || 'left').toLowerCase(); if (al === 'start') al = 'left';
          aligns[al] = (aligns[al] || 0) + 1; alN++; if (al === 'justify') justN++;
        }
      });
    });
    var total = Math.max(1, c.text.length);
    return (c._ins = { fonts: Object.keys(fonts), sizes: Object.keys(sizes), colors: colors, tiny: tiny, tinyN: tinyN, boldPct: boldLen / total, italPct: italLen / total, undPct: undLen / total, hiPct: hiLen / total, aligns: aligns, justN: justN, alN: alN, emph: boldLen + italLen });
  }

  /* English stats (sentence/word counts, syllables, readability) computed once */
  function stats(c) {
    if (c._st) return c._st;
    var W = 0, S = c.sents.length, syllables = 0, complex = 0, chars = 0, long = 0, ly = 0, filler = 0, hedge = 0, vague = 0, trans = 0, passive = 0, longS = 0, conj = 0, sl = [];
    var FILL = /^(very|really|just|quite|basically|actually|literally|simply|totally|definitely|extremely|honestly|truly|absolutely|essentially)$/i,
        HEDGE = /^(maybe|perhaps|might|somewhat|seems|apparently|probably|possibly|presumably|arguably)$/i,
        VAGUE = /^(stuff|somehow|whatever|somewhat|something|anything|things?)$/i;
    var TRANS = /\b(however|therefore|moreover|furthermore|additionally|consequently|meanwhile|for example|for instance|in addition|as a result|in contrast|similarly|finally|firstly|secondly|thus|hence|nevertheless|otherwise|likewise|in conclusion|on the other hand|because|although|while)\b/i;
    var PASS = /\b(is|are|was|were|been|being|be|am)\s+(?:\w+ly\s+)?(\w+ed|made|done|given|shown|taken|known|seen|built|written|found|held|kept|left|paid|sold|told|brought|chosen|driven|spoken)\b/i;
    c.sents.forEach(function (x) { sl.push(x.n); if (x.n > 35) longS++; if (TRANS.test(x.s)) trans++; if (PASS.test(x.s)) passive++; if (/^(and|but|so)\b/i.test(x.s)) conj++; });
    c.prose.forEach(function (b) {
      b.w.forEach(function (w) {
        W++; var lw = w.replace(/[^A-Za-z]/g, ''); chars += lw.length;
        var sy = syl(w); syllables += sy; if (sy >= 3) complex++;
        if (lw.length > 12) long++;
        if (/ly$/i.test(lw) && lw.length > 4) ly++;
        if (FILL.test(w)) filler++; if (HEDGE.test(w)) hedge++; if (VAGUE.test(w)) vague++;
      });
    });
    var mean = S ? W / S : 0, sd = 0;
    if (S) { sl.forEach(function (n) { sd += (n - mean) * (n - mean); }); sd = Math.sqrt(sd / S); }
    var lower = c.prose.map(function (b) { return b.t.toLowerCase(); }).join(' ');
    var count = function (re) { return (lower.match(re) || []).length; };
    var starts = {}; c.sents.forEach(function (x) { var f = (wl(x.s)[0] || '').toLowerCase(); starts[f] = (starts[f] || 0) + 1; });
    var topStart = 0; Object.keys(starts).forEach(function (k) { if (starts[k] > topStart) topStart = starts[k]; });
    var run = 0, maxRun = 0, prev = '';
    c.sents.forEach(function (x) { var f = (wl(x.s)[0] || '').toLowerCase(); run = f === prev ? run + 1 : 1; prev = f; if (run > maxRun) maxRun = run; });
    var ok = S && W;
    return (c._st = {
      W: W, S: S, mean: mean, sd: sd, longS: longS, passive: passive, trans: trans, conj: conj, topStart: topStart, maxRun: maxRun,
      flesch: ok ? 206.835 - 1.015 * (W / S) - 84.6 * (syllables / W) : 0,
      fk: ok ? .39 * (W / S) + 11.8 * (syllables / W) - 15.59 : 0,
      fog: ok ? .4 * ((W / S) + 100 * (complex / W)) : 0,
      cli: ok ? .0588 * (chars / W * 100) - .296 * (S / W * 100) - 15.8 : 0,
      ari: ok ? 4.71 * (chars / W) + .5 * (W / S) - 21.43 : 0,
      avgLen: W ? chars / W : 0, longPct: W ? long / W : 0, lyPct: W ? ly / W : 0, fillPct: W ? filler / W : 0,
      hedgePct: W ? (hedge + count(/\b(sort of|kind of)\b/g)) / W : 0,
      vaguePct: W ? (vague + count(/\ba lot\b|\betc\b/g)) / W : 0,
      jargon: count(/\b(synergy|synergies|paradigm|circle back|low-hanging fruit|think outside the box|move the needle|touch base|deep dive|game[- ]changer|win-win|bleeding edge|leverage[sd]?|ideate|best of breed)\b/g),
      wordy: count(/\b(in order to|due to the fact that|at this point in time|each and every|for the purpose of|in the event that|with regard to|a large number of|it is important to note that|needless to say|in spite of the fact that)\b/g)
    });
  }

  /* ── the checks ── */
  var CHECKS = [];
  function chk(cat, label, pts, fn, neg) { CHECKS.push({ cat: cat, label: label, pts: pts, fn: fn, neg: !!neg }); }
  var pass = function (ok, d) { return [!!ok, d || '']; };
  var wmPages = function (c) { return c.pages.filter(function (p) { return p.wm; }); };
  var emptyPage = function (P) { return !P.blocks.length && !P.root.querySelector('img,table,hr,svg,canvas,iframe,.fw-field,.sc-banner'); };

  /* 1 · Document basics */
  var B = 'Document Basics';
  chk(B, 'Document has a title', 3, function (c) { return pass(c.hasTitle, c.hasTitle ? '“' + c.title + '”' : 'Give the document a name (it is untitled)'); });
  chk(B, 'Title is 5–80 characters long', 1, function (c) { if (!c.hasTitle) return NA('No title'); return pass(c.title.length >= 5 && c.title.length <= 80, c.title.length + ' characters'); });
  chk(B, 'Title is not written in all capitals', 1, function (c) { if (!c.hasTitle) return NA('No title'); var l = c.title.replace(/[^A-Za-z]/g, ''), sh = l.length >= 6 && c.title === c.title.toUpperCase(); return pass(!sh, 'Capitalisation looks ' + (sh ? 'shouty' : 'normal')); });
  chk(B, 'Title has no file-name junk', 1, function (c) { if (!c.hasTitle) return NA('No title'); var bad = /[\\\/:*?"<>|]/.test(c.title) || /\.(docx?|pdf|txt|scd|uscd|html?)$/i.test(c.title); return pass(!bad, bad ? 'Remove slashes, symbols or the file extension' : 'Clean'); });
  chk(B, 'Title has at least two words', 1, function (c) { if (!c.hasTitle) return NA('No title'); return pass(wl(c.title).length >= 2, wl(c.title).length + ' word(s)'); });
  chk(B, 'Title words appear in the body', 2, function (c) {
    if (!c.hasTitle || c.nW < 30) return NA('Needs a title and 30+ words');
    var body = c.text.toLowerCase(), ws = wl(c.title.toLowerCase()).filter(function (w) { return w.length >= 4 && !STOP[w]; });
    if (!ws.length) return NA('Title has no distinctive words');
    var hit = ws.filter(function (w) { return body.indexOf(w) > -1; });
    return pass(hit.length > 0, hit.length + ' of ' + ws.length + ' title words found');
  });
  chk(B, 'Document has real content (50+ words)', 3, function (c) { return pass(c.nW >= 50, c.nW.toLocaleString() + ' words'); });
  chk(B, 'Document is well developed (250+ words)', 2, function (c) { return pass(c.nW >= 250, c.nW.toLocaleString() + ' words'); });
  chk(B, 'Opening paragraph is substantial (15+ words)', 1, function (c) { if (!c.prose.length) return NA('No paragraphs'); return pass(c.prose[0].w.length >= 15, c.prose[0].w.length + ' words'); });
  chk(B, 'No blank pages', 2, function (c) {
    if (c.nPages < 2) return NA('Single page');
    var e = c.pages.filter(emptyPage);
    return pass(!e.length, e.length ? 'Blank: page ' + e.slice(0, 5).map(function (p) { return p.idx + 1; }).join(', ') : c.nPages + ' pages all have content');
  });

  /* 2 · Watermark */
  var WM = 'Watermark';
  chk(WM, 'Document has a watermark', 2, function (c) { var w = wmPages(c); return pass(w.length > 0, w.length ? '“' + w[0].wm + '”' : 'No watermark text set'); });
  chk(WM, 'Watermark text is short (30 characters max)', 1, function (c) { var w = wmPages(c); if (!w.length) return NA('No watermark'); return pass(w[0].wm.length <= 30, w[0].wm.length + ' characters'); });
  chk(WM, 'Watermark appears on every page', 1, function (c) { var w = wmPages(c); if (!w.length || c.nPages < 2) return NA('No watermark or a single page'); return pass(w.length === c.nPages, w.length + ' of ' + c.nPages + ' pages'); });

  /* 3 · Images */
  var IM = 'Images';
  var srcOf = function (i) { return i.el.getAttribute('src') || ''; };
  chk(IM, 'Document has at least one image', 3, function (c) { return pass(c.imgs.length > 0, c.imgs.length + ' image(s)'); });
  chk(IM, 'All images have alt text', 2, function (c) { if (!c.imgs.length) return NA('No images'); var m = c.imgs.filter(function (i) { return !(i.el.getAttribute('alt') || i.el.getAttribute('aria-label') || '').trim(); }); return pass(!m.length, m.length ? m.length + ' of ' + c.imgs.length + ' missing alt text' : 'All described'); });
  chk(IM, 'Alt text is meaningful', 1, function (c) {
    if (!c.imgs.length) return NA('No images');
    var a = c.imgs.map(function (i) { return (i.el.getAttribute('alt') || '').trim(); }).filter(Boolean);
    if (!a.length) return pass(false, 'No alt text to evaluate');
    var bad = a.filter(function (t) { return t.length < 3 || /\.(png|jpe?g|gif|webp|svg)$/i.test(t) || /^(image|img|photo|picture|screenshot)[\s_-]*\d*$/i.test(t); });
    return pass(!bad.length, bad.length + ' vague alt text(s)');
  });
  chk(IM, 'No broken images', 2, function (c) { if (!c.imgs.length) return NA('No images'); var bad = c.imgs.filter(function (i) { return !srcOf(i) || (i.live && i.el.complete && i.el.naturalWidth === 0); }); return pass(!bad.length, bad.length + ' broken'); });
  chk(IM, 'No single image over 3 MB', 1, function (c) { if (!c.imgs.length) return NA('No images'); var big = c.imgs.filter(function (i) { var s = srcOf(i); return /^data:/.test(s) && s.length * .75 > 3e6; }); return pass(!big.length, big.length + ' oversized'); });
  chk(IM, 'Total image data is under 20 MB', 2, function (c) { if (!c.imgs.length) return NA('No images'); var b = sum(c.imgs, function (i) { var s = srcOf(i); return /^data:/.test(s) ? s.length * .75 : 0; }); return pass(b < 20e6, r1(b / 1e6) + ' MB embedded'); });
  chk(IM, 'Images fit inside the page', 1, function (c) { var L = c.liveImgs; if (!L.length) return NA('No visible images'); var bad = L.filter(function (i) { return i.pc.clientWidth && i.el.offsetWidth > i.pc.clientWidth + 2; }); return pass(!bad.length, bad.length + ' overflowing'); });
  chk(IM, 'No tiny images (under 24 px)', 1, function (c) { var L = c.liveImgs.filter(function (i) { return i.el.offsetWidth; }); if (!L.length) return NA('No visible images'); var bad = L.filter(function (i) { return i.el.offsetWidth < 24 || i.el.offsetHeight < 24; }); return pass(!bad.length, bad.length + ' tiny'); });
  chk(IM, 'Images keep their proportions', 1, function (c) {
    var L = c.liveImgs.filter(function (i) { return i.el.naturalWidth && i.el.offsetWidth && i.el.offsetHeight; });
    if (!L.length) return NA('No measurable images');
    var bad = L.filter(function (i) { return Math.abs((i.el.offsetWidth / i.el.offsetHeight) / (i.el.naturalWidth / i.el.naturalHeight) - 1) > .06; });
    return pass(!bad.length, bad.length + ' stretched');
  });
  chk(IM, 'No duplicated images', 1, function (c) { if (c.imgs.length < 2) return NA('Fewer than 2 images'); var seen = {}, d = 0; c.imgs.forEach(function (i) { var s = srcOf(i); if (s.length < 40) return; if (seen[s]) d++; seen[s] = 1; }); return pass(!d, d + ' duplicate(s)'); });
  chk(IM, 'Images use a common format', 1, function (c) {
    if (!c.imgs.length) return NA('No images');
    var bad = c.imgs.filter(function (i) { var s = srcOf(i); return s && !/^data:image\/(png|jpe?g|webp|gif|svg\+xml|avif)/i.test(s) && !/\.(png|jpe?g|webp|gif|svg|avif)(\?|#|$)/i.test(s) && !/^(blob:|https?:)/i.test(s); });
    return pass(!bad.length, bad.length + ' unusual');
  });
  chk(IM, 'No images pointing at local files', 2, function (c) { if (!c.imgs.length) return NA('No images'); var bad = c.imgs.filter(function (i) { return /^(file:|blob:|[a-z]:\\)/i.test(srcOf(i)); }); return pass(!bad.length, bad.length + ' local/temporary source(s)'); });
  chk(IM, 'Image density (images per page)', 3, function (c) {
    if (!c.imgs.length || !c.nPages) return NA('No images');
    var r = c.imgs.length / c.nPages, pen = r > 5 ? 3 : r > 3.5 ? 2 : r > 2.5 ? 1 : 0;
    return [!pen, c.imgs.length + ' images ÷ ' + c.nPages + ' page(s) = ' + r1(r) + ' per page' + (pen ? ' — too many' : ''), pen];
  }, true);
  chk(IM, 'Images outnumber paragraphs', 1, function (c) { if (c.imgs.length < 3) return NA('Fewer than 3 images'); var bad = c.imgs.length > c.prose.length; return [!bad, c.imgs.length + ' images vs ' + c.prose.length + ' paragraphs', bad ? 1 : 0]; }, true);

  /* 4 · Structure */
  var ST = 'Structure';
  var longDoc = function (c) { return c.nW >= 120; };
  chk(ST, 'Has at least one heading', 3, function (c) { if (!longDoc(c)) return NA('Short document'); return pass(c.heads.length > 0, c.heads.length + ' heading(s)'); });
  chk(ST, 'Has a main heading', 2, function (c) { if (!longDoc(c)) return NA('Short document'); var ok = c.heads.some(function (b) { return b.h === 1; }) || (c.blocks[0] && c.blocks[0].h > 0); return pass(ok, ok ? 'Found' : 'No H1 or title-sized heading'); });
  chk(ST, 'Heading levels never skip a step', 1, function (c) {
    var tl = c.blocks.filter(function (b) { return b.hTag; });
    if (tl.length < 2) return NA('Fewer than 2 tagged headings');
    var skips = 0, p = tl[0].hTag; tl.slice(1).forEach(function (b) { if (b.hTag > p + 1) skips++; p = b.hTag; });
    return pass(!skips, skips + ' skipped level(s)');
  });
  chk(ST, 'Only one top-level heading', 1, function (c) { var n = c.heads.filter(function (b) { return b.h === 1; }).length; if (!n) return NA('No top-level heading'); return pass(n === 1, n + ' top-level heading(s)'); });
  chk(ST, 'Headings are concise (100 characters max)', 1, function (c) { if (!c.heads.length) return NA('No headings'); var l = c.heads.filter(function (b) { return b.t.length > 100; }); return pass(!l.length, l.length + ' too long'); });
  chk(ST, 'Headings do not end with a full stop', 1, function (c) { var h = c.blocks.filter(function (b) { return b.hTag || b.h; }); if (!h.length) return NA('No headings'); return pass(!h.some(function (b) { return /\.$/.test(b.t); }), 'Checked ' + h.length); });
  chk(ST, 'Every heading has content beneath it', 1, function (c) {
    if (c.heads.length < 2) return NA('Fewer than 2 headings');
    var empty = 0; c.blocks.forEach(function (b, i) { if (!b.h) return; var n = c.blocks[i + 1]; if (!n || (n.h && n.h <= b.h)) empty++; });
    return pass(!empty, empty + ' empty section(s)');
  });
  chk(ST, 'Long documents have enough headings', 2, function (c) { if (c.nPages < 3) return NA('Fewer than 3 pages'); var need = Math.ceil(c.nPages / 2); return pass(c.heads.length >= need, c.heads.length + ' headings for ' + c.nPages + ' pages (want ' + need + '+)'); });
  chk(ST, 'Headings are unique', 1, function (c) { if (c.heads.length < 2) return NA('Fewer than 2 headings'); var s = {}, d = 0; c.heads.forEach(function (b) { var k = b.t.toLowerCase(); if (s[k]) d++; s[k] = 1; }); return pass(!d, d + ' repeated'); });
  chk(ST, 'Opens with a heading or title line', 1, function (c) { var b = c.blocks[0]; if (!b) return NA('No content'); var ok = b.h > 0 || (b.w.length <= 12 && !/[.!?]$/.test(b.t)); return pass(ok, '“' + b.t.slice(0, 40) + (b.t.length > 40 ? '…' : '') + '”'); });
  chk(ST, 'Uses a list where one helps', 1, function (c) { if (c.nW < 200) return NA('Short document'); var bullets = c.blocks.filter(function (b) { return /^[•▪◦‣\-*–]\s/.test(b.t); }).length; return pass(c.lists.length + bullets > 0, c.lists.length + ' list(s)'); });
  chk(ST, 'Lists have at least two items', 1, function (c) { if (!c.lists.length) return NA('No lists'); var bad = c.lists.filter(function (l) { return l.querySelectorAll(':scope > li').length < 2; }); return pass(!bad.length, bad.length + ' single-item list(s)'); });
  chk(ST, 'Lists are not nested deeper than 3 levels', 1, function (c) {
    if (!c.lists.length) return NA('No lists');
    var deep = 0; c.lists.forEach(function (l) { var d = 0, p = l; while (p && p.parentElement) { p = p.parentElement; if (/^(UL|OL)$/.test(p.tagName)) d++; } if (d >= 3) deep++; });
    return pass(!deep, deep + ' too deep');
  });
  chk(ST, 'Table of contents for longer documents', 1, function (c) {
    if (c.nPages < 5) return NA('Fewer than 5 pages');
    var has = /table of contents|^\s*contents\s*$/im.test(c.text) || c.pages.some(function (p) { return p.root.querySelector('[class*="toc"],[id*="toc"]'); });
    return pass(has, has ? 'Found' : 'None found');
  });
  chk(ST, 'Average paragraph is 150 words or fewer', 2, function (c) { if (c.prose.length < 3) return NA('Fewer than 3 paragraphs'); var a = c.proseWords / c.prose.length; return pass(a <= 150, r1(a) + ' words on average'); });
  chk(ST, 'No paragraph is over 300 words', 1, function (c) { if (c.prose.length < 3) return NA('Fewer than 3 paragraphs'); var big = c.prose.filter(function (b) { return b.w.length > 300; }); return pass(!big.length, big.length + ' very long'); });
  chk(ST, 'Sections are balanced', 1, function (c) {
    if (c.heads.length < 3 || c.nW < 300) return NA('Needs 3+ headings and 300+ words');
    var secs = [], cur = 0; c.blocks.forEach(function (b) { if (b.h) { secs.push(cur); cur = 0; } else cur += b.w.length; }); secs.push(cur);
    var mx = Math.max.apply(null, secs);
    return pass(mx / c.nW <= .6, 'Largest section holds ' + Math.round(mx / c.nW * 100) + '% of the text');
  });
  chk(ST, 'Mixes content types in longer documents', 1, function (c) {
    if (c.nW < 400) return NA('Under 400 words');
    var k = (c.tables.length ? 1 : 0) + (c.lists.length ? 1 : 0) + (c.imgs.length ? 1 : 0) + (c.heads.length ? 1 : 0);
    return pass(k >= 1, k + ' type(s) besides plain text');
  });

  /* 5 · Typography & formatting */
  var TY = 'Typography';
  chk(TY, 'Uses three or fewer font families', 2, function (c) { var f = inlineStats(c).fonts; return pass(f.length <= 3, (f.length || 1) + ' font famil' + (f.length <= 1 ? 'y' : 'ies')); });
  chk(TY, 'Uses six or fewer font sizes', 1, function (c) { var s = inlineStats(c).sizes; return pass(s.length <= 6, (s.length || 1) + ' size(s)'); });
  chk(TY, 'Body text size is readable (9–16 pt)', 1, function (c) {
    var b = c.prose.filter(function (x) { return x.el && x.el.isConnected; })[0];
    if (!b) return NA('No visible paragraph');
    var px = parseFloat(getComputedStyle(b.el).fontSize); if (!px) return NA('Could not measure');
    var pt = px * .75; return pass(pt >= 9 && pt <= 16, r1(pt) + ' pt');
  });
  var lsv = function () { var e = $('lineSpacing'); return e ? parseFloat(e.value) : NaN; };
  chk(TY, 'Line spacing is between 1.0 and 2.0', 1, function () { var v = lsv(); if (isNaN(v)) return NA('Not set'); return pass(v >= 1 && v <= 2, v + '×'); });
  chk(TY, 'Line spacing is at least 1.15', 1, function () { var v = lsv(); if (isNaN(v)) return NA('Not set'); return pass(v >= 1.15, v + '×'); });
  chk(TY, 'Page margins are 1–4 cm', 1, function () { var e = $('pageMargin'), v = e ? parseFloat(e.value) : NaN; if (isNaN(v)) return NA('Not set'); return pass(v >= 1 && v <= 4, v + ' cm'); });
  chk(TY, 'Word spacing is not extreme', 1, function () { var e = $('wordSpacing'), v = e ? parseFloat(e.value) : NaN; if (isNaN(v)) return NA('Not set'); return pass(v >= -1 && v <= 3, v + ''); });
  chk(TY, 'Uses six or fewer text colours', 1, function (c) { var n = Object.keys(inlineStats(c).colors).length; return pass(n <= 6, n + ' colour(s)'); });
  chk(TY, 'Text contrast meets 4.5 : 1', 3, function (c) {
    var P = c.page0; if (!P) return NA('No visible page');
    var bg = rgbOf(getComputedStyle(P.el).backgroundColor); if (!bg || bg[3] < .9) bg = [255, 255, 255, 1];
    var base = rgbOf(getComputedStyle(P.pc).color), worst = 99, who = '';
    if (base && c.nW) { worst = contrast(base, bg); who = 'default text'; }
    var cols = inlineStats(c).colors;
    Object.keys(cols).forEach(function (k) { if (cols[k] < 12) return; var p = k.split(',').map(Number), r = contrast(p, bg); if (r < worst) { worst = r; who = 'rgb(' + k + ')'; } });
    if (worst === 99) return NA('No text to measure');
    return pass(worst >= 4.5, 'Lowest ratio ' + r1(worst) + ' : 1' + (who ? ' (' + who + ')' : ''));
  });
  chk(TY, 'No tiny text (under 9 pt)', 2, function (c) { var s = inlineStats(c); return pass(!s.tinyN, s.tinyN ? s.tinyN + ' run(s), smallest ' + r1(s.tiny) + ' pt' : 'Nothing below 9 pt'); });
  chk(TY, 'Bold is not overused (25% max)', 1, function (c) { var p = inlineStats(c).boldPct; return pass(p <= .25, Math.round(p * 100) + '% of text'); });
  chk(TY, 'Italics are not overused (20% max)', 1, function (c) { var p = inlineStats(c).italPct; return pass(p <= .2, Math.round(p * 100) + '% of text'); });
  chk(TY, 'Underline is kept for links (5% max)', 1, function (c) { var p = inlineStats(c).undPct; return pass(p <= .05, Math.round(p * 100) + '% of text'); });
  chk(TY, 'ALL-CAPS words are rare (8% max)', 1, function (c) {
    if (c.latin < .6 || c.nW < 50) return NA('Needs 50+ Latin-script words');
    var n = c.words.filter(function (w) { return w.length >= 4 && /^[A-Z]+$/.test(w); }).length;
    return pass(n / c.nW <= .08, n + ' capitalised word(s)');
  });
  chk(TY, 'Text alignment is consistent', 1, function (c) {
    var s = inlineStats(c); if (!s.alN) return NA('No text');
    var k = Object.keys(s.aligns).filter(function (a) { return s.aligns[a] > s.alN * .05; });
    return pass(k.length <= 2, k.join(', ') || 'left');
  });
  chk(TY, 'Highlighting is used sparingly (10% max)', 1, function (c) { var p = inlineStats(c).hiPct; return pass(p <= .1, Math.round(p * 100) + '% highlighted'); });
  chk(TY, 'Uses emphasis (bold or italic) at least once', 1, function (c) { if (c.nW < 300) return NA('Under 300 words'); var e = inlineStats(c).emph > 0; return pass(e || c.heads.length > 0, 'Emphasis ' + (e ? 'present' : 'missing')); });

  /* 6 · Writing quality */
  var WQ = 'Writing Quality';
  var textCount = function (c, re) { var m = c.text.match(re); return m ? m.length : 0; };
  chk(WQ, 'No repeated words in a row', 2, function (c) {
    if (c.nW < 20) return NA('Under 20 words');
    var n = 0, ex = '';
    c.blocks.forEach(function (b) { var m = b.t.match(/(?:^|[^\p{L}])(\p{L}{2,})\s+\1(?![\p{L}])/giu); if (m) m.forEach(function (x) { if (/^\W*(had had|that that)\W*$/i.test(x)) return; n++; if (!ex) ex = x.trim(); }); });
    return pass(!n, n ? n + ' found, e.g. “' + ex + '”' : 'None');
  });
  chk(WQ, 'Words are not overused (10 or fewer per 100 words)', 2, function (c) {
    var all = [], pos = {}, over = {}, d = 0, worst = '', wn = 0;
    c.blocks.forEach(function (b) { if (b.h) return; b.w.forEach(function (w) { all.push(w.toLowerCase()); }); });
    if (all.length < 100) return NA('Under 100 words of text');
    for (var i = 0; i < all.length; i++) {
      var w = all[i];
      if (w.length < 4 || STOP[w] || /['’\-]/.test(w)) continue;
      var a = pos[w] || (pos[w] = []); a.push(i);
      while (a[0] <= i - 100) a.shift();
      if (a.length > 10) { if (!over[w]) { over[w] = 1; d++; } if (a.length > wn) { wn = a.length; worst = w; } }
    }
    return [!d, d ? d + ' word' + (d === 1 ? '' : 's') + ' overused, e.g. “' + worst + '” ' + wn + '× in 100 words' : 'No word appears more than 10 times in any 100 words', Math.min(2, d * 0.5)];
  }, true);
  chk(WQ, 'No double spaces between words', 1, function (c) { if (c.nW < 20) return NA('Under 20 words'); var n = 0; c.blocks.forEach(function (b) { if (/\S {2,}\S/.test(b.raw)) n++; }); return pass(!n, n + ' line(s) with extra spaces'); });
  chk(WQ, 'No space before punctuation', 1, function (c) { if (c.nW < 20) return NA('Under 20 words'); var n = textCount(c, /[\p{L}\p{N}]\s[,.;:!?](?=\s|$)/gu); return pass(!n, n + ' found'); });
  chk(WQ, 'A space follows commas and full stops', 1, function (c) { if (c.nW < 20) return NA('Under 20 words'); var n = (c.clean.match(/\p{Ll}{2}[,;:]\p{L}/gu) || []).length + (c.clean.match(/\p{Ll}{2}\.\p{Lu}\p{Ll}/gu) || []).length; return pass(!n, n + ' missing'); });
  chk(WQ, 'No stray repeated punctuation (!!, ??, ,,)', 1, function (c) { var n = textCount(c, /([!?,;:])\1+/g); return pass(!n, n + ' found'); });
  chk(WQ, 'Exclamation marks are used sparingly', 1, function (c) { if (c.nW < 50) return NA('Under 50 words'); var n = textCount(c, /!/g); return pass(n / c.nW * 100 <= 1, n + ' in ' + c.nW + ' words'); });
  chk(WQ, 'Ellipses are used sparingly', 1, function (c) { var n = textCount(c, /\.{3}|\u2026/g); return pass(n <= 3, n + ' found'); });
  chk(WQ, 'Quotation marks are consistent', 1, function (c) { var s = textCount(c, /"/g), cu = textCount(c, /[\u201c\u201d]/g); if (!s && !cu) return NA('No quotation marks'); return pass(!(s && cu), s && cu ? 'Mixes straight and curly quotes' : 'One style used'); });
  chk(WQ, 'Brackets and quotation marks are balanced', 1, function (c) {
    var bad = [], cnt = function (ch) { return c.text.split(ch).length - 1; };
    if (cnt('(') !== cnt(')')) bad.push('( )'); if (cnt('[') !== cnt(']')) bad.push('[ ]'); if (cnt('{') !== cnt('}')) bad.push('{ }');
    if (cnt('\u201c') !== cnt('\u201d')) bad.push('“ ”'); if (cnt('"') % 2) bad.push('" "');
    return pass(!bad.length, bad.length ? 'Unbalanced: ' + bad.join(' ') : 'Balanced');
  });
  chk(WQ, 'No duplicated paragraphs', 2, function (c) { if (c.prose.length < 2) return NA('Fewer than 2 paragraphs'); var s = {}, d = 0; c.prose.forEach(function (b) { if (b.w.length < 8) return; var k = b.t.toLowerCase(); if (s[k]) d++; s[k] = 1; }); return pass(!d, d + ' repeated'); });
  chk(WQ, 'No duplicated sentences', 1, function (c) { if (c.sents.length < 4) return NA('Fewer than 4 sentences'); var s = {}, d = 0; c.sents.forEach(function (x) { if (x.n < 6) return; var k = x.s.toLowerCase(); if (s[k]) d++; s[k] = 1; }); return pass(!d, d + ' repeated'); });
  chk(WQ, 'Paragraphs hold a sensible number of sentences', 1, function (c) { if (c.prose.length < 3) return NA('Fewer than 3 paragraphs'); var a = c.sents.length / c.prose.length; return pass(a >= 1.5 && a <= 10, r1(a) + ' sentences per paragraph'); });
  chk(WQ, 'No “Lorem ipsum” filler text', 2, function (c) { var n = /lorem ipsum|dolor sit amet|consectetur adipiscing/i.test(c.text); return pass(!n, n ? 'Filler text found' : 'None'); });
  chk(WQ, 'No unfilled [placeholders] or {{template}} markers', 2, function (c) { var m = c.text.match(/\[[A-Za-z][\w ._-]{0,30}\]|\{\{[^}]*\}\}|<<[^>]+>>|%[A-Z_]{3,}%/g) || []; return pass(!m.length, m.length ? m.length + ' left, e.g. ' + m[0] : 'None'); });
  chk(WQ, 'No TODO / TBD / FIXME left in the text', 1, function (c) { var m = c.text.match(/\b(TODO|TBD|FIXME|XXX|WIP)\b/g) || []; return pass(!m.length, m.length + ' found'); });
  chk(WQ, 'No stray “undefined” or “NaN” text', 1, function (c) { var m = c.text.match(/\b(undefined|NaN)\b|\[object Object\]/g) || []; return pass(!m.length, m.length + ' found'); });
  chk(WQ, 'No visible HTML entities (&amp;, &nbsp;)', 1, function (c) { var m = c.text.match(/&(amp|nbsp|lt|gt|quot|#\d+);/g) || []; return pass(!m.length, m.length + ' found'); });
  var TYPO_SET = {};
  'teh recieve recieved definately seperate occured occurence untill wich alot thier adress accomodate begining beleive calender enviroment goverment independant neccessary necesary occassion publically refered succesful sucessful tommorow truely wierd freind foriegn grammer harrass immediatly knowlege liason millenium noticable persistant posession priviledge reccomend recomend relevent tendancy tounge vaccum writting existance arguement accross agressive apparant basicly collegue comming concious dissapoint embarass excercise familar gaurd happend hieght intresting lenght maintainance mispell neice occuring oppurtunity paralel peice rythm speach strenght suprise usefull'.split(' ').forEach(function (w) { TYPO_SET[w] = 1; });
  chk(WQ, 'No common spelling slip-ups', 2, function (c) {
    if (c.latin < .5 || c.nW < 20) return NA('Needs 20+ Latin-script words');
    var hit = []; c.words.forEach(function (w) { var l = w.toLowerCase(); if (TYPO_SET[l] && hit.indexOf(l) < 0) hit.push(l); });
    return pass(!hit.length, hit.length ? hit.slice(0, 4).join(', ') : 'None');
  });
  chk(WQ, 'No “could of / should of / would of”', 1, function (c) { var n = textCount(c, /\b(could|should|would|must) of\b/gi); return pass(!n, n + ' found'); });
  chk(WQ, 'No misplaced apostrophes (its’, your’s…)', 1, function (c) { var m = (c.text.match(/\b(its'|your's|their's|her's|our's|hers')(?=\s|[.,;:!?]|$)/gi) || []).length; return pass(!m, m + ' found'); });
  chk(WQ, 'Sentences start with a capital letter', 2, function (c) {
    if (c.latin < .75 || c.sents.length < 5) return NA('Needs 5+ Latin-script sentences');
    var L = c.sents.filter(function (x) { return /^["“(\[]*[A-Za-z]/.test(x.s); }), up = L.filter(function (x) { return /^["“(\[]*[A-Z]/.test(x.s); }).length;
    if (!L.length) return NA('No sentences');
    return pass(up / L.length >= .9, Math.round(up / L.length * 100) + '% start with a capital');
  });
  chk(WQ, 'Paragraphs start with a capital letter', 1, function (c) {
    if (c.latin < .75 || c.prose.length < 3) return NA('Needs 3+ Latin-script paragraphs');
    var L = c.prose.filter(function (b) { return /^[A-Za-z]/.test(b.t); }), low = L.filter(function (b) { return /^[a-z]/.test(b.t); }).length;
    return pass(!L.length || low / L.length <= .1, low + ' start in lowercase');
  });
  chk(WQ, 'Paragraphs end with punctuation', 1, function (c) {
    var L = c.prose.filter(function (b) { return b.w.length >= 8; }); if (L.length < 3) return NA('Fewer than 3 full paragraphs');
    var ok = L.filter(function (b) { return /[.!?:;\u2026\u0964"”')\]]$/.test(b.t); }).length;
    return pass(ok / L.length >= .8, Math.round(ok / L.length * 100) + '% end properly');
  });
  chk(WQ, 'The word “I” is capitalised', 1, function (c) { if (c.latin < .75) return NA('Not Latin-script text'); var n = textCount(c, /(?:^|[\s(])i(?=[\s,.!?;:]|$)/g); return pass(!n, n + ' lowercase “i”'); });
  chk(WQ, 'Spacing after full stops is consistent', 1, function (c) {
    var one = 0, two = 0; c.blocks.forEach(function (b) { two += (b.raw.match(/[a-z]\. {2,}[A-Z]/g) || []).length; one += (b.raw.match(/[a-z]\. [A-Z]/g) || []).length; });
    if (one + two < 2) return NA('Too few sentences');
    return pass(!(one && two), one && two ? 'Mixes single and double spaces' : 'Consistent');
  });
  chk(WQ, 'Date formats are consistent', 1, function (c) {
    var pats = { num: /\b\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}\b/g, iso: /\b\d{4}-\d{2}-\d{2}\b/g, us: /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.? \d{1,2}(?:st|nd|rd|th)?,? \d{4}\b/g, eu: /\b\d{1,2}(?:st|nd|rd|th)? (?:of )?(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]* \d{4}\b/g };
    var used = [], total = 0; Object.keys(pats).forEach(function (k) { var n = textCount(c, pats[k]); if (n) { used.push(k); total += n; } });
    if (total < 2) return NA('Fewer than 2 dates');
    return pass(used.length < 2, used.length + ' date style(s)');
  });

  /* 7 · Readability (English prose) */
  var RD = 'Readability';
  var needEn = function (c, n) { if (!c.en) return NA(c.latin < .75 ? 'Needs mostly Latin-script text' : 'Needs 100+ words of prose'); if (n && c.sents.length < n) return NA('Needs ' + n + '+ sentences'); return null; };
  var rd = function (label, pts, minS, fn) { chk(RD, label, pts, function (c) { var n = needEn(c, minS); if (n) return n; return fn(stats(c), c); }); };
  rd('Average sentence is 25 words or fewer', 2, 3, function (s) { return pass(s.mean <= 25, r1(s.mean) + ' words per sentence'); });
  rd('Few very long sentences (10% max over 35 words)', 1, 5, function (s) { return pass(s.longS / s.S <= .1, s.longS + ' of ' + s.S); });
  rd('Sentence length varies', 1, 8, function (s) { return pass(s.sd >= 4, 'Std. deviation ' + r1(s.sd)); });
  rd('Flesch reading ease is 45 or higher', 2, 3, function (s) { return pass(s.flesch >= 45, 'Score ' + Math.round(s.flesch)); });
  rd('Flesch–Kincaid grade is 12 or lower', 1, 3, function (s) { return pass(s.fk <= 12, 'Grade ' + r1(s.fk)); });
  rd('Gunning Fog index is 14 or lower', 1, 3, function (s) { return pass(s.fog <= 14, 'Index ' + r1(s.fog)); });
  rd('Coleman–Liau index is 14 or lower', 1, 3, function (s) { return pass(s.cli <= 14, 'Index ' + r1(s.cli)); });
  rd('Automated Readability Index is 14 or lower', 1, 3, function (s) { return pass(s.ari <= 14, 'Index ' + r1(s.ari)); });
  rd('Vocabulary is varied', 1, 0, function (s, c) { var seen = {}, N = Math.min(c.words.length, 3000); for (var i = 0; i < N; i++) seen[c.words[i].toLowerCase()] = 1; var v = Object.keys(seen).length / Math.sqrt(N); return pass(v >= 6, 'Root TTR ' + r1(v)); });
  rd('Words are not overly long (6.2 letters on average)', 1, 0, function (s) { return pass(s.avgLen <= 6.2, r1(s.avgLen) + ' letters'); });
  rd('Few very long words (4% max over 12 letters)', 1, 0, function (s) { return pass(s.longPct <= .04, r1(s.longPct * 100) + '%'); });
  rd('Passive voice is limited (25% of sentences max)', 1, 5, function (s) { return pass(s.passive / s.S <= .25, Math.round(s.passive / s.S * 100) + '% of sentences'); });
  rd('Adverbs are limited (5% of words max)', 1, 0, function (s) { return pass(s.lyPct <= .05, r1(s.lyPct * 100) + '%'); });
  rd('Filler words are limited (2% max)', 1, 0, function (s) { return pass(s.fillPct <= .02, r1(s.fillPct * 100) + '%'); });
  rd('Hedging words are limited (2% max)', 1, 0, function (s) { return pass(s.hedgePct <= .02, r1(s.hedgePct * 100) + '%'); });
  rd('Vague words are limited (1.5% max)', 1, 0, function (s) { return pass(s.vaguePct <= .015, r1(s.vaguePct * 100) + '%'); });
  rd('Business jargon is avoided', 1, 0, function (s) { return pass(s.jargon <= 1, s.jargon + ' buzzword(s)'); });
  rd('Wordy phrases are avoided', 1, 0, function (s) { return pass(s.wordy <= 2, s.wordy + ' wordy phrase(s)'); });
  rd('Transition words connect the ideas', 1, 10, function (s) { return pass(s.trans / s.S >= .08, Math.round(s.trans / s.S * 100) + '% of sentences'); });
  rd('Sentences do not all start the same way', 1, 8, function (s) { return pass(s.maxRun < 4 && s.topStart / s.S <= .3, 'Most common opener: ' + Math.round(s.topStart / s.S * 100) + '%'); });
  rd('Few sentences start with And / But / So (10% max)', 1, 8, function (s) { return pass(s.conj / s.S <= .1, Math.round(s.conj / s.S * 100) + '%'); });
  rd('Content words are not repeated within a few words', 1, 0, function (s, c) {
    var hits = 0, tot = 0;
    c.prose.forEach(function (b) {
      var w = b.w.map(function (x) { return x.toLowerCase(); }); tot += w.length;
      for (var i = 0; i < w.length; i++) { if (w[i].length < 5 || STOP[w[i]]) continue; for (var j = i + 1; j <= i + 6 && j < w.length; j++) if (w[j] === w[i]) { hits++; break; } }
    });
    var rate = tot ? hits / tot * 1000 : 0;
    return pass(rate <= 8, r1(rate) + ' per 1,000 words');
  });
  rd('No phrase is repeated over and over', 1, 0, function (s, c) {
    var tri = {}, mx = 0, w = c.words.slice(0, 20000).map(function (x) { return x.toLowerCase(); });
    for (var i = 0; i + 2 < w.length; i++) { if (STOP[w[i]] && STOP[w[i + 1]] && STOP[w[i + 2]]) continue; var k = w[i] + ' ' + w[i + 1] + ' ' + w[i + 2]; tri[k] = (tri[k] || 0) + 1; if (tri[k] > mx) mx = tri[k]; }
    return pass(mx < 5, 'Most repeated phrase appears ' + mx + '×');
  });

  /* 8 · Proofing tools (uses the Assistive Writing helpers when they're switched on) */
  var PR = 'Proofing';
  var awOn = function () { return typeof AW !== 'undefined'; };
  chk(PR, 'Spelling matches the dictionary (2% unknown max)', 3, function (c) {
    if (!awOn() || !AW.dictLoaded || !AW.dictionary) return NA('Turn on Spell Check to load the dictionary');
    var tot = 0, bad = 0; c.words.forEach(function (w) { if (/^[a-z]{3,}$/.test(w)) { tot++; if (!AW.dictionary.has(w)) bad++; } });
    if (tot < 30) return NA('Under 30 lowercase words');
    return pass(bad / tot <= .02, bad + ' of ' + tot + ' words unknown (' + r1(bad / tot * 100) + '%)');
  });
  chk(PR, 'No offensive words flagged', 2, function () {
    if (!awOn() || !AW.offensiveEnabled) { var o = $('awOffensive'); if (!o || !o.checked) return NA('Turn on Avoid Offensive Content'); }
    var n = $('editorArea').querySelectorAll('.offensive-word').length; return pass(!n, n + ' flagged');
  });
  chk(PR, 'No spelling or grammar underlines pending', 2, function () {
    var g = $('awGrammarCheck'); if (!awOn() || !(AW.spellCheck || (g && g.checked))) return NA('Turn on Spell or Grammar Check');
    var n = $('editorArea').querySelectorAll('.spell-error,.grammar-error').length; return pass(!n, n + ' underlined');
  });

  /* 9 · Links */
  var LK = 'Links';
  chk(LK, 'Links have valid targets', 2, function (c) { if (!c.links.length) return NA('No links'); var bad = c.links.filter(function (a) { var h = (a.getAttribute('href') || '').trim(); return !h || h === '#' || /^javascript:/i.test(h); }); return pass(!bad.length, bad.length + ' of ' + c.links.length + ' broken'); });
  chk(LK, 'Links use HTTPS', 1, function (c) { var ext = c.links.filter(function (a) { return /^https?:/i.test(a.getAttribute('href') || ''); }); if (!ext.length) return NA('No web links'); var ins = ext.filter(function (a) { return /^http:/i.test(a.getAttribute('href')); }); return pass(!ins.length, ins.length + ' insecure'); });
  chk(LK, 'Link text is descriptive', 1, function (c) { if (!c.links.length) return NA('No links'); var bad = c.links.filter(function (a) { var t = txt(a); return t.length < 3 || /^(click here|here|link|this|read more|more|url)$/i.test(t) || (/^https?:/i.test(t) && t.length > 70); }); return pass(!bad.length, bad.length + ' vague'); });
  chk(LK, 'No bare web addresses in plain text', 1, function (c) { var urls = (c.text.match(/https?:\/\/\S+/g) || []).length, linked = c.links.filter(function (a) { return /^https?:/i.test(txt(a)); }).length, bare = Math.max(0, urls - linked); if (!urls) return NA('No web addresses'); return pass(!bare, bare + ' not linked'); });
  chk(LK, 'Email links are well formed', 1, function (c) { var m = c.links.filter(function (a) { return /^mailto:/i.test(a.getAttribute('href') || ''); }); if (!m.length) return NA('No email links'); var bad = m.filter(function (a) { return !/^mailto:[^@\s]+@[^@\s]+\.[^@\s]+/i.test(a.getAttribute('href')); }); return pass(!bad.length, bad.length + ' malformed'); });
  chk(LK, 'Link density (links per 100 words)', 2, function (c) {
    if (c.nW < 100 || !c.links.length) return NA('No links or under 100 words');
    var r = c.links.length / c.nW * 100, pen = r > 6 ? 2 : r > 4 ? 1 : 0;
    return [!pen, r1(r) + ' links per 100 words' + (pen ? ' — very link-heavy' : ''), pen];
  }, true);

  /* 10 · Tables */
  var TB = 'Tables';
  var cells = function (t) { return [].slice.call(t.el.querySelectorAll('td,th')); };
  chk(TB, 'Tables have header cells', 2, function (c) {
    if (!c.tables.length) return NA('No tables');
    var bad = c.tables.filter(function (t) { if (t.el.querySelector('th')) return false; var r = t.el.querySelector('tr'); if (!r) return true; return ![].slice.call(r.children).every(function (td) { return td.querySelector('b,strong') || isBoldEl(td); }); });
    return pass(!bad.length, bad.length + ' of ' + c.tables.length + ' without a header row');
  });
  chk(TB, 'Tables have few empty cells (25% max)', 1, function (c) { if (!c.tables.length) return NA('No tables'); var bad = c.tables.filter(function (t) { var cs = cells(t); if (cs.length < 4) return false; return cs.filter(function (x) { return !txt(x) && !x.querySelector('img'); }).length / cs.length > .25; }); return pass(!bad.length, bad.length + ' mostly empty'); });
  chk(TB, 'Tables fit inside the page', 2, function (c) { var L = c.tables.filter(function (t) { return t.live && t.pc.clientWidth; }); if (!L.length) return NA('No visible tables'); var bad = L.filter(function (t) { return t.el.offsetWidth > t.pc.clientWidth + 2; }); return pass(!bad.length, bad.length + ' overflowing'); });
  chk(TB, 'Table rows have consistent column counts', 1, function (c) {
    if (!c.tables.length) return NA('No tables');
    var bad = c.tables.filter(function (t) { var w = [].slice.call(t.el.rows || []).map(function (r) { return sum([].slice.call(r.cells), function (x) { return x.colSpan || 1; }); }); return w.length && w.some(function (n) { return n !== w[0]; }); });
    return pass(!bad.length, bad.length + ' uneven');
  });
  chk(TB, 'Table borders are visible', 1, function (c) {
    if (!c.tables.length) return NA('No tables');
    var bad = c.tables.filter(function (t) { var x = cells(t)[0]; if (!x) return false; if (t.live) return getComputedStyle(x).borderTopStyle === 'none' && !(parseInt(t.el.getAttribute('border')) > 0); var b = x.style.border || x.style.borderTop; return !b && !(parseInt(t.el.getAttribute('border')) > 0); });
    return pass(!bad.length, bad.length + ' borderless');
  });
  chk(TB, 'No completely empty tables', 1, function (c) { if (!c.tables.length) return NA('No tables'); var bad = c.tables.filter(function (t) { return !txt(t.el) && !t.el.querySelector('img'); }); return pass(!bad.length, bad.length + ' empty'); });
  chk(TB, 'Tables have 10 columns or fewer', 1, function (c) { if (!c.tables.length) return NA('No tables'); var bad = c.tables.filter(function (t) { var r = t.el.rows && t.el.rows[0]; return r && sum([].slice.call(r.cells), function (x) { return x.colSpan || 1; }) > 10; }); return pass(!bad.length, bad.length + ' too wide'); });

  /* 11 · Page layout */
  var PL = 'Page Layout';
  chk(PL, 'Page numbers are switched on', 2, function (c) { if (c.nPages < 2) return NA('Single page'); var on = typeof S !== 'undefined' && S.pageNumbering && S.pageNumbering.enabled; return pass(on, on ? 'Enabled' : 'Off for a ' + c.nPages + '-page document'); });
  var hasLetters = function (s) { return (s.match(/\p{L}/gu) || []).length >= 2; };
  chk(PL, 'A header is present', 1, function (c) { if (c.nPages < 2) return NA('Single page'); var n = c.pages.filter(function (p) { return hasLetters(p.hd); }).length; return pass(n > 0, n + ' page(s) with header text'); });
  chk(PL, 'A footer is present', 1, function (c) { if (c.nPages < 2) return NA('Single page'); var n = c.pages.filter(function (p) { return hasLetters(p.ft); }).length; return pass(n > 0, n + ' page(s) with footer text'); });
  chk(PL, 'Header and footer text are brief (120 characters)', 1, function (c) { var L = c.pages.filter(function (p) { return p.hd || p.ft; }); if (!L.length) return NA('No header or footer text'); var bad = L.filter(function (p) { return p.hd.length > 120 || p.ft.length > 120; }); return pass(!bad.length, bad.length + ' too long'); });
  chk(PL, 'Content stays inside the page', 2, function (c) {
    var L = c.live.filter(function (p) { return p.pc.clientHeight; }); if (!L.length) return NA('No visible pages');
    var bad = L.filter(function (p) { return p.pc.scrollHeight > p.pc.clientHeight + 4; });
    return pass(!bad.length, bad.length ? 'Overflow on page ' + bad.slice(0, 5).map(function (p) { return p.idx + 1; }).join(', ') : 'No overflow');
  });
  chk(PL, 'No heading stranded at the bottom of a page', 1, function (c) {
    if (c.nPages < 2) return NA('Single page');
    var n = 0; c.pages.forEach(function (p, i) { var last = p.blocks[p.blocks.length - 1], nx = c.pages[i + 1]; if (last && last.h && nx && nx.blocks.length) n++; });
    return pass(!n, n + ' stranded');
  });
  chk(PL, 'Pages are reasonably filled (40% on average)', 1, function (c) {
    var L = c.live.filter(function (p, i) { return p.pc.clientHeight && i < c.pages.length - 1; }); if (L.length < 2) return NA('Needs 3+ visible pages');
    var f = L.map(function (p) { var mb = 0; [].forEach.call(p.pc.children, function (k) { mb = Math.max(mb, k.offsetTop + k.offsetHeight); }); return Math.min(1, mb / p.pc.clientHeight); });
    var a = sum(f) / f.length; return pass(a >= .4, Math.round(a * 100) + '% filled on average');
  });
  chk(PL, 'Words per page are between 100 and 900', 1, function (c) { if (c.nPages < 2 || c.imgs.length >= c.nPages) return NA('Single page or image-led'); var a = c.nW / c.nPages; return pass(a >= 100 && a <= 900, Math.round(a) + ' words per page'); });
  chk(PL, 'Page background is print-friendly (light)', 1, function (c) { var P = c.page0; if (!P) return NA('No visible page'); var bg = rgbOf(getComputedStyle(P.el).backgroundColor); if (!bg || bg[3] < .9) return pass(true, 'Plain / transparent'); return pass(lum(bg) >= .6, 'Luminance ' + r1(lum(bg))); });

  /* 12 · Accessibility */
  var AC = 'Accessibility';
  chk(AC, 'Document language is declared', 1, function () { var l = (document.documentElement.getAttribute('lang') || '').trim(); return pass(!!l, l ? l : 'No lang attribute'); });
  chk(AC, 'Text is not almost entirely justified', 1, function (c) { var s = inlineStats(c); if (s.alN < 5) return NA('Too little text'); return pass(s.justN / s.alN <= .8, Math.round(s.justN / s.alN * 100) + '% justified'); });

  /* 13 · Privacy & safety (penalties only) */
  var PV = 'Privacy & Safety';
  chk(PV, 'No payment-card numbers', 3, function (c) {
    var m = (c.text.match(/\b(?:\d[ -]?){12,18}\d\b/g) || []).filter(function (x) { var d = x.replace(/\D/g, ''); return d.length >= 13 && d.length <= 19 && !/^(\d)\1+$/.test(d) && luhn(d); });
    return [!m.length, m.length ? m.length + ' card-like number(s)' : 'None found', m.length ? 3 : 0];
  }, true);
  chk(PV, 'No national-ID-style numbers', 2, function (c) { var n = textCount(c, /\b\d{3}-\d{2}-\d{4}\b/g); return [!n, n + ' found', n ? 2 : 0]; }, true);
  chk(PV, 'No API keys or secrets', 3, function (c) { var n = textCount(c, /\b(?:sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{30,}|AIza[0-9A-Za-z_-]{30,}|xox[abp]-[A-Za-z0-9-]{10,})\b|-----BEGIN [A-Z ]*PRIVATE KEY-----/g); return [!n, n + ' found', n ? 3 : 0]; }, true);
  chk(PV, 'No visible passwords', 2, function (c) { var n = textCount(c, /\b(password|passwd|pwd|passcode)\s*[:=]\s*\S+/gi); return [!n, n + ' found', n ? 2 : 0]; }, true);
  chk(PV, 'No local file-system paths', 1, function (c) { var n = textCount(c, /\b[A-Za-z]:\\(?:Users|Documents|Windows|Program)[^\s]*|\/(?:home|Users)\/[\w.-]+\//g); return [!n, n + ' found', n ? 1 : 0]; }, true);
  chk(PV, 'No insecure (http) image sources', 1, function (c) { if (!c.imgs.length) return NA('No images'); var n = c.imgs.filter(function (i) { return /^http:/i.test(srcOf(i)); }).length; return [!n, n + ' found', n ? 1 : 0]; }, true);
  chk(PV, 'Email addresses are not over-exposed (5 max)', 1, function (c) { var n = textCount(c, /[\w.+-]+@[\w-]+\.[\w.-]+/g); return [n <= 5, n + ' address(es)', n > 5 ? 1 : 0]; }, true);

  /* 14 · Cleanliness */
  var CL = 'Cleanliness';
  chk(CL, 'No long runs of empty lines', 1, function (c) {
    var worst = 0;
    c.pages.forEach(function (p) {
      var run = 0;
      [].forEach.call(p.root.children, function (k) {
        var empty = !txt(k) && !k.querySelector('img,table,hr,svg,canvas,iframe,.fw-field,.sc-banner') && !/^(IMG|TABLE|HR)$/.test(k.tagName) && !k.classList.contains('watermark') && !/page-header-area|page-footer-area/.test(k.className);
        run = empty ? run + 1 : 0; if (run > worst) worst = run;
      });
    });
    return pass(worst < 4, 'Longest run: ' + worst);
  });
  chk(CL, 'No indenting with spaces', 1, function (c) { var n = c.blocks.filter(function (b) { return /^(\u00a0|\s){4,}\S/.test(b.raw); }).length; return pass(n <= 2, n + ' line(s)'); });
  chk(CL, 'No lines drawn with characters (____ or ----)', 1, function (c) { var n = c.blocks.filter(function (b) { return /[_=~*-]{6,}/.test(b.t) && !/^[|\s:-]+$/.test(b.t); }).length; return pass(!n, n + ' found'); });
  chk(CL, 'No stray control or replacement characters', 1, function (c) { var n = textCount(c, /[\uFFFD\u0000-\u0008\u000B\u000C\u000E-\u001F]/g); return pass(!n, n + ' found'); });
  chk(CL, 'Emoji are used in moderation', 1, function (c) { var n = textCount(c, /\p{Extended_Pictographic}/gu); return pass(n <= Math.max(5, c.nW / 50), n + ' emoji'); });

  /* ── runner ── */
  var TEXT_CATS = { 'Writing Quality': 1, 'Readability': 1, 'Privacy & Safety': 1, 'Cleanliness': 1, 'Accessibility': 1, 'Links': 1, 'Tables': 1, 'Typography': 1, 'Proofing': 1 };
  var QR = { last: null, auto: false, running: false, timer: 0, ms: 0, total: CHECKS.length };

  function evaluate() {
    var c = build(); if (!c.ok) return null;
    var thin = c.nW < 20;   /* a (nearly) empty document must not earn "nothing wrong" points */
    var items = CHECKS.map(function (k) {
      var st = 'na', detail = '', earned = 0, pen = 0, r;
      if (thin && TEXT_CATS[k.cat]) r = ['na', 'Needs some text to check'];
      else { try { r = k.fn(c); } catch (e) { r = ['na', 'Could not be evaluated']; } }
      if (r && r[0] === 'na') { detail = r[1]; }
      else if (r) {
        detail = r[1] || '';
        if (k.neg) { pen = r[2] || 0; st = r[0] ? 'pass' : 'fail'; earned = r[0] ? 0 : -Math.min(pen || k.pts, k.pts); }
        else { st = r[0] ? 'pass' : 'fail'; earned = r[0] ? k.pts : 0; }
      }
      return { cat: k.cat, label: k.label, pts: k.pts, neg: k.neg, state: st, earned: earned, detail: detail };
    });
    var total = 0, max = 0, cats = [], idx = {}, cnt = { pass: 0, fail: 0, na: 0 };
    items.forEach(function (it) {
      cnt[it.state]++;
      var g = idx[it.cat]; if (!g) { g = idx[it.cat] = { name: it.cat, earned: 0, max: 0, pass: 0, fail: 0, na: 0 }; cats.push(g); }
      g[it.state]++;
      if (it.state !== 'na') { total += it.earned; g.earned += it.earned; if (!it.neg) { max += it.pts; g.max += it.pts; } }
    });
    var pct = max > 0 ? Math.max(0, Math.min(100, Math.round(total / max * 100))) : 0;
    return { at: Date.now(), pct: pct, total: total, max: max, items: items, cats: cats, counts: cnt, pages: c.nPages, words: c.nW };
  }

  var tone = function (p) { return p >= 75 ? 'ok' : p >= 50 ? 'mid' : 'bad'; };
  var grade = function (p) { return p >= 90 ? 'Excellent' : p >= 75 ? 'Good' : p >= 60 ? 'Fair' : p >= 40 ? 'Needs work' : 'Poor'; };
  var pts = function (n) { return (Math.round(n * 10) / 10).toString().replace('-', '\u2212'); };

  function paintSidebar(res) {
    var box = $('qrScore'), open = $('qrOpenBtn'); if (!box) return;
    if (!res) { box.className = 'qr-score'; if (open) open.style.display = 'none'; return; }
    box.className = 'qr-score show tone-' + tone(res.pct);
    $('qrPct').innerHTML = res.pct + '<small>%</small>';
    $('qrGrade').textContent = grade(res.pct);
    $('qrBarFill').style.width = res.pct + '%';
    $('qrMeta').textContent = pts(res.total) + ' of ' + pts(res.max) + ' points · ' + (res.counts.pass + res.counts.fail) + ' checks scored' + (QR.auto ? ' · live' : '');
    if (open) open.style.display = '';
  }

  /* ── report summary: a short note composed from the actual results (wording varies with the scenario) ── */
  var FIX = [
    ['Document has a title', 'giving it a title'], ['Title is 5', 'adjusting the title length'], ['Title is not written', 'toning down the all-caps title'], ['file-name junk', 'cleaning up the title'], ['at least two words', 'making the title more descriptive'], ['Title words appear', 'tying the title to the content'],
    ['real content', 'adding more content'], ['well developed', 'developing the text further'], ['Opening paragraph', 'strengthening the opening paragraph'], ['blank pages', 'removing blank pages'],
    ['has a watermark', 'adding a watermark'], ['Watermark text is short', 'shortening the watermark'], ['Watermark appears on every', 'putting the watermark on every page'],
    ['at least one image', 'adding an image'], ['have alt text', 'adding alt text to images'], ['Alt text is meaningful', 'making alt text more descriptive'], ['No broken images', 'fixing broken images'], ['over 3 MB', 'compressing oversized images'], ['under 20 MB', 'reducing the total image size'], ['fit inside the page', 'resizing what overflows the page'], ['proportions', 'fixing stretched images'], ['duplicated images', 'removing duplicate images'], ['local files', 'embedding images that point at local files'], ['Image density', 'using fewer images per page'], ['outnumber paragraphs', 'balancing images with text'],
    ['at least one heading', 'adding headings'], ['main heading', 'adding a main heading'], ['never skip', 'fixing skipped heading levels'], ['one top-level', 'keeping a single top-level heading'], ['enough headings', 'adding more headings'], ['has content beneath', 'filling the empty sections'], ['Headings are unique', 'making headings unique'], ['Uses a list', 'using a list somewhere'], ['paragraph is 150', 'splitting long paragraphs'], ['over 300 words', 'breaking up very long paragraphs'], ['Table of contents', 'adding a table of contents'], ['Sections are balanced', 'balancing the sections'],
    ['font families', 'using fewer fonts'], ['font sizes', 'using fewer font sizes'], ['Body text size', 'adjusting the body text size'], ['Line spacing', 'adjusting the line spacing'], ['margins', 'adjusting the page margins'], ['text colours', 'using fewer text colours'], ['contrast', 'improving text contrast'], ['tiny text', 'enlarging tiny text'], ['Bold is', 'easing off the bold'], ['Italics', 'easing off the italics'], ['ALL-CAPS', 'cutting back on ALL-CAPS'], ['alignment', 'making text alignment consistent'], ['Highlighting', 'using less highlighting'],
    ['overused', 'using synonyms for overused words'], ['repeated words', 'removing repeated words'], ['double spaces', 'removing double spaces'], ['space before punctuation', 'fixing spacing before punctuation'], ['space follows', 'adding missing spaces after punctuation'], ['repeated punctuation', 'cleaning up repeated punctuation'], ['Exclamation', 'using fewer exclamation marks'], ['Brackets and', 'balancing brackets and quotes'], ['duplicated paragraphs', 'removing duplicated paragraphs'], ['duplicated sentences', 'removing repeated sentences'], ['Lorem', 'replacing the filler text'], ['placeholders', 'filling in the leftover placeholders'], ['TODO', 'resolving the TODO notes'], ['spelling slip', 'correcting common misspellings'], ['could of', 'fixing “could of” style slips'], ['apostrophes', 'fixing misplaced apostrophes'], ['start with a capital', 'capitalising sentence starts'], ['“I” is capitalised', 'capitalising “I”'],
    ['Average sentence', 'shortening the sentences'], ['very long sentences', 'splitting the longest sentences'], ['Sentence length varies', 'varying sentence length'], ['Flesch', 'simplifying the wording'], ['Kincaid', 'simplifying the wording'], ['Gunning', 'simplifying the wording'], ['Passive voice', 'using the active voice more'], ['Adverbs', 'trimming adverbs'], ['Filler words', 'cutting filler words'], ['Hedging', 'cutting hedging words'], ['jargon', 'replacing business jargon'], ['Wordy', 'tightening wordy phrases'], ['Transition', 'adding transition words'], ['start the same way', 'varying how sentences begin'], ['repeated over and over', 'avoiding a repeated phrase'],
    ['Spelling matches', 'fixing spelling'], ['offensive', 'reviewing the flagged words'], ['underlines pending', 'clearing the spelling and grammar underlines'],
    ['valid targets', 'fixing broken links'], ['HTTPS', 'switching links to HTTPS'], ['Link text', 'giving links descriptive text'], ['bare web', 'turning bare web addresses into links'], ['Link density', 'cutting down on links'],
    ['header cells', 'giving tables a header row'], ['empty cells', 'filling empty table cells'], ['column counts', 'evening out table columns'], ['borders', 'giving tables visible borders'], ['10 columns', 'narrowing wide tables'],
    ['Page numbers', 'turning on page numbers'], ['header is present', 'adding a header'], ['footer is present', 'adding a footer'], ['stays inside', 'fixing content that spills off the page'], ['stranded', 'moving the heading stranded at a page end'], ['reasonably filled', 'tightening half-empty pages'], ['Words per page', 'balancing the amount of text per page'], ['print-friendly', 'using a lighter page background'],
    ['language is declared', 'declaring a document language'], ['justified', 'using less justified text'],
    ['empty lines', 'removing runs of empty lines'], ['indenting with spaces', 'using real indents'], ['lines drawn', 'using a proper horizontal line'], ['Emoji', 'using fewer emoji']
  ];
  var PRIV = { 'payment-card': 'a card-like number', 'national-ID': 'an ID-style number', 'API keys': 'what looks like an API key or secret', 'passwords': 'a visible password', 'file-system': 'a local file path', 'Email addresses': 'a lot of email addresses' };
  var human = function (a) { return a.length < 2 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; };
  function fixOf(label) { for (var i = 0; i < FIX.length; i++) if (label.indexOf(FIX[i][0]) > -1) return FIX[i][1]; return 'looking at “' + label.replace(/\s*\(.*$/, '') + '”'; }
  function summarize(res) {
    var scored = res.counts.pass + res.counts.fail, fails = res.items.filter(function (i) { return i.state === 'fail'; });
    var seed = (res.pct * 31 + res.words + res.pages * 7 + fails.length * 13) >>> 0;
    var pick = function (a, s) { return a[(seed + (s || 0)) % a.length]; };
    var p = res.pct, out = [];
    if (!scored) return 'Nothing could be scored yet. Add some content and run the check again.';
    if (res.words < 20) return pick([
      'There is hardly any text yet, so most checks were skipped. Write a little more and re-run it.',
      'Too little content to judge properly — the ' + p + '% only reflects the basics. Add some text for a fuller picture.',
      'This one is nearly empty, so the score (' + p + '%) says little. Fill in the document, then check again.'
    ]);
    var lost = fails.map(function (i) { return { it: i, v: i.neg ? -i.earned : i.pts }; }).sort(function (a, b) { return b.v - a.v; });
    var priv = fails.filter(function (i) { return i.cat === 'Privacy & Safety'; });
    var good = res.cats.filter(function (g) { return g.max >= 4 && g.earned / g.max >= .9; }).sort(function (a, b) { return b.max - a.max; }).slice(0, 2).map(function (g) { return g.name.toLowerCase(); });
    var band = p >= 90 ? 0 : p >= 75 ? 1 : p >= 60 ? 2 : p >= 40 ? 3 : 4;
    /* 1 · opener */
    if (!fails.length) out.push(pick([
      'A clean sweep — every applicable check passed.', 'Nothing to fix: all ' + scored + ' applicable checks passed.', 'Spotless. This document passes everything that applies to it.', 'Full marks across the board (' + p + '%).'
    ]));
    else out.push(pick([
      ['Excellent shape at ' + p + '%.', 'This document is in great condition (' + p + '%).', 'A very strong ' + p + '% — only small things left.', 'Close to polished: ' + p + '%.'],
      ['A solid ' + p + '%.', 'Good result at ' + p + '%, with some room to tidy up.', 'Reads well overall — ' + p + '%.', 'Healthy score of ' + p + '%, a few easy gains remain.'],
      ['A fair ' + p + '% — usable, but not yet polished.', 'Middling at ' + p + '%; a handful of fixes would lift it noticeably.', p + '% — decent foundations, some clear gaps.', 'Halfway decent (' + p + '%), though several things need attention.'],
      ['Needs work: ' + p + '%.', 'Only ' + p + '% so far, with a fair number of gaps.', 'Below par at ' + p + '%, but most issues are quick to fix.', p + '% — plenty of room to improve.'],
      ['Rough going at ' + p + '%.', 'A low ' + p + '%: the document is missing a lot of the basics.', 'This scores just ' + p + '% right now.', 'Early-draft territory — ' + p + '%.']
    ][band], 1));
    /* 2 · privacy warning outranks everything */
    if (priv.length) {
      var what = human(priv.slice(0, 2).map(function (i) { for (var k in PRIV) if (i.label.indexOf(k) > -1) return PRIV[k]; return 'sensitive-looking text'; }));
      out.push(pick(['Heads-up: the text contains ' + what + ' — worth removing before you share it.', 'Careful, ' + what + ' turned up in the text; take it out before sharing.', 'Sensitive-looking content found (' + what + '). Remove it before this goes anywhere.'], 2));
    }
    var rest = lost.filter(function (x) { return x.it.cat !== 'Privacy & Safety'; });
    var fx = []; rest.forEach(function (x) { var f = fixOf(x.it.label); if (fx.indexOf(f) < 0) fx.push(f); });
    /* 3 · what's strong */
    if (good.length && band <= 2 && fails.length) out.push(pick(['Strongest areas: ' + human(good) + '.', human(good).replace(/^./, function (c) { return c.toUpperCase(); }) + (good.length > 1 ? ' are' : ' is') + ' in good shape.', 'Particularly good on ' + human(good) + '.'], 3));
    /* 4 · where the points went */
    if (fx.length === 1 && !priv.length) out.push(pick(['The one thing holding it back: ' + fx[0] + '.', 'Just one fix left — ' + fx[0] + '.', 'Try ' + fx[0] + ' and you are nearly there.'], 4));
    else if (fx.length >= 2) {
      var two = fx.slice(0, 2), n = fails.length;
      out.push(band >= 3 ? pick(['Start with ' + human(two) + '; ' + n + ' checks failed in total.', 'Biggest wins: ' + human(two) + ' (' + n + ' checks failed).', 'First priority is ' + human(two) + ', then work through the other ' + (n - 2 > 0 ? n - 2 : 'few') + '.'], 4)
        : pick(['Quickest gains: ' + human(two) + '.', 'Try ' + human(two) + ' next.', 'Biggest points left on the table: ' + human(two) + '.', 'Worth fixing: ' + human(two) + '.'], 4));
    }
    /* 5 · mostly skipped */
    if (res.counts.na / res.items.length > .55) out.push(pick(['Many checks were skipped because they do not apply to a document this size.', 'Over half the checks did not apply here, so the score rests on fewer factors.', 'A lot of checks (' + res.counts.na + ') were skipped — a longer document would test more.'], 5));
    return out.join(' ');
  }

  var FILTER = 'all', COLLAPSED = {};
  var ICON = {
    pass: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    fail: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    na: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"><path d="M7 12h10"/></svg>'
  };
  function paintReport() {
    var res = QR.last, host = $('qrReportBody'); if (!host || !res) return;
    var ring = $('qrRing'); ring.className = 'qr-ring tone-' + tone(res.pct); ring.style.setProperty('--p', res.pct);
    $('qrRingNum').textContent = res.pct + '%';
    $('qrRepGrade').textContent = grade(res.pct);
    $('qrRepSub').textContent = pts(res.total) + ' of ' + pts(res.max) + ' points · ' + res.pages + ' page' + (res.pages === 1 ? '' : 's') + ' · ' + res.words.toLocaleString() + ' words';
    var sm = $('qrSummary'); sm.className = 'qr-summary tone-' + tone(res.pct); sm.textContent = summarize(res);
    var chips = [['all', 'All', res.items.length], ['pass', 'Passed', res.counts.pass], ['fail', 'Failed', res.counts.fail], ['na', 'Skipped', res.counts.na]];
    $('qrChips').innerHTML = chips.map(function (x) { return '<button type="button" class="qr-chip' + (FILTER === x[0] ? ' on' : '') + '" onclick="SCQuality.filter(\'' + x[0] + '\')">' + x[1] + ' <b>' + x[2] + '</b></button>'; }).join('');
    var html = '';
    res.cats.forEach(function (g) {
      var rows = res.items.filter(function (it) { return it.cat === g.name && (FILTER === 'all' || it.state === FILTER); });
      if (!rows.length) return;
      var gp = g.max ? Math.max(0, Math.round(g.earned / g.max * 100)) : null, col = !!COLLAPSED[g.name];
      html += '<div class="qr-cat' + (col ? ' col' : '') + '"><button type="button" class="qr-cat-h" onclick="SCQuality.fold(this.parentNode,this.dataset.n)" data-n="' + esc(g.name) + '"><span class="qr-cat-n">' + esc(g.name) + '</span><span class="qr-cat-s">' + (g.max || g.earned < 0 ? pts(g.earned) + (g.max ? ' / ' + pts(g.max) : '') + ' pts' : 'no penalties') + '</span><svg class="qr-chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button>';
      if (gp !== null) html += '<div class="qr-mini"><i class="tone-' + tone(gp) + '" style="width:' + gp + '%"></i></div>';
      html += '<div class="qr-rows">';
      rows.forEach(function (it) {
        var chip = it.state === 'na' ? '\u2014' : it.neg ? (it.state === 'fail' ? '\u2212' + Math.abs(it.earned) : '0') : it.earned + ' / ' + it.pts;
        html += '<div class="qr-row ' + it.state + '"><span class="qr-ic">' + ICON[it.state] + '</span><div class="qr-tx"><div class="qr-lab">' + esc(it.label) + (it.neg ? ' <em>penalty check</em>' : '') + '</div>' + (it.detail ? '<div class="qr-det">' + esc(it.detail) + '</div>' : '') + '</div><span class="qr-pt">' + chip + '</span></div>';
      });
      html += '</div></div>';
    });
    host.innerHTML = html || '<div class="qr-empty">Nothing in this view.</div>';
  }
  function repaint() { paintSidebar(QR.last); var m = $('qrReportMdl'); if (m && m.classList.contains('open')) paintReport(); }

  function run(manual) {
    if (QR.running) return;
    if (manual === true && QR.auto) return;
    QR.running = true;
    var btn = $('qrCheckBtn'), lab = btn && btn.querySelector('.qr-btn-lab');
    if (btn && manual === true) { btn.disabled = true; if (lab) lab.textContent = 'Checking…'; }
    setTimeout(function () {
      var t0 = Date.now();
      try { var r = evaluate(); if (r) { QR.last = r; repaint(); } }
      catch (e) { try { showToast('Quality check failed: ' + e.message, 'error'); } catch (x) {} }
      QR.ms = Date.now() - t0;      /* big documents run slower → back off the auto-refresh */
      QR.running = false; syncUI();
    }, manual === true ? 40 : 0);
  }
  function syncUI() {
    var btn = $('qrCheckBtn'), lab = btn && btn.querySelector('.qr-btn-lab'), tg = $('qrAutoToggle');
    if (btn) { btn.disabled = QR.auto || QR.running; if (lab) lab.textContent = QR.auto ? 'Auto Report is on' : 'Check Quality'; }
    if (tg && tg.checked !== QR.auto) tg.checked = QR.auto;
    if (QR.last) paintSidebar(QR.last);
  }
  var sbOpen = function () { var sb = $('sidebar'); return !!sb && !sb.classList.contains('collapsed') && getComputedStyle(sb).display !== 'none'; };
  function schedule(ms) {
    if (!QR.auto) return;
    clearTimeout(QR.timer);
    QR.timer = setTimeout(function () {
      if (!QR.auto || document.hidden || !sbOpen()) return;
      var go = function () { run(false); };
      if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 2500 }); else go();
    }, ms ? Math.max(ms, QR.ms * 6) : 0);
  }
  function setAuto(on) {
    QR.auto = !!on;
    try { localStorage.setItem(LS_AUTO, on ? '1' : '0'); } catch (e) {}
    syncUI();
    if (on) { setTimeout(function () { run(false); }, 0); schedule(0); } else clearTimeout(QR.timer);   /* first auto report runs right away */
  }

  window.SCQuality = {
    total: QR.total, run: run, setAuto: setAuto, last: function () { return QR.last; },
    openReport: function () { if (!QR.last) return; FILTER = 'all'; paintReport(); openMdl('qrReportMdl'); },
    openSettings: function () { syncUI(); openMdl('qrSettingsMdl'); },
    filter: function (f) { FILTER = f; paintReport(); },
    fold: function (node, name) { COLLAPSED[name] = !COLLAPSED[name]; node.classList.toggle('col', !!COLLAPSED[name]); }
  };

  function init() {
    try { QR.auto = localStorage.getItem(LS_AUTO) === '1'; } catch (e) {}
    var sb = $('sidebar'), area = $('editorArea');
    syncUI();
    if (sb) new MutationObserver(function () { if (QR.auto && sbOpen()) schedule(120); }).observe(sb, { attributes: true, attributeFilter: ['class', 'style'] });
    if (area) new MutationObserver(function () { if (QR.auto && sbOpen()) schedule(DEBOUNCE); }).observe(area, { childList: true, characterData: true, subtree: true });
    ['input', 'change'].forEach(function (ev) {
      document.addEventListener(ev, function (e) {
        if (!QR.auto || !sbOpen()) return;
        var t = e.target;
        if (t && t.closest && (t.closest('#sidebar') || t.id === 'docTitle') && !t.closest('#qrBlock')) schedule(DEBOUNCE);
      }, true);
    });
    if (QR.auto) setTimeout(function () { if (sbOpen()) schedule(0); }, 1500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
