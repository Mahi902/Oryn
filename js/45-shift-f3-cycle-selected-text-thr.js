
/* Shift+F3 — cycle selected text through Title Case → UPPERCASE → lowercase (Word-style) */
(function(){
  function offsetOf(pc,node,off){var w=document.createTreeWalker(pc,NodeFilter.SHOW_TEXT),n,t=0;while(n=w.nextNode()){if(n===node)return t+off;t+=n.nodeValue.length;}return -1;}
  function pointAt(pc,pos){var w=document.createTreeWalker(pc,NodeFilter.SHOW_TEXT),n,t=0,last=null;while(n=w.nextNode()){last=n;if(pos<=t+n.nodeValue.length)return[n,pos-t];t+=n.nodeValue.length;}return last?[last,last.nodeValue.length]:null;}
  function conv(str,mode,prev){
    var out='';
    for(var i=0;i<str.length;i++){var ch=str[i],r=ch;
      if(mode==='upper')r=ch.toUpperCase();else if(mode==='lower')r=ch.toLowerCase();
      else r=/[\s\-\u2013\u2014("\u201c\u2018\/]/.test(prev)||prev===''?ch.toUpperCase():ch.toLowerCase();
      out+=r.length===ch.length?r:ch;prev=ch;}
    return out;
  }
  document.addEventListener('keydown',function(e){
    if(!(e.shiftKey&&e.key==='F3'))return;
    var sel=getSelection();
    if(!sel.rangeCount||sel.isCollapsed)return;
    var r=sel.getRangeAt(0),pc=r.commonAncestorContainer;pc=(pc.nodeType===3?pc.parentElement:pc).closest('.page-content');
    if(!pc||!pc.isContentEditable)return;
    e.preventDefault();
    var txt=sel.toString();
    var mode=txt===txt.toUpperCase()&&txt!==txt.toLowerCase()?'lower':(txt===txt.toLowerCase()?'title':'upper');
    var a=offsetOf(pc,r.startContainer,r.startOffset),b=offsetOf(pc,r.endContainer,r.endOffset);
    if(a<0||b<0)return;
    var pieces=[],w=document.createTreeWalker(pc,NodeFilter.SHOW_TEXT),n,t=0;
    while(n=w.nextNode()){var L=n.nodeValue.length,s0=Math.max(a,t),e0=Math.min(b,t+L);
      if(e0>s0)pieces.push({n:n,s:s0-t,e:e0-t,abs:s0});t+=L;}
    var prev='';pieces.forEach(function(p){var seg=p.n.nodeValue.slice(p.s,p.e);p.out=conv(seg,mode,prev||(p.s>0?p.n.nodeValue[p.s-1]:''));prev=seg.slice(-1);});
    for(var i=pieces.length-1;i>=0;i--){
      var p=pieces[i];if(p.out===p.n.nodeValue.slice(p.s,p.e))continue;
      var rg=document.createRange();rg.setStart(p.n,p.s);rg.setEnd(p.n,p.e);sel.removeAllRanges();sel.addRange(rg);
      document.execCommand('insertText',false,p.out);
    }
    var A=pointAt(pc,a),B=pointAt(pc,b);
    if(A&&B){var nr=document.createRange();nr.setStart(A[0],A[1]);nr.setEnd(B[0],B[1]);sel.removeAllRanges();sel.addRange(nr);}
    if(typeof showToast==='function')showToast({title:'Title Case',upper:'UPPERCASE',lower:'lowercase'}[mode==='title'?'title':mode],'success');
  },true);
})();
