/* ═══════════════════════════════════════════════════════════════════════
   SUGARCANE ADD-ON RUNTIME
   Reads the same-origin library created by app.html. Enabled add-ons are
   loaded before the editor is revealed, so their changes are immediately
   present. A full reload is used when the library changes because CSS,
   markup, and arbitrary add-on JS may all have side effects.
═══════════════════════════════════════════════════════════════════════ */
window.SugarcaneAddons = (function(){
  const LIST_KEY = 'sugarcane_addons';
  const ENABLED_KEY = 'sugarcane_addons_enabled';
  const REVISION_KEY = 'sugarcane_addons_revision';
  let applied = [];
  let loadingPromise = null;
  let lastRevision = null;

  function enabled(){ return localStorage.getItem(ENABLED_KEY) === 'true'; }
  function list(){ try { return JSON.parse(localStorage.getItem(LIST_KEY) || '[]') || []; } catch(e){ return []; } }
  function setStatus(text){ const el=document.getElementById('loadingAddonText'); if(el) el.textContent=text||''; }
  function abs(url){
    try{
      const u=new URL(url, location.href);
      if(u.protocol!=='http:' && u.protocol!=='https:') return '';
      return u.href;
    }catch(e){ return ''; }
  }
  function addNode(node){ if(node) { node.dataset.sugarcaneAddon='true'; applied.push(node); } return node; }
  async function fetchText(url){
    const r=await fetch(url, {cache:'no-cache'});
    if(!r.ok) throw new Error('HTTP '+r.status);
    return await r.text();
  }
  async function applyOne(addon, index, total){
    setStatus('Loading add-on: ' + (addon.name || 'Untitled') + ' (' + index + '/' + total + ')');
    const group = [];
    if(addon.css){
      const href=abs(addon.css);
      if(href){
        const link=document.createElement('link'); link.rel='stylesheet'; link.href=href; link.dataset.sugarcaneAddon=addon.id; document.head.appendChild(link); group.push(link); applied.push(link);
        await new Promise(resolve=>{ let done=false; const finish=()=>{if(done)return;done=true;resolve();}; link.addEventListener('load',finish,{once:true}); link.addEventListener('error',finish,{once:true}); setTimeout(finish,5000); });
      }
    }
    if(addon.html){
      const url=abs(addon.html);
      if(url){
        const html=await fetchText(url);
        const holder=document.createElement('div');
        holder.dataset.sugarcaneAddon=addon.id;
        holder.innerHTML=html;
        while(holder.firstChild){ const node=holder.firstChild; document.body.appendChild(node); group.push(node); applied.push(node); }
      }
    }
    if(addon.js){
      const src=abs(addon.js);
      if(src){
        await new Promise((resolve,reject)=>{
          const script=document.createElement('script');
          script.src=src; script.async=false; script.dataset.sugarcaneAddon=addon.id;
          script.onload=()=>{ applied.push(script); resolve(); };
          script.onerror=()=>reject(new Error('Could not load JavaScript')); document.body.appendChild(script);
        });
      }
    }
    return group;
  }
  function rollbackApplied(){
    for(const node of applied.splice(0).reverse()) { try{ node.remove(); }catch(e){} }
  }
  async function load(){
    if(loadingPromise) return loadingPromise;
    loadingPromise=(async()=>{
      // Wait until the whole editor DOM exists so add-on HTML/JS can safely
      // target Sugarcane elements regardless of where this loader sits in the document.
      if(document.readyState === 'loading') await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, {once:true}));
      setStatus('Checking add-ons…');
      lastRevision=localStorage.getItem(REVISION_KEY)||'';
      if(!enabled()) { setStatus(''); return []; }
      const addons=list().filter(a=>a && a.enabled);
      if(!addons.length){ setStatus(''); return []; }
      const loaded=[];
      for(let i=0;i<addons.length;i++){
        try{ await applyOne(addons[i],i+1,addons.length); loaded.push(addons[i]); }
        catch(e){ console.error('[Sugarcane Add-on]', addons[i]?.name, e); setStatus('Add-on failed: '+(addons[i]?.name||'Untitled')); }
      }
      if(loaded.length) setStatus('Loaded '+loaded.length+' add-on'+(loaded.length===1?'':'s'));
      else setStatus('');
      return loaded;
    })();
    return loadingPromise;
  }
  function installStorageListener(){
    window.addEventListener('storage', e=>{
      if(e.key===ENABLED_KEY || e.key===LIST_KEY || e.key===REVISION_KEY){
        // A reload is intentional: it guarantees add-on JS side-effects are gone.
        location.reload();
      }
    });
  }
  installStorageListener();
  return {load,enabled,list,rollbackApplied,get applied(){return applied.slice();}};
})();
window.__sugarcaneAddonReady = window.SugarcaneAddons.load();

// Never allow an unreachable add-on asset to trap Sugarcane on the loading screen.
// Failed or slow add-ons are skipped and the editor is allowed to continue.
// Also enforces a minimum visible time for the loading screen so it never just flashes.
/* ── Loading-screen tips ─────────────────────────────────────────────
   Fetched from sceditortips.txt (one tip per line). If they can't be
   loaded, neither the tips nor the Hide/Show button are displayed. */
(function(){
  const URL_ = 'https://mahi902.github.io/Oryn/data/text/sceditortips.txt';
  const KEY = 'sc_hide_tips';
  const tipEl = document.getElementById('scTip');
  const btn = document.getElementById('scTipToggle');
  const screen = document.getElementById('loadingScreen');
  if (!tipEl || !btn || !screen) return;
  let tips = [], last = -1, timer = null;
  const hidden = () => { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } };
  const setHidden = v => { try { v ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY); } catch (e) {} };
  function pick() {
    if (tips.length < 2) return tips[0] || '';
    let i; do { i = Math.floor(Math.random() * tips.length); } while (i === last);
    last = i; return tips[i];
  }
  function showTip() {
    if (screen.style.display === 'none') { clearInterval(timer); timer = null; return; }
    tipEl.classList.remove('show');
    setTimeout(() => { tipEl.textContent = pick(); tipEl.classList.add('show'); }, 250);
  }
  function apply() {
    const h = hidden();
    btn.textContent = h ? 'Show tips' : 'Hide tips';
    clearInterval(timer); timer = null;
    if (h) { tipEl.style.display = 'none'; tipEl.classList.remove('show'); return; }
    tipEl.style.display = 'block';
    tipEl.textContent = pick(); requestAnimationFrame(() => tipEl.classList.add('show'));
    timer = setInterval(showTip, 4000);
  }
  btn.addEventListener('click', () => { setHidden(!hidden()); apply(); });
  const ctrl = ('AbortController' in window) ? new AbortController() : null;
  const to = setTimeout(() => { try { ctrl && ctrl.abort(); } catch (e) {} }, 5000);
  fetch(URL_, ctrl ? { signal: ctrl.signal, cache: 'force-cache' } : { cache: 'force-cache' })
    .then(r => { if (!r.ok) throw 0; return r.text(); })
    .then(t => {
      clearTimeout(to);
      tips = t.split(/\r?\n/).map(x => x.trim()).filter(x => x && x[0] !== '#');
      if (!tips.length) return;
      btn.style.display = 'block';
      apply();
    })
    .catch(() => { clearTimeout(to); /* silently skip: no tips, no button */ });
})();
const MIN_LOADING_SCREEN_MS = 2000;
const __loadingScreenShownAt = Date.now();
function waitForSugarcaneAddons(){
  const addonPromise = Promise.resolve(window.__sugarcaneAddonReady).catch(err => {
    console.error('[Sugarcane Add-on] startup error', err);
    return [];
  });
  const addonsSettled = Promise.race([
    addonPromise,
    new Promise(resolve => setTimeout(() => {
      console.warn('[Sugarcane Add-on] startup timed out; continuing without waiting further');
      resolve([]);
    }, 12000))
  ]);
  return addonsSettled.then(result => {
    const elapsed = Date.now() - __loadingScreenShownAt;
    if (document.documentElement.classList.contains('sc-fast')) return result;   // no minimum loading time on fast pages
    const remaining = MIN_LOADING_SCREEN_MS - elapsed;
    if (remaining <= 0) return result;
    return new Promise(resolve => setTimeout(() => resolve(result), remaining));
  });
}
