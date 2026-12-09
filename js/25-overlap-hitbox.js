
/* ═══ ALLOW OVERLAPPING (hitbox) — per element; Insert-menu switch = default for new items ═══
   OFF: objects (text boxes, absolute images, tables, banners, formulas, fields) and text
   cannot overlap. A move/resize that would collide is blocked live and snapped back on release. */
(function(){
'use strict';
const KEY='sc_allow_overlap_v2'; // new key: resets any earlier saved 'off' so the default is ON
let allow=true;try{allow=localStorage.getItem(KEY)!=='0'}catch(e){}
const OBJ='.tbx,img,table,.latex-block,.sc-banner,.sc-banner-shield,.fw-field,.sc-shape,svg.sc-shape,[data-sc-overlap]';
const allowOf=el=>!(el&&el.dataset&&el.dataset.scOverlap==='0');
const toast=(m,t)=>{try{showToast(m,t||'info')}catch(e){}};
const R=e=>e.getBoundingClientRect();
const hit=(a,b)=>a.left<b.right-1&&a.right>b.left+1&&a.top<b.bottom-1&&a.bottom>b.top+1;
function pageOf(el){return el.closest&&el.closest('.page-content')}
function collides(m){
  if(!m||!m.isConnected)return false;
  const pc=pageOf(m);if(!pc)return false;
  const mOff=!allowOf(m);
  const offs=pc.querySelectorAll('[data-sc-overlap="0"]');
  if(!mOff&&!offs.length)return false;
  const a=R(m);if(!a.width||!a.height)return false;
  for(const o of (mOff?pc.querySelectorAll(OBJ):offs)){
    if(o===m||m.contains(o)||o.contains(m))continue;
    if(allowOf(m)&&allowOf(o))continue;
    const ob=o.parentElement&&o.parentElement.closest('.tbx');if(ob&&ob!==m&&!o.matches('.tbx'))continue;
    const b=R(o);if(b.width&&b.height&&hit(a,b))return true;
  }
  if(!mOff)return false;
  const w=document.createTreeWalker(pc,NodeFilter.SHOW_TEXT,{acceptNode:n=>{
    if(!n.textContent.trim())return NodeFilter.FILTER_REJECT;
    const p=n.parentElement;if(!p||p.closest('.tbx,.latex-block,.latex-inline,.fw-field,.sc-banner,table'))return NodeFilter.FILTER_REJECT;
    return NodeFilter.FILTER_ACCEPT}});
  const rg=document.createRange();let n;
  while((n=w.nextNode())){rg.selectNodeContents(n);for(const r of rg.getClientRects())if(r.width&&r.height&&hit(a,r))return true}
  return false;
}
function place(b){ // find free spot for a freshly inserted absolute box
  if(!collides(b))return;
  const pc=pageOf(b);if(!pc)return;const max=pc.offsetHeight-b.offsetHeight;
  const l0=b.style.left,t0=parseFloat(b.style.top)||0;
  for(let t=t0;t<=max;t+=16){b.style.top=t+'px';if(!collides(b))return}
  for(let l=20;l<pc.offsetWidth-b.offsetWidth;l+=40)for(let t=20;t<=max;t+=24){b.style.left=l+'px';b.style.top=t+'px';if(!collides(b))return}
  b.style.left=l0;b.style.top=t0+'px';toast('No free space on this page for it','error');
}
const abs=()=>[...document.querySelectorAll('.page-content .tbx,.page-content img,.page-content [data-sc-overlap]')].filter(e=>e.classList.contains('tbx')||e.style.position==='absolute');
const snap=el=>({el,c:el.style.cssText});
let snaps=null,live=0,cur=null;
function down(e){
  const t=e.target;
  if(!(t.closest&&t.closest('#tbxOv,.image-resize-handle,.tbx,img,#imgResizeOverlay')))return;
  snaps=abs().map(snap);
  cancelAnimationFrame(live);
  const loop=()=>{snaps&&(snaps.forEach(s=>s.el.classList.toggle('sc-hit-bad',collides(s.el))),live=requestAnimationFrame(loop))};
  live=requestAnimationFrame(loop);
}
function up(){
  if(!snaps)return;cancelAnimationFrame(live);
  const s=snaps;snaps=null;let bad=false;
  setTimeout(()=>{
    s.forEach(o=>{o.el.classList.remove('sc-hit-bad');if(o.el.isConnected&&collides(o.el)){o.el.style.cssText=o.c;bad=true}});
    if(bad)toast('Overlapping is off — move or resize blocked','error');
  },30);
}
['mousedown','touchstart'].forEach(t=>document.addEventListener(t,down,true));
['mouseup','touchend'].forEach(t=>document.addEventListener(t,up,true));

function sync(){document.querySelectorAll('.sc-ov-def').forEach(c=>c.checked=allow)}
/* tag elements inserted right after a modal's Insert click with that modal's overlap choice */
function markNext(on){
  const root=document.getElementById('editorArea')||document.body;const added=new Set();
  const mo=new MutationObserver(ms=>ms.forEach(m=>m.addedNodes.forEach(n=>{if(n.nodeType===1&&n.closest&&n.closest('.page-content')&&!n.classList.contains('sc-hit-bad'))added.add(n)})));
  mo.observe(root,{childList:true,subtree:true});
  setTimeout(()=>{mo.disconnect();[...added].filter(n=>![...added].some(o=>o!==n&&o.contains(n))).forEach(n=>{if(on)delete n.dataset.scOverlap;else n.dataset.scOverlap='0'})},150);
}
function set(v){allow=!!v;try{localStorage.setItem(KEY,allow?'1':'0')}catch(e){}sync();toast(allow?'New items: overlapping allowed':'New items: overlapping off');}
document.addEventListener('change',e=>{if(e.target.classList&&e.target.classList.contains('sc-ov-def'))set(e.target.checked)});
window.SCHit={collides,place,sync,set,markNext,get defaultAllow(){return allow}};

/* toggle row in Insert dropdown */
const ew=document.querySelector('.ew-sec-box');
if(ew&&ew.parentNode){
  const row=document.createElement('label');row.className='sc-ov-row';row.title='Allow overlapping (default for new items)';
  row.innerHTML='<span class="material-symbols-outlined">layers</span><span class="sc-ov-t"><span>Allow overlapping (default for new items)&emsp;&emsp;Allow overlapping (default for new items)&emsp;&emsp;</span></span><span class="toggle-switch"><input type="checkbox" class="sc-ov-def" checked><span class="toggle-slider"></span></span>';
  row.addEventListener('mousedown',e=>e.stopPropagation());
  ew.parentNode.insertBefore(row,ew);
}
sync();

/* New-text-box-on-Enter guard: Enter/Insert inside a text box must never spawn a new one */
const tb=window.SCTextBox;
if(tb&&tb.insert){const _i=tb.insert;tb.insert=function(){if(window.__scKeyAt&&Date.now()-window.__scKeyAt<700)return;return _i.apply(this,arguments)}}
window.addEventListener('keydown',e=>{if(e.key==='Insert'&&e.target.closest&&e.target.closest('.tbx')){e.preventDefault();e.stopImmediatePropagation();window.__scKeyAt=Date.now()}},true);
})();

