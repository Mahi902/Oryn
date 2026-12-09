
/* ── Modular Sidebar: hold Collapse for 3 s → edit mode (move / hide / float / open upward) ── */
(function(){
'use strict';
const LS='sc_sb_layout_v1';
const NAMES={}, byKey={}; let secs=[];
const sb=document.getElementById('sidebar'); if(!sb) return;
const cbtn=sb.querySelector(':scope > .collapse-btn'); if(!cbtn) return;
const css=document.createElement('style'); css.textContent=`
.sb-edit-bar{display:none}
body.sb-editing .sb-edit-bar{display:flex;align-items:center;gap:5px;padding:4px 6px;margin-bottom:8px;border:1px dashed var(--ui-edge-hover);border-radius:10px;background:var(--ui-chip);user-select:none;-webkit-user-select:none}
.sb-edit-bar button{width:26px;height:26px;border-radius:50%;border:none;background:var(--ui-card);color:var(--ui-link);display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0;flex:none}
.sb-edit-bar .material-symbols-outlined{font-size:17px}
.sb-eb-h{cursor:grab!important;touch-action:none}
.sb-eb-n{flex:1;min-width:0;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--ui-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
body.sb-editing .sb-section>*:not(.sb-edit-bar){pointer-events:none}
.sb-section{position:relative}
body:not(.sb-editing) .sb-hidden{display:none!important}
body.sb-editing .sb-hidden{opacity:.4;filter:grayscale(1)}
.sb-section.sb-up{display:flex;flex-direction:column}
.sb-section.sb-up>.aw-header{order:99;margin-bottom:0!important;margin-top:6px}
.sb-section.sb-up>.sb-edit-bar{order:-1}
.sb-section.sb-up .aw-chevron{transform:rotate(180deg)}
.sb-section.sb-up .aw-chevron.open{transform:rotate(0deg)}
.sidebar.sb-fw{position:fixed;z-index:7400;width:258px;min-width:258px;max-height:78vh;padding:12px;border:1px solid var(--ui-line);border-radius:14px;box-shadow:var(--ui-shadow-lg);transform:none;overflow-y:auto;transition:none;flex-shrink:0}
.sb-fw .sb-section{margin-bottom:0}
.sidebar.sb-fw.sb-lift{z-index:9100;box-shadow:0 14px 40px rgba(0,0,0,.35)}
.sb-ph{border:2px dashed var(--ui-link);border-radius:12px;margin-bottom:18px;background:var(--ui-chip);opacity:.7}
.sidebar.sb-drop{outline:2px dashed var(--ui-link);outline-offset:-4px}
.sb-right-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:8px 0 0;padding-top:8px;border-top:1px solid var(--ui-divider);flex-basis:100%}
.sb-right-row.sb-top-row{border-top:none;padding-top:0}
#sbEditHint{flex-wrap:wrap}
/* collapse button on top */
body.sb-cbtn-top #sidebar{display:flex;flex-direction:column}
body.sb-cbtn-top #sidebar>*{flex-shrink:0}
body.sb-cbtn-top #sidebar>.collapse-btn{order:-1;margin:0 0 14px}
body.sb-cbtn-top #sidebar>#sbEditHint{order:-2}
/* sidebar on the right */
body.sb-right .main-content{flex-direction:row-reverse}
body.sb-right .sidebar:not(.sb-fw){box-shadow:-1px 0 0 var(--ui-line),-4px 0 16px hsl(calc(var(--sc-h,210) + 12.2) calc(47.4% * var(--sc-s,1)) calc(11.2% + var(--sc-l,0%) * 0) / 0.1)}
body.sb-right .sidebar.collapsed:not(.sb-fw){transform:translateX(255px)}
body.sb-right .expand-btn{left:auto;right:10px}
body.sb-right #expandBtn .material-symbols-outlined,body.sb-right:not(.sb-editing) .collapse-btn .material-symbols-outlined{transform:scaleX(-1)}
body.sb-right .page-indicator{right:calc(255px + 20px)}
body.sb-right:has(#sidebar.collapsed) .page-indicator{right:20px}
.collapse-btn{position:relative;overflow:hidden;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;touch-action:none}
.collapse-btn.sb-holding::after{content:"";position:absolute;left:0;top:0;bottom:0;width:0;pointer-events:none;background:hsl(calc(var(--sc-h,210) + -0.2) calc(78.7% * var(--sc-s,1)) calc(46.1% + var(--sc-l,0%) * 1) / .25);animation:sbHold 2.5s linear forwards}
@keyframes sbHold{to{width:100%}}
#sbEditHint{display:flex;align-items:center;gap:8px;margin-bottom:12px;padding:8px 10px;border-radius:10px;background:var(--ui-chip);color:var(--ui-muted);font-size:11.5px;line-height:1.35}
#sbEditHint button{flex:none;border:none;border-radius:999px;padding:5px 10px;background:var(--ui-card);color:var(--ui-link);font:inherit;font-weight:600;cursor:pointer}
`; document.head.appendChild(css);

let hidden=new Set(), up=new Set(), floats={}, editing=false, right=false, ctop=false;
try{ const j=JSON.parse(localStorage.getItem(LS)||'{}'); hidden=new Set(j.hidden||[]); up=new Set(j.up||[]); floats=j.float||{}; right=!!j.right; ctop=!!j.ctop; var order=j.order||[]; }catch(e){ var order=[]; }
const keyOf=s=>s.dataset.sbKey;
function save(){
  const ord=[...sb.querySelectorAll(':scope > .sb-section')].map(keyOf);
  const fl={}; document.querySelectorAll('.sb-fw').forEach(w=>{ const s=w.querySelector('.sb-section'); if(s) fl[keyOf(s)]={x:parseFloat(w.style.left)||0,y:parseFloat(w.style.top)||0}; });
  floats=fl;
  try{ localStorage.setItem(LS,JSON.stringify({order:ord,hidden:[...hidden],up:[...up],float:fl,right:right,ctop:ctop})); }catch(e){}
}
function paint(sec){
  const k=keyOf(sec), host=sec.closest('.sb-fw');
  sec.classList.remove('sb-hidden'); if(host) host.classList.remove('sb-hidden');
  (host||sec).classList.toggle('sb-hidden',hidden.has(k));
  sec.classList.toggle('sb-up',up.has(k));
  const v=sec.querySelector('.sb-eb-v'), u=sec.querySelector('.sb-eb-u');
  v.title=hidden.has(k)?'Hidden — tap to show':'Visible — tap to hide'; v.firstChild.textContent=hidden.has(k)?'visibility_off':'visibility';
  u.title=up.has(k)?'Opens upward — tap to open downward':'Opens downward — tap to open upward'; u.firstChild.textContent=up.has(k)?'vertical_align_top':'vertical_align_bottom';
}
function mkWrap(k,x,y){ const w=document.createElement('div'); w.className='sidebar sb-fw'; w.dataset.sbKey=k; w.style.left=x+'px'; w.style.top=y+'px'; document.body.appendChild(w); return w; }
function clampW(w){ const r=w.getBoundingClientRect(); w.style.left=Math.max(4,Math.min(innerWidth-Math.min(r.width,innerWidth)-4,r.left))+'px'; w.style.top=Math.max(4,Math.min(innerHeight-60,r.top))+'px'; }
const slug=t=>t.toLowerCase().replace(/[^a-z0-9]+/g,'');
function register(sec, late){
  if(sec.dataset.sbKey) return;
  const lab=sec.querySelector('.aw-header-label,.sb-title'), name=(lab&&lab.textContent.trim())||'Section';
  const base=slug(name)||'section'; let k=base, n=2; while(byKey[k]) k=base+(n++);
  sec.dataset.sbKey=k; NAMES[k]=name; byKey[k]=sec; secs.push(sec);
  const bar=document.createElement('div'); bar.className='sb-edit-bar';
  bar.innerHTML='<button class="sb-eb-h" title="Drag to move"><span class="material-symbols-outlined">drag_indicator</span></button><span class="sb-eb-n"></span><button class="sb-eb-v"><span class="material-symbols-outlined">visibility</span></button><button class="sb-eb-u"><span class="material-symbols-outlined">vertical_align_bottom</span></button>';
  bar.querySelector('.sb-eb-n').textContent=name; sec.insertBefore(bar,sec.firstChild);
  if(late&&floats[k]){ const w=mkWrap(k,floats[k].x,floats[k].y); w.appendChild(sec); clampW(w); }
  paint(sec);
}
sb.querySelectorAll(':scope > .sb-section').forEach(el=>register(el,false));
/* restore saved layout */
order.forEach(k=>{ if(byKey[k]&&!floats[k]) sb.insertBefore(byKey[k],cbtn); });
Object.keys(floats).forEach(k=>{ if(byKey[k]){ const w=mkWrap(k,floats[k].x,floats[k].y); w.appendChild(byKey[k]); clampW(w); } });
try{ new MutationObserver(ms=>ms.forEach(m=>m.addedNodes.forEach(n=>{ if(n.nodeType===1&&n.classList.contains('sb-section')) register(n,true); }))).observe(sb,{childList:true}); }catch(e){}
window.addEventListener('resize',()=>document.querySelectorAll('.sb-fw').forEach(clampW));

/* hold Collapse 3 s (0.5 s check + 2.5 s fill) → edit mode; while editing it becomes "Done" */
const cOrig=cbtn.innerHTML; let ht=0, held=false;
const hint=document.createElement('div'); hint.id='sbEditHint';
hint.innerHTML='<span>Edit mode: drag <b>⠿</b> to move a section, or pull it out into the editor. Eye hides it, arrow sets which way it opens.</span><button type="button" class="sb-reset">Reset</button><div class="sb-toggle-row sb-right-row sb-row-r"><span class="sb-toggle-label" style="font-weight:600;font-size:12px;color:var(--ui-text)">Sidebar on the right</span><label class="toggle-switch"><input type="checkbox" aria-label="Sidebar on the right"/><span class="toggle-slider"></span></label></div><div class="sb-toggle-row sb-right-row sb-top-row"><span class="sb-toggle-label" style="font-weight:600;font-size:12px;color:var(--ui-text)">Collapse button on the top</span><label class="toggle-switch"><input type="checkbox" aria-label="Collapse button on the top"/><span class="toggle-slider"></span></label></div>';
const sw=hint.querySelector('.sb-row-r input');
function applyRight(){ document.body.classList.toggle('sb-right',right); sw.checked=right; }
sw.onchange=()=>{ right=sw.checked; applyRight(); save(); };
applyRight();
const sw2=hint.querySelector('.sb-top-row input');
function applyTop(){ document.body.classList.toggle('sb-cbtn-top',ctop); sw2.checked=ctop; }
sw2.onchange=()=>{ ctop=sw2.checked; applyTop(); save(); };
applyTop();
hint.querySelector('.sb-reset').onclick=()=>{ hidden.clear(); up.clear(); right=false; applyRight(); ctop=false; applyTop(); document.querySelectorAll('.sb-fw').forEach(w=>{ const s=w.querySelector('.sb-section'); if(s){ sb.insertBefore(s,cbtn); } w.remove(); }); secs.forEach(s=>{ if(s.parentNode===sb||!s.closest('.sb-fw')) sb.insertBefore(s,cbtn); }); secs.forEach(paint); save(); };
function enter(){ if(editing) return; editing=true; document.body.classList.add('sb-editing'); sb.insertBefore(hint,sb.firstChild); cbtn.innerHTML='<span class="material-symbols-outlined">check</span>Done'; if(navigator.vibrate){ try{ navigator.vibrate(30); }catch(e){} } }
function exit(){ if(!editing) return; editing=false; document.body.classList.remove('sb-editing'); hint.remove(); cbtn.innerHTML=cOrig; save(); }
let hx=0, hy=0;
let hd=0; /* 0.5 s tap-vs-hold check before the fill animation starts */
const hStop=()=>{ clearTimeout(ht); clearTimeout(hd); ht=0; hd=0; cbtn.classList.remove('sb-holding'); };
cbtn.addEventListener('pointerdown',e=>{ held=false; if(editing||e.button>0) return; hx=e.clientX; hy=e.clientY; hStop(); hd=setTimeout(()=>{ hd=0; void cbtn.offsetWidth; cbtn.classList.add('sb-holding'); },500); ht=setTimeout(()=>{ ht=0; held=true; cbtn.classList.remove('sb-holding'); enter(); },3000); });
cbtn.addEventListener('pointermove',e=>{ if(ht&&Math.hypot(e.clientX-hx,e.clientY-hy)>14) hStop(); });
['pointerup','pointercancel'].forEach(t=>cbtn.addEventListener(t,hStop));
cbtn.addEventListener('pointerleave',e=>{ if(e.pointerType==='mouse') hStop(); });
cbtn.addEventListener('click',e=>{ if(held){ held=false; e.stopImmediatePropagation(); e.preventDefault(); return; } if(editing){ e.stopImmediatePropagation(); e.preventDefault(); exit(); } },true);
cbtn.addEventListener('contextmenu',e=>{ if(editing||ht) e.preventDefault(); });
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&editing) exit(); });

/* hide / open-direction */
document.addEventListener('click',e=>{
  if(!editing||!e.target.closest) return;
  const v=e.target.closest('.sb-eb-v'), u=e.target.closest('.sb-eb-u'); if(!v&&!u) return;
  const sec=(v||u).closest('.sb-section'), k=keyOf(sec);
  if(v){ hidden.has(k)?hidden.delete(k):hidden.add(k); } else { up.has(k)?up.delete(k):up.add(k); }
  paint(sec); save();
});

/* drag: reorder inside the sidebar, or pull out into the editor */
let drag=null;
function mkPh(h){ const p=document.createElement('div'); p.className='sb-ph'; p.style.height=h+'px'; return p; }
document.addEventListener('pointerdown',e=>{
  const h=editing&&e.target.closest&&e.target.closest('.sb-eb-h'); if(!h||e.button>0) return;
  const sec=h.closest('.sb-section'); e.preventDefault();
  const host=sec.closest('.sb-fw')||sec, r=host.getBoundingClientRect(), hh=sec.offsetHeight;
  let w=sec.closest('.sb-fw'), ph=null, left=r.left, top=r.top;
  if(!w){ ph=mkPh(hh); sb.insertBefore(ph,sec); left=r.left-13; top=r.top-13; w=mkWrap(keyOf(sec),left,top); w.appendChild(sec); }
  w.classList.add('sb-lift');
  drag={w,sec,ph,hh,dx:e.clientX-left,dy:e.clientY-top,over:!!ph};
  try{ h.setPointerCapture(e.pointerId); }catch(_){}
});
document.addEventListener('pointermove',e=>{
  if(!drag) return; e.preventDefault();
  const {w,sec}=drag; w.style.left=(e.clientX-drag.dx)+'px'; w.style.top=(e.clientY-drag.dy)+'px';
  const sr=sb.getBoundingClientRect(), over=!sb.classList.contains('collapsed')&&e.clientX>=sr.left&&e.clientX<=sr.right&&e.clientY>=sr.top&&e.clientY<=sr.bottom;
  drag.over=over; sb.classList.toggle('sb-drop',over);
  if(over){
    if(!drag.ph) drag.ph=mkPh(drag.hh);
    let before=cbtn;
    for(const it of sb.querySelectorAll(':scope > .sb-section')){ if(it===sec) continue; const rr=it.getBoundingClientRect(); if(!rr.height) continue; if(e.clientY<rr.top+rr.height/2){ before=it; break; } }
    if(drag.ph.parentNode!==sb||drag.ph.nextSibling!==before) sb.insertBefore(drag.ph,before);
    if(e.clientY<sr.top+40) sb.scrollTop-=10; else if(e.clientY>sr.bottom-40) sb.scrollTop+=10;
  } else if(drag.ph){ drag.ph.remove(); drag.ph=null; }
},{passive:false});
function drop(){
  if(!drag) return; const {w,sec,ph,over}=drag; drag=null; sb.classList.remove('sb-drop');
  if(over&&ph){ sb.insertBefore(sec,ph); ph.remove(); w.remove(); }
  else { w.classList.remove('sb-lift'); clampW(w); if(ph) ph.remove(); }
  paint(sec); save();
}
document.addEventListener('pointerup',drop); document.addEventListener('pointercancel',drop);
})();
