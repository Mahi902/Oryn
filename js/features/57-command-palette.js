/* Command palette (Ctrl+K / Ctrl+Shift+P / top-bar button).
   Commands are read from the live UI on every open, so new tools and add-ons show up by themselves. */
(function () {
  var root, input, listEl, shown = [], all = [], active = 0, savedRange = null, lastObj = null;
  var $ = function (id) { return document.getElementById(id); };
  var clean = function (s) { return String(s || '').replace(/\s+/g, ' ').trim(); };
  var toast = function (m, t) { if (typeof showToast === 'function') showToast(m, t || 'info'); };

  /* modals whose inner options are searchable, and how to open each */
  var MODALS = {
    exportMdl: 'openExportModal()', importMdl: 'openImportModal()', imageMdl: 'openImageModal()', videoMdl: 'openVideoModal()',
    audioMdl: 'openAudioModal()', tableMdl: 'openTableModal()', linkMdl: 'openLinkModal()', qrMdl: 'openQrModal()',
    graphMdl: 'openGraphModal()', geoMdl: 'openGeometryModal()', shapeMdl: 'openShapeModal()', iconMdl: 'openIconModal()',
    latexMdl: 'openLatexModal()', mapMdl: 'openMapModal()', bannerMdl: 'openBannerModal()', dateTimeMdl: 'openDateTimeModal()',
    headerMdl: 'openHeaderModal(false)', footerMdl: 'openFooterModal(false)', findReplaceMdl: 'openFindReplaceModal()',
    translateMdl: 'openTranslateModal()', sumMdl: "openSummarize('document')", askMdl: 'openAskDocument()', esignMdl: 'openESignModal()',
    pageNavMdl: 'openPageNavigator()', fontChooserModal: "openFontChooser('document')",
    mdMdl: "openMdl('mdMdl')", dictationMdl: "openMdl('dictationMdl')", magicMdl: "openMdl('magicMdl')",
    evMdl: "openMdl('evMdl')", ceOptionsMdl: "openMdl('ceOptionsMdl')", qrSettingsMdl: "openMdl('qrSettingsMdl')"
  };
  var POPUPS = { textPopup: 'Selected text', hrPopup: 'Selected line', imgPopup: 'Selected image', formFieldPopup: 'Selected field', bannerPopup: 'Selected banner', tableCtxMenu: 'Selected table' };
  var SKIP = /^(visible .*|hidden .*|opens (up|down)ward.*|drag to .*|close|cancel|done|back|ok|×|✕|−|\+|-|collapse( preview| popup)?|drag to move|next|apply|insert|add|go|search|send|copy|download|\d{1,2})$/i;

  function parts(e) {
    var c = e.cloneNode(true);
    c.querySelectorAll('.material-symbols-outlined,.dwi,svg,i,.hold-fill,input,select,textarea,option').forEach(function (n) { n.remove(); });
    var out = [], w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT), n;
    while ((n = w.nextNode())) if (clean(n.data)) out.push(clean(n.data));
    return out;
  }
  /* first text piece is the name; descriptions stay searchable but not shown in it */
  function textOf(e) { return parts(e)[0] || ''; }
  function labelOf(e) {
    var field = /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName), l = '';
    if (field) {
      var row = e.closest('.sb-toggle-row,.cpp-field,label,.form-row,.sb-row,.mfield,.field,.opt-row');
      if (row) l = textOf(row);
      if (!l && e.previousElementSibling) l = textOf(e.previousElementSibling);
      if (!l && e.parentElement.previousElementSibling) l = textOf(e.parentElement.previousElementSibling);
      l = l || e.title || e.getAttribute('aria-label') || e.placeholder || '';
    } else {
      l = textOf(e) || e.title || e.getAttribute('aria-label') || '';
      if (l.length > 60 && e.title) l = e.title;
    }
    if (!clean(l) && e.id) l = e.id.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
    l = clean(l);
    l = l.charAt(0).toUpperCase() + l.slice(1);
    return l.length > 70 ? l.slice(0, 70) + '…' : l;
  }
  function iconOf(e, fallback) {
    var i = e.querySelector && e.querySelector('.material-symbols-outlined');
    var n = i && clean(i.textContent);
    /* only names with a custom SVG; some cards use these spans for text badges such as PDF */
    return n && window.DWI && DWI.has(n) ? n : fallback;
  }
  function groupOf(e, base) {
    var s = e.closest('.sb-section,[class*="addon"]');
    if (s && e.closest('#sidebar')) {
      var h = s.querySelector('.aw-header-label,.sb-title,.sb-label,h3,h4');
      if (h) return clean(h.textContent);
    }
    return base;
  }
  function viewing() { var b = $('modeViewBtn'); return !!(b && b.classList.contains('active')); }

  function flash(e) {
    var t = e.matches('input,select,textarea') ? (e.closest('.sb-toggle-row,.cpp-field,label') || e) : e;
    t.scrollIntoView({ block: 'center', behavior: 'smooth' });
    t.classList.add('cmdp-flash');
    setTimeout(function () { t.classList.remove('cmdp-flash'); }, 1800);
  }
  function reveal(e) {
    var sb = e.closest('#sidebar');
    if (sb) {
      if (sb.classList.contains('collapsed') && typeof toggleSidebar === 'function') toggleSidebar();
      var boxes = [], n = e;
      while (n && n !== sb) { if (n.classList.contains('aw-dropdown')) boxes.unshift(n); n = n.parentElement; }
      boxes.forEach(function (d) { if (!d.classList.contains('open') && d.previousElementSibling) d.previousElementSibling.click(); });
    }
    setTimeout(function () { flash(e); try { e.focus({ preventScroll: true }); } catch (x) {} }, 280);
  }

  /* turn one control into commands */
  function fromControl(e, group, opener, popup, add) {
    if (e.closest('#cmdPal') || e.id === 'cmdPalBtn' || e.id === 'themeBtn' || e.disabled || e.style.display === 'none') return;
    var label = labelOf(e);
    if (!label || SKIP.test(label)) return;
    var type = (e.type || '').toLowerCase();
    var field = /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName);
    function go(fn) {
      return function () {
        if (opener) { (0, eval)(opener); setTimeout(fn, 250); return; }
        if (popup) {
          var p = $(popup) || document.querySelector('.' + popup);
          var open = p && p.getClientRects().length && getComputedStyle(p).visibility !== 'hidden';
          if (!open && popup !== 'textPopup') {
            if (!lastObj || !lastObj.isConnected) return toast('Tap the object first, then run this command');
            lastObj.click(); setTimeout(fn, 250); return;
          }
        }
        fn();
      };
    }
    if (e.tagName === 'SELECT') {
      if (e.options.length <= 60) [].forEach.call(e.options, function (o) {
        add(group, label + ': ' + clean(o.text), 'tune', go(function () {
          e.value = o.value;
          e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
          toast(label + ': ' + clean(o.text), 'success');
        }));
      });
      else add(group, label, 'tune', go(function () { reveal(e); }));
    } else if (type === 'checkbox') {
      add(group, label, e.checked ? 'toggle_on' : 'toggle_off', go(function () {
        e.click(); toast(label + (e.checked ? ' on' : ' off'), 'success');
      }), e.checked ? 'On' : 'Off');
    } else if (field && type !== 'button' && type !== 'radio') {
      if (type === 'hidden') return;
      add(group, label, 'edit', go(function () { reveal(e); if (type === 'file') e.click(); }), 'Setting');
    } else {
      add(group, label, iconOf(e, 'auto_awesome'), go(function () { e.click(); if (e.closest('#sidebar')) reveal(e); }), '', parts(e).slice(1).join(' '));
    }
  }

  function collect() {
    var out = [], seen = {};
    var names = {};
    function add(group, label, icon, run, hint, more) {
      var k = (group + '|' + label).toLowerCase();
      /* toolbar and context menu mostly repeat other commands */
      if (seen[k] || ((group === 'Toolbar' || group === 'Menu') && names[label.toLowerCase()])) return;
      seen[k] = 1; names[label.toLowerCase()] = 1;
      out.push({ group: group, label: label, icon: icon, run: run, hint: hint || '', more: (more || '').toLowerCase() });
    }
    function scan(box, group, opener, popup) {
      if (!box) return;
      box.querySelectorAll('button,[onclick],input,select,textarea,.wcm-sub-item').forEach(function (e) {
        fromControl(e, groupOf(e, group), opener, popup, add);
      });
    }
    function exec(group, label, icon, cmd, val) {
      add(group, label, icon, function () { document.execCommand(cmd, false, val); });
    }
    function call(group, label, icon, code) {
      var name = code.split('(')[0];
      if (typeof window[name] === 'function') add(group, label, icon, function () { (0, eval)(code); });
    }
    var edit = !viewing();

    if (edit) {
      [['Bold', 'format_bold', 'bold'], ['Italic', 'format_italic', 'italic'], ['Underline', 'format_underlined', 'underline'],
       ['Strikethrough', 'strikethrough_s', 'strikeThrough'], ['Subscript', 'subscript', 'subscript'], ['Superscript', 'superscript', 'superscript'],
       ['Align left', 'format_align_left', 'justifyLeft'], ['Align center', 'format_align_center', 'justifyCenter'],
       ['Align right', 'format_align_right', 'justifyRight'], ['Justify', 'format_align_justify', 'justifyFull'],
       ['Bulleted list', 'format_list_bulleted', 'insertUnorderedList'], ['Numbered list', 'format_list_numbered', 'insertOrderedList'],
       ['Indent', 'format_indent_increase', 'indent'], ['Outdent', 'format_indent_decrease', 'outdent']
      ].forEach(function (f) { exec('Format', f[0], f[1], f[2]); });
      [1, 2, 3, 4, 5, 6].forEach(function (n) { exec('Format', 'Heading ' + n, 'title', 'formatBlock', 'H' + n); });
      exec('Format', 'Normal paragraph', 'title', 'formatBlock', 'P');
      exec('Format', 'Quote block', 'text_snippet', 'formatBlock', 'BLOCKQUOTE');
      call('Format', 'Clear formatting', 'format_clear', 'clearFormatting()');
      call('Format', 'Text color', 'format_color_text', "openColorChooser('textColor',document.getElementById('cmdPalBtn'))");
      call('Format', 'Highlight color', 'ink_highlighter', "openColorChooser('highlightColor',document.getElementById('cmdPalBtn'))");
      exec('Edit', 'Undo', 'undo', 'undo'); exec('Edit', 'Redo', 'redo', 'redo');
      exec('Edit', 'Cut', 'content_cut', 'cut'); exec('Edit', 'Select all', 'select_all', 'selectAll');
      add('Edit', 'Paste', 'content_paste', function () {
        navigator.clipboard.readText().then(function (t) { document.execCommand('insertText', false, t); })
          .catch(function () { toast('Paste blocked. Use Ctrl+V'); });
      });
      add('Insert', 'Today’s date', 'calendar_today', function () {
        document.execCommand('insertText', false, new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }));
      });
      call('Insert', 'Table of Contents', 'format_list_numbered', 'insertTOC()');
      if (window.SCTextBox) add('Insert', 'Text box', 'text_fields', function () { SCTextBox.insert(); });
      call('Pages', 'Add new page', 'note_add', 'addNewPage()');
    }
    exec('Edit', 'Copy', 'content_copy', 'copy');
    call('Pages', 'All pages', 'grid_view', 'openPageNavigator()');
    call('Document', 'Recents', 'history', 'openRecentsScreen()');
    call('Document', 'Print', 'print', 'printDoc()');
    add('View', 'Toggle dark mode', 'dark_mode', function () { $('themeBtn').click(); });
    add('View', 'Show / hide sidebar', 'left_panel_close', function () { toggleSidebar(); });
    add('View', 'Fullscreen', 'fullscreen', function () {
      if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen();
    });

    if (edit) {
      scan(document.querySelector('.toolbar'), 'Toolbar');
      scan($('insertDropdown'), 'Insert');
      scan($('winCtxMenu'), 'Menu');
      Object.keys(MODALS).forEach(function (id) {
        var m = $(id); if (!m) return;
        var t = m.querySelector('.mtitle,h2,h3');
        var title = t ? textOf(t) : id.replace(/Mdl|Modal/, '');
        if ((0, eval)('typeof ' + MODALS[id].split('(')[0]) !== 'function') return;
        add('Open', title, iconOf(m, 'open_in_new'), function () { (0, eval)(MODALS[id]); });
        scan(m, title, MODALS[id]);
      });
      Object.keys(POPUPS).forEach(function (id) {
        if (id === 'textPopup' && !(savedRange && !savedRange.collapsed)) return;
        scan($(id) || document.querySelector('.' + id), POPUPS[id], null, id);
      });
    }
    scan($('sidebar'), 'Sidebar');
    scan(document.querySelector('.top-bar'), 'Document');

    document.querySelectorAll('#editorArea .page-content').forEach(function (pc, i) {
      var page = pc.closest('.page');
      add('Go to', 'Page ' + (i + 1), 'article', function () { page.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      pc.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach(function (h, j) {
        var text = clean(h.textContent).slice(0, 60);
        if (text) add('Go to', text + ' (p. ' + (i + 1) + (j ? ', ' + (j + 1) : '') + ')', 'title', function () { h.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
      });
    });
    return out;
  }

  /* every typed word must match; word starts rank above scattered letters */
  function score(c, words) {
    var label = c.label.toLowerCase(), hay = label + ' ' + c.group.toLowerCase() + ' ' + c.more, total = 0;
    for (var i = 0; i < words.length; i++) {
      var w = words[i], at = label.indexOf(w);
      if (at === 0) total += 100;
      else if (at > 0) total += label[at - 1] === ' ' ? 70 : 40;
      else if (hay.indexOf(w) >= 0) total += 20;
      else {
        var initials = label.split(/[^a-z0-9]+/).map(function (x) { return x[0] || ''; }).join('');
        if (w.length > 1 && initials.indexOf(w) >= 0) total += 15; else return 0;
      }
    }
    return total - label.length / 100;
  }

  function recents() { try { return JSON.parse(localStorage.getItem('sc_cmdp_recent')) || []; } catch (e) { return []; } }
  function remember(c) {
    try {
      var k = c.group + '|' + c.label;
      localStorage.setItem('sc_cmdp_recent', JSON.stringify([k].concat(recents().filter(function (x) { return x !== k; })).slice(0, 6)));
    } catch (e) {}
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function render() {
    var words = input.value.toLowerCase().split(/\s+/).filter(Boolean), head = '';
    if (words.length) {
      shown = all.map(function (c) { return [score(c, words), c]; }).filter(function (x) { return x[0]; })
        .sort(function (a, b) { return b[0] - a[0]; }).map(function (x) { return x[1]; });
    } else {
      var rec = recents().map(function (k) { return all.filter(function (c) { return c.group + '|' + c.label === k; })[0]; }).filter(Boolean);
      var groups = [];
      all.forEach(function (c) { if (groups.indexOf(c.group) < 0) groups.push(c.group); });
      shown = rec.map(function (c) { return Object.assign({}, c, { section: 'Recent' }); })
        .concat(all.slice().sort(function (a, b) { return groups.indexOf(a.group) - groups.indexOf(b.group); }));
    }
    var frag = document.createDocumentFragment();
    shown.forEach(function (c, i) {
      var sec = words.length ? '' : (c.section || c.group);
      if (sec && sec !== head) { head = sec; frag.appendChild(el('div', 'cmdp-head', sec)); }
      var b = el('button', 'cmdp-row');
      b.type = 'button'; b.dataset.i = i; b.setAttribute('role', 'option');
      b.appendChild(el('span', 'material-symbols-outlined', c.icon));
      b.appendChild(el('span', 'cmdp-label', c.label));
      b.appendChild(el('span', 'cmdp-hint', c.hint || (words.length ? c.group : '')));
      frag.appendChild(b);
    });
    if (!shown.length) frag.appendChild(el('div', 'cmdp-head', 'No matching command'));
    listEl.textContent = '';
    listEl.appendChild(frag);
    listEl.scrollTop = 0;
    select(0);
  }
  function select(i) {
    var rows = listEl.querySelectorAll('.cmdp-row');
    if (!rows.length) return;
    if (rows[active]) rows[active].classList.remove('on');
    active = (i + rows.length) % rows.length;
    rows[active].classList.add('on');
    rows[active].scrollIntoView({ block: 'nearest' });
  }

  function close() { if (root) root.hidden = true; }
  function restore() {
    if (!savedRange || !savedRange.startContainer.isConnected) return;
    var n = savedRange.startContainer, ed = (n.nodeType === 1 ? n : n.parentElement).closest('.page-content,[contenteditable="true"]');
    if (ed) ed.focus({ preventScroll: true });
    var s = window.getSelection(); s.removeAllRanges(); s.addRange(savedRange);
  }
  function run(c) {
    if (!c) return;
    close(); restore(); remember(c);
    try { c.run(); } catch (e) { console.error(e); toast('That command is not available right now', 'error'); }
  }

  function build() {
    var css = el('style');
    css.textContent =
      '#cmdPal{position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,.45);display:flex;justify-content:center;align-items:flex-start;padding:max(10px,8vh) 10px 10px}' +
      '#cmdPal[hidden]{display:none}' +
      '.cmdp-box{--bg:#fff;--fg:#1f2937;--mut:#6b7280;--on:#e8f2fd;--line:#e5e7eb;width:min(560px,100%);max-height:min(620px,100%);display:flex;flex-direction:column;background:var(--bg);color:var(--fg);border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.3);overflow:hidden}' +
      'body.dark .cmdp-box,html.dark .cmdp-box,[data-theme="dark"] .cmdp-box{--bg:#1c1f24;--fg:#e8eaed;--mut:#9aa0a6;--on:#2b3440;--line:#30343b}' +
      '.cmdp-box input{border:0;border-bottom:1px solid var(--line);outline:0;background:transparent;color:var(--fg);font:16px inherit;padding:15px 16px}' +
      '.cmdp-list{overflow:auto;padding:6px;overscroll-behavior:contain}' +
      '.cmdp-head{font-size:11px;font-weight:700;color:var(--mut);text-transform:uppercase;letter-spacing:.05em;padding:10px 10px 4px}' +
      '.cmdp-row{display:flex;align-items:center;gap:10px;width:100%;border:0;background:transparent;color:var(--fg);font:14px inherit;text-align:left;padding:9px 10px;border-radius:10px;cursor:pointer;content-visibility:auto;contain-intrinsic-size:40px}' +
      '.cmdp-row.on{background:var(--on)}.cmdp-row .material-symbols-outlined{font-size:19px;color:var(--mut);flex:none}' +
      '.cmdp-label{flex:1;min-width:0}.cmdp-hint{font-size:11px;color:var(--mut);white-space:nowrap}' +
      '.cmdp-flash{outline:3px solid #2196f3!important;outline-offset:2px;border-radius:8px}';
    document.head.appendChild(css);
    root = el('div'); root.id = 'cmdPal'; root.hidden = true; root.setAttribute('data-undo-ignore', '');
    var box = el('div', 'cmdp-box'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Command palette');
    input = el('input'); input.placeholder = 'Search every tool and setting…'; input.autocomplete = 'off'; input.spellcheck = false;
    listEl = el('div', 'cmdp-list'); listEl.setAttribute('role', 'listbox');
    box.appendChild(input); box.appendChild(listEl); root.appendChild(box); document.body.appendChild(root);
    input.addEventListener('input', render);
    input.addEventListener('keydown', function (e) {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); select(active + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); select(active - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); run(shown[active]); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); restore(); }
    });
    /* keep clicks away from the editor's own outside-click handlers */
    ['pointerdown', 'mousedown', 'touchstart', 'click', 'contextmenu'].forEach(function (t) {
      root.addEventListener(t, function (e) {
        e.stopPropagation();
        if (t !== 'click') return;
        var row = e.target.closest('.cmdp-row');
        if (row) run(shown[+row.dataset.i]); else if (e.target === root) close();
      });
    });
  }

  function open() {
    if (!root) build();
    var s = window.getSelection();
    var n = s.rangeCount && s.anchorNode, e = n && (n.nodeType === 1 ? n : n.parentElement);
    if (e && e.closest('#editorArea')) savedRange = s.getRangeAt(0).cloneRange();
    all = collect();
    input.value = '';
    root.hidden = false;
    render();
    input.focus();
  }
  window.SCPalette = { open: open, close: close, commands: collect };

  document.addEventListener('keydown', function (e) {
    var k = (e.key || '').toLowerCase();
    if (!(e.ctrlKey || e.metaKey) || e.altKey || !((k === 'k' && !e.shiftKey) || (k === 'p' && e.shiftKey))) return;
    e.preventDefault(); e.stopPropagation();
    if (root && !root.hidden) close(); else open();
  }, true);

  document.addEventListener('pointerdown', function (e) {
    var o = e.target.closest && e.target.closest('#editorArea img,#editorArea hr,#editorArea table,#editorArea .fw-field,#editorArea .sc-banner');
    if (o) lastObj = o;
  }, true);
  document.addEventListener('selectionchange', function () {
    var s = window.getSelection(), n = s.rangeCount && s.anchorNode, e = n && (n.nodeType === 1 ? n : n.parentElement);
    if (e && e.closest('#editorArea')) savedRange = s.getRangeAt(0).cloneRange();
  });

  var bar = document.querySelector('.top-bar'), theme = $('themeBtn');
  if (bar && theme) {
    var b = el('button', 'icon-btn'); b.id = 'cmdPalBtn'; b.type = 'button'; b.title = 'Command palette (Ctrl+K)';
    b.appendChild(el('span', 'material-symbols-outlined', 'search'));
    b.addEventListener('mousedown', function (e) { e.preventDefault(); });
    b.addEventListener('click', function (e) { e.stopPropagation(); open(); });
    bar.insertBefore(b, theme);
  }
})();
