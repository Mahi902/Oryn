
/* Format icons — every document format gets the same "page + coloured badge" icon
   the PDF one uses, so each is recognisable and readable at toolbar size.
   Use any of these ligature names in a .material-symbols-outlined span:
   fmt_pdf (or picture_as_pdf), fmt_scd, fmt_docx, fmt_txt, fmt_jpg, fmt_png, fmt_webp, fmt_md, fmt_uscd */
(function(){
  const F = {
    pdf :['PDF','hsl(calc(1.4 * var(--sc-hk,1) + var(--sc-rb,0)) calc(77.2% * var(--sc-rs,1)) calc(55.3% + var(--sc-rl,0%)))'], scd :['SCD','hsl(calc(123.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(46.2% * var(--sc-rs,1)) calc(33.5% + var(--sc-rl,0%)))'], docx:['DOCX','hsl(calc(211.9 * var(--sc-hk,1) + var(--sc-rb,0)) calc(80.3% * var(--sc-rs,1)) calc(41.8% + var(--sc-rl,0%)))'], txt :['TXT','hsl(calc(198.9 * var(--sc-hk,1) + var(--sc-rb,0)) calc(18.4% * var(--sc-rs,1)) calc(40.4% + var(--sc-rl,0%)))'],
    jpg :['JPG','hsl(calc(21.1 * var(--sc-hk,1) + var(--sc-rb,0)) calc(100.0% * var(--sc-rs,1)) calc(45.1% + var(--sc-rl,0%)))'], png :['PNG','hsl(calc(173.1 * var(--sc-hk,1) + var(--sc-rb,0)) calc(100.0% * var(--sc-rs,1)) calc(23.7% + var(--sc-rl,0%)))'], webp:['WEBP','hsl(calc(282.1 * var(--sc-hk,1) + var(--sc-rb,0)) calc(67.9% * var(--sc-rs,1)) calc(37.8% + var(--sc-rl,0%)))'], md  :['MD','hsl(calc(200.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(19.1% * var(--sc-rs,1)) calc(18.4% + var(--sc-rl,0%)))'], uscd:['uSCD','hsl(calc(185.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(100.0% * var(--sc-rs,1)) calc(28.0% + var(--sc-rl,0%)))']
  };
  const TOK = { picture_as_pdf:'pdf' };
  Object.keys(F).forEach(k => TOK['fmt_'+k] = k);
  function svg(k){
    const [label,color] = F[k];
    const fs = label.length > 3 ? 4.5 : (label.length < 3 ? 6.6 : 5.8);
    return '<svg viewBox="0 0 24 24" width="1.2em" height="1.2em" aria-hidden="true" focusable="false" style="display:block">'
      + '<path d="M6.5 2.5h8.2L20 7.8V19a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 19V5a2.5 2.5 0 0 1 2.5-2.5z" fill="#fff" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>'
      + '<path d="M14.5 2.7V7a1 1 0 0 0 1 1h4.3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>'
      + '<rect x="1.5" y="11.2" width="18" height="7.4" rx="1.8" style="fill:'+color+'"/>'
      + '<text x="10.5" y="'+(16.7 - (label.length>3?.25:0))+'" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="'+fs+'" fill="#fff" letter-spacing=".15">'+label+'</text></svg>';
  }
  function fix(el){
    const k = TOK[(el.textContent||'').trim()];
    if (!k) return;
    el.dataset.pdfIco = '1'; el.dataset.fmtIco = k;
    el.classList.add('pdf-ico','fmt-ico');
    el.innerHTML = svg(k);
  }
  function scan(n){
    if (n.nodeType === 3) { n = n.parentElement; if (!n) return; }
    if (n.nodeType !== 1) return;
    if (n.matches('.material-symbols-outlined')) fix(n);
    n.querySelectorAll && n.querySelectorAll('.material-symbols-outlined').forEach(fix);
  }
  function start(){
    scan(document.body);
    new MutationObserver(ms => { for (const m of ms) { scan(m.target); m.addedNodes.forEach(scan); } })
      .observe(document.body, {childList:true, subtree:true, characterData:true});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
