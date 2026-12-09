
(function(){
  function build(find){
    var rx=document.getElementById('frRegex').checked,cs=document.getElementById('frCase').checked,ww=document.getElementById('frWord').checked;
    var src=rx?find:find.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    if(ww)src='\\b(?:'+src+')\\b';
    return {re:new RegExp(src,'g'+(cs?'':'i')),rx:rx};
  }
  window.doFindReplace=function(doReplace){
    lazyHydrateAll(false);
    var find=document.getElementById('frFindInput').value,rep=document.getElementById('frReplaceInput').value;
    if(!find)return showToast('Enter a search term','error');
    var b;try{b=build(find);}catch(e){return showToast('Invalid regular expression','error');}
    var pageNums=getPagesForSearch(document.getElementById('frPages').value),total=0;
    pageNums.forEach(function(n){
      var pc=getPageContentByIndex(n);if(!pc)return;
      var w=document.createTreeWalker(pc,NodeFilter.SHOW_TEXT),nodes=[],t;
      while(t=w.nextNode()){var p=t.parentElement;if(p&&p.closest('script,style'))continue;nodes.push(t);}
      var changed=false;
      nodes.forEach(function(nd){
        var v=nd.nodeValue,c=0;
        var out=v.replace(b.re,function(m){
          if(!m.length)return m;c++;
          if(!b.rx)return rep;
          var a=[].slice.call(arguments);
          return rep.replace(/\$(\d+|&)/g,function(_,k){return k==='&'?m:(typeof a[+k]==='string'?a[+k]:'');});
        });
        total+=c;
        if(doReplace&&c){nd.nodeValue=out;changed=true;}
      });
      if(changed)pc.dispatchEvent(new Event('input',{bubbles:true}));
    });
    var el=document.getElementById('frCount');
    if(doReplace){el.textContent='Replaced '+total+' occurrence'+(total!==1?'s':'')+'.';showToast('Replaced '+total+' occurrence(s)','success');}
    else el.textContent=total?'Found '+total+' occurrence'+(total!==1?'s':'')+' across pages '+pageNums.join(', '):'Not found.';
  };
})();
