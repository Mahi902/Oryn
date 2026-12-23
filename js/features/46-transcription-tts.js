
/* Transcription — text → speech; the reverse of Dictation. Enabled from Assistive Writing → Transcription.
   While reading: floating panel on wide screens, banner under the toolbar on small screens (Snippets styles, like Dictation). */
(function(){
  var LS='sc_transcription_v1',on=false,speaking=false,paused=false,ss=window.speechSynthesis,panel,bar,total=0,idx=0,live='',queue=[],watch=0,who='',done=null,report=null;
  function tell(err){var f=report;report=null;if(f)f(err);}
  function finish(){tell('canceled');var f=done;done=null;who='';if(f)f();}
  function $(id){return document.getElementById(id);}
  try{on=JSON.parse(localStorage.getItem(LS)||'{}').enabled===true;}catch(_){}
  function toast(m,t){if(typeof showToast==='function')showToast(m,t||'info');}
  function ic(n,z){return '<span class="material-symbols-outlined" data-dwi="'+n+'"'+(z?' style="font-size:'+z+'px"':'')+'>'+n+'</span>';}
  function setIcon(el,n){if(!el)return;el.textContent=n;el.setAttribute('data-dwi',n);}
  function reg(){try{['volume_up','stop_circle','play_arrow','pause'].forEach(function(n){window.DWI&&window.DWI.register(n);});}catch(_){}}
  function chunks(t){
    var out=[],parts=t.replace(/\s+/g,' ').match(/[^.!?]+[.!?]*\s*/g)||[],cur='';
    parts.forEach(function(p){if((cur+p).length>200&&cur){out.push(cur);cur='';}cur+=p;});
    if(cur.trim())out.push(cur);return out;
  }
  function gather(preferSel){
    var sel=getSelection();
    if(sel.rangeCount&&!sel.isCollapsed&&sel.toString().trim())return sel.toString();
    var pcs=[].slice.call(document.querySelectorAll('#editorArea .page-content'));
    if(!preferSel&&sel.rangeCount){
      var r=sel.getRangeAt(0),n=r.startContainer,pc=(n.nodeType===3?n.parentElement:n).closest('.page-content'),i=pcs.indexOf(pc);
      if(i>=0){var rest=document.createRange();rest.setStart(r.startContainer,r.startOffset);rest.setEndAfter(pc.lastChild||pc);
        return [rest.toString()].concat(pcs.slice(i+1).map(function(p){return p.innerText;})).join(' ');}
    }
    return pcs.map(function(p){return p.innerText;}).join(' ');
  }
  /* ── panel (wide screens) + banner (small screens) ── */
  function build(){
    if(panel)return;reg();
    panel=document.createElement('div');panel.id='scTransPanel';panel.className='snippet-panel';panel.setAttribute('role','status');panel.setAttribute('aria-live','polite');
    panel.innerHTML=
      '<div class="snippet-panel-head"><span class="snippet-panel-title">Transcription <span id="stStatus"></span></span><button type="button" class="snippet-panel-close" id="stClose" title="Stop reading">'+ic('close')+'</button></div>'+
      '<div class="snippet-panel-list"><div class="snippet-row" id="stRow" title="Pause / resume"><span class="snippet-row-num">'+ic('volume_up',11)+'</span><span class="snippet-row-text" id="stLive" style="unicode-bidi:plaintext"></span></div></div>'+
      '<div class="snippet-panel-hint">Tap the line to pause or resume.</div>'+
      '<div class="snippet-panel-foot"><button type="button" class="snippet-panel-btn" id="stPause">'+ic('pause',15)+'<span>Pause</span></button><button type="button" class="snippet-panel-btn primary" id="stStop">'+ic('close',15)+'Stop</button></div>';
    document.body.appendChild(panel);
    bar=document.createElement('div');bar.id='scTransBar';bar.className='snippet-toolbar';bar.setAttribute('role','status');bar.setAttribute('aria-live','polite');
    bar.innerHTML=
      '<span class="snippet-toolbar-label">Transcription</span>'+
      '<div class="snippet-toolbar-chips"><span class="snippet-chip" id="stChip" title="Pause / resume" style="max-width:none;flex:1;min-width:0"><span class="snippet-chip-num">'+ic('volume_up',10)+'</span><span class="snippet-chip-text" id="stChipTxt" style="unicode-bidi:plaintext"></span></span></div>'+
      '<button type="button" class="snippet-toolbar-add" id="stBarPause" title="Pause / resume">'+ic('pause',16)+'</button>'+
      '<button type="button" class="snippet-toolbar-done" id="stBarStop" title="Stop reading">'+ic('close',16)+'Stop</button>';
    var sn=$('snippetToolbar'),tb=document.querySelector('.toolbar'),after=$('scDictBar')||sn;
    if(after&&after.parentNode)after.parentNode.insertBefore(bar,after.nextSibling);
    else if(tb&&tb.parentNode)tb.parentNode.insertBefore(bar,tb.nextSibling);else document.body.appendChild(bar);
    [panel,bar].forEach(function(el){el.addEventListener('mousedown',function(e){e.preventDefault();});});
    ['stClose','stStop','stBarStop'].forEach(function(id){$(id).addEventListener('click',function(){stop();});});
    ['stPause','stBarPause','stRow','stChip'].forEach(function(id){$(id).addEventListener('click',togglePause);});
    window.addEventListener('resize',layout);
  }
  function layout(){
    if(!panel)return;
    var dp=$('scDictPanel'),sp=$('snippetPanel'),push=0;
    if(dp&&dp.classList.contains('open')&&dp.offsetHeight)push=dp.offsetHeight+12;
    if(sp&&sp.classList.contains('open')&&sp.offsetHeight)push=Math.max(push,sp.offsetHeight+12);
    panel.style.bottom=push?(22+push)+'px':'';
    var h=0,anyOn=false;
    ['snippetToolbar','scDictBar','scTransBar'].forEach(function(id){var e=$(id);if(e&&e.classList.contains('open')&&e.offsetHeight){h+=e.offsetHeight;anyOn=true;}});
    if(anyOn){document.body.classList.add('sc-snippet-bar-on');document.documentElement.style.setProperty('--sc-snippet-h',h+'px');}
    else if(!(sp&&sp.classList.contains('open')))document.body.classList.remove('sc-snippet-bar-on');
  }
  function render(){
    if(!panel)return;
    var label=(who?who+' · ':'')+(paused?'Paused':'Reading…'),pos=total>1?' '+Math.min(idx+1,total)+'/'+total:'';
    $('stStop').lastChild.textContent=who?'Cancel':'Stop';
    $('stBarStop').lastChild.textContent=who?'Cancel':'Stop';
    var t=live.length>90?live.slice(0,90)+'…':live;
    $('stStatus').textContent=label+pos;
    $('stLive').textContent=paused?'Paused — tap to resume':(t||label);
    $('stChipTxt').textContent=paused?'Paused — tap to resume':(t||label);
    setIcon(panel.querySelector('#stPause .material-symbols-outlined'),paused?'play_arrow':'pause');
    panel.querySelector('#stPause span:last-child').textContent=paused?'Resume':'Pause';
    setIcon(panel.querySelector('#stRow .material-symbols-outlined'),paused?'pause':'volume_up');
    setIcon(bar.querySelector('#stBarPause .material-symbols-outlined'),paused?'play_arrow':'pause');
    setIcon(bar.querySelector('#stChip .material-symbols-outlined'),paused?'pause':'volume_up');
    layout();
  }
  function showUi(v){
    if(v){build();panel.classList.add('open');bar.classList.add('open');render();}
    else if(panel){panel.classList.remove('open');bar.classList.remove('open');layout();}
  }
  /* ── state sync ── */
  function sync(){
    speaking=!!(ss&&(ss.speaking||ss.pending));
    if(!speaking){paused=false;showUi(false);finish();}
    var b=$('tbTranscribeBtn');
    if(b){b.style.display=on?'':'none';b.classList.toggle('active',speaking);b.setAttribute('aria-pressed',speaking?'true':'false');
      setIcon(b.querySelector('.material-symbols-outlined'),speaking?'stop_circle':'volume_up');
      try{window.dispatchEvent(new Event('resize'));}catch(_){}}
    var t=$('awTranscription');if(t)t.checked=on;
    var p=$('awTranscriptionPanel');if(p)p.style.display=on?'':'none';
    var l=$('stStartLbl');if(l)l.textContent=speaking?'Stop Transcription':'Start Transcription';
    var sb=$('stStartBtn');if(sb)setIcon(sb.querySelector('.material-symbols-outlined'),speaking?'stop_circle':'volume_up');
    var r=$('tpReadBtn');if(r)r.style.display=on?'':'none';
  }
  function stop(quiet){if(!ss)return;clearTimeout(watch);queue=[];ss.cancel();speaking=false;paused=false;live='';finish();sync();if(!quiet)toast('Stopped reading','success');}
  function togglePause(){
    if(!speaking)return;
    if(paused){ss.resume();paused=false;}else{ss.pause();paused=true;}
    render();
  }
  function start(sel){
    if(!ss||!window.SpeechSynthesisUtterance)return toast('Read aloud isn’t supported on this device.','error');
    var q=chunks(gather(sel).trim());
    if(!q.length)return toast('Nothing to read.','error');
    finish();play(q);
  }
  /* A short message from someone else (an add-on agent), shown in the same panel / banner.
     Returns false instead of interrupting anything that is already being read. */
  function say(text,name,onDone,onStatus){
    if(!on||!ss||!window.SpeechSynthesisUtterance||ss.speaking||ss.pending)return false;
    var q=chunks((name+' said, '+text).trim());
    if(!q.length)return false;
    finish();who=name;done=onDone||null;report=onStatus||null;play(q);return true;
  }
  function play(q,plain){
    clearTimeout(watch);if(ss.speaking||ss.pending)ss.cancel();ss.resume();
    total=q.length;idx=0;paused=false;live=q[0];
    var lang=/[\u0980-\u09FF]/.test(q.join(' '))?'bn-BD':(document.documentElement.lang||navigator.language||'en-US');
    var base=lang.split('-')[0].toLowerCase();
    var vs=ss.getVoices().filter(function(v){return v.lang.replace('_','-').split('-')[0].toLowerCase()===base;});
    var voice=vs.filter(function(v){return v.default;})[0]||vs.filter(function(v){return v.localService;})[0]||vs[0];
    /* queue keeps a reference to each utterance so its events are not lost to garbage collection */
    queue=q.map(function(c,i){
      var u=new SpeechSynthesisUtterance(c);if(!plain){u.lang=lang;if(voice)u.voice=voice;}
      u.onstart=function(){clearTimeout(watch);tell('');idx=i;live=c.trim();render();};
      u.onerror=function(e){
        if(e.error==='canceled'||e.error==='interrupted')return;
        /* a voice that is listed but broken: try once more with the device default (not for Bangla) */
        if(!plain&&i===0&&base!=='bn'&&/^(synthesis-failed|voice-unavailable|language-unavailable|network)$/.test(e.error)){queue=[];ss.cancel();play(q,true);return;}
        tell(e.error);stop(true);toast('Read aloud failed: '+e.error+' ('+lang+')','error');
      };
      if(i===q.length-1)u.onend=function(){setTimeout(sync,50);};
      return u;
    });
    queue.forEach(function(u){ss.speak(u);});
    watch=setTimeout(function(){if(who){tell('no-start');stop(true);}toast('No speech started. Check that this device has a voice for '+lang+'.','error');},5000);
    speaking=true;sync();showUi(true);
  }
  function toggle(sel){
    if(!on)return toast('Transcription is off. Turn it on in the sidebar under Assistive Writing first.','error');
    if(speaking||(ss&&(ss.speaking||ss.pending)))stop();else start(!!sel);
  }
  function setEnabled(v){on=!!v;if(!on)stop(true);try{localStorage.setItem(LS,JSON.stringify({enabled:on}));}catch(_){}sync();}
  var t=$('awTranscription');if(t)t.addEventListener('change',function(){setEnabled(this.checked);});
  var _t=window.toggleAssistiveWriting;
  if(typeof _t==='function')window.toggleAssistiveWriting=function(){var r=_t.apply(this,arguments);sync();return r;};
  window.addEventListener('pagehide',function(){try{ss.cancel();}catch(_){}});
  document.addEventListener('visibilitychange',function(){if(document.hidden)stop(true);});
  window.SCTranscribe={toggle:toggle,start:start,say:say,sayReports:true,stop:stop,pause:togglePause,setEnabled:setEnabled,isActive:function(){return speaking;}};
  sync();
})();
