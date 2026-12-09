
/* ── Add Page button: hold 0.5s (+1.5s fill) or right-click → Before | Cancel | After ── */
(function(){
  const DELAY=500, FILL=1500;
  let btn=null, fill=null, dT=null, fT=null, holding=false, done=false, menu=null;
  const sel='.add-page-btn';
  function reset(){ clearTimeout(dT); clearTimeout(fT); holding=false;
    if(btn){ btn.classList.remove('filling'); }
    if(fill){ fill.style.transition='width .15s ease'; fill.style.width='0%'; } }
  function closeMenu(){ if(menu){ menu.remove(); menu=null; } if(btn){ const was=btn.style.display==='none'; btn.style.display=''; if(was){ btn.classList.remove('apb-back'); void btn.offsetWidth; btn.classList.add('apb-back'); btn.addEventListener('animationend',()=>btn.classList.remove('apb-back'),{once:true}); } } document.removeEventListener('pointerdown',outside,true); }
  function outside(e){ if(menu && !menu.contains(e.target)){ e.preventDefault(); e.stopPropagation(); closeMenu(); } }
  function lastOuter(){ const a=[...document.querySelectorAll('#editorArea .page-outer')]; return a[a.length-1]||null; }
  function insertBeforeLast(){
    if(!_scGate('addPageBefore')) return;
    const outer=_buildPageOuter(Date.now()+'_'+Math.floor(Math.random()*9999));
    const ref=lastOuter(); const area=document.getElementById('editorArea');
    ref ? ref.before(outer) : area.appendChild(outer);
    certMintForPage(outer.querySelector('.page')); _refreshPageState();
    const c=outer.querySelector('.page-content'); if(c){ c.focus(); outer.scrollIntoView({behavior:'smooth',block:'center'}); }
    DOC.schedule(); showToast('Page added before last','success');
  }
  function openMenu(){
    if(!btn) return; closeMenu();
    menu=document.createElement('div'); menu.className='apb-choose';
    const mk=(cls,icon,label,fn)=>{ const b=document.createElement('button'); b.type='button'; if(cls) b.className=cls;
      b.innerHTML=`<span class="material-symbols-outlined">${icon}</span>${label}`;
      b.addEventListener('click',e=>{ e.stopPropagation(); e.preventDefault(); closeMenu(); fn&&fn(); }); return b; };
    menu.append(mk('','note_add','Before',insertBeforeLast), mk('apb-cancel','close','Cancel'), mk('','post_add','After',()=>addNewPage()));
    const _v=!!btn.closest('.pl-h'); let w=btn.offsetWidth, h=Math.max(btn.offsetHeight,48);
    if(_v){ menu.classList.add('apb-v'); w=Math.max(w,56); h=3*52+16; }
    menu.style.width=w+'px'; menu.style.height=h+'px'; menu.style.minHeight=h+'px'; btn.after(menu); btn.style.display='none';
    setTimeout(()=>document.addEventListener('pointerdown',outside,true),0);
  }
  let lastType='mouse';
  document.addEventListener('pointerdown',e=>{
    lastType=e.pointerType||'mouse';
    if(e.target.closest&&e.target.closest('.apb-choose')) return; const b=e.target.closest&&e.target.closest(sel); if(!b||b.disabled||e.button>0) return;
    btn=b; btn.classList.add('apb-hold');
    fill=btn.querySelector('.apb-fill');
    if(!fill||!btn.querySelector('.apb-content')){
      btn.querySelectorAll('.apb-clip,.apb-content').forEach(n=>{ if(n.classList.contains('apb-content')) while(n.firstChild) btn.insertBefore(n.firstChild,n); n.remove(); });
      const clip=document.createElement('span'); clip.className='apb-clip';
      fill=document.createElement('span'); fill.className='apb-fill'; clip.appendChild(fill);
      const content=document.createElement('span'); content.className='apb-content';
      while(btn.firstChild) content.appendChild(btn.firstChild);
      btn.append(clip,content);
    }
    reset(); fill.style.transition='none'; fill.style.width='0%'; holding=true; done=false;
    dT=setTimeout(()=>{ if(!holding) return; btn.classList.add('filling'); void fill.offsetWidth;
      fill.style.transition=`width ${FILL}ms linear`; fill.style.width='100%';
      fT=setTimeout(()=>{ if(!holding) return; done=true; reset(); openMenu(); },FILL); },DELAY);
  },true);
  ['pointerup','pointercancel','pointerleave'].forEach(t=>document.addEventListener(t,e=>{ if(holding && (t!=='pointerleave'||(e.target.closest&&e.target.closest(sel)))) reset(); },true));
  document.addEventListener('click',e=>{ const b=e.target.closest&&e.target.closest(sel); if(b&&done){ e.stopImmediatePropagation(); e.preventDefault(); done=false; } },true);
  document.addEventListener('contextmenu',e=>{ const b=e.target.closest&&e.target.closest(sel);
    if(!b) return; e.preventDefault(); if(b.disabled||e.target.closest('.apb-choose')) return; if(lastType==='touch'||lastType==='pen') return; btn=b; reset(); done=false; openMenu(); },true);
})();
