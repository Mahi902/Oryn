
/* ═══════════════════════════════════════════════════════
   CONVERTER UI LOGIC (scd2pdf / scd2jpg / old2new)
═══════════════════════════════════════════════════════ */
const CONV = {
  mode: null,
  scdData: null,
  fileName: 'document',
  selectedPages: new Set(),
  pageCount: 0,
  resultBlobs: null,   // {blob, name} or array for done page
  resultIsZip: false,
};

function initConverterUI(mode) {
  CONV.mode = mode;
  CONV.scdData = null;
  CONV.selectedPages = new Set();
  CONV.pageCount = 0;

  const titleEl = document.getElementById('conv-upload-title');
  const subEl = document.getElementById('conv-upload-sub');
  const fmt = document.getElementById('conv-file-input');
  fmt.accept = '.scd';

  if (mode === 'pdf') {
    titleEl.innerHTML = '<strong>SCD</strong> to PDF';
    subEl.textContent = 'Upload your Sugarcane document to convert to PDF';
  } else if (mode === 'jpg') {
    titleEl.innerHTML = '<strong>SCD</strong> to JPG';
    subEl.textContent = 'Upload your Sugarcane document to convert to images';
  } else if (mode === 'update') {
    titleEl.innerHTML = '<strong>Update</strong> SCD';
    subEl.textContent = 'Upload an .scd file to update it to the latest version';
  } else if (mode === 'viewer') {
    titleEl.innerHTML = '<strong>SCD</strong> Viewer';
    subEl.textContent = 'Upload your Sugarcane document to view it';
  } else if (mode === 'translate') {
    titleEl.innerHTML = '<strong>SCD</strong> Translate';
    subEl.textContent = 'Upload your Sugarcane document to translate it';
  } else if (mode === 'watermark') {
    titleEl.innerHTML = '<strong>SCD</strong> Watermark';
    subEl.textContent = 'Upload your Sugarcane document to add, change or remove watermarks';
  } else if (mode === 'remake') {
    titleEl.innerHTML = '<strong>Remake</strong> from a picture';
    try { if (window.SCRemake && SCRemake.warmIcons) SCRemake.warmIcons(); } catch (e) { }   // icon shapes get ready while the person picks a file
    subEl.textContent = 'Upload a picture of a document to turn it into an editable one';
    fmt.accept = 'image/*';
    fmt.multiple = true;
  } else if (mode === 'rearrange') {
    titleEl.innerHTML = '<strong>SCD</strong> Merge &amp; Rearrange';
    subEl.textContent = 'Upload one or more Sugarcane documents to merge, choose and rearrange their pages';
    fmt.multiple = true;
    ['add', 'left', 'right'].forEach(k => { document.getElementById('conv-rearr-' + k + '-btn').style.display = ''; });
    document.getElementById('conv-convert-btn').innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg> Merge';
    document.getElementById('conv-select-all-btn').textContent = 'Deselect all';
  }

  /* ── Settings FAB only relevant for pdf/jpg, shown on select page ── */
  const fab = document.getElementById('conv-settings-fab');
  const panelPdf = document.getElementById('conv-settings-panel-pdf');
  const panelJpg = document.getElementById('conv-settings-panel-jpg');
  const panelWm = document.getElementById('conv-settings-panel-wm');
  panelWm.style.display = mode === 'watermark' ? '' : 'none';
  panelPdf.style.display = mode === 'pdf' ? '' : 'none';
  panelJpg.style.display = mode === 'jpg' ? '' : 'none';

  ['apply', 'remove'].forEach(k => { document.getElementById('conv-wm-' + k + '-btn').style.display = mode === 'watermark' ? '' : 'none'; });

  bindConverterEvents();
  convShowPage('upload');
}

let _convEventsBound = false;
function bindConverterEvents() {
  if (_convEventsBound) return;
  _convEventsBound = true;

  const dropZone = document.getElementById('conv-drop-zone');
  const fileInput = document.getElementById('conv-file-input');
  const browseBtn = document.getElementById('conv-browse-btn');

  browseBtn.addEventListener('click', e => { e.stopPropagation(); fileInput.click(); });
  dropZone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', e => {
    if (CONV.mode === 'remake') { window.remakeRun([...e.target.files]); fileInput.value = ''; }
    else if (CONV.mode === 'rearrange') { rearrAddFiles([...e.target.files]); fileInput.value = ''; }
    else if (e.target.files[0]) convHandleFile(e.target.files[0]);
  });
  document.getElementById('conv-rearr-add-btn').addEventListener('click', () => fileInput.click());
  document.getElementById('conv-rearr-left-btn').addEventListener('click', () => rearrMove(-1));
  document.getElementById('conv-rearr-right-btn').addEventListener('click', () => rearrMove(1));

  dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
  dropZone.addEventListener('drop', e => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    if (CONV.mode === 'remake') { window.remakeRun([...e.dataTransfer.files]); return; }
    if (CONV.mode === 'rearrange') { rearrAddFiles([...e.dataTransfer.files]); return; }
    const f = e.dataTransfer.files[0];
    if (f && f.name.toLowerCase().endsWith('.scd')) convHandleFile(f);
    else convToast('Please drop a .scd file');
  });

  /* Settings panel open/close */
  const fab = document.getElementById('conv-settings-fab');
  const overlay = document.getElementById('conv-settings-overlay');
  fab.addEventListener('click', e => {
    e.stopPropagation();
    convSettingsOpen ? convCloseSettings() : convOpenSettings();
  });
  overlay.addEventListener('click', convCloseSettings);

  /* Select all */
  document.getElementById('conv-select-all-btn').addEventListener('click', () => {
    if (CONV.mode === 'rearrange') { rearrSelectAll(); return; }
    const n = CONV.pageCount;
    const allSelected = CONV.selectedPages.size === n;
    const thumbs = document.querySelectorAll('#converterApp .c-page-thumb');
    if (allSelected) {
      CONV.selectedPages.clear();
      thumbs.forEach(t => t.classList.remove('selected'));
    } else {
      for (let i = 1; i <= n; i++) CONV.selectedPages.add(i);
      thumbs.forEach(t => t.classList.add('selected'));
    }
    document.getElementById('conv-convert-btn').disabled = CONV.mode !== 'watermark' && CONV.selectedPages.size === 0;
    convUpdateSelectAllBtn();
  });

  document.getElementById('conv-wm-apply-btn').addEventListener('click', () => convWmEdit(false));
  document.getElementById('conv-wm-remove-btn').addEventListener('click', () => convWmEdit(true));

  /* Convert button */
  document.getElementById('conv-convert-btn').addEventListener('click', convStartConvert);

  /* Done page */
  const filenameInput = document.getElementById('conv-done-filename-input');
  filenameInput.addEventListener('input', () => convResizeInput(filenameInput));

  document.getElementById('conv-download-btn').addEventListener('click', convDownloadResult);
  document.getElementById('conv-done-home-btn').addEventListener('click', convReset);
}

/* ── PAGE NAV ── */
const _convPages = () => ({
  upload: document.getElementById('conv-page-upload'),
  select: document.getElementById('conv-page-select'),
  converting: document.getElementById('conv-page-converting'),
  done: document.getElementById('conv-page-done'),
});
function convShowPage(name) {
  const pages = _convPages();
  Object.values(pages).forEach(p => p.classList.remove('active'));
  pages[name].classList.add('active');
  document.getElementById('conv-settings-fab').style.display =
    (name === 'select' && (CONV.mode === 'pdf' || CONV.mode === 'jpg' || CONV.mode === 'translate' || CONV.mode === 'watermark')) ? 'flex' : 'none';
  convCloseSettings();
}

/* ── SETTINGS PANEL ── */
let convSettingsOpen = false;
function convOpenSettings() {
  convSettingsOpen = true;
  if (CONV.mode === 'watermark') convWmRefresh();
  const panel = CONV.mode === 'pdf'
    ? document.getElementById('conv-settings-panel-pdf')
    : CONV.mode === 'watermark'
    ? document.getElementById('conv-settings-panel-wm')
    : CONV.mode === 'translate'
      ? document.getElementById('conv-settings-panel-translate')
      : document.getElementById('conv-settings-panel-jpg');
  panel.classList.add('open');
  document.getElementById('conv-settings-overlay').classList.add('open');
}
function convCloseSettings() {
  convSettingsOpen = false;
  document.getElementById('conv-settings-panel-pdf').classList.remove('open');
  document.getElementById('conv-settings-panel-jpg').classList.remove('open');
  document.getElementById('conv-settings-panel-wm').classList.remove('open');
  document.getElementById('conv-settings-panel-translate').classList.remove('open');
  document.getElementById('conv-settings-overlay').classList.remove('open');
}

/* ── TOAST ── */
function convToast(msg) {
  const el = document.createElement('div');
  el.className = 'c-toast'; el.textContent = msg;
  document.getElementById('conv-toast-container').appendChild(el);
  setTimeout(() => el.remove(), 2700);
}

/* ── FILE HANDLING ── */
function convHandleFile(file) {
  if (!file.name.toLowerCase().endsWith('.scd')) {
    convToast('Only .scd files are supported');
    return;
  }
  const r = new FileReader();
  r.onload = async e => {
    let data;
    try {
      data = JSON.parse(e.target.result);
      if (data && data.scdEnc) throw new Error('This file is locked — import it into the editor first');
      if (!data || !Array.isArray(data.pages)) throw new Error('Not a valid SCD file');
    } catch (err) {
      convToast('Invalid .scd file: ' + err.message);
      return;
    }
    CONV.scdData = data;
    CONV.fileName = (data.title || file.name.replace(/\.scd$/i, '') || 'document');

    if (CONV.mode === 'viewer') {
      await convOpenViewer(data);
    } else if (CONV.mode === 'update') {
      await convRunUpdate(data);
    } else if (CONV.mode === 'translate') {
      await convLoadForSelection(data); // same page-select UI
    } else {
      await convLoadForSelection(data);
    }
  };
  r.onerror = () => convToast('Failed to read file');
  r.readAsText(file);
}

/* ── VIEWER MODE (#viewerl / #viewerd): the real editor opens read-only, with no editing-mode switch ── */
async function convOpenViewer(data) {
  const app = document.getElementById('converterApp');
  const ls = document.getElementById('loadingScreen');
  // Loader covers the editor while it sets up, so the editing UI is never seen.
  if (ls) ls.style.display = 'flex';
  document.body.classList.add('sc-loader-on', 'viewer-only');
  document.body.classList.remove('converter-mode');
  if (app) app.classList.remove('active');
  loadData(data);
  await delay(400);
  setEditorMode('viewing');
  await delay(500);   // let the viewing-mode transitions finish before revealing
  if (ls) ls.style.display = 'none';
  document.body.classList.remove('sc-loader-on');
}

/* ── LOAD INTO HIDDEN EDITOR + RENDER THUMBNAILS (pdf/jpg/translate modes) ── */
async function convLoadForSelection(data) {
  document.getElementById('conv-doc-name-label').textContent = CONV.fileName + '.scd';
  document.getElementById('conv-doc-meta-label').textContent = 'Loading…';
  document.getElementById('conv-pages-grid').innerHTML = '';
  document.getElementById('conv-convert-btn').disabled = true;

  // Relabel the convert button for translate mode
  const convertBtn = document.getElementById('conv-convert-btn');
  if (CONV.mode === 'translate') {
    convertBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 8l6 6"/><path d="M4 14l6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="M22 22l-5-10-5 10"/><path d="M14 18h6"/></svg> Translate`;
    trInitPanel();
  } else if (CONV.mode === 'watermark') {
    convertBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg> Export SCD`;
    convWmRefresh();
  } else {
    convertBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg> Convert`;
  }

  convShowPage('select');

  // Load the document into the hidden editor (off-screen, reuses real export pipeline)
  loadData(data);
  await delay(400);

  const n = document.querySelectorAll('#editorArea .page').length;
  CONV.pageCount = n;
  CONV.selectedPages = new Set();
  document.getElementById('conv-doc-meta-label').textContent = `${n} page${n !== 1 ? 's' : ''}`;
  document.getElementById('conv-select-all-btn').textContent = 'Select all';

  await convRenderThumbnails(n);
  if (CONV.mode === 'watermark') convertBtn.disabled = false;
}

async function convRenderThumbnails(n) {
  const grid = document.getElementById('conv-pages-grid');
  grid.innerHTML = '';
  const pages = document.querySelectorAll('#editorArea .page');

  const thumbs = [];
  for (let i = 1; i <= n; i++) {
    const thumb = document.createElement('div');
    thumb.className = 'c-page-thumb';
    thumb.dataset.page = i;
    const loadDiv = document.createElement('div');
    loadDiv.className = 'c-loading-canvas';
    const label = document.createElement('div');
    label.className = 'c-thumb-label';
    label.innerHTML = `<span>Page ${i}${CONV.mode === 'watermark' && pages[i - 1].querySelector(':scope > .sc-wm-layer img') ? ' · Watermarked' : ''}</span><span class="c-thumb-check"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg></span>`;
    thumb.appendChild(loadDiv);
    thumb.appendChild(label);
    grid.appendChild(thumb);
    thumb.addEventListener('click', () => convTogglePage(i, thumb));
    thumbs.push({thumb, loadDiv, pageEl: pages[i - 1]});
  }

  // Render thumbnails sequentially using html2canvas at low scale
  for (const {thumb, loadDiv, pageEl} of thumbs) {
    try {
      const canvas = await h2c(pageEl, {
        scale: 0.25, useCORS: true, allowTaint: true,
        backgroundColor: '#ffffff', logging: false,
      });
      thumb.replaceChild(canvas, loadDiv);
    } catch (e) {
      // Leave shimmering placeholder if a page fails to render
    }
  }
}

function convTogglePage(num, el) {
  if (CONV.selectedPages.has(num)) {
    CONV.selectedPages.delete(num);
    el.classList.remove('selected');
  } else {
    CONV.selectedPages.add(num);
    el.classList.add('selected');
  }
  document.getElementById('conv-convert-btn').disabled = CONV.mode !== 'watermark' && CONV.selectedPages.size === 0;
  convUpdateSelectAllBtn();
}

function convUpdateSelectAllBtn() {
  const btn = document.getElementById('conv-select-all-btn');
  btn.textContent = CONV.selectedPages.size === CONV.pageCount ? 'Deselect all' : 'Select all';
}

/* ── CONVERT ── */
async function convStartConvert() {
  if (CONV.mode === 'rearrange') { await rearrMerge(); return; }
  if (CONV.mode === 'watermark') { convWmExport(); return; }
  if (CONV.selectedPages.size === 0) return;

  if (CONV.mode === 'translate') {
    await convRunTranslate();
    return;
  }

  convShowPage('converting');

  const sorted = [...CONV.selectedPages].sort((a, b) => a - b);
  S.exportPageFilter = sorted;

  const convSub = document.getElementById('conv-convert-sub');
  const progressFill = document.getElementById('conv-progress-fill');
  const progressLabel = document.getElementById('conv-progress-label');
  progressFill.style.width = '10%';
  progressLabel.textContent = `0 / ${sorted.length}`;

  try {
    if (CONV.mode === 'pdf') {
      document.getElementById('conv-convert-title').textContent = 'Converting to PDF';
      convSub.textContent = 'Rendering pages…';

      const typeSel = document.getElementById('conv-pdf-type').value; // scanned | native | structured
      const qualitySel = document.getElementById('conv-pdf-quality').value;
      EXP.pdfTech = typeSel;
      EXP.pdfQuality = parseInt(qualitySel) || 100;

      if (typeSel === 'native') {
        await exportPDFNative();
      } else if (typeSel === 'structured') {
        await exportPDFStructured();
      } else {
        await exportPDF();
      }

      progressFill.style.width = '100%';
      progressLabel.textContent = `${sorted.length} / ${sorted.length}`;

      if (!S.pdfBlob) throw new Error('PDF generation failed');
      CONV.resultBlobs = [{blob: S.pdfBlob, name: CONV.fileName + '.pdf'}];
      CONV.resultIsZip = false;
      convShowDone(`${sorted.length} page${sorted.length !== 1 ? 's' : ''}`);

    } else if (CONV.mode === 'jpg') {
      document.getElementById('conv-convert-title').textContent = 'Converting to JPG';
      convSub.textContent = 'Rendering pages…';

      const doZip = document.getElementById('conv-jpg-zip').checked;
      EXP.jpgFmt = 'jpg';
      EXP.jpgBundle = doZip;
      S.exportSilent = true;

      await exportImgWithOpts();

      progressFill.style.width = '100%';
      progressLabel.textContent = `${sorted.length} / ${sorted.length}`;

      const res = S.lastImgExport;
      S.exportSilent = false;
      if (!res || !res.blobs || !res.blobs.length) throw new Error('Image generation failed');

      if (doZip && res.blobs.length > 1 && window.JSZip) {
        convSub.textContent = 'Packaging…';
        const zip = new JSZip();
        res.blobs.forEach(({blob, name}) => zip.file(name, blob));
        const zipBlob = await zip.generateAsync({type: 'blob', compression: 'STORE'});
        CONV.resultBlobs = [{blob: zipBlob, name: CONV.fileName + '_pages.zip'}];
        CONV.resultIsZip = true;
        const sizeMB = (zipBlob.size / 1024 / 1024).toFixed(2);
        convShowDone(`${res.blobs.length} image${res.blobs.length !== 1 ? 's' : ''} · ${sizeMB} MB`);
      } else {
        CONV.resultBlobs = res.blobs;
        CONV.resultIsZip = false;
        convShowDone(`${res.blobs.length} image${res.blobs.length !== 1 ? 's' : ''}`);
      }
    }
  } catch (err) {
    convToast('Conversion failed: ' + err.message);
    convShowPage('select');
  } finally {
    S.exportPageFilter = null;
    S.exportSilent = false;
  }
}

/* ── DONE PAGE ── */
function convShowDone(metaText) {
  const filenameInput = document.getElementById('conv-done-filename-input');
  filenameInput.value = CONV.fileName;
  convResizeInput(filenameInput);
  document.getElementById('conv-done-meta').textContent = metaText;
  convShowPage('done');
}

function convResizeInput(inp) {
  const tmp = document.createElement('span');
  tmp.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font-size:18px;font-weight:500;font-family:DM Sans,sans-serif;';
  tmp.textContent = inp.value || 'x';
  document.body.appendChild(tmp);
  inp.style.width = (tmp.offsetWidth + 4) + 'px';
  document.body.removeChild(tmp);
}

function convDownloadResult() {
  const nameInput = document.getElementById('conv-done-filename-input');
  const name = (nameInput.value.trim() || 'converted');
  if (!CONV.resultBlobs || !CONV.resultBlobs.length) return;

  if (CONV.resultBlobs.length === 1) {
    const {blob, name: origName} = CONV.resultBlobs[0];
    const ext = origName.slice(origName.lastIndexOf('.'));
    dlBlob(blob, name + ext);
    convToast('Download started');
  } else {
    CONV.resultBlobs.forEach(({blob, name: origName}, idx) => {
      setTimeout(() => {
        const m = origName.match(/(_page\d+\.\w+)$/);
        const suffix = m ? m[1] : ('_' + origName);
        dlBlob(blob, name + suffix);
      }, idx * 120);
    });
    convToast(`Downloading ${CONV.resultBlobs.length} file${CONV.resultBlobs.length !== 1 ? 's' : ''}`);
  }
}

function convReset() {
  CONV.scdData = null;
  CONV.selectedPages = new Set();
  CONV.pageCount = 0;
  CONV.resultBlobs = null;
  REARR.files = [];
  document.getElementById('conv-file-input').value = '';
  document.getElementById('conv-pages-grid').innerHTML = '';
  resetPages();
  convShowPage('upload');
}

/* ═══════════════════════════════════════════════════════
   MERGE & REARRANGE  (rearrangel / rearranged)
   Several .scd files -> one page grid: click to keep/drop a page,
   drag (or Move left/right) to reorder, Merge -> one .scd file.
═══════════════════════════════════════════════════════ */
const REARR = { files: [], queue: Promise.resolve(), drag: null };

function rearrGrid() { return document.getElementById('conv-pages-grid'); }
function rearrThumbs() { return [...rearrGrid().querySelectorAll('.c-page-thumb')]; }

function rearrAddFiles(files) {
  const scd = files.filter(f => f.name.toLowerCase().endsWith('.scd'));
  if (files.length && scd.length < files.length) convToast('Only .scd files are supported');
  scd.forEach(f => { REARR.queue = REARR.queue.then(() => rearrReadFile(f)).catch(err => convToast(err.message)); });
}

function rearrReadFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error('Failed to read ' + file.name));
    r.onload = async e => {
      let data;
      try {
        data = JSON.parse(e.target.result);
        if (data && data.scdEnc) throw new Error('locked — import it into the editor first');
        if (!data || !Array.isArray(data.pages)) throw new Error('not a valid SCD file');
      } catch (err) { reject(new Error(file.name + ': ' + err.message)); return; }
      try { await rearrLoadDoc(file, data); resolve(); } catch (err) { reject(new Error(file.name + ': ' + err.message)); }
    };
    r.readAsText(file);
  });
}

async function rearrLoadDoc(file, data) {
  // Load into the hidden editor, then re-collect so old files are migrated to the current format.
  loadData(data);
  migrateLegacyAbsPositions(data);
  await delay(400);
  const norm = collectData();
  const rec = { name: file.name.replace(/\.scd$/i, ''), title: data.title || file.name.replace(/\.scd$/i, ''), data: norm };
  REARR.files.push(rec);
  convShowPage('select');

  const grid = rearrGrid();
  const pageEls = document.querySelectorAll('#editorArea .page');
  const n = Math.min(norm.pages.length, pageEls.length);
  const thumbs = [];
  for (let i = 0; i < n; i++) {
    const thumb = document.createElement('div');
    thumb.className = 'c-page-thumb selected';
    thumb.draggable = true;
    thumb._item = { file: rec, idx: i };
    const loadDiv = document.createElement('div');
    loadDiv.className = 'c-loading-canvas';
    const label = document.createElement('div');
    label.className = 'c-thumb-label';
    label.title = rec.name + ' · page ' + (i + 1);
    const nm = rec.name.length > 14 ? rec.name.slice(0, 13) + '…' : rec.name;
    label.innerHTML = '<span></span><span class="c-thumb-check"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg></span>';
    label.firstChild.textContent = nm + ' · ' + (i + 1);
    thumb.appendChild(loadDiv);
    thumb.appendChild(label);
    grid.appendChild(thumb);
    thumb.addEventListener('click', () => { thumb.classList.toggle('selected'); rearrUpdateMeta(); });
    thumb.addEventListener('dragstart', ev => { REARR.drag = thumb; ev.dataTransfer.effectAllowed = 'move'; try { ev.dataTransfer.setData('text/plain', ''); } catch (_) {} });
    thumb.addEventListener('dragend', () => { REARR.drag = null; rearrThumbs().forEach(t => t.style.borderColor = ''); });
    thumb.addEventListener('dragover', ev => {
      if (!REARR.drag || REARR.drag === thumb) return;
      ev.preventDefault();
      thumb.style.borderColor = 'var(--c-accent)';
    });
    thumb.addEventListener('dragleave', () => { thumb.style.borderColor = ''; });
    thumb.addEventListener('drop', ev => {
      ev.preventDefault();
      thumb.style.borderColor = '';
      const d = REARR.drag;
      if (!d || d === thumb) return;
      const all = rearrThumbs();
      if (all.indexOf(d) < all.indexOf(thumb)) thumb.after(d); else grid.insertBefore(d, thumb);
    });
    thumbs.push({ thumb, loadDiv, pageEl: pageEls[i] });
  }
  rearrUpdateMeta();

  for (const { thumb, loadDiv, pageEl } of thumbs) {
    try {
      const canvas = await h2c(pageEl, { scale: 0.25, useCORS: true, allowTaint: true, backgroundColor: '#ffffff', logging: false });
      thumb.replaceChild(canvas, loadDiv);
    } catch (e) { /* leave placeholder */ }
  }
}

function rearrUpdateMeta() {
  const all = rearrThumbs();
  const sel = all.filter(t => t.classList.contains('selected')).length;
  document.getElementById('conv-doc-name-label').textContent = 'Merge & rearrange';
  document.getElementById('conv-doc-meta-label').textContent =
    `${REARR.files.length} file${REARR.files.length !== 1 ? 's' : ''} · ${sel} of ${all.length} pages kept`;
  document.getElementById('conv-convert-btn').disabled = sel === 0;
  document.getElementById('conv-select-all-btn').textContent = sel === all.length ? 'Deselect all' : 'Select all';
}

function rearrSelectAll() {
  const all = rearrThumbs();
  const allSel = all.every(t => t.classList.contains('selected'));
  all.forEach(t => t.classList.toggle('selected', !allSel));
  rearrUpdateMeta();
}

function rearrMove(dir) {
  const grid = rearrGrid();
  const all = rearrThumbs();
  if (dir < 0) {
    all.forEach(el => {
      const prev = el.previousElementSibling;
      if (el.classList.contains('selected') && prev && !prev.classList.contains('selected')) grid.insertBefore(el, prev);
    });
  } else {
    all.reverse().forEach(el => {
      const next = el.nextElementSibling;
      if (el.classList.contains('selected') && next && !next.classList.contains('selected')) grid.insertBefore(next, el);
    });
  }
}

async function rearrMerge() {
  const items = rearrThumbs().filter(t => t.classList.contains('selected')).map(t => t._item);
  if (!items.length) return;
  convShowPage('converting');
  document.getElementById('conv-convert-title').textContent = 'Merging documents';
  document.getElementById('conv-convert-sub').textContent = 'Building file…';
  document.getElementById('conv-progress-fill').style.width = '40%';
  document.getElementById('conv-progress-label').textContent = `0 / ${items.length}`;
  await delay(50);
  try {
    const used = [...new Set(items.map(it => it.file))];
    const base = items[0].file.data;
    const out = Object.assign({}, base, { settings: Object.assign({}, base.settings) });
    out.pages = []; out.headers = []; out.footers = []; out.pageSizes = []; const wml = [];
    items.forEach(({ file, idx }) => {
      const d = file.data;
      out.pages.push(d.pages[idx]);
      out.headers.push((d.headers || [])[idx] || '');
      out.footers.push((d.footers || [])[idx] || '');
      out.pageSizes.push((d.pageSizes || [])[idx] || 0);
      wml.push((d.wmLayers || [])[idx] || '');
    });
    out.wmLayers = wml.some(Boolean) ? wml : undefined;
    const fonts = {};
    used.forEach(f => Object.assign(fonts, f.data.embeddedFonts || {}));
    out.embeddedFonts = Object.keys(fonts).length ? fonts : undefined;
    const links = [], seen = new Set();
    used.forEach(f => (f.data.importedFontLinks || []).forEach(l => { const k = JSON.stringify(l); if (!seen.has(k)) { seen.add(k); links.push(l); } }));
    out.importedFontLinks = links.length ? links : undefined;
    const title = used.length === 1 ? used[0].title : 'merged';
    out.title = title;
    out.meta = Object.assign({}, base.meta, { exportedAt: new Date().toISOString(), pageCount: out.pages.length });

    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/x-sugarcane-document' });
    document.getElementById('conv-progress-fill').style.width = '100%';
    document.getElementById('conv-progress-label').textContent = `${items.length} / ${items.length}`;
    CONV.fileName = title;
    CONV.resultBlobs = [{ blob, name: title + '.scd' }];
    CONV.resultIsZip = false;
    convShowDone(`${items.length} page${items.length !== 1 ? 's' : ''} from ${used.length} file${used.length !== 1 ? 's' : ''}`);
  } catch (err) {
    convToast('Merge failed: ' + err.message);
    convShowPage('select');
  }
}

/* ═══════════════════════════════════════════════════════
   WATERMARK  (watermarkl / watermarkd)
   Pick pages, choose a preset + opacity in Settings, Add / change or
   Remove, then Export SCD.
═══════════════════════════════════════════════════════ */
let _convWmBound = false;
async function convWmRefresh() {
  if (!_convWmBound) {
    _convWmBound = true;
    const op = document.getElementById('conv-wm-opacity');
    op.addEventListener('input', () => { document.getElementById('conv-wm-opval').textContent = op.value + '%'; });
    document.getElementById('conv-wm-new-btn').addEventListener('click', () => {
      const dark = document.getElementById('converterApp').getAttribute('data-theme') === 'dark';
      if (!window.open(location.pathname + '#newwatermark' + (dark ? 'd' : 'l'), '_blank')) convToast('Allow pop-ups to create a watermark');
    });
    window.addEventListener('focus', () => { if (CONV.mode === 'watermark') convWmRefresh(); });
    try { new BroadcastChannel('scWatermarks').onmessage = () => convWmRefresh(); } catch (e) {}
  }
  const sel = document.getElementById('conv-wm-preset');
  const keep = sel.value;
  let list = [];
  try { list = await wmDbAll(); } catch (e) {}
  sel.innerHTML = '';
  if (!list.length) {
    const o = document.createElement('option'); o.value = ''; o.textContent = 'None saved yet'; sel.appendChild(o);
  }
  list.forEach(p => { const o = document.createElement('option'); o.value = p.id; o.textContent = p.name; sel.appendChild(o); });
  if (keep && list.some(p => p.id === keep)) sel.value = keep;
  CONV.wmList = list;
}

/* Add/replace or remove on the selected pages, then stay on the grid so more pages can be edited */
async function convWmEdit(remove) {
  if (!CONV.selectedPages.size) { convToast('Select one or more pages first'); return; }
  const rec = (CONV.wmList || []).find(p => p.id === document.getElementById('conv-wm-preset').value);
  if (!remove && !rec) { convToast('Choose a watermark in Settings first'); convOpenSettings(); return; }
  const all = pgAllPages();
  const targets = [...CONV.selectedPages].map(n => all[n - 1]).filter(Boolean);
  const op = Math.max(0.05, Math.min(1, (+document.getElementById('conv-wm-opacity').value || 20) / 100));
  try {
    if (!remove) await _wmBake(rec, op); // fail before anything is removed
    let had = 0;
    targets.forEach(p => { const l = _wmLayer(p, false); if (l) { had++; l.remove(); } });
    if (!remove) await wmApplyTo(rec, targets, op);
    else if (!had) { convToast('No watermark on the selected pages'); return; }
    CONV.selectedPages.clear();
    convUpdateSelectAllBtn();
    await convRenderThumbnails(CONV.pageCount);
    convToast(remove ? 'Watermark removed' : 'Watermark applied');
  } catch (err) {
    convToast('Watermark failed: ' + err.message);
  }
}

function convWmExport() {
  const out = collectData();
  out.title = (CONV.scdData && CONV.scdData.title) || CONV.fileName;
  const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/x-sugarcane-document' });
  CONV.resultBlobs = [{ blob, name: CONV.fileName + '.scd' }];
  CONV.resultIsZip = false;
  convShowDone(`${CONV.pageCount} page${CONV.pageCount !== 1 ? 's' : ''}`);
}

/* ── OLD2NEW: UPDATE SCD TO LATEST VERSION ── */
async function convRunUpdate(data) {
  convShowPage('converting');
  document.getElementById('conv-convert-title').textContent = 'Updating document';
  document.getElementById('conv-convert-sub').textContent = 'Reading file…';
  document.getElementById('conv-progress-fill').style.width = '20%';
  document.getElementById('conv-progress-label').textContent = '';

  try {
    // Load into the hidden editor — loadData fills the live editor state with
    // whatever the file provides, leaving current defaults for anything missing.
    loadData(data);
    await delay(500);

    // Correct free-floating element positions from files saved under the
    // old .page anchor, whatever version they came from.
    migrateLegacyAbsPositions(data);

    document.getElementById('conv-convert-sub').textContent = 'Rebuilding document…';
    document.getElementById('conv-progress-fill').style.width = '70%';
    await delay(150);

    // Re-collect: this re-serializes the document with every field the current
    // editor version expects, filling in anything that was missing or outdated,
    // and stamping the current format version.
    const updated = collectData();
    updated.title = data.title || CONV.fileName;

    const json = JSON.stringify(updated, null, 2);
    const blob = new Blob([json], {type: 'application/x-sugarcane-document'});

    document.getElementById('conv-progress-fill').style.width = '100%';
    document.getElementById('conv-progress-label').textContent = '';

    CONV.resultBlobs = [{blob, name: CONV.fileName + '.scd'}];
    CONV.resultIsZip = false;
    convShowDone(`Updated to format v${updated.meta.version}`);
  } catch (err) {
    convToast('Update failed: ' + err.message);
    convShowPage('upload');
  }
}

/* ═══════════════════════════════════════════════════════
   TRANSLATE TOOL  (scd2translatel / scd2translated)
   Uses MyMemory API (same as the in-editor translate modal).
   Language detection uses franc-min (CDN, no API key needed).
═══════════════════════════════════════════════════════ */

/* franc-min maps ISO 639-3 codes; we need display names.
   Subset covering MyMemory-supported languages. */
const TR_ISO3_TO_DISPLAY = {
  afr:'Afrikaans', sqi:'Albanian', amh:'Amharic', ara:'Arabic',
  hye:'Armenian', aze:'Azerbaijani', eus:'Basque', bel:'Belarusian',
  ben:'Bengali', bos:'Bosnian', bul:'Bulgarian', cat:'Catalan',
  zho:'Chinese (Simplified)', hrv:'Croatian', ces:'Czech', dan:'Danish',
  nld:'Dutch', eng:'English', epo:'Esperanto', est:'Estonian',
  fin:'Finnish', fra:'French', glg:'Galician', kat:'Georgian',
  deu:'German', ell:'Greek', guj:'Gujarati', hat:'Haitian Creole',
  hau:'Hausa', heb:'Hebrew', hin:'Hindi', hun:'Hungarian',
  isl:'Icelandic', ibo:'Igbo', ind:'Indonesian', gle:'Irish',
  ita:'Italian', jpn:'Japanese', kan:'Kannada', kaz:'Kazakh',
  khm:'Khmer', kor:'Korean', kur:'Kurdish', lao:'Lao',
  lat:'Latin', lav:'Latvian', lit:'Lithuanian', mkd:'Macedonian',
  mlg:'Malagasy', msa:'Malay', mal:'Malayalam', mlt:'Maltese',
  mri:'Maori', mar:'Marathi', mon:'Mongolian', nep:'Nepali',
  nor:'Norwegian', fas:'Persian', pol:'Polish', por:'Portuguese',
  pan:'Punjabi', ron:'Romanian', rus:'Russian', srp:'Serbian',
  sin:'Sinhala', slk:'Slovak', slv:'Slovenian', som:'Somali',
  spa:'Spanish', swa:'Swahili', swe:'Swedish', tgl:'Tagalog',
  tam:'Tamil', tel:'Telugu', tha:'Thai', tur:'Turkish',
  ukr:'Ukrainian', urd:'Urdu', uzb:'Uzbek', vie:'Vietnamese',
  cym:'Welsh', xho:'Xhosa', yid:'Yiddish', yor:'Yoruba', zul:'Zulu',
};

/* MyMemory ISO 639-1 codes */
const TR_LANG_MAP = {
  'Afrikaans':'af','Albanian':'sq','Amharic':'am','Arabic':'ar',
  'Armenian':'hy','Azerbaijani':'az','Basque':'eu','Belarusian':'be',
  'Bengali':'bn','Bosnian':'bs','Bulgarian':'bg','Catalan':'ca',
  'Chinese (Simplified)':'zh-CN','Chinese (Traditional)':'zh-TW',
  'Croatian':'hr','Czech':'cs','Danish':'da','Dutch':'nl',
  'English':'en','Esperanto':'eo','Estonian':'et','Finnish':'fi',
  'French':'fr','Galician':'gl','Georgian':'ka','German':'de',
  'Greek':'el','Gujarati':'gu','Haitian Creole':'ht','Hausa':'ha',
  'Hebrew':'iw','Hindi':'hi','Hungarian':'hu','Icelandic':'is',
  'Igbo':'ig','Indonesian':'id','Irish':'ga','Italian':'it',
  'Japanese':'ja','Kannada':'kn','Kazakh':'kk','Khmer':'km',
  'Korean':'ko','Kurdish':'ku','Lao':'lo','Latin':'la',
  'Latvian':'lv','Lithuanian':'lt','Macedonian':'mk','Malagasy':'mg',
  'Malay':'ms','Malayalam':'ml','Maltese':'mt','Maori':'mi',
  'Marathi':'mr','Mongolian':'mn','Nepali':'ne','Norwegian':'no',
  'Persian':'fa','Polish':'pl','Portuguese':'pt','Punjabi':'pa',
  'Romanian':'ro','Russian':'ru','Serbian':'sr','Sinhala':'si',
  'Slovak':'sk','Slovenian':'sl','Somali':'so','Spanish':'es',
  'Swahili':'sw','Swedish':'sv','Tagalog':'tl','Tamil':'ta',
  'Telugu':'te','Thai':'th','Turkish':'tr','Ukrainian':'uk',
  'Urdu':'ur','Uzbek':'uz','Vietnamese':'vi','Welsh':'cy',
  'Xhosa':'xh','Yiddish':'yi','Yoruba':'yo','Zulu':'zu',
};
const TR_LANGUAGES = Object.keys(TR_LANG_MAP).sort();

/* Translate state */
const TR = { pairs: [], skipLangs: [] };
let _trPanelInited = false;
let _francLoaded = false;

/* Load franc-min from the bundled local copy (vendor/franc-min.min.js) */
async function trLoadFranc() {
  if (_francLoaded || window.franc) { _francLoaded = true; return; }
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/franc-min.min.js';
    s.onload = () => { _francLoaded = true; resolve(); };
    s.onerror = () => reject(new Error('Could not load franc-min'));
    document.head.appendChild(s);
  });
}

/* Init the translate settings panel (called once when translate file loads) */
function trInitPanel() {
  if (_trPanelInited) { trRenderPairs(); trRenderSkipChips(); return; }
  _trPanelInited = true;

  // Populate skip dropdown
  const skipSel = document.getElementById('conv-tr-skip-select');
  TR_LANGUAGES.forEach(lang => {
    const o = document.createElement('option');
    o.value = lang; o.textContent = lang;
    skipSel.appendChild(o);
  });

  document.getElementById('conv-tr-add-pair-btn').addEventListener('click', () => {
    TR.pairs.push({from: 'Auto-detect', to: 'English'});
    trRenderPairs();
  });

  document.getElementById('conv-tr-skip-add-btn').addEventListener('click', () => {
    const sel = document.getElementById('conv-tr-skip-select');
    const lang = sel.value;
    if (!lang || TR.skipLangs.includes(lang)) return;
    TR.skipLangs.push(lang);
    trRenderSkipChips();
    sel.value = '';
  });

  document.getElementById('conv-tr-scan-btn').addEventListener('click', trScanLanguages);

  trRenderPairs();
  trRenderSkipChips();
}

function trRenderPairs() {
  const container = document.getElementById('conv-tr-pairs');
  container.innerHTML = '';

  if (!TR.pairs.length) {
    container.innerHTML = '<div style="font-size:11px;color:var(--c-text3);padding:2px 0 4px">No pairs yet — add one or scan.</div>';
    return;
  }

  const fromOptions = ['Auto-detect', ...TR_LANGUAGES];

  TR.pairs.forEach((pair, idx) => {
    const row = document.createElement('div');
    row.className = 'c-tr-pair-row';

    const fromSel = document.createElement('select');
    fromSel.className = 'c-tr-mini-select';
    fromOptions.forEach(l => {
      const o = document.createElement('option');
      o.value = l; o.textContent = l;
      if (l === pair.from) o.selected = true;
      fromSel.appendChild(o);
    });
    fromSel.addEventListener('change', () => { TR.pairs[idx].from = fromSel.value; });

    const arrow = document.createElement('div');
    arrow.className = 'c-tr-arrow';
    arrow.textContent = '→';

    const toSel = document.createElement('select');
    toSel.className = 'c-tr-mini-select';
    TR_LANGUAGES.forEach(l => {
      const o = document.createElement('option');
      o.value = l; o.textContent = l;
      if (l === pair.to) o.selected = true;
      toSel.appendChild(o);
    });
    toSel.addEventListener('change', () => { TR.pairs[idx].to = toSel.value; });

    const del = document.createElement('button');
    del.className = 'c-tr-del-btn';
    del.title = 'Remove';
    del.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
    del.addEventListener('click', () => { TR.pairs.splice(idx, 1); trRenderPairs(); });

    row.appendChild(fromSel);
    row.appendChild(arrow);
    row.appendChild(toSel);
    row.appendChild(del);
    container.appendChild(row);
  });
}

function trRenderSkipChips() {
  const container = document.getElementById('conv-tr-skip-chips');
  container.innerHTML = '';
  TR.skipLangs.forEach((lang, idx) => {
    const chip = document.createElement('div');
    chip.className = 'c-tr-chip';
    chip.innerHTML = `<span>${lang}</span>`;
    const del = document.createElement('button');
    del.className = 'c-tr-chip-del';
    del.innerHTML = `<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
    del.addEventListener('click', () => { TR.skipLangs.splice(idx, 1); trRenderSkipChips(); });
    chip.appendChild(del);
    container.appendChild(chip);
  });
}

/* Scan: use franc-min to detect languages across all pages, then auto-add pairs */
async function trScanLanguages() {
  const btn = document.getElementById('conv-tr-scan-btn');
  btn.disabled = true;
  btn.textContent = '…';

  try {
    await trLoadFranc();

    const SKIP_TAGS = new Set(['SCRIPT','STYLE','NOSCRIPT']);
    const pages = document.querySelectorAll('#editorArea .page-content');
    const detected = new Set();

    pages.forEach(pg => {
      // Collect text chunks per page
      const walker = document.createTreeWalker(pg, NodeFilter.SHOW_TEXT, {
        acceptNode(n) {
          const tag = n.parentNode?.tagName?.toUpperCase() || '';
          if (SKIP_TAGS.has(tag)) return NodeFilter.FILTER_REJECT;
          return n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        }
      });
      let chunk = '', node;
      while ((node = walker.nextNode())) {
        chunk += node.nodeValue + ' ';
        if (chunk.length > 600) break;
      }
      if (!chunk.trim()) return;

      // franc returns ISO 639-3
      const iso3 = window.franc(chunk.trim().slice(0, 500));
      if (iso3 && iso3 !== 'und') {
        const display = TR_ISO3_TO_DISPLAY[iso3];
        if (display) detected.add(display);
      }
    });

    let added = 0;
    detected.forEach(lang => {
      const paired = TR.pairs.some(p => p.from === lang);
      const skipped = TR.skipLangs.includes(lang);
      if (!paired && !skipped) {
        const defaultTo = lang === 'English' ? 'Bengali' : 'English';
        TR.pairs.push({from: lang, to: defaultTo});
        added++;
      }
    });

    trRenderPairs();
    if (detected.size) {
      convToast(`Detected: ${[...detected].join(', ')}${added ? ` · +${added} pair${added !== 1 ? 's' : ''}` : ''}`);
    } else {
      convToast('No languages detected — add pairs manually');
    }
  } catch(e) {
    convToast('Scan failed: ' + e.message);
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg> Scan`;
  }
}

/* ── MyMemory helpers (mirrors doTranslateDocument logic) ── */
async function trMMTranslate(text, langPair) {
  const trimmed = text.trim();
  if (!trimmed) return text;
  if (trimmed.length > 490) return trTranslateLong(trimmed, langPair);
  const url = 'https://api.mymemory.translated.net/get'
    + '?q=' + encodeURIComponent(trimmed)
    + '&langpair=' + encodeURIComponent(langPair);
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('MyMemory HTTP ' + resp.status);
  const json = await resp.json();
  const status = parseInt(json.responseStatus, 10);
  if (status === 429 || (json.responseDetails && json.responseDetails.includes('LIMIT')))
    throw new Error('Rate limited — please wait a moment');
  if (status !== 200 && status !== 0)
    throw new Error('MyMemory ' + status + ': ' + (json.responseDetails || ''));
  const out = json.responseData?.translatedText;
  if (!out) throw new Error(json.responseDetails || 'Empty MyMemory response');
  return text.match(/^\s*/)[0] + out + text.match(/\s*$/)[0];
}

async function trTranslateLong(text, langPair) {
  const pieces = [];
  let remaining = text;
  while (remaining.length > 0) {
    if (remaining.length <= 490) { pieces.push(remaining); break; }
    let cut = 490;
    const sentEnd = Math.max(remaining.lastIndexOf('. ', cut), remaining.lastIndexOf('! ', cut), remaining.lastIndexOf('? ', cut));
    if (sentEnd > 200) cut = sentEnd + 1;
    else { const sp = remaining.lastIndexOf(' ', cut); if (sp > 200) cut = sp; }
    pieces.push(remaining.slice(0, cut));
    remaining = remaining.slice(cut).replace(/^\s+/, '');
  }
  const results = [];
  for (const piece of pieces) {
    const url = 'https://api.mymemory.translated.net/get'
      + '?q=' + encodeURIComponent(piece)
      + '&langpair=' + encodeURIComponent(langPair);
    try {
      const r = await fetch(url);
      const j = await r.json();
      const t = j.responseData?.translatedText;
      results.push(t && t.trim().toLowerCase() !== piece.toLowerCase() ? t : piece);
    } catch(e) { results.push(piece); }
    await new Promise(r => setTimeout(r, 150));
  }
  return results.join(' ');
}

/* Walk text nodes in a page and translate the ones that match */
async function trTranslatePage(pageEl, pair, fillEl, subEl, totalNodes, nodesDone) {
  const fromCode = pair.from === 'Auto-detect' ? '' : (TR_LANG_MAP[pair.from] || pair.from.toLowerCase().slice(0, 2));
  const toCode = TR_LANG_MAP[pair.to] || pair.to.toLowerCase().slice(0, 2);
  const langPair = fromCode + '|' + toCode;

  const SKIP_TAGS = new Set(['SCRIPT','STYLE','NOSCRIPT']);
  const walker = document.createTreeWalker(pageEl, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const tag = n.parentNode?.tagName?.toUpperCase() || '';
      if (SKIP_TAGS.has(tag)) return NodeFilter.FILTER_REJECT;
      return n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    }
  });
  const nodes = [];
  let n;
  while ((n = walker.nextNode())) nodes.push(n);

  let translated = 0, failed = 0;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const orig = node.nodeValue;

    // Skip detection: use franc to check if text is in skip list
    if (TR.skipLangs.length && window.franc) {
      const iso3 = window.franc(orig.trim().slice(0, 200));
      if (iso3 && iso3 !== 'und') {
        const display = TR_ISO3_TO_DISPLAY[iso3];
        if (display && TR.skipLangs.includes(display)) {
          nodesDone++;
          fillEl.style.width = Math.round((nodesDone / Math.max(totalNodes, 1)) * 100) + '%';
          await new Promise(r => setTimeout(r, 20));
          continue;
        }
      }
    }

    try {
      node.nodeValue = await trMMTranslate(orig, langPair);
      translated++;
    } catch(e) {
      failed++;
      subEl.textContent = `Warning: ${e.message}`;
      await new Promise(r => setTimeout(r, 600));
    }
    nodesDone++;
    fillEl.style.width = Math.round((nodesDone / Math.max(totalNodes, 1)) * 100) + '%';
    await new Promise(r => setTimeout(r, 150));
  }
  return { translated, failed, nodesDone };
}

/* ── Main translate runner ── */
async function convRunTranslate() {
  if (!TR.pairs.length) { convToast('Add at least one translation pair in settings'); return; }
  for (const p of TR.pairs) {
    if (p.from !== 'Auto-detect' && p.from === p.to) {
      convToast(`"${p.from}" → "${p.to}" is the same language`); return;
    }
  }

  // Load franc before starting (so there's no mid-translation delay)
  if (TR.skipLangs.length) {
    try { await trLoadFranc(); } catch(e) { /* proceed without skip detection */ }
  }

  convShowPage('converting');
  const titleEl  = document.getElementById('conv-convert-title');
  const subEl    = document.getElementById('conv-convert-sub');
  const fillEl   = document.getElementById('conv-progress-fill');
  const lblEl    = document.getElementById('conv-progress-label');

  titleEl.textContent = 'Translating document';
  subEl.textContent   = 'Preparing…';
  fillEl.style.width  = '0%';
  lblEl.textContent   = '';

  try {
    const sorted    = [...CONV.selectedPages].sort((a, b) => a - b);
    const allPages  = [...document.querySelectorAll('#editorArea .page-content')];
    const selPages  = sorted.map(i => allPages[i - 1]).filter(Boolean);

    // Count nodes
    const SKIP_TAGS = new Set(['SCRIPT','STYLE','NOSCRIPT']);
    function countNodes(el) {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
        acceptNode(nd) {
          const t = nd.parentNode?.tagName?.toUpperCase() || '';
          if (SKIP_TAGS.has(t)) return NodeFilter.FILTER_REJECT;
          return nd.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        }
      });
      let c = 0; while (w.nextNode()) c++; return c;
    }
    const totalNodes = selPages.reduce((s, pg) => s + countNodes(pg), 0) * TR.pairs.length;
    let nodesDone = 0, totalTranslated = 0, totalFailed = 0;

    for (let pi = 0; pi < TR.pairs.length; pi++) {
      const pair = TR.pairs[pi];
      for (let pgi = 0; pgi < selPages.length; pgi++) {
        const pageNum = sorted[pgi];
        subEl.textContent = `Pair ${pi + 1}/${TR.pairs.length}: ${pair.from} → ${pair.to} · Page ${pageNum}`;
        lblEl.textContent = `${pi * selPages.length + pgi + 1} / ${TR.pairs.length * selPages.length}`;

        const res = await trTranslatePage(selPages[pgi], pair, fillEl, subEl, totalNodes, nodesDone);
        nodesDone     = res.nodesDone;
        totalTranslated += res.translated;
        totalFailed   += res.failed;
      }
    }

    fillEl.style.width = '98%';
    subEl.textContent  = 'Saving…';

    const updated = collectData();
    updated.title = (CONV.scdData.title || CONV.fileName) + ' (translated)';
    const blob = new Blob([JSON.stringify(updated, null, 2)], {type: 'application/x-sugarcane-document'});

    fillEl.style.width = '100%';
    lblEl.textContent  = '';

    CONV.resultBlobs = [{blob, name: CONV.fileName + '_translated.scd'}];
    CONV.resultIsZip = false;

    const pairDesc = TR.pairs.map(p => `${p.from} → ${p.to}`).join(', ');
    convShowDone(`${sorted.length} page${sorted.length !== 1 ? 's' : ''} · ${pairDesc}`);
  } catch(err) {
    convToast('Translation failed: ' + err.message);
    convShowPage('select');
  }
}
