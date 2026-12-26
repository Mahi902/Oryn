'use strict';
/* ── Optional PDF expiration (OpenAction JavaScript) ─────────────────────
   Embeds a script that runs on open: if now > expiry it alerts "expired"
   and closes the document. Runs before encryption so it is encrypted too. */
async function applyPdfExpiry(bytes, expMs) {
  const PDFLib = window.PDFLib;
  if (!PDFLib) throw new Error('pdf-lib failed to load');
  const { PDFDocument, PDFName, PDFString, PDFArray, PDFDict } = PDFLib;
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context;
  const N = (x) => PDFName.of(x);

  /* 1) Put ALL page content + annotations on one layer (OCG). When expired,
        the script switches the layer off, so nothing is visible after "OK". */
  const ocg = ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of('Content') }));
  const ocProps = doc.catalog.lookupMaybe(N('OCProperties'), PDFDict);
  if (ocProps) {
    let arr = ocProps.lookupMaybe(N('OCGs'), PDFArray);
    if (!arr) { arr = ctx.obj([]); ocProps.set(N('OCGs'), arr); }
    arr.push(ocg);
    let d = ocProps.lookupMaybe(N('D'), PDFDict);
    if (!d) { d = ctx.obj({}); ocProps.set(N('D'), d); }
    let lk = d.lookupMaybe(N('Locked'), PDFArray);
    if (!lk) { lk = ctx.obj([]); d.set(N('Locked'), lk); }
    lk.push(ocg);
  } else {
    doc.catalog.set(N('OCProperties'), ctx.obj({
      OCGs: [ocg],
      D: { Order: [ocg], Locked: [ocg], ON: [ocg] }
    }));
  }
  const snapJs = "if(new Date().getTime()>" + Math.floor(expMs) + "){try{if(this.pageNum!==0){this.pageNum=0;}}catch(e){}}";
  /* Visible notice on every page (works in every viewer) */
  let stampFont = null;
  try {
    stampFont = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
    const stamp = 'Valid until ' + new Date(expMs).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    for (const pg of doc.getPages()) {
      pg.drawText(stamp, { x: 12, y: 8, size: 8, font: stampFont, color: PDFLib.rgb(0.45, 0.45, 0.45) });
    }
  } catch (e) { console.warn('[expiry stamp]', e); }
  /* "Expired" banner layer: hidden by default, switched ON by the open script
     only when expired, so it never shows before the expiry date. */
  const ocgBan = ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of('Expired') }));
  {
    const ocp = doc.catalog.lookupMaybe(N('OCProperties'), PDFDict);
    const oa = ocp.lookupMaybe(N('OCGs'), PDFArray); if (oa) oa.push(ocgBan);
    const dd = ocp.lookupMaybe(N('D'), PDFDict);
    for (const k of ['Order', 'Locked', 'OFF']) {
      let ar = dd.lookupMaybe(N(k), PDFArray);
      if (!ar && k === 'OFF') { ar = ctx.obj([]); dd.set(N('OFF'), ar); }
      if (ar) ar.push(ocgBan);
    }
  }
  let firstPage = true;
  const open = ctx.register(ctx.stream('/OC /ocExp BDC\n'));
  const close = ctx.register(ctx.stream('\nEMC\n'));
  for (const page of doc.getPages()) {
    const node = page.node;
    let res = node.Resources();
    if (!res) { res = ctx.obj({}); node.set(N('Resources'), res); }
    let props = res.lookupMaybe(N('Properties'), PDFDict);
    if (!props) { props = ctx.obj({}); res.set(N('Properties'), props); }
    props.set(N('ocExp'), ocg);
    const c = node.get(N('Contents'));
    let items = [];
    const cv = c && ctx.lookup(c);
    if (cv instanceof PDFArray) items = cv.asArray();
    else if (c) items = [c];
    const parts = [open, ...items, close];
    if (firstPage && stampFont) {
      firstPage = false;
      const { width: bw, height: bh } = page.getSize();
      const fs = Math.max(10, Math.min(22, bw / 16));
      parts.push(ctx.register(ctx.stream(
        '/OC /ocBan BDC q 1 1 1 rg 0 0 ' + bw + ' ' + bh + ' re f 0.75 0.1 0.1 rg BT /FBan ' + fs +
        ' Tf ' + (bw * 0.06) + ' ' + (bh / 2) + ' Td (This document has expired) Tj ET Q EMC\n')));
      let bres = node.Resources();
      let bprops = bres.lookupMaybe(N('Properties'), PDFDict);
      bprops.set(N('ocBan'), ocgBan);
      let bf = bres.lookupMaybe(N('Font'), PDFDict);
      if (!bf) { bf = ctx.obj({}); bres.set(N('Font'), bf); }
      bf.set(N('FBan'), stampFont.ref);
    }
    node.set(N('Contents'), ctx.obj(parts));
    const annots = node.lookupMaybe(N('Annots'), PDFArray);
    if (annots) {
      for (let i = 0; i < annots.size(); i++) {
        const an = annots.lookupMaybe(i, PDFDict);
        if (an) an.set(N('OC'), ocg);
      }
    }
    /* Fallback for viewers that ignore layers/closeDoc (e.g. Firefox pdf.js):
       page-open action that snaps back to page 1 once expired. Fires on every
       page visit, so the reader keeps getting teleported to page 1. */
    const pageAct = ctx.register(ctx.obj({ Type: 'Action', S: 'JavaScript', JS: PDFString.of(snapJs) }));
    let aa = node.lookupMaybe(N('AA'), PDFDict);
    if (!aa) { aa = ctx.obj({}); node.set(N('AA'), aa); }
    const prevO = aa.get(N('O'));
    if (prevO) ctx.lookup(pageAct).set(N('Next'), prevO);
    aa.set(N('O'), pageAct);
  }

  /* 2) Open script: if expired -> hide layer first, remove pages, alert, close. */
  const when = new Date(expMs).toString().replace(/[\\'"\r\n]/g, ' ');
  const js =
    "var __x=" + Math.floor(expMs) + ";" +
    "if(new Date().getTime()>__x){" +
      "try{this.pageNum=0;}catch(e){}" +
      "try{var __o=this.getOCGs();if(__o){for(var __i=0;__i<__o.length;__i++){__o[__i].state=(__o[__i].name==='Expired');}}}catch(e){}" +
      "try{this.zoomType=zoomtype.fitP;}catch(e){}" +
      "try{app.alert({cType:0,nIcon:0,cTitle:'Document expired',cMsg:'This PDF expired on " + when + " and can no longer be viewed.'});}catch(e){}" +
      "try{var __n=this.numPages;if(__n>1){this.deletePages({nStart:1,nEnd:__n-1});}}catch(e){}" +
      "try{this.closeDoc(true);}catch(e){}" +
    "}";
  const action = { Type: 'Action', S: 'JavaScript', JS: PDFString.of(js) };
  const cat = doc.catalog;
  const prev = cat.get(N('OpenAction'));
  if (prev) action.Next = prev;
  cat.set(N('OpenAction'), ctx.register(ctx.obj(action)));
  return await doc.save({ useObjectStreams: false });
}
async function _pdfApplyPassword() {
  const pw = window._pdfPwd;
  const expMs = window._pdfExpMs;
  if ((!pw && !expMs) || !S.pdfBlob) return;
  try {
    let raw = new Uint8Array(await S.pdfBlob.arrayBuffer());
    if (expMs) {
      document.getElementById('pdfStatus').textContent = 'Setting expiration\u2026';
      await delay(20);
      try { raw = await applyPdfExpiry(raw, expMs); }
      catch (e) { console.error(e); showToast('Expiration failed — PDF exported without an expiration date', 'error'); }
    }
    if (pw) {
      document.getElementById('pdfStatus').textContent = 'Encrypting with password\u2026';
      await delay(20);
      try { raw = await encryptPdfBytes(raw, pw); }
      catch (e) { console.error(e); showToast('Password protection failed — PDF exported without a password', 'error'); }
    }
    S.pdfBlob = new Blob([raw], { type: 'application/pdf' });
  } catch (e) {
    console.error(e);
    showToast('PDF post-processing failed', 'error');
  }
}

async function doExportWithOpts(fmt) {
  refreshSpecialBtns();
  if (fmt === 'pdf') {
    /* validate first so the dialog stays open if a toggled option is incomplete */
    window._pdfPwd = EXP.pdfPwOn ? (EXP.pdfPassword || '') : '';
    window._pdfExpMs = 0;
    if (EXP.pdfPwOn && !window._pdfPwd) { window._pdfPwd = ''; showToast('Enter a password or turn Password off', 'error'); return; }
    if (EXP.pdfExpOn) {
      const t = EXP.pdfExpiry ? new Date(EXP.pdfExpiry).getTime() : NaN;
      if (isNaN(t)) { window._pdfPwd = ''; showToast('Choose an expiration date or turn Expiration Date off', 'error'); return; }
      if (t <= Date.now()) { window._pdfPwd = ''; showToast('Expiration must be in the future', 'error'); return; }
      window._pdfExpMs = t;
    }
  }
  if (fmt === 'scd' && EXP.scdPwOn && EXP.scdPassOn && !EXP.scdPass) { showToast('Enter a passphrase or turn it off', 'error'); return; }
  closeMdl('exportMdl');
  await scEnlargePrep();
  if (fmt === 'pdf') {
    try {
      if (EXP.pdfTech === 'native') {
        await exportPDFNative();
      } else if (EXP.pdfTech === 'structured') {
        await exportPDFStructured();
      } else {
        await exportPDF();
      }
    } finally { window._pdfPwd = ''; window._pdfExpMs = 0; }
  } else if (fmt === 'scd') {
    exportSCDWithOpts();
  } else if (fmt === 'docx') {
    await exportDOCX();
  } else if (fmt === 'txt') {
    exportTXTWithOpts();
  } else if (fmt === 'jpg') {
    await exportImgWithOpts();
  }
}


// Add real PDF hyperlink annotations for Aura/Oryn banner action zones.
// These annotations sit over the exact exported image/title/description area.
function addBannerActionLinks(pdfDoc, pageEl, pageRect, sx, sy) {
  pageEl.querySelectorAll('.sc-banner-img-wrap,.sc-banner-title,.sc-banner-desc').forEach(part => {
    const action = part.dataset.bannerAction || 'none';
    if (action !== 'link' && action !== 'copy') return;
    let href = '';
    if (action === 'link') {
      const raw = part.dataset.bannerUrl || '';
      href = raw ? _bannerActionUrl(raw, part.dataset.bannerRedir !== 'false') : '';
    } else {
      href = _bannerCopyUrl(_bannerActionText(part));
    }
    if (!href) return;
    try {
      [...part.getClientRects()].forEach(r => {
        if (r.width < 1 || r.height < 1) return;
        const relX = r.left - pageRect.left, relY = r.top - pageRect.top;
        if (relX < -2 || relY < -2 || relX > pageRect.width + 2 || relY > pageRect.height + 2) return;
        pdfDoc.link(relX * sx, relY * sy, r.width * sx, r.height * sy, { url: href });
      });
    } catch(e) {}
  });
}

// Add real clickable PDF links for buttons configured specifically as URL
// links. Interactive form controls are added later by
// buildRealPdfFormFields() using the bundled pdf-lib AcroForm implementation.
function addFormFieldLinksToPDF(pdfDoc, pageEl, pageRect, sx, sy) {
  pageEl.querySelectorAll('.fw-field').forEach(el => {
    let cfg;
    try { cfg = JSON.parse(decodeURIComponent(el.dataset.fw || '%7B%7D')); } catch (e) { return; }
    if (!cfg) return;
    const isLinkable = ['actionButton','button','submitButton','resetButton','printButton'].includes(cfg.type) && cfg.action === 'url';
    if (!isLinkable) return;
    const url = (cfg.actionValue || '').trim();
    if (!url) return;
    try {
      const r = el.getBoundingClientRect();
      if (!r || r.width < 1 || r.height < 1) return;
      const relX = r.left - pageRect.left, relY = r.top - pageRect.top;
      if (relX < -2 || relY < -2 || relX > pageRect.width + 2 || relY > pageRect.height + 2) return;
      pdfDoc.link(relX * sx, relY * sy, r.width * sx, r.height * sy, { url });
    } catch (e) {}
  });
}

// ── Real, fillable PDF form fields (AcroForm) via pdf-lib ────────────────
// jsPDF renders the visual PDF (image + text layers) as before. Once that's
// done, pdf-lib — a library whose AcroForm API is documented and verified
// against the exact bundled version (1.17.1) — re-opens those same bytes
// and adds genuine AcroForm widgets on top, at the same spot each field
// chip sat. AcroForm is the PDF spec's own interactive-form mechanism, so
// these are real clickable/typeable fields in Chrome, Firefox, Preview,
// Acrobat, etc. — not a custom viewer-side trick.
// Types with no AcroForm equivalent (signature capture, digital signature,
// file/image upload, and true button actions) are intentionally skipped —
// PDF has no interactive widget for those that any of these viewers
// support, so faking one would just be another broken promise.
const PDF_ACROFORM_SKIP_TYPES = ['image'];
// Scanned PDFs are intentionally flattened: only genuine chooser/select
// controls remain interactive. Everything else is captured exactly as it
// looks in the editor and becomes part of the page image.
const SCANNED_PDF_INTERACTIVE_TYPES = new Set([
  'checkbox', 'radio', 'dropdown', 'combobox', 'listbox', 'multiselect'
]);

function _pdfHexRgb(PDFLib, hex, fallback) {
  const { rgb } = PDFLib;
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function _pdfSetWidgetAction(PDFLib, pdfDoc, widget, actionDict) {
  try {
    const { PDFName } = PDFLib;
    widget.dict.set(PDFName.of('A'), actionDict);
    return true;
  } catch (e) { return false; }
}

function _pdfAddKeystrokeValidation(PDFLib, pdfDoc, field, cfg) {
  // Acrobat-style keystroke validation prevents disallowed characters while
  // typing or pasting into exported AcroForm text fields. Empty input is
  // allowed so minimum-length rules can still be completed normally.
  const allowed = [];
  if (['number','currency','percentage'].includes(cfg.type)) allowed.push('0-9.\\-');
  if (cfg.allowNumbers) allowed.push('0-9');
  if (cfg.allowUpper) allowed.push('A-Z');
  if (cfg.allowLower) allowed.push('a-z');
  if (cfg.allowSpecial) allowed.push("!@#$%^&*()_+=[\\]{}|;:'\",.<>/?~`-");
  if (!allowed.length) return false;
  const { PDFName, PDFString } = PDFLib;
  const cls = allowed.join('');
  const js = `var c=event.change||""; event.rc=/^[${cls}]*$/.test(c);`;
  try {
    const action = pdfDoc.context.obj({S:PDFName.of('JavaScript'),JS:PDFString.of(js)});
    const aa = pdfDoc.context.obj({K:action});
    field.acroField.dict.set(PDFName.of('AA'), aa);
    return true;
  } catch (e) { return false; }
}

function _pdfMakeAction(PDFLib, pdfDoc, cfg) {
  const { PDFName, PDFString, PDFNumber } = PDFLib;
  const action = String(cfg.action || '').toLowerCase();
  const value = String(cfg.actionValue || '').trim();
  if (action === 'page') {
    const pageNum = Math.max(1, parseInt(cfg.actionPage, 10) || 1);
    const js = 'try { this.pageNum = ' + (pageNum - 1) + '; } catch(e) {}';
    return pdfDoc.context.obj({ S: PDFName.of('JavaScript'), JS: PDFString.of(js) });
  }
  if (action === 'url' && value) {
    return pdfDoc.context.obj({ S: PDFName.of('URI'), URI: PDFString.of(value) });
  }
  if (action === 'reset') {
    return pdfDoc.context.obj({ S: PDFName.of('ResetForm'), Flags: PDFNumber.of(0) });
  }
  if (action === 'print') {
    const js = 'this.print({bUI:true,bSilent:false,bShrinkToFit:true});';
    return pdfDoc.context.obj({ S: PDFName.of('JavaScript'), JS: PDFString.of(js) });
  }
  if (action === 'js' && value) {
    return pdfDoc.context.obj({ S: PDFName.of('JavaScript'), JS: PDFString.of(value) });
  }
  return null;
}

function _pdfAddSignatureField(PDFLib, pdfDoc, form, page, name, xPt, yPt, wPt, hPt, cfg) {
  try {
    const { PDFName, PDFString, PDFArray } = PDFLib;
    const ctx = pdfDoc.context;
    const fieldDict = ctx.obj({ FT: PDFName.of('Sig'), T: PDFString.of(name), Kids: PDFArray.withContext(ctx) });
    const fieldRef = ctx.register(fieldDict);
    const widgetDict = ctx.obj({
      Type: PDFName.of('Annot'), Subtype: PDFName.of('Widget'),
      Rect: ctx.obj([xPt, yPt, xPt + wPt, yPt + hPt]),
      Parent: fieldRef, FT: PDFName.of('Sig'),
      F: 4, T: PDFString.of(name),
      TU: PDFString.of(cfg.tooltip || 'Digital signature field')
    });
    const widgetRef = ctx.register(widgetDict);
    fieldDict.get(PDFName.of('Kids')).push(widgetRef);
    form.acroForm.addField(fieldRef);
    page.node.addAnnot(widgetRef);
    return true;
  } catch (e) { console.warn('Signature field export failed', e); return false; }
}

function collectFillableFields(pageIndex, pageEl, pageRect, sx, sy, allowedTypes = null) {
  pageEl.querySelectorAll('.fw-field').forEach(el => {
    let cfg;
    try { cfg = JSON.parse(decodeURIComponent(el.dataset.fw || '%7B%7D')); } catch (e) { return; }
    if (!cfg || PDF_ACROFORM_SKIP_TYPES.includes(cfg.type)) return;
    if (allowedTypes && !allowedTypes.has(cfg.type)) return;

    // Checkbox/radio fields are special: the option text is part of the
    // scanned page image, while the little controls are overlaid later as
    // real AcroForm widgets. Capture each input's exact rectangle so the
    // widget sits precisely over the control that was visible in the editor.
    if (cfg.type === 'checkbox' || cfg.type === 'radio') {
      const inputs = [...el.querySelectorAll('.fw-choice-input')];
      const choiceRects = inputs.map(input => {
        const r = input.getBoundingClientRect();
        if (!r || r.width < 2 || r.height < 2) return null;
        const x = r.left - pageRect.left, y = r.top - pageRect.top;
        if (x < -2 || y < -2 || x > pageRect.width + 2 || y > pageRect.height + 2) return null;
        return { xMM:x*sx, yMM:y*sy, wMM:r.width*sx, hMM:r.height*sy };
      }).filter(Boolean);
      if (!choiceRects.length) return;
      const cr = el.getBoundingClientRect();
      window._pdfFormFieldQueue.push({
        pageIndex, cfg,
        xMM:(cr.left-pageRect.left)*sx, yMM:(cr.top-pageRect.top)*sy,
        wMM:cr.width*sx, hMM:cr.height*sy,
        choiceRects
      });
      return;
    }

    const ctrlEl = el.querySelector('.fw-ctrl') || el;
    let r;
    try { r = ctrlEl.getBoundingClientRect(); } catch (e) { return; }
    if (!r || r.width < 2 || r.height < 2) return;
    const relX = r.left - pageRect.left, relY = r.top - pageRect.top;
    if (relX < -2 || relY < -2 || relX > pageRect.width + 2 || relY > pageRect.height + 2) return;
    window._pdfFormFieldQueue.push({ pageIndex, cfg, xMM: relX * sx, yMM: relY * sy, wMM: r.width * sx, hMM: r.height * sy });
  });
}

function prepFieldsForAcroFormCapture(root, allowedTypes = null) {
  const restore = [];
  const scope = root || document;
  const sel = root ? '.fw-field' : '#editorArea .fw-field';
  scope.querySelectorAll(sel).forEach(el => {
    let cfg;
    try { cfg = JSON.parse(decodeURIComponent(el.dataset.fw || '%7B%7D')); } catch (e) { return; }
    if (!cfg || PDF_ACROFORM_SKIP_TYPES.includes(cfg.type)) return;
    if (allowedTypes && !allowedTypes.has(cfg.type)) return;
    const ctrlEl = el.querySelector('.fw-ctrl');
    if (!ctrlEl) return;

    if (cfg.type === 'checkbox' || cfg.type === 'radio') {
      // IMPORTANT: keep the option names in the rasterized page. Only hide
      // the native HTML inputs and remove the decorative field box. The PDF
      // widgets are added later at the exact input rectangles.
      const state = {
        el: ctrlEl,
        style: ctrlEl.getAttribute('style'),
        inputStates: [...ctrlEl.querySelectorAll('.fw-choice-input')].map(i => ({
          el:i, visibility:i.style.visibility, opacity:i.style.opacity
        }))
      };
      restore.push({type:'choices', ...state});
      ctrlEl.style.border = '0';
      ctrlEl.style.background = 'transparent';
      ctrlEl.style.boxShadow = 'none';
      ctrlEl.style.outline = 'none';
      ctrlEl.querySelectorAll('.fw-choice-input').forEach(i => {
        i.style.visibility = 'hidden';
        i.style.opacity = '0';
      });
      return;
    }

    // Other interactive controls are replaced by their native PDF widgets,
    // so their HTML preview is intentionally removed from the raster image.
    restore.push({ type:'html', el:ctrlEl, html:ctrlEl.innerHTML });
    ctrlEl.innerHTML = '';
  });
  return restore;
}

function restoreFieldsAfterAcroFormCapture(restoreList) {
  (restoreList || []).forEach(item => {
    if (!item || !item.el) return;
    if (item.type === 'html') item.el.innerHTML = item.html;
    else if (item.type === 'choices') {
      if (item.style == null) item.el.removeAttribute('style');
      else item.el.setAttribute('style', item.style);
      (item.inputStates || []).forEach(st => {
        if (!st.el) return;
        st.el.style.visibility = st.visibility;
        st.el.style.opacity = st.opacity;
      });
    }
  });
}
function _pdfEscapeJsString(s) {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\"/g, '\\"');
}
function _pdfMakeWidgetBorderless(PDFLib, widget) {
  /* pdf-lib's borderWidth:0 normally removes the widget border, but a number
     of PDF viewers reconstruct a default annotation border when the /BS
     entry is absent. Explicitly write a zero-width border so an underline
     field cannot turn into a rectangular box in the exported native PDF. */
  try {
    const { PDFName } = PDFLib;
    const ctx = widget.doc || null;
    const dict = widget.dict;
    if (!dict) return;
    const c = dict.context || (widget.acroField && widget.acroField.dict && widget.acroField.dict.context);
    if (c) dict.set(PDFName.of('BS'), c.obj({ W: 0 }));
    else dict.set(PDFName.of('BS'), dict.context?.obj ? dict.context.obj({ W: 0 }) : dict.get(PDFName.of('BS')));
    /* Remove every widget-side visual border. addToPage() can leave a cached
       /AP appearance, so changing only /BS is not enough in some viewers.
       The editor's underline is already part of the native PDF page; the
       AcroForm widget itself must therefore be visually transparent. */
    try { dict.delete(PDFName.of('AP')); } catch(e) {}
    try { dict.delete(PDFName.of('Border')); } catch(e) {}
    const mk = dict.get(PDFName.of('MK'));
    if (mk && mk.set && c) {
      try { mk.set(PDFName.of('BC'), c.obj([])); } catch(e) {}
      try { mk.set(PDFName.of('BG'), c.obj([])); } catch(e) {}
    }
  } catch(e) {}
}

function _pdfBorderlessLastWidget(PDFLib, field) {
  try {
    const widgets = field && field.acroField && field.acroField.getWidgets ? field.acroField.getWidgets() : [];
    const w = widgets && widgets[widgets.length - 1];
    if (w) _pdfMakeWidgetBorderless(PDFLib, w);
  } catch(e) {}
}

async function buildRealPdfFormFields(rawArrayBuffer, queue) {
  const PDFLib = window.PDFLib;
  if (!PDFLib) { showToast('pdf-lib failed to load — form fields could not be embedded', 'error'); return rawArrayBuffer; }
  const { PDFDocument, StandardFonts, rgb, PDFName, PDFString } = PDFLib;
  const pdfLibDoc = await PDFDocument.load(rawArrayBuffer);
  const form = pdfLibDoc.getForm();
  const font = await pdfLibDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfLibDoc.getPages();
  const MM_TO_PT = 72 / 25.4;
  let n = 0;
  const appearanceFor = (style, cfg) => {
    const border = _pdfHexRgb(PDFLib, cfg.borderColor, rgb(0.6,0.6,0.6));
    const bg = _pdfHexRgb(PDFLib, cfg.boxBg, rgb(1,1,1));
    const text = _pdfHexRgb(PDFLib, cfg.textColor, rgb(0.38,0.49,0.55));
    if (style === 'underline' || style === 'none') return { borderWidth: 0, backgroundColor: style === 'none' ? rgb(1,1,1) : undefined, textColor: text };
    return { borderWidth: 1, borderColor: border, backgroundColor: bg, textColor: text };
  };
  const orderedQueue = [...queue].sort((a,b) => {
    const pa = parseInt(a.cfg.tabIndex,10), pb = parseInt(b.cfg.tabIndex,10);
    if (isNaN(pa) && isNaN(pb)) return 0; if (isNaN(pa)) return 1; if (isNaN(pb)) return -1; return pa-pb;
  });
  // Keep editor field names available for collision-safe AcroForm export.
  const pdfNameMap = {};
  let pdfNameCounter = 0;
  const pdfItemsWithNames = [];
  orderedQueue.forEach(item => {
    const cfg = item.cfg || {};
    const logical = String(cfg.name || cfg.label || cfg.type || 'field').trim();
    const safeName = logical.replace(/[^\w]/g, '_').slice(0, 24) || 'field';
    const pdfName = 'fw_' + (pdfNameCounter++) + '_' + safeName;
    pdfItemsWithNames.push({item, pdfName});
    if (cfg.name) pdfNameMap[String(cfg.name).trim()] = pdfName;
    if (cfg.label && pdfNameMap[String(cfg.label).trim()] === undefined) pdfNameMap[String(cfg.label).trim()] = pdfName;
  });
  const sourceFields = [];

  for (const namedItem of pdfItemsWithNames) {
    const item = namedItem.item;
    const page = pages[item.pageIndex];
    if (!page) continue;
    const cfg = item.cfg;
    const pageHpt = page.getHeight();
    const xPt = item.xMM * MM_TO_PT;
    const wPt = Math.max(item.wMM * MM_TO_PT, 8);
    const hPt = Math.max(item.hMM * MM_TO_PT, 8);
    const yPt = pageHpt - (item.yMM * MM_TO_PT) - hPt;
    const name = namedItem.pdfName;
    const appearance = appearanceFor(cfg.style, cfg);

    try {
      if (cfg.style === 'underline') {
        page.drawLine({ start: { x: xPt, y: yPt }, end: { x: xPt + wPt, y: yPt }, thickness: 1, color: _pdfHexRgb(PDFLib, cfg.borderColor, rgb(0.35,0.35,0.35)) });
      }

      switch (cfg.type) {
        case 'signature':
        case 'digitalSignature':
          _pdfAddSignatureField(PDFLib, pdfLibDoc, form, page, name, xPt, yPt, wPt, hPt, cfg);
          break;

        case 'fileAttachment': {
          // PDF's file-selection flag is a real AcroForm text field feature.
          // PDF viewers that support it expose a native file picker and store
          // the selected file with the field value.
          const ff = form.createTextField(name);
          try { ff.enableFileSelection(); } catch (e) {}
          if (cfg.required) ff.enableRequired();
          if (cfg.readonly) ff.enableReadOnly();
          ff.addToPage(page, { x: xPt, y: yPt, width: wPt, height: hPt, font, ...appearance });
          if (cfg.style === 'underline' || cfg.style === 'none') _pdfBorderlessLastWidget(PDFLib, ff);
          break;
        }

        case 'actionButton':
        case 'button':
        case 'submitButton':
        case 'resetButton':
        case 'printButton': {
          const btn = form.createButton(name);
          const label = String(cfg.label || 'Action Button');
          btn.addToPage(label, page, { x: xPt, y: yPt, width: wPt, height: hPt, font, ...appearance });
          if (cfg.style === 'underline' || cfg.style === 'none') _pdfBorderlessLastWidget(PDFLib, btn);
          const widgets = btn.acroField && btn.acroField.getWidgets ? btn.acroField.getWidgets() : [];
          const widget = widgets[widgets.length - 1];
          const action = _pdfMakeAction(PDFLib, pdfLibDoc, cfg);
          if (widget && action) _pdfSetWidgetAction(PDFLib, pdfLibDoc, widget, action);
          break;
        }

        case 'checkbox': {
          const opts = (cfg.options && cfg.options.length) ? cfg.options : ['Option 1'];
          const selected = String(cfg.defaultValue || '').split(/\s*[,|]\s*/).map(v=>v.trim()).filter(Boolean);
          const rects = Array.isArray(item.choiceRects) ? item.choiceRects : [];
          const rowH = Math.max(16, Math.min(24, hPt / Math.max(opts.length,1)));
          const box = Math.min(13, rowH - 3);
          opts.forEach((opt, i) => {
            const optName = name + '_' + (i + 1);
            const cb = form.createCheckBox(optName);
            const rr = rects[i];
            const xx = rr ? rr.xMM * MM_TO_PT : xPt;
            const yyTop = rr ? rr.yMM * MM_TO_PT : (item.yMM + (i * rowH / (72/25.4)));
            const ww = rr ? Math.max(8, rr.wMM * MM_TO_PT) : box;
            const hh = rr ? Math.max(8, rr.hMM * MM_TO_PT) : box;
            const yy = rr ? pageHpt - yyTop - hh : yPt + hPt - (i + 1) * rowH + (rowH - box) / 2;
            cb.addToPage(page, { x: xx, y: yy, width: ww, height: hh });
            if (selected.includes(String(opt))) cb.check();
            if (cfg.readonly) cb.enableReadOnly();
          });
          break;
        }
        case 'radio': {
          const rg = form.createRadioGroup(name);
          const opts = (cfg.options && cfg.options.length) ? cfg.options : ['Option 1'];
          const rects = Array.isArray(item.choiceRects) ? item.choiceRects : [];
          const rowH = Math.max(16, Math.min(24, hPt / Math.max(opts.length,1)));
          opts.forEach((opt, i) => {
            const rr = rects[i];
            const xx = rr ? rr.xMM * MM_TO_PT : xPt;
            const yyTop = rr ? rr.yMM * MM_TO_PT : (item.yMM + (i * rowH / (72/25.4)));
            const ww = rr ? Math.max(8, rr.wMM * MM_TO_PT) : Math.min(14, rowH - 2);
            const hh = rr ? Math.max(8, rr.hMM * MM_TO_PT) : Math.min(14, rowH - 2);
            const yy = rr ? pageHpt - yyTop - hh : yPt + hPt - (i + 1) * rowH + 1;
            rg.addOptionToPage(opt || ('Option ' + (i + 1)), page, { x: xx, y: yy, width: ww, height: hh });
          });
          if (cfg.defaultValue) { try { rg.select(cfg.defaultValue); } catch (e) {} }
          if (cfg.required) rg.enableRequired();
          if (cfg.readonly) rg.enableReadOnly();
          sourceFields.push({ field: rg, cfg, pdfName: name });
          break;
        }
        case 'dropdown': case 'combobox': {
          const dd = form.createDropdown(name);
          dd.setOptions((cfg.options && cfg.options.length) ? cfg.options : ['Option 1']);
          if (cfg.defaultValue) { try { dd.select(cfg.defaultValue); } catch (e) {} }
          if (cfg.required) dd.enableRequired();
          if (cfg.readonly) dd.enableReadOnly();
          dd.addToPage(page, { x: xPt, y: yPt, width: wPt, height: hPt, font, ...appearance });
          if (cfg.style === 'underline' || cfg.style === 'none') _pdfBorderlessLastWidget(PDFLib, dd);
          sourceFields.push({ field: dd, cfg, pdfName: name });
          break;
        }
        case 'listbox': case 'multiselect': {
          const ol = form.createOptionList(name);
          ol.addOptions((cfg.options && cfg.options.length) ? cfg.options : ['Option 1']);
          if (cfg.type === 'multiselect') ol.enableMultiselect();
          if (cfg.required) ol.enableRequired();
          if (cfg.readonly) ol.enableReadOnly();
          ol.addToPage(page, { x: xPt, y: yPt, width: wPt, height: hPt, font, ...appearance });
          if (cfg.style === 'underline' || cfg.style === 'none') _pdfBorderlessLastWidget(PDFLib, ol);
          sourceFields.push({ field: ol, cfg, pdfName: name });
          break;
        }
        case 'barcode': {
          // Keep a real fillable value field. Barcode rendering is handled as
          // a visual layer by the editor; PDF viewers cannot universally
          // regenerate a barcode when a user edits the AcroForm value.
          const tf = form.createTextField(name);
          if (cfg.defaultValue) tf.setText(String(cfg.defaultValue));
          if (cfg.readonly) tf.enableReadOnly();
          tf.addToPage(page, { x: xPt, y: yPt, width: wPt, height: hPt, font, ...appearance });
          if (cfg.style === 'underline' || cfg.style === 'none') _pdfBorderlessLastWidget(PDFLib, tf);
          sourceFields.push({ field: tf, cfg, pdfName: name });
          break;
        }
        default: {
          const tf = form.createTextField(name);
          if (cfg.defaultValue) tf.setText(String(cfg.defaultValue));
          if (cfg.maxLen) { try { tf.setMaxLength(parseInt(cfg.maxLen, 10)); } catch (e) {} }
          if (cfg.type === 'multiline' || cfg.type === 'richtext') tf.enableMultiline();
          if (cfg.type === 'password') tf.enablePassword();
          if (cfg.readonly) tf.enableReadOnly();
          if (cfg.required) tf.enableRequired();
          tf.addToPage(page, { x: xPt, y: yPt, width: wPt, height: hPt, font, ...appearance });
          if (cfg.style === 'underline' || cfg.style === 'none') _pdfBorderlessLastWidget(PDFLib, tf);
          _pdfAddKeystrokeValidation(PDFLib, pdfLibDoc, tf, cfg);
          sourceFields.push({ field: tf, cfg, pdfName: name });
        }
      }
    } catch (e) {
      console.warn('PDF form field export skipped', cfg.type, e);
    }
  }
  form.updateFieldAppearances(font);
  return await pdfLibDoc.save();
}

async function exportPDFNative() {
  lazyHydrateAll(false);
  window._pdfFormFieldQueue = []; window._pdfVideoQueue = [];
  openMdl('pdfMdl');
  document.getElementById('pdfTitle').textContent = 'Building Native PDF\u2026';
  document.getElementById('pdfStatus').textContent = 'Preparing\u2026';
  document.getElementById('pdfFill').style.width = '5%';
  document.getElementById('pdfActions').style.display = 'none';
  const dlBtn = document.getElementById('pdfDlBtn');
  dlBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:16px">download</span>Download PDF';
  dlBtn.style.display = '';

  // Hide selection UI via a temporary stylesheet rather than editing a
  // detached clone — see note below on why we no longer clone at all.
  const _pdfHideStyle = document.createElement('style');
  _pdfHideStyle.textContent =
    '.image-resize-handle{display:none !important;}' +
    'img.selected{outline:none !important;border-color:transparent !important;}' +
    '.fw-field.selected{outline:none !important;}' +
    '.sc-banner-locked::after,.img-locked::after,.fw-field.fw-locked::after{display:none !important;}';
  document.head.appendChild(_pdfHideStyle);

  try {
    if (!window.jspdf || !window.jspdf.jsPDF) throw new Error('PDF library not loaded.');
    if (!window.html2canvas) throw new Error('html2canvas not loaded.');

    const { jsPDF } = window.jspdf;
    const imgQuality = Math.min(1, Math.max(0.1, (EXP.pdfQuality || 100) / 100));
    let pageEls = [...document.querySelectorAll('#editorArea .page')];
    if (Array.isArray(S.exportPageFilter)) pageEls = pageEls.filter((_, idx) => S.exportPageFilter.includes(idx + 1));

    const origZ = S.zoom; S.zoom = 100; applyZoom();
    await delay(200);
    try { await document.fonts.ready; } catch(e) {}

    let A4_W_MM = pgOf(pageEls[0]).w * 10, A4_H_MM = pgOf(pageEls[0]).h * 10;
    const pdf = new jsPDF({ unit: 'mm', format: pgPdfFormat(pgOf(pageEls[0])), orientation: pgOf(pageEls[0]).w > pgOf(pageEls[0]).h ? 'landscape' : 'portrait', compress: true });

    // Measure every fillable field's position BEFORE blanking its preview
    // text — blanking first would collapse each box to ~0 width, since
    // nothing sets an explicit width on it. Then blank, so the rasterized
    // page doesn't show stale preview text sitting underneath the real,
    // interactive AcroForm widget that will occupy that same spot.
    pageEls.forEach((pageEl, pi) => {
      const CRm = pageEl.getBoundingClientRect();
      collectFillableFields(pi, pageEl, CRm, pgOf(pageEl).w * 10 / CRm.width, pgOf(pageEl).h * 10 / CRm.height);
    });
    const _fieldRestore = prepFieldsForAcroFormCapture();

    // ── Helpers ─────────────────────────────────────────────────────────
    const safeStr = (s) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ');

    // Split [start,end) into one entry per VISUAL line fragment. Normally
    // a "word" (whitespace-delimited token) renders as a single fragment —
    // but a hyphenated word like "almond-shaped," can legally line-wrap
    // right after the hyphen, splitting it across two lines. Treating that
    // as one atomic rect (as we used to) meant drawing the *whole* string
    // at only one fragment's position, corrupting that word and everything
    // after it on the line. Binary-searching for the exact character where
    // the line changes and drawing each fragment separately fixes that.
    const getWordFragments = (textNode, start, end) => {
      if (end <= start) return [];
      try {
        const r = document.createRange();
        r.setStart(textNode, start);
        r.setEnd(textNode, end);
        const rects = [...r.getClientRects()].filter(rc => rc.width > 0.1 && rc.height > 0.1);
        if (!rects.length) return [];
        if (rects.length === 1) return [{ start, end, rect: rects[0] }];

        const topAt = (idx) => {
          const rr = document.createRange();
          rr.setStart(textNode, idx);
          rr.setEnd(textNode, idx + 1);
          const rc = rr.getClientRects()[0];
          return rc ? rc.top : null;
        };
        const firstTop = topAt(start);
        let lo = start, hi = end;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          const t = topAt(mid);
          if (t === null || Math.abs(t - firstTop) < 0.5) lo = mid + 1; else hi = mid;
        }
        if (lo <= start || lo >= end) {
          rects.sort((a, b) => (b.width * b.height) - (a.width * a.height));
          return [{ start, end, rect: rects[0] }];
        }
        return [...getWordFragments(textNode, start, lo), ...getWordFragments(textNode, lo, end)];
      } catch(e) { return []; }
    };

    let SCALE = Math.max(2, Math.min(4, Math.round(imgQuality * 4)));
    const _big = pageEls.length > 12;
    if (pageEls.length > 40) SCALE = Math.min(SCALE, 2); else if (_big) SCALE = Math.min(SCALE, 3);

    for (let pi = 0; pi < pageEls.length; pi++) {
      { const _d = pgOf(pageEls[pi]); A4_W_MM = _d.w * 10; A4_H_MM = _d.h * 10; if (pi > 0) pdf.addPage(pgPdfFormat(_d), _d.w > _d.h ? 'landscape' : 'portrait'); }
      document.getElementById('pdfStatus').textContent =
        'Rendering page ' + (pi+1) + ' of ' + pageEls.length + '\u2026';
      document.getElementById('pdfFill').style.width = (8 + (pi / pageEls.length) * 80) + '%';
      if (pi % 4 === 0) await delay(16);

      // ── Measure and capture the LIVE page directly — no clone ─────────
      // We used to clone each page into a detached, repositioned copy
      // before measuring/screenshotting it. Even with width/height left
      // alone, a detached clone is still a *second* layout the browser has
      // to compute, and there's no hard guarantee it resolves identically
      // to the one currently on screen (fonts, reflow timing, etc.) — the
      // only way to guarantee the export matches the editor exactly is to
      // read positions straight off the actual on-screen element. html2canvas
      // fully supports capturing an attached, currently-visible element
      // directly, so there's no reason to hand-roll a copy anymore.
      const pageEl = pageEls[pi];
      const CR = pageEl.getBoundingClientRect();
      const sx = A4_W_MM / CR.width;
      const sy = A4_H_MM / CR.height;

      // ── Layer 1: Pixel-perfect PNG visual ─────────────────────────────
      const canvas = await h2c(pageEl, {
        scale: SCALE,
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#ffffff',
        logging: false,
        width: CR.width,
        height: CR.height,
        x: 0,
        y: 0,
        scrollX: -window.scrollX,
        scrollY: -window.scrollY,
      });

      pdf.addImage(
        _big ? canvas.toDataURL('image/jpeg', Math.max(0.85, imgQuality)) : canvas.toDataURL('image/png'),
        _big ? 'JPEG' : 'PNG', 0, 0, A4_W_MM, A4_H_MM, 'pg' + pi, 'FAST'
      );
      canvas.width = canvas.height = 0;

      // ── Layer 2: Word-accurate invisible text for selection ────────────
      // Strategy: emit each WORD individually with its own exact rect.
      // We use char-level Range to measure each word — this gives pixel-
      // perfect selection boxes that match the visual layer exactly,
      // including justified text where word spacing varies per line.
      document.getElementById('pdfStatus').textContent =
        'Text layer ' + (pi+1) + ' of ' + pageEls.length + '\u2026';
      const sources = [
        pageEl.querySelector('.page-header-area'),
        pageEl.querySelector('.page-content'),
        pageEl.querySelector('.page-footer-area'),
        pageEl.querySelector('.page-num-stamp'),
      ].filter(Boolean);

      // We'll collect all (text, x, y, size) tuples then emit in one pass
      // to minimise jsPDF state-change overhead.
      const runs = [];

      const processTextNode = (node) => {
        const full = node.textContent;
        if (!full.trim()) return;
        const par = node.parentElement;
        if (!par) return;
        const cs = window.getComputedStyle(par);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return;
        if (par.closest('.watermark,.image-resize-handle')) return;

        const fsPx = parseFloat(cs.fontSize) || 16;
        // Font size in mm proportional to page height, then convert to pt for jsPDF
        const fsPt = (fsPx / CR.height) * A4_H_MM * (72 / 25.4);
        const fw   = parseInt(cs.fontWeight) || 400;
        const isB  = fw >= 600;
        const isI  = cs.fontStyle === 'italic';
        const fs   = isB && isI ? 'bolditalic' : isB ? 'bold' : isI ? 'italic' : 'normal';

        // Split text into words + spaces, preserving positions
        // Regex: capture runs of non-whitespace (words) and whitespace separately
        const tokenRegex = /(\S+|\s+)/g;
        let match;
        while ((match = tokenRegex.exec(full)) !== null) {
          const token = match[0];
          const tokenStart = match.index;
          const tokenEnd   = tokenStart + token.length;

          if (!token.trim()) continue; // skip pure whitespace tokens

          // Get the exact screen rect(s) for this token — usually one, but
          // a hyphenated word can wrap mid-token into more than one.
          const fragments = getWordFragments(node, tokenStart, tokenEnd);
          for (const frag of fragments) {
            const rect = frag.rect;
            const relX = rect.left - CR.left;
            const relY = rect.top  - CR.top;
            if (relX < -2 || relY < -2 || relX > CR.width + 2 || relY > CR.height + 2) continue;

            const xMm = relX * sx;
            const wMm = rect.width * sx;
            // Baseline: top of rect + 80% of font size (ascender ratio)
            const baselineMm = Math.min(A4_H_MM - 0.1, Math.max(0.1,
              (relY + fsPx * 0.8) * sy));

            runs.push({ text: safeStr(full.slice(frag.start, frag.end)), x: xMm, y: baselineMm, size: fsPt, font: 'helvetica', style: fs, w: wMm });
          }
        }
      };

      const walkTree = (node) => {
        if (node.nodeType === Node.TEXT_NODE) {
          processTextNode(node);
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const tag = node.tagName.toLowerCase();
          if (tag === 'script' || tag === 'style') return;
          for (const child of node.childNodes) walkTree(child);
        }
      };

      for (const src of sources) walkTree(src);

      // Emit all text runs as invisible (0.001pt = sub-pixel, physically invisible)
      // We set size to actual font size for correct selection box size,
      // but use renderingMode 'invisible' so nothing paints.
      // jsPDF 2.5.1 supports renderingMode option in text().
      let lastFont = '', lastStyle = '';
      for (const run of runs) {
        if (run.font !== lastFont || run.style !== lastStyle) {
          pdf.setFont(run.font, run.style);
          lastFont = run.font; lastStyle = run.style;
        }
        pdf.setFontSize(run.size);
        // The page image is the authoritative visible text layer. Only add
        // an invisible searchable layer for WinAnsi-safe text; sending
        // unsupported Unicode through jsPDF's Base-14 fonts corrupts the
        // PDF text stream in some viewers. Unsupported text remains
        // perfectly visible in the raster page image.
        if (!_tokenNeedsRaster(run.text)) {
          try { pdf.text(run.text, run.x, run.y, { renderingMode: 'invisible' }); } catch(e) {}
        }
      }

      // ── Layer 3: Link annotations ─────────────────────────────────────
      pageEl.querySelectorAll('a[href]').forEach(a => {
        if (a.dataset.tocPage) { // table of contents: jump within the PDF
          const r = a.getBoundingClientRect();
          try { const n = scTocPdfPage(a, pageEls); if (n) pdf.link((r.left - CR.left) * sx, (r.top - CR.top) * sy, r.width * sx, r.height * sy, { pageNumber: n }); } catch (e) {}
          return;
        }
        const raw = a.getAttribute('href') || '';
        if (!raw || raw.startsWith('javascript') || raw === '#' || raw.startsWith('#')) return;
        const dest = _pdfLinkHref(raw, a.dataset.noRedir === 'true');
        try {
          [...a.getClientRects()].forEach(r => {
            if (r.width < 1 || r.height < 1) return;
            const relX = r.left - CR.left, relY = r.top - CR.top;
            if (relX < -2 || relY < -2) return;
            pdf.link(relX * sx, relY * sy, r.width * sx, r.height * sy, { url: dest });
          });
        } catch(e) {}
      });

      // ── Layer 4: Image onclick annotations ───────────────────────────
      pageEl.querySelectorAll('img[data-img-onclick]').forEach(img => {
        const href = imgExportHref(img);
        if (!href) return;
        try {
          const r = img.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) return;
          const relX = r.left - CR.left, relY = r.top - CR.top;
          if (relX < -2 || relY < -2) return;
          pdf.link(relX * sx, relY * sy, r.width * sx, r.height * sy, { url: href });
        } catch(e) {}
      });
      addMapPinLinksToPDF(pdf, pageEl, CR, sx, sy);
      addBannerActionLinks(pdf, pageEl, CR, sx, sy);
      addFormFieldLinksToPDF(pdf, pageEl, CR, sx, sy); scVideoPdfQueue(pdf, pageEl, CR, sx, sy);
    }

    S.zoom = origZ; applyZoom();
    restoreFieldsAfterAcroFormCapture(_fieldRestore);
    _pdfHideStyle.remove();

    document.getElementById('pdfStatus').textContent = 'Saving\u2026';
    document.getElementById('pdfFill').style.width = '97%';
    await delay(30);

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
    document.getElementById('pdfStatus').textContent =
      'Done! Pixel-perfect with word-accurate text selection.';
    document.getElementById('pdfActions').style.display = 'flex';
    dlBtn.onclick = () => {
      dlBlob(S.pdfBlob, safeFile(getTitle()) + '.pdf');
      closeMdl('pdfMdl');
      showToast('Native PDF downloaded', 'success');
    };

  } catch(err) {
    try { applyZoom(); } catch(e) {}
    try { restoreFieldsAfterAcroFormCapture(_fieldRestore); } catch(e) {}
    try { _pdfHideStyle.remove(); } catch(e) {}
    document.getElementById('pdfStatus').textContent = 'Error: ' + err.message;
    document.getElementById('pdfFill').style.background = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))';
    document.getElementById('pdfFill').style.width = '100%';
    document.getElementById('pdfActions').style.display = 'flex';
    dlBtn.style.display = 'none';
    showToast('Native PDF failed: ' + err.message, 'error');
    console.error('[Native PDF]', err);
  }
}


/* ═══════════════════════════════════════════════════════
   STRUCTURED PDF — actually built, not screenshotted.
   No html2canvas raster layer at all: every word is drawn
   as real vector text, images are embedded as real image
   objects, and borders/fills are drawn as real vector
   shapes. Result is fully searchable/selectable, scales
   crisply, and is typically far smaller than a raster PDF.
   Limitation: only base-14 PDF fonts are available, so only
   Latin-alphabet text renders correctly (same constraint as
   Native PDF's font handling) — non-Latin scripts should use
   Scanned PDF instead.
═══════════════════════════════════════════════════════ */
function _cssColorToRgb(str) {
  if (!str) return [0, 0, 0];
  const m = str.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return [0, 0, 0];
  return [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3])];
}
function _cssAlpha(str) {
  if (!str) return 0;
  const m = str.match(/rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return 0;
  return m[1] === undefined ? 1 : +m[1];
}
function _mapPdfFont(fontFamily) {
  const ff = (fontFamily || '').toLowerCase();
  if (/courier|mono|consolas|menlo|"lucida console"/.test(ff)) return 'courier';
  if (/times|georgia|serif|cambria|garamond/.test(ff) && !/sans/.test(ff)) return 'times';
  return 'helvetica';
}
function _imgToDataURL(imgEl, targetCssW, targetCssH) {
  try {
    // Render into a canvas sized to the DISPLAYED box (not the source's
    // native pixel size) with smoothing on — otherwise a small source
    // icon stretched up by the PDF viewer comes out blocky, since PDF
    // viewers don't reliably interpolate embedded raster images the way
    // a browser does for a plain <img> on screen.
    const OVERSAMPLE = 3; // extra density so it stays crisp when the PDF is zoomed in
    const w = imgEl.naturalWidth || imgEl.width || 1;
    const h = imgEl.naturalHeight || imgEl.height || 1;
    const outW = Math.max(1, Math.round((targetCssW || w) * OVERSAMPLE));
    const outH = Math.max(1, Math.round((targetCssH || h) * OVERSAMPLE));
    const c = document.createElement('canvas');
    c.width = outW; c.height = outH;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(imgEl, 0, 0, outW, outH);
    const src = imgEl.currentSrc || imgEl.src || '';
    const wasJpeg = /^data:image\/jpe?g/i.test(src);
    return wasJpeg
      ? { url: c.toDataURL('image/jpeg', 0.92), jpeg: true }
      : { url: c.toDataURL('image/png'), jpeg: false };
  } catch(e) { return null; }
}

// ── Glyph-safety for real vector text ──────────────────────────────────
// jsPDF's standard 14 fonts only understand WinAnsi (~Windows-1252).
// Anything outside that — emoji, icon-font ligature glyphs from the
// Private Use Area, Bengali/other non-Latin scripts — gets silently
// mangled if handed to pdf.text() (bytes get reinterpreted 1:1, which is
// exactly the "Ø=Ý9"-style garbage this produces). Common WinAnsi
// punctuation (smart quotes, en/em dash, bullet, ellipsis, €, ™...) is
// safe and stays real vector text; anything else for a given token gets
// individually rasterized at that token's exact position instead, so it
// renders correctly rather than as mojibake or a missing glyph.
const _WINANSI_EXTRA = new Set([0x20AC,0x201A,0x0192,0x201E,0x2026,0x2020,0x2021,0x02C6,0x2030,
  0x0160,0x2039,0x0152,0x017D,0x2018,0x2019,0x201C,0x201D,0x2022,0x2013,0x2014,0x02DC,0x2122,
  0x0161,0x203A,0x0153,0x017E,0x0178]);
function _tokenNeedsRaster(token) {
  for (const ch of token) {
    const cp = ch.codePointAt(0);
    if (cp <= 0xFF) continue;
    if (_WINANSI_EXTRA.has(cp)) continue;
    return true;
  }
  return false;
}
function _rasterizeToken(token, cs, rectWpx, rectHpx) {
  try {
    const SCALE = 4; // oversample for crisp text at print/zoom resolution
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(rectWpx * SCALE));
    c.height = Math.max(1, Math.ceil(rectHpx * SCALE));
    const ctx = c.getContext('2d');
    ctx.scale(SCALE, SCALE);
    ctx.textBaseline = 'alphabetic';
    const fw = parseInt(cs.fontWeight) || 400;
    // Canvas's `font` shorthand requires multi-word family names to be
    // quoted (e.g. "Kalpurush Bold" needs quotes) or the whole value can
    // fail to parse and canvas silently falls back to a default font with
    // no glyphs for the script we're trying to draw — quote any family
    // name that isn't already quoted and contains a space.
    const families = cs.fontFamily.split(',').map(f => {
      f = f.trim();
      if (!f) return f;
      const bare = f.replace(/^["']|["']$/g, '');
      return /\s/.test(bare) && !/^["']/.test(f) ? '"' + bare + '"' : f;
    }).join(', ');
    ctx.font = (cs.fontStyle === 'italic' ? 'italic ' : '') + (fw >= 600 ? 'bold ' : '') +
      parseFloat(cs.fontSize) + 'px ' + families;
    ctx.fillStyle = cs.color;
    ctx.fillText(token, 0, rectHpx * 0.8);
    return c.toDataURL('image/png');
  } catch(e) { return null; }
}

async function exportPDFStructured() {
  lazyHydrateAll(false);
  window._pdfFormFieldQueue = []; window._pdfVideoQueue = [];
  openMdl('pdfMdl');
  document.getElementById('pdfTitle').textContent = 'Building Structured PDF\u2026';
  document.getElementById('pdfStatus').textContent = 'Preparing\u2026';
  document.getElementById('pdfFill').style.width = '5%';
  document.getElementById('pdfActions').style.display = 'none';
  const dlBtn = document.getElementById('pdfDlBtn');
  dlBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:16px">download</span>Download PDF';
  dlBtn.style.display = '';

  const _pdfHideStyle = document.createElement('style');
  _pdfHideStyle.textContent =
    '.image-resize-handle{display:none !important;}' +
    'img.selected{outline:none !important;border-color:transparent !important;}' +
    '.fw-field.selected{outline:none !important;}' +
    '.sc-banner-locked::after,.img-locked::after,.fw-field.fw-locked::after{display:none !important;}';
  document.head.appendChild(_pdfHideStyle);

  try {
    if (!window.jspdf || !window.jspdf.jsPDF) throw new Error('PDF library not loaded.');

    const { jsPDF } = window.jspdf;
    let pageEls = [...document.querySelectorAll('#editorArea .page')];
    if (Array.isArray(S.exportPageFilter)) pageEls = pageEls.filter((_, idx) => S.exportPageFilter.includes(idx + 1));

    const origZ = S.zoom; S.zoom = 100; applyZoom();
    await delay(200);
    // Fonts (especially custom-uploaded ones for non-Latin scripts) must be
    // FULLY loaded before <canvas> text rendering can use them — unlike
    // normal DOM text, canvas fillText() doesn't implicitly wait for a
    // font to finish loading, so a word rasterized too early can silently
    // fall back to a font with no glyphs for that script.
    try { await document.fonts.ready; } catch(e) {}

    let A4_W_MM = pgOf(pageEls[0]).w * 10, A4_H_MM = pgOf(pageEls[0]).h * 10;
    const pdf = new jsPDF({ unit: 'mm', format: pgPdfFormat(pgOf(pageEls[0])), orientation: pgOf(pageEls[0]).w > pgOf(pageEls[0]).h ? 'landscape' : 'portrait', compress: true });

    // Measure every fillable field's position BEFORE blanking its preview
    // text — blanking first would collapse each box to ~0 width, since
    // nothing sets an explicit width on it. Then blank, so the rasterized
    // page doesn't show stale preview text sitting underneath the real,
    // interactive AcroForm widget that will occupy that same spot.
    pageEls.forEach((pageEl, pi) => {
      const CRm = pageEl.getBoundingClientRect();
      collectFillableFields(pi, pageEl, CRm, pgOf(pageEl).w * 10 / CRm.width, pgOf(pageEl).h * 10 / CRm.height);
    });
    const _fieldRestore = prepFieldsForAcroFormCapture();

    const safeStr = (s) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ');
    // Split [start,end) into one entry per VISUAL line fragment — see the
    // matching comment in exportPDFNative for why this matters (hyphenated
    // words like "almond-shaped," can legally wrap mid-token).
    const getWordFragments = (textNode, start, end) => {
      if (end <= start) return [];
      try {
        const r = document.createRange();
        r.setStart(textNode, start);
        r.setEnd(textNode, end);
        const rects = [...r.getClientRects()].filter(rc => rc.width > 0.1 && rc.height > 0.1);
        if (!rects.length) return [];
        if (rects.length === 1) return [{ start, end, rect: rects[0] }];

        const topAt = (idx) => {
          const rr = document.createRange();
          rr.setStart(textNode, idx);
          rr.setEnd(textNode, idx + 1);
          const rc = rr.getClientRects()[0];
          return rc ? rc.top : null;
        };
        const firstTop = topAt(start);
        let lo = start, hi = end;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          const t = topAt(mid);
          if (t === null || Math.abs(t - firstTop) < 0.5) lo = mid + 1; else hi = mid;
        }
        if (lo <= start || lo >= end) {
          rects.sort((a, b) => (b.width * b.height) - (a.width * a.height));
          return [{ start, end, rect: rects[0] }];
        }
        return [...getWordFragments(textNode, start, lo), ...getWordFragments(textNode, lo, end)];
      } catch(e) { return []; }
    };

    let imgOk = 0, imgSkip = 0;

    for (let pi = 0; pi < pageEls.length; pi++) {
      { const _d = pgOf(pageEls[pi]); A4_W_MM = _d.w * 10; A4_H_MM = _d.h * 10; if (pi > 0) pdf.addPage(pgPdfFormat(_d), _d.w > _d.h ? 'landscape' : 'portrait'); }
      document.getElementById('pdfStatus').textContent =
        'Building page ' + (pi+1) + ' of ' + pageEls.length + '\u2026';
      document.getElementById('pdfFill').style.width = (8 + (pi / pageEls.length) * 85) + '%';
      if (typeof pi === 'undefined' || pi % 4 === 0) await delay(16);

      const pageEl = pageEls[pi];

      // Measure directly off the live, on-screen page — no clone. A
      // detached clone is a second layout the browser resolves separately;
      // reading positions straight from what's actually on screen is the
      // only way to guarantee the export can never diverge from the editor.
      const CR = pageEl.getBoundingClientRect();
      const sx = A4_W_MM / CR.width;
      const sy = A4_H_MM / CR.height;

      // Page background: honor the user's actual page background (solid
      // color or gradient, set via updateBackground()) instead of always
      // forcing plain white — Structured PDF used to hardcode white here
      // and silently discard any custom background.
      const bgValue = (pageEl.style.background || '').replace(/\s/g, '').toLowerCase();
      const bgIsDefaultWhite = !bgValue || bgValue === '#ffffff' || bgValue === 'rgb(255,255,255)';
      if (bgIsDefaultWhite) {
        pdf.setFillColor(255, 255, 255);
        pdf.rect(0, 0, A4_W_MM, A4_H_MM, 'F');
      } else {
        try {
          const bgClone = document.createElement('div');
          bgClone.style.cssText = `position:absolute;left:-9999px;top:0;width:${pageEl.offsetWidth}px;height:${pageEl.offsetHeight}px;background:${pageEl.style.background};`;
          document.body.appendChild(bgClone);
          const bgCanvas = await h2c(bgClone, { scale: 1, backgroundColor: null, logging: false });
          bgClone.remove();
          pdf.addImage(bgCanvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, A4_W_MM, A4_H_MM, undefined, 'FAST');
        } catch (e) {
          pdf.setFillColor(255, 255, 255);
          pdf.rect(0, 0, A4_W_MM, A4_H_MM, 'F');
        }
      }

      let lastFont = '', lastStyle = '', lastSize = -1, lastColor = '';

      const drawWords = (node) => {
        const full = node.textContent;
        if (!full.trim()) return;
        const par = node.parentElement;
        if (!par) return;
        const cs = window.getComputedStyle(par);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return;
        if (par.closest('.watermark,.image-resize-handle')) return;

        const fsPx = parseFloat(cs.fontSize) || 16;
        const fsPt = (fsPx / CR.height) * A4_H_MM * (72 / 25.4);
        const fw   = parseInt(cs.fontWeight) || 400;
        const isB  = fw >= 600;
        const isI  = cs.fontStyle === 'italic';
        const style = isB && isI ? 'bolditalic' : isB ? 'bold' : isI ? 'italic' : 'normal';
        const font = _mapPdfFont(cs.fontFamily);
        const [r, g, b] = _cssColorToRgb(cs.color);
        const colorKey = r + ',' + g + ',' + b;
        const deco = cs.textDecorationLine || '';
        const lhPx = parseFloat(cs.lineHeight) || fsPx * 1.3;
        let lastLineRelY = null;

        const tokenRegex = /(\S+|\s+)/g;
        let match;
        while ((match = tokenRegex.exec(full)) !== null) {
          const token = match[0];
          if (!token.trim()) continue;
          const tokenStart = match.index, tokenEnd = tokenStart + token.length;

          // Usually one fragment. A hyphenated word that wraps mid-token
          // produces more than one — handle each as its own line-fragment
          // so the position state below is always seeded from a fragment
          // that's actually on the line it claims to be on.
          const fragments = getWordFragments(node, tokenStart, tokenEnd);
          for (const frag of fragments) {
          const rect = frag.rect;
          if (!rect) continue;
          const relX = rect.left - CR.left;
          let relY = rect.top - CR.top;
          if (relX < -2 || relY < -2 || relX > CR.width + 2 || relY > CR.height + 2) continue;
          // Same defensive backstop as above: a word shouldn't land above
          // the previous word within the same run of text (LTR flow only
          // moves down or stays on the same line). If a mismeasured rect
          // sneaks through anyway, snap it back onto the current line
          // instead of letting it overlap the line above.
          if (lastLineRelY !== null && relY < lastLineRelY - lhPx * 0.35 && Math.abs(relY-lastLineRelY) < lhPx*2) relY = lastLineRelY;
          lastLineRelY = relY;

          const xMm = relX * sx, wMm = rect.width * sx;
          const baselineMm = Math.min(A4_H_MM - 0.1, Math.max(0.1, (relY + fsPx * 0.8) * sy));

          if (font !== lastFont || style !== lastStyle) { pdf.setFont(font, style); lastFont = font; lastStyle = style; }
          if (Math.abs(fsPt - lastSize) > 0.01) { pdf.setFontSize(fsPt); lastSize = fsPt; }
          if (colorKey !== lastColor) { pdf.setTextColor(r, g, b); lastColor = colorKey; }

          const fragText = full.slice(frag.start, frag.end);
          if (_tokenNeedsRaster(fragText)) {
            // Emoji / icon glyphs / non-Latin script this token's font can't
            // encode — rasterize just this fragment in place instead of
            // corrupting it as text.
            const png = _rasterizeToken(fragText, cs, rect.width, rect.height);
            if (png) { try { pdf.addImage(png, 'PNG', xMm, relY * sy, wMm, rect.height * sy, undefined, 'FAST'); } catch(e) {} }
          } else {
            // Draw glyph-by-glyph, each pinned to its OWN browser-measured
            // position, instead of drawing the whole word at its left edge.
            // jsPDF's standard fonts (Helvetica/Times/Courier) are stand-ins
            // for whatever font the document actually uses (Segoe UI, Arial,
            // a custom upload...) and their character widths don't exactly
            // match. Drawing a full word at one x and letting jsPDF lay out
            // its own (usually wider) glyphs from there is what let text run
            // past the margin even though the browser had already wrapped
            // that word onto a line it fit on. Positioning every character
            // independently means a width mismatch can only ever affect
            // that one glyph, never accumulate across a word or push
            // anything past where the browser actually placed it.
            for (let ci = frag.start; ci < frag.end; ci++) {
              const cFrags = getWordFragments(node, ci, ci + 1);
              const cRect = cFrags.length ? cFrags[0].rect : null;
              if (!cRect) continue;
              const cRelX = cRect.left - CR.left;
              let cRelY = cRect.top - CR.top;
              if (cRelX < -2 || cRelY < -2 || cRelX > CR.width + 2 || cRelY > CR.height + 2) continue;
              if (lastLineRelY !== null && cRelY < lastLineRelY - lhPx * 0.35) cRelY = lastLineRelY;
              lastLineRelY = cRelY;
              const cxMm = cRelX * sx;
              const cBaselineMm = Math.min(A4_H_MM - 0.1, Math.max(0.1, (cRelY + fsPx * 0.8) * sy));
              try { pdf.text(safeStr(full[ci]), cxMm, cBaselineMm); } catch(e) {}
            }
          }

          if (deco.includes('underline')) {
            const lineY = Math.min(A4_H_MM - 0.05, baselineMm + fsPt * 0.035 * (25.4/72));
            pdf.setDrawColor(r, g, b);
            pdf.setLineWidth(Math.max(0.05, fsPt * 0.04 * (25.4/72)));
            pdf.line(xMm, lineY, xMm + wMm, lineY);
          } else if (deco.includes('line-through')) {
            const lineY = baselineMm - fsPt * 0.28 * (25.4/72);
            pdf.setDrawColor(r, g, b);
            pdf.setLineWidth(Math.max(0.05, fsPt * 0.04 * (25.4/72)));
            pdf.line(xMm, lineY, xMm + wMm, lineY);
          }
          }
        }
      };

      const drawBgAndBorder = (el, cs) => {
        const rect = el.getBoundingClientRect();
        if (rect.width < 0.5 || rect.height < 0.5) return;
        const relX = rect.left - CR.left, relY = rect.top - CR.top;
        if (relX > CR.width || relY > CR.height || relX + rect.width < 0 || relY + rect.height < 0) return;
        const xMm = relX * sx, yMm = relY * sy, wMm = rect.width * sx, hMm = rect.height * sy;

        const bgA = _cssAlpha(cs.backgroundColor);
        if (bgA > 0.02) {
          const [br, bg, bb] = _cssColorToRgb(cs.backgroundColor);
          pdf.setFillColor(br, bg, bb);
          pdf.rect(xMm, yMm, wMm, hMm, 'F');
        }

        const sides = [
          ['borderTopWidth', 'borderTopColor', 'borderTopStyle', xMm, yMm, xMm + wMm, yMm],
          ['borderBottomWidth', 'borderBottomColor', 'borderBottomStyle', xMm, yMm + hMm, xMm + wMm, yMm + hMm],
          ['borderLeftWidth', 'borderLeftColor', 'borderLeftStyle', xMm, yMm, xMm, yMm + hMm],
          ['borderRightWidth', 'borderRightColor', 'borderRightStyle', xMm + wMm, yMm, xMm + wMm, yMm + hMm],
        ];
        for (const [wProp, cProp, sProp, x1, y1, x2, y2] of sides) {
          const bw = parseFloat(cs[wProp]);
          if (!bw || cs[sProp] === 'none') continue;
          if (_cssAlpha(cs[cProp]) < 0.02) continue; // transparent border — nothing to draw
          const [lr, lg, lb] = _cssColorToRgb(cs[cProp]);
          pdf.setDrawColor(lr, lg, lb);
          pdf.setLineWidth(Math.max(0.05, bw * sx));
          if (cs[sProp] === 'dashed' || cs[sProp] === 'dotted') pdf.setLineDashPattern([bw * sx * (cs[sProp]==='dotted'?0.5:2)], 0);
          else pdf.setLineDashPattern([], 0);
          pdf.line(x1, y1, x2, y2);
        }
        pdf.setLineDashPattern([], 0);
      };

      const walk = (node) => {
        if (node.nodeType === Node.TEXT_NODE) { drawWords(node); return; }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const tag = node.tagName.toLowerCase();
        if (tag === 'script' || tag === 'style') return;
        if (node.classList && (node.classList.contains('watermark') || node.classList.contains('image-resize-handle'))) return;
        const cs = window.getComputedStyle(node);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return;

        if (tag === 'img') {
          const rect = node.getBoundingClientRect();
          const relX = rect.left - CR.left, relY = rect.top - CR.top;
          if (rect.width > 1 && rect.height > 1 && relX < CR.width && relY < CR.height && relX + rect.width > 0 && relY + rect.height > 0) {
            const data = _imgToDataURL(node, rect.width, rect.height);
            if (data) {
              try {
                pdf.addImage(data.url, data.jpeg ? 'JPEG' : 'PNG',
                  relX * sx, relY * sy, rect.width * sx, rect.height * sy, undefined, 'FAST');
                imgOk++;
              } catch(e) { imgSkip++; }
            } else imgSkip++;
          }
          return; // images have no text/element children to walk
        }

        if (tag === 'hr') { drawBgAndBorder(node, cs); return; }

        drawBgAndBorder(node, cs);
        for (const child of node.childNodes) walk(child);
      };

      const sources = [
        pageEl.querySelector('.page-header-area'),
        pageEl.querySelector('.page-content'),
        pageEl.querySelector('.page-footer-area'),
        pageEl.querySelector('.page-num-stamp'),
      ].filter(Boolean);
      for (const src of sources) walk(src);

      if (typeof wmPdfOverlay === 'function') wmPdfOverlay(pdf, pageEl, A4_W_MM, A4_H_MM);
      // Link annotations
      pageEl.querySelectorAll('a[href]').forEach(a => {
        if (a.dataset.tocPage) { // table of contents: jump within the PDF
          const r = a.getBoundingClientRect();
          try { const n = scTocPdfPage(a, pageEls); if (n) pdf.link((r.left - CR.left) * sx, (r.top - CR.top) * sy, r.width * sx, r.height * sy, { pageNumber: n }); } catch (e) {}
          return;
        }
        const raw = a.getAttribute('href') || '';
        if (!raw || raw.startsWith('javascript') || raw === '#' || raw.startsWith('#')) return;
        const dest = _pdfLinkHref(raw, a.dataset.noRedir === 'true');
        try {
          [...a.getClientRects()].forEach(r => {
            if (r.width < 1 || r.height < 1) return;
            const relX = r.left - CR.left, relY = r.top - CR.top;
            if (relX < -2 || relY < -2) return;
            pdf.link(relX * sx, relY * sy, r.width * sx, r.height * sy, { url: dest });
          });
        } catch(e) {}
      });
      pageEl.querySelectorAll('img[data-img-onclick]').forEach(img => {
        const href = imgExportHref(img);
        if (!href) return;
        try {
          const r = img.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) return;
          const relX = r.left - CR.left, relY = r.top - CR.top;
          if (relX < -2 || relY < -2) return;
          pdf.link(relX * sx, relY * sy, r.width * sx, r.height * sy, { url: href });
        } catch(e) {}
      });
      addMapPinLinksToPDF(pdf, pageEl, CR, sx, sy);
      addBannerActionLinks(pdf, pageEl, CR, sx, sy);
      addFormFieldLinksToPDF(pdf, pageEl, CR, sx, sy); scVideoPdfQueue(pdf, pageEl, CR, sx, sy);

      // Custom page-margin designs (CMARG) are decorative SVG overlays with
      // no direct vector-PDF equivalent here, so rasterize just that
      // overlay (transparent background) and composite it as a full-page
      // image on top of the real vector text/content — Structured PDF used
      // to skip these entirely even when enabled and visible in the editor.
      const marginOverlay = pageEl.querySelector('.page-margin-overlay');
      if (marginOverlay) {
        try {
          const ovCanvas = await h2c(marginOverlay, {
            scale: 2, backgroundColor: null, useCORS: true, allowTaint: true, logging: false,
            width: marginOverlay.offsetWidth || pageEl.offsetWidth,
            height: marginOverlay.offsetHeight || pageEl.offsetHeight,
          });
          pdf.addImage(ovCanvas.toDataURL('image/png'), 'PNG', 0, 0, A4_W_MM, A4_H_MM, undefined, 'FAST');
        } catch (e) {}
      }
    }

    S.zoom = origZ; applyZoom();
    restoreFieldsAfterAcroFormCapture(_fieldRestore);
    _pdfHideStyle.remove();

    document.getElementById('pdfStatus').textContent = 'Saving\u2026';
    document.getElementById('pdfFill').style.width = '97%';
    await delay(30);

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
    document.getElementById('pdfStatus').textContent =
      'Done! Built ' + pageEls.length + ' page' + (pageEls.length===1?'':'s') +
      ' — real text & vector PDF' + (imgSkip ? (' (' + imgSkip + ' image' + (imgSkip===1?'':'s') + ' skipped)') : '') + '.';
    document.getElementById('pdfActions').style.display = 'flex';
    dlBtn.onclick = () => {
      dlBlob(S.pdfBlob, safeFile(getTitle()) + '.pdf');
      closeMdl('pdfMdl');
      showToast('Structured PDF downloaded', 'success');
    };

  } catch(err) {
    try { applyZoom(); } catch(e) {}
    try { restoreFieldsAfterAcroFormCapture(_fieldRestore); } catch(e) {}
    try { _pdfHideStyle.remove(); } catch(e) {}
    document.getElementById('pdfStatus').textContent = 'Error: ' + err.message;
    document.getElementById('pdfFill').style.background = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))';
    document.getElementById('pdfFill').style.width = '100%';
    document.getElementById('pdfActions').style.display = 'flex';
    dlBtn.style.display = 'none';
    showToast('Structured PDF failed: ' + err.message, 'error');
    console.error('[Structured PDF]', err);
  }
}
