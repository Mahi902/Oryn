'use strict';
/* ═══════════════════════════════════════════════════════
   PAGE BINDING
═══════════════════════════════════════════════════════ */

/* ───────── Pagination: Manual (default) / Auto ───────── */
const PGN = { mode: 'manual', busy: false };
function setPagination(m, silent) {
  PGN.mode = m === 'auto' ? 'auto' : 'manual';
  document.querySelectorAll('#pgnRow .vw-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.pgn === PGN.mode));
  if (!silent) { try { localStorage.setItem('sc_pagination', PGN.mode); } catch (e) {} }
  if (PGN.mode === 'auto') autoPaginateAll();
}
window.addEventListener('load', () => {
  let m = 'manual'; try { m = localStorage.getItem('sc_pagination') === 'auto' ? 'auto' : 'manual'; } catch (e) {}
  if (m === 'auto') setPagination('auto', true);
});
function _pgnOverflows(c) { return c.scrollHeight > c.clientHeight + 1; }
function _pgnNextContent(c, create) {
  const outer = c.closest('.page-outer');
  let nx = outer && outer.nextElementSibling;
  while (nx && !nx.classList.contains('page-outer')) nx = nx.nextElementSibling;
  if (nx) return nx.querySelector('.page-content');
  if (!create) return null;
  const uid = Date.now() + '_' + Math.floor(Math.random() * 9999);
  const no = _buildPageOuter(uid);
  pgInherit(no.querySelector('.page'), c.closest('.page'));
  outer.after(no);
  certMintForPage(no.querySelector('.page'));
  _refreshPageState();
  return no.querySelector('.page-content');
}
function _pgnSplitText(c, blk) {
  /* split a text-only block so the part that fits stays; returns the overflow remainder block or null */
  if (!blk || blk.nodeType !== 1 || ![...blk.childNodes].every(n => n.nodeType === 3)) return null;
  const full = blk.textContent, words = full.split(/(\s+)/);
  if (words.length < 3) return null;
  let lo = 0, hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    blk.textContent = words.slice(0, mid).join('');
    if (_pgnOverflows(c)) hi = mid - 1; else lo = mid;
  }
  if (lo <= 0) { blk.textContent = full; return null; }
  const rest = words.slice(lo).join('').replace(/^\s+/, '');
  blk.textContent = words.slice(0, lo).join('').replace(/\s+$/, '');
  if (!rest) return null;
  const nb = blk.cloneNode(false); nb.removeAttribute('id'); nb.textContent = rest;
  return nb;
}
function autoPaginate(c) {
  if (PGN.mode !== 'auto' || PGN.busy || !c || !_pgnOverflows(c)) return;
  PGN.busy = true;
  const sel = window.getSelection();
  let an = sel && sel.rangeCount ? sel.anchorNode : null, ao = sel && sel.rangeCount ? sel.anchorOffset : 0;
  const hadFocus = an && c.contains(an);
  let touched = [];
  try {
    let guard = 400;
    while (_pgnOverflows(c) && guard--) {
      const last = c.lastChild;
      if (!last) break;
      const next = _pgnNextContent(c, true);
      if (!next) break;
      if (c.childNodes.length === 1 || !c.firstChild || c.firstChild === last) {
        const rest = _pgnSplitText(c, last);
        if (!rest) break;
        next.insertBefore(rest, next.firstChild);
        /* caret was at the end of the split text */
        if (hadFocus && an && last.contains(an)) { an = rest.firstChild; ao = Math.min(ao, rest.textContent.length); }
      } else {
        next.insertBefore(last, next.firstChild);
      }
      if (touched.indexOf(next) < 0) touched.push(next);
    }
  } finally { PGN.busy = false; }
  bindPages();
  touched.forEach(t => autoPaginate(t));
  if (hadFocus && an && document.contains(an)) {
    const host = (an.nodeType === 1 ? an : an.parentElement).closest('.page-content');
    if (host && host !== c) {
      host.focus();
      try { const r = document.createRange(); r.setStart(an, Math.min(ao, an.nodeType === 3 ? an.length : an.childNodes.length)); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); } catch (e) {}
      try { host.closest('.page-outer').scrollIntoView({ block: 'nearest' }); } catch (e) {}
    }
  }
  try { updatePageIndicator(); renderPageNumbers(); } catch (e) {}
}
function autoPaginateAll() {
  if (PGN.mode !== 'auto') return;
  document.querySelectorAll('#editorArea .page-content').forEach(c => autoPaginate(c));
}

function _pgnIsEmpty(c) { return !c.querySelector('img,table,hr,canvas,svg,iframe,video,.fw-field') && !c.textContent.trim(); }
function _pgnPrevContent(c) {
  const outer = c.closest('.page-outer');
  let pv = outer && outer.previousElementSibling;
  while (pv && !pv.classList.contains('page-outer')) pv = pv.previousElementSibling;
  return pv ? pv.querySelector('.page-content') : null;
}
function _pgnRemovePage(c) {
  const outer = c.closest('.page-outer');
  if (!outer || document.querySelectorAll('#editorArea .page-outer').length < 2) return false;
  outer.remove();
  S.pageCount = document.querySelectorAll('#editorArea .page').length;
  try { _refreshPageState(); } catch (e) {}
  return true;
}
function _pgnPullText(cur, f) {
  if (f.nodeType !== 1 || ![...f.childNodes].every(n => n.nodeType === 3)) return false;
  const words = f.textContent.split(/(\s+)/);
  if (words.length < 3) return false;
  const nb = f.cloneNode(false); nb.removeAttribute('id'); cur.appendChild(nb);
  let lo = 0, hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    nb.textContent = words.slice(0, mid).join('');
    if (_pgnOverflows(cur)) hi = mid - 1; else lo = mid;
  }
  if (lo <= 0) { nb.remove(); return false; }
  nb.textContent = words.slice(0, lo).join('').replace(/\s+$/, '');
  const rest = words.slice(lo).join('').replace(/^\s+/, '');
  if (rest) f.textContent = rest; else f.remove();
  return true;
}
function autoPull(c) {
  if (PGN.mode !== 'auto' || PGN.busy) return;
  PGN.busy = true;
  let changed = false;
  try {
    let cur = c, guard = 200;
    while (cur && guard--) {
      if (_pgnOverflows(cur)) break;
      const next = _pgnNextContent(cur, false);
      if (!next) break;
      let moved = false, full = false;
      while (next.firstChild) {
        const f = next.firstChild;
        if (f.nodeType === 3 && !f.textContent.trim()) { f.remove(); continue; }
        cur.appendChild(f);
        if (_pgnOverflows(cur)) {
          cur.removeChild(f); next.insertBefore(f, next.firstChild);
          if (_pgnPullText(cur, f)) moved = true;
          full = true; break;
        }
        moved = true;
      }
      if (moved) changed = true;
      if (_pgnIsEmpty(next)) { if (_pgnRemovePage(next)) { changed = true; if (full) break; continue; } }
      if (!moved) break;
      cur = next;
    }
  } finally { PGN.busy = false; }
  if (changed) { try { bindPages(); updatePageIndicator(); renderPageNumbers(); scheduleAutoSave(); } catch (e) {} }
}
function autoReflow(c) { autoPaginate(c); if (c.isConnected) autoPull(c); }
function autoBackspace(e, c) {
  if (PGN.mode !== 'auto' || e.key !== 'Backspace' || e.ctrlKey || e.metaKey || e.altKey) return;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed || !c.contains(sel.anchorNode)) return;
  const r = document.createRange(); r.selectNodeContents(c); r.setEnd(sel.anchorNode, sel.anchorOffset);
  if (r.toString() !== '' || r.cloneContents().querySelector('img,table,hr,.fw-field')) return;
  const prev = _pgnPrevContent(c);
  if (!prev) return;
  e.preventDefault();
  const place = (node, off) => { prev.focus(); const rg = document.createRange(); rg.setStart(node, off); rg.collapse(true); sel.removeAllRanges(); sel.addRange(rg); };
  if (_pgnIsEmpty(c)) {
    _pgnRemovePage(c);
    const end = document.createRange(); end.selectNodeContents(prev); end.collapse(false);
    prev.focus(); sel.removeAllRanges(); sel.addRange(end);
  } else {
    const lastP = prev.lastChild, first = c.firstChild;
    const textOnly = n => n && n.nodeType === 1 && [...n.childNodes].every(x => x.nodeType === 3 || (x.nodeName === 'BR'));
    if (textOnly(lastP) && textOnly(first) && lastP.tagName === first.tagName) {
      const len = lastP.textContent.length;
      const txt = first.textContent;
      lastP.querySelectorAll('br').forEach(b => b.remove());
      const tn = document.createTextNode(lastP.textContent + txt);
      lastP.textContent = ''; lastP.appendChild(tn); first.remove();
      place(tn, Math.min(len, tn.length));
    } else {
      const end = document.createRange(); end.selectNodeContents(prev); end.collapse(false);
      prev.focus(); sel.removeAllRanges(); sel.addRange(end);
    }
  }
  autoReflow(prev);
  try { scheduleAutoSave(); updateWordCount(); } catch (er) {}
}

/* Insert-menu switch labels: scroll only when the full text doesn't fit */
(function () {
  function fit() {
    document.querySelectorAll('#insertDropdown .sc-ov-row .sc-ov-t').forEach(t => {
      const sp = t.firstElementChild; if (!sp) return;
      if (!t.dataset.txt) t.dataset.txt = sp.textContent.split('\u2003')[0];
      const txt = t.dataset.txt;
      t.classList.add('fit'); sp.textContent = txt;
      if (!t.clientWidth) return;
      if (sp.scrollWidth > t.clientWidth) { t.classList.remove('fit'); sp.textContent = txt + '\u2003\u2003' + txt + '\u2003\u2003'; }
    });
  }
  function watch() {
    const dd = document.getElementById('insertDropdown'); if (!dd) return;
    new MutationObserver(() => { if (dd.style.display !== 'none') requestAnimationFrame(fit); }).observe(dd, { attributes: true, attributeFilter: ['style', 'class'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
  window.addEventListener('resize', () => { try { fit(); } catch (e) {} });
})();

function bindPages() {
  document.querySelectorAll('#editorArea .page-content').forEach(el => {
    if (el._bound) return;
    el._bound = true;
    el.addEventListener('input', (e) => {
      updateWordCount();
      checkContent();
      document.querySelectorAll('#editorArea .page-content hr').forEach(wireHr);
      if (AW.spellCheck || AW.wordPred) onPageInputAW(e);
      scheduleAutoSave();
      _pgmgrRefreshStats();
      if (PGN.mode === 'auto') autoReflow(el);
    });
    el.addEventListener('keydown', e => autoBackspace(e, el));
    el.addEventListener('paste', e => { onPaste(e); if (PGN.mode === 'auto') setTimeout(() => autoReflow(el), 60); });
    el.addEventListener('keyup', syncFontSz);
    el.addEventListener('mouseup', syncFontSz);
    el.querySelectorAll('img').forEach(wireImg);
    el.querySelectorAll('.fw-field').forEach(wireFormField);
  });
  // Also bind header/footer areas
  document.querySelectorAll('#editorArea .page-header-area, #editorArea .page-footer-area').forEach(el => {
    if (el._bound) return;
    el._bound = true;
    el.contentEditable = 'false'; // Not editable by default; only via modal
  });
  initHoldDetection();
}

/* ═══════════════════════════════════════════════════════
   OVERFLOW CHECK
═══════════════════════════════════════════════════════ */
function startOverflowCheck() {
  setInterval(() => {
    const over = [...document.querySelectorAll('#editorArea .page-content')].some(p => _lazyCheck(p) && p.scrollHeight > p.clientHeight + 6);
    document.getElementById('overflowAlert').style.display = over ? 'block' : 'none';
    checkOverlappingPages();
    _pgmgrRefreshStats();
  }, 900);
}

/* =========================================================
   OVERLAPPING PAGES
   ========================================================= */
const OP = { _panelOpen: false };

function checkOverlappingPages() {
  const pages = [...document.querySelectorAll('#editorArea .page-content')];
  const overflowPages = pages
    .map((pc, idx) => ({ el: pc, index: idx, pageNum: idx + 1 }))
    .filter(p => _lazyCheck(p.el) && p.el.scrollHeight > p.el.clientHeight + 6);
  const section = document.getElementById('opSection');
  const badge   = document.getElementById('opBadge');
  if (!section) return;
  if (overflowPages.length > 0) {
    section.style.display = 'block';
    if (badge) badge.textContent = overflowPages.length;
    if (OP._panelOpen) _renderOPList(overflowPages);
  } else {
    section.style.display = 'none';
    if (OP._panelOpen) {
      OP._panelOpen = false;
      const panel   = document.getElementById('opPanel');
      const chevron = document.getElementById('opChevron');
      if (panel)   panel.style.display = 'none';
      if (chevron) chevron.style.transform = '';
    }
  }
}

function toggleOverlappingPages() {
  OP._panelOpen = !OP._panelOpen;
  const panel   = document.getElementById('opPanel');
  const chevron = document.getElementById('opChevron');
  if (!panel) return;
  panel.style.display = OP._panelOpen ? 'block' : 'none';
  if (chevron) chevron.style.transform = OP._panelOpen ? 'rotate(180deg)' : '';
  if (OP._panelOpen) {
    const pages = [...document.querySelectorAll('#editorArea .page-content')];
    const over = pages.map((pc, idx) => ({ el: pc, index: idx, pageNum: idx + 1 }))
                      .filter(p => _lazyCheck(p.el) && p.el.scrollHeight > p.el.clientHeight + 6);
    _renderOPList(over);
  }
}

function _renderOPList(overflowPages) {
  const list = document.getElementById('opPageList');
  if (!list) return;
  list.innerHTML = '';
  if (overflowPages.length === 0) {
    list.innerHTML = '<div style="font-size:12px;color:#8E8E93;padding:6px 4px;text-align:center;">No overlapping pages</div>';
    return;
  }
  overflowPages.forEach(p => {
    const overflow = p.el.scrollHeight - p.el.clientHeight;
    const item = document.createElement('div');
    item.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:7px 10px;background:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)) / .07);border:1px solid hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)) / .2);border-radius:8px;cursor:pointer;transition:background .12s;';
    item.onmouseover = () => { item.style.background = 'rgba(211,47,47,.15)'; };
    item.onmouseout  = () => { item.style.background = 'rgba(211,47,47,.07)'; };
    item.innerHTML =
      '<span style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)));">' +
        '<span class="material-symbols-outlined" style="font-size:14px;">article</span>' +
        'Page ' + p.pageNum +
        ' <span style="font-size:10px;font-weight:400;color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(68.7% * var(--sc-rs,1)) calc(67.5% + var(--sc-rl,0%)));">+' + Math.round(overflow) + 'px overflow</span>' +
      '</span>' +
      '<span class="material-symbols-outlined" style="font-size:14px;color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)));">my_location</span>';
    item.addEventListener('click', () => {
      const outer = p.el.closest('.page-outer') || p.el.closest('.page') || p.el;
      outer.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    list.appendChild(item);
  });
}


/* ═══════════════════════════════════════════════════════
   FONT CHOOSER
═══════════════════════════════════════════════════════ */
const FC = {
  scope: 'document',
  selected: 'Default',
  fonts: [],
  savedRange: null,
};

function openFontChooser(scope) {
  const sel = window.getSelection();
  FC.savedRange = (sel && sel.rangeCount) ? sel.getRangeAt(0).cloneRange() : null;
  FC.scope = scope || 'document';
  const scopeRow = document.getElementById('fcScopeRow');
  if (scope === 'selection' && FC.savedRange && !FC.savedRange.collapsed) {
    scopeRow.style.display = 'block';
    document.getElementById('fcScopeDoc').classList.remove('active');
    document.getElementById('fcScopeSel').classList.add('active');
    FC.scope = 'selection';
  } else {
    scopeRow.style.display = 'none';
    FC.scope = 'document';
  }
  _closeAllOverlays('fontChooserModal');
  { const _fm = document.getElementById('fontChooserModal');
    clearTimeout(_fm._scCloseT);
    if (window.scUndockIn) window.scUndockIn(_fm);
    _fm.classList.remove('modal-closing');
    _fm.classList.add('open');
    requestAnimationFrame(() => requestAnimationFrame(() => _fm.classList.add('modal-visible'))); }
  hideTextPopup();
  // Reset to fonts tab
  switchFcTab('fonts');
}

function closeFontChooser() {
  closeMdl('fontChooserModal');
}

function setFcScope(scope) {
  FC.scope = scope;
  document.getElementById('fcScopeDoc').classList.toggle('active', scope === 'document');
  document.getElementById('fcScopeSel').classList.toggle('active', scope === 'selection');
}

function fcSelectFont(name) {
  FC.selected = name;
  const fontPanel = document.getElementById('fcPanelFonts');
  fontPanel.querySelectorAll('.fc-font-item').forEach(el => el.classList.toggle('selected', el.dataset.font === name));
  const family = name === 'Default' ? '' : name;
  if (FC.scope === 'document') {
    S.font = name;
    document.getElementById('selectedFont').textContent = name;
    document.querySelectorAll('#editorArea .page-content').forEach(p => p.style.fontFamily = family);
  } else {
    if (FC.savedRange) {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(FC.savedRange);
      if (family) {
        _applyStyleToRange(FC.savedRange, 'fontFamily', family);
        syncSnippetStyle(FC.savedRange, 'fontFamily', family);
      } else {
        document.execCommand('removeFormat');
      }
    }
  }
  closeFontChooser();
}

function addFcFontOption(name) { _addFcFontOptionCore(name); try { hfPopulateFonts(); } catch (e) {} try { wmPopulateFonts(); } catch (e) {} }
function _addFcFontOptionCore(name) {
  const list = document.getElementById('fcPanelFonts');
  if (!list) return;
  if ([...list.querySelectorAll('.fc-font-item')].some(el => el.dataset.font === name)) return;
  const item = document.createElement('div');
  item.className = 'fc-font-item';
  item.dataset.font = name;
  item.onclick = () => fcSelectFont(name);
  // Delete button (not shown for Default)
  const delBtn = document.createElement('button');
  delBtn.className = 'fc-font-del';
  delBtn.title = 'Remove font';
  delBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:16px">close</span>';
  delBtn.onclick = (e) => { e.stopPropagation(); deleteFcFont(name, item); };
  item.innerHTML = `<span class="fc-font-name" style="font-family:'${name}'">${name}</span><span class="fc-font-preview" style="font-family:'${name}'">Aa</span>`;
  item.appendChild(delBtn);
  list.appendChild(item);
}

function deleteFcFont(name, item) {
  // Remove from S.fonts (uploaded) if present
  if (S.fonts && S.fonts[name]) delete S.fonts[name];
  // Remove from loaded online fonts set
  if (_fcLoadedOnlineFonts) {
    for (const url of _fcLoadedOnlineFonts) {
      if (extractFontNameFromUrl(url) === name) { _fcLoadedOnlineFonts.delete(url); break; }
    }
    localStorage.setItem('sc_loaded_online_fonts', JSON.stringify([..._fcLoadedOnlineFonts]));
  }
  item.remove();
  // If this was the selected font, revert to Default
  if (FC.selected === name) fcSelectFont('Default');
  showToast(`Font "${name}" removed`, 'info');
}

function filterFcFonts(query) {
  const list = document.getElementById('fcPanelFonts');
  if (!list) return;
  const q = query.trim().toLowerCase();
  list.querySelectorAll('.fc-font-item').forEach(item => {
    const font = (item.dataset.font || '').toLowerCase();
    item.style.display = (!q || font.includes(q)) ? '' : 'none';
  });
}

function filterFcOnlineFonts(query) {
  const list = document.getElementById('fcOnlineFontsList');
  if (!list) return;
  const q = query.trim().toLowerCase();
  list.querySelectorAll('.fc-online-item').forEach(item => {
    const name = (item.dataset.fontname || '').toLowerCase();
    item.style.display = (!q || name.includes(q)) ? '' : 'none';
  });
}

async function loadFcCustomUrl() {
  const inp = document.getElementById('fcUrlInp');
  if (!inp) return;
  let url = inp.value.trim();
  if (!url) { showToast('Enter a Google Fonts URL', 'warning'); return; }
  // Accept both embed and CSS2 URLs — normalise to CSS2 API form
  if (url.includes('fonts.google.com/specimen/')) {
    const fam = url.split('/specimen/')[1].split('?')[0].replace(/\+/g,' ');
    url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(fam)}&display=swap`;
  }
  if (!url.startsWith('https://fonts.googleapis.com/')) {
    showToast('Please use a fonts.googleapis.com URL', 'warning'); return;
  }
  const fontName = extractFontNameFromUrl(url);
  if (!fontName) { showToast('Could not detect font name from URL', 'warning'); return; }
  // Check if already loaded
  if ([...(_fcLoadedOnlineFonts || [])].some(u => extractFontNameFromUrl(u) === fontName)) {
    showToast(`"${fontName}" already loaded`, 'info'); return;
  }
  const btn = document.querySelector('.fc-url-btn');
  if (btn) { btn.textContent = '…'; btn.disabled = true; }
  try {
    await injectOnlineFontLink(url, fontName);
    addFcFontOption(fontName);
    if (!_fcLoadedOnlineFonts) _fcLoadedOnlineFonts = new Set();
    _fcLoadedOnlineFonts.add(url);
    localStorage.setItem('sc_loaded_online_fonts', JSON.stringify([..._fcLoadedOnlineFonts]));
    inp.value = '';
    showToast(`Font "${fontName}" loaded`, 'success');
    // If the font is in our online list, refresh to show loaded state
    if (_fcOnlineFonts) renderFcOnlineFonts();
  } catch(e) {
    showToast('Failed to load font', 'error');
  }
  if (btn) { btn.textContent = 'Load'; btn.disabled = false; }
}

function handleFontUpload(input) { const f = input.files[0]; if (f) _loadFontFile(f); input.value = ''; }
function handleFontUploadFc(input) { const f = input.files[0]; if (f) _loadFontFile(f, true); input.value = ''; }

function _loadFontFile(file, autoSelect) { const r = __loadFontFileCore(file, autoSelect); if (SCHooks.onFontLoaded) SCHooks.onFontLoaded(); return r; }
function __loadFontFileCore(file, autoSelect) {
  const reader = new FileReader();
  reader.onload = e => {
    const name = file.name.replace(/\.[^.]+$/, '');
    const face = new FontFace(name, `url(${e.target.result})`);
    const finish = () => {
      S.fonts[name] = e.target.result;
      addFcFontOption(name);
      if (autoSelect) fcSelectFont(name);
      showToast(`Font "${name}" loaded`, 'success');
    };
    face.load().then(f => { document.fonts.add(f); finish(); }).catch(() => finish());
  };
  reader.readAsDataURL(file);
}

function selectFont(name) {
  S.font = name;
  document.getElementById('selectedFont').textContent = name;
  document.querySelectorAll('#editorArea .page-content').forEach(p => p.style.fontFamily = name === 'Default' ? '' : name);
}
function addFontOption(name) { addFcFontOption(name); }

/* ═══════════════════════════════════════════════════════
   FORMAT BLOCK CUSTOM DROPDOWN
═══════════════════════════════════════════════════════ */
let _fbSavedRange = null;


/* ── Scroll assist: up/down buttons just outside the open modal (desktop) ── */
(function(){
  if (window.__scScrollAssist) return; window.__scScrollAssist = true;
  const GAP = 12, W = 34;
  const mk = (dir, ic) => {
    const b = document.createElement('button'); b.type='button'; b.className='sc-sa-btn';
    b.setAttribute('aria-label', dir<0 ? 'Scroll up' : 'Scroll down');
    b.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+ic+'"/></svg>';
    b.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); });
    let hold=0, raf=0, did=false;
    const step = () => { if (cur.sc) cur.sc.scrollTop += dir*18; raf = requestAnimationFrame(step); };
    const stop = () => { clearTimeout(hold); hold=0; if (raf){ cancelAnimationFrame(raf); raf=0; } };
    b.addEventListener('pointerdown', e => { if (e.button>0) return; did=false; try{b.setPointerCapture(e.pointerId);}catch(err){} hold=setTimeout(()=>{ did=true; step(); },220); });
    ['pointerup','pointercancel','pointerleave'].forEach(t => b.addEventListener(t, stop));
    b.addEventListener('click', () => { if (did){ did=false; return; } if (cur.sc) cur.sc.scrollBy({top: dir*Math.round(cur.sc.clientHeight*.7), behavior:'smooth'}); });
    document.body.appendChild(b); return b;
  };
  const up = mk(-1,'M6 14.5l6-6 6 6'), dn = mk(1,'M6 9.5l6 6 6-6');
  const cur = {sc:null};
  const shown = el => { const cs = getComputedStyle(el); return cs.display!=='none' && cs.visibility!=='hidden' && parseFloat(cs.opacity||'1')>0.05; };
  function findTarget(){
    if (window.innerWidth <= 768) return null;
    // dropdown-as-modal first (sits above regular modals)
    for (const id of ['insertDropdown','formatBlockDropdown']) {
      const dd = document.getElementById(id);
      if (dd && dd.classList.contains('dd-modal') && dd.style.display==='block') {
        let sc = dd;
        if (id==='insertDropdown') sc = [...dd.querySelectorAll('.insert-dd-list')].find(l => l.style.display!=='none') || dd;
        return {box:dd, sc, z:9101};
      }
    }
    let best=null, bz=-1;
    document.querySelectorAll('.modal').forEach(m => {
      if (!shown(m)) return;
      const z = parseInt(getComputedStyle(m).zIndex,10) || 0;
      if (z >= bz) { bz=z; best=m; }
    });
    if (!best) return null;
    const box = best.querySelector('.mbox') || best.firstElementChild;
    if (!box || !shown(box)) return null;
    return {box, sc:box, z:bz+1};
  }
  function update(){
    const t = findTarget();
    cur.sc = t && t.sc;
    if (!t) { up.style.display = dn.style.display = 'none'; return; }
    const r = t.box.getBoundingClientRect(), sc = t.sc;
    const canUp = sc.scrollTop > 1, canDn = sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1;
    // keep the left gap equal to the button gutter so the modal looks balanced
    let left = r.right + GAP;
    if (left + W > window.innerWidth - 4) left = window.innerWidth - W - 4;
    up.style.left = dn.style.left = left + 'px';
    // stacked pair, centred on the modal's side (each keeps its own slot so nothing jumps)
    const mid = Math.max(r.top, 0) + (Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0)) / 2;
    up.style.top = Math.round(mid - W - 3) + 'px';
    dn.style.top = Math.round(mid + 3) + 'px';
    up.style.zIndex = dn.style.zIndex = t.z;
    up.style.display = canUp ? 'flex' : 'none';
    dn.style.display = canDn ? 'flex' : 'none';
  }
  let q=0; const sched = () => { if (q) return; q = requestAnimationFrame(() => { q=0; update(); }); };
  document.addEventListener('scroll', sched, true);
  window.addEventListener('resize', sched);
  document.addEventListener('click', () => setTimeout(sched, 60), true);
  setInterval(update, 300);
})();

/* ── Desktop: dropdown ⇄ modal (remembered) ── */
const DD_MODAL_KEYS = {formatBlockDropdown:'fbDdModal', insertDropdown:'insDdModal'};
function _ddPrefGet(id){
  const k = DD_MODAL_KEYS[id];
  try { const v = localStorage.getItem('sc-'+k); if (v !== null) return v === '1'; } catch(e) {}
  return getCookie(k) === '1';
}
function _ddPrefSet(id, on){
  const k = DD_MODAL_KEYS[id];
  try { localStorage.setItem('sc-'+k, on ? '1' : '0'); } catch(e) {}
  setCookie(k, on ? '1' : '0');
}
function _ddBackdrop(){
  let b=document.getElementById('ddModalBackdrop');
  if(!b){b=document.createElement('div');b.id='ddModalBackdrop';document.body.appendChild(b);}
  return b;
}
function _ddSyncModal(dd){
  const modal = dd.classList.contains('dd-modal');
  const ic = dd.querySelector('.dd-expand-btn .material-symbols-outlined');
  const b = dd.querySelector('.dd-expand-btn');
  if(ic) ic.textContent = modal ? 'unfold_less' : 'unfold_more';
  if(b) b.title = modal ? 'Collapse to dropdown' : 'Expand to modal';
  _ddBackdrop().classList.toggle('open', modal && dd.style.display==='block');
}
function _ddPlaceDesktop(dd, btn){
  const modal = _ddPrefGet(dd.id);
  dd.classList.toggle('dd-modal', modal);
  if(!modal){
    const r = btn.getBoundingClientRect();
    dd.style.left = r.left + 'px';
    dd.style.top = (r.bottom + 4) + 'px';
  }
  dd.style.display = 'block';
  _ddSyncModal(dd);
}
function toggleDdModal(id){
  const dd = document.getElementById(id);
  const btn = document.getElementById(id==='insertDropdown' ? 'insertDdBtn' : 'formatBlockBtn');
  const toModal = !dd.classList.contains('dd-modal');
  _ddPrefSet(id, toModal);
  dd.classList.toggle('dd-modal', toModal);
  if(!toModal){
    const r = btn.getBoundingClientRect();
    dd.style.left = r.left + 'px';
    dd.style.top = (r.bottom + 4) + 'px';
  }
  _ddSyncModal(dd);
}

function toggleFormatBlockDropdown() {
  const dd = document.getElementById('formatBlockDropdown');
  const isOpen = dd.style.display === 'block';
  if (!isOpen) {
    // Save selection before the dropdown might steal focus
    const sel = window.getSelection();
    _fbSavedRange = (sel && sel.rangeCount) ? sel.getRangeAt(0).cloneRange() : null;
    const btn = document.getElementById('formatBlockBtn');
    if (window.innerWidth <= 768) {
      // Small screens: popup from the bottom, same as the Insert menu
      dd.classList.add('bottom-sheet');
      dd.style.left = ''; dd.style.top = ''; dd.style.right = ''; dd.style.bottom = '';
      dd.style.display = 'block';
      showMobileSheetBackdrop();
    } else {
      // Bigger screens: slides down from the button (or modal if the user expanded it)
      dd.classList.remove('bottom-sheet');
      _ddPlaceDesktop(dd, btn);
    }
    setTimeout(() => {
      const close = (e) => {
        if (!dd.contains(e.target) && e.target !== btn) {
          closeFormatBlockDropdown();
          document.removeEventListener('mousedown', close);
        }
      };
      document.addEventListener('mousedown', close);
    }, 10);
  } else {
    closeFormatBlockDropdown();
  }
}
function closeFormatBlockDropdown() {
  const dd = document.getElementById('formatBlockDropdown');
  dd.style.display = 'none';
  dd.classList.remove('bottom-sheet','dd-modal');
  _ddBackdrop().classList.remove('open');
  hideMobileSheetBackdrop();
}

function applyFormatBlock(tag, label) {
  closeFormatBlockDropdown();
  document.getElementById('formatBlockLabel').textContent = label;
  // Restore selection (toolbar click blurs editor)
  if (_fbSavedRange) {
    try {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(_fbSavedRange);
    } catch(e) {}
  }
  document.execCommand('formatBlock', false, tag);
  // Sync size input to reflect the heading's rendered font size
  setTimeout(() => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      let el = sel.getRangeAt(0).startContainer;
      if (el.nodeType === 3) el = el.parentElement;
      if (el) {
        const fs = parseInt(getComputedStyle(el).fontSize);
        const szEl = document.getElementById('fontSize');
        if (!isNaN(fs) && szEl) szEl.value = _pxToPt(fs);
      }
    }
  }, 30);
  scheduleAutoSave();
}

function removeBlockStyle() {
  closeFormatBlockDropdown();
  document.getElementById('formatBlockLabel').textContent = 'Paragraph';
  if (_fbSavedRange) {
    try {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(_fbSavedRange);
    } catch(e) {}
  }
  // Unwrap heading/blockquote/pre back to paragraph
  const sel = window.getSelection();
  if (sel && sel.rangeCount) {
    let block = sel.getRangeAt(0).startContainer;
    while (block && block.nodeType !== 1) block = block.parentNode;
    if (block) {
      const target = block.closest('h1,h2,h3,h4,h5,h6,blockquote,pre');
      if (target) {
        const p = document.createElement('p');
        p.innerHTML = target.innerHTML;
        target.replaceWith(p);
        // Move caret into p
        const range = document.createRange();
        range.selectNodeContents(p);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
        // Sync size to the now-paragraph font size
        setTimeout(() => {
          const fs = parseInt(getComputedStyle(p).fontSize);
          const szEl = document.getElementById('fontSize');
          if (!isNaN(fs) && szEl) szEl.value = _pxToPt(fs);
        }, 30);
      }
    }
  }
  scheduleAutoSave();
}

/* ── Clear (inline) Formatting ─────────────────────────────────────────
   document.execCommand('removeFormat') is notoriously unreliable: browsers
   only strip a fixed, small list of properties, don't always split
   partially-selected elements correctly, and never touch the custom
   inline spans this editor creates itself — e.g. the font-size spans from
   _doApplyFontSize() and the font-family spans from _applyStyleToRange()
   both set style properties directly via JS rather than execCommand, and
   removeFormat can leave those completely untouched. That's why the
   toolbar button looked like it "did nothing" for a lot of real content.

   This reimplements it manually: extract exactly the selected content
   (the browser correctly splits any partially-selected elements for us),
   strip every inline formatting element/attribute from that extracted
   copy, then put the cleaned copy back. Widgets that aren't "formatting"
   (images, tables, banners, form fields, LaTeX, etc.) are left completely
   untouched even if they happen to be inside the selection. */
const _SC_CLEAR_FMT_PROTECTED = 'img,table,.sc-banner,.fw-field,.katex,.katex-display,svg,canvas,.sc-chart,.sc-shape,[contenteditable]';
const _SC_CLEAR_FMT_INLINE_TAGS = new Set(['B','STRONG','I','EM','U','S','STRIKE','FONT','MARK','SUP','SUB','SPAN','A','CODE','TT','BIG','SMALL','INS','ACRONYM','ABBR','Q','BDI','BDO']);

function _scClearFormatStrip(node) {
  if (!node || node.nodeType !== 1) return;
  if (node.matches && node.matches(_SC_CLEAR_FMT_PROTECTED)) return; // leave widgets alone entirely
  [...node.childNodes].forEach(_scClearFormatStrip);
  if (_SC_CLEAR_FMT_INLINE_TAGS.has(node.tagName)) {
    // Unwrap: this drops bold/italic/underline/strike/links/colors/fonts/
    // sizes/highlights — anything that was riding on an inline element.
    const parent = node.parentNode;
    if (!parent) return;
    while (node.firstChild) parent.insertBefore(node.firstChild, node);
    parent.removeChild(node);
  } else if (node.hasAttribute && node.hasAttribute('style')) {
    // A block-level element (p/div/li/etc.) that picked up inline style
    // (e.g. a leftover font-size/color) — keep the element, drop the style.
    node.removeAttribute('style');
  }
}

function clearFormatting() {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return; // nothing selected — matches native no-op
  const range = sel.getRangeAt(0);
  const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
  const root = startEl && startEl.closest('.page-content,.page-header-area,.page-footer-area,[contenteditable="true"]');
  if (!root) return;
  const sourceWrapper = _scActiveSnippetWrapper();

  let frag, nodesToReselect;
  try {
    frag = range.extractContents();
    nodesToReselect = [...frag.childNodes];
    [...frag.childNodes].forEach(_scClearFormatStrip);
    range.insertNode(frag);
  } catch (e) {
    // Unexpected selection shape (e.g. spans a table boundary) — fall back
    // to the browser command rather than leaving the document half-edited.
    try { document.execCommand('removeFormat'); document.execCommand('unlink'); } catch(e2) {}
    return;
  }

  // Re-select the now-plain content so the user can see the result and
  // keep typing, and notify the app the same way a normal edit would.
  if (nodesToReselect.length) {
    try {
      const newRange = document.createRange();
      newRange.setStartBefore(nodesToReselect[0]);
      newRange.setEndAfter(nodesToReselect[nodesToReselect.length - 1]);
      sel.removeAllRanges();
      sel.addRange(newRange);
    } catch(e) {}
  }
  root.dispatchEvent(new Event('input', { bubbles: true }));
  if (sourceWrapper) syncSnippetClearFormat(sourceWrapper);
  scheduleAutoSave();
}

/* ═══════════════════════════════════════════════════════
   INSERT DROPDOWN — groups Image/Table/Link/LaTeX/Chart/
   Icon/Shape/Draw behind one toolbar button
═══════════════════════════════════════════════════════ */
function toggleInsertDropdown() {
  const dd = document.getElementById('insertDropdown');
  const isOpen = dd.style.display === 'block';
  if (!isOpen) {
    const btn = document.getElementById('insertDdBtn');
    if (window.innerWidth <= 768) {
      // Small screens: popup from the bottom
      dd.classList.add('bottom-sheet');
      dd.style.left = ''; dd.style.top = ''; dd.style.right = ''; dd.style.bottom = '';
      dd.style.display = 'block';
      showMobileSheetBackdrop();
    } else {
      // Bigger screens: slides down from the Insert button (or modal if the user expanded it)
      dd.classList.remove('bottom-sheet');
      _ddPlaceDesktop(dd, btn);
    }
    setTimeout(() => {
      const close = (e) => {
        if (!dd.contains(e.target) && e.target !== btn) {
          closeInsertDropdown();
          document.removeEventListener('mousedown', close);
        }
      };
      document.addEventListener('mousedown', close);
    }, 10);
  } else {
    closeInsertDropdown();
  }
}
function closeInsertDropdown() {
  const dd = document.getElementById('insertDropdown');
  dd.style.display = 'none';
  dd.classList.remove('bottom-sheet','dd-modal');
  _ddBackdrop().classList.remove('open');
  hideMobileSheetBackdrop();
  closeFormsMenu();
}

/* ═══════════════════════════════════════════════════════
   FORMS — Insert → Forms submenu + Field Properties modal
═══════════════════════════════════════════════════════ */
const FIELD_TYPES = [
  {id:'text', label:'Text Field', icon:'short_text', block:false},
  {id:'multiline', label:'Multiline Text', icon:'notes', block:true},
  {id:'checkbox', label:'Checkbox', icon:'check_box', block:false},
  {id:'radio', label:'Radio Button', icon:'radio_button_checked', block:false},
  {id:'dropdown', label:'Dropdown List', icon:'arrow_drop_down_circle', block:false},
  {id:'combobox', label:'Combo Box', icon:'unfold_more', block:false},
  {id:'listbox', label:'List Box', icon:'list', block:true},
  {id:'multiselect', label:'Multi-Select List', icon:'checklist', block:true},
  {id:'date', label:'Date Field', icon:'calendar_month', block:false},
  {id:'time', label:'Time Field', icon:'schedule', block:false},
  {id:'number', label:'Number Field', icon:'tag', block:false},
  {id:'currency', label:'Currency Field', icon:'paid', block:false},
  {id:'percentage', label:'Percentage Field', icon:'percent', block:false},
  {id:'password', label:'Password Field', icon:'password', block:false},
  {id:'richtext', label:'Rich-Text Field', icon:'format_color_text', block:true},
  {id:'actionButton', label:'Action Button', icon:'smart_button', block:false},
];
let fpEditTarget = null; // element being edited, or null for new insert
let _lastFwUid = null; // id of the most recently built field chip, for post-insert wiring

function openFormsMenu() {
  const list = document.getElementById('formsDdList');
  if (!list.dataset.built) {
    FIELD_TYPES.forEach(t => {
      const b = document.createElement('button');
      b.className = 'insert-box';
      b.title = 'Insert ' + t.label;
      b.innerHTML = `<span class="material-symbols-outlined">${t.icon}</span><span class="insert-box-label">${t.label}</span>`;
      b.onclick = () => { closeInsertDropdown(); openFieldPropsModal(t.id); };
      list.appendChild(b);
    });
    list.dataset.built = '1';
  }
  document.getElementById('insertDdListMain').style.display = 'none';
  list.style.display = 'grid';
}
function closeFormsMenu() {
  const list = document.getElementById('formsDdList');
  if (list) list.style.display = 'none';
  const main = document.getElementById('insertDdListMain');
  if (main) main.style.display = 'grid';
}


function fpApplyVisibility(type) {
  document.querySelectorAll('#fieldPropsMdl [data-types]').forEach(el => {
    const types = el.dataset.types.split(',');
    el.style.display = (types.includes('all') || types.includes(type)) ? '' : 'none';
  });
  const t = FIELD_TYPES.find(x => x.id === type);
  document.getElementById('fpTitle').textContent = (fpEditTarget ? 'Edit ' : 'Insert ') + (t ? t.label : 'Field');
  document.getElementById('fpFormatLbl').textContent = type === 'barcode' ? 'Barcode Value Format' : 'Format';
  fpOnActionChange();
  // a section with nothing to show for this field type disappears entirely
  document.querySelectorAll('#fieldPropsMdl .fp-sec[data-auto]').forEach(sec => {
    sec.style.display = [...sec.querySelectorAll('[data-types]')].some(k => k.style.display !== 'none') ? '' : 'none';
  });
}
function fpOnActionChange() {
  const type = document.getElementById('fieldPropsMdl').dataset.type;
  const actionRow = document.getElementById('fpActionValueRow');
  const pageRow = document.getElementById('fpActionPageRow');
  const actionSel = document.getElementById('fpAction');
  if (['actionButton','button','submitButton','resetButton','printButton'].includes(type)) {
    const a = actionSel.value;
    if (pageRow) pageRow.style.display = a === 'page' ? '' : 'none';
    actionRow.style.display = (a === 'js' || a === 'url') ? '' : 'none';
    document.getElementById('fpActionValueLbl').textContent = a === 'js' ? 'JavaScript Code' : 'URL';
  } else {
    if (pageRow) pageRow.style.display = 'none';
    actionRow.style.display = 'none';
  }
}

function fpPopulateActionPages(selected) {
  const sel = document.getElementById('fpActionPage');
  if (!sel) return;
  const count = document.querySelectorAll('#editorArea .page').length || 1;
  sel.innerHTML = '';
  for (let i=1;i<=count;i++) {
    const o=document.createElement('option'); o.value=String(i); o.textContent='Page '+i;
    if (String(i)===String(selected)) o.selected=true;
    sel.appendChild(o);
  }
}

let fpTargetPage = null;
let fpSavedRange = null;
function openFieldPropsModal(type, editEl) {
  fpEditTarget = editEl || null;
  fpTargetPage = (editEl && editEl.closest('.page')) || S.currentContextPage || _dwPageFromRange(_dwGetCursorRange()) || getCurrentPageEl();
  fpSavedRange = null;
  const _sel = window.getSelection();
  if (_sel && _sel.rangeCount) { const _r = _sel.getRangeAt(0); if (fpTargetPage && fpTargetPage.contains(_r.commonAncestorContainer)) fpSavedRange = _r.cloneRange(); }
  const m = document.getElementById('fieldPropsMdl');
  m.dataset.type = type;
  const t = FIELD_TYPES.find(x => x.id === type);
  const cfg = editEl ? JSON.parse(decodeURIComponent(editEl.dataset.fw || '%7B%7D')) : {};
  document.getElementById('fpLabel').value = cfg.label || (t ? t.label : '');
  document.getElementById('fpName').value = cfg.name || '';
  document.getElementById('fpPlaceholder').value = cfg.placeholder || '';
  document.getElementById('fpDefault').value = cfg.defaultValue || '';
  document.getElementById('fpOptions').value = (cfg.options || []).join('\n');
  document.getElementById('fpMin').value = cfg.min || '';
  document.getElementById('fpMax').value = cfg.max || '';
  document.getElementById('fpMaxLen').value = cfg.maxLen || '';
  document.getElementById('fpMinLen').value = cfg.minLen || '';
  document.getElementById('fpAllowNumbers').checked = !!cfg.allowNumbers;
  document.getElementById('fpAllowUpper').checked = !!cfg.allowUpper;
  document.getElementById('fpAllowLower').checked = !!cfg.allowLower;
  document.getElementById('fpAllowSpecial').checked = !!cfg.allowSpecial;
  document.getElementById('fpPattern').value = cfg.pattern || '';
  document.getElementById('fpFormat').value = cfg.format || '';
  document.getElementById('fpAction').value = cfg.action || 'reset';
  document.getElementById('fpActionValue').value = cfg.actionValue || '';
  fpPopulateActionPages(cfg.actionPage || getCurrentPageNum());
  document.getElementById('fpTooltip').value = cfg.tooltip || '';
  document.getElementById('fpStyle').value = cfg.style || 'box';
  document.getElementById('fpTextColor').value = cfg.textColor || '#607d8b';
  document.getElementById('fpLabelColor').value = cfg.labelColor || '#1a1a2e';
  document.getElementById('fpBorderColor').value = cfg.borderColor || '#9e9e9e';
  document.getElementById('fpBoxBg').value = cfg.boxBg || '#ffffff';
  document.getElementById('fpBold').checked = !!cfg.bold;
  document.getElementById('fpLabelBold').checked = !!cfg.labelBold;
  document.getElementById('fpLabelSize').value = cfg.labelSize || '';
  document.getElementById('fpAnswerSize').value = cfg.answerSize || '';
  document.getElementById('fpNoLabel').checked = !!cfg.noLabel;
  document.getElementById('fpWidth').value = cfg.width || '';
  document.getElementById('fpHeight').value = cfg.height || '';
  document.getElementById('fpLines').value = cfg.lines || (type === 'multiline' || type === 'richtext' ? 4 : '');
  document.getElementById('fpTabIndex').value = cfg.tabIndex || '';
  document.getElementById('fpRequired').checked = !!cfg.required;
  document.getElementById('fpReadonly').checked = !!cfg.readonly;
  document.getElementById('fpAutoFormat').checked = !!cfg.autoFormat;
  document.getElementById('fpSingleUse').checked = !!cfg.singleUse;
  fpApplyVisibility(type);
  fpUpdateStyleControlState();
  fpSyncControls();
  fpRefreshPreview();
  SCFlow.togglePreview('fieldPropsMdl', false);
  const _fpBody = m.querySelector('.sc-body'); if (_fpBody) _fpBody.scrollTop = 0;
  _closeAllOverlays('fieldPropsMdl');
  m.classList.remove('modal-closing');
  m.classList.add('open');
  requestAnimationFrame(() => requestAnimationFrame(() => m.classList.add('modal-visible')));
}

// Builds a regex from the "Allowed Characters" checkboxes + min/max length,
// so most validation needs are point-and-click instead of hand-written
// regex. Leaves the advanced "Custom Pattern" field free to fully override
// this whenever something more specific is typed into it directly.
function fpBuildAutoPattern(checkedFn, valFn) {
  const checked = checkedFn || (id => !!document.getElementById(id)?.checked);
  const val = valFn || (id => document.getElementById(id)?.value ?? '');
  const numbers = checked('fpAllowNumbers');
  const upper = checked('fpAllowUpper');
  const lower = checked('fpAllowLower');
  const special = checked('fpAllowSpecial');
  if (!numbers && !upper && !lower && !special) return '';
  let cls = '';
  if (upper) cls += 'A-Z';
  if (lower) cls += 'a-z';
  if (numbers) cls += '0-9';
  if (special) cls += '!@#$%^&*()_\\-+=\\[\\]{}|;:\'",.<>\\/?~`';
  const minLen = parseInt(val('fpMinLen'), 10);
  const maxLen = parseInt(val('fpMaxLen'), 10);
  let quant;
  if (!isNaN(minLen) || !isNaN(maxLen)) quant = `{${isNaN(minLen) ? 0 : minLen},${isNaN(maxLen) ? '' : maxLen}}`;
  else quant = '+';
  return `^[${cls}]${quant}$`;
}


const SINGLE_USE_TYPES = ['actionButton','checkbox','radio','dropdown','combobox','listbox','multiselect'];
function fpGatherConfig(type) {
  const val = id => document.getElementById(id)?.value ?? '';
  const checked = id => !!document.getElementById(id)?.checked;
  const autoPattern = fpBuildAutoPattern(checked, val);
  return {
    type,
    label: val('fpLabel').trim(),
    name: val('fpName').trim(),
    placeholder: val('fpPlaceholder'),
    defaultValue: val('fpDefault'),
    options: val('fpOptions').split('\n').map(s=>s.trim()).filter(Boolean),
    min: val('fpMin'),
    max: val('fpMax'),
    maxLen: val('fpMaxLen'),
    minLen: val('fpMinLen'),
    allowNumbers: checked('fpAllowNumbers'),
    allowUpper: checked('fpAllowUpper'),
    allowLower: checked('fpAllowLower'),
    allowSpecial: checked('fpAllowSpecial'),
    pattern: autoPattern || val('fpPattern'),
    format: val('fpFormat'),
    action: val('fpAction'),
    actionValue: val('fpActionValue'),
    actionPage: parseInt(document.getElementById('fpActionPage')?.value || '1', 10) || 1,
    tooltip: val('fpTooltip'),
    style: val('fpStyle'),
    textColor: val('fpTextColor'),
    labelColor: val('fpLabelColor'),
    labelBold: checked('fpLabelBold'),
    labelSize: (type === 'text' || type === 'multiline' || type === 'actionButton') ? val('fpLabelSize') : '',
    answerSize: (type === 'text' || type === 'multiline' || type === 'actionButton') ? val('fpAnswerSize') : '',
    noLabel: (type === 'text' || type === 'multiline') ? checked('fpNoLabel') : false,
    borderColor: val('fpBorderColor'),
    boxBg: val('fpBoxBg'),
    bold: checked('fpBold'),
    width: val('fpWidth'),
    height: val('fpHeight'),
    lines: Math.max(1, parseInt(val('fpLines'), 10) || 4),
    tabIndex: val('fpTabIndex'),
    required: checked('fpRequired'),
    readonly: checked('fpReadonly'),
    autoFormat: checked('fpAutoFormat'),
    singleUse: SINGLE_USE_TYPES.includes(type) ? checked('fpSingleUse') : false,
  };
}

function fpPreviewText(cfg) {
  switch (cfg.type) {
    case 'text': case 'password': case 'richtext':
      return cfg.placeholder || cfg.defaultValue || '(empty)';
    case 'multiline': return cfg.placeholder || 'multi-line text…';
    case 'checkbox': case 'radio': case 'dropdown': case 'combobox': case 'listbox': case 'multiselect':
      return cfg.options.length ? cfg.options.join(', ') : 'no options set';
    case 'date': return cfg.format || 'MM/DD/YYYY';
    case 'time': return cfg.format || 'HH:mm';
    case 'number': return (cfg.min || cfg.max) ? `${cfg.min||'−∞'} – ${cfg.max||'∞'}` : '0';
    case 'currency': return (cfg.format || '$') + ' 0.00';
    case 'percentage': return '0%';
    case 'signature': return 'Sign here';
    case 'digitalSignature': return 'Digitally sign';
    case 'initials': return cfg.defaultValue || 'Init.';
    case 'fileAttachment': return cfg.accept || 'Choose file…';
    case 'image': return 'Click to upload image';
    case 'barcode': return cfg.defaultValue || (cfg.barcodeType || 'code128').toUpperCase();
    case 'actionButton': case 'button': case 'submitButton': case 'resetButton': case 'printButton': return '';
    default: return '';
  }
}

function _fwEncodeCfg(el, cfg) {
  try { el.dataset.fw = encodeURIComponent(JSON.stringify(cfg)); } catch(e) {}
}
function _fwGetCfg(el) {
  try { return JSON.parse(decodeURIComponent(el.dataset.fw || '%7B%7D')); } catch(e) { return {}; }
}
function _fwFieldValue(field) {
  const ctrl = field && field.querySelector('.fw-live-ctrl');
  if (ctrl) {
    if (field && (field.classList.contains('fw-choice-field'))) {
      const choices=[...field.querySelectorAll('.fw-choice-input')];
      return choices.filter(i=>i.checked).map(i=>i.value).join(', ');
    }
    if (ctrl.type === 'checkbox') return ctrl.checked ? '1' : '0';
    if (ctrl.type === 'file') return field.dataset.fwFileName || '';
    if (ctrl.tagName === 'SELECT' && ctrl.multiple) return [...ctrl.selectedOptions].map(o=>o.value).join(',');
    return String(ctrl.value ?? '');
  }
  const cfg = _fwGetCfg(field);
  return String(cfg.defaultValue ?? '');
}
function _fwAllValues() {
  const out = {};
  document.querySelectorAll('#editorArea .fw-field').forEach(f => {
    const c = _fwGetCfg(f), value = _fwFieldValue(f);
    if (c.name) out[c.name] = value;
    if (c.label && out[c.label] === undefined) out[c.label] = value;
  });
  return out;
}
function _fwMakeInput(cfg, type='text') {
  const i = document.createElement(type === 'textarea' ? 'textarea' : 'input');
  i.className = 'fw-live-ctrl';
  if (type !== 'textarea') i.type = type;
  if (cfg.placeholder) i.placeholder = cfg.placeholder;
  if (cfg.defaultValue) i.value = cfg.defaultValue;
  if (cfg.required) i.required = true;
  if (cfg.readonly) i.readOnly = true;
  if (cfg.maxLen) i.maxLength = Math.max(0, parseInt(cfg.maxLen,10)||0);
  if (cfg.minLen) i.minLength = Math.max(0, parseInt(cfg.minLen,10)||0);
  if (cfg.min !== '') i.min = cfg.min;
  if (cfg.max !== '') i.max = cfg.max;
  if (cfg.tabIndex !== '') i.tabIndex = parseInt(cfg.tabIndex,10) || 0;
  return i;
}
function _fwChoiceValues(cfg){
  return String(cfg.defaultValue || '').split(/\s*[,|]\s*/).map(v=>v.trim()).filter(Boolean);
}
function _fwSelectMarkup(cfg){
  const escA = v => esc(String(v ?? ''));
  const opts=(cfg.options&&cfg.options.length?cfg.options:['Option 1']);
  const locked=!!(cfg.singleUse && cfg.usedOnce);
  const disabled=(cfg.readonly||locked)?' disabled':'';
  if (cfg.type === 'combobox') {
    // A combo box is a dropdown you can also type into — a native input
    // wired to a datalist of the configured options gives that for free.
    const listId='fw_dl_'+Math.random().toString(36).slice(2,8);
    const opts_html=opts.map(o=>'<option value="'+escA(o)+'">').join('');
    return `<input class="fw-live-ctrl fw-combobox-ctrl" type="text" list="${listId}" value="${escA(cfg.defaultValue)}" placeholder="${escA(cfg.placeholder)}"${disabled}><datalist id="${listId}">${opts_html}</datalist>`;
  }
  const multiple = cfg.type === 'multiselect';
  const selected = multiple ? _fwChoiceValues(cfg) : [String(cfg.defaultValue||'')];
  const size = cfg.type === 'listbox' || multiple ? ' size="'+Math.min(8,Math.max(3,opts.length))+'"' : '';
  const opts_html = opts.map(o=>{
    const val=String(o);
    const sel = selected.includes(val) ? ' selected' : '';
    return '<option value="'+escA(val)+'"'+sel+'>'+escA(val)+'</option>';
  }).join('');
  return `<select class="fw-live-ctrl fw-select-ctrl"${multiple?' multiple':''}${size}${disabled}>${opts_html}</select>`;
}
function _fwWireSelect(field,cfg){
  const ctrl=field.querySelector('.fw-select-ctrl,.fw-combobox-ctrl');
  if(!ctrl || field._fwSelectBound) return;
  field._fwSelectBound=true;
  ctrl.addEventListener('mousedown',e=>e.stopPropagation());
  ctrl.addEventListener('click',e=>e.stopPropagation());
  const sync=()=>{
    if(ctrl.tagName==='SELECT' && ctrl.multiple) cfg.defaultValue=[...ctrl.selectedOptions].map(o=>o.value).join(', ');
    else cfg.defaultValue=ctrl.value;
    if(cfg.singleUse && !cfg.usedOnce){
      // First real choice on a single-use chooser: lock it so it can
      // never be changed again, instead of leaving it open to editing.
      cfg.usedOnce=true;
      _fwEncodeCfg(field,cfg);
      field.classList.add('fw-used-locked');
      ctrl.disabled=true;
      scheduleAutoSave();
      return;
    }
    _fwEncodeCfg(field,cfg); scheduleAutoSave();
  };
  ctrl.addEventListener('change',sync);
}
function _fwChoiceMarkup(cfg){
  const opts=(cfg.options&&cfg.options.length?cfg.options:['Option 1']);
  const selected=_fwChoiceValues(cfg);
  const radio=cfg.type==='radio';
  const locked=!!(cfg.singleUse && cfg.usedOnce);
  const group='fw_choice_'+Math.random().toString(36).slice(2,8);
  return '<span class=\"fw-choice-list\">'+opts.map((opt,i)=>{
    const val=String(opt);
    const checked=selected.includes(val) || (!selected.length && i===0 && String(cfg.defaultValue||'')==='__first__');
    return '<label class=\"fw-choice-item\"><input class=\"fw-choice-input fw-live-ctrl\" type=\"'+(radio?'radio':'checkbox')+'\" name=\"'+group+'\" value=\"'+esc(val)+'\" '+(checked?'checked':'')+' '+((cfg.readonly||locked)?'disabled':'')+'><span class=\"fw-choice-text\">'+esc(val)+'</span></label>';
  }).join('')+'</span>';
}
function _fwWireChoices(field,cfg){
  const inputs=[...field.querySelectorAll('.fw-choice-input')];
  if(!inputs.length || field._fwChoicesBound) return;
  field._fwChoicesBound=true;
  const sync=()=>{
    if(cfg.type==='radio'){ const hit=inputs.find(i=>i.checked); cfg.defaultValue=hit?hit.value:''; }
    else cfg.defaultValue=inputs.filter(i=>i.checked).map(i=>i.value).join(', ');
    if(cfg.singleUse && !cfg.usedOnce){
      // First choice made on a single-use field: lock it in place so it
      // can never be re-picked, instead of leaving it live and editable.
      cfg.usedOnce=true;
      _fwEncodeCfg(field,cfg);
      field.classList.add('fw-used-locked');
      inputs.forEach(i=>{ i.disabled=true; });
      scheduleAutoSave();
      return;
    }
    _fwEncodeCfg(field,cfg); scheduleAutoSave();
  };
  inputs.forEach(i=>{i.addEventListener('mousedown',e=>e.stopPropagation());i.addEventListener('click',e=>e.stopPropagation());i.addEventListener('change',sync);});
}
function _fwInteractiveMarkup(cfg) {
  const escA = v => esc(String(v ?? ''));
  switch (cfg.type) {
    case 'text': case 'password': {
      const type = cfg.type === 'password' ? 'password' : 'text';
      return `<input class="fw-live-ctrl" type="${type}" value="${escA(cfg.defaultValue)}" placeholder="${escA(cfg.placeholder)}">`;
    }
    case 'date':
      return `<input class="fw-live-ctrl fw-date-ctrl" type="date" value="${escA(cfg.defaultValue)}">`;
    case 'time':
      return `<input class="fw-live-ctrl fw-time-ctrl" type="time" value="${escA(cfg.defaultValue)}">`;
    case 'number': case 'currency': case 'percentage': {
      return `<input class="fw-live-ctrl fw-number-validated" type="text" inputmode="decimal" value="${escA(cfg.defaultValue)}" placeholder="${escA(cfg.placeholder)}">`;
    }
    case 'multiline': case 'richtext': {
      const rows = Math.max(1, parseInt(cfg.lines, 10) || 4);
      return `<textarea class="fw-live-ctrl" rows="${rows}" placeholder="${escA(cfg.placeholder)}">${escA(cfg.defaultValue)}</textarea>`;
    }
    case 'checkbox': case 'radio': return _fwChoiceMarkup(cfg);
    case 'dropdown': case 'combobox': case 'listbox': case 'multiselect': return _fwSelectMarkup(cfg);
    case 'signature':
      return `<span class="fw-sign-wrap"><canvas class="fw-sign-canvas" width="260" height="90"></canvas><span class="fw-sign-actions"><button type="button" class="fw-mini-btn fw-sign-clear">Clear</button><span class="fw-sign-status">Draw your signature</span></span></span>`;
    case 'digitalSignature':
      return `<span class="fw-dsig-wrap"><button type="button" class="fw-mini-btn fw-dsig-btn">${cfg.digitalSignature?.valid?'Re-sign':'Sign'}</button><span class="fw-dsig-badge${cfg.digitalSignature?.valid?' signed':''}">${cfg.digitalSignature?.valid?'Signed ✓':'Not signed'}</span></span>`;
    case 'initials':
      return `<input class="fw-live-ctrl" type="text" maxlength="6" placeholder="Initials" value="${escA(cfg.defaultValue)}">`;
    case 'fileAttachment':
      return `<span class="fw-file-wrap"><input class="fw-live-ctrl fw-file-input" type="file" accept="${escA(cfg.accept)}"><span class="fw-file-name">No file selected</span></span>`;
    case 'image':
      return `<span class="fw-image-wrap"><input class="fw-live-ctrl fw-image-input" type="file" accept="image/*"><span class="fw-image-holder"></span></span>`;
    case 'barcode':
      return `<span class="fw-barcode-wrap"><input class="fw-live-ctrl fw-barcode-input" type="text" value="${escA(cfg.defaultValue)}" placeholder="Barcode value"><span class="fw-barcode-holder"></span></span>`;
    default: return '';
  }
}
function _fwCanvasRestore(field, cfg, canvas) {
  if (!canvas || !cfg.signatureData) return;
  const img = new Image();
  img.onload = () => canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
  img.src = cfg.signatureData;
}
function _fwWireSignature(field, cfg) {
  const canvas = field.querySelector('.fw-sign-canvas');
  const clear = field.querySelector('.fw-sign-clear');
  const status = field.querySelector('.fw-sign-status');
  if (!canvas || canvas._fwSigBound) return;
  canvas._fwSigBound = true;
  const ctx = canvas.getContext('2d'); ctx.lineWidth=2; ctx.lineCap='round'; ctx.strokeStyle='#1a1a1a';
  let drawing=false, last=null;
  const pos=e=>{const r=canvas.getBoundingClientRect(); const t=e.touches?.[0]||e; return {x:(t.clientX-r.left)*canvas.width/r.width,y:(t.clientY-r.top)*canvas.height/r.height};};
  const down=e=>{e.preventDefault();drawing=true;last=pos(e);ctx.beginPath();ctx.moveTo(last.x,last.y);};
  const move=e=>{if(!drawing)return;e.preventDefault();const p=pos(e);ctx.lineTo(p.x,p.y);ctx.stroke();last=p;};
  const up=()=>{if(!drawing)return;drawing=false;cfg.signatureData=canvas.toDataURL('image/png');_fwEncodeCfg(field,cfg);if(status)status.textContent='Signature captured';scheduleAutoSave();};
  canvas.addEventListener('mousedown',down); canvas.addEventListener('mousemove',move); window.addEventListener('mouseup',up);
  canvas.addEventListener('touchstart',down,{passive:false}); canvas.addEventListener('touchmove',move,{passive:false}); canvas.addEventListener('touchend',up);
  if(clear) clear.addEventListener('click',e=>{e.stopPropagation();ctx.clearRect(0,0,canvas.width,canvas.height);delete cfg.signatureData;_fwEncodeCfg(field,cfg);if(status)status.textContent='Draw your signature';scheduleAutoSave();});
  _fwCanvasRestore(field,cfg,canvas);
}
async function _fwWireDigitalSignature(field,cfg){
  const btn=field.querySelector('.fw-dsig-btn'), badge=field.querySelector('.fw-dsig-badge');
  if(!btn||btn._fwBound)return; btn._fwBound=true;
  btn.addEventListener('click',async e=>{
    e.preventDefault();e.stopPropagation();
    try{
      if(!window.crypto?.subtle) throw new Error('Web Crypto unavailable');
      const kp=await crypto.subtle.generateKey({name:'RSA-PSS',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
      const payload=new TextEncoder().encode(JSON.stringify({name:cfg.name||'',label:cfg.label||'',time:new Date().toISOString(),document:document.title}));
      const sig=await crypto.subtle.sign({name:'RSA-PSS',saltLength:32},kp.privateKey,payload);
      const ok=await crypto.subtle.verify({name:'RSA-PSS',saltLength:32},kp.publicKey,sig,payload);
      cfg.digitalSignature={timestamp:new Date().toISOString(),valid:!!ok}; _fwEncodeCfg(field,cfg);
      badge.textContent=ok?'Signed ✓':'Signature invalid';badge.classList.toggle('signed',ok);btn.textContent='Re-sign';scheduleAutoSave();
    }catch(err){badge.textContent='Signing unavailable';showToast('Digital signature could not be created','error');}
  });
}
function _fwBarcodeRender(field,cfg,value){
  const holder=field.querySelector('.fw-barcode-holder'); if(!holder)return;
  holder.innerHTML=''; const text=String(value||''); if(!text)return;
  if(cfg.barcodeType==='qr'){
    const img=document.createElement('img'); img.alt='QR code'; img.width=92;img.height=92;img.style.background='#fff';
    try{ if(typeof qrcode==='function'){ const _q=qrcode(0,'M'); _q.addData(text); _q.make(); img.src=_q.createDataURL(4,2); } else { throw 0; } }catch(_e){ img.src='https://api.qrserver.com/v1/create-qr-code/?size=120x120&data='+encodeURIComponent(text); } holder.appendChild(img); return;
  }
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'); svg.classList.add('fw-barcode-svg'); svg.setAttribute('viewBox','0 0 260 58');
  let x=3; const chars=[...text]; chars.forEach((ch,i)=>{const code=ch.charCodeAt(0); for(let j=0;j<7 && x<257;j++){const on=((code>>(j%7))&1) ^ ((i+j)&1); const w=on?2.2:1.1; if(on){const r=document.createElementNS('http://www.w3.org/2000/svg','rect');r.setAttribute('x',x);r.setAttribute('y',2);r.setAttribute('width',w);r.setAttribute('height',42);r.setAttribute('fill','#111');svg.appendChild(r);}x+=w;}x+=1;});
  const t=document.createElementNS('http://www.w3.org/2000/svg','text');t.setAttribute('x','130');t.setAttribute('y','56');t.setAttribute('text-anchor','middle');t.setAttribute('font-size','8');t.textContent=text.slice(0,36);svg.appendChild(t);holder.appendChild(svg);
}
function _fwWireInputValidation(field,cfg){
  const inputs=[...field.querySelectorAll('.fw-live-ctrl')].filter(i=>i.matches('input:not([type=checkbox]):not([type=radio]),textarea'));
  if(!inputs.length) return;
  const intrinsicNumeric = ['number','currency','percentage'].includes(cfg.type);
  // "Number of lines" doubles as a hard cap on multiline/richtext fields —
  // the box shows N lines and the writer can never exceed N, not just N
  // visible rows with the rest scrolling out of sight.
  const isMultiline = cfg.type==='multiline' || cfg.type==='richtext';
  const maxLines = isMultiline ? Math.max(1, parseInt(cfg.lines,10) || 4) : 0;
  inputs.forEach(inp=>{
    if(inp._fwValidationBound) return;
    inp._fwValidationBound=true;
    const enforce=()=>{
      let v=String(inp.value||'');
      const hasCharRules=!!(intrinsicNumeric||cfg.allowNumbers||cfg.allowUpper||cfg.allowLower||cfg.allowSpecial||cfg.pattern);
      if(hasCharRules){
        const pattern=cfg.pattern||'';
        if(pattern || intrinsicNumeric){
          // For live typing, filter by progressively testing each character.
          // This also handles pasted text rather than only key presses.
          const allowChar=(ch)=>{
            if(intrinsicNumeric && /[0-9.\-]/.test(ch)) return true;
            if(cfg.allowNumbers && /[0-9]/.test(ch)) return true;
            if(cfg.allowUpper && /[A-Z]/.test(ch)) return true;
            if(cfg.allowLower && /[a-z]/.test(ch)) return true;
            if(cfg.allowSpecial && /[!@#$%^&*()_\-+=[\]{}|;:\'",.<>\/?~`]/.test(ch)) return true;
            return false;
          };
          if(intrinsicNumeric||cfg.allowNumbers||cfg.allowUpper||cfg.allowLower||cfg.allowSpecial) v=[...v].filter(allowChar).join('');
        }
      }
      if(cfg.maxLen) v=v.slice(0,Math.max(0,parseInt(cfg.maxLen,10)||0));
      if(maxLines){
        // Catches anything beforeinput's key-press guard can't — paste,
        // drag-drop, IME composition, autofill — by trimming back down to
        // the allowed number of lines after the fact.
        const parts=v.split('\n');
        if(parts.length>maxLines) v=parts.slice(0,maxLines).join('\n');
      }
      if(inp.value!==v) inp.value=v;
      cfg.defaultValue=v; _fwEncodeCfg(field,cfg); scheduleAutoSave();
    };
    inp.addEventListener('beforeinput',e=>{
      if(maxLines){
        const addsNewline = e.inputType==='insertLineBreak' || e.inputType==='insertParagraph' || (typeof e.data==='string' && e.data.includes('\n'));
        if(addsNewline){
          const atCap = String(inp.value||'').split('\n').length >= maxLines;
          if(atCap){ e.preventDefault(); return; }
        }
      }
      if(!e.data) return;
      if(intrinsicNumeric||cfg.allowNumbers||cfg.allowUpper||cfg.allowLower||cfg.allowSpecial){
        const ok=[...e.data].every(ch=>{
          if(intrinsicNumeric && /[0-9.\-]/.test(ch)) return true;
          if(cfg.allowNumbers&&/[0-9]/.test(ch)) return true;
          if(cfg.allowUpper&&/[A-Z]/.test(ch)) return true;
          if(cfg.allowLower&&/[a-z]/.test(ch)) return true;
          if(cfg.allowSpecial&&/[!@#$%^&*()_\-+=[\]{}|;:\'",.<>\/?~`]/.test(ch)) return true;
          return false;
        });
        if(!ok) e.preventDefault();
      }
    });
    inp.addEventListener('input',enforce);
    inp.addEventListener('paste',()=>setTimeout(enforce,0));
  });
}

function _fwWireAdvanced(field,cfg){
  _fwWireInputValidation(field,cfg);
  const type=cfg.type;
  if(type==='signature')_fwWireSignature(field,cfg);
  if(type==='digitalSignature')_fwWireDigitalSignature(field,cfg);
  if(type==='fileAttachment'){
    const wrap=field.querySelector('.fw-file-wrap');
    if(wrap && cfg.fileData){let a=wrap.querySelector('.fw-file-download');if(!a){a=document.createElement('a');a.className='fw-file-download fw-mini-btn';a.textContent='Open';a.target='_blank';wrap.appendChild(a);}a.href=String(cfg.fileData);}
    const inp=field.querySelector('.fw-file-input'); if(inp&&!inp._fwBound){inp._fwBound=true;inp.addEventListener('click',e=>e.stopPropagation());inp.addEventListener('change',()=>{const f=inp.files?.[0];if(!f)return;field.dataset.fwFileName=f.name;const n=field.querySelector('.fw-file-name');if(n)n.textContent=f.name;cfg.fileName=f.name;cfg.fileSize=f.size;
      const finish=()=>{_fwEncodeCfg(field,cfg);scheduleAutoSave();};
      if(f.size<=5*1024*1024){const rd=new FileReader();rd.onload=()=>{cfg.fileData=rd.result;const wrap=field.querySelector('.fw-file-wrap');if(wrap){let a=wrap.querySelector('.fw-file-download');if(!a){a=document.createElement('a');a.className='fw-file-download fw-mini-btn';a.textContent='Open';a.target='_blank';wrap.appendChild(a);}a.href=String(rd.result);}finish();};rd.readAsDataURL(f);}else{delete cfg.fileData;finish();showToast('Large attachment selected; only its filename will be saved','info');}});}
  }
  if(type==='image'){
    const inp=field.querySelector('.fw-image-input'); if(inp&&!inp._fwBound){inp._fwBound=true;inp.addEventListener('click',e=>e.stopPropagation());inp.addEventListener('change',()=>{const f=inp.files?.[0];if(!f)return;const rd=new FileReader();rd.onload=()=>{cfg.imageData=rd.result;_fwEncodeCfg(field,cfg);const h=field.querySelector('.fw-image-holder');h.innerHTML=`<img class="fw-image-preview" src="${esc(String(rd.result))}" alt="Uploaded image">`;scheduleAutoSave();};rd.readAsDataURL(f);});}
    if(cfg.imageData){const h=field.querySelector('.fw-image-holder');if(h)h.innerHTML=`<img class="fw-image-preview" src="${esc(String(cfg.imageData))}" alt="Uploaded image">`;}
  }
  if(type==='barcode'){
    const inp=field.querySelector('.fw-barcode-input');if(inp&&!inp._fwBound){inp._fwBound=true;inp.addEventListener('mousedown',e=>e.stopPropagation());inp.addEventListener('input',()=>{cfg.defaultValue=inp.value;_fwEncodeCfg(field,cfg);_fwBarcodeRender(field,cfg,inp.value);scheduleAutoSave();});}
    _fwBarcodeRender(field,cfg,inp?.value||cfg.defaultValue);
  }
}
function buildFieldMarkup(cfg) {
  const t = FIELD_TYPES.find(x => x.id === cfg.type) || {block:false};
  const uid = 'fw_' + Math.random().toString(36).slice(2,9);
  _lastFwUid = uid;
  const isBtn = ['actionButton','button','submitButton','resetButton','printButton'].includes(cfg.type);
  const interactiveTypes=['text','password','multiline','richtext','number','currency','percentage','checkbox','radio','date','time','dropdown','combobox','listbox','multiselect'];
  const interactive=interactiveTypes.includes(cfg.type);
  const data = encodeURIComponent(JSON.stringify(cfg));
  const flags = [];
  if (cfg.required) flags.push('Required');
  if (cfg.readonly) flags.push('Read-only');
  if (cfg.pattern) flags.push('Validated');
  const tip = cfg.tooltip ? esc(cfg.tooltip) : (flags.length ? esc(flags.join(' · ')) : '');
  const sizeDecls=[];
  if(cfg.width){const w=Math.max(1,parseInt(cfg.width,10)||60);sizeDecls.push(`width:${w}px!important`);}
  if(cfg.height){const h=Math.max(1,parseInt(cfg.height,10)||24);sizeDecls.push(`height:${h}px!important`);}
  const customStyle=`--fw-text:${esc(cfg.textColor||'#607d8b')};--fw-label:${esc(cfg.labelColor||'#1a1a2e')};--fw-border:${esc(cfg.borderColor||'#9e9e9e')};--fw-box-bg:${esc(cfg.boxBg||'#ffffff')};`;
  const sizeStyle=` style="${[customStyle,...sizeDecls].filter(Boolean).join('')}"`;
  const answerSizeDecl = cfg.answerSize ? `font-size:${Math.max(6,parseInt(cfg.answerSize,10)||13)}px;` : '';
  const ctrlStyle = ` style="${[customStyle,answerSizeDecl,...sizeDecls].filter(Boolean).join('')}"`;
  const usedLocked = !!(cfg.singleUse && cfg.usedOnce);
  let inner;
  if (isBtn) {
    const actionText = cfg.label || t.label || 'Action Button';
    const btnStyleClass = 'fw-style-' + (cfg.style === 'underline' || cfg.style === 'none' ? cfg.style : 'box');
    const btnFs = parseInt(cfg.answerSize || cfg.labelSize, 10);
    const btnSizeStyle = ` style="${[customStyle, (btnFs>0 ? `font-size:${Math.max(6,btnFs)}px;` : ''), ...sizeDecls].filter(Boolean).join('')}"`;
    inner = `<button type="button" class="fw-action-control ${btnStyleClass}" contenteditable="false"${usedLocked?' disabled':''}${btnSizeStyle}>${esc(actionText)}</button>`;
  } else {
    const styleClass = 'fw-style-' + (cfg.style === 'underline' || cfg.style === 'none' ? cfg.style : 'box');
    if (cfg.noLabel) {
      inner = '';
    } else {
      const labelSizeDecl = cfg.labelSize ? ` style="font-size:${Math.max(6,parseInt(cfg.labelSize,10)||13)}px"` : '';
      inner=`<span class="fw-label${cfg.labelBold?' fw-label-bold':''}"${labelSizeDecl}>${esc(cfg.label||cfg.type)}${cfg.required?'<span class="fw-req">*</span>':''}</span>`;
    }
    if(interactive) inner+=`<span class="fw-ctrl ${styleClass}"${ctrlStyle}>${_fwInteractiveMarkup(cfg)}</span>`;
    else inner+=`<span class="fw-ctrl ${styleClass}"${ctrlStyle}>${esc(fpPreviewText(cfg))}</span>`;
  }
  const cls='fw-field'+(t.block?' fw-block':'')+(cfg.bold?' fw-custom-bold':'')+(interactive?' fw-interactive':'')+((cfg.type==='checkbox'||cfg.type==='radio')?' fw-choice-field':'')+(usedLocked?' fw-used-locked':'');
  const fieldStyle=`--fw-text:${esc(cfg.textColor||'#607d8b')};--fw-label:${esc(cfg.labelColor||'#1a1a2e')};--fw-border:${esc(cfg.borderColor||'#9e9e9e')};--fw-box-bg:${esc(cfg.boxBg||'#ffffff')};`;
  return `<span class="${cls}" id="${uid}" contenteditable="false" title="${tip}" data-fw="${data}" style="${fieldStyle}">${inner}</span>`;
}

function fpUpdateStyleControlState() {
  const style = document.getElementById('fpStyle')?.value || 'box';
  const bg = document.getElementById('fpBoxBgRow');
  if (bg) { bg.style.opacity = style === 'box' ? '1' : '.45'; bg.style.pointerEvents = style === 'box' ? '' : 'none'; }
  const bgInput = document.getElementById('fpBoxBg');
  if (bgInput) bgInput.disabled = style !== 'box';
  document.querySelectorAll('#fpStyleCards .fp-style-card').forEach(c => c.classList.toggle('on', c.dataset.v === style));
}
