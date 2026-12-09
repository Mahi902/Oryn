
(function(){
const NS='http://www.w3.org/2000/svg';
let sel=null, ov=null, panel=null, pop=null, raf=0;
const $=(s,r)=> (r||document).querySelector(s);
const hexA=(h,a)=>{h=(h||'#ffffff').replace('#','');if(h.length===3)h=h.split('').map(c=>c+c).join('');const n=parseInt(h,16);return `rgba(${n>>16&255},${n>>8&255},${n&255},${a})`};
const toast=(m,t)=>{try{showToast(m,t||'info')}catch(e){}};
const isLocked=b=>b&&b.dataset.locked==='1';
const rotOf=b=>parseFloat(b.dataset.rot)||0;
const scaleOf=b=>{const pc=b.parentElement;if(!pc)return 1;const w=pc.offsetWidth;return w?pc.getBoundingClientRect().width/w:1};

function svg(inner){return `<svg viewBox="0 0 24 24">${inner}</svg>`}
function buildOverlay(){
  ov=document.createElement('div');ov.id='tbxOv';
  ['nw','n','ne','e','se','s','sw','w'].forEach(d=>{
    const h=document.createElement('div');h.className='h';h.dataset.d=d;
    const x=d.includes('w')?'0%':d.includes('e')?'100%':'50%', y=d.includes('n')?'0%':d.includes('s')?'100%':'50%';
    h.style.left=x;h.style.top=y;h.style.cursor=(d==='n'||d==='s')?'ns-resize':(d==='e'||d==='w')?'ew-resize':(d==='nw'||d==='se')?'nwse-resize':'nesw-resize';
    h.addEventListener('mousedown',e=>startResize(e,d));h.addEventListener('touchstart',e=>startResize(e,d),{passive:false});
    ov.appendChild(h);
  });
  ov.insertAdjacentHTML('beforeend',
   `<div class="rot" title="Rotate (Shift = snap 15°)">${svg('<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4"/>')}</div>
    <div class="mv" title="Drag to move">${svg('<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>')}</div>
    <div class="lk" style="display:none" title="Locked">${svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>')}</div>`);
  $('.rot',ov).addEventListener('mousedown',startRotate);$('.rot',ov).addEventListener('touchstart',startRotate,{passive:false});
  $('.mv',ov).addEventListener('mousedown',e=>startDrag(e));$('.mv',ov).addEventListener('touchstart',e=>startDrag(e),{passive:false});
  document.body.appendChild(ov);
}
function place(){
  if(!sel||!sel.isConnected){hide();return}
  const r=sel.getBoundingClientRect(), z=scaleOf(sel), w=sel.offsetWidth*z, h=sel.offsetHeight*z;
  const cx=r.left+r.width/2, cy=r.top+r.height/2;
  const wr=document.getElementById('editorAreaWrapper'),wb=wr&&wr.getBoundingClientRect();
  const cxx=r.left+r.width/2,cyy=r.top+r.height/2;
  if((panel&&panel.classList.contains('open'))||document.querySelector('.modal.open:not(#tbxMdl)')||(wb&&(cxx<wb.left||cxx>wb.right||cyy<wb.top||cyy>wb.bottom))){ov.style.display='none';return}
  const L=isLocked(sel);
  Object.assign(ov.style,{display:'block',left:(cx-w/2)+'px',top:(cy-h/2)+'px',width:w+'px',height:h+'px',transform:`rotate(${rotOf(sel)}deg)`});
  ov.querySelectorAll('.h,.rot,.mv').forEach(n=>n.style.display=L?'none':'');
  $('.lk',ov).style.display=L?'flex':'none';
}
function loop(){place();raf=sel?requestAnimationFrame(loop):0}
function select(b){
  if(sel===b){return}
  sel=b;if(!ov)buildOverlay();
  if(!raf)raf=requestAnimationFrame(loop);
  try{if(typeof depickImg==='function')depickImg()}catch(e){}
  if(panel&&panel.classList.contains('open'))fillPanel();
}
function hide(){sel=null;if(ov)ov.style.display='none';closePop();if(panel)closeBox()}
function pt(e){return e.touches?e.touches[0]:(e.changedTouches?e.changedTouches[0]:e)}

function startDrag(e){
  if(!sel||isLocked(sel))return;
  e.preventDefault();e.stopPropagation();
  const b=sel,p=pt(e),r=b.getBoundingClientRect();try{SCStash.begin(b,e)}catch(_){}
  const off={x:p.clientX-(r.left+r.width/2),y:p.clientY-(r.top+r.height/2)};
  const mv=ev=>{
    ev.preventDefault();const q=pt(ev);
    const under=document.elementFromPoint(q.clientX,q.clientY);
    const np=scPageContentAt(q.clientX,q.clientY)||(under&&under.closest&&under.closest('.page-content'));
    if(np&&np!==b.parentElement)np.appendChild(b);
    const pc=b.parentElement,pr=pc.getBoundingClientRect(),z=scaleOf(b);
    const cx=(q.clientX-off.x-pr.left)/z, cy=(q.clientY-off.y-pr.top)/z;
    b.style.left=(cx-b.offsetWidth/2)+'px';b.style.top=(cy-b.offsetHeight/2)+'px';
  };
  bindMove(mv);
}
function bindMove(mv){
  const end=()=>{['mousemove','touchmove'].forEach(t=>document.removeEventListener(t,mv));['mouseup','touchend'].forEach(t=>document.removeEventListener(t,end));try{checkContent()}catch(e){}};
  document.addEventListener('mousemove',mv);document.addEventListener('touchmove',mv,{passive:false});
  document.addEventListener('mouseup',end);document.addEventListener('touchend',end);
}
function startRotate(e){
  if(!sel||isLocked(sel))return;e.preventDefault();e.stopPropagation();
  const b=sel;
  const mv=ev=>{ev.preventDefault();const q=pt(ev),r=b.getBoundingClientRect();
    let a=Math.atan2(q.clientY-(r.top+r.height/2),q.clientX-(r.left+r.width/2))*180/Math.PI+90;
    if(ev.shiftKey)a=Math.round(a/15)*15;a=((Math.round(a*10)/10)%360+360)%360;if(a>180)a-=360;
    setRot(b,a);};
  bindMove(mv);
}
function setRot(b,a){b.dataset.rot=a;b.style.transform=a?`rotate(${a}deg)`:'';}
function startResize(e,d){
  if(!sel||isLocked(sel))return;e.preventDefault();e.stopPropagation();
  const b=sel,p=pt(e),z=scaleOf(b),th=rotOf(b)*Math.PI/180,c=Math.cos(th),s=Math.sin(th);
  const w0=b.offsetWidth,h0=b.offsetHeight,l0=parseFloat(b.style.left)||0,t0=parseFloat(b.style.top)||0;
  const sx=d.includes('e')?1:d.includes('w')?-1:0, sy=d.includes('s')?1:d.includes('n')?-1:0;
  const mv=ev=>{ev.preventDefault();const q=pt(ev);
    const dx=(q.clientX-p.clientX)/z,dy=(q.clientY-p.clientY)/z;
    const lx=dx*c+dy*s, ly=-dx*s+dy*c;
    let w1=sx?Math.max(40,w0+sx*lx):w0, h1=sy?Math.max(24,h0+sy*ly):h0;
    const dw=w1-w0,dh=h1-h0,shx=sx*dw/2,shy=sy*dh/2;
    const wx=shx*c-shy*s, wy=shx*s+shy*c;
    const cx=l0+w0/2+wx, cy=t0+h0/2+wy;
    b.style.width=w1+'px';
    if(sy){b.style.height=h1+'px';b.style.overflow='hidden'}
    b.style.left=(cx-w1/2)+'px';b.style.top=(cy-h1/2)+'px';
  };
  bindMove(mv);
}

/* ---------- popup ---------- */
function closePop(){if(pop)pop.classList.remove('open','bottom-sheet')}
function showPop(x,y){
  if(!pop){
    pop=document.createElement('div');pop.className='ctx-popup';pop.id='tbxPopup';
    pop.innerHTML=`<div class="popup-inner-scroll"><div class="cpp-section"><div class="cpp-tiles c3">
      <button class="cpp-btn" id="tbxLockBtn"></button>
      <button class="cpp-btn" style="color:var(--ui-link)" id="tbxEditBtn"><span class="material-symbols-outlined">tune</span>Edit</button>
      <button class="cpp-btn danger" id="tbxDelBtn"><span class="material-symbols-outlined">delete</span>Delete</button></div></div></div>`;
    document.body.appendChild(pop);
    $('#tbxLockBtn',pop).onclick=()=>{toggleLock(sel);closePop()};
    $('#tbxEditBtn',pop).onclick=()=>{closePop();openPanel()};
    $('#tbxDelBtn',pop).onclick=()=>{del(sel);closePop()};
  }
  const L=isLocked(sel);
  $('#tbxLockBtn',pop).innerHTML=`<span class="material-symbols-outlined">${L?'lock_open':'lock'}</span>${L?'Unlock':'Lock'}`;
  const dl=$('#tbxDelBtn',pop);dl.style.opacity=L?.4:1;dl.style.pointerEvents=L?'none':'auto';
  pop.classList.add('open');
  try{positionPopup(pop,x,y)}catch(e){pop.style.left=x+'px';pop.style.top=y+'px';pop.style.position='fixed'}
}
function toggleLock(b){if(!b)return;if(isLocked(b)){delete b.dataset.locked;toast('Text box unlocked')}else{b.dataset.locked='1';toast('Text box locked')}
  if(panel&&panel.classList.contains('open'))fillPanel()}
function del(b){if(!b)return;if(isLocked(b)){toast('Text box is locked — unlock first','error');return}
  b.remove();hide();try{checkContent()}catch(e){}}

/* ---------- edit modal (same layout as the Image / Table edit dialogs) ---------- */
const UN={bgA:'%',bgAng:'°',bw:'px',rad:'px',pad:'px',sh:'px',op:'%',rot:'°',fs:'px'};
function row(label,inner){return `<div class="sm-row"><label>${label}</label>${inner}</div>`}
function rng(id,mn,mx){return `<input type="range" class="sm-slider" id="tp_${id}" min="${mn}" max="${mx}"><span class="sm-val" id="tv_${id}"></span>`}
function chips(id,opts){return `<div class="sm-btn-row" id="tp_${id}">${opts.map(o=>`<button type="button" class="sm-chip" data-v="${o[0]}">${o[1]}</button>`).join('')}</div>`}
function sw(id,title){return `<button type="button" class="cc-swatch-btn" id="tp_${id}_btn" title="${title}" onclick="openColorChooser('tp_${id}',this)"><span class="cc-swatch-fill" style="background:#fff"></span></button><input type="color" class="sm-color" id="tp_${id}" style="display:none">`}
function sec(t,inner){return `<div class="sm-section"><div class="sm-label">${t}</div>${inner}</div>`}
function buildPanel(){
  panel=document.createElement('div');panel.className='modal';panel.id='tbxMdl';
  panel.innerHTML=`<div class="mbox split-wide" style="max-height:90vh;overflow:hidden;display:flex;flex-direction:column;">
   <div class="split-modal-header"><h2 class="mtitle">Edit Text Box</h2><button class="mclose" id="tp_x"><span class="material-symbols-outlined">close</span></button></div>
   <div class="split-tabs"><button class="split-tab active" data-tab="edit" onclick="splitTab('tbxMdl','edit')">Edit</button><button class="split-tab" data-tab="preview" onclick="splitTab('tbxMdl','preview')">Preview</button></div>
   <div class="split-modal-body tab-edit" style="flex:1;overflow:hidden;">
    <div class="split-left">
     ${sec('Background',chips('bgT',[['none','None'],['solid','Solid'],['grad','Gradient']])+
        row('Colour',sw('bg1','Colour')+sw('bg2','Gradient end'))+row('Opacity',rng('bgA',0,100))+row('Angle',rng('bgAng',0,360)))}
     ${sec('Border Style',chips('bs',[['none','None'],['solid','Line'],['dashed','Dashed'],['dotted','Dotted'],['double','Double']])+
        row('Thickness',rng('bw',1,16))+row('Colour',sw('bc','Border colour')))}
     ${sec('Corner Roundness',row('Radius',rng('rad',0,200)))}
     ${sec('Spacing &amp; Effects',row('Padding',rng('pad',0,80))+row('Shadow',rng('sh',0,60))+row('Opacity',rng('op',5,100)))}
     ${sec('Text',row('Colour',sw('tc','Text colour'))+row('Size',rng('fs',8,120))+chips('ta',[['left','Left'],['center','Center'],['right','Right'],['justify','Justify']]))}
     ${sec('Position &amp; Size',row('Rotation',rng('rot',-180,180))+
        row('Size',`<input type="number" class="sm-number" id="tp_w" min="40"><span class="sm-val" style="min-width:0">×</span><input type="number" class="sm-number" id="tp_h" min="24">`)+
        `<div class="sm-btn-row" style="margin-top:6px"><button type="button" class="sm-chip" id="tp_front">Bring to front</button><button type="button" class="sm-chip" id="tp_back">Send to back</button></div>`)}
    </div>
    <div class="split-right">
     <div style="width:100%"><div class="sm-label">Live Preview</div></div>
     <div id="tp_prev" style="width:100%;display:flex;justify-content:center;padding:18px 0;overflow:hidden"></div>
    </div>
   </div>
   <div class="split-modal-footer">
    
    
    <button class="mbtn primary" id="tp_done">Done</button>
   </div></div>`;
  document.body.appendChild(panel);
  try{SCModal.normalize(panel,{name:'Text Box',icon:'text_fields',primary:'#tp_done',alwaysEdit:true,target:()=>sel,isLocked:b=>isLocked(b),toggleLock:b=>toggleLock(b),del:b=>del(b),close:cancelBox,closeAfter:closeBox})}catch(err){console.error(err)}
  panel.addEventListener('mousedown',e=>e.stopPropagation());
  panel.addEventListener('click',e=>{if(e.target===panel)closeBox()});
  const close=()=>closeBox();
  $('#tp_done',panel).onclick=closeBox;
  panel.addEventListener('input',e=>{
    const id=e.target.id;if(!id)return;
    if(id.startsWith('tp_')){const f=$('#'+id+'_btn .cc-swatch-fill',panel);if(f)f.style.background=e.target.value;apply()}
  });
  panel.addEventListener('click',e=>{
    const c=e.target.closest('.sm-chip,.mbtn');if(!c)return;
    const g=c.parentElement;
    if(g.id&&g.id.startsWith('tp_')&&c.dataset.v!==undefined){g.querySelectorAll('.sm-chip').forEach(x=>x.classList.toggle('active',x===c));apply()}
    else if(c.id==='tp_front'){sel.style.zIndex=Math.max(900,...[...document.querySelectorAll('.tbx')].map(x=>+x.style.zIndex||0))+1}
    else if(c.id==='tp_back'){sel.style.zIndex=1}
    else if(c.id==='tp_lock'){toggleLock(sel)}
    else if(c.id==='tp_del'){const b=sel;if(isLocked(b)){toast('Text box is locked — unlock first','error');return}close();del(b)}
  });
}
const g=id=>$('#tp_'+id,panel);
const chipVal=id=>{const c=$('#tp_'+id+' .sm-chip.active',panel);return c?c.dataset.v:null};
const setChip=(id,v)=>$('#tp_'+id,panel).querySelectorAll('.sm-chip').forEach(c=>c.classList.toggle('active',c.dataset.v===v));
const setCol=(id,v)=>{g(id).value=v;const f=$('#tp_'+id+'_btn .cc-swatch-fill',panel);if(f)f.style.background=v};
function vals(){Object.keys(UN).forEach(i=>$('#tv_'+i,panel).textContent=g(i).value+UN[i])}
function preview(){
  const w=$('#tp_prev',panel);if(!w||!sel)return;
  const p=document.createElement('div');
  p.style.cssText=sel.style.cssText;
  Object.assign(p.style,{position:'relative',left:'auto',top:'auto',height:'auto',overflow:'visible',maxWidth:'100%',zIndex:'auto',cursor:'default'});
  p.style.width=Math.min(sel.offsetWidth,300)+'px';
  p.style.boxSizing='border-box';p.style.minHeight='36px';p.style.overflowWrap='anywhere';
  p.innerHTML=sel.innerHTML.replace(/ id="[^"]*"/g,'')||'<span style="opacity:.5">Sample text</span>';
  w.innerHTML='';w.appendChild(p);
}
function fillPanel(){
  const b=sel,d=b.dataset,cs=b.style;
  setChip('bgT',d.bgT||'none');setCol('bg1',d.bg1||'#ffffff');setCol('bg2',d.bg2||'#bbdefb');
  g('bgA').value=d.bgA??100;g('bgAng').value=d.bgAng??135;
  setChip('bs',d.bs||'solid');setCol('bc',d.bc||'#bdbdbd');
  g('bw').value=d.bw??1;g('rad').value=parseFloat(cs.borderRadius)||0;g('pad').value=parseFloat(cs.padding)||8;
  g('sh').value=d.sh??0;g('op').value=Math.round((parseFloat(cs.opacity)||1)*100);
  setCol('tc',d.tc||'#000000');g('fs').value=parseFloat(cs.fontSize)||16;setChip('ta',cs.textAlign||'left');
  g('rot').value=rotOf(b);g('w').value=Math.round(b.offsetWidth);g('h').value=Math.round(b.offsetHeight);
  try{panel._scRefresh&&panel._scRefresh()}catch(e){}
  vals();preview();
}
function apply(){
  const b=sel;if(!b)return;const d=b.dataset,s=b.style;
  const T=chipVal('bgT')||'none',a=g('bgA').value/100;
  d.bgT=T;d.bg1=g('bg1').value;d.bg2=g('bg2').value;d.bgA=g('bgA').value;d.bgAng=g('bgAng').value;
  s.background=T==='none'?'transparent':T==='solid'?hexA(d.bg1,a):`linear-gradient(${d.bgAng}deg,${hexA(d.bg1,a)},${hexA(d.bg2,a)})`;
  d.bs=chipVal('bs')||'solid';d.bc=g('bc').value;d.bw=g('bw').value;
  s.border=d.bs==='none'?'none':`${Math.max(1,d.bw)}px ${d.bs} ${d.bc}`;
  s.borderRadius=g('rad').value+'px';s.padding=g('pad').value+'px';
  d.sh=g('sh').value;s.boxShadow=+d.sh?`0 ${Math.round(d.sh/3)}px ${d.sh}px rgba(0,0,0,.3)`:'none';
  s.opacity=g('op').value/100;
  d.tc=g('tc').value;s.color=d.tc;s.fontSize=g('fs').value+'px';s.textAlign=chipVal('ta')||'left';
  setRot(b,+g('rot').value);
  const w=parseFloat(g('w').value),hh=parseFloat(g('h').value);
  if(w>=40)s.width=w+'px';
  if(hh>=24&&hh!==Math.round(b.offsetHeight)){s.height=hh+'px';s.overflow='hidden'}
  vals();preview();try{checkContent()}catch(e){}
}

function openBox(){
  if(!panel)return;
  clearTimeout(panel._t);
  panel.classList.remove('modal-closing');
  panel.classList.add('open');
  panel.style.display='flex';
  requestAnimationFrame(()=>requestAnimationFrame(()=>panel.classList.add('modal-visible')));
  try{splitTab('tbxMdl','edit')}catch(e){}
}
function closeBox(){
  if(!panel||!panel.classList.contains('open'))return;
  panel.classList.add('modal-closing');panel.classList.remove('modal-visible');
  clearTimeout(panel._t);
  panel._t=setTimeout(()=>{panel.classList.remove('open','modal-closing');panel.style.display=''},280);
}
let snap=null;
function cancelBox(){
  if(sel&&snap){const lk=sel.dataset.locked;sel.style.cssText=snap.css;
    Object.keys(sel.dataset).forEach(k=>delete sel.dataset[k]);Object.assign(sel.dataset,snap.ds);
    if(lk)sel.dataset.locked=lk;else delete sel.dataset.locked;try{checkContent()}catch(e){}}
  closeBox();
}
function openPanel(){
  if(!sel){toast('Select a text box first','error');return}
  try{if(!panel)buildPanel();snap={css:sel.style.cssText,ds:Object.assign({},sel.dataset)};fillPanel();openBox()}catch(err){console.error(err);toast('Edit menu error: '+err.message,'error')}
}

/* ---------- insert ---------- */
function insert(){
  let page=null;try{page=getCurrentPageEl()}catch(e){}
  const pc=(page&&page.querySelector('.page-content'))||$('#editorArea .page-content');
  if(!pc){toast('No page found','error');return}
  const b=document.createElement('div');
  b.className='tbx';b.setAttribute('contenteditable','true');b.dataset.tbx='1';b.dataset.ph='Type here…';
  b.style.cssText='left:60px;top:60px;width:220px;z-index:900;';
  const wrap=document.getElementById('editorAreaWrapper');
  if(wrap){const wr=wrap.getBoundingClientRect(),pr=pc.getBoundingClientRect(),z=scaleOf({parentElement:pc});
    const t=(wr.top+90-pr.top)/z;b.style.top=Math.max(40,Math.min(t,pc.offsetHeight-120))+'px'}
  pc.appendChild(b);
  try{if(!SCHit.defaultAllow)b.dataset.scOverlap='0';SCHit.place(b)}catch(e){}
  select(b);b.focus();
  try{checkContent()}catch(e){}
}

/* ---------- delegated events ---------- */
function nearEdge(b,e){
  const r=b.getBoundingClientRect(),z=scaleOf(b),th=-rotOf(b)*Math.PI/180;
  const dx=(e.clientX-(r.left+r.width/2))/z,dy=(e.clientY-(r.top+r.height/2))/z;
  const lx=dx*Math.cos(th)-dy*Math.sin(th),ly=dx*Math.sin(th)+dy*Math.cos(th);
  const hw=b.offsetWidth/2,hh=b.offsetHeight/2,m=8;
  return Math.abs(lx)>hw-m||Math.abs(ly)>hh-m;
}

let pendingOut=null;
function inPlainPage(){const s=getSelection();if(!s||!s.rangeCount||!s.anchorNode)return false;
  const n=s.anchorNode.nodeType===1?s.anchorNode:s.anchorNode.parentElement;
  return !!(n&&n.closest('.page-content')&&!n.closest('.tbx'))}
function placeCaret(o){
  if(!o||inPlainPage())return;
  const {x,y,tg}=o;
  if(tg&&tg.closest&&tg.closest('input,textarea,select,button,.ctx-popup,.mbox,#tbxMdl'))return;
  let pc=tg&&tg.closest&&(tg.closest('.page-content')||(tg.closest('.page')&&tg.closest('.page').querySelector('.page-content')));
  if(!pc){const el=document.elementFromPoint(x,y);pc=el&&el.closest&&(el.closest('.page-content')||(el.closest('.page')&&el.closest('.page').querySelector('.page-content')))}
  if(!pc){const all=document.querySelectorAll('#editorArea .page-content');if(!all.length)return;pc=all[all.length-1]}
  const ae=document.activeElement;if(ae&&ae.closest&&ae.closest('.tbx'))ae.blur();
  pc.focus({preventScroll:true});
  const plain=[...pc.childNodes].filter(n=>!(n.nodeType===1&&n.classList.contains('tbx'))&&!(n.nodeType===3&&!n.textContent.trim()));
  const s=getSelection();let r=null;
  if(!plain.length){
    let br=[...pc.childNodes].find(n=>n.nodeName==='BR');
    if(!br){br=document.createElement('br');pc.insertBefore(br,pc.firstChild)}
    r=document.createRange();r.setStartBefore(br);r.collapse(true);
  }else{
    r=document.caretRangeFromPoint?document.caretRangeFromPoint(x,y):null;
    const sc=r&&(r.startContainer.nodeType===1?r.startContainer:r.startContainer.parentElement);
    if(!(r&&pc.contains(r.startContainer)&&sc&&!sc.closest('.tbx'))){r=document.createRange();r.selectNodeContents(pc);r.collapse(false)}
  }
  s.removeAllRanges();s.addRange(r);
}
document.addEventListener('click',e=>{if(pendingOut&&!(e.target.closest&&e.target.closest('.tbx'))){placeCaret(pendingOut);pendingOut=null}},true);
function boxOf(e){const t=e&&e.target;let b=t&&t.closest&&t.closest('.tbx');if(b)return b;
  const s=getSelection();if(!s||!s.rangeCount)return null;const n=s.anchorNode,el=n&&(n.nodeType===1?n:n.parentElement);return el&&el.closest?el.closest('.tbx'):null}
function boxEnter(e){
  const b=boxOf(e);if(!b)return false;
  window.__scKeyAt=Date.now();e.preventDefault();e.stopImmediatePropagation();
  const s=getSelection();if(!s.rangeCount)return true;
  const r=s.getRangeAt(0);r.deleteContents();
  const br=document.createElement('br');r.insertNode(br);
  let nx=br.nextSibling;
  if(!nx||(nx.nodeType===3&&!nx.textContent)){br.after(document.createElement('br'))}
  const nr=document.createRange();nr.setStartAfter(br);nr.collapse(true);s.removeAllRanges();s.addRange(nr);
  try{checkContent()}catch(_){}
  return true;
}
window.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing)boxEnter(e)},true);
window.addEventListener('beforeinput',e=>{if(e.inputType==='insertParagraph'||e.inputType==='insertLineBreak'){const b=boxOf(e);if(b){e.preventDefault();e.stopImmediatePropagation();boxEnter({target:e.target,preventDefault(){},stopImmediatePropagation(){}})}}},true);
document.addEventListener('mousedown',e=>{
  if(e.target.closest&&(e.target.closest('#tbxOv')||e.target.closest('#tbxMdl')||e.target.closest('#tbxPopup'))){return}
  closePop();
  const b=e.target.closest&&e.target.closest('.tbx');
  if(b){
    select(b);
    if(!isLocked(b)&&(nearEdge(b,e)||e.altKey)){startDrag(e)}
  }else if(sel||(document.activeElement&&document.activeElement.closest&&document.activeElement.closest('.tbx'))){
    sel=null;if(ov)ov.style.display='none';if(panel)closeBox();
    pendingOut={x:e.clientX,y:e.clientY,tg:e.target};
    {const po=pendingOut;setTimeout(()=>{placeCaret(po);if(pendingOut===po)pendingOut=null},0)}
  }
},true);
document.addEventListener('contextmenu',e=>{
  const b=e.target.closest&&e.target.closest('.tbx');if(!b)return;
  e.preventDefault();e.stopPropagation();select(b);showPop(e.clientX,e.clientY);
},true);
document.addEventListener('dblclick',e=>{const b=e.target.closest&&e.target.closest('.tbx');if(b&&nearEdge(b,e)){select(b);openPanel()}});
document.addEventListener('focusin',e=>{
  const b=e.target.closest&&e.target.closest('.tbx');if(!b)return;
  if(!b._k){b._k=1;b.addEventListener('keydown',k=>{
      if(k.key==='Enter'){k.preventDefault();k.stopPropagation();
        const s=getSelection();if(s.rangeCount&&!s.isCollapsed)document.execCommand('delete');
        document.execCommand('insertLineBreak');
        const r=s.rangeCount?s.getRangeAt(0):null;
        if(r&&b.lastChild&&r.collapsed&&r.endContainer===b&&r.endOffset===b.childNodes.length){b.appendChild(document.createElement('br'));r.setStart(b,b.childNodes.length-1);r.collapse(true);s.removeAllRanges();s.addRange(r)}
        return}
      if(k.key==='Backspace'||k.key==='Delete'||k.key==='Tab')k.stopPropagation()})}
  if(sel!==b)select(b);
});
window.addEventListener('resize',()=>sel&&place());
window.SCTextBox={insert,edit:openPanel,select};
})();
