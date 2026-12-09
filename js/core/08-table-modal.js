'use strict';
/* ═══════════════════════════════════════════════════════
   TABLE INSERT — split-panel modal
═══════════════════════════════════════════════════════ */
const TBL = { rows: 3, cols: 3, selCells: new Set(), cellStyles: {} };

function openTableModal() {
  saveRange();
  TBL.rows = 3; TBL.cols = 3;
  TBL.selCells = new Set(); TBL.cellStyles = {};
  document.getElementById('tblRowsVal').textContent = '3';
  document.getElementById('tblColsVal').textContent = '3';
  tblChipSelById('cellFillType', 'solid');
  tblChipSelById('cellBorderStyle', 'none');
  tblChipSelById('tblBorderMode', 'default');
  document.getElementById('tblBorderCustom').style.display = 'none';
  document.getElementById('cellSelInfo').textContent = 'Click cells in preview to select';
  // Custom Table Design — reflect toggle state and (re)apply the default design
  const ctabChk = document.getElementById('customTableEnabled');
  const ctabSec = document.getElementById('customTableSection');
  const hasDefault = !!CTAB.defaultDesignId;
  if (!CTAB._libraryLoaded) CTAB.enabled = CTAB.enabled || hasDefault;
  if (ctabChk) ctabChk.checked = CTAB.enabled;
  if (ctabSec) ctabSec.classList.toggle('active', CTAB.enabled);
  if (CTAB.enabled) {
    if (!CTAB._libraryLoaded) { loadCtabLibrary(); }
    else {
      renderCtabLibrary(allCtabItems());
      if (CTAB.defaultDesignId) selectCtabItem(CTAB.defaultDesignId);
      else applyCtabDesignToTbl();
    }
  }
  renderTblPreview();
  SCFlow.togglePreview('tableMdl', false);
  openMdl('tableMdl');
}

function tblSpin(dim, delta) {
  if (dim === 'rows') {
    TBL.rows = Math.max(1, Math.min(50, TBL.rows + delta));
    document.getElementById('tblRowsVal').textContent = TBL.rows;
  } else {
    TBL.cols = Math.max(1, Math.min(20, TBL.cols + delta));
    document.getElementById('tblColsVal').textContent = TBL.cols;
  }
  TBL.selCells = new Set();
  document.getElementById('cellSelInfo').textContent = 'Click cells in preview to select';
  applyCtabDesignToTbl();
  renderTblPreview();
}

function tblChipSel(btn, groupId) {
  document.getElementById(groupId).querySelectorAll('.sm-chip,.grad-chip').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  if (groupId === 'tblBorderMode') {
    document.getElementById('tblBorderCustom').style.display = btn.dataset.v === 'custom' ? 'block' : 'none';
  }
  if (groupId === 'cellFillType') {
    const v = btn.dataset.v;
    document.getElementById('cellFillColor2').style.display = v === 'gradient' ? 'inline-block' : 'none';
    document.getElementById('cellGradAngle').style.display = v === 'gradient' ? 'inline' : 'none';
    document.getElementById('cellGradDeg').style.display = v === 'gradient' ? 'inline-block' : 'none';
  }
}
function tblChipSelById(groupId, val) {
  document.getElementById(groupId).querySelectorAll('.sm-chip,.grad-chip').forEach(b => {
    b.classList.toggle('active', b.dataset.v === val);
  });
  if (groupId === 'tblBorderMode') {
    document.getElementById('tblBorderCustom').style.display = val === 'custom' ? 'block' : 'none';
  }
}

function renderTblPreview() {
  const borderMode = document.querySelector('#tblBorderMode .sm-chip.active')?.dataset.v || 'default';
  let outerBorder = '1px solid #ccc', innerBorder = '1px solid #ccc';
  if (borderMode === 'noborder') { outerBorder = 'none'; innerBorder = 'none'; }
  else if (borderMode === 'nodivider') { outerBorder = '1px solid #ccc'; innerBorder = 'none'; }
  else if (borderMode === 'custom') {
    const oc = document.getElementById('tblOuterColor').value;
    const ow = document.getElementById('tblOuterWidth').value;
    const dc = document.getElementById('tblDivColor').value;
    const dw = document.getElementById('tblDivWidth').value;
    outerBorder = `${ow}px solid ${oc}`; innerBorder = `${dw}px solid ${dc}`;
  }
  let html = `<table style="border-collapse:collapse;width:100%;border:${outerBorder}"><tbody>`;
  for (let r = 0; r < TBL.rows; r++) {
    html += '<tr>';
    for (let c = 0; c < TBL.cols; c++) {
      const key = `${r}_${c}`;
      const cs = TBL.cellStyles[key] || {};
      let bg = cs.fill || '#fff';
      if (cs.fillType === 'gradient' && cs.fill2) bg = `linear-gradient(${cs.gradDeg||135}deg,${cs.fill},${cs.fill2})`;
      else if (cs.fillType === 'none') bg = 'transparent';
      const br_css = `${cs.cornerTL||0}px ${cs.cornerTR||0}px ${cs.cornerBR||0}px ${cs.cornerBL||0}px`;
      const bdStyle = cs.borderStyle || 'none';
      const bd = bdStyle !== 'none' ? `${cs.borderWidth||1}px ${bdStyle} ${cs.borderColor||'#ccc'}` : innerBorder;
      const isSel = TBL.selCells.has(key);
      html += `<td class="${isSel?'sel-cell':''}" style="padding:5px 7px;min-width:36px;font-size:12px;background:${bg};border:${bd};border-radius:${br_css};cursor:pointer;" onclick="tblCellClick(event,${r},${c})">&nbsp;</td>`;
    }
    html += '</tr>';
  }
  html += '</tbody></table>';
  document.getElementById('tblPreview').innerHTML = html;
  updateCellSelInfo();
}

function tblCellClick(e, r, c) {
  const key = `${r}_${c}`;
  if (e.shiftKey && TBL.selCells.size > 0) {
    // Range select: get first selected, fill rectangle
    const first = [...TBL.selCells][0].split('_').map(Number);
    const minR = Math.min(first[0], r), maxR = Math.max(first[0], r);
    const minC = Math.min(first[1], c), maxC = Math.max(first[1], c);
    TBL.selCells = new Set();
    for (let rr = minR; rr <= maxR; rr++) for (let cc = minC; cc <= maxC; cc++) TBL.selCells.add(`${rr}_${cc}`);
  } else if (e.ctrlKey || e.metaKey) {
    TBL.selCells.has(key) ? TBL.selCells.delete(key) : TBL.selCells.add(key);
  } else {
    TBL.selCells = new Set([key]);
  }
  renderTblPreview();
}

function updateCellSelInfo() {
  if (TBL.selCells.size === 0) { document.getElementById('cellSelInfo').textContent = 'Click cells in preview to select'; return; }
  const labels = [...TBL.selCells].map(k => { const [r,c] = k.split('_'); return colLabel(+c)+(+r+1); });
  document.getElementById('cellSelInfo').textContent = labels.join(', ');
}

function colLabel(c) { return String.fromCharCode(65 + c); }

function updateCellPreview() {
  // Live updates corner vals
  ['TL','TR','BL','BR'].forEach(corner => {
    const v = document.getElementById('cellCorner'+corner)?.value || 0;
    const el = document.getElementById('cellCorner'+corner+'v');
    if (el) el.textContent = v;
  });
}

function getCellStyleFromControls() {
  const fillType = document.querySelector('#cellFillType .grad-chip.active')?.dataset.v || 'solid';
  const fill = document.getElementById('cellFillColor').value;
  const fill2 = document.getElementById('cellFillColor2').value;
  const gradDeg = document.getElementById('cellGradDeg').value;
  const borderStyle = document.querySelector('#cellBorderStyle .sm-chip.active')?.dataset.v || 'none';
  const borderColor = document.getElementById('cellBorderColor').value;
  const borderWidth = document.getElementById('cellBorderWidth').value;
  const tl = document.getElementById('cellCornerTL')?.value || 0;
  const tr = document.getElementById('cellCornerTR')?.value || 0;
  const bl = document.getElementById('cellCornerBL')?.value || 0;
  const br = document.getElementById('cellCornerBR')?.value || 0;
  return { fillType, fill, fill2, gradDeg, borderStyle, borderColor, borderWidth, cornerTL:+tl, cornerTR:+tr, cornerBL:+bl, cornerBR:+br };
}

function applyCellStyle() {
  if (TBL.selCells.size === 0) { showToast('Select cells first', 'error'); return; }
  const style = getCellStyleFromControls();
  TBL.selCells.forEach(k => { TBL.cellStyles[k] = { ...style }; });
  renderTblPreview();
}

function applyAllCellStyle() {
  const style = getCellStyleFromControls();
  for (let r = 0; r < TBL.rows; r++) for (let c = 0; c < TBL.cols; c++) TBL.cellStyles[`${r}_${c}`] = { ...style };
  renderTblPreview();
}

function insertTable() {
  const rows = TBL.rows, cols = TBL.cols;
  const borderMode = document.querySelector('#tblBorderMode .sm-chip.active')?.dataset.v || 'default';
  let outerBorder = '1px solid #ccc', innerBorder = '1px solid #ccc';
  if (borderMode === 'noborder') { outerBorder = 'none'; innerBorder = 'none'; }
  else if (borderMode === 'nodivider') { outerBorder = '1px solid #ccc'; innerBorder = 'none'; }
  else if (borderMode === 'custom') {
    const oc = document.getElementById('tblOuterColor').value;
    const ow = document.getElementById('tblOuterWidth').value;
    const dc = document.getElementById('tblDivColor').value;
    const dw = document.getElementById('tblDivWidth').value;
    outerBorder = `${ow}px solid ${oc}`; innerBorder = `${dw}px solid ${dc}`;
  }
  let h = `<table style="border-collapse:collapse;width:100%;margin:10px 0;border:${outerBorder}"><tbody>`;
  for (let r = 0; r < rows; r++) {
    h += '<tr>';
    for (let c = 0; c < cols; c++) {
      const key = `${r}_${c}`;
      const cs = TBL.cellStyles[key] || {};
      let bg = cs.fill || '#ffffff';
      if (cs.fillType === 'gradient' && cs.fill2) bg = `linear-gradient(${cs.gradDeg||135}deg,${cs.fill},${cs.fill2})`;
      else if (cs.fillType === 'none') bg = 'transparent';
      const br_css = `${cs.cornerTL||0}px ${cs.cornerTR||0}px ${cs.cornerBR||0}px ${cs.cornerBL||0}px`;
      const bdStyle = cs.borderStyle || 'none';
      const bd = bdStyle !== 'none' ? `${cs.borderWidth||1}px ${bdStyle} ${cs.borderColor||'#ccc'}` : innerBorder;
      h += `<td style="border:${bd};padding:6px 8px;min-width:40px;background:${bg};border-radius:${br_css};">&nbsp;</td>`;
    }
    h += '</tr>';
  }
  h += '</tbody></table><p></p>';
  restoreRange();
  document.execCommand('insertHTML', false, h);
  closeMdl('tableMdl');
  scheduleAutoSave();
}

/* ── Read existing table styling back into TBL state so the modal never
   resets settings that were already applied (fixes styling being lost on
   re-edit, and on reload from .scd / template link / Recents / Drive) ── */
function _tblParsePx(v) { const n = parseFloat(v); return isNaN(n) ? 0 : Math.round(n); }

function _readCellStyleFromDOM(cell, refBorder) {
  const cs = getComputedStyle(cell);
  const bw = _tblParsePx(cs.borderTopWidth);
  const bStyleRaw = cs.borderTopStyle;
  let borderStyle = (bw > 0 && bStyleRaw && bStyleRaw !== 'none') ? bStyleRaw : 'none';
  let borderColor = rgbToHex(cs.borderTopColor) || '#cccccc';
  let borderWidthOut = bw || 1;
  // If this cell's border just matches whatever the table's current border-mode
  // would already produce, it isn't a deliberate per-cell override — report
  // 'none' so re-applying the (possibly changed) border mode actually takes
  // effect instead of this stale reading re-stamping the old border forever.
  if (refBorder) {
    const sameStyle = borderStyle === (refBorder.style || 'solid');
    const sameColor = borderColor.toLowerCase() === (refBorder.color || '#cccccc').toLowerCase();
    const sameWidth = borderWidthOut === (refBorder.width || 1);
    if (borderStyle === 'none' && refBorder.style === 'none') {
      // both agree there's no border — not an override
    } else if (sameStyle && sameColor && sameWidth) {
      borderStyle = 'none';
    }
  }
  const cornerTL = _tblParsePx(cs.borderTopLeftRadius);
  const cornerTR = _tblParsePx(cs.borderTopRightRadius);
  const cornerBR = _tblParsePx(cs.borderBottomRightRadius);
  const cornerBL = _tblParsePx(cs.borderBottomLeftRadius);
  const inlineBg = (cell.style.background || '').trim();
  let fillType = 'solid', fill = '#ffffff', fill2 = '#ffffff', gradDeg = 135;
  if (/linear-gradient/i.test(inlineBg)) {
    fillType = 'gradient';
    const m = inlineBg.match(/linear-gradient\(\s*([\-\d.]+)deg\s*,\s*([^,]+),\s*([^)]+)\)/i);
    if (m) { gradDeg = +m[1] || 135; fill = rgbToHex(m[2].trim()) || m[2].trim(); fill2 = rgbToHex(m[3].trim()) || m[3].trim(); }
  } else if (inlineBg === 'transparent') {
    fillType = 'none'; fill = '';
  } else {
    const bg = cs.backgroundColor;
    if (!bg || bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent') { fillType = 'none'; fill = ''; }
    else { fillType = 'solid'; fill = rgbToHex(bg) || '#ffffff'; }
  }
  return { fillType, fill, fill2, gradDeg, borderStyle, borderColor, borderWidth: borderWidthOut, cornerTL, cornerTR, cornerBL, cornerBR };
}

/* Detect the closest matching border-mode chip from the table's current
   outer/inner borders, so the picker reflects what's really there.
   Uses the MOST COMMON border among all cells (not just the first one) —
   otherwise a single deliberately-customized cell throws off detection
   for the whole table. */
function _readTableBorderModeFromDOM(table) {
  const tcs = getComputedStyle(table);
  const outerW = _tblParsePx(tcs.borderTopWidth);
  const outerStyleNone = outerW === 0 || tcs.borderTopStyle === 'none';
  const outerColor = rgbToHex(tcs.borderTopColor) || '#cccccc';

  const cells = [...table.querySelectorAll('td,th')];
  const tally = new Map(); // "w|style|color" -> count
  cells.forEach(cell => {
    const ccs = getComputedStyle(cell);
    const w = _tblParsePx(ccs.borderTopWidth);
    const style = (w === 0 || ccs.borderTopStyle === 'none') ? 'none' : ccs.borderTopStyle;
    const color = style === 'none' ? '' : (rgbToHex(ccs.borderTopColor) || '#cccccc');
    const key = `${style === 'none' ? 0 : w}|${style}|${color}`;
    tally.set(key, (tally.get(key) || 0) + 1);
  });
  let bestKey = null, bestCount = -1;
  tally.forEach((count, key) => { if (count > bestCount) { bestCount = count; bestKey = key; } });
  let innerW = 0, innerStyleNone = true, innerColor = '#cccccc';
  if (bestKey) {
    const [wStr, style, color] = bestKey.split('|');
    innerStyleNone = style === 'none';
    innerW = innerStyleNone ? 0 : parseInt(wStr, 10);
    innerColor = innerStyleNone ? '#cccccc' : color;
  }

  const isDefaultOuter = !outerStyleNone && outerW === 1 && outerColor.toLowerCase() === '#cccccc';
  const isDefaultInner = !innerStyleNone && innerW === 1 && innerColor.toLowerCase() === '#cccccc';
  let mode = 'custom';
  if (outerStyleNone && innerStyleNone) mode = 'noborder';
  else if (isDefaultOuter && innerStyleNone) mode = 'nodivider';
  else if (isDefaultOuter && isDefaultInner) mode = 'default';
  return { mode, outerColor: outerStyleNone ? '#cccccc' : outerColor, outerWidth: outerStyleNone ? 1 : (outerW || 1),
           divColor: innerStyleNone ? '#cccccc' : innerColor, divWidth: innerStyleNone ? 1 : (innerW || 1) };
}

/* Edit table attributes — re-open modal against existing table */
function openEditTableAttrs() {
  hideCtxMenu();
  const table = S.ctxTable;
  if (!table) return;
  TBL.rows = table.querySelectorAll('tr').length;
  TBL.cols = (table.querySelector('tr')?.querySelectorAll('td,th').length) || 0;
  TBL.selCells = new Set(); TBL.cellStyles = {};

  // Read the table's current border mode first, so per-cell reads below can
  // tell a genuine per-cell override apart from just "inherits the table's
  // own border" (fixes border-mode changes never actually taking effect).
  const bm = _readTableBorderModeFromDOM(table);
  const refBorder = bm.mode === 'noborder' ? { style: 'none' } : { style: 'solid', color: bm.divColor, width: bm.divWidth };

  // Read every cell's current styling back into TBL so nothing gets reset
  const rows = [...table.querySelectorAll('tr')];
  rows.forEach((row, r) => {
    const cells = [...row.querySelectorAll('td,th')];
    cells.forEach((cell, c) => { TBL.cellStyles[`${r}_${c}`] = _readCellStyleFromDOM(cell, refBorder); });
  });

  document.getElementById('tblRowsVal').textContent = TBL.rows;
  document.getElementById('tblColsVal').textContent = TBL.cols;
  tblChipSelById('cellFillType','solid');
  tblChipSelById('cellBorderStyle','none');
  tblChipSelById('tblBorderMode', bm.mode);
  document.getElementById('tblOuterColor').value = bm.outerColor;
  document.getElementById('tblOuterWidth').value = bm.outerWidth;
  document.getElementById('tblDivColor').value = bm.divColor;
  document.getElementById('tblDivWidth').value = bm.divWidth;
  document.getElementById('tblBorderCustom').style.display = bm.mode === 'custom' ? 'block' : 'none';
  renderTblPreview();
  SCFlow.togglePreview('tableMdl', false);
  openMdl('tableMdl');
  // Override insert
  document.querySelector('#tableMdl .mbtn.primary').onclick = applyEditTableAttrs;
}

function applyEditTableAttrs() {
  const table = S.ctxTable;
  if (!table) { insertTable(); return; }
  const borderMode = document.querySelector('#tblBorderMode .sm-chip.active')?.dataset.v || 'default';
  let outerBorder = '1px solid #ccc', innerBorder = '1px solid #ccc';
  if (borderMode === 'noborder') { outerBorder = 'none'; innerBorder = 'none'; }
  else if (borderMode === 'nodivider') { outerBorder = '1px solid #ccc'; innerBorder = 'none'; }
  else if (borderMode === 'custom') {
    outerBorder = `${document.getElementById('tblOuterWidth').value}px solid ${document.getElementById('tblOuterColor').value}`;
    innerBorder = `${document.getElementById('tblDivWidth').value}px solid ${document.getElementById('tblDivColor').value}`;
  }
  table.style.border = outerBorder;
  const rows = [...table.querySelectorAll('tr')];
  rows.forEach((row, r) => {
    const cells = [...row.querySelectorAll('td,th')];
    cells.forEach((cell, c) => {
      // Every cell has an entry now (populated from the DOM when the modal
      // opened), but fall back to the cell's own current style rather than
      // a hard reset if one is ever missing.
      const cs = TBL.cellStyles[`${r}_${c}`] || _readCellStyleFromDOM(cell);
      let bg = cs.fill || '';
      if (cs.fillType === 'gradient' && cs.fill2) bg = `linear-gradient(${cs.gradDeg||135}deg,${cs.fill},${cs.fill2})`;
      else if (cs.fillType === 'none') bg = 'transparent';
      if (bg) cell.style.background = bg;
      const bdStyle = cs.borderStyle || 'none';
      cell.style.border = bdStyle !== 'none' ? `${cs.borderWidth||1}px ${bdStyle} ${cs.borderColor||'#ccc'}` : innerBorder;
      cell.style.borderRadius = `${cs.cornerTL||0}px ${cs.cornerTR||0}px ${cs.cornerBR||0}px ${cs.cornerBL||0}px`;
    });
  });
  closeMdl('tableMdl');
  document.querySelector('#tableMdl .mbtn.primary').onclick = insertTable;
  scheduleAutoSave();
}

/* ═══════════════════════════════════════════════════════
   TABLE CONTEXT ACTIONS
═══════════════════════════════════════════════════════ */
function hideCtxMenu() { const t=document.getElementById('tableCtxMenu'); t.style.display='none'; t.classList.remove('bottom-sheet'); hideMobileSheetBackdrop(); }

function tableAction(action) {
  hideCtxMenu();
  const table = S.ctxTable, cell = S.ctxCell;
  if (!table || !cell) return;
  const row = cell.closest('tr');
  const tbody = table.querySelector('tbody') || table;
  const rows = [...tbody.querySelectorAll('tr')];
  const rowIdx = rows.indexOf(row);
  const cells = [...row.querySelectorAll('td,th')];
  const colIdx = cells.indexOf(cell);
  const numCols = rows[0] ? rows[0].querySelectorAll('td,th').length : 1;

  const makeCell = (tag='td') => {
    const c = document.createElement(tag);
    c.style.cssText = 'border:1px solid #ccc;padding:6px 8px;min-width:40px';
    c.innerHTML = '&nbsp;'; return c;
  };
  const makeRow = cols => {
    const tr = document.createElement('tr');
    for (let i = 0; i < cols; i++) tr.appendChild(makeCell());
    return tr;
  };

  switch (action) {
    case 'addRowAbove': tbody.insertBefore(makeRow(numCols), row); break;
    case 'addRowBelow': row.after(makeRow(numCols)); break;
    case 'addColLeft':
      rows.forEach((r, ri) => { const cs = [...r.querySelectorAll('td,th')]; r.insertBefore(makeCell(ri===0?cs[0].tagName.toLowerCase():'td'), cs[colIdx]||null); });
      break;
    case 'addColRight':
      rows.forEach((r, ri) => { const cs = [...r.querySelectorAll('td,th')]; const ref = cs[colIdx]; if(ref) ref.after(makeCell(ri===0?ref.tagName.toLowerCase():'td')); else r.appendChild(makeCell('td')); });
      break;
    case 'deleteRow': if (rows.length > 1) row.remove(); else showToast('Cannot delete the only row', 'error'); break;
    case 'deleteCol': if (numCols > 1) { rows.forEach(r => { const cs=[...r.querySelectorAll('td,th')]; if(cs[colIdx]) cs[colIdx].remove(); }); } else showToast('Cannot delete the only column','error'); break;
    case 'deleteTable': table.remove(); break;
  }
  checkContent();
}

/* ═══════════════════════════════════════════════════════
   LINK — split-panel modal
═══════════════════════════════════════════════════════ */
let _customLinkPresets = null, _linkEditTarget = null;

async function loadCustomLinkPresets() {
  if (_customLinkPresets) return _customLinkPresets;
  try {
    const r = await fetch('data/json/customlinks.json');
    _customLinkPresets = await r.json();
  } catch(e) {
    _customLinkPresets = [];
  }
  return _customLinkPresets;
}

function openLinkModal() {
  saveRange();
  _linkEditTarget = null;
  const sel = window.getSelection();
  document.getElementById('linkText').value = sel ? sel.toString() : '';
  document.getElementById('linkUrl').value = '';
  document.getElementById('lnkColor').value = '#1976d2';
  lnkChipSelById('lnkUnderline', 'underline');
  switchLinkType('link');
  switchLinkDestType('url');
  updateLinkDestVisibility();
  updateLinkPreview();
  loadCustomLinkPresets().then(() => { if (document.getElementById('lnkTypeButton').classList.contains('active')) renderBtnPresets(); });
  SCFlow.togglePreview('linkMdl', false); openMdl('linkMdl');}

/* Only offer the "Definitive Word" destination when the display text is a
   single word — this is a per-word dictionary link, not a general link. */
function updateLinkDestVisibility() {
  const txt = document.getElementById('linkText').value;
  const wrap = document.getElementById('linkDestWrap');
  if (!wrap) return;
  const show = _selectionIsSingleWord(txt);
  wrap.style.display = show ? 'block' : 'none';
  if (!show) { switchLinkDestType('url'); return; }
  const isDefw = document.querySelector('#lnkDestType .sm-chip[data-v="defw"]')?.classList.contains('active');
  if (isDefw) {
    const hint = document.getElementById('lnkDefwHint');
    if (hint) hint.textContent = 'Opens: ' + _defwUrlPreview();
  }
}

/* Toggle between a plain URL destination and a "Definitive Word" dictionary
   link (mahi902.github.io/Oryn/misc/defw.html#l|d + word). Definitive
   Word links always bypass Redirection Preview and open directly — this
   also works inside exported PDFs since it's a normal <a href>. */
function switchLinkDestType(type) {
  const group = document.getElementById('lnkDestType');
  if (group) group.querySelectorAll('.sm-chip').forEach(b => b.classList.toggle('active', b.dataset.v === type));
  const urlWrap = document.getElementById('linkUrlWrap');
  const hint = document.getElementById('lnkDefwHint');
  const redirToggle = document.getElementById('redirPreviewToggle');
  const redirNote = document.getElementById('redirPreviewNote');
  const isDefw = type === 'defw';
  if (urlWrap) urlWrap.style.display = isDefw ? 'none' : '';
  if (redirToggle) {
    redirToggle.disabled = isDefw;
    redirToggle.parentElement.style.opacity = isDefw ? '.45' : '1';
  }
  if (redirNote) redirNote.textContent = isDefw
    ? 'Not used for Definitive Word links — they always open directly'
    : 'Show a preview page before opening';
  if (hint) {
    hint.style.display = isDefw ? 'block' : 'none';
    if (isDefw) hint.textContent = 'Opens: ' + _defwUrlPreview();
  }
}

function _defwUrlPreview() {
  const txt = (document.getElementById('linkText').value || '').trim();
  return _buildDefwUrl(txt);
}

function _buildDefwUrl(word) {
  const theme = document.body.classList.contains('dark') ? 'd' : 'l';
  return 'https://mahi902.github.io/Oryn/misc/defw.html#' + theme + encodeURIComponent(word.trim());
}

function switchLinkType(type) {
  document.getElementById('lnkTypeLink').classList.toggle('active', type === 'link');
  document.getElementById('lnkTypeButton').classList.toggle('active', type === 'button');
  document.getElementById('lnkStylePanel').style.display = type === 'link' ? 'block' : 'none';
  document.getElementById('lnkBtnPanel').style.display = type === 'button' ? 'block' : 'none';
  if (type === 'button') {
    loadCustomLinkPresets().then(() => renderBtnPresets());
  }
  updateLinkPreview();
}

function lnkChipSel(btn, groupId) {
  document.getElementById(groupId).querySelectorAll('.sm-chip').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
}
function lnkChipSelById(groupId, val) {
  document.getElementById(groupId).querySelectorAll('.sm-chip').forEach(b => b.classList.toggle('active', b.dataset.v === val));
}

function updateLinkPreview() {
  const txt = document.getElementById('linkText').value || 'Link Text';
  const color = document.getElementById('lnkColor').value;
  const underline = document.querySelector('#lnkUnderline .sm-chip.active')?.dataset.v || 'underline';
  const isBtn = document.getElementById('lnkTypeButton').classList.contains('active');
  const selPreset = document.querySelector('#btnPresetList .btn-preset-item.selected');
  const box = document.getElementById('linkPreviewBox');
  if (isBtn && selPreset) {
    const style = selPreset.dataset.style || '';
    box.innerHTML = `<a href="#" style="${style}" onclick="return false;">${txt}</a>`;
  } else {
    const td = underline === 'underline' ? 'underline' : 'none';
    box.innerHTML = `<a href="#" style="color:${color};text-decoration:${td};" onclick="return false;">${txt}</a>`;
  }
}

function renderBtnPresets(filter = '') {
  const list = document.getElementById('btnPresetList');
  const presets = _customLinkPresets || [];
  const f = filter.toLowerCase();
  const filtered = f ? presets.filter(p => p.name.toLowerCase().includes(f)) : presets;
  // Remove any previously rendered regular preset items (keep special buttons)
  list.querySelectorAll('.btn-preset-item:not(#specialBtnEdit):not(#specialBtnView)').forEach(el => el.remove());
  // Hide/show special buttons based on filter
  const showSpecial = !f || 'edit'.includes(f) || 'view'.includes(f) || 'template'.includes(f) || 'viewing'.includes(f);
  const se = document.getElementById('specialBtnEdit');
  const sv = document.getElementById('specialBtnView');
  if (se) se.style.display = showSpecial ? '' : 'none';
  if (sv) sv.style.display = showSpecial ? '' : 'none';
  filtered.forEach(p => {
    const div = document.createElement('div');
    div.className = 'btn-preset-item';
    div.dataset.id = p.id;
    div.dataset.style = p.style;
    div.onclick = () => selectBtnPreset(div);
    div.innerHTML = `<div class="btn-preset-demo"><a href="#" style="${p.style}" onclick="return false;">${document.getElementById('linkText').value || 'Button'}</a></div><div class="btn-preset-name">${p.name}</div>`;
    list.appendChild(div);
  });
}

function filterBtnPresets() {
  renderBtnPresets(document.getElementById('btnPresetSearch').value);
}

function selectBtnPreset(item) {
  document.querySelectorAll('.btn-preset-item').forEach(i => i.classList.remove('selected'));
  item.classList.add('selected');
  updateLinkPreview();
}

function _normalizeUrl(u) {
  if (!u) return u;
  if (/^(https?|ftp|mailto|tel):\/\//i.test(u)) return u;
  if (u.startsWith('//')) return 'https:' + u;
  return 'https://' + u;
}

function insertLink() {
  const txt = document.getElementById('linkText').value.trim();
  const isDefw = document.querySelector('#lnkDestType .sm-chip[data-v="defw"]')?.classList.contains('active') && document.getElementById('linkDestWrap').style.display !== 'none';
  const url = isDefw ? _buildDefwUrl(txt) : _normalizeUrl(document.getElementById('linkUrl').value.trim());
  if (!txt || !url) return showToast('Fill in both fields', 'error');
  restoreRange();
  const isBtn = document.getElementById('lnkTypeButton').classList.contains('active');
  const noRedirAttr = isDefw ? ' data-no-redir="true"' : '';
  let html;
  if (isBtn) {
    const selPreset = document.querySelector('#btnPresetList .btn-preset-item.selected');
    const btnStyle = selPreset ? selPreset.dataset.style : 'background:#1976d2;color:#fff;padding:8px 20px;border-radius:6px;border:none;font-weight:600;font-size:14px;text-decoration:none;display:inline-block;cursor:pointer;font-family:inherit;';
    html = `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer"${noRedirAttr} style="${btnStyle}">${esc(txt)}</a>`;
  } else {
    const color = document.getElementById('lnkColor').value;
    const underline = document.querySelector('#lnkUnderline .sm-chip.active')?.dataset.v || 'underline';
    const td = underline === 'underline' ? 'underline' : 'none';
    html = `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer"${noRedirAttr} style="color:${color};text-decoration:${td};">${esc(txt)}</a>`;
  }
  document.execCommand('insertHTML', false, html);
  closeMdl('linkMdl');
  scheduleAutoSave();
}

/* ── Special button design definitions ─────────────────────────────── */
const SPECIAL_BTN_DESIGNS = [
  { id: 'filled',   label: 'Filled',        style: 'background:#1a1a1a;color:#fff;padding:9px 22px;border-radius:6px;border:none;font-weight:600;font-size:14px;text-decoration:none;display:inline-block;cursor:pointer;font-family:inherit;letter-spacing:.2px;' },
  { id: 'outline',  label: 'Outline',       style: 'background:transparent;color:#1a1a1a;padding:8px 22px;border-radius:6px;border:2px solid #1a1a1a;font-weight:600;font-size:14px;text-decoration:none;display:inline-block;cursor:pointer;font-family:inherit;letter-spacing:.2px;' },
  { id: 'pill',     label: 'Pill',          style: 'background:#1a1a1a;color:#fff;padding:9px 26px;border-radius:999px;border:none;font-weight:600;font-size:14px;text-decoration:none;display:inline-block;cursor:pointer;font-family:inherit;letter-spacing:.2px;' },
  { id: 'ghost',    label: 'Ghost',         style: 'background:transparent;color:#555;padding:8px 22px;border-radius:6px;border:1.5px solid #ccc;font-weight:500;font-size:14px;text-decoration:none;display:inline-block;cursor:pointer;font-family:inherit;' },
  { id: 'underline',label: 'Text Link',     style: 'background:transparent;color:#1a1a1a;padding:0;border:none;font-weight:600;font-size:14px;text-decoration:underline;display:inline-block;cursor:pointer;font-family:inherit;' },
  { id: 'subtle',   label: 'Subtle Fill',   style: 'background:#f0f0f0;color:#1a1a1a;padding:9px 22px;border-radius:6px;border:none;font-weight:600;font-size:14px;text-decoration:none;display:inline-block;cursor:pointer;font-family:inherit;' },
];

let _specialBtnPending = null; // 'edit' | 'view' | null
let _specialBtnDesignId = 'filled';

function openSpecialBtnPicker(type) {
  _specialBtnPending = type;
  _specialBtnDesignId = 'filled';

  // show picker (the preview stays visible)
  const picker = document.getElementById('specialBtnPicker');
  picker.style.display = '';
  document.getElementById('specialBtnPickerLabel').textContent =
    type === 'edit' ? 'Choose a design — Edit Button' : 'Choose a design — View Button';

  renderSpecialBtnDesigns();
  picker.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function renderSpecialBtnDesigns() {
  const txt = _specialBtnPending === 'edit'
    ? (document.getElementById('specialEditText').value.trim() || 'Edit')
    : (document.getElementById('specialViewText').value.trim() || 'View');

  const container = document.getElementById('specialBtnDesigns');
  container.innerHTML = '';
  SPECIAL_BTN_DESIGNS.forEach(d => {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'padding:10px 12px;border-radius:8px;border:1.5px solid transparent;cursor:pointer;text-align:center;transition:border-color .15s,background .15s;';
    wrap.dataset.id = d.id;
    if (d.id === _specialBtnDesignId) {
      wrap.style.borderColor = 'var(--ui-link)';
      wrap.style.background = 'hsl(calc(var(--sc-h,210) + 0) calc(79% * var(--sc-s,1)) 46% / .06)';
    }
    wrap.innerHTML = `<a href="#" style="${d.style}" onclick="return false;">${esc(txt)}</a>
      <div style="font-size:10px;color:#999;margin-top:6px;letter-spacing:.3px;text-transform:uppercase;">${d.label}</div>`;
    wrap.onclick = () => {
      _specialBtnDesignId = d.id;
      renderSpecialBtnDesigns();
    };
    container.appendChild(wrap);
  });
}

function closeSpecialBtnPicker() {
  _specialBtnPending = null;
  document.getElementById('specialBtnPicker').style.display = 'none';
}

function confirmInsertSpecialBtn() {
  if (!_specialBtnPending) return;
  const type = _specialBtnPending;
  const design = SPECIAL_BTN_DESIGNS.find(d => d.id === _specialBtnDesignId) || SPECIAL_BTN_DESIGNS[0];

  const txt = (type === 'edit'
    ? document.getElementById('specialEditText').value.trim()
    : document.getElementById('specialViewText').value.trim()
  ) || (type === 'edit' ? 'Edit' : 'View');

  const links = getTemplateLinks();
  const url = type === 'edit' ? links.edit : links.view;

  restoreRange();
  const html = `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" style="${design.style}">${esc(txt)}</a>`;
  document.execCommand('insertHTML', false, html);

  closeSpecialBtnPicker();
  closeMdl('linkMdl');
  scheduleAutoSave();
}

function insertSpecialBtn(type) {
  openSpecialBtnPicker(type);
}

/* Edit Attributes for existing links */
function openEditLinkAttrs() {
  hideTextPopup();
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const anchor = sel.anchorNode?.parentElement?.closest('a') || sel.getRangeAt(0).startContainer?.parentElement?.closest('a');
  if (!anchor) return;
  _linkEditTarget = anchor;
  saveRange();
  document.getElementById('linkText').value = anchor.textContent || '';
  document.getElementById('linkUrl').value = anchor.getAttribute('href') || '';
  // Detect link vs button style
  const isBtn = anchor.style.padding || anchor.style.background;
  if (isBtn) {
    switchLinkType('button');
    loadCustomLinkPresets().then(() => renderBtnPresets());
  } else {
    switchLinkType('link');
    const color = rgbToHex(anchor.style.color) || '#1976d2';
    document.getElementById('lnkColor').value = color;
    const td = anchor.style.textDecoration;
    lnkChipSelById('lnkUnderline', td === 'none' ? 'none' : 'underline');
  }
  updateLinkDestVisibility();
  const wasDefw = anchor.dataset.noRedir === 'true' && (anchor.getAttribute('href') || '').includes('/Oryn/misc/defw.html#');
  if (wasDefw) switchLinkDestType('defw'); else switchLinkDestType('url');
  updateLinkPreview();
  SCFlow.togglePreview('linkMdl', false); openMdl('linkMdl');
  document.getElementById('lnkPrimaryBtn').onclick = applyEditLinkAttrs;
}

function applyEditLinkAttrs() {
  const anchor = _linkEditTarget;
  if (!anchor) { insertLink(); return; }
  const txt = document.getElementById('linkText').value.trim();
  const isDefw = document.querySelector('#lnkDestType .sm-chip[data-v="defw"]')?.classList.contains('active') && document.getElementById('linkDestWrap').style.display !== 'none';
  const url = isDefw ? _buildDefwUrl(txt) : document.getElementById('linkUrl').value.trim();
  if (!txt || !url) { showToast('Fill in both fields', 'error'); return; }
  anchor.textContent = txt;
  anchor.href = url;
  if (isDefw) anchor.setAttribute('data-no-redir', 'true'); else anchor.removeAttribute('data-no-redir');
  const isBtn = document.getElementById('lnkTypeButton').classList.contains('active');
  if (isBtn) {
    const selPreset = document.querySelector('#btnPresetList .btn-preset-item.selected');
    if (selPreset) anchor.style.cssText = selPreset.dataset.style;
  } else {
    const color = document.getElementById('lnkColor').value;
    const underline = document.querySelector('#lnkUnderline .sm-chip.active')?.dataset.v || 'underline';
    anchor.style.cssText = `color:${color};text-decoration:${underline === 'underline' ? 'underline' : 'none'};`;
  }
  closeMdl('linkMdl');
  _linkEditTarget = null;
  document.getElementById('lnkPrimaryBtn').onclick = insertLink;
  scheduleAutoSave();
}

/* Show/hide Edit Link button in text popup based on whether selection is inside an <a> */function checkTextPopupForLink() {
  const sel = window.getSelection();
  const btn = document.getElementById('tpEditLinkBtn');
  if (!sel || !sel.rangeCount || !btn) return;
  const node = sel.anchorNode;
  const anchor = node?.parentElement?.closest('a');
  btn.style.display = anchor ? 'inline-flex' : 'none';
}

/* Single-word selection → offer a quick "Insert Link" shortcut on small screens */
function _selectionIsSingleWord(text) {
  const t = (text || '').trim();
  if (!t) return false;
  if (/\s/.test(t)) return false;
  return /[A-Za-z0-9\u0980-\u09FF]/.test(t);
}

function checkTextPopupSingleWord() {
  const sel = window.getSelection();
  const btn = document.getElementById('tpWordLinkBtn');
  if (!sel || !sel.rangeCount || !btn) return;
  const node = sel.anchorNode;
  const inAnchor = node?.parentElement?.closest('a');
  const isSmall = window.innerWidth <= 768;
  const single = _selectionIsSingleWord(sel.toString());
  btn.style.display = (isSmall && single && !inAnchor) ? 'inline-flex' : 'none';
}

function openLinkModalFromWordPopup() {
  hideTextPopup();
  openLinkModal();
}

/* ═══════════════════════════════════════════════════════
   PASTE
═══════════════════════════════════════════════════════ */
function onPaste(e) {
  const items = e.clipboardData && e.clipboardData.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      e.preventDefault();
      const r = new FileReader();
      r.onload = ev => insertAtCursor(makeImg(ev.target.result));
      r.readAsDataURL(item.getAsFile());
      return;
    }
  }
}

/* ═══════════════════════════════════════════════════════
   CURSOR
═══════════════════════════════════════════════════════ */
function saveRange() {
  const sel = window.getSelection();
  S.lastRange = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
}
function restoreRange() {
  if (!S.lastRange) return;
  const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(S.lastRange);
}
function insertAtCursor(node) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const r = sel.getRangeAt(0); r.insertNode(node); r.setStartAfter(node); r.collapse(true);
  sel.removeAllRanges(); sel.addRange(r);
}

/* ═══════════════════════════════════════════════════════
   SIDEBAR
═══════════════════════════════════════════════════════ */
function toggleSidebar() {
  const sb = document.getElementById('sidebar'), exp = document.getElementById('expandBtn');
  sb.classList.toggle('collapsed');
  exp.style.display = sb.classList.contains('collapsed') ? 'block' : 'none';
}
function toggleWatermarkExpand() {
  const dd = document.getElementById('wmDropdown');
  const ch = document.getElementById('wmChevron');
  const isOpen = dd.classList.contains('open');
  dd.classList.toggle('open', !isOpen);
  ch.classList.toggle('open', !isOpen);
}

function toggleLineSpacingExpand() {
  const dd = document.getElementById('lsDropdown');
  const ch = document.getElementById('lsChevron');
  const isOpen = dd.classList.contains('open');
  dd.classList.toggle('open', !isOpen);
  ch.classList.toggle('open', !isOpen);
}

function toggleBgExpand() {
  const dd = document.getElementById('bgDropdown');
  const ch = document.getElementById('bgChevron');
  const isOpen = dd.classList.contains('open');
  dd.classList.toggle('open', !isOpen);
  ch.classList.toggle('open', !isOpen);
}

function togglePageNumberingExpand() {
  const dd = document.getElementById('pnDropdown');
  const ch = document.getElementById('pnChevron');
  const isOpen = dd.classList.contains('open');
  dd.classList.toggle('open', !isOpen);
  ch.classList.toggle('open', !isOpen);
}

function toggleTemplateExpand() {
  const dd = document.getElementById('tmplDropdown');
  const ch = document.getElementById('tmplChevron');
  const isOpen = dd.classList.contains('open');
  dd.classList.toggle('open', !isOpen);
  ch.classList.toggle('open', !isOpen);
}

function updateWatermark() {
  const text = document.getElementById('watermarkText').value;
  const sizeEl = document.getElementById('wmFontSize');
  if (text === 'test16092026' && sizeEl && sizeEl.value === '67') {
    document.getElementById('watermarkText').value = '';
    sizeEl.value = '72';
    scForceUpdate();
    return;
  }
  if (text === 'test11062026' && sizeEl && sizeEl.value === '67') {
    document.getElementById('watermarkText').value = '';
    sizeEl.value = '72';
    openRecentsScreen();
    return;
  }
  if (text === 'test24092026' && sizeEl && sizeEl.value === '67') {
    document.getElementById('watermarkText').value = '';
    sizeEl.value = '72';
    try { localStorage.setItem('scSentModelCtl', '1'); } catch (e) {}
    spApplyModelCtl();
    showToast('Sentence Prediction model controls enabled', 'success');
    return;
  }
  if (text === 'test25082026' && sizeEl && sizeEl.value === '67') {
    document.getElementById('watermarkText').value = '';
    sizeEl.value = '72';
    openCollabLandingScreen(true);
    return;
  }
  const color = document.getElementById('wmColor') ? document.getElementById('wmColor').value : '#000000';
  const opacity = 0.07;
  const size = document.getElementById('wmFontSize') ? document.getElementById('wmFontSize').value : '72';
  const pos = document.getElementById('wmPosition') ? document.getElementById('wmPosition').value : 'center';
  const bold = document.getElementById('wmBold') ? document.getElementById('wmBold').checked : false;
  const font = document.getElementById('wmFont') ? document.getElementById('wmFont').value : '';

  // Parse color to rgba
  const r = parseInt(color.slice(1,3),16), g = parseInt(color.slice(3,5),16), b = parseInt(color.slice(5,7),16);
  const rgba = `rgba(${r},${g},${b},${opacity})`;

  document.querySelectorAll('.watermark').forEach(w => {
    w.textContent = text;
    w.style.fontSize = size + 'px';    w.style.color = rgba;    w.style.fontWeight = bold ? '700' : '400';
    w.style.fontFamily = font || '';
    // Position logic
    w.style.top = ''; w.style.left = ''; w.style.bottom = ''; w.style.right = '';
    w.style.transform = '';
    if (pos === 'center') {
      w.style.top = '50%'; w.style.left = '50%';
      w.style.transform = 'translate(-50%,-50%) rotate(-45deg)';
    } else {
      const [vert, horiz] = pos.split('-');
      w.style.transform = 'none';
      if (vert === 'top') w.style.top = '40px'; else w.style.bottom = '40px';
      if (horiz === 'left') w.style.left = '40px';
      else if (horiz === 'right') w.style.right = '40px';
      else { w.style.left = '50%'; w.style.transform = 'translateX(-50%)'; }
    }
  });

  // Keep the watermark font list in sync (uploaded + online + document fonts)
  wmPopulateFonts();
}
/* v152 — watermark font list: uploaded, online (Google) and document fonts; saved font is always restorable */
function wmEnsureFontOption(name) {
  const sel = document.getElementById('wmFont');
  if (!sel || !name || name === 'Default') return;
  if ([...sel.options].some(o => o.value === name)) return;
  const opt = document.createElement('option');
  opt.value = name; opt.textContent = name;
  sel.appendChild(opt);
}
function wmPopulateFonts() {
  const sel = document.getElementById('wmFont');
  if (!sel) return;
  const keep = sel.value;
  const names = new Set();
  try { Object.keys(S.fonts || {}).forEach(n => names.add(n)); } catch (e) {}
  try { (_fcLoadedOnlineFonts || []).forEach(u => { const n = extractFontNameFromUrl(u); if (n) names.add(n); }); } catch (e) {}
  try { (_fcPinnedFonts || []).forEach(u => { const n = extractFontNameFromUrl(u); if (n) names.add(n); }); } catch (e) {}
  try { document.querySelectorAll('link[id^="online-font-"], style[data-efont]').forEach(el => {
    const raw = el.dataset && el.dataset.efont ? el.dataset.efont : (el.id || '').replace(/^online-font-/, '').replace(/_/g, ' ');
    if (raw) names.add(raw);
  }); } catch (e) {}
  try { _scCollectDocumentFontNames().forEach(n => names.add(n)); } catch (e) {}
  const have = new Set([...sel.options].map(o => o.value.toLowerCase()));
  [...names].sort((a, b) => a.localeCompare(b)).forEach(n => {
    if (have.has(n.toLowerCase())) return;
    const opt = document.createElement('option');
    opt.value = n; opt.textContent = n; sel.appendChild(opt); have.add(n.toLowerCase());
  });
  if (keep && sel.value !== keep) sel.value = keep;
}
function updateLineSpacing(v) { document.querySelectorAll('#editorArea .page-content').forEach(p => p.style.lineHeight = v); }
function toggleGradientUI(t) { document.getElementById('gradientControls').classList.toggle('active', t === 'gradient'); updateBackground(); }
function updateBackground() {
  const type = document.getElementById('bgType').value, c1 = document.getElementById('bgColor').value;
  document.querySelectorAll('#editorArea .page').forEach(pg => {
    pg.style.background = type === 'gradient'
      ? `linear-gradient(${document.getElementById('gradientAngle').value}deg,${c1},${document.getElementById('bgColor2').value})`
      : c1;
  });
}
function updateMargins(v) { const r = _updateMarginsCore(v); if (_mgReady) mgAfterMargins(); return r; }
function _updateMarginsCore(v) {
  const vn = parseFloat(v);
  document.querySelectorAll('#editorArea .page').forEach(p => p.style.padding = vn + 'cm');
  // Sync individual margin inputs
  ['marginTop','marginBottom','marginLeft','marginRight'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = v;
  });
  renderPageNumbers();
}

function updateIndividualMargins() { const r = _updateIndividualMarginsCore.apply(this, arguments); if (_mgReady) mgAfterMargins(); return r; }
function _updateIndividualMarginsCore() {
  const t = parseFloat(document.getElementById('marginTop').value)||2;
  const b = parseFloat(document.getElementById('marginBottom').value)||2;
  const l = parseFloat(document.getElementById('marginLeft').value)||2;
  const r = parseFloat(document.getElementById('marginRight').value)||2;
  document.querySelectorAll('#editorArea .page').forEach(p => {
    p.style.padding = `${t}cm ${r}cm ${b}cm ${l}cm`;
  });
  // Update the "all sides" input to show average or blank
  const avg = (t+b+l+r)/4;
  document.getElementById('pageMargin').value = +avg.toFixed(2);
  renderPageNumbers();
}

function toggleMarginsExpand() {
  const dd = document.getElementById('marginsDropdown');
  const ch = document.getElementById('marginsChevron');
  const open = dd.classList.contains('open');
  dd.classList.toggle('open', !open);
  ch.classList.toggle('open', !open);
}

function updateWordSpacing(v) {
  document.querySelectorAll('#editorArea .page-content').forEach(p => p.style.wordSpacing = v + 'px');
}

function toggleWordCountExpand() {
  const dd = document.getElementById('wcDropdown');
  const ch = document.getElementById('wcChevron');
  const open = dd.classList.contains('open');
  dd.classList.toggle('open', !open);
  ch.classList.toggle('open', !open);
  if (!open) updateWordCountDetailed();
}

function updateWordCountDetailed() {
  const allText = [...document.querySelectorAll('#editorArea .page-content')].map(p => p.textContent).join(' ');
  const rawText = allText;
  const words = rawText.trim().split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const chars = rawText.replace(/\s/g,'').length;
  const charsSpaces = rawText.length;
  const sentences = rawText.split(/[.!?]+/).filter(s => s.trim().length > 2).length;
  const paragraphs = [...document.querySelectorAll('#editorArea .page-content')].reduce((acc, p) => {
    return acc + [...p.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6')].filter(el => el.textContent.trim()).length;
  }, 0) || Math.max(1, rawText.split(/\n{2,}/).filter(Boolean).length);
  const readMin = Math.max(1, Math.round(wordCount / 200));

  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setVal('wcs-chars', chars.toLocaleString());
  setVal('wcs-charsp', charsSpaces.toLocaleString());
  setVal('wcs-sentences', sentences.toLocaleString());
  setVal('wcs-paragraphs', paragraphs.toLocaleString());
  setVal('wcs-readtime', `~${readMin} min`);

  // Word frequency
  const wordFreq = {};
  words.forEach(w => { const wl = w.toLowerCase().replace(/[^a-z]/g,''); if (wl.length > 2) wordFreq[wl] = (wordFreq[wl]||0)+1; });
  const topWords = Object.entries(wordFreq).sort((a,b)=>b[1]-a[1]).slice(0,8);
  const wfEl = document.getElementById('wcs-wordfreq');
  if (wfEl) wfEl.innerHTML = topWords.length ? topWords.map(([w,c])=>`<span class="wc-pill"><b>${w}</b><em>${c}</em></span>`).join('') : '<span class="wc-empty">No data</span>';

  // Letter frequency
  const letterFreq = {};
  rawText.toLowerCase().split('').forEach(c => { if (/[a-z]/.test(c)) letterFreq[c] = (letterFreq[c]||0)+1; });
  const topLetters = Object.entries(letterFreq).sort((a,b)=>b[1]-a[1]).slice(0,10);
  const lfEl = document.getElementById('wcs-letterfreq');
  if (lfEl) lfEl.innerHTML = topLetters.length ? topLetters.map(([l,c])=>`<span class="wc-pill"><b>${l}</b><em>${c}</em></span>`).join('') : '<span class="wc-empty">No data</span>';
}

/* ═══════════════════════════════════════════════════════
   PAGE NUMBERING
═══════════════════════════════════════════════════════ */
function togglePageNumbering(enabled) {
  PN.enabled = enabled;
  document.getElementById('pnOptions').classList.toggle('active', enabled);  renderPageNumbers();
}

function setPnPos(btn) {
  document.querySelectorAll('.pn-pos-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  PN.position = btn.dataset.pos;
  renderPageNumbers();
}

function togglePnFmt(btn) {
  btn.classList.toggle('active');
  const fmt = btn.dataset.fmt;
  if (PN.formats.has(fmt)) PN.formats.delete(fmt);
  else PN.formats.add(fmt);
  renderPageNumbers();
}

function parsePnPages(str, total) {
  if (!str || !str.trim()) return Array.from({length: total}, (_, i) => i + 1);
  const pages = new Set();
  str.split(',').forEach(part => {
    part = part.trim();
    if (part.includes('-')) {
      const [a, b] = part.split('-').map(Number);
      for (let i = a; i <= Math.min(b, total); i++) if (i >= 1) pages.add(i);
    } else {
      const n = parseInt(part);
      if (!isNaN(n) && n >= 1 && n <= total) pages.add(n);
    }
  });
  return [...pages].sort((a,b) => a-b);
}

function renderPageNumbers() { const r = _renderPageNumbersCore.apply(this, arguments); if (SCHooks.onPageNumbers) SCHooks.onPageNumbers(); return r; }
function _renderPageNumbersCore() {
  document.querySelectorAll('#editorArea .page-num-stamp').forEach(s => s.remove());
  if (!PN.enabled) return;

  // Use DOM order (visual order), not page IDs — so numbering is always 1,2,3...
  const allPages = [...document.querySelectorAll('#editorArea .page')];
  const total = allPages.length;
  const pagesFilter = document.getElementById('pnPages').value;
  const startNum = parseInt(document.getElementById('pnStart').value) || 1;
  const pos = PN.position;
  const size = document.getElementById('pnSize').value;
  const color = document.getElementById('pnColor').value;
  const highlight = document.getElementById('pnHighlight').value;
  const margin = parseFloat(document.getElementById('pageMargin').value || 2);
  const marginPx = margin * 37.8;

  // Parse filter against visual indices 1..N
  const activeSet = parsePnPages(pagesFilter, total);
  const activeVisual = new Set(activeSet);

  allPages.forEach((pageEl, visualIdx) => {
    const visualNum = visualIdx + 1; // 1-based visual position
    if (!activeVisual.has(visualNum)) return;
    const num = startNum + (activeSet.indexOf(visualNum));

    const stamp = document.createElement('div');
    stamp.className = 'page-num-stamp';

    let text = String(num);
    if (PN.formats.has('bold'))      text = '<b>' + text + '</b>';
    if (PN.formats.has('italic'))    text = '<i>' + text + '</i>';
    if (PN.formats.has('underline')) text = '<u>' + text + '</u>';
    if (PN.formats.has('strike'))    text = '<s>' + text + '</s>';

    stamp.innerHTML = text;
    stamp.style.fontSize = size + 'pt';
    stamp.style.color = (String(color).toLowerCase()==='#888888') ? '' : color;
    stamp.style.backgroundColor = highlight;

    const [vert, horiz] = pos.split('-');
    if (vert === 'top')    stamp.style.top    = '6px';
    else                   stamp.style.bottom = '6px';
    if (horiz === 'left')        stamp.style.left      = marginPx + 'px';
    else if (horiz === 'center') { stamp.style.left = '50%'; stamp.style.transform = 'translateX(-50%)'; }
    else                         stamp.style.right     = marginPx + 'px';

    pageEl.appendChild(stamp);
  });
}

/* ═══════════════════════════════════════════════════════
   HEADER / FOOTER
═══════════════════════════════════════════════════════ */
let _hfTarget = null; // 'header' or 'footer'
let _hfPageNum = null;

function openHeaderModal(applyAll) {
  _hfTarget = 'header';
  const pageNum = getCurrentPageNum();
  _hfPageNum = pageNum;
  const el = getPageHeaderByIndex(pageNum);
  document.getElementById('headerEditable').innerHTML = el ? el.innerHTML : '';
  openMdl('headerMdl');
}

function openFooterModal(applyAll) {
  _hfTarget = 'footer';
  const pageNum = getCurrentPageNum();
  _hfPageNum = pageNum;
  const el = getPageFooterByIndex(pageNum);
  document.getElementById('footerEditable').innerHTML = el ? el.innerHTML : '';
  openMdl('footerMdl');
}

function applyHF(type) {
  const html = document.getElementById(type === 'header' ? 'headerEditable' : 'footerEditable').innerHTML;
  const el = type === 'header' ? getPageHeaderByIndex(_hfPageNum) : getPageFooterByIndex(_hfPageNum);
  if (el) el.innerHTML = html;
  closeMdl(type + 'Mdl');
  showToast(`${type.charAt(0).toUpperCase() + type.slice(1)} updated`, 'success');
}

function applyHFAll(type) {
  const html = document.getElementById(type === 'header' ? 'headerEditable' : 'footerEditable').innerHTML;
  document.querySelectorAll(type === 'header' ? '.page-header-area' : '.page-footer-area').forEach(el => {
    el.innerHTML = html;
  });
  closeMdl(type + 'Mdl');
  showToast(`${type.charAt(0).toUpperCase() + type.slice(1)} applied to all pages`, 'success');
}

/* ═══════════════════════════════════════════════════════
   PAGES
═══════════════════════════════════════════════════════ */
function getCurrentPageEl() {
  // Returns the actual .page DOM element currently in context or in view
  if (S.currentContextPage) return S.currentContextPage;
  const wrap = document.getElementById('editorAreaWrapper');
  const pages = [...document.querySelectorAll('#editorArea .page')];
  if (!pages.length) return null;
  const mid = wrap.scrollTop + wrap.clientHeight / 2;
  let acc = 36;
  for (let i = 0; i < pages.length; i++) {
    acc += pages[i].offsetHeight + 20;
    if (mid < acc) return pages[i];
  }
  return pages[pages.length - 1];
}

function getCurrentPageNum() {
  // Returns VISUAL index (1-based) of current page in DOM order
  const el = getCurrentPageEl();
  if (!el) return 1;
  const pages = [...document.querySelectorAll('#editorArea .page')];
  const idx = pages.indexOf(el);
  return idx >= 0 ? idx + 1 : 1;
}

/* ─────────────────────────────────────────────────────────────────
   DOM-order page element accessors
   All page IDs may now be uid-based (timestamp_rand) rather than
   sequential integers, so these helpers always look up by DOM
   position (1-based) rather than by numeric ID suffix.
───────────────────────────────────────────────────────────────── */
function getPageElByIndex(n) {
  // Returns the nth .page element in DOM order (1-based), or null
  return document.querySelectorAll('#editorArea .page')[n - 1] || null;
}
function getPageContentByIndex(n) {
  const p = getPageElByIndex(n);
  return p ? p.querySelector('.page-content') : null;
}
function getPageHeaderByIndex(n) {
  const p = getPageElByIndex(n);
  return p ? p.querySelector('.page-header-area') : null;
}
function getPageFooterByIndex(n) {
  const p = getPageElByIndex(n);
  return p ? p.querySelector('.page-footer-area') : null;
}
