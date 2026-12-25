'use strict';
// Free-floating elements (drag-placed images, form fields) are saved with
// left/top relative to their nearest positioned ancestor at save time. That
// used to be .page; it's been .page-content since the layout change that
// added `position:relative` there (MIGRATION_BUILD). A file saved under the
// old anchor will render those elements offset by whatever .page-content is
// inset from .page (header height, margins, etc) — same symptom on any
// pre-change file regardless of how old it is. Detect via meta.lastLoaded
// rather than trying to enumerate every historical build's quirks.
// Must run after loadData() has rendered the page (so offsets reflect the
// real header/margin layout) and before collectData() re-serializes it.
function migrateLegacyAbsPositions(data) {
  if (data && data.meta && typeof data.meta.lastLoaded === 'number' && data.meta.lastLoaded >= MIGRATION_BUILD) return;
  document.querySelectorAll('#editorArea .page').forEach(pageEl => {
    const pc = pageEl.querySelector(':scope > .page-content');
    if (!pc) return;
    const dx = pc.offsetLeft, dy = pc.offsetTop;
    if (!dx && !dy) return;
    pc.querySelectorAll('[style*="position: absolute"],[style*="position:absolute"]').forEach(el => {
      const left = parseFloat(el.style.left) || 0;
      const top  = parseFloat(el.style.top)  || 0;
      el.style.left = (left - dx) + 'px';
      el.style.top  = (top  - dy) + 'px';
    });
  });
}

function loadData(data) {
  if (_mgReady) MG.loading = true;      // loading a document must never be "blocked" by the margin barrier
  try { return _loadDataCore(data); }
  finally { if (_mgReady) queueMicrotask(() => { MG.loading = false; mgSnapAll(); mgScheduleGuides(); }); }
}
function _loadDataCore(data) {
  _isLoadingData = true;
  // Reset any in-progress multi-snippet selection from a previous document —
  // the old wrapper elements are about to be discarded along with the page
  // content, so there's nothing to unwrap, just clear the tracking state.
  if (typeof SNIP !== 'undefined') {
    SNIP.items = [];
    document.getElementById('snippetPanel')?.classList.remove('open');
    document.getElementById('snippetToolbar')?.classList.remove('open');
    document.body.classList.remove('sc-snippet-bar-on');
    const chipsEl = document.getElementById('snippetToolbarChips');
    if (chipsEl) chipsEl.innerHTML = '';
  }
  // ── Restore embedded fonts first so they are available when content renders ──
  if (data.embeddedFonts && typeof data.embeddedFonts === 'object') {
    Object.entries(data.embeddedFonts).forEach(([name, font]) => {
      if (font.type === 'file' && font.data) {
        // Inject @font-face into the document head
        if (!document.querySelector(`style[data-efont="${CSS.escape(name)}"]`)) {
          const style = document.createElement('style');
          style.dataset.efont = name;
          style.textContent = `@font-face { font-family: '${name}'; src: url('${font.data}'); }`;
          document.head.appendChild(style);
        }
        // Register with FontFace API so browser knows about it
        if (!S.fonts[name]) {
          const face = new FontFace(name, `url(${font.data})`);
          face.load().then(f => { document.fonts.add(f); }).catch(() => {});
          S.fonts[name] = font.data;
          addFcFontOption(name);
        }
      }
    });
  }

  // ── Restore imported online font links ──
  // BUGFIX: this used to only call injectOnlineFontLink(), which drops a
  // <link> into <head> so the font renders — but never registered the font
  // in _fcLoadedOnlineFonts or the font-chooser list. That caused two bugs:
  //   1) The font visibly worked but was missing from the font list (it was
  //      never added via addFcFontOption).
  //   2) Worse: collectData()/getImportedFontLinks() read the document's
  //      importedFontLinks straight from the global _fcLoadedOnlineFonts
  //      set. Since restoring never populated that set, the autosave that
  //      fires ~200ms after load (see bottom of this function) re-saved the
  //      document WITHOUT the font link at all — so the next time the doc
  //      was opened, there was nothing left to restore and it silently fell
  //      back to the default font.
  // Fix: register each restored link the same way the "load a font" UI does.
  if (data.importedFontLinks && Array.isArray(data.importedFontLinks)) {
    data.importedFontLinks.forEach(url => {
      const fontName = extractFontNameFromUrl(url);
      if (!fontName) return;
      injectOnlineFontLink(url, fontName);
      addFcFontOption(fontName);
      if (!_fcLoadedOnlineFonts) _fcLoadedOnlineFonts = new Set();
      if (!_fcLoadedOnlineFonts.has(url)) {
        _fcLoadedOnlineFonts.add(url);
        localStorage.setItem('sc_loaded_online_fonts', JSON.stringify([..._fcLoadedOnlineFonts]));
      }
    });
  }

  if (data.title) document.getElementById('docTitle').value = data.title;

  // ── Restore all settings ──
  if (data.settings) {
    const s = data.settings;
    const el = id => document.getElementById(id);
    const set = (id, val) => { const e = el(id); if (e && val !== undefined && val !== null) e.value = val; };
    const chk = (id, val) => { const e = el(id); if (e && val !== undefined) e.checked = !!val; };

    // ── Margins ──
    if (s.margin !== undefined) { set('pageMargin', s.margin); updateMargins(s.margin); }
    if (s.marginTop !== undefined) set('marginTop', s.marginTop);
    if (s.marginBottom !== undefined) set('marginBottom', s.marginBottom);
    if (s.marginLeft !== undefined) set('marginLeft', s.marginLeft);
    if (s.marginRight !== undefined) set('marginRight', s.marginRight);
    if (s.marginTop !== undefined || s.marginLeft !== undefined) updateIndividualMargins();
    if (s.allowMarginOverride !== undefined && typeof mgSetOverride === 'function') mgSetOverride(s.allowMarginOverride, true);

    // ── Page background ──
    if (s.bgType !== undefined) { set('bgType', s.bgType); toggleGradientUI(s.bgType); }
    if (s.bgColor !== undefined) set('bgColor', s.bgColor);
    if (s.bgColor2 !== undefined) set('bgColor2', s.bgColor2);
    if (s.angle !== undefined) set('gradientAngle', s.angle);

    // ── Typography ──
    if (s.spacing !== undefined) { set('lineSpacing', s.spacing); updateLineSpacing(s.spacing); }
    if (s.wordSpacing !== undefined) { set('wordSpacing', s.wordSpacing); updateWordSpacing(s.wordSpacing); }
    if (s.font) {
      S.font = s.font;
      const sfEl = el('selectedFont');
      if (sfEl) sfEl.textContent = s.font;
      if (s.font !== 'Default') {
        setTimeout(() => {
          document.querySelectorAll('#editorArea .page-content').forEach(p => { p.style.fontFamily = s.font; });
        }, 200);
      }
    }
    if (s.zoom !== undefined) { S.zoom = s.zoom; applyZoom(); }

    // ── Watermark ──
    if (s.watermark !== undefined) set('watermarkText', s.watermark);
    if (s.wmColor !== undefined) set('wmColor', s.wmColor);
    if (s.wmFontSize !== undefined) set('wmFontSize', s.wmFontSize);
    if (s.wmPosition !== undefined) set('wmPosition', s.wmPosition);
    if (s.wmBold !== undefined) chk('wmBold', s.wmBold);
    if (s.wmFont !== undefined) { wmEnsureFontOption(s.wmFont); set('wmFont', s.wmFont); }

    // ── Page numbering ──
    if (s.pnEnabled !== undefined) {
      const pnOn = s.pnEnabled === true || s.pnEnabled === 'true';
      chk('pnEnabled', pnOn);
      togglePageNumbering(pnOn);
    }
    if (s.pnPages !== undefined) set('pnPages', s.pnPages);
    if (s.pnStart !== undefined) set('pnStart', s.pnStart);
    if (s.pnPosition) {
      PN.position = s.pnPosition;
      document.querySelectorAll('.pn-pos-btn').forEach(b => b.classList.toggle('active', b.dataset.pos === s.pnPosition));
    }
    if (s.pnFormats) {
      PN.formats = new Set(s.pnFormats);
      document.querySelectorAll('.pn-fmt-btn').forEach(b => b.classList.toggle('active', s.pnFormats.includes(b.dataset.fmt)));
    }
    if (s.pnSize !== undefined) set('pnSize', s.pnSize);
    if (s.pnColor !== undefined) set('pnColor', s.pnColor);
    if (s.pnHighlight !== undefined) set('pnHighlight', s.pnHighlight);

    // ── Custom margins ──
    if (s.customMargins && Array.isArray(s.customMargins)) {
      s.customMargins.forEach(cm => { if (!CMARG.custom.find(c => c.id === cm.id)) CMARG.custom.push(cm); });
    }
    if (s.customMarginsEnabled) {
      CMARG.enabled = true;
      chk('customMarginsEnabled', true);
      const sec = el('customMarginsSection');
      if (sec) sec.classList.add('active');
    }
    if (s.activeMargins && Array.isArray(s.activeMargins)) {
      CMARG.active = s.activeMargins;
      renderCmargActiveList();
    }

    // ── Page ruler / scaling ──
    if (s.scalingEnabled !== undefined) {
      chk('scalingEnabled', s.scalingEnabled);
      if (typeof togglePageScaling === 'function') togglePageScaling(!!s.scalingEnabled);
    }
    if (s.lazyPagesEnabled !== undefined && typeof toggleLazyPages === 'function') {
      LAZY.manual = !!s.lazyPagesManual;
      toggleLazyPages(!!s.lazyPagesEnabled, false);
      setTimeout(lazyAutoCheck, 0);
    }
    if (s.scaleUnit) {
      SCALE_STATE.unit = s.scaleUnit;
      document.querySelectorAll('#scaleUnitChips .scale-chip').forEach(b => b.classList.toggle('active', b.dataset.val === s.scaleUnit));
    }
    if (s.scaleInterval !== undefined) {
      SCALE_STATE.interval = s.scaleInterval;
      document.querySelectorAll('#scaleIntervalChips .scale-chip').forEach(b => b.classList.toggle('active', String(b.dataset.val) === String(s.scaleInterval)));
    }
    if (s.scaleRulerSize !== undefined) {
      set('scaleRulerSize', s.scaleRulerSize);
      SCALE_STATE.rulerSize = parseInt(s.scaleRulerSize) || 28;
    }

    // ── Assistive writing (guarded — only apply if AW state object exists) ──
    if (typeof AW !== 'undefined') {
      if (s.awSpellCheck !== undefined) { chk('awSpellCheck', s.awSpellCheck); if (typeof toggleSpellCheck === 'function') try { toggleSpellCheck(!!s.awSpellCheck); } catch(e) {} }
      if (s.awWordPred !== undefined) { chk('awWordPred', s.awWordPred); if (typeof toggleWordPrediction === 'function') try { toggleWordPrediction(!!s.awWordPred); } catch(e) {} }
      if (s.awSentPred && typeof spRestore === 'function') try { spRestore(); } catch(e) {}
      if (s.awSentPred === false && typeof toggleSentencePrediction === 'function') { chk('awSentPred', false); toggleSentencePrediction(false); }
      if (s.awAutoAssist !== undefined) { chk('awAutoAssist', s.awAutoAssist); if (typeof toggleAutoAssist === 'function') try { toggleAutoAssist(!!s.awAutoAssist); } catch(e) {} }
      if (s.awGrammarCheck !== undefined) { chk('awGrammarCheck', s.awGrammarCheck); if (typeof toggleGrammarCheck === 'function') try { toggleGrammarCheck(!!s.awGrammarCheck); } catch(e) {} }
      if (s.awOffensive !== undefined) { chk('awOffensive', s.awOffensive); if (typeof toggleOffensiveCheck === 'function') try { toggleOffensiveCheck(!!s.awOffensive); } catch(e) {} }
      if (s.awPlaceholder !== undefined) { chk('awPlaceholder', s.awPlaceholder); if (typeof togglePlaceholderBlocks === 'function') try { togglePlaceholderBlocks(!!s.awPlaceholder); } catch(e) {} }
    }

    // ── Editor mode ──
    if (s.editorMode && typeof setEditorMode === 'function') setEditorMode(s.editorMode);

    // ── LaTeX color ──
    if (s.latexCustomColor !== undefined) {
      set('latexCustomColor', s.latexCustomColor);
      if (typeof setLatexColor === 'function') setLatexColor(s.latexCustomColor, null);
    }
    if (s.redirPreview !== undefined) {
      chk('redirPreviewToggle', s.redirPreview);
      REDIR.enabled = !!s.redirPreview;
    }
  }
  resetPages();
  _lazyBuildPages(data);
  _isLoadingData = false;
  certResyncAll();
  certStartWatching();
  // Apply background and page numbers AFTER all pages exist
  updateBackground();
  if (typeof wmRestoreLayers === 'function') wmRestoreLayers(data.wmLayers);
  bindPages(); updatePageIndicator(); updateWordCount(); updateWatermark(); renderPageNumbers();
  setTimeout(() => applyPageMarginDesigns(), 100);
  // Double-check every font actually used in the document is loaded, and
  // auto-load anything missing (covers fonts whose link failed to restore,
  // or documents saved before the importedFontLinks fix above existed).
  // Runs before the autosave below so any recovered font gets persisted.
  setTimeout(() => { verifyAndAutoLoadDocumentFonts(); }, 120);
  // Trigger a save so all restored settings are persisted (e.g. after version restore)
  setTimeout(() => scheduleAutoSave(), 200);
  // Restore locks. The class saved in the page HTML is the reliable record: the src list
  // stops matching when export recompresses an image, and it never covered form fields.
  const _lockedSrcs = new Set((data.settings && data.settings.lockedImageSrcs) || []);
  // Also support legacy global lock flag
  const _globalLock = !!(data.meta && data.meta.lockImages);
  S.lockedImgs.clear();
  S.lockedFields.clear();
  setTimeout(() => {
    document.querySelectorAll('#editorArea .page-content img').forEach(img => {
      if (_globalLock || _lockedSrcs.has(img.src) || img.classList.contains('img-locked')) {
        S.lockedImgs.add(img);
        img.classList.add('img-locked');
        img.title = 'Image locked — hold to unlock';
      }
    });
    scRestoreLocks(document.getElementById('editorArea'));
  }, 250);
  setTimeout(() => {
    document.querySelectorAll('#editorArea .page-content img').forEach(wireImg);
    document.querySelectorAll('#editorArea .page-content .fw-field').forEach(wireFormField);
    document.querySelectorAll('#editorArea .page-content .sc-banner').forEach(wireBanner);
    document.querySelectorAll('#editorArea .page-content table').forEach(scStyleBareTable);
  }, 100);
  checkContent();
  scheduleAutoSave();
}

/* Imported or old tables may have no styling: fill in only what is missing,
   so borders, padding and spacing chosen in the table tools survive reopening. */
function scStyleBareTable(t) {
  if (!t.style.borderCollapse) t.style.borderCollapse = 'collapse';
  t.querySelectorAll('td,th').forEach(c => {
    const s = c.style;
    if (!(s.borderTopStyle || s.borderRightStyle || s.borderBottomStyle || s.borderLeftStyle)) s.border = '1px solid #ccc';
    if (!(s.paddingTop || s.paddingRight || s.paddingBottom || s.paddingLeft)) s.padding = '6px 8px';
  });
}

function scRestoreLocks(root) {
  root.querySelectorAll('.fw-field.fw-locked').forEach(f => S.lockedFields.add(f));
  root.querySelectorAll('img.img-locked, .sc-banner[data-banner-locked="true"]').forEach(el => S.lockedImgs.add(el));
}

function resetPages() {
  const area = document.getElementById('editorArea');
  const btn  = area.querySelector('.add-page-btn');

  // ── Remove every page-outer except the first ──
  const outers = [...area.querySelectorAll('.page-outer')];
  outers.forEach((o, i) => { if (i > 0) o.remove(); });

  // ── Also remove any bare .page not wrapped in a .page-outer ──
  [...area.querySelectorAll('.page')].forEach((p, i) => {
    if (i > 0 && !p.closest('.page-outer')) p.remove();
  });

  // ── Ensure exactly one page-outer exists (re-create if page 1 was deleted) ──
  const remaining = area.querySelector('.page-outer');
  if (!remaining) {
    const outer = document.createElement('div');
    outer.className = 'page-outer'; outer.id = 'pageOuter1';
    const page = document.createElement('div');
    page.className = 'page'; page.id = 'page1';
    page.innerHTML =
      '<div class="watermark" id="watermark1"></div>' +
      '<div class="page-header-area" id="pageHeader1" data-placeholder="Header\u2026"></div>' +
      '<div class="page-content" contenteditable="true" id="pageContent1"></div>' +
      '<div class="page-footer-area" id="pageFooter1" data-placeholder="Footer\u2026"></div>';
    outer.appendChild(page);
    btn ? area.insertBefore(outer, btn) : area.prepend(outer);
  }

  // ── Clear the first page's content using DOM-order accessors (no hardcoded IDs) ──
  const firstPage = area.querySelector('.page-outer .page');
  if (firstPage) {
    const pc = firstPage.querySelector('.page-content');
    const ph = firstPage.querySelector('.page-header-area');
    const pf = firstPage.querySelector('.page-footer-area');
    if (pc) pc.innerHTML = '';
    if (ph) ph.innerHTML = '';
    if (pf) pf.innerHTML = '';
    pgApplyEl(firstPage, null);
  }

  S.pageCount = 1;
  const ind = document.getElementById('pageIndicator');
  if (ind) ind.textContent = '1/1';
}

/* ═══════════════════════════════════════════════════════
   TEMPLATE SHARING
═══════════════════════════════════════════════════════ */
function shareTemplate(mode) {
  const data = collectData();
  const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(data))));
  const url = `${location.origin}${location.pathname}#TMP=${encoded}`;
  if (url.length > 8000) showToast('Warning: link may be too large for some browsers', 'info');
  if (mode === 'open') { window.open(url, '_blank'); }
  else { navigator.clipboard.writeText(url).then(() => showToast('Link copied!', 'success')).catch(() => showToast('Could not copy link', 'error')); }
}

function getTemplateLinks() {
  const data = collectData();
  const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(data))));
  const base = `${location.origin}${location.pathname}`;
  return {
    edit: base + '#TMP=' + encoded,
    view: base + '#VIEW=' + encoded,
  };
}

/* Re-encodes all #TMP= and #VIEW= links in the live document so they
   reflect the current document state before any export or print. */
function refreshSpecialBtns() {
  const anchors = [...document.querySelectorAll('#editorArea .page-content a[href], #editorArea .page-header-area a[href], #editorArea .page-footer-area a[href]')];
  const hasTmp  = anchors.some(a => a.getAttribute('href').includes('#TMP='));
  const hasView = anchors.some(a => a.getAttribute('href').includes('#VIEW='));
  if (!hasTmp && !hasView) return; // nothing to update
  const links = getTemplateLinks();
  anchors.forEach(a => {
    const href = a.getAttribute('href') || '';
    if (href.includes('#TMP='))  a.setAttribute('href', links.edit);
    if (href.includes('#VIEW=')) a.setAttribute('href', links.view);
  });
}

function loadTemplateFromHash() {
  const hash = location.hash;
  if (hash.startsWith('#TMP=')) {
    try {
      const data = JSON.parse(decodeURIComponent(escape(atob(hash.slice(5)))));
      const title = data.title || data.meta?.title || 'Untitled Document';
      data.title = title;
      setTimeout(() => {
        loadData(data);
        document.getElementById('docTitle').value = title; // re-stamp — loadData won't fire if data.title was missing
        history.replaceState(null, '', ' ');
        showToast('Template loaded!', 'success');
      }, 300);
    } catch(e) { console.error(e); showToast('Failed to load template', 'error'); }
  } else if (hash.startsWith('#VIEW=')) {
    const payload = hash.slice(6);
    if (/^https?:\/\//i.test(payload)) {
      // #VIEW=<url> — fetch a document from a URL and open it read-only,
      // same fetch path as #SRC=<url> but forced into viewing mode.
      history.replaceState(null, '', ' ');
      showToast('Loading document from URL\u2026', 'info');
      fetch(payload)
        .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
        .then(async text => {
          let data = JSON.parse(text);
          if (data && data.scdEnc) data = await scdUnlockIfNeeded(data, 'document.scd');
          if (!data.pages) throw new Error('Not a valid SCD file');
          let name;
          try { name = decodeURIComponent(payload.split('/').pop().split('?')[0].replace(/\.scd$/i, '')); } catch(_) { name = ''; }
          const title = data.title || data.meta?.title || name || 'Untitled Document';
          data.title = title;
          setTimeout(() => {
            loadData(data);
            document.getElementById('docTitle').value = title;
            setEditorMode('viewing');
            showToast('Opened in viewing mode', 'success');
          }, 300);
        })
        .catch(e => { console.error(e); showToast('Failed to load document from URL: ' + e.message, 'error'); });
    } else {
      try {
        const data = JSON.parse(decodeURIComponent(escape(atob(payload))));
        const title = data.title || data.meta?.title || 'Untitled Document';
        data.title = title;
        setTimeout(() => {
          loadData(data);
          document.getElementById('docTitle').value = title; // re-stamp — loadData won't fire if data.title was missing
          history.replaceState(null, '', ' ');
          setEditorMode('viewing');
          showToast('Opened in viewing mode', 'success');
        }, 300);
      } catch(e) { console.error(e); showToast('Failed to load template', 'error'); }
    }
  } else if (hash.startsWith('#OPENLOCAL=')) {
    const localId = hash.slice('#OPENLOCAL='.length);
    if (!localId) { showToast('No document ID provided', 'error'); return; }
    history.replaceState(null, '', ' ');
    showToast('Opening new document\u2026', 'info');
    (async () => {
      try {
        await DOC.flush();
        const db = await openDB();
        const rec = await new Promise((res, rej) => {
          const tx = db.transaction(STORE, 'readonly');
          const req = tx.objectStore(STORE).get(localId);
          req.onsuccess = () => res(req.result);
          req.onerror = e => rej(e.target.error);
        });
        if (!rec || !rec.data) throw new Error('Document not found');
        const data = JSON.parse(rec.data);
        _currentDocId      = localId;
        _currentDocIsLive  = false;
        _currentDocDriveId = null;
        DOC.lockedTitle     = rec.title || data.title || 'Untitled Document';
        data.title          = DOC.lockedTitle; // always honour the stored title, not whatever's in JSON
        setTimeout(() => {
          loadData(data);
          document.getElementById('docTitle').value = DOC.lockedTitle; // re-stamp after loadData
          showToast('Document created!', 'success');
        }, 300);
      } catch(e) {
        console.error(e);
        showToast('Failed to open new document: ' + e.message, 'error');
      }
    })();
  } else if (hash.startsWith('#SRC=drive:')) {
    const fileId = hash.slice('#SRC=drive:'.length);
    if (!fileId) { showToast('No Drive file ID provided', 'error'); return; }
    history.replaceState(null, '', ' ');
    showToast('Loading shared document\u2026', 'info');
    (async () => {
      try {
        await DOC.flush(); // save/settle whatever was already open first
        const text = await driveFetchPublicContent(fileId);
        const data = JSON.parse(text);
        if (!data.pages) throw new Error('Not a valid SCD file');
        // Stamp identity BEFORE loadData, same pattern as opening a live Drive doc —
        // if the viewer is the owner, edits will save straight back to this file;
        // if not, Drive will simply reject the save (403) since they're a Viewer.
        _currentDocId      = null;
        _currentDocIsLive  = true;
        _currentDocDriveId = fileId;
        const title = data.title || data.meta?.title || 'Untitled Document';
        data.title         = title; // bake it in so loadData restores it
        DOC.lockedTitle    = title;
        setTimeout(() => {
          loadData(data);
          document.getElementById('docTitle').value = title; // re-stamp — loadData won't fire if data.title was missing
          showToast('Shared document loaded!', 'success');
        }, 300);
      } catch(e) {
        console.error(e);
        showToast('Failed to load shared document: ' + e.message, 'error');
      }
    })();
  } else if (hash.startsWith('#SRC=')) {
    const srcUrl = hash.slice(5);
    if (!srcUrl) { showToast('No URL provided for #SRC', 'error'); return; }
    history.replaceState(null, '', ' ');
    showToast('Loading document from URL\u2026', 'info');
    fetch(srcUrl)
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .then(async text => {
        let data = JSON.parse(text);
        if (data && data.scdEnc) data = await scdUnlockIfNeeded(data, 'document.scd');
        if (!data.pages) throw new Error('Not a valid SCD file');
        let name;
        try { name = decodeURIComponent(srcUrl.split('/').pop().split('?')[0].replace(/\.scd$/i, '')); } catch(_) { name = ''; }
        const title = data.title || data.meta?.title || name || 'Untitled Document';
        data.title = title;
        setTimeout(() => {
          loadData(data);
          document.getElementById('docTitle').value = title; // re-stamp — loadData won't fire if data.title was missing
          showToast('Document loaded from URL!', 'success');
        }, 300);
      })
      .catch(e => { console.error(e); showToast('Failed to load document from URL: ' + e.message, 'error'); });
  }
}

/* ═══════════════════════════════════════════════════════
   THEME
═══════════════════════════════════════════════════════ */
function initTheme() {
  const btn = document.getElementById('themeBtn');
  const icon = btn.querySelector('.material-symbols-outlined');
  const isVer = () => !!(window.SCTheme && SCTheme.verified());
  const iconName = dark => isVer() ? 'brush' : (dark ? 'light_mode' : 'dark_mode');
  window._scThemeIcon = () => { icon.textContent = iconName(document.body.classList.contains('dark')); btn.title = isVer() ? 'Theme panel' : 'Toggle dark mode'; };
  const apply = dark => {
    document.body.classList.toggle('dark', dark);
    document.documentElement.classList.toggle('dark', dark);
    icon.textContent = iconName(dark);
  };
  apply(getCookie('toolsuite_theme') === 'dark');
  btn.addEventListener('click', () => {
    if (isVer()) { SCTheme.open(); return; }
    const d = document.body.classList.toggle('dark');
    document.documentElement.classList.toggle('dark', d);
    document.cookie = 'toolsuite_theme=' + (d ? 'dark' : 'light') + ';path=/;max-age=31536000;SameSite=Lax';
    if (typeof vhFixSelectStyle === 'function') vhFixSelectStyle();
    icon.textContent = iconName(d);
  });
}

/* ═══════════════════════════════════════════════════════
   TIPS
═══════════════════════════════════════════════════════ */
const TIPS = [
  'Welcome to Sugarcane Editor! A focused A4 document editor.',
  'Right-click on a blank area to access Insert, Add, Find, Warp, and Delete options — just like Windows!',
  'Page numbering is now available in the sidebar — choose position, style, color, and which pages to number.',
  'Import Images to better your document.',
  'Lock images in their right-click popup to prevent accidental moves or deletions.',
  'Text popup always appears below your selection — never covering what you\'re editing.',
  'Add page headers and footers via the right-click menu — apply to current page or all pages.',
  'Use Find and Replace to update text across specific pages or the entire document.',
  'Warp to any heading or jump to a specific page number using the right-click Warp menu.',
  'The toolbar popups can be collapsed to a single scrollable row — saved between sessions.',
  'Export to PDF, SCD, DOCX, TXT, or JPG. Import only accepts .scd re-editable files.',
];

function initTips() {
  if (document.body.classList.contains('converter-mode')) return;
  const KEY = 'sc-tips-v3';
  if (localStorage.getItem(KEY)) return;
  let idx = 0;
  const box = document.getElementById('tipBox');
  const render = () => {
    document.getElementById('tipText').textContent = TIPS[idx];
    document.getElementById('tipBar').style.width = `${((idx+1)/TIPS.length)*100}%`;
    document.getElementById('tipPrev').style.visibility = idx === 0 ? 'hidden' : 'visible';
    document.getElementById('tipNext').textContent = idx === TIPS.length - 1 ? 'Got it' : 'Next';
  };
  window.tipNav = dir => {
    if (dir === 1 && idx === TIPS.length - 1) {
      localStorage.setItem(KEY, '1'); box.classList.add('hide');
      setTimeout(() => box.remove(), 350); return;
    }
    idx = Math.max(0, Math.min(TIPS.length-1, idx+dir)); render();
  };
  render();
  setTimeout(() => box.classList.add('show'), 1500);
}

/* ═══════════════════════════════════════════════════════
   TOAST
═══════════════════════════════════════════════════════ */
function showToast(msg, type = 'info', ms) {
  if (type === 'warning') type = 'info';
  const stack = document.getElementById('toastStack');
  // Max 3 toasts; remove oldest (bottom of stack = index 0 = top visually since flex-col) if over limit
  while (stack.children.length >= 3) stack.removeChild(stack.children[0]);

  const t = document.createElement('div');
  t.className = `toast ${type}`;
  const icons = {success:'check_circle', error:'error', info:'info'};
  t.innerHTML = `<span class="material-symbols-outlined" style="font-size:17px">${icons[type]||'info'}</span><span>${esc(msg)}</span>`;
  stack.appendChild(t);
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('show')));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 350); }, ms || 3300);
}

/* ═══════════════════════════════════════════════════════
   UTILS
═══════════════════════════════════════════════════════ */
function getTitle() { return document.getElementById('docTitle').value || 'Untitled'; }
function safeFile(n) { return n.replace(/[<>:"/\\|?*]/g,'_').replace(/\s+/g,'_').slice(0,80); }
function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function delay(ms) { return new Promise(r => setTimeout(r, ms)); }
function dlBlob(blob, name) {
  const u = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = u; a.download = name; document.body.appendChild(a); a.click();
  document.body.removeChild(a); setTimeout(() => URL.revokeObjectURL(u), 500);
}

window.addEventListener('error', e => console.error('[Sugarcane]', e.message));

/* ═══════════════════════════════════════════════════════
   INSERT TIME / DATE
═══════════════════════════════════════════════════════ */
const DT_FORMATS = [
  { group: '12-Hour Time', formats: ['h','hh','h:mm','hh:mm','h:mm:ss','hh:mm:ss','h:mm A','hh:mm A','h:mm:ss A','hh:mm:ss A','h:mm a','hh:mm a','h:mm:ss a','hh:mm:ss a'] },
  { group: '24-Hour Time', formats: ['H','HH','H:mm','HH:mm','H:mm:ss','HH:mm:ss','H:mm:ss.SSS','HH:mm:ss.SSS'] },
  { group: 'Extra Time', formats: ['HHmm','HHmmss','HHmmssSSS','HH:mm:ss Z','HH:mm:ss ZZ','HH:mm:ss.SSS Z'] },
  { group: 'Day-Month-Year', formats: ['d-M-yyyy','dd-MM-yyyy','d/MM/yyyy','dd/MM/yyyy','d MMM yyyy','dd MMM yyyy','d MMMM yyyy','dd MMMM yyyy','d/M/yy','dd/MM/yy'] },
  { group: 'Month-Day-Year', formats: ['M-d-yyyy','MM-dd-yyyy','M/d/yyyy','MM/dd/yyyy','MMM d, yyyy','MMMM d, yyyy','MMM dd, yyyy','MMMM dd, yyyy'] },
  { group: 'Year-Month-Day (ISO)', formats: ['yyyy-M-d','yyyy-MM-dd','yyyy/MM/dd','yyyyMMdd'] },
  { group: 'Week', formats: ["YYYY-ww","YYYY-'W'ww","YYYY-'W'ww-e"] },
  { group: 'Ordinal', formats: ['yyyy-DDD','yyyy-DDDD'] },
  { group: 'Full Date-Time', formats: ['dd-MM-yyyy HH:mm','dd-MM-yyyy HH:mm:ss','dd/MM/yyyy HH:mm:ss','yyyy-MM-dd HH:mm','yyyy-MM-dd HH:mm:ss','MM/dd/yyyy hh:mm a','MM/dd/yyyy hh:mm:ss a','yyyy/MM/dd HH:mm:ss'] },
  { group: 'With Timezone', formats: ["yyyy-MM-dd'T'HH:mm:ssZ","yyyy-MM-dd'T'HH:mm:ss.SSSZ","yyyy-MM-dd HH:mm:ss Z","yyyy-MM-dd'T'HH:mmZ","EEE, dd MMM yyyy HH:mm:ss Z","EEE, dd MMM yyyy HH:mm:ss GMT"] },
  { group: 'Named Weekdays', formats: ['EEEE, dd MMMM yyyy','EEE, dd MMM yyyy','EEEE, d MMM yyyy HH:mm:ss','EEEE, d MMM yyyy hh:mm a'] },
  { group: 'Machine Formats', formats: ['Unix timestamp seconds','Unix timestamp ms','ISO 8601','RFC 3339'] },
  { group: 'Weird Formats', formats: ["yyyy.MM.dd G 'at' HH:mm:ss z","EEE MMM dd HH:mm:ss z yyyy","dd-MMM-yy","dd-MMM-yyyy","yyMMdd","ddMMyyyy","MMddyyyy"] },
];

let dtSelectedFmt = null;

function formatDateWithPattern(pattern, now) {
  const pad = (n,l=2) => String(n).padStart(l,'0');
  const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const MONTHS_LONG  = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const DAYS_SHORT   = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const DAYS_LONG    = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const Y=now.getFullYear(), M=now.getMonth()+1, D=now.getDate();
  const H=now.getHours(), Min=now.getMinutes(), Sec=now.getSeconds(), ms=now.getMilliseconds();
  const h12=H%12||12, ampm=H<12?'AM':'PM';
  const tzo=now.getTimezoneOffset(), tzS=(tzo<=0?'+':'-')+pad(Math.abs(Math.floor(tzo/60)))+':'+pad(Math.abs(tzo%60));
  const tzSNoColon=tzS.replace(':','');
  const dayOfYear=Math.floor((now-new Date(Y,0,0))/(1000*60*60*24));
  const getWeekNum=d=>{const s=new Date(d.getFullYear(),0,1);return Math.ceil(((d-s)/86400000+s.getDay()+1)/7);};
  const ww=pad(getWeekNum(now));
  const dow=now.getDay(); // 0=Sun

  if(pattern==='Unix timestamp seconds') return String(Math.floor(now.getTime()/1000));
  if(pattern==='Unix timestamp ms') return String(now.getTime());
  if(pattern==='ISO 8601') return now.toISOString();
  if(pattern==='RFC 3339') return now.toISOString().replace('T',' ').replace(/\.\d+Z$/,'+00:00');

  let s=pattern;
  // Escape quoted literals first
  const literals=[];
  s=s.replace(/'([^']*)'/g,(_,g)=>{literals.push(g);return `\x00${literals.length-1}\x00`;});

  // Longest tokens first
  s=s.replace(/EEEE/g,DAYS_LONG[dow]);
  s=s.replace(/EEE/g,DAYS_SHORT[dow]);
  s=s.replace(/MMMM/g,MONTHS_LONG[M-1]);
  s=s.replace(/MMM/g,MONTHS_SHORT[M-1]);
  s=s.replace(/yyyy/g,Y).replace(/YYYY/g,Y);
  s=s.replace(/yy/g,String(Y).slice(-2));
  s=s.replace(/MM/g,pad(M));
  s=s.replace(/M/g,M);
  s=s.replace(/dd/g,pad(D));
  s=s.replace(/d/g,D);
  s=s.replace(/HH/g,pad(H));
  s=s.replace(/H/g,H);
  s=s.replace(/hh/g,pad(h12));
  s=s.replace(/h/g,h12);
  s=s.replace(/mm/g,pad(Min));
  s=s.replace(/ss/g,pad(Sec));
  s=s.replace(/SSS/g,pad(ms,3));
  s=s.replace(/A/g,ampm);
  s=s.replace(/a/g,ampm.toLowerCase());
  s=s.replace(/ZZ/g,tzSNoColon);
  s=s.replace(/Z/g,tzS);
  s=s.replace(/z/g,tzS);
  s=s.replace(/G/g,'AD');
  s=s.replace(/ww/g,ww);
  s=s.replace(/e/g,dow);
  s=s.replace(/DDDD/g,pad(dayOfYear,4));
  s=s.replace(/DDD/g,pad(dayOfYear,3));
  // Restore literals
  s=s.replace(/\x00(\d+)\x00/g,(_,i)=>literals[+i]);
  return s;
}

function openDateTimeModal() {
  dtSelectedFmt = null;
  document.getElementById('dtInsertBtn').disabled = true;
  document.getElementById('dtSearch').value = '';
  document.getElementById('dtPreview').textContent = '—';
  renderDtList('');
  const m = document.getElementById('dateTimeMdl');
  _closeAllOverlays('dateTimeMdl');
  m.classList.remove('modal-closing');
  m.classList.add('open');
  requestAnimationFrame(() => requestAnimationFrame(() => m.classList.add('modal-visible')));
}

function renderDtList(query) {
  const list = document.getElementById('dtList');
  list.innerHTML = '';
  const q = query.trim().toLowerCase();
  const now = new Date();
  DT_FORMATS.forEach(grp => {
    const matches = grp.formats.filter(f => !q || f.toLowerCase().includes(q) || grp.group.toLowerCase().includes(q));
    if (!matches.length) return;
    const lbl = document.createElement('div');
    lbl.className = 'dt-group-label';
    lbl.textContent = grp.group;
    list.appendChild(lbl);
    matches.forEach(fmt => {
      const preview = formatDateWithPattern(fmt, now);
      const row = document.createElement('div');
      row.className = 'dt-item' + (dtSelectedFmt===fmt?' selected':'');
      row.innerHTML = `<div style="font-size:12px;font-family:'Courier New',monospace;color:#555;flex-shrink:0">${esc(fmt)}</div><div style="font-size:13px;font-weight:600;color:hsl(calc(var(--sc-h,210) + 30) calc(27.8% * var(--sc-s,1)) 14.1%)">${esc(preview)}</div>`;
      row.onclick = () => {
        dtSelectedFmt = fmt;
        document.querySelectorAll('.dt-item').forEach(x=>x.classList.remove('selected'));
        row.classList.add('selected');
        document.getElementById('dtPreview').textContent = formatDateWithPattern(fmt, new Date());
        document.getElementById('dtInsertBtn').disabled = false;
      };
      list.appendChild(row);
    });
  });
  if (!list.children.length) {
    list.innerHTML = '<div style="text-align:center;padding:24px;color:#aaa;font-size:13px">No formats found</div>';
  }
}

function dtFilter(q) { renderDtList(q); }

function insertDateTime() {
  if (!dtSelectedFmt) return;
  const text = formatDateWithPattern(dtSelectedFmt, new Date());
  focusActivePageContent();
  document.execCommand('insertText', false, text);
  closeMdl('dateTimeMdl');
  showToast('Date/time inserted', 'success');
}

/* ═══════════════════════════════════════════════════════
   INSERT ICONS
   Each library is fetched straight from its own official GitHub repo
   (git tree listing for the names, raw.githubusercontent.com for the
   actual SVG bytes). Only the icon *names* are fetched up front —
   the SVG body for a given icon is lazy-loaded via IntersectionObserver
   the moment its grid cell scrolls into view, and cached after that.
═══════════════════════════════════════════════════════ */
const ICON_LIBS = {
  bi:              { label:'Bootstrap',  repo:'twbs/icons',            branch:'main',   dir:'icons/',                    suffix:'.svg' },
  tabler:          { label:'Tabler',     repo:'tabler/tabler-icons',   branch:'main',   dir:'icons/outline/',            suffix:'.svg' },
  ph:              { label:'Phosphor',   repo:'phosphor-icons/core',   branch:'main',   dir:'assets/regular/',           suffix:'.svg' },
  lucide:          { label:'Lucide',     repo:'lucide-icons/lucide',   branch:'main',   dir:'icons/',                    suffix:'.svg' },
  heroicons:       { label:'Heroicons',  repo:'tailwindlabs/heroicons',branch:'master', dir:'src/24/outline/',           suffix:'.svg' },
  'radix-icons':   { label:'Radix',      repo:'radix-ui/icons',        branch:'master', dir:'packages/radix-icons/icons/', suffix:'.svg' },
  oryn:            { label:'Oryn',       repo:'Mahi902/Oryn',          branch:'main',   dir:'icons/svg/',                suffix:'.svg' }
  // 'material-symbols' is handled separately below (google/material-design-icons
  // is far too large for a recursive tree listing, so it uses the Contents API
  // on just the symbols/web folder instead).
};

let iconLibState = {};       // prefix -> {allNames, filtered, loaded, loading, error, renderOffset, rawUrl(name)}
let iconSvgCache = {};       // rawUrl -> normalized svg text (currentColor-templated)
let activeIconTab = 'recents';
let iconSelected = null;     // {source:'custom'|'recent'|<prefix>, name, raw}
let iconColorMode = 'solid';
let _iconGridObs = null;

function libState(prefix) {
  if (!iconLibState[prefix]) iconLibState[prefix] = {allNames:[], filtered:[], loaded:false, loading:false, error:false, renderOffset:0, rawUrl:null};
  return iconLibState[prefix];
}

function openIconModal() {
  saveRange();
  iconSelected = null;
  document.getElementById('iconInsertBtn').disabled = true;
  document.getElementById('customSvgInput').value = '';
  document.getElementById('iconStylePanel').style.display = 'none';
  document.getElementById('iconStylePreview').innerHTML = '';
  document.getElementById('iconPickedLabel').textContent = 'No icon selected';
  if (window.SCFlow) SCFlow.togglePreview('iconMdl', false);
  iconColorMode = 'solid';
  setIconColorMode('solid', true);
  switchIconTab('recents');
  const m = document.getElementById('iconMdl');
  _closeAllOverlays('iconMdl');
  m.classList.remove('modal-closing');
  m.classList.add('open');
  requestAnimationFrame(() => requestAnimationFrame(() => m.classList.add('modal-visible')));
}

function switchIconTab(tab) {
  activeIconTab = tab;
  document.querySelectorAll('.icon-lib-chip').forEach(c => c.classList.toggle('active', c.dataset.lib === tab));
  document.getElementById('iconPanelRecents').style.display = tab === 'recents' ? 'block' : 'none';
  document.getElementById('iconPanelSearch').style.display  = tab === 'search'  ? 'block' : 'none';
  document.getElementById('iconPanelCustom').style.display  = tab === 'custom'  ? 'block' : 'none';
  document.getElementById('iconPanelLibrary').style.display = (tab !== 'recents' && tab !== 'search' && tab !== 'custom') ? 'block' : 'none';

  if (tab === 'recents') {
    renderRecentsGrid();
  } else if (tab === 'search') {
    runIconSearch();
  } else if (tab !== 'custom') {
    document.getElementById('iconLibSearch').value = '';
    document.getElementById('iconLibSearch').placeholder = `Search ${(ICON_LIBS[tab]||{label:'Material'}).label} icons…`;
    const st = libState(tab);
    if (st.loaded) {
      showLibraryGrid(tab);
    } else {
      document.getElementById('iconLibStatus').innerHTML = '<div class="spinner" style="margin:0 auto 10px"></div>Loading icons…';
      document.getElementById('iconLibStatus').style.display = 'block';
      document.getElementById('iconLibGrid').style.display = 'none';
      ensureLibLoaded(tab);
    }
  }
}

/* ── loading the icon NAME list from each library's own GitHub repo ──
   Pure data fetch, safe to call from any tab (Search included) — it only
   touches the Library-panel DOM when that library's own tab is the one
   actually showing. Concurrent callers share one in-flight promise. */
let _libLoadPromises = {};
function ensureLibLoaded(prefix) {
  const st = libState(prefix);
  if (st.loaded) return Promise.resolve();
  if (_libLoadPromises[prefix]) return _libLoadPromises[prefix];
  const p = (async () => {
    // 1) saved copy from a previous session — instant, no network, no API quota
    const cached = prefix === 'oryn' ? null : await iconDbGet('names:' + prefix);   // oryn must load its bundle
    if (cached && Array.isArray(cached.names) && cached.names.length) {
      applyLibData(prefix, cached);
      if (activeIconTab === prefix) showLibraryGrid(prefix);
      return;
    }
    // 2) nothing saved yet — fetch from GitHub
    await loadIconLibrary(prefix);
  })().finally(() => { delete _libLoadPromises[prefix]; });
  _libLoadPromises[prefix] = p;
  return p;
}

/* ── persistent icon storage (IndexedDB) ──
   'names:<lib>' -> {names, branch, ts}     'svg:<url>' -> normalized svg text
   Every icon list and every icon SVG that loads is saved automatically, so it
   keeps working after a refresh, offline, or once GitHub's API quota runs out. */
const ICON_DB = {db: null};
function iconDbOpen() {
  return new Promise(res => {
    if (ICON_DB.db) return res(ICON_DB.db);
    try {
      const r = indexedDB.open('sc_icon_cache', 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv'); };
      r.onsuccess = () => { ICON_DB.db = r.result; res(r.result); };
      r.onerror = () => res(null);
      r.onblocked = () => res(null);
    } catch (e) { res(null); }
  });
}
async function iconDbGet(key) {
  const db = await iconDbOpen();
  if (!db) return null;
  return new Promise(res => {
    try {
      const rq = db.transaction('kv', 'readonly').objectStore('kv').get(key);
      rq.onsuccess = () => res(rq.result === undefined ? null : rq.result);
      rq.onerror = () => res(null);
    } catch (e) { res(null); }
  });
}
async function iconDbPut(key, val) {
  const db = await iconDbOpen();
  if (!db) return false;
  return new Promise(res => {
    try {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(val, key);
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
      tx.onabort = () => res(false);
    } catch (e) { res(false); }
  });
}

/* ── loading the icon NAME list from each library's own GitHub repo ── */
function iconRawUrlBuilder(prefix, branch) {
  if (prefix === 'material-symbols') {
    return (name) => `https://raw.githubusercontent.com/google/material-design-icons/master/symbols/web/${name}/materialsymbolsoutlined/${name}_24px.svg`;
  }
  const cfg = ICON_LIBS[prefix];
  return (name) => `https://raw.githubusercontent.com/${cfg.repo}/${branch || cfg.branch}/${cfg.dir}${name}${cfg.suffix}`;
}

function githubHttpError(res) {
  const rateLimited = res.status === 403 || res.status === 429;
  const err = new Error(rateLimited ? 'GitHub rate limit reached' : 'HTTP ' + res.status);
  err.rateLimited = rateLimited;
  return err;
}

/* Pure fetch — returns {names, branch}, touches no UI and no state. */
async function fetchIconNamesFromGitHub(prefix) {
  if (prefix === 'material-symbols') {
    const res = await fetch('https://api.github.com/repos/google/material-design-icons/contents/symbols/web');
    if (!res.ok) throw githubHttpError(res);
    const data = await res.json();
    return {names: data.filter(e => e.type === 'dir').map(e => e.name).sort(), branch: 'master'};
  }
  if (prefix === 'oryn') {
    // one same-origin file holds every icon: no GitHub requests, no rate limit, works offline
    const res = await fetch('js/data/oryn-icons.json');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const all = await res.json(), url = iconRawUrlBuilder('oryn', 'main');
    Object.keys(all).forEach(n => { iconSvgCache[url(n)] = all[n]; });
    return {names: Object.keys(all).sort(), branch: 'main'};
  }
  const cfg = ICON_LIBS[prefix];
  let branch = cfg.branch;
  let res = await fetch(`https://api.github.com/repos/${cfg.repo}/git/trees/${branch}?recursive=1`);
  if (!res.ok && res.status !== 403 && res.status !== 429) {
    // official default branch may differ from what we assumed — try the other common one
    branch = branch === 'main' ? 'master' : 'main';
    res = await fetch(`https://api.github.com/repos/${cfg.repo}/git/trees/${branch}?recursive=1`);
  }
  if (!res.ok) throw githubHttpError(res);
  const data = await res.json();
  const files = data.tree.filter(f =>
    f.path.startsWith(cfg.dir) &&
    f.path.endsWith(cfg.suffix) &&
    f.path.slice(cfg.dir.length).indexOf('/') === -1
  );
  const names = files.map(f => f.path.slice(cfg.dir.length, -cfg.suffix.length)).sort();
  if (!names.length) throw new Error('Empty icon list');
  return {names, branch};
}

function applyLibData(prefix, data) {
  const st = libState(prefix);
  st.allNames = data.names;
  st.rawUrl = iconRawUrlBuilder(prefix, data.branch);
  st.branch = data.branch;
  st.loaded = true;
  st.loading = false;
  st.error = false;
  const q = (activeIconTab === prefix ? (document.getElementById('iconLibSearch').value || '') : '').trim().toLowerCase();
  st.filtered = q ? st.allNames.filter(n => n.toLowerCase().includes(q)) : st.allNames;
}

function showIconLibError(prefix, err) {
  if (activeIconTab !== prefix) return;
  const detail = err && err.rateLimited
    ? 'GitHub is limiting requests from your network right now. Try again in a while.'
    : 'Check your connection and try again.';
  const status = document.getElementById('iconLibStatus');
  status.style.display = 'block';
  document.getElementById('iconLibGrid').style.display = 'none';
  status.innerHTML =
    '<span class="material-symbols-outlined" style="font-size:34px;color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)));display:block;margin-bottom:6px">cloud_off</span>' +
    '<div style="color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)));font-weight:600;font-size:14px;margin-bottom:4px">Failed to load icons</div>' +
    '<div style="color:#888;font-size:12px;margin-bottom:14px">' + detail + '</div>' +
    '<button class="mbtn primary icon-retry-btn" onclick="reloadIconLibrary()">' +
    '<span class="material-symbols-outlined" style="font-size:17px">refresh</span>Retry</button>';
}

async function loadIconLibrary(prefix) {
  const st = libState(prefix);
  st.loading = true;
  try {
    const data = await fetchIconNamesFromGitHub(prefix);
    iconDbPut('names:' + prefix, {names: data.names, branch: data.branch, ts: Date.now()});
    applyLibData(prefix, data);
    if (activeIconTab === prefix) showLibraryGrid(prefix);
  } catch (e) {
    st.loading = false;
    st.error = true;
    showIconLibError(prefix, e);
    console.error('Icon library load error:', prefix, e);
  }
}

/* Reload button / Retry button.
   Success  -> saved list is replaced with the fresh one and the grid updates.
   Failure  -> if a saved list exists it simply stays on screen (no error state). */
async function reloadIconLibrary() {
  const prefix = activeIconTab;
  if (prefix === 'recents' || prefix === 'search' || prefix === 'custom') return;
  const btn = document.getElementById('iconReloadBtn');
  if (btn && btn.classList.contains('spinning')) return;
  const st = libState(prefix);
  if (btn) btn.classList.add('spinning');
  if (!st.loaded) {
    const status = document.getElementById('iconLibStatus');
    status.innerHTML = '<div class="spinner" style="margin:0 auto 10px"></div>Loading icons…';
    status.style.display = 'block';
    document.getElementById('iconLibGrid').style.display = 'none';
  }
  try {
    const data = await fetchIconNamesFromGitHub(prefix);
    await iconDbPut('names:' + prefix, {names: data.names, branch: data.branch, ts: Date.now()});
    applyLibData(prefix, data);
    if (activeIconTab === prefix) showLibraryGrid(prefix);
    showToast(`Icons updated · ${data.names.length} icons`, 'success');
  } catch (e) {
    console.error('Icon reload error:', prefix, e);
    if (st.loaded) {
      showToast('Couldn\u2019t refresh right now \u2014 using saved icons', 'info');
    } else {
      st.error = true;
      showIconLibError(prefix, e);
    }
  } finally {
    if (btn) btn.classList.remove('spinning');
  }
}

function showLibraryGrid(prefix) {
  document.getElementById('iconLibStatus').style.display = 'none';
  const grid = document.getElementById('iconLibGrid');
  grid.style.display = 'grid';
  document.getElementById('iconLibCount').textContent = `${libState(prefix).filtered.length} icons`;
  renderLibraryGrid(prefix);
}

function iconLibFilter(query) {
  const st = libState(activeIconTab);
  const q = query.trim().toLowerCase();
  st.filtered = q ? st.allNames.filter(n => n.toLowerCase().includes(q)) : st.allNames;
  document.getElementById('iconLibCount').textContent = `${st.filtered.length} icons`;
  renderLibraryGrid(activeIconTab);
}

function renderLibraryGrid(prefix) {
  const st = libState(prefix);
  const grid = document.getElementById('iconLibGrid');
  grid.innerHTML = '';
  st.renderOffset = 0;
  if (_iconGridObs) _iconGridObs.disconnect();
  _iconGridObs = new IntersectionObserver(iconObsCallback, {root: grid, rootMargin: '300px 0px'});
  iconAppendBatch(prefix, 300);
  if (!grid.dataset.scrollBound) {
    grid.dataset.scrollBound = '1';
    grid.addEventListener('scroll', () => {
      if (grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 120) {
        iconAppendBatch(activeIconTab, 300);
      }
    });
  }
}

function iconAppendBatch(prefix, count) {
  const st = libState(prefix);
  const grid = document.getElementById('iconLibGrid');
  const slice = st.filtered.slice(st.renderOffset, st.renderOffset + count);
  st.renderOffset += slice.length;
  slice.forEach(name => {
    const item = document.createElement('div');
    item.className = 'icon-grid-item';
    item.title = name;
    item.innerHTML = `<div class="icon-ph" style="width:22px;height:22px"></div><span>${name.replace(/[-_]/g,' ')}</span>`;
    item.onclick = () => selectLibraryIcon(prefix, name, item);
    grid.appendChild(item);
    _iconGridObs.observe(item);
    item._iconUrl = st.rawUrl(name);
  });
  if (!grid.children.length) {
    grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:24px;color:#aaa">No icons found</div>';
  }
}

function iconObsCallback(entries) {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      _iconGridObs.unobserve(entry.target);
      lazyLoadIconThumb(entry.target);
    }
  });
}

async function lazyLoadIconThumb(item) {
  const url = item._iconUrl;
  if (!url) return;
  try {
    const svg = await fetchIconSvg(url);
    const ph = item.querySelector('.icon-ph');
    if (ph) ph.outerHTML = svg.replace('<svg', '<svg width="22" height="22" ');
  } catch(e) {
    // leave the placeholder box — a failed single icon shouldn't break the grid
  }
}

async function fetchIconSvg(url) {
  if (iconSvgCache[url]) return iconSvgCache[url];
  const saved = await iconDbGet('svg:' + url);      // previously loaded -> straight from storage
  if (saved) { iconSvgCache[url] = saved; return saved; }
  const r = await fetch(url);
  if (!r.ok) throw new Error('icon fetch failed');
  const svg = normalizeSvgColor(await r.text());
  iconSvgCache[url] = svg;
  iconDbPut('svg:' + url, svg);                     // autosave every icon the moment it loads
  return svg;
}

/* Most icon-set repos already use currentColor for their fill/stroke, but a
   few export flat black paths — normalize those too so recoloring always works. */
function normalizeSvgColor(svg) {
  return svg
    .replace(/(fill|stroke)="#000000"/gi, '$1="currentColor"')
    .replace(/(fill|stroke)="#000"/gi, '$1="currentColor"')
    .replace(/(fill|stroke)="black"/gi, '$1="currentColor"');
}

async function selectLibraryIcon(prefix, name, itemEl) {
  document.querySelectorAll('.icon-grid-item.selected').forEach(x => x.classList.remove('selected'));
  itemEl.classList.add('selected');
  try {
    const svg = await fetchIconSvg(itemEl._iconUrl);
    iconSelected = {source: prefix, name, raw: svg};
    document.getElementById('iconInsertBtn').disabled = false;
    openIconStylePanel();
  } catch(e) {
    showToast('Could not load icon SVG', 'error');
  }
}

/* ── Recents ── */
function getRecentIcons() {
  try { return JSON.parse(localStorage.getItem('sc_recent_icons') || '[]'); } catch(e) { return []; }
}
function saveRecentIcon(entry) {
  let list = getRecentIcons().filter(e => !(e.source === entry.source && e.name === entry.name));
  list.unshift(entry);
  list = list.slice(0, 24);
  try { localStorage.setItem('sc_recent_icons', JSON.stringify(list)); } catch(e) {}
}
function renderRecentsGrid() {
  const list = getRecentIcons();
  const grid = document.getElementById('iconRecentsGrid');
  const empty = document.getElementById('iconRecentsEmpty');
  grid.innerHTML = '';
  empty.style.display = list.length ? 'none' : 'block';
  list.forEach(entry => {
    const item = document.createElement('div');
    item.className = 'icon-grid-item';
    item.title = entry.name;
    item.innerHTML = entry.raw.replace('<svg', '<svg width="22" height="22" ') + `<span>${entry.name.replace(/[-_]/g,' ')}</span>`;
    item.onclick = () => {
      document.querySelectorAll('.icon-grid-item.selected').forEach(x => x.classList.remove('selected'));
      item.classList.add('selected');
      iconSelected = {source: entry.source, name: entry.name, raw: entry.raw};
      document.getElementById('iconInsertBtn').disabled = false;
      openIconStylePanel();
    };
    grid.appendChild(item);
  });
}

/* ── Search tab: one query across Recents + any subset of providers ── */
const SEARCH_PROVIDER_IDS = ['bi','tabler','ph','lucide','heroicons','material-symbols','radix-icons','oryn'];
let iconSearchSource = 'all';         // 'recents' | 'exclude' | 'all'
let iconSearchProviders = new Set(SEARCH_PROVIDER_IDS);
let iconSearchResults = [];
let iconSearchRenderOffset = 0;
let _iconSearchObs = null;
let _iconSearchDebounce = null;
let _iconSearchToken = 0;

function setIconSearchSource(src) {
  iconSearchSource = src;
  document.querySelectorAll('#iconSearchSourceGroup .icon-search-chip').forEach(c => c.classList.toggle('active', c.dataset.source === src));
  document.getElementById('iconSearchProviderRow').style.display = src === 'recents' ? 'none' : 'flex';
  runIconSearch();
}

function toggleIconSearchProvider(prov) {
  if (prov === '__all__') {
    iconSearchProviders = new Set(SEARCH_PROVIDER_IDS);
  } else {
    if (iconSearchProviders.has(prov)) iconSearchProviders.delete(prov); else iconSearchProviders.add(prov);
  }
  document.querySelectorAll('#iconSearchProviderGroup .icon-search-chip').forEach(c => {
    if (c.dataset.prov === '__all__') c.classList.toggle('active', iconSearchProviders.size === SEARCH_PROVIDER_IDS.length);
    else c.classList.toggle('active', iconSearchProviders.has(c.dataset.prov));
  });
  runIconSearch();
}

function iconSearchDebounced() {
  clearTimeout(_iconSearchDebounce);
  _iconSearchDebounce = setTimeout(runIconSearch, 220);
}

async function runIconSearch() {
  const token = ++_iconSearchToken;
  const q = document.getElementById('iconSearchInput').value.trim().toLowerCase();
  const status = document.getElementById('iconSearchStatus');
  const grid = document.getElementById('iconSearchGrid');

  let results = [];

  // Recents — small/local, always cheap to include (with or without a query)
  if (iconSearchSource !== 'exclude') {
    getRecentIcons().forEach(r => {
      if (!q || r.name.toLowerCase().includes(q)) results.push({source: 'recents', name: r.name, raw: r.raw});
    });
  }

  // Providers — only worth searching once there's an actual query, otherwise
  // "all names of every selected provider" would be tens of thousands of rows
  if (iconSearchSource !== 'recents' && q) {
    const provs = [...iconSearchProviders];
    if (provs.length) {
      status.innerHTML = '<div class="spinner" style="margin:0 auto 10px"></div>Searching…';
      status.style.display = 'block';
      grid.style.display = 'none';
      await Promise.all(provs.map(ensureLibLoaded));
      if (token !== _iconSearchToken) return; // a newer search superseded this one
      provs.forEach(p => {
        const s = libState(p);
        if (!s.allNames) return;
        s.allNames.filter(n => n.toLowerCase().includes(q)).forEach(n => results.push({source: p, name: n, rawUrl: s.rawUrl(n)}));
      });
    }
  }

  if (token !== _iconSearchToken) return;
  iconSearchResults = results.slice(0, 1200); // sane cap on how many cells we render
  renderIconSearchGrid();
}

function renderIconSearchGrid() {
  const status = document.getElementById('iconSearchStatus');
  const grid = document.getElementById('iconSearchGrid');
  grid.innerHTML = '';
  iconSearchRenderOffset = 0;

  if (!iconSearchResults.length) {
    grid.style.display = 'none';
    status.style.display = 'block';
    const q = document.getElementById('iconSearchInput').value.trim();
    if (!q && iconSearchSource === 'recents') status.textContent = 'No recent icons yet.';
    else if (!q) status.textContent = 'Type to search across every provider.';
    else status.textContent = 'No icons found.';
    return;
  }

  status.style.display = 'none';
  grid.style.display = 'grid';
  if (_iconSearchObs) _iconSearchObs.disconnect();
  _iconSearchObs = new IntersectionObserver(iconSearchObsCallback, {root: grid, rootMargin: '300px 0px'});
  iconSearchAppendBatch(300);
  if (!grid.dataset.scrollBound) {
    grid.dataset.scrollBound = '1';
    grid.addEventListener('scroll', () => {
      if (grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 120) iconSearchAppendBatch(300);
    });
  }
}

function iconSearchAppendBatch(count) {
  const grid = document.getElementById('iconSearchGrid');
  const slice = iconSearchResults.slice(iconSearchRenderOffset, iconSearchRenderOffset + count);
  iconSearchRenderOffset += slice.length;
  slice.forEach(res => {
    const item = document.createElement('div');
    const libLabel = res.source === 'recents' ? 'Recents' : (ICON_LIBS[res.source] || {label: 'Material'}).label;
    item.className = 'icon-grid-item';
    item.title = `${res.name} — ${libLabel}`;
    if (res.raw) {
      item.innerHTML = res.raw.replace('<svg', '<svg width="22" height="22" ') + `<span>${res.name.replace(/[-_]/g,' ')}</span>`;
    } else {
      item.innerHTML = `<div class="icon-ph" style="width:22px;height:22px"></div><span>${res.name.replace(/[-_]/g,' ')}</span>`;
      item._iconUrl = res.rawUrl;
      _iconSearchObs.observe(item);
    }
    item.onclick = () => selectSearchResult(res, item);
    grid.appendChild(item);
  });
}

function iconSearchObsCallback(entries) {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      _iconSearchObs.unobserve(entry.target);
      lazyLoadIconThumb(entry.target);
    }
  });
}

async function selectSearchResult(res, itemEl) {
  document.querySelectorAll('.icon-grid-item.selected').forEach(x => x.classList.remove('selected'));
  itemEl.classList.add('selected');
  try {
    const raw = res.raw || await fetchIconSvg(res.rawUrl);
    iconSelected = {source: res.source, name: res.name, raw};
    document.getElementById('iconInsertBtn').disabled = false;
    openIconStylePanel();
  } catch(e) {
    showToast('Could not load icon SVG', 'error');
  }
}

/* ── Custom SVG paste ── */
function previewCustomSvg() {
  const val = document.getElementById('customSvgInput').value.trim();
  if (val.startsWith('<svg')) {
    iconSelected = {source: 'custom', name: 'custom-icon', raw: val};
    document.getElementById('iconInsertBtn').disabled = false;
    openIconStylePanel();
  } else {
    iconSelected = null;
    document.getElementById('iconInsertBtn').disabled = true;
    document.getElementById('iconStylePanel').style.display = 'none';
    document.getElementById('iconStylePreview').innerHTML = '';
    document.getElementById('iconPickedLabel').textContent = 'No icon selected';
  }
}

/* ── Color / gradient styling ── */
function openIconStylePanel() {
  document.getElementById('iconStylePanel').style.display = 'flex';
  updateIconStylePreview();
}

function setIconColorMode(mode, silent) {
  iconColorMode = mode;
  document.getElementById('iconModeSolidBtn').classList.toggle('active', mode === 'solid');
  document.getElementById('iconModeGradBtn').classList.toggle('active', mode === 'gradient');
  document.getElementById('iconColorRowSolid').style.display = mode === 'solid' ? 'flex' : 'none';
  document.getElementById('iconColorRowGrad').style.display = mode === 'gradient' ? 'flex' : 'none';
  document.getElementById('iconAngleRow').style.display = mode === 'gradient' ? 'flex' : 'none';
  if (!silent) updateIconStylePreview();
}

function angleToGradCoords(deg) {
  const rad = (deg - 90) * Math.PI / 180;
  const x1 = (50 - 50 * Math.cos(rad)).toFixed(1), y1 = (50 - 50 * Math.sin(rad)).toFixed(1);
  const x2 = (50 + 50 * Math.cos(rad)).toFixed(1), y2 = (50 + 50 * Math.sin(rad)).toFixed(1);
  return {x1: x1+'%', y1: y1+'%', x2: x2+'%', y2: y2+'%'};
}

function applyIconColor(rawSvg) {
  if (iconColorMode === 'solid') {
    const color = document.getElementById('iconColor1').value;
    return rawSvg.replace(/currentColor/g, color);
  }
  const a = document.getElementById('iconColorA').value;
  const b = document.getElementById('iconColorB').value;
  const angle = +document.getElementById('iconGradAngle').value;
  const gid = 'iconGrad' + Date.now();
  const c = angleToGradCoords(angle);
  const defs = `<defs><linearGradient id="${gid}" x1="${c.x1}" y1="${c.y1}" x2="${c.x2}" y2="${c.y2}"><stop offset="0%" stop-color="${a}"/><stop offset="100%" stop-color="${b}"/></linearGradient></defs>`;
  let out = rawSvg.replace(/currentColor/g, `url(#${gid})`);
  out = out.replace(/(<svg[^>]*>)/, `$1${defs}`);
  return out;
}

function updateIconStylePreview() {
  document.getElementById('iconAngleVal').textContent = document.getElementById('iconGradAngle').value + '°';
  if (!iconSelected) return;
  const styled = applyIconColor(iconSelected.raw);
  document.getElementById('iconStylePreview').innerHTML = styled;
  const _il = document.getElementById('iconPickedLabel');
  if (_il) { const lib = (typeof ICON_LIBS !== 'undefined' && ICON_LIBS[iconSelected.source]) ? ICON_LIBS[iconSelected.source].label : (iconSelected.source === 'custom' ? 'Custom SVG' : iconSelected.source); _il.textContent = (iconSelected.source === 'custom' ? 'Custom SVG' : iconSelected.name.replace(/[-_]/g, ' ') + ' · ' + lib); }
}

/* ── Insert ── */
function insertSelectedIcon() {
  if (!iconSelected) return;

  // Restore the caret exactly where it was when the modal opened (same
  // proven saveRange()/restoreRange()/insertAtCursor() pipeline every other
  // insert flow uses) — this is what keeps the icon landing on whichever
  // page/position the user's cursor was actually on.
  restoreRange();

  const svgStr = applyIconColor(iconSelected.raw);
  const b64 = btoa(unescape(encodeURIComponent(svgStr)));
  const dataUrl = 'data:image/svg+xml;base64,' + b64;
  const img = makeImg(dataUrl);   // makeImg → wireImg → full drag + resize
  img.alt = iconSelected.name || 'icon';
  img.style.width  = '40px';
  img.style.height = '40px';
  img.style.maxWidth = 'none';
  img.style.cursor  = 'move';
  img.style.display = 'inline-block';
  img.style.verticalAlign = 'middle';

  if (iconSelected.source !== 'custom') {
    saveRecentIcon({source: iconSelected.source, name: iconSelected.name, raw: iconSelected.raw});
  }

  insertAtCursor(img);
  pickImg(img);
  closeMdl('iconMdl');
  scheduleAutoSave();
  showToast('Icon inserted — drag to move, handles to resize', 'success');
}

function focusActivePageContent() {
  const target = S.currentContextPage
    ? S.currentContextPage.querySelector('.page-content')
    : (document.querySelector('.page-content:focus') || document.querySelector('#editorArea .page-content'));
  if (target) target.focus();
}
