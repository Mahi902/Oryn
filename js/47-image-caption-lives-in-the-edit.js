
/* Image caption — lives in the Edit Image screen under Alt text. Style, position and optional "Figure N." numbering. */
(function(){
  var STY={
    plain:'text-align:center;font-size:.85em;color:#555;',
    italic:'text-align:center;font-size:.85em;color:#555;font-style:italic;',
    boxed:'text-align:center;font-size:.85em;color:#444;border:1px solid #dcdfe4;background:#f6f7f9;padding:6px 12px;border-radius:8px;width:fit-content;max-width:92%;box-sizing:border-box;',
    label:'text-align:center;font-size:.72em;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#1976d2;'
  };
  function $(id){return document.getElementById(id);}
  function val(g){var a=$(g).querySelector('.sm-chip.active');return a?a.dataset.v:'';}
  function hostOf(img){
    var b=img.closest('p,div,li,td,th,figure');
    return (!b||b.classList.contains('page-content')||/^(TD|TH|LI)$/.test(b.tagName))?img:b;
  }
  function capOf(img){
    var h=hostOf(img),n=h.nextElementSibling,p=h.previousElementSibling;
    if(n&&n.hasAttribute('data-sc-cap'))return n;
    if(p&&p.hasAttribute('data-sc-cap'))return p;
    return null;
  }
  function renumber(){
    document.querySelectorAll('#editorArea .page-content [data-sc-cap][data-cap-num="fig"]').forEach(function(p,i){
      var b=p.querySelector('b');if(b)b.textContent='Figure '+(i+1)+'.';
    });
  }
  function apply(img){
    if(!img)return;
    var text=$('imgCapText').value.trim(),old=capOf(img);
    if(old)old.remove();
    if(text){
      var st=val('imgCapStyle')||'plain',pos=val('imgCapPos')||'below',num=val('imgCapNum')||'off';
      var p=document.createElement('p');
      p.setAttribute('data-sc-cap','1');p.setAttribute('data-cap-text',text);p.setAttribute('data-cap-style',st);p.setAttribute('data-cap-pos',pos);p.setAttribute('data-cap-num',num);
      p.className='sc-caption';
      p.style.cssText=STY[st]+(st==='boxed'?'margin:'+(pos==='above'?'12px auto 4px':'4px auto 12px')+';':'margin:'+(pos==='above'?'12px 0 4px':'4px 0 12px')+';');
      if(num==='fig'){var b=document.createElement('b');b.style.fontStyle='normal';b.textContent='Figure.';p.appendChild(b);p.appendChild(document.createTextNode(' '));}
      p.appendChild(document.createTextNode(text));
      hostOf(img).insertAdjacentElement(pos==='above'?'beforebegin':'afterend',p);
    }
    renumber();
    if(typeof checkContent==='function')checkContent();
  }
  function fill(img){
    var c=img&&capOf(img);
    $('imgCapText').value=c?(c.getAttribute('data-cap-text')||''):'';
    imgChipSelById('imgCapStyle',c?(c.getAttribute('data-cap-style')||'plain'):'plain');
    imgChipSelById('imgCapPos',c?(c.getAttribute('data-cap-pos')||'below'):'below');
    imgChipSelById('imgCapNum',c?(c.getAttribute('data-cap-num')||'off'):'fig');
  }
  var _reset=window.imgResetControls;
  window.imgResetControls=function(){_reset.apply(this,arguments);fill(null);};
  var _open=window.openEditImgAttrs;
  window.openEditImgAttrs=function(){var r=_open.apply(this,arguments);try{fill(_editingImg);}catch(_){}return r;};
  var _ins=window.insertImage;
  window.insertImage=function(){
    var before=new Set(document.querySelectorAll('#editorArea .page-content img'));
    var r=_ins.apply(this,arguments);
    var made=[].filter.call(document.querySelectorAll('#editorArea .page-content img'),function(i){return !before.has(i);})[0];
    if(made)apply(made);
    return r;
  };
  var _edit=window.applyEditImgAttrs;
  window.applyEditImgAttrs=function(){
    var img=null;try{img=_editingImg;}catch(_){}
    var r=_edit.apply(this,arguments);
    if(img)apply(img);
    return r;
  };
})();
