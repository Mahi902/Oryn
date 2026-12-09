
(function(){
  function esc2(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
  function snip(t,n){t=(t||'').replace(/\s+/g,' ').trim();return t.length>n?t.slice(0,n-1)+'…':t}
  function makeNav(o){
    var menuId=o.id+'NavMenu', listId=o.id+'NavList', confId=o.id+'NavConfirm';
    var menu=document.createElement('div');
    menu.id=menuId;
    menu.style.cssText='display:none;position:fixed;inset:0;z-index:9600;align-items:flex-end;justify-content:center;';
    menu.innerHTML=
      '<div data-bk style="position:absolute;inset:0;background:rgba(0,0,0,.35);"></div>'+
      '<div class="hrnav-panel" style="position:relative;border-radius:18px 18px 0 0;box-shadow:0 -4px 28px rgba(0,0,0,.22);width:100%;max-width:560px;max-height:70vh;display:flex;flex-direction:column;overflow:hidden;">'+
        '<div class="hrnav-header" style="padding:14px 16px 10px;display:flex;align-items:center;justify-content:space-between;">'+
          '<div class="sheet-handle" style="position:absolute;top:7px;left:50%;transform:translateX(-50%);width:36px;height:4px;background:#ccc;border-radius:2px;"></div>'+
          '<span class="hrnav-title" style="font-size:14px;font-weight:700;">'+o.title+'</span>'+
          '<button class="hrnav-close" data-close style="border:none;cursor:pointer;"><span class="material-symbols-outlined" style="font-size:18px;">close</span></button>'+
        '</div>'+
        '<div id="'+listId+'" style="overflow-y:auto;padding:8px;display:flex;flex-direction:column;gap:3px;"></div>'+
        '<div id="'+confId+'" class="hrnav-confirm" style="display:none;padding:14px 16px;">'+
          '<div class="hrnav-confirm-text" style="font-size:13px;margin-bottom:10px;">'+o.confirm+'</div>'+
          '<div style="display:flex;gap:8px;"><button data-yes style="flex:1;cursor:pointer;font-family:inherit;">'+o.yesLabel+'</button><button class="hrnav-cancel" data-no style="flex:1;cursor:pointer;font-family:inherit;">Cancel</button></div>'+
        '</div>'+
      '</div>';
    document.body.appendChild(menu);
    var selected=null, timer=null;
    function close(){menu.style.display='none';clearTimeout(timer);selected=null}
    menu.querySelector('[data-bk]').onclick=close;
    menu.querySelector('[data-close]').onclick=close;
    menu.querySelector('[data-yes]').onclick=function(){var el=selected;close();if(el)o.onConfirm(el)};
    menu.querySelector('[data-no]').onclick=function(){selected=null;document.getElementById(confId).style.display='none';open()};
    function preview(el){
      menu.style.display='none';selected=el;clearTimeout(timer);
      try{el.scrollIntoView({behavior:'smooth',block:'center'})}catch(e){}
      var oo=el.style.outline,oof=el.style.outlineOffset,n=0;
      (function flash(){
        el.style.outline=n%2===0?'3px solid var(--ui-link)':'none';el.style.outlineOffset='4px';n++;
        if(n<6)timer=setTimeout(flash,220);else{el.style.outline=oo;el.style.outlineOffset=oof}
      })();
      timer=setTimeout(function(){menu.style.display='flex';document.getElementById(confId).style.display='block'},2000);
    }
    function open(){
      try{if(typeof closeInsertDropdown==='function')closeInsertDropdown()}catch(e){}
      var items=[].slice.call(document.querySelectorAll(o.selector));
      var list=document.getElementById(listId);
      document.getElementById(confId).style.display='none';selected=null;list.innerHTML='';
      if(!items.length){list.innerHTML='<div style="padding:16px;text-align:center;color:#aaa;font-size:13px;">'+o.empty+'</div>'}
      else items.forEach(function(el,i){
        var d=o.describe(el,i);
        var row=document.createElement('div');
        row.className='hrnav-item';
        row.style.cssText='padding:9px 12px;border-radius:9px;cursor:pointer;display:flex;align-items:center;gap:10px;transition:background .12s;';
        row.onmouseenter=function(){row.style.background=document.body.classList.contains('dark')?'#2a2a2a':'hsl(calc(var(--sc-h,210) + -4.6) calc(86.7% * var(--sc-s,1)) 94.1%)'};
        row.onmouseleave=function(){row.style.background='transparent'};
        row.innerHTML='<div style="width:32px;height:32px;flex-shrink:0;border-radius:6px;background:hsl(calc(var(--sc-h,210) + -4.6) calc(86.7% * var(--sc-s,1)) 94.1%);display:flex;align-items:center;justify-content:center;"><span class="material-symbols-outlined" style="font-size:16px;color:var(--ui-link);">'+o.icon+'</span></div>'+
          '<div style="display:flex;flex-direction:column;gap:1px;min-width:0;"><span class="hrnav-item-label" style="font-size:12px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px;">'+esc2(d.label)+'</span>'+
          (d.sub?'<span class="hrnav-item-hint" style="font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px;">'+esc2(d.sub)+'</span>':'')+'</div>'+
          '<span class="hrnav-item-hint" style="font-size:11px;margin-left:auto;flex-shrink:0;">↕ scroll</span>';
        row.onclick=function(){preview(el)};
        list.appendChild(row);
      });
      try{_closeAllOverlays(menuId)}catch(e){}
      menu.style.display='flex';
      var panel=menu.querySelector('.hrnav-panel');
      if(panel)panel.style.animation='sheetSlideUp .22s cubic-bezier(.4,0,.2,1)';
    }
    bindInsertHoldNav(o.btn,open);
    return open;
  }

  makeNav({id:'text',btn:'tbTextBoxBtn',title:'Text boxes',icon:'text_fields',
    selector:'#editorArea .page-content .tbx',empty:'No text boxes in this document.',
    confirm:'Edit this text box?',yesLabel:'Edit',
    describe:function(el,i){return {label:snip(el.textContent,40)||('Text box '+(i+1)),sub:'Text box '+(i+1)}},
    onConfirm:function(el){try{SCTextBox.select(el)}catch(e){} SCTextBox.edit()}});

  makeNav({id:'banner',btn:'tbBannerBtn',title:'Banners',icon:'view_carousel',
    selector:'#editorArea .page-content .sc-banner',empty:'No banners in this document.',
    confirm:'Edit this banner?',yesLabel:'Edit',
    describe:function(el,i){var t=el.querySelector('.sc-banner-title'),d=el.querySelector('.sc-banner-desc');
      return {label:snip(t&&t.textContent,40)||('Banner '+(i+1)),sub:snip(d&&d.textContent,50)}},
    onConfirm:function(el){window._bannerPopupTarget=el;openEditBanner()}});

  makeNav({id:'form',btn:'tbFormsBtn',title:'Form fields',icon:'dynamic_form',
    selector:'#editorArea .page-content .fw-field',empty:'No form fields in this document.',
    confirm:'Edit this form field?',yesLabel:'Edit',
    describe:function(el,i){var cfg={};try{cfg=JSON.parse(decodeURIComponent(el.dataset.fw||'%7B%7D'))}catch(e){}
      var lb=el.querySelector('.fw-label');
      return {label:snip(lb&&lb.textContent,40)||('Field '+(i+1)),sub:cfg.type||''}},
    onConfirm:function(el){editFormField(el)}});

  makeNav({id:'latex',btn:'tbLatexBtn',title:'Formulas',icon:'functions',
    selector:'#editorArea .page-content .latex-inline,#editorArea .page-content .latex-block',empty:'No formulas in this document.',
    confirm:'Edit this formula?',yesLabel:'Edit',
    describe:function(el,i){return {label:snip(el.dataset.latexSrc,48)||('Formula '+(i+1)),sub:el.classList.contains('latex-block')?'Block formula':'Inline formula'}},
    onConfirm:function(el){openLatexModal(el)}});
})();
