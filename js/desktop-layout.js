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
fetch('archive/templates.txt').then(r=>r.ok?r.text():'').catch(()=>'').then(t=>{(t.match(/^title=.*$/gm)||[]).slice(0,4).forEach(l=>card(l.slice(6).trim(),lines,()=>openTemplatesLink()));card('All templates','<span class="dk-plus">→</span>',()=>openTemplatesLink())});

/* documents saved by the editor */
function docs(){return new Promise(res=>{const q=indexedDB.open('SCEditorDB');
 q.onupgradeneeded=()=>q.transaction.abort(); /* never create the editor's database here */
 q.onerror=e=>{e.preventDefault();res([])};
 q.onsuccess=()=>{const db=q.result;if(!db.objectStoreNames.contains('documents')){db.close();return res([])}
  const r=db.transaction('documents').objectStore('documents').getAll();r.onsuccess=()=>{db.close();res(r.result)};r.onerror=()=>{db.close();res([])}}})}
const date=t=>t?new Date(t).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'—';
function openDoc(id){openTool('https://mahi902.github.io/Oryn/sceditor.html','Editor');
 let n=0;const iv=setInterval(()=>{const f=[...document.querySelectorAll('#tool-iframe-container iframe')].pop(),w=f&&f.contentWindow;
  try{if(w&&w.recOpenDoc&&w.document.readyState==='complete'){clearInterval(iv);setTimeout(()=>w.recOpenDoc(id),500)}}catch(e){}
  if(++n>60)clearInterval(iv)},250)}
function info(d){let size=0;try{size=new Blob([JSON.stringify(d.data||'')]).size}catch(e){}
 const rows=[['Modified',date(d.modified)],['Last opened',date(d.lastOpened)],['Size',size>1048576?(size/1048576).toFixed(1)+' MB':Math.ceil(size/1024)+' KB'],['Location','This device']];
 const m=el(`<div id="dkInfo" style="display:flex"><div role="dialog" aria-label="Document info"><h3>${esc(d.title||'Untitled')}</h3>${rows.map(r=>`<p><span>${r[0]}</span><b>${r[1]}</b></p>`).join('')}<button class="dk-b" data-o>Open</button> <button class="dk-b" data-c>Close</button></div></div>`);
 m.onclick=e=>{if(e.target===m||e.target.closest('[data-c]'))m.remove();else if(e.target.closest('[data-o]')){m.remove();openDoc(d.id)}};document.body.appendChild(m)}
const size=d=>{let n=0;try{n=new Blob([JSON.stringify(d.data||'')]).size}catch(e){}return n};
const kb=n=>n>1048576?(n/1048576).toFixed(1)+' MB':Math.ceil(n/1024)+' KB';
let sortKey='used',sortDir=-1;
const sortVal={used:d=>d.lastOpened||d.modified||0,title:d=>(d.title||'Untitled').toLowerCase(),modified:d=>d.modified||0,size:d=>d.size};
function menu(x,y,d){document.querySelector('#dkMenu')?.remove();
 const m=el('<div id="dkMenu" role="menu"><button role="menuitem">Open</button><button role="menuitem">Get info</button></div>');
 const [o,i]=m.children;o.onclick=()=>openDoc(d.id);i.onclick=()=>info(d);document.body.appendChild(m);
 m.style.left=Math.min(x,innerWidth-m.offsetWidth-8)+'px';m.style.top=Math.min(y,innerHeight-m.offsetHeight-8)+'px';o.focus()}
['click','resize','blur'].forEach(t=>addEventListener(t,()=>document.querySelector('#dkMenu')?.remove()));
async function paintDocs(){const list=home.querySelector('.dk-list'),all=await docs();all.forEach(d=>d.size=size(d));
 const v=sortVal[sortKey];all.sort((a,b)=>(v(a)>v(b)?1:v(a)<v(b)?-1:0)*sortDir);
 list.innerHTML='';
 if(!all.length){list.innerHTML='<p style="padding:0 18px">No documents yet. Create one above.</p>';return}
 const head=el('<div class="dk-row dk-head"></div>');
 [['title','Name'],['modified','Modified'],['size','Size']].forEach(([k,t])=>{const h=el(`<button>${t}${sortKey===k?(sortDir>0?' ↑':' ↓'):''}</button>`);
  h.onclick=()=>{sortDir=sortKey===k?-sortDir:(k==='title'?1:-1);sortKey=k;paintDocs()};head.appendChild(h)});
 list.appendChild(head);
 all.forEach(d=>{const r=el(`<button class="dk-row"><span>${esc(d.title||'Untitled')}</span><span>${date(d.modified)}</span><span>${kb(d.size)}</span></button>`);
  r.onclick=()=>openDoc(d.id);
  r.oncontextmenu=e=>{e.preventDefault();const b=r.getBoundingClientRect();menu(e.clientX||b.left+24,e.clientY||b.bottom,d)};
  r.onkeydown=e=>{const n=e.key==='ArrowDown'?r.nextElementSibling:e.key==='ArrowUp'?r.previousElementSibling:null;if(n&&!n.classList.contains('dk-head')){e.preventDefault();n.focus()}};
  list.appendChild(r)})}

/* settings: category tabs along the top */
const set=$('#tab-settings'),tabs=el('<div id="dkTabs" class="dk-only" role="tablist"></div>');let cur='account';
set.querySelector('h2').after(tabs);
function pick(k){cur=k;let sec=null;[...set.children].forEach(c=>{if(c.dataset.sec)sec=c.dataset.sec;if(sec&&c!==tabs){c.classList.toggle('dk-off',sec!==k)}});
 [...tabs.children].forEach(b=>{b.classList.toggle('on',b.dataset.k===k);b.setAttribute('aria-selected',b.dataset.k===k)})}
set.querySelectorAll(':scope>[data-sec]').forEach(t=>{const k=t.dataset.sec,b=el(`<button role="tab" data-k="${k}">${k==='ai'?'AI':k==='addons'?'Add-ons':k[0].toUpperCase()+k.slice(1)}</button>`);b.onclick=()=>pick(k);tabs.appendChild(b)});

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
</style>`));
const bar=el('<header id="dkBar"><b></b><button type="button">Search documents, tools and commands</button></header>');
document.body.appendChild(bar);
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
html.dk #tab-tools .tools-grid{grid-template-columns:repeat(auto-fill,minmax(190px,1fr))!important;gap:6px}
html.dk #tab-tools .tools-grid .tool-card{flex-direction:row;gap:10px;padding:6px 10px;min-height:44px;text-align:left}
html.dk #tab-tools .tools-grid .tool-card svg.tool-icon-main,html.dk #tab-tools .tools-grid .tool-card span.tool-icon-main{width:28px;height:28px;margin:0;padding:0;font-size:22px;flex:none}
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
const leave=()=>{if($('#tool-iframe-container.visible'))closeTool()};
nav.addEventListener('click',e=>{if(on()&&e.target.closest('.nav-item'))leave()},true);
acc.addEventListener('click',leave,true);
paintBar();
const cmd=el('<dialog id="dkCmd" aria-label="Search and commands"><input placeholder="Search documents, tools and commands" aria-label="Search"><ul role="listbox"></ul></dialog>');
document.body.appendChild(cmd);
const inp=cmd.querySelector('input'),ul=cmd.querySelector('ul');let items=[],shown=[],at=0;
function draw(){const q=inp.value.trim().toLowerCase();shown=items.filter(i=>i[0].toLowerCase().includes(q)).slice(0,30);at=Math.max(0,Math.min(at,shown.length-1));
 ul.innerHTML=shown.length?shown.map((i,n)=>`<li role="option" data-n="${n}" aria-selected="${n===at}">${esc(i[0])}<kbd>${i[2]||''}</kbd></li>`).join(''):'<li>No matches</li>';
 ul.children[at]?.scrollIntoView({block:'nearest'})}
function run(i){if(!i)return;cmd.close();if(!locked())i[1]()}
async function palette(){if(!on()||locked()||cmd.open)return;
 items=[['New document',()=>openNewDocFromFab(),'Alt N'],...pages.map(([k,t],n)=>[t,()=>{leave();switchTab(k)},'Alt '+(n+1)]),['Toggle sidebar',()=>tg.click(),'Alt B']];
 document.querySelectorAll('#tab-tools .tool-card').forEach(c=>{const n=c.querySelector('.tool-name')?.textContent.trim();if(n&&!items.some(i=>i[0]===n))items.push([n,()=>c.click(),'Tool'])});
 inp.value='';at=0;cmd.showModal();draw();
 (await docs()).forEach(d=>items.push([d.title||'Untitled',()=>openDoc(d.id),'Document']));draw()}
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
/* editor frame, matching sceditor.html: header, toolbar row, card sidebar, canvas */
document.head.appendChild(el(`<style>
html.dk{--dkw:256px;--dktop:104px;--dkblue:#1976d2}
html.dk #dkBar{left:0;height:var(--dktop);display:grid;grid-template-columns:1fr auto;grid-template-rows:60px 43px;gap:0;padding:0;z-index:1200;box-shadow:0 1px 6px rgba(0,0,0,.05)}
html.dk #dkBar b{font-size:18px;padding-left:26px;align-self:center}
html.dk #dkBar nav{grid-row:2;grid-column:1/-1;align-items:center;align-self:stretch;margin:0;padding:0 14px;border-top:1px solid var(--separator)}
html.dk #dkBar nav button{padding:6px 12px;border-radius:8px}
#dkActs{display:flex;gap:10px;align-items:center;padding-right:16px;grid-row:1;grid-column:2}
html.dk #dkBar #dkActs button{width:auto;height:40px;display:flex;align-items:center;gap:8px;padding:0 10px;border:0;border-radius:20px;background:none;color:var(--dkblue);font-weight:600;cursor:pointer}
html.dk #dkBar #dkActs .go{padding:0 20px;color:#fff;background:linear-gradient(135deg,#2b8ae8,#1565c0)}
html.dk .bottom-nav{top:var(--dktop);height:calc(100% - var(--dktop))!important;padding:14px!important;gap:12px;background:var(--bg-card)!important}
html.dk .dk-logo{display:none!important}
html.dk #nav-home{margin-top:0}
html.dk .bottom-nav .nav-item,html.dk .bottom-nav .dk-b{flex:0 0 34px!important;height:34px;min-height:34px;border-radius:8px;border:1px solid color-mix(in srgb,var(--dkblue) 14%,transparent);background:color-mix(in srgb,var(--dkblue) 6%,var(--bg-card));font-weight:600}
html.dk .bottom-nav .nav-item.active{background:var(--dkblue)}
html.dk-min{--dkw:64px}html.dk-min .bottom-nav{padding:14px 8px!important}
html.dk body,html.dk .tab-view{background:linear-gradient(color-mix(in srgb,var(--dkblue) 4%,var(--bg-body)),color-mix(in srgb,var(--dkblue) 9%,var(--bg-body)))}
html.dk .tab-view:not(#tab-recents){padding-top:calc(var(--dktop) + 32px)!important;padding-bottom:32px!important}
html.dk #tab-recents{padding:var(--dktop) 0 0!important}
html.dk .dk-list{border-radius:4px;box-shadow:0 4px 18px rgba(0,0,0,.08);flex:1 0 auto;min-height:240px}
html.dk #dkStat{display:none}
html.dk #tool-iframe-container{top:var(--dktop)!important;height:calc(100% - var(--dktop))!important}
</style>`));
const dark=()=>{const t=document.documentElement.getAttribute('data-theme');return t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches)};
const acts=el(`<div id="dkActs"><button type="button" title="Search (${sk})" aria-label="Search">${icon('M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4')}</button><button type="button" title="Light or dark" aria-label="Light or dark">${icon('M20 14.5A8 8 0 019.5 4a8 8 0 1010.500 10.500z')}</button><button type="button" class="go">${icon('M12 5v14M5 12h14')}New document</button></div>`);
const [aFind,aTheme,aNew]=acts.children;
aFind.onclick=e=>{e.stopPropagation();palette()};
aTheme.onclick=()=>{const v=dark()?'light':'dark';if(window.setThemeCookie)setThemeCookie(v);applyTheme(v)};
aNew.onclick=()=>{if(!locked()){leave();openNewDocFromFab()}};
add.remove();find.remove();bar.querySelector(':scope>button').remove();bar.appendChild(acts);
/* exact values taken from sceditor.html: .top-bar .toolbar .tbtn .action-btn .sidebar .aw-header .page */
document.head.appendChild(el(`<style>
html.dk{--sc-top:linear-gradient(#fff,#f8fafc);--sc-tool:linear-gradient(#f8fafc,#fff);--sc-ink:#263238;--sc-hbg:#f0f7ff;--sc-hbd:#dceeff;--sc-hink:#555;--sc-paper:#fff;--sc-2bg:#eef1f5;--sc-2ink:#546e7a;--sc-line:0 1px 0 rgba(15,23,42,.1),0 2px 8px rgba(15,23,42,.04)}
html.dk.dk-dark{--sc-top:var(--bg-card);--sc-tool:var(--bg-card);--sc-ink:var(--text-primary);--sc-hbg:var(--bg-body);--sc-hbd:var(--separator);--sc-hink:var(--text-secondary);--sc-paper:var(--bg-card);--sc-2bg:var(--bg-body);--sc-2ink:var(--text-primary)}
html.dk body,html.dk #dkBar,html.dk .bottom-nav,html.dk #dkHome,html.dk #dkHome button,html.dk .bottom-nav button{font-family:"Segoe UI",Arial,sans-serif!important}
html.dk #dkBar{background:var(--sc-top);box-shadow:var(--sc-line);border:0;grid-template-columns:auto 1fr;color:var(--sc-ink)}
html.dk #dkBar b{font-size:17px;font-weight:600}
html.dk #dkBar nav{background:var(--sc-tool);padding:0 12px;border:0;box-shadow:var(--sc-line);gap:0}
html.dk #dkBar nav button{font-size:13px;color:var(--sc-ink);height:31px;padding:6px 10px;border-radius:8px;display:flex;align-items:center;cursor:pointer}
html.dk #dkBar nav button.tb{width:33px;padding:6px 7px}html.dk #dkBar nav button svg{width:19px;height:19px}
#dkBar nav i{width:1px;height:26px;margin:0 8px;background:var(--separator)}
#dkActs{justify-self:end}
html.dk #dkBar #dkActs button{border-radius:999px;font-size:13px;color:var(--dkblue)}
html.dk #dkBar #dkActs button:not(.go):not(.sec){width:38px;height:38px;padding:7px;border-radius:10px;justify-content:center}
html.dk #dkBar #dkActs .sec{background:var(--sc-2bg);color:var(--sc-2ink);padding:8px 18px}
html.dk #dkBar #dkActs .go{color:#fff;padding:8px 18px;box-shadow:0 2px 8px rgba(25,118,210,.3)}
html.dk .bottom-nav{background:var(--sc-top)!important;box-shadow:1px 0 0 rgba(15,23,42,.1),2px 0 8px rgba(15,23,42,.04);border:0!important;gap:18px}
html.dk .bottom-nav .nav-item,html.dk .bottom-nav .dk-b{background:var(--sc-hbg);border:1px solid var(--sc-hbd);color:var(--sc-hink)!important;padding:8px 10px!important;font-size:12px!important;font-weight:700;text-transform:uppercase;letter-spacing:.5px}
html.dk .bottom-nav .nav-item *{color:inherit!important;font-size:inherit!important}
html.dk .bottom-nav .nav-item>svg,html.dk .bottom-nav .nav-item>:first-child,html.dk:not(.dk-min) .bottom-nav .dk-b svg{display:none!important}
html.dk.dk-min .bottom-nav .nav-item>:first-child{display:block!important}
html.dk:not(.dk-min) .bottom-nav .nav-item::after{display:block!important;content:""!important;position:static;margin-left:auto;width:6px;height:6px;border:solid var(--dkblue);border-width:0 2px 2px 0;transform:rotate(45deg);background:none;opacity:1}
html.dk .bottom-nav .nav-item.active{background:var(--sc-hbg);color:var(--dkblue)!important;text-transform:none;letter-spacing:0;font-size:13px!important}
html.dk .bottom-nav .nav-item.active svg{filter:none}
html.dk .bottom-nav .nav-item.active.active,html.dk .bottom-nav .nav-item.active.active *{color:var(--dkblue)!important}
html.dk #dkHome{max-width:794px;margin:0 auto;box-sizing:border-box;min-height:1000px;padding:56px 64px;background:var(--sc-paper);box-shadow:0 4px 16px rgba(0,0,0,.12);color:var(--sc-ink)}
html.dk .dk-cards{grid-template-columns:repeat(auto-fill,minmax(116px,1fr))}
html.dk .dk-list{box-shadow:none;background:none;min-height:0;flex:none;border:1px solid var(--separator);border-radius:8px}
</style>`));
const paintDark=()=>document.documentElement.classList.toggle('dk-dark',dark());
new MutationObserver(paintDark).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',paintDark);paintDark();
const tmpl=el('<button type="button" class="sec">Templates</button>');tmpl.onclick=()=>{if(!locked()){leave();openTemplatesLink()}};aNew.before(tmpl);
menus.appendChild(el('<i></i>'));
[['New document','M12 5v14M5 12h14',()=>openNewDocFromFab()],['Home','M4 11l8-7 8 7v9H4z',go('home')],['Recents','M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4l3 2',go('recents')],['Tools','M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',go('tools')],['Toggle sidebar','M4 5h16v14H4zM10 5v14',()=>tg.click()]].forEach(([t,d,fn])=>{const b=el(`<button type="button" class="tb" title="${t}" aria-label="${t}">${icon(d)}</button>`);b.onclick=()=>{if(!locked())fn()};menus.appendChild(b)});
mq.addEventListener('change',()=>{apply();focusable()});apply();focusable();
})();
