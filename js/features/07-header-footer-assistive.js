
/* ═══════════════════════════════════════════════════════
   HEADER / FOOTER RICH FORMATTING
═══════════════════════════════════════════════════════ */
let _hfLastRange = {};

function hfGetEditable(type) {
  return document.getElementById(type === 'header' ? 'headerEditable' : 'footerEditable');
}

function hfFocusRestore(type) {
  const el = hfGetEditable(type);
  el.focus();
  const range = _hfLastRange[type];
  if (range) {
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }
}

function hfFormat(type, cmd, value) {
  hfFocusRestore(type);
  document.execCommand(cmd, false, value || null);
  _hfLastRange[type] = window.getSelection().getRangeAt ? window.getSelection().getRangeAt(0).cloneRange() : null;
  hfSyncToolbar(type);
}

function hfApplyFontSize(type, size) {
  if (!size) return;
  hfFocusRestore(type);
  const sel = window.getSelection();
  if (sel && sel.rangeCount) {
    const range = sel.getRangeAt(0);
    const span = document.createElement('span');
    span.style.fontSize = size + 'pt';
    try { range.surroundContents(span); }
    catch { document.execCommand('fontSize', false, '7');
      hfGetEditable(type).querySelectorAll('font[size="7"]').forEach(f => { f.removeAttribute('size'); f.style.fontSize = size + 'pt'; }); }
  }
}

function hfApplyFont(type, family) {
  if (!family) return;
  hfFocusRestore(type);
  document.execCommand('fontName', false, family);
}

function hfSyncToolbar(type) {
  const el = hfGetEditable(type);
  el.focus();
  const sel = window.getSelection();
  if (sel && sel.rangeCount) {
    try { _hfLastRange[type] = sel.getRangeAt(0).cloneRange(); } catch(e) {}
  }
}

// Populate font selects with custom fonts
function hfPopulateFonts() {
  ['header','footer'].forEach(type => {
    const sel = document.getElementById('hfFont-' + type);
    if (!sel) return;
    const existing = [...sel.options].map(o => o.value);
    Object.keys(S.fonts || {}).forEach(name => {
      if (!existing.includes(name)) {
        const opt = document.createElement('option'); opt.value = name; opt.textContent = name;
        sel.appendChild(opt); existing.push(name);
      }
    });
  });
}

/* ═══════════════════════════════════════════════════════
   AUTO ASSIST
═══════════════════════════════════════════════════════ */
AW.autoAssist = false;
AW.autoAssistTimer = null;


/* ═══════════════════════════════════════════════════════
   SENTENCE PREDICTION (optional on-device SmolLM2-135M)
   Nothing below loads the runtime or model until the user installs it.
═══════════════════════════════════════════════════════ */
const SP = { on:false, worker:null, ready:false, id:0, timer:null, sug:'', anchor:null, composing:false, skip:false, dl:false };
// Resolve relative to this page so the cached copies are the ones used (works offline); fall back to the hosted URL for blob/file contexts.
const SP_AI = /^https?:$/.test(location.protocol) ? new URL('vendor/ai/', location.href).href : 'https://mahi902.github.io/Oryn/vendor/ai/';
/* Sentence Prediction is locked unless BOTH are on in the app: Settings → AI → AI Features, and
   AI Usecases → Sugarcane (cookies shared across the site; same gate Context Expansion uses). */
function spGatingOk() {
  try { return getCookie('ai_features_enabled') === 'true' && getCookie('ai_usecase_sugarcane') === 'true'; }
  catch (e) { return false; }
}
const SP_LOCK_MSG = 'Locked \u2013 turn on AI Features and AI Usecases \u203a Sugarcane in the app Settings \u203a AI.';
const SP_AI_CACHE = 'dwp-ai-runtime-v1';   // must match AI_CACHE in sw.js
const SP_AI_FILES = ['aimodel.js', 'sentworker.js', 'transformers.min.js', 'ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm'];
/* Saves the runtime (helper, worker, transformers.js, ONNX wasm ~30 MB) so Sentence Prediction runs with no connection.
   Idempotent: files already stored are skipped. Never throws. */
async function spCacheRuntime(onStep) {
  try {
    if (!('caches' in window) || SP_AI.indexOf('http') !== 0) return false;
    const c = await caches.open(SP_AI_CACHE);
    for (const f of SP_AI_FILES) {
      const u = SP_AI + f;
      if (await c.match(u, { ignoreSearch: true })) continue;
      onStep && onStep(f);
      const r = await fetch(u);
      if (!r.ok) return false;
      await c.put(u, r);
    }
    return true;
  } catch (e) { console.warn('[SP] runtime caching failed', e); return false; }
}
function spLoadHelper() {
  if (window.AIModel) return Promise.resolve();
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = SP_AI + 'aimodel.js?v=225'; s.onload = res; s.onerror = () => rej(new Error('helper')); document.head.appendChild(s); });
}
function spApplyModelCtl() {
  let on = false; try { on = localStorage.getItem('scSentModelCtl') === '1'; } catch (e) {}
  const el = document.getElementById('awSentModel'); if (el) el.style.display = on ? 'flex' : 'none';
}
document.addEventListener('DOMContentLoaded', spApplyModelCtl);
const spMB = n => (n / 1048576).toFixed(0) + ' MB';
async function spRefreshUI(msg) {
  const cb = document.getElementById('awSentPred'); if (!cb) return;
  let ok = false, size = 0;
  try { await spLoadHelper(); ok = await AIModel.installed(); if (ok) size = await AIModel.size(); } catch (e) {}   // installed() is a pure cache lookup, so no online check
  const gate = spGatingOk();
  cb.disabled = !ok || SP.dl || !gate;
  if ((!ok || !gate) && cb.checked) { cb.checked = false; toggleSentencePrediction(false); }
  document.getElementById('awSentDl').style.display = ok ? 'none' : '';
  document.getElementById('awSentDl').disabled = SP.dl;
  document.getElementById('awSentRm').style.display = ok ? '' : 'none';
  document.getElementById('awSentRm').textContent = 'Remove model (' + spMB(size) + ')';
  document.getElementById('awSentMsg').textContent = msg || (!ok ? 'Model not installed \u2013 install in the app' : (!gate ? SP_LOCK_MSG : ''));
  const dsc = document.getElementById('awSentDesc'); if (dsc) dsc.style.display = (ok || msg) ? '' : 'none';
}
async function spDownload() {
  if (SP.dl) return;
  const c = navigator.connection;
  if (c && (c.type === 'cellular' || c.saveData) && !confirm('You appear to be on mobile data. The model is about 130 MB. Download anyway?')) return;
  SP.dl = true;
  const bar = document.getElementById('awSentProg'); bar.value = 0; bar.style.display = '';
  document.getElementById('awSentDl').disabled = true;
  try {
    await spLoadHelper();
    try { navigator.storage && navigator.storage.persist && await navigator.storage.persist(); } catch (e) {}
    await AIModel.download((pct, l, t) => { bar.value = pct; document.getElementById('awSentMsg').textContent = 'Downloading… ' + spMB(l) + ' / ' + spMB(t); });
    document.getElementById('awSentMsg').textContent = 'Saving offline runtime…';
    const rtOk = await spCacheRuntime();
    SP.dl = false; bar.style.display = 'none';
    await spRefreshUI(rtOk ? 'Model installed' : 'Model installed (offline runtime not saved yet — it will retry next time you are online)');
    showToast('Sentence Prediction model installed', 'success');
  } catch (e) {
    SP.dl = false; bar.style.display = 'none';
    await spRefreshUI('Download failed: ' + ((e && e.message) || (window.AIModel && AIModel.lastError) || (window.AIModel ? 'unknown error' : 'could not load vendor/ai/aimodel.js')) + ' — nothing was kept. Tap to retry.');
    document.getElementById('awSentDl').textContent = 'Retry download (~130 MB)';
    showToast('Model download failed', 'error');
  }
}
/* Removing the model takes three separate verifications:
   1) confirm the intent, 2) type REMOVE, 3) press-and-hold for 3 seconds. */
function spVerifyThree() {
  return new Promise((resolve) => {
    const dark = document.body.classList.contains('dark');
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px;';
    const box = document.createElement('div');
    box.style.cssText = 'width:100%;max-width:360px;border-radius:16px;padding:18px;font-family:inherit;box-shadow:0 20px 50px rgba(0,0,0,.4);background:' + (dark ? '#1e1e1e' : '#fff') + ';color:' + (dark ? '#eee' : '#222') + ';';
    ov.appendChild(box);
    const done = (v) => { try { ov.remove(); } catch (e) {} resolve(v); };
    const btn = (label, bg, fg) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.style.cssText = 'flex:1;padding:12px 8px;border:none;border-radius:10px;font-size:14px;font-weight:700;cursor:pointer;font-family:inherit;background:' + bg + ';color:' + fg + ';'; return b; };
    const grey = dark ? '#333' : '#eee', greyFg = dark ? '#ddd' : '#333', red = '#d32f2f';
    const step = (n) => {
      box.innerHTML = '';
      const t = document.createElement('div'); t.style.cssText = 'font-size:12px;font-weight:700;opacity:.6;margin-bottom:6px;'; t.textContent = 'Verification ' + n + ' of 3'; box.appendChild(t);
      const h = document.createElement('div'); h.style.cssText = 'font-size:16px;font-weight:700;margin-bottom:8px;'; box.appendChild(h);
      const d = document.createElement('div'); d.style.cssText = 'font-size:13px;line-height:1.45;opacity:.85;margin-bottom:14px;'; box.appendChild(d);
      const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;'; 
      const cancel = btn('Keep model', grey, greyFg); cancel.onclick = () => done(false);
      if (n === 1) {
        h.textContent = 'Remove the Sentence Prediction model?';
        d.textContent = 'This deletes the ~130 MB on-device model. Sentence Prediction will stop working until you download it again.';
        const go = btn('Continue', red, '#fff'); go.onclick = () => step(2);
        row.append(cancel, go); box.appendChild(row);
      } else if (n === 2) {
        h.textContent = 'Type REMOVE to continue';
        d.textContent = 'Type the word exactly as shown, in capital letters.';
        const inp = document.createElement('input'); inp.type = 'text'; inp.autocapitalize = 'off'; inp.autocomplete = 'off'; inp.spellcheck = false; inp.placeholder = 'REMOVE';
        inp.style.cssText = 'width:100%;box-sizing:border-box;padding:11px;margin-bottom:12px;border-radius:10px;font-size:15px;border:1px solid ' + (dark ? '#555' : '#bbb') + ';background:' + (dark ? '#111' : '#fff') + ';color:inherit;';
        box.insertBefore(inp, d.nextSibling);
        const go = btn('Continue', red, '#fff'); go.disabled = true; go.style.opacity = '.4';
        inp.oninput = () => { const ok = inp.value === 'REMOVE'; go.disabled = !ok; go.style.opacity = ok ? '1' : '.4'; };
        go.onclick = () => { if (inp.value === 'REMOVE') step(3); };
        row.append(cancel, go); box.appendChild(row);
        setTimeout(() => { try { inp.focus(); } catch (e) {} }, 50);
      } else {
        h.textContent = 'Final check: press and hold';
        d.textContent = 'Press and hold the red button for 3 seconds to permanently remove the model. Letting go early cancels.';
        const hold = btn('Hold to remove', red, '#fff'); hold.style.position = 'relative'; hold.style.overflow = 'hidden'; hold.style.touchAction = 'none'; hold.style.userSelect = 'none';
        const fill = document.createElement('span'); fill.style.cssText = 'position:absolute;left:0;top:0;bottom:0;width:0;background:rgba(0,0,0,.35);pointer-events:none;'; hold.appendChild(fill);
        let t0 = 0, raf = 0;
        const tick = () => { const p = Math.min(1, (performance.now() - t0) / 3000); fill.style.width = (p * 100) + '%'; if (p >= 1) { done(true); return; } raf = requestAnimationFrame(tick); };
        const start = (e) => { e.preventDefault(); t0 = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); };
        const stop = () => { cancelAnimationFrame(raf); fill.style.width = '0'; };
        hold.addEventListener('pointerdown', start); ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => hold.addEventListener(ev, stop));
        hold.addEventListener('contextmenu', e => e.preventDefault());
        row.append(cancel, hold); box.appendChild(row);
      }
    };
    document.body.appendChild(ov); step(1);
  });
}
async function spRemove() {
  if (SP.removing) return;
  SP.removing = true;
  try {
    if (!(await spVerifyThree())) return;
    toggleSentencePrediction(false); document.getElementById('awSentPred').checked = false;
    try { await spLoadHelper(); await AIModel.remove(); } catch (e) {}
    document.getElementById('awSentDl').textContent = 'Download model (~130 MB)';
    await spRefreshUI();
    showToast('Sentence Prediction model removed', 'info');
  } finally { SP.removing = false; }
}
function spRecheckGate() {                 // settings changed elsewhere (app Settings, another tab): lock or unlock live
  if (SP.on && !spGatingOk()) { spStop(); }
  if (document.getElementById('awSentPred')) spRefreshUI();
}
window.addEventListener('focus', spRecheckGate);
document.addEventListener('visibilitychange', () => { if (!document.hidden) spRecheckGate(); });
function spStartWorker() {
  if (SP.worker) return;
  const w = SP.worker = new Worker(SP_AI + 'sentworker.js?v=225', { type: 'module' });
  w.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'ready') { SP.ready = true; clearTimeout(SP.loadTimer); spStatus(''); SP.backend = m.backend || ''; spIdle('Ready' + (SP.backend ? ' (' + SP.backend + ')' : '') + '. Keep typing a sentence.'); spSchedule(); }
    else if (m.type === 'error') { SP.ready = false; console.error('[SP worker]', m); const why = (m.message || m.error || 'unknown error'); spStatus('Sentence model failed to load: ' + why); showToast('Sentence model failed to load: ' + why, 'error'); spStop(); }
    else if (m.type === 'result') spOnResult(m);
  };
  w.onerror = (ev) => { console.error('[SP worker error]', ev); const why = (ev && ev.message) || 'worker could not load (open the page over https from GitHub Pages)'; spStatus('Sentence model failed to start: ' + why); showToast('Sentence model failed to start: ' + why, 'error'); spStop(); };
  spStatus('Loading sentence model…'); spIdle();
  clearTimeout(SP.loadTimer); SP.loadTimer = setTimeout(() => { if (SP.on && !SP.ready) spIdle('Still loading the model. This can take a minute on a phone.'); }, 25000);
  w.postMessage({ type: 'init', modelId: AIModel.MODEL_ID });
}
function spStatus(t) { const el = document.getElementById('awStatus'); if (!el) return; el.textContent = t; el.style.display = t ? '' : 'none'; }
function spStop() { SP.on = false; SP.ready = false; spHide(); if (SP.worker) { SP.worker.terminate(); SP.worker = null; } const cb = document.getElementById('awSentPred'); if (cb) cb.checked = false; }
async function toggleSentencePrediction(on) {
  if (!on) { const cb = document.getElementById('awSentPred'); SP.on = false; spHide(); if (SP.worker) { SP.worker.terminate(); SP.worker = null; SP.ready = false; } return; }
  if (!spGatingOk()) { document.getElementById('awSentPred').checked = false; spRefreshUI(); showToast('Sentence Prediction is locked \u2013 enable AI Features and AI Usecases \u203a Sugarcane in the app Settings \u203a AI.', 'info'); return; }
  await spLoadHelper();
  if (!(await AIModel.installed())) { document.getElementById('awSentPred').checked = false; spRefreshUI(); showToast('Model not installed \u2013 install in the app', 'info'); return; }
  SP.on = true; spStartWorker(); spIdle();
}
async function spRestore() {            // saved awSentPred=true: only enable if the model is really installed
  const cb = document.getElementById('awSentPred'); if (cb) cb.checked = false;
  let ok = false;
  try { await spLoadHelper(); ok = await AIModel.installed(); } catch (e) {}
  await spRefreshUI();
  if (ok && spGatingOk()) {
    cb.checked = true; toggleSentencePrediction(true);
    // Top up the offline runtime for users who installed the model before this was cached (skipped on mobile data / data saver)
    const nc = navigator.connection;
    if (navigator.onLine && !(nc && (nc.type === 'cellular' || nc.saveData))) spCacheRuntime();
  }
}

/* ghost rendering */
/* Suggestion banner: built from the same Snippets bar (mobile) and Snippets
   panel (wide screens) components used by Dictation and Magic Typing. */
function spIc(name, size) { return '<span class="material-symbols-outlined" data-dwi="' + name + '"' + (size ? ' style="font-size:' + size + 'px"' : '') + '>' + name + '</span>'; }
function spBuild() {
  if (SP.bar) return;
  const $ = (id) => document.getElementById(id);
  const panel = SP.panel = document.createElement('div');
  panel.id = 'scSentPanel'; panel.className = 'snippet-panel'; panel.setAttribute('role', 'status'); panel.setAttribute('aria-live', 'polite');
  panel.innerHTML =
    '<div class="snippet-panel-head"><span class="snippet-panel-title">Suggestion</span>' +
    '<button type="button" class="snippet-panel-close" id="spPanelX" title="Dismiss">' + spIc('close') + '</button></div>' +
    '<div class="snippet-panel-list"><div class="snippet-row" id="spRow" title="Insert suggestion"><span class="snippet-row-num">' + spIc('auto_awesome', 11) + '</span><span class="snippet-row-text" id="spRowTxt" style="unicode-bidi:plaintext"></span></div></div>' +
    '<div class="snippet-panel-foot"><button type="button" class="snippet-panel-btn" id="spPanelRe">' + spIc('refresh', 15) + '<span>Regenerate</span></button>' +
    '<button type="button" class="snippet-panel-btn primary" id="spPanelOk">' + spIc('check', 15) + 'Insert</button></div>';
  document.body.appendChild(panel);

  const bar = SP.bar = document.createElement('div');
  bar.id = 'scSentBar'; bar.className = 'snippet-toolbar'; bar.setAttribute('role', 'status'); bar.setAttribute('aria-live', 'polite');
  bar.innerHTML =
    '<span class="snippet-toolbar-label">Suggestion</span>' +
    '<div class="snippet-toolbar-chips"><span class="snippet-chip" id="spChip" title="Insert suggestion" style="max-width:none;flex:1;min-width:0"><span class="snippet-chip-num">' + spIc('auto_awesome', 10) + '</span><span class="snippet-chip-text" id="spChipTxt" style="unicode-bidi:plaintext"></span></span></div>' +
    '<button type="button" class="snippet-toolbar-add" id="spBarRe" title="Regenerate">' + spIc('refresh', 16) + '</button>' +
    '<button type="button" class="snippet-toolbar-done" id="spBarOk" title="Insert">' + spIc('check', 16) + 'Insert</button>';
  const anchor = $('scMagicBar') || $('scDictBar') || $('snippetToolbar');
  if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(bar, anchor.nextSibling);
  else { const tb = document.querySelector('.toolbar'); if (tb && tb.parentNode) tb.parentNode.insertBefore(bar, tb.nextSibling); else document.body.appendChild(bar); }

  [panel, bar].forEach((el) => {
    el.addEventListener('mousedown', (e) => { e.preventDefault(); });          // keep the caret in the page
    el.addEventListener('pointerdown', () => { SP.hold = true; setTimeout(() => { SP.hold = false; }, 600); });
  });
  ['spBarRe', 'spPanelRe'].forEach((id) => $(id).addEventListener('click', () => spRegenerate()));
  ['spBarOk', 'spPanelOk', 'spChip', 'spRow'].forEach((id) => $(id).addEventListener('click', () => spAccept()));
  $('spPanelX').addEventListener('click', () => spHide());
  window.addEventListener('resize', spSyncLayout);
}
function spSyncLayout() {
  if (!SP.bar) return;
  const $ = (id) => document.getElementById(id);
  let h = 0, on = false;
  ['snippetToolbar', 'scDictBar', 'scMagicBar', 'scSentBar'].forEach((id) => {
    const e = $(id); if (e && e.classList.contains('open')) { on = true; h += e.offsetHeight || 0; }
  });
  document.body.classList.toggle('sc-snippet-bar-on', on);
  if (on && h) document.documentElement.style.setProperty('--sc-snippet-h', h + 'px');
  const sp = $('snippetPanel');
  SP.panel.style.bottom = (sp && sp.classList.contains('open') && sp.offsetHeight) ? (sp.offsetHeight + 34) + 'px' : '';
}
function spPanelsClose() {
  if (!SP.bar) return;
  SP.bar.classList.remove('open'); SP.panel.classList.remove('open'); spSyncLayout();
}
function spHide() {
  clearTimeout(SP.timer); SP.sug = ''; SP.anchor = null; SP.id++; SP.regenBusy = false; SP.regenN = 0;
  if (SP.worker) SP.worker.postMessage({ type: 'cancel' });
  const g = document.getElementById('sentGhost'); if (g) g.style.display = 'none';
  spIdle();
}
function spCaret() {
  if (!SP.on) return null;
  const sel = getSelection(); if (!sel || !sel.rangeCount || !sel.isCollapsed) return null;
  const r = sel.getRangeAt(0), n = r.startContainer;
  if (n.nodeType !== 3 || r.startOffset !== n.nodeValue.length) return null;     // end of text run only
  const pc = n.parentElement && n.parentElement.closest('#editorArea .page-content');
  if (!pc || !pc.isContentEditable) return null;
  return { node: n, offset: r.startOffset, text: n.nodeValue, pc, range: r };
}
function spSame(a) {
  const c = spCaret(); return !!(c && a && c.node === a.node && c.offset === a.offset && c.text === a.text) && c;
}
function spUi(text, canAct, busy) {
  if (!SP.on) return;
  spBuild();
  const $ = (id) => document.getElementById(id);
  $('spChipTxt').textContent = text; $('spRowTxt').textContent = text;
  ['spBarRe', 'spPanelRe', 'spBarOk', 'spPanelOk'].forEach((id) => { $(id).style.display = canAct ? '' : 'none'; });
  ['spBarRe', 'spPanelRe'].forEach((id) => { const e = $(id); e.classList.toggle('at-max', !!busy); e.disabled = !!busy; });
  SP.bar.classList.add('open');
  SP.panel.classList.add('open');
  const ft = SP.panel.querySelector('.snippet-panel-foot'); if (ft) ft.style.display = canAct ? '' : 'none';
  spSyncLayout();
}
function spIdle(msg) {
  if (!SP.on) { spPanelsClose(); return; }
  spUi(msg || (SP.ready ? 'Keep typing for suggestions' : 'Loading model\u2026'), false, false);
}
function spRender() {
  const a = SP.anchor, c = a && SP.sug && spSame(a);
  if (!c) { spIdle(); return; }
  spUi(SP.regenBusy ? 'Thinking of another\u2026' : SP.sug.replace(/^\s+/, ''), true, SP.regenBusy);
}
function spAsk(regen) {
  if (!SP.worker || !SP.ready || !SP.lastText) return;
  const msg = { type: 'predict', id: ++SP.id, text: SP.lastText };
  if (regen) { SP.regenN++; Object.assign(msg, { regen: SP.regenN, temperature: Math.min(1.1, 0.6 + 0.2 * SP.regenN), seed: (Date.now() % 100000) + SP.regenN, avoid: SP.sug }); }
  SP.worker.postMessage(msg);
}
function spRegenerate() {
  if (!SP.anchor || !SP.sug || SP.regenBusy) return;
  if (!spSame(SP.anchor) && !spRestoreCaret()) { spHide(); return; }
  SP.regenBusy = true; SP.regenTries = 0; spRender(); spAsk(true);
}
function spOnResult(m) {
  if (m.id !== SP.id) return;                                   // stale
  if (m.error) { SP.regenBusy = false; console.error('[SP predict]', m.error); spIdle('Prediction failed: ' + String(m.error).slice(0, 90)); return; }
  if (!m.text) { if (SP.regenBusy) { SP.regenBusy = false; spRender(); showToast('No other suggestion found', 'info'); } else spIdle('No suggestion for this text'); return; }
  if (!spSame(SP.anchor) && !spRestoreCaret()) return;
  if (SP.regenBusy && SP.sug && m.text.trim() === SP.sug.trim() && SP.regenTries < 2) { SP.regenTries++; spAsk(true); return; }
  if (SP.regenBusy && SP.sug && m.text.trim() === SP.sug.trim()) showToast('Got the same suggestion again', 'info');
  SP.regenBusy = false; SP.sug = m.text; spRender();
}
function spRestoreCaret() {            // the tap may have moved the caret; put it back at the anchor
  const a = SP.anchor; if (!a || !a.node || !a.node.isConnected || a.node.nodeValue !== a.text) return false;
  try { const r = document.createRange(); r.setStart(a.node, a.offset); r.collapse(true); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); } catch (e) { return false; }
  return !!spSame(a);
}
function spPromptFor(c) {
  const blk = c.node.parentElement.closest('p,li,h1,h2,h3,h4,h5,h6,td,th,blockquote,div') || c.pc;
  const r = document.createRange(); r.setStart(blk, 0); r.setEnd(c.node, c.offset);
  return r.toString().slice(-300);
}
function spSchedule() {
  clearTimeout(SP.timer);
  if (!SP.on || !SP.ready) return;
  SP.timer = setTimeout(() => {
    const c = spCaret(); if (!c) { spIdle('Put the cursor at the end of a sentence'); return; }
    const text = spPromptFor(c).replace(/\u00a0/g, ' '); if (text.replace(/\s/g, '').length < 8) { spIdle(); return; }
    SP.anchor = { node: c.node, offset: c.offset, text: c.text };
    SP.lastText = text; SP.regenN = 0; SP.regenBusy = false;
    SP.worker.postMessage({ type: 'predict', id: ++SP.id, text });
    spUi('Thinking\u2026', false, false);
  }, 150);
}
document.addEventListener('input', (e) => {
  if (!SP.on || !e.target.closest || !e.target.closest('#editorArea .page-content')) return;
  if (SP.skip) { SP.skip = false; return; }                   // the Tab insertion itself
  const keep = SP.id; spHide(); SP.id = keep + 1; spSchedule();
}, true);

function spAccept() {
  if (!SP.sug || SP.regenBusy || (!spSame(SP.anchor) && !spRestoreCaret())) { if (!SP.regenBusy) spHide(); return false; }
  let t = SP.sug; if (SP.anchor && /\s$/.test(SP.anchor.text) && /^\s/.test(t)) t = t.replace(/^\s+/, '');
  spHide(); SP.skip = true;
  if (!document.execCommand('insertText', false, t)) SP.skip = false;
  setTimeout(() => { SP.skip = false; }, 0);
  return true;
}
document.addEventListener('compositionend', () => { if (SP.on) setTimeout(() => { spHide(); spSchedule(); }, 0); }, true);
document.addEventListener('keydown', (e) => {
  if (!SP.on || !SP.sug) return;
  if (e.key === 'Escape') { spHide(); return; }
  if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing) {
    if (!spSame(SP.anchor)) { spHide(); return; }
    e.preventDefault(); e.stopImmediatePropagation(); spAccept();
  }
}, true);
document.addEventListener('mousedown', (e) => { if (SP.sug && !(e.target && e.target.closest && e.target.closest('#scSentBar,#scSentPanel'))) spHide(); }, true);
window.addEventListener('scroll', (e) => { if (SP.sug && !(e.target && e.target.closest && e.target.closest('#scSentBar,#scSentPanel'))) spHide(); }, true);
document.addEventListener('selectionchange', () => { if (SP.sug && !SP.hold && !SP.regenBusy && !spSame(SP.anchor)) spHide(); });
document.addEventListener('DOMContentLoaded', () => { if (document.getElementById('awSentPred')) spRefreshUI(); });

function toggleAutoAssist(on) {
  AW.autoAssist = on;
  // Dim sub-toggles visually — Auto Assist manages them
  ['awSubToggles','awSubToggles2'].forEach(id => {
    const subToggles = document.getElementById(id);
    if (subToggles) {
      subToggles.style.opacity = on ? '0.45' : '1';
      subToggles.style.pointerEvents = on ? 'none' : 'auto';
    }
  });
  if (on) {
    // 1. Grammar Check ON
    const gcCb = document.getElementById('awGrammarCheck');
    if (gcCb && !gcCb.checked) { gcCb.checked = true; toggleGrammarCheck(true); }
    // 2. Spell Check ON
    const scCb = document.getElementById('awSpellCheck');
    if (scCb && !scCb.checked) { scCb.checked = true; toggleSpellCheck(true); }
    // 3. Word Prediction ON
    const wpCb = document.getElementById('awWordPred');
    if (wpCb && !wpCb.checked) { wpCb.checked = true; toggleWordPrediction(true); }
    showToast('Auto Assist on — grammar & spelling auto-fixed after each sentence', 'success');
  } else {
    showToast('Auto Assist disabled', 'info');
  }
  updateAwIndicators();
}

function updateAwIndicators() {
  const container = document.getElementById('awIndicators');
  if (!container) return;
  container.innerHTML = '';
  if (AW.autoAssist) {
    container.innerHTML += '<div class="aw-indicator"><span class="material-symbols-outlined" style="font-size:13px">auto_fix_high</span>Auto Assist</div>';
  }
  if (AW.spellCheck) {
    container.innerHTML += '<div class="aw-indicator"><span class="material-symbols-outlined" style="font-size:13px">spellcheck</span>Spell</div>';
  }
}

// Sentence-end auto-fix: fires only when Auto Assist is on (not just grammar check alone)
// Lints and fixes only the paragraph the cursor is currently in
document.addEventListener('keyup', async function(e) {
  // Requires Auto Assist ON + grammar check active + Harper ready
  if (!AW.autoAssist) return;
  if (!AW.grammarCheck) return;
  if (!window.HarperEngine || !window.HarperEngine.isLoaded) return;
  if (e.key !== '.' && e.key !== '!' && e.key !== '?') return;
  // Only fire inside a page-content editable
  const pc = e.target.closest ? e.target.closest('.page-content') : null;
  if (!pc) return;

  clearTimeout(AW.autoAssistTimer);
  AW.autoAssistTimer = setTimeout(async () => {
    // Find the block element (p, h1-h6, div, li…) containing the cursor
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const anchorNode = sel.anchorNode;
    if (!anchorNode) return;

    // Walk up to find the nearest block-level ancestor inside page-content
    const BLOCK_TAGS = new Set(['P','H1','H2','H3','H4','H5','H6','LI','BLOCKQUOTE','DIV','TD','TH']);
    let blockEl = anchorNode.nodeType === Node.ELEMENT_NODE ? anchorNode : anchorNode.parentElement;
    while (blockEl && blockEl !== pc) {
      if (BLOCK_TAGS.has(blockEl.tagName)) break;
      blockEl = blockEl.parentElement;
    }
    // Fall back to the whole page if no block found
    if (!blockEl || blockEl === pc) blockEl = pc;

    // Save cursor so we can restore after DOM manipulation
    const savedCursor = saveCursorPosition(pc);

    // Clear any existing grammar-error spans inside this block
    blockEl.querySelectorAll('.grammar-error').forEach(el => {
      if (el.parentNode) {
        el.parentNode.replaceChild(document.createTextNode(el.textContent), el);
      }
    });
    blockEl.normalize();

    // Collect text nodes inside the block
    const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT, {
      acceptNode: n => {
        const tag = n.parentNode && n.parentNode.tagName ? n.parentNode.tagName.toUpperCase() : '';
        if (tag === 'SCRIPT' || tag === 'STYLE') return NodeFilter.FILTER_REJECT;
        return n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    const textNodes = [];
    let tn;
    while (tn = walker.nextNode()) textNodes.push(tn);

    let fixCount = 0;

    for (const node of textNodes) {
      const text = node.nodeValue;
      if (!text.trim() || text.length < 3) continue;
      try {
        const lints = await window.HarperEngine.linter.lint(text);
        if (!lints || !lints.length) continue;

        // Apply fixes right-to-left so indices stay valid
        const sorted = [...lints].sort((a, b) => b.span().start - a.span().start);
        let fixed = text;
        for (const lint of sorted) {
          const sp = lint.span();
          const suggestions = Array.from(lint.suggestions()).map(s => s.get_replacement_text() || '(Remove)');
          if (suggestions.length > 0) {
            const replacement = suggestions[0] === '(Remove)' ? '' : suggestions[0];
            fixed = fixed.slice(0, sp.start) + replacement + fixed.slice(sp.end);
            fixCount++;
          }
        }
        // Write the fixed text back into the live text node directly
        if (fixed !== text) node.nodeValue = fixed;
      } catch(ex) { /* keep original on error */ }
    }

    // Restore cursor to where the user was typing
    restoreCursorPosition(pc, savedCursor);

    if (fixCount > 0) {
      scheduleAutoSave();
    }
  }, 600);
}, true);

/* ═══════════════════════════════════════════════════════
   PLACEHOLDER BLOCKS
═══════════════════════════════════════════════════════ */
AW.placeholders = {}; // { key: [val1, val2, ...] }
AW.placeholderEnabled = false;

function togglePlaceholderBlocks(on) {
  AW.placeholderEnabled = on;
  const panel = document.getElementById('awPlaceholderPanel');
  if (panel) panel.style.display = on ? 'block' : 'none';
}

function awAddPlaceholder() {
  const key = (document.getElementById('awPhInput').value || '').trim().toLowerCase().replace(/\s+/g,'_');
  const raw = (document.getElementById('awPhOutput').value || '').trim();
  if (!key || !raw) { showToast('Enter a placeholder name and output value(s)', 'error'); return; }
  const vals = raw.split(',').map(v => v.trim()).filter(Boolean);
  AW.placeholders[key] = vals;
  document.getElementById('awPhInput').value = '';
  document.getElementById('awPhOutput').value = '';
  renderPlaceholderList();
  showToast(`Placeholder [${key}] added`, 'success');
}

function renderPlaceholderList() {
  const list = document.getElementById('awPlaceholderList');
  if (!list) return;
  list.innerHTML = '';
  const entries = Object.entries(AW.placeholders);
  if (!entries.length) {
    list.innerHTML = '<div style="padding:12px;font-size:12px;color:#999;text-align:center">No placeholders yet. Add one above.</div>';
    return;
  }
  entries.forEach(([key, vals]) => {
    const div = document.createElement('div');
    div.className = 'aw-ph-item';
    div.innerHTML = `<span class="aw-ph-key">[${escHtml(key)}]</span><span class="aw-ph-val">&rarr; ${escHtml(vals.join(', '))}</span><button class="aw-ph-del" onclick="awDeletePlaceholder('${escHtml(key)}')" title="Remove"><span class="material-symbols-outlined" style="font-size:14px">close</span></button>`;
    list.appendChild(div);
  });
}

function awDeletePlaceholder(key) {
  delete AW.placeholders[key];
  renderPlaceholderList();
  showToast(`Placeholder [${key}] removed`, 'info');
}

/* ═══════════════════════════════════════════════════════
   AUTOFILL EXAMPLE DATA (AED)
   Fetches mahi902.github.io/Oryn/data/text/aed.txt
   Format per line:  fieldname="val1","val2","val3"
═══════════════════════════════════════════════════════ */
const AED = {
  data: null,          // parsed { fieldname: [val1, val2, ...] }
  loading: false,
  error: null,
  AED_URL: 'https://mahi902.github.io/Oryn/data/text/aed.txt',

  /* Parse the raw aed.txt text into a map */
  parse(raw) {
    const map = {};
    raw.split('\n').forEach(line => {
      line = line.trim();
      if (!line) return;
      const eq = line.indexOf('=');
      if (eq === -1) return;
      const key = line.slice(0, eq).trim().toLowerCase();
      const rest = line.slice(eq + 1).trim();
      // Extract all "..." values
      const vals = [];
      const re = /"([^"]*)"/g;
      let m;
      while ((m = re.exec(rest)) !== null) vals.push(m[1]);
      if (key && vals.length) map[key] = vals;
    });
    return map;
  },

  /* Load with cache */
  async load() {
    if (this.data) return this.data;
    if (this.loading) {
      // wait for it
      await new Promise(r => {
        const iv = setInterval(() => { if (!this.loading) { clearInterval(iv); r(); }}, 80);
      });
      return this.data;
    }
    this.loading = true;
    this.error = null;
    try {
      const res = await fetch(this.AED_URL, {cache: 'no-cache'});
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const txt = await res.text();
      this.data = this.parse(txt);
    } catch(e) {
      this.error = e.message;
      this.data = null;
    }
    this.loading = false;
    return this.data;
  }
};

/* ── Scan a text for [bracket] tokens, return unique keys ── */
function aedScanText(text) {
  const re = /\[([^\[\]]+)\]/g;
  const found = new Set();
  let m;
  while ((m = re.exec(text)) !== null) found.add(m[1].trim().toLowerCase());
  return [...found];
}

/* ── Replace [key] tokens in a DOM container ── */
function aedApplyToContainer(container, assignments) {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let n;
  while (n = walker.nextNode()) nodes.push(n);
  nodes.forEach(tn => {
    const text = tn.nodeValue;
    const re = /\[([^\[\]]+)\]/g;
    let match, changed = false, lastIdx = 0;
    const frag = document.createDocumentFragment();
    while ((match = re.exec(text)) !== null) {
      const key = match[1].trim().toLowerCase();
      if (!(key in assignments)) continue;
      changed = true;
      if (lastIdx < match.index) frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
      frag.appendChild(document.createTextNode(assignments[key]));
      lastIdx = match.index + match[0].length;
    }
    if (changed) {
      if (lastIdx < text.length) frag.appendChild(document.createTextNode(text.slice(lastIdx)));
      tn.parentNode.replaceChild(frag, tn);
    }
  });
}

/* ── Build the choice UI (step 2: field → value picker) ── */
function aedBuildChoiceUI(keys, aedData, onInsert) {
  const knownKeys = keys.filter(k => aedData && aedData[k]);
  const unknownKeys = keys.filter(k => !aedData || !aedData[k]);

  let html = '';

  if (knownKeys.length) {
    html += `<div class="aed-section-label"><span class="material-symbols-outlined" style="font-size:13px;color:var(--ui-link)">check_circle</span>Will be replaced</div>`;
    knownKeys.forEach(k => {
      const vals = aedData[k];
      const opts = vals.map((v,i) => `<option value="${i}">${escHtml(v)}</option>`).join('');
      html += `<div class="aed-field-row">
        <span class="aed-field-key">[${escHtml(k)}]</span>
        <select class="aed-select" id="aed_sel_${escHtml(k)}" title="Choose a value">
          <option value="__random__">🎲 Random</option>
          ${opts}
        </select>
        <span class="aed-preview-badge" id="aed_prev_${escHtml(k)}">${escHtml(vals[0])}</span>
      </div>`;
    });
  }

  if (unknownKeys.length) {
    html += `<div class="aed-section-label" style="margin-top:14px;"><span class="material-symbols-outlined" style="font-size:13px;color:#90a4ae">cancel</span>Not in database (kept as-is)</div>`;
    unknownKeys.forEach(k => {
      html += `<div class="aed-unchanged-row"><span class="aed-unchanged-key">[${escHtml(k)}]</span><span class="aed-unchanged-val">No example data found</span></div>`;
    });
  }

  if (!knownKeys.length && !unknownKeys.length) {
    html = '<div class="aed-error">No [bracket] placeholders found in the selected content.</div>';
  }

  return { html, knownKeys, unknownKeys };
}

/* ── Resolve assignments from the UI selects ── */
function aedResolveAssignments(knownKeys, aedData) {
  const assignments = {};
  knownKeys.forEach(k => {
    const sel = document.getElementById('aed_sel_' + k);
    const vals = aedData[k];
    if (!sel || sel.value === '__random__') {
      assignments[k] = vals[Math.floor(Math.random() * vals.length)];
    } else {
      assignments[k] = vals[parseInt(sel.value)] ?? vals[0];
    }
  });
  return assignments;
}

/* ── Update preview badge when select changes ── */
function aedOnSelectChange(k) {
  const sel = document.getElementById('aed_sel_' + k);
  const prev = document.getElementById('aed_prev_' + k);
  if (!sel || !prev) return;
  const aedData = AED.data;
  if (!aedData || !aedData[k]) return;
  if (sel.value === '__random__') {
    prev.textContent = '';
    prev.className = 'aed-random-badge';
    prev.textContent = 'random';
  } else {
    prev.className = 'aed-preview-badge';
    prev.textContent = aedData[k][parseInt(sel.value)] ?? '';
  }
}

/* ────────────────────────────────────────────────────────
   FLOW A: from Text Popup (selected text has [brackets])
──────────────────────────────────────────────────────── */
let _aedSavedRange = null;

function aedCheckTextPopup() {
  const btn = document.getElementById('tpAutofillBtn');
  if (!btn) return;
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) { btn.style.display = 'none'; return; }
  const text = sel.toString();
  const keys = aedScanText(text);
  btn.style.display = keys.length ? 'inline-flex' : 'none';
}

function openAedFromPopup() {
  // Save range before popup closes
  const sel = window.getSelection();
  if (sel && sel.rangeCount) _aedSavedRange = sel.getRangeAt(0).cloneRange();
  hideTextPopup();

  const content = document.getElementById('aedPopupContent');
  const footer = document.getElementById('aedPopupFooter');
  content.innerHTML = '<div class="aed-loading"><div class="aed-spin"></div><br>Loading example data…</div>';
  footer.innerHTML = '';
  openMdl('aedFromPopupMdl');

  AED.load().then(data => {
    if (!data) {
      content.innerHTML = `<div class="aed-error">Could not load example data: ${escHtml(AED.error || 'Unknown error')}</div>`;
      footer.innerHTML = `<button class="mbtn sec" onclick="closeMdl('aedFromPopupMdl')">Close</button>`;
      return;
    }

    // Get the selected text keys
    let keys = [];
    if (_aedSavedRange) {
      const tmp = document.createElement('div');
      tmp.appendChild(_aedSavedRange.cloneContents());
      keys = aedScanText(tmp.textContent);
    }

    if (!keys.length) {
      content.innerHTML = '<div class="aed-error">No [bracket] placeholders found in selected text.</div>';
      footer.innerHTML = `<button class="mbtn sec" onclick="closeMdl('aedFromPopupMdl')">Close</button>`;
      return;
    }

    const {html, knownKeys} = aedBuildChoiceUI(keys, data, null);
    content.innerHTML = html;

    // Wire up select onchange
    knownKeys.forEach(k => {
      const sel2 = document.getElementById('aed_sel_' + k);
      if (sel2) sel2.addEventListener('change', () => aedOnSelectChange(k));
    });

    footer.innerHTML = `
      <button class="mbtn sec" onclick="closeMdl('aedFromPopupMdl')">Cancel</button>
      <button class="mbtn primary" onclick="aedInsertFromPopup()">
        <span class="material-symbols-outlined" style="font-size:15px">check</span>Insert
      </button>`;
    footer.querySelector('.mbtn.primary').__knownKeys = knownKeys;
  });
}

function aedInsertFromPopup() {
  const data = AED.data;
  if (!data || !_aedSavedRange) { closeMdl('aedFromPopupMdl'); return; }

  // Collect keys from the DOM (they were rendered)
  const knownKeys = [...document.querySelectorAll('#aedPopupContent .aed-select')]
    .map(s => s.id.replace('aed_sel_', ''));

  const assignments = aedResolveAssignments(knownKeys, data);

  // Restore selection and replace
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(_aedSavedRange);

  // Create a fragment with replaced text
  const frag = _aedSavedRange.extractContents();
  const tmpDiv = document.createElement('div');
  tmpDiv.appendChild(frag);
  aedApplyToContainer(tmpDiv, assignments);
  // Re-insert
  while (tmpDiv.firstChild) _aedSavedRange.insertNode(tmpDiv.lastChild);

  _aedSavedRange = null;
  closeMdl('aedFromPopupMdl');
  showToast('Autofill applied!', 'success');
}

/* ────────────────────────────────────────────────────────
   FLOW B: from Manage Placeholders button (page picker → field picker → insert)
──────────────────────────────────────────────────────── */
let _aedManageStep = 1;
let _aedSelectedPages = [];
let _aedFoundKeys = [];

function openAedFromManage() {
  _aedManageStep = 1;
  _aedSelectedPages = [];
  _aedFoundKeys = [];

  const content = document.getElementById('aedContent');
  const footer = document.getElementById('aedFooter');
  content.innerHTML = '<div class="aed-loading"><div class="aed-spin"></div><br>Loading example data…</div>';
  footer.innerHTML = '';
  openMdl('aedMdl');

  AED.load().then(data => {
    if (!data) {
      content.innerHTML = `<div class="aed-error">Could not load example data: ${escHtml(AED.error || 'Unknown error')}</div>`;
      footer.innerHTML = `<button class="mbtn sec" onclick="closeMdl('aedMdl')">Close</button>`;
      return;
    }
    aedRenderManageStep1();
  });
}

/* ═══════════════════════════════════════════════════════
   CONTEXT EXPANSION — local, on-device "fill the gaps" tool.
   Gated by AI Features + AI Usecases > Sugarcane, set in the
   app's Settings → AI (stored as cookies shared across the site).
═══════════════════════════════════════════════════════ */
const CE_DEFAULTS = { accuracy: 70, creativity: 30, rounds: 4, expandPercent: 20, contextWords: 8, fullSelection: false, requireChange: false };

function ceGatingOk() {
  try { return getCookie('ai_features_enabled') === 'true' && getCookie('ai_usecase_sugarcane') === 'true'; }
  catch(e) { return false; }
}

function ceGetOptions() {
  return {
    accuracy: parseInt(localStorage.getItem('ce_accuracy')) || CE_DEFAULTS.accuracy,
    creativity: parseInt(localStorage.getItem('ce_creativity')) || CE_DEFAULTS.creativity,
    rounds: Math.min(200, Math.max(1, parseInt(localStorage.getItem('ce_rounds')) || CE_DEFAULTS.rounds)),
    expandPercent: Math.min(100, Math.max(0, (localStorage.getItem('ce_expand_percent') !== null ? parseInt(localStorage.getItem('ce_expand_percent')) : CE_DEFAULTS.expandPercent))),
    contextWords: Math.min(50, Math.max(1, parseInt(localStorage.getItem('ce_context_words')) || CE_DEFAULTS.contextWords)),
    fullSelection: localStorage.getItem('ce_full_selection') === 'true',
    requireChange: localStorage.getItem('ce_require_change') === 'true'
  };
}

function ceFullSelectionOn() { const el = document.getElementById('ceFullSelection'); return el ? el.checked : false; }

function ceInit() {
  const cb = document.getElementById('awContextExpand');
  const panel = document.getElementById('ceOptionsPanel');
  const notice = document.getElementById('ceLockedNotice');
  const sub = document.getElementById('ceRowSub');
  if (!cb) return;
  const gated = ceGatingOk();
  const enabledLocally = localStorage.getItem('ce_enabled') === 'true';
  if (!gated) {
    cb.checked = false;
    cb.disabled = true;
    if (panel) panel.style.display = 'none';
    if (notice) notice.style.display = 'block';
    if (sub) sub.textContent = 'Locked — enable in app Settings → AI';
  } else {
    cb.disabled = false;
    if (notice) notice.style.display = 'none';
    if (sub) sub.textContent = 'Fill gaps in selected text using your sources';
    cb.checked = enabledLocally;
    if (panel) panel.style.display = enabledLocally ? 'block' : 'none';
  }
}

function toggleContextExpansion(on) {
  if (on && !ceGatingOk()) {
    const cb = document.getElementById('awContextExpand');
    if (cb) cb.checked = false;
    showToast('Enable AI Features and the Sugarcane usecase in Settings → AI first.', 'error');
    ceInit();
    return;
  }
  localStorage.setItem('ce_enabled', on ? 'true' : 'false');
  const panel = document.getElementById('ceOptionsPanel');
  if (panel) panel.style.display = on ? 'block' : 'none';
}

function openCeOptions() {
  const o = ceGetOptions();
  document.getElementById('ceAccuracy').value = o.accuracy;
  document.getElementById('ceAccuracyVal').textContent = o.accuracy + '%';
  document.getElementById('ceCreativity').value = o.creativity;
  document.getElementById('ceCreativityVal').textContent = o.creativity + '%';
  document.getElementById('ceRounds').value = o.rounds;
  document.getElementById('ceExpandPercent').value = o.expandPercent;
  document.getElementById('ceContextWords').value = o.contextWords;
  document.getElementById('ceFullSelection').checked = o.fullSelection;
  document.getElementById('ceContextWordsVal').textContent = o.fullSelection ? 'Full Selection' : String(o.contextWords);
  document.getElementById('ceRequireChange').checked = o.requireChange;
  openMdl('ceOptionsMdl');
}

function saveCeOptions() {
  localStorage.setItem('ce_accuracy', document.getElementById('ceAccuracy').value);
  localStorage.setItem('ce_creativity', document.getElementById('ceCreativity').value);
  localStorage.setItem('ce_rounds', Math.min(200, Math.max(1, parseInt(document.getElementById('ceRounds').value) || 4)));
  localStorage.setItem('ce_expand_percent', Math.min(100, Math.max(0, parseInt(document.getElementById('ceExpandPercent').value) || 0)));
  localStorage.setItem('ce_context_words', Math.min(50, Math.max(1, parseInt(document.getElementById('ceContextWords').value) || 8)));
  localStorage.setItem('ce_full_selection', document.getElementById('ceFullSelection').checked ? 'true' : 'false');
  localStorage.setItem('ce_require_change', document.getElementById('ceRequireChange').checked ? 'true' : 'false');
  closeMdl('ceOptionsMdl');
  showToast('Context Expansion options saved', 'success');
}

/* ── Show/hide the "Expand Context" button in the text selection popup ── */
function ceCheckTextPopup() {
  const btn = document.getElementById('tpExpandContextBtn');
  if (!btn) return;
  const on = localStorage.getItem('ce_enabled') === 'true' && ceGatingOk();
  if (!on) { btn.style.display = 'none'; return; }
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) { btn.style.display = 'none'; return; }
  const words = sel.toString().trim().split(/\s+/).filter(Boolean);
  btn.style.display = words.length >= 3 ? 'inline-flex' : 'none';
}

/* ── Text helpers ── */
function ceStripHtml(html) {
  const d = document.createElement('div');
  d.innerHTML = html || '';
  return d.textContent || d.innerText || '';
}
function ceTokenize(text) { return (text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean); }
function ceNormWord(w) { return (w || '').toLowerCase().replace(/^[^a-z0-9'-]+|[^a-z0-9'-]+$/gi, ''); }

/* ── Gather corpus text from every enabled source ── */
async function ceGatherCorpus() {
  const chunks = [];
  try { document.querySelectorAll('#editorArea .page-content').forEach(p => chunks.push(ceStripHtml(p.innerHTML))); } catch(e) {}

  const docsMode = getCookie('ai_ds_sugarcane_docs');
  if (docsMode === 'pinned' || docsMode === 'local') {
    try {
      const all = await dbGetAll();
      const pinnedSet = (typeof _recPinned !== 'undefined') ? _recPinned : new Set();
      const docs = docsMode === 'pinned' ? all.filter(d => pinnedSet.has(d.id)) : all;
      docs.slice(0, 40).forEach(d => {
        try {
          const parsed = JSON.parse(d.data);
          (parsed.pages || []).forEach(html => chunks.push(ceStripHtml(html)));
        } catch(e) {}
      });
    } catch(e) {}
  }

  let external = [];
  try { external = JSON.parse(decodeURIComponent(getCookie('ai_ds_external') || '')) || []; } catch(e) { external = []; }
  for (const src of external.slice(0, 15)) {
    try {
      const resp = await fetch(src.url, { mode: 'cors', cache: 'no-cache' });
      if (!resp.ok) continue;
      const raw = await resp.text();
      chunks.push(src.type === 'page' ? ceStripHtml(raw) : raw);
    } catch(e) { /* CORS / network failures are skipped silently */ }
  }
  return chunks.join(' \n ');
}

/* ── Build a lightweight n-gram model (order 1 + order 2, forward + backward) ── */
function ceBuildModel(corpusText) {
  const tokens = ceTokenize(corpusText);
  const fwd1 = new Map(), fwd2 = new Map(), bwd1 = new Map(), bwd2 = new Map();
  const bump = (map, key, word) => { if (!key) return; if (!map.has(key)) map.set(key, new Map()); const m = map.get(key); m.set(word, (m.get(word) || 0) + 1); };
  for (let i = 0; i < tokens.length; i++) {
    const w = tokens[i];
    if (!ceNormWord(w)) continue;
    if (i >= 1) bump(fwd1, ceNormWord(tokens[i-1]), w);
    if (i >= 2) bump(fwd2, ceNormWord(tokens[i-2]) + ' ' + ceNormWord(tokens[i-1]), w);
    if (i <= tokens.length - 2) bump(bwd1, ceNormWord(tokens[i+1]), w);
    if (i <= tokens.length - 3) bump(bwd2, ceNormWord(tokens[i+1]) + ' ' + ceNormWord(tokens[i+2]), w);
  }
  return { fwd1, fwd2, bwd1, bwd2 };
}

/* ── Choose a candidate from a weighted frequency map ── */
function ceChooseFromCounts(counts, accuracy, creativity, avoidWord) {
  if (!counts || !counts.size) return null;
  let entries = [...counts.entries()];
  if (avoidWord) { const f = entries.filter(([w]) => ceNormWord(w) !== ceNormWord(avoidWord)); if (f.length) entries = f; }
  entries.sort((a, b) => b[1] - a[1]);
  const poolSize = Math.max(1, Math.round(entries.length * (1 - accuracy / 100) * (0.4 + creativity / 100)) || 1);
  const pool = entries.slice(0, Math.max(1, Math.min(entries.length, poolSize + 1)));
  if (Math.random() * 100 < creativity && pool.length > 1) return pool[Math.floor(Math.random() * pool.length)][0];
  return pool[0][0];
}

/* ── Predict a word given surrounding before/after context ── */
function cePredictWord(model, beforeWords, afterWords, accuracy, creativity, currentWord) {
  const b1 = beforeWords.length ? ceNormWord(beforeWords[beforeWords.length - 1]) : '';
  const b2 = beforeWords.length >= 2 ? ceNormWord(beforeWords[beforeWords.length - 2]) + ' ' + b1 : '';
  const a1 = afterWords.length ? ceNormWord(afterWords[0]) : '';
  const a2 = afterWords.length >= 2 ? a1 + ' ' + ceNormWord(afterWords[1]) : '';

  const candidates = new Map();
  const merge = (counts, weight) => { if (!counts) return; counts.forEach((c, w) => candidates.set(w, (candidates.get(w) || 0) + c * weight)); };
  if (b2 && model.fwd2.has(b2)) merge(model.fwd2.get(b2), 3);
  if (b1 && model.fwd1.has(b1)) merge(model.fwd1.get(b1), 2);
  if (a2 && model.bwd2.has(a2)) merge(model.bwd2.get(a2), 3);
  if (a1 && model.bwd1.has(a1)) merge(model.bwd1.get(a1), 2);
  if (!candidates.size) return null;
  return ceChooseFromCounts(candidates, accuracy, creativity, currentWord);
}

/* ── Round-based gap fill: round 1 = odd word positions, round 2 = even, alternating ── */
function ceRunRoundsSync(words, model, options) {
  const result = words.slice();
  for (let round = 1; round <= options.rounds; round++) {
    const targetOdd = round % 2 === 1;
    for (let i = 0; i < result.length; i++) {
      const isOdd = (i + 1) % 2 === 1;
      if (targetOdd !== isOdd) continue;
      const ctxSpan = options.fullSelection ? result.length : options.contextWords;
      const before = result.slice(Math.max(0, i - ctxSpan), i);
      const after = result.slice(i + 1, i + 1 + ctxSpan);
      const current = result[i];
      const predicted = cePredictWord(model, before, after, options.accuracy, options.creativity, current);
      if (!predicted) continue;
      const isDifferent = ceNormWord(predicted) !== ceNormWord(current);
      if (isDifferent || options.requireChange) {
        if (isDifferent) {
          const lead = (current.match(/^[^a-zA-Z0-9']+/) || [''])[0];
          const trail = (current.match(/[^a-zA-Z0-9']+$/) || [''])[0];
          result[i] = lead + predicted + trail;
        }
      }
    }
  }
  return result;
}

/* ── Insert new words to satisfy the "expand by %" setting ── */
function ceExpandWords(words, model, options) {
  const targetNew = Math.round(words.length * (options.expandPercent / 100));
  if (targetNew <= 0) return words;
  const result = words.slice();
  let inserted = 0, guard = 0;
  while (inserted < targetNew && guard < targetNew * 6 + 20) {
    guard++;
    const pos = Math.floor(((inserted + 1) / (targetNew + 1)) * result.length);
    const ctxSpan = options.fullSelection ? result.length : options.contextWords;
    const before = result.slice(Math.max(0, pos - ctxSpan), pos);
    const after = result.slice(pos, pos + ctxSpan);
    const predicted = cePredictWord(model, before, after, options.accuracy, options.creativity, null);
    if (!predicted) continue;
    result.splice(pos, 0, predicted);
    inserted++;
  }
  return result;
}

let _ceSavedRange = null;

async function runExpandContext() {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) { hideTextPopup(); return; }
  _ceSavedRange = sel.getRangeAt(0).cloneRange();
  const originalText = sel.toString();
  hideTextPopup();

  if (!ceGatingOk()) { showToast('Context Expansion is locked — enable it in the app Settings → AI.', 'error'); return; }

  const options = ceGetOptions();
  showToast('Scanning your sources…', 'info');

  let corpusText = '';
  try { corpusText = await ceGatherCorpus(); } catch(e) { corpusText = ''; }
  if (!corpusText || corpusText.trim().length < 20) corpusText = originalText;

  const model = ceBuildModel(corpusText + ' ' + originalText);
  const words = ceTokenize(originalText);
  if (words.length < 2) { showToast('Select a bit more text to expand.', 'error'); return; }

  showToast('Expanding context…', 'info');
  await new Promise(r => setTimeout(r, 10));

  const filled = ceRunRoundsSync(words, model, options);
  const expanded = ceExpandWords(filled, model, options);
  const newText = expanded.join(' ');

  try {
    sel.removeAllRanges();
    sel.addRange(_ceSavedRange);
    document.execCommand('insertText', false, newText);
  } catch(e) { showToast('Could not apply the expanded text.', 'error'); return; }

  scheduleAutoSave();
  const added = expanded.length - words.length;
  showToast(`Context expanded — ${options.rounds} round${options.rounds === 1 ? '' : 's'}, +${added} word${added === 1 ? '' : 's'}`, 'success');
}

/* ═══════════════════════════════════════════════════════
   SUMMARIZE — optional on-device model (SmolLM2-360M-Instruct).
   Same gating as Context Expansion (AI Features + AI Usecases > Sugarcane).
   The model is installed from the app: Settings → AI → Data Sources.
═══════════════════════════════════════════════════════ */
let _sumRange = null, _sumMode = 'selection', _sumBusy = false, _sumAbort = null, _sumInstalled = false, _sumHelper = null;

function sumGatingOk() { return ceGatingOk(); }

function sumLoadHelper() {
  if (window.AISum) return Promise.resolve();
  if (_sumHelper) return _sumHelper;
  _sumHelper = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = SP_AI + 'aisum3.js?v=225';
    s.onload = res;
    s.onerror = () => { _sumHelper = null; rej(new Error('Could not load vendor/ai/aisum3.js')); };
    document.head.appendChild(s);
  });
  return _sumHelper;
}

function sumEnabled() { try { return localStorage.getItem('sum_enabled') === 'true'; } catch (e) { return false; } }

/* Sidebar state: toggle usable only when unlocked + model installed; the buttons show only while it is on. */
function sumSyncSidebar() {
  const gated = sumGatingOk(), ready = gated && _sumInstalled, on = ready && sumEnabled();
  const cb = document.getElementById('awSummarize');
  if (cb) { cb.disabled = !ready; cb.checked = on; }
  const panel = document.getElementById('sumPanel');
  if (panel) panel.style.display = on ? 'block' : 'none';
  const sub = document.getElementById('sumRowSub');
  if (sub) sub.textContent = !gated ? 'Locked \u2014 enable in app Settings \u2192 AI'
    : (!_sumInstalled ? 'Model not installed \u2013 install it in the app (Settings \u2192 AI \u2192 Data Sources)'
    : 'Condense the whole document, specific pages, or a selection');
  const ab = document.getElementById('askOpenBtn'); if (ab) ab.disabled = !ready;
  const as = document.getElementById('askRowSub');
  if (as) as.textContent = !gated ? 'Locked \u2014 enable in app Settings \u2192 AI'
    : (!_sumInstalled ? 'Model not installed \u2013 install it in the app (Settings \u2192 AI \u2192 Data Sources)'
    : 'Chat with your document and get answers from its pages');
  if (!on) { const b = document.getElementById('tpSummarizeBtn'); if (b) b.style.display = 'none'; }
}

async function sumRefreshInstalled() {
  _sumInstalled = false;
  try { if (sumGatingOk()) { await sumLoadHelper(); _sumInstalled = await AISum.installed(); } } catch (e) {}
  sumSyncSidebar();
  return _sumInstalled;
}

function toggleSummarize(on) {
  if (on && !(sumGatingOk() && _sumInstalled)) {
    showToast(sumGatingOk() ? 'Install the summarization model in the app first (Settings \u2192 AI \u2192 Data Sources).' : 'Enable AI Features and the Sugarcane usecase in Settings \u2192 AI first.', 'error');
    sumSyncSidebar();
    return;
  }
  try { localStorage.setItem('sum_enabled', on ? 'true' : 'false'); } catch (e) {}
  sumSyncSidebar();
}

/* Show/hide the Summarize button in the text selection popup */
function sumCheckTextPopup() {
  const btn = document.getElementById('tpSummarizeBtn');
  if (!btn) return;
  if (!_sumInstalled || !sumGatingOk() || !sumEnabled()) { btn.style.display = 'none'; return; }
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) { btn.style.display = 'none'; return; }
  const words = sel.toString().trim().split(/\s+/).filter(Boolean).length;
  btn.style.display = words >= 30 ? 'inline-flex' : 'none';
}

function sumDocText() {
  const parts = [];
  document.querySelectorAll('#editorArea .page-content').forEach(p => { const t = (p.innerText || '').trim(); if (t) parts.push(t); });
  return parts.join('\n\n');
}
function sumEsc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function sumWords(t) { return (t || '').trim().split(/\s+/).filter(Boolean).length; }

let _sumPages = [], _sumTargetEl = null;   // _sumPages: 1-based page numbers for "Specific pages"
function sumPageEls() { return Array.from(document.querySelectorAll('#editorArea .page-content')); }
function sumScopeText() {
  const els = sumPageEls(), pages = document.getElementById('sumScope').value === 'pages';
  const pick = pages ? els.filter((_, i) => _sumPages.indexOf(i + 1) >= 0) : els;
  _sumTargetEl = pick[0] || null;
  const parts = [];
  pick.forEach(p => { const t = (p.innerText || '').trim(); if (t) parts.push(t); });
  return parts.join('\n\n');
}
function sumUpdateSource() {
  _sumText = sumScopeText();
  const n = sumWords(_sumText), pages = document.getElementById('sumScope').value === 'pages';
  document.getElementById('sumSourceLbl').textContent = (pages ? (_sumPages.length + (_sumPages.length === 1 ? ' page' : ' pages')) : 'Whole document') + ' \u00b7 ' + n.toLocaleString() + ' words';
  if (!_sumBusy && !document.getElementById('sumOut').value.trim()) {
    document.getElementById('sumStatus').textContent = pages && !_sumPages.length ? 'Pick at least one page, then press Summarize.'
      : (n > 650 ? 'Long text: it is read in parts, which takes a while on-device.' : 'Press Summarize when you are ready.');
  }
}
function sumBuildPageChips() {
  const n = sumPageEls().length;
  let h = '';
  for (let i = 1; i <= n; i++) h += '<button class="aed-page-toggle' + (_sumPages.indexOf(i) >= 0 ? ' selected' : '') + '" id="sumPg_' + i + '" onclick="sumTogglePage(' + i + ')">' + i + '</button>';
  document.getElementById('sumPagesGrid').innerHTML = h;
}
function sumScopeChanged() {
  const pages = document.getElementById('sumScope').value === 'pages';
  document.getElementById('sumPagesWrap').style.display = pages ? 'block' : 'none';
  if (pages) sumBuildPageChips();
  sumUpdateSource();
}
function sumTogglePage(n) {
  const i = _sumPages.indexOf(n);
  if (i < 0) _sumPages.push(n); else _sumPages.splice(i, 1);
  const b = document.getElementById('sumPg_' + n); if (b) b.classList.toggle('selected', i < 0);
  sumUpdateSource();
}
function sumSelectAllPages(all) {
  _sumPages = all ? sumPageEls().map((_, i) => i + 1) : [];
  sumBuildPageChips();
  sumUpdateSource();
}

let _sumText = '';
async function openSummarize(mode) {
  _sumMode = mode === 'document' ? 'document' : 'selection';
  _sumRange = null;
  if (_sumMode === 'selection') {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) { hideTextPopup(); return; }
    _sumRange = sel.getRangeAt(0).cloneRange();
    _sumText = sel.toString();
  } else {
    _sumText = sumDocText();
  }
  hideTextPopup();
  if (!sumGatingOk()) { showToast('Summarize is locked \u2014 enable it in the app Settings \u2192 AI.', 'error'); return; }
  if (!(await sumRefreshInstalled())) { showToast('Summarization model not installed \u2013 install it in the app (Settings \u2192 AI \u2192 Data Sources).', 'info'); return; }
  const n = sumWords(_sumText);
  if (_sumMode === 'selection' && n < 30) { showToast('Select at least 30 words to summarize.', 'error'); return; }

  document.getElementById('sumSourceLbl').textContent = (_sumMode === 'document' ? 'Whole document' : 'Selected text') + ' \u00b7 ' + n.toLocaleString() + ' words';
  const st = localStorage.getItem('sum_style');
  document.getElementById('sumStyle').value = (st === 'short' || st === 'bullets') ? st : 'paragraph';
  document.getElementById('sumOut').value = '';
  document.getElementById('sumStatus').textContent = n > 650 ? 'Long text: it is read in parts, which takes a while on-device.' : 'Ready';
  document.getElementById('sumBtnInsert').textContent = _sumMode === 'document' ? 'Insert at top' : 'Insert below';
  document.getElementById('sumBtnReplace').style.display = _sumMode === 'document' ? 'none' : '';
  document.getElementById('sumBtnGo').textContent = 'Summarize';
  sumSyncButtons();
  const scopeSec = document.getElementById('sumScopeSec');
  if (scopeSec) scopeSec.style.display = _sumMode === 'document' ? '' : 'none';
  openMdl('sumMdl');
  if (_sumMode === 'document') {       // let the user choose full document or specific pages first
    document.getElementById('sumScope').value = 'all';
    document.getElementById('sumPagesWrap').style.display = 'none';
    _sumPages = [];
    sumUpdateSource();
  } else {
    sumRun();
  }
}

function sumSyncButtons() {
  const has = !!document.getElementById('sumOut').value.trim();
  ['sumBtnInsert', 'sumBtnReplace', 'sumBtnCopy'].forEach(id => { const b = document.getElementById(id); if (b) b.disabled = !has || _sumBusy; });
  const go = document.getElementById('sumBtnGo');
  if (go) go.textContent = _sumBusy ? 'Stop' : (has ? 'Regenerate' : 'Summarize');
}

function sumStop() { try { _sumAbort && _sumAbort.abort(); } catch (e) {} }
function sumClose() { sumStop(); closeMdl('sumMdl'); }

async function sumRun() {
  if (_sumBusy) { sumStop(); document.getElementById('sumStatus').textContent = 'Stopping\u2026'; return; }
  const out = document.getElementById('sumOut'), status = document.getElementById('sumStatus');
  const style = document.getElementById('sumStyle').value;
  if (_sumMode === 'document') {
    sumUpdateSource();
    if (document.getElementById('sumScope').value === 'pages' && !_sumPages.length) { status.textContent = 'Pick at least one page first.'; return; }
    if (sumWords(_sumText) < 30) { status.textContent = 'That is too short to summarize (at least 30 words needed).'; return; }
  }
  out.value = '';
  _sumBusy = true; _sumAbort = new AbortController(); sumSyncButtons();
  let got = false;
  try {
    await sumLoadHelper();
    const text = await AISum.summarize(_sumText, {
      style, signal: _sumAbort.signal,
      onLoading: () => { status.textContent = 'Loading the model (first run takes a moment)\u2026'; },
      onStage: (n) => { status.textContent = n; },
      onToken: (t) => { if (!got) { got = true; status.textContent = 'Writing the summary\u2026'; } out.value += t; }
    });
    if (text === null) { status.textContent = out.value.trim() ? 'Stopped \u2014 partial summary kept.' : 'Stopped.'; }
    else { out.value = text; status.textContent = text.trim() ? 'Done' : 'The model returned nothing. Try again or choose another length.'; }
  } catch (e) {
    status.textContent = 'Could not summarize: ' + ((e && e.message) || 'unknown error');
  }
  _sumBusy = false; _sumAbort = null; sumSyncButtons();
}

/* Build the node(s) to insert: real list for bullets, otherwise paragraphs */
function sumBuildNode(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const isList = lines.length > 0 && lines.every(l => /^[-*\u2022]\s+/.test(l));
  if (isList) {
    const ul = document.createElement('ul');
    lines.forEach(l => { const li = document.createElement('li'); li.textContent = l.replace(/^[-*\u2022]\s+/, ''); ul.appendChild(li); });
    return ul;
  }
  const wrap = document.createDocumentFragment();
  lines.forEach(l => { const p = document.createElement('p'); p.textContent = l; wrap.appendChild(p); });
  return wrap;
}
function sumBlockOf(node) {            // the top-level block (direct child of the page) that holds the node
  let el = node && node.nodeType === 1 ? node : (node && node.parentElement);
  while (el && !(el.parentElement && el.parentElement.classList && el.parentElement.classList.contains('page-content'))) el = el.parentElement;
  return el;
}

function sumInsert() {
  const text = document.getElementById('sumOut').value.trim();
  if (!text) return;
  const node = sumBuildNode(text);
  if (_sumMode === 'document') {
    const first = (_sumTargetEl && _sumTargetEl.isConnected) ? _sumTargetEl : document.querySelector('#editorArea .page-content');
    if (!first) { showToast('Could not find the page to insert into.', 'error'); return; }
    first.insertBefore(node, first.firstChild);
    first.dispatchEvent(new Event('input', { bubbles: true }));
  } else {
    const block = _sumRange && sumBlockOf(_sumRange.endContainer);
    if (!block || !block.isConnected) { showToast('The selection moved. Select the text again.', 'error'); return; }
    block.parentNode.insertBefore(node, block.nextSibling);
    block.parentNode.dispatchEvent(new Event('input', { bubbles: true }));
  }
  try { scheduleAutoSave(); } catch (e) {}
  closeMdl('sumMdl');
  showToast('Summary inserted', 'success');
}

function sumReplace() {
  const text = document.getElementById('sumOut').value.trim();
  if (!text || !_sumRange) return;
  try {
    const sel = window.getSelection();
    sel.removeAllRanges(); sel.addRange(_sumRange);
    const html = text.split('\n').map(l => sumEsc(l.trim().replace(/^[-*]\s+/, '\u2022 '))).filter(Boolean).join('<br>');
    document.execCommand('insertHTML', false, html);
  } catch (e) { showToast('Could not replace the selection.', 'error'); return; }
  try { scheduleAutoSave(); } catch (e) {}
  closeMdl('sumMdl');
  showToast('Selection replaced with the summary', 'success');
}

async function sumCopy() {
  const text = document.getElementById('sumOut').value;
  try { await navigator.clipboard.writeText(text); showToast('Copied', 'success'); }
  catch (e) { const t = document.getElementById('sumOut'); t.select(); try { document.execCommand('copy'); showToast('Copied', 'success'); } catch (e2) { showToast('Could not copy', 'error'); } }
}

/* ═══════════════════════════════════════════════════════
   ASK DOCUMENT — chat with the document using the same on-device model.
   The editor finds the passages that match the question's words (BM25 keyword
   ranking, per page), and the model answers only from those passages.
═══════════════════════════════════════════════════════ */
let _askMsgs = [], _askBusy = false, _askAbort = null, _askPages = [];
const ASK_STOP = new Set('a an the and or but if of to in on at by for with from as is are was were be been being am do does did has have had it its this that these those i you he she we they me my your our their what which who whom whose when where why how can could should would will shall may might not no yes so than then there here about into over under again also just very please tell'.split(' '));
const ASK_BUDGET = { smart: 800, all: 1400, pages: 1200 };   // words of excerpts sent to the model

function askStem(w) {
  if (w.length > 5 && /(ing|ed)$/.test(w)) return w.replace(/(ing|ed)$/, '');
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}
function askTokens(t) {
  return (String(t).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(w => w.length > 1 && !ASK_STOP.has(w)).map(askStem);
}

/* Split the pages into passages of about 90 words, remembering the page each came from. */
function askPassages(pageNums) {
  const out = []; let idx = 0;
  sumPageEls().forEach((el, i) => {
    const pn = i + 1;
    if (pageNums && pageNums.indexOf(pn) < 0) return;
    let cur = [], n = 0;
    const flush = () => { if (cur.length) { const text = cur.join(' '); out.push({ page: pn, idx: idx++, text: text, toks: askTokens(text), words: n }); } cur = []; n = 0; };
    (el.innerText || '').split(/\n+/).map(x => x.trim()).filter(Boolean).forEach(par => {
      par.split(/(?<=[.!?\u3002\uff01\uff1f])\s+/).forEach(sn => {
        const w = sn.split(/\s+/).filter(Boolean).length;
        if (n + w > 90 && cur.length) flush();
        cur.push(sn); n += w;
      });
    });
    flush();
  });
  return out;
}

function askRank(ps, q) {
  const N = ps.length, avg = ps.reduce((a, p) => a + p.words, 0) / Math.max(1, N) || 1, df = {};
  ps.forEach(p => new Set(p.toks).forEach(t => { df[t] = (df[t] || 0) + 1; }));
  const qs = Array.from(new Set(q));
  ps.forEach(p => {
    const tf = {}; p.toks.forEach(t => { tf[t] = (tf[t] || 0) + 1; });
    let sc = 0;
    qs.forEach(t => {
      const f = tf[t]; if (!f) return;
      const idf = Math.log(1 + (N - df[t] + 0.5) / (df[t] + 0.5));
      sc += idf * (f * 2.5) / (f + 1.5 * (0.25 + 0.75 * p.words / avg));
    });
    p.score = sc;
  });
}

/* -> { empty } | { none } | { context, pages, words } */
function askBuildContext(question, scope) {
  const ps = askPassages(scope === 'pages' ? _askPages.slice() : null);
  if (!ps.length) return { empty: true };
  const budget = ASK_BUDGET[scope] || ASK_BUDGET.smart;
  const total = ps.reduce((a, p) => a + p.words, 0);
  const q = askTokens(question);
  let chosen;
  if (scope === 'all' && total <= budget) {
    chosen = ps;                                   // the whole document fits, so send all of it
  } else if (!q.length) {
    chosen = []; let w = 0;                        // no usable question words: start from the top
    for (const p of ps) { if (w + p.words > budget && chosen.length) break; chosen.push(p); w += p.words; }
  } else {
    askRank(ps, q);
    chosen = []; let w = 0;
    for (const p of ps.slice().sort((a, b) => b.score - a.score)) {
      if (p.score <= 0) break;
      if (w + p.words > budget && chosen.length) break;
      chosen.push(p); w += p.words;
    }
    if (!chosen.length) return { none: true };
    chosen.sort((a, b) => a.idx - b.idx);
  }
  const blocks = []; let lastPage = -1, lastIdx = -2;
  chosen.forEach(p => {
    if (p.page === lastPage && p.idx === lastIdx + 1) blocks[blocks.length - 1] += '\n' + p.text;
    else blocks.push('[Page ' + p.page + ']\n' + p.text);
    lastPage = p.page; lastIdx = p.idx;
  });
  return { context: blocks.join('\n\n'), pages: Array.from(new Set(chosen.map(p => p.page))), words: chosen.reduce((a, p) => a + p.words, 0) };
}

/* ── UI ── */
function askScopeValue() { return document.getElementById('askScope').value; }
function askBuildPageChips() {
  const n = sumPageEls().length; let h = '';
  for (let i = 1; i <= n; i++) h += '<button class="aed-page-toggle' + (_askPages.indexOf(i) >= 0 ? ' selected' : '') + '" id="askPg_' + i + '" onclick="askTogglePage(' + i + ')">' + i + '</button>';
  document.getElementById('askPagesGrid').innerHTML = h;
}
function askScopeChanged() {
  const sc = askScopeValue();
  document.getElementById('askPagesWrap').style.display = sc === 'pages' ? 'block' : 'none';
  if (sc === 'pages') askBuildPageChips();
  document.getElementById('askScopeHint').textContent = sc === 'smart' ? 'Picks the passages that match the words in your question.'
    : sc === 'all' ? 'Reads as much of the whole document as fits.' : 'Only looks at the pages you choose.';
}
function askTogglePage(n) {
  const i = _askPages.indexOf(n);
  if (i < 0) _askPages.push(n); else _askPages.splice(i, 1);
  const b = document.getElementById('askPg_' + n); if (b) b.classList.toggle('selected', i < 0);
}
function askSelectAllPages(all) { _askPages = all ? sumPageEls().map((_, i) => i + 1) : []; askBuildPageChips(); }

function askRender() {
  const box = document.getElementById('askChat');
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  box.textContent = '';
  if (!_askMsgs.length) {
    const e = document.createElement('div'); e.className = 'ask-empty';
    e.textContent = 'Ask a question about this document.\nFor example: \u201cWhat is the deadline?\u201d or \u201cWho is responsible for the budget?\u201d';
    e.style.whiteSpace = 'pre-line'; box.appendChild(e);
  }
  _askMsgs.forEach((m, i) => {
    const wrap = document.createElement('div');
    wrap.className = 'ask-msg ' + (m.role === 'user' ? 'ask-user' : 'ask-bot') + (m.err ? ' ask-err' : '');
    const bub = document.createElement('div'); bub.className = 'ask-bub';
    bub.textContent = m.content || (m.streaming ? '\u2026' : '');
    wrap.appendChild(bub);
    if (m.role === 'assistant' && !m.streaming && m.content && !m.err) {
      const meta = document.createElement('div'); meta.className = 'ask-meta';
      if (m.pages && m.pages.length) {
        const lbl = document.createElement('span'); lbl.textContent = m.pages.length === 1 ? 'Page:' : 'Pages:'; meta.appendChild(lbl);
        m.pages.forEach(pn => {
          const b = document.createElement('button'); b.className = 'ask-src'; b.textContent = pn; b.title = 'Go to page ' + pn;
          b.onclick = () => askGoPage(pn); meta.appendChild(b);
        });
      }
      const c = document.createElement('button'); c.className = 'ask-copy'; c.title = 'Copy answer';
      c.innerHTML = '<span class="material-symbols-outlined">content_copy</span>Copy';
      c.onclick = () => askCopy(i, c); meta.appendChild(c);
      wrap.appendChild(meta);
    }
    box.appendChild(wrap);
  });
  if (nearBottom || _askBusy) box.scrollTop = box.scrollHeight;
}

function askSyncUI() {
  const b = document.getElementById('askSendBtn'); if (b) b.textContent = _askBusy ? 'Stop' : 'Send';
}
function askKey(e) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!_askBusy) askSend(); }
}
function askStop() { try { _askAbort && _askAbort.abort(); } catch (e) {} }
function askClose() { askStop(); closeMdl('askMdl'); }
function askClear() { askStop(); _askMsgs = []; document.getElementById('askStatus').textContent = ''; askRender(); }

async function askCopy(i, btn) {
  const text = (_askMsgs[i] && _askMsgs[i].content) || '';
  let ok = true;
  try { await navigator.clipboard.writeText(text); }
  catch (e) {
    try { const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); ok = document.execCommand('copy'); t.remove(); }
    catch (e2) { ok = false; }
  }
  showToast(ok ? 'Copied' : 'Could not copy', ok ? 'success' : 'error');
  if (ok && btn) { btn.innerHTML = '<span class="material-symbols-outlined">check</span>Copied'; setTimeout(() => { try { btn.innerHTML = '<span class="material-symbols-outlined">content_copy</span>Copy'; } catch (e) {} }, 1500); }
}

function askGoPage(n) {
  askClose();
  const el = sumPageEls()[n - 1];
  if (el) setTimeout(() => { try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {} }, 150);
}

async function openAskDocument() {
  if (!sumGatingOk()) { showToast('Ask Document is locked \u2014 enable it in the app Settings \u2192 AI.', 'error'); return; }
  if (!(await sumRefreshInstalled())) { showToast('Summarization model not installed \u2013 install it in the app (Settings \u2192 AI \u2192 Data Sources).', 'info'); return; }
  askScopeChanged();
  askSyncUI();
  askRender();
  openMdl('askMdl');
  setTimeout(() => { const i = document.getElementById('askInput'); if (i) i.focus(); }, 80);
}

async function askSend() {
  if (_askBusy) { askStop(); document.getElementById('askStatus').textContent = 'Stopping\u2026'; return; }
  const inp = document.getElementById('askInput'), status = document.getElementById('askStatus');
  const q = inp.value.trim();
  if (!q) return;
  const scope = askScopeValue();
  if (scope === 'pages' && !_askPages.length) { status.textContent = 'Pick at least one page first.'; return; }
  inp.value = '';
  const history = [];                                   // completed question/answer pairs, newest last
  for (let i = 0; i + 1 < _askMsgs.length; i += 2) {
    const u = _askMsgs[i], a = _askMsgs[i + 1];
    if (u && a && u.role === 'user' && a.role === 'assistant' && a.content && !a.err && !a.local) history.push({ role: 'user', content: u.content }, { role: 'assistant', content: a.content });
  }
  _askMsgs.push({ role: 'user', content: q });
  const ctx = askBuildContext(q, scope);
  if (ctx.empty || ctx.none) {
    _askMsgs.push({ role: 'assistant', local: true, pages: [], content: ctx.empty
      ? 'There is no text to search yet' + (scope === 'pages' ? ' on the pages you chose.' : '.')
      : 'I could not find any passage that matches the words in your question. Try different words, or choose another place to look.' });
    status.textContent = ''; askRender(); return;
  }
  const msg = { role: 'assistant', content: '', pages: ctx.pages, streaming: true };
  _askMsgs.push(msg);
  _askBusy = true; _askAbort = new AbortController(); askSyncUI(); askRender();
  status.textContent = 'Reading ' + ctx.pages.length + (ctx.pages.length === 1 ? ' page' : ' pages') + '\u2026';
  let got = false;
  try {
    await sumLoadHelper();
    const text = await AISum.ask(q, ctx.context, {
      history: history.slice(-4), signal: _askAbort.signal,
      onLoading: () => { status.textContent = 'Loading the model (first run takes a moment)\u2026'; },
      onToken: (t) => { if (!got) { got = true; status.textContent = 'Writing the answer\u2026'; } msg.content += t; askRender(); }
    });
    if (text === null) { if (!msg.content.trim()) { msg.content = '(Stopped)'; msg.local = true; } }
    else { msg.content = text.trim() || 'The model returned nothing. Try rephrasing your question.'; }
  } catch (e) {
    msg.content = 'Could not answer: ' + ((e && e.message) || 'unknown error'); msg.err = true; msg.pages = [];
  }
  msg.streaming = false; _askBusy = false; _askAbort = null;
  status.textContent = '';
  askSyncUI(); askRender();
}
/* ASK DOCUMENT END */

document.addEventListener('DOMContentLoaded', () => { try { sumRefreshInstalled(); } catch (e) {} });
/* The model/gating is changed in the app (Settings \u2192 AI), so re-check when the user comes back to this page. */
window.addEventListener('focus', () => { if (!_sumBusy) sumRefreshInstalled().catch(() => {}); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !_sumBusy) sumRefreshInstalled().catch(() => {}); });

document.addEventListener('DOMContentLoaded', () => { try { ceInit(); } catch(e) {} });

function aedStepIndicator(active) {
  const steps = ['Pages','Placeholders','Review'];
  return `<div class="aed-step-indicator">
    ${steps.map((s,i) => {
      const n = i+1;
      const cls = n < active ? 'done' : (n === active ? 'active' : '');
      const line = i < steps.length-1 ? `<div class="aed-step-line ${n < active ? 'done':''}"></div>` : '';
      return `<div class="aed-step-dot ${cls}" title="${s}">${n < active ? '✓' : n}</div><span style="font-size:11px;color:${n===active?'var(--ui-link)':'#aaa'}">${s}</span>${line}`;
    }).join('')}
  </div>`;
}

function aedRenderManageStep1() {
  _aedManageStep = 1;
  const total = S.pageCount;
  const content = document.getElementById('aedContent');
  const footer = document.getElementById('aedFooter');

  let pagesBtns = '';
  for (let i = 1; i <= total; i++) {
    pagesBtns += `<button class="aed-page-toggle" id="aedPage_${i}" onclick="aedTogglePage(${i})">${i}</button>`;
  }

  content.innerHTML = aedStepIndicator(1) + `
    <div style="font-size:13px;color:#555;margin-bottom:10px;">Select which pages to scan for <strong>[bracket]</strong> placeholders.</div>
    <div class="aed-pages-grid">${pagesBtns}</div>
    <div style="margin-top:10px;">
      <button onclick="aedSelectAllPages(true)" class="mbtn sec" style="font-size:11px;padding:5px 10px;margin-right:6px">All</button>
      <button onclick="aedSelectAllPages(false)" class="mbtn sec" style="font-size:11px;padding:5px 10px">None</button>
    </div>`;

  // pre-select all pages
  _aedSelectedPages = Array.from({length: total}, (_,i) => i+1);
  for (let i = 1; i <= total; i++) {
    const btn = document.getElementById('aedPage_' + i);
    if (btn) btn.classList.add('selected');
  }

  footer.innerHTML = `
    <button class="mbtn sec" onclick="closeMdl('aedMdl')">Cancel</button>
    <button class="mbtn primary" onclick="aedManageStep2()">Next →</button>`;
}

function aedTogglePage(n) {
  const btn = document.getElementById('aedPage_' + n);
  if (!btn) return;
  const idx = _aedSelectedPages.indexOf(n);
  if (idx === -1) { _aedSelectedPages.push(n); btn.classList.add('selected'); }
  else { _aedSelectedPages.splice(idx,1); btn.classList.remove('selected'); }
}

function aedSelectAllPages(all) {
  const total = S.pageCount;
  _aedSelectedPages = all ? Array.from({length: total}, (_,i) => i+1) : [];
  for (let i = 1; i <= total; i++) {
    const btn = document.getElementById('aedPage_' + i);
    if (btn) btn.classList.toggle('selected', all);
  }
}

function aedManageStep2() {
  if (!_aedSelectedPages.length) { showToast('Select at least one page', 'error'); return; }

  // Scan selected pages
  const allPages = [...document.querySelectorAll('#editorArea .page')];
  const keySet = new Set();
  _aedSelectedPages.forEach(n => {
    const pg = allPages[n-1];
    if (!pg) return;
    const pc = pg.querySelector('.page-content');
    if (!pc) return;
    aedScanText(pc.textContent).forEach(k => keySet.add(k));
  });
  _aedFoundKeys = [...keySet];

  _aedManageStep = 2;
  const data = AED.data;
  const content = document.getElementById('aedContent');
  const footer = document.getElementById('aedFooter');

  const {html, knownKeys} = aedBuildChoiceUI(_aedFoundKeys, data, null);
  content.innerHTML = aedStepIndicator(2) + html;

  knownKeys.forEach(k => {
    const sel2 = document.getElementById('aed_sel_' + k);
    if (sel2) sel2.addEventListener('change', () => aedOnSelectChange(k));
  });

  footer.innerHTML = `
    <button class="mbtn sec" onclick="aedRenderManageStep1()">← Back</button>
    <button class="mbtn sec" onclick="closeMdl('aedMdl')">Cancel</button>
    <button class="mbtn primary" onclick="aedManageInsert()">
      <span class="material-symbols-outlined" style="font-size:15px">auto_fix_high</span>Apply Autofill
    </button>`;
}

function aedManageInsert() {
  const data = AED.data;
  if (!data) { closeMdl('aedMdl'); return; }

  const knownKeys = [...document.querySelectorAll('#aedContent .aed-select')]
    .map(s => s.id.replace('aed_sel_', ''));

  const assignments = aedResolveAssignments(knownKeys, data);

  const allPages = [...document.querySelectorAll('#editorArea .page')];
  let replaced = 0;
  _aedSelectedPages.forEach(n => {
    const pg = allPages[n-1];
    if (!pg) return;
    const pc = pg.querySelector('.page-content');
    if (!pc) return;
    const before = pc.innerHTML;
    aedApplyToContainer(pc, assignments);
    if (pc.innerHTML !== before) replaced++;
  });

  closeMdl('aedMdl');
  showToast(replaced ? `Autofill applied to ${replaced} page${replaced!==1?'s':''}!` : 'No placeholders found on selected pages.', replaced ? 'success' : 'info');
}

// Apply placeholders on keyup — detect [name] patterns
document.addEventListener('keyup', function(e) {
  if (!AW.placeholderEnabled || !Object.keys(AW.placeholders).length) return;
  if (e.key !== ' ' && e.key !== 'Enter') return;
  const pc = e.target.closest && e.target.closest('.page-content');
  if (!pc) return;
  applyPlaceholders(pc);
}, true);

function applyPlaceholders(container) {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let n;
  while (n = walker.nextNode()) nodes.push(n);
  nodes.forEach(tn => {
    const text = tn.nodeValue;
    const re = /\[([a-z0-9_]+)\]/gi;
    let match, changed = false, lastIdx = 0;
    const frag = document.createDocumentFragment();
    while ((match = re.exec(text)) !== null) {
      const key = match[1].toLowerCase();
      if (!AW.placeholders[key]) continue;
      changed = true;
      if (lastIdx < match.index) frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
      const vals = AW.placeholders[key];
      const chosen = vals[Math.floor(Math.random() * vals.length)];
      frag.appendChild(document.createTextNode(chosen));
      lastIdx = match.index + match[0].length;
    }
    if (changed) {
      if (lastIdx < text.length) frag.appendChild(document.createTextNode(text.slice(lastIdx)));
      tn.parentNode.replaceChild(frag, tn);
    }
  });
}

/* ═══════════════════════════════════════════════════════
   AVOID OFFENSIVE CONTENT
═══════════════════════════════════════════════════════ */
AW.offensiveEnabled = false;
// Common offensive words list (safe to embed — for detection only)
const OFFENSIVE_WORDS = ['fuck','shit','ass','bitch','cunt','damn','bastard','piss','cock','dick','pussy','asshole','motherfucker','whore','slut','nigger','nigga','faggot','retard','crap','bullshit'];

function toggleOffensiveCheck(on) {
  AW.offensiveEnabled = on;
  if (!on) {
    document.querySelectorAll('.offensive-word').forEach(el => {
      const parent = el.parentNode;
      parent.replaceChild(document.createTextNode(el.textContent), el);
      parent.normalize();
    });
    // Re-enable export
    updateExportBtnOffensive(false);
  } else {
    runOffensiveCheck();
    showToast('Offensive content detection enabled', 'info');
  }
}

function runOffensiveCheck() {
  if (!AW.offensiveEnabled) return;
  // Clear existing
  document.querySelectorAll('.offensive-word').forEach(el => {
    const parent = el.parentNode;
    parent.replaceChild(document.createTextNode(el.textContent), el);
    parent.normalize();
  });
  let found = 0;
  document.querySelectorAll('#editorArea .page-content').forEach(pc => {
    const walker = document.createTreeWalker(pc, NodeFilter.SHOW_TEXT, {
      acceptNode: n => (n.parentNode.tagName === 'SCRIPT' || n.parentNode.tagName === 'STYLE') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    });
    const nodes = [];
    let n;
    while (n = walker.nextNode()) nodes.push(n);
    nodes.forEach(tn => {
      const text = tn.nodeValue;
      const re = /\b(\w+)\b/g;
      let match, changed = false, lastIdx = 0;
      const frag = document.createDocumentFragment();
      while ((match = re.exec(text)) !== null) {
        const word = match[1].toLowerCase();
        if (lastIdx < match.index) frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
        if (OFFENSIVE_WORDS.includes(word)) {
          changed = true; found++;
          const span = document.createElement('span');
          span.className = 'offensive-word';
          span.textContent = match[1];
          span.title = 'Offensive word — click for info';
          span.onclick = () => showToast('The word is considered offensive.', 'error');
          frag.appendChild(span);
        } else {
          frag.appendChild(document.createTextNode(match[1]));
        }
        lastIdx = match.index + match[0].length;
      }
      if (changed) {
        if (lastIdx < text.length) frag.appendChild(document.createTextNode(text.slice(lastIdx)));
        tn.parentNode.replaceChild(frag, tn);
      }
    });
  });
  updateExportBtnOffensive(found > 0);
  if (found > 0) showToast(`${found} offensive word(s) found — export disabled`, 'error');
}

function updateExportBtnOffensive(hasOffensive) {
  const exportBtns = document.querySelectorAll('[onclick="openExportModal()"], .action-btn[onclick*="Export"], .action-btn[onclick*="export"]');
  exportBtns.forEach(btn => {
    if (hasOffensive) {
      btn.disabled = true;
      btn.title = 'The document contains offensive word(s).';
      btn.dataset.offensiveDisabled = '1';
    } else if (btn.dataset.offensiveDisabled) {
      btn.disabled = false;
      btn.title = '';
      delete btn.dataset.offensiveDisabled;
    }
  });
  // Also guard the modal open function
  window._exportBlocked = hasOffensive;
}

// Run offensive check on content changes
document.addEventListener('input', function(e) {
  if (!AW.offensiveEnabled) return;
  if (e.target.classList && e.target.classList.contains('page-content')) {
    clearTimeout(AW._offensiveTimer);
    AW._offensiveTimer = setTimeout(runOffensiveCheck, 1200);
  }
}, true);

/* ═══════════════════════════════════════════════════════
   TRANSLATE DOCUMENT
═══════════════════════════════════════════════════════ */
const TR_DAILY_LIMIT = 45000; // MyMemory gives 50,000/day to accounts with an email on file — we stay under that for safety
let _translateActive = false;
let _translateCancelled = false;
let _translateProgress = { seg: 0, segTotal: 0, page: 0, pageTotal: 0 };

function _trToday() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}

function getTranslateUsage() {
  let data;
  try { data = JSON.parse(localStorage.getItem('sc_translate_usage')); } catch(e) { data = null; }
  const today = _trToday();
  if (!data || data.date !== today) {
    data = { date: today, used: 0 };
    localStorage.setItem('sc_translate_usage', JSON.stringify(data));
  }
  return data;
}

function addTranslateUsage(chars) {
  const data = getTranslateUsage();
  data.used = Math.max(0, data.used + chars);
  localStorage.setItem('sc_translate_usage', JSON.stringify(data));
  return data;
}

function _trResolvePageIdxs() {
  const pagesInput = (document.getElementById('translatePages').value || '').trim();
  const allPages = [...document.querySelectorAll('#editorArea .page-content')];
  let pageIdxs = [];
  if (!pagesInput) {
    pageIdxs = allPages.map((_,i) => i);
  } else {
    pagesInput.split(',').forEach(part => {
      part = part.trim();
      if (part.includes('-')) {
        const [a,b] = part.split('-').map(x => parseInt(x.trim())-1);
        for (let i=a; i<=b && i<allPages.length; i++) if (i>=0) pageIdxs.push(i);
      } else {
        const n = parseInt(part)-1;
        if (n>=0 && n<allPages.length) pageIdxs.push(n);
      }
    });
  }
  return pageIdxs;
}

function _trCollectNodes(pageEl) {
  const result = [];
  const SKIP = new Set(['SCRIPT','STYLE','NOSCRIPT']);
  const walker = document.createTreeWalker(pageEl, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const tag = n.parentNode && n.parentNode.tagName ? n.parentNode.tagName.toUpperCase() : '';
      if (SKIP.has(tag)) return NodeFilter.FILTER_REJECT;
      return n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    }
  });
  let n;
  while ((n = walker.nextNode())) result.push({ node: n, original: n.nodeValue });
  return result;
}

function _trCountCharsForPages(pageIdxs) {
  const allPages = [...document.querySelectorAll('#editorArea .page-content')];
  let total = 0;
  pageIdxs.forEach(idx => {
    const pageEl = allPages[idx];
    if (!pageEl) return;
    _trCollectNodes(pageEl).forEach(e => total += e.original.length);
  });
  return total;
}

/* Usage bar: gray track = daily total (45,000), blue = still available today,
   yellow = how much of that this document is about to consume. Only shown
   when signed in with Google, since the higher MyMemory quota needs an email. */
function updateTranslateUsageBar() {
  const wrap = document.getElementById('trUsageWrap');
  if (!wrap) return;
  if (!_googleUser) { wrap.style.display = 'none'; const btn = document.getElementById('translateBtn'); if (btn && !_translateActive) btn.disabled = false; return; }
  wrap.style.display = 'block';

  const usage = getTranslateUsage();
  const available = Math.max(0, TR_DAILY_LIMIT - usage.used);
  const pageIdxs = _trResolvePageIdxs();
  const needed = pageIdxs.length ? _trCountCharsForPages(pageIdxs) : 0;

  const blueEl = document.getElementById('trUsageBlue');
  const yellowEl = document.getElementById('trUsageYellow');
  const linesEl = document.getElementById('trUsageLines');
  const bluePct = Math.min(100, (available / TR_DAILY_LIMIT) * 100);
  const yellowPct = Math.min(100, (Math.min(needed, available) / TR_DAILY_LIMIT) * 100);
  if (blueEl) blueEl.style.width = bluePct + '%';
  if (yellowEl) yellowEl.style.width = yellowPct + '%';
  const over = needed > available;
  if (yellowEl) yellowEl.classList.toggle('over', over);

  const pctOfAvail = available > 0 ? Math.round((Math.min(needed, available) / available) * 100) : (needed > 0 ? 100 : 0);
  let html = `<b>${available.toLocaleString()}</b> characters remaining today &nbsp;·&nbsp; this document needs <b>${needed.toLocaleString()}</b> characters`;
  if (needed > 0 && available > 0) html += ` (~${pctOfAvail}% of what's left)`;
  if (over) html += `<div class="tr-usage-warn">This exceeds your remaining daily budget by ${(needed-available).toLocaleString()} characters — select fewer pages.</div>`;
  if (linesEl) linesEl.innerHTML = html;

  const btn = document.getElementById('translateBtn');
  if (btn && !_translateActive) btn.disabled = over && needed > 0;
}

function resetTranslateCancelBtn() {
  const b = document.getElementById('translateCancelBtn');
  if (!b) return;
  b.textContent = 'Cancel';
  b.onclick = () => closeMdl('translateMdl');
}

function openTranslateModal() {
  openMdl('translateMdl');
  document.getElementById('translateStatus').textContent = '';
  document.getElementById('translateProg').style.display = 'none';
  hideTranslateBgNotice();
  resetTranslateCancelBtn();
  updateTranslateUsageBar();
}

/* ── Background notice — shown when the modal is closed (X / outside
   click) while a translation is still running in the background ────── */
function showTranslateBgNotice() {
  const n = document.getElementById('translateBgNotice');
  if (!n) return;
  n.classList.add('show');
  updateTranslateBgNoticeText();
}
function hideTranslateBgNotice() {
  const n = document.getElementById('translateBgNotice');
  if (n) n.classList.remove('show');
}
function updateTranslateBgNoticeText() {
  const el = document.getElementById('translateBgNoticeText');
  if (!el) return;
  const p = _translateProgress;
  el.textContent = `Translating Segment (${p.seg}/${p.segTotal}) of Page (${p.page}/${p.pageTotal})`;
}

/* Stops an in-progress translation, whether triggered from the modal's
   Cancel/Stop button or from the background notice. */
function cancelTranslation() {
  _translateCancelled = true;
  hideTranslateBgNotice();
}

async function doTranslateDocument() {
  const from = document.getElementById('translateFrom').value;
  const to   = document.getElementById('translateTo').value;
  const statusEl = document.getElementById('translateStatus');
  const progEl   = document.getElementById('translateProg');
  const fillEl   = document.getElementById('translateFill');
  const btn      = document.getElementById('translateBtn');
  const cancelBtn = document.getElementById('translateCancelBtn');

  if (from === to && from !== 'auto') { showToast('Source and target languages are the same', 'error'); return; }

  // MyMemory ISO language codes
  const langMap = {
    'English':'en', 'Bengali':'bn',
    'Spanish':'es', 'French':'fr', 'German':'de',
    'Arabic':'ar', 'Hindi':'hi', 'Chinese':'zh',
    'Japanese':'ja', 'Portuguese':'pt', 'Russian':'ru',
    'Turkish':'tr', 'Korean':'ko', 'Italian':'it',
    'Dutch':'nl', 'Swedish':'sv'
  };
  const fromCode = from === 'auto' ? null : (langMap[from] || from.toLowerCase().slice(0,2));
  const toCode   = langMap[to]   || to.toLowerCase().slice(0,2);
  // MyMemory langpair: "en|fr" or just "|fr" for autodetect
  const langPair = (fromCode || '') + '|' + toCode;
  // Supplying an email raises MyMemory's daily quota to 50,000 chars/day
  const deParam = _googleUser && _googleUser.email ? ('&de=' + encodeURIComponent(_googleUser.email)) : '';

  const pageIdxs = _trResolvePageIdxs();
  if (!pageIdxs.length) { showToast('No valid pages selected', 'error'); return; }

  // Daily budget check (only enforced when signed in with Google)
  const allPages = [...document.querySelectorAll('#editorArea .page-content')];
  if (_googleUser) {
    const usage = getTranslateUsage();
    const available = Math.max(0, TR_DAILY_LIMIT - usage.used);
    const needed = _trCountCharsForPages(pageIdxs);
    if (needed > available) {
      showToast('This exceeds your remaining daily translation budget', 'error');
      updateTranslateUsageBar();
      return;
    }
  }

  _translateActive = true;
  _translateCancelled = false;
  btn.disabled = true;
  progEl.style.display = 'block';
  fillEl.style.width = '0%';
  statusEl.style.color = '';
  statusEl.textContent = 'Starting…';
  if (cancelBtn) { cancelBtn.textContent = 'Stop'; cancelBtn.onclick = () => { cancelTranslation(); }; }

  // ── MyMemory translate ───────────────────────────────────────────
  // Returns translated string, or throws with a clear message.
  async function mmTranslate(text) {
    const trimmed = text.trim();
    if (!trimmed) return text;
    // Chunk if over 490 chars
    if (trimmed.length > 490) {
      return await translateLong(trimmed);
    }
    const url = 'https://api.mymemory.translated.net/get'
      + '?q=' + encodeURIComponent(trimmed)
      + '&langpair=' + encodeURIComponent(langPair) + deParam;
    let resp;
    try {
      resp = await fetch(url);
    } catch(e) {
      throw new Error('Network error — check internet connection');
    }
    if (!resp.ok) throw new Error('MyMemory HTTP ' + resp.status);
    const json = await resp.json();
    // responseStatus is returned as string "200" or number 200
    const status = parseInt(json.responseStatus, 10);
    if (status === 429 || (json.responseDetails && json.responseDetails.includes('LIMIT'))) {
      throw new Error('You have sent way too many requests in a short period of time. Please try again later.');
    }
    if (status !== 200 && status !== 0) {
      throw new Error('MyMemory error ' + json.responseStatus + ': ' + (json.responseDetails || ''));
    }
    const translated = json.responseData && json.responseData.translatedText;
    if (!translated) throw new Error(json.responseDetails || 'Empty response from MyMemory');
    // Preserve surrounding whitespace of original
    const leading  = text.match(/^\s*/)[0];
    const trailing = text.match(/\s*$/)[0];
    return leading + translated + trailing;
  }

  // ── Split long text and translate in pieces ──────────────────────
  async function translateLong(text) {
    const pieces = [];
    let remaining = text;
    while (remaining.length > 0) {
      if (remaining.length <= 490) { pieces.push(remaining); break; }
      let cut = 490;
      const sentEnd = Math.max(
        remaining.lastIndexOf('. ', cut),
        remaining.lastIndexOf('! ', cut),
        remaining.lastIndexOf('? ', cut)
      );
      if (sentEnd > 200) cut = sentEnd + 1;
      else { const sp = remaining.lastIndexOf(' ', cut); if (sp > 200) cut = sp; }
      pieces.push(remaining.slice(0, cut));
      remaining = remaining.slice(cut).replace(/^\s+/, '');
    }
    const results = [];
    for (const piece of pieces) {
      if (_translateCancelled) { results.push(piece); continue; }
      const url = 'https://api.mymemory.translated.net/get'
        + '?q=' + encodeURIComponent(piece)
        + '&langpair=' + encodeURIComponent(langPair) + deParam;
      try {
        const r = await fetch(url);
        const j = await r.json();
        const t = j.responseData && j.responseData.translatedText;
        results.push(t && t.trim().toLowerCase() !== piece.toLowerCase() ? t : piece);
      } catch(e) { results.push(piece); }
      await new Promise(r => setTimeout(r, 150));
    }
    return results.join(' ');
  }

  // ── Translate one page ───────────────────────────────────────────
  async function translatePage(pageEl, pageNum, pageCount, total, done) {
    const entries = _trCollectNodes(pageEl);
    let translated = 0, failed = 0;

    for (let i = 0; i < entries.length; i++) {
      if (_translateCancelled) break;
      const { node, original } = entries[i];
      const pct = Math.round(((done + i) / Math.max(total, 1)) * 100);
      fillEl.style.width = pct + '%';
      _translateProgress = { seg: i+1, segTotal: entries.length, page: pageNum, pageTotal: pageCount };
      statusEl.textContent = `Page ${pageNum} — segment ${i+1}/${entries.length}`;
      updateTranslateBgNoticeText();

      try {
        const result = await mmTranslate(original);
        if (_translateCancelled) break;
        node.nodeValue = result;
        translated++;
        if (_googleUser) addTranslateUsage(original.length);
      } catch(e) {
        failed++;
        // Show the actual error so user knows what's wrong
        statusEl.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))';
        statusEl.textContent = `${e.message}`;
        await new Promise(r => setTimeout(r, 800)); // pause so user can read it
        statusEl.style.color = '';
        // Keep original value — don't corrupt content
      }

      await new Promise(r => setTimeout(r, 150)); // rate limit
    }
    return { count: entries.length, translated, failed };
  }

  // ── Run ──────────────────────────────────────────────────────────
  let totalNodes = 0;
  for (const idx of pageIdxs) totalNodes += _trCollectNodes(allPages[idx]).length;

  if (totalNodes === 0) {
    showToast('No text found on selected pages', 'error');
    btn.disabled = false;
    progEl.style.display = 'none';
    _translateActive = false;
    resetTranslateCancelBtn();
    return;
  }

  let nodesDone = 0, totalTranslated = 0, totalFailed = 0;
  for (let pi = 0; pi < pageIdxs.length; pi++) {
    if (_translateCancelled) break;
    const idx = pageIdxs[pi];
    statusEl.style.color = '';
    statusEl.textContent = `Translating Page ${idx+1}…`;
    try {
      const res = await translatePage(allPages[idx], pi+1, pageIdxs.length, totalNodes, nodesDone);
      nodesDone += res.count;
      totalTranslated += res.translated;
      totalFailed += res.failed;
    } catch(e) {
      console.warn('Page failed:', idx+1, e);
    }
  }

  fillEl.style.width = '100%';
  btn.disabled = false;
  _translateActive = false;
  hideTranslateBgNotice();
  resetTranslateCancelBtn();
  updateTranslateUsageBar();
  scheduleAutoSave();

  if (_translateCancelled) {
    statusEl.style.color = 'hsl(calc(21.1 * var(--sc-hk,1) + var(--sc-rb,0)) calc(100.0% * var(--sc-rs,1)) calc(45.1% + var(--sc-rl,0%)))';
    statusEl.textContent = `Cancelled — ${totalTranslated} segment(s) translated before stopping.`;
    showToast('Translation cancelled', 'info');
  } else if (totalFailed > 0 && totalTranslated === 0) {
    statusEl.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))';
    statusEl.textContent = `Failed — no segments translated. Check language pair or internet.`;
    showToast('Translation failed — see status for details', 'error');
  } else if (totalFailed > 0) {
    statusEl.style.color = 'hsl(calc(21.1 * var(--sc-hk,1) + var(--sc-rb,0)) calc(100.0% * var(--sc-rs,1)) calc(45.1% + var(--sc-rl,0%)))';
    statusEl.textContent = `Done — ${totalTranslated} translated, ${totalFailed} failed.`;
    showToast(`Partial translation: ${totalTranslated}/${totalTranslated+totalFailed} segments`, 'info');
  } else {
    statusEl.style.color = 'hsl(calc(123.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(46.2% * var(--sc-rs,1)) calc(33.5% + var(--sc-rl,0%)))';
    statusEl.textContent = `Done — ${totalTranslated} segment(s) translated to ${to}.`;
    showToast(`Translated to ${to}`, 'success');
  }

  setTimeout(() => {
    closeMdl('translateMdl');
    statusEl.style.color = '';
    statusEl.textContent = '';
    progEl.style.display = 'none';
    fillEl.style.width = '0%';
  }, 3000);
}

/* ═══════════════════════════════════════════════════════
   E-SIGN  (draw / type / upload -> tight-cropped transparent PNG)
═══════════════════════════════════════════════════════ */
const ESX_FONTS = [
  { n:'Dancing Script', f:'"Dancing Script",cursive', w:700 },
  { n:'Great Vibes',    f:'"Great Vibes",cursive',    w:400 },
  { n:'Caveat',         f:'"Caveat",cursive',         w:600 },
  { n:'Homemade Apple', f:'"Homemade Apple",cursive', w:400 },
  { n:'Sacramento',     f:'"Sacramento",cursive',     w:400 }
];
const ESX = { mode:'draw', strokes:[], cur:null, tPrev:0, raf:0, ink:'#111111', pen:3, width:180,
              text:'', font:0, upImg:null, upClean:true, bound:false, fontsReq:false, fontKey:'' };

function esxCv() { return document.getElementById('esignCanvas'); }

/* One smoothed stroke: quadratic curves between midpoints, per-segment width */
function esxStroke(ctx, s) {
  const p = s.pts, n = p.length;
  ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (n === 1) { ctx.beginPath(); ctx.arc(p[0].x, p[0].y, p[0].w / 2, 0, Math.PI * 2); ctx.fill(); return; }
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  for (let i = 1; i < n; i++) {
    const st = i === 1 ? p[0] : mid(p[i - 1], p[i]);
    const en = i === n - 1 ? p[n - 1] : mid(p[i], p[i + 1]);
    ctx.beginPath(); ctx.lineWidth = p[i].w;
    ctx.moveTo(st.x, st.y); ctx.quadraticCurveTo(p[i].x, p[i].y, en.x, en.y); ctx.stroke();
  }
}

function esxRenderType(ctx, c) {
  const t = ESX.text.trim(); if (!t) return;
  const F = ESX_FONTS[ESX.font], key = F.n + '|' + t;
  if (document.fonts && document.fonts.load && ESX.fontKey !== key) {
    ESX.fontKey = key;
    document.fonts.load(F.w + ' 64px ' + F.f, t).then(() => { if (ESX.mode === 'type') esxRender(); }).catch(() => {});
  }
  ctx.fillStyle = ESX.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  let size = 170; ctx.font = F.w + ' ' + size + 'px ' + F.f;
  const mw = ctx.measureText(t).width, maxW = c.width * 0.86;
  if (mw > maxW) { size = Math.max(24, Math.floor(size * maxW / mw)); ctx.font = F.w + ' ' + size + 'px ' + F.f; }
  ctx.fillText(t, c.width / 2, c.height * 0.7);
}

function esxRenderUpload(ctx, c) {
  const im = ESX.upImg; if (!im) return;
  const W = c.width, H = c.height, k = Math.min(W * 0.86 / im.width, H * 0.8 / im.height, 2);
  const w = Math.max(1, Math.round(im.width * k)), h = Math.max(1, Math.round(im.height * k));
  const x = Math.round((W - w) / 2), y = Math.round((H - h) / 2);
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(im, x, y, w, h);
  if (!ESX.upClean) return;
  try {
    const id = ctx.getImageData(x, y, w, h), d = id.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      if (lum >= 238) d[i + 3] = 0;
      else if (lum >= 165) d[i + 3] = Math.round(d[i + 3] * (238 - lum) / 73);
    }
    ctx.putImageData(id, x, y);
  } catch (e) {}
}

function esxRender() {
  const c = esxCv(); if (!c) return;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  if (ESX.mode === 'draw') ESX.strokes.forEach(s => esxStroke(ctx, s));
  else if (ESX.mode === 'type') esxRenderType(ctx, c);
  else esxRenderUpload(ctx, c);
  esxSyncUI();
}
function esxQueue() {
  if (ESX.raf) return;
  ESX.raf = requestAnimationFrame(() => { ESX.raf = 0; esxRender(); });
}

function esxHas() {
  return ESX.mode === 'draw' ? ESX.strokes.length > 0 : ESX.mode === 'type' ? !!ESX.text.trim() : !!ESX.upImg;
}

function esxSyncUI() {
  const $ = id => document.getElementById(id);
  if (!$('esxPad')) return;
  const m = ESX.mode;
  [['draw', 'esignTabDraw'], ['type', 'esignTabType'], ['upload', 'esignTabUpload']].forEach(([k, id]) => {
    const b = $(id); b.classList.toggle('active', m === k); b.setAttribute('aria-selected', String(m === k));
  });
  $('esxPad').classList.toggle('up', m === 'upload');
  $('esxPad').classList.toggle('no-draw', m !== 'draw');
  const hint = $('esxHint');
  hint.classList.toggle('hide', m === 'upload' || esxHas());
  hint.querySelector('b').textContent = m === 'type' ? 'Your signature appears here' : 'Sign here';
  $('esignDZ').style.display = (m === 'upload' && !ESX.upImg) ? 'flex' : 'none';
  $('esxToolsDraw').style.display = m === 'draw' ? 'flex' : 'none';
  $('esxPaneType').style.display = m === 'type' ? 'block' : 'none';
  $('esxPaneUpload').style.display = m === 'upload' ? 'flex' : 'none';
  $('esxInkRow').style.display = m === 'upload' ? 'none' : 'flex';
  $('esxUndo').disabled = !ESX.strokes.length;
  $('esxClear').disabled = !ESX.strokes.length;
  $('esxInsertBtn').disabled = !esxHas();
  const ink = ESX.ink.toLowerCase();
  document.querySelectorAll('#esignMdl .esx-dot').forEach(d => d.classList.toggle('active', d.dataset.c === ink));
  document.querySelectorAll('#esxSizeRow .esx-chip').forEach(ch => ch.classList.toggle('active', +ch.dataset.w === ESX.width));
  const ci = $('esignColor'); if (ci && ci.value.toLowerCase() !== ink) ci.value = ESX.ink;
  const sw = $('esignColor_btn') && $('esignColor_btn').querySelector('.cc-swatch-fill'); if (sw) sw.style.background = ESX.ink;
  const cl = $('esxClean'); if (cl) { cl.classList.toggle('active', ESX.upClean); cl.setAttribute('aria-pressed', String(ESX.upClean)); }
}

function esxBuildFonts() {
  const box = document.getElementById('esxFonts'); if (!box) return;
  const t = ESX.text.trim() || 'Signature';
  box.innerHTML = '';
  ESX_FONTS.forEach((F, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'esx-font' + (i === ESX.font ? ' active' : '');
    b.style.fontFamily = F.f; b.style.fontWeight = F.w; b.title = F.n; b.textContent = t;
    b.onclick = () => { ESX.font = i; esxBuildFonts(); esxRender(); };
    box.appendChild(b);
  });
}

function esxLoadFonts() {
  if (ESX.fontsReq) return; ESX.fontsReq = true;
  try {
    const l = document.createElement('link'); l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Dancing+Script:wght@700&family=Great+Vibes&family=Caveat:wght@600&family=Homemade+Apple&family=Sacramento&display=swap';
    l.onload = () => { esxBuildFonts(); if (ESX.mode === 'type') esxRender(); };
    document.head.appendChild(l);
  } catch (e) {}
}

function esxBind() {
  if (ESX.bound) return;
  const c = esxCv(); if (!c) return;
  ESX.bound = true;
  const pos = e => { const r = c.getBoundingClientRect(); return { x: (e.clientX - r.left) * c.width / (r.width || 1), y: (e.clientY - r.top) * c.height / (r.height || 1) }; };
  const base = () => ESX.pen * 2.2;

  c.addEventListener('pointerdown', e => {
    if (ESX.mode !== 'draw' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    try { c.setPointerCapture(e.pointerId); } catch (_) {}
    const p = pos(e);
    const w = (e.pointerType === 'pen' && e.pressure > 0) ? base() * (0.45 + e.pressure * 1.1) : base();
    ESX.cur = { color: ESX.ink, pts: [{ x: p.x, y: p.y, w }] };
    ESX.tPrev = e.timeStamp; ESX.strokes.push(ESX.cur);
    esxRender();
  });
  c.addEventListener('pointermove', e => {
    const s = ESX.cur; if (!s) return;
    const co = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    (co.length ? co : [e]).forEach(ev => {
      const q = pos(ev), last = s.pts[s.pts.length - 1];
      const d = Math.hypot(q.x - last.x, q.y - last.y);
      if (d < 1.5) return;
      const ts = ev.timeStamp || e.timeStamp, dt = Math.max(1, ts - ESX.tPrev); ESX.tPrev = ts;
      let w;
      if (ev.pointerType === 'pen' && ev.pressure > 0) w = base() * (0.45 + ev.pressure * 1.1);
      else { const k = Math.max(0.62, Math.min(1.3, 1.32 - (d / dt) * 0.32)); w = last.w * 0.65 + base() * k * 0.35; }
      s.pts.push({ x: q.x, y: q.y, w });
    });
    esxQueue();
  });
  const end = () => { if (ESX.cur) { ESX.cur = null; esxSyncUI(); } };
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => c.addEventListener(ev, end));
  c.addEventListener('contextmenu', e => e.preventDefault());

  const mdl = document.getElementById('esignMdl');
  mdl.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key || '').toLowerCase() === 'z' && ESX.mode === 'draw' && e.target.tagName !== 'INPUT') {
      e.preventDefault(); esignUndo();
    } else if (e.key === 'Enter' && e.target.id === 'esxText') {
      e.preventDefault(); doInsertESign();
    }
  });
  if (typeof setupDZ === 'function') setupDZ('esignDZ', 'esignFile', esxLoadFile);
}

function esxReset() {
  ESX.mode = 'draw'; ESX.strokes = []; ESX.cur = null; ESX.text = ''; ESX.upImg = null; ESX.fontKey = '';
  const t = document.getElementById('esxText'); if (t) t.value = '';
  const f = document.getElementById('esignFile'); if (f) f.value = '';
  const r = document.getElementById('esignSize'); if (r) r.value = ESX.pen;
  esxBuildFonts(); esxRender();
}

/* ── public entry points ─────────────────────────────── */
function openESignModal() {
  openMdl('esignMdl');
  esxBind();
  esxReset();
}
function initESignCanvas() { esxBind(); esxRender(); }   // legacy entry (kept for add-ons / old callers)

function esignSwitchTab(tab) {
  ESX.mode = tab;
  if (tab === 'type') { esxLoadFonts(); esxBuildFonts(); }
  esxRender();
  if (tab === 'type') setTimeout(() => { const t = document.getElementById('esxText'); if (t) { try { t.focus({ preventScroll: true }); } catch (e) { t.focus(); } } }, 60);
}
function esignUndo() { if (ESX.strokes.length) { ESX.strokes.pop(); esxRender(); } }
function esignClear() { ESX.strokes = []; ESX.cur = null; esxRender(); }
function esignUpdateBrush() {
  const r = document.getElementById('esignSize'); if (r) ESX.pen = parseInt(r.value, 10) || 3;
  const ci = document.getElementById('esignColor');
  if (ci && ci.value && ci.value.toLowerCase() !== ESX.ink.toLowerCase()) { esxSetInk(ci.value); return; }
  esxSyncUI();
}
function esxSetInk(hex) { ESX.ink = hex; ESX.strokes.forEach(s => { s.color = hex; }); esxRender(); }
function esxSetWidth(w) { ESX.width = w; esxSyncUI(); }
function esxSetText(v) { ESX.text = v || ''; esxBuildFonts(); esxRender(); }
function esxToggleClean() { ESX.upClean = !ESX.upClean; esxRender(); }
function esxLoadFile(file) {
  if (!file) return;
  if (!/^image\//.test(file.type || '')) { showToast('Please choose an image file', 'error'); return; }
  const reader = new FileReader();
  reader.onload = e => {
    const im = new Image();
    im.onload = () => { ESX.upImg = im; esxRender(); };
    im.onerror = () => showToast('Could not read that image', 'error');
    im.src = e.target.result;
  };
  reader.readAsDataURL(file);
}
function esignLoadFile(input) { esxLoadFile(input.files && input.files[0]); }

/* Crop the pad to the ink bounds and return a transparent PNG */
function esxExport() {
  const c = esxCv(), W = c.width, H = c.height;
  const d = c.getContext('2d').getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (d[(y * W + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  const pad = 8;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const o = document.createElement('canvas'); o.width = w; o.height = h;
  o.getContext('2d').drawImage(c, x0, y0, w, h, 0, 0, w, h);
  return { url: o.toDataURL('image/png'), w, h };
}

function doInsertESign() {
  esxRender();
  const out = esxHas() ? esxExport() : null;
  if (!out) { showToast('Nothing to insert yet', 'error'); return; }
  let w = ESX.width; const maxH = ESX.width * 0.6;
  if (out.h / out.w * w > maxH) w = maxH * out.w / out.h;
  w = Math.round(Math.max(40, w));

  // Restore last cursor position in editor and insert image
  const pc = S.lastRange ? (() => {
    const container = S.lastRange.commonAncestorContainer;
    return container.closest ? container.closest('.page-content') : null;
  })() : document.querySelector('.page-content');

  const img = document.createElement('img');
  img.src = out.url;
  img.style.cssText = 'width:' + w + 'px;max-width:100%;height:auto;display:inline-block;vertical-align:middle;';
  img.alt = 'E-Signature';

  if (S.lastRange && S.lastRange.collapsed !== undefined) {
    try {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(S.lastRange);
      S.lastRange.insertNode(img);
      S.lastRange.setStartAfter(img);
    } catch (e) {
      (pc || document.querySelector('.page-content')).appendChild(img);
    }
  } else {
    (pc || document.querySelector('.page-content')).appendChild(img);
  }

  wireImg(img);
  closeMdl('esignMdl');
  showToast('E-Signature inserted', 'success');
  scheduleAutoSave();
}

/* ═══════════════════════════════════════════════════════
   GOOGLE AUTH + COOKIE MANAGEMENT
═══════════════════════════════════════════════════════ */
const GOOGLE_CLIENT_ID = '581663240018-uc0mt0ghf17284ckollia98ss2hudob8.apps.googleusercontent.com';
/* Public Google API key — used ONLY for anonymous, unauthenticated reads of
   Drive files that have been shared "Anyone with the link". This is what lets
   a recipient open a #SRC=drive:<id> link without signing in. It carries no
   write access (write/permission calls always use the OAuth token instead).
   Create one at https://console.cloud.google.com/apis/credentials, enable the
   Google Drive API, and restrict it by HTTP referrer to your domain. */
const GOOGLE_API_KEY = 'AIzaSyDVMetx_iNp7Wq0cq8Cp2CRaqJxJdnCo2U';

let _googleUser = null;
let _driveLoaded = false;      // true once driveFetchAll() succeeds at least once
/* _driveOpening and _localOpening replaced by DOC.opening — see DOC object */
let _isAuthenticating = false; // true during silent token refresh on page load

/* ── Cookie helpers (profile only, no token) ── */
function authReadCookie() {
  try {
    const c = document.cookie.split('; ').find(r => r.startsWith('sc_user='));
    if (!c) return null;
    return JSON.parse(decodeURIComponent(c.split('=').slice(1).join('=')));
  } catch(e) { return null; }
}
function authWriteCookie(u) {
  const safe = { name: u.name, email: u.email, picture: u.picture };
  const v = encodeURIComponent(JSON.stringify(safe));
  const e = new Date(Date.now() + 30*24*3600*1000).toUTCString();
  document.cookie = `sc_user=${v};expires=${e};path=/;SameSite=Lax`;
  document.cookie = `sc_signed_in=1;expires=${e};path=/;SameSite=Lax`;
}
function authClearCookie() {
  document.cookie = 'sc_user=;expires=Thu,01 Jan 1970 00:00:00 UTC;path=/';
  document.cookie = 'sc_signed_in=;expires=Thu,01 Jan 1970 00:00:00 UTC;path=/';
}

/* ── sessionStorage token cache (59-minute TTL) ── */
const TOKEN_CACHE_KEY = 'sc_token_cache';
function tokenCacheRead() {
  try {
    const raw = sessionStorage.getItem(TOKEN_CACHE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    // Valid if expiry is >60 seconds away (using 59-min TTL from issue time)
    if (d && d.token && d.expiry && Date.now() < d.expiry - 60000) return d;
    sessionStorage.removeItem(TOKEN_CACHE_KEY);
    return null;
  } catch(e) { return null; }
}
function tokenCacheWrite(token, expiresInSeconds) {
  // Cap TTL at 59 minutes even if server says 3600s
  const ttl = Math.min((expiresInSeconds || 3600) - 60, 59 * 60) * 1000;
  try { sessionStorage.setItem(TOKEN_CACHE_KEY, JSON.stringify({ token, expiry: Date.now() + ttl })); } catch(e) {}
}
function tokenCacheClear() {
  try { sessionStorage.removeItem(TOKEN_CACHE_KEY); } catch(e) {}
}

/* ── Authenticating UI helpers ── */
function setAuthenticatingUI(on) {
  _isAuthenticating = on;
  const btn = document.getElementById('recUserBtn');
  if (!btn) return;
  if (on) {
    btn.classList.add('authenticating');
    btn.innerHTML = `<span class="dwi" style="font-size:22px;font-variation-settings:'FILL' 1,'wght' 400;">cloud_sync</span>`;
  } else {
    btn.classList.remove('authenticating');
    updateUserBtnUI();
  }
}

/* ── Silent token refresh — deduped, cached ── */
let _tokenRefreshPromise = null;
function refreshAccessToken() {
  if (!navigator.onLine) return Promise.reject(new Error('offline'));
  // Return cached token immediately if still valid
  const cached = tokenCacheRead();
  if (cached) {
    if (_googleUser) { _googleUser.accessToken = cached.token; _googleUser.tokenExpiry = cached.expiry; }
    return Promise.resolve(cached.token);
  }
  if (_tokenRefreshPromise) return _tokenRefreshPromise;
  _tokenRefreshPromise = new Promise((resolve, reject) => {
    const tryRefresh = () => {
      if (!window.google || !window.google.accounts) {
        // GIS not loaded yet — retry after 500ms (up to 5s)
        if ((tryRefresh._attempts = (tryRefresh._attempts || 0) + 1) < 10) {
          setTimeout(tryRefresh, 500);
        } else { _tokenRefreshPromise = null; reject(new Error('Google not loaded')); }
        return;
      }
      google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: 'openid profile email https://www.googleapis.com/auth/drive.file',
        prompt: '',   // silent — no popup if consent already given
        hint: _googleUser?.email || undefined, // auto-select last used account
        callback: (tr) => {
          _tokenRefreshPromise = null;
          if (tr.error) { reject(new Error(tr.error)); return; }
          tokenCacheWrite(tr.access_token, tr.expires_in);
          if (_googleUser) {
            _googleUser.accessToken = tr.access_token;
            _googleUser.tokenExpiry = Date.now() + Math.min((tr.expires_in||3600)-60, 59*60)*1000;
          }
          resolve(tr.access_token);
        }
      }).requestAccessToken();
    };
    tryRefresh();
  });
  return _tokenRefreshPromise;
}

/* ── Drive API ── */
async function _getToken() {
  if (!_googleUser) throw new Error('Not signed in');
  const cached = tokenCacheRead();
  if (cached) {
    if (_googleUser) { _googleUser.accessToken = cached.token; }
    return cached.token;
  }
  return refreshAccessToken();
}
async function driveRequest(path, options = {}, _retry = false) {
  const token = await _getToken();
  const resp = await fetch('https://www.googleapis.com/drive/v3/' + path, {
    ...options,
    headers: { Authorization: 'Bearer ' + token, ...(options.headers || {}) }
  });
  if (resp.status === 401 && !_retry) {
    tokenCacheClear();
    return driveRequest(path, options, true);
  }
  if (!resp.ok) { const t = await resp.text().catch(()=>''); throw new Error('Drive ' + resp.status + ': ' + t.slice(0,100)); }
  return resp;
}
async function driveCreateFile(name, content) {
  const token = await _getToken();
  const meta = { name, mimeType: 'application/x-sugarcane-document' };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
  form.append('file', new Blob([content], { type: 'application/x-sugarcane-document' }));
  let r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size',
    { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form });
  if (r.status === 401) {
    tokenCacheClear();
    const t2 = await _getToken();
    r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size',
      { method: 'POST', headers: { Authorization: 'Bearer ' + t2 }, body: form });
  }
  if (!r.ok) throw new Error('Drive create ' + r.status);
  return await r.json();
}
async function driveUpdateFile(fileId, content) {
  const token = await _getToken();
  const doReq = (tk) => fetch(`https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media&fields=id,name,modifiedTime,size`,
    { method: 'PATCH', headers: { Authorization: 'Bearer ' + tk, 'Content-Type': 'application/x-sugarcane-document' }, body: content });
  let r = await doReq(token);
  if (r.status === 401) { tokenCacheClear(); r = await doReq(await _getToken()); }
  if (!r.ok) throw new Error('Drive update ' + r.status);
  return await r.json();
}
async function driveDeleteFile(fileId) {
  try { await driveRequest('files/' + fileId, { method: 'DELETE' }); } catch(e) { console.warn('[Drive delete]', e); }
}
async function driveGetContent(fileId) {
  const r = await driveRequest('files/' + fileId + '?alt=media');
  return await r.text();
}

/* ═══════════════════════════════════════════════════════
   DRIVE-BASED LINK SHARING (no backend, no duplication)
   The original Drive file's permission is flipped between
   "Anyone with the link — Viewer" and private. The share
   link only ever encodes the Drive file ID, via #SRC=drive:<id>.
═══════════════════════════════════════════════════════ */

/* Grant "Anyone with the link" read access to the file. */
async function driveSetPublic(fileId) {
  await driveRequest('files/' + fileId + '/permissions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'reader', type: 'anyone' })
  });
}

/* Returns the permission id of the "anyone" grant, or null if the file
   is not currently link-shared. */
async function driveGetPublicPermissionId(fileId) {
  const r = await driveRequest('files/' + fileId + '/permissions?fields=permissions(id,type,role)');
  const data = await r.json();
  const perm = (data.permissions || []).find(p => p.type === 'anyone');
  return perm ? perm.id : null;
}

/* Revoke link sharing — restores the file to fully restricted/private. */
async function driveRemovePublic(fileId) {
  const permId = await driveGetPublicPermissionId(fileId);
  if (permId) await driveRequest('files/' + fileId + '/permissions/' + permId, { method: 'DELETE' });
}

/* Whether the file currently has "Anyone with the link" access. */
async function driveIsPublic(fileId) {
  return !!(await driveGetPublicPermissionId(fileId));
}

/* Anonymous download of a publicly link-shared file's content — uses only
   the restricted API key, never an OAuth token, so it works for recipients
   who are not signed in (and don't need to be). */
async function driveFetchPublicContent(fileId) {
  if (!GOOGLE_API_KEY || GOOGLE_API_KEY.indexOf('YOUR_') === 0) {
    throw new Error('This app is missing a Google API key, so shared links can\u2019t be opened yet.');
  }
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&key=${GOOGLE_API_KEY}`);
  if (!r.ok) {
    let reason = '', message = '';
    try {
      const errBody = await r.json();
      reason  = errBody?.error?.errors?.[0]?.reason || '';
      message = errBody?.error?.message || '';
    } catch(e) { /* body wasn't JSON */ }
    console.error('[driveFetchPublicContent]', r.status, reason, message);
    if (r.status === 404) throw new Error('This document is no longer shared or was deleted');
    if (r.status === 403) throw new Error('Access denied (' + (reason || message || '403') + ') \u2014 check API key restrictions & sharing');
    throw new Error('Drive ' + r.status + (message ? ': ' + message : ''));
  }
  return await r.text();
}

/* ── updateUserBtnUI / folder tabs ── */
function updateUserBtnUI() {
  const btn = document.getElementById('recUserBtn');
  if (!btn) return;
  if (_isAuthenticating) return; // setAuthenticatingUI handles this
  if (_googleUser && _googleUser.picture) {
    btn.innerHTML = `<img src="${_googleUser.picture}" alt="" referrerpolicy="no-referrer"/>`;
  } else {
    btn.innerHTML = `<span class="dwi" style="font-size:22px;font-variation-settings:'FILL' 1,'wght' 400;">person</span>`;
  }
}
function updateFolderTabsVisibility() {
  const t = document.getElementById('recFolderTabs');
  if (!t) return;
  if (_googleUser) { t.style.display = 'flex'; }
  else { t.style.display = 'none'; _recActiveTab = 'local'; }
}

/* ── openAuthModal — shows correct state ── */
let _showOneTapOnModalOpen = false;
function openAuthModal() {
  const ov  = document.getElementById('authModalOverlay');
  const ls  = document.getElementById('authLoginState');
  const ps  = document.getElementById('authProfileState');
  const aus = document.getElementById('authAuthingState');
  // Reset One Tap area visibility
  const oneTapArea = document.getElementById('authOneTapArea');
  const spinner = document.getElementById('authAuthingSpinner');
  const title = document.getElementById('authAuthingTitle');
  if (oneTapArea) oneTapArea.style.display = 'none';
  if (spinner) spinner.style.display = 'block';
  if (title) title.innerHTML = 'Authenticating with your<br>Google account…';

  if (_isAuthenticating) {
    ls.style.display = 'none'; ps.style.display = 'none'; aus.style.display = 'block';
    const emailEl = document.getElementById('authAuthingEmail');
    if (emailEl && _googleUser?.email) emailEl.textContent = 'as ' + _googleUser.email;
  } else if (_googleUser && _googleUser.accessToken) {
    ls.style.display = 'none'; aus.style.display = 'none'; ps.style.display = 'block';
    document.getElementById('authProfileName').textContent = _googleUser.name || '';
    document.getElementById('authProfileEmail').textContent = _googleUser.email || '';
    const pic = document.getElementById('authProfilePic');
    pic.src = _googleUser.picture || ''; pic.style.display = _googleUser.picture ? 'block' : 'none';
  } else if (_showOneTapOnModalOpen) {
    // Session expired — show authenticating state with One Tap re-login
    _showOneTapOnModalOpen = false;
    ls.style.display = 'none'; ps.style.display = 'none'; aus.style.display = 'block';
    const emailEl = document.getElementById('authAuthingEmail');
    if (emailEl && _googleUser?.email) emailEl.textContent = _googleUser.email;
  } else {
    ps.style.display = 'none'; aus.style.display = 'none'; ls.style.display = 'block';
  }
  ov.classList.add('open');
}
function closeAuthModal() { document.getElementById('authModalOverlay').classList.remove('open'); }

/* ── authInitFromCookie — restores profile, triggers silent login ── */
function authInitFromCookie() {
  const s = authReadCookie();
  if (s) {
    _googleUser = s; // profile only — no token yet
    updateFolderTabsVisibility();
    // Show authenticating UI immediately
    setAuthenticatingUI(true);
    // Try the cached token first (from this session), then silent GIS refresh
    const cached = tokenCacheRead();
    if (cached) {
      _googleUser.accessToken = cached.token;
      _googleUser.tokenExpiry = cached.expiry;
      setAuthenticatingUI(false);
      updateUserBtnUI();
      setTimeout(() => driveFetchAll(false), 200);
    } else {
      // Offline: never try to reauthenticate; wait until we're back online
      if (!navigator.onLine) {
        setAuthenticatingUI(false);
        updateUserBtnUI();
        window.addEventListener('online', function _scReauthOnce() {
          window.removeEventListener('online', _scReauthOnce);
          setTimeout(() => { refreshAccessToken().then(() => { updateUserBtnUI(); driveFetchAll(false); }).catch(() => {}); }, 800);
        });
        return;
      }
      // Silent refresh — GIS may show a tiny invisible iframe, no popup
      setTimeout(() => {
        refreshAccessToken()
          .then(() => {
            setAuthenticatingUI(false);
            updateUserBtnUI();
            driveFetchAll(false);
          })
          .catch(() => {
            // Silent refresh failed — show One Tap so user can re-auth with one tap
            setAuthenticatingUI(false);
            updateUserBtnUI();
            if (!navigator.onLine) return;
            // Auto-open the auth modal in the "re-login" state
            _showOneTapOnModalOpen = true;
            openAuthModal();
            showOneTapRelogin();
          });
      }, 600);
    }
  } else {
    updateUserBtnUI();
    updateFolderTabsVisibility();
  }
}

/* ── Google One Tap credential handler ── */
async function handleOneTapCredential(response) {
  if (!response || !response.credential) return;
  try {
    // Decode the JWT id_token to get profile info
    const parts = response.credential.split('.');
    const payload = JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/')));
    // Now get an access token for Drive using the hint (account is now known)
    const getToken = () => new Promise((resolve, reject) => {
      const tryInit = (attempts) => {
        if (!window.google || !window.google.accounts) {
          if (attempts < 10) setTimeout(() => tryInit(attempts + 1), 500);
          else reject(new Error('Google not loaded'));
          return;
        }
        google.accounts.oauth2.initTokenClient({
          client_id: GOOGLE_CLIENT_ID,
          scope: 'openid profile email https://www.googleapis.com/auth/drive.file',
          prompt: '',
          hint: payload.email,
          callback: (tr) => {
            if (tr.error) { reject(new Error(tr.error)); return; }
            resolve(tr);
          }
        }).requestAccessToken();
      };
      tryInit(0);
    });
    const tr = await getToken();
    tokenCacheWrite(tr.access_token, tr.expires_in);
    _googleUser = {
      name: payload.name, email: payload.email, picture: payload.picture,
      accessToken: tr.access_token,
      tokenExpiry: Date.now() + Math.min((tr.expires_in||3600)-60, 59*60)*1000
    };
    authWriteCookie(_googleUser);
    try { localStorage.setItem('sc_auth_change', Date.now().toString()); } catch(e) {}
    _driveLoaded = false;
    setAuthenticatingUI(false);
    updateUserBtnUI(); updateFolderTabsVisibility(); closeAuthModal();
    showToast('Signed in as ' + payload.name, 'success');
    await driveFetchAll();
  } catch(e) {
    console.error('[OneTap]', e);
    showToast('Sign-in failed, please try again.', 'error');
  }
}

/* ── Show One Tap prompt (floating + inline) when silent refresh fails ── */
function showOneTapRelogin() {
  const area = document.getElementById('authOneTapArea');
  const spinner = document.getElementById('authAuthingSpinner');
  const title = document.getElementById('authAuthingTitle');
  if (area) area.style.display = 'block';
  if (spinner) spinner.style.display = 'none';
  if (title) title.textContent = 'Session expired. Re-authenticate:';

  // Try to render GSI button inline
  const container = document.getElementById('g_id_signin_inline');
  const fallbackBtn = document.getElementById('authReloginBtn');
  if (container && window.google && window.google.accounts && window.google.accounts.id) {
    try {
      google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: handleOneTapCredential,
        auto_select: true,
        cancel_on_tap_outside: false,
        itp_support: true,
        hint: _googleUser?.email || undefined,
      });
      google.accounts.id.renderButton(container, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        text: 'signin_with',
        shape: 'rectangular',
        logo_alignment: 'left',
        width: 260,
      });
      // Also trigger the floating One Tap prompt
      google.accounts.id.prompt((notification) => {
        // If One Tap was suppressed / not shown, reveal fallback button
        if (notification.isNotDisplayed() || notification.isSkippedMoment()) {
          if (fallbackBtn) fallbackBtn.style.display = 'flex';
        }
      });
    } catch(e) {
      if (fallbackBtn) fallbackBtn.style.display = 'flex';
    }
  } else {
    // GIS not ready yet — show fallback button
    if (fallbackBtn) fallbackBtn.style.display = 'flex';
  }
}

/* ── triggerGoogleOneTap — for fallback button click ── */
function triggerGoogleOneTap() {
  if (window.google && window.google.accounts && window.google.accounts.id) {
    google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: handleOneTapCredential,
      auto_select: true,
      cancel_on_tap_outside: false,
      hint: _googleUser?.email || undefined,
    });
    google.accounts.id.prompt();
  } else {
    // Fallback to OAuth token flow
    triggerGoogleLogin();
  }
}

/* ── triggerGoogleLogin — interactive (user-initiated) ── */
function triggerGoogleLogin() {
  if (window.google && window.google.accounts) {
    google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: 'openid profile email https://www.googleapis.com/auth/drive.file',
      callback: async (tr) => {
        if (tr.error) { showToast('Sign-in failed: ' + tr.error, 'error'); return; }
        try {
          tokenCacheWrite(tr.access_token, tr.expires_in);
          const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: 'Bearer ' + tr.access_token } });
          const info = await r.json();
          _googleUser = { name: info.name, email: info.email, picture: info.picture,
            accessToken: tr.access_token, tokenExpiry: Date.now() + Math.min((tr.expires_in||3600)-60,59*60)*1000 };
          authWriteCookie(_googleUser);
          // Signal app.html via localStorage so it can pick up the new session
          try { localStorage.setItem('sc_auth_change', Date.now().toString()); } catch(e) {}
          _driveLoaded = false;
          updateUserBtnUI(); updateFolderTabsVisibility(); closeAuthModal();
          showToast('Signed in as ' + info.name, 'success');
          await driveFetchAll();
        } catch(e) { showToast('Could not fetch profile info', 'error'); }
      }
    }).requestAccessToken();
  } else { showToast('Google Sign-In is loading, try again shortly.', 'info'); }
}

function signOutGoogle() {
  _googleUser = null; _liveDocsList = []; _driveLoaded = false;
  tokenCacheClear();
  authClearCookie(); updateUserBtnUI(); updateFolderTabsVisibility();
  // Signal app.html
  try { localStorage.setItem('sc_auth_change', Date.now().toString()); } catch(e) {}
  _recActiveTab = 'local'; closeAuthModal();
  showToast('Signed out', 'info'); recRender();
}

/* ── Cross-page auth sync: if app.html logs in/out, reflect here ── */
window.addEventListener('storage', (e) => {
  if (e.key === 'sc_auth_change') {
    const cookie = authReadCookie();
    if (cookie && !_googleUser) {
      // app.html signed in — restore profile only (no token)
      _googleUser = cookie;
      updateUserBtnUI();
      updateFolderTabsVisibility();
      // Attempt silent token refresh so Drive tab works
      setTimeout(() => {
        refreshAccessToken()
          .then(() => { driveFetchAll(false); })
          .catch(() => {});
      }, 300);
    } else if (!cookie && _googleUser) {
      // app.html signed out
      _googleUser = null; _liveDocsList = []; _driveLoaded = false;
      tokenCacheClear();
      updateUserBtnUI(); updateFolderTabsVisibility();
      _recActiveTab = 'local'; recRender();
    }
  }
});

/* ═══════════════════════════════════════════════════════
   LIVE DOCUMENTS — DRIVE ONLY, NEVER INDEXEDDB
═══════════════════════════════════════════════════════ */
let _liveDocsList = [];
let _currentDocIsLive = false;
let _currentDocDriveId = null;

function getLiveIndex() {
  try { return JSON.parse(localStorage.getItem('sc_live_index') || '{}'); } catch(e) { return {}; }
}
function saveLiveIndex(obj) { localStorage.setItem('sc_live_index', JSON.stringify(obj)); }
function isDocLive(docId) { return !!getLiveIndex()[docId]; }

/* ── Tab state ── */
let _recActiveTab = 'local';
function recSwitchTab(tab) {
  _recActiveTab = tab;
  document.getElementById('recTabLocal').classList.toggle('active', tab === 'local');
  document.getElementById('recTabLive').classList.toggle('active', tab === 'live');
  recRender();
}

/* ── Fetch Drive listing + populate _liveDocsList ── */
let _driveFetching = false;
async function driveFetchAll(silent = false) {
  if (!_googleUser || _driveFetching) return;
  _driveFetching = true;
  const bar = document.getElementById('recSyncBar');
  const txt = document.getElementById('recSyncBarText');
  if (bar) { bar.classList.add('visible'); if (txt) txt.textContent = 'Syncing with Drive…'; }
  // Show skeleton while loading Drive tab for the first time
  if (!_driveLoaded && _recActiveTab === 'live') _renderDriveSkeleton();
  try {
    const r = await driveRequest("files?q=name+contains+'.scd'+and+trashed=false&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime+desc&pageSize=200");
    const data = await r.json();
    const files = data.files || [];
    _liveDocsList = files.map(f => ({
      id: f.id,
      driveFileId: f.id,
      title: f.name.replace(/\.scd$/i, ''),
      modified: new Date(f.modifiedTime).getTime() || Date.now(),
      lastOpened: 0,
      size: parseInt(f.size) || 0,
    }));
    const idx = {};
    files.forEach(f => { idx[f.id] = { driveFileId: f.id, title: f.name.replace(/\.scd$/i,'') }; });
    saveLiveIndex(idx);
    _driveLoaded = true;
    if (bar) {
      if (txt) txt.textContent = files.length > 0 ? `${files.length} Drive document${files.length>1?'s':''} loaded` : 'No Drive documents yet';
      setTimeout(() => bar.classList.remove('visible'), 2000);
    }
    recRender();
  } catch(e) {
    console.warn('[driveFetchAll]', e);
    if (bar) { if (txt) txt.textContent = 'Sync failed — check connection'; setTimeout(() => bar.classList.remove('visible'), 3000); }
    if (_recActiveTab === 'live') recRender(); // clear skeleton on error
  } finally { _driveFetching = false; }
}
function _renderDriveSkeleton() {
  const container = document.getElementById('recListContainer');
  if (!container) return;
  container.innerHTML = `<div class="drive-loading-skeleton">
    <div class="drive-skeleton-card"></div>
    <div class="drive-skeleton-card" style="opacity:.7"></div>
    <div class="drive-skeleton-card" style="opacity:.45"></div>
  </div>`;
}
/* Auto-refresh every 5 minutes */
setInterval(() => { if (_googleUser && _googleUser.accessToken) driveFetchAll(true); }, 5 * 60 * 1000);

/* ── Open a live doc: fetch from Drive, load into editor, set live flags ── */
/* ═══════════════════════════════════════════════════════════════════
   DOC — single source of truth for document session management
   All open / save / flush / periodic-save logic lives here.
   ═══════════════════════════════════════════════════════════════════ */
const DOC = {
  opening:     false,   // true while any doc is loading (local or Drive) — blocks concurrent opens
  lockedTitle: null,    // the title that was used when this doc was opened / created; prevents auto-rename
  _saveTimer:  null,    // debounce handle for scheduleAutoSave
  _tickTimer:  null,    // handle for the 10-second periodic save
  _lastJson:   null,    // last successfully-serialized JSON (fallback cache)
  _lastTitle:  null,    // title corresponding to _lastJson
  _tickBusy:   false,   // prevents overlapping tick saves

  /* ── Collect editor state, embed fonts, return JSON string ── */
  _serialize() {
    const data = collectData();
    if (Object.keys(S.fonts || {}).length > 0 && !data.embeddedFonts) {
      const ef = {};
      Object.entries(S.fonts).forEach(([n, d]) => ef[n] = { type: 'file', data: d });
      data.embeddedFonts = ef;
    }
    const json = JSON.stringify(data);
    // Cache as last-good after successful serialization
    this._lastJson  = json;
    this._lastTitle = data.title || 'Untitled Document';
    return json;
  },

  /* ── Write JSON to IDB under _currentDocId ── */
  async saveLocal(jsonOverride) {
    if (!_scGate('saveLocal')) return;
    if (_currentDocIsLive) return;           // live docs never touch IDB
    if (!_currentDocId) return;              // no identity = nothing to save
    let json, title;
    try {
      if (jsonOverride) {
        json  = jsonOverride;
        title = this._lastTitle || 'Untitled Document';
      } else {
        json  = this._serialize();
        title = document.getElementById('docTitle').value.trim() || 'Untitled Document';
        // Always honour the locked title — never let makeUniqueTitle rename silently
        if (this.lockedTitle) title = document.getElementById('docTitle').value.trim() || this.lockedTitle;
      }
    } catch(e) {
      // Serialization failed — try the fallback cache
      if (!this._lastJson) return;
      json  = this._lastJson;
      title = this._lastTitle || 'Untitled Document';
    }
    const id  = _currentDocId;
    const now = Date.now();
    try {
      const db = await openDB();
      await new Promise((res, rej) => {
        const tx    = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        const get   = store.get(id);
        get.onsuccess = () => {
          const existing = get.result || {};
          store.put({
            id,
            title,
            data:        json,
            modified:    now,
            lastOpened:  existing.lastOpened || now,
            size:        json.length,
            docId:       existing.docId,   // permanent device-local address (hook assigns one if missing)
          });
        };
        tx.oncomplete = res;
        tx.onerror    = e => rej(e.target.error);
      });
    } catch(e) {
      console.warn('[DOC.saveLocal]', e);
      // If even the fallback fails, silently swallow — we tried our best
    }
  },

  /* ── Write current state to Drive ── */
  async saveDrive(jsonOverride) {
    if (!_currentDocIsLive || !_currentDocDriveId || !_googleUser) return;
    let json;
    try {
      json = jsonOverride || this._serialize();
    } catch(e) {
      if (!this._lastJson) return;
      json = this._lastJson;
    }
    try {
      await driveUpdateFile(_currentDocDriveId, json);
      const entry = _liveDocsList.find(d => d.driveFileId === _currentDocDriveId);
      if (entry) { entry.modified = Date.now(); entry.size = json.length; }
    } catch(e) {
      console.warn('[DOC.saveDrive]', e);
      showToast('Drive save failed — check connection', 'error');
    }
  },

  /* ── Save current doc (routes to IDB or Drive based on state) ── */
  async save() {
    if (_currentDocIsLive) await this.saveDrive();
    else                   await this.saveLocal();
  },

  /* ── Flush: save whatever is open right now, then clear pending debounce ── */
  async flush() {
    clearTimeout(this._saveTimer);
    this._saveTimer = null;
    await this.save();
  },

  /* ── Schedule a debounced save (called from typing, page add, etc.) ── */
  schedule() {
    // Never schedule a save while a doc is opening — would create ghost records
    if (this.opening) return;
    // Need an identity to save into
    if (!_currentDocId && !(_currentDocIsLive && _currentDocDriveId)) return;
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.save(), 1500);
  },

  /* ── Periodic 10-second save tick ── */
  async _tick() {
    if (this._tickBusy) return;
    if (this.opening)   return;
    if (!_currentDocId && !(_currentDocIsLive && _currentDocDriveId)) return;
    this._tickBusy = true;
    try {
      await this.save();
    } catch(e) {
      // Primary save threw — try writing the last-good cache as a fallback
      console.warn('[DOC._tick] primary save threw, trying fallback', e);
      if (this._lastJson && _currentDocId && !_currentDocIsLive) {
        await this.saveLocal(this._lastJson).catch(() => {});
      }
    } finally {
      this._tickBusy = false;
    }
  },

  /* ── Start / stop the 10-second ticker ── */
  startTick() {
    if (this._tickTimer) clearInterval(this._tickTimer);
    this._tickTimer = setInterval(() => this._tick(), 10000);
  },
  stopTick() {
    clearInterval(this._tickTimer);
    this._tickTimer = null;
  },
};

/* Boot the ticker as soon as the script runs */
DOC.startTick();

/* ── Public aliases so the rest of the codebase can call the familiar names ── */
function scheduleAutoSave()  { DOC.schedule(); }
async function dbSaveCurrent()    { await DOC.saveLocal(); }
async function driveSaveCurrent() { await DOC.saveDrive(); }

function animateCard(docId, type) {
  // type: 'migrate-to-drive' | 'migrate-to-local' | 'success' | 'fail' | 'opening' | 'stop-migrate'
  const card = document.getElementById('recCard-' + docId);
  if (!card) return;
  const isToLocal = type === 'migrate-to-local';
  if (type === 'migrate-to-drive' || type === 'migrate-to-local') {
    // Inject arrow overlay
    let arrow = card.querySelector('.card-migrate-arrow');
    if (!arrow) {
      arrow = document.createElement('span');
      arrow.className = 'card-migrate-arrow material-symbols-outlined' + (isToLocal ? ' card-migrate-arrow-local' : '');
      arrow.textContent = 'arrow_forward';
      card.appendChild(arrow);
    }
    arrow.style.display = 'flex';
    card.classList.add('card-migrating');
    // Animation loops (infinite) until stopMigrateAnimation is called
  } else if (type === 'stop-migrate') {
    card.classList.remove('card-migrating');
    const arrow = card.querySelector('.card-migrate-arrow');
    if (arrow) arrow.style.display = 'none';
  } else if (type === 'success') {
    card.classList.remove('card-migrating');
    const arrow = card.querySelector('.card-migrate-arrow');
    if (arrow) arrow.style.display = 'none';
    card.classList.add('card-success');
    card.addEventListener('animationend', () => card.classList.remove('card-success'), { once: true });
  } else if (type === 'fail') {
    card.classList.remove('card-migrating');
    const arrow = card.querySelector('.card-migrate-arrow');
    if (arrow) arrow.style.display = 'none';
    card.classList.add('card-fail');
    card.addEventListener('animationend', () => card.classList.remove('card-fail'), { once: true });
  } else if (type === 'opening') {
    card.classList.add('card-opening');
    // removed by recOpenLiveDoc when done
  }
}

/* ── Returns true if all page-content elements have no text ── */
function isDocEmpty() {
  const pages = document.querySelectorAll('#editorArea .page-content');
  if (!pages.length) return true;
  return [...pages].every(p => !p.innerText.trim());
}

/* ── Make a local doc live: push to Drive, DELETE from IDB ── */
async function makeDocLive(docId) {
  if (!_googleUser) { showToast('Sign in with Google first', 'error'); openAuthModal(); return; }
  const docs = await dbGetAll();
  const doc = docs.find(d => d.id === docId);
  if (!doc) return;
  animateCard(docId, 'migrate-to-drive');
  try {
    const fileName = (doc.title || 'Untitled') + '.scd';
    const result = await driveCreateFile(fileName, doc.data || '{}');
    const idx = getLiveIndex();
    idx[result.id] = { driveFileId: result.id, title: doc.title };
    saveLiveIndex(idx);
    _liveDocsList.unshift({ id: result.id, driveFileId: result.id, title: doc.title,
      modified: Date.now(), lastOpened: 0, size: (doc.data||'').length });
    const db = await openDB();
    await new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(docId);
      tx.oncomplete = res; tx.onerror = e => rej(e.target.error);
    });
    if (_currentDocId === docId) {
      _currentDocId = null;
      _currentDocIsLive = true;
      _currentDocDriveId = result.id;
    }
    animateCard(docId, 'success');
    // Small delay so animation completes before re-render
    setTimeout(() => {
      recRender();
      if (document.getElementById('driveBackupOverlay').classList.contains('open')) openDriveBackupSheet();
    }, 600);
    showToast('"' + doc.title + '" moved to Drive', 'success');
  } catch(e) {
    animateCard(docId, 'fail');
    showToast('Failed to move to Drive: ' + e.message, 'error');
  }
}

/* ── Remove a live doc from Drive entirely ── */
async function driveUnliveDoc(driveFileId, deleteFromDrive = true) {
  if (deleteFromDrive) await driveDeleteFile(driveFileId);
  const idx = getLiveIndex();
  delete idx[driveFileId];
  saveLiveIndex(idx);
  _liveDocsList = _liveDocsList.filter(d => d.driveFileId !== driveFileId);
  // If currently open, reset editor state
  if (_currentDocIsLive && _currentDocDriveId === driveFileId) {
    _currentDocIsLive = false; _currentDocDriveId = null; _currentDocId = null;
  }
}
async function removeDocLive(driveFileId) {
  await driveUnliveDoc(driveFileId, true);
  showToast('Removed from Drive', 'info');
  recRender();
  if (document.getElementById('driveBackupOverlay').classList.contains('open')) openDriveBackupSheet();
}

/* ── Move a live doc from Drive to local IDB (migration) ── */
async function moveDocToLocal(driveFileId) {
  animateCard(driveFileId, 'migrate-to-local');
  try {
    const text = await driveGetContent(driveFileId);
    let data;
    try { data = JSON.parse(text); } catch(e) {
      animateCard(driveFileId, 'fail');
      showToast('Could not read Drive document', 'error'); return;
    }
    const entry = _liveDocsList.find(d => d.driveFileId === driveFileId);
    const title = (entry && entry.title) || 'Untitled Document';
    const db = await openDB();
    const newId = genId();
    const now = Date.now();
    const json = typeof data === 'string' ? data : JSON.stringify(data);
    const rec = { id: newId, title, data: json, modified: now, lastOpened: now, size: json.length };
    await new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(rec);
      tx.oncomplete = res; tx.onerror = e => rej(e.target.error);
    });
    if (_currentDocIsLive && _currentDocDriveId === driveFileId) {
      _currentDocIsLive = false; _currentDocDriveId = null; _currentDocId = newId;
    }
    await driveDeleteFile(driveFileId);
    const idx = getLiveIndex();
    delete idx[driveFileId];
    saveLiveIndex(idx);
    _liveDocsList = _liveDocsList.filter(d => d.driveFileId !== driveFileId);
    showToast('"' + title + '" moved to local storage', 'success');
    animateCard(driveFileId, 'success');
    setTimeout(() => {
      recRender();
      if (document.getElementById('driveBackupOverlay').classList.contains('open')) openDriveBackupSheet();
    }, 600);
  } catch(e) {
    animateCard(driveFileId, 'fail');
    console.error(e); showToast('Move to local failed: ' + e.message, 'error');
  }
}



/* ── Open a live (Drive) doc ── */
async function recOpenLiveDoc(driveFileId) {
  if (DOC.opening) { showToast('Please wait, document is loading…', 'info'); return; }
  DOC.opening = true;
  animateCard(driveFileId, 'opening');
  try {
    // Flush whatever is currently open
    await DOC.flush();

    // Fetch the file from Drive
    let data;
    try {
      const text = await driveGetContent(driveFileId);
      data = JSON.parse(text);
    } catch(e) {
      const card = document.getElementById('recCard-' + driveFileId);
      if (card) card.classList.remove('card-opening');
      showToast('Could not parse Drive document', 'error');
      return;
    }

    // Resolve title — prefer the listing cache, then the file's own title field
    const entry = _liveDocsList.find(d => d.driveFileId === driveFileId);
    const title = (entry && entry.title) || data.title || data.meta?.title || 'Untitled';
    data.title  = title;  // bake it into data so loadData restores it

    // Stamp new identity synchronously BEFORE loadData
    _currentDocId      = null;
    _currentDocIsLive  = true;
    _currentDocDriveId = driveFileId;
    DOC.lockedTitle    = title;

    closeRecentsScreen();
    document.getElementById('editorContainer').style.display = 'flex';
    loadData(data);

    // Re-stamp title — loadData might have written something else
    document.getElementById('docTitle').value = title;

    _openedFromRecents = true;
    const backBtn = document.getElementById('recBackBtn');
    if (backBtn) backBtn.style.display = 'flex';
    showToast('Drive document opened', 'success');
  } catch(e) {
    const card = document.getElementById('recCard-' + driveFileId);
    if (card) card.classList.remove('card-opening');
    console.error('[recOpenLiveDoc]', e);
    showToast('Failed to open Drive document: ' + e.message, 'error');
  } finally {
    DOC.opening = false;
    const card = document.getElementById('recCard-' + driveFileId);
    if (card) card.classList.remove('card-opening');
  }
}


/* ── Drive Backup Sheet: lists all LOCAL docs, lets you move them live ── */
async function openDriveBackupSheet() {
  const overlay = document.getElementById('driveBackupOverlay');
  const list = document.getElementById('driveBackupList');
  overlay.classList.add('open');
  if (!_googleUser) {
    list.innerHTML = `<div style="text-align:center;padding:28px 0;color:#8E8E93;font-size:14px">
      Sign in with Google to manage Drive documents.<br><br>
      <button class="auth-google-btn" style="margin:0 auto;max-width:240px;display:flex"
        onclick="document.getElementById('driveBackupOverlay').classList.remove('open');openAuthModal()">
        <svg style="width:18px;height:18px;flex-shrink:0" viewBox="0 0 24 24">
          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/>
          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
        </svg>Sign in with Google
      </button>
    </div>`;
    return;
  }
  const localDocs = await dbGetAll();
  if (localDocs.length === 0 && _liveDocsList.length === 0) {
    list.innerHTML = `<div style="text-align:center;padding:28px 0;color:#8E8E93;font-size:14px">No documents yet.</div>`;
    return;
  }
  let html = '';
  if (localDocs.length) {
    html += `<div style="font-size:11px;font-weight:700;color:#8E8E93;text-transform:uppercase;letter-spacing:.5px;padding:4px 2px 8px">Local — move to Drive</div>`;
    localDocs.forEach(doc => {
      html += `<div class="drive-doc-item">
        <div class="drive-doc-info">
          <div class="drive-doc-name">${escHtml(doc.title)}</div>
          <div class="drive-doc-meta">${formatDate(doc.modified)} · ${formatSize(doc.size)}</div>
        </div>
        <button class="drive-backup-btn" onclick="makeDocLive('${doc.id}')">Move to Drive</button>
      </div>`;
    });
  }
  if (_liveDocsList.length) {
    html += `<div style="font-size:11px;font-weight:700;color:#8E8E93;text-transform:uppercase;letter-spacing:.5px;padding:12px 2px 8px">Drive documents</div>`;
    _liveDocsList.forEach(doc => {
      html += `<div class="drive-doc-item">
        <div class="drive-doc-info">
          <div class="drive-doc-name">${escHtml(doc.title)}</div>
          <div class="drive-doc-meta">${formatDate(doc.modified)} · ${formatSize(doc.size)}</div>
        </div>
        <span class="drive-live-badge">Live</span>
        <button class="drive-backup-btn" style="background:hsl(calc(3.2 * var(--sc-hk,1) + var(--sc-rb,0)) calc(100.0% * var(--sc-rs,1)) calc(59.4% + var(--sc-rl,0%)));margin-left:4px" onclick="removeDocLive('${doc.driveFileId}')">Remove</button>
      </div>`;
    });
  }
  list.innerHTML = html;
}

/* ═══════════════════════════════════════════════════════
   COMBINED SORT + OPTIONS PICKER
═══════════════════════════════════════════════════════ */
function recOpenCombinedPicker() {
  const overlay = document.getElementById('recPickerOverlay');
  const container = document.getElementById('recPickerOptions');
  const dark = document.body.classList.contains('dark');
  const sortOptions = [
    { label: 'Last Modified', value: 'modified' },
    { label: 'Last Opened',   value: 'opened'   },
    { label: 'File Size',     value: 'size'      },
    { label: 'Name',          value: 'name'      },
  ];
  container.innerHTML = '';
  const mkLabel = t => {
    const d = document.createElement('div');
    d.style.cssText = `font-size:13px;font-weight:600;color:${dark?'#98989D':'#8E8E93'};text-transform:uppercase;letter-spacing:.5px;padding:8px 20px 8px;`;
    d.textContent = t; return d;
  };
  const mkGroup = (opts, getVal, onSelect) => {
    const g = document.createElement('div');
    g.style.cssText = `background:${dark?'#1C1C1E':'hsl(calc(var(--sc-h,210) + 30) calc(24% * var(--sc-s,1)) 96.1%)'};border-radius:12px;overflow:hidden;margin-bottom:12px;`;
    opts.forEach((opt, i) => {
      const el = document.createElement('div');
      el.className = 'rec-picker-option' + (getVal() === opt.value ? ' selected' : '');
      if (i === opts.length-1) el.style.borderBottom = 'none';
      el.innerHTML = `<span>${opt.label}</span><span class="rec-picker-check dwi" style="font-size:20px;">check</span>`;
      el.onclick = () => { onSelect(opt.value); recClosePicker(); recRender(); };
      g.appendChild(el);
    });
    return g;
  };
  container.appendChild(mkLabel('Sort By'));
  container.appendChild(mkGroup(sortOptions, () => _recSort, v => _recSort = v));
  container.appendChild(mkLabel('Options'));
  const og = document.createElement('div');
  og.style.cssText = `background:${dark?'#1C1C1E':'hsl(calc(var(--sc-h,210) + 30) calc(24% * var(--sc-s,1)) 96.1%)'};border-radius:12px;overflow:hidden;margin-bottom:12px;`;
  const mkOpt = (icon, label, danger, cb) => {
    const el = document.createElement('div');
    el.className = 'rec-picker-option';
    el.style.borderBottom = '1px solid ' + (dark ? '#38383A' : '#E5E5EA');
    if (danger) el.style.color = 'hsl(calc(3.2 * var(--sc-hk,1) + var(--sc-rb,0)) calc(100.0% * var(--sc-rs,1)) calc(59.4% + var(--sc-rl,0%)))';
    el.innerHTML = `<span style="display:flex;align-items:center;gap:10px"><span class="dwi" style="font-size:20px">${icon}</span>${label}</span>`;
    el.onclick = () => { recClosePicker(); cb(); };
    return el;
  };
  og.appendChild(mkOpt('push_pin','Manage Pinned',false,()=>recOpenPinManager()));

  // ── Default Save Location ──
  const dslLabel = document.createElement('div');
  dslLabel.style.cssText = `font-size:13px;font-weight:600;color:${dark?'#98989D':'#8E8E93'};text-transform:uppercase;letter-spacing:.5px;padding:16px 20px 8px;`;
  dslLabel.textContent = 'Default Save Location';
  container.appendChild(og);
  container.appendChild(dslLabel);

  const dslGroup = document.createElement('div');
  dslGroup.style.cssText = `background:${dark?'#1C1C1E':'hsl(calc(var(--sc-h,210) + 30) calc(24% * var(--sc-s,1)) 96.1%)'};border-radius:12px;overflow:hidden;margin-bottom:12px;`;

  const mkDslOpt = (icon, label, value) => {
    const el = document.createElement('div');
    el.className = 'rec-picker-option' + (_defaultSaveLocation === value ? ' selected' : '');
    el.style.borderBottom = value === 'device' ? `1px solid ${dark?'#38383A':'#E5E5EA'}` : 'none';
    const isDisabled = value === 'drive' && !_googleUser;
    if (isDisabled) el.style.opacity = '0.4';
    el.innerHTML = `<span style="display:flex;align-items:center;gap:10px"><span class="dwi" style="font-size:20px">${icon}</span>${label}${isDisabled ? '<span style="font-size:11px;color:#8E8E93;margin-left:4px">(sign in required)</span>' : ''}</span><span class="rec-picker-check dwi" style="font-size:20px;">check</span>`;
    if (!isDisabled) {
      el.onclick = () => {
        _defaultSaveLocation = value;
        localStorage.setItem('sc_default_save', value);
        recClosePicker();
        // Re-open to refresh so user can see the empty-docs toggle
        setTimeout(() => recOpenCombinedPicker(), 80);
      };
    }
    return el;
  };
  dslGroup.appendChild(mkDslOpt('smartphone', 'On device', 'device'));
  dslGroup.appendChild(mkDslOpt('cloud', 'Drive', 'drive'));
  container.appendChild(dslGroup);

  // ── Don't save empty documents (only shown when drive is default) ──
  if (_defaultSaveLocation === 'drive') {
    const emptyLabel = document.createElement('div');
    emptyLabel.style.cssText = `font-size:13px;font-weight:600;color:${dark?'#98989D':'#8E8E93'};text-transform:uppercase;letter-spacing:.5px;padding:4px 20px 8px;`;
    emptyLabel.textContent = 'Drive Options';
    container.appendChild(emptyLabel);

    const emptyGroup = document.createElement('div');
    emptyGroup.style.cssText = `background:${dark?'#1C1C1E':'hsl(calc(var(--sc-h,210) + 30) calc(24% * var(--sc-s,1)) 96.1%)'};border-radius:12px;overflow:hidden;margin-bottom:12px;`;

    const emptyRow = document.createElement('div');
    emptyRow.className = 'rec-picker-option';
    emptyRow.style.borderBottom = 'none';
    emptyRow.style.justifyContent = 'space-between';
    emptyRow.innerHTML = `
      <span style="display:flex;flex-direction:column;gap:2px">
        <span style="font-size:14px;color:${dark?'#fff':'#000'}">Don't save empty documents</span>
        <span style="font-size:12px;color:#8E8E93">Documents with no content won't be saved to Drive</span>
      </span>
      <label class="toggle-switch" style="margin-left:12px" onclick="event.stopPropagation()"><input type="checkbox" ${_dontSaveEmpty?'checked':''} onchange="_dontSaveEmpty=this.checked;localStorage.setItem('sc_dont_save_empty',_dontSaveEmpty?'1':'0')"><span class="toggle-slider"></span></label>`;
    emptyRow.onclick = () => {}; // prevent bubble selection
    emptyGroup.appendChild(emptyRow);
    container.appendChild(emptyGroup);
  }

  // Add remaining options to a new group below
  const og2 = document.createElement('div');
  og2.style.cssText = `background:${dark?'#1C1C1E':'hsl(calc(var(--sc-h,210) + 30) calc(24% * var(--sc-s,1)) 96.1%)'};border-radius:12px;overflow:hidden;margin-bottom:12px;`;
  og2.appendChild(mkOpt('delete','Recycle Bin',false,()=>recOpenRecycleBin()));
  og2.appendChild(mkOpt('download','Bulk Export',false,()=>recOpenBulkExport()));
  const bd = mkOpt('delete_sweep','Bulk Delete',true,()=>recOpenBulkDelete());
  bd.style.borderBottom = 'none'; og2.appendChild(bd);
  container.appendChild(og2);
  overlay.classList.add('open');
}

/* ═══════════════════════════════════════════════════════
   3-DOT CARD DROPDOWN
═══════════════════════════════════════════════════════ */
let _dropDocId = null;
let _dropDocIsLive = false;

/* ═══════════════════════════════════════════════════════
   iOS-STYLE DOCUMENT MENU BOTTOM SHEET
═══════════════════════════════════════════════════════ */
let _dmDocId = null, _dmDocIsLive = false, _dmDocTitle = '', _dmDocIsPinned = false;
let _dmSheetStack = []; // stack of {title, renderFn} for back navigation
let _dmDragStartY = 0, _dmDragCurY = 0, _dmDragging = false, _dmSheetH = 0;

/* Open the doc menu sheet */
function recShowDropdown(docId, btnEl, title, isPinned, isLive) {
  _dmDocId = docId;
  _dmDocIsLive = !!isLive;
  _dmDocTitle = title || 'Document';
  _dmDocIsPinned = !!isPinned;
  _dmSheetStack = [];
  _recDocMenuPushMain();
  const ov = document.getElementById('recDocMenuOverlay');
  ov.classList.add('open');
  _dmInitDrag();
}

function recDocMenuClose() {
  const ov = document.getElementById('recDocMenuOverlay');
  const sh = document.getElementById('recDocMenuSheet');
  sh.style.transition = 'transform .28s cubic-bezier(.4,0,.2,1)';
  sh.style.transform = 'translateY(100%)';
  setTimeout(() => {
    ov.classList.remove('open');
    sh.style.transform = '';
    sh.style.transition = '';
    _dmSheetStack = [];
  }, 290);
}

function recDocMenuBack() {
  if (_dmSheetStack.length <= 1) { recDocMenuClose(); return; }
  _dmSheetStack.pop();
  const prev = _dmSheetStack[_dmSheetStack.length - 1];
  _recDocMenuRender(prev.title || _dmDocTitle, prev.renderFn, _dmSheetStack.length > 1);
}

function _recDocMenuPush(title, renderFn) {
  _dmSheetStack.push({ title, renderFn });
  _recDocMenuRender(title, renderFn, true);
}

function _recDocMenuPushMain() {
  const renderFn = () => _recDocMenuRenderMain();
  _dmSheetStack = [{ title: _dmDocTitle, renderFn }];
  _recDocMenuRender(_dmDocTitle, renderFn, false);
}

function _recDocMenuRender(title, renderFn, showBack) {
  document.getElementById('recDocMenuTitle').textContent = title;
  document.getElementById('recDocMenuBackBtn').style.display = showBack ? 'flex' : 'none';
  const c = document.getElementById('recDocMenuContent');
  c.innerHTML = '';
  // Show loading spinner while async render functions resolve
  const spinner = document.createElement('div');
  spinner.style.cssText = 'display:flex;align-items:center;justify-content:center;padding:24px;';
  spinner.innerHTML = '<span class="material-symbols-outlined" style="font-size:20px;color:#8E8E93;animation:spin 1s linear infinite;">progress_activity</span>';
  c.appendChild(spinner);
  Promise.resolve(renderFn(c)).then(() => {
    // Remove spinner if still in DOM and nothing was added
    if (c.firstChild === spinner) spinner.remove();
    else spinner.remove();
  }).catch(err => {
    spinner.remove();
    c.innerHTML = '<div style="padding:16px;font-size:13px;color:hsl(calc(3.2 * var(--sc-hk,1) + var(--sc-rb,0)) calc(100.0% * var(--sc-rs,1)) calc(59.4% + var(--sc-rl,0%)));">Failed to load: ' + (err.message||'Unknown error') + '</div>';
  });
}

function _rdmsRow(icon, label, sub, danger, chevron, onclick) {
  const row = document.createElement('div');
  row.className = 'rdms-row' + (danger ? ' danger' : '');
  row.innerHTML = `
    <div class="rdms-row-icon"><span class="material-symbols-outlined">${icon}</span></div>
    <div class="rdms-row-label">${label}${sub ? `<div class="rdms-row-sub">${sub}</div>` : ''}</div>
    ${chevron ? '<span class="material-symbols-outlined rdms-row-chevron">chevron_right</span>' : ''}
  `;
  row.addEventListener('click', onclick);
  return row;
}

function _rdmsGroup(...rows) {
  const g = document.createElement('div');
  g.className = 'rdms-group';
  rows.forEach(r => r && g.appendChild(r));
  return g;
}

/* Main menu */
function _recDocMenuRenderMain(container) {
  const c = container || document.getElementById('recDocMenuContent');
  const id = _dmDocId, isLive = _dmDocIsLive, isPinned = _dmDocIsPinned;

  // Group 1: Pin, Share, Move to Cloud
  const g1rows = [];
  if (!isLive) {
    g1rows.push(_rdmsRow(isPinned ? 'keep_off' : 'push_pin', isPinned ? 'Unpin' : 'Pin', isPinned ? 'Remove from top' : 'Keep at top of Recents', false, false, async () => {
      recDocMenuClose();
      const all = await dbGetAll();
      const t = (all.find(d=>d.id===id)||{}).title||'';
      recTogglePin(id, t);
      _dmDocIsPinned = !isPinned;
    }));
  }
  g1rows.push(_rdmsRow('share', 'Share', 'Create a link or export', false, true, () => {
    _recDocMenuPush('Share', _recDocMenuRenderShare);
  }));
  if (!isLive && _googleUser) {
    g1rows.push(_rdmsRow('cloud_upload', 'Move to Cloud', _driveLoaded ? 'Save to Google Drive' : 'Drive loading…', false, false, async () => {
      if (!_driveLoaded) { showToast('Drive is still loading, please wait.', 'info'); return; }
      recDocMenuClose();
      await makeDocLive(id);
    }));
  }
  if (isLive) {
    g1rows.push(_rdmsRow('drive_file_move', 'Move to Device', 'Save locally, remove from Drive', false, false, () => {
      _recDocMenuPush('Move to Device', (c2) => _recDocMenuRenderMoveToDevice(c2, id));
    }));
  }
  g1rows.push(_rdmsRow('info', 'Details', 'Preview, size, dates & location', false, true, () => {
    _recDocMenuPush('Details', _recDocMenuRenderDetails);
  }));
  c.appendChild(_rdmsGroup(...g1rows));

  // Group 2: Copy Link, Make a Copy, Download
  const g2rows = [];
  g2rows.push(_rdmsRow('link', 'Copy Raw Link', 'Quick link with the file baked in', false, false, () => {
    _recDocMenuPush('Copy Raw Link', _recDocMenuRenderCopyLink);
  }));
  if (!isLive) {
    g2rows.push(_rdmsRow('content_copy', 'Make a Copy', 'Duplicate this document', false, false, async () => {
      recDocMenuClose();
      await _recDuplicateDoc(id);
    }));
  }
  g2rows.push(_rdmsRow('download', 'Download', 'Export in any format', false, true, () => {
    _recDocMenuPush('Download', _recDocMenuRenderDownload);
  }));
  c.appendChild(_rdmsGroup(...g2rows));

  // Group 3: Rename, Print
  const g3rows = [];
  if (isLive) {
    g3rows.push(_rdmsRow('edit', 'Rename', 'Change document name on Drive', false, false, () => {
      _recDocMenuPush('Rename Document', _recDocMenuRenderRename);
    }));
  } else {
    g3rows.push(_rdmsRow('edit', 'Rename', '', false, false, () => {
      recDocMenuClose();
      recStartRename(id);
    }));
    g3rows.push(_rdmsRow('print', 'Print', '', false, false, () => {
      recDocMenuClose();
      recOpenDoc(id).then(() => { setTimeout(() => window.print(), 600); });
    }));
  }
  if (g3rows.length > 0) c.appendChild(_rdmsGroup(...g3rows));

  // Document ID — permanent, device-local address of this document
  if (!isLive) {
    const idRow = _rdmsRow('fingerprint', 'Document ID', 'Loading\u2026', false, true, () => {
      _recDocMenuPush('Document ID', _recDocMenuRenderDocId);
    });
    c.appendChild(_rdmsGroup(idRow));
    scEnsureDocId(id).then(did => {
      const sub = idRow.querySelector('.rdms-row-sub'); if (sub) sub.textContent = did || 'Unavailable';
    }).catch(() => {});
  }

  // Group 4: Move to Bin (danger, needs scroll)
  const g4rows = [];
  if (isLive) {
    g4rows.push(_rdmsRow('delete_forever', 'Delete from Drive', 'Cannot be undone', true, false, () => {
      const docTitle = _dmDocTitle;
      _recDocMenuPush('Delete from Drive', (c2) => _recDocMenuRenderDeleteFromDrive(c2, id, docTitle));
    }));
  } else {
    g4rows.push(_rdmsRow('delete', 'Move to Bin', 'Can be restored within 7 days', true, false, () => {
      recDocMenuClose();
      recConfirmDelete(id);
    }));
  }
  c.appendChild(_rdmsGroup(...g4rows));
}

/* Share sub-page */
async function _recDocMenuRenderShare(c) {
  const id = _dmDocId, isLive = _dmDocIsLive;

  const sectionHeader = (text) => {
    const h = document.createElement('div');
    h.style.cssText = 'padding:14px 16px 4px;font-size:11px;font-weight:600;letter-spacing:.04em;opacity:.5;text-transform:uppercase;';
    h.textContent = text;
    return h;
  };
  const sectionDivider = () => {
    const d = document.createElement('div');
    d.style.cssText = 'height:8px;';
    return d;
  };

  // ═══ Section 1: Online Link ═══
  // Toggle sharing on/off for THIS SAME document — no copy is made.
  c.appendChild(sectionHeader('Online Link'));

  if (isLive) {
    const statusRow = document.createElement('div');
    statusRow.style.cssText = 'padding:0 16px 8px;font-size:13px;opacity:.7;';
    statusRow.textContent = 'Checking status\u2026';
    c.appendChild(statusRow);

    let isPublic = false, busy = false;
    const toggleRow = _rdmsRow('public', 'Checking\u2026', '', false, false, async () => {
      if (busy) return;
      busy = true;
      toggleRow.querySelector('.rdms-row-label').textContent = isPublic ? 'Turning off\u2026' : 'Turning on\u2026';
      try {
        if (isPublic) {
          await driveRemovePublic(id);
          isPublic = false;
          showToast('Online Link turned off', 'info');
        } else {
          showToast('Saving document\u2026', 'info');
          await DOC.flush();          // save the current document first
          await driveSetPublic(id);   // make it viewable to anyone with the link
          isPublic = true;
          showToast('Online Link turned on', 'success');
        }
      } catch(e) {
        console.error(e);
        showToast('Something went wrong: ' + e.message, 'error');
      }
      applyDriveShareState();
      busy = false;
    });
    c.appendChild(_rdmsGroup(toggleRow));

    const onlineLinkBox = document.createElement('div');
    onlineLinkBox.className = 'rdms-share-link-box';
    onlineLinkBox.style.display = 'none';
    const onlineLink = window.location.origin + window.location.pathname + '#SRC=drive:' + id;
    onlineLinkBox.innerHTML = `
      <input class="rdms-share-link-input" id="rdmsDriveLinkInp" readonly value="${escHtml(onlineLink)}" onclick="this.select()"/>
      <button class="rdms-share-copy-btn" onclick="_rdmsCopyDriveLink()">Copy</button>
    `;
    c.appendChild(onlineLinkBox);

    const onlineShareGroup = document.createElement('div');
    onlineShareGroup.style.display = 'none';
    const onlineShareRow = _rdmsRow('ios_share', 'Share Online Link', 'Send via apps on your device', false, false, () => {
      const link = document.getElementById('rdmsDriveLinkInp')?.value || onlineLink;
      if (navigator.share) navigator.share({ title: _dmDocTitle, url: link }).catch(()=>{});
      else navigator.clipboard?.writeText(link).then(() => showToast('Link copied!', 'success'));
    });
    onlineShareGroup.appendChild(_rdmsGroup(onlineShareRow));
    c.appendChild(onlineShareGroup);

    function applyDriveShareState() {
      toggleRow.querySelector('.rdms-row-icon .material-symbols-outlined').textContent = isPublic ? 'link_off' : 'public';
      toggleRow.querySelector('.rdms-row-label').textContent = isPublic ? 'Turn Off Online Link' : 'Turn On Online Link';
      statusRow.textContent = isPublic
        ? 'Anyone with this link can view the latest version \u2014 no need to send a new one after you edit.'
        : 'Off \u2014 only you can open this document right now.';
      onlineLinkBox.style.display = isPublic ? 'flex' : 'none';
      onlineShareGroup.style.display = isPublic ? 'block' : 'none';
    }

    try { isPublic = await driveIsPublic(id); }
    catch(e) { console.warn('[online link status]', e); }
    applyDriveShareState();
  } else {
    const info = document.createElement('div');
    info.style.cssText = 'padding:0 16px 10px;font-size:12px;opacity:.6;';
    info.textContent = 'Save this document to the cloud (\u201cMove to Cloud\u201d) to get an Online Link that always shows your latest changes.';
    c.appendChild(info);
  }

  c.appendChild(sectionDivider());

  // ═══ Section 2: Raw Link ═══
  // A plain link with the document's content baked in — works anywhere, no toggle needed.
  c.appendChild(sectionHeader('Raw Link'));

  let rawLink = window.location.origin + window.location.pathname;
  try {
    let data;
    if (isLive) {
      const text = await driveGetContent(id);
      data = JSON.parse(text);
    } else {
      const db = await openDB();
      const doc = await new Promise((res,rej)=>{
        const tx = db.transaction(STORE,'readonly');
        const req = tx.objectStore(STORE).get(id);
        req.onsuccess=()=>res(req.result);
        req.onerror=e=>rej(e.target.error);
      });
      if (doc && doc.data) data = JSON.parse(doc.data);
    }
    if (data) {
      const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(data))));
      rawLink = window.location.origin + window.location.pathname + '#TMP=' + encoded;
    }
  } catch(e) {}

  const rawLinkBox = document.createElement('div');
  rawLinkBox.className = 'rdms-share-link-box';
  rawLinkBox.innerHTML = `
    <input class="rdms-share-link-input" id="rdmsShareLinkInp" readonly value="${escHtml(rawLink)}" onclick="this.select()"/>
    <button class="rdms-share-copy-btn" onclick="_rdmsCopyShareLink()">Copy</button>
  `;
  c.appendChild(rawLinkBox);

  const rawShareRow = _rdmsRow('ios_share', 'Share Raw Link', 'Send via apps on your device', false, false, () => {
    const link = document.getElementById('rdmsShareLinkInp')?.value || rawLink;
    if (navigator.share) navigator.share({ title: _dmDocTitle, url: link }).catch(()=>{});
    else navigator.clipboard?.writeText(link).then(() => showToast('Link copied!', 'success'));
  });
  c.appendChild(_rdmsGroup(rawShareRow));

  c.appendChild(sectionDivider());

  // ═══ Share as a file ═══
  const scdRow = _rdmsRow('fmt_scd', 'Share as SCD', 'Send a copy as a .scd file', false, false, async () => {
    await _recShareAsSCD(id, isLive);
  });
  c.appendChild(_rdmsGroup(scdRow));
}

async function _recGenerateTempLink(id, isLive) {
  // Generate a data: URI as a "temp link" (client-side, no server needed)
  try {
    if (isLive) return window.location.href + '#shared-' + id;
    const db = await openDB();
    const doc = await new Promise((res,rej)=>{
      const tx = db.transaction(STORE,'readonly');
      const req = tx.objectStore(STORE).get(id);
      req.onsuccess=()=>res(req.result);
      req.onerror=e=>rej(e.target.error);
    });
    if (!doc) return window.location.href;
    // Encode as a hash fragment base64 blob URL
    const payload = btoa(unescape(encodeURIComponent(JSON.stringify({title:doc.title,data:doc.data}))));
    return window.location.origin + window.location.pathname + '#scdshare=' + payload.slice(0,40) + '…';
  } catch(e) { return window.location.href; }
}

function _rdmsCopyDriveLink() {
  const inp = document.getElementById('rdmsDriveLinkInp');
  if (!inp) return;
  navigator.clipboard?.writeText(inp.value).then(() => {
    const btn = inp.nextElementSibling;
    if (btn) { btn.textContent = '\u2713 Copied'; setTimeout(() => btn.textContent = 'Copy', 1800); }
    showToast('Link copied!', 'success');
  }).catch(() => { inp.select(); document.execCommand('copy'); showToast('Link copied!', 'success'); });
}

function _rdmsCopyShareLink() {
  const inp = document.getElementById('rdmsShareLinkInp');
  if (!inp) return;
  navigator.clipboard?.writeText(inp.value).then(() => {
    const btn = inp.nextElementSibling;
    if (btn) { btn.textContent = '✓ Copied'; setTimeout(() => btn.textContent = 'Copy', 1800); }
    showToast('Link copied!', 'success');
  }).catch(() => { inp.select(); document.execCommand('copy'); showToast('Link copied!', 'success'); });
}

async function _recShareAsSCD(id, isLive) {
  recDocMenuClose();
  try {
    let data, title;
    if (isLive) {
      const text = await driveGetContent(id);
      data = JSON.parse(text);
      title = (_liveDocsList.find(d=>d.driveFileId===id)||{}).title||'document';
    } else {
      const db = await openDB();
      const doc = await new Promise((res,rej)=>{
        const tx = db.transaction(STORE,'readonly');
        const req = tx.objectStore(STORE).get(id);
        req.onsuccess=()=>res(req.result);
        req.onerror=e=>rej(e.target.error);
      });
      if (!doc) { showToast('Document not found', 'error'); return; }
      data = JSON.parse(doc.data);
      title = doc.title;
    }
    const blob = new Blob([JSON.stringify(data)], {type:'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = (title||'document').replace(/[^a-z0-9_\-. ]/gi,'_') + '.scd';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    showToast('Exported as SCD', 'success');
  } catch(e) { showToast('Export failed: ' + e.message, 'error'); }
}

/* Details sub-page */
async function _recDocMenuRenderDetails(c) {
  const id = _dmDocId, isLive = _dmDocIsLive;
  let doc, title, modified, created, size, location, parsedData = null;

  try {
    if (isLive) {
      const d = _liveDocsList.find(d=>d.driveFileId===id)||{};
      title = d.title || _dmDocTitle;
      modified = d.modified || Date.now();
      created = d.modified || Date.now();
      size = d.size || 0;
      location = 'Google Drive';
      // Try to get parsed data for specs
      try {
        const text = await driveGetContent(id);
        parsedData = JSON.parse(text);
      } catch(e2) {}
    } else {
      const db = await openDB();
      doc = await new Promise((res,rej)=>{
        const tx = db.transaction(STORE,'readonly');
        const req = tx.objectStore(STORE).get(id);
        req.onsuccess=()=>res(req.result);
        req.onerror=e=>rej(e.target.error);
      });
      title = doc ? doc.title : _dmDocTitle;
      modified = doc ? doc.modified : 0;
      created = doc ? (doc.created || doc.modified) : 0;
      size = doc ? (doc.size || 0) : 0;
      location = 'On this device';
      if (doc && doc.data) {
        try { parsedData = JSON.parse(doc.data); } catch(e2) {}
      }
    }
  } catch(e) { title = _dmDocTitle; modified = 0; created = 0; size = 0; location = 'Unknown'; }

  // Extract settings from parsed data
  const settings = (parsedData && parsedData.settings) || {};
  const pages = (parsedData && parsedData.pages) || [];
  const pageCount = pages.length || 1;
  
  // Compute word count from pages
  let wordCount = 0;
  pages.forEach(html => {
    const div = document.createElement('div'); div.innerHTML = html;
    const txt = div.textContent.trim();
    if (txt) wordCount += txt.split(/\s+/).filter(Boolean).length;
  });

  // Build page previews (all pages in scrollable sequence)
  const previewWrap = document.createElement('div');
  previewWrap.style.cssText = 'border-radius:14px;overflow:hidden;background:var(--rdms-preview-bg,#fff);margin-bottom:10px;';
  previewWrap.classList.add('rdms-group');

  // Header with title
  const previewHeader = document.createElement('div');
  previewHeader.style.cssText = 'padding:12px 16px 10px;';
  previewHeader.innerHTML = `<div style="font-size:16px;font-weight:700;color:var(--rdms-text,#000);font-family:-apple-system,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(title)}</div>`;
  previewWrap.appendChild(previewHeader);

  // Scrollable pages container
  const pagesScroll = document.createElement('div');
  pagesScroll.style.cssText = 'max-height:280px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;padding:0 12px 12px;';
  
  if (pages.length === 0) {
    // Current doc pages if this is the open doc
    const curPages = document.querySelectorAll('#editorArea .page-content');
    if (id === _currentDocId || (isLive && id === _currentDocDriveId)) {
      curPages.forEach((pc, i) => {
        const pageDiv = document.createElement('div');
        pageDiv.style.cssText = 'background:var(--rdms-page-bg,#f8f9ff);border:1px solid rgba(0,0,0,.08);border-radius:8px;overflow:hidden;';
        pageDiv.innerHTML = `<div style="padding:8px 10px;font-size:10px;color:#8E8E93;font-weight:600;border-bottom:1px solid rgba(0,0,0,.05)">Page ${i+1}</div><div style="padding:8px 10px;max-height:100px;overflow:hidden;font-size:9px;line-height:1.4;color:var(--rdms-text,#000);pointer-events:none">${pc.innerHTML.replace(/<img[^>]*>/g,'[image]')}</div>`;
        pagesScroll.appendChild(pageDiv);
      });
    } else {
      const emptyDiv = document.createElement('div');
      emptyDiv.style.cssText = 'text-align:center;padding:20px;font-size:13px;color:#8E8E93;';
      emptyDiv.textContent = 'Open document to preview pages';
      pagesScroll.appendChild(emptyDiv);
    }
  } else {
    pages.forEach((html, i) => {
      const pageDiv = document.createElement('div');
      pageDiv.style.cssText = 'background:var(--rdms-page-bg,#f8f9ff);border:1px solid rgba(0,0,0,.08);border-radius:8px;overflow:hidden;';
      const div = document.createElement('div'); div.innerHTML = html;
      const text = div.textContent.trim().slice(0,200) + (div.textContent.trim().length > 200 ? '…' : '');
      pageDiv.innerHTML = `<div style="padding:6px 10px;font-size:10px;color:#8E8E93;font-weight:600;border-bottom:1px solid rgba(0,0,0,.05)">Page ${i+1}</div><div style="padding:8px 10px;max-height:80px;overflow:hidden;font-size:10px;line-height:1.5;color:var(--rdms-text-sec,#333)">${escHtml(text) || '<span style="color:#C7C7CC;font-style:italic">Empty page</span>'}</div>`;
      pagesScroll.appendChild(pageDiv);
    });
  }
  previewWrap.appendChild(pagesScroll);
  c.appendChild(previewWrap);

  // Main specs
  const mainSpecs = document.createElement('div');
  mainSpecs.className = 'rdms-group';
  const specRows = [
    ['calendar_today','Last Modified', formatDate(modified)],
    ['add_circle','Date Created', formatDate(created)],
    ['folder','Location', location],
    ['data_object','Size', formatSize(size)],
    ['description','Pages', String(pageCount)],
    ['spellcheck','Words', String(wordCount)],
  ];
  specRows.forEach(([icon, key, val], i) => {
    const row = document.createElement('div');
    row.className = 'rdms-detail-row';
    row.innerHTML = `<span class="rdms-detail-key" style="display:flex;align-items:center;gap:6px"><span class="material-symbols-outlined" style="font-size:14px">${icon}</span>${key}</span><span class="rdms-detail-val">${escHtml(val)}</span>`;
    if (i === specRows.length - 1) row.style.borderBottom = 'none';
    mainSpecs.appendChild(row);
  });
  c.appendChild(mainSpecs);

  // Specific specs
  const specDetails = document.createElement('div');
  specDetails.className = 'rdms-group';
  
  const bgType = settings.bgType || 'solid';
  const bgColor = settings.bgColor || '#ffffff';
  const lineSpacing = settings.spacing || '1.5';
  const wordSpacing = settings.wordSpacing || 0;
  const watermarkText = settings.watermark || '';
  const margin = settings.margin || 2;
  const marginTop = settings.marginTop || margin;
  const marginBottom = settings.marginBottom || margin;
  const marginLeft = settings.marginLeft || margin;
  const marginRight = settings.marginRight || margin;
  const pageSize = pgSummaryText();
  const pnEnabled = settings.pnEnabled ? 'Yes' : 'No';
  const font = settings.font || 'Default';
  
  const specDetailRows = [
    ['palette', 'Page Background', bgType === 'gradient' ? 'Gradient' : `Solid (${bgColor})`],
    ['format_line_spacing', 'Line Spacing', `${lineSpacing}×`],
    ['space_bar', 'Word Spacing', `${wordSpacing}px`],
    ['waterfall_chart', 'Watermark', watermarkText || 'None'],
    ['straighten', 'Page Size', pageSize],
    ['margin', 'Margins', `T:${marginTop}cm B:${marginBottom}cm L:${marginLeft}cm R:${marginRight}cm`],
    ['tag', 'Page Numbering', pnEnabled],
    ['text_fields', 'Document Font', font],
  ];
  specDetailRows.forEach(([icon, key, val], i) => {
    const row = document.createElement('div');
    row.className = 'rdms-detail-row';
    row.innerHTML = `<span class="rdms-detail-key" style="display:flex;align-items:center;gap:6px"><span class="material-symbols-outlined" style="font-size:14px">${icon}</span>${key}</span><span class="rdms-detail-val">${escHtml(String(val))}</span>`;
    if (i === specDetailRows.length - 1) row.style.borderBottom = 'none';
    specDetails.appendChild(row);
  });
  c.appendChild(specDetails);

  // CSS variables for dark mode support in preview
  const styleEl = document.createElement('style');
  styleEl.textContent = `
    body.dark .rdms-preview-bg { --rdms-preview-bg:#1C1C1E; --rdms-page-bg:#2C2C2E; --rdms-text:#fff; --rdms-text-sec:#bbb; }
  `;
  if (!document.querySelector('style[data-rdms-details]')) {
    styleEl.setAttribute('data-rdms-details','1');
    document.head.appendChild(styleEl);
  }
}

/* Move to Device sub-page */
function _recDocMenuRenderMoveToDevice(c, id) {
  const docEntry = _liveDocsList.find(d => d.driveFileId === id);
  const docTitle = docEntry ? docEntry.title : _dmDocTitle;

  const g = document.createElement('div');
  g.className = 'rdms-group';

  const infoRow = document.createElement('div');
  infoRow.style.cssText = 'padding:16px;font-size:14px;color:var(--rdms-text-sec,#3C3C43);line-height:1.5;font-family:-apple-system,sans-serif;border-bottom:1px solid rgba(0,0,0,.06);';
  infoRow.innerHTML = `<div style="font-weight:600;color:var(--rdms-text,#000);margin-bottom:4px;font-size:15px">Move to Device?</div><div>"<strong>${escHtml(docTitle)}</strong>" will be saved locally and removed from Google Drive. This cannot be undone.</div>`;
  g.appendChild(infoRow);

  const moveRow = document.createElement('div');
  moveRow.className = 'rdms-row';
  moveRow.style.color = 'hsl(calc(3.2 * var(--sc-hk,1) + var(--sc-rb,0)) calc(100.0% * var(--sc-rs,1)) calc(59.4% + var(--sc-rl,0%)))';
  moveRow.style.borderBottom = 'none';
  moveRow.innerHTML = `
    <div class="rdms-row-icon" style="background:hsl(calc(3.2 * var(--sc-hk,1) + var(--sc-rb,0)) calc(100.0% * var(--sc-rs,1)) calc(59.4% + var(--sc-rl,0%)) / .1)"><span class="material-symbols-outlined" style="color:hsl(calc(3.2 * var(--sc-hk,1) + var(--sc-rb,0)) calc(100.0% * var(--sc-rs,1)) calc(59.4% + var(--sc-rl,0%)))">drive_file_move</span></div>
    <div class="rdms-row-label" style="font-weight:700">Move to Device</div>
  `;
  moveRow.addEventListener('click', async () => {
    recDocMenuClose();
    await moveDocToLocal(id);
  });
  g.appendChild(moveRow);
  c.appendChild(g);

  const cancelG = document.createElement('div');
  cancelG.className = 'rdms-group';
  const cancelRow = document.createElement('div');
  cancelRow.className = 'rdms-row';
  cancelRow.style.borderBottom = 'none';
  cancelRow.innerHTML = '<div class="rdms-row-label" style="font-weight:600;text-align:center;color:var(--ui-link)">Cancel</div>';
  cancelRow.addEventListener('click', () => recDocMenuBack());
  cancelG.appendChild(cancelRow);
  c.appendChild(cancelG);
}

/* Delete from Drive sub-page */
function _recDocMenuRenderDeleteFromDrive(c, id, docTitle) {
  const g = document.createElement('div');
  g.className = 'rdms-group';

  const infoRow = document.createElement('div');
  infoRow.style.cssText = 'padding:16px;font-size:14px;color:var(--rdms-text-sec,#3C3C43);line-height:1.5;font-family:-apple-system,sans-serif;border-bottom:1px solid rgba(0,0,0,.06);';
  infoRow.innerHTML = `<div style="font-weight:600;color:var(--rdms-text,#000);margin-bottom:4px;font-size:15px">Delete from Drive?</div><div>"<strong>${escHtml(docTitle)}</strong>" will be permanently deleted from Google Drive. This cannot be undone.</div>`;
  g.appendChild(infoRow);

  const delRow = document.createElement('div');
  delRow.className = 'rdms-row danger';
  delRow.style.borderBottom = 'none';
  delRow.innerHTML = `
    <div class="rdms-row-icon"><span class="material-symbols-outlined">delete_forever</span></div>
    <div class="rdms-row-label" style="font-weight:700">Delete Permanently</div>
  `;
  delRow.addEventListener('click', async () => {
    recDocMenuClose();
    await driveUnliveDoc(id, true);
    showToast('Deleted from Drive', 'info');
    recRender();
  });
  g.appendChild(delRow);
  c.appendChild(g);

  const cancelG = document.createElement('div');
  cancelG.className = 'rdms-group';
  const cancelRow = document.createElement('div');
  cancelRow.className = 'rdms-row';
  cancelRow.style.borderBottom = 'none';
  cancelRow.innerHTML = '<div class="rdms-row-label" style="font-weight:600;text-align:center;color:var(--ui-link)">Cancel</div>';
  cancelRow.addEventListener('click', () => recDocMenuBack());
  cancelG.appendChild(cancelRow);
  c.appendChild(cancelG);
}

/* Rename sub-page (for Drive docs) */
function _recDocMenuRenderRename(c) {
  const id = _dmDocId;
  const isLive = _dmDocIsLive;
  const currentTitle = _dmDocTitle;

  const wrap = document.createElement('div');
  wrap.className = 'rdms-group';
  wrap.style.padding = '16px';

  const label = document.createElement('div');
  label.style.cssText = 'font-size:12px;color:#8E8E93;margin-bottom:8px;font-family:-apple-system,sans-serif;';
  label.textContent = 'New document name:';
  wrap.appendChild(label);

  const inp = document.createElement('input');
  inp.type = 'text';
  inp.value = currentTitle;
  inp.style.cssText = 'width:100%;padding:12px 14px;border:1.5px solid var(--ui-link);border-radius:10px;font-size:16px;font-weight:600;outline:none;background:transparent;color:inherit;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",sans-serif;box-sizing:border-box;';
  inp.placeholder = 'Document name';
  wrap.appendChild(inp);

  c.appendChild(wrap);

  // Action buttons
  const btnGroup = document.createElement('div');
  btnGroup.className = 'rdms-group';
  btnGroup.style.cssText = 'margin-top:0;';

  const saveRow = document.createElement('div');
  saveRow.className = 'rdms-row';
  saveRow.style.color = 'var(--ui-link)';
  saveRow.style.borderBottom = 'none';
  saveRow.innerHTML = '<div class="rdms-row-label" style="font-weight:700;font-size:16px">Save</div>';
  saveRow.addEventListener('click', async () => {
    const newName = inp.value.trim();
    if (!newName) { showToast('Name cannot be empty', 'error'); return; }
    if (newName === currentTitle) { recDocMenuClose(); return; }
    try {
      if (isLive) {
        // Rename on Drive
        const token = await refreshAccessToken();
        const res = await fetch('https://www.googleapis.com/drive/v3/files/' + id + '?fields=id,name', {
          method: 'PATCH',
          headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: newName + '.scd' })
        });
        if (!res.ok) throw new Error('Drive rename failed: ' + res.status);
        // Update local cache
        const entry = _liveDocsList.find(d => d.driveFileId === id);
        if (entry) entry.title = newName;
        const idx = getLiveIndex();
        if (idx[id]) idx[id].title = newName;
        saveLiveIndex(idx);
        // Update editor title if this doc is open
        if (_currentDocIsLive && _currentDocDriveId === id) {
          document.getElementById('docTitle').value = newName;
        }
        _dmDocTitle = newName;
        showToast('Renamed on Drive', 'success');
      } else {
        // Rename local
        const db = await openDB();
        await new Promise((res2,rej2)=>{
          const tx = db.transaction(STORE,'readwrite');
          const req = tx.objectStore(STORE).get(id);
          req.onsuccess = () => {
            const doc = req.result;
            if (doc) { doc.title = newName; doc.modified = Date.now(); tx.objectStore(STORE).put(doc); }
          };
          tx.oncomplete = res2; tx.onerror = e => rej2(e.target.error);
        });
        if (_currentDocId === id) document.getElementById('docTitle').value = newName;
        _dmDocTitle = newName;
        showToast('Document renamed', 'success');
      }
      recDocMenuClose();
      recRender();
    } catch(e) { showToast('Rename failed: ' + e.message, 'error'); }
  });
  btnGroup.appendChild(saveRow);
  c.appendChild(btnGroup);

  // Focus and select all
  setTimeout(() => { inp.focus(); inp.select(); }, 100);
}

/* Copy Link sub-page */
async function _recDocMenuRenderCopyLink(c) {
  const id = _dmDocId, isLive = _dmDocIsLive;

  // Generate template link (encodes doc content as hash)
  let templateLink = window.location.origin + window.location.pathname;
  try {
    let data;
    if (isLive) {
      const text = await driveGetContent(id);
      data = JSON.parse(text);
    } else {
      const db = await openDB();
      const doc = await new Promise((res,rej)=>{
        const tx = db.transaction(STORE,'readonly');
        const req = tx.objectStore(STORE).get(id);
        req.onsuccess=()=>res(req.result);
        req.onerror=e=>rej(e.target.error);
      });
      if (doc && doc.data) data = JSON.parse(doc.data);
    }
    if (data) {
      const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(data))));
      templateLink = window.location.origin + window.location.pathname + '#TMP=' + encoded;
    }
  } catch(e) {}

  const box = document.createElement('div');
  box.className = 'rdms-share-link-box';
  box.innerHTML = `
    <input class="rdms-share-link-input" id="rdmsCopyLinkInp" readonly value="${escHtml(templateLink)}" onclick="this.select()"/>
    <button class="rdms-share-copy-btn" onclick="_rdmsDoCopyLink()">Copy</button>
  `;
  c.appendChild(box);

  const note = document.createElement('div');
  note.style.cssText = 'font-size:12px;color:#8E8E93;text-align:center;padding:4px 8px 12px;font-family:-apple-system,sans-serif;';
  note.textContent = 'Raw link \u2014 opens the document in any browser.';
  c.appendChild(note);

  // Auto-copy on show
  setTimeout(() => {
    navigator.clipboard?.writeText(templateLink).then(() => {
      showToast('Raw link copied!', 'success');
    }).catch(()=>{});
  }, 300);
}

function _rdmsDoCopyLink() {
  const inp = document.getElementById('rdmsCopyLinkInp');
  if (!inp) return;
  navigator.clipboard?.writeText(inp.value).then(() => {
    const btn = inp.nextElementSibling;
    if (btn) { btn.textContent = '✓ Copied'; setTimeout(() => btn.textContent = 'Copy', 1800); }
    showToast('Link copied!', 'success');
  }).catch(() => { inp.select(); document.execCommand('copy'); showToast('Copied!', 'success'); });
}

/* Download sub-page */
function _recDocMenuRenderDownload(c) {
  const id = _dmDocId, isLive = _dmDocIsLive;

  const formats = [
    { fmt:'pdf', icon:'fmt_pdf', label:'PDF', sub:'Best for sharing' },
    { fmt:'scd', icon:'fmt_scd', label:'SCD', sub:'Re-editable' },
    { fmt:'docx', icon:'fmt_docx', label:'DOCX', sub:'Word-compatible' },
    { fmt:'txt', icon:'fmt_txt', label:'TXT', sub:'Plain text' },
    { fmt:'jpg', icon:'fmt_jpg', label:'JPG', sub:'Images per page' },
  ];

  const grid = document.createElement('div');
  grid.className = 'rdms-dl-grid';
  formats.forEach(f => {
    const btn = document.createElement('button');
    btn.className = 'rdms-dl-btn';
    btn.innerHTML = `<span class="material-symbols-outlined">${f.icon}</span><span class="rdms-dl-label">${f.label}</span><span class="rdms-dl-sub">${f.sub}</span>`;
    btn.addEventListener('click', async () => {
      recDocMenuClose();
      await _recDownloadDocAs(id, isLive, f.fmt);
    });
    grid.appendChild(btn);
  });
  c.appendChild(grid);

  // Export options link
  const optsLink = document.createElement('div');
  optsLink.className = 'rdms-group';
  const optsRow = _rdmsRow('tune', 'Advanced Export Options', 'Customize output quality & settings', false, true, async () => {
    recDocMenuClose();
    // Open doc first if needed, then open export modal
    if (id !== _currentDocId) {
      if (isLive) await recOpenLiveDoc(id);
      else await recOpenDoc(id);
      setTimeout(() => openExportModal(), 400);
    } else { openExportModal(); }
  });
  optsLink.appendChild(optsRow);
  c.appendChild(optsLink);
}

async function _recDownloadDocAs(id, isLive, fmt) {
  try {
    let data, title;
    if (isLive) {
      const text = await driveGetContent(id);
      data = JSON.parse(text);
      title = (_liveDocsList.find(d=>d.driveFileId===id)||{}).title||'document';
    } else {
      const db = await openDB();
      const doc = await new Promise((res,rej)=>{
        const tx = db.transaction(STORE,'readonly');
        const req = tx.objectStore(STORE).get(id);
        req.onsuccess=()=>res(req.result);
        req.onerror=e=>rej(e.target.error);
      });
      if (!doc) { showToast('Document not found', 'error'); return; }
      data = JSON.parse(doc.data);
      title = doc.title || 'document';
    }

    const safeTitle = (title||'document').replace(/[^a-z0-9_\-. ]/gi,'_');

    if (fmt === 'scd') {
      dlBlob(new Blob([JSON.stringify(data)],{type:'application/json'}), safeTitle + '.scd');
      showToast('Exported as SCD', 'success');
    } else if (fmt === 'txt') {
      const text = (data.pages||[]).map(h=>{const d=document.createElement('div');d.innerHTML=h;return d.textContent;}).join('\n\n---\n\n');
      dlBlob(new Blob([text],{type:'text/plain'}), safeTitle + '.txt');
      showToast('Exported as TXT', 'success');
    } else {
      // For PDF, DOCX, JPG — need to load the doc first, then export
      if (id !== _currentDocId) {
        showToast('Opening document for export…', 'info');
        if (isLive) await recOpenLiveDoc(id);
        else await recOpenDoc(id);
        setTimeout(() => {
          if (fmt === 'pdf') doExport('pdf');
          else if (fmt === 'docx') doExport('docx');
          else if (fmt === 'jpg') doExport('jpg');
        }, 500);
      } else {
        if (fmt === 'pdf') doExport('pdf');
        else if (fmt === 'docx') doExport('docx');
        else if (fmt === 'jpg') doExport('jpg');
      }
    }
  } catch(e) { showToast('Export failed: ' + e.message, 'error'); }
}

/* Duplicate doc */
async function _recDuplicateDoc(id) {
  try {
    const db = await openDB();
    const doc = await new Promise((res,rej)=>{
      const tx = db.transaction(STORE,'readonly');
      const req = tx.objectStore(STORE).get(id);
      req.onsuccess=()=>res(req.result);
      req.onerror=e=>rej(e.target.error);
    });
    if (!doc) { showToast('Document not found', 'error'); return; }
    const newId = genId();
    const newTitle = await makeUniqueTitle((doc.title || 'Untitled Document') + ' Copy', newId);
    const now = Date.now();
    await new Promise((res,rej)=>{
      const tx = db.transaction(STORE,'readwrite');
      const req = tx.objectStore(STORE).put({
        id: newId, title: newTitle, data: doc.data,
        modified: now, created: now, size: doc.size || 0,
        lastOpened: 0,
      });
      req.onsuccess = () => res();
      req.onerror = e => rej(e.target.error);
    });
    recRender();
    showToast('"' + newTitle + '" created', 'success');
  } catch(e) { showToast('Duplicate failed: ' + e.message, 'error'); }
}

/* Drag-to-dismiss for the bottom sheet */
function _dmInitDrag() {
  const handle = document.getElementById('recDocMenuHandle');
  const sheet = document.getElementById('recDocMenuSheet');
  if (!handle || !sheet) return;

  function onStart(e) {
    _dmDragging = true;
    _dmDragStartY = e.touches ? e.touches[0].clientY : e.clientY;
    _dmDragCurY = 0;
    _dmSheetH = sheet.getBoundingClientRect().height;
    sheet.style.transition = 'none';
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onEnd);
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd);
  }
  function onMove(e) {
    if (!_dmDragging) return;
    const y = e.touches ? e.touches[0].clientY : e.clientY;
    _dmDragCurY = Math.max(0, y - _dmDragStartY);
    sheet.style.transform = `translateY(${_dmDragCurY}px)`;
    // Expand upward if dragging negative (pull-up)
    if (e.touches) e.preventDefault();
  }
  function onEnd() {
    _dmDragging = false;
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onEnd);
    document.removeEventListener('touchmove', onMove);
    document.removeEventListener('touchend', onEnd);
    sheet.style.transition = '';
    if (_dmDragCurY > _dmSheetH * 0.35) {
      recDocMenuClose();
    } else {
      sheet.style.transform = 'translateY(0)';
    }
  }
  handle.addEventListener('mousedown', onStart);
  handle.addEventListener('touchstart', onStart, { passive: true });
}

/* ── Legacy compat ── */
function recDropAction(action) {
  // Kept for any residual calls — route through new system
  const id = _dmDocId;
  if (!id) return;
  document.getElementById('recCardDropdown').classList.remove('open');
  if (action==='delete') { recConfirmDelete(id); }
  else if (action==='rename') { recStartRename(id); }
  else if (action==='pin') { recTogglePin(id, _dmDocTitle); }
}
/* Sync a specific live doc (re-fetch from Drive) */
async function driveSyncLiveDoc(driveFileId) {
  showToast('Fetching latest from Drive…', 'info');
  try {
    const text = await driveGetContent(driveFileId);
    const data = JSON.parse(text);
    if (_currentDocIsLive && _currentDocDriveId === driveFileId) {
      loadData(data);
      showToast('Document updated from Drive', 'success');
    } else { showToast('Synced', 'success'); }
  } catch(e) { showToast('Sync failed: ' + e.message, 'error'); }
}



/* ── Init ── */
document.addEventListener('DOMContentLoaded', () => { authInitFromCookie(); });
authInitFromCookie();

/* ── Import: Upload / URL / Google Drive sources ── */
(function(){
  var $=function(i){return document.getElementById(i);};
  var driveLoaded=false;
  window.impSrcTab=function(name,silent){
    document.querySelectorAll('#impSrcSeg .scf-seg-btn').forEach(function(b){b.classList.toggle('on',b.dataset.src===name);});
    document.querySelectorAll('#impSrcWrap .scf-pane').forEach(function(p){p.classList.toggle('on',p.dataset.pane===name);});
    if(name==='drive'&&!silent)impLoadDrive();
    if(name==='url'&&!silent)setTimeout(function(){$('impUrlInput').focus();},60);
  };
  function err(msg){var st=$('importStatus');st.style.color='hsl(0 65% 50%)';st.textContent=msg;}
  function feed(blob,name){
    var st=$('importStatus');st.textContent='';
    if(!/\.(scd|uscd)$/i.test(name))name+='.scd';
    handleImport(new File([blob],name,{type:blob.type||'application/octet-stream'}));
  }
  window.impFetchUrl=async function(){
    var inp=$('impUrlInput'),stat=$('impUrlStatus'),go=$('impUrlGo');
    var url=(inp.value||'').trim();
    if(!url){stat.textContent='Paste a link first.';return;}
    if(!/^https?:\/\//i.test(url))url='https://'+url;
    var m=url.match(/^https?:\/\/github\.com\/([^\/]+)\/([^\/]+)\/blob\/(.+)$/i);
    if(m)url='https://raw.githubusercontent.com/'+m[1]+'/'+m[2]+'/'+m[3];
    go.disabled=true;stat.textContent='Downloading…';
    try{
      var r=await fetch(url);
      if(!r.ok)throw new Error('HTTP '+r.status);
      var blob=await r.blob();
      var name=decodeURIComponent((url.split('?')[0].split('#')[0].split('/').pop())||'imported');
      stat.textContent='Paste a direct link to a Sugarcane document file.';
      feed(blob,name);
    }catch(e){
      stat.textContent='Could not download that link (it may block cross-site access).';
    }
    go.disabled=false;
  };
  window.impLoadDrive=async function(force){
    if(driveLoaded&&!force)return;
    var list=$('impDriveList'),st=$('impDriveStatus');
    st.textContent='Loading your Drive documents…';list.innerHTML='';
    try{
      var q="(name contains '.scd' or name contains '.uscd') and trashed=false";
      var r=await driveRequest('files?q='+encodeURIComponent(q)+'&fields='+encodeURIComponent('files(id,name)')+'&pageSize=60&orderBy='+encodeURIComponent('modifiedTime desc'));
      var files=((await r.json()).files||[]).filter(function(f){return /\.(scd|uscd)$/i.test(f.name);});
      driveLoaded=true;
      if(!files.length){st.textContent='No documents yet. Tap Browse Drive to pick one.';return;}
      st.textContent=files.length+' documents — tap one to import it.';
      files.forEach(function(f){
        var b=document.createElement('button');b.type='button';b.className='scf-btn wide';b.style.justifyContent='flex-start';
        var ic=document.createElement('span');ic.className='material-symbols-outlined';ic.textContent='description';
        b.appendChild(ic);b.appendChild(document.createTextNode(f.name));
        b.onclick=function(){impImportDriveFile(f);};
        list.appendChild(b);
      });
    }catch(e){st.textContent='Could not load Drive documents.';}
  };
  async function impImportDriveFile(f){
    var st=$('impDriveStatus');
    st.textContent='Downloading '+f.name+'…';
    try{
      var r=await driveRequest('files/'+encodeURIComponent(f.id)+'?alt=media');
      var blob=await r.blob();
      st.textContent='';
      feed(blob,f.name);
    }catch(e){st.textContent='Could not download that file.';}
  }
  window.impOpenDrivePicker=async function(){
    var st=$('impDriveStatus');
    try{
      await _loadPicker();
      var token=await _getToken();
      var view=new google.picker.DocsView().setIncludeFolders(true);
      new google.picker.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(GOOGLE_API_KEY)
        .setAppId(GOOGLE_CLIENT_ID.split('-')[0]).setOrigin(window.location.protocol+'//'+window.location.host)
        .setCallback(function(d){
          if(d.action!==google.picker.Action.PICKED)return;
          var f=d.docs[0];driveLoaded=false;impImportDriveFile({id:f.id,name:f.name});
        }).build().setVisible(true);
    }catch(e){st.textContent='Could not open the Drive picker.';showToast('Could not open the Drive picker','error');}
  };
  var _open=window.openImportModal;
  window.openImportModal=function(){
    var r=_open.apply(this,arguments);
    var dt=$('impSrcDriveTab');if(dt)dt.style.display=(typeof _googleUser!=='undefined'&&_googleUser)?'':'none';
    driveLoaded=false;var u=$('impUrlInput');if(u)u.value='';
    impSrcTab('upload',true);
    return r;
  };
  /* hide the source switcher whenever the importer swaps to its choice/progress panels */
  var dz=$('importDZ');
  if(dz)new MutationObserver(function(){$('impSrcWrap').style.display=dz.style.display==='none'?'none':'';}).observe(dz,{attributes:true,attributeFilter:['style']});
})();

/* ── Promotional Toasts: the trigger-word list is downloaded (a plain GET of a static file) and matched
   locally while typing. Nothing typed ever leaves the device. Off = the file is never requested.
   The last downloaded list is kept on-device (and by the service worker) so toasts also work offline;
   it is refreshed whenever a connection is available. ── */
(function(){
  var URL_='https://mahi902.github.io/Oryn/data/text/spterm.txt', KEY='sc_promo_toasts', SKEY='sc_promo_terms';
  var entries=[], fresh=false, loading=false, lastShown=0;
  var BOUND=/[\s.,;:!?()\[\]{}"'“”‘’\-–—\/\\]/, WORD=/[\p{L}\p{N}]/u;
  function enabled(){ try{ return localStorage.getItem(KEY)!=='0'; }catch(e){ return true; } }
  function parse(txt){
    var out=[];
    String(txt||'').split(/\r?\n/).forEach(function(line){
      line=line.trim(); if(!line||line[0]==='#')return;
      var a=line.indexOf(':'); if(a<1)return; var b=line.indexOf(':',a+1); if(b<0)return;
      var terms=line.slice(0,a).split(',').map(function(x){return x.trim().toLowerCase();}).filter(Boolean);
      var chance=parseFloat(line.slice(a+1,b)); if(!(chance>0))return;
      var raw=line.slice(b+1).trim(), msgs=(raw.indexOf('|')>=0?raw.split('|'):raw.split(',')).map(function(x){return x.trim();}).filter(Boolean);
      if(terms.length&&msgs.length)out.push({terms:terms,chance:Math.min(100,chance),msgs:msgs});
    });
    return out;
  }
  function load(){
    if(fresh||loading||!enabled())return;
    var saved=null; try{ saved=localStorage.getItem(SKEY); }catch(e){}
    if(saved&&!entries.length){ entries=parse(saved); }            // use the stored list straight away (works offline)
    if(!navigator.onLine&&entries.length)return;                   // offline with a list in hand: nothing to fetch
    loading=true;
    fetch(URL_,{cache:'no-cache'}).then(function(r){ if(!r.ok)throw 0; return r.text(); })
      .then(function(t){
        if(!enabled())return;
        var e=parse(t); if(!e.length)return;
        entries=e; fresh=true;
        try{ localStorage.setItem(SKEY,t); }catch(x){}
      })
      .catch(function(){}).then(function(){ loading=false; });
  }
  function has(text,term,endOnly){
    var from=0,i;
    while((i=text.indexOf(term,from))>=0){
      var end=i+term.length, okL=i===0||!WORD.test(text[i-1]), okR=end>=text.length||!WORD.test(text[end]);
      if(okL&&okR&&(!endOnly||end===text.length))return true;
      from=i+1;
    }
    return false;
  }
  function tail(n){
    var sel=window.getSelection(); if(!sel||!sel.rangeCount)return '';
    var r=sel.getRangeAt(0), node=r.startContainer, el=node.nodeType===1?node:node.parentElement; if(!el)return '';
    var blk=el.closest('p,div,li,h1,h2,h3,h4,h5,h6,td,th,blockquote,pre,[contenteditable]'); if(!blk)return '';
    try{ var pr=document.createRange(); pr.selectNodeContents(blk); pr.setEnd(r.startContainer,r.startOffset); return pr.toString().slice(-n); }catch(e){ return ''; }
  }
  function onInput(e){
    if(!entries.length||!enabled())return;
    var t=e.target; if(!t||!t.closest||!t.closest('#editorArea'))return;
    var d=e.data, it=e.inputType||'', text, endOnly;
    if(d&&d.length===1&&!BOUND.test(d))return;
    if(d&&d.length>1){ text=d.toLowerCase(); endOnly=false; }
    else if(/paste|drop/i.test(it)){ text=tail(400).toLowerCase(); endOnly=false; }
    else { text=tail(160).toLowerCase().replace(/[\s.,;:!?)\]}"'”’]+$/,''); endOnly=true; }
    if(!text)return;
    for(var i=0;i<entries.length;i++){
      var en=entries[i];
      for(var j=0;j<en.terms.length;j++){
        if(!has(text,en.terms[j],endOnly))continue;
        var now=Date.now();
        if(now-lastShown<5000)return;
        if(Math.random()*100<en.chance){
          lastShown=now;
          var m=en.msgs[Math.floor(Math.random()*en.msgs.length)];
          try{ showToast(m,'info',Math.max(3300,Math.min(12000,m.length*70))); }catch(x){}
        }
        return;
      }
    }
  }
  function init(){
    var cb=document.getElementById('awPromoToasts');
    if(cb){
      cb.checked=enabled();
      cb.addEventListener('change',function(){
        try{ localStorage.setItem(KEY,cb.checked?'1':'0'); }catch(e){}
        if(cb.checked)load(); else { entries=[]; fresh=false; try{ localStorage.removeItem(SKEY); }catch(e){} }
      });
    }
    document.addEventListener('input',onInput,true);
    window.addEventListener('online',load);
    load();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init); else init();
})();

/* ── Offline Compatibility Mode ── */
(function(){
  var css=document.createElement('style');
  css.textContent='#scOfflineMsg{position:fixed;left:50%;bottom:22px;transform:translate(-50%,30px);opacity:0;pointer-events:none;z-index:2147483000;padding:11px 20px;border-radius:12px;color:#fff;font:600 14px/1.3 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.3);transition:.3s;max-width:90vw;text-align:center}#scOfflineMsg.show{opacity:1;transform:translate(-50%,0)}#scOfflineMsg.off{background:#b45309}#scOfflineMsg.on{background:#15803d}'
  +'body.sc-offline #imgSrcSeg [data-src="url"],body.sc-offline #imgSrcSeg [data-src="web"],body.sc-offline [onclick*="bnrStart(\'link\')"],body.sc-offline #fcUrlInp,body.sc-offline #fcUrlInp+.fc-url-btn,body.sc-offline #fcFancyUrlInp,body.sc-offline #fcFancyUrlBtn,body.sc-offline #recTabLive,body.sc-offline #recDropLiveItem,body.sc-offline #tbMagicBtn,body.sc-offline #mgStartBtn,body.sc-offline #tbDictateBtn,body.sc-offline #sdStartBtn,body.sc-offline #collabDropdown,body.sc-offline #collabChevron,body.sc-offline #imgSrcDriveTab,body.sc-offline #impSrcDriveTab,body.sc-offline #impSrcUrlTab,body.sc-offline .drive-backup-btn,body.sc-offline [onclick*="openTranslateModal"],body.sc-offline [onclick*="openCollabLanding"],body.sc-offline [onclick*="makeDocLive"]{opacity:.35!important;pointer-events:none!important;filter:grayscale(1)}';
  document.head.appendChild(css);
  function say(txt){try{showToast(txt,'info');}catch(e){}}
  var NOOP=function(name){return function(){say('Not available in Offline Compatibility Mode','off');};};
  var orig={};
  ['imgFetchUrl','craftBanner','loadFcCustomUrl','loadFcFancyCustomUrl','impFetchUrl','openCollabLandingScreen','collabLandingCreate','collabLandingJoin','openTranslateModal','doTranslateDocument','makeDocLive'].forEach(function(n){
    if(typeof window[n]!=='function')return;orig[n]=window[n];
    window[n]=function(){if(!navigator.onLine){say('Not available in Offline Compatibility Mode','off');return;}return orig[n].apply(this,arguments);};
  });
  if(typeof window.recSwitchTab==='function'){var rst=window.recSwitchTab;window.recSwitchTab=function(tab){if(!navigator.onLine&&tab==='live'){say('Drive documents are unavailable offline','off');return;}return rst.apply(this,arguments);};}
  [['SCMagic',['start','toggle']],['SCDictate',['start','toggle']]].forEach(function(p){
    var o=window[p[0]];if(!o)return;
    p[1].forEach(function(m){var f=o[m];if(typeof f!=='function')return;o[m]=function(){if(!navigator.onLine){say('Not available in Offline Compatibility Mode','off');return;}return f.apply(this,arguments);};});
  });
  document.addEventListener('click',function(e){
    if(navigator.onLine)return;
    var b=e.target.closest&&e.target.closest('#tbMagicBtn,#mgStartBtn,#tbDictateBtn,#sdStartBtn');
    if(b){e.stopImmediatePropagation();e.preventDefault();say('Not available in Offline Compatibility Mode','off');}
  },true);
  function goOffline(){
    document.body.classList.add('sc-offline');
    try{if(window.SCMagic&&SCMagic.isActive())SCMagic.stop();}catch(e){}
    try{if(window.SCDictate&&SCDictate.isActive())SCDictate.stop();}catch(e){}
    try{if(typeof _recActiveTab!=='undefined'&&_recActiveTab==='live'&&orig.recSwitchTab!==0)rst('local');}catch(e){}
    say('Offline Compatibility Mode enabled','off');
  }
  function goOnline(){
    document.body.classList.remove('sc-offline');
    say('Back online');
  }
  window.addEventListener('offline',goOffline);
  window.addEventListener('online',goOnline);
  if(!navigator.onLine)goOffline();
})();
