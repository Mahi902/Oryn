
(function(){
'use strict';

const $=id=>document.getElementById(id);
const COLORS=['#e53935','#1e88e5','#43a047','#fb8c00','#8e24aa','#212121'];
const ESRI='https://server.arcgisonline.com/ArcGIS/rest/services/';
const PROV={
  esrist:{u:ESRI+'World_Street_Map/MapServer/tile/{z}/{y}/{x}',a:'Map © Esri, HERE, Garmin, OpenStreetMap contributors',max:19},
  esritopo:{u:ESRI+'World_Topo_Map/MapServer/tile/{z}/{y}/{x}',a:'Map © Esri, HERE, Garmin, OpenStreetMap contributors',max:19},
  esrigray:{u:ESRI+'Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',a:'Map © Esri, HERE, Garmin, OpenStreetMap contributors',max:16},
  esridark:{u:ESRI+'Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',a:'Map © Esri, HERE, Garmin, OpenStreetMap contributors',max:16},
  esrisat:{u:ESRI+'World_Imagery/MapServer/tile/{z}/{y}/{x}',a:'Imagery © Esri, Maxar, Earthstar Geographics',max:19},
  osm:{u:'https://tile.openstreetmap.org/{z}/{x}/{y}.png',a:'© OpenStreetMap contributors',max:19},
  voyager:{u:'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',a:'© OpenStreetMap contributors © CARTO',max:19},
  light:{u:'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',a:'© OpenStreetMap contributors © CARTO',max:19},
  dark:{u:'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',a:'© OpenStreetMap contributors © CARTO',max:19}
};
/* each map style = ordered list of independent providers; the first that answers wins */
const STYLES={
  osm:{c:['esrist','osm','voyager'],max:19},
  voyager:{c:['esritopo','voyager','esrist','osm'],max:19},
  light:{c:['esrigray','light','esrist','osm'],max:16},
  dark:{c:['esridark','dark','esrisat'],max:16},
  sat:{c:['esrisat','esrist','osm'],max:19}
};
const dead={},fails={},usedProv=new Set();
function provFail(p){fails[p]=(fails[p]||0)+1;if(fails[p]>=6)dead[p]=Date.now()+90000;}
const provOk=p=>!(dead[p]&&dead[p]>Date.now());
const M={lat:20,lon:10,z:2,w:720,h:480,style:'osm',pins:[],sel:-1,tool:'pan',labels:true,link:true,prov:'google'};
let editImg=null, cv, ctx, raf=0, pending=0, dispScale=1, inited=false;
window.scMapEditing=()=>editImg&&editImg.isConnected?editImg:null;
const cache=new Map();

/* ── Mercator helpers ── */
const clampLat=l=>Math.max(-85.0511,Math.min(85.0511,l));
function proj(lat,lon,z){const s=256*Math.pow(2,z),r=clampLat(lat)*Math.PI/180;return{x:(lon+180)/360*s,y:(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*s};}
function unproj(x,y,z){const s=256*Math.pow(2,z);const n=Math.PI-2*Math.PI*y/s;return{lat:180/Math.PI*Math.atan(0.5*(Math.exp(n)-Math.exp(-n))),lon:x/s*360-180};}
const maxZ=()=>STYLES[M.style].max;
function setZ(z){M.z=Math.max(1,Math.min(maxZ(),z));}
function pinH(){return Math.max(28,Math.round(Math.min(M.w,M.h)/12));}

/* ── Tiles ── */
function tileURL(p,z,x,y){return PROV[p].u.replace('{s}','abcd'[(x+y)%4]).replace('{z}',z).replace('{x}',x).replace('{y}',y);}
function getTile(style,z,x,y){
  const k=style+'/'+z+'/'+x+'/'+y;let t=cache.get(k);
  if(t&&(t.ok||!t.err||Date.now()-t.at<20000))return t;
  const chain=STYLES[style].c.filter(p=>PROV[p].max>=z);
  const live=chain.filter(provOk),list=live.length?live:chain;
  t={img:null,ok:false,err:false,at:Date.now(),p:null};pending++;
  let i=0;
  const next=()=>{
    if(i>=list.length){t.err=true;t.at=Date.now();pending--;sched();return;}
    const p=list[i++],im=new Image();im.crossOrigin='anonymous';im.referrerPolicy='strict-origin-when-cross-origin';
    im.onload=()=>{t.img=im;t.p=p;t.ok=true;pending--;sched();};
    im.onerror=()=>{provFail(p);next();};
    im.src=tileURL(p,z,x,y);
  };
  next();
  if(cache.size>700){const it=cache.keys();for(let n=0;n<200;n++)cache.delete(it.next().value);}
  cache.set(k,t);return t;
}

/* ── Drawing ── */
function sched(){if(raf)return;raf=requestAnimationFrame(()=>{raf=0;draw(ctx,false);const s=$('mpStatus');if(s)s.textContent=pending>0?'Loading map…':'Drag to move · scroll or pinch to zoom';});}
function toScreen(lat,lon){const c=proj(M.lat,M.lon,M.z),p=proj(lat,lon,M.z);return{x:p.x-c.x+M.w/2,y:p.y-c.y+M.h/2};}
function draw(g,exporting){
  usedProv.clear();const w=M.w,h=M.h;g.save();g.fillStyle=M.style==='dark'?'#1d1f24':'#e6eaee';g.fillRect(0,0,w,h);
  const tz=Math.max(0,Math.min(maxZ(),Math.floor(M.z))),sc=Math.pow(2,M.z-tz),ts=256*sc,n=Math.pow(2,tz);
  const c=proj(M.lat,M.lon,tz);
  const x0=Math.floor((c.x-w/2/sc)/256),x1=Math.floor((c.x+w/2/sc)/256),y0=Math.floor((c.y-h/2/sc)/256),y1=Math.floor((c.y+h/2/sc)/256);
  for(let ty=y0;ty<=y1;ty++){if(ty<0||ty>=n)continue;
    for(let tx=x0;tx<=x1;tx++){const wx=((tx%n)+n)%n,t=getTile(M.style,tz,wx,ty);
      const dx=Math.round((tx*256-c.x)*sc+w/2),dy=Math.round((ty*256-c.y)*sc+h/2);
      if(t.ok){g.drawImage(t.img,dx,dy,Math.ceil(ts)+1,Math.ceil(ts)+1);usedProv.add(t.p);}}}
  /* pins */
  const ph=pinH();
  M.pins.forEach((p,i)=>{const s=toScreen(p.lat,p.lon);if(s.x<-60||s.x>w+60||s.y<-20||s.y>h+ph+60)return;drawPin(g,s.x,s.y,ph,p.color,!exporting&&i===M.sel);});
  if(M.labels)M.pins.forEach(p=>{if(!p.label)return;const s=toScreen(p.lat,p.lon);drawLabel(g,s.x,s.y,ph,p.label);});
  /* attribution (required by the tile providers) */
  const fs=Math.max(10,Math.round(Math.min(w,h)/48));g.font='500 '+fs+'px Segoe UI,Arial,sans-serif';
  const _u=[...usedProv].filter(p=>STYLES[M.style].c.includes(p)),_s=new Set();_u.forEach(p=>_s.add(PROV[p].a));const at=(_s.size?[..._s].join(' · '):PROV[STYLES[M.style].c[0]].a),tw=g.measureText(at).width+10;
  g.fillStyle='rgba(255,255,255,.82)';g.fillRect(w-tw,h-fs-8,tw,fs+8);g.fillStyle='#333';g.textBaseline='middle';g.fillText(at,w-tw+5,h-(fs+8)/2);
  g.restore();
}
function drawPin(g,x,y,h,color,sel){
  const r=h*0.36,cy=y-h+r;g.save();
  if(sel){g.beginPath();g.arc(x,cy,r+7,0,6.2832);g.fillStyle='rgba(25,118,210,.28)';g.fill();}
  g.shadowColor='rgba(0,0,0,.35)';g.shadowBlur=6;g.shadowOffsetY=2;
  g.beginPath();g.moveTo(x,y);g.bezierCurveTo(x-r*0.25,y-h*0.34,x-r,cy+r*0.7,x-r,cy);g.arc(x,cy,r,Math.PI,0);g.bezierCurveTo(x+r,cy+r*0.7,x+r*0.25,y-h*0.34,x,y);g.closePath();
  g.fillStyle=color;g.fill();g.shadowColor='transparent';g.lineWidth=2;g.strokeStyle='#fff';g.stroke();
  g.beginPath();g.arc(x,cy,r*0.4,0,6.2832);g.fillStyle='#fff';g.fill();g.restore();
}
function drawLabel(g,x,y,h,text){
  const fs=Math.round(h*0.46);g.save();g.font='600 '+fs+'px Segoe UI,Arial,sans-serif';g.textBaseline='middle';
  const tw=g.measureText(text).width,pw=tw+fs*1.1,bh=fs*1.7,r=h*0.36,cy=y-h+r;
  let bx=x+r+6;if(bx+pw>M.w-4)bx=x-r-6-pw;
  g.shadowColor='rgba(0,0,0,.25)';g.shadowBlur=5;g.shadowOffsetY=1;g.fillStyle='#fff';
  const by=cy-bh/2,rr=bh/2;g.beginPath();g.moveTo(bx+rr,by);g.arcTo(bx+pw,by,bx+pw,by+bh,rr);g.arcTo(bx+pw,by+bh,bx,by+bh,rr);g.arcTo(bx,by+bh,bx,by,rr);g.arcTo(bx,by,bx+pw,by,rr);g.closePath();g.fill();
  g.shadowColor='transparent';g.fillStyle='#222';g.fillText(text,bx+fs*0.55,cy+1);g.restore();
}

/* ── View helpers ── */
function zoomAt(px,py,nz){
  nz=Math.max(1,Math.min(maxZ(),nz));if(nz===M.z)return;
  const c=proj(M.lat,M.lon,M.z),f=Math.pow(2,nz-M.z);
  const wx=(c.x+(px-M.w/2))*f,wy=(c.y+(py-M.h/2))*f;
  const u=unproj(wx-(px-M.w/2),wy-(py-M.h/2),nz);M.lat=clampLat(u.lat);M.lon=u.lon;M.z=nz;sched();
}
function pan(dx,dy){const c=proj(M.lat,M.lon,M.z),u=unproj(c.x-dx,c.y-dy,M.z);M.lat=clampLat(u.lat);M.lon=u.lon;sched();}
function fitBounds(s,n,w,e){
  const my=l=>{const r=clampLat(l)*Math.PI/180;return(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2;};
  const dy=Math.max(my(s)-my(n),1e-7),dx=Math.max((e-w)/360,1e-7);
  const z=Math.min(Math.log2(M.w*0.8/(256*dx)),Math.log2(M.h*0.8/(256*dy)),16);
  const cy=(my(s)+my(n))/2,u=unproj(0,cy*256*Math.pow(2,10),10);
  M.lat=u.lat;M.lon=(w+e)/2;setZ(Math.max(z,2));sched();
}
function layout(){
  const wrap=$('mpStage');if(!wrap)return;
  const aw=Math.max(200,wrap.clientWidth-16),ah=Math.max(180,Math.min(window.innerHeight*(window.matchMedia('(max-width:720px),(orientation:portrait)').matches?0.3:0.5),520));
  dispScale=Math.min(aw/M.w,ah/M.h,1);
  cv.width=M.w;cv.height=M.h;cv.style.width=Math.round(M.w*dispScale)+'px';cv.style.height=Math.round(M.h*dispScale)+'px';sched();
}
function setSize(w,h){
  M.w=Math.max(200,Math.min(2000,Math.round(w)||720));M.h=Math.max(200,Math.min(2000,Math.round(h)||480));
  $('mpW').value=M.w;$('mpH').value=M.h;
  document.querySelectorAll('[data-mpsz]').forEach(b=>b.classList.toggle('active',b.dataset.mpsz===M.w+'x'+M.h));
  layout();
}

/* ── Pins ── */
function pinAt(px,py){
  const h=pinH(),r=h*0.36;
  for(let i=M.pins.length-1;i>=0;i--){const s=toScreen(M.pins[i].lat,M.pins[i].lon);
    if(Math.abs(px-s.x)<=r+6&&py>=s.y-h-6&&py<=s.y+6)return i;}
  return -1;
}
function addPin(lat,lon,label){M.pins.push({lat,lon,label:label||'',color:COLORS[M.pins.length%COLORS.length]});selectPin(M.pins.length-1);}
function selectPin(i){M.sel=i;const pp=$('mpPinPanel');
  if(i<0){pp.classList.remove('on');sched();return;}
  pp.classList.add('on');$('mpPinLabel').value=M.pins[i].label||'';
  document.querySelectorAll('#mpSw button').forEach((b,k)=>b.classList.toggle('on',COLORS[k]===M.pins[i].color));sched();
}

/* ── Pointer interaction (pan, pinch, drag pins) ── */
const ptrs=new Map();let drag=null,moved=false,pinch=null;
function cpos(e){const r=cv.getBoundingClientRect();return{x:(e.clientX-r.left)*M.w/r.width,y:(e.clientY-r.top)*M.h/r.height};}
function bindCanvas(){
  cv.addEventListener('pointerdown',e=>{
    cv.setPointerCapture(e.pointerId);const p=cpos(e);ptrs.set(e.pointerId,p);moved=false;
    if(ptrs.size===2){const a=[...ptrs.values()];pinch={d:Math.hypot(a[0].x-a[1].x,a[1].y-a[0].y),z:M.z};drag=null;return;}
    const hit=pinAt(p.x,p.y);
    drag=hit>=0?{type:'pin',i:hit,sx:p.x,sy:p.y}:{type:'map',lx:p.x,ly:p.y,sx:p.x,sy:p.y};
    if(hit>=0)selectPin(hit);
  });
  cv.addEventListener('pointermove',e=>{
    if(!ptrs.has(e.pointerId))return;const p=cpos(e);ptrs.set(e.pointerId,p);
    if(pinch&&ptrs.size===2){const a=[...ptrs.values()],d=Math.hypot(a[0].x-a[1].x,a[1].y-a[0].y);
      zoomAt((a[0].x+a[1].x)/2,(a[0].y+a[1].y)/2,pinch.z+Math.log2(d/pinch.d));moved=true;return;}
    if(!drag)return;
    if(Math.hypot(p.x-drag.sx,p.y-drag.sy)>4)moved=true;
    if(!moved)return;
    if(drag.type==='pin'){const c=proj(M.lat,M.lon,M.z),u=unproj(c.x+p.x-M.w/2,c.y+p.y-M.h/2,M.z);M.pins[drag.i].lat=clampLat(u.lat);M.pins[drag.i].lon=u.lon;sched();}
    else{pan(p.x-drag.lx,p.y-drag.ly);drag.lx=p.x;drag.ly=p.y;}
  });
  const up=e=>{
    if(!ptrs.has(e.pointerId))return;const p=ptrs.get(e.pointerId);ptrs.delete(e.pointerId);
    if(ptrs.size<2)pinch=null;
    if(drag&&!moved&&ptrs.size===0){
      if(drag.type==='map'){ if(M.tool==='pin'){const c=proj(M.lat,M.lon,M.z),u=unproj(c.x+p.x-M.w/2,c.y+p.y-M.h/2,M.z);addPin(clampLat(u.lat),u.lon,'');}
        else selectPin(-1); }
    }
    if(ptrs.size===0)drag=null;
  };
  cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
  cv.addEventListener('wheel',e=>{e.preventDefault();const p=cpos(e);zoomAt(p.x,p.y,M.z-e.deltaY*0.0025);},{passive:false});
  cv.addEventListener('dblclick',e=>{const p=cpos(e);if(pinAt(p.x,p.y)<0)zoomAt(p.x,p.y,Math.round(M.z)+1);});
}

/* ── Search (Nominatim → Photon → Open-Meteo; all free, CORS-enabled, no keys) ── */
async function getJSON(url){const ac=new AbortController(),t=setTimeout(()=>ac.abort(),8000);
  try{const r=await fetch(url,{signal:ac.signal,headers:{'Accept':'application/json'}});if(!r.ok)throw new Error(r.status);return await r.json();}finally{clearTimeout(t);}}
const enc=encodeURIComponent,lang=(navigator.language||'en').split('-')[0];
const PROVIDERS=[
  async q=>(await getJSON('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language='+lang+'&q='+enc(q))).map(r=>({name:r.display_name,lat:+r.lat,lon:+r.lon,bb:r.boundingbox?[+r.boundingbox[0],+r.boundingbox[1],+r.boundingbox[2],+r.boundingbox[3]]:null})),
  async q=>((await getJSON('https://photon.komoot.io/api/?limit=6&lang='+(['en','de','fr','it'].includes(lang)?lang:'en')+'&q='+enc(q))).features||[]).map(f=>{const p=f.properties||{};return{name:[p.name,p.street,p.city||p.county,p.state,p.country].filter(Boolean).join(', '),lat:f.geometry.coordinates[1],lon:f.geometry.coordinates[0],bb:p.extent?[p.extent[3],p.extent[1],p.extent[0],p.extent[2]]:null};}),
  async q=>((await getJSON('https://geocoding-api.open-meteo.com/v1/search?count=6&language='+lang+'&name='+enc(q))).results||[]).map(r=>({name:[r.name,r.admin1,r.country].filter(Boolean).join(', '),lat:r.latitude,lon:r.longitude,bb:null}))
];
async function geocode(q){let lastErr=null;
  for(const p of PROVIDERS){try{const r=await p(q);if(r&&r.length)return r;lastErr=null;}catch(e){lastErr=e;}}
  if(lastErr)throw lastErr;return [];}
async function doSearch(){
  const q=$('mpSearch').value.trim(),box=$('mpRes');if(!q)return;
  const m=q.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if(m&&Math.abs(+m[1])<=90&&Math.abs(+m[2])<=180){box.classList.remove('on');M.lat=+m[1];M.lon=+m[2];setZ(15);addPin(M.lat,M.lon,'');return;}
  box.classList.add('on');box.innerHTML='<div class="mp-msg">Searching…</div>';
  try{const res=await geocode(q);box.innerHTML='';
    if(!res.length){box.innerHTML='<div class="mp-msg">No places found. Try a different spelling or add the city.</div>';return;}
    res.forEach(r=>{const b=document.createElement('button');b.type='button';b.textContent=r.name;
      b.onclick=()=>{box.classList.remove('on');M.lat=r.lat;M.lon=r.lon;
        if(r.bb&&r.bb[1]-r.bb[0]>0.0005)fitBounds(r.bb[0],r.bb[1],r.bb[2],r.bb[3]);else setZ(16);
        if(!M.pins.some(p=>Math.abs(p.lat-r.lat)<1e-5&&Math.abs(p.lon-r.lon)<1e-5))addPin(r.lat,r.lon,r.name.split(',')[0].slice(0,40));sched();};
      box.appendChild(b);});
  }catch(e){box.innerHTML='<div class="mp-msg">Search is unavailable right now (check your connection). You can still paste coordinates like 23.81, 90.41.</div>';}
}
function locate(){
  const st=$('mpStatus'),btn=$('mpLocate');
  if(!navigator.geolocation){showToast('Location is not available on this device','error');return;}
  if(window.isSecureContext===false){showToast('Location needs a secure (https) page','error');return;}
  const go=()=>{
    if(st)st.textContent='Waiting for your location… allow access if your browser asks.';
    btn.disabled=true;
    navigator.geolocation.getCurrentPosition(p=>{
      btn.disabled=false;M.lat=p.coords.latitude;M.lon=p.coords.longitude;setZ(15);addPin(M.lat,M.lon,'');sched();
    },err=>{
      btn.disabled=false;sched();
      if(err&&err.code===1)showToast('Location access is blocked. Click the lock icon in the address bar, allow Location for this site, then try again.','error');
      else if(err&&err.code===3)showToast('Finding your location timed out. Try again.','error');
      else showToast('Your location is unavailable right now.','error');
    },{enableHighAccuracy:false,timeout:20000,maximumAge:60000});
  };
  /* "prompt" and "granted" both go straight to getCurrentPosition, which shows the browser's permission prompt when needed */
  if(navigator.permissions&&navigator.permissions.query){
    navigator.permissions.query({name:'geolocation'}).then(r=>{
      if(r.state==='denied')showToast('Location access is blocked. Click the lock icon in the address bar, allow Location for this site, then try again.','error');
      else go();
    },go);
  }else go();
}

/* ── Opening pins in a maps app ── */
function pinURL(prov,lat,lon,label){
  const ll=lat.toFixed(6)+','+lon.toFixed(6);
  if(prov==='apple')return'https://maps.apple.com/?ll='+ll+'&q='+enc(label||'Pin');
  if(prov==='osm')return'https://www.openstreetmap.org/?mlat='+lat.toFixed(6)+'&mlon='+lon.toFixed(6)+'#map=17/'+lat.toFixed(6)+'/'+lon.toFixed(6);
  if(prov==='geo')return'geo:'+ll+'?q='+ll+'('+enc(label||'Pin')+')';
  return'https://www.google.com/maps/search/?api=1&query='+ll;
}
function openURL(u){if(u.indexOf('geo:')===0){const a=document.createElement('a');a.href=u;document.body.appendChild(a);a.click();a.remove();}else window.open(u,'_blank','noopener,noreferrer');}
window.scMapImgClick=function(img,e){
  let pins=[];try{pins=JSON.parse(img.dataset.mapPins||'[]');}catch(_){}
  const pt=(e.changedTouches&&e.changedTouches[0])||(e.touches&&e.touches[0])||e;
  const r=img.getBoundingClientRect(),fx=(pt.clientX-r.left)/r.width,fy=(pt.clientY-r.top)/r.height;
  const hit=pins.find(p=>Math.abs(fx-p.x)<=p.hw&&fy>=p.y-p.hh&&fy<=p.y+0.01);
  if(hit){e.preventDefault();openURL(hit.u);}else if(typeof pickImg==='function'&&!document.body.classList.contains('viewing-mode'))pickImg(img);
};
window.scMapExportAnchors=function(img){ /* used by export: returns [{href,l,t,w,h}] in % */
  let pins=[];try{pins=JSON.parse(img.dataset.mapPins||'[]');}catch(_){}
  return pins.map(p=>({href:p.u,l:(p.x-p.hw)*100,t:(p.y-p.hh)*100,w:p.hw*200,h:p.hh*100}));
};

/* ── Insert / edit ── */
function buildImage(){
  const g=document.createElement('canvas');g.width=M.w;g.height=M.h;const c=g.getContext('2d');draw(c,true);
  return M.style==='sat'?g.toDataURL('image/jpeg',0.92):g.toDataURL('image/png');
}
function apply(img){
  const ph=pinH(),hw=ph*0.36+6;
  img.dataset.mapState=JSON.stringify({lat:M.lat,lon:M.lon,z:M.z,w:M.w,h:M.h,style:M.style,pins:M.pins,labels:M.labels,link:M.link,prov:M.prov});
  if(M.link&&M.pins.length){
    img.dataset.imgOnclick='map';
    img.dataset.mapPins=JSON.stringify(M.pins.map(p=>{const s=toScreen(p.lat,p.lon);
      return{x:+(s.x/M.w).toFixed(5),y:+(s.y/M.h).toFixed(5),hw:+(hw/M.w).toFixed(5),hh:+((ph+6)/M.h).toFixed(5),u:pinURL(M.prov,p.lat,p.lon,p.label)};}));
    delete img.dataset.imgLink;delete img.dataset.imgRedir;
  }else{delete img.dataset.mapPins;if(img.dataset.imgOnclick==='map'){img.dataset.imgOnclick='none';}}
  img.alt=(M.pins[0]&&M.pins[0].label)?'Map: '+M.pins[0].label:'Map';
}
function doInsert(){
  let src;try{src=buildImage();}catch(e){showToast('Could not render the map image (a tile provider blocked it). Try another style.','error');return;}
  if(editImg&&editImg.isConnected){editImg.src=src;editImg.style.width=M.w+'px';apply(editImg);}
  else{restoreRange();const img=makeImg(src);img.style.width=M.w+'px';apply(img);insertAtCursor(img);}
  try{localStorage.setItem('sc_map_last',JSON.stringify({lat:M.lat,lon:M.lon,z:M.z,style:M.style,w:M.w,h:M.h,prov:M.prov}));}catch(_){}
  editImg=null;closeMdl('mapMdl');scheduleAutoSave();
}

/* ── Modal wiring ── */
function chipSet(id,v){document.querySelectorAll('#'+id+' .sm-chip').forEach(b=>b.classList.toggle('active',b.dataset.v===v));}
function chipWire(id,fn){document.querySelectorAll('#'+id+' .sm-chip').forEach(b=>b.onclick=()=>{chipSet(id,b.dataset.v);fn(b.dataset.v);});}
function init(){
  if(inited)return;inited=true;cv=$('mpCanvas');ctx=cv.getContext('2d');bindCanvas();
  const sw=$('mpSw');COLORS.forEach(c=>{const b=document.createElement('button');b.type='button';b.style.background=c;b.onclick=()=>{if(M.sel>=0){M.pins[M.sel].color=c;selectPin(M.sel);}};sw.appendChild(b);});
  $('mpSearchBtn').onclick=doSearch;$('mpLocate').onclick=locate;
  $('mpSearch').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();doSearch();}});
  $('mpToolPan').onclick=()=>{M.tool='pan';$('mpToolPan').classList.add('active');$('mpToolPin').classList.remove('active');cv.classList.remove('pin');};
  $('mpToolPin').onclick=()=>{M.tool='pin';$('mpToolPin').classList.add('active');$('mpToolPan').classList.remove('active');cv.classList.add('pin');};
  chipWire('mpStyle',v=>{M.style=v;setZ(M.z);sched();});chipWire('mpProv',v=>{M.prov=v;});
  $('mpZin').onclick=()=>zoomAt(M.w/2,M.h/2,Math.round(M.z)+1);$('mpZout').onclick=()=>zoomAt(M.w/2,M.h/2,Math.round(M.z)-1);
  $('mpPinLabel').oninput=e=>{if(M.sel>=0){M.pins[M.sel].label=e.target.value;sched();}};
  $('mpPinDel').onclick=()=>{if(M.sel>=0){M.pins.splice(M.sel,1);selectPin(-1);}};
  document.querySelectorAll('[data-mpsz]').forEach(b=>b.onclick=()=>{const[a,c]=b.dataset.mpsz.split('x');setSize(+a,+c);});
  $('mpW').onchange=()=>setSize(+$('mpW').value,M.h);$('mpH').onchange=()=>setSize(M.w,+$('mpH').value);
  $('mpLabels').onchange=e=>{M.labels=e.target.checked;sched();};
  $('mpLink').onchange=e=>{M.link=e.target.checked;$('mpProv').classList.toggle('mp-off',!M.link);};
  $('mpInsert').onclick=doInsert;
  window.addEventListener('resize',()=>{if($('mapMdl').classList.contains('open'))layout();});
}
window.openMapModal=function(img){
  init();try{saveRange();}catch(_){}
  editImg=null;M.pins=[];M.sel=-1;M.tool='pan';
  let st=null;
  if(img&&img.dataset&&img.dataset.mapState){try{st=JSON.parse(img.dataset.mapState);editImg=img;}catch(_){}}
  if(!st){try{st=JSON.parse(localStorage.getItem('sc_map_last')||'null');}catch(_){}}
  if(st){M.lat=st.lat;M.lon=st.lon;M.z=st.z;M.style=STYLES[st.style]?st.style:'osm';M.w=st.w||720;M.h=st.h||480;M.prov=st.prov||'google';
    if(editImg){M.pins=(st.pins||[]).map(p=>({...p}));M.labels=st.labels!==false;M.link=st.link!==false;}else{M.labels=true;M.link=true;}}
  else{Object.assign(M,{lat:20,lon:10,z:2,style:'osm',w:720,h:480,prov:'google',labels:true,link:true});}
  chipSet('mpStyle',M.style);chipSet('mpProv',M.prov);$('mpLabels').checked=M.labels;$('mpLink').checked=M.link;$('mpProv').classList.toggle('mp-off',!M.link);
  $('mpToolPan').click();selectPin(-1);$('mpRes').classList.remove('on');$('mpSearch').value='';
  $('mpTitle').textContent=editImg?'Edit Map':'Insert Map';$('mpInsert').textContent=editImg?'Update Map':'Insert Map';
  try{SCFlow.togglePreview('mapMdl',false);}catch(_){}openMdl('mapMdl');setTimeout(()=>{setSize(M.w,M.h);},60);
};
})();
