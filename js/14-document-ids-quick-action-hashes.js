
/* ═══════════════════════════════════════════════════════
   DOCUMENT IDs  +  QUICK-ACTION HASHES  +  #import PAGE
   - Every local document gets a permanent `docId` stored on the app's
     IndexedDB record (never inside the .scd data, so it doesn't travel
     when a document is shared/exported).
   - #manage(docid)=command   runs a command without opening Recents.
   - #import / #importl / #importd   standalone import page.
═══════════════════════════════════════════════════════ */
const SC_ID_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
function genDocId() {
  const a = new Uint32Array(8); crypto.getRandomValues(a);
  return [...a].map(n => SC_ID_CHARS[n % SC_ID_CHARS.length]).join('');
}

/* Any new record written to the documents / bin stores gets a docId automatically. */
(function () {
  const _put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (value) {
    try {
      if ((this.name === STORE || this.name === BIN_STORE) && value && typeof value === 'object' && !value.docId) value.docId = genDocId();
    } catch (e) {}
    return _put.apply(this, arguments);
  };
})();

function _scStoreGetAll(db, name) {
  return new Promise((res, rej) => {
    const r = db.transaction(name, 'readonly').objectStore(name).getAll();
    r.onsuccess = () => res(r.result || []); r.onerror = e => rej(e.target.error);
  });
}

/* Give every existing record (documents + bin) a unique docId. */
async function scBackfillDocIds() {
  const db = await openDB();
  const used = new Set(), todo = [];
  for (const n of [STORE, BIN_STORE]) {
    (await _scStoreGetAll(db, n)).forEach(r => {
      if (r.docId && !used.has(r.docId)) used.add(r.docId); else todo.push([n, r]);
    });
  }
  if (!todo.length) return;
  await new Promise((res, rej) => {
    const tx = db.transaction([STORE, BIN_STORE], 'readwrite');
    todo.forEach(([n, r]) => { let d; do { d = genDocId(); } while (used.has(d)); used.add(d); r.docId = d; tx.objectStore(n).put(r); });
    tx.oncomplete = res; tx.onerror = e => rej(e.target.error);
  });
}

async function scMakeDocId() {
  const used = new Set();
  const db = await openDB();
  for (const n of [STORE, BIN_STORE]) (await _scStoreGetAll(db, n)).forEach(r => r.docId && used.add(r.docId));
  let d; do { d = genDocId(); } while (used.has(d)); return d;
}

async function scEnsureDocId(internalId) {
  const db = await openDB();
  const rec = await new Promise((res, rej) => {
    const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(internalId);
    r.onsuccess = () => res(r.result); r.onerror = e => rej(e.target.error);
  });
  if (!rec) return null;
  if (rec.docId) return rec.docId;
  rec.docId = await scMakeDocId();
  await new Promise((res, rej) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(rec); tx.oncomplete = res; tx.onerror = e => rej(e.target.error); });
  return rec.docId;
}

/* Look a document up by its Document ID (the internal key is accepted too). */
async function scFindDoc(ref) {
  const r = String(ref || '').trim(), lo = r.toLowerCase();
  const db = await openDB();
  const pick = list => list.find(d => d.docId && d.docId.toLowerCase() === lo) || list.find(d => d.id === r);
  let rec = pick(await _scStoreGetAll(db, STORE));
  if (rec) return { rec, inBin: false };
  rec = pick(await _scStoreGetAll(db, BIN_STORE));
  return rec ? { rec, inBin: true } : null;
}

async function scCopy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
  try {
    const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;left:-9999px;top:0;';
    document.body.appendChild(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return !!ok;
  } catch (e) { return false; }
}

/* ── 3-dot menu: Document ID sheet ─────────────────── */
async function _recDocMenuRenderDocId(c) {
  const did = await scEnsureDocId(_dmDocId);
  if (!did) { c.innerHTML = '<div style="padding:16px;font-size:13px;color:#8E8E93;">Document not found.</div>'; return; }
  const box = document.createElement('div');
  box.className = 'rdms-share-link-box';
  box.innerHTML = `<input class="rdms-share-link-input" id="rdmsDocIdInp" readonly value="${escHtml(did)}" onclick="this.select()"/><button class="rdms-share-copy-btn" onclick="scCopyDocIdBtn(this)">Copy</button>`;
  c.appendChild(box);
  const note = document.createElement('div');
  note.style.cssText = 'font-size:12px;color:#8E8E93;text-align:center;padding:4px 14px 8px;line-height:1.5;font-family:-apple-system,sans-serif;';
  note.textContent = "This document's permanent address on this device. It is kept by the app, not inside the document, so sharing or exporting the file doesn't carry it over.";
  c.appendChild(note);
  const ex = document.createElement('div');
  ex.style.cssText = 'font-size:11px;color:#8E8E93;text-align:center;padding:0 14px 14px;font-family:ui-monospace,Menlo,monospace;word-break:break-all;';
  ex.textContent = '#manage(' + did + ')=pin';
  c.appendChild(ex);
}
function scCopyDocIdBtn(btn) {
  const inp = document.getElementById('rdmsDocIdInp'); if (!inp) return;
  scCopy(inp.value).then(ok => {
    if (btn) { btn.textContent = ok ? '\u2713 Copied' : 'Copy failed'; setTimeout(() => btn.textContent = 'Copy', 1800); }
    if (ok) showToast('Document ID copied', 'success');
  });
}

/* ── Shared screen helpers ─────────────────────────── */
const MNG = { editorReady: false, usedManageMode: false, lastHash: '' };
const mngEl = id => document.getElementById(id);
function mngEnsureEditor() { if (!MNG.editorReady) { MNG.editorReady = true; initEditor(); } }

function mngApplyTheme(mode) {
  let dark;
  if (mode === 'l') dark = false; else if (mode === 'd') dark = true;
  else dark = (typeof getCookie === 'function' && getCookie('toolsuite_theme') === 'dark');
  document.body.classList.toggle('dark', dark);
  document.documentElement.classList.toggle('dark', dark);
  if (mode) document.cookie = 'toolsuite_theme=' + (dark ? 'dark' : 'light') + ';path=/;max-age=31536000;SameSite=Lax';
}

function mngPrepPage() {
  mngEl('loadingScreen').style.display = 'none';
  mngEl('editorContainer').style.display = 'none';
}

function mngShow(o) {
  const card = mngEl('mngCard');
  let h = `<div class="mng-icon ${o.tone || ''}"><span class="material-symbols-outlined${o.spin ? ' mng-spin' : ''}">${o.icon || 'info'}</span></div>`;
  h += `<h1 class="mng-title">${escHtml(o.title || '')}</h1>`;
  if (o.sub) h += `<p class="mng-sub" id="mngSub">${escHtml(o.sub)}</p>`;
  if (o.progress != null) h += `<div class="mng-bar"><div class="mng-fill${o.progress < 0 ? ' ind' : ''}" id="mngFill" style="width:${Math.max(0, o.progress)}%"></div></div>`;
  if (o.body) h += o.body;
  card.innerHTML = h;
  if (o.actions && o.actions.length) {
    const bar = document.createElement('div'); bar.className = 'mng-actions';
    o.actions.forEach(a => {
      const b = document.createElement('button'); b.className = 'mng-btn' + (a.primary ? ' primary' : '');
      b.innerHTML = (a.icon ? `<span class="material-symbols-outlined">${a.icon}</span>` : '') + escHtml(a.label);
      b.onclick = a.fn; bar.appendChild(b);
    });
    card.appendChild(bar);
  }
  mngEl('manageScreen').classList.add('visible');
}
function mngProgress(pct, text) {
  const f = mngEl('mngFill'); if (f && pct != null) { f.classList.remove('ind'); f.style.width = pct + '%'; }
  const s = mngEl('mngSub'); if (s && text) s.textContent = text;
}
function mngHide() { mngEl('manageScreen').classList.remove('visible'); }

async function mngGoRecents() {
  mngEl('manageScreen').classList.remove('visible'); mngEl('importScreen').classList.remove('visible');
  if (MNG.usedManageMode) { document.body.classList.remove('manage-mode'); _currentDocIsLive = false; _currentDocId = null; MNG.usedManageMode = false; }
  mngEl('editorContainer').style.display = 'none';
  openRecentsScreen();
  setTimeout(mngEnsureEditor, 100);
}
function scCompanionNotify(ok, title) {
  try {
    if (window.parent === window) return;
    const m = /\)=([a-z0-9_]+)$/i.exec((function () { try { return decodeURIComponent(MNG.lastHash || ''); } catch (e) { return ''; } })());
    window.parent.postMessage({ source: 'sugarcane-editor', command: 'manage', cmd: m ? m[1].toLowerCase() : null, ok: !!ok, title: ok ? String(title || '') : '' }, '*');
  } catch (e) {}
}
function mngFail(msg, extra) {
  scCompanionNotify(false);
  document.body.classList.remove('manage-mode');
  mngShow({ icon: 'error', tone: 'err', title: 'Something went wrong', sub: msg,
    actions: (extra || []).concat([{ label: 'Open Recents', icon: 'history', fn: mngGoRecents }]) });
}
/* Quick actions finish, then try to close the temporary page. Browsers only allow
   scripts to close tabs they opened, so if it stays open we say so. */
function mngDone(title, sub) {
  scCompanionNotify(true, title);
  mngShow({ icon: 'check_circle', tone: 'ok', title, sub: (sub ? sub + ' \u00b7 ' : '') + 'closing\u2026', progress: 100 });
  setTimeout(() => {
    try { window.close(); } catch (e) {}
    setTimeout(() => mngShow({ icon: 'check_circle', tone: 'ok', title, sub: (sub ? sub + '. ' : '') + 'All done. You can close this tab.',
      actions: [{ label: 'Open Recents', icon: 'history', fn: mngGoRecents }] }), 450);
  }, 1500);
}
async function mngOpenInEditor(id, mode, thenPrint) {
  mngShow({ icon: 'progress_activity', spin: true, title: 'Opening document\u2026', progress: -1 });
  await waitForSugarcaneAddons();
  mngEl('importScreen').classList.remove('visible');
  mngEnsureEditor();
  mngEl('editorContainer').style.display = 'flex';
  await recOpenDoc(id);
  if (mode === 'viewing') setEditorMode('viewing');
  else if (document.body.classList.contains('viewing-mode')) {      // doc was saved while in viewing mode
    const vt = mngEl('viewingDocTitle'); if (vt) vt.value = mngEl('docTitle').value;   // setEditorMode copies this back
    setEditorMode('editing');
  }
  mngHide();
  if (thenPrint) setTimeout(() => window.print(), 700);
}

/* ── #manage(docid)=command ────────────────────────── */
const MNG_EDITOR_EXPORTS = { exportdocx:'docx', exportpng:'png', exportwebp:'webp', exportpdfscanned:'pdfscanned', exportpdfstructured:'pdfstructured', exportpdfnative:'pdfnative' };
const MNG_CMDS = {
  data:        { icon:'database',      label:'Document data' },
  edit:        { icon:'edit_document', label:'Edit' },
  view:        { icon:'visibility',    label:'View' },
  del:         { icon:'delete',        label:'Move to Recycle Bin' },
  pin:         { icon:'push_pin',      label:'Pin' },
  unpin:       { icon:'keep_off',      label:'Unpin' },
  rawlink:     { icon:'link',          label:'Copy raw link' },
  print:       { icon:'print',         label:'Print' },
  exportscd:   { icon:'fmt_scd',   label:'Export SCD' },
  exporttxt:   { icon:'fmt_txt',  label:'Export TXT' },
  exportmd:    { icon:'fmt_md',          label:'Export Markdown' },
  exportdocx:  { icon:'fmt_docx',       label:'Export DOCX' },
  exportpng:   { icon:'fmt_png',         label:'Export PNG' },
  exportwebp:  { icon:'fmt_webp',         label:'Export WebP' },
  exportpdfscanned:    { icon:'fmt_pdf', label:'Export PDF (scanned)' },
  exportpdfstructured: { icon:'fmt_pdf', label:'Export PDF (structured)' },
  exportpdfnative:     { icon:'fmt_pdf', label:'Export PDF (native)' },
};

async function checkManageHash() {
  let h = location.hash; try { h = decodeURIComponent(h); } catch (e) {}
  const m = /^#manage\(\s*([^()]*?)\s*\)\s*=\s*([A-Za-z0-9_]+)\s*$/i.exec(h);
  if (!m) return false;
  const ref = m[1], cmd = m[2].toLowerCase();
  MNG.lastHash = location.hash;
  mngApplyTheme();
  mngPrepPage();
  history.replaceState(null, '', location.pathname);   // so a refresh never re-runs the command
  const spec = MNG_CMDS[cmd];
  if (!spec) {
    mngShow({ icon:'help', tone:'err', title:'Unknown command', sub:'"' + cmd + '" isn\u2019t a manage command.',
      body:'<div class="mng-rows">' + Object.keys(MNG_CMDS).map(k => `<div class="mng-row"><span>${k}</span><span>${escHtml(MNG_CMDS[k].label)}</span></div>`).join('') + '</div>',
      actions:[{ label:'Open Recents', icon:'history', fn:mngGoRecents }] });
    return true;
  }
  mngShow({ icon: spec.icon, title: spec.label, sub: 'Looking up ' + (ref || 'document') + '\u2026', progress: -1 });
  try {
    if (!ref) throw new Error('No Document ID was given.');
    const found = await scFindDoc(ref);
    if (!found) throw new Error('No document with the ID "' + ref + '" exists on this device.');
    const { rec, inBin } = found;
    if (inBin && cmd !== 'data') {
      mngFail('"' + (rec.title || 'Untitled') + '" is in the Recycle Bin.', [{ label:'Restore & run', icon:'restore_from_trash', primary:true, fn: async () => {
        await dbRestoreFromBin(rec.id); location.href = location.pathname + MNG.lastHash; location.reload();
      } }]);
      return true;
    }
    await mngRun(cmd, spec, rec, inBin);
  } catch (e) { console.error('[manage]', e); mngFail(e.message || String(e)); }
  return true;
}

async function mngRun(cmd, spec, rec, inBin) {
  const title = rec.title || 'Untitled Document';
  if (cmd === 'data') return mngRunData(rec, inBin);
  if (cmd === 'edit') return mngOpenInEditor(rec.id, 'editing');
  if (cmd === 'view') return mngOpenInEditor(rec.id, 'viewing');
  if (cmd === 'print') return mngOpenInEditor(rec.id, 'editing', true);

  if (cmd === 'pin' || cmd === 'unpin') {
    const was = _recPinned.has(rec.id);
    if (cmd === 'pin') _recPinned.add(rec.id); else _recPinned.delete(rec.id);
    recSavePins();
    return mngDone(cmd === 'pin' ? 'Pinned' : 'Unpinned', (was === (cmd === 'pin') ? '"' + title + '" was already ' + (cmd === 'pin' ? 'pinned' : 'unpinned') : '"' + title + '"'));
  }
  if (cmd === 'del') {
    if (_recPinned.has(rec.id)) throw new Error('"' + title + '" is pinned. Unpin it before deleting.');
    await dbMoveToBin(rec.id);
    _recPinned.delete(rec.id); recSavePins();
    return mngDone('Moved to Recycle Bin', '"' + title + '" can be restored for 7 days');
  }
  if (cmd === 'rawlink') {
    const data = JSON.parse(rec.data);
    const link = location.origin + location.pathname + '#TMP=' + btoa(unescape(encodeURIComponent(JSON.stringify(data))));
    if (await scCopy(link)) return mngDone('Raw link copied', '"' + title + '"');
    mngShow({ icon:'link', title:'Raw link', sub:'Your browser blocked automatic copying. Copy it here:',
      body:`<div class="mng-linkbox"><input id="mngLinkInp" readonly value="${escHtml(link)}" onclick="this.select()"/><button class="mng-btn primary" onclick="scCopy(document.getElementById('mngLinkInp').value).then(ok=>showToast(ok?'Link copied':'Copy failed',ok?'success':'error'))">Copy</button></div>`,
      actions:[{ label:'Open Recents', icon:'history', fn:mngGoRecents }] });
    return;
  }

  // ── Exports ──
  const name = safeFile(title);
  const data = JSON.parse(rec.data); data.title = title;
  if (cmd === 'exportscd') { dlBlob(new Blob([rec.data], { type:'application/x-sugarcane-document' }), name + '.scd'); return mngDone('Exported SCD', name + '.scd'); }
  if (cmd === 'exporttxt') {
    const text = (data.pages || []).map(h => { const d = document.createElement('div'); d.innerHTML = h; return d.textContent; }).join('\n\n---\n\n');
    dlBlob(new Blob([text], { type:'text/plain;charset=utf-8' }), name + '.txt'); return mngDone('Exported TXT', name + '.txt');
  }
  if (cmd === 'exportmd') {
    const parts = (data.pages || []).map(h => { const d = document.createElement('div'); d.innerHTML = h; return htmlToMarkdown(d); });
    dlBlob(new Blob([parts.join('\n\n---\n\n')], { type:'text/markdown;charset=utf-8' }), name + '.md'); return mngDone('Exported Markdown', name + '.md');
  }

  // Everything below needs the real editor DOM, kept off-screen. The document is NOT saved or modified.
  const kind = MNG_EDITOR_EXPORTS[cmd];
  mngShow({ icon: spec.icon, title: spec.label, sub: 'Loading \u201c' + title + '\u201d\u2026', progress: 10 });
  await waitForSugarcaneAddons();
  document.body.classList.add('manage-mode'); MNG.usedManageMode = true;
  mngEnsureEditor();
  _currentDocId = rec.id; _currentDocIsLive = true; _currentDocDriveId = null; DOC.lockedTitle = title;
  loadData(data);
  mngEl('docTitle').value = title;
  try { await document.fonts.ready; } catch (e) {}
  await delay(900);
  mngProgress(35, 'Exporting\u2026');

  let mirror = null;
  if (kind.startsWith('pdf')) {
    mirror = setInterval(() => {
      const f = mngEl('pdfFill'), st = mngEl('pdfStatus');
      if (f && f.style.width) mngProgress(Math.max(35, parseFloat(f.style.width) || 0), st ? st.textContent : '');
    }, 300);
  }
  try {
    if (kind === 'png' || kind === 'webp') { EXP.jpgFmt = kind; await exportImgWithOpts(); }
    else if (kind === 'docx') { await exportDOCX(); }
    else {
      if (kind === 'pdfnative') await exportPDFNative();
      else if (kind === 'pdfstructured') await exportPDFStructured();
      else await exportPDF();
      const t0 = Date.now();
      for (;;) {
        const acts = mngEl('pdfActions');
        if (acts && acts.style.display === 'flex') {
          const b = mngEl('pdfDlBtn');
          if (b && b.style.display !== 'none') { b.click(); break; }
          throw new Error((mngEl('pdfStatus') || {}).textContent || 'PDF export failed');
        }
        if (Date.now() - t0 > 180000) throw new Error('PDF export timed out');
        await delay(250);
      }
    }
  } finally { if (mirror) clearInterval(mirror); }
  await delay(600);
  document.body.classList.remove('manage-mode');
  _currentDocIsLive = false; _currentDocId = null; MNG.usedManageMode = false;
  mngDone('Export complete', '"' + title + '"');
}

function mngRunData(rec, inBin) {
  let data = {}; try { data = JSON.parse(rec.data); } catch (e) {}
  const pages = data.pages || [];
  let words = 0;
  pages.forEach(html => { const d = document.createElement('div'); d.innerHTML = html; const t = d.textContent.trim(); if (t) words += t.split(/\s+/).filter(Boolean).length; });
  const st = data.settings || {};
  const fmtD = n => n ? new Date(n).toLocaleString() : 'Never';
  const bytes = rec.size || (rec.data || '').length;
  const size = bytes > 1048576 ? (bytes / 1048576).toFixed(2) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
  const rows = [
    ['Title', rec.title || 'Untitled Document'],
    ['Document ID', `<code>${escHtml(rec.docId || '')}</code>`, true],
    ['Location', 'On this device'],
    ['Status', inBin ? 'In Recycle Bin' : (_recPinned.has(rec.id) ? 'Pinned' : 'Normal')],
    ['Pages', pages.length || 1], ['Words', words.toLocaleString()], ['Size', size],
    ['Created', fmtD(rec.created || rec.modified)], ['Last modified', fmtD(rec.modified)], ['Last opened', fmtD(rec.lastOpened)],
    ['Margins (T/B/L/R cm)', [st.marginTop, st.marginBottom, st.marginLeft, st.marginRight].map(v => v == null ? '2' : v).join(' / ')],
  ];
  const body = '<div class="mng-rows">' + rows.map(r => `<div class="mng-row"><span>${r[0]}</span><span>${r[2] ? r[1] : escHtml(String(r[1]))}</span></div>`).join('') + '</div>';
  const actions = [];
  if (!inBin) actions.push({ label:'Edit', icon:'edit', primary:true, fn:() => mngOpenInEditor(rec.id, 'editing') }, { label:'View', icon:'visibility', fn:() => mngOpenInEditor(rec.id, 'viewing') });
  actions.push({ label:'Copy ID', icon:'fingerprint', fn:() => scCopy(rec.docId || '').then(ok => showToast(ok ? 'Document ID copied' : 'Copy failed', ok ? 'success' : 'error')) },
               { label:'Copy data', icon:'data_object', fn:() => scCopy(rec.data || '').then(ok => showToast(ok ? 'Document data copied' : 'Copy failed', ok ? 'success' : 'error')) },
               { label:'Recents', icon:'history', fn:mngGoRecents });
  mngShow({ icon:'database', title:'Document data', sub: 'Stored on this device', body, actions });
}

/* ── #import / #importl / #importd ─────────────────── */
async function checkImportHash() {
  const h = location.hash.toLowerCase();
  if (h !== '#import' && h !== '#importl' && h !== '#importd') return false;
  mngApplyTheme(h === '#importl' ? 'l' : h === '#importd' ? 'd' : null);
  mngPrepPage();
  history.replaceState(null, '', location.pathname);
  mngEl('importScreen').classList.add('visible');
  return true;
}

async function impSave(data, fallbackName) {
  const title = await makeUniqueTitle(data.title || (data.meta && data.meta.title) || fallbackName || 'Imported Document');
  data.title = title;
  const json = JSON.stringify(data), now = Date.now();
  const rec = { id: genId(), docId: await scMakeDocId(), title, data: json, created: now, modified: now, lastOpened: 0, size: json.length };
  const db = await openDB();
  await new Promise((res, rej) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(rec); tx.oncomplete = res; tx.onerror = e => rej(e.target.error); });
  return rec;
}

function impRow(name, status) {
  const el = document.createElement('div'); el.className = 'mng-item';
  const nm = document.createElement('div'); nm.className = 'nm';
  const b = document.createElement('b'); b.textContent = name; const sp = document.createElement('span'); sp.textContent = status;
  nm.append(b, sp); el.appendChild(nm); mngEl('impList').prepend(el);
  return {
    ok(rec, legacy) {
      el.classList.add('good'); b.textContent = rec.title; sp.textContent = 'Imported' + (legacy ? ' (older file format, imported as-is)' : '');
      const chip = document.createElement('button'); chip.className = 'mng-chip'; chip.title = 'Copy Document ID'; chip.textContent = rec.docId;
      chip.onclick = () => scCopy(rec.docId).then(ok => { chip.textContent = ok ? 'copied' : 'failed'; setTimeout(() => chip.textContent = rec.docId, 1200); });
      const open = document.createElement('button'); open.className = 'mng-btn'; open.textContent = 'Open'; open.onclick = () => mngOpenInEditor(rec.id, 'editing');
      el.append(chip, open);
    },
    fail(msg) { el.classList.add('bad'); sp.textContent = msg; }
  };
}

async function impFiles(files) {
  for (const f of [...files]) {
    const row = impRow(f.name, 'Reading\u2026');
    try {
      if (!/\.scd$/i.test(f.name)) throw new Error('Only .scd files can be imported');
      const data = JSON.parse(await f.text());
      if (data && data.scdEnc) throw new Error('Locked file — import it from the editor’s Import dialog');
      if (!data || !Array.isArray(data.pages)) throw new Error('Not a valid SCD file');
      const legacy = typeof isLegacyFile === 'function' && isLegacyFile(data);
      row.ok(await impSave(data, f.name.replace(/\.scd$/i, '')), legacy);
    } catch (e) { row.fail(e.message || 'Import failed'); }
  }
}
async function impLink(text) {
  const row = impRow('Raw link', 'Reading\u2026');
  try {
    const i = text.indexOf('#TMP='), j = text.indexOf('#VIEW=');
    const start = i >= 0 ? i + 5 : j >= 0 ? j + 6 : -1;
    if (start < 0) throw new Error('That isn\u2019t a raw link');
    const payload = text.slice(start).trim();
    if (/^https?:\/\//i.test(payload)) throw new Error('Links that point to a URL aren\u2019t supported here');
    const data = JSON.parse(decodeURIComponent(escape(atob(payload))));
    if (!data || !Array.isArray(data.pages)) throw new Error('Not a valid document');
    row.ok(await impSave(data, 'Imported Document'), typeof isLegacyFile === 'function' && isLegacyFile(data));
  } catch (e) { row.fail(e.message || 'Import failed'); }
}
(function () {
  const drop = mngEl('impDrop'), inp = mngEl('impFile');
  drop.addEventListener('click', () => inp.click());
  inp.addEventListener('change', () => { if (inp.files.length) impFiles(inp.files); inp.value = ''; });
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => { if (e.dataTransfer && e.dataTransfer.files.length) impFiles(e.dataTransfer.files); });
  const lk = mngEl('impLink'), go = () => { const v = lk.value.trim(); if (v) { lk.value = ''; impLink(v); } };
  mngEl('impLinkBtn').addEventListener('click', go);
  lk.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  mngEl('impRecentsBtn').addEventListener('click', mngGoRecents);
  // Pasting a new #manage(...) / #import hash into an already-open tab runs it
  window.addEventListener('hashchange', () => { if (/^#(manage\(|import[ld]?$|listdoc$|fetchdoc\()/i.test(location.hash)) location.reload(); });
})();
