/*! Oryn Chooser: drop-in choosers in the sceditor style.
    <script src="oryn-chooser.js"></script>  then add data-oc to a field.
    The native field stays as the value holder, so .value, input and change keep working.
    data-oc on <select> (data-oc="segmented" or "list"), input color | file | datetime-local.
    OrynChooser.enhance(root) upgrades fields added later; el.ocSync() after setting .value in code. */
(function(){
'use strict';
const AC='hsl(var(--sc-h,210) calc(78.7% * var(--sc-s,1)) 46.1%)';
const CSS=`
.oc{--ac:${AC};--tint:hsl(var(--sc-h,210) calc(86% * var(--sc-s,1)) 94.5%);--bg:#fff;--soft:#fafafa;--ln:#e0e0e0;--tx:#333;--mu:#888;position:relative;font:12px/1.35 inherit;font-family:inherit;color:var(--tx)}
body.dark .oc{--tint:hsl(var(--sc-h,210) calc(38% * var(--sc-s,1)) 18%);--bg:#1a1a1a;--soft:#252525;--ln:#333;--tx:#ddd;--mu:#888}
.oc button,.oc input{font:inherit;color:inherit;box-sizing:border-box}
.oc button{cursor:pointer;background:var(--soft);border:1px solid var(--ln);border-radius:8px;padding:8px 10px}
.oc button:hover{border-color:var(--ac)}
.oc :focus-visible{outline:2px solid var(--ac);outline-offset:1px}
.oc .oc-main{width:100%;display:flex;align-items:center;gap:8px;text-align:left}
.oc-main span:first-of-type{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.oc-pop{border:1px solid var(--ln);border-radius:8px;background:var(--bg);margin-top:4px;padding:6px}
.oc-pop[hidden]{display:none}
.oc input[type=text],.oc input[type=search],.oc input[type=time]{width:100%;background:var(--bg);border:1px solid var(--ln);border-radius:7px;padding:7px 10px;margin-bottom:6px}
.oc-list{max-height:180px;overflow:auto}
.oc .oc-list button{display:block;width:100%;text-align:left;border:0;border-radius:6px;background:none}
.oc .oc-list button:hover,.oc .oc-list button[aria-pressed=true]{background:var(--tint)}
.oc-seg{display:flex;gap:5px}
.oc .oc-seg button{flex:1;border-width:2px;font-weight:600}
.oc .oc-seg button[aria-pressed=true]{border-color:var(--ac);background:var(--tint);color:var(--ac)}
.oc-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center}
.oc .oc-grid button{padding:0;height:26px}
.oc .oc-grid button[aria-pressed=true]{outline:2px solid var(--ac);font-weight:700}
.oc-sw{width:18px;height:18px;border-radius:50%;border:1px solid var(--ln)}
.oc-nav{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
body[data-sc-modal] .oc{--soft:rgba(255,255,255,.45);--ln:rgba(60,70,90,.18)}
body.dark[data-sc-modal] .oc{--soft:rgba(255,255,255,.08);--ln:rgba(255,255,255,.14);--mu:#d3d8e2}
@media (prefers-reduced-transparency:no-preference){
body[data-sc-modal=blur] .oc-pop{background:rgba(255,255,255,.66);-webkit-backdrop-filter:blur(22px) saturate(1.4);backdrop-filter:blur(22px) saturate(1.4)}
body.dark[data-sc-modal=blur] .oc-pop{background:rgba(24,26,32,.64)}
body[data-sc-modal=glass] .oc-pop{background:rgba(255,255,255,.3);border-color:rgba(255,255,255,.45);border-radius:16px;box-shadow:inset 1.5px 1.5px 1px -.5px rgba(255,255,255,.95),inset -1.5px -1.5px 1px -.5px rgba(255,255,255,.65),0 2px 6px rgba(0,0,0,.14),0 10px 24px -8px rgba(10,25,55,.3);-webkit-backdrop-filter:blur(7px) saturate(1.8);backdrop-filter:blur(2px) saturate(1.9) brightness(1.06)}
body.dark[data-sc-modal=glass] .oc-pop{background:rgba(16,18,24,.54);border-color:rgba(255,255,255,.22)}
body[data-sc-modal=glass] .oc>button,body[data-sc-modal=glass] .oc-seg button{box-shadow:inset 1px 1px 0 rgba(255,255,255,.55),inset -1px -1px 0 rgba(255,255,255,.3)}
}`;
const svg=d=>`<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const DOWN=svg('m6 9 6 6 6-6'),UP=svg('M12 16V4m-5 5 5-5 5 5M5 20h14'),PREV=svg('m15 6-6 6 6 6'),NEXT=svg('m9 6 6 6-6 6');
const el=(t,c,txt)=>{const e=document.createElement(t);if(c)e.className=c;if(t==='button')e.type='button';if(txt!=null)e.textContent=txt;return e};
const emit=s=>['input','change'].forEach(n=>s.dispatchEvent(new Event(n,{bubbles:true})));
const press=(b,on)=>b.setAttribute('aria-pressed',on);

function popup(wrap,draw){
  const main=el('button','oc-main'),label=el('span'),pop=el('div','oc-pop');
  main.append(label);main.insertAdjacentHTML('beforeend',DOWN);pop.hidden=true;
  const toggle=open=>{pop.hidden=!open;main.setAttribute('aria-expanded',open);if(open)draw(pop,close)};
  const close=()=>{toggle(false);main.focus()};
  main.onclick=()=>toggle(pop.hidden);
  wrap.onkeydown=e=>{if(e.key==='Escape'&&!pop.hidden){e.stopPropagation();close()}};
  document.addEventListener('pointerdown',e=>{if(!wrap.contains(e.target))toggle(false)});
  main.setAttribute('aria-expanded',false);wrap.append(main,pop);
  return {main,label};
}

const make={
  segmented(s,w){
    const row=el('div','oc-seg');w.append(row);
    return ()=>row.replaceChildren(...[...s.options].map(o=>{const b=el('button','',o.text);b.disabled=o.disabled;press(b,o.selected);
      b.onclick=()=>{s.value=o.value;s.ocSync();emit(s)};return b}));
  },
  select(s,w){
    const ui=popup(w,(pop,close)=>{
      const list=el('div','oc-list');
      const fill=q=>list.replaceChildren(...[...s.options].filter(o=>o.text.toLowerCase().includes(q)).map(o=>{
        const b=el('button','',o.text);b.disabled=o.disabled;press(b,o.selected);
        b.onclick=()=>{s.value=o.value;s.ocSync();emit(s);close()};return b}));
      pop.replaceChildren();
      if(s.dataset.oc==='list'||s.options.length>8){const q=el('input');q.type='search';q.placeholder='Search';q.setAttribute('aria-label','Search');q.oninput=()=>fill(q.value.toLowerCase());pop.append(q)}
      pop.append(list);fill('');
    });
    return ()=>ui.label.textContent=s.selectedOptions[0]?.text||'Choose';
  },
  color(s,w){
    const SW=['#000000','#444444','#888888','#cccccc','#ffffff','#d32f2f','#f57c00','#fbc02d','#ffff00','#388e3c','#00897b','#1976d2','#303f9f','#7b1fa2'];
    const ui=popup(w,pop=>{
      const g=el('div','oc-grid'),hex=el('input');
      SW.forEach(c=>{const b=el('button');b.style.background=c;b.setAttribute('aria-label',c);press(b,c===s.value);b.onclick=()=>set(c);g.append(b)});
      hex.type='text';hex.value=s.value;hex.maxLength=7;hex.setAttribute('aria-label','Hex colour');hex.style.margin='6px 0 0';
      hex.oninput=()=>{if(/^#[0-9a-f]{6}$/i.test(hex.value))set(hex.value.toLowerCase())};
      const set=c=>{s.value=c;s.ocSync();emit(s);if(document.activeElement!==hex)hex.value=c;[...g.children].forEach(b=>press(b,b.getAttribute('aria-label')===c))};
      pop.replaceChildren(g,hex);
    });
    const dot=el('i','oc-sw');ui.main.prepend(dot);
    return ()=>{dot.style.background=s.value;ui.label.textContent=s.value};
  },
  file(s,w){
    const b=el('button','oc-main'),t=el('span');b.insertAdjacentHTML('beforeend',UP);b.append(t);w.append(b);
    b.onclick=()=>s.click();
    b.ondragover=e=>e.preventDefault();
    b.ondrop=e=>{e.preventDefault();const d=new DataTransfer();[...e.dataTransfer.files].slice(0,s.multiple?undefined:1).forEach(f=>d.items.add(f));if(d.files.length){s.files=d.files;emit(s)}};
    s.addEventListener('change',()=>s.ocSync());
    return ()=>t.textContent=[...s.files].map(f=>f.name).join(', ')||'Choose or drop a file';
  },
  'datetime-local'(s,w){
    const p=n=>String(n).padStart(2,'0');
    const ui=popup(w,pop=>{
      let view=s.value?new Date(s.value):new Date();
      const draw=()=>{
        const y=view.getFullYear(),m=view.getMonth();
        const nav=el('div','oc-nav'),g=el('div','oc-grid'),time=el('input');
        [[PREV,-1,'Previous month'],[NEXT,1,'Next month']].forEach(([i,d,n])=>{const b=el('button');b.innerHTML=i;b.setAttribute('aria-label',n);b.onclick=()=>{view=new Date(y,m+d,1);draw()};nav.append(b)});
        nav.insertBefore(el('strong','',view.toLocaleString(undefined,{month:'long',year:'numeric'})),nav.lastChild);
        'SMTWTFS'.split('').forEach(d=>g.append(el('span','',d)));
        for(let i=new Date(y,m,1).getDay();i--;)g.append(el('span'));
        for(let d=1;d<=new Date(y,m+1,0).getDate();d++){const v=`${y}-${p(m+1)}-${p(d)}`,b=el('button','',d);press(b,s.value.startsWith(v));
          b.onclick=()=>{s.value=v+'T'+time.value;s.ocSync();emit(s);draw()};g.append(b)}
        time.type='time';time.value=s.value.slice(11,16)||'09:00';time.style.margin='6px 0 0';time.setAttribute('aria-label','Time');
        time.onchange=()=>{if(s.value&&time.value){s.value=s.value.slice(0,11)+time.value;s.ocSync();emit(s)}};
        pop.replaceChildren(nav,g,time);
      };draw();
    });
    return ()=>ui.label.textContent=s.value?new Date(s.value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}):'Pick date and time';
  }
};

function enhance(root=document){
  if(!document.getElementById('oc-css')){const st=el('style','',CSS);st.id='oc-css';document.head.append(st)}
  root.querySelectorAll('[data-oc]').forEach(s=>{
    if(s.ocSync)return;
    let kind=s.tagName==='SELECT'?(s.dataset.oc==='segmented'?'segmented':'select'):s.type;
    if(!make[kind]||s.multiple&&s.tagName==='SELECT')return;
    const w=el('div','oc');s.after(w);s.style.display='none';
    const sync=make[kind](s,w);s.ocSync=sync;sync();
    const name=s.getAttribute('aria-label')||s.labels?.[0]?.textContent.trim();
    if(name){w.setAttribute('role','group');w.setAttribute('aria-label',name)}
    s.addEventListener('change',sync);
    s.form?.addEventListener('reset',()=>setTimeout(sync));
  });
}
/* theme({dark:true|false, style:'default'|'blur'|'glass'}). Inside sceditor this is already set for you. */
function theme({dark,style}={}){
  if(dark!==undefined)document.body.classList.toggle('dark',dark);
  if(style==='default')document.body.removeAttribute('data-sc-modal');
  else if(style==='blur'||style==='glass')document.body.setAttribute('data-sc-modal',style);
}
window.OrynChooser={enhance,theme};
document.readyState==='loading'?document.addEventListener('DOMContentLoaded',()=>enhance()):enhance();
})();
