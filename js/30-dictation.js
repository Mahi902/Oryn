
/* ═══════════════════════════════════════════════════════
   VOICE DICTATION  (Web Speech API — no backend)
   Enabled from Assistive Writing → Dictation. Settings live in the sidebar.
   While dictating: floating panel on wide screens, banner under the
   toolbar on small screens (both reuse the Snippets panel / banner styles).
   Final phrases are inserted at the caret with execCommand so undo,
   autosave, page overflow and collab all see ordinary typing.
═══════════════════════════════════════════════════════ */
(function(){
  'use strict';
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var LS_KEY = 'sc_dictation_v1';
  var IS_ANDROID = /Android/i.test(navigator.userAgent);
  var LANGS = [['en-US','English (US)'],['en-GB','English (UK)'],['en-IN','English (India)'],['bn-BD','বাংলা (বাংলাদেশ)'],['bn-IN','বাংলা (ভারত)'],['hi-IN','हिन्दी'],['ur-PK','اردو'],['ar-SA','العربية'],['es-ES','Español'],['fr-FR','Français'],['de-DE','Deutsch'],['pt-BR','Português (Brasil)'],['it-IT','Italiano'],['ru-RU','Русский'],['tr-TR','Türkçe'],['id-ID','Bahasa Indonesia'],['ja-JP','日本語'],['ko-KR','한국어'],['zh-CN','中文 (普通话)']];

  /* ── settings ── */
  function detectLang(){
    var n = navigator.language || 'en-US', i;
    for (i = 0; i < LANGS.length; i++) if (LANGS[i][0].toLowerCase() === n.toLowerCase()) return LANGS[i][0];
    for (i = 0; i < LANGS.length; i++) if (LANGS[i][0].split('-')[0] === n.split('-')[0]) return LANGS[i][0];
    return 'en-US';
  }
  var settings = { enabled: false, tb: true, lang: detectLang(), cmds: true, cap: true, keep: true };
  try { var raw = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); if (raw && typeof raw === 'object') { for (var k in settings) if (k in raw) settings[k] = raw[k]; } } catch (e) {}
  function save(){ try { localStorage.setItem(LS_KEY, JSON.stringify(settings)); } catch (e) {} }
  function isEnglish(){ return /^en/i.test(settings.lang); }

  /* ── helpers ── */
  function toast(m, t){ if (typeof showToast === 'function') showToast(m, t || 'info'); }
  function $(id){ return document.getElementById(id); }
  function viewOnly(){ var c = document.body.classList; return c.contains('viewing-mode') || c.contains('sc-view-only'); }
  function inEditor(node){
    var ea = $('editorArea'); if (!ea || !node) return false;
    return ea.contains(node.nodeType === 1 ? node : node.parentNode);
  }
  function editableOf(node){
    if (!node) return null;
    var el = (node.nodeType === 1 ? node : node.parentElement); if (!el) return null;
    el = el.closest('[contenteditable]');
    if (!el || el.getAttribute('contenteditable') === 'false') return null;
    return el;
  }
  var ids = new WeakMap(), idc = 0;
  function nid(n){ if (!ids.has(n)) ids.set(n, ++idc); return ids.get(n); }

  /* ── caret tracking (survives clicks on toolbar / panel / sidebar) ── */
  var savedRange = null, savedEd = null;
  document.addEventListener('selectionchange', function(){
    var sel = window.getSelection(); if (!sel || !sel.rangeCount) return;
    var r = sel.getRangeAt(0);
    if (!inEditor(r.startContainer)) return;
    var ed = editableOf(r.startContainer); if (!ed) return;
    savedRange = r.cloneRange(); savedEd = ed;
  });
  function liveRange(){
    var sel = window.getSelection();
    if (sel && sel.rangeCount) { var r = sel.getRangeAt(0); if (inEditor(r.startContainer) && editableOf(r.startContainer)) return r; }
    return savedRange;
  }
  function target(){
    var r = liveRange(); if (r) { var e = editableOf(r.startContainer); if (e && document.contains(e)) return e; }
    return (savedEd && document.contains(savedEd)) ? savedEd : null;
  }
  function focusTarget(){
    var ed = target(); if (!ed) return null;
    var sel = window.getSelection();
    var keep = liveRange(); keep = keep ? keep.cloneRange() : null;
    if (!ed.contains(document.activeElement) && document.activeElement !== ed) { try { ed.focus({ preventScroll: true }); } catch (e) {} }
    if (keep && sel) { try { sel.removeAllRanges(); sel.addRange(keep); } catch (e) {} }
    return ed;
  }
  function caretKey(){
    var s = window.getSelection(); if (!s || !s.rangeCount || !s.anchorNode) return '';
    return nid(s.anchorNode) + ':' + s.anchorOffset + ':' + (s.isCollapsed ? 1 : 0);
  }
  function textBefore(){
    var r = liveRange(); if (!r) return '';
    var n = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement; if (!n) return '';
    var ed = editableOf(n);
    var blk = n.closest('p,div,li,h1,h2,h3,h4,h5,h6,td,th,blockquote,pre') || ed;
    if (!blk || (ed && !ed.contains(blk))) blk = ed; if (!blk) return '';
    try {
      var pr = document.createRange(); pr.selectNodeContents(blk); pr.setEnd(r.startContainer, r.startOffset);
      return pr.toString().replace(/\u00a0/g, ' ');
    } catch (e) { return ''; }
  }

  /* ── voice commands (English) ── */
  var PUNCT = { 'period':'.', 'full stop':'.', 'comma':',', 'question mark':'?', 'exclamation mark':'!', 'exclamation point':'!', 'colon':':', 'semicolon':';', 'semi colon':';', 'hyphen':'-', 'ellipsis':'…', 'close parenthesis':')', 'close bracket':')', 'fullstop':'.', 'exclamation':'!', 'question':'?', 'dot dot dot':'…', 'closed parenthesis':')', 'close brackets':')', 'right parenthesis':')' };
  var OPEN = { 'open parenthesis':'(', 'open bracket':'(', 'left parenthesis':'(', 'open brackets':'(' };
  var BREAKS = { 'new paragraph':'para', 'new line':'br', 'next line':'br', 'newline':'br', 'newparagraph':'para', 'next paragraph':'para', 'line break':'br', 'new lines':'br' };
  var CTRL = { 'scratch that':'scratch', 'delete that':'scratch', 'undo that':'scratch', 'stop dictation':'stop', 'stop listening':'stop', 'stop dictating':'stop', 'end dictation':'stop' };
  function norm(w){ return (w || '').toLowerCase().replace(/[.,!?;:"“”]/g, '').replace(/-/g, ' ').trim(); }
  function parse(txt){
    var words = txt.trim().split(/\s+/), ops = [], cur = '', i = 0;
    function flush(){ if (cur) { ops.push({ t: 'text', s: cur }); cur = ''; } }
    function word(w){ cur += (cur && !/[(\s]$/.test(cur) ? ' ' : '') + w; }
    while (i < words.length) {
      var one = norm(words[i]), two = i + 1 < words.length ? one + ' ' + norm(words[i + 1]) : '';
      if (two && BREAKS[two]) { flush(); ops.push({ t: BREAKS[two] }); i += 2; continue; }
      if (two && PUNCT[two]) { cur = cur.replace(/\s+$/, '') + PUNCT[two]; i += 2; continue; }
      if (two && OPEN[two]) { cur += (cur ? ' ' : '') + OPEN[two]; i += 2; continue; }
      if (BREAKS[one]) { flush(); ops.push({ t: BREAKS[one] }); i++; continue; }
      if (PUNCT[one]) { cur = cur.replace(/\s+$/, '') + PUNCT[one]; i++; continue; }
      word(words[i]); i++;
    }
    flush();
    return ops;
  }

  /* ── session history (cleared when the browser closes) ── */
  var HK = 'sc_dictation_hist';
  function histGet(){ try { return JSON.parse(sessionStorage.getItem(HK) || '[]') || []; } catch (e) { return []; } }
  function histPush(txt){
    var h = histGet(); h.push({ t: Date.now(), s: txt }); if (h.length > 200) h = h.slice(-200);
    try { sessionStorage.setItem(HK, JSON.stringify(h)); } catch (e) {}
  }
  function histRender(){
    var box = $('sdHistList'); if (!box) return;
    var h = histGet().slice().reverse();
    box.innerHTML = '';
    if (!h.length) { var e = document.createElement('div'); e.className = 'aw-row-sub'; e.style.padding = '12px 2px'; e.textContent = 'Nothing dictated yet.'; box.appendChild(e); return; }
    h.forEach(function(it){
      var row = document.createElement('div'); row.className = 'aw-row';
      var d = document.createElement('div'); d.style.minWidth = '0';
      var l = document.createElement('div'); l.className = 'aw-row-label'; l.style.whiteSpace = 'normal'; l.textContent = it.s;
      var sub = document.createElement('div'); sub.className = 'aw-row-sub'; sub.textContent = new Date(it.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      d.appendChild(l); d.appendChild(sub);
      var b = document.createElement('button'); b.type = 'button'; b.className = 'mbtn sec'; b.title = 'Copy';
      b.innerHTML = '<span class="material-symbols-outlined" style="font-size:15px">content_copy</span>';
      b.onclick = function(){ try { navigator.clipboard.writeText(it.s).then(function(){ toast('Copied.', 'success'); }); } catch (er) {} };
      row.appendChild(d); row.appendChild(b); box.appendChild(row);
    });
  }
  function openHistory(){ histRender(); if (typeof openMdl === 'function') openMdl('dictationHistMdl'); }
  function clearHistory(){ try { sessionStorage.removeItem(HK); } catch (e) {} histRender(); }

  /* ── insertion ── */
  var justBroke = false, lastIns = null;
  function insertChunk(s){
    var ed = focusTarget(); if (!ed) return;
    var before = textBefore(), out = s;
    var startsPunct = /^[,.;:!?)\]%…]/.test(out), afterOpen = /[(\[]$/.test(before);
    if (!justBroke && before && !/\s$/.test(before) && !startsPunct && !afterOpen) out = ' ' + out;
    if (settings.cap) {
      var tr = before.replace(/\s+$/, '');
      var sentenceStart = justBroke || tr === '' || /[.!?…]["'”’)\]]*$/.test(tr);
      if (sentenceStart) out = out.replace(/^(\s*)(\S)/, function(m, a, b){ return a + b.toUpperCase(); });
      out = out.replace(/([.!?…]\s+)(\S)/g, function(m, a, b){ return a + b.toUpperCase(); });
    }
    justBroke = false;
    document.execCommand('insertText', false, out);
    lastIns = { len: out.length, key: caretKey() };
  }
  function applyOps(ops){
    for (var i = 0; i < ops.length; i++) {
      var op = ops[i];
      if (op.t === 'text') insertChunk(op.s);
      else if (op.t === 'para') { if (focusTarget()) { document.execCommand('insertParagraph'); justBroke = true; lastIns = null; } }
      else if (op.t === 'br') { if (focusTarget()) { document.execCommand('insertLineBreak'); justBroke = true; lastIns = null; } }
    }
  }
  function scratch(){
    var li = lastIns;
    if (!li) { toast('Nothing to scratch.', 'info'); return; }
    if (!focusTarget() || caretKey() !== li.key) { lastIns = null; toast('The cursor moved, so there’s nothing to scratch.', 'info'); return; }
    for (var i = 0; i < li.len; i++) document.execCommand('delete');
    lastIns = null;
  }
  var lastFinal = '', lastFinalAt = 0;
  function dedupe(t){
    var n = (t || '').trim(), key = n.toLowerCase().replace(/[.,!?]+/g, '').replace(/\s+/g, ' '), now = Date.now();
    if (!key) return '';
    var prev = lastFinal, fresh = now - lastFinalAt < 4000;
    lastFinalAt = now;
    if (fresh && prev) {
      if (key === prev) return '';                       // exact repeat
      if (key.indexOf(prev + ' ') === 0) {               // cumulative result: keep only the new tail
        lastFinal = key;
        var cut = prev.split(' ').length;
        return n.split(/\s+/).slice(cut).join(' ');
      }
    }
    lastFinal = key;
    return n;
  }
  function handleFinal(t){
    t = (t || '').trim(); if (!t) return;
    if (viewOnly()) { toast('Switch to Editing mode to dictate.', 'error'); stop(); return; }
    var cmdOn = settings.cmds && isEnglish();
    if (cmdOn) {
      /* control phrases ("scratch that", "stop dictation") work anywhere in a phrase, not just alone */
      var ws = t.split(/\s+/), nw = ws.map(norm);
      for (var ci = 0; ci < ws.length; ci++) {
        var ph = ci + 1 < ws.length ? nw[ci] + ' ' + nw[ci + 1] : '', cc = ph && CTRL[ph];
        if (!cc) continue;
        var before = ws.slice(0, ci).join(' '), after = ws.slice(ci + 2).join(' ');
        if (cc === 'stop') { if (before) { histPush(before); applyOps(parse(before)); } stop(); return; }
        if (cc === 'scratch') {
          if (!before) scratch();          // nothing earlier in this phrase: undo the last inserted phrase
          if (after) handleFinal(after);   // anything said after it carries on as normal
          return;
        }
      }
    }
    histPush(t);
    applyOps(cmdOn ? parse(t) : [{ t: 'text', s: t }]);
  }

  /* ── banner / panel (Snippets styles) ── */
  var panel, bar, btn, state = 'starting', liveTxt = '';
  var STATUS = { starting: 'Starting…', listening: 'Listening…', paused: 'Paused', error: 'Stopped' };
  function DWI_reg(n){ try { if (window.DWI) window.DWI.register(n); } catch (e) {} }
  function setIcon(el, name){ if (!el) return; el.textContent = name; el.setAttribute('data-dwi', name); }
  function ic(name, size){ return '<span class="material-symbols-outlined" data-dwi="' + name + '"' + (size ? ' style="font-size:' + size + 'px"' : '') + '>' + name + '</span>'; }
  function hintText(){ return (settings.cmds && isEnglish()) ? 'Say “period”, “new line”, “scratch that” or “stop dictation”.' : 'Speak to type at the cursor.'; }
  function build(){
    DWI_reg('mic'); DWI_reg('mic_off');
    panel = document.createElement('div');
    panel.id = 'scDictPanel'; panel.className = 'snippet-panel'; panel.setAttribute('role', 'status'); panel.setAttribute('aria-live', 'polite');
    panel.innerHTML =
      '<div class="snippet-panel-head"><span class="snippet-panel-title">Dictation <span id="sdStatus"></span></span>' +
      '<button type="button" class="snippet-panel-close" id="sdClose" title="Stop dictation">' + ic('close') + '</button></div>' +
      '<div class="snippet-panel-list"><div class="snippet-row" id="sdRow" title="Pause / resume"><span class="snippet-row-num">' + ic('mic', 11) + '</span><span class="snippet-row-text" id="sdLive" style="unicode-bidi:plaintext"></span></div></div>' +
      '<div class="snippet-panel-hint" id="sdHint"></div>' +
      '<div class="snippet-panel-foot"><button type="button" class="snippet-panel-btn" id="sdPause">' + ic('mic_off', 15) + '<span>Pause</span></button>' +
      '<button type="button" class="snippet-panel-btn primary" id="sdStop">' + ic('close', 15) + 'Stop</button></div>';
    document.body.appendChild(panel);

    bar = document.createElement('div');
    bar.id = 'scDictBar'; bar.className = 'snippet-toolbar'; bar.setAttribute('role', 'status'); bar.setAttribute('aria-live', 'polite');
    bar.innerHTML =
      '<span class="snippet-toolbar-label">Dictation</span>' +
      '<div class="snippet-toolbar-chips"><span class="snippet-chip" id="sdChip" title="Pause / resume" style="max-width:none;flex:1;min-width:0"><span class="snippet-chip-num">' + ic('mic', 10) + '</span><span class="snippet-chip-text" id="sdChipTxt" style="unicode-bidi:plaintext"></span></span></div>' +
      '<button type="button" class="snippet-toolbar-add" id="sdBarPause" title="Pause / resume">' + ic('mic_off', 16) + '</button>' +
      '<button type="button" class="snippet-toolbar-done" id="sdBarStop" title="Stop dictation">' + ic('close', 16) + 'Stop</button>';
    var sn = $('snippetToolbar');
    if (sn && sn.parentNode) sn.parentNode.insertBefore(bar, sn.nextSibling);
    else { var tb = document.querySelector('.toolbar'); if (tb && tb.parentNode) tb.parentNode.insertBefore(bar, tb.nextSibling); else document.body.appendChild(bar); }

    [panel, bar].forEach(function(el){ el.addEventListener('mousedown', function(e){ e.preventDefault(); }); });
    ['sdClose', 'sdStop', 'sdBarStop'].forEach(function(id){ $(id).addEventListener('click', function(){ stop(); }); });
    ['sdPause', 'sdBarPause', 'sdRow', 'sdChip'].forEach(function(id){ $(id).addEventListener('click', function(){ paused ? resume() : pause(); }); });
    window.addEventListener('resize', syncLayout);
  }
  function syncLayout(){
    if (!panel) return;
    var sp = $('snippetPanel');
    panel.style.bottom = (sp && sp.classList.contains('open') && sp.offsetHeight) ? (sp.offsetHeight + 34) + 'px' : '';
    var h = 0, on = false;
    ['snippetToolbar', 'scDictBar'].forEach(function(id){
      var e = $(id); if (e && e.classList.contains('open') && e.offsetHeight) { h += e.offsetHeight; on = true; }
    });
    if (bar.classList.contains('open') || on) {
      document.body.classList.toggle('sc-snippet-bar-on', on || bar.classList.contains('open'));
      if (on) document.documentElement.style.setProperty('--sc-snippet-h', h + 'px');
    } else if (!(sp && sp.classList.contains('open')) && !(($('snippetToolbar') || {}).classList || { contains: function(){ return false; } }).contains('open')) {
      document.body.classList.remove('sc-snippet-bar-on');
    }
  }
  function render(){
    if (!panel) return;
    var label = STATUS[state] || '';
    var txt = (state === 'paused' ? label + ' — tap to resume' : (liveTxt || label));
    var t = liveTxt.length > 90 ? '…' + liveTxt.slice(-90) : liveTxt;
    $('sdStatus').textContent = label;
    $('sdLive').textContent = state === 'paused' ? 'Paused — tap to resume' : (t || label);
    $('sdChipTxt').textContent = state === 'paused' ? 'Paused — tap to resume' : (t || label);
    $('sdHint').textContent = hintText();
    var p = state === 'paused';
    setIcon(panel.querySelector('#sdPause .material-symbols-outlined'), p ? 'mic' : 'mic_off');
    panel.querySelector('#sdPause span:last-child').textContent = p ? 'Resume' : 'Pause';
    setIcon(panel.querySelector('#sdRow .material-symbols-outlined'), p ? 'mic_off' : 'mic');
    setIcon(bar.querySelector('#sdBarPause .material-symbols-outlined'), p ? 'mic' : 'mic_off');
    setIcon(bar.querySelector('#sdChip .material-symbols-outlined'), p ? 'mic_off' : 'mic');
    syncLayout();
  }
  function setState(s){ state = s; render(); }
  function setLive(t){ liveTxt = (t || '').trim(); render(); }

  /* ── recognition lifecycle ── */
  var rec = null, active = false, paused = false, restarts = [];
  function begin(){
    try {
      rec.lang = settings.lang;
      rec.continuous = !IS_ANDROID;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.start();
    } catch (e) { /* already started */ }
  }
  function makeRec(){
    var r = new SR();
    r._done = {};
    r.onstart = function(){ r._done = {}; if (active && !paused) setState('listening'); };
    r.onresult = function(e){
      if (r !== rec || !active || paused) return;
      var interim = '';
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var res = e.results[i], t = res[0].transcript;
        if (res.isFinal) { if (r._done[i]) continue; r._done[i] = 1; handleFinal(dedupe(t)); } else interim += t;
      }
      setLive(interim);
      if (active && !paused) setState('listening');
    };
    r.onerror = function(e){
      var err = e && e.error;
      if (err === 'no-speech' || err === 'aborted') return;
      if ((err === 'not-allowed' || err === 'service-not-allowed') && !r._retried && navigator.permissions && navigator.permissions.query) {
        r._retried = true;
        navigator.permissions.query({ name: 'microphone' }).then(function(p){
          if (p.state === 'denied') { toast('Microphone access is blocked. Allow it in your browser’s site settings.', 'error'); stop(true); }
          else if (active && !paused) { rec = makeRec(); rec._retried = true; setTimeout(begin, 250); }
        }).catch(function(){ toast('Dictation error: ' + err, 'error'); stop(true); });
        return;
      }
      if (err === 'not-allowed') { toast('Dictation couldn’t start. Reload the page and try again.', 'error'); }
      else if (err === 'service-not-allowed') toast('Microphone access is blocked. Use “Request Microphone Permission” in Assistive Writing → Dictation, or allow it in your browser’s site settings.', 'error');
      else if (err === 'audio-capture') toast('No microphone was found.', 'error');
      else if (err === 'network') toast('Couldn’t reach the browser’s speech service. Check your connection.', 'error');
      else if (err === 'language-not-supported') toast('This browser can’t dictate in the selected language.', 'error');
      else toast('Dictation error: ' + (err || 'unknown'), 'error');
      stop(true);
    };
    r.onend = function(){
      setLive('');
      if (!active || paused) return;
      if (!settings.keep) { stop(); return; }
      var now = Date.now();
      restarts = restarts.filter(function(t){ return now - t < 3000; });
      if (restarts.length >= 6) { toast('Dictation stopped because the speech service keeps disconnecting.', 'error'); stop(true); return; }
      restarts.push(now);
      setTimeout(function(){ if (active && !paused) begin(); }, 200);
    };
    return r;
  }
  function start(){
    if (!settings.enabled) { toast('Dictation is off. Turn it on in the sidebar under Assistive Writing first.', 'error'); return; }
    if (!navigator.onLine) { toast('Dictation needs an internet connection.', 'error'); return; }
    if (!SR) { toast('Voice dictation isn’t supported in this browser. Try Chrome, Edge or Safari.', 'error'); return; }
    if (active) return;
    if (viewOnly()) { toast('Switch to Editing mode to dictate.', 'error'); return; }
    if (!target()) { toast('Click in the document where the words should go, then start dictation.', 'info'); return; }
    if (!panel) build();
    focusTarget();
    active = true; paused = false; restarts = []; justBroke = false; lastIns = null; lastFinal = ''; lastFinalAt = 0;
    rec = makeRec();
    liveTxt = ''; state = 'starting';
    panel.classList.add('open'); bar.classList.add('open');
    render();
    if (btn) { btn.classList.add('active'); btn.setAttribute('aria-pressed', 'true'); }
    syncStart();
    begin();
  }
  function pause(){ if (!active || paused) return; paused = true; try { rec.stop(); } catch (e) {} liveTxt = ''; setState('paused'); }
  function resume(){ if (!active || !paused) return; paused = false; restarts = []; setState('starting'); focusTarget(); begin(); }
  function stop(isError){
    active = false; paused = false;
    if (rec) { try { rec.onend = null; rec.abort(); } catch (e) {} }
    if (panel) {
      panel.classList.remove('open'); bar.classList.remove('open');
      liveTxt = ''; state = 'starting';
      syncLayout();
    }
    if (btn) { btn.classList.remove('active'); btn.setAttribute('aria-pressed', 'false'); }
    syncStart();
  }
  function toggle(){ active ? stop() : start(); }

  /* ── sidebar: Assistive Writing → Dictation ── */
  function syncStart(){
    var b = $('sdStartBtn'); if (!b) return;
    var l = $('sdStartLbl'); if (l) l.textContent = active ? 'Stop Dictation' : 'Start Dictation';
    setIcon(b.querySelector('.material-symbols-outlined'), active ? 'mic_off' : 'mic');
  }
  function applyToolbar(){
    if (!btn) return;
    btn.style.display = (settings.enabled && settings.tb) ? '' : 'none';
    try { window.dispatchEvent(new Event('resize')); } catch (er) {}
  }
  function syncUi(){
    var set = function(id, v){ var el = $(id); if (el) el.checked = !!v; };
    set('awDictation', settings.enabled); set('sdTb', settings.tb);
    set('sdCmd', settings.cmds); set('sdCap', settings.cap); set('sdKeep', settings.keep);
    var p = $('awDictationPanel'); if (p) p.style.display = settings.enabled ? '' : 'none';
    var s = $('sdLangSel'); if (s) s.value = settings.lang;
    var c = $('sdCmdRow'); if (c) c.style.display = isEnglish() ? '' : 'none';
    if (panel) render();
    syncStart();
  }
  function setEnabled(v){
    settings.enabled = !!v;
    if (!settings.enabled) stop();
    save(); applyToolbar(); syncUi();
  }
  function micStatus(){
    var el = $('sdMicSub'); if (!el) return;
    var txt = function(s){ el.textContent = s === 'granted' ? 'Microphone access is allowed' : s === 'denied' ? 'Blocked — allow it in your browser’s site settings' : 'Not allowed yet'; };
    try {
      if (!navigator.permissions || !navigator.permissions.query) { el.textContent = 'Ask the browser for microphone access'; return; }
      navigator.permissions.query({ name: 'microphone' }).then(function(r){ txt(r.state); r.onchange = function(){ txt(r.state); }; }).catch(function(){ el.textContent = 'Ask the browser for microphone access'; });
    } catch (e) { el.textContent = 'Ask the browser for microphone access'; }
  }
  function requestMic(){
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('This browser can’t request microphone access here.', 'error'); return; }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function(stream){
      stream.getTracks().forEach(function(t){ t.stop(); });
      toast('Microphone access allowed.', 'success'); micStatus();
    }).catch(function(err){
      var n = err && err.name;
      if (n === 'NotFoundError') toast('No microphone was found.', 'error');
      else toast('Microphone access was blocked. Allow it in your browser’s site settings.', 'error');
      micStatus();
    });
  }
  function initSidebar(){
    var sel = $('sdLangSel');
    if (sel) {
      var opts = LANGS.slice();
      if (!opts.some(function(l){ return l[0] === settings.lang; })) opts.unshift([settings.lang, settings.lang]);
      sel.innerHTML = opts.map(function(l){ return '<option value="' + l[0] + '">' + l[1] + '</option>'; }).join('');
      sel.addEventListener('change', function(){
        settings.lang = this.value; save(); syncUi();
        if (active && !paused && rec) { try { rec.abort(); } catch (e) {} } // onend restarts with the new language
      });
    }
    $('sdTb').addEventListener('change', function(){ settings.tb = this.checked; save(); applyToolbar(); });
    $('sdCmd').addEventListener('change', function(){ settings.cmds = this.checked; save(); render(); });
    $('sdCap').addEventListener('change', function(){ settings.cap = this.checked; save(); });
    $('sdKeep').addEventListener('change', function(){ settings.keep = this.checked; save(); });
    micStatus(); syncUi();
    // re-sync the toggles whenever Assistive Writing is opened
    var _t = window.toggleAssistiveWriting;
    if (typeof _t === 'function') window.toggleAssistiveWriting = function(){ var r = _t.apply(this, arguments); syncUi(); return r; };
  }

  /* ── wiring ── */
  btn = $('tbDictateBtn');
  if (btn && !SR) btn.classList.add('sdp-unsupported');
  if ($('awDictation')) initSidebar();
  applyToolbar();
  document.addEventListener('keydown', function(e){
    if (settings.enabled && e.ctrlKey && e.altKey && !e.shiftKey && !e.metaKey && e.code === 'KeyD') { e.preventDefault(); toggle(); }
  }, true);
  document.addEventListener('visibilitychange', function(){ if (document.hidden && active) stop(); });
  window.SCDictate = { toggle: toggle, start: start, stop: stop, isActive: function(){ return active; }, setEnabled: setEnabled, requestMic: requestMic, openHistory: openHistory, clearHistory: clearHistory, openSettings: function(){ syncUi(); micStatus(); if (typeof openMdl === 'function') openMdl('dictationMdl'); } };
})();
