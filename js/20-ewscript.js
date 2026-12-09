
(function EditorWidgets(){
'use strict';
const LS_POS='sc_editor_widgets_v1', LS_SIZE='sc_ew_menu_size', LS_GOAL='sc_ew_goal', LS_NOTE='sc_ew_note';
const Z = 9050, HOLD = 300, SLOP = 7;
const $ = id => document.getElementById(id);
const mat = n => `<span class="material-symbols-outlined"${n === 'mic' || n === 'mic_off' ? ` data-dwi="${n}"` : ''}>${n}</span>`;
const toast = (m,t) => { try { showToast(m, t || 'info'); } catch(e) {} };
const call = (name, ...a) => { try { if (typeof window[name] === 'function') return window[name](...a); } catch(e) { console.warn('[widgets]', name, e); } };
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch(e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch(e) {} };

/* ── 0. Make the existing FABs immune to stacking-context traps ────── */
['pageIndicator','viewingFab','inkTraceFab'].forEach(id => {
  const el = $(id);
  if (el && el.parentNode !== document.body) document.body.appendChild(el);
});

/* ── 1. Shared live data ───────────────────────────────────────────── */
let stats = null, dirty = true, selText = '';
function computeStats() {
  const pcs = document.querySelectorAll('#editorArea .page-content');
  let t = ''; pcs.forEach(p => { t += p.textContent + ' '; });
  const words = (t.match(/\S+/g) || []).length;
  const charsSp = t.length - pcs.length;           // minus the joining spaces
  const chars = t.replace(/\s/g, '').length;
  const sentences = t.split(/[.!?]+/).filter(s => s.trim().length > 2).length;
  let paragraphs = 0;
  pcs.forEach(p => { paragraphs += [...p.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6')].filter(e => e.textContent.trim()).length; });
  if (!paragraphs && words) paragraphs = 1;
  return { words, chars, charsSp: Math.max(0, charsSp), sentences, paragraphs, pages: pcs.length || 1,
           read: words ? Math.max(1, Math.round(words / 200)) : 0 };
}
const n = v => (v || 0).toLocaleString();
const curPage = () => { const m = ($('pageIndicator') || {}).textContent; const p = (m || '1/1').split('/'); return { cur: +p[0] || 1, total: +p[1] || 1 }; };
const zoomNow = () => (typeof S !== 'undefined' && S && S.zoom) ? S.zoom : 100;
const isDark = () => document.body.classList.contains('dark');

/* ── 2. Widget building blocks ─────────────────────────────────────── */
const cmd = (icon, title, c, v) => ({ icon, title,
  run: () => document.execCommand(c, false, v),
  active: () => { try { return document.queryCommandState(c); } catch(e) { return false; } } });
const fn  = (icon, title, name, ...args) => ({ icon, title, run: () => call(name, ...args) });
const txt = (text, title, run, active) => ({ text, title, run, active });

function xform(f) {
  const s = window.getSelection();
  if (!s || s.isCollapsed || !s.toString()) return toast('Select some text first');
  document.execCommand('insertText', false, f(s.toString()));
}
const title = s => s.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
function scrollPages(top) {
  const w = $('editorAreaWrapper'); if (!w) return;
  w.scrollTo({ top: top ? 0 : w.scrollHeight, behavior: 'smooth' });
}
function gotoPage(i) {
  const pgs = document.querySelectorAll('#editorArea .page'); if (!pgs.length) return;
  const t = pgs[Math.max(0, Math.min(pgs.length - 1, i - 1))];
  t.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function fontStep(d) {
  const inp = $('fontSize'); if (!inp) return;
  call('saveFsRange');
  const v = Math.max(8, Math.min(144, (+inp.value || 12) + d));
  inp.value = v; call('applyFontSizeInstant', v);
}

/* Timer state lives outside the widget so it survives re-inserting */
const TM = { run: false, t0: 0, acc: 0 };
const tmMs = () => TM.acc + (TM.run ? Date.now() - TM.t0 : 0);
const tmFmt = () => { const s = Math.floor(tmMs() / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  const p = v => String(v).padStart(2, '0'); return (h ? h + ':' : '') + p(m) + ':' + p(x); };

/* Import mirrors the real #importBtn: disabled while the document has content (or while collaborating) */
const impDis = () => { const b = $('importBtn'); return !!(b && b.disabled); };
const impWhy = () => { const b = $('importBtn'); return (b && b.title) || 'Import is unavailable right now'; };
/* Single-click actions wait briefly so a double-click (size switch) never fires them */
function deferAct(btn, f) {
  const el = btn.closest('.ew'); if (!el) return f();
  clearTimeout(el._actT); el._actT = setTimeout(f, 230);
}

/* ── 3. Catalogue (40 widgets) ─────────────────────────────────────── */
/* type 'action' = one button · 'set' = row of buttons · 'stat' = live readout / mini tool */
const CAT = [
 /* Organize */
 { id:'collage',  group:'Organize',   label:'Collage',       icon:'dashboard_customize', type:'collage' },
 /* Counters */
 { id:'pages',    group:'Counters',   label:'Page Counter',  icon:'auto_stories', type:'set',
   items:[ { icon:'chevron_left', title:'Previous page', run:() => gotoPage(curPage().cur - 1) },
           { label:() => curPage().cur + '/' + curPage().total, title:'View all pages', run:() => call('openPageNavigator') },
           { icon:'chevron_right', title:'Next page', run:() => gotoPage(curPage().cur + 1) } ],
   badge:() => curPage().cur + '/' + curPage().total },
 { id:'words',    group:'Counters',   label:'Word Count',    icon:'notes', type:'stat',
   build:b => { b.innerHTML = `<div class="ew-stat">${mat('notes')}<b>0</b><small>words</small></div>`; const v = b.querySelector('b'), s = b.querySelector('small');
     return () => { v.textContent = n(stats.words); s.textContent = stats.words === 1 ? 'word' : 'words'; }; },
   badge:() => n(stats.words) },
 { id:'chars',    group:'Counters',   label:'Character Count', icon:'abc', type:'stat',
   build:b => { b.innerHTML = `<div class="ew-stat">${mat('abc')}<b>0</b><small>chars</small></div>`; const v = b.querySelector('b');
     return () => { v.textContent = n(stats.charsSp); }; },
   badge:() => n(stats.charsSp) },
 { id:'counts',   group:'Counters',   label:'Count Panel',   icon:'analytics', type:'stat',
   build:b => { const rows = [['Words','words'],['Characters','chars'],['Chars w/ spaces','charsSp'],['Sentences','sentences'],['Paragraphs','paragraphs'],['Pages','pages'],['Read time','read']];
     b.innerHTML = '<div class="ew-grid">' + rows.map(r => `<span>${r[0]}</span><b data-k="${r[1]}">0</b>`).join('') + '</div>';
     const els = [...b.querySelectorAll('b')];
     return () => els.forEach(e => { const k = e.dataset.k; e.textContent = k === 'read' ? '~' + stats.read + ' min' : n(stats[k]); }); },
   badge:() => n(stats.words) },
 { id:'readtime', group:'Counters',   label:'Reading Time',  icon:'timer', type:'stat',
   build:b => { b.innerHTML = `<div class="ew-stat">${mat('schedule')}<b>0</b><small>min read</small></div>`; const v = b.querySelector('b');
     return () => { v.textContent = '~' + stats.read; }; },
   badge:() => '~' + stats.read + 'm' },
 { id:'selcount', group:'Counters',   label:'Selection Count', icon:'select_all', type:'stat',
   build:b => { b.innerHTML = `<div class="ew-stat">${mat('select_all')}<b>0</b><small>selected · 0 chars</small></div>`; const v = b.querySelector('b'), s = b.querySelector('small');
     return () => { const w = (selText.match(/\S+/g) || []).length; v.textContent = w; s.textContent = (w === 1 ? 'word' : 'words') + ' · ' + selText.length + ' chars'; }; },
   badge:() => (selText.match(/\S+/g) || []).length || '' },
 { id:'goal',     group:'Counters',   label:'Word Goal',     icon:'flag', type:'stat',
   build:b => { b.innerHTML = `<div class="ew-goal">${mat('flag')}<div class="ew-bar"><i></i></div><b>0%</b><input type="number" min="1" title="Word goal" value="${+lsGet(LS_GOAL, 500) || 500}"></div>`;
     const bar = b.querySelector('i'), pc = b.querySelector('b'), inp = b.querySelector('input');
     inp.addEventListener('input', () => { lsSet(LS_GOAL, inp.value); refresh(); });
     return () => { const g = Math.max(1, +inp.value || 1), p = Math.min(100, Math.round(stats.words / g * 100)); bar.style.width = p + '%'; pc.textContent = p + '%'; }; },
   badge:() => Math.min(100, Math.round(stats.words / Math.max(1, +lsGet(LS_GOAL, 500)) * 100)) + '%' },
 { id:'scroll',   group:'Counters',   label:'Scroll Progress', icon:'height', type:'stat', live:true,
   build:b => { b.innerHTML = `<div class="ew-goal">${mat('height')}<div class="ew-bar" style="width:90px"><i></i></div><b>0%</b></div>`; const bar = b.querySelector('i'), pc = b.querySelector('b');
     return () => { const w = $('editorAreaWrapper'); if (!w) return; const m = w.scrollHeight - w.clientHeight; const p = m > 0 ? Math.round(w.scrollTop / m * 100) : 0; bar.style.width = p + '%'; pc.textContent = p + '%'; }; },
   badge:() => { const w = $('editorAreaWrapper'); if (!w) return ''; const m = w.scrollHeight - w.clientHeight; return (m > 0 ? Math.round(w.scrollTop / m * 100) : 0) + '%'; } },

 /* Formatting */
 { id:'textstyle',group:'Formatting', label:'Text Styling',  icon:'format_bold', type:'set',
   items:[ cmd('format_bold','Bold','bold'), cmd('format_italic','Italic','italic'), cmd('format_underlined','Underline','underline'), cmd('strikethrough_s','Strikethrough','strikeThrough') ] },
 { id:'align',    group:'Formatting', label:'Alignment',     icon:'format_align_left', type:'set',
   items:[ cmd('format_align_left','Align left','justifyLeft'), cmd('format_align_center','Center','justifyCenter'), cmd('format_align_right','Align right','justifyRight'), cmd('format_align_justify','Justify','justifyFull') ] },
 { id:'lists',    group:'Formatting', label:'Lists & Indent', icon:'format_list_bulleted', type:'set',
   items:[ cmd('format_list_bulleted','Bulleted list','insertUnorderedList'), cmd('format_list_numbered','Numbered list','insertOrderedList'),
           { icon:'format_indent_decrease', title:'Outdent', run:() => document.execCommand('outdent') },
           { icon:'format_indent_increase', title:'Indent', run:() => document.execCommand('indent') } ] },
 { id:'scripts',  group:'Formatting', label:'Sub / Superscript', icon:'superscript', type:'set',
   items:[ cmd('subscript','Subscript','subscript'), cmd('superscript','Superscript','superscript') ] },
 { id:'case',     group:'Formatting', label:'Change Case',   icon:'match_case', type:'set',
   items:[ txt('AA','UPPERCASE', () => xform(s => s.toUpperCase())), txt('aa','lowercase', () => xform(s => s.toLowerCase())), txt('Aa','Title Case', () => xform(title)) ] },
 { id:'headings', group:'Formatting', label:'Headings',      icon:'title', type:'set',
   items:[ txt('H1','Heading 1', () => document.execCommand('formatBlock', false, 'H1')), txt('H2','Heading 2', () => document.execCommand('formatBlock', false, 'H2')),
           txt('H3','Heading 3', () => document.execCommand('formatBlock', false, 'H3')), txt('¶','Normal paragraph', () => document.execCommand('formatBlock', false, 'P')) ] },
 { id:'fontsize', group:'Formatting', label:'Font Size',     icon:'format_size', type:'set',
   items:[ { icon:'remove', title:'Smaller', run:() => fontStep(-1) }, { label:() => ($('fontSize') || {}).value || '12', title:'Current size' }, { icon:'add', title:'Larger', run:() => fontStep(1) } ] },
 { id:'colors',   group:'Formatting', label:'Colors',        icon:'palette', type:'set',
   items:[ { icon:'format_color_text', title:'Text color', run:b => call('openColorChooser', 'textColor', b) },
           { icon:'ink_highlighter', title:'Highlight color', run:b => call('openColorChooser', 'highlightColor', b) } ] },
 { id:'clearfmt', group:'Formatting', label:'Clear Format',  icon:'format_clear', type:'action', run:() => call('clearFormatting') },
 { id:'fontbtn',  group:'Formatting', label:'Font',          icon:'text_fields', type:'action', run:() => call('openFontChooser', 'document') },
 { id:'fontname', group:'Formatting', label:'Current Font',  icon:'font_download', type:'stat',
   build:b => { b.innerHTML = `<button class="ew-pill" title="Change font">${mat('font_download')}<span>Default</span></button>`; const sp = b.querySelector('span:not(.material-symbols-outlined)');
     b.querySelector('button').onclick = () => deferAct(b.querySelector('button'), () => call('openFontChooser', 'document'));
     return () => { sp.textContent = (($('selectedFont') || {}).textContent || 'Default').slice(0, 22); }; },
   badge:() => '' , tap:() => call('openFontChooser', 'document') },

 /* Document */
 { id:'importbtn',group:'Document',   label:'Import',        icon:'upload_file', type:'action', run:() => call('openImportModal'), disabled:impDis },
 { id:'exportbtn',group:'Document',   label:'Export',        icon:'download', type:'action', run:() => call('openExportModal') },
 { id:'printbtn', group:'Document',   label:'Print',         icon:'print', type:'action', run:() => call('printDoc') },
 { id:'iobtn',    group:'Document',   label:'Import / Export', icon:'import_export', type:'set',
   items:[ { ...fn('upload_file','Import','openImportModal'), disabled:impDis }, fn('download','Export','openExportModal'), fn('print','Print','printDoc') ] },
 { id:'undoredo', group:'Document',   label:'Undo / Redo',   icon:'undo', type:'set',
   items:[ { icon:'undo', title:'Undo', run:() => document.execCommand('undo') }, { icon:'redo', title:'Redo', run:() => document.execCommand('redo') } ] },
 { id:'clipboard',group:'Document',   label:'Clipboard',     icon:'content_paste', type:'set',
   items:[ { icon:'content_cut', title:'Cut', run:() => document.execCommand('cut') }, { icon:'content_copy', title:'Copy', run:() => document.execCommand('copy') },
           { icon:'content_paste', title:'Paste', run:() => { if (navigator.clipboard && navigator.clipboard.readText) navigator.clipboard.readText().then(t => document.execCommand('insertText', false, t)).catch(() => toast('Paste blocked — use Ctrl+V')); else toast('Use Ctrl+V to paste'); } } ] },
 { id:'find',     group:'Document',   label:'Find & Replace', icon:'search', type:'set',
   items:[ fn('search','Find','openFindModal'), fn('find_replace','Find & replace','openFindReplaceModal') ] },
 { id:'pageset',  group:'Document',   label:'Page Tools',    icon:'note_add', type:'set',
   items:[ fn('note_add','Add new page','addNewPage'), fn('grid_view','View all pages','openPageNavigator') ] },
 { id:'insertquick',group:'Document', label:'Quick Insert',  icon:'add_circle', type:'set',
   items:[ fn('image','Image','openImageModal'), fn('videocam','Video','openVideoModal'), fn('audiotrack','Audio','openAudioModal'), fn('table','Table','openTableModal'), fn('link','Link','openLinkModal'), fn('horizontal_rule','Horizontal line','insertHR') ] },
 { id:'selectall',group:'Document',   label:'Select All',    icon:'select_all', type:'action', run:() => { const pc = document.querySelector('#editorArea .page-content'); if (pc) pc.focus(); document.execCommand('selectAll'); } },
 { id:'insertdate',group:'Document',  label:'Insert Date',   icon:'calendar_today', type:'action', run:() => document.execCommand('insertText', false, new Date().toLocaleDateString(undefined, { year:'numeric', month:'long', day:'numeric' })) },

 /* Display */
 { id:'theme',    group:'Display',    label:'Theme',         icon:'dark_mode', type:'action', run:() => { const b = $('themeBtn'); if (b) b.click(); }, iconNow:() => isDark() ? 'light_mode' : 'dark_mode' },
 { id:'zoom',     group:'Display',    label:'Zoom',          icon:'zoom_in', type:'set',
   items:[ { icon:'remove', title:'Zoom out', run:() => call('adjustZoom', -10) }, { label:() => zoomNow() + '%', title:'Reset zoom', run:() => call('resetZoom') }, { icon:'add', title:'Zoom in', run:() => call('adjustZoom', 10) } ],
   badge:() => zoomNow() + '%' },
 { id:'sidebar',  group:'Display',    label:'Sidebar',       icon:'left_panel_close', type:'action', run:() => call('toggleSidebar') },
 { id:'fullscreen',group:'Display',   label:'Fullscreen',    icon:'fullscreen', type:'action',
   run:() => { try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } catch(e) {} },
   iconNow:() => document.fullscreenElement ? 'fullscreen_exit' : 'fullscreen' },
 { id:'scrollnav',group:'Display',    label:'Top / Bottom',  icon:'swap_vert', type:'set',
   items:[ { icon:'vertical_align_top', title:'Scroll to top', run:() => scrollPages(true) }, { icon:'vertical_align_bottom', title:'Scroll to bottom', run:() => scrollPages(false) } ] },

 /* Tools */
 { id:'clock',    group:'Tools',      label:'Clock',         icon:'schedule', type:'stat', tick:true,
   build:b => { b.innerHTML = `<div class="ew-stat">${mat('schedule')}<b>--:--</b></div>`; const v = b.querySelector('b');
     return () => { v.textContent = new Date().toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' }); }; },
   badge:() => new Date().toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' }) },
 { id:'timer',    group:'Tools',      label:'Writing Timer', icon:'hourglass_top', type:'stat', tick:true,
   build:b => { b.innerHTML = `<div class="ew-stat">${mat('hourglass_top')}<b>00:00</b></div><button class="ew-b" title="Start / pause">${mat('play_arrow')}</button><button class="ew-b" title="Reset">${mat('restart_alt')}</button>`;
     const v = b.querySelector('b'), [go, rs] = b.querySelectorAll('button');
     go.onclick = () => { if (TM.run) { TM.acc += Date.now() - TM.t0; TM.run = false; } else { TM.t0 = Date.now(); TM.run = true; } refresh(); };
     rs.onclick = () => { TM.run = false; TM.acc = 0; refresh(); };
     return () => { v.textContent = tmFmt(); go.firstChild.textContent = TM.run ? 'pause' : 'play_arrow'; }; },
   badge:() => tmFmt() },
 { id:'notes',    group:'Tools',      label:'Scratch Note',  icon:'sticky_note_2', type:'stat',
   build:b => { const t = document.createElement('textarea'); t.className = 'ew-note'; t.placeholder = 'Scratch note…'; t.value = lsGet(LS_NOTE, '');
     t.addEventListener('input', () => lsSet(LS_NOTE, t.value));
     b.appendChild(t); return () => {}; },
   badge:() => '' },
 { id:'dictate', group:'Tools', label:'Dictate', icon:'mic', type:'action', run:() => { try { window.SCDictate.toggle(); } catch(e) {} } }
];
const BYID = Object.fromEntries(CAT.map(d => [d.id, d]));
/* Collages: up to 5 instances (collage, collage2 … collage5), each with its own look */
const MAXCOL = 5, COLIDS = ['collage', 'collage2', 'collage3', 'collage4', 'collage5'];
const isCol = id => COLIDS.includes(id);
const defOf = id => BYID[id] || (isCol(id) ? BYID.collage : null);
const defCfg = id => ({ label: COLIDS.indexOf(id) > 0 ? 'Collage ' + (COLIDS.indexOf(id) + 1) : 'Collage',
  icon: 'dashboard_customize', svg: null, bg: null, iconColor: null, textColor: null });
const fgFor = bg => { const m = /^#?([0-9a-f]{6})$/i.exec(bg || ''); if (!m) return ''; const v = parseInt(m[1], 16);
  return (0.299 * (v >> 16) + 0.587 * (v >> 8 & 255) + 0.114 * (v & 255)) > 150 ? '#1f2937' : '#ffffff'; };
const cfgColors = c => { const a = fgFor(c.bg); return { bg: c.bg || '', icon: c.iconColor || a, text: c.textColor || a }; };
function svgUrl(raw) {
  let t = String(raw || '').replace(/<script[\s\S]*?<\/script>/gi, '');
  if (!/xmlns=/.test(t)) t = t.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(t)));
}
function paintIcon(host, c, color) {
  host.innerHTML = '';
  const sp = document.createElement('span');
  if (c.svg) {
    const u = 'url("' + svgUrl(c.svg) + '")';
    sp.className = 'ew-mask'; sp.style.setProperty('-webkit-mask-image', u); sp.style.setProperty('mask-image', u);
    sp.style.background = color || 'var(--ui-muted)';
  } else {
    sp.className = 'material-symbols-outlined'; sp.textContent = c.icon || 'dashboard_customize';
    if (color) sp.style.color = color;
  }
  host.appendChild(sp);
}
const collages = () => Object.values(inst).filter(o => o.def.type === 'collage');
function createCollage(size) {
  const id = COLIDS.find(i => !inst[i]);
  if (!id) { toast('You can have up to ' + MAXCOL + ' collages', 'info'); return null; }
  return create(id, size || menuSize, null, defCfg(id));
}

/* ── 4. Instances ──────────────────────────────────────────────────── */
const inst = {};                     // id → { def, size, el, update }
let menuSize = lsGet(LS_SIZE, 'basic') === 'icon' ? 'icon' : 'basic';

function buildSet(def, body) {
  const bs = def.items.map(it => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'ew-b'; b.title = it.title || '';
    if (it.label) { b.classList.add('ew-lbl'); b.textContent = it.label(); }
    else if (it.text) b.textContent = it.text;
    else b.innerHTML = mat(it.icon);
    if (it.run) b.addEventListener('click', () => { if (!b.disabled) it.run(b); }); else b.style.cursor = 'default';
    body.appendChild(b); return { b, it };
  });
  return () => bs.forEach(({ b, it }) => {
    if (it.label) b.textContent = it.label();
    if (it.active) b.classList.toggle('on', !!it.active());
    if (it.disabled) { const d = !!it.disabled(); b.disabled = d; b.title = d ? impWhy() : (it.title || ''); }
  });
}
function buildAction(def, body) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'ew-pill'; b.title = def.label;
  b.innerHTML = mat(def.icon) + '<span>' + def.label + '</span>';
  b.addEventListener('click', () => deferAct(b, () => def.run(b)));
  body.appendChild(b);
  const ic = b.querySelector('.material-symbols-outlined');
  return () => {
    if (def.iconNow) ic.textContent = def.iconNow();
    if (def.disabled) { const d = !!def.disabled(); b.disabled = d; b.title = d ? impWhy() : def.label; }
  };
}

function create(id, size, pos, cfg) {
  const def = defOf(id); if (!def) return null;
  if (inst[id]) remove(id, true);                         // one of each: kill the old one
  size = size === 'icon' ? 'icon' : 'basic';
  if (!stats) stats = computeStats();
  const el = document.createElement('div');
  el.className = 'ew ew-' + size; el.dataset.ew = id; el.style.zIndex = Z;
  el.setAttribute('role', 'group'); el.setAttribute('aria-label', def.label);
  const body = document.createElement('div'); body.className = 'ew-body';
  const iconOnlyAction = size === 'icon' && def.type === 'action';
  let upd = () => {};
  if (!iconOnlyAction && def.type !== 'collage') upd = def.type === 'action' ? buildAction(def, body) : def.type === 'set' ? buildSet(def, body) : def.build(body);
  const o = { id, def, size, el, body, update: () => {}, parent: null, cfg: def.type === 'collage' ? Object.assign(defCfg(id), cfg || {}) : null };

  if (def.type === 'collage') {
    buildCollage(o);
  } else if (size === 'basic') {
    el.innerHTML = '';
    el.appendChild(body);
    o.update = () => { try { upd(); } catch(e) {} };
  } else {
    const fab = document.createElement('button'); fab.type = 'button'; fab.className = 'ew-fab'; fab.title = def.label;
    fab.innerHTML = mat(def.icon) + '<i class="ew-badge"></i>';
    const badge = fab.querySelector('.ew-badge');
    el.appendChild(fab);
    let pop = null;
    if (!iconOnlyAction) {
      pop = document.createElement('div'); pop.className = 'ew-pop up al-l';
      pop.appendChild(body);
      el.appendChild(pop);
    }
    fab.addEventListener('click', () => {
      if (def.type === 'action') return deferAct(fab, () => def.run(fab));
      if (def.tap) return def.tap();
      const open = !el.classList.contains('open');
      closePops(el); el.classList.toggle('open', open);
      if (open) { o.update(); placePop(el, pop); }
    });
    o.update = () => {
      try { upd(); } catch(e) {}
      let bv = ''; try { bv = def.badge ? String(def.badge() ?? '') : ''; } catch(e) {}
      if (def.type === 'action' && def.iconNow) fab.firstChild.textContent = def.iconNow();
      if (def.disabled) { const d = !!def.disabled(); fab.disabled = d; fab.title = d ? impWhy() : def.label; el.title = d ? impWhy() : ''; }
      badge.textContent = bv; badge.classList.toggle('show', !!bv);
    };
  }
  inst[id] = o;
  document.body.appendChild(el);
  el.addEventListener('mousedown', e => { if (!e.target.closest('textarea,input')) e.preventDefault(); });   // keep the text selection
  el.addEventListener('keydown', e => e.stopPropagation());
  attachDrag(o);
  el.addEventListener('dblclick', e => {                     // double-click = switch basic ⇄ icon
    if (o.docked || e.target.closest('.ew') !== el || e.target.closest('textarea,input,.ew-b')) return;
    if (def.type === 'collage' && e.target.closest('.ew-pop')) return;
    clearTimeout(el._actT); swapSize(id, o.size === 'basic' ? 'icon' : 'basic');
  });
  o.update();

  const p = pos ? clampPos(el, pos.x, pos.y) : defaultSlot(el);
  el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
  requestAnimationFrame(() => el.classList.add('ew-in'));
  save(); syncMenu();
  return o;
}

function releaseKids(c) {                                  // collage went away: its widgets go back on screen
  [...c.grid.children].forEach(el => {
    const kid = Object.values(inst).find(x => x.el === el); if (!kid) return;
    kid.inCollage = false; kid.parent = null; el.classList.remove('ew-child', 'open');
    document.body.appendChild(el);
    const p = defaultSlot(el); el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
  });
}
function absorb(id, before, c) {                           // put a floating widget inside a collage
  const o = inst[id];
  if (!c || !o || o.def.type === 'collage') return false;
  o.el.classList.remove('open', 'ew-drag', 'ew-hot'); o.el.classList.add('ew-child', 'ew-in');
  o.el.style.left = o.el.style.top = '';
  c.grid.insertBefore(o.el, before || null); o.inCollage = true; o.parent = c;
  c.update(); save(); return true;
}
function eject(o) {                                        // pull a widget back out of the collage
  const r = o.el.getBoundingClientRect(), c = o.parent;
  o.inCollage = false; o.parent = null; o.el.classList.remove('ew-child', 'open');
  document.body.appendChild(o.el);
  o.el.style.left = r.left + 'px'; o.el.style.top = r.top + 'px';
  if (c) { c.el.classList.remove('open'); c.update(); }
}
function remove(id, silent, keepKids) {
  const o = inst[id]; if (!o) return;
  delete inst[id];
  if (o.def.type === 'collage' && !keepKids) releaseKids(o);
  if (o.inCollage) { o.el.remove(); if (o.parent) o.parent.update(); }
  else { o.el.classList.remove('ew-in'); o.el.classList.add('ew-out'); setTimeout(() => { o.el.remove(); syncDock(); }, 180); }
  if (!silent) save();
  syncMenu();
}
function swapSize(id, size) {
  const o = inst[id]; if (!o) return;
  const r = o.el.getBoundingClientRect();
  if (o.inCollage) {
    const c = o.parent, idx = [...c.grid.children].indexOf(o.el);
    create(id, size, { x: 0, y: 0 });
    absorb(id, c.grid.children[idx] || null, c);
    return;
  }
  if (o.def.type === 'collage') {
    const kids = [...o.grid.children];
    remove(id, true, true);
    const n = create(id, size, { x: r.left, y: r.top }, o.cfg);
    kids.forEach(k => n.grid.appendChild(k)); n.update(); save();
    return;
  }
  create(id, size, { x: r.left, y: r.top });
}
/* ── Toolbar dock: expanded widgets can live at the end of the toolbar ── */
const toolbarEl = () => document.querySelector('.toolbar');
function getDock() {
  let d = $('ewDock'); if (d) return d;
  const tb = toolbarEl(); if (!tb) return null;
  d = document.createElement('div'); d.id = 'ewDock'; d.className = 'ew-dock'; tb.appendChild(d);
  try { new ResizeObserver(tbArrows).observe(d); } catch(e) {}
  return d;
}
function syncDock() { const d = $('ewDock'); if (d) d.classList.toggle('has', d.children.length > 0); tbArrows(); }
/* ── Toolbar scrolling: wheel, edge arrows, auto-scroll while dragging ── */
let tbL = null, tbR = null, tbAsT = 0, tbAsDir = 0;
function tbArrows() {
  const tb = toolbarEl(); if (!tb) return;
  if (!tbL) {
    const mk = (cls, ic, dir) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ew-tbarrow ' + cls; b.setAttribute('aria-label', dir < 0 ? 'Scroll toolbar left' : 'Scroll toolbar right'); b.innerHTML = mat(ic);
      b.addEventListener('mousedown', e => e.preventDefault());
      let hold = 0, raf = 0, did = false;
      const step = () => { tb.scrollLeft += dir * 13; raf = requestAnimationFrame(step); };
      const stop = () => { clearTimeout(hold); hold = 0; if (raf) { cancelAnimationFrame(raf); raf = 0; } };
      b.addEventListener('pointerdown', e => { if (e.button > 0) return; did = false; try { b.setPointerCapture(e.pointerId); } catch(err) {} hold = setTimeout(() => { did = true; step(); }, 220); });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => b.addEventListener(t, stop));
      b.addEventListener('click', () => { if (did) { did = false; return; } tb.scrollBy({ left: dir * Math.round(tb.clientWidth * .6), behavior: 'smooth' }); });
      document.body.appendChild(b); return b; };
    tbL = mk('l', 'chevron_left', -1); tbR = mk('r', 'chevron_right', 1);
    tb.addEventListener('scroll', tbArrows, { passive: true });
    tb.addEventListener('wheel', e => { if (tb.scrollWidth > tb.clientWidth + 2 && Math.abs(e.deltaY) > Math.abs(e.deltaX) && !e.target.closest('textarea')) { tb.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
    window.addEventListener('resize', tbArrows);
    try { new ResizeObserver(tbArrows).observe(tb); } catch(e) {}
    setInterval(tbArrows, 1500);
  }
  const hidden = tb.offsetParent === null || getComputedStyle(tb).display === 'none', r = tb.getBoundingClientRect();
  const canL = !hidden && tb.scrollLeft > 2, canR = !hidden && tb.scrollLeft + tb.clientWidth < tb.scrollWidth - 2;
  [[tbL, canL, r.left], [tbR, canR, r.right - 26]].forEach(([b, on, x]) => { b.style.display = on ? 'flex' : 'none'; if (on) { b.style.left = x + 'px'; b.style.top = r.top + 'px'; b.style.height = r.height + 'px'; } });
}
function tbAuto(dir) {
  tbAsDir = dir;
  if (dir && !tbAsT) tbAsT = setInterval(() => { const tb = toolbarEl(); if (tb) tb.scrollLeft += tbAsDir * 14; }, 16);
  else if (!dir && tbAsT) { clearInterval(tbAsT); tbAsT = 0; }
}
function dockHit(x, y) {
  const tb = toolbarEl(); if (!tb || tb.offsetParent === null) return false;
  const r = tb.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top - 4 && y <= r.bottom + 4;
}
function dockSlot(x) {                                      // where would a drop at x land inside the dock?
  const d = getDock(), tb = toolbarEl(); if (!d || !tb) return null;
  const kids = [...d.children]; let before = null, mx;
  for (const k of kids) { const r = k.getBoundingClientRect(); if (x < r.left + r.width / 2) { before = k; mx = r.left - 4; break; } }
  if (!before) {
    if (kids.length) mx = kids[kids.length - 1].getBoundingClientRect().right + 4;
    else { const prev = [...tb.children].filter(c => c !== d).pop(); mx = prev ? prev.getBoundingClientRect().right + 8 : tb.getBoundingClientRect().left + 12; }
  }
  const r = tb.getBoundingClientRect();
  return { before, x: mx, top: r.top + 6, h: Math.max(18, r.height - 12) };
}
function showMark(sl) {
  let m = $('ewDockMark');
  if (!sl) { if (m) m.style.display = 'none'; return; }
  if (!m) { m = document.createElement('div'); m.id = 'ewDockMark'; m.className = 'ew-dock-mark'; document.body.appendChild(m); }
  m.style.cssText = 'display:block;left:' + Math.round(sl.x) + 'px;top:' + Math.round(sl.top) + 'px;height:' + Math.round(sl.h) + 'px';
}
function dock(o, before) {                                  // put an expanded widget in the toolbar (at the end, or before another)
  if (!o || o.def.type === 'collage' || o.size !== 'basic') return false;
  const d = getDock(); if (!d) return false;
  if (o.inCollage) eject(o);
  o.el.classList.remove('open', 'ew-drag', 'ew-hot', 'ew-out'); o.el.classList.add('ew-docked', 'ew-in');
  o.el.style.left = o.el.style.top = ''; d.insertBefore(o.el, before && before.parentNode === d ? before : null); o.docked = true;
  syncDock(); save(); return true;
}
function undock(o) {                                        // back to floating, exactly where it was
  const r = o.el.getBoundingClientRect();
  o.docked = false; o.el.classList.remove('ew-docked'); document.body.appendChild(o.el);
  o.el.style.left = r.left + 'px'; o.el.style.top = r.top + 'px'; syncDock();
}
function closePops(except) {
  Object.values(inst).forEach(o => {
    if (o.el === except || (except && o.el.contains(except))) return;
    o.el.classList.remove('open');
  });
}
function buildCollage(o) {
  const { el, size } = o;
  const trig = document.createElement('button'); trig.type = 'button';
  const ic = document.createElement('span'); ic.className = 'ew-col-ic';
  let lbl = null, bd = null;
  if (size === 'basic') {
    el.innerHTML = '';
    trig.className = 'ew-pill'; lbl = document.createElement('span'); lbl.className = 'ew-col-lbl'; trig.append(ic, lbl);
  } else {
    trig.className = 'ew-fab'; bd = document.createElement('i'); bd.className = 'ew-badge'; trig.append(ic, bd);
  }
  el.appendChild(trig);
  const pop = document.createElement('div'); pop.className = 'ew-pop ew-collage-pop up al-l';
  const head = document.createElement('div'); head.className = 'ew-col-head';
  const title = document.createElement('span'); title.className = 'ew-col-title';
  const gear = document.createElement('button'); gear.type = 'button'; gear.className = 'ew-b ew-gear'; gear.title = 'Collage settings'; gear.innerHTML = mat('settings');
  gear.addEventListener('click', () => openColSettings(o));
  head.append(title, gear);
  const grid = document.createElement('div'); grid.className = 'ew-collage-grid';
  const hint = document.createElement('div'); hint.className = 'ew-collage-hint';
  hint.textContent = 'Drag widgets onto the collage to keep them here';
  pop.append(head, grid, hint); el.appendChild(pop);
  o.grid = grid; o.pop = pop;
  trig.addEventListener('click', () => {
    const open = !el.classList.contains('open');
    closePops(el); el.classList.toggle('open', open);
    if (open) { o.update(); placePop(el, pop); }
  });
  o.paint = () => {                                        // look: icon, colors, name
    const c = cfgColors(o.cfg);
    el.style.background = c.bg;
    paintIcon(ic, o.cfg, c.icon);
    title.textContent = o.cfg.label; trig.title = o.cfg.label; el.setAttribute('aria-label', o.cfg.label);
    if (lbl) lbl.style.color = c.text; else bd.style.color = o.cfg.textColor || '';
  };
  o.update = () => {                                       // live: count + hint
    const k = grid.children.length;
    hint.style.display = k ? 'none' : 'block';
    if (lbl) lbl.textContent = o.cfg.label + (k ? ' · ' + k : '');
    else { bd.textContent = k || ''; bd.classList.toggle('show', !!k); }
    if (el.classList.contains('open')) placePop(el, pop);
  };
  o.paint();
}

/* ── Collage settings modal ────────────────────────────────────────── */
let pickCb = null;
function resetIconMdl() {
  const m = $('iconMdl'); if (m) m.style.zIndex = '';
  const b = $('iconInsertBtn'); if (b) b.textContent = 'Insert';
  const t = document.querySelector('#iconMdl .mtitle'); if (t) t.textContent = 'Insert Icon';
}
const _openIcon = window.openIconModal;
window.openIconModal = function() { pickCb = null; resetIconMdl(); return _openIcon.apply(this, arguments); };
const _insertIcon = window.insertSelectedIcon;
window.insertSelectedIcon = function() {
  if (pickCb && typeof iconSelected !== 'undefined' && iconSelected) {
    let raw = iconSelected.raw; const cb = pickCb; pickCb = null; resetIconMdl();
    call('closeMdl', 'iconMdl'); cb(raw); return;
  }
  return _insertIcon.apply(this, arguments);
};
function pickIcon(cb) {                                    // reuse the app's icon chooser in "pick" mode
  if (typeof _openIcon !== 'function') return toast('Icon chooser unavailable', 'error');
  _openIcon(); pickCb = cb;
  $('iconMdl').style.zIndex = 9400; $('iconInsertBtn').textContent = 'Use icon';
  const t = document.querySelector('#iconMdl .mtitle'); if (t) t.textContent = 'Choose collage icon';
}
function closeColMdl() { const m = $('ewColMdl'); if (m) { if (m._esc) document.removeEventListener('keydown', m._esc, true); m.remove(); } }
function openColSettings(o) {
  closePops(null); closeColMdl();
  let w = Object.assign({}, o.cfg);
  const ROWS = [['bg', 'Collage color', '#1976d2'], ['iconColor', 'Icon color', '#ffffff'], ['textColor', 'Text color', '#ffffff']];
  const m = document.createElement('div'); m.id = 'ewColMdl'; m.className = 'ew-mdl';
  m.innerHTML = `<div class="ew-mbox" role="dialog" aria-label="Collage settings">
    <div class="ew-mhdr"><h3>Collage settings</h3><button type="button" class="ew-b" data-x title="Close">${mat('close')}</button></div>
    <div class="ew-prev"><div class="ew-chip"><span class="ew-col-ic" data-pi></span><span data-pl></span></div><div class="ew-chip ew-chip-round"><span class="ew-col-ic" data-pr></span></div></div>
    <label class="ew-f"><span>Name</span><input type="text" maxlength="24" data-name></label>
    <div class="ew-f"><span>Icon</span><div class="ew-crow"><span class="ew-icon-prev" data-ip></span><button type="button" class="ew-mbtn" data-pick>${mat('interests')}Choose icon…</button><button type="button" class="ew-link" data-ricon>Reset</button></div></div>
    ${ROWS.map(r => `<div class="ew-f"><span>${r[1]}</span><div class="ew-crow"><input type="color" data-k="${r[0]}"><span class="ew-cval" data-v="${r[0]}"></span><button type="button" class="ew-link" data-r="${r[0]}">Default</button></div></div>`).join('')}
    <div class="ew-mfoot"><button type="button" class="ew-link" data-all>Reset all</button><span style="flex:1"></span><button type="button" class="ew-mbtn" data-cancel>Cancel</button><button type="button" class="ew-mbtn ew-primary" data-save>Save</button></div>
  </div>`;
  document.body.appendChild(m);
  const q = s => m.querySelector(s), chip = q('.ew-chip');
  const paint = () => {
    const c = cfgColors(w), label = w.label || defCfg(o.id).label;
    chip.style.background = c.bg; q('[data-pl]').textContent = label; q('[data-pl]').style.color = c.text;
    paintIcon(q('[data-pi]'), w, c.icon);
    const rd = q('.ew-chip-round'); rd.style.background = c.bg; paintIcon(q('[data-pr]'), w, c.icon);
    paintIcon(q('[data-ip]'), w, '');
    ROWS.forEach(([k, , d]) => { q(`[data-k="${k}"]`).value = w[k] || d; q(`[data-v="${k}"]`).textContent = w[k] || 'Default'; });
  };
  q('[data-name]').value = w.label;
  q('[data-name]').addEventListener('input', e => { w.label = e.target.value.trim() || defCfg(o.id).label; paint(); });
  ROWS.forEach(([k]) => q(`[data-k="${k}"]`).addEventListener('input', e => { w[k] = e.target.value; paint(); }));
  m.addEventListener('click', e => {
    const t = e.target;
    if (t === m || t.closest('[data-x],[data-cancel]')) return closeColMdl();
    const r = t.closest('[data-r]'); if (r) { w[r.dataset.r] = null; paint(); return; }
    if (t.closest('[data-ricon]')) { w.svg = null; w.icon = 'dashboard_customize'; paint(); return; }
    if (t.closest('[data-all]')) { w = defCfg(o.id); q('[data-name]').value = w.label; paint(); return; }
    if (t.closest('[data-pick]')) { pickIcon(raw => { if (raw.length > 80000) return toast('That icon is too large', 'error'); w.svg = raw; paint(); }); return; }
    if (t.closest('[data-save]')) {
      if (!inst[o.id]) return closeColMdl();
      o.cfg = Object.assign({}, w, { label: (w.label || '').trim() || defCfg(o.id).label });
      o.paint(); o.update(); save(); closeColMdl();
    }
  });
  m._esc = e => { if (e.key === 'Escape' && !($('iconMdl') && $('iconMdl').classList.contains('open'))) { e.stopPropagation(); closeColMdl(); } };
  document.addEventListener('keydown', m._esc, true);
  paint(); q('[data-name]').focus();
}

/* ── 5. Positions ──────────────────────────────────────────────────── */
function clampPos(el, x, y) {
  const w = el.offsetWidth, h = el.offsetHeight;
  return { x: Math.round(Math.max(4, Math.min(window.innerWidth - w - 4, x))),
           y: Math.round(Math.max(4, Math.min(window.innerHeight - h - 4, y))) };
}
const hit = (a, b, m) => a.left < b.right + m && a.right > b.left - m && a.top < b.bottom + m && a.bottom > b.top - m;
function defaultSlot(el) {
  const w = el.offsetWidth, h = el.offsetHeight;
  const wrap = $('editorAreaWrapper'), top0 = Math.max(60, (wrap ? wrap.getBoundingClientRect().top : 100) + 12);
  const pi = $('pageIndicator');
  const taken = Object.values(inst).filter(o => o.el !== el && !o.inCollage && !o.docked).map(o => o.el.getBoundingClientRect());
  if (pi && pi.offsetParent !== null || pi && getComputedStyle(pi).position === 'fixed') taken.push(pi.getBoundingClientRect());
  const stepX = 200, stepY = 50, right0 = window.innerWidth - 16 - w;
  for (let col = 0; col < 8; col++) {
    const x = right0 - col * stepX; if (x < 8) break;
    for (let y = top0; y + h < window.innerHeight - 8; y += stepY) {
      const r = { left: x, top: y, right: x + w, bottom: y + h };
      if (!taken.some(t => hit(r, t, 6))) return { x, y };
    }
  }
  const k = Object.keys(inst).length;
  return clampPos(el, right0 - k * 14, top0 + k * 14);
}
function save() {
  const dk = $('ewDock') ? [...$('ewDock').children].map(c => c.dataset.ew) : [];
  const out = Object.values(inst).map(o => {
    if (o.docked) return { id: o.id, size: 'basic', dock: dk.indexOf(o.id) };
    if (o.inCollage) return { id: o.id, size: o.size, col: o.parent ? o.parent.id : true };
    const r = o.el.getBoundingClientRect();
    const e = { id: o.id, size: o.size, x: r.left / window.innerWidth, y: r.top / window.innerHeight };
    if (o.cfg) e.cfg = o.cfg;
    return e; });
  lsSet(LS_POS, JSON.stringify(out));
}
function restore() {
  let list = []; try { list = JSON.parse(lsGet(LS_POS, '[]')) || []; } catch(e) {}
  list.forEach(w => { if (defOf(w.id) && (w.col || typeof w.dock === 'number' || typeof w.x === 'number')) create(w.id, typeof w.dock === 'number' ? 'basic' : w.size, (w.col || typeof w.dock === 'number') ? { x: 0, y: 0 } : { x: w.x * window.innerWidth, y: w.y * window.innerHeight }, w.cfg); });
  list.filter(w => typeof w.dock === 'number' && inst[w.id]).sort((a, b) => a.dock - b.dock).forEach(w => dock(inst[w.id]));
  list.forEach(w => { if (w.col && inst[w.id] && !absorb(w.id, null, inst[w.col === true ? 'collage' : w.col])) { const e = inst[w.id].el, p = defaultSlot(e); e.style.left = p.x + 'px'; e.style.top = p.y + 'px'; } });
}

/* ── 6. Dragging (hold, or grab the grip) + discard bin ────────────── */
let binBtnHTML = null;
function binRect() {
  const b = $('insertDdBtn');
  if (b && b.offsetParent !== null) {
    const r = b.getBoundingClientRect();
    if (r.width && r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight) return { r, floating: false };
  }
  return { r: $('ewBin').getBoundingClientRect(), floating: true };
}
function binOn() {
  const b = $('insertDdBtn'), fl = binRect().floating;
  if (!fl && b) { if (binBtnHTML === null) binBtnHTML = b.innerHTML; b.innerHTML = `${mat('delete')}<span>Discard</span>`; b.classList.add('ew-bin-on'); }
  else $('ewBin').classList.add('show');
}
function binOff() {
  const b = $('insertDdBtn');
  if (b) { b.classList.remove('ew-bin-on', 'ew-bin-hot'); if (binBtnHTML !== null) { b.innerHTML = binBtnHTML; binBtnHTML = null; } }
  $('ewBin').classList.remove('show', 'hot');
}
function overBin(x, y) {
  const { r, floating } = binRect(), m = 14;
  const over = x >= r.left - m && x <= r.right + m && y >= r.top - m && y <= r.bottom + m;
  const b = $('insertDdBtn');
  if (floating) $('ewBin').classList.toggle('hot', over); else if (b) b.classList.toggle('ew-bin-hot', over);
  return over;
}
function attachDrag(o) {
  const el = o.el;
  let timer = 0, drag = null, pend = null, sx = 0, sy = 0, suppress = false;
  const start = pid => {
    timer = 0; pend = null;
    const r = el.getBoundingClientRect();
    if (o.inCollage) eject(o);
    if (o.docked) undock(o);
    drag = { dx: sx - r.left, dy: sy - r.top };
    suppress = true; el.classList.remove('open'); el.classList.add('ew-drag');
    try { el.setPointerCapture(pid); } catch(e) {}
    if (navigator.vibrate) { try { navigator.vibrate(15); } catch(e) {} }
    if (typeof closeInsertDropdown === 'function') closeInsertDropdown();
    binOn();
  };
  el.addEventListener('touchmove', e => { if (drag && e.cancelable) e.preventDefault(); }, { passive: false });   // docked widgets allow swipe-scroll; once a drag has started, don't scroll
  el.addEventListener('pointerdown', e => {
    if (e.button > 0 || e.target.closest('textarea,input') || e.target.closest('.ew') !== el) return;
    sx = e.clientX; sy = e.clientY;
    pend = { imm: !!e.target.closest('.ew-grip') };
    clearTimeout(timer);
    const pid = e.pointerId;
    timer = setTimeout(() => { if (pend) start(pid); }, HOLD);
  });
  el.addEventListener('pointermove', e => {
    if (!drag) {
      if (pend && Math.hypot(e.clientX - sx, e.clientY - sy) > SLOP) {
        if (pend.imm) start(e.pointerId); else { clearTimeout(timer); timer = 0; pend = null; }
      }
      return;
    }
    e.preventDefault();
    el.style.left = (e.clientX - drag.dx) + 'px'; el.style.top = (e.clientY - drag.dy) + 'px';
    const ob = overBin(e.clientX, e.clientY);
    el.classList.toggle('ew-hot', ob);
    const tbh = !ob && o.def.type !== 'collage' && dockHit(e.clientX, e.clientY), tbe = toolbarEl(); if (tbe) tbe.classList.toggle('ew-dock-hot', tbh);
    showMark(tbh ? dockSlot(e.clientX) : null);
    if (tbh && tbe) { const tr = tbe.getBoundingClientRect(); tbAuto(e.clientX < tr.left + 56 ? -1 : e.clientX > tr.right - 56 ? 1 : 0); } else tbAuto(0);
    const hc = colHit(e.clientX, e.clientY); collages().forEach(c => c.el.classList.toggle('ew-drop', c === hc));
  });
  const colHit = (x, y) => {
    if (o.def.type === 'collage') return null;
    const m = 8;
    for (const c of collages()) {
      const rs = [c.el.getBoundingClientRect()];
      if (c.el.classList.contains('open')) rs.push(c.pop.getBoundingClientRect());
      if (rs.some(r => x >= r.left - m && x <= r.right + m && y >= r.top - m && y <= r.bottom + m)) return c;
    }
    return null;
  };
  const finish = e => {
    clearTimeout(timer); timer = 0; pend = null;
    if (!drag) return;
    drag = null;
    try { el.releasePointerCapture(e.pointerId); } catch(err) {}
    const dropped = e.type !== 'pointercancel' && overBin(e.clientX, e.clientY);
    const intoCol = !dropped && e.type !== 'pointercancel' && colHit(e.clientX, e.clientY);
    const intoTb = !dropped && !intoCol && e.type !== 'pointercancel' && o.def.type !== 'collage' && dockHit(e.clientX, e.clientY);
    const slot = intoTb ? dockSlot(e.clientX) : null; showMark(null); tbAuto(0);
    collages().forEach(c => c.el.classList.remove('ew-drop'));
    const tbe = toolbarEl(); if (tbe) tbe.classList.remove('ew-dock-hot');
    el.classList.remove('ew-drag', 'ew-hot');
    binOff();
    if (dropped) { remove(o.id); toast(o.def.label + ' removed', 'info'); }
    else if (intoCol) absorb(o.id, null, intoCol);
    else if (intoTb) { let t = o; if (o.size === 'icon') { swapSize(o.id, 'basic'); t = inst[o.id]; } if (!dock(t, slot && slot.before)) { const p = clampPos(t.el, parseFloat(t.el.style.left) || 0, parseFloat(t.el.style.top) || 0); t.el.style.left = p.x + 'px'; t.el.style.top = p.y + 'px'; save(); } }
    else { const p = clampPos(el, parseFloat(el.style.left), parseFloat(el.style.top)); el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; save(); }
    setTimeout(() => { suppress = false; }, 350);
  };
  el.addEventListener('pointerup', finish);
  el.addEventListener('pointercancel', finish);
  el.addEventListener('contextmenu', e => { if (timer || drag) e.preventDefault(); });
  el.addEventListener('click', e => { if (suppress) { e.stopImmediatePropagation(); e.preventDefault(); suppress = false; } }, true);
}
document.addEventListener('pointerdown', e => { if (!e.target.closest('.ew')) closePops(null); });

/* ── 7. Refresh loop ───────────────────────────────────────────────── */
let qT = 0;
function refresh() {
  if (!Object.keys(inst).length) return;
  if (dirty || !stats) { stats = computeStats(); dirty = false; }
  try { selText = (window.getSelection() || '').toString(); } catch(e) { selText = ''; }
  Object.values(inst).forEach(o => o.update());
}
function queue(setDirty) { if (setDirty) dirty = true; clearTimeout(qT); qT = setTimeout(refresh, 140); }
document.addEventListener('input', () => queue(true), true);
document.addEventListener('selectionchange', () => queue(false));
document.addEventListener('fullscreenchange', () => queue(false));
document.addEventListener('click', () => queue(false), true);
const wrapEl = $('editorAreaWrapper'); if (wrapEl) wrapEl.addEventListener('scroll', () => queue(false), { passive: true });
setInterval(() => { if (Object.keys(inst).length) { dirty = true; refresh(); } }, 2000);       // catches imports / undo / programmatic edits
setInterval(() => { const t = Object.values(inst).filter(o => o.def.tick); if (t.length) t.forEach(o => o.update()); }, 1000);
window.addEventListener('resize', () => { Object.values(inst).forEach(o => { if (o.inCollage || o.docked) return; const r = o.el.getBoundingClientRect(); const p = clampPos(o.el, r.left, r.top); o.el.style.left = p.x + 'px'; o.el.style.top = p.y + 'px'; }); save(); });

/* ── 8. Insert → Editor menu ───────────────────────────────────────── */
function syncMenu() {
  document.querySelectorAll('#ewDdList .ew-menu-box').forEach(b => {
    if (b.dataset.id === 'collage') {
      const n = collages().length; b.classList.toggle('ew-placed', n > 0);
      const l = b.querySelector('.insert-box-label'); if (l) l.textContent = 'Collage (' + n + '/' + MAXCOL + ')';
    } else b.classList.toggle('ew-placed', !!inst[b.dataset.id]);
  });
}
function buildMenu() {
  const list = $('ewDdList'); if (!list || list.dataset.built) return;
  const back = list.querySelector('.forms-dd-back');
  const seg = document.createElement('div'); seg.className = 'ew-seg';
  seg.innerHTML = `<button type="button" data-s="basic">${mat('view_agenda')}Basic</button><button type="button" data-s="icon">${mat('radio_button_checked')}Icon</button>`;
  const setSeg = () => seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.s === menuSize));
  seg.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; menuSize = b.dataset.s; lsSet(LS_SIZE, menuSize); setSeg(); });
  setSeg(); list.appendChild(seg);
  const hint = document.createElement('div'); hint.className = 'ew-menu-hint';
  hint.textContent = 'Tap to place. Hold to move. Drop on the bin to remove. Double-click a widget to switch between basic and icon size. Drag an expanded widget onto the toolbar to dock it (icon widgets expand when docked); drag docked ones to reorder. Drop widgets onto a Collage to keep them together (up to 5 collages; use the gear inside one for its icon, colors and name). Inserting a widget again replaces it.';
  list.appendChild(hint);
  let g = '';
  CAT.filter(d => !d.hide).forEach(d => {
    if (d.group !== g) { g = d.group; const l = document.createElement('div'); l.className = 'ew-grp-lbl'; l.textContent = g; list.appendChild(l); }
    const b = document.createElement('button'); b.type = 'button'; b.className = 'insert-box ew-menu-box'; b.dataset.id = d.id; b.title = d.label;
    b.innerHTML = mat(d.icon) + `<span class="insert-box-label">${d.label}</span>`;
    b.addEventListener('click', () => { if (typeof closeInsertDropdown === 'function') closeInsertDropdown(); if (d.type === 'collage') createCollage(menuSize); else create(d.id, menuSize); });
    list.appendChild(b);
  });
  list.dataset.built = '1'; syncMenu();
}
window.openEditorWidgetsMenu = function() {
  buildMenu();
  const main = $('insertDdListMain'), forms = $('formsDdList'), ew = $('ewDdList');
  if (main) main.style.display = 'none'; if (forms) forms.style.display = 'none'; if (ew) { ew.style.display = 'grid'; ew.scrollTop = 0; }
};
const _closeForms = window.closeFormsMenu;
window.closeFormsMenu = function() {
  const ew = $('ewDdList'); if (ew) ew.style.display = 'none';
  if (typeof _closeForms === 'function') _closeForms();
};

tbArrows();
window.EditorWidgets = { create, createCollage, remove, catalog: CAT, instances: inst };
restore();
queue(true);
})();
