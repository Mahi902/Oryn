'use strict';
/* ═══════════════════════════════════════════════════════
   CONVERTER TOOLS (scd2pdf / scd2jpg / old2new / scd2translate)
   Hash variants:
     #scd2pdfl / #scd2pdfd  -> SCD to PDF, light/dark
     #scd2jpgl / #scd2jpgd  -> SCD to JPG, light/dark
     #old2newl / #old2newd  -> Update old .scd to latest version, light/dark
     #watermarkl / #watermarkd -> Apply a saved watermark to chosen pages of an .scd, light/dark
     #remakel / #remaked -> Upload a picture of a document; it is rebuilt as an editable .scd, light/dark
     #rearrangel / #rearranged -> Merge, choose and rearrange pages of several .scd files, light/dark
   Theme is one-time (via URL only), never saved.
═══════════════════════════════════════════════════════ */
let _convMode = null; // 'pdf' | 'jpg' | 'update' | 'translate' | 'viewer' | 'rearrange' | 'watermark' | 'remake'

async function checkConverterHash() {
  const hash = location.hash.toLowerCase();
  const map = {
    '#scd2pdfl': {mode:'pdf', theme:'light'},
    '#scd2pdfd': {mode:'pdf', theme:'dark'},
    '#scd2jpgl': {mode:'jpg', theme:'light'},
    '#scd2jpgd': {mode:'jpg', theme:'dark'},
    '#old2newl': {mode:'update', theme:'light'},
    '#old2newd': {mode:'update', theme:'dark'},
    '#scd2translatel': {mode:'translate', theme:'light'},
    '#scd2translated': {mode:'translate', theme:'dark'},
    '#viewerl': {mode:'viewer', theme:'light'},
    '#viewerd': {mode:'viewer', theme:'dark'},
    '#watermarkl': {mode:'watermark', theme:'light'},
    '#watermarkd': {mode:'watermark', theme:'dark'},
    '#remakel': {mode:'remake', theme:'light'},
    '#remaked': {mode:'remake', theme:'dark'},
    '#rearrangel': {mode:'rearrange', theme:'light'},
    '#rearranged': {mode:'rearrange', theme:'dark'},
  };
  const cfg = map[hash];
  if (!cfg) return false;

  _convMode = cfg.mode;

  // One-time theme for the converter UI only — not saved anywhere.
  const app = document.getElementById('converterApp');
  app.setAttribute('data-theme', cfg.theme);

  // Hide loading screen, keep editor mounted off-screen so its
  // export functions can operate on real DOM, but invisible to user.
  await waitForSugarcaneAddons();
  document.getElementById('loadingScreen').style.display = 'none';
  document.body.classList.add('converter-mode');
  document.getElementById('editorContainer').style.display = 'flex';
  initEditor();
  if (!_currentDocId) { _currentDocId = genId(); }
  // Converter sessions never touch Recents/IndexedDB.
  _currentDocIsLive = true;

  history.replaceState(null, '', location.pathname);
  app.classList.add('active');
  initConverterUI(cfg.mode);
  return true;
}

/* ═══════════════════════════════════════════════════════
   OPEN / CLOSE RECENTS SCREEN
═══════════════════════════════════════════════════════ */
let _openedFromRecents = false;
/* Extension points (set by the collaboration module; nothing is monkey-patched) */
var SCHooks = window.SCHooks = { gate: null, onFontLoaded: null, onPageNumbers: null };
function _scGate(name) { const h = window.SCHooks; return !h || !h.gate || h.gate(name) !== false; }
var _mgReady = false;   // margin-barrier module initialised
let _isLoadingData = false; // true during loadData to suppress auto-saves

function openRecentsScreen() {
  document.getElementById('recentsScreen').classList.add('visible');
  recRender();
}

function closeRecentsScreen() {
  document.getElementById('recentsScreen').classList.remove('visible');
}

/* Check URL hash for recents variants:
   #recents/#recentsl/#recentsd         = auto/light/dark theme, list view (default)
   #recentslg/#recentsdg               = light/dark theme, grid view
   #recentsll/#recentsdl               = light/dark theme, list view (explicit)
*/
async function checkRecentsHash() {
  const hash = location.hash.toLowerCase();
  const recHashes = ['#recents','#recentsl','#recentsd','#recentslg','#recentsdg','#recentsll','#recentsdl'];
  if (!recHashes.includes(hash)) return false;

  // Theme
  if (hash === '#recentsl' || hash === '#recentslg' || hash === '#recentsll') {
    document.body.classList.remove('dark');
    document.documentElement.classList.remove('dark');
    document.cookie = 'toolsuite_theme=light;path=/;max-age=31536000;SameSite=Lax';
  } else if (hash === '#recentsd' || hash === '#recentsdg' || hash === '#recentsdl') {
    document.body.classList.add('dark');
    document.documentElement.classList.add('dark');
    document.cookie = 'toolsuite_theme=dark;path=/;max-age=31536000;SameSite=Lax';
  }

  // View mode
  if (hash === '#recentslg' || hash === '#recentsdg') {
    _recView = 'grid';
  } else {
    _recView = 'list';
  }

  // Load enabled add-ons before revealing the app shell, just like normal editor startup.
  await waitForSugarcaneAddons();
  // Show recents instead of editor
  document.getElementById('loadingScreen').style.display = 'none';
  document.getElementById('editorContainer').style.display = 'none';
  openRecentsScreen();
  history.replaceState(null, '', location.pathname);
  setTimeout(() => { initEditor(); }, 100);
  return true;
}

/* ═══════════════════════════════════════════════════════
   COLLAB LANDING SCREEN (#collabl / #collabd)
   Opens straight to a create/join screen instead of the
   editor. The editor is mounted off-screen underneath (same
   pattern as #recents*) so a "base .scd" can be imported and
   SCCollab.startSession() can capture real page content the
   moment a room is created. Theme is one-time via the hash,
   same convention as #recents* / #scd2pdf* etc.
═══════════════════════════════════════════════════════ */
async function checkCollabHash() {
  const hash = location.hash.toLowerCase();
  if (hash !== '#collabl' && hash !== '#collabd') return false;

  if (hash === '#collabl') {
    document.body.classList.remove('dark');
    document.documentElement.classList.remove('dark');
    document.cookie = 'toolsuite_theme=light;path=/;max-age=31536000;SameSite=Lax';
  } else {
    document.body.classList.add('dark');
    document.documentElement.classList.add('dark');
    document.cookie = 'toolsuite_theme=dark;path=/;max-age=31536000;SameSite=Lax';
  }

  await waitForSugarcaneAddons();
  document.getElementById('loadingScreen').style.display = 'none';
  document.getElementById('editorContainer').style.display = 'none';
  openCollabLandingScreen(false);
  history.replaceState(null, '', location.pathname);
  setTimeout(() => {
    initEditor();
    if (!_currentDocId) _currentDocId = genId();
  }, 100);
  return true;
}

function openCollabLandingScreen(closable) {
  collabLandingSwitchTab('create');
  document.getElementById('collabCreateStatus').textContent = '';
  document.getElementById('collabJoinStatus').textContent = '';
  document.getElementById('collabCreateBtn').disabled = false;
  document.getElementById('collabJoinBtn').disabled = false;
  document.getElementById('collabWaitingBox').style.display = 'none';
  document.getElementById('collabImportStatus').textContent = '';
  document.getElementById('collabImportBadge').style.display = 'none';
  document.getElementById('collabLandingCloseBtn').style.display = closable ? 'flex' : 'none';
  renderCollabLandingIdentity();
  document.getElementById('collabLandingScreen').classList.add('visible');
}

// Same identity — Google profile if signed in, otherwise an editable
// guest name + color — shown here as it is in the in-editor collab
// dropdown, so this screen doesn't need to open the editor first.
function renderCollabLandingIdentity() {
  const box = document.getElementById('collabLandingIdentity');
  if (!box || typeof window.SCCollab === 'undefined') return;
  const id = window.SCCollab.getIdentity();
  let html = window.SCCollab.pfpHtml(id, 38) + '<div style="flex:1;min-width:0;">';
  if (id.source === 'google') {
    html += `<div class="cls-id-name">${esc(id.name)}</div><div class="cls-id-sub">Signed in with Google</div>`;
  } else {
    html += `<input type="text" class="cls-id-input" id="collabLandingNameInput" maxlength="24" placeholder="Your name" value="${esc(id.name)}" oninput="collabLandingNameChanged(this.value)"/><div class="cls-id-sub">Guest — <button class="cc-swatch-btn cc-sm" id="collabLandingColorSwatch_btn" title="Change color" style="vertical-align:middle;margin-left:2px;" onclick="openColorChooser('collabLandingColorSwatch', this)"><span class="cc-swatch-fill" style="background:${id.color}"></span></button><input type="color" id="collabLandingColorSwatch" value="${id.color}" style="display:none" onchange="SCCollab._onGuestColorChanged(this.value)"/></div>`;
  }
  html += '</div>';
  box.innerHTML = html;
}
function collabLandingNameChanged(v) {
  window.SCCollab._onGuestNameInput(v);
  const avatar = document.querySelector('#collabLandingIdentity .sc-avatar');
  if (avatar && !avatar.querySelector('img')) avatar.textContent = (v || '?').slice(0, 1).toUpperCase();
}
window._collabLandingOnIdentityChange = function () {
  const scr = document.getElementById('collabLandingScreen');
  if (scr && scr.classList.contains('visible')) renderCollabLandingIdentity();
};

function closeCollabLandingScreen() {
  document.getElementById('collabLandingScreen').classList.remove('visible');
  document.getElementById('editorContainer').style.display = 'flex';
  if (!_currentDocId) { _currentDocId = genId(); scheduleAutoSave(); }
}

function closeCollabBanner() {
  if (window.SCCollab && typeof window.SCCollab.dismissBanner === 'function') window.SCCollab.dismissBanner();
}

function collabLandingSwitchTab(tab) {
  const isCreate = tab === 'create';
  document.getElementById('collabTabCreate').classList.toggle('active', isCreate);
  document.getElementById('collabTabJoin').classList.toggle('active', !isCreate);
  document.getElementById('collabPanelCreate').style.display = isCreate ? 'flex' : 'none';
  document.getElementById('collabPanelJoin').style.display = isCreate ? 'none' : 'flex';
}

// Import a base .scd before creating a room — same parsing as the
// normal Import tool, minus the Recents-specific bookkeeping.
function collabImportBase(file) {
  if (!file) return;
  const status = document.getElementById('collabImportStatus');
  const badge  = document.getElementById('collabImportBadge');
  badge.style.display = 'none';
  if (!file.name.toLowerCase().endsWith('.scd')) {
    status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Only .scd files can be imported.';
    return;
  }
  status.style.color = 'var(--ui-link)'; status.textContent = 'Reading file…';
  const r = new FileReader();
  r.onload = async e => {
    try {
      let data = JSON.parse(e.target.result);
      if (data && data.scdEnc) { status.textContent = 'Locked — waiting for key image…'; data = await scdUnlockIfNeeded(data, file.name); }
      if (!data.pages) throw new Error('Not a valid SCD file');
      status.textContent = 'Loading…';
      await DOC.flush();
      const newId = genId();
      const importTitle = data.title || file.name.replace(/\.scd$/i, '') || 'Imported Document';
      data.title = importTitle;
      _currentDocIsLive = false;
      _currentDocDriveId = null;
      _currentDocId = newId;
      DOC.lockedTitle = importTitle;
      loadData(data);
      document.getElementById('docTitle').value = importTitle;
      await DOC.saveLocal();
      status.textContent = '';
      document.getElementById('collabImportBadgeName').textContent = importTitle;
      badge.style.display = 'flex';
    } catch (err) {
      status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Error: ' + err.message;
    }
  };
  r.onerror = () => { status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Failed to read file.'; };
  r.readAsText(file);
}

function collabLandingCreate() {
  const btn = document.getElementById('collabCreateBtn');
  const status = document.getElementById('collabCreateStatus');
  const passwordEnabled = document.getElementById('collabLPassToggle').checked;
  const password = passwordEnabled ? document.getElementById('collabLPassInput').value.replace(/\D/g, '').slice(0, 4) : '';
  const requireApproval = document.getElementById('collabLApprovalToggle').checked;
  if (passwordEnabled && password.length !== 4) {
    status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Enter a 4-digit password, or turn the password toggle off.';
    return;
  }
  status.style.color = 'var(--ui-link)'; status.textContent = 'Creating room…';
  btn.disabled = true;
  window.SCCollab.startSession({ passwordEnabled, password, requireApproval });
}

function collabLandingJoin() {
  const status = document.getElementById('collabJoinStatus');
  status.style.color = '';
  const code = document.getElementById('collabLJoinCode').value.trim();
  const password = document.getElementById('collabLJoinPassword').value.trim();
  if (!code) { status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Enter a room code first.'; return; }
  status.style.color = 'var(--ui-link)'; status.textContent = 'Connecting…';
  document.getElementById('collabJoinBtn').disabled = true;
  window.SCCollab.joinSession(code, password);
}

function collabLandingCancelJoin() {
  window.SCCollab.cancelJoin();
  window._collabLandingOnAwaitingCancelled();
}

// Hooks called by SCCollab (window.SCCollab) on state changes so this
// landing screen — a separate entry point from the in-editor sidebar
// dropdown — can react without polling.
window._collabLandingOnConnected = function (info) {
  const scr = document.getElementById('collabLandingScreen');
  if (scr && scr.classList.contains('visible')) {
    scr.classList.remove('visible');
    document.getElementById('editorContainer').style.display = 'flex';
    if (typeof showToast === 'function') {
      showToast(info.isHost ? `Room created — code ${info.roomCode}` : `Joined room ${info.roomCode}`, 'success');
    }
  }
};
window._collabLandingOnAwaitingApproval = function () {
  document.getElementById('collabJoinBtn').disabled = true;
  document.getElementById('collabJoinStatus').textContent = '';
  document.getElementById('collabWaitingBox').style.display = 'block';
};
// A join that was refused for a fixable reason (currently: the room
// doesn't allow add-ons) needs to say so in the panel, not only in a
// toast that scrolls away before it's read.
window._collabLandingOnJoinError = function (message) {
  const status = document.getElementById('collabJoinStatus');
  if (status) { status.textContent = message; status.style.color = 'hsl(calc(1.4 * var(--sc-hk,1) + var(--sc-rb,0)) calc(77.2% * var(--sc-rs,1)) calc(55.3% + var(--sc-rl,0%)))'; }
  const btn = document.getElementById('collabJoinBtn');
  if (btn) btn.disabled = false;
  const wait = document.getElementById('collabWaitingBox');
  if (wait) wait.style.display = 'none';
};
window._collabLandingOnAwaitingCancelled = function () {
  document.getElementById('collabWaitingBox').style.display = 'none';
  document.getElementById('collabCreateBtn').disabled = false;
  document.getElementById('collabJoinBtn').disabled = false;
};

/* ═══════════════════════════════════════════════════════
   INIT
═══════════════════════════════════════════════════════ */
window.addEventListener('load', async () => {
  // Init DB early
  openDB().catch(e => console.warn('DB init error', e));
  // Add-ons must finish before the editor becomes visible.
  // Check converter hashes first (scd2pdf / scd2jpg / old2new)
  try { await scBackfillDocIds(); } catch(e) { console.warn('[docId backfill]', e); }
  if (await checkConverterHash()) return;
  if (typeof checkWatermarkHash === "function" && await checkWatermarkHash()) return;
  if (await checkApiHash()) return;
  if (await checkManageHash()) return;
  if (await checkImportHash()) return;
  // Check hash before showing editor
  if (await checkRecentsHash()) return;
  if (await checkCollabHash()) return;
  await waitForSugarcaneAddons();
  setTimeout(() => {
    document.getElementById('loadingScreen').style.display = 'none';
    document.getElementById('editorContainer').style.display = 'flex';
    initEditor();
    // Create an initial doc ID for the blank document
    if (!_currentDocId) {
      _currentDocId = genId();
      scheduleAutoSave();
    }
  }, 900);
});

function initEditor() {
  bindPages();
  updatePageIndicator();
  updateWordCount();
  startOverflowCheck();
  initTheme();
  initTips();
  certResyncAll();
  certStartWatching();
  loadTemplateFromHash();
  loadPopupCollapseStates();
  document.getElementById('editorAreaWrapper').addEventListener('scroll', updatePageIndicator);
  document.addEventListener('click', onDocClick);
  document.addEventListener('scroll', syncResizeHandle, true);
  // Suppress browser default context menu everywhere (we use our own)
  document.addEventListener('contextmenu', e => { e.preventDefault(); }, true);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      closeAllMdl();
      closeFontChooser();
      hideTextPopup(); hideHrPopup(); hideImgPopup(); hideBannerPopup();
      closeWinMenu();
      if (window.SCTheme) SCTheme.close();
      closeRecentsScreen();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'p') {
      e.preventDefault();
      openExportModal();
    }
    // Block Ctrl+S as native save (no-op but prevent dialog)
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
      e.preventDefault();
      dbSaveCurrent().then(() => showToast('Saved to Recents', 'success'));
    }
  });
  document.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('beforeprint', e => e.stopImmediatePropagation(), true);

  // Prevent native cut/copy/paste from browser bar interference
  // (We use custom popups, not disabling keyboard shortcuts for accessibility)
}

/* ═══════════════════════════════════════════════════════
   POPUP COLLAPSE (cookie-persisted)
═══════════════════════════════════════════════════════ */
const POPUP_COLLAPSE_KEYS = {
  textPopup: 'tpCollapsed',
  imgPopup: 'imgCollapsed',
  hrPopup: 'hrCollapsed',
  tableCtxMenu: 'tblCollapsed',
};

/* ════════════════════════════════════════════════════════════════
   COLOR CHOOSER  — ColorLabs colorchooser1.html integration
   ════════════════════════════════════════════════════════════════ */
(function(){
  const CC_URL = 'https://mahi902.github.io/Oryn/tools/colorlabs/colorchooser1.html';
  let _ccTargetId = null;  // ID of the hidden <input type="color"> we're controlling
  let _ccCallback = null;  // optional extra callback after color applied

  /* Theme helper */
  function _ccTheme(){
    return document.body.classList.contains('dark') ? 'dark' : 'light';
  }

  /* Build iframe URL */
  function _ccBuildUrl(currentColor){
    let hash = 'theme='+_ccTheme();
    if(currentColor) hash += '|currentcolor='+encodeURIComponent(currentColor);
    return CC_URL + '#' + hash;
  }

  /* Open overlay */
  window.openColorChooser = function(inputId, triggerBtn){
    _ccTargetId = inputId;
    _ccCallback = null;
    const inp = document.getElementById(inputId);
    const current = inp ? inp.value : null;
    const frame = document.getElementById('ccFrame');
    frame.src = _ccBuildUrl(current);
    document.getElementById('ccOverlay').classList.add('open');
  };

  /* Open for dynamic cmarg items (template-generated) */
  window.openColorChooserDynamic = function(btn, callbackFnName, index){
    _ccTargetId = null;
    const fill = btn.querySelector('.cc-swatch-fill');
    const current = fill ? fill.style.background : null;
    _ccCallback = function(hex){
      // update the swatch button fill
      if(fill) fill.style.background = hex;
      // fire the original callback
      const fn = window[callbackFnName];
      if(typeof fn === 'function') fn(index, hex);
    };
    const frame = document.getElementById('ccFrame');
    frame.src = _ccBuildUrl(current||'#000000');
    document.getElementById('ccOverlay').classList.add('open');
  };

  /* Close overlay */
  function _ccClose(){
    document.getElementById('ccOverlay').classList.remove('open');
    document.getElementById('ccFrame').src = '';
    _ccTargetId = null;
    _ccCallback = null;
  }

  /* Click backdrop to cancel */
  window.ccOverlayClick = function(e){
    if(e.target === document.getElementById('ccOverlay')) _ccClose();
  };

  /* Apply chosen color to the hidden input & fire its events */
  function _ccApply(hex){
    if(_ccCallback){
      _ccCallback(hex);
      _ccClose();
      return;
    }
    if(!_ccTargetId) return;
    const inp = document.getElementById(_ccTargetId);
    if(!inp) return;
    inp.value = hex;
    // Update swatch button fill
    const btn = document.getElementById(_ccTargetId+'_btn');
    if(btn){
      const fill = btn.querySelector('.cc-swatch-fill');
      if(fill) fill.style.background = hex;
    }
    // Fire events so existing handlers run
    inp.dispatchEvent(new Event('input', {bubbles:true}));
    inp.dispatchEvent(new Event('change', {bubbles:true}));
    _ccClose();
  }

  /* Listen for postMessage from iframe */
  window.addEventListener('message', function(ev){
    const d = ev.data;
    if(!d) return;
    /* ColorLabs versions use object messages; accept the common aliases too
       so the integration remains compatible if the chooser's event label
       changes without changing its actual color payload. */
    if(typeof d === 'object'){
      const type = String(d.type || d.action || '').toLowerCase();
      const color = d.color || d.hex || d.value || d.currentcolor;
      if(/^(cc-)?(applied|apply|selected|picked|done)$/.test(type) || /color/.test(type) && /(appl|select|pick|done)/.test(type)){
        if(typeof color === 'string') _ccApply(color);
      } else if(type === 'cc-cancelled' || type === 'cancelled' || type === 'cancel'){
        _ccClose();
      }
    } else if(typeof d === 'string' && /^#[0-9a-f]{6}$/i.test(d.trim())){
      _ccApply(d.trim());
    }
  });

  /* Also watch iframe hash changes as fallback */
  const frame = document.getElementById('ccFrame');
  if(frame){
    frame.addEventListener('load', function(){
      try{
        const h = frame.contentWindow.location.hash;
        if(h.startsWith('#applied')){
          const hex = h.replace('#applied','');
          if(/^#[0-9a-fA-F]{6}$/.test(hex)) _ccApply(hex);
        } else if(h === '#cancelled'){
          _ccClose();
        }
      }catch(e){}
    });
  }

  /* Keyboard: Escape closes */
  document.addEventListener('keydown', function(e){
    if(e.key==='Escape' && document.getElementById('ccOverlay').classList.contains('open')){
      _ccClose();
    }
  });
})();

/* ════════════════════════════════════════════════════════════════
   GLOBAL COLOR INPUT BRIDGE — route every <input type="color">
   through the ColorLabs chooser instead of the browser's native picker.
   Existing ColorLabs swatches are preserved; newly-created/dynamic color
   inputs are automatically converted too.
   ════════════════════════════════════════════════════════════════ */
(function(){
  let colorSeq = 0;

  function ensureColorId(inp){
    if(!inp.id){
      colorSeq++;
      inp.id = 'clColorInput_' + Date.now().toString(36) + '_' + colorSeq;
    }
    return inp.id;
  }

  function makeSwatch(inp){
    if(!inp || inp.type !== 'color') return;
    if(inp.dataset.colorlabsManaged === '1') return;

    const id = ensureColorId(inp);
    inp.dataset.colorlabsManaged = '1';
    inp.style.setProperty('display', 'none', 'important');
    inp.setAttribute('aria-hidden', 'true');
    inp.tabIndex = -1;

    // If an existing ColorLabs button already controls this input, just mark it.
    let btn = document.getElementById(id + '_btn');
    if(btn){
      inp.dataset.colorlabsButton = id + '_btn';
      const fill = btn.querySelector('.cc-swatch-fill');
      if(fill) fill.style.background = inp.value || '#000000';
      return;
    }

    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cc-swatch-btn';
    btn.id = id + '_btn';
    btn.title = inp.title || 'Choose color';
    btn.setAttribute('aria-label', btn.title);
    btn.innerHTML = '<span class="cc-swatch-fill"></span>';
    btn.querySelector('.cc-swatch-fill').style.background = inp.value || '#000000';
    btn.addEventListener('click', function(e){
      e.preventDefault();
      e.stopPropagation();
      window.openColorChooser(id, btn);
    });
    inp.insertAdjacentElement('afterend', btn);
    inp.dataset.colorlabsButton = btn.id;

    // Keep the ColorLabs swatch synchronized with existing handlers.
    const sync = function(){
      const fill = btn.querySelector('.cc-swatch-fill');
      if(fill) fill.style.background = inp.value || '#000000';
    };
    inp.addEventListener('input', sync);
    inp.addEventListener('change', sync);
  }

  function scanColorInputs(root){
    if(!root) return;
    if(root.nodeType === 1 && root.matches && root.matches('input[type="color"]')) makeSwatch(root);
    const list = root.querySelectorAll ? root.querySelectorAll('input[type="color"]') : [];
    for(const inp of list) makeSwatch(inp);
  }

  function init(){
    /* Hard-block the browser's native color picker.  Some controls are created
       by other modules before/after this bridge runs, and some browsers can
       still open the native picker from a programmatic label/control click.
       Route every color-input interaction to ColorLabs in the capture phase. */
    function blockNativeColorInput(e){
      const inp = e.target && e.target.closest ? e.target.closest('input[type=\"color\"]') : null;
      if(!inp) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const id = ensureColorId(inp);
      const btn = document.getElementById(id + '_btn');
      window.openColorChooser(id, btn || null);
    }
    document.addEventListener('pointerdown', blockNativeColorInput, true);
    document.addEventListener('mousedown', blockNativeColorInput, true);
    document.addEventListener('click', function(e){
      const inp = e.target && e.target.closest ? e.target.closest('input[type=\"color\"]') : null;
      if(!inp) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);

    scanColorInputs(document);
    const observer = new MutationObserver(function(mutations){
      for(const m of mutations){
        for(const node of m.addedNodes){
          if(node.nodeType === 1) scanColorInputs(node);
        }
      }
    });
    observer.observe(document.documentElement, {childList:true, subtree:true});
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
/* ════════════════════════════════════════════════════════════════ */

/* ════════════════════════════════════════════════════════════════
   ACTION CONFIRMATION  — ColorLabs actionconfirmation1.html integration
   ════════════════════════════════════════════════════════════════ */
(function(){
  const AC_URL = 'https://mahi902.github.io/Oryn/tools/colorlabs/actionconfirmation1.html';
  let _acCallback = null;

  /* Theme helper */
  function _acTheme(){
    return document.body.classList.contains('dark') ? 'dark' : 'light';
  }

  /* Build iframe URL from options */
  function _acBuildUrl(opts){
    const parts = ['theme=' + _acTheme()];
    if (opts.confirmation)
      parts.push('confirmation=' + encodeURIComponent(opts.confirmation));
    if (opts.continuetxt)
      parts.push('continuetxt=' + encodeURIComponent(opts.continuetxt));
    if (opts.confirmationrequirement)
      parts.push('confirmationrequirement=' + encodeURIComponent(opts.confirmationrequirement));
    if (opts.actioncomplete)
      parts.push('actioncomplete=' + encodeURIComponent(opts.actioncomplete));
    if (opts.donebtntxt)
      parts.push('donebtntxt=' + encodeURIComponent(opts.donebtntxt));
    return AC_URL + '#' + parts.join('|');
  }

  /* Open overlay */
  window.openActionConfirmation = function(opts){
    _acCallback = opts.onConfirmed || null;
    const frame = document.getElementById('acFrame');
    frame.src = _acBuildUrl(opts);
    document.getElementById('acOverlay').classList.add('open');
  };

  /* Close overlay */
  function _acClose(){
    document.getElementById('acOverlay').classList.remove('open');
    // Slight delay before clearing src to let the close animation finish
    setTimeout(() => { document.getElementById('acFrame').src = ''; }, 200);
    _acCallback = null;
  }

  /* Backdrop click closes */
  window.acOverlayClick = function(e){
    if (e.target === document.getElementById('acOverlay')) _acClose();
  };

  /* Listen for postMessage from iframe */
  window.addEventListener('message', function(ev){
    if (!ev.data || typeof ev.data !== 'object') return;
    if (ev.data.type === 'ac-confirmed'){
      const cb = _acCallback;
      _acClose();
      if (typeof cb === 'function') cb();
    } else if (ev.data.type === 'ac-cancelled'){
      _acClose();
    }
  });

  /* Hash-change fallback (same-origin) */
  const frame = document.getElementById('acFrame');
  if (frame){
    frame.addEventListener('load', function(){
      try {
        const h = frame.contentWindow.location.hash;
        if (h === '#action'){
          const cb = _acCallback;
          _acClose();
          if (typeof cb === 'function') cb();
        } else if (h === '#cancel'){
          _acClose();
        }
      } catch(e) {}
    });
  }

  /* Escape key closes */
  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape' && document.getElementById('acOverlay').classList.contains('open')){
      _acClose();
    }
  });
})();
/* ════════════════════════════════════════════════════════════════ */

/* ════════════════════════════════════════════════════════════════
   INSERT DRAW  — ColorLabs draw1.html integration
   ════════════════════════════════════════════════════════════════ */
(function(){
  const DRAW_URL = 'https://mahi902.github.io/Oryn/tools/colorlabs/draw1.html';

  function _drawTheme(){
    return document.body.classList.contains('dark') ? 'dark' : 'light';
  }

  /* Open — save caret with the standard saveRange() */
  window.openDrawOverlay = function(){
    saveRange();
    const frame = document.getElementById('drawFrame');
    frame.src = DRAW_URL + '#theme=' + _drawTheme() + '|title=Insert+Draw';
    openMdl('drawOverlay');
  };

  /* Close — shared closeMdl, plus unload the iframe once the close animation finishes */
  window.closeDrawOverlay = function(){
    closeMdl('drawOverlay');
    setTimeout(() => { document.getElementById('drawFrame').src = ''; }, 200);
  };

  /* Insert the drawing — same pipeline as insertImage() */
  function _drawInsert(dataUrl){
    const img = makeImg(dataUrl);
    img.style.maxWidth = '100%';
    img.style.height = 'auto';
    restoreRange();
    insertAtCursor(img);
    closeDrawOverlay();
    scheduleAutoSave();
  }

  /* postMessage from iframe */
  window.addEventListener('message', function(ev){
    if (!ev.data || typeof ev.data !== 'object') return;
    if (ev.data.type === 'draw-done'){
      _drawInsert(ev.data.dataUrl);
    } else if (ev.data.type === 'draw-cancelled'){
      closeDrawOverlay();
    }
  });

  /* Escape key */
  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape' && document.getElementById('drawOverlay').classList.contains('open')){
      closeDrawOverlay();
    }
  });
})();
/* ════════════════════════════════════════════════════════════════ */

/* ════ INSERT MIND MAP ════ */
(function(){
  const $=id=>document.getElementById(id), ROOT='n1';
  let S, hist=[], fut=[], pan={x:0,y:0}, z=1, sel=null, editing=false, inited=false, linking=null, AC='#2563eb';
  const stage=$('mmStage'), svg=$('mmSvg'), tools=$('mmTools'), hint=$('mmHint'), HINT0=hint.textContent;
  const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  /* solid accent colour (--ui-accent is a gradient, so resolve a real colour for SVG / canvas) */
  function accent(){try{const p=document.createElement('i');p.style.cssText='position:fixed;left:-99px;color:var(--ui-link)';document.body.appendChild(p);const c=getComputedStyle(p).color;p.remove();if(c&&!/^rgba\(0, 0, 0, 0\)$/.test(c))AC=c}catch(e){}return AC}
  function ink(c){const m=/^#?([0-9a-f]{6})$/i.exec((c||'').trim());if(!m)return '#1e293b';const v=parseInt(m[1],16),r=v>>16,g=(v>>8)&255,b=v&255;return (0.299*r+0.587*g+0.114*b)>150?'#1e293b':'#ffffff'}
  const hasL=(a,b)=>S.l.findIndex(p=>(p[0]===a&&p[1]===b)||(p[0]===b&&p[1]===a));
  function lpath(a,b){let sx,sy,ex,ey,c1x,c1y,c2x,c2y;
    if(Math.abs(b.x-a.x)>=(a.w+b.w)/2){const d=b.x>=a.x?1:-1;sx=a.x+d*a.w/2;sy=a.y;ex=b.x-d*b.w/2;ey=b.y;const mx=(sx+ex)/2;c1x=mx;c1y=sy;c2x=mx;c2y=ey}
    else{const d=b.y>=a.y?1:-1;sx=a.x;sy=a.y+d*a.h/2;ex=b.x;ey=b.y-d*b.h/2;const my=(sy+ey)/2;c1x=sx;c1y=my;c2x=ex;c2y=my}
    return {sx,sy,ex,ey,c1x,c1y,c2x,c2y}}
  const wrap=t=>{const w=(t||' ').split(/\s+/),L=[];let c='';w.forEach(x=>{if((c+' '+x).trim().length>20&&c){L.push(c);c=x}else c=(c+' '+x).trim()});L.push(c);return L};
  function meas(n){n.l=wrap(n.t);const m=Math.max(...n.l.map(s=>s.length));n.w=Math.max(96,m*8.2+34);n.h=n.l.length*19+22}
  function reset(){S={n:{n1:{id:'n1',t:'Central idea',x:0,y:0,p:null,c:''}},id:1,l:[]};meas(S.n.n1);hist=[];fut=[];sel=ROOT;stopLink()}
  const snap=()=>{hist.push(JSON.stringify(S));if(hist.length>60)hist.shift();fut=[];btns()};
  function restore(j){S=JSON.parse(j);S.l=S.l||[];Object.values(S.n).forEach(meas);if(!S.n[sel])sel=ROOT;stopLink()}
  function btns(){$('mmUndo').disabled=!hist.length;$('mmRedo').disabled=!fut.length}
  const kids=(id,side)=>Object.values(S.n).filter(k=>k.p===id).filter((k,i)=>side==null||((i%2===0)===(side>0)));
  const H=id=>{const k=kids(id);return Math.max(S.n[id].h+16,k.reduce((a,c)=>a+H(c.id),0))};
  function place(id,list,dir){const n=S.n[id];let y=n.y-list.reduce((a,c)=>a+H(c.id),0)/2;list.forEach(k=>{const h=H(k.id);k.x=n.x+dir*(n.w/2+56+k.w/2);k.y=y+h/2;y+=h;place(k.id,kids(k.id),dir)})}
  function layout(){const r=S.n[ROOT];r.x=0;r.y=0;place(ROOT,kids(ROOT,1),1);place(ROOT,kids(ROOT,-1),-1)}
  function fit(){const a=Object.values(S.n);let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;a.forEach(n=>{x0=Math.min(x0,n.x-n.w/2);x1=Math.max(x1,n.x+n.w/2);y0=Math.min(y0,n.y-n.h/2);y1=Math.max(y1,n.y+n.h/2)});
    const W=stage.clientWidth,Hh=stage.clientHeight;z=Math.max(.2,Math.min(1.2,(W-60)/(x1-x0),(Hh-60)/(y1-y0)));pan.x=W/2-(x0+x1)/2*z;pan.y=Hh/2-(y0+y1)/2*z;draw()}
  function draw(){
    let s='<g transform="translate('+pan.x+' '+pan.y+') scale('+z+')">';
    const A=Object.values(S.n);
    A.forEach(n=>{if(!n.p)return;const p=S.n[n.p],d=n.x>=p.x?1:-1,sx=p.x+d*p.w/2,ex=n.x-d*n.w/2,mx=(sx+ex)/2;
      s+='<path d="M'+sx+' '+p.y+'C'+mx+' '+p.y+' '+mx+' '+n.y+' '+ex+' '+n.y+'" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>'});
    const ac=accent();
    S.l.forEach(p=>{const a=S.n[p[0]],b=S.n[p[1]];if(!a||!b)return;const q=lpath(a,b);
      s+='<path d="M'+q.sx+' '+q.sy+'C'+q.c1x+' '+q.c1y+' '+q.c2x+' '+q.c2y+' '+q.ex+' '+q.ey+'" fill="none" stroke="'+ac+'" stroke-width="2" stroke-dasharray="7 5" stroke-linecap="round" opacity=".85"/>'});
    A.forEach(n=>{const root=!n.p,f=n.c||(root?ac:'var(--ui-shell)'),tc=n.c?ink(n.c):(root?'#fff':'var(--ui-text)'),on=n.id===sel||n.id===linking;
      s+='<g data-id="'+n.id+'"><rect x="'+(n.x-n.w/2)+'" y="'+(n.y-n.h/2)+'" width="'+n.w+'" height="'+n.h+'" rx="14" style="fill:'+f+';stroke:'+(on?ac:'#cbd5e1')+'" stroke-width="'+(on?3:1.5)+'" filter="drop-shadow(0 2px 4px rgba(0,0,0,.1))"/>';
      n.l.forEach((l,i)=>{s+='<text x="'+n.x+'" y="'+(n.y-(n.l.length-1)*9.5+i*19+5)+'" text-anchor="middle" style="fill:'+tc+'">'+esc(l)+'</text>'});s+='</g>'});
    svg.innerHTML=s+'</g>';
    stage.style.backgroundSize=(22*z)+'px '+(22*z)+'px';stage.style.backgroundPosition=pan.x+'px '+pan.y+'px';
    $('mmZv').textContent=Math.round(z*100)+'%';place_tools()}
  function place_tools(){const n=sel&&S.n[sel];if(!n||editing||linking){tools.classList.remove('on');return}
    tools.classList.add('on');const W=stage.clientWidth,tw=tools.offsetWidth||190,sx=n.x*z+pan.x,top=(n.y-n.h/2)*z+pan.y-48;
    tools.style.left=Math.max(6,Math.min(W-tw-6,sx-tw/2))+'px';tools.style.top=(top<6?(n.y+n.h/2)*z+pan.y+10:top)+'px';
    tools.querySelector('[data-a=del]').style.display=sel===ROOT?'none':''}
  function add(parent,startEdit){snap();const id='n'+(++S.id),n={id,t:'New idea',x:0,y:0,p:parent,c:''};meas(n);S.n[id]=n;layout();sel=id;draw();if(startEdit)edit()}
  function del(){if(!sel||sel===ROOT)return;snap();const go=i=>Object.values(S.n).filter(k=>k.p===i).forEach(k=>go(k.id));const rm=i=>{Object.values(S.n).filter(k=>k.p===i).forEach(k=>rm(k.id));delete S.n[i]};const p=S.n[sel].p;rm(sel);S.l=S.l.filter(q=>S.n[q[0]]&&S.n[q[1]]);sel=p;layout();draw()}
  function edit(){const n=S.n[sel];if(!n)return;stopLink();editing=true;tools.classList.remove('on');
    const i=document.createElement('input');i.className='mm-input';i.value=n.t;i.style.left=(n.x*z+pan.x)+'px';i.style.top=(n.y*z+pan.y)+'px';i.style.width=Math.max(150,n.w*z)+'px';stage.appendChild(i);i.focus();i.select();
    let done=false;const fin=ok=>{if(done)return;done=true;const v=i.value.trim();if(ok&&v&&v!==n.t){snap();n.t=v;meas(n);layout()}i.remove();editing=false;draw()};
    i.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter')fin(true);else if(e.key==='Escape')fin(false)};i.onblur=()=>fin(true)}
  function startLink(){if(!sel||!S.n[sel])return;linking=sel;tools.classList.remove('on');hint.textContent='Tap another node to link it · tap a linked node to unlink · tap empty space to cancel';draw()}
  function stopLink(){if(linking===null)return;linking=null;hint.textContent=HINT0}
  function toggleLink(to){const a=linking,i=hasL(a,to);snap();if(i>=0)S.l.splice(i,1);else S.l.push([a,to]);stopLink();sel=to;draw()}
  function pickColor(){const n=S.n[sel];if(!n)return;const id=sel,cur=n.c||'#fde68a';
    window.__mmColor=(i,hex)=>{if(!S.n[id])return;snap();S.n[id].c=hex;draw()};
    const fake={querySelector:()=>({style:{background:cur}})};
    if(typeof window.openColorChooserDynamic==='function')window.openColorChooserDynamic(fake,'__mmColor',0)}
  /* pointers: mouse + touch + pen */
  const P=new Map();let drag=null,pinch=null,moved=false,lastTap={id:null,t:0};
  svg.addEventListener('pointerdown',e=>{if(editing)return;svg.setPointerCapture(e.pointerId);P.set(e.pointerId,{x:e.clientX,y:e.clientY});moved=false;
    if(P.size===2){const[a,b]=[...P.values()];pinch={d:Math.hypot(a.x-b.x,a.y-b.y),z};drag=null;return}
    const g=e.target.closest('[data-id]'),r=stage.getBoundingClientRect();
    if(linking){const to=g&&g.dataset.id;P.clear();drag=null;if(to&&to!==linking)toggleLink(to);else{stopLink();draw()}return}
    if(g){sel=g.dataset.id;const n=S.n[sel];drag={k:'node',ox:(e.clientX-r.left-pan.x)/z-n.x,oy:(e.clientY-r.top-pan.y)/z-n.y,snapped:false}}
    else drag={k:'pan',sx:e.clientX-pan.x,sy:e.clientY-pan.y};draw()});
  svg.addEventListener('pointermove',e=>{if(!P.has(e.pointerId))return;const r=stage.getBoundingClientRect();P.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pinch&&P.size===2){const[a,b]=[...P.values()],nz=Math.max(.2,Math.min(3,pinch.z*Math.hypot(a.x-b.x,a.y-b.y)/pinch.d)),mx=(a.x+b.x)/2-r.left,my=(a.y+b.y)/2-r.top,wx=(mx-pan.x)/z,wy=(my-pan.y)/z;z=nz;pan.x=mx-wx*z;pan.y=my-wy*z;moved=true;draw();return}
    if(!drag)return;
    if(drag.k==='node'){const n=S.n[sel],nx=(e.clientX-r.left-pan.x)/z-drag.ox,ny=(e.clientY-r.top-pan.y)/z-drag.oy;
      if(!moved&&Math.hypot(nx-n.x,ny-n.y)*z<5)return;if(!drag.snapped){snap();drag.snapped=true}moved=true;n.x=nx;n.y=ny}
    else{const nx=e.clientX-drag.sx,ny=e.clientY-drag.sy;if(!moved&&Math.hypot(nx-pan.x,ny-pan.y)<4)return;moved=true;pan.x=nx;pan.y=ny}
    draw()});
  const up=e=>{if(!P.has(e.pointerId))return;P.delete(e.pointerId);if(P.size<2)pinch=null;
    if(!moved&&drag&&P.size===0){if(drag.k==='node'){const t=Date.now();if(lastTap.id===sel&&t-lastTap.t<350){lastTap.id=null;edit();return}lastTap={id:sel,t}}else{sel=null;draw()}}
    if(!P.size)drag=null};
  svg.addEventListener('pointerup',up);svg.addEventListener('pointercancel',up);
  svg.addEventListener('wheel',e=>{e.preventDefault();const r=stage.getBoundingClientRect(),mx=e.clientX-r.left,my=e.clientY-r.top,nz=Math.max(.2,Math.min(3,z*(e.deltaY<0?1.1:.91))),wx=(mx-pan.x)/z,wy=(my-pan.y)/z;z=nz;pan.x=mx-wx*z;pan.y=my-wy*z;draw()},{passive:false});
  /* toolbars */
  tools.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(!b)return;const a=b.dataset.a;
    if(a==='child')add(sel,true);else if(a==='sib')add(S.n[sel].p||sel,true);else if(a==='edit')edit();else if(a==='del')del();
    else if(a==='link')startLink();
    else if(a==='color')pickColor()});
  $('mmUndo').onclick=()=>{if(!hist.length)return;fut.push(JSON.stringify(S));restore(hist.pop());btns();draw()};
  $('mmRedo').onclick=()=>{if(!fut.length)return;hist.push(JSON.stringify(S));restore(fut.pop());btns();draw()};
  $('mmLayout').onclick=()=>{snap();layout();fit()};$('mmFit').onclick=fit;
  const zoomC=f=>{const W=stage.clientWidth/2,Hh=stage.clientHeight/2,wx=(W-pan.x)/z,wy=(Hh-pan.y)/z;z=Math.max(.2,Math.min(3,z*f));pan.x=W-wx*z;pan.y=Hh-wy*z;draw()};
  $('mmZi').onclick=()=>zoomC(1.2);$('mmZo').onclick=()=>zoomC(1/1.2);
  $('mmClear').onclick=()=>{if(Object.keys(S.n).length>1&&!confirm('Start over with an empty mind map?'))return;reset();layout();fit();btns()};
  document.addEventListener('keydown',e=>{if(!$('mindmapOverlay').classList.contains('open')||editing||!sel)return;if(linking){if(e.key==='Escape'){e.stopImmediatePropagation();stopLink();draw()}return}
    if(e.key==='Tab'){e.preventDefault();add(sel,true)}else if(e.key==='Enter'){e.preventDefault();add(S.n[sel].p||sel,true)}
    else if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();del()}else if(e.key==='F2'){edit()}
    else if((e.ctrlKey||e.metaKey)&&e.key==='z'){e.preventDefault();$('mmUndo').click()}else if((e.ctrlKey||e.metaKey)&&e.key==='y'){e.preventDefault();$('mmRedo').click()}});
  new ResizeObserver(()=>{if($('mindmapOverlay').classList.contains('open'))draw()}).observe(stage);
  /* export to PNG (transparent) */
  function png(){const A=Object.values(S.n);let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;A.forEach(n=>{x0=Math.min(x0,n.x-n.w/2);x1=Math.max(x1,n.x+n.w/2);y0=Math.min(y0,n.y-n.h/2);y1=Math.max(y1,n.y+n.h/2)});
    const pd=30,sc=2,c=document.createElement('canvas');c.width=(x1-x0+pd*2)*sc;c.height=(y1-y0+pd*2)*sc;const g=c.getContext('2d');g.scale(sc,sc);g.translate(pd-x0,pd-y0);
    const ac=accent();
    g.lineWidth=2;g.lineCap='round';g.strokeStyle='#94a3b8';
    A.forEach(n=>{if(!n.p)return;const p=S.n[n.p],d=n.x>=p.x?1:-1,sx=p.x+d*p.w/2,ex=n.x-d*n.w/2,mx=(sx+ex)/2;g.beginPath();g.moveTo(sx,p.y);g.bezierCurveTo(mx,p.y,mx,n.y,ex,n.y);g.stroke()});
    g.setLineDash([7,5]);g.strokeStyle=ac;
    S.l.forEach(p=>{const a=S.n[p[0]],b=S.n[p[1]];if(!a||!b)return;const q=lpath(a,b);g.beginPath();g.moveTo(q.sx,q.sy);g.bezierCurveTo(q.c1x,q.c1y,q.c2x,q.c2y,q.ex,q.ey);g.stroke()});
    g.setLineDash([]);g.strokeStyle='#94a3b8';
    g.font='500 14px '+getComputedStyle(document.body).fontFamily;g.textAlign='center';g.textBaseline='middle';
    A.forEach(n=>{g.save();g.shadowColor='rgba(0,0,0,.12)';g.shadowBlur=6;g.shadowOffsetY=2;g.fillStyle=n.c||(n.p?'#fff':ac);g.beginPath();g.roundRect(n.x-n.w/2,n.y-n.h/2,n.w,n.h,14);g.fill();g.restore();
      g.strokeStyle='#cbd5e1';g.lineWidth=1.5;g.stroke();g.fillStyle=n.c?ink(n.c):(n.p?'#1e293b':'#fff');n.l.forEach((l,i)=>g.fillText(l,n.x,n.y-(n.l.length-1)*9.5+i*19))});
    return c.toDataURL('image/png')}
  $('mmInsert').onclick=()=>{sel=null;const url=png();restoreRange();const img=makeImg(url);img.style.maxWidth='100%';img.style.height='auto';insertAtCursor(img);window.closeMindmapOverlay();reset();scheduleAutoSave()};
  window.openMindmapOverlay=function(){saveRange();if(!S)reset();accent();openMdl('mindmapOverlay');if(!inited){inited=true;layout()}setTimeout(()=>{fit();btns()},60)};
  window.closeMindmapOverlay=function(){editing=false;stopLink();closeMdl('mindmapOverlay')};
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!editing&&!linking&&$('mindmapOverlay').classList.contains('open'))window.closeMindmapOverlay()});
  reset();
})();

/* ════ INSERT GRAPH ════ */
(function(){
  const $=id=>document.getElementById(id);
  const stage=$('gmStage'),cv=$('gmCanvas'),ctx=cv.getContext('2d'),tip=$('gmTip');
  const BASE=20;
  let pts=[],col={line:'#2563eb',pt:'#2563eb',fill:'#2563eb'};const CIN={line:'gmCLine',pt:'gmCPt',fill:'gmCFill'};
  let V={ox:0,oy:0,s:BASE},W=0,H=0,hover=-1,ready=false,ar='auto';
  const O=()=>({conn:$('gmConn').checked,fill:$('gmFill').checked,lbl:$('gmPtLbl').checked,grid:$('gmGrid').checked,nums:$('gmNums').checked,
    px:$('gmPX').checked,nx:$('gmNX').checked,py:$('gmPY').checked,ny:$('gmNY').checked,
    mpx:num('gmMPX'),mnx:num('gmMNX'),mpy:num('gmMPY'),mny:num('gmMNY'),freq:num('gmFreq'),
    lw:Math.max(1,num('gmLw')||2.5),ps:Math.max(2,num('gmPs')||5),xl:$('gmXl').value.trim()||'x',yl:$('gmYl').value.trim()||'y'});
  function num(id){const v=parseFloat($(id).value);return isFinite(v)?Math.abs(v):null}
  const fmt=n=>{const r=Math.round(n*1e6)/1e6;return String(r)};
  const rgba=(h,a)=>{const m=/^#?([0-9a-f]{6})$/i.exec(h||'');if(!m)return 'rgba(37,99,235,'+a+')';const v=parseInt(m[1],16);return 'rgba('+(v>>16)+','+((v>>8)&255)+','+(v&255)+','+a+')'};
  function nice(minUnits){const p=Math.pow(10,Math.floor(Math.log10(minUnits))),f=minUnits/p;return (f<=1?1:f<=2?2:f<=5?5:10)*p}
  const toX=x=>V.ox+x*V.s,toY=y=>V.oy-y*V.s,fromX=c=>(c-V.ox)/V.s,fromY=c=>(V.oy-c)/V.s;

  /* ── core renderer (used for the live view and the export) ── */
  function render(c,w,h,o,exporting){
    c.clearRect(0,0,w,h);
    const xmin=fromX(0),xmax=fromX(w),ymax=fromY(0),ymin=fromY(h);
    const xhi=o.mpx!=null?Math.min(xmax,o.mpx):xmax, xlo=o.mnx!=null?Math.max(xmin,-o.mnx):xmin;
    const yhi=o.mpy!=null?Math.min(ymax,o.mpy):ymax, ylo=o.mny!=null?Math.max(ymin,-o.mny):ymin;
    const g=nice(26/V.s), lstep=o.freq?o.freq:nice(54/V.s);
    c.save();c.beginPath();
    const cx0=toX(xlo),cx1=toX(xhi),cy0=toY(yhi),cy1=toY(ylo);
    c.rect(cx0,cy0,cx1-cx0,cy1-cy0);c.clip();
    /* grid */
    if(o.grid){c.strokeStyle='rgba(148,163,184,.30)';c.lineWidth=1;c.beginPath();
      for(let i=Math.ceil(xlo/g);i<=Math.floor(xhi/g);i++){if(!i)continue;const x=Math.round(toX(i*g))+.5;c.moveTo(x,cy0);c.lineTo(x,cy1)}
      for(let i=Math.ceil(ylo/g);i<=Math.floor(yhi/g);i++){if(!i)continue;const y=Math.round(toY(i*g))+.5;c.moveTo(cx0,y);c.lineTo(cx1,y)}
      c.stroke()}
    /* fill + line */
    if(o.conn&&o.fill&&pts.length>=3){c.beginPath();pts.forEach((p,i)=>i?c.lineTo(toX(p.x),toY(p.y)):c.moveTo(toX(p.x),toY(p.y)));c.closePath();c.fillStyle=rgba(col.fill,.25);c.fill()}
    c.restore();
    /* axes */
    c.strokeStyle='#64748b';c.lineWidth=2;c.lineCap='round';c.beginPath();
    if(o.px&&xhi>0){c.moveTo(toX(Math.max(0,xlo)),V.oy);c.lineTo(toX(xhi),V.oy)}
    if(o.nx&&xlo<0){c.moveTo(toX(Math.min(0,xhi)),V.oy);c.lineTo(toX(xlo),V.oy)}
    if(o.py&&yhi>0){c.moveTo(V.ox,toY(Math.max(0,ylo)));c.lineTo(V.ox,toY(yhi))}
    if(o.ny&&ylo<0){c.moveTo(V.ox,toY(Math.min(0,yhi)));c.lineTo(V.ox,toY(ylo))}
    c.stroke();
    /* arrowheads + axis titles */
    c.fillStyle='#64748b';c.font='600 12px Inter,system-ui,sans-serif';
    const ar=(x,y,a)=>{c.save();c.translate(x,y);c.rotate(a);c.beginPath();c.moveTo(0,0);c.lineTo(-8,-4);c.lineTo(-8,4);c.closePath();c.fill();c.restore()};
    if(o.px&&xhi>0&&toX(xhi)<=w+1){ar(toX(xhi),V.oy,0);c.textAlign='right';c.textBaseline='bottom';c.fillText(o.xl,Math.min(w-6,toX(xhi)-12),Math.min(h-4,Math.max(14,V.oy-8)))}
    if(o.py&&yhi>0&&toY(yhi)>=-1){ar(V.ox,toY(yhi),-Math.PI/2);c.textAlign='left';c.textBaseline='top';c.fillText(o.yl,Math.max(4,Math.min(w-30,V.ox+10)),Math.max(4,toY(yhi)+10))}
    /* numbers + ticks */
    if(o.nums){c.fillStyle='#64748b';c.font='11px Inter,system-ui,sans-serif';c.strokeStyle='#64748b';c.lineWidth=1.5;
      const ly=Math.min(h-14,Math.max(6,V.oy)),lx=Math.min(w-4,Math.max(32,V.ox));
      c.textAlign='center';c.textBaseline='top';
      for(let i=Math.ceil(xlo/lstep);i<=Math.floor(xhi/lstep);i++){if(!i)continue;const v=i*lstep;if((v>0&&!o.px)||(v<0&&!o.nx))continue;const x=toX(v);if(x<4||x>w-4)continue;
        c.beginPath();c.moveTo(x,V.oy-3);c.lineTo(x,V.oy+3);c.stroke();c.fillText(fmt(v),x,ly+6)}
      c.textAlign='right';c.textBaseline='middle';
      for(let i=Math.ceil(ylo/lstep);i<=Math.floor(yhi/lstep);i++){if(!i)continue;const v=i*lstep;if((v>0&&!o.py)||(v<0&&!o.ny))continue;const y=toY(v);if(y<8||y>h-8)continue;
        c.beginPath();c.moveTo(V.ox-3,y);c.lineTo(V.ox+3,y);c.stroke();c.fillText(fmt(v),lx-7,y)}
      c.textAlign='right';c.textBaseline='top';if(V.ox>0&&V.ox<w&&V.oy>0&&V.oy<h)c.fillText('0',V.ox-6,V.oy+6)}
    /* connecting line */
    if(o.conn&&pts.length>1){c.beginPath();c.strokeStyle=col.line;c.lineWidth=o.lw;c.lineJoin='round';c.lineCap='round';
      pts.forEach((p,i)=>i?c.lineTo(toX(p.x),toY(p.y)):c.moveTo(toX(p.x),toY(p.y)));c.stroke()}
    /* points */
    pts.forEach((p,i)=>{const x=toX(p.x),y=toY(p.y);c.beginPath();c.arc(x,y,o.ps+(!exporting&&i===hover?2:0),0,Math.PI*2);
      c.fillStyle=(!exporting&&i===hover)?'#dc2626':col.pt;c.fill();c.strokeStyle='#fff';c.lineWidth=2;c.stroke();
      if(o.lbl){c.fillStyle='#475569';c.font='11px Inter,system-ui,sans-serif';c.textAlign='left';c.textBaseline='bottom';c.fillText('('+fmt(p.x)+', '+fmt(p.y)+')',x+o.ps+3,y-o.ps)}});
  }
  function draw(){if(!W||!H)return;render(ctx,W,H,O(),false)}
  function ratio(){if(ar==='auto')return 0;if(ar==='custom'){const a=parseFloat($('gmRw').value),b=parseFloat($('gmRh').value);return a>0&&b>0?a/b:0}const[a,b]=ar.split(':').map(Number);return a/b}
  let lastKey='';
  function size(){const fr=stage,cs=getComputedStyle(fr),pl=parseFloat(cs.paddingLeft)||0,pr=parseFloat(cs.paddingRight)||0;
    const aw=fr.clientWidth-pl-pr;if(aw<40)return;
    const mob=matchMedia('(max-width:720px),(orientation:portrait)').matches,mh=mob?Math.min(innerHeight*.32,260):Math.min(innerHeight*.58,440),q=ratio();
    let w=aw,h=mh;if(q){w=Math.min(aw,mh*q);h=w/q}
    w=Math.max(80,Math.floor(w));h=Math.max(60,Math.floor(h));
    const key=w+'x'+h+'|'+ar+'|'+q;if(key===lastKey)return;lastKey=key;
    const d=window.devicePixelRatio||1,ow=W,oh=H;
    cv.style.width=w+'px';cv.style.height=h+'px';
    W=w;H=h;cv.width=Math.round(W*d);cv.height=Math.round(H*d);ctx.setTransform(d,0,0,d,0,0);
    if(!ready||!ow){V.ox=W/2;V.oy=H/2;ready=true}else{V.ox+=(W-ow)/2;V.oy+=(H-oh)/2}
    $('gmSizeNote').textContent=q?(ar==='custom'?($('gmRw').value+':'+$('gmRh').value):ar):'fills preview';draw()}
  new ResizeObserver(()=>{if($('graphMdl').classList.contains('open'))size()}).observe(stage);

  /* ── points ── */
  function list(){const L=$('gmList');$('gmCount').textContent=pts.length?pts.length:'';
    if(!pts.length){L.innerHTML='<div class="gm-empty">No points yet.</div>';return}
    L.innerHTML=pts.map((p,i)=>'<div class="gm-pt"><input type="number" class="gm-in" data-i="'+i+'" data-k="x" value="'+fmt(p.x)+'" step="any"><input type="number" class="gm-in" data-i="'+i+'" data-k="y" value="'+fmt(p.y)+'" step="any"><button type="button" data-d="'+i+'" title="Remove"><span class="material-symbols-outlined">close</span></button></div>').join('')}
  $('gmList').addEventListener('input',e=>{const t=e.target;if(!t.dataset.k)return;const v=parseFloat(t.value);if(isFinite(v)){pts[+t.dataset.i][t.dataset.k]=v;draw()}});
  $('gmList').addEventListener('click',e=>{const b=e.target.closest('[data-d]');if(!b)return;pts.splice(+b.dataset.d,1);list();draw()});
  function addPt(x,y){pts.push({x,y});list();draw();const L=$('gmList');L.scrollTop=L.scrollHeight}
  $('gmAdd').onclick=()=>{const x=parseFloat($('gmX').value),y=parseFloat($('gmY').value);if(!isFinite(x)||!isFinite(y))return;addPt(x,y);$('gmX').value='';$('gmY').value='';$('gmX').focus()};
  [$('gmX'),$('gmY')].forEach(i=>i.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();if(i===$('gmX')&&$('gmY').value==='')$('gmY').focus();else $('gmAdd').click()}}));
  $('gmInvert').onclick=()=>{pts=pts.map(p=>({x:-p.x,y:-p.y}));list();draw()};
  $('gmClear').onclick=()=>{if(pts.length>2&&!confirm('Remove all points?'))return;pts=[];list();draw()};

  /* ── settings ── */
  const SIDE=document.querySelector('#graphMdl .scf-ed-panel');SIDE.addEventListener('input',draw);SIDE.addEventListener('change',draw);
  SIDE.addEventListener('keydown',e=>e.stopPropagation());
  Object.keys(CIN).forEach(k=>$(CIN[k]).addEventListener('input',e=>{col[k]=e.target.value;const sw=$(CIN[k]+'_btn');if(sw)sw.querySelector('.cc-swatch-fill').style.background=e.target.value;draw()}));

  /* ── view: pan / pinch / wheel / dbl-tap ── */
  const P=new Map();let pan=null,pinch=null,moved=false,lastTap=0,lastTapPos=null;
  const rel=e=>{const r=cv.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}};
  function zoomAt(mx,my,f){const wx=fromX(mx),wy=fromY(my);V.s=Math.max(2,Math.min(4000,V.s*f));V.ox=mx-wx*V.s;V.oy=my+wy*V.s;draw()}
  cv.addEventListener('pointerdown',e=>{cv.setPointerCapture(e.pointerId);const p=rel(e);P.set(e.pointerId,p);moved=false;
    if(P.size===2){const[a,b]=[...P.values()];pinch={d:Math.hypot(a.x-b.x,a.y-b.y),s:V.s};pan=null;return}
    pan={x:p.x-V.ox,y:p.y-V.oy};cv.classList.add('drag')});
  cv.addEventListener('pointermove',e=>{const p=rel(e);
    if(P.has(e.pointerId)){P.set(e.pointerId,p);
      if(pinch&&P.size===2){const[a,b]=[...P.values()],ns=Math.max(2,Math.min(4000,pinch.s*Math.hypot(a.x-b.x,a.y-b.y)/pinch.d)),mx=(a.x+b.x)/2,my=(a.y+b.y)/2,wx=fromX(mx),wy=fromY(my);V.s=ns;V.ox=mx-wx*ns;V.oy=my+wy*ns;moved=true;draw();return}
      if(pan){const nx=p.x-pan.x,ny=p.y-pan.y;if(!moved&&Math.hypot(nx-V.ox,ny-V.oy)<4)return;moved=true;V.ox=nx;V.oy=ny;draw();return}}
    if(e.pointerType==='mouse'){tip.style.display='block';tip.style.left=Math.min(stage.clientWidth-110,cv.offsetLeft+p.x+14)+'px';tip.style.top=Math.min(stage.clientHeight-28,cv.offsetTop+p.y+14)+'px';tip.textContent='('+fmt(Math.round(fromX(p.x)*100)/100)+', '+fmt(Math.round(fromY(p.y)*100)/100)+')';
      let f=-1;for(let i=0;i<pts.length;i++)if(Math.hypot(p.x-toX(pts[i].x),p.y-toY(pts[i].y))<9){f=i;break}
      if(f!==hover){hover=f;draw()}}});
  const up=e=>{if(!P.has(e.pointerId))return;const p=P.get(e.pointerId);P.delete(e.pointerId);if(P.size<2)pinch=null;
    if(!P.size){pan=null;cv.classList.remove('drag');
      if(!moved){const t=Date.now();if(t-lastTap<350&&lastTapPos&&Math.hypot(p.x-lastTapPos.x,p.y-lastTapPos.y)<22){lastTap=0;addPt(Math.round(fromX(p.x)*10)/10,Math.round(fromY(p.y)*10)/10)}else{lastTap=t;lastTapPos=p}}}};
  cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
  cv.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse'){tip.style.display='none';if(hover!==-1){hover=-1;draw()}}});
  cv.addEventListener('wheel',e=>{e.preventDefault();const p=rel(e);zoomAt(p.x,p.y,e.deltaY<0?1.12:1/1.12)},{passive:false});
  $('gmZi').onclick=()=>zoomAt(W/2,H/2,1.25);$('gmZo').onclick=()=>zoomAt(W/2,H/2,1/1.25);
  function fit(){if(!W)return;if(!pts.length){V.s=BASE;V.ox=W/2;V.oy=H/2;draw();return}
    let x0=Math.min(0,...pts.map(p=>p.x)),x1=Math.max(0,...pts.map(p=>p.x)),y0=Math.min(0,...pts.map(p=>p.y)),y1=Math.max(0,...pts.map(p=>p.y));
    if(x1===x0){x0-=1;x1+=1}if(y1===y0){y0-=1;y1+=1}
    const s=Math.max(2,Math.min(4000,Math.min((W-90)/(x1-x0),(H-90)/(y1-y0))));V.s=s;V.ox=W/2-(x0+x1)/2*s;V.oy=H/2+(y0+y1)/2*s;draw()}
  $('gmFit').onclick=fit;
  $('gmChips').addEventListener('click',e=>{const b=e.target.closest('[data-r]');if(!b)return;ar=b.dataset.r;$('gmChips').querySelectorAll('.sm-chip').forEach(c=>c.classList.toggle('active',c===b));$('gmCust').style.display=ar==='custom'?'flex':'none';size()});
  $('gmRw').addEventListener('input',size);$('gmRh').addEventListener('input',size);

  /* ── export (transparent PNG, fixed 2× resolution) ── */
  function png(){const ow=Math.max(120,Math.min(2400,parseFloat($('gmOw').value)||720)),k=ow/W,w=W*k,hh=H*k,c=document.createElement('canvas');c.width=Math.round(w*2);c.height=Math.round(hh*2);
    const g=c.getContext('2d'),sv={...V};g.scale(2*k,2*k);render(g,W,H,O(),true);V=sv;return {url:c.toDataURL('image/png'),w:Math.round(w)}}
  function reset(){pts=[];col={line:'#2563eb',pt:'#2563eb',fill:'#2563eb'};lastKey='';Object.keys(CIN).forEach(k=>{$(CIN[k]).value='#2563eb';const f=$(CIN[k]+'_btn');if(f)f.querySelector('.cc-swatch-fill').style.background='#2563eb'});
    ['gmX','gmY','gmMPX','gmMNX','gmMPY','gmMNY','gmFreq','gmXl','gmYl'].forEach(i=>$(i).value='');
    ['gmConn','gmFill','gmPtLbl'].forEach(i=>$(i).checked=false);['gmGrid','gmNums','gmPX','gmNX','gmPY','gmNY'].forEach(i=>$(i).checked=true);
    $('gmLw').value='2.5';$('gmPs').value='5';ar='auto';$('gmRw').value='3';$('gmRh').value='6';$('gmOw').value='720';$('gmCust').style.display='none';
    $('gmChips').querySelectorAll('.sm-chip').forEach(c=>c.classList.toggle('active',c.dataset.r==='auto'));list();ready=false}
  $('gmInsert').onclick=()=>{if(!W)return;const r=png();restoreRange();const img=makeImg(r.url);img.style.width=r.w+'px';img.style.maxWidth='100%';img.style.height='auto';insertAtCursor(img);window.closeGraphModal();reset();scheduleAutoSave()};
  window.openGraphModal=function(){saveRange();SCFlow.togglePreview('graphMdl',false);openMdl('graphMdl');setTimeout(()=>{size();if(pts.length)fit()},60)};
  window.closeGraphModal=function(){closeMdl('graphMdl')};
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('graphMdl').classList.contains('open')&&!document.getElementById('ccOverlay').classList.contains('open'))window.closeGraphModal()});
  reset();
})();

/* ════ INSERT QR / BARCODE ════ */
(function(){
  const $=id=>document.getElementById(id),Q=sel=>[...document.querySelectorAll(sel)];
  const stage=$('qrStage'),cv=$('qrCanvas'),ctx=cv.getContext('2d');
  const ST={kind:'qr',ct:'text',shape:'square',ef:'square',eb:'square',ec:'M',fill:'solid',ws:'WPA'};
  let logo=null,logoName='',ow0=true,raf=0;
  const BC=['c128','c39','ean13','ean8','upca','itf','codabar'];
  const isBC=()=>ST.kind!=='qr';
  /* ── barcode encoders → '0/1' module strings ── */
  const C128=('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');
  const wd=(w)=>{let b='',bar=1;for(const ch of w){b+=(bar?'1':'0').repeat(+ch);bar^=1}return b};
  function enc128(v){if(!v)throw'Enter a value';for(const ch of v)if(ch.charCodeAt(0)<32||ch.charCodeAt(0)>126)throw'Code 128 supports plain ASCII characters only';
    const codes=[];if(/^\d{2,}$/.test(v)&&v.length%2===0){codes.push(105);for(let i=0;i<v.length;i+=2)codes.push(+v.substr(i,2))}else{codes.push(104);for(const ch of v)codes.push(ch.charCodeAt(0)-32)}
    let sum=codes[0];for(let i=1;i<codes.length;i++)sum+=codes[i]*i;codes.push(sum%103,106);return codes.map(c=>wd(C128[c])).join('')}
  const C39={'0':'000110100','1':'100100001','2':'001100001','3':'101100000','4':'000110001','5':'100110000','6':'001110000','7':'000100101','8':'100100100','9':'001100100','A':'100001001','B':'001001001','C':'101001000','D':'000011001','E':'100011000','F':'001011000','G':'000001101','H':'100001100','I':'001001100','J':'000011100','K':'100000011','L':'001000011','M':'101000010','N':'000010011','O':'100010010','P':'001010010','Q':'000000111','R':'100000110','S':'001000110','T':'000010110','U':'110000001','V':'011000001','W':'111000000','X':'010010001','Y':'110010000','Z':'011010000','-':'010000101','.':'110000100',' ':'011000100','$':'010101000','/':'010100010','+':'010001010','%':'000101010','*':'010010100'};
  const wbits=(pat)=>{let b='',bar=1;for(const ch of pat){b+=(bar?'1':'0').repeat(ch==='1'?3:1);bar^=1}return b};
  function enc39(v){v=v.toUpperCase();if(!v)throw'Enter a value';for(const ch of v)if(!C39[ch]||ch==='*')throw'Code 39 supports 0-9, A-Z and - . space $ / + %';return ('*'+v+'*').split('').map(c=>wbits(C39[c])).join('0')}
  const L=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'],G=['0100111','0110011','0011011','0100001','0011101','0111001','0000101','0010001','0001001','0010111'],R=L.map(x=>x.replace(/./g,c=>c==='1'?'0':'1'));
  const PAR=['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
  const chk=(body)=>{let sm=0,w=3;for(let i=body.length-1;i>=0;i--){sm+=+body[i]*w;w=4-w}return (10-sm%10)%10};
  function digits(v,a,b,name){v=v.replace(/\s/g,'');if(!/^\d+$/.test(v))throw name+' needs digits only';if(v.length!==a&&v.length!==b)throw name+' needs '+a+' or '+b+' digits';if(v.length===a)v+=chk(v);else if(chk(v.slice(0,-1))!==+v.slice(-1))throw'Check digit should be '+chk(v.slice(0,-1));return v}
  function ean13bits(d){const p=PAR[+d[0]];let b='101';for(let i=1;i<7;i++)b+=(p[i-1]==='L'?L:G)[+d[i]];b+='01010';for(let i=7;i<13;i++)b+=R[+d[i]];return b+'101'}
  const IT=['00110','10001','01001','11000','00101','10100','01100','00011','10010','01010'];
  function encItf(v){v=v.replace(/\s/g,'');if(!/^\d+$/.test(v))throw'ITF needs digits only';if(v.length%2)v='0'+v;let b='1010';for(let i=0;i<v.length;i+=2){const a=IT[+v[i]],c=IT[+v[i+1]];for(let k=0;k<5;k++){b+=(a[k]==='1'?'111':'1')+(c[k]==='1'?'000':'0')}}return {bits:b+'11101',text:v}}
  const CB={'0':'0000011','1':'0000110','2':'0001001','3':'1100000','4':'0010010','5':'1000010','6':'0100001','7':'0100100','8':'0110000','9':'1001000','-':'0001100','$':'0011000',':':'1000101','/':'1010001','.':'1010100','+':'0010101','A':'0011010','B':'0101001','C':'0001011','D':'0001110'};
  function encCb(v){v=v.toUpperCase();if(!v)throw'Enter a value';if(!/^[A-D]/.test(v))v='A'+v+'A';for(const ch of v)if(!CB[ch])throw'Codabar supports 0-9 - $ : / . + and A-D';return v.split('').map(c=>wbits(CB[c])).join('0')}
  function barcode(){const v=$('bcVal').value,k=ST.kind;
    if(k==='c128')return{bits:enc128(v),text:v};if(k==='c39')return{bits:enc39(v),text:v.toUpperCase()};if(k==='codabar')return{bits:encCb(v),text:v.toUpperCase()};if(k==='itf')return encItf(v);
    if(k==='ean13'){const d=digits(v,12,13,'EAN-13');return{bits:ean13bits(d),text:d[0]+' '+d.slice(1,7)+' '+d.slice(7)}}
    if(k==='upca'){const d=digits(v,11,12,'UPC-A');return{bits:ean13bits('0'+d),text:d[0]+' '+d.slice(1,6)+' '+d.slice(6,11)+' '+d[11]}}
    const d=digits(v,7,8,'EAN-8');let b='101';for(let i=0;i<4;i++)b+=L[+d[i]];b+='01010';for(let i=4;i<8;i++)b+=R[+d[i]];return{bits:b+'101',text:d.slice(0,4)+' '+d.slice(4)}}
  /* ── QR content ── */
  const esc=t=>String(t).replace(/([\\;,:"])/g,'\\$1'),g=id=>$(id).value.trim();
  function qrText(){switch(ST.ct){
    case 'text':return $('qTxt').value;
    case 'wifi':return g('qWn')?'WIFI:T:'+ST.ws+';S:'+esc(g('qWn'))+';'+(ST.ws==='nopass'?'':'P:'+esc($('qWp').value)+';')+($('qWh').checked?'H:true;':'')+';':'';
    case 'email':return g('qEa')?'mailto:'+g('qEa')+((g('qEs')||g('qEb'))?'?'+[g('qEs')?'subject='+encodeURIComponent(g('qEs')):'',g('qEb')?'body='+encodeURIComponent($('qEb').value.trim()):''].filter(Boolean).join('&'):''):'';
    case 'phone':return g('qPh')?'tel:'+g('qPh').replace(/\s/g,''):'';
    case 'sms':return g('qSn')?'SMSTO:'+g('qSn').replace(/\s/g,'')+':'+$('qSm').value:'';
    case 'vcard':{if(!(g('qVf')||g('qVl')||g('qVo')))return '';return ['BEGIN:VCARD','VERSION:3.0','N:'+g('qVl')+';'+g('qVf')+';;;','FN:'+(g('qVf')+' '+g('qVl')).trim(),g('qVo')&&'ORG:'+g('qVo'),g('qVt')&&'TEL:'+g('qVt'),g('qVe')&&'EMAIL:'+g('qVe'),g('qVu')&&'URL:'+g('qVu'),'END:VCARD'].filter(Boolean).join('\n')}
    case 'geo':return (g('qGa')!==''&&g('qGo')!=='')?'geo:'+g('qGa')+','+g('qGo'):''}return ''}
  function matrix(text,ec){if(typeof qrcode!=='function')throw'QR library (vendor/qrcode.js) did not load';let q;try{q=qrcode(0,ec);q.addData(unescape(encodeURIComponent(text)));q.make()}catch(e){throw'Too much data for a QR code — shorten it or lower error correction'}return{n:q.getModuleCount(),get:(r,c)=>q.isDark(r,c)}}
  /* ── drawing helpers ── */
  function rrp(c,x,y,w,h,r){const[a,b,d,e]=Array.isArray(r)?r:[r,r,r,r];c.moveTo(x+a,y);c.lineTo(x+w-b,y);c.arcTo(x+w,y,x+w,y+b,b);c.lineTo(x+w,y+h-d);c.arcTo(x+w,y+h,x+w-d,y+h,d);c.lineTo(x+e,y+h);c.arcTo(x,y+h,x,y+h-e,e);c.lineTo(x,y+a);c.arcTo(x,y,x+a,y,a);c.closePath()}
  function shp(c,x,y,sz,t,inner){const k=inner?.82:1;
    if(t==='square')c.rect(x,y,sz,sz);else if(t==='rounded')rrp(c,x,y,sz,sz,sz*.28*k);else if(t==='circle'){c.moveTo(x+sz,y+sz/2);c.arc(x+sz/2,y+sz/2,sz/2,0,Math.PI*2)}
    else if(t==='leaf')rrp(c,x,y,sz,sz,[sz*.45*k,0,sz*.45*k,0]);else if(t==='diamond'){c.moveTo(x+sz/2,y);c.lineTo(x+sz,y+sz/2);c.lineTo(x+sz/2,y+sz);c.lineTo(x,y+sz/2);c.closePath()}}
  function QO(){return{shape:ST.shape,ef:ST.ef,eb:ST.eb,fill:ST.fill,c1:$('qrC1').value,c2:$('qrC2').value,eyeOn:$('qrEyeOn').checked,ce:$('qrCE').value,bg:$('qrBg').value,trans:$('qrTrans').checked,
    mg:Math.max(0,Math.min(10,parseInt($('qrMg').value)||0)),logoPct:Math.max(8,Math.min(35,parseFloat($('qrLogoSz').value)||22)),clr:$('qrLogoClr').checked}}
  function drawQR(c,S,m,o){const n=m.n,cell=S/(n+2*o.mg),off=o.mg*cell,inner=S-2*off;
    c.clearRect(0,0,S,S);if(!o.trans){c.fillStyle=o.bg;c.fillRect(0,0,S,S)}
    let fs=o.c1;if(o.fill!=='solid'){const gr=o.fill==='linear'?c.createLinearGradient(off,off,S-off,S-off):c.createRadialGradient(S/2,S/2,0,S/2,S/2,inner*.62);gr.addColorStop(0,o.c1);gr.addColorStop(1,o.c2);fs=gr}
    const lb=logo?inner*o.logoPct/100:0,lx=(S-lb)/2,ly=lb?(S-lb)/2:0;
    const inLogo=(r,k)=>logo&&o.clr&&(off+(k+.5)*cell>lx-cell*.3&&off+(k+.5)*cell<lx+lb+cell*.3&&off+(r+.5)*cell>ly-cell*.3&&off+(r+.5)*cell<ly+lb+cell*.3);
    const eye=(r,k)=>(r<7&&k<7)||(r<7&&k>=n-7)||(r>=n-7&&k<7);
    const dk=(r,k)=>r>=0&&k>=0&&r<n&&k<n&&m.get(r,k)&&!eye(r,k)&&!inLogo(r,k);
    c.fillStyle=fs;c.beginPath();
    if(o.shape==='vbars'||o.shape==='hbars'){const v=o.shape==='vbars';for(let a=0;a<n;a++){let b=0;while(b<n){const r=v?b:a,k=v?a:b;if(!dk(r,k)){b++;continue}let e=b;while(e<n&&dk(v?e:a,v?a:e))e++;const len=(e-b)*cell,t=cell*.78,pa=(cell-t)/2;if(v)rrp(c,off+a*cell+pa,off+b*cell,t,len,t/2);else rrp(c,off+b*cell,off+a*cell+pa,len,t,t/2);b=e}}}
    else for(let r=0;r<n;r++)for(let k=0;k<n;k++){if(!dk(r,k))continue;const x=off+k*cell,y=off+r*cell;
      if(o.shape==='square')c.rect(x-.2,y-.2,cell+.4,cell+.4);
      else if(o.shape==='rounded')rrp(c,x+cell*.04,y+cell*.04,cell*.92,cell*.92,cell*.3);
      else if(o.shape==='dots'){c.moveTo(x+cell/2+cell*.44,y+cell/2);c.arc(x+cell/2,y+cell/2,cell*.44,0,Math.PI*2)}
      else if(o.shape==='diamond'){c.moveTo(x+cell/2,y);c.lineTo(x+cell,y+cell/2);c.lineTo(x+cell/2,y+cell);c.lineTo(x,y+cell/2);c.closePath()}
      else if(o.shape==='classy')rrp(c,x+cell*.03,y+cell*.03,cell*.94,cell*.94,[cell*.5,0,cell*.5,0])}
    c.fill();
    c.fillStyle=o.eyeOn?o.ce:fs;
    [[0,0],[0,n-7],[n-7,0]].forEach(([r,k])=>{const x=off+k*cell,y=off+r*cell;c.beginPath();shp(c,x,y,7*cell,o.ef,false);shp(c,x+cell,y+cell,5*cell,o.ef,true);c.fill('evenodd');c.beginPath();shp(c,x+2*cell,y+2*cell,3*cell,o.eb,false);c.fill()});
    if(logo){if(o.clr&&!o.trans){c.fillStyle=o.bg;c.beginPath();rrp(c,lx-cell*.2,ly-cell*.2,lb+cell*.4,lb+cell*.4,lb*.12);c.fill()}
      const pad=lb*.06,bw=lb-pad*2,sc=Math.min(bw/logo.naturalWidth,bw/logo.naturalHeight),dw=logo.naturalWidth*sc,dh=logo.naturalHeight*sc;c.drawImage(logo,lx+(lb-dw)/2,ly+(lb-dh)/2,dw,dh)}}
  function drawBC(c,sc,b,o){const mw=o.mw,mg=o.mg,W=(b.bits.length+2*mg)*mw,tx=o.txt?22:0,H=o.h+tx+16;
    c.save();c.scale(sc,sc);c.clearRect(0,0,W,H);if(!o.trans){c.fillStyle=o.bg;c.fillRect(0,0,W,H)}
    c.fillStyle=o.c;let i=0;while(i<b.bits.length){if(b.bits[i]==='1'){let j=i;while(j<b.bits.length&&b.bits[j]==='1')j++;c.fillRect((mg+i)*mw,8,(j-i)*mw,o.h);i=j}else i++}
    if(o.txt&&b.text){c.font='600 '+Math.round(Math.max(11,Math.min(18,o.h*.16)))+'px Inter,system-ui,monospace';c.textAlign='center';c.textBaseline='middle';c.fillText(b.text,W/2,8+o.h+tx/2+2)}
    c.restore();return{W,H}}
  const BO=()=>({mw:Math.max(1,parseFloat($('bcMw').value)||2),h:Math.max(30,parseFloat($('bcH').value)||100),mg:Math.max(0,parseInt($('bcMg').value)||0),txt:$('bcTxt').checked,c:$('bcC').value,bg:$('qrBg').value,trans:$('qrTrans').checked});
  /* ── preview ── */
  function hint(t,err){const h=$('qrHint');h.textContent=t;h.classList.toggle('err',!!err)}
  function ecEff(){return logo?'H':ST.ec}
  function build(){ // returns {draw(ctx,pxW,pxH)->, w,h} or throws
    if(!isBC()){const t=qrText();if(!t)throw'';const m=matrix(t,ecEff()),o=QO();return{w:1,h:1,sq:true,paint:(c,S)=>drawQR(c,S,m,o)}}
    const b=barcode(),o=BO(),W=(b.bits.length+2*o.mg)*o.mw,H=o.h+(o.txt?22:0)+16;return{w:W,h:H,paint:(c,S,sc)=>drawBC(c,sc,b,o)}}
  function update(){raf=0;
    Q('#qrMdl .qr-only').forEach(e=>e.style.display=isBC()?'none':'');Q('#qrMdl .bc-only').forEach(e=>e.style.display=isBC()?'':'none');
    Q('#qrMdl .qr-pane').forEach(e=>e.classList.toggle('on',e.dataset.p===ST.ct));
    $('qrC2w').style.display=ST.fill==='solid'?'none':'';$('qrCEw').style.display=$('qrEyeOn').checked?'':'none';
    $('qrLogoBtn').firstChild.nextSibling.textContent=logo?'Change image':'Choose image';$('qrLogoRm').style.display=logo?'':'none';$('qrLogoNote').textContent=logo?('Logo: '+logoName+' · error correction set to High'):'Placed in the centre. Error correction is raised to High automatically.';
    const HT={c128:'Any plain text (digits-only values are packed compactly)',c39:'0-9, A-Z and - . space $ / + %',ean13:'12 digits (check digit added) or 13',ean8:'7 digits (check digit added) or 8',upca:'11 digits (check digit added) or 12',itf:'Digits only, even count (a leading 0 is added if odd)',codabar:'0-9 and - $ : / . +  (A–D start/stop optional)'};
    $('bcHintTxt').textContent=HT[ST.kind]||'';
    const dpr=window.devicePixelRatio||1,cs=getComputedStyle(stage),aw=stage.clientWidth-(parseFloat(cs.paddingLeft)||0)-(parseFloat(cs.paddingRight)||0);if(aw<40)return;
    const mob=matchMedia('(max-width:720px),(orientation:portrait)').matches,mh=mob?Math.min(innerHeight*.32,260):Math.min(innerHeight*.58,440);
    let B;try{B=build();hint(isBC()?'Barcode ready':'Code ready')}catch(e){B=null;hint(e||(isBC()?'Enter a value to generate a barcode':'Type something to generate a code'),!!e)}
    let w,h,sc=1;if(!B){w=Math.min(aw,mh,220);h=w}else if(B.sq){w=h=Math.floor(Math.min(aw,mh))}else{sc=Math.min(aw/B.w,mh/B.h,4);w=Math.floor(B.w*sc);h=Math.floor(B.h*sc)}
    cv.style.width=w+'px';cv.style.height=h+'px';cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    if(B){if(B.sq)B.paint(ctx,w);else B.paint(ctx,w,sc)}}
  const sched=()=>{if(!raf)raf=requestAnimationFrame(update)};
  new ResizeObserver(()=>{if($('qrMdl').classList.contains('open'))sched()}).observe(stage);
  /* ── wiring ── */
  function chipGroup(id,key,cb){const el=$(id);el.addEventListener('click',e=>{const b=e.target.closest('[data-v]');if(!b)return;ST[key]=b.dataset.v;el.querySelectorAll('.sm-chip').forEach(c=>c.classList.toggle('active',c===b));if(cb)cb();sched()})}
  chipGroup('qrKind','kind',()=>{if(ow0)$('qrOw').value=isBC()?360:220});chipGroup('qrCT','ct');chipGroup('qrShape','shape');chipGroup('qrEF','ef');chipGroup('qrEB','eb');chipGroup('qrEC','ec');chipGroup('qrFill','fill');chipGroup('qWs','ws');
  $('qrOw').addEventListener('input',()=>{ow0=false});
  const PANEL=document.querySelector('#qrMdl .scf-ed-panel');PANEL.addEventListener('input',sched);PANEL.addEventListener('change',sched);PANEL.addEventListener('keydown',e=>e.stopPropagation());
  ['qrC1','qrC2','qrCE','qrCBg','qrBg','bcC'].forEach(id=>{const el=$(id);if(!el)return;el.addEventListener('input',()=>{const f=$(id+'_btn');if(f)f.querySelector('.cc-swatch-fill').style.background=el.value;sched()})});
  $('qrLogoBtn').onclick=()=>$('qrLogoFile').click();
  $('qrLogoFile').addEventListener('change',e=>{const f=e.target.files[0];if(!f)return;const rd=new FileReader();rd.onload=()=>{const im=new Image();im.onload=()=>{logo=im;logoName=f.name.length>24?f.name.slice(0,21)+'…':f.name;sched()};im.src=rd.result};rd.readAsDataURL(f);e.target.value=''});
  $('qrLogoRm').onclick=()=>{logo=null;logoName='';sched()};
  $('qrInsert').onclick=()=>{let B;try{B=build()}catch(e){return}if(!B)return;const c=document.createElement('canvas'),x=c.getContext('2d');let ratio;
    if(B.sq){c.width=c.height=1200;B.paint(x,1200);ratio=1}else{const sc=Math.max(1,Math.ceil(1200/B.w));c.width=Math.round(B.w*sc);c.height=Math.round(B.h*sc);B.paint(x,c.width,sc)}
    const ow=Math.max(60,Math.min(1200,parseFloat($('qrOw').value)||220)),url=c.toDataURL('image/png');
    restoreRange();const img=makeImg(url);img.style.width=ow+'px';img.style.maxWidth='100%';img.style.height='auto';img.alt=isBC()?'Barcode':'QR code';insertAtCursor(img);window.closeQrModal();reset();scheduleAutoSave()};
  function reset(){logo=null;logoName='';ow0=true;Object.assign(ST,{kind:'qr',ct:'text',shape:'square',ef:'square',eb:'square',ec:'M',fill:'solid',ws:'WPA'});
    Q('#qrMdl input[type=text],#qrMdl input[type=email],#qrMdl input[type=tel],#qrMdl input[type=url],#qrMdl textarea,#qrMdl #bcVal,#qGa,#qGo').forEach(e=>e.value='');
    $('qrOw').value=220;$('qrMg').value=2;$('qrLogoSz').value=22;$('qrLogoClr').checked=true;$('qrEyeOn').checked=false;$('qrTrans').checked=false;$('qWh').checked=false;
    const defs={qrC1:'#111827',qrC2:'#2563eb',qrCE:'#2563eb',qrBg:'#ffffff',bcC:'#111827'};Object.keys(defs).forEach(id=>{$(id).value=defs[id];const f=$(id+'_btn');if(f)f.querySelector('.cc-swatch-fill').style.background=defs[id]});
    const act={qrKind:'qr',qrCT:'text',qrShape:'square',qrEF:'square',qrEB:'square',qrEC:'M',qrFill:'solid',qWs:'WPA'};Object.keys(act).forEach(id=>$(id).querySelectorAll('.sm-chip').forEach(c=>c.classList.toggle('active',c.dataset.v===act[id])))}
  window.openQrModal=function(){saveRange();SCFlow.togglePreview('qrMdl',false);openMdl('qrMdl');setTimeout(update,60)};
  window.closeQrModal=function(){closeMdl('qrMdl')};
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('qrMdl').classList.contains('open')&&!document.getElementById('ccOverlay').classList.contains('open'))window.closeQrModal()});
  reset();
})();

/* ════════════════════════════════════════════════════════════════
   INSERT CHART  — ColorLabs chartmaker1.html integration
   ════════════════════════════════════════════════════════════════ */
(function(){
  const CHART_URL = 'https://mahi902.github.io/Oryn/tools/colorlabs/chartmaker1.html';

  function _chartTheme(){
    return document.body.classList.contains('dark') ? 'dark' : 'light';
  }

  /* Open — save caret with the standard saveRange() */
  window.openChartOverlay = function(){
    saveRange();
    const frame = document.getElementById('chartFrame');
    frame.src = CHART_URL + '#theme=' + _chartTheme() + '|title=Insert+Chart';
    openMdl('chartOverlay');
  };

  /* Close — shared closeMdl, plus unload the iframe once the close animation finishes */
  window.closeChartOverlay = function(){
    closeMdl('chartOverlay');
    setTimeout(() => { document.getElementById('chartFrame').src = ''; }, 200);
  };

  /* Insert the chart — same pipeline as insertImage() */
  function _chartInsert(dataUrl){
    const img = makeImg(dataUrl);
    img.style.maxWidth = '100%';
    img.style.height = 'auto';
    restoreRange();
    insertAtCursor(img);
    closeChartOverlay();
    scheduleAutoSave();
  }

  /* postMessage from iframe */
  window.addEventListener('message', function(ev){
    if (!ev.data || typeof ev.data !== 'object') return;
    if (ev.data.type === 'chart-done'){
      _chartInsert(ev.data.dataUrl);
    } else if (ev.data.type === 'chart-cancelled'){
      closeChartOverlay();
    }
  });

  /* Escape key */
  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape' && document.getElementById('chartOverlay').classList.contains('open')){
      closeChartOverlay();
    }
  });
})();
/* ════════════════════════════════════════════════════════════════ */

function getCookie(name) {
  const m = document.cookie.match('(?:^|;)\\s*' + name + '=([^;]*)');
  return m ? decodeURIComponent(m[1]) : null;
}

function setCookie(name, value) {
  document.cookie = name + '=' + encodeURIComponent(value) + ';path=/;max-age=31536000';
}

function loadPopupCollapseStates() {
  Object.entries(POPUP_COLLAPSE_KEYS).forEach(([popupId, key]) => {
    if (getCookie(key) === '1') {
      document.getElementById(popupId).classList.add('collapsed-popup');
      buildCollapsedRow(popupId);
    }
  });
}

function _syncCollapseIcon(pop) {
  const b = pop && pop.querySelector(':scope > .popup-collapse-btn');
  if (!b) return;
  const collapsed = pop.classList.contains('collapsed-popup');
  const ic = b.querySelector('.material-symbols-outlined');
  if (ic) ic.textContent = collapsed ? 'unfold_more' : 'unfold_less';
  b.title = collapsed ? 'Expand popup' : 'Collapse popup';
}
// Keeps a floating popup fully inside the window (desktop) — used after it
// opens and after collapse/expand changes its width, so the pill can never
// run past the page edge.
function _clampPopupInViewport(pop) {
  if (!pop || window.innerWidth <= 768 || pop.classList.contains('bottom-sheet')) return;
  const m = 8, r = pop.getBoundingClientRect();
  if (!r.width) return;
  let left = parseFloat(pop.style.left); if (isNaN(left)) left = r.left;
  let top = parseFloat(pop.style.top); if (isNaN(top)) top = r.top;
  const maxL = window.innerWidth - r.width - m, maxT = window.innerHeight - r.height - m;
  left = Math.max(m, Math.min(left, maxL));
  top = Math.max(m, Math.min(top, maxT));
  pop.style.left = left + 'px'; pop.style.top = top + 'px';
}
function togglePopupCollapse(popupId, cookieKey) {
  const pop = document.getElementById(popupId);
  const isNowCollapsed = !pop.classList.contains('collapsed-popup');
  pop.classList.toggle('collapsed-popup', isNowCollapsed);
  setCookie(cookieKey, isNowCollapsed ? '1' : '0');
  if (isNowCollapsed) buildCollapsedRow(popupId);
  _syncCollapseIcon(pop);
  requestAnimationFrame(() => _clampPopupInViewport(pop));
}

function buildCollapsedRow(popupId) {
  // For text popup, build collapsed row of icon buttons only
  const rowMap = { textPopup: 'tpCollapsedRow', imgPopup: 'imgCollapsedRow', hrPopup: 'hrCollapsedRow', tableCtxMenu: 'tblCollapsedRow' };
  const rowId = rowMap[popupId];
  if (!rowId) return;
  const row = document.getElementById(rowId);
  if (!row) return;
  row.innerHTML = '';
  const pop = document.getElementById(popupId);
  // Popups with a hand-picked minimized set (horizontal line + table menu):
  // only controls tagged data-cm are cloned, in order, with ids stripped so
  // nothing ends up duplicated. data-cm-gap puts a thin divider before it.
  const curated = pop.querySelectorAll('[data-cm]');
  if (curated.length) {
    curated.forEach(btn => {
      if (btn.hasAttribute('data-cm-gap') && row.children.length) {
        const sep = document.createElement('span');
        sep.className = 'cm-sep';
        row.appendChild(sep);
      }
      const clone = btn.cloneNode(true);
      clone.removeAttribute('id');
      clone.removeAttribute('data-cm'); clone.removeAttribute('data-cm-gap');
      clone.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
      clone.classList.remove('wide');
      clone.title = btn.getAttribute('data-cm-title') || btn.title || '';
      row.appendChild(clone);
    });
    return;
  }
  // Clone all cpp-icon-btn and cpp-btn from popup
  pop.querySelectorAll('.cpp-btn, .cpp-icon-btn').forEach(btn => {
    const clone = btn.cloneNode(true);
    clone.onclick = btn.onclick;
    row.appendChild(clone);
  });
}

/* ═══════════════════════════════════════════════════════
   CONTENT TRACKING
═══════════════════════════════════════════════════════ */
function checkContent() {
  const found = [...document.querySelectorAll('#editorArea .page-content')].some(p => p.textContent.trim() || p.querySelector('img,table,svg'));
  S.hasContent = found;
  const btn = document.getElementById('importBtn');
  btn.disabled = found;
  btn.title = found ? 'Importing is disabled while you have content.' : 'Import .scd file';
}
