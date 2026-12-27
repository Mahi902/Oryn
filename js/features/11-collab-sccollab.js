
window.SCCollab = (function(){
  let Y = null, doc = null, yPages = null, yOrder = null;
  let peer = null, isHost = false, roomCode = null;
  let hostConn = null;
  const peerConns = new Map();          // host: deviceId -> DataConnection
  const peers = new Map();              // presence, live: deviceId -> {id,name,color,pfpUrl,cursor?,role,online}
  const bindings = new Map();
  let applyingRemote = false;
  let connected = false;
  let awaitingApproval = false;
  let receivedInitialSync = false;
  let bannerDismissed = false;

  /* ───────── identity ───────── */
  function loadOrCreateDeviceId(){
    // sessionStorage, not localStorage: localStorage is shared across
    // every tab of the same origin, so testing collab with two tabs of
    // the SAME browser — the most natural way to try this out solo —
    // would hand both "participants" the identical id. That collision
    // silently filters the joiner out of the host's participant list
    // (matches the host's own id) and makes each tab treat the other's
    // cursor as its own (skipped as "self"). sessionStorage is scoped
    // per tab, so each tab gets its own identity, while still
    // surviving a reload within that same tab.
    try {
      let id = sessionStorage.getItem('scDeviceId');
      if (!id){ id = 'd' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); sessionStorage.setItem('scDeviceId', id); }
      return id;
    } catch(e){ return 'd' + Math.random().toString(36).slice(2, 10); }
  }
  const myDeviceId = loadOrCreateDeviceId();
  const PALETTE = ['#e53935','#8e24aa','#3949ab','#039be5','#00897b','#7cb342','#f4511e','#6d4c41','#546e7a','#d81b60'];
  function storedGuestName(){ try { return localStorage.getItem('scGuestName') || ''; } catch(e){ return ''; } }
  function storedGuestColor(){ try { return localStorage.getItem('scGuestColor') || ''; } catch(e){ return ''; } }
  let myColor = storedGuestColor() || PALETTE[Math.floor(Math.random() * PALETTE.length)];
  function currentIdentity(){
    let r;
    if (typeof _googleUser !== 'undefined' && _googleUser && _googleUser.name){
      r = {name: _googleUser.name, pfpUrl: _googleUser.picture || null, color: myColor, source:'google'};
    } else {
      r = {name: storedGuestName() || ('Guest' + myDeviceId.slice(1,4)), pfpUrl: null, color: myColor, source:'guest'};
    }
    return (window.SCCtl && SCCtl.ident) ? SCCtl.ident(r) : r;
  }
  let guestNameDebounce = null;
  function setGuestName(name){
    if (window.SCCtl && SCCtl.idLocked && SCCtl.idLocked('name')) return;
    try { localStorage.setItem('scGuestName', name); } catch(e){}
    clearTimeout(guestNameDebounce);
    guestNameDebounce = setTimeout(() => { if (connected) broadcastPresence(); }, 500);
  }
  function setGuestColor(hex){
    if (window.SCCtl && SCCtl.idLocked && SCCtl.idLocked('color')) return;
    myColor = hex;
    try { localStorage.setItem('scGuestColor', myColor); } catch(e){}
    if (connected) broadcastPresence();
    renderDropdown();
    if (typeof window._collabLandingOnIdentityChange === 'function') window._collabLandingOnIdentityChange();
  }

  /* ───────── base64 <-> Uint8Array ───────── */
  function u8ToB64(u8){ let s=''; for (let i=0;i<u8.length;i++) s+=String.fromCharCode(u8[i]); return btoa(s); }
  function b64ToU8(b64){ const s=atob(b64); const u=new Uint8Array(s.length); for(let i=0;i<s.length;i++) u[i]=s.charCodeAt(i); return u; }

  /* ───────── Yjs setup ───────── */
  let yRoles, yPagePerms, yDownloadPerms, yMuted, yChatDisabled, yChatSettings, yChat, yGlobal, yFonts, yMeta, yPageNum, yCmarg;
  async function ensureYjs(){
    if (Y) return Y;
    Y = await import('../../vendor/yjs.mjs');
    doc = new Y.Doc();
    yPages = doc.getMap('pages');
    yOrder = doc.getArray('pageOrder');
    yRoles = doc.getMap('roles');
    yPagePerms = doc.getMap('pagePerms');
    yDownloadPerms = doc.getMap('downloadPerms');
    yMuted = doc.getMap('muted');
    yChatDisabled = doc.getMap('chatDisabled');
    yChatSettings = doc.getMap('chatSettings');
    yChat = doc.getArray('chat');
    doc.on('update', (update, origin) => { if (origin === 'remote') return; broadcastUpdate(update); });
    yRoles.observe(() => { if (!applyingRemote) { applyRoleEnforcement(); renderConfigParticipants(); } });
    yPagePerms.observe(() => { if (!applyingRemote) { applyPagePermissionEnforcement(); renderConfigParticipants(); } });
    yDownloadPerms.observe(() => { if (!applyingRemote) { renderConfigParticipants(); updateActionButtonStates(); } });
    yMuted.observe(() => { if (!applyingRemote) { renderConfigParticipants(); refreshChatWidgetState(); } });
    yChatDisabled.observe(() => {
      if (applyingRemote) return;
      if (iAmChatDisabled() && poppedOut){
        poppedOut = false;
        if (chatFloatEl) chatFloatEl.style.display = 'none';
      }
      if (document.body.classList.contains('sc-collab-view-locked')){
        const row = document.getElementById('scViewLockRow');
        if (row) row.remove();
        applyCollabViewLock(true);
      }
      renderChatLog(); renderConfigParticipants(); refreshChatWidgetState(); renderDropdown();
    });
    yChatSettings.observe(() => { if (!applyingRemote) renderChatLog(); });
    yChat.observe(() => { if (!applyingRemote) { renderChatLog(); checkForNewMentions(); } });
    return Y;
  }

  /* ═════════════════════════════════════════════════════════════════
     DOM <-> Yjs binding — unit-tested in an earlier pass, unchanged.
  ═════════════════════════════════════════════════════════════════ */
  const SVG_NS = 'http://www.w3.org/2000/svg', HTML_NS = 'http://www.w3.org/1999/xhtml';
  // only elements and text nodes are synced (comments etc. would crash tagName lookups)
  function syncKids(parent){ return Array.from(parent.childNodes).filter(n => n.nodeType === 1 || n.nodeType === 3); }
  function childNs(el){ return el.localName === 'foreignObject' ? HTML_NS : (el.namespaceURI || HTML_NS); }
  function domNodeToYType(node, nodeMap){
    if (node.nodeType === 3){
      const yt = new Y.XmlText();
      yt.insert(0, node.textContent);
      nodeMap.set(node, yt); nodeMap.set(yt, node);
      return yt;
    }
    const el = node;
    const yEl = new Y.XmlElement(el.namespaceURI === SVG_NS ? el.nodeName : el.tagName.toLowerCase());
    for (const a of Array.from(el.attributes || [])) yEl.setAttribute(a.name, a.value);
    const kids = [];
    syncKids(el).forEach(c => kids.push(domNodeToYType(c, nodeMap)));
    if (kids.length) yEl.insert(0, kids);
    nodeMap.set(el, yEl); nodeMap.set(yEl, el);
    return yEl;
  }
  function seedFragmentFromDom(el, yFrag, nodeMap){
    const kids = [];
    syncKids(el).forEach(c => kids.push(domNodeToYType(c, nodeMap)));
    if (kids.length) yFrag.insert(0, kids);
  }
  function yTypeToDomNode(yType, nodeMap, ns){
    ns = ns || HTML_NS;
    if (yType instanceof Y.XmlText){
      const t = document.createTextNode(yType.toString());
      nodeMap.set(yType, t); nodeMap.set(t, yType);
      return t;
    }
    if (yType.nodeName === 'svg') ns = SVG_NS;
    const el = ns === SVG_NS ? document.createElementNS(SVG_NS, yType.nodeName) : document.createElement(yType.nodeName);
    const attrs = yType.getAttributes();
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    const kidNs = childNs(el);
    yType.toArray().forEach(c => el.appendChild(yTypeToDomNode(c, nodeMap, kidNs)));
    nodeMap.set(yType, el); nodeMap.set(el, yType);
    return el;
  }
  function patchYText(yt, oldT, newT){
    let s = 0; const mx = Math.min(oldT.length, newT.length);
    while (s < mx && oldT[s] === newT[s]) s++;
    let eo = oldT.length, en = newT.length;
    while (eo > s && en > s && oldT[eo-1] === newT[en-1]) { eo--; en--; }
    if (eo > s) yt.delete(s, eo - s);
    if (en > s) yt.insert(s, newT.slice(s, en));
  }
  function syncAttributes(domEl, yEl){
    const yAttrs = yEl.getAttributes();
    const names = domEl.getAttributeNames ? domEl.getAttributeNames() : [];
    for (const n of names){ const v = domEl.getAttribute(n); if (yAttrs[n] !== v) yEl.setAttribute(n, v); }
    for (const n in yAttrs){ if (!domEl.hasAttribute(n)) yEl.removeAttribute(n); }
  }
  function diffChildren(domParent, yParent, nodeMap){
    const domKids = syncKids(domParent);
    const currentY = yParent.toArray();
    const currentSet = new Set(currentY);
    const liveY = [];
    for (const dn of domKids){
      let yt = nodeMap.get(dn);
      if (!yt){ yt = domNodeToYType(dn, nodeMap); }
      else if (dn.nodeType === 3){
        const nt = dn.textContent, ot = yt.toString();
        if (nt !== ot) patchYText(yt, ot, nt);
      } else if (currentSet.has(yt)) {
        syncAttributes(dn, yt);
        diffChildren(dn, yt, nodeMap);
      }
      liveY.push(yt);
    }
    patchArrayMinimal(yParent, currentY, liveY, nodeMap, domKids);
  }
  function patchArrayMinimal(yParent, currentY, liveY, nodeMap, domKids){
    const n = currentY.length, m = liveY.length;
    const dp = Array.from({length:n+1}, () => new Array(m+1).fill(0));
    for (let i=n-1;i>=0;i--) for (let j=m-1;j>=0;j--)
      dp[i][j] = currentY[i]===liveY[j] ? dp[i+1][j+1]+1 : Math.max(dp[i+1][j], dp[i][j+1]);
    let i=0, j=0, pos=0;
    while (i<n || j<m){
      if (i<n && j<m && currentY[i]===liveY[j]) { i++; j++; pos++; continue; }
      if (i<n && (j>=m || dp[i+1][j] >= dp[i][j+1])) { yParent.delete(pos,1); i++; continue; }
      let ins = liveY[j];
      if (ins.doc) { const dn = domKids[j]; ins = domNodeToYType(dn, nodeMap); }
      yParent.insert(pos, [ins]);
      pos++; j++;
    }
  }
  function pushDomToYjs(el, yFrag, nodeMap){
    if (applyingRemote) return;
    doc.transact(() => diffChildren(el, yFrag, nodeMap), 'local');
  }
  function reconcileDomFromY(domParent, yParent, nodeMap){
    const yKids = yParent.toArray();
    const wanted = [];
    for (const yt of yKids){
      let dn = nodeMap.get(yt);
      if (!dn){ dn = yTypeToDomNode(yt, nodeMap, childNs(domParent)); }
      else if (yt instanceof Y.XmlText){ const s = yt.toString(); if (dn.textContent !== s) dn.textContent = s; }
      else {
        const attrs = yt.getAttributes();
        for (const k in attrs) if (dn.getAttribute(k) !== attrs[k]) dn.setAttribute(k, attrs[k]);
        Array.from(dn.attributes || []).forEach(a => { if (!(a.name in attrs)) dn.removeAttribute(a.name); });
        reconcileDomFromY(dn, yt, nodeMap);
      }
      wanted.push(dn);
    }
    syncKids(domParent).forEach(dn => { if (!wanted.includes(dn)) dn.remove(); });
    wanted.forEach((dn, idx) => { const cur = syncKids(domParent)[idx]; if (cur !== dn) domParent.insertBefore(dn, cur || null); });
  }
  function saveCaretRel(el, nodeMap){
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.startContainer) || range.startContainer.nodeType !== 3) return null;
    const yt = nodeMap.get(range.startContainer);
    if (!yt) return null;
    try { return Y.createRelativePositionFromTypeIndex(yt, range.startOffset); } catch(e){ return null; }
  }
  function restoreCaretRel(rel, nodeMap){
    if (!rel) return;
    try {
      const abs = Y.createAbsolutePositionFromRelativePosition(rel, doc);
      if (!abs) return;
      const dn = nodeMap.get(abs.type);
      if (!dn || dn.nodeType !== 3) return;
      const sel = window.getSelection();
      const range = document.createRange();
      const off = Math.min(abs.index, dn.textContent.length);
      range.setStart(dn, off); range.collapse(true);
      sel.removeAllRanges(); sel.addRange(range);
    } catch(e){}
  }
  function applyYjsToDom(el, yFrag, nodeMap){
    applyingRemote = true;
    try {
      const rel = saveCaretRel(el, nodeMap);
      reconcileDomFromY(el, yFrag, nodeMap);
      restoreCaretRel(rel, nodeMap);
    } finally { applyingRemote = false; }
  }
  function bindEditable(el, yFrag){
    if (bindings.has(el)) return;
    const nodeMap = new Map();
    if (yFrag.length === 0 && syncKids(el).length){
      doc.transact(() => seedFragmentFromDom(el, yFrag, nodeMap), 'local');
    } else {
      applyingRemote = true;
      try { reconcileDomFromY(el, yFrag, nodeMap); } finally { applyingRemote = false; }
    }
    const obs = new MutationObserver(() => {
      if (applyingRemote) return;
      clearTimeout(el.__scCollabTimer);
      el.__scCollabTimer = setTimeout(() => pushDomToYjs(el, yFrag, nodeMap), 120);
    });
    obs.observe(el, {childList:true, subtree:true, characterData:true, attributes:true});
    yFrag.observeDeep(() => { if (!applyingRemote) applyYjsToDom(el, yFrag, nodeMap); });
    bindings.set(el, {yFrag, nodeMap, observer:obs});
  }
  function unbindEditable(el){
    const b = bindings.get(el);
    if (!b) return;
    b.observer.disconnect();
    bindings.delete(el);
  }

  /* ═════════════════════════════════════════════════════════════════
     Page discovery/binding, global style, fonts, title, page numbering,
     locked images — carried over unchanged from the previous update.
  ═════════════════════════════════════════════════════════════════ */
  function pageEntry(uid){
    let entry = yPages.get(uid);
    if (!entry){
      entry = new Y.Map();
      entry.set('content', new Y.XmlFragment());
      entry.set('header', new Y.XmlFragment());
      entry.set('footer', new Y.XmlFragment());
      doc.transact(() => {
        yPages.set(uid, entry);
        if (!yOrder.toArray().includes(uid)) yOrder.push([uid]);
      }, 'local');
    }
    return entry;
  }
  function uidFromOuter(outerEl){ return outerEl.id.replace(/^pageOuter/, ''); }
  function bindPageOuter(outerEl){
    const uid = uidFromOuter(outerEl);
    if (!uid) return;
    const entry = pageEntry(uid);
    const content = outerEl.querySelector('.page-content');
    const header  = outerEl.querySelector('.page-header-area');
    const footer  = outerEl.querySelector('.page-footer-area');
    if (content) bindEditable(content, entry.get('content'));
    if (header)  bindEditable(header,  entry.get('header'));
    if (footer)  bindEditable(footer,  entry.get('footer'));
    applyPagePermissionEnforcement();
  }
  function unbindPageOuter(outerEl){
    ['.page-content','.page-header-area','.page-footer-area'].forEach(sel => {
      const e = outerEl.querySelector(sel);
      if (e) unbindEditable(e);
    });
  }
  function scanExistingPages(){
    document.querySelectorAll('#editorArea .page-outer').forEach(bindPageOuter);
  }
  function buildMissingPagesFromDoc(){
    if (!yOrder) return;
    yOrder.toArray().forEach(uid => {
      if (!document.getElementById('pageOuter' + uid) && typeof _buildPageOuter === 'function'){
        const outer = _buildPageOuter(uid);
        const area = document.getElementById('editorArea');
        const btn = area.querySelector('.add-page-btn');
        btn ? area.insertBefore(outer, btn) : area.appendChild(outer);
        const pageEl = outer.querySelector('.page');
        if (pageEl && typeof certMintForPage === 'function') certMintForPage(pageEl);
        bindPageOuter(outer);
      }
    });
    if (typeof _refreshPageState === 'function') _refreshPageState();
  }
  function removeExtraPagesFromDoc(){
    if (!yOrder) return;
    const wanted = new Set(yOrder.toArray());
    const outers = [...document.querySelectorAll('#editorArea .page-outer')];
    const toRemove = outers.filter(o => { const uid = uidFromOuter(o); return uid && !wanted.has(uid); });
    if (!toRemove.length) return;
    if (toRemove.length >= outers.length) return;
    toRemove.forEach(outer => {
      unbindPageOuter(outer);
      const pageEl = outer.querySelector('.page');
      if (pageEl && typeof certRevokeForPage === 'function') certRevokeForPage(pageEl);
      outer.remove();
    });
    if (typeof _refreshPageState === 'function') _refreshPageState();
  }
  let pageObserver = null;
  function watchPageLifecycle(){
    if (pageObserver) return;
    pageObserver = new MutationObserver(muts => {
      for (const m of muts){
        m.addedNodes.forEach(n => {
          if (n.nodeType === 1 && n.classList && n.classList.contains('page-outer')) bindPageOuter(n);
        });
        m.removedNodes.forEach(n => {
          if (n.nodeType === 1 && n.classList && n.classList.contains('page-outer')){
            unbindPageOuter(n);
            const uid = uidFromOuter(n);
            if (uid && connected){
              doc.transact(() => {
                const idx = yOrder.toArray().indexOf(uid);
                if (idx >= 0) yOrder.delete(idx, 1);
                if (yPages.has(uid)) yPages.delete(uid);
              }, 'local');
            }
          }
        });
      }
    });
    pageObserver.observe(document.getElementById('editorArea'), {childList:true});
  }
  let globalStyleObserver = null;
  // `visibility` is a per-viewer concern (page restrictions) and must never
  // ride the shared document style. Stripped on the way out AND on the way
  // in, so a room whose doc already carries a poisoned value recovers.
  function sanitizeSharedStyle(v){
    if (typeof v !== 'string' || v.toLowerCase().indexOf('visibility') === -1) return v;
    return v.replace(/(^|;)\s*visibility\s*:[^;]*/gi, '$1')
            .replace(/;\s*;/g, ';')
            .replace(/^\s*;\s*|\s*;\s*$/g, '')
            .trim();
  }
  function currentRepresentativeStyles(){
    const pc = document.querySelector('#editorArea .page-content');
    const pg = document.querySelector('#editorArea .page');
    const wm = document.querySelector('#editorArea .watermark');
    return {
      pageContent: pc ? sanitizeSharedStyle(pc.getAttribute('style') || '') : '',
      page: pg ? sanitizeSharedStyle(pg.getAttribute('style') || '') : '',
      watermarkStyle: wm ? (wm.getAttribute('style') || '') : '',
      watermarkText: wm ? (wm.textContent || '') : '',
    };
  }
  function pushGlobalStyleIfChanged(){
    if (applyingRemote || !yGlobal) return;
    const cur = currentRepresentativeStyles();
    const changed = Object.keys(cur).some(k => yGlobal.get(k) !== cur[k]);
    if (!changed) return;
    doc.transact(() => { Object.keys(cur).forEach(k => yGlobal.set(k, cur[k])); }, 'local');
  }
  function applyGlobalStyleLocally(){
    if (!yGlobal) return;
    applyingRemote = true;
    try {
      const pcStyle = sanitizeSharedStyle(yGlobal.get('pageContent'));
      const pgStyle = sanitizeSharedStyle(yGlobal.get('page'));
      const wmStyle = yGlobal.get('watermarkStyle');
      const wmText  = yGlobal.get('watermarkText');
      if (pcStyle !== undefined) document.querySelectorAll('#editorArea .page-content').forEach(el => { if (el.getAttribute('style') !== pcStyle) el.setAttribute('style', pcStyle); });
      if (pgStyle !== undefined) document.querySelectorAll('#editorArea .page').forEach(el => { if (el.getAttribute('style') !== pgStyle) el.setAttribute('style', pgStyle); });
      document.querySelectorAll('#editorArea .watermark').forEach(el => {
        if (wmStyle !== undefined && el.getAttribute('style') !== wmStyle) el.setAttribute('style', wmStyle);
        if (wmText !== undefined && el.textContent !== wmText) el.textContent = wmText;
      });
    } finally { applyingRemote = false; }
  }
  function watchGlobalStyle(){
    if (globalStyleObserver) return;
    yGlobal = doc.getMap('globalStyle');
    yGlobal.observe(() => { if (!applyingRemote) applyGlobalStyleLocally(); });
    globalStyleObserver = new MutationObserver(() => {
      if (applyingRemote) return;
      clearTimeout(watchGlobalStyle._t);
      watchGlobalStyle._t = setTimeout(pushGlobalStyleIfChanged, 150);
    });
    globalStyleObserver.observe(document.getElementById('editorArea'), {
      attributes: true, attributeFilter: ['style'], characterData: true, childList: true, subtree: true,
    });
    if (![...yGlobal.keys()].length) pushGlobalStyleIfChanged();
    else applyGlobalStyleLocally();
  }
  let fontPollTimer = null;
  function pushLocalCustomFonts(){
    if (!yFonts || typeof S === 'undefined' || !S.fonts) return;
    const toAdd = {};
    Object.keys(S.fonts).forEach(name => { if (yFonts.get(name) === undefined) toAdd[name] = S.fonts[name]; });
    if (Object.keys(toAdd).length) doc.transact(() => { Object.entries(toAdd).forEach(([n,d]) => yFonts.set(n,d)); }, 'local');
  }
  function applyRemoteFont(name, dataUrl){
    if (typeof S === 'undefined') return;
    if (!S.fonts) S.fonts = {};
    if (S.fonts[name]) return;
    S.fonts[name] = dataUrl;
    try { const face = new FontFace(name, `url(${dataUrl})`); face.load().then(loaded => document.fonts.add(loaded)).catch(() => {}); } catch(e){}
  }
  function watchCustomFonts(){
    if (yFonts) return;
    yFonts = doc.getMap('customFonts');
    yFonts.forEach((dataUrl, name) => applyRemoteFont(name, dataUrl));
    yFonts.observe(() => { if (!applyingRemote) yFonts.forEach((dataUrl, name) => applyRemoteFont(name, dataUrl)); });
    SCHooks.onFontLoaded = () => setTimeout(pushLocalCustomFonts, 300);
    pushLocalCustomFonts();
    clearInterval(fontPollTimer);
    fontPollTimer = setInterval(pushLocalCustomFonts, 8000);
  }
  function watchDocTitle(){
    if (yMeta) return;
    yMeta = doc.getMap('meta');
    const input = document.getElementById('docTitle');
    if (!input) return;
    const push = () => { if (applyingRemote) return; if (yMeta.get('title') !== input.value) doc.transact(() => yMeta.set('title', input.value), 'local'); };
    input.addEventListener('input', push);
    yMeta.observe(() => {
      if (applyingRemote) return;
      const v = yMeta.get('title');
      if (v !== undefined && input.value !== v) {
        applyingRemote = true; input.value = v; applyingRemote = false;
        if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
        if (typeof syncTitleToRecents === 'function') syncTitleToRecents();
      }
    });
    if (yMeta.get('title') === undefined) push();
    else { input.value = yMeta.get('title'); }
  }
  function pnVal(id){ const e = document.getElementById(id); return e ? e.value : ''; }
  function pushPageNumberingState(){
    if (!yPageNum || typeof PN === 'undefined') return;
    const state = {
      enabled: !!PN.enabled, position: PN.position || 'top-center', formats: JSON.stringify([...(PN.formats || [])]),
      pages: pnVal('pnPages'), start: pnVal('pnStart'), size: pnVal('pnSize'), color: pnVal('pnColor'), highlight: pnVal('pnHighlight'),
    };
    const changed = Object.keys(state).some(k => yPageNum.get(k) !== state[k]);
    if (!changed) return;
    doc.transact(() => Object.entries(state).forEach(([k,v]) => yPageNum.set(k,v)), 'local');
  }
  function applyRemotePageNumbering(){
    if (!yPageNum || typeof PN === 'undefined' || typeof renderPageNumbers !== 'function') return;
    applyingRemote = true;
    try {
      if (yPageNum.get('enabled') !== undefined) PN.enabled = yPageNum.get('enabled');
      if (yPageNum.get('position') !== undefined) PN.position = yPageNum.get('position');
      if (yPageNum.get('formats') !== undefined){ try { PN.formats = new Set(JSON.parse(yPageNum.get('formats'))); } catch(e){} }
      ['pages','start','size','color','highlight'].forEach(k => {
        const el = document.getElementById('pn' + k.charAt(0).toUpperCase() + k.slice(1));
        const v = yPageNum.get(k);
        if (el && v !== undefined && el.value !== v) el.value = v;
      });
      renderPageNumbers();
    } finally { applyingRemote = false; }
  }
  function watchPageNumbering(){
    if (yPageNum || typeof renderPageNumbers !== 'function') return;
    yPageNum = doc.getMap('pageNumbering');
    SCHooks.onPageNumbers = () => { if (!applyingRemote) pushPageNumberingState(); };
    yPageNum.observe(() => { if (!applyingRemote) applyRemotePageNumbering(); });
    if (![...yPageNum.keys()].length) pushPageNumberingState();
    else applyRemotePageNumbering();
  }
  function resyncLockedImgsFromDom(){
    if (typeof S === 'undefined' || !S.lockedImgs) return;
    document.querySelectorAll('#editorArea img.img-locked').forEach(img => S.lockedImgs.add(img));
  }
  function pushCustomMarginsState(){
    if (!yCmarg || typeof CMARG === 'undefined') return;
    const state = {
      enabled: !!CMARG.enabled,
      active: JSON.stringify(CMARG.active || []),
      custom: JSON.stringify(CMARG.custom || []),
    };
    const changed = Object.keys(state).some(k => yCmarg.get(k) !== state[k]);
    if (!changed) return;
    doc.transact(() => Object.entries(state).forEach(([k,v]) => yCmarg.set(k,v)), 'local');
  }
  function applyRemoteCustomMargins(){
    if (!yCmarg || typeof CMARG === 'undefined') return;
    applyingRemote = true;
    try {
      if (yCmarg.get('enabled') !== undefined) CMARG.enabled = yCmarg.get('enabled');
      if (yCmarg.get('active') !== undefined){ try { CMARG.active = JSON.parse(yCmarg.get('active')); } catch(e){} }
      if (yCmarg.get('custom') !== undefined){ try { CMARG.custom = JSON.parse(yCmarg.get('custom')); } catch(e){} }
      const chk = document.getElementById('customMarginsEnabled');
      if (chk && chk.checked !== CMARG.enabled) chk.checked = CMARG.enabled;
      const sec = document.getElementById('customMarginsSection');
      if (sec) sec.classList.toggle('active', CMARG.enabled);
      if (CMARG.enabled && !CMARG._libraryLoaded) loadCmargLibrary();
      if (typeof renderCmargActiveList === 'function') renderCmargActiveList();
      if (typeof applyPageMarginDesigns === 'function') applyPageMarginDesigns();
    } finally { applyingRemote = false; }
  }
  let cmargPollTimer = null;
  function watchCustomMargins(){
    if (yCmarg || typeof CMARG === 'undefined') return;
    yCmarg = doc.getMap('cmarg');
    yCmarg.observe(() => { if (!applyingRemote) applyRemoteCustomMargins(); });
    if (![...yCmarg.keys()].length) pushCustomMarginsState();
    else applyRemoteCustomMargins();
    // CMARG has no central setter to wrap (library selections mutate the
    // object directly), so poll for local changes like custom fonts do.
    clearInterval(cmargPollTimer);
    cmargPollTimer = setInterval(() => { if (!applyingRemote) pushCustomMarginsState(); }, 2000);
  }

  /* ═════════════════════════════════════════════════════════════════
     Moderation state helpers (roles / page permissions / downloads /
     mute / chat-disable / cooldown) — plain Yjs Maps, last-write-wins.
  ═════════════════════════════════════════════════════════════════ */
  function myRole(){
    if (isHost) return 'edit';
    return (yRoles && yRoles.get(myDeviceId)) || 'edit';
  }
  function defaultPagePerm(){ return {mode:'all', pages:[], canAdd:true, canDelete:true}; }
  function pagePermFor(deviceId){
    if (deviceId === hostDeviceId()) return defaultPagePerm();
    if (!yPagePerms) return defaultPagePerm();
    try { const raw = yPagePerms.get(deviceId); return raw ? JSON.parse(raw) : defaultPagePerm(); }
    catch(e){ return defaultPagePerm(); }
  }
  function myPagePerm(){ return isHost ? defaultPagePerm() : pagePermFor(myDeviceId); }
  function setPagePerm(deviceId, perm){
    if (!yPagePerms) return;
    doc.transact(() => yPagePerms.set(deviceId, JSON.stringify(perm)), 'local');
  }
  function myDownloadAllowed(){
    if (isHost) return true;
    return !!(yDownloadPerms && yDownloadPerms.get(myDeviceId));
  }
  let _hostDeviceId = null;
  function hostDeviceId(){ return _hostDeviceId; }

  function applyRoleEnforcement(){
    const view = connected && myRole() === 'view';
    if (typeof setEditorMode === 'function'){
      // Use the app's own native viewing mode (locks contenteditable,
      // collapses toolbar/sidebar, shows the viewing FAB) instead of a
      // parallel CSS lock — it's already the real, polished mechanism
      // for this exact state.
      if (view && (typeof VW === 'undefined' || VW.mode !== 'viewing')) setEditorMode('viewing');
      else if (!view && typeof VW !== 'undefined' && VW.mode === 'viewing' && VW.__scForced) setEditorMode('editing');
    } else {
      document.body.classList.toggle('sc-view-only', view);
    }
    applyCollabViewLock(view);
    if (view && typeof VW !== 'undefined') VW.__scForced = true;
    if (!view && typeof VW !== 'undefined') VW.__scForced = false;
  }
  // Since native viewing mode collapses the whole sidebar (hiding the
  // Collaborate dropdown along with it), a collab-locked participant
  // needs their "Leave" and "Chat" options somewhere still reachable —
  // that's the viewing FAB panel, which stays visible in viewing mode.
  // We also strip its normal Editing/Viewing toggle so they can't
  // switch themselves back to edit mode; only the host controls that.
  function applyCollabViewLock(locked){
    const panel = document.getElementById('viewingPanel');
    if (!panel) return;
    const modeRow = panel.querySelector('.vp-mode-row');
    if (locked){
      document.body.classList.add('sc-collab-view-locked');
      if (!document.getElementById('scViewLockRow') && modeRow){
        const row = document.createElement('div');
        row.id = 'scViewLockRow';
        row.className = 'vp-mode-row';
        row.innerHTML = `<button class="vp-btn sc-leave" onclick="SCCollab.leaveSession()"><span class="material-symbols-outlined">logout</span>Leave</button>` +
          (iAmChatDisabled() ? '' : `<button class="vp-btn" onclick="SCCollab.popChat()"><span class="material-symbols-outlined">chat</span>Chat</button>`);
        modeRow.style.display = 'none';
        modeRow.insertAdjacentElement('afterend', row);
      }
    } else {
      document.body.classList.remove('sc-collab-view-locked');
      const row = document.getElementById('scViewLockRow');
      if (row) row.remove();
      if (modeRow) modeRow.style.display = '';
    }
  }
  function applyPagePermissionEnforcement(){
    if (!connected) return;
    const perm = myPagePerm();
    document.querySelectorAll('#editorArea .page-outer').forEach(outer => {
      const uid = uidFromOuter(outer);
      const allowed = perm.mode === 'all' || (perm.pages || []).includes(uid);
      const pageEl = outer.querySelector('.page');
      if (!pageEl) return;
      let overlay = pageEl.querySelector('.sc-page-restricted-overlay');
      // A CLASS on .page-outer, never an inline style on .page-content.
      // .page-content's inline style attribute is what watchGlobalStyle()
      // samples and broadcasts as the whole document's style, so hiding a
      // page that way used to blank every page for every participant.
      if (!allowed){
        outer.classList.add('sc-page-restricted');
        if (!overlay){
          overlay = document.createElement('div');
          overlay.className = 'sc-page-restricted-overlay';
          overlay.textContent = "You don't have access to view this page.";
          pageEl.appendChild(overlay);
        }
      } else {
        outer.classList.remove('sc-page-restricted');
        if (overlay) overlay.remove();
      }
      // Self-heal a document already poisoned by the old behaviour: clear
      // the stray inline visibility so the next style sample pushes a
      // clean value out to everyone.
      const content = pageEl.querySelector('.page-content');
      if (content && content.style.visibility) content.style.visibility = '';
    });
    updateActionButtonStates();
  }
  // Mirrors the toast-on-click gates in installActionGates() at the
  // visible-button level, so a disabled action LOOKS disabled instead
  // of silently rejecting the click after the fact.
  function findExportBtn(){
    return Array.from(document.querySelectorAll('.top-bar .action-btn')).find(b => (b.getAttribute('onclick')||'') === 'openExportModal()');
  }
  function updateActionButtonStates(){
    const addBtn = document.querySelector('#editorArea .add-page-btn');
    if (addBtn){
      const allowedAdd = !connected || isHost || myPagePerm().canAdd;
      addBtn.disabled = !allowedAdd;
      addBtn.title = allowedAdd ? '' : "You don't have permission to add pages";
    }
    const exportBtn = findExportBtn();
    if (exportBtn){
      const allowedExport = !connected || isHost || myDownloadAllowed();
      exportBtn.disabled = !allowedExport;
      exportBtn.title = allowedExport ? '' : 'Downloads are disabled by the host';
    }
    const importBtn = document.getElementById('importBtn');
    if (importBtn){
      importBtn.disabled = !!connected;
      importBtn.title = connected ? 'Import is disabled while collaborating' : 'Import .scd file';
    }
  }

  /* ─────────────────────────────────────────────────────────────────
     Gate add-page / delete-page / download / import / "new document"
     by wrapping the app's existing entry points. Host is never gated.
  ───────────────────────────────────────────────────────────────── */
  const gateRules = {};
  /* same answer as gate(), without the toast: for UI that should not offer a locked action */
  SCHooks.gateOk = function(name){ const r = gateRules[name]; return !r || !connected || !!r[0](); };
  SCHooks.gate = function(name){
    const r = gateRules[name];
    if (!r || !connected) return true;
    if (r[0]()) return true;
    if (r[1] && typeof showToast === 'function') showToast(r[1], 'error');
    return false;
  };
  let gatesInstalled = false;
  function installActionGates(){
    if (gatesInstalled) return;
    gatesInstalled = true;
    function guard(fnName, checkFn, deniedMsg){ gateRules[fnName] = [checkFn, deniedMsg]; }
    guard('addPageAfter',  () => isHost || myPagePerm().canAdd,    "You don't have permission to add pages");
    guard('addPageBefore', () => isHost || myPagePerm().canAdd,    "You don't have permission to add pages");
    guard('addNewPage',    () => isHost || myPagePerm().canAdd,    "You don't have permission to add pages");
    guard('_executeDeletePage',       () => isHost || myPagePerm().canDelete, "You don't have permission to delete pages");
    guard('deletePageManagerPage',    () => isHost || myPagePerm().canDelete, "You don't have permission to delete pages");
    guard('pgxAddPageAt',        () => isHost || myPagePerm().canAdd,    "You don't have permission to add pages");
    guard('pgxDeletePagesExec',  () => isHost || myPagePerm().canDelete, "You don't have permission to delete pages");
    guard('pgxMovePage',         () => false, "Reordering pages isn't available while collaborating");
    guard('openExportModal',      () => myDownloadAllowed(), 'Downloads are disabled by the host');
    guard('exportSCD',            () => myDownloadAllowed(), 'Downloads are disabled by the host');
    guard('exportSCDWithOpts',    () => myDownloadAllowed(), 'Downloads are disabled by the host');
    guard('exportUSCD',           () => myDownloadAllowed(), 'Downloads are disabled by the host');
    guard('exportImgWithOpts',    () => myDownloadAllowed(), 'Downloads are disabled by the host');
    guard('openImportModal',      () => false, 'Import is disabled while collaborating');
    guard('recCreateNew',                    () => false, "Can't start a new document while collaborating");
    guard('createDocFromPageManagerSelection', () => false, "Can't start a new document while collaborating");
    updateActionButtonStates();
  }

  /* ─────────────────────────────────────────────────────────────────
     Recents suppression for non-host participants, and clearing a
     participant's local editor on kick/ban/leave. Never touches the
     host's own copy — it's their real document.
  ───────────────────────────────────────────────────────────────── */
  let recentsGated = false;
  function installRecentsGate(){
    if (recentsGated) return;
    recentsGated = true;
    gateRules.saveLocal = [() => isHost, null];   // participants never write the host's document to their own Recents
  }
  function clearLocalEditorForParticipant(){
    if (typeof resetPages === 'function') resetPages();
    const t = document.getElementById('docTitle');
    if (t) t.value = 'Untitled Document';
  }

  /* ─────────────────────────────────────────────────────────────────
     Chat — Y.Array of JSON strings, capped, with mute/disable/cooldown.
  ───────────────────────────────────────────────────────────────── */
  let lastChatSentAt = 0;
  function chatCooldownMs(){ return (yChatSettings && yChatSettings.get('cooldownMs')) || 0; }
  function iAmMuted(){ return !isHost && !!(yMuted && yMuted.get(myDeviceId)); }
  function iAmChatDisabled(){ return !isHost && !!(yChatDisabled && yChatDisabled.get(myDeviceId)); }
  function sendChatMessage(text){
    text = (text || '').trim();
    if (!text || !yChat) return;
    if (window.SCCtl && SCCtl.chatOut){ text = SCCtl.chatOut(text); if (text == null || !String(text).trim()) return; }
    if (iAmChatDisabled()){ if (typeof showToast==='function') showToast('Chat is disabled for you', 'error'); return; }
    if (iAmMuted()){ if (typeof showToast==='function') showToast('You are muted', 'error'); return; }
    const cd = chatCooldownMs();
    const now = Date.now();
    if (cd && now - lastChatSentAt < cd){
      if (typeof showToast==='function') showToast('Wait a moment before sending another message', 'info');
      return;
    }
    lastChatSentAt = now;
    const id = currentIdentity();
    const msg = {id: myDeviceId + '_' + now, deviceId: myDeviceId, name: id.name, color: id.color, text: text.slice(0,500), ts: now};
    doc.transact(() => {
      yChat.push([JSON.stringify(msg)]);
      if (yChat.length > 300) yChat.delete(0, yChat.length - 300);
    }, 'local');
  }

  /* ═════════════════════════════════════════════════════════════════
     PeerJS transport — star topology (host relays). Handshake (join
     request / password / approval / ban) happens over plain messages
     BEFORE a joiner gets any Yjs state, since that gating has to
     happen before access, not after.
  ═════════════════════════════════════════════════════════════════ */
  const bannedDeviceIds = new Set();     // host-local, in-memory, cleared on new session
  const failedAttempts = new Map();      // host-local: deviceId -> count
  const pendingApprovals = new Map();    // host-local: deviceId -> {conn, name, color, pfpUrl}
  const closeReasons = new Map();        // host-local: deviceId -> 'left' (set just before an expected close, e.g. a voluntary leave)
  // allowAddons is OFF by default: an unverified .sca add-on is arbitrary
  // JS running inside the same page as the shared document, so a host has
  // to opt in before anyone carrying one can join.
  let hostSettings = {passwordEnabled:false, password:'', requireApproval:false, allowAddons:false};
  let admCollabCache = null;             // last state an admin (non-host) got back from the host
  function localAddonsState(){
    try {
      const A = window.SugarcaneAddons;
      if (!A || typeof A.enabled !== 'function' || !A.enabled()) return {active:false, count:0, names:[]};
      const on = ((typeof A.list === 'function' ? A.list() : []) || []).filter(a => a && a.enabled);
      const appliedCount = (A.applied && A.applied.length) || 0;
      return {
        active: on.length > 0 || appliedCount > 0,
        count: on.length || appliedCount,
        names: on.map(a => (a && a.name) || 'Untitled').slice(0, 6)
      };
    } catch(e){ return {active:false, count:0, names:[]}; }
  }

  function broadcastUpdate(update){
    const msg = {t:'y', d: u8ToB64(update)};
    if (isHost) peerConns.forEach(c => { if (c.open) c.send(msg); });
    else if (hostConn && hostConn.open) hostConn.send(msg);
  }
  /* The roster is owned by the host and mirrored verbatim by everyone
     else. Presence messages alone were never enough: a guest only ever
     learned about OTHER people, never inserted itself into `peers`, so
     every guest's list — and the "in a room with N others" banner derived
     from it — was one person short and disagreed with the host's. */
  function rosterSnapshot(){
    const list = [];
    peers.forEach((p, did) => list.push({
      id: did, name: p.name, color: p.color, pfpUrl: p.pfpUrl || null,
      addons: p.addons || null, role: did === _hostDeviceId ? 'edit' : myRoleFor(did)
    }));
    return list;
  }
  function broadcastRoster(){
    if (!isHost || !connected) return;
    const full = rosterSnapshot();
    peerConns.forEach((c, cid) => { if (c.open) c.send({t:'roster', list: full.filter(r => r.id === cid || !(window.SCCtl && SCCtl.hiddenFromOthers && SCCtl.hiddenFromOthers(r.id)))}); });
  }
  function applyRoster(list){
    const seen = new Set();
    (list || []).forEach(r => {
      if (!r || !r.id) return;
      seen.add(r.id);
      // spread over the existing entry so live cursor data survives
      peers.set(r.id, {...(peers.get(r.id) || {}), ...r, online:true});
    });
    peers.forEach((p, did) => { if (!seen.has(did)) peers.delete(did); });
    renderDropdown();
  }
  function broadcastPresence(){
    const id = currentIdentity();
    const d = {name:id.name, color:id.color, pfpUrl:id.pfpUrl, admin: !!(window.SCAdmin && SCAdmin.badgePublic())};
    if (window.SCCtl && SCCtl.hideCursor && SCCtl.hideCursor()) d.cursor = null;
    // Host AND guests keep themselves in `peers` — that's what makes the
    // roster identical on every screen.
    if (connected || isHost){
      peers.set(myDeviceId, {...peers.get(myDeviceId), ...d, id:myDeviceId, online:true, addons: localAddonsState()});
    }
    if (isHost){
      peerConns.forEach(c => { if (c.open) c.send({t:'presence', deviceId:myDeviceId, d}); });
      broadcastRoster();
    } else if (hostConn && hostConn.open){
      hostConn.send({t:'presence', deviceId:myDeviceId, d});
    }
    renderDropdown();
  }
  function handleMessage(fromDeviceId, msg){
    if (msg.t === 'y'){
      Y.applyUpdate(doc, b64ToU8(msg.d), 'remote');
      if (!receivedInitialSync){
        receivedInitialSync = true;
        watchPageLifecycle(); watchGlobalStyle(); watchCustomFonts(); watchDocTitle(); watchPageNumbering(); watchCustomMargins();
        scanExistingPages(); installActionGates(); installRecentsGate();
        lastSeenChatCount = yChat.length; // don't retro-notify for existing chat history
      }
      buildMissingPagesFromDoc();
      removeExtraPagesFromDoc();
      applyGlobalStyleLocally();
      resyncLockedImgsFromDom();
      applyRoleEnforcement();
      applyPagePermissionEnforcement();
      if (isHost) peerConns.forEach((c,id) => { if (id !== fromDeviceId && c.open) c.send(msg); });
    } else if (msg.t === 'presence'){
      if (msg.d && msg.d.removed){
        const info = peers.get(msg.deviceId);
        peers.delete(msg.deviceId);
        if (msg.deviceId !== myDeviceId) notifyPeerEvent(info ? info.name : msg.d.name, msg.d.reason === 'left' ? 'left' : 'disconnected');
      } else {
        const existing = peers.get(msg.deviceId) || {};
        const isNewJoin = !peers.has(msg.deviceId);
        const online = msg.d && msg.d.online !== undefined ? msg.d.online : true;
        peers.set(msg.deviceId, {...existing, ...msg.d, id: msg.deviceId, online});
        if (isNewJoin && msg.deviceId !== myDeviceId && !(msg.d && msg.d.initial)) notifyPeerEvent(msg.d && msg.d.name, 'joined');
      }
      renderDropdown(); renderConfigParticipants();
      if (isHost){
        if (!(window.SCCtl && SCCtl.hiddenFromOthers && SCCtl.hiddenFromOthers(msg.deviceId))) peerConns.forEach((c,id) => { if (id !== msg.deviceId && c.open) c.send(msg); });
        // Identity changes move the roster; cursor ticks don't, and they
        // arrive several times a second, so they must not trigger a resend.
        if (!(msg.d && msg.d.cursor)) broadcastRoster();
      }
    } else if (msg.t === 'roster'){
      if (!isHost) applyRoster(msg.list);
    } else if (msg.t === 'chat'){
      // chat itself travels through the Yjs yChat array (see sendChatMessage) —
      // this branch is unused but kept as a safe no-op in case of stray messages.
    } else if (msg.t === 'ctl-reply'){
      if (window.SCCtl && isHost) window.SCCtl.onReply(fromDeviceId, msg);
    } else if (msg.t === 'adm-relay'){
      if (isHost && msg.msg && (msg.msg.t === 'ctl-state' || msg.msg.t === 'ctl-cmd' || msg.msg.t === 'adm-collab') && window.SCAdmin){
        SCAdmin.checkEmail(msg.email).then(ok => {
          const back = r => { const bc = peerConns.get(fromDeviceId); if (bc && bc.open){ try { bc.send({t:'adm-deny', reason:r}); } catch(e){} } };
          if (!ok){ back('host-verify'); return; }
          if (msg.msg.t === 'adm-collab'){
            if (msg.msg.c !== 'state') admExec(msg.msg.c, msg.msg.p);
            const bc = peerConns.get(fromDeviceId);
            if (bc && bc.open){ try { bc.send({t:'adm-collab-state', s: admState()}); } catch(e){} }
            return;
          }
          if (msg.to === myDeviceId){ if (window.SCCtl) window.SCCtl.onMessage(msg.msg); }
          else { const c = peerConns.get(msg.to); if (c && c.open){ try { c.send(msg.msg); } catch(e){} } else back('offline'); }
        });
      }
    } else if (msg.t === 'adm-collab-state'){
      admCollabCache = msg.s || null;
      try { window.SCAdmin && SCAdmin.renderCollab(); } catch(e){}
    } else if (msg.t === 'adm-deny'){
      if (typeof showToast === 'function') showToast(msg.reason === 'offline' ? 'That user is no longer connected.' : 'Host could not verify your admin status.', 'error');
    } else if (msg.t === 'ctl-state' || msg.t === 'ctl-cmd'){
      if (window.SCCtl && !isHost) window.SCCtl.onMessage(msg);
    } else if (msg.t === 'kicked'){
      handleForcedDisconnect('You were removed from this session by the host.');
    } else if (msg.t === 'banned'){
      handleForcedDisconnect('You were banned from this session.');
    } else if (msg.t === 'session-ended'){
      handleForcedDisconnect('The host ended this session.');
    }
  }
  function handleForcedDisconnect(message){
    if (typeof showToast === 'function') showToast(message, 'error');
    clearLocalEditorForParticipant();
    teardownConnection();
    renderDropdown();
  }
  function teardownConnection(){
    try { if (hostConn) hostConn.close(); } catch(e){}
    try { peerConns.forEach(c => c.close()); } catch(e){}
    try { if (peer) peer.destroy(); } catch(e){}
    bindings.forEach((b,el) => unbindEditable(el));
    if (pageObserver) { pageObserver.disconnect(); pageObserver = null; }
    if (globalStyleObserver) { globalStyleObserver.disconnect(); globalStyleObserver = null; }
    clearInterval(fontPollTimer); fontPollTimer = null;
    document.body.classList.remove('sc-view-only');
    if (typeof VW !== 'undefined' && VW.__scForced && typeof setEditorMode === 'function'){
      VW.__scForced = false;
      setEditorMode('editing');
    }
    applyCollabViewLock(false);
    document.querySelectorAll('.sc-page-restricted-overlay').forEach(e => e.remove());
    document.querySelectorAll('#editorArea .page-content').forEach(e => e.style.visibility = '');
    peers.clear(); peerConns.clear(); pendingApprovals.clear(); bannedDeviceIds.clear(); failedAttempts.clear();
    connected = false; isHost = false; receivedInitialSync = false; awaitingApproval = false; bannerDismissed = false;
    Y = null; doc = null; yPages = null; yOrder = null; yGlobal = null; yFonts = null; yMeta = null; yPageNum = null; yCmarg = null;
    yRoles = null; yPagePerms = null; yDownloadPerms = null; yMuted = null; yChatDisabled = null; yChatSettings = null; yChat = null;
    _hostDeviceId = null;
    clearInterval(fontPollTimer); clearInterval(cmargPollTimer);
    document.querySelectorAll('.sc-remote-caret').forEach(e => e.remove());
    document.querySelectorAll('#editorArea .page-outer.sc-page-restricted').forEach(e => e.classList.remove('sc-page-restricted'));
    document.body.classList.remove('sc-collab-banner-on');
    resetConfigParticipantShell();
    updateConfigSectionVisibility();
    updateActionButtonStates();
    poppedOut = false;
    if (chatFloatEl) chatFloatEl.style.display = 'none';
  }
  function genCode(){
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';    let s = ''; for (let i=0;i<5;i++) s += chars[Math.floor(Math.random()*chars.length)];
    return s;
  }

  async function loadYjsOrFail(){
    try { await ensureYjs(); return true; }
    catch(e){
      console.error('Collab: could not load Yjs', e);
      const m = "Couldn't load the collaboration engine. Check your connection and reload.";
      if (typeof showToast==='function') showToast(m, 'error');
      if (typeof window._collabLandingOnJoinError === 'function') window._collabLandingOnJoinError(m);
      else if (typeof window._collabLandingOnAwaitingCancelled === 'function') window._collabLandingOnAwaitingCancelled();
      return false;
    }
  }

  async function startSession(opts){
    if (!(await loadYjsOrFail())) return;
    roomCode = genCode();
    hostSettings = {
      passwordEnabled: !!(opts && opts.passwordEnabled),
      password: (opts && opts.password) || '',
      requireApproval: !!(opts && opts.requireApproval),
      allowAddons: !!(opts && opts.allowAddons),
    };
    peer = new Peer('sc-' + roomCode + '-host', {debug:0});
    // The broker link drops when the tab sleeps or the network blips; without
    // reconnecting, nobody new can find the room even though the host is fine.
    peer.on('disconnected', () => { try { if (peer && !peer.destroyed) peer.reconnect(); } catch(e){} });
    peer.on('open', () => {
      // Capture whatever document is already loaded into the shared doc
      // FIRST, then flip to "session active" — a host who starts collab
      // on top of an existing document shouldn't have a moment where the
      // room is joinable but the content isn't captured yet.
      isHost = true; _hostDeviceId = myDeviceId; receivedInitialSync = true;
      const id = currentIdentity();
      peers.set(myDeviceId, {id:myDeviceId, name:id.name, color:id.color, pfpUrl:id.pfpUrl, online:true, role:'edit'});
      watchPageLifecycle(); watchGlobalStyle(); watchCustomFonts(); watchDocTitle(); watchPageNumbering(); watchCustomMargins();
      scanExistingPages();
      installActionGates();
      connected = true;
      updateConfigSectionVisibility();
      updateActionButtonStates();
      renderDropdown(); renderConfigSecurity(); renderConfigParticipants();
      if (typeof window._collabLandingOnConnected === 'function') window._collabLandingOnConnected({isHost:true, roomCode});
    });
    peer.on('connection', conn => {
      let joinerDeviceId = null;
      conn.on('data', data => {
        if (data.t === 'join-request'){
          joinerDeviceId = data.deviceId;
          if (bannedDeviceIds.has(joinerDeviceId)){ conn.send({t:'join-denied', reason:'banned'}); return; }
          // Checked before the password so the joiner is told the thing
          // they can actually act on. It reveals nothing about the code.
          if (!hostSettings.allowAddons && data.addons && data.addons.active){
            conn.send({t:'join-denied', reason:'addons'});
            return;
          }
          if (hostSettings.passwordEnabled){
            // fail-closed: if passwordEnabled is somehow true with no
            // password set, reject everyone rather than silently
            // admitting them — a blank password should never equal "no
            // password required"
            if (!hostSettings.password || data.password !== hostSettings.password){
              const n = (failedAttempts.get(joinerDeviceId) || 0) + 1;
              failedAttempts.set(joinerDeviceId, n);
              if (n >= 5){ bannedDeviceIds.add(joinerDeviceId); conn.send({t:'join-denied', reason:'banned'}); }
              else conn.send({t:'join-denied', reason:'bad-password', attemptsLeft: 5 - n});
              return;
            }
          }
          const info = {conn, deviceId:joinerDeviceId, name:data.name, color:data.color, pfpUrl:data.pfpUrl, addons: data.addons || null};
          if (hostSettings.requireApproval){
            pendingApprovals.set(joinerDeviceId, info);
            conn.send({t:'join-pending'});
            renderConfigApprovals();
          } else {
            admitJoiner(info);
          }
          return;
        }
        if (data.t === 'leaving'){ if (joinerDeviceId) closeReasons.set(joinerDeviceId, 'left'); return; }
        if (!joinerDeviceId || peerConns.get(joinerDeviceId) !== conn) return; // not admitted yet (or a stale/foreign connection)
        handleMessage(joinerDeviceId, data);
      });
      conn.on('close', () => {
        if (joinerDeviceId && peerConns.get(joinerDeviceId) === conn){
          const info = peers.get(joinerDeviceId);
          const reason = closeReasons.get(joinerDeviceId) || 'disconnected';
          closeReasons.delete(joinerDeviceId);
          peerConns.delete(joinerDeviceId);
          peers.delete(joinerDeviceId);
          peerConns.forEach(c => { if (c.open) c.send({t:'presence', deviceId:joinerDeviceId, d:{removed:true, reason}}); });
          broadcastRoster();
          notifyPeerEvent(info ? info.name : null, reason);
          renderDropdown(); renderConfigParticipants();
        }
        const pend = pendingApprovals.get(joinerDeviceId);
        if (pend && pend.conn === conn) pendingApprovals.delete(joinerDeviceId);
        if (!peerConns.has(joinerDeviceId)) closeReasons.delete(joinerDeviceId);
        renderConfigApprovals();
      });
    });
    peer.on('error', err => {
      if (err.type === 'unavailable-id' && !connected && (opts && (opts._retries||0) < 5)){
        try { peer.destroy(); } catch(e){}
        return startSession(Object.assign({}, opts, {_retries:(opts._retries||0)+1}));
      }
      if (typeof showToast==='function') showToast('Collab error: ' + err.type, 'error');
    });
  }
  function admitJoiner(info){
    // same device rejoining (refresh / reconnect): retire the old connection
    // first, and unmap it so its late 'close' event can't evict the new one
    const oldConn = peerConns.get(info.deviceId);
    if (oldConn && oldConn !== info.conn){ peerConns.delete(info.deviceId); try { oldConn.close(); } catch(e){} }
    peerConns.set(info.deviceId, info.conn);
    peers.set(info.deviceId, {id:info.deviceId, name:info.name, color:info.color, pfpUrl:info.pfpUrl, online:true, role: myRoleFor(info.deviceId), addons: info.addons || null});
    info.conn.send({t:'join-approved', yUpdate: u8ToB64(Y.encodeStateAsUpdate(doc)), hostDeviceId: myDeviceId});
    // Order matters: tell the people already here about the newcomer FIRST
    // (that's what raises their "X joined" toast, which needs the newcomer
    // to still be absent from their roster), and only then push the new
    // snapshot to everybody including the newcomer.
    peerConns.forEach((c,id) => { if (id !== info.deviceId && c.open) c.send({t:'presence', deviceId:info.deviceId, d:{name:info.name, color:info.color, pfpUrl:info.pfpUrl}}); });
    broadcastRoster();
    notifyPeerEvent(info.name, 'joined');
    renderDropdown(); renderConfigParticipants();
    try { if (window.SCCtl) setTimeout(() => window.SCCtl.pushState(info.deviceId), 400); } catch(e){}
  }
  function myRoleFor(deviceId){ return (yRoles && yRoles.get(deviceId)) || 'edit'; }
  function approveJoinRequest(deviceId){
    const info = pendingApprovals.get(deviceId);
    if (!info) return;
    pendingApprovals.delete(deviceId);
    admitJoiner(info);
    renderConfigApprovals();
  }
  function denyJoinRequest(deviceId){
    const info = pendingApprovals.get(deviceId);
    if (!info) return;
    pendingApprovals.delete(deviceId);
    try { info.conn.send({t:'join-rejected'}); info.conn.close(); } catch(e){}
    renderConfigApprovals();
  }
  /* ---- Admin Collab Options: host-side state + executor ---- */
  function admState(){
    const pend = []; pendingApprovals.forEach((info, id) => pend.push({id, name: info.name}));
    const people = [];
    peers.forEach((p, id) => { if (id !== myDeviceId && id !== _hostDeviceId) people.push({id, name: p.name || 'Guest', admin: !!p.admin}); });
    people.sort((a, b) => a.name.localeCompare(b.name));
    return {pending: pend, people, st: {pw: !!hostSettings.passwordEnabled, code: hostSettings.password || '', appr: !!hostSettings.requireApproval, addons: !!hostSettings.allowAddons, cd: Math.round(chatCooldownMs()/1000)}};
  }
  function admExec(c, p){
    p = p || {};
    switch (c){
      case 'kick': if (p.id && p.id !== myDeviceId) kickUser(p.id); break;
      case 'ban': if (p.id && p.id !== myDeviceId) banUser(p.id); break;
      case 'approve': approveJoinRequest(p.id); break;
      case 'deny': denyJoinRequest(p.id); break;
      case 'pwOn': hostSettings.passwordEnabled = !!p.v; if (p.v && !hostSettings.password) hostSettings.password = String(1000 + Math.floor(Math.random()*9000)); break;
      case 'pwVal': hostSettings.password = String(p.v || '').replace(/\D/g, '').slice(0, 4); break;
      case 'appr': hostSettings.requireApproval = !!p.v; break;
      case 'addons': hostSettings.allowAddons = !!p.v; break;
      case 'cd': { const secs = Math.max(0, parseInt(p.v, 10) || 0); if (yChatSettings) doc.transact(() => yChatSettings.set('cooldownMs', secs*1000), 'local'); break; }
    }
    try { renderConfigSecurity(); renderConfigApprovals(); renderConfigParticipants(); } catch(e){}
  }
  function kickUser(deviceId){
    const c = peerConns.get(deviceId);
    if (!c) return;
    const info = peers.get(deviceId);
    try { c.send({t:'kicked'}); } catch(e){}
    setTimeout(() => { try { c.close(); } catch(e){} }, 150);
    peerConns.delete(deviceId); peers.delete(deviceId);
    if (info){
      peerConns.forEach(cc => { if (cc.open) cc.send({t:'presence', deviceId, d:{removed:true, reason:'disconnected'}}); });
      notifyPeerEvent(info.name, 'disconnected');
    }
    broadcastRoster();
    renderConfigParticipants(); renderDropdown();
  }
  function banUser(deviceId){
    bannedDeviceIds.add(deviceId);
    const c = peerConns.get(deviceId);
    const info = peers.get(deviceId);
    if (c){ try { c.send({t:'banned'}); } catch(e){} setTimeout(() => { try { c.close(); } catch(e){} }, 150); }
    peerConns.delete(deviceId); peers.delete(deviceId);
    if (info){
      peerConns.forEach(cc => { if (cc.open) cc.send({t:'presence', deviceId, d:{removed:true, reason:'disconnected'}}); });
      notifyPeerEvent(info.name, 'disconnected');
    }
    broadcastRoster();
    renderConfigParticipants(); renderDropdown();
  }

  async function joinSession(code, password){
    if (!(await loadYjsOrFail())) return;
    roomCode = code.trim().toUpperCase();
    peer = new Peer(undefined, {debug:0});
    peer.on('open', () => {
      hostConn = peer.connect('sc-' + roomCode + '-host', {reliable:true});
      const _openTimer = setTimeout(() => {
        if (hostConn && !hostConn.open && !connected){
          const m = "Couldn't reach the room. Check the code and your connection, then try again.";
          try { hostConn.close(); peer.destroy(); } catch(e){}
          if (typeof showToast==='function') showToast(m, 'error');
          if (typeof window._collabLandingOnJoinError === 'function') window._collabLandingOnJoinError(m);
          else if (typeof window._collabLandingOnAwaitingCancelled === 'function') window._collabLandingOnAwaitingCancelled();
        }
      }, 20000);
      hostConn.on('open', () => {
        clearTimeout(_openTimer);
        const id = currentIdentity();
        hostConn.send({t:'join-request', deviceId:myDeviceId, name:id.name, color:id.color, pfpUrl:id.pfpUrl, password: password || '', addons: localAddonsState()});
      });
      hostConn.on('data', data => {
        if (data.t === 'join-denied'){
          if (data.reason === 'addons'){
            const m = "This room doesn't allow add-ons. Turn add-ons off in Library → Add-ons, reload Sugarcane, then join again.";
            showToast && showToast(m, 'error');
            try { hostConn.close(); peer.destroy(); } catch(e){}
            awaitingApproval = false; renderDropdown();
            if (typeof window._collabLandingOnJoinError === 'function') window._collabLandingOnJoinError(m);
            else if (typeof window._collabLandingOnAwaitingCancelled === 'function') window._collabLandingOnAwaitingCancelled();
            return;
          }
          if (data.reason === 'banned') showToast && showToast('You are banned from this room', 'error');
          else showToast && showToast(`Wrong code — ${data.attemptsLeft} ${data.attemptsLeft===1?'try':'tries'} left`, 'error');
          try { hostConn.close(); peer.destroy(); } catch(e){}
          awaitingApproval = false; renderDropdown();
          if (typeof window._collabLandingOnAwaitingCancelled === 'function') window._collabLandingOnAwaitingCancelled();
          return;
        }
        if (data.t === 'join-pending'){
          awaitingApproval = true; renderDropdown();
          if (typeof window._collabLandingOnAwaitingApproval === 'function') window._collabLandingOnAwaitingApproval();
          return;
        }
        if (data.t === 'join-rejected'){
          showToast && showToast('The host declined your request to join', 'error');
          awaitingApproval = false;
          try { hostConn.close(); peer.destroy(); } catch(e){}
          renderDropdown();
          if (typeof window._collabLandingOnAwaitingCancelled === 'function') window._collabLandingOnAwaitingCancelled();
          return;
        }
        if (data.t === 'join-approved'){
          awaitingApproval = false; connected = true; _hostDeviceId = data.hostDeviceId;
          handleMessage('host', {t:'y', d:data.yUpdate});
          broadcastPresence();
          renderDropdown();
          if (typeof window._collabLandingOnConnected === 'function') window._collabLandingOnConnected({isHost:false, roomCode});
          return;
        }
        handleMessage('host', data);
      });
      hostConn.on('close', () => {
        if (connected) handleForcedDisconnect('Disconnected from the collab session.');
        else {
          awaitingApproval = false; renderDropdown();
          if (typeof window._collabLandingOnAwaitingCancelled === 'function') window._collabLandingOnAwaitingCancelled();
        }
      });
    });
    peer.on('error', err => {
      if (typeof window._collabLandingOnAwaitingCancelled === 'function') window._collabLandingOnAwaitingCancelled();
      if (typeof showToast!=='function') return;
      if (err.type === 'peer-unavailable') showToast('Room not found — check the code', 'error');
      else showToast('Collab error: ' + err.type, 'error');
    });
  }
  function leaveSession(){
    if (isHost){
      peerConns.forEach(c => { try { c.send({t:'session-ended'}); } catch(e){} });
      teardownConnection();
      renderDropdown();
    } else if (hostConn && hostConn.open) {
      try { hostConn.send({t:'leaving'}); } catch(e){}
      clearLocalEditorForParticipant();
      // small delay so the 'leaving' message has time to flush over the
      // data channel before we close it — otherwise the host has no way
      // to tell this apart from a dropped connection
      setTimeout(() => { teardownConnection(); renderDropdown(); }, 120);
    } else {
      clearLocalEditorForParticipant();
      teardownConnection();
      renderDropdown();
    }
  }

  /* ─────────────────────────────────────────────────────────────────
     Live cursor presence (per-user "markers" toggle is a local
     preference — each person can turn off SEEING others' cursors).
  ───────────────────────────────────────────────────────────────── */
  function markersEnabled(){ try { return localStorage.getItem('scShowMarkers') !== '0'; } catch(e){ return true; } }
  function setMarkersEnabled(on){ try { localStorage.setItem('scShowMarkers', on ? '1':'0'); } catch(e){} document.querySelectorAll('.sc-remote-caret').forEach(e=>e.remove()); }
  function mentionNotifsEnabled(){ try { return localStorage.getItem('scMentionNotifs') !== '0'; } catch(e){ return true; } }
  function setMentionNotifsEnabled(on){ try { localStorage.setItem('scMentionNotifs', on ? '1':'0'); } catch(e){} }
  function joinLeaveNotifsEnabled(){ try { return localStorage.getItem('scJoinLeaveNotifs') !== '0'; } catch(e){ return true; } }
  function setJoinLeaveNotifsEnabled(on){ try { localStorage.setItem('scJoinLeaveNotifs', on ? '1':'0'); } catch(e){} }
  function notifyPeerEvent(name, kind){
    if (window.SCCtl && SCCtl.joinSilenced && SCCtl.joinSilenced(name)) return;
    if (!joinLeaveNotifsEnabled() || typeof showToast !== 'function') return;
    const label = name || 'Someone';
    if (kind === 'joined') showToast(`${label} joined`, 'info');
    else if (kind === 'left') showToast(`${label} left`, 'info');
    else showToast(`${label} disconnected`, 'info');
  }
  function updateCollabBanner(){
    const banner = document.getElementById('collabBanner');
    if (!banner) return;
    wireBannerSwipe();
    if (!connected || bannerDismissed){
      banner.classList.remove('visible');
      document.body.classList.remove('sc-collab-banner-on');
      return;
    }
    // peers now contains everyone including yourself on every client, so
    // this is the same number the roster shows, minus you.
    const others = Math.max(0, peers.size - 1);
    const textEl = document.getElementById('collabBannerText');
    if (textEl) textEl.textContent = `In a room with ${others} other${others === 1 ? '' : 's'}`;
    banner.classList.add('visible');
    document.body.classList.add('sc-collab-banner-on');
    requestAnimationFrame(() => {
      document.documentElement.style.setProperty('--sc-banner-h', (banner.offsetHeight || 32) + 'px');
    });
  }
  /* Swipe the strip off in either direction. The close button keeps its
     own hit area (and is excluded from the drag) so tapping it still
     works, but the swipe is the forgiving path on touch. */
  function wireBannerSwipe(){
    const banner = document.getElementById('collabBanner');
    if (!banner || banner.__scSwipeWired) return;
    banner.__scSwipeWired = true;
    let dragging = false, decided = false, horizontal = false, startX = 0, startY = 0, dx = 0;
    function clearVisualState(){
      banner.classList.remove('sc-swiping', 'sc-swipe-out');
      banner.style.transform = '';
      banner.style.opacity = '';
      dragging = false; decided = false; horizontal = false; dx = 0;
    }
    banner.addEventListener('pointerdown', e => {
      if (e.target.closest && e.target.closest('#collabBannerClose')) return;
      dragging = true; decided = false; horizontal = false;
      startX = e.clientX; startY = e.clientY; dx = 0;
      banner.classList.add('sc-swiping');
    });
    banner.addEventListener('pointermove', e => {
      if (!dragging) return;
      dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!decided){
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        decided = true;
        horizontal = Math.abs(dx) > Math.abs(dy);
        if (horizontal){ try { banner.setPointerCapture(e.pointerId); } catch(err){} }
      }
      if (!horizontal) return;
      banner.style.transform = `translateX(${dx}px)`;
      banner.style.opacity = String(Math.max(0.15, 1 - Math.abs(dx) / 240));
    });
    function finishSwipe(e){
      if (!dragging) return;
      try { banner.releasePointerCapture(e.pointerId); } catch(err){}
      if (horizontal && Math.abs(dx) > 70){
        const dir = dx > 0 ? 1 : -1;
        banner.classList.remove('sc-swiping');
        banner.classList.add('sc-swipe-out');
        banner.style.transform = `translateX(${dir * (window.innerWidth || 800)}px)`;
        banner.style.opacity = '0';
        dragging = false;
        setTimeout(() => { clearVisualState(); bannerDismissed = true; updateCollabBanner(); }, 210);
        return;
      }
      // transition must be on the element BEFORE the transform is
      // reset, or the snap-back jumps instead of animating
      banner.style.transition = 'transform .18s ease,opacity .18s ease';
      banner.classList.remove('sc-swiping');
      banner.style.transform = ''; banner.style.opacity = '';
      setTimeout(() => { banner.style.transition = ''; }, 220);
      dragging = false; decided = false; horizontal = false; dx = 0;
    }
    banner.addEventListener('pointerup', finishSwipe);
    banner.addEventListener('pointercancel', finishSwipe);
  }
  /* ─────────────────────────────────────────────────────────────────
     @mentions: detected against known display names, checked only on
     NEWLY arrived chat messages (lastSeenChatCount) so joining a room
     with existing history never floods you with retroactive pings.
  ───────────────────────────────────────────────────────────────── */
  let lastSeenChatCount = 0;
  function messageMentionsMe(text){
    if (!text) return false;
    const myName = currentIdentity().name || '';
    if (!myName.trim()) return false;
    const t = text.toLowerCase();
    const full = '@' + myName.toLowerCase();
    const first = '@' + myName.toLowerCase().split(/\s+/)[0];
    return t.includes(full) || t.includes(first);
  }
  function checkForNewMentions(){
    if (!yChat) return;
    const arr = yChat.toArray();
    const newOnes = arr.slice(lastSeenChatCount);
    lastSeenChatCount = arr.length;
    if (!newOnes.length || !mentionNotifsEnabled()) return;
    if (window.SCCtl && SCCtl.chatNotifBlocked && SCCtl.chatNotifBlocked()) return;
    newOnes.forEach(s => {
      let m; try { m = JSON.parse(s); } catch(e){ return; }
      if (!m || m.deviceId === myDeviceId) return;
      if (messageMentionsMe(m.text) && typeof showToast === 'function'){
        showToast(`${m.name || 'Someone'} mentioned you in chat`, 'info');
      }
    });
  }
  function highlightMentions(escapedText){
    // operates on already-HTML-escaped text — only wraps existing
    // characters, never introduces new unescaped markup
    return escapedText.replace(/(^|[\s(])@(\w+)/g, (m, pre, name) => `${pre}<span class="sc-mention">@${name}</span>`);
  }
  let cursorTimer = null;
  document.addEventListener('selectionchange', () => {
    if (!connected) return;
    clearTimeout(cursorTimer);
    cursorTimer = setTimeout(broadcastLocalCursor, 200);
  });
  function broadcastLocalCursor(){
    if (window.SCCtl && SCCtl.hideCursor && SCCtl.hideCursor()) return;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (range.startContainer.nodeType !== 3) return;
    const parentEl = range.startContainer.parentElement;
    const editableEl = parentEl && parentEl.closest ? parentEl.closest('.page-content,.page-header-area,.page-footer-area') : null;
    if (!editableEl) return;
    const b = bindings.get(editableEl);
    if (!b) return;
    const yt = b.nodeMap.get(range.startContainer);
    if (!yt) return;
    let rel;
    try { rel = Y.createRelativePositionFromTypeIndex(yt, range.startOffset); } catch(e){ return; }
    const encoded = u8ToB64(Y.encodeRelativePosition(rel));
    const id = currentIdentity();
    const d = {name:id.name, color:id.color, pfpUrl:id.pfpUrl, cursor:encoded};
    if (isHost){ peers.set(myDeviceId, {...peers.get(myDeviceId), ...d, id:myDeviceId}); peerConns.forEach(c => { if (c.open) c.send({t:'presence', deviceId:myDeviceId, d}); }); }
    else if (hostConn && hostConn.open){ hostConn.send({t:'presence', deviceId:myDeviceId, d}); }
  }
  function renderRemoteCursors(){
    if (!connected || !markersEnabled()) { document.querySelectorAll('.sc-remote-caret').forEach(e=>e.remove()); return; }
    document.querySelectorAll('.sc-remote-caret').forEach(e => e.remove());
    peers.forEach(p => {
      if (!p.cursor || p.id === myDeviceId) return;
      try {
        const rel = Y.decodeRelativePosition(b64ToU8(p.cursor));
        const abs = Y.createAbsolutePositionFromRelativePosition(rel, doc);
        if (!abs) return;
        let dn = null;
        bindings.forEach(b => { if (!dn) dn = b.nodeMap.get(abs.type); });
        if (!dn || dn.nodeType !== 3 || !dn.isConnected) return;
        const off = Math.min(abs.index, dn.textContent.length);
        const range = document.createRange();
        // A fully collapsed range's getBoundingClientRect() is flaky
        // across browsers (notably WebKit) — sometimes reports an
        // all-zero rect at a valid position. Extending the range by one
        // character (in whichever direction is available) gives a real,
        // reliably-measured box; using its left edge as the caret x
        // keeps the same visual position a collapsed range would want.
        const extendForward = off < dn.textContent.length;
        if (extendForward) { range.setStart(dn, off); range.setEnd(dn, off + 1); }
        else { range.setStart(dn, Math.max(0, off - 1)); range.setEnd(dn, off); }
        const rect = range.getBoundingClientRect();
        if (!rect || (!rect.width && !rect.height && !rect.top)) return;
        const caretX = extendForward ? rect.left : rect.right;
        const flag = document.createElement('div');
        flag.className = 'sc-remote-caret';
        flag.style.cssText = `position:fixed;left:${caretX}px;top:${rect.top}px;width:2px;height:${rect.height||18}px;background:${p.color};z-index:9999;pointer-events:none;`;
        const label = document.createElement('div');
        label.textContent = p.name || 'Guest';
        label.style.cssText = `position:absolute;top:-18px;left:0;background:${p.color};color:#fff;font-size:10px;padding:1px 4px;border-radius:3px;white-space:nowrap;font-family:sans-serif;`;
        flag.appendChild(label);
        document.body.appendChild(flag);
      } catch(e){}
    });
  }
  setInterval(renderRemoteCursors, 250);
  setInterval(() => { if (isHost && connected && peerConns.size) broadcastRoster(); }, 10000);

  /* ═════════════════════════════════════════════════════════════════
     UI — "Collaborate" dropdown (everyone) and Configuration sidebar
     (host only).
  ═════════════════════════════════════════════════════════════════ */
  function esc(s){ return (s||'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function pfpHtml(person, size){
    size = size || 26;
    if (person && person.pfpUrl) return `<div class="sc-avatar" style="width:${size}px;height:${size}px"><img src="${esc(person.pfpUrl)}" referrerpolicy="no-referrer"/></div>`;
    const initial = ((person && person.name) || '?').slice(0,1).toUpperCase();
    const color = (person && person.color) || '#999';
    return `<div class="sc-avatar" style="width:${size}px;height:${size}px;background:${color}">${initial}</div>`;
  }
  function miniToggle(id, checked, onchange){
    return `<label class="toggle-switch"><input type="checkbox" id="${id||''}" ${checked?'checked':''} onchange="${onchange}"/><span class="toggle-slider"></span></label>`;
  }
  function toggleDropdown(){
    const open = document.getElementById('collabDropdown').classList.toggle('open');
    document.getElementById('collabChevron').classList.toggle('open', open);
    if (open) renderDropdown();
  }
  function toggleConfigDropdown(){
    const open = document.getElementById('collabConfigDropdown').classList.toggle('open');
    document.getElementById('collabConfigChevron').classList.toggle('open', open);
    if (open){ renderConfigSecurity(); renderConfigApprovals(); renderConfigParticipants(); }
  }
  function updateConfigSectionVisibility(){
    const sec = document.getElementById('collabConfigSbSection');
    if (!sec) return;
    sec.style.display = isHost ? 'block' : 'none';
    if (isHost){
      // open it automatically the first time so the host doesn't have to
      // discover it — but don't fight a user who's since closed it
      if (!sec.__scAutoOpened){
        sec.__scAutoOpened = true;
        document.getElementById('collabConfigDropdown').classList.add('open');
        document.getElementById('collabConfigChevron').classList.add('open');
        renderConfigSecurity(); renderConfigApprovals(); renderConfigParticipants();
      }
    } else {
      sec.__scAutoOpened = false;
    }
  }
  function pagesForPermPicker(){
    return [...document.querySelectorAll('#editorArea .page')].map((p, i) => {
      const outer = p.closest('.page-outer');
      return {uid: outer ? uidFromOuter(outer) : null, label: 'Page ' + (i+1)};
    }).filter(p => p.uid);
  }

  function renderDropdown(){
    updateCollabBanner();
    const box = document.getElementById('collabDropdownInner');
    if (!box) return;
    const id = currentIdentity();
    let html = '';

    // identity row
    html += `<div class="sc-identity-row">${pfpHtml(id, 34)}<div style="flex:1;min-width:0;">`;
    if (id.source === 'google'){
      html += `<div style="font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ui-text);">${esc(id.name)}</div><div class="sc-identity-sub">Signed in with Google</div>`;
    } else {
      html += `<input type="text" class="sb-input" id="collabGuestNameInput" value="${esc(id.name)}" maxlength="24" placeholder="Your name" oninput="SCCollab._onGuestNameInput(this.value)"/><div class="sc-identity-sub">Guest — <button class="cc-swatch-btn cc-sm" id="collabColorSwatch_btn" title="Change color" style="vertical-align:middle;margin-left:2px;" onclick="openColorChooser('collabColorSwatch', this)"><span class="cc-swatch-fill" style="background:${myColor}"></span></button><input type="color" id="collabColorSwatch" value="${myColor}" style="display:none" onchange="SCCollab._onGuestColorChanged(this.value)"/></div>`;
    }
    html += `</div></div>`;

    if (awaitingApproval){
      html += `<div class="aw-row-sub" style="margin-bottom:10px;">Waiting for the host to approve your request…</div>
                <button class="sc-btn secondary" style="width:100%;" onclick="SCCollab.cancelJoin()">Cancel</button>`;
      box.innerHTML = html;
      return;
    }

    if (!connected){
      html += `
        <div class="aw-row">
          <div><div class="aw-row-label">Require 4-digit password</div></div>
          ${miniToggle('collabWantPassword', false, "document.getElementById('collabPasswordSetup').style.display=this.checked?'block':'none'")}
        </div>
        <div class="sc-field-row" id="collabPasswordSetup" style="display:none;">
          <input type="text" class="sb-input" id="collabPasswordSetupInput" placeholder="4-digit code" maxlength="4"/>
        </div>
        <div class="aw-row" style="margin-bottom:8px;">
          <div><div class="aw-row-label">Require approval to join</div></div>
          ${miniToggle('collabWantApproval', false, '')}
        </div>
        <button class="sc-btn" style="width:100%;margin-bottom:10px;" onclick="SCCollab._startClicked()">Start a session</button>
        <div class="sc-field-row">
          <input class="sb-input" id="collabJoinCode" placeholder="Room code" maxlength="5" style="text-transform:uppercase"/>
        </div>
        <div class="sc-field-row">
          <input class="sb-input" id="collabJoinPassword" placeholder="Password (if any)" maxlength="4"/>
          <button class="sc-btn secondary" onclick="SCCollab._joinClicked()">Join</button>
        </div>
      `;
      box.innerHTML = html;
      return;
    }

    // connected
    const perm = myPagePerm();
    if (myRole() === 'view') html += `<div class="sc-view-banner" style="display:flex;">You're in view-only mode.</div>`;
    if (perm.mode !== 'all') html += `<div class="sc-view-banner" style="display:flex;">The host has limited which pages you can view.</div>`;
    html += `<div class="sc-room-code">${roomCode}</div>`;
    html += `<button class="sc-btn secondary" style="width:100%;margin-bottom:10px;" onclick="SCCollab._copyCode()">Copy invite code</button>`;
    html += `<div class="aw-row-sub" style="margin-bottom:4px;">In this session (${peers.size})</div>`;
    html += `<div class="sc-peer-list">`;
    peers.forEach(p => {
      const tags = [];
      if (p.id === _hostDeviceId) tags.push('host');
      if (p.id === myDeviceId) tags.push('you');
      // Read the role out of the shared yRoles map rather than whatever
      // happened to be stamped on the presence payload, so a guest sees the
      // same badges the host does.
      const role = p.id === _hostDeviceId ? 'edit' : myRoleFor(p.id);
      html += `<div class="sc-peer-row">${pfpHtml(p, 20)}<span class="sc-peer-name">${esc(p.name||'Guest')}${p.admin?' <span class="sc-admin-badge">ADMIN</span>':''}${tags.length?` <span class="sc-peer-tag">(${tags.join(', ')})</span>`:''}</span>${role==='view'?'<span class="sc-peer-badge">view</span>':''}</div>`;
    });
    html += `</div>`;
    html += `<div class="aw-row"><div><div class="aw-row-label">Show collaborator cursors</div></div>${miniToggle('', markersEnabled(), 'SCCollab.setMarkersEnabled(this.checked)')}</div>`;
    html += `<div class="aw-row"><div><div class="aw-row-label">Mention notifications</div></div>${miniToggle('', mentionNotifsEnabled(), 'SCCollab.setMentionNotifsEnabled(this.checked)')}</div>`;
    html += `<div class="aw-row"><div><div class="aw-row-label">Join and leave notifications</div></div>${miniToggle('', joinLeaveNotifsEnabled(), 'SCCollab.setJoinLeaveNotifsEnabled(this.checked)')}</div>`;

    // chat — fully hidden (no heading, no pop button, no history) when
    // the host has disabled it for this person, not just the input.
    if (iAmChatDisabled()){
      html += `<div class="sc-chat-popped-note" style="margin-top:8px;">Chat is hidden for you.</div>`;
    } else {
      html += `<div class="sc-chat-heading"><span class="aw-row-sub">Chat</span><button class="sc-icon-btn" onclick="SCCollab.popChat()" title="Pop out into a floating window"><span class="material-symbols-outlined">open_in_new</span></button></div>`;
      if (poppedOut){
        html += `<div class="sc-chat-popped-note">Chat is open in a floating window.<br/><button class="sc-btn secondary" style="margin-top:8px;" onclick="SCCollab.dockChat()">Dock it back</button></div>`;
      } else {
        html += `<div id="collabChatDock"></div>`;
      }
    }

    html += `<button class="sc-btn danger sc-leave" style="width:100%;margin-top:12px;" onclick="SCCollab.leaveSession()">Leave session</button>`;
    box.innerHTML = html;
    if (!poppedOut && !iAmChatDisabled()){
      const dock = document.getElementById('collabChatDock');
      if (dock) dock.appendChild(ensureChatWidget());
    }
    refreshChatWidgetState();
    renderChatLog();
  }
  /* ─────────────────────────────────────────────────────────────────
     Chat lives in one persistent DOM node (chatWidgetEl) that gets
     physically moved between the sidebar dock and the floating window
     — never recreated — so scroll position and the live log survive
     popping in and out. The float itself is draggable (pointer events
     on the header) and resizable (pointer events on a corner handle).
  ───────────────────────────────────────────────────────────────── */
  let chatWidgetEl = null, chatFloatEl = null, poppedOut = false;
  function ensureChatWidget(){
    if (chatWidgetEl) return chatWidgetEl;
    chatWidgetEl = document.createElement('div');
    chatWidgetEl.className = 'sc-chat';
    chatWidgetEl.innerHTML = `<div class="sc-chat-log" id="collabChatLog"></div><div id="collabChatInputRow"></div>`;
    return chatWidgetEl;
  }
  function refreshChatWidgetState(){
    const row = document.getElementById('collabChatInputRow');
    if (!row) return;
    if (iAmChatDisabled()){
      row.className = '';
      row.innerHTML = `<div class="sc-hint" style="padding:8px;margin:0;">Chat has been disabled for you.</div>`;
    } else {
      row.className = 'sc-chat-inputrow';
      row.innerHTML = `<input id="collabChatInput" placeholder="${iAmMuted()?'You are muted':'Message everyone…'}" ${iAmMuted()?'disabled':''} onkeydown="if(event.key==='Enter')SCCollab._sendChatClicked()"/><button onclick="SCCollab._sendChatClicked()" ${iAmMuted()?'disabled':''}>Send</button>`;
    }
  }
  function ensureChatFloat(){
    if (chatFloatEl) return chatFloatEl;
    chatFloatEl = document.createElement('div');
    chatFloatEl.className = 'sc-chat-float';
    chatFloatEl.style.display = 'none';
    chatFloatEl.innerHTML = `
      <div class="sc-chat-float-header" id="collabChatFloatHeader">
        <span>Collab Chat</span>
        <button onclick="SCCollab.dockChat()" title="Dock back into sidebar"><span class="material-symbols-outlined">close_fullscreen</span></button>
      </div>
      <div class="sc-chat-float-body" id="collabChatFloatBody" style="flex:1;display:flex;flex-direction:column;min-height:0;"></div>
      <div class="sc-chat-resize-handle" id="collabChatResizeHandle"></div>
    `;
    document.body.appendChild(chatFloatEl);
    wireChatFloatDrag();
    wireChatFloatResize();
    return chatFloatEl;
  }
  function wireChatFloatDrag(){
    const header = document.getElementById('collabChatFloatHeader');
    let dragging = false, offX = 0, offY = 0;
    header.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      dragging = true;
      const rect = chatFloatEl.getBoundingClientRect();
      offX = e.clientX - rect.left; offY = e.clientY - rect.top;
      try { header.setPointerCapture(e.pointerId); } catch(err){}
    });
    header.addEventListener('pointermove', e => {
      if (!dragging) return;
      let x = e.clientX - offX, y = e.clientY - offY;
      x = Math.max(0, Math.min(window.innerWidth - 60, x));
      y = Math.max(0, Math.min(window.innerHeight - 40, y));
      chatFloatEl.style.left = x + 'px'; chatFloatEl.style.top = y + 'px'; chatFloatEl.style.right = 'auto';
    });
    const stop = e => { dragging = false; try { header.releasePointerCapture(e.pointerId); } catch(err){} };
    header.addEventListener('pointerup', stop);
    header.addEventListener('pointercancel', stop);
  }
  function wireChatFloatResize(){
    const handle = document.getElementById('collabChatResizeHandle');
    let resizing = false, startW = 0, startH = 0, startX = 0, startY = 0;
    handle.addEventListener('pointerdown', e => {
      resizing = true;
      startW = chatFloatEl.offsetWidth; startH = chatFloatEl.offsetHeight;
      startX = e.clientX; startY = e.clientY;
      try { handle.setPointerCapture(e.pointerId); } catch(err){}
      e.stopPropagation();
    });
    handle.addEventListener('pointermove', e => {
      if (!resizing) return;
      const w = Math.max(240, startW + (e.clientX - startX));
      const h = Math.max(220, startH + (e.clientY - startY));
      chatFloatEl.style.width = w + 'px'; chatFloatEl.style.height = h + 'px';
    });
    const stop = e => { resizing = false; try { handle.releasePointerCapture(e.pointerId); } catch(err){} };
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
  }
  function popChat(){
    poppedOut = true;
    ensureChatFloat();
    document.getElementById('collabChatFloatBody').appendChild(ensureChatWidget());
    chatFloatEl.style.display = 'flex';
    refreshChatWidgetState();
    renderChatLog();
    renderDropdown();
  }
  function dockChat(){
    if (!poppedOut) return;
    poppedOut = false;
    if (chatFloatEl) chatFloatEl.style.display = 'none';
    renderDropdown();
  }
  function renderChatLog(){
    const logEl = document.getElementById('collabChatLog');
    if (!logEl || !yChat) return;
    if (window.SCCtl && SCCtl.chatReadBlocked && SCCtl.chatReadBlocked()){ logEl.innerHTML = '<div class="sc-hint">Chat is hidden by the host.</div>'; return; }
    const msgs = yChat.toArray().map(s => { try { return JSON.parse(s); } catch(e){ return null; } }).filter(Boolean);
    logEl.innerHTML = msgs.map(m => `<div class="sc-chat-msg"><span class="sc-chat-name" style="color:${esc(m.color||'#333')}">${esc(m.name||'Guest')}:</span>${highlightMentions(esc(m.text))}</div>`).join('');
    if (window.SCCtl && SCCtl.chatExtra) logEl.insertAdjacentHTML('beforeend', SCCtl.chatExtra());
    logEl.scrollTop = logEl.scrollHeight;
  }

  function renderConfigSecurity(){
    const el = document.getElementById('collabConfigSecurity');
    if (!el || !isHost) return;
    el.innerHTML = `
      <div class="aw-row"><div><div class="aw-row-label">Require password</div></div>${miniToggle('', hostSettings.passwordEnabled, "SCCollab._setPasswordEnabled(this.checked)")}</div>
      <input type="text" class="sb-input" placeholder="4-digit code" maxlength="4" value="${esc(hostSettings.password)}" style="${hostSettings.passwordEnabled?'':'display:none;'}margin-bottom:8px;" id="collabHostPasswordVal" oninput="SCCollab._setPasswordValue(this.value)"/>
      <div class="aw-row"><div><div class="aw-row-label">Require approval to join</div></div>${miniToggle('', hostSettings.requireApproval, "SCCollab._setRequireApproval(this.checked)")}</div>
      <div class="aw-row"><div><div class="aw-row-label">Chat cooldown (sec)</div></div><input type="text" class="sb-input" style="width:50px;" value="${Math.round(chatCooldownMs()/1000)}" onchange="SCCollab._setCooldownSeconds(this.value)"/></div>
      <div class="aw-row" style="align-items:flex-start;">
        <div style="flex:1;min-width:0;padding-right:8px;">
          <div class="aw-row-label">Allow add-ons</div>
          <div class="aw-row-sub" style="line-height:1.45;">${hostSettings.allowAddons
            ? 'On — people running add-ons can join.'
            : 'Off — anyone with add-ons enabled is turned away and asked to disable them.'}</div>
        </div>${miniToggle('', hostSettings.allowAddons, "SCCollab._setAllowAddons(this.checked)")}
      </div>
      <div class="sc-hint">An unverified add-on is arbitrary JavaScript running in the same page as this document. Leave this off unless you know what everyone is running.</div>
    `;
  }
  function renderConfigApprovals(){
    const el = document.getElementById('collabConfigApprovals');
    if (!el || !isHost) return;
    if (!pendingApprovals.size){ el.innerHTML = '<div class="sc-hint">None pending.</div>'; return; }
    let html = '';
    pendingApprovals.forEach((info, deviceId) => {
      html += `<div class="sc-approval-row">${pfpHtml(info,18)}<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(info.name)}</span>
        <button class="sc-btn" style="padding:4px 9px;" onclick="SCCollab.approveJoinRequest('${deviceId}')">✓</button>
        <button class="sc-btn danger" style="padding:4px 9px;" onclick="SCCollab.denyJoinRequest('${deviceId}')">✕</button></div>`;
    });
    el.innerHTML = html;
  }
  /* Participants used to stack every person's full settings card end to
     end, which is what made this panel taller than the sidebar. It now
     shows exactly one card, with a search box and prev/next arrows to
     move between people. The search field is built once and never
     re-rendered, so typing in it survives the Yjs observers that fire
     renderConfigParticipants() on practically every permission change. */
  let cfgPartIndex = 0, cfgPartQuery = '';
  function configParticipantList(){
    const out = [];
    peers.forEach((p, deviceId) => { if (deviceId !== _hostDeviceId) out.push({...p, id: deviceId}); });
    out.sort((a, b) => (a.name || 'Guest').localeCompare(b.name || 'Guest'));
    const q = cfgPartQuery.trim().toLowerCase();
    return q ? out.filter(p => (p.name || 'Guest').toLowerCase().includes(q)) : out;
  }
  function ensureConfigParticipantShell(){
    const el = document.getElementById('collabConfigParticipants');
    if (!el) return null;
    if (el.__scShell) return el;
    el.__scShell = true;
    el.innerHTML = `
      <div class="sc-part-search-wrap">
        <span class="material-symbols-outlined">search</span>
        <input type="text" class="sc-part-search" id="collabPartSearch" placeholder="Search participants…" autocomplete="off" oninput="SCCollab._onPartSearch(this.value)"/>
        <button class="sc-part-clear" id="collabPartClear" title="Clear search" onclick="SCCollab._clearPartSearch()"><span class="material-symbols-outlined">close</span></button>
      </div>
      <div class="sc-part-nav">
        <button class="sc-part-arrow" id="collabPartPrev" title="Previous participant" onclick="SCCollab._stepParticipant(-1)"><span class="material-symbols-outlined">chevron_left</span></button>
        <div class="sc-part-counter" id="collabPartCounter">0 of 0</div>
        <button class="sc-part-arrow" id="collabPartNext" title="Next participant" onclick="SCCollab._stepParticipant(1)"><span class="material-symbols-outlined">chevron_right</span></button>
      </div>
      <div id="collabPartCard"></div>`;
    return el;
  }
  function resetConfigParticipantShell(){
    cfgPartIndex = 0; cfgPartQuery = '';
    const el = document.getElementById('collabConfigParticipants');
    if (!el) return;
    el.__scShell = false;
    el.innerHTML = '<div class="sc-hint">No one else has joined yet.</div>';
  }
  function participantCardHtml(p){
    const deviceId = p.id;
    const pages = pagesForPermPicker();
    const role = myRoleFor(deviceId);
    const perm = pagePermFor(deviceId);
    const dl = !!(yDownloadPerms && yDownloadPerms.get(deviceId));
    const muted = !!(yMuted && yMuted.get(deviceId));
    const chatDis = !!(yChatDisabled && yChatDisabled.get(deviceId));
    const addonsOn = !!(p.addons && p.addons.active);
    return `<div class="sc-config-participant">
      <div style="display:flex;align-items:center;gap:7px;">${pfpHtml(p,22)}<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;">${esc(p.name||'Guest')}${p.admin?' <span class="sc-admin-badge">ADMIN</span>':''}</span>${addonsOn?`<span class="sc-addon-chip" title="${esc((p.addons.names||[]).join(', '))}"><span class="material-symbols-outlined">extension</span>${p.addons.count||''}</span>`:''}</div>
      <span class="sc-cfg-label">Role</span>
      <select onchange="SCCollab.setRole('${deviceId}', this.value)">
        <option value="edit" ${role==='edit'?'selected':''}>Can edit</option>
        <option value="view" ${role==='view'?'selected':''}>View only</option>
      </select>
      <span class="sc-cfg-label">Page access</span>
      <select onchange="SCCollab.setPageAccessMode('${deviceId}', this.value)">
        <option value="all" ${perm.mode==='all'?'selected':''}>All pages</option>
        <option value="list" ${perm.mode==='list'?'selected':''}>Specific pages…</option>
      </select>
      <div class="sc-cfg-page-list" style="${perm.mode==='list'?'':'display:none;'}" id="collabPageList_${deviceId}">
        ${pages.map(pg => {
          const checked = perm.pages.includes(pg.uid);
          return `<label class="sc-page-pick-item${checked?' selected':''}">
            <input type="checkbox" style="display:none" ${checked?'checked':''} onchange="SCCollab.togglePageAccessPage('${deviceId}','${pg.uid}',this.checked); this.closest('.sc-page-pick-item').classList.toggle('selected', this.checked);"/>
            <span class="sc-page-pick-name">${esc(pg.label)}</span>
            <span class="material-symbols-outlined sc-page-pick-check">check_circle</span>
          </label>`;
        }).join('')}
      </div>
      <div class="sc-cfg-toggle"><span>Can add pages</span>${miniToggle('', perm.canAdd, `SCCollab.setCanAdd('${deviceId}', this.checked)`)}</div>
      <div class="sc-cfg-toggle"><span>Can delete pages</span>${miniToggle('', perm.canDelete, `SCCollab.setCanDelete('${deviceId}', this.checked)`)}</div>
      <div class="sc-cfg-toggle"><span>Can download</span>${miniToggle('', dl, `SCCollab.setDownloadAllowed('${deviceId}', this.checked)`)}</div>
      <div class="sc-cfg-toggle"><span>Muted (can't send chat)</span>${miniToggle('', muted, `SCCollab.setMuted('${deviceId}', this.checked)`)}</div>
      <div class="sc-cfg-toggle"><span>Chat hidden entirely</span>${miniToggle('', chatDis, `SCCollab.setChatDisabled('${deviceId}', this.checked)`)}</div>
      <div class="sc-cfg-btnrow">
        <button class="sc-cfg-kick" onclick="SCCollab.kickUser('${deviceId}')">Kick</button>
        <button class="sc-cfg-ban" onclick="SCCollab.banUser('${deviceId}')">Ban</button>
      </div>
    </div>`;
  }
  function renderConfigParticipants(){
    setTimeout(()=>{ try{ window.SCAdmin && SCAdmin.render(); }catch(e){} },0);
    const el = document.getElementById('collabConfigParticipants');
    if (!el) return;
    if (!isHost){ if (el.__scShell) resetConfigParticipantShell(); return; }
    ensureConfigParticipantShell();
    const list = configParticipantList();
    if (cfgPartIndex >= list.length) cfgPartIndex = Math.max(0, list.length - 1);
    if (cfgPartIndex < 0) cfgPartIndex = 0;
    const counter = document.getElementById('collabPartCounter');
    const prev = document.getElementById('collabPartPrev');
    const next = document.getElementById('collabPartNext');
    const clear = document.getElementById('collabPartClear');
    const card = document.getElementById('collabPartCard');
    if (clear) clear.style.visibility = cfgPartQuery ? 'visible' : 'hidden';
    if (counter) counter.textContent = list.length
      ? `${esc(list[cfgPartIndex].name || 'Guest')} — ${cfgPartIndex + 1} of ${list.length}`
      : '0 of 0';
    if (prev) prev.disabled = list.length < 2;
    if (next) next.disabled = list.length < 2;
    if (!card) return;
    if (!list.length){
      card.innerHTML = `<div class="sc-hint">${cfgPartQuery ? 'No one here matches that name.' : 'No one else has joined yet.'}</div>`;
      return;
    }
    card.innerHTML = participantCardHtml(list[cfgPartIndex]);
  }

  /* ─────────────────────────────────────────────────────────────────
     Both the dropdown and the config sidebar are now placed statically
     in the real HTML layout (inside .sidebar and .main-content
     respectively) — nothing to relocate at runtime. Just render once.
  ───────────────────────────────────────────────────────────────── */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', renderDropdown);
  else renderDropdown();

  return {
    toggleDropdown, toggleConfigDropdown, leaveSession, setMarkersEnabled,
    popChat, dockChat, startSession, joinSession, getIdentity: currentIdentity, pfpHtml,
    approveJoinRequest, denyJoinRequest, kickUser, banUser,
    _isHost(){ return isHost; },
    _replyHost(msg){ try { if (hostConn && hostConn.open) hostConn.send(msg); } catch(e){} },
    _myId(){ return myDeviceId; },
    _renderChat(){ try{ renderChatLog(); }catch(e){} },
    _rebroadcast(){ try{ if (connected) broadcastPresence(); }catch(e){} },
    _sendTo(id, msg){ const c = peerConns.get(id); if (c && c.open){ try { c.send(msg); return true; } catch(e){} } return false; },
    _broadcastAll(msg){ let n=0; peerConns.forEach(c => { if (c.open){ try { c.send(msg); n++; } catch(e){} } }); return n; },
    _peer(id){ return peers.get(id) || null; },
    refreshPresence(){ try{ broadcastPresence(); }catch(e){} },
    _myId(){ return myDeviceId; },
    _allPeerIds(){ return Array.from(peers.keys()).filter(id => id !== myDeviceId); },
    _peerList(){ return Array.from(peers.keys()).map(id => ({...peers.get(id), id})); },
    _relay(id, msg){ if (!hostConn || !hostConn.open) return false; try { hostConn.send({t:'adm-relay', to:id, email:(window.SCAdmin&&SCAdmin.email())||'', msg}); return true; } catch(e){ return false; } },
    _peerIds(){ return Array.from(peerConns.keys()); },
    setRole(deviceId, role){ if (!isHost) return; doc.transact(() => yRoles.set(deviceId, role), 'local'); },
    setCanAdd(deviceId, v){ if (!isHost) return; const p = pagePermFor(deviceId); p.canAdd = v; setPagePerm(deviceId, p); },
    setCanDelete(deviceId, v){ if (!isHost) return; const p = pagePermFor(deviceId); p.canDelete = v; setPagePerm(deviceId, p); },
    setPageAccessMode(deviceId, mode){
      if (!isHost) return;
      const p = pagePermFor(deviceId); p.mode = mode; setPagePerm(deviceId, p);
      renderConfigParticipants();
    },
    togglePageAccessPage(deviceId, uid, checked){
      if (!isHost) return;
      const p = pagePermFor(deviceId);
      p.pages = p.pages || [];
      if (checked && !p.pages.includes(uid)) p.pages.push(uid);
      if (!checked) p.pages = p.pages.filter(u => u !== uid);
      setPagePerm(deviceId, p);
    },
    setDownloadAllowed(deviceId, v){ if (!isHost) return; doc.transact(() => yDownloadPerms.set(deviceId, v), 'local'); },
    setMuted(deviceId, v){ if (!isHost) return; doc.transact(() => yMuted.set(deviceId, v), 'local'); },
    setChatDisabled(deviceId, v){ if (!isHost) return; doc.transact(() => yChatDisabled.set(deviceId, v), 'local'); },
    setMentionNotifsEnabled, setJoinLeaveNotifsEnabled,
    dismissBanner(){ bannerDismissed = true; updateCollabBanner(); },
    _inSession(){ return !!(isHost || connected); },
    _admCollabState(){ if (isHost) return admState(); if (!connected){ admCollabCache = null; return null; } return admCollabCache; },
    _admCollab(c, p){
      if (isHost){ if (c !== 'state') admExec(c, p); return true; }
      if (!hostConn || !hostConn.open) return false;
      try { hostConn.send({t:'adm-relay', to:'', email:(window.SCAdmin&&SCAdmin.email())||'', msg:{t:'adm-collab', c, p:p||{}}}); return true; } catch(e){ return false; }
    },
    _setPasswordEnabled(v){ hostSettings.passwordEnabled = v; renderConfigSecurity(); },
    _setPasswordValue(v){ hostSettings.password = (v||'').replace(/\D/g,'').slice(0,4); },
    _setRequireApproval(v){ hostSettings.requireApproval = v; },
    _setAllowAddons(v){ hostSettings.allowAddons = !!v; renderConfigSecurity(); },
    addonsActive(){ return localAddonsState(); },
    _onPartSearch(v){ cfgPartQuery = v || ''; cfgPartIndex = 0; renderConfigParticipants(); },
    _clearPartSearch(){
      cfgPartQuery = ''; cfgPartIndex = 0;
      const i = document.getElementById('collabPartSearch');
      if (i){ i.value = ''; i.focus(); }
      renderConfigParticipants();
    },
    _stepParticipant(dir){
      const n = configParticipantList().length;
      if (n < 2) return;
      cfgPartIndex = ((cfgPartIndex + dir) % n + n) % n;   // wraps both ways
      renderConfigParticipants();
    },
    _setCooldownSeconds(v){ const secs = Math.max(0, parseInt(v,10) || 0); if (yChatSettings) doc.transact(() => yChatSettings.set('cooldownMs', secs*1000), 'local'); },
    _onGuestNameInput(v){ setGuestName(v); },
    _onGuestColorChanged(hex){ setGuestColor(hex); },
    _sendChatClicked(){
      const input = document.getElementById('collabChatInput');
      if (!input) return;
      sendChatMessage(input.value);
      input.value = '';
    },
    _startClicked(){
      const wantPw = document.getElementById('collabWantPassword');
      const pwVal = document.getElementById('collabPasswordSetupInput');
      const wantApproval = document.getElementById('collabWantApproval');
      const passwordEnabled = !!(wantPw && wantPw.checked);
      const password = passwordEnabled ? (pwVal ? pwVal.value.replace(/\D/g,'').slice(0,4) : '') : '';
      if (passwordEnabled && password.length !== 4){
        if (typeof showToast === 'function') showToast('Enter a 4-digit password, or turn the password toggle off', 'error');
        return;
      }
      startSession({passwordEnabled, password, requireApproval: !!(wantApproval && wantApproval.checked)});
    },
    _joinClicked(){
      const codeInput = document.getElementById('collabJoinCode');
      const pwInput = document.getElementById('collabJoinPassword');
      const code = codeInput ? codeInput.value.trim() : '';
      if (!code){ if (typeof showToast==='function') showToast('Enter a room code first', 'error'); return; }
      joinSession(code, pwInput ? pwInput.value.trim() : '');
    },
    cancelJoin(){
      try { if (hostConn) hostConn.close(); } catch(e){}
      try { if (peer) peer.destroy(); } catch(e){}
      awaitingApproval = false; connected = false;
      renderDropdown();
    },
    _copyCode(){
      if (!roomCode) return;
      navigator.clipboard && navigator.clipboard.writeText(roomCode);
      if (typeof showToast==='function') showToast('Room code copied', 'success');
    },
  };
})();
