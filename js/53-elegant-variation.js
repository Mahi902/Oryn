
/* ═══════════════════════════════════════════════════════
   ELEGANT VARIATION
   Sidebar: Assistive Writing → Elegant Variation → Auto · Reduce Repetitiveness · Synonym Settings.
   Words come from bsa.txt (base_synonyms_antonyms). A word that appears more than the allowed
   number of times within any 100 words is swapped for a synonym. Every swap goes through
   execCommand('insertText') so undo, autosave, page overflow and collab see ordinary edits.
═══════════════════════════════════════════════════════ */
(function () {
  var ea = document.getElementById('editorArea');
  if (!ea) return;
  var LS_KEY = 'sc_ev_cfg', BSA_URL = 'https://mahi902.github.io/Oryn/data/text/bsa.txt', WIN = 100, IDLE = 4000;
  var HOST_SEL = '#editorArea .page-content[contenteditable="true"]';
  var SKIP_SEL = 'pre,code,a,script,style,[contenteditable="false"],.katex,.watermark,.page-break-ui,.sc-remote-caret,.fw-field';
  var HEAD_SEL = 'h1,h2,h3,h4,h5,h6';
  var DEF = { auto: false, limit: 10, minLen: 4, stop: true, single: true, heads: true, pick: 'least' };
  var cfg = JSON.parse(JSON.stringify(DEF));
  try { var raw = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); if (raw) for (var k in DEF) if (raw[k] !== undefined) cfg[k] = raw[k]; } catch (e) {}
  function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(cfg)); } catch (e) {} }
  function $(id) { return document.getElementById(id); }
  function toast(m, t) { if (typeof showToast === 'function') showToast(m, t || 'info'); }
  function blocked() { var c = document.body.classList; return c.contains('viewing-mode') || c.contains('sc-view-only') || c.contains('converter-mode'); }

  var STOP = {};
  ('about above after again against almost also although always among because been before being below between both cannot could does doing down during each either else even ever every from further have having here hers herself himself into itself just least less many might more most much must myself neither never nor once only other ought ours ourselves over own perhaps quite rather same shall should since some such than that their theirs them themselves then there these they this those though through thus under until upon very were what when where whether which while whom whose will with within without would your yours yourself yourselves').split(' ').forEach(function (w) { STOP[w] = 1; });

  /* ── synonym list ── */
  var SYN = null, loading = null;
  function loadSyn() {
    if (SYN) return Promise.resolve(SYN);
    if (loading) return loading;
    loading = fetch(BSA_URL).then(function (r) { if (!r.ok) throw new Error('bsa'); return r.text(); }).then(function (t) {
      var m = Object.create(null);
      t.split(/\r?\n/).forEach(function (l) {
        var p = l.split('_'); if (p.length < 2) return;
        var b = p[0].trim().toLowerCase(), sy = p[1].trim();
        if (!b || !sy || sy.toLowerCase() === 'none') return;
        var list = m[b] || (m[b] = []);
        sy.split('/').forEach(function (x) { x = x.trim().toLowerCase(); if (x && x !== b && list.indexOf(x) < 0) list.push(x); });
      });
      SYN = m; return m;
    }).catch(function (e) { loading = null; throw e; });
    return loading;
  }
  function plur(x) {
    if (/(s|x|z|ch|sh)$/.test(x)) return x + 'es';
    if (/[^aeiou]y$/.test(x)) return x.slice(0, -1) + 'ies';
    return x + 's';
  }
  function synsFor(w) {
    if (SYN[w]) return SYN[w];
    var b;
    if (/ies$/.test(w) && SYN[(b = w.slice(0, -3) + 'y')]) return SYN[b].map(plur);
    if (/es$/.test(w) && SYN[(b = w.slice(0, -2))]) return SYN[b].map(plur);
    if (/[^s]s$/.test(w) && SYN[(b = w.slice(0, -1))]) return SYN[b].map(plur);
    return null;
  }
  function matchCase(o, c) {
    if (o.length > 1 && o === o.toUpperCase()) return c.toUpperCase();
    if (o.charAt(0) !== o.charAt(0).toLowerCase()) return c.charAt(0).toUpperCase() + c.slice(1);
    return c;
  }

  /* ── reading the document ── */
  var TOK = /[A-Za-z]+(?:['\u2019][A-Za-z]+)*/g, EDGE = /[\p{L}\p{N}_\-@\/\\#]/u;
  function caretTop() {
    var s = window.getSelection(); if (!s || !s.rangeCount) return null;
    var n = s.anchorNode, e = n && (n.nodeType === 1 ? n : n.parentNode), h = e && e.closest && e.closest(HOST_SEL);
    if (!h) return null;
    while (n && n.parentNode !== h) n = n.parentNode;
    return n || null;
  }
  function collect(lockTop) {
    var out = [], idx = 0;
    ea.querySelectorAll(HOST_SEL).forEach(function (h) {
      var w = document.createTreeWalker(h, NodeFilter.SHOW_TEXT, null), n;
      while ((n = w.nextNode())) {
        var p = n.parentNode, v = n.nodeValue;
        if (!v || !p || !p.closest) continue;
        if (p.closest(SKIP_SEL) || (cfg.heads && p.closest(HEAD_SEL))) continue;
        var lock = !!(lockTop && lockTop.contains(n)), m;
        TOK.lastIndex = 0;
        while ((m = TOK.exec(v))) {
          var raw = m[0], lo = raw.toLowerCase(), s = m.index, e = s + raw.length;
          var cand = !lock && lo.length >= cfg.minLen && !(cfg.stop && STOP[lo]) && raw.indexOf("'") < 0 && raw.indexOf('\u2019') < 0 &&
            !(s > 0 && EDGE.test(v.charAt(s - 1))) && !(e < v.length && EDGE.test(v.charAt(e)));
          out.push({ node: n, s: s, e: e, raw: raw, w: lo, i: idx++, cand: cand });
        }
      }
    });
    return out;
  }

  /* ── deciding what to change ── */
  function countIn(a, lo, hi) { var c = 0; for (var i = 0; i < a.length; i++) if (a[i] >= lo && a[i] <= hi) c++; return c; }
  function drop(a, v) { var i = a.indexOf(v); if (i > -1) a.splice(i, 1); }
  function add(a, v) { var i = 0; while (i < a.length && a[i] < v) i++; a.splice(i, 0, v); }
  function choose(t, pos) {
    var list = synsFor(t.w); if (!list) return null;
    var ok = [];
    for (var j = 0; j < list.length; j++) {
      var c = list[j];
      if (c === t.w) continue;
      if (cfg.single ? !/^[a-z]+$/.test(c) : !/^[a-z][a-z' \-]*$/.test(c)) continue;
      var load = countIn(pos[c] || [], t.i - WIN + 1, t.i + WIN - 1);
      if (load >= cfg.limit) continue;
      ok.push({ c: c, load: load });
    }
    if (!ok.length) return null;
    if (cfg.pick === 'random') return ok[Math.floor(Math.random() * ok.length)].c;
    if (cfg.pick === 'first') return ok[0].c;
    var best = ok[0]; ok.forEach(function (x) { if (x.load < best.load) best = x; });
    return best.c;
  }
  function plan(tokens) {
    var pos = Object.create(null), reps = [], noSyn = 0, over = 0;
    tokens.forEach(function (t) { (pos[t.w] || (pos[t.w] = [])).push(t.i); });
    tokens.forEach(function (t) {
      if (!t.cand) return;
      if (countIn(pos[t.w], t.i - WIN + 1, t.i) <= cfg.limit) return;
      over++;
      var c = choose(t, pos);
      if (!c) { noSyn++; return; }
      drop(pos[t.w], t.i); add(pos[c] || (pos[c] = []), t.i);
      reps.push({ t: t, to: matchCase(t.raw, c) });
    });
    return { reps: reps, noSyn: noSyn, over: over };
  }

  /* ── applying ── */
  var busy = false, running = false, timer = 0;
  function apply(reps) {
    var sel = window.getSelection(), saved = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null, done = 0, by = new Map();
    reps.forEach(function (r) { var l = by.get(r.t.node); if (!l) by.set(r.t.node, (l = [])); l.push(r); });
    busy = true;
    try {
      by.forEach(function (list, node) {
        list.sort(function (a, b) { return b.t.s - a.t.s; });
        list.forEach(function (r) {
          if (!node.isConnected || node.nodeValue.slice(r.t.s, r.t.e) !== r.t.raw) return;
          var rg = document.createRange(); rg.setStart(node, r.t.s); rg.setEnd(node, r.t.e);
          var s2 = window.getSelection(); s2.removeAllRanges(); s2.addRange(rg);
          if (document.execCommand('insertText', false, r.to)) done++;
        });
      });
    } finally {
      busy = false;
      if (saved) { try { var s3 = window.getSelection(); s3.removeAllRanges(); s3.addRange(saved); } catch (e) {} }
    }
    return done;
  }
  function setBtn(on) { var b = $('evReduceBtn'); if (b) b.disabled = !!on; }
  function run(manual) {
    if (busy || running) return;
    if (blocked()) { if (manual) toast('Switch to editing mode first', 'info'); return; }
    running = true; setBtn(true);
    loadSyn().then(function () {
      var p = plan(collect(manual ? null : caretTop())), n = p.reps.length ? apply(p.reps) : 0;
      if (!manual) return;
      if (n) toast('Varied ' + n + ' repeated word' + (n === 1 ? '' : 's') + (p.noSyn ? ' · ' + p.noSyn + ' had no synonym' : ''), 'success');
      else if (!p.over) toast('No word repeats more than ' + cfg.limit + ' times per 100 words', 'info');
      else toast('No synonyms found for the ' + p.over + ' repeated word' + (p.over === 1 ? '' : 's'), 'info');
    }).catch(function () {
      if (manual) toast('Could not load the synonym list. Check your connection', 'error');
    }).then(function () { running = false; setBtn(false); });
  }

  /* ── auto ── */
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(function () { run(false); }, ms); }
  ea.addEventListener('input', function () { if (busy || !cfg.auto || blocked()) return; schedule(IDLE); }, true);

  /* ── sidebar + settings modal ── */
  function syncUi() {
    var set = function (id, v) { var el = $(id); if (el) el.checked = !!v; }, val = function (id, v) { var el = $(id); if (el) el.value = v; };
    set('evAuto', cfg.auto); set('evStop', cfg.stop); set('evSingle', cfg.single); set('evHeads', cfg.heads);
    val('evLimit', cfg.limit); val('evMin', cfg.minLen); val('evPick', cfg.pick);
  }
  function num(id, lo, hi, def) { var v = parseInt($(id).value, 10); if (isNaN(v)) v = def; v = Math.max(lo, Math.min(hi, v)); $(id).value = v; return v; }
  function openSettings() { syncUi(); if (typeof openMdl === 'function') openMdl('evMdl'); }
  function reset() { var a = cfg.auto; cfg = JSON.parse(JSON.stringify(DEF)); cfg.auto = a; save(); syncUi(); }
  (function initUi() {
    var a = $('evAuto'), mdl = $('evMdl');
    if (!a || !mdl) return;
    a.addEventListener('change', function () {
      cfg.auto = this.checked; save();
      toast(cfg.auto ? 'Elegant Variation is on' : 'Elegant Variation is off', 'info');
      if (cfg.auto) { loadSyn().catch(function () {}); schedule(800); } else clearTimeout(timer);
    });
    mdl.addEventListener('change', function (e) {
      var t = e.target; if (!t || !t.id) return;
      if (t.id === 'evLimit') cfg.limit = num('evLimit', 1, 50, DEF.limit);
      else if (t.id === 'evMin') cfg.minLen = num('evMin', 3, 12, DEF.minLen);
      else if (t.id === 'evStop') cfg.stop = t.checked;
      else if (t.id === 'evSingle') cfg.single = t.checked;
      else if (t.id === 'evHeads') cfg.heads = t.checked;
      else if (t.id === 'evPick') cfg.pick = t.value;
      else return;
      save();
    });
    syncUi();
    if (cfg.auto) loadSyn().catch(function () {});
  })();

  window.SCElegant = { run: run, openSettings: openSettings, reset: reset };
})();
