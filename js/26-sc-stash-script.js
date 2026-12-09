
/* ═══ STORAGE TRAY ═══ drag an element up onto the toolbar to store it (data intact); drag it back out onto any page. */
(function(){
'use strict';
const toast=(m,t)=>{try{showToast(m,t||'info')}catch(e){}};
const tb=document.querySelector('.toolbar');if(!tb)return;
/* Two-tone icons in the editor's own icon system (data-dwi masks: 28% fill + 1.8 stroke).
   Existing icons are reused (upload_file, smartphone, cloud, cloud_upload, delete, check…); only the missing ones are added here. */
(function(){
  const duo=(fill,line)=>'url("data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="'+fill+'" transform="translate(1.4 1.4)" fill-opacity=".28"/><path d="'+line+'" fill="none" stroke="#000" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>')+'")';
  const DRIVE='M8.5 4h7L21 13.5l-3.5 6h-11L3 13.5z';
  const defs={
    inventory_2:[ 'M5 10h14v9a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19z','M5 10h14v9a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19z M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5V10H4z M10 14h4' ],
    add_to_drive:[ DRIVE, DRIVE+' M8.5 4L15 15.5M9 15.5h12' ],
    move_to_inbox:[ 'M3 13l2.5-6.5h13L21 13v5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18z','M3 13l2.5-6.5h13L21 13v5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18z M3 13h5l1.5 2.5h5L16 13h5' ]
  };
  let css='';
  for(const n in defs){css+='[data-dwi="'+n+'"]{--dwi:'+duo(defs[n][0],defs[n][1])+'}';if(window.DWI)DWI.register(n)}
  const st=document.createElement('style');st.textContent=css;document.head.appendChild(st);
})();
const ic=n=>'<span class="material-symbols-outlined">'+((window.DWI&&DWI.has(n))?n:'widgets')+'</span>';
const pt=e=>e.touches&&e.touches[0]?e.touches[0]:(e.changedTouches&&e.changedTouches[0]?e.changedTouches[0]:e);
/* Persistence: IndexedDB (no 5 MB quota; images are stored twice - html + thumb - so sessionStorage filled up and
   save() silently failed, leaving the last *successful* save to come back after a reload). sessionStorage is now only a
   fallback + one-time migration source. Rows are bucketed per tab so tabs never overwrite each other. */
const SK='sc_stash_v1',TK='sc_stash_tab',DBN='SCStashDB',DBS='items',STALE=14*864e5;
let items=[],mode='closed',dragging=false,uid=1,loaded=false,warned=false,persisted=new Set(),q=Promise.resolve(),dbp=null;
let pord=new Map(),stL=null,stR=null,cloudId=null,cloudLoaded=false,cloudSig='',cloudT=0,cloudQ=Promise.resolve(),cloudBusy=false,cloudNext=0,view='both';
let tabId;try{tabId=sessionStorage.getItem(TK);if(!tabId){tabId=Date.now().toString(36)+Math.random().toString(36).slice(2,8);sessionStorage.setItem(TK,tabId)}}catch(e){tabId='t'+Math.random().toString(36).slice(2,8)}
const clean=it=>({id:it.id,html:it.html,icon:it.icon,label:it.label,thumb:it.thumb,src:'device'});
const rng=()=>IDBKeyRange.bound(tabId+':',tabId+':\uffff');
try{items=JSON.parse(sessionStorage.getItem(SK)||'[]');if(!Array.isArray(items))items=[];uid=items.reduce((m,i)=>Math.max(m,i.id||0),0)+1}catch(e){items=[]}
function db(){
  if(dbp)return dbp;
  dbp=new Promise((res,rej)=>{
    if(!window.indexedDB)return rej(new Error('no idb'));
    const r=indexedDB.open(DBN,1);
    r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(DBS))r.result.createObjectStore(DBS,{keyPath:'k'})};
    r.onsuccess=()=>{r.result.onversionchange=()=>{try{r.result.close()}catch(_){}dbp=null};res(r.result)};
    r.onerror=()=>rej(r.error);r.onblocked=()=>rej(new Error('blocked'));
  });
  dbp.catch(()=>{dbp=null});
  return dbp;
}
function warnFull(){if(warned)return;warned=true;toast('Storage is full — stored items may not survive a reload','warning')}
function fallback(snap){ /* IndexedDB unavailable: sessionStorage, shrinking if needed, and never fail silently */
  try{sessionStorage.setItem(SK,JSON.stringify(snap));return}catch(e){}
  try{sessionStorage.setItem(SK,JSON.stringify(snap.map(i=>Object.assign({},i,{thumb:undefined}))));return}catch(e){}
  warnFull();
}
/* resolves true only when the write really reached IndexedDB */
function save(){
  if(!loaded)return Promise.resolve(false); /* never write before the stored items were read back, or an empty state would clobber them */
  const snap=items.filter(i=>i.src!=='cloud').map(clean),ord=new Map(snap.map((i,k)=>[i.id,k]));
  q=q.then(()=>db()).then(d=>new Promise((res,rej)=>{
    const tx=d.transaction(DBS,'readwrite'),st=tx.objectStore(DBS),now=Date.now();
    persisted.forEach(id=>{if(!ord.has(id))st.delete(tabId+':'+id)});
    snap.forEach(i=>{if(!persisted.has(i.id)||pord.get(i.id)!==ord.get(i.id))st.put(Object.assign({k:tabId+':'+i.id,tab:tabId,t:now,o:ord.get(i.id)},i))});
    tx.oncomplete=()=>{persisted=new Set(ord.keys());pord=ord;res(true)};
    tx.onerror=tx.onabort=()=>rej(tx.error||new Error('tx failed'));
  })).catch(()=>{fallback(snap);return false});
  return q;
}
window.addEventListener('pagehide',()=>{try{if(loaded)save()}catch(_){}});
(function loadStash(){
  db().then(d=>new Promise((res,rej)=>{
    const tx=d.transaction(DBS,'readwrite'),st=tx.objectStore(DBS),now=Date.now();
    let rows=[];
    st.put({k:'meta:'+tabId,tab:tabId,t:now,meta:1}); /* mark this tab as alive */
    const g=st.getAll(rng());g.onsuccess=()=>{rows=g.result||[]};
    const m=st.getAll(IDBKeyRange.bound('meta:','meta:\uffff')); /* drop buckets of tabs not seen for 2 weeks */
    m.onsuccess=()=>{(m.result||[]).forEach(r=>{if(r.tab!==tabId&&now-r.t>STALE){st.delete(IDBKeyRange.bound(r.tab+':',r.tab+':\uffff'));st.delete(r.k)}})};
    tx.oncomplete=()=>res(rows);tx.onerror=tx.onabort=()=>rej(tx.error);
  })).then(rows=>{
    rows.sort((a,b)=>(a.o!=null?a.o:a.id)-(b.o!=null?b.o:b.id));
    persisted=new Set(rows.map(r=>r.id));pord=new Map(rows.map(r=>[r.id,r.o]));
    rows.forEach(r=>{uid=Math.max(uid,r.id+1)});
    if(rows.length){
      const seen=new Set(rows.map(r=>r.html));
      const extra=items.filter(i=>i.src==='cloud'||!seen.has(i.html)).map(i=>Object.assign({},i,{id:uid++})); /* legacy / added while loading */
      items=rows.map(clean).concat(extra);
    }
  }).catch(()=>{}).then(()=>{
    loaded=true;apply();
    /* legacy sessionStorage copy is removed only once the data is safely in IndexedDB */
    save().then(ok=>{if(ok)try{sessionStorage.removeItem(SK)}catch(_){}});
  });
})();

const bar=document.createElement('div');bar.id='scStash';bar.className='toolbar sc-stash';
bar.innerHTML='<button class="tbtn sc-st-col" title="Collapse — back to toolbar">'+ic('chevron_left')+'</button>'+
 '<button type="button" class="sc-st-title" title="Manage stored items">'+ic('inventory_2')+'<span class="sc-st-name">Stored</span><b class="sc-st-n">0</b>'+ic('expand_more')+'</button>'+
 '<div class="sc-st-drop"></div>'+
 '<div class="sc-st-items"></div>';
tb.insertAdjacentElement('afterend',bar);
const itemsEl=bar.querySelector('.sc-st-items'),dropEl=bar.querySelector('.sc-st-drop');
itemsEl.addEventListener('wheel',e=>{if(Math.abs(e.deltaY)>Math.abs(e.deltaX)){itemsEl.scrollLeft+=e.deltaY;e.preventDefault()}},{passive:false});
const ghost=document.createElement('div');ghost.id='scStashGhost';document.body.appendChild(ghost);

const exp=document.createElement('button');exp.className='tbtn sc-st-exp';exp.title='Open storage tray';
exp.innerHTML=ic('inventory_2')+'<b class="sc-st-badge">0</b>';
exp.onclick=()=>{mode='open';apply()};
bar.querySelector('.sc-st-col').onclick=()=>{mode='closed';apply()};

function apply(){
  const total=items.length,vis=shownItems(),n=vis.length;
  if(!total&&!dragging)mode='closed';
  const showBar=dragging||(mode==='open'&&total);
  tb.classList.toggle('sc-tb-hide',!!showBar);
  bar.classList.toggle('show',!!showBar);bar.classList.toggle('drag',dragging);
  bar.querySelector('.sc-st-n').textContent=n;
  bar.querySelector('.sc-st-name').textContent=titleName();
  exp.querySelector('.sc-st-badge').textContent=total;
  if(total&&!exp.isConnected)tb.insertBefore(exp,tb.firstChild);
  if(!total&&exp.isConnected)exp.remove();
  if(dragging)buildDrop();
  itemsEl.innerHTML='';
  vis.forEach(it=>itemsEl.appendChild(chip(it)));
  if(!n&&total){const e=document.createElement('div');e.className='sc-st-empty';e.textContent='Nothing here — tap “'+titleName()+'” to change what is shown';itemsEl.appendChild(e)}
  save();cloudSave();
  try{renderMgr()}catch(e){console.warn('[Stash render]',e)}
  try{stArrows()}catch(e){console.warn('[Stash arrows]',e)}
}
let lastTouchAt=0;
function chip(it){
  const c=document.createElement('div');c.className='sc-chip';c.title='Drag onto a page to move it out · click to place a copy (stays stored)';
  if(it.thumb){const im=document.createElement('img');im.src=it.thumb;im.draggable=false;c.appendChild(im)}
  else c.insertAdjacentHTML('beforeend',ic(it.icon));
  if(isOn()&&eff()==='both')c.insertAdjacentHTML('beforeend','<span class="sc-chip-src" title="'+(it.src==='cloud'?'On the cloud':'On this device')+'">'+ic(it.src==='cloud'?'cloud':'smartphone')+'</span>');
  const l=document.createElement('span');l.textContent=it.label;c.appendChild(l);
  /* a tap on touch screens also fires emulated mouse events — ignore those so one tap can't act twice */
  c.addEventListener('mousedown',e=>{if(Date.now()-lastTouchAt<800)return;chipDrag(e,it)});
  c.addEventListener('touchstart',e=>{lastTouchAt=Date.now();chipDrag(e,it)},{passive:false});
  return c;
}

/* ---- snapshot / label ---- */
function describe(el){
  const host=el.closest('.sc-banner-shield')||el;
  if(host.matches('.tbx')){const t=(host.textContent||'').trim().replace(/\s+/g,' ');return{icon:'text_fields',label:t?t.slice(0,22):'Text box'}}
  if(host.tagName==='IMG')return{icon:'image',label:'Image',thumb:host.src};
  const bt=host.querySelector('.sc-banner-title');
  if(host.matches('.sc-banner,.sc-banner-shield')||host.querySelector('.sc-banner'))return{icon:'view_carousel',label:((bt&&bt.textContent)||'Banner').trim().slice(0,22)||'Banner'};
  return{icon:'widgets',label:(host.tagName||'Item').toLowerCase()};
}
function snapshot(el){
  const host=el.closest('.sc-banner-shield')||el;
  const c=host.cloneNode(true);
  [c,...c.querySelectorAll('*')].forEach(n=>{[...n.classList].forEach(k=>{if(/^sc-hit-bad$|picked|selected|img-active/.test(k))n.classList.remove(k)})});
  return Object.assign({id:uid++,html:c.outerHTML},describe(el));
}

/* ---- drag an element INTO the tray ---- */
let cur=null;
function buildDrop(){
  const two=isOn()&&cloudLoaded,key=two?'2':'1';
  if(dropEl.dataset.k===key)return;dropEl.dataset.k=key;
  dropEl.innerHTML=two
    ?'<div class="sc-dz" data-z="device">'+ic('smartphone')+'<span>Store on device</span></div><div class="sc-dz" data-z="cloud">'+ic('cloud_upload')+'<span>Store on the cloud</span></div>'
    :'<div class="sc-dz" data-z="device">'+ic('move_to_inbox')+'<span>Drop here to store</span></div>';
}
function zoneAt(p){
  if(!bar.classList.contains('show'))return null;
  const R=bar.getBoundingClientRect();
  if(p.clientX<R.left||p.clientX>R.right||p.clientY<R.top||p.clientY>R.bottom)return null;
  const dz=[...dropEl.querySelectorAll('.sc-dz')];
  if(dz.length<2)return dz.length?'device':null;
  const a=dz[0].getBoundingClientRect(),b=dz[1].getBoundingClientRect();
  return p.clientX<(a.right+b.left)/2?'device':'cloud';
}
function hotZone(z){dropEl.querySelectorAll('.sc-dz').forEach(d=>d.classList.toggle('hot',d.dataset.z===z))}
function begin(el,e){
  if(cur||!el)return;
  const p0=pt(e||{clientX:0,clientY:0});
  cur={el,x0:p0.clientX,y0:p0.clientY,moved:false,last:p0};
  document.addEventListener('mousemove',mv,true);document.addEventListener('touchmove',mv,{capture:true,passive:true});
  document.addEventListener('mouseup',up,true);document.addEventListener('touchend',up,true);
}
function mv(e){
  if(!cur)return;const p=pt(e);cur.last=p;
  if(!cur.moved&&Math.hypot(p.clientX-cur.x0,p.clientY-cur.y0)>8){cur.moved=true;dragging=true;
    const d=describe(cur.el);ghost.innerHTML=ic(d.icon)+'<span></span>';ghost.lastChild.textContent=d.label;apply()}
  if(cur.moved){hotZone(zoneAt(p));
    ghost.style.display='flex';ghost.style.left=(p.clientX+14)+'px';ghost.style.top=(p.clientY+14)+'px'}
}
function up(e){
  if(!cur)return;
  document.removeEventListener('mousemove',mv,true);document.removeEventListener('touchmove',mv,true);
  document.removeEventListener('mouseup',up,true);document.removeEventListener('touchend',up,true);
  const c=cur;cur=null;
  const p=pt(e);const hit=c.moved&&zoneAt(p.clientX!==undefined?p:c.last);
  ghost.style.display='none';bar.classList.remove('hot');hotZone(null);
  const wasDrag=dragging;dragging=false;
  if(hit){
    const rec=snapshot(c.el);rec.src=(hit==='cloud'&&isOn()&&cloudLoaded)?'cloud':'device';items.push(rec);
    setTimeout(()=>{ // after the editor's own drag-end handlers have run
      const host=c.el.closest('.sc-banner-shield')||c.el;
      try{S.lockedImgs.delete(host)}catch(_){}
      host.remove();
      try{hideImgPopup()}catch(_){}try{depickImg()}catch(_){}try{checkContent()}catch(_){}
      mode=mode==='open'?'open':'closed';apply();
      toast(rec.src==='cloud'?'Stored on the cloud — drag it from the tray onto any page':'Stored on this device — drag it from the tray onto any page','success');
    },0);
  } else if(wasDrag)apply();
}

/* ---- drag a chip OUT of the tray ---- */
function pageAt(x,y){
  ghost.style.display='none';const el=document.elementFromPoint(x,y);
  return el&&el.closest&&(el.closest('.page-content')||(el.closest('.page')&&el.closest('.page').querySelector('.page-content')));
}
function restore(it,pc,x,y){
  const t=document.createElement('template');t.innerHTML=it.html.trim();
  const root=t.content.firstElementChild;if(!root)return false;
  root.style.visibility='hidden';pc.appendChild(root);
  /* once appended it IS placed: never let a later error leave the item in storage (that made duplicates) */
  try{
  const posEl=[root,...root.querySelectorAll('*')].find(n=>n.style&&n.style.position==='absolute')||root;
  if(posEl.style.position!=='absolute')posEl.style.position='absolute';
  const pr=pc.getBoundingClientRect(),z=(pr.width/pc.offsetWidth)||1;
  const w=posEl.offsetWidth,h=posEl.offsetHeight;
  posEl.style.left=Math.max(0,(x-pr.left)/z-w/2)+'px';posEl.style.top=Math.max(0,(y-pr.top)/z-h/2)+'px';
  root.style.visibility='';
  try{if(root.tagName==='IMG')wireImg(root)}catch(_){}
  try{root.querySelectorAll('img').forEach(i=>{if(i.closest('.sc-banner')===null)wireImg(i)})}catch(_){}
  try{const bn=root.matches('.sc-banner')?root:root.querySelector('.sc-banner');if(bn)wireBanner(bn)}catch(_){}
  try{SCHit.place(posEl)}catch(_){}
  try{checkContent()}catch(_){}
  }catch(_){try{root.style.visibility=''}catch(__){}}
  return true;
}
function viewPage(){
  const w=document.getElementById('editorAreaWrapper');
  const wr=w?w.getBoundingClientRect():{top:0,bottom:innerHeight};
  const vis=el=>{const r=el.getBoundingClientRect();return Math.max(0,Math.min(r.bottom,wr.bottom)-Math.max(r.top,wr.top))};
  const pages=[...document.querySelectorAll('#editorArea .page')];
  if(!pages.length)return null;
  let best=null,bv=-1;
  pages.forEach(pg=>{const v=vis(pg);if(v>bv){bv=v;best=pg}});
  /* prefer the caret's page if it is actually on screen */
  try{const sel=getSelection();const n=sel&&sel.rangeCount&&sel.anchorNode;
    const sp=n&&(n.nodeType===1?n:n.parentElement).closest('#editorArea .page');
    if(sp&&vis(sp)>80)best=sp}catch(_){}
  return best.querySelector('.page-content');
}
function chipDrag(e,it){
  if(e.target.closest('.sc-chip-x'))return;
  if(e.type==='mousedown'&&e.button!==0)return;
  /* never cancel a touchstart: that is what blocked scrolling the tray (touch-action:pan-x lets sideways swipes scroll, vertical ones reach us) */
  if(e.type!=='touchstart')e.preventDefault();const p0=pt(e);let moved=false,last=p0;
  ghost.innerHTML=ic(it.icon)+'<span></span>';ghost.lastChild.textContent=it.label;
  const m=ev=>{const p=pt(ev);last=p;if(!moved&&Math.hypot(p.clientX-p0.clientX,p.clientY-p0.clientY)>6)moved=true;
    if(moved){ghost.style.display='flex';ghost.style.left=(p.clientX+14)+'px';ghost.style.top=(p.clientY+14)+'px';ev.cancelable&&ev.preventDefault()}};
  const cancel=()=>{['mousemove','touchmove'].forEach(t=>document.removeEventListener(t,m,true));['mouseup','touchend','touchcancel'].forEach(t=>document.removeEventListener(t,u,true));ghost.style.display='none'};
  const u=ev=>{
    if(ev.type==='touchcancel'){cancel();return}
    ['mousemove','touchmove'].forEach(t=>document.removeEventListener(t,m,true));['mouseup','touchend','touchcancel'].forEach(t=>document.removeEventListener(t,u,true));
    const p=pt(ev)||last;let pc=null,x=p.clientX,y=p.clientY;
    if(!moved){pc=viewPage();
      if(pc){const r=pc.getBoundingClientRect(),w=document.getElementById('editorAreaWrapper'),wr=w?w.getBoundingClientRect():{top:0,bottom:innerHeight};
        const vt=Math.max(r.top,wr.top),vb=Math.min(r.bottom,wr.bottom);
        x=r.left+r.width*0.35;y=vt+Math.min(160,Math.max(40,(vb-vt)/3))}}
    else pc=pageAt(x,y);
    ghost.style.display='none';
    if(pc&&!it._busy){
      if(moved){ /* DRAG out: moves it — leaves storage */
        it._busy=true;
        if(restore(it,pc,x,y)){items=items.filter(i=>i.id!==it.id);apply()}else it._busy=false;
      }else{ /* CLICK/TAP: places a copy — the stored original stays */
        const k=(it._n=(it._n||0)+1)-1;restore(it,pc,x+(k%6)*22,y+(k%6)*22);
        toast('Copy placed — still in storage','success');
      }
    }
  };
  document.addEventListener('mousemove',m,true);document.addEventListener('touchmove',m,{capture:true,passive:false});
  document.addEventListener('mouseup',u,true);document.addEventListener('touchend',u,true);document.addEventListener('touchcancel',u,true);
}


/* ═══ CLOUD / DEVICE STORAGE ═══
   Signed in with Google: the tray can keep items on this device (IndexedDB, as before) or on the cloud
   (one small JSON file in the user's Drive, shared by every browser they sign in on). */
const CF='sceditor-storage-tray.json';
let cloudFails=0,cloudErr='';
const isOn=()=>{try{return typeof _googleUser!=='undefined'&&!!_googleUser}catch(e){return false}};
try{const v=localStorage.getItem('sc_stash_view');if(v==='device'||v==='cloud'||v==='both')view=v}catch(e){}
function eff(){return isOn()?view:'device'}
function shown(i){const v=eff();return v==='both'||(v==='cloud'?i.src==='cloud':i.src!=='cloud')}
function shownItems(){return items.filter(shown)}
function titleName(){return !isOn()?'Stored':eff()==='cloud'?'Cloud':eff()==='device'?'Device':'Stored'}
function setView(v){view=v;try{localStorage.setItem('sc_stash_view',v)}catch(e){}apply()}
function clearShown(){const n=shownItems().length;items=items.filter(i=>!shown(i));apply();if(n)toast('Storage cleared','success')}
const sigOf=()=>items.filter(i=>i.src==='cloud').map(i=>i.id).join(',');
function thumbOf(html){try{const t=document.createElement('template');t.innerHTML=html;const im=t.content.querySelector('img');return im&&im.getAttribute('src')||undefined}catch(e){}}
function cloudBody(){
  return JSON.stringify({v:1,items:items.filter(i=>i.src==='cloud').map(i=>{const th=!!(i.thumb&&String(i.thumb).slice(0,5)==='data:');
    return{html:i.html,icon:i.icon,label:i.label,thumb:th?'':(i.thumb||''),th:th?1:0}})});
}
function loadCloud(){
  if(!isOn()||cloudLoaded||cloudBusy||Date.now()<cloudNext)return;
  cloudBusy=true;
  (async()=>{
    const r=await driveRequest('files?q='+encodeURIComponent("name='"+CF+"' and trashed=false")+'&fields=files(id,modifiedTime)&orderBy=modifiedTime+desc&pageSize=1');
    const d=await r.json(),f=(d.files||[])[0];let list=[];
    if(f){cloudId=f.id;const txt=await driveGetContent(f.id);try{list=JSON.parse(txt).items||[]}catch(e){list=[]}}
    if(!isOn())return;
    const mem=items.filter(i=>i.src==='cloud');
    const got=list.filter(x=>x&&x.html).map(x=>({id:uid++,html:x.html,icon:x.icon||'widgets',label:x.label||'Item',thumb:x.th?thumbOf(x.html):(x.thumb||undefined),src:'cloud'}));
    items=items.filter(i=>i.src!=='cloud').concat(got,mem);
    cloudSig=got.map(i=>i.id).join(',');cloudLoaded=true;cloudFails=0;cloudErr='';
    try{apply()}catch(e){console.warn('[Stash render]',e)}
  })().catch(e=>{
    cloudErr=String((e&&e.message)||e||'').slice(0,140);
    cloudNext=Date.now()+Math.min(15000*Math.pow(2,cloudFails),300000);
    console.warn('[Stash cloud load]',e);
    if(cloudFails===0)toast('Couldn’t reach your cloud storage'+(cloudErr?' ('+cloudErr+')':'')+' — will retry','warning');
    cloudFails++;
  }).then(()=>{cloudBusy=false;try{renderMgr()}catch(e){console.warn('[Stash render]',e)}});
}
function cloudSave(){
  if(!cloudLoaded||!isOn()||sigOf()===cloudSig)return;
  clearTimeout(cloudT);
  cloudT=setTimeout(()=>{
    const sig=sigOf(),body=cloudBody();
    cloudQ=cloudQ.then(async()=>{
      if(cloudId)await driveUpdateFile(cloudId,body);
      else{const f=await driveCreateFile(CF,body);cloudId=f.id}
      cloudSig=sig;
    }).catch(e=>{console.warn('[Stash cloud save]',e);toast('Couldn’t save to the cloud — will retry','warning');setTimeout(cloudSave,10000)});
  },700);
}
let wasOn=false;
function authTick(){
  const on=isOn();
  if(on===wasOn){if(on&&!cloudLoaded)loadCloud();return}
  wasOn=on;
  if(on)loadCloud();
  else{cloudLoaded=false;cloudId=null;cloudSig='';cloudNext=0;items=items.filter(i=>i.src!=='cloud');try{closeMdl('scStashMdl')}catch(_){}}
  dropEl.dataset.k='';apply();
}
/* authTick() is started at the very END of this module (see bottom): it calls apply() -> renderMgr(), which need consts declared further down */

/* ═══ Scroll arrows on the tray (same look + behaviour as the toolbar's) ═══ */
function stArrows(){
  if(!stL){
    const mk=(cls,icn,dir)=>{const b=document.createElement('button');b.type='button';b.className='ew-tbarrow '+cls;
      b.setAttribute('aria-label',dir<0?'Scroll stored items left':'Scroll stored items right');b.innerHTML=ic(icn);
      b.addEventListener('mousedown',e=>e.preventDefault());
      let hold=0,raf=0,did=false;
      const step=()=>{itemsEl.scrollLeft+=dir*13;raf=requestAnimationFrame(step)};
      const stop=()=>{clearTimeout(hold);hold=0;if(raf){cancelAnimationFrame(raf);raf=0}};
      b.addEventListener('pointerdown',e=>{if(e.button>0)return;did=false;try{b.setPointerCapture(e.pointerId)}catch(err){}hold=setTimeout(()=>{did=true;step()},220)});
      ['pointerup','pointercancel','pointerleave'].forEach(t=>b.addEventListener(t,stop));
      b.addEventListener('click',()=>{if(did){did=false;return}itemsEl.scrollBy({left:dir*Math.round(itemsEl.clientWidth*.6),behavior:'smooth'})});
      document.body.appendChild(b);return b};
    stL=mk('l','chevron_left',-1);stR=mk('r','chevron_right',1);
    itemsEl.addEventListener('scroll',stArrows,{passive:true});
    window.addEventListener('resize',stArrows);
    try{new ResizeObserver(stArrows).observe(itemsEl)}catch(e){}
    setInterval(stArrows,1500);
  }
  const hid=!bar.classList.contains('show')||bar.classList.contains('drag')||itemsEl.offsetParent===null,r=itemsEl.getBoundingClientRect();
  const canL=!hid&&itemsEl.scrollLeft>2,canR=!hid&&itemsEl.scrollLeft+itemsEl.clientWidth<itemsEl.scrollWidth-2;
  [[stL,canL,r.left],[stR,canR,r.right-26]].forEach(([b,on,x])=>{b.style.display=on?'flex':'none';if(on){b.style.left=x+'px';b.style.top=r.top+'px';b.style.height=r.height+'px'}});
}

/* ═══ Manage modal: choose Device / Cloud / Both, delete, rearrange, import images ═══ */
const mdl=document.createElement('div');mdl.className='modal';mdl.id='scStashMdl';
mdl.innerHTML='<div class="mbox scf-box sc-rm-box" data-stage="main"><div class="split-modal-header"><h2 class="mtitle"><span class="material-symbols-outlined" style="font-size:20px;vertical-align:middle;margin-right:8px;color:var(--ui-text)">inventory_2</span>Stored</h2><button type="button" class="mclose" id="scMgClose"><span class="material-symbols-outlined pic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></span></button></div>'+
 '<div class="scf-flow"><section class="scf-stage on" data-stage="main">'+
   '<div class="scf-seg" id="scMgTabs" style="display:none">'+
     '<button type="button" class="scf-seg-btn on" data-t="device">'+ic('smartphone')+'On this device</button>'+
     '<button type="button" class="scf-seg-btn" data-t="cloud">'+ic('cloud')+'Drive</button></div>'+
   '<div class="scf-status" id="scMgNote" style="display:none">Connecting to your Drive…</div>'+
   '<div class="sc-rm-scroll"><div class="rec-grid" id="scMgList"></div></div>'+
 '</section></div>'+
 '<div class="mfooter" id="scMgFootNorm" style="padding:12px 24px;border-top:1px solid var(--ui-divider);margin-top:0"><button type="button" class="mbtn primary" id="scMgImport">'+ic('upload_file')+'Import</button></div>'+
 '<div class="mfooter" id="scMgFootSel" style="display:none;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:12px 24px;border-top:1px solid var(--ui-divider);margin-top:0"><span class="scf-status" id="scMgSelCnt" style="margin:0"></span><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="mbtn sec" id="scMgSelCancel">Cancel</button><button type="button" class="mbtn sec" id="scMgSelMove"></button><button type="button" class="mbtn danger-btn sc-hold-btn" id="scMgSelDel" title="Hold for 3 seconds to delete">'+ic('delete')+'Delete</button></div></div></div>';
document.body.appendChild(mdl);
const fi=document.createElement('input');fi.type='file';fi.accept='image/*';fi.multiple=true;fi.style.display='none';mdl.appendChild(fi);
const listEl=mdl.querySelector('#scMgList'),noteEl=mdl.querySelector('#scMgNote');
let mgTab='device';
const imp=document.createElement('div');imp.className='modal';imp.id='scImpMdl';
imp.innerHTML='<div class="mbox scf-box sc-imp-box" data-stage="source"><div class="split-modal-header"><h2 class="mtitle"><span class="material-symbols-outlined" style="font-size:20px;vertical-align:middle;margin-right:8px;color:var(--ui-text)">upload_file</span>Import</h2><button type="button" class="mclose" id="scImpClose"><span class="material-symbols-outlined pic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></span></button></div>'+
 '<div class="scf-flow">'+
  '<section class="scf-stage on" data-stage="source"><div class="scf-cards">'+
   '<button type="button" class="scf-card" data-src="device">'+ic('upload_file')+'<b>Import from Device</b><small>Choose images from this device.</small></button>'+
   '<button type="button" class="scf-card" data-src="cloud">'+ic('add_to_drive')+'<b>Import from Drive</b><small id="scImpDriveSm">Pick images from your Google Drive.</small></button>'+
  '</div></section>'+
  '<section class="scf-stage" data-stage="dest"><div class="scf-cards">'+
   '<button type="button" class="scf-card" data-dest="device">'+ic('smartphone')+'<b>Store on Device</b><small>Keep them on this browser only.</small></button>'+
   '<button type="button" class="scf-card" data-dest="cloud">'+ic('cloud')+'<b>Store on the Cloud</b><small id="scImpCloudSm">Save them to your Drive so they follow you.</small></button>'+
  '</div><button type="button" class="scf-back" id="scImpBack"><span class="material-symbols-outlined pic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg></span>Back</button></section>'+
 '</div></div>';
document.body.appendChild(imp);
let impSrc='device';
const mdlOpen=()=>mdl.classList.contains('open');
function openMgr(){selMode=false;sel.clear();delArm=false;openMdl('scStashMdl');renderMgr()}
bar.querySelector('.sc-st-title').addEventListener('click',openMgr);
mdl.querySelector('#scMgClose').onclick=()=>closeMdl('scStashMdl');
mdl.addEventListener('mousedown',e=>{if(e.target===mdl)closeMdl('scStashMdl')});
mdl.querySelectorAll('.scf-seg-btn[data-t]').forEach(b=>b.onclick=()=>{mgTab=b.dataset.t;selMode=false;sel.clear();delArm=false;renderMgr()});
function openImp(){
  const on=isOn();
  imp.querySelectorAll('[data-src="cloud"],[data-dest="cloud"]').forEach(b=>b.disabled=!on);
  imp.querySelector('#scImpDriveSm').textContent=on?'Pick images from your Google Drive.':'Sign in with Google to use Drive.';
  imp.querySelector('#scImpCloudSm').textContent=on?'Save them to your Drive so they follow you.':'Sign in with Google to use Drive.';
  SCFlow.go('scImpMdl','source');openMdl('scImpMdl',{stack:true});
}
mdl.querySelector('#scMgImport').onclick=openImp;
imp.querySelector('#scImpClose').onclick=()=>closeMdl('scImpMdl');
imp.addEventListener('mousedown',e=>{if(e.target===imp)closeMdl('scImpMdl')});
imp.querySelector('#scImpBack').onclick=()=>SCFlow.go('scImpMdl','source');
imp.querySelectorAll('[data-src]').forEach(b=>b.onclick=()=>{if(b.disabled)return;impSrc=b.dataset.src;SCFlow.go('scImpMdl','dest')});
imp.querySelectorAll('[data-dest]').forEach(b=>b.onclick=()=>{
  if(b.disabled)return;const dest=b.dataset.dest;
  if(impSrc==='cloud')pickFromDrive(dest);else{fi._dest=dest;fi.click()}
});
function fileToItem(f){return new Promise((res,rej)=>{
  if(!/^image\//.test(f.type))return rej(new Error('not an image'));
  const rd=new FileReader();rd.onerror=()=>rej(rd.error);
  rd.onload=()=>{const im=new Image();im.onerror=()=>rej(new Error('bad image'));
    im.onload=()=>{
      let w=im.naturalWidth||200,h=im.naturalHeight||200,data=rd.result;const MAX=1600;
      if(Math.max(w,h)>MAX&&f.type!=='image/svg+xml'){
        const k=MAX/Math.max(w,h),cv=document.createElement('canvas');cv.width=Math.round(w*k);cv.height=Math.round(h*k);
        cv.getContext('2d').drawImage(im,0,0,cv.width,cv.height);data=cv.toDataURL(f.type==='image/png'?'image/png':'image/jpeg',.9);w=cv.width;
      }
      const dw=Math.max(40,Math.min(320,w));
      res({id:uid++,html:'<img src="'+data+'" style="position:absolute;width:'+dw+'px;height:auto;max-width:100%" draggable="false">',
        icon:'image',label:((f.name||'Image').replace(/\.[^.]+$/,'')||'Image').slice(0,22),thumb:data});
    };im.src=rd.result};
  rd.readAsDataURL(f);
})}
async function importFiles(fs,dest){
  let ok=0;
  for(const f of fs){try{const r=await fileToItem(f);r.src=dest;items.push(r);ok++}catch(e){}}
  mgTab=dest;if(ok&&!shown({src:dest}))setView('both');else apply();
  closeMdl('scImpMdl');
  toast(ok?'Imported '+ok+' image'+(ok>1?'s':'')+(dest==='cloud'?' to Drive':' to this device'):'No images could be imported',ok?'success':'warning');
}
fi.onchange=()=>{const fs=[...fi.files];fi.value='';if(fs.length)importFiles(fs,fi._dest||'device')};
/* From Drive: Google Picker (drive.file scope), then download each pick and store it in the cloud tray */
async function pickFromDrive(dest){
  if(!isOn())return;
  try{
    await _loadPicker();
    const token=await _getToken();
    const view=new google.picker.DocsView(google.picker.ViewId.DOCS_IMAGES).setIncludeFolders(true).setMimeTypes('image/png,image/jpeg,image/gif,image/webp,image/svg+xml');
    new google.picker.PickerBuilder()
      .addView(view)
      .addView(new google.picker.DocsUploadView())
      .enableFeature(google.picker.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(token)
      .setDeveloperKey(GOOGLE_API_KEY)
      .setAppId(GOOGLE_CLIENT_ID.split('-')[0])
      .setOrigin(window.location.protocol+'//'+window.location.host)
      .setCallback(async d=>{
        if(d.action!==google.picker.Action.PICKED)return;
        toast('Importing from Drive…','info');
        const fs=[];
        for(const doc of d.docs){
          try{
            const r=await fetch('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(doc.id)+'?alt=media',{headers:{Authorization:'Bearer '+token}});
            if(!r.ok)throw new Error('HTTP '+r.status);
            const b=await r.blob();
            fs.push(new File([b],doc.name||'Image',{type:b.type&&/^image\//.test(b.type)?b.type:(doc.mimeType||'image/png')}));
          }catch(e){console.warn('[Sugarcane] drive import',e)}
        }
        await importFiles(fs,dest);
      })
      .build().setVisible(true);
  }catch(e){
    console.warn('[Sugarcane] picker',e);
    toast('Could not open the Drive picker','error');
  }
}
let busy=0,pendingRender=false;
function busyInc(){busy++}
function busyDec(){busy=Math.max(0,busy-1);if(!busy&&pendingRender){pendingRender=false;renderMgr()}}
let selMode=false,dragSuppress=false;const sel=new Set();let delArm=false,delT=null;
function exitSel(){selMode=false;sel.clear();delArm=false;clearTimeout(delT);renderMgr()}
function toggleSel(it){if(sel.has(it))sel.delete(it);else sel.add(it);if(!sel.size){exitSel();return}renderMgr()}
const HOLD_IDLE=500,HOLD_ANIM=2500;
/* Hold a card: first 0.5s nothing shows; if still held, 2.5s fill animation, then selection mode starts */
/* Drag a selected card to a new position (reorders the stored list) */
function startDrag(e,card,it){
  const sx=e.clientX,sy=e.clientY,sc=listEl.parentElement;
  let ghost=null,moved=false,lx=sx,ly=sy,tick=null,gw=0,gh=0;
  busyInc();
  try{card.setPointerCapture(e.pointerId)}catch(_){}
  const place=()=>{
    if(!ghost)return;
    ghost.style.left=(lx-gw/2)+'px';ghost.style.top=(ly-gh/2)+'px';
    for(const c of listEl.children){
      if(c===card||!c._it)continue;const b=c.getBoundingClientRect();
      if(lx>b.left&&lx<b.right&&ly>b.top&&ly<b.bottom){listEl.insertBefore(card,lx<b.left+b.width/2?c:c.nextSibling);break}
    }
    const r=sc.getBoundingClientRect();
    if(ly<r.top+28)sc.scrollTop-=10;else if(ly>r.bottom-28)sc.scrollTop+=10;
  };
  const mv=ev=>{
    lx=ev.clientX;ly=ev.clientY;
    if(!moved){
      if(Math.hypot(lx-sx,ly-sy)<8)return;
      moved=true;const b=card.getBoundingClientRect();gw=b.width;gh=b.height;
      ghost=card.cloneNode(true);ghost.classList.add('sc-rm-ghost');ghost.style.width=gw+'px';
      const cs=getComputedStyle(card);
      ghost.style.setProperty('--scf-a',cs.getPropertyValue('--scf-a'));ghost.style.setProperty('--scf-a-soft',cs.getPropertyValue('--scf-a-soft'));
      document.body.appendChild(ghost);card.classList.add('dragging');tick=setInterval(place,40);
    }
    place();
  };
  const up=()=>{
    card.removeEventListener('pointermove',mv);card.removeEventListener('pointerup',up);card.removeEventListener('pointercancel',up);
    clearInterval(tick);
    if(!moved){busyDec();return}
    ghost.remove();card.classList.remove('dragging');busyDec();
    dragSuppress=true;setTimeout(()=>{dragSuppress=false},60);
    const order=[...listEl.children].map(c=>c._it).filter(Boolean);
    const vis=items.filter(i=>mgTab==='cloud'?i.src==='cloud':i.src!=='cloud'),slots=[];
    items.forEach((i,k)=>{if(vis.includes(i))slots.push(k)});
    order.forEach((i,k)=>{items[slots[k]]=i});
    apply();
  };
  card.addEventListener('pointermove',mv);card.addEventListener('pointerup',up);card.addEventListener('pointercancel',up);
}
function bindHold(card,it){
  card._it=it;
  let t1=null,t2=null,sx=0,sy=0,down=false;
  const reset=()=>{if(down){down=false;busyDec()}clearTimeout(t1);clearTimeout(t2);card.classList.remove('holding')};
  card.addEventListener('pointerdown',e=>{
    if((e.button!==undefined&&e.button!==0)||e.target.closest('button'))return;
    if(e.pointerType!=='touch'||(selMode&&sel.has(it)))startDrag(e,card,it);
    if(selMode)return;
    down=true;busyInc();sx=e.clientX;sy=e.clientY;
    t1=setTimeout(()=>{
      if(!down)return;
      card.classList.add('holding');
      t2=setTimeout(()=>{if(!down)return;reset();selMode=true;sel.clear();sel.add(it);renderMgr()},HOLD_ANIM);
    },HOLD_IDLE);
  });
  card.addEventListener('pointermove',e=>{if(down&&Math.hypot(e.clientX-sx,e.clientY-sy)>10)reset()});
  ['pointerup','pointerleave','pointercancel'].forEach(t=>card.addEventListener(t,reset));
  card.addEventListener('contextmenu',e=>e.preventDefault());
  card.addEventListener('click',()=>{if(selMode&&!dragSuppress)toggleSel(it)});
}
function holdAct(b,fn){
  let t1=null,t2=null,down=false;
  const reset=()=>{if(down){down=false;busyDec()}clearTimeout(t1);clearTimeout(t2);b.classList.remove('holding')};
  const start=e=>{
    if(b.disabled||down)return;
    if(e.type==='pointerdown'&&e.button!==undefined&&e.button!==0)return;
    down=true;busyInc();
    t1=setTimeout(()=>{
      if(!down)return;
      b.classList.add('holding');
      t2=setTimeout(()=>{if(!down)return;reset();fn()},HOLD_ANIM);
    },HOLD_IDLE);
  };
  const stop=e=>{
    const early=down&&!b.classList.contains('holding')&&e&&(e.type==='pointerup'||e.type==='keyup');
    reset();if(early)toast('Hold for 3 seconds to delete','info');
  };
  b.addEventListener('pointerdown',e=>{e.stopPropagation();start(e)});
  ['pointerup','pointerleave','pointercancel'].forEach(t=>b.addEventListener(t,stop));
  b.addEventListener('keydown',e=>{if((e.key===' '||e.key==='Enter')&&!e.repeat){e.preventDefault();start(e)}});
  b.addEventListener('keyup',e=>{if(e.key===' '||e.key==='Enter')stop(e)});
  b.addEventListener('contextmenu',e=>e.preventDefault());
  b.onclick=e=>{e.stopPropagation();e.preventDefault()};
}
mdl.querySelector('#scMgSelCancel').onclick=exitSel;
mdl.querySelector('#scMgSelMove').onclick=()=>{
  if(!sel.size)return;const to=mgTab==='cloud'?'device':'cloud',n=sel.size;
  sel.forEach(i=>{i.src=to});selMode=false;sel.clear();delArm=false;apply();
  toast('Moved '+n+' item'+(n>1?'s':'')+(to==='cloud'?' to Drive':' to this device'),'success');
};
holdAct(mdl.querySelector('#scMgSelDel'),()=>{
  if(!sel.size)return;
  const n=sel.size;items=items.filter(i=>!sel.has(i));selMode=false;sel.clear();apply();
  toast('Deleted '+n+' item'+(n>1?'s':''),'success');
});
function renderMgr(){
  if(!mdlOpen())return;
  if(busy>0){pendingRender=true;return}
  const on=isOn();if(!on)mgTab='device';
  mdl.querySelector('#scMgTabs').style.display=on?'flex':'none';
  mdl.querySelectorAll('.scf-seg-btn[data-t]').forEach(b=>b.classList.toggle('on',b.dataset.t===mgTab));
  noteEl.style.display=(on&&!cloudLoaded)?'block':'none';
  mdl.firstElementChild.classList.toggle('sc-rm-sel',selMode);
  mdl.querySelector('#scMgFootNorm').style.display=selMode?'none':'flex';
  mdl.querySelector('#scMgFootSel').style.display=selMode?'flex':'none';
  if(selMode){
    const to=mgTab==='cloud'?'device':'cloud',mv=mdl.querySelector('#scMgSelMove');
    mdl.querySelector('#scMgSelCnt').textContent=sel.size+' selected';
    mv.innerHTML=ic(to==='cloud'?'cloud_upload':'smartphone')+(to==='cloud'?'Move to Drive':'Move to device');
    mv.disabled=to==='cloud'&&(!on||!cloudLoaded);
  }
  listEl.innerHTML='';
  const vis=items.filter(i=>mgTab==='cloud'?i.src==='cloud':i.src!=='cloud');
  if(!vis.length){
    const e=document.createElement('div');e.className='rec-empty';e.style.gridColumn='1/-1';
    const waiting=mgTab==='cloud'&&on&&!cloudLoaded,failed=waiting&&!cloudBusy&&cloudFails>0;
    e.innerHTML=ic(mgTab==='cloud'?'cloud':'inventory_2').replace('class="material-symbols-outlined"','class="material-symbols-outlined" style="font-size:52px;opacity:.45"')+'<div class="rec-empty-title">'+(failed?'Couldn’t reach Drive':waiting?'Connecting to Drive…':'Nothing here yet')+'</div><div class="rec-empty-sub">'+(failed?(cloudErr||'Check your connection and try again.'):waiting?'Your Drive items will appear here.':mgTab==='cloud'?'Move items to Drive, or import images from Drive.':'Drag an item onto the toolbar, or import images.')+'</div>';
    if(failed){const rb=document.createElement('button');rb.type='button';rb.className='scf-btn pri';rb.style.marginTop='12px';rb.textContent='Retry';rb.onclick=()=>{cloudNext=0;cloudFails=0;loadCloud();renderMgr()};e.appendChild(rb)}
    listEl.appendChild(e);return;
  }
  vis.forEach(it=>{
    const cloud=it.src==='cloud',card=document.createElement('div');card.className='rec-grid-card sc-rm-card'+(selMode&&sel.has(it)?' sel':'');card.title=it.label;
    const cover=document.createElement('div');cover.className='rec-grid-card-cover';
    if(it.thumb){const im=document.createElement('img');im.src=it.thumb;im.draggable=false;im.alt='';cover.appendChild(im)}
    else cover.innerHTML=ic(it.icon||'draw');
    if(cloud){const b=document.createElement('div');b.className='rec-grid-live-cloud';b.title='On Drive';b.innerHTML=ic('cloud');cover.appendChild(b)}
    if(selMode){const ck=document.createElement('div');ck.className='sc-rm-chk';ck.innerHTML=ic('check');cover.appendChild(ck)}
    card.appendChild(cover);
    const bot=document.createElement('div');bot.className='rec-grid-card-bottom';
    const info=document.createElement('div');info.style.cssText='flex:1;min-width:0';
    const nm=document.createElement('div');nm.className='rec-grid-card-name';nm.textContent=it.label;
    const mt=document.createElement('div');mt.className='rec-grid-card-meta';mt.textContent=cloud?'Drive':'On this device';mt.style.padding='0';
    info.appendChild(nm);info.appendChild(mt);bot.appendChild(info);
    const btn=(icn,title,cls,fn)=>{const b=document.createElement('button');b.type='button';b.className='rec-grid-card-dots '+cls;b.title=title;b.innerHTML=ic(icn);b.onclick=e=>{e.stopPropagation();fn()};return b};
    const cf=document.createElement('div');cf.className='rec-del-confirm grid-confirm';
    cf.addEventListener('pointerdown',e=>e.stopPropagation());
    const yes=document.createElement('button');yes.type='button';yes.className='rec-del-yes';yes.textContent='Delete';yes.onclick=e=>{e.stopPropagation();items=items.filter(i=>i!==it);apply();toast('Deleted','success')};
    const no=document.createElement('button');no.type='button';no.className='rec-del-no';no.textContent='Keep';no.onclick=e=>{e.stopPropagation();cf.classList.remove('open')};
    cf.appendChild(yes);cf.appendChild(no);
    bot.appendChild(btn('delete','Delete','sc-rm-del',()=>cf.classList.add('open')));
    card.appendChild(bot);card.appendChild(cf);bindHold(card,it);listEl.appendChild(card);
  });
}

/* hook the editor's drag starters (images + banners go through startImgDrag; text boxes call SCStash.begin) */
const _sid=window.startImgDrag;
if(typeof _sid==='function')window.startImgDrag=function(e,img){try{if(!S.lockedImgs.has(img))begin(img,e)}catch(_){}return _sid.apply(this,arguments)};

/* ═══ RADIAL STORAGE MENU (desktop right-click → Storage) ═══
   ≤12 items: one ring around the cross. More: 4 quadrants. Push the cursor toward a corner to preview 5 of its items,
   keep going to fan out all of them (scroll to page if there are more than 25). Click = place a copy, drag = move it out. */
let rad=null;
const SEC_NAMES=['Top left','Top right','Bottom right','Bottom left'];
function closeRad(){
  if(!rad)return;
  document.removeEventListener('keydown',rad.key,true);window.removeEventListener('resize',closeRad);
  rad.el.remove();rad=null;
}
function openRad(x,y){
  const L=shownItems();if(!L.length)return;closeRad();
  const W=innerWidth,H=innerHeight,cx=Math.min(Math.max(x,70),W-70),cy=Math.min(Math.max(y,70),H-70);
  const N=L.length,ring=N<=12,S=ring?1:4,per=Math.ceil(N/S),PAGE=25;
  const groups=[];for(let k=0;k<S;k++)groups.push(L.slice(k*per,(k+1)*per));
  const el=document.createElement('div');el.id='scRad';
  const lyr=document.createElement('div');el.appendChild(lyr);
  const xb=document.createElement('button');xb.className='sc-rad-x';xb.title='Close';xb.innerHTML=ic('close');
  xb.style.left=cx+'px';xb.style.top=cy+'px';el.appendChild(xb);
  const lbl=document.createElement('div');lbl.className='sc-rad-lbl';lbl.style.left=cx+'px';lbl.style.top=(cy+36)+'px';el.appendChild(lbl);
  const st={sec:-1,lvl:0,page:{}};
  rad={el,st,key:e=>{if(e.key==='Escape'){e.stopPropagation();closeRad()}}};
  const secAng=k=>-Math.PI+(2*Math.PI/S)*(k+.5);
  const sectorAt=(dx,dy)=>Math.floor(((Math.atan2(dy,dx)+Math.PI)/(2*Math.PI))*S)%S;
  const defLabel=()=>{
    if(ring)return 'Storage · '+N+' items';
    if(st.sec<0)return 'Move toward a corner · '+N+' items';
    const g=groups[st.sec],pages=Math.ceil(g.length/PAGE);
    return SEC_NAMES[st.sec]+' · '+g.length+' items'+(st.lvl===2&&pages>1?' · scroll for page '+((st.page[st.sec]||0)+1)+'/'+pages:'');
  };
  const setLbl=t=>{lbl.textContent=t||defLabel()};
  function face(t,it){
    if(it.thumb){const im=document.createElement('img');im.src=it.thumb;im.draggable=false;t.appendChild(im)}
    else t.insertAdjacentHTML('beforeend',ic(it.icon));
  }
  function tile(it,px,py,cls){
    const t=document.createElement('div');t.className='sc-rad-it pop '+(cls||'');t.style.left=px+'px';t.style.top=py+'px';
    face(t,it);t.dataset.label=it.label;
    t.addEventListener('mousedown',e=>{
      if(e.button!==0)return;e.stopPropagation();
      el.style.visibility='hidden';el.style.pointerEvents='none'; /* so the page underneath receives the drop */
      chipDrag(e,it);
      document.addEventListener('mouseup',()=>setTimeout(closeRad,0),{capture:true,once:true});
    });
    return t;
  }
  function badge(g,k,dim){
    const px=cx+74*Math.cos(secAng(k)),py=cy+74*Math.sin(secAng(k));
    const t=document.createElement('div');t.className='sc-rad-it stack'+(dim?' dim':'');t.style.left=px+'px';t.style.top=py+'px';
    face(t,g[0]);const b=document.createElement('b');b.textContent=g.length;t.appendChild(b);return t;
  }
  function draw(){
    lyr.innerHTML='';
    if(ring){
      const r=Math.max(84,N*52/(2*Math.PI));
      L.forEach((it,i)=>{const a=-Math.PI/2+2*Math.PI*i/N;lyr.appendChild(tile(it,cx+r*Math.cos(a),cy+r*Math.sin(a)))});
    }else{
      const {sec,lvl}=st;
      groups.forEach((g,k)=>{if(g.length&&!(k===sec&&lvl>0))lyr.appendChild(badge(g,k,sec>=0&&lvl>0))});
      if(sec>=0&&lvl===1){
        const g=groups[sec],pv=g.slice(0,5),c=secAng(sec),span=1.45;
        pv.forEach((it,j)=>{const a=c+span*((j+.5)/pv.length-.5);lyr.appendChild(tile(it,cx+130*Math.cos(a),cy+130*Math.sin(a),'sm'))});
      }
      if(sec>=0&&lvl===2){
        const g=groups[sec],page=st.page[sec]||0,sl=g.slice(page*PAGE,(page+1)*PAGE),c=secAng(sec),span=1.5,pos=[];
        let i=0,ri=0;
        while(i<sl.length){
          const r=100+ri*54,cap=Math.max(1,Math.floor(r*span/54)),m=Math.min(cap,sl.length-i);
          for(let j=0;j<m;j++){const a=c+span*((j+.5)/m-.5);pos.push([sl[i+j],cx+r*Math.cos(a),cy+r*Math.sin(a)])}
          i+=m;ri++;
        }
        let sx=0,sy=0;const xs=pos.map(q=>q[1]),ys=pos.map(q=>q[2]);
        const x0=Math.min(...xs)-26,x1=Math.max(...xs)+26,y0=Math.min(...ys)-26,y1=Math.max(...ys)+26;
        if(x0<8)sx=8-x0;else if(x1>W-8)sx=W-8-x1;
        if(y0<8)sy=8-y0;else if(y1>H-8)sy=H-8-y1;
        pos.forEach(q=>lyr.appendChild(tile(q[0],q[1]+sx,q[2]+sy)));
      }
    }
    setLbl();
  }
  el.addEventListener('mousemove',e=>{
    if(ring)return;
    const dx=e.clientX-cx,dy=e.clientY-cy,d=Math.hypot(dx,dy);
    let nsec,nl;
    if(st.lvl===2&&d>=84){nsec=st.sec;nl=2}
    else if(d<30){nsec=-1;nl=0}
    else{nsec=sectorAt(dx,dy);nl=d>=118?2:1}
    if(nsec!==st.sec||nl!==st.lvl){st.sec=nsec;st.lvl=nl;draw()}
  });
  el.addEventListener('mouseover',e=>{const t=e.target.closest&&e.target.closest('.sc-rad-it:not(.stack)');setLbl(t?t.dataset.label:'')});
  el.addEventListener('wheel',e=>{
    if(ring||st.lvl!==2)return;e.preventDefault();
    const pages=Math.ceil(groups[st.sec].length/PAGE);if(pages<2)return;
    st.page[st.sec]=((st.page[st.sec]||0)+(e.deltaY>0?1:-1)+pages)%pages;draw();
  },{passive:false});
  el.addEventListener('mousedown',e=>{if(e.target===el||e.target===lyr)closeRad()});
  xb.addEventListener('click',closeRad);
  el.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation()});
  document.body.appendChild(el);draw();
  document.addEventListener('keydown',rad.key,true);window.addEventListener('resize',closeRad);
}

/* "Storage" entry in the desktop right-click menu, right under Paste — only when something is stored */
(function(){
  const paste=document.getElementById('wcmPaste');if(!paste)return;
  const it=document.createElement('div');it.className='wcm-item';it.id='wcmStorage';it.style.display='none';
  it.innerHTML='<span class="wcm-label">'+ic('inventory_2')+'Storage</span><span class="sc-wcm-n">0</span>';
  paste.insertAdjacentElement('afterend',it);
  it.addEventListener('click',e=>{e.stopPropagation();const x=e.clientX,y=e.clientY;try{closeWinMenu()}catch(_){}openRad(x,y)});
  const _sw=window.showWinMenu;
  if(typeof _sw==='function')window.showWinMenu=function(){
    const show=items.length>0&&innerWidth>768;
    it.style.display=show?'':'none';it.querySelector('.sc-wcm-n').textContent=items.length;
    return _sw.apply(this,arguments);
  };
})();
window.SCStash={begin,get items(){return items},add(rec){const r=clean(Object.assign({id:uid++,icon:'image',label:'Image'},rec));items.push(r);mode='open';apply();return r.id},openRadial:openRad,closeRadial:closeRad};
apply();
setInterval(authTick,1000);authTick();
})();
