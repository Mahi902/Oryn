
/* ── inkTrace State ── */
const IT = {
  running: false, paused: false, animId: null,
  grid: null,       // Uint8Array: 1 = ink pixel (at native page resolution)
  imgData: null,    // Uint8ClampedArray: flat RGBA of rasterised page (native res)
  W: 0, H: 0,       // native page canvas dimensions
  visited: null,
  totalBlack: 0, drawn: 0,
  taskStack: [],
  penX: 0, penY: 0, lastFrameTime: 0,
  ctx: null,        // drawing context (native res off-screen, then scaled to overlay)
  offCanvas: null,  // native-res offscreen canvas being drawn into
  // Overlay display
  overlayCanvas: null,
  overlayCtx: null,
  displayScale: 1,  // offCanvas → overlay scale
  ox: 0, oy: 0,     // centering offset on overlay
  // Settings
  speed: 8, penSize: 1.5, threshold: 128,
  dynamicColor: true, dynamicSize: true,
  showPen: true,
  // Pages
  pages: [],            // { canvas: HTMLCanvasElement, imgData: Uint8ClampedArray }
  renderedCanvases: [], // completed offscreen snapshots
  currentPage: 0,
};

/* ── Mock selection ── */
let _selectedMock = 'inktrace';
function selectViewMock(id) {
  _selectedMock = id;
  document.querySelectorAll('.vw-mock-card').forEach(c => {
    c.classList.toggle('selected',
      c.id === 'mockCard'   + id.charAt(0).toUpperCase() + id.slice(1) ||
      c.id === 'vpMockCard' + id.charAt(0).toUpperCase() + id.slice(1)
    );
  });
}

/* ── Present Mock (called from eye panel) ── */
function presentMock() {
  if (_selectedMock === 'inktrace') {
    IT.speed    = 8;
    IT.penSize  = 1.5;
    IT.threshold = 128;
    IT.showPen  = true;
    IT.dynamicColor = true;
    IT.dynamicSize  = true;
    inkTraceLaunch();
  } else if (_selectedMock === 'slides') {
    slidesLaunch();
  }
}

/* ═══════════════════════════════════════════════════════
   SLIDES PRESENTATION ENGINE
═══════════════════════════════════════════════════════ */
const SLD = {
  pages: [],
  cur: 0,
  tool: null,
  zoomLevel: 1,
  marker:      { color: '#e53935', size: 5,  opacity: 1.0 },
  highlighter: { color: '#FFD600', size: 24, opacity: 0.35 },
  laser:       { color: 'red' },
  play:        { mode: 'click', interval: 5, active: false },
  drawing: false,
  lastX: 0, lastY: 0,
  laserTrails: [],
  laserRaf: null,
  laserHue: 0,
  undoStacks: {},
  redoStacks: {},
  playTimer: null,
  holdTimeout: null,
  progressRaf: null,
  progressStart: 0,
  thumbsCollapsed: false,
  thumbsInitDone: false,
};

async function slidesLaunch() {
  const pageDivs = [...document.querySelectorAll('#editorArea .page')];
  if (!pageDivs.length) { showToast('No pages to present', 'error'); return; }
  showToast('Preparing Slides…', 'info');
  const origZ = S.zoom; S.zoom = 100; applyZoom();
  hideRulersForExport && hideRulersForExport();
  await new Promise(r => setTimeout(r, 150));
  SLD.pages = [];
  for (let i = 0; i < pageDivs.length; i++) {
    let clone = null;
    try {
      clone = pageDivs[i].cloneNode(true);
      clone.style.cssText += ';position:absolute;left:-9999px;top:0;';
      clone.querySelectorAll('.image-resize-handle,.selection-handle').forEach(e => e.remove());
      document.body.appendChild(clone);
      await new Promise(r => setTimeout(r, 60));
      const cvs = await h2c(clone, { scale: 2, useCORS: true, allowTaint: true, backgroundColor: '#fff', logging: false });
      SLD.pages.push(cvs.toDataURL('image/png'));
    } catch(e) { SLD.pages.push(''); }
    finally {
      // Detach regardless of success/failure — an orphaned clone here
      // is a full .page (header+content+footer) that later unscoped
      // page queries, including the .scd exporter, would double-count.
      if (clone && clone.parentNode) clone.parentNode.removeChild(clone);
    }
  }
  S.zoom = origZ; applyZoom();
  SLD.cur = 0;
  SLD.undoStacks = {}; SLD.redoStacks = {};
  SLD.tool = null;
  SLD.zoomLevel = 1;
  document.querySelectorAll('.sld-tool-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('slidesOverlay').classList.add('open');
  slidesBuildThumbs();
  slidesShowPage(0);
  _slidesInitCanvas();
  showToast('Slides ready — ' + SLD.pages.length + ' page' + (SLD.pages.length > 1 ? 's' : ''), 'success');
}

function slidesClose() {
  document.getElementById('slidesOverlay').classList.remove('open');
  slidesCancelPlay();
  if (SLD.laserRaf) { cancelAnimationFrame(SLD.laserRaf); SLD.laserRaf = null; }
  document.getElementById('slidesToolOpts').classList.remove('open');
  document.getElementById('slidesToolOpts').innerHTML = '';
  const fp = document.getElementById('slidesFabPanel');
  if (fp) fp.classList.remove('open');
  SLD.pages = []; SLD.tool = null;
}

function slidesBuildThumbs() {
  const wrap = document.getElementById('slidesThumbs');
  wrap.innerHTML = '';
  SLD.pages.forEach((url, i) => {
    const div = document.createElement('div');
    div.className = 'slides-thumb' + (i === 0 ? ' active' : '');
    div.onclick = () => slidesShowPage(i);
    const img = document.createElement('img'); img.src = url;
    const num = document.createElement('div'); num.className = 'slides-thumb-num'; num.textContent = i + 1;
    div.appendChild(img); div.appendChild(num);
    wrap.appendChild(div);
  });
}

function slidesShowPage(idx) {
  if (idx < 0 || idx >= SLD.pages.length) return;
  SLD.cur = idx;
  document.querySelectorAll('.slides-thumb').forEach((t, i) => t.classList.toggle('active', i === idx));
  const at = document.querySelector('.slides-thumb.active');
  if (at) at.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  document.getElementById('slidesPageCanvas').src = SLD.pages[idx] || '';
  document.getElementById('slidesPageInfo').textContent = (idx + 1) + '/' + SLD.pages.length;
  // Restore draw canvas for this page
  _slidesRestoreCanvas(idx);
  // Clear focus
}

function slidesNav(dir) {
  const next = SLD.cur + dir;
  if (next < 0 || next >= SLD.pages.length) return;
  slidesShowPage(next);
  // Reset timer progress if playing
  if (SLD.play.active && SLD.play.mode === 'timer') _slidesProgressReset();
}

function slidesToggleThumbs() {
  SLD.thumbsCollapsed = !SLD.thumbsCollapsed;
  document.getElementById('slidesThumbs').classList.toggle('collapsed', SLD.thumbsCollapsed);
  setTimeout(_slidesResizeCanvases, 240);
}

/* ── Canvas init ── */
function _slidesInitCanvas() {
  const wrap = document.getElementById('slidesCanvasWrap');
  const dc = document.getElementById('slidesDrawCanvas');
  const lc = document.getElementById('slidesLaserTrailCanvas');
  function onResize() { _slidesResizeCanvases(); }
  if (!SLD.thumbsInitDone) {
    new ResizeObserver(onResize).observe(wrap);
    document.getElementById('slidesPageCanvas').addEventListener('load', _slidesResizeCanvases);
    SLD.thumbsInitDone = true;
    dc.addEventListener('pointerdown', _sldDown);
    dc.addEventListener('pointermove', _sldMove);
    dc.addEventListener('pointerup',   _sldUp);
    dc.addEventListener('pointercancel',_sldUp);
    dc.addEventListener('pointerleave', _sldLeave);
  }
  _slidesResizeCanvases();
}

function _slidesResizeCanvases() {
  const img = document.getElementById('slidesPageCanvas');
  const wrap = document.getElementById('slidesCanvasWrap');
  const dc = document.getElementById('slidesDrawCanvas');
  const lc = document.getElementById('slidesLaserTrailCanvas');
  const ir = img.getBoundingClientRect();
  const wr = wrap.getBoundingClientRect();
  const left = ir.left - wr.left;
  const top  = ir.top  - wr.top;
  [dc, lc].forEach(c => {
    c.width  = Math.max(1, Math.round(ir.width));
    c.height = Math.max(1, Math.round(ir.height));
    c.style.left   = left + 'px';
    c.style.top    = top  + 'px';
    c.style.width  = ir.width  + 'px';
    c.style.height = ir.height + 'px';
  });
  _slidesRestoreCanvas(SLD.cur);
}

/* ── Per-page canvas state (save/restore) ── */
function _slidesSaveSnapshot() {
  const dc = document.getElementById('slidesDrawCanvas');
  if (!SLD.undoStacks[SLD.cur]) SLD.undoStacks[SLD.cur] = [];
  if (!SLD.redoStacks[SLD.cur]) SLD.redoStacks[SLD.cur] = [];
  SLD.undoStacks[SLD.cur].push(dc.toDataURL());
  SLD.redoStacks[SLD.cur] = []; // clear redo on new stroke
}

function _slidesRestoreCanvas(idx) {
  const dc = document.getElementById('slidesDrawCanvas');
  const ctx = dc.getContext('2d');
  ctx.clearRect(0, 0, dc.width, dc.height);
  const stack = SLD.undoStacks[idx];
  if (stack && stack.length) {
    const img = new Image();
    img.onload = () => ctx.drawImage(img, 0, 0, dc.width, dc.height);
    img.src = stack[stack.length - 1];
  }
}

function slidesUndo() {
  const stack = SLD.undoStacks[SLD.cur];
  if (!stack || stack.length < 2) {
    // Clear to blank
    if (stack && stack.length === 1) {
      if (!SLD.redoStacks[SLD.cur]) SLD.redoStacks[SLD.cur] = [];
      SLD.redoStacks[SLD.cur].push(stack.pop());
      const dc = document.getElementById('slidesDrawCanvas');
      dc.getContext('2d').clearRect(0, 0, dc.width, dc.height);
    }
    return;
  }
  if (!SLD.redoStacks[SLD.cur]) SLD.redoStacks[SLD.cur] = [];
  SLD.redoStacks[SLD.cur].push(stack.pop());
  _slidesRestoreCanvas(SLD.cur);
}

function slidesRedo() {
  const rstack = SLD.redoStacks[SLD.cur];
  if (!rstack || !rstack.length) return;
  if (!SLD.undoStacks[SLD.cur]) SLD.undoStacks[SLD.cur] = [];
  SLD.undoStacks[SLD.cur].push(rstack.pop());
  _slidesRestoreCanvas(SLD.cur);
}

function slidesClearCanvas() {
  _slidesSaveSnapshot();
  const dc = document.getElementById('slidesDrawCanvas');
  dc.getContext('2d').clearRect(0, 0, dc.width, dc.height);
  // Also save the cleared state
  _slidesSaveSnapshot();
}

/* ── Pointer helpers ── */
function _sldCanvasPos(e) {
  const dc = document.getElementById('slidesDrawCanvas');
  const r = dc.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (dc.width / r.width), y: (e.clientY - r.top) * (dc.height / r.height) };
}

function _sldDown(e) {
  if (!SLD.tool) return;
  e.preventDefault();
  dc_setMode();
  const {x, y} = _sldCanvasPos(e);
  SLD.drawing = true; SLD.lastX = x; SLD.lastY = y;
  if (SLD.tool === 'marker' || SLD.tool === 'highlighter') {
    _slidesSaveSnapshot();
    _sldDrawLine(x, y, x, y); // single dot on press
  }
  if (SLD.tool === 'eraser') { _slidesSaveSnapshot(); _sldErase(x, y); }
  if (SLD.tool === 'laser') {
    SLD.laserTrails = [];
    const dot = document.getElementById('slidesLaserDot');
    dot.style.display = 'block';
    _sldLaserMoveDot(e);
    SLD.laserTrails.push({x, y, t: Date.now(), color: _laserColor()});
    _sldLaserTick();
  }
}

function _sldMove(e) {
  if (!SLD.tool) return;
  e.preventDefault();
  const {x, y} = _sldCanvasPos(e);
  if (SLD.tool === 'laser') {
    _sldLaserMoveDot(e);
    SLD.laserTrails.push({x, y, t: Date.now(), color: _laserColor()});
    if (!SLD.laserRaf) _sldLaserTick();
    SLD.lastX = x; SLD.lastY = y; return;
  }
  if (!SLD.drawing) return;
  if (SLD.tool === 'marker' || SLD.tool === 'highlighter') {
    _sldDrawLine(SLD.lastX, SLD.lastY, x, y);
  }
  if (SLD.tool === 'eraser') { _sldErase(x, y); }
  SLD.lastX = x; SLD.lastY = y;
}

function _sldUp(e) {
  if (SLD.tool === 'laser') { document.getElementById('slidesLaserDot').style.display = 'none'; SLD.drawing = false; return; }
  if (!SLD.drawing) return;
  SLD.drawing = false;
  if (SLD.tool === 'eraser') { _slidesSaveSnapshot(); }
}
function _sldLeave(e) { if (SLD.tool === 'eraser' && SLD.drawing) { SLD.drawing = false; _slidesSaveSnapshot(); } }

function dc_setMode() {
  const dc = document.getElementById('slidesDrawCanvas');
  dc.classList.remove('drawing','erasing','laser-mode');
  if (SLD.tool === 'eraser') dc.classList.add('erasing');
  else if (SLD.tool === 'laser') dc.classList.add('laser-mode');
  else if (SLD.tool) dc.classList.add('drawing');
}

/* ── Drawing ── */
function _sldDrawLine(x1, y1, x2, y2) {
  const dc = document.getElementById('slidesDrawCanvas');
  const ctx = dc.getContext('2d');
  const t = SLD[SLD.tool];
  ctx.save();
  if (SLD.tool === 'highlighter') {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = t.opacity;
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = t.opacity;
  }
  ctx.strokeStyle = t.color;
  ctx.lineWidth = t.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

function _sldErase(x, y) {
  const dc = document.getElementById('slidesDrawCanvas');
  const ctx = dc.getContext('2d');
  const r = 20;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/* ── Lasso / Focus ── */
/* ── Laser ── */
function _sldLaserMoveDot(e) {
  const dot = document.getElementById('slidesLaserDot');
  const c = _laserColor();
  dot.style.left = e.clientX + 'px';
  dot.style.top  = e.clientY + 'px';
  dot.style.background = c;
  dot.style.boxShadow  = `0 0 10px 4px ${c}88`;
}

function _sldLaserTick() {
  const lc  = document.getElementById('slidesLaserTrailCanvas');
  const ctx = lc.getContext('2d');
  const now = Date.now();
  SLD.laserTrails = SLD.laserTrails.filter(p => now - p.t < 800);
  ctx.clearRect(0, 0, lc.width, lc.height);
  for (let i = 1; i < SLD.laserTrails.length; i++) {
    const p = SLD.laserTrails[i], prev = SLD.laserTrails[i - 1];
    const age = (now - p.t) / 800;
    ctx.globalAlpha = Math.pow(1 - age, 1.5);
    ctx.strokeStyle = p.color;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  if (SLD.laserTrails.length) { SLD.laserRaf = requestAnimationFrame(_sldLaserTick); }
  else { SLD.laserRaf = null; }
}

function _laserColor() {
  switch (SLD.laser.color) {
    case 'black':   return '#111';
    case 'white':   return '#fff';
    case 'green':   return '#4caf50';
    case 'rainbow': SLD.laserHue = (SLD.laserHue + 10) % 360; return `hsl(${SLD.laserHue},100%,55%)`;
    default:        return '#f44336';
  }
}

/* ── Tool selection ── */
function slidesSetTool(tool) {
  const same = SLD.tool === tool;
  SLD.tool = same ? null : tool;
  document.querySelectorAll('.sld-tool-btn').forEach(b => b.classList.remove('active'));
  if (SLD.tool) {
    const id = 'sldTool' + tool.charAt(0).toUpperCase() + tool.slice(1);
    const btn = document.getElementById(id);
    if (btn) btn.classList.add('active');
  }
  const dc = document.getElementById('slidesDrawCanvas');
  dc.classList.remove('drawing','erasing','laser-mode');
  if (SLD.tool === 'eraser') dc.classList.add('erasing');
  else if (SLD.tool === 'laser') dc.classList.add('laser-mode');
  else if (SLD.tool) dc.classList.add('drawing');
  if (SLD.tool === 'laser') dc.style.pointerEvents = 'auto';
  const opts = document.getElementById('slidesToolOpts');
  opts.innerHTML = '';
  if (!SLD.tool || same) { opts.classList.remove('open'); return; }
  opts.classList.add('open');
  _sldBuildOpts(tool);
  if (SLD.tool === 'laser') document.getElementById('slidesLaserDot').style.display = 'none';
}

function _sldBuildOpts(tool) {
  const opts = document.getElementById('slidesToolOpts');
  const markerColors = ['#e53935','#E91E63','#FF9800','#43A047','#1976d2','#7B1FA2','#000','#fff'];
  const hlColors = ['#FFD600','#69F0AE','#40C4FF','#FF80AB','#FFAB40','#B2FF59','#fff176','#80DEEA'];
  if (tool === 'marker') {
    opts.innerHTML = `<div class="sld-opts-title">Marker</div>
      <div class="sld-color-row" id="sldMkrColors">${_sldSwatches(markerColors, SLD.marker.color, c=>{SLD.marker.color=c;_sldPreviewUpdate()})}</div>
      <div class="sld-stroke-preview" id="sldMkrPreview" style="background:${SLD.marker.color};height:${SLD.marker.size}px;opacity:${SLD.marker.opacity}"></div>
      <div class="sld-opt-row"><span class="sld-opt-label">Size</span><input type="range" class="sld-opt-slider" min="2" max="32" value="${SLD.marker.size}" oninput="SLD.marker.size=+this.value;_sldPreviewUpdate()"/><span class="sld-opt-val" id="sldMkrSzV">${SLD.marker.size}</span></div>
      <div class="sld-opt-row"><span class="sld-opt-label">Opacity</span><input type="range" class="sld-opt-slider" min="10" max="100" value="${Math.round(SLD.marker.opacity*100)}" oninput="SLD.marker.opacity=this.value/100;_sldPreviewUpdate()"/><span class="sld-opt-val" id="sldMkrOpV">${Math.round(SLD.marker.opacity*100)}%</span></div>`;
  } else if (tool === 'highlighter') {
    opts.innerHTML = `<div class="sld-opts-title">Highlighter</div>
      <div class="sld-color-row" id="sldHlColors">${_sldSwatches(hlColors, SLD.highlighter.color, c=>{SLD.highlighter.color=c;_sldPreviewUpdate()})}</div>
      <div class="sld-stroke-preview" id="sldHlPreview" style="background:${SLD.highlighter.color};height:${SLD.highlighter.size/2}px;opacity:${SLD.highlighter.opacity}"></div>
      <div class="sld-opt-row"><span class="sld-opt-label">Size</span><input type="range" class="sld-opt-slider" min="10" max="52" value="${SLD.highlighter.size}" oninput="SLD.highlighter.size=+this.value;_sldPreviewUpdate()"/><span class="sld-opt-val" id="sldHlSzV">${SLD.highlighter.size}</span></div>
      <div class="sld-opt-row"><span class="sld-opt-label">Opacity</span><input type="range" class="sld-opt-slider" min="10" max="80" value="${Math.round(SLD.highlighter.opacity*100)}" oninput="SLD.highlighter.opacity=this.value/100;_sldPreviewUpdate()"/><span class="sld-opt-val" id="sldHlOpV">${Math.round(SLD.highlighter.opacity*100)}%</span></div>`;
  } else if (tool === 'laser') {
    opts.innerHTML = `<div class="sld-opts-title">Laser Color</div>
      <div class="sld-chip-row">${['Red','Black','White','Green','Rainbow'].map(n=>`<button class="sld-chip${SLD.laser.color===n.toLowerCase()?' active':''}" onclick="SLD.laser.color='${n.toLowerCase()}';this.closest('.sld-chip-row').querySelectorAll('.sld-chip').forEach(b=>b.classList.remove('active'));this.classList.add('active')">${n}</button>`).join('')}</div>`;
  } else if (tool === 'eraser') {
    opts.innerHTML = `<div class="sld-opts-title">Eraser — drag to erase</div>`;
  }
}

function _sldPreviewUpdate() {
  if (SLD.tool === 'marker') {
    const p = document.getElementById('sldMkrPreview');
    if (p) { p.style.background = SLD.marker.color; p.style.height = SLD.marker.size + 'px'; p.style.opacity = SLD.marker.opacity; }
    const sv = document.getElementById('sldMkrSzV'); if (sv) sv.textContent = SLD.marker.size;
    const ov = document.getElementById('sldMkrOpV'); if (ov) ov.textContent = Math.round(SLD.marker.opacity*100)+'%';
  } else if (SLD.tool === 'highlighter') {
    const p = document.getElementById('sldHlPreview');
    if (p) { p.style.background = SLD.highlighter.color; p.style.height = (SLD.highlighter.size/2)+'px'; p.style.opacity = SLD.highlighter.opacity; }
    const sv = document.getElementById('sldHlSzV'); if (sv) sv.textContent = SLD.highlighter.size;
    const ov = document.getElementById('sldHlOpV'); if (ov) ov.textContent = Math.round(SLD.highlighter.opacity*100)+'%';
  }
}

function _sldSwatches(colors, current, onChange) {
  return colors.map(c => {
    const border = (c === '#fff' || c === '#fff176' || c === '#B2FF59') ? 'border-color:#555;' : '';
    return `<div class="sld-color-swatch${c===current?' active':''}" style="background:${c};${border}" onclick="(${onChange.toString()})('${c}');this.closest('.sld-color-row').querySelectorAll('.sld-color-swatch').forEach(s=>s.classList.remove('active'));this.classList.add('active')"></div>`;
  }).join('');
}

/* ── Settings FAB ── */
function slidesToggleFabPanel() {
  document.getElementById('slidesFabPanel').classList.toggle('open');
  // Close tool opts when settings open
  const opts = document.getElementById('slidesToolOpts');
  if (opts) { opts.classList.remove('open'); }
}

function slidesFabZoom(level, btn) {
  document.querySelectorAll('#slidesFabPanel .sld-fab-opt').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  const img = document.getElementById('slidesPageCanvas');
  if (level === 'fit') {
    img.style.transform = '';
    img.style.maxWidth = '100%';
    img.style.maxHeight = '100%';
  } else {
    img.style.transform = `scale(${level})`;
    img.style.maxWidth = 'none';
    img.style.maxHeight = 'none';
  }
  img.style.transformOrigin = 'center center';
  SLD.zoomLevel = level;
  document.getElementById('slidesFabPanel').classList.remove('open');
  setTimeout(_slidesResizeCanvases, 50);
}

/* ── Play ── */
function slidesPlayMenu() {
  const opts = document.getElementById('slidesToolOpts');
  if (opts.dataset.mode === 'play') { opts.classList.remove('open'); opts.innerHTML = ''; delete opts.dataset.mode; return; }
  SLD.tool = null;
  document.querySelectorAll('.sld-tool-btn').forEach(b => b.classList.remove('active'));
  const dc = document.getElementById('slidesDrawCanvas');
  dc.classList.remove('drawing','erasing','laser-mode');
  opts.dataset.mode = 'play';
  opts.classList.add('open');
  opts.innerHTML = `<div class="sld-opts-title">Slideshow</div>
    <div class="sld-chip-row">
      <button class="sld-chip${SLD.play.mode==='click'?' active':''}" onclick="SLD.play.mode='click';_sldChipSel(this);_sldPlayExtra()">On Click</button>
      <button class="sld-chip${SLD.play.mode==='hold'?' active':''}" onclick="SLD.play.mode='hold';_sldChipSel(this);_sldPlayExtra()">Hold 5s</button>
      <button class="sld-chip${SLD.play.mode==='timer'?' active':''}" onclick="SLD.play.mode='timer';_sldChipSel(this);_sldPlayExtra()">Auto Timer</button>
    </div>
    <div id="sldPlayExtra"></div>
    <button style="width:100%;margin-top:8px;padding:8px;border:none;border-radius:8px;background:var(--ui-accent);color:var(--sc-on-a,#fff);font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;" onclick="slidesStartPlay()">▶ Start Slideshow</button>`;
  _sldPlayExtra();
}

function _sldChipSel(btn) { btn.closest('.sld-chip-row').querySelectorAll('.sld-chip').forEach(b=>b.classList.remove('active')); btn.classList.add('active'); }

function _sldPlayExtra() {
  const el = document.getElementById('sldPlayExtra'); if (!el) return;
  if (SLD.play.mode === 'timer') {
    el.innerHTML = `<div class="sld-opt-row" style="margin-top:6px"><span class="sld-opt-label">Interval</span><input type="range" class="sld-opt-slider" min="2" max="60" value="${SLD.play.interval}" oninput="SLD.play.interval=+this.value;document.getElementById('sldPlayIV').textContent=this.value+'s'"/><span class="sld-opt-val" id="sldPlayIV">${SLD.play.interval}s</span></div>`;
  } else { el.innerHTML = ''; }
}

function slidesStartPlay() {
  document.getElementById('slidesToolOpts').classList.remove('open');
  document.getElementById('slidesToolOpts').innerHTML = '';
  delete document.getElementById('slidesToolOpts').dataset.mode;
  slidesCancelPlay();
  SLD.play.active = true;
  document.getElementById('sldsPlayBtn').classList.add('playing');
  if (SLD.play.mode === 'click') {
    showToast('Click ▶ or tap Next to advance', 'info');
    document.getElementById('sldsPlayBtn').onclick = () => { slidesNav(1); };
  } else if (SLD.play.mode === 'hold') {
    showToast('Hold ▶ for 5 seconds to advance', 'info');
    const btn = document.getElementById('sldsPlayBtn');
    btn.onpointerdown = () => { SLD.holdTimeout = setTimeout(() => slidesNav(1), 5000); };
    btn.onpointerup = btn.onpointercancel = () => { clearTimeout(SLD.holdTimeout); };
  } else if (SLD.play.mode === 'timer') {
    _slidesProgressReset();
    _slidesProgressRun();
  }}

function _slidesProgressReset() {
  if (SLD.progressRaf) { cancelAnimationFrame(SLD.progressRaf); SLD.progressRaf = null; }
  document.getElementById('slidesProgressBar').style.display = 'block';
  document.getElementById('slidesProgressFill').style.transition = 'none';
  document.getElementById('slidesProgressFill').style.width = '0%';
}

function _slidesProgressRun() {
  const total = SLD.play.interval * 1000;
  SLD.progressStart = Date.now();
  // After one frame, enable transition for smooth fill
  requestAnimationFrame(() => {
    const fill = document.getElementById('slidesProgressFill');
    fill.style.transition = `width ${SLD.play.interval}s linear`;
    fill.style.width = '100%';
  });
  SLD.playTimer = setTimeout(() => {
    if (SLD.cur < SLD.pages.length - 1) {
      slidesNav(1);
      _slidesProgressReset();
      _slidesProgressRun();
    } else {
      slidesCancelPlay();
      showToast('Slideshow complete', 'success');
    }
  }, total);
}

function slidesCancelPlay() {
  SLD.play.active = false;
  if (SLD.playTimer) { clearTimeout(SLD.playTimer); SLD.playTimer = null; }
  if (SLD.holdTimeout) { clearTimeout(SLD.holdTimeout); SLD.holdTimeout = null; }
  if (SLD.progressRaf) { cancelAnimationFrame(SLD.progressRaf); SLD.progressRaf = null; }
  document.getElementById('slidesProgressBar').style.display = 'none';
  document.getElementById('slidesProgressFill').style.width = '0%';
  const btn = document.getElementById('sldsPlayBtn');
  if (btn) {
    btn.classList.remove('playing');
    btn.onclick = slidesPlayMenu;
    btn.onpointerdown = null; btn.onpointerup = null; btn.onpointercancel = null;
  }
}

// Close settings panel and tool opts on outside click
document.addEventListener('pointerdown', e => {
  if (!e.target.closest('#slidesFabPanel') && !e.target.closest('#slidesFab')) {
    const fp = document.getElementById('slidesFabPanel');
    if (fp) fp.classList.remove('open');
  }
  if (!e.target.closest('#slidesToolOpts') && !e.target.closest('.sld-tool-btn') && !e.target.closest('#sldsPlayBtn')) {
    const opts = document.getElementById('slidesToolOpts');
    if (opts && opts.dataset.mode !== 'play') { opts.classList.remove('open'); }
  }
});


/* ── Launch ── */
async function inkTraceLaunch() {
  const pageDivs = document.querySelectorAll('#editorArea .page');
  if (!pageDivs.length) { showToast('No pages to trace', 'error'); return; }
  showToast('Preparing inkTrace…', 'info');

  // --- Capture each page exactly as the JPG exporter does ---
  // Reset zoom to 100 so pages render at document size, hide rulers
  const origZ = S.zoom; S.zoom = 100; applyZoom();
  hideRulersForExport();
  await new Promise(r => setTimeout(r, 120));

  IT.pages = [];
  IT.renderedCanvases = [];

  for (let i = 0; i < pageDivs.length; i++) {
    let clone = null;
    try {
      // Clone off-screen exactly like exportImgWithOpts does
      clone = pageDivs[i].cloneNode(true);
      clone.style.cssText += ';position:absolute;left:-9999px;top:0;';
      document.body.appendChild(clone);
      await new Promise(r => setTimeout(r, 80));

      // Rasterise at 3× (same as JPG export)
      const raw = await h2c(clone, {
        scale: 3, useCORS: true, allowTaint: true,
        backgroundColor: '#ffffff', logging: false,
      });

      // Encode as high-quality JPEG then decode back into a canvas
      // This is the same intermediate format as the JPG export pipeline,
      // ensuring font hinting, sub-pixel rendering, and image compression
      // all match what a viewer would see in the exported JPG.
      const jpegDataUrl = raw.toDataURL('image/jpeg', 0.95);
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = jpegDataUrl; });

      const decoded = document.createElement('canvas');
      decoded.width  = img.naturalWidth;
      decoded.height = img.naturalHeight;
      const dCtx = decoded.getContext('2d', { willReadFrequently: true });
      dCtx.drawImage(img, 0, 0);
      const imgData = dCtx.getImageData(0, 0, decoded.width, decoded.height).data;

      IT.pages.push({ canvas: decoded, imgData });
    } catch(e) { console.warn('inkTrace capture failed page', i, e); }
    finally {
      // Detach unconditionally — a failure above must not leave this
      // .page clone stuck in document.body for later unscoped page
      // queries (word count, exporters, etc.) to double-count.
      if (clone && clone.parentNode) clone.parentNode.removeChild(clone);
    }
  }

  // Restore zoom and rulers
  S.zoom = origZ; applyZoom();
  restoreRulersAfterExport();

  if (!IT.pages.length) { showToast('Could not capture pages', 'error'); return; }

  // Show overlay
  const overlay = document.getElementById('inkTraceOverlay');
  const oc      = document.getElementById('inkTraceCanvas');
  oc.width  = window.innerWidth;
  oc.height = window.innerHeight;
  IT.overlayCanvas = oc;
  IT.overlayCtx    = oc.getContext('2d');
  overlay.classList.add('open');
  document.getElementById('inkTraceFab').style.display = 'flex';
  document.getElementById('inkTraceOpenEditorWrap').style.display = 'none';
  _itSyncPanel();

  IT.currentPage = 0;
  await _itStartPage(0);
}

async function _itStartPage(idx) {
  if (idx >= IT.pages.length) { _itDone(); return; }
  IT.currentPage = idx;
  const pg = IT.pages[idx];

  IT.W = pg.canvas.width;
  IT.H = pg.canvas.height;
  IT.imgData = pg.imgData;

  // Build ink grid at native res
  IT.grid    = new Uint8Array(IT.W * IT.H);
  IT.visited = new Uint8Array(IT.W * IT.H);
  IT.totalBlack = 0; IT.drawn = 0;
  const thresh = IT.threshold;
  for (let i = 0; i < IT.W * IT.H; i++) {
    const lum = 0.299*IT.imgData[i*4] + 0.587*IT.imgData[i*4+1] + 0.114*IT.imgData[i*4+2];
    if (lum < thresh) { IT.grid[i] = 1; IT.totalBlack++; }
  }

  // Native-res offscreen canvas (this is where strokes are drawn sharply)
  const off = document.createElement('canvas');
  off.width = IT.W; off.height = IT.H;
  IT.offCanvas = off;
  IT.ctx = off.getContext('2d', { willReadFrequently: false });
  IT.ctx.fillStyle = '#ffffff';
  IT.ctx.fillRect(0, 0, IT.W, IT.H);
  IT.ctx.lineCap = 'round'; IT.ctx.lineJoin = 'round';

  // Compute how to fit native canvas centred onto the overlay
  const cw = IT.overlayCanvas.width, ch = IT.overlayCanvas.height;
  const ds = Math.min(cw / IT.W, ch / IT.H);
  IT.displayScale = ds;
  IT.ox = Math.round((cw - IT.W * ds) / 2);
  IT.oy = Math.round((ch - IT.H * ds) / 2);

  // Clear overlay
  IT.overlayCtx.clearRect(0, 0, cw, ch);
  IT.overlayCtx.fillStyle = '#ffffff';
  IT.overlayCtx.fillRect(0, 0, cw, ch);

  IT.taskStack = [];
  IT.running = true; IT.paused = false;

  const start = _itFindStart();
  if (!start) { await _itStartPage(idx + 1); return; }
  IT.visited[start.y * IT.W + start.x] = 1;
  IT.taskStack.push({ path: [start] });
  IT.penX = start.x * ds + IT.ox;
  IT.penY = start.y * ds + IT.oy;
  IT.lastFrameTime = performance.now();
  IT.animId = requestAnimationFrame(_itTick);
}

function _itFindStart() {
  for (let y = 0; y < IT.H; y++)
    for (let x = 0; x < IT.W; x++)
      if (IT.grid[y*IT.W+x] === 1 && !IT.visited[y*IT.W+x]) return {x,y};
  return null;
}

const _DIRS8 = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
function _itNeighbors(x, y) {
  const out = [];
  for (const [dx,dy] of _DIRS8) {
    const nx=x+dx, ny=y+dy;
    if (nx>=0&&ny>=0&&nx<IT.W&&ny<IT.H && IT.grid[ny*IT.W+nx]===1 && !IT.visited[ny*IT.W+nx])
      out.push({x:nx,y:ny});
  }
  return out.sort((a,b)=>(a.y*IT.W+a.x)-(b.y*IT.W+b.x));
}

/* Sample color from the rasterised page at native pixel (x,y) */
function _itColor(x, y) {
  if (!IT.dynamicColor) return '#1a1a2e';
  const i = (y * IT.W + x) * 4;
  return `rgb(${IT.imgData[i]},${IT.imgData[i+1]},${IT.imgData[i+2]})`;
}

/* Local ink density for stroke-width variation */
let _densCache = 0, _densTick = 0;
function _itDensity(x, y) {
  if (_densTick++ % 32 !== 0) return _densCache;
  let n = 0; const r = 5;
  for (let dy=-r; dy<=r; dy++) for (let dx=-r; dx<=r; dx++) {
    const nx=x+dx, ny=y+dy;
    if (nx>=0&&ny>=0&&nx<IT.W&&ny<IT.H && IT.grid[ny*IT.W+nx]) n++;
  }
  _densCache = n / ((2*r+1)*(2*r+1));
  return _densCache;
}

let _overdrawFlush = 0;
function _itMarkDraw(from, to) {
  if (IT.visited[to.y*IT.W+to.x]) return;
  IT.visited[to.y*IT.W+to.x] = 1;
  IT.drawn++;

  const color = _itColor(to.x, to.y);
  let size = IT.penSize;
  if (IT.dynamicSize) {
    const d = _itDensity(to.x, to.y);
    size = Math.max(0.4, Math.min(IT.penSize * (0.55 + d * 1.3), IT.penSize * 2));
  }

  // Draw at native resolution — crisp, no jitter needed
  IT.ctx.lineWidth   = size;
  IT.ctx.strokeStyle = color;
  IT.ctx.globalAlpha = 1;
  IT.ctx.beginPath();
  IT.ctx.moveTo(from.x + 0.5, from.y + 0.5);
  IT.ctx.lineTo(to.x   + 0.5, to.y   + 0.5);
  IT.ctx.stroke();
}

// How often (in drawn pixels) to blit offCanvas → overlay
// Higher value = fewer blits per frame = better perf at speed=100
const BLIT_EVERY = 120;
let   _blitCount  = 0;

function _itBlit() {
  const oc  = IT.overlayCtx;
  const cw  = IT.overlayCanvas.width, ch = IT.overlayCanvas.height;
  oc.clearRect(0, 0, cw, ch);
  oc.drawImage(IT.offCanvas, IT.ox, IT.oy, Math.round(IT.W * IT.displayScale), Math.round(IT.H * IT.displayScale));
}

function _itTick(now) {
  if (!IT.running || IT.paused) return;
  const dt    = Math.min(now - IT.lastFrameTime, 50);
  IT.lastFrameTime = now;
  const steps = Math.max(1, Math.round(IT.speed * (dt / 16)));

  for (let s = 0; s < steps; s++) {
    if (!IT.running || IT.paused) break;

    if (IT.taskStack.length === 0) {
      const more = _itFindStart();
      if (!more) {
        IT.running = false;
        _itBlit();
        _itSnapshotPage();
        setTimeout(() => _itStartPage(IT.currentPage + 1), 500);
        return;
      }
      IT.visited[more.y*IT.W+more.x] = 1;
      IT.taskStack.push({ path: [more] });
    }

    const task = IT.taskStack[IT.taskStack.length-1];
    const cur  = task.path[task.path.length-1];
    const nbs  = _itNeighbors(cur.x, cur.y);

    if (nbs.length === 0) { IT.taskStack.pop(); continue; }
    if (nbs.length === 1) {
      _itMarkDraw(cur, nbs[0]);
      task.path.push(nbs[0]);
    } else {
      const [first, ...rest] = nbs;
      for (const br of rest) {
        IT.visited[br.y*IT.W+br.x] = 1;
        IT.taskStack.push({ path: [cur, br] });
        _itMarkDraw(cur, br);
      }
      _itMarkDraw(cur, first);
      task.path.push(first);
    }
    _blitCount++;
  }

  // Blit offscreen → overlay periodically
  if (_blitCount >= BLIT_EVERY) { _blitCount = 0; _itBlit(); }

  // Pen tip
  if (IT.showPen) {
    const tip  = document.getElementById('inkTracePenTip');
    const task = IT.taskStack[IT.taskStack.length-1];
    if (tip && task) {
      const last = task.path[task.path.length-1];
      const tx   = last.x * IT.displayScale + IT.ox;
      const ty   = last.y * IT.displayScale + IT.oy;
      IT.penX += (tx - IT.penX) * 0.25;
      IT.penY += (ty - IT.penY) * 0.25;
      tip.style.left = IT.penX + 'px';
      tip.style.top  = IT.penY + 'px';
      tip.classList.add('visible');
    }
  }

  const pct = IT.totalBlack > 0 ? Math.min(100, (IT.drawn/IT.totalBlack)*100) : 100;
  document.getElementById('inkTraceProgressFill').style.width = pct.toFixed(1) + '%';
  IT.animId = requestAnimationFrame(_itTick);
}

/* Snapshot native offCanvas */
function _itSnapshotPage() {
  const snap = document.createElement('canvas');
  snap.width  = IT.offCanvas.width;
  snap.height = IT.offCanvas.height;
  snap.getContext('2d').drawImage(IT.offCanvas, 0, 0);
  IT.renderedCanvases.push(snap);
}

/* All done — show gallery */
function _itDone() {
  IT.running = false;
  if (IT.renderedCanvases.length < IT.pages.length) _itSnapshotPage();
  document.getElementById('inkTracePenTip')?.classList.remove('visible');
  document.getElementById('inkTraceProgressFill').style.width = '100%';

  setTimeout(() => {
    document.getElementById('inkTraceOverlay').classList.remove('open');
    document.getElementById('inkTraceFab').style.display = 'none';
    const panel = document.getElementById('inkTracePanel');
    if (panel) { panel.classList.remove('open'); panel.style.display = 'none'; }
    _itShowGallery();
  }, 350);
}

function _itShowGallery() {
  const gallery = document.getElementById('inkTraceGallery');
  const grid    = document.getElementById('itgGrid');
  const sub     = document.getElementById('itgSub');
  if (!gallery || !grid) return;

  const n = IT.renderedCanvases.length;
  sub.textContent = `${n} page${n !== 1 ? 's' : ''} traced`;
  grid.innerHTML = '';

  IT.renderedCanvases.forEach((snap, i) => {
    const wrap = document.createElement('div');
    wrap.className = 'itg-page';
    // Thumbnail: fit within 540px wide, display via CSS scaling
    const maxW = Math.min(540, window.innerWidth - 48);
    const thumb = document.createElement('canvas');
    const ratio  = maxW / snap.width;
    thumb.width  = Math.round(snap.width  * ratio);
    thumb.height = Math.round(snap.height * ratio);
    thumb.getContext('2d').drawImage(snap, 0, 0, thumb.width, thumb.height);
    const label = document.createElement('div');
    label.className  = 'itg-page-label';
    label.textContent = `Page ${i+1}`;
    wrap.appendChild(thumb);
    wrap.appendChild(label);
    wrap.onclick = () => { // open native-res in new tab
      snap.toBlob(b => { const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.target='_blank'; a.click(); });
    };
    grid.appendChild(wrap);
  });

  gallery.classList.add('open');
  showToast('inkTrace complete ✓', 'info');
}

function inkTraceGalleryClose() {
  document.getElementById('inkTraceGallery')?.classList.remove('open');
}

/* ── FAB Panel ── */
function toggleInkTracePanel() {
  const panel = document.getElementById('inkTracePanel');
  if (!panel) return;
  if (panel.classList.contains('open')) {
    panel.classList.remove('open');
    setTimeout(() => { if (!panel.classList.contains('open')) panel.style.display='none'; }, 280);
  } else {
    panel.style.display = 'flex';
    requestAnimationFrame(() => requestAnimationFrame(() => panel.classList.add('open')));
  }
}

function _itSyncPanel() {
  const sp = document.getElementById('itPanelSpeed');
  const pn = document.getElementById('itPanelPen');
  if (sp) { sp.value = IT.speed;   document.getElementById('itPanelSpeedVal').textContent = IT.speed; }
  if (pn) { pn.value = IT.penSize; document.getElementById('itPanelPenVal').textContent   = IT.penSize; }
}

function itPanelApply() {
  const sp = document.getElementById('itPanelSpeed');
  const pn = document.getElementById('itPanelPen');
  if (sp) { IT.speed   = parseInt(sp.value);   document.getElementById('itPanelSpeedVal').textContent = sp.value; }
  if (pn) { IT.penSize = parseFloat(pn.value); document.getElementById('itPanelPenVal').textContent   = pn.value; }
}

/* ── Pause / Resume ── */
function inkTracePauseResume() {
  const btn = document.getElementById('itPauseBtn');
  if (IT.paused) {
    IT.paused = false;
    btn && (btn.innerHTML = '<span class="material-symbols-outlined" style="font-size:16px">pause</span>Pause inkTrace', btn.className = 'itp-btn pause');
    IT.lastFrameTime = performance.now();
    IT.animId = requestAnimationFrame(_itTick);
  } else {
    IT.paused = true;
    if (IT.animId) cancelAnimationFrame(IT.animId);
    btn && (btn.innerHTML = '<span class="material-symbols-outlined" style="font-size:16px">play_arrow</span>Resume inkTrace', btn.className = 'itp-btn resume');
  }
}

/* ── Close inkTrace ── */
function inkTraceClose() {
  IT.running = false; IT.paused = false;
  if (IT.animId) { cancelAnimationFrame(IT.animId); IT.animId = null; }
  document.getElementById('inkTraceOverlay')?.classList.remove('open');
  document.getElementById('inkTraceGallery')?.classList.remove('open');
  document.getElementById('inkTraceFab').style.display = 'none';
  const panel = document.getElementById('inkTracePanel');
  if (panel) { panel.classList.remove('open'); panel.style.display = 'none'; }
  document.getElementById('inkTracePenTip')?.classList.remove('visible');
  showToast('inkTrace closed', 'info');
}

/* Close panel on outside click */
document.addEventListener('click', function(e) {
  const panel = document.getElementById('inkTracePanel');
  if (panel && panel.classList.contains('open')) {
    if (!e.target.closest('#inkTracePanel') && !e.target.closest('#inkTraceFab')) {
      panel.classList.remove('open');
      setTimeout(() => { if (!panel.classList.contains('open')) panel.style.display='none'; }, 280);
    }
  }
});

/* ═══════════════════════════════════════════════════════
   INSERT SHAPE MODAL
═══════════════════════════════════════════════════════ */
const SHAPE_DATA = {
  'Basic': [
    { id:'rect',    l:'Rectangle',    vb:'0 0 96 64', fn:(s,f,sw)=>`<rect x="${h(sw)}" y="${h(sw)}" width="${96-sw}" height="${64-sw}" rx="0" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
    { id:'rect-r',  l:'Rounded Rect', vb:'0 0 96 64', fn:(s,f,sw)=>`<rect x="${h(sw)}" y="${h(sw)}" width="${96-sw}" height="${64-sw}" rx="12" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
    { id:'circle',  l:'Circle',       vb:'0 0 96 96', fn:(s,f,sw)=>`<circle cx="48" cy="48" r="${48-h(sw)}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
    { id:'ellipse', l:'Ellipse',      vb:'0 0 96 64', fn:(s,f,sw)=>`<ellipse cx="48" cy="32" rx="${48-h(sw)}" ry="${32-h(sw)}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
    { id:'square',  l:'Square',       vb:'0 0 80 80', fn:(s,f,sw)=>`<rect x="${h(sw)}" y="${h(sw)}" width="${80-sw}" height="${80-sw}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
    { id:'diamond', l:'Diamond',      vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="48,${h(sw)} ${96-h(sw)},48 48,${96-h(sw)} ${h(sw)},48" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
  ],
  'Polygons': [
    { id:'tri-up',  l:'Triangle ↑',   vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="48,${h(sw)} ${96-h(sw)},${96-h(sw)} ${h(sw)},${96-h(sw)}" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/>` },
    { id:'tri-dn',  l:'Triangle ↓',   vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="${h(sw)},${h(sw)} ${96-h(sw)},${h(sw)} 48,${96-h(sw)}" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/>` },
    { id:'penta',   l:'Pentagon',      vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="${_pp(5,44-h(sw),48,48,-Math.PI/2)}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
    { id:'hex',     l:'Hexagon',       vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="${_pp(6,44-h(sw),48,48,0)}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
    { id:'oct',     l:'Octagon',       vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="${_pp(8,44-h(sw),48,48,-Math.PI/8)}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
    { id:'para',    l:'Parallelogram', vb:'0 0 96 64', fn:(s,f,sw)=>`<polygon points="${16+h(sw)},${h(sw)} ${96-h(sw)},${h(sw)} ${80-h(sw)},${64-h(sw)} ${h(sw)},${64-h(sw)}" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/>` },
  ],
  'Arrows': [
    { id:'arr-r',   l:'Arrow →',      vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="${h(sw)},28 60,28 60,${h(sw)} ${96-h(sw)},48 60,${96-h(sw)} 60,68 ${h(sw)},68" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/>` },
    { id:'arr-l',   l:'Arrow ←',      vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="${h(sw)},48 36,${h(sw)} 36,28 ${96-h(sw)},28 ${96-h(sw)},68 36,68 36,${96-h(sw)}" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/>` },
    { id:'arr-u',   l:'Arrow ↑',      vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="48,${h(sw)} ${96-h(sw)},36 68,36 68,${96-h(sw)} 28,${96-h(sw)} 28,36 ${h(sw)},36" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/>` },
    { id:'arr-d',   l:'Arrow ↓',      vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="48,${96-h(sw)} ${96-h(sw)},60 68,60 68,${h(sw)} 28,${h(sw)} 28,60 ${h(sw)},60" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/>` },
    { id:'arr-lr',  l:'← → Double',   vb:'0 0 96 80', fn:(s,f,sw)=>`<polygon points="${h(sw)},40 24,${h(sw)} 24,30 72,30 72,${h(sw)} ${96-h(sw)},40 72,${96-h(sw)-16} 72,50 24,50 24,${96-h(sw)-16}" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/>` },
    { id:'chev-r',  l:'Chevron →',    vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="${h(sw)},${h(sw)} ${96-h(sw)},48 ${h(sw)},${96-h(sw)} 20,${96-h(sw)} ${72},48 20,${h(sw)}" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/>` },
  ],
  'Stars': [
    { id:'star4',   l:'Star 4',  vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="${_sp(4,44-h(sw),18,48,48,-Math.PI/4)}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
    { id:'star5',   l:'Star 5',  vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="${_sp(5,44-h(sw),20,48,48,-Math.PI/2)}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
    { id:'star6',   l:'Star 6',  vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="${_sp(6,44-h(sw),22,48,48,-Math.PI/2)}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
    { id:'star8',   l:'Star 8',  vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="${_sp(8,44-h(sw),24,48,48,-Math.PI/8)}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
    { id:'badge',   l:'Badge',   vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="${_sp(12,44-h(sw),34,48,48,-Math.PI/12)}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
    { id:'burst',   l:'Burst',   vb:'0 0 96 96', fn:(s,f,sw)=>`<polygon points="${_sp(16,44-h(sw),28,48,48,0)}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
  ],
  'Callouts': [
    { id:'speech-r', l:'Speech →', vb:'0 0 100 90', fn:(s,f,sw)=>`<path d="M${h(sw)},${h(sw)} h78 q8,0 8,8 v48 q0,8-8,8 h-40 l-16,16 v-16 h-22 q-8,0-8-8 v-48 q0-8,8-8 z" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/>` },
    { id:'speech-d', l:'Speech ↓', vb:'0 0 96 86', fn:(s,f,sw)=>`<path d="M${h(sw)},${h(sw)} h${80-h(sw)} q8,0 8,8 v40 q0,8-8,8 h-26 l-16,18 -16-18 h-${22-h(sw)} q-8,0-8-8 v-40 q0-8,8-8 z" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/>` },
    { id:'thought',  l:'Thought',  vb:'0 0 96 90', fn:(s,f,sw)=>`<ellipse cx="48" cy="36" rx="${42-h(sw)}" ry="${28-h(sw)}" fill="${f}" stroke="${s}" stroke-width="${sw}"/><circle cx="30" cy="66" r="6" fill="${f}" stroke="${s}" stroke-width="${sw}"/><circle cx="20" cy="78" r="4" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
    { id:'banner',   l:'Banner',   vb:'0 0 96 68', fn:(s,f,sw)=>`<polygon points="${h(sw)},16 ${96-h(sw)},16 ${96-h(sw)},${64-h(sw)} 72,48 ${h(sw)},${64-h(sw)}" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/>` },
    { id:'tag',      l:'Tag',      vb:'0 0 84 96', fn:(s,f,sw)=>`<path d="M${h(sw)},${h(sw)} h52 l20,32 -20,32 h-52 a8,8 0 0,1-8-8 v-48 a8,8 0 0,1,8-8 z" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/><circle cx="22" cy="48" r="5" fill="${s==='none'?f:s}"/>` },
    { id:'plaque',   l:'Plaque',   vb:'0 0 96 96', fn:(s,f,sw)=>`<path d="M20,${h(sw)} h56 q${20-h(sw)},0 ${20-h(sw)},20 v${56-h(sw)} q0,${20-h(sw)}-${20-h(sw)},${20-h(sw)} h-56 q-${20-h(sw)},0-${20-h(sw)}-${20-h(sw)} v-${56-h(sw)} q0-20,${20-h(sw)}-20 z" fill="${f}" stroke="${s}" stroke-width="${sw}"/>` },
  ],
};

/* helpers */
function h(x) { return x / 2; }  // half stroke for inset calculations
function _pp(n, r, cx, cy, a0) {
  return Array.from({length:n}, (_,i) => {
    const a = a0 + 2*Math.PI*i/n;
    return `${cx+r*Math.cos(a)},${cy+r*Math.sin(a)}`;
  }).join(' ');
}
function _sp(n, ro, ri, cx, cy, a0) {
  return Array.from({length:n*2}, (_,i) => {
    const r = i%2===0 ? ro : ri;
    const a = a0 + Math.PI*i/n;
    return `${cx+r*Math.cos(a)},${cy+r*Math.sin(a)}`;
  }).join(' ');
}
function _shapeToSvgString(sh, stroke, fill, sw) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${sh.vb}">${sh.fn(stroke, fill, sw)}</svg>`;
}
function _shapeToDataUrl(sh, stroke, fill, sw) {
  const svg = _shapeToSvgString(sh, stroke, fill, sw);
  return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
}

let _shapeId = null;
let _shapeStrokeNone = false;
let _shapeFillNone = false;
let _shapeSavedRange = null;
let _shapeTargetPage = null;

function openShapeModal() {
  // Save caret position before modal steals focus (same pattern as insertSelectedIcon)
  _shapeTargetPage = S.currentContextPage
    ? S.currentContextPage.querySelector('.page-content')
    : (document.querySelector('.page-content:focus') || document.querySelector('#editorArea .page-content'));
  const sel = window.getSelection();
  _shapeSavedRange = null;
  if (sel && sel.rangeCount) {
    const r = sel.getRangeAt(0);
    if (_shapeTargetPage && _shapeTargetPage.contains(r.commonAncestorContainer)) {
      _shapeSavedRange = r.cloneRange();
    }
  }
  _shapeId = null;
  _shapeStrokeNone = false;
  _shapeFillNone = false;
  document.getElementById('shapeStrokeNoneBtn').classList.remove('active');
  document.getElementById('shapeFillNoneBtn').classList.remove('active');
  document.getElementById('shapeStrokeNoneLbl').style.display = 'none';
  document.getElementById('shapeFillNoneLbl').style.display = 'none';
  document.getElementById('shapeStrokeInp').style.opacity = '1';
  document.getElementById('shapeFillInp').style.opacity = '1';
  document.getElementById('shapePreviewWrap').innerHTML = '<span class="scx-ph">Select a shape</span>';
  const _pl = document.getElementById('shapePickedLabel'); if (_pl) _pl.textContent = 'No shape selected';
  const _sq = document.getElementById('shapeSearch'); if (_sq) _sq.value = '';
  document.getElementById('shapeInsertBtn').disabled = true;
  _buildShapeCatTabs();
  _buildShapeGrid(Object.keys(SHAPE_DATA)[0]);
  if (window.SCFlow) SCFlow.togglePreview('shapeMdl', false);
  openMdl('shapeMdl');
}

function closeShapeModal() {
  closeMdl('shapeMdl');
}

function _buildShapeCatTabs() {
  const tabs = document.getElementById('shapeCatTabs');
  if (tabs.children.length) return; // already built
  Object.keys(SHAPE_DATA).forEach((cat, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'shape-cat-tab' + (i === 0 ? ' active' : '');
    btn.textContent = cat;
    btn.dataset.cat = cat;
    btn.onclick = () => {
      const s = document.getElementById('shapeSearch');
      if (s) s.value = '';
      _buildShapeGrid(cat);
    };
    tabs.appendChild(btn);
  });
}

function _shapeStyleNow() {
  const stroke = _shapeStrokeNone ? 'none' : (document.getElementById('shapeStrokeInp').value || '#1976d2');
  const fill   = _shapeFillNone   ? 'none' : (document.getElementById('shapeFillInp').value   || '#e3f2fd');
  return { stroke, fill, sw: _shapeStrokeNone ? 0 : 2 };
}

function _renderShapeCells(list) {
  const grid = document.getElementById('shapeGrid');
  grid.innerHTML = '';
  if (!list.length) {
    const e = document.createElement('div');
    e.className = 'shape-empty';
    e.textContent = 'No matching shapes';
    grid.appendChild(e);
    return;
  }
  const { stroke, fill, sw } = _shapeStyleNow();
  list.forEach(sh => {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'shape-cell' + (_shapeId === sh.id ? ' selected' : '');
    cell.dataset.id = sh.id;
    cell.title = sh.l;
    cell.innerHTML = `${_shapeToSvgString(sh, stroke, fill, sw)}<span class="shape-cell-label">${sh.l}</span>`;
    cell.onclick = () => {
      document.querySelectorAll('#shapeGrid .shape-cell').forEach(c => c.classList.remove('selected'));
      cell.classList.add('selected');
      _shapeId = sh.id;
      document.getElementById('shapeInsertBtn').disabled = false;
      updateShapePreview();
    };
    grid.appendChild(cell);
  });
}

function _buildShapeGrid(cat) {
  document.querySelectorAll('#shapeCatTabs .shape-cat-tab').forEach(t => t.classList.toggle('active', t.dataset.cat === cat));
  _renderShapeCells(SHAPE_DATA[cat] || []);
}

function shapeSearch(q) {
  q = (q || '').trim().toLowerCase();
  if (!q) {
    const act = document.querySelector('#shapeCatTabs .shape-cat-tab.active');
    _buildShapeGrid(act ? act.dataset.cat : Object.keys(SHAPE_DATA)[0]);
    return;
  }
  document.querySelectorAll('#shapeCatTabs .shape-cat-tab').forEach(t => t.classList.remove('active'));
  const hits = [];
  Object.values(SHAPE_DATA).forEach(list => list.forEach(sh => {
    if (String(sh.l).toLowerCase().includes(q) || String(sh.id).toLowerCase().includes(q)) hits.push(sh);
  }));
  _renderShapeCells(hits);
}

function shapeSizeSync(v, fromRange) {
  const num = document.getElementById('shapeSizeInp'), rng = document.getElementById('shapeSizeRange');
  if (fromRange) num.value = v;
  else rng.value = Math.max(16, Math.min(600, parseInt(v) || 120));
  updateShapePreview();
}

function _findShape(id) {
  for (const shapes of Object.values(SHAPE_DATA)) {
    const s = shapes.find(x=>x.id===id);
    if (s) return s;
  }
  return null;
}

function updateShapePreview() {
  const { stroke, fill, sw } = _shapeStyleNow();
  // refresh thumbnails so the whole grid previews the chosen colours
  document.querySelectorAll('#shapeGrid .shape-cell').forEach(cell => {
    const s2 = _findShape(cell.dataset.id), old = cell.querySelector('svg');
    if (!s2 || !old) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = _shapeToSvgString(s2, stroke, fill, sw);
    const svg = tmp.firstElementChild;
    if (svg) cell.replaceChild(svg, old);
  });
  if (!_shapeId) return;
  const sh = _findShape(_shapeId);
  if (!sh) return;
  const size = Math.max(16, Math.min(600, parseInt(document.getElementById('shapeSizeInp').value) || 120));
  const url = _shapeToDataUrl(sh, stroke, fill, sw);
  document.getElementById('shapePreviewWrap').innerHTML = `<img src="${url}" alt="" style="width:${Math.min(size, 230)}px;height:auto;">`;
  const lbl = document.getElementById('shapePickedLabel');
  if (lbl) lbl.textContent = sh.l + ' · ' + size + ' px';
}

function toggleShapeStrokeNone() {
  _shapeStrokeNone = !_shapeStrokeNone;
  document.getElementById('shapeStrokeNoneBtn').classList.toggle('active', _shapeStrokeNone);
  document.getElementById('shapeStrokeNoneLbl').style.display = _shapeStrokeNone ? '' : 'none';
  document.getElementById('shapeStrokeInp').closest('.shape-color-swatch').style.opacity = _shapeStrokeNone ? '0.3' : '1';
  updateShapePreview();
}

function toggleShapeFillNone() {
  _shapeFillNone = !_shapeFillNone;
  document.getElementById('shapeFillNoneBtn').classList.toggle('active', _shapeFillNone);
  document.getElementById('shapeFillNoneLbl').style.display = _shapeFillNone ? '' : 'none';
  document.getElementById('shapeFillInp').closest('.shape-color-swatch').style.opacity = _shapeFillNone ? '0.3' : '1';
  updateShapePreview();
}

function insertShape() {
  if (!_shapeId) return;
  const sh = _findShape(_shapeId);
  if (!sh) return;
  const stroke = _shapeStrokeNone ? 'none' : (document.getElementById('shapeStrokeInp').value || '#1976d2');
  const fill   = _shapeFillNone   ? 'none' : (document.getElementById('shapeFillInp').value   || '#e3f2fd');
  const sw = _shapeStrokeNone ? 0 : 2;
  const size = Math.max(16, Math.min(600, parseInt(document.getElementById('shapeSizeInp').value) || 120));
  const svgDataUrl = _shapeToDataUrl(sh, stroke, fill, sw);

  closeShapeModal();

  // Rasterize SVG → PNG via offscreen canvas so html2canvas can render it on export.
  // SVG data-URL <img> tags are skipped by html2canvas; plain PNG data-URLs work fine.
  const RENDER_SCALE = 3; // render at 3× for crisp display at any size
  const renderW = size * RENDER_SCALE;
  const renderH = size * RENDER_SCALE;
  const tmpImg = new Image();
  tmpImg.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width  = renderW;
    canvas.height = renderH;
    const ctx = canvas.getContext('2d');
    // transparent background so shapes with no fill stay transparent
    ctx.clearRect(0, 0, renderW, renderH);
    ctx.drawImage(tmpImg, 0, 0, renderW, renderH);
    const pngDataUrl = canvas.toDataURL('image/png');

    const img = makeImg(pngDataUrl);
    img.alt = sh.l;
    img.dataset.shapeId = sh.id; // tag for identification
    img.style.width  = size + 'px';
    img.style.height = size + 'px';
    img.style.maxWidth = 'none';
    img.style.cursor = 'move';
    img.style.display = 'inline-block';
    img.style.verticalAlign = 'middle';

    requestAnimationFrame(() => {
      const dest = _shapeTargetPage || document.querySelector('#editorArea .page-content');
      if (_shapeSavedRange) {
        dest.focus();
        const sel2 = window.getSelection();
        sel2.removeAllRanges();
        sel2.addRange(_shapeSavedRange);
        const range = sel2.getRangeAt(0);
        range.deleteContents();
        range.insertNode(img);
        const after = document.createRange();
        after.setStartAfter(img);
        after.collapse(true);
        sel2.removeAllRanges();
        sel2.addRange(after);
      } else if (dest) {
        dest.focus();
        dest.appendChild(img);
      }
      if (typeof showToast === 'function') showToast('Shape inserted', 'info');
    });
  };
  tmpImg.onerror = () => {
    // Fallback: insert svg data url directly if rasterisation fails
    const img = makeImg(svgDataUrl);
    img.alt = sh.l;
    img.style.cssText += `width:${size}px;height:${size}px;max-width:none;cursor:move;display:inline-block;vertical-align:middle;`;
    requestAnimationFrame(() => {
      const dest = _shapeTargetPage || document.querySelector('#editorArea .page-content');
      if (dest) { dest.focus(); dest.appendChild(img); }
    });
  };
  tmpImg.src = svgDataUrl;
}

/* ═══════════════════════════════════════════════════════
   GEOMETRY KIT — Rectangle · Square · Parallelogram · Rhombus · Trapezium
   Solver: give any enough measurements (sides, angles, area, perimeter…) in cm / degrees.
═══════════════════════════════════════════════════════ */
(function(){
const D=Math.PI/180, sg=u=>1/(1+Math.exp(-u));
const acute=t=>Math.min(t,Math.PI-t);
const SH={
 rectangle:{name:'Rectangle',dof:2,fields:[['w','Width','cm','len'],['h','Length (height)','cm','len'],['d','Diagonal','cm','len'],['A','Area','cm²','area'],['P','Perimeter','cm','len']],
  par:u=>({w:Math.exp(u[0]),h:Math.exp(u[1])}),
  q:p=>({w:p.w,h:p.h,d:Math.hypot(p.w,p.h),A:p.w*p.h,P:2*(p.w+p.h)}),kinds:['len','len']},
 square:{name:'Square',dof:1,fields:[['s','Side','cm','len'],['d','Diagonal','cm','len'],['A','Area','cm²','area'],['P','Perimeter','cm','len']],
  par:u=>({s:Math.exp(u[0])}),q:p=>({s:p.s,d:p.s*Math.SQRT2,A:p.s*p.s,P:4*p.s}),kinds:['len']},
 parallelogram:{name:'Parallelogram',dof:3,fields:[['a','Base side a','cm','len'],['b','Slanted side b','cm','len'],['t','Acute angle','°','ang'],['h','Height (on a)','cm','len'],['d1','Short diagonal','cm','len'],['d2','Long diagonal','cm','len'],['A','Area','cm²','area'],['P','Perimeter','cm','len']],
  par:u=>({a:Math.exp(u[0]),b:Math.exp(u[1]),t:Math.PI*sg(u[2])}),
  q:p=>{const t=acute(p.t);return{a:p.a,b:p.b,t:t/D,h:p.b*Math.sin(t),d1:Math.sqrt(p.a*p.a+p.b*p.b-2*p.a*p.b*Math.cos(t)),d2:Math.sqrt(p.a*p.a+p.b*p.b+2*p.a*p.b*Math.cos(t)),A:p.a*p.b*Math.sin(t),P:2*(p.a+p.b)}},kinds:['len','len','ang']},
 rhombus:{name:'Rhombus',dof:2,fields:[['s','Side','cm','len'],['t','Acute angle','°','ang'],['d1','Short diagonal','cm','len'],['d2','Long diagonal','cm','len'],['h','Height','cm','len'],['A','Area','cm²','area'],['P','Perimeter','cm','len']],
  par:u=>({s:Math.exp(u[0]),t:Math.PI*sg(u[1])}),
  q:p=>{const t=acute(p.t);return{s:p.s,t:t/D,d1:2*p.s*Math.sin(t/2),d2:2*p.s*Math.cos(t/2),h:p.s*Math.sin(t),A:p.s*p.s*Math.sin(t),P:4*p.s}},kinds:['len','ang']},
 trapezium:{name:'Trapezium',dof:4,fields:[['a','Bottom base a','cm','len'],['b','Top base b','cm','len'],['c','Left leg c','cm','len'],['d','Right leg d','cm','len'],['h','Height','cm','len'],['al','Bottom-left angle','°','ang'],['be','Bottom-right angle','°','ang'],['m','Midline','cm','len'],['A','Area','cm²','area'],['P','Perimeter','cm','len']],
  par:u=>{const b=Math.exp(u[0]),h=Math.exp(u[1]),al=Math.PI*sg(u[2]),be=Math.PI*sg(u[3]);const a=b+h*(1/Math.tan(al)+1/Math.tan(be));return a>1e-9?{a,b,h,al,be}:null},
  q:p=>{const c=p.h/Math.sin(p.al),d=p.h/Math.sin(p.be);return{a:p.a,b:p.b,c,d,h:p.h,al:p.al/D,be:p.be/D,m:(p.a+p.b)/2,A:(p.a+p.b)*p.h/2,P:p.a+p.b+c+d}},kinds:['len','len','ang','ang'],iso:true}
};
let _seed=12345;const rnd=()=>{_seed=(_seed*1664525+1013904223)%4294967296;return _seed/4294967296;};
function resid(sh,u,G,isoOn){const p=sh.par(u);if(!p)return null;const q=sh.q(p),r=[];
  for(const k in G){const g=G[k];r.push((q[k]-g)/Math.max(Math.abs(g),0.1));}
  if(isoOn)r.push((p.al-p.be)*2);
  return r.every(isFinite)?r:null;}
function solveLin(M,v){const n=v.length;M=M.map((r,i)=>r.concat([v[i]]));
  for(let i=0;i<n;i++){let m=i;for(let j=i+1;j<n;j++)if(Math.abs(M[j][i])>Math.abs(M[m][i]))m=j;[M[i],M[m]]=[M[m],M[i]];
    if(Math.abs(M[i][i])<1e-14)return null;for(let j=i+1;j<n;j++){const f=M[j][i]/M[i][i];for(let k=i;k<=n;k++)M[j][k]-=f*M[i][k];}}
  const x=Array(n).fill(0);for(let i=n-1;i>=0;i--){let s=M[i][n];for(let j=i+1;j<n;j++)s-=M[i][j]*x[j];x[i]=s/M[i][i];}return x;}
function jac(sh,u,G,iso){const r0=resid(sh,u,G,iso);if(!r0)return null;const J=[];
  for(let j=0;j<u.length;j++){const u2=u.slice();u2[j]+=1e-6;const r1=resid(sh,u2,G,iso);if(!r1)return null;J.push(r1.map((v,i)=>(v-r0[i])/1e-6));}
  return{r0,J};}
function lm(sh,u,G,iso){let lam=1e-2,cost=null;
  for(let it=0;it<120;it++){const jj=jac(sh,u,G,iso);if(!jj)return null;const{r0,J}=jj;const c=r0.reduce((s,v)=>s+v*v,0);cost=c;if(c<1e-22)break;
    const n=u.length,A=[],g=[];for(let i=0;i<n;i++){A.push([]);for(let j=0;j<n;j++){let s=0;for(let k=0;k<r0.length;k++)s+=J[i][k]*J[j][k];A[i].push(s);}let s=0;for(let k=0;k<r0.length;k++)s+=J[i][k]*r0[k];g.push(-s);}
    let ok=false;for(let t=0;t<12;t++){const B=A.map((r,i)=>r.map((v,j)=>v+(i===j?lam*(A[i][i]+1e-9):0)));const dx=solveLin(B,g);if(!dx){lam*=10;continue;}
      const un=u.map((v,i)=>Math.max(-40,Math.min(40,v+dx[i])));const rn=resid(sh,un,G,iso);
      if(rn){const cn=rn.reduce((s,v)=>s+v*v,0);if(cn<c){u=un;lam=Math.max(lam/5,1e-12);ok=true;break;}}lam*=8;}
    if(!ok)break;}
  const rr=resid(sh,u,G,iso);if(!rr)return null;return{u,cost:rr.reduce((s,v)=>s+v*v,0)};}
function rank(sh,u,G,iso){const jj=jac(sh,u,G,iso);if(!jj)return 0;const n=u.length,A=[];
  for(let i=0;i<n;i++){A.push([]);for(let j=0;j<n;j++){let s=0;for(let k=0;k<jj.r0.length;k++)s+=jj.J[i][k]*jj.J[j][k];A[i].push(s);}}
  let rk=0;const used=Array(n).fill(false);const mx=Math.max(...A.map((r,i)=>r[i]),1e-30);
  for(let c=0;c<n;c++){let m=-1,best=1e-9*mx;for(let i=0;i<n;i++)if(!used[i]&&Math.abs(A[i][c])>best){best=Math.abs(A[i][c]);m=i;}
    if(m<0)continue;used[m]=true;rk++;for(let i=0;i<n;i++)if(i!==m){const f=A[i][c]/A[m][c];for(let k=0;k<n;k++)A[i][k]-=f*A[m][k];}}
  return rk;}
function feas(sh,G,iso,starts){const out=[];const ks=Object.keys(G);let S=1;ks.forEach(k=>{const f=sh.fields.find(x=>x[0]===k);if(f&&f[3]==='len')S=Math.max(S,G[k]);if(f&&f[3]==='area')S=Math.max(S,Math.sqrt(G[k]));});
  if(ks.length&&S===1){S=5;}
  for(let s=0;s<starts;s++){const u=sh.kinds.map(k=>k==='len'?Math.log(S*(0.15+1.8*rnd())):Math.log((0.1+0.8*rnd())/(0.9-0.8*rnd()+0.05)));
    const r=lm(sh,u,G,iso);if(!r||r.cost>1e-10)continue;const p=sh.par(r.u);if(!p)continue;const q=sh.q(p);
    const key=Object.values(q).map(v=>v).sort((x,y)=>x-y).map(v=>v.toFixed(4)).join('|');
    if(!out.some(o=>o.key===key))out.push({u:r.u,p,q,key});}
  return out;}
const fmt=n=>String(+(+n).toFixed(2));
function validateEach(sh,G){for(const k in G){const f=sh.fields.find(x=>x[0]===k);const g=G[k];
  if(!(g>0))return `${f[1]} must be greater than 0.`;
  if(f[3]==='ang'&&g>=180)return `${f[1]} must be less than 180°. A ${sh.name.toLowerCase()} angle can't reach 180° (max just under 180°).`;}return null;}
function range(sh,G,iso,key){const f=sh.fields.find(x=>x[0]===key);const O={...G};delete O[key];
  let grid=[];if(f[3]==='ang'){for(let v=0.5;v<180;v+=1)grid.push(v);}else{const lo=f[3]==='area'?-2:-2,hi=f[3]==='area'?6:4;for(let i=0;i<=70;i++)grid.push(Math.pow(10,lo+(hi-lo)*i/70));}
  let min=null,max=null,lastOk=null,firstBad=null;
  for(let i=0;i<grid.length;i++){const ok=feas(sh,{...O,[key]:grid[i]},iso,6).length>0;if(ok){if(min===null)min=grid[i];max=grid[i];lastOk=i;}}
  if(max===null)return null;
  if(lastOk<grid.length-1){let lo=grid[lastOk],hi=grid[lastOk+1];for(let i=0;i<22;i++){const mid=(lo+hi)/2;if(feas(sh,{...O,[key]:mid},iso,6).length)lo=mid;else hi=mid;}max=lo;}
  else max=Infinity;
  if(min>grid[0]){let lo=grid[Math.max(0,grid.indexOf(min)-1)],hi=min;for(let i=0;i<22;i++){const mid=(lo+hi)/2;if(feas(sh,{...O,[key]:mid},iso,6).length)hi=mid;else lo=mid;}min=hi;}
  return{min,max};}
function solve(type,G,iso){const sh=SH[type];const ks=Object.keys(G);
  if(!ks.length&&!iso)return{err:'Enter some measurements — the shape draws itself once enough are given ('+sh.dof+' independent value'+(sh.dof>1?'s':'')+' needed).'};
  const bad=validateEach(sh,G);if(bad)return{err:bad};
  _seed=12345;const sols=feas(sh,G,iso,45);
  if(!sols.length){
    const lines=[];const names=ks.map(k=>sh.fields.find(x=>x[0]===k)[1]).join(', ');
    ks.forEach(k=>{const rest=ks.filter(x=>x!==k);if(!rest.length&&!iso)return;const O={};rest.forEach(x=>O[x]=G[x]);
      const ss=feas(sh,O,iso,25);if(!ss.length)return;const f=sh.fields.find(x=>x[0]===k),un=f[2];
      if(rank(sh,ss[0].u,O,iso)>=sh.dof){const vals=[...new Set(ss.map(o=>fmt(o.q[k])))];
        lines.push(`• ${f[1]} = ${fmt(G[k])} ${un} doesn't match: your other values already fix it, so it can only be ${vals.join(' or ')} ${un}.`);return;}
      const rg=range(sh,G,iso,k);if(!rg)return;
      lines.push(`• ${f[1]} = ${fmt(G[k])} ${un} can't work with your other values. Given the rest, `+(rg.max===Infinity?`${f[1]} must be at least ${fmt(rg.min)} ${un}.`:`${f[1]} can be at most ${fmt(rg.max)} ${un} (and at least ${fmt(rg.min)} ${un}).`));});
    return{err:`This ${sh.name.toLowerCase()} can't be drawn — the values you gave contradict each other (${names}).`+(lines.length?'\n'+lines.join('\n'):'\nNo single value is the culprit; remove one of them and try again.')};}
  const rk=rank(sh,sols[0].u,G,iso);
  if(rk<sh.dof){return{err:`Not enough information yet: a ${sh.name.toLowerCase()} needs ${sh.dof} independent measurements, you gave ${rk}. Add ${sh.dof-rk} more (e.g. another side, angle, the area or perimeter).`};}
  return{ok:true,sol:sols[0],n:sols.length};}
/* ── drawing ── */
function polyOf(type,p){
  if(type==='rectangle')return[[0,0],[p.w,0],[p.w,p.h],[0,p.h]];
  if(type==='square')return[[0,0],[p.s,0],[p.s,p.s],[0,p.s]];
  if(type==='parallelogram'){const t=acute(p.t);return[[0,0],[p.a,0],[p.a+p.b*Math.cos(t),p.b*Math.sin(t)],[p.b*Math.cos(t),p.b*Math.sin(t)]];}
  if(type==='rhombus'){const t=acute(p.t);return[[0,0],[p.s,0],[p.s+p.s*Math.cos(t),p.s*Math.sin(t)],[p.s*Math.cos(t),p.s*Math.sin(t)]];}
  const x0=p.h/Math.tan(p.al);return[[0,0],[p.a,0],[x0+p.b,p.h],[x0,p.h]];}
function svgOf(type,sol,o){
  const P=polyOf(type,sol.p),q=sol.q;let xs=P.map(v=>v[0]),ys=P.map(v=>v[1]);
  const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys),W=x1-x0,H=y1-y0;
  const k=300/Math.max(W,H),pad=70,tx=v=>pad+(v-x0)*k,ty=v=>pad+(y1-v)*k;
  const pts=P.map(v=>[tx(v[0]),ty(v[1])]);const cx=pts.reduce((s,v)=>s+v[0],0)/4,cy=pts.reduce((s,v)=>s+v[1],0)/4;
  const vw=W*k+pad*2,vh=H*k+pad*2+(o.perim?28:0);const col=o.line,tc=o.text;let s='';
  s+=`<polygon points="${pts.map(v=>v.join(',')).join(' ')}" fill="${o.noFill?'none':o.fill}" stroke="${col}" stroke-width="2.5" stroke-linejoin="round"/>`;
  const T=(x,y,t,sz,extra)=>`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="Arial,Helvetica,sans-serif" font-size="${sz||14}" fill="${tc}" text-anchor="middle" dominant-baseline="middle" ${extra||''}>${t}</text>`;
  const sideLab=[];const names=type==='trapezium'?[q.a,q.d,q.b,q.c]:type==='rectangle'?[q.w,q.h,q.w,q.h]:type==='square'?[q.s,q.s,q.s,q.s]:type==='parallelogram'?[q.a,q.b,q.a,q.b]:[q.s,q.s,q.s,q.s];
  for(let i=0;i<4;i++){const A=pts[i],B=pts[(i+1)%4];const mx=(A[0]+B[0])/2,my=(A[1]+B[1])/2;let nx=mx-cx,ny=my-cy;const nl=Math.hypot(nx,ny)||1;
    // outward normal of the edge
    let ex=B[0]-A[0],ey=B[1]-A[1];const el=Math.hypot(ex,ey)||1;let ox=ey/el,oy=-ex/el;if(ox*(mx-cx)+oy*(my-cy)<0){ox=-ox;oy=-oy;}
    if(o.sides)s+=T(mx+ox*20,my+oy*16,fmt(names[i])+' cm',14,'font-weight="600"');}
  if(o.angles){for(let i=0;i<4;i++){const V=pts[i],Pv=pts[(i+3)%4],N=pts[(i+1)%4];const a1=Math.atan2(Pv[1]-V[1],Pv[0]-V[0]),a2=Math.atan2(N[1]-V[1],N[0]-V[0]);
      let d=a2-a1;while(d>Math.PI)d-=2*Math.PI;while(d<-Math.PI)d+=2*Math.PI;const ang=Math.abs(d)/D;const r=Math.min(26,Math.hypot(P[0][0]-P[1][0],P[0][1]-P[1][1])*k*0.2+12);
      const right=Math.abs(ang-90)<0.01;
      if(right){const u1=[Math.cos(a1),Math.sin(a1)],u2=[Math.cos(a2),Math.sin(a2)],m=14;s+=`<polyline points="${V[0]+u1[0]*m},${V[1]+u1[1]*m} ${V[0]+(u1[0]+u2[0])*m},${V[1]+(u1[1]+u2[1])*m} ${V[0]+u2[0]*m},${V[1]+u2[1]*m}" fill="none" stroke="${col}" stroke-width="1.5"/>`;}
      else{const sx=V[0]+r*Math.cos(a1),sy=V[1]+r*Math.sin(a1),ex=V[0]+r*Math.cos(a2),ey=V[1]+r*Math.sin(a2);s+=`<path d="M${sx},${sy} A${r},${r} 0 0 ${d>0?1:0} ${ex},${ey}" fill="none" stroke="${col}" stroke-width="1.5"/>`;}
      const bm=a1+d/2,lr=right?30:r+20;s+=T(V[0]+lr*Math.cos(bm),V[1]+lr*Math.sin(bm),fmt(ang)+'°',12);}}
  if(o.diags){[[0,2],[1,3]].forEach((pr,i)=>{const A=pts[pr[0]],B=pts[pr[1]];s+=`<line x1="${A[0]}" y1="${A[1]}" x2="${B[0]}" y2="${B[1]}" stroke="${col}" stroke-width="1.3" stroke-dasharray="6 4"/>`;
      const dl=type==='rectangle'||type==='square'?q.d:type==='trapezium'?Math.hypot(P[pr[0]][0]-P[pr[1]][0],P[pr[0]][1]-P[pr[1]][1]):(i===0?(type==='rhombus'||type==='parallelogram'?(Math.hypot(P[0][0]-P[2][0],P[0][1]-P[2][1])):0):0);
      const len=Math.hypot(P[pr[0]][0]-P[pr[1]][0],P[pr[0]][1]-P[pr[1]][1]);const mx=(A[0]+B[0])/2,my=(A[1]+B[1])/2;s+=T(mx+(i?-1:1)*8,my+(i?14:-14),'d='+fmt(len),11,'font-style="italic"');});}
  if(o.height&&type!=='rectangle'&&type!=='square'){const top=type==='trapezium'?pts[3]:pts[3];const fx=top[0],fy=pts[0][1];s+=`<line x1="${fx}" y1="${top[1]}" x2="${fx}" y2="${fy}" stroke="${col}" stroke-width="1.3" stroke-dasharray="3 3"/>`+T(fx-4,(top[1]+fy)/2,'h='+fmt(q.h),11,'text-anchor="end" font-style="italic"').replace('text-anchor="middle"','');}
  if(o.area)s+=T(cx,cy,'A = '+fmt(q.A)+' cm²',14,'font-weight="700"');
  if(o.perim)s+=T(vw/2,vh-14,'Perimeter = '+fmt(q.P)+' cm',14,'font-weight="700"');
  return{svg:`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw.toFixed(0)} ${vh.toFixed(0)}" width="${vw.toFixed(0)}" height="${vh.toFixed(0)}">${s}</svg>`,w:vw,h:vh};}
/* ── UI ── */
let _t=null,_cur=null,_last=null;
function wireColors(){['geo_c_line','geo_c_fill','geo_c_text'].forEach(id=>{const el=document.getElementById(id);if(!el||el._w)return;el._w=1;el.addEventListener('input',()=>{const f=document.getElementById(id+'_btn');if(f)f.querySelector('.cc-swatch-fill').style.background=el.value;geoChanged();});});}
window.openGeometryModal=function(){
  _shapeTargetPage=S.currentContextPage?S.currentContextPage.querySelector('.page-content'):(document.querySelector('.page-content:focus')||document.querySelector('#editorArea .page-content'));
  const sel=window.getSelection();_shapeSavedRange=null;if(sel&&sel.rangeCount){const r=sel.getRangeAt(0);if(_shapeTargetPage&&_shapeTargetPage.contains(r.commonAncestorContainer))_shapeSavedRange=r.cloneRange();}
  wireColors();_cur=null;_last=null;SCFlow.go('geoMdl','choose');SCFlow.togglePreview('geoMdl',false);openMdl('geoMdl');};
window.openGeoShape=function(type){_cur=type;_last=null;const sh=SH[type];
  document.getElementById('geoFields').innerHTML=sh.fields.map(f=>`<label class="gm-f" style="margin-bottom:8px">${f[1]} (${f[2]})<input type="number" step="any" min="0" class="scf-input" id="geo_${f[0]}" data-k="${f[0]}" oninput="geoChanged()" inputmode="decimal"></label>`).join('');
  document.getElementById('geoNote').textContent=`${sh.name}: fill in any ${sh.dof} independent value${sh.dof>1?'s':''}. The rest is worked out.`+(type==='rectangle'||type==='square'?' All angles are 90°.':'');
  document.getElementById('geoIsoRow').style.display=sh.iso?'':'none';document.getElementById('geo_iso').checked=false;
  document.getElementById('geoHeightRow').style.display=(type==='rectangle'||type==='square')?'none':'';
  document.getElementById('geo_o_height').checked=false;
  document.getElementById('geoPrev').innerHTML='';document.getElementById('geoMsg').innerHTML='';document.getElementById('geoInsBtn').disabled=true;
  SCFlow.go('geoMdl','edit');SCFlow.togglePreview('geoMdl',false);run();};
window.geoReset=function(){document.querySelectorAll('#geoMdl input[data-k]').forEach(i=>{i.value='';i.placeholder='';});geoChanged();};
window.geoChanged=function(){clearTimeout(_t);_t=setTimeout(run,140);};
function opts(){const c=id=>{const e=document.getElementById(id);return e&&e.checked;};return{sides:c('geo_o_sides'),angles:c('geo_o_angles'),area:c('geo_o_area'),perim:c('geo_o_perim'),diags:c('geo_o_diags'),height:c('geo_o_height'),line:document.getElementById('geo_c_line').value,fill:document.getElementById('geo_c_fill').value,text:document.getElementById('geo_c_text').value,noFill:c('geo_c_nofill')};}
function run(){const type=_cur;if(!type)return;const sh=SH[type];const G={};
  document.querySelectorAll('#geoMdl input[data-k]').forEach(i=>{if(i.value!==''&&!isNaN(+i.value))G[i.dataset.k]=+i.value;});
  if(G.t!==undefined&&G.t>90&&G.t<180)G.t=180-G.t;
  const iso=!!(document.getElementById('geo_iso')&&document.getElementById('geo_iso').checked);
  const prev=document.getElementById('geoPrev'),msg=document.getElementById('geoMsg'),btn=document.getElementById('geoInsBtn');
  const r=solve(type,G,iso);_last=null;btn.disabled=true;
  if(!r.ok){const e=r.err.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/\n/g,'<br>');msg.innerHTML=`<p class="scf-ed-label${Object.keys(G).length||iso?' err':''}">${e}</p>`;prev.innerHTML='';
    document.querySelectorAll('#geoMdl input[data-k]').forEach(i=>{i.placeholder='';});return;}
  const d=svgOf(type,r.sol,opts());_last={svg:d.svg,w:d.w,h:d.h,type};prev.innerHTML=d.svg.replace('<svg ','<svg style="max-width:100%;height:auto;background:#fff;border-radius:10px" ');btn.disabled=false;
  const q=r.sol.q;document.querySelectorAll('#geoMdl input[data-k]').forEach(i=>{i.placeholder=i.value===''?fmt(q[i.dataset.k]):'';});
  msg.innerHTML=`<p class="scf-ed-label">Solved${r.n>1?` — ${r.n} different shapes fit these values; showing the first (add one more value to pin it down).`:'. Empty fields show the calculated values.'}</p>`;}
window.geoInsert=function(){if(!_last)return;const L=_last;closeMdl('geoMdl');
  const size=Math.max(80,Math.min(900,parseInt(document.getElementById('geo_size')?.value)||360));const SC=3,rw=Math.round(L.w*SC),rh=Math.round(L.h*SC);
  const url='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(L.svg);const im=new Image();
  im.onload=()=>{const cv=document.createElement('canvas');cv.width=rw;cv.height=rh;const x=cv.getContext('2d');x.clearRect(0,0,rw,rh);x.drawImage(im,0,0,rw,rh);
    const img=makeImg(cv.toDataURL('image/png'));img.alt=SH[L.type].name;img.dataset.geoShape=L.type;img.style.width=size+'px';img.style.height=Math.round(size*L.h/L.w)+'px';img.style.maxWidth='none';img.style.cursor='move';img.style.display='inline-block';img.style.verticalAlign='middle';
    requestAnimationFrame(()=>{const dest=_shapeTargetPage||document.querySelector('#editorArea .page-content');if(!dest)return;
      if(_shapeSavedRange){dest.focus();const s2=window.getSelection();s2.removeAllRanges();s2.addRange(_shapeSavedRange);const rg=s2.getRangeAt(0);rg.deleteContents();rg.insertNode(img);const af=document.createRange();af.setStartAfter(img);af.collapse(true);s2.removeAllRanges();s2.addRange(af);}
      else{dest.focus();dest.appendChild(img);}
      if(typeof showToast==='function')showToast(SH[L.type].name+' inserted','info');});};
  im.onerror=()=>{if(typeof showToast==='function')showToast('Could not insert drawing','error');};im.src=url;};
})();

/* ═══ HARD FORCE UPDATE (watermark test16092026 + font size 67) ═══ */
async function scForceUpdate(){
  if(!confirm('FORCE UPDATE: this deletes all cached editor files, fetches the live files from the official repo and reloads.\nUnsaved changes will be lost. Continue?'))return;
  const toast=m=>{try{showToast(m,'info');}catch(e){}};
  const LIVE='https://mahi902.github.io/Oryn/', bust='?fu='+Date.now();
  try{
    toast('Force update: fetching live files…');
    const files=['sceditor.html','sw.js','manifest.json','css/dwi/01-dwi-css.css','css/dwi/02-dwi-mindmap.css','css/dwi/03-dwi-graph.css','css/dwi/04-dwi-qrcode.css','css/dwi/05-dwi-esign.css','css/dwi/06-dwi-extra.css','css/dwi/07-dwi-videocam.css','css/dwi/08-dwi-audiotrack.css','css/base/09-main.css','css/features/10-collab-ui.css','css/features/11-format-icons.css','css/features/12-text-popup-desktop.css','css/features/13-fw-action-style-fix.css','css/features/14-fw-size-final-fix.css','css/features/15-mobile-sheets.css','css/features/16-page-navigator.css','css/features/17-photo-editor.css','css/features/18-hr-nav-menus-table.css','css/features/19-map.css','css/features/20-ask-chat.css','css/features/21-hr-insert-sheet.css','css/features/22-collab-permissions.css','css/features/23-manage-import-screens.css','css/features/24-json-api-screen.css','css/features/25-editor-widgets.css','css/features/26-editor-widgets-menu.css','css/features/27-admin.css','css/features/28-theme-panel-motion.css','css/features/29-unified-modals.css','css/features/30-split-modal.css','css/features/31-textbox-overlay.css','css/features/32-sc-um-style.css','css/features/33-scf-style.css','css/features/34-scf-table-style.css','css/features/35-scf-link-style.css','css/features/36-scf-latex-style.css','css/features/37-scf-iconshape-style.css','css/features/38-scf-banner-style.css','css/features/39-scf-banner-flow-style.css','css/features/40-scf-field-style.css','css/features/41-overlap-hitbox.css','css/features/42-storage-tray.css','css/features/43-storage-tray-2.css','css/features/44-hr-nav-menus-text.css','css/features/45-sc-dictate-style.css','css/features/46-sc-magic-style.css','css/features/47-sc-painter-style.css','css/features/48-echo-words.css','css/features/49-rhythm-bars.css','css/features/50-toolbar-dwi-icons.css','css/features/51-aud-card-style.css','css/features/52-sc-md-style.css','css/features/53-sc-ev-style.css','js/boot/01-dwi-icon-runtime.js','js/boot/02-early-theme.js','js/core/00-addon-runtime.js','js/core/01-state-spellcheck-prediction.js','js/core/02-recents-collab-landing.js','js/core/03-pagination-insert-menu.js','js/core/04-form-fields.js','js/core/05-snippets-formatting.js','js/core/06-list-styles-context-menu.js','js/core/07-image-modal.js','js/core/08-table-modal.js','js/core/09-certificates-pages.js','js/core/10-pdf-export-acroform.js','js/core/11-scd-compress-encrypt.js','js/core/12-lazy-pages-multiselect.js','js/core/13-table-designs-export.js','js/core/14-load-data-init-utils.js','js/features/02-context-menu-paste.js','js/features/03-grammar-harper.js','js/features/04-latex.js','js/features/05-harper-engine.js','js/features/06-grammar-autocheck.js','js/features/07-header-footer-assistive.js','js/features/08-quality-report.js','js/features/09-slides-inktrace-views.js','js/features/10-converter-ui.js','js/features/11-collab-sccollab.js','js/features/12-collab-permissions.js','js/features/13-margin-barrier.js','js/features/14-document-ids-hashes.js','js/features/15-json-api.js','js/features/16-companion-api.js','js/features/17-format-icons.js','js/features/18-mobile-sheets.js','js/features/19-page-navigator.js','js/features/20-editor-widgets.js','js/features/21-admin-google-login.js','js/features/22-accent-and-toggles.js','js/features/23-textbox-overlay.js','js/features/24-insert-modal-shell.js','js/features/25-overlap-hitbox.js','js/features/26-storage-tray.js','js/features/27-modular-sidebar.js','js/features/28-hr-helpers.js','js/features/29-insert-hold-nav.js','js/features/30-dictation.js','js/features/31-magic-typing.js','js/features/32-format-painter.js','js/features/33-sw-register.js','js/features/34-map.js','js/features/35-image-dblclick.js','js/features/36-add-page-button.js','js/features/37-universal-history.js','js/features/38-photo-editor.js','js/features/39-page-source.js','js/features/40-echo-words.js','js/features/41-rhythm-bars.js','js/features/42-extended-analysis-toggle.js','js/features/43-find-replace-regex.js','js/features/44-table-actions.js','js/features/45-case-cycle.js','js/features/46-transcription-tts.js','js/features/47-image-caption.js','js/features/48-image-coordinates.js','js/features/49-warp-to-last-edit.js','js/features/50-insert-video.js','js/features/51-insert-audio.js','js/features/52-markdown-renderer.js','js/features/53-elegant-variation.js','data/text/sceditortips.txt','data/text/textfonts.txt','data/json/ffonts.json','data/json/textstyles.json','data/json/pmarg.json','data/json/ctab.json','data/json/customlinks.json'];
    const got=await Promise.all(files.map(async f=>{try{const r=await fetch(LIVE+f+bust,{cache:'no-store'});return{f,ok:r.ok,r:r.ok?r:null};}catch(e){return{f,ok:false};}}));
    const main=got[0];if(!main.ok)throw new Error('Could not reach the live sceditor.html');
    const html=await main.r.text();const m=html.match(/name="sceditor-version"\s+content="(\d+)"/);
    toast('Live version: '+(m?m[1]:'?')+' (yours: '+SC_EDITOR_VERSION+'). Deleting old files…');
    if(navigator.serviceWorker){const regs=await navigator.serviceWorker.getRegistrations();await Promise.all(regs.map(r=>r.unregister()));}
    if(window.caches){const ks=await caches.keys();await Promise.all(ks.filter(k=>k!=='dwp-ai-runtime-v1').map(k=>caches.delete(k)));}
    try{sessionStorage.clear();}catch(e){}
    await Promise.all(files.map(f=>fetch(LIVE+f,{cache:'reload'}).catch(()=>{})));
    toast('Reloading with the live editor…');
    setTimeout(()=>{location.replace(location.pathname+'?v='+Date.now()+location.hash);},500);
  }catch(e){toast('Force update failed: '+e.message);}
}

/* ═══════════════════════════════════════════════════════
   REDIRECTION PREVIEW
═══════════════════════════════════════════════════════ */
const REDIR = { enabled: true };
const REDIR_BASE = 'https://mahi902.github.io/Oryn/misc/red.html';

/* Intercept all link clicks inside page content */
document.addEventListener('click', function(e) {
  const anchor = e.target.closest('a[href]');
  if (!anchor) return;
  const href = anchor.getAttribute('href') || '';
  if (!href || href.startsWith('javascript') || href === '#' || href.startsWith('#')) return;
  if (!anchor.closest('.page-content, .page-header-area, .page-footer-area')) return;
  e.preventDefault();
  e.stopPropagation();
  const dest = _normalizeUrl(href);
  if (anchor.dataset.noRedir === 'true') {
    window.open(dest, '_blank', 'noopener,noreferrer');
  } else if (REDIR.enabled) {
    window.open(REDIR_BASE + '#to=' + encodeURIComponent(dest), '_blank', 'noopener,noreferrer');
  } else {
    window.open(dest, '_blank', 'noopener,noreferrer');
  }
}, true);

/* ── Eye (viewing) fab: follows Slides / inkTrace, hides while they own the screen, returns when they close ── */
(function () {
  function owned() {
    const q = id => document.getElementById(id);
    const open = id => !!(q(id) && q(id).classList.contains('open'));
    const itf = q('inkTraceFab');
    return open('slidesOverlay') || open('inkTraceOverlay') || open('inkTraceGallery') ||
      !!(itf && itf.style.display && itf.style.display !== 'none');
  }
  function sync() {
    const fab = document.getElementById('viewingFab');
    const panel = document.getElementById('viewingPanel');
    const hide = owned();
    [fab, panel].forEach(el => {
      if (!el) return;
      if (hide) el.style.setProperty('display', 'none', 'important');
      else if (el.style.getPropertyPriority('display') === 'important') el.style.removeProperty('display');
    });
    if (hide && typeof VW !== 'undefined' && VW.panelOpen) { VW.panelOpen = false; }
    if (!hide && fab && document.body.classList.contains('viewing-mode') && !fab.style.display) fab.style.display = 'flex';
  }
  function init() {
    const mo = new MutationObserver(sync);
    ['slidesOverlay', 'inkTraceOverlay', 'inkTraceGallery'].forEach(id => {
      const el = document.getElementById(id);
      if (el) mo.observe(el, { attributes: true, attributeFilter: ['class'] });
    });
    const itf = document.getElementById('inkTraceFab');
    if (itf) mo.observe(itf, { attributes: true, attributeFilter: ['style'] });
    const vf = document.getElementById('viewingFab');
    if (vf) mo.observe(vf, { attributes: true, attributeFilter: ['style'] });
    sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
