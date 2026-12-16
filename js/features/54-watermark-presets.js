'use strict';
/* ═══════════════════════════════════════════════════════
   WATERMARK PRESETS
   - Presets live on this device (IndexedDB "scWatermarks").
   - "New watermark" opens a blank, background-less one-page document (#newwatermarkl / #newwatermarkd).
     Its Export button becomes "Save watermark": the page is rendered to a transparent image and stored.
   - In a document: pick a preset, pages and opacity, Apply. The image goes on a layer above the page
     (.sc-wm-layer), saved with the document as `wmLayers`. Watermarks are not editable once saved.
═══════════════════════════════════════════════════════ */
/* inline SVGs in the editor's own .pic wrapper, no Google Material Symbols glyphs */
const WM_ICO = {
  check_circle: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
  delete: '<path d="M4 7h16M10 7V4.5h4V7M6 7l1 12.5h10L18 7M10 11v5M14 11v5"/>',
  water_drop: '<path d="M12 3.5c3.6 4.2 6 7 6 10.2a6 6 0 0 1-12 0c0-3.2 2.4-6 6-10.2z"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
};
function wmSvg(n, sz) { return '<span class="material-symbols-outlined pic" style="font-size:' + sz + 'px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + WM_ICO[n] + '</svg></span>'; }
const WM = { selected: null, list: [], bake: {} };
const _wmAccent = 'hsl(calc(var(--sc-h,210) + -0.2) calc(78.7% * var(--sc-s,1)) calc(46.1% + var(--sc-l,0%) * 1))';

/* ── storage ── */
let _wmDbP = null;
function wmDb() {
  return _wmDbP || (_wmDbP = new Promise((res, rej) => {
    const r = indexedDB.open('scWatermarks', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('presets', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
}
function wmTx(mode, fn) {
  return wmDb().then(db => new Promise((res, rej) => {
    const t = db.transaction('presets', mode);
    const req = fn(t.objectStore('presets'));
    t.oncomplete = () => res(req && req.result);
    t.onerror = () => rej(t.error);
  }));
}
const wmDbAll = () => wmTx('readonly', s => s.getAll()).then(a => (a || []).sort((x, y) => y.created - x.created));
const wmDbPut = rec => wmTx('readwrite', s => s.put(rec));
const wmDbDel = id => wmTx('readwrite', s => s.delete(id));
let _wmBC = null;
try { _wmBC = new BroadcastChannel('scWatermarks'); _wmBC.onmessage = () => wmRenderList(); } catch (e) {}
window.addEventListener('focus', () => { if (document.getElementById('wmPresetList')) wmRenderList(); });

/* ── sidebar panel ── */
/* ── watermarks in this document (imported ones too, even if not in this device's library) ── */
function wmRenderActive() {
  const sec = document.getElementById('wmActiveSection'), list = document.getElementById('wmActiveList');
  if (!sec || !list) return;
  const found = new Map();
  pgAllPages().forEach((p, i) => {
    const l = _wmLayer(p, false);
    if (l) l.querySelectorAll('img').forEach(im => {
      const id = im.getAttribute('data-wm') || '';
      if (!found.has(id)) found.set(id, { src: im.src, name: im.getAttribute('data-wm-name'), pages: [] });
      found.get(id).pages.push(i + 1);
    });
  });
  sec.style.display = found.size ? 'block' : 'none';
  list.innerHTML = '';
  found.forEach((w, id) => {
    const row = document.createElement('div'); row.className = 'cmarg-active-item';
    const th = document.createElement('div');
    th.style.cssText = 'width:18px;height:24px;border:1px solid #ddd;border-radius:2px;overflow:hidden;flex-shrink:0;background:#fff';
    const img = document.createElement('img'); img.src = w.src; img.alt = ''; img.style.cssText = 'width:100%;height:100%;object-fit:contain';
    th.appendChild(img);
    const nm = document.createElement('div'); nm.className = 'cmarg-active-item-name';
    nm.textContent = w.name || (WM.list.find(x => x.id === id) || {}).name || 'Watermark';
    const pg = document.createElement('div'); pg.className = 'cmarg-active-pages'; pg.textContent = 'pg: ' + w.pages.join(',');
    const rm = document.createElement('button'); rm.type = 'button'; rm.className = 'cmarg-remove-btn'; rm.title = 'Remove';
    rm.innerHTML = wmSvg('close', 15);
    rm.onclick = () => {
      pgAllPages().forEach(p => {
        const l = _wmLayer(p, false); if (!l) return;
        l.querySelectorAll('img').forEach(i => { if ((i.getAttribute('data-wm') || '') === id) i.remove(); });
        if (!l.children.length) l.remove();
      });
      scheduleAutoSave(); wmRenderActive();
    };
    row.append(th, nm, pg, rm);
    list.appendChild(row);
  });
}
// pages can be added, deleted or reloaded at any time, so refresh when the Watermark section is opened
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[onclick^="toggleWatermarkExpand"]')) wmRenderList(); });

async function wmRenderList() {
  const box = document.getElementById('wmPresetList');
  if (!box) return;
  try { WM.list = await wmDbAll(); } catch (e) { WM.list = []; }
  if (WM.selected && !WM.list.some(p => p.id === WM.selected)) WM.selected = null;
  box.innerHTML = '';
  wmRenderActive();
  if (!WM.list.length) {
    const d = document.createElement('div');
    d.className = 'cmarg-empty';
    d.textContent = 'No watermarks yet';
    box.appendChild(d);
  }
  WM.list.forEach(p => {
    const row = document.createElement('div');
    row.className = 'cmarg-item' + (p.id === WM.selected ? ' selected' : '');
    const th = document.createElement('div');
    th.className = 'cmarg-item-thumb';
    const img = document.createElement('img');
    img.src = p.thumb; img.alt = '';
    img.style.cssText = 'width:100%;height:100%;object-fit:contain';
    th.appendChild(img);
    const info = document.createElement('div');
    info.className = 'cmarg-item-info';
    const nm = document.createElement('div'); nm.className = 'cmarg-item-name'; nm.textContent = p.name;
    const sub = document.createElement('div'); sub.className = 'cmarg-item-id'; sub.textContent = p.pw + ' \u00d7 ' + p.ph + ' cm';
    info.append(nm, sub);
    const ck = document.createElement('span');
    ck.className = 'cmarg-item-check'; ck.style.display = 'flex'; ck.innerHTML = wmSvg('check_circle', 18);
    const del = document.createElement('button');
    del.className = 'cmarg-remove-btn'; del.title = 'Delete watermark';
    del.innerHTML = wmSvg('delete', 16);
    del.onclick = async e => { e.stopPropagation(); await wmDbDel(p.id); delete WM.bake[p.id]; if (WM.selected === p.id) WM.selected = null; try { _wmBC && _wmBC.postMessage(1); } catch (_) {} wmRenderList(); };
    row.onclick = () => { WM.selected = (WM.selected === p.id ? null : p.id); wmRenderList(); };
    row.append(th, info, ck, del);
    box.appendChild(row);
  });
  const selRow = document.getElementById('wmSelectionRow');
  if (selRow) selRow.style.display = WM.selected ? 'block' : 'none';
  const lg = document.getElementById('wmLegacyRow');
  const t = document.getElementById('watermarkText');
  if (lg && t) lg.style.display = t.value.trim() ? '' : 'none';
}

function wmNewDesign() {
  const w = window.open(location.pathname + '#newwatermark' + (document.body.classList.contains('dark') ? 'd' : 'l'), '_blank');
  if (!w) showToast('Allow pop-ups to create a watermark', 'error');
}

function wmClearLegacy() {
  const t = document.getElementById('watermarkText');
  if (t) { t.value = ''; updateWatermark(); }
  wmRenderList();
}

function _wmTargets() {
  const pages = pgAllPages();
  const raw = (document.getElementById('wmPages').value || '').trim();
  if (!raw) return pages;
  const set = new Set();
  raw.split(/[,\s]+/).filter(Boolean).forEach(tok => {
    const m = /^(\d+)(?:-(\d+))?$/.exec(tok);
    if (!m) return;
    let a = +m[1], b = m[2] ? +m[2] : a;
    if (a > b) [a, b] = [b, a];
    for (let i = Math.max(1, a); i <= Math.min(pages.length, b); i++) set.add(i);
  });
  return pages.filter((_, i) => set.has(i + 1));
}

function _wmLayer(page, create) {
  let l = page.querySelector(':scope > .sc-wm-layer');
  if (!l && create) {
    l = document.createElement('div');
    l.className = 'sc-wm-layer';
    l.setAttribute('contenteditable', 'false');
    l.setAttribute('data-undo-ignore', '');
    l.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;user-select:none;z-index:4;';
    page.appendChild(l);
  }
  return l;
}

/* Bake the opacity into the pixels so every exporter (PDF, JPG, DOCX, print) shows the same thing */
function _wmBake(rec, op) {
  const key = rec.id + '@' + op;
  if (WM.bake[key]) return Promise.resolve(WM.bake[key]);
  if (op >= 1) return Promise.resolve(rec.png);
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const x = c.getContext('2d'); x.globalAlpha = op; x.drawImage(im, 0, 0);
      const u = c.toDataURL('image/png'); WM.bake = {}; WM.bake[key] = u; res(u);
    };
    im.onerror = () => rej(new Error('Could not read the watermark'));
    im.src = rec.png;
  });
}

async function wmApply() {
  if (!WM.selected) { showToast('Choose a watermark first', 'error'); return; }
  const rec = WM.list.find(p => p.id === WM.selected);
  if (!rec) return;
  const targets = _wmTargets();
  if (!targets.length) { showToast('No matching pages', 'error'); return; }
  const op = Math.max(0.05, Math.min(1, (+document.getElementById('wmOpacity').value || 20) / 100));
  try {
    await wmApplyTo(rec, targets, op);
    scheduleAutoSave();
    showToast('Watermark applied to ' + targets.length + ' page' + (targets.length !== 1 ? 's' : ''), 'success');
  } catch (e) { showToast(e.message || 'Apply failed', 'error'); }
}

async function wmApplyTo(rec, targets, op) {
  const url = await _wmBake(rec, op);
  targets.forEach(pg => {
    const layer = _wmLayer(pg, true);
    layer.querySelectorAll('img[data-wm="' + rec.id + '"]').forEach(i => i.remove());
    const im = document.createElement('img');
    im.className = 'sc-wm-img'; im.src = url; im.alt = ''; im.draggable = false;
    im.setAttribute('data-wm', rec.id);
    im.setAttribute('data-wm-name', rec.name);
    im.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;display:block;pointer-events:none;';
    layer.appendChild(im);
  });
  wmRenderActive();
}

function wmRemove() {
  const targets = _wmTargets();
  let n = 0;
  targets.forEach(pg => {
    const layer = _wmLayer(pg, false);
    if (!layer) return;
    const sel = WM.selected ? 'img[data-wm="' + WM.selected + '"]' : 'img';
    layer.querySelectorAll(sel).forEach(i => { i.remove(); n++; });
    if (!layer.children.length) layer.remove();
  });
  if (n) scheduleAutoSave();
  wmRenderActive();
  showToast(n ? 'Watermark removed' : 'Nothing to remove', n ? 'success' : 'info');
}

/* ── persistence in .scd ── */
function wmCollectLayers() {
  const arr = pgAllPages().map(p => { const l = _wmLayer(p, false); return l ? l.innerHTML : ''; });
  return arr.some(Boolean) ? arr : undefined;
}
function wmRestoreLayers(arr) {
  if (Array.isArray(arr)) pgAllPages().forEach((p, i) => {
    if (!arr[i]) return;
    // the file is untrusted: parse it inertly and rebuild only embedded images
    const src = new DOMParser().parseFromString(String(arr[i]), 'text/html');
    src.querySelectorAll('img').forEach(o => {
      const url = o.getAttribute('src') || '';
      if (!/^data:image\/png;base64,/i.test(url)) return;
      const im = document.createElement('img');
      im.className = 'sc-wm-img'; im.src = url; im.alt = ''; im.draggable = false;
      ['data-wm', 'data-wm-name'].forEach(k => { if (o.hasAttribute(k)) im.setAttribute(k, o.getAttribute(k).replace(/["\\]/g, '')); });
      im.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;display:block;pointer-events:none;';
      _wmLayer(p, true).appendChild(im);
    });
  });
  wmRenderActive();
}
/* structured PDF: draw the layer image on top of the page */
function wmPdfOverlay(pdf, pageEl, wMm, hMm) {
  const layer = _wmLayer(pageEl, false);
  if (!layer) return;
  layer.querySelectorAll('img').forEach(im => { try { pdf.addImage(im.src, 'PNG', 0, 0, wMm, hMm); } catch (e) {} });
}

/* ── design session: hide everything that could break a watermark ── */
const WM_BANNED_WIDGETS = ['importbtn', 'exportbtn', 'printbtn', 'iobtn', 'pageset', 'pages'];
function wmLockDesign() {
  const sec = ['toggleWatermarkExpand', 'SCCollab'].map(f => '.sb-section:has(> .aw-header[onclick^="' + f + '"])');
  const labels = ['#collabConfigSbSection', '#adminAbilitySbSection', '#adminCollabSbSection', '#collabBanner', '#collabChatDock',
    '#importBtn', '#recBackBtn', '.add-page-btn', '.vw-present-btn', '[data-pgn]',
    '#tbVideoBtn', '#tbAudioBtn', '#tbFormsBtn', '#scPageSrcBtn',
    '.insert-box[onclick*="openVideoModal"]', '.insert-box[onclick*="openAudioModal"]',
    '[onclick*="addPageAfter"]', '[onclick*="addPageBefore"]', '[onclick*="openPageNavigator"]', '.pgx-add', '.apb-choose'];
  WM_BANNED_WIDGETS.forEach(id => labels.push('.ew[data-ew="' + id + '"]', '.ew-menu-box[data-id="' + id + '"]'));
  const st = document.createElement('style');
  st.textContent = sec.concat(labels).map(x => 'body.wm-design ' + x).join(',') + '{display:none !important}';
  document.head.appendChild(st);
  // Shortcuts, widget sets and collages can still call these, so switch them off too
  ['openImportModal', 'openExportModal', 'printDoc', 'addNewPage', 'openVideoModal', 'openAudioModal', 'openFormsMenu', 'openPageSource', 'presentMock', 'openRecentsScreen',
    'addPageAfter', 'addPageBefore', 'pgxAddPageAt', 'pgxAddEnd', 'openPageNavigator']
    .forEach(n => { window[n] = function () { showToast('Not available while making a watermark', 'info'); }; });
  window.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && ['s', 'o', 'p'].includes((e.key || '').toLowerCase())) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
}

/* A watermark is exactly one page. Only that page can hold a certificate: any other page gets no id
   and is removed, however it was created (insert, duplicate, overflow, paste, undo). */
function wmLockPages() {
  const area = document.getElementById('editorArea');
  const pages = () => [...area.querySelectorAll('.page')];
  let keeper = pages()[0];
  if (!keeper) return;
  const id = keeper.getAttribute('data-auth') || certGenId();
  const certify = () => {
    // undo/redo can replace the page element, so fall back to the one carrying our id
    if (!keeper.isConnected) keeper = pages().find(p => p.getAttribute('data-auth') === id) || pages()[0] || keeper;
    pages().forEach(p => { if (p !== keeper) p.removeAttribute('data-auth'); });
    keeper.setAttribute('data-auth', id);
    CERT.list = [id];
    CERT._bootstrapped = true;
  };
  window.certEnforce = function () {
    certify();
    const extra = pages().filter(p => p !== keeper);
    if (!extra.length) return;
    extra.forEach(p => (p.closest('.page-outer') || p).remove());
    S.pageCount = pages().length;
    _refreshPageState();
  };
  window.certResyncAll = certify;
  window.certMintForPage = function () { setTimeout(window.certEnforce, 0); return null; };
  window.pgxDuplicatePages = function () { return []; };
  new MutationObserver(() => { if (pages().some(p => p !== keeper)) window.certEnforce(); })
    .observe(area, { childList: true, subtree: true });
  window.certEnforce();
}

/* ── design session (#watermarkl / #watermarkd) ── */
async function checkWatermarkHash() {
  const h = location.hash.toLowerCase();
  if (h !== '#newwatermark' && h !== '#newwatermarkl' && h !== '#newwatermarkd') return false;
  await waitForSugarcaneAddons();
  document.getElementById('loadingScreen').style.display = 'none';
  document.body.classList.add('wm-design');
  wmLockDesign();
  document.getElementById('editorContainer').style.display = 'flex';
  initEditor();
  if (!_currentDocId) _currentDocId = genId();
  _currentDocIsLive = true;
  // A watermark session never touches Recents
  window.scheduleAutoSave = function () {};
  window.dbSaveCurrent = async function () {};
  if (h === '#newwatermarkd') { document.body.classList.add('dark'); document.documentElement.classList.add('dark'); }
  else if (h === '#newwatermarkl') { document.body.classList.remove('dark'); document.documentElement.classList.remove('dark'); }
  history.replaceState(null, '', location.pathname);
  document.title = 'New watermark';
  const t = document.getElementById('docTitle'); if (t) t.value = 'New watermark';
  updateBackground();
  if (typeof setPagination === 'function') { setPagination('manual', true); window.setPagination = function () {}; }
  wmLockPages();
  const b = document.getElementById('exportBtn');
  if (b) {
    b.innerHTML = wmSvg('water_drop', 18) + 'Save watermark';
    b.removeAttribute('onclick'); b.onclick = wmSaveDesign;
    const c = document.createElement('button');
    c.type = 'button'; c.id = 'wmCancelBtn'; c.className = 'action-btn secondary';
    c.innerHTML = wmSvg('close', 18) + 'Cancel';
    // a tab opened by hand cannot close itself, so go back to the normal editor
    c.onclick = () => { window.close(); setTimeout(() => location.replace(location.pathname), 200); };
    b.before(c);
  }
  return true;
}

async function wmSaveDesign() {
  const pages = pgAllPages();
  const page = pages[0];
  if (!page) return;
  const name = ((document.getElementById('docTitle') || {}).value || '').trim() || 'Watermark';
  if (pages.length > 1) showToast('Only the first page is saved as a watermark', 'info');
  showToast('Saving watermark…', 'info');
  const prevShadow = page.style.boxShadow;
  page.style.boxShadow = 'none';
  try {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    const sel = window.getSelection(); if (sel) sel.removeAllRanges();
    await delay(60);
    const skip = ['page-margin-overlay', 'page-scale-ruler', 'ruler-corner', 'watermark', 'page-num-stamp', 'resize-handle', 'image-resize-handle', 'page-break-ui'];
    const canvas = await h2c(page, {
      scale: 2, backgroundColor: null, useCORS: true, allowTaint: true, logging: false,
      ignoreElements: n => !!(n.classList && skip.some(c => n.classList.contains(c)))
    });
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let any = false;
    for (let i = 3; i < d.length; i += 4) { if (d[i] > 0) { any = true; break; } }
    if (!any) { showToast('The page is empty. Add some text or shapes first.', 'error'); return; }
    const tw = 200, th = Math.round(canvas.height * tw / canvas.width);
    const tc = document.createElement('canvas'); tc.width = tw; tc.height = th;
    tc.getContext('2d').drawImage(canvas, 0, 0, tw, th);
    const dim = pgOf(page);
    const rec = {
      id: 'wm_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name, png: canvas.toDataURL('image/png'), thumb: tc.toDataURL('image/png'),
      pw: dim.w, ph: dim.h, created: Date.now()
    };
    await wmDbPut(rec);
    try { _wmBC && _wmBC.postMessage(1); } catch (e) {}
    showToast('Watermark saved. You can close this tab.', 'success');
    setTimeout(() => { try { window.close(); } catch (e) {} }, 1000);
  } catch (e) {
    console.error('[watermark]', e);
    showToast('Could not save the watermark: ' + (e.message || e), 'error');
  } finally { page.style.boxShadow = prevShadow; }
}

document.addEventListener('DOMContentLoaded', () => { wmRenderList(); });
