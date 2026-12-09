
/* ═══════════════════════════════════════════════════════
   MARGIN BARRIER  (Allow Margin Override / Show Margin Border)
   - .page-content is exactly the area inside the page margins, so the
     "Content exceeds page" alert now follows the bottom margin.
   - Override OFF: edits that push content into a margin are undone;
     floating elements (images, fields, shapes) snap back inside.
═══════════════════════════════════════════════════════ */
const MG = { allowOverride: true, showBorder: false, loading: false, busy: false,
             lastSel: null, lastToast: 0, guideRaf: 0, guideTimer: 0 };

const mgPcOf = n => { if (!n) return null; const el = n.nodeType === 1 ? n : n.parentElement;
  return el && el.closest ? el.closest('#editorArea .page-content') : null; };
const mgOverflow = pc => Math.max(0, pc.scrollHeight - pc.clientHeight, pc.scrollWidth - pc.clientWidth);
const mgNodeLen = n => n.nodeType === 3 ? n.length : n.childNodes.length;

function mgCandidates(pc) {
  const set = new Set(pc.children);
  pc.querySelectorAll('img,svg,canvas,video,iframe,table,hr,[data-shape-type],.fw-field,[style*="position"],[style*="transform"]')
    .forEach(e => set.add(e));
  return [...set];
}

function mgLocalRect(el, pr, z) {
  const r = el.getBoundingClientRect();
  return { l:(r.left-pr.left)/z, t:(r.top-pr.top)/z, r:(r.right-pr.left)/z, b:(r.bottom-pr.top)/z };
}

/* Snap floating / oversized elements fully inside the page-content box. */
function mgClampPc(pc) {
  const W = pc.clientWidth, H = pc.clientHeight;
  if (!W || !H) return;
  const pr = pc.getBoundingClientRect();
  const z = pc.offsetWidth ? pr.width / pc.offsetWidth : 1;
  if (!z) return;
  mgCandidates(pc).forEach(el => {
    if (!el.isConnected) return;
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return;
    const media = /^(img|svg|canvas|video|iframe)$/i.test(el.tagName);
    const abs = cs.position === 'absolute' && el.offsetParent === pc;
    const rel = cs.position === 'relative' && (el.style.left || el.style.top);
    const movable = abs || rel;
    let rc = mgLocalRect(el, pr, z), w = rc.r - rc.l, h = rc.b - rc.t;

    if ((w > W + 0.5 || h > H + 0.5) && (media || movable)) {       // too big → shrink to fit
      const k = Math.min(W / w, H / h);
      el.style.width = ((el.offsetWidth || w) * k) + 'px';
      if (media || (el.style.height && el.style.height !== 'auto')) el.style.height = ((el.offsetHeight || h) * k) + 'px';
      rc = mgLocalRect(el, pr, z);
    }
    if (movable) {                                                   // floating → move inside
      let dx = 0, dy = 0;
      if (rc.l < -0.5) dx = -rc.l; else if (rc.r > W + 0.5) dx = W - rc.r;
      if (rc.t < -0.5) dy = -rc.t; else if (rc.b > H + 0.5) dy = H - rc.b;
      if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
        const pl = parseFloat(el.style.left), pt = parseFloat(el.style.top);
        const L = (/px$/.test(el.style.left) && isFinite(pl)) ? pl : el.offsetLeft;
        const T = (/px$/.test(el.style.top)  && isFinite(pt)) ? pt : el.offsetTop;
        el.style.right = 'auto'; el.style.bottom = 'auto';
        el.style.left = (L + dx) + 'px'; el.style.top = (T + dy) + 'px';
      }
    } else if (cs.position === 'static' && (rc.r > W + 1 || rc.l < -1)) {   // in-flow, too wide
      if (rc.l < -1 && parseFloat(cs.marginLeft) < 0) el.style.marginLeft = '0';
      el.style.maxWidth = '100%';
      rc = mgLocalRect(el, pr, z);
      if (rc.r > W + 1 && el.tagName === 'TABLE') { el.style.width = '100%'; el.style.tableLayout = 'fixed'; }
    }
  });
}

/* Undo a batch of MutationRecords (newest first). */
function mgRevert(records) {
  for (let i = records.length - 1; i >= 0; i--) {
    const r = records[i], t = r.target;
    try {
      if (r.type === 'characterData') { if (r.oldValue != null) t.data = r.oldValue; }
      else if (r.type === 'attributes') {
        if (r.oldValue === null) t.removeAttribute(r.attributeName); else t.setAttribute(r.attributeName, r.oldValue);
      } else if (r.type === 'childList') {
        r.addedNodes.forEach(n => { if (n.parentNode === t) t.removeChild(n); });
        if (r.removedNodes.length) {
          let ref = null;
          if (r.nextSibling && r.nextSibling.parentNode === t) ref = r.nextSibling;
          else if (r.previousSibling && r.previousSibling.parentNode === t) ref = r.previousSibling.nextSibling;
          r.removedNodes.forEach(n => t.insertBefore(n, ref));
        }
      }
    } catch (e) {}
  }
}

function mgRestoreSel(fallbackPc) {
  const sel = window.getSelection(); if (!sel) return;
  if (sel.rangeCount && !mgPcOf(sel.anchorNode)) return;      // selection isn't in a page (e.g. image drag)
  const s = MG.lastSel;
  try {
    if (s && s.an.isConnected && s.fn.isConnected) {
      sel.setBaseAndExtent(s.an, Math.min(s.ao, mgNodeLen(s.an)), s.fn, Math.min(s.fo, mgNodeLen(s.fn)));
      return;
    }
  } catch (e) {}
  if (fallbackPc) { const r = document.createRange(); r.selectNodeContents(fallbackPc); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); }
}

function mgToast() {
  const now = Date.now(); if (now - MG.lastToast < 1500) return; MG.lastToast = now;
  if (typeof showToast === 'function') showToast('Blocked — that would go past the page margin', 'error');
}

function mgEnforce(touched, mine) {
  MG.busy = true;
  try {
    // A single childList record that both removes and adds on the page itself = a programmatic reload, not an edit.
    const bulk = mine.some(r => r.type === 'childList' && r.target.classList && r.target.classList.contains('page-content') && r.removedNodes.length && r.addedNodes.length);
    if (bulk) { touched.forEach(pc => { mgClampPc(pc); }); mgObs.takeRecords(); touched.forEach(pc => pc._mgLast = mgOverflow(pc)); return; }

    touched.forEach(mgClampPc);
    const own = mgObs.takeRecords();
    let bad = false;
    touched.forEach(pc => { const o = mgOverflow(pc); if (o > 1 && o > (pc._mgLast || 0) + 0.5) bad = true; });
    if (bad) {
      mgRevert(mine.concat(own));
      mgObs.takeRecords();
      mgRestoreSel([...touched][0]);
      mgToast();
    }
    touched.forEach(pc => { pc._mgLast = mgOverflow(pc); });
  } catch (e) { console.warn('margin barrier', e); }
  finally { MG.busy = false; }
}

/* Snap everything inside + record current overflow as the baseline. */
function mgSnapAll(announce) {
  MG.busy = true;
  let leftover = false;
  try {
    document.querySelectorAll('#editorArea .page-content').forEach(pc => {
      if (!MG.allowOverride) mgClampPc(pc);
      pc._mgLast = mgOverflow(pc);
      if (pc._mgLast > 1) leftover = true;
    });
    mgObs.takeRecords();
  } finally { MG.busy = false; }
  if (announce && leftover && typeof showToast === 'function')
    showToast('Some text already sits in a margin. It stays, but nothing more can be added there.', 'info');
}

const mgObs = new MutationObserver(recs => {
  if (MG.busy) return;
  let relevant = false; const touched = new Set(), mine = [];
  for (const r of recs) {
    if (r.target.nodeType === 1 && r.target.closest && r.target.closest('.margin-guide')) continue;
    const pc = mgPcOf(r.target);
    if (pc) { touched.add(pc); mine.push(r); }
    relevant = true;
  }
  if (!relevant) return;
  if (!MG.allowOverride && !MG.loading && touched.size) mgEnforce(touched, mine);
  if (MG.showBorder) mgScheduleGuides();
});

document.addEventListener('selectionchange', () => {
  if (MG.busy) return;
  const s = window.getSelection();
  if (!s || !s.rangeCount || !mgPcOf(s.anchorNode)) return;
  MG.lastSel = { an: s.anchorNode, ao: s.anchorOffset, fn: s.focusNode, fo: s.focusOffset };
});

/* ── Margin border guide ───────────────────────────── */
function mgScanPc(pc) {
  const side = { t:false, b:false, l:false, r:false };
  const W = pc.clientWidth, H = pc.clientHeight; if (!W || !H) return side;
  if (pc.scrollHeight > H + 1) side.b = true;
  if (pc.scrollWidth  > W + 1) side.r = true;
  const pr = pc.getBoundingClientRect(), z = pc.offsetWidth ? pr.width / pc.offsetWidth : 1;
  mgCandidates(pc).forEach(el => {
    if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return;
    const rc = mgLocalRect(el, pr, z);
    if (rc.r - rc.l <= 0 && rc.b - rc.t <= 0) return;
    if (rc.l < -1) side.l = true;  if (rc.t < -1) side.t = true;
    if (rc.r > W + 1) side.r = true; if (rc.b > H + 1) side.b = true;
  });
  return side;
}

function mgUpdateGuides() {
  if (!MG.showBorder) { document.querySelectorAll('#editorArea .margin-guide').forEach(g => g.remove()); return; }
  document.querySelectorAll('#editorArea .page').forEach(page => {
    const pc = page.querySelector('.page-content'); if (!pc) return;
    let g = page.querySelector(':scope > .margin-guide');
    if (!g) {
      g = document.createElement('div'); g.className = 'margin-guide';
      g.setAttribute('data-html2canvas-ignore', 'true'); g.setAttribute('contenteditable', 'false');
      g.innerHTML = '<div class="mg-side mg-t"></div><div class="mg-side mg-b"></div><div class="mg-side mg-l"></div><div class="mg-side mg-r"></div>';
      page.appendChild(g);
    }
    const top = pc.offsetTop, left = pc.offsetLeft, cw = pc.offsetWidth, ch = pc.offsetHeight;
    const right = Math.max(0, page.clientWidth - left - cw), bottom = Math.max(0, page.clientHeight - top - ch);
    const ov = mgScanPc(pc);
    const put = (cls, css, over) => { const e = g.querySelector('.' + cls); e.style.cssText = css; e.classList.toggle('over', !!over); };
    put('mg-t', `top:0;left:0;right:0;height:${top}px;`, ov.t);
    put('mg-b', `bottom:0;left:0;right:0;height:${bottom}px;`, ov.b);
    put('mg-l', `left:0;top:${top}px;height:${ch}px;width:${left}px;`, ov.l);
    put('mg-r', `right:0;top:${top}px;height:${ch}px;width:${right}px;`, ov.r);
  });
}
function mgScheduleGuides() {
  if (!MG.showBorder || MG.guideRaf) return;
  MG.guideRaf = requestAnimationFrame(() => { MG.guideRaf = 0; mgUpdateGuides(); });
}

/* ── Toggles ───────────────────────────────────────── */
function mgSetOverride(on, silent) {
  MG.allowOverride = !!on;
  const cb = document.getElementById('allowMarginOverride'); if (cb) cb.checked = MG.allowOverride;
  mgSnapAll(!MG.allowOverride && !silent);
  mgScheduleGuides();
  if (!silent && typeof scheduleAutoSave === 'function') scheduleAutoSave();
}
function mgSetBorder(on) {
  MG.showBorder = !!on;
  clearInterval(MG.guideTimer);
  if (MG.showBorder) MG.guideTimer = setInterval(mgUpdateGuides, 500);
  mgUpdateGuides();
}

/* ── Hooks into existing code ──────────────────────── */
(function () {
  function mgAfterMargins() { if (!MG.loading) mgSnapAll(); mgScheduleGuides(); }
  window.mgAfterMargins = mgAfterMargins;

  mgObs.observe(document.getElementById('editorArea'), {
    subtree: true, childList: true, attributes: true, attributeOldValue: true,
    characterData: true, characterDataOldValue: true
  });
  _mgReady = true;
  mgSnapAll();
})();
