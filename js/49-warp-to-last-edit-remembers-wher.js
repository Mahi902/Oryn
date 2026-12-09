
/* Warp to last edit — remembers where you last typed so you can jump back after scrolling away. */
(function(){
  var last=null;
  function inEditor(n){var el=n&&(n.nodeType===3?n.parentElement:n);return el&&el.closest&&el.closest('#editorArea .page-content');}
  function remember(){
    var s=getSelection();if(!s.rangeCount)return;
    var r=s.getRangeAt(0);if(!inEditor(r.startContainer))return;
    last=r.cloneRange();last.collapse(false);
  }
  document.addEventListener('input',function(e){if(e.target.closest&&e.target.closest('#editorArea'))remember();},true);
  window.warpToLastEdit=function(){
    if(!last||!last.startContainer.isConnected||!inEditor(last.startContainer))
      return showToast('No recent edit to jump to','error');
    var n=last.startContainer,el=n.nodeType===3?n.parentElement:n,pc=el.closest('.page-content');
    if(pc&&pc.focus)pc.focus({preventScroll:true});
    var s=getSelection();s.removeAllRanges();s.addRange(last.cloneRange());
    el.scrollIntoView({block:'center',behavior:'smooth'});
  };
})();
