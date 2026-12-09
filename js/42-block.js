
(function(){
  var K='sc-ext-analysis',x=document.getElementById('wcExtToggle'),box=document.getElementById('wcExtended');
  if(!x||!box)return;
  try{x.checked=localStorage.getItem(K)==='1';}catch(_){}
  function apply(){
    box.style.display=x.checked?'':'none';
    try{localStorage.setItem(K,x.checked?'1':'0');}catch(_){}
    var d=document.getElementById('wcDropdown'),o=d&&d.classList.contains('open');
    if(x.checked&&o){window.__echoScan&&window.__echoScan();window.__rhyScan&&window.__rhyScan();}
    if(!x.checked){window.echoClear&&window.echoClear();window.__rhyClear&&window.__rhyClear();}
  }
  x.addEventListener('change',apply);apply();
})();
