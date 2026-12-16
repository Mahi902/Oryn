'use strict';
/* ═══════════════════════════════════════════════════════
   CERTIFICATE SYSTEM — anti-duplication safety net for pages.

   Every page that is legitimately created carries a data-auth
   attribute that must match an entry in CERT.list, the single
   source of truth for "pages that are supposed to exist".

   Certificates are minted ONLY inside addNewPage / addPageAfter /
   addPageBefore, and revoked ONLY inside _executeDeletePage — the
   one funnel both the hold-menu delete and the sidebar delete use.
   Nothing else in the app is allowed to touch CERT.list.

   Any .page element that shows up WITHOUT a matching certificate —
   from a duplication bug, a bad undo/redo replay, a stray clone,
   whatever the root cause turns out to be — has, by definition,
   no certificate. Per the rule this system enforces, a page with
   no Auth ID shouldn't exist, so the enforcement sweep removes it.
   This doesn't need to know WHY the duplicate appeared; it just
   needs to recognise that it was never certified.

   RESYNC RULE: a full resync (certResyncAll, run on every fresh
   document load) only ROTATES the certificate of a page that
   already carried a data-auth attribute — proof it held an old
   certificate from before this load. A page with no data-auth at
   resync time never had a certificate to renew, so it is left
   uncertified: a broken page. The one exception is the very first
   resync of a brand-new session's blank starter page, which has
   no history to check against yet and is treated as a legitimate
   genesis page rather than a broken one.
═══════════════════════════════════════════════════════ */
const CERT = {
  list: [],        // ordered array of auth-id strings, source of truth
  lastReset: null, // timestamp (ms) of the last full certResyncAll()
  _bootstrapped: false, // true once the first-ever resync has run
  _observer: null,
  _timer: null,
  _busy: false,
};

function certGenId() {
  if (window.crypto && crypto.getRandomValues) {
    const a = new Uint8Array(10);
    crypto.getRandomValues(a);
    return [...a].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  let s = '';
  for (let i = 0; i < 20; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

/* Mint a fresh certificate for a page that was JUST created by one of
   the three legitimate creation actions. Call this once, right after
   the page has been inserted into #editorArea. */
function certMintForPage(pageEl) {
  if (!pageEl) return null;
  const id = certGenId();
  pageEl.setAttribute('data-auth', id);
  const all = [...document.querySelectorAll('#editorArea .page')];
  const idx = all.indexOf(pageEl);
  if (idx === -1) CERT.list.push(id);
  else CERT.list.splice(idx, 0, id);
  return id;
}

/* Revoke the certificate for a page that is about to be deleted through
   the official delete flow. Call this BEFORE the page is removed. */
function certRevokeForPage(pageEl) {
  if (!pageEl) return;
  const id = pageEl.getAttribute('data-auth');
  if (!id) return;
  const idx = CERT.list.indexOf(id);
  if (idx !== -1) CERT.list.splice(idx, 1);
}

/* Full resync: on every fresh load of a document, only pages that
   already carried a data-auth attribute (proof of an old certificate
   from before this load) get a brand-new rotated auth id. A page
   with no data-auth at resync time never held a certificate, so it
   is left uncertified — a broken page, which the enforcement sweep
   will remove (unless doing so would wipe the whole document, see
   certEnforce). The very first resync of a session has nothing to
   check pages against yet, so it certifies everything present as a
   legitimate starting baseline. */
function certResyncAll() {
  const pages = [...document.querySelectorAll('#editorArea .page')];
  const isBootstrap = !CERT._bootstrapped;
  const list = [];
  pages.forEach(p => {
    const hadOldCert = !!p.getAttribute('data-auth');
    if (hadOldCert || isBootstrap) {
      const id = certGenId();
      p.setAttribute('data-auth', id);
      list.push(id);
    } else {
      p.removeAttribute('data-auth');
    }
  });
  CERT.list = list;
  CERT.lastReset = Date.now();
  CERT._bootstrapped = true;
}

/* The actual anti-dupe enforcement. Scans every .page in the editor;
   any page whose auth id is missing, not found in CERT.list, or a
   repeat of one already seen (a clone carrying its original's id)
   gets removed. Never removes every page — if that's what the sweep
   would do (e.g. CERT.list is empty because resync hasn't run yet)
   it re-syncs from the current DOM instead of deleting everything. */
function certEnforce(opts) {
  opts = opts || {};
  if (CERT._busy) return;
  CERT._busy = true;
  try {
    const area = document.getElementById('editorArea');
    if (!area) return;
    const pages = [...area.querySelectorAll(':scope > .page-outer > .page, :scope > .page')];
    if (!pages.length) return;

    const seen = new Set();
    const illegit = [];
    pages.forEach(p => {
      const id = p.getAttribute('data-auth');
      if (id && CERT.list.includes(id) && !seen.has(id)) seen.add(id);      else illegit.push(p);
    });

    if (!illegit.length) return;

    if (illegit.length >= pages.length) {
      // Everything looks illegitimate at once — that means CERT.list
      // itself isn't trustworthy right now (e.g. hasn't been initialised
      // yet), not that every page is actually a duplicate. Re-baseline
      // instead of wiping the document.
      certResyncAll();
      return;
    }

    illegit.forEach(p => {
      const outer = p.closest('.page-outer') || p;
      outer.remove();
    });
    S.pageCount = document.querySelectorAll('#editorArea .page').length;
    _refreshPageState();
    if (typeof renderPageManagerList === 'function' && _pgmgrVisible()) renderPageManagerList();
    if (!opts.silent) showToast(`Certificate check removed ${illegit.length} uncertified page${illegit.length === 1 ? '' : 's'}`, 'info');
  } finally {
    CERT._busy = false;
  }
}

/* Continuous watch: a debounced MutationObserver catches duplication the
   moment it happens; a slow periodic sweep is a backstop in case some
   mutation path doesn't trigger the observer. */
function certStartWatching() {
  const area = document.getElementById('editorArea');
  if (!area) return;
  if (CERT._observer) CERT._observer.disconnect();
  let debounceTimer = null;
  CERT._observer = new MutationObserver((mutations) => {
    const relevant = mutations.some(m =>
      [...m.addedNodes, ...m.removedNodes].some(n =>
        n.nodeType === 1 && (n.classList?.contains('page-outer') || n.classList?.contains('page'))
      )
    );
    if (!relevant) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => certEnforce(), 400);
  });
  CERT._observer.observe(area, { childList: true, subtree: false });

  clearInterval(CERT._timer);
  CERT._timer = setInterval(() => certEnforce({ silent: true }), 5000);
}

function addNewPage() {
  if (!_scGate('addNewPage')) return;
  S.pageCount++;
  const n = S.pageCount, area = document.getElementById('editorArea'), btn = area.querySelector('.add-page-btn');
  const outer = document.createElement('div');
  outer.className = 'page-outer'; outer.id = 'pageOuter' + n;
  const page = document.createElement('div');
  page.className = 'page'; page.id = 'page' + n;
  page.innerHTML = `<div class="watermark" id="watermark${n}"></div>
    <div class="page-header-area" id="pageHeader${n}" data-placeholder="Header…"></div>
    <div class="page-content" contenteditable="true" id="pageContent${n}"></div>
    <div class="page-footer-area" id="pageFooter${n}" data-placeholder="Footer…"></div>`;
  outer.appendChild(page);
  area.insertBefore(outer, btn);
  { const _all = pgAllPages(); pgInherit(page, _all[_all.length - 2] || _all[0]); }
  certMintForPage(page);
  bindPages(); updatePageIndicator(); updateWatermark(); updateBackground();
  updateMargins(document.getElementById('pageMargin').value);
  updateLineSpacing(document.getElementById('lineSpacing').value);
  renderPageNumbers();
  applyPageMarginDesigns();
  if (!_isLoadingData) scheduleAutoSave();
}

/* ─────────────────────────────────────────────────────────────────
   _buildPageOuter(uid)
   Creates a complete page-outer DOM node with a unique UID suffix.
   collectData() reads pages by DOM order (.querySelectorAll), so
   IDs never need to be sequential — they just need to be unique.
   S.pageCount is incremented here to keep the total accurate.
───────────────────────────────────────────────────────────────── */
function _buildPageOuter(uid) {
  S.pageCount++;
  const outer = document.createElement('div');
  outer.className = 'page-outer';
  outer.id = 'pageOuter' + uid;

  const page = document.createElement('div');
  page.className = 'page';
  page.id = 'page' + uid;

  // Watermark, header, content, footer — IDs keyed to uid, not position
  page.innerHTML =
    `<div class="watermark" id="watermark${uid}"></div>` +
    `<div class="page-header-area" id="pageHeader${uid}" data-placeholder="Header\u2026"></div>` +
    `<div class="page-content" contenteditable="true" id="pageContent${uid}"></div>` +
    `<div class="page-footer-area" id="pageFooter${uid}" data-placeholder="Footer\u2026"></div>`;

  outer.appendChild(page);
  return outer;
}

/* ─────────────────────────────────────────────────────────────────
   _refreshPageState()
   Runs all post-insert updates in the correct order so nothing
   is skipped whether a page is added, inserted, or removed.
───────────────────────────────────────────────────────────────── */
function _refreshPageState() {
  bindPages();
  updatePageIndicator();
  updateWatermark();
  updateBackground();
  updateMargins(document.getElementById('pageMargin').value);
  updateLineSpacing(document.getElementById('lineSpacing').value);
  updateWordCount();
  renderPageNumbers();
  applyPageMarginDesigns();
}

/* ─────────────────────────────────────────────────────────────────
   addPageAfter()
   Inserts a blank page immediately after the page the cursor is on
   (or after the last page if no page is active). Scrolls the new
   page into view and places the cursor in its content area.
───────────────────────────────────────────────────────────────── */
function addPageAfter() {
  if (!_scGate('addPageAfter')) return;
  const refPage = getCurrentPageEl();
  // Generate a unique suffix: timestamp + small random, avoids any ID clash
  const uid = Date.now() + '_' + Math.floor(Math.random() * 9999);
  const outer = _buildPageOuter(uid);
  if (refPage) pgInherit(outer.querySelector('.page'), refPage);

  if (refPage) {
    // Insert right after the outer wrapper of the current page
    const refOuter = refPage.closest('.page-outer') || refPage.parentElement;
    refOuter.after(outer);
  } else {
    // Fallback: insert before the "add page" button at the bottom
    const area = document.getElementById('editorArea');
    const btn  = area.querySelector('.add-page-btn');
    btn ? area.insertBefore(outer, btn) : area.appendChild(outer);
  }

  certMintForPage(outer.querySelector('.page'));
  _refreshPageState();

  // Focus the new page's content area
  const newContent = outer.querySelector('.page-content');
  if (newContent) {
    newContent.focus();
    // Scroll into view smoothly
    outer.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  DOC.schedule();
  showToast('Page added after current', 'success');
}

/* ─────────────────────────────────────────────────────────────────
   addPageBefore()
   Inserts a blank page immediately before the page the cursor is on
   (or before the first page if no page is active). Scrolls the new
   page into view and places the cursor in its content area.
───────────────────────────────────────────────────────────────── */
function addPageBefore() {
  if (!_scGate('addPageBefore')) return;
  const refPage = getCurrentPageEl();
  const uid = Date.now() + '_' + Math.floor(Math.random() * 9999);
  const outer = _buildPageOuter(uid);
  if (refPage) pgInherit(outer.querySelector('.page'), refPage);

  if (refPage) {
    const refOuter = refPage.closest('.page-outer') || refPage.parentElement;
    refOuter.before(outer);
  } else {
    // Fallback: insert before the first existing page-outer
    const area     = document.getElementById('editorArea');
    const firstOut = area.querySelector('.page-outer');
    firstOut ? area.insertBefore(outer, firstOut) : area.prepend(outer);
  }

  certMintForPage(outer.querySelector('.page'));
  _refreshPageState();

  const newContent = outer.querySelector('.page-content');
  if (newContent) {
    newContent.focus();
    outer.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  DOC.schedule();
  showToast('Page added before current', 'success');
}

function confirmDeletePage() {
  // ── Guard: need at least 2 pages ──
  if (S.pageCount <= 1) { showToast('Cannot delete the only page', 'error'); return; }

  // ── Snapshot the target NOW, before the dialog opens ──
  // We resolve the target page synchronously here rather than inside the
  // callback, so that scroll position, focus, and S.currentContextPage
  // all reflect the user's actual intent at the moment they triggered the
  // action. By the time the async confirmation resolves, focus will be
  // on the iframe and getCurrentPageEl() would give the wrong answer.
  const targetPage = _resolveTargetPage();
  if (!targetPage) { showToast('No page to delete', 'error'); return; }

  openActionConfirmation({
    confirmation: "Are you sure you want to **delete the current page**? This cannot be undone.",
    continuetxt: 'Continue',
    confirmationrequirement: "Type **`DELETE`** to confirm you want to permanently delete this page.",
    actioncomplete: 'DELETE',
    donebtntxt: 'Delete Page',
    onConfirmed: () => _executeDeletePage(targetPage),
  });
}

/* ── Resolve which .page element the delete action targets ──────────
   Always uses live DOM state (isConnected check) so a stale
   S.currentContextPage never causes a ghost deletion.
──────────────────────────────────────────────────────────────────── */
function _resolveTargetPage() {
  // 1. Prefer the right-click context page — but only if it is still in the document.
  if (S.currentContextPage && S.currentContextPage.isConnected) {
    return S.currentContextPage;
  }
  // 2. Clear stale reference.
  S.currentContextPage = null;
  // 3. Fall back to the page currently in the viewport centre.
  const wrap  = document.getElementById('editorAreaWrapper');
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

/* ── Actually remove the given .page element ────────────────────────
   Receives the element snapshotted before the dialog opened.
   Re-validates it is still connected so a double-confirm or a race
   with another operation can never remove a ghost node.
──────────────────────────────────────────────────────────────────── */
function _executeDeletePage(pageEl) {
  if (!_scGate('_executeDeletePage')) return;
  // Re-check page count (user could have deleted another page in a parallel
  // flow, though that's unlikely — this is a safety net).
  const livePages = [...document.querySelectorAll('#editorArea .page')];
  if (livePages.length <= 1) { showToast('Cannot delete the only page', 'error'); return; }

  // Re-validate the snapshot is still in the document.
  if (!pageEl || !pageEl.isConnected) {
    showToast('Page no longer exists', 'error'); return;
  }

  const outer = pageEl.closest('.page-outer');
  certRevokeForPage(pageEl);
  if (outer) {
    outer.remove();
  } else {
    // Bare .page without a .page-outer wrapper (shouldn't happen, but handle it).
    pageEl.remove();
  }

  // Derive the authoritative page count from the DOM — never trust the
  // stale S.pageCount counter after an async confirmation flow.
  S.pageCount = document.querySelectorAll('#editorArea .page').length;

  // Clear context reference so it can't point at the removed node.
  if (S.currentContextPage === pageEl) S.currentContextPage = null;

  _refreshPageState();
  DOC.schedule();
  showToast('Page deleted', 'info');
}

/* Page-number FAB: hold to enter drag mode, drop anywhere inside the viewport.
   Position is remembered; dropping it outside the viewport snaps it back to its default spot. */
(function initPageIndicatorDrag() {
  const KEY = 'sc_pageind_pos', HOLD = 450, SLOP = 8;
  const setup = () => {
    const el = document.getElementById('pageIndicator');
    if (!el || el._dragInit) return; el._dragInit = true;
    let timer = 0, drag = null, sx = 0, sy = 0, suppress = false;
    const inView = r => r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight;
    const place = (x, y) => { el.style.right = 'auto'; el.style.left = x + 'px'; el.style.top = y + 'px'; };
    const clear = () => { el.style.left = el.style.top = el.style.right = ''; };
    const forget = () => { try { localStorage.removeItem(KEY); } catch (e) {} };
    const restore = () => {
      let p = null;
      try { p = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
      if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') return;
      place(p.x * window.innerWidth, p.y * window.innerHeight);
      if (!inView(el.getBoundingClientRect())) { clear(); forget(); }
    };
    const snapBack = () => {
      const cur = el.getBoundingClientRect();
      clear(); const d = el.getBoundingClientRect();          // default position
      place(cur.left, cur.top); void el.offsetWidth;          // start from where it was dropped
      el.classList.add('pi-snap'); place(d.left, d.top);
      setTimeout(() => { el.classList.remove('pi-snap'); clear(); }, 320);
      forget();
    };
    el.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      sx = e.clientX; sy = e.clientY;
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = 0;
        const r = el.getBoundingClientRect();
        drag = { dx: sx - r.left, dy: sy - r.top };
        suppress = true;
        el.classList.add('pi-drag');
        try { el.setPointerCapture(e.pointerId); } catch (err) {}
        if (navigator.vibrate) { try { navigator.vibrate(15); } catch (err) {} }
        place(r.left, r.top);
      }, HOLD);
    });
    el.addEventListener('pointermove', e => {
      if (!drag) {
        if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > SLOP) { clearTimeout(timer); timer = 0; }
        return;
      }
      e.preventDefault();
      place(e.clientX - drag.dx, e.clientY - drag.dy);
    });
    const finish = e => {
      clearTimeout(timer); timer = 0;
      if (!drag) return;
      drag = null;
      try { el.releasePointerCapture(e.pointerId); } catch (err) {}
      el.classList.remove('pi-drag');
      const r = el.getBoundingClientRect();
      if (inView(r)) {
        try { localStorage.setItem(KEY, JSON.stringify({ x: r.left / window.innerWidth, y: r.top / window.innerHeight })); } catch (err) {}
      } else snapBack();
      setTimeout(() => { suppress = false; }, 350);
    };
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
    el.addEventListener('contextmenu', e => { if (timer || drag) e.preventDefault(); });
    // a hold/drag must not also count as a tap on the "view all pages" button
    el.addEventListener('click', e => { if (suppress) { e.stopImmediatePropagation(); e.preventDefault(); suppress = false; } }, true);
    window.addEventListener('resize', () => { if (!drag && el.style.left) restore(); });
    restore();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();
})();

function updatePageIndicator() {
  const wrap = document.getElementById('editorAreaWrapper');
  if (typeof LAZY !== 'undefined' && LAZY && LAZY.enabled) {
    // O(1): pages are fixed-size, so index = scroll position / page pitch
    const first = document.querySelector('#editorArea .page');
    if (first) {
      if (!LAZY._pageH) LAZY._pageH = first.offsetHeight + 20;
      const total = S.pageCount || LAZY.pageCount();
      const mid = wrap.scrollTop + wrap.clientHeight / 2 - 36;
      const cur = Math.min(total, Math.max(1, Math.floor(mid / LAZY._pageH) + 1));
      document.getElementById('pageIndicator').textContent = `${cur}/${total}`;
      return;
    }
  }
  const pages = document.querySelectorAll('#editorArea .page');
  const mid = wrap.scrollTop + wrap.clientHeight / 2;
  let cur = 1, acc = 36;
  for (let i = 0; i < pages.length; i++) {
    acc += pages[i].offsetHeight + 20;
    if (mid < acc) { cur = i + 1; break; }  }
  document.getElementById('pageIndicator').textContent = `${cur}/${S.pageCount}`;
}

function updateWordCount() {
  if (typeof LAZY !== 'undefined' && LAZY && LAZY.enabled && !LAZY._wcNow) {
    clearTimeout(LAZY._wcT);
    LAZY._wcT = setTimeout(() => {
      const run = () => { LAZY._wcNow = true; try { updateWordCount(); } finally { LAZY._wcNow = false; } };
      (window.requestIdleCallback || ((f) => f()))(run);
    }, 350);
    return;
  }
  const t = [...document.querySelectorAll('#editorArea .page-content')].map(p => p.textContent).join(' ');
  const w = t.trim().split(/\s+/).filter(Boolean).length;
  document.getElementById('wordCount').textContent = `${w} word${w !== 1 ? 's' : ''}`;
  const pcEl = document.getElementById('pageCount');
  if (pcEl) pcEl.textContent = `${S.pageCount} page${S.pageCount !== 1 ? 's' : ''}`;
  // Update detailed if expanded
  const wcDd = document.getElementById('wcDropdown');
  if (wcDd && wcDd.classList.contains('open')) updateWordCountDetailed();
}

/* ═══════════════════════════════════════════════════════
   FIND & REPLACE
═══════════════════════════════════════════════════════ */
function openFindModal() { document.getElementById('findCount').textContent = ''; openMdl('findMdl'); }
function openFindReplaceModal() { document.getElementById('frCount').textContent = ''; openMdl('findReplaceMdl'); }

function getPagesForSearch(pagesStr) {
  return parsePnPages(pagesStr, S.pageCount);
}

function doFind() {
  lazyHydrateAll(false);
  const term = document.getElementById('findInput').value.trim();
  if (!term) return showToast('Enter a search term', 'error');
  const pagesStr = document.getElementById('findPages').value;
  const pageNums = getPagesForSearch(pagesStr);
  let total = 0;
  pageNums.forEach(n => {
    const pc = getPageContentByIndex(n);
    if (pc) {
      const text = pc.textContent;
      let idx = 0, count = 0;
      while ((idx = text.indexOf(term, idx)) !== -1) { count++; idx += term.length; }
      total += count;
    }
  });
  document.getElementById('findCount').textContent = total
    ? `Found ${total} occurrence${total !== 1 ? 's' : ''} across pages ${pageNums.join(', ')}`
    : 'Not found.';
}

function doFindReplace(doReplace) {
  lazyHydrateAll(false);
  const find = document.getElementById('frFindInput').value;
  const replace = document.getElementById('frReplaceInput').value;
  if (!find) return showToast('Enter a search term', 'error');
  const pagesStr = document.getElementById('frPages').value;
  const pageNums = getPagesForSearch(pagesStr);
  let total = 0;
  pageNums.forEach(n => {
    const pc = getPageContentByIndex(n);
    if (!pc) return;
    const text = pc.textContent;
    let idx = 0, count = 0;
    while ((idx = text.indexOf(find, idx)) !== -1) { count++; idx += find.length; }
    total += count;
    if (doReplace && count > 0) {
      pc.innerHTML = pc.innerHTML.split(esc(find)).join(esc(replace));
    }
  });
  if (doReplace) {
    document.getElementById('frCount').textContent = `Replaced ${total} occurrence${total !== 1 ? 's' : ''}.`;
    showToast(`Replaced ${total} occurrence(s)`, 'success');
  } else {
    document.getElementById('frCount').textContent = total
      ? `Found ${total} occurrence${total !== 1 ? 's' : ''} across pages ${pageNums.join(', ')}`
      : 'Not found.';
  }
}

/* ═══════════════════════════════════════════════════════
   WARP
═══════════════════════════════════════════════════════ */
function openWarpTitleModal() {
  const list = document.getElementById('warpTitleList');
  list.innerHTML = '';
  const headings = ['H1','H2','H3','H4','H5','H6'];
  let found = false;

  document.querySelectorAll('#editorArea .page-content').forEach((pc, idx) => {
    const pageNum = idx + 1;
    pc.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach(h => {
      found = true;
      const item = document.createElement('div');
      item.className = 'warp-item';
      item.innerHTML = `<span class="warp-tag">${h.tagName} · P${pageNum}</span><span>${h.textContent.slice(0,60) || '(empty)'}</span>`;
      item.onclick = () => {
        h.scrollIntoView({behavior:'smooth', block:'center'});
        closeMdl('warpTitleMdl');
      };
      list.appendChild(item);
    });
  });

  if (!found) list.innerHTML = '<div class="warp-empty">No headings found in document.</div>';
  openMdl('warpTitleMdl');
}

function openWarpPageModal() {
  const total = document.querySelectorAll('#editorArea .page').length || 1;
  const inp = document.getElementById('warpPageInput');
  inp.max = total;
  inp.value = Math.min(total, (typeof getCurrentPageNum === 'function' && getCurrentPageNum()) || 1);
  openMdl('warpPageMdl');
  setTimeout(() => { inp.focus(); inp.select(); }, 90);
}

function doWarpPage() {
  // Page ids are unique per page (only the first is "page1"), so look pages up by position.
  const pages = [...document.querySelectorAll('#editorArea .page')];
  if (!pages.length) { closeMdl('warpPageMdl'); return; }
  const n = Math.max(1, Math.min(pages.length, parseInt(document.getElementById('warpPageInput').value) || 1));
  closeMdl('warpPageMdl');
  pages[n - 1].scrollIntoView({behavior:'smooth', block:'start'});
}

/* ═══════════════════════════════════════════════════════
   ZOOM
═══════════════════════════════════════════════════════ */
function adjustZoom(d) { zoomAt(S.zoom + d); }
function resetZoom() { zoomAt(100); }
/* Zoom keeping a screen point (fx,fy, relative to the editor viewport) fixed, so you can move anywhere on the page */
function zoomAt(nz, fx, fy, noAnim) {
  const wrap = document.getElementById('editorAreaWrapper');
  const z0 = (S.zoom || 100) / 100;
  nz = Math.max(30, Math.min(200, Math.round(nz)));
  if (!wrap) { S.zoom = nz; applyZoom(); return; }
  if (fx == null) { fx = wrap.clientWidth / 2; fy = wrap.clientHeight / 2; }
  const ml0 = parseFloat(document.getElementById('editorArea').style.marginLeft) || 0;
  const cx = (wrap.scrollLeft + fx - ml0) / z0, cy = (wrap.scrollTop + fy) / z0;
  S.zoom = nz;
  const area = document.getElementById('editorArea');
  if (noAnim) area.classList.add('zooming');
  applyZoom();
  const z1 = nz / 100, ml1 = parseFloat(area.style.marginLeft) || 0;
  wrap.scrollLeft = cx * z1 + ml1 - fx;
  wrap.scrollTop = cy * z1 - fy;
  showZoomMiniMap();
}
function _zoomBox() {
  const area = document.getElementById('editorArea'), wrap = document.getElementById('editorAreaWrapper');
  if (!area || !wrap) return;
  const z = (S.zoom || 100) / 100;
  /* top-left origin + margins that match the scaled size => the whole page is reachable by scrolling */
  area.style.transformOrigin = '0 0';
  area.style.alignSelf = 'flex-start';
  wrap.style.justifyContent = 'flex-start';
  area.style.marginLeft = '0px'; area.style.marginRight = '0px'; area.style.marginBottom = '0px';
  const W = area.offsetWidth, H = area.offsetHeight;
  area.style.marginRight = ((z - 1) * W) + 'px';
  area.style.marginBottom = ((z - 1) * H) + 'px';
  area.style.marginLeft = Math.max(0, (wrap.clientWidth - W * z) / 2) + 'px';
}
function applyZoom() {
  document.getElementById('editorArea').style.transform = `scale(${S.zoom / 100})`;
  _zoomBox();
  const zStr = S.zoom + '%';
  const zd = document.getElementById('zoomDisplay');
  if (zd) zd.textContent = zStr;
  const vpZd = document.getElementById('vpZoomDisplay');
  if (vpZd) vpZd.textContent = zStr;
  syncResizeHandle();
}
window.addEventListener('resize', () => { try { if (S.zoom !== 100) _zoomBox(); } catch (e) {} });

/* Mini-map (bottom right): pages in grey, current view in blue */
let _zmmTimer = null, _zmmRaf = 0;
function toggleViewPreview(on) {
  try { localStorage.setItem('sc_view_preview', on ? '1' : '0'); } catch (e) {}
  if (!on) { const mm = document.getElementById('zoomMiniMap'); if (mm) mm.classList.remove('show'); }
}
window.addEventListener('load', () => {
  let on = true; try { on = localStorage.getItem('sc_view_preview') !== '0'; } catch (e) {}
  const c = document.getElementById('viewPreviewEnabled'); if (c) c.checked = on;
});
function showZoomMiniMap() {
  { const c = document.getElementById('viewPreviewEnabled'); if (c && !c.checked) return; }
  cancelAnimationFrame(_zmmRaf);
  _zmmRaf = requestAnimationFrame(() => {
    const area = document.getElementById('editorArea'), wrap = document.getElementById('editorAreaWrapper');
    if (!area || !wrap) return;
    let mm = document.getElementById('zoomMiniMap');
    if (!mm) { mm = document.createElement('div'); mm.id = 'zoomMiniMap'; mm.innerHTML = '<div class="zmm-box"></div>'; document.body.appendChild(mm); }
    const z = (S.zoom || 100) / 100;
    const wr = wrap.getBoundingClientRect();
    /* current page = the one most visible in the viewport */
    let best = null, bestA = -1;
    area.querySelectorAll(':scope > .page-outer').forEach(o => {
      const r = o.getBoundingClientRect();
      const ov = Math.max(0, Math.min(r.right, wr.right) - Math.max(r.left, wr.left)) * Math.max(0, Math.min(r.bottom, wr.bottom) - Math.max(r.top, wr.top));
      if (ov > bestA) { bestA = ov; best = o; }
    });
    if (!best) return;
    const pg = best.querySelector('.page') || best;
    const pr = pg.getBoundingClientRect();
    const PW = pr.width / z, PH = pr.height / z;
    if (!PW || !PH) return;
    const sc = Math.min(90 / PW, 120 / PH);
    const box = mm.firstChild;
    box.style.width = PW * sc + 'px'; box.style.height = PH * sc + 'px';
    box.innerHTML = '';
    const clone = pg.cloneNode(true);
    clone.removeAttribute('id');
    clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    clone.querySelectorAll('[contenteditable]').forEach(el => el.removeAttribute('contenteditable'));
    clone.style.cssText += ';position:absolute;left:0;top:0;margin:0;transform-origin:0 0;pointer-events:none;width:' + PW + 'px;height:' + PH + 'px;transform:scale(' + sc + ')';
    box.appendChild(clone);
    const x0 = Math.max(0, (wr.left - pr.left) / z), y0 = Math.max(0, (wr.top - pr.top) / z);
    const x1 = Math.min(PW, (wr.right - pr.left) / z), y1 = Math.min(PH, (wr.bottom - pr.top) / z);
    const vp = document.createElement('div');
    vp.className = 'zmm-vp';
    vp.style.cssText = `left:${x0 * sc}px;top:${y0 * sc}px;width:${Math.max(3, (x1 - x0) * sc)}px;height:${Math.max(3, (y1 - y0) * sc)}px`;
    box.appendChild(vp);
    mm.classList.add('show');
    clearTimeout(_zmmTimer);
    _zmmTimer = setTimeout(() => mm.classList.remove('show'), 1400);
  });
}
(function () {
  const bind = () => {
    const wrap = document.getElementById('editorAreaWrapper'), area = document.getElementById('editorArea');
    if (!wrap || wrap._pz) return; wrap._pz = true;
    wrap.addEventListener('scroll', () => { if (!wrap._pinching) showZoomMiniMap(); }, { passive: true });
    wrap.addEventListener('wheel', e => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const r = wrap.getBoundingClientRect();
      zoomAt((S.zoom || 100) * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    let pin = null;
    const d2 = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    wrap.addEventListener('touchstart', e => {
      if (e.touches.length === 2) {
        wrap._pinching = true; area.classList.add('zooming');
        pin = { d: d2(e.touches), z: S.zoom || 100 };
      }
    }, { passive: true });
    wrap.addEventListener('touchmove', e => {
      if (!pin || e.touches.length !== 2) return;
      e.preventDefault();
      const r = wrap.getBoundingClientRect(), t = e.touches;
      const mx = (t[0].clientX + t[1].clientX) / 2 - r.left, my = (t[0].clientY + t[1].clientY) / 2 - r.top;
      /* anchor = content under the previous centre; moving two fingers also pans */
      zoomAt(pin.z * d2(t) / pin.d, mx, my, true);
    }, { passive: false });
    const end = e => {
      if (e.touches.length < 2 && pin) { pin = null; wrap._pinching = false; area.classList.remove('zooming'); showZoomMiniMap(); }
    };
    wrap.addEventListener('touchend', end, { passive: true });
    wrap.addEventListener('touchcancel', end, { passive: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();

/* ═══════════════════════════════════════════════════════
   VIEWING DROPDOWN (SIDEBAR)
═══════════════════════════════════════════════════════ */
const VW = { open: false, mode: 'editing', layout: '1-single', panelOpen: false, orient: 'v' };

/* Page under a screen point (any part of the page, margins included).
   Rect-based, so the element being dragged, selection overlays or handles
   sitting on top of the cursor can't hide the page underneath. */
function scPageContentAt(x, y) {
  const pages = document.querySelectorAll('#editorArea .page');
  for (const pg of pages) {
    const r = pg.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
      const pc = pg.querySelector(':scope > .page-content');
      if (pc) return pc;
    }
  }
  return null;
}

/* Page layout: how many pages sit side by side (1 = default, 2, 3, 4) */
function setPageLayout(n, silent) {
  n = Math.max(1, Math.min(4, parseInt(n, 10) || 1));
  const area = document.getElementById('editorArea');
  const changed = VW.layout !== n;
  // FLIP: remember where each page is, re-flow, then glide pages from old to new spot
  let first = null;
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const outers = area ? [...area.querySelectorAll(':scope > .page-outer')] : [];
  if (changed && !silent && !reduce && outers.length && outers.length <= 60) {
    first = outers.map(o => o.getBoundingClientRect());
  }
  VW.layout = n;
  if (area) {
    const _h = VW.orient === 'h';
    area.classList.toggle('pl-h', _h);
    area.classList.toggle('pl-cols', n > 1 || _h);
    if (n > 1 || _h) area.style.setProperty('--pl-cols', n); else area.style.removeProperty('--pl-cols');
  }
  document.body.classList.toggle('pl-on', n > 1 || VW.orient === 'h');
  document.querySelectorAll('#vwLayoutRow .vw-mode-btn').forEach(b =>
    b.classList.toggle('active', parseInt(b.dataset.cols, 10) === n));
  const row = document.getElementById('vwLayoutRow');
  if (row) row.classList.remove('open');
  if (!silent) { try { localStorage.setItem('sc_page_layout', String(n)); } catch (e) {} }
  if (first) {
    const z = (S.zoom || 100) / 100;
    outers.forEach((o, i) => {
      const r = o.getBoundingClientRect();
      const dx = (first[i].left - r.left) / z, dy = (first[i].top - r.top) / z;
      if (!dx && !dy) return;
      try {
        o.animate([{ transform: `translate(${dx}px,${dy}px)`, opacity: .85 }, { transform: 'none', opacity: 1 }],
          { duration: 460, easing: 'cubic-bezier(.22,1,.36,1)', delay: Math.min(i, 8) * 18 });
      } catch (e) {}
    });
  }
  try { syncResizeHandle(); } catch (e) {}
  try { updatePageIndicator(); } catch (e) {}
  try { applyZoom(); } catch (e) {}
}
function setPageOrient(o, silent) {
  VW.orient = (o === 'h') ? 'h' : 'v';
  document.querySelectorAll('#vwOrientRow .vw-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.orient === VW.orient));
  if (!silent) { try { localStorage.setItem('sc_page_orient', VW.orient); } catch (e) {} }
  setPageLayout(VW.layout, silent);
}
/* Touch devices have no hover: first tap opens the picker, next tap chooses */
document.addEventListener('click', e => {
  const row = document.getElementById('vwLayoutRow');
  if (!row) return;
  const inRow = row.contains(e.target);
  if (!inRow) { row.classList.remove('open'); return; }
  /* touch: all layouts are always visible (see CSS), so one tap picks */
}, true);
window.addEventListener('load', () => {
  let n = 1;
  try { n = parseInt(localStorage.getItem('sc_page_layout'), 10) || 1; } catch (e) {}
  let o = 'v';
  try { o = localStorage.getItem('sc_page_orient') === 'h' ? 'h' : 'v'; } catch (e) {}
  if (o === 'h') { VW.orient = 'h'; setPageOrient('h', true); }
  if (n > 1) setPageLayout(n, true);
});

function toggleViewingDropdown() {
  VW.open = !VW.open;
  document.getElementById('vwDropdown').classList.toggle('open', VW.open);
  document.getElementById('vwChevron').classList.toggle('open', VW.open);
  if (VW.open) {
    renderPageManagerList();
  } else {
    // Closing just hides the panel via CSS — the thumbnail clones built by
    // renderPageManagerList() (full .page clones incl. .page-content /
    // .page-header-area / .page-footer-area) stay attached to #pgmgrList
    // otherwise, sitting outside #editorArea. All page queries are now
    // #editorArea-scoped so this can no longer corrupt exports, but the
    // clones would still be dead weight in the DOM — clear them anyway.
    const list = document.getElementById('pgmgrList');
    if (list) list.innerHTML = '';
  }
}

/* ── Editor Mode: editing / viewing ─────────────────── */
function setEditorMode(mode) {
  if (mode !== 'viewing' && document.body.classList.contains('viewer-only')) return; // #viewerl/#viewerd: view-only session
  VW.mode = mode;
  const isViewing = mode === 'viewing';

  // Sidebar mode buttons
  const editBtn = document.getElementById('modeEditBtn');
  const viewBtn = document.getElementById('modeViewBtn');
  if (editBtn) editBtn.classList.toggle('active', !isViewing);
  if (viewBtn) viewBtn.classList.toggle('active', isViewing);

  // Panel mode buttons (FAB panel)
  const vpEdit = document.getElementById('vpEditBtn');
  const vpView = document.getElementById('vpViewBtn');
  if (vpEdit) vpEdit.classList.toggle('active', !isViewing);
  if (vpView) vpView.classList.toggle('active', isViewing);

  const toolbar = document.querySelector('.toolbar');
  const topBar = document.querySelector('.top-bar');
  const sidebar = document.getElementById('sidebar');
  const expandBtn = document.getElementById('expandBtn');
  const addPageBtn = document.querySelector('.add-page-btn');
  const importBtn = document.getElementById('importBtn');
  const exportBtn = document.querySelector('.action-btn:not(.secondary)');
  const viewingTitleBar = document.getElementById('viewingTitleBar');
  const viewingDocTitle = document.getElementById('viewingDocTitle');
  const docTitle = document.getElementById('docTitle');

  if (isViewing) {
    // Lock all pages: no editing, no selection, no right-click/hold
    document.body.classList.add('viewing-mode');
    document.querySelectorAll('#editorArea .page-content').forEach(pc => {
      pc.contentEditable = 'false';
    });
    // Sync title to viewing bar
    if (viewingDocTitle && docTitle) {
      viewingDocTitle.value = docTitle.value;
      viewingDocTitle.oninput = () => { docTitle.value = viewingDocTitle.value; };
    }
    // Hide toolbar, top-bar, sidebar, add page, import/export
    if (toolbar) { toolbar.style.transition = 'opacity .3s,max-height .35s'; toolbar.style.opacity = '0'; toolbar.style.maxHeight = toolbar.offsetHeight + 'px'; setTimeout(() => { toolbar.style.maxHeight = '0'; toolbar.style.overflow = 'hidden'; }, 0); }
    if (topBar) { topBar.style.transition = 'opacity .3s,max-height .35s'; topBar.style.opacity = '0'; topBar.style.maxHeight = topBar.offsetHeight + 'px'; setTimeout(() => { topBar.style.maxHeight = '0'; topBar.style.overflow = 'hidden'; }, 280); }
    if (sidebar) { sidebar.style.transition = 'transform .35s,width .35s,min-width .35s,padding .35s,opacity .3s'; sidebar.style.opacity = '0'; setTimeout(() => { sidebar.classList.add('collapsed'); }, 300); }
    if (expandBtn) expandBtn.style.display = 'none';
    if (addPageBtn) { addPageBtn.style.transition = 'opacity .3s'; addPageBtn.style.opacity = '0'; setTimeout(() => addPageBtn.style.display = 'none', 300); }
    // Show viewing title bar
    if (viewingTitleBar) { viewingTitleBar.classList.add('visible'); }
    // Show FAB
    const fab = document.getElementById('viewingFab');
    if (fab) { fab.style.display = 'flex'; setTimeout(() => fab.style.opacity = '1', 10); }
    showToast('Viewing mode — tap eye icon for options', 'info');
  } else {
    // Restore editing
    document.body.classList.remove('viewing-mode');
    document.querySelectorAll('#editorArea .page-content').forEach(pc => {
      pc.contentEditable = 'true';
    });
    // Sync title back
    if (viewingDocTitle && docTitle) docTitle.value = viewingDocTitle.value;
    // Restore everything
    if (topBar) { topBar.style.overflow = ''; topBar.style.maxHeight = '200px'; topBar.style.opacity = '1'; setTimeout(() => { topBar.style.maxHeight = ''; }, 360); }
    if (toolbar) { toolbar.style.maxHeight = '200px'; toolbar.style.opacity = '1'; setTimeout(() => { toolbar.style.overflow = ''; toolbar.style.maxHeight = ''; }, 360); }
    if (sidebar) { sidebar.style.opacity = '1'; sidebar.classList.remove('collapsed'); }
    if (addPageBtn) { addPageBtn.style.display = ''; setTimeout(() => addPageBtn.style.opacity = '1', 10); }
    // Hide viewing title bar
    if (viewingTitleBar) { viewingTitleBar.classList.remove('visible'); }
    // Hide FAB and panel
    const fab = document.getElementById('viewingFab');
    if (fab) { fab.style.opacity = '0'; setTimeout(() => fab.style.display = 'none', 300); }
    hideViewingPanel();
    showToast('Editing mode', 'info');
  }
}

/* ── Viewing FAB Panel ───────────────────────────────── */
function toggleViewingPanel() {
  const panel = document.getElementById('viewingPanel');
  if (!panel) return;
  VW.panelOpen = !VW.panelOpen;
  if (VW.panelOpen) {
    panel.style.display = 'flex';
    requestAnimationFrame(() => requestAnimationFrame(() => panel.classList.add('open')));
  } else {
    hideViewingPanel();
  }
}

function hideViewingPanel() {
  const panel = document.getElementById('viewingPanel');
  if (!panel) return;
  VW.panelOpen = false;
  panel.classList.remove('open');
  setTimeout(() => { if (!panel.classList.contains('open')) panel.style.display = 'none'; }, 280);
}

/* ═══════════════════════════════════════════════════════
   CLICKS
═══════════════════════════════════════════════════════ */
function onDocClick(e) {
  // While peeked (see "Continue Selection"), the popup is deliberately
  // reduced to a pull tab so the user can interact with the rest of the UI
  // — e.g. the snippet bar's own "add" button — without that outside click
  // being treated as "dismiss the popup" and silently clearing peek state.
  if (!_tpPeekMode && !e.target.closest('#textPopup') && !e.target.closest('.page-content')) hideTextPopup();
  if (!e.target.closest('#hrPopup') && e.target.tagName !== 'HR' && !e.target.closest('#hrNavMenu')) hideHrPopup();
  if (!e.target.closest('#hrInsertSheet') && !e.target.closest('#tbHrBtn')) { const _his = document.getElementById('hrInsertSheet'); if (_his) { _his.classList.remove('open','bottom-sheet'); hideMobileSheetBackdrop(); } }
  if (!e.target.closest('#imgPopup') && e.target.tagName !== 'IMG' && !e.target.closest('svg[data-shape-type]')) hideImgPopup();
  if (!e.target.closest('#bannerPopup') && !e.target.closest('.sc-banner')) hideBannerPopup();
  if (e.target.tagName !== 'IMG' && !e.target.closest('.sc-banner') && !e.target.closest('.image-resize-handle') && !e.target.closest('#imgSelectionBorder') && !e.target.closest('svg[data-shape-type]')) depickImg();
  if (!e.target.closest('#formFieldPopup') && !e.target.closest('.fw-field')) hideFieldPopup();
  if (!e.target.closest('.fw-field')) depickField();
  if (!e.target.closest('#tableCtxMenu')) hideCtxMenu();
  if (!e.target.closest('#winCtxMenu') && !e.target.closest('.wcm-submenu')) closeWinMenu();
  if (!e.target.closest('#spellSugBox') && !e.target.closest('.spell-error')) hideSpellSugBox();
  if (!e.target.closest('#wordPredBox') && !e.target.closest('.page-content')) hideWordPredBox();
  if (!e.target.closest('#fontChooserModal')) { /* font chooser stays open */ }
  if (!e.target.closest('#viewingPanel') && !e.target.closest('#viewingFab')) hideViewingPanel();
if (!e.target.closest('#grammarSugBox') && !e.target.closest('.grammar-error')) {
    hideGrammarSugBox();
  }
}

/* ═══════════════════════════════════════════════════════
   MODALS
═══════════════════════════════════════════════════════ */
function openMdl(id, opts) {
  const m = document.getElementById(id);
  if (!m) return;
  if (!(opts && opts.stack)) _closeAllOverlays(id);   // stack:true keeps the modal underneath open
  clearTimeout(m._scCloseT);
  if (window.scUndockIn) window.scUndockIn(m);
  m.classList.remove('modal-closing');
  m.classList.add('open');
  requestAnimationFrame(() => requestAnimationFrame(() => m.classList.add('modal-visible')));
  splitTab(id, 'edit');
}
function splitTab(mdlId, tab) {
  const body = document.querySelector('#' + mdlId + ' .split-modal-body');
  if (!body) return;
  body.classList.remove('tab-edit', 'tab-preview');
  body.classList.add('tab-' + tab);
  document.querySelectorAll('#' + mdlId + ' .split-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.tab === tab);
  });
}
function closeMdl(id) {
  const m = document.getElementById(id);
  if (!m || !m.classList.contains('open')) return;
  if (id === 'linkMdl') closeSpecialBtnPicker();
  if (id === 'translateMdl' && typeof _translateActive !== 'undefined' && _translateActive) {
    showTranslateBgNotice();
  }
  m.classList.add('modal-closing');
  m.classList.remove('modal-visible');
  clearTimeout(m._scCloseT);
  m._scCloseT = setTimeout(() => {
    m.classList.remove('open', 'modal-closing');
  }, 300);
}
function closeAllMdl() { document.querySelectorAll('.modal').forEach(m => closeMdl(m.id)); }

/* Close every overlay except the one about to open (pass null to close all) */
function _closeAllOverlays(exceptId) {
  document.querySelectorAll('.modal').forEach(m => { if (m.id !== exceptId) closeMdl(m.id); });
  if (exceptId !== 'fontChooserModal') closeFontChooser();
  if (exceptId !== 'scThemePanel' && window.SCTheme) SCTheme.close();
  if (window.SCToggles) SCToggles.close();
  if (exceptId !== 'hrNavMenu') closeHrNavigator();
  if (exceptId !== 'imgNavMenu') closeImgNavigator();
  if (exceptId !== 'tableNavMenu') closeTableNavigator();
  if (exceptId !== 'linkNavMenu') closeLinkNavigator();
  if (exceptId !== 'drawOverlay') closeDrawOverlay();
  if (exceptId !== 'chartOverlay') closeChartOverlay();
  if (exceptId !== 'mindmapOverlay') closeMindmapOverlay();
  if (exceptId !== 'graphMdl') closeGraphModal();
  if (exceptId !== 'qrMdl') closeQrModal();
}

function setupDZ(zoneId, inputId, onFile) {
  const z = document.getElementById(zoneId), inp = document.getElementById(inputId);
  if (!z || !inp) return;
  z.onclick = () => inp.click();
  z.ondragover = e => { e.preventDefault(); z.classList.add('dragover'); };
  z.ondragleave = () => z.classList.remove('dragover');
  z.ondrop = e => { e.preventDefault(); z.classList.remove('dragover'); const f = e.dataTransfer.files[0]; if (f) onFile(f); };
}

/* ═══════════════════════════════════════════════════════
   EXPORT OPTIONS STATE
═══════════════════════════════════════════════════════ */
const EXP = {
  pdfTech: 'scanned',    // 'scanned' | 'native' | 'structured'
  pdfQuality: 100,
  pdfPassword: '',
  pdfPwOn: false,        // password toggle (off by default)
  pdfExpiry: '',         // datetime-local string, used only when pdfExpOn
  pdfExpOn: false,       // expiration toggle (off by default)
  scdQuality: 100,
  scdPwOn: false,        // lock .scd with a generated key image (off by default)
  scdPassOn: false,      // also require a typed passphrase
  scdPass: '',
  docxQuality: 100,
  txtFmt: 'txt',         // 'txt' | 'md'
  jpgFmt: 'jpg',         // 'jpg' | 'png' | 'webp'
  jpgBundle: true,
};

function openExpOptions() {
  const main = document.getElementById('expMainPanel');
  const opts = document.getElementById('expOptionsPanel');
  if (!main || !opts) return;
  main.style.display = 'none';
  opts.style.display = 'block';
  // Ensure active tab's section is visible, others hidden
  const allTabs = opts.querySelectorAll('.exp-fmt-tab');
  let activeFmt = 'pdf';
  allTabs.forEach(t => { if (t.classList.contains('active')) activeFmt = t.dataset.fmt; });
  document.querySelectorAll('.exp-opt-section').forEach(s => {
    s.style.display = s.id === 'expOpts-' + activeFmt ? 'flex' : 'none';
  });
}

function closeExpOptions() {
  const main = document.getElementById('expMainPanel');
  const opts = document.getElementById('expOptionsPanel');
  opts.style.display = 'none';
  main.style.display = 'block';
}

function switchExpOptTab(fmt, btn) {
  document.querySelectorAll('.exp-fmt-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  document.querySelectorAll('.exp-opt-section').forEach(s => s.style.display = 'none');
  const sec = document.getElementById('expOpts-' + fmt);
  if (sec) sec.style.display = 'flex';
}

function setExpOpt(key, val, btn) {
  EXP[key] = val;
  const parent = btn.closest('.exp-opt-btns');  if (parent) parent.querySelectorAll('.exp-chip').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  // Show/hide PDF technology hints
  if (key === 'pdfTech') {
    const hint = document.getElementById('pdfNativeHint');
    if (hint) hint.style.display = val === 'native' ? 'flex' : 'none';
    const shint = document.getElementById('pdfStructuredHint');
    if (shint) shint.style.display = val === 'structured' ? 'flex' : 'none';
  }
}

function updateQualityDisplay(fmt, val) {
  EXP[fmt + 'Quality'] = parseInt(val);
  const el = document.getElementById(fmt + 'QualityVal');
  if (el) el.textContent = val + '%';
}

function updateTxtBtnLabel() {
  const btn = document.getElementById('txtExportBtn');
  if (btn) {
    const isMd = EXP.txtFmt === 'md';
    btn.innerHTML = `<span class="material-symbols-outlined">${isMd ? 'fmt_md' : 'fmt_txt'}</span>${isMd ? 'Export Markdown' : 'Export TXT'}`;
  }
}

function updateJpgBtnLabel() {
  const btn = document.getElementById('jpgExportBtn');
  if (btn) {
    const fmt = EXP.jpgFmt;
    const labels = {jpg: 'JPG Images', png: 'PNG Images', webp: 'WebP Images'};
    const icons = {jpg: 'fmt_jpg', png: 'fmt_png', webp: 'fmt_webp'};
    btn.innerHTML = `<span class="material-symbols-outlined">${icons[fmt]}</span>${labels[fmt]}`;
  }
}


/* ── Optional PDF password (standard security handler, RC4 128-bit) ───────
   Applied only when a password was typed in Export Options → PDF.
   Runs on the finished PDF bytes via pdf-lib, so it works for all three
   PDF technologies (and keeps fillable form fields intact). */
function _pwMD5(input) {
  const K = new Int32Array(64), R = [7,12,17,22,5,9,14,20,4,11,16,23,6,10,15,21];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
  const n = input.length, total = (((n + 8) >> 6) + 1) << 6;
  const buf = new Uint8Array(total); buf.set(input); buf[n] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, (n << 3) >>> 0, true); dv.setUint32(total - 4, Math.floor(n / 536870912), true);
  let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
  const M = new Int32Array(16);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) M[i] = dv.getInt32(off + i * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15; }
      else { F = C ^ (B | ~D); g = (7 * i) & 15; }
      F = (F + A + K[i] + M[g]) | 0;
      A = D; D = C; C = B;
      const r = R[((i >> 4) << 2) | (i & 3)];
      B = (B + ((F << r) | (F >>> (32 - r)))) | 0;
    }
    a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
  }
  const out = new Uint8Array(16), ov = new DataView(out.buffer);
  ov.setInt32(0, a0, true); ov.setInt32(4, b0, true); ov.setInt32(8, c0, true); ov.setInt32(12, d0, true);
  return out;
}
function _pwRC4(key, data) {
  const S = new Uint8Array(256); for (let i = 0; i < 256; i++) S[i] = i;
  for (let i = 0, j = 0; i < 256; i++) { j = (j + S[i] + key[i % key.length]) & 255; const t = S[i]; S[i] = S[j]; S[j] = t; }
  const out = new Uint8Array(data.length);
  for (let k = 0, i = 0, j = 0; k < data.length; k++) {
    i = (i + 1) & 255; j = (j + S[i]) & 255; const t = S[i]; S[i] = S[j]; S[j] = t;
    out[k] = data[k] ^ S[(S[i] + S[j]) & 255];
  }
  return out;
}
function _pwCat() {
  let n = 0; for (const a of arguments) n += a.length;
  const o = new Uint8Array(n); let p = 0; for (const a of arguments) { o.set(a, p); p += a.length; }
  return o;
}
async function encryptPdfBytes(bytes, password) {
  const PDFLib = window.PDFLib;
  if (!PDFLib) throw new Error('pdf-lib failed to load');
  const { PDFDocument, PDFName, PDFNumber, PDFHexString, PDFString, PDFArray, PDFDict, PDFRawStream, PDFRef } = PDFLib;
  const PAD = Uint8Array.from([0x28,0xBF,0x4E,0x5E,0x4E,0x75,0x8A,0x41,0x64,0x00,0x4E,0x56,0xFF,0xFA,0x01,0x08,0x2E,0x2E,0x00,0xB6,0xD0,0x68,0x3E,0x80,0x2F,0x0C,0xA9,0xFE,0x64,0x53,0x69,0x7A]);
  const padPw = pw => { const b = new TextEncoder().encode(pw).slice(0, 32); const o = new Uint8Array(32); o.set(b); o.set(PAD.slice(0, 32 - b.length), b.length); return o; };
  const hex = u => Array.from(u, x => x.toString(16).padStart(2, '0')).join('');
  const rnd = n => crypto.getRandomValues(new Uint8Array(n));

  const userPad = padPw(password);
  const ownerPad = padPw(password + '\u0000owner'); // owner key kept distinct from user password
  const id = rnd(16);

  // /O
  let h = _pwMD5(ownerPad); for (let i = 0; i < 50; i++) h = _pwMD5(h);
  const okey = h.slice(0, 16);
  let O = _pwRC4(okey, userPad);
  for (let i = 1; i <= 19; i++) O = _pwRC4(okey.map(b => b ^ i), O);

  // file key
  const P = -4;
  const pb = new Uint8Array(4); new DataView(pb.buffer).setInt32(0, P, true);
  let k = _pwMD5(_pwCat(userPad, O, pb, id));
  for (let i = 0; i < 50; i++) k = _pwMD5(k.slice(0, 16));
  const fileKey = k.slice(0, 16);

  // /U
  let U = _pwRC4(fileKey, _pwMD5(_pwCat(PAD, id)));
  for (let i = 1; i <= 19; i++) U = _pwRC4(fileKey.map(b => b ^ i), U);
  U = _pwCat(U, rnd(16));

  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context;
  const objKey = (num, gen) => _pwMD5(_pwCat(fileKey, Uint8Array.from([num & 255, (num >> 8) & 255, (num >> 16) & 255, gen & 255, (gen >> 8) & 255]))).slice(0, 16);

  const encVal = (v, key) => {
    if (v instanceof PDFString || v instanceof PDFHexString) return PDFHexString.of(hex(_pwRC4(key, v.asBytes())));
    if (v instanceof PDFArray) { for (let i = 0; i < v.size(); i++) { const n = encVal(v.get(i), key); if (n !== v.get(i)) v.set(i, n); } return v; }
    if (v instanceof PDFDict) { encDict(v, key); return v; }
    return v;
  };
  const encDict = (d, key) => { for (const [name, val] of Array.from(d.entries())) { const n = encVal(val, key); if (n !== val) d.set(name, n); } };

  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    const key = objKey(ref.objectNumber, ref.generationNumber);
    if (obj instanceof PDFRawStream) {
      const type = obj.dict.get(PDFName.of('Type'));
      if (type && type.toString() === '/XRef') continue;
      encDict(obj.dict, key);
      obj.contents = _pwRC4(key, obj.contents);
    } else if (obj instanceof PDFDict) {
      encDict(obj, key);
    } else if (obj instanceof PDFArray) {
      encVal(obj, key);
    }
  }

  const enc = ctx.obj({ Filter: 'Standard', V: 2, R: 3, Length: 128, P: P, O: PDFHexString.of(hex(O)), U: PDFHexString.of(hex(U)) });
  ctx.trailerInfo.Encrypt = ctx.register(enc);
  ctx.trailerInfo.ID = ctx.obj([PDFHexString.of(hex(id)), PDFHexString.of(hex(id))]);
  return await doc.save({ useObjectStreams: false });
}
