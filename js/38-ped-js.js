
/* ═══ PHOTO EDITOR — full canvas editor stacked on the image modal. "Apply" bakes the result into _croppedImgData. ═══ */
const PED = { open:false, built:false, base:null, orig:null, hist:[], redo:[], adj:null, tool:'adjust', zoom:1, fit:1, crop:null, ratio:0, drag:null, stroke:null, showOrig:false, hover:null, raf:0, fmt:'image/png', q:90,
  o:{ brush:'brush', size:24, opacity:100, color:'#e53935', shape:'rect', sw:6, scolor:'#e53935', fill:false, fcolor:'#ffeb3b', sopacity:100,
      txt:'Your text', font:'Arial', fsize:48, bold:true, italic:false, tcolor:'#ffffff', tstroke:4, tscol:'#000000', lock:true, frame:20, fcol:'#ffffff', ang:0 } };
const PED_DEF = { bri:0, con:0, sat:0, exp:0, hue:0, tmp:0, tnt:0, blr:0, vig:0, gry:0, sep:0, inv:0 };
const PED_FILTER_OK = (() => { try { return 'filter' in CanvasRenderingContext2D.prototype; } catch (e) { return false; } })();
const PED_PRE = { Original:{}, 'B&W':{gry:100,con:10}, Sepia:{sep:85,con:5}, Vivid:{sat:45,con:15}, Warm:{tmp:55,sat:10,bri:3}, Cool:{tmp:-55,sat:5}, Fade:{con:-25,bri:10,sat:-20}, Noir:{gry:100,con:45,bri:-8,vig:55}, Vintage:{sep:45,con:-10,tmp:25,vig:35,sat:-15}, Dramatic:{con:40,sat:-15,vig:45,bri:-5}, Bright:{bri:22,con:8}, Sunset:{tmp:70,tnt:20,sat:25}, Cyber:{hue:-60,sat:50,con:15}, Invert:{inv:1} };
const PED_IC = {"tune": "<path d=\"M4 7h9M17 7h3M4 17h3M11 17h9\"/><circle cx=\"15\" cy=\"7\" r=\"2.2\"/><circle cx=\"9\" cy=\"17\" r=\"2.2\"/>", "wand": "<path d=\"M4 20L14 10M14 4v3M12.5 5.5h3M19 11v3M17.5 12.5h3\"/><path d=\"M11.5 7.5l5 5\"/>", "sparkle": "<path d=\"M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8z\"/><path d=\"M19 16v4M17 18h4\"/>", "crop": "<path d=\"M7 3v14h14M3 7h14v14\"/>", "brush": "<path d=\"M15 4.5l4.5 4.5L9 19.5H4.5V15z\"/><path d=\"M13 6.5l4.5 4.5\"/>", "shapes": "<path d=\"M4 4h9v9H4z\"/><circle cx=\"16\" cy=\"16\" r=\"4.5\"/>", "text": "<path d=\"M5 6V4h14v2M12 4v16M9 20h6\"/>", "palette": "<path d=\"M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2s0-2 1.5-2h2a4 4 0 0 0 4-4 9 9 0 0 0-9-10z\"/><path d=\"M8 11h.01M12 7.5h.01M16 9h.01\"/>", "detail": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 3v18\"/>", "refresh": "<path d=\"M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6\"/>", "rotl": "<path d=\"M4 11a8 8 0 1 1 2.3 5.7M4 5v6h6\"/>", "rot180": "<path d=\"M4 12a8 8 0 0 1 14-5.3M20 4v4h-4M20 12a8 8 0 0 1-14 5.3M4 20v-4h4\"/>", "undo": "<path d=\"M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3\"/>", "redo": "<path d=\"M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3\"/>", "flip_h": "<path d=\"M12 3v18M8 7L3 17h5zM16 7l5 10h-5z\"/>", "flip_v": "<g transform=\"rotate(90 12 12)\"><path d=\"M12 3v18M8 7L3 17h5zM16 7l5 10h-5z\"/></g>", "check": "<path d=\"M5 12.5l4.5 4.5L19 7.5\"/>", "resize": "<path d=\"M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5\"/>", "lock": "<path d=\"M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3\"/>", "frame": "<path d=\"M4 4h16v16H4zM8 8h8v8H8z\"/>", "add": "<path d=\"M12 5v14M5 12h14\"/>", "highlight": "<path d=\"M13 5l6 6-7 7-6-6z\"/><path d=\"M4 21h8\"/>", "eraser": "<path d=\"M3.5 15.5L14 5l5.5 5.5L11 19H7z\"/><path d=\"M11 19h9\"/>", "drop": "<path d=\"M12 3s6 6 6 10.5a6 6 0 0 1-12 0C6 9 12 3 12 3z\"/>", "grid": "<path d=\"M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z\"/>", "compare": "<path d=\"M4 5h6v14H4zM14 5h6v14h-6zM12 2v20\"/>", "reset": "<path d=\"M3 12a9 9 0 1 0 3-6.7M3 3v5h5\"/>", "zoom": "<circle cx=\"10.5\" cy=\"10.5\" r=\"6.5\"/><path d=\"M15.5 15.5L20 20M8 10.5h5M10.5 8v5\"/>", "close": "<path d=\"M6 6l12 12M18 6L6 18\"/>", "panel": "<path d=\"M4 5h16v14H4zM15 5v14\"/>", "photo": "<path d=\"M4 5h16v14H4z\"/><path d=\"M4 16l5-5 4 4 3-3 4 4\"/><circle cx=\"9\" cy=\"9\" r=\".6\"/>"};
const PED_MAP = {"tune": "tune", "auto_fix_high": "wand", "flare": "sparkle", "crop": "crop", "brush": "brush", "interests": "shapes", "text_fields": "text", "palette": "palette", "adjust": "detail", "refresh": "refresh", "rotate_right": "refresh", "undo": "undo", "redo": "redo", "unfold_more": "flip_h", "check": "check", "fit_screen": "resize", "lock": "lock", "border_top": "frame", "add": "add", "highlight": "highlight", "ink_eraser": "eraser", "blur_on": "drop", "grid_view": "grid", "download": "check", "photo_filter": "photo"};
function pedIc(n, sz) { const k = PED_MAP[n] || n; return '<span class="material-symbols-outlined pic"' + (sz ? ' style="font-size:' + sz + 'px"' : '') + '><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (PED_IC[k] || '') + '</svg></span>'; }
const _pe = id => document.getElementById(id);
const _pedPct = k => k === 'hue' ? '°' : (k === 'gry' || k === 'sep' || k === 'vig') ? '%' : '';

function pedRow(k, label, min, max, val, unit) { return `<div class="sm-row"><label>${label}</label><input type="range" class="sm-slider" id="ped_${k}" min="${min}" max="${max}" value="${val}" oninput="pedSlide('${k}',this.value)"><span class="sm-val" id="ped_${k}_v">${val}${unit||''}</span></div>`; }
function pedOptRow(k, label, min, max, unit) { const v = PED.o[k]; return `<div class="sm-row"><label>${label}</label><input type="range" class="sm-slider" id="pedo_${k}" min="${min}" max="${max}" value="${v}" oninput="pedOpt('${k}',+this.value,'${unit||''}')"><span class="sm-val" id="pedo_${k}_v">${v}${unit||''}</span></div>`; }
function pedChipRow(key, items) { return `<div class="sm-btn-row">${items.map(([v, l, ic]) => `<button type="button" class="sm-chip${String(PED.o[key]) === String(v) ? ' active' : ''}" onclick="pedPick(this,'${key}','${v}')">${ic ? `${pedIc(ic,15)}` : ''}${l}</button>`).join('')}</div>`; }
function pedColor(key, label) { return `<div class="sm-row"><label>${label}</label><input type="color" class="sm-color" id="pedc_${key}" value="${PED.o[key]}" oninput="pedOpt('${key}',this.value)"></div>`; }
function pedSec(icon, title, body) { return `<div class="scf-sec"><div class="scf-sec-h">${pedIc(icon,18)}${title}</div>${body}</div>`; }
function pedBtn(icon, label, fn, cls) { return `<button type="button" class="scf-btn ${cls||''}" onclick="${fn}">${pedIc(icon,16)}${label}</button>`; }

function pedBuild() {
  if (PED.built) return; PED.built = true;
  const tabs = [['adjust','tune','Adjust'],['filters','wand','Filters'],['effects','sparkle','Effects'],['transform','crop','Transform'],['draw','brush','Draw'],['shapes','shapes','Shapes'],['text','text','Text']];
  _pe('pedTabs').innerHTML = tabs.map(([t, ic, l]) => `<button type="button" class="sm-chip${t === 'adjust' ? ' active' : ''}" data-t="${t}" onclick="pedTool('${t}')">${pedIc(ic,15)}${l}</button>`).join('');
  const P = {};
  P.adjust = pedSec('tune', 'Light', pedRow('bri','Brightness',-100,100,0) + pedRow('exp','Exposure',-100,100,0) + pedRow('con','Contrast',-100,100,0))
    + pedSec('palette', 'Colour', pedRow('sat','Saturation',-100,100,0) + pedRow('hue','Hue',-180,180,0,'°') + pedRow('tmp','Temperature',-100,100,0) + pedRow('tnt','Tint',-100,100,0) + pedRow('gry','Grayscale',0,100,0,'%') + pedRow('sep','Sepia',0,100,0,'%')
      + `<div class="sm-btn-row"><button type="button" class="sm-chip" id="ped_inv_c" onclick="pedInvert(this)">Invert colours</button></div>`)
    + pedSec('adjust', 'Detail', pedRow('blr','Blur',0,20,0) + pedRow('vig','Vignette',0,100,0,'%'))
    + pedBtn('refresh', 'Reset adjustments', 'pedResetAdj();pedRender();pedBtns()', 'wide');
  P.filters = pedSec('auto_fix_high', 'Presets', `<div class="ped-presets" id="pedPresets"></div>`) + `<div class="scf-note"><span>Presets set the Adjust sliders — fine-tune them there.</span></div>`;
  P.effects = pedSec('flare', 'One-click effects', `<div class="ped-fxgrid">${[['auto','Auto enhance'],['sharpen','Sharpen'],['smooth','Smooth'],['pixelate','Pixelate'],['posterize','Posterize'],['noise','Add noise'],['emboss','Emboss'],['edges','Edges'],['threshold','Black & white'],['sketch','Sketch']].map(([k, l]) => `<button type="button" class="scf-btn" onclick="pedFx('${k}')">${l}</button>`).join('')}</div>`);
  P.transform = pedSec('rotate_right', 'Rotate & flip', `<div class="ped-fxgrid">${pedBtn('undo','Left 90°',"pedRotate(-90)")}${pedBtn('redo','Right 90°',"pedRotate(90)")}${pedBtn('refresh','180°',"pedRotate(180)")}${pedBtn('unfold_more','Flip horiz.',"pedFlip('h')")}${pedBtn('unfold_more','Flip vert.',"pedFlip('v')")}</div>`
      + `<div class="sm-row" style="margin-top:12px"><label>Straighten</label><input type="range" class="sm-slider" id="ped_ang" min="-45" max="45" value="0" oninput="PED.o.ang=+this.value;_pe('ped_ang_v').textContent=this.value+'°'"><span class="sm-val" id="ped_ang_v">0°</span></div>` + pedBtn('check', 'Apply straighten', 'pedStraighten()', 'wide'))
    + pedSec('crop', 'Crop', `<div class="scf-note" style="margin:0 0 8px"><span>Drag the box on the image, then apply.</span></div>` + pedChipRow('ratio', [[0,'Free'],[1,'1:1'],[1.3333,'4:3'],[1.5,'3:2'],[1.7778,'16:9'],[0.75,'3:4'],[0.5625,'9:16'],['orig','Original']]) + `<div style="display:flex;gap:8px;margin-top:10px">${pedBtn('check','Apply crop','pedApplyCrop()','pri')}${pedBtn('refresh','Reset box','pedCropReset()')}</div>`)
    + pedSec('fit_screen', 'Resize', `<div class="sm-row"><label>Width</label><input type="number" class="finput" id="ped_rw" min="1" max="8000" style="flex:1" oninput="pedSizeIn('w')"></div><div class="sm-row"><label>Height</label><input type="number" class="finput" id="ped_rh" min="1" max="8000" style="flex:1" oninput="pedSizeIn('h')"></div>`
      + `<div class="sm-btn-row"><button type="button" class="sm-chip active" id="ped_lock" onclick="pedToggle(this,'lock')">${pedIc('lock',15)}Keep ratio</button>${[25,50,75,200].map(p => `<button type="button" class="sm-chip" onclick="pedScaleBy(${p/100})">${p}%</button>`).join('')}</div><div style="height:8px"></div>` + pedBtn('check', 'Apply size', 'pedResize()', 'wide'))
    + pedSec('border_top', 'Frame', pedOptRow('frame','Thickness',1,100,'px') + pedColor('fcol','Colour') + pedBtn('add', 'Add frame', 'pedFrame()', 'wide'));
  P.draw = pedSec('brush', 'Tool', pedChipRow('brush', [['brush','Brush','brush'],['hl','Highlighter','highlight'],['eraser','Eraser','ink_eraser'],['blur','Blur','blur_on'],['pix','Pixelate','grid_view']]))
    + pedSec('tune', 'Brush', pedOptRow('size','Size',1,100) + pedOptRow('opacity','Opacity',5,100,'%') + pedColor('color','Colour') + `<div class="ped-sw">${['#000000','#ffffff','#e53935','#fb8c00','#fdd835','#43a047','#1e88e5','#8e24aa','#ec407a','#795548'].map(c => `<button type="button" style="background:${c}" onclick="pedSwatch('color','${c}')"></button>`).join('')}</div>`);
  P.shapes = pedSec('interests', 'Shape', pedChipRow('shape', [['rect','Rectangle'],['ellipse','Ellipse'],['line','Line'],['arrow','Arrow']]))
    + pedSec('tune', 'Style', pedOptRow('sw','Line width',0,40,'px') + pedColor('scolor','Line colour') + `<div class="sm-btn-row"><button type="button" class="sm-chip" onclick="pedToggle(this,'fill')">Fill shape</button></div><div style="height:8px"></div>` + pedColor('fcolor','Fill colour') + pedOptRow('sopacity','Opacity',5,100,'%'))
    + `<div class="scf-note"><span>Drag on the image to draw.</span></div>`;
  P.text = pedSec('text_fields', 'Text', `<textarea class="finput" id="pedo_txt" rows="2" style="width:100%;resize:vertical;font-size:13px" oninput="pedOpt('txt',this.value)">Your text</textarea>`
      + `<div class="sm-row" style="margin-top:10px"><label>Font</label><select class="finput" style="flex:1" onchange="pedOpt('font',this.value)">${['Arial','Georgia','Times New Roman','Courier New','Verdana','Trebuchet MS','Impact','Comic Sans MS','system-ui','cursive'].map(f => `<option value="${f}">${f}</option>`).join('')}</select></div>`
      + pedOptRow('fsize','Size',8,300) + `<div class="sm-btn-row"><button type="button" class="sm-chip active" onclick="pedToggle(this,'bold')"><b>Bold</b></button><button type="button" class="sm-chip" onclick="pedToggle(this,'italic')"><i>Italic</i></button></div><div style="height:10px"></div>`
      + pedColor('tcolor','Colour') + pedOptRow('tstroke','Outline',0,30,'px') + pedColor('tscol','Outline colour'))
    + `<div class="scf-note"><span>Click on the image to place the text.</span></div>`;
  _pe('pedPanes').innerHTML = Object.keys(P).map(t => `<div class="ped-pane${t === 'adjust' ? ' on' : ''}" data-t="${t}">${P[t]}</div>`).join('');
  const ov = _pe('pedOv');
  ov.addEventListener('pointerdown', pedDown); ov.addEventListener('pointermove', pedMove); ov.addEventListener('pointerup', pedUp); ov.addEventListener('pointercancel', pedUp);
  ov.addEventListener('pointerleave', () => { if (!PED.drag) { PED.hover = null; pedDrawOv(); } });
  const bf = _pe('pedBefore'); bf.addEventListener('pointerdown', () => { PED.showOrig = true; pedRender(); pedDrawOv(); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(n => bf.addEventListener(n, () => { if (PED.showOrig) { PED.showOrig = false; pedRender(); pedDrawOv(); } }));
  window.addEventListener('resize', () => { if (PED.open) pedLayout(); });
  if (window.ResizeObserver) new ResizeObserver(() => { const f = _pe('pedFrame'); if (PED.open && f && f.clientWidth > 0) pedLayout(); }).observe(_pe('pedFrame'));
  document.addEventListener('keydown', e => {
    if (!PED.open) return;
    if (!_pe('pedMdl').classList.contains('open')) { PED.open = false; return; }
    if (e.target.matches && e.target.matches('textarea,input[type=text],input[type=number]')) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.stopImmediatePropagation(); e.shiftKey ? pedRedo() : pedUndo(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); e.stopImmediatePropagation(); pedRedo(); }
  }, true);
}

function pedCopy(c) { const t = document.createElement('canvas'); t.width = c.width; t.height = c.height; t.getContext('2d').drawImage(c, 0, 0); return t; }
async function pedOpen() {
  const src = _croppedImgData || S.imgData;
  if (!src) { showToast('Choose an image first', 'error'); return; }
  pedBuild();
  let im; try { im = await _imgLoadEl(src); } catch (e) { showToast('Could not load that image for editing', 'error'); return; }
  const w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
  if (!w || !h) { showToast('Could not read that image', 'error'); return; }
  const k = Math.min(1, 4096 / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  try { c.getContext('2d').getImageData(0, 0, 1, 1); } catch (e) { showToast('This image is protected by its site and cannot be edited', 'error'); return; }
  PED.orig = pedCopy(c); PED.base = c; PED.hist = [pedCopy(c)]; PED.redo = []; PED.crop = null; PED.zoom = 1; PED.stroke = null; PED.drag = null;
  _pe('pedZoom').value = '1'; { const l = _pe('pedZoomV'); if (l) l.textContent = '100%'; } pedResetAdj();
  SCFlow.togglePreview('pedMdl', false);
  openMdl('pedMdl', { stack: true }); PED.open = true;
  pedTool('adjust');
  setTimeout(() => { pedLayout(); pedRender(); pedPresetThumbs(); pedSizeSync(); pedBtns(); }, 90);
}
function pedClose() { PED.open = false; PED.drag = null; PED.stroke = null; closeMdl('pedMdl'); }
function pedCancel() {
  if ((PED.hist.length > 1 || !pedIsDef()) && !confirm('Discard your edits?')) return;
  pedClose();
}
function pedExport() {
  const b = PED.base, f = PED.fmt;
  if (f === 'image/png') return b.toDataURL('image/png');
  const t = document.createElement('canvas'); t.width = b.width; t.height = b.height;
  const x = t.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, t.width, t.height); x.drawImage(b, 0, 0);
  return t.toDataURL(f, PED.q / 100);
}
function pedApply() {
  pedCommit();
  if (PED.hist.length < 2) { pedClose(); return; }
  let url; try { url = pedExport(); } catch (e) { showToast('Could not export the edited image', 'error'); return; }
  _croppedImgData = url; imgSetPreview(url); _croppedImgData = url; imgCtrlPreview();
  const n = _imgEl('imgCropPreviewNote'); if (n) { n.style.display = 'flex'; if (n.firstElementChild) n.firstElementChild.textContent = 'Edits applied — they are baked in when you insert.'; }
  pedClose(); showToast('Edits applied');
}

function pedPush() { PED.hist.push(pedCopy(PED.base)); if (PED.hist.length > 30) PED.hist.shift(); PED.redo = []; pedBtns(); }
function pedBtns() { const u = _pe('pedUndo'), r = _pe('pedRedo'); if (u) u.disabled = PED.hist.length < 2 && pedIsDef(); if (r) r.disabled = !PED.redo.length; }
function pedAfterBase() { PED.crop = PED.tool === 'transform' ? { x:0, y:0, w:PED.base.width, h:PED.base.height } : null; pedLayout(); pedRender(); pedSizeSync(); pedPresetThumbs(); pedBtns(); }
function pedSetBase(c) { PED.base = c; pedPush(); pedAfterBase(); }
function pedUndo() {
  if (!pedIsDef()) { pedResetAdj(); pedRender(); pedBtns(); return; }
  if (PED.hist.length < 2) return;
  PED.redo.push(PED.hist.pop()); PED.base = pedCopy(PED.hist[PED.hist.length - 1]); pedAfterBase();
}
function pedRedo() { if (!PED.redo.length) return; const c = PED.redo.pop(); PED.hist.push(c); PED.base = pedCopy(c); pedAfterBase(); }
const PED_HOLD_MS = 3000; let _pedHoldT = null;
function pedHoldStart(e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const btn = _pe('pedResetBtn'), fill = _pe('pedResetFill'); if (!btn || !fill) return;
  btn.classList.add('holding'); fill.style.transition = 'none'; fill.style.width = '0%';
  requestAnimationFrame(() => { fill.style.transition = `width ${PED_HOLD_MS}ms linear`; fill.style.width = '100%'; });
  clearTimeout(_pedHoldT);
  _pedHoldT = setTimeout(() => { pedHoldReset(); pedResetAll(); try { showToast('All edits reset', 'info'); } catch (x) {} }, PED_HOLD_MS);
}
function pedHoldReset() {
  clearTimeout(_pedHoldT); _pedHoldT = null;
  const btn = _pe('pedResetBtn'), fill = _pe('pedResetFill');
  if (btn) btn.classList.remove('holding');
  if (fill) { fill.style.transition = 'width .15s ease'; fill.style.width = '0%'; }
}
(function () { const b = _pe('pedResetBtn'); if (!b) return;
  b.addEventListener('pointerdown', pedHoldStart);
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => b.addEventListener(t, pedHoldReset));
  b.addEventListener('contextmenu', e => e.preventDefault()); })();
function pedResetAll() { PED.base = pedCopy(PED.orig); PED.hist = [pedCopy(PED.orig)]; PED.redo = []; pedResetAdj(); pedAfterBase(); }

function pedIsDef() { return !PED.adj || Object.keys(PED_DEF).every(k => PED.adj[k] === PED_DEF[k]); }
function pedResetAdj() { PED.adj = { ...PED_DEF }; pedSyncUI(); }
function pedSyncUI() {
  Object.keys(PED_DEF).forEach(k => { const s = _pe('ped_' + k), v = _pe('ped_' + k + '_v'); if (s) s.value = PED.adj[k]; if (v) v.textContent = PED.adj[k] + _pedPct(k); });
  const i = _pe('ped_inv_c'); if (i) i.classList.toggle('active', !!PED.adj.inv);
}
function pedSlide(k, v) { PED.adj[k] = +v; const l = _pe('ped_' + k + '_v'); if (l) l.textContent = v + _pedPct(k); pedQueue(); }
function pedInvert(b) { PED.adj.inv = PED.adj.inv ? 0 : 1; b.classList.toggle('active', !!PED.adj.inv); pedQueue(); }
function pedQueue() { if (PED.raf) return; PED.raf = requestAnimationFrame(() => { PED.raf = 0; pedRender(); pedBtns(); }); }
function pedPixelAdj(ctx, w, h, a, bri) {
  const id = ctx.getImageData(0, 0, w, h), d = id.data, c = 1 + a.con / 100, s = 1 + a.sat / 100;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] * bri, g = d[i + 1] * bri, b = d[i + 2] * bri;
    r = (r - 128) * c + 128; g = (g - 128) * c + 128; b = (b - 128) * c + 128;
    const l = .299 * r + .587 * g + .114 * b; r = l + (r - l) * s; g = l + (g - l) * s; b = l + (b - l) * s;
    if (a.gry) { const k = a.gry / 100; r += (l - r) * k; g += (l - g) * k; b += (l - b) * k; }
    if (a.sep) { const k = a.sep / 100; r += (l * 1.07 - r) * k; g += (l * .74 - g) * k; b += (l * .43 - b) * k; }
    if (a.inv) { r = 255 - r; g = 255 - g; b = 255 - b; }
    d[i] = r < 0 ? 0 : r > 255 ? 255 : r; d[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g; d[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }
  ctx.putImageData(id, 0, 0);
}
function pedDrawAdj(ctx, src, a) {
  const w = src.width, h = src.height, bri = (1 + a.bri / 100) * Math.pow(2, a.exp / 100);
  const f = [`brightness(${bri})`, `contrast(${1 + a.con / 100})`, `saturate(${1 + a.sat / 100})`];
  if (a.hue) f.push(`hue-rotate(${a.hue}deg)`);
  if (a.blr) f.push(`blur(${a.blr * Math.max(w, h) / 1000}px)`);
  if (a.gry) f.push(`grayscale(${a.gry}%)`);
  if (a.sep) f.push(`sepia(${a.sep}%)`);
  if (a.inv) f.push('invert(100%)');
  if (PED_FILTER_OK) { ctx.filter = f.join(' '); ctx.drawImage(src, 0, 0); ctx.filter = 'none'; }
  else { ctx.drawImage(src, 0, 0); pedPixelAdj(ctx, w, h, a, bri); }
  ctx.save(); ctx.globalCompositeOperation = 'source-atop';
  if (a.tmp) { ctx.fillStyle = a.tmp > 0 ? `rgba(255,150,30,${a.tmp / 100 * .3})` : `rgba(40,140,255,${-a.tmp / 100 * .3})`; ctx.fillRect(0, 0, w, h); }
  if (a.tnt) { ctx.fillStyle = a.tnt > 0 ? `rgba(255,50,200,${a.tnt / 100 * .25})` : `rgba(50,220,90,${-a.tnt / 100 * .25})`; ctx.fillRect(0, 0, w, h); }
  if (a.vig) { const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * .25, w / 2, h / 2, Math.hypot(w, h) / 2); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${a.vig / 100 * .9})`); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); }
  ctx.restore();
}
function pedCommit() {
  if (pedIsDef()) return false;
  const b = PED.base, t = document.createElement('canvas'); t.width = b.width; t.height = b.height;
  pedDrawAdj(t.getContext('2d'), b, PED.adj); pedResetAdj(); pedSetBase(t); return true;
}
function pedRender() {
  const cv = _pe('pedCv'), b = PED.base; if (!cv || !b) return;
  if (cv.width !== b.width || cv.height !== b.height) { cv.width = b.width; cv.height = b.height; }
  const ctx = cv.getContext('2d'); ctx.clearRect(0, 0, cv.width, cv.height);
  if (PED.showOrig) { ctx.drawImage(PED.orig, 0, 0, cv.width, cv.height); return; }
  pedDrawAdj(ctx, b, PED.adj);
  if (PED.stroke) { ctx.save(); ctx.globalAlpha = PED.stroke.alpha; ctx.globalCompositeOperation = PED.stroke.mode; ctx.drawImage(PED.stroke.cv, 0, 0); ctx.restore(); }
}
function pedLayout() {
  const fr = _pe('pedFrame'), b = PED.base, wrap = _pe('pedWrap'); if (!fr || !b) return;
  PED.fit = Math.min((fr.clientWidth - 28) / b.width, (fr.clientHeight - 28) / b.height, 1); if (!(PED.fit > 0)) PED.fit = 1;
  const sc = PED.fit * PED.zoom; wrap.style.width = Math.max(1, Math.round(b.width * sc)) + 'px'; wrap.style.height = Math.max(1, Math.round(b.height * sc)) + 'px';
  const ov = _pe('pedOv'); if (ov.width !== b.width || ov.height !== b.height) { ov.width = b.width; ov.height = b.height; }
  pedDrawOv();
}
function pedSetZoom(v) { PED.zoom = +v; const l = _pe('pedZoomV'); if (l) l.textContent = Math.round(PED.zoom * 100) + '%'; pedLayout(); }

function pedTool(t) {
  if (t !== 'adjust' && t !== 'filters') pedCommit();
  PED.tool = t; PED.drag = null;
  document.querySelectorAll('#pedTabs .sm-chip').forEach(b => b.classList.toggle('active', b.dataset.t === t));
  document.querySelectorAll('#pedPanes .ped-pane').forEach(p => p.classList.toggle('on', p.dataset.t === t));
  PED.crop = t === 'transform' ? { x:0, y:0, w:PED.base.width, h:PED.base.height } : null;
  _pe('pedOv').style.cursor = t === 'transform' ? 'default' : 'crosshair';
  if (t === 'filters') pedPresetThumbs();
  pedSizeSync(); pedDrawOv();
}
function pedOpt(k, v, unit) { PED.o[k] = v; const l = _pe('pedo_' + k + '_v'); if (l) l.textContent = v + (unit || ''); pedDrawOv(); }
function pedSwatch(k, c) { PED.o[k] = c; const i = _pe('pedc_' + k); if (i) i.value = c; }
function pedToggle(b, k) { PED.o[k] = !PED.o[k]; b.classList.toggle('active', PED.o[k]); }
function pedPick(b, k, v) {
  b.parentElement.querySelectorAll('.sm-chip').forEach(x => x.classList.remove('active')); b.classList.add('active');
  if (k === 'ratio') { PED.o.ratio = v; PED.ratio = v === 'orig' ? PED.base.width / PED.base.height : +v; pedCropFit(); return; }
  if (k === 'fmt') { PED.fmt = v; _pe('pedQRow').style.display = v === 'image/png' ? 'none' : ''; return; }
  PED.o[k] = v;
  if (k === 'brush' && v === 'blur' && !PED_FILTER_OK) showToast('Blur brush is not supported in this browser', 'error');
}

function pedPresetThumbs() {
  const box = _pe('pedPresets'); if (!box || !PED.base) return;
  const b = PED.base, k = 76 / Math.max(b.width, b.height), s = document.createElement('canvas');
  s.width = Math.max(1, Math.round(b.width * k)); s.height = Math.max(1, Math.round(b.height * k)); s.getContext('2d').drawImage(b, 0, 0, s.width, s.height);
  box.innerHTML = '';
  Object.keys(PED_PRE).forEach(name => {
    const t = document.createElement('canvas'); t.width = s.width; t.height = s.height;
    pedDrawAdj(t.getContext('2d'), s, { ...PED_DEF, ...PED_PRE[name] });
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'ped-pre'; btn.appendChild(t);
    const sp = document.createElement('span'); sp.textContent = name; btn.appendChild(sp);
    btn.onclick = () => { PED.adj = { ...PED_DEF, ...PED_PRE[name] }; pedSyncUI(); pedRender(); pedBtns(); };
    box.appendChild(btn);
  });
}

function pedRotate(deg) {
  pedCommit(); const b = PED.base, sw = Math.abs(deg) === 90, c = document.createElement('canvas');
  c.width = sw ? b.height : b.width; c.height = sw ? b.width : b.height;
  const x = c.getContext('2d'); x.translate(c.width / 2, c.height / 2); x.rotate(deg * Math.PI / 180); x.drawImage(b, -b.width / 2, -b.height / 2); pedSetBase(c);
}
function pedFlip(d) {
  pedCommit(); const b = PED.base, c = document.createElement('canvas'); c.width = b.width; c.height = b.height;
  const x = c.getContext('2d'); if (d === 'h') { x.translate(b.width, 0); x.scale(-1, 1); } else { x.translate(0, b.height); x.scale(1, -1); } x.drawImage(b, 0, 0); pedSetBase(c);
}
function pedStraighten() {
  const a = PED.o.ang; if (!a) return; pedCommit(); const b = PED.base, r = a * Math.PI / 180, cs = Math.abs(Math.cos(r)), sn = Math.abs(Math.sin(r)), c = document.createElement('canvas');
  c.width = Math.round(b.width * cs + b.height * sn); c.height = Math.round(b.width * sn + b.height * cs);
  const x = c.getContext('2d'); x.translate(c.width / 2, c.height / 2); x.rotate(r); x.drawImage(b, -b.width / 2, -b.height / 2);
  PED.o.ang = 0; _pe('ped_ang').value = 0; _pe('ped_ang_v').textContent = '0°'; pedSetBase(c);
}
function pedResize() {
  const w = Math.round(+_pe('ped_rw').value), h = Math.round(+_pe('ped_rh').value);
  if (!(w > 0 && h > 0) || w > 8000 || h > 8000) { showToast('Enter a size between 1 and 8000 px', 'error'); return; }
  pedCommit(); const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(PED.base, 0, 0, w, h); pedSetBase(c);
}
function pedScaleBy(f) { _pe('ped_rw').value = Math.round(PED.base.width * f); _pe('ped_rh').value = Math.round(PED.base.height * f); pedResize(); }
function pedSizeSync() { const w = _pe('ped_rw'); if (!w || !PED.base) return; w.value = PED.base.width; _pe('ped_rh').value = PED.base.height; }
function pedSizeIn(which) {
  if (!PED.o.lock) return; const r = PED.base.width / PED.base.height;
  if (which === 'w') _pe('ped_rh').value = Math.max(1, Math.round(_pe('ped_rw').value / r)); else _pe('ped_rw').value = Math.max(1, Math.round(_pe('ped_rh').value * r));
}
function pedFrame() {
  pedCommit(); const t = Math.round(PED.o.frame * Math.max(1, Math.max(PED.base.width, PED.base.height) / 800)), b = PED.base, c = document.createElement('canvas');
  c.width = b.width + t * 2; c.height = b.height + t * 2; const x = c.getContext('2d'); x.fillStyle = PED.o.fcol; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, t, t); pedSetBase(c);
}
function pedCropFit() {
  const b = PED.base, r = PED.ratio; if (!r) { PED.crop = { x:0, y:0, w:b.width, h:b.height }; pedDrawOv(); return; }
  let w = b.width, h = w / r; if (h > b.height) { h = b.height; w = h * r; }
  PED.crop = { x:(b.width - w) / 2, y:(b.height - h) / 2, w, h }; pedDrawOv();
}
function pedCropReset() { PED.ratio = 0; PED.o.ratio = 0; document.querySelectorAll('#pedPanes [onclick*="\'ratio\'"]').forEach((b, i) => b.classList.toggle('active', i === 0)); PED.crop = { x:0, y:0, w:PED.base.width, h:PED.base.height }; pedDrawOv(); }
function pedApplyCrop() {
  const c = PED.crop, b = PED.base; if (!c) return;
  const x = Math.round(c.x), y = Math.round(c.y), w = Math.round(c.w), h = Math.round(c.h);
  if (w < 2 || h < 2) { showToast('Crop area is empty', 'error'); return; }
  if (w >= b.width && h >= b.height) { showToast('Drag the box on the image first', 'info'); return; }
  const n = document.createElement('canvas'); n.width = w; n.height = h; n.getContext('2d').drawImage(b, x, y, w, h, 0, 0, w, h); pedSetBase(n);
}

function pedConv(d, w, h, k, div, bias) {
  const s = new Uint8ClampedArray(d);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) {
      let v = 0, n = 0;
      for (let j = -1; j <= 1; j++) for (let l = -1; l <= 1; l++) v += s[((y + j) * w + x + l) * 4 + c] * k[n++];
      d[i + c] = v / div + bias;
    }
  }
}
function pedFx(name) {
  pedCommit(); const b = PED.base, ctx = b.getContext('2d');
  if (name === 'pixelate') {
    const bs = Math.max(4, Math.round(Math.max(b.width, b.height) / 60)), t = document.createElement('canvas');
    t.width = Math.max(1, Math.ceil(b.width / bs)); t.height = Math.max(1, Math.ceil(b.height / bs));
    const tx = t.getContext('2d'); tx.imageSmoothingEnabled = true; tx.drawImage(b, 0, 0, t.width, t.height);
    ctx.save(); ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, b.width, b.height); ctx.drawImage(t, 0, 0, t.width, t.height, 0, 0, t.width * bs, t.height * bs); ctx.restore();
  } else {
    const id = ctx.getImageData(0, 0, b.width, b.height), d = id.data, w = b.width, h = b.height;
    if (name === 'auto') {
      for (let c = 0; c < 3; c++) {
        const hist = new Uint32Array(256); for (let i = c; i < d.length; i += 4) hist[d[i]]++;
        const tot = w * h; let lo = 0, hi = 255, a = 0; while (lo < 255 && (a += hist[lo]) < tot * .01) lo++; a = 0; while (hi > 0 && (a += hist[hi]) < tot * .01) hi--;
        if (hi - lo < 10) continue; const sc = 255 / (hi - lo); for (let i = c; i < d.length; i += 4) d[i] = (d[i] - lo) * sc;
      }
    }
    else if (name === 'sharpen') pedConv(d, w, h, [0, -1, 0, -1, 5, -1, 0, -1, 0], 1, 0);
    else if (name === 'smooth') pedConv(d, w, h, [1, 1, 1, 1, 1, 1, 1, 1, 1], 9, 0);
    else if (name === 'emboss') pedConv(d, w, h, [-2, -1, 0, -1, 1, 1, 0, 1, 2], 1, 128);
    else if (name === 'edges') pedConv(d, w, h, [-1, -1, -1, -1, 8, -1, -1, -1, -1], 1, 0);
    else if (name === 'sketch') { pedConv(d, w, h, [-1, -1, -1, -1, 8, -1, -1, -1, -1], 1, 0); for (let i = 0; i < d.length; i += 4) { const l = 255 - (d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114) * 3; d[i] = d[i + 1] = d[i + 2] = l; } }
    else if (name === 'posterize') { for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c] / 255 * 3) / 3 * 255; }
    else if (name === 'noise') { for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - .5) * 60; d[i] += n; d[i + 1] += n; d[i + 2] += n; } }
    else if (name === 'threshold') { for (let i = 0; i < d.length; i += 4) { const v = (d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114) > 128 ? 255 : 0; d[i] = d[i + 1] = d[i + 2] = v; } }
    ctx.putImageData(id, 0, 0);
  }
  pedPush(); pedRender(); pedPresetThumbs();
}

function pedPt(e) { const r = _pe('pedOv').getBoundingClientRect(); return { x:(e.clientX - r.left) * PED.base.width / r.width, y:(e.clientY - r.top) * PED.base.height / r.height }; }
function pedScale() { return Math.max(.25, Math.max(PED.base.width, PED.base.height) / 800); }
function pedHit(p) {
  const c = PED.crop; if (!c) return null; const u = 16 / (PED.fit * PED.zoom), xs = [c.x, c.x + c.w / 2, c.x + c.w], ys = [c.y, c.y + c.h / 2, c.y + c.h], nm = [['nw','n','ne'],['w','','e'],['sw','s','se']];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { if (i === 1 && j === 1) continue; if (Math.abs(p.x - xs[i]) < u && Math.abs(p.y - ys[j]) < u) return nm[j][i]; }
  return (p.x > c.x && p.x < c.x + c.w && p.y > c.y && p.y < c.y + c.h) ? 'move' : null;
}
function pedDown(e) {
  if (PED.showOrig || !PED.base) return; e.preventDefault(); const p = pedPt(e), t = PED.tool;
  try { _pe('pedOv').setPointerCapture(e.pointerId); } catch (x) {}
  if (t === 'transform' && PED.crop) { PED.drag = { kind:'crop', mode:pedHit(p) || 'new', p0:p, r0:{ ...PED.crop } }; }
  else if (t === 'draw') {
    pedCommit(); const k = PED.o.brush, b = PED.base; PED.drag = { kind:'draw', k, last:p };
    if (k === 'brush' || k === 'hl') { const s = document.createElement('canvas'); s.width = b.width; s.height = b.height; PED.stroke = { cv:s, alpha:PED.o.opacity / 100 * (k === 'hl' ? .6 : 1), mode:k === 'hl' ? 'multiply' : 'source-over' }; }
    pedDrawSeg(p, p);
  }
  else if (t === 'shapes') { pedCommit(); PED.drag = { kind:'shape', a:p, b:p }; }
  else if (t === 'text') { pedCommit(); pedText(PED.base.getContext('2d'), p.x, p.y, 1); pedPush(); pedRender(); }
}
function pedMove(e) {
  if (!PED.base) return; const p = pedPt(e), d = PED.drag;
  if (!d) {
    PED.hover = p;
    if (PED.tool === 'transform' && PED.crop) { const h = pedHit(p); _pe('pedOv').style.cursor = !h ? 'crosshair' : h === 'move' ? 'move' : h + '-resize'; }
    pedDrawOv(); return;
  }
  if (d.kind === 'crop') pedCropDrag(p);
  else if (d.kind === 'draw') { pedDrawSeg(d.last, p); d.last = p; PED.hover = p; }
  else if (d.kind === 'shape') d.b = p;
  pedDrawOv();
}
function pedUp(e) {
  const d = PED.drag; if (!d) return; PED.drag = null;
  if (d.kind === 'draw') {
    if (PED.stroke) { const x = PED.base.getContext('2d'); x.save(); x.globalAlpha = PED.stroke.alpha; x.globalCompositeOperation = PED.stroke.mode; x.drawImage(PED.stroke.cv, 0, 0); x.restore(); PED.stroke = null; }
    pedPush(); pedRender();
  } else if (d.kind === 'shape') {
    if (Math.hypot(d.a.x - d.b.x, d.a.y - d.b.y) > 3) { pedShape(PED.base.getContext('2d'), d.a, d.b); pedPush(); pedRender(); }
  }
  pedDrawOv();
}
function pedCropDrag(p) {
  const d = PED.drag, b = PED.base, r0 = d.r0, m = d.mode, dx = p.x - d.p0.x, dy = p.y - d.p0.y;
  if (m === 'move') { PED.crop = { x:Math.min(Math.max(0, r0.x + dx), b.width - r0.w), y:Math.min(Math.max(0, r0.y + dy), b.height - r0.h), w:r0.w, h:r0.h }; return; }
  let l = r0.x, t = r0.y, r = r0.x + r0.w, bt = r0.y + r0.h;
  if (m === 'new') { l = d.p0.x; t = d.p0.y; r = p.x; bt = p.y; }
  else { if (m.includes('w')) l = r0.x + dx; if (m.includes('e')) r = r0.x + r0.w + dx; if (m.includes('n')) t = r0.y + dy; if (m.includes('s')) bt = r0.y + r0.h + dy; }
  let x1 = Math.max(0, Math.min(l, r)), x2 = Math.min(b.width, Math.max(l, r)), y1 = Math.max(0, Math.min(t, bt)), y2 = Math.min(b.height, Math.max(t, bt)), w = x2 - x1, h = y2 - y1;
  if (PED.ratio && w > 0 && h > 0) {
    if (w / h > PED.ratio) w = h * PED.ratio; else h = w / PED.ratio;
    const right = m === 'new' ? p.x >= d.p0.x : !m.includes('w'), down = m === 'new' ? p.y >= d.p0.y : !m.includes('n');
    const ax = m === 'new' ? d.p0.x : (m.includes('w') ? r0.x + r0.w : r0.x), ay = m === 'new' ? d.p0.y : (m.includes('n') ? r0.y + r0.h : r0.y);
    x1 = right ? ax : ax - w; y1 = down ? ay : ay - h;
    x1 = Math.max(0, Math.min(x1, b.width - w)); y1 = Math.max(0, Math.min(y1, b.height - h));
  }
  if (w < 8 || h < 8) return; PED.crop = { x:x1, y:y1, w, h };
}
function pedDrawSeg(a, b) {
  const o = PED.o, k = o.brush, sz = o.size * pedScale(), ctx = PED.base.getContext('2d');
  if (k === 'brush' || k === 'hl') { const c = PED.stroke.cv.getContext('2d'); c.lineCap = c.lineJoin = 'round'; c.strokeStyle = o.color; c.lineWidth = k === 'hl' ? sz * 1.6 : sz; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x + .01, b.y + .01); c.stroke(); pedRender(); return; }
  if (k === 'eraser') { ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = sz; ctx.globalAlpha = o.opacity / 100; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x + .01, b.y + .01); ctx.stroke(); ctx.restore(); pedRender(); return; }
  const step = Math.max(2, sz / 3), n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
  for (let i = 1; i <= n; i++) {
    const x = a.x + (b.x - a.x) * i / n, y = a.y + (b.y - a.y) * i / n;
    if (k === 'blur' && PED_FILTER_OK) { ctx.save(); ctx.beginPath(); ctx.arc(x, y, sz / 2, 0, 7); ctx.clip(); ctx.filter = `blur(${Math.max(2, sz / 6)}px)`; ctx.drawImage(PED.base, 0, 0); ctx.restore(); }
    else if (k === 'pix') {
      const bs = Math.max(3, Math.round(sz / 4)), s = Math.round(sz), x0 = Math.round(x - s / 2), y0 = Math.round(y - s / 2), t = document.createElement('canvas');
      t.width = Math.max(1, Math.ceil(s / bs)); t.height = t.width; t.getContext('2d').drawImage(PED.base, x0, y0, s, s, 0, 0, t.width, t.height);
      ctx.save(); ctx.imageSmoothingEnabled = false; ctx.drawImage(t, 0, 0, t.width, t.height, x0, y0, t.width * bs, t.height * bs); ctx.restore();
    }
  }
  pedRender();
}
function pedShape(c, a, b) {
  const o = PED.o, k = pedScale(); c.save(); c.globalAlpha = o.sopacity / 100; c.lineWidth = o.sw * k; c.strokeStyle = o.scolor; c.fillStyle = o.fcolor; c.lineCap = c.lineJoin = 'round';
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(a.x - b.x), h = Math.abs(a.y - b.y);
  if (o.shape === 'rect') { if (o.fill) c.fillRect(x, y, w, h); if (o.sw > 0) c.strokeRect(x, y, w, h); }
  else if (o.shape === 'ellipse') { c.beginPath(); c.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 7); if (o.fill) c.fill(); if (o.sw > 0) c.stroke(); }
  else {
    c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
    if (o.shape === 'arrow') { const ang = Math.atan2(b.y - a.y, b.x - a.x), hd = Math.max(14 * k, o.sw * k * 3.5); c.fillStyle = o.scolor; c.beginPath(); c.moveTo(b.x, b.y); c.lineTo(b.x - hd * Math.cos(ang - .45), b.y - hd * Math.sin(ang - .45)); c.lineTo(b.x - hd * Math.cos(ang + .45), b.y - hd * Math.sin(ang + .45)); c.closePath(); c.fill(); }
  }
  c.restore();
}
function pedText(c, x, y, alpha) {
  const o = PED.o, k = pedScale(), fs = o.fsize * k; c.save(); c.globalAlpha = alpha;
  c.font = `${o.italic ? 'italic ' : ''}${o.bold ? 'bold ' : ''}${fs}px ${o.font}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
  const lines = String(o.txt || '').split('\n'), lh = fs * 1.2, y0 = y - (lines.length - 1) * lh / 2;
  lines.forEach((ln, i) => { if (o.tstroke > 0) { c.lineWidth = o.tstroke * k; c.strokeStyle = o.tscol; c.strokeText(ln, x, y0 + i * lh); } c.fillStyle = o.tcolor; c.fillText(ln, x, y0 + i * lh); });
  c.restore();
}
function pedDrawOv() {
  const ov = _pe('pedOv'); if (!ov || !PED.base) return; const c = ov.getContext('2d'), W = ov.width, H = ov.height; c.clearRect(0, 0, W, H);
  if (PED.showOrig) return; const u = 1 / (PED.fit * PED.zoom);
  if (PED.tool === 'transform' && PED.crop) {
    const r = PED.crop; c.fillStyle = 'rgba(0,0,0,.55)'; c.beginPath(); c.rect(0, 0, W, H); c.rect(r.x, r.y, r.w, r.h); c.fill('evenodd');
    c.strokeStyle = '#fff'; c.lineWidth = 1.5 * u; c.strokeRect(r.x, r.y, r.w, r.h);
    c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = u; c.beginPath();
    for (let i = 1; i < 3; i++) { c.moveTo(r.x + r.w * i / 3, r.y); c.lineTo(r.x + r.w * i / 3, r.y + r.h); c.moveTo(r.x, r.y + r.h * i / 3); c.lineTo(r.x + r.w, r.y + r.h * i / 3); } c.stroke();
    c.fillStyle = '#fff'; c.strokeStyle = (window._scAcc ? _scAcc() : '#1976d2'); c.lineWidth = 2 * u; const s = 10 * u;
    [r.x, r.x + r.w / 2, r.x + r.w].forEach((x, i) => [r.y, r.y + r.h / 2, r.y + r.h].forEach((y, j) => { if (i === 1 && j === 1) return; c.fillRect(x - s / 2, y - s / 2, s, s); c.strokeRect(x - s / 2, y - s / 2, s, s); }));
  }
  else if (PED.tool === 'shapes' && PED.drag && PED.drag.kind === 'shape') pedShape(c, PED.drag.a, PED.drag.b);
  else if (PED.tool === 'text' && PED.hover) pedText(c, PED.hover.x, PED.hover.y, .55);
  else if (PED.tool === 'draw' && PED.hover) { c.strokeStyle = '#fff'; c.lineWidth = 1.5 * u; c.beginPath(); c.arc(PED.hover.x, PED.hover.y, PED.o.size * pedScale() / 2, 0, 7); c.stroke(); c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = u; c.stroke(); }
}

