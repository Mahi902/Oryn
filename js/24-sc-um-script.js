
/* ═══ UNIFIED INSERT / EDIT MODAL SHELL ═══
   One header · one body · one footer [Lock][Delete] ··· [Cancel][Insert|Done]
   for Text Box, Image, Table, Link, Banner, LaTeX, Shape, Icon, Date/Time, Form Field. */
(function(){
'use strict';
const toast=(m,t)=>{try{showToast(m,t||'info')}catch(e){}};
const PHOTO_ED_SVG='<span class="material-symbols-outlined pic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v14H4z"/><path d="M4 16l5-5 4 4 3-3 4 4"/><circle cx="9" cy="9" r=".6"/></svg></span>';
const ic=n=>n==='photo_editor'?PHOTO_ED_SVG:'<span class="material-symbols-outlined">'+n+'</span>';
const mk=(cls,html)=>{const b=document.createElement('button');b.type='button';b.className=cls;if(html)b.innerHTML=html;return b};
const E=window.__scEdit=window.__scEdit||{};
const flag=el=>!!(el&&el.dataset&&el.dataset.scLocked==='1');
const flip=(el,label)=>{if(flag(el)){delete el.dataset.scLocked;toast(label+' unlocked')}else{el.dataset.scLocked='1';toast(label+' locked')}};

function normalize(modal,cfg){
  if(!modal||modal._scUM)return;
  const box=modal.querySelector(':scope>.mbox');if(!box)return;
  modal._scUM=1;box.classList.add('sc-um');
  const hdr=box.querySelector(':scope>.mhdr,:scope>.split-modal-header');
  const ftr=box.querySelector(':scope>.mfooter,:scope>.split-modal-footer');
  if(!hdr||!ftr)return;
  hdr.classList.add('sc-hdr');ftr.classList.add('sc-ftr');
  if(!box.querySelector(':scope>.split-modal-body')){
    const body=document.createElement('div');body.className='sc-body';
    [...box.children].forEach(c=>{if(c!==hdr&&c!==ftr)body.appendChild(c)});
    box.insertBefore(body,ftr);
  }
  const tt=hdr.querySelector('.mtitle');
  const x=hdr.querySelector('.mclose');
  const close=cfg.close||(()=>closeMdl(modal.id));
  if(x){x.removeAttribute('onclick');x.onclick=close;x.title='Close'}
  const pr=typeof cfg.primary==='string'?modal.querySelector(cfg.primary):cfg.primary;
  if(pr)pr.remove();
  ftr.innerHTML='';
  const lockB=mk('mbtn sec sc-lock'),delB=mk('mbtn danger-btn sc-del'),canB=mk('mbtn sec sc-cancel','Cancel');
  const sp=document.createElement('span');sp.className='sc-sp';
  ftr.append(lockB,delB,sp,canB);
  if(pr){pr.removeAttribute('style');pr.classList.add('sc-primary');ftr.appendChild(pr)}
  let pend=window.SCHit?SCHit.defaultAllow:true;
  const ovB=mk('mbtn sec sc-ov');
  ftr.insertBefore(ovB,sp);
  const ovOf=t=>!(t.dataset&&t.dataset.scOverlap==='0');
  ovB.onclick=()=>{const t=cfg.target&&cfg.target();
    if(t){if(ovOf(t)){t.dataset.scOverlap='0';try{if(SCHit.collides(t))toast('It currently overlaps something — move it','info')}catch(e){}}else delete t.dataset.scOverlap}
    else pend=!pend;
    refresh()};
  if(pr)pr.addEventListener('click',()=>{if(cfg.target&&cfg.target())return;try{SCHit.markNext(pend)}catch(e){}},true);
  canB.onclick=close;
  lockB.onclick=()=>{const t=cfg.target&&cfg.target();if(!t)return;cfg.toggleLock(t);refresh()};
  delB.onclick=()=>{
    const t=cfg.target&&cfg.target();if(!t)return;
    if(cfg.isLocked&&cfg.isLocked(t)){toast(cfg.name+' is locked — unlock first','error');return}
    cfg.del(t);(cfg.closeAfter||close)();
  };
  function refresh(){
    const t=cfg.target?cfg.target():null;
    const edit=cfg.alwaysEdit?!!t||true:!!t;
    let title;
    if(cfg.keepTitle){const s=tt.querySelector('.sc-tt');title=((s?s.textContent:tt.textContent)||'').trim()||('Edit '+cfg.name)}
    else title=(edit?'Edit ':'Insert ')+cfg.name;
    tt.innerHTML=ic(cfg.icon)+'<span class="sc-tt"></span>';tt.lastChild.textContent=title;
    if(pr){const lb=cfg.label&&cfg.label(edit);pr.innerHTML=ic(lb?lb.icon:(edit?'check':'add'))+(lb?lb.text:(edit?'Done':(cfg.insertLabel||'Insert')));
      if(cfg.gate)pr.disabled=!cfg.gate()}
    const ON=t?ovOf(t):pend;
    ovB.innerHTML=ic(ON?'layers':'layers_clear')+'Overlap';ovB.classList.toggle('on',ON);
    ovB.title=ON?'Overlapping allowed — click to forbid':'Overlapping forbidden — click to allow';
    const L=!!(t&&cfg.isLocked&&cfg.isLocked(t));
    lockB.innerHTML=ic(L?'lock_open':'lock')+(L?'Unlock':'Lock');
    lockB.disabled=!t;lockB.title=t?(L?'Unlock':'Lock')+' this '+cfg.name.toLowerCase():'Available when editing an existing '+cfg.name.toLowerCase();
    delB.innerHTML=ic('delete')+'Delete';
    delB.disabled=!t||L;delB.title=t?(L?'Unlock first':'Delete this '+cfg.name.toLowerCase()):'Available when editing an existing '+cfg.name.toLowerCase();
  }
  modal._scRefresh=refresh;
  let was=modal.classList.contains('open');
  new MutationObserver(()=>{const o=modal.classList.contains('open');if(o&&!was){pend=window.SCHit?SCHit.defaultAllow:true;refresh()}was=o})
    .observe(modal,{attributes:true,attributeFilter:['class']});
  if(cfg.gateEl){const g=document.getElementById(cfg.gateEl);if(g)new MutationObserver(refresh).observe(g,{attributes:true,attributeFilter:['style']})}
  refresh();
}
window.SCModal={normalize};

/* table / link edit-target tracking */
const _otm=window.openTableModal;if(_otm)window.openTableModal=function(){E.table=null;return _otm.apply(this,arguments)};
const _oet=window.openEditTableAttrs;if(_oet)window.openEditTableAttrs=function(){E.table=(typeof S!=='undefined'&&S.ctxTable)||null;return _oet.apply(this,arguments)};
const _ta=window.tableAction;if(_ta)window.tableAction=function(a){
  if(a==='deleteTable'&&S.ctxTable&&flag(S.ctxTable)){toast('Table is locked — unlock first','error');return}
  return _ta.apply(this,arguments)};

const M=id=>document.getElementById(id);
const CFG=[
 ['imageMdl',{name:'Image',icon:'image',primary:'#imgPrimaryBtn',
   gate:()=>SCFlow.stage('imageMdl')!=='source'||!!S.imgData,
   label:()=>{const g=SCFlow.stage('imageMdl');return g==='source'?{icon:'chevron_right',text:'Next'}:g==='choose'?{icon:'add',text:'Insert as is'}:null},
   target:()=>typeof _editingImg!=='undefined'?_editingImg:null,
   isLocked:i=>S.lockedImgs.has(i),
   toggleLock:i=>{if(S.lockedImgs.has(i)){S.lockedImgs.delete(i);i.classList.remove('img-locked');i.draggable=false;toast('Image unlocked')}else{S.lockedImgs.add(i);i.classList.add('img-locked');toast('Image locked')}},
   del:i=>{S.lockedImgs.delete(i);i.remove();try{checkContent()}catch(e){}try{depickImg()}catch(e){}_editingImg=null}}],
 ['pedMdl',{name:'Photo Editor',icon:'photo_editor',primary:'.mbtn.primary',keepTitle:true,alwaysEdit:true,close:()=>pedCancel(),
   label:()=>({icon:'check',text:'Apply'}),target:()=>null}],
 ['mapMdl',{name:'Map',icon:'map',primary:'#mpInsert',keepTitle:true,
   target:()=>window.scMapEditing?window.scMapEditing():null,
   isLocked:i=>S.lockedImgs.has(i),
   toggleLock:i=>{if(S.lockedImgs.has(i)){S.lockedImgs.delete(i);i.classList.remove('img-locked');i.draggable=false;toast('Map unlocked')}else{S.lockedImgs.add(i);i.classList.add('img-locked');toast('Map locked')}},
   del:i=>{S.lockedImgs.delete(i);i.remove();try{checkContent()}catch(e){}try{depickImg()}catch(e){}}}],
 ['bannerMdl',{name:'Banner',icon:'view_carousel',primary:'#bnrInsertBtn',
   label:()=>SCFlow.stage('bannerMdl')==='choose'?{icon:'add',text:'Insert as is'}:null,
   target:()=>typeof _editingBanner!=='undefined'?_editingBanner:null,
   isLocked:b=>isBannerLocked(b),toggleLock:b=>{setBannerLocked(b,!isBannerLocked(b));toast(isBannerLocked(b)?'Banner locked':'Banner unlocked')},
   del:b=>{window._bannerPopupTarget=b;bannerPopupDelete();_editingBanner=null}}],
 ['tableMdl',{name:'Table',icon:'table',primary:'.mbtn.primary',
   target:()=>E.table&&E.table.isConnected?E.table:null,
   isLocked:flag,toggleLock:t=>flip(t,'Table'),
   del:t=>{t.remove();S.ctxTable=null;E.table=null;try{checkContent()}catch(e){}}}],
 ['linkMdl',{name:'Link',icon:'link',primary:'#lnkPrimaryBtn',
   target:()=>typeof _linkEditTarget!=='undefined'&&_linkEditTarget&&_linkEditTarget.isConnected?_linkEditTarget:null,
   isLocked:flag,toggleLock:a=>flip(a,'Link'),
   del:a=>{const p=a.parentNode;while(a.firstChild)p.insertBefore(a.firstChild,a);a.remove();_linkEditTarget=null;try{checkContent()}catch(e){}}}],
 ['latexMdl',{name:'LaTeX Formula',icon:'functions',primary:'#latexInsertBtn',close:()=>closeLatexModal(),
   target:()=>typeof _latexEditEl!=='undefined'?_latexEditEl:null,
   isLocked:flag,toggleLock:el=>flip(el,'Formula'),
   del:el=>{el.remove();try{checkContent()}catch(e){}}}],
 ['shapeMdl',{name:'Shape',icon:'category',primary:'#shapeInsertBtn',close:()=>closeShapeModal(),target:()=>null}],
 ['iconMdl',{name:'Icon',icon:'interests',primary:'#iconInsertBtn',target:()=>null}],
 ['mindmapOverlay',{name:'Mind map',icon:'mindmap',primary:'#mmInsert',close:()=>closeMindmapOverlay(),target:()=>null}],
 ['geoMdl',{name:'Geometry',icon:'square_foot',primary:'#geoInsBtn',gate:()=>SCFlow.stage('geoMdl')==='edit',label:()=>SCFlow.stage('geoMdl')==='choose'?{icon:'add',text:'Insert'}:null,target:()=>null}],
 ['graphMdl',{name:'Graph',icon:'graph',primary:'#gmInsert',close:()=>closeGraphModal(),target:()=>null}],
 ['qrMdl',{name:'QR',icon:'qrcode',primary:'#qrInsert',close:()=>closeQrModal(),target:()=>null}],
 ['videoMdl',{name:'Video',icon:'videocam',primary:'#vidInsertBtn',target:()=>null}],
 ['audioMdl',{name:'Audio',icon:'audiotrack',primary:'#audInsertBtn',target:()=>null}],
 ['audioCardMdl',{name:'Audio',icon:'audiotrack',primary:'#audCardApply',
   target:()=>window.__audCardImg||null,
   isLocked:i=>S.lockedImgs.has(i),
   toggleLock:i=>{if(S.lockedImgs.has(i)){S.lockedImgs.delete(i);i.classList.remove('img-locked');toast('Audio unlocked')}else{S.lockedImgs.add(i);i.classList.add('img-locked');toast('Audio locked')}},
   del:i=>{S.lockedImgs.delete(i);i.remove();window.__audCardImg=null;try{checkContent()}catch(e){}try{depickImg()}catch(e){}}}],
 ['dateTimeMdl',{name:'Time / Date',icon:'schedule',primary:'#dtInsertBtn',target:()=>null}],
 ['fieldPropsMdl',{name:'Form Field',icon:'dynamic_form',primary:'.mbtn.primary',keepTitle:true,
   target:()=>typeof fpEditTarget!=='undefined'&&fpEditTarget&&fpEditTarget.isConnected?fpEditTarget:null,
   isLocked:f=>S.lockedFields.has(f),
   toggleLock:f=>{if(S.lockedFields.has(f)){S.lockedFields.delete(f);f.classList.remove('fw-locked');toast('Field unlocked')}else{S.lockedFields.add(f);f.classList.add('fw-locked');toast('Field locked')}},
   del:f=>{S.lockedFields.delete(f);f.remove();try{checkContent()}catch(e){}try{depickField()}catch(e){}}}]
];
const _olm=window.openLatexModal;if(_olm)window.openLatexModal=function(){return _olm.apply(this,arguments)};
CFG.forEach(([id,c])=>{try{normalize(M(id),c)}catch(e){console.error('SCModal',id,e)}});
})();

