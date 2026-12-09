
(function(){
  var S=[],timer=null;
  function open(){var d=document.getElementById('wcDropdown'),x=document.getElementById('wcExtToggle');return d&&d.classList.contains('open')&&x&&x.checked;}
  function set(id,v){var e=document.getElementById(id);if(e)e.textContent=v;}
  function scan(){
    S=[];
    document.querySelectorAll('#editorArea .page-content').forEach(function(pg){
      var nodes=[],txt='',w=document.createTreeWalker(pg,NodeFilter.SHOW_TEXT),n;
      while(n=w.nextNode()){nodes.push({n:n,o:txt.length});txt+=n.nodeValue+(/\s$/.test(n.nodeValue)?'':' ');}
      function at(off){for(var i=nodes.length-1;i>=0;i--)if(off>=nodes[i].o)return[nodes[i].n,Math.min(off-nodes[i].o,nodes[i].n.nodeValue.length)];return null;}
      var re=/[^.!?\n]+[.!?]*/g,m;
      while(m=re.exec(txt)){
        var c=(m[0].match(/[A-Za-z\u00C0-\u024F0-9']+/g)||[]).length;if(c<1)continue;
        var a=at(m.index+(m[0].length-m[0].trimStart().length)),b=at(m.index+m[0].trimEnd().length);
        if(a&&b)S.push({c:c,a:a,b:b});
      }
    });
    var box=document.getElementById('rhy-bars');if(!box)return;
    var mx=0,sum=0,lg=0;S.forEach(function(x){sum+=x.c;if(x.c>mx)mx=x.c;if(x.c>=30)lg++;});
    set('rhy-avg',S.length?(sum/S.length).toFixed(1)+' words':'0');set('rhy-max',mx+' words');set('rhy-long',lg);
    box.innerHTML=S.length?S.slice(0,240).map(function(x,i){return '<i data-i="'+i+'" class="'+(x.c>=30?'long':'')+'" title="'+x.c+' words" style="height:'+Math.max(8,Math.min(100,x.c/40*100))+'%"></i>';}).join(''):'<span class="wc-empty">No data</span>';
  }
  function clear(){if(window.CSS&&CSS.highlights)CSS.highlights.delete('rhy-pick');}
  window.__rhyScan=scan;window.__rhyClear=clear;
  var _t=window.toggleWordCountExpand;
  window.toggleWordCountExpand=function(){_t.apply(this,arguments);if(open())scan();else clear();};
  document.addEventListener('click',function(e){
    var b=e.target.closest&&e.target.closest('#rhy-bars i');if(!b)return;
    var x=S[+b.dataset.i];if(!x)return;
    try{var r=new Range();r.setStart(x.a[0],x.a[1]);r.setEnd(x.b[0],x.b[1]);
      if(window.CSS&&CSS.highlights)CSS.highlights.set('rhy-pick',new Highlight(r));
      var el=x.a[0].parentElement;if(el)el.scrollIntoView({block:'center',behavior:'smooth'});}catch(_){}
  });
  document.addEventListener('input',function(e){
    if(!open()||!(e.target.closest&&e.target.closest('#editorArea')))return;
    clearTimeout(timer);timer=setTimeout(scan,1000);
  });
})();
