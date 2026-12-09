
/* ===== Insert > Audio =====
   Shown as: Card (poster image drawn from a template), Text, or Button (custom button presets from Insert Link).
   All three reuse the Video player / popup / PDF pipeline. */
(function(){
  var MAX_MB=100, A={file:null,url:'',poster:null,cfg:null,busy:false,_tok:0};
  var W=640,H=200;
  function $(id){return document.getElementById(id)}
  var MIME={mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',oga:'audio/ogg',opus:'audio/ogg',m4a:'audio/mp4',aac:'audio/aac',flac:'audio/flac',weba:'audio/webm'};
  function extOf(n){var m=/\.([a-z0-9]+)(?:[?#].*)?$/i.exec(n||'');return m?m[1].toLowerCase():''}
  function isAudioFile(f){return /^audio\//i.test(f.type)||!!MIME[extOf(f.name)]}
  function mimeOf(f){return f.type&&/^audio\//i.test(f.type)?f.type:(MIME[extOf(f.name)]||'audio/mpeg')}
  function parseUrl(u){
    u=(u||'').trim();if(!u)return null;
    if(!/^https?:\/\//i.test(u))u='https://'+u;
    var name='Audio';
    try{var x=new URL(u);name=decodeURIComponent(x.pathname.split('/').filter(Boolean).pop()||x.hostname)}catch(e){return null}
    return {url:u,label:name,mime:MIME[extOf(u.split('?')[0])]||'audio/mpeg'};
  }
  function niceTitle(n){return String(n||'Audio').replace(/\.[a-z0-9]{1,5}$/i,'').replace(/[_]+/g,' ').trim()||'Audio'}
  function status(m,err){if(err&&typeof showToast==='function')showToast(m,'error')}
  function escH(s){return String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}

  /* ---------- card templates ---------- */
  var TPL=[{id:'classic',name:'Classic'},{id:'light',name:'Light'},{id:'gradient',name:'Gradient'},{id:'minimal',name:'Minimal'},{id:'vinyl',name:'Vinyl'},{id:'cover',name:'Cover'},{id:'neon',name:'Neon'},{id:'paper',name:'Paper'}];
  function lastTpl(){try{var t=localStorage.getItem('sc_aud_tpl');if(t&&TPL.some(function(x){return x.id===t}))return t}catch(e){}return 'classic'}
  function saveTpl(t){try{localStorage.setItem('sc_aud_tpl',t)}catch(e){}}
  function norm(c){
    c=c||{};
    return {t:TPL.some(function(x){return x.id===c.t})?c.t:'classic',title:(c.title==null?'Audio':String(c.title)),sub:String(c.sub||''),
      accent:/^#[0-9a-f]{6}$/i.test(c.accent||'')?c.accent:'#3b82f6',wave:c.wave!==false,cover:c.cover||null,seed:String(c.seed||c.title||'audio')};
  }
  function hash(str){var h=7;for(var i=0;i<str.length;i++)h=(h*31+str.charCodeAt(i))>>>0;return h}
  function bars(seed,n){var a=[],h=hash(seed);for(var i=0;i<n;i++){h=(h*1664525+1013904223)>>>0;a.push(.25+((h>>>8)%75)/100)}return a}
  function rr(x,a,b,w,h,r){x.beginPath();x.moveTo(a+r,b);x.arcTo(a+w,b,a+w,b+h,r);x.arcTo(a+w,b+h,a,b+h,r);x.arcTo(a,b+h,a,b,r);x.arcTo(a,b,a+w,b,r);x.closePath()}
  function fit(x,t,mw){t=String(t||'');if(x.measureText(t).width<=mw)return t;while(t.length>1&&x.measureText(t+'\u2026').width>mw)t=t.slice(0,-1);return t+'\u2026'}
  function rgb(hex){var n=parseInt(hex.slice(1),16);return [n>>16,n>>8&255,n&255]}
  function shade(hex,amt){var q=rgb(hex);function c(v){return Math.max(0,Math.min(255,Math.round(amt<0?v*(1+amt):v+(255-v)*amt)))}return 'rgb('+c(q[0])+','+c(q[1])+','+c(q[2])+')'}
  function alpha(hex,a){var q=rgb(hex);return 'rgba('+q[0]+','+q[1]+','+q[2]+','+a+')'}
  function playBtn(x,cx,cy,r,fill,tri,ring){
    x.beginPath();x.arc(cx,cy,r,0,Math.PI*2);if(fill){x.fillStyle=fill;x.fill()}
    if(ring){x.lineWidth=3;x.strokeStyle=ring;x.stroke()}
    var k=r*.42;x.beginPath();x.moveTo(cx-k*.7,cy-k);x.lineTo(cx-k*.7,cy+k);x.lineTo(cx+k*1.05,cy);x.closePath();x.fillStyle=tri;x.fill();
  }
  function wave(x,x0,cy,w,maxH,c,done,todo,glow){
    var n=Math.max(4,Math.floor(w/14)),b=bars(c.seed,n);
    for(var i=0;i<n;i++){var bh=Math.max(6,maxH*b[i]);x.fillStyle=i<n*.4?done:todo;
      if(glow){x.shadowColor=done;x.shadowBlur=glow}
      rr(x,x0+i*14,cy-bh/2,8,bh,4);x.fill()}
    x.shadowBlur=0;
  }
  function text(x,c,x0,mw,col,subCol,fam,tw,ty0){
    var ty=ty0!=null?ty0:(c.wave?46:(c.sub?84:106));
    x.textAlign='left';x.textBaseline='alphabetic';
    x.font=(tw||'700')+' 22px '+(fam||'system-ui,sans-serif');x.fillStyle=col;x.fillText(fit(x,c.title,mw),x0,ty);
    if(c.sub){x.font='500 15px '+(fam||'system-ui,sans-serif');x.fillStyle=subCol;x.fillText(fit(x,c.sub,mw),x0,ty+26)}
  }
  function coverClip(x,img,a,b,w,h,r){x.save();rr(x,a,b,w,h,r);x.clip();x.drawImage(img,a,b,w,h);x.restore()}
  /* left-hand art: the cover image (with a small play badge) when one is set, otherwise the template's own play button */
  function leftArt(x,img,cx,cy,fallback,glow){
    if(!img){fallback();return}
    var sz=112;
    if(glow){x.shadowColor=glow;x.shadowBlur=14}
    coverClip(x,img,cx-sz/2,cy-sz/2,sz,sz,14);x.shadowBlur=0;
    if(glow){x.lineWidth=2;x.strokeStyle=glow;rr(x,cx-sz/2,cy-sz/2,sz,sz,14);x.stroke()}
    playBtn(x,cx+sz/2-16,cy+sz/2-16,16,'rgba(0,0,0,.6)','#fff',null);
  }
  var DRAW={
    classic:function(x,c,img){
      var g=x.createLinearGradient(0,0,W,H);g.addColorStop(0,'#1f2937');g.addColorStop(1,'#0b1220');x.fillStyle=g;x.fillRect(0,0,W,H);
      leftArt(x,img,72,100,function(){playBtn(x,70,100,34,'rgba(255,255,255,.14)','#fff','rgba(255,255,255,.9)')});
      text(x,c,135,465,'rgba(255,255,255,.95)','rgba(255,255,255,.62)');
      if(c.wave)wave(x,135,140,465,48,c,c.accent,'rgba(255,255,255,.42)');
    },
    light:function(x,c,img){
      x.fillStyle='#ffffff';x.fillRect(0,0,W,H);x.lineWidth=4;x.strokeStyle='#e5e7eb';x.strokeRect(2,2,W-4,H-4);
      leftArt(x,img,72,100,function(){playBtn(x,70,100,34,c.accent,'#fff',null)});
      text(x,c,135,465,'#111827','#6b7280');
      if(c.wave)wave(x,135,140,465,48,c,c.accent,'#d1d5db');
    },
    gradient:function(x,c,img){
      var g=x.createLinearGradient(0,0,W,H);g.addColorStop(0,shade(c.accent,.1));g.addColorStop(1,shade(c.accent,-.55));x.fillStyle=g;x.fillRect(0,0,W,H);
      leftArt(x,img,72,100,function(){playBtn(x,70,100,34,'#ffffff',c.accent,null)});
      text(x,c,135,465,'#ffffff','rgba(255,255,255,.78)');
      if(c.wave)wave(x,135,140,465,48,c,'#ffffff','rgba(255,255,255,.4)');
    },
    minimal:function(x,c,img){
      x.fillStyle='#fafafa';x.fillRect(0,0,W,H);
      var tx=90;if(img){coverClip(x,img,40,26,64,64,10);tx=122}
      x.fillStyle=alpha('#000000',.08);x.fillRect(40,150,W-80,3);x.fillStyle=c.accent;x.fillRect(40,150,(W-80)*.35,3);
      x.beginPath();x.arc(40+(W-80)*.35,151.5,7,0,Math.PI*2);x.fillStyle=c.accent;x.fill();
      if(!img){var k=11;x.beginPath();x.moveTo(44,60-k);x.lineTo(44,60+k);x.lineTo(44+k*1.7,60);x.closePath();x.fillStyle=c.accent;x.fill()}
      x.textAlign='left';x.textBaseline='middle';
      x.font='600 24px system-ui,sans-serif';x.fillStyle='#111827';x.fillText(fit(x,c.title,W-tx-50),tx,c.sub?52:60);
      if(c.sub){x.font='500 15px system-ui,sans-serif';x.fillStyle='#6b7280';x.fillText(fit(x,c.sub,W-tx-50),tx,80)}
      if(c.wave){var n=40,b=bars(c.seed,n);for(var i=0;i<n;i++){x.fillStyle=i<n*.35?c.accent:'#d1d5db';var bh=4+16*b[i];x.fillRect(40+i*((W-80)/n),128-bh/2,3,bh)}}
    },
    vinyl:function(x,c,img){
      var g=x.createLinearGradient(0,0,W,0);g.addColorStop(0,'#0a0a0a');g.addColorStop(1,'#1c1c1f');x.fillStyle=g;x.fillRect(0,0,W,H);
      var cx=100,cy=100,R=84;
      var rg=x.createRadialGradient(cx,cy,10,cx,cy,R);rg.addColorStop(0,'#2a2a2e');rg.addColorStop(1,'#050505');
      x.beginPath();x.arc(cx,cy,R,0,Math.PI*2);x.fillStyle=rg;x.fill();
      for(var r=40;r<R-2;r+=5){x.beginPath();x.arc(cx,cy,r,0,Math.PI*2);x.lineWidth=1;x.strokeStyle='rgba(255,255,255,'+(r%10?'.05':'.1')+')';x.stroke()}
      x.save();x.beginPath();x.arc(cx,cy,30,0,Math.PI*2);x.clip();
      if(img)x.drawImage(img,cx-30,cy-30,60,60);else{x.fillStyle=c.accent;x.fillRect(cx-30,cy-30,60,60)}
      x.restore();
      x.beginPath();x.arc(cx,cy,4,0,Math.PI*2);x.fillStyle='#0a0a0a';x.fill();
      playBtn(x,W-50,100,22,null,c.accent,c.accent);
      text(x,c,210,330,'#f5f5f5','rgba(255,255,255,.6)');
      if(c.wave)wave(x,210,142,330,40,c,c.accent,'rgba(255,255,255,.3)');
    },
    cover:function(x,c,img){
      var g=x.createLinearGradient(0,0,W,H);g.addColorStop(0,'#111827');g.addColorStop(1,'#0f172a');x.fillStyle=g;x.fillRect(0,0,W,H);
      if(img)coverClip(x,img,20,20,160,160,14);
      else{var cg=x.createLinearGradient(20,20,180,180);cg.addColorStop(0,shade(c.accent,.15));cg.addColorStop(1,shade(c.accent,-.5));rr(x,20,20,160,160,14);x.fillStyle=cg;x.fill();
        x.fillStyle='rgba(255,255,255,.9)';x.font='88px system-ui,sans-serif';x.textAlign='center';x.textBaseline='middle';x.fillText('\u266A',100,104)}
      text(x,c,208,400,'#ffffff','rgba(255,255,255,.62)',null,null,56);
      x.fillStyle='rgba(255,255,255,.2)';rr(x,208,128,400,6,3);x.fill();
      x.fillStyle=c.accent;rr(x,208,128,400*.38,6,3);x.fill();
      x.beginPath();x.arc(208+400*.38,131,7,0,Math.PI*2);x.fillStyle='#fff';x.fill();
      playBtn(x,W/2+88,166,20,c.accent,'#fff',null);
    },
    neon:function(x,c,img){
      x.fillStyle='#05060a';x.fillRect(0,0,W,H);
      x.lineWidth=2;x.strokeStyle=alpha(c.accent,.55);x.shadowColor=c.accent;x.shadowBlur=14;rr(x,6,6,W-12,H-12,16);x.stroke();x.shadowBlur=0;
      leftArt(x,img,72,100,function(){x.shadowColor=c.accent;x.shadowBlur=16;playBtn(x,70,100,32,null,c.accent,c.accent);x.shadowBlur=0},c.accent);
      x.shadowColor=c.accent;x.shadowBlur=10;text(x,c,135,465,'#ffffff','rgba(255,255,255,.65)');x.shadowBlur=0;
      if(c.wave)wave(x,135,140,465,48,c,c.accent,alpha(c.accent,.35),16);
    },
    paper:function(x,c,img){
      x.fillStyle='#f6efe0';x.fillRect(0,0,W,H);
      x.setLineDash([8,6]);x.lineWidth=2;x.strokeStyle='#b9a98a';x.strokeRect(10,10,W-20,H-20);x.setLineDash([]);
      leftArt(x,img,72,100,function(){x.fillStyle=c.accent;x.font='72px Georgia,serif';x.textAlign='center';x.textBaseline='middle';x.fillText('\u266B',72,100)});
      text(x,c,135,465,'#3b2f1a','#7a6a4c','Georgia,"Times New Roman",serif','italic 700');
      if(c.wave){var n=Math.floor(465/10),b=bars(c.seed,n);for(var i=0;i<n;i++){var bh=4+40*b[i];x.fillStyle=i<n*.4?c.accent:'#a89a7a';x.fillRect(135+i*10,142-bh/2,2,bh)}}
    }
  };
  var _imgCache={};
  function loadImg(src){
    if(!src)return Promise.resolve(null);
    if(_imgCache[src])return _imgCache[src];
    return _imgCache[src]=new Promise(function(res){var i=new Image();i.onload=function(){res(i)};i.onerror=function(){res(null)};i.src=src});
  }
  function render(cfg,q){
    var c=norm(cfg);
    return loadImg(c.cover).then(function(img){
      var cv=document.createElement('canvas');cv.width=W;cv.height=H;var x=cv.getContext('2d');
      try{DRAW[c.t](x,c,img)}catch(e){console.warn('[audio card]',e)}
      return cv.toDataURL('image/jpeg',q||.9);
    });
  }
  window.scAudioCardRender=render;


  /* ---------- Text / Button chips ---------- */
  var BASE_PRESET={id:'__default',name:'Default blue',style:'background:#1976d2;color:#fff;padding:8px 20px;border-radius:6px;border:none;font-weight:600;font-size:14px;text-decoration:none;display:inline-block;cursor:pointer;font-family:inherit;'};
  var PRESETS=[BASE_PRESET],_pl=null;
  function loadPresets(){
    if(_pl)return _pl;
    var f=window.loadCustomLinkPresets;
    _pl=(typeof f==='function'?f():Promise.resolve([])).then(function(a){PRESETS=[BASE_PRESET].concat(Array.isArray(a)?a:[]);return PRESETS}).catch(function(){return PRESETS});
    return _pl;
  }
  var PLAY_SVG='<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true" style="vertical-align:-.15em;margin-right:.4em"><path d="M7 4.5v15l13-7.5z"/></svg>';
  function dnorm(d,name){
    d=d||{};
    return {mode:(d.mode==='text'||d.mode==='button')?d.mode:'card',label:d.label!=null?String(d.label):niceTitle(name),
      color:/^#[0-9a-f]{6}$/i.test(d.color||'')?d.color:'#1976d2',ul:d.ul!==false,icon:d.icon!==false,preset:d.preset||'__default',style:d.style||BASE_PRESET.style};
  }
  function chipStyle(d){
    if(d.mode==='button')return String(d.style||BASE_PRESET.style).replace(/;?\s*$/,';')+'text-decoration:none;display:inline-block;cursor:pointer;';
    return 'color:'+d.color+';text-decoration:'+(d.ul?'underline':'none')+';cursor:pointer;';
  }
  function chipInner(d){return (d.icon?PLAY_SVG:'')+escH(d.label||'Audio')}
  function makeChipEl(data,d,cfg){
    var direct=data.kind==='direct';
    var el=document.createElement(direct?'a':'span');
    el.className='sc-audio-chip';el.setAttribute('contenteditable','false');
    if(direct){el.setAttribute('href',data.src);el.setAttribute('target','_blank');el.setAttribute('rel','noopener noreferrer')}
    el.dataset.video='1';el.dataset.audio='1';el.dataset.audioMode=d.mode;
    el.dataset.videoKind=data.kind;el.dataset.videoSrc=data.src;el.dataset.videoMime=data.mime;el.dataset.videoName=data.name;
    el.dataset.audioDisp=JSON.stringify(d);if(cfg)el.dataset.audioCard=JSON.stringify(cfg);
    el.title='Click to play \u00b7 right-click or hold to edit';
    el.setAttribute('style',chipStyle(d));el.innerHTML=chipInner(d);
    return el;
  }
  function makeCardEl(data,cfg,poster,d){
    var img=makeImg(poster);
    img.dataset.video='1';img.dataset.audio='1';img.dataset.audioMode='card';
    img.dataset.audioCard=JSON.stringify(cfg);if(d)img.dataset.audioDisp=JSON.stringify(d);
    img.dataset.videoKind=data.kind;img.dataset.videoSrc=data.src;img.dataset.videoMime=data.mime;img.dataset.videoName=data.name;
    img.alt='Audio: '+cfg.title;img.title='Double-click to play';
    img.style.cssText='max-width:100%;height:auto;width:360px;border-radius:10px;cursor:pointer;';
    if(typeof solidImgDefault==='function'&&solidImgDefault()){img.dataset.solid='1';img.style.display='inline-block';img.style.verticalAlign='bottom'}
    return img;
  }
  function dataOf(el){return {kind:el.dataset.videoKind||'file',src:el.dataset.videoSrc||'',mime:el.dataset.videoMime||'audio/mpeg',name:el.dataset.videoName||'Audio'}}

  /* "Show as" picker shared by the insert and edit modals */
  function dispUI(host,pre,onChange){
    var D=dnorm({},'Audio'),touched=false,shown=24;
    host.innerHTML=
      '<div class="scf-seg" id="'+pre+'Seg"><button type="button" class="scf-seg-btn on" data-m="card">Card</button><button type="button" class="scf-seg-btn" data-m="text">Text</button><button type="button" class="scf-seg-btn" data-m="button">Button</button></div>'+
      '<div class="aud-chip-panel" id="'+pre+'Chip" style="display:none">'+
        '<label class="gm-f">Label<input type="text" class="scf-input" id="'+pre+'Label" maxlength="80" autocomplete="off"/></label>'+
        '<div class="aud-tog"><span>Play icon</span><label class="toggle-switch"><input type="checkbox" id="'+pre+'Icon" checked/><span class="toggle-slider"></span></label></div>'+
        '<div id="'+pre+'TextOpts" style="display:none"><div class="aud-tog"><span>Colour</span><input type="color" class="aud-color" id="'+pre+'Color" value="#1976d2"/></div><div class="aud-tog"><span>Underline</span><label class="toggle-switch"><input type="checkbox" id="'+pre+'Ul" checked/><span class="toggle-slider"></span></label></div></div>'+
        '<div id="'+pre+'BtnOpts" style="display:none"><input type="text" class="scf-input" id="'+pre+'Search" placeholder="Search buttons\u2026" autocomplete="off" style="margin-top:10px;width:100%;box-sizing:border-box"/><div class="aud-presets" id="'+pre+'Presets"></div></div>'+
        '<div class="aud-chip-prev" id="'+pre+'ChipPrev"></div>'+
      '</div>';
    function q(id){return $(pre+id)}
    function prev(){
      var box=q('ChipPrev');if(!box)return;box.innerHTML='';
      var sp=document.createElement('span');sp.setAttribute('style',chipStyle(D));sp.innerHTML=chipInner(D);box.appendChild(sp);
    }
    function vis(){
      host.querySelectorAll('#'+pre+'Seg .scf-seg-btn').forEach(function(b){b.classList.toggle('on',b.dataset.m===D.mode)});
      q('Chip').style.display=D.mode==='card'?'none':'';
      q('TextOpts').style.display=D.mode==='text'?'':'none';
      q('BtnOpts').style.display=D.mode==='button'?'':'none';
      if(D.mode==='button')loadPresets().then(renderPresets);
      if(D.mode!=='card')prev();
    }
    function renderPresets(){
      var list=q('Presets');if(!list)return;list.innerHTML='';
      var f=(q('Search').value||'').toLowerCase().trim();
      var all=f?PRESETS.filter(function(p){return String(p.name).toLowerCase().indexOf(f)>-1}):PRESETS;
      all.slice(0,shown).forEach(function(pr){
        var it=document.createElement('div');it.className='aud-preset'+(pr.id===D.preset?' on':'');
        var a=document.createElement('a');a.href='#';a.setAttribute('style',String(pr.style).replace(/;?\s*$/,';')+'text-decoration:none;');a.onclick=function(){return false};a.innerHTML=chipInner({label:D.label,icon:D.icon});
        var sm=document.createElement('small');sm.textContent=pr.name;
        it.appendChild(a);it.appendChild(sm);
        it.onclick=function(){D.preset=pr.id;D.style=pr.style;renderPresets();prev();onChange&&onChange('preset')};
        list.appendChild(it);
      });
      if(all.length>shown){
        var mb=document.createElement('button');mb.type='button';mb.className='scf-seg-btn aud-more';mb.textContent='Show more ('+(all.length-shown)+')';
        mb.onclick=function(){shown+=30;renderPresets()};list.appendChild(mb);
      }
      if(!all.length){var e=document.createElement('small');e.textContent='No buttons match.';list.appendChild(e)}
    }
    host.querySelectorAll('#'+pre+'Seg .scf-seg-btn').forEach(function(b){b.onclick=function(){D.mode=b.dataset.m;vis();onChange&&onChange('mode')}});
    q('Label').oninput=function(){D.label=this.value;touched=true;prev();onChange&&onChange('label')};
    q('Icon').onchange=function(){D.icon=this.checked;prev();if(D.mode==='button')renderPresets();onChange&&onChange('icon')};
    q('Color').oninput=function(){D.color=this.value;prev();onChange&&onChange('color')};
    q('Ul').onchange=function(){D.ul=this.checked;prev();onChange&&onChange('ul')};
    q('Search').oninput=function(){shown=24;renderPresets()};
    return {
      get:function(){return Object.assign({},D)},
      set:function(d,name,isTouched){
        D=dnorm(d,name);touched=!!isTouched;shown=24;
        q('Label').value=D.label;q('Icon').checked=D.icon;q('Color').value=D.color;q('Ul').checked=D.ul;q('Search').value='';
        vis();
      },
      setLabel:function(l){if(touched)return;D.label=l;q('Label').value=l;if(D.mode!=='card')prev()},
      refreshPresets:function(){if(D.mode==='button')renderPresets()}
    };
  }
  var UI_C=null;

  /* ---------- insert modal ---------- */
  var _name='';
  function setPrev(p,name){
    var box=$('audPicked'),th=$('audPickedThumb'),nm=$('audPickedName'),b=$('audInsertBtn');
    if(p){_name=name||_name||'Audio';if(th)th.src=p;if(nm)nm.textContent=_name;if(box)box.classList.add('show')}
    else{_name='';if(th)th.removeAttribute('src');if(nm)nm.textContent='';if(box)box.classList.remove('show')}
    if(b)b.disabled=!p;
  }
  function makePrev(name){
    var tok=++A._tok,cfg=norm({t:lastTpl(),title:niceTitle(name),seed:name});
    A.cfg=cfg;
    return render(cfg).then(function(p){if(tok!==A._tok)return;A.poster=p;setPrev(p,name)});
  }
  window.audClearPick=function(){
    A.file=null;A.url='';A.poster=null;A.cfg=null;A._tok++;
    var f=$('audFile'),u=$('audUrl');if(f)f.value='';if(u)u.value='';
    setPrev(null);
  };
  function toDataURL(f){return new Promise(function(res,rej){var r=new FileReader();r.onload=function(){res(r.result)};r.onerror=function(){rej(r.error)};r.readAsDataURL(f)})}
  window.openAudioModal=function(){
    try{saveRange()}catch(e){}
    A={file:null,url:'',poster:null,cfg:null,busy:false,_tok:A._tok+1};
    $('audFile').value='';$('audUrl').value='';setPrev(null);var _dt=$('audSrcDriveTab');if(_dt)_dt.style.display=(typeof _googleUser!=='undefined'&&_googleUser)?'':'none';audSrcTab('upload',true);
    openMdl('audioMdl');
  };
  window.audPickFile=function(inp){
    var f=inp.files&&inp.files[0];if(!f)return;
    if(!isAudioFile(f)){status('That is not an audio file.',true);inp.value='';return}
    if(f.size>MAX_MB*1048576){status('File is over '+MAX_MB+' MB \u2014 paste a link instead.',true);inp.value='';return}
    $('audUrl').value='';A.file=f;A.url='';makePrev(f.name);
  };
  window.audUrlChanged=function(){
    var raw=$('audUrl').value.trim();
    if(raw){$('audFile').value='';A.file=null}
    var p=parseUrl(raw);
    if(!p){A.poster=null;A.url='';A.cfg=null;A._tok++;setPrev(null);return}
    A.url=p.url;makePrev(p.label);
  };
  window.audSrcTab=function(name,silent){
    document.querySelectorAll('#audSrcSeg .scf-seg-btn').forEach(function(b){b.classList.toggle('on',b.dataset.src===name)});
    document.querySelectorAll('#audioMdl .scf-pane').forEach(function(p){p.classList.toggle('on',p.dataset.pane===name)});
    if(name==='url'&&!silent)setTimeout(function(){var u=$('audUrl');if(u)u.focus()},60);
  };
  (function(){
    var b=$('audUploadBtn');if(!b)return;
    b.ondragover=function(e){e.preventDefault();b.classList.add('drag')};
    b.ondragleave=function(){b.classList.remove('drag')};
    b.ondrop=function(e){e.preventDefault();b.classList.remove('drag');var f=e.dataTransfer.files[0];if(f)audPickFile({files:[f],value:''})};
  })();
  window.audInsert=async function(){
    if(A.busy)return;
    var raw=$('audUrl').value.trim(),p=A.file?null:parseUrl(raw);
    if(!A.file&&!p){status('Choose an audio file or paste a link first.',true);return}
    A.busy=true;
    try{
      var name=A.file?A.file.name:p.label;
      var d=dnorm({mode:'card'},name);
      var data=A.file?{kind:'file',src:await toDataURL(A.file),mime:mimeOf(A.file),name:name}:{kind:'direct',src:p.url,mime:p.mime,name:name};
      var cfg=A.cfg||norm({t:lastTpl(),title:niceTitle(name),seed:name});
      var el;
      el=makeCardEl(data,cfg,A.poster||await render(cfg),d);
      restoreRange();insertAtCursor(el);
      closeMdl('audioMdl');scheduleAutoSave();
      showToast('Audio inserted \u2014 right-click or hold it to change how it looks','success');
    }catch(e){status('Insert failed: '+e.message,true)}
    A.busy=false;
  };

  /* ---------- edit modal (opened from the image popup's Edit) ---------- */
  var E={el:null,cfg:null,_t:null,_n:0};
  function cfgOf(el){
    var c={};try{c=JSON.parse(el.dataset.audioCard||'{}')||{}}catch(e){}
    var nm=el.dataset.videoName||'Audio';
    if(c.title==null)c.title=niceTitle(nm);
    if(!c.seed)c.seed=nm;
    return norm(c);
  }
  function dispOf(el,cfg){
    var d=null;try{d=JSON.parse(el.dataset.audioDisp||'null')}catch(e){}
    d=d||{};d.mode=el.dataset.audioMode||d.mode||'card';
    if(d.label==null)d.label=cfg.title;
    return d;
  }
  function buildTpls(){
    var g=$('audcTpls');if(!g)return;
    g.innerHTML='';
    TPL.forEach(function(t){
      var b=document.createElement('button');b.type='button';b.className='aud-tpl';b.dataset.t=t.id;
      var im=document.createElement('img');im.alt='';var lb=document.createElement('span');lb.textContent=t.name;
      b.appendChild(im);b.appendChild(lb);
      b.onclick=function(){E.cfg.t=t.id;audcRefresh(true)};
      g.appendChild(b);
    });
  }
  function audcRefresh(now){
    clearTimeout(E._t);
    var run=function(){
      var n=++E._n,cfg=norm(E.cfg);
      render(cfg).then(function(p){if(n===E._n){var pv=$('audcPrev');if(pv)pv.src=p}});
      document.querySelectorAll('#audcTpls .aud-tpl').forEach(function(b){
        b.classList.toggle('on',b.dataset.t===cfg.t);
        var c2=Object.assign({},cfg,{t:b.dataset.t});
        render(c2,.6).then(function(p){if(n===E._n){var im=b.querySelector('img');if(im)im.src=p}});
      });
    };
    if(now)run();else E._t=setTimeout(run,180);
  }
  window.audcChanged=function(){
    if(!E.cfg)return;
    E.cfg.title=$('audcTitle').value;E.cfg.sub=$('audcSub').value;E.cfg.accent=$('audcAccent').value;E.cfg.wave=$('audcWave').checked;
    audcRefresh(false);
  };
  window.audcPickCover=function(inp){
    var f=inp.files&&inp.files[0];if(!f||!E.cfg)return;
    if(!/^image\//i.test(f.type)){status('That is not an image.',true);inp.value='';return}
    var r=new FileReader();
    r.onload=function(){
      var i=new Image();
      i.onload=function(){
        var S2=320,cv=document.createElement('canvas');cv.width=cv.height=S2;var x=cv.getContext('2d');
        var m=Math.min(i.naturalWidth,i.naturalHeight),sx=(i.naturalWidth-m)/2,sy=(i.naturalHeight-m)/2;
        x.drawImage(i,sx,sy,m,m,0,0,S2,S2);
        E.cfg.cover=cv.toDataURL('image/jpeg',.85);
        var cc=$('audcCoverClear');if(cc)cc.style.display='';
        inp.value='';audcRefresh(true);
      };
      i.onerror=function(){status('Could not read that image.',true)};
      i.src=r.result;
    };
    r.readAsDataURL(f);
  };
  window.audcClearCover=function(){
    if(!E.cfg)return;E.cfg.cover=null;var cc=$('audcCoverClear');if(cc)cc.style.display='none';audcRefresh(true);
  };
  function syncCardOnly(){var c=$('audcCardOnly');if(c&&UI_C)c.style.display=UI_C.get().mode==='card'?'':'none'}
  window.audCardEdit=function(el){
    if(!el)return;
    E.el=el;window.__audCardImg=el;E.cfg=cfgOf(el);
    if(!UI_C)UI_C=dispUI($('audcDisp'),'audc',function(k){if(k==='mode'){syncCardOnly();if(UI_C.get().mode==='card')audcRefresh(true)}});
    UI_C.set(dispOf(el,E.cfg),E.cfg.title,true);syncCardOnly();
    $('audcTitle').value=E.cfg.title;$('audcSub').value=E.cfg.sub;$('audcAccent').value=E.cfg.accent;$('audcWave').checked=E.cfg.wave;
    var cc=$('audcCoverClear');if(cc)cc.style.display=E.cfg.cover?'':'none';
    buildTpls();audcRefresh(true);
    openMdl('audioCardMdl');
  };
  window.audCardApply=async function(){
    var el=E.el;if(!el||!E.cfg)return;
    var cfg=norm(E.cfg),d=UI_C.get(),data=dataOf(el);
    if(!String(d.label||'').trim())d.label=cfg.title||niceTitle(data.name);
    var keep=[];for(var n=el.parentElement;n;n=n.parentElement){if(n.scrollHeight>n.clientHeight)keep.push([n,n.scrollTop])}
    function restore(){keep.forEach(function(k){k[0].scrollTop=k[1]})}
    try{
      var out;
      if(d.mode==='card'){
        var poster=await render(cfg);
        if(el.tagName==='IMG'){
          el.src=poster;el.dataset.audioCard=JSON.stringify(cfg);el.dataset.audioDisp=JSON.stringify(d);el.alt='Audio: '+cfg.title;out=el;
        }else{out=makeCardEl(data,cfg,poster,d);el.replaceWith(out)}
        saveTpl(cfg.t);
      }else{
        out=makeChipEl(data,d,cfg);el.replaceWith(out);
      }
      try{if(window.S&&S.lockedImgs)S.lockedImgs.delete(el)}catch(e){}
      restore();requestAnimationFrame(restore);setTimeout(restore,150);setTimeout(restore,500);
      closeMdl('audioCardMdl');scheduleAutoSave();
      showToast('Audio updated','success');
    }catch(e){status('Could not update: '+e.message,true)}
    E.el=null;
  };

  /* ---------- playing / popup for text & button chips; touch double-tap for cards ---------- */
  var _svp=window.scVideoPlay;
  window.scVideoPlay=function(){
    var n=Date.now();if(n-(window.scVideoPlay._t||0)<600)return;
    window.scVideoPlay._t=n;return _svp.apply(this,arguments);
  };
  function inEd(n){return !!(n&&n.closest&&n.closest('#editorArea'))}
  function chipAt(t){var c=t&&t.closest&&t.closest('.sc-audio-chip');return c&&inEd(c)?c:null}
  var heldAt=0,holdT=null,lastTap={el:null,t:0,x:0,y:0};
  function viewing(){return document.body.classList.contains('viewing-mode')}
  document.addEventListener('click',function(e){
    var c=chipAt(e.target);if(!c)return;
    e.preventDefault();e.stopPropagation();
    if(Date.now()-heldAt<700)return;
    window.scVideoPlay(c);
  },true);
  document.addEventListener('contextmenu',function(e){
    var c=chipAt(e.target);if(!c)return;
    e.preventDefault();e.stopPropagation();heldAt=Date.now();
    if(viewing())return;
    try{showImgPopup(c,e.clientX,e.clientY)}catch(err){}
  },true);
  document.addEventListener('touchstart',function(e){
    clearTimeout(holdT);
    var c=chipAt(e.target);if(!c||viewing())return;
    var t=e.touches[0],x=t.clientX,y=t.clientY;
    holdT=setTimeout(function(){heldAt=Date.now();try{showImgPopup(c,x,y-10)}catch(err){}},500);
  },{capture:true,passive:true});
  ['touchmove','touchcancel'].forEach(function(n){document.addEventListener(n,function(){clearTimeout(holdT)},{capture:true,passive:true})});
  document.addEventListener('touchend',function(e){
    clearTimeout(holdT);
    var img=e.target&&e.target.closest&&e.target.closest('img[data-audio="1"]');
    if(!img||!inEd(img)||!e.changedTouches||!e.changedTouches[0])return;
    var now=Date.now(),ct=e.changedTouches[0];
    if(lastTap.el===img&&now-lastTap.t<350&&Math.hypot(ct.clientX-lastTap.x,ct.clientY-lastTap.y)<30){lastTap.el=null;window.scVideoPlay(img)}
    else lastTap={el:img,t:now,x:ct.clientX,y:ct.clientY};
  },{capture:true,passive:true});
})();
