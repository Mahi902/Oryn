/*! Oryn Chooser: drop-in choosers in the sceditor style.
    <script src="oryn-chooser.js"></script>  then add data-oc to a field.
    The native field stays as the value holder, so .value, input and change keep working.
    data-oc on <select> (data-oc="segmented" or "list"), input color | file | date | time | datetime-local.
    OrynChooser.auto(skipSelector) upgrades every visible native chooser, including ones added later.
    OrynChooser.enhance(root) upgrades fields added later; el.ocSync() after setting .value in code. */
(function(){
'use strict';
const AC='hsl(var(--sc-h,210) calc(78.7% * var(--sc-s,1)) 46.1%)';
const CSS=`
.oc{--ac:${AC};--tint:hsl(var(--sc-h,210) calc(86% * var(--sc-s,1)) 94.5%);--bg:#fff;--soft:#fafafa;--ln:#e0e0e0;--line:#eee;--sel:hsl(var(--sc-h,210) calc(88% * var(--sc-s,1)) 86%);--tx:#333;--mu:#888;position:relative;font-size:12px;font-family:inherit;color:var(--tx)}
body.dark .oc{--line:#2e2e2e;--sel:hsl(var(--sc-h,210) calc(50% * var(--sc-s,1)) 24%);--tint:hsl(var(--sc-h,210) calc(38% * var(--sc-s,1)) 18%);--bg:#1a1a1a;--soft:#252525;--ln:#333;--tx:#ddd;--mu:#888}
.oc button,.oc input{font:inherit;color:inherit;box-sizing:border-box}
.oc button{cursor:pointer;background:var(--soft);border:1px solid var(--ln);border-radius:8px;padding:8px 10px}
.oc button:hover{border-color:var(--ac)}
.oc :focus-visible{outline:2px solid var(--ac);outline-offset:1px}
.oc .oc-main{width:100%;display:flex;align-items:center;gap:8px;text-align:left}
.oc-main>span:not(.oc-thumb){flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.oc-pop{border:1px solid var(--ln);border-radius:8px;background:var(--bg);margin-top:4px;padding:6px}
.oc .oc-pop[popover]{position:fixed;inset:auto;margin:0;color:var(--tx);box-sizing:border-box;overflow:auto;min-width:220px;max-height:min(360px,90vh)}
.oc-src{display:none!important}
.oc[hidden]{display:none!important}
.oc input[type=text],.oc input[type=search]{width:100%;background:var(--bg);border:1px solid var(--ln);border-radius:7px;padding:7px 10px;margin-bottom:6px}
.oc-list{max-height:180px;overflow:auto;border:1px solid var(--line);border-radius:8px}
.oc .oc-item{display:flex;width:100%;align-items:center;gap:8px;padding:8px 10px;text-align:left;border:0;border-bottom:1px solid var(--line);border-radius:0;background:none}
.oc .oc-item:last-child{border-bottom:0}
.oc .oc-item:hover{background:var(--tint)}
.oc .oc-item[aria-pressed=true]{background:var(--sel)}
.oc-info{flex:1;min-width:0}
.oc-name,.oc-sub{display:block}
.oc-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.oc-name{font-weight:600}
.oc-sub{font-size:10px;color:var(--mu)}
.oc-check{width:18px;height:18px;flex-shrink:0;color:var(--ac);opacity:0}
.oc-item[aria-pressed=true] .oc-check{opacity:1}
.oc-none{padding:14px;text-align:center;color:var(--mu)}
.oc-seg{display:flex;gap:5px}
.oc .oc-seg button{flex:1;border-width:2px;font-weight:600}
.oc .oc-seg button[aria-pressed=true]{border-color:var(--ac);background:var(--tint);color:var(--ac)}
.oc-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center}
.oc .oc-grid button{padding:0;height:26px}
.oc .oc-grid button[aria-pressed=true]{outline:2px solid var(--ac);font-weight:700}
.oc-sw{width:18px;height:18px;border-radius:50%;border:1px solid var(--ln)}
.oc-thumb{width:28px;height:36px;box-sizing:border-box;flex-shrink:0;display:flex;align-items:center;justify-content:center;overflow:hidden;background:#fff;color:#345;border:1px solid #ddd;border-radius:3px;object-fit:cover}
.oc-thumb svg{width:100%;height:100%}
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
/* same check mark as the editor's margin library */
const CHECK='<svg class="oc-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" transform="translate(1.4 1.4)" fill="currentColor" fill-opacity=".28" stroke="none"/><circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.8 2.8L16 9.5"/></svg>';
const el=(t,c,txt)=>{const e=document.createElement(t);if(c)e.className=c;if(t==='button')e.type='button';if(txt!=null)e.textContent=txt;return e};
const emit=s=>['input','change'].forEach(n=>s.dispatchEvent(new Event(n,{bubbles:true})));
const press=(b,on)=>b.setAttribute('aria-pressed',on);

const open=new Set();
function popup(wrap,draw){
  const main=el('button','oc-main'),label=el('span'),pop=el('div','oc-pop');
  main.append(label);main.insertAdjacentHTML('beforeend',DOWN);pop.popover='manual';
  const place=()=>{
    const r=main.getBoundingClientRect();pop.style.width=Math.max(r.width,220)+'px';
    pop.style.left=Math.max(4,Math.min(r.left,innerWidth-pop.offsetWidth-4))+'px';
    pop.style.top=(r.bottom+4+pop.offsetHeight>innerHeight?Math.max(4,r.top-4-pop.offsetHeight):r.bottom+4)+'px';
  };
  const ui={wrap,main,label,pop,place,
    hide(){if(open.delete(ui)){pop.hidePopover();main.setAttribute('aria-expanded',false)}}};
  const close=()=>{ui.hide();main.focus()};
  main.onclick=()=>{if(open.has(ui))return ui.hide();draw(pop,close);pop.showPopover();open.add(ui);main.setAttribute('aria-expanded',true);place()};
  wrap.onkeydown=e=>{if(e.key==='Escape'&&open.has(ui)){e.preventDefault();e.stopPropagation();close()}};
  main.setAttribute('aria-expanded',false);wrap.append(main,pop);
  return ui;
}
addEventListener('pointerdown',e=>open.forEach(u=>{if(!u.wrap.contains(e.target))u.hide()}),true);
addEventListener('scroll',()=>open.forEach(u=>u.place()),true);
addEventListener('resize',()=>open.forEach(u=>u.place()));

/* The most recognisable letter of each language's script or alphabet. */
const LETTER={English:'A',Bengali:'অ',Spanish:'Ñ',French:'Ç',German:'ß',Arabic:'ع',Hindi:'अ',Chinese:'中',Japanese:'あ',Portuguese:'Ã',Russian:'Я',Turkish:'Ğ',Korean:'한',Italian:'È',Dutch:'Ĳ',Swedish:'Å'};
const GLOBE='<svg viewBox="0 0 24 24" style="width:18px;height:18px" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18"/></svg>';

/* Library rows: thumbnail, name, caption (<option data-sub="…">, else the value).
   <select data-oc-preview="font|size|line|position|lang"> draws the choice in its thumbnail. */
function thumb(s,o){
  const t=el('span','oc-thumb'),k=s.dataset.ocPreview,v=o&&o.value;
  const page=d=>t.innerHTML=`<svg viewBox="0 0 28 36" aria-hidden="true">${d}</svg>`;
  if(k==='lang'){if(LETTER[v]){t.textContent=LETTER[v];t.style.fontSize='17px';t.style.fontWeight=600}else t.innerHTML=GLOBE}
  else if(k==='font'){t.textContent='Aa';if(v)t.style.fontFamily=`"${v.replace(/["\\]/g,'')}"`}
  else if(k==='size'&&v){t.textContent='A';t.style.fontSize=Math.min(parseFloat(v)||12,26)+'px'}
  else if(k==='line'&&v){const gap=Math.min(+v*5,13);let d='';for(let y=7;y<31;y+=gap)d+=`<path d="M6 ${y}h16" stroke="#456" stroke-width="1.5"/>`;page(d)}
  else if(k==='position'&&v){
    const x=v.includes('left')?8:v.includes('right')?20:14,y=v.startsWith('top')?7:v.startsWith('bottom')?29:18;
    page(`<path d="${v==='center'?'M8 27 20 9':`M${x-4} ${y}h8`}" stroke="#1976d2" stroke-width="3" stroke-linecap="round"/>`);
  }
  else page('<rect x="3" y="4" width="22" height="28" rx="1" fill="#e8f0f8" stroke="#8aa4bd"/>');
  return t;
}
function row(s,o){
  const b=el('button','oc-item'),info=el('span','oc-info'),sub=o.dataset.sub??(o.value&&o.value!==o.text?o.value:'');
  info.append(el('span','oc-name',o.text));if(sub)info.append(el('span','oc-sub',sub));
  b.append(thumb(s,o),info);
  b.insertAdjacentHTML('beforeend',CHECK);b.disabled=s.disabled||o.disabled;press(b,o.selected);
  return b;
}
function library(s,box,done){
  const q=el('input'),list=el('div','oc-list');q.type='search';q.placeholder='Search…';q.setAttribute('aria-label','Search');
  const fill=()=>{
    const items=[...s.options].filter(o=>o.text.toLowerCase().includes(q.value.toLowerCase())).map(o=>{
      const b=row(s,o);b.onclick=()=>{s.value=o.value;s.ocSync();emit(s);done?.()};return b});
    list.replaceChildren(...(items.length?items:[el('div','oc-none','No matches found.')]));
  };
  q.oninput=fill;box.replaceChildren(q,list);fill();
  return fill;
}

const make={
  segmented(s,w){
    const row=el('div','oc-seg');w.append(row);
    return ()=>row.replaceChildren(...[...s.options].map(o=>{const b=el('button','',o.text);b.disabled=o.disabled;press(b,o.selected);
      b.onclick=()=>{s.value=o.value;s.ocSync();emit(s)};return b}));
  },
  select(s,w){
    if(s.dataset.oc==='library')return library(s,w);
    const ui=popup(w,(pop,close)=>library(s,pop,close));
    return ()=>{const o=s.selectedOptions[0];ui.label.textContent=o?o.text:'Choose';
      ui.main.querySelector('.oc-thumb')?.remove();if(s.dataset.ocPreview)ui.main.prepend(thumb(s,o))};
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
    let url;
    return ()=>{
      t.textContent=[...s.files].map(f=>f.name).join(', ')||'Choose or drop a file';
      if(url){URL.revokeObjectURL(url);url=null}
      b.querySelector('img')?.remove();
      const f=s.files[0];
      if(f&&f.type.startsWith('image/')){const i=el('img','oc-thumb');i.alt='';i.src=url=URL.createObjectURL(f);b.prepend(i)}
    };
  },
  time(s,w){
    const i=el('input');i.type='text';i.placeholder='HH:MM';i.maxLength=5;i.style.margin='0';w.append(i);
    i.onchange=()=>{if(/^([01]\d|2[0-3]):[0-5]\d$/.test(i.value)||!i.value){s.value=i.value;emit(s)}else i.value=s.value};
    return ()=>{i.value=s.value;i.disabled=s.disabled};
  },
  'datetime-local'(s,w){
    const dateOnly=s.type==='date';
    const p=n=>String(n).padStart(2,'0');
    const ui=popup(w,pop=>{
      let view=s.value?new Date(dateOnly?s.value+'T00:00':s.value):new Date();
      const draw=()=>{
        const y=view.getFullYear(),m=view.getMonth();
        const nav=el('div','oc-nav'),g=el('div','oc-grid'),time=el('input');
        const set=v=>{s.value=dateOnly?v:v+'T'+(time.value||'09:00');s.ocSync();emit(s);draw()};
        [[PREV,-1,'Previous month'],[NEXT,1,'Next month']].forEach(([i,d,n])=>{const b=el('button');b.innerHTML=i;b.setAttribute('aria-label',n);b.onclick=()=>{view=new Date(y,m+d,1);draw()};nav.append(b)});
        nav.insertBefore(el('strong','',view.toLocaleString(undefined,{month:'long',year:'numeric'})),nav.lastChild);
        'SMTWTFS'.split('').forEach(d=>g.append(el('span','',d)));
        for(let i=new Date(y,m,1).getDay();i--;)g.append(el('span'));
        for(let d=1;d<=new Date(y,m+1,0).getDate();d++){const v=`${y}-${p(m+1)}-${p(d)}`,b=el('button','',d);press(b,s.value.startsWith(v));
          b.onclick=()=>set(v);g.append(b)}
        time.type='text';time.maxLength=5;time.placeholder='HH:MM';time.value=s.value.slice(11,16)||'09:00';time.style.margin='6px 0 0';time.setAttribute('aria-label','Time');
        time.onchange=()=>{if(s.value&&/^([01]\d|2[0-3]):[0-5]\d$/.test(time.value)){s.value=s.value.slice(0,11)+time.value;s.ocSync();emit(s)}};
        pop.replaceChildren(nav,g,...(dateOnly?[]:[time]));
      };draw();
    });
    return ()=>ui.label.textContent=s.value?new Date(dateOnly?s.value+'T00:00':s.value).toLocaleString(undefined,dateOnly?{dateStyle:'medium'}:{dateStyle:'medium',timeStyle:'short'}):dateOnly?'Pick a date':'Pick date and time';
  }
};
make.date=make['datetime-local'];

function css(){if(!document.getElementById('oc-css')){const st=el('style','',CSS);st.id='oc-css';document.head.append(st)}}
function upgrade(s){
  if(s.ocSync)return;
  const kind=s.tagName==='SELECT'?(s.dataset.oc==='segmented'?'segmented':'select'):s.type;
  if(!make[kind]||(s.tagName==='SELECT'&&(s.multiple||s.size>1)))return;
  css();
  const cs=getComputedStyle(s),box={flex:cs.flex,width:cs.width,margin:cs.margin};
  const w=el('div','oc');s.after(w);
  if(box.width!=='auto')w.style.width=box.width;
  w.style.flex=box.flex;w.style.margin=box.margin;
  const draw=make[kind](s,w);s.classList.add('oc-src');
  const sync=()=>{
    draw();
    w.hidden=s.hidden||s.style.display==='none'||s.style.visibility==='hidden';
    w.querySelectorAll(':scope>button,.oc-seg button,.oc-list button').forEach(b=>b.disabled=s.disabled);
    if(!s.classList.contains('oc-src'))s.classList.add('oc-src');
  };
  s.ocSync=sync;sync();
  /* code that sets .value fires no event, so watch the property */
  ['value','selectedIndex'].forEach(k=>{
    const d=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(s),k);
    if(d&&d.set)Object.defineProperty(s,k,{configurable:true,get(){return d.get.call(this)},set(v){d.set.call(this,v);queueMicrotask(sync)}});
  });
  new MutationObserver(sync).observe(s,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['style','class','hidden','disabled','selected','label']});
  const name=s.getAttribute('aria-label')||s.title||s.labels?.[0]?.textContent.trim();
  if(name){w.setAttribute('role','group');w.setAttribute('aria-label',name)}
  s.addEventListener('change',sync);
  s.form?.addEventListener('reset',()=>setTimeout(sync));
}
function enhance(root=document){css();root.querySelectorAll('[data-oc]').forEach(upgrade)}

const NATIVE='select,input[type=color],input[type=file],input[type=date],input[type=time],input[type=datetime-local]';
/* A field that is itself hidden is a helper behind some other button: leave it alone. */
function visible(s){const c=getComputedStyle(s);return !s.hidden&&c.display!=='none'&&c.visibility!=='hidden'&&c.opacity!=='0'&&!(c.position==='absolute'&&parseFloat(c.width)<=1)}
function auto(skip){
  const scan=n=>{
    if(n.nodeType!==1)return;
    [...(n.matches(NATIVE)?[n]:[]),...n.querySelectorAll(NATIVE)].forEach(s=>{
      if(s.ocSync||s.closest('.oc')||(skip&&s.closest(skip)))return;
      if(visible(s))upgrade(s);
      else if(!s.ocWait){s.ocWait=new MutationObserver(()=>{if(visible(s)){s.ocWait.disconnect();upgrade(s)}});s.ocWait.observe(s,{attributes:true,attributeFilter:['style','class','hidden']})}
    });
  };
  scan(document.body);
  new MutationObserver(list=>list.forEach(m=>m.addedNodes.forEach(scan))).observe(document.body,{childList:true,subtree:true});
}

/* theme({dark:true|false, style:'default'|'blur'|'glass'}). Inside sceditor this is already set for you. */
function theme({dark,style}={}){
  if(dark!==undefined)document.body.classList.toggle('dark',dark);
  if(style==='default')document.body.removeAttribute('data-sc-modal');
  else if(style==='blur'||style==='glass')document.body.setAttribute('data-sc-modal',style);
}
window.OrynChooser={enhance,theme,auto};
document.readyState==='loading'?document.addEventListener('DOMContentLoaded',()=>enhance()):enhance();
})();
