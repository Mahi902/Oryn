
/* ═══════════════════════════════════════════════════════════════════
   v93 — Page navigator
   Click the page indicator (top right) to see every page as a small
   preview. Jump to a page, drag to reorder, select several to delete,
   or insert a blank page at any position.
═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  if (window.__scPgx) return;
  window.__scPgx = true;

  const $ = id => document.getElementById(id);
  const PGX = { sel: new Set(), selMode: false, press: null, drag: null, pw: 793.8, ph: 1122.5, io: null, lastDrag: 0 };
  const unit = p => p.closest('.page-outer') || p;
  const pagesNow = () => [...document.querySelectorAll('#editorArea .page')];
  const cards = () => [...$('pgxGrid').querySelectorAll('.pgx-card')];
  const toast = (m, t) => { if (typeof showToast === 'function') showToast(m, t || 'info'); };
  const lock = () => { if (PGX.busy) return false; PGX.busy = true; PGX.quiet = performance.now() + 700; setTimeout(() => { PGX.busy = false; }, 500); return true; };
  const reduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  /* ── document operations (global so collab can gate them) ─────── */
  window.pgxAddPageAt = function (index) {
  if (!_scGate('pgxAddPageAt')) return;
    const list = pagesNow();
    const uid = Date.now() + '_' + Math.floor(Math.random() * 9999);
    const outer = _buildPageOuter(uid);
    pgInherit(outer.querySelector('.page'), list[Math.max(0, Math.min(index, list.length) - 1)]);
    if (index >= list.length) {
      const area = $('editorArea'), btn = area.querySelector('.add-page-btn');
      if (list.length) unit(list[list.length - 1]).after(outer);
      else btn ? area.insertBefore(outer, btn) : area.appendChild(outer);
    } else {
      unit(list[Math.max(0, index)]).before(outer);
    }
    certMintForPage(outer.querySelector('.page'));
    _refreshPageState();
    DOC.schedule();
    return outer.querySelector('.page');
  };

  window.pgxDuplicatePages = function (pageEls) {
    const targets = pageEls.filter(p => p && p.isConnected);
    if (!targets.length) return [];
    const made = [];
    targets.forEach((p, k) => {
      const src = unit(p);
      const oldUid = src.id.replace(/^pageOuter/, '');
      const uid = Date.now() + '_' + k + '_' + Math.floor(Math.random() * 9999);
      const copy = src.cloneNode(true);
      copy.querySelectorAll('[id]').forEach(n => {
        if (oldUid && n.id.endsWith(oldUid)) n.id = n.id.slice(0, n.id.length - oldUid.length) + uid;
        else n.id = n.id + '_' + uid;
      });
      copy.id = 'pageOuter' + uid;
      copy.querySelectorAll('[data-auth]').forEach(n => n.removeAttribute('data-auth'));
      copy.querySelectorAll('.selected,.img-selected').forEach(n => n.classList.remove('selected', 'img-selected'));
      S.pageCount++;
      src.after(copy);
      certMintForPage(copy.querySelector('.page'));
      made.push(copy.querySelector('.page'));
    });
    _refreshPageState();
    DOC.schedule();
    return made;
  };

  window.pgxMovePage = function (from, to) {
  if (!_scGate('pgxMovePage')) return;
    const list = pagesNow();
    if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return false;
    const moved = unit(list[from]);
    const rest = list.filter((_, i) => i !== from);
    if (to >= rest.length) unit(rest[rest.length - 1]).after(moved);
    else unit(rest[to]).before(moved);
    _refreshPageState();
    DOC.schedule();
    return true;
  };

  window.pgxDeletePagesExec = function (pageEls) {
  if (!_scGate('pgxDeletePagesExec')) return;
    const live = pagesNow();
    const targets = pageEls.filter(p => p && p.isConnected);
    if (!targets.length) return false;
    if (targets.length >= live.length) { toast('At least one page must remain', 'error'); return false; }
    targets.forEach(p => {
      certRevokeForPage(p);
      unit(p).remove();
      if (S.currentContextPage === p) S.currentContextPage = null;
    });
    S.pageCount = document.querySelectorAll('#editorArea .page').length;
    _refreshPageState();
    DOC.schedule();
    toast(targets.length === 1 ? 'Page deleted' : targets.length + ' pages deleted', 'info');
    return true;
  };

  /* ── layout helpers ───────────────────────────────────────────── */
  function geom() {
    const first = pagesNow()[0];
    if (first && first.offsetWidth) { PGX.pw = first.offsetWidth; PGX.ph = first.offsetHeight; }
    const narrow = window.innerWidth <= 600;
    let w = 148;
    if (narrow) {
      const gx = 10, avail = Math.min(window.innerWidth, 820) - 36 - 32 + 8;
      w = Math.max(78, Math.floor((avail - 2 * gx) / 3));
    }
    const m = $('pageNavMdl');
    m.style.setProperty('--pgx-w', w + 'px');
    m.style.setProperty('--pgx-th', (w * PGX.ph / PGX.pw).toFixed(1) + 'px');
    m.style.setProperty('--pgx-s', (w / PGX.pw).toFixed(5));
  }

  function fill(card) {
    const thumb = card.querySelector('.pgx-thumb');
    if (!thumb || thumb.dataset.f) return;
    thumb.dataset.f = '1';
    const page = card._page;
    if (!page || !page.isConnected) return;
    const c = page.cloneNode(true);
    c.removeAttribute('id'); c.removeAttribute('data-auth');
    c.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    c.querySelectorAll('[contenteditable]').forEach(n => n.removeAttribute('contenteditable'));
    c.querySelectorAll('script,iframe,video,audio').forEach(n => n.remove());
    const oc = page.querySelectorAll('canvas'), cc = c.querySelectorAll('canvas');
    oc.forEach((cv, i) => { try { if (cc[i]) cc[i].getContext('2d').drawImage(cv, 0, 0); } catch (e) {} });
    c.classList.add('pgx-clone');
    c.setAttribute('aria-hidden', 'true'); c.setAttribute('inert', '');
    const _pd = pgOf(page), _pw = _pd.w * PG_PX, _ph = _pd.h * PG_PX, _tw = parseFloat(getComputedStyle($('pageNavMdl')).getPropertyValue('--pgx-w')) || 148;
    c.style.width = _pw + 'px'; c.style.height = _ph + 'px';
    thumb.style.setProperty('--pgx-s', (_tw / _pw).toFixed(5)); thumb.style.setProperty('--pgx-th', (_tw * _ph / _pw).toFixed(1) + 'px');
    thumb.appendChild(c);
    thumb.classList.remove('loading');
  }

  function observe() {
    if (PGX.io) PGX.io.disconnect();
    if (!('IntersectionObserver' in window)) { cards().forEach(fill); return; }
    PGX.io = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) { fill(e.target); PGX.io.unobserve(e.target); }
    }), { root: $('pgxGrid'), rootMargin: '260px 0px' });
    cards().forEach(c => PGX.io.observe(c));
  }

  function mkCard(page, cur, i) {
    const c = document.createElement('div');
    c.className = 'pgx-card' + (i + 1 === cur ? ' current' : '');
    c.tabIndex = 0; c.setAttribute('role', 'button');
    c._page = page;
    c.innerHTML =
      '<div class="pgx-thumb loading"></div>' +
      '<span class="pgx-check material-symbols-outlined">check</span>' +
      '<span class="pgx-grip" title="Drag to reorder" aria-label="Drag to reorder"><svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="3" r="1.5"/><circle cx="9" cy="3" r="1.5"/><circle cx="3" cy="8" r="1.5"/><circle cx="9" cy="8" r="1.5"/><circle cx="3" cy="13" r="1.5"/><circle cx="9" cy="13" r="1.5"/></svg></span>' +
      '<button type="button" class="pgx-dup" title="Duplicate page" aria-label="Duplicate page"><span class="material-symbols-outlined">content_copy</span></button>' +
      '<button type="button" class="pgx-add pgx-add-l" title="Add page before" aria-label="Add page before"><span class="material-symbols-outlined">add</span></button>' +
      '<button type="button" class="pgx-add pgx-add-r" title="Add page after" aria-label="Add page after"><span class="material-symbols-outlined">add</span></button>' +
      '<div class="pgx-meta"><span class="pgx-num"></span><span class="pgx-snip"></span></div>';
    const pc = page.querySelector('.page-content');
    const txt = ((pc && pc.textContent) || '').replace(/\s+/g, ' ').trim();
    const sn = c.querySelector('.pgx-snip');
    sn.textContent = txt.slice(0, 40) || 'Blank';
    if (!txt) sn.classList.add('empty');
    return c;
  }

  function renumber() {
    cards().forEach((c, i) => {
      c.querySelector('.pgx-num').textContent = i + 1;
      c.setAttribute('aria-label', 'Page ' + (i + 1));
    });
  }

  function render(keepScroll) {
    const grid = $('pgxGrid');
    const prev = grid.scrollTop;
    geom();
    PGX.sel.clear();
    const list = pagesNow(), cur = getCurrentPageNum();
    grid.innerHTML = '';
    const frag = document.createDocumentFragment();
    list.forEach((p, i) => frag.appendChild(mkCard(p, cur, i)));
    grid.appendChild(frag);
    grid.classList.toggle('selmode', PGX.selMode);
    renumber();
    observe();
    $('pgxConfirm').hidden = true;
    updateActions();
    if (keepScroll) grid.scrollTop = prev;
  }

  function updateActions() {
    const list = cards(), total = list.length, n = PGX.sel.size;
    $('pgxTotal').textContent = total + (total === 1 ? ' page' : ' pages');
    $('pgxGoto').max = total;
    $('pgxActions').classList.toggle('on', PGX.selMode);
    $('pgxSelBtn').classList.toggle('on', PGX.selMode);
    $('pgxSelLabel').textContent = PGX.selMode ? 'Cancel' : 'Select';
    $('pgxAllBtn').textContent = n && n === total ? 'None' : 'All';
    $('pgxDelBtn').disabled = n === 0;
    $('pgxDupBtn').disabled = n === 0;
    $('pgxDelCount').textContent = n ? ' (' + n + ')' : '';
    const one = n === 1 ? list.indexOf([...PGX.sel][0]) : -1;
    $('pgxMvL').disabled = !(one > 0);
    $('pgxMvR').disabled = !(one >= 0 && one < total - 1);
  }

  /* ── open / close ─────────────────────────────────────────────── */
  window.openPageNavigator = function () {
    PGX.selMode = false;
    openMdl('pageNavMdl');
    render(false);
    $('pgxGoto').value = '';
    requestAnimationFrame(() => {
      const cur = $('pgxGrid').querySelector('.pgx-card.current');
      if (cur) cur.scrollIntoView({ block: 'center' });
    });
  };
  window.closePageNavigator = function () {
    endDrag();
    closeMdl('pageNavMdl');
    PGX.selMode = false; PGX.sel.clear();
  };

  /* ── navigation / selection ───────────────────────────────────── */
  function go(card) {
    const pg = card && card._page;
    window.closePageNavigator();
    if (pg && pg.isConnected) setTimeout(() => pg.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }
  window.pgxGoto = function () {
    const list = cards(); if (!list.length) return;
    const n = Math.max(1, Math.min(list.length, parseInt($('pgxGoto').value, 10) || 1));
    go(list[n - 1]);
  };
  function toggleSel(card) {
    if (PGX.sel.has(card)) { PGX.sel.delete(card); card.classList.remove('sel'); }
    else { PGX.sel.add(card); card.classList.add('sel'); }
    $('pgxConfirm').hidden = true;
    updateActions();
  }
  window.pgxToggleSelect = function () {
    PGX.selMode = !PGX.selMode;
    PGX.sel.clear();
    cards().forEach(c => c.classList.remove('sel'));
    $('pgxGrid').classList.toggle('selmode', PGX.selMode);
    $('pgxConfirm').hidden = true;
    updateActions();
  };
  window.pgxSelectAll = function () {
    const list = cards();
    const all = PGX.sel.size === list.length;
    PGX.sel.clear();
    list.forEach(c => { if (!all) PGX.sel.add(c); c.classList.toggle('sel', !all); });
    $('pgxConfirm').hidden = true;
    updateActions();
  };
  function activate(card) { PGX.selMode ? toggleSel(card) : go(card); }

  /* ── add / delete ─────────────────────────────────────────────── */
  function insertAt(index) {
    if (!lock()) return;
    const pg = window.pgxAddPageAt(index);
    if (!pg) return;
    render(true);
    const nc = cards()[index];
    if (nc) {
      nc.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
      nc.classList.add('flash');
      setTimeout(() => nc.classList.remove('flash'), 1300);
    }
    toast('Page added at position ' + (index + 1), 'success');
  }
  function dupCards(cs) {
    if (!lock()) return;
    const list = cards();
    const idxs = cs.map(c => list.indexOf(c)).filter(i => i >= 0).sort((a, b) => a - b);
    const made = window.pgxDuplicatePages(idxs.map(i => list[i]._page));
    if (!made || !made.length) return;
    PGX.selMode = false;
    render(true);
    const now = cards();
    const firstNew = idxs[0] + 1;
    const nc = now[firstNew];
    if (nc) {
      nc.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
      made.forEach(pg => { const c = now.find(x => x._page === pg); if (c) { c.classList.add('flash'); setTimeout(() => c.classList.remove('flash'), 1300); } });
    }
    toast(made.length === 1 ? 'Page duplicated' : made.length + ' pages duplicated', 'success');
  }
  window.pgxDuplicateSelected = function () { if (PGX.sel.size) dupCards([...PGX.sel]); };
  window.pgxAddEnd = function () { insertAt(cards().length); };

  window.pgxAskDelete = function () {
    const list = cards(), n = PGX.sel.size;
    if (!n) return;
    if (n >= list.length) { toast('At least one page must remain', 'error'); return; }
    const nums = list.map((c, i) => PGX.sel.has(c) ? i + 1 : 0).filter(Boolean);
    const shown = nums.slice(0, 8).join(', ') + (nums.length > 8 ? '…' : '');
    $('pgxConfirmTxt').textContent = 'Delete ' + (n === 1 ? 'page ' : n + ' pages (') + shown + (n === 1 ? '' : ')') + '? This can’t be undone.';
    $('pgxConfirm').hidden = false;
  };
  window.pgxConfirmDelete = function (yes) {
    $('pgxConfirm').hidden = true;
    if (!yes || !lock()) return;
    const ok = window.pgxDeletePagesExec([...PGX.sel].map(c => c._page));
    if (ok) { PGX.selMode = false; render(true); }
  };

  /* ── reorder ──────────────────────────────────────────────────── */
  function flip(fn) {
    const list = cards();
    const before = new Map(list.map(c => [c, c.getBoundingClientRect()]));
    fn();
    if (reduced()) return;
    list.forEach(c => {
      const a = before.get(c), b = c.getBoundingClientRect();
      const dx = a.left - b.left, dy = a.top - b.top;
      if (!dx && !dy) return;
      c.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], { duration: 190, easing: 'cubic-bezier(.2,.8,.2,1)' });
    });
  }
  function moveDom(i, j) {
    const grid = $('pgxGrid'), list = cards(), c = list[i];
    list.splice(i, 1);
    if (j >= list.length) grid.appendChild(c); else grid.insertBefore(c, list[j]);
  }
  function step(card, dir) {
    const list = cards(), i = list.indexOf(card), j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    if (!window.pgxMovePage(i, j)) { render(true); return; }
    flip(() => moveDom(i, j));
    renumber(); updateActions();
    card.scrollIntoView({ block: 'nearest' });
  }
  window.pgxStep = function (dir) {
    if (PGX.sel.size !== 1) return;
    step([...PGX.sel][0], dir);
  };

  function moveGhost() {
    const d = PGX.drag; if (!d) return;
    d.ghost.style.transform = 'translate3d(' + (d.x - d.dx) + 'px,' + (d.y - d.dy) + 'px,0) rotate(2deg) scale(1.05)';
  }
  // Pick the card under the pointer from LAYOUT positions (offsetLeft/Top ignore
  // the in-flight FLIP transforms), so the target never flickers mid-animation.
  function slotAt(px, py) {
    const g = $('pgxGrid'), r = g.getBoundingClientRect();
    const x = px - r.left + g.scrollLeft, y = py - r.top + g.scrollTop;
    const inside = c => x >= c.offsetLeft && x <= c.offsetLeft + c.offsetWidth && y >= c.offsetTop && y <= c.offsetTop + c.offsetHeight;
    const d = PGX.drag;
    if (inside(d.card)) return null;
    let best = null, bd = 1e9;
    for (const c of cards()) {
      if (c === d.card) continue;
      if (inside(c)) return c;
      const dist = Math.hypot(x - (c.offsetLeft + c.offsetWidth / 2), y - (c.offsetTop + c.offsetHeight / 2));
      if (dist < bd) { bd = dist; best = c; }
    }
    return best && bd < best.offsetWidth * 0.9 ? best : null;
  }
  function hover() {
    const d = PGX.drag; if (!d) return;
    const t = slotAt(d.x, d.y);
    if (!t) return;
    const list = cards(), si = list.indexOf(d.card), ti = list.indexOf(t);
    if (si < 0 || ti < 0 || si === ti) return;
    flip(() => { si < ti ? t.after(d.card) : t.before(d.card); });
  }
  function tick() {
    const d = PGX.drag; if (!d) return;
    const g = $('pgxGrid'), r = g.getBoundingClientRect(), m = 60;
    let v = 0;
    if (d.y < r.top + m) v = -Math.ceil((r.top + m - d.y) / 4);
    else if (d.y > r.bottom - m) v = Math.ceil((d.y - (r.bottom - m)) / 4);
    if (v) { g.scrollTop += Math.max(-16, Math.min(16, v)); hover(); }
    d.raf = requestAnimationFrame(tick);
  }
  function startDrag() {
    const p = PGX.press;
    if (!p || PGX.drag) return;
    clearTimeout(p.t);
    const card = p.card;
    fill(card);
    const thumb = card.querySelector('.pgx-thumb'), r = thumb.getBoundingClientRect();
    const ghost = thumb.cloneNode(true);
    ghost.className = 'pgx-ghost';
    ghost.style.width = r.width + 'px'; ghost.style.height = r.height + 'px';
    ghost.style.setProperty('--pgx-s', getComputedStyle($('pageNavMdl')).getPropertyValue('--pgx-s'));
    document.body.appendChild(ghost);
    PGX.drag = { card, ghost, from: cards().indexOf(card), dx: p.x - r.left, dy: p.y - r.top, x: p.x, y: p.y, raf: 0, pid: p.id };
    try { $('pgxGrid').setPointerCapture(p.id); } catch (e) {}
    card.classList.add('dragging');
    $('pgxGrid').classList.add('dragging');
    document.body.classList.add('pgx-no-select');
    moveGhost();
    if (navigator.vibrate) { try { navigator.vibrate(10); } catch (e) {} }
    tick();
  }
  function endDrag() {
    if (PGX.press) { clearTimeout(PGX.press.t); PGX.press = null; }
    const d = PGX.drag;
    if (!d) return;
    PGX.drag = null;
    cancelAnimationFrame(d.raf);
    try { $('pgxGrid').releasePointerCapture(d.pid); } catch (e) {}
    document.body.classList.remove('pgx-no-select');
    $('pgxGrid').classList.remove('dragging');
    PGX.lastDrag = performance.now();
    const to = cards().indexOf(d.card);
    const finish = () => { d.ghost.remove(); d.card.classList.remove('dragging'); };
    if (to !== d.from) {
      if (!window.pgxMovePage(d.from, to)) { finish(); render(true); return; }
      renumber(); updateActions();
    }
    // settle the ghost into its slot instead of vanishing
    const tr = d.card.querySelector('.pgx-thumb').getBoundingClientRect();
    if (reduced() || !d.ghost.animate) { finish(); return; }
    const a = d.ghost.animate(
      [{ transform: d.ghost.style.transform }, { transform: 'translate3d(' + tr.left + 'px,' + tr.top + 'px,0) rotate(0deg) scale(1)' }],
      { duration: 170, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
    a.onfinish = finish; a.oncancel = finish;
    setTimeout(finish, 400);
  }

  function init() {
    const grid = $('pgxGrid'), modal = $('pageNavMdl');
    if (!grid || !modal) return;

    grid.addEventListener('pointerdown', e => {
      const card = e.target.closest('.pgx-card');
      if (!card || e.target.closest('.pgx-add') || e.target.closest('.pgx-dup')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const press = { card, x: e.clientX, y: e.clientY, id: e.pointerId, type: e.pointerType, t: 0 };
      PGX.press = press;
      if (e.target.closest('.pgx-grip')) { startDrag(); e.preventDefault(); }
      else if (e.pointerType !== 'mouse') press.t = setTimeout(() => { if (PGX.press === press) startDrag(); }, 380);
    });
    window.addEventListener('pointermove', e => {
      if (PGX.drag) { PGX.drag.x = e.clientX; PGX.drag.y = e.clientY; moveGhost(); hover(); return; }
      const p = PGX.press;
      if (!p || e.pointerId !== p.id) return;
      const dist = Math.hypot(e.clientX - p.x, e.clientY - p.y);
      if (p.type === 'mouse') { if (dist > 5) startDrag(); }
      else if (dist > 9) { clearTimeout(p.t); PGX.press = null; }
    }, { passive: true });
    ['pointerup', 'pointercancel'].forEach(ev => window.addEventListener(ev, () => {
      if (PGX.drag) endDrag(); else if (PGX.press) { clearTimeout(PGX.press.t); PGX.press = null; }
    }));
    grid.addEventListener('touchmove', e => { if (PGX.drag) e.preventDefault(); }, { passive: false });

    grid.addEventListener('click', e => {
      if (performance.now() - PGX.lastDrag < 350 || performance.now() < (PGX.quiet || 0)) return;
      const card = e.target.closest('.pgx-card');
      if (!card) return;
      const add = e.target.closest('.pgx-add');
      if (add) {
        e.stopPropagation();
        const i = cards().indexOf(card);
        insertAt(add.classList.contains('pgx-add-l') ? i : i + 1);
        return;
      }
      const dup = e.target.closest('.pgx-dup');
      if (dup) { e.stopPropagation(); dupCards([card]); return; }
      if (e.target.closest('.pgx-grip')) return;
      activate(card);
    });
    grid.addEventListener('keydown', e => {
      const card = e.target;
      if (!card.classList || !card.classList.contains('pgx-card')) return;
      const list = cards(), i = list.indexOf(card);
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(card); return; }
      const cols = Math.max(1, list.filter(c => c.offsetTop === list[0].offsetTop).length);
      const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
      if (!d) return;
      e.preventDefault();
      if (e.altKey && Math.abs(d) === 1) { step(card, d); card.focus({ preventScroll: true }); }
      else if (list[i + d]) list[i + d].focus();
    });

    // tap the dimmed area (or the strip beside a top-docked sheet) to close
    let md = false;
    modal.addEventListener('mousedown', e => { md = e.target === modal; });
    modal.addEventListener('click', e => { if (e.target === modal && md) window.closePageNavigator(); md = false; });

    window.addEventListener('resize', () => { if (modal.classList.contains('open')) geom(); });

    const ind = $('pageIndicator');
    if (ind) ind.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); window.openPageNavigator(); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
