'use strict';
// Build a flat "{r}_{c}" -> colour map from a design's { colour: refString } cells object
function ctabBuildMap(design) {
  const map = {};
  const cells = (design && design.cells) || {};
  Object.keys(cells).forEach(color => {
    ctabParseCellList(cells[color]).forEach(({ r, c }) => { map[`${r}_${c}`] = color; });
  });
  return map;
}

function allCtabItems() {
  const ids = new Set();
  const all = [];
  [...CTAB.library, ...CTAB.custom].forEach(item => {
    if (!ids.has(item.id)) { ids.add(item.id); all.push(item); }
  });
  return all;
}

function toggleCustomTableDesign(enabled) {
  CTAB.enabled = enabled;
  const sec = document.getElementById('customTableSection');
  if (sec) sec.classList.toggle('active', enabled);
  if (enabled && !CTAB._libraryLoaded) loadCtabLibrary();
  if (!enabled) {
    CTAB.activeDesign = null;
    CTAB._selectedId = null;
    renderTblPreview();
  }
}

async function loadCtabLibrary() {
  CTAB._libraryLoaded = true;
  try {
    const r = await fetch('https://mahi902.github.io/Oryn/data/json/ctab.json');
    if (!r.ok) throw new Error('Network error');
    const data = await r.json();
    CTAB.library = Array.isArray(data) ? data : (data.tables || data.designs || []);
  } catch (e) {
    CTAB.library = [];
    console.warn('[CTAB] Could not load ctab.json:', e.message);
  }
  renderCtabLibrary(allCtabItems());
  const empty = document.getElementById('ctabLibraryEmpty');
  if (empty && CTAB.library.length === 0 && CTAB.custom.length === 0) empty.textContent = 'Could not load library.';
  // Auto-apply the saved default design (e.g. on a freshly opened table modal)
  if (CTAB.defaultDesignId && !CTAB.activeDesign) {
    const found = allCtabItems().find(d => d.id === CTAB.defaultDesignId);
    if (found) selectCtabItem(found.id);
  }
}

function filterCtabLibrary(q) {
  const lq = q.toLowerCase();
  const items = allCtabItems().filter(m => !lq || m.name.toLowerCase().includes(lq) || m.id.toLowerCase().includes(lq));
  renderCtabLibrary(items);
}

function ctabThumbSvg(item) {
  const map = ctabBuildMap(item);
  let maxR = 3, maxC = 3; // sensible minimum so tiny designs still look like a table
  Object.keys(map).forEach(k => {
    const [r, c] = k.split('_').map(Number);
    if (r > maxR) maxR = r;
    if (c > maxC) maxC = c;
  });
  const rows = Math.min(maxR + 1, 50); // numbers: 1-50
  const cols = Math.min(maxC + 1, 20); // letters: A-T
  let cells = '';
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    cells += `<div class="ctab-thumb-cell" style="background:${map[`${r}_${c}`] || '#fff'}"></div>`;
  }
  return `<div class="ctab-thumb-grid" style="grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr);">${cells}</div>`;
}
function ctabPlainThumb() {
  const rows = 5, cols = 6;
  let cells = '';
  for (let i = 0; i < rows * cols; i++) cells += `<div class="ctab-thumb-cell"></div>`;
  return `<div class="ctab-thumb-grid" style="grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr);">${cells}</div>`;
}

function renderCtabLibrary(items) {
  const list = document.getElementById('ctabLibraryList');
  if (!list) return;
  list.innerHTML = '';

  // "Plain" section — always shown first, mirrors the built-in Table Borders options
  const plainTitle = document.createElement('div');
  plainTitle.className = 'ctab-gallery-title';
  plainTitle.textContent = 'Plain';
  list.appendChild(plainTitle);

  const plainGrid = document.createElement('div');
  plainGrid.className = 'ctab-gallery';
  const noneBtn = document.createElement('button');
  noneBtn.type = 'button';
  noneBtn.className = 'ctab-swatch' + (CTAB._selectedId === '__none__' ? ' selected' : '');
  noneBtn.title = 'No Design';
  noneBtn.dataset.id = '__none__';
  noneBtn.innerHTML = ctabPlainThumb();
  noneBtn.onclick = () => selectCtabItem('__none__');
  plainGrid.appendChild(noneBtn);
  list.appendChild(plainGrid);

  if (!items || items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'cmarg-empty';
    empty.id = 'ctabLibraryEmpty';
    empty.textContent = 'No styles found.';
    list.appendChild(empty);
    return;
  }

  // Group into sections by an optional "category" field (defaults to one bucket)
  const groups = {};
  items.forEach(item => {
    const g = item.category || 'Table Styles';
    (groups[g] = groups[g] || []).push(item);
  });
  Object.keys(groups).forEach(groupName => {
    const title = document.createElement('div');
    title.className = 'ctab-gallery-title';
    title.textContent = groupName;
    list.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'ctab-gallery';
    groups[groupName].forEach(item => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ctab-swatch' + (CTAB._selectedId === item.id ? ' selected' : '');
      btn.title = item.name;
      btn.dataset.id = item.id;
      btn.innerHTML = ctabThumbSvg(item);
      btn.onclick = () => selectCtabItem(item.id);
      grid.appendChild(btn);
    });
    list.appendChild(grid);
  });
}

function selectCtabItem(id) {
  CTAB._selectedId = id;
  filterCtabLibrary(document.getElementById('ctabSearch')?.value || '');
  if (id === '__none__') {
    CTAB.activeDesign = null;
  } else {
    const item = allCtabItems().find(d => d.id === id);
    if (!item) return;
    CTAB.activeDesign = { ...item, map: ctabBuildMap(item) };
  }
  applyCtabDesignToTbl();
  renderTblPreview();
  const defRow = document.getElementById('ctabDefaultRow');
  if (defRow) defRow.style.display = id === '__none__' ? 'none' : 'flex';
  const defChk = document.getElementById('ctabSetDefault');
  if (defChk) defChk.checked = CTAB.defaultDesignId === id;
}

// Colours every cell the active design has a ref for, as long as that cell
// exists within the table's current rows/cols. Safe to call repeatedly —
// e.g. after every resize — since it only ever fills in matching cells.
function applyCtabDesignToTbl() {
  if (!CTAB.activeDesign) return;
  const map = CTAB.activeDesign.map;
  Object.keys(map).forEach(key => {
    const [r, c] = key.split('_').map(Number);
    if (r < TBL.rows && c < TBL.cols) {
      TBL.cellStyles[key] = { ...(TBL.cellStyles[key] || {}), fillType: 'solid', fill: map[key] };
    }
  });
}

function toggleCtabSetDefault(checked) {
  try {
    if (checked && CTAB.activeDesign) {
      CTAB.defaultDesignId = CTAB.activeDesign.id;
      localStorage.setItem('sc_ctab_default', CTAB.activeDesign.id);
      showToast('Set as default table design', 'success');
    } else {
      CTAB.defaultDesignId = null;
      localStorage.removeItem('sc_ctab_default');
    }
  } catch (e) { /* localStorage unavailable — default just won't persist */ }
}

/* ═══════════════════════════════════════════════════════
   EXPORT
═══════════════════════════════════════════════════════ */
function openExportModal() {
  if (!_scGate('openExportModal')) return;
  if (window._exportBlocked) { showToast('The document contains offensive word(s).', 'error'); return; }
  openMdl('exportMdl');
}
async function doExport(fmt) {
  refreshSpecialBtns();
  closeMdl('exportMdl');
  await scEnlargePrep();
  if (fmt === 'pdf') { exportPDF(); }
  else if (fmt === 'scd') { exportSCDWithOpts(); }
  else if (fmt === 'docx') { exportDOCX(); }
  else if (fmt === 'txt') { exportTXTWithOpts(); }
  else if (fmt === 'jpg') { exportImgWithOpts(); }
}

async function exportPDF() {
  lazyHydrateAll(false);
  openMdl('pdfMdl');
  document.getElementById('pdfTitle').textContent = 'Generating PDF…';
  document.getElementById('pdfStatus').textContent = 'Preparing…';
  document.getElementById('pdfFill').style.width = '5%';
  document.getElementById('pdfActions').style.display = 'none';
  // Reset download button label
  const dlBtn = document.getElementById('pdfDlBtn');
  dlBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:16px">download</span>Download PDF';

  try {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      throw new Error('PDF library not loaded. Please check your internet connection and reload.');
    }
    const {jsPDF} = window.jspdf;
    const pdf = new jsPDF({ unit: 'mm', format: pgPdfFormat(pgOf(document.querySelector('#editorArea .page'))), orientation: pgOf(document.querySelector('#editorArea .page')).w > pgOf(document.querySelector('#editorArea .page')).h ? 'landscape' : 'portrait' });
    window._pdfFormFieldQueue = []; window._pdfVideoQueue = [];
    let pages = [...document.querySelectorAll('#editorArea .page')];
    if (Array.isArray(S.exportPageFilter)) pages = pages.filter((_, idx) => S.exportPageFilter.includes(idx + 1));
    const quality = Math.min(1, Math.max(0.1, (EXP.pdfQuality || 100) / 100));
    const origZ = S.zoom; S.zoom = 100; applyZoom();
    hideRulersForExport();
    await delay(150);

    for (let i = 0; i < pages.length; i++) {
      document.getElementById('pdfStatus').textContent = `Rendering page ${i+1} of ${pages.length}…`;
      document.getElementById('pdfFill').style.width = (10 + (i / pages.length) * 85) + '%';
      if (i % 4 === 0) await delay(20); // let DOM update

      const clone = pages[i].cloneNode(true);
      // BUGFIX: this used to blow away the clone's entire style attribute
      // with a hardcoded 'background:#fff', which wiped out any custom page
      // background (color/gradient) the user had set via updateBackground()
      // — that's set as inline style on the very same .page element. Only
      // set the properties needed to position the clone off-screen for
      // rasterization; leave whatever background/padding cloneNode already
      // copied over untouched. html2canvas's own backgroundColor option
      // below still guarantees a solid (non-transparent) canvas either way.
      clone.style.position = 'absolute';
      clone.style.left = '-9999px';
      clone.style.top = '0';
      clone.style.width = '794px';
      // Lock indicators are editor controls, not document content. Remove
      // the class from the export-only clone so the pseudo-element is never
      // painted into the PDF image. The live editor is untouched.
      clone.querySelectorAll('.sc-banner.sc-banner-locked').forEach(b => b.classList.remove('sc-banner-locked'));
      document.body.appendChild(clone);
      try {
        await delay(pages.length > 12 ? 10 : 100);

        // Measure fillable fields (and blank their preview text) BEFORE
        // rasterizing, so the screenshot doesn't capture stale preview
        // text sitting underneath the real, interactive AcroForm widget
        // that will later occupy that same spot. The clone is disposable,
        // so there's nothing to restore afterward.
        const PW2 = clone.offsetWidth, PH2 = clone.offsetHeight;
        const sx2 = 210 / PW2, sy2 = 297 / PH2;
        const CR2 = clone.getBoundingClientRect();
        collectFillableFields(i, clone, CR2, sx2, sy2, SCANNED_PDF_INTERACTIVE_TYPES);
        prepFieldsForAcroFormCapture(clone, SCANNED_PDF_INTERACTIVE_TYPES);

        const canvas = await h2c(clone, {
          scale: 2,
          useCORS: true,
          allowTaint: true,
          backgroundColor: '#ffffff',
          logging: false,
          width: clone.offsetWidth,
          height: clone.offsetHeight,
        });

        const _d = pgOf(pages[i]), _o = _d.w > _d.h ? 'landscape' : 'portrait';
        if (i > 0) pdf.addPage(pgPdfFormat(_d), _o);
        else if (Math.abs(_d.w * 10 - pdf.internal.pageSize.getWidth()) > .5 || Math.abs(_d.h * 10 - pdf.internal.pageSize.getHeight()) > .5) { pdf.addPage(pgPdfFormat(_d), _o); pdf.deletePage(1); }
        const imgData = canvas.toDataURL('image/jpeg', quality);
        pdf.addImage(imgData, 'JPEG', 0, 0, _d.w * 10, _d.h * 10, '', 'FAST');

        // Link & button annotations (a[href] elements)
        clone.querySelectorAll('a[href]').forEach(a => {
          if (a.dataset.tocPage) { // table of contents: jump within the PDF
            const r = a.getBoundingClientRect();
            try { const n = scTocPdfPage(a, pages); if (n) pdf.link((r.left - CR2.left) * sx2, (r.top - CR2.top) * sy2, r.width * sx2, r.height * sy2, { pageNumber: n }); } catch (e) {}
            return;
          }
          const raw = a.getAttribute('href') || '';
          if (!raw || raw.startsWith('javascript') || raw === '#' || raw.startsWith('#')) return;
          const dest = _pdfLinkHref(raw, a.dataset.noRedir === 'true');
          try {
            [...a.getClientRects()].forEach(r => {
              if (r.width < 1 || r.height < 1) return;
              const relX = r.left - CR2.left, relY = r.top - CR2.top;
              if (relX < -2 || relY < -2) return;
              pdf.link(relX * sx2, relY * sy2, r.width * sx2, r.height * sy2, { url: dest });
            });
          } catch(e) {}
        });

        // Image onclick link annotations
        clone.querySelectorAll('img[data-img-onclick]').forEach(img => {
          const href = imgExportHref(img);
          if (!href) return;
          try {
            const r = img.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) return;
            const relX = r.left - CR2.left, relY = r.top - CR2.top;
            if (relX < -2 || relY < -2) return;
            pdf.link(relX * sx2, relY * sy2, r.width * sx2, r.height * sy2, { url: href });
          } catch(e) {}
        });

        addMapPinLinksToPDF(pdf, clone, CR2, sx2, sy2);

        // Banner actions use the same real PDF hyperlink annotations as
        // ordinary document buttons/links. The banner is rasterized for the
        // visual layer, so its editor JavaScript cannot carry into the PDF.
        addBannerActionLinks(pdf, clone, CR2, sx2, sy2);
        addFormFieldLinksToPDF(pdf, clone, CR2, sx2, sy2); scVideoPdfQueue(pdf, clone, CR2, sx2, sy2);
      } finally {
        // Always detach — an exception above (e.g. html2canvas) must not
        // leave this .page clone stuck in document.body, where it would
        // get counted as a real extra page by later unscoped queries.
        clone.remove();
      }
    }

    S.zoom = origZ; applyZoom();
    restoreRulersAfterExport();
    if (window._pdfFormFieldQueue.length) {
      document.getElementById('pdfStatus').textContent = 'Adding fillable form fields\u2026';
      const rawBytes = pdf.output('arraybuffer');
      const filledBytes = await buildRealPdfFormFields(rawBytes, window._pdfFormFieldQueue);
      S.pdfBlob = new Blob([filledBytes], { type: 'application/pdf' });
    } else {
      S.pdfBlob = pdf.output('blob');
    }
    await _pdfApplyVideos();
    await _pdfApplyPassword();
    document.getElementById('pdfFill').style.width = '100%';
    document.getElementById('pdfStatus').textContent = 'Done! Your PDF is ready.';
    document.getElementById('pdfActions').style.display = 'flex';
    dlBtn.onclick = () => {
      dlBlob(S.pdfBlob, safeFile(getTitle()) + '.pdf');
      closeMdl('pdfMdl');
      showToast('PDF downloaded', 'success');
    };
  } catch(err) {
    restoreRulersAfterExport();
    document.getElementById('pdfStatus').textContent = 'Error: ' + err.message;
    document.getElementById('pdfFill').style.background = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))';
    document.getElementById('pdfFill').style.width = '100%';
    document.getElementById('pdfActions').style.display = 'flex';
    dlBtn.style.display = 'none';
    showToast('PDF export failed: ' + err.message, 'error');
    console.error('[PDF Export]', err);
  }
}

function exportSCD() {
  lazyHydrateAll(false);
  if (!_scGate('exportSCD')) return;
  try {
    const data = collectData();
    const json = JSON.stringify(data, null, 2);
    dlBlob(new Blob([json], {type:'application/x-sugarcane-document'}), safeFile(getTitle()) + '.scd');
    DOC._lastJson  = JSON.stringify(data);
    DOC._lastTitle = getTitle() || 'Untitled Document';
    DOC.schedule();
    showToast('Exported as .scd', 'success');
  } catch(err) { showToast('Export failed: ' + err.message, 'error'); }
}

/* ═══════════════════════════════════════════════════════
   DOCX EXPORT — native OOXML writer (no HTML-as-Word).
   Produces a real .docx package (zip: [Content_Types].xml,
   _rels, word/document.xml, styles, numbering, settings,
   per-page header/footer parts, media) readable by Word,
   LibreOffice, Google Docs, Pages, OnlyOffice, WPS, etc.
═══════════════════════════════════════════════════════ */
const DX = (() => {
  const enc = new TextEncoder();
  /* ---- ZIP (store) ---- */
  const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) {
    const parts = [], central = []; let off = 0;
    const d = new Date(), dt = ((d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate()) & 0xFFFF, tm = (d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1) & 0xFFFF;
    for (const f of files) {
      const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30)); lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, tm, true); lh.setUint16(12, dt, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, data);
      const ch = new DataView(new ArrayBuffer(46)); ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint16(12, tm, true); ch.setUint16(14, dt, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
      central.push(new Uint8Array(ch.buffer), name);
      off += 30 + name.length + data.length;
    }
    let cs = 0; central.forEach(c => cs += c.length);
    const end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cs, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }
  /* ---- helpers ---- */
  const X = s => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const px2tw = v => Math.round((parseFloat(v) || 0) * 15);
  const EMU = 9525;
  const hex = c => {
    if (!c) return null; const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null;
    const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(parseFloat); if (p.length > 3 && p[3] === 0) return null; if (p.length > 3 && p[3] < 0.15) return null;
    return p.slice(0, 3).map(n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('').toUpperCase();
  };
  const dataToBytes = url => { const b = atob(url.split(',')[1]); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  const loadImg = src => new Promise(res => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  const LIST_FMT = { decimal: 'decimal', 'decimal-leading-zero': 'decimalZero', 'lower-alpha': 'lowerLetter', 'lower-latin': 'lowerLetter', 'upper-alpha': 'upperLetter', 'upper-latin': 'upperLetter', 'lower-roman': 'lowerRoman', 'upper-roman': 'upperRoman', 'lower-greek': 'lowerLetter' };
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w10="urn:schemas-microsoft-com:office:word"';

  /* ---- builder state ---- */
  function Builder(quality) {
    const B = { media: [], mediaN: 0, nums: [], docPr: 1, quality, linkCache: new Map(), imgCache: new Map() };
    B.newNum = (fmt) => { const id = B.nums.length + 1; B.nums.push(fmt); return id; };
    B.docPrId = () => B.docPr++;
    return B;
  }
  function Part(B, maxW) { return { B, rels: [], rid: 1, maxW, addRel(type, target, ext) { const id = 'rId' + (this.rid++); this.rels.push({ id, type, target, ext }); return id; } }; }

  async function rasterEl(B, el, w, h) {
    /* returns {bytes, ext, w, h} from IMG / SVG / CANVAS */
    const tag = el.tagName.toLowerCase();
    let img = null, tw = w, th = h;
    if (tag === 'canvas') { const u = el.toDataURL('image/png'); return { bytes: dataToBytes(u), ext: 'png', w: w || el.width, h: h || el.height }; }
    if (tag === 'img') {
      const src = el.currentSrc || el.src; if (!src) return null;
      const key = src.length < 300 ? src : src.length + src.slice(-120) + src.slice(0, 120);
      img = await loadImg(src); if (!img) return null;
      if (!tw) tw = img.naturalWidth; if (!th) th = img.naturalHeight;
    } else {
      /* inline SVG */
      const c = el.cloneNode(true); c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); c.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
      if (!tw) tw = parseFloat(el.getAttribute('width')) || el.viewBox?.baseVal?.width || 300; if (!th) th = parseFloat(el.getAttribute('height')) || el.viewBox?.baseVal?.height || 150;
      if (!c.getAttribute('viewBox')) c.setAttribute('viewBox', `0 0 ${tw} ${th}`);
      c.setAttribute('width', tw); c.setAttribute('height', th);
      const cc = getComputedStyle(el).color || '#000';
      let s = new XMLSerializer().serializeToString(c).replace(/currentColor/g, cc);
      img = await loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s)); if (!img) return null;
    }
    const sc = Math.min(2, 3000 / Math.max(tw, th, 1)), cv = document.createElement('canvas');
    const nw = img.naturalWidth || tw, nh = img.naturalHeight || th;
    const k = tag === 'img' ? Math.min(1, 3000 / Math.max(nw, nh)) : sc;
    cv.width = Math.max(1, Math.round((tag === 'img' ? nw : tw) * k)); cv.height = Math.max(1, Math.round((tag === 'img' ? nh : th) * k));
    const ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0, cv.width, cv.height);
    const src = tag === 'img' ? (el.currentSrc || el.src) : '';
    const alpha = tag !== 'img' || /png|webp|gif|svg/i.test(src);
    let ext = 'png', url;
    if (!alpha && B.quality < 1) { const c2 = document.createElement('canvas'); c2.width = cv.width; c2.height = cv.height; const x2 = c2.getContext('2d'); x2.fillStyle = '#fff'; x2.fillRect(0, 0, c2.width, c2.height); x2.drawImage(cv, 0, 0); url = c2.toDataURL('image/jpeg', B.quality); ext = 'jpeg'; }
    else url = cv.toDataURL('image/png');
    return { bytes: dataToBytes(url), ext, w: tw, h: th };
  }
  function drawingXml(B, rid, w, h, alt, anchor) {
    const cx = Math.round(w * EMU), cy = Math.round(h * EMU), id = B.docPrId();
    const g = `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
    if (anchor) return `<w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="0" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="Overlay ${id}" descr="${X(alt)}"/><wp:cNvGraphicFramePr/>${g}</wp:anchor></w:drawing>`;
    return `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${id}" name="Picture ${id}" descr="${X(alt)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>${g}</wp:inline></w:drawing>`;
  }
  async function imageRun(part, el, w, h, hrefRid, anchor) {
    const B = part.B;
    const r = await rasterEl(B, el, w, h); if (!r) return '';
    let sw = w || r.w, sh = h || r.h; if (!sw || !sh) { sw = r.w; sh = r.h; }
    if (!anchor && sw > part.maxW) { sh = sh * part.maxW / sw; sw = part.maxW; }
    const n = ++B.mediaN, name = `media/image${n}.${r.ext}`; B.media.push({ name: 'word/' + name, data: r.bytes });
    const rid = part.addRel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', name);
    const d = drawingXml(B, rid, sw, sh, el.getAttribute?.('alt') || '', anchor);
    return `<w:r>${d}</w:r>`;
  }

  /* ---- style → run props ---- */
  function runPr(cs, el, extra) {
    let p = '';
    const fam = (cs.fontFamily || '').split(',')[0].replace(/["']/g, '').trim();
    if (fam) p += `<w:rFonts w:ascii="${X(fam)}" w:hAnsi="${X(fam)}" w:cs="${X(fam)}" w:eastAsia="${X(fam)}"/>`;
    const fw = parseInt(cs.fontWeight) || (cs.fontWeight === 'bold' ? 700 : 400);
    if (fw >= 600) p += '<w:b/><w:bCs/>';
    if (cs.fontStyle === 'italic' || cs.fontStyle === 'oblique') p += '<w:i/><w:iCs/>';
    if (cs.fontVariantCaps === 'small-caps' || /small-caps/.test(cs.fontVariant || '')) p += '<w:smallCaps/>';
    const col = hex(cs.color); if (col) p += `<w:color w:val="${col}"/>`;
    const ls = parseFloat(cs.letterSpacing); if (ls) p += `<w:spacing w:val="${Math.round(ls * 15)}"/>`;
    const fs = parseFloat(cs.fontSize); if (fs) p += `<w:sz w:val="${Math.max(2, Math.round(fs * 1.5))}"/><w:szCs w:val="${Math.max(2, Math.round(fs * 1.5))}"/>`;
    const td = (cs.textDecorationLine || cs.textDecoration || '');
    const spell = el && el.classList && el.classList.contains('spell-error');
    if (!spell && /underline/.test(td)) p += '<w:u w:val="single"/>';
    if (/line-through/.test(td)) p += '<w:strike/>';
    const bg = hex(cs.backgroundColor); if (bg) p += `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>`;
    const va = cs.verticalAlign; if (va === 'super') p += '<w:vertAlign w:val="superscript"/>'; else if (va === 'sub') p += '<w:vertAlign w:val="subscript"/>';
    return p + (extra || '');
  }
  const isBlockDisp = d => d && !/^(inline|inline-block|inline-flex|inline-grid|contents|ruby|none)/.test(d) && !/^table-(cell|row)/.test(d) ? true : false;
  const INLINE_TAGS = new Set(['span', 'a', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'ins', 'sub', 'sup', 'code', 'mark', 'small', 'big', 'font', 'abbr', 'cite', 'q', 'kbd', 'samp', 'var', 'label', 'time', 'img', 'br', 'input', 'select', 'textarea', 'button', 'svg', 'canvas', 'wbr']);
  const SKIP_TAGS = new Set(['script', 'style', 'template', 'noscript', 'link', 'meta', 'head', 'iframe', 'object', 'embed', 'audio', 'video']);
  const isSkippable = el => {
    if (SKIP_TAGS.has(el.tagName.toLowerCase())) return true;
    const c = el.classList; if (!c) return false;
    if (c.contains('watermark') || c.contains('resize-handle') || c.contains('sc-remote-caret') || c.contains('page-break-ui') || c.contains('sc-page-restricted-overlay')) return true;
    if (el.getAttribute('data-export') === 'skip' || el.hasAttribute('data-no-export')) return true;
    return false;
  };

  /* ---- paragraph building ---- */
  function ParaCtx(part, cs) { return { part, runs: [], cs, forced: null }; }
  function alignOf(cs) { const a = cs.textAlign; return a === 'center' ? 'center' : a === 'right' || a === 'end' ? 'right' : a === 'justify' ? 'both' : null; }
  function pPr(cs, o) {
    o = o || {}; let p = '';
    if (o.style) p += `<w:pStyle w:val="${o.style}"/>`;
    if (o.keepNext) p += '<w:keepNext/>';
    if (o.numId) p += `<w:numPr><w:ilvl w:val="${o.ilvl || 0}"/><w:numId w:val="${o.numId}"/></w:numPr>`;
    let bd = '';
    if (o.borders) bd = o.borders;
    if (bd) p += `<w:pBdr>${bd}</w:pBdr>`;
    const bg = o.shade !== undefined ? o.shade : hex(cs.backgroundColor); if (bg) p += `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>`;
    const mt = px2tw(cs.marginTop), mb = px2tw(cs.marginBottom);
    p += `<w:spacing w:before="${o.before ?? mt}" w:after="${o.after ?? mb}"`;
    const lh = parseFloat(cs.lineHeight), fs = parseFloat(cs.fontSize);
    if (lh && fs && !isNaN(lh)) p += ` w:line="${Math.max(120, Math.round(lh / fs * 240))}" w:lineRule="auto"`;
    p += '/>';
    let left = o.left ?? (px2tw(cs.paddingLeft) + px2tw(cs.marginLeft)); const right = o.right ?? (px2tw(cs.paddingRight) + px2tw(cs.marginRight));
    const ti = o.hanging ? `w:hanging="${o.hanging}"` : (parseFloat(cs.textIndent) ? `w:${parseFloat(cs.textIndent) < 0 ? 'hanging' : 'firstLine'}="${Math.abs(px2tw(cs.textIndent))}"` : '');
    if (left > 0 || right > 0 || ti) p += `<w:ind w:left="${Math.max(0, left)}" w:right="${Math.max(0, right)}" ${ti}/>`;
    const al = alignOf(cs); if (al) p += `<w:jc w:val="${al}"/>`;
    if (o.sect) p += o.sect;
    return `<w:pPr>${p}</w:pPr>`;
  }
  const textRun = (cs, el, text, pre, extraRPr) => {
    if (!text) return '';
    let t = text; const tt = cs.textTransform; if (tt === 'uppercase') t = t.toUpperCase(); else if (tt === 'lowercase') t = t.toLowerCase(); else if (tt === 'capitalize') t = t.replace(/\b(\p{L})/gu, m => m.toUpperCase());
    const rp = `<w:rPr>${runPr(cs, el, extraRPr)}</w:rPr>`;
    if (!pre) return `<w:r>${rp}<w:t xml:space="preserve">${X(t)}</w:t></w:r>`;
    return t.split(/(\n|\t)/).map(seg => seg === '\n' ? `<w:r>${rp}<w:br/></w:r>` : seg === '\t' ? `<w:r>${rp}<w:tab/></w:r>` : seg ? `<w:r>${rp}<w:t xml:space="preserve">${X(seg)}</w:t></w:r>` : '').join('');
  };

  const NS_ = n => getComputedStyle(n && n.nodeType === 1 && !n._proxy ? n : (n.parentElement || document.body));
  /* ---- main DOM → blocks walker ---- */
  async function blocks(part, root, ctx) {
    /* ctx: {listStack, inPre, quote} ; returns xml string of block elements */
    let out = '', cur = null;
    const flush = (cs, o) => { if (cur && cur.runs.length) { out += `<w:p>${pPr(cur.cs, Object.assign({}, cur.o, o))}${cur.runs.join('')}</w:p>`; } cur = null; };
    const ensure = (cs, o) => { if (!cur) cur = { runs: [], cs, o: Object.assign({}, ctx.pOpts || {}, o || {}) }; return cur; };
    const walk = async (node, inh) => {
      for (const ch of [...node.childNodes]) {
        if (ch.nodeType === 3) {
          const par = ch.parentElement || node; const cs = getComputedStyle(par);
          const pre = /^pre/.test(cs.whiteSpace);
          let t = ch.nodeValue.replace(/\u200B/g, '');
          if (!pre) { t = t.replace(/[ \t\r\n\f]+/g, ' '); if (!cur || !cur.runs.length) t = t.replace(/^ /, ''); }
          if (!t || (!pre && !t.trim() && (!cur || !cur.runs.length))) continue;
          const blk = ensure(NS_(node), {});
          blk.runs.push(textRun(cs, par, t, pre, inh.rExtra));
          continue;
        }
        if (ch.nodeType !== 1) continue;
        const el = ch, tag = el.tagName.toLowerCase();
        if (isSkippable(el)) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' && tag !== 'img') continue;
        if (cs.position === 'absolute' && tag !== 'img' && !el.querySelector('img,svg')) {
          if (el.textContent.trim() || el.querySelector('input,select,textarea')) { flush(); out += await floatXml(part, el, ctx); }
          continue;
        }
        /* hyperlink wrapper */
        if (tag === 'a' && el.getAttribute('href') && !isBlockDisp(cs.display)) {
          const href = el.getAttribute('href'); const startLen = (cur && cur.runs.length) || 0;
          const before = cur ? cur.runs.length : 0;
          await walk(el, Object.assign({}, inh, { link: href }));
          if (cur && cur.runs.length > before && /^(https?:|mailto:|tel:)/i.test(href)) {
            const rid = part.addRel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink', href, true);
            const seg = cur.runs.splice(before); cur.runs.push(`<w:hyperlink r:id="${rid}" w:history="1">${seg.join('').replace(/<w:rPr>/g, '<w:rPr>')}</w:hyperlink>`);
          } else if (cur && cur.runs.length > before && /^#/.test(href)) { /* internal anchor: keep text */ }
          continue;
        }
        if (tag === 'br') { const blk = ensure(cs, {}); blk.runs.push('<w:r><w:br/></w:r>'); continue; }
        if (tag === 'wbr') continue;
        if (tag === 'img' || tag === 'svg' || tag === 'canvas') {
          if (tag === 'svg' && el.closest('svg') !== el) continue;
          let w = el.offsetWidth || parseFloat(cs.width) || 0, h = el.offsetHeight || parseFloat(cs.height) || 0;
          if (tag === 'svg') { const r = el.getBoundingClientRect(); w = r.width || w; h = r.height || h; }
          if (tag === 'img' && (!w || !h)) { w = el.naturalWidth; h = el.naturalHeight; }
          if (!w || !h) continue;
          const blk = ensure(NS_(node), {});
          let xml = await imageRun(part, el, w, h);
          if (xml) {
            const href = tag === 'img' ? (typeof imgExportHref === 'function' ? imgExportHref(el) : null) : null;
            const lk = href || (inh.link && /^https?:/i.test(inh.link) ? inh.link : null);
            if (lk) { const rid = part.addRel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink', lk, true); xml = `<w:hyperlink r:id="${rid}" w:history="1">${xml}</w:hyperlink>`; }
            blk.runs.push(xml);
          }
          continue;
        }
        if (tag === 'input') {
          const type = (el.type || 'text').toLowerCase(); const blk = ensure(NS_(node), {});
          if (type === 'checkbox' || type === 'radio') blk.runs.push(textRun(cs, el, (el.checked ? (type === 'radio' ? '\u25C9' : '\u2612') : (type === 'radio' ? '\u25CB' : '\u2610')) + ' ', false));
          else if (type === 'password') blk.runs.push(textRun(cs, el, '\u2022'.repeat((el.value || '').length || 8), false));
          else if (type === 'hidden') { }
          else { const v = el.value || el.placeholder || '\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0'; blk.runs.push(textRun(cs, el, v, false, !el.value ? '<w:color w:val="9E9E9E"/>' : '<w:u w:val="single"/>')); }
          continue;
        }
        if (tag === 'select') { const blk = ensure(NS_(node), {}); const sel = [...el.selectedOptions].map(o => o.textContent).join(', ') || '\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0'; blk.runs.push(textRun(cs, el, sel + ' \u25BE', false, '<w:u w:val="single"/>')); continue; }
        if (tag === 'textarea') { const blk = ensure(NS_(node), {}); blk.runs.push(textRun(cs, el, el.value || el.placeholder || '\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0', true, '<w:u w:val="single"/>')); continue; }
        if (tag === 'button') { const blk = ensure(NS_(node), {}); blk.runs.push(textRun(cs, el, '[ ' + (el.textContent || '').trim() + ' ]', false, '<w:b/>')); continue; }
        if (tag === 'hr') { flush(); out += `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="8" w:space="1" w:color="${hex(cs.borderTopColor) || 'CCCCCC'}"/></w:pBdr><w:spacing w:before="120" w:after="120"/></w:pPr></w:p>`; continue; }
        if (tag === 'table') { flush(); out += await tableXml(part, el, ctx); continue; }
        if (tag === 'ul' || tag === 'ol') { flush(); out += await listXml(part, el, ctx, inh); continue; }
        const headLvl = /^h([1-6])$/.test(tag) ? +tag[1] : 0;
        const inChoice = el.parentElement && el.parentElement.classList && el.parentElement.classList.contains('fw-choice-item');
        const blockish = !inChoice && (isBlockDisp(cs.display) || /^(p|div|section|article|header|footer|aside|nav|main|blockquote|pre|figure|figcaption|li|dd|dt|dl|address|fieldset|form|details|summary|center)$/.test(tag) || headLvl);
        if (blockish) {
          flush();
          const bd = bdrXml(cs);
          const sub = { pOpts: Object.assign({}, ctx.pOpts || {}), listStack: ctx.listStack };
          const isPre = tag === 'pre' || /^pre/.test(cs.whiteSpace) && tag !== 'div' && tag !== 'span';
          const hasBlockKids = [...el.children].some(c => { const d = getComputedStyle(c).display; return !isSkippable(c) && d !== 'none' && (isBlockDisp(d) && c.tagName.toLowerCase() !== 'img' && c.tagName.toLowerCase() !== 'svg') || /^(table|ul|ol|hr|p|h[1-6]|div|pre|blockquote)$/.test(c.tagName.toLowerCase()); });
          const o = {};
          if (headLvl) { o.style = 'Heading' + headLvl; o.keepNext = true; }
          if (bd.p) o.borders = bd.p;
          if (tag === 'blockquote' && !bd.p) o.borders = `<w:left w:val="single" w:sz="24" w:space="8" w:color="1976D2"/>`;
          if (hasBlockKids) {
            /* container: padding/border carried to children as indent */
            const padL = px2tw(cs.paddingLeft) + px2tw(cs.marginLeft) + (tag === 'blockquote' ? 0 : 0), padR = px2tw(cs.paddingRight) + px2tw(cs.marginRight);
            const base = ctx.pOpts || {}; const sub2 = Object.assign({}, base, { left: (base.left || 0) + padL, right: (base.right || 0) + padR });
            if (o.borders) sub2.borders = o.borders; if (o.shade === undefined && hex(cs.backgroundColor)) sub2.shade = hex(cs.backgroundColor);
            if (px2tw(cs.marginTop) && !flushedSpacing) { }
            const inner = await blocks(part, el, { listStack: ctx.listStack, pOpts: sub2 });
            out += inner;
          } else {
            const inner = await blocksInline(part, el, ctx, o, headLvl, isPre, inh);
            out += inner;
          }
          continue;
        }
        /* inline container */
        await walk(el, inh);
      }
    };
    const flushedSpacing = false;
    await walk(root, ctx.inh || {});
    flush();
    return out;
  }
  /* A block element whose children are only inline content → a single paragraph */
  async function blocksInline(part, el, ctx, o, headLvl, isPre, inh) {
    const cs = getComputedStyle(el); const base = ctx.pOpts || {};
    const po = Object.assign({}, base, o);
    po.left = (base.left || 0) + px2tw(cs.paddingLeft) + px2tw(cs.marginLeft);
    po.right = (base.right || 0) + px2tw(cs.paddingRight) + px2tw(cs.marginRight);
    if (/^pre/.test(cs.whiteSpace) || isPre) po.shade = po.shade ?? 'F5F5F5';
    const tmp = await blocks(part, el, { listStack: ctx.listStack, pOpts: po, inh: inh });
    if (tmp) return tmp;
    /* empty block → keep blank line when it was an intentional empty paragraph */
    if (/^(p|div|h[1-6])$/.test(el.tagName.toLowerCase()) && (el.innerHTML.trim() === '' || /^<br\s*\/?>$/i.test(el.innerHTML.trim()))) return `<w:p>${pPr(cs, po)}</w:p>`;
    return '';
  }
  function bdrXml(cs) {
    const side = (n, k) => { const w = parseFloat(cs['border' + n + 'Width']) || 0, st = cs['border' + n + 'Style']; if (!w || st === 'none' || st === 'hidden') return ''; const c = hex(cs['border' + n + 'Color']) || '000000'; const v = st === 'dashed' ? 'dashed' : st === 'dotted' ? 'dotted' : st === 'double' ? 'double' : 'single'; return `<w:${k} w:val="${v}" w:sz="${Math.max(2, Math.min(96, Math.round(w * 6)))}" w:space="${Math.min(31, Math.round((parseFloat(cs['padding' + n]) || 0) * 0.75))}" w:color="${c}"/>`; };
    const t = side('Top', 'top'), l = side('Left', 'left'), b = side('Bottom', 'bottom'), r = side('Right', 'right');
    return { p: t + l + b + r };
  }

  /* ---- lists ---- */
  async function listXml(part, el, ctx, inh) {
    const B = part.B, ordered = el.tagName.toLowerCase() === 'ol'; const cs = getComputedStyle(el);
    const lst = cs.listStyleType; let fmt = ordered ? (LIST_FMT[lst] || 'decimal') : (lst === 'none' ? 'none' : (lst === 'circle' ? 'circle' : lst === 'square' ? 'square' : 'bullet'));
    const depth = ctx.listStack ? ctx.listStack.length : 0;
    const start = ordered ? (parseInt(el.getAttribute('start')) || 1) : 1;
    const numId = B.newNum({ fmt, start, ordered });
    let out = '', idx = start;
    const stack = (ctx.listStack || []).concat([{ numId }]);
    for (const li of el.children) {
      if (li.tagName.toLowerCase() !== 'li') { continue; }
      const lcs = getComputedStyle(li); if (lcs.display === 'none') continue;
      /* split li: leading inline content = list paragraph; nested lists/blocks follow */
      const lvl = Math.min(8, depth);
      const nested = [...li.children].filter(c => /^(ul|ol)$/i.test(c.tagName));
      const clone = li.cloneNode(true); /* build the item text paragraph from a clone w/o nested lists */
      const ownXml = await liOwn(part, li, ctx, { numId: fmt === 'none' ? 0 : numId, ilvl: lvl, ordered });
      out += ownXml;
      for (const n of nested) out += await listXml(part, n, { listStack: stack, pOpts: ctx.pOpts }, inh);
      idx++;
    }
    return out;
  }
  async function liOwn(part, li, ctx, np) {
    /* walk li but stop at nested lists/tables: render inline children as numbered paragraph, other blocks plain */
    const cs = getComputedStyle(li); let out = '', first = true, cur = [];
    const tmpHost = li;
    const kids = [...li.childNodes]; let group = [];
    const emitGroup = async () => {
      if (!group.length) return; const frag = document.createElement('div'); frag.style.cssText = 'position:absolute;visibility:hidden;'; /* use a lightweight proxy walker */
      const runsXml = await inlineNodes(part, group, li, {});
      group = [];
      if (!runsXml.trim()) return;
      const o = { before: 40, after: 40 };
      if (first && np.numId) { o.numId = np.numId; o.ilvl = np.ilvl; first = false; }
      else { o.left = (np.ilvl + 1) * 720 + 360; first = false; }
      out += `<w:p>${pPr(cs, Object.assign({ shade: null }, o, np.numId ? {} : {}))}${runsXml}</w:p>`;
    };
    for (const ch of kids) {
      if (ch.nodeType === 1 && /^(p|div)$/i.test(ch.tagName) && first && group.every(n => !n.textContent.trim()) && !ch.querySelector('table,ul,ol,p,div,pre,blockquote')) { group = [...ch.childNodes]; await emitGroup(); continue; }
      if (ch.nodeType === 1 && /^(ul|ol)$/i.test(ch.tagName)) { await emitGroup(); continue; }
      if (ch.nodeType === 1 && (/^(table|p|div|h[1-6]|pre|blockquote)$/i.test(ch.tagName))) { await emitGroup(); const inner = await blocks(part, wrapProxy(ch), { listStack: ctx.listStack, pOpts: { left: (np.ilvl + 1) * 720 + 360 } }); out += inner; continue; }
      group.push(ch);
    }
    await emitGroup();
    if (first && np.numId) out += `<w:p>${pPr(cs, { numId: np.numId, ilvl: np.ilvl, before: 40, after: 40 })}</w:p>`;
    return out;
  }
  function wrapProxy(el) { const h = document.createElement('div'); h.__proxyChild = el; return { childNodes: [el], nodeType: 1, parentElement: el.parentElement, _isProxy: true, tagName: 'DIV', classList: { contains: () => false }, children: [el] }; }
  async function inlineNodes(part, nodes, parent, inh) {
    /* run `blocks`' inline logic over a list of sibling nodes by using a thin proxy container */
    const proxy = { childNodes: nodes, nodeType: 1, parentElement: parent, tagName: 'LI', _proxy: true };
    const xml = await blocks(part, proxy, { listStack: [], pOpts: {}, inh: inh, runsOnly: true });
    /* blocks() wraps in <w:p>; strip wrapper(s) and keep only runs */
    return xml.replace(/<w:p>(?:<w:pPr>.*?<\/w:pPr>)?/g, '').replace(/<\/w:p>/g, '');
  }

  /* ---- positioned boxes: a floating one-cell table keeps place, border, fill and text ---- */
  async function floatXml(part, el, ctx) {
    const cs = getComputedStyle(el), page = el.closest('.page'); if (!page) return '';
    const r = el.getBoundingClientRect(), pr = page.getBoundingClientRect(), k = (page.offsetWidth / pr.width) || 1;
    const w = px2tw(el.offsetWidth), x = Math.max(0, px2tw((r.left - pr.left) * k)), y = Math.max(0, px2tw((r.top - pr.top) * k));
    const sides = ['Top', 'Left', 'Bottom', 'Right'];
    const borders = sides.map(n => { const bw = parseFloat(cs['border' + n + 'Width']) || 0, st = cs['border' + n + 'Style'], t = n.toLowerCase(); if (!bw || st === 'none') return `<w:${t} w:val="nil"/>`; const v = st === 'dashed' || st === 'dotted' || st === 'double' ? st : 'single'; return `<w:${t} w:val="${v}" w:sz="${Math.max(2, Math.min(96, Math.round(bw * (v === 'double' ? 2 : 6))))}" w:space="0" w:color="${hex(cs['border' + n + 'Color']) || '000000'}"/>`; }).join('');
    const fill = hex(cs.backgroundColor);
    const mar = sides.map(n => `<w:${n.toLowerCase()} w:w="${px2tw(cs['padding' + n])}" w:type="dxa"/>`).join('');
    let inner = await blocks(part, el, { listStack: [], pOpts: { before: 0, after: 0 } });
    if (!/<\/w:p>\s*$/.test(inner)) inner += '<w:p/>';
    return `<w:tbl><w:tblPr><w:tblpPr w:vertAnchor="page" w:horzAnchor="page" w:tblpX="${x}" w:tblpY="${y}"/><w:tblW w:w="${w}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar>${mar}</w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="${w}"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:tcBorders>${borders}</w:tcBorders>${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}</w:tcPr>${inner}</w:tc></w:tr></w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>`;
  }

  /* ---- tables ---- */
  async function tableXml(part, tbl, ctx) {
    const rowsEls = [...tbl.rows]; if (!rowsEls.length) return '';
    const cs = getComputedStyle(tbl);
    const tbRect = tbl.getBoundingClientRect(); const tw = Math.min(part.maxW, tbl.offsetWidth || part.maxW);
    /* grid via column x-edges */
    const edges = new Set([0]); rowsEls.forEach(r => [...r.cells].forEach(c => { const l = c.offsetLeft, rr = c.offsetLeft + c.offsetWidth; edges.add(Math.round(l)); edges.add(Math.round(rr)); }));
    const xs = [...edges].sort((a, b) => a - b).filter((v, i, a) => i === 0 || v - a[i - 1] > 2);
    const cols = xs.length - 1; const gridW = []; for (let i = 0; i < cols; i++) gridW.push(Math.max(120, px2tw(xs[i + 1] - xs[i])));
    const colIdx = x => { let best = 0, bd = 1e9; xs.forEach((v, i) => { const d = Math.abs(v - x); if (d < bd) { bd = d; best = i; } }); return best; };
    const occupied = rowsEls.map(() => new Array(cols).fill(null));
    let xml = `<w:tbl><w:tblPr><w:tblW w:w="${px2tw(tw)}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr><w:tblGrid>${gridW.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
    for (let ri = 0; ri < rowsEls.length; ri++) {
      const row = rowsEls[ri]; const rcs = getComputedStyle(row);
      xml += `<w:tr><w:trPr>${row.offsetHeight ? `<w:trHeight w:val="${px2tw(Math.min(row.offsetHeight, 900))}" w:hRule="atLeast"/>` : ''}${row.parentElement.tagName === 'THEAD' ? '<w:tblHeader/>' : ''}<w:cantSplit/></w:trPr>`;
      let ci = 0;
      for (const cell of row.cells) {
        const c0 = colIdx(cell.offsetLeft), c1 = Math.max(c0 + 1, colIdx(cell.offsetLeft + cell.offsetWidth));
        const span = c1 - c0; const rs = cell.rowSpan || 1; const ccs = getComputedStyle(cell);
        for (let k = ci; k < c0; k++) if (occupied[ri][k]) xml += occupied[ri][k];
        let tcPr = `<w:tcW w:w="${gridW.slice(c0, c1).reduce((a, b) => a + b, 0)}" w:type="dxa"/>`;
        if (span > 1) tcPr += `<w:gridSpan w:val="${span}"/>`;
        if (rs > 1) tcPr += '<w:vMerge w:val="restart"/>';
        const tb = ['Top', 'Left', 'Bottom', 'Right'].map(n => { const w = parseFloat(ccs['border' + n + 'Width']) || 0, st = ccs['border' + n + 'Style']; const k = n.toLowerCase().replace('left', 'left').replace('right', 'right'); if (!w || st === 'none') return `<w:${k.replace('left', 'left')} w:val="nil"/>`; const v = st === 'dashed' || st === 'dotted' || st === 'double' ? st : 'single'; return `<w:${k} w:val="${v}" w:sz="${Math.max(2, Math.min(96, Math.round(w * (v === 'double' ? 2 : 6))))}" w:space="0" w:color="${hex(ccs['border' + n + 'Color']) || 'CCCCCC'}"/>`; }).join('');
        tcPr += `<w:tcBorders>${tb}</w:tcBorders>`;
        // Word has no gradient cell fill: use the first colour of the gradient
        const grad = /gradient\(/.test(ccs.backgroundImage) && ccs.backgroundImage.match(/rgba?\([^)]+\)/);
        const bg = hex(ccs.backgroundColor) || (grad && hex(grad[0])) || hex(rcs.backgroundColor); if (bg) tcPr += `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>`;
        // the padding chosen for this cell (schema order: after shd, before vAlign)
        tcPr += `<w:tcMar>${['Top', 'Left', 'Bottom', 'Right'].map(n => `<w:${n.toLowerCase()} w:w="${px2tw(ccs['padding' + n])}" w:type="dxa"/>`).join('')}</w:tcMar>`;
        const va = ccs.verticalAlign; tcPr += `<w:vAlign w:val="${va === 'middle' ? 'center' : va === 'bottom' ? 'bottom' : 'top'}"/>`;
        if (rs > 1) {
          const cont = tcPr.replace('<w:vMerge w:val="restart"/>', '<w:vMerge/>');
          for (let k = 1; k < rs && ri + k < rowsEls.length; k++) occupied[ri + k][c0] = `<w:tc><w:tcPr>${cont}</w:tcPr><w:p/></w:tc>`;
        }
        let inner = await blocks(part, cell, { listStack: [], pOpts: { before: 0, after: 0 } });
        if (!/<w:p[ >]/.test(inner) || !/<\/w:p>\s*$/.test(inner)) inner += '<w:p/>';
        xml += `<w:tc><w:tcPr>${tcPr}</w:tcPr>${inner}</w:tc>`;
        ci = c1;
      }
      for (let k = ci; k < cols; k++) if (occupied[ri][k]) xml += occupied[ri][k];
      xml += '</w:tr>';
    }
    return xml + '</w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="60"/></w:pPr></w:p>';
  }

  /* ---- main ---- */
  async function build(opts) {
    const B = Builder(opts.quality);
    const pages = [...document.querySelectorAll('#editorArea .page')];
    const files = [], docParts = [], hfFiles = [];
    const first = pages[0]; const pcs0 = getComputedStyle(first.querySelector('.page-content'));
    let body = '';
    const wmByPage = i => { const w = pages[i].querySelector('.watermark'); return w && w.textContent.trim() ? w : null; };
    for (let i = 0; i < pages.length; i++) {
      const pg = pages[i], pc = pg.querySelector('.page-content'), hd = pg.querySelector('.page-header-area'), ft = pg.querySelector('.page-footer-area');
      const pgs = getComputedStyle(pg);
      const pw = pg.offsetWidth || 794, ph = pg.offsetHeight || 1123;
      const mt = parseFloat(pgs.paddingTop) || 76, mb = parseFloat(pgs.paddingBottom) || 76, ml = parseFloat(pgs.paddingLeft) || 76, mr = parseFloat(pgs.paddingRight) || 76;
      const cw = pw - ml - mr;
      const mainPart = Part(B, cw);
      const inner = await blocks(mainPart, pc, { listStack: [], pOpts: {} });
      /* header/footer part (always generate: watermark + overlays + header text) */
      const hPart = Part(B, cw), fPart = Part(B, cw);
      let hxml = hd && hd.textContent.trim() || hd && hd.querySelector('img,svg') ? await blocks(hPart, hd, { listStack: [], pOpts: {} }) : '';
      let fxml = ft && ft.textContent.trim() || ft && ft.querySelector('img,svg') ? await blocks(fPart, ft, { listStack: [], pOpts: {} }) : '';
      const wm = wmByPage(i);
      let over = '';
      for (const c of pg.children) {
        if (c === pc || c === hd || c === ft || c.classList.contains('watermark')) continue;
        if (getComputedStyle(c).display === 'none') continue;
        const t = c.matches('svg,img,canvas') ? c : c.querySelector('svg,img,canvas'); if (!t) continue;
        const r = await imageRun(hPart, t.tagName.toLowerCase() === 'svg' ? t : t, t.tagName.toLowerCase() === 'svg' ? pw : (c.offsetWidth || pw), t.tagName.toLowerCase() === 'svg' ? ph : (c.offsetHeight || ph), null, true);
        if (r) over += r;
      }
      if (wm) {
        const wcs = getComputedStyle(wm), fs = Math.round(parseFloat(wcs.fontSize) * 0.75 * 100) / 100 || 54, txt = wm.textContent.trim();
        const wmW = Math.max(120, Math.min(560, txt.length * fs * 0.62)), wmH = fs * 1.4;
        over += `<w:r><w:rPr><w:noProof/></w:rPr><w:pict><v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e"><v:formulas><v:f eqn="sum #0 0 10800"/><v:f eqn="prod #0 2 1"/><v:f eqn="sum 21600 0 @1"/><v:f eqn="sum 0 0 @2"/><v:f eqn="sum 21600 0 @3"/><v:f eqn="if @0 @3 0"/><v:f eqn="if @0 21600 @1"/><v:f eqn="if @0 0 @2"/><v:f eqn="if @0 @4 21600"/><v:f eqn="mid @5 @6"/><v:f eqn="mid @8 @5"/><v:f eqn="mid @7 @8"/><v:f eqn="mid @6 @7"/><v:f eqn="sum @6 0 @5"/></v:formulas><v:path textpathok="t" o:connecttype="custom" o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800" o:connectangles="270,180,90,0"/><v:textpath on="t" fitshape="t"/><o:lock v:ext="edit" text="t" shapetype="t"/></v:shapetype><v:shape id="PowerPlusWaterMarkObject${i + 1}" o:spid="_x0000_s${2049 + i}" type="#_x0000_t136" style="position:absolute;margin-left:0;margin-top:0;width:${wmW}pt;height:${wmH}pt;rotation:315;z-index:-251658752;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin" o:allowincell="f" fillcolor="silver" stroked="f"><v:fill opacity=".35"/><v:textpath style="font-family:&quot;Arial&quot;;font-size:1pt" string="${X(txt)}"/></v:shape></w:pict></w:r>`;
      }
      const hHas = !!(hxml || over), fHas = !!fxml;
      const wrapHF = (tag, content, extra) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:${tag === 'header' ? 'hdr' : 'ftr'} ${NS}>${extra ? `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr>${extra}</w:p>` : ''}${content || '<w:p/>'}</w:${tag === 'header' ? 'hdr' : 'ftr'}>`;
      let refs = '';
      const addHF = (kind, part, xml, extra) => {
        const nm = `${kind}${i + 1}.xml`; hfFiles.push({ name: 'word/' + nm, data: wrapHF(kind, xml, extra), part, rel: nm, kind });
        return nm;
      };
      let hRid = '', fRid = '';
      if (hHas) { const nm = addHF('header', hPart, hxml, over); hRid = mainPart.addRel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/header', nm); refs += `<w:headerReference w:type="default" r:id="${hRid}"/>`; }
      if (fHas) { const nm = addHF('footer', fPart, fxml); fRid = mainPart.addRel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer', nm); refs += `<w:footerReference w:type="default" r:id="${fRid}"/>`; }
      const sect = `<w:sectPr>${refs}<w:type w:val="nextPage"/><w:pgSz w:w="${px2tw(pw)}" w:h="${px2tw(ph)}"/><w:pgMar w:top="${px2tw(mt)}" w:right="${px2tw(mr)}" w:bottom="${px2tw(mb)}" w:left="${px2tw(ml)}" w:header="${px2tw(Math.min(mt, 40))}" w:footer="${px2tw(Math.min(mb, 40))}" w:gutter="0"/></w:sectPr>`;
      /* page rels are per document: merge main-part rels into doc rels (ids must be unique across parts) */
      docParts.push({ inner, mainPart, sect, last: i === pages.length - 1 });
    }
    /* assemble document.xml with globally unique rIds */
    const docRels = []; let rid = 1; const idMap = [];
    let docXml = '';
    for (const dp of docParts) {
      const map = {}; dp.mainPart.rels.forEach(r => { const nid = 'rId' + (100 + rid++); map[r.id] = nid; docRels.push(Object.assign({}, r, { id: nid })); });
      const remap = s => s.replace(/r:(embed|id)="(rId\d+)"/g, (m, a, id) => `r:${a}="${map[id] || id}"`);
      const sect = remap(dp.sect);
      let inner = remap(dp.inner);
      /* section break lives in a paragraph's pPr; the last page uses body-level sectPr */
      if (!dp.last) docXml += inner + `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/>${sect}</w:pPr></w:p>`;
      else docXml += inner + sect;
    }
    docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${docXml}</w:body></w:document>`;
    /* header/footer files + rels */
    for (const h of hfFiles) {
      files.push({ name: h.name, data: h.data });
      if (h.part.rels.length) files.push({ name: `word/_rels/${h.rel}.rels`, data: relsXml(h.part.rels) });
    }
    /* numbering */
    const absXml = [['bullet', 0], ['circle', 0], ['square', 0], ['decimal', 1], ['decimalZero', 1], ['lowerLetter', 1], ['upperLetter', 1], ['lowerRoman', 1], ['upperRoman', 1]].map(([f], ai) => {
      let lv = ''; const bch = { bullet: ['\u2022', 'o', '\u25AA'], circle: ['o', 'o', 'o'], square: ['\u25AA', '\u25AA', '\u25AA'] };
      for (let l = 0; l < 9; l++) {
        const isB = f in bch; const txt = isB ? (f === 'bullet' ? bch.bullet[l % 3] : bch[f][l % 3]) : `%${l + 1}.`;
        lv += `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="${isB ? 'bullet' : f}"/><w:lvlText w:val="${isB ? txt : txt}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(l + 1) * 720}" w:hanging="360"/></w:pPr>${isB ? `<w:rPr><w:rFonts w:ascii="${txt === 'o' ? 'Courier New' : 'Arial'}" w:hAnsi="${txt === 'o' ? 'Courier New' : 'Arial'}" w:hint="default"/></w:rPr>` : ''}</w:lvl>`;
      }
      return `<w:abstractNum w:abstractNumId="${ai}"><w:multiLevelType w:val="hybridMultilevel"/>${lv}</w:abstractNum>`;
    }).join('');
    const absIdx = { bullet: 0, circle: 1, square: 2, decimal: 3, decimalZero: 4, lowerLetter: 5, upperLetter: 6, lowerRoman: 7, upperRoman: 8 };
    const numInst = B.nums.map((n, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${absIdx[n.fmt] ?? (n.ordered ? 3 : 0)}"/>${n.ordered ? `<w:lvlOverride w:ilvl="0"><w:startOverride w:val="${n.start}"/></w:lvlOverride>` : ''}</w:num>`).join('');
    const numXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering ${NS}>${absXml}${numInst}</w:numbering>`;
    /* styles */
    const bf = (getComputedStyle(first.querySelector('.page-content')).fontFamily || 'Arial').split(',')[0].replace(/["']/g, '').trim() || 'Arial';
    const bsz = Math.round((parseFloat(pcs0.fontSize) || 16) * 1.5);
    let hs = '';
    const hdef = [[1, 48], [2, 40], [3, 32], [4, 28], [5, 24], [6, 22]];
    hdef.forEach(([l, s]) => { hs += `<w:style w:type="paragraph" w:styleId="Heading${l}"><w:name w:val="heading ${l}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${l - 1}"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="${s}"/><w:szCs w:val="${s}"/></w:rPr></w:style>`; });
    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${X(bf)}" w:hAnsi="${X(bf)}" w:eastAsia="${X(bf)}" w:cs="${X(bf)}"/><w:sz w:val="${bsz}"/><w:szCs w:val="${bsz}"/><w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>${hs}</w:styles>`;
    const settings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings ${NS}><w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;
    /* rels */
    docRels.push({ id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles', target: 'styles.xml' }, { id: 'rId2', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering', target: 'numbering.xml' }, { id: 'rId3', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings', target: 'settings.xml' });
    const exts = new Set(B.media.map(m => m.name.split('.').pop()));
    const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...exts].map(e => `<Default Extension="${e}" ContentType="image/${e}"/>`).join('')}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>${hfFiles.map(h => `<Override PartName="/${h.name}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${h.kind}+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;
    const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${X(opts.title)}</dc:title><dc:creator>Sugarcane</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`;
    const app = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Sugarcane</Application><Pages>${pages.length}</Pages></Properties>`;
    const root = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`;
    return zip([{ name: '[Content_Types].xml', data: ct }, { name: '_rels/.rels', data: root }, { name: 'docProps/core.xml', data: core }, { name: 'docProps/app.xml', data: app }, { name: 'word/document.xml', data: docXml }, { name: 'word/_rels/document.xml.rels', data: relsXml(docRels) }, { name: 'word/styles.xml', data: stylesXml }, { name: 'word/numbering.xml', data: numXml }, { name: 'word/settings.xml', data: settings }, ...files, ...B.media]);
  }
  function relsXml(rels) { return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.map(r => `<Relationship Id="${r.id}" Type="${r.type}" Target="${X(r.target)}"${r.ext ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`; }
  return { build };
})();

async function exportDOCX() {
  lazyHydrateAll(false);
  const origZ = S.zoom;
  try {
    showToast('Building DOCX…', 'info');
    S.zoom = 100; applyZoom(); await delay(150);
    const blob = await DX.build({ title: getTitle(), quality: (EXP.docxQuality || 100) / 100 });
    dlBlob(blob, safeFile(getTitle()) + '.docx');
    showToast('Exported as .docx', 'success');
  } catch (err) { console.error(err); showToast('Export failed: ' + err.message, 'error'); }
  finally { S.zoom = origZ; applyZoom(); }
}

async function compressImgToDataUrl(src, quality) {
  return new Promise((resolve, reject) => {
    if (!src || src.startsWith('data:image/svg')) { resolve(src); return; }
    // a canvas keeps only one frame, so re-encoding would freeze animated images
    if (src.startsWith('data:image/gif') || src.startsWith('data:image/webp')) { resolve(src); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      // Detect if source is a format that supports transparency
      const isPng  = src.startsWith('data:image/png')  || src.includes('.png');
      const isWebp = src.startsWith('data:image/webp') || src.includes('.webp');
      const isGif  = src.startsWith('data:image/gif')  || src.includes('.gif');
      const hasAlpha = isPng || isWebp || isGif;
      if (hasAlpha) {
        // Keep background transparent — draw image directly
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        // PNG preserves transparency; use quality=1 since PNG is lossless
        resolve(canvas.toDataURL('image/png'));
      } else {
        // JPEG-safe: fill white then draw
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL('image/jpeg', quality));
      }
    };
    img.onerror = () => resolve(src); // keep original on error
    img.src = src;
  });
}

function exportTXT() {
  lazyHydrateAll(false);
  const text = [...document.querySelectorAll('#editorArea .page-content')].map(p => p.innerText).join('\n\n---\n\n');
  dlBlob(new Blob([text], {type:'text/plain;charset=utf-8'}), safeFile(getTitle()) + '.txt');
  showToast('Exported as .txt', 'success');
}

async function exportJPG() {
  lazyHydrateAll(false);
  const pages = document.querySelectorAll('#editorArea .page');
  const title = safeFile(getTitle());
  const origZ = S.zoom; S.zoom = 100; applyZoom();
  await delay(120);
  showToast(`Exporting ${pages.length} page(s) as JPG…`, 'info');
  for (let i = 0; i < pages.length; i++) {
    const clone = pages[i].cloneNode(true);
    clone.style.cssText += ';position:absolute;left:-9999px;top:0';
    document.body.appendChild(clone);
    try {
      await delay(80);
      const canvas = await h2c(clone, {scale:3,useCORS:true,allowTaint:true,backgroundColor:'#fff',logging:false});
      const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.92));
      dlBlob(blob, `${title}_page${i+1}.jpg`);
      await delay(50);
    } finally {
      // Same leak class fixed in exportImgWithOpts(): an html2canvas
      // failure must not orphan this .page clone in document.body.
      clone.remove();
    }
  }
  S.zoom = origZ; applyZoom();
  showToast(`${pages.length} JPG(s) downloaded`, 'success');
}

function printDoc() {
  lazyHydrateAll(false);
  refreshSpecialBtns();
  closeMdl('exportMdl');
  const pages = [...document.querySelectorAll('#editorArea .page')];
  const origZ = S.zoom; S.zoom = 100; applyZoom();

  const pageHTMLs = pages.map(p => {
    const clone = p.cloneNode(true);
    clone.querySelectorAll('.image-resize-handle, #imgSelectionBorder, .page-num-stamp-editor').forEach(el => el.remove());
    clone.querySelectorAll('img').forEach(img => { img.style.maxWidth = '100%'; });
    // inline font styles from custom fonts
    if (S.font && S.font !== 'Default') clone.querySelectorAll('.page-content,[contenteditable]').forEach(el => { if (!el.style.fontFamily) el.style.fontFamily = S.font; });
    wrapImgsForExport(clone);
    return clone.outerHTML;
  });

  // Build font @font-face declarations for embedded fonts
  let fontFaceCSS = '';
  Object.entries(S.fonts || {}).forEach(([name, dataUrl]) => {
    fontFaceCSS += `@font-face{font-family:'${name}';src:url('${dataUrl}');}`;
  });

  const htmlDoc = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>${esc(getTitle())}</title>
  <style>
    ${fontFaceCSS}
    *{margin:0;padding:0;box-sizing:border-box;}
    body{background:#fff;font-family:Arial,sans-serif;}
    .page{width:var(--pg-w,21cm);min-width:var(--pg-w,21cm);max-width:var(--pg-w,21cm);min-height:var(--pg-h,29.7cm);background:#fff;padding:2cm;page-break-after:always;overflow:hidden;position:relative;margin:0 auto;}
    .page:last-child{page-break-after:avoid;}
    .page-content{font-size:16px;line-height:1.6;word-wrap:break-word;min-height:calc(var(--pg-h,29.7cm) - 4.7cm);}
    .page-header-area,.page-footer-area{position:absolute;left:0;right:0;padding:0 2cm;display:flex;align-items:center;font-size:12px;color:#555;}
    .page-header-area{top:8px;border-bottom:1px solid #eee;padding-bottom:4px;}
    .page-footer-area{bottom:8px;border-top:1px solid #eee;padding-top:4px;}
    .watermark{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-45deg);font-size:72px;pointer-events:none;white-space:nowrap;z-index:0;}
    .page-content{position:relative;z-index:1;}
    table{border-collapse:collapse;width:100%;}
    td,th{border:1px solid #ccc;padding:6px 8px;}
    hr{border:none;border-top:2px solid #ccc;margin:12px 0;}
    img{max-width:100%;height:auto;}
    h1{font-size:24px;margin:14px 0 7px;}h2{font-size:20px;margin:12px 0 6px;}
    h3{font-size:17px;margin:10px 0 5px;}h4,h5,h6{font-size:14px;margin:8px 0 4px;}
    p{margin:0 0 8px;}ul,ol{padding-left:20px;margin:6px 0;}
    blockquote{border-left:4px solid #1976d2;padding:6px 12px;color:#555;margin:8px 0;}
    .page-num-stamp{position:absolute;font-size:11px;color:#888;}
    @media print{body{background:#fff;}.page{box-shadow:none;margin:0;page-break-after:always;}.page:last-child{page-break-after:avoid;}}
    @media screen{body{padding:20px;background:#e0e0e0;}.page{box-shadow:0 2px 16px rgba(0,0,0,.2);margin:0 auto 20px;}}
  
/* Base form-field layout (mirrors the editor's own stylesheet) — this
   print window is a separate document with no access to the main
   stylesheet, so without these rules labels/answers/checkbox options
   lose their layout and print running together on one line. */
.fw-field{display:inline-flex;align-items:baseline;gap:5px;vertical-align:middle;max-width:100%;box-sizing:border-box;font-family:inherit;font-size:13px;color:#1a1a2e;position:relative;}
.fw-field.fw-block{display:flex;width:100%;margin:4px 0;}
.fw-field .fw-label{font-weight:600;white-space:nowrap;color:var(--fw-label,#1a1a2e);}
.fw-field .fw-label.fw-label-bold{font-weight:700;}
.fw-field.fw-custom-bold .fw-label,.fw-field.fw-custom-bold .fw-ctrl{font-weight:700;}
.fw-field .fw-req{color:#e53935;margin-left:2px;}
.fw-field .fw-ctrl{color:#607d8b;font-size:13px;white-space:nowrap;box-sizing:border-box;padding:1px 4px;min-width:0;min-height:0;display:inline-flex;align-items:stretch;vertical-align:middle;flex:0 0 auto;}
.fw-field .fw-ctrl.fw-style-box{background:var(--fw-box-bg,#fff);border:1px solid var(--fw-border,#9e9e9e);border-radius:3px;color:var(--fw-text,#607d8b);}
.fw-field .fw-ctrl.fw-style-underline{border:none;border-bottom:1px solid var(--fw-border,#555);border-radius:0;padding-left:2px;padding-right:2px;background:transparent;color:var(--fw-text,#607d8b);}
.fw-field .fw-ctrl.fw-style-none{border:none;background:transparent;color:var(--fw-text,#607d8b);}
.fw-field.fw-choice-field{align-items:flex-start;}
.fw-field.fw-choice-field .fw-ctrl{white-space:normal;overflow:visible;min-width:0;padding:3px 6px;align-items:flex-start;}
.fw-field.fw-choice-field.fw-style-underline .fw-ctrl{border-bottom:0;}
.fw-field.fw-choice-field.fw-style-none .fw-ctrl{border:0;}
.fw-choice-list{display:flex;flex-direction:column;align-items:flex-start;gap:6px;min-width:0;width:100%;height:100%;padding:2px 0;box-sizing:border-box;}
.fw-choice-item{display:flex;align-items:center;gap:6px;line-height:1.25;white-space:normal;color:var(--fw-text,#607d8b);}
.fw-choice-input{width:1.1em;height:1.1em;flex:0 0 1.1em;margin:0;accent-color:#1976d2;}
.fw-choice-text{font-size:1em;font-weight:500;line-height:1.1;}
.fw-live-ctrl{display:block;width:100%!important;height:100%!important;min-width:0!important;min-height:0!important;flex:1 1 auto;box-sizing:border-box;margin:0;padding:4px 6px;font:inherit;line-height:normal;color:var(--fw-text,#607d8b);background:transparent!important;border:0!important;border-radius:0!important;outline:none;box-shadow:none!important;}
.fw-action-control{border:1px solid var(--fw-border,#9e9e9e);background:var(--fw-box-bg,#fff);color:var(--fw-text,#607d8b);border-radius:5px;padding:5px 12px;font:inherit;font-weight:600;min-width:0;box-sizing:border-box;}
.fw-action-control.fw-style-underline{background:transparent;border:none;border-bottom:2px solid var(--fw-border,#555);border-radius:0;}
.fw-action-control.fw-style-none{background:transparent;border:none;}

/* FORM FIELD SIZE ENFORCEMENT — answer area is the single sizing shell */
.fw-field.fw-interactive > .fw-ctrl,
.fw-field > .fw-ctrl {
  display:inline-flex !important;
  flex:0 0 auto !important;
  box-sizing:border-box !important;
  vertical-align:middle;
  min-width:0 !important;
  max-width:none !important;
}
.fw-field.fw-choice-field > .fw-ctrl{
  overflow:visible !important;
  align-items:flex-start !important;
}
.fw-field > .fw-ctrl > .fw-live-ctrl {
  width:100% !important;
  min-width:0 !important;
  max-width:none !important;
  box-sizing:border-box !important;
  margin:0 !important;
}
.fw-field > .fw-ctrl > textarea.fw-live-ctrl {
  display:block !important;
  resize:none;
}
.fw-field > .fw-ctrl > input.fw-live-ctrl {
  display:block !important;
}
</style>
</head>
<body>
  ${pageHTMLs.join('\n')}
  <script>
    window.onload = function() {
      setTimeout(function() { window.focus(); window.print(); }, 400);
    };
  <\/script>
</body>
</html>`;

  S.zoom = origZ; applyZoom();

  // Use hidden iframe to avoid popup blocker
  let printFrame = document.getElementById('_scPrintFrame');
  if (printFrame) printFrame.remove();
  printFrame = document.createElement('iframe');
  printFrame.id = '_scPrintFrame';
  printFrame.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;border:none;opacity:0;';
  document.body.appendChild(printFrame);
  const frameDoc = printFrame.contentDocument || printFrame.contentWindow.document;
  frameDoc.open();
  frameDoc.write(htmlDoc);
  frameDoc.close();
  showToast('Opening print dialog…', 'info');
}

/* ═══════════════════════════════════════════════════════
   IMPORT
═══════════════════════════════════════════════════════ */
function openImportModal() {
  if (!_scGate('openImportModal')) return;
  document.getElementById('importStatus').textContent = '';
  document.getElementById('importProg').style.display = 'none';
  document.getElementById('importFill').style.width = '0%';
  document.getElementById('importFill').style.background = 'var(--ui-accent)';
  _pendingImport = null;
  document.getElementById('importChoice').style.display = 'none';
  document.getElementById('uscdPanel').style.display = 'none';
  document.getElementById('importDZ').style.display = '';
  setupDZ('importDZ', 'importFile', f => handleImport(f));
  openMdl('importMdl');
}

// A file is "legacy" if it predates the migration this build knows about —
// either it has no lastLoaded tag at all (pre-versioning file, could be
// anywhere from v1 up) or it's tagged below MIGRATION_BUILD.
function isLegacyFile(data) {
  return !(data && data.meta && typeof data.meta.lastLoaded === 'number' && data.meta.lastLoaded >= MIGRATION_BUILD);
}

let _pendingImport = null; // {data, file} awaiting the user's update/import-direct choice

function handleImport(file) {
  if (!file) return;
  const status = document.getElementById('importStatus');
  const prog   = document.getElementById('importProg');
  const fill   = document.getElementById('importFill');
  const _isU = file.name.toLowerCase().endsWith('.uscd');
  if (!_isU && !file.name.toLowerCase().endsWith('.scd')) {
    status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Only .scd and .uscd files can be imported.'; return;
  }
  if (DOC.opening) { status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Please wait for the current document to finish loading.'; return; }
  if (_isU) { handleUSCDImport(file); return; }
  prog.style.display = 'block'; fill.style.width = '20%';
  status.style.color = 'var(--ui-link)'; status.textContent = 'Reading file…';
  const r = new FileReader();
  r.onload = async e => {
    fill.style.width = '70%';
    try {
      let data = JSON.parse(e.target.result);
      if (data && data.scdEnc) { status.textContent = 'Locked — waiting for key image…'; data = await scdUnlockIfNeeded(data, file.name); }
      if (!data.pages) throw new Error('Not a valid SCD file');

      if (isLegacyFile(data)) {
        _pendingImport = { data, file };
        fill.style.width = '100%';
        status.textContent = '';
        showImportChoice(file);
        return;
      }

      fill.style.width = '90%'; status.textContent = 'Loading…';
      await finishImport(data, file, false);
    } catch(err) {
      fill.style.background = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; fill.style.width = '100%';
      status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Error: ' + err.message;
    }
  };
  r.onerror = () => { status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Failed to read file.'; };
  r.readAsText(file);
}

function showImportChoice(file) {
  document.getElementById('importDZ').style.display = 'none';
  document.getElementById('importProg').style.display = 'none';
  document.getElementById('importChoiceName').textContent = file.name;
  document.getElementById('importChoice').style.display = 'block';
}

function hideImportChoice() {
  document.getElementById('importChoice').style.display = 'none';
  document.getElementById('importDZ').style.display = '';
}

async function importChoiceUpdate() {
  if (!_pendingImport) return;
  const { data, file } = _pendingImport;
  _pendingImport = null;
  hideImportChoice();
  const status = document.getElementById('importStatus');
  const prog   = document.getElementById('importProg');
  prog.style.display = 'block'; prog.querySelector('.prog-fill').style.width = '90%';
  status.style.color = 'var(--ui-link)'; status.textContent = 'Updating & loading…';
  try {
    await finishImport(data, file, true);
  } catch(err) {
    document.getElementById('importFill').style.background = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))';
    status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Error: ' + err.message;
  }
}

async function importChoiceDirect() {
  if (!_pendingImport) return;
  const { data, file } = _pendingImport;
  _pendingImport = null;
  hideImportChoice();
  const status = document.getElementById('importStatus');
  const prog   = document.getElementById('importProg');
  prog.style.display = 'block'; prog.querySelector('.prog-fill').style.width = '90%';
  status.style.color = 'var(--ui-link)'; status.textContent = 'Loading…';
  try {
    await finishImport(data, file, false);
  } catch(err) {
    document.getElementById('importFill').style.background = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))';
    status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Error: ' + err.message;
  }
}

// Shared tail end of import, used whether the file went through the
// legacy-position migration or was loaded as-is. `migrate` runs
// migrateLegacyAbsPositions against the now-rendered DOM before the doc
// is persisted, so the correction is baked into what gets saved to Recents.
async function finishImport(data, file, migrate) {
  const status = document.getElementById('importStatus');
  const fill   = document.getElementById('importFill');

  // Flush current doc before switching
  await DOC.flush();

  // Assign brand-new identity BEFORE loadData so any triggered save hits the right slot
  const newId = genId();
  const importTitle = data.title || file.name.replace(/\.u?scd$/i, '') || 'Imported Document';
  data.title = importTitle;

  _currentDocIsLive  = false;
  _currentDocDriveId = null;
  _currentDocId      = newId;
  DOC.lockedTitle    = importTitle;

  loadData(data);
  if (migrate) {
    await delay(300); // let loadData's rendering (header/margins) settle first
    migrateLegacyAbsPositions(data);
  }
  document.getElementById('docTitle').value = importTitle;

  // Save immediately so it appears in Recents with the correct title
  await DOC.saveLocal();

  if (_defaultSaveLocation === 'drive' && _googleUser) {
    await makeDocLive(_currentDocId);
  }

  _openedFromRecents = true;
  const backBtn = document.getElementById('recBackBtn');
  if (backBtn) backBtn.style.display = 'flex';

  fill.style.width = '100%'; fill.style.background = 'var(--ui-accent)';
  status.style.color = 'var(--ui-link)'; status.textContent = 'Import successful!';
  setTimeout(() => { closeMdl('importMdl'); showToast('Document imported — saved to Recents', 'success'); }, 1200);
}

/* ═══════════════════════════════════════════════════════
   SCD DATA
═══════════════════════════════════════════════════════ */
function collectData() {
  // ── Locked image src list ──
  const lockedSrcs = [];
  S.lockedImgs.forEach(img => { if (img && img.src) lockedSrcs.push(img.src); });
  if (typeof LAZY !== 'undefined' && LAZY._lockSrcs) LAZY._lockSrcs.forEach(u => { if (!lockedSrcs.includes(u)) lockedSrcs.push(u); });

  // ── Embedded fonts ──
  const embeddedFonts = {};
  Object.entries(S.fonts || {}).forEach(([name, dataUrl]) => {
    embeddedFonts[name] = { type: 'file', data: dataUrl };
  });

  return {
    title: getTitle(),
    settings: {
      // ── Margins ──
      margin: (document.getElementById('pageMargin')||{value:'2'}).value,
      marginTop: (document.getElementById('marginTop')||{value:'2'}).value,
      marginBottom: (document.getElementById('marginBottom')||{value:'2'}).value,
      marginLeft: (document.getElementById('marginLeft')||{value:'2'}).value,
      marginRight: (document.getElementById('marginRight')||{value:'2'}).value,
      allowMarginOverride: (typeof MG !== 'undefined') ? MG.allowOverride : true,
      // ── Page background ──
      bgType: (document.getElementById('bgType')||{value:'solid'}).value,
      bgColor: (document.getElementById('bgColor')||{value:'#ffffff'}).value,
      bgColor2: (document.getElementById('bgColor2')||{value:'#e3f0ff'}).value,
      angle: (document.getElementById('gradientAngle')||{value:'135'}).value,
      // ── Typography ──
      spacing: (document.getElementById('lineSpacing')||{value:'1.5'}).value,
      font: S.font || 'Default',
      zoom: S.zoom || 100,
      wordSpacing: (document.getElementById('wordSpacing')||{value:'0'}).value,
      // ── Watermark ──
      watermark: (document.getElementById('watermarkText')||{value:''}).value,
      wmColor: (document.getElementById('wmColor')||{value:'#000000'}).value,
      wmFontSize: (document.getElementById('wmFontSize')||{value:'72'}).value,
      wmPosition: (document.getElementById('wmPosition')||{value:'center'}).value,
      wmBold: !!(document.getElementById('wmBold') && document.getElementById('wmBold').checked),
      wmFont: (document.getElementById('wmFont')||{value:''}).value,
      // ── Page numbering ──
      pnEnabled: !!PN.enabled,
      pnPages: (document.getElementById('pnPages')||{value:''}).value,
      pnStart: (document.getElementById('pnStart')||{value:'1'}).value,
      pnPosition: PN.position || 'top-center',
      pnFormats: [...PN.formats],
      pnSize: (document.getElementById('pnSize')||{value:'11'}).value,
      pnColor: (document.getElementById('pnColor')||{value:'#888888'}).value,
      pnHighlight: (document.getElementById('pnHighlight')||{value:'#ffffff'}).value,
      // ── Custom margins ──
      customMarginsEnabled: !!CMARG.enabled,
      activeMargins: CMARG.active.map(a => ({
        id: a.id, name: a.name, color: a.color,
        pages: a.pages, source: a.source, svg: a.svg,
      })),
      customMargins: CMARG.custom,
      // ── Page ruler / scaling ──
      scalingEnabled: !!(document.getElementById('scalingEnabled') && document.getElementById('scalingEnabled').checked),
      lazyPagesEnabled: !!(typeof LAZY !== 'undefined' && LAZY.enabled),
      lazyPagesManual: !!(typeof LAZY !== 'undefined' && LAZY.manual),
      scaleUnit: SCALE_STATE.unit || 'cm',
      scaleInterval: SCALE_STATE.interval || 1,
      scaleRulerSize: (document.getElementById('scaleRulerSize')||{value:'28'}).value,
      // ── Assistive writing ──
      awSpellCheck: !!(document.getElementById('awSpellCheck') || {checked:false}).checked,
      awWordPred: !!(document.getElementById('awWordPred') || {checked:false}).checked,
      awSentPred: !!(document.getElementById('awSentPred') || {checked:false}).checked,
      awAutoAssist: !!(document.getElementById('awAutoAssist') || {checked:false}).checked,
      awGrammarCheck: !!(document.getElementById('awGrammarCheck') || {checked:false}).checked,
      awOffensive: !!(document.getElementById('awOffensive') || {checked:false}).checked,
      awPlaceholder: !!(document.getElementById('awPlaceholder') || {checked:false}).checked,
      // ── Editor mode ──
      editorMode: VW.mode || 'editing',
      // ── LaTeX color ──
      latexCustomColor: (document.getElementById('latexCustomColor')||{value:'#1976d2'}).value,
      // ── Image locks (by src) ──
      lockedImageSrcs: lockedSrcs,
      // ── Link behaviour ──
      redirPreview: !!(document.getElementById('redirPreviewToggle') || {checked:true}).checked,
    },
    // Scoped to #editorArea on purpose: unscoped document.querySelectorAll here
    // would also pick up any stray .page-content/.page-header-area/.page-footer-area
    // clones left behind elsewhere in the DOM (page-manager thumbnails, orphaned
    // export-render clones), silently duplicating pages in the exported .scd.
    pages: [...document.querySelectorAll('#editorArea .page-content')].map(p => (p._lz != null ? p._lz : p.innerHTML)),
    headers: [...document.querySelectorAll('#editorArea .page-header-area')].map(h => h.innerHTML),
    footers: [...document.querySelectorAll('#editorArea .page-footer-area')].map(f => f.innerHTML),
    pageSizes: pgAllPages().map(p => { const d = pgOf(p); return (d.w === 21 && d.h === 29.7) ? 0 : [d.key, d.w, d.h]; }),
    wmLayers: (typeof wmCollectLayers === 'function') ? wmCollectLayers() : undefined,
    embeddedFonts: Object.keys(embeddedFonts).length > 0 ? embeddedFonts : undefined,
    importedFontLinks: getImportedFontLinks().length > 0 ? getImportedFontLinks() : undefined,
    meta: {
      exportedAt: new Date().toISOString(),
      version: '3.1',
      app: 'Sugarcane Editor',
      pageCount: S.pageCount,
      // Which build last saved this file. Read on import to decide whether
      // the file needs to go through migration before it's safe to load.
      lastLoaded: APP_BUILD,
    },
  };
}
