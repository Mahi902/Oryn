/* Desktop layout (Settings > Preferences > Layout). Active only at 900px and wider. */
(function(){
const $=s=>document.querySelector(s), mq=matchMedia('(min-width:900px)'), KEY='app_layout';
const el=(h)=>{const t=document.createElement('template');t.innerHTML=h.trim();return t.content.firstChild};
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
/* a saved choice wins; otherwise mouse/trackpad devices get Desktop */
const val=()=>localStorage.getItem(KEY)||(matchMedia('(hover:hover) and (pointer:fine)').matches?'desktop':'mobile');
const on=()=>val()==='desktop'&&mq.matches;
const css=`
.dk-only{display:none}
html.dk .dk-only{display:flex}
html.dk #home-fab-wrap,html.dk #fab-goo-layer{display:none!important}
html.dk .tab-view{margin-left:var(--dkw)!important;padding:28px 36px!important;box-sizing:border-box}
html.dk #tab-recents{padding:0!important}
html.dk{--dkw:240px}html.dk.dk-min{--dkw:76px}
html.dk .bottom-nav{top:0;left:0;bottom:0;width:var(--dkw)!important;height:100%!important;flex-direction:column;justify-content:flex-start!important;align-items:stretch!important;gap:4px;padding:18px 12px!important;border-right:1px solid var(--separator);border-radius:0!important;transform:none!important;box-sizing:border-box;margin:0!important}
html.dk .bottom-nav .nav-item{flex:0 0 46px!important;flex-direction:row!important;justify-content:flex-start!important;gap:12px;padding:0 12px!important;border-radius:10px;font-size:15px!important;cursor:pointer}
html.dk .bottom-nav .nav-item.active{background:color-mix(in srgb,var(--primary-color) 14%,transparent)}
html.dk .bottom-nav::before,html.dk .bottom-nav::after,html.dk .bottom-nav .nav-item::before,html.dk .bottom-nav .nav-item::after{display:none!important}
html.dk .bottom-nav>:not(.nav-item):not(.dk-only){display:none!important}
.dk-b{white-space:nowrap;border:0;background:none;color:inherit;font:inherit;align-items:center;gap:12px;padding:0 12px;min-height:46px;border-radius:10px;cursor:pointer;text-align:left}
.dk-b:hover{background:color-mix(in srgb,var(--primary-color) 8%,transparent)}
.dk-logo{align-items:center;min-height:48px;padding:0 10px;margin-bottom:12px}.dk-logo img{height:34px}.dk-logo .m{display:none}
html.dk-min .dk-logo .w,html.dk-min .dk-t,html.dk-min .bottom-nav .nav-item>span:last-child{display:none}html.dk-min .dk-logo .m{display:block}
html.dk-min .bottom-nav .nav-item,html.dk-min .dk-b,html.dk-min .dk-logo{justify-content:center!important;padding:0!important}
html.dk #tab-home>:not(#dkHome){display:none!important}
#dkHome{flex-direction:column;gap:18px;max-width:1100px;width:100%}
#dkHome h1{font-size:30px;margin:10px 0}#dkHome h3{margin:8px 0 0}
.dk-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:14px}
.dk-card{box-shadow:none!important;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer;padding:0}
.dk-page{display:flex;flex-direction:column;gap:8px;height:210px;padding:20px;border:1px solid var(--separator);border-radius:12px;background:var(--bg-card);margin-bottom:8px;box-sizing:border-box}
.dk-card:hover .dk-page{border-color:var(--primary-color)}
.dk-page i{display:block;height:6px;border-radius:3px;background:var(--separator)}.dk-page i:first-child{height:12px;width:60%;background:var(--primary-color)}
.dk-plus{margin:auto;font-size:52px;font-weight:300;color:var(--primary-color)}
.dk-list{background:var(--bg-card);border-radius:14px;overflow:hidden}
.dk-row{display:flex;width:100%;gap:12px;min-height:56px;align-items:center;padding:0 18px;border:0;border-bottom:1px solid var(--separator);background:none;color:inherit;font:inherit;text-align:left;cursor:pointer;user-select:none;-webkit-touch-callout:none}
.dk-row span:first-child{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dk-row span+span{color:var(--text-secondary)}
#dkInfo{position:fixed;inset:0;z-index:4000;background:rgba(0,0,0,.35);align-items:center;justify-content:center}
#dkInfo>div{width:340px;padding:22px;border-radius:18px;background:var(--bg-card);color:var(--text-primary)}
#dkInfo p{display:flex;justify-content:space-between;gap:12px}
html.dk #tab-tools .tools-grid{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}
html.dk #tab-settings>*{max-width:900px}
#dkTabs{flex-wrap:wrap;gap:4px;margin:0 16px 16px;border-bottom:1px solid var(--separator)}
#dkTabs button{border:0;border-bottom:3px solid transparent;background:none;color:inherit;font:inherit;font-weight:600;min-height:46px;padding:0 12px;cursor:pointer}
#dkTabs button.on{color:var(--primary-color);border-bottom-color:var(--primary-color)}
html.dk .dk-off{display:none!important}
#dkSplash{position:fixed;inset:0;z-index:100000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:28px;background:var(--bg-body)}
#dkSplash img{width:240px}#dkSplash div{width:360px;height:3px;overflow:hidden;background:var(--separator)}
#dkSplash b{display:block;height:100%;background:linear-gradient(90deg,transparent,#2997ff,#0062ff,#2997ff,transparent);animation:dkSweep 1.6s cubic-bezier(.65,0,.35,1) infinite}
@keyframes dkSweep{0%{transform:translateX(-100%) scaleX(.2)}50%{transform:none}100%{transform:translateX(100%) scaleX(.2)}}
/* page column */
html.dk .tab-view:not(#tab-recents){padding-left:max(36px,calc((100% - var(--dkw) - 1100px)/2))!important;padding-right:max(36px,calc((100% - var(--dkw) - 1100px)/2))!important}
html.dk #tab-settings>*{margin-left:auto;margin-right:auto;width:100%}
html.dk .dk-cards{box-shadow:none;background:none}
/* dialogs instead of bottom sheets */
html.dk #picker-overlay{justify-content:center;align-items:center}
html.dk #picker-sheet{width:420px;max-width:90vw;border-radius:14px;padding:16px;transform:scale(.97);box-shadow:0 20px 60px rgba(0,0,0,.25)}
html.dk #picker-overlay.open #picker-sheet{transform:none}
/* pointer feedback */
html.dk [onclick]:not(#picker-overlay,#picker-sheet),html.dk .tool-card,html.dk .setting-row,html.dk .picker-option{cursor:pointer}
html.dk .tool-card:hover{outline:1px solid var(--primary-color);outline-offset:-1px}
html.dk .setting-row:hover,html.dk .picker-option:hover,html.dk .dk-row:hover,html.dk .bottom-nav .nav-item:not(.active):hover{background:color-mix(in srgb,var(--primary-color) 8%,var(--bg-card))}
html.dk .tool-card:active{transform:none}
html.dk :focus-visible{outline:2px solid var(--primary-color)!important;outline-offset:2px}
html.dk *{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--text-secondary) 45%,transparent) transparent}`;
document.head.appendChild(el(`<style>${css}</style>`));

const title=$('#home-app-title');
const word=((title&&title.getAttribute('style')||'').match(/--bn:url\(['"]?(data:[^'")]+)/)||[])[1]||'img/1024appicon.png';
const mark=($('.fab-logo')||{}).src||'img/1024appicon.png';
if(on()){const s=el(`<div id="dkSplash"><img src="${word}" alt="Oryn"><div><b></b></div></div>`);document.body.appendChild(s);setTimeout(()=>s.remove(),1400)}

/* sidebar */
const nav=$('.bottom-nav');
nav.prepend(el(`<div class="dk-only dk-logo"><img class="w" src="${word}" alt="Oryn"><img class="m" src="${mark}" alt="Oryn"></div>`));
const icon=d=>`<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const tg=el(`<button class="dk-only dk-b" style="margin-top:auto"></button>`);
const acc=el(`<button class="dk-only dk-b"></button>`);
nav.append(tg,acc);
function paintToggle(){const min=document.documentElement.classList.contains('dk-min');tg.innerHTML=icon(min?'M4 5h16v14H4zM10 5v14M14 9l3 3-3 3':'M4 5h16v14H4zM10 5v14M17 9l-3 3 3 3')+'<span class="dk-t">Collapse</span>';tg.setAttribute('aria-label',min?'Expand sidebar':'Collapse sidebar')}
tg.onclick=()=>{const m=document.documentElement.classList.toggle('dk-min');localStorage.setItem('dk_min',m?'1':'0');paintToggle()};
const signedIn=()=>$('#settingsLoggedIn').style.display!=='none';
const uname=()=>signedIn()?$('#settingsUserName').textContent.trim():'';
function paintAcc(){const n=uname();acc.innerHTML=icon('M12 4a4 4 0 100 8 4 4 0 000-8zM5 20a7 7 0 0114 0')+`<span class="dk-t">${esc(n||(signedIn()?'Account':'Sign in'))}</span>`;acc.title=n||(signedIn()?'Account':'Sign in')}
acc.onclick=()=>switchTab('settings');

/* home */
const home=el('<div id="dkHome" class="dk-only"><h1></h1><h3>Start something new</h3><div class="dk-cards"></div><h3>Recent documents</h3><div class="dk-list"></div></div>');
$('#tab-home').appendChild(home);
function greet(){const h=new Date().getHours(),n=uname().split(' ')[0];
 const t=h<12?['Good morning','Morning. Fresh page?','What are we writing this morning?','Early start today']:h<17?['Good afternoon','How’s the day going?','Pick up where you left off?','Back at it']:['Good evening','Winding down or warming up?','What’s on your mind tonight?','One more page?'];
 const g=['Welcome back','What will you make today?','A blank page is waiting','Ready when you are','Nice to see you again','Let’s get it written','Got an idea? Start here','Where were we?','Make something good'];
 const all=t.concat(g);let p=all[Math.floor(Math.random()*all.length)];
 if(n&&Math.random()<.6&&!p.endsWith('?'))p+=', '+n;home.querySelector('h1').textContent=p}
const cards=home.querySelector('.dk-cards');
function card(name,art,fn){const c=el(`<button class="dk-card"><span class="dk-page">${art}</span><b>${esc(name)}</b></button>`);c.onclick=fn;cards.appendChild(c)}
const lines='<i></i><i></i><i style="width:80%"></i><i></i><i style="width:90%"></i><i style="width:50%"></i>';
card('New document','<span class="dk-plus">+</span>',()=>openNewDocFromFab());
let uploadDoc=()=>{};
card('Upload document','<span class="dk-plus"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M5 20h14"/></svg></span>',()=>uploadDoc());
fetch('archive/templates.txt').then(r=>r.ok?r.text():'').catch(()=>'').then(t=>{(t.match(/^title=.*$/gm)||[]).slice(0,2).forEach(l=>card(l.slice(6).trim(),lines,()=>openTemplatesLink()));card('All templates','<span class="dk-plus">→</span>',()=>openTemplatesLink())});

/* documents saved by the editor */
function docs(){return new Promise(res=>{const q=indexedDB.open('SCEditorDB');
 q.onupgradeneeded=()=>q.transaction.abort(); /* never create the editor's database here */
 q.onerror=e=>{e.preventDefault();res([])};
 q.onsuccess=()=>{const db=q.result;if(!db.objectStoreNames.contains('documents')){db.close();return res([])}
  const r=db.transaction('documents').objectStore('documents').getAll();r.onsuccess=()=>{db.close();res(r.result)};r.onerror=()=>{db.close();res([])}}})}
const date=t=>t?new Date(t).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'—';
function openDoc(id,title,live,then){
  /* also finds a tab whose editor has this document open, e.g. a new one saved since */
  const had=open_.find(x=>{if(x.key==='doc:'+id)return true;try{return x.f.contentWindow.eval(live?'_currentDocDriveId':'_currentDocId')===id}catch(e){return false}});if(had){activate(had);then&&then(had.f.contentWindow);return}
  if(open_.length>=MAX){alert('You have '+MAX+' tabs open. Delete one first.');return}
  want={id,title:title||'Untitled'};openTool('https://mahi902.github.io/Oryn/sceditor.html','Editor');want=null;
  const f=open_.find(x=>x.key==='doc:'+id)?.f;if(!f)return;
  let n=0;const iv=setInterval(()=>{const w=f.contentWindow;
   try{if(w&&w.recOpenDoc&&w.document.readyState==='complete'&&(!live||w.eval('_googleUser'))){clearInterval(iv);setTimeout(async()=>{await(live?w.recOpenLiveDoc(id):w.recOpenDoc(id));then&&setTimeout(()=>then(w),1200)},500)}}catch(e){}
   if(++n>60||!f.isConnected)clearInterval(iv)},250)}
const size=d=>{let n=0;try{n=new Blob([JSON.stringify(d.data||'')]).size}catch(e){}return n};
const kb=n=>n>1048576?(n/1048576).toFixed(1)+' MB':Math.ceil(n/1024)+' KB';
let sortKey='used',sortDir=-1;
const sortVal={used:d=>d.lastOpened||d.modified||0,title:d=>(d.title||'Untitled').toLowerCase(),modified:d=>d.modified||0,size:d=>d.size};
/* document menu: same cards and tiles as the editor's text selection popup */
document.head.appendChild(el(`<style>
#dkMenu.tp{width:260px;padding:8px;border-radius:16px;border:1px solid rgba(15,28,42,.1);background:var(--bg-card);box-shadow:0 12px 36px rgba(15,28,42,.2),0 2px 6px rgba(15,28,42,.1)}
#dkMenu.tp .tp-row{display:grid;grid-template-columns:1fr 1fr;gap:2px;padding:4px;border-radius:11px;background:color-mix(in srgb,var(--bg-card) 95%,#808890)}
#dkMenu.tp button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:7px 2px 5px;font-size:10.5px;border-radius:8px;color:var(--text-primary);background:none;text-align:center}
#dkMenu.tp button:hover,#dkMenu.tp button:focus-visible{background:var(--bg-card);color:var(--text-primary);box-shadow:0 1px 3px rgba(0,0,0,.1)}
#dkMenu.tp s{width:18px;height:18px;background:currentColor;-webkit-mask:var(--ic) center/contain no-repeat;mask:var(--ic) center/contain no-repeat}
#dkMenu.tp s.inf{--ic:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Ccircle cx='13' cy='13' r='9' fill-opacity='.28'/%3E%3Cpath d='M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 11v6M12 7.5v.1' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round'/%3E%3C/svg%3E")}
#dkMenu.tp .tp-name{padding:7px 8px 1px;font-size:11px;font-weight:600;color:var(--text-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
html.dk .dk-row.sel{background:color-mix(in srgb,var(--dk-ink) 14%,transparent)}
</style>`));
['click','resize','blur'].forEach(t=>addEventListener(t,()=>document.querySelector('#dkMenu')?.remove()));
function bigEmpty(kind,text){const d={search:'<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5M8.5 11h5"/>',doc:'<path d="M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h5"/>',tabs:'<path d="M3 8h13v12H3zM7 8V4h14v12h-5"/>'}[kind];
 const b=el(`<div class="dk-empty"><svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg><p></p></div>`);b.querySelector('p').textContent=text;return b}
let previewEngine=null,previewActs=null; /* the open document's buttons in the preview sidebar */
let cloud=null,paintN=0; /* set while desktop Recents is listing Google Drive */
async function paintDocs(){const list=document.querySelector('#tab-home .dk-list,#dkRec .dk-list'),turn=++paintN,all=cloud?(cloud.docs||[]).slice():await docs();if(turn!==paintN)return;if(!cloud)all.forEach(d=>d.size=size(d));
 const v=sortVal[sortKey];all.sort((a,b)=>(v(a)>v(b)?1:v(a)<v(b)?-1:0)*sortDir);
 const pinned=new Set(JSON.parse(localStorage.getItem('sc_pinned')||'[]'));all.sort((a,b)=>pinned.has(b.id)-pinned.has(a.id));
 list.innerHTML='';
 if(!all.length){list.appendChild(bigEmpty('doc',cloud?cloud.note||'No Google Drive documents yet.':'No documents yet. Create one above.'));return}
 const head=el('<div class="dk-row dk-head"></div>');
 [['title','Name'],['modified','Modified'],['size','Size']].forEach(([k,t])=>{const h=el(`<button>${t}${sortKey===k?(sortDir>0?' ↑':' ↓'):''}</button>`);
  h.onclick=()=>{sortDir=sortKey===k?-sortDir:(k==='title'?1:-1);sortKey=k;paintDocs()};head.appendChild(h)});
 list.appendChild(head);
 all.forEach(d=>{const r=el(`<button class="dk-row"><span>${esc(d.title||'Untitled')}</span><span>${date(d.modified)}</span><span>${kb(d.size)}</span></button>`);
  r.dataset.id=d.id;r.classList.toggle('pinned',pinned.has(d.id));r.onclick=()=>pick_(r,d);r.ondblclick=()=>{document.querySelector('#dkMenu')?.remove();openDoc(d.id,d.title,d.live)};
  r.oncontextmenu=e=>e.preventDefault();
  r.onkeydown=e=>{const n=e.key==='ArrowDown'?r.nextElementSibling:e.key==='ArrowUp'?r.previousElementSibling:null;if(n&&!n.classList.contains('dk-head')){e.preventDefault();n.focus()}};
  list.appendChild(r)})}

/* settings: category tabs along the top */
const set=$('#tab-settings'),tabs=el('<div id="dkTabs" class="dk-only" role="tablist"></div>');let cur='account';
set.querySelector('h2').after(tabs);
function pick(k){cur=k;let sec=null;[...set.children].forEach(c=>{if(c.dataset.sec)sec=c.dataset.sec;if(sec&&c!==tabs&&c.id!=='dkSetFind'){c.classList.toggle('dk-off',sec!==k)}});
 [...tabs.children].forEach(b=>{b.classList.toggle('on',b.dataset.k===k);b.setAttribute('aria-selected',b.dataset.k===k)});if(typeof axSync==='function'&&window.dkAxReady)axSync()}
set.querySelectorAll(':scope>[data-sec]').forEach(t=>{const k=t.dataset.sec,b=el(`<button role="tab" data-k="${k}">${k==='ai'?'AI':k==='addons'?'Add-ons':k[0].toUpperCase()+k.slice(1)}</button>`);b.onclick=()=>pick(k);tabs.appendChild(b)});

/* settings: Home's layout, editor icons (dark duotone) */
const DI={"notifications": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4'/%3E%3C/svg%3E", "add": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 5v14M5 12h14' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M12 5v14M5 12h14' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "add_photo_alternate": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1 -3 3h-10a3 3 0 0 1 -3 -3v-10a3 3 0 0 1 3 -3z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1 -3 3h-10a3 3 0 0 1 -3 -3v-10a3 3 0 0 1 3 -3z M4 16l5-5 4 4 2-2 5 5 M15.5 8.5h.01' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "arrow_back": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M19 12H5M11 6l-6 6 6 6' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M19 12H5M11 6l-6 6 6 6' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "arrow_forward": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4.5 12h15M13.5 6l6 6-6 6' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M4.5 12h15M13.5 6l6 6-6 6' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "auto_awesome": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M10.5 4.5l1.8 5.2 5.2 1.8-5.2 1.8-1.8 5.2-1.8-5.2-5.2-1.8 5.2-1.8z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M10.5 4.5l1.8 5.2 5.2 1.8-5.2 1.8-1.8 5.2-1.8-5.2-5.2-1.8 5.2-1.8z M18.5 3.5v3M17 5h3' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "block": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0z M6 6l12 12' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "bolt": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M13 3L5 13.500h6L10 21l8-10.500h-6z' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M13 3L5 13.500h6L10 21l8-10.500h-6z' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "check": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "chevron": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M9 6l6 6-6 6' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M9 6l6 6-6 6' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "chevron_left": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M15 6l-6 6 6 6' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M15 6l-6 6 6 6' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "chevron_right": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M9 6l6 6-6 6' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M9 6l6 6-6 6' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "close": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M6 6l12 12M18 6L6 18' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M6 6l12 12M18 6L6 18' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "cloud_done": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M7 18a4 4 0 0 1-.5-8a6 6 0 0 1 11.5 1a3.500 3.500 0 0 1-.5 7zM9 13.500l2 2 4-4' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M7 18a4 4 0 0 1-.5-8a6 6 0 0 1 11.5 1a3.500 3.500 0 0 1-.5 7zM9 13.500l2 2 4-4' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "database": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M5 6.500a7 2.800 0 1 0 14 0a7 2.800 0 1 0-14 0z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M5 6.500a7 2.800 0 1 0 14 0a7 2.800 0 1 0-14 0zM5 6.500v11c0 1.500 3.100 2.800 7 2.800s7-1.300 7-2.800v-11M5 12c0 1.500 3.100 2.800 7 2.800s7-1.300 7-2.800' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "delete": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M6 8h12l-1 11a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M6 8h12l-1 11a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z M4 8h16M9.5 8V5.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V8' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "description": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M7 3h7l5 5v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M7 3h7l5 5v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z M14 3v4a1 1 0 0 0 1 1h4 M8.5 13h7M8.5 17h5' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "desktop_windows": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4.5 4h15.0a1.5 1.5 0 0 1 1.5 1.5v9.0a1.5 1.5 0 0 1 -1.5 1.5h-15.0a1.5 1.5 0 0 1 -1.5 -1.5v-9.0a1.5 1.5 0 0 1 1.5 -1.5z' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M4.5 4h15.0a1.5 1.5 0 0 1 1.5 1.5v9.0a1.5 1.5 0 0 1 -1.5 1.5h-15.0a1.5 1.5 0 0 1 -1.5 -1.5v-9.0a1.5 1.5 0 0 1 1.5 -1.5z M12 16v4M8 20h8' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "document_scanner": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M7 7h10v10H7z' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 12h8' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "download": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 4v12M7.5 11.5L12 16l4.5-4.5M5 20h14' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M12 4v12M7.5 11.5L12 16l4.5-4.5M5 20h14' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "edit": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5z M14.5 6l3 3' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "edit_note": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5z M14.5 6l3 3' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "expand_more": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M6 9l6 6 6-6' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M6 9l6 6 6-6' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "extension": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4 9h3.5a2.5 2.5 0 1 1 5 0H16v3.5a2.5 2.5 0 1 1 0 5V20H4z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M4 9h3.5a2.5 2.5 0 1 1 5 0H16v3.5a2.5 2.5 0 1 1 0 5V20H4z' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "favorite": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 20C5 15 3 12 3 8.500a4.500 4.500 0 0 1 9-1.500a4.500 4.500 0 0 1 9 1.500c0 3.500-2 6.500-9 11.500z' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M12 20C5 15 3 12 3 8.500a4.500 4.500 0 0 1 9-1.500a4.500 4.500 0 0 1 9 1.500c0 3.500-2 6.500-9 11.500z' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "folder": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M3 6h6l2 2h10v11H3z' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M3 6h6l2 2h10v11H3z' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "gavel": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M10 4l7 7-3 3-7-7z' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M10 4l7 7M7 7l7 7M9 9l8-4M13 13l-9 8M13 20h8' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "grid_view": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M5.5 4h3.0a1.5 1.5 0 0 1 1.5 1.5v3.0a1.5 1.5 0 0 1 -1.5 1.5h-3.0a1.5 1.5 0 0 1 -1.5 -1.5v-3.0a1.5 1.5 0 0 1 1.5 -1.5z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M5.5 4h3.0a1.5 1.5 0 0 1 1.5 1.5v3.0a1.5 1.5 0 0 1 -1.5 1.5h-3.0a1.5 1.5 0 0 1 -1.5 -1.5v-3.0a1.5 1.5 0 0 1 1.5 -1.5z M15.5 4h3.0a1.5 1.5 0 0 1 1.5 1.5v3.0a1.5 1.5 0 0 1 -1.5 1.5h-3.0a1.5 1.5 0 0 1 -1.5 -1.5v-3.0a1.5 1.5 0 0 1 1.5 -1.5z M5.5 14h3.0a1.5 1.5 0 0 1 1.5 1.5v3.0a1.5 1.5 0 0 1 -1.5 1.5h-3.0a1.5 1.5 0 0 1 -1.5 -1.5v-3.0a1.5 1.5 0 0 1 1.5 -1.5z M15.5 14h3.0a1.5 1.5 0 0 1 1.5 1.5v3.0a1.5 1.5 0 0 1 -1.5 1.5h-3.0a1.5 1.5 0 0 1 -1.5 -1.5v-3.0a1.5 1.5 0 0 1 1.5 -1.5z' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "history": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4 12a8 8 0 1 0 2.500-5.800M4 4.500v4h4M12 8v4.200l2.800 1.800' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M4 12a8 8 0 1 0 2.500-5.800M4 4.500v4h4M12 8v4.200l2.800 1.800' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "info": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0z M12 11v5.5M12 7.8h.01' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "library_books": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M8 3h12v13H8z' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M8 3h12v13H8zM4 7v14h13' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "link": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "lock": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M6.5 10.5h11a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-11a2 2 0 0 1 -2 -2v-6a2 2 0 0 1 2 -2z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M6.5 10.5h11a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-11a2 2 0 0 1 -2 -2v-6a2 2 0 0 1 2 -2z M8 10.500V8a4 4 0 0 1 8 0v2.500' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "lock_open": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M6.5 10.5h11a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-11a2 2 0 0 1 -2 -2v-6a2 2 0 0 1 2 -2z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M6.5 10.5h11a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-11a2 2 0 0 1 -2 -2v-6a2 2 0 0 1 2 -2z M8 10.500V8a4 4 0 0 1 7.500-1.900' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "menu_book": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M3 5c4-1.500 7-.500 9 1.500c2-2 5-3 9-1.500v14c-4-1.500-7-.500-9 1.500c-2-2-5-3-9-1.500zM12 6.500v14' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M3 5c4-1.500 7-.500 9 1.500c2-2 5-3 9-1.500v14c-4-1.500-7-.500-9 1.500c-2-2-5-3-9-1.500zM12 6.500v14' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "neurology": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 5a3 3 0 0 0-6 1a3 3 0 0 0-2 5a3 3 0 0 0 2 6a3 3 0 0 0 6 1a3 3 0 0 0 6-1a3 3 0 0 0 2-6a3 3 0 0 0-2-5a3 3 0 0 0-6-1zM12 5v13' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M12 5a3 3 0 0 0-6 1a3 3 0 0 0-2 5a3 3 0 0 0 2 6a3 3 0 0 0 6 1a3 3 0 0 0 6-1a3 3 0 0 0 2-6a3 3 0 0 0-2-5a3 3 0 0 0-6-1zM12 5v13' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "new_releases": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 3l2.5 6.500L21 12l-6.500 2.500L12 21l-2.500-6.500L3 12l6.500-2.500z' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M12 3l2.5 6.500L21 12l-6.500 2.500L12 21l-2.500-6.500L3 12l6.500-2.500z' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "note_add": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M7 3h7l5 5v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M7 3h7l5 5v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z M14 3v4a1 1 0 0 0 1 1h4 M12 11v6M9 14h6' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "palette": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 3.500a8.500 8.500 0 1 0 0 17c1.400 0 2-1 1.500-2.200-.500-1.200.200-2.300 1.500-2.300h2.200a3.300 3.300 0 0 0 3.300-3.300C20.500 7 16.700 3.500 12 3.500z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M12 3.500a8.500 8.500 0 1 0 0 17c1.400 0 2-1 1.500-2.200-.500-1.200.200-2.300 1.500-2.300h2.200a3.300 3.300 0 0 0 3.300-3.300C20.500 7 16.700 3.500 12 3.500z M7.500 11h.01M10 7.500h.01M14.500 7.500h.01' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "password": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M6 7h12a3 3 0 0 1 3 3v4a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-4a3 3 0 0 1 3 -3z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M6 7h12a3 3 0 0 1 3 3v4a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-4a3 3 0 0 1 3 -3z M7.5 12h.01M12 12h.01M16.5 12h.01' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "person": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M8 8a4 4 0 1 0 8 0a4 4 0 1 0 -8 0z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M8 8a4 4 0 1 0 8 0a4 4 0 1 0 -8 0z M4.500 20.500c.800-3.600 3.800-5.500 7.500-5.500s6.700 1.900 7.500 5.500' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "receipt_long": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M6 3h12v18l-3-2-3 2-3-2-3 2z' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "refresh": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "search": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4.5 11a6.5 6.5 0 1 0 13.0 0a6.5 6.5 0 1 0 -13.0 0z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M4.5 11a6.5 6.5 0 1 0 13.0 0a6.5 6.5 0 1 0 -13.0 0z M16 16l4.5 4.5' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "settings": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M10.05 5.69L10.44 2.93L13.56 2.93L13.95 5.69L15.08 6.16L17.31 4.49L19.51 6.69L17.84 8.92L18.31 10.05L21.07 10.44L21.07 13.56L18.31 13.95L17.84 15.08L19.51 17.31L17.31 19.51L15.08 17.84L13.95 18.31L13.56 21.07L10.44 21.07L10.05 18.31L8.92 17.84L6.69 19.51L4.49 17.31L6.16 15.08L5.69 13.95L2.93 13.56L2.93 10.44L5.69 10.05L6.16 8.92L4.49 6.69L6.69 4.49L8.92 6.16z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M10.05 5.69L10.44 2.93L13.56 2.93L13.95 5.69L15.08 6.16L17.31 4.49L19.51 6.69L17.84 8.92L18.31 10.05L21.07 10.44L21.07 13.56L18.31 13.95L17.84 15.08L19.51 17.31L17.31 19.51L15.08 17.84L13.95 18.31L13.56 21.07L10.44 21.07L10.05 18.31L8.92 17.84L6.69 19.51L4.49 17.31L6.16 15.08L5.69 13.95L2.93 13.56L2.93 10.44L5.69 10.05L6.16 8.92L4.49 6.69L6.69 4.49L8.92 6.16zM9.2 12a2.8 2.8 0 1 0 5.6 0a2.8 2.8 0 1 0 -5.6 0z' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "shield": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "shield_lock": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM9.500 11h5v4h-5zM10.500 11V9.500a1.500 1.500 0 0 1 3 0V11' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "smart_toy": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M8.0 8h8.0a3.5 3.5 0 0 1 3.5 3.5v4.0a3.5 3.5 0 0 1 -3.5 3.5h-8.0a3.5 3.5 0 0 1 -3.5 -3.5v-4.0a3.5 3.5 0 0 1 3.5 -3.5z' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M8.0 8h8.0a3.5 3.5 0 0 1 3.5 3.5v4.0a3.5 3.5 0 0 1 -3.5 3.5h-8.0a3.5 3.5 0 0 1 -3.5 -3.5v-4.0a3.5 3.5 0 0 1 3.5 -3.5z M12 8V5M10.8 3.8a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0zM8.1 13a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0zM13.700000000000001 13a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0zM2.500 12.500v2.200M21.500 12.500v2.200' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "speed": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M3.500 18a9 9 0 1 1 17 0z' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M3.500 18a9 9 0 1 1 17 0z M12 15l4-5.500' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "sticky_note_2": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M5 4.500h14v10l-5 5H5z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M5 4.500h14v10l-5 5H5zM19 14.500h-5v5M8.500 9h7M8.500 12.500h4' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "storefront": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M5 10h14v11H5z' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M4 9l2-5h12l2 5v1a2.7 2.7 0 0 1-5.3 0 2.7 2.7 0 0 1-5.4 0A2.7 2.7 0 0 1 4 10zM5 13v8h14v-8M10 21v-5h4v5' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "summarize": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M6 3.500h9l3.500 3.500v13.500H6z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M6 3.500h9l3.500 3.500v13.500H6zM15 3.500v3.500h3.500M9 11h6M9 14.500h6M9 18h3.500' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "sync": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "sync_alt": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4 8h15l-4-4M20 16H5l4 4' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M4 8h15l-4-4M20 16H5l4 4' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "travel_explore": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M3 12h18M12 3c5 5 5 13 0 18c-5-5-5-13 0-18' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "upload_file": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M7 3h7l5 5v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M7 3h7l5 5v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z M14 3v4a1 1 0 0 0 1 1h4 M12 17v-6M9.5 13l2.5-2.5 2.5 2.5' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "verified_user": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 3l7.5 2.8v5.6c0 4.6-3.1 8-7.5 9.6-4.4-1.6-7.5-5-7.5-9.6V5.8z' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M12 3l7.5 2.8v5.6c0 4.6-3.1 8-7.5 9.6-4.4-1.6-7.5-5-7.5-9.6V5.8z M8.800 12l2.300 2.300 4.200-4.400' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "wifi_off": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4 4l16 16M5 10a11 11 0 0 1 3-2M12 6a11 11 0 0 1 7 4M8.500 14a6 6 0 0 1 6-.500M12 18.500v.100' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M4 4l16 16M5 10a11 11 0 0 1 3-2M12 6a11 11 0 0 1 7 4M8.500 14a6 6 0 0 1 6-.500M12 18.500v.100' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "work": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4 8h16v12H4z' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M4 8h16v12H4zM9 8V4h6v4M4 13h16' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E", "workspace_premium": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M6 9a6 6 0 1 0 12 0a6 6 0 1 0-12 0' transform='translate%281.4 1.4%29' fill-opacity='.28'/%3E%3Cpath d='M6 9a6 6 0 1 0 12 0a6 6 0 1 0-12 0M9 14.500V21l3-2 3 2v-6.500' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E"};
document.head.appendChild(el(`<style>
html.dk{--dk-ink:color-mix(in srgb,var(--text-primary) 80%,#64748b);--primary-color:#3f4652;--primary-light:color-mix(in srgb,var(--text-secondary) 14%,transparent)}
html.dk[data-theme="dark"]{--primary-color:#8b95a3}
.dk-row-ic,#dkSetFind{display:none}
html.dk .dk-ic{display:inline-block!important;flex:none;width:19px!important;height:19px!important;font-size:0!important;overflow:hidden;padding:0;background:currentColor!important;-webkit-mask:var(--ic) center/contain no-repeat;mask:var(--ic) center/contain no-repeat}
html.dk .dk-ic>*{display:none!important}
html.dk .gly-svg,html.dk .scr-art,html.dk #tab-tools :is(.tool-card,[class*="quick"]) :is(svg,img){filter:grayscale(1) brightness(.6)}
html.dk[data-theme="dark"] :is(.gly-svg,.scr-art,#tab-tools svg){filter:grayscale(1) brightness(1.5)}
html.dk :is(.setting-row-icon,.aimodel-icon,.soa-icon){background:none!important;color:var(--dk-ink)!important;box-shadow:none!important;border:0!important;width:22px!important;height:22px!important;display:flex;align-items:center;justify-content:center}
html.dk :is(#tab-settings,.slide-page) :is(div,span):has(>.material-symbols-rounded:only-child):not(.setting-value-container,.setting-label,button){background:none!important;color:var(--dk-ink)!important}
/* same column and heading as Home */
html.dk #tab-settings.tab-view{padding:32px 36px!important}
html.dk #tab-settings>*,html.dk .slide-page :is(.ai-page-content,#about-scroll)>*,html.dk .slide-page :is(.ax-bar,.ax-chips,.ax-foot,#sugarcane-addons-list,#sugarcane-store-list),html.dk .slide-page .iframe-header{max-width:1200px!important}
html.dk #tab-settings #dkTabs{gap:12px 20px}
html.dk #tab-settings #dkTabs::before{content:"Settings";order:-2;grid-column:1/-1;font-size:28px;font-weight:700;margin:8px 0}
html.dk #tab-settings #dkTabs::after{content:"Categories";order:-1;grid-column:1/-1;font-size:14px;font-weight:700}
html.dk #tab-settings #dkTabs button,html.dk #tab-settings #dkTabs button.on{position:relative;height:auto;padding:0!important;display:block;background:none!important;color:var(--text-primary)!important;font-size:13px;font-weight:600;text-align:left!important;cursor:pointer}
html.dk #dkTabs button::before{content:"";display:block;aspect-ratio:4/3;margin-bottom:8px;border:1px solid var(--separator);border-radius:4px 22px 4px 4px;background:linear-gradient(225deg,var(--bg-body) 11px,var(--separator) 11px 16px,var(--bg-card) 16px);box-shadow:0 2px 8px rgba(15,23,42,.08);transition:transform .12s,box-shadow .12s}
html.dk #dkTabs button:hover::before{transform:translateY(-4px);box-shadow:0 10px 22px rgba(15,23,42,.14)}
html.dk #dkTabs button.on::before{background:var(--dk-ink);border-color:transparent}
html.dk #dkTabs button::after{content:"";position:absolute;left:calc(50% - 15px);top:calc(50% - 28px);width:30px;height:30px;background:var(--dk-ink);-webkit-mask:var(--c) center/contain no-repeat;mask:var(--c) center/contain no-repeat}
html.dk #dkTabs button.on::after{background:var(--bg-card)}
/* search sits on the section heading's line, like Home's document search */
html.dk #dkSetFind{display:flex;justify-content:flex-end;height:0;position:relative;z-index:2;overflow:visible}
#dkSetFind input{position:absolute;top:10px;width:260px;height:34px;box-sizing:border-box;padding:0 16px;border:2px solid transparent;border-radius:12px;background:var(--ui-chip);color:inherit;font:inherit;font-size:13px}
#dkSetFind input:focus{border-color:var(--dk-ink);outline:0!important}
html.dk #tab-settings>.settings-section-title[data-sec],html.dk .slide-page .settings-section-title{min-height:34px;display:flex;align-items:center}
/* rows: Home's document list */
html.dk #tab-settings :is(.setting-group,.settings-group),html.dk .slide-page :is(.setting-group,.settings-group){padding:4px 6px}
html.dk #tab-settings .setting-row,html.dk .slide-page .setting-row{min-height:46px;padding:4px 12px!important;border:0;border-radius:8px;gap:12px;display:flex;align-items:center}
html.dk #tab-settings .setting-row:hover,html.dk .slide-page .setting-row:hover{background:var(--ui-chip)!important}
html.dk .setting-row>.dk-row-ic{display:inline-block!important;color:var(--dk-ink)}
html.dk .setting-row>.setting-label{flex:1;display:flex;align-items:center;gap:12px;color:var(--text-primary)!important}
html.dk :is(#tab-settings,.slide-page) .setting-chevron{display:inline-block!important;opacity:.45}
html.dk .dk-choice{display:flex;gap:2px;padding:3px;margin-left:auto;border-radius:11px;background:var(--ui-chip)}
html.dk .dk-choice button{min-width:72px!important;min-height:26px;padding:0 12px!important;border:0;border-radius:8px!important;background:none;color:var(--text-secondary);font:inherit;font-size:12px;cursor:pointer}
html.dk .dk-choice button[aria-pressed=true]{background:var(--bg-card);color:var(--text-primary);font-weight:600;box-shadow:0 1px 3px rgba(0,0,0,.14)}
/* account, reset, model downloads: compact and left to right */
html.dk #settingsLoggedOut:not([style*="none"]){display:grid!important;grid-template-columns:auto 1fr auto auto;column-gap:14px;align-items:center}
html.dk #settingsLoggedOut>*{margin:0!important;grid-row:1}
html.dk #settingsLoggedOut .settings-user-avatar{grid-row:1/3;width:52px;height:52px;background:var(--ui-chip);color:var(--dk-ink)}
html.dk #settingsLoggedOut :is(.settings-user-name,.settings-user-email){grid-column:2;text-align:left;align-self:end}
html.dk #settingsLoggedOut .settings-user-email{grid-row:2!important;align-self:start}
html.dk #settingsLoggedOut button{grid-row:1/3}
html.dk #settingsLoggedOut .settings-login-btn{grid-column:3}html.dk #settingsLoggedOut .settings-perks-link-btn{grid-column:4;color:var(--text-primary)}
html.dk #tab-settings>div:has(>#resetHold){margin:24px auto 0!important}
html.dk #resetHold{width:320px}html.dk #resetSub,html.dk #about-app-version{text-align:left!important}html.dk #resetSub{width:320px;text-align:center!important}
html.dk .slide-page .aimodel-actions{justify-content:flex-end}html.dk .slide-page .aimodel-actions .addons-action-btn{flex:0 0 auto!important}
html.dk :is(#tab-settings,.slide-page) .setting-chevron{color:var(--text-secondary)!important}
html.dk :is(#tab-settings,.slide-page) .setting-row.slid .setting-chevron{display:none!important}
html.dk #perks-page-container>div:not(.iframe-header)>div:nth-child(2) :is(svg,.material-symbols-rounded),html.dk .addon-empty :is(svg,img,[data-dwi],span){filter:grayscale(1) brightness(.7)}
html.dk .slide-page .addon-card{border-radius:4px 22px 4px 4px!important}
</style>`));
const ROW={Theme:'palette','Tool View':'grid_view',Layout:'desktop_windows',Animations:'speed','Document Editor':'description','AI Features':'auto_awesome','Data Sources':'database','AI Usecases':'smart_toy','Apply Add-ons':'extension',Library:'library_books',Store:'storefront','Lock App':'lock','DyNote Functionality':'sticky_note_2','Quick Note':'edit_note','Scanner Functionality':'document_scanner','Recents Functionality':'history','About App':'info','Support Oryn':'favorite','What’s New':'new_releases',Notifications:'notifications',Wiki:'menu_book',License:'gavel','Terms of Service':'receipt_long','Privacy Policy':'shield','Third Party Notices':'description','Apply for a role':'work'};
const paintIc=()=>{document.querySelectorAll('#tab-settings .setting-row,.slide-page .setting-row').forEach(r=>{const n=ROW[r.querySelector('.setting-label')?.textContent.trim()];
  if(n&&!r.querySelector('.dk-row-ic,.setting-row-icon')){const i=el('<span class="dk-row-ic dk-ic" aria-hidden="true"></span>');i.style.setProperty('--ic',`url("${DI[n]}")`);r.prepend(i)}});
 document.querySelectorAll('#tab-settings .material-symbols-rounded,.slide-page .material-symbols-rounded').forEach(i=>{const n=i.dataset.g||i.textContent.trim(),u=DI[n==='chevron_right'?'chevron':n];
  if(u&&!i.closest('#resetHold')){i.classList.add('dk-ic');i.style.setProperty('--ic',`url("${u}")`)}})};
[set,...document.querySelectorAll('.slide-page')].forEach(n=>new MutationObserver(paintIc).observe(n,{childList:true,subtree:true}));paintIc();
[['ai','auto_awesome'],['security','shield'],['extra','extension'],['preferences','palette']].forEach(([k,n])=>tabs.querySelector(`[data-k="${k}"]`)?.style.setProperty('--c',`url("${DI[n]}")`));
[['account','person'],['defaults','description'],['addons','library_books']].forEach(([k,n])=>tabs.querySelector(`[data-k="${k}"]`)?.style.setProperty('--c',`url("${DI[n]}")`));
const sf=el('<div id="dkSetFind"><input type="search" placeholder="Search settings" aria-label="Search settings"></div>'),sq=sf.firstChild;set.prepend(sf);
/* a search looks through every category */
sq.oninput=()=>{const v=sq.value.trim().toLowerCase();pick(cur);
 set.querySelectorAll('.setting-row').forEach(r=>r.classList.toggle('dk-miss',!!v&&!(r.querySelector('.setting-label')?.textContent||'').toLowerCase().includes(v)));
 if(v){let sec;[...set.children].forEach(c=>{if(c.dataset.sec)sec=c;if(!sec||c===tabs||c===sf)return;const hit=c.matches('.settings-group:not(.dk-inrow),.dkEd')&&[...c.querySelectorAll('.setting-row:not(.dk-miss):not(.dk-inrow)')].some(r=>r.style.display!=='none');c.classList.toggle('dk-off',!hit);if(hit)sec.classList.remove('dk-off')})}
 set.querySelector(':scope>.dk-empty')?.remove();
 if(v&&![...set.querySelectorAll(':scope>:is(.settings-group,.dkEd)')].some(c=>!c.classList.contains('dk-off'))){[...set.children].forEach(c=>{if(c.dataset.sec)c.classList.add('dk-off')});set.appendChild(bigEmpty('search','No settings match your search'))}};
tabs.addEventListener('click',()=>{sq.value='';sq.oninput()});
document.head.appendChild(el('<style>html.dk .dk-miss{display:none!important}</style>'));
/* Layout preference row */
const view=$('#display-view-mode').closest('.setting-row');
const row=el('<div class="setting-row"><span class="setting-label">Layout</span></div>');
/* same value and arrow markup as the Tool View row, so the icon always matches */
row.appendChild(view.querySelector('.setting-value-container').cloneNode(true));
row.querySelector('.setting-value').removeAttribute('id');
view.after(row);
function label(){row.querySelector('.setting-value').textContent=val()==='desktop'?'Desktop':'Mobile'}
row.onclick=()=>openPicker('Layout',[{label:'Mobile',value:'mobile'},{label:'Desktop',value:'desktop'}],val(),v=>{localStorage.setItem(KEY,v);apply()});

function apply(){const r=document.documentElement;r.classList.toggle('dk',on());r.classList.toggle('dk-min',on()&&localStorage.getItem('dk_min')==='1');label();paintToggle();paintAcc();pick(cur);if(on()){greet();paintDocs()}}
const st=window.switchTab;window.switchTab=function(id){st(id);if(on()){paintAcc();if(id==='home')paintDocs();if(id==='settings')pick(cur)}};
const ct=window.closeTool;window.closeTool=function(){ct.apply(this,arguments);if(on())setTimeout(paintDocs,300)};
new MutationObserver(paintAcc).observe($('#settingsLoggedIn'),{attributes:true,subtree:true,childList:true,characterData:true});
/* keyboard: clickable divs can be tabbed to and pressed; Esc closes; / searches */
const CLICK='.nav-item,.tool-card,.setting-row,.picker-option,.picker-btn,div[onclick]:not(#picker-overlay,#picker-sheet)';
function focusable(){const d=on();document.querySelectorAll(CLICK).forEach(e=>{
 const n=e.querySelector('.tool-name');if(n){if(d)e.title=n.textContent;else e.removeAttribute('title')}
 if(d&&!e.hasAttribute('tabindex')){e.tabIndex=0;e.setAttribute('role','button');e.dataset.dkKey='1'}
 else if(!d&&e.dataset.dkKey){e.removeAttribute('tabindex');e.removeAttribute('role');delete e.dataset.dkKey}})}
let queued=false;
new MutationObserver(()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;focusable()})}).observe(document.body,{childList:true,subtree:true});
document.addEventListener('keydown',e=>{if(!on()||e.defaultPrevented)return;const t=e.target;
 if((e.key==='Enter'||e.key===' ')&&t.dataset&&t.dataset.dkKey){e.preventDefault();t.click()}
 else if(e.key==='Escape'){const i=$('#dkInfo');if(i)i.remove();else if($('#picker-overlay.open'))closePicker()}
 else if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!t.closest('input,textarea,select,[contenteditable]')){
  const box=[...document.querySelectorAll('.tab-view.active input')].find(i=>/search/i.test(i.placeholder)&&i.offsetParent);
  if(box){e.preventDefault();box.focus()}}});
/* desktop app chrome: command bar (Ctrl/Cmd+K), shortcuts */
document.head.appendChild(el(`<style>
html.dk .bottom-nav,html.dk #dkHome h1,html.dk #dkHome h3,html.dk .dk-head{user-select:none}
html.dk #dkHome h1{font-size:22px}html.dk #dkHome h3{font-size:14px}
html.dk .dk-page{height:150px;padding:14px}
html.dk .dk-row{min-height:36px;font-size:13px;padding:0 14px}
.dk-row>:nth-child(1){flex:1;min-width:0;text-align:left}.dk-row>:nth-child(n+2){width:120px;text-align:left}
.dk-head button{border:0;background:none;color:var(--text-secondary);font:inherit;font-weight:600;padding:0;cursor:pointer}
kbd{margin-left:auto;white-space:nowrap;font-family:inherit;font-size:11px;color:var(--text-secondary)}html.dk-min .dk-b kbd{display:none}
#dkMenu{position:fixed;z-index:4500;min-width:180px;padding:5px;background:var(--bg-card);border:1px solid var(--separator);border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.2)}
#dkMenu button,#dkCmd li{display:flex;width:100%;box-sizing:border-box;border:0;background:none;color:var(--text-primary);font:inherit;font-size:14px;text-align:left;padding:8px 10px;border-radius:6px;cursor:pointer}
#dkMenu button:hover,#dkMenu button:focus,#dkCmd li[aria-selected=true]{background:var(--primary-color);color:#fff}
#dkCmd{width:560px;max-width:90vw;margin-top:14vh;padding:8px;border:1px solid var(--separator);border-radius:12px;background:var(--bg-card);color:var(--text-primary);box-shadow:0 24px 70px rgba(0,0,0,.3)}
#dkCmd::backdrop{background:rgba(0,0,0,.3)}
#dkCmd input{width:100%;box-sizing:border-box;border:0;border-bottom:1px solid var(--separator);background:none;color:inherit;font:inherit;font-size:16px;padding:10px;outline:0!important}
#dkCmd ul{list-style:none;margin:6px 0 0;padding:0;max-height:46vh;overflow:auto}
</style>`));
/* window look: toolbar, compact sidebar, flat panels, two-pane settings */
document.head.appendChild(el(`<style>
#dkBar{display:none}
html.dk #dkBar{display:flex;position:fixed;top:0;left:var(--dkw);right:0;height:44px;z-index:900;align-items:center;justify-content:space-between;gap:12px;padding:0 16px;border-bottom:1px solid var(--separator);background:var(--bg-card);user-select:none}
#dkBar b{font-size:14px}
#dkBar button{font:inherit;font-size:13px;color:var(--text-secondary);width:300px;text-align:left;padding:5px 10px;border:1px solid var(--separator);border-radius:6px;background:var(--bg-body);cursor:text}
html.dk .tab-view:not(#tab-recents){padding-top:64px!important}
html.dk #tab-recents{padding-top:44px!important;box-sizing:border-box}
html.dk{--dkw:216px}html.dk.dk-min{--dkw:60px}
html.dk .bottom-nav{padding:10px 8px!important;gap:1px;background:var(--bg-body)!important;backdrop-filter:none!important}
html.dk .bottom-nav .nav-item,html.dk .bottom-nav .dk-b{flex:0 0 30px!important;min-height:30px;height:30px;font-size:13px!important;border-radius:6px;gap:9px}
html.dk .bottom-nav .nav-item svg,html.dk .bottom-nav .dk-b svg{width:17px;height:17px}
html.dk .bottom-nav .nav-item.active{background:var(--primary-color);color:#fff!important}
html.dk .bottom-nav .nav-item.active *{color:#fff!important}
html.dk .bottom-nav .nav-item.active svg{filter:brightness(0) invert(1)}
html.dk .dk-logo{min-height:34px;margin-bottom:6px}html.dk .dk-logo img{height:22px}
html.dk #nav-home{margin-top:12px}
html.dk #dkHome h1,html.dk #tab-settings>h2,html.dk .scr-banner{display:none!important}
html.dk .dk-page{height:118px;border-radius:6px}html.dk .dk-cards{grid-template-columns:repeat(auto-fill,minmax(128px,1fr))}
html.dk .dk-card b{font-size:12px;font-weight:500}
html.dk .dk-list{border:1px solid var(--separator);border-radius:6px}
html.dk .tool-card{border-radius:6px;box-shadow:none;border:1px solid var(--separator)}
html.dk #tab-settings .setting-group,html.dk #tab-settings .settings-group{border-radius:8px;box-shadow:none;border:1px solid var(--separator)}
html.dk #tab-settings .setting-row{padding:9px 14px;font-size:13px}
html.dk #tab-settings.tab-view{position:relative;padding-left:220px!important;padding-right:24px!important}
html.dk #tab-settings>*{max-width:720px;margin-left:0}
html.dk #dkTabs{position:absolute;left:16px;top:64px;width:180px;margin:0;flex-direction:column;flex-wrap:nowrap;gap:1px;border:0}
html.dk #dkTabs button{border:0;text-align:left;min-height:30px;padding:0 10px;border-radius:6px;font-size:13px;font-weight:500}
html.dk #dkTabs button.on{background:var(--primary-color);color:#fff}

/* settings and its pages, drawn like Home: heading, page cards, white panels; neutral, mouse sized */
html.dk #tab-settings,html.dk .slide-page,#dkOverview{--primary-color:#4b5563;--primary-light:color-mix(in srgb,var(--text-secondary) 14%,transparent)}
html.dk[data-theme="dark"] :is(#tab-settings,.slide-page,#dkOverview){--primary-color:#8b95a3}
html.dk #tab-settings.tab-view{padding:40px 60px 32px!important}
html.dk #tab-settings>*{max-width:1100px;margin-left:auto!important;margin-right:auto!important}
html.dk #tab-settings #dkTabs{position:static!important;width:auto!important;display:grid!important;grid-template-columns:repeat(7,minmax(0,1fr));gap:14px;margin:0 auto 20px!important}
html.dk #tab-settings>.settings-section-title[data-sec],html.dk .slide-page .settings-section-title{font-size:14px;font-weight:700;text-transform:none;letter-spacing:0;color:var(--text-primary);margin-top:18px!important;margin-bottom:10px!important;padding:0}
html.dk #tab-settings :is(.setting-group,.settings-group),html.dk .slide-page :is(.setting-group,.settings-group),html.dk .slide-page .aimodel-card,html.dk #settingsUserSection,html.dk .settings-offline-account{background:var(--bg-card)!important;border:1px solid var(--separator)!important;border-radius:12px!important;box-shadow:none!important;overflow:hidden;margin-bottom:12px!important}
html.dk #tab-settings .setting-row,html.dk .slide-page .setting-row{min-height:40px;padding:4px 18px!important;font-size:13px;border-bottom:1px solid var(--separator);cursor:default;transform:none!important}
html.dk #tab-settings .setting-row:last-child,html.dk .slide-page .setting-row:last-child{border-bottom:0}
html.dk #tab-settings .setting-row[onclick],html.dk .slide-page .setting-row[onclick]{cursor:pointer}
html.dk #tab-settings .setting-row[onclick]:hover,html.dk .slide-page .setting-row[onclick]:hover{background:color-mix(in srgb,var(--text-secondary) 8%,transparent)}
html.dk #tab-settings .setting-chevron,html.dk .slide-page .setting-chevron{display:none}
html.dk #tab-settings :is(button:not([role=tab]),.perks-google-btn),html.dk .slide-page button{width:auto!important;min-height:28px;border-radius:6px!important;font-size:12px}
html.dk .slide-page.slide-open{position:fixed!important;top:0!important;right:0!important;bottom:0!important;left:var(--dkw)!important;width:auto!important;height:auto!important;transform:none!important;transition:none!important;z-index:1050;box-shadow:none;background:radial-gradient(color-mix(in srgb,var(--text-secondary) 22%,transparent) 1.2px,transparent 1.6px) 0 0/24px 24px,var(--bg-body)!important}
html.dk .slide-page .iframe-header{flex-direction:row-reverse;justify-content:flex-end;gap:8px;height:auto;width:calc(100% - 120px)!important;max-width:1100px;margin:40px auto 6px;padding:0;background:none;border:0;backdrop-filter:none}
html.dk .slide-page .iframe-title{position:static;transform:none;margin:0;font-size:30px;font-weight:700}
html.dk .slide-page .close-tool-btn{position:static;transform:none;font-size:0;width:28px;height:28px;padding:0;border:1px solid var(--separator);border-radius:6px;background:var(--bg-card);color:var(--text-secondary);cursor:pointer}
html.dk .slide-page .close-tool-btn::before{content:"";display:block;width:7px;height:7px;margin:10px 0 0 11px;border:solid currentColor;border-width:0 0 1.8px 1.8px;transform:rotate(45deg)}
html.dk .slide-page :is(.page-hero,.ab-hero){display:none!important}
html.dk .slide-page :is(.ai-page-content,#about-scroll)>*,html.dk .slide-page :is(.ax-bar,.ax-chips,.ax-foot,#sugarcane-addons-list,#sugarcane-store-list){width:calc(100% - 120px);max-width:1100px;margin-left:auto!important;margin-right:auto!important;padding-left:0;padding-right:0;box-sizing:border-box}
html.dk .slide-page .addons-search-box{height:30px;border-radius:6px;box-shadow:none;border:1px solid var(--separator)}
html.dk .slide-page .addons-action-btn{padding:5px 10px!important;font-size:12px!important}
html.dk .slide-page :is(#sugarcane-addons-list,#sugarcane-store-list){display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px;align-content:start}
html.dk .slide-page :is(#sugarcane-addons-list,#sugarcane-store-list) .addon-card{border-radius:12px}
html.dk .slide-page#support-page-container>div:not(.iframe-header)>div:first-child{display:none!important}
html.dk .slide-page#support-page-container>div:not(.iframe-header)>div:last-child{width:calc(100% - 120px);max-width:1100px!important;margin:12px auto!important;padding:0!important;display:block!important;background:var(--bg-card);border:1px solid var(--separator);border-radius:12px}
html.dk .slide-page#support-page-container>div:not(.iframe-header)>div:last-child>*{margin:0!important;padding:10px 18px!important;background:none!important;border:0!important;border-bottom:1px solid var(--separator)!important;border-radius:0!important;box-shadow:none!important}
html.dk .slide-page#support-page-container>div:not(.iframe-header) :is(button,a.github-button){width:auto!important;padding:5px 14px!important;font-size:12px!important;border-radius:6px!important}
html.dk .slide-page#perks-page-container>div:not(.iframe-header)>div:first-child{display:none!important}
html.dk .slide-page#perks-page-container>div:not(.iframe-header)>div:nth-child(2){width:calc(100% - 120px);max-width:1100px!important;margin:12px auto!important;padding:0!important;display:block!important;background:var(--bg-card);border:1px solid var(--separator);border-radius:12px}
html.dk .slide-page#perks-page-container>div:not(.iframe-header)>div:nth-child(2)>*{margin:0!important;padding:10px 18px!important;background:none!important;border:0!important;border-bottom:1px solid var(--separator)!important;border-radius:0!important;box-shadow:none!important}
html.dk .slide-page#perks-page-container>div:not(.iframe-header) :is(button,a.github-button){width:auto!important;padding:5px 14px!important;font-size:12px!important;border-radius:6px!important}
html.dk .slide-page .aimodel-card{padding:12px 18px!important}
html.dk #settingsUserSection,html.dk #settingsUserSection>div{align-items:flex-start!important;text-align:left!important}
html.dk #settingsUserSection>div>*{margin-left:0!important;margin-right:0!important}
</style>`));
const bar=el('<header id="dkBar"><b></b><button type="button">Search documents, tools and commands</button></header>');
document.body.appendChild(bar);
bar.querySelector('button').onclick=e=>{e.stopPropagation();palette()};
const paintBar=()=>{const t=document.querySelector('.tab-view.active'),k=t?t.id.slice(4):'home';bar.firstChild.textContent=(pages.find(x=>x[0]===k)||['',''])[1]};
new MutationObserver(paintBar).observe($('#tab-home').parentNode,{attributes:true,subtree:true,attributeFilter:['class']});


const locked=()=>localStorage.getItem('app_setup_done')!=='true'||!!$('.fullscreen-overlay.active');
const mac=/Mac|iPad/.test(navigator.platform);
const pages=[['home','Home'],['recents','Recents'],['tools','Tools'],['settings','Settings']];
/* menu bar and status bar */
document.head.appendChild(el(`<style>
#dkStat{display:none}
html.dk #dkStat{display:flex;position:fixed;left:var(--dkw);right:0;bottom:0;height:24px;z-index:900;align-items:center;justify-content:space-between;padding:0 12px;border-top:1px solid var(--separator);background:var(--bg-card);color:var(--text-secondary);font-size:12px;user-select:none}
html.dk .tab-view:not(#tab-recents){padding-bottom:44px!important}html.dk #tab-recents{padding-bottom:24px!important}
html.dk #dkBar nav{display:flex;gap:2px;margin-right:auto}
html.dk #dkBar nav button{width:auto;border:0;background:none;color:var(--text-primary);cursor:default;padding:4px 9px}
html.dk #dkBar nav button:hover{background:color-mix(in srgb,var(--primary-color) 14%,transparent)}
#dkMenu kbd{padding-left:24px}#dkMenu button:hover kbd,#dkMenu button:focus kbd{color:#fff}
html.dk #tab-tools .tools-grid{grid-template-columns:repeat(auto-fill,minmax(130px,1fr))!important;gap:10px}
html.dk #tab-tools .tools-grid .tool-card{flex-direction:column;justify-content:center;gap:8px;padding:12px 8px;min-height:104px;text-align:center}
html.dk #tab-tools .tools-grid .tool-card svg.tool-icon-main,html.dk #tab-tools .tools-grid .tool-card span.tool-icon-main{width:36px;height:36px;margin:0;padding:0;font-size:30px;flex:none}
</style>`));
/* layout fixes: unclipped list, level cards, compact account card */
document.head.appendChild(el(`<style>
html.dk #app-container{padding-bottom:0!important}
html.dk #dkHome>*{flex-shrink:0}
html.dk .dk-cards{grid-template-columns:repeat(5,minmax(0,1fr));align-items:start}
html.dk .dk-card{display:flex;flex-direction:column;justify-content:flex-start;align-items:stretch}
html.dk #settingsUserSection{margin:0 0 10px;padding:16px;border-radius:8px;border:1px solid var(--separator);box-shadow:none}
html.dk #settingsLoggedIn[style*="block"]{display:grid!important;position:static;grid-template-columns:auto minmax(0,1fr) auto;column-gap:16px;align-items:center;text-align:left!important;padding:0!important}
html.dk #settingsLoggedIn .settings-user-avatar{grid-column:1;grid-row:1/4;width:64px;height:64px;margin:0!important}
html.dk #settingsLoggedIn .settings-user-name,html.dk #settingsLoggedIn .settings-user-email,html.dk #suRoleBadge{grid-column:2;text-align:left;margin:0;justify-content:flex-start;position:relative;z-index:1}
html.dk #settingsLoggedIn .settings-user-name{grid-row:1;font-size:16px}
html.dk #settingsLoggedIn .settings-user-email{grid-row:2;font-size:13px}
html.dk #suRoleBadge{padding:0!important;grid-row:3;margin-top:6px;flex-wrap:wrap;gap:4px}
html.dk #settingsLoggedIn .settings-user-avatar,html.dk #logoutMainBtn,html.dk #logoutConfirmWrap{position:relative;z-index:1}
html.dk #logoutMainBtn{grid-column:3;grid-row:1/4;width:auto;margin:0;padding:6px 14px;font-size:13px;border:1px solid var(--separator);border-radius:6px;cursor:pointer}
html.dk #logoutConfirmWrap{grid-column:1/-1}
html.dk #tab-settings .setting-label,html.dk #tab-settings .setting-value{font-size:13px}
</style>`));
const sk=mac?'⌘K':'Ctrl K';
const go=(k)=>()=>{leave();switchTab(k)};
const MENUS={File:[['New document',()=>openNewDocFromFab(),'Alt N'],['All templates',()=>openTemplatesLink()],['Search…',()=>palette(),sk]],
 View:[['Toggle sidebar',()=>tg.click(),'Alt B'],['Full screen',()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen?.()]],
 Go:pages.map(([k,t],n)=>[t,go(k),'Alt '+(n+1)])};
const menus=el('<nav aria-label="Menu bar"></nav>');
function drop(btn){const b=btn.getBoundingClientRect();document.querySelector('#dkMenu')?.remove();
 const m=el('<div id="dkMenu" role="menu"></div>');
 MENUS[btn.textContent].forEach(([t,fn,k])=>{const i=el(`<button role="menuitem">${t}<kbd>${k||''}</kbd></button>`);i.onclick=()=>{if(!locked())fn()};
  m.appendChild(i)});
 m.onkeydown=e=>{const x=document.activeElement,n=e.key==='ArrowDown'?x.nextElementSibling||m.firstChild:e.key==='ArrowUp'?x.previousElementSibling||m.lastChild:null;if(n){e.preventDefault();n.focus()}else if(e.key==='Escape')btn.focus()};
 document.body.appendChild(m);m.style.left=b.left+'px';m.style.top=b.bottom+2+'px';m.firstChild.focus()}
Object.keys(MENUS).forEach(n=>{const b=el(`<button type="button" aria-haspopup="menu">${n}</button>`);
 b.onclick=e=>{e.stopPropagation();if(!locked())drop(b)};b.onmouseenter=()=>{if(document.querySelector('#dkMenu')&&!locked())drop(b)};menus.appendChild(b)});
bar.querySelector('b').after(menus);
bar.querySelector('b').style.minWidth='64px';
const stat=el('<footer id="dkStat"><span></span><span></span></footer>');document.body.appendChild(stat);
async function paintStat(){const n=(await docs()).length;stat.firstChild.textContent=n+(n===1?' document':' documents')+' on this device';stat.lastChild.textContent=navigator.onLine?'Online':'Offline'}
['online','offline','focus'].forEach(t=>addEventListener(t,paintStat));
new MutationObserver(paintStat).observe($('#tab-home').parentNode,{attributes:true,subtree:true,attributeFilter:['class']});
paintStat();
/* tools open inside the window, beside the sidebar */
document.head.appendChild(el(`<style>
html.dk #tool-iframe-container{left:var(--dkw)!important;width:calc(100% - var(--dkw))!important;z-index:1100;transform:none!important;box-shadow:none!important;transition:none!important}
html.dk #tool-iframe-container .iframe-header{height:44px;min-height:44px;padding:0;box-sizing:border-box;align-items:center}
html.dk #tool-iframe-container .iframe-title{font-size:14px}
html.dk #tool-iframe-container .close-tool-btn{left:auto;right:8px;bottom:8px;padding:5px 12px;border:1px solid var(--separator);border-radius:6px;cursor:pointer}
html.dk #tool-iframe-container .close-tool-btn::before{display:none}
html.dk #tool-iframe-container .close-tool-btn::after{content:"Close";font-size:13px}
html.dk #o-scrim,html.dk #o-edge{display:none}
html.dk body.o-pushed .tab-view,html.dk body.o-pushed .bottom-nav{transform:none}
</style>`));
const leave=()=>{const o=$('#dkOverview');if(o)o.hidden=true;hide();if($('#tool-iframe-container.visible'))closeTool()};
nav.addEventListener('click',e=>{if(on()&&e.target.closest('.nav-item'))leave()},true);
acc.addEventListener('click',leave,true);
paintBar();
const cmd=el('<dialog id="dkCmd" aria-label="Search and commands"><div class="mh"><h2>Command Palette</h2><button type="button" class="mx" aria-label="Close"></button></div><div class="bar"><input placeholder="Search every tool and document…" aria-label="Search" autocomplete="off" spellcheck="false"></div><ul role="listbox"></ul></dialog>');
document.body.appendChild(cmd);
cmd.querySelector('.mx').onclick=()=>cmd.close();
const inp=cmd.querySelector('input'),ul=cmd.querySelector('ul');let items=[],shown=[],at=0;
function draw(){const q=inp.value.trim().toLowerCase();shown=items.filter(i=>i[0].toLowerCase().includes(q)).slice(0,30);at=Math.max(0,Math.min(at,shown.length-1));
 let head='';ul.innerHTML=shown.length?shown.map((i,n)=>{const g=i[2]==='Tool'?'Tools':i[2]==='Document'?'Documents':'Actions',h=g!==head?`<li class="h">${head=g}</li>`:'';return h+`<li role="option" data-n="${n}" aria-selected="${n===at}"><s class="${g}"></s>${esc(i[0])}<kbd>${g==='Actions'?i[2]||'':''}</kbd></li>`}).join(''):'<li>No matches</li>';
 ul.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})}
function run(i){if(!i)return;cmd.close();if(!locked())i[1]()}
async function palette(){if(!on()||locked()||cmd.open)return;
 items=[['New document',()=>openNewDocFromFab(),'Alt N'],...pages.map(([k,t],n)=>[t,()=>{leave();switchTab(k)},'Alt '+(n+1)])];
 try{renderTools()}catch(e){}
 document.querySelectorAll('#tab-tools .tool-card').forEach(c=>{const n=c.querySelector('.tool-name')?.textContent.trim();if(n&&!items.some(i=>i[0]===n))items.push([n,()=>c.click(),'Tool'])});
 inp.value='';at=0;cmd.showModal();draw();
 (await docs()).forEach(d=>items.push([d.title||'Untitled',()=>openDoc(d.id,d.title),'Document']));draw()}
inp.oninput=()=>{at=0;draw()};
inp.onkeydown=e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();at+=e.key==='ArrowDown'?1:-1;draw()}else if(e.key==='Enter'){e.preventDefault();run(shown[at])}};
ul.onclick=e=>{const li=e.target.closest('[data-n]');if(li)run(shown[li.dataset.n])};
cmd.onclick=e=>{if(e.target===cmd)cmd.close()};
const find=el(`<button class="dk-only dk-b">${icon('M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4')}<span class="dk-t">Search</span><kbd>${mac?'⌘K':'Ctrl K'}</kbd></button>`);
const add=el(`<button class="dk-only dk-b">${icon('M12 5v14M5 12h14')}<span class="dk-t">New document</span><kbd>Alt N</kbd></button>`);
find.title='Search';add.title='New document';find.onclick=e=>{e.stopPropagation();palette()};add.onclick=()=>{if(!locked())openNewDocFromFab()};
nav.querySelector('.dk-logo').after(add,find);
document.addEventListener('keydown',e=>{if(!on()||locked())return;
 if((e.ctrlKey||e.metaKey)&&e.code==='KeyK'){e.preventDefault();palette()}
 else if(e.key==='Escape')document.querySelector('#dkMenu')?.remove();
 else if(e.altKey&&!e.ctrlKey&&!e.metaKey&&!cmd.open){const n=+e.code.replace('Digit','')-1;
  if(e.code==='KeyN'){e.preventDefault();openNewDocFromFab()}else if(e.code==='KeyB'){e.preventDefault();tg.click()}else if(pages[n]){e.preventDefault();leave();switchTab(pages[n][0])}}});
/* one icon rail on the left, nothing on top or bottom; icons are the editor's Material Symbols */
document.head.appendChild(el(`<style>
@font-face{font-family:'OrynSym';font-display:block;src:url('vendor/fonts/MaterialSymbolsOutlined%5BFILL%2CGRAD%2Copsz%2Cwght%5D.woff2') format('woff2')}
html.dk,html.dk.dk-min{--dkw:60px}
html.dk #dkBar,html.dk #dkStat,html.dk .dk-logo,html.dk .bottom-nav .dk-tg{display:none!important}
html.dk .bottom-nav{padding:12px 0!important;gap:8px;align-items:center!important;background:var(--bg-card)!important;box-shadow:1px 0 8px rgba(15,23,42,.06)}
html.dk .bottom-nav .nav-item,html.dk .bottom-nav .dk-b{flex:0 0 40px!important;width:40px;height:40px;min-height:40px;margin:0!important;padding:0!important;gap:0;justify-content:center!important;align-items:center;border:0;border-radius:10px;background:none;color:var(--dk-ink)!important}
html.dk .bottom-nav .nav-item>*,html.dk .bottom-nav .dk-b>*{display:none!important}
html.dk .bottom-nav [data-ic]::before{content:attr(data-ic)!important;display:block!important;position:static;margin:0!important;width:auto;height:auto;background:none;transform:none;opacity:1;font:400 24px/1 "OrynSym";font-feature-settings:"liga";white-space:nowrap;color:inherit}
html.dk .bottom-nav [data-ic]::after{display:none!important}
html.dk .bottom-nav [data-ic]:hover{background:color-mix(in srgb,var(--dk-ink) 9%,transparent)}
html.dk .bottom-nav .nav-item.active{background:color-mix(in srgb,var(--dk-ink) 15%,transparent)!important}
html.dk #nav-home{margin-top:8px!important}
html.dk .bottom-nav .nav-item.active.active{color:var(--dk-ink)!important}
html.dk .bottom-nav .dk-low{margin-top:auto!important}
html.dk .tab-view:not(#tab-recents){padding-top:32px!important;padding-bottom:32px!important}
html.dk #tab-recents{padding:0!important}
</style>`));
const rail=(b,ic,label)=>{b.dataset.ic=ic;b.title=label;b.setAttribute('aria-label',label);return b};
const btn=(ic,label,fn)=>{const b=rail(el('<button type="button" class="dk-only dk-b"></button>'),ic,label);b.onclick=()=>{if(!locked()){leave();fn()}};return b};
rail(add,'add','New document (Alt N)');rail(find,'search','Search ('+sk+')');
[['home','home','Home'],['recents','history','Recents'],['tools','apps','Tools'],['settings','settings','Settings']].forEach(([k,ic,t])=>rail($('#nav-'+k),ic,t));
tg.classList.add('dk-tg');
const dark=()=>{const t=document.documentElement.getAttribute('data-theme');return t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches)};
const full=btn('fullscreen','Full screen',()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen?.());
/* three dots: sidebar and full screen open upwards, a click elsewhere folds them away */
const plain=(ic,label)=>rail(el('<button type="button" class="dk-only dk-b"></button>'),ic,label);
const side=plain('side','Expand sidebar'),more=plain('more','More'),fold=el('<div class="dk-only dk-more dk-low"></div>');
full.onclick=()=>{if(!locked())document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen?.()};
const unfold=v=>{fold.classList.toggle('open',v);more.setAttribute('aria-expanded',v)};unfold(false);
more.onclick=()=>unfold(!fold.classList.contains('open'));
fold.append(side,full,more);nav.append(fold,rail(acc,'person','Account'));
document.addEventListener('click',e=>{if(!fold.contains(e.target))unfold(false)},true);
document.addEventListener('keydown',e=>{if(e.key==='Escape')unfold(false)});
addEventListener('blur',()=>unfold(false));
const svg=d=>`url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='#000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'><path d='${d}'/></svg>`)}")`;
document.head.appendChild(el(`<style>
.dk-more{display:none}html.dk .dk-more{display:flex;flex-direction:column;align-items:center;gap:8px}html.dk.dk-open .dk-more{align-items:stretch}
html.dk .bottom-nav .dk-more:not(.open)>:not([data-ic="more"]){display:none!important}
html.dk [data-ic="more"]{--ic:${svg('M5 12h.01M12 12h.01M19 12h.01').replace('stroke-width%3D\'1.8','stroke-width%3D\'3.4')}}
html.dk [data-ic="side"]{--ic:${svg('M4 5h16v14H4zM10 5v14')}}
html.dk .dk-notif{display:flex}
html.dk:has(#home-notif-btn.notif-visible #home-notif-dot:not([style*="none"])) .dk-notif .setting-label::after{content:"";width:8px;height:8px;border-radius:50%;background:#ff3b30}
html.dk #notif-sheet-overlay{align-items:center;justify-content:center;z-index:4600}
html.dk #notif-sheet{width:min(520px,90vw);max-height:80vh;border-radius:18px}
html.dk #notif-sheet-handle{display:none}
</style>`));
/* start screen: Word/Docs structure (greeting, templates, searchable file table) on folded-corner paper */
document.head.appendChild(el(`<style>
html.dk #dkHome{max-width:960px;margin:0 auto;gap:16px}
html.dk #dkHome h1{display:block!important;font-size:28px!important;margin:8px 0 12px}
html.dk .dk-cards{grid-template-columns:repeat(5,minmax(0,1fr));gap:20px}
html.dk .dk-card b{font-size:13px;font-weight:600}
html.dk .dk-page{position:relative;height:auto;aspect-ratio:3/4;padding:18px 14px;border-radius:4px 22px 4px 4px;box-shadow:0 2px 8px rgba(15,23,42,.08);transition:transform .15s,box-shadow .15s}
html.dk .dk-page::after{content:"";position:absolute;top:-1px;right:-1px;width:22px;height:22px;border-radius:0 0 0 6px;background:linear-gradient(45deg,color-mix(in srgb,var(--dk-ink) 22%,var(--bg-card)) 50%,var(--bg-body) 50%)}
html.dk .dk-card:hover .dk-page,html.dk .dk-card:focus-visible .dk-page{transform:translateY(-4px);box-shadow:0 10px 22px rgba(71,85,105,.2)}
html.dk .dk-card:first-child .dk-page{background:var(--dk-ink);border-color:transparent}
html.dk .dk-card:first-child .dk-plus{color:var(--bg-card)}
html.dk .dk-card:nth-child(3) .dk-page{align-items:center}
html.dk .dk-card:nth-child(4) .dk-page i:nth-child(2){height:42%;border-radius:4px;background:color-mix(in srgb,var(--dk-ink) 18%,transparent)}
html.dk .dk-card:nth-child(4) .dk-page i:nth-child(n+5){display:none}
#dkFind{display:flex;justify-content:space-between;align-items:center;gap:16px;margin-top:20px}
#dkFind input{width:260px;padding:8px 16px;border:1px solid var(--separator);border-radius:999px;background:var(--bg-card);color:inherit;font:inherit;font-size:13px}
html.dk .dk-list{background:none;border:0;border-radius:0;min-height:0}
html.dk .dk-row{min-height:46px;border-radius:8px}
html.dk .dk-row:not(.dk-head)>:first-child::before{color:var(--dk-ink)}
</style>`));
const h3=home.querySelectorAll('h3')[1],findRow=el('<div id="dkFind"><input type="search" placeholder="Search your documents" aria-label="Search your documents"></div>');
h3.style.margin='0';h3.before(findRow);findRow.prepend(h3);
const q=findRow.querySelector('input'),dlist=home.querySelector('.dk-list');
/* the fade under the row shows only while it is stuck to the top */
['#tab-home','#tab-recents'].forEach(t=>$(t).addEventListener('scroll',e=>findRow.classList.toggle('stuck',findRow.getBoundingClientRect().top<=e.currentTarget.getBoundingClientRect().top+1),{passive:true}));
/* Home heading: blurs from "Recent documents" to "All documents" once the row sticks */
const H=['Recent documents','All documents'];
/* the old title fades out over the new one as it fades in, both softly blurred */
function homeTitle(){const want=H[+findRow.classList.contains('stuck')];if(!H.includes(h3.textContent)||h3.textContent===want)return;
 findRow.querySelector('.dk-ghost')?.remove();const old=h3.cloneNode(true);old.className='dk-ghost';old.setAttribute('aria-hidden','true');
 old.style.cssText=`position:absolute;margin:0;pointer-events:none;white-space:nowrap;left:${h3.offsetLeft}px;top:${h3.offsetTop}px`;
 findRow.appendChild(old);h3.textContent=want;
 const soft={filter:'blur(6px)',opacity:0},clear={filter:'blur(0px)',opacity:1},t={duration:420,easing:'ease-in-out',fill:'both'};
 h3.getAnimations().forEach(a=>a.cancel());h3.animate([soft,clear],t);old.animate([clear,soft],t).onfinish=()=>old.remove()}
$('#tab-home').addEventListener('scroll',homeTitle,{passive:true});
const filter=()=>{const v=q.value.trim().toLowerCase();dlist.querySelectorAll('.dk-row:not(.dk-head)').forEach(r=>r.style.display=r.firstChild.textContent.toLowerCase().includes(v)?'':'none');
 const rows=[...dlist.querySelectorAll('.dk-row:not(.dk-head)')],none=!!v&&!rows.some(r=>r.style.display!=='none');dlist.style.display=none?'none':'';
 let e=dlist.parentNode.querySelector(':scope>.dk-empty');if(none&&!e)dlist.after(bigEmpty('search','No documents match your search'));else if(!none)e?.remove()};
q.addEventListener('input',filter);new MutationObserver(filter).observe(dlist,{childList:true});
/* Home: list/grid switch and a preview drawn by the editor itself, in the editor's control style */
document.head.appendChild(el(`<style>
html.dk{--ui-chip:color-mix(in srgb,var(--text-secondary) 10%,var(--bg-card))}
html.dk #dkHome{max-width:1200px}
@media (min-width:1151px){html.dk #tab-home:has(#dkPrev:not([hidden])){padding-right:396px!important}
html.dk:has(#tab-home.active #dkPrev:not([hidden])) #dkCount{right:380px}}
html.dk #dkFind{margin:28px 0 16px;flex-wrap:wrap;row-gap:12px}
html.dk :is(#tab-home,#tab-recents) #dkFind{position:sticky;top:-32px;z-index:20;margin:16px 0 4px;padding:12px 0;background:var(--bg-body)}
html.dk :is(#tab-home,#tab-recents) #dkFind::after{content:"";position:absolute;top:100%;left:0;right:0;height:36px;pointer-events:none;background:linear-gradient(var(--bg-body),transparent);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);-webkit-mask-image:linear-gradient(#000 30%,transparent);mask-image:linear-gradient(#000 30%,transparent);opacity:0;transition:opacity .2s}
html.dk :is(#tab-home,#tab-recents) #dkFind.stuck::after{opacity:1}
html.dk #tab-recents#tab-recents #dkFind{top:-40px;margin:0 0 4px}
#dkPrev .z{display:flex;align-items:center;gap:6px}#dkPrev .z b{flex:1;min-width:0}
#dkPrev dl{display:grid;grid-template-columns:repeat(3,1fr);gap:16px 8px;margin:0;padding:8px 10px}
#dkPrev dt{font-size:10px;color:var(--text-secondary)}#dkPrev dd{margin:0;font-size:11px;font-weight:600}
html.dk #dkPrev .z button{min-width:34px;padding:6px 10px;border-radius:12px;background:var(--ui-chip);color:var(--text-primary)}
#dkFind .r{display:flex;align-items:center;gap:10px}
#dkSeg{display:flex;gap:4px;padding:4px;border-radius:15px;background:var(--ui-chip)}
#dkSeg button{display:flex;padding:7px 14px;border:0;border-radius:12px;background:none;color:var(--text-secondary);cursor:pointer}
#dkSeg button[aria-pressed=true]{background:var(--bg-card);color:var(--dk-ink);box-shadow:0 1px 3px rgba(0,0,0,.1)}
#dkSeg svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
html.dk #dkFind input{border-radius:12px;background:var(--ui-chip);border:2px solid transparent}
html.dk #dkFind input:focus{border-color:var(--dk-ink);outline:0!important}
html.dk .dk-list{background:var(--bg-card);border:1px solid var(--separator);border-radius:18px;padding:8px}
html.dk .dk-row{border-radius:12px}html.dk .dk-row.sel{background:var(--ui-chip)}
html.dk .dk-list.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px}
.dk-list.grid .dk-head{display:none!important}
html.dk .dk-list.grid .dk-row{flex-direction:column;justify-content:center;height:120px;gap:6px;text-align:center;background:var(--ui-chip)}
html.dk .dk-list.grid .dk-row.sel{box-shadow:inset 0 0 0 2px var(--dk-ink)}
.dk-list.grid .dk-row>span{flex:0 0 auto!important;width:100%!important;text-align:center!important;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dk-list.grid .dk-row>span:nth-child(3){display:none}
#dkPrev{display:flex;flex-direction:column;gap:8px;position:fixed;top:env(titlebar-area-height,0px);right:0;bottom:0;width:360px;box-sizing:border-box;padding:16px;background:var(--bg-card);border-left:1px solid var(--separator)}
#dkPrev[hidden]{display:none}
html.dk .dk-page{aspect-ratio:4/3}
#dkPrev iframe{width:100%;flex:1;min-height:0;border:0;border-radius:12px;background:transparent}
#dkPrev b{padding:0 6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#dkPrev button{border:0;border-radius:999px;padding:9px;background:var(--dk-ink);color:#fff;font:inherit;font-weight:600;cursor:pointer}
</style>`));
const split=el('<div id="dkSplit"><div></div><aside id="dkPrev" hidden><div class="z"><b></b><button type="button" data-z="0.8" aria-label="Zoom out">−</button><button type="button" data-z="0" title="Reset zoom">100%</button><button type="button" data-z="1.25" aria-label="Zoom in">+</button></div><dl></dl><button type="button" class="go">Open</button></aside></div>'),prev=split.lastChild;
findRow.before(split);split.firstChild.append(findRow,dlist);
const seg=el(`<div id="dkSeg" role="group" aria-label="View">
<button type="button" data-v="list" title="List view" aria-label="List view"><svg viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></svg></button>
<button type="button" data-v="grid" title="Grid view" aria-label="Grid view"><svg viewBox="0 0 24 24"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/></svg></button></div>`);
const right=el('<div class="r"></div>');right.append(q,seg);findRow.append(right);
/* one setting with Settings > Tool View, changed from either place */
const mode=()=>localStorage.getItem('view_mode')||'grid';
function paintView(){const v=mode();dlist.classList.toggle('grid',v==='grid');document.documentElement.classList.toggle('dk-sgrid',v==='grid');[...seg.children].forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===v))}
seg.onclick=e=>{const b=e.target.closest('button');if(!b)return;const v=b.dataset.v;localStorage.setItem('view_mode',v);
 $('#display-view-mode').textContent=v==='grid'?'Grid View':'List View';window.renderTools?.();paintView();sliders()};
new MutationObserver(paintView).observe($('#display-view-mode'),{childList:true,characterData:true,subtree:true});paintView();
let frame=null,shownDoc=null,wait=0;
function details(d){let pages=[];try{const j=typeof d.data==='string'?JSON.parse(d.data):d.data;pages=(j&&j.pages)||[]}catch(e){}
 const words=pages.reduce((n,h)=>n+(new DOMParser().parseFromString(String(h).replace(/</g,' <'),'text/html').body.textContent||'').split(/\s+/).filter(Boolean).length,0);
 return [['Modified',date(d.modified)],['Created',date(d.created||d.modified)],['Last opened',date(d.lastOpened)],['Size',kb(d.live?d.size:size(d))],['Pages',pages.length||1],['Words',words],['Location',d.live?'Google Drive':'This device']]}
function ensureFrame(){if(!frame){frame=el('<iframe title="Document preview" tabindex="-1" src="sceditor.html#preview"></iframe>');prev.querySelector('#dkCards,dl').before(frame)}}
function render(){clearInterval(wait);let n=0;wait=setInterval(()=>{const w=frame.contentWindow;
 if(w&&w.scPreview&&w.document.readyState==='complete'){clearInterval(wait);w.scPreview(up||(shownDoc.live?shownDoc:shownDoc.id),getComputedStyle(prev).backgroundColor)}else if(++n>80)clearInterval(wait)},250)}
function pick_(r,d){dlist.querySelector('.sel')?.classList.remove('sel');r.classList.add('sel');
 upEnd();shownDoc=d;prev.hidden=false;prev.querySelector('b').textContent=d.title||'Untitled';
 prev.querySelector('dl').innerHTML=details(d).map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('');
 ensureFrame();previewActs?.(d);
 if(!d.live||d.data)return render();
 clearInterval(wait);
 previewEngine?.().then(w=>w.driveGetContent(d.id)).then(t=>{if(!t)return;d.data=t;if(shownDoc===d)pick_(dlist.querySelector('.sel')||r,d)}).catch(()=>{})}
const level=prev.querySelector('[data-z="0"]');
prev.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
 if(b.dataset.z){const p=frame?.contentWindow.scZoom?.(+b.dataset.z);if(p)level.textContent=p+'%'}
 else if(b.classList.contains('go')){if(up)openUpload();else if(shownDoc&&!locked())openDoc(shownDoc.id,shownDoc.title,shownDoc.live)}});
addEventListener('message',e=>{if(e.origin===location.origin&&frame&&e.source===frame.contentWindow&&e.data?.scZoom)level.textContent=e.data.scZoom+'%'});
/* shown only while a document is selected: a click or tap anywhere else (not a scroll), or Esc, puts it away */
const dismiss=()=>{upEnd();prev.hidden=true;shownDoc=null;clearInterval(wait);dlist.querySelector('.sel')?.classList.remove('sel')};
document.addEventListener('click',e=>{if(!prev.hidden&&!e.target.closest('#dkPrev,[data-id],#dkSeg,#picker-overlay'))dismiss()},true);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!prev.hidden)dismiss()});
/* upload: the same sidebar takes a .scd file or a link, previews it, and saves it only on Open */
document.head.appendChild(el(`<style>
#dkUp{display:none;flex:1;min-height:0;flex-direction:column;align-items:stretch;justify-content:center;gap:10px;padding:16px;overflow:auto;border:2px dashed var(--separator);border-radius:12px}
#dkPrev.pick #dkUp{display:flex}#dkPrev.pick iframe{display:none}
#dkUp.over{border-color:var(--dk-ink);background:var(--ui-chip)}
#dkUp p{margin:0;font-size:12px;text-align:center;color:var(--text-secondary)}#dkUp [role=alert]{color:#d9463e}
#dkUp input[type=url]{width:100%;box-sizing:border-box;padding:9px 12px;border:2px solid transparent;border-radius:12px;background:var(--ui-chip);color:inherit;font:inherit;font-size:13px}
#dkUp input[type=url]:focus{border-color:var(--dk-ink);outline:0}
#dkPrev.pick .z b,#dkPrev.pick dd{color:transparent;border-radius:6px;background:linear-gradient(90deg,var(--separator) 30%,var(--ui-chip) 50%,var(--separator) 70%) 0 0/200% 100%;animation:dkSk 1.4s linear infinite}
#dkPrev.pick .z b{max-width:45%}#dkPrev.pick dd{height:13px;margin-top:2px;width:75%;overflow:hidden}
#dkPrev button:disabled{opacity:.4;cursor:default}
@keyframes dkSk{to{background-position:-200% 0}}
@media (prefers-reduced-motion:reduce){#dkPrev.pick .z b,#dkPrev.pick dd{animation:none}}
</style>`));
const box=el('<div id="dkUp"><button type="button" class="file">Choose .scd file</button><p>or drop it here, or paste a link</p><input type="url" placeholder="Link to a .scd file" aria-label="Link to a .scd file"><button type="button" class="link">Fetch</button><p role="alert"></p><input type="file" accept=".scd" hidden></div>');
prev.querySelector('dl').before(box);
const [fileIn,urlIn]=[box.querySelector('[type=file]'),box.querySelector('[type=url]')],say=t=>box.querySelector('[role=alert]').textContent=t;
let up=null,turn=0;
const ready=on=>prev.querySelectorAll('button[data-z],button.go').forEach(b=>b.disabled=!on);
function upEnd(){turn++;up=null;prev.classList.remove('pick');ready(true)}
uploadDoc=()=>{dismiss();ensureFrame();prev.hidden=false;prev.classList.add('pick');ready(false);level.textContent='100%';urlIn.value='';say('');
 prev.querySelector('b').textContent='Document';
 prev.querySelector('dl').innerHTML=details({}).map(([k])=>`<div><dt>${k}</dt><dd></dd></div>`).join('')};
async function take(read){const t=++turn;say('Reading…');
 try{const [text,name]=await read(),j=JSON.parse(text);
  if(j&&j.scdEnc)throw new Error('This file is locked. Import it from the editor’s Import dialog.');
  if(!j||!Array.isArray(j.pages))throw new Error('That is not a valid .scd document.');
  if(t!==turn)return;
  const now=Date.now();up={title:j.title||j.meta?.title||name.replace(/\.scd$/i,'')||'Imported Document',data:text,created:now,modified:now};
  say('');prev.classList.remove('pick');ready(true);
  prev.querySelector('b').textContent=up.title;
  prev.querySelector('dl').innerHTML=details(up).map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(k==='Location'?'Not saved yet':v)}</dd></div>`).join('');
  render()}
 catch(e){if(t===turn)say(e instanceof SyntaxError?'That is not a valid .scd document.':e.message)}}
const takeFile=f=>f&&take(async()=>{if(!/\.scd$/i.test(f.name))throw new Error('Only .scd files can be uploaded.');return [await f.text(),f.name]});
function takeLink(){let u=urlIn.value.trim();if(!u)return say('Paste a link first.');
 if(!/^https?:\/\//i.test(u))u='https://'+u;
 u=u.replace(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\//i,'https://raw.githubusercontent.com/$1/$2/');
 take(async()=>{let r;try{r=await fetch(u)}catch(e){throw new Error('Could not download that link. The site may block it.')}
  if(!r.ok)throw new Error('Could not download that link (error '+r.status+').');
  let n=u.split(/[?#]/)[0].split('/').pop();try{n=decodeURIComponent(n)}catch(e){}
  return [await r.text(),n]})}
box.querySelector('.file').onclick=()=>fileIn.click();
fileIn.onchange=()=>{takeFile(fileIn.files[0]);fileIn.value=''};
box.querySelector('.link').onclick=takeLink;
urlIn.onkeydown=e=>{if(e.key==='Enter')takeLink()};
urlIn.onpaste=()=>setTimeout(takeLink);
box.ondragover=e=>{e.preventDefault();box.classList.add('over')};
box.ondragleave=()=>box.classList.remove('over');
box.ondrop=e=>{e.preventDefault();box.classList.remove('over');takeFile(e.dataTransfer.files[0])};
async function openUpload(){const w=frame.contentWindow,rec=up,go=prev.querySelector('.go');if(locked()||go.disabled)return;go.disabled=true;
 try{const title=await w.makeUniqueTitle(rec.title),data=JSON.stringify({...JSON.parse(rec.data),title});
  const full={...rec,id:w.genId(),docId:await w.scMakeDocId(),title,data,lastOpened:0,size:data.length};
  /* opened from this window: the preview frame has its own writes switched off */
  await new Promise((res,rej)=>{const q=indexedDB.open('SCEditorDB');q.onerror=()=>rej(q.error);
   q.onsuccess=()=>{const db=q.result,tx=db.transaction('documents','readwrite');tx.objectStore('documents').put(full);
    tx.oncomplete=()=>{db.close();res()};tx.onerror=()=>{db.close();rej(tx.error)}}});
  dismiss();paintDocs();openDoc(full.id,title)}
 catch(e){alert('Could not save this document. '+(e?.message||''));go.disabled=false}}
/* repainting the list keeps the chosen document marked */
new MutationObserver(()=>{if(!shownDoc)return;const r=[...dlist.querySelectorAll('[data-id]')].find(x=>x.dataset.id===String(shownDoc.id));
 if(r)r.classList.add('sel');else dismiss()}).observe(dlist,{childList:true});
new MutationObserver(()=>{if(shownDoc)render()}).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
/* rail: Oryn mark for new document, grey icons with only the open tab blue, profile photo when signed in */
document.head.appendChild(el(`<style>
html.dk .bottom-nav .nav-item,html.dk .bottom-nav .dk-b{color:var(--text-secondary)!important}
html.dk .bottom-nav .nav-item.active.active{color:var(--dk-ink)!important}
/* one wordmark: collapsed, it is cut down to its O; expanding reveals the rest */
html.dk .bottom-nav .dk-b[data-ic="add"][data-ic]{justify-content:flex-start!important;padding:0 0 0 5.2px!important}
html.dk .bottom-nav .dk-b[data-ic="add"][data-ic]::before{content:""!important;flex:none;width:29.5px!important;height:30px!important;background:var(--word) left center/auto 30px no-repeat}
html.dk.dk-open:not(.dk-closing) .bottom-nav .dk-b[data-ic="add"][data-ic]{padding-left:9px!important}
html.dk.dk-open:not(.dk-closing) .bottom-nav .dk-b[data-ic="add"][data-ic]::before{width:92px!important;height:34px!important;background-size:auto 34px}
html.dk-anim .bottom-nav .dk-b[data-ic="add"]{transition:padding .26s cubic-bezier(.2,.8,.2,1),background-color .1s,opacity .1s}
html.dk-anim .bottom-nav .dk-b[data-ic="add"]::before{transition:width .26s cubic-bezier(.2,.8,.2,1),height .26s cubic-bezier(.2,.8,.2,1),background-size .26s cubic-bezier(.2,.8,.2,1)}
html.dk .bottom-nav .has-pfp::before{content:""!important;width:30px!important;height:30px!important;border-radius:50%;background:var(--pfp) center/cover}
html.dk{background:var(--bg-body)!important}
html.dk body,html.dk .tab-view,html.dk #app-container{background:transparent!important}
html.dk .dk-list{background:var(--bg-card);border-radius:12px;padding:4px 6px}
#dkDots{display:none}html.dk #dkDots{display:block;position:fixed;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none}
</style>`));
add.style.setProperty('--mark',`url("${new URL(mark,location.href).href}")`);
const pic=$('#settingsUserPic');
const paintPfp=()=>{const src=signedIn()&&pic.getAttribute('src');acc.classList.toggle('has-pfp',!!src);if(src)acc.style.setProperty('--pfp',`url(${JSON.stringify(src)})`)};
new MutationObserver(paintPfp).observe($('#settingsLoggedIn'),{attributes:true,subtree:true});paintPfp();
/* calm dot matrix: a slow swell drifts across the grid, like light moving over paper */
const cv=el('<canvas id="dkDots" aria-hidden="true"></canvas>'),cx=cv.getContext('2d'),still=matchMedia('(prefers-reduced-motion: reduce)');
document.body.appendChild(cv);
let last=0;
/* backgrounds, plainest first; Dot rise is the default */
const BGS=[['solid','Solid'],['rise','Dot rise'],['wave','Dot wave'],['ripple','Ripples'],['stars','Starlight'],['aurora','Aurora']];
const bgNow=()=>BGS.find(b=>b[0]===localStorage.getItem('app_background'))||BGS[1];
const dot=(x,y,r,a)=>{cx.globalAlpha=a;cx.beginPath();cx.arc(x,y,r,0,7);cx.fill()};
const rnd=n=>{const v=Math.sin(n*12.9898)*43758.5453;return v-Math.floor(v)};
const grid=(w,h,fn)=>{for(let y=12;y<h;y+=24)for(let x=72;x<w;x+=24)fn(x,y)};
const DRAW={solid(){},
 rise(w,h,t){grid(w,h,(x,y)=>{const k=(Math.sin(x*.008+y*.004-t*.45)+Math.sin(y*.011-x*.003+t*.3)+2)/4,v=k*k;dot(x,y,.9+v*1.1,.08+v*.3)})},
 wave(w,h,t){grid(w,h,(x,y)=>{const p=x*.014-t*1.1+y*.006,v=(Math.sin(p)+1)/2;dot(x,y+Math.sin(p)*7,.8+v*1.4,.08+v*.32)})},
 ripple(w,h,t){const c=[[w*.28,h*.35],[w*.78,h*.7]];grid(w,h,(x,y)=>{let s=0;c.forEach(([a,b],n)=>{const d=Math.hypot(x-a,y-b);s+=Math.sin(d*.045-t*1.6+n*2)/(1+d*.0022)});const v=Math.max(0,Math.min(1,(s+.6)/1.6));dot(x,y,.7+v*1.8,.06+v*v*.4)})},
 stars(w,h,t){for(let n=0;n<170;n++){const z=.3+rnd(n+9)*.7,x=(rnd(n)*w+t*z*7)%w,y=(rnd(n+1)*h-t*z*3+h*99)%h,v=(Math.sin(t*(.6+z)+n)+1)/2;
  dot(x,y,z*1.6,.15+v*.45);if(z>.86){dot(x,y,z*6,v*.09);cx.globalAlpha=v*.35;cx.fillRect(x-7,y-.4,14,.8);cx.fillRect(x-.4,y-7,.8,14)}}},
 aurora(w,h,t){grid(w,h,(x,y)=>{const a=Math.sin(x*.005+t*.35)+Math.sin(x*.0021-t*.22),mid=h*(.45+a*.16),v=Math.exp(-(((y-mid)/(h*.2))**2)),u=Math.exp(-(((y-mid-h*.3+a*40)/(h*.13))**2))*.6,k=Math.max(v,u);
  cx.fillStyle=`hsl(${165+Math.sin(x*.003+y*.002+t*.25)*75+(u>v?70:0)},75%,55%)`;dot(x,y+Math.sin(x*.012-t*.8)*5*k,.8+k*2.2,.07+k*.6)})}};
function dots(ms){const w=innerWidth,h=innerHeight,d=devicePixelRatio||1,t=still.matches?0:ms/1000;
 if(cv.width!==Math.round(w*d)||cv.height!==Math.round(h*d)){cv.width=Math.round(w*d);cv.height=Math.round(h*d)}
 cx.setTransform(d,0,0,d,0,0);cx.clearRect(0,0,w,h);cx.fillStyle='#8a919c';DRAW[bgNow()[0]](w,h,t)}
/* Settings > Preferences: the Background chooser, under Animations */
(()=>{const anim=$('#display-animations')?.closest('.setting-row');if(!anim)return;
 const row=anim.cloneNode(true);row.id='dkBgRow';row.querySelector('.dk-row-ic,.setting-row-icon')?.remove();
 const ic=el('<span class="dk-row-ic dk-ic" aria-hidden="true"></span>');ic.style.setProperty('--ic',`url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 24 24%27%3E%3Cpath d=%27M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z%27 transform=%27translate%281.4 1.4%29%27 fill-opacity=%27.28%27/%3E%3Cpath d=%27M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM4 17l5-5 4 4 2.5-2.5L20 18M15.5 8.5v.1%27 fill=%27none%27 stroke=%27%23000%27 stroke-width=%271.8%27 stroke-linecap=%27round%27 stroke-linejoin=%27round%27/%3E%3C/svg%3E")`);row.prepend(ic);
 row.removeAttribute('onclick');row.querySelector('.setting-label').textContent='Background';
 const val=row.querySelector('.setting-value');val.id='display-background';val.textContent=bgNow()[1];anim.after(row);
 document.head.appendChild(el('<style>html:not(.dk) #dkBgRow{display:none!important}</style>'));
 row.onclick=()=>{$('#picker-title').textContent='Background';$('#picker-edit-btn').style.display='none';
  $('#picker-options-container').replaceChildren(...BGS.map(([k,name])=>{const o=el(`<div class="picker-option${k===bgNow()[0]?' selected':''}" role="button" tabindex="0">${name}</div>`);
   o.onclick=()=>{localStorage.setItem('app_background',k);val.textContent=name;dots(performance.now());closePicker()};o.onkeydown=e=>{if(e.key==='Enter')o.click()};return o}));
  $('#picker-overlay').classList.add('open')}})();
function tick(ms){if(on()&&!document.hidden&&ms-last>50){last=ms;dots(ms)}requestAnimationFrame(tick)}
requestAnimationFrame(tick);
const IC={"search": "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4.5 11a6.5 6.5 0 1 0 13.0 0a6.5 6.5 0 1 0 -13.0 0z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M4.5 11a6.5 6.5 0 1 0 13.0 0a6.5 6.5 0 1 0 -13.0 0z M16 16l4.5 4.5' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")", "history": "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4 12a8 8 0 1 0 16 0a8 8 0 1 0 -16 0z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M4 12a8 8 0 1 0 2.500-5.800M4 4.500v4h4M12 8v4.200l2.800 1.800' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")", "settings": "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M10.05 5.69L10.44 2.93L13.56 2.93L13.95 5.69L15.08 6.16L17.31 4.49L19.51 6.69L17.84 8.92L18.31 10.05L21.07 10.44L21.07 13.56L18.31 13.95L17.84 15.08L19.51 17.31L17.31 19.51L15.08 17.84L13.95 18.31L13.56 21.07L10.44 21.07L10.05 18.31L8.92 17.84L6.69 19.51L4.49 17.31L6.16 15.08L5.69 13.95L2.93 13.56L2.93 10.44L5.69 10.05L6.16 8.92L4.49 6.69L6.69 4.49L8.92 6.16z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M10.05 5.69L10.44 2.93L13.56 2.93L13.95 5.69L15.08 6.16L17.31 4.49L19.51 6.69L17.84 8.92L18.31 10.05L21.07 10.44L21.07 13.56L18.31 13.95L17.84 15.08L19.51 17.31L17.31 19.51L15.08 17.84L13.95 18.31L13.56 21.07L10.44 21.07L10.05 18.31L8.92 17.84L6.69 19.51L4.49 17.31L6.16 15.08L5.69 13.95L2.93 13.56L2.93 10.44L5.69 10.05L6.16 8.92L4.49 6.69L6.69 4.49L8.92 6.16zM9.2 12a2.8 2.8 0 1 0 5.6 0a2.8 2.8 0 1 0 -5.6 0z' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")", "fullscreen": "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M7 7h10v10H7z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")", "person": "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M8 8a4 4 0 1 0 8 0a4 4 0 1 0 -8 0z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M8 8a4 4 0 1 0 8 0a4 4 0 1 0 -8 0z M4.500 20.500c.800-3.600 3.800-5.500 7.500-5.500s6.700 1.900 7.500 5.500' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")", "description": "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M7 3h7l5 5v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M7 3h7l5 5v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z M14 3v4a1 1 0 0 0 1 1h4 M8.5 13h7M8.5 17h5' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")", "close": "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M6 6l12 12M18 6L6 18' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")", "play_circle": "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0z M10 8.8v6.4l5-3.2z' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")", "add": "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 5v14M5 12h14' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")", "home": "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4 11l8-7 8 7v9h-5v-6H9v6H4z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M4 11l8-7 8 7v9h-5v-6H9v6H4z' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")", "apps": "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z' transform='translate(1.4 1.4)' fill-opacity='.28'/%3E%3Cpath d='M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")"};
/* editor icons (css/dwi), expanding rail, and the editor's modal design for search and setting options */
document.head.appendChild(el(`<style>
html.dk{${Object.entries(IC).map(([k,v])=>`--i-${k}:${v}`).join(';')}}
html.dk .bottom-nav [data-ic]:not([data-ic="add"]):not(.has-pfp)::before,#dkCmd .mx::before,#dkCmd s::before,html.dk .dk-row:not(.dk-head)>:first-child::before,html.dk .picker-header .picker-btn:last-child::before{content:""!important;display:inline-block!important;flex:none;width:22px!important;height:22px!important;background:currentColor!important;-webkit-mask:var(--ic) center/contain no-repeat;mask:var(--ic) center/contain no-repeat}
${['add','search','home','history','apps','settings','fullscreen','person'].map(k=>`html.dk [data-ic="${k}"]{--ic:var(--i-${k})}`).join('')}
html.dk .dk-row:not(.dk-head)>:first-child::before{--ic:var(--i-description);width:19px!important;height:19px!important;margin-right:12px;vertical-align:-4px}
html.dk.dk-open,html.dk.dk-open.dk-min{--dkw:220px}
html.dk.dk-open .bottom-nav{align-items:stretch!important;padding:12px 10px!important}
html.dk.dk-open .bottom-nav [data-ic]{width:auto;justify-content:flex-start!important;gap:12px;padding:0 9px!important}
html.dk.dk-open .bottom-nav [data-ic][data-ic]::after{content:attr(aria-label)!important;display:block!important;position:static;width:auto;height:auto;margin:0;border:0;background:none;transform:none;font-size:13px;font-weight:600;white-space:nowrap}
#dkCmd,html.dk #picker-sheet{box-sizing:border-box;padding:26px;border:1px solid rgba(15,28,42,.1);border-radius:18px;background:linear-gradient(180deg,var(--bg-card),color-mix(in srgb,var(--bg-card) 96%,#90a4ae));box-shadow:0 12px 36px rgba(15,28,42,.2),0 2px 6px rgba(15,28,42,.1);color:var(--text-primary);--chip:color-mix(in srgb,#546e7a 11%,var(--bg-card))}
#dkCmd{width:min(520px,90vw);height:min(620px,85vh);margin:auto}#dkCmd[open]{display:flex;flex-direction:column}
#dkCmd::backdrop,html.dk #picker-overlay{background:rgba(15,28,42,.5);backdrop-filter:blur(3px)}
#dkCmd .mh{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px}#dkCmd h2,html.dk .picker-title{margin:0;font-size:19px;font-weight:600}
#dkCmd .mx,html.dk .picker-header .picker-btn:last-child{width:30px;height:30px;display:flex;align-items:center;justify-content:center;border:0;border-radius:50%;background:var(--chip);color:var(--text-secondary);cursor:pointer;--ic:var(--i-close)}
#dkCmd .mx::before,html.dk .picker-header .picker-btn:last-child::before{width:19px!important;height:19px!important}
#dkCmd .bar{display:flex;gap:8px;margin-bottom:8px}
#dkCmd input{flex:1;min-width:0;width:auto;height:44px;padding:8px 10px;font-size:16px;border:1px solid var(--separator);border-radius:7px}
#dkCmd input:focus{border-color:var(--dk-ink);box-shadow:0 0 0 3px rgba(71,85,105,.2)}
#dkCmd ul{flex:1;min-height:0;max-height:none}
#dkCmd li{align-items:center;gap:10px;border-radius:10px}#dkCmd li[aria-selected=true]{background:var(--chip);color:var(--text-primary)}
#dkCmd li.h{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--text-secondary);padding:10px 10px 4px;cursor:default}
#dkCmd s{display:flex;text-decoration:none;color:var(--text-secondary);--ic:var(--i-play_circle)}#dkCmd s.Tools{--ic:var(--i-apps)}#dkCmd s.Documents{--ic:var(--i-description)}#dkCmd s::before{width:19px!important;height:19px!important}
html.dk #picker-sheet{width:min(420px,90vw);max-height:85vh;overflow:auto}
html.dk .picker-header{display:flex;justify-content:space-between;align-items:center;margin:0 0 14px;padding:0;border:0}
html.dk .picker-header>:first-child{display:none!important}
html.dk .picker-header .picker-btn:last-child>*{display:none}
html.dk .picker-options{background:none;border:0;padding:0;margin:0}
html.dk .picker-option{min-height:38px;padding:8px 10px;border:0;border-radius:10px;font-size:14px;background:none}
html.dk .picker-option:hover,html.dk .picker-option.selected{background:var(--chip)!important}
</style>`));
add.dataset.label='';
let closing=0;
/* collapsing: narrow first with the labels still there, then switch to the icon-only layout */
const slide=v=>{const r=document.documentElement,c=r.classList;clearTimeout(closing);c.remove('dk-closing');r.style.removeProperty('--dkw');
 if(v||!c.contains('dk-open')||!c.contains('dk-anim')){c.toggle('dk-open',v);return}
 r.style.transition='none';c.remove('dk-open');const w=getComputedStyle(r).getPropertyValue('--dkw');c.add('dk-open');getComputedStyle(r).getPropertyValue('--dkw');r.style.transition='';
 c.add('dk-closing');r.style.setProperty('--dkw',w);
 closing=setTimeout(()=>{c.remove('dk-open','dk-closing');r.style.removeProperty('--dkw')},270)};
const open=v=>{slide(v);localStorage.setItem('dk_open',v?'1':'0');const t=v?'Collapse':'Expand';rail(side,'side',t+' sidebar');add.title=t+' sidebar';add.setAttribute('aria-label',v?'Oryn':'Expand sidebar');add.setAttribute('aria-expanded',v)};
add.onclick=side.onclick=()=>open(!document.documentElement.classList.contains('dk-open')||document.documentElement.classList.contains('dk-closing'));
open(localStorage.getItem('dk_open')==='1');
/* tabs: every tool or document stays open in its own frame, listed in the rail; panes split like a tree */
document.head.appendChild(el(`<style>
#dkTabList{display:none}html.dk #dkTabList{display:flex;flex-direction:column;align-items:center;gap:6px;flex:1 1 0;min-height:0;overflow-y:auto;scrollbar-width:none!important;margin-top:4px;padding-top:6px;border-top:1px solid var(--separator)}
html.dk.dk-open #dkTabList{align-items:stretch}
html.dk [data-ic="tabdoc"]{--ic:var(--i-description)}html.dk [data-ic="tabtool"]{--ic:var(--i-apps)}
html.dk .bottom-nav #dkTabList [data-ic].on{background:color-mix(in srgb,var(--dk-ink) 15%,transparent);color:var(--dk-ink)!important}
html.dk.dk-open .bottom-nav #dkTabList [data-ic][data-ic]::after{min-width:0;overflow:hidden;text-overflow:ellipsis}
html.dk.dk-open .bottom-nav [data-ic="add"][data-ic]::after{display:none!important}
#dkPanes{display:none;position:fixed;top:0;right:0;bottom:0;left:var(--dkw);z-index:1100;background:var(--bg-body)}
html.dk #dkPanes.show{display:block}
#dkPanes iframe,#dkPanes .hole{position:absolute;border:0;box-sizing:border-box;background:var(--bg-card)}
#dkPanes>[data-split]{border:1px solid var(--separator)}
#dkPanes .hole{display:flex;align-items:center;justify-content:center;border:2px dashed var(--separator);background:none;color:var(--text-secondary);font-size:13px;text-align:center;padding:12px}
#dkMenu.tp.tabm .tp-row{grid-template-columns:repeat(2,1fr);margin-bottom:6px}
#dkMenu.tp.tabm{max-height:80vh;overflow:auto}
</style>`));
add.style.setProperty('--word',`url("${new URL(word,location.href).href}")`);
const MAX=20,list=el('<div id="dkTabList" class="dk-only" aria-label="Open tabs"></div>'),panes=el('<div id="dkPanes"></div>');
fold.before(list);document.body.appendChild(panes);
let open_=[],tree={},active=null,uid=0;
const leaves=(n,r=[0,0,100,100],out=[])=>{if(!n.dir)out.push({n,r});else{const[x,y,w,h]=r,v=n.dir==='v';
 leaves(n.a,v?[x,y,w/2,h]:[x,y,w,h/2],out);leaves(n.b,v?[x+w/2,y,w/2,h]:[x,y+h/2,w,h/2],out)}return out};
const drop_=(n,t)=>{if(!n.dir){if(n.tab===t)delete n.tab;return n}n.a=drop_(n.a,t);n.b=drop_(n.b,t);return !n.a.dir&&!n.a.tab&&!n.b.dir&&!n.b.tab?{}:n};
const where=([x,y,w,h])=>w===100&&h===100?'':[h<100?(y+h/2<50?'Top':'Bottom'):'',w<100?(x+w/2<50?'left':'right'):''].join(' ').trim();
function paint(){const ls=leaves(tree),split=ls.length>1;
 panes.querySelectorAll('.hole').forEach(h=>h.remove());open_.forEach(t=>t.f.style.display='none');
 const put=(e,[x,y,w,h])=>Object.assign(e.style,{left:x+'%',top:y+'%',width:w+'%',height:h+'%',display:''});
 ls.forEach(({n,r})=>{if(n.tab){put(n.tab.f,r);n.tab.f.toggleAttribute('data-split',split)}else{const h=el('<div class="hole">Right-click or hold a tab to place it here</div>');put(h,r);h.style.display='flex';panes.appendChild(h)}});
 open_.forEach(t=>{const on_=panes.classList.contains('show')&&t===active;t.b.classList.toggle('on',on_);t.b.setAttribute('aria-pressed',on_)});
 if(panes.classList.contains('show'))nav.querySelectorAll('.nav-item.active').forEach(i=>i.classList.remove('active'))}
function show(){over.hidden=true;panes.classList.add('show');paint()}
function hide(){if(!panes.classList.contains('show'))return;panes.classList.remove('show');paint();
 const v=$('.tab-view.active');if(v)$('#nav-'+v.id.slice(4))?.classList.add('active')}
function activate(t){active=t;const ls=leaves(tree);
 if(!ls.some(l=>l.n.tab===t))(ls.find(l=>!l.n.tab)||ls.find(l=>l.n.tab&&l.n.tab.last)||ls[0]).n.tab=t;
 open_.forEach(x=>x.last=x===t);show()}
function close(t){tree=drop_(tree,t);
 if(t.home){t.f.classList.remove('slide-open');t.f.removeAttribute('style');t.f.removeAttribute('data-split');t.home.appendChild(t.f)}else t.f.remove();leave_(t.b);open_=open_.filter(x=>x!==t);count();
 if(active===t){const l=leaves(tree).find(l=>l.n.tab);active=l?l.n.tab:null}
 if(!leaves(tree).some(l=>l.n.tab))hide();else paint()}
const copy=n=>n.dir?{dir:n.dir,a:copy(n.a),b:copy(n.b)}:{tab:n.tab};
/* the layout as it would be after placing t; used both to apply a choice and to draw its preview */
function plan(t,hole,half){const other=active&&active!==t?active:null,next=drop_(copy(tree),t),ls=leaves(next);
 const n=((hole&&ls.find(l=>where(l.r)===hole&&!l.n.tab))||ls.find(l=>!l.n.tab)||ls.find(l=>l.n.tab===other)||ls[0]).n,old=n.tab;delete n.tab;
 if(!half)n.tab=t;else{const first=half==='Left'||half==='Top';n.dir=half==='Left'||half==='Right'?'v':'h';n.a={tab:first?t:old};n.b={tab:first?old:t}}
 return next}
/* quiet limit on splitting: no pane may get too small to read */
const MINW=360,MINH=280;
const fits=next=>{const ls=leaves(next),W=innerWidth-nav.offsetWidth;return ls.length<2||ls.every(({r})=>r[2]*W/100>=MINW&&r[3]*innerHeight/100>=MINH)};
new ResizeObserver(()=>{if(panes.offsetWidth&&!fits(tree)){tree=active?{tab:active}:{};paint()}}).observe(panes);
/* each tab is named after what is open in it */
const pageName=f=>f.querySelector('.iframe-title')?.textContent.trim()||'';
function retitle(){open_.forEach(t=>{let n='';try{if(t.home)n=pageName(t.f);else{const d=t.f.contentDocument,i=d.getElementById('docTitle');
  n=((i&&i.value)||d.title||'').replace(/\s*[-–—|·]\s*Oryn\s*$/i,'').trim()}}catch(e){}
 if(n&&n!==t.title){t.title=t.b.title=t.f.title=n;t.b.setAttribute('aria-label',n)}})}
setInterval(()=>{if(!on())open_.filter(t=>t.home).forEach(close);else if(!document.hidden)retitle()},800);
/* settings pages (About, Add-ons, AI, Support and so on) open as tabs; their own Back button closes the tab */
document.head.appendChild(el(`<style>
#dkPanes>.slide-page{position:absolute;box-sizing:border-box;z-index:auto;transform:none;transition:none}
html.dk [data-ic="tabpage"]{--ic:var(--i-settings)}
</style>`));
const pageWatch=new MutationObserver(ms=>{if(on()&&ms.some(m=>m.target.classList.contains('slide-open')&&!m.target.closest('.dk-inl'))){if(!$('#tab-settings').classList.contains('active'))$('#nav-settings').click();hide();over.hidden=true}});
const shutPages=()=>{if(on())document.querySelectorAll('.slide-page.slide-open').forEach(f=>f.classList.remove('slide-open'))};
new MutationObserver(()=>{if(!$('#tab-settings').classList.contains('active'))shutPages()}).observe($('#tab-settings'),{attributes:true,attributeFilter:['class']});
$('#dkTabs').addEventListener('click',shutPages);
document.querySelectorAll('.slide-page').forEach(f=>pageWatch.observe(f,{attributes:true,attributeFilter:['class']}));
function commit(t,next){tree=next;active=t;open_.forEach(x=>x.last=x===t);show()}
const preview=(t,next)=>'<svg viewBox="0 0 48 32" aria-hidden="true">'+leaves(next).map(({n,r:[x,y,w,h]})=>
 `<rect x="${x*.48+1}" y="${y*.32+1}" width="${w*.48-2}" height="${h*.32-2}" rx="2.5" class="${n.tab===t?'me':n.tab?'used':'free'}"/>`).join('')+'</svg>';
const TRASH='<svg viewBox="0 0 24 24" aria-hidden="true"><path class="soft" d="M7 8h10l-.8 11.2a2 2 0 01-2 1.8H9.8a2 2 0 01-2-1.8z"/><path class="line" d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l1 12.200a2 2 0 002 1.800h5a2 2 0 002-1.800l1-12.200M10 11v6M14 11v6"/></svg>';
function tabMenu(t,x,y){document.querySelector('#dkMenu')?.remove();
 const m=el('<div id="dkMenu" class="tp tabm" role="menu" aria-label="Tab actions"><div class="tp-name"></div><div class="tp-row"></div></div>');
 m.querySelector('.tp-name').textContent=t.title;const r=m.querySelector('.tp-row');
 const tile=(label,art,fn,cls)=>{const b=el(`<button type="button" role="menuitem" class="${cls||''}">${art}</button>`);b.title=label;b.setAttribute('aria-label',label);b.onclick=fn;r.appendChild(b)};
 const option=(label,next)=>{if(fits(next))tile(label,preview(t,next),()=>commit(t,next))};
 option('Open full screen',{tab:t});
 const holes=leaves(drop_(copy(tree),t)).filter(l=>!l.n.tab),sides=['Left','Right','Top','Bottom'];
 if(holes.length)holes.forEach(l=>{const w=where(l.r),at=w?' of the '+w.toLowerCase()+' space':'';
  if(w)option('Fill the '+w.toLowerCase()+' space',plan(t,w,''));
  sides.forEach(h=>option(h+' half'+at,plan(t,w,h)))});
 else sides.forEach(h=>option(h+' half',plan(t,'',h)));
 tile('Delete tab',TRASH,()=>close(t),'del');
 document.body.appendChild(m);m.style.left=Math.max(8,Math.min(x,innerWidth-m.offsetWidth-8))+'px';m.style.top=Math.max(8,Math.min(y,innerHeight-m.offsetHeight-8))+'px';r.firstChild.focus()}
document.head.appendChild(el(`<style>
#dkMenu.tp.tabm{width:232px}#dkMenu.tp.tabm .tp-name{padding:2px 6px 8px}
#dkMenu.tp.tabm .tp-row{grid-template-columns:repeat(3,1fr);gap:4px;margin:0}
#dkMenu.tp.tabm button{padding:8px 6px;min-height:46px}
#dkMenu.tp.tabm button:hover,#dkMenu.tp.tabm button:focus{background:color-mix(in srgb,var(--dk-ink) 12%,var(--bg-card))}
#dkMenu.tp.tabm svg{width:48px;height:32px;display:block}
#dkMenu.tabm rect{stroke-width:1;stroke:var(--text-secondary);fill:none}
#dkMenu.tabm rect.me{fill:var(--dk-ink);stroke:var(--dk-ink)}
#dkMenu.tabm rect.used{fill:color-mix(in srgb,var(--text-secondary) 35%,transparent);stroke:none}
#dkMenu.tabm rect.free{stroke-dasharray:2.5 2;opacity:.6}
#dkMenu.tabm .del svg{width:24px;height:24px;color:#d93025}
#dkMenu.tabm .soft{fill:currentColor;opacity:.25}#dkMenu.tabm .line{fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
</style>`));
function newTab(url,title,key,kind){
 let t=key&&open_.find(x=>x.key===key);if(t){activate(t);return t}
 if(open_.length>=MAX){alert('You have '+MAX+' tabs open. Delete one first.');return null}
 const page=typeof url!=='string'; /* an in-app page is moved into a pane, a tool gets a frame */
 const f=page?url:el('<iframe allow="clipboard-read; clipboard-write; fullscreen; microphone; camera"></iframe>'),home=page?f.parentNode:null;
 if(!page){f.title=title;f.src=url}panes.appendChild(f);
 const b=rail(el('<button type="button" class="dk-only dk-b"></button>'),kind,title);
 t={f,b,key,title,home,id:++uid};
 let timer,held=false;
 b.onclick=e=>{e.stopPropagation();document.querySelector('#dkMenu')?.remove();if(!held&&!locked())activate(t);held=false};
 b.oncontextmenu=e=>{e.preventDefault();clearTimeout(timer);tabMenu(t,e.clientX,e.clientY)};
 b.onpointerdown=e=>{held=false;if(e.button)return;timer=setTimeout(()=>{held=true;tabMenu(t,e.clientX,e.clientY)},500)};
 b.onpointerup=b.onpointerleave=b.onpointercancel=()=>clearTimeout(timer);
 if(page)f.addEventListener('pointerdown',()=>{active=t;open_.forEach(x=>x.last=x===t);paint()});
 open_.push(t);count();list.appendChild(b);activate(t);b.scrollIntoView({block:'nearest'});return t}
addEventListener('blur',()=>setTimeout(()=>{const t=open_.find(x=>x.f===document.activeElement);if(t){active=t;open_.forEach(x=>x.last=x===t);paint()}}));
/* take over the app's single tool frame: keep its URL and name, show them in a tab instead */
let want=null;
const single=fn=>function(url,name,...more){fn.call(this,url,name,...more);if(!on())return;
 const fr=$('#app-frame'),src=fr.getAttribute('src'),box=$('#tool-iframe-container');
 fr.src='about:blank';box.classList.remove('visible');
 const title=want?want.title:name||'Tool';
 newTab(src,title,want?'doc:'+want.id:null,want||name==='Editor'?'tabdoc':'tabtool')};
window.openTool=single(window.openTool);window.openToolWithCat=single(window.openToolWithCat);
/* settings: a choice is a dot on a track instead of a modal. Options are read from each row's own picker call */
document.head.appendChild(el(`<style>
html.dk .setting-row.slid{cursor:default}html.dk .setting-row.slid :is(.setting-value,.setting-chevron){display:none}
.dk-choice{display:none}
</style>`));
function choices(row){const real=window.openPicker;let got=null;
 window.openPicker=(title,options,value,pick)=>{got={title,options:options.filter(o=>o.value!=='__info__'),value,pick}};
 try{row.onclick&&row.onclick.call(row)}catch(e){}finally{window.openPicker=real}
 if(got&&got.options[0]?.value==='true')got.options.reverse(); /* right means on */
 return got&&got.options.length>1?got:null}
/* a short choice is a segmented switch, the same control as Home's list/grid; long ones keep the dialog */
function sliders(){if(!on())return;document.querySelectorAll('.setting-row[onclick*="Picker("],.setting-row.dk-pick').forEach(row=>{
 const c=choices(row);let g=row.querySelector('.dk-choice');
 if(!c||c.options.length>4){g?.remove();row.classList.remove('slid');return}
 if(!g){g=el('<div class="dk-choice" role="group"></div>');(row.querySelector('.setting-value-container')||row).appendChild(g);
  g.onclick=e=>{e.stopPropagation();const b=e.target.closest('button');if(!b)return;const o=choices(row)?.options[b.dataset.i];if(o)o&&choices(row).pick(o.value,o.label);setTimeout(sliders,150)}}
 row.classList.add('slid');g.setAttribute('aria-label',c.title);
 const h=c.options.map((o,i)=>`<button type="button" data-i="${i}" aria-pressed="${o.value===c.value}">${esc(o.label)}</button>`).join('');
 if(g.dataset.h!==h){g.dataset.h=h;g.innerHTML=h}})}
/* a row that has a slider no longer opens the modal */
document.addEventListener('click',e=>{if(on()&&e.target.closest('.setting-row.slid')&&!e.target.closest('.dk-choice')){e.stopPropagation();e.preventDefault()}},true);
row.classList.add('dk-pick');
document.addEventListener('click',e=>{if(on()&&e.target.closest('#dkTabs,.setting-row,.nav-item'))setTimeout(sliders,200)});
const st2=window.switchTab;window.switchTab=function(id){st2(id);if(id==='settings')sliders()};
/* motion: short, flat ease-outs. No springs or big slides. Off with reduced motion or the Animations setting */
const calm=matchMedia('(prefers-reduced-motion: reduce)');
const moving=()=>on()&&!calm.matches&&localStorage.getItem('animations_enabled')!=='false';
const paintMotion=()=>document.documentElement.classList.toggle('dk-anim',moving());
function leave_(b){if(!moving())return b.remove();b.style.pointerEvents='none';b.removeAttribute('data-ic');
 b.animate([{opacity:1,height:b.offsetHeight+'px',flexBasis:b.offsetHeight+'px',minHeight:0},{opacity:0,height:0,flexBasis:0,minHeight:0}],{duration:110,easing:'ease-out'}).onfinish=()=>b.remove()}
document.head.appendChild(el(`<style>
@keyframes dkFade{from{opacity:0}}
@keyframes dkPop{from{opacity:0;transform:scale(.97)}}
@keyframes dkRise{from{opacity:0;transform:translateY(4px)}}
/* sidebar expand and collapse */
/* one animated width: the rail, page, top bar and status bar all follow --dkw together */
@property --dkw{syntax:"<length>";inherits:true;initial-value:0px}
html.dk-anim{transition:--dkw .26s cubic-bezier(.2,.8,.2,1)}
html.dk .bottom-nav{overflow:hidden}
html.dk-anim.dk-open .bottom-nav [data-ic]::after{animation:dkFade .26s ease-out;transition:opacity .14s}
html.dk.dk-closing .bottom-nav [data-ic]::after,html.dk.dk-closing #dkTabList{opacity:0}
html.dk-anim #dkTabList{transition:opacity .14s}
/* hover, press and selection */
html.dk-anim :is(.nav-item,.dk-b,.dk-row,.setting-row,.tool-card,.picker-option,.addon-card,.ax-chip,.addons-action-btn,#dkTabs button,#dkMenu button){transition:background-color .1s,color .1s,border-color .1s,box-shadow .1s,opacity .1s}
html.dk-anim :is(.dk-b,.nav-item,.ax-chip,.addons-action-btn,#dkMenu button):active{opacity:.7}
html.dk-anim .dk-card .dk-page{transition:transform .12s ease-out,box-shadow .12s ease-out,border-color .12s}
/* things appearing */
html.dk-anim .tab-view.active{animation:dkFade .12s ease-out}
html.dk-anim #dkPanes>*{animation:dkFade .12s ease-out}
html.dk-anim #dkTabList>button{animation:dkRise .12s ease-out}
html.dk-anim #dkMenu{animation:dkPop .09s ease-out;transform-origin:top left}
html.dk-anim :is(#dkCmd[open],#dkInfo>.sheet){animation:dkPop .11s ease-out}
html.dk-anim :is(#dkCmd[open]::backdrop,#dkInfo){animation:dkFade .11s ease-out}
html.dk-anim .addon-card{animation:dkFade .12s ease-out}
</style>`));
calm.addEventListener('change',paintMotion);/* tabs button on the home screen, and a page listing every open tab */
document.head.appendChild(el(`<style>
#dkCount{display:none}html.dk #dkCount{display:block;position:fixed;top:16px;right:20px;width:40px;height:40px;padding:6px;border:0;border-radius:10px;background:none;color:var(--text-secondary);cursor:pointer;z-index:5}
#dkCount:hover{background:color-mix(in srgb,var(--text-secondary) 14%,transparent)}#dkCount svg{display:block;width:24px;height:24px;margin:2px}
#dkOverview{position:fixed;top:0;right:0;bottom:0;left:var(--dkw);z-index:1150;display:flex;flex-direction:column;background:radial-gradient(color-mix(in srgb,var(--text-secondary) 22%,transparent) 1.2px,transparent 1.6px) 0 0/24px 24px,var(--bg-body);color:var(--text-primary)}
#dkOverview[hidden],html:not(.dk) #dkOverview{display:none}
#dkOverview header{display:flex;align-items:center;gap:8px;flex:none;width:calc(100% - 120px);max-width:1100px;margin:40px auto 24px}
#dkOverview h2{margin:0 auto 0 0;font-size:30px}
#dkOverview input,#dkOverview .all{height:30px;box-sizing:border-box;border:1px solid var(--separator);border-radius:6px;background:var(--bg-card);color:inherit;font:inherit;font-size:13px;padding:0 10px;margin-right:0}
#dkOverview input{width:240px}#dkOverview .all{cursor:pointer}#dkOverview .all:disabled{opacity:.4;cursor:default}
#dkOverview .grid{flex:1;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));grid-auto-rows:min-content;gap:14px;width:calc(100% - 120px);max-width:1100px;margin:0 auto}
#dkOverview .card{position:relative}#dkOverview .card[hidden]{display:none}
#dkOverview .go{display:flex;width:100%;flex-direction:column;gap:8px;padding:0;border:0;background:none;color:inherit;font:inherit;font-size:12px;font-weight:500;text-align:left;cursor:pointer}
#dkOverview .go i{display:flex;align-items:center;justify-content:center;width:100%;height:150px;box-sizing:border-box;border:1px solid var(--separator);border-radius:6px;background:linear-gradient(225deg,var(--bg-body) 14px,var(--separator) 14px 21px,var(--bg-card) 21px)}
#dkOverview .card:hover i,#dkOverview .card.on i{border-color:var(--primary-color)}#dkOverview .card.on i{box-shadow:0 0 0 1px var(--primary-color)}
#dkOverview .go span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#dkOverview .go s{width:36px;height:36px;background:var(--text-secondary);-webkit-mask:var(--ic) center/contain no-repeat;mask:var(--ic) center/contain no-repeat}
#dkOverview .x,#dkOverview header .done{width:28px;height:28px;padding:6px;border:0;border-radius:6px;background:none;color:var(--text-secondary);cursor:pointer}
#dkOverview .x{position:absolute;top:6px;left:6px;opacity:0}#dkOverview .card:hover .x,#dkOverview .x:focus-visible{opacity:1}#dkOverview .x:hover{background:#d93025;color:#fff}
#dkOverview svg{display:block;width:16px;height:16px}#dkOverview .none{grid-column:1/-1;font-size:13px;color:var(--text-secondary);background:var(--bg-card);border:1px solid var(--separator);border-radius:12px;padding:20px 24px;margin:0}
#dkOverview .grid.list{grid-template-columns:1fr;gap:6px}
#dkOverview .list .go{flex-direction:row;align-items:center;gap:12px;padding:6px 48px 6px 8px;border:1px solid var(--separator);border-radius:10px;background:var(--bg-card);font-size:13px}
#dkOverview .list .go i{width:36px;height:36px;flex:none;border:0;background:none;box-shadow:none}
#dkOverview .list .go s{width:22px;height:22px}
#dkOverview .list .card.on .go{border-color:var(--primary-color)}
#dkOverview .list .x{left:auto;right:8px;top:50%;transform:translateY(-50%);opacity:1}
html.dk-anim #dkOverview:not([hidden]){animation:dkFade .12s ease-out}
</style>`));
const CROSS='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const counter=el('<button type="button" id="dkCount"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9.5a2 2 0 0 1 2-2h3.8a2 2 0 0 1 1.8 1.1l.7 1.4H15a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" transform="translate(1.4 1.4)" fill="currentColor" fill-opacity=".28"/><path d="M3 9.5a2 2 0 0 1 2-2h3.8a2 2 0 0 1 1.8 1.1l.7 1.4H15a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM7 7.5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><text x="10" y="18.3" text-anchor="middle" font-size="9" font-weight="800" fill="currentColor"></text></svg></button>');
const over=el('<section id="dkOverview" aria-label="Open tabs" hidden><header><h2></h2><input type="search" placeholder="Filter tabs" aria-label="Filter tabs"><button type="button" class="all">Close all</button><button type="button" class="done"></button></header><div class="grid"></div></section>');
home.appendChild(counter);document.body.appendChild(over);
const shut=over.querySelector('.done'),filt=over.querySelector('input'),all=over.querySelector('.all');shut.innerHTML=CROSS;shut.setAttribute('aria-label','Close tabs page');shut.onclick=()=>{over.hidden=true;counter.focus()};
function count(){const n=open_.length;counter.querySelector('text').textContent=n;counter.title=n+(n===1?' open tab':' open tabs');counter.setAttribute('aria-label',counter.title);if(!over.hidden)cards_()}
function cards_(){over.querySelector('h2').textContent='Tabs ('+open_.length+')';const g=over.querySelector('.grid');g.textContent='';g.classList.toggle('list',localStorage.getItem('view_mode')==='list');
 if(!open_.length)g.appendChild(bigEmpty('tabs','No open tabs'));
 open_.forEach(t=>{const c=el('<div class="card"><button type="button" class="go"><i><s></s></i><span></span></button><button type="button" class="x"></button></div>'),[go_,x]=c.querySelectorAll('button');
  c.querySelector('s').style.setProperty('--ic',`var(--i-${t.b.dataset.ic==='tabdoc'?'description':t.b.dataset.ic==='tabpage'?'settings':'apps'})`);
  c.querySelector('span').textContent=go_.title=t.title;go_.onclick=()=>activate(t);
  x.innerHTML=CROSS;x.setAttribute('aria-label','Close '+t.title);x.onclick=()=>close(t);c.classList.toggle('on',t===active);c.hidden=!t.title.toLowerCase().includes(filt.value.trim().toLowerCase());g.appendChild(c)});if(open_.length&&![...g.querySelectorAll('.card')].some(c=>!c.hidden))g.appendChild(bigEmpty('search','No tabs match your filter'));all.disabled=!open_.length}
filt.oninput=cards_;all.onclick=()=>[...open_].forEach(t=>close(t));
counter.onclick=()=>{if(locked())return;filt.value='';over.hidden=false;cards_();shut.focus()};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!over.hidden&&!$('#dkCmd[open]'))over.hidden=true});
count();
mq.addEventListener('change',paintMotion);setInterval(paintMotion,800);paintMotion();
mq.addEventListener('change',()=>{apply();focusable();sliders()});apply();focusable();setTimeout(sliders,600);
/* window behaviour: title bar overlay, tab shortcuts, middle-click close, drag to reorder */
document.head.appendChild(el(`<style>
html.dk #dkBar{-webkit-app-region:drag;padding-right:calc(100vw - env(titlebar-area-x,0px) - env(titlebar-area-width,100vw) + 16px)}
html.dk #dkBar button{-webkit-app-region:no-drag}
html.dk #dkPanes{top:env(titlebar-area-height,0px)}
@media (display-mode:window-controls-overlay){html.dk .bottom-nav{padding-top:calc(env(titlebar-area-height,0px) + 6px)!important}}
html.dk #dkBar button,html.dk #dkStat,html.dk #dkTabList{user-select:none}
</style>`));
const shut_=[],openTab=newTab,closeTab=close;
const frameKeys=e=>{if(!on()||locked()||!e.altKey||e.ctrlKey||e.metaKey)return;
 const i=open_.indexOf(active),shown_=panes.classList.contains('show');
 if(e.code==='KeyW'&&shown_&&active){e.preventDefault();close(active)}
 else if(e.code==='KeyT'&&e.shiftKey&&shut_.length){e.preventDefault();newTab(...shut_.pop())}
 else if((e.code==='PageDown'||e.code==='PageUp')&&open_.length){e.preventDefault();
  activate(open_[(i+(e.code==='PageDown'?1:open_.length-1))%open_.length])}};
document.addEventListener('keydown',frameKeys);
/* keys pressed inside a tab's own frame don't reach this page, so listen there too */
const hook=f=>{try{f.contentDocument.addEventListener('keydown',frameKeys)}catch(e){}};
newTab=function(url,title,key,kind){const n=open_.length,t=openTab(url,title,key,kind);
 if(t&&open_.length>n){t.b.draggable=true;
  if(typeof url==='string'){t.again=[url,title,key,kind];t.f.addEventListener('load',()=>hook(t.f))}}
 return t};
close=function(t){if(t.again){shut_.push(t.again);if(shut_.length>10)shut_.shift()}closeTab(t)};
const tabOf=e=>open_.find(t=>t.b===e.target.closest('button'));
list.addEventListener('mousedown',e=>{if(e.button===1)e.preventDefault()});
list.addEventListener('auxclick',e=>{const t=tabOf(e);if(e.button===1&&t&&!locked()){e.preventDefault();close(t)}});
let moved=null;
list.addEventListener('dragstart',e=>{moved=tabOf(e);if(moved)e.dataTransfer.setData('text/plain',moved.title)});
list.addEventListener('dragover',e=>{const t=tabOf(e);if(!moved)return;e.preventDefault();if(!t||t===moved)return;
 const r=t.b.getBoundingClientRect(),after=e.clientY>r.top+r.height/2;
 open_.splice(open_.indexOf(moved),1);open_.splice(open_.indexOf(t)+(after?1:0),0,moved);
 list.insertBefore(moved.b,after?t.b.nextSibling:t.b)});
list.addEventListener('drop',e=>e.preventDefault());
list.addEventListener('dragend',()=>moved=null);
/* the app's own chrome has no browser context menu */
document.addEventListener('contextmenu',e=>{if(on()&&e.target.closest('.bottom-nav,#dkBar,#dkStat'))e.preventDefault()});
/* desktop: every settings sub-page sits inline under its category */
const INL=[['account','openAboutApp','about-iframe-container',''],['account','openSupportPage','support-page-container','Support Oryn'],
 ['ai','openDataSourcesPage','ai-datasources-page',''],['ai','openAIUsecasesPage','ai-usecases-page','AI usecases'],
 ['addons','openSugarcaneAddonsLibrary','sugarcane-addons-page','Library'],['addons','openSugarcaneAddonsStore','sugarcane-addons-store-page','Store'],
 ['security','openLockApp','lock-info-overlay','']].map(([sec,fn,id,title])=>{
 const page=document.getElementById(id),row=set.querySelector(`.setting-row[onclick^="${fn}("]`),box=el(`<div class="dk-inl dk-only">${title?`<h3>${title}</h3>`:''}</div>`),mark=document.createComment(id);
 page.before(mark);return{sec,fn,id,page,row,box,mark,open:window[fn],shown:false}});
[...INL].reverse().forEach(x=>{const last=INL.filter(y=>y.sec===x.sec).pop();(last.row||x.row).closest('.settings-group').after(x.box)});
const abSheet=$('#ab-sheet-overlay'),abHome=abSheet.parentNode;
const inlLocked=x=>x.id==='lock-info-overlay'&&!!localStorage.getItem('app_pin')&&!sessionStorage.getItem('settings_unlocked');
function axSync(){const dk=on();
 const to=dk?document.body:abHome;if(abSheet.parentNode!==to)to.appendChild(abSheet);
 INL.forEach(x=>{const avail=dk&&x.row.style.display!=='none'&&!inlLocked(x);
  x.row.classList.toggle('dk-inrow',avail);x.box.style.display=avail?'':'none';
  if(avail){if(x.page.parentNode!==x.box)x.box.appendChild(x.page)}
  else if(x.page.parentNode===x.box){x.mark.after(x.page);x.page.classList.remove('slide-open','active')}
  const show=avail&&cur===x.sec;
  if(show&&x.id==='lock-info-overlay'){const pin=!!localStorage.getItem('app_pin');$('#no-pin-actions').style.display=pin?'none':'block';$('#has-pin-actions').style.display=pin?'block':'none'}
  else if(show&&!x.shown)x.open();
  x.shown=show});
 set.querySelectorAll(':scope>.settings-group').forEach(g=>{const r=[...g.querySelectorAll('.setting-row')];g.classList.toggle('dk-inrow',dk&&r.length>0&&r.every(e=>e.classList.contains('dk-inrow')||e.style.display==='none'))})}
const axWatch=new MutationObserver(()=>axSync());
INL.forEach(x=>axWatch.observe(x.row,{attributes:true,attributeFilter:['style']}));
['#display-lock-status','#pin-setup-overlay'].forEach(q=>axWatch.observe($(q),{attributes:true,childList:true,characterData:true,subtree:true}));
axWatch.observe($('#lock-info-overlay'),{attributes:true,attributeFilter:['class']});
new MutationObserver(m=>{if((m[0].oldValue||'').split(' ').includes('dk')===document.documentElement.classList.contains('dk'))return;INL.forEach(x=>x.shown=false);axSync()}).observe(document.documentElement,{attributes:true,attributeFilter:['class'],attributeOldValue:true});
/* Preferences > Editor: same options as the editor's Theme panel; open editors follow through the storage event */
const ED_ACC={cherry:1,blueberry:1,pineapple:1,grape:1,blackberry:1,coconut:1},ED_DEF={accent:'blueberry',css:'',bloom:false,palette:'default',modal:'default'};
const edBox=el('<div class="dkEd dk-only"><h3>Editor</h3><div class="settings-group"></div></div>'),edList=edBox.lastChild,edCat={};
$('[onclick^="openAnimationsPicker("]').closest('.settings-group').after(edBox);
const edGet=()=>{let p=null;try{p=JSON.parse(localStorage.getItem('sc-theme-prefs'))}catch(e){}return Object.assign({},ED_DEF,p)};
const edPut=o=>{try{localStorage.setItem('sc-theme-prefs',JSON.stringify(Object.assign(edGet(),o)))}catch(e){showToast('Could not save: storage is full')}edDraw()};
const edRead=k=>{try{return localStorage.getItem(k)||''}catch(e){return''}};
function edRow(icon,label,ctl){const r=el(`<div class="setting-row"><span class="material-symbols-rounded">${icon}</span><span class="setting-label">${label}</span><div class="dkEd-ctl"></div></div>`);r.lastChild.append(...ctl);edList.appendChild(r)}
function edSeg(opts,val,fn){const g=el('<div class="dk-choice" role="group"></div>');opts.forEach(([v,t])=>{const b=el('<button type="button"></button>');b.textContent=t;b.setAttribute('aria-pressed',v===val);b.onclick=e=>{e.stopPropagation();fn(v)};g.appendChild(b)});return[g]}
function edPick(icon,label,opts,val,fn){const v=el('<div class="setting-value-container"><span class="setting-value"></span><span class="material-symbols-rounded setting-chevron">chevron_right</span></div>');
 v.firstChild.textContent=(opts.find(o=>o.value===val)||{label:val?'Custom':'Default'}).label;edRow(icon,label,[v]);
 const r=edList.lastChild;r.style.cursor='pointer';r.onclick=()=>openPicker(label,opts,val,x=>fn(x))}
const edCap=k=>k[0].toUpperCase()+k.slice(1);
function edDesign(icon,label,key,file){const cur=edRead(key),list=edCat[file];
 if(!list)fetch(`data/json/${file}.json`).then(r=>r.json()).then(j=>{edCat[file]=j.designs;edDraw()}).catch(()=>{});
 edPick(icon,label,[{label:'Default',value:''},...(list||[]).map(d=>({label:d.name,value:d.id}))],cur,v=>{try{v?localStorage.setItem(key,v):localStorage.removeItem(key)}catch(e){}edDraw()})}
function edCss(){const f=document.createElement('input');f.type='file';f.accept='.css,text/css';f.onchange=()=>{const file=f.files[0];if(!file)return;const r=new FileReader();r.onload=()=>edPut({css:String(r.result)});r.readAsText(file)};f.click()}
function edDraw(){const p=edGet(),rb=p.accent==='rainbow';edList.textContent='';
 edPick('palette','Accent',[...Object.keys(ED_ACC).map(k=>({label:edCap(k),value:k})),...(rb?[{label:'Rainbow',value:'rainbow'}]:[])],p.accent,v=>edPut({accent:v,css:''}));
 edRow('brush','Rainbow',edSeg([[false,'Disabled'],[true,'Enabled']],rb&&!p.css,v=>edPut({accent:v?'rainbow':'blueberry',css:''})));
 if(!rb)edRow('auto_awesome','Rainbow bloom',edSeg([[false,'Disabled'],[true,'Enabled']],!!p.bloom,v=>edPut({bloom:v})));
 if(rb||p.bloom)edPick('colorize','Rainbow palette',['default','soft','dark','light','creamy','vibrant'].map(k=>({label:edCap(k),value:k})),p.palette,v=>edPut({palette:v}));
 edDesign('tune','Animated toggles','sc-toggle-design','uib');
 edRow('layers','Modal styles',edSeg([['default','Default'],['blur','Blur'],['glass','Glass']],p.modal,v=>edPut({modal:v})));
 edDesign('sync','Loading animation','sc-loader-design','loaders');
 edRow('description','Custom CSS',edSeg([['up',p.css?'Replace':'Upload'],...(p.css?[['rm','Remove']]:[])],p.css?'up':'',v=>v==='up'?edCss():edPut({css:''})))}
window.addEventListener('storage',e=>{if(/^sc-(theme-prefs|toggle-design|loader-design)$/.test(e.key))edDraw()});
document.head.appendChild(el(`<style>
html:not(.dk) .dkEd{display:none}
html.dk #tab-settings .dkEd{display:block;margin-top:24px}
html.dk .dkEd>h3{font-size:14px;margin:0 0 12px}
html.dk #tab-settings .dkEd>.settings-group{margin:0!important;width:100%!important;max-width:none!important}
html.dk .dkEd .setting-row{cursor:default}
html.dk .dkEd-ctl{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:6px;margin-left:auto}
</style>`));
edDraw();
/* Support Oryn: four identical buttons standing in for the differently styled originals */
const supGo=[0,()=>window.open('https://github.com/mahi902/Oryn','_blank'),0,0];
document.querySelectorAll('#support-page-container>div:not(.iframe-header)>div:last-child>*').forEach((card,i)=>{const b=el('<button type="button" class="dk-sup dk-only"></button>');b.textContent=['Share Oryn','Star','Leave a Review','Write a Review'][i];
 b.onclick=()=>supGo[i]?supGo[i]():card.querySelector(':scope>:not(:first-child):not(.dk-sup) :is(button,a),:scope>:is(button,a):not(.dk-sup)')?.click();card.appendChild(b)});
document.head.appendChild(el(`<style>
html:not(.dk) .dk-sup{display:none}
html.dk #support-page-container>div:not(.iframe-header)>div:last-child>*>:not(:first-child):not(.dk-sup){display:none!important}
html.dk #support-page-container.slide-page button.dk-sup.dk-sup.dk-sup.dk-sup{width:140px!important;height:32px!important;min-height:32px!important;flex:none;padding:0!important;border:0!important;border-radius:8px!important;background:#4b5563!important;color:#fff!important;font:inherit;font-size:12px!important;font-weight:600;cursor:pointer}
/* one size for every action button in Settings: wide enough for the longest label */
html.dk #tab-settings.tab-view.tab-view :is(button.dk-sup.dk-sup,.addons-action-btn,.eds-add-btn,.settings-login-btn,.settings-perks-link-btn,.setup-btn,#settingsUserSection button,.settings-offline-account button):not([style*="display: none"]):not([style*="display:none"]){box-sizing:border-box!important;width:184px!important;min-width:184px!important;max-width:100%;height:32px!important;min-height:32px!important;flex:0 0 auto!important;display:inline-flex!important;align-items:center;justify-content:center;gap:6px;padding:0 8px!important;border-radius:8px!important;font-size:12px!important;white-space:nowrap}
html.dk #tab-settings.tab-view.tab-view .addon-card :is(.addons-action-btn:not(:empty)){max-width:100%}
/* Store buttons: one smaller size */
html.dk #tab-settings#tab-settings #sugarcane-store-list .addon-card button.addons-action-btn:not([style*="display: none"]){width:96px!important;min-width:96px!important;height:30px!important;min-height:30px!important}
/* Grid View: every settings line is a tile of the same size */
html.dk.dk-sgrid #tab-settings#tab-settings .settings-group:not(.dk-off):not(.dk-inrow){display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));grid-auto-rows:124px;gap:12px;padding:0!important;background:none!important;border:0!important;box-shadow:none!important;overflow:visible}
html.dk.dk-sgrid #tab-settings#tab-settings .settings-group .setting-row{flex-direction:column;justify-content:center;align-items:center;gap:8px;height:124px;box-sizing:border-box;margin:0;padding:10px!important;text-align:center;background:var(--bg-card);border:1px solid var(--separator)!important;border-radius:14px}
html.dk.dk-sgrid #tab-settings#tab-settings .settings-group .setting-row::after,html.dk.dk-sgrid #tab-settings#tab-settings .settings-group .setting-row::before{display:none}
html.dk.dk-sgrid #tab-settings#tab-settings .settings-group .setting-row>*{margin:0!important;flex:0 0 auto}
html.dk.dk-sgrid #tab-settings#tab-settings .settings-group .setting-row .setting-label{display:block;width:100%!important;flex:0 0 auto!important;text-align:center!important;padding:0!important}
html.dk.dk-sgrid #tab-settings#tab-settings .settings-group .setting-chevron{display:none!important}
html.dk.dk-sgrid #tab-settings#tab-settings .settings-group .setting-row .setting-value-container{display:flex;justify-content:center;max-width:100%;margin:0!important}
html.dk.dk-sgrid #tab-settings#tab-settings .dk-choice{margin:0;max-width:100%}
html.dk.dk-sgrid #tab-settings#tab-settings .dk-choice button{min-width:52px!important;padding:0 9px!important}
html.dk.dk-sgrid #tab-settings#tab-settings #support-page-container>div:not(.iframe-header)>div:last-child{display:grid!important;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px;background:none!important;border:0!important}
html.dk.dk-sgrid #tab-settings#tab-settings #support-page-container>div:not(.iframe-header)>div:last-child>*{flex-direction:column;justify-content:center!important;height:150px;box-sizing:border-box;gap:10px!important;text-align:center;background:var(--bg-card)!important;border:1px solid var(--separator)!important;border-radius:14px!important}
html.dk.dk-sgrid #tab-settings#tab-settings #support-page-container>div:not(.iframe-header)>div:last-child>*>div:first-child{flex:0 0 auto!important;flex-direction:column;gap:4px!important}
.dkModels,.dkModel{display:contents}
html.dk #tab-settings#tab-settings .dkModel>*{width:100%!important;margin-left:0!important;margin-right:0!important;padding-left:0;padding-right:0;box-sizing:border-box}
html.dk.dk-sgrid #tab-settings#tab-settings .dkModels{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));grid-auto-rows:1fr;gap:12px}
html.dk.dk-sgrid #tab-settings#tab-settings .dkModel{display:flex;flex-direction:column;align-items:center;gap:10px;min-width:0;box-sizing:border-box;padding:16px;text-align:center;background:var(--bg-card);border:1px solid var(--separator);border-radius:14px}
html.dk.dk-sgrid #tab-settings#tab-settings .dkModel .aimodel-card{display:flex!important;flex-direction:column;align-items:center;gap:10px;width:100%!important;margin:0!important;padding:0!important;background:none!important;border:0!important;box-shadow:none!important}
html.dk.dk-sgrid #tab-settings#tab-settings .dkModel .aimodel-top{flex-direction:column;justify-content:center;text-align:center;gap:6px}
html.dk.dk-sgrid #tab-settings#tab-settings .dkModel .aimodel-actions{justify-content:center;flex-wrap:wrap}
html.dk.dk-sgrid #tab-settings#tab-settings .dkModel :is(progress,.aimodel-guide){width:100%}
html.dk.dk-sgrid #tab-settings#tab-settings .dkModel .eds-hint{margin:0!important;font-size:11px}
html.dk.dk-sgrid #tab-settings#tab-settings .eds-list:not(:empty){display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));grid-auto-rows:124px;gap:12px;margin:12px 0 0!important;background:none;box-shadow:none}
html.dk.dk-sgrid #tab-settings#tab-settings .eds-list .eds-item{flex-direction:column;justify-content:center;gap:6px;text-align:center;background:var(--bg-card);border:1px solid var(--separator);border-radius:14px}
html.dk.dk-sgrid #tab-settings#tab-settings .eds-list .eds-item::after{display:none}
html.dk.dk-sgrid #tab-settings#tab-settings .eds-list .eds-item-info{flex:0 0 auto;width:100%}
.dk-empty{grid-column:1/-1;display:flex;flex-direction:column;align-items:center;gap:12px;padding:56px 20px;color:var(--text-secondary);text-align:center}
.dk-empty svg,#dkOverview .dk-empty svg{width:120px;height:120px;fill:none;stroke:currentColor;stroke-width:1.2;stroke-linecap:round;stroke-linejoin:round;opacity:.4}
.dk-empty p{margin:0;font-size:14px}
</style>`));
/* Data sources: keep each model card with its note, so Grid View can show one tile per model */
const models=[...document.querySelectorAll('#ai-datasources-page .aimodel-card')];
if(models.length){const wrap=el('<div class="dkModels"></div>');models[0].before(wrap);models.forEach(c=>{const t=el('<div class="dkModel"></div>'),note=c.nextElementSibling;t.appendChild(c);if(note?.classList.contains('eds-hint'))t.appendChild(note);wrap.appendChild(t)})}
const foot=el('<div id="dkFoot"></div>'),resetBox=$('#resetHold').closest('#tab-settings>*');
resetBox.before(foot);foot.append(resetBox,$('#about-app-version'));[...foot.children].forEach(c=>c.classList.remove('dk-off'));
document.head.appendChild(el(`<style>
html:not(.dk) .dk-inl{display:none}
html.dk #tab-settings .dk-inl{display:block;border-top:1px solid var(--separator);margin-top:24px;padding-top:12px}
html.dk .dk-inl>h3{font-size:14px;margin:0 0 12px}
html.dk .dk-inrow{display:none!important}
html.dk #tab-settings .dk-inl>*:not(h3){position:static!important;transform:none!important;opacity:1;visibility:visible;width:100%!important;height:auto!important;overflow:visible!important;pointer-events:auto;background:none!important;z-index:auto;display:block!important;transition:none;box-shadow:none}
html.dk .dk-inl .iframe-header,html.dk #lock-info-overlay>div:first-child:not(.lock-content-wrapper){display:none!important}
html.dk .dk-inl .slide-page>div,html.dk .dk-inl .slide-page :is(.ai-page-content,.addons-page-content,#about-scroll){height:auto!important;max-height:none!important;overflow:visible!important;flex:none!important;padding:0!important}
html.dk .dk-inl .slide-page>div>div,html.dk .dk-inl :is(.ai-page-content,.addons-page-content,#about-scroll)>*,html.dk .dk-inl :is(.addons-list,.ax-bar){width:100%!important;max-width:none!important;margin-left:0!important;margin-right:0!important;padding-left:0!important;padding-right:0!important}
html.dk #tab-settings #lock-info-overlay .lock-content-wrapper{margin:0 auto;padding:16px 0}
html.dk #lock-info-overlay .lock-icon{display:none!important}
html.dk #tab-settings>.settings-section-title[data-sec]{display:none!important}
html.dk #tab-settings .dk-inl:not(:has(>h3)){margin-top:16px;padding-top:0;border-top:0}
html.dk #dkTabs{margin-bottom:24px}
html.dk .dk-inl .addons-list{min-height:0!important;padding-bottom:0!important;margin-bottom:0!important}
html.dk #tab-settings .dk-inl .ax-foot{padding-top:12px!important;padding-bottom:0!important}
html.dk #tab-settings .dk-inl .aimodel-card{display:grid;grid-template-columns:1fr auto;align-items:center;column-gap:16px;padding:16px!important}
html.dk .dk-inl .aimodel-card>*{grid-column:1/-1}
html.dk .dk-inl .aimodel-card>.aimodel-top{grid-column:1;grid-row:1;margin:0}
html.dk .dk-inl .aimodel-card>.aimodel-actions{grid-column:2;grid-row:1;margin:0;justify-content:flex-end}
html.dk .dk-inl .aimodel-card>progress{grid-row:2}
html.dk #tab-settings #lock-info-overlay .setup-btn{width:auto!important;min-height:40px;height:40px;padding:0 24px!important;border-radius:10px;box-shadow:none!important}
html.dk #dkFoot{display:flex;justify-content:center;align-items:flex-start;gap:160px;margin-top:24px}
html.dk #dkFoot.dk-off{display:none}
html.dk #dkFoot>div{margin:0!important;width:auto!important}
html.dk #about-app-version{margin:0!important;line-height:44px;width:auto}
html.dk .slide-page#support-page-container>div:not(.iframe-header)>div:last-child>*{display:flex!important;align-items:center;justify-content:space-between;gap:16px}
html.dk .slide-page#support-page-container>div:not(.iframe-header)>div:last-child>*>div:first-child{margin:0!important;flex:1}
html.dk #support-page-container :is(button,a.github-button){margin:0!important}
html.dk #settingsUserPlaceholder[style*="none"]{display:none!important}
html.dk #ab-sheet-overlay{position:fixed;z-index:3000;align-items:center;justify-content:center}
html.dk #ab-sheet{width:min(720px,90%);max-height:80%;border-radius:14px}
html.dk :is(#lock-info-overlay,#pin-setup-overlay){left:var(--dkw)!important;width:calc(100% - var(--dkw))!important}
</style>`));
/* anything else that opens one of these pages jumps to its inline section */
INL.forEach(x=>{window[x.fn]=function(){if(!on()||x.row.style.display==='none'||inlLocked(x))return x.open.apply(this,arguments);switchTab('settings');pick(x.sec);x.box.scrollIntoView({block:'start'})}});
window.dkAxReady=1;pick(cur);
sliders();document.documentElement.classList.remove('dk-boot');
/* Tools: the same heading, search, view switch, menu, tiles and list as Home */
(()=>{const bar=$('#tab-tools .tools-top-bar'),sort=$('#sort-trigger');if(!bar||!sort)return;
const head=el('<h1 class="dk-only dk-th">Tools</h1>');
bar.prepend(head);$('#tool-search').placeholder='Search tools';
/* as in Settings: a search field with its own cross, and the large icon when nothing matches */
const find=$('#tool-search'),found=$('#tools-list-container'),conv=$('#converters-section');
const empty=()=>{if(on())find.type='search';const none=on()&&!!find.value.trim()&&!found.querySelector('.tool-card,.list-card')&&conv.style.display==='none';
 let e=$('#tab-tools>.dk-empty');if(none&&!e)found.after(bigEmpty('search','No tools match your search'));else if(!none)e?.remove()};
new MutationObserver(empty).observe(found,{childList:true});find.addEventListener('input',empty);find.addEventListener('focus',empty);empty();
sort.title='Filter by category';sort.setAttribute('aria-label',sort.title);
sort.insertAdjacentHTML('beforeend','<svg class="dk-only" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4"/></svg>');
const shut=()=>$('#dkSort')?.remove();
sort.addEventListener('click',e=>{if(!on())return;e.stopImmediatePropagation();if($('#dkSort'))return shut();
 const m=el('<div id="dkSort" role="menu"></div>'),item=(label,sel,fn)=>{const b=el(`<button type="button" role="menuitem"${sel?' aria-current="true"':''}>${esc(label)}</button>`);b.onclick=()=>{shut();fn()};m.appendChild(b)};
 ['All','Write & Create','Review & Refine','Organize & Export','Protect',...(navigator.onLine?['Share & Collaborate']:[])].forEach(v=>item(v==='All'?'All tools':v,v===currentSort,()=>{currentSort=v;renderTools();renderRecents()}));
 item('Pin tools…',false,()=>{openSortPicker();togglePinMode()});
 const r=sort.getBoundingClientRect();m.style.top=r.bottom+6+'px';m.style.right=innerWidth-r.right+'px';document.body.appendChild(m)},true);
document.addEventListener('click',e=>{if(!e.target.closest('#dkSort,#sort-trigger'))shut()},true);
document.addEventListener('keydown',e=>{if(e.key==='Escape')shut()});
addEventListener('resize',shut);
const T='html.dk #tab-tools#tab-tools',tile=`${T} :is(.tools-grid .tool-card,.qt-conv-stack)`,rows=`${T} :is(.tools-list,.qt-conv-row)`,row=`${T} :is(.list-card,.qt-conv-pill)`;
document.head.appendChild(el(`<style>
.dk-th{display:none}
${T}.tab-view{padding:40px 60px 44px!important}
${T}>*{width:100%;max-width:1100px;margin-left:auto!important;margin-right:auto!important;padding-left:0!important;padding-right:0!important;box-sizing:border-box}
${T} .tools-top-bar{display:flex;align-items:center;gap:10px;position:static;background:none;border:0;backdrop-filter:none;margin-bottom:8px!important}
${T} .dk-th{display:block;margin:0 auto 0 0;font-size:28px;font-weight:700}
${T} .search-box{flex:0 0 260px;height:34px;margin:0;padding:0;background:none;border:0;box-shadow:none}
${T} .search-box>span{display:none}
${T} #tool-search{width:100%;height:34px;box-sizing:border-box;padding:0 16px;border:2px solid transparent;border-radius:12px;background:var(--ui-chip);font:inherit;font-size:13px;color:inherit}
${T} #tool-search:focus{border-color:var(--dk-ink);outline:0!important}
${T} #sort-trigger{display:flex;align-items:center;justify-content:center;width:42px;height:36px;padding:0;border:0;border-radius:12px;background:var(--ui-chip);box-shadow:none;color:var(--text-primary);cursor:pointer}
${T} #sort-trigger>span{display:none}
${T} #quick-tools-section{display:none!important}
${T} :is(.qt-section-title,.tool-category h3){margin:22px 0 12px;padding:0;font-size:14px;font-weight:700;text-transform:none;letter-spacing:0;color:var(--text-primary)}
${T} :is(.tools-grid,.qt-conv-grid){display:grid!important;grid-template-columns:repeat(auto-fill,minmax(160px,1fr))!important;gap:20px!important;overflow:visible;padding:4px 0}
${tile}{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;width:auto;min-height:0;aspect-ratio:4/3;padding:12px!important;box-sizing:border-box;border:1px solid var(--separator)!important;border-radius:4px 22px 4px 4px!important;background:var(--bg-card)!important;box-shadow:0 2px 8px rgba(15,23,42,.08)!important;font-size:13px;font-weight:600;cursor:pointer;transition:transform .15s,box-shadow .15s}
${tile}::after{content:"";position:absolute;top:-1px;right:-1px;width:22px;height:22px;border-radius:0 0 0 6px;background:linear-gradient(45deg,color-mix(in srgb,var(--dk-ink) 22%,var(--bg-card)) 50%,var(--bg-body) 50%)}
${tile}:hover{transform:translateY(-4px);box-shadow:0 10px 22px rgba(71,85,105,.2)!important;outline:0}
${rows}{display:flex!important;flex-direction:column;gap:0;overflow:visible;padding:8px!important;background:var(--bg-card);border:1px solid var(--separator);border-radius:18px}
${row}{display:flex;align-items:center;justify-content:flex-start;gap:12px;min-height:46px;margin:0;padding:0 14px!important;border:0;border-radius:12px;background:none;box-shadow:none;font-size:13px;cursor:pointer}
${row}:hover{background:var(--ui-chip)}
${T} .list-card-left{flex:1;display:flex;align-items:center;gap:12px;background:none;box-shadow:none}
${T} .list-card-icon{width:22px;height:22px;margin:0;background:none;box-shadow:none;display:flex;align-items:center;justify-content:center}
${T} .list-card-icon>*{width:22px!important;height:22px!important;font-size:22px}
${T} .list-card-details{flex:1;display:flex;flex-direction:row;text-align:left;align-items:center;justify-content:space-between;background:none;box-shadow:none}
${T} .list-card-name{font-size:13px}${T} .list-card-category{font-size:12px;margin:0}
${T} .list-card>:not(.list-card-left){display:none}
${T} :is(.list-card,.qt-conv-grid,.qt-conv-row) :is(svg,img,.material-symbols-rounded){filter:grayscale(1) brightness(.6)}
html.dk[data-theme="dark"] #tab-tools#tab-tools :is(.list-card,.qt-conv-grid,.qt-conv-row) :is(svg,img,.material-symbols-rounded){filter:grayscale(1) brightness(1.5)}
${T} .qt-conv-stack{flex-direction:column;gap:0}
${T} .qt-conv-stack-docs{flex:none;width:100%;display:flex;justify-content:center;align-items:center;height:48px;margin:0;zoom:.62}
${T} .qt-conv-doc{position:static;transform:none;margin:0 -6px}
${T} .qt-conv-swap-badge{display:none}
${T} :is(.qt-conv-stack-from,.qt-conv-stack-to){margin:0;font-size:13px;font-weight:600;color:var(--text-primary)}
${T} .qt-conv-grid svg{filter:grayscale(1)}
#dkSort{position:fixed;z-index:4500;min-width:200px;padding:6px;border:1px solid var(--separator);border-radius:16px;background:var(--bg-card);box-shadow:0 12px 36px rgba(15,28,42,.2),0 2px 6px rgba(15,28,42,.1)}
#dkSort button{display:block;width:100%;padding:8px 12px;border:0;border-radius:10px;background:none;color:var(--text-primary);font:inherit;font-size:13px;text-align:left;cursor:pointer}
#dkSort button:hover,#dkSort button:focus-visible,#dkSort [aria-current]{background:color-mix(in srgb,var(--text-secondary) 12%,transparent)}
#dkSort [aria-current]{font-weight:600}
</style>`));})();
/* Recents: desktop draws its own screen from Home's search, views, list and preview. The editor's
   Recents frame stays loaded but unseen, so rename, delete and the bin use the editor's own storage code. */
(()=>{const tab=$('#tab-recents'),wrap=el('<div id="dkRec" class="dk-only"></div>'),split=$('#dkSplit');if(!tab||!split)return;tab.appendChild(wrap);
const heading=h3.textContent,homeSpot=document.createComment('split');split.before(homeSpot);
const tools=el('<button type="button" id="dkRecMore" title="Sort and manage" aria-label="Sort and manage"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4"/></svg></button>');
right.append(tools);
const place=()=>{const rec=on()&&tab.classList.contains('active');if(rec===(split.parentNode===wrap))return;dismiss();q.value='';filter();cloud=null;back.hidden=true;
 if(rec)wrap.appendChild(split);else homeSpot.after(split);h3.textContent=rec?'Recents':heading;paintDocs()};
const back=el('<button type="button" id="dkRecBack" title="Back to this device" aria-label="Back to this device" hidden>‹</button>');h3.before(back);back.onclick=()=>showDrive(false);
new MutationObserver(place).observe(tab,{attributes:true,attributeFilter:['class']});
new MutationObserver(place).observe(document.documentElement,{attributes:true,attributeFilter:['class']});place();
/* the editor's functions, once its frame has loaded */
let core=null;
const engine=()=>new Promise((res,rej)=>{if(!core){core=el('<iframe title="Document store" tabindex="-1" aria-hidden="true" src="sceditor.html#recentsl" style="position:fixed;left:-12000px;top:0;width:1100px;height:800px;border:0"></iframe>');document.body.appendChild(core)}
 let n=0;const t=setInterval(()=>{const w=core.contentWindow;if(w&&w.dbRename&&w.document.readyState==='complete'){clearInterval(t);res(w)}else if(++n>100){clearInterval(t);rej(new Error('The document store did not load.'))}},150)});
previewEngine=engine;
const run=async fn=>{try{await fn(await engine());await paintDocs()}catch(e){alert(e.message)}};
/* Google Drive, listed in this same screen using the editor's own Drive code */
async function showDrive(yes){dismiss();q.value='';cloud=yes?{note:'Loading Google Drive documents…'}:null;back.hidden=!yes;h3.textContent=yes?'Google Drive':tab.classList.contains('active')?'Recents':heading;const mine=cloud;await paintDocs();if(!yes)return;
 try{const w=await engine();for(let n=0;n<75&&!w.eval('_googleUser');n++)await new Promise(r=>setTimeout(r,200));
  w.eval('_driveLoaded=false');await w.driveFetchAll(true);if(!w.eval('_driveLoaded'))throw 0;
  mine.docs=w.eval('_liveDocsList').map(d=>({...d,live:true}));mine.note=''}
 catch(e){mine.note='Could not load Google Drive. Check your connection and try again.'}
 if(cloud===mine)paintDocs()}
const drop=d=>{if(cloud?.docs)cloud.docs=cloud.docs.filter(x=>x.id!==d.id)};
const pins=()=>new Set(JSON.parse(localStorage.getItem('sc_pinned')||'[]'));
const pin=id=>{const p=pins();p.has(id)?p.delete(id):p.add(id);localStorage.setItem('sc_pinned',JSON.stringify([...p]));return paintDocs()};
const shut=()=>$('#dkSort')?.remove();
function menu(x,y,items){shut();const m=el('<div id="dkSort" role="menu"></div>');items.forEach(([label,fn,sel])=>{const b=el(`<button type="button" role="menuitem"${sel?' aria-current="true"':''}>${esc(label)}</button>`);b.onclick=()=>{shut();fn()};m.appendChild(b)});
 document.body.appendChild(m);m.style.left=Math.max(8,Math.min(x,innerWidth-m.offsetWidth-8))+'px';m.style.top=Math.max(8,Math.min(y,innerHeight-m.offsetHeight-8))+'px'}
/* dialogs use the app's own picker modal, like the rest of desktop view */
const modal=(title,content,buttons=[])=>{$('#picker-title').textContent=title;$('#picker-edit-btn').style.display='none';
 const box=el('<div class="dkM"></div>'),foot=el('<div class="f"></div>');box.append(...content);
 buttons.forEach(([label,fn])=>{const b=el(`<button type="button">${esc(label)}</button>`);b.onclick=fn;foot.appendChild(b)});if(buttons.length)box.appendChild(foot);
 $('#picker-options-container').replaceChildren(box);$('#picker-overlay').classList.add('open')};
const shutModal=()=>closePicker();
const note=t=>el(`<p>${esc(t)}</p>`);
function rename(d){const i=el('<input type="text" aria-label="Document name">');i.value=d.title||'Untitled Document';
 const ok=()=>{shutModal();dismiss();run(async w=>w.dbRename(d.id,await w.makeUniqueTitle(i.value.trim()||'Untitled Document',d.id)))};
 i.onkeydown=e=>{if(e.key==='Enter')ok()};modal('Rename',[i],[['Rename',ok]]);i.select()}
function remove(list){const p=pins(),free=list.filter(d=>!p.has(d.id));if(!free.length)return modal('Delete',[note('Unpin a document before deleting it.')],[]);
 modal('Delete',[note(`Move ${free.length===1?'“'+(free[0].title||'Untitled')+'”':free.length+' documents'} to the Recycle Bin?`)],[['Move to bin',()=>{shutModal();dismiss();run(async w=>{for(const d of free)await w.dbDelete(d.id)})}]])}
async function bin(){let w;try{w=await engine()}catch(e){return alert(e.message)}const all=(await w.dbGetBin()).sort((a,b)=>b.deletedAt-a.deletedAt);
 modal('Recycle bin',all.length?all.map(d=>{const r=el(`<div class="r"><span>${esc(d.title||'Untitled')}</span><button type="button">Restore</button><button type="button">Delete forever</button></div>`),[a,b]=r.querySelectorAll('button');
  a.onclick=async()=>{await w.dbRestoreFromBin(d.id);paintDocs();bin()};b.onclick=async()=>{if(b.dataset.sure){await w.dbPermanentDelete(d.id);bin()}else{b.dataset.sure=1;b.textContent='Click again to delete'}};return r}):[bigEmpty('doc','The recycle bin is empty.')],[])}
tools.onclick=e=>{e.stopPropagation();if($('#dkSort'))return shut();const r=tools.getBoundingClientRect();
 const by=(label,k,dir)=>[label,()=>{sortKey=k;sortDir=dir;paintDocs()},sortKey===k];
 menu(r.right-210,r.bottom+6,[by('Last opened','used',-1),by('Last modified','modified',-1),by('Name','title',1),by('Size','size',-1),...(cloud?[['Documents on this device',()=>showDrive(false)]]:[['Recycle bin',bin]]),...(!cloud&&signedIn()?[['Google Drive documents',()=>showDrive(true)]]:[])])};
/* the selected document's cards: its details, then its options, swiped like pages */
const dl=$('#dkPrev dl'),cards=el('<div id="dkCards"></div>'),dots=el('<div id="dkPager"></div>');dl.before(cards);cards.after(dots);cards.appendChild(dl);
const IC={pin:'M9 4h6l-1 6 3 4H7l3-4zM12 14v6',share:'M12 15V4M8 8l4-4 4 4M5 12v8h14v-8',cloud:'M7 18a4 4 0 010-8 5 5 0 019.6-1.3A4.5 4.5 0 0117 18M12 19v-7M9 15l3-3 3 3',device:'M4 5h16v11H4zM2 20h20',info:'M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v6M12 7.500v.1',link:'M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1',copy:'M9 9h11v11H9zM5 15H4V4h11v1',down:'M12 4v11M8 11l4 4 4-4M5 20h14',edit:'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',print:'M7 8V3h10v5M7 17H4V9h16v8h-3M7 14h10v7H7z',id:'M3 5h18v14H3zM7 10h5M7 14h10',bin:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13'};
const say=(t,k='success')=>window.showToast?.(t,k);
const copy=t=>navigator.clipboard.writeText(t).then(()=>say('Copied'),()=>say('Could not copy. Select the text and copy it.','error'));
const field=v=>{const f=el('<div class="r"><input type="text" readonly><button type="button">Copy</button></div>'),i=f.firstChild;i.value=v;i.onclick=()=>i.select();f.lastChild.onclick=()=>copy(v);return f};
const choice=(label,fn)=>{const b=el(`<button type="button" class="o">${esc(label)}</button>`);b.onclick=fn;return b};
const read=async(w,d)=>d.live?w.driveGetContent(d.id):(await docs()).find(x=>x.id===d.id).data;
const rawLink=async(w,d)=>w.location.origin+w.location.pathname+'#TMP='+w.btoa(unescape(encodeURIComponent(JSON.stringify(JSON.parse(await read(w,d))))));
const job=async fn=>{try{await fn(await engine())}catch(e){say(e.message,'error')}};
const copyLink=d=>job(async w=>{const link=await rawLink(w,d);modal('Copy raw link',[field(link),note('The document is inside the link. It opens in any browser.')]);copy(link)});
const shareFile=d=>job(async w=>{const name=(d.title||'Untitled').replace(/[\\/:*?"<>|]/g,'-')+'.scd',file=new File([await read(w,d)],name,{type:'text/plain'});
 if(navigator.canShare?.({files:[file]}))await navigator.share({files:[file]}).catch(()=>{});else await w._recDownloadDocAs(d.id,!!d.live,'scd')});
const share=d=>job(async w=>{const items=[];
 if(d.live){let open=await w.driveIsPublic(d.id);const url=w.location.origin+w.location.pathname+'#SRC=drive:'+d.id,link=field(url),b=choice('',async()=>{b.disabled=true;try{await(open?w.driveRemovePublic(d.id):w.driveSetPublic(d.id));open=!open}catch(e){say(e.message,'error')}paint()});
  const paint=()=>{b.disabled=false;b.textContent=open?'Turn off online link':'Turn on online link';link.hidden=!open};paint();items.push(b,link)}
 else items.push(note('Move this document to the cloud to get an online link that always shows your latest changes.'));
 items.push(choice('Copy raw link',()=>copyLink(d)),choice('Share as .scd file',()=>shareFile(d)));modal('Share',items)});
const toCloud=d=>job(async w=>{for(let n=0;n<50&&!w.eval('_googleUser');n++)await new Promise(r=>setTimeout(r,200));
 if(!w.eval('_googleUser'))throw new Error('Sign in to move documents to the cloud.');if(!w.eval('_driveLoaded'))await w.driveFetchAll(true);
 say('Moving to cloud…','info');await w.makeDocLive(d.id);dismiss();await paintDocs()});
const toDevice=d=>modal('Move to device',[note(`Save “${d.title}” on this device and remove it from Drive?`)],[['Move',()=>{shutModal();dismiss();run(async w=>{await w.moveDocToLocal(d.id);if(!w.eval('_liveDocsList').some(x=>x.id===d.id))drop(d)})}]]);
const info=d=>{const t=el('<dl></dl>');t.innerHTML=details(d).map(([k,v])=>`<dt>${k}</dt><dd>${esc(v)}</dd>`).join('');modal('Details',[el(`<b>${esc(d.title||'Untitled')}</b>`),t])};
const download=d=>modal('Download',[...['pdf','scd','docx','txt','jpg'].map(f=>choice(f.toUpperCase(),()=>{shutModal();job(w=>w._recDownloadDocAs(d.id,!!d.live,f))})),
 choice('Advanced export options',()=>{shutModal();openDoc(d.id,d.title,d.live,w=>w.openExportModal())})]);
const renameLive=d=>{const i=el('<input type="text" aria-label="Document name">');i.value=d.title;
 const ok=()=>{const name=i.value.trim();shutModal();if(!name||name===d.title)return;dismiss();run(async w=>{const res=await fetch('https://www.googleapis.com/drive/v3/files/'+d.id,{method:'PATCH',headers:{Authorization:'Bearer '+await w.refreshAccessToken(),'Content-Type':'application/json'},body:JSON.stringify({name:name+'.scd'})});
  if(!res.ok)throw new Error('Drive rename failed: '+res.status);const idx=w.getLiveIndex();if(idx[d.id]){idx[d.id].title=name;w.saveLiveIndex(idx)}const x=cloud?.docs?.find(x=>x.id===d.id);if(x)x.title=name})};
 i.onkeydown=e=>{if(e.key==='Enter')ok()};modal('Rename',[i],[['Rename',ok]]);i.select()};
const docId=d=>job(async w=>{const id=await w.scEnsureDocId(d.id);if(!id)throw new Error('Document not found.');modal('Document ID',[field(id),note("This document's permanent address on this device. Sharing or exporting the file does not carry it over.")])});
const binIt=d=>d.live?modal('Delete from Drive',[note(`Delete “${d.title}” from Google Drive permanently?`)],[['Delete',()=>{shutModal();dismiss();run(async w=>{await w.driveUnliveDoc(d.id,true);drop(d)})}]]):remove([d]);
const options=d=>{const local=!d.live,on_=pins().has(d.id);return[
 local&&[on_?'Unpin':'Pin','pin',()=>pin(d.id).then(()=>{dlist.querySelector(`[data-id="${d.id}"]`)?.classList.add('sel');previewActs(d)})],
 ['Share','share',()=>share(d)],
 local?signedIn()&&['Move to cloud','cloud',()=>toCloud(d)]:['Move to device','device',()=>toDevice(d)],
 ['Details','info',()=>info(d)],['Copy raw link','link',()=>copyLink(d)],
 local&&['Make a copy','copy',()=>{dismiss();run(w=>w._recDuplicateDoc(d.id))}],
 ['Download','down',()=>download(d)],['Rename','edit',()=>d.live?renameLive(d):rename(d)],
 ['Print','print',()=>openDoc(d.id,d.title,d.live,w=>w.print())],
 local&&['Document ID','id',()=>docId(d)],
 [local?'Move to bin':'Delete from Drive','bin',()=>binIt(d)]].filter(Boolean)};
let shown=null,lastId=null;
function layout(){if(!shown||!cards.clientWidth)return;const at=Math.round(cards.scrollLeft/cards.clientWidth),list=options(shown),
  per=Math.max(1,Math.floor((cards.clientWidth+8)/108))*Math.max(1,Math.floor((cards.clientHeight+8)/64));
 const pages=[];for(let i=0;i<list.length;i+=per){const page=el('<div class="pg"></div>');list.slice(i,i+per).forEach(([label,icon,fn])=>{const b=el(`<button type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${IC[icon]}"/></svg><span>${label}</span></button>`);b.onclick=fn;page.appendChild(b)});pages.push(page)}
 cards.replaceChildren(dl,...pages);dots.replaceChildren(...[dl,...pages].map((x,n)=>{const b=el(`<button type="button" aria-label="Page ${n+1}"></button>`);b.onclick=()=>go(n);return b}));
 cards.scrollLeft=at*cards.clientWidth;mark()}
const mark=()=>{const at=Math.round(cards.scrollLeft/(cards.clientWidth||1));[...dots.children].forEach((b,n)=>b.setAttribute('aria-current',n===at))};
const go=n=>cards.scrollTo({left:n*cards.clientWidth,behavior:'smooth'});
cards.addEventListener('scroll',mark);new ResizeObserver(layout).observe(cards);
/* a mouse swipes by dragging; touch and trackpads scroll natively */
let from=null,moved=false;
cards.addEventListener('pointerdown',e=>{moved=false;if(e.pointerType==='mouse')from=e.clientX});
addEventListener('pointerup',e=>{if(from===null)return;const x=e.clientX-from;from=null;if(Math.abs(x)>40){moved=true;go(Math.round(cards.scrollLeft/cards.clientWidth)+(x<0?1:-1))}});
cards.addEventListener('click',e=>{if(moved){e.stopPropagation();e.preventDefault();moved=false}},true);
previewActs=d=>{shown=d;if(lastId!==d.id){lastId=d.id;cards.scrollLeft=0}layout()};
document.addEventListener('click',e=>{if(!e.target.closest('#dkSort'))shut()},true);
document.addEventListener('keydown',e=>{if(e.key==='Escape')shut()});
const R='html.dk #tab-recents#tab-recents';
document.head.appendChild(el(`<style>
${R}{padding:40px 60px 32px!important;overflow:auto!important}
html.dk #tab-recents #recents-loader{display:none}
html.dk #tab-recents>iframe{position:absolute;left:0;top:0;width:100%!important;height:100%!important;visibility:hidden;pointer-events:none}
#dkCards{display:flex;flex:none;height:184px;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;scrollbar-width:none;user-select:none}
#dkCards::-webkit-scrollbar{display:none}
@media (max-height:700px){#dkCards{height:120px}}
#dkPrev #dkCards>*{flex:0 0 100%;box-sizing:border-box;height:100%;scroll-snap-align:start}
#dkPrev #dkCards>dl{align-content:center}
#dkCards .pg{display:grid;grid-template-columns:repeat(auto-fill,minmax(100px,1fr));grid-auto-rows:56px;gap:8px;align-content:start}
#dkPrev #dkCards .pg button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;padding:0 4px;border-radius:12px;background:none;color:var(--text-primary);font-size:12px;font-weight:500;white-space:nowrap;overflow:hidden}
#dkPrev #dkCards .pg button:hover,#dkPrev #dkCards .pg button:focus-visible{background:var(--ui-chip)}
#dkCards svg{width:20px;height:20px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
#dkPager{display:flex;justify-content:center;gap:6px;flex:none}
#dkPrev #dkPager button{width:7px;height:7px;padding:0;border-radius:50%;background:var(--separator)}
#dkPrev #dkPager button[aria-current=true]{background:var(--dk-ink)}
#dkPrev.pick #dkPager{display:none}#dkPrev.pick #dkCards{overflow:hidden}
#dkRecBack{margin-right:-6px;width:36px;height:36px;border:0;border-radius:12px;background:var(--ui-chip);color:var(--text-primary);font-size:22px;cursor:pointer}
#dkRecBack[hidden]{display:none}
#dkRecBack+h3{margin-right:auto!important}
#dkRec{display:none}html.dk #dkRec{display:block;position:relative;z-index:1;max-width:1100px;margin:0 auto}
@media (min-width:1151px){${R}:has(#dkPrev:not([hidden])){padding-right:396px!important}}
html.dk #dkRec #dkFind{margin:0 0 16px}html.dk #dkRec #dkFind h3{margin:0;font-size:28px;font-weight:700}
#dkRecMore{display:flex;align-items:center;justify-content:center;width:42px;height:36px;border:0;border-radius:12px;background:var(--ui-chip);color:var(--text-primary);cursor:pointer}
.dkM{display:flex;flex-direction:column;gap:10px;padding:14px;font-size:13px}.dkM p{margin:0}
.dkM .r{display:flex;align-items:center;gap:10px;min-height:40px}.dkM .r span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dkM .f{display:flex;justify-content:flex-end;gap:8px}
.dkM button{padding:8px 14px;border:0;border-radius:12px;background:color-mix(in srgb,var(--text-secondary) 12%,transparent);color:var(--text-primary);font:inherit;font-size:13px;cursor:pointer}
.dkM button.o{padding:11px 14px;text-align:left}.dkM [hidden]{display:none}
.dkM input{width:100%;min-width:0;box-sizing:border-box;padding:10px 12px;border:1px solid var(--separator);border-radius:10px;background:var(--bg-body);color:var(--text-primary);font:inherit}
.dkM dl{display:grid;grid-template-columns:auto 1fr;gap:6px 16px;margin:0}.dkM dt{color:var(--text-secondary)}.dkM dd{margin:0;font-weight:600}
html.dk .dk-row.pinned>:first-child::after{content:" • Pinned";font-size:11px;color:var(--text-secondary)}
</style>`));})();
})();
