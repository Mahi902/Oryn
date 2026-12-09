
(function(){
  var orig=window.tableAction;
  function val(c){return (c.textContent||'').replace(/\u00a0/g,' ').trim();}
  function num(v){var t=v.replace(/[,$%\s]/g,'');return t!==''&&isFinite(t)?parseFloat(t):null;}
  window.tableAction=function(a){
    if(a!=='sortAsc'&&a!=='sortDesc')return orig.apply(this,arguments);
    hideCtxMenu();
    var table=S.ctxTable,cell=S.ctxCell;if(!table||!cell)return;
    var tbody=table.tBodies[0]||table,rows=[].slice.call(tbody.querySelectorAll(':scope > tr'));
    var col=[].indexOf.call(cell.closest('tr').children,cell);
    if(rows.some(function(r){return [].some.call(r.children,function(c){return c.rowSpan>1||c.colSpan>1;});}))
      return showToast('Sorting isn\u2019t available for tables with merged cells','error');
    var head=null;
    if(rows.length&&!table.tHead&&[].every.call(rows[0].children,function(c){return c.tagName==='TH';}))head=rows.shift();
    if(rows.length<2)return showToast('Nothing to sort','error');
    var dir=a==='sortAsc'?1:-1;
    var keyed=rows.map(function(r,i){var c=r.children[col],v=c?val(c):'';return{r:r,i:i,v:v,n:num(v)};});
    keyed.sort(function(x,y){
      if(x.v===''||y.v==='')return x.v===y.v?x.i-y.i:(x.v===''?1:-1);
      var d=(x.n!==null&&y.n!==null)?x.n-y.n:x.v.localeCompare(y.v,undefined,{numeric:true,sensitivity:'base'});
      return d?d*dir:x.i-y.i;
    });
    keyed.forEach(function(k){tbody.appendChild(k.r);});
    if(typeof checkContent==='function')checkContent();
    showToast('Sorted '+rows.length+' rows','success');
  };
})();
