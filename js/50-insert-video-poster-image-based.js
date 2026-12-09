
/* ===== Insert > Video (poster-image based, so resize/drag/lock/export all reuse the image pipeline) ===== */
(function(){
  var MAX_MB=150, V={file:null,url:'',poster:null,kind:null,embed:null,busy:false,_tok:null}, playerEl=null;
  function $(id){return document.getElementById(id)}
  function parseUrl(u){
    u=(u||'').trim(); if(!u) return null;
    if(!/^https?:\/\//i.test(u)) u='https://'+u;
    var m;
    if((m=/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i.exec(u)))
      return {kind:'embed',url:u,embed:'https://www.youtube.com/embed/'+m[1]+'?autoplay=1&rel=0',thumb:'https://i.ytimg.com/vi/'+m[1]+'/hqdefault.jpg',label:'YouTube video'};
    if((m=/vimeo\.com\/(?:video\/)?(\d+)/i.exec(u)))
      return {kind:'embed',url:u,embed:'https://player.vimeo.com/video/'+m[1]+'?autoplay=1',label:'Vimeo video'};
    var host='Video'; try{host=new URL(u).hostname}catch(e){}
    return {kind:'direct',url:u,label:host};
  }
  function drawPlay(x,w,h){
    x.fillStyle='rgba(0,0,0,.28)';x.fillRect(0,0,w,h);
    var r=Math.min(w,h)*.13,cx=w/2,cy=h/2;
    x.beginPath();x.arc(cx,cy,r,0,Math.PI*2);x.fillStyle='rgba(0,0,0,.62)';x.fill();
    x.lineWidth=Math.max(2,r*.08);x.strokeStyle='rgba(255,255,255,.9)';x.stroke();
    x.beginPath();x.moveTo(cx-r*.28,cy-r*.42);x.lineTo(cx-r*.28,cy+r*.42);x.lineTo(cx+r*.5,cy);x.closePath();x.fillStyle='#fff';x.fill();
  }
  function genericPoster(label){
    var c=document.createElement('canvas');c.width=640;c.height=360;var x=c.getContext('2d');
    var g=x.createLinearGradient(0,0,640,360);g.addColorStop(0,'#1f2937');g.addColorStop(1,'#0b1220');x.fillStyle=g;x.fillRect(0,0,640,360);
    drawPlay(x,640,360);
    x.fillStyle='rgba(255,255,255,.85)';x.font='600 20px system-ui,sans-serif';x.textAlign='center';
    x.fillText(String(label||'Video').slice(0,48),320,335);
    return c.toDataURL('image/jpeg',.85);
  }
  function framePoster(src,cors){
    return new Promise(function(res){
      var v=document.createElement('video'),done=false,t;
      function fin(r){if(done)return;done=true;clearTimeout(t);try{v.removeAttribute('src');v.load()}catch(e){}res(r)}
      t=setTimeout(function(){fin(null)},12000);
      v.muted=true;v.preload='auto';v.playsInline=true;if(cors)v.crossOrigin='anonymous';
      v.onerror=function(){fin(null)};
      v.onloadeddata=function(){try{v.currentTime=Math.min(0.5,(v.duration||1)/10)}catch(e){fin(null)}};
      v.onseeked=function(){
        try{
          var w=640,h=Math.round(w*(v.videoHeight||360)/(v.videoWidth||640));
          var c=document.createElement('canvas');c.width=w;c.height=h;var x=c.getContext('2d');
          x.drawImage(v,0,0,w,h);drawPlay(x,w,h);fin(c.toDataURL('image/jpeg',.85));
        }catch(e){fin(null)}
      };
      v.src=src;
    });
  }
  function imgPoster(src){
    return new Promise(function(res){
      var i=new Image();i.crossOrigin='anonymous';
      i.onload=function(){try{var w=640,h=Math.round(w*i.naturalHeight/i.naturalWidth),c=document.createElement('canvas');c.width=w;c.height=h;var x=c.getContext('2d');x.drawImage(i,0,0,w,h);drawPlay(x,w,h);res(c.toDataURL('image/jpeg',.85))}catch(e){res(null)}};
      i.onerror=function(){res(null)};i.src=src;
    });
  }
  function status(m,err){if(err&&typeof showToast==='function')showToast(m,'error')}
  var _vidName='';
  function setPrev(p,name){
    var box=$('vidPicked'),th=$('vidPickedThumb'),nm=$('vidPickedName'),b=$('vidInsertBtn');
    if(p){_vidName=name||_vidName||'Video';if(th)th.src=p;if(nm)nm.textContent=_vidName;if(box)box.classList.add('show')}
    else{_vidName='';if(th)th.removeAttribute('src');if(nm)nm.textContent='';if(box)box.classList.remove('show')}
    if(b)b.disabled=!p;
  }
  window.vidClearPick=function(){
    V.file=null;V.url='';V.poster=null;V.kind=null;V.embed=null;V._tok=null;
    var f=$('vidFile'),u=$('vidUrl');if(f)f.value='';if(u)u.value='';
    setPrev(null);
  };
  function toDataURL(f){return new Promise(function(res,rej){var r=new FileReader();r.onload=function(){res(r.result)};r.onerror=function(){rej(r.error)};r.readAsDataURL(f)})}

  window.openVideoModal=function(){
    try{saveRange()}catch(e){}
    V={file:null,url:'',poster:null,kind:null,embed:null,busy:false,_tok:null};
    $('vidFile').value='';$('vidUrl').value='';setPrev(null);var _dt=$('vidSrcDriveTab');if(_dt)_dt.style.display=(typeof _googleUser!=='undefined'&&_googleUser)?'':'none';vidSrcTab('upload',true);
        openMdl('videoMdl');
  };
  window.vidPickFile=function(inp){
    var f=inp.files&&inp.files[0];if(!f)return;
    if(!/^video\//i.test(f.type)&&!/\.(mp4|webm|ogv|ogg|mov|m4v|mkv)$/i.test(f.name)){status('That is not a video file.',true);inp.value='';return}
    if(f.size>MAX_MB*1048576){status('File is over '+MAX_MB+' MB — paste a link instead.',true);inp.value='';return}
    $('vidUrl').value='';V.file=f;V.kind='file';V._tok=null;V.poster=genericPoster(f.name);setPrev(V.poster,f.name);
    var u=URL.createObjectURL(f);
    framePoster(u,false).then(function(p){URL.revokeObjectURL(u);V.poster=p||genericPoster(f.name);setPrev(V.poster,f.name)});
  };
  window.vidUrlChanged=function(){
    var raw=$('vidUrl').value.trim();
    if(raw){$('vidFile').value='';V.file=null}
    var p=parseUrl(raw);
    if(!p){V.poster=null;setPrev(null);return}
    V.kind=p.kind;V.url=p.url;V.embed=p.embed||null;V._tok=p.url;
    var job=p.thumb?imgPoster(p.thumb):(p.kind==='direct'?framePoster(p.url,true):Promise.resolve(null));
    job.then(function(po){if(V._tok!==p.url)return;V.poster=po||genericPoster(p.label);setPrev(V.poster,p.label)});
  };
  window.vidSrcTab=function(name,silent){
    document.querySelectorAll('#vidSrcSeg .scf-seg-btn').forEach(function(b){b.classList.toggle('on',b.dataset.src===name)});
    document.querySelectorAll('#videoMdl .scf-pane').forEach(function(p){p.classList.toggle('on',p.dataset.pane===name)});
    if(name==='url'&&!silent)setTimeout(function(){var u=$('vidUrl');if(u)u.focus()},60);
  };
  (function(){
    var b=$('vidUploadBtn');if(!b)return;
    b.ondragover=function(e){e.preventDefault();b.classList.add('drag')};
    b.ondragleave=function(){b.classList.remove('drag')};
    b.ondrop=function(e){e.preventDefault();b.classList.remove('drag');var f=e.dataTransfer.files[0];if(f)vidPickFile({files:[f],value:''})};
  })();
  window.vidInsert=async function(){
    if(V.busy)return;
    var raw=$('vidUrl').value.trim(),p=V.file?null:parseUrl(raw);
    if(!V.file&&!p){status('Choose a video file or paste a link first.',true);return}
    V.busy=true;
    try{
      var poster=V.file?(V.poster||genericPoster(V.file.name)):((V.poster&&V.url===p.url)?V.poster:genericPoster(p.label));
      var img=makeImg(poster);
      img.dataset.video='1';
      var name='';
      if(V.file){
        name=V.file.name;
        img.dataset.videoKind='file';
        img.dataset.videoSrc=await toDataURL(V.file);
        img.dataset.videoMime=V.file.type||'video/mp4';
        img.dataset.videoName=name;
      }else{
        name=p.label;
        img.dataset.videoKind=p.kind;img.dataset.videoSrc=p.url;
        if(p.embed)img.dataset.videoEmbed=p.embed;
      }
      img.alt='Video: '+name;
      img.title='Double-click to play';
      img.style.cssText='max-width:100%;height:auto;width:480px;border-radius:6px;cursor:pointer;';
      if(typeof solidImgDefault==='function'&&solidImgDefault()){img.dataset.solid='1';img.style.display='inline-block';img.style.verticalAlign='bottom'}
      restoreRange();insertAtCursor(img);
      closeMdl('videoMdl');scheduleAutoSave();
      showToast('Video inserted — double-click to play','success');
    }catch(e){status('Insert failed: '+e.message,true)}
    V.busy=false;
  };

  /* ---------- in-editor player ---------- */
  function closePlayer(){
    if(!playerEl)return;
    var v=playerEl.querySelector('video,audio');if(v)try{v.pause()}catch(e){}
    if(playerEl._blob)URL.revokeObjectURL(playerEl._blob);
    playerEl.remove();playerEl=null;
  }
  window.scVideoPlay=async function(img){
    var k=img.dataset.videoKind,src=img.dataset.videoSrc;if(!src)return;
    closePlayer();
    var wrap=document.createElement('div');
    wrap.style.cssText='position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.82);display:flex;align-items:center;justify-content:center;padding:4vmin';
    var box=document.createElement('div');
    var isA=img.dataset.audio==='1';
    box.style.cssText=isA?'position:relative;width:min(520px,100%);background:#111827;border-radius:14px;overflow:hidden;padding:44px 18px 18px;box-sizing:border-box':'position:relative;width:min(960px,100%);aspect-ratio:16/9;max-height:100%;background:#000;border-radius:10px;overflow:hidden';
    var m,blob=null;
    if(k==='embed'){
      m=document.createElement('iframe');m.src=img.dataset.videoEmbed||src;m.allow='autoplay; fullscreen; picture-in-picture';m.allowFullscreen=true;
      m.style.cssText='width:100%;height:100%;border:0';
    }else{
      if(k==='file'){try{blob=URL.createObjectURL(await (await fetch(src)).blob())}catch(e){blob=null}}
      m=document.createElement(isA?'audio':'video');m.src=blob||src;m.controls=true;m.autoplay=true;if(!isA)m.playsInline=true;
      m.style.cssText=isA?'width:100%;display:block':'width:100%;height:100%;background:#000';
    }
    var x=document.createElement('button');x.type='button';x.textContent='\u2715';x.setAttribute('aria-label','Close video');
    x.style.cssText='position:absolute;top:8px;right:8px;z-index:2;width:34px;height:34px;border:0;border-radius:50%;background:rgba(0,0,0,.6);color:#fff;font-size:16px;cursor:pointer';
    x.onclick=closePlayer;
    box.appendChild(m);box.appendChild(x);wrap.appendChild(box);
    wrap._t=Date.now();
    wrap.addEventListener('mousedown',function(e){if(e.target===wrap&&Date.now()-wrap._t>500)closePlayer()});
    wrap._blob=blob;document.body.appendChild(wrap);playerEl=wrap;
  };
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&playerEl)closePlayer()});
  function vidAt(e){var i=e.target&&e.target.closest&&e.target.closest('img[data-video="1"]');return i&&i.closest('#editorArea')?i:null}
  document.addEventListener('dblclick',function(e){var i=vidAt(e);if(i){e.preventDefault();e.stopPropagation();scVideoPlay(i)}},true);
  document.addEventListener('click',function(e){
    if(!document.body.classList.contains('viewing-mode'))return;
    var i=vidAt(e);if(i){e.preventDefault();e.stopPropagation();scVideoPlay(i)}
  },true);

  /* image context popup: Play button for videos */
  var _sp=window.showImgPopup;
  window.showImgPopup=function(img){
    var r=_sp.apply(this,arguments);
    var isV=!!(img&&img.dataset&&img.dataset.video==='1');
    var isA=isV&&img.dataset.audio==='1';   /* audio cards: Edit replaces Play (double-click still plays) */
    var b=$('imgPlayBtn');if(b)b.style.display=(isV&&!isA)?'':'none';
    /* videos have no editor: hide Edit in the popup and in its collapsed row */
    var eb=$('imgEditAttrBtn');if(eb)eb.style.display=(isV&&!isA)?'none':'';
    var cr=$('imgCollapsedRow');
    if(cr)cr.querySelectorAll('.cpp-btn').forEach(function(c){
      var t=(c.textContent||'').trim();
      if(t==='Edit')c.style.display=(isV&&!isA)?'none':'';
      else if(t==='Play')c.style.display=(isV&&!isA)?'':'none';
    });
    return r;
  };
  /* no edit dialog for videos (e.g. picked from the hold-to-browse list) */
  var _oea=window.openEditImgAttrs;
  window.openEditImgAttrs=function(){
    var t=window._imgPopupTarget||(typeof _imgPopupTarget!=='undefined'?_imgPopupTarget:null);
    if(t&&t.dataset&&t.dataset.video==='1'){try{hideImgPopup()}catch(e){}if(t.dataset.audio==='1'&&window.audCardEdit)window.audCardEdit(t);return}
    return _oea.apply(this,arguments);
  };
  window.scVideoPlayPopup=function(){var t=_imgPopupTarget;hideImgPopup();if(t)scVideoPlay(t)};

  /* DOCX / other exports that ask for an image link: linked videos open their URL */
  var _eh=window.imgExportHref;
  window.imgExportHref=function(img){
    var h=_eh.apply(this,arguments);
    if(!h&&img&&img.dataset&&img.dataset.video==='1'&&img.dataset.videoKind!=='file')return img.dataset.videoSrc;
    return h;
  };

  /* ---------- PDF: link annotations for linked videos, queue for embedded ones ---------- */
  window.scVideoPdfQueue=function(pdf,pageEl,CR,sx,sy){
    try{
      pageEl.querySelectorAll('img[data-video="1"],.sc-audio-chip').forEach(function(img){
        var r=img.getBoundingClientRect();if(r.width<1||r.height<1)return;
        var relX=r.left-CR.left,relY=r.top-CR.top;if(relX<-2||relY<-2)return;
        if(img.dataset.videoKind!=='file'){
          try{pdf.link(relX*sx,relY*sy,r.width*sx,r.height*sy,{url:img.dataset.videoSrc})}catch(e){}
          return;
        }
        (window._pdfVideoQueue=window._pdfVideoQueue||[]).push({
          page:pdf.internal.getCurrentPageInfo().pageNumber-1,
          x:relX*sx,y:relY*sy,w:r.width*sx,h:r.height*sy,
          src:img.dataset.videoSrc,mime:img.dataset.videoMime||(img.dataset.audio==='1'?'audio/mpeg':'video/mp4'),name:img.dataset.videoName||(img.dataset.audio==='1'?'audio':'video'),audio:img.dataset.audio==='1'
        });
      });
    }catch(e){console.warn('[video pdf queue]',e)}
  };
  var EXT={'video/mp4':'mp4','video/webm':'webm','video/ogg':'ogv','video/quicktime':'mov','video/x-m4v':'m4v','video/x-matroska':'mkv','audio/mpeg':'mp3','audio/mp3':'mp3','audio/wav':'wav','audio/x-wav':'wav','audio/wave':'wav','audio/ogg':'ogg','audio/mp4':'m4a','audio/x-m4a':'m4a','audio/aac':'aac','audio/flac':'flac','audio/x-flac':'flac','audio/webm':'weba','audio/opus':'opus'};
  window._pdfApplyVideos=async function(){
    var q=window._pdfVideoQueue;
    if(!q||!q.length||!S.pdfBlob)return;
    var PL=window.PDFLib;
    if(!PL){showToast('pdf-lib failed to load — videos/audio were not embedded in the PDF','error');return}
    try{
      var st=$('pdfStatus');if(st)st.textContent='Embedding video\u2026';
      await delay(20);
      var PDFDocument=PL.PDFDocument,PDFName=PL.PDFName,PDFString=PL.PDFString,PDFHexString=PL.PDFHexString,PDFDict=PL.PDFDict,PDFArray=PL.PDFArray;
      var doc=await PDFDocument.load(await S.pdfBlob.arrayBuffer(),{ignoreEncryption:true});
      var ctx=doc.context,K=72/25.4,cache=new Map(),n=0;
      var lblFont=null;try{lblFont=await doc.embedFont(PL.StandardFonts.Helvetica)}catch(e){}
      /* name tree so any viewer lists the video under Attachments */
      var namesDict=doc.catalog.lookupMaybe(PDFName.of('Names'),PDFDict);
      if(!namesDict){namesDict=ctx.obj({});doc.catalog.set(PDFName.of('Names'),namesDict)}
      var efTree=namesDict.lookupMaybe(PDFName.of('EmbeddedFiles'),PDFDict),efArr;
      if(!efTree){efArr=ctx.obj([]);efTree=ctx.obj({Names:efArr});namesDict.set(PDFName.of('EmbeddedFiles'),efTree)}
      else efArr=efTree.lookup(PDFName.of('Names'),PDFArray);
      for(var i=0;i<q.length;i++){
        var v=q[i],ent=cache.get(v.src);
        if(!ent){
          var bytes=new Uint8Array(await (await fetch(v.src)).arrayBuffer());
          var mime=v.mime||(v.audio?'audio/mpeg':'video/mp4'),fname=(v.audio?'audio':'video')+String(++n).padStart(2,'0')+'.'+(EXT[mime]||(v.audio?'mp3':'mp4'));
          var stream=ctx.register(ctx.stream(bytes,{Type:'EmbeddedFile',Subtype:mime,Params:{Size:bytes.length}}));
          var fs=ctx.register(ctx.obj({Type:'Filespec',F:PDFString.of(fname),UF:PDFHexString.fromText(fname),Desc:PDFHexString.fromText(v.name||fname),EF:{F:stream,UF:stream}}));
          var clip=ctx.register(ctx.obj({Type:'MediaClip',S:'MCD',N:PDFString.of(fname),D:fs,CT:PDFString.of(mime),P:{TF:PDFString.of('TEMPALWAYS')}}));
          var rend=ctx.register(ctx.obj({Type:'Rendition',S:'MR',N:PDFString.of(fname),C:clip}));
          efArr.push(PDFHexString.fromText(fname));efArr.push(fs);
          ent={rend:rend,fname:fname,fs:fs};cache.set(v.src,ent);
        }
        var page=doc.getPage(v.page),H=page.getSize().height;
        var x1=v.x*K,x2=(v.x+v.w)*K,y2=H-v.y*K,y1=H-(v.y+v.h)*K;
        var aRef=ctx.nextRef();
        ctx.assign(aRef,ctx.obj({
          Type:'Annot',Subtype:'Screen',Rect:[x1,y1,x2,y2],F:4,T:PDFString.of(ent.fname),
          P:page.ref,MK:{},
          A:{Type:'Action',S:'Rendition',OP:0,R:ent.rend,AN:aRef}
        }));
        page.node.addAnnot(aRef);
        /* visible fallback for non-Acrobat viewers: "Open video" pill + attachment icon that opens the embedded file */
        try{
          if(lblFont&&(x2-x1)>90&&(y2-y1)>30){
            var txt=v.audio?'Open audio':'Open video',fs9=9,tw=lblFont.widthOfTextAtSize(txt,fs9),ph=18,pw=tw+30,px=x1+6,py=y1+6;
            page.drawRectangle({x:px,y:py,width:pw,height:ph,color:PL.rgb(0,0,0),opacity:.72,borderWidth:0});
            page.drawText(txt,{x:px+22,y:py+5.5,size:fs9,font:lblFont,color:PL.rgb(1,1,1)});
            var fRef=ctx.register(ctx.obj({
              Type:'Annot',Subtype:'FileAttachment',Rect:[px+3,py+2,px+19,py+16],F:4,
              FS:ent.fs,Name:'Paperclip',Contents:PDFHexString.fromText((v.audio?'Open audio: ':'Open video: ')+ent.fname),C:[1,1,1],P:page.ref
            }));
            page.node.addAnnot(fRef);
          }
        }catch(e){console.warn('[video label]',e)}
      }
      S.pdfBlob=new Blob([await doc.save()],{type:'application/pdf'});
    }catch(e){
      console.error('[PDF video]',e);
      showToast('Could not embed video in PDF: '+e.message,'error');
    }
    window._pdfVideoQueue=[];
  };
})();
