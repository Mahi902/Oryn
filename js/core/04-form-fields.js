'use strict';
// Chip / card pickers that front a hidden <select>: set it, fire its own change handlers.
function fpPick(selectId, value) {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  sel.value = value;
  sel.dispatchEvent(new Event('change', {bubbles: true}));
  fpSyncControls();
}
// Re-syncs everything that mirrors a value which was set from code rather than by the user.
function fpSyncControls() {
  ['fpTextColor', 'fpLabelColor', 'fpBorderColor', 'fpBoxBg'].forEach(id => {
    const inp = document.getElementById(id);
    const fill = document.getElementById(id + '_btn')?.querySelector('.cc-swatch-fill');
    if (inp && fill) fill.style.background = inp.value;
  });
  const act = document.getElementById('fpAction')?.value;
  document.querySelectorAll('#fpActionChips .sm-chip').forEach(c => c.classList.toggle('active', c.dataset.v === act));
}

// Live preview: the exact markup fpSave() would insert, shown inert inside the modal.
function fpRefreshPreview() {
  const m = document.getElementById('fieldPropsMdl');
  const host = document.getElementById('fpPreview');
  const type = m && m.dataset.type;
  if (!host || !type) return;
  const keepUid = _lastFwUid;
  let cfg = null;
  try {
    cfg = fpGatherConfig(type);
    host.innerHTML = buildFieldMarkup(cfg);
  } catch (err) { host.innerHTML = ''; }
  _lastFwUid = keepUid;
  const f = host.firstElementChild;
  if (f) ['id', 'contenteditable', 'data-fw', 'title'].forEach(a => f.removeAttribute(a));
  const t = FIELD_TYPES.find(x => x.id === type);
  const flags = [t ? t.label : 'Field'];
  if (cfg && cfg.required) flags.push('Required');
  if (cfg && cfg.readonly) flags.push('Read-only');
  if (cfg && cfg.singleUse) flags.push('Single use');
  document.getElementById('fpPreviewLabel').textContent = flags.join(' · ');
}
(function () {
  const m = document.getElementById('fieldPropsMdl');
  if (!m) return;
  let raf = 0;
  const go = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fpRefreshPreview); };
  m.addEventListener('input', go);
  m.addEventListener('change', go);
})();

function fpSave() {
  const type = document.getElementById('fieldPropsMdl').dataset.type;
  const cfg = fpGatherConfig(type);
  if (fpEditTarget) {
    const oldCfg = _fwGetCfg(fpEditTarget);
    // Once a single-use field has been clicked/chosen, re-opening its
    // Field Properties to tweak something else must not silently unlock
    // it again — carry the used flag forward regardless of what the
    // Single Use checkbox is set to right now.
    if (oldCfg.usedOnce) cfg.usedOnce = true;
  }
  const html = buildFieldMarkup(cfg);
  let newEl = null;

  if (fpEditTarget && fpEditTarget.parentNode) {
    const wasFree = fpEditTarget.style.position === 'absolute';
    const savedPos = wasFree ? {left: fpEditTarget.style.left, top: fpEditTarget.style.top} : null;
    const wasLocked = S.lockedFields.has(fpEditTarget);
    S.lockedFields.delete(fpEditTarget);
    if (S.selField === fpEditTarget) S.selField = null;
    fpEditTarget.outerHTML = html;
    newEl = document.getElementById(_lastFwUid);
    if (newEl && savedPos) {
      // Keep the field at the same spot on the page, but let its size
      // recompute from the (possibly just-changed) width/height/content —
      // pinning the old pixel width here is what silently blocked edits
      // to the answer size from ever showing up.
      newEl.style.position = 'absolute';
      newEl.style.left = savedPos.left; newEl.style.top = savedPos.top;
      newEl.style.zIndex = '1000'; newEl.style.margin = '0';
    }
    if (newEl && wasLocked) { S.lockedFields.add(newEl); newEl.classList.add('fw-locked'); }
  } else {
    const dest = (fpTargetPage && fpTargetPage.querySelector('.page-content')) || getCurrentPageEl()?.querySelector('.page-content');
    if (dest) {
      dest.focus();
      const sel = window.getSelection();
      if (fpSavedRange && dest.contains(fpSavedRange.commonAncestorContainer)) { sel.removeAllRanges(); sel.addRange(fpSavedRange); }
      else { const r = document.createRange(); r.selectNodeContents(dest); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); }
      document.execCommand('insertHTML', false, html);
      newEl = document.getElementById(_lastFwUid);
    }
  }
  if (newEl) { wireFormField(newEl); _fwApplyExactSize(newEl); }
  checkContent(); scheduleAutoSave();
  closeMdl('fieldPropsMdl');
  showToast('Field inserted', 'success');
}

function editFormField(el) {
  const cfg = JSON.parse(decodeURIComponent(el.dataset.fw || '%7B%7D'));
  openFieldPropsModal(cfg.type, el);
}
document.addEventListener('dblclick', (e) => {
  const f = e.target.closest && e.target.closest('.fw-field');
  if (f) { e.preventDefault(); editFormField(f); }
});

/* ═══════════════════════════════════════════════════════
   FORM FIELDS — free positioning (drag like an image) +
   hold/right-click context popup (Edit, Lock, Delete)
═══════════════════════════════════════════════════════ */
let _fwPopupTarget = null;

function _fwExecuteAction(field) {
  const cfg = _fwGetCfg(field);
  const action = String(cfg.action || '').toLowerCase();
  if (!['actionbutton','button','submitbutton','resetbutton','printbutton'].includes(String(cfg.type||'').toLowerCase())) return;
  if (cfg.singleUse && cfg.usedOnce) return; // single-use button already fired — stays locked
  if (action === 'page') {
    const n = Math.max(1, parseInt(cfg.actionPage,10) || 1);
    const page = getPageElByIndex(n);
    if (page) {
      page.scrollIntoView({behavior:'smooth', block:'start'});
      S.currentContextPage = page;
      if (typeof updatePageIndicator === 'function') updatePageIndicator();
    } else showToast('Page '+n+' does not exist','error');
  } else if (action === 'url') {
    const url=String(cfg.actionValue||'').trim();
    if (url) window.open(url,'_blank','noopener');
  } else if (action === 'js') {
    try { Function(String(cfg.actionValue||''))(); } catch(e) { showToast('Button JavaScript error','error'); }
  } else if (action === 'reset') {
    document.querySelectorAll('#editorArea .fw-field').forEach(f=>{
      const c=_fwGetCfg(f), ctrl=f.querySelector('.fw-live-ctrl');
      if (!ctrl) return;
      if (ctrl.type==='checkbox') ctrl.checked=!!c.defaultValue;
      else if (ctrl.tagName==='SELECT') { [...ctrl.options].forEach(o=>o.selected=(o.value===String(c.defaultValue||''))); }
      else ctrl.value=c.defaultValue||'';
      f.querySelectorAll('.fw-live-ctrl').forEach(_fwMirrorValue);
    });
    scheduleAutoSave();
  } else if (action === 'print') {
    window.print();
  }
  if (cfg.singleUse && !cfg.usedOnce) {
    // First click on a single-use button: lock it so it can never be
    // triggered again, instead of leaving it live and clickable.
    cfg.usedOnce = true;
    _fwEncodeCfg(field, cfg);
    field.classList.add('fw-used-locked');
    const btn = field.querySelector('.fw-action-control');
    if (btn) btn.disabled = true;
    scheduleAutoSave();
  }
}

/* What a person types or picks only changes DOM properties, which innerHTML (and so every
   save and export) ignores. Mirror it into attributes. Passwords are never written out. */
function _fwMirrorValue(el) {
  if (el.type === 'password' || el.type === 'file') return;
  if (el.type === 'checkbox' || el.type === 'radio') {
    el.closest('.fw-field').querySelectorAll('input[type="' + el.type + '"]').forEach(i => i.toggleAttribute('checked', i.checked));
  } else if (el.tagName === 'SELECT') [...el.options].forEach(o => o.toggleAttribute('selected', o.selected));
  else if (el.tagName === 'TEXTAREA') el.textContent = el.value;
  else if (el.tagName === 'INPUT') el.setAttribute('value', el.value);
}
['input', 'change'].forEach(type => document.addEventListener(type, e => {
  const el = e.target;
  if (!el.closest || !el.closest('#editorArea .fw-field')) return;
  _fwMirrorValue(el);
  if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
}));

/* Keep every form-field answer area synchronized with its saved width/height.
   Some editor operations re-wrap/reflow .fw-ctrl elements after insertion. */
function _fwApplyExactSize(field) {
  if (!field || !field.isConnected) return;
  const cfg = _fwGetCfg(field);
  const ctrl = field.querySelector(':scope > .fw-ctrl');
  if (!ctrl) return;
  const w = parseInt(cfg.width, 10);
  const h = parseInt(cfg.height, 10);
  ctrl.style.display = 'inline-flex';
  ctrl.style.boxSizing = 'border-box';
  ctrl.style.flex = '0 0 auto';
  if (Number.isFinite(w) && w > 0) ctrl.style.setProperty('width', w + 'px', 'important');
  else ctrl.style.removeProperty('width');
  if (Number.isFinite(h) && h > 0) ctrl.style.setProperty('height', h + 'px', 'important');
  else ctrl.style.removeProperty('height');

  const live = ctrl.querySelector('.fw-live-ctrl');
  if (live) {
    live.style.setProperty('width', '100%', 'important');
    if (Number.isFinite(h) && h > 0) live.style.setProperty('height', '100%', 'important');
    else live.style.removeProperty('height');
    live.style.setProperty('min-width', '0', 'important');
    live.style.setProperty('min-height', '0', 'important');
    live.style.boxSizing = 'border-box';
  }
  const lines = Math.max(1, parseInt(cfg.lines,10) || 4);
  if (live && live.tagName === 'TEXTAREA') live.rows = lines;
}

function _fwApplyAllSizes() {
  document.querySelectorAll('#editorArea .fw-field').forEach(_fwApplyExactSize);
}
let _fwSizeObserver = null;
function _fwStartSizeWatcher() {
  if (_fwSizeObserver) return;
  const root = document.getElementById('editorArea');
  if (!root) return;
  _fwSizeObserver = new MutationObserver(() => {
    // Defer so DOM replacements from the editor finish first.
    requestAnimationFrame(_fwApplyAllSizes);
  });
  _fwSizeObserver.observe(root, {subtree:true, childList:true, attributes:true, attributeFilter:['style','data-fw','class']});
  setInterval(_fwApplyAllSizes, 250);
  requestAnimationFrame(_fwApplyAllSizes);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _fwStartSizeWatcher);
else _fwStartSizeWatcher();

function wireFormField(field) {
  if (!field || field._fwBound) return;
  field._fwBound = true;
  field.addEventListener('mousedown', e => {
    if (S.lockedFields.has(field)) return;
    if (e.target.closest('.fw-live-ctrl,.fw-sign-canvas,.fw-mini-btn,.fw-dsig-btn')) return;
    startFieldDrag(e, field);
  });
  field.addEventListener('touchstart', e => {
    clearTimeout(_tpHoldTimer);
    const t = e.touches[0];
    _tpHoldTimer = setTimeout(() => { e.preventDefault(); showFieldPopup(field, t.clientX, t.clientY - 10); }, 500);
    if (!S.lockedFields.has(field) && !e.target.closest('.fw-live-ctrl,.fw-sign-canvas,.fw-mini-btn,.fw-dsig-btn')) startFieldDrag(e, field);
  }, {passive:false});
  field.addEventListener('touchend', () => clearTimeout(_tpHoldTimer));
  field.addEventListener('touchmove', () => clearTimeout(_tpHoldTimer));
  field.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); showFieldPopup(field, e.clientX, e.clientY); });
  field.addEventListener('click', e => {
    if (field._fwDragged) { field._fwDragged = false; e.preventDefault(); e.stopPropagation(); return; }
    if (e.target.closest('.fw-action-control')) { e.preventDefault(); e.stopPropagation(); _fwExecuteAction(field); return; }
    if (e.target.closest('.fw-live-ctrl,.fw-sign-canvas,.fw-mini-btn,.fw-dsig-btn')) return;
    e.stopPropagation(); pickField(field);
  });
  if (['checkbox','radio'].includes(_fwGetCfg(field).type)) _fwWireChoices(field, _fwGetCfg(field));
  if (['dropdown','combobox','listbox','multiselect'].includes(_fwGetCfg(field).type)) _fwWireSelect(field, _fwGetCfg(field));
  _fwWireAdvanced(field, _fwGetCfg(field));
}

function pickField(field) {
  if (S.selField && S.selField !== field) S.selField.classList.remove('selected');
  S.selField = field;
  field.classList.add('selected');
}
function depickField() {
  if (S.selField) { S.selField.classList.remove('selected'); S.selField = null; }
}

function startFieldDrag(e, field) {
  const isActionPress = !!(e.target && e.target.closest && e.target.closest('.fw-action-control'));
  if (!isActionPress) e.preventDefault();
  e.stopPropagation();
  field._fwDragged = false;
  pickField(field);
  S.isDragging = true;
  const t = e.touches ? e.touches[0] : e;
  const z0 = (S.zoom || 100) / 100;
  let pageContent = field.closest('.page-content');
  const startRect = pageContent.getBoundingClientRect();
  let ol, ot;
  if (field.style.position === 'absolute') {
    // Already free-positioned: its style values are the true local coords.
    // Re-deriving them from the zoomed bounding rect is what made the field
    // creep upward a little on every grab.
    ol = parseFloat(field.style.left) || 0;
    ot = parseFloat(field.style.top) || 0;
  } else {
    field.style.width = field.offsetWidth + 'px';
    const fRect = field.getBoundingClientRect();
    ol = (fRect.left - startRect.left) / z0;
    ot = (fRect.top - startRect.top) / z0;
  }
  S.dx = {sx: t.clientX, sy: t.clientY, ol, ot};
  field.style.position = 'absolute'; field.style.left = ol + 'px'; field.style.top = ot + 'px'; field.style.zIndex = '1000'; field.style.margin = '0';
  const move = ev => {
    if (!S.isDragging) return; ev.preventDefault();
    const z = (S.zoom || 100) / 100;
    const t2 = ev.touches ? ev.touches[0] : ev;
    const dxScreen = t2.clientX - S.dx.sx, dyScreen = t2.clientY - S.dx.sy;
    if (Math.abs(dxScreen) > 4 || Math.abs(dyScreen) > 4) field._fwDragged = true;
    if (!field._fwDragged) return;
    const prevPE = field.style.pointerEvents;
    field.style.pointerEvents = 'none';
    const under = document.elementFromPoint(t2.clientX, t2.clientY);
    field.style.pointerEvents = prevPE;
    const nextPage = scPageContentAt(t2.clientX, t2.clientY) || under?.closest?.('.page-content');
    if (nextPage && nextPage !== pageContent) {
      const curRect = pageContent.getBoundingClientRect();
      const absLeft = curRect.left + (S.dx.ol * z) + dxScreen;
      const absTop = curRect.top + (S.dx.ot * z) + dyScreen;
      nextPage.appendChild(field);
      pageContent = nextPage;
      const newr = nextPage.getBoundingClientRect();
      S.dx.ol = (absLeft - newr.left) / z; S.dx.ot = (absTop - newr.top) / z; S.dx.sx = t2.clientX; S.dx.sy = t2.clientY;
      field.style.left = S.dx.ol + 'px'; field.style.top = S.dx.ot + 'px';
      return;
    }
    field.style.left = (S.dx.ol + dxScreen / z) + 'px'; field.style.top = (S.dx.ot + dyScreen / z) + 'px';
  };
  const end = () => {
    S.isDragging = false;
    document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', end); document.removeEventListener('touchmove', move); document.removeEventListener('touchend', end);
    checkContent(); scheduleAutoSave();
  };
  document.addEventListener('mousemove', move); document.addEventListener('mouseup', end); document.addEventListener('touchmove', move, {passive:false}); document.addEventListener('touchend', end);
}

function showFieldPopup(field, x, y) {
  _fwPopupTarget = field;
  const pop = document.getElementById('formFieldPopup');
  const isLocked = S.lockedFields.has(field);
  const lockBtn = document.getElementById('fwLockBtn');
  const delBtn = document.getElementById('fwDeleteBtn');
  lockBtn.innerHTML = `<span class="material-symbols-outlined">${isLocked ? 'lock_open' : 'lock'}</span>${isLocked ? 'Unlock' : 'Lock'}`;
  delBtn.style.opacity = isLocked ? '0.4' : '1';
  delBtn.style.pointerEvents = isLocked ? 'none' : 'auto';
  pop.classList.add('open');
  positionPopup(pop, x, y);
}
function hideFieldPopup() {
  const p = document.getElementById('formFieldPopup');
  if (p) p.classList.remove('open', 'bottom-sheet');
  hideMobileSheetBackdrop();
  _fwPopupTarget = null;
}

function toggleFieldLock() {
  const field = _fwPopupTarget;
  if (!field) return;
  if (S.lockedFields.has(field)) {
    S.lockedFields.delete(field);
    field.classList.remove('fw-locked');
    showToast('Field unlocked', 'info');
  } else {
    S.lockedFields.add(field);
    field.classList.add('fw-locked');
    showToast('Field locked', 'info');
  }
  hideFieldPopup();
}

function formFieldPopupDelete() {
  if (!_fwPopupTarget) return;
  if (S.lockedFields.has(_fwPopupTarget)) { showToast('Field is locked — unlock first', 'error'); return; }
  S.lockedFields.delete(_fwPopupTarget);
  _fwPopupTarget.remove();
  checkContent();
  hideFieldPopup();
  depickField();
}

function formFieldPopupEdit() {
  if (!_fwPopupTarget) return;
  const field = _fwPopupTarget;
  hideFieldPopup();
  editFormField(field);
}

// Sync both the heading label and font-size input whenever selection changes
document.addEventListener('selectionchange', () => {
  // Interacting with the size/format-block toolbar controls themselves fires
  // a selectionchange (focus leaves the editor), which would otherwise stomp
  // the value the user is trying to set. Ignore those.
  const active = document.activeElement;
  if (active && active.id === 'fontSize') return;

  // Applying a font-size wraps text in a new span, which itself fires an
  // async selectionchange as the browser's selection re-settles — often
  // onto the generic editor container rather than the styled text. Ignore
  // that self-inflicted noise so it can't stomp the value we just set.
  if (_fsApplying) return;

  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  let node = sel.getRangeAt(0).startContainer;
  if (node.nodeType === 3) node = node.parentElement;
  if (!node) return;

  // Ignore selection changes that land outside the editable page content
  // (e.g. the browser collapsing selection onto a toolbar/wrapper element) —
  // keep showing the last real value instead of syncing to unrelated markup.
  if (!node.closest('.page-content[contenteditable="true"]')) return;

  // A genuine move away from the span we were resizing — stop tracking it.
  if (_fsActiveSpan && node !== _fsActiveSpan && !_fsActiveSpan.contains(node)) {
    _fsActiveSpan = null;
  }

  // --- Heading label ---
  const block = node.closest('h1,h2,h3,h4,h5,h6,blockquote,pre,p');
  const tagMap = {H1:'Heading 1',H2:'Heading 2',H3:'Heading 3',H4:'Heading 4',H5:'Heading 5',H6:'Heading 6',P:'Paragraph',BLOCKQUOTE:'Blockquote',PRE:'Preformatted'};
  const lblEl = document.getElementById('formatBlockLabel');
  if (lblEl) lblEl.textContent = block ? (tagMap[block.tagName] || 'Paragraph') : 'Paragraph';

  // --- Font size input ---
  const fsSrc = node.closest('[style*="font-size"]') || block || node;
  const fs = fsSrc ? parseInt(getComputedStyle(fsSrc).fontSize) : NaN;
  const szEl = document.getElementById('fontSize');
  if (szEl && !isNaN(fs)) szEl.value = _pxToPt(fs);
});

/* ═══════════════════════════════════════════════════════
   INDENT POPUP
═══════════════════════════════════════════════════════ */
let _indentSavedRange = null;

function openIndentPopup(e) {
  e.stopPropagation();
  // Save selection BEFORE the popup steals focus
  const sel = window.getSelection();
  _indentSavedRange = (sel && sel.rangeCount) ? sel.getRangeAt(0).cloneRange() : null;
  const popup = document.getElementById('indentPopup');
  popup.style.display = 'block';
  const r = e.target.closest('.cpp-btn').getBoundingClientRect();
  popup.style.left = r.left + 'px';
  popup.style.top = (r.bottom + 6) + 'px';
  requestAnimationFrame(() => {
    const pr = popup.getBoundingClientRect();
    if (pr.right > window.innerWidth - 8) popup.style.left = Math.max(4, window.innerWidth - pr.width - 8) + 'px';
    if (pr.bottom > window.innerHeight - 8) popup.style.top = Math.max(4, r.top - pr.height - 6) + 'px';
  });
  setTimeout(() => {
    const close = (ev) => {
      if (!popup.contains(ev.target)) {
        popup.style.display = 'none';
        document.removeEventListener('mousedown', close);
      }
    };
    document.addEventListener('mousedown', close);
  }, 10);
}

function applyIndentStyle(style) {
  document.getElementById('indentPopup').style.display = 'none';
  // Restore saved selection (popup click steals focus)
  const range = _indentSavedRange;
  if (!range) return;
  try {
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  } catch(e) {}
  let block = range.startContainer;
  while (block && block.nodeType !== 1) block = block.parentNode;
  while (block && block.classList && !block.classList.contains('page-content') &&
         !['P','H1','H2','H3','H4','H5','H6','DIV','LI'].includes(block.tagName)) {
    block = block.parentNode;
  }
  if (!block || block.classList && block.classList.contains('page-content')) return;

  // Clear previous indent styles
  block.style.textIndent = '';
  block.style.paddingLeft = '';
  block.style.marginLeft = '';
  // Remove any bullet markers inserted
  if (block._indentMarker) { block._indentMarker.remove(); delete block._indentMarker; }

  switch(style) {
    case 'firstline':
      block.style.textIndent = '2em';
      break;
    case 'hanging':
      block.style.textIndent = '-2em';
      block.style.paddingLeft = '2em';
      break;
    case 'triangle-out': {
      block.style.paddingLeft = '2em';
      const m = document.createElement('span');
      m.style.cssText = 'display:inline-block;width:0;height:0;border-top:6px solid transparent;border-bottom:6px solid transparent;border-left:10px solid var(--ui-link);margin-right:6px;vertical-align:middle;';
      block.insertBefore(m, block.firstChild);
      block._indentMarker = m;
      break;
    }
    case 'circle-out': {
      block.style.paddingLeft = '2em';
      const m = document.createElement('span');
      m.style.cssText = 'display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--ui-accent);margin-right:6px;vertical-align:middle;';
      block.insertBefore(m, block.firstChild);
      block._indentMarker = m;
      break;
    }
    case 'triangle-in': {
      block.style.paddingLeft = '2em';
      const m = document.createElement('span');
      m.style.cssText = 'display:inline-block;width:0;height:0;border-top:6px solid transparent;border-bottom:6px solid transparent;border-right:10px solid var(--ui-link);margin-right:6px;vertical-align:middle;';
      block.insertBefore(m, block.firstChild);
      block._indentMarker = m;
      break;
    }
    case 'circle-in': {
      block.style.paddingLeft = '2em';
      const m = document.createElement('span');
      m.style.cssText = 'display:inline-block;width:10px;height:10px;border-radius:50%;border:2px solid var(--ui-link);margin-right:6px;vertical-align:middle;';
      block.insertBefore(m, block.firstChild);
      block._indentMarker = m;
      break;
    }
  }
  scheduleAutoSave();
}

/* ═══════════════════════════════════════════════════════
   FONT CHOOSER TABS + STYLES + ONLINE FONTS
═══════════════════════════════════════════════════════ */
let _fcTextStyles = null;      // loaded text styles
let _fcOnlineFonts = null;     // all online fonts from textfonts.txt
let _fcPinnedFonts = new Set(JSON.parse(localStorage.getItem('sc_pinned_fonts') || '[]'));
let _fcLoadedOnlineFonts = new Set(JSON.parse(localStorage.getItem('sc_loaded_online_fonts') || '[]'));
let _fcFancyFonts = null;      // loaded fancy (unicode) fonts from ffonts.json

function switchFcTab(tab) {
  // Hide all panels
  const panels = {
    fonts: document.getElementById('fcPanelFontsWrap'),
    styles: document.getElementById('fcPanelStyles'),
    online: document.getElementById('fcPanelOnlineWrap'),
    fancy: document.getElementById('fcPanelFancyWrap'),
  };
  Object.entries(panels).forEach(([t, el]) => {
    if (!el) return;
    if (t === tab) {
      el.style.display = (t === 'fonts' || t === 'online' || t === 'fancy') ? 'flex' : '';
      el.style.flexDirection = 'column';
      el.style.flex = '1';
      el.style.overflow = (t === 'styles') ? 'auto' : 'hidden';
      el.style.minHeight = '0';
    } else {
      el.style.display = 'none';
    }
  });
  ['fonts','styles','online','fancy'].forEach(t => {
    const btn = document.getElementById('fcTab' + t.charAt(0).toUpperCase() + t.slice(1));
    if (btn) {
      btn.style.borderBottomColor = t === tab ? 'var(--ui-link)' : 'transparent';
      btn.style.color = t === tab ? 'var(--ui-link)' : '#888';
    }
  });
  const uploadRow = document.getElementById('fcUploadRow');
  if (uploadRow) uploadRow.style.display = tab === 'fonts' ? '' : 'none';

  if (tab === 'styles' && !_fcTextStyles) loadFcStyles();
  if (tab === 'online' && !_fcOnlineFonts) loadFcOnlineFonts();
  if (tab === 'fancy' && !_fcFancyFonts) loadFcFancyFonts();
}

async function loadFcStyles() {
  try {
    const resp = await fetch('https://mahi902.github.io/Oryn/data/json/textstyles.json');
    _fcTextStyles = await resp.json();
    // Load Google Fonts for all styles
    const families = [...new Set(_fcTextStyles.map(s => s.font).filter(Boolean))];
    families.forEach(f => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f).replace(/%20/g,'+')}:wght@400;700&display=swap`;
      document.head.appendChild(link);
    });
    renderFcStyles();
  } catch(e) {
    document.getElementById('fcStylesList').innerHTML = '<div style="text-align:center;padding:16px;color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)));font-size:13px">Failed to load styles</div>';
  }
}

function renderFcStyles() {
  const container = document.getElementById('fcStylesList');
  if (!_fcTextStyles || !container) return;
  container.innerHTML = '';
  _fcTextStyles.forEach((style, i) => {
    const item = document.createElement('div');
    item.className = 'fc-style-item';
    const previewStyle = [
      style.font ? `font-family:'${style.font}',sans-serif` : '',
      style.size ? `font-size:${style.size}px` : 'font-size:16px',
      style.bold ? 'font-weight:700' : '',
      style.italic ? 'font-style:italic' : '',
      style.underline ? 'text-decoration:underline' : '',
      style.strikethrough ? 'text-decoration:line-through' : '',
      style.color ? `color:${style.color}` : '',
      style.highlight ? `background:${style.highlight}` : '',
    ].filter(Boolean).join(';');
    item.innerHTML = `
      <div class="fc-style-preview">
        <div class="fc-style-name">${escHtml(style.name || 'Style ' + (i+1))}</div>
        <div style="${previewStyle};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">The quick brown fox</div>
      </div>`;
    item.onclick = () => applyFcStyle(style);
    container.appendChild(item);
  });
}

function applyFcStyle(style) {
  // Load the Google Font first if needed
  if (style.font) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(style.font).replace(/%20/g,'+')}:wght@400;700&display=swap`;
    document.head.appendChild(link);
  }
  // Apply to selection or document
  const family = style.font || '';
  if (FC.scope === 'selection' && FC.savedRange && !FC.savedRange.collapsed) {
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(FC.savedRange);
    // Build a style object and walk text nodes to apply
    const styleProps = {};
    if (family) styleProps.fontFamily = `'${family}', sans-serif`;
    if (style.size) styleProps.fontSize = style.size + 'px';
    if (style.bold) styleProps.fontWeight = '700';
    if (style.italic) styleProps.fontStyle = 'italic';
    if (style.color) styleProps.color = style.color;
    if (style.highlight) styleProps.background = style.highlight;
    const textDec = [];
    if (style.underline) textDec.push('underline');
    if (style.strikethrough) textDec.push('line-through');
    if (textDec.length) styleProps.textDecoration = textDec.join(' ');

    // Use tree-walk for each prop (multi-prop: wrap once with all)
    const range = FC.savedRange;
    if (!range.collapsed) {
      const textNodes = [];
      const root = range.commonAncestorContainer;
      const walker = document.createTreeWalker(
        root.nodeType === 3 ? root.parentNode : root,
        NodeFilter.SHOW_TEXT,
        { acceptNode: n => range.intersectsNode(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT }
      );
      let wn;
      while ((wn = walker.nextNode())) textNodes.push(wn);
      textNodes.forEach(tn => {
        let start = 0, end = tn.length;
        if (tn === range.startContainer) start = range.startOffset;
        if (tn === range.endContainer)   end   = range.endOffset;
        if (start >= end) return;
        if (start > 0) { tn = tn.splitText(start); end -= start; }
        if (end < tn.length) tn.splitText(end);
        const span = document.createElement('span');
        Object.assign(span.style, styleProps);
        tn.parentNode.insertBefore(span, tn);
        span.appendChild(tn);
      });
    }
  } else {
    // Apply to whole document
    if (family) {
      S.font = family;
      document.getElementById('selectedFont').textContent = family;
      document.querySelectorAll('#editorArea .page-content').forEach(p => p.style.fontFamily = `'${family}', sans-serif`);
    }
    if (style.size) document.querySelectorAll('#editorArea .page-content').forEach(p => p.style.fontSize = style.size + 'px');
  }
  closeFontChooser();
  showToast(`Style "${style.name}" applied`, 'success');
}

async function loadFcOnlineFonts() {
  try {
    const resp = await fetch('https://mahi902.github.io/Oryn/data/text/textfonts.txt');
    const text = await resp.text();
    _fcOnlineFonts = text.split('\n').map(l => l.trim()).filter(Boolean);
    // Auto-load pinned fonts
    await loadPinnedOnlineFonts();
    renderFcOnlineFonts();
  } catch(e) {
    document.getElementById('fcOnlineFontsList').innerHTML = '<div style="text-align:center;padding:16px;color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)));font-size:13px">Failed to load online fonts</div>';
  }
}

/* ═══════════════════════════════════════════════════════
   FANCY FONTS — unicode look-alike character substitution
   (𝕕𝕠𝕦𝕓𝕝𝕖-𝕤𝕥𝕣𝕦𝕔𝕜, 𝓼𝓬𝓻𝓲𝓹𝓽, etc). Loaded from ffonts.json:
   [{ name:"𝔻𝕠𝕦𝕓𝕝𝕖-𝕤𝕥𝕣𝕦𝕔𝕜", base:"a,b,c,...", fancy:"𝕒,𝕓,𝕔,..." }, ...]
   Unlike regular/online fonts (a CSS font-family), these swap the
   actual characters, so they apply the same everywhere the text
   goes — other apps, exports, PDFs — not just inside this editor.
═══════════════════════════════════════════════════════ */
async function loadFcFancyFonts() {
  const custom = _fcLoadPersistedCustomFonts();
  try {
    const resp = await fetch('https://mahi902.github.io/Oryn/data/json/ffonts.json');
    const base = await resp.json();
    const baseNames = new Set(base.map(f => f.name));
    _fcFancyFonts = base.concat(custom.filter(f => !baseNames.has(f.name)));
    renderFcFancyFonts();
  } catch(e) {
    if (custom.length) {
      _fcFancyFonts = custom;
      renderFcFancyFonts();
    } else {
      const list = document.getElementById('fcFancyFontsList');
      if (list) list.innerHTML = '<div style="text-align:center;padding:16px;color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)));font-size:13px">Failed to load fancy fonts</div>';
    }
  }
}

function _fcBuildFancyMap(fontDef) {
  if (fontDef._map) return fontDef._map;
  const bases  = String(fontDef.base  || '').split(',').map(s => s.trim());
  const fancies = String(fontDef.fancy || '').split(',').map(s => s.trim());
  const map = new Map();
  bases.forEach((b, i) => { if (b && fancies[i]) map.set(b, fancies[i]); });
  fontDef._map = map; // cache on the def so repeated use/preview is instant
  return map;
}

function fcFancyTransform(text, map) {
  return [...text].map(ch => map.get(ch) || map.get(ch.toLowerCase()) || ch).join('');
}

function renderFcFancyFonts() {
  const container = document.getElementById('fcFancyFontsList');
  if (!_fcFancyFonts || !container) return;
  container.innerHTML = '';
  _fcFancyFonts.forEach((fontDef, i) => {
    const map = _fcBuildFancyMap(fontDef);
    const item = document.createElement('div');
    item.className = 'fc-style-item';
    item.dataset.name = (fontDef.name || '').toLowerCase();
    const sample = fcFancyTransform('The quick brown fox', map);
    item.innerHTML = `
      <div class="fc-style-preview">
        <div class="fc-style-name">${escHtml(fontDef.name || 'Fancy ' + (i+1))}</div>
        <div style="font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escHtml(sample)}</div>
      </div>`;
    item.onclick = () => fcApplyFancyFont(fontDef);
    container.appendChild(item);
  });
}

function filterFcFancyFonts(query) {
  const list = document.getElementById('fcFancyFontsList');
  if (!list) return;
  const q = query.trim().toLowerCase();
  list.querySelectorAll('.fc-style-item').forEach(item => {
    item.style.display = (!q || (item.dataset.name || '').includes(q)) ? '' : 'none';
  });
}

/* Find the "true" original text behind a text node: if it (or its exact
   parent span) was already fancified, pull the stored base back out
   instead of transforming the already-fancy glyphs a second time. */
function _fcGetBaseForNode(tn) {
  const parent = tn.parentElement;
  if (parent && parent.classList && parent.classList.contains('fc-fancy-text') &&
      parent.hasAttribute('data-fc-base') && parent.textContent === tn.data) {
    return parent.getAttribute('data-fc-base');
  }
  return tn.data;
}

function fcApplyFancyFont(fontDef) {
  const map = _fcBuildFancyMap(fontDef);
  if (FC.scope === 'selection' && FC.savedRange && !FC.savedRange.collapsed) {
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(FC.savedRange);
    const range = FC.savedRange;
    // Walk every text node touched by the selection and recover each one's
    // true base characters (not whatever fancy glyphs are currently shown).
    const root = range.commonAncestorContainer;
    const walker = document.createTreeWalker(
      root.nodeType === 3 ? root.parentNode : root,
      NodeFilter.SHOW_TEXT,
      { acceptNode: n => range.intersectsNode(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT }
    );
    const nodes = [];
    let wn;
    while ((wn = walker.nextNode())) nodes.push(wn);
    let baseText = '';
    nodes.forEach(tn => {
      let start = 0, end = tn.length;
      if (tn === range.startContainer) start = range.startOffset;
      if (tn === range.endContainer)   end   = range.endOffset;
      if (start >= end) return;
      baseText += _fcGetBaseForNode(tn).slice(start, end);
    });
    const transformed = fcFancyTransform(baseText, map);
    range.deleteContents();
    const span = document.createElement('span');
    span.className = 'fc-fancy-text';
    span.setAttribute('data-fc-base', baseText);
    span.textContent = transformed;
    range.insertNode(span);
    sel.removeAllRanges();
  } else {
    // Whole document: walk every text node on every page, recover each
    // one's base characters, and re-wrap with the new font's glyphs.
    document.querySelectorAll('#editorArea .page-content').forEach(page => {
      const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT, null);
      const nodes = [];
      let n;
      while ((n = walker.nextNode())) nodes.push(n);
      nodes.forEach(tn => {
        if (!tn.data) return;
        const parent = tn.parentElement;
        const oldSpan = (parent && parent.classList && parent.classList.contains('fc-fancy-text') &&
                          parent.hasAttribute('data-fc-base') && parent.textContent === tn.data) ? parent : null;
        const base = _fcGetBaseForNode(tn);
        const span = document.createElement('span');
        span.className = 'fc-fancy-text';
        span.setAttribute('data-fc-base', base);
        span.textContent = fcFancyTransform(base, map);
        if (oldSpan) oldSpan.replaceWith(span);
        else tn.parentNode.replaceChild(span, tn);
      });
    });
  }
  closeFontChooser();
  scheduleAutoSave();
  showToast(`"${fontDef.name}" applied`, 'success');
}

/* ── Custom Fancy Fonts: load your own {name,base,fancy} JSON, either by
   URL or by uploading a file (revealed by swiping the URL bar). Custom
   fonts persist in localStorage so they're still there next visit. ── */
function _fcNormalizeFancyList(raw) {
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter(f => f && f.name && f.base && f.fancy).map(f => ({ name: String(f.name), base: String(f.base), fancy: String(f.fancy) }));
}

function _fcLoadPersistedCustomFonts() {
  try { return JSON.parse(localStorage.getItem('sc_custom_fancy_fonts') || '[]'); }
  catch { return []; }
}

function _fcAddCustomFonts(newFonts, sourceLabel) {
  const valid = _fcNormalizeFancyList(newFonts);
  if (!valid.length) { showToast('No valid fancy fonts found in that JSON', 'warning'); return; }
  if (!_fcFancyFonts) _fcFancyFonts = [];
  const existingNames = new Set(_fcFancyFonts.map(f => f.name));
  const added = valid.filter(f => !existingNames.has(f.name));
  _fcFancyFonts.push(...added);
  const persisted = _fcLoadPersistedCustomFonts();
  const persistedNames = new Set(persisted.map(f => f.name));
  added.forEach(f => { if (!persistedNames.has(f.name)) persisted.push(f); });
  localStorage.setItem('sc_custom_fancy_fonts', JSON.stringify(persisted));
  renderFcFancyFonts();
  showToast(added.length ? `${added.length} fancy font${added.length===1?'':'s'} added${sourceLabel ? ' from ' + sourceLabel : ''}` : 'Already added', added.length ? 'success' : 'info');
}

async function loadFcFancyCustomUrl() {
  const inp = document.getElementById('fcFancyUrlInp');
  if (!inp) return;
  const url = inp.value.trim();
  if (!url) { showToast('Enter a fancy fonts JSON URL', 'warning'); return; }
  const btn = document.getElementById('fcFancyUrlBtn');
  if (btn) { btn.textContent = '…'; btn.disabled = true; }
  try {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error('Request failed');
    const data = await resp.json();
    _fcAddCustomFonts(data, 'URL');
    inp.value = '';
  } catch (e) {
    showToast('Could not load that JSON URL', 'error');
  } finally {
    if (btn) { btn.textContent = 'Load'; btn.disabled = false; }
  }
}

function handleFcFancyJsonUpload(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      _fcAddCustomFonts(data, file.name);
    } catch (e) {
      showToast('That file isn\'t valid JSON', 'error');
    }
  };
  reader.onerror = () => showToast('Could not read that file', 'error');
  reader.readAsText(file);
  input.value = '';
  // Snap the swipe row back closed after upload
  _fcCloseSwipeReveal();
}

/* Swipe-to-reveal binder: drag the front row left to reveal the hidden
   "Upload JSON" action behind it, like a mobile list-item swipe action. */
let _fcSwipeState = null;
function bindFcSwipeReveal(wrapId, frontId, revealSel, handleSel) {
  function bind() {
    const wrap = document.getElementById(wrapId);
    const front = document.getElementById(frontId);
    if (!wrap || !front) { setTimeout(bind, 300); return; }
    const reveal = wrap.querySelector(revealSel);
    const handle = handleSel ? front.querySelector(handleSel) : front;
    if (!reveal || !handle) { setTimeout(bind, 300); return; }
    let startX = 0, baseX = 0, dragging = false, open = false;
    const maxReveal = () => Math.min(reveal.scrollWidth + 14, 170);
    const setX = (x) => { front.style.transform = `translateX(${x}px)`; };
    const start = (x) => { startX = x; baseX = open ? -maxReveal() : 0; dragging = true; front.classList.add('dragging'); };
    const move = (x) => {
      if (!dragging) return;
      const dx = Math.min(0, Math.max(-maxReveal(), baseX + (x - startX)));
      setX(dx);
    };
    const end = (x) => {
      if (!dragging) return;
      dragging = false;
      front.classList.remove('dragging');
      const dx = Math.min(0, Math.max(-maxReveal(), baseX + (x - startX)));
      if (dx < -maxReveal() / 2) { setX(-maxReveal()); open = true; }
      else { setX(0); open = false; }
    };
    // Drag can only be started from the chevron handle — the input and Load
    // button underneath stay normally clickable/focusable at all times.
    handle.addEventListener('touchstart', e => start(e.touches[0].clientX), { passive: true });
    handle.addEventListener('mousedown', e => { start(e.clientX); e.preventDefault(); });
    // Once started, track movement/release anywhere (finger/mouse can wander off the handle).
    document.addEventListener('touchmove', e => { if (dragging) move(e.touches[0].clientX); }, { passive: true });
    document.addEventListener('touchend', e => { if (dragging) end(e.changedTouches[0].clientX); });
    document.addEventListener('mousemove', e => move(e.clientX));
    document.addEventListener('mouseup', e => end(e.clientX));
    _fcSwipeState = { close: () => { setX(0); open = false; } };
  }
  bind();
}
function _fcCloseSwipeReveal() { if (_fcSwipeState) _fcSwipeState.close(); }
bindFcSwipeReveal('fcFancyUrlSwipeWrap', 'fcFancyUrlFront', '.fc-url-swipe-reveal', '.fc-url-swipe-hint');

async function loadPinnedOnlineFonts() {
  if (!_fcOnlineFonts) return;
  for (const url of _fcOnlineFonts) {
    const fontName = extractFontNameFromUrl(url);
    if (!fontName) continue;
    if (_fcPinnedFonts.has(url) || _fcLoadedOnlineFonts.has(url)) {
      await injectOnlineFontLink(url, fontName);
    }
  }
}

function extractFontNameFromUrl(url) {
  // Handle Google Fonts URLs: .../css2?family=FontName:wght@...
  try {
    const u = new URL(url);
    const family = u.searchParams.get('family');
    if (family) return family.split(':')[0].replace(/\+/g, ' ');
    // Fallback: extract from path
    const parts = u.pathname.split('/');
    return parts[parts.length - 1].split('.')[0].replace(/-/g,' ');
  } catch {
    // Plain name
    return url.split('/').pop().split('?')[0].replace(/\.(css2?|woff2?)$/, '').replace(/-/g,' ');
  }
}

async function injectOnlineFontLink(url, fontName) {
  // Build a stable ID from the font name — just injects the CSS link for preview/use
  const safeId = 'online-font-' + (fontName || '').replace(/[^a-zA-Z0-9]/g,'_');
  if (!document.getElementById(safeId)) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = url;
    link.id = safeId;
    document.head.appendChild(link);
    // Brief wait so the font starts loading and previews render
    await new Promise(r => setTimeout(r, 300));
  }
  return fontName;
}

function renderFcOnlineFonts() {
  const container = document.getElementById('fcOnlineFontsList');
  if (!_fcOnlineFonts || !container) return;
  container.innerHTML = '';
  _fcOnlineFonts.forEach((url, idx) => {
    const fontName = extractFontNameFromUrl(url);
    if (!fontName) return;
    const isPinned = _fcPinnedFonts.has(url);
    const isLoaded = _fcLoadedOnlineFonts.has(url);
    const item = document.createElement('div');
    item.className = 'fc-online-item' + (isPinned ? ' pinned' : '') + (isLoaded ? ' loaded' : '');
    item.dataset.url = url;
    item.dataset.fontname = fontName;

    const nameDiv = document.createElement('div');
    nameDiv.style.cssText = 'flex:1;min-width:0;';
    const nameEl = document.createElement('div');
    nameEl.style.cssText = `font-size:14px;color:var(--ui-text);font-family:'${fontName}',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis`;
    nameEl.textContent = fontName;
    const statusEl = document.createElement('div');
    statusEl.className = 'fc-online-status';
    statusEl.style.cssText = 'font-size:11px;color:var(--ui-muted);margin-top:2px';
    statusEl.textContent = isPinned ? 'Pinned · auto-loads' : (isLoaded ? 'Loaded' : 'Click to apply');
    nameDiv.appendChild(nameEl);
    nameDiv.appendChild(statusEl);

    const pinBtn = document.createElement('button');
    pinBtn.className = 'fc-online-pin-btn' + (isPinned ? ' pinned' : '');
    pinBtn.title = isPinned ? 'Unpin font' : 'Pin font (auto-loads next time)';
    pinBtn.innerHTML = `<span class="material-symbols-outlined" style="font-size:18px">${isPinned ? 'push_pin' : 'keep'}</span>`;
    pinBtn.onclick = (e) => { e.stopPropagation(); toggleOnlineFontPin(url, idx); };

    const delBtn = document.createElement('button');
    delBtn.className = 'fc-online-pin-btn';
    delBtn.title = 'Remove from list';
    delBtn.style.display = (isLoaded || isPinned) ? 'flex' : 'none';
    delBtn.innerHTML = `<span class="material-symbols-outlined" style="font-size:16px;color:#ccc">close</span>`;
    delBtn.onclick = (e) => {
      e.stopPropagation();
      _fcLoadedOnlineFonts.delete(url);
      _fcPinnedFonts.delete(url);
      localStorage.setItem('sc_loaded_online_fonts', JSON.stringify([..._fcLoadedOnlineFonts]));
      localStorage.setItem('sc_pinned_fonts', JSON.stringify([..._fcPinnedFonts]));
      // Remove from font list panel too
      const flist = document.getElementById('fcPanelFonts');
      if (flist) {
        const el = flist.querySelector(`.fc-font-item[data-font="${fontName}"]`);
        if (el) el.remove();
      }
      showToast(`"${fontName}" removed`, 'info');
      renderFcOnlineFonts();
    };

    item.appendChild(nameDiv);
    item.appendChild(pinBtn);
    item.appendChild(delBtn);

    item.addEventListener('click', async () => {
      if (!_fcLoadedOnlineFonts.has(url)) {
        statusEl.textContent = 'Loading…';
        await injectOnlineFontLink(url, fontName);
        addFcFontOption(fontName);
        _fcLoadedOnlineFonts.add(url);
        localStorage.setItem('sc_loaded_online_fonts', JSON.stringify([..._fcLoadedOnlineFonts]));
        item.classList.add('loaded');
        statusEl.textContent = 'Loaded';
        delBtn.style.display = 'flex';
        showToast(`Font "${fontName}" loaded`, 'success');
      }
      fcSelectFont(fontName);
    });
    container.appendChild(item);

    // Auto-inject for preview (only pinned/loaded — others lazy on click)
    if (isLoaded || isPinned) {
      injectOnlineFontLink(url, fontName).then(() => addFcFontOption(fontName));
    }
  });
}

function toggleOnlineFontPin(url, idx) {
  if (_fcPinnedFonts.has(url)) {
    _fcPinnedFonts.delete(url);
    showToast('Font unpinned', 'info');
  } else {
    _fcPinnedFonts.add(url);
    showToast('Font pinned — will auto-load next time', 'success');
    // Load it now too
    const fontName = extractFontNameFromUrl(url);
    injectOnlineFontLink(url, fontName);
    addFcFontOption(fontName);
  }
  localStorage.setItem('sc_pinned_fonts', JSON.stringify([..._fcPinnedFonts]));
  // Re-render
  renderFcOnlineFonts();
}

// Load pinned fonts on startup
(function() {
  const pinned = JSON.parse(localStorage.getItem('sc_pinned_fonts') || '[]');
  const loaded = JSON.parse(localStorage.getItem('sc_loaded_online_fonts') || '[]');
  _fcPinnedFonts = new Set(pinned);
  _fcLoadedOnlineFonts = new Set(loaded);
  // Load immediately
  [...pinned, ...loaded].forEach(url => {
    const fontName = extractFontNameFromUrl(url);
    if (!fontName) return;
    injectOnlineFontLink(url, fontName);
  });
})();

// Store font links in document (for recents, drive, template, scd)
function getImportedFontLinks() {
  const links = [];
  _fcLoadedOnlineFonts.forEach(url => links.push(url));
  _fcPinnedFonts.forEach(url => { if (!links.includes(url)) links.push(url); });
  return links;
}

/* ═══════════════════════════════════════════════════════
   FONT SELF-HEAL: scan the doc for fonts actually in use and
   auto-load any that aren't available yet.
   This is a safety net on top of the importedFontLinks restore
   in loadData(): it catches fonts referenced by inline
   font-family styles in the content (per-selection font runs,
   the document-wide font, header/footer/watermark fonts) whose
   link never made it into (or was dropped from) the saved
   importedFontLinks list — including documents saved before this
   fix, where that list could end up incomplete.
   ═══════════════════════════════════════════════════════ */
const _SC_SYSTEM_FONTS = new Set([
  'default','inherit','initial','unset','serif','sans-serif','monospace',
  'cursive','fantasy','system-ui','ui-sans-serif','ui-serif','ui-monospace',
  'arial','helvetica','helvetica neue','segoe ui','tahoma','verdana','geneva',
  'times new roman','times','georgia','courier new','courier','trebuchet ms',
  'comic sans ms','impact','calibri','cambria','consolas','lucida console',
  'lucida sans unicode','palatino linotype','book antiqua','arial black',
  'material symbols outlined','material icons','bootstrap-icons'
]);

// Fonts currently known/available to the editor by any means: embedded
// (uploaded) fonts, fonts already loaded via an online link, and anything
// that already has a matching stylesheet/@font-face tag in <head>.
function _scKnownFontNames() {
  const known = new Set();
  Object.keys(S.fonts || {}).forEach(n => known.add(n.toLowerCase()));
  (_fcLoadedOnlineFonts || new Set()).forEach(url => {
    const n = extractFontNameFromUrl(url);
    if (n) known.add(n.toLowerCase());
  });
  (_fcPinnedFonts || new Set()).forEach(url => {
    const n = extractFontNameFromUrl(url);
    if (n) known.add(n.toLowerCase());
  });
  document.querySelectorAll('link[id^="online-font-"], style[data-efont]').forEach(el => {
    const raw = el.dataset && el.dataset.efont ? el.dataset.efont
      : (el.id || '').replace(/^online-font-/, '').replace(/_/g, ' ');
    if (raw) known.add(raw.toLowerCase());
  });
  return known;
}

// Pull the primary font-family name out of a CSS font-family value,
// e.g. "'Playfair Display', serif" → "Playfair Display".
function _scPrimaryFontName(fontFamilyValue) {
  if (!fontFamilyValue) return null;
  const first = fontFamilyValue.split(',')[0].trim().replace(/^["']|["']$/g, '').trim();
  return first || null;
}

// Scan the loaded document for every font-family actually referenced,
// across content, headers/footers, watermark and page containers.
function _scCollectDocumentFontNames() {
  const names = new Set();
  const consider = (val) => {
    const name = _scPrimaryFontName(val);
    if (name && !_SC_SYSTEM_FONTS.has(name.toLowerCase())) names.add(name);
  };
  document.querySelectorAll(
    '#editorArea .page-content, #editorArea .page-content *, ' +
    '#editorArea .page-header-area, #editorArea .page-header-area *, ' +
    '#editorArea .page-footer-area, #editorArea .page-footer-area *, ' +
    '#editorArea .watermark'
  ).forEach(el => {
    if (el.style && el.style.fontFamily) consider(el.style.fontFamily);
    const fAttr = el.getAttribute && el.getAttribute('face');
    if (fAttr) consider(fAttr);
  });
  // The document-wide selected font (applied to .page-content containers).
  if (S.font && S.font !== 'Default') consider(S.font);
  return names;
}

// Best-effort auto-load of a font we don't recognise yet, via Google Fonts.
async function _scAutoLoadFont(name) {
  try {
    const url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, '+')}:wght@400;500;600;700&display=swap`;
    await injectOnlineFontLink(url, name);
    // Confirm the font actually resolved before registering it as "loaded" —
    // an unknown/misspelled name still returns a (near-empty) stylesheet.
    let resolved = true;
    if (document.fonts && document.fonts.check) {
      try { await document.fonts.load(`16px "${name}"`); resolved = document.fonts.check(`16px "${name}"`); } catch { resolved = true; }
    }
    if (!resolved) return false;
    addFcFontOption(name);
    if (!_fcLoadedOnlineFonts) _fcLoadedOnlineFonts = new Set();
    if (!_fcLoadedOnlineFonts.has(url)) {
      _fcLoadedOnlineFonts.add(url);
      localStorage.setItem('sc_loaded_online_fonts', JSON.stringify([..._fcLoadedOnlineFonts]));
    }
    return true;
  } catch {
    return false;
  }
}

// Double-checks that every font used in the currently loaded document is
// actually available, and silently auto-loads anything that's missing.
// Safe to call repeatedly — already-known fonts are skipped.
async function verifyAndAutoLoadDocumentFonts() {
  const used = _scCollectDocumentFontNames();
  if (used.size === 0) return;
  const known = _scKnownFontNames();
  const missing = [...used].filter(n => !known.has(n.toLowerCase()));
  if (missing.length === 0) return;
  let recovered = 0;
  for (const name of missing) {
    if (await _scAutoLoadFont(name)) recovered++;
  }
  if (recovered > 0 && typeof scheduleAutoSave === 'function') {
    // Persist the recovered font link(s) so they survive the next reload too.
    scheduleAutoSave();
  }
}

/* ═══════════════════════════════════════════════════════
   TEXT POPUP
═══════════════════════════════════════════════════════ */
let _tpHoldTimer = null, _hrPopupTarget = null, _imgPopupTarget = null;
let _tpPeekMode = false;

function showTextPopup(x, y) { _showTextPopupCore(x, y); aedCheckTextPopup(); }
function _showTextPopupCore(x, y) {
  const pop = document.getElementById('textPopup');
  pop.classList.add('open');
  pop.classList.remove('peek-mode');
  _tpPeekMode = false;
  // Position BELOW selection, never covering it
  const sel = window.getSelection();
  let posY = y + 18;
  if (sel && sel.rangeCount) {
    try {
      const r = sel.getRangeAt(0).getBoundingClientRect();
      if (r && r.bottom) posY = r.bottom + 10;
    } catch(e) {}
  }
  positionPopup(pop, x, posY);
  const selEl = sel && sel.rangeCount ? sel.getRangeAt(0).startContainer.parentElement : null;
  if (selEl) { const fs = parseInt(getComputedStyle(selEl).fontSize); if (!isNaN(fs)) document.getElementById('tpSizeInp').value = _pxToPt(fs); }
  checkTextPopupForLink();
  checkTextPopupSingleWord();
  ceCheckTextPopup();
  sumCheckTextPopup();
  syncSnippetButtonState();
}

function hideTextPopup() { const p=document.getElementById('textPopup'); p.classList.remove('open','bottom-sheet','peek-mode'); _tpPeekMode = false; hideMobileSheetBackdrop(); }

/* ── Continue Selection (mobile peek mode) ───────────────────────────
   Lets the user shrink the bottom-sheet down to a small pull-tab so they
   can make a fresh text selection underneath, then tap the tab to bring
   the toolbar back for the new selection. */
function continueSelectionMode() {
  const pop = document.getElementById('textPopup');
  if (!pop.classList.contains('bottom-sheet')) return;
  pop.classList.add('peek-mode');
  _tpPeekMode = true;
  hideMobileSheetBackdrop();
}

function resumeFromPeek() {
  const pop = document.getElementById('textPopup');
  pop.classList.remove('peek-mode');
  _tpPeekMode = false;
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed && sel.toString().trim()) {
    const r = sel.getRangeAt(0).getBoundingClientRect();
    showTextPopup(r.left, r.bottom - 10);
  } else {
    showMobileSheetBackdrop();
  }
}

/* ═══════════════════════════════════════════════════════
   MULTI-SNIPPET SELECTION
   "Select another snippet" captures the current text selection (up to 10
   at a time), visually marks it so it stays visible even after the user
   selects something else (the Selection API can only show one live range
   at a time), and lists every captured snippet in a floating panel where
   each one can be crossed out individually.
   ═══════════════════════════════════════════════════════ */
const SNIP = { items: [], max: 10 }; // items: [{ num, wrapper, text }]

function syncSnippetButtonState() {
  const btn = document.getElementById('tpSnippetBtn');
  const atMax = SNIP.items.length >= SNIP.max;
  if (btn) {
    btn.classList.toggle('at-max', atMax);
    btn.title = atMax ? `Maximum ${SNIP.max} snippets` : 'Select another snippet';
  }
  const toolbarAddBtn = document.getElementById('snippetToolbarAddBtn');
  if (toolbarAddBtn) {
    toolbarAddBtn.classList.toggle('at-max', atMax);
    toolbarAddBtn.title = atMax ? `Maximum ${SNIP.max} snippets` : 'Select another snippet';
  }
  const badge = document.getElementById('tpSnippetBadge');
  if (badge) {
    if (SNIP.items.length > 0) {
      badge.textContent = SNIP.items.length;
      badge.classList.add('show');
    } else {
      badge.classList.remove('show');
    }
  }
}

function addSnippetFromSelection() {
  if (SNIP.items.length >= SNIP.max) {
    showToast(`You can select up to ${SNIP.max} snippets at once`, 'warning');
    return;
  }
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) { hideTextPopup(); return; }
  const range = sel.getRangeAt(0);
  const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
  const root = startEl && startEl.closest('.page-content,.page-header-area,.page-footer-area,[contenteditable="true"]');
  if (!root) { hideTextPopup(); return; }

  let wrapper;
  try {
    const frag = range.extractContents();
    wrapper = document.createElement('span');
    wrapper.className = 'sc-snippet-mark';
    wrapper.appendChild(frag);
    range.insertNode(wrapper);
  } catch (e) {
    hideTextPopup();
    return;
  }

  const text = wrapper.textContent || '';
  const num = SNIP.items.length + 1;
  wrapper.dataset.snippetNum = num;
  SNIP.items.push({ num, wrapper, text });

  // Collapse the selection to just after the new marker so the browser
  // doesn't keep highlighting text that now belongs to the snippet mark.
  sel.removeAllRanges();
  const collapseRange = document.createRange();
  collapseRange.setStartAfter(wrapper);
  collapseRange.collapse(true);
  sel.addRange(collapseRange);

  // On the mobile bottom-sheet, this button doubles as "Continue
  // Selection": peek the sheet down to its pull-tab instead of fully
  // closing it, so the user can go straight into picking the next
  // snippet. On desktop there's no peek concept, so just close normally.
  const pop = document.getElementById('textPopup');
  if (pop && pop.classList.contains('bottom-sheet') && SNIP.items.length < SNIP.max) {
    pop.classList.add('peek-mode');
    _tpPeekMode = true;
    hideMobileSheetBackdrop();
  } else {
    hideTextPopup();
  }

  renderSnippetPanel();
  showToast(
    SNIP.items.length >= SNIP.max
      ? `Snippet ${num} added — limit reached (${SNIP.max}/${SNIP.max})`
      : `Snippet ${num} added — select more text to add another`,
    'success'
  );
}
