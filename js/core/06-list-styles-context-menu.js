'use strict';
// ─────────────────────────────────────────────
// APPLY — only to selected lists (or new one)
// ─────────────────────────────────────────────
function applyOlCustom() {
  const start = parseInt(document.getElementById('olStartNum').value);
  const s = isNaN(start) ? 1 : start;
  let targets = _olSelectedLists.length > 0 ? _olSelectedLists : null;
  if (!targets) {
    // Insert a new OL at cursor
    document.execCommand('insertOrderedList');
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      let node = sel.getRangeAt(0).commonAncestorContainer;
      while (node && node.tagName !== 'OL') node = node.parentElement;
      if (node) targets = [node];
    }
  }
  if (!targets) { closeMdl('olCustomMdl'); return; }
  targets.forEach(ol => {
    ol.setAttribute('start', s);
    ol.style.listStyle = 'none';
    ol.style.paddingLeft = '0';
    ol.setAttribute('data-cust-type', 'custom');
    ol.setAttribute('data-cust-digits', JSON.stringify(_olCustomDigits));
    applyCustomOlToLis(ol);
  });
  closeMdl('olCustomMdl');
  scheduleAutoSave();
}

function applyCustomOlToLis(ol) {
  const start = parseInt(ol.getAttribute('start')) || 1;
  const digits = JSON.parse(ol.getAttribute('data-cust-digits') || '{}');
  [...ol.querySelectorAll(':scope > li')].forEach((li, i) => {
    li.style.display = 'flex';
    li.style.alignItems = 'center';
    li.style.gap = '8px';
    li.style.listStyle = 'none';
    let cspan = li.querySelector('.cust-counter');
    if (!cspan) {
      cspan = document.createElement('span');
      cspan.className = 'cust-counter';
      cspan.style.cssText = 'min-width:28px;text-align:right;font-weight:600;flex-shrink:0;';
      li.insertBefore(cspan, li.firstChild);
    }
    cspan.textContent = String(start + i).split('').map(ch => digits[ch] ?? ch).join('') + '.';
  });
}

function applyUlCustom() {
  let targets = _ulSelectedLists.length > 0 ? _ulSelectedLists : null;
  if (!targets) {
    document.execCommand('insertUnorderedList');
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      let node = sel.getRangeAt(0).commonAncestorContainer;
      while (node && node.tagName !== 'UL') node = node.parentElement;
      if (node) targets = [node];
    }
  }
  if (!targets) { closeMdl('ulCustomMdl'); return; }
  targets.forEach(ul => {
    ul.style.listStyle = 'none';
    ul.style.paddingLeft = '0';
    ul.setAttribute('data-cust-bullet', _ulCustomBullet);
    ul.setAttribute('data-cust-color', _ulCustomColor);
    [...ul.querySelectorAll(':scope > li')].forEach(li => {
      li.style.display = 'flex';
      li.style.alignItems = 'center';
      li.style.gap = '8px';
      let bspan = li.querySelector('.cust-bullet');
      if (!bspan) {
        bspan = document.createElement('span');
        bspan.className = 'cust-bullet';
        li.insertBefore(bspan, li.firstChild);
      }
      bspan.style.cssText = `color:${_ulCustomColor};font-size:1.1em;flex-shrink:0;`;
      bspan.textContent = _ulCustomBullet;
    });
  });
  closeMdl('ulCustomMdl');
  scheduleAutoSave();
}

// ── Bind holds + dark theme for picker rows ──
document.addEventListener('DOMContentLoaded', () => {
  bindListHold('tbOlBtn', openOlCustomModal);
  bindListHold('tbUlBtn', openUlCustomModal);
  document.getElementById('olStartNum')?.addEventListener('input', updateOlPreview);
  document.getElementById('ulBulletColor')?.addEventListener('input', updateUlPreview);
});






/* ═══════════════════════════════════════════════════════
   WINDOWS-STYLE CONTEXT MENU
═══════════════════════════════════════════════════════ */
const WIN_MENU = {
  openSubs: new Set(),
  hideTimers: {},
};

function onContextMenu(e) {
  // Block in viewing mode
  if (VW.mode === 'viewing') { e.preventDefault(); return; }
  // Banner UI element
  const bannerTarget = e.target.closest('.sc-banner');
  if (bannerTarget && bannerTarget.closest('#editorArea')) {
    e.preventDefault(); e.stopPropagation();
    showBannerPopup(bannerTarget, e.clientX, e.clientY);
    return;
  }
  // HR
  if (e.target.tagName === 'HR') return;
  // IMG or SVG shape — show img popup
  if (e.target.tagName === 'IMG' || e.target.closest('svg[data-shape-type]')) return;
  // Table cell
  const cell = e.target.closest('td,th');
  const table = e.target.closest('table');
  if (cell && table) {
    S.ctxTable = table; S.ctxCell = cell;
    const tbl = document.getElementById('tableCtxMenu');
    tbl.style.display = 'block';
    if (window.innerWidth <= 768) {
      tbl.classList.remove('collapsed-popup');
      tbl.classList.add('bottom-sheet');
      tbl.style.left = ''; tbl.style.top = '';
      showMobileSheetBackdrop();
    } else {
      tbl.classList.remove('bottom-sheet');
      let x = e.clientX, y = e.clientY;
      tbl.style.left = x + 'px';
      tbl.style.top = y + 'px';
      _syncCollapseIcon(tbl);
      requestAnimationFrame(() => {
        const rect = tbl.getBoundingClientRect();
        if (rect.right > window.innerWidth) tbl.style.left = (x - rect.width) + 'px';
        if (rect.bottom > window.innerHeight) tbl.style.top = (y - rect.height) + 'px';
        _clampPopupInViewport(tbl);
      });
    }
    e.preventDefault();
    return;
  }
  // Check if click is in a page-content (over text/nothing)
  const pc = e.target.closest('.page-content');
  if (!pc) return;

  // Check if there's a selection - don't show win menu over selected text
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed && sel.toString().trim()) return;

  e.preventDefault();
  // Track which page was right-clicked
  S.currentContextPage = e.target.closest('.page');
  // If the editor has somehow lost its only caret (for example after a form
  // insertion), immediately create a safe caret on this page.
  _dwEnsureCursorOnCurrentPage();
  // Save current caret/selection so paste can restore it
  const _sel = window.getSelection();
  S.savedPasteRange = (_sel && _sel.rangeCount) ? _sel.getRangeAt(0).cloneRange() : null;

  showWinMenu(e.clientX, e.clientY);
}

function showWinMenu(x, y) {
  hideAllSubmenus();
  const menu = document.getElementById('winCtxMenu');
  menu.classList.add('open');
  menu.style.left = x + 'px';
  menu.style.top = y + 'px';
  requestAnimationFrame(() => {
    const r = menu.getBoundingClientRect();
    if (r.right > window.innerWidth - 4) menu.style.left = Math.max(4, window.innerWidth - r.width - 4) + 'px';
    if (r.bottom > window.innerHeight - 4) menu.style.top = Math.max(4, y - r.height) + 'px';
  });
}

function closeWinMenu() {
  document.getElementById('winCtxMenu').classList.remove('open');
  hideAllSubmenus();
  closeInlinePanel();
}

function openInlinePanel(panelId) {
  // Only activate on narrow screens — on wide viewports the fly-out submenu handles it
  if (window.innerWidth > 768) return;
  hideAllSubmenus();
  const menu = document.getElementById('winCtxMenu');
  menu.classList.add('panel-open');
  document.querySelectorAll('.wcm-inline-panel').forEach(p => p.classList.remove('open'));
  const panel = document.getElementById(panelId);
  if (panel) panel.classList.add('open');
}

function closeInlinePanel() {
  document.getElementById('winCtxMenu').classList.remove('panel-open');
  document.querySelectorAll('.wcm-inline-panel').forEach(p => p.classList.remove('open'));
}

function showSubmenu(id, parentItem) {
  clearTimeout(WIN_MENU.hideTimers[id]);
  // Hide other submenus
  ['submenuPaste','submenuCursor','submenuInsert','submenuAdd','submenuFind','submenuWarp','submenuDelete'].forEach(sid => {
    if (sid !== id) hideSubmenu(sid);
  });

  const sub = document.getElementById(id);
  const menuRect = document.getElementById('winCtxMenu').getBoundingClientRect();
  const itemRect = parentItem.getBoundingClientRect();

  sub.classList.add('open');
  let left = menuRect.right + 2;
  let top = itemRect.top;

  // Check right overflow — flip left
  if (left + 220 > window.innerWidth - 4) {
    left = menuRect.left - 220;
  }
  sub.style.left = left + 'px';
  sub.style.top = top + 'px';

  requestAnimationFrame(() => {
    const r = sub.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 4) sub.style.top = Math.max(4, window.innerHeight - r.height - 4) + 'px';
  });
}

function hideSubmenu(id) {
  WIN_MENU.hideTimers[id] = setTimeout(() => {
    const sub = document.getElementById(id);
    if (sub) sub.classList.remove('open');
  }, 120);
}

function keepSubmenu(id) {
  clearTimeout(WIN_MENU.hideTimers[id]);
}

function checkSubmenuLeave(id) {
  hideSubmenu(id);
}

function hideAllSubmenus() {
  ['submenuPaste','submenuCursor','submenuInsert','submenuAdd','submenuFind','submenuWarp','submenuDelete'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.remove('open');
  });
}

/* ── Cursor recovery / locator ─────────────────────────────────────── */
function _dwRangeInEditor(r) {
  if (!r || !r.startContainer || !r.startContainer.isConnected) return false;
  const el = r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer;
  return !!(el && el.closest && el.closest('#editorArea .page-content[contenteditable="true"]'));
}

function _dwGetCursorRange() {
  const sel = window.getSelection();
  if (sel && sel.rangeCount && _dwRangeInEditor(sel.getRangeAt(0))) {
    return sel.getRangeAt(0).cloneRange();
  }
  if (_dwRangeInEditor(S.lastRange)) return S.lastRange.cloneRange();
  return null;
}

function _dwPageFromRange(r) {
  if (!r) return null;
  const n = r.startContainer;
  const el = n.nodeType === 3 ? n.parentElement : n;
  return el?.closest?.('.page') || null;
}

function _dwStartRange(page) {
  if (!page) return null;
  const pc = page.querySelector('.page-content[contenteditable="true"]');
  if (!pc) return null;
  const range = document.createRange();
  const walker = document.createTreeWalker(pc, NodeFilter.SHOW_TEXT);
  let firstText = walker.nextNode();
  // Do not place the caret inside a non-editable form/widget. Find the first
  // editable text node, otherwise use the page-content container itself.
  while (firstText && firstText.parentElement?.closest?.('[contenteditable="false"]')) firstText = walker.nextNode();
  if (firstText) {
    range.setStart(firstText, 0);
    range.collapse(true);
  } else {
    range.selectNodeContents(pc);
    range.collapse(true);
  }
  return range;
}

function summonCursor(page) {
  page = page || S.currentContextPage || _dwPageFromRange(_dwGetCursorRange()) || document.querySelector('#editorArea .page');
  if (!page) return false;
  const range = _dwStartRange(page);
  if (!range) return false;
  const sel = window.getSelection();
  try {
    sel.removeAllRanges();
    sel.addRange(range);
    S.lastRange = range.cloneRange();
    S.savedPasteRange = range.cloneRange();
    const pc = page.querySelector('.page-content[contenteditable="true"]');
    if (pc) pc.focus({preventScroll:true});
    // Re-apply after focus because some browsers replace the selection on focus.
    requestAnimationFrame(() => {
      try {
        const s = window.getSelection(); s.removeAllRanges(); s.addRange(range.cloneRange());
        S.lastRange = range.cloneRange();
      } catch(e) {}
    });
    return true;
  } catch (e) { return false; }
}

function _dwEnsureCursorOnCurrentPage() {
  const r = _dwGetCursorRange();
  if (r) return r;
  summonCursor(S.currentContextPage || document.querySelector('#editorArea .page'));
  return _dwGetCursorRange();
}

function locateCursor() {
  const range = _dwGetCursorRange();
  if (!range) {
    showToast('No cursor position to locate', 'info');
    return false;
  }
  const page = _dwPageFromRange(range);
  if (!page) return false;
  const pc = page.querySelector('.page-content[contenteditable="true"]');
  if (!pc) return false;

  // Scroll directly to the page containing the real caret, then restore the
  // actual selection so the browser draws its normal blinking caret.
  page.scrollIntoView({behavior:'smooth', block:'center', inline:'nearest'});
  pc.classList.add('dw-cursor-target');

  const restore = () => {
    try {
      pc.focus({preventScroll:true});
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range.cloneRange());
      S.lastRange = range.cloneRange();
      S.savedPasteRange = range.cloneRange();
    } catch (e) {}
  };
  requestAnimationFrame(restore);
  setTimeout(restore, 180);
  setTimeout(restore, 420);
  setTimeout(() => pc.classList.remove('dw-cursor-target'), 1800);
  return true;
}

function wcmAction(action) {
  closeWinMenu();
  if (action === 'paste') {
    navigator.clipboard.readText().then(t => document.execCommand('insertText', false, t)).catch(() => document.execCommand('paste'));
  } else if (action === 'pastePlain') {
    navigator.clipboard.readText().then(t => {
      const sel = window.getSelection();
      if (sel && sel.rangeCount) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        range.insertNode(document.createTextNode(t));
      }
    }).catch(() => showToast('Could not access clipboard', 'error'));
  } else if (action === 'locateCursor') {
    locateCursor();
  } else if (action === 'summonCursor') {
    summonCursor();
  } else if (action === 'selectAll') {
    const focused = document.activeElement;
    const pc = (focused && focused.classList && focused.classList.contains('page-content')) ? focused : document.querySelector('.page-content');
    if (pc) {
      pc.focus();
      const range = document.createRange();
      range.selectNodeContents(pc);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } else {
      document.execCommand('selectAll');
    }
  }
}

/* ═══════════════════════════════════════════════════════
   FONT SIZE
═══════════════════════════════════════════════════════ */
// Saved range for toolbar font-size (toolbar click blurs editor)
let _fsSavedRange = null;

// getComputedStyle always normalizes font-size to px, regardless of the unit
// it was set with. Our size inputs/steppers speak in points (like Word/Docs),
// so convert px -> pt (96px = 72pt) whenever we read a size back for display.
function _pxToPt(px) { return Math.round(px * 0.75); }

// Called on mousedown of the size input, before the click hands it focus
// (which would otherwise clear/move the editor's live selection).
function saveFsRange() {
  const sel = window.getSelection();
  if (sel && sel.rangeCount) _fsSavedRange = sel.getRangeAt(0).cloneRange();
}

function stepFont(d) {
  // The stepper buttons preventDefault their mousedown, so the live
  // selection is still intact here — save it for _doApplyFontSize.
  const sel = window.getSelection();
  if (sel && sel.rangeCount) _fsSavedRange = sel.getRangeAt(0).cloneRange();
  const el = document.getElementById('fontSize');
  const v = Math.min(144, Math.max(8, (+el.value || 12) + d));
  el.value = v;
  _doApplyFontSize(v);
}

function applyFontSizeInstant(size) {
  if (!size || size < 8 || size > 144) return;
  // Save current selection if we have one, else use last saved
  const sel = window.getSelection();
  if (sel && sel.rangeCount && !sel.getRangeAt(0).collapsed) {
    _fsSavedRange = sel.getRangeAt(0).cloneRange();
  }
  _doApplyFontSize(size);
  // Overwrite heading label to reflect manual size override
  const lblEl = document.getElementById('formatBlockLabel');
  if (lblEl) lblEl.textContent = 'Paragraph';
}

// Keep legacy name working
function applyFontSize(size) { applyFontSizeInstant(size); }

// Generic helper: walk all text nodes in a range and wrap each with a span carrying a CSS property.
// Avoids surroundContents which throws on cross-element selections.
// Returns the set of span elements touched, so callers can track the exact
// element they just styled instead of re-deriving it from selection later.
function _applyStyleToRange(range, cssProp, cssVal) {
  if (!range || range.collapsed) return [];
  const textNodes = [];
  const touched = [];
  const root = range.commonAncestorContainer;
  const walker = document.createTreeWalker(
    root.nodeType === 3 ? root.parentNode : root,
    NodeFilter.SHOW_TEXT,
    { acceptNode: n => range.intersectsNode(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT }
  );
  let n;
  while ((n = walker.nextNode())) textNodes.push(n);

  textNodes.forEach(tn => {
    let start = 0, end = tn.length;
    if (tn === range.startContainer) start = range.startOffset;
    if (tn === range.endContainer)   end   = range.endOffset;
    if (start >= end) return;
    if (start > 0) { tn = tn.splitText(start); end -= start; }
    if (end < tn.length) tn.splitText(end);

    // Reuse existing single-prop span if possible
    const par = tn.parentElement;
    if (par && par.tagName === 'SPAN' && par.childNodes.length === 1) {
      par.style[cssProp] = cssVal;
      touched.push(par);
      return;
    }
    const span = document.createElement('span');
    span.style[cssProp] = cssVal;
    tn.parentNode.insertBefore(span, tn);
    span.appendChild(tn);
    touched.push(span);
  });
  return touched;
}

// True if a range's start container is still a live node inside the editor
// (as opposed to a stale reference, or one pointing at toolbar markup).
function _fsRangeUsable(r) {
  if (!r || !r.startContainer || !r.startContainer.isConnected) return false;
  const el = r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer;
  return !!(el && el.closest && el.closest('.page-content[contenteditable="true"]'));
}

let _fsApplying = false;
// The exact span/element currently being resized across a run of repeated
// steps or keystrokes. Re-deriving the target from selection on every call
// is unreliable (the browser's selection often re-settles onto an outer
// ancestor after each DOM mutation) — so once we know the real element,
// we keep updating that same one directly until the user genuinely
// selects something else.
let _fsActiveSpan = null;

function _doApplyFontSize(size) {
  if (!size || size < 8 || size > 144) return;
  const sel = window.getSelection();

  // Continue resizing the element we were already resizing, unless the
  // user has made a fresh, genuine (non-collapsed) selection elsewhere.
  if (_fsActiveSpan && _fsActiveSpan.isConnected) {
    const live = (sel && sel.rangeCount) ? sel.getRangeAt(0) : null;
    const freshSelectionElsewhere = live && !live.collapsed && _fsRangeUsable(live) &&
      !_fsActiveSpan.contains(live.commonAncestorContainer) && _fsActiveSpan !== live.commonAncestorContainer;
    if (!freshSelectionElsewhere) {
      _fsApplying = true;
      _fsActiveSpan.style.fontSize = size + 'pt';
      try {
        const r = document.createRange();
        r.selectNodeContents(_fsActiveSpan);
        r.collapse(false);
        sel.removeAllRanges();
        sel.addRange(r);
        _fsSavedRange = r.cloneRange();
      } catch(e) {}
      setTimeout(() => { _fsApplying = false; }, 50);
      scheduleAutoSave();
      return;
    }
  }

  const liveRange = (sel && sel.rangeCount) ? sel.getRangeAt(0) : null;
  let range = null;

  // Prefer a genuine, current, non-collapsed selection in the editor.
  if (liveRange && !liveRange.collapsed && _fsRangeUsable(liveRange)) {
    range = liveRange.cloneRange();
  // Otherwise fall back to whatever we saved right before focus left the
  // editor (covers both collapsed carets and highlighted text — clicking
  // the size input/stepper always collapses or discards the live selection,
  // so this is the only reliable source once that's happened).
  } else if (_fsRangeUsable(_fsSavedRange)) {
    try {
      sel.removeAllRanges();
      sel.addRange(_fsSavedRange);
      range = _fsSavedRange.cloneRange();
    } catch(e) {}
  // Last resort: whatever the live selection currently is, even collapsed.
  } else if (liveRange && _fsRangeUsable(liveRange)) {
    range = liveRange.cloneRange();
  }
  if (!range) return;

  _fsApplying = true;
  if (range.collapsed) {
    // Caret only — apply to the containing block
    let node = range.startContainer;
    if (node.nodeType === 3) node = node.parentElement;
    if (node) { node.style.fontSize = size + 'pt'; _fsActiveSpan = node; }
  } else {
    const touched = _applyStyleToRange(range, 'fontSize', size + 'pt');
    _fsActiveSpan = (touched.length === 1) ? touched[0] : null;
    syncSnippetStyle(range, 'fontSize', size + 'pt');
  }

  // Re-save a fresh range so the *next* step/keystroke (which will again
  // collapse or lose the live selection) still knows where to apply.
  try {
    const sel2 = window.getSelection();
    if (sel2 && sel2.rangeCount) _fsSavedRange = sel2.getRangeAt(0).cloneRange();
  } catch(e) {}
  // Let the browser's post-mutation selectionchange noise pass before
  // trusting selection-driven syncing again.
  setTimeout(() => { _fsApplying = false; }, 50);

  scheduleAutoSave();
}

function syncFontSz() {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  let el = sel.getRangeAt(0).startContainer;
  if (el.nodeType === 3) el = el.parentElement;
  if (el) { const fs = parseInt(getComputedStyle(el).fontSize); if (!isNaN(fs)) document.getElementById('fontSize').value = _pxToPt(fs); }
}

function insertHR() {
  if (window.innerWidth <= 768) {
    // On mobile, show a lightweight bottom-sheet instead of inserting blindly
    _showHrInsertSheet();
    return;
  }
  _doInsertHR();
}

function _doInsertHR() {
  const hr = document.createElement('hr');
  hr.style.cssText = 'border:none;border-top:2px solid #ccc;margin:12px 0';
  document.execCommand('insertHTML', false, hr.outerHTML);
  document.querySelectorAll('#editorArea .page-content hr').forEach(wireHr);
}

function _showHrInsertSheet() {
  let sheet = document.getElementById('hrInsertSheet');
  if (!sheet) {
    sheet = document.createElement('div');
    sheet.id = 'hrInsertSheet';
    sheet.className = 'ctx-popup';
    const sw = HRX_COLORS.map(c => '<button class="hrx-sw" data-c="'+c+'" style="background:'+c+'" onclick="hrxInsPick(\''+c+'\')"></button>').join('');
    sheet.innerHTML = `
      <div class="popup-inner-scroll">
        <div class="hrx-head"><div class="hrx-title"><span class="material-symbols-outlined">horizontal_rule</span>New horizontal line</div></div>
        <div class="hrx-prev"><div class="hrx-line" id="hrxInsPrev"></div></div>
        <div class="cpp-section hrx-stylepick">
          <div class="cpp-section-label">Style</div>
          <div class="cpp-tiles c3">
            <button class="cpp-btn" data-st="solid" onclick="_hrInsertStyle('solid')"><svg width="32" height="4"><rect width="32" height="2" y="1" fill="currentColor"/></svg>Solid</button>
            <button class="cpp-btn" data-st="dotted" onclick="_hrInsertStyle('dotted')"><svg width="32" height="4"><line x1="1" y1="2" x2="31" y2="2" stroke="currentColor" stroke-width="2.5" stroke-dasharray="2,3" stroke-linecap="round"/></svg>Dotted</button>
            <button class="cpp-btn" data-st="dashed" onclick="_hrInsertStyle('dashed')"><svg width="32" height="4"><line x1="0" y1="2" x2="32" y2="2" stroke="currentColor" stroke-width="2" stroke-dasharray="7,4"/></svg>Dashed</button>
          </div>
        </div>
        <div class="cpp-section">
          <div class="cpp-section-label">Colour &amp; thickness</div>
          <div class="hrx-swatches">${sw}</div>
          <div class="cpp-field">
            <span class="cpp-color-label">Custom</span>
            <button class="cc-swatch-btn cc-sm" id="hrInsertColorInp_btn" title="HR color" onclick="openColorChooser('hrInsertColorInp',this)"><span class="cc-swatch-fill" style="background:#cccccc"></span></button>
            <input type="color" class="cpp-color-inp" id="hrInsertColorInp" value="#cccccc" style="display:none" oninput="hrxInsSync()">
          </div>
          <div class="cpp-field">
            <span class="cpp-color-label" style="width:52px">Thick</span>
            <input type="range" id="hrInsertWidth" min="1" max="10" value="2" oninput="document.getElementById('hrInsertWidthLbl').textContent=this.value+'px';hrxInsSync()">
            <span class="cpp-val" id="hrInsertWidthLbl">2px</span>
          </div>
        </div>
        <button class="cpp-primary-btn" onclick="_hrInsertConfirm()"><span class="material-symbols-outlined">add</span>Insert line</button>
      </div>`;
    document.body.appendChild(sheet);
  }
  sheet._selectedStyle = 'solid';
  document.getElementById('hrInsertColorInp').value = '#cccccc';
  document.getElementById('hrInsertWidth').value = 2;
  document.getElementById('hrInsertWidthLbl').textContent = '2px';
  const fill = sheet.querySelector('#hrInsertColorInp_btn .cc-swatch-fill'); if (fill) fill.style.background = '#cccccc';
  hrxInsSync();
  positionPopup(sheet, 0, 0);
  sheet.classList.add('open');
  showMobileSheetBackdrop();
}

function hrxInsPick(c) {
  const inp = document.getElementById('hrInsertColorInp'); if (!inp) return;
  inp.value = c;
  const fill = document.querySelector('#hrInsertColorInp_btn .cc-swatch-fill'); if (fill) fill.style.background = c;
  hrxInsSync();
}
function hrxInsSync() {
  const sheet = document.getElementById('hrInsertSheet'); if (!sheet) return;
  const st = sheet._selectedStyle || 'solid';
  const color = document.getElementById('hrInsertColorInp').value;
  const w = +document.getElementById('hrInsertWidth').value;
  sheet.querySelectorAll('[data-st]').forEach(b => b.classList.toggle('active', b.dataset.st === st));
  sheet.querySelectorAll('.hrx-sw').forEach(b => b.classList.toggle('active', b.dataset.c.toLowerCase() === color.toLowerCase()));
  hrxPaint(document.getElementById('hrxInsPrev'), {type:'solid', color, style:st, width:w, opacity:1});
}

function _hrInsertStyle(style) {
  const sheet = document.getElementById('hrInsertSheet');
  if (!sheet) return;
  sheet._selectedStyle = style;
  hrxInsSync();
}

function _hrInsertConfirm() {
  const sheet = document.getElementById('hrInsertSheet');
  const style = (sheet && sheet._selectedStyle) || 'solid';
  const color = document.getElementById('hrInsertColorInp')?.value || '#cccccc';
  const w = document.getElementById('hrInsertWidth')?.value || 2;
  sheet.classList.remove('open','bottom-sheet');
  hideMobileSheetBackdrop();
  const hr = document.createElement('hr');
  hr.style.cssText = `border:none;border-top:${w}px ${style} ${color};margin:12px 0;`;
  if (style !== 'solid') hr.dataset.hrLineStyle = style;
  document.execCommand('insertHTML', false, hr.outerHTML);
  document.querySelectorAll('#editorArea .page-content hr').forEach(wireHr);
}

/* ═══════════════════════════════════════════════════════
   BANNER — UI element / split-panel modal
   Banners are stored as semantic HTML with data-* action metadata.
   They are never converted to an image inside the editor/SCD.
═══════════════════════════════════════════════════════ */
let _bannerImageData = null;
let _editingBanner = null;
let _bannerSavedRange = null;

const BANNER_COPY_BASE = 'https://mahi902.github.io/Oryn/misc/copy.html';
const BANNER_TEXT_LIMIT = 1500;
const BANNER_LINK_LIMIT = 2000;

function _bannerEl(id){ return document.getElementById(id); }
function _bannerActive(groupId){ return document.querySelector('#'+groupId+' .sm-chip.active, #'+groupId+' .bnr-layout-chip.active')?.dataset.v || 'none'; }
function _bannerTheme(groupId){ return 'auto'; }
function _bannerPlain(el){ return (el?.innerText || el?.textContent || '').replace(/\u00a0/g,' ').trim(); }
function _bannerLimitText(v){
  v = String(v ?? '');
  return v.length > BANNER_TEXT_LIMIT ? v.slice(0, BANNER_TEXT_LIMIT - 3) + '...' : v;
}
function _bannerLimitInput(el){
  if (!el) return '';
  if (el.value.length > BANNER_TEXT_LIMIT) el.value = _bannerLimitText(el.value);
  return el.value;
}
function _bannerCopyUrl(text){
  const content = String(text ?? '').slice(0, BANNER_TEXT_LIMIT);
  return BANNER_COPY_BASE + '#lcopy=' + encodeURIComponent(content);
}
function _bannerActionUrl(url, redir){
  const dest = _normalizeUrl(String(url || '').trim()).slice(0, BANNER_LINK_LIMIT);
  if (!dest) return '';
  return redir ? ((typeof REDIR !== 'undefined' && REDIR.enabled) ? REDIR_BASE + '#to=' + encodeURIComponent(dest) : dest) : dest;
}
function _bannerReadAction(zone, el, actionGroup, urlId, redirId, copyThemeId, copyText){
  const action = _bannerActive(actionGroup);
  const data = { action };
  if (action === 'link') {
    const raw = (_bannerEl(urlId)?.value || '').trim();
    data.url = raw.slice(0, BANNER_LINK_LIMIT);
    data.redir = !!_bannerEl(redirId)?.checked;
  } else if (action === 'copy') {
    data.theme = _bannerTheme(copyThemeId);
    if (copyText !== undefined) data.text = String(copyText).slice(0, BANNER_TEXT_LIMIT);
  }
  return data;
}
function _bannerSetAction(actionGroup, value){ imgChipSelById(actionGroup, value || 'none'); }
function _bannerSetTheme(groupId, value){ /* Copy theme controls removed; keep old saved data compatible. */ }

function _bannerResetControls(){
  _editingBanner = null;
  _bannerImageData = null;
  _bannerSavedRange = null;
  const f = _bannerEl('bnrImageFile'); if (f) f.value = '';
  const craft = _bannerEl('bnrCraftUrl'); if (craft) craft.value = '';
  const title = _bannerEl('bnrTitleField'); if (title) title.innerHTML = '';
  const desc = _bannerEl('bnrDescField'); if (desc) desc.innerHTML = '';
  const img = _bannerEl('bnrPreviewImg'); if (img){ img.src=''; img.style.display='none'; }
  const ph = _bannerEl('bnrImgPlaceholder'); if (ph) ph.style.display='flex';
  const lab = _bannerEl('bnrImgUploadLabel'); if (lab) lab.textContent = 'Click or drag to upload';
  const status = _bannerEl('bnrCraftStatus'); if (status) status.textContent = "Pulls the page's title & description and available preview image. You can edit anything after.";
  const border = _bannerEl('bnrBorderToggle'); if (border) border.checked = false;
  const bg = _bannerEl('bnrTextBg'); if (bg) bg.value = '#ffffff';
  const color = _bannerEl('bnrTextColor'); if (color) color.value = '#000000';
  const fs = _bannerEl('bnrFontSize'); if (fs) fs.value = '16';
  _bannerEl('bnrTextBg_btn')?.querySelector('.cc-swatch-fill')?.style.setProperty('background','#ffffff');
  _bannerEl('bnrTextColor_btn')?.querySelector('.cc-swatch-fill')?.style.setProperty('background','#000000');
  _bannerSetLayout('top');
  imgChipSelById('bnrTransitionRow','solid');
  [['bnrImgActionRow','none'],['bnrTitleActionRow','none'],['bnrDescActionRow','none'],
   ['bnrImgCopyThemeRow','auto'],['bnrTitleCopyThemeRow','auto'],['bnrDescCopyThemeRow','auto']].forEach(([g,v])=>_bannerSetTheme(g,v));
  ['bnrImgUrl','bnrTitleUrl','bnrDescUrl','bnrImgCopyText'].forEach(id=>{ const e=_bannerEl(id); if(e)e.value=''; });
  ['bnrImgRedir','bnrTitleRedir','bnrDescRedir'].forEach(id=>{ const e=_bannerEl(id); if(e)e.checked=true; });
  ['img','title','desc'].forEach(bnrZoneActionChange);
  bnrCharCount('bnrImgCopyText','bnrImgCopyCount');
  bnrRenderPreview();
  bnrTitleInput(); bnrDescInput();
}

function openBannerModal(){
  saveRange();
  _bannerSavedRange = S.lastRange ? S.lastRange.cloneRange() : null;
  _bannerResetControls();
  _editingBanner = null;
  const title = _bannerEl('bannerMdlTitle'); if(title) title.textContent='Insert Banner';
  const btn = _bannerEl('bnrInsertBtn'); if(btn) btn.innerHTML='<span class="material-symbols-outlined" style="font-size:16px;vertical-align:middle;margin-right:4px;">view_carousel</span>Insert Banner';
  _bnrFrom='start'; _bnrSyncBack();
  const _cp=_bannerEl('bnrChoosePreview'); if(_cp) _cp.textContent='';
  _bnrGo('start');
  setupBannerDZ();
  openMdl('bannerMdl');
}

function setupBannerDZ(){
  const z=_bannerEl('bnrImgUploadBtn'); const inp=_bannerEl('bnrImageFile');
  if(!z||!inp||z._bnrDzBound) return;
  z._bnrDzBound=true;
  z.ondragover=e=>{e.preventDefault();z.style.background='hsl(calc(var(--sc-h,210) + -4.6) calc(86.7% * var(--sc-s,1)) 94.1%)';};
  z.ondragleave=()=>{z.style.background='';};
  z.ondrop=e=>{e.preventDefault();z.style.background='';const f=e.dataTransfer.files[0];if(f) readBannerImage(f);};
}
function bnrPreviewImg(input){ if(input?.files?.[0]) readBannerImage(input.files[0]); }
function readBannerImage(file){
  if(!file.type.startsWith('image/')){showToast('Please choose an image file','error');return;}
  const r=new FileReader();
  r.onload=e=>{
    _bannerImageData=e.target.result;
    const img=_bannerEl('bnrPreviewImg'), ph=_bannerEl('bnrImgPlaceholder');
    if(img){img.src=_bannerImageData;img.style.display='block';}
    if(ph)ph.style.display='none';
    const lab=_bannerEl('bnrImgUploadLabel'); if(lab)lab.textContent=file.name||'Image loaded';
    bnrRenderPreview();
  };
  r.onerror=()=>showToast('Could not read image','error');
  r.readAsDataURL(file);
}
function bnrLayoutSel(btn){ if(!btn)return; _bannerSetLayout(btn.dataset.v||'top'); }
function _bannerSetLayout(layout){
  document.querySelectorAll('#bnrLayoutRow .bnr-layout-chip').forEach(b=>b.classList.toggle('active',b.dataset.v===layout));
  const p=_bannerEl('bnrPreview'); if(p)p.dataset.bannerLayout=layout;
}
function bnrCharCount(inputId,countId){
  const el=_bannerEl(inputId), out=_bannerEl(countId); if(!el||!out)return;
  if(el.value.length>BANNER_TEXT_LIMIT) el.value=_bannerLimitText(el.value);
  out.textContent=el.value.length+' / '+BANNER_TEXT_LIMIT;
  out.classList.toggle('warn',el.value.length>=BANNER_TEXT_LIMIT);
}
function bnrTitleInput(){
  const e=_bannerEl('bnrTitleField'); if(!e)return;
  const text=_bannerPlain(e); if(text.length>BANNER_TEXT_LIMIT){
    const clipped=_bannerLimitText(text); e.textContent=clipped; placeCaretEnd(e);
  }
  const c=_bannerEl('bnrTitleCount'); if(c)c.textContent='Title: '+_bannerPlain(e).length+' / '+BANNER_TEXT_LIMIT;
  if(c)c.classList.toggle('warn',_bannerPlain(e).length>=BANNER_TEXT_LIMIT);
}
function bnrDescInput(){
  const e=_bannerEl('bnrDescField'); if(!e)return;
  const text=_bannerPlain(e); if(text.length>BANNER_TEXT_LIMIT){
    const clipped=_bannerLimitText(text); e.textContent=clipped; placeCaretEnd(e);
  }
  const c=_bannerEl('bnrDescCount'); if(c)c.textContent='Description: '+_bannerPlain(e).length+' / '+BANNER_TEXT_LIMIT;
  if(c)c.classList.toggle('warn',_bannerPlain(e).length>=BANNER_TEXT_LIMIT);
}
function placeCaretEnd(el){
  try{const r=document.createRange(),s=window.getSelection();r.selectNodeContents(el);r.collapse(false);s.removeAllRanges();s.addRange(r);}catch(e){}
}
function bnrSaveSelRange(){
  saveRange();
}
function bnrApplyFontSize(size){
  const v=Math.max(8,Math.min(96,Number(size)||16));
  restoreRange();
  document.execCommand('fontSize',false,'7');
  const root=_bannerEl('bnrPreview');
  root?.querySelectorAll('font[size="7"]').forEach(n=>{n.removeAttribute('size');n.style.fontSize=v+'pt';});
  _bannerEl('bnrFontSize').value=v;
  _bannerEl('bnrFontSize').blur();
}
function bnrApplyTextColor(color){ restoreRange(); document.execCommand('foreColor',false,color); }
function bnrZoneActionChange(zone){
  const map={img:['bnrImgActionRow','bnrImgLinkSub','bnrImgCopySub'],title:['bnrTitleActionRow','bnrTitleLinkSub','bnrTitleCopySub'],desc:['bnrDescActionRow','bnrDescLinkSub','bnrDescCopySub']};
  const m=map[zone]; if(!m)return;
  const v=_bannerActive(m[0]);
  _bannerEl(m[1])?.classList.toggle('show',v==='link');
  _bannerEl(m[2])?.classList.toggle('show',v==='copy');
  if(zone==='img' && v==='copy') bnrCharCount('bnrImgCopyText','bnrImgCopyCount');
}
function bnrRenderPreview(){
  const p=_bannerEl('bnrPreview'); if(!p)return;
  const layout=_bannerActive('bnrLayoutRow');
  p.dataset.bannerLayout=layout||'top';
  p.classList.toggle('sc-banner-bordered',!!_bannerEl('bnrBorderToggle')?.checked);
  p.classList.toggle('sc-banner-fade',_bannerActive('bnrTransitionRow')==='fade');
  p.style.setProperty('--sc-banner-text-bg',_bannerEl('bnrTextBg')?.value||'#fff');
}
function _bannerReadPreviewAction(kind){
  const cfg={img:{g:'bnrImgActionRow',u:'bnrImgUrl',r:'bnrImgRedir',t:'bnrImgCopyThemeRow',c:_bannerEl('bnrImgCopyText')?.value||''},title:{g:'bnrTitleActionRow',u:'bnrTitleUrl',r:'bnrTitleRedir',t:'bnrTitleCopyThemeRow',c:_bannerPlain(_bannerEl('bnrTitleField'))},desc:{g:'bnrDescActionRow',u:'bnrDescUrl',r:'bnrDescRedir',t:'bnrDescCopyThemeRow',c:_bannerPlain(_bannerEl('bnrDescField'))}}[kind];
  const out=_bannerReadAction(kind,null,cfg.g,cfg.u,cfg.r,cfg.t,cfg.c); return out;
}
/* ── Banner guided flow: start → (link → choose) → edit ── */
let _bnrFrom = 'start';   // where Back in the editor goes: 'start' | 'choose' | 'none' (editing an existing banner)
function _bnrGo(stage) {
  if (!window.SCFlow) return;
  SCFlow.go('bannerMdl', stage);
  if (stage === 'edit') SCFlow.togglePreview('bannerMdl', false);
}
function _bnrSyncBack() {
  const b = _bannerEl('bnrEdBack'); if (!b) return;
  b.style.display = _bnrFrom === 'none' ? 'none' : '';
  const l = b.querySelector('.bn-back-l');
  if (l) l.textContent = _bnrFrom === 'choose' ? 'Back' : 'Change how to craft';
}
function bnrEdBack() {
  if (_bnrFrom === 'choose') { bnrSetChoosePreview(); _bnrGo('choose'); }
  else _bnrGo('start');
}
function bnrStart(mode) {
  if (mode === 'link') { _bnrGo('link'); setTimeout(() => _bannerEl('bnrCraftUrl')?.focus(), 80); return; }
  _bnrFrom = 'start'; _bnrSyncBack();
  _bnrGo('edit'); bnrRenderPreview();
}
function bnrSetChoosePreview() {
  const host = _bannerEl('bnrChoosePreview'), src = _bannerEl('bnrPreview');
  if (!host || !src) return;
  host.textContent = '';
  const c = src.cloneNode(true);
  c.removeAttribute('id');
  c.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
  c.querySelectorAll('[contenteditable]').forEach(e => e.setAttribute('contenteditable', 'false'));
  c.querySelectorAll('[onclick]').forEach(e => e.removeAttribute('onclick'));
  host.appendChild(c);
}
function bnrAfterCraft() {
  _bnrFrom = 'choose'; _bnrSyncBack();
  bnrSetChoosePreview();
  _bnrGo('choose');
}
function bnrChoose(mode) {
  if (mode === 'insert') { insertBanner(); return; }
  _bnrFrom = 'choose'; _bnrSyncBack();
  _bnrGo('edit'); bnrRenderPreview();
}

function craftBanner(){
  const raw=(_bannerEl('bnrCraftUrl')?.value||'').trim();
  const url=_normalizeUrl(raw).slice(0,BANNER_LINK_LIMIT);
  if(!url){showToast('Enter a page link first','error');return;}
  const btn=_bannerEl('bnrCraftBtn'),status=_bannerEl('bnrCraftStatus');
  if(btn){btn.disabled=true;btn.textContent='Crafting…';}
  if(status)status.textContent='Reading page metadata…';
  const readDirect=()=>fetch(url,{method:'GET',mode:'cors',redirect:'follow',credentials:'omit',cache:'no-store'}).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.text();});
  const readFallback=()=>fetch('https://api.allorigins.win/raw?url='+encodeURIComponent(url),{mode:'cors',cache:'no-store'}).then(r=>{if(!r.ok)throw new Error('Fallback HTTP '+r.status);return r.text();});
  readDirect().catch(()=>readFallback())
    .then(html=>{
      const doc=new DOMParser().parseFromString(html,'text/html');
      const firstMeta=(names)=>{for(const n of names){const q=doc.querySelector('meta[property="'+n+'"],meta[name="'+n+'"]');if(q?.content)return q.content.trim();}return '';};
      const title=(firstMeta(['og:title','twitter:title'])||doc.title||url).trim();
      const desc=(firstMeta(['og:description','twitter:description','description'])||'').trim();
      const image=firstMeta(['og:image','twitter:image','twitter:image:src']);
      const te=_bannerEl('bnrTitleField'),de=_bannerEl('bnrDescField');
      if(te)te.textContent=_bannerLimitText(title); if(de)de.textContent=_bannerLimitText(desc);
      if(image){_bannerImageData=new URL(image,url).href;const im=_bannerEl('bnrPreviewImg'),ph=_bannerEl('bnrImgPlaceholder');if(im){im.src=_bannerImageData;im.style.display='block';}if(ph)ph.style.display='none';}
      ['bnrImgActionRow','bnrTitleActionRow','bnrDescActionRow'].forEach(g=>_bannerSetAction(g,'link'));
      ['bnrImgUrl','bnrTitleUrl','bnrDescUrl'].forEach(id=>{const e=_bannerEl(id);if(e)e.value=url;});
      ['bnrImgRedir','bnrTitleRedir','bnrDescRedir'].forEach(id=>{const e=_bannerEl(id);if(e)e.checked=true;});
      ['img','title','desc'].forEach(bnrZoneActionChange);
      bnrTitleInput();bnrDescInput();bnrRenderPreview();
      if(status)status.textContent='Crafted from page metadata. Image used when the page exposes a preview image.';
      showToast('Banner crafted','success');
      bnrAfterCraft();
    })
    .catch(err=>{console.warn('[Sugarcane] craftBanner',err);if(status)status.textContent='Could not read that page directly. The site may block browser requests (CORS).';showToast('Could not craft from that link — try setting the fields manually','error');})
    .finally(()=>{if(btn){btn.disabled=false;btn.textContent='Craft Banner';}});
}

function _bannerApplyToPreview(data){
  const img=_bannerEl('bnrPreviewImg'),ph=_bannerEl('bnrImgPlaceholder');
  if(data.image){if(img){img.src=data.image;img.style.display='block';}if(ph)ph.style.display='none';_bannerImageData=data.image;}
  else {if(img){img.src='';img.style.display='none';}if(ph)ph.style.display='flex';_bannerImageData=null;}
  const t=_bannerEl('bnrTitleField'),d=_bannerEl('bnrDescField');
  if(t)t.innerHTML=data.titleHtml||''; if(d)d.innerHTML=data.descHtml||'';
  _bannerSetLayout(data.layout||'top');
  const border=_bannerEl('bnrBorderToggle');if(border)border.checked=!!data.border;
  const bg=_bannerEl('bnrTextBg');if(bg){bg.value=data.textBg||'#fff';_bannerEl('bnrTextBg_btn')?.querySelector('.cc-swatch-fill')?.style.setProperty('background',bg.value);}
  imgChipSelById('bnrTransitionRow',data.transition||'solid');
  const setZone=(kind,a)=>{
    const m={img:['bnrImgActionRow','bnrImgUrl','bnrImgRedir','bnrImgCopyThemeRow'],title:['bnrTitleActionRow','bnrTitleUrl','bnrTitleRedir','bnrTitleCopyThemeRow'],desc:['bnrDescActionRow','bnrDescUrl','bnrDescRedir','bnrDescCopyThemeRow']}[kind];
    _bannerSetAction(m[0],a?.action||'none'); if(_bannerEl(m[1]))_bannerEl(m[1]).value=a?.url||''; if(_bannerEl(m[2]))_bannerEl(m[2]).checked=a?.redir!==false; _bannerSetTheme(m[3],'auto');
    if(kind==='img' && _bannerEl('bnrImgCopyText'))_bannerEl('bnrImgCopyText').value=a?.text||'';
    bnrZoneActionChange(kind);
  };
  setZone('img',data.imgAction);setZone('title',data.titleAction);setZone('desc',data.descAction);
  bnrTitleInput();bnrDescInput();bnrCharCount('bnrImgCopyText','bnrImgCopyCount');bnrRenderPreview();
}
function openEditBanner(){
  const target=window._bannerPopupTarget;
  if(!target)return;
  hideBannerPopup();
  _editingBanner=target;
  _bannerImageData=target.querySelector('.sc-banner-img-wrap img')?.getAttribute('src')||null;
  _bannerApplyToPreview({
    titleHtml:target.querySelector('.sc-banner-title')?.innerHTML||'',
    descHtml:target.querySelector('.sc-banner-desc')?.innerHTML||'',
    image:_bannerImageData,
    layout:target.dataset.bannerLayout||'top',
    border:target.classList.contains('sc-banner-bordered'),
    textBg:target.style.getPropertyValue('--sc-banner-text-bg')||'#fff',
    transition:target.classList.contains('sc-banner-fade')?'fade':'solid',
    imgAction:{action:target.querySelector('.sc-banner-img-wrap')?.dataset.bannerAction||'none',url:target.querySelector('.sc-banner-img-wrap')?.dataset.bannerUrl||'',redir:target.querySelector('.sc-banner-img-wrap')?.dataset.bannerRedir!=='false',theme:target.querySelector('.sc-banner-img-wrap')?.dataset.bannerCopyTheme||'auto',text:target.querySelector('.sc-banner-img-wrap')?.dataset.bannerCopyText||''},
    titleAction:{action:target.querySelector('.sc-banner-title')?.dataset.bannerAction||'none',url:target.querySelector('.sc-banner-title')?.dataset.bannerUrl||'',redir:target.querySelector('.sc-banner-title')?.dataset.bannerRedir!=='false',theme:target.querySelector('.sc-banner-title')?.dataset.bannerCopyTheme||'auto'},
    descAction:{action:target.querySelector('.sc-banner-desc')?.dataset.bannerAction||'none',url:target.querySelector('.sc-banner-desc')?.dataset.bannerUrl||'',redir:target.querySelector('.sc-banner-desc')?.dataset.bannerRedir!=='false',theme:target.querySelector('.sc-banner-desc')?.dataset.bannerCopyTheme||'auto'}
  });
  const title=_bannerEl('bannerMdlTitle');if(title)title.textContent='Edit Banner';
  const btn=_bannerEl('bnrInsertBtn');if(btn)btn.innerHTML='<span class="material-symbols-outlined" style="font-size:16px;vertical-align:middle;margin-right:4px;">save</span>Save Banner';
  _bnrFrom='none'; _bnrSyncBack(); _bnrGo('edit');
  setupBannerDZ();openMdl('bannerMdl');
}
function _bannerApplyAction(el,cfg,fallbackText){
  el.dataset.bannerAction=cfg.action||'none';
  if(cfg.action==='link'){
    el.dataset.bannerUrl=(cfg.url||'').slice(0,BANNER_LINK_LIMIT);
    el.dataset.bannerRedir=cfg.redir===false?'false':'true';
    delete el.dataset.bannerCopyTheme; delete el.dataset.bannerCopyText;
  }else if(cfg.action==='copy'){
    el.dataset.bannerCopyTheme=cfg.theme||'auto';
    if(cfg.text!==undefined)el.dataset.bannerCopyText=String(cfg.text).slice(0,BANNER_TEXT_LIMIT);
    else delete el.dataset.bannerCopyText;
    delete el.dataset.bannerUrl; delete el.dataset.bannerRedir;
  }else{
    delete el.dataset.bannerUrl;delete el.dataset.bannerRedir;delete el.dataset.bannerCopyTheme;delete el.dataset.bannerCopyText;
  }
  const actionable = cfg.action && cfg.action !== 'none';
  el.style.cursor = actionable ? 'pointer' : '';
  el.style.pointerEvents = actionable ? 'auto' : 'none';
  if(!el.dataset.bannerBound)_wireBannerPart(el);
}
function _wireBannerPart(el){
  if(!el||el.dataset.bannerBound)return; el.dataset.bannerBound='1';
  el.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();handleBannerPartClick(el,e);});
  el.addEventListener('mousedown',e=>{if(e.button===0)e.stopPropagation();});
  el.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();showBannerPopup(el.closest('.sc-banner'),e.clientX,e.clientY);});
}
function _bannerActionText(el){return el.dataset.bannerCopyText!==undefined?el.dataset.bannerCopyText:_bannerPlain(el);}
function handleBannerPartClick(el,e){
  const action=el.dataset.bannerAction||'none';
  if(action==='link'){
    const raw=el.dataset.bannerUrl||'';if(!raw)return;
    const href=_bannerActionUrl(raw,el.dataset.bannerRedir!=='false');if(href)window.open(href,'_blank','noopener,noreferrer');
  }else if(action==='copy'){
    const url=_bannerCopyUrl(_bannerActionText(el));
    if(url) window.location.assign(url);
  }
}
function showBannerPopup(banner,x,y){
  if(!banner)return; window._bannerPopupTarget=banner;
  const lb=_bannerEl('bannerLockBtn'); if(lb){ const locked=isBannerLocked(banner); lb.innerHTML='<span class=\"material-symbols-outlined\">'+(locked?'lock':'lock_open')+'</span>'+(locked?'Unlock':'Lock'); }
  banner.classList.add('selected');
  const pop=_bannerEl('bannerPopup'); if(!pop)return;
  pop.classList.add('open');positionPopup(pop,x,y);
}
function hideBannerPopup(){const p=_bannerEl('bannerPopup');if(p)p.classList.remove('open','bottom-sheet');hideMobileSheetBackdrop();if(window._bannerPopupTarget)window._bannerPopupTarget.classList.remove('selected');window._bannerPopupTarget=null;}
function bannerPopupDelete(){const b=window._bannerPopupTarget;if(!b)return;const host=b.parentElement&&b.parentElement.classList.contains('sc-banner-shield')?b.parentElement:b;host.remove();hideBannerPopup();checkContent();scheduleAutoSave();}
function isBannerLocked(banner){ return banner?.dataset.bannerLocked==='true'; }
function setBannerLocked(banner, locked){
  if(!banner)return;
  banner.dataset.bannerLocked=locked?'true':'false';
  banner.classList.toggle('sc-banner-locked',!!locked);
  if(locked) S.lockedImgs.add(banner); else S.lockedImgs.delete(banner);
  if(S.selImg===banner) { if(locked) hideResizeH(); else showResizeH(banner); }
  scheduleAutoSave();
}
function toggleBannerLock(){ const b=window._bannerPopupTarget;if(!b)return;setBannerLocked(b,!isBannerLocked(b));showBannerPopup(b,Math.max(10,b.getBoundingClientRect().left),Math.max(10,b.getBoundingClientRect().top)); }
function _bannerCaretToPageStart(banner){
  const pc = banner && banner.closest ? banner.closest('.page-content') : null;
  if(!pc) return;
  try{
    pc.focus({preventScroll:true});
    const sel=window.getSelection();
    const r=document.createRange();
    r.selectNodeContents(pc);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  }catch(e){ try{pc.focus();}catch(_){} }
}

/*
 * BANNER INPUT MODEL
 * ------------------
 * A banner is NOT an image drag target on mousedown/touchstart.
 * The old code called startImgDrag() immediately, and startImgDrag()
 * calls preventDefault(), so the browser never got a chance to place
 * a caret/focus the contenteditable page.  A simple click was therefore
 * treated as the beginning of a drag.
 *
 * Banners are now click-through for editing purposes:
 *   - press/tap = select banner, but do NOT cancel the browser gesture
 *   - movement past a small threshold = start the existing image drag
 *   - click/tap without movement = caret goes to the start of the page
 *   - banner contents are protected by beforeinput/keydown rather than
 *     a contenteditable=false island, which avoids Chrome's nested
 *     contenteditable focus bug.
 */
function wireBanner(banner){
  if(!banner || banner.dataset.bannerBound) return;
  banner.dataset.bannerBound='1';
  banner.classList.remove('selected');

  // Remove any old non-editable wrapper. It is the source of the
  // nested-contenteditable focus problem. Keep the banner as a normal
  // child of the editable page instead.
  const shield=banner.parentElement;
  if(shield && shield.classList.contains('sc-banner-shield')){
    shield.removeAttribute('contenteditable');
    const parent=shield.parentNode;
    if(parent){
      parent.insertBefore(banner,shield);
      shield.remove();
    }
  }

  // Never leave contenteditable=false on the banner or its editable-looking
  // descendants. Protection is handled by the event guards below.
  banner.removeAttribute('contenteditable');
  banner.querySelectorAll('[contenteditable]').forEach(el=>el.removeAttribute('contenteditable'));
  banner.style.userSelect='none';
  banner.style.webkitUserSelect='none';
  banner.style.touchAction='pan-y';

  banner.querySelectorAll('.sc-banner-img-wrap,.sc-banner-title,.sc-banner-desc').forEach(el=>{
    const actionable=el.dataset.bannerAction && el.dataset.bannerAction!=='none';
    el.style.pointerEvents=actionable?'auto':'none';
  });

  if(isBannerLocked(banner)) S.lockedImgs.add(banner);

  let down=null;
  let dragging=false;

  const isActionPart = target => !!(target && target.closest &&
    target.closest('.sc-banner-img-wrap,.sc-banner-title,.sc-banner-desc')?.dataset.bannerAction &&
    target.closest('.sc-banner-img-wrap,.sc-banner-title,.sc-banner-desc').dataset.bannerAction !== 'none');

  banner.addEventListener('pointerdown', e=>{
    if(e.button!==0) return;
    if(isActionPart(e.target)) return;

    down={x:e.clientX,y:e.clientY,original:e};
    dragging=false;
    pickImg(banner);

    // Do NOT preventDefault here. The browser must be allowed to start
    // the normal editable-page focus/keyboard gesture.
    requestAnimationFrame(()=>_bannerCaretToPageStart(banner));
  }, {capture:true});

  banner.addEventListener('pointermove', e=>{
    if(!down || dragging || e.pointerId!==down.original.pointerId) return;
    const dx=e.clientX-down.x, dy=e.clientY-down.y;
    if(Math.hypot(dx,dy)<7) return;

    dragging=true;
    const original=down.original;
    down=null;

    // Only now is this a drag. The existing drag engine may consume the
    // gesture because the user has actually moved the banner.
    try{ startImgDrag(original,banner); }catch(_){}
  }, {capture:true});

  const finishPointer=e=>{
    if(!down) return;
    if(e.pointerId!==undefined && e.pointerId!==down.original.pointerId) return;
    const wasDrag=dragging;
    down=null;
    dragging=false;
    if(!wasDrag) _bannerCaretToPageStart(banner);
  };
  banner.addEventListener('pointerup',finishPointer,{capture:true});
  banner.addEventListener('pointercancel',()=>{down=null;dragging=false;},{capture:true});

  // Protect the banner from actual editing if the caret ever lands inside
  // it due to browser selection quirks. Immediately move the caret out.
  banner.addEventListener('beforeinput',e=>{
    if(e.inputType && e.inputType!=='historyUndo' && e.inputType!=='historyRedo'){
      e.preventDefault();
      _bannerCaretToPageStart(banner);
    }
  },true);
  banner.addEventListener('keydown',e=>{
    if(e.key==='Tab') return;
    e.preventDefault();
    _bannerCaretToPageStart(banner);
  },true);

  // Actionable banner zones still perform their configured action.
  banner.addEventListener('click',e=>{
    const part=e.target.closest?.('.sc-banner-img-wrap,.sc-banner-title,.sc-banner-desc');
    if(part && part.dataset.bannerAction && part.dataset.bannerAction!=='none'){
      e.preventDefault();
      e.stopPropagation();
      handleBannerPartClick(part,e);
      return;
    }

    // Ordinary banner click: focus the page, place caret at page start.
    e.preventDefault();
    e.stopPropagation();
    pickImg(banner);
    _bannerCaretToPageStart(banner);
  });

  banner.addEventListener('contextmenu',e=>{
    e.preventDefault();
    e.stopPropagation();
    pickImg(banner);
    showBannerPopup(banner,e.clientX,e.clientY);
  });
}
function insertBanner(){
  const title=_bannerEl('bnrTitleField'),desc=_bannerEl('bnrDescField');
  const titleText=_bannerPlain(title),descText=_bannerPlain(desc);
  if(titleText.length>BANNER_TEXT_LIMIT||descText.length>BANNER_TEXT_LIMIT){showToast('Banner title and description must be 1500 characters or less','error');return;}
  const layout=_bannerActive('bnrLayoutRow')||'top';
  const banner=_bannerEl('bnrPreview')?.cloneNode(true);
  if(!banner){showToast('Banner preview unavailable','error');return;}
  banner.removeAttribute('id');
  banner.querySelectorAll('[id]').forEach(e=>e.removeAttribute('id'));
  banner.querySelectorAll('[contenteditable]').forEach(e=>e.setAttribute('contenteditable','false'));
  banner.querySelectorAll('img').forEach(e=>{e.draggable=false;e.removeAttribute('onclick');});
  banner.querySelectorAll('.sc-banner-img-wrap').forEach(e=>e.removeAttribute('onclick'));
  banner.dataset.bannerLayout=layout;
  banner.classList.toggle('sc-banner-bordered',!!_bannerEl('bnrBorderToggle')?.checked);
  banner.classList.toggle('sc-banner-fade',_bannerActive('bnrTransitionRow')==='fade');
  banner.style.setProperty('--sc-banner-text-bg',_bannerEl('bnrTextBg')?.value||'#fff');
  const actions={
    img:_bannerReadPreviewAction('img'),
    title:_bannerReadPreviewAction('title'),
    desc:_bannerReadPreviewAction('desc')
  };
  if(_bannerActive('bnrImgActionRow')==='copy')actions.img.text=_bannerEl('bnrImgCopyText')?.value||'';
  _bannerApplyAction(banner.querySelector('.sc-banner-img-wrap'),actions.img,'');
  _bannerApplyAction(banner.querySelector('.sc-banner-title'),actions.title,titleText);
  _bannerApplyAction(banner.querySelector('.sc-banner-desc'),actions.desc,descText);
  const liveImg=banner.querySelector('.sc-banner-img-wrap img');
  if(liveImg && liveImg.getAttribute('src')) liveImg.style.pointerEvents='none';
  if(_editingBanner){
    _editingBanner.replaceWith(banner);
    _editingBanner=null;
  }else{
    restoreRange();
    insertAtCursor(banner);
  }
  banner.style.maxWidth='100%'; banner.style.width='min(100%, 520px)'; banner.style.height='auto'; banner.style.boxSizing='border-box'; banner.style.display='flex';
  wireBanner(banner);
  closeMdl('bannerMdl');
  _bannerImageData=null;
  if(_bannerEl('bnrImageFile'))_bannerEl('bnrImageFile').value='';
  checkContent();scheduleAutoSave();
}

/* ═══════════════════════════════════════════════════════
   SCFlow — tiny stage engine for guided (multi-step) modals.
   Markup: .mbox.scf-box[data-stage] > … > .scf-stage[data-stage="name"]
   Use:    SCFlow.go('someMdl','stageName')  /  SCFlow.stage('someMdl')
   Pair with a SCModal CFG entry (gate / label) so the universal footer follows the stage.
═══════════════════════════════════════════════════════ */
const SCFlow = {
  box(id) { return document.querySelector('#' + id + ' .scf-box'); },
  stage(id) { const b = this.box(id); return b ? b.dataset.stage : null; },
  togglePreview(id, force) {
    const m = document.getElementById(id); const v = m && m.querySelector('.scf-ed-view'); if (!v) return;
    const c = force !== undefined ? !!force : !v.classList.contains('collapsed');
    v.classList.toggle('collapsed', c);
    const b = v.querySelector('.scf-prev-toggle');
    if (b) { b.title = c ? 'Expand preview' : 'Collapse preview'; b.firstElementChild.innerHTML = c ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 9l4-4 4 4M8 15l4 4 4-4"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6l4 4 4-4M8 18l4-4 4 4"/></svg>'; }
  },
  go(id, name) {
    const b = this.box(id); if (!b) return;
    b.dataset.stage = name;
    b.querySelectorAll('.scf-stage').forEach(s => s.classList.toggle('on', s.dataset.stage === name));
    const body = b.querySelector('.sc-body'); if (body) body.scrollTop = 0;
    const m = document.getElementById(id); if (m && m._scRefresh) m._scRefresh();
  }
};
window.SCFlow = SCFlow;
