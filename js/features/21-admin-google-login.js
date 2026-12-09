
/* v150 — SCAdmin: Google login + su.json "Admin" role gates Admin Ability */
window.SCAdmin=(function(){
  const SU_URL='https://mahi902.github.io/Oryn/data/json/su.json';
  let state={status:'nologin',msg:'Sign in with Google to use Admin Ability.'}, busy=null, sel='', open=false, lastEmail='', wasAdmin=false, lastTry=0;
  const E=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const gu=()=>(typeof _googleUser!=='undefined')?_googleUser:null;
  const getBadge=()=>{try{return localStorage.getItem('scAdminBadge')==='public';}catch(e){return false;}};
  const setBadgeLS=v=>{try{localStorage.setItem('scAdminBadge',v?'public':'hidden');}catch(e){}};
  const C=()=>window.SCCollab;
  function rolesOf(x){let r=x&&(x.roles!=null?x.roles:x.role);if(r==null)return[];return(Array.isArray(r)?r:String(r).split(',')).map(v=>String(v).trim().toLowerCase());}
  function findEntry(data,email){
    email=email.toLowerCase();
    if(Array.isArray(data)) return data.find(u=>u&&String(u.email||'').toLowerCase()===email);
    if(data&&Array.isArray(data.users)) return findEntry(data.users,email);
    if(data&&typeof data==='object'){ for(const k in data){ if(k.toLowerCase()===email){ const v=data[k]; return typeof v==='object'&&!Array.isArray(v)?v:{roles:v}; } } }
    return null;
  }
  async function checkEmail(email){
    if(!email) return false;
    try{ const r=await fetch(SU_URL+'?t='+Date.now(),{cache:'no-store'}); if(!r.ok) return false;
      const e=findEntry(await r.json(),email); return !!e&&rolesOf(e).includes('admin'); }catch(e){ return false; }
  }
  async function verify(force){
    if(state.status==='admin'&&!force) return true;
    if(busy) return busy;
    busy=(async()=>{
      const u=gu();
      if(!u||!u.email){ state={status:'nologin',msg:'Sign in with Google to use Admin Ability.'}; return false; }
      lastTry=Date.now(); state={status:'checking',msg:'Verifying…'}; render();
      try{
        const r=await fetch(SU_URL+'?t='+Date.now(),{cache:'no-store'});
        if(!r.ok) throw new Error('HTTP '+r.status);
        const entry=findEntry(await r.json(),u.email);
        if(!entry){ state={status:'denied',msg:'Your email is not listed.'}; wasAdmin=false; return false; }
        if(!rolesOf(entry).includes('admin')){ state={status:'denied',msg:'Your account does not have the Admin role.'}; wasAdmin=false; return false; }
        state={status:'admin',msg:'Verified admin: '+u.email}; lastEmail=u.email; wasAdmin=true;
        try{ C().refreshPresence(); }catch(e){}
        return true;
      }catch(e){ state={status:'error',msg:'Could not verify admin list ('+e.message+').'}; return false; }
    })();
    const ok=await busy; busy=null; render(); return ok;
  }
  async function require_(){
    const ok=await verify(false);
    if(!ok&&typeof showToast==='function') showToast(state.msg||'Admin verification failed','error');
    return ok;
  }
  function peerList(){
    const c=C(); if(!c||!c._peerList) return [];
    const me=c._myId();
    return c._peerList().sort((a,b)=>(a.id===me?-1:b.id===me?1:0)||String(a.name||'Guest').localeCompare(String(b.name||'Guest')));
  }
  function nameOf(id){ const c=C(); const p=c&&c._peer?c._peer(id):null; return p?(p.name||'Guest'):''; }
  let colOpen=false;
  function renderCollab(){
    const sec=document.getElementById('adminCollabSbSection'); if(!sec) return;
    const keep=state.status==='admin'||(state.status==='checking'&&wasAdmin);
    sec.style.display=keep?'':'none';
    if(!keep){ colOpen=false; const d=document.getElementById('scAdminColDropdown'); if(d) d.classList.remove('open'); const h=document.getElementById('scAdminColChev'); if(h) h.classList.remove('open'); return; }
    if(!colOpen) return;
    const box=document.getElementById('scAdminCollabBox'); if(!box) return;
    const ae=document.activeElement; if(ae&&ae.tagName==='INPUT'&&box.contains(ae)) return;
    const c=C();
    if(!c||!c._inSession||!c._inSession()){ box.innerHTML='<div class="sc-hint">Host or join a Collab session to use these options.</div>'; return; }
    const s=c._admCollabState();
    if(!s){ box.innerHTML='<div class="sc-hint">Loading…</div>'; c._admCollab('state'); return; }
    const tg=(on,k)=>`<label class="toggle-switch"><input type="checkbox" ${on?'checked':''} onchange="SCAdmin.cx('${k}',this.checked)"/><span class="toggle-slider"></span></label>`;
    const pend=(s.pending||[]).map(p=>`<div class="sc-acx-row"><span class="sc-acx-name">${E(p.name||'Guest')}</span><button onclick="SCAdmin.cx('approve',{id:'${E(p.id)}'})">✓</button><button class="d" onclick="SCAdmin.cx('deny',{id:'${E(p.id)}'})">✕</button></div>`).join('')||'<div class="sc-hint">None pending.</div>';
    const ppl=(s.people||[]).map(p=>`<div class="sc-acx-row"><span class="sc-acx-name">${E(p.name)}${p.admin?' <span class="sc-admin-badge">ADMIN</span>':''}</span><button onclick="SCAdmin.cx('kick',{id:'${E(p.id)}'})">Kick</button><button class="d" onclick="SCAdmin.cx('ban',{id:'${E(p.id)}'})">Ban</button></div>`).join('')||'<div class="sc-hint">No one else is here.</div>';
    const st=s.st||{};
    box.innerHTML=`<div class="sc-acx-h">Join requests</div>${pend}
      <div class="sc-acx-h">People</div>${ppl}
      <div class="sc-acx-h">Session settings</div>
      <div class="sc-acx-row"><span class="sc-acx-name">Require password</span>${tg(st.pw,'pwOn')}</div>
      ${st.pw?`<div class="sc-acx-row"><span class="sc-acx-name">Code</span><input type="text" maxlength="4" value="${E(st.code||'')}" onchange="SCAdmin.cx('pwVal',{v:this.value})"/></div>`:''}
      <div class="sc-acx-row"><span class="sc-acx-name">Require approval to join</span>${tg(st.appr,'appr')}</div>
      <div class="sc-acx-row"><span class="sc-acx-name">Allow add-ons</span>${tg(st.addons,'addons')}</div>
      <div class="sc-acx-row"><span class="sc-acx-name">Chat cooldown (sec)</span><input type="text" value="${E(st.cd||0)}" onchange="SCAdmin.cx('cd',{v:this.value})"/></div>`;
  }
  function syncPageSrcBtn(){ const b=document.getElementById('scPageSrcBtn'); const ok=state.status==='admin'||(state.status==='checking'&&wasAdmin); if(b) b.style.display=ok?'':'none'; }
  function render(){ try{ syncPageSrcBtn(); }catch(e){}
    renderCollab();
    const sec=document.getElementById('adminAbilitySbSection');
    const keep=state.status==='admin'||(state.status==='checking'&&wasAdmin);
    if(sec) sec.style.display=keep?'':'none';
    if(!keep){ open=false; const dd=document.getElementById('scAdminDropdown'); if(dd) dd.classList.remove('open'); const ch=document.getElementById('scAdminChev'); if(ch) ch.classList.remove('open'); }
    const box=document.getElementById('scAdminBox'); if(!box) return;
    if(sel&&!nameOf(sel)) sel='';
    const col=state.status==='admin'?'hsl(calc(123.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(46.2% * var(--sc-rs,1)) calc(33.5% + var(--sc-rl,0%)))':(state.status==='checking'?'#888':'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))');
    const isAdm=state.status==='admin'||(state.status==='checking'&&wasAdmin);
    const inRoom=!!(C()&&peerList().length);
    box.innerHTML=`<div class="sc-admin-status" style="color:${col}">${E(state.msg)}</div>
      <button onclick="SCAdmin.verify(true)" ${state.status==='checking'?'disabled':''}>${isAdm?'Re-verify':'Verify admin'}</button>
      ${isAdm?`<div class="sc-cfg-toggle" style="margin:6px 0 10px;display:flex;align-items:center;justify-content:space-between;font-size:12px;"><span>Show permanent Admin badge</span><label class="toggle-switch"><input type="checkbox" ${getBadge()?'checked':''} onchange="SCAdmin.setBadge(this.checked)"/><span class="toggle-slider"></span></label></div>
      <span class="sc-cfg-label">User</span>
      <button class="sc-admin-pick" onclick="SCAdmin.openChooser()" ${inRoom?'':'disabled'}>${sel?E(nameOf(sel)):(inRoom?'Choose a user…':'Join a Collab session first')}</button>
      <button onclick="SCAdmin.editPerms()" ${sel?'':'disabled'}>Edit permissions</button>`:''}`;
  }
  function ensureChooser(){
    let m=document.getElementById('scAdminChooser'); if(m) return m;
    m=document.createElement('div'); m.className='modal'; m.id='scAdminChooser';
    m.innerHTML='<div class="mbox fc-box"><div class="fc-header"><span class="fc-title mtitle">Choose User</span><button class="mclose" onclick="SCAdmin.closeChooser()" aria-label="Close"><span class="material-symbols-outlined">close</span></button></div><div class="fc-search-row"><input class="fc-search-inp" id="scAdminSearch" type="text" placeholder="Search users…" autocomplete="off" oninput="SCAdmin.filter(this.value)"/></div><div class="fc-list" id="scAdminList"></div></div>';
    document.body.appendChild(m); return m;
  }
  function fillList(q){
    const el=document.getElementById('scAdminList'); if(!el) return;
    q=(q||'').trim().toLowerCase(); const me=C()._myId();
    const rows=peerList().filter(p=>!q||String(p.name||'Guest').toLowerCase().includes(q));
    el.innerHTML=rows.length?rows.map(p=>`<div class="fc-font-item ${p.id===sel?'selected':''}" onclick="SCAdmin.choose('${E(p.id)}')"><span class="fc-font-name">${E(p.name||'Guest')}${p.id===me?' (you)':''}</span>${p.admin?'<span class="sc-admin-badge">ADMIN</span>':''}</div>`).join(''):'<div class="sc-hint">No one matches that name.</div>';
  }
  return{
    isAdmin:()=>state.status==='admin', syncPageSrcBtn, verify, require:require_, render, renderCollab, checkEmail, email:()=>lastEmail,
    colToggle(){ colOpen=!colOpen; document.getElementById('scAdminColDropdown').classList.toggle('open',colOpen); document.getElementById('scAdminColChev').classList.toggle('open',colOpen); if(colOpen){ const c=C(); if(c&&c._inSession&&c._inSession()&&!c._isHost()) c._admCollab('state'); renderCollab(); } },
    async cx(k,v){
      if(!(await require_())) return;
      const c=C(); if(!c||!c._admCollab) return;
      let cmd=k, p={};
      if(k==='approve'||k==='deny'||k==='kick'||k==='ban'){ p=v||{}; if(k==='ban'&&!confirm('Ban this user from the session?')) return; }
      else if(typeof v==='boolean'){ p={v}; }
      else { p=v||{}; }
      if(!c._admCollab(cmd,p)&&typeof showToast==='function') showToast('Not connected to the session','error');
      setTimeout(renderCollab,150);
    },
    badgePublic:()=>state.status==='admin'&&getBadge(),
    autoVerify(){ const u=gu(); if(u&&u.email){ if(state.status==='nologin'||(state.status==='error'&&Date.now()-lastTry>15000)) verify(false); else if(state.status==='admin'&&lastEmail&&u.email!==lastEmail){ state={status:'nologin',msg:''}; verify(false); } } else if(state.status!=='nologin'){ wasAdmin=false; state={status:'nologin',msg:'Sign in with Google to use Admin Ability.'}; try{ C().refreshPresence(); }catch(e){} render(); } },
    toggle(){ open=!open; document.getElementById('scAdminDropdown').classList.toggle('open',open); document.getElementById('scAdminChev').classList.toggle('open',open); if(open){ render(); if(state.status==='nologin'&&gu()&&gu().email) verify(false); } },
    openChooser(){ const m=ensureChooser(); const inp=document.getElementById('scAdminSearch'); inp.value=''; fillList(''); if(typeof openMdl==='function') openMdl('scAdminChooser'); else m.classList.add('open'); setTimeout(()=>inp.focus(),120); },
    closeChooser(){ if(typeof closeMdl==='function') closeMdl('scAdminChooser'); else document.getElementById('scAdminChooser').classList.remove('open'); },
    filter(q){ fillList(q); },
    choose(id){ sel=id; this.closeChooser(); render(); },
    async editPerms(){ if(!sel) return; if(await require_()) window.SCCtl.open(sel); },
    setBadge(v){ if(state.status!=='admin') return; setBadgeLS(v); try{ C().refreshPresence(); }catch(e){} if(typeof showToast==='function') showToast(v?'Admin badge is now visible to everyone':'Admin badge hidden','info'); }
  };
})();
setTimeout(()=>{ try{ SCAdmin.autoVerify(); }catch(e){} },1500);
setInterval(()=>{ try{ const c=window.SCCollab; const d=document.getElementById('scAdminColDropdown'); if(d&&d.classList.contains('open')&&c&&c._inSession&&c._inSession()){ if(!c._isHost()) c._admCollab('state'); SCAdmin.renderCollab(); } }catch(e){} },2500);
setInterval(()=>{ try{ const A=window.SCAdmin; const u=(typeof _googleUser!=='undefined')?_googleUser:null; A.autoVerify(); A.render(); }catch(e){} },4000);
