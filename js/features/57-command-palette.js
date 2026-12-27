/* Command palette (Ctrl+K / Ctrl+Shift+P / top-bar button).
   Commands are read from the live UI on every open, so new tools and add-ons show up by themselves. */
(function () {
  var root = document.getElementById('cmdPalMdl'), input = document.getElementById('cmdPalInput'), listEl = document.getElementById('cmdPalList'), ready, shown = [], all = [], active = 0, savedRange = null, lastObj = null;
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

  /* ── availability: the palette must never offer what the UI itself hides or locks ── */
  /* containers that are only closed (not forbidden) */
  var CLOSED = '.modal,.aw-dropdown,.aw-inner,#insertDropdown,#winCtxMenu,.wcm-submenu,.ctx-popup,#tableCtxMenu,#sidebar,#viewingPanel';
  function limits() { return window.SCCtl && SCCtl.restrictions ? SCCtl.restrictions() : {}; }
  /* host restrictions and watermark mode hide things with "display:none !important" rules in <style> tags */
  function lockRules() {
    var out = [];
    [].forEach.call(document.querySelectorAll('style'), function (st) {
      var rules; try { rules = st.sheet.cssRules; } catch (e) { return; }
      [].forEach.call(rules || [], function (r) {
        if (r.style && r.style.getPropertyValue('display') === 'none' && r.style.getPropertyPriority('display') === 'important') out.push(r.selectorText);
      });
    });
    return out;
  }
  var rules = null;
  /* Forbidden, as opposed to merely closed: tabs and dropdowns stay searchable */
  function locked(e, allowDisabled) {
    if (!allowDisabled && e && e.closest('[disabled]')) return true;
    if (!e || e.closest('[hidden],[aria-disabled="true"],.disabled,.sc-page-restricted,[data-scctl-pglock]')) return true;
    if (e.style.display === 'none' && !e.closest('.modal')) return true;
    var section = e.closest('.sb-section');   // admin-only and session-only sidebar sections
    if (section && section.style.display === 'none') return true;
    return (rules || lockRules()).some(function (sel) { try { return !!e.closest(sel); } catch (x) { return false; } });
  }
  function fnOk(name) {
    if (window.SCCtl && SCCtl.isBlockedFn && SCCtl.isBlockedFn(name)) return false;
    if (window.SCHooks && SCHooks.gateOk && !SCHooks.gateOk(name)) return false;
    /* every way of getting a file out or in follows the top-bar button */
    if (/^(openExportModal|printDoc|doExport\w*|export[A-Z]\w*)$/.test(name)) return !locked($('exportBtn'));
    if (/^(openImportModal|import[A-Z]\w*)$/.test(name)) return !locked($('importBtn'));
    return true;
  }
  function codeOk(code) {
    return (String(code || '').match(/[\w$]+(?=\()/g) || []).every(fnOk);
  }
  function cmdOk(cmd) {
    var s = limits();
    if (s.freeze) return false;
    return !(window.SCCtl && SCCtl.isBlockedCmd && SCCtl.isBlockedCmd(cmd));
  }
  function canEdit() { var s = limits(); return !viewing() && !s.readOnly && !s.freeze && !s.f_typing; }
  /* a dialog is dropped when every button that opens it is locked */
  function dialogOk(id) {
    var opener = MODALS[id], name = opener.split('(')[0];
    if (!fnOk(name)) return false;
    var needle = name === 'openMdl' ? opener.slice(0, -1) : name + '(';
    var buttons = [].filter.call(document.querySelectorAll('[onclick*="' + needle + '"]'), function (b) { return !b.closest('#cmdPalMdl,#' + id); });
    return !buttons.length || buttons.some(function (b) { return !locked(b); });
  }

  /* ── direction engine: walk to a control, opening whatever is in the way, never pressing the control itself ── */
  var MODE = 'run', token = 0, hl = null;
  var api = { delay: 800 };

  /* checkboxes are represented by the switch or row the person actually sees */
  function proxy(e) {
    if (e.matches('input[type=checkbox]') || (e.matches('input[type=radio],input[type=file]') && !e.getClientRects().length))
      return e.closest('label,.toggle-switch,.sb-toggle-row') || e.parentElement;
    return e;
  }
  function visible(e) {
    var p = proxy(e), m = e.closest('.modal');
    if (m && (!m.classList.contains('open') || m.classList.contains('modal-closing'))) return false;
    var w = e.closest('#winCtxMenu,.wcm-submenu,.wcm-inline-panel');
    if (w && !w.classList.contains('open')) return false;
    return p.getClientRects().length > 0 && getComputedStyle(p).visibility !== 'hidden';
  }
  function openersOf(modal) {
    var code = MODALS[modal.id] || "openMdl('" + modal.id + "')", name = code.split('(')[0];
    var needle = name === 'openMdl' ? code.slice(0, -1) : name + '(';
    return { code: code, buttons: [].filter.call(document.querySelectorAll('[onclick*="' + needle + '"]'), function (b) {
      return !b.closest('#cmdPalMdl,#' + modal.id) && !locked(b);
    }) };
  }
  function popupObject(id) {
    var sel = { imgPopup: 'img', hrPopup: 'hr', formFieldPopup: '.fw-field', bannerPopup: '.sc-banner', tableCtxMenu: 'table' }[id];
    if (!sel) return null;
    if (lastObj && lastObj.isConnected && lastObj.matches(sel)) return lastObj;
    return document.querySelector('#editorArea .page-content ' + sel);
  }
  /* panels that have one known button of their own */
  var OPENERS = { expOptionsPanel: '[onclick="openExpOptions()"]', formatBlockDropdown: '#formatBlockBtn' };
  /* a tab, segment or chip that reveals a hidden part of a dialog: its data-* value or
     onclick argument names the pane (data-pane="url" is opened by data-src="url") */
  function tabFor(target) {
    var box = target.closest('.modal,#sidebar,#formatBlockDropdown'); if (!box) return null;
    var hiddenParts = [];
    for (var n = target; n && n !== box.parentElement; n = n.parentElement)
      if (getComputedStyle(n).display === 'none') hiddenParts.unshift(n);
    for (var i = 0; i < hiddenParts.length; i++) {
      var part = hiddenParts[i];
      if (OPENERS[part.id]) return document.querySelector(OPENERS[part.id]);
      var key = part.dataset.pane || part.dataset.p || part.dataset.fmt || part.dataset.tab || part.id;
      if (!key) continue;
      var found = [].filter.call(box.querySelectorAll('button,[onclick]'), function (b) {
        if (part.contains(b) || b === target || !visible(b)) return false;
        var arg = (b.getAttribute('onclick') || '').match(/\w*(?:tab|mode|type|src|source|pane|stage)\w*\(\s*'([\w-]+)'/i);
        return (arg && arg[1] === key) || Object.keys(b.dataset).some(function (k) { return k !== 'dwi' && b.dataset[k] === key; });
      })[0];
      if (found) return found;
    }
    return null;
  }
  /* the next thing to open on the way to target; null when there is nothing left we can open */
  function nextStep(t, popup, depth) {
    if (depth > 6) return null;
    function press(el) {
      if (!el) return null;
      if (!visible(el)) return nextStep(el, null, depth + 1);
      return { el: el, act: function () { el.click(); } };
    }
    var modal = t.closest('.modal');
    if (modal && (!modal.classList.contains('open') || modal.classList.contains('modal-closing'))) {
      var o = openersOf(modal), shownBtn = o.buttons.filter(visible)[0];
      if (shownBtn) return press(shownBtn);
      var via = o.buttons[0] && nextStep(o.buttons[0], null, depth + 1);
      return via || { act: function () { (0, eval)(o.code); } };
    }
    var sb = t.closest('#sidebar');
    if (sb) {
      if (sb.classList.contains('collapsed')) return { el: $('expandBtn'), act: function () { toggleSidebar(); } };
      var shut = null;
      for (var n = t.parentElement; n && n !== sb; n = n.parentElement)
        if (n.classList.contains('aw-dropdown') && !n.classList.contains('open')) shut = n;
      if (shut && shut.previousElementSibling) return press(shut.previousElementSibling);
    }
    var dd = t.closest('#insertDropdown');
    if (dd && !visible(t) && getComputedStyle(dd).display === 'none') return press($('insertDdBtn'));
    var menu = t.closest('#winCtxMenu,.wcm-submenu');
    if (menu && !visible(t)) {
      var main = $('winCtxMenu');
      if (!main.classList.contains('open')) return { act: function () { showWinMenu(Math.max(8, innerWidth / 2 - 130), 110); } };
      var sub = t.closest('.wcm-submenu');
      if (sub) {
        var host = main.querySelector('[onmouseenter*="' + sub.id + '\'"]');
        if (host) return { el: host, act: function () { showSubmenu(sub.id, host); } };
      }
      for (var q = t.parentElement; q; q = q.parentElement) {
        var item = q.id && main.querySelector('[onclick*="openInlinePanel(\'' + q.id + '\')"]');
        if (item && item !== t) return press(item);
      }
    }
    if (popup && !visible(t)) {
      var obj = popupObject(popup);
      return obj ? { el: obj, act: function () { obj.scrollIntoView({ block: 'center' }); obj.click(); } } : null;
    }
    if (!visible(t)) { var tab = tabFor(t); if (tab) return press(tab); }
    return null;
  }
  function stepsLeft(t, popup) {
    var n = 0, m = t.closest('.modal');
    if (m && !m.classList.contains('open')) {
      var b = openersOf(m).buttons[0]; n += b ? stepsLeft(b) : 1;
    }
    var sb = t.closest('#sidebar');
    if (sb) {
      if (sb.classList.contains('collapsed')) n++;
      for (var x = t.parentElement; x && x !== sb; x = x.parentElement) if (x.classList.contains('aw-dropdown') && !x.classList.contains('open')) n++;
    }
    if (t.closest('#insertDropdown') && !visible(t)) n++;
    if (t.closest('#winCtxMenu,.wcm-submenu') && !visible(t)) n += 2;
    if (popup && !visible(t)) n++;
    return n + 1;
  }

  function unmark() { if (hl) { hl.remove(); hl = null; } }
  function mark(node) {
    unmark();
    var box = hl = document.createElement('div'), until = Date.now() + 8000;
    box.className = 'cmdp-target'; box.setAttribute('data-undo-ignore', '');
    document.body.appendChild(box);
    (function follow() {
      if (box !== hl) return;
      if (Date.now() > until || !node.isConnected) return unmark();
      var r = node.getBoundingClientRect();
      box.style.display = r.width || r.height ? '' : 'none';
      box.style.left = r.left - 5 + 'px'; box.style.top = r.top - 5 + 'px';
      box.style.width = r.width + 10 + 'px'; box.style.height = r.height + 10 + 'px';
      requestAnimationFrame(follow);
    })();
  }
  function pause(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }

  /* resolves true when the target itself ends up on screen */
  async function guide(target, label, popup) {
    var mine = ++token, total = 0, done = 0, tried = [];
    unmark();
    while (done < 10) {
      if (mine !== token) return false;
      var step = target.isConnected ? nextStep(target, popup, 0) : null;
      var key = step && (step.el || step.act.toString());
      if (!step || tried.indexOf(key) >= 0) break;
      tried.push(key);
      total = Math.max(total, done + stepsLeft(target, popup), done + 2);
      toast('Step ' + (done + 1) + ' of ' + total + ' · ' + (total - done - 1) + ' left');
      if (step.el) { step.el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); mark(step.el); await pause(api.delay); }
      if (mine !== token) return false;
      try { step.act(); } catch (e) { console.error(e); break; }
      done++;
      await pause(api.delay * 0.6);
    }
    if (mine !== token) return false;
    var spot = target, arrived = target.isConnected && visible(target);
    if (!arrived) {
      while (spot && spot !== document.body && !visible(spot)) spot = spot.parentElement;
      if (!spot || spot === document.body) spot = popup ? $('insertDdBtn') : null;
    }
    if (spot) {
      var p = proxy(spot);
      p.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
      mark(p);
    }
    toast(arrived ? 'Here it is: ' + label + ' · 0 left'
      : popup && !popupObject(popup) ? 'Add one to the page first, then “' + label + '” appears'
      : 'Closest point to “' + label + '”. Choose or finish something here to show it', arrived ? 'success' : 'info');
    return arrived;
  }
  document.addEventListener('pointerdown', function () { token++; unmark(); }, true);

  /* turn one control into commands */
  function fromControl(e, group, opener, popup, add) {
    if (e.closest('#cmdPalMdl') || e.id === 'cmdPalBtn' || (e.id === 'themeBtn' && MODE === 'run') || locked(e, true) || !codeOk(e.getAttribute('onclick'))) return;
    /* the right-click menu has a fly-out copy (wide screens) and an inline copy (phones) */
    if (MODE === 'go' && e.closest(innerWidth > 768 ? '.wcm-inline-panel' : '.wcm-submenu')) return;
    var label = labelOf(e);
    if (!label || SKIP.test(label)) return;
    var type = (e.type || '').toLowerCase();
    var field = /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName);
    var pid = popup && popup !== 'textPopup' ? popup : null;
    var idle = !!e.closest('[disabled]');
    if (MODE === 'go' || idle) {
      add(group, label, iconOf(e, field ? 'edit' : 'signpost'), function () { guide(e, label, pid); }, idle ? 'Not ready' : '', parts(e).slice(1).join(' '));
      return;
    }
    function go(fn) {
      return function () {
        /* do it if the control can be reached, otherwise stop at the nearest point */
        if (opener) { (0, eval)(opener); setTimeout(function () { if (visible(e) || e.type === 'file') fn(); else guide(e, label, pid); }, 320); return; }
        if (popup) {
          var p = $(popup) || document.querySelector('.' + popup);
          var open = p && p.getClientRects().length && getComputedStyle(p).visibility !== 'hidden';
          if (!open && popup !== 'textPopup') {
            var obj = popupObject(popup);
            if (!obj) return guide(e, label, pid);
            obj.click(); setTimeout(fn, 300); return;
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
    rules = lockRules();
    var names = {};
    function add(group, label, icon, run, hint, more) {
      var k = (group + '|' + label).toLowerCase();
      /* toolbar and context menu mostly repeat other commands */
      if (seen[k] || (MODE === 'run' && (group === 'Toolbar' || group === 'Menu') && names[label.toLowerCase()])) return;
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
      if (cmdOk(cmd)) add(group, label, icon, function () { document.execCommand(cmd, false, val); });
    }
    function call(group, label, icon, code) {
      var name = code.split('(')[0];
      if (typeof window[name] === 'function' && fnOk(name)) add(group, label, icon, function () { (0, eval)(code); });
    }
    var edit = canEdit();
    if (MODE === 'go') {
      if (edit) {
        scan(document.querySelector('.toolbar'), 'Toolbar');
        scan($('insertDropdown'), 'Insert');
        scan($('winCtxMenu'), 'Menu');
        document.querySelectorAll('.wcm-submenu').forEach(function (m) { scan(m, 'Menu'); });
        Object.keys(MODALS).forEach(function (id) {
          var m = $(id); if (!m || !dialogOk(id)) return;
          var t = m.querySelector('.mtitle,h2,h3');
          scan(m, t ? textOf(t) : id.replace(/Mdl|Modal/, ''), MODALS[id]);
        });
        Object.keys(POPUPS).forEach(function (id) {
          if (id !== 'textPopup') scan($(id) || document.querySelector('.' + id), POPUPS[id], null, id);
        });
      }
      scan($('sidebar'), 'Sidebar');
      scan(document.querySelector('.top-bar'), 'Top bar');
      places(add);
      rules = null;
      if (limits().readOnly || limits().freeze) return out.filter(function (c) { return /^(Go to|Viewing|Word Count|Top bar)$/.test(c.group); });
      return out;
    }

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
      if (cmdOk('foreColor')) call('Format', 'Text color', 'format_color_text', "openColorChooser('textColor',document.getElementById('cmdPalBtn'))");
      if (cmdOk('hiliteColor')) call('Format', 'Highlight color', 'ink_highlighter', "openColorChooser('highlightColor',document.getElementById('cmdPalBtn'))");
      exec('Edit', 'Undo', 'undo', 'undo'); exec('Edit', 'Redo', 'redo', 'redo');
      exec('Edit', 'Cut', 'content_cut', 'cut'); exec('Edit', 'Select all', 'select_all', 'selectAll');
      if (cmdOk('paste')) add('Edit', 'Paste', 'content_paste', function () {
        navigator.clipboard.readText().then(function (t) { document.execCommand('insertText', false, t); })
          .catch(function () { toast('Paste blocked. Use Ctrl+V'); });
      });
      if (cmdOk('insertText')) add('Insert', 'Today’s date', 'calendar_today', function () {
        document.execCommand('insertText', false, new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }));
      });
      call('Insert', 'Table of Contents', 'format_list_numbered', 'insertTOC()');
      if (window.SCTextBox) add('Insert', 'Text box', 'text_fields', function () { SCTextBox.insert(); });
      if (!locked(document.querySelector('#editorArea .add-page-btn') || document.body)) call('Pages', 'Add new page', 'note_add', 'addNewPage()');
    }
    exec('Edit', 'Copy', 'content_copy', 'copy');
    call('Pages', 'All pages', 'grid_view', 'openPageNavigator()');
    call('Document', 'Recents', 'history', 'openRecentsScreen()');
    call('Document', 'Print', 'print', 'printDoc()');
    if (!locked($('themeBtn'))) add('View', 'Toggle dark mode', 'dark_mode', function () { $('themeBtn').click(); });
    if (fnOk('toggleSidebar')) add('View', 'Show / hide sidebar', 'left_panel_close', function () { toggleSidebar(); });
    if (!limits().noFullscreen) add('View', 'Fullscreen', 'fullscreen', function () {
      if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen();
    });

    if (edit) {
      scan(document.querySelector('.toolbar'), 'Toolbar');
      scan($('insertDropdown'), 'Insert');
      scan($('winCtxMenu'), 'Menu');
      Object.keys(MODALS).forEach(function (id) {
        var m = $(id); if (!m || !dialogOk(id)) return;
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

    places(add);
    shortcuts(add, edit);
    rules = null;
    /* read-only guests keep only what cannot change the document */
    if (limits().readOnly || limits().freeze) return out.filter(function (c) {
      return /^(Go to|View|Viewing|Word Count)$/.test(c.group) || /^(Copy|All pages|Recents|Print)$|^Export/i.test(c.label) || /^Export/.test(c.group);
    });
    return out;
  }

  /* ── shortcuts: one-step actions that have no button of their own ── */
  var SYMBOLS = [['—','Em dash'],['–','En dash'],['…','Ellipsis'],['•','Bullet'],['©','Copyright'],['®','Registered'],['™','Trademark'],
    ['°','Degree'],['±','Plus minus'],['×','Multiply'],['÷','Divide'],['≠','Not equal'],['≤','Less than or equal'],['≥','Greater than or equal'],
    ['≈','Approximately'],['→','Right arrow'],['←','Left arrow'],['↔','Two-way arrow'],['↑','Up arrow'],['↓','Down arrow'],
    ['✓','Check mark'],['✗','Cross mark'],['★','Star'],['৳','Taka'],['$','Dollar'],['€','Euro'],['£','Pound'],['¥','Yen'],
    ['½','One half'],['¼','One quarter'],['¾','Three quarters'],['π','Pi'],['∞','Infinity'],['√','Square root'],['§','Section']];

  function type(text) { document.execCommand('insertText', false, text); }
  function caretNode() {
    var s = window.getSelection(), n = s.rangeCount && s.anchorNode;
    var e = n && (n.nodeType === 1 ? n : n.parentElement);
    return e && e.closest('#editorArea .page-content') ? n : null;
  }
  /* the top-level block holding the caret */
  function block() {
    var n = caretNode();
    while (n && n.parentNode && !(n.parentNode.classList && n.parentNode.classList.contains('page-content'))) n = n.parentNode;
    if (!n || !n.parentNode || !n.parentNode.classList) { toast('Tap inside a paragraph first'); return null; }
    return n;
  }
  function selectNode(n) {
    var r = document.createRange(); r.selectNodeContents(n);
    var s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  /* rewrite the selected characters node by node, so formatting survives */
  function recase(fn) {
    var s = window.getSelection();
    if (!caretNode() || !s.rangeCount || s.isCollapsed) return toast('Select some text first');
    var r = s.getRangeAt(0), root = r.commonAncestorContainer, nodes = [], n;
    if (root.nodeType === 3) nodes = [root];
    else {
      var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while ((n = w.nextNode())) if (r.intersectsNode(n)) nodes.push(n);
    }
    var before = '';
    nodes.forEach(function (t) {
      var a = t === r.startContainer ? r.startOffset : 0, b = t === r.endContainer ? r.endOffset : t.data.length;
      var out = fn(t.data.slice(a, b), before);
      before += out;
      t.replaceData(a, b - a, out);
    });
  }
  function wrap(open, close) {
    var s = window.getSelection();
    if (!caretNode() || s.isCollapsed) return toast('Select some text first');
    /* add the marks at both ends, leaving the formatting between them alone */
    var r = s.getRangeAt(0), end = r.cloneRange(), start = r.cloneRange();
    end.collapse(false); end.insertNode(document.createTextNode(close));
    start.collapse(true); start.insertNode(document.createTextNode(open));
  }
  function jump(list, step) {
    var area = $('editorArea'), top = area.getBoundingClientRect().top + 40;
    var found = step > 0 ? list.filter(function (e) { return e.getBoundingClientRect().top > top + 5; })[0]
      : list.filter(function (e) { return e.getBoundingClientRect().top < top - 45; }).pop();
    if (found) found.scrollIntoView({ block: 'start', behavior: 'smooth' }); else toast('Nothing further that way');
  }
  function all$(sel) { return [].slice.call(document.querySelectorAll('#editorArea ' + sel)); }

  function shortcuts(add, edit) {
    function nav(label, icon, run) { add('Go to', label, icon, run); }
    nav('Top of document', 'arrow_upward', function () { $('editorArea').scrollTo({ top: 0, behavior: 'smooth' }); });
    nav('Bottom of document', 'arrow_downward', function () { var a = $('editorArea'); a.scrollTo({ top: a.scrollHeight, behavior: 'smooth' }); });
    nav('Next page', 'chevron_right', function () { jump(all$('.page'), 1); });
    nav('Previous page', 'chevron_left', function () { jump(all$('.page'), -1); });
    nav('Next heading', 'chevron_right', function () { jump(all$('.page-content :is(h1,h2,h3,h4,h5,h6)'), 1); });
    nav('Previous heading', 'chevron_left', function () { jump(all$('.page-content :is(h1,h2,h3,h4,h5,h6)'), -1); });
    if (!edit) return;

    if (cmdOk('insertText')) {
      SYMBOLS.forEach(function (x) { add('Symbols', x[1] + '  ' + x[0], 'text_fields', function () { type(x[0]); }); });
      [['Current time', function (d) { return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }],
       ['Short date', function (d) { return d.toLocaleDateString(); }],
       ['Date and time', function (d) { return d.toLocaleString(); }],
       ['Day of the week', function (d) { return d.toLocaleDateString(undefined, { weekday: 'long' }); }]
      ].forEach(function (x) { add('Insert', x[0], 'calendar_today', function () { type(x[1](new Date())); }); });

      [['UPPERCASE', function (t) { return t.toUpperCase(); }],
       ['lowercase', function (t) { return t.toLowerCase(); }],
       ['Title Case', function (t, before) {
         return t.toLowerCase().replace(/\S+/g, function (w, i) { return i === 0 && /\S$/.test(before) ? w : w.charAt(0).toUpperCase() + w.slice(1); });
       }],
       ['Sentence case', function (t, before) {
         return (before + t.toLowerCase()).replace(/(^\s*|[.!?]\s+)(\S)/g, function (m, a, c) { return a + c.toUpperCase(); }).slice(before.length);
       }]
      ].forEach(function (x) { add('Selection', 'Change to ' + x[0], 'title', function () { recase(x[1]); }); });
      add('Selection', 'Wrap in quotes', 'text_snippet', function () { wrap('“', '”'); });
      add('Selection', 'Wrap in parentheses', 'text_snippet', function () { wrap('(', ')'); });
      add('Selection', 'Wrap in square brackets', 'text_snippet', function () { wrap('[', ']'); });
    }

    add('Paragraph', 'Select paragraph', 'select_all', function () { var b = block(); if (b) selectNode(b); });
    add('Paragraph', 'Duplicate paragraph', 'content_copy', function () {
      var b = block(); if (!b) return;
      var c = b.cloneNode(true); if (c.removeAttribute) { c.removeAttribute('id'); c.removeAttribute('data-toc-id'); }
      b.after(c);
    });
    add('Paragraph', 'Move paragraph up', 'arrow_upward', function () {
      var b = block(); if (b && b.previousElementSibling) b.previousElementSibling.before(b); else if (b) toast('Already at the top of the page');
    });
    add('Paragraph', 'Move paragraph down', 'arrow_downward', function () {
      var b = block(); if (b && b.nextElementSibling) b.nextElementSibling.after(b); else if (b) toast('Already at the bottom of the page');
    });
    add('Paragraph', 'Delete paragraph', 'delete', function () { var b = block(); if (b) b.remove(); });
  }

  /* jump targets: pages and headings */
  function places(add) {
    document.querySelectorAll('#editorArea .page-content').forEach(function (pc, i) {
      if (pc.closest('.sc-page-restricted')) return;
      var page = pc.closest('.page');
      add('Go to', 'Page ' + (i + 1), 'article', function () { page.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      pc.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach(function (h, j) {
        var text = clean(h.textContent).slice(0, 60);
        if (text) add('Go to', text + ' (p. ' + (i + 1) + (j ? ', ' + (j + 1) : '') + ')', 'title', function () { h.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
      });
    });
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

  function isOpen() { return root.classList.contains('open') && !root.classList.contains('modal-closing'); }
  function close() { closeMdl('cmdPalMdl'); }
  function setMode(m) {
    MODE = m;
    root.querySelectorAll('.cmdp-mode').forEach(function (b) {
      var on = b.dataset.mode === m;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    });
    input.placeholder = m === 'go' ? 'Take me to…' : 'Search every tool and setting…';
    all = collect();
    render();
  }
  /* the chosen mode is kept across closing the palette and reloading the page */
  function savedMode() { try { return localStorage.getItem('sc_cmdp_mode') === 'go' ? 'go' : 'run'; } catch (e) { return MODE; } }
  function chooseMode(m) {
    try { localStorage.setItem('sc_cmdp_mode', m); } catch (e) {}
    setMode(m);
  }
  function restore() {
    if (!savedRange || !savedRange.startContainer.isConnected) return;
    var n = savedRange.startContainer, ed = (n.nodeType === 1 ? n : n.parentElement).closest('.page-content,[contenteditable="true"]');
    if (ed) ed.focus({ preventScroll: true });
    var s = window.getSelection(); s.removeAllRanges(); s.addRange(savedRange);
  }
  function run(c) {
    if (!c) return;
    close();
    /* permissions can change while the palette is open */
    if (!collect().some(function (x) { return x.group === c.group && x.label === c.label; })) return toast('That is not available right now', 'error');
    if (MODE === 'run') restore();
    remember(c);
    try { c.run(); } catch (e) { console.error(e); toast('That command is not available right now', 'error'); }
  }

  /* shell, theme, animation and mobile sheet behaviour all come from the editor's own .modal/.mbox */
  function build() {
    var css = el('style');
    css.textContent =
      '#cmdPalMdl .mbox{width:min(520px,90%);height:min(620px,85vh);display:flex;flex-direction:column;overflow:hidden}' +
      /* same pill as the Upload / URL / Web switch in Insert Image; its accent is only set inside .scf-box, so set it here too */
      '#cmdPalMdl{--cmdp-a:hsl(calc(var(--sc-h,210) - .2) calc(78.7% * var(--sc-s,1)) calc(46.1% + var(--sc-l,0%)))}' +
      'body.dark #cmdPalMdl{--cmdp-a:hsl(calc(var(--sc-h,210) - 3.3) calc(89% * var(--sc-s,1)) calc(67.8% + var(--sc-l,0%) * .4))}' +
      '.cmdp-bar{display:flex;align-items:stretch;gap:8px;flex:none;margin-bottom:8px}' +
      '#cmdPalInput{flex:1;min-width:0;width:auto;height:44px;box-sizing:border-box;margin:0;font-size:16px}' +
      '#cmdPalModeSeg{flex:none;height:44px;box-sizing:border-box;margin:0;overflow:hidden}' +
      '#cmdPalModeSeg .scf-seg-btn{flex:none;width:40px;min-width:0;padding:0}' +
      '#cmdPalModeSeg .scf-seg-btn.on{color:var(--cmdp-a)}' +
      '#cmdPalModeSeg .material-symbols-outlined{font-size:20px;color:inherit}' +
      '.cmdp-target{position:fixed;z-index:2147483000;pointer-events:none;border:3px solid #2196f3;border-radius:10px;box-shadow:0 0 0 4px rgba(33,150,243,.25)}' +
      '.cmdp-list{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain}' +
      '.cmdp-head{font-size:11px;font-weight:700;color:var(--ui-muted);text-transform:uppercase;letter-spacing:.05em;padding:10px 10px 4px}' +
      '.cmdp-row{display:flex;align-items:center;gap:10px;width:100%;border:0;background:transparent;color:var(--ui-text);font:inherit;font-size:14px;text-align:left;padding:9px 10px;border-radius:10px;cursor:pointer;content-visibility:auto;contain-intrinsic-size:40px}' +
      '.cmdp-row.on{background:var(--ui-chip)}.cmdp-row .material-symbols-outlined{font-size:19px;color:var(--ui-muted);flex:none}' +
      '.cmdp-label{flex:1;min-width:0}.cmdp-hint{font-size:11px;color:var(--ui-muted);white-space:nowrap}' +
      '.cmdp-flash{outline:3px solid #2196f3!important;outline-offset:2px;border-radius:8px}';
    document.head.appendChild(css);
    root.querySelectorAll('.cmdp-mode').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); chooseMode(b.dataset.mode); input.focus({ preventScroll: true }); });
    });
    input.addEventListener('input', render);
    input.addEventListener('keydown', function (e) {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); select(active + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); select(active - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); run(shown[active]); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); restore(); }
    });
    listEl.addEventListener('click', function (e) {
      e.stopPropagation();  // or the editor's outside-click handler closes what the command just opened
      var row = e.target.closest('.cmdp-row');
      if (row) run(shown[+row.dataset.i]);
    });
    root.addEventListener('click', function (e) { if (e.target === root) close(); });
  }

  function open() {
    if (limits().freeze) return;
    if (!ready) { build(); ready = true; }
    var s = window.getSelection();
    var n = s.rangeCount && s.anchorNode, e = n && (n.nodeType === 1 ? n : n.parentElement);
    if (e && e.closest('#editorArea')) savedRange = s.getRangeAt(0).cloneRange();
    token++; unmark();
    input.value = '';
    openMdl('cmdPalMdl');
    setMode(savedMode());
    input.focus({ preventScroll: true });
    setTimeout(function () { input.focus({ preventScroll: true }); }, 60);
  }
  api.open = open; api.close = close; api.commands = collect; api.setMode = function (m) { MODE = m; };
  window.SCPalette = api;

  document.addEventListener('keydown', function (e) {
    var k = (e.key || '').toLowerCase();
    if (!(e.ctrlKey || e.metaKey) || e.altKey || !((k === 'k' && !e.shiftKey) || (k === 'p' && e.shiftKey))) return;
    e.preventDefault(); e.stopPropagation();
    if (limits().noShortcuts || limits().noKeys) return;
    if (isOpen()) close(); else open();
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
