'use strict';
/* ═══════════════════════════════════════════════════════
   LAZY PAGES — the super optimizer
   • Browser-native render culling (content-visibility:auto) on every
     page: off-screen pages cost ~nothing to style/layout/paint, yet stay
     in the DOM so find, save, export, collab and undo all keep working.
   • Rulers are built only for pages near the viewport (IntersectionObserver)
   • Pages-panel thumbnails are cloned only when scrolled into view
   • Page indicator uses O(1) math instead of measuring every page
   • Word count is deferred to idle time
   • Auto-enabled once a document passes LAZY.threshold pages
═══════════════════════════════════════════════════════ */
var LAZY = {
  enabled: false,
  manual: false,          // user flipped the switch themselves
  threshold: 50,
  rulerIO: null,
  panelIO: null,
  _checkT: null, _wcT: null, _wcNow: false, _pageH: 0,
  _sig: '', bg: false, pinned: false, viewIO: null, keepIO: null, near: new Set(), keep: new Set(), _trimT: 0, _viewReady: false,
  total: 0, pend: 0, totalBytes: 0, pendBytes: 0, queue: [], _qi: 0, _gen: 0, _pumping: false, _stT: 0,
  _lockSrcs: null, _globalLock: false,
  pageCount() {
    const a = document.getElementById('editorArea');
    return a ? a.querySelectorAll(':scope > .page-outer').length || a.querySelectorAll('.page').length : 0;
  },
  isOn() { return !!LAZY.enabled; },
};

function _lazyStatus(auto) {
  clearTimeout(LAZY._stT); LAZY._stT = 0;
  const el = document.getElementById('lazyPagesStatus');
  const card = document.getElementById('lzCard');
  if (!el) return;
  const n = LAZY.pageCount();
  const mb = b => (b / 1048576).toFixed(b < 10485760 ? 1 : 0);
  if (LAZY.enabled && card) {
    const pend = Math.min(LAZY.pend, n), loaded = n - pend;
    const tb = LAZY.totalBytes, lb = Math.max(0, tb - LAZY.pendBytes);
    el.style.display = 'none'; card.classList.add('on');
    const $ = id => document.getElementById(id);
    $('lzNum').textContent = loaded.toLocaleString();
    $('lzTot').textContent = n.toLocaleString();
    $('lzPct').textContent = (n ? Math.round(loaded / n * 100) : 100) + '%';
    $('lzSub').textContent = LAZY.pinned ? 'all pages pinned for export/find' : (auto ? 'auto-enabled · loads as you scroll' : 'loads as you scroll');
    $('lzNear').textContent = LAZY.near.size.toLocaleString();
    $('lzMB').textContent = tb ? mb(lb) + ' / ' + mb(tb) : '0';
    const btn = $('lzBtn');
    btn.hidden = !(pend || LAZY.pinned);
    btn.textContent = LAZY.pinned ? 'Unload far' : 'Load all';
    _lazyDrawMap();
  } else {
    el.style.display = ''; if (card) card.classList.remove('on');
    el.textContent = 'Only loads pages near your viewport. Auto-on above ' + LAZY.threshold + ' pages.';
  }
}
function _lazyCardBtn() { if (LAZY.pinned) lazyUnpin(); else lazyHydrateAll(true); }

function _lazyDrawMap() {
  const cv = document.getElementById('lzMap');
  if (!cv || !cv.offsetWidth) return;
  const dpr = window.devicePixelRatio || 1, W = cv.offsetWidth, H = cv.offsetHeight;
  if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const pcs = document.querySelectorAll('#editorArea .page-content'), n = pcs.length;
  if (!n) return;
  const dark = document.body.classList.contains('dark');
  const bins = Math.max(1, Math.min(n, Math.floor(W / 4)));
  const cw = W / bins, per = n / bins;
  for (let b = 0; b < bins; b++) {
    const i0 = Math.floor(b * per), i1 = Math.max(i0 + 1, Math.floor((b + 1) * per));
    let ld = 0;
    for (let i = i0; i < i1 && i < n; i++) if (pcs[i]._lz == null) ld++;
    const f = ld / (i1 - i0);
    g.fillStyle = dark ? '#2b394a' : '#cfdceb';
    g.fillRect(b * cw, 0, Math.ceil(cw) - 1, H);
    if (f > 0) { g.globalAlpha = 0.35 + 0.65 * f; g.fillStyle = _scAcc(); g.fillRect(b * cw, 0, Math.ceil(cw) - 1, H); g.globalAlpha = 1; }
  }
  const wrap = document.getElementById('editorAreaWrapper'), pitch = LAZY._pageH || 0;
  if (wrap && pitch) {
    const a = Math.max(0, (wrap.scrollTop - 36) / pitch), z = Math.min(n, (wrap.scrollTop + wrap.clientHeight - 36) / pitch);
    const x0 = a / n * W, x1 = Math.max(x0 + 3, z / n * W);
    g.fillStyle = '#f5a623'; g.globalAlpha = .9; g.fillRect(x0, 0, x1 - x0, H); g.globalAlpha = 1;
  }
}
(function () {
  const bind = () => {
    const cv = document.getElementById('lzMap'), wrap = document.getElementById('editorAreaWrapper');
    if (!cv || !wrap || cv._b) return; cv._b = 1;
    cv.addEventListener('click', e => {
      const r = cv.getBoundingClientRect(), n = LAZY.pageCount();
      const idx = Math.min(n - 1, Math.max(0, Math.floor((e.clientX - r.left) / r.width * n)));
      if (!LAZY._pageH) { const f = document.querySelector('#editorArea .page'); if (f) LAZY._pageH = f.offsetHeight + 20; }
      wrap.scrollTo({ top: idx * (LAZY._pageH || 0), behavior: 'auto' });
    });
    let t = 0;
    wrap.addEventListener('scroll', () => { if (!LAZY.enabled || t) return; t = setTimeout(() => { t = 0; _lazyDrawMap(); }, 120); }, { passive: true });
    // redraw whenever the card becomes visible / resized (sidebar collapse, tab switch)
    if (window.ResizeObserver) new ResizeObserver(() => { if (LAZY.enabled && cv.offsetWidth) _lazyDrawMap(); }).observe(cv);
    // live refresh: catches page add/remove, unloads, scroll, anything an event missed
    setInterval(() => {
      if (!LAZY.enabled || !cv.offsetWidth) return;
      const sig = [LAZY.pend, LAZY.near.size, LAZY.pageCount(), LAZY.pinned ? 1 : 0, Math.round(wrap.scrollTop / 40)].join();
      if (sig !== LAZY._sig) { LAZY._sig = sig; _lazyStatus(!LAZY.manual); }
    }, 250);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
function _lazyStatusSoon() { if (!LAZY._stT) LAZY._stT = setTimeout(() => _lazyStatus(!LAZY.manual), 150); }

/* is this page-content worth measuring right now? (lazy → only pages near the viewport) */
function _lazyCheck(pc) {
  if (!LAZY.enabled || !LAZY._viewReady) return true;
  return LAZY.near.has(pc);
}

function _lazyWirePc(pc) {
  try {
    const set = LAZY._lockSrcs;
    pc.querySelectorAll('img').forEach(img => {
      wireImg(img);
      if (LAZY._globalLock || (set && set.has(img.src))) {
        S.lockedImgs.add(img); img.classList.add('img-locked'); img.title = 'Image locked — hold to unlock';
      }
    });
    pc.querySelectorAll('.fw-field').forEach(wireFormField);
    pc.querySelectorAll('.sc-banner').forEach(wireBanner);
    pc.querySelectorAll('table').forEach(t => {
      t.style.borderCollapse = 'collapse';
      t.querySelectorAll('td,th').forEach(c => { c.style.border = '1px solid #ccc'; c.style.padding = '6px 8px'; });
    });
    if (S.font && S.font !== 'Default') pc.style.fontFamily = S.font;
  } catch (e) {}
}

function _lazyHydrate(pc) {
  const html = pc && pc._lz;
  if (html == null) return false;
  pc._lz = null;
  LAZY.pend = Math.max(0, LAZY.pend - 1);
  LAZY.pendBytes = Math.max(0, LAZY.pendBytes - html.length);
  const hasMG = (typeof MG !== 'undefined');
  const prev = hasMG ? MG.busy : false;
  if (hasMG) MG.busy = true;
  try {
    pc.innerHTML = html;
    _lazyWirePc(pc);
  } finally {
    if (hasMG) { try { mgObs.takeRecords(); } catch (e) {} MG.busy = prev; }
  }
  _lazyStatusSoon();
  if (!LAZY.pinned) _lazyTrimSoon(1500);
  return true;
}

function _lazyUnload(pc) {
  if (pc._lz != null || !pc.isConnected) return false;
  const sel = window.getSelection();
  const ae = document.activeElement;
  if (pc === ae || pc.contains(ae) || (sel && sel.rangeCount && pc.contains(sel.anchorNode))) return false;
  const html = pc.innerHTML;
  const hasMG = (typeof MG !== 'undefined'), prev = hasMG ? MG.busy : false;
  if (hasMG) MG.busy = true;
  try {
    if (!LAZY._lockSrcs) LAZY._lockSrcs = new Set();
    pc.querySelectorAll('img').forEach(img => {
      LAZY._lockSrcs.delete(img.src);
      if (S.lockedImgs.has(img)) { LAZY._lockSrcs.add(img.src); S.lockedImgs.delete(img); }
    });
    pc._lz = html; pc.innerHTML = '';
    LAZY.pend++; LAZY.pendBytes += html.length;
  } finally {
    if (hasMG) { try { mgObs.takeRecords(); } catch (e) {} MG.busy = prev; }
  }
  return true;
}

function _lazyTrim() {
  LAZY._trimT = 0;
  if (!LAZY.enabled || LAZY.pinned || !LAZY._viewReady) return;
  document.querySelectorAll('#editorArea .page-content').forEach(pc => {
    if (pc._lz == null && !LAZY.keep.has(pc)) _lazyUnload(pc);
  });
  _lazyStatus(!LAZY.manual);
}
function _lazyTrimSoon(ms) { if (!LAZY._trimT) LAZY._trimT = setTimeout(_lazyTrim, ms || 600); }
function lazyUnpin() { LAZY.pinned = false; _lazyTrim(); }

function lazyHydrateAll(toast) {
  LAZY.pinned = true;
  if (!LAZY.pend) { _lazyStatus(!LAZY.manual); return; }
  const pcs = document.querySelectorAll('#editorArea .page-content');
  for (const pc of pcs) if (pc._lz != null) _lazyHydrate(pc);
  LAZY.queue = []; LAZY._qi = 0;
  _lazyDone(toast);
}

function _lazyDone(toast) {
  LAZY._pumping = false;
  LAZY.pend = 0; LAZY.pendBytes = 0;
  _lazyStatus(!LAZY.manual);
  try { updateWordCount(); } catch (e) {}
  try { if (typeof _pgmgrVisible === 'function' && _pgmgrVisible()) renderPageManagerList(); } catch (e) {}
  if (toast && typeof showToast === 'function') showToast('All pages loaded', 'success');
}

function _lazyPump() {
  if (LAZY._pumping || !LAZY.pend || !LAZY.bg) return;
  LAZY._pumping = true;
  const gen = LAZY._gen;
  const idle = window.requestIdleCallback ? (f => requestIdleCallback(f, { timeout: 300 })) : (f => setTimeout(f, 16));
  const step = () => {
    if (gen !== LAZY._gen) return;
    if (!LAZY.bg) { LAZY._pumping = false; return; }
    const t0 = performance.now();
    while (LAZY._qi < LAZY.queue.length && performance.now() - t0 < 12) {
      const pc = LAZY.queue[LAZY._qi++];
      if (pc && pc.isConnected && pc._lz != null) _lazyHydrate(pc);
    }
    if (LAZY._qi < LAZY.queue.length && LAZY.pend > 0) { idle(step); return; }
    LAZY.queue = []; LAZY._qi = 0;
    _lazyDone(false);
  };
  idle(step);
}

function _lazyObserve() {
  if (LAZY.viewIO) { LAZY.viewIO.disconnect(); LAZY.viewIO = null; }
  if (LAZY.keepIO) { LAZY.keepIO.disconnect(); LAZY.keepIO = null; }
  LAZY.near.clear(); LAZY.keep.clear(); LAZY._viewReady = false;
  if (!LAZY.enabled) return;
  const wrap = document.getElementById('editorAreaWrapper');
  if (!wrap || !window.IntersectionObserver) return;
  LAZY.viewIO = _lazyIO(wrap, '900px 0px', (e) => {
    const pc = e.target;
    if (e.isIntersecting) {
      LAZY.near.add(pc);
      if (pc._lz != null) _lazyHydrate(pc);
    } else LAZY.near.delete(pc);
    _lazyStatusSoon();
  });
  LAZY.keepIO = _lazyIO(wrap, '3200px 0px', (e) => {
    if (e.isIntersecting) LAZY.keep.add(e.target);
    else { LAZY.keep.delete(e.target); _lazyTrimSoon(700); }
  });
  document.querySelectorAll('#editorArea .page-content').forEach(pc => { LAZY.viewIO.observe(pc); LAZY.keepIO.observe(pc); });
  LAZY._viewReady = true;
}

/* Fast page builder used by loadData: builds every page shell in ONE pass
   (no per-page re-render of everything), then fills page content either
   immediately or — in lazy mode — on demand / in idle-time slices. */
function _lazyBuildPages(data) {
  LAZY._gen++; LAZY.pinned = false; LAZY._pumping = false; LAZY.queue = []; LAZY._qi = 0;
  LAZY.pend = 0; LAZY.pendBytes = 0; LAZY.totalBytes = 0;
  const pages = (data.pages && Array.isArray(data.pages)) ? data.pages : [];
  const heads = data.headers || [], foots = data.footers || [];
  const n = pages.length;
  LAZY._lockSrcs = new Set((data.settings && data.settings.lockedImageSrcs) || []);
  LAZY._globalLock = !!(data.meta && data.meta.lockImages);

  const useLazy = n > 8 && (LAZY.enabled || (n > LAZY.threshold && !LAZY.manual));
  if (useLazy && !LAZY.enabled) toggleLazyPages(true, false, true);
  else if (!useLazy && LAZY.enabled && n <= LAZY.threshold && !LAZY.manual) { /* keep user's mode */ }

  const area = document.getElementById('editorArea');
  const btn = area.querySelector('.add-page-btn');

  if (n > 1) {
    let html = '';
    for (let k = 2; k <= n; k++) {
      html += '<div class="page-outer" id="pageOuter' + k + '"><div class="page" id="page' + k + '" data-auth="ld' + k + '">' +
        '<div class="watermark" id="watermark' + k + '"></div>' +
        '<div class="page-header-area" id="pageHeader' + k + '" data-placeholder="Header\u2026"></div>' +
        '<div class="page-content" contenteditable="true" id="pageContent' + k + '"></div>' +
        '<div class="page-footer-area" id="pageFooter' + k + '" data-placeholder="Footer\u2026"></div></div></div>';
    }
    const tmp = document.createElement('template');
    tmp.innerHTML = html;
    area.insertBefore(tmp.content, btn);
  }
  S.pageCount = Math.max(1, n);
  const first = area.querySelector('.page-outer .page');
  if (first) first.setAttribute('data-auth', 'ld1');

  { const _pgs = [...area.querySelectorAll('.page-outer .page')], _sz = data.pageSizes || [];
    _pgs.forEach((pg, i) => { const z = _sz[i]; pgApplyEl(pg, z ? { key: z[0], orient: z[1] > z[2] ? 'landscape' : 'portrait', w: z[1], h: z[2] } : null); });
    pgRefreshUI(); }
  const pcs = area.querySelectorAll('.page-content');
  const hds = area.querySelectorAll('.page-header-area');
  const fts = area.querySelectorAll('.page-footer-area');
  for (let i = 0; i < n; i++) {
    if (heads[i] && hds[i]) hds[i].innerHTML = heads[i];
    if (foots[i] && fts[i]) fts[i].innerHTML = foots[i];
    const h = pages[i];
    if (typeof h === 'string') LAZY.totalBytes += h.length;
  }
  // apply document-wide margin / spacing once (addNewPage used to do this per page)
  try { updateMargins(document.getElementById('pageMargin').value); updateLineSpacing(document.getElementById('lineSpacing').value); } catch (e) {}

  const eager = useLazy ? Math.min(n, 6) : n;
  const prevMG = (typeof MG !== 'undefined') ? MG.busy : false;
  if (typeof MG !== 'undefined') MG.busy = true;
  try {
    for (let i = 0; i < n; i++) {
      const pc = pcs[i]; if (!pc) continue;
      const h = (typeof pages[i] === 'string') ? pages[i] : '';
      if (i < eager) { pc.innerHTML = h; }
      else { pc._lz = h; LAZY.pend++; LAZY.pendBytes += h.length; LAZY.queue.push(pc); }
    }
  } finally {
    if (typeof MG !== 'undefined') { try { mgObs.takeRecords(); } catch (e) {} MG.busy = prevMG; }
  }
  LAZY.total = n;
  _lazyObserve();
  _lazyStatus(!LAZY.manual);
  if (LAZY.pend) _lazyPump();
}

function toggleLazyPages(on, manual, auto) {
  on = !!on;
  if (manual) LAZY.manual = true;
  LAZY.enabled = on;
  document.body.classList.toggle('lazy-pages', on);
  const cb = document.getElementById('lazyPagesEnabled');
  if (cb && cb.checked !== on) cb.checked = on;
  LAZY._pageH = 0;
  if (!on && LAZY.rulerIO) { LAZY.rulerIO.disconnect(); LAZY.rulerIO = null; }
  if (!on && LAZY.pend) lazyHydrateAll(false);
  _lazyObserve();
  _lazyStatus(!!auto);
  // rebuild the parts whose strategy depends on the mode
  if (SCALE_STATE.enabled) renderPageRulers();
  if (typeof _pgmgrVisible === 'function' && _pgmgrVisible()) renderPageManagerList();
  if (typeof updatePageIndicator === 'function') updatePageIndicator();
  if (manual && typeof showToast === 'function') showToast(on ? 'Lazy Pages on' : 'Lazy Pages off', 'info');
  try { if (DOC && DOC.schedule) DOC.schedule(); } catch (e) {}
}

function lazyAutoCheck() {
  const n = LAZY.pageCount();
  if (n <= LAZY.threshold) {
    LAZY.manual = false;          // small doc again → default behaviour re-arms
    _lazyStatus(false);
    return;
  }
  if (!LAZY.enabled && !LAZY.manual) {
    toggleLazyPages(true, false, true);
    if (typeof showToast === 'function') showToast('Lazy Pages enabled automatically for large document', 'info');
  } else {
    _lazyStatus(LAZY.enabled && !LAZY.manual);
  }
}

function _lazyIO(root, margin, cb) {
  return new IntersectionObserver(entries => { for (const e of entries) cb(e); },
    { root, rootMargin: margin, threshold: 0 });
}

window.addEventListener('beforeprint', () => { try { lazyHydrateAll(false); } catch (e) {} });

/* html2canvas that never clones the other pages of the document (O(n^2) on big files) */
function h2c(el, opts) {
  opts = Object.assign({}, opts || {});
  const prev = opts.ignoreElements;
  opts.ignoreElements = function (n) {
    try { if (n.classList && n.classList.contains('page-outer') && !n.contains(el)) return true; } catch (e) {}
    return prev ? prev(n) : false;
  };
  return window.html2canvas(el, opts);
}

function _lazyWatchDoc() {
  const area = document.getElementById('editorArea');
  if (!area || area._lazyWatched) return;
  area._lazyWatched = true;
  new MutationObserver(() => {
    clearTimeout(LAZY._checkT);
    LAZY._checkT = setTimeout(lazyAutoCheck, 200);
  }).observe(area, { childList: true });
  lazyAutoCheck();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _lazyWatchDoc);
else setTimeout(_lazyWatchDoc, 0);
window.addEventListener('load', () => setTimeout(lazyAutoCheck, 300));

/* ═══════════════════════════════════════════════════════
   PAGES PANEL — Viewing > Scaling > Pages
   A live thumbnail list of every page. Tap a page for its stats
   and a Warp/Delete shortcut. Hold a page to enter multi-select;
   tapping elsewhere cancels it; while selecting, pages can be
   spun off into a brand-new document.
═══════════════════════════════════════════════════════ */
const PGMGR = { selected: null, multiMode: false, multiSelected: new Set() };
const PGMGR_THUMB_W = 32;      // px, matches .pgmgr-item-thumb width
let PGMGR_PAGE_W  = 793.8;   // px, A4 @ 96dpi (21cm)
let PGMGR_PAGE_H  = 1122.9;  // px, A4 @ 96dpi (29.7cm)

function _pgmgrVisible() {
  const dd = document.getElementById('vwDropdown');
  return !!(dd && dd.classList.contains('open'));
}

function renderPageManagerList() {
  const list = document.getElementById('pgmgrList');
  if (!list) return;
  const pages = [...document.querySelectorAll('#editorArea .page')];

  if (!pages.length) {
    list.innerHTML = '<div class="cmarg-empty" id="pgmgrEmpty">No pages yet</div>';
    return;
  }

  list.innerHTML = '';
  if (LAZY.panelIO) { LAZY.panelIO.disconnect(); LAZY.panelIO = null; }
  const scale = PGMGR_THUMB_W / PGMGR_PAGE_W;

  const _buildItem = (pageEl, n) => {
    const pc = pageEl.querySelector('.page-content');
    const text = (pc ? pc.textContent : '').replace(/\s+/g, ' ').trim();
    const preview = text.slice(0, 40) || '(empty page)';

    const item = document.createElement('div');
    item.className = 'cmarg-item pgmgr-item';
    item.dataset.page = n;
    const isSelected = PGMGR.multiMode ? PGMGR.multiSelected.has(n) : PGMGR.selected === n;
    if (isSelected) item.classList.add('selected');

    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'cmarg-item-thumb pgmgr-item-thumb';
    const clone = pageEl.cloneNode(true);
    clone.removeAttribute('id');
    clone.removeAttribute('data-auth');
    clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    clone.querySelectorAll('[contenteditable]').forEach(el => el.removeAttribute('contenteditable'));
    clone.classList.add('pgmgr-thumb-clone');
    const _pd = pgOf(pageEl), _pw = _pd.w * PG_PX, _ph = _pd.h * PG_PX, _sc = PGMGR_THUMB_W / _pw;
    clone.style.width = _pw + 'px';
    clone.style.height = _ph + 'px';
    clone.style.transform = `scale(${_sc})`;
    if (_pd.key !== 'a4' || _pd.orient !== 'portrait') thumbWrap.style.height = (_ph * _sc) + 'px';
    thumbWrap.appendChild(clone);

    const info = document.createElement('div');
    info.className = 'cmarg-item-info';
    info.innerHTML = `<div class="cmarg-item-name">Page ${n}</div><div class="cmarg-item-id">${esc(preview)}</div>`;

    const check = document.createElement('span');
    check.className = 'material-symbols-outlined cmarg-item-check';
    check.textContent = 'check_circle';

    item.appendChild(thumbWrap);
    item.appendChild(info);
    item.appendChild(check);

    /* Swipe: pull left = page options (single tap actions), pull right = select, back to centre = deselect */
    const TH = 46;
    let sx = null, sy = 0, zone = 'c', dragged = false, pid = null, enteredMulti = false;
    const setZone = (nz) => {
      if (nz === zone) return;
      const prev = zone; zone = nz;
      const detail = document.getElementById('pgmgrDetail'), bar = document.getElementById('pgmgrMultiBar');
      item.classList.toggle('swipe-l', zone === 'l');
      item.classList.toggle('swipe-r', zone === 'r');
      if (navigator.vibrate) { try { navigator.vibrate(10); } catch (e) {} }
      if (prev === 'l') { PGMGR.selected = null; if (detail) detail.style.display = 'none'; item.classList.remove('selected'); }
      if (prev === 'r') {
        PGMGR.multiSelected.delete(n);
        if (enteredMulti && !PGMGR.multiSelected.size) { PGMGR.multiMode = false; if (bar) bar.style.display = 'none'; }
        else updatePageManagerMultiCount();
        item.classList.remove('selected');
      }
      if (zone === 'l') {
        if (PGMGR.multiMode) { PGMGR.multiMode = false; PGMGR.multiSelected = new Set(); if (bar) bar.style.display = 'none'; }
        PGMGR.selected = n; if (detail) detail.style.display = 'block'; item.classList.add('selected'); _pgmgrRefreshStats();
      } else if (zone === 'r') {
        if (!PGMGR.multiMode) { enteredMulti = true; PGMGR.multiMode = true; PGMGR.selected = null; PGMGR.multiSelected = new Set(); if (detail) detail.style.display = 'none'; }
        PGMGR.multiSelected.add(n); if (bar) bar.style.display = 'block'; item.classList.add('selected'); updatePageManagerMultiCount();
      }
    };
    item.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      sx = e.clientX; sy = e.clientY; zone = 'c'; dragged = false; pid = e.pointerId; enteredMulti = false;
    });
    item.addEventListener('pointermove', e => {
      if (sx === null || e.pointerId !== pid) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!dragged) {
        if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
        dragged = true; item.classList.add('swiping');
        try { item.setPointerCapture(pid); } catch (er) {}
      }
      item.style.transform = `translateX(${Math.max(-70, Math.min(70, dx * 0.6))}px)`;
      setZone(dx <= -TH ? 'l' : dx >= TH ? 'r' : 'c');
    });
    const endSwipe = () => {
      if (sx === null) return;
      sx = null;
      if (!dragged) return;
      item.style.transform = ''; item.classList.remove('swiping');
      setTimeout(() => { dragged = false; }, 0);
      renderPageManagerList();
    };
    ['pointerup', 'pointercancel'].forEach(ev => item.addEventListener(ev, endSwipe));
    item.addEventListener('click', () => {
      if (dragged) return;
      if (PGMGR.multiMode) togglePageManagerMultiSelect(n);
    });

    return item;
  };

  if (!LAZY.enabled) {
    pages.forEach((pageEl, i) => list.appendChild(_buildItem(pageEl, i + 1)));
    return;
  }
  // Lazy: cheap placeholders now; real thumbnail built only when scrolled into view.
  const frag = document.createDocumentFragment();
  const phMap = new WeakMap();
  pages.forEach((pageEl, i) => {
    const ph = document.createElement('div');
    ph.className = 'cmarg-item pgmgr-item pgmgr-lazy-ph';
    ph.dataset.page = i + 1;
    phMap.set(ph, pageEl);
    frag.appendChild(ph);
  });
  list.appendChild(frag);
  LAZY.panelIO = _lazyIO(list, '240px 0px', (e) => {
    if (!e.isIntersecting) return;
    const ph = e.target;
    LAZY.panelIO && LAZY.panelIO.unobserve(ph);
    const pageEl = phMap.get(ph);
    if (!pageEl || !pageEl.isConnected || !ph.isConnected) return;
    try { const _pc = pageEl.querySelector('.page-content'); if (_pc && _pc._lz != null) _lazyHydrate(_pc); } catch (e) {}
    ph.replaceWith(_buildItem(pageEl, +ph.dataset.page));
  });
  list.querySelectorAll('.pgmgr-lazy-ph').forEach(ph => LAZY.panelIO.observe(ph));
}

function _pgmgrRefreshStats() {
  const n = PGMGR.selected;
  const wordsEl = document.getElementById('pgmgrWords');
  if (!n || !wordsEl) return;
  const pageEl = [...document.querySelectorAll('#editorArea .page')][n - 1];
  if (!pageEl) return;
  const pc = pageEl.querySelector('.page-content');
  const text = pc ? pc.textContent.trim() : '';
  const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
  const images = pc ? pc.querySelectorAll('img').length : 0;
  const tables = pc ? pc.querySelectorAll('table').length : 0;
  const links = pc ? pc.querySelectorAll('a[href]').length : 0;
  wordsEl.textContent = words;
  document.getElementById('pgmgrImages').textContent = images;
  document.getElementById('pgmgrTables').textContent = tables;
  document.getElementById('pgmgrLinks').textContent = links;
}

function selectPageManagerPage(n) {
  PGMGR.selected = n;
  const multiBar = document.getElementById('pgmgrMultiBar');
  const detail = document.getElementById('pgmgrDetail');
  if (multiBar) multiBar.style.display = 'none';
  if (detail) detail.style.display = 'block';

  _pgmgrRefreshStats();
  renderPageManagerList();
}

function warpToPageManagerPage() {
  if (!PGMGR.selected) return;
  const pageEl = [...document.querySelectorAll('#editorArea .page')][PGMGR.selected - 1];
  if (!pageEl) { showToast('Page no longer exists', 'error'); return; }
  pageEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  showToast(`Warped to Page ${PGMGR.selected}`, 'success');
}

function deletePageManagerPage() {
  if (!_scGate('deletePageManagerPage')) return;
  const n = PGMGR.selected;
  if (!n) return;
  const pages = [...document.querySelectorAll('#editorArea .page')];
  if (pages.length <= 1) { showToast('Cannot delete the only page', 'error'); return; }
  const pageEl = pages[n - 1];
  if (!pageEl) { showToast('Page no longer exists', 'error'); return; }
  openActionConfirmation({
    confirmation: `Are you sure you want to **delete page ${n}**? This cannot be undone.`,
    continuetxt: 'Continue',
    confirmationrequirement: "Type **`DELETE`** to confirm you want to permanently delete this page.",
    actioncomplete: 'DELETE',
    donebtntxt: 'Delete Page',
    onConfirmed: () => {
      _executeDeletePage(pageEl);
      PGMGR.selected = null;
      document.getElementById('pgmgrDetail').style.display = 'none';
      renderPageManagerList();
    },
  });
}

/* ── View Certificate — press-and-hold for 3s to open the popup ── */
const PGMGR_CERT_HOLD_MS = 3000;
let _pgmgrCertTimer = null;

function _pgmgrCertStart(e) {
  if (e.type === 'mousedown' && e.button !== 0) return;
  if (!PGMGR.selected) return;
  const btn = document.getElementById('pgmgrCertBtn');
  const fill = document.getElementById('pgmgrCertFill');
  if (!btn || !fill) return;
  btn.classList.add('holding');
  fill.style.transition = 'none';
  fill.style.width = '0%';
  requestAnimationFrame(() => {
    fill.style.transition = `width ${PGMGR_CERT_HOLD_MS}ms linear`;
    fill.style.width = '100%';
  });
  clearTimeout(_pgmgrCertTimer);
  _pgmgrCertTimer = setTimeout(() => {
    _pgmgrCertReset();
    openPageCertificate();
  }, PGMGR_CERT_HOLD_MS);
}

function _pgmgrCertReset() {
  clearTimeout(_pgmgrCertTimer);
  _pgmgrCertTimer = null;
  const btn = document.getElementById('pgmgrCertBtn');
  const fill = document.getElementById('pgmgrCertFill');
  if (btn) btn.classList.remove('holding');
  if (fill) {
    fill.style.transition = 'width .15s ease';
    fill.style.width = '0%';
  }
}

function openPageCertificate() {
  const n = PGMGR.selected;
  if (!n) return;
  const pageEl = [...document.querySelectorAll('#editorArea .page')][n - 1];
  if (!pageEl) { showToast('Page no longer exists', 'error'); return; }
  const authId = pageEl.getAttribute('data-auth') || '';
  const valid = !!authId && CERT.list.includes(authId);

  document.getElementById('certPageNum').textContent = 'Page ' + n;
  document.getElementById('certAuthId').textContent = authId || 'None';
  const statusEl = document.getElementById('certStatus');
  statusEl.textContent = valid ? 'Certified' : 'Uncertified';
  statusEl.className = 'cert-status-badge' + (valid ? '' : ' cert-invalid');
  document.getElementById('certLastReset').textContent = CERT.lastReset ? new Date(CERT.lastReset).toLocaleString() : 'Unknown';

  openMdl('certMdl');
}

document.addEventListener('DOMContentLoaded', () => {
  const btn = document.getElementById('pgmgrCertBtn');
  if (!btn) return;
  btn.addEventListener('mousedown', _pgmgrCertStart);
  btn.addEventListener('touchstart', _pgmgrCertStart, { passive: true });
  ['mouseup', 'mouseleave', 'touchend', 'touchcancel'].forEach(ev => btn.addEventListener(ev, _pgmgrCertReset));
});

/* ── Multi-select (hold a page to enter, tap outside to cancel) ── */
function enterPageManagerMultiMode(startPage) {
  PGMGR.multiMode = true;
  PGMGR.selected = null;
  PGMGR.multiSelected = new Set([startPage]);
  document.getElementById('pgmgrDetail').style.display = 'none';
  document.getElementById('pgmgrMultiBar').style.display = 'block';
  updatePageManagerMultiCount();
  renderPageManagerList();
  if (navigator.vibrate) { try { navigator.vibrate(15); } catch(e) {} }
}

function togglePageManagerMultiSelect(n) {
  if (PGMGR.multiSelected.has(n)) PGMGR.multiSelected.delete(n);
  else PGMGR.multiSelected.add(n);
  if (!PGMGR.multiSelected.size) { exitPageManagerMultiMode(); return; }
  updatePageManagerMultiCount();
  renderPageManagerList();
}

function updatePageManagerMultiCount() {
  const c = PGMGR.multiSelected.size;
  const el = document.getElementById('pgmgrMultiCount');
  if (el) el.textContent = c === 1 ? '1 page selected' : `${c} pages selected`;
}

function exitPageManagerMultiMode() {
  if (!PGMGR.multiMode) return;
  PGMGR.multiMode = false;
  PGMGR.multiSelected = new Set();
  const bar = document.getElementById('pgmgrMultiBar');
  if (bar) bar.style.display = 'none';
  renderPageManagerList();
}

// Clicking anywhere outside the pages list (or its action bar) cancels multi-select.
document.addEventListener('mousedown', (e) => {
  if (!PGMGR.multiMode) return;
  const list = document.getElementById('pgmgrList');
  const bar = document.getElementById('pgmgrMultiBar');
  if ((list && list.contains(e.target)) || (bar && bar.contains(e.target))) return;
  exitPageManagerMultiMode();
});

/* ── Create a new document from the selected pages ── */
async function createDocFromPageManagerSelection() {
  if (!_scGate('createDocFromPageManagerSelection')) return;
  const selected = [...PGMGR.multiSelected].sort((a, b) => a - b);
  if (!selected.length) { showToast('Select at least one page first', 'error'); return; }

  const full = collectData();
  const idxs = selected.map(n => n - 1);
  const newTitle = (getTitle() || 'Untitled Document') + ' (Pages ' + selected.join(',') + ')';
  const newData = {
    ...full,
    title: newTitle,
    pages: idxs.map(i => full.pages[i] ?? ''),
    headers: idxs.map(i => full.headers[i] ?? ''),
    footers: idxs.map(i => full.footers[i] ?? ''),
    meta: { ...full.meta, pageCount: selected.length, exportedAt: new Date().toISOString() },
  };

  showToast('Creating new document\u2026', 'info');
  try {
    const newId = genId();
    const now = Date.now();
    const db = await openDB();
    await new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ id: newId, title: newTitle, data: JSON.stringify(newData), created: now, modified: now, lastOpened: now });
      tx.oncomplete = res;
      tx.onerror = e => rej(e.target.error);
    });
    window.open(location.pathname + '#OPENLOCAL=' + newId, '_blank');
    exitPageManagerMultiMode();
    showToast(`New document created with ${selected.length} page${selected.length === 1 ? '' : 's'}`, 'success');
  } catch(e) {
    console.error(e);
    showToast('Could not create new document: ' + e.message, 'error');
  }
}

function setScaleUnit(btn) {
  document.querySelectorAll('#scaleUnitChips .scale-chip').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  SCALE_STATE.unit = btn.dataset.val;
  renderPageRulers();
}

function setScaleInterval(btn) {
  document.querySelectorAll('#scaleIntervalChips .scale-chip').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  SCALE_STATE.interval = parseFloat(btn.dataset.val);
  renderPageRulers();
}

function renderPageRulers() {
  // Remove all existing rulers
  document.querySelectorAll('#editorArea .page-scale-ruler, #editorArea .ruler-corner').forEach(e => e.remove());
  if (LAZY.rulerIO) { LAZY.rulerIO.disconnect(); LAZY.rulerIO = null; }

  if (!SCALE_STATE.enabled) return;

  const rulerSize = parseInt(document.getElementById('scaleRulerSize')?.value || 28);
  SCALE_STATE.rulerSize = rulerSize;

  const pages = document.querySelectorAll('#editorArea .page');
  const isDark = document.body.classList.contains('dark');
  const bgColor = isDark ? '#1a2535' : '#e8f0f8';
  const lineColor = isDark ? '#3a5070' : '#b0c4d8';
  const textColor = isDark ? '#8ab4d4' : '#5a7a9a';
  const tickColor = isDark ? '#4a6a8a' : '#8aaac0';

  const _buildRulersFor = (page) => {
    // Attach rulers to page-outer if available, otherwise fall back to page itself
    const container = (page.parentElement && page.parentElement.classList.contains('page-outer'))
      ? page.parentElement : page;
    // Ensure page-outer has position:relative
    if (container !== page) container.style.position = 'relative';

    const pw = page.offsetWidth;
    const ph = page.offsetHeight;
    const unitPx = UNIT_TO_PX[SCALE_STATE.unit];
    const interval = SCALE_STATE.interval;
    const label = UNIT_LABELS[SCALE_STATE.unit];
    const rs = rulerSize;

    // -- TOP RULER --
    const topRuler = document.createElement('div');
    topRuler.className = 'page-scale-ruler ruler-top';
    topRuler.style.cssText = `height:${rs}px;left:0;right:0;background:${bgColor};border-bottom:1px solid ${lineColor};`;
    const topCanvas = document.createElement('canvas');
    topCanvas.className = 'ruler-canvas';
    topCanvas.width = pw; topCanvas.height = rs;
    topCanvas.style.cssText = 'display:block;width:100%;height:100%;';
    drawHorizRuler(topCanvas, pw, rs, unitPx, interval, label, tickColor, textColor, bgColor);
    topRuler.appendChild(topCanvas);
    container.appendChild(topRuler);

    // -- BOTTOM RULER --
    const botRuler = document.createElement('div');
    botRuler.className = 'page-scale-ruler ruler-bottom';
    botRuler.style.cssText = `height:${rs}px;left:0;right:0;background:${bgColor};border-top:1px solid ${lineColor};`;
    const botCanvas = document.createElement('canvas');
    botCanvas.className = 'ruler-canvas';
    botCanvas.width = pw; botCanvas.height = rs;
    botCanvas.style.cssText = 'display:block;width:100%;height:100%;';
    drawHorizRuler(botCanvas, pw, rs, unitPx, interval, label, tickColor, textColor, bgColor);
    botRuler.appendChild(botCanvas);
    container.appendChild(botRuler);

    // -- LEFT RULER --
    const leftRuler = document.createElement('div');
    leftRuler.className = 'page-scale-ruler ruler-left';
    leftRuler.style.cssText = `width:${rs}px;top:0;bottom:0;background:${bgColor};border-right:1px solid ${lineColor};`;
    const leftCanvas = document.createElement('canvas');
    leftCanvas.className = 'ruler-canvas';
    leftCanvas.width = rs; leftCanvas.height = ph;
    leftCanvas.style.cssText = 'display:block;width:100%;height:100%;';
    drawVertRuler(leftCanvas, rs, ph, unitPx, interval, label, tickColor, textColor, bgColor);
    leftRuler.appendChild(leftCanvas);
    container.appendChild(leftRuler);

    // -- RIGHT RULER --
    const rightRuler = document.createElement('div');
    rightRuler.className = 'page-scale-ruler ruler-right';
    rightRuler.style.cssText = `width:${rs}px;top:0;bottom:0;background:${bgColor};border-left:1px solid ${lineColor};`;
    const rightCanvas = document.createElement('canvas');
    rightCanvas.className = 'ruler-canvas';
    rightCanvas.width = rs; rightCanvas.height = ph;
    rightCanvas.style.cssText = 'display:block;width:100%;height:100%;';
    drawVertRuler(rightCanvas, rs, ph, unitPx, interval, label, tickColor, textColor, bgColor);
    rightRuler.appendChild(rightCanvas);
    container.appendChild(rightRuler);

    // -- CORNERS (small squares where rulers would meet) -- only for visual completeness
    [
      `top:0;left:-${rs}px;transform:translateX(-100%)translateY(-100%);`,
      `top:0;right:-${rs}px;transform:translateX(100%)translateY(-100%);`,
      `bottom:0;left:-${rs}px;transform:translateX(-100%)translateY(100%);`,
      `bottom:0;right:-${rs}px;transform:translateX(100%)translateY(100%);`,
    ].forEach(pos => {
      const c = document.createElement('div');
      c.className = 'ruler-corner';
      c.style.cssText = `position:absolute;${pos}width:${rs}px;height:${rs}px;background:${bgColor};z-index:6;box-sizing:border-box;border:1px solid ${lineColor};`;
      container.appendChild(c);
    });
  };

  if (!LAZY.enabled) {
    pages.forEach(_buildRulersFor);
    return;
  }
  // Lazy: build rulers only for pages near the viewport, drop them when far away.
  if (LAZY.rulerIO) LAZY.rulerIO.disconnect();
  const wrap = document.getElementById('editorAreaWrapper');
  LAZY.rulerIO = _lazyIO(wrap, '1400px 0px', (e) => {
    const page = e.target;
    const container = (page.parentElement && page.parentElement.classList.contains('page-outer')) ? page.parentElement : page;
    const has = container.querySelector(':scope > .page-scale-ruler');
    if (e.isIntersecting) {
      if (!has) _buildRulersFor(page);
    } else if (has) {
      container.querySelectorAll(':scope > .page-scale-ruler, :scope > .ruler-corner').forEach(x => x.remove());
    }
  });
  pages.forEach(pg => LAZY.rulerIO.observe(pg));
}

function drawHorizRuler(canvas, width, height, unitPx, interval, label, tickColor, textColor, bgColor) {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.scale(dpr, dpr);
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = tickColor;
  ctx.fillStyle = textColor;
  ctx.font = `${Math.max(8, Math.round(height * 0.38))}px 'Segoe UI',sans-serif`;
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'center';

  const stepPx = unitPx * interval;
  const totalUnits = width / unitPx;
  for (let u = 0; u <= totalUnits; u += interval) {
    const x = u * unitPx;
    const isMainTick = Math.round(u) === u;
    const tickH = isMainTick ? height * 0.55 : height * 0.3;
    ctx.beginPath();
    ctx.moveTo(x, height);
    ctx.lineTo(x, height - tickH);
    ctx.stroke();
    if (isMainTick && x > 4) {
      ctx.fillText(u + label, x, height - tickH - 1);
    }
    // half-tick
    const halfX = x + stepPx / 2;
    if (halfX < width) {
      ctx.beginPath();
      ctx.moveTo(halfX, height);
      ctx.lineTo(halfX, height - height * 0.2);
      ctx.stroke();
    }
  }
}

function drawVertRuler(canvas, width, height, unitPx, interval, label, tickColor, textColor, bgColor) {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.scale(dpr, dpr);
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = tickColor;
  ctx.fillStyle = textColor;
  ctx.font = `${Math.max(7, Math.round(width * 0.36))}px 'Segoe UI',sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';

  const totalUnits = height / unitPx;
  const stepPx = unitPx * interval;
  for (let u = 0; u <= totalUnits; u += interval) {
    const y = u * unitPx;
    const isMainTick = Math.round(u) === u;
    const tickW = isMainTick ? width * 0.55 : width * 0.3;
    ctx.beginPath();
    ctx.moveTo(width, y);
    ctx.lineTo(width - tickW, y);
    ctx.stroke();
    if (isMainTick && y > 6) {
      ctx.save();
      ctx.translate(width - tickW - 2, y);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(u + label, 0, 0);
      ctx.restore();
    }
    const halfY = y + stepPx / 2;
    if (halfY < height) {
      ctx.beginPath();
      ctx.moveTo(width, halfY);
      ctx.lineTo(width - width * 0.2, halfY);
      ctx.stroke();
    }
  }
}

/* ═══════════════════════════════════════════════════════
   RULER HIDE / RESTORE HELPERS (used by every export)
═══════════════════════════════════════════════════════ */
function hideRulersForExport() {
  // Fully disable scaling during export so rulers don't appear in cloned DOM
  SCALE_STATE._wasEnabled = SCALE_STATE.enabled;
  SCALE_STATE.enabled = false;
  document.querySelectorAll('#editorArea .page-scale-ruler, #editorArea .ruler-corner').forEach(el => {
    el.dataset.exportHidden = '1';
    el.style.display = 'none';
  });
  // Margin overlays stay (they are document design) but hide rulers
}
function restoreRulersAfterExport() {
  SCALE_STATE.enabled = SCALE_STATE._wasEnabled || false;
  document.querySelectorAll('#editorArea .page-scale-ruler, #editorArea .ruler-corner').forEach(el => {
    el.style.display = '';
    delete el.dataset.exportHidden;
  });
  // Restore the toggle UI state
  const cb = document.getElementById('scalingEnabled');
  if (cb) cb.checked = SCALE_STATE.enabled;
}

/* ═══════════════════════════════════════════════════════
   CUSTOM PAGE MARGIN DESIGNS (CMARG)
═══════════════════════════════════════════════════════ */
const CMARG = {
  enabled: false,
  library: [],       // fetched from pmarg.json
  custom: [],        // user-defined custom margins
  active: [],        // [{id, name, color, pages, source, svg}]
  _selectedId: null, // id currently highlighted in library list
  _libraryLoaded: false,
};

function toggleCustomMargins(enabled) {
  CMARG.enabled = enabled;
  const sec = document.getElementById('customMarginsSection');
  if (sec) sec.classList.toggle('active', enabled);
  if (enabled && !CMARG._libraryLoaded) loadCmargLibrary();
  applyPageMarginDesigns();
  if (typeof pushCustomMarginsState === 'function') pushCustomMarginsState();
}

async function loadCmargLibrary() {
  CMARG._libraryLoaded = true;
  try {
    const r = await fetch('https://mahi902.github.io/Oryn/data/json/pmarg.json');
    if (!r.ok) throw new Error('Network error');
    const data = await r.json();
    CMARG.library = Array.isArray(data) ? data : (data.margins || []);
  } catch(e) {
    CMARG.library = [];
    const empty = document.getElementById('cmargLibraryEmpty');
    if (empty) empty.textContent = 'Could not load library. Add custom margins below.';
    console.warn('[CMARG] Could not load pmarg.json:', e.message);
  }
  renderCmargLibrary(allCmargItems());
}

function allCmargItems() {
  const ids = new Set();
  const all = [];
  [...CMARG.library, ...CMARG.custom].forEach(item => {
    if (!ids.has(item.id)) { ids.add(item.id); all.push(item); }
  });
  return all;
}

function filterCmargLibrary(q) {
  const lq = q.toLowerCase();
  const items = allCmargItems().filter(m =>
    !lq || m.name.toLowerCase().includes(lq) || m.id.toLowerCase().includes(lq)
  );
  renderCmargLibrary(items);
}

function renderCmargLibrary(items) {
  const list = document.getElementById('cmargLibraryList');
  if (!list) return;
  list.innerHTML = '';

  // Always show "No Margin" as the first item
  const noMargDiv = document.createElement('div');
  noMargDiv.className = 'cmarg-item' + (CMARG._selectedId === '__none__' ? ' selected' : '');
  noMargDiv.dataset.id = '__none__';
  noMargDiv.innerHTML = `<div class="cmarg-item-thumb" style="background:#fafafa;display:flex;align-items:center;justify-content:center;">
      <span class="material-symbols-outlined" style="font-size:18px;color:#aaa">block</span>
    </div>
    <div class="cmarg-item-info">
      <div class="cmarg-item-name">No Margin</div>
      <div class="cmarg-item-id">Clears margin design from selected pages</div>
    </div>
    <span class="material-symbols-outlined cmarg-item-check">check_circle</span>`;
  noMargDiv.onclick = () => selectCmargItem('__none__');
  list.appendChild(noMargDiv);

  if (!items || items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'cmarg-empty';
    empty.textContent = 'No margins found.';
    list.appendChild(empty);
    return;
  }
  items.forEach(item => {
    const div = document.createElement('div');
    div.className = 'cmarg-item' + (CMARG._selectedId === item.id ? ' selected' : '');
    div.dataset.id = item.id;
    const svgThumb = item.svg
      ? `<div class="cmarg-item-thumb">${item.svg}</div>`
      : `<div class="cmarg-item-thumb" style="background:#e8f0f8;color:#bbb;font-size:14px;display:flex;align-items:center;justify-content:center;">⬜</div>`;
    div.innerHTML = `${svgThumb}
      <div class="cmarg-item-info">
        <div class="cmarg-item-name">${esc(item.name)}</div>
        <div class="cmarg-item-id">${esc(item.id)}</div>
      </div>
      <span class="material-symbols-outlined cmarg-item-check">check_circle</span>`;
    div.onclick = () => selectCmargItem(item.id);
    list.appendChild(div);
  });
}

function selectCmargItem(id) {
  CMARG._selectedId = id;
  filterCmargLibrary(document.getElementById('cmargSearch')?.value || '');
  const row = document.getElementById('cmargSelectionRow');
  if (row) row.style.display = 'block';
  // Hide colour row for "No Margin" since it has no colour
  const colorRow = document.querySelector('.cmarg-color-row');
  if (colorRow) colorRow.style.display = id === '__none__' ? 'none' : '';
  // Update the apply button label
  const applyBtn = document.querySelector('.cmarg-add-btn[onclick="addSelectedCmarg()"]');
  if (applyBtn) {
    if (id === '__none__') {
      applyBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:14px;">block</span>Clear Margin from Pages';
      applyBtn.style.borderColor = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))';
      applyBtn.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))';
      applyBtn.style.background = 'hsl(calc(340.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(80.0% * var(--sc-rs,1)) calc(94.1% + var(--sc-rl,0%)))';
    } else {
      applyBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:14px;">add_circle</span>Add to Document';
      applyBtn.style.borderColor = '';
      applyBtn.style.color = '';
      applyBtn.style.background = '';
    }
  }
}

function addSelectedCmarg() {
  if (!CMARG._selectedId) { showToast('Select a margin from the library first', 'info'); return; }
  const pages = document.getElementById('cmargPages')?.value?.trim() || 'all';
  const totalPages = document.querySelectorAll('#editorArea .page').length;
  const newPageSet = parseCmargPages(pages, totalPages);

  // "No Margin" — clear any active margin designs from the selected pages
  if (CMARG._selectedId === '__none__') {
    CMARG.active = CMARG.active.filter(a => {
      const existing = parseCmargPages(a.pages, totalPages);
      const remaining = new Set([...existing].filter(p => !newPageSet.has(p)));
      if (remaining.size === 0) return false;
      if (remaining.size !== existing.size) {
        a.pages = [...remaining].sort((x,y)=>x-y).join(',');
      }
      return true;
    });
    renderCmargActiveList();
    applyPageMarginDesigns();
    showToast('Margin cleared from selected pages', 'success');
    if (typeof pushCustomMarginsState === 'function') pushCustomMarginsState();
    return;
  }

  const all = allCmargItems();
  const item = all.find(m => m.id === CMARG._selectedId);
  if (!item) return;
  const color = document.getElementById('cmargColor')?.value || '#1976d2';

  // Enforce one margin per page: remove/trim any existing active margins that overlap
  CMARG.active = CMARG.active.filter(a => {
    const existing = parseCmargPages(a.pages, totalPages);
    const remaining = new Set([...existing].filter(p => !newPageSet.has(p)));
    if (remaining.size === 0) return false;
    if (remaining.size !== existing.size) {
      a.pages = [...remaining].sort((x,y)=>x-y).join(',');
    }
    return true;
  });
  CMARG.active.push({
    id: item.id,
    name: item.name,
    color: color,
    pages: pages,
    source: 'pmarg',
    svg: item.svg || '',
  });
  renderCmargActiveList();
  applyPageMarginDesigns();
  showToast(`Margin "${item.name}" applied`, 'success');
  if (typeof pushCustomMarginsState === 'function') pushCustomMarginsState();
}

function removeCmarg(idx) {
  CMARG.active.splice(idx, 1);
  renderCmargActiveList();
  applyPageMarginDesigns();
  if (typeof pushCustomMarginsState === 'function') pushCustomMarginsState();
}

function changeCmargColor(idx, color) {
  if (CMARG.active[idx]) {
    CMARG.active[idx].color = color;
    applyPageMarginDesigns();
    renderCmargActiveList();
    if (typeof pushCustomMarginsState === 'function') pushCustomMarginsState();
  }
}

function renderCmargActiveList() {
  const sec = document.getElementById('cmargActiveSection');
  const list = document.getElementById('cmargActiveList');
  if (!sec || !list) return;
  if (CMARG.active.length === 0) { sec.style.display = 'none'; list.innerHTML = ''; return; }
  sec.style.display = 'block';
  list.innerHTML = '';
  CMARG.active.forEach((a, i) => {
    const div = document.createElement('div');
    div.className = 'cmarg-active-item';
    const thumbSvg = a.svg ? `<svg viewBox="0 0 210 297" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:100%;">${recolorSvgContent(a.svg, a.color)}</svg>` : '';
    div.innerHTML = `<div style="width:18px;height:24px;border:1px solid #ddd;border-radius:2px;overflow:hidden;flex-shrink:0;background:#fff;">${thumbSvg}</div>
      <div class="cmarg-active-item-name">${esc(a.name)}</div>
      <div class="cmarg-active-pages">pg: ${esc(a.pages)}</div>
      <button class="cc-swatch-btn cc-sm" title="Change colour" onclick="openColorChooserDynamic(this,'changeCmargColor',${i})"><span class="cc-swatch-fill" style="background:${a.color}"></span></button>
      <input type="color" value="${a.color}" style="display:none;" oninput="changeCmargColor(${i},this.value)"/>
      <button class="cmarg-remove-btn" onclick="removeCmarg(${i})" title="Remove">
        <span class="material-symbols-outlined" style="font-size:15px;">close</span>
      </button>`;
    list.appendChild(div);
  });
}




function parseCmargPages(str, totalPages) {
  if (!str || str.trim() === 'all' || str.trim() === '') {
    return new Set(Array.from({length: totalPages}, (_, i) => i + 1));
  }
  const set = new Set();
  str.split(',').forEach(part => {
    part = part.trim();
    if (part.includes('-')) {
      const [a, b] = part.split('-').map(Number);
      for (let i = a; i <= b; i++) if (i >= 1 && i <= totalPages) set.add(i);
    } else {
      const n = parseInt(part);
      if (!isNaN(n) && n >= 1 && n <= totalPages) set.add(n);
    }
  });
  return set;
}

function recolorSvgContent(svgStr, color) {
  // Strip outer <svg> tag to get inner content only
  const inner = svgStr.replace(/<svg[^>]*>/i, '').replace(/<\/svg>\s*$/i, '');
  let result = inner
    .replace(/fill="(?!none)[^"]*"/gi, `fill="${color}"`)
    .replace(/stroke="(?!none)[^"]*"/gi, `stroke="${color}"`)
    .replace(/fill:\s*(?!none)[^;}"]+/gi, `fill:${color}`)
    .replace(/stroke:\s*(?!none)[^;}"]+/gi, `stroke:${color}`)
    .replace(/fill="currentColor"/gi, `fill="${color}"`)
    .replace(/stroke="currentColor"/gi, `stroke="${color}"`);
  // If nothing was colored, inject fill on all shape elements
  if (!result.match(/fill="/i) && !result.match(/stroke="/i)) {
    result = result.replace(/(<(?:path|rect|circle|ellipse|polygon|polyline|line)[^>]*?)(\/?>)/gi,
      (m, pre, end) => pre + ` fill="${color}"` + end);
  }
  return result;
}

function applyPageMarginDesigns() {
  document.querySelectorAll('#editorArea .page-margin-overlay').forEach(el => el.remove());
  if (!CMARG.enabled || CMARG.active.length === 0) return;

  const pages = document.querySelectorAll('#editorArea .page');
  const total = pages.length;

  pages.forEach((page, idx) => {
    const pageNum = idx + 1;
    const applicable = CMARG.active.filter(a => parseCmargPages(a.pages, total).has(pageNum));
    if (applicable.length === 0) return;

    const overlay = document.createElement('div');
    overlay.className = 'page-margin-overlay';

    applicable.forEach(a => {
      if (!a.svg) return;
      const vbMatch = a.svg.match(/viewBox="([^"]+)"/i);
      const vb = vbMatch ? vbMatch[1] : '0 0 210 297';
      const recolored = recolorSvgContent(a.svg, a.color);
      const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svgEl.setAttribute('viewBox', vb);
      svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      svgEl.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
      svgEl.innerHTML = recolored;
      overlay.appendChild(svgEl);
    });

    page.appendChild(overlay);
  });
}

/* ═══════════════════════════════════════════════════════
   CUSTOM TABLE DESIGNS (CTAB)
   Fetches design presets from ctab.json. Each design maps a
   colour code to one or more spreadsheet-style cell refs, e.g.:
   { "id":"ocean", "name":"Ocean Blue",
     "cells": { "#1976d2":"A1-C1,A3", "#e3f2fd":"A2-C2" } }
   Refs support single cells (A1), row ranges (A1-C1), column
   ranges (A1-A3) and rectangular ranges (A1-B2). Cells outside
   the current table's rows/cols are simply skipped, and the
   design is re-applied whenever the table is resized so it
   always renders whatever it has.
═══════════════════════════════════════════════════════ */
const CTAB = {
  enabled: false,
  library: [],          // fetched from ctab.json
  custom: [],           // reserved for future user-defined designs
  activeDesign: null,    // {id, name, cells, map}
  defaultDesignId: (function(){ try { return localStorage.getItem('sc_ctab_default') || null; } catch(e){ return null; } })(),
  _libraryLoaded: false,
  _selectedId: null,
};

/* ── Spreadsheet-style cell reference parsing ── */
function ctabColToIndex(letters) {
  let n = 0;
  const s = String(letters).toUpperCase();
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i) - 64; // 'A' -> 1
    if (code < 1 || code > 26) return -1;
    n = n * 26 + code;
  }
  return n - 1; // 0-indexed
}
function ctabParseRef(ref) {
  const m = String(ref).trim().match(/^([A-Za-z]+)(\d+)$/);
  if (!m) return null;
  const c = ctabColToIndex(m[1]);
  const r = parseInt(m[2], 10) - 1;
  if (c < 0 || r < 0 || isNaN(r)) return null;
  return { r, c };
}
// "A1" -> [{r,c}]; "A1-C1" / "A1-A3" / "A1-B2" -> full rectangle between the two corners
function ctabParseRange(part) {
  const bits = String(part).trim().split('-').map(s => s.trim()).filter(Boolean);
  if (bits.length === 1) {
    const a = ctabParseRef(bits[0]);
    return a ? [a] : [];
  }
  if (bits.length === 2) {
    const a = ctabParseRef(bits[0]), b = ctabParseRef(bits[1]);
    if (!a || !b) return [];
    const out = [];
    for (let r = Math.min(a.r, b.r); r <= Math.max(a.r, b.r); r++) {
      for (let c = Math.min(a.c, b.c); c <= Math.max(a.c, b.c); c++) out.push({ r, c });
    }
    return out;
  }
  return [];
}
// "A1-A3,B1,C2-C3" -> flattened list of {r,c}, accepts an array of ref strings too
function ctabParseCellList(strOrArr) {
  const str = Array.isArray(strOrArr) ? strOrArr.join(',') : String(strOrArr || '');
  const out = [];
  str.split(',').forEach(part => { if (part.trim()) out.push(...ctabParseRange(part)); });
  return out;
}
