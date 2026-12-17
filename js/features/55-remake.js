'use strict';
/* ═══════════════════════════════════════════════════════════════════
   REMAKE  (#remakel / #remaked)
   Upload a picture of a document -> get an editable .scd rebuilt
   1:1: text (OCR) in the matching bundled font / size / weight /
   style / colour, tables (grid + merged cells + fills), horizontal
   rules, underlines, photos & illustrations (cropped pixel-exact),
   coloured panels, and maths (detected and kept pixel-exact, or
   typeset with KaTeX when a LaTeX recogniser is supplied).
   Everything runs on-device; the OCR engine is vendored in vendor/ocr.
═══════════════════════════════════════════════════════════════════ */
(function (root) {

const CM_PX = 37.7953, A4_W_CM = 21, A4_H_CM = 29.7;

/* Bundled families (vendor/fonts/fonts.css) the matcher may choose from. */
const FONT_CANDIDATES = [
  'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Poppins', 'Noto Sans', 'Raleway', 'Nunito', 'DM Sans', 'Barlow',
  'Karla', 'Rubik', 'Ubuntu', 'Manrope', 'Figtree', 'Outfit', 'Oswald', 'Titillium Web', 'Josefin Sans', 'Quicksand',
  'Lexend', 'Sora', 'Plus Jakarta Sans', 'Exo 2',
  'Noto Serif', 'Lora', 'Merriweather', 'Playfair Display', 'PT Serif', 'Source Serif 4', 'Libre Baskerville',
  'EB Garamond', 'Cormorant Garamond', 'Crimson Text', 'Spectral',
  'Source Code Pro', 'IBM Plex Mono', 'Roboto Mono', 'DM Mono', 'JetBrains Mono', 'Fira Code',
  'Caveat', 'Dancing Script', 'Pacifico', 'Satisfy'
];

/* ── environment (browser or node test harness) ── */
const ENV = {
  mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; },
  async loadFont(name, weight, style) {
    try { await document.fonts.load(`${style} ${weight} 24px "${name}"`); } catch (e) {}
  },
  yield() { return new Promise(r => setTimeout(r, 0)); },
  ocrInput(c) { return c; },
  async svgToCanvas(svg, size) {                                   // SVG text -> size x size canvas (transparent background)
    const url = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
    const img = await new Promise((res, rej) => { const i = new Image(), t = setTimeout(() => rej(new Error('svg timeout')), 2000); i.onload = () => { clearTimeout(t); res(i); }; i.onerror = () => { clearTimeout(t); rej(new Error('svg')); }; i.src = url; });
    const c = this.mk(size, size); c.getContext('2d').drawImage(img, 0, 0, size, size); return c;
  }
};

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const hex = (r, g, b) => '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* ───────────────────────── pixel helpers ───────────────────────── */
function getPix(canvas) {
  const ctx = canvas.getContext('2d');
  const id = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { w: canvas.width, h: canvas.height, d: id.data };
}

function estimateBg(P, x0, y0, x1, y1) {
  const bins = new Map();
  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 60000)));
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
    const i = (y * P.w + x) * 4, k = (P.d[i] >> 3) << 10 | (P.d[i + 1] >> 3) << 5 | (P.d[i + 2] >> 3);
    let b = bins.get(k); if (!b) { b = [0, 0, 0, 0]; bins.set(k, b); }
    b[0]++; b[1] += P.d[i]; b[2] += P.d[i + 1]; b[3] += P.d[i + 2];
  }
  let best = null; bins.forEach(b => { if (!best || b[0] > best[0]) best = b; });
  return best ? [best[1] / best[0], best[2] / best[0], best[3] / best[0]] : [255, 255, 255];
}

function buildMask(P, bg) {
  const n = P.w * P.h, dist = new Uint8Array(n), hist = new Uint32Array(256);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const v = Math.max(Math.abs(P.d[j] - bg[0]), Math.abs(P.d[j + 1] - bg[1]), Math.abs(P.d[j + 2] - bg[2]));
    dist[i] = v; hist[v]++;
  }
  // Otsu on the distance histogram, clamped
  let tot = n, sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let wB = 0, sB = 0, best = -1, thr = 60;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue; const wF = tot - wB; if (!wF) break;
    sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
    if (v > best) { best = v; thr = t; }
  }
  thr = clamp(thr, 28, 110);
  const mask = new Uint8Array(n); for (let i = 0; i < n; i++) mask[i] = dist[i] > thr ? 1 : 0;
  return { mask, dist, thr };
}

function transposeMask(m, w, h) {
  const t = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t[x * h + y] = m[y * w + x];
  return t;
}

/* Long thin runs -> {a0,a1 (extent), b0,b1 (thickness span)} in the mask's row-major axes. */
function findRuns(mask, w, h, minLen, maxThick) {
  const active = [], done = [];
  for (let y = 0; y < h; y++) {
    const segs = []; let x = 0;
    while (x < w) {
      if (!mask[y * w + x]) { x++; continue; }
      let s = x, last = x, gap = 0;
      while (x < w && (mask[y * w + x] || gap < 2)) { if (mask[y * w + x]) { last = x; gap = 0; } else gap++; x++; if (gap >= 2 && !mask[y * w + x - 1]) break; }
      if (last - s + 1 >= minLen) segs.push([s, last]);
      x = Math.max(x, last + 1);
    }
    const next = [];
    for (const sg of segs) {
      let hit = null;
      for (const a of active) {
        if (a.lastY !== y - 1) continue;
        const ov = Math.min(a.a1, sg[1]) - Math.max(a.a0, sg[0]);
        if (ov >= 0.6 * Math.min(a.a1 - a.a0, sg[1] - sg[0])) { hit = a; break; }
      }
      if (hit) { hit.a0 = Math.min(hit.a0, sg[0]); hit.a1 = Math.max(hit.a1, sg[1]); hit.b1 = y; hit.lastY = y; next.push(hit); }
      else next.push({ a0: sg[0], a1: sg[1], b0: y, b1: y, lastY: y });
    }
    active.forEach(a => { if (!next.includes(a)) done.push(a); });
    active.length = 0; next.forEach(a => active.push(a));
  }
  active.forEach(a => done.push(a));
  return done.filter(r => r.b1 - r.b0 + 1 <= maxThick);
}

function boxesOverlap(a, b, pad) {
  pad = pad || 0;
  return a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.y0 < b.y1 + pad && a.y1 > b.y0 - pad;
}
function fillRect(canvas, b, color) {
  const c = canvas.getContext('2d'); c.fillStyle = color;
  c.fillRect(Math.floor(b.x0), Math.floor(b.y0), Math.ceil(b.x1 - b.x0 + 1), Math.ceil(b.y1 - b.y0 + 1));
}
function cropCanvas(src, b, scale) {
  scale = scale || 1;
  const x0 = Math.max(0, Math.floor(b.x0)), y0 = Math.max(0, Math.floor(b.y0));
  const w = Math.max(1, Math.min(src.width - x0, Math.ceil(b.x1 - b.x0 + 1))), h = Math.max(1, Math.min(src.height - y0, Math.ceil(b.y1 - b.y0 + 1)));
  const c = ENV.mk(Math.round(w * scale), Math.round(h * scale)), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(src, x0, y0, w, h, 0, 0, c.width, c.height); return c;
}

/* ───────────────── photo / illustration detection ───────────────── */
function findPhotoZones(P, mask) {
  const B = 24, bw = Math.ceil(P.w / B), bh = Math.ceil(P.h / B), flag = new Uint8Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const seen = new Map(); let fg = 0, tot = 0;
    for (let y = by * B; y < Math.min(P.h, by * B + B); y++) for (let x = bx * B; x < Math.min(P.w, bx * B + B); x++) {
      const i = (y * P.w + x); tot++; if (mask[i]) fg++;
      const j = i * 4, k = (P.d[j] >> 3) << 10 | (P.d[j + 1] >> 3) << 5 | (P.d[j + 2] >> 3);
      seen.set(k, (seen.get(k) || 0) + 1);
    }
    let distinct = 0; seen.forEach(c => { if (c >= 2) distinct++; });
    flag[by * bw + bx] = (distinct >= 48 && fg > tot * 0.12) ? 1 : 0;
  }
  {                                                                   // closing: flat patches inside a picture (sky, white wall) join it
    const dil = new Uint8Array(bw * bh), ero = new Uint8Array(bw * bh);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) if (flag[by * bw + bx])
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = bx + dx, ny = by + dy; if (nx >= 0 && ny >= 0 && nx < bw && ny < bh) dil[ny * bw + nx] = 1; }
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      let all = 1;
      for (let dy = -1; dy <= 1 && all; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = bx + dx, ny = by + dy; if (nx >= 0 && ny >= 0 && nx < bw && ny < bh && !dil[ny * bw + nx]) { all = 0; break; } }
      ero[by * bw + bx] = all;
    }
    for (let i = 0; i < flag.length; i++) if (ero[i]) flag[i] = 1;
  }
  // components of flagged blocks (8-neighbour)
  const lab = new Int32Array(bw * bh).fill(-1), zones = [];
  for (let s = 0; s < flag.length; s++) {
    if (!flag[s] || lab[s] >= 0) continue;
    const st = [s]; lab[s] = zones.length; let x0 = bw, y0 = bh, x1 = 0, y1 = 0, cnt = 0;
    while (st.length) {
      const c = st.pop(), cx = c % bw, cy = (c / bw) | 0; cnt++;
      x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
        const n = ny * bw + nx; if (flag[n] && lab[n] < 0) { lab[n] = zones.length; st.push(n); }
      }
    }
    zones.push({ x0: x0 * B, y0: y0 * B, x1: Math.min(P.w - 1, x1 * B + B - 1), y1: Math.min(P.h - 1, y1 * B + B - 1), cnt });
  }
  const out = [];
  for (const z of zones) {
    if (z.x1 - z.x0 < 40 || z.y1 - z.y0 < 40) continue;
    // tighten to the foreground inside the zone (+ small margin)
    let x0 = z.x1, y0 = z.y1, x1 = z.x0, y1 = z.y0;
    const m = 10, ax0 = Math.max(0, z.x0 - m), ay0 = Math.max(0, z.y0 - m), ax1 = Math.min(P.w - 1, z.x1 + m), ay1 = Math.min(P.h - 1, z.y1 + m);
    for (let y = ay0; y <= ay1; y++) for (let x = ax0; x <= ax1; x++) if (mask[y * P.w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 > x0 && y1 > y0) {
      // grow outward while the next 1px strip is still mostly non-background (block grid can clip an edge)
      const strong = (x, y) => mask[y * P.w + x] === 1;
      for (let k = 0; k < 30; k++) { let c = 0, n = 0; if (x1 + 1 >= P.w) break; for (let y = y0; y <= y1; y++) { n++; if (strong(x1 + 1, y)) c++; } if (c / n > 0.5) x1++; else break; }
      for (let k = 0; k < 30; k++) { let c = 0, n = 0; if (x0 - 1 < 0) break; for (let y = y0; y <= y1; y++) { n++; if (strong(x0 - 1, y)) c++; } if (c / n > 0.5) x0--; else break; }
      for (let k = 0; k < 30; k++) { let c = 0, n = 0; if (y1 + 1 >= P.h) break; for (let x = x0; x <= x1; x++) { n++; if (strong(x, y1 + 1)) c++; } if (c / n > 0.5) y1++; else break; }
      for (let k = 0; k < 30; k++) { let c = 0, n = 0; if (y0 - 1 < 0) break; for (let x = x0; x <= x1; x++) { n++; if (strong(x, y0 - 1)) c++; } if (c / n > 0.5) y0--; else break; }
      out.push({ x0, y0, x1, y1 });
    }
  }
  // merge overlapping zones
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < out.length && !merged; i++) for (let j = i + 1; j < out.length && !merged; j++) {
      if (boxesOverlap(out[i], out[j], 6)) {
        out[i] = { x0: Math.min(out[i].x0, out[j].x0), y0: Math.min(out[i].y0, out[j].y0), x1: Math.max(out[i].x1, out[j].x1), y1: Math.max(out[i].y1, out[j].y1) };
        out.splice(j, 1); merged = true;
      }
    }
  }
  return out;
}

/* ───────────────────── flat coloured panels ───────────────────── */
function findPanels(P, bg, dist, thr) {
  const B = 6, bw = Math.floor(P.w / B), bh = Math.floor(P.h / B), col = new Array(bw * bh).fill(null);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let r = 0, g = 0, b = 0, n = 0, flat = true;
    for (let y = by * B; y < by * B + B && flat; y++) for (let x = bx * B; x < bx * B + B; x++) { const j = (y * P.w + x) * 4; r += P.d[j]; g += P.d[j + 1]; b += P.d[j + 2]; n++; }
    r /= n; g /= n; b /= n;
    for (let y = by * B; y < by * B + B && flat; y++) for (let x = bx * B; x < bx * B + B; x++) {
      const j = (y * P.w + x) * 4; if (Math.max(Math.abs(P.d[j] - r), Math.abs(P.d[j + 1] - g), Math.abs(P.d[j + 2] - b)) > 9) { flat = false; break; }
    }
    if (flat && Math.max(Math.abs(r - bg[0]), Math.abs(g - bg[1]), Math.abs(b - bg[2])) > Math.max(14, thr * 0.35)) col[by * bw + bx] = [r, g, b];
  }
  const lab = new Int32Array(bw * bh).fill(-1), out = [];
  const same = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])) < 14;
  for (let s = 0; s < col.length; s++) {
    if (!col[s] || lab[s] >= 0) continue;
    const st = [s], ref = col[s]; lab[s] = out.length; let x0 = bw, y0 = bh, x1 = 0, y1 = 0, cnt = 0, sr = 0, sg = 0, sb = 0;
    while (st.length) {
      const c = st.pop(), cx = c % bw, cy = (c / bw) | 0; cnt++; sr += col[c][0]; sg += col[c][1]; sb += col[c][2];
      x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
        const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) return;
        const n = ny * bw + nx; if (col[n] && lab[n] < 0 && same(col[n], ref)) { lab[n] = out.length; st.push(n); }
      });
    }
    const area = (x1 - x0 + 1) * (y1 - y0 + 1);
    if (cnt / area >= 0.78 && (x1 - x0 + 1) * B >= 36 && (y1 - y0 + 1) * B >= 20) {
      out.push({ x0: x0 * B, y0: y0 * B, x1: x1 * B + B - 1, y1: y1 * B + B - 1, color: [sr / cnt, sg / cnt, sb / cnt] });
    }
  }
  // grow each panel outward while the edge still matches its colour
  out.forEach(p => {
    const match = (x, y) => { if (x < 0 || y < 0 || x >= P.w || y >= P.h) return false; const j = (y * P.w + x) * 4; return Math.max(Math.abs(P.d[j] - p.color[0]), Math.abs(P.d[j + 1] - p.color[1]), Math.abs(P.d[j + 2] - p.color[2])) < 16; };
    const edgeOk = (xs, ys) => { let ok = 0, n = 0; for (const [x, y] of [[xs, ys]]) { n++; if (match(x, y)) ok++; } return ok; };
    for (let k = 0; k < 14; k++) {
      let cnt = 0, tot = 0; for (let x = p.x0; x <= p.x1; x += 3) { tot++; if (match(x, p.y0 - 1)) cnt++; } if (cnt / tot > 0.7) p.y0--; else break;
    }
    for (let k = 0; k < 14; k++) { let cnt = 0, tot = 0; for (let x = p.x0; x <= p.x1; x += 3) { tot++; if (match(x, p.y1 + 1)) cnt++; } if (cnt / tot > 0.7) p.y1++; else break; }
    for (let k = 0; k < 14; k++) { let cnt = 0, tot = 0; for (let y = p.y0; y <= p.y1; y += 3) { tot++; if (match(p.x0 - 1, y)) cnt++; } if (cnt / tot > 0.7) p.x0--; else break; }
    for (let k = 0; k < 14; k++) { let cnt = 0, tot = 0; for (let y = p.y0; y <= p.y1; y += 3) { tot++; if (match(p.x1 + 1, y)) cnt++; } if (cnt / tot > 0.7) p.x1++; else break; }
  });
  return out;
}

/* ─────────────────────────── tables ─────────────────────────── */
function clusterPositions(vals, tol) {
  const s = [...vals].sort((a, b) => a - b), out = [];
  s.forEach(v => { const l = out[out.length - 1]; if (l && v - l.max <= tol) { l.max = v; l.sum += v; l.n++; } else out.push({ min: v, max: v, sum: v, n: 1 }); });
  return out.map(c => c.sum / c.n);
}

function detectTables(H, V, lineTol) {
  const lines = [...H.map(l => Object.assign({ o: 'h' }, l)), ...V.map(l => Object.assign({ o: 'v' }, l))];
  const par = lines.map((_, i) => i), find = i => par[i] === i ? i : (par[i] = find(par[i]));
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const a = lines[i], b = lines[j]; if (a.o === b.o) continue;
    const h = a.o === 'h' ? a : b, v = a.o === 'h' ? b : a;
    if (v.pos >= h.s0 - lineTol && v.pos <= h.s1 + lineTol && h.pos >= v.s0 - lineTol && h.pos <= v.s1 + lineTol) par[find(i)] = find(j);
  }
  const groups = new Map(); lines.forEach((l, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(l); });
  const tables = [], used = new Set();
  groups.forEach(g => {
    const hs = g.filter(l => l.o === 'h'), vs = g.filter(l => l.o === 'v');
    if (hs.length < 2 || vs.length < 2) return;
    const x0 = Math.min(...hs.map(l => l.s0), ...vs.map(l => l.pos)), x1 = Math.max(...hs.map(l => l.s1), ...vs.map(l => l.pos));
    const y0 = Math.min(...vs.map(l => l.s0), ...hs.map(l => l.pos)), y1 = Math.max(...vs.map(l => l.s1), ...hs.map(l => l.pos));
    if (x1 - x0 < 30 || y1 - y0 < 20) return;
    tables.push({ x0, y0, x1, y1, hs, vs }); g.forEach(l => used.add(l));
  });
  return { tables, used };
}

function lineCovers(lines, pos, tol, a, b) {
  // fraction of [a,b] covered by lines whose position is within tol of pos
  const segs = lines.filter(l => Math.abs(l.pos - pos) <= tol).map(l => [l.s0, l.s1]).sort((p, q) => p[0] - q[0]);
  let cov = 0, cur = a;
  segs.forEach(([s, e]) => { const s2 = Math.max(s, cur, a), e2 = Math.min(e, b); if (e2 > s2) { cov += e2 - s2; cur = e2; } });
  return cov / Math.max(1, b - a);
}

function buildGrid(t) {
  const ys = clusterPositions(t.hs.map(l => l.pos), 6), xs = clusterPositions(t.vs.map(l => l.pos), 6);
  const R = ys.length - 1, C = xs.length - 1; if (R < 1 || C < 1) return null;
  const vSep = (c, r) => lineCovers(t.vs, xs[c], 6, ys[r] + 3, ys[r + 1] - 3) >= 0.8;   // boundary c (0..C) in row r
  const hSep = (r, c) => lineCovers(t.hs, ys[r], 6, xs[c] + 3, xs[c + 1] - 3) >= 0.8;   // boundary r (0..R) over column c
  const occ = Array.from({ length: R }, () => new Array(C).fill(false)), cells = [];
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    if (occ[r][c]) continue;
    let c2 = c; while (c2 + 1 < C && !vSep(c2 + 1, r)) c2++;
    let r2 = r; while (r2 + 1 < R) {
      let sep = false; for (let k = c; k <= c2; k++) if (hSep(r2 + 1, k)) { sep = true; break; }
      if (sep) break; let free = true; for (let k = c; k <= c2; k++) if (occ[r2 + 1][k]) free = false; if (!free) break; r2++;
    }
    for (let rr = r; rr <= r2; rr++) for (let cc = c; cc <= c2; cc++) occ[rr][cc] = true;
    cells.push({ r, c, rs: r2 - r + 1, cs: c2 - c + 1, x0: xs[c], x1: xs[c2 + 1], y0: ys[r], y1: ys[r2 + 1] });
  }
  return { xs, ys, R, C, cells };
}

/* ───────────────────── font / style identification ───────────────────── */
const _fontLoaded = new Set();
async function ensureFont(name, weight, style) {
  const k = name + weight + style; if (_fontLoaded.has(k)) return; _fontLoaded.add(k);
  await ENV.loadFont(name, weight, style);
}

function inkOf(canvas, lum) {
  // returns {w,h,ink:Uint8Array} using a luminance contrast against the local background mode
  const P = getPix(canvas), bg = estimateBg(P, 0, 0, P.w, P.h), n = P.w * P.h, ink = new Uint8Array(n);
  let maxd = 0; const dd = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) { const d = Math.max(Math.abs(P.d[j] - bg[0]), Math.abs(P.d[j + 1] - bg[1]), Math.abs(P.d[j + 2] - bg[2])); dd[i] = d; if (d > maxd) maxd = d; }
  const thr = Math.max(24, maxd * 0.5); for (let i = 0; i < n; i++) ink[i] = dd[i] > thr ? 1 : 0;
  return { w: P.w, h: P.h, ink, bg, dist: dd, maxd };
}
function profiles(I, w, h, bins) {
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (I[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, col = new Float32Array(bins * 2), row = new Float32Array(24); let ink = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (I[y * w + x]) {
    col[Math.min(bins * 2 - 1, ((x - x0) / bw * bins * 2) | 0)]++; row[Math.min(23, ((y - y0) / bh * 24) | 0)]++; ink++;
  }
  return { col, row, ink, bw, bh, density: ink / (bw * bh) };
}
function corr(a, b, shift) {
  let best = -1;
  for (let s = -(shift || 0); s <= (shift || 0); s++) {
    let sa = 0, sb = 0, n = 0; for (let i = 0; i < a.length; i++) { const j = i + s; if (j < 0 || j >= b.length) continue; sa += a[i]; sb += b[j]; n++; }
    if (!n) continue; const ma = sa / n, mb = sb / n; let num = 0, da = 0, db = 0;
    for (let i = 0; i < a.length; i++) { const j = i + s; if (j < 0 || j >= b.length) continue; const x = a[i] - ma, y = b[j] - mb; num += x * y; da += x * x; db += y * y; }
    const c = num / Math.sqrt((da * db) || 1); if (c > best) best = c;
  }
  return best;
}

function renderLineProfile(text, font, weight, style, targetW, targetH) {
  const probe = ENV.mk(8, 8).getContext('2d'); probe.font = `${style} ${weight} 100px "${font}"`;
  const m = probe.measureText(text); const w100 = m.width || 1;
  const size = 100 * targetW / w100; if (!(size > 3 && size < 600)) return null;
  const cw = Math.ceil(targetW + size), ch = Math.ceil(size * 2.2), cv = ENV.mk(cw, ch), g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch); g.fillStyle = '#000'; g.font = `${style} ${weight} ${size}px "${font}"`; g.textBaseline = 'alphabetic';
  g.fillText(text, size * 0.5, size * 1.4);
  const I = inkOf(cv); const pr = profiles(I.ink, I.w, I.h, 40); if (!pr) return null; pr.size = size; return pr;
}

async function matchFont(lineCrops, deep) {
  // lineCrops: [{text, canvas}] ; returns {font, weight, style, score}
  const combos = [];
  for (const f of FONT_CANDIDATES) for (const wt of [400, 700]) for (const st of ['normal', 'italic']) combos.push([f, wt, st]);
  const refs = lineCrops.map(l => { const I = inkOf(l.canvas); const pr = profiles(I.ink, I.w, I.h, 40); return pr ? { l, pr } : null; }).filter(Boolean);
  if (!refs.length) return { font: 'Open Sans', weight: 400, style: 'normal', score: 0 };
  const scoreCombo = (combo, rs) => {
    let tot = 0, n = 0;
    for (const { l, pr } of rs) {
      const rp = renderLineProfile(l.text, combo[0], combo[1], combo[2], pr.bw, pr.bh); if (!rp) continue;
      const c1 = corr(pr.col, rp.col, 3), c2 = corr(pr.row, rp.row, 1), dens = Math.abs(Math.log((pr.density + 1e-3) / (rp.density + 1e-3)));
      tot += 0.55 * c1 + 0.45 * c2 - 0.6 * dens - 0.35 * Math.abs(Math.log((pr.bh / pr.bw + 1e-3) / (rp.bh / rp.bw + 1e-3))); n++;
    }
    return n ? tot / n : -9;
  };
  // stage 1: the longest line only
  const first = [refs.sort((a, b) => b.l.text.length - a.l.text.length)[0]];
  const need = new Set(); combos.forEach(c => need.add(c[0] + '|' + c[1] + '|' + c[2]));
  for (const f of FONT_CANDIDATES) for (const wt of [400, 700]) for (const st of ['normal', 'italic']) await ensureFont(f, wt, st);
  let scored = combos.map(c => ({ c, s: scoreCombo(c, first) })).sort((a, b) => b.s - a.s).slice(0, 8);
  if (refs.length > 1) scored = scored.map(o => ({ c: o.c, s: scoreCombo(o.c, refs.slice(0, 4)) })).sort((a, b) => b.s - a.s);
  return { font: scored[0].c[0], weight: scored[0].c[1], style: scored[0].c[2], score: scored[0].s };
}

function fitSize(text, font, weight, style, width) {
  const g = ENV.mk(8, 8).getContext('2d'); g.font = `${style} ${weight} 100px "${font}"`;
  const w = g.measureText(text).width || 1; return 100 * width / w;
}
function fontMetrics(font, weight, style, size) {
  const g = ENV.mk(8, 8).getContext('2d'); g.font = `${style} ${weight} ${size}px "${font}"`;
  const m = g.measureText('Hxg');
  return { asc: m.fontBoundingBoxAscent || m.actualBoundingBoxAscent * 1.1 || size * 0.95, desc: m.fontBoundingBoxDescent || size * 0.25 };
}

/* ─────────────────────── ink colour & local bg ─────────────────────── */
function inkColor(canvas, b) {
  const c = cropCanvas(canvas, b), P = getPix(c), bg = estimateBg(P, 0, 0, P.w, P.h);
  const arr = [];
  for (let i = 0; i < P.w * P.h; i++) { const j = i * 4; arr.push([Math.max(Math.abs(P.d[j] - bg[0]), Math.abs(P.d[j + 1] - bg[1]), Math.abs(P.d[j + 2] - bg[2])), j]); }
  arr.sort((x, y) => y[0] - x[0]);
  const k = Math.max(1, Math.floor(arr.length * 0.02)); let r = 0, g = 0, bl = 0;
  for (let i = 0; i < k; i++) { r += P.d[arr[i][1]]; g += P.d[arr[i][1] + 1]; bl += P.d[arr[i][1] + 2]; }
  return { ink: [r / k, g / k, bl / k], bg };
}

/* ─────────────────────────── math detection ─────────────────────────── */
const MATH_SYM = /[=+\u2212×÷±∑∫√≤≥≠≈∞π∂∆∇∈∉∪∩⊂⊃→⇒↔^_{}<>|\\∀∃∝αβγδεθλμσφωΩΣΠ]/g;
function mathScore(line, avgConf, neighbours) {
  const t = line.text.replace(/\s+/g, ''); if (t.length < 2) return 0;
  const sym = (t.match(MATH_SYM) || []).length, group = (t.match(/[()\[\]\/]/g) || []).length;
  const special = /[∑∫√∂∇∞≤≥≠≈π]|\\frac|\^|_\{/.test(t);
  const alpha = (t.match(/[A-Za-z]{4,}/g) || []).length;           // real words argue against maths
  const toks = line.text.split(/\s+/).filter(Boolean), shortTok = toks.filter(w => w.replace(/[^A-Za-z0-9]/g, '').length <= 2).length / Math.max(1, toks.length);
  let s = (sym + 0.5 * group) / t.length;
  if (special) s += 0.35;
  if (/=/.test(t) && alpha === 0 && t.length >= 5) s += 0.4;
  if (shortTok > 0.6 && toks.length >= 3 && alpha === 0) s += 0.2;
  if (/\d\s*[=+\-×/]\s*[\dA-Za-z(]/.test(line.text) && alpha === 0) s += 0.2;
  if (avgConf < 60 && sym) s += 0.15;
  const hs = (line.words || []).map(w => w.bbox.y1 - w.bbox.y0).filter(v => v > 3); if (hs.length > 2 && Math.max(...hs) > 2.1 * Math.min(...hs)) s += 0.2; // sub/superscripts, fractions
  if (neighbours) s += 0.25;                                          // stacked fraction partner above/below
  if (alpha >= 2) s -= 0.4;
  return s;
}

/* ═════════════════════════ OCR engine glue ═════════════════════════ */
let _worker = null, _workerP = null;
async function getWorker(progress) {
  if (_worker) return _worker;
  if (_workerP) return _workerP;
  _workerP = (async () => {
    if (!root.Tesseract) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/ocr/tesseract.min.js'; s.onload = res; s.onerror = () => rej(new Error('OCR engine failed to load')); document.head.appendChild(s); });
    const abs = p => new URL(p, location.href).href;
    /* A directory corePath makes the worker ask for tesseract-core-*.wasm.js (wasm-in-JS builds we don't ship); a path ending in .js is
       loaded as-is, and the core then finds its .wasm beside worker.min.js. Pick the SIMD build when the browser can run it. */
    const simd = (() => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (e) { return false; } })();
    const coreFile = 'vendor/ocr/tesseract-core' + (simd ? '-simd' : '') + '-lstm.js';
    const w = await root.Tesseract.createWorker('eng', 1, {
      workerPath: abs('vendor/ocr/worker.min.js'), corePath: abs(coreFile), langPath: abs('vendor/ocr/'), gzip: false, workerBlobURL: false,
      logger: m => { if (progress && m && m.status === 'recognizing text') progress.tick && progress.tick(m.progress); }
    });
    await w.setParameters({ preserve_interword_spaces: '1', user_defined_dpi: '300' });
    _worker = w; return w;
  })();
  return _workerP;
}
function setWorker(w) { _worker = w; }

async function ocr(worker, canvas, psm) {
  await worker.setParameters({ tessedit_pageseg_mode: String(psm || 3) });
  const { data } = await worker.recognize(ENV.ocrInput(canvas), {}, { blocks: true });
  const lines = [];
  (data.blocks || []).forEach(bl => (bl.paragraphs || []).forEach((pa, pi) => (pa.lines || []).forEach(li => {
    const raw = (li.words || []).filter(w => w.text && w.text.trim() && !(w.text.trim().length === 1 && !/[A-Za-z0-9]/.test(w.text) && w.confidence < 45));   // stray specks
    const lineH = Math.max(1, li.bbox.y1 - li.bbox.y0);
    const words = raw.map((w, k) => {
      let t = fixWord(w.text, raw[k + 1] && raw[k + 1].text);
      if (k > 0 && k < raw.length - 1 && /^[-–—‒]$/.test(t)) { const r = (w.bbox.x1 - w.bbox.x0) / lineH; t = r > 0.62 ? '—' : r >= 0.4 ? '–' : '-'; }   // dash length tells hyphen / en dash / em dash
      return { text: t, conf: w.confidence, bbox: w.bbox };
    });
    if (!words.length) return;
    if (words.length >= 3 && /^[¢©®«°·*¤»]$/.test(words[0].text)) words[0].text = '•';          // a bullet the engine took for a symbol
    const text = joinWords(words);
    lines.push({
      text, words, bbox: { x0: li.bbox.x0, y0: li.bbox.y0, x1: li.bbox.x1, y1: li.bbox.y1 },
      conf: words.reduce((a, w) => a + w.conf, 0) / words.length, baseline: li.baseline || null, para: bl.blocktype + ':' + (bl.bbox ? bl.bbox.x0 + ',' + bl.bbox.y0 : '') + ':' + pi
    });
  })));
  return lines.filter(l => l.text.replace(/\s/g, '').length > 0);
}

/* ═════════════ accuracy helpers: clean-up, re-reading, recovery ═════════════ */
const joinWords = words => words.map(w => w.text).join(' ').replace(/\s+([,.;:!?%)\]])/g, '$1');

/* Fix the classic single-character OCR slips, only where the surrounding characters make the intent clear. */
function fixWord(t, next) {
  t = String(t).replace(/\u00a0/g, ' ').trim();
  if (t === '|' && next && /^[a-z]/.test(next)) return 'I';                                   // "| am" -> "I am"
  t = t.replace(/^[lI|]['’](m|ll|ve|d)$/, 'I\'$1');                                            // l'm -> I'm
  t = t.replace(/([A-Za-z])0(?=[a-z]{2})/g, '$1o');                                                // B0ok -> Book
  t = t.replace(/([a-z]{2})1(?=[a-z]{2})/g, '$1l');                                                   // he1lo -> hello
  t = t.replace(/(\d)O(?=\d)/g, '$10').replace(/(\d)[lI|](?=\d)/g, '$11');                      // 1O5 -> 105
  t = t.replace(/^(\d+)[Oo]$/, (m, d) => (d.length >= 2 ? d + '0' : m));                        // 20O -> 200
  return t;
}

function scaleLine(l, k) {
  const sb = b => { b.x0 *= k; b.x1 *= k; b.y0 *= k; b.y1 *= k; };
  sb(l.bbox); l.words.forEach(w => sb(w.bbox));
  if (l.baseline && l.baseline.has_baseline) l.baseline = { has_baseline: true, x0: l.baseline.x0 * k, x1: l.baseline.x1 * k, y0: l.baseline.y0 * k, y1: l.baseline.y1 * k };
}

/* OCR at a larger size: the engine is far more accurate when letters are ~25+ px tall, so small pages are read enlarged. */
async function ocrAt(worker, canvas, psm, sc) {
  if (!(sc > 1.05)) return ocr(worker, canvas, psm);
  const big = cropCanvas(canvas, { x0: 0, y0: 0, x1: canvas.width - 1, y1: canvas.height - 1 }, sc);
  const ls = await ocr(worker, big, psm);
  ls.forEach(l => scaleLine(l, 1 / sc)); return ls;
}

/* OCR one region on its own: enlarged to a comfortable letter height, on a white margin, results in source coordinates. */
async function ocrRegion(worker, src, box, psm, targetH) {
  const h = box.y1 - box.y0 + 1, sc = clamp(targetH / Math.max(4, h), 1, 4), M = 16;
  const crop = cropCanvas(src, box, sc), cv = ENV.mk(crop.width + 2 * M, crop.height + 2 * M), g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(crop, M, M);
  const ls = await ocr(worker, cv, psm), k = 1 / sc, mx = v => (v - M) * k + box.x0, my = v => (v - M) * k + box.y0;
  ls.forEach(l => {
    const mb = b => { b.x0 = mx(b.x0); b.x1 = mx(b.x1); b.y0 = my(b.y0); b.y1 = my(b.y1); };
    mb(l.bbox); l.words.forEach(w => mb(w.bbox));
    if (l.baseline && l.baseline.has_baseline) l.baseline = { has_baseline: true, x0: mx(l.baseline.x0), x1: mx(l.baseline.x1), y0: my(l.baseline.y0), y1: my(l.baseline.y1) };
  });
  return ls;
}

/* Uneven lighting / faint ink: divide out the paper brightness (local background) and stretch contrast.
   A clean digital page is left unchanged; a photographed or scanned one gets evenly lit, dark-on-white text. */
function enhanceForOcr(canvas) {
  const W = canvas.width, H = canvas.height, g = canvas.getContext('2d'), id = g.getImageData(0, 0, W, H), d = id.data, n = W * H;
  const lum = new Uint8ClampedArray(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) lum[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
  const s = Math.max(4, Math.round(Math.min(W, H) / 150)), gw = Math.ceil(W / s), gh = Math.ceil(H / s);
  let grid = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    let m = 0; const ye = Math.min(H, (gy + 1) * s), xe = Math.min(W, (gx + 1) * s);
    for (let y = gy * s; y < ye; y++) { const o = y * W; for (let x = gx * s; x < xe; x++) if (lum[o + x] > m) m = lum[o + x]; }
    grid[gy * gw + gx] = m;
  }
  const R = Math.max(2, Math.ceil(0.02 * W / s));
  const pass = (src, horizontal, r, useMax) => {
    const out = new Float32Array(src.length), len = horizontal ? gw : gh, lines = horizontal ? gh : gw;
    for (let a = 0; a < lines; a++) for (let b = 0; b < len; b++) {
      let acc = useMax ? 0 : 0, cnt = 0;
      for (let k = -r; k <= r; k++) {
        const q = b + k; if (q < 0 || q >= len) continue;
        const v = src[horizontal ? a * gw + q : q * gw + a];
        if (useMax) { if (v > acc) acc = v; } else { acc += v; cnt++; }
      }
      out[horizontal ? a * gw + b : b * gw + a] = useMax ? acc : acc / cnt;
    }
    return out;
  };
  grid = pass(pass(grid, true, R, true), false, R, true);                    // paper brightness under the ink
  grid = pass(pass(grid, true, R, false), false, R, false);                  // smooth it
  const bgAt = (x, y) => {
    const fx = clamp(x / s - 0.5, 0, gw - 1), fy = clamp(y / s - 0.5, 0, gh - 1), x0 = fx | 0, y0 = fy | 0, x1 = Math.min(gw - 1, x0 + 1), y1 = Math.min(gh - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
    return (grid[y0 * gw + x0] * (1 - ax) + grid[y0 * gw + x1] * ax) * (1 - ay) + (grid[y1 * gw + x0] * (1 - ax) + grid[y1 * gw + x1] * ax) * ay;
  };
  const hist = new Uint32Array(256);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, bgv = Math.max(60, bgAt(x, y)), v = Math.min(255, lum[i] * 255 / bgv) | 0;
    lum[i] = v; hist[v]++;
  }
  let cum = 0, lo = 0; const cut = n * 0.002;
  for (let v = 0; v < 256; v++) { cum += hist[v]; if (cum >= cut) { lo = v; break; } }
  lo = Math.min(lo, 140);
  const mul = 255 / Math.max(1, 255 - lo);
  for (let i = 0, j = 0; i < n; i++, j += 4) { const v = clamp((lum[i] - lo) * mul, 0, 255); d[j] = d[j + 1] = d[j + 2] = v; d[j + 3] = 255; }
  g.putImageData(id, 0, 0);
}

/* Read a doubtful line again on its own, enlarged; keep the new reading only if the engine is clearly surer of it. */
async function rereadLine(worker, src, line) {
  const b0 = line.bbox, lh = Math.max(4, b0.y1 - b0.y0 + 1), pad = Math.max(5, Math.round(lh * 0.3));
  const box = { x0: Math.max(0, Math.floor(b0.x0 - pad)), y0: Math.max(0, Math.floor(b0.y0 - pad)), x1: Math.min(src.width - 1, Math.ceil(b0.x1 + pad)), y1: Math.min(src.height - 1, Math.ceil(b0.y1 + pad)) };
  const ls = (await ocrRegion(worker, src, box, 7, 48)).filter(l => l.text.trim());
  if (!ls.length) return null;
  const words = []; ls.forEach(l => l.words.forEach(w => words.push(w))); words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
  return { text: joinWords(words), words, conf: words.reduce((a, w) => a + w.conf, 0) / words.length };
}

/* Ink that no text line, table, rule, picture or panel accounts for. Returns pixel boxes, biggest first. */
function findResidualInk(P, mask, covers, panels, thr, lineH) {
  const W = P.w, H = P.h, res = Uint8Array.from(mask), lim = Math.max(20, thr * 0.6);
  panels.forEach(p => {
    for (let y = Math.max(0, Math.floor(p.y0)); y <= Math.min(H - 1, Math.ceil(p.y1)); y++) for (let x = Math.max(0, Math.floor(p.x0)); x <= Math.min(W - 1, Math.ceil(p.x1)); x++) {
      const i = y * W + x; if (!res[i]) continue; const j = i * 4;
      if (Math.max(Math.abs(P.d[j] - p.color[0]), Math.abs(P.d[j + 1] - p.color[1]), Math.abs(P.d[j + 2] - p.color[2])) <= lim) res[i] = 0;
    }
  });
  covers.forEach(b => { for (let y = Math.max(0, Math.floor(b.y0)); y <= Math.min(H - 1, Math.ceil(b.y1)); y++) for (let x = Math.max(0, Math.floor(b.x0)); x <= Math.min(W - 1, Math.ceil(b.x1)); x++) res[y * W + x] = 0; });
  const B = 4, bw = Math.ceil(W / B), bh = Math.ceil(H / B), cnt = new Uint16Array(bw * bh);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (res[y * W + x]) cnt[((y / B) | 0) * bw + ((x / B) | 0)]++;
  const flag = new Uint8Array(bw * bh); for (let i = 0; i < flag.length; i++) flag[i] = cnt[i] >= 2 ? 1 : 0;
  const gx = clamp(Math.round(lineH / B), 2, 12), gy = 1, dil = new Uint8Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) if (flag[by * bw + bx]) {
    for (let yy = Math.max(0, by - gy); yy <= Math.min(bh - 1, by + gy); yy++) for (let xx = Math.max(0, bx - gx); xx <= Math.min(bw - 1, bx + gx); xx++) dil[yy * bw + xx] = 1;
  }
  const lab = new Uint8Array(bw * bh), out = [];
  for (let s0 = 0; s0 < dil.length; s0++) {
    if (!dil[s0] || lab[s0]) continue;
    const st = [s0]; lab[s0] = 1; let x0 = bw, y0 = bh, x1 = -1, y1 = -1, ink = 0;
    while (st.length) {
      const c = st.pop(), cx = c % bw, cy = (c / bw) | 0;
      if (flag[c]) { ink += cnt[c]; if (cx < x0) x0 = cx; if (cx > x1) x1 = cx; if (cy < y0) y0 = cy; if (cy > y1) y1 = cy; }
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => { const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) return; const q = ny * bw + nx; if (dil[q] && !lab[q]) { lab[q] = 1; st.push(q); } });
    }
    if (x1 < 0 || ink < 20) continue;
    let px0 = W, py0 = H, px1 = -1, py1 = -1;
    for (let y = y0 * B; y < Math.min(H, (y1 + 1) * B); y++) for (let x = x0 * B; x < Math.min(W, (x1 + 1) * B); x++) if (res[y * W + x]) { if (x < px0) px0 = x; if (x > px1) px1 = x; if (y < py0) py0 = y; if (y > py1) py1 = y; }
    if (px1 < 0) continue;
    const w = px1 - px0 + 1, h = py1 - py0 + 1;
    if (Math.min(w, h) < 6 && Math.max(w, h) < 30) continue;                          // specks; a long thin mark is kept: it is a line
    if (Math.max(w, h) < 6) continue;
    if ((w > W * 0.8 && h < H * 0.02) || (h > H * 0.8 && w < W * 0.02)) continue;                 // scan edge / page border
    out.push({ x0: px0, y0: py0, x1: px1, y1: py1, ink });
  }
  return out.sort((a, b) => b.ink - a.ink);
}

/* ═════════════ rules: style, colour, gradient ═════════════ */
/* Join collinear fragments of one line (broken by noise, a fold or a scan artefact). */
function bridgeRuns(runs, gapMax, posTol) {
  const srt = [...runs].sort((a, b) => a.pos - b.pos || a.s0 - b.s0), out = [];
  srt.forEach(r => {
    const l = out.find(o => Math.abs(o.pos - r.pos) <= posTol && Math.abs(o.t - r.t) <= 2 && r.s0 - o.s1 <= gapMax && r.s0 >= o.s0 - 1);
    if (l) { l.s1 = Math.max(l.s1, r.s1); l.b0 = Math.min(l.b0, r.b0); l.b1 = Math.max(l.b1, r.b1); l.t = l.b1 - l.b0 + 1; l.pos = (l.b0 + l.b1) / 2; }
    else out.push(Object.assign({}, r));
  });
  return out;
}

/* Measure a horizontal line inside `box`: exact extent, thickness, solid / dashed / dotted, colour, or a left->right gradient. */
function measureRule(P, m, box, delta) {
  const W = P.w, H = P.h, x0 = Math.max(0, Math.floor(box.x0)), x1 = Math.min(W - 1, Math.ceil(box.x1)), y0 = Math.max(0, Math.floor(box.y0) - 1), y1 = Math.min(H - 1, Math.ceil(box.y1) + 1);
  const len = x1 - x0 + 1; if (len < 8 || y1 < y0) return null;
  const rc = []; let maxC = 0, maxY = y0;
  for (let y = y0; y <= y1; y++) { let c = 0; for (let x = x0; x <= x1; x++) if (m[y * W + x]) c++; rc.push(c); if (c > maxC) { maxC = c; maxY = y; } }
  if (maxC < len * 0.12) return null;
  let by0 = maxY, by1 = maxY; const lim = Math.max(2, maxC * 0.4);
  while (by0 - 1 >= y0 && rc[by0 - 1 - y0] >= lim) by0--; while (by1 + 1 <= y1 && rc[by1 + 1 - y0] >= lim) by1++;
  const thick = by1 - by0 + 1, segs = []; let cur = null;
  for (let x = x0; x <= x1; x++) {
    let on = 0; for (let y = by0; y <= by1; y++) if (m[y * W + x]) { on = 1; break; }
    if (on) { if (cur && x - cur.x1 <= 1) cur.x1 = x; else { cur = { x0: x, x1: x }; segs.push(cur); } }
  }
  if (!segs.length) return null;
  const ex0 = segs[0].x0, ex1 = segs[segs.length - 1].x1; let style = 'solid';
  if (segs.length >= 3) {
    const inner = segs.slice(0, -1).map((sg, i) => segs[i + 1].x0 - sg.x1 - 1), meanGap = inner.reduce((a, v) => a + v, 0) / inner.length, meanDash = segs.reduce((a, sg) => a + sg.x1 - sg.x0 + 1, 0) / segs.length;
    if (meanGap >= 2 && meanGap >= 0.4 * meanDash && segs.length >= 4) style = meanDash <= 1.8 * Math.max(1, thick) ? 'dotted' : 'dashed';
  }
  const sample = (a, b) => {
    let r = 0, g = 0, bl = 0, n = 0;
    segs.forEach(sg => { for (let x = Math.max(sg.x0, a); x <= Math.min(sg.x1, b); x++) for (let y = by0; y <= by1; y++) if (m[y * W + x]) { const j = (y * W + x) * 4, d = delta ? delta(x, y) : [0, 0, 0]; r += P.d[j] + d[0]; g += P.d[j + 1] + d[1]; bl += P.d[j + 2] + d[2]; n++; } });
    return n ? [r / n, g / n, bl / n] : null;
  };
  const span = ex1 - ex0 + 1, whole = sample(ex0, ex1); if (!whole) return null;
  const cL = sample(ex0, ex0 + Math.round(span * 0.15)), cR = sample(ex1 - Math.round(span * 0.15), ex1);
  const grad = (cL && cR && span > 60 && Math.max(Math.abs(cL[0] - cR[0]), Math.abs(cL[1] - cR[1]), Math.abs(cL[2] - cR[2])) >= 50) ? [hex(cL[0], cL[1], cL[2]), hex(cR[0], cR[1], cR[2])] : null;
  return { x0: ex0, x1: ex1, y0: by0, y1: by1, thick, style, color: hex(whole[0], whole[1], whole[2]), grad };
}
const ruleEl = m => ({ type: 'rule', box: { x0: m.x0, y0: m.y0, x1: m.x1, y1: m.y1 }, color: m.color, thick: m.thick, style: m.style, grad: m.grad, z: 3 });

/* ═════════════ icons: match pictures against the icon sets the editor has already loaded ═════════════ */
const ICON_N = 32, ICON_R = 64, ICON_MIN = 0.9;
const _iconCache = new Map();                                            // source|name -> indexed item (kept between remakes)

/* A cached icon's raw GitHub address -> which library and which icon (same addresses the Insert Icon dialog uses). */
function parseIconUrl(url) {
  let m = /^https:\/\/raw\.githubusercontent\.com\/google\/material-design-icons\/[^/]+\/symbols\/web\/([^/]+)\/materialsymbolsoutlined\//.exec(url);
  if (m) return { source: 'material-symbols', name: m[1] };
  const libs = (typeof ICON_LIBS !== 'undefined') ? ICON_LIBS : null;
  if (libs) for (const k of Object.keys(libs)) {
    const c = libs[k], head = 'https://raw.githubusercontent.com/' + c.repo + '/';
    if (!url.startsWith(head)) continue;
    const rest = url.slice(head.length), at = rest.indexOf('/' + c.dir);
    if (at < 0 || !rest.endsWith(c.suffix)) continue;
    return { source: k, name: rest.slice(at + 1 + c.dir.length, rest.length - c.suffix.length) };
  }
  return null;
}

/* Only icons the person has already loaded: the in-memory cache, the saved icon cache, and the recents list. No network. */
async function loadLoadedIcons() { return Promise.race([loadLoadedIconsRaw(), new Promise(res => setTimeout(() => res([]), 5000))]); }
async function loadLoadedIconsRaw() {
  const out = new Map(), add = (source, name, svg) => { if (source && name && typeof svg === 'string' && svg.indexOf('<svg') >= 0) out.set(source + '|' + name, { source, name, svg }); };
  try { if (typeof iconSvgCache !== 'undefined') Object.keys(iconSvgCache).forEach(u => { const m = parseIconUrl(u); if (m) add(m.source, m.name, iconSvgCache[u]); }); } catch (e) { }
  try {
    if (typeof iconDbOpen === 'function') {
      const db = await iconDbOpen();
      if (db) await new Promise(res => {
        try {
          const rq = db.transaction('kv', 'readonly').objectStore('kv').openCursor();
          rq.onsuccess = e => { const c = e.target.result; if (!c) return res(); if (typeof c.key === 'string' && c.key.startsWith('svg:')) { const m = parseIconUrl(c.key.slice(4)); if (m) add(m.source, m.name, c.value); } c.continue(); };
          rq.onerror = () => res();
        } catch (e) { res(); }
      });
    }
  } catch (e) { }
  try { JSON.parse(localStorage.getItem('sc_recent_icons') || '[]').forEach(r => add(r.source, r.name, r.raw)); } catch (e) { }
  return [...out.values()].slice(0, 3000);
}

function sizeSvg(svg, size) {                                            // fixed pixel size, namespace present, currentColor -> black
  let t = svg.replace(/currentColor/g, '#000000');
  t = t.replace(/<svg\b[^>]*>/, tag => {
    let x = tag.replace(/\s(width|height)="[^"]*"/g, '');
    if (!/xmlns=/.test(x)) x = x.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    return x.replace('<svg', `<svg width="${size}" height="${size}"`);
  });
  return t;
}
function colorizeSvg(svg, color) {
  if (/currentColor/.test(svg)) return svg.replace(/currentColor/g, color);
  const tag = (/<svg\b[^>]*>/.exec(svg) || [''])[0];
  return /\sfill=/.test(tag) ? svg : svg.replace('<svg', `<svg fill="${color}"`);
}

/* coverage map (0..1 ink) -> {32x32 shape vector, tight box, density}. Scale- and position-independent. */
function covFeature(cov, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (cov[y * w + x] > 0.3) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, S = Math.max(bw, bh), N = ICON_N, inner = N - 4, sc = inner / S, f = 1 / sc;
  const ox = x0 - (S - bw) / 2 - 2 * f, oy = y0 - (S - bh) / 2 - 2 * f, grid = new Float32Array(N * N);
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : cov[y * w + x];
  let sum = 0; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) sum += cov[y * w + x];
  for (let ty = 0; ty < N; ty++) for (let tx = 0; tx < N; tx++) {
    const ax = ox + tx * f, ay = oy + ty * f; let v = 0;
    if (f >= 1) {
      const xa = Math.floor(ax), xb = Math.max(xa + 1, Math.ceil(ax + f)), ya = Math.floor(ay), yb = Math.max(ya + 1, Math.ceil(ay + f)); let n = 0;
      for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) { v += at(x, y); n++; } v /= n;
    } else {
      const cx = ax + f / 2 - 0.5, cy = ay + f / 2 - 0.5, xi = Math.floor(cx), yi = Math.floor(cy), fx = cx - xi, fy = cy - yi;
      v = (at(xi, yi) * (1 - fx) + at(xi + 1, yi) * fx) * (1 - fy) + (at(xi, yi + 1) * (1 - fx) + at(xi + 1, yi + 1) * fx) * fy;
    }
    grid[ty * N + tx] = v;
  }
  const bl = new Float32Array(N * N);                                    // 3x3 blur tolerates a pixel of misregistration
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let a = 0, n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < N && yy < N) { a += grid[yy * N + xx]; n++; } } bl[y * N + x] = a / n; }
  let mean = 0; for (let i = 0; i < bl.length; i++) mean += bl[i]; mean /= bl.length;
  let nn = 0; for (let i = 0; i < bl.length; i++) { bl[i] -= mean; nn += bl[i] * bl[i]; } nn = Math.sqrt(nn) || 1;
  for (let i = 0; i < bl.length; i++) bl[i] /= nn;
  return { v: bl, aspect: bw / bh, density: sum / (bw * bh), x0, y0, x1, y1, bw, bh };
}

async function indexIcon(it) {
  const key = it.source + '|' + it.name, hit = _iconCache.get(key); if (hit && hit.svg === it.svg) return hit.item;
  let item = null;
  try {
    const cv = await ENV.svgToCanvas(sizeSvg(it.svg, ICON_R), ICON_R), d = cv.getContext('2d').getImageData(0, 0, ICON_R, ICON_R).data, cov = new Float32Array(ICON_R * ICON_R);
    for (let i = 0; i < cov.length; i++) cov[i] = d[i * 4 + 3] / 255;
    const f = covFeature(cov, ICON_R, ICON_R); if (f && f.bw >= 4 && f.bh >= 4) item = { source: it.source, name: it.name, svg: it.svg, f };
  } catch (e) { }
  _iconCache.set(key, { svg: it.svg, item });
  return item;
}

async function buildIconIndex(opts) {
  let list = []; try { list = Array.isArray(opts.icons) ? opts.icons : await loadLoadedIcons(); } catch (e) { list = []; }
  const items = [], prog = opts.progress || (() => { }), t0 = Date.now(), BUDGET = 8000, BATCH = 16;
  for (let i = 0; i < list.length; i += BATCH) {
    prog(`Preparing icons (${Math.min(i, list.length)}/${list.length})…`, 0.05 + 0.05 * (i / list.length));
    await ENV.yield();
    const got = await Promise.all(list.slice(i, i + BATCH).map(it => indexIcon(it).catch(() => null)));
    got.forEach(g => { if (g) items.push(g); });
    if (Date.now() - t0 > BUDGET) break;                                  // never hold the remake up: use what's ready (already-indexed icons are kept for next time)
  }
  return { items };
}
/* Background, time-sliced indexing: small batches, then hand the thread back. Remake never waits for the whole set;
   it uses whatever is ready (the list keeps growing while it runs). Computed shapes are saved so later runs skip the rendering. */
const _iconJob = { items: [], seen: new Set(), p: null, total: 0, done: 0, finished: false, at: 0 };
const _idle = () => new Promise(r => (typeof requestIdleCallback === 'function') ? requestIdleCallback(() => r(), { timeout: 150 }) : setTimeout(r, 0));
async function iconItemFor(it) {
  const key = it.source + '|' + it.name, hit = _iconCache.get(key);
  if (hit && hit.svg === it.svg) return hit.item;
  if (typeof iconDbGet === 'function') {
    try {
      const rec = await iconDbGet('rmf:' + key);
      if (rec && rec.len === it.svg.length && rec.f && rec.f.v) { const item = { source: it.source, name: it.name, svg: it.svg, f: Object.assign({}, rec.f, { v: Float32Array.from(rec.f.v) }) }; _iconCache.set(key, { svg: it.svg, item }); return item; }
    } catch (e) { }
  }
  const item = await indexIcon(it);
  if (item && typeof iconDbPut === 'function') { try { iconDbPut('rmf:' + key, { len: it.svg.length, f: Object.assign({}, item.f, { v: Array.from(item.f.v) }) }); } catch (e) { } }
  return item;
}
function startIconJob() {
  if (_iconJob.p) return _iconJob.p;
  _iconJob.finished = false; _iconJob.at = Date.now();
  _iconJob.p = (async () => {
    let list = []; try { list = await loadLoadedIcons(); } catch (e) { }
    _iconJob.total = list.length; _iconJob.done = 0;
    let t = Date.now();
    for (let i = 0; i < list.length; i += 8) {
      const got = await Promise.all(list.slice(i, i + 8).map(it => iconItemFor(it).catch(() => null)));
      got.forEach(g => { const k = g && g.source + '|' + g.name; if (g && !_iconJob.seen.has(k)) { _iconJob.seen.add(k); _iconJob.items.push(g); } });
      _iconJob.done = Math.min(list.length, i + 8);
      if (Date.now() - t > 30) { await _idle(); t = Date.now(); }
    }
  })().catch(() => { }).then(() => { _iconJob.finished = true; });
  return _iconJob.p;
}
async function getIconIndex(opts) {
  if (Array.isArray(opts.icons)) { const c = opts.iconCtx || (opts.iconCtx = {}); if (!c.p) c.p = buildIconIndex(opts); return c.p; }
  if (_iconJob.finished && Date.now() - _iconJob.at > 60000) _iconJob.p = null;            // pick up icons loaded since
  const p = startIconJob();
  if (!_iconJob.finished && opts.progress) opts.progress(_iconJob.total ? `Preparing icons (${_iconJob.done}/${_iconJob.total})…` : 'Preparing icons…', 0.06);
  await Promise.race([p, new Promise(r => setTimeout(r, 1500))]);                       // wait a moment at most, then go with what's ready
  return { items: _iconJob.items };
}
function warmIcons() { try { return startIconJob(); } catch (e) { return null; } }


/* paper colour around a small picture: the median of its outer ring (the picture itself may fill most of the box) */
function ringBg(P) {
  const ch = [[], [], []], add = (x, y) => { const j = (y * P.w + x) * 4; ch[0].push(P.d[j]); ch[1].push(P.d[j + 1]); ch[2].push(P.d[j + 2]); };
  for (let x = 0; x < P.w; x++) { add(x, 0); add(x, P.h - 1); } for (let y = 1; y < P.h - 1; y++) { add(0, y); add(P.w - 1, y); }
  return ch.map(a => { a.sort((u, v) => u - v); return a[a.length >> 1]; });
}

/* Does this picture box show one of the loaded icons? Returns an `image` element that carries the icon's SVG (recoloured, placed exactly), or null. */
function matchIcon(src, box, idx, minScore) {
  if (!idx || !idx.items.length) return null;
  const w = box.x1 - box.x0 + 1, h = box.y1 - box.y0 + 1; if (w < 10 || h < 10 || w > 420 || h > 420) return null;
  const pd = Math.max(4, Math.round(Math.min(w, h) * 0.15)), eb = { x0: Math.max(0, Math.floor(box.x0) - pd), y0: Math.max(0, Math.floor(box.y0) - pd), x1: Math.min(src.width - 1, Math.ceil(box.x1) + pd), y1: Math.min(src.height - 1, Math.ceil(box.y1) + pd) };
  const crop = cropCanvas(src, eb), P = getPix(crop), n = P.w * P.h, bg = ringBg(P), dd = new Uint8Array(n), hist = new Uint32Array(256);
  for (let i = 0, j = 0; i < n; i++, j += 4) { const v = Math.max(Math.abs(P.d[j] - bg[0]), Math.abs(P.d[j + 1] - bg[1]), Math.abs(P.d[j + 2] - bg[2])); dd[i] = v; hist[v]++; }
  let cum = 0, maxd = 0; for (let v = 0; v < 256; v++) { cum += hist[v]; if (cum >= n * 0.995) { maxd = v; break; } }
  if (maxd < 40) return null;
  const cov = new Float32Array(n); for (let i = 0; i < n; i++) cov[i] = Math.min(1, dd[i] / maxd);
  let r = 0, g = 0, b = 0, cnt = 0; const col = [];
  for (let i = 0, j = 0; i < n; i++, j += 4) if (cov[i] > 0.85) { r += P.d[j]; g += P.d[j + 1]; b += P.d[j + 2]; cnt++; col.push(j); }
  if (cnt < 6) return null;
  r /= cnt; g /= cnt; b /= cnt; let sp = 0; col.forEach(j => { sp = Math.max(sp, Math.abs(P.d[j] - r), Math.abs(P.d[j + 1] - g), Math.abs(P.d[j + 2] - b)); });
  const f = covFeature(cov, P.w, P.h); if (!f || f.bw < 8 || f.bh < 8) return null;
  let spread = 0; { let sq = 0; col.forEach(j => { sq += (P.d[j] - r) ** 2 + (P.d[j + 1] - g) ** 2 + (P.d[j + 2] - b) ** 2; }); spread = Math.sqrt(sq / (3 * cnt)); }
  if (spread > 38) return null;                                          // a flat-coloured glyph, not a photo or a gradient
  let best = null, bs = -9;
  for (const it of idx.items) {
    const la = Math.abs(Math.log(f.aspect / it.f.aspect)); if (la > 0.4) continue;
    let dot = 0; const a = f.v, c = it.f.v; for (let i = 0; i < a.length; i++) dot += a[i] * c[i];
    const sc = dot - 0.25 * la - 0.5 * Math.abs(f.density - it.f.density);
    if (sc > bs) { bs = sc; best = it; }
  }
  if (!best || bs < (minScore || ICON_MIN)) return null;
  const s = (f.bw / best.f.bw + f.bh / best.f.bh) / 2, size = ICON_R * s;
  const vx0 = eb.x0 + f.x0 - best.f.x0 * s, vy0 = eb.y0 + f.y0 - best.f.y0 * s, color = hex(r, g, b);
  return { type: 'image', box: { x0: vx0, y0: vy0, x1: vx0 + size - 1, y1: vy0 + size - 1 }, svg: colorizeSvg(best.svg, color), name: best.name, source: best.source, score: bs, z: 1 };
}

/* ═════════════ page-level settings: background, size, spacing, margins, numbering ═════════════ */
const PAGE_PRESETS = [['a4', 21, 29.7], ['letter', 21.59, 27.94], ['legal', 21.59, 35.56], ['tabloid', 27.94, 43.18], ['executive', 18.41, 26.67]];
const LINE_SPACINGS = [1, 1.15, 1.5, 2, 2.5, 3];                         // the choices in the editor's Line Spacing menu

/* Page size from the picture's proportions (a picture carries no physical size, so A4 wins the A-series tie). */
function detectPageSize(w, h) {
  const land = w > h, r = Math.max(w, h) / Math.min(w, h);
  let best = null;
  PAGE_PRESETS.forEach(p => { const pr = p[2] / p[1], d = Math.abs(r - pr) / pr; if (!best || d < best.d) best = { p, d }; });
  if (best && best.d < 0.02) { const key = best.p[0], pw = best.p[1], ph = best.p[2]; return land ? { key, w: ph, h: pw } : { key, w: pw, h: ph }; }
  return land ? { key: 'custom', w: +(A4_W_CM * r).toFixed(3), h: A4_W_CM } : { key: 'custom', w: A4_W_CM, h: +(A4_W_CM * r).toFixed(3) };
}

function solveLS3(rows, ys) {                                            // y = a + b*u + c*v (least squares)
  let s00 = 0, s01 = 0, s02 = 0, s11 = 0, s12 = 0, s22 = 0, t0 = 0, t1 = 0, t2 = 0;
  for (let i = 0; i < rows.length; i++) { const u = rows[i][0], v = rows[i][1], y = ys[i]; s00++; s01 += u; s02 += v; s11 += u * u; s12 += u * v; s22 += v * v; t0 += y; t1 += u * y; t2 += v * y; }
  const det = s00 * (s11 * s22 - s12 * s12) - s01 * (s01 * s22 - s12 * s02) + s02 * (s01 * s12 - s11 * s02);
  if (Math.abs(det) < 1e-9) return null;
  return [
    (t0 * (s11 * s22 - s12 * s12) - s01 * (t1 * s22 - s12 * t2) + s02 * (t1 * s12 - s11 * t2)) / det,
    (s00 * (t1 * s22 - s12 * t2) - t0 * (s01 * s22 - s12 * s02) + s02 * (s01 * t2 - t1 * s02)) / det,
    (s00 * (s11 * t2 - t1 * s12) - s01 * (s01 * t2 - t1 * s02) + t0 * (s01 * s12 - s11 * s02)) / det
  ];
}

/* Page background: a flat colour, or (when the page fades smoothly) a linear gradient like the editor's own. */
function detectBackground(P) {
  const W = P.w, H = P.h, N = 12, cells = [];
  for (let gy = 0; gy < N; gy++) for (let gx = 0; gx < N; gx++) {
    const x0 = Math.floor(gx * W / N), x1 = Math.floor((gx + 1) * W / N), y0 = Math.floor(gy * H / N), y1 = Math.floor((gy + 1) * H / N);
    if (x1 - x0 < 4 || y1 - y0 < 4) continue;
    cells.push({ u: (x0 + x1) / 2 / W, v: (y0 + y1) / 2 / H, c: estimateBg(P, x0, y0, x1, y1) });
  }
  const solid = { type: 'solid' };
  if (cells.length < 16) return solid;
  let use = cells, fit = null;
  for (let it = 0; it < 4; it++) {                                       // robust plane fit: panels, photos and text cells drop out
    const rows = use.map(c => [c.u, c.v]);
    fit = [0, 1, 2].map(ch => solveLS3(rows, use.map(c => c.c[ch])));
    if (fit.some(f => !f)) return solid;
    const res = cells.map(c => Math.max(...[0, 1, 2].map(k => Math.abs(c.c[k] - (fit[k][0] + fit[k][1] * c.u + fit[k][2] * c.v)))));
    const sorted = [...res].sort((a, b) => a - b), med = sorted[sorted.length >> 1], lim = Math.max(7, 2.5 * med);
    use = cells.filter((c, i) => res[i] <= lim);
    if (use.length < cells.length * 0.5) return solid;
  }
  let ch = 0, mag = 0;
  for (let c = 0; c < 3; c++) { const m = Math.hypot(fit[c][1], fit[c][2]); if (m > mag) { mag = m; ch = c; } }
  if (mag < 12) return solid;                                            // < 12 levels across the whole page = just a flat page
  let deg = Math.atan2(fit[ch][1] / W, -fit[ch][2] / H) * 180 / Math.PI; deg = (deg % 360 + 360) % 360;
  const snap = Math.round(deg / 45) * 45; if (Math.abs(deg - snap) <= 6) deg = snap % 360;
  const rad = deg * Math.PI / 180, ux = Math.sin(rad), uy = -Math.cos(rad), L = Math.abs(W * ux) + Math.abs(H * uy);
  const at = (x, y) => [0, 1, 2].map(c => fit[c][0] + fit[c][1] * (x / W) + fit[c][2] * (y / H));
  const c1 = at(W / 2 - ux * L / 2, H / 2 - uy * L / 2).map(v => clamp(v, 0, 255)), c2 = at(W / 2 + ux * L / 2, H / 2 + uy * L / 2).map(v => clamp(v, 0, 255));
  const k0 = ux / L, k1 = uy / L, dc = [c2[0] - c1[0], c2[1] - c1[1], c2[2] - c1[2]];
  let err = 0; use.forEach(c => { const t = (c.u * W - W / 2) * k0 + (c.v * H - H / 2) * k1 + 0.5; err += Math.max(...[0, 1, 2].map(i => Math.abs(c.c[i] - (c1[i] + dc[i] * t)))) ** 2; });
  if (Math.sqrt(err / use.length) > 8) return solid;                     // not a straight linear fade (vignette, texture...) -> flat
  // same picture either way; report it the way people write it (running left->right / top->bottom), like the editor's 135deg
  let a1 = c1, a2 = c2; if (deg >= 270 || deg < 90) { deg = (deg + 180) % 360; a1 = c2; a2 = c1; }
  return {
    type: 'gradient', c1: hex(a1[0], a1[1], a1[2]), c2: hex(a2[0], a2[1], a2[2]), angle: Math.round(deg),
    k0, k1, dc, W, H, delta(x, y) { const t = (x - W / 2) * k0 + (y - H / 2) * k1; return [dc[0] * t, dc[1] * t, dc[2] * t]; }
  };
}

/* A copy of the page with the gradient taken out, so every detector below sees one flat background. */
function flattenCanvas(P, info) {
  const W = P.w, H = P.h, out = ENV.mk(W, H), g = out.getContext('2d'), id = g.createImageData(W, H), d = id.data, s = P.d;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const j = (y * W + x) * 4, t = (x - W / 2) * info.k0 + (y - H / 2) * info.k1;
    d[j] = s[j] - info.dc[0] * t; d[j + 1] = s[j + 1] - info.dc[1] * t; d[j + 2] = s[j + 2] - info.dc[2] * t; d[j + 3] = 255;
  }
  g.putImageData(id, 0, 0); return out;
}

/* Line spacing as a multiple of the font size, snapped to what the editor's menu offers. */
function snapSpacing(r) { let b = LINE_SPACINGS[0]; LINE_SPACINGS.forEach(v => { if (Math.abs(v - r) < Math.abs(b - r)) b = v; }); return String(b); }

/* Box around everything that is real content (panels are backdrops, not content). */
function contentBounds(model) {
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0;
  model.elements.forEach(el => {
    if (el.type === 'rect' || !el.box) return;
    if (el.type === 'text' && el.text.replace(/\s/g, '').length < 2) return;
    x0 = Math.min(x0, el.box.x0); y0 = Math.min(y0, el.box.y0); x1 = Math.max(x1, el.box.x1); y1 = Math.max(y1, el.box.y1); n++;
  });
  return n ? { x0, y0, x1, y1 } : null;
}

/* Page numbers: the same number every page + 1, in the same corner. Returns null when there is no pattern. */
function decidePageNumbers(models, scales) {
  const total = models.length, cands = [];
  models.forEach((m, i) => { if (m.pnCand) cands.push({ i, c: m.pnCand }); });
  if (!cands.length) return null;
  const votes = {}; cands.forEach(o => { votes[o.c.pos] = (votes[o.c.pos] || 0) + 1; });
  const pos = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0], same = cands.filter(o => o.c.pos === pos);
  const offs = {}; same.forEach(o => { const k = o.c.num - o.i; offs[k] = (offs[k] || 0) + 1; });     // printed number minus page index stays constant
  const off = +Object.keys(offs).sort((a, b) => offs[b] - offs[a])[0], inl = same.filter(o => o.c.num - o.i === off);
  const first = inl[0].i, last = inl[inl.length - 1].i, span = last - first + 1;
  if (total >= 3 && (inl.length < 2 || inl.length < span * 0.5)) return null;
  const maj = key => inl.filter(o => o.c[key]).length * 2 > inl.length;
  const sizes = inl.map(o => o.c.sizePx * scales[o.i] * 0.75);
  return {
    adopted: new Set(inl.map(o => o.i)), pos, start: inl[0].c.num, pages: (first === 0 && last === total - 1) ? '' : (first === last ? String(first + 1) : (first + 1) + '-' + (last + 1)),
    size: String(clamp(Math.round(median(sizes)), 6, 48)), color: inl[0].c.color, highlight: inl[0].c.bgHex, formats: [maj('underline') ? 'underline' : '', maj('strike') ? 'strike' : ''].filter(Boolean)
  };
}

/* ═══════════════════════ page analysis ═══════════════════════ */
async function analyzePage(srcCanvas, opts) {
  opts = opts || {}; const prog = opts.progress || (() => { });
  const W = srcCanvas.width, H = srcCanvas.height, P0 = getPix(srcCanvas);
  const bgInfo = detectBackground(P0);                                                  // flat colour or linear gradient
  const grad = bgInfo.type === 'gradient';
  const flat = grad ? flattenCanvas(P0, bgInfo) : srcCanvas, P = grad ? getPix(flat) : P0;   // detectors see a flat page
  const bg = estimateBg(P, 0, 0, W, H), { mask, dist, thr } = buildMask(P, bg);
  const dl = (x, y) => grad ? bgInfo.delta(x, y) : [0, 0, 0];                           // gradient offset at a point
  const model = { W, H, bg, elements: [], pageBg: grad ? { type: 'gradient', c1: bgInfo.c1, c2: bgInfo.c2, angle: bgInfo.angle } : { type: 'solid', c1: hex(bg[0], bg[1], bg[2]) }, spacing: [] };
  const clean = ENV.mk(W, H); clean.getContext('2d').drawImage(flat, 0, 0);            // what OCR sees
  const bgCss = hex(bg[0], bg[1], bg[2]);
  prog('Finding pictures and panels…', 0.1);

  /* 1 ─ photos / illustrations */
  const photos = findPhotoZones(P, mask);
  const lthr = clamp(Math.round(thr * 0.5), 14, 40), lineMask = new Uint8Array(W * H);          // lines are read at half the text threshold so faint grid lines are not missed
  for (let i = 0; i < W * H; i++) lineMask[i] = dist[i] > lthr ? 1 : 0;
  photos.forEach(z => { for (let y = z.y0; y <= z.y1; y++) for (let x = z.x0; x <= z.x1; x++) { mask[y * W + x] = 0; lineMask[y * W + x] = 0; } });

  /* 1b ─ icons first: a flat-coloured glyph that matches an icon you've loaded is claimed before anything else can mistake it for text, a panel or a rule */
  const claimed = [];
  if (opts.icons !== false) {
    const idx = await getIconIndex(opts);
    if (idx.items.length) {
      prog('Matching icons…', 0.12);
      for (const gap of [2, 12]) {                                              // single glyphs, then glyphs made of separate parts (like < >)
        const cov = claimed.map(c => ({ x0: c.x0 - 3, y0: c.y0 - 3, x1: c.x1 + 3, y1: c.y1 + 3 }));
        const cands = findResidualInk(P, mask, cov, [], thr, gap * 4).filter(r => { const w = r.x1 - r.x0 + 1, h = r.y1 - r.y0 + 1; return Math.min(w, h) >= 24 && Math.max(w, h) <= 420; }).slice(0, 80);
        for (const r of cands) {
          const ic = matchIcon(srcCanvas, r, idx, 0.94); if (!ic) continue;
          model.elements.push(ic); claimed.push({ x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 });
          for (let y = Math.max(0, r.y0 - 2); y <= Math.min(H - 1, r.y1 + 2); y++) for (let x = Math.max(0, r.x0 - 2); x <= Math.min(W - 1, r.x1 + 2); x++) { mask[y * W + x] = 0; lineMask[y * W + x] = 0; }
        }
      }
    }
  }

  /* 2 ─ lines, tables, rules */
  prog('Detecting tables and rules…', 0.2);
  const minLen = Math.max(36, Math.round(W * 0.03)), maxThick = Math.max(6, Math.round(W * 0.006));
  /* a faint run only counts when it stands alone (text halos and shadows are never isolated); strong runs always count */
  const strictFrac = (r, horiz) => { let c = 0, n = 0; for (let b = r.b0; b <= r.b1; b++) for (let a = r.s0; a <= r.s1; a += 2) { n++; if (mask[horiz ? b * W + a : a * W + b]) c++; } return n ? c / n : 0; };
  const isolated = (r, horiz, m) => {
    for (const bb of [r.b0 - 3, r.b1 + 3]) {
      if (bb < 0 || bb >= (horiz ? H : W)) continue; let c = 0, n = 0;
      for (let a = r.s0; a <= r.s1; a += 2) { n++; if (m[horiz ? bb * W + a : a * W + bb]) c++; } if (n && c / n > 0.06) return false;
    }
    return true;
  };
  const toRun = r => ({ pos: (r.b0 + r.b1) / 2, s0: r.a0, s1: r.a1, t: r.b1 - r.b0 + 1, b0: r.b0, b1: r.b1 });
  const hr = bridgeRuns(findRuns(lineMask, W, H, minLen, maxThick).map(toRun).filter(r => strictFrac(r, true) >= 0.5 || isolated(r, true, lineMask)), 14, 2.5);
  const tm = transposeMask(mask, W, H), tlm = transposeMask(lineMask, W, H);
  const vr = bridgeRuns(findRuns(tlm, H, W, minLen * 0.6, maxThick).map(toRun).filter(r => strictFrac(r, false) >= 0.5 || isolated(r, false, lineMask)), 14, 2.5);
  const { tables, used } = detectTables(hr, vr, 6);
  const tblBoxes = tables.map(t => ({ x0: t.x0 - 2, y0: t.y0 - 2, x1: t.x1 + 2, y1: t.y1 + 2 }));

  /* 3 ─ flat coloured panels (outside tables / photos) */
  const panels = findPanels(P, bg, dist, thr).filter(p => !tblBoxes.some(t => boxesOverlap(p, t)) && !photos.some(z => boxesOverlap(p, z)) && !claimed.some(c => boxesOverlap(p, c)));
  panels.forEach(p => { const d = dl((p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2); model.elements.push({ type: 'rect', box: p, color: hex(p.color[0] + d[0], p.color[1] + d[1], p.color[2] + d[2]), z: 0 }); });

  /* 4 ─ pictures */
  for (const z of photos) {
    const ic = opts.icons === false ? null : matchIcon(srcCanvas, z, await getIconIndex(opts));
    if (ic) model.elements.push(ic);
    else model.elements.push({ type: 'image', box: z, canvas: cropCanvas(srcCanvas, z), z: 1 });
    fillRect(clean, z, bgCss);
  }

  claimed.forEach(c => fillRect(clean, { x0: c.x0 - 2, y0: c.y0 - 2, x1: c.x1 + 2, y1: c.y1 + 2 }, bgCss));
  /* 5 ─ tables */
  const worker = opts.worker || await getWorker(opts);
  let ti = 0;
  for (const t of tables) {
    prog(`Reading table ${++ti} of ${tables.length}…`, 0.25 + 0.25 * (ti / tables.length));
    const grid = buildGrid(t); if (!grid) continue;
    const thick = median([...t.hs, ...t.vs].map(l => l.t)), lc = (() => { const l = t.hs[0]; const j = (Math.round(l.pos) * W + Math.round((l.s0 + l.s1) / 2)) * 4, d = dl((l.s0 + l.s1) / 2, l.pos); return [P.d[j] + d[0], P.d[j + 1] + d[1], P.d[j + 2] + d[2]]; })();
    const tb = { type: 'table', box: { x0: t.x0, y0: t.y0, x1: t.x1, y1: t.y1 }, grid, border: { w: Math.max(1, thick), color: hex(lc[0], lc[1], lc[2]) }, cells: [], z: 2 };
    for (const c of grid.cells) {
      const ins = Math.ceil(thick) + 2, ib = { x0: c.x0 + ins, y0: c.y0 + ins, x1: c.x1 - ins, y1: c.y1 - ins };
      const cell = { r: c.r, c: c.c, rs: c.rs, cs: c.cs, w: c.x1 - c.x0, h: c.y1 - c.y0, fill: null, lines: [] };
      if (ib.x1 - ib.x0 < 6 || ib.y1 - ib.y0 < 6) { tb.cells.push(cell); continue; }
      const crop = cropCanvas(srcCanvas, ib), cp = getPix(crop), cbg = estimateBg(cp, 0, 0, cp.w, cp.h);
      const dd = dl((ib.x0 + ib.x1) / 2, (ib.y0 + ib.y1) / 2);
      if (Math.max(Math.abs(cbg[0] - bg[0] - dd[0]), Math.abs(cbg[1] - bg[1] - dd[1]), Math.abs(cbg[2] - bg[2] - dd[2])) > 14) cell.fill = hex(cbg[0], cbg[1], cbg[2]);
      const cm = buildMask(cp, cbg), ratio = cm.mask.reduce((a, v) => a + v, 0) / cm.mask.length;
      if (ratio > 0.002) {
        const sc = crop.height < 70 ? 3 : crop.height < 140 ? 2 : 1, big = cropCanvas(srcCanvas, ib, sc);
        if (0.299 * cbg[0] + 0.587 * cbg[1] + 0.114 * cbg[2] < 110) { const bg2 = big.getContext('2d'); bg2.save(); bg2.globalCompositeOperation = 'difference'; bg2.fillStyle = '#fff'; bg2.fillRect(0, 0, big.width, big.height); bg2.restore(); }   // light text on a dark fill
        enhanceForOcr(big);
        let ls = await ocr(worker, big, crop.height < 48 ? 7 : 6);
        ls = ls.filter(l => l.conf > 25);
        ls.forEach(l => { ['x0', 'x1'].forEach(k => l.bbox[k] = l.bbox[k] / sc + ib.x0); ['y0', 'y1'].forEach(k => l.bbox[k] = l.bbox[k] / sc + ib.y0); l.words.forEach(w => { ['x0', 'x1'].forEach(k => w.bbox[k] = w.bbox[k] / sc + ib.x0); ['y0', 'y1'].forEach(k => w.bbox[k] = w.bbox[k] / sc + ib.y0); }); });
        cell.lines = ls; cell.ib = ib;
      }
      tb.cells.push(cell);
    }
    model.elements.push(tb);
    fillRect(clean, { x0: t.x0 - 3, y0: t.y0 - 3, x1: t.x1 + 3, y1: t.y1 + 3 }, bgCss);
  }

  /* 6 ─ erase leftover rules from the OCR copy, keep them as rule candidates */
  const rules = hr.filter(l => !used.has(Object.assign({ o: 'h' }, l)) && !tblBoxes.some(t => boxesOverlap({ x0: l.s0, x1: l.s1, y0: l.pos, y1: l.pos }, t)));
  const looseH = hr.filter(l => !tables.some(t => t.hs.some(x => x.pos === l.pos && x.s0 === l.s0 && x.s1 === l.s1)));
  const ruleBoxes = looseH.map(l => ({ x0: l.s0, x1: l.s1, y0: l.b0, y1: l.b1, t: l.t }));
  const longRule = b => b.x1 - b.x0 >= W * 0.1;
  // a rule touching text (underline / strike-through) stays in the OCR image; only free-standing rules are erased
  const touchesText = b => {
    let ink = 0, tot = 0;
    for (const yy of [b.y0 - 4, b.y0 - 3, b.y0 - 2, b.y1 + 2, b.y1 + 3, b.y1 + 4]) { if (yy < 0 || yy >= H) continue; for (let x = b.x0; x <= b.x1; x += 2) { tot++; if (mask[yy * W + x]) ink++; } }
    const through = (() => { let c = 0, n = 0; for (const yy of [b.y0 - 1, b.y1 + 1]) { if (yy < 0 || yy >= H) continue; for (let x = b.x0; x <= b.x1; x += 2) { n++; if (mask[yy * W + x]) c++; } } return n ? c / n : 0; })();
    return tot && (ink / tot > 0.06 || through > 0.06);
  };
  ruleBoxes.forEach(b => { b.touch = touchesText(b); });
  ruleBoxes.filter(b => longRule(b) && !b.touch).forEach(b => fillRect(clean, { x0: b.x0 - 1, y0: b.y0 - 1, x1: b.x1 + 1, y1: b.y1 + 1 }, bgCss));
  const looseV = vr.filter(l => !tables.some(t => t.vs.some(x => x.pos === l.pos && x.s0 === l.s0 && x.s1 === l.s1)));
  const vRuleBoxes = looseV.filter(l => l.s1 - l.s0 > Math.max(60, H * 0.04)).map(l => ({ x0: l.b0, x1: l.b1, y0: l.s0, y1: l.s1, t: l.t }));
  vRuleBoxes.forEach(b => fillRect(clean, { x0: b.x0 - 1, y0: b.y0 - 1, x1: b.x1 + 1, y1: b.y1 + 1 }, bgCss));

  /* 7 ─ page text */
  prog('Reading text…', 0.55);
  const lum = c => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2], invert = box => {
    const g = clean.getContext('2d'); g.save(); g.globalCompositeOperation = 'difference'; g.fillStyle = '#ffffff';
    g.fillRect(Math.floor(box.x0), Math.floor(box.y0), Math.ceil(box.x1 - box.x0 + 1), Math.ceil(box.y1 - box.y0 + 1)); g.restore();
  };
  if (lum(bg) < 110) invert({ x0: 0, y0: 0, x1: W - 1, y1: H - 1 });                 // dark page: OCR wants dark-on-light
  else panels.forEach(p => { if (lum(p.color) < 100) invert(p); });                  // light-on-dark panels
  enhanceForOcr(clean);                                                               // even lighting, full-contrast ink
  const pageSc = W < 2200 ? Math.min(2, 2200 / W) : 1;                                // read small pages enlarged
  let lines = await ocrAt(worker, clean, 3, pageSc);
  prog('Double-checking uncertain text…', 0.6);
  {
    const weak = lines.filter(l => l.conf < 78 && l.conf >= 12 && /[A-Za-z0-9]/.test(l.text)).sort((a, b) => a.conf - b.conf).slice(0, 100);
    for (const l of weak) {
      try {
        const r = await rereadLine(worker, clean, l);
        if (r && r.conf > l.conf + 2 && r.text.replace(/\s/g, '').length >= 0.5 * l.text.replace(/\s/g, '').length) { l.text = r.text; l.words = r.words; l.conf = r.conf; }
      } catch (e) { console.warn('Remake: re-read skipped', e); }                    // never let a re-read stop the remake
    }
  }
  lines = lines.filter(l => l.conf > 30 || /[0-9=+]/.test(l.text));
  lines = lines.filter(l => {                                                           // "- - - -", "_____", "......" are lines, not text
    const w = l.bbox.x1 - l.bbox.x0, h = l.bbox.y1 - l.bbox.y0 + 1;
    if (!(/^[\s\-_—–‒―=~.·•*|‑¯°]+$/.test(l.text) && l.text.replace(/\s/g, '').length >= 3 && w >= 6 * h)) return true;
    const m = measureRule(P, lineMask, { x0: l.bbox.x0 - 2, x1: l.bbox.x1 + 2, y0: l.bbox.y0 - 3, y1: l.bbox.y1 + 3 }, dl);
    if (m && m.thick <= maxThick + 2) model.elements.push(ruleEl(m));
    return false;
  });

  // underline / strikethrough / rule classification
  const textRules = [];
  ruleBoxes.forEach(rb => {
    const rw = rb.x1 - rb.x0 + 1;
    const hit = lines.find(l => {
      const lw = l.bbox.x1 - l.bbox.x0, lh = l.bbox.y1 - l.bbox.y0, ov = Math.min(rb.x1, l.bbox.x1) - Math.max(rb.x0, l.bbox.x0);
      return ov >= 0.7 * lw && rw <= lw * 1.15 + 12 && rb.y0 >= l.bbox.y0 - lh * 0.1 && rb.y0 <= l.bbox.y1 + lh * 0.55;
    });
    if (hit) {
      const lh = hit.bbox.y1 - hit.bbox.y0, rel = (rb.y0 - hit.bbox.y0) / Math.max(1, lh);
      if (rel > 0.3 && rel < 0.62) hit.strike = true; else if (rel >= 0.62) hit.underline = true;
    } else if (longRule(rb) && !lines.some(l => boxesOverlap(rb, l.bbox, 0))) textRules.push(rb);
  });
  textRules.forEach(rb => {
    const m = measureRule(P, lineMask, rb, dl);
    if (m) { model.elements.push(ruleEl(m)); return; }
    const j = (Math.round((rb.y0 + rb.y1) / 2) * W + Math.round((rb.x0 + rb.x1) / 2)) * 4;
    model.elements.push({ type: 'rule', box: rb, color: hex(P.d[j], P.d[j + 1], P.d[j + 2]), thick: rb.t, z: 3 });
  });
  vRuleBoxes.filter(rb => !lines.some(l => boxesOverlap(rb, l.bbox, 0))).forEach(rb => { const j = (Math.round((rb.y0 + rb.y1) / 2) * W + Math.round((rb.x0 + rb.x1) / 2)) * 4; model.elements.push({ type: 'rule', box: rb, color: hex(P.d[j], P.d[j + 1], P.d[j + 2]), thick: rb.t, vertical: true, z: 3 }); });

  /* 7a ─ the page-wide pass often skips a lone number, so read the top and bottom strips on their own */
  const pnBand = H * 0.1, pnIsNum = l => /^\d{1,3}$/.test(l.text.replace(/\s/g, '')), pnInBand = l => l.bbox.y1 < pnBand || l.bbox.y0 > H - pnBand;
  if (!lines.some(l => pnIsNum(l) && pnInBand(l))) {
    for (const [by0, by1] of [[Math.floor(H - pnBand), H], [0, Math.ceil(pnBand)]]) {
      const sc = 2, strip = cropCanvas(clean, { x0: 0, y0: by0, x1: W - 1, y1: by1 - 1 }, sc);
      const found = []; let stripLines = [];
      try { stripLines = await ocr(worker, strip, 6); } catch (e) { console.warn('Remake: page-number strip skipped', e); }   // never let this stop the remake
      stripLines.forEach(l => {                                       // block mode: sparse mode drops a lone digit
        if (pnIsNum(l)) { found.push(l); return; }
        const ws = l.words, h = l.bbox.y1 - l.bbox.y0;                                   // or a number parked at the far end of a header row
        if (ws.length < 2) return;
        [[0, ws[1].bbox.x0 - ws[0].bbox.x1], [ws.length - 1, ws[ws.length - 1].bbox.x0 - ws[ws.length - 2].bbox.x1]].forEach(([a, gap]) => {
          if (/^\d{1,3}$/.test(ws[a].text) && gap > 2.5 * h) found.push({ text: ws[a].text, conf: ws[a].conf, bbox: Object.assign({}, ws[a].bbox), words: [ws[a]], baseline: null, para: 'pn' });
        });
      });
      found.splice(0, found.length, ...found.filter(l => l.conf > 40));
      found.forEach(l => { ['x0', 'x1'].forEach(k => l.bbox[k] = l.bbox[k] / sc); ['y0', 'y1'].forEach(k => l.bbox[k] = l.bbox[k] / sc + by0); });
      const ok = found.filter(l => !lines.some(o => boxesOverlap(o.bbox, l.bbox, 0)));
      if (ok.length) { lines.push(ok[0]); break; }
    }
  }

  /* 7b ─ a lone number in the top / bottom band may be the page number (the editor can draw those itself) */
  let pnLine = null;
  {
    const band = pnBand, hit = lines.filter(l => /^\d{1,3}$/.test(l.text.replace(/\s/g, '')) && (l.bbox.y1 < band || l.bbox.y0 > H - band));
    if (hit.length) { hit.sort((a, b) => Math.min(a.bbox.y0, H - a.bbox.y1) - Math.min(b.bbox.y0, H - b.bbox.y1)); pnLine = hit[0]; lines = lines.filter(l => l !== pnLine); }
  }

  /* 7c ─ anything the page-wide pass skipped: read it on its own, and keep what can't be read as a pixel-exact picture */
  prog('Checking for missed items…', 0.64);
  try {
    const medLh = median(lines.map(l => l.bbox.y1 - l.bbox.y0 + 1)) || 20, covers = [];
    const bodyLh = median(lines.filter(l => l.text.replace(/\s/g, '').length >= 5).map(l => l.bbox.y1 - l.bbox.y0 + 1)) || medLh;   // height of real text, not of stray glyphs
    if (opts.icons !== false) {                                                         // a short, doubtful "word" that is taller than the text is probably an icon
      const idx = await getIconIndex(opts);
      if (idx.items.length) lines = lines.filter(l => {
        const t = l.text.replace(/\s/g, ''), h = l.bbox.y1 - l.bbox.y0 + 1;
        if (t.length > 4 || !(h >= 1.15 * bodyLh || l.conf < 60)) return true;
        const ic = matchIcon(srcCanvas, l.bbox, idx, ICON_MIN);
        if (ic) { model.elements.push(ic); covers.push({ x0: l.bbox.x0 - 4, y0: l.bbox.y0 - 4, x1: l.bbox.x1 + 4, y1: l.bbox.y1 + 4 }); return false; }   // covered, so the missed-ink pass won't add it again
        return true;
      });
    }
    const addCover = (b, pd) => covers.push({ x0: b.x0 - pd, y0: b.y0 - pd, x1: b.x1 + pd, y1: b.y1 + pd });
    lines.forEach(l => addCover(l.bbox, Math.max(3, Math.round((l.bbox.y1 - l.bbox.y0) * 0.3))));
    if (pnLine) addCover(pnLine.bbox, 4);
    tblBoxes.forEach(b => addCover(b, 4)); ruleBoxes.forEach(b => addCover(b, 3)); vRuleBoxes.forEach(b => addCover(b, 3));
    const found = findResidualInk(P, mask, covers, panels, thr, medLh).slice(0, 40);
    let ri = 0;
    const dropInside = b => { lines = lines.filter(l => { const ox = Math.min(l.bbox.x1, b.x1) - Math.max(l.bbox.x0, b.x0), oy = Math.min(l.bbox.y1, b.y1) - Math.max(l.bbox.y0, b.y0), a = (l.bbox.x1 - l.bbox.x0) * (l.bbox.y1 - l.bbox.y0); return !(ox > 0 && oy > 0 && a > 0 && ox * oy / a >= 0.8); }); };   // text already inside a picture is part of it
    for (const r of found) {
      prog('Checking for missed items…', 0.64 + 0.04 * (++ri / found.length)); await ENV.yield();
      const w = r.x1 - r.x0 + 1, h = r.y1 - r.y0 + 1, pd = 6;
      const box = { x0: Math.max(0, r.x0 - pd), y0: Math.max(0, r.y0 - pd), x1: Math.min(W - 1, r.x1 + pd), y1: Math.min(H - 1, r.y1 + pd) };
      if (h <= maxThick + 4 && w >= Math.max(30, 8 * h)) {                               // a thin, wide mark is a line (solid, dashed or dotted)
        const m = measureRule(P, lineMask, r, dl);
        if (m && m.thick <= maxThick + 2) { model.elements.push(ruleEl(m)); continue; }
      }
      if (opts.icons !== false && h >= 10 && w >= 10) {
        const ic = matchIcon(srcCanvas, r, await getIconIndex(opts));
        if (ic) { model.elements.push(ic); dropInside(r); continue; }
      }
      let got = [];
      if (h >= 8 && w >= 8) {
        try {
          got = (await ocrRegion(worker, clean, box, h <= 90 ? 7 : 6, 48)).filter(l => {
            const t = l.text.replace(/\s/g, ''), an = (t.match(/[A-Za-z0-9]/g) || []).length;
            return an >= 1 && an >= 0.5 * t.length && l.conf >= (t.length <= 1 ? 80 : 55);
          });
        } catch (e) { got = []; }
      }
      if (!got.length && !pnLine && h <= 90 && w <= 160 && (r.y1 < H * 0.1 || r.y0 > H * 0.9)) {         // a faint lone digit in the top/bottom margin: the page number
        try {
          await worker.setParameters({ tessedit_char_whitelist: '0123456789' });
          const d = (await ocrRegion(worker, clean, box, 10, 60)).filter(l => /^\d{1,3}$/.test(l.text.replace(/\s/g, '')) && l.conf >= 50);
          if (d.length) { pnLine = d[0]; pnLine.para = 'pn'; continue; }
        } catch (e) { } finally { try { await worker.setParameters({ tessedit_char_whitelist: '' }); } catch (e) { } }
      }
      if (got.length) got.forEach(l => { l.para = 'rc' + ri; lines.push(l); });
      else if (r.ink >= 20) {
        const ib = { x0: Math.max(0, r.x0 - 2), y0: Math.max(0, r.y0 - 2), x1: Math.min(W - 1, r.x1 + 2), y1: Math.min(H - 1, r.y1 + 2) };
        model.elements.push({ type: 'image', box: ib, canvas: cropCanvas(srcCanvas, ib), z: 1 }); dropInside(ib);
      }
    }
  } catch (e) { console.warn('Remake: missed-item check skipped', e); }

  { // merge raster pictures that touch or overlap into one crop
    let merged = true;
    while (merged) {
      merged = false;
      const imgs = model.elements.filter(e => e.type === 'image' && !e.svg);
      outer: for (let i = 0; i < imgs.length; i++) for (let j = i + 1; j < imgs.length; j++) {
        const a = imgs[i].box, b = imgs[j].box;
        if (boxesOverlap({ x0: a.x0 - 4, y0: a.y0 - 4, x1: a.x1 + 4, y1: a.y1 + 4 }, b, 0)) {
          const u = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
          imgs[i].box = u; imgs[i].canvas = cropCanvas(srcCanvas, u);
          model.elements.splice(model.elements.indexOf(imgs[j]), 1); merged = true; break outer;
        }
      }
    }
  }

  /* 8 ─ maths vs text */
  const mathLines = new Set();
  lines.forEach((l, i) => {
    const neighbours = lines.some((o, k) => k !== i && Math.abs((o.bbox.x0 + o.bbox.x1) / 2 - (l.bbox.x0 + l.bbox.x1) / 2) < 0.25 * Math.max(o.bbox.x1 - o.bbox.x0, l.bbox.x1 - l.bbox.x0) &&
      Math.abs(o.bbox.y1 - l.bbox.y0) < (l.bbox.y1 - l.bbox.y0) * 0.5 && (o.bbox.x1 - o.bbox.x0) < W * 0.25 && (l.bbox.x1 - l.bbox.x0) < W * 0.25 && !/[A-Za-z]{4,}/.test(o.text + l.text));
    l.math = mathScore(l, l.conf, neighbours); if (l.math >= 0.55) mathLines.add(l);
  });
  // group adjacent math lines into one region
  const mathRegions = [];
  [...mathLines].sort((a, b) => a.bbox.y0 - b.bbox.y0).forEach(l => {
    const r = mathRegions.find(m => l.bbox.y0 <= m.y1 + (l.bbox.y1 - l.bbox.y0) * 0.6 && l.bbox.x0 < m.x1 + 40 && l.bbox.x1 > m.x0 - 40);
    if (r) { r.x0 = Math.min(r.x0, l.bbox.x0); r.y0 = Math.min(r.y0, l.bbox.y0); r.x1 = Math.max(r.x1, l.bbox.x1); r.y1 = Math.max(r.y1, l.bbox.y1); r.lines.push(l); }
    else mathRegions.push({ x0: l.bbox.x0, y0: l.bbox.y0, x1: l.bbox.x1, y1: l.bbox.y1, lines: [l] });
  });
  for (const r of mathRegions) {
    const pad = 3, box = { x0: Math.max(0, r.x0 - pad), y0: Math.max(0, r.y0 - pad), x1: Math.min(W - 1, r.x1 + pad), y1: Math.min(H - 1, r.y1 + pad) };
    const el = { type: 'math', box, canvas: cropCanvas(srcCanvas, box), guess: r.lines.map(l => l.text).join(' '), z: 4, display: Math.abs((box.x0 + box.x1) / 2 - W / 2) < W * 0.12 && r.lines.length === 1 };
    if (typeof opts.mathToLatex === 'function') { try { const ltx = await opts.mathToLatex(el.canvas, el.guess); if (ltx) el.latex = ltx; } catch (e) { } }
    model.elements.push(el);
  }

  /* 9 ─ text: font identification + placement */
  const textLines = lines.filter(l => !mathLines.has(l));
  prog('Identifying fonts…', 0.7);
  // paragraphs = Tesseract's grouping, merged by key
  const groups = new Map(); textLines.forEach(l => { if (!groups.has(l.para)) groups.set(l.para, []); groups.get(l.para).push(l); });
  let gi = 0, bodyF = null;
  for (const [, g] of groups) {
    prog('Identifying fonts…', 0.7 + 0.25 * (++gi / groups.size)); await ENV.yield();
    g.sort((a, b) => a.bbox.y0 - b.bbox.y0);
    const sample = g.filter(l => l.text.replace(/\s/g, '').length >= 5 && l.bbox.x1 - l.bbox.x0 >= 40).sort((a, b) => b.text.length - a.text.length).slice(0, 4)
      .map(l => ({ text: l.text, canvas: cropCanvas(srcCanvas, { x0: l.bbox.x0 - 1, y0: l.bbox.y0 - 1, x1: l.bbox.x1 + 1, y1: l.bbox.y1 + 1 }) }));
    let f = { font: 'Open Sans', weight: 400, style: 'normal' };
    if (sample.length) f = await matchFont(sample, false);
    if (g.length >= (bodyF ? bodyF.n : 1)) bodyF = { n: g.length, f };
    const gEls = [], paraId = 'p' + gi, sizes = g.map(l => fitSize(l.text, f.font, f.weight, f.style, l.bbox.x1 - l.bbox.x0));
    const okSizes = sizes.filter((s, i) => g[i].text.replace(/\s/g, '').length >= 5 && s > 3 && s < 400).sort((a, b) => a - b);
    let med = median(okSizes);
    if (okSizes.length >= 3 && okSizes[okSizes.length - 1] / okSizes[0] > 1.06) med = okSizes[Math.floor((okSizes.length - 1) * 0.25)];   // justified paragraph: stretched lines read too big
    g.forEach((l, i) => {
      const len = l.text.replace(/\s/g, '').length, own = (len >= 4 && sizes[i] > 0 && sizes[i] < 400) ? sizes[i] : 0, size = (own && (!med || okSizes.length < 3 || Math.abs(own / med - 1) <= 0.06)) ? own : (med || sizes[i]);
      const col = inkColor(srcCanvas, l.bbox), met = fontMetrics(f.font, f.weight, f.style, size);
      let baseY; const hasDesc = /[gjpqy,;()\[\]{}|]/.test(l.text);
      if (l.baseline && l.baseline.has_baseline) baseY = (l.baseline.y0 + l.baseline.y1) / 2;
      else baseY = l.bbox.y1 - (hasDesc ? 0.22 * size : 0.02 * size);
      const tel = { type: 'text', para: paraId, text: l.text, box: l.bbox, font: f.font, weight: f.weight, fstyle: f.style, size, color: hex(col.ink[0], col.ink[1], col.ink[2]), underline: !!l.underline, strike: !!l.strike, baseY, met, z: 5 };
      if (l.words && l.words.length >= 2) {                                                  // words in different colours (a name in two shades, one highlighted word)
        const wc = l.words.map(w => { const b = { x0: Math.floor(w.bbox.x0), y0: Math.floor(w.bbox.y0), x1: Math.ceil(w.bbox.x1), y1: Math.ceil(w.bbox.y1) }; return (b.x1 - b.x0 >= 2 && b.y1 - b.y0 >= 2) ? inkColor(srcCanvas, b).ink : null; });
        const same = (a, b) => !a || !b || Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])) < 45;
        const runs = []; l.words.forEach((w, k) => { const c = wc[k], last = runs[runs.length - 1]; if (last && same(last.c, c)) { last.words.push(w); if (!last.c) last.c = c; } else runs.push({ c, words: [w] }); });
        if (runs.length > 1 && runs.length <= 6) tel.runs = runs.map((r, k) => ({ text: joinWords(r.words) + (k < runs.length - 1 && !/^[,.;:!?%)\]]/.test(runs[k + 1].words[0].text) ? ' ' : ''), color: r.c ? hex(r.c[0], r.c[1], r.c[2]) : tel.color }));
      }
      model.elements.push(tel); gEls.push(tel);
    });
    // baseline-to-baseline distance of neighbouring lines in one paragraph, relative to the font size
    if (med > 0) for (let i = 1; i < gEls.length; i++) {
      const a = gEls[i - 1], b = gEls[i], r = (b.baseY - a.baseY) / med;
      if (r > 0.9 && r < 3.2 && Math.abs(a.box.x0 - b.box.x0) < W * 0.5) model.spacing.push(r);
    }
  }
  if (pnLine) {                                                                          // style the page-number candidate like the rest of the page
    const f = bodyF ? bodyF.f : { font: 'Open Sans', weight: 400, style: 'normal' }, h = pnLine.bbox.y1 - pnLine.bbox.y0, size = clamp(h / 0.72, 6, 200);
    const col = inkColor(srcCanvas, pnLine.bbox), met = fontMetrics(f.font, 400, 'normal', size), cx = (pnLine.bbox.x0 + pnLine.bbox.x1) / 2 / W;
    const color = hex(col.ink[0], col.ink[1], col.ink[2]);
    const el = { type: 'text', para: 'pn', text: pnLine.text, box: pnLine.bbox, font: f.font, weight: 400, fstyle: 'normal', size, color, underline: !!pnLine.underline, strike: !!pnLine.strike, baseY: pnLine.bbox.y1, met, z: 5 };
    model.pnCand = { el, num: parseInt(pnLine.text.replace(/\s/g, ''), 10), pos: (pnLine.bbox.y1 < H / 2 ? 'top' : 'bottom') + '-' + (cx < 0.36 ? 'left' : cx > 0.64 ? 'right' : 'center'), sizePx: size, color, bgHex: hex(col.bg[0], col.bg[1], col.bg[2]), underline: !!pnLine.underline, strike: !!pnLine.strike };
  }
  prog('Building document…', 0.97);
  return model;
}

/* ═══════════════════════ HTML generation ═══════════════════════ */
function dataUrl(canvas, forcePng) {
  const px = canvas.width * canvas.height;
  if (!forcePng && px > 20000) return canvas.toDataURL('image/jpeg', 0.9);
  return canvas.toDataURL('image/png');
}

function cellHtml(cell, fontsUsed) {
  let inner = '', style = '';
  if (cell.fill) style += `background:${cell.fill};`;
  if (cell.lines && cell.lines.length && cell.ib) {
    const ls = cell.lines, x0 = Math.min(...ls.map(l => l.bbox.x0)), x1 = Math.max(...ls.map(l => l.bbox.x1)), y0 = Math.min(...ls.map(l => l.bbox.y0)), y1 = Math.max(...ls.map(l => l.bbox.y1));
    const cl = cell.ib.x0, cr = cell.ib.x1, ct = cell.ib.y0, cb = cell.ib.y1, gl = x0 - cl, gr = cr - x1, gt = y0 - ct, gb = cb - y1;
    const f = cell.font || { font: 'Open Sans', weight: 400, style: 'normal' }; fontsUsed.add(f.font);
    const size = cell.size;
    let al = 'left'; if (gl > 8 && gr > 8 && Math.abs(gl - gr) < 0.15 * (cr - cl)) al = 'center'; else if (gr < 8 && gl > gr * 3) al = 'right';
    const va = (gt < gb * 0.5) ? 'top' : (gb < gt * 0.5 ? 'bottom' : 'middle');
    style += `text-align:${al};vertical-align:${va};padding:${va === 'top' ? Math.max(0, gt) : 0}px ${al === 'right' ? Math.max(0, gr) : 0}px ${va === 'bottom' ? Math.max(0, gb) : 0}px ${al === 'left' ? Math.max(0, gl) : 0}px;`;
    const col = cell.color || '#000000';
    inner = `<span style="font-family:'${f.font}';font-size:${(size * 0.75).toFixed(1)}pt;font-weight:${f.weight};font-style:${f.style};color:${col};${cell.underline ? 'text-decoration:underline;' : ''}">${ls.map(l => esc(l.text)).join('<br>')}</span>`;
  } else style += 'padding:0;';
  return { inner, style };
}

async function finishTableText(model, srcCanvas) {
  for (const el of model.elements) {
    if (el.type !== 'table') continue;
    for (const cell of el.cells) {
      if (!cell.lines || !cell.lines.length) continue;
      const sample = cell.lines.filter(l => l.text.replace(/\s/g, '').length >= 4).sort((a, b) => b.text.length - a.text.length).slice(0, 2)
        .map(l => ({ text: l.text, canvas: cropCanvas(srcCanvas, { x0: l.bbox.x0 - 1, y0: l.bbox.y0 - 1, x1: l.bbox.x1 + 1, y1: l.bbox.y1 + 1 }) }));
      cell.font = sample.length ? await matchFont(sample, false) : { font: 'Open Sans', weight: 400, style: 'normal' };
      const sizes = cell.lines.map(l => fitSize(l.text, cell.font.font, cell.font.weight, cell.font.style, l.bbox.x1 - l.bbox.x0)).filter(s => s > 3 && s < 300);
      cell.size = median(sizes) || 14;
      const c = inkColor(srcCanvas, { x0: Math.min(...cell.lines.map(l => l.bbox.x0)), y0: Math.min(...cell.lines.map(l => l.bbox.y0)), x1: Math.max(...cell.lines.map(l => l.bbox.x1)), y1: Math.max(...cell.lines.map(l => l.bbox.y1)) });
      cell.color = hex(c.ink[0], c.ink[1], c.ink[2]);
    }
  }
}

function modelToHtml(model, pageWpx, pageHpx, mg) {
  const k = pageWpx / model.W, fonts = new Set(), out = [];
  const px = v => (v * k).toFixed(2) + 'px';
  const els = [...model.elements].sort((a, b) => a.z - b.z || a.box.y0 - b.box.y0);
  for (const el of els) {
    const b = el.box;
    if (el.type === 'rect') {
      out.push(`<div data-remake="panel" contenteditable="false" style="position:absolute;left:${px(b.x0)};top:${px(b.y0)};width:${px(b.x1 - b.x0 + 1)};height:${px(b.y1 - b.y0 + 1)};background:${el.color};"></div>`);
    } else if (el.type === 'image') {
      if (el.svg) { out.push(`<img data-remake="icon" alt="${esc(el.name).replace(/"/g, '&quot;')}" src="data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(el.svg)))}" style="position:absolute;left:${px(b.x0)};top:${px(b.y0)};width:${px(b.x1 - b.x0 + 1)};height:${px(b.y1 - b.y0 + 1)};max-width:none;">`); continue; }
      out.push(`<img data-remake="image" alt="" src="${dataUrl(el.canvas)}" style="position:absolute;left:${px(b.x0)};top:${px(b.y0)};width:${px(b.x1 - b.x0 + 1)};height:${px(b.y1 - b.y0 + 1)};">`);
    } else if (el.type === 'rule') {
      if (el.vertical) out.push(`<div data-remake="rule" contenteditable="false" style="position:absolute;left:${px(b.x0)};top:${px(b.y0)};width:${px(b.x1 - b.x0 + 1)};height:${px(b.y1 - b.y0 + 1)};background:${el.color};"></div>`);
      else {
        const th = Math.max(1, Math.round(el.thick * k)), pos = `position:absolute;margin:0;left:${px(b.x0)};top:${px(b.y0)};width:${px(b.x1 - b.x0 + 1)};`;
        if (el.grad) out.push(`<hr data-remake="rule" style="${pos}border:none;height:${th}px;border-radius:${th}px;background:linear-gradient(90deg,${el.grad[0]},${el.grad[1]});">`);
        else out.push(`<hr data-remake="rule"${el.style && el.style !== 'solid' ? ` data-hr-line-style="${el.style}"` : ''} style="${pos}border:none;border-top:${th}px ${el.style || 'solid'} ${el.color};height:0;">`);
      }
    } else if (el.type === 'math') {
      if (el.latex && root.katex) {
        let h = ''; try { h = root.katex.renderToString(el.latex, { throwOnError: false, displayMode: !!el.display }); } catch (e) { }
        if (h) { out.push(`<div class="latex-${el.display ? 'block' : 'inline'}" data-remake="math" data-latex-src="${esc(el.latex).replace(/"/g, '&quot;')}" contenteditable="false" style="position:absolute;left:${px(b.x0)};top:${px(b.y0)};">${h}</div>`); continue; }
      }
      out.push(`<img data-remake="math" data-math-guess="${esc(el.guess).replace(/"/g, '&quot;')}" alt="${esc(el.guess).replace(/"/g, '&quot;')}" src="${dataUrl(el.canvas, true)}" style="position:absolute;left:${px(b.x0)};top:${px(b.y0)};width:${px(b.x1 - b.x0 + 1)};height:${px(b.y1 - b.y0 + 1)};">`);
    } else if (el.type === 'table') {
      const g = el.grid, bw = Math.max(1, Math.round(el.border.w * k)), colW = g.xs.slice(1).map((x, i) => (x - g.xs[i]) * k), rowH = g.ys.slice(1).map((y, i) => (y - g.ys[i]) * k);
      let h = `<table data-remake="table" style="position:absolute;left:${px(g.xs[0])};top:${px(g.ys[0])};border-collapse:collapse;table-layout:fixed;width:${(colW.reduce((a, v) => a + v, 0)).toFixed(2)}px;"><colgroup>${colW.map(w => `<col style="width:${w.toFixed(2)}px">`).join('')}</colgroup><tbody>`;
      for (let r = 0; r < g.R; r++) {
        h += `<tr style="height:${rowH[r].toFixed(2)}px">`;
        el.cells.filter(c => c.r === r).sort((a, c) => a.c - c.c).forEach(c => {
          const ch = cellHtml(c, fonts);
          h += `<td${c.cs > 1 ? ` colspan="${c.cs}"` : ''}${c.rs > 1 ? ` rowspan="${c.rs}"` : ''} style="border:${bw}px solid ${el.border.color};box-sizing:border-box;overflow:hidden;${ch.style}">${ch.inner || '&nbsp;'}</td>`;
        });
        h += '</tr>';
      }
      out.push(h + '</tbody></table>');
    } else if (el.type === 'text') {
      fonts.add(el.font);
      const size = el.size * k, L = Math.round(size * 1.35 * 100) / 100, baseInBox = (L - (el.met.asc + el.met.desc) * k / (1) * (size / (el.size * k)) * 0) / 1;
      // baseline offset inside a line box of height L (content area centred): half-leading + ascent
      const asc = el.met.asc * k, desc = el.met.desc * k, half = (L - (asc + desc)) / 2, top = el.baseY * k - (half + asc);
      let fit = '';
      if (/\S\s+\S/.test(el.text) && !el.underline) {
        const mg2 = ENV.mk(8, 8).getContext('2d'); mg2.font = `${el.fstyle} ${el.weight} ${el.size}px "${el.font}"`;
        const nat = mg2.measureText(el.text).width, bw = el.box.x1 - el.box.x0 + 1;
        if (nat > 0 && nat < bw * 0.985 && nat > bw * 0.7) fit = `width:${px(bw)};text-align:justify;text-align-last:justify;`;   // spread the gaps to the original line width
      }
      out.push(`<div data-remake="text" data-p="${el.para}" style="position:absolute;left:${px(el.box.x0)};top:${top.toFixed(2)}px;${fit}height:${L}px;line-height:${L}px;white-space:nowrap;"><span style="font-family:'${el.font}';font-size:${(size * 0.75).toFixed(2)}pt;font-weight:${el.weight};font-style:${el.fstyle};color:${el.color};${el.underline || el.strike ? 'text-decoration:' + [el.underline ? 'underline' : '', el.strike ? 'line-through' : ''].filter(Boolean).join(' ') + ';' : ''}">${el.runs ? el.runs.map(r => `<span style="color:${r.color}">${esc(r.text)}</span>`).join('') : esc(el.text)}</span></div>`);
    }
  }
  const layer = out.join(''), h0 = Math.floor(pageHpx - 4);
  if (!mg || !(mg.l || mg.t || mg.r || mg.b))
    return { html: `<div data-remake="page" style="position:relative;width:${pageWpx.toFixed(1)}px;height:${h0}px;overflow:hidden;">${layer}</div>`, fonts: [...fonts] };
  /* The editor pads each page by its margins and .page-content is the box inside them. The in-flow wrapper is exactly that box
     (so nothing overflows or paginates); the layer inside is pulled back out to the page corner so every coordinate stays
     relative to the paper edge, and overflow:clip + a clip margin keeps the margin zone visible without adding scroll height. */
  const cw = Math.max(1, pageWpx - mg.l - mg.r), ch = Math.max(1, Math.floor(pageHpx - mg.t - mg.b - 4)), clip = Math.ceil(Math.max(mg.l, mg.r, mg.t, mg.b) + 4);
  return { html: `<div data-remake="page" style="position:relative;width:${cw.toFixed(1)}px;height:${ch}px;overflow:hidden;overflow:clip;overflow-clip-margin:${clip}px;"><div data-remake="layer" style="position:absolute;left:${(-mg.l).toFixed(2)}px;top:${(-mg.t).toFixed(2)}px;width:${pageWpx.toFixed(1)}px;height:${h0}px;overflow:hidden;">${layer}</div></div>`, fonts: [...fonts] };
}

/* ═══════════════════════ document assembly ═══════════════════════ */
async function remakeDocument(canvases, opts) {
  opts = opts || {}; opts.iconCtx = opts.iconCtx || {}; const prog = opts.onProgress || (() => { });
  const models = [];
  for (let i = 0; i < canvases.length; i++) {
    const cv = canvases[i];
    const p = (msg, f) => prog(`Page ${i + 1}/${canvases.length} · ${msg}`, (i + f) / canvases.length);
    const model = await analyzePage(cv, Object.assign({}, opts, { progress: p }));
    await finishTableText(model, cv);
    models.push(model);
  }
  prog('Setting up pages…', 0.98);

  /* page size (per page, from the picture's proportions) */
  const sizes = canvases.map(cv => detectPageSize(cv.width, cv.height));
  const scales = models.map((m, i) => sizes[i].w * CM_PX / m.W);                         // picture px -> document px

  /* page numbering: adopt the editor's own numbers when the pattern holds, otherwise keep the digits as plain text */
  const pn = decidePageNumbers(models, scales);
  models.forEach((m, i) => { if (m.pnCand && !(pn && pn.adopted.has(i))) m.elements.push(m.pnCand.el); });

  /* page margins: where the content of the pages starts and stops (median over pages) */
  const side = { l: [], t: [], r: [], b: [] };
  models.forEach((m, i) => {
    const b = contentBounds(m); if (!b) return;
    const sx = sizes[i].w / m.W, sy = sizes[i].h / m.H;
    side.l.push(b.x0 * sx); side.t.push(b.y0 * sy); side.r.push((m.W - 1 - b.x1) * sx); side.b.push((m.H - 1 - b.y1) * sy);
  });
  /* Pages rarely fill to the margin on every side (ragged right, a short last page), so take a low percentile of the gaps:
     the fullest pages show where the text area really ends. A bottom gap that is far larger than the top is just a short page. */
  const lowPct = a => { if (!a.length) return 0; const q = [...a].sort((x, y) => x - y); return q[Math.floor((q.length - 1) * 0.25)]; };
  const cmOf = v => clamp(Math.round(v * 10) / 10, 0, 8);
  const mg = { l: cmOf(lowPct(side.l)), t: cmOf(lowPct(side.t)), r: cmOf(lowPct(side.r)), b: 0 };
  const gapB = lowPct(side.b); mg.b = cmOf(gapB <= mg.t + 3 ? gapB : mg.t);
  if (mg.l + mg.r > sizes[0].w * 0.6) { mg.l = 0; mg.r = 0; }
  if (mg.t + mg.b > sizes[0].h * 0.6) { mg.t = 0; mg.b = 0; }
  const mgPx = { l: mg.l * CM_PX, t: mg.t * CM_PX, r: mg.r * CM_PX, b: mg.b * CM_PX };

  const pages = [], pageSizes = [];
  models.forEach((m, i) => {
    const z = sizes[i];
    pages.push(modelToHtml(m, z.w * CM_PX, z.h * CM_PX, mgPx).html);
    pageSizes.push((z.key === 'a4' && z.w === 21 && z.h === 29.7) ? 0 : [z.key, z.w, z.h]);
  });

  /* page background (first page decides, like the editor's single document-wide setting) and line spacing */
  const pb = models[0].pageBg, grad = pb.type === 'gradient';
  const pitch = []; models.forEach(m => m.spacing.forEach(v => pitch.push(v)));
  const spacing = pitch.length >= 2 ? snapSpacing(median(pitch)) : '1';
  const f1 = v => String(+v.toFixed(2));
  const title = opts.title || 'Remake';
  return {
    title,
    settings: {
      margin: f1((mg.l + mg.r + mg.t + mg.b) / 4), marginTop: f1(mg.t), marginBottom: f1(mg.b), marginLeft: f1(mg.l), marginRight: f1(mg.r),
      bgType: grad ? 'gradient' : 'solid', bgColor: pb.c1, bgColor2: grad ? pb.c2 : '#e3f2fd', angle: grad ? String(pb.angle) : '135', spacing, font: 'Default', zoom: 100, wordSpacing: '0',
      watermark: '', wmColor: '#000000', wmFontSize: '72', wmPosition: 'center', wmBold: false, wmFont: '',
      pnEnabled: !!pn, pnPages: pn ? pn.pages : '', pnStart: pn ? String(pn.start) : '1', pnPosition: pn ? pn.pos : 'top-center', pnFormats: pn ? pn.formats : [],
      pnSize: pn ? pn.size : '11', pnColor: pn ? pn.color : '#888888', pnHighlight: pn ? pn.highlight : '#ffffff',
      customMarginsEnabled: false, activeMargins: []
    },
    pages, headers: pages.map(() => ''), footers: pages.map(() => ''),
    pageSizes: pageSizes.some(Boolean) ? pageSizes : undefined,
    meta: { exportedAt: new Date().toISOString(), version: '3.1', app: 'Sugarcane Editor', pageCount: pages.length, remake: true }
  };
}

/* ═══════════════════════ browser: file -> canvas ═══════════════════════ */
async function fileToCanvas(file) {
  const bmp = await createImageBitmap(file);
  let w = bmp.width, h = bmp.height; const target = 1700;
  const s = (w > 2400) ? 2400 / w : (w < 1400 ? Math.min(2, target / w) : 1);
  w = Math.round(w * s); h = Math.round(h * s);
  const c = ENV.mk(w, h), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, w, h);
  return c;
}

const SCRemake = { warmIcons, remakeDocument, analyzePage, fileToCanvas, matchFont, fitSize, setWorker, getWorker, ENV, FONT_CANDIDATES, _internal: { getIconIndex, _iconJob, modelToHtml, measureRule, bridgeRuns, matchIcon, buildIconIndex, covFeature, parseIconUrl, colorizeSvg, fixWord, joinWords, enhanceForOcr, findResidualInk, detectPageSize, detectBackground, flattenCanvas, decidePageNumbers, contentBounds, snapSpacing, findRuns, detectTables, buildGrid, findPhotoZones, findPanels, mathScore, estimateBg, buildMask, cropCanvas, getPix } };
if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined') setTimeout(() => { try { SCRemake.warmIcons(); } catch (e) { } }, 4000);   // get the icon shapes ready in the background
root.SCRemake = SCRemake;
if (typeof module !== 'undefined' && module.exports) module.exports = SCRemake;

/* ═══════════════════════ converter-page integration ═══════════════════════ */
if (typeof document !== 'undefined') {
  /* Error box: wraps, stays until dismissed, with a Copy button above the message (copies the full text incl. stack). */
  function remakeError(err) {
    const clean = t => String(t).replace(/data:[^\s"']{40,}/g, 'data:…');
    const full = clean('Remake failed: ' + (err && err.message || err) + (err && err.stack ? '\n\n' + err.stack : ''));
    const short = clean(err && err.message || err).replace(/\s+/g, ' ').slice(0, 300);
    const host = document.getElementById('conv-toast-container') || document.body;
    const box = document.createElement('div');
    box.style.cssText = 'pointer-events:auto;box-sizing:border-box;max-width:min(92vw,560px);background:#2b1416;color:#ffe9e9;border:1px solid #b3424a;border-radius:12px;padding:10px 12px;font:13px/1.4 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35);';
    const bar = document.createElement('div'); bar.style.cssText = 'display:flex;gap:8px;align-items:center;margin-bottom:8px;';
    const btn = (label) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.style.cssText = 'cursor:pointer;border:1px solid #d9777e;background:transparent;color:#ffe9e9;border-radius:8px;padding:4px 10px;font:600 12px system-ui,sans-serif;'; return b; };
    const copy = btn('Copy error'), close = btn('Dismiss'); close.style.marginLeft = 'auto';
    copy.onclick = async () => {
      let ok = false;
      try { await navigator.clipboard.writeText(full); ok = true; } catch (e) {
        try { const ta = document.createElement('textarea'); ta.value = full; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove(); } catch (e2) { }
      }
      copy.textContent = ok ? 'Copied ✓' : 'Copy failed'; setTimeout(() => { copy.textContent = 'Copy error'; }, 1800);
    };
    close.onclick = () => box.remove();
    bar.append(copy, close);
    const msg = document.createElement('div'); msg.style.cssText = 'white-space:pre-wrap;word-break:break-word;max-height:30vh;overflow:auto;'; msg.textContent = 'Remake failed: ' + short + (short.length >= 300 ? '…' : '');
    box.append(bar, msg); host.appendChild(box);
  }

  root.remakeRun = async function remakeRun(files) {
    files = [...files].filter(f => /^image\//.test(f.type) || /\.(png|jpe?g|webp|bmp|gif|avif)$/i.test(f.name));
    if (!files.length) { convToast('Please choose a picture (PNG, JPG, WebP…)'); return; }
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    convShowPage('converting');
    const titleEl = document.getElementById('conv-convert-title'), subEl = document.getElementById('conv-convert-sub'), fill = document.getElementById('conv-progress-fill'), lab = document.getElementById('conv-progress-label');
    titleEl.textContent = 'Remaking document'; subEl.textContent = 'Loading the reader…'; fill.style.width = '3%'; lab.textContent = '';
    try {
      const canvases = [];
      for (const f of files) canvases.push(await fileToCanvas(f));
      await getWorker({});
      const name = files[0].name.replace(/\.[^.]+$/, '') || 'remake';
      const doc = await remakeDocument(canvases, {
        title: name,
        onProgress: (msg, frac) => { subEl.textContent = msg; fill.style.width = Math.round(5 + 93 * Math.min(1, frac)) + '%'; lab.textContent = Math.round(frac * 100) + '%'; }
      });
      fill.style.width = '100%'; lab.textContent = '100%';
      CONV.fileName = name;
      CONV.resultBlobs = [{ blob: new Blob([JSON.stringify(doc)], { type: 'application/x-sugarcane-document' }), name: name + '.scd' }];
      CONV.resultIsZip = false;
      convShowDone(`${doc.pages.length} page${doc.pages.length !== 1 ? 's' : ''} rebuilt from ${files.length} picture${files.length !== 1 ? 's' : ''}`);
    } catch (err) {
      console.error('Remake failed', err);
      remakeError(err);
      convShowPage('upload');
    }
  };
}

})(typeof window !== 'undefined' ? window : globalThis);
