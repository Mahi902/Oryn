
/* ═══════════════════════════════════════════════════════
   JSON API COMMANDS
     #listdoc              -> every local document (metadata)
     #fetchdoc(docid)      -> info for one document, by Document ID
   The page shows plain JSON (also exposed as window.SC_API_RESULT) and
   posts the same object to window.opener / window.parent, so another
   website that opened this page (popup or iframe) can pick it up with
   a "message" listener. Document CONTENT is never included.
═══════════════════════════════════════════════════════ */
const API_SOURCE = 'sugarcane-editor';

function apiIso(n) { return n ? new Date(n).toISOString() : null; }
function apiBase(rec, inBin) {
  return {
    docId: rec.docId || null,
    title: rec.title || 'Untitled Document',
    status: inBin ? 'bin' : (_recPinned.has(rec.id) ? 'pinned' : 'normal'),
    pinned: !inBin && _recPinned.has(rec.id),
    inBin: !!inBin,
    created: apiIso(rec.created || rec.modified), modified: apiIso(rec.modified), lastOpened: apiIso(rec.lastOpened),
    createdMs: rec.created || rec.modified || null, modifiedMs: rec.modified || null, lastOpenedMs: rec.lastOpened || null,
    sizeBytes: rec.size || (rec.data ? rec.data.length : 0),
    deletedAt: inBin ? apiIso(rec.deletedAt) : null,
  };
}
function apiDetails(rec, inBin) {
  const o = apiBase(rec, inBin);
  let data = {}; try { data = JSON.parse(rec.data); } catch (e) {}
  const pages = Array.isArray(data.pages) ? data.pages : [];
  let words = 0, chars = 0;
  pages.forEach(h => { const d = document.createElement('div'); d.innerHTML = h; const t = d.textContent.trim(); chars += t.length; if (t) words += t.split(/\s+/).filter(Boolean).length; });
  const st = data.settings || {}, num = v => (v == null || v === '') ? null : parseFloat(v);
  o.location = 'device';
  o.pages = pages.length || 1; o.words = words; o.characters = chars;
  o.margins = { unit: 'cm', top: num(st.marginTop), bottom: num(st.marginBottom), left: num(st.marginLeft), right: num(st.marginRight) };
  o.allowMarginOverride = st.allowMarginOverride !== false;
  return o;
}

async function apiRun(cmd, ref) {
  const db = await openDB();
  const all = async name => (await _scStoreGetAll(db, name));
  if (cmd === 'listdoc') {
    const docs = (await all(STORE)).map(r => apiBase(r, false)).concat((await all(BIN_STORE)).map(r => apiBase(r, true)));
    docs.sort((a, b) => (b.modifiedMs || 0) - (a.modifiedMs || 0));
    return { source: API_SOURCE, command: 'listdoc', ok: true, count: docs.length, documents: docs };
  }
  if (!ref) return { source: API_SOURCE, command: 'fetchdoc', ok: false, error: 'missing_docid', message: 'No Document ID was given. Use #fetchdoc(docid).' };
  const found = await scFindDoc(ref);
  if (!found) return { source: API_SOURCE, command: 'fetchdoc', ok: false, docId: ref, error: 'not_found', message: 'No document with that ID exists on this device.' };
  return { source: API_SOURCE, command: 'fetchdoc', ok: true, document: apiDetails(found.rec, found.inBin) };
}

async function checkApiHash() {
  let h = location.hash; try { h = decodeURIComponent(h); } catch (e) {}
  let cmd = null, ref = '', m;
  if (/^#listdoc\s*$/i.test(h)) cmd = 'listdoc';
  else if ((m = /^#fetchdoc\(\s*([^()]*?)\s*\)\s*$/i.exec(h))) { cmd = 'fetchdoc'; ref = m[1]; }
  else return false;

  mngApplyTheme();
  mngPrepPage();
  history.replaceState(null, '', location.pathname);
  let result;
  try { result = await apiRun(cmd, ref); }
  catch (e) { result = { source: API_SOURCE, command: cmd, ok: false, error: 'internal_error', message: String((e && e.message) || e) }; }

  const text = JSON.stringify(result, null, 2);
  window.SC_API_RESULT = result;
  document.title = 'Sugarcane API \u00b7 ' + cmd;
  mngEl('apiOut').textContent = text;
  mngEl('apiCopy').onclick = () => scCopy(text).then(ok => { const b = mngEl('apiCopy'); b.textContent = ok ? '\u2713 Copied' : 'Copy failed'; setTimeout(() => b.textContent = 'Copy JSON', 1600); });
  mngEl('apiScreen').classList.add('visible');
  try { if (window.opener && window.opener !== window) window.opener.postMessage(result, '*'); } catch (e) {}
  try { if (window.parent && window.parent !== window) window.parent.postMessage(result, '*'); } catch (e) {}
  return true;
}
