
/* ═══════════ SCCtl — Host "Edit Permissions" (per-user remote control) ═══════════ */
window.SCCtl = (function(){
  const C = () => window.SCCollab;
  const _si = window.setInterval.bind(window);   // captured before any patch
  const store = {};            // host side: deviceId -> settings
  const logs = {};             // host side: deviceId -> [strings]
  let curId = null, curTab = 'General', searchQuery = '';
  const E = s => String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  /* ---- Control definitions: [key,label,type,default,extra] ---- */
  const B=(k,l,d)=>[k,l,'bool',!!d], T=(k,l,d)=>[k,l,'text',d||''], N=(k,l,d)=>[k,l,'num',d||0], S=(k,l,o,d)=>[k,l,'sel',d||o[0],o];
  const FEATURE = (k,l,fns,cmds,sel)=>({k,l,fns:fns||[],cmds:cmds||[],sel:sel||[]});
  const EXPORT_FNS=['exportUSCD','openExportModal','doExport','doExportWithOpts','exportDOCX','exportPDF','exportJPG','exportTXT','exportPDFNative','exportPDFStructured','exportTXTWithOpts'];
  const ZOOM_FNS=['adjustZoom','resetZoom'];
  const THEME_FNS=[];
  const FEATURES = [
    FEATURE('typing','Typing / text input',[],['insertText','insertParagraph','insertLineBreak','delete','forwardDelete']),
    FEATURE('bold','Bold',[],['bold']), FEATURE('italic','Italic',[],['italic']),
    FEATURE('underline','Underline',[],['underline']), FEATURE('strike','Strikethrough',[],['strikeThrough']),
    FEATURE('sub','Subscript/Superscript',[],['subscript','superscript']),
    FEATURE('fontname','Font family',[],['fontName']), FEATURE('fontsize','Font size',[],['fontSize']),
    FEATURE('forecolor','Text color',[],['foreColor']), FEATURE('hilite','Highlight color',[],['hiliteColor','backColor']),
    FEATURE('align','Alignment',[],['justifyLeft','justifyRight','justifyCenter','justifyFull']),
    FEATURE('lists','Lists',[],['insertOrderedList','insertUnorderedList']),
    FEATURE('indent','Indent / outdent',[],['indent','outdent']),
    FEATURE('heading','Headings / block format',[],['formatBlock']),
    FEATURE('undo','Undo',[],['undo']), FEATURE('redo','Redo',[],['redo']),
    FEATURE('clear','Clear formatting',[],['removeFormat']),
    FEATURE('cut','Cut',[],['cut']), FEATURE('copy','Copy',[],['copy']), FEATURE('paste','Paste',[],['paste']),
    FEATURE('selall','Select all',[],['selectAll']),
    FEATURE('table','Insert table',['insertTable']), FEATURE('image','Insert image',['insertImage']),
    FEATURE('link','Insert link',['insertLink']), FEATURE('hr','Insert horizontal rule',[],['insertHorizontalRule']),
    FEATURE('html','Insert HTML',[],['insertHTML']),
    FEATURE('print','Print',['printDoc']), FEATURE('export','Export (all formats)',EXPORT_FNS),
    FEATURE('share','Share template',['shareTemplate']), FEATURE('sidebar','Toggle sidebar',['toggleSidebar']),
    FEATURE('mode','Switch editor mode',['setEditorMode']),
  ];
  const FEAT_BY = Object.fromEntries(FEATURES.map(f=>[f.k,f]));
  const UIHIDE = [ // [key,label,css]
    ['sidebarHide','Sidebar','.sidebar'], ['bannerHide','Collab banner','#collabBanner'],
    ['pageIndHide','Page indicator','.page-indicator'], ['toolbarHide','Toolbar','.toolbar,#toolbar'],
    ['chatHide','Chat widget','#collabChatDock,.sc-chat,.sc-chat-float,#collabChatFloatBody,#collabChatFloatHeader'],
    ['cursorsHide','Other users\' cursors','.sc-remote-caret,.sc-remote-caret *'],
    ['rulerHide','Ruler','.page-scale-ruler,.ruler-corner'], ['statusHide','Status bar','.status-bar,#statusBar,.vw-zoom-display'],
    ['imagesHide','All images','#editorArea img'], ['tablesHide','All tables','#editorArea table'],
    ['linksHide','All links','#editorArea a'], ['pageNumHide','Page numbers','.page-num-stamp'],
    ['headerHide','Page headers','.page-header-area'], ['footerHide','Page footers','.page-footer-area'],
    ['scrollHide','Scrollbars','#editorArea{scrollbar-width:none}'],
  ];

  const TABS = {
   'General':[
     B('readOnly','Force read-only (cannot edit anything)'), B('freeze','Freeze user completely (no interaction)'),
     B('blur','Blur the whole editor'), B('grayscale','Grayscale the whole app'),
     B('invert','Invert colors'), B('hideDoc','Hide document content'),
     B('noSelect','Disable text selection'), B('noContext','Disable right-click menu'),
     B('noDrag','Disable drag & drop'), B('noDrop','Block dropping files'),
     B('noKeys','Disable all keyboard input'), B('noMouse','Disable mouse/touch input'),
     B('noScroll','Disable scrolling'), B('noWheelZoom','Disable ctrl+wheel zoom'),
     B('noF12','Block F12 / devtools shortcuts'), B('noClose','Warn on closing the tab'),
     B('noLeave','Prevent leaving the collab session'), B('noReload','Warn on reload'),
     B('noTabSwitch','Annoy when switching tabs (title flash)'), B('noFullscreen','Block fullscreen'),
   ],
   'Editing':[
     ...FEATURES.slice(0,24).map(f=>B('f_'+f.k,'Block: '+f.l)),
     B('maxCharsOn','Limit characters per page'), N('maxChars','Max characters per page',5000),
     B('noPasteRich','Force paste as plain text'), B('noAutoCorrect','Disable spellcheck'),
     B('upper','Force UPPERCASE typing'), B('lower','Force lowercase typing'),
     B('noEnter','Block Enter key'), B('noBackspace','Block Backspace/Delete'),
     B('noTab','Block Tab key'), B('slowType','Slow typing (delay each key, ms)'), N('slowMs','Delay per key (ms)',150),
     B('noShortcuts','Disable Ctrl/Cmd shortcuts'),
   ],
   'Features':[
     ...FEATURES.slice(24).map(f=>B('f_'+f.k,'Block: '+f.l)),
     B('noZoom','Block zoom controls'), B('noDark','Block dark-mode toggle'),
     B('noDownload','Block all downloads'), B('noNewTab','Block window.open / new tabs'),
     B('noClipboard','Block clipboard API'), B('noPrompt','Block prompt()'), B('noConfirm','Block confirm()'),
     B('noAlertBlock','Block incoming alert() from page'), B('noFetch','Block network fetch()'),
     B('noXHR','Block XMLHttpRequest'), B('noWS','Block new WebSocket connections'), B('noLS','Block localStorage writes'),
     B('noTimers','Block setInterval'), B('noEval','Block eval / Function()'),
   ],
   'Interface':[
     ...UIHIDE.map(u=>B('ui_'+u[0],'Hide: '+u[1])),
     B('compact','Compact UI (smaller text)'), B('bigText','Big text UI'),
     B('rtl','Right-to-left layout'), B('noAnim','Disable animations'), B('slowAnim','Slow animations'),
     B('forceDark','Force dark mode'), B('forceLight','Force light mode'),
     B('flip','Flip screen upside-down'), B('mirror','Mirror screen horizontally'),
     B('rotate','Tilt screen slightly'), B('shake','Shake the screen'), B('rainbow','Rainbow hue-cycle'),
     B('lowOpacity','Make UI 50% transparent'), B('bigCursor','Giant cursor'), B('hideCursor','Hide mouse cursor'),
     B('showGrid','Show grid overlay'), B('watermark','Show watermark on screen'), T('watermarkText','Watermark text','Host-controlled'),
     S('font','Force UI font',['(default)','Arial','Georgia','Courier New','Comic Sans MS','Times New Roman','Verdana','Impact']),
     N('zoomPct','Page zoom % (0 = none)',0), T('accent','Accent color (css, blank=none)',''),
     T('bgColor','App background (css, blank=none)',''), T('customCss','Custom CSS injected on their side',''),
   ],
   'Pages':[
     B('pgNoAdd','Cannot add pages'), B('pgNoDelete','Cannot delete pages'), B('pgNoReorder','Cannot reorder/move pages'),
     B('pgNoDup','Cannot duplicate pages'), B('pgNoRename','Cannot rename document'), B('pgNoMargins','Cannot change margins'),
     B('pgNoSize','Cannot change page size'), B('pgNoOrient','Cannot change orientation'), B('pgNoBg','Cannot change page background'),
     B('pgNoNumbering','Cannot change page numbering'), B('pgNoHeader','Cannot edit headers/footers'),
     B('pgOnlyFirst','Can only see first page'), B('pgHideOdd','Hide odd pages'), B('pgHideEven','Hide even pages'),
     B('pgLockScroll','Lock scroll to top'), B('pgReadFirst','Force scroll to page 1 repeatedly'),
     N('pgMax','Max pages visible (0 = all)',0),
   ],
   'Chat':[
     B('chNoSend','Cannot send chat messages'), B('chNoRead','Cannot read chat'), B('chNoMention','Cannot @mention'),
     B('chNoLinks','Strip links in their messages'), B('chNoEmoji','Block emoji in their messages'),
     B('chCaps','Force their chat to CAPS'), B('chProfanity','Censor words in their chat'),
     T('chBadWords','Censored words (comma list)','badword'),
     N('chMaxLen','Max chat message length (0 = no limit)',0), N('chCooldown','Personal chat cooldown (sec)',0),
     B('chNoSound','Mute chat sounds'), B('chNoNotif','Suppress chat notifications'),
     B('chPrefix','Prefix their messages with a tag'), T('chPrefixText','Chat prefix tag','[Guest]'),
   ],
   'Identity':[
     B('idLockName','Lock their display name'), T('idForceName','Force display name (blank = off)',''),
     B('idLockColor','Lock their cursor color'), T('idForceColor','Force cursor color (hex, blank = off)',''),
     B('idLockPfp','Hide their profile picture'), B('idNoCursor','Hide their cursor from others'),
     B('idNoPresence','Hide them from other guests\' participant list'), B('idBadge','Show a badge next to name'), T('idBadgeText','Badge text','VIP'),
     B('idNoJoinNotif','Silence join/leave notices about them'),
   ],
   'Notify':[
     B('ntMuteAll','Mute all toasts for them'), B('ntNoPeerEvt','Hide peer joined/left toasts'),
     B('ntNoErrors','Hide error toasts'), B('ntNoMention','Hide mention notifications'),
     B('ntSound','Play sound on host messages'), B('ntVibrate','Vibrate on host messages'),
     B('ntDesktop','Use desktop notification on host messages'), B('ntTitleFlash','Flash tab title on host messages'),
     T('ntTitlePrefix','Prefix their tab title (blank = off)',''),
     B('ntPersistBanner','Show a persistent banner'), T('ntBannerText','Banner text','Message from host'),
     T('ntBannerColor','Banner color','#1976d2'),
   ],
   'Limits':[
     B('lmIdle','Auto-freeze after idle'), N('lmIdleSec','Idle seconds',300),
     B('lmSession','Session time limit'), N('lmSessionMin','Session minutes',30),
     B('lmRate','Rate-limit keystrokes'), N('lmKeysPerSec','Max keys per second',8),
     B('lmClicks','Rate-limit clicks'), N('lmClicksPerSec','Max clicks per second',6),
     B('lmPaste','Limit paste size'), N('lmPasteChars','Max paste chars',500),
     B('lmImgSize','Limit inserted image size'), N('lmImgKb','Max image KB',500),
     B('lmUndo','Limit undo count'), N('lmUndoMax','Max undos',10),
     B('lmEditsOn','Limit total edits'), N('lmEdits','Max total keystrokes',1000),
     B('lmBlurPause','Freeze while tab unfocused'),
   ],
   'Advanced':[
     B('adLog','Log their actions to me (clicks/keys count)'), B('adBeacon','Send me a heartbeat every 5s'),
     B('adShareUA','Send me their browser info'), B('adNoInspect','Block text inspection (Ctrl+U/S/P)'),
     B('adSelfHeal','Reapply my rules every 3s'), B('adHideCmd','Hide that they are being controlled'),
     B('adAllowReport','Let them report back to me',true), B('adBlockSw','Block service workers'),
     B('adBlockGeo','Block geolocation/camera/mic'), B('adBlockNotif','Block Notification API'),
   ],
  };
  const DEFAULTS = {};
  Object.values(TABS).forEach(a=>a.forEach(c=>{DEFAULTS[c[0]]=c[3];}));
  DEFAULTS.blockedFns=''; DEFAULTS.blockedCmds=''; DEFAULTS.hideSelectors=''; DEFAULTS.onLoadJs='';

  const lastOp = {};
  function redo(){
    if(!curId){ return; } const o=lastOp[curId];
    if(!o){ toast('Nothing to redo yet','error'); pushState(curId); return; }
    if(o.type==='cmd') ctlSend(curId,{t:'ctl-cmd',c:o.c,p:o.p||{}}), log(curId,'↻ redo '+o.c);
    else if(o.type==='set'){ store[curId]=Object.assign({},store[curId]||{}); store[curId][o.k]=o.v; log(curId,'↻ redo '+o.k); }
    else if(o.type==='state'){ store[curId]=Object.assign({},o.s); log(curId,'↻ redo preset'); }
    pushState(curId); renderPane(); toast('Redone and state re-pushed','success');
  }
  function get(id){ return Object.assign({},DEFAULTS,store[id]||{}); }
  function ctlSend(id,msg){ const c=C(); if(!c) return false; if(id===c._myId()){ onMessage(msg); return true; } return c._isHost()?c._sendTo(id,msg):c._relay(id,msg); }
  function set(id,k,v){ if(!C()) return; store[id]=Object.assign({},store[id]||{}); store[id][k]=v; lastOp[id]={type:'set',k,v}; pushState(id); }
  function pushState(id){ if(!C()) return; ctlSend(id,{t:'ctl-state',s:get(id)}); }
  function cmd(id,c,p){ lastOp[id]={type:'cmd',c,p:p||{}}; const ok=ctlSend(id,{t:'ctl-cmd',c,p:p||{}}); log(id,(ok?'▶ ':'✖ (offline) ')+c+(p&&p.text?': '+String(p.text).slice(0,60):'')); return ok; }
  function log(id,s){ (logs[id]=logs[id]||[]).push(new Date().toLocaleTimeString()+'  '+s); if(logs[id].length>60) logs[id].shift(); const el=document.getElementById('scCtlLog'); if(el&&curId===id) el.textContent=logs[id].slice(-8).join('\n'); }
  function toast(m,t){ if(typeof showToast==='function') showToast(m,t||'info'); }

  /* ================= HOST UI ================= */
  function ensureModal(){
    if(document.getElementById('scCtlModal')) return;
    const d=document.createElement('div'); d.id='scCtlModal';
    d.innerHTML='<div id="scCtlBox"><div id="scCtlHead"><span class="nm" id="scCtlName"></span><input id="scCtlSearch" type="search" placeholder="Search permissions…" aria-label="Search Admin Ability permissions" oninput="SCCtl.search(this.value)"/><button onclick="SCCtl.redo()" title="Repeat the last command or permission change and re-push full state">Redo last</button><button onclick="SCCtl.resetAll()">Reset all</button><button onclick="SCCtl.close()">Close</button></div><div id="scCtlBody"><div id="scCtlTabs"></div><div id="scCtlPane"></div></div></div>';
    d.addEventListener('mousedown',e=>{ if(e.target===d) close(); });
    document.body.appendChild(d);
  }
  function open(id){ if(window.SCAdmin){ SCAdmin.require().then(ok=>{ if(ok) openRaw(id); }); return; } openRaw(id); }
  function openRaw(id){ ensureModal(); curId=id; searchQuery=''; const si=document.getElementById('scCtlSearch'); if(si) si.value=''; const p=C()._peer(id); document.getElementById('scCtlName').textContent='Admin Ability — '+((p&&p.name)||'Guest'); document.getElementById('scCtlModal').classList.add('open'); renderTabs(); renderPane(); }
  function close(){ const m=document.getElementById('scCtlModal'); if(m) m.classList.remove('open'); curId=null; searchQuery=''; }
  function resetAll(){ if(!curId||!confirm('Reset every permission for this user to default?')) return; store[curId]={}; pushState(curId); cmd(curId,'clearAll'); renderPane(); }
  const ALLTABS=['General','Editing','Features','Interface','Pages','Chat','Identity','Notify','Limits','Advanced','Messages','Remote JS','Block JS','Actions','Sync'];
  function renderTabs(){ document.getElementById('scCtlTabs').innerHTML=ALLTABS.map(t=>`<button class="scctl-tab ${t===curTab?'on':''}" onclick="SCCtl.tab('${t}')">${t}</button>`).join(''); }
  function tab(t){ curTab=t; searchQuery=''; const si=document.getElementById('scCtlSearch'); if(si) si.value=''; renderTabs(); renderPane(); }
  function search(q){ searchQuery=String(q||''); renderPane(); }
  function findSetting(t,k){ searchQuery=''; curTab=t; const si=document.getElementById('scCtlSearch'); if(si) si.value=''; renderTabs(); renderPane(); const row=Array.from(document.querySelectorAll('#scCtlPane [data-scctl-key]')).find(el=>el.getAttribute('data-scctl-key')===k); if(row){ row.scrollIntoView({behavior:'smooth',block:'center'}); row.style.background='hsl(calc(var(--sc-h,210) + 0) calc(79% * var(--sc-s,1)) 46% / .13)'; row.style.borderRadius='8px'; setTimeout(()=>{row.style.background='';row.style.borderRadius='';},1800); } }
  function ctlHtml(c,v){
    const [k,l,t,d,o]=c; const val=v[k];
    const attrs=`data-scctl-key="${E(k)}" data-scctl-label="${E(l)}"`;
    if(t==='bool') return `<div class="scctl-row" ${attrs}><span>${E(l)}</span><label class="toggle-switch"><input type="checkbox" ${val?'checked':''} onchange="SCCtl.set('${E(k)}',this.checked)"/><span class="toggle-slider"></span></label></div>`;
    if(t==='num') return `<div class="scctl-row" ${attrs}><span>${E(l)}</span><input type="number" value="${E(val)}" onchange="SCCtl.set('${E(k)}',parseFloat(this.value)||0)"/></div>`;
    if(t==='sel') return `<div class="scctl-row" ${attrs}><span>${E(l)}</span><select onchange="SCCtl.set('${E(k)}',this.value)">${o.map(x=>`<option ${x===val?'selected':''}>${E(x)}</option>`).join('')}</select></div>`;
    return `<div class="scctl-row" ${attrs}><span>${E(l)}</span><input type="text" value="${E(val)}" onchange="SCCtl.set('${E(k)}',this.value)"/></div>`;
  }
  const btn=(l,js,cls)=>`<button class="scctl-btn ${cls||''}" onclick="${js}">${l}</button>`;
  function renderPane(){
    const pane=document.getElementById('scCtlPane'); if(!pane||!curId) return; const v=get(curId); let h='';
    if(searchQuery.trim()){
      const q=searchQuery.trim().toLocaleLowerCase();
      const matches=[];
      Object.entries(TABS).forEach(([tabName, controls])=>controls.forEach(c=>{
        const hay=(c[0]+' '+c[1]+' '+tabName).toLocaleLowerCase();
        if(hay.includes(q)) matches.push({tab:tabName,key:c[0],label:c[1]});
      }));
      h=`<div class="scctl-sec">${matches.length} matching permission${matches.length===1?'':'s'}</div>`+
        (matches.length?matches.map(m=>`<button class="scctl-search-result" onclick="SCCtl.findSetting('${E(m.tab)}','${E(m.key)}')"><span class="label">${E(m.label)}</span><span class="group">${E(m.tab)}</span><span aria-hidden="true">↗</span></button>`).join(''):'<div class="scctl-search-empty">No matching permissions. Try another keyword, such as “page”, “chat”, “notification”, or “read-only”.</div>');
    }
    else if(TABS[curTab]) h=TABS[curTab].map(c=>ctlHtml(c,v)).join('');
    else if(curTab==='Messages'){
      h=`<div class="scctl-sec">Compose</div>
      <input type="text" id="scCtlMsgTitle" class="scctl-area" style="min-height:0" placeholder="Title (optional)"/>
      <textarea id="scCtlMsg" class="scctl-area" placeholder="Message text…"></textarea>
      <div class="scctl-grid">
      ${btn('Alert (blocking)','SCCtl.send(\'alert\')','pri')}${btn('Toast info','SCCtl.send(\'toast\',\'info\')')}${btn('Toast success','SCCtl.send(\'toast\',\'success\')')}${btn('Toast error','SCCtl.send(\'toast\',\'error\')')}
      ${btn('Modal dialog','SCCtl.send(\'dialog\')')}${btn('Confirm (reply to me)','SCCtl.send(\'confirm\')')}${btn('Ask a question (reply to me)','SCCtl.send(\'prompt\')')}
      ${btn('Banner (top)','SCCtl.send(\'banner\')')}${btn('Full-screen overlay','SCCtl.send(\'overlay\')')}${btn('Desktop notification','SCCtl.send(\'notify\')')}
      ${btn('Speak aloud (TTS)','SCCtl.send(\'speak\')')}${btn('Insert as chat message from "Host"','SCCtl.send(\'hostchat\')')}${btn('Set tab title','SCCtl.send(\'title\')')}
      ${btn('Console message','SCCtl.send(\'console\')')}${btn('Floating sticky note','SCCtl.send(\'sticky\')')}${btn('Confetti','SCCtl.send(\'confetti\')')}
      </div><div class="scctl-sec">Quick</div><div class="scctl-grid">
      ${['Please stop editing.','Check page 1.','Take a break!','Great work!','Pay attention please.','I am about to end the session.'].map(q=>btn(E(q),`SCCtl.quick('${E(q)}')`)).join('')}
      </div>`;
    }
    else if(curTab==='Remote JS'){
      h=`<div class="scctl-sec">Run JavaScript on their device</div>
      <textarea id="scCtlJs" class="scctl-area" style="min-height:140px" placeholder="e.g. document.body.style.background='pink'; return document.title">${E(v.onLoadJs||'')}</textarea>
      <div class="scctl-grid">${btn('Run now','SCCtl.runJs()','pri')}${btn('Run & show result to me','SCCtl.runJs(true)')}${btn('Save as "run on every load"','SCCtl.saveOnLoad()')}${btn('Clear onload','SCCtl.set(\'onLoadJs\',\'\');SCCtl.renderPane()','dng')}</div>
      <div class="scctl-sec">Snippets</div><div class="scctl-grid">
      ${[['Page title','return document.title'],['Count chars','return document.getElementById("editorArea").innerText.length'],['Word count','return document.getElementById("editorArea").innerText.split(/\\s+/).filter(Boolean).length'],['URL','return location.href'],['User agent','return navigator.userAgent'],['Screen size','return innerWidth+"x"+innerHeight'],['Scroll to top','document.getElementById("editorArea").scrollTop=0'],['Focus editor','document.querySelector("#editorArea [contenteditable]")?.focus()'],['Reload their tab','location.reload()'],['Get HTML length','return document.documentElement.outerHTML.length'],['Get selection','return String(getSelection())'],['Clear selection','getSelection().removeAllRanges()']].map(s=>`<button class="scctl-btn" data-js="${E(s[1])}" onclick="SCCtl.snip(this)">${E(s[0])}</button>`).join('')}
      </div><div class="scctl-sec">Result log</div><div id="scCtlLog"></div>`;
    }
    else if(curTab==='Block JS'){
      h=`<div class="scctl-sec">Block global JS functions (comma or newline separated)</div>
      <textarea id="scCtlBF" class="scctl-area" placeholder="insertTable, printDoc, window.print, alert, document.execCommand">${E(v.blockedFns)}</textarea>
      <div class="scctl-sec">Block execCommand commands</div>
      <textarea id="scCtlBC" class="scctl-area" style="min-height:50px" placeholder="bold, italic, insertImage">${E(v.blockedCmds)}</textarea>
      <div class="scctl-sec">Hide elements by CSS selector</div>
      <textarea id="scCtlBS" class="scctl-area" style="min-height:50px" placeholder=".some-button, #panel">${E(v.hideSelectors)}</textarea>
      <div class="scctl-grid">${btn('Apply','SCCtl.saveBlocks()','pri')}${btn('Quick add: print/export/share','SCCtl.addBlocks(\'printDoc,exportUSCD,shareTemplate\')')}${btn('Quick add: insert image/table/link','SCCtl.addBlocks(\'insertImage,insertTable,insertLink\')')}${btn('Quick add: alert/prompt/confirm','SCCtl.addBlocks(\'alert,prompt,confirm\')')}${btn('Quick add: window.open/print','SCCtl.addBlocks(\'window.open,window.print\')')}</div>
      <div class="scctl-sec">Also: toggles under "Features" tab block specific functions via buttons.</div>`;
    }
    else if(curTab==='Actions'){
      h=`<div class="scctl-sec">One-shot actions on their editor</div><div class="scctl-grid">
      ${[['reload','Reload their tab'],['scrollTop','Scroll to top'],['scrollBottom','Scroll to bottom'],['focusEditor','Focus editor'],['blurEditor','Unfocus editor'],['selectAll','Select all text'],['clearSel','Clear selection'],['undo','Undo'],['redo','Redo'],['clearDoc','Clear document text (local)'],['darkOn','Dark mode on'],['darkOff','Dark mode off'],['fullscreenOn','Request fullscreen'],['fullscreenOff','Exit fullscreen'],['print','Open print dialog'],['copyDoc','Copy document text to their clipboard'],['shakeNow','Shake screen once'],['flashNow','Flash screen'],['beep','Play beep'],['vibrate','Vibrate'],['clearStorage','Clear their local settings'],['clearAll','Clear all my remote effects'],['ping','Ping (reply with latency)'],['screenshotInfo','Request viewport info'],['getDoc','Request document text'],['getPage','Request current page number'],['toggleChat','Toggle their chat panel'],['openSidebar','Open sidebar'],['closeSidebar','Close sidebar']].map(a=>btn(a[1],`SCCtl.action('${a[0]}')`)).join('')}
      </div><div class="scctl-sec">Danger zone</div><div class="scctl-grid">${btn('Kick','SCCollab.kickUser(\''+curId+'\');SCCtl.close()','dng')}${btn('Ban','SCCollab.banUser(\''+curId+'\');SCCtl.close()','dng')}</div><div class="scctl-sec">Log</div><div id="scCtlLog"></div>`;
    }
    else if(curTab==='Sync'){
      h=`<div class="scctl-sec">Copy these permissions to other users</div><div class="scctl-grid">
      ${btn('Apply to ALL users','SCCtl.copyToAll()','pri')}${btn('Export as JSON','SCCtl.exportJson()')}${btn('Import JSON','SCCtl.importJson()')}${btn('Broadcast message to everyone','SCCtl.broadcast()')}</div>
      <div class="scctl-sec">Presets</div><div class="scctl-grid">
      ${btn('Viewer lockdown','SCCtl.preset(\'lockdown\')')}${btn('Typing only','SCCtl.preset(\'typing\')')}${btn('No formatting','SCCtl.preset(\'noformat\')')}${btn('Quiet (no chat/notifs)','SCCtl.preset(\'quiet\')')}${btn('Exam mode','SCCtl.preset(\'exam\')')}${btn('Prank (harmless)','SCCtl.preset(\'prank\')')}</div>`;
    }
    pane.innerHTML=h;
    if(curTab==='Remote JS'||curTab==='Actions'){ const el=document.getElementById('scCtlLog'); if(el) el.textContent=(logs[curId]||[]).slice(-8).join('\n'); }
  }
  function setK(k,v){ set(curId,k,v); if(['Sync'].indexOf(curTab)<0 && !TABS[curTab]) return; }
  function val(id){ const e=document.getElementById(id); return e?e.value:''; }
  function send(kind,sub){ const text=val('scCtlMsg'), title=val('scCtlMsgTitle'); if(!text&&!title){ toast('Write a message first','error'); return; } cmd(curId,kind,{text,title,level:sub}); toast('Sent to user','success'); }
  function quick(q){ cmd(curId,'toast',{text:q,level:'info'}); }
  function runJs(show){ const code=val('scCtlJs'); if(!code.trim()) return; cmd(curId,'eval',{code,reply:!!show}); }
  function saveOnLoad(){ set(curId,'onLoadJs',val('scCtlJs')); toast('Saved: runs on their side at every connection','success'); }
  function snip(b){ document.getElementById('scCtlJs').value=b.getAttribute('data-js'); }
  function saveBlocks(){ set(curId,'blockedFns',val('scCtlBF')); set(curId,'blockedCmds',val('scCtlBC')); set(curId,'hideSelectors',val('scCtlBS')); toast('Blocks applied','success'); }
  function addBlocks(l){ const cur=get(curId).blockedFns; set(curId,'blockedFns',(cur?cur+', ':'')+l); renderPane(); }
  function action(a){ cmd(curId,'action',{a}); }
  function copyToAll(){ if(!curId) return; const s=Object.assign({},store[curId]||{}); C()._allPeerIds().forEach(id=>{ if(id!==curId){ store[id]=Object.assign({},s); pushState(id);} }); toast('Applied to all connected users','success'); }
  function exportJson(){ const j=JSON.stringify(store[curId]||{},null,2); try{ navigator.clipboard.writeText(j); toast('Copied JSON to clipboard','success'); }catch(e){ prompt('Copy JSON:',j); } }
  function importJson(){ const j=prompt('Paste permissions JSON:'); if(!j) return; try{ store[curId]=JSON.parse(j); pushState(curId); renderPane(); toast('Imported','success'); }catch(e){ toast('Invalid JSON','error'); } }
  function broadcast(){ const t=prompt('Message to send to everyone:'); if(!t) return; let n=0; C()._allPeerIds().forEach(id=>{ if(ctlSend(id,{t:'ctl-cmd',c:'toast',p:{text:t,level:'info'}})) n++; }); toast('Sent to '+n+' user(s)','success'); }
  function preset(n){
    const P={
      lockdown:{readOnly:true,noContext:true,noKeys:true,chNoSend:true,noClose:true,f_print:true,f_export:true},
      typing:{f_bold:true,f_italic:true,f_underline:true,f_strike:true,f_sub:true,f_fontname:true,f_fontsize:true,f_forecolor:true,f_hilite:true,f_align:true,f_lists:true,f_indent:true,f_heading:true,f_clear:true,f_table:true,f_image:true,f_link:true,f_hr:true,f_html:true},
      noformat:{f_bold:true,f_italic:true,f_underline:true,f_strike:true,f_fontname:true,f_fontsize:true,f_forecolor:true,f_hilite:true,f_align:true,noPasteRich:true},
      quiet:{chNoSend:true,chNoRead:true,ntMuteAll:true,ntNoPeerEvt:true,ntNoMention:true,chNoNotif:true,chNoSound:true},
      exam:{noPasteRich:true,f_paste:true,f_copy:true,f_cut:true,noContext:true,noF12:true,noTabSwitch:true,chNoSend:true,adNoInspect:true,lmBlurPause:true},
      prank:{upper:true,rainbow:true,flip:false,shake:false,bigCursor:true,watermark:true,watermarkText:'Hello from the host!'},
    };
    store[curId]=Object.assign({},P[n]||{}); lastOp[curId]={type:'state',s:Object.assign({},store[curId])}; pushState(curId); renderPane(); toast('Preset applied (replaced previous settings)','success');
  }

  /* ================= GUEST SIDE ================= */
  let S0={}, G={ origFns:{}, wrapped:new Set(), timers:[], listeners:[], style:null, keyTimes:[], clickTimes:[], keyCount:0, undoCount:0, lastAct:Date.now(), start:Date.now(), frozen:false, banner:null, wm:null, orig:null, okeys:{} };
  function guestId(){ return C()._myId(); }
  function hostSend(msg){ try{ if(S0&&S0.adAllowReport===false) return; if(window.SCCollab && window.SCCollab._replyHost) window.SCCollab._replyHost(msg); }catch(e){} }
  function onMessage(msg){
    if(msg.t==='ctl-state'){ S0=msg.s||{}; applyAll(); }
    else if(msg.t==='ctl-cmd'){ runCmd(msg.c,msg.p||{}); }
  }
  function css(){
    const s=S0, r=[]; const A=(c)=>r.push(c);
    if(s.blur) A('#editorArea{filter:blur(6px)!important}'); 
    if(s.grayscale) A('html{filter:grayscale(1)!important}');
    if(s.invert) A('html{filter:invert(1)!important}');
    if(s.rainbow) A('html{animation:scctlHue 6s linear infinite!important}@keyframes scctlHue{to{filter:hue-rotate(360deg)}}');
    if(s.hideDoc) A('#editorArea .page-content{visibility:hidden!important}');
    if(s.noSelect) A('body{user-select:none!important;-webkit-user-select:none!important}');
    if(s.noDrag) A('body *{-webkit-user-drag:none!important}');
    if(s.noMouse) A('body{pointer-events:none!important}');
    if(s.noScroll) A('html,body,#editorArea{overflow:hidden!important}');
    if(s.freeze||s.noMouse) A('body{pointer-events:none!important}');
    if(s.compact) A('.sidebar,.toolbar{font-size:11px!important}');
    if(s.bigText) A('.sidebar,.toolbar{font-size:17px!important}');
    if(s.rtl) A('body{direction:rtl!important}');
    if(s.noAnim) A('*{animation:none!important;transition:none!important}');
    if(s.slowAnim) A('*{animation-duration:3s!important;transition-duration:1.5s!important}');
    const tf=[]; if(s.flip) tf.push('rotate(180deg)'); if(s.mirror) tf.push('scaleX(-1)'); if(s.rotate) tf.push('rotate(1.5deg)');
    if(tf.length) A('body{transform:'+tf.join(' ')+'!important;transform-origin:center}');
    if(s.shake) A('body{animation:scctlShake .4s infinite!important}@keyframes scctlShake{0%,100%{translate:0 0}25%{translate:-4px 2px}75%{translate:4px -2px}}');
    if(s.lowOpacity) A('.sidebar,.toolbar{opacity:.5!important}');
    if(s.bigCursor) A('*{cursor:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'48\' height=\'48\'%3E%3Cpath d=\'M4 2l30 18-13 3 7 14-6 3-7-14-11 9z\' fill=\'black\' stroke=\'white\' stroke-width=\'2\'/%3E%3C/svg%3E") 4 2,auto!important}');
    if(s.hideCursor) A('*{cursor:none!important}');
    if(s.showGrid) A('body::after{content:"";position:fixed;inset:0;pointer-events:none;z-index:2147480000;background-image:linear-gradient(rgba(0,0,0,.12) 1px,transparent 1px),linear-gradient(90deg,rgba(0,0,0,.12) 1px,transparent 1px);background-size:24px 24px}');
    if(s.font&&s.font!=='(default)') A('body,body *{font-family:"'+s.font+'",sans-serif!important}');
    if(s.zoomPct) A('#editorArea{zoom:'+(s.zoomPct/100)+'!important}');
    if(s.accent) A(':root{--ui-accent:'+s.accent+'!important}');
    if(s.bgColor) A('body{background:'+s.bgColor+'!important}');
    UIHIDE.forEach(u=>{ if(s['ui_'+u[0]]) A(u[2].includes('{')?u[2]:u[2]+'{display:none!important}'); });
    A('#editorArea .page-outer[data-scctl-hide]{display:none!important}');
    A('.sb-section[data-scctl-pglock]{display:none!important}');
    if(s.idNoCursor||s.ui_cursorsHide){}
    // buttons whose onclick references blocked functions are hidden
    const hid=[];
    FEATURES.forEach(f=>{ if(s['f_'+f.k]) f.fns.forEach(fn=>hid.push('[onclick*="'+fn+'("]')); });
    fnList(s.blockedFns).forEach(fn=>{ if(/^[A-Za-z_$][\w$]*$/.test(fn)) hid.push('[onclick*="'+fn+'("]'); });
    if(s.pgNoAdd) hid.push('[onclick*="addNewPage("]','[onclick*="addPageAfter("]','[onclick*="addPageBefore("]');
    if(s.pgNoDelete) hid.push('[onclick*="deletePage"]');
    if(s.pgNoDup) hid.push('#pgxDupBtn','[onclick*="pgxDuplicate"]');
    if(s.pgNoReorder) hid.push('[onclick*="pgxMovePage"]');
    if(s.pgNoMargins) hid.push('[onclick*="toggleMarginsExpand"]');
    if(s.pgNoBg) hid.push('[onclick*="toggleBgExpand"]');
    if(s.pgNoNumbering) hid.push('[onclick*="togglePageNumberingExpand"]');
    if(s.noLeave) hid.push('[onclick*="leaveSession("]');
    if(s.noDownload){ hid.push('[onclick*="download"]','[onclick*="Download"]','#txtExportBtn','#jpgExportBtn','.fmt-opt','.fmt-wide','.exp-do-btn'); EXPORT_FNS.forEach(fn=>hid.push('[onclick*="'+fn+'("]')); }
    if(s.noZoom){ ZOOM_FNS.forEach(fn=>hid.push('[onclick*="'+fn+'("]')); hid.push('#zoomDisplay'); }
    if(s.noDark) hid.push('#themeBtn');
    if(hid.length) A(hid.join(',')+'{display:none!important}');
    (s.hideSelectors||'').split(/[\n]+/).map(x=>x.trim()).filter(Boolean).forEach(sel=>{ try{ document.createDocumentFragment().querySelector(sel); A(sel+'{display:none!important}'); }catch(e){} });
    if(s.customCss) A(s.customCss);
    return r.join('\n');
  }
  function fnList(x){ return String(x||'').split(/[,\n]+/).map(a=>a.trim()).filter(Boolean); }
  function getPath(p){ const parts=p.split('.'); let o=window; for(let i=0;i<parts.length-1;i++){ o=o&&o[parts[i]]; if(!o) return null; } return {o,k:parts[parts.length-1]}; }
  function wrapFn(path,msg){
    const r=getPath(path.replace(/^window\./,'')); if(!r||typeof r.o[r.k]!=='function') return;
    const key=path; if(G.wrapped.has(key)) return;
    G.origFns[key]=r.o[r.k]; G.wrapped.add(key);
    try{ r.o[r.k]=function(){ if(S0 && blockedNow(key)){ localToast(msg||('Blocked by host: '+key)); return undefined; } return G.origFns[key].apply(this,arguments); }; }catch(e){ G.wrapped.delete(key); }
  }
  function blockedNow(key){
    const s=S0; const k=key.replace(/^window\./,'');
    if(fnList(s.blockedFns).some(f=>f.replace(/^window\./,'')===k)) return true;
    if(s.noDownload&&EXPORT_FNS.includes(k)) return true;
    if(s.noZoom&&ZOOM_FNS.includes(k)) return true;
    if(s.noDark&&THEME_FNS.includes(k)) return true;
    if(s.noLeave&&k==='SCCollab.leaveSession') return true;
    if(s.pgNoReorder&&k==='pgxMovePage') return true;
    if(s.pgNoDup&&(k==='pgxDuplicatePages'||k==='pgxDuplicateSelected')) return true;
    if(s.pgNoMargins&&k==='toggleMarginsExpand') return true;
    if(s.pgNoBg&&k==='toggleBgExpand') return true;
    if(s.pgNoNumbering&&k==='togglePageNumberingExpand') return true;
    return FEATURES.some(f=>s['f_'+f.k] && f.fns.includes(k));
  }
  function localToast(m){ if(S0&&S0.adHideCmd) return; if(typeof showToast==='function') showToast(m,'error'); }
  function cmdBlocked(c){
    const s=S0; if(fnList(s.blockedCmds).includes(c)) return true;
    if(s.readOnly||s.freeze) return !['copy','selectAll'].includes(c);
    return FEATURES.some(f=>s['f_'+f.k] && f.cmds.includes(c));
  }
  function patchGlobals(){
    const s=S0;
    // wrap every function that could ever be blocked
    const all=new Set(fnList(s.blockedFns));
    FEATURES.forEach(f=>f.fns.forEach(x=>all.add(x)));
    [...EXPORT_FNS,...ZOOM_FNS,...THEME_FNS].forEach(x=>all.add(x));
    ['SCCollab.leaveSession','pgxMovePage','pgxDuplicatePages','pgxDuplicateSelected','toggleMarginsExpand','toggleBgExpand','togglePageNumberingExpand'].forEach(x=>all.add(x));
    all.forEach(f=>wrapFn(f));
    if(!G.execPatched){
      G.execPatched=true; const oe=document.execCommand.bind(document);
      document.execCommand=function(c){ if(S0&&cmdBlocked(c)){ localToast('Blocked by host: '+c); return false; } if(S0&&S0.lmUndo&&c==='undo'){ if(++G.undoCount>S0.lmUndoMax){ localToast('Undo limit reached'); return false; } } return oe.apply(document,arguments); };
      const oa=window.alert, op=window.prompt, oc=window.confirm, oo=window.open, of=window.fetch, ox=XMLHttpRequest.prototype.open, ows=window.WebSocket, ois=window.setInterval, oev=window.eval;
      G.nativeAlert=oa; G.nativeConfirm=oc;
      window.alert=function(){ if(S0.noAlertBlock) return; return oa.apply(this,arguments); };
      window.prompt=function(){ if(S0.noPrompt) return null; return op.apply(this,arguments); };
      window.confirm=function(){ if(S0.noConfirm) return false; return oc.apply(this,arguments); };
      window.open=function(){ if(S0.noNewTab) return null; return oo.apply(this,arguments); };
      window.fetch=function(){ if(S0.noFetch){ return Promise.reject(new Error('Blocked by host')); } return of.apply(this,arguments); };
      XMLHttpRequest.prototype.open=function(){ if(S0.noXHR) throw new Error(S0.adHideCmd?'Unavailable':'Blocked by host'); return ox.apply(this,arguments); };
      window.setInterval=function(){ if(S0.noTimers) return 0; return ois.apply(this,arguments); };
      try{ G.OrigFunction=Function; const OF=Function; const FW=function(){ if(S0.noEval) throw new EvalError('Blocked by host'); return OF.apply(this,arguments); }; FW.prototype=OF.prototype; window.Function=FW; }catch(e){}
      try{ window.eval=function(){ if(S0.noEval) throw new EvalError('Blocked by host'); return oev.apply(this,arguments); }; }catch(e){}
      try{ if(ows){ const WW=function(u,p){ if(S0.noWS) throw new DOMException('Blocked by host','SecurityError'); return p===undefined?new ows(u):new ows(u,p); }; WW.prototype=ows.prototype; ['CONNECTING','OPEN','CLOSING','CLOSED'].forEach(k=>{ WW[k]=ows[k]; }); window.WebSocket=WW; } }catch(e){}
      try{ const ols=Storage.prototype.setItem; Storage.prototype.setItem=function(){ if(S0.noLS) return; return ols.apply(this,arguments); }; }catch(e){}
      try{ if(navigator.clipboard){ const w=navigator.clipboard.writeText&&navigator.clipboard.writeText.bind(navigator.clipboard); const rd=navigator.clipboard.readText&&navigator.clipboard.readText.bind(navigator.clipboard);
        if(w) navigator.clipboard.writeText=function(t){ if(S0.noClipboard) return Promise.reject(new Error('Blocked by host')); return w(t); };
        if(rd) navigator.clipboard.readText=function(){ if(S0.noClipboard) return Promise.reject(new Error('Blocked by host')); return rd(); }; } }catch(e){}
      try{ window.Notification && (G.OrigNotif=window.Notification); }catch(e){}
    }
    // toast muting
    if(typeof window.showToast==='function' && !G.toastWrapped){
      G.toastWrapped=true; const ot=window.showToast;
      window.showToast=function(m,t){ if(S0.ntMuteAll && !G.hostToast) return; if(S0.ntNoErrors && t==='error' && !G.hostToast) return; if(S0.ntNoPeerEvt && /joined|left|disconnected/i.test(String(m)) && !G.hostToast) return; if(S0.ntNoMention && /mention/i.test(String(m))) return; return ot.apply(this,arguments); };
    }
  }
  function on(t,fn,opt){ document.addEventListener(t,fn,opt||true); G.listeners.push([t,fn,opt||true]); }
  function clearListeners(){ G.listeners.forEach(([t,fn,o])=>document.removeEventListener(t,fn,o)); G.listeners=[]; G.timers.forEach(clearInterval); G.timers=[]; }
  function inEditor(e){ return e.target&&e.target.closest&&e.target.closest('#editorArea'); }
  function installGuards(){
    const s=S0; clearListeners();
    const stop=e=>{ e.preventDefault(); e.stopPropagation(); };
    if(s.noDark) on('click',e=>{ if(e.target.closest&&e.target.closest('#themeBtn')) stop(e); });
    if(s.noContext) on('contextmenu',stop);
    if(s.noDrop||s.noDrag) { on('drop',stop); on('dragover',stop); if(s.noDrag) on('dragstart',stop); }
    if(s.noWheelZoom) on('wheel',e=>{ if(e.ctrlKey) stop(e); },{capture:true,passive:false});
    const anyF=Object.keys(s).some(k=>k.indexOf('f_')===0&&s[k]);
    if(anyF||s.lmUndo||s.lmEditsOn||s.noKeys||s.freeze||s.noEnter||s.noBackspace||s.noTab||s.noShortcuts||s.readOnly||s.noF12||s.upper||s.lower||s.lmRate||s.slowType||s.adNoInspect||s.maxCharsOn||s.lmEditsOn||s.lmUndo||s.noFullscreen){
      on('keydown',e=>{
        G.lastAct=Date.now(); const k=e.key; const mod=e.ctrlKey||e.metaKey;
        if(s.noKeys||s.freeze){ if(!(e.target&&e.target.id==='scctlInp')) return stop(e); }
        if(s.noF12 && (k==='F12'||(mod&&e.shiftKey&&/^[IJCijc]$/.test(k)))) return stop(e);
        if(s.adNoInspect && mod && /^[UuSsPp]$/.test(k)) return stop(e);
        if(s.noFullscreen && k==='F11') return stop(e);
        if(!inEditor(e)) return;
        if(s.readOnly && !(mod&&/^[CcAa]$/.test(k)) && !/^(Arrow|Page|Home|End|Shift|Control|Meta|Alt)/.test(k)) return stop(e);
        if(s.noEnter&&k==='Enter') return stop(e);
        if(s.noBackspace&&(k==='Backspace'||k==='Delete')) return stop(e);
        if(s.noTab&&k==='Tab') return stop(e);
        if(s.noShortcuts&&mod) return stop(e);
        if(s.f_bold&&mod&&/^[Bb]$/.test(k)) return stop(e);
        if(s.f_italic&&mod&&/^[Ii]$/.test(k)) return stop(e);
        if(s.f_underline&&mod&&/^[Uu]$/.test(k)) return stop(e);
        if(s.f_undo&&mod&&/^[Zz]$/.test(k)&&!e.shiftKey) return stop(e);
        if(s.f_redo&&mod&&(/^[Yy]$/.test(k)||(/^[Zz]$/.test(k)&&e.shiftKey))) return stop(e);
        if(s.f_selall&&mod&&/^[Aa]$/.test(k)) return stop(e);
        if(s.f_copy&&mod&&/^[Cc]$/.test(k)) return stop(e);
        if(s.f_cut&&mod&&/^[Xx]$/.test(k)) return stop(e);
        if(s.f_paste&&mod&&/^[Vv]$/.test(k)) return stop(e);
        if(s.f_print&&mod&&/^[Pp]$/.test(k)) return stop(e);
        if(s.f_typing&&((k.length===1&&!mod)||k==='Enter'||k==='Backspace'||k==='Delete')) return stop(e);
        if(s.lmUndo&&mod&&/^[Zz]$/.test(k)&&G.undoCount>=s.lmUndoMax) return stop(e);
        if(s.lmRate){ const n=Date.now(); G.keyTimes=G.keyTimes.filter(t=>n-t<1000); if(G.keyTimes.length>=s.lmKeysPerSec) return stop(e); G.keyTimes.push(n); }
        if(s.lmEditsOn&&G.keyCount>=s.lmEdits&&(k.length===1||k==='Enter'||k==='Backspace'||k==='Delete')&&!mod) return stop(e);
        if(s.maxCharsOn&&k.length===1&&!mod){ const pc=e.target.closest('.page-content'); if(pc&&pc.innerText.length>=s.maxChars) return stop(e); }
        if(s.slowType&&k.length===1&&!mod){ stop(e); const t=e.target; setTimeout(()=>{ try{ document.execCommand('insertText',false,s.upper?k.toUpperCase():s.lower?k.toLowerCase():k); }catch(x){} },s.slowMs||150); return; }
        if((s.upper||s.lower)&&k.length===1&&!mod){ stop(e); try{ document.execCommand('insertText',false,s.upper?k.toUpperCase():k.toLowerCase()); }catch(x){} }
      });
    }
    if(s.f_typing||s.f_bold||s.f_italic||s.f_underline||s.f_undo||s.f_redo||s.f_paste||s.lmUndo||s.lmEditsOn) on('beforeinput',e=>{
      if(!inEditor(e)) return; const t=e.inputType||'';
      if(s.lmUndo&&t==='historyUndo'){ if(++G.undoCount>s.lmUndoMax){ localToast('Undo limit reached'); return stop(e); } }
      if(s.lmEditsOn&&/^(insert|delete)/.test(t)&&!/Composition/.test(t)){ if(++G.keyCount>s.lmEdits){ localToast('Edit limit reached'); return stop(e); } }
      if(s.f_typing&&/^(insertText|insertParagraph|insertLineBreak|insertCompositionText|delete)/.test(t)) return stop(e);
      if(s.f_paste&&/^(insertFromPaste|insertFromDrop|insertFromYank)/.test(t)) return stop(e);
      if(s.f_bold&&t==='formatBold') return stop(e);
      if(s.f_italic&&t==='formatItalic') return stop(e);
      if(s.f_underline&&t==='formatUnderline') return stop(e);
      if(s.f_undo&&t==='historyUndo') return stop(e);
      if(s.f_redo&&t==='historyRedo') return stop(e);
    });
    if(s.noPasteRich||s.lmPaste||s.f_paste) on('paste',e=>{
      if(s.f_paste) return stop(e);
      const cd=e.clipboardData; if(!cd) return; let t=cd.getData('text/plain')||'';
      if(s.lmPaste&&t.length>s.lmPasteChars){ localToast('Paste too large'); return stop(e); }
      if(s.noPasteRich){ stop(e); document.execCommand('insertText',false,t); }
    });
    if(s.f_copy) on('copy',stop); if(s.f_cut) on('cut',stop);
    if(s.noMouse||s.freeze) {}
    if(s.lmClicks) on('click',e=>{ const n=Date.now(); G.clickTimes=G.clickTimes.filter(t=>n-t<1000); if(G.clickTimes.length>=s.lmClicksPerSec) return stop(e); G.clickTimes.push(n); });
    if(s.adLog) { on('click',()=>{ G.clicks=(G.clicks||0)+1; }); on('keydown',()=>{ G.keys=(G.keys||0)+1; }); G.timers.push(_si(()=>hostSend({t:'ctl-reply',k:'log',v:{clicks:G.clicks||0,keys:G.keys||0}}),5000)); }
    if(s.noClose||s.noReload||s.noLeave) { if(!G.bu){ G.bu=e=>{ if(S0.noClose||S0.noReload||S0.noLeave){ e.preventDefault(); e.returnValue=''; return ''; } }; window.addEventListener('beforeunload',G.bu); } }
    if(s.lmBlurPause){ on('visibilitychange',()=>{ if(document.hidden) G.frozen=true; else G.frozen=false; applyFrozen(); }); }
    if(s.noTabSwitch){ on('visibilitychange',()=>{ if(document.hidden){ G.tt=_si(()=>{ document.title=document.title.startsWith('⚠')?document.title.slice(2):'⚠ '+document.title; },700); } else { clearInterval(G.tt); document.title=document.title.replace(/^⚠\s*/,''); } }); }
    if(s.lmIdle) G.timers.push(_si(()=>{ if(Date.now()-G.lastAct>s.lmIdleSec*1000){ G.frozen=true; applyFrozen(); } else if(G.frozen&&!s.lmBlurPause){ G.frozen=false; applyFrozen(); } },1000));
    ['mousemove','mousedown','touchstart'].forEach(t=>on(t,()=>{ G.lastAct=Date.now(); }));
    if(s.lmSession) G.timers.push(_si(()=>{ if(Date.now()-G.start>s.lmSessionMin*60000){ showOverlay('Your session time limit has been reached.',true); { const o=document.getElementById('scctlOverlay'); if(o) o.dataset.keep='1'; } } },5000));
    if(s.pgLockScroll||s.pgReadFirst) G.timers.push(_si(()=>{ const ea=document.getElementById('editorArea'); if(ea) ea.scrollTop=0; },500));
    if(s.noFullscreen) G.timers.push(_si(()=>{ if(document.fullscreenElement) document.exitFullscreen().catch(()=>{}); },800));
    if(s.noLeave) { /* nothing client-side can fully prevent, but warn */ }
    if(s.adBeacon) G.timers.push(_si(()=>hostSend({t:'ctl-reply',k:'beat',v:Date.now()}),5000));
    if(s.adSelfHeal) G.timers.push(_si(()=>applyAll(true),3000));
    if(s.maxCharsOn) {}
  }

  /* ===== Batch 2: chat / identity / presence hooks ===== */
  function hostFind(id){ return store[id]||null; }
  function chatExtra(){ return (G.hostChat||[]).map(t=>'<div class="sc-chat-msg"><span class="sc-chat-name" style="color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))">Host:</span>'+E(t)+'</div>').join(''); }
  function hiddenFromOthers(id){ const x=hostFind(id); return !!(x&&x.idNoPresence); }
  function joinSilenced(name){
    try{ const ids=C()._peerIds(); for(let i=0;i<ids.length;i++){ const x=store[ids[i]]; if(x&&x.idNoJoinNotif){ const p=C()._peer(ids[i]); if(p&&p.name===name) return true; } }
      for(const id in store){ if(store[id]&&store[id].idNoJoinNotif){ const p=C()._peer(id); if(p&&p.name===name) return true; } } }catch(e){}
    return false;
  }
  function chatOut(t){
    const s=S0; if(!s||!Object.keys(s).length) return t;
    if(s.chNoSend){ localToast('Chat is disabled by the host'); return null; }
    if(s.chMaxLen>0 && t.length>s.chMaxLen){ localToast('Message too long (max '+s.chMaxLen+')'); return null; }
    if(s.chCooldown>0){ const n=Date.now(); if(G.lastChat && n-G.lastChat<s.chCooldown*1000){ localToast('Wait '+Math.ceil((s.chCooldown*1000-(n-G.lastChat))/1000)+'s before sending again'); return null; } G.lastChat=n; }
    if(s.chNoMention && /(^|\s)@\w+/.test(t)){ localToast('@mentions are disabled'); return null; }
    if(s.chNoLinks) t=t.replace(/\b(?:https?:\/\/|www\.)\S+/gi,'[link removed]');
    if(s.chNoEmoji) t=t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu,'');
    if(s.chProfanity){ String(s.chBadWords||'').split(',').map(w=>w.trim()).filter(Boolean).forEach(w=>{ try{ t=t.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'),m=>'*'.repeat(m.length)); }catch(e){} }); }
    if(s.chCaps) t=t.toUpperCase();
    if(s.chPrefix && s.chPrefixText) t=s.chPrefixText+' '+t;
    return t;
  }
  function localToast0(m){ if(typeof showToast==='function') showToast(m,'info'); }
  function chatReadBlocked(){ return !!S0.chNoRead; }
  function chatNotifBlocked(){ return !!(S0.chNoNotif||S0.ntNoMention); }
  function idLocked(w){ return w==='name' ? !!(S0.idLockName||S0.idForceName) : !!(S0.idLockColor||S0.idForceColor); }
  function ident(r){
    const s=S0; if(!s||!Object.keys(s).length) return r;
    const o=Object.assign({},r);
    if(s.idForceName) o.name=String(s.idForceName).slice(0,24);
    if(s.idForceColor && /^#?[0-9a-f]{3,8}$/i.test(String(s.idForceColor).trim())){ const c=String(s.idForceColor).trim(); o.color=c[0]==='#'?c:'#'+c; }
    if(s.idLockPfp) o.pfpUrl=null;
    if(s.idBadge && s.idBadgeText) o.name=o.name+' ['+String(s.idBadgeText).slice(0,12)+']';
    return o;
  }
  function hideCursorNow(){ return !!S0.idNoCursor; }
  function guestAllowsReport(){ return S0.adAllowReport!==false; }
  const PG_SECTIONS=[['pgNoBg',/background/i],['pgNoMargins',/margin/i],['pgNoNumbering',/numbering/i],['pgNoSize',/size/i],['pgNoOrient',/orient/i]];
  function applyPageLocks(){
    const s=S0;
    document.querySelectorAll('.sb-section').forEach(sec=>{
      const lb=sec.querySelector('.aw-header-label'); if(!lb) return; const t=lb.textContent||'';
      let hide=false; PG_SECTIONS.forEach(p=>{ if(s[p[0]]&&p[1].test(t)) hide=true; });
      if(hide) sec.setAttribute('data-scctl-pglock','1'); else sec.removeAttribute('data-scctl-pglock');
    });
    const dt=document.getElementById('docTitle'); if(dt){ if(s.pgNoRename){ dt.readOnly=true; } else if(dt.__scctlRO){ dt.readOnly=false; } dt.__scctlRO=!!s.pgNoRename; }
  }
  function applyEditable(){
    const s=S0;
    applyPageLocks(); if(s.idForceName||s.idForceColor||s.idLockPfp||s.idBadge||s.idNoCursor||G.identSig){ const sg=[s.idForceName,s.idForceColor,s.idLockPfp,s.idBadge,s.idBadgeText,s.idNoCursor].join('|'); if(sg!==G.identSig){ G.identSig=sg; try{ C()._rebroadcast(); }catch(e){} } }
    // watermark
    if(s.watermark){ if(!G.wm){ G.wm=document.createElement('div'); G.wm.style.cssText='position:fixed;inset:0;z-index:2147479000;pointer-events:none;display:flex;align-items:center;justify-content:center;font-size:64px;font-weight:800;color:rgba(128,128,128,.18);transform:rotate(-25deg);white-space:nowrap'; document.body.appendChild(G.wm);} G.wm.textContent=s.watermarkText||''; } else if(G.wm){ G.wm.remove(); G.wm=null; }
    // banner
    if(s.ntPersistBanner){ if(!G.banner){ G.banner=document.createElement('div'); G.banner.className='scctl-banner'; document.body.appendChild(G.banner);} G.banner.textContent=s.ntBannerText||''; G.banner.style.background=s.ntBannerColor||'#1976d2'; } else if(G.banner){ G.banner.remove(); G.banner=null; }
    // title prefix
    if(s.ntTitlePrefix){ if(G.origTitle==null) G.origTitle=document.title.replace(/^\[.*?\]\s*/,''); document.title='['+s.ntTitlePrefix+'] '+G.origTitle; } else if(G.origTitle!=null){ document.title=G.origTitle; G.origTitle=null; }
    // frozen overlay
    if(s.freeze) showOverlay(s.adHideCmd?'Editing is paused.':'You have been frozen by the host.',true); else removeOverlay();
    if(s.adHideCmd) {}
    if(s.adBlockGeo&&navigator.geolocation){ try{ navigator.geolocation.getCurrentPosition=()=>{}; navigator.geolocation.watchPosition=()=>0; }catch(e){} }
    if(s.adBlockNotif){ try{ window.Notification=undefined; }catch(e){} } else if(G.OrigNotif && !window.Notification){ try{ window.Notification=G.OrigNotif; }catch(e){} }
    if(s.adBlockSw&&navigator.serviceWorker){ try{ navigator.serviceWorker.register=()=>Promise.reject(new Error('Blocked by host')); }catch(e){} }
    if(s.adShareUA){ if(!G.uaSent){ G.uaSent=true; hostSend({t:'ctl-reply',k:'ua',v:navigator.userAgent+' | '+innerWidth+'x'+innerHeight+' | '+navigator.language}); } } else G.uaSent=false;
  }
  function showOverlay(text,persist){ let o=document.getElementById('scctlOverlay'); if(!o){ o=document.createElement('div'); o.id='scctlOverlay'; o.className='scctl-overlay'; if(!persist){ o.style.cursor='pointer'; o.addEventListener('click',()=>o.remove()); } document.body.appendChild(o);} o.textContent=text; }
  function removeOverlay(){ const o=document.getElementById('scctlOverlay'); if(o&&o.dataset.keep!=='1'&&S0&&!S0.freeze&&o.style.cursor!=='pointer') o.remove(); }
  // Rebuild the controller-owned stylesheet and apply DOM-level rules on every
  // state update. Previously applyAll() called a missing applyDom(), so the
  // state was received but CSS/DOM enforcement aborted with a ReferenceError.
  function applyDom(){
    let style = document.getElementById('scctlStyle');
    if(!style){
      style = document.createElement('style');
      style.id = 'scctlStyle';
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = css();
    applyEditable();
  }
  let lastOnLoad='';
  function applyAll(heal){
    try{ patchGlobals(); installGuardsOnce(heal); applyDom(); }catch(e){ console.warn('SCCtl apply',e); }
    if(S0.onLoadJs && S0.onLoadJs!==lastOnLoad && !heal){ lastOnLoad=S0.onLoadJs; execJs(S0.onLoadJs,false); }
  }
  let guardSig='';
  function installGuardsOnce(heal){ const sig=JSON.stringify(S0); if(heal&&sig===guardSig) return; guardSig=sig; installGuards(); }
  function execJs(code,reply){
    let res,err=null;
    try{ res=(new (G.OrigFunction||Function)(code))(); }catch(e){ err=String(e); }
    const done=v=>{ if(reply) hostSend({t:'ctl-reply',k:'eval',v:err?('ERROR: '+err):String(v)}); };
    if(res&&typeof res.then==='function') res.then(done).catch(e=>done('ERROR: '+e)); else done(res);
  }
  function dialog(o){
    const d=document.createElement('div'); d.className='scctl-dialog';
    d.innerHTML='<div><h3></h3><p></p>'+(o.input?'<input id="scctlInp" type="text"/>':'')+'<div class="bt"></div></div>';
    d.querySelector('h3').textContent=o.title||'Message from host'; d.querySelector('p').textContent=o.text||'';
    const bt=d.querySelector('.bt');
    (o.buttons||['OK']).forEach((b,i)=>{ const x=document.createElement('button'); x.className='scctl-btn '+(i===0?'pri':''); x.textContent=b; x.onclick=()=>{ const v=o.input?d.querySelector('input').value:b; d.remove(); if(o.reply) hostSend({t:'ctl-reply',k:o.kind,v}); }; bt.appendChild(x); });
    document.body.appendChild(d); const i=d.querySelector('input'); if(i) i.focus();
  }
  function confetti(){
    for(let i=0;i<80;i++){ const p=document.createElement('div'); p.style.cssText='position:fixed;top:-10px;left:'+Math.random()*100+'vw;width:8px;height:12px;z-index:2147483600;pointer-events:none;background:hsl('+Math.random()*360+',90%,55%);transition:transform 2.2s ease-in,opacity 2.2s;'; document.body.appendChild(p); requestAnimationFrame(()=>{ p.style.transform='translateY(110vh) rotate('+Math.random()*720+'deg)'; p.style.opacity='.2'; }); setTimeout(()=>p.remove(),2400); }
  }
  function beep(){ try{ const a=new (window.AudioContext||window.webkitAudioContext)(); const o=a.createOscillator(); o.connect(a.destination); o.frequency.value=880; o.start(); setTimeout(()=>{o.stop();a.close();},200);}catch(e){} }
  function side(){ sideDesktop(); if(S0.ntSound) beep(); if(S0.ntVibrate&&navigator.vibrate) navigator.vibrate(200); if(S0.ntTitleFlash){ const t=document.title; let n=0; const iv=_si(()=>{ document.title=(n%2?t:'🔔 New message'); if(++n>8){ clearInterval(iv); document.title=t; } },600); } }
  function runCmd(c,p){
    side();
    const T=p.text||'';
    switch(c){
      case 'alert': (G.nativeAlert||window.alert).call(window,(p.title?p.title+'\n\n':'')+T); break;
      case 'toast': G.hostToast=true; try{ typeof showToast==='function'?showToast(T,p.level||'info'):0; }finally{ G.hostToast=false; } break;
      case 'dialog': dialog({title:p.title,text:T}); break;
      case 'confirm': dialog({title:p.title||'Confirm',text:T,buttons:['Yes','No'],reply:true,kind:'confirm'}); break;
      case 'prompt': dialog({title:p.title||'Question',text:T,input:true,buttons:['Send'],reply:true,kind:'prompt'}); break;
      case 'banner': S0=Object.assign({},S0,{ntPersistBanner:true,ntBannerText:T}); applyDom(); setTimeout(()=>{ if(G.banner){ G.banner.remove(); G.banner=null; } },12000); break;
      case 'overlay': showOverlay(T); break;
      case 'notify': {
        // Desktop permission prompts generally require a user gesture on the
        // recipient's own page. A remote admin command is not such a gesture;
        // the old code silently swallowed the resulting rejected promise.
        const fallback = () => {
          const message = (p.title ? p.title + ': ' : 'Host: ') + T;
          try {
            G.hostToast = true;
            if (typeof window.showToast === 'function') window.showToast(message, 'info');
            else if (G.nativeAlert || window.alert) (G.nativeAlert || window.alert).call(window, message);
          } catch(e) {
            try { (G.nativeAlert || window.alert).call(window, message); } catch(e2) {}
          } finally { G.hostToast = false; }
        };
        try {
          const N = G.OrigNotif || window.Notification;
          if (!N) { fallback(); break; }
          if (N.permission === 'granted') {
            new N(p.title || 'Host', { body: T });
            break;
          }
          if (N.permission === 'denied' || typeof N.requestPermission !== 'function') {
            fallback(); break;
          }
          Promise.resolve(N.requestPermission.call(N)).then(permission => {
            if (permission === 'granted') {
              try { new N(p.title || 'Host', { body: T }); }
              catch(e) { fallback(); }
            } else fallback();
          }).catch(() => fallback());
        } catch(e) { fallback(); }
        break;
      }
      case 'speak': try{ speechSynthesis.speak(new SpeechSynthesisUtterance(T)); }catch(e){} break;
      case 'hostchat': G.hostChat=(G.hostChat||[]).concat([T]).slice(-50); try{ C()._renderChat(); }catch(e){} G.hostToast=true; try{ showToast('Host (chat): '+T,'info'); }finally{ G.hostToast=false; } break;
      case 'title': document.title=T; G.origTitle=null; break;
      case 'console': console.log('%c[Host] '+T,'color:#1976d2;font-weight:bold'); break;
      case 'sticky': { const n=document.createElement('div'); n.style.cssText='position:fixed;right:20px;bottom:20px;z-index:2147483300;background:hsl(calc(53.9 * var(--sc-hk,1) + var(--sc-rb,0)) calc(100.0% * var(--sc-rs,1)) calc(80.8% + var(--sc-rl,0%)));color:#333;padding:14px 16px 10px;border-radius:6px;box-shadow:0 6px 20px rgba(0,0,0,.3);max-width:260px;font-size:13px;white-space:pre-wrap'; n.textContent=T; const x=document.createElement('div'); x.textContent='✕ dismiss'; x.style.cssText='cursor:pointer;font-size:10px;margin-top:8px;opacity:.6'; x.onclick=()=>n.remove(); n.appendChild(x); document.body.appendChild(n); break; }
      case 'confetti': confetti(); break;
      case 'eval': execJs(p.code,p.reply); break;
      case 'clearAll': S0={}; applyAll(); document.querySelectorAll('.scctl-dialog,.scctl-overlay,.scctl-banner').forEach(e=>e.remove()); break;
      case 'action': doAction(p.a); break;
    }
  }
  function ed(){ return document.getElementById('editorArea'); }
  function doAction(a){
    const R=(k,v)=>hostSend({t:'ctl-reply',k,v});
    switch(a){
      case 'reload': location.reload(); break;
      case 'scrollTop': ed()&&(ed().scrollTop=0); break;
      case 'scrollBottom': ed()&&(ed().scrollTop=ed().scrollHeight); break;
      case 'focusEditor': { const e=document.querySelector('#editorArea [contenteditable]'); e&&e.focus(); break; }
      case 'blurEditor': document.activeElement&&document.activeElement.blur(); break;
      case 'selectAll': document.execCommand('selectAll'); break;
      case 'clearSel': getSelection().removeAllRanges(); break;
      case 'undo': document.execCommand('undo'); break;
      case 'redo': document.execCommand('redo'); break;
      case 'clearDoc': document.querySelectorAll('#editorArea .page-content').forEach(e=>{ e.innerHTML='<p><br></p>'; e.dispatchEvent(new Event('input',{bubbles:true})); }); break;
      case 'darkOn': document.body.classList.add('dark'); break;
      case 'darkOff': document.body.classList.remove('dark'); break;
      case 'fullscreenOn': document.documentElement.requestFullscreen&&document.documentElement.requestFullscreen().catch(()=>{}); break;
      case 'fullscreenOff': document.fullscreenElement&&document.exitFullscreen(); break;
      case 'print': window.print(); break;
      case 'copyDoc': try{ navigator.clipboard.writeText(ed().innerText); }catch(e){} break;
      case 'shakeNow': document.body.style.animation='scctlShake .4s 3'; setTimeout(()=>document.body.style.animation='',1300); break;
      case 'flashNow': { const f=document.createElement('div'); f.style.cssText='position:fixed;inset:0;background:#fff;z-index:2147483600;pointer-events:none;opacity:.9;transition:opacity .6s'; document.body.appendChild(f); requestAnimationFrame(()=>f.style.opacity='0'); setTimeout(()=>f.remove(),700); break; }
      case 'beep': beep(); break;
      case 'vibrate': navigator.vibrate&&navigator.vibrate([200,100,200]); break;
      case 'clearStorage': try{ localStorage.clear(); }catch(e){} break;
      case 'ping': R('pong',Date.now()); break;
      case 'screenshotInfo': R('viewport',innerWidth+'x'+innerHeight+' @'+devicePixelRatio+'x, scrollY='+(ed()?ed().scrollTop:0)); break;
      case 'getDoc': R('doc',(ed()?ed().innerText:'').slice(0,4000)); break;
      case 'getPage': { const ps=[...document.querySelectorAll('#editorArea .page')]; const et=ed()?ed().getBoundingClientRect().top:0; let idx=0; ps.forEach((p,i)=>{ if(p.offsetHeight&&p.getBoundingClientRect().top<=et+80) idx=i; }); R('page',(idx+1)+' of '+ps.length); break; }
      case 'toggleChat': { const b=document.querySelector('[onclick*="popChat"],[onclick*="dockChat"]'); b&&b.click(); break; }
      case 'openSidebar': case 'closeSidebar': { const sb=document.getElementById('sidebar'); if(!sb) break; const wantOpen=(a==='openSidebar'); if(sb.classList.contains('collapsed')===wantOpen){ const t=G.origFns.toggleSidebar||window.toggleSidebar; if(typeof t==='function') t(); } break; }
    }
  }
  /* host receives guest replies */
  function onReply(from,msg){
    if(!get(from).adAllowReport) return;
    const nm=(C()._peer(from)||{}).name||'Guest'; const v=typeof msg.v==='object'?JSON.stringify(msg.v):String(msg.v);
    if(msg.k==='beat') return;
    log(from,'◀ '+msg.k+': '+v.slice(0,300));
    if(['eval','confirm','prompt','doc','page','viewport','pong','ua'].includes(msg.k)) toast(nm+' → '+msg.k+': '+v.slice(0,140),'info');
  }
  return { isBlockedFn:k=>!!(S0&&blockedNow(k)), isBlockedCmd:c=>!!(S0&&cmdBlocked(c)), restrictions:()=>S0||{}, open, close, tab, set:setK, renderPane, send, quick, runJs, saveOnLoad, snip, saveBlocks, addBlocks, action, copyToAll, exportJson, importJson, broadcast, preset, resetAll, onMessage, onReply, pushState, chatExtra, redo, chatOut, chatReadBlocked, chatNotifBlocked, idLocked, ident, hideCursor:hideCursorNow, hiddenFromOthers, joinSilenced };
})();

