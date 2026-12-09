'use strict';
/* ═══════════════════════════════════════════════════════
   IMAGE — guided modal (source → choose → edit)
═══════════════════════════════════════════════════════ */
let _fabricCanvas = null, _croppedImgData = null, _editingImg = null, _imgName = '', _imgDriveLoaded = false;

function _imgEl(id) { return document.getElementById(id); }
function _imgRefresh() { const m = _imgEl('imageMdl'); if (m && m._scRefresh) m._scRefresh(); }

function openImageModal() {
  saveRange();
  _imgCfgMode = false; imgCfgLock(false);
  _editingImg = null; _croppedImgData = null; S.imgData = null; _imgName = ''; _imgDriveLoaded = false;
  imgResetControls();
  if (imgDefOn()) imgDefApplyToControls(imgDefGet());
  _imgEl('imageFile').value = '';
  _imgEl('imgUrlInput').value = '';
  _imgEl('imgUrlGrid').innerHTML = '';
  _imgEl('imgDriveGrid').innerHTML = '';
  imgUrlStatus('Paste a direct image link, or a web page to pick from all of its images.');
  imgGenReset();
  imgSetPreview(null);
  imgRenderPicked();
  imgTogglePreview(false);
  _imgEl('imgEdBack').style.display = '';
  const dt = _imgEl('imgSrcDriveTab');
  if (dt) dt.style.display = (typeof _googleUser !== 'undefined' && _googleUser) ? '' : 'none';
  const wt = _imgEl('imgSrcWebTab'); if (wt) wt.style.display = navigator.onLine ? '' : 'none';
  _imgWeb = { q: '', page: 1, more: false, busy: false };
  _imgEl('imgWebInput').value = ''; _imgEl('imgWebGrid').innerHTML = ''; _imgEl('imgWebMore').style.display = 'none'; imgWebStatus('Search free photos from Openverse.');
  imgSrcTab('upload', true);
  SCFlow.go('imageMdl', 'source');
  setupImgDZ();
  openMdl('imageMdl');
  imgGenCheck();
}

function imgResetControls() {
  _imgEl('imgOpacity').value = 100; _imgEl('imgOpacityVal').textContent = '100%';
  _imgEl('imgRadius').value = 0; _imgEl('imgRadiusVal').textContent = '0%';
  _imgEl('imgBorderSize').value = 2; _imgEl('imgBorderSizeVal').textContent = '2px';
  imgChipSelById('imgBorderStyle', 'none');
  resetImgOnClickFields();
  imgChipSelById('imgProperty', (typeof solidImgDefault === 'function' && solidImgDefault()) ? 'solid' : 'image');
  _imgEl('imgAltText').value = '';
  _imgEl('imgCropPreviewNote').style.display = 'none';
  const p = _imgEl('imagePreview'); p.style.opacity = ''; p.style.border = ''; p.style.borderRadius = '';
}

function imgTogglePreview(force) { SCFlow.togglePreview('imageMdl', force); }

function imgSetPreview(src) {
  ['imagePreview', 'imgChoosePreview'].forEach(id => {
    const el = _imgEl(id); if (!el) return;
    if (src) { el.src = src; el.style.display = 'block'; }
    else { el.removeAttribute('src'); el.style.display = 'none'; }
  });
  const lb = _imgEl('imgPreviewLabel'); if (lb) lb.textContent = src ? (_imgName || 'Image loaded') : 'No image loaded yet';
}

function imgRenderPicked() {
  const box = _imgEl('imgPicked');
  if (!S.imgData) { box.classList.remove('show'); return; }
  _imgEl('imgPickedThumb').src = S.imgData;
  _imgEl('imgPickedName').textContent = _imgName || 'Image selected';
  box.classList.add('show');
}

/* single entry point for "an image was chosen" — from upload, URL or Drive */
function imgSetImage(src, name) {
  S.imgData = src; _croppedImgData = null; _imgName = name || 'Image';
  _imgEl('imgCropPreviewNote').style.display = 'none';
  imgSetPreview(src); imgRenderPicked(); imgCtrlPreview(); _imgRefresh();
}
function imgClearPick() {
  S.imgData = null; _croppedImgData = null; _imgName = '';
  _imgEl('imageFile').value = '';
  document.querySelectorAll('#imageMdl .scf-thumb.on').forEach(b => b.classList.remove('on'));
  imgSetPreview(null); imgRenderPicked(); _imgRefresh();
}

function imgSrcTab(name, silent) {
  document.querySelectorAll('#imgSrcSeg .scf-seg-btn').forEach(b => b.classList.toggle('on', b.dataset.src === name));
  document.querySelectorAll('#imageMdl .scf-pane').forEach(p => p.classList.toggle('on', p.dataset.pane === name));
  if (name === 'drive' && !silent) imgLoadDrive();
  if (name === 'url' && !silent) setTimeout(() => _imgEl('imgUrlInput').focus(), 60);
if (name === 'web' && !silent) setTimeout(() => _imgEl('imgWebInput').focus(), 60);
try { const ab = document.querySelector('#imgSrcSeg .scf-seg-btn.on'); if (ab) ab.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {}
  if (name === 'gen' && !silent) setTimeout(() => _imgEl('imgGenPrompt').focus(), 60);
}

function setupImgDZ() {
  const btn = _imgEl('imgUploadBtn');
  btn.ondragover = e => { e.preventDefault(); btn.classList.add('drag'); };
  btn.ondragleave = () => btn.classList.remove('drag');
  btn.ondrop = e => { e.preventDefault(); btn.classList.remove('drag'); const f = e.dataTransfer.files[0]; if (f) readImgFile(f); };
}

function previewImg(input) { if (input.files[0]) readImgFile(input.files[0]); }
function readImgFile(file) {
  if (!file.type || !file.type.startsWith('image/')) { showToast('Please choose an image file', 'error'); return; }
  const r = new FileReader();
  r.onload = e => imgSetImage(e.target.result, file.name || 'Image');
  r.onerror = () => showToast('Could not read that file', 'error');
  r.readAsDataURL(file);
}

/* ── Generate source: on-device text-to-image (SDXS one-step). Tab appears only when AI Features + Sugarcane are on AND the image model is downloaded. ── */
let _igWorker = null, _igBusy = false, _igTimer = null, _igId = 0;
function imgGenStatus(t) { const s = _imgEl('imgGenStatus'); if (s) s.textContent = t; }
function imgGenLoadHelper() {
  if (window.AIImage) return Promise.resolve();
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = SP_AI + 'aiimage.js?v=225'; s.onload = res; s.onerror = () => rej(new Error('helper')); document.head.appendChild(s); });
}
async function imgGenCheck() {
  const tab = _imgEl('imgSrcGenTab'); if (tab) tab.style.display = 'none';
  if (typeof spGatingOk !== 'function' || !spGatingOk()) return;
  try { await imgGenLoadHelper(); if (await AIImage.installed() && tab) tab.style.display = ''; } catch (e) {}
}
function imgGenEnd() {
  _igBusy = false; clearInterval(_igTimer); _igTimer = null;
  if (_igWorker) { _igWorker.terminate(); _igWorker = null; }   // frees all model memory
  const l = _imgEl('imgGenGoLbl'); if (l) l.textContent = 'Generate';
  const p = _imgEl('imgGenPrompt'); if (p) p.disabled = false;
}
function imgGenReset() {
  if (_igBusy) imgGenEnd();
  const p = _imgEl('imgGenPrompt'); if (p) p.value = '';
  imgGenStatus('A fun, low-quality picture made on this device. It can take a while.');
}
function imgGenStart() {
  if (_igBusy) { imgGenEnd(); imgGenStatus('Cancelled.'); return; }
  const prompt = _imgEl('imgGenPrompt').value.trim();
  if (!prompt) { imgGenStatus('Type what you want to see.'); return; }
  _igBusy = true;
  _imgEl('imgGenGoLbl').textContent = 'Cancel'; _imgEl('imgGenPrompt').disabled = true;
  const id = ++_igId, t0 = Date.now();
  let stage = 'Loading the model…';
  const tick = () => imgGenStatus(stage + ' ' + Math.round((Date.now() - t0) / 1000) + 's');
  tick(); _igTimer = setInterval(tick, 500);
  const names = { text: 'Reading your prompt…', draw: 'Drawing…', decode: 'Finishing the picture…' };
  try {
    const w = new Worker(SP_AI + 'imgworker2.js?v=225', { type: 'module' }); _igWorker = w;
    w.onmessage = e => {
      const m = e.data; if (m.id !== id) return;
      if (m.type === 'stage') { stage = names[m.name] || stage; tick(); }
      else if (m.type === 'result') {
        const cv = document.createElement('canvas'); cv.width = m.w; cv.height = m.h;
        cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(m.rgba), m.w, m.h), 0, 0);
        const secs = Math.round((Date.now() - t0) / 1000);
        imgGenEnd();
        imgSetImage(cv.toDataURL('image/png'), 'AI: ' + prompt.slice(0, 40));
        imgGenStatus('Done in ' + secs + 's. Press Next, or change the prompt and generate again.');
      } else if (m.type === 'error') {
        imgGenEnd(); imgGenStatus(m.message === 'Cancelled' ? 'Cancelled.' : 'Could not generate: ' + m.message);
        if (m.message !== 'Cancelled') showToast('Image generation failed', 'error');
      }
    };
    w.onerror = e => { imgGenEnd(); imgGenStatus('Could not start the image model. Open the app once online to finish setup.'); console.error('[imgGen]', e); };
    w.postMessage({ type: 'generate', id, prompt });
  } catch (err) { imgGenEnd(); imgGenStatus('Could not start the image model.'); }
}

/* ── URL source: direct image link OR a web page whose images are listed ── */
function imgUrlStatus(t) { const s = _imgEl('imgUrlStatus'); if (s) s.textContent = t; }

function imgIsDirect(url) {
  if (/^data:image\//i.test(url) || /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)(\?|#|$)/i.test(url)) return Promise.resolve(true);
  return new Promise(res => {
    const i = new Image(); let done = false;
    const end = v => { if (!done) { done = true; res(v); } };
    i.onload = () => end(true); i.onerror = () => end(false);
    setTimeout(() => end(false), 7000);
    i.referrerPolicy = 'no-referrer'; i.src = url;
  });
}

async function imgToDataURL(url, headers) {
  if (/^data:/i.test(url)) return url;
  const get = async u => { const r = await fetch(u, { mode: 'cors', credentials: 'omit', headers }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); };
  let blob;
  try { blob = await get(url); }
  catch (e) { try { blob = await get('https://api.allorigins.win/raw?url=' + encodeURIComponent(url)); } catch (e2) { return url; } }
  if (!blob.type || !blob.type.startsWith('image/')) return url;
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
}

async function imgFetchHtml(url) {
  try {
    const r = await fetch(url, { mode: 'cors', redirect: 'follow', credentials: 'omit', cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } catch (e) {
    const r = await fetch('https://api.allorigins.win/raw?url=' + encodeURIComponent(url), { mode: 'cors', cache: 'no-store' });
    if (!r.ok) throw new Error('Fallback HTTP ' + r.status);
    return await r.text();
  }
}

function imgExtractUrls(html, base) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = [], seen = new Set();
  const add = raw => {
    if (!raw) return;
    try {
      const u = new URL(String(raw).trim(), base).href;
      if (!/^https?:/i.test(u) || seen.has(u)) return;
      seen.add(u); out.push(u);
    } catch (e) {}
  };
  doc.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"],meta[property="og:image:url"]').forEach(m => add(m.content));
  const fromSet = s => { if (!s) return; const parts = s.split(',').map(x => x.trim().split(/\s+/)[0]).filter(Boolean); add(parts[parts.length - 1]); };
  doc.querySelectorAll('img').forEach(i => {
    add(i.getAttribute('src')); add(i.getAttribute('data-src')); add(i.getAttribute('data-lazy-src')); add(i.getAttribute('data-original'));
    fromSet(i.getAttribute('srcset'));
  });
  doc.querySelectorAll('source[srcset]').forEach(s => fromSet(s.getAttribute('srcset')));
  return out.slice(0, 80);
}

function imgRenderGrid(grid, items, onPick, onDelete) {
  grid.innerHTML = '';
  items.forEach(item => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'scf-thumb'; b.title = item.name || '';
    const ph = () => { b.classList.add('ph'); b.innerHTML = '<span class="material-symbols-outlined">image</span><small></small>'; b.lastChild.textContent = item.name || ''; };
    if (item.thumb) {
      const im = document.createElement('img'); im.loading = 'lazy'; im.referrerPolicy = 'no-referrer'; im.alt = '';
      im.onerror = () => { if (item.dropOnError) b.remove(); else ph(); };
      im.src = item.thumb; b.appendChild(im);
    } else ph();
    b.onclick = () => { grid.querySelectorAll('.scf-thumb.on').forEach(x => x.classList.remove('on')); b.classList.add('on'); onPick(item); };
    if (onDelete) {
      const del = document.createElement('span');
      del.className = 'scf-thumb-del'; del.setAttribute('role', 'button'); del.title = 'Remove from Drive (moves to Trash)';
      del.innerHTML = '<span class="material-symbols-outlined">delete</span>';
      let armed = false, timer = null;
      const disarm = () => { armed = false; del.classList.remove('armed'); del.innerHTML = '<span class="material-symbols-outlined">delete</span>'; };
      del.onclick = async (ev) => {
        ev.stopPropagation(); ev.preventDefault();
        if (!armed) { armed = true; del.classList.add('armed'); del.textContent = 'Delete?'; timer = setTimeout(disarm, 3000); return; }
        clearTimeout(timer); del.classList.add('busy');
        const ok = await onDelete(item);
        if (ok) { b.remove(); } else { del.classList.remove('busy'); disarm(); }
      };
      b.appendChild(del);
    }
    grid.appendChild(b);
  });
}

async function imgFetchUrl() {
  const raw = _imgEl('imgUrlInput').value.trim();
  if (!raw) { showToast('Enter a link first', 'error'); return; }
  const url = _normalizeUrl(raw), grid = _imgEl('imgUrlGrid'), btn = _imgEl('imgUrlGo');
  grid.innerHTML = ''; btn.disabled = true; imgUrlStatus('Checking link…');
  try {
    if (await imgIsDirect(url)) {
      imgUrlStatus('Loading image…');
      const d = await imgToDataURL(url);
      imgSetImage(d, decodeURIComponent((url.split('?')[0].split('/').pop()) || 'Image'));
      imgUrlStatus('Image ready — press Next.');
      return;
    }
    imgUrlStatus('Looking for images on that page…');
    const urls = imgExtractUrls(await imgFetchHtml(url), url);
    if (!urls.length) { imgUrlStatus('No images found on that page.'); return; }
    imgRenderGrid(grid, urls.map(u => ({ src: u, thumb: u, dropOnError: true, name: decodeURIComponent(u.split('?')[0].split('/').pop() || 'image') })), imgPickRemote);
    imgUrlStatus(urls.length + ' images found — tap one to select it.');
  } catch (e) {
    console.warn('[Sugarcane] image url', e);
    imgUrlStatus('Could not read that link. The site may block browser requests.');
    showToast('Could not read that link', 'error');
  } finally { btn.disabled = false; }
}

async function imgPickRemote(item) {
  imgUrlStatus('Loading image…');
  try { imgSetImage(await imgToDataURL(item.src), item.name); imgUrlStatus('Image selected — press Next.'); }
  catch (e) { imgUrlStatus('Could not load that image.'); showToast('Could not load that image', 'error'); }
}

/* ── Web source: Openverse (free, no key) ── */
let _imgWeb = { q: '', page: 1, more: false, busy: false };
function imgWebStatus(t) { const s = _imgEl('imgWebStatus'); if (s) s.textContent = t; }
async function imgWebOpenverse(q, page) {
  const r = await fetch('https://api.openverse.org/v1/images/?q=' + encodeURIComponent(q) + '&page_size=20&page=' + page + '&mature=false');
  if (!r.ok) throw new Error('Openverse HTTP ' + r.status);
  const j = await r.json();
  return { more: page < (j.page_count || 0), items: (j.results || []).map(p => ({ id: p.id, name: (p.title || 'Image').slice(0, 60), thumb: p.thumbnail || p.url, src: p.url, alt: p.thumbnail || '', credit: (p.creator ? 'By ' + p.creator + ' \u00b7 ' : '') + (p.license ? 'CC ' + String(p.license).toUpperCase() + ' \u00b7 ' : '') + 'Openverse', from: 'openverse' })) };
}
async function imgWebSearch(more) {
  if (_imgWeb.busy) return;
  const inp = _imgEl('imgWebInput'), grid = _imgEl('imgWebGrid'), btn = _imgEl('imgWebGo'), moreBtn = _imgEl('imgWebMore');
  const q = more ? _imgWeb.q : inp.value.trim();
  if (!q) { showToast('Type what to search for', 'error'); return; }
  if (!navigator.onLine) { imgWebStatus('You are offline. Web search needs an internet connection.'); return; }
  const page = more ? _imgWeb.page + 1 : 1;
  _imgWeb.busy = true; btn.disabled = true; moreBtn.disabled = true;
  if (!more) { grid.innerHTML = ''; moreBtn.style.display = 'none'; }
  imgWebStatus('Searching\u2026');
  let res = null;
  try { res = await imgWebOpenverse(q, page); }
  catch (e) { console.warn('[Sugarcane] web images', e); }
  _imgWeb.busy = false; btn.disabled = false; moreBtn.disabled = false;
  if (!res) {
    imgWebStatus('Image search is unavailable right now. Try again later, or use Upload / URL.');
    showToast('Image search is unavailable', 'error'); return;
  }
  _imgWeb.q = q; _imgWeb.page = page; _imgWeb.more = res.more;
  if (!res.items.length && !more) { imgWebStatus('No photos found for \u201c' + q + '\u201d.'); return; }
  const tmp = document.createElement('div');
  imgRenderGrid(tmp, res.items, imgWebPick);
  while (tmp.firstChild) grid.appendChild(tmp.firstChild);
  moreBtn.style.display = res.more ? '' : 'none';
  imgWebStatus('Photos from Openverse \u2014 tap one to select it.');
}
async function imgWebPick(item) {
  imgWebStatus('Loading image\u2026');
  try {
    let d = await imgToDataURL(item.src);
    if (d === item.src && item.alt && item.alt !== item.src) d = await imgToDataURL(item.alt);
    imgSetImage(d, item.name);
    imgWebStatus('Image selected \u2014 press Next. ' + (item.credit || ''));
  } catch (e) { imgWebStatus('Could not load that image.'); showToast('Could not load that image', 'error'); }
}

/* ── Google Drive source (only offered while signed in) ── */
async function imgLoadDrive(force) {
  if (_imgDriveLoaded && !force) return;
  const grid = _imgEl('imgDriveGrid'), st = _imgEl('imgDriveStatus');
  st.textContent = 'Loading your Drive images…'; grid.innerHTML = '';
  try {
    const q = "mimeType contains 'image/' and trashed=false";
    const r = await driveRequest('files?q=' + encodeURIComponent(q) + '&fields=' + encodeURIComponent('files(id,name,mimeType,thumbnailLink)') + '&pageSize=60&orderBy=' + encodeURIComponent('modifiedTime desc'));
    const files = (await r.json()).files || [];
    _imgDriveLoaded = true;
    if (!files.length) { st.textContent = 'No images yet. Tap Browse Drive to pick one.'; return; }
    st.textContent = files.length + ' images — tap one to select it.';
    imgRenderGrid(grid, files.map(f => ({ id: f.id, name: f.name, thumb: f.thumbnailLink || '' })), imgPickDrive, imgDeleteDrive);
  } catch (e) {
    console.warn('[Sugarcane] drive images', e);
    st.textContent = 'Could not load Drive images.';
  }
}
/* Google Picker: lets the user grant this app access to any Drive image (drive.file scope) */
let _pickerReady = null;
function _loadPicker() {
  if (_pickerReady) return _pickerReady;
  _pickerReady = new Promise((res, rej) => {
    if (!window.gapi) { _pickerReady = null; return rej(new Error('Picker library not loaded')); }
    gapi.load('picker', { callback: res, onerror: () => { _pickerReady = null; rej(new Error('Picker failed to load')); } });
  });
  return _pickerReady;
}
async function imgOpenDrivePicker() {
  const st = _imgEl('imgDriveStatus');
  try {
    await _loadPicker();
    const token = await _getToken();
    const view = new google.picker.DocsView(google.picker.ViewId.DOCS_IMAGES)
      .setIncludeFolders(true)
      .setMimeTypes('image/png,image/jpeg,image/gif,image/webp');
    new google.picker.PickerBuilder()
      .addView(view)
      .addView(new google.picker.DocsUploadView())
      .setOAuthToken(token)
      .setDeveloperKey(GOOGLE_API_KEY)
      .setAppId(GOOGLE_CLIENT_ID.split('-')[0])
      .setOrigin(window.location.protocol + '//' + window.location.host)
      .setCallback(d => {
        if (d.action !== google.picker.Action.PICKED) return;
        const f = d.docs[0];
        imgPickDrive({ id: f.id, name: f.name });
        _imgDriveLoaded = false;
      })
      .build()
      .setVisible(true);
  } catch (e) {
    console.warn('[Sugarcane] picker', e);
    st.textContent = 'Could not open the Drive picker.';
    showToast('Could not open the Drive picker', 'error');
  }
}
/* Drive picker for video / audio: downloads the chosen file and hands it to the normal upload handler */
async function scDrivePickMedia(kind, statusId, onFile) {
  const st = document.getElementById(statusId);
  const idle = kind === 'audio' ? 'Pick an audio file from your Drive' : 'Pick a video from your Drive';
  try {
    await _loadPicker();
    const token = await _getToken();
    const view = kind === 'video'
      ? new google.picker.DocsView(google.picker.ViewId.DOCS_VIDEOS).setIncludeFolders(true)
      : new google.picker.DocsView(google.picker.ViewId.DOCS).setIncludeFolders(true)
          .setMimeTypes('audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/flac,audio/x-flac,audio/webm');
    new google.picker.PickerBuilder()
      .addView(view)
      .addView(new google.picker.DocsUploadView())
      .setOAuthToken(token)
      .setDeveloperKey(GOOGLE_API_KEY)
      .setAppId(GOOGLE_CLIENT_ID.split('-')[0])
      .setOrigin(window.location.protocol + '//' + window.location.host)
      .setCallback(async d => {
        if (d.action !== google.picker.Action.PICKED) return;
        const f = d.docs[0];
        if (st) st.textContent = 'Downloading \u201c' + f.name + '\u201d\u2026';
        try {
          const blob = await (await driveRequest('files/' + encodeURIComponent(f.id) + '?alt=media')).blob();
          const file = new File([blob], f.name, { type: f.mimeType || blob.type || '' });
          if (st) st.textContent = idle;
          onFile({ files: [file], value: '' });
        } catch (e) {
          console.warn('[Sugarcane] drive ' + kind, e);
          if (st) st.textContent = 'Could not load that file.';
          showToast('Could not load that ' + kind, 'error');
        }
      })
      .build()
      .setVisible(true);
  } catch (e) {
    console.warn('[Sugarcane] picker', e);
    if (st) st.textContent = 'Could not open the Drive picker.';
    showToast('Could not open the Drive picker', 'error');
  }
}
async function imgDeleteDrive(item) {
  const st = _imgEl('imgDriveStatus');
  try {
    await driveRequest('files/' + encodeURIComponent(item.id), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true })
    });
    const left = _imgEl('imgDriveGrid').querySelectorAll('.scf-thumb').length - 1;
    st.textContent = left > 0 ? 'Moved to Drive Trash. ' + left + ' images left.' : 'No images yet. Tap Browse Drive to pick one.';
    showToast('Moved to Drive Trash');
    return true;
  } catch (e) {
    console.warn('[Sugarcane] drive delete', e);
    showToast('Could not delete that image', 'error');
    return false;
  }
}
async function imgPickDrive(item) {
  const st = _imgEl('imgDriveStatus'); st.textContent = 'Loading “' + item.name + '”…';
  try {
    const blob = await (await driveRequest('files/' + encodeURIComponent(item.id) + '?alt=media')).blob();
    const d = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
    imgSetImage(d, item.name); st.textContent = 'Image selected — press Next.';
  } catch (e) { st.textContent = 'Could not load that image.'; showToast('Could not load that image', 'error'); }
}

/* ── Flow control (the universal footer's primary button calls imgPrimary) ── */
function imgPrimary() {
  const st = SCFlow.stage('imageMdl');
  if (st === 'source') {
    if (!S.imgData) { showToast('Choose an image first', 'error'); return; }
    imgSetPreview(_croppedImgData || S.imgData);
    SCFlow.go('imageMdl', 'choose'); return;
  }
  if (_imgCfgMode) { saveImgDefaults(); return; }
  if (_editingImg) applyEditImgAttrs(); else insertImage();
}
function imgChoose(mode) {
  if (mode === 'insert') { _imgEl('imgPrimaryBtn').click(); return; }
  imgSetPreview(_croppedImgData || S.imgData);
  imgCtrlPreview();
  SCFlow.go('imageMdl', 'edit');
}

function imgChipSel(btn, groupId) {
  document.getElementById(groupId).querySelectorAll('.sm-chip').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
}
function imgChipSelById(groupId, val) {
  document.getElementById(groupId).querySelectorAll('.sm-chip').forEach(b => {
    b.classList.toggle('active', b.dataset.v === val);
  });
}

function imgCtrlPreview() {
  const opacity = _imgEl('imgOpacity').value;
  _imgEl('imgOpacityVal').textContent = opacity + '%';
  const borderStyle = document.querySelector('#imgBorderStyle .sm-chip.active')?.dataset.v || 'none';
  const borderSize = _imgEl('imgBorderSize').value;
  const borderColor = _imgEl('imgBorderColor').value;
  const radius = _imgEl('imgRadius').value;
  const prev = _imgEl('imagePreview');
  if (!prev.getAttribute('src')) return;
  prev.style.opacity = opacity / 100;
  prev.style.border = borderStyle === 'none' ? 'none' : `${borderSize}px ${borderStyle} ${borderColor}`;
  prev.style.borderRadius = radius + '%';
}

function getImgStyleFromControls() {
  const opacity = document.getElementById('imgOpacity').value;
  const borderStyle = document.querySelector('#imgBorderStyle .sm-chip.active')?.dataset.v || 'none';
  const borderSize = document.getElementById('imgBorderSize').value;
  const borderColor = document.getElementById('imgBorderColor').value;
  const radius = document.getElementById('imgRadius').value;
  let style = `max-width:100%;height:auto;opacity:${opacity/100};border-radius:${radius}%;`;
  if (borderStyle !== 'none') style += `border:${borderSize}px ${borderStyle} ${borderColor};`;
  else style += 'border:none;';
  return style;
}

/* Image property: Image (free, draggable) or Solid (flows inline with the text) */
function solidImgDefault() { try { return localStorage.getItem('sc_img_solid') === '1'; } catch (e) { return false; } }
function setSolidImgDefault(on) { try { localStorage.setItem('sc_img_solid', on ? '1' : '0'); } catch (e) {} }
window.addEventListener('load', () => { const c = document.getElementById('insSolidImg'); if (c) c.checked = solidImgDefault(); });
function applyImgProperty(img) {
  const solid = document.querySelector('#imgProperty .sm-chip.active')?.dataset.v === 'solid';
  if (solid) {
    img.dataset.solid = '1';
    img.style.position = 'static'; img.style.left = ''; img.style.top = ''; img.style.zIndex = '';
    img.style.display = 'inline-block'; img.style.verticalAlign = 'bottom';
  } else {
    delete img.dataset.solid;
    if (img.style.display === 'inline-block') img.style.display = '';
    img.style.verticalAlign = '';
  }
  try { if (S.selImg === img) showResizeH(img); } catch (e) {}
}

/* ───────── Custom default properties for NEW images ───────── */
const IMGDEF_KEY = 'sc_img_defaults';
let _imgCfgMode = false, _imgCfgAdj = null;
function imgDefGet() { try { return JSON.parse(localStorage.getItem(IMGDEF_KEY)) || {}; } catch (e) { return {}; } }
function imgDefSet(c) { try { localStorage.setItem(IMGDEF_KEY, JSON.stringify(c)); } catch (e) {} }
function imgDefOn() { return !!imgDefGet().on; }
function imgDefSyncUI() {
  const on = imgDefOn(), cb = document.getElementById('insImgDef'), bt = document.getElementById('imgDefCfgBtn');
  if (cb) cb.checked = on; if (bt) bt.style.display = on ? 'flex' : 'none';
  try { window.dispatchEvent(new Event('resize')); } catch (e) {}
}
function setImgDefOn(on) { const c = imgDefGet(); c.on = !!on; imgDefSet(c); imgDefSyncUI(); }
window.addEventListener('load', imgDefSyncUI);
function imgDefApplyToControls(c) {
  if (!c || !c.saved) return;
  _imgEl('imgOpacity').value = c.opacity; _imgEl('imgOpacityVal').textContent = c.opacity + '%';
  _imgEl('imgRadius').value = c.radius; _imgEl('imgRadiusVal').textContent = c.radius + '%';
  _imgEl('imgBorderSize').value = c.borderSize; _imgEl('imgBorderSizeVal').textContent = c.borderSize + 'px';
  _imgEl('imgBorderColor').value = c.borderColor;
  imgChipSelById('imgBorderStyle', c.borderStyle);
  imgChipSelById('imgProperty', c.property);
  imgChipSelById('imgOnClickType', c.onclick);
  _imgEl('imgOnClickUrl').value = c.url || ''; _imgEl('imgOnClickRedir').checked = c.redir !== false;
  _imgEl('imgAltText').value = c.alt || '';
  imgOnClickTypeChange();
}
function imgDefSample() {
  const c = document.createElement('canvas'); c.width = 480; c.height = 320;
  const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 320);
  g.addColorStop(0, '#5aa9e6'); g.addColorStop(1, '#cfe8ff'); x.fillStyle = g; x.fillRect(0, 0, 480, 320);
  x.fillStyle = '#ffd34d'; x.beginPath(); x.arc(370, 90, 44, 0, 7); x.fill();
  x.fillStyle = '#4c9a63'; x.beginPath(); x.moveTo(0, 320); x.lineTo(0, 220); x.quadraticCurveTo(130, 130, 260, 230); x.quadraticCurveTo(360, 170, 480, 240); x.lineTo(480, 320); x.fill();
  x.fillStyle = '#2f6f47'; x.beginPath(); x.moveTo(0, 320); x.lineTo(0, 270); x.quadraticCurveTo(160, 220, 300, 290); x.lineTo(340, 320); x.fill();
  return c.toDataURL('image/png');
}
async function imgBakeAdj(src, adj) {
  try {
    const im = await _imgLoadEl(src), w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
    const k = Math.min(1, 4096 / Math.max(w, h));
    const a = document.createElement('canvas'); a.width = Math.max(1, Math.round(w * k)); a.height = Math.max(1, Math.round(h * k));
    a.getContext('2d').drawImage(im, 0, 0, a.width, a.height);
    const o = document.createElement('canvas'); o.width = a.width; o.height = a.height;
    pedDrawAdj(o.getContext('2d'), a, Object.assign({}, PED_DEF, adj));
    return o.toDataURL('image/png');
  } catch (e) { return src; }
}
let _imgCfgHooked = false;
function _imgCfgHook() {
  if (_imgCfgHooked || typeof pedCommit !== 'function') return; _imgCfgHooked = true;
  const orig = pedCommit;
  pedCommit = function () {
    if (_imgCfgMode && !pedIsDef()) {
      const acc = _imgCfgAdj || (_imgCfgAdj = {});
      Object.keys(PED_DEF).forEach(k => { acc[k] = (acc[k] || 0) + (PED.adj[k] || 0); });
    }
    return orig.apply(this, arguments);
  };
}
function imgCfgLock(on) {
  const b = document.getElementById('imgEditBtn'); if (!b) return;
  b.disabled = !!on; b.style.opacity = on ? '.45' : ''; b.style.pointerEvents = on ? 'none' : '';
  b.title = on ? 'The photo editor is per image, so it is not available when setting defaults' : '';
}
function configureNewImages() {
  _imgCfgHook();
  imgCfgLock(true);
  _imgCfgMode = true; _imgCfgAdj = null;
  _editingImg = null; _croppedImgData = null; _imgName = 'Sample image';
  imgResetControls();
  imgDefApplyToControls(imgDefGet());
  const sample = imgDefSample();
  S.imgData = sample;
  imgSetPreview(sample); imgRenderPicked();
  _imgEl('imgEdBack').style.display = 'none';
  imgTogglePreview(false);
  imgCtrlPreview();
  SCFlow.go('imageMdl', 'edit');
  setupImgDZ();
  openMdl('imageMdl');
  const pb = _imgEl('imgPrimaryBtn'); const lab = () => { if (pb && _imgCfgMode) pb.textContent = 'Save as default'; };
  lab(); setTimeout(lab, 60); setTimeout(lab, 300);
}

/* Hold the "Sample image" label: 0.5 s accident check, then a 2.5 s fill; when it completes the defaults revert to original */
(function () {
  const CHECK_MS = 500, FILL_MS = 2500;
  let tCheck = null, tDone = null, raf = 0, fill = null, sx = 0, sy = 0, down = false, lab = null;
  function stop() {
    clearTimeout(tCheck); clearTimeout(tDone); cancelAnimationFrame(raf); tCheck = tDone = null; down = false;
    if (lab) lab.classList.remove('imgcfg-hold');
    if (fill) { const f = fill; fill = null; f.remove(); }
  }
  function revert() {
    stop();
    const c = imgDefGet(); imgDefSet({ on: !!c.on });
    imgResetControls(); try { imgCtrlPreview(); } catch (e) {}
    try { showToast('Image properties reverted to original', 'info'); } catch (e) {}
  }
  function bind() {
    lab = document.getElementById('imgPreviewLabel'); if (!lab || lab._holdBound) return; lab._holdBound = true;
    lab.addEventListener('pointerdown', e => {
      if (!_imgCfgMode) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      stop(); down = true; sx = e.clientX; sy = e.clientY;
      lab.classList.add('imgcfg-hold');
      tCheck = setTimeout(() => {
        if (!down || !_imgCfgMode) { stop(); return; }   /* released or moved away: it was accidental */
        fill = document.createElement('span'); fill.className = 'imgcfg-hold-fill'; lab.insertBefore(fill, lab.firstChild);
        /* drive the width from the clock, so no theme/transition override (e.g. dark mode) can make it jump to full */
        const t0 = performance.now();
        const step = now => {
          if (!fill) return;
          const k = Math.min(1, (now - t0) / FILL_MS);
          fill.style.setProperty('width', (k * 100).toFixed(1) + '%', 'important');
          if (k >= 1) revert(); else raf = requestAnimationFrame(step);
        };
        fill.style.setProperty('width', '0%', 'important');
        raf = requestAnimationFrame(step);
      }, CHECK_MS);
    });
    lab.addEventListener('pointermove', e => { if (down && !fill && Math.hypot(e.clientX - sx, e.clientY - sy) > 8) stop(); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => lab.addEventListener(t, stop));
    lab.addEventListener('contextmenu', e => { if (_imgCfgMode) e.preventDefault(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
function saveImgDefaults() {
  const c = imgDefGet();
  c.saved = true;
  c.opacity = +_imgEl('imgOpacity').value; c.radius = +_imgEl('imgRadius').value;
  c.borderStyle = document.querySelector('#imgBorderStyle .sm-chip.active')?.dataset.v || 'none';
  c.borderSize = +_imgEl('imgBorderSize').value; c.borderColor = _imgEl('imgBorderColor').value;
  c.property = document.querySelector('#imgProperty .sm-chip.active')?.dataset.v || 'image';
  c.onclick = document.querySelector('#imgOnClickType .sm-chip.active')?.dataset.v || 'none';
  c.url = _imgEl('imgOnClickUrl').value.trim(); c.redir = _imgEl('imgOnClickRedir').checked;
  c.alt = _imgEl('imgAltText').value.trim();
  if (_imgCfgAdj) { c.adj = _imgCfgAdj; }
  imgDefSet(c);
  _imgCfgMode = false; _imgCfgAdj = null; imgCfgLock(false);
  S.imgData = null; _croppedImgData = null;
  const pb = _imgEl('imgPrimaryBtn'); if (pb) pb.textContent = 'Next';
  closeMdl('imageMdl');
  try { showToast('Saved. Every new image will start with these properties', 'success'); } catch (e) {}
}
async function insertImage() {
  let src = _croppedImgData || S.imgData;
  if (!src) { showToast('Choose an image first', 'error'); return; }
  restoreRange();
  const img = makeImg(src);
  img.style.cssText = getImgStyleFromControls();
  img.alt = _imgEl('imgAltText').value.trim();
  applyImgProperty(img);
  applyImgOnClick(img);
  insertAtCursor(img);
  S.imgData = null; _croppedImgData = null;
  _imgEl('imageFile').value = '';
  resetImgOnClickFields();
  closeMdl('imageMdl');
  scheduleAutoSave();
}

/* Edit Attributes — open the modal straight on the edit stage for an existing img */
function openEditImgAttrs() {
  _imgCfgMode = false; imgCfgLock(false);
  const img = _imgPopupTarget;   // save BEFORE hiding (hideImgPopup nulls _imgPopupTarget)
  hideImgPopup();
  if (!img) return;
  _editingImg = img; _croppedImgData = null; S.imgData = img.src; _imgName = 'Editing existing image';
  imgResetControls();
  _imgEl('imgAltText').value = img.alt || '';
  imgSetPreview(img.src); imgRenderPicked();
  const cs = img.style;
  const op = Math.round((parseFloat(cs.opacity) || 1) * 100);
  _imgEl('imgOpacity').value = op; _imgEl('imgOpacityVal').textContent = op + '%';
  const br = cs.borderRadius ? parseInt(cs.borderRadius) : 0;
  _imgEl('imgRadius').value = br; _imgEl('imgRadiusVal').textContent = br + '%';
  const bParts = cs.border ? cs.border.split(' ') : [];
  const bSize = bParts.length ? parseInt(bParts[0]) || 2 : 2;
  const bStyle = bParts.length >= 2 ? bParts[1] : 'none';
  const bColor = cs.borderColor || '#1976d2';
  _imgEl('imgBorderSize').value = bSize; _imgEl('imgBorderSizeVal').textContent = bSize + 'px';
  _imgEl('imgBorderColor').value = rgbToHex(bColor);
  imgChipSelById('imgBorderStyle', ['solid','dashed','dotted'].includes(bStyle) ? bStyle : 'none');
  imgChipSelById('imgProperty', img.dataset.solid === '1' ? 'solid' : 'image');
  const oc = img.dataset.imgOnclick || 'none';
  imgChipSelById('imgOnClickType', oc);
  _imgEl('imgOnClickUrl').value = img.dataset.imgLink || '';
  _imgEl('imgOnClickRedir').checked = img.dataset.imgRedir !== 'false';
  imgOnClickTypeChange();
  _imgEl('imgEdBack').style.display = 'none';
  imgTogglePreview(false);
  imgCtrlPreview();
  SCFlow.go('imageMdl', 'edit');
  setupImgDZ();
  openMdl('imageMdl');
}

function applyEditImgAttrs() {
  const img = _editingImg;
  if (!img) { insertImage(); return; }
  const src = _croppedImgData || S.imgData;
  if (src) img.src = src;
  img.style.cssText = getImgStyleFromControls();
  img.alt = _imgEl('imgAltText').value.trim();
  applyImgProperty(img);
  applyImgOnClick(img);
  closeMdl('imageMdl');
  _editingImg = null;
  scheduleAutoSave();
}

/* ═══════════════════════════════════════════════════════
   FABRIC.JS CROP — opens STACKED on top of the image modal
   (the old code closed the image modal, so the crop was lost)
═══════════════════════════════════════════════════════ */
function openFabricCrop() {
  const src = _croppedImgData || S.imgData;
  if (!src) return;
  openMdl('fabricCropMdl', { stack: true });
  setTimeout(() => {
    const canvas = document.getElementById('fabricCropCanvas');
    const container = canvas.parentElement;
    const w = Math.max(220, (canvas.closest('.mbox') || container).clientWidth - 72);
    const h = Math.min(340, Math.round(window.innerHeight * 0.45));
    if (_fabricCanvas) { _fabricCanvas.dispose(); _fabricCanvas = null; }
    _fabricCanvas = new fabric.Canvas('fabricCropCanvas', { width: w, height: h, selection: true });
    fabric.Image.fromURL(src, fImg => {
      const scale = Math.min(w / fImg.width, h / fImg.height, 1);
      fImg.set({ left: 0, top: 0, scaleX: scale, scaleY: scale, selectable: false, evented: false });
      _fabricCanvas.add(fImg);
      const rect = new fabric.Rect({
        left: 0, top: 0, width: fImg.getScaledWidth(), height: fImg.getScaledHeight(),
        fill: 'rgba(0,0,0,0)', stroke: _scAcc(), strokeWidth: 2, strokeDashArray: [6,3],
        transparentCorners: false, cornerColor: _scAcc(), cornerSize: 10
      });
      _fabricCanvas.add(rect);
      _fabricCanvas.setActiveObject(rect);
      Object.assign(_fabricCanvas, { _cropRect: rect, _bgImg: fImg, _scale: scale, _base: src, _nw: fImg.width, _nh: fImg.height });
      _fabricCanvas.renderAll();
    }, src.startsWith('data:') ? undefined : { crossOrigin: 'anonymous' });
  }, 120);
}

function applyFabricCrop() {
  const fc = _fabricCanvas;
  if (!fc) return;
  const rect = fc._cropRect, bgImg = fc._bgImg, scale = fc._scale;
  if (!rect || !bgImg) { closeMdl('fabricCropMdl'); return; }
  let left = Math.max(0, (rect.left - bgImg.left) / scale);
  let top = Math.max(0, (rect.top - bgImg.top) / scale);
  let width = Math.min(rect.getScaledWidth() / scale, fc._nw - left);
  let height = Math.min(rect.getScaledHeight() / scale, fc._nh - top);
  if (width < 1 || height < 1) { showToast('Crop area is empty', 'error'); return; }
  const tmpImg = new Image();
  if (!/^data:/i.test(fc._base)) tmpImg.crossOrigin = 'anonymous';
  tmpImg.onload = () => {
    try {
      const c = document.createElement('canvas');
      c.width = Math.round(width); c.height = Math.round(height);
      c.getContext('2d').drawImage(tmpImg, left, top, width, height, 0, 0, c.width, c.height);
      _croppedImgData = c.toDataURL('image/png');
    } catch (e) { showToast('This image cannot be cropped (blocked by its site)', 'error'); return; }
    imgSetPreview(_croppedImgData);
    imgCtrlPreview();
    _imgEl('imgCropPreviewNote').style.display = 'flex';
    closeMdl('fabricCropMdl');
    if (_fabricCanvas) { _fabricCanvas.dispose(); _fabricCanvas = null; }
  };
  tmpImg.onerror = () => showToast('Could not apply crop', 'error');
  tmpImg.src = fc._base;
}

function cancelFabricCrop() {
  if (_fabricCanvas) { _fabricCanvas.dispose(); _fabricCanvas = null; }
  closeMdl('fabricCropMdl');
}

function resetImgCrop() {
  _croppedImgData = null;
  imgSetPreview(S.imgData); imgCtrlPreview();
  _imgEl('imgCropPreviewNote').style.display = 'none';
}

/* ═══════════════════════════════════════════════════════
   ENLARGE — the image is encoded into a link to enlimg.html (a blank page that only
   shows the image). The link is never stored on the image: it is derived from the image's
   current src, so editing/cropping the image changes the link automatically. Images whose
   link would exceed ENL_MAX_URL (after re-encoding a smaller copy) cannot use Enlarge.
═══════════════════════════════════════════════════════ */
const ENL_PAGE = 'https://mahi902.github.io/Oryn/misc/enlimg.html';
const ENL_MAX_URL = 100000;                       // max characters in the encoded link
const _enlCache = new Map(), _enlPending = new Map();
let _enlWebpOk = null;

function _imgLoadEl(src) {
  return new Promise((res, rej) => {
    const i = new Image();
    if (!/^data:/i.test(src)) i.crossOrigin = 'anonymous';
    i.onload = () => res(i); i.onerror = () => rej(new Error('Image load failed'));
    i.src = src;
  });
}
function _enlB64u(b64) { return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function _enlFrag(mime, b64) { return ENL_PAGE + '#m=' + encodeURIComponent(mime) + '&d=' + _enlB64u(b64); }
function _enlWebp() {
  if (_enlWebpOk === null) { try { _enlWebpOk = document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp'); } catch (e) { _enlWebpOk = false; } }
  return _enlWebpOk;
}

async function _enlCompute(src) {
  if (/^https?:/i.test(src)) { const u = ENL_PAGE + '#u=' + encodeURIComponent(src); return u.length <= ENL_MAX_URL ? u : null; }
  const m = /^data:([^;,]+)(;base64)?,([\s\S]*)$/.exec(src);
  if (!m) return null;
  const mime = m[1];
  if (m[2]) { const u = _enlFrag(mime, m[3]); if (u.length <= ENL_MAX_URL) return u; }
  else if (mime === 'image/svg+xml') {
    try { const u = _enlFrag(mime, btoa(unescape(encodeURIComponent(decodeURIComponent(m[3]))))); if (u.length <= ENL_MAX_URL) return u; } catch (e) {}
  }
  /* too big as-is: try progressively smaller / lower-quality copies */
  let im; try { im = await _imgLoadEl(src); } catch (e) { return null; }
  const w0 = im.naturalWidth || im.width, h0 = im.naturalHeight || im.height;
  if (!w0 || !h0) return null;
  const fmt = _enlWebp() ? 'image/webp' : 'image/jpeg';
  for (const maxD of [1600, 1200, 900, 700, 500, 350]) {
    const k = Math.min(1, maxD / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d');
    if (fmt === 'image/jpeg') { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); }
    x.drawImage(im, 0, 0, w, h);
    for (const q of [0.85, 0.7, 0.55, 0.4, 0.3]) {
      let d; try { d = c.toDataURL(fmt, q); } catch (e) { return null; }
      const u = _enlFrag(fmt, d.split(',')[1]);
      if (u.length <= ENL_MAX_URL) return u;
    }
  }
  return null;
}

/* Promise<string|null> — the enlimg.html link for this src, or null when it is too big */
function imgEnlUrl(src) {
  if (!src) return Promise.resolve(null);
  if (_enlCache.has(src)) return Promise.resolve(_enlCache.get(src));
  if (!_enlPending.has(src)) _enlPending.set(src, _enlCompute(src).catch(() => null).then(u => { _enlCache.set(src, u); _enlPending.delete(src); return u; }));
  return _enlPending.get(src);
}

function imgEnlDisable(img) {
  img.dataset.imgOnclick = 'none';
  img.style.cursor = '';
  showToast('Enlarge was disabled for this image — it is too big to encode in a link', 'error');
  scheduleAutoSave();
}

/* run before every export: makes sure each Enlarge image has its link ready, disables the ones that outgrew the limit */
async function scEnlargePrep() {
  const imgs = [...document.querySelectorAll('img[data-img-onclick="enlarge"]')];
  for (const img of imgs) {
    const u = await imgEnlUrl(img.src);
    if (!u && img.dataset.imgOnclick === 'enlarge') imgEnlDisable(img);
  }
}

function imgEnlargeOpen(img) {
  /* open the tab synchronously (inside the tap/click) so popup blockers allow it */
  let win = null;
  try { win = window.open('', '_blank'); } catch (e) {}
  const nav = u => {
    if (win && !win.closed) { try { win.location.replace(u); return; } catch (e) {} }
    const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
  };
  imgEnlUrl(img.src).then(u => {
    if (!u) { try { if (win) win.close(); } catch (e) {} imgEnlDisable(img); return; }
    nav(u);
  });
}

function rgbToHex(rgb) {
  if (!rgb || rgb.startsWith('#')) return rgb || '#000000';
  const m = rgb.match(/(\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return '#000000';
  return '#' + [m[1],m[2],m[3]].map(v => parseInt(v).toString(16).padStart(2,'0')).join('');
}

function makeImg(src) {
  const img = document.createElement('img');
  img.src = src; img.style.maxWidth = '100%'; img.style.height = 'auto'; img.draggable = false;
  wireImg(img); return img;
}

/* ═══════════════════════════════════════════════════════
   IMAGE ON-CLICK BEHAVIOUR
═══════════════════════════════════════════════════════ */
function imgOnClickTypeChange() {
  const v = document.querySelector('#imgOnClickType .sm-chip.active')?.dataset.v || 'none';
  document.getElementById('imgOnClickLinkWrap').style.display = v === 'link' ? '' : 'none';
  const en = document.getElementById('imgOnClickEnlargeNote'); if (en) en.style.display = v === 'enlarge' ? 'flex' : 'none';
  const nt = document.getElementById('imgEnlNoteText');
  if (v === 'enlarge' && nt) {
    nt.textContent = 'Checking image size…';
    imgEnlUrl(_croppedImgData || S.imgData).then(u => {
      if ((document.querySelector('#imgOnClickType .sm-chip.active')?.dataset.v || '') !== 'enlarge') return;
      nt.textContent = u ? 'Opens the image on its own blank page.' : 'This image is too big — Enlarge will be disabled for it.';
    });
  }
}

function applyImgOnClick(img) {
  const v = document.querySelector('#imgOnClickType .sm-chip.active')?.dataset.v || 'none';
  img.dataset.imgOnclick = v;
  if (v === 'link') {
    img.dataset.imgLink  = _normalizeUrl(document.getElementById('imgOnClickUrl').value.trim()) || '';
    img.dataset.imgRedir = document.getElementById('imgOnClickRedir').checked ? 'true' : 'false';
  } else {
    delete img.dataset.imgLink;
    delete img.dataset.imgRedir;
  }
  /* Cursor hint */
  img.style.cursor = v === 'none' ? '' : 'pointer';
  if (v === 'enlarge') imgEnlUrl(img.src).then(u => { if (!u && img.dataset.imgOnclick === 'enlarge') imgEnlDisable(img); });
}

function resetImgOnClickFields() {
  imgChipSelById('imgOnClickType', 'none');
  document.getElementById('imgOnClickUrl').value = '';
  document.getElementById('imgOnClickRedir').checked = true;
  document.getElementById('imgOnClickLinkWrap').style.display = 'none';
  const en = document.getElementById('imgOnClickEnlargeNote'); if (en) en.style.display = 'none';
}

/* Returns the href string to use for this image in exports, or null if none.
   For Enlarge: the raw image src (data-URI or URL) opens the image directly.
   For Open Link: the configured URL, routed through red.html if redir is on. */
/* Returns the URL to embed in a PDF link annotation — routes through
   red.html when redirect-preview is enabled, exactly like the in-editor
   click handler does. Uses getAttribute('href') raw value (not a.href)
   so the browser doesn't resolve relative paths against the editor origin. */
function _pdfLinkHref(raw, noRedir) {
  const dest = _normalizeUrl(raw);
  if (noRedir) return dest;
  return (REDIR && REDIR.enabled) ? (REDIR_BASE + '#to=' + encodeURIComponent(dest)) : dest;
}

/* Map pins -> real clickable PDF link annotations (one per pin). Pin rects are stored as
   fractions of the map image, so they are rebuilt from the image's rendered rect. geo: URLs
   are swapped for a Google Maps https URL because PDF viewers rarely handle geo:. */
function addMapPinLinksToPDF(pdf, root, CR, sx, sy) {
  root.querySelectorAll('img[data-img-onclick="map"]').forEach(img => {
    let pins = []; try { pins = JSON.parse(img.dataset.mapPins || '[]'); } catch (_) {}
    if (!pins.length) return;
    try {
      const r = img.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      pins.forEach(p => {
        let url = p.u || '';
        const g = /^geo:(-?[\d.]+),(-?[\d.]+)/.exec(url);
        if (g) url = 'https://www.google.com/maps/search/?api=1&query=' + g[1] + ',' + g[2];
        if (!url) return;
        const relX = r.left + (p.x - p.hw) * r.width - CR.left, relY = r.top + (p.y - p.hh) * r.height - CR.top;
        if (relX < -2 || relY < -2) return;
        pdf.link(relX * sx, relY * sy, p.hw * 2 * r.width * sx, p.hh * r.height * sy, { url });
      });
    } catch (e) {}
  });
}

function imgExportHref(img) {
  const oc = img.dataset.imgOnclick;
  if (!oc || oc === 'none') return null;
  if (oc === 'enlarge') return _enlCache.get(img.src) || null;   /* link is derived from the current src; filled by scEnlargePrep() */
  if (oc === 'link') {
    const href = img.dataset.imgLink || '';
    if (!href) return null;
    const useRedir = img.dataset.imgRedir !== 'false';
    return useRedir ? (REDIR_BASE + '#to=' + encodeURIComponent(href)) : href;
  }
  return null;
}

/* Wraps images that have onclick behaviour in invisible <a> tags so links
   survive HTML/DOCX/Print export. Mutates the clone in-place. */
function wrapImgsForExport(clone) {
  clone.querySelectorAll('img[data-img-onclick="map"]').forEach(img => {
    let pins = []; try { pins = JSON.parse(img.dataset.mapPins || '[]'); } catch (_) {}
    if (!pins.length) return;
    const wrap = document.createElement('span');
    wrap.style.cssText = 'position:relative;display:inline-block;line-height:0;';
    img.parentNode.insertBefore(wrap, img); wrap.appendChild(img);
    pins.forEach(p => {
      const a = document.createElement('a'); a.href = p.u; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.style.cssText = 'position:absolute;display:block;left:' + ((p.x - p.hw) * 100) + '%;top:' + ((p.y - p.hh) * 100) + '%;width:' + (p.hw * 200) + '%;height:' + (p.hh * 100) + '%;';
      wrap.appendChild(a);
    });
  });
  clone.querySelectorAll('img[data-img-onclick]').forEach(img => {
    if (img.dataset.imgOnclick === 'map') return;
    const href = imgExportHref(img);
    if (!href) return;
    if (img.closest('a')) { img.closest('a').href = href; return; }
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.cssText = 'display:inline-block;line-height:0;border:none;text-decoration:none;';
    img.parentNode.insertBefore(a, img);
    a.appendChild(img);
  });
}

function handleImgOnClick(img, e) {
  const oc = img.dataset.imgOnclick;
  if (!oc || oc === 'none') return;
  e.preventDefault(); e.stopPropagation();
  if (oc === 'map') { if (window.scMapImgClick) window.scMapImgClick(img, e); return; }
  if (oc === 'enlarge') {
    imgEnlargeOpen(img);   /* opens the encoded enlimg.html link in a new tab */
    return;
  }
  if (oc === 'link') {
    const href = img.dataset.imgLink || '';
    if (!href) return;
    const useRedir = img.dataset.imgRedir !== 'false';
    if (useRedir && typeof REDIR !== 'undefined' && REDIR.enabled) {
      window.open(REDIR_BASE + '#to=' + encodeURIComponent(href), '_blank', 'noopener,noreferrer');
    } else {
      window.open(href, '_blank', 'noopener,noreferrer');
    }
  }
}

/* Tap detection: startImgDrag() calls preventDefault() on mousedown/touchstart, which makes
   touch browsers drop the synthesized click — so On Click (Enlarge / Open Link) never fired.
   A short, nearly-motionless press-and-release is therefore treated as the click itself. */
function _imgTapStart(img, e) { const t = e.touches ? e.touches[0] : e; img._tap = { x: t.clientX, y: t.clientY, t: Date.now() }; }
function _imgTapEnd(img, e) {
  const tp = img._tap; img._tap = null; if (!tp) return;
  const t = (e.changedTouches && e.changedTouches[0]) || e;
  if (Math.hypot(t.clientX - tp.x, t.clientY - tp.y) > 8 || Date.now() - tp.t > 450) return;
  const oc = img.dataset.imgOnclick; if (!oc || oc === 'none') return;
  img._tapAt = Date.now();
  handleImgOnClick(img, e);
}

function wireImg(img) {
  if (img._imgBound) return; img._imgBound = true;
  if (img.dataset.imgOnclick === 'enlarge' && img.src) imgEnlUrl(img.src);
  img.addEventListener('mousedown', e => {
    _imgTapStart(img, e);
    document.addEventListener('mouseup', ev => _imgTapEnd(img, ev), { once: true });
    if (document.body.classList.contains('viewing-mode')) return;   /* read-only: tap only, no drag */
    if (S.lockedImgs.has(img)) return;
    startImgDrag(e, img);
  });
  img.addEventListener('touchstart', e => {
    _imgTapStart(img, e);
    clearTimeout(_tpHoldTimer);
    const t = e.touches[0];
    if (document.body.classList.contains('viewing-mode')) return;   /* read-only: tap only, no drag/popup */
    _tpHoldTimer = setTimeout(() => { e.preventDefault(); showImgPopup(img, t.clientX, t.clientY - 10); }, 500);
    if (!S.lockedImgs.has(img)) startImgDrag(e, img);
  }, {passive:false});
  img.addEventListener('touchend', e => { clearTimeout(_tpHoldTimer); _imgTapEnd(img, e); });
  img.addEventListener('touchmove', () => clearTimeout(_tpHoldTimer));
  img.addEventListener('click', e => {
    e.stopPropagation();
    if (img._tapAt && Date.now() - img._tapAt < 700) { e.preventDefault(); return; }   /* tap already handled */
    if (img.dataset.imgOnclick && img.dataset.imgOnclick !== 'none') {
      handleImgOnClick(img, e);
    } else {
      pickImg(img);
    }
  });
  img.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); if (document.body.classList.contains('viewing-mode')) return; showImgPopup(img, e.clientX, e.clientY); });
}

function pickImg(img) {
  if (S.selImg) S.selImg.classList.remove('selected');
  S.selImg = img; img.classList.add('selected');
  if (!S.lockedImgs.has(img)) showResizeH(img);
  else hideResizeH();
}

function depickImg() {
  if (S.selImg) { S.selImg.classList.remove('selected'); S.selImg = null; }
  hideResizeH();
}

function showResizeH(img) {
  const rect = img.getBoundingClientRect();
  const hs = 10; // handle half-size
  const positions = {
    nw: [rect.left - hs/2,        rect.top - hs/2],
    ne: [rect.right - hs/2,       rect.top - hs/2],
    sw: [rect.left - hs/2,        rect.bottom - hs/2],
    se: [rect.right - hs/2,       rect.bottom - hs/2],
    n:  [rect.left + rect.width/2 - hs/2, rect.top - hs/2],
    s:  [rect.left + rect.width/2 - hs/2, rect.bottom - hs/2],
    w:  [rect.left - hs/2,        rect.top + rect.height/2 - hs/2],
    e:  [rect.right - hs/2,       rect.top + rect.height/2 - hs/2],
  };
  ['nw','ne','sw','se','n','s','w','e'].forEach(dir => {
    const h = document.getElementById('resizeHandle-'+dir);
    h.style.display = 'block';
    h.style.left = positions[dir][0] + 'px';
    h.style.top  = positions[dir][1] + 'px';
    h.onmousedown = h.ontouchstart = ev => startResize(ev, img, dir);
  });
  // Selection border
  const sb = document.getElementById('imgSelectionBorder');
  sb.style.display = 'block';
  sb.style.left   = rect.left + 'px';
  sb.style.top    = rect.top + 'px';
  sb.style.width  = rect.width + 'px';
  sb.style.height = rect.height + 'px';
}

function hideResizeH() {
  ['nw','ne','sw','se','n','s','w','e'].forEach(dir => {
    const h = document.getElementById('resizeHandle-'+dir);
    if (h) h.style.display = 'none';
  });
  const sb = document.getElementById('imgSelectionBorder');
  if (sb) sb.style.display = 'none';
}

function syncResizeHandle() { if (S.selImg && !S.lockedImgs.has(S.selImg)) showResizeH(S.selImg); }

function startResize(e, img, dir) {
  if (S.lockedImgs.has(img)) return;
  e.preventDefault(); e.stopPropagation();
  S.isResizing = true;
  const t = e.touches ? e.touches[0] : e;
  const startX = t.clientX, startY = t.clientY;
  const startW = img.offsetWidth, startH = img.offsetHeight;
  const aspectRatio = startW / startH;

  const move = ev => {
    if (!S.isResizing) return;
    const t2 = ev.touches ? ev.touches[0] : ev;
    // Same zoom-scale correction as startImgDrag: clientX/Y deltas are
    // real screen pixels, but width/height are the page's own
    // untransformed CSS pixels under the #editorArea zoom transform.
    const z = (S.zoom || 100) / 100;
    const dx = (t2.clientX - startX) / z;
    const dy = (t2.clientY - startY) / z;

    let newW = startW, newH = startH;

    if (dir === 'se') {
      newW = Math.max(20, startW + dx);
      newH = Math.max(20, newW / aspectRatio);
    } else if (dir === 'sw') {
      newW = Math.max(20, startW - dx);
      newH = Math.max(20, newW / aspectRatio);
    } else if (dir === 'ne') {
      newW = Math.max(20, startW + dx);
      newH = Math.max(20, newW / aspectRatio);
    } else if (dir === 'nw') {
      newW = Math.max(20, startW - dx);
      newH = Math.max(20, newW / aspectRatio);
    } else if (dir === 'e') {
      newW = Math.max(20, startW + dx);
      newH = startH;
    } else if (dir === 'w') {
      newW = Math.max(20, startW - dx);
      newH = startH;
    } else if (dir === 's') {
      newH = Math.max(20, startH + dy);
      newW = startW;
    } else if (dir === 'n') {
      newH = Math.max(20, startH - dy);
      newW = startW;
    }

    img.style.width  = newW + 'px';
    img.style.height = newH + 'px';
    syncResizeHandle();
  };

  const end = () => {
    S.isResizing = false;
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', end);
    document.removeEventListener('touchmove', move);
    document.removeEventListener('touchend', end);
    syncResizeHandle();
  };
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', end);
  document.addEventListener('touchmove', move, {passive:false});
  document.addEventListener('touchend', end);
}

function startImgDrag(e, img) {
  if (img.dataset.solid === '1') { pickImg(img); return; }   /* Solid: part of the text, no free dragging */
  e.preventDefault(); e.stopPropagation();
  pickImg(img); S.isDragging = true;
  const t = e.touches ? e.touches[0] : e;
  let pageContent = img.closest('.page-content');
  let startRect = pageContent.getBoundingClientRect();
  const z0 = (S.zoom || 100) / 100;
  let ol, ot;
  if (img.style.position === 'absolute' && img.style.left !== '' && img.style.top !== '') {
    // Already positioned — either loaded straight from a saved document
    // or dragged earlier this session. Its left/top are already correct,
    // untransformed local CSS pixels, so read them directly instead of
    // re-deriving them from getBoundingClientRect() (post-zoom screen
    // pixels) on every single click. Round-tripping through that math
    // just to select an image was introducing drift for anything not
    // sitting fully inside the page — corner-bled images especially —
    // snapping them back into full view the instant they were picked.
    ol = parseFloat(img.style.left) || 0;
    ot = parseFloat(img.style.top) || 0;
  } else {
    // First time this still-in-flow image is being picked up: convert
    // its current rendered position into absolute local coordinates.
    // getBoundingClientRect() is post-zoom screen space here, so the
    // difference has to be divided back down by the zoom factor.
    const r0 = img.getBoundingClientRect();
    ol = (r0.left - startRect.left) / z0;
    ot = (r0.top - startRect.top) / z0;
  }
  S.dx = {sx:t.clientX, sy:t.clientY, ol, ot};
  img.style.position='absolute'; img.style.left=ol+'px'; img.style.top=ot+'px'; img.style.zIndex='1000';
  const move = ev => {
    if (!S.isDragging) return; ev.preventDefault();
    const z=(S.zoom || 100)/100;
    const t2=ev.touches?ev.touches[0]:ev;
    const dxScreen=t2.clientX-S.dx.sx, dyScreen=t2.clientY-S.dx.sy;
    const under=document.elementFromPoint(t2.clientX,t2.clientY);
    const nextPage=scPageContentAt(t2.clientX,t2.clientY) || under?.closest?.('.page-content');
    if(nextPage && nextPage!==pageContent){
      const curR=pageContent.getBoundingClientRect();
      const absLeft=curR.left+S.dx.ol*z+dxScreen, absTop=curR.top+S.dx.ot*z+dyScreen;
      nextPage.appendChild(img); pageContent=nextPage;
      const nr=nextPage.getBoundingClientRect();
      S.dx.ol=(absLeft-nr.left)/z; S.dx.ot=(absTop-nr.top)/z; S.dx.sx=t2.clientX; S.dx.sy=t2.clientY;
      startRect=nr;
      img.style.left=S.dx.ol+'px'; img.style.top=S.dx.ot+'px'; syncResizeHandle(); return;
    }
    img.style.left=(S.dx.ol+dxScreen/z)+'px'; img.style.top=(S.dx.ot+dyScreen/z)+'px'; syncResizeHandle();
  };
  const end=()=>{S.isDragging=false;document.removeEventListener('mousemove',move);document.removeEventListener('mouseup',end);document.removeEventListener('touchmove',move);document.removeEventListener('touchend',end);checkContent();scheduleAutoSave();};
  document.addEventListener('mousemove',move);document.addEventListener('mouseup',end);document.addEventListener('touchmove',move,{passive:false});document.addEventListener('touchend',end);
}
