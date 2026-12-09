
/* ═══════════════════════════════════════════════════════════════════
   v90 — small-screen sheets
   1) The little handle ("tab") on every bottom sheet is now a button:
      tapping it sends the sheet off the bottom and drops it back in from
      the top of the screen (tap the handle again to send it back down).
   2) Sheets that used to just vanish now fade down (or up, when docked
      to the top) as they close.
   The choice is sticky: once a sheet has been moved to the top, every sheet
   opens there (below the toolbar and any banner) until a handle is tapped
   again to send them back to the bottom.
═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  if (window.__scSheetDock) return;
  window.__scSheetDock = true;

  const reduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const narrow = n => window.innerWidth <= n;

  const DOCK_SEL = '.mbox, .ctx-popup.bottom-sheet, #tableCtxMenu.bottom-sheet, #insertDropdown.bottom-sheet, #formatBlockDropdown.bottom-sheet, .hrnav-panel';
  const WATCH_SEL = '.modal, .ctx-popup, #tableCtxMenu, #insertDropdown, #formatBlockDropdown, #hrNavMenu, #imgNavMenu, #tableNavMenu, #linkNavMenu';
  const OPTS = { attributes: true, attributeFilter: ['class', 'style'], attributeOldValue: true };

  const PREF_KEY = 'sc-sheet-dock';
  const prefTop = () => { try { return localStorage.getItem(PREF_KEY) === 'top'; } catch (e) { return !!window.__scSheetDockTop; } };
  const setPref = top => { window.__scSheetDockTop = top; document.documentElement.classList.toggle('sc-sheets-top', top); try { localStorage.setItem(PREF_KEY, top ? 'top' : 'bottom'); } catch (e) {} };

  // Bottom edge of the toolbar + any visible banner = where a top sheet starts.
  function updateOffset() {
    let b = 0;
    document.querySelectorAll('.toolbar, #snippetToolbar, #collabBanner').forEach(n => {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      const r = n.getBoundingClientRect();
      if (r.height < 2 || r.bottom <= 0 || r.top > window.innerHeight * 0.4) return;
      b = Math.max(b, r.bottom);
    });
    document.documentElement.style.setProperty('--sheet-top-offset', Math.ceil(b) + 'px');
  }
  window.addEventListener('resize', updateOffset);

  const kindOf = el => el.classList.contains('mbox') ? 'mbox' : el.classList.contains('hrnav-panel') ? 'nav' : 'sheet';
  const hostOf = (el, kind) => kind === 'mbox' ? el.closest('.modal') : kind === 'nav' ? el.parentElement : null;
  const norm = s => ' ' + (s || '').replace(/\s+/g, ' ').trim() + ' ';

  /* ── dock / undock ─────────────────────────────────────────────── */
  function toggleDock(el, kind) {
    const host = hostOf(el, kind);
    const toTop = !el.classList.contains('sheet-top');
    setPref(toTop);
    updateOffset();
    const apply = () => {
      el.classList.toggle('sheet-top', toTop);
      el.classList.add('sheet-moved');
      if (host) host.classList.toggle('sheet-top-host', toTop);
      if (host && kind === 'mbox') OBS.observe(host, OPTS);
      OBS.observe(el, OPTS);
    };
    if (kind === 'nav') el.style.animation = 'none';
    if (reduced()) { apply(); return; }

    el._scDocking = true;
    // 1) sink out of the current edge
    const out = el.animate(
      [{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(' + (toTop ? 44 : -44) + 'px)', opacity: 0 }],
      { duration: 150, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }
    );
    out.onfinish = () => {
      apply();
      // 2) drop in from the new edge (top → falls down, bottom → rises up)
      // top: slides down out from under the toolbar/banner (clipped at that line); bottom: rises up
      const H = el.getBoundingClientRect().height;
      const inn = el.animate(
        toTop
          ? [{ transform: 'translateY(' + (-H) + 'px)', clipPath: 'inset(' + H + 'px -40px -40px -40px)' }, { transform: 'translateY(0)', clipPath: 'inset(0px -40px -40px -40px)' }]
          : [{ transform: 'translateY(70%)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }],
        { duration: toTop ? 340 : 300, easing: 'cubic-bezier(.22,1,.36,1)' }
      );
      out.cancel();
      const done = () => { el._scDocking = false; };
      inn.onfinish = done; inn.oncancel = done;
    };
    out.oncancel = () => { el._scDocking = false; };
  }

  document.addEventListener('click', function (e) {
    const t = e.target;
    if (!(t instanceof Element)) return;
    const el = t.closest(DOCK_SEL);
    if (!el || el._scDocking) return;
    const kind = kindOf(el);
    if (kind === 'mbox') { if (!narrow(600) || !el.closest('.modal.open')) return; }
    else if (!narrow(768)) return;
    if (el.classList.contains('peek-mode')) return;
    if (t !== el && t.closest('button, a, input, select, textarea, label, [onclick]')) return;

    const r = el.getBoundingClientRect();
    const docked = el.classList.contains('sheet-top');
    const zone = kind === 'mbox' ? 30 : kind === 'nav' ? 22 : 20;
    const d = docked ? r.bottom - e.clientY : e.clientY - r.top;
    if (d < 0 || d > zone) return;
    if (Math.abs(e.clientX - (r.left + r.width / 2)) > 44) return;
    if (kind === 'mbox' && !docked && el.scrollTop > 6) return;

    e.preventDefault(); e.stopPropagation();
    toggleDock(el, kind);
  }, true);

  /* ── reset dock state whenever a sheet closes ──────────────────── */
  function cleanupDock(el, kind) {
    if (kind === 'nav') {
      const p = el.querySelector('.hrnav-panel');
      if (p && (p.classList.contains('sheet-top') || p.classList.contains('sheet-moved'))) p.classList.remove('sheet-top', 'sheet-moved');
      if (el.classList.contains('sheet-top-host')) el.classList.remove('sheet-top-host');
      return;
    }
    if (el.classList.contains('sheet-top') || el.classList.contains('sheet-moved')) el.classList.remove('sheet-top', 'sheet-moved');
  }
  window.scUndockIn = function (modal) {
    if (modal && modal.classList.contains('open') && prefTop()) return;
    const mb = modal && modal.querySelector('.mbox');
    if (mb && (mb.classList.contains('sheet-top') || mb.classList.contains('sheet-moved'))) mb.classList.remove('sheet-top', 'sheet-moved');
    if (modal && modal.classList.contains('sheet-top-host')) modal.classList.remove('sheet-top-host');
  };

  function sheetKind(el) {
    if (el.classList.contains('ctx-popup')) return 'popup';
    if (el.id === 'tableCtxMenu' || el.id === 'insertDropdown' || el.id === 'formatBlockDropdown') return 'inline';
    if (/^(hr|img|table|link)NavMenu$/.test(el.id)) return 'nav';
    return null;
  }
  function isShown(kind, cls, sty) {
    const c = norm(cls);
    if (kind === 'popup') return c.includes(' open ') && c.includes(' bottom-sheet ');
    if (kind === 'inline') return c.includes(' bottom-sheet ') && !/display\s*:\s*none/.test(sty || '');
    return /display\s*:\s*(flex|block)/.test(sty || '');
  }

  /* ── fade-down exit: animate a ghost of the sheet that just hid ── */
  function ghostOut(el, kind, oldCls, oldSty) {
    if (reduced()) return;
    const g = el.cloneNode(true);
    g.setAttribute('class', oldCls + ' sheet-ghost');
    g.setAttribute('style', oldSty || '');
    if (kind === 'inline') g.style.display = 'block';
    if (kind === 'nav') g.style.display = 'flex';
    g.setAttribute('aria-hidden', 'true');
    g.querySelectorAll('[autofocus]').forEach(n => n.removeAttribute('autofocus'));
    document.body.appendChild(g);

    const up = norm(oldCls).includes(' sheet-top ');
    const dy = up ? -42 : 42;
    const opt = { duration: 220, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' };
    let main;
    if (kind === 'nav') {
      const p = g.querySelector('.hrnav-panel');
      if (p) p.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(' + dy + 'px)' }], opt);
      main = g.animate([{ opacity: 1 }, { opacity: 0 }], opt);
    } else {
      main = up
        ? g.animate([{ transform: 'translateY(0)', clipPath: 'inset(0 -40px -40px -40px)' }, { transform: 'translateY(-100%)', clipPath: 'inset(100% -40px -40px -40px)' }], opt)
        : g.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(' + dy + 'px)', opacity: 0 }], opt);
    }
    const kill = () => g.remove();
    main.onfinish = kill;
    setTimeout(kill, 500);
  }

  function handle(el, s) {
    const curCls = el.getAttribute('class') || '', curSty = el.getAttribute('style') || '';
    if (el.classList.contains('modal')) {
      if (!el.classList.contains('open')) { window.scUndockIn(el); return; }
      const mb = el.querySelector('.mbox');
      if (mb && narrow(600) && prefTop() && !mb.classList.contains('sheet-top')) {
        updateOffset();
        mb.classList.add('sheet-top', 'sheet-moved');
        el.classList.add('sheet-top-host');
      }
      return;
    }
    const kind = sheetKind(el);
    if (!kind) return;
    const oldCls = s.oldClass === null ? curCls : s.oldClass;
    const oldSty = s.oldStyle === null ? curSty : s.oldStyle;
    const was = isShown(kind, oldCls, oldSty), now = isShown(kind, curCls, curSty);
    if (was && !now) ghostOut(el, kind, oldCls, oldSty);
    const peek = el.classList.contains('peek-mode');
    if (!now || peek) cleanupDock(el, kind);
    // sticky preference: sheets that show up (or come back from peek) open at the top
    if (now && !peek && prefTop() && !el._scDocking && (kind !== 'nav' || narrow(768))) {
      const tgt = kind === 'nav' ? el.querySelector('.hrnav-panel') : el;
      if (tgt && !tgt.classList.contains('sheet-top')) {
        updateOffset();
        if (kind === 'nav') {
          tgt.classList.add('sheet-top');
          el.classList.add('sheet-top-host');
          tgt.style.animation = 'sheetSlideDown .28s cubic-bezier(.22,1,.36,1)';
        } else tgt.classList.add('sheet-top');
      }
    }
  }

  const OBS = new MutationObserver(records => {
    const seen = new Map();
    for (const r of records) {
      let s = seen.get(r.target);
      if (!s) { s = { oldClass: null, oldStyle: null }; seen.set(r.target, s); }
      if (r.attributeName === 'class' && s.oldClass === null) s.oldClass = r.oldValue || '';
      if (r.attributeName === 'style' && s.oldStyle === null) s.oldStyle = r.oldValue || '';
    }
    seen.forEach((s, el) => handle(el, s));
  });

  function start() {
    updateOffset();
    document.documentElement.classList.toggle('sc-sheets-top', prefTop()); document.querySelectorAll(WATCH_SEL).forEach(el => OBS.observe(el, OPTS)); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

