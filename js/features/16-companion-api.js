
/* ═══════════════════════════════════════════════════════
   COMPANION MESSAGE API (inbound)  - used by the Oryn Companion add-on
   Contract (parent -> app): { source:"oryn-companion", id, command, ...args }
   Reply (app -> sender):    { source:"sugarcane-editor", id, command, ok, ... }
   Commands: ping | newdoc{title,html} | insert{html} | open{docId,mode} | getdownload{docId,format}
   SECURITY: only when framed; only from window.parent; only from a moz-extension:// origin
   (and, once one extension origin has talked to us, only that origin). Never window.opener.
   Replies go to the exact sender origin. All HTML is allowlist-sanitised.
═══════════════════════════════════════════════════════ */
(function () {
  'use strict';
  if (window.parent === window) return;
  const IN = 'oryn-companion', OUT = 'sugarcane-editor';
  let pinnedOrigin = null;

  /* ---- sanitiser (allowlist; builds a new tree, never assigns input to innerHTML) ---- */
  const KEEP = new Set('p br div span h1 h2 h3 h4 h5 h6 ul ol li a strong b em i u s sub sup blockquote pre code table thead tbody tfoot tr th td img hr figure figcaption'.split(' '));
  const DROP = new Set('script style iframe frame frameset object embed applet link meta base form input textarea select button option noscript template svg math audio video canvas head title'.split(' '));
  const ATTR = { a: ['href', 'title'], img: ['src', 'alt', 'title'], td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan'] };
  function okUrl(tag, attr, v) {
    v = String(v).trim();
    if (tag === 'a') return /^(https:|mailto:)/i.test(v);
    if (tag === 'img') return /^(https:\/\/|data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$)/i.test(v);
    return true;
  }
  function build(src, out, st) {
    for (const n of Array.from(src.childNodes)) {
      if (n.nodeType === 3) { out.appendChild(document.createTextNode(n.nodeValue)); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.localName.toLowerCase();
      if (DROP.has(tag)) continue;
      if (!KEEP.has(tag)) { build(n, out, st); continue; }
      if (++st.n > 20000) return;
      const el = document.createElement(tag);
      for (const a of (ATTR[tag] || [])) if (n.hasAttribute(a) && okUrl(tag, a, n.getAttribute(a))) el.setAttribute(a, n.getAttribute(a).trim());
      if (tag === 'img' && !el.hasAttribute('src')) continue;          // image with a rejected source: drop it
      if (tag === 'a' && el.hasAttribute('href')) el.setAttribute('rel', 'noopener noreferrer');
      build(n, el, st); out.appendChild(el);
    }
  }
  function clean(html) {
    const parsed = new DOMParser().parseFromString(String(html || ''), 'text/html');
    const wrap = document.createElement('div'); build(parsed.body, wrap, { n: 0 });
    return wrap;
  }

  /* ---- helpers ---- */
  const FMT = { scd: 'exportscd', txt: 'exporttxt', md: 'exportmd', docx: 'exportdocx', png: 'exportpng', webp: 'exportwebp',
    pdfscanned: 'exportpdfscanned', pdfstructured: 'exportpdfstructured', pdfnative: 'exportpdfnative' };
  const DOC_ID = /^[abcdefghjkmnpqrstuvwxyz23456789]{8}$/;
  const editorOpen = () => { const c = document.getElementById('editorContainer'); return !c || getComputedStyle(c).display !== 'none'; };

  /* ---- download capture: while active, blob downloads are returned to the caller instead of saved ---- */
  let capture = null;
  function grab(a) {
    if (!capture || !a || !a.download || !/^blob:/.test(a.href || '')) return false;
    const name = a.download, c = capture;
    fetch(a.href).then(r => r.blob()).then(async blob => {
      const buf = new Uint8Array(await blob.arrayBuffer()); let bin = '';
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      c.resolve({ name, mime: blob.type || 'application/octet-stream', base64: btoa(bin) });
    }).catch(c.reject);
    return true;
  }
  const _click = HTMLAnchorElement.prototype.click, _dispatch = EventTarget.prototype.dispatchEvent;
  HTMLAnchorElement.prototype.click = function () { if (grab(this)) return; return _click.apply(this, arguments); };
  EventTarget.prototype.dispatchEvent = function (ev) {
    if (capture && this instanceof HTMLAnchorElement && ev && ev.type === 'click' && grab(this)) return true;
    return _dispatch.apply(this, arguments);
  };

  async function getDownload(docId, format) {
    if (!DOC_ID.test(String(docId)) || !FMT[format]) throw new Error('bad_args');
    const found = await scFindDoc(docId);
    if (!found || found.inBin) throw new Error('not_found');
    const cmd = FMT[format];
    const got = new Promise((resolve, reject) => { capture = { resolve, reject }; setTimeout(() => reject(new Error('no_download_captured')), 85000); });
    try {
      mngRun(cmd, MNG_CMDS[cmd], found.rec, false).catch(e => capture && capture.reject(e));
      return await got;
    } finally { capture = null; }
  }

  async function openDocId() { try { return typeof _currentDocId !== 'undefined' && _currentDocId ? await scEnsureDocId(_currentDocId) : null; } catch (e) { return null; } }

  const handlers = {
    async ping() { return { app: 'sugarcane-editor', build: APP_BUILD, docId: await openDocId() }; },
    async newdoc(m) {
      const body = clean(m.html); if (!body.firstChild) throw new Error('empty');
      const data = { title: String(m.title || 'Clip').slice(0, 120), pages: [body.innerHTML], headers: [''], footers: [''],
        settings: { margin: '2', marginTop: '2', marginBottom: '2', marginLeft: '2', marginRight: '2', allowMarginOverride: true },
        meta: { lastLoaded: APP_BUILD, pageCount: 1 } };
      const rec = await impSave(data, 'Clip');
      await mngOpenInEditor(rec.id, 'editing');
      return { docId: rec.docId };
    },
    async insert(m) {
      if (!editorOpen()) throw new Error('no_open_document');
      if (document.body.classList.contains('viewing-mode')) throw new Error('document_is_read_only');
      const wrap = clean(m.html); if (!wrap.firstChild) throw new Error('empty');
      const sel = window.getSelection(); let pc = null;
      if (sel && sel.rangeCount) { const n = sel.getRangeAt(0).startContainer, el = n.nodeType === 1 ? n : n.parentElement; pc = el && el.closest ? el.closest('#editorArea .page-content') : null; }
      if (pc) insertAtCursor(wrap);
      else { const all = document.querySelectorAll('#editorArea .page-content'); pc = all[all.length - 1]; if (!pc) throw new Error('no_page'); pc.appendChild(wrap); }
      pc.dispatchEvent(new Event('input', { bubbles: true }));
      return { where: sel && sel.rangeCount && pc ? 'cursor-or-end' : 'end' };
    },
    async open(m) {
      const found = await scFindDoc(m.docId);
      if (!found) throw new Error('not_found');
      if (found.inBin) throw new Error('in_recycle_bin');
      await mngOpenInEditor(found.rec.id, m.mode === 'viewing' ? 'viewing' : 'editing');
      return { docId: found.rec.docId };
    },
    async getdownload(m) { const r = await getDownload(m.docId, m.format); return r; },
  };

  window.addEventListener('message', async ev => {
    if (ev.source !== window.parent) return;
    if (typeof ev.origin !== 'string' || ev.origin.indexOf('moz-extension://') !== 0) return;
    const m = ev.data;
    if (!m || typeof m !== 'object' || m.source !== IN || typeof m.id !== 'string' || m.id.length > 64 || typeof m.command !== 'string') return;
    if (pinnedOrigin && pinnedOrigin !== ev.origin) return;
    pinnedOrigin = ev.origin;
    const reply = o => { try { ev.source.postMessage(Object.assign({ source: OUT, id: m.id, command: m.command }, o), ev.origin); } catch (e) {} };
    if (!Object.prototype.hasOwnProperty.call(handlers, m.command)) return reply({ ok: false, error: 'unknown_command' });
    try { reply(Object.assign({ ok: true }, await handlers[m.command](m))); }
    catch (e) { reply({ ok: false, error: String((e && e.message) || e).slice(0, 200) }); }
  });
})();
