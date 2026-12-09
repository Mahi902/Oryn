
(function(){
  var STOP=new Set('that this with from have they been were will would there their what when which about your into than then them these those some such only also more most very just over under while where because could should being each other after before again once here does doing done both many much like even still same make made'.split(' '));
  var N=40,cur=null,idx=0,groups={},timer=null;
  function open(){var d=document.getElementById('wcDropdown'),x=document.getElementById('wcExtToggle');return d&&d.classList.contains('open')&&x&&x.checked;}
  function tokens(){
    var out=[],re=/[A-Za-z\u00C0-\u024F']+/g;
    document.querySelectorAll('#editorArea .page-content').forEach(function(pg){
      var w=document.createTreeWalker(pg,NodeFilter.SHOW_TEXT);var n;
      while(n=w.nextNode()){var m;re.lastIndex=0;while(m=re.exec(n.nodeValue)){out.push({w:m[0].toLowerCase().replace(/^'+|'+$/g,''),n:n,s:m.index,e:m.index+m[0].length});}}
    });return out;
  }
  function rng(t){var r=new Range();r.setStart(t.n,t.s);r.setEnd(t.n,t.e);return r;}
  function scan(){
    var T=tokens(),last={},flag={};groups={};
    T.forEach(function(t,i){
      if(t.w.length<4||STOP.has(t.w))return;
      var p=last[t.w];
      if(p!==undefined&&i-p<=N){flag[p]=1;flag[i]=1;}
      last[t.w]=i;
    });
    Object.keys(flag).forEach(function(i){var t=T[i];(groups[t.w]=groups[t.w]||[]).push(t);});
    // sentence openers
    var full=T.map(function(t){return t;}),op={};
    document.querySelectorAll('#editorArea .page-content').forEach(function(pg){
      var tx=pg.innerText||'';(tx.match(/(?:^|[.!?]\s+|\n)([A-Za-z']+)/g)||[]).forEach(function(m){
        var w=m.replace(/^[.!?\s]+/,'').toLowerCase();if(w.length>1)op[w]=(op[w]||0)+1;});
    });
    var ops=Object.entries(op).filter(function(e){return e[1]>=3;}).sort(function(a,b){return b[1]-a[1];}).slice(0,8);
    var ks=Object.keys(groups).sort(function(a,b){return groups[b].length-groups[a].length;});
    var total=ks.reduce(function(a,k){return a+groups[k].length;},0);
    set('echo-words',ks.length);set('echo-total',total);set('echo-openers',ops.length);
    document.getElementById('echo-list').innerHTML=ks.length?ks.slice(0,24).map(function(k){return '<span class="wc-pill" data-w="'+k+'"><b>'+k+'</b><em>'+groups[k].length+'</em></span>';}).join(''):'<span class="wc-empty">Nothing repeated nearby</span>';
    document.getElementById('echo-open-list').innerHTML=ops.length?ops.map(function(e){return '<span class="wc-pill"><b>'+e[0]+'</b><em>'+e[1]+'</em></span>';}).join(''):'<span class="wc-empty">None</span>';
    paint();
  }
  function set(id,v){var e=document.getElementById(id);if(e)e.textContent=v;}
  function paint(){
    if(!window.CSS||!CSS.highlights)return;
    var all=[];Object.keys(groups).forEach(function(k){groups[k].forEach(function(t){all.push(rng(t));});});
    CSS.highlights.set('echo-all',new Highlight(...all));
    if(cur&&groups[cur]){var t=groups[cur][idx%groups[cur].length];CSS.highlights.set('echo-pick',new Highlight(rng(t)));}
    else CSS.highlights.delete('echo-pick');
  }
  window.__echoScan=scan;
  window.echoClear=function(){cur=null;if(window.CSS&&CSS.highlights){CSS.highlights.delete('echo-all');CSS.highlights.delete('echo-pick');}};
  var _t=window.toggleWordCountExpand;
  window.toggleWordCountExpand=function(){_t.apply(this,arguments);if(open())scan();else window.echoClear();};
  document.addEventListener('click',function(e){
    var r=e.target.closest&&e.target.closest('#echoRange .wc-pill');
    if(r){N=+r.dataset.n;mark();scan();return;}
    var p=e.target.closest&&e.target.closest('#echo-list .wc-pill');
    if(p){var w=p.dataset.w;idx=(w===cur)?idx+1:0;cur=w;paint();var t=groups[w][idx%groups[w].length];
      if(t.n.parentElement)t.n.parentElement.scrollIntoView({block:'center',behavior:'smooth'});}
  });
  function mark(){document.querySelectorAll('#echoRange .wc-pill').forEach(function(b){b.classList.toggle('on',+b.dataset.n===N);});}
  document.addEventListener('input',function(e){
    if(!open()||!(e.target.closest&&e.target.closest('#editorArea')))return;
    clearTimeout(timer);timer=setTimeout(scan,900);
  });
  mark();
})();
