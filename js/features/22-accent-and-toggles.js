
/* v155 — live accent colour for canvas / fabric drawing (they cannot read CSS variables directly) */
window._scAcc=function(){ try{ const p=document.createElement('span'); p.style.cssText='position:absolute;visibility:hidden;pointer-events:none;color:var(--ui-link)'; document.body.appendChild(p); const c=getComputedStyle(p).color; p.remove(); return c||'#1976d2'; }catch(e){ return '#1976d2'; } };
/* v246 — SCToggles: animated toggle designs, fetched from uib.json */
window.SCToggles=(function(){
  const URL_='data/json/uib.json', KEY='sc-toggle-design';
  const SEL='.toggle-switch,.cls-switch,.c-toggle,.fp-switch';
  const ADAPT=[
    {sel:'.toggle-switch',host:':scope>.toggle-slider',box:0},
    {sel:'.cls-switch',host:':scope>.cls-switch-track',box:0},
    {sel:'.c-toggle',host:':scope>.c-toggle-track',box:0,hide:1},
    {sel:'.fp-switch',host:':scope>.fp-knob',box:1}
  ];
  let list=null,loading=null,cur='',DES=null,panel=null,q='',cat='All',obs=null,sched=0,prevTimer=0,failed=false;
  try{ cur=localStorage.getItem(KEY)||''; }catch(e){}
  const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const byId=id=>list&&list.find(d=>d.id===id)||null;
  const dims=d=>{ let k=(d.th||26)/d.h; if(d.w*k>64) k=64/d.w; return {k:k,w:Math.round(d.w*k),h:Math.round(d.h*k)}; };
  const cssFor=d=>{ const H='.uib-h[data-uib="'+d.id+'"]'; return d.css.replace(/\$off/g,'input:not(:checked) + '+H+' .uib-s').replace(/\$on/g,'input:checked + '+H+' .uib-s').replace(/\$h/g,H).replace(/\$/g,H+' .uib-s').replace(/KF_/g,'uib_'+d.id+'_'); };
  const BASE='.uib-h{display:block;background:none!important;box-shadow:none!important;border:0!important;border-radius:0!important;overflow:visible!important;transition:none!important;animation:none!important;outline-offset:2px}'
    +'.uib-h::before,.uib-h::after{display:none!important}input:checked+.uib-h{background:none!important}'
    +'.uib-hide>.c-toggle-thumb{display:none!important}'
    +'.uib-h>.uib-s{position:absolute!important;inset:0 auto auto 0!important;width:var(--uib-w)!important;height:var(--uib-h)!important;margin:0!important;box-sizing:border-box!important;transform:scale(var(--uib-k))!important;transform-origin:0 0!important;display:block}'
    +'input:focus-visible+.uib-h{outline:2px solid var(--ui-link,#2b8cf0)}input:disabled+.uib-h{opacity:.5;filter:grayscale(.6)}'
    +':where(.uib-s,.uib-s *,.uib-s *::before,.uib-s *::after){box-sizing:border-box}:where(.uib-s *){border:0 solid currentColor}.uib-s svg{display:block}'
    +'.uib-defs{position:absolute;width:0;height:0;overflow:hidden;pointer-events:none}';
  function sty(id){ let s=document.getElementById(id); if(!s){ s=document.createElement('style'); s.id=id; document.head.appendChild(s); } return s; }
  function defsFor(ds){ let h=document.getElementById('scUibDefs'); if(!h){ h=document.createElement('div'); h.id='scUibDefs'; h.className='uib-defs'; document.body.appendChild(h); } const want=ds.filter(d=>d.defs).map(d=>d.defs).join(''); if(h.dataset.k!==want){ h.dataset.k=want; h.innerHTML=want; } }
  function load(){
    if(list) return Promise.resolve(list);
    if(loading) return loading;
    loading=fetch(URL_).then(r=>{ if(!r.ok) throw 0; return r.json(); }).then(j=>{ list=(j&&j.designs)||[]; failed=false; return list; }).catch(e=>{ failed=true; loading=null; throw e; });
    return loading;
  }
  function hostOf(el){ for(const a of ADAPT){ if(el.matches(a.sel)){ const h=el.querySelector(a.host); return h?{h:h,a:a}:null; } } return null; }
  function unskinEl(el){
    const x=hostOf(el); if(!x||!x.h.classList.contains('uib-h')) return;
    const h=x.h, box=x.a.box?h:el;
    h.classList.remove('uib-h'); h.removeAttribute('data-uib'); h.innerHTML='';
    ['--uib-w','--uib-h','--uib-k'].forEach(p=>h.style.removeProperty(p));
    box.style.removeProperty('width'); box.style.removeProperty('height'); el.classList.remove('uib-hide');
  }
  function skinEl(el,d){
    d=d||DES; if(!d) return; const x=hostOf(el); if(!x) return;
    const h=x.h; if(h.dataset.uib===d.id&&h.firstElementChild&&h.firstElementChild.classList.contains('uib-s')) return;
    unskinEl(el);
    const m=dims(d), box=x.a.box?h:el;
    h.classList.add('uib-h'); h.dataset.uib=d.id;
    h.style.setProperty('--uib-w',d.w+'px'); h.style.setProperty('--uib-h',d.h+'px'); h.style.setProperty('--uib-k',m.k);
    box.style.width=m.w+'px'; box.style.height=m.h+'px';
    if(x.a.hide) el.classList.add('uib-hide');
    h.innerHTML='<span class="uib-s">'+d.html+'</span>';
    if(d.fx==='glitch'){ const r=h.querySelector('.glitch-readout'),i=h.previousElementSibling; if(r&&i) r.textContent=i.checked?'BREACHED':'LOCKED'; }
  }
  function scan(root){
    if(!DES) return;
    if(root.matches&&root.matches(SEL)&&!root.closest('.stg-card')) skinEl(root);
    if(root.querySelectorAll) root.querySelectorAll(SEL).forEach(e=>{ if(!e.closest('.stg-card')) skinEl(e); });
  }
  function unskinAll(){ if(obs){ obs.disconnect(); obs=null; } document.querySelectorAll(SEL).forEach(e=>{ if(!e.closest('.stg-card')) unskinEl(e); }); const s=document.getElementById('scUibCss'); if(s) s.textContent=''; DES=null; }
  function watch(){
    if(obs) return;
    obs=new MutationObserver(ms=>{
      let hit=false;
      for(const m of ms){
        if(m.target.closest&&m.target.closest('#editorArea')) continue;
        for(const n of m.addedNodes){ if(n.nodeType===1&&(n.matches(SEL)||n.querySelector(SEL))){ hit=true; break; } }
        if(hit) break;
      }
      if(hit&&!sched) sched=requestAnimationFrame(()=>{ sched=0; scan(document.body); });
    });
    obs.observe(document.body,{childList:true,subtree:true});
  }
  const GL='ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*@ｦｱｳｴｵｶｷｸｹｺ';
  function scramble(el,word){ clearInterval(el._sc); let it=0; el._sc=setInterval(()=>{ el.textContent=word.split('').map((c,i)=>i<it?c:GL[Math.random()*GL.length|0]).join(''); if(it>=word.length) clearInterval(el._sc); it+=.45; },28); }
  document.addEventListener('change',e=>{
    const i=e.target; if(!i||i.type!=='checkbox') return; const h=i.nextElementSibling;
    if(!h||!h.classList||!h.classList.contains('uib-h')) return;
    const d=byId(h.dataset.uib); if(d&&d.fx==='glitch'){ const r=h.querySelector('.glitch-readout'); if(r) scramble(r,i.checked?'BREACHED':'LOCKED'); }
  });
  setInterval(()=>{
    if(document.hidden||!((DES&&DES.fx==='plasma')||(panel&&panel.classList.contains('open')))) return;
    document.querySelectorAll('.uib-h[data-uib="plasma"]').forEach(h=>{
      const i=h.previousElementSibling; if(!i||!i.checked) return;
      const j=()=>(Math.random()-.5)*18, a=h.querySelector('[data-bolt="1"]'), b=h.querySelector('[data-bolt="2"]');
      if(a) a.setAttribute('d','M 24 28 L 40 '+(28+j())+' L 56 '+(28+j())+' L 72 '+(28+j())+' L 88 28');
      if(b) b.setAttribute('d','M 24 28 L 38 '+(28+j())+' L 55 '+(28+j())+' L 74 '+(28+j())+' L 88 28');
    });
  },65);
  function sync(){
    if(!document.body) return;
    if(!cur){ unskinAll(); return; }
    load().then(()=>{
      if(!cur) return;
      const d=byId(cur); if(!d){ unskinAll(); return; }
      DES=d; sty('scUibBase').textContent=BASE; sty('scUibCss').textContent=cssFor(d); defsFor([d]);
      scan(document.body); watch();
    }).catch(()=>{});
  }
  function set(id){
    cur=id||''; try{ if(cur) localStorage.setItem(KEY,cur); else localStorage.removeItem(KEY); }catch(e){}
    if(!cur) unskinAll(); else sync();
    if(panel&&panel.classList.contains('open')) mark();
    const d=byId(cur); if(typeof showToast==='function') showToast(d?'Toggles: '+d.name:'Toggles: Default','info');
  }
  function clear(){ cur=''; try{ localStorage.removeItem(KEY); }catch(e){} unskinAll(); }
  /* design changed in another tab (app Settings): apply it here without a reload */
  window.addEventListener('storage',e=>{ if(e.key!==KEY) return; cur=e.newValue||''; unskinAll(); if(cur) sync(); if(panel&&panel.classList.contains('open')) mark(); });
  const label=()=>{ const d=byId(cur); return cur?(d?d.name:'Custom'):'Default'; };
  function css(){
    const s=sty('scTogglesCss'); if(s.textContent) return;
    s.textContent=
      ':is(#scTogglesPanel,#scModalsPanel,#scLoadersPanel){position:fixed;inset:0;z-index:9310;display:none;align-items:center;justify-content:center;background:rgba(10,16,28,.5);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);opacity:0;transition:opacity .22s ease}'
     +':is(#scTogglesPanel,#scModalsPanel,#scLoadersPanel).open{display:flex}:is(#scTogglesPanel,#scModalsPanel,#scLoadersPanel).vis{opacity:1}'
     +':is(#scTogglesPanel,#scModalsPanel,#scLoadersPanel) .stg-box{position:relative;display:flex;flex-direction:column;width:440px;max-width:94vw;height:640px;max-height:90vh;background:linear-gradient(180deg,var(--ui-shell),var(--ui-shell-2));color:var(--ui-text);border:1px solid var(--ui-line);border-radius:16px;box-shadow:var(--ui-shadow-lg);overflow:hidden}'
     +':is(#scTogglesPanel,#scModalsPanel,#scLoadersPanel) .stp-body{padding:14px 16px 0;flex:none}:is(#scTogglesPanel,#scModalsPanel,#scLoadersPanel) .stp-head{margin-bottom:10px}'
     +'.stg-q{width:100%;box-sizing:border-box;padding:9px 12px;border-radius:10px;border:1px solid var(--ui-divider);background:var(--ui-card);color:var(--ui-text);font:inherit;font-size:13px;outline:none}.stg-q:focus{border-color:var(--ui-link)}'
     +'.stg-cats{display:flex;gap:6px;overflow-x:auto;padding:10px 0;scrollbar-width:none}.stg-cats::-webkit-scrollbar{display:none}'
     +'.stg-cats button{flex:none;padding:5px 11px;border-radius:999px;border:1px solid var(--ui-divider);background:var(--ui-card);color:var(--ui-text);font:inherit;font-size:12px;cursor:pointer}.stg-cats button.on{background:var(--ui-link);border-color:var(--ui-link);color:#fff}'
     +'.stg-scroll{flex:1;min-height:0;overflow-y:auto;padding:2px 16px 16px;-webkit-overflow-scrolling:touch}'
     +'.stg-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}'
     +'.stg-card{position:relative;border:1px solid var(--ui-divider);background:var(--ui-card);color:var(--ui-text);border-radius:14px;padding:0;cursor:pointer;font:inherit;display:flex;flex-direction:column;overflow:hidden;text-align:left}'
     +'.stg-card.on{border-color:var(--ui-link);box-shadow:0 0 0 2px var(--ui-link)}'
     +'.stg-stage{height:74px;display:flex;align-items:center;justify-content:center;background:var(--ui-shell-2);border-bottom:1px solid var(--ui-divider)}'
     +'.stg-card .toggle-switch{pointer-events:none}'
     +'.stg-meta{padding:8px 10px;display:flex;flex-direction:column;gap:1px}.stg-meta b{font-size:12.5px;font-weight:700}.stg-meta small{font-size:10.5px;color:var(--ui-muted)}'
     +'.stg-tick{position:absolute;right:8px;top:8px;width:20px;height:20px;border-radius:50%;background:var(--ui-link);color:#fff;display:none;align-items:center;justify-content:center}.stg-card.on .stg-tick{display:flex}.stg-tick .material-symbols-outlined{font-size:14px}'
     +'.stg-msg{padding:30px 10px;text-align:center;color:var(--ui-muted);font-size:13px}.stg-msg button{margin-top:10px;padding:7px 14px;border-radius:10px;border:1px solid var(--ui-divider);background:var(--ui-card);color:var(--ui-text);font:inherit;cursor:pointer}'
     +'@media(min-width:560px){.stg-grid{grid-template-columns:repeat(3,1fr)}:is(#scTogglesPanel,#scModalsPanel,#scLoadersPanel) .stg-box{width:560px}}'
     +'@media(max-width:600px){:is(#scTogglesPanel,#scModalsPanel,#scLoadersPanel){align-items:flex-end}:is(#scTogglesPanel,#scModalsPanel,#scLoadersPanel) .stg-box{width:100%;max-width:100%;border-radius:20px 20px 0 0;border-bottom:0;height:85vh}}';
  }
  function build(){
    if(panel) return; css();
    panel=document.createElement('div'); panel.id='scTogglesPanel';
    panel.innerHTML='<div class="stg-box" role="dialog" aria-label="Toggles"><div class="stp-body"><div class="stp-head"><button class="stp-x" style="margin:0" data-a="back" aria-label="Back"><span class="material-symbols-outlined">arrow_back</span></button>Toggles<button class="stp-x" data-a="close" aria-label="Close"><span class="material-symbols-outlined">close</span></button></div><input class="stg-q" type="search" placeholder="Search toggles" autocomplete="off"><div class="stg-cats"></div></div><div class="stg-scroll"></div></div>';
    panel.addEventListener('mousedown',e=>{ if(e.target===panel) close(); });
    panel.addEventListener('click',e=>{
      const a=e.target.closest('[data-a]'); if(a){ if(a.dataset.a==='close') close(); else if(a.dataset.a==='back'){ close(); if(window.SCTheme) setTimeout(SCTheme.open,230); } else if(a.dataset.a==='retry') render(true); return; }
      const c=e.target.closest('.stg-cats button'); if(c){ cat=c.dataset.c; render(); return; }
      const k=e.target.closest('.stg-card'); if(k) set(k.dataset.id);
    });
    panel.querySelector('.stg-q').addEventListener('input',e=>{ q=e.target.value.trim().toLowerCase(); renderGrid(); });
    document.body.appendChild(panel);
  }
  function mark(){ panel.querySelectorAll('.stg-card').forEach(c=>c.classList.toggle('on',c.dataset.id===cur)); }
  function card(d){
    return '<button class="stg-card'+((d?d.id:'')===cur?' on':'')+'" data-id="'+(d?esc(d.id):'')+'"><span class="stg-tick"><span class="material-symbols-outlined">check</span></span><span class="stg-stage"><label class="toggle-switch"><input type="checkbox" tabindex="-1"><span class="toggle-slider"></span></label></span><span class="stg-meta"><b>'+(d?esc(d.name):'Default')+'</b><small>'+(d?esc(d.cat):'Standard switch')+'</small></span></button>';
  }
  function renderGrid(){
    const box=panel.querySelector('.stg-scroll'); if(!list) return;
    const L=list.filter(d=>(cat==='All'||d.cat===cat)&&(!q||(d.name+' '+d.cat).toLowerCase().includes(q)));
    const showDef=!q&&cat==='All';
    box.innerHTML=(L.length||showDef)?'<div class="stg-grid">'+(showDef?card(null):'')+L.map(card).join('')+'</div>':'<div class="stg-msg">No toggles match.</div>';
    sty('scUibPrev').textContent=BASE+list.map(cssFor).join('\n'); defsFor(list);
    box.querySelectorAll('.stg-card').forEach(c=>{ const d=byId(c.dataset.id); if(d) skinEl(c.querySelector('.toggle-switch'),d); });
    box.scrollTop=0; startPrev();
  }
  function render(force){
    const box=panel.querySelector('.stg-scroll');
    if(!list){
      box.innerHTML='<div class="stg-msg">'+(failed?'Could not load toggles.<br><button data-a="retry">Retry</button>':'Loading toggles…')+'</div>';
      if(force||!failed) load().then(()=>{ if(panel.classList.contains('open')) render(); }).catch(()=>{ if(panel.classList.contains('open')) render(); });
      return;
    }
    const cats=['All'].concat(list.map(d=>d.cat).filter((v,i,a)=>a.indexOf(v)===i));
    panel.querySelector('.stg-cats').innerHTML=cats.map(c=>'<button data-c="'+esc(c)+'"'+(c===cat?' class="on"':'')+'>'+esc(c)+'</button>').join('');
    renderGrid();
  }
  function startPrev(){
    clearInterval(prevTimer); let n=0;
    const tick=()=>{ if(!panel||!panel.classList.contains('open')){ clearInterval(prevTimer); return; }
      const bx=panel.querySelector('.stg-scroll').getBoundingClientRect(); n++;
      panel.querySelectorAll('.stg-card').forEach((c,i)=>{ const r=c.getBoundingClientRect(); if(r.bottom<bx.top||r.top>bx.bottom) return; if((i+n)%2===0){ const inp=c.querySelector('input'); inp.checked=!inp.checked; inp.dispatchEvent(new Event('change',{bubbles:true})); } }); };
    tick(); prevTimer=setInterval(tick,1500);
  }
  function open(){
    if(window.SCTheme) SCTheme.close();
    build(); q=''; panel.querySelector('.stg-q').value=''; render();
    panel.classList.add('open'); requestAnimationFrame(()=>requestAnimationFrame(()=>panel.classList.add('vis')));
  }
  function close(){
    if(!panel||!panel.classList.contains('open')) return;
    clearInterval(prevTimer); panel.classList.remove('vis'); setTimeout(()=>panel&&panel.classList.remove('open'),200);
  }
  document.addEventListener('keydown',e=>{ if(e.key==='Escape') close(); });
  const boot=()=>setTimeout(sync,60);
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot); else boot();
  return {open:open,close:close,css:css,sync:sync,clear:clear,label:label,set:set,current:()=>cur};
})();

/* v152 — SCTheme: Theme Panel for everyone; "verified" in su.json only adds the blue artwork */
window.SCTheme=(function(){
  const SU_URL='https://mahi902.github.io/Oryn/data/json/su.json';
  const IMG='https://mahi902.github.io/Oryn/img/verifiedonlybottomright.png';
  const PK='sc-theme-prefs', VK='sc-theme-verified';
  const t0=Date.now();
  let isVer=false, prefs={accent:'blueberry',css:'',bloom:false,palette:'default',modal:'default'}, rbTimer=null, hue=0, panel=null, busy=false;
  try{ isVer=localStorage.getItem(VK)==='1'; }catch(e){}
  try{ const p=JSON.parse(localStorage.getItem(PK)||'null'); if(p&&typeof p==='object') prefs=Object.assign(prefs,p); }catch(e){}
  const gu=()=>(typeof _googleUser!=='undefined')?_googleUser:null;
  const list=x=>{ if(x==null) return []; return (Array.isArray(x)?x:String(x).split(',')).map(v=>String(v).trim().toLowerCase()); };
  function entryFor(data,email){
    email=email.toLowerCase();
    if(Array.isArray(data)) return data.find(u=>u&&String(u.email||'').toLowerCase()===email);
    if(data&&Array.isArray(data.users)) return entryFor(data.users,email);
    if(data&&typeof data==='object'){ for(const k in data){ if(k.toLowerCase()===email){ const v=data[k]; return (v&&typeof v==='object'&&!Array.isArray(v))?v:{roles:v}; } } }
    return null;
  }
  const hasVerified=e=>!!e&&(list(e.tags).concat(list(e.tag),list(e.roles),list(e.role))).includes('verified');
  const isDark=()=>document.body.classList.contains('dark');
  const save=()=>{ try{ localStorage.setItem(PK,JSON.stringify(prefs)); }catch(e){} };
  /* theme changed in another tab (app Settings): apply it here without a reload */
  window.addEventListener('storage',e=>{ if(e.key!==PK) return; let p=null; try{ p=JSON.parse(e.newValue); }catch(x){} prefs=Object.assign({accent:'blueberry',css:'',bloom:false,palette:'default',modal:'default'},p); if(!document.body) return; apply(); if(window.SCModals) SCModals.sync(); if(panel&&panel.classList.contains('open')) renderBody(); });

  /* h = hue, s = saturation multiplier, l/ld = lightness shift (light/dark theme), on = text colour on accent fills */
  /* tx.l / tx.d = text tint for light / dark theme: [hue, saturation %, shift of dark text %, shift of light text %] */
  const ACC={
    cherry:{n:'Cherry',s:'Red',c:['#ef5350','#c62828'],h:355,sat:1,l:0,ld:0,on:'#fff',img:'hue-rotate(150deg)',tx:{l:[352,24,-2,0],d:[355,26,0,2]}},
    blueberry:{n:'Blueberry',s:'Blue',c:['#2b8cf0','#1565c0'],img:'none',def:true,tx:{l:[214,20,-2,0],d:[212,24,0,2]}},
    pineapple:{n:'Pineapple',s:'Yellow',c:['#fdd835','#f9a825'],h:46,sat:1.05,l:6,ld:4,on:'#2b2200',img:'hue-rotate(-160deg) saturate(1.15)',tx:{l:[40,42,-5,0],d:[46,38,0,4]}},
    grape:{n:'Grape',s:'Green',c:['#66bb6a','#2e7d32'],h:130,sat:.75,l:-6,ld:-2,on:'#fff',img:'hue-rotate(-90deg)',tx:{l:[142,26,-3,0],d:[135,24,0,3]}},
    blackberry:{n:'Blackberry',s:'Special black',c:['#3b3b44','#0b0b0f'],h:210,sat:0,l:-32,ld:-14,on:'#fff',special:'black',tx:{l:[270,6,-8,0],d:[270,6,0,4]}},
    coconut:{n:'Coconut',s:'Special white',c:['#ffffff','#e3e6ea'],h:210,sat:0,l:24,ld:36,on:'#1c2a33',special:'white',tx:{l:[30,10,-5,0],d:[30,8,0,6]}}
  };
  /* rainbow palettes: s = saturation multiplier, l / ld = lightness shift (light / dark theme), on = text colour on accent fills */
  const PAL={
    default:{n:'Default',s:1,l:0,ld:0,on:'#fff'},
    soft:{n:'Soft',s:.62,l:8,ld:4,on:'#fff'},
    dark:{n:'Dark',s:1,l:-14,ld:-8,on:'#fff'},
    light:{n:'Light',s:.9,l:13,ld:8,on:'#1c2a33'},
    creamy:{n:'Creamy',s:.36,l:18,ld:9,on:'#2b2200'},
    vibrant:{n:'Vibrant',s:1.3,l:-2,ld:0,on:'#fff'}
  };
  const pal=()=>PAL[prefs.palette]||PAL.default;
  const palStops=(P,n)=>Array.from({length:n+1},(_,i)=>'hsl('+Math.round(i*360/n)+','+Math.min(100,Math.round(90*P.s))+'%,'+Math.round(56+P.l*.55)+'%)').join(',');
  const VARS=['--sc-hk','--sc-rs','--sc-rl','--sc-its','--sc-rb','--sc-h','--sc-s','--sc-l','--sc-on-a','--sc-th','--sc-ts','--sc-tld','--sc-tll','--ui-accent','--ui-accent-shadow','--ui-hover','--ui-link','--ui-edge-hover'];
  const root=()=>document.documentElement;
  const body=()=>document.body;
  function clearVars(){ VARS.forEach(v=>root().style.removeProperty(v)); body().removeAttribute('data-sc-accent'); const i=document.getElementById('scThemeImg'); if(i) i.style.filter=''; }
  function setPal(h,s,l,on){ const st=root().style; st.setProperty('--sc-h',h); st.setProperty('--sc-s',s); st.setProperty('--sc-l',l+'%'); st.setProperty('--sc-on-a',on); }
  function setText(v){ const st=root().style; st.setProperty('--sc-th',v[0]); st.setProperty('--sc-ts',v[1]+'%'); st.setProperty('--sc-tld',v[2]+'%'); st.setProperty('--sc-tll',v[3]+'%'); }
  function stopRainbow(){ if(rbTimer){ clearInterval(rbTimer); rbTimer=null; } }
  function startRainbow(){
    stopRainbow(); body().setAttribute('data-sc-accent','rainbow'); root().style.setProperty('--sc-rb',(hue-210+360)%360); { const P=pal(), d=isDark(), st=root().style; setPal(hue,P.s,d?P.ld:P.l,P.on); st.setProperty('--sc-rs',P.s); st.setProperty('--sc-rl',(d?P.ld:P.l)+'%'); st.setProperty('--sc-its',Math.round(62*Math.min(P.s,1.1))+'%'); } setText([hue,isDark()?24:22,0,isDark()?2:0]);
    rbTimer=setInterval(()=>{
      hue=(hue+3)%360; root().style.setProperty('--sc-rb',(hue-210+360)%360); root().style.setProperty('--sc-h',hue); root().style.setProperty('--sc-th',hue);
      const i=document.getElementById('scThemeImg'); if(i) i.style.filter='hue-rotate('+((hue-210+360)%360)+'deg)';
    },100);
  }
  /* ---- rainbow bloom: UI elements near the cursor / touch turn rainbow (only those) ---- */
  const BL_R=135, BL_RINGS=[[20,6],[44,8],[70,10],[98,12],[128,14]];
  const BL_COMP='button,a,input,select,textarea,label,summary,[role=button],[onclick],.tbtn,.icon-btn,.insert-box,.vp-btn,.sc-btn,.mbtn,.sb-input,.finput,.page-indicator,.material-symbols-outlined,.dwi,.toolbar-sep,.prog-track,.tr-usage-track,.ew-fab,.ew-chip';
  const BL_OUTER='button,a,[role=button],.tbtn,.insert-box,.icon-btn,.vp-btn,.sc-btn,.mbtn,.ew-fab,.ew-chip';
  let blOn=false, blX=-999, blY=-999, blT=0, blTimer=0, blPhase=0, blMoved=false, blSet=new Map();
  function blPick(el){
    if(!el||el===document.body||el===document.documentElement||el.closest('#editorArea')) return null;
    let c=el.closest(BL_COMP);
    if(c){ const o=c.parentElement&&c.parentElement.closest(BL_OUTER); if(o&&!o.closest('#editorArea')) c=o; return c; }
    const r=el.getBoundingClientRect();
    return (r.width<=360&&r.height<=140&&el.children.length<4&&(el.textContent||'').trim())?el:null;
  }
  function blScan(){
    const seen=new Set(), pts=[[blX,blY]];
    BL_RINGS.forEach(([r,n])=>{ for(let i=0;i<n;i++){ const a=i/n*6.2832+r; pts.push([blX+Math.cos(a)*r,blY+Math.sin(a)*r]); } });
    pts.forEach(([x,y])=>{ if(x<0||y<0||x>innerWidth||y>innerHeight) return; const st=document.elementsFromPoint(x,y); for(let i=0;i<Math.min(st.length,4);i++){ const c=blPick(st[i]); if(c) seen.add(c); } });
    blSet.forEach((v,el)=>{ if(!seen.has(el)) blClear(el); });
    seen.forEach(el=>{ if(!blSet.has(el)){ el.classList.add('sc-bl'); blSet.set(el,{h:-1,f:-1}); } });
  }
  function blClear(el){ el.classList.remove('sc-bl'); ['--sc-h','--sc-s','--sc-l','--sc-th','--sc-ts','--sc-its','--sc-rb','--sc-hk','--sc-rs','--sc-rl','--sc-on-a'].forEach(p=>el.style.removeProperty(p)); blSet.delete(el); }
  function blPaint(){
    const P=pal(), d=isDark(), A=ACC[prefs.accent], baseS=(A&&!A.def)?A.sat:1, baseL=(A&&!A.def)?(d?A.ld:A.l):0;
    blSet.forEach((st,el)=>{
      const r=el.getBoundingClientRect(), cx=Math.max(r.left,Math.min(blX,r.right)), cy=Math.max(r.top,Math.min(blY,r.bottom)), dist=Math.hypot(cx-blX,cy-blY);
      let f=1-dist/BL_R; if(f<=0.02){ blClear(el); return; } f=f*f*(3-2*f);
      const ang=Math.atan2((r.top+r.bottom)/2-blY,(r.left+r.right)/2-blX)*57.3, h=Math.round((blPhase+ang+dist*.9+720)%360);
      if(h===st.h&&Math.abs(f-st.f)<.03) return; st.h=h; st.f=f;
      const sc=baseS+(P.s-baseS)*f, lc=baseL+((d?P.ld:P.l)-baseL)*f, S=el.style;
      S.setProperty('--sc-h',h); S.setProperty('--sc-s',sc.toFixed(2)); S.setProperty('--sc-l',lc.toFixed(1)+'%'); S.setProperty('--sc-th',h); S.setProperty('--sc-ts',Math.round(60*P.s*f)+'%');
      S.setProperty('--sc-its',Math.round(62*Math.min(P.s,1.1)*f)+'%'); S.setProperty('--sc-hk',1); S.setProperty('--sc-rb',(h-210+360)%360); S.setProperty('--sc-rs',(1+(P.s-1)*f).toFixed(2)); S.setProperty('--sc-rl',((d?P.ld:P.l)*f).toFixed(1)+'%'); S.setProperty('--sc-on-a',P.on);
    });
  }
  let blN=0;
  function blTick(){ blPhase=(blPhase+5)%360; if(blMoved||(++blN%5===0)){ blMoved=false; blScan(); } blPaint(); }
  function blEnd(){ clearInterval(blTimer); blTimer=0; Array.from(blSet.keys()).forEach(blClear); }
  function blKick(e){
    blX=e.clientX; blY=e.clientY; blMoved=true; clearTimeout(blT);
    if(!blTimer) blTimer=setInterval(blTick,70);
    blT=setTimeout(blEnd,(e.pointerType==='touch'||e.pointerType==='pen')?1100:4000);
  }
  function blUp(e){ if(e.pointerType==='touch'||e.pointerType==='pen'){ clearTimeout(blT); blT=setTimeout(blEnd,700); } }
  function bloomPaint(){ if(blTimer) blPaint(); }
  function bloomStart(){
    if(blOn) return; blOn=true;
    document.addEventListener('pointermove',blKick,{passive:true}); document.addEventListener('pointerdown',blKick,{passive:true});
    document.addEventListener('pointerup',blUp,{passive:true}); document.addEventListener('pointercancel',blUp,{passive:true});
    document.documentElement.addEventListener('mouseleave',blEnd);
  }
  function bloomStop(){
    if(!blOn&&!blSet.size) return; blOn=false;
    document.removeEventListener('pointermove',blKick); document.removeEventListener('pointerdown',blKick);
    document.removeEventListener('pointerup',blUp); document.removeEventListener('pointercancel',blUp);
    document.documentElement.removeEventListener('mouseleave',blEnd); clearTimeout(blT); blEnd();
  }
  function syncBloom(){ if(prefs.bloom&&prefs.accent!=='rainbow') bloomStart(); else bloomStop(); }
  /* delete icons get a class so Rainbow can rotate their red */
  const DELI=new Set(['delete','delete_forever','delete_outline','delete_sweep','auto_delete','delete_history','remove_circle','remove_circle_outline','playlist_remove','folder_delete','backspace']);
  let delT=0;
  function markDel(){ delT=0; if(!document.body.hasAttribute('data-sc-accent')) return; document.querySelectorAll('.material-symbols-outlined,.dwi').forEach(el=>{ if(el.closest('#editorArea')) return; const t=(el.dataset.dwi||el.textContent||'').trim(); const on=DELI.has(t); if(on!==el.classList.contains('sc-del')) el.classList.toggle('sc-del',on); }); }
  function schedDel(){ if(!delT) delT=setTimeout(markDel,400); }
  function ensureStyle(){
    if(document.getElementById('scThemeCss')) return;
    const s=document.createElement('style'); s.id='scThemeCss';
    const dk='.action-btn,.tbtn.active,.fc-scope-btn.active,.fc-url-btn,.cpp-icon-btn.active,.mbtn.primary,.pn-pos-btn.active,.pn-fmt-btn.active,.fmt-opt.selected,.exp-fmt-tab.active,.exp-chip.active,.exp-do-btn,.pgx-chip.on,.snippet-panel-btn.primary,.toast.success,.toast.info,#tpSnippetBtn,.pgx-add';
    const pre=n=>dk.split(',').map(x=>'body[data-sc-accent="'+n+'"] '+x).join(',');
    s.textContent=
      '#scThemePanel{position:fixed;inset:0;z-index:9300;display:none;align-items:center;justify-content:center;background:hsl(calc(var(--sc-h,210) + 12.2) calc(47.4% * var(--sc-s,1)) calc(11.2% + var(--sc-l,0%) * 0) / 0.5);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);opacity:0;transition:opacity .22s ease}'+
      '#scThemePanel.open{display:flex}#scThemePanel.vis{opacity:1}'+
      '#scThemePanel .stp-box{position:relative;overflow:hidden;width:340px;max-width:92vw;max-height:92vh;overflow-y:auto;background:linear-gradient(180deg,var(--ui-shell),var(--ui-shell-2));color:var(--ui-text);border:1px solid var(--ui-line);border-radius:16px;box-shadow:var(--ui-shadow-lg);transform:none;transition:none}'+
      '#scThemePanel.vis .stp-box{transform:none}'+
      '.stp-body{position:relative;z-index:1;padding:14px 16px 16px}'+
      '.stp-head{display:flex;align-items:center;gap:8px;font-weight:700;font-size:15px;margin-bottom:12px}'+
      '.stp-head .material-symbols-outlined{font-size:20px}.stp-head .stp-x{margin-left:auto;background:var(--ui-chip);border:none;color:var(--ui-muted);cursor:pointer;border-radius:50%;width:30px;height:30px;padding:0;display:flex;align-items:center;justify-content:center;transition:background .15s}.stp-head .stp-x:hover{background:var(--ui-chip);filter:brightness(.94)}'+
      '.stp-t{font-size:11px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;color:var(--ui-muted);margin:12px 0 6px}'+
      '.stp-seg{display:flex;gap:6px}.stp-seg button{flex:1;padding:8px 0;border-radius:10px;border:1px solid var(--ui-divider);background:var(--ui-card);color:var(--ui-text);font:inherit;font-size:13px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px}'+
      '.stp-seg button.on,.stp-sw.on,.stp-rb.on{border-color:var(--ui-link);box-shadow:0 0 0 2px var(--ui-link)}'+
      '.stp-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}'+
      '.stp-sw{border:1px solid var(--ui-divider);background:var(--ui-card);color:var(--ui-text);border-radius:12px;padding:8px 4px;cursor:pointer;font:inherit;font-size:12px;display:flex;flex-direction:column;align-items:center;gap:4px}'+
      '.stp-dot{width:26px;height:26px;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(0,0,0,.18)}.stp-sw small{font-size:10px;color:var(--ui-muted)}'+
      '.stp-rb{margin-top:8px;width:100%;padding:9px;border-radius:12px;border:1px solid var(--ui-divider);background:var(--ui-card);color:var(--ui-text);font:inherit;font-size:13px;font-weight:600;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px}'+
      '.stp-rb i{width:60px;height:12px;border-radius:6px;background:linear-gradient(90deg,#f44336,#ff9800,#ffeb3b,#4caf50,#2196f3,#9c27b0)}'+
      '.stp-css{display:flex;gap:6px;flex-wrap:wrap;width:50%}.stp-css button{padding:7px 10px;border-radius:10px;border:1px solid var(--ui-divider);background:var(--ui-card);color:var(--ui-text);font:inherit;font-size:12px;cursor:pointer}.stp-css button.on{border-color:var(--ui-link);box-shadow:0 0 0 2px var(--ui-link)}'+
      '.stp-note{font-size:11px;color:var(--ui-muted);margin-top:6px;width:50%}'+
      '#scThemeImg{position:absolute;right:-4%;bottom:-4px;width:220%;max-width:none;height:auto;display:block;margin:0;padding:0;border:0;background:none;pointer-events:none;z-index:0;user-select:none}'+
      '.stp-pad{height:130px}';
    document.head.appendChild(s);
  }
  function imgFilter(){
    const a=prefs.accent, d=isDark();
    if(prefs.css||a==='rainbow') return '';
    const A=ACC[a]; if(!A) return '';
    if(A.special==='black') return d?'grayscale(1) brightness(.6) contrast(1.15)':'grayscale(1) brightness(.28) contrast(1.2)';
    if(A.special==='white') return 'grayscale(1) brightness(3) drop-shadow(0 0 1px rgba(0,0,0,.55))';
    return A.img&&A.img!=='none'?A.img:'';
  }
  function applyCss(){
    let el=document.getElementById('sc-theme-custom-css');
    if(!prefs.css){ if(el) el.remove(); return; }
    if(!el){ el=document.createElement('style'); el.id='sc-theme-custom-css'; document.head.appendChild(el); }
    el.textContent=prefs.css;
  }
  function apply(){
    if(!document.body) return;
    ensureStyle(); stopRainbow(); clearVars(); applyCss();
    if(window.SCToggles) SCToggles.sync();
    if(window.SCModals) SCModals.sync();
    syncArt();
    const a=prefs.accent; syncBloom(); schedDel();
    if(!prefs.css){
      if(a==='rainbow') startRainbow();
      else if(ACC[a]){
        const A=ACC[a], d=isDark();
        if(!A.def){ setPal(A.h,A.sat,d?A.ld:A.l,A.on||'#fff'); body().setAttribute('data-sc-accent',a);
          /* other UI colours (file badges, translate, status, delete…) get this skin's own version: hues compressed toward the accent; special skins keep hues but mute them */
          const st=root().style, mono=!!A.special, k=mono?1:.35, ah=A.h>180?A.h-360:A.h;
          st.setProperty('--sc-hk',k); st.setProperty('--sc-rb',mono?0:ah*(1-k)); st.setProperty('--sc-rs',mono?.42:Math.min(A.sat,1)); st.setProperty('--sc-rl',(mono?(d?6:-4):(d?A.ld:A.l)*.5)+'%'); }
        setText(A.tx[d?'d':'l']);
      }
    }
    const i=document.getElementById('scThemeImg'); if(i&&a!=='rainbow') i.style.filter=imgFilter();
    if(window._scThemeIcon) _scThemeIcon();
    if(panel&&panel.classList.contains('open')) renderBody();
  }
  /* the blue artwork is the one verified-only part; its file is only requested for verified users */
  function syncArt(){
    const i=document.getElementById('scThemeImg'), p=panel&&panel.querySelector('.stp-pad');
    if(i){ if(isVer&&!i.getAttribute('src')) i.src=IMG; i.style.display=isVer?'block':'none'; }
    if(p) p.style.display=isVer?'':'none';
  }
  function setVerified(v){
    if(isVer===v) return;
    isVer=v; try{ localStorage.setItem(VK,v?'1':'0'); }catch(e){}
    syncArt();
  }
  function setMode(dark){
    document.body.classList.toggle('dark',dark); document.documentElement.classList.toggle('dark',dark);
    document.cookie='toolsuite_theme='+(dark?'dark':'light')+';path=/;max-age=31536000;SameSite=Lax';
    if(typeof vhFixSelectStyle==='function') vhFixSelectStyle();
    apply();
  }
  function renderBody(){
    const box=panel.querySelector('.stp-body'); const d=isDark(), a=prefs.accent, hasCss=!!prefs.css;
    const sw=Object.keys(ACC).map(k=>{const A=ACC[k]; return '<button class="stp-sw'+(!hasCss&&a===k?' on':'')+'" onclick="SCTheme.accent(\''+k+'\')"><span class="stp-dot" style="background:linear-gradient(135deg,'+A.c[0]+','+A.c[1]+')"></span>'+A.n+'<small>'+A.s+'</small></button>';}).join('');
    box.innerHTML=
      '<div class="stp-head"><span class="material-symbols-outlined">brush</span>Theme<button class="stp-x" onclick="SCTheme.close()" aria-label="Close"><span class="material-symbols-outlined">close</span></button></div>'+
      '<div class="stp-t">Main theme</div><div class="stp-seg"><button class="'+(!d?'on':'')+'" onclick="SCTheme.mode(false)"><span class="material-symbols-outlined" style="font-size:18px">light_mode</span>Light</button><button class="'+(d?'on':'')+'" onclick="SCTheme.mode(true)"><span class="material-symbols-outlined" style="font-size:18px">dark_mode</span>Dark</button></div>'+
      '<div class="stp-t">Accent</div><div class="stp-grid">'+sw+'</div>'+
      '<button class="stp-rb'+(!hasCss&&a==='rainbow'?' on':'')+'" onclick="SCTheme.accent(\'rainbow\')"><i></i>Rainbow</button>'+
      (a!=='rainbow'?'<div class="stp-tog'+(prefs.bloom?' on':'')+'"><span>Rainbow bloom<br><small style="font-weight:400;color:var(--ui-muted)">Rainbow glow around your cursor or touch</small></span><label class="toggle-switch"><input type="checkbox"'+(prefs.bloom?' checked':'')+' onchange="SCTheme.bloom()"><span class="toggle-slider"></span></label></div>':'')+
      ((a==='rainbow'||prefs.bloom)?'<div class="stp-t">Rainbow palette</div><div class="stp-pal">'+Object.keys(PAL).map(k=>'<button class="'+(prefs.palette===k?'on':'')+'" onclick="SCTheme.palette(\''+k+'\')"><i style="background:linear-gradient(90deg,'+palStops(PAL[k],6)+')"></i>'+PAL[k].n+'</button>').join('')+'</div>':'')+
      '<div class="stp-t">Toggles</div><button class="stp-rb" onclick="SCToggles.open()"><span class="material-symbols-outlined" style="font-size:18px">toggle_on</span>Animated toggles</button>'+
      '<div class="stp-t">Modals</div><button class="stp-rb" onclick="SCModals.open()"><span class="material-symbols-outlined" style="font-size:18px">layers</span>Modal styles</button>'+
      '<div class="stp-t">Loading screen</div><button class="stp-rb" onclick="SCLoaders.open()"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9"/></svg>Loading animation</button>'+
      '<div class="stp-t">Custom CSS</div><div class="stp-css"><button class="'+(hasCss?'on':'')+'" onclick="SCTheme.pick()">'+(hasCss?'Replace CSS':'Upload CSS')+'</button>'+(hasCss?'<button onclick="SCTheme.clearCss()">Remove</button>':'')+'</div>'+
      '<div class="stp-note">'+(hasCss?'Custom CSS is overriding everything.':'Overrides the theme and accent.')+'</div>'+
      '<div class="stp-pad"></div>';
    syncArt();
    const i=document.getElementById('scThemeImg'); if(i) i.style.filter=a==='rainbow'&&!hasCss?i.style.filter:imgFilter();
  }
  function build(){
    if(panel) return;
    ensureStyle();
    panel=document.createElement('div'); panel.id='scThemePanel';
    panel.innerHTML='<div class="stp-box" role="dialog" aria-label="Theme Panel"><div class="stp-body"></div><img id="scThemeImg" alt="" draggable="false" style="display:none"/></div>';
    panel.addEventListener('mousedown',e=>{ if(e.target===panel) close(); });
    document.body.appendChild(panel);
  }
  function open(){
    if(typeof _closeAllOverlays==='function') _closeAllOverlays('scThemePanel');
    build(); renderBody(); panel.classList.add('open');
    requestAnimationFrame(()=>requestAnimationFrame(()=>panel.classList.add('vis')));
    const i=document.getElementById('scThemeImg'); if(i&&prefs.accent!=='rainbow') i.style.filter=imgFilter();
  }
  function close(){
    if(!panel||!panel.classList.contains('open')) return;
    panel.classList.remove('vis'); setTimeout(()=>panel&&panel.classList.remove('open'),200);
  }
  async function check(){
    if(busy) return; busy=true;
    try{
      const u=gu();
      if(!u||!u.email){ if(Date.now()-t0>8000) setVerified(false); return; }
      const r=await fetch(SU_URL+'?t='+Date.now(),{cache:'no-store'}); if(!r.ok) return;
      const ok=hasVerified(entryFor(await r.json(),u.email));
      setVerified(ok);
    }catch(e){}
    finally{ busy=false; }
  }
  const api={
    verified:()=>isVer, open, close,
    mode:setMode,
    accent(k){ prefs.accent=k; prefs.css=''; save(); apply(); renderBody(); },
    pick(){ const f=document.createElement('input'); f.type='file'; f.accept='.css,text/css'; f.onchange=()=>{ const file=f.files[0]; if(!file) return; const r=new FileReader(); r.onload=()=>{ prefs.css=String(r.result||''); save(); apply(); renderBody(); }; r.readAsText(file); }; f.click(); },
    clearCss(){ prefs.css=''; save(); apply(); renderBody(); },
    bloom(){ prefs.bloom=!prefs.bloom; save(); apply(); renderBody(); },
    palette(k){ if(!PAL[k]) return; prefs.palette=k; save(); apply(); renderBody(); },
    check,
    modalStyle:()=>prefs.modal,
    setModalStyle(k){ prefs.modal=k; save(); if(window.SCModals) SCModals.sync(); }
  };
  const boot=()=>{ apply(); setTimeout(check,1500); setInterval(check,5000); try{ new MutationObserver(schedDel).observe(document.body,{childList:true,subtree:true}); }catch(e){} };
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot); else boot();
  document.addEventListener('keydown',e=>{ if(e.key==='Escape') close(); });
  return api;
})();
