'use strict';
/* ═══════════════════════════════════════════════════════
   SCD LOCK — browser layer (key image I/O, export + unlock UI)
═══════════════════════════════════════════════════════ */
/* ═══════════════════════════════════════════════════════
   SCD LOCK — AES-256-GCM, key carried by a 1:1 "key image"
   The image holds a random 256-bit master key (plus a check tag),
   spread with heavy redundancy over a scrambled grid of dark cells
   among decoy noise. Four corner arches carry known reference colours
   so a recoloured / rotated / flipped / lightly-cropped copy can be
   calibrated back. Security rests on AES-256-GCM + a random 256-bit
   key, not on the image format being secret.
═══════════════════════════════════════════════════════ */
(function (root) {
  'use strict';
  const N = 1024, CELL = 16, G = N / CELL;
  const LV = [10, 20, 30, 40];                 // dark data levels
  const GRAY = [0, 1, 3, 2];                   // level index <-> 2-bit gray (self-inverse)
  const R0 = 16, RW = 24, RB = 8, EXCL = 224;  // arch inner radius, band width, bands, data exclusion radius
  const PAL = [[220,40,40],[40,220,40],[50,60,230],[230,220,40],[40,220,220],[220,50,220],[60,14,14],[14,60,14],[14,14,60],[60,60,14],[14,60,60],[60,14,60]]; // bright + dim refs (dim ones survive heavy brightening)
  const SEQ = [[0,1],[3,5],[6,7],[9,11]];       // per-corner palette walk (all distinct => orientation is unambiguous)
  const CORN = [[0,0,1,1],[N,0,-1,1],[N,N,-1,-1],[0,N,1,-1]];
  const KEYB = 64, TAGB = 8, PBITS = (KEYB + TAGB) * 8; // 576-bit payload (512-bit key + check tag)
  const enc = s => new TextEncoder().encode(s);
  const subtle = () => (root.crypto || globalThis.crypto).subtle;
  const rnd = n => { const a = new Uint8Array(n); for (let i = 0; i < n; i += 65536) (root.crypto || globalThis.crypto).getRandomValues(a.subarray(i, Math.min(n, i + 65536))); return a; };

  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const gradAt = (x, y, c) => 6 + 3 * Math.sin(x / N * 5.1 + 1.3 + c) + 3 * Math.cos(y / N * 4.3 + 0.4 + c * 0.7);

  /* ── public, deterministic layout (not secret) ── */
  let _L = null;
  function layout() {
    if (_L) return _L;
    const cells = [];
    for (let cy = 0; cy < G; cy++) for (let cx = 0; cx < G; cx++) {
      const mx = cx * CELL + CELL / 2, my = cy * CELL + CELL / 2;
      let ok = true;
      for (const [kx, ky] of CORN) if (Math.hypot(mx - kx, my - ky) < EXCL) { ok = false; break; }
      if (ok) cells.push(cy * G + cx);
    }
    const total = cells.length * 6;
    const pos = new Uint32Array(total); for (let i = 0; i < total; i++) pos[i] = i;
    const r = mulberry32(0x5CD1A5E);
    for (let i = total - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = pos[i]; pos[i] = pos[j]; pos[j] = t; }
    const slots = Math.floor(total / PBITS) * PBITS;
    const w = mulberry32(0x0DDC0DE), wh = new Uint8Array(slots);
    for (let i = 0; i < slots; i++) wh[i] = w() < 0.5 ? 0 : 1;
    return (_L = { cells, total, pos, slots, wh });
  }

  async function sha(bytes) { return new Uint8Array(await subtle().digest('SHA-256', bytes)); }
  async function tagOf(key) { const m = new Uint8Array(7 + KEYB); m.set(enc('SCDKEY1')); m.set(key, 7); return (await sha(m)).subarray(0, TAGB); }

  /* ── render the key image (RGBA pixels, N×N) ── */
  async function renderPixels(master) {
    const L = layout();
    const payload = new Uint8Array(KEYB + TAGB); payload.set(master); payload.set(await tagOf(master), KEYB);
    const fill = rnd(L.total), bits = new Uint8Array(L.total);
    for (let i = 0; i < L.total; i++) bits[i] = fill[i] & 1;                // decoy bits
    for (let s = 0; s < L.slots; s++) { const k = s % PBITS; bits[L.pos[s]] = ((payload[k >> 3] >> (7 - (k & 7))) & 1) ^ L.wh[s]; }
    const lvl = new Uint8Array(G * G * 3), rl = rnd(G * G * 3);
    for (let i = 0; i < lvl.length; i++) lvl[i] = rl[i] & 3;                // decoy levels (also under arches)
    for (let ci = 0; ci < L.cells.length; ci++) for (let ch = 0; ch < 3; ch++) {
      const g = (bits[ci * 6 + ch * 2 + 1] << 1) | bits[ci * 6 + ch * 2];
      lvl[L.cells[ci] * 3 + ch] = GRAY[g];
    }
    const px = new Uint8ClampedArray(N * N * 4), noise = rnd(N * N * 3);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const ci = (y >> 4) * G + (x >> 4), o = (y * N + x) * 4, no = (y * N + x) * 3;
      const hf = 2 * Math.sin(x * 2.1 + y * 1.3);                           // high-pitched pattern
      for (let c = 0; c < 3; c++) px[o + c] = LV[lvl[ci * 3 + c]] + gradAt(x, y, c) + ((noise[no + c] - 128) / 128) * 6 + hf;
      px[o + 3] = 255;
    }
    for (let k = 0; k < 4; k++) {                                           // corner arches
      const [kx, ky, sx, sy] = CORN[k], [s0, st] = SEQ[k];
      for (let dy = 0; dy < R0 + RW * RB; dy++) for (let dx = 0; dx < R0 + RW * RB; dx++) {
        const d = Math.hypot(dx, dy); if (d < R0 || d >= R0 + RW * RB) continue;
        const col = PAL[(s0 + st * Math.floor((d - R0) / RW)) % PAL.length];
        const x = sx > 0 ? kx + dx : kx - 1 - dx, y = sy > 0 ? ky + dy : ky - 1 - dy, o = (y * N + x) * 4;
        px[o] = col[0]; px[o + 1] = col[1]; px[o + 2] = col[2];
      }
    }
    return px;
  }

  /* ── decode helpers ── */
  function orient(src, t) {
    if (t === 0) return src;
    const dst = new Uint8ClampedArray(src.length), M = N - 1;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let sx, sy;
      switch (t) { case 1: sx = y; sy = M - x; break; case 2: sx = M - x; sy = M - y; break; case 3: sx = M - y; sy = x; break;
        case 4: sx = M - x; sy = y; break; case 5: sx = x; sy = M - y; break; case 6: sx = y; sy = x; break; default: sx = M - y; sy = M - x; }
      const si = (sy * N + sx) * 4, di = (y * N + x) * 4; dst[di] = src[si]; dst[di + 1] = src[si + 1]; dst[di + 2] = src[si + 2]; dst[di + 3] = 255;
    }
    return dst;
  }
  function srcIdx(t, x, y) {
    const M = N - 1; let sx, sy;
    switch (t) { case 0: sx = x; sy = y; break; case 1: sx = y; sy = M - x; break; case 2: sx = M - x; sy = M - y; break; case 3: sx = M - y; sy = x; break;
      case 4: sx = M - x; sy = y; break; case 5: sx = x; sy = M - y; break; case 6: sx = y; sy = x; break; default: sx = M - y; sy = M - x; }
    return (sy * N + sx) * 4;
  }
  function archObs(data, t) {
    const obs = [], ref = [], angs = [20, 35, 50, 65, 80];
    for (let k = 0; k < 4; k++) {
      const [kx, ky, sx, sy] = CORN[k], [s0, st] = SEQ[k];
      for (let b = 0; b < RB; b++) {
        const r = R0 + RW * (b + 0.5); let a0 = 0, a1 = 0, a2 = 0, n = 0;
        for (const a of angs) {
          const cx = Math.round(kx + sx * r * Math.cos(a * Math.PI / 180)), cy = Math.round(ky + sy * r * Math.sin(a * Math.PI / 180));
          for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
            const x = Math.min(N - 1, Math.max(0, cx + i)), y = Math.min(N - 1, Math.max(0, cy + j)), o = srcIdx(t, x, y);
            a0 += data[o]; a1 += data[o + 1]; a2 += data[o + 2]; n++;
          }
        }
        obs.push([a0 / n, a1 / n, a2 / n]); ref.push(PAL[(s0 + st * b) % PAL.length]);
      }
    }
    return { obs, ref };
  }
  const feat = (o, deg) => { const r = o[0] / 255, g = o[1] / 255, b = o[2] / 255, f = [r, g, b, 1]; if (deg === 2) f.push(r * r, g * g, b * b, r * g, g * b, r * b); return f; };
  function solve(A, B) {
    const n = B.length; for (let i = 0; i < n; i++) A[i] = A[i].concat([B[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      const d = A[c][c] || 1e-12;
      for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / d; if (f) for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
    }
    return A.map((row, i) => row[n] / (row[i] || 1e-12));
  }
  function fit(obs, ref, deg) {
    const F = obs.map(o => feat(o, deg)), m = F[0].length, W = [];
    for (let c = 0; c < 3; c++) {
      const A = Array.from({ length: m }, () => new Array(m).fill(0)), B = new Array(m).fill(0);
      for (let i = 0; i < F.length; i++) for (let p = 0; p < m; p++) { B[p] += F[i][p] * ref[i][c] / 255; for (let q = 0; q < m; q++) A[p][q] += F[i][p] * F[i][q]; }
      for (let p = 0; p < m; p++) A[p][p] += 1e-4;
      W.push(solve(A, B));
    }
    const T = { W, deg, res: 0 }; let e = 0;
    for (let i = 0; i < F.length; i++) { const p = applyT(T, obs[i]); for (let c = 0; c < 3; c++) e += (p[c] - ref[i][c]) ** 2; }
    T.res = e / (F.length * 3); return T;
  }
  function applyT(T, o) { const f = feat(o, T.deg), out = [0, 0, 0]; for (let c = 0; c < 3; c++) { let s = 0; for (let i = 0; i < f.length; i++) s += T.W[c][i] * f[i]; out[c] = s * 255; } return out; }

  function readPayload(a, T) {
    const L = layout(), bits = new Uint8Array(L.total);
    for (let ci = 0; ci < L.cells.length; ci++) {
      const idx = L.cells[ci], cx = idx % G, cy = (idx / G) | 0; let s0 = 0, s1 = 0, s2 = 0;
      for (let j = 3; j < 13; j++) for (let i = 3; i < 13; i++) { const o = ((cy * CELL + j) * N + cx * CELL + i) * 4; s0 += a[o]; s1 += a[o + 1]; s2 += a[o + 2]; }
      const m = applyT(T, [s0 / 100, s1 / 100, s2 / 100]), mx = cx * CELL + 8, my = cy * CELL + 8;
      for (let ch = 0; ch < 3; ch++) {
        const v = m[ch] - gradAt(mx, my, ch), li = Math.min(3, Math.max(0, Math.round((v - 10) / 10))), g = GRAY[li];
        bits[ci * 6 + ch * 2 + 1] = g >> 1; bits[ci * 6 + ch * 2] = g & 1;
      }
    }
    const votes = new Int32Array(PBITS);
    for (let s = 0; s < L.slots; s++) votes[s % PBITS] += (bits[L.pos[s]] ^ L.wh[s]) ? 1 : -1;
    const out = new Uint8Array(KEYB + TAGB);
    for (let k = 0; k < PBITS; k++) if (votes[k] > 0) out[k >> 3] |= 1 << (7 - (k & 7));
    return out;
  }
  async function verify(p) {
    const key = p.slice(0, KEYB), tag = await tagOf(key); let d = 0;
    for (let i = 0; i < TAGB; i++) d |= tag[i] ^ p[KEYB + i];
    return d === 0 ? key : null;
  }
  /* Robust fit: ignore clipped (saturated) reference samples, then trim the worst quarter and refit. */
  function fitRobust(obs, ref, deg) {
    let idx = obs.map((_, i) => i).filter(i => obs[i].every(v => v < 250 && v > 1));
    if (idx.length < 14) idx = obs.map((_, i) => i);
    let T = fit(idx.map(i => obs[i]), idx.map(i => ref[i]), deg);
    const errs = idx.map((i, k) => { const p = applyT(T, obs[i]); let e = 0; for (let c = 0; c < 3; c++) e += (p[c] - ref[i][c]) ** 2; return [e, i]; }).sort((a, b) => a[0] - b[0]);
    const keep = errs.slice(0, Math.max(12, Math.ceil(errs.length * 0.75))).map(x => x[1]);
    return fit(keep.map(i => obs[i]), keep.map(i => ref[i]), deg);
  }
  /* Try all 8 orientations (best-fitting first) x several colour models on one N×N RGBA buffer. */
  async function decodePixels(data) {
    const cand = [];
    for (let t = 0; t < 8; t++) { const { obs, ref } = archObs(data, t); cand.push({ t, obs, ref, res: fitRobust(obs, ref, 1).res }); }
    cand.sort((a, b) => a.res - b.res);
    for (const c of cand) {
      const a = orient(data, c.t);
      for (const [deg, rob] of [[1, 0], [2, 0], [1, 1], [2, 1]]) {
        const T = rob ? fitRobust(c.obs, c.ref, deg) : fit(c.obs, c.ref, deg);
        const key = await verify(readPayload(a, T)); if (key) return key;
      }
    }
    return null;
  }

  /* ── envelope: PBKDF2-HMAC-SHA-512 (calibrated, + optional passphrase) -> HKDF-SHA-256 -> AES-256-GCM ── */
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
  async function pbkdf2(ikm, salt, iters) {
    const base = await subtle().importKey('raw', ikm, 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-512', salt, iterations: iters }, base, 512));
  }
  async function aesKey(master, pass, salt, iters, use) {
    const p = enc((pass || '').normalize('NFKC'));
    const stretched = await pbkdf2(cat(master, enc('|pp|'), p), salt, iters);
    const base = await subtle().importKey('raw', stretched, 'HKDF', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: enc('SCD-ENC-v2/aes-256-gcm') }, base, { name: 'AES-GCM', length: 256 }, false, [use]);
  }
  const aad = (z, iters, pp, salt) => cat(enc('SCDX2|' + z + '|' + iters + '|' + (pp ? 1 : 0) + '|'), salt);
  async function pipe(u8, Ctor, fmt) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new Ctor(fmt))).arrayBuffer()); }
  /* iterations that take ~targetMs on THIS device (clamped), so import on a similar device takes about as long */
  async function calibrate(targetMs) {
    const t0 = performance.now(), probe = 300000; await pbkdf2(rnd(32), rnd(16), probe);
    const ms = Math.max(1, performance.now() - t0);
    return Math.min(40000000, Math.max(1000000, Math.round(probe * targetMs / ms / 1000) * 1000));
  }

  async function seal(jsonString, master, opts) {
    opts = opts || {};
    let data = enc(jsonString), z = '';
    if (typeof CompressionStream !== 'undefined') { try { data = await pipe(data, CompressionStream, 'deflate-raw'); z = 'deflate-raw'; } catch (e) { data = enc(jsonString); z = ''; } }
    const total = Math.ceil((4 + data.length) / 4096) * 4096, body = new Uint8Array(total);
    body.set(rnd(total)); new DataView(body.buffer).setUint32(0, data.length); body.set(data, 4);   // random padding hides exact size
    const iters = opts.iters || 1000000, pp = !!opts.pass, salt = rnd(32), iv = rnd(12);
    const key = await aesKey(master, opts.pass, salt, iters, 'encrypt');
    const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aad(z, iters, pp, salt), tagLength: 128 }, key, body));
    return JSON.stringify({ scdEnc: 2, alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA512+HKDF-SHA256', it: iters, pp: pp ? 1 : 0, z, salt: b64(salt), iv: b64(iv), ct: b64(ct) });
  }
  async function open(env, master, pass) {
    if (!env || env.scdEnc !== 2 || env.alg !== 'AES-256-GCM') throw new Error('Unsupported locked-file format (re-export it with this editor version)');
    if (env.pp && !pass) { const e = new Error('This file also needs its passphrase.'); e.needPass = true; throw e; }
    const salt = unb64(env.salt), iv = unb64(env.iv), ct = unb64(env.ct), z = env.z || '', iters = env.it | 0;
    if (iters < 100000 || iters > 100000000) throw new Error('Invalid locked-file header');
    let body;
    try { body = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: aad(z, iters, !!env.pp, salt), tagLength: 128 }, await aesKey(master, env.pp ? pass : '', salt, iters, 'decrypt'), ct)); }
    catch (e) { const err = new Error(env.pp ? 'Wrong key image or passphrase (or the file was altered).' : 'This key image doesn’t match the file (or the file was altered).'); err.wrongKey = true; throw err; }
    const len = new DataView(body.buffer, body.byteOffset).getUint32(0);
    let data = body.subarray(4, 4 + len);
    if (z) data = await pipe(data, DecompressionStream, z);
    return JSON.parse(new TextDecoder().decode(data));
  }

  root.SCDX = { N, newMaster: () => rnd(KEYB), renderPixels, decodePixels, seal, open, calibrate, orient, _fit: fit, _layout: layout };
})(typeof window !== 'undefined' ? window : globalThis);


async function scdKeyFromFile(file, onProg, ctl) {
  let bmp;
  try { bmp = await createImageBitmap(file, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); }
  catch (e) { try { bmp = await createImageBitmap(file); } catch (e2) { throw new Error('That file isn’t an image this browser can read.'); } }
  const w = bmp.width, h = bmp.height, N = SCDX.N;
  if (Math.abs(w - h) / Math.max(w, h) > 0.01) throw new Error('The key image must be square (1:1) and uncropped.');
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, N, N);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, N, N);                       // any size: re-sampled to the 1024 grid
  if (onProg) onProg(0.5);
  await new Promise(r => setTimeout(r, 0));
  if (ctl && ctl.cancel) throw new Error('Unlock cancelled');
  const key = await SCDX.decodePixels(ctx.getImageData(0, 0, N, N).data);
  if (key) return key;
  throw new Error('Couldn’t reconstruct a key from this image. It may be the wrong image, or edited too heavily (cropped, redrawn or very low quality).');
}

function scdBusyStart(label, expectMs) {
  let el = document.getElementById('scdBusy');
  if (!el) {
    el = document.createElement('div'); el.id = 'scdBusy';
    el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:30000;background:#222;color:#fff;padding:14px 18px;border-radius:12px;font:13px/1.4 system-ui,sans-serif;width:min(92vw,340px);box-shadow:0 6px 24px rgba(0,0,0,.35)';
    el.innerHTML = '<div id="scdBusyLbl" style="margin-bottom:8px"></div><div style="height:6px;background:#555;border-radius:3px;overflow:hidden"><div id="scdBusyFill" style="height:100%;width:2%;background:#7cc4ff;transition:width .4s"></div></div>';
    document.body.appendChild(el);
  }
  el.style.display = 'block'; document.getElementById('scdBusyLbl').textContent = label;
  const t0 = Date.now(), fill = document.getElementById('scdBusyFill');
  const iv = setInterval(() => { fill.style.width = Math.round(4 + 91 * (1 - Math.exp(-(Date.now() - t0) / (expectMs || 12000)))) + '%'; }, 300);
  return () => { clearInterval(iv); el.style.display = 'none'; };
}

async function scdExportEncrypted(json) {
  const pass = EXP.scdPassOn ? EXP.scdPass : '';
  let stop = scdBusyStart('Generating key image…', 3000);
  let master, keyBlob, env;
  try {
    await new Promise(r => setTimeout(r, 40));
    master = SCDX.newMaster();
    const px = await SCDX.renderPixels(master);
    const cv = document.createElement('canvas'); cv.width = cv.height = SCDX.N;
    cv.getContext('2d').putImageData(new ImageData(px, SCDX.N, SCDX.N), 0, 0);
    keyBlob = await new Promise((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error('Could not create the key image')), 'image/png'));
    // Self-test through the exact path an import takes, so a bad key image can never be exported.
    let back = null; try { back = await scdKeyFromFile(keyBlob, null, null); } catch (e) {}
    if (!back || back.length !== master.length || back.some((v, i) => v !== master[i]))
      throw new Error('This browser changes images when reading them back (canvas/privacy protection). Nothing was exported.');
    stop(); stop = scdBusyStart('Stretching the key (about 12 seconds, longer on slow devices)…', 14000);
    const iters = await SCDX.calibrate(12000);
    env = await SCDX.seal(json, master, { iters, pass });
  } finally { stop(); }
  const name = safeFile(getTitle());
  dlBlob(new Blob([env], { type: 'application/x-sugarcane-document' }), name + '.scd');
  setTimeout(() => dlBlob(keyBlob, name + '-key.png'), 700);
  window._scKeyBlob = keyBlob; window._scKeyName = name;
  document.getElementById('scKeyDoneName').textContent = name;
  document.getElementById('scKeyDoneName2').textContent = name;
  setTimeout(() => openMdl('scKeyDoneMdl'), 900);
}
function scdKeyDoneDownload() { if (window._scKeyBlob) dlBlob(window._scKeyBlob, window._scKeyName + '-key.png'); }
function scdKeyDoneClose() { window._scKeyBlob = null; closeMdl('scKeyDoneMdl'); }

let _scKeySt = null;
function scdUnlockIfNeeded(data, fileName) {
  if (!(data && data.scdEnc)) return Promise.resolve(data);
  return new Promise((resolve, reject) => {
    if (_scKeySt) { try { _scKeySt.reject(new Error('Unlock cancelled')); } catch (e) {} }
    _scKeySt = { data, resolve, reject, busy: false, ctl: { cancel: false } };
    document.getElementById('scKeyStatus').textContent = '';
    document.getElementById('scKeyPassRow').style.display = data.pp ? 'block' : 'none';
    document.getElementById('scKeyPass').value = '';
    document.getElementById('scKeyProg').style.display = 'none';
    document.getElementById('scKeyFill').style.width = '0%';
    const inp = document.getElementById('scKeyFile'); inp.value = '';
    inp.onchange = () => { const f = inp.files && inp.files[0]; inp.value = ''; if (f) scdKeyPicked(f); };
    setupDZ('scKeyDZ', 'scKeyFile', scdKeyPicked);
    openMdl('scKeyMdl');   // closes the Import dialog so only the key prompt is visible
  });
}
async function scdKeyPicked(file) {
  const st = _scKeySt; if (!st || st.busy || !file) return;
  const stat = document.getElementById('scKeyStatus'), prog = document.getElementById('scKeyProg'), fill = document.getElementById('scKeyFill');
  const pass = document.getElementById('scKeyPass').value;
  if (st.data.pp && !pass) { stat.style.color = '#d93025'; stat.textContent = 'Enter the passphrase first, then choose the key image.'; return; }
  st.busy = true;
  stat.style.color = 'var(--ui-link)'; stat.textContent = 'Reconstructing key…'; prog.style.display = 'block'; fill.style.width = '2%';
  let iv = null;
  try {
    const key = await scdKeyFromFile(file, null, st.ctl);
    stat.textContent = 'Stretching the key — this can take up to a minute…';
    const t0 = Date.now(); iv = setInterval(() => { fill.style.width = Math.round(4 + 91 * (1 - Math.exp(-(Date.now() - t0) / 14000))) + '%'; }, 300);
    const plain = await SCDX.open(st.data, key, pass);
    clearInterval(iv); iv = null;
    if (!plain || !Array.isArray(plain.pages)) throw new Error('Not a valid SCD file');
    if (_scKeySt === st) _scKeySt = null;
    closeMdl('scKeyMdl');
    st.resolve(plain);
  } catch (e) {
    if (iv) clearInterval(iv);
    if (_scKeySt !== st) return;
    st.busy = false; prog.style.display = 'none';
    stat.style.color = '#d93025'; stat.textContent = e.message || 'Could not unlock';
  }
}
function scdKeyCancel() {
  const st = _scKeySt; _scKeySt = null;
  if (st) { st.ctl.cancel = true; st.reject(new Error('Unlock cancelled')); }
  closeMdl('scKeyMdl');
}

async function exportSCDWithOpts() {
  lazyHydrateAll(false);
  if (!_scGate('exportSCDWithOpts')) return;
  try {
    const quality      = EXP.scdQuality / 100;
    const lockImages   = !!(document.getElementById('scdLockImages')   && document.getElementById('scdLockImages').checked);
    const globalFonts  = !!(document.getElementById('scdGlobalFonts')  && document.getElementById('scdGlobalFonts').checked);
    const data         = collectData();
    data.meta.lockImages = lockImages;

    // Embed uploaded fonts if Global Fonts is enabled
    if (globalFonts && Object.keys(S.fonts || {}).length > 0) {
      const ef = {};
      Object.entries(S.fonts).forEach(([n, d]) => ef[n] = { type: 'file', data: d });
      data.embeddedFonts = ef;
    }

    // Compress images in page HTML
    const compressedPages = await Promise.all(data.pages.map(async pageHtml => {
      const div = document.createElement('div');
      div.innerHTML = pageHtml;
      for (const img of [...div.querySelectorAll('img')]) {
        try { img.src = await compressImgToDataUrl(img.src, quality); } catch(e) {}
      }
      return div.innerHTML;
    }));
    data.pages = compressedPages;
    const exportJson = JSON.stringify(data, null, 2);
    const _locked = !!EXP.scdPwOn;
    if (_locked) await scdExportEncrypted(exportJson);
    else dlBlob(new Blob([exportJson], {type:'application/x-sugarcane-document'}), safeFile(getTitle()) + '.scd');
    // Keep the periodic-save cache in sync with what was just exported
    // Cache in DOC so periodic saver stays in sync with what was exported
    DOC._lastJson  = JSON.stringify(data);
    DOC._lastTitle = getTitle() || 'Untitled Document';
    // Trigger a save so Recents entry matches the exported file exactly
    DOC.schedule();
    showToast(_locked ? 'Exported as locked .scd' : 'Exported as .scd', 'success');
  } catch(err) { showToast('Export failed: ' + err.message, 'error'); }
}

/* ═══════════════════════════════════════════════════════
   uSCD — Ultra Compressed Sugarcane Document (.uscd)
   Binary: "USCD" | fmtVer(1) | flags(1: bit0=deflate) | crc32(4) | rawLen(4) | payload
   Payload = UTF-8 JSON of a packed doc: short keys, defaults omitted,
   repeated HTML/text snippets replaced by one private-use Unicode char.
   SK / META / TOP lists are APPEND-ONLY (short keys depend on order).
═══════════════════════════════════════════════════════ */
/* ── CM: tiny integer-only context-mixing compressor (orders 1-4,6 + word + match, mixer, 2 APMs). Deterministic across browsers. ── */
const CM = (() => {
  const SQ = [1,2,3,6,10,16,27,45,73,120,194,310,488,747,1101,1546,2047,2549,2994,3348,3607,3785,3901,3975,4022,4050,4068,4079,4085,4089,4092,4093,4094];
  const squash = d => { if (d > 2047) return 4095; if (d < -2047) return 0; const w = d & 127, i = (d >> 7) + 16; return (SQ[i] * (128 - w) + SQ[i + 1] * w + 64) >> 7; };
  const ST = new Int16Array(4096);
  for (let x = -2047, pi = 0; x <= 2047; x++) { const v = squash(x); for (let i = pi; i <= v; i++) ST[i] = x; pi = v + 1; }
  const RT = new Int32Array(256); for (let i = 0; i < 256; i++) RT[i] = Math.floor(32768 / (i + 1.6));
  const NC = 10, NI = NC * 2 + 3;
  function Model(len) {
    let bits = 16; while (bits < 22 && (1 << bits) < len * 6) bits++;
    const SH = 32 - bits, T = [], N = [];
    for (let i = 0; i < NC; i++) { T.push(new Uint16Array(1 << bits).fill(32768)); N.push(new Uint8Array(1 << bits)); }
    const o0p = new Uint16Array(256).fill(32768), o0n = new Uint8Array(256);
    const buf = new Uint8Array(len + 8), MB = Math.min(22, bits + 1), MT = new Int32Array(1 << MB);
    const W = new Int32Array(3 * 256 * NI).fill(7000), W2 = new Int32Array(40 * NI).fill(7000), X = new Int32Array(NI), idx = new Int32Array(NC), H = new Int32Array(NC);
    const mp = new Uint16Array(64).fill(49152), mn = new Uint8Array(64);
    const a1 = new Uint16Array(256 * 33), a2 = new Uint16Array(65536 * 33);
    for (let i = 0; i < 33; i++) { const v = squash((i - 16) * 128) * 16; for (let j = 0; j < 256; j++) a1[j * 33 + i] = v; for (let j = 0; j < 65536; j++) a2[j * 33 + i] = v; }
    let tok = 0, ptok = 0, c0 = 1, pos = 0, wsel2 = 0, pm1 = 2048, pm2 = 2048, c4 = 0, c8 = 0, word = 0, mptr = 0, mlen = 0, mbit = -1, mctx = 0, wsel = 0, pr = 2048, pm = 2048, pa = 0, pb = 0, ia = 0, ib = 0, lim = 255;
    function bytectx() {
      const c = buf[pos - 1];
      if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c >= 128) word = Math.imul(word + c + 1, 0x2F0B4A27) | 0; else word = 0;
      H[0] = Math.imul(c4 & 0xff, 0x9E3779B1) + 1;
      H[1] = Math.imul(c4 & 0xffff, 0x85EBCA6B) + 2;
      H[2] = Math.imul(c4 & 0xffffff, 0xC2B2AE35) + 3;
      H[3] = Math.imul(c4, 0x27D4EB2F) + 4;
      H[4] = Math.imul(Math.imul(c4, 0x165667B1) ^ Math.imul(c8 & 0xffff, 0x9E3779B1), 0x85EBCA6B) + 5;
      H[5] = Math.imul(word, 0xD2511F53) + 6;
      H[6] = Math.imul(Math.imul(word, 0x2545F491) ^ Math.imul(c4 >>> 24 | 0, 0x9E3779B1), 0xC2B2AE35) + 7;
      H[7] = Math.imul(Math.imul(c4, 0x1B873593) ^ Math.imul(buf[pos - 5] || 0, 0x9E3779B1), 0x85EBCA6B) + 8;
      if (c === 60 || c === 62 || c === 32 || c === 34 || c === 59 || c === 58 || c === 61 || c === 10) { if (tok) ptok = tok; tok = Math.imul(c + 1, 0x3C6EF372) | 0; } else tok = Math.imul(tok + c + 1, 0x2F0B4A27) | 0;
      H[8] = Math.imul(tok, 0xA54FF53A) + 9;
      H[9] = Math.imul(Math.imul(tok, 0x510E527F) ^ Math.imul(ptok, 0x9B05688C), 0x1F83D9AB) + 10;
      // match model
      if (mlen > 0 && buf[mptr] === c) { mlen++; mptr++; } else mlen = 0;
      if (pos >= 5) {
        const h = (Math.imul(c4, 0x9E3779B1) ^ Math.imul(buf[pos - 5], 0x85EBCA6B)) >>> (32 - MB);
        if (mlen === 0) { const p = MT[h]; if (p > 0) { let l = 0; while (l < 32 && p - 1 - l >= 0 && buf[p - 1 - l] === buf[pos - 1 - l]) l++; if (l >= 5) { mlen = l; mptr = p; } } }
        MT[h] = pos;
      }
    }
    function predict() {
      let n = 0;
      for (let i = 0; i < NC; i++) {
        const j = (Math.imul(H[i] ^ Math.imul(c0, 0x2F0B4A27), 0x9E3779B1) >>> SH); idx[i] = j;
        const pp = T[i][j]; X[n++] = ST[pp >> 4]; X[n++] = N[i][j] === 0 ? 0 : (pp - 32768) >> 5;
      }
      X[n++] = ST[o0p[c0] >> 4];
      mbit = -1; mctx = 0;
      if (mlen > 0 && mptr < pos) {
        const pb8 = buf[mptr] | 256, bc = 32 - Math.clz32(c0) - 1; // bits seen
        if ((pb8 >> (8 - bc)) === c0) { mbit = (pb8 >> (7 - bc)) & 1; mctx = Math.min(mlen, 31) * 2 + (bc === 0 ? 0 : 1); const s = ST[mp[mctx] >> 4]; X[n++] = mbit ? s : -s; } else X[n++] = 0;
      } else X[n++] = 0;
      X[n++] = 256;
      wsel = ((mbit < 0 ? 0 : mlen < 16 ? 1 : 2) * 256 + c0) * NI;
      wsel2 = (mbit < 0 ? 0 : Math.min(mlen, 31) + 1) * NI;
      let dot = 0, dot2 = 0; for (let i = 0; i < NI; i++) { dot += X[i] * W[wsel + i]; dot2 += X[i] * W2[wsel2 + i]; }
      pm1 = squash(Math.floor(dot / 65536)); pm2 = squash(Math.floor(dot2 / 65536));
      pm = pm1;
      ia = c0 * 33; ib = (((c4 & 0xff) << 8 | c0) & 0xffff) * 33;
      const s = ST[pm] + 2048, lo = s >> 7, w = s & 127;
      ia += lo; ib += lo; pa = (a1[ia] * (128 - w) + a1[ia + 1] * w) >> 11; pb = (a2[ib] * (128 - w) + a2[ib + 1] * w) >> 11; 
      
      let p = (pm * 2 + pa + pb + 2) >> 2; if (p < 1) p = 1; else if (p > 4095) p = 4095;
      return (pr = p);
    }
    
    function update(y) {
      const e1 = ((y << 12) - pm1) * 9, e2 = ((y << 12) - pm2) * 9;
      for (let i = 0; i < NI; i++) { W[wsel + i] += ((X[i] * e1 + 32768) >> 16); W2[wsel2 + i] += ((X[i] * e2 + 32768) >> 16); }
      const g = (y << 16) + (y << 6) - y - y;
      a1[ia] += (g - a1[ia]) >> 6; a1[ia + 1] += (g - a1[ia + 1]) >> 6; a2[ib] += (g - a2[ib]) >> 6; a2[ib + 1] += (g - a2[ib + 1]) >> 6;
      const tgt = y << 16;
      for (let i = 0; i < NC; i++) { const t = T[i], nn = N[i], j = idx[i], k = nn[j]; t[j] += (((tgt - t[j]) * RT[k]) >> 15); if (k < 30) nn[j] = k + 1; }
      { const k = o0n[c0]; o0p[c0] += (((tgt - o0p[c0]) * RT[k]) >> 15); if (k < 60) o0n[c0] = k + 1; }
      if (mbit >= 0) { const hit = mbit === y ? 1 : 0, k = mn[mctx]; mp[mctx] += ((((hit << 16) - mp[mctx]) * RT[k]) >> 15); if (k < 250) mn[mctx] = k + 1; if (!hit) mlen = 0; }
      c0 = (c0 << 1) | y;
      if (c0 >= 256) { const c = c0 & 255; buf[pos++] = c; c8 = (c8 << 8) | (c4 >>> 24); c4 = ((c4 << 8) | c) | 0; c0 = 1; bytectx(); }
    }
    bytectx();
    return { predict, update };
  }

  async function compress(src, onP) {
    const n = src.length, m = Model(n), out = []; let x1 = 0, x2 = 0xFFFFFFFF;
    for (let i = 0; i < n; i++) {
      const c = src[i];
      for (let b = 7; b >= 0; b--) {
        const y = (c >> b) & 1, p = m.predict(), xm = (x1 + Math.floor((x2 - x1) / 4096) * p) >>> 0;
        if (y) x2 = xm; else x1 = (xm + 1) >>> 0;
        m.update(y);
        while (((x1 ^ x2) & 0xff000000) === 0) { out.push(x2 >>> 24); x1 = (x1 << 8) >>> 0; x2 = ((x2 << 8) | 255) >>> 0; }
      }
      if ((i & 0xFFFF) === 0xFFFF && onP) { onP(i / n); await new Promise(r => setTimeout(r, 0)); }
    }
    out.push(x1 >>> 24, (x1 >>> 16) & 255, (x1 >>> 8) & 255, x1 & 255);
    return Uint8Array.from(out);
  }
  async function decompress(src, n, onP) {
    const m = Model(n), out = new Uint8Array(n); let x1 = 0, x2 = 0xFFFFFFFF, x = 0, ip = 0;
    for (let i = 0; i < 4; i++) x = ((x << 8) | (src[ip++] || 0)) >>> 0;
    for (let i = 0; i < n; i++) {
      let c = 0;
      for (let b = 0; b < 8; b++) {
        const p = m.predict(), xm = (x1 + Math.floor((x2 - x1) / 4096) * p) >>> 0, y = x <= xm ? 1 : 0;
        if (y) x2 = xm; else x1 = (xm + 1) >>> 0;
        m.update(y); c = (c << 1) | y;
        while (((x1 ^ x2) & 0xff000000) === 0) { x1 = (x1 << 8) >>> 0; x2 = ((x2 << 8) | 255) >>> 0; x = ((x << 8) | (src[ip++] || 0)) >>> 0; }
      }
      out[i] = c;
      if ((i & 0xFFFF) === 0xFFFF && onP) { onP(i / n); await new Promise(r => setTimeout(r, 0)); }
    }
    return out;
  }
  return { compress, decompress };
})();

const CM2 = (() => {
  const SQ = [1,2,3,6,10,16,27,45,73,120,194,310,488,747,1101,1546,2047,2549,2994,3348,3607,3785,3901,3975,4022,4050,4068,4079,4085,4089,4092,4093,4094];
  const squash = d => { if (d > 2047) return 4095; if (d < -2047) return 0; const w = d & 127, i = (d >> 7) + 16; return (SQ[i] * (128 - w) + SQ[i + 1] * w + 64) >> 7; };
  const ST = new Int16Array(4096);
  for (let x = -2047, pi = 0; x <= 2047; x++) { const v = squash(x); for (let i = pi; i <= v; i++) ST[i] = x; pi = v + 1; }
  const RT = new Int32Array(256); for (let i = 0; i < 256; i++) RT[i] = Math.floor(32768 / (i + 1.6));
  const NC = 14, NI = NC * 2 + 3;
  function Model(len) {
    let bits = 16; while (bits < 24 && (1 << bits) < len * 8) bits++;
    const SH = 32 - bits, T = [], N = [];
    for (let i = 0; i < NC; i++) { T.push(new Uint16Array(1 << bits).fill(32768)); N.push(new Uint8Array(1 << bits)); }
    const o0p = new Uint16Array(256).fill(32768), o0n = new Uint8Array(256);
    const buf = new Uint8Array(len + 8), MB = Math.min(22, bits + 1), MT = new Int32Array(1 << MB);
    const W = new Int32Array(3 * 256 * NI).fill(7000), W2 = new Int32Array(40 * NI).fill(7000), X = new Int32Array(NI), idx = new Int32Array(NC), H = new Int32Array(NC);
    const W3 = new Int32Array(256 * NI).fill(7000), FW = new Int32Array(256 * 4).fill(21845); let pm3 = 2048, wsel3 = 0, fsel = 0, pf = 2048, f1 = 0, f2 = 0, f3 = 0;
    const mp = new Uint16Array(64).fill(49152), mn = new Uint8Array(64);
    const a1 = new Uint16Array(256 * 33), a2 = new Uint16Array(65536 * 33);
    for (let i = 0; i < 33; i++) { const v = squash((i - 16) * 128) * 16; for (let j = 0; j < 256; j++) a1[j * 33 + i] = v; for (let j = 0; j < 65536; j++) a2[j * 33 + i] = v; }
    let tagH = 0, attH = 0, inTag = 0, inQ = 0, stg = 0, pword = 0, tok = 0, ptok = 0, c0 = 1, pos = 0, wsel2 = 0, pm1 = 2048, pm2 = 2048, c4 = 0, c8 = 0, word = 0, mptr = 0, mlen = 0, mbit = -1, mctx = 0, wsel = 0, pr = 2048, pm = 2048, pa = 0, pb = 0, ia = 0, ib = 0, lim = 255;
    function bytectx() {
      const c = buf[pos - 1];
      if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c >= 128) word = Math.imul(word + c + 1, 0x2F0B4A27) | 0; else { if (word) pword = word; word = 0; }
      H[0] = Math.imul(c4 & 0xff, 0x9E3779B1) + 1;
      H[1] = Math.imul(c4 & 0xffff, 0x85EBCA6B) + 2;
      H[2] = Math.imul(c4 & 0xffffff, 0xC2B2AE35) + 3;
      H[3] = Math.imul(c4, 0x27D4EB2F) + 4;
      H[4] = Math.imul(Math.imul(c4, 0x165667B1) ^ Math.imul(c8 & 0xffff, 0x9E3779B1), 0x85EBCA6B) + 5;
      H[5] = Math.imul(word, 0xD2511F53) + 6;
      H[6] = Math.imul(Math.imul(word, 0x2545F491) ^ Math.imul(c4 >>> 24 | 0, 0x9E3779B1), 0xC2B2AE35) + 7;
      H[7] = Math.imul(Math.imul(c4, 0x1B873593) ^ Math.imul(buf[pos - 5] || 0, 0x9E3779B1), 0x85EBCA6B) + 8;
      if (c === 60 || c === 62 || c === 32 || c === 34 || c === 59 || c === 58 || c === 61 || c === 10) { if (tok) ptok = tok; tok = Math.imul(c + 1, 0x3C6EF372) | 0; } else tok = Math.imul(tok + c + 1, 0x2F0B4A27) | 0;
      H[8] = Math.imul(tok, 0xA54FF53A) + 9;
      H[9] = Math.imul(Math.imul(tok, 0x510E527F) ^ Math.imul(ptok, 0x9B05688C), 0x1F83D9AB) + 10;
      if (c === 60) { inTag = 1; tagH = 0; attH = 0; inQ = 0; stg = 0; }
      else if (inTag) {
        if (inQ) { if (c === inQ) inQ = 0; }
        else if (c === 34 || c === 39) inQ = c;
        else if (c === 62) inTag = 0;
        else if (c === 32) { stg = 1; attH = 0; }
        else if (c !== 61) { if (stg === 0) tagH = Math.imul(tagH + c + 1, 0x2F0B4A27) | 0; else attH = Math.imul(attH + c + 1, 0x2F0B4A27) | 0; }
      }
      H[10] = Math.imul(Math.imul(c4, 0x3D4D51CB) ^ Math.imul(c8, 0x9E3779B1), 0xB5297A4D) + 11;
      H[11] = Math.imul((c4 >>> 8) & 0xffff, 0xCC9E2D51) + 12;
      H[12] = Math.imul(Math.imul(tagH, 0x7FEB352D) ^ Math.imul(attH + (inQ << 8) + (inTag << 16), 0x846CA68B) ^ Math.imul(c4 & 0xff, 0x9E3779B1), 0x85EBCA6B) + 13;
      H[13] = Math.imul(Math.imul(word, 0x1B873593) ^ Math.imul(pword, 0xE6546B64), 0xC2B2AE35) + 14;
      // match model
      if (mlen > 0 && buf[mptr] === c) { mlen++; mptr++; } else mlen = 0;
      if (pos >= 5) {
        const h = (Math.imul(c4, 0x9E3779B1) ^ Math.imul(buf[pos - 5], 0x85EBCA6B)) >>> (32 - MB);
        if (mlen === 0) { const p = MT[h]; if (p > 0) { let l = 0; while (l < 32 && p - 1 - l >= 0 && buf[p - 1 - l] === buf[pos - 1 - l]) l++; if (l >= 5) { mlen = l; mptr = p; } } }
        MT[h] = pos;
      }
    }
    function predict() {
      let n = 0;
      for (let i = 0; i < NC; i++) {
        const j = (Math.imul(H[i] ^ Math.imul(c0, 0x2F0B4A27), 0x9E3779B1) >>> SH); idx[i] = j;
        const pp = T[i][j]; X[n++] = ST[pp >> 4]; X[n++] = N[i][j] === 0 ? 0 : (pp - 32768) >> 5;
      }
      X[n++] = ST[o0p[c0] >> 4];
      mbit = -1; mctx = 0;
      if (mlen > 0 && mptr < pos) {
        const pb8 = buf[mptr] | 256, bc = 32 - Math.clz32(c0) - 1; // bits seen
        if ((pb8 >> (8 - bc)) === c0) { mbit = (pb8 >> (7 - bc)) & 1; mctx = Math.min(mlen, 31) * 2 + (bc === 0 ? 0 : 1); const s = ST[mp[mctx] >> 4]; X[n++] = mbit ? s : -s; } else X[n++] = 0;
      } else X[n++] = 0;
      X[n++] = 256;
      wsel = ((mbit < 0 ? 0 : mlen < 16 ? 1 : 2) * 256 + c0) * NI;
      wsel2 = (mbit < 0 ? 0 : Math.min(mlen, 31) + 1) * NI;
      wsel3 = (c4 & 0xff) * NI; let dot = 0, dot2 = 0, dot3 = 0; for (let i = 0; i < NI; i++) { const xi = X[i]; dot += xi * W[wsel + i]; dot2 += xi * W2[wsel2 + i]; dot3 += xi * W3[wsel3 + i]; }
      f1 = Math.max(-2047, Math.min(2047, Math.floor(dot / 65536))); f2 = Math.max(-2047, Math.min(2047, Math.floor(dot2 / 65536))); f3 = Math.max(-2047, Math.min(2047, Math.floor(dot3 / 65536)));
      pm1 = squash(f1); pm2 = squash(f2); pm3 = squash(f3);
      fsel = (mbit < 0 ? 0 : 1) * 4 * 128 + (c0 & 127) * 4;
      pm = squash(Math.floor((f1 * FW[fsel] + f2 * FW[fsel + 1] + f3 * FW[fsel + 2]) / 65536)); pf = pm;
      ia = c0 * 33; ib = (((c4 & 0xff) << 8 | c0) & 0xffff) * 33;
      const s = ST[pm] + 2048, lo = s >> 7, w = s & 127;
      ia += lo; ib += lo; pa = (a1[ia] * (128 - w) + a1[ia + 1] * w) >> 11; pb = (a2[ib] * (128 - w) + a2[ib + 1] * w) >> 11; 
      
      let p = (pm * 3 + pa + 2) >> 2; if (p < 1) p = 1; else if (p > 4095) p = 4095;
      return (pr = p);
    }
    
    function update(y) {
      const e1 = ((y << 12) - pm1) * 24, e2 = ((y << 12) - pm2) * 24, e3 = ((y << 12) - pm3) * 24, ef = ((y << 12) - pf) * 2;
      FW[fsel] += (f1 * ef + 32768) >> 16; FW[fsel + 1] += (f2 * ef + 32768) >> 16; FW[fsel + 2] += (f3 * ef + 32768) >> 16;
      for (let i = 0; i < NI; i++) { W[wsel + i] += ((X[i] * e1 + 32768) >> 16); W2[wsel2 + i] += ((X[i] * e2 + 32768) >> 16); W3[wsel3 + i] += ((X[i] * e3 + 32768) >> 16); }
      const g = (y << 16) + (y << 6) - y - y;
      a1[ia] += (g - a1[ia]) >> 6; a1[ia + 1] += (g - a1[ia + 1]) >> 6; a2[ib] += (g - a2[ib]) >> 6; a2[ib + 1] += (g - a2[ib + 1]) >> 6;
      const tgt = y << 16;
      for (let i = 0; i < NC; i++) { const t = T[i], nn = N[i], j = idx[i], k = nn[j]; t[j] += (((tgt - t[j]) * RT[k]) >> 15); if (k < 30) nn[j] = k + 1; }
      { const k = o0n[c0]; o0p[c0] += (((tgt - o0p[c0]) * RT[k]) >> 15); if (k < 60) o0n[c0] = k + 1; }
      if (mbit >= 0) { const hit = mbit === y ? 1 : 0, k = mn[mctx]; mp[mctx] += ((((hit << 16) - mp[mctx]) * RT[k]) >> 15); if (k < 250) mn[mctx] = k + 1; if (!hit) mlen = 0; }
      c0 = (c0 << 1) | y;
      if (c0 >= 256) { const c = c0 & 255; buf[pos++] = c; c8 = (c8 << 8) | (c4 >>> 24); c4 = ((c4 << 8) | c) | 0; c0 = 1; bytectx(); }
    }
    bytectx();
    return { predict, update };
  }

  async function compress(src, onP) {
    const n = src.length, m = Model(n), out = []; let x1 = 0, x2 = 0xFFFFFFFF;
    for (let i = 0; i < n; i++) {
      const c = src[i];
      for (let b = 7; b >= 0; b--) {
        const y = (c >> b) & 1, p = m.predict(), xm = (x1 + Math.floor((x2 - x1) / 4096) * p) >>> 0;
        if (y) x2 = xm; else x1 = (xm + 1) >>> 0;
        m.update(y);
        while (((x1 ^ x2) & 0xff000000) === 0) { out.push(x2 >>> 24); x1 = (x1 << 8) >>> 0; x2 = ((x2 << 8) | 255) >>> 0; }
      }
      if ((i & 0xFFFF) === 0xFFFF && onP) { onP(i / n); await new Promise(r => setTimeout(r, 0)); }
    }
    out.push(x1 >>> 24, (x1 >>> 16) & 255, (x1 >>> 8) & 255, x1 & 255);
    return Uint8Array.from(out);
  }
  async function decompress(src, n, onP) {
    const m = Model(n), out = new Uint8Array(n); let x1 = 0, x2 = 0xFFFFFFFF, x = 0, ip = 0;
    for (let i = 0; i < 4; i++) x = ((x << 8) | (src[ip++] || 0)) >>> 0;
    for (let i = 0; i < n; i++) {
      let c = 0;
      for (let b = 0; b < 8; b++) {
        const p = m.predict(), xm = (x1 + Math.floor((x2 - x1) / 4096) * p) >>> 0, y = x <= xm ? 1 : 0;
        if (y) x2 = xm; else x1 = (xm + 1) >>> 0;
        m.update(y); c = (c << 1) | y;
        while (((x1 ^ x2) & 0xff000000) === 0) { x1 = (x1 << 8) >>> 0; x2 = ((x2 << 8) | 255) >>> 0; x = ((x << 8) | (src[ip++] || 0)) >>> 0; }
      }
      out[i] = c;
      if ((i & 0xFFFF) === 0xFFFF && onP) { onP(i / n); await new Promise(r => setTimeout(r, 0)); }
    }
    return out;
  }
  return { compress, decompress };
})();

const USCD = (() => {
  const SK = [['margin','2'],['marginTop','2'],['marginBottom','2'],['marginLeft','2'],['marginRight','2'],['allowMarginOverride',true],
    ['bgType','solid'],['bgColor','#ffffff'],['bgColor2','#e3f0ff'],['angle','135'],['spacing','1.5'],['font','Default'],['zoom',100],['wordSpacing','0'],
    ['watermark',''],['wmColor','#000000'],['wmFontSize','72'],['wmPosition','center'],['wmBold',false],['wmFont',''],
    ['pnEnabled',false],['pnPages',''],['pnStart','1'],['pnPosition','top-center'],['pnFormats',[]],['pnSize','11'],['pnColor','#888888'],['pnHighlight','#ffffff'],
    ['customMarginsEnabled',false],['activeMargins',[]],['customMargins',[]],
    ['scalingEnabled',false],['lazyPagesEnabled',false],['lazyPagesManual',false],['scaleUnit','cm'],['scaleInterval',1],['scaleRulerSize','28'],
    ['awSpellCheck',false],['awWordPred',false],['awAutoAssist',false],['awGrammarCheck',false],['awOffensive',false],['awPlaceholder',false],
    ['editorMode','editing'],['latexCustomColor','#1976d2'],['lockedImageSrcs',[]],['redirPreview',true],['awSentPred',false]];
  const TOP = {title:'t', settings:'s', embeddedFonts:'ef', importedFontLinks:'fl', meta:'m'};
  const J = JSON.stringify;
  const LO = 0xE000, HI = 0xF8FF;
  const yieldUI = () => new Promise(r => setTimeout(r, 0));

  function crc32(b) {
    let t = crc32._t;
    if (!t) { t = crc32._t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } }
    let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = t[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  // escape: PUA range + \0 (separator) + \2 \3 (blob markers)
  const esc = s => s.replace(/[\uE000-\uF8FF\u0000\u0002\u0003]/g, c => '\uE000' + c);
  function b64ToBytes(b64) { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function bytesToB64(u) { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
  // tags are split into name + attribute pieces so repeated style="…"/class="…" dedupe across different tags
  function tokenize(s) {
    const out = [], re = /<[^>]*>|[^<]+|</g; let m;
    while ((m = re.exec(s))) {
      const t = m[0];
      if (t[0] === '<') { if (t.length > 12) for (const x of t.match(/<[\w!\/-]*|\s+[^\s=>]+(?:=(?:"[^"]*"|'[^']*'|[^\s>]*))?|[\s\S]/g)) out.push(x); else out.push(t); }
      else if (t.length < 60) out.push(t);
      else for (const x of (t.match(/[^.!?\n]+[.!?]*\s*|[.!?\n]+\s*/g) || [t])) out.push(x);
    }
    return out;
  }
  function decStr(s, dict, blobStr) {
    const parts = []; let st = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c === 2) {
        const j = s.indexOf('\u0003', i); parts.push(s.slice(st, i)); parts.push(blobStr(parseInt(s.slice(i + 1, j), 36))); i = j; st = j + 1;
      } else if (c >= LO && c <= HI) {
        parts.push(s.slice(st, i));
        if (c === LO) { parts.push(s[i + 1]); i++; } else parts.push(dict[c - LO - 1]);
        st = i + 1;
      }
    }
    parts.push(s.slice(st)); return parts.join('');
  }
  async function streamBytes(bytes, Ctor, fmt) {
    const s = new Blob([bytes]).stream().pipeThrough(new Ctor(fmt));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }

  function pack(data) {
    const o = {}, blobs = [], bidx = new Map();
    const extract = str => str.replace(/data:([\w.+\/-]+);base64,([A-Za-z0-9+\/]+={0,2})/g, (m, mime, b64) => {
      if (b64.length < 64) return m;
      const key = mime + '|' + b64; let id = bidx.get(key);
      if (id === undefined) {
        let u; try { u = b64ToBytes(b64); if (bytesToB64(u) !== b64) return m; } catch (_) { return m; }
        id = blobs.length; blobs.push({ mime, u }); bidx.set(key, id);
      }
      return '\u0002' + id.toString(36) + '\u0003';
    });
    const prep = s => extract(esc(s));
    if (data.title) o.t = data.title;
    const s = {}, src = data.settings || {};
    SK.forEach(([k, d], i) => { if (k in src && J(src[k]) !== J(d)) s[i.toString(36)] = src[k]; });
    const known = new Set(SK.map(x => x[0]));
    Object.keys(src).forEach(k => { if (!known.has(k) && src[k] !== undefined) s['~' + k] = src[k]; });
    if (Object.keys(s).length) o.s = s;
    if (data.embeddedFonts) {
      const ef = {};
      Object.entries(data.embeddedFonts).forEach(([n, v]) => ef[n] = (v && v.type === 'file' && Object.keys(v).length === 2 && typeof v.data === 'string') ? prep(v.data) : v);
      o.ef = ef;
    }
    if (data.importedFontLinks && data.importedFontLinks.length) o.fl = data.importedFontLinks;
    const m = data.meta || {}, mo = {};
    if (m.exportedAt) { const ms = Date.parse(m.exportedAt); mo.ea = (!isNaN(ms) && new Date(ms).toISOString() === m.exportedAt) ? ms.toString(36) : m.exportedAt; }
    if (m.version && m.version !== '3.1') mo.v = m.version;
    if (m.app && m.app !== 'Sugarcane Editor') mo.a = m.app;
    if (m.pageCount !== undefined && m.pageCount !== data.pages.length) mo.pc = m.pageCount;
    if (m.lastLoaded !== undefined) mo.ll = m.lastLoaded;
    if (m.lockImages) mo.li = 1;
    Object.keys(m).forEach(k => { if (!['exportedAt','version','app','pageCount','lastLoaded','lockImages'].includes(k)) mo['~' + k] = m[k]; });
    if (Object.keys(mo).length) o.m = mo;
    Object.keys(data).forEach(k => { if (!(k in TOP) && !['pages','headers','footers'].includes(k) && data[k] !== undefined) o['~' + k] = data[k]; });

    const heads = data.headers || [], foots = data.footers || [];
    const all = [...data.pages, ...heads, ...foots].map(prep);
    const toks = all.map(tokenize), cnt = new Map();
    toks.forEach(a => a.forEach(t => cnt.set(t, (cnt.get(t) || 0) + 1)));
    const cands = [];
    cnt.forEach((c, t) => { if (c > 1) { const sv = (t.length - 1) * c - (t.length + 1); if (sv > 0) cands.push([t, sv]); } });
    cands.sort((a, b) => b[1] - a[1]);
    const list = []; // CM models repeats itself; a dictionary only hurts it (~3.5% bigger)
    const map = new Map(list.map((t, i) => [t, String.fromCharCode(LO + 1 + i)]));
    const enc = toks.map(a => a.map(t => map.get(t) || t).join(''));
    const np = data.pages.length, nh = heads.length;
    o.d = list;
    o.p = enc.slice(0, np);
    const h = enc.slice(np, np + nh), f = enc.slice(np + nh);
    if (h.some(x => x)) o.h = h; else if (nh) o.hn = nh;
    if (f.some(x => x)) o.f = f; else if (foots.length) o.fn = foots.length;
    return { o, blobs };
  }

  async function unpack(o, onProgress, blobs) {
    const bc = [];
    const blobStr = i => bc[i] !== undefined ? bc[i] : (bc[i] = 'data:' + blobs[i].mime + ';base64,' + bytesToB64(blobs[i].u));
    const dict = (o.d || []).map(e => decStr(e, [], blobStr));
    const total = (o.p || []).reduce((a, x) => a + x.length, 0) + (o.h || []).reduce((a, x) => a + x.length, 0) + (o.f || []).reduce((a, x) => a + x.length, 0) || 1;
    let done = 0, last = performance.now();
    const dec = async arr => {
      const out = [];
      for (const s of arr) {
        out.push(decStr(s, dict, blobStr)); done += s.length;
        if (performance.now() - last > 30) { last = performance.now(); onProgress && onProgress(done / total); await yieldUI(); }
      }
      return out;
    };
    const pages = await dec(o.p || []);
    const headers = o.h ? await dec(o.h) : Array(o.hn || 0).fill('');
    const footers = o.f ? await dec(o.f) : Array(o.fn || 0).fill('');
    onProgress && onProgress(1);
    const settings = {};
    SK.forEach(([k, d]) => settings[k] = JSON.parse(J(d)));
    const sv = o.s || {};
    Object.keys(sv).forEach(k => { if (k[0] === '~') settings[k.slice(1)] = sv[k]; else { const e = SK[parseInt(k, 36)]; if (e) settings[e[0]] = sv[k]; } });
    const m = o.m || {};
    const meta = { exportedAt: m.ea ? (/^[0-9a-z]+$/.test(m.ea) && !/T/.test(m.ea) ? new Date(parseInt(m.ea, 36)).toISOString() : m.ea) : undefined,
      version: m.v || '3.1', app: m.a || 'Sugarcane Editor', pageCount: m.pc !== undefined ? m.pc : pages.length };
    if (m.ll !== undefined) meta.lastLoaded = m.ll;
    if (m.li) meta.lockImages = true;
    Object.keys(m).forEach(k => { if (k[0] === '~') meta[k.slice(1)] = m[k]; });
    const data = { title: o.t || '', settings, pages, headers, footers, meta };
    if (o.ef) { data.embeddedFonts = {}; Object.entries(o.ef).forEach(([n, v]) => data.embeddedFonts[n] = typeof v === 'string' ? { type: 'file', data: decStr(v, dict, blobStr) } : v); }
    if (o.fl) data.importedFontLinks = o.fl;
    Object.keys(o).forEach(k => { if (k[0] === '~') data[k.slice(1)] = o[k]; });
    return data;
  }

  const u32 = n => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b; };
  function serialize(o, blobs) {
    const nd = (o.d || []).length, np = o.p.length, nh = o.h ? o.h.length : 0, nf = o.f ? o.f.length : 0;
    const text = [...(o.d || []), ...o.p, ...(o.h || []), ...(o.f || [])].join('\u0000');
    const meta = {}; Object.keys(o).forEach(k => { if (!['d','p','h','f'].includes(k)) meta[k] = o[k]; });
    meta.n = [nd, np, nh, nf]; meta.b = blobs.map(b => [b.mime, b.u.length]);
    const mb = new TextEncoder().encode(J(meta)), tb = new TextEncoder().encode(text);
    const parts = [u32(mb.length), mb, u32(tb.length), tb, ...blobs.map(b => b.u)];
    const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let off = 0;
    parts.forEach(p => { out.set(p, off); off += p.length; });
    return out;
  }
  function deserialize(body) {
    const dv = new DataView(body.buffer, body.byteOffset, body.length), td = new TextDecoder();
    const ml = dv.getUint32(0), meta = JSON.parse(td.decode(body.subarray(4, 4 + ml)));
    const tl = dv.getUint32(4 + ml), arr = td.decode(body.subarray(8 + ml, 8 + ml + tl)).split('\u0000');
    let off = 8 + ml + tl; const blobs = meta.b.map(([mime, len]) => { const u = body.subarray(off, off + len); off += len; return { mime, u }; });
    const [nd, np, nh, nf] = meta.n; delete meta.n; delete meta.b;
    let i = 0; meta.d = arr.slice(i, i += nd); meta.p = arr.slice(i, i += np);
    if (nh) meta.h = arr.slice(i, i += nh); if (nf) meta.f = arr.slice(i, i += nf);
    return { o: meta, blobs };
  }

  async function encode(data, onProgress) {
    const P = (p, t) => onProgress && onProgress(p, t);
    P(0.1, 'Extracting images & fonts…'); await yieldUI();
    P(0.3, 'Finding repeated snippets…'); await yieldUI();
    const { o, blobs } = pack(data);
    P(0.5, 'Verifying round-trip…'); await yieldUI();
    const back = await unpack(o, null, blobs);
    const same = back.pages.every((p, i) => p === data.pages[i]) && (data.headers || []).every((p, i) => p === back.headers[i]) && (data.footers || []).every((p, i) => p === back.footers[i]) &&
      (!data.embeddedFonts || J(back.embeddedFonts) === J(data.embeddedFonts));
    if (!same) throw new Error('uSCD verification failed — nothing exported');
    P(0.7, 'Deflating…'); await yieldUI();
    const raw = serialize(o, blobs);
    let body = raw, flags = 0, ver = 2;
    if (typeof CompressionStream !== 'undefined') {
      try { const z = await streamBytes(raw, CompressionStream, 'deflate-raw'); if (z.length < raw.length) { body = z; flags = 1; } } catch (_) {}
    }
    // v3: context-mixing on text part (~25% smaller than deflate), deflate on binary tail
    try {
      const hl = headLen(raw), isP = m => /png|jpe?g|webp|gif|avif|heic|woff|video|audio|zip|mp4|webm/i.test(m);
      if (hl < 48e6) {
        const cmP = [raw.subarray(0, hl)], stP = []; let off = hl;
        blobs.forEach(bl => { const seg = raw.subarray(off, off + bl.u.length); off += bl.u.length; (isP(bl.mime) ? stP : cmP).push(seg); });
        const cat = ps => { const r = new Uint8Array(ps.reduce((x, q) => x + q.length, 0)); let o2 = 0; ps.forEach(q => { r.set(q, o2); o2 += q.length; }); return r; };
        const cmRaw = cat(cmP); let tail = cat(stP), tf = 0;
        const cmb = await CM2.compress(cmRaw, f => P(0.72 + f * 0.25, 'Squeezing…'));
        if (tail.length && typeof CompressionStream !== 'undefined') { try { const z = await streamBytes(tail, CompressionStream, 'deflate-raw'); if (z.length < tail.length) { tail = z; tf = 1; } } catch (_) {} }
        const v3 = new Uint8Array(9 + cmb.length + tail.length), d3 = new DataView(v3.buffer);
        d3.setUint32(0, cmRaw.length); v3[4] = tf; d3.setUint32(5, cmb.length); v3.set(cmb, 9); v3.set(tail, 9 + cmb.length);
        if (v3.length < body.length) {
          let ok = true;
          if (cmRaw.length < 6e6) { const back = await CM2.decompress(cmb, cmRaw.length); ok = crc32(back) === crc32(cmRaw); }
          if (ok) { body = v3; flags = 6; ver = 4; }
        }
      }
    } catch (_) {}
    const out = new Uint8Array(14 + body.length), dv = new DataView(out.buffer);
    out.set([0x55, 0x53, 0x43, 0x44, ver, flags], 0);
    dv.setUint32(6, crc32(raw)); dv.setUint32(10, raw.length);
    out.set(body, 14);
    P(1, 'Done');
    return out;
  }
  function headLen(raw) { const dv = new DataView(raw.buffer, raw.byteOffset, raw.length), ml = dv.getUint32(0); return 8 + ml + dv.getUint32(4 + ml); }

  async function decode(buf, onStage) {
    const b = new Uint8Array(buf);
    if (b.length < 14 || b[0] !== 0x55 || b[1] !== 0x53 || b[2] !== 0x43 || b[3] !== 0x44) throw new Error('Not a valid uSCD file');
    if (b[4] > 4) throw new Error('uSCD format v' + b[4] + ' is newer than this editor supports');
    const flags = b[5], dv = new DataView(b.buffer, b.byteOffset), crc = dv.getUint32(6), rawLen = dv.getUint32(10);
    let body = b.subarray(14);
    if (flags & 2) {
      const d3 = new DataView(body.buffer, body.byteOffset), hl0 = d3.getUint32(0), tf = body[4], cl = d3.getUint32(5);
      onStage && onStage('Unsqueezing…');
      const head = await (b[4] >= 4 ? CM2 : CM).decompress(body.subarray(9, 9 + cl), hl0, f => onStage && onStage('Unsqueezing… ' + Math.round(f * 100) + '%'));
      let tail = body.subarray(9 + cl);
      if (tf) tail = await streamBytes(tail, DecompressionStream, 'deflate-raw');
      if (flags & 4) {
        const isP = m => /png|jpe?g|webp|gif|avif|heic|woff|video|audio|zip|mp4|webm/i.test(m);
        const hl = headLen(head), dh = new DataView(head.buffer, head.byteOffset, head.length), ml = dh.getUint32(0);
        const meta = JSON.parse(new TextDecoder().decode(head.subarray(4, 4 + ml)));
        const parts = [head.subarray(0, hl)]; let cp = hl, sp = 0;
        meta.b.forEach(([mime, len]) => { if (isP(mime)) { parts.push(tail.subarray(sp, sp + len)); sp += len; } else { parts.push(head.subarray(cp, cp + len)); cp += len; } });
        body = new Uint8Array(parts.reduce((x, q) => x + q.length, 0)); let o2 = 0; parts.forEach(q => { body.set(q, o2); o2 += q.length; });
      } else { body = new Uint8Array(hl0 + tail.length); body.set(head, 0); body.set(tail, hl0); }
    } else if (flags & 1) {
      if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot decompress uSCD files');
      onStage && onStage('Inflating…'); body = await streamBytes(body, DecompressionStream, 'deflate-raw');
    }
    if (body.length !== rawLen || crc32(body) !== crc) throw new Error('uSCD file is corrupted (integrity check failed)');
    if (b[4] === 1) return { o: JSON.parse(new TextDecoder().decode(body)), blobs: [], rawLen, packedLen: b.length, flags };
    const { o, blobs } = deserialize(body);
    return { o, blobs, rawLen, packedLen: b.length, flags };
  }
  return { encode, decode, unpack, pack };
})();

function _uscdProgUI(label, pct) {
  let el = document.getElementById('uscdExpProg');
  if (!el) {
    el = document.createElement('div'); el.id = 'uscdExpProg';
    el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:100000;background:#222;color:#fff;padding:12px 16px;border-radius:12px;font:13px system-ui,sans-serif;min-width:240px;box-shadow:0 6px 24px rgba(0,0,0,.35)';
    el.innerHTML = '<div id="uscdExpLbl" style="margin-bottom:8px"></div><div style="height:6px;background:#555;border-radius:3px;overflow:hidden"><div id="uscdExpFill" style="height:100%;width:0;background:hsl(calc(122.4 * var(--sc-hk,1) + var(--sc-rb,0)) calc(39.4% * var(--sc-rs,1)) calc(49.2% + var(--sc-rl,0%)));transition:width .15s"></div></div>';
    document.body.appendChild(el);
  }
  document.getElementById('uscdExpLbl').textContent = 'uSCD: ' + label;
  document.getElementById('uscdExpFill').style.width = Math.round(pct * 100) + '%';
  if (pct >= 1) setTimeout(() => el.remove(), 600);
}

async function exportUSCD() {
  closeMdl('exportMdl');
  if (!_scGate('exportUSCD')) return;
  try {
    lazyHydrateAll(false);
    _uscdProgUI('Collecting…', 0.02);
    const quality = EXP.scdQuality / 100;
    const lockImages = !!(document.getElementById('scdLockImages') && document.getElementById('scdLockImages').checked);
    const data = collectData();
    data.meta.lockImages = lockImages;
    if (quality < 1) {
      data.pages = await Promise.all(data.pages.map(async pageHtml => {
        const div = document.createElement('div'); div.innerHTML = pageHtml;
        for (const img of [...div.querySelectorAll('img')]) { try { img.src = await compressImgToDataUrl(img.src, quality); } catch (e) {} }
        return div.innerHTML;
      }));
    }
    const bytes = await USCD.encode(data, (p, t) => _uscdProgUI(t, p));
    dlBlob(new Blob([bytes], { type: 'application/x-sugarcane-uscd' }), safeFile(getTitle()) + '.uscd');
    const full = new Blob([J0(data)]).size;
    showToast('Exported .uscd — ' + Math.round(bytes.length / 1024) + ' KB (' + Math.round(100 - bytes.length / full * 100) + '% smaller than .scd)', 'success');
  } catch (err) { _uscdProgUI('Failed', 1); showToast('uSCD export failed: ' + err.message, 'error'); }
}
function J0(d) { return JSON.stringify(d, null, 2); }

/* ── uSCD import screen ── */
async function handleUSCDImport(file) {
  const status = document.getElementById('uscdStatus'), fill = document.getElementById('uscdFill'), panel = document.getElementById('uscdPanel'), det = document.getElementById('uscdDetails');
  document.getElementById('importDZ').style.display = 'none';
  panel.style.display = 'block'; fill.style.background = 'var(--ui-accent)'; fill.style.width = '5%';
  document.getElementById('uscdName').textContent = file.name;
  det.innerHTML = '';
  const row = (k, v) => { det.insertAdjacentHTML('beforeend', '<div style="color:#888">' + k + '</div><div id="" style="font-weight:500;word-break:break-all">' + String(v).replace(/</g, '&lt;') + '</div>'); };
  const kb = n => n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : Math.round(n / 1024 * 10) / 10 + ' KB';
  try {
    status.style.color = 'var(--ui-link)'; status.textContent = 'Reading file…';
    const buf = await file.arrayBuffer(); await delay(0);
    fill.style.width = '15%'; status.textContent = 'Decompressing & verifying…';
    const { o, blobs, rawLen, packedLen, flags } = await USCD.decode(buf, t => { status.textContent = t; });
    fill.style.width = '30%';
    const nPages = (o.p || []).length;
    row('Title', o.t || '(untitled)'); row('File size', kb(packedLen));
    row('Compression', (flags & 2) ? 'Context mixing (lossless)' : (flags & 1) ? 'Deflate + snippets' : 'Snippets only'); row('Packed payload', kb(rawLen));
    row('Pages', nPages); row('Snippet dictionary', (o.d || []).length + ' entries');
    row('Embedded fonts', o.ef ? Object.keys(o.ef).length : 0); row('Extracted images/fonts', blobs.length);
    if (o.m && o.m.ea) { try { row('Exported', new Date(parseInt(o.m.ea, 36)).toLocaleString()); } catch (_) {} }
    row('Integrity', '✓ checksum OK');
    status.textContent = 'Translating…';
    const data = await USCD.unpack(o, p => { fill.style.width = (30 + p * 60) + '%'; status.textContent = 'Translating… ' + Math.round(p * 100) + '%'; }, blobs);
    if (!data.pages || !data.pages.length) throw new Error('Not a valid uSCD document');
    row('Expands to', kb(new Blob([JSON.stringify(data)]).size));
    fill.style.width = '95%'; status.textContent = 'Loading…';
    const ip = document.getElementById('importProg'); ip.style.display = 'block'; document.getElementById('importFill').style.width = '90%';
    if (isLegacyFile(data)) {
      _pendingImport = { data, file }; panel.style.display = 'none'; ip.style.display = 'none'; status.textContent = ''; showImportChoice(file); return;
    }
    await finishImport(data, file, false);
    panel.style.display = 'none';
  } catch (err) {
    fill.style.background = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; fill.style.width = '100%';
    status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Error: ' + err.message;
  }
}

function exportTXTWithOpts() {
  lazyHydrateAll(false);
  const isMd = EXP.txtFmt === 'md';
  if (isMd) {
    // Convert HTML to basic Markdown
    const parts = [...document.querySelectorAll('#editorArea .page-content')].map(p => htmlToMarkdown(p));
    dlBlob(new Blob([parts.join('\n\n---\n\n')], {type:'text/markdown;charset=utf-8'}), safeFile(getTitle()) + '.md');
    showToast('Exported as .md', 'success');
  } else {
    exportTXT();
  }
}

function htmlToMarkdown(el) {
  // Basic HTML-to-Markdown converter
  let md = '';
  const processNode = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    const tag = node.tagName ? node.tagName.toLowerCase() : '';
    const inner = [...node.childNodes].map(processNode).join('');
    switch(tag) {
      case 'h1': return `# ${inner}\n\n`;
      case 'h2': return `## ${inner}\n\n`;
      case 'h3': return `### ${inner}\n\n`;
      case 'h4': return `#### ${inner}\n\n`;
      case 'h5': return `##### ${inner}\n\n`;
      case 'h6': return `###### ${inner}\n\n`;
      case 'p': return `${inner}\n\n`;
      case 'br': return '\n';
      case 'strong': case 'b': return `**${inner}**`;
      case 'em': case 'i': return `*${inner}*`;
      case 'u': return `<u>${inner}</u>`;
      case 's': case 'strike': return `~~${inner}~~`;
      case 'a': return `[${inner}](${node.href || ''})`;
      case 'img': return `![${node.alt || ''}](${node.src || ''})`;
      case 'ul': return inner + '\n';
      case 'ol': return inner + '\n';
      case 'li': return `- ${inner}\n`;
      case 'blockquote': return inner.split('\n').map(l => `> ${l}`).join('\n') + '\n\n';
      case 'pre': case 'code': return `\`\`\`\n${inner}\n\`\`\`\n\n`;
      case 'hr': return '\n---\n\n';
      case 'table': return inner + '\n\n';
      case 'tr': return '| ' + inner.trim().replace(/\|$/, '') + '\n';
      case 'td': case 'th': return `${inner} | `;
      default: return inner;
    }
  };
  return [...el.childNodes].map(processNode).join('').trim();
}

async function exportImgWithOpts() {
  lazyHydrateAll(false);
  if (!_scGate('exportImgWithOpts')) return;
  const fmt = EXP.jpgFmt;
  const bundleEl = document.getElementById('jpgBundle');
  const bundle = bundleEl ? bundleEl.checked : !!EXP.jpgBundle;
  const mimeMap = {jpg:'image/jpeg', png:'image/png', webp:'image/webp'};
  const extMap  = {jpg:'jpg', png:'png', webp:'webp'};
  const mime = mimeMap[fmt] || 'image/jpeg';
  const ext  = extMap[fmt] || 'jpg';
  const quality = fmt === 'png' ? 1 : 0.92;

  let pages = [...document.querySelectorAll('#editorArea .page')];
  if (Array.isArray(S.exportPageFilter)) pages = pages.filter((_, idx) => S.exportPageFilter.includes(idx + 1));
  const title = safeFile(getTitle());
  const origZ = S.zoom; S.zoom = 100; applyZoom();
  hideRulersForExport();
  await delay(120);

  const blobs = [];
  for (let i = 0; i < pages.length; i++) {
    const clone = pages[i].cloneNode(true);
    clone.style.cssText += ';position:absolute;left:-9999px;top:0';
    document.body.appendChild(clone);
    try {
      await delay(80);
      const canvas = await h2c(clone, {scale:3,useCORS:true,allowTaint:true,backgroundColor:'#fff',logging:false});
      const blob = await new Promise(res => canvas.toBlob(res, mime, quality));
      blobs.push({blob, name: `${title}_page${i+1}.${ext}`});
      await delay(50);
    } finally {
      // Always detach the off-screen clone, even if html2canvas throws —
      // otherwise a failed render permanently orphans a full .page clone
      // in document.body, which every unscoped page-selector (including
      // the .scd exporter) will then count as a real, extra page.
      clone.remove();
    }
  }
  S.zoom = origZ; applyZoom();
  restoreRulersAfterExport();

  if (S.exportSilent) {
    S.lastImgExport = {blobs, bundle, ext, title};
    return;
  }

  if (bundle && blobs.length > 1) {
    // Bundle as ZIP using JSZip if available, else fall back to one-by-one
    if (window.JSZip) {
      const zip = new JSZip();
      blobs.forEach(({blob, name}) => zip.file(name, blob));
      const zipBlob = await zip.generateAsync({type:'blob'});
      dlBlob(zipBlob, title + '_pages.zip');
      showToast(`${blobs.length} pages bundled as ZIP`, 'success');
    } else {
      // No JSZip — download individually
      for (const {blob, name} of blobs) { dlBlob(blob, name); await delay(50); }
      showToast(`${blobs.length} ${ext.toUpperCase()} file(s) downloaded`, 'success');
    }
  } else {
    for (const {blob, name} of blobs) { dlBlob(blob, name); await delay(50); }
    showToast(`${blobs.length} ${ext.toUpperCase()} file(s) downloaded`, 'success');
  }
}


/* ═══════════════════════════════════════════════════════
   PAGE SCALING RULERS
═══════════════════════════════════════════════════════ */
const SCALE_STATE = {
  enabled: false,
  unit: 'cm',       // 'cm'|'mm'|'inch'|'px'
  interval: 1,      // tick interval in selected unit
  rulerSize: 28,    // ruler width/height in px
};

// Page size, per page. A page keeps its own size in --pg-w / --pg-h (cm) on the .page element; no variables = A4 portrait.
const PG_SIZES = {
  a3: ['A3', 29.7, 42], a4: ['A4', 21, 29.7], a5: ['A5', 14.8, 21], a6: ['A6', 10.5, 14.8], b5: ['B5', 17.6, 25],
  letter: ['Letter', 21.59, 27.94], legal: ['Legal', 21.59, 35.56], tabloid: ['Tabloid', 27.94, 43.18], executive: ['Executive', 18.41, 26.67],
  custom: ['Custom', 0, 0]
};
const PG_PX = 37.7953;
const PGUI = { sel: null, q: '' };
function pgOf(el) {
  var st = el && el.style, w = st ? parseFloat(st.getPropertyValue('--pg-w')) : 0, h = st ? parseFloat(st.getPropertyValue('--pg-h')) : 0;
  if (!(w > 0) || !(h > 0)) return { key: 'a4', orient: 'portrait', w: 21, h: 29.7 };
  var key = (el.dataset && el.dataset.pgKey) || 'custom';
  if (!PG_SIZES[key]) key = 'custom';
  return { key: key, orient: w > h ? 'landscape' : 'portrait', w: w, h: h };
}
const pgPdfFormat = d => [Math.min(d.w, d.h) * 10, Math.max(d.w, d.h) * 10];
function pgCompute(key, orient, cw, ch) {
  if (!PG_SIZES[key]) key = 'a4';
  var w, h;
  if (key === 'custom') {
    w = Math.min(100, Math.max(5, parseFloat(cw) || 21)); h = Math.min(100, Math.max(5, parseFloat(ch) || 29.7));
    orient = w > h ? 'landscape' : 'portrait';
  } else {
    orient = orient === 'landscape' ? 'landscape' : 'portrait';
    w = PG_SIZES[key][1]; h = PG_SIZES[key][2];
    if (orient === 'landscape') { var t = w; w = h; h = t; }
  }
  return { key: key, orient: orient, w: Math.round(w * 100) / 100, h: Math.round(h * 100) / 100 };
}
function pgApplyEl(el, d) {
  if (!el) return;
  if (!d || (d.key === 'a4' && d.orient === 'portrait')) { el.style.removeProperty('--pg-w'); el.style.removeProperty('--pg-h'); delete el.dataset.pgKey; if (!el.getAttribute('style')) el.removeAttribute('style'); return; }
  el.style.setProperty('--pg-w', d.w + 'cm'); el.style.setProperty('--pg-h', d.h + 'cm'); el.dataset.pgKey = d.key;
}
function pgInherit(page, ref) { if (page && ref) pgApplyEl(page, pgOf(ref)); }
const pgAllPages = () => [...document.querySelectorAll('#editorArea .page')];
function pgTargets() {
  var all = pgAllPages(), el = document.getElementById('pgPages');
  return [...parseCmargPages(el ? el.value : 'all', all.length)].sort((a, b) => a - b).map(n => all[n - 1]).filter(Boolean);
}
function pgLabel(d) { return d.key === 'custom' ? d.w + ' \u00d7 ' + d.h + ' cm' : PG_SIZES[d.key][0] + (d.orient === 'landscape' ? ' Landscape' : ''); }
function pgRuns(onlyCustomised) {
  var runs = [];
  pgAllPages().forEach(function (p, i) {
    var d = pgOf(p), l = pgLabel(d), r = runs[runs.length - 1];
    if (r && r.l === l) r.to = i + 1; else runs.push({ l: l, d: d, from: i + 1, to: i + 1 });
  });
  return onlyCustomised ? runs.filter(function (r) { return !(r.d.key === 'a4' && r.d.orient === 'portrait'); }) : runs;
}
function pgSummaryText() {
  var runs = pgRuns(false);
  if (runs.length <= 1) return runs.length ? runs[0].l : '';
  return runs.map(function (r) { return (r.from === r.to ? 'p. ' + r.from : 'pp. ' + r.from + '\u2013' + r.to) + ': ' + r.l; }).join(' \u00b7 ');
}
function pgItems() {
  var out = [];
  ['a4', 'a3', 'a5', 'a6', 'b5', 'letter', 'legal', 'tabloid', 'executive'].forEach(function (k) {
    ['portrait', 'landscape'].forEach(function (o) {
      var d = pgCompute(k, o);
      out.push({ id: k + '-' + o[0], key: k, orient: o, name: PG_SIZES[k][0] + (o === 'landscape' ? ' Landscape' : ''), sub: d.w + ' \u00d7 ' + d.h + ' cm', w: d.w, h: d.h });
    });
  });
  return out;
}
function pgThumb(w, h) {
  var s = Math.min(22 / w, 30 / h), rw = w * s, rh = h * s;
  return '<svg viewBox="0 0 28 36" xmlns="http://www.w3.org/2000/svg"><rect x="' + ((28 - rw) / 2).toFixed(1) + '" y="' + ((36 - rh) / 2).toFixed(1) + '" width="' + rw.toFixed(1) + '" height="' + rh.toFixed(1) + '" rx="1" fill="#e8f0f8" stroke="#8aa4bd" stroke-width="1"/></svg>';
}
function pgFilter(q) { PGUI.q = q || ''; pgRenderList(); }
function pgRenderList() {
  var list = document.getElementById('pgList'); if (!list) return;
  var lq = PGUI.q.toLowerCase(), items = pgItems().filter(function (m) { return !lq || (m.name + ' ' + m.sub + ' ' + m.key).toLowerCase().indexOf(lq) > -1; });
  var showCustom = !lq || 'custom size'.indexOf(lq) > -1;
  list.innerHTML = '';
  items.forEach(function (m) {
    var div = document.createElement('div');
    div.className = 'cmarg-item' + (PGUI.sel === m.id ? ' selected' : '');
    div.innerHTML = '<div class="cmarg-item-thumb">' + pgThumb(m.w, m.h) + '</div><div class="cmarg-item-info"><div class="cmarg-item-name">' + esc(m.name) + '</div><div class="cmarg-item-id">' + esc(m.sub) + '</div></div><span class="material-symbols-outlined cmarg-item-check">check_circle</span>';
    div.onclick = function () { pgSelect(m.id); };
    list.appendChild(div);
  });
  if (showCustom) {
    var c = document.createElement('div');
    c.className = 'cmarg-item' + (PGUI.sel === 'custom' ? ' selected' : '');
    c.innerHTML = '<div class="cmarg-item-thumb" style="display:flex;align-items:center;justify-content:center;"><span class="material-symbols-outlined" style="font-size:18px;color:#aaa">straighten</span></div><div class="cmarg-item-info"><div class="cmarg-item-name">Custom size</div><div class="cmarg-item-id">Enter your own width and height</div></div><span class="material-symbols-outlined cmarg-item-check">check_circle</span>';
    c.onclick = function () { pgSelect('custom'); };
    list.appendChild(c);
  }
  if (!items.length && !showCustom) list.innerHTML = '<div class="cmarg-empty">No page sizes found.</div>';
}
function pgSelect(id) {
  PGUI.sel = id;
  var g = function (x) { return document.getElementById(x); };
  g('pgSelectionRow').style.display = 'block';
  g('pgCustomForm').style.display = id === 'custom' ? 'grid' : 'none';
  if (id === 'custom') { var t = pgTargets()[0], d = t ? pgOf(t) : { w: 21, h: 29.7 }; g('pgCustomW').value = d.w; g('pgCustomH').value = d.h; }
  pgRenderList();
}
function pgRenderActive() {
  var sec = document.getElementById('pgActiveSection'), list = document.getElementById('pgActiveList'); if (!sec || !list) return;
  var runs = pgRuns(true);
  if (!runs.length) { sec.style.display = 'none'; list.innerHTML = ''; return; }
  sec.style.display = 'block'; list.innerHTML = '';
  runs.forEach(function (r) {
    var div = document.createElement('div'); div.className = 'cmarg-active-item';
    div.innerHTML = '<div style="width:18px;height:24px;border:1px solid #ddd;border-radius:2px;overflow:hidden;flex-shrink:0;background:#fff;">' + pgThumb(r.d.w, r.d.h) + '</div><div class="cmarg-active-item-name">' + esc(r.l) + '</div><div class="cmarg-active-pages">pg: ' + (r.from === r.to ? r.from : r.from + '-' + r.to) + '</div><button class="cmarg-remove-btn" title="Back to A4" onclick="pgResetRange(' + r.from + ',' + r.to + ')"><span class="material-symbols-outlined" style="font-size:15px;">close</span></button>';
    list.appendChild(div);
  });
}
function pgRefreshUI() { pgRenderList(); pgRenderActive(); }
function pgAfter() {
  try { applyZoom(); } catch (e) {}
  try { renderPageNumbers(); } catch (e) {}
  try { if (window.mgAfterMargins) window.mgAfterMargins(); } catch (e) {}
  try { if (typeof _isLoadingData === 'undefined' || !_isLoadingData) scheduleAutoSave(); } catch (e) {}
  pgRefreshUI();
}
function setPageSize(key, orient, cw, ch) {
  var T = pgTargets();
  if (!T.length) { try { showToast('No pages match \u2014 check the page numbers', 'error'); } catch (e) {} return; }
  var d = pgCompute(key, orient, cw, ch);
  T.forEach(function (el) { pgApplyEl(el, d); });
  pgAfter();
  try { showToast(pgLabel(d) + ' applied to ' + (T.length === 1 ? 'page ' + (pgAllPages().indexOf(T[0]) + 1) : T.length + ' pages'), 'success'); } catch (e) {}
}
function pgApplyChosen() {
  if (!PGUI.sel) { try { showToast('Select a page size from the list first', 'info'); } catch (e) {} return; }
  if (PGUI.sel === 'custom') { setPageSize('custom', null, document.getElementById('pgCustomW').value, document.getElementById('pgCustomH').value); return; }
  var m = pgItems().find(function (x) { return x.id === PGUI.sel; });
  if (m) setPageSize(m.key, m.orient);
}
function pgResetRange(from, to) {
  var all = pgAllPages();
  for (var i = from; i <= to; i++) pgApplyEl(all[i - 1], null);
  pgAfter();
}
function togglePageSizeExpand() {
  var dd = document.getElementById('pgDropdown'), ch = document.getElementById('pgChevron'), open = dd.classList.contains('open');
  dd.classList.toggle('open', !open); ch.classList.toggle('open', !open);
  if (!open) pgRefreshUI();
}

const UNIT_TO_PX = { cm: 37.7953, mm: 3.77953, inch: 96, px: 1 };
const UNIT_LABELS = { cm: 'cm', mm: 'mm', inch: '″', px: 'px' };

function togglePageScaling(enabled) {
  SCALE_STATE.enabled = enabled;
  const opts = document.getElementById('scaleOptions');
  if (opts) opts.classList.toggle('visible', enabled);
  renderPageRulers();
  renderPageManagerList();
}
