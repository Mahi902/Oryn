'use strict';
// Scrolls a captured snippet into view and briefly flashes it, so tapping
// it in either the floating panel or the toolbar bar shows exactly where
// it is in the document.
function _scFlashSnippet(wrapper) {
  if (!wrapper || !wrapper.isConnected) return;
  wrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });
  try {
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(wrapper);
    sel.removeAllRanges();
    sel.addRange(r);
  } catch (e) {}
  wrapper.classList.remove('sc-snippet-flash');
  void wrapper.offsetWidth; // restart the CSS animation even if still flashing
  wrapper.classList.add('sc-snippet-flash');
  setTimeout(() => wrapper.classList.remove('sc-snippet-flash'), 1000);
}

function renderSnippetPanel() {
  const panel = document.getElementById('snippetPanel');
  const list = document.getElementById('snippetPanelList');
  const count = document.getElementById('snippetPanelCount');
  const hint = document.getElementById('snippetPanelHint');
  const toolbar = document.getElementById('snippetToolbar');
  const chips = document.getElementById('snippetToolbarChips');

  const hasItems = SNIP.items.length > 0;
  if (toolbar) toolbar.classList.toggle('open', hasItems);
  document.body.classList.toggle('sc-snippet-bar-on', hasItems);
  if (!hasItems) {
    if (panel) panel.classList.remove('open');
    if (list) list.innerHTML = '';
    if (chips) chips.innerHTML = '';
    syncSnippetButtonState();
    return;
  }

  // Floating panel (desktop/wide screens)
  if (panel && list) {
    panel.classList.add('open');
    if (count) count.textContent = `${SNIP.items.length}/${SNIP.max}`;
    if (hint) hint.style.display = SNIP.items.length >= SNIP.max ? 'none' : '';
    list.innerHTML = '';
    SNIP.items.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'snippet-row';
      row.title = 'Click to jump to this snippet';
      row.onclick = () => _scFlashSnippet(item.wrapper);
      const numEl = document.createElement('span');
      numEl.className = 'snippet-row-num';
      numEl.textContent = idx + 1;
      const textEl = document.createElement('span');
      textEl.className = 'snippet-row-text';
      const preview = item.text.trim().replace(/\s+/g, ' ');
      textEl.textContent = preview.length > 60 ? preview.slice(0, 60) + '…' : (preview || '(empty)');
      textEl.title = preview;
      const xBtn = document.createElement('button');
      xBtn.className = 'snippet-row-x';
      xBtn.title = 'Remove this snippet';
      xBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:16px">close</span>';
      xBtn.onclick = (e) => { e.stopPropagation(); removeSnippetItem(idx); };
      row.appendChild(numEl); row.appendChild(textEl); row.appendChild(xBtn);
      list.appendChild(row);
    });
  }

  // Third toolbar row (small screens)
  if (chips) {
    chips.innerHTML = '';
    SNIP.items.forEach((item, idx) => {
      const chip = document.createElement('div');
      chip.className = 'snippet-chip';
      chip.title = 'Tap to jump to this snippet';
      chip.onclick = () => _scFlashSnippet(item.wrapper);
      const numEl = document.createElement('span');
      numEl.className = 'snippet-chip-num';
      numEl.textContent = idx + 1;
      const textEl = document.createElement('span');
      textEl.className = 'snippet-chip-text';
      const preview = item.text.trim().replace(/\s+/g, ' ');
      textEl.textContent = preview.length > 24 ? preview.slice(0, 24) + '…' : (preview || '(empty)');
      const xBtn = document.createElement('button');
      xBtn.className = 'snippet-chip-x';
      xBtn.title = 'Remove this snippet';
      xBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:14px">close</span>';
      xBtn.onclick = (e) => { e.stopPropagation(); removeSnippetItem(idx); };
      chip.appendChild(numEl); chip.appendChild(textEl); chip.appendChild(xBtn);
      chips.appendChild(chip);
    });
  }

  // The page indicator ("1/1") is fixed-position and doesn't shrink to make
  // room for this bar on its own — push it down by the bar's real height
  // (see the .sc-snippet-bar-on rules), the same trick used for the collab
  // room banner.
  if (toolbar) {
    requestAnimationFrame(() => {
      document.documentElement.style.setProperty('--sc-snippet-h', (toolbar.offsetHeight || 32) + 'px');
    });
  }

  syncSnippetButtonState();
}


// Removes a single snippet: unwraps its highlight mark (keeping the text
// in the document intact) and renumbers the rest.
function removeSnippetItem(idx) {
  const item = SNIP.items[idx];
  if (!item) return;
  _scUnwrapSnippet(item.wrapper);
  SNIP.items.splice(idx, 1);
  SNIP.items.forEach((it, i) => { it.num = i + 1; if (it.wrapper && it.wrapper.isConnected) it.wrapper.dataset.snippetNum = i + 1; });
  renderSnippetPanel();
  scheduleAutoSave();
}

function _scUnwrapSnippet(wrapper) {
  if (!wrapper || !wrapper.isConnected) return;
  const parent = wrapper.parentNode;
  if (!parent) return;
  while (wrapper.firstChild) parent.insertBefore(wrapper.firstChild, wrapper);
  parent.removeChild(wrapper);
  parent.normalize && parent.normalize();
}

// Finish: unwrap every remaining snippet mark, clear state, hide the panel.
function snippetPanelDone() {
  SNIP.items.forEach(item => _scUnwrapSnippet(item.wrapper));
  // Belt-and-suspenders: an in-between edit (an overlapping selection split
  // a wrapper, an undo, a collaborator's change landing mid-edit) can leave
  // a highlight our per-item wrapper reference no longer points to. Sweep
  // for any leftovers so "Done" always actually clears every highlight.
  document.querySelectorAll('#editorArea .sc-snippet-mark').forEach(_scUnwrapSnippet);
  SNIP.items = [];
  renderSnippetPanel();
  scheduleAutoSave();
}

function snippetPanelCopyAll() {
  if (SNIP.items.length === 0) return;
  const combined = SNIP.items.map(it => it.text.trim()).join('\n\n');
  navigator.clipboard.writeText(combined)
    .then(() => showToast('All snippets copied', 'success'))
    .catch(() => showToast('Could not copy — try selecting and copying manually', 'error'));
}

/* ── Linked editing across snippets ───────────────────────────────────
   Once 2+ snippets are captured, they act as a linked group: formatting
   applied while the selection is inside any one snippet (bold, italic,
   underline, strike, color, highlight, font, size, clear formatting) is
   mirrored onto every other snippet automatically, so you can format a
   scattered set of occurrences identically in one action. */
function _scSnippetWrapperOf(node) {
  if (!node) return null;
  const el = node.nodeType === 1 ? node : node.parentElement;
  return el ? el.closest('.sc-snippet-mark') : null;
}

// Returns the snippet wrapper the current selection is inside, or null if
// the selection isn't inside any captured snippet (or there's <2 snippets,
// in which case there's nothing to sync to anyway).
function _scActiveSnippetWrapper() {
  if (SNIP.items.length < 2) return null;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  return _scSnippetWrapperOf(sel.getRangeAt(0).startContainer);
}

// Runs `applyFn(range)` against the full contents of every OTHER snippet
// (not sourceWrapper), restoring the original selection afterwards.
function _scSyncToOtherSnippets(sourceWrapper, applyFn) {
  if (!sourceWrapper || SNIP.items.length < 2) return;
  const sel = window.getSelection();
  const savedRange = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;

  SNIP.items.forEach(item => {
    const w = item.wrapper;
    if (!w || w === sourceWrapper || !w.isConnected) return;
    const r = document.createRange();
    r.selectNodeContents(w);
    try { applyFn(r); } catch (e) {}
  });

  if (savedRange) {
    try { sel.removeAllRanges(); sel.addRange(savedRange); } catch (e) {}
  }
  scheduleAutoSave();
}

// Wrapper for the simple execCommand-based toolbar actions (bold, italic,
// underline, strikeThrough, foreColor, hiliteColor, ...). Toolbar buttons
// should call this instead of document.execCommand directly so the sync
// can capture "which snippet was this edit made in" before the selection
// changes.
function applyFormatCmd(cmd, value) {
  const sourceWrapper = _scActiveSnippetWrapper();
  document.execCommand(cmd, false, value);
  if (sourceWrapper) {
    _scSyncToOtherSnippets(sourceWrapper, (r) => {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      document.execCommand(cmd, false, value);
    });
  }
}

// Same idea, but for the editor's own custom style-setting helpers (font
// family / font size) which set a CSS property directly via a wrapping
// span (_applyStyleToRange) rather than going through execCommand.
function syncSnippetStyle(sourceRange, cssProp, cssVal) {
  const sourceWrapper = _scSnippetWrapperOf(sourceRange && sourceRange.startContainer);
  if (!sourceWrapper) return;
  _scSyncToOtherSnippets(sourceWrapper, (r) => _applyStyleToRange(r, cssProp, cssVal));
}

// Mirrors clearFormatting()'s effect onto every other snippet.
function syncSnippetClearFormat(sourceWrapper) {
  if (!sourceWrapper) return;
  _scSyncToOtherSnippets(sourceWrapper, (r) => {
    const frag = r.extractContents();
    [...frag.childNodes].forEach(_scClearFormatStrip);
    r.insertNode(frag);
  });
}

function textPopupAction(action) {
  hideTextPopup();
  if (action === 'cut') document.execCommand('cut');
  else if (action === 'copy') document.execCommand('copy');
  else if (action === 'paste') navigator.clipboard.readText().then(t => document.execCommand('insertText', false, t)).catch(() => document.execCommand('paste'));
  else if (action === 'selectAll') document.execCommand('selectAll');
  else if (action === 'delete') document.execCommand('delete');
}

function textPopupFormat(cmd) { applyFormatCmd(cmd); }

function textPopupStepSize(d) {
  const inp = document.getElementById('tpSizeInp');
  const v = Math.min(144, Math.max(8, (+inp.value || 12) + d));
  inp.value = v;
  textPopupApplySize(v);
}

function textPopupApplySize(size) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  _fsSavedRange = sel.getRangeAt(0).cloneRange();
  _doApplyFontSize(size);
}

/* ═══════════════════════════════════════════════════════
   HR POPUP
═══════════════════════════════════════════════════════ */
function showHrPopup(hr, x, y) {
  _hrPopupTarget = hr;
  const pop = document.getElementById('hrPopup');

  // Sync colour fields
  const rawColor = hr.style.borderTopColor || hr.style.borderColor || '#cccccc';
  const hexColor = rgbToHex(rawColor) || '#cccccc';
  const colInp = document.getElementById('hrColorInp');
  const colInpC = document.getElementById('hrColorInpCollapsed');
  if (colInp) colInp.value = hexColor;
  if (colInpC) colInpC.value = hexColor;

  // Sync opacity
  const op = Math.round((parseFloat(hr.style.opacity)||1)*100);
  const opSlider = document.getElementById('hrOpacitySlider');
  const opLbl = document.getElementById('hrOpacityLbl');
  if (opSlider) opSlider.value = op;
  if (opLbl) opLbl.textContent = op + '%';

  // Sync color type
  const isGrad = !!(hr.dataset.hrColorType === 'gradient');
  setHrColorType(isGrad ? 'gradient' : 'solid', true);

  // Sync line style
  const lineStyle = hr.dataset.hrLineStyle || 'solid';
  ['solid','dotted','dashed'].forEach(s => {
    const map = {solid:'hrStyleSolid',dotted:'hrStyleDotted',dashed:'hrStyleDashed'};
    const b = document.getElementById(map[s]);
    if (b) b.classList.toggle('active', s === lineStyle);
  });

  // Sync gradient fields if applicable
  if (isGrad) {
    const gf = document.getElementById('hrGradFrom');
    const gt = document.getElementById('hrGradTo');
    const ga = document.getElementById('hrGradAngle');
    const gl = document.getElementById('hrGradAngleLbl');
    if (hr.dataset.hrGradFrom && gf) gf.value = hr.dataset.hrGradFrom;
    if (hr.dataset.hrGradTo && gt) gt.value = hr.dataset.hrGradTo;
    if (hr.dataset.hrGradAngle && ga) { ga.value = hr.dataset.hrGradAngle; if(gl) gl.textContent = hr.dataset.hrGradAngle+'°'; }
  }

  pop.classList.add('open');
  positionPopup(pop, x, y);
}
function hideHrPopup() { if (_hrPopupSuppressHide) return; const p=document.getElementById('hrPopup'); p.classList.remove('open','bottom-sheet'); hideMobileSheetBackdrop(); _hrPopupTarget = null; }

function setHrColorType(type, silent) {
  const solidRow = document.getElementById('hrSolidRow');
  const gradRow = document.getElementById('hrGradRow');
  const btnSolid = document.getElementById('hrColTypeSolid');
  const btnGrad = document.getElementById('hrColTypeGrad');
  if (solidRow) solidRow.style.display = type === 'solid' ? 'flex' : 'none';
  if (gradRow) gradRow.style.display = type === 'gradient' ? 'flex' : 'none';
  if (btnSolid) btnSolid.classList.toggle('active', type === 'solid');
  if (btnGrad) btnGrad.classList.toggle('active', type === 'gradient');
  if (_hrPopupTarget) _hrPopupTarget.dataset.hrColorType = type;
  if (!silent) hrPopupApplyColor();
}

function hrPopupApplyColor() {
  const hr = _hrPopupTarget;
  if (!hr) return;
  const type = hr.dataset.hrColorType || 'solid';
  if (type === 'solid') {
    const color = document.getElementById('hrColorInp')?.value || '#cccccc';
    const lineStyle = hr.dataset.hrLineStyle || 'solid';
    const bw = hr.style.borderTopWidth || '2px';
    hr.style.borderTop = `${bw} ${lineStyle} ${color}`;
    hr.style.borderColor = color;
    hr.style.backgroundImage = '';
    const colInpC = document.getElementById('hrColorInpCollapsed');
    if (colInpC) colInpC.value = color;
  } else {
    const from = document.getElementById('hrGradFrom')?.value || '#1976d2';
    const to = document.getElementById('hrGradTo')?.value || '#cccccc';
    const angle = document.getElementById('hrGradAngle')?.value || '90';
    hr.dataset.hrGradFrom = from;
    hr.dataset.hrGradTo = to;
    hr.dataset.hrGradAngle = angle;
    // Apply as border-image gradient
    hr.style.borderImage = `linear-gradient(${angle}deg, ${from}, ${to}) 1`;
    hr.style.borderTop = hr.style.borderTop || '2px solid';
  }
  scheduleAutoSave();
}

function hrPopupApplyOpacity() {
  const hr = _hrPopupTarget;
  if (!hr) return;
  const val = (document.getElementById('hrOpacitySlider')?.value || 100) / 100;
  hr.style.opacity = val;
  scheduleAutoSave();
}

function hrPopupAction(action) {
  const hr = _hrPopupTarget;
  if (action === 'delete') {
    hideHrPopup();
    if (!hr) return;
    hr.remove(); checkContent();
    return;
  }
  if (action === 'cursorAbove') {
    hideHrPopup();
    if (!hr) return;
    const range = document.createRange();
    range.setStartBefore(hr); range.collapse(true);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    hr.closest('[contenteditable]').focus();
    return;
  }
  if (action === 'cursorBelow') {
    hideHrPopup();
    if (!hr) return;
    const range = document.createRange();
    range.setStartAfter(hr); range.collapse(false);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    hr.closest('[contenteditable]').focus();
    return;
  }
  if (action === 'moveAbove') {
    if (!hr) return;
    const parent = hr.parentNode;
    let prev = hr.previousSibling;
    while (prev && prev.nodeType === 3 && prev.textContent.trim() === '') prev = prev.previousSibling;
    if (!prev) return;
    parent.insertBefore(hr, prev);
    scheduleAutoSave();
    return;
  }
  if (action === 'moveBelow') {
    if (!hr) return;
    const parent = hr.parentNode;
    let next = hr.nextSibling;
    while (next && next.nodeType === 3 && next.textContent.trim() === '') next = next.nextSibling;
    if (!next) return;
    parent.insertBefore(hr, next.nextSibling);
    scheduleAutoSave();
    return;
  }
}

function setHrLineStyle(style) {
  const btns = ['hrStyleSolid','hrStyleDotted','hrStyleDashed'];
  btns.forEach(id => { const b = document.getElementById(id); if(b) b.classList.remove('active'); });
  const map = {solid:'hrStyleSolid', dotted:'hrStyleDotted', dashed:'hrStyleDashed'};
  const btn = document.getElementById(map[style]);
  if (btn) btn.classList.add('active');
  const hr = _hrPopupTarget;
  if (!hr) return;
  hr.dataset.hrLineStyle = style;
  // Apply: use border-top style
  const currentBorderWidth = hr.style.borderTopWidth || '2px';
  const currentColor = hr.style.borderTopColor || hr.style.borderColor || '#ccc';
  // Clear border-image if switching to non-solid so native border renders
  if (style !== 'solid') {
    hr.style.borderImage = '';
    hr.dataset.hrColorType = 'solid'; // gradient incompatible with dotted/dashed border
    setHrColorType('solid', true);
  }
  hr.style.borderTop = `${currentBorderWidth} ${style} ${currentColor}`;
  scheduleAutoSave();
}

// Legacy alias
function hrPopupSetColor(color) {
  if (_hrPopupTarget) { _hrPopupTarget.style.borderTopColor = color; _hrPopupTarget.style.borderColor = color; }
}

/* ═══════════════════════════════════════════════════════
   IMAGE POPUP
═══════════════════════════════════════════════════════ */
function showImgPopup(img, x, y) {
  _imgPopupTarget = img;
  const pop = document.getElementById('imgPopup');
  const isLocked = S.lockedImgs.has(img);
  const lockBtn = document.getElementById('imgLockBtn');
  const delBtn = document.getElementById('imgDeleteBtn');
  lockBtn.innerHTML = `<span class="material-symbols-outlined">${isLocked ? 'lock_open' : 'lock'}</span>${isLocked ? 'Unlock' : 'Lock'}`;
  delBtn.style.opacity = isLocked ? '0.4' : '1';
  delBtn.style.pointerEvents = isLocked ? 'none' : 'auto';
  pop.classList.add('open');
  positionPopup(pop, x, y);
}
function hideImgPopup() { const p=document.getElementById('imgPopup'); p.classList.remove('open','bottom-sheet'); hideMobileSheetBackdrop(); _imgPopupTarget = null; }

function toggleImgLock() {
  const img = _imgPopupTarget;
  if (!img) return;
  if (S.lockedImgs.has(img)) {
    S.lockedImgs.delete(img);
    img.classList.remove('img-locked');
    img.draggable = false;
    showToast('Image unlocked', 'info');
  } else {
    S.lockedImgs.add(img);
    img.classList.add('img-locked');
    showToast('Image locked', 'info');
  }
  hideImgPopup();
}

function imgPopupDelete() {
  if (!_imgPopupTarget) return;
  if (S.lockedImgs.has(_imgPopupTarget)) { showToast('Image is locked — unlock first', 'error'); return; }
  _imgPopupTarget.remove();
  checkContent();
  hideImgPopup();
  depickImg();
}

/* ── Popup positioning ────────────────────────────────────────────── */
function positionPopup(pop, x, y) {
  if (window.innerWidth <= 768) {
    pop.classList.remove('collapsed-popup');
    pop.classList.add('bottom-sheet');
    pop.style.left = ''; pop.style.top = ''; pop.style.right = ''; pop.style.bottom = '';
    showMobileSheetBackdrop();
    return;
  }
  pop.classList.remove('bottom-sheet');
  pop.style.left = x + 'px'; pop.style.top = y + 'px';
  requestAnimationFrame(() => {
    const r = pop.getBoundingClientRect();
    if (r.right > window.innerWidth - 10) pop.style.left = Math.max(4, window.innerWidth - r.width - 10) + 'px';
    if (r.bottom > window.innerHeight - 10) pop.style.top = Math.max(4, y - r.height - 10) + 'px';
    _syncCollapseIcon(pop);
    _clampPopupInViewport(pop);
  });
}

/* ── Mobile sheet backdrop ───────────────────────────────────────────── */
function showMobileSheetBackdrop() {
  document.getElementById('mobileSheetBackdrop').classList.add('open');
}
function hideMobileSheetBackdrop() {
  document.getElementById('mobileSheetBackdrop').classList.remove('open');
}
function hideAllMobileSheets() {
  hideMobileSheetBackdrop();
  hideTextPopup();
  hideHrPopup();
  hideImgPopup();
  hideCtxMenu();
  closeInsertDropdown();
  const hrs = document.getElementById('hrInsertSheet');
  if (hrs) hrs.classList.remove('open','bottom-sheet');
}


function rgbToHex(rgb) {
  if (!rgb || rgb.startsWith('#')) return rgb || '#cccccc';
  const m = rgb.match(/\d+/g);
  if (!m || m.length < 3) return '#cccccc';
  return '#' + m.slice(0,3).map(n => parseInt(n).toString(16).padStart(2,'0')).join('');
}

/* ── Hold detection ───────────────────────────────────────────────── */
function initHoldDetection() {
  document.querySelectorAll('#editorArea .page-content').forEach(pc => {
    if (pc._holdBound) return;
    pc._holdBound = true;

    pc.addEventListener('touchstart', e => {
      clearTimeout(_tpHoldTimer);
      const t = e.touches[0];
      const target = e.target;
      if (target.tagName === 'HR') {
        _tpHoldTimer = setTimeout(() => showHrPopup(target, t.clientX, t.clientY - 10), 500);
        return;
      }
      if (target.tagName === 'IMG' || target.tagName === 'svg' || target.closest('svg[data-shape-type]')) {
        const img = target.tagName === 'IMG' ? target : (target.closest('svg[data-shape-type]') || target);
        _tpHoldTimer = setTimeout(() => showImgPopup(img, t.clientX, t.clientY - 10), 500);
        return;
      }
      _tpHoldTimer = setTimeout(() => {
        const sel = window.getSelection();
        if (_tpPeekMode) return; // stay peeked — user resumes via pull tab
        if (sel && !sel.isCollapsed) showTextPopup(t.clientX, t.clientY - 10);
      }, 500);
    }, {passive:true});

    pc.addEventListener('touchend', () => clearTimeout(_tpHoldTimer));
    pc.addEventListener('touchmove', () => clearTimeout(_tpHoldTimer));

    pc.addEventListener('mouseup', e => {
      setTimeout(() => {
        if (_tpPeekMode) return; // stay peeked — user resumes via pull tab
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed && sel.toString().trim()) {
          showTextPopup(e.clientX, e.clientY + 10);
        } else {
          hideTextPopup();
        }
      }, 10);
    });
  });

  document.querySelectorAll('#editorArea .page-content hr').forEach(hr => wireHr(hr));
}

function wireHr(hr) {
  if (hr._hrBound) return; hr._hrBound = true;
  hr.style.cursor = 'pointer';
  hr.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); showHrPopup(hr, e.clientX, e.clientY); });
  hr.addEventListener('touchstart', e => {
    clearTimeout(_tpHoldTimer);
    const t = e.touches[0];
    _tpHoldTimer = setTimeout(() => showHrPopup(hr, t.clientX, t.clientY - 10), 500);
  }, {passive:true});
  hr.addEventListener('touchend', () => clearTimeout(_tpHoldTimer));
  hr.addEventListener('touchmove', () => clearTimeout(_tpHoldTimer));
}

/* ═══════════════════════════════════════════════════════
   HR NAVIGATOR — "Select Horizontal Line" blue button
═══════════════════════════════════════════════════════ */
let _hrNavHoldTimer = null;
let _hrNavSelectedHr = null;
let _hrNavFlashTimer = null;

// Hold the toolbar HR button for 600ms to open the navigator
(function() {
  function bindHrToolbarHold() {
    const btn = document.getElementById('tbHrBtn');
    if (!btn) { setTimeout(bindHrToolbarHold, 300); return; }
    let holdTimer = null;
    let didHold = false;

    btn.addEventListener('mousedown', e => {
      didHold = false;
      holdTimer = setTimeout(() => {
        didHold = true;
        openHrNavigator();
      }, 600);
    });
    btn.addEventListener('mouseup', () => clearTimeout(holdTimer));
    btn.addEventListener('mouseleave', () => clearTimeout(holdTimer));
    // Block the click from firing insertHR if we held
    btn.addEventListener('click', e => { if (didHold) { e.stopImmediatePropagation(); didHold = false; } }, true);

    // Touch support
    btn.addEventListener('touchstart', e => {
      didHold = false;
      holdTimer = setTimeout(() => {
        didHold = true;
        e.preventDefault();
        openHrNavigator();
      }, 600);
    }, { passive: false });
    btn.addEventListener('touchend', () => clearTimeout(holdTimer));
    btn.addEventListener('touchmove', () => clearTimeout(holdTimer));
  }
  bindHrToolbarHold();
})();

function openHrNavigator() {
  const hrs = [...document.querySelectorAll('#editorArea .page-content hr')];
  const list = document.getElementById('hrNavList');
  const confirm = document.getElementById('hrNavConfirm');
  confirm.style.display = 'none';
  _hrNavSelectedHr = null;
  list.innerHTML = '';

  if (hrs.length === 0) {
    list.innerHTML = '<div style="padding:16px;text-align:center;color:#aaa;font-size:13px;">No horizontal lines in this document.</div>';
  } else {
    hrs.forEach((hr, i) => {
      const div = document.createElement('div');
      div.className = 'hrnav-item';
      div.style.cssText = 'padding:9px 12px;border-radius:9px;cursor:pointer;display:flex;align-items:center;gap:10px;transition:background .12s;';
      div.onmouseenter = () => div.style.background = document.body.classList.contains('dark') ? '#2a2a2a' : 'hsl(calc(var(--sc-h,210) + -4.6) calc(86.7% * var(--sc-s,1)) 94.1%)';
      div.onmouseleave = () => div.style.background = 'transparent';
      // Mini preview of the HR style
      const bColor = hr.style.borderTopColor || hr.style.borderColor || '#ccc';
      const bStyle = hr.dataset.hrLineStyle || hr.style.borderTopStyle || 'solid';
      div.innerHTML = `
        <div style="width:60px;height:14px;flex-shrink:0;border-radius:3px;overflow:hidden;display:flex;align-items:center;">
          <div style="width:100%;border-top:3px ${bStyle} ${bColor};"></div>
        </div>
        <span class="hrnav-item-label" style="font-size:12px;color:#333;font-weight:500;">Line ${i + 1}</span>
        <span class="hrnav-item-hint" style="font-size:11px;color:#aaa;margin-left:auto;">↕ scroll</span>`;
      div.onclick = () => previewHrNavigate(hr, i + 1);
      list.appendChild(div);
    });
  }

  _closeAllOverlays('hrNavMenu');
  const menu = document.getElementById('hrNavMenu');
  menu.style.display = 'flex';
  /* Animate the inner panel as a bottom sheet */
  const panel = menu.querySelector('.hrnav-panel');
  if (panel) panel.style.animation = 'sheetSlideUp .22s cubic-bezier(.4,0,.2,1)';
}

function previewHrNavigate(hr, num) {
  const menu = document.getElementById('hrNavMenu');
  // Hide menu for 2 seconds, scroll & flash, then bring back with confirm
  menu.style.display = 'none';
  _hrNavSelectedHr = hr;
  clearTimeout(_hrNavFlashTimer);

  hr.scrollIntoView({ behavior: 'smooth', block: 'center' });

  // Flash red
  const origOutline = hr.style.outline;
  const origOutlineOffset = hr.style.outlineOffset;
  let flashes = 0;
  const flash = () => {
    hr.style.outline = flashes % 2 === 0 ? '3px solid var(--ui-link)' : 'none';
    hr.style.outlineOffset = '4px';
    flashes++;
    if (flashes < 6) _hrNavFlashTimer = setTimeout(flash, 220);
    else { hr.style.outline = origOutline; hr.style.outlineOffset = origOutlineOffset; }
  };
  flash();

  // Reopen menu with confirm panel after 2s
  _hrNavFlashTimer = setTimeout(() => {
    menu.style.display = 'flex';
    document.getElementById('hrNavConfirm').style.display = 'block';
  }, 2000);
}

function closeHrNavigator() {
  document.getElementById('hrNavMenu').style.display = 'none';
  clearTimeout(_hrNavFlashTimer);
  _hrNavSelectedHr = null;
}

let _hrPopupSuppressHide = false;

function confirmHrSelect() {
  const hr = _hrNavSelectedHr;
  closeHrNavigator();
  if (hr) {
    _hrPopupSuppressHide = true;
    const r = hr.getBoundingClientRect();
    showHrPopup(hr, r.left + 20, r.bottom + 6);
    setTimeout(() => { _hrPopupSuppressHide = false; }, 200);
  }
}

function cancelHrConfirm() {
  _hrNavSelectedHr = null;
  document.getElementById('hrNavConfirm').style.display = 'none';
  // Re-render list without confirm
  openHrNavigator();
}

/* ═══════════════════════════════════════════════════════
   HOLD-TO-FILL-TO-NAVIGATE — shared helper for Insert grid
   boxes that have an "existing items" browser (Image/Table/Link).
   Press and hold: after 500ms a fill bar starts animating across
   the box over 1500ms. Keep holding until it completes (~2s total)
   and the selection menu opens. Release early (quick tap, or a
   hold that's let go before the bar finishes) and it's just a
   normal insert click instead.
═══════════════════════════════════════════════════════ */
function bindInsertHoldNav(btnId, openFn) {
  const DELAY = 500, FILL = 1500;
  function bind() {
    const btn = document.getElementById(btnId);
    if (!btn) { setTimeout(bind, 300); return; }
    const fill = btn.querySelector('.hold-fill');
    let delayTimer = null, fillTimer = null, holding = false, completed = false;
    const resetFill = () => { if (fill) { fill.style.transition = 'none'; fill.style.width = '0%'; } };
    const start = () => {
      holding = true; completed = false;
      clearTimeout(delayTimer); clearTimeout(fillTimer);
      resetFill();
      delayTimer = setTimeout(() => {
        if (!holding) return;
        btn.classList.add('filling');
        if (fill) {
          void fill.offsetWidth; // force reflow so the transition below actually animates
          fill.style.transition = `width ${FILL}ms linear`;
          fill.style.width = '100%';
        }
        fillTimer = setTimeout(() => {
          if (!holding) return;
          completed = true;
          holding = false;
          btn.classList.remove('filling');
          resetFill();
          openFn();
        }, FILL);
      }, DELAY);
    };
    const cancel = () => {
      holding = false;
      clearTimeout(delayTimer); clearTimeout(fillTimer);
      btn.classList.remove('filling');
      resetFill();
    };
    btn.addEventListener('mousedown', start);
    btn.addEventListener('mouseup', cancel);
    btn.addEventListener('mouseleave', cancel);
    btn.addEventListener('touchstart', e => { start(); }, { passive: true });
    btn.addEventListener('touchend', cancel);
    btn.addEventListener('touchcancel', cancel);
    btn.addEventListener('touchmove', cancel);
    btn.addEventListener('click', e => { if (completed) { e.stopImmediatePropagation(); completed = false; } }, true);
  }
  bind();
}

/* ═══════════════════════════════════════════════════════
   IMAGE NAVIGATOR — hold the Image insert box to browse existing
═══════════════════════════════════════════════════════ */
let _imgNavSelected = null, _imgNavFlashTimer = null;

bindInsertHoldNav('tbImgBtn', () => openImgNavigator());

function openImgNavigator() {
  const imgs = [...document.querySelectorAll('#editorArea .page-content img')].filter(img => !img.dataset.shapeType && !img.closest('[data-shape-type]'));
  const list = document.getElementById('imgNavList');
  const confirm = document.getElementById('imgNavConfirm');
  confirm.style.display = 'none';
  _imgNavSelected = null;
  list.innerHTML = '';
  if (imgs.length === 0) {
    list.innerHTML = '<div style="padding:16px;text-align:center;color:#aaa;font-size:13px;">No images in this document.</div>';
  } else {
    imgs.forEach((img, i) => {
      const div = document.createElement('div');
      div.className = 'hrnav-item';
      div.style.cssText = 'padding:9px 12px;border-radius:9px;cursor:pointer;display:flex;align-items:center;gap:10px;transition:background .12s;';
      div.onmouseenter = () => div.style.background = document.body.classList.contains('dark') ? '#2a2a2a' : 'hsl(calc(var(--sc-h,210) + -4.6) calc(86.7% * var(--sc-s,1)) 94.1%)';
      div.onmouseleave = () => div.style.background = 'transparent';
      const thumb = document.createElement('img');
      thumb.src = img.src;
      thumb.style.cssText = 'width:40px;height:32px;object-fit:cover;border-radius:4px;flex-shrink:0;border:1px solid #e0e0e0;';
      const isDark = document.body.classList.contains('dark');
      const lbl = document.createElement('span');
      lbl.className = 'hrnav-item-label';
      lbl.style.cssText = `font-size:12px;font-weight:500;color:${isDark?'#ccc':'#333'};`;
      lbl.textContent = `Image ${i + 1}`;
      const hint = document.createElement('span');
      hint.className = 'hrnav-item-hint';
      hint.style.cssText = 'font-size:11px;color:#aaa;margin-left:auto;';
      hint.textContent = '↕ scroll';
      div.appendChild(thumb); div.appendChild(lbl); div.appendChild(hint);
      div.onclick = () => previewImgNavigate(img, i + 1);
      list.appendChild(div);
    });
  }
  _closeAllOverlays('imgNavMenu');
  const menu = document.getElementById('imgNavMenu');
  menu.style.display = 'flex';
  const panel = menu.querySelector('.hrnav-panel');
  if (panel) panel.style.animation = 'sheetSlideUp .22s cubic-bezier(.4,0,.2,1)';
}

function previewImgNavigate(img, num) {
  const menu = document.getElementById('imgNavMenu');
  menu.style.display = 'none';
  _imgNavSelected = img;
  clearTimeout(_imgNavFlashTimer);
  img.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const origOutline = img.style.outline;
  const origOutlineOffset = img.style.outlineOffset;
  let flashes = 0;
  const flash = () => {
    img.style.outline = flashes % 2 === 0 ? '3px solid var(--ui-link)' : 'none';
    img.style.outlineOffset = '4px';
    flashes++;
    if (flashes < 6) _imgNavFlashTimer = setTimeout(flash, 220);
    else { img.style.outline = origOutline; img.style.outlineOffset = origOutlineOffset; }
  };
  flash();
  _imgNavFlashTimer = setTimeout(() => {
    menu.style.display = 'flex';
    document.getElementById('imgNavConfirm').style.display = 'block';
  }, 2000);
}

function closeImgNavigator() {
  const m = document.getElementById('imgNavMenu');
  if (m) m.style.display = 'none';
  clearTimeout(_imgNavFlashTimer);
  _imgNavSelected = null;
}

function confirmImgSelect() {
  const img = _imgNavSelected;
  closeImgNavigator();
  if (!img) return;
  // Simulate _imgPopupTarget so openEditImgAttrs works
  _imgPopupTarget = img;
  openEditImgAttrs();
}

function cancelImgConfirm() {
  _imgNavSelected = null;
  document.getElementById('imgNavConfirm').style.display = 'none';
  openImgNavigator();
}

/* ═══════════════════════════════════════════════════════
   TABLE NAVIGATOR — hold the Table insert box to browse existing
═══════════════════════════════════════════════════════ */
let _tableNavSelected = null, _tableNavFlashTimer = null;

bindInsertHoldNav('tbTableBtn', () => openTableNavigator());

function openTableNavigator() {
  const tables = [...document.querySelectorAll('#editorArea .page-content table')];
  const list = document.getElementById('tableNavList');
  const confirm = document.getElementById('tableNavConfirm');
  confirm.style.display = 'none';
  _tableNavSelected = null;
  list.innerHTML = '';
  if (tables.length === 0) {
    list.innerHTML = '<div style="padding:16px;text-align:center;color:#aaa;font-size:13px;">No tables in this document.</div>';
  } else {
    tables.forEach((tbl, i) => {
      const rows = tbl.querySelectorAll('tr').length;
      const cols = (tbl.querySelector('tr')?.querySelectorAll('td,th').length) || 0;
      const div = document.createElement('div');
      div.className = 'hrnav-item';
      div.style.cssText = 'padding:9px 12px;border-radius:9px;cursor:pointer;display:flex;align-items:center;gap:10px;transition:background .12s;';
      div.onmouseenter = () => div.style.background = document.body.classList.contains('dark') ? '#2a2a2a' : 'hsl(calc(var(--sc-h,210) + -4.6) calc(86.7% * var(--sc-s,1)) 94.1%)';
      div.onmouseleave = () => div.style.background = 'transparent';
      const isDark = document.body.classList.contains('dark');
      // Mini grid preview
      const preview = document.createElement('div');
      preview.style.cssText = 'width:40px;height:32px;flex-shrink:0;display:grid;gap:1px;overflow:hidden;border-radius:3px;border:1px solid #ccc;';
      const previewCols = Math.min(cols, 4), previewRows = Math.min(rows, 3);
      preview.style.gridTemplateColumns = `repeat(${previewCols},1fr)`;
      for (let r = 0; r < previewRows; r++) for (let c = 0; c < previewCols; c++) {
        const cell = document.createElement('div');
        cell.style.cssText = `background:${isDark?'#2a2a2a':'hsl(calc(var(--sc-h,210) + -4.6) calc(86.7% * var(--sc-s,1)) 94.1%)'};`;
        preview.appendChild(cell);
      }
      const lbl = document.createElement('span');
      lbl.className = 'hrnav-item-label';
      lbl.style.cssText = `font-size:12px;font-weight:500;color:${isDark?'#ccc':'#333'};`;
      lbl.textContent = `Table ${i + 1}`;
      const sub = document.createElement('span');
      sub.style.cssText = 'font-size:11px;color:#aaa;';
      sub.textContent = `${rows}×${cols}`;
      const hint = document.createElement('span');
      hint.className = 'hrnav-item-hint';
      hint.style.cssText = 'font-size:11px;color:#aaa;margin-left:auto;';
      hint.textContent = '↕ scroll';
      const lblWrap = document.createElement('div');
      lblWrap.style.cssText = 'display:flex;flex-direction:column;gap:1px;';
      lblWrap.appendChild(lbl); lblWrap.appendChild(sub);
      div.appendChild(preview); div.appendChild(lblWrap); div.appendChild(hint);
      div.onclick = () => previewTableNavigate(tbl, i + 1);
      list.appendChild(div);
    });
  }
  _closeAllOverlays('tableNavMenu');
  const menu = document.getElementById('tableNavMenu');
  menu.style.display = 'flex';
  const panel = menu.querySelector('.hrnav-panel');
  if (panel) panel.style.animation = 'sheetSlideUp .22s cubic-bezier(.4,0,.2,1)';
}

function previewTableNavigate(tbl, num) {
  const menu = document.getElementById('tableNavMenu');
  menu.style.display = 'none';
  _tableNavSelected = tbl;
  clearTimeout(_tableNavFlashTimer);
  tbl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const origOutline = tbl.style.outline;
  const origOutlineOffset = tbl.style.outlineOffset;
  let flashes = 0;
  const flash = () => {
    tbl.style.outline = flashes % 2 === 0 ? '3px solid var(--ui-link)' : 'none';
    tbl.style.outlineOffset = '4px';
    flashes++;
    if (flashes < 6) _tableNavFlashTimer = setTimeout(flash, 220);
    else { tbl.style.outline = origOutline; tbl.style.outlineOffset = origOutlineOffset; }
  };
  flash();
  _tableNavFlashTimer = setTimeout(() => {
    menu.style.display = 'flex';
    document.getElementById('tableNavConfirm').style.display = 'block';
  }, 2000);
}

function closeTableNavigator() {
  const m = document.getElementById('tableNavMenu');
  if (m) m.style.display = 'none';
  clearTimeout(_tableNavFlashTimer);
  _tableNavSelected = null;
}

function confirmTableSelect() {
  const tbl = _tableNavSelected;
  closeTableNavigator();
  if (!tbl) return;
  // Set S.ctxTable so openEditTableAttrs works
  S.ctxTable = tbl;
  S.ctxCell = tbl.querySelector('td,th') || null;
  openEditTableAttrs();
}

function cancelTableConfirm() {
  _tableNavSelected = null;
  document.getElementById('tableNavConfirm').style.display = 'none';
  openTableNavigator();
}

/* ═══════════════════════════════════════════════════════
   LINK NAVIGATOR — hold the Link insert box to browse existing
═══════════════════════════════════════════════════════ */
let _linkNavSelected = null, _linkNavFlashTimer = null;

bindInsertHoldNav('tbLinkBtn', () => openLinkNavigator());

function openLinkNavigator() {
  const anchors = [...document.querySelectorAll('#editorArea .page-content a[href]')];
  const list = document.getElementById('linkNavList');
  const confirm = document.getElementById('linkNavConfirm');
  confirm.style.display = 'none';
  _linkNavSelected = null;
  list.innerHTML = '';
  if (anchors.length === 0) {
    list.innerHTML = '<div style="padding:16px;text-align:center;color:#aaa;font-size:13px;">No links in this document.</div>';
  } else {
    anchors.forEach((a, i) => {
      const div = document.createElement('div');
      div.className = 'hrnav-item';
      div.style.cssText = 'padding:9px 12px;border-radius:9px;cursor:pointer;display:flex;align-items:center;gap:10px;transition:background .12s;';
      div.onmouseenter = () => div.style.background = document.body.classList.contains('dark') ? '#2a2a2a' : 'hsl(calc(var(--sc-h,210) + -4.6) calc(86.7% * var(--sc-s,1)) 94.1%)';
      div.onmouseleave = () => div.style.background = 'transparent';
      const isDark = document.body.classList.contains('dark');
      const isBtn = !!(a.style.padding || a.style.background);
      const iconWrap = document.createElement('div');
      iconWrap.style.cssText = 'width:32px;height:32px;flex-shrink:0;border-radius:6px;background:hsl(calc(var(--sc-h,210) + -4.6) calc(86.7% * var(--sc-s,1)) 94.1%);display:flex;align-items:center;justify-content:center;';
      iconWrap.innerHTML = `<span class="material-symbols-outlined" style="font-size:16px;color:var(--ui-link);">${isBtn ? 'smart_button' : 'link'}</span>`;
      const txtNode = a.textContent.trim() || a.getAttribute('href') || '';
      const urlNode = a.getAttribute('href') || '';
      const lbl = document.createElement('div');
      lbl.style.cssText = 'display:flex;flex-direction:column;gap:1px;min-width:0;';
      lbl.innerHTML = `<span class="hrnav-item-label" style="font-size:12px;font-weight:500;color:${isDark?'#ccc':'#333'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:200px;">${esc(txtNode) || `Link ${i+1}`}</span>
        <span style="font-size:10px;color:#aaa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:200px;">${esc(urlNode)}</span>`;
      const hint = document.createElement('span');
      hint.className = 'hrnav-item-hint';
      hint.style.cssText = 'font-size:11px;color:#aaa;margin-left:auto;flex-shrink:0;';
      hint.textContent = '↕ scroll';
      div.appendChild(iconWrap); div.appendChild(lbl); div.appendChild(hint);
      div.onclick = () => previewLinkNavigate(a, i + 1);
      list.appendChild(div);
    });
  }
  _closeAllOverlays('linkNavMenu');
  const menu = document.getElementById('linkNavMenu');
  menu.style.display = 'flex';
  const panel = menu.querySelector('.hrnav-panel');
  if (panel) panel.style.animation = 'sheetSlideUp .22s cubic-bezier(.4,0,.2,1)';
}

function previewLinkNavigate(a, num) {
  const menu = document.getElementById('linkNavMenu');
  menu.style.display = 'none';
  _linkNavSelected = a;
  clearTimeout(_linkNavFlashTimer);
  a.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const origOutline = a.style.outline;
  const origOutlineOffset = a.style.outlineOffset;
  let flashes = 0;
  const flash = () => {
    a.style.outline = flashes % 2 === 0 ? '3px solid var(--ui-link)' : 'none';
    a.style.outlineOffset = '4px';
    flashes++;
    if (flashes < 6) _linkNavFlashTimer = setTimeout(flash, 220);
    else { a.style.outline = origOutline; a.style.outlineOffset = origOutlineOffset; }
  };
  flash();
  _linkNavFlashTimer = setTimeout(() => {
    menu.style.display = 'flex';
    document.getElementById('linkNavConfirm').style.display = 'block';
  }, 2000);
}

function closeLinkNavigator() {
  const m = document.getElementById('linkNavMenu');
  if (m) m.style.display = 'none';
  clearTimeout(_linkNavFlashTimer);
  _linkNavSelected = null;
}

function confirmLinkSelect() {
  const a = _linkNavSelected;
  closeLinkNavigator();
  if (!a) return;
  // Select the anchor text so openEditLinkAttrs can find it via selection
  const range = document.createRange();
  range.selectNodeContents(a);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  saveRange();
  _linkEditTarget = a;
  document.getElementById('linkText').value = a.textContent || '';
  document.getElementById('linkUrl').value = a.getAttribute('href') || '';
  const isBtn = !!(a.style.padding || a.style.background);
  if (isBtn) {
    switchLinkType('button');
    loadCustomLinkPresets().then(() => renderBtnPresets());
  } else {
    switchLinkType('link');
    const color = rgbToHex(a.style.color) || '#1976d2';
    document.getElementById('lnkColor').value = color;
    const td = a.style.textDecoration;
    lnkChipSelById('lnkUnderline', td === 'none' ? 'none' : 'underline');
  }
  updateLinkPreview();
  SCFlow.togglePreview('linkMdl', false); openMdl('linkMdl');
  document.getElementById('lnkPrimaryBtn').onclick = applyEditLinkAttrs;
}

function cancelLinkConfirm() {
  _linkNavSelected = null;
  document.getElementById('linkNavConfirm').style.display = 'none';
  openLinkNavigator();
}

/* ═══════════════════════════════════════════════════════
   LIST CUSTOMISER — hold UL/OL toolbar buttons
═══════════════════════════════════════════════════════ */

// ── Hold binding helper ──
function bindListHold(btnId, holdFn) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  let holdTimer = null, didHold = false;
  const start = () => { didHold = false; holdTimer = setTimeout(() => { didHold = true; holdFn(); }, 600); };
  const cancel = () => clearTimeout(holdTimer);
  btn.addEventListener('mousedown', start);
  btn.addEventListener('mouseup', cancel);
  btn.addEventListener('mouseleave', cancel);
  btn.addEventListener('click', e => { if (didHold) { e.stopImmediatePropagation(); didHold = false; } }, true);
  btn.addEventListener('touchstart', e => { didHold = false; holdTimer = setTimeout(() => { didHold = true; e.preventDefault(); holdFn(); }, 600); }, { passive: false });
  btn.addEventListener('touchend', cancel);
  btn.addEventListener('touchmove', cancel);
}

// ── State ──
let _olCustomType = 'custom';
let _olCustomDigits = { '0':'0','1':'1','2':'2','3':'3','4':'4','5':'5','6':'6','7':'7','8':'8','9':'9' };
let _ulCustomBullet = '•';
let _ulCustomColor  = '#333333';
let _olAllLists = [];
let _ulAllLists = [];
let _olSelectedLists = [];
let _ulSelectedLists = [];

// ─────────────────────────────────────────────
// STEP 1: PICKER — list all OLs / ULs
// ─────────────────────────────────────────────
function openOlCustomModal() {
  const ols = [...document.querySelectorAll('#editorArea .page-content ol')];
  const container = document.getElementById('olPickerList');
  container.innerHTML = '';
  if (ols.length === 0) {
    // Show navigator sheet with empty state — consistent with other navigators
    container.innerHTML = '<div style="padding:20px 8px;text-align:center;color:#aaa;font-size:13px;">No numbered lists in this document.</div>';
    _olAllLists = [];
    _olSelectedLists = [];
    openMdl('olPickerMdl');
    return;
  }
  ols.forEach((ol, i) => {
    const items = [...ol.querySelectorAll(':scope > li')].map(li => li.innerText.trim().slice(0, 40)).filter(Boolean);
    const preview = items.slice(0, 3).join(', ') || 'Empty list';
    const row = document.createElement('label');
    row.className = 'hrx-pickrow';
    
    row.innerHTML = `
      <input type="checkbox" data-idx="${i}" style="width:16px;height:16px;accent-color:var(--ui-link);flex-shrink:0;">
      <div style="min-width:0;">
        <div class="olcust-picker-title" style="font-size:12px;font-weight:600;">Numbered List ${i + 1}</div>
        <div class="olcust-picker-sub" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(preview)}</div>
      </div>`;
    row.querySelector('input').addEventListener('change', () => {
      row.classList.toggle('sel', row.querySelector('input').checked);
    });
    container.appendChild(row);
  });
  // store for next step
  _olAllLists = ols;
  openMdl('olPickerMdl');
}

function olPickerNext() {
  const container = document.getElementById('olPickerList');
  const ols = _olAllLists;
  _olSelectedLists = [...document.getElementById('olPickerList').querySelectorAll('input[type=checkbox]:checked')]
    .map(cb => ols[parseInt(cb.dataset.idx)]).filter(Boolean);
  if (_olSelectedLists.length === 0) {
    // nothing ticked — treat as "create new"
    _olSelectedLists = [];
  }
  closeMdl('olPickerMdl');
  setTimeout(() => openOlStyleModal(), 180);
}

function openOlStyleModal() {
  if (_olSelectedLists.length > 0) {
    const ol = _olSelectedLists[0];
    try { _olCustomDigits = JSON.parse(ol.getAttribute('data-cust-digits') || '{}'); } catch(e) {}
  }
  buildDigitGrid();
  document.getElementById('olStartNum').value = 1;
  updateOlPreview();
  openMdl('olCustomMdl');
}

function openUlCustomModal() {
  const uls = [...document.querySelectorAll('#editorArea .page-content ul')];
  const container = document.getElementById('ulPickerList');
  container.innerHTML = '';
  if (uls.length === 0) {
    // Show navigator sheet with empty state — consistent with other navigators
    container.innerHTML = '<div style="padding:20px 8px;text-align:center;color:#aaa;font-size:13px;">No bullet lists in this document.</div>';
    _ulAllLists = [];
    _ulSelectedLists = [];
    openMdl('ulPickerMdl');
    return;
    _ulAllLists = [];
    _ulSelectedLists = [];
    openMdl('ulPickerMdl');
    return;
  }
  uls.forEach((ul, i) => {
    const items = [...ul.querySelectorAll(':scope > li')].map(li => li.innerText.trim().slice(0, 40)).filter(Boolean);
    const preview = items.slice(0, 3).join(', ') || 'Empty list';
    const bullet = ul.getAttribute('data-cust-bullet') || '•';
    const row = document.createElement('label');
    row.className = 'hrx-pickrow';
    
    row.innerHTML = `
      <input type="checkbox" data-idx="${i}" style="width:16px;height:16px;accent-color:var(--ui-link);flex-shrink:0;">
      <span style="font-size:1.2em;flex-shrink:0;">${esc(bullet)}</span>
      <div style="min-width:0;">
        <div class="olcust-picker-title" style="font-size:12px;font-weight:600;">Bullet List ${i + 1}</div>
        <div class="olcust-picker-sub" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(preview)}</div>
      </div>`;
    row.querySelector('input').addEventListener('change', () => {
      row.classList.toggle('sel', row.querySelector('input').checked);
    });
    container.appendChild(row);
  });
  _ulAllLists = uls;
  openMdl('ulPickerMdl');
}

function ulPickerNext() {
  const container = document.getElementById('ulPickerList');
  const uls = _ulAllLists;
  _ulSelectedLists = [...document.getElementById('ulPickerList').querySelectorAll('input[type=checkbox]:checked')]
    .map(cb => uls[parseInt(cb.dataset.idx)]).filter(Boolean);
  closeMdl('ulPickerMdl');
  setTimeout(() => openUlStyleModal(), 180);
}

function openUlStyleModal() {
  if (_ulSelectedLists.length > 0) {
    const ul = _ulSelectedLists[0];
    _ulCustomBullet = ul.getAttribute('data-cust-bullet') || '•';
    _ulCustomColor  = ul.getAttribute('data-cust-color')  || '#333333';
  }
  const presets = ['•','◦','▪','➤','–'];
  document.getElementById('ulBulletColor').value = _ulCustomColor;
  document.getElementById('ulBulletColorHex').textContent = _ulCustomColor;
  document.querySelectorAll('#ulBulletChips .olcust-chip').forEach(c => {
    const isCustomChip = c.dataset.bullet === 'custom';
    c.classList.toggle('active', isCustomChip ? !presets.includes(_ulCustomBullet) : c.dataset.bullet === _ulCustomBullet);
  });
  const isCustom = !presets.includes(_ulCustomBullet);
  document.getElementById('ulCustomBulletSection').style.display = isCustom ? '' : 'none';
  document.getElementById('ulCustomBulletChar').value = isCustom ? _ulCustomBullet : '';
  updateUlPreview();
  openMdl('ulCustomMdl');
}

// ─────────────────────────────────────────────
// STYLE MODAL HELPERS
// ─────────────────────────────────────────────
function buildDigitGrid() {
  const grid = document.getElementById('olDigitGrid');
  grid.innerHTML = '';
  for (let d = 0; d <= 9; d++) {
    const cell = document.createElement('div');
    cell.className = 'olcust-digit-cell';
    cell.innerHTML = `<div class="olcust-digit-lbl">${d} =</div>
      <input class="olcust-digit-inp" maxlength="4" value="${esc(_olCustomDigits[d] ?? String(d))}" data-digit="${d}" oninput="onDigitInput(this)">`;
    grid.appendChild(cell);
  }
}

function onDigitInput(inp) {
  _olCustomDigits[inp.dataset.digit] = inp.value || String(inp.dataset.digit);
  updateOlPreview();
}

function digitToCustom(n) {
  return String(n).split('').map(ch => _olCustomDigits[ch] ?? ch).join('');
}

function updateOlPreview() {
  const ol = document.getElementById('olPreviewList');
  const start = parseInt(document.getElementById('olStartNum').value);
  const s = isNaN(start) ? 1 : start;
  ol.innerHTML = '';
  ol.style.cssText = 'margin:0;padding-left:0;font-size:14px;line-height:2;list-style:none;';
  for (let i = 0; i < 3; i++) {
    const li = document.createElement('li');
    li.style.cssText = 'display:flex;align-items:center;gap:8px;';
    li.innerHTML = `<span style="min-width:28px;text-align:right;font-weight:600;">${digitToCustom(s + i)}.</span><span>List item ${i + 1}</span>`;
    ol.appendChild(li);
  }
}

function ulChipSel(chip) {
  document.querySelectorAll('#ulBulletChips .olcust-chip').forEach(c => c.classList.remove('active'));
  chip.classList.add('active');
  if (chip.dataset.bullet === 'custom') {
    document.getElementById('ulCustomBulletSection').style.display = '';
  } else {
    _ulCustomBullet = chip.dataset.bullet;
    document.getElementById('ulCustomBulletSection').style.display = 'none';
  }
  updateUlPreview();
}

function updateUlPreview() {
  _ulCustomColor = document.getElementById('ulBulletColor').value;
  document.getElementById('ulBulletColorHex').textContent = _ulCustomColor;
  if (document.getElementById('ulCustomBulletSection').style.display !== 'none') {
    _ulCustomBullet = document.getElementById('ulCustomBulletChar').value || '•';
  }
  const ul = document.getElementById('ulPreviewList');
  ul.innerHTML = '';
  for (let i = 0; i < 3; i++) {
    const li = document.createElement('li');
    li.style.cssText = 'display:flex;align-items:center;gap:8px;';
    li.innerHTML = `<span style="color:${_ulCustomColor};font-size:1.1em;flex-shrink:0;">${esc(_ulCustomBullet)}</span><span>List item ${i + 1}</span>`;
    ul.appendChild(li);
  }
}
