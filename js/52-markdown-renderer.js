
/* ═══════════════════════════════════════════════════════
   MARKDOWN RENDERER  (GitHub README-style Markdown → editor content)
   Sidebar: Markdown Renderer → Auto Render · Convert Markdown · Configure.
   Auto render can run when text is pasted, inserted by other tools
   (Dictation, snippets, prediction…) or typed. Every replacement goes
   through execCommand('insertHTML') so undo, autosave, page overflow
   and collab all see ordinary edits.
═══════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var ea = document.getElementById('editorArea');
  if (!ea) return;

  /*MD-CORE-START*/
var DEF = {
  auto: false,
  when: { paste: true, insert: true, type: true },
  on: { size: true, bold: true, italic: true, strike: true, code: true, fence: true, link: true, hr: true, ul: true, ol: true, task: true, image: true, quote: true, table: true },
  sp: { size: true, color: true, hl: true, align: true, tags: true },
  breaks: true
};
var cfg = JSON.parse(JSON.stringify(DEF));

var MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
var CODE_CSS = 'background:rgba(175,184,193,.2);padding:.2em .4em;border-radius:6px;font-family:' + MONO + ';font-size:85%';
var PRE_CSS = 'background:#f6f8fa;color:#1f2328;border:1px solid #d1d9e0;border-radius:6px;padding:12px 16px;margin:.6em 0;overflow:auto;white-space:pre-wrap;font-family:' + MONO + ';font-size:85%;line-height:1.45';
var QUOTE_CSS = 'margin:.6em 0;padding:.1em 1em;border-left:4px solid #d1d9e0;color:#59636e';
var TD_CSS = 'border:1px solid #ccc;padding:6px 8px;min-width:40px;background:#ffffff;';
var TH_CSS = 'border:1px solid #ccc;padding:6px 8px;min-width:40px;background:#f6f8fa;font-weight:700;';
var HB_CSS = 'border-bottom:1px solid #d1d9e0;padding-bottom:.3em';
var HR_HTML = '<hr style="border:none;border-top:2px solid #ccc;margin:12px 0" data-md="1">';
var ALERTS = { NOTE: ['#0969da', 'Note'], TIP: ['#1a7f37', 'Tip'], IMPORTANT: ['#8250df', 'Important'], WARNING: ['#9a6700', 'Warning'], CAUTION: ['#cf222e', 'Caution'] };

var LIST_RE = /^( {0,3})([-*+]|\d{1,9}[.)])[ \t]+(\S.*)$/;
var NLIST_RE = /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+(\S.*)$/;
var TSEP_RE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
var HR_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
var FENCE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*([^`\s]*)[^`]*$/;
var ATX_RE = /^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function safeUrl(u, img) {
  u = String(u || '').trim();
  if (!u) return '';
  if (/^(https?:|mailto:|tel:)/i.test(u) || /^[#\/.]/.test(u)) return u;
  if (img && /^data:image\/(png|jpe?g|gif|webp|bmp);base64,[a-z0-9+\/=]+$/i.test(u)) return u;
  if (/^[a-z][a-z0-9+.\-]*:/i.test(u)) return '';
  return u;
}
function attrOf(a, name) {
  var m = new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(a);
  return m ? (m[1] != null ? m[1] : m[2] != null ? m[2] : m[3]) : '';
}
function imgTag(u, alt, title, w, h) {
  var st = 'max-width:100%;height:auto';
  if (/^\d+$/.test(w || '')) st += ';width:' + w + 'px';
  if (/^\d+$/.test(h || '') && /^\d+$/.test(w || '')) st += ';height:' + h + 'px';
  return '<img src="' + esc(u) + '" alt="' + esc(String(alt || '').replace(/[\u0001\u0002]/g, '')) + '"' + (title ? ' title="' + esc(title) + '"' : '') + ' style="' + st + '" data-md="1">';
}
function aTag(u, title, innerHtml) {
  return '<a href="' + esc(u) + '"' + (title ? ' title="' + esc(title) + '"' : '') + ' target="_blank" rel="noopener noreferrer">' + innerHtml + '</a>';
}

/* ───────── generic safe HTML tags ───────── */
var H_INL = 'abbr acronym b bdi bdo big cite code data del dfn em font i ins kbd label mark q rp rt ruby s samp small span strike strong sub sup time tt u var nobr'.split(' ');
var H_BLK = 'address article aside blockquote caption center col colgroup dd details div dl dt figcaption figure footer h1 h2 h3 h4 h5 h6 header hr li main menu nav ol p pre section summary table tbody td tfoot th thead tr ul'.split(' ');
var H_VOID = { hr: 1, col: 1, wbr: 1 };
var H_OK = {}; H_INL.concat(H_BLK, ['wbr']).forEach(function (t) { H_OK[t] = 1; });
var H_STRUCT = 'address article aside blockquote caption center col colgroup dd details div dl dt figcaption figure footer h1 h2 h3 h4 h5 h6 header hr li main menu nav ol p section summary table tbody td tfoot th thead tr ul'.split(' ').join('|');
var H_STRUCT_RE_BEFORE = new RegExp('[ \\t]*\\n[ \\t]*(?=<\\/?(?:' + H_STRUCT + ')\\b)', 'gi');
var H_STRUCT_RE_AFTER = new RegExp('(<\\/?(?:' + H_STRUCT + ')\\b[^<>]*>)[ \\t]*\\n[ \\t]*', 'gi');
var CSS_OK = /^(color|background|background-color|font|font-size|font-family|font-weight|font-style|font-variant|text-decoration|text-decoration-line|text-decoration-color|text-align|text-indent|text-transform|text-shadow|line-height|letter-spacing|word-spacing|white-space|vertical-align|width|height|min-width|max-width|min-height|max-height|margin(-top|-right|-bottom|-left)?|padding(-top|-right|-bottom|-left)?|border(-top|-right|-bottom|-left)?(-width|-style|-color|-radius)?|border-collapse|border-spacing|opacity|list-style|list-style-type|float|clear|display|direction|writing-mode|overflow-wrap|word-break)$/i;
function cleanStyle(st) {
  var out = [];
  String(st || '').split(';').forEach(function (d) {
    var i = d.indexOf(':'); if (i < 1) return;
    var k = d.slice(0, i).trim().toLowerCase(), v = d.slice(i + 1).trim();
    if (!CSS_OK.test(k) || !v || /url\s*\(|expression|javascript|[<>\\@]|\/\*/i.test(v)) return;
    if (k === 'display' && !/^(block|inline|inline-block|none|flex|table|list-item)$/i.test(v)) return;
    out.push(k + ':' + v);
  });
  return out.join(';');
}
function cleanAttrs(tag, a) {
  var css = cleanStyle(attrOf(a, 'style')), at = '', v;
  var al = attrOf(a, 'align'); if (/^(left|right|center|justify)$/i.test(al)) css += (css ? ';' : '') + 'text-align:' + al.toLowerCase();
  var va = attrOf(a, 'valign'); if (/^(top|middle|bottom)$/i.test(va)) css += (css ? ';' : '') + 'vertical-align:' + va.toLowerCase();
  var bg = attrOf(a, 'bgcolor'); if (/^#?[0-9a-z]{3,20}$/i.test(bg)) css += (css ? ';' : '') + 'background-color:' + (/^[0-9a-f]{3,8}$/i.test(bg) && !/^(red|blue|green|gray|grey|pink|aqua|lime|navy|teal|olive|maroon|silver|black|white|yellow|orange|purple|fuchsia)$/i.test(bg) ? '#' : '') + bg;
  if (tag === 'font') {
    var c = attrOf(a, 'color'); if (/^#?[0-9a-z]{3,20}$/i.test(c)) css += (css ? ';' : '') + 'color:' + (/^[0-9a-f]{3,8}$/i.test(c) && !/^(red|blue|green|gray|grey|pink|aqua|lime|navy|teal|olive|maroon|silver|black|white|yellow|orange|purple|fuchsia)$/i.test(c) ? '#' : '') + c;
    var f = attrOf(a, 'face'); if (/^[\w ,'"-]{1,80}$/.test(f)) css += (css ? ';' : '') + 'font-family:' + f;
    var z = attrOf(a, 'size'); if (/^[1-7]$/.test(z)) css += (css ? ';' : '') + 'font-size:' + ['x-small', 'small', 'medium', 'large', 'x-large', 'xx-large', '-webkit-xxx-large'][+z - 1];
  }
  ['title', 'lang'].forEach(function (n) { v = attrOf(a, n); if (v) at += ' ' + n + '="' + esc(v) + '"'; });
  v = attrOf(a, 'dir'); if (/^(ltr|rtl|auto)$/i.test(v)) at += ' dir="' + v.toLowerCase() + '"';
  if (/^(td|th)$/.test(tag)) ['colspan', 'rowspan'].forEach(function (n) { v = attrOf(a, n); if (/^\d{1,3}$/.test(v)) at += ' ' + n + '="' + v + '"'; });
  if (/^(td|th|table|col)$/.test(tag)) { v = attrOf(a, 'width'); if (/^\d{1,4}%?$/.test(v)) css += (css ? ';' : '') + 'width:' + v + (/%$/.test(v) ? '' : 'px'); }
  if (tag === 'table') { v = attrOf(a, 'border'); if (/^\d$/.test(v) && v !== '0') at += ' border="' + v + '"'; }
  if (tag === 'ol') { v = attrOf(a, 'start'); if (/^-?\d{1,6}$/.test(v)) at += ' start="' + v + '"'; if (/^(1|a|A|i|I)$/.test(attrOf(a, 'type'))) at += ' type="' + attrOf(a, 'type') + '"'; if (/\breversed\b/i.test(a)) at += ' reversed'; }
  if (tag === 'li') { v = attrOf(a, 'value'); if (/^-?\d{1,6}$/.test(v)) at += ' value="' + v + '"'; }
  if (tag === 'details' && /\bopen\b/i.test(a)) at += ' open';
  if (tag === 'time' || tag === 'data') { v = attrOf(a, tag === 'time' ? 'datetime' : 'value'); if (v) at += ' ' + (tag === 'time' ? 'datetime' : 'value') + '="' + esc(v) + '"'; }
  return at + (css ? ' style="' + esc(css) + '"' : '');
}

/* ───────── inline ───────── */
function inline(src, ctx) {
  var st = [];
  function put(h) { st.push(h); return '\u0001' + (st.length - 1) + '\u0002'; }
  function wrap(tag) { return function (m, x) { ctx.n++; return put('<' + tag + '>') + x + put('</' + tag + '>'); }; }
  function wrapU(tag) { return function (m, p, x) { ctx.n++; return p + put('<' + tag + '>') + x + put('</' + tag + '>'); }; }
  function emph(t) {
    if (!cfg.on.bold) t = t.replace(/\*\*(?=[^\s*])([\s\S]*?[^\s*])\*\*|(^|[^\w])__(?=[^\s_])([\s\S]*?[^\s_])__(?!\w)/g, function (m) { return put(esc(m)); });
    if (cfg.on.bold && cfg.on.italic) t = t.replace(/\*\*\*(?=[^\s*])([\s\S]*?[^\s*])\*\*\*/g, function (m, x) { ctx.n++; return put('<strong><em>') + x + put('</em></strong>'); });
    if (cfg.on.bold) {
      t = t.replace(/\*\*(?=[^\s*])([\s\S]*?[^\s*])\*\*/g, wrap('strong'));
      t = t.replace(/(^|[^\w])__(?=[^\s_])([\s\S]*?[^\s_])__(?!\w)/g, wrapU('strong'));
    }
    if (cfg.on.italic) {
      t = t.replace(/\*(?=[^\s*])([\s\S]*?[^\s*])\*/g, wrap('em'));
      t = t.replace(/(^|[^\w])_(?=[^\s_])([\s\S]*?[^\s_])_(?!\w)/g, wrapU('em'));
    }
    if (cfg.on.strike) t = t.replace(/~~(?=[^\s~])([\s\S]*?[^\s~])~~/g, wrap('del'));
    return t;
  }
  var s = String(src);

  // code spans first (their content stays literal)
  if (cfg.on.code) s = s.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, function (m, t, c) {
    ctx.n++;
    return put('<code style="' + CODE_CSS + '">' + esc(c.replace(/\n/g, ' ').replace(/^ (.*\S.*) $/, '$1')) + '</code>');
  });
  // backslash escapes
  s = s.replace(/\\([\\`*_{}\[\]()#+\-.!~|>])/g, function (m, c) { return put(esc(c)); });
  // html comments
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  // <https://…> autolinks
  if (cfg.on.link) s = s.replace(/<((?:https?:\/\/|mailto:)[^\s>]+)>/g, function (m, u) { ctx.n++; return put(aTag(u, '', esc(u))); });
  // Editor Specials: <t12>…</t12> size, <c#hex>…</c> colour, <h#hex>…</h> highlight, <left|center|right|justified>, <small> <big> …
  (function () {
    var sp = cfg.sp || {}, go = true, guard = 0;
    function span(css, x) { ctx.n++; return put('<span style="' + css + '">') + x + put('</span>'); }
    function blk(css, x) { ctx.n++; return put('<div style="' + css + '">') + x + put('</div>'); }
    while (go && guard++ < 30) {
      var before = s;
      if (sp.size) s = s.replace(/<t(\d{1,3})>([\s\S]*?)<\/t\1>/gi, function (m, n, x) { n = +n; return (n < 1 || n > 400) ? m : span('font-size:' + n + 'px', x); });
      if (sp.color) s = s.replace(/<c\s*(#[0-9a-f]{3,8})>([\s\S]*?)<\/c>/gi, function (m, c, x) { return /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c) ? span('color:' + c, x) : m; });
      if (sp.hl) s = s.replace(/<h\s*(#[0-9a-f]{3,8})>([\s\S]*?)<\/h>/gi, function (m, c, x) { return /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c) ? span('background-color:' + c, x) : m; });
      if (sp.align) s = s.replace(/<(left|center|centre|right|justified|justify)>([\s\S]*?)<\/\1>/gi, function (m, a, x) {
        a = a.toLowerCase(); a = a === 'centre' ? 'center' : a === 'justified' ? 'justify' : a;
        return blk('text-align:' + a, x);
      });
      if (sp.tags) {
        s = s.replace(/<big>([\s\S]*?)<\/big>/gi, function (m, x) { return span('font-size:larger', x); });
        s = s.replace(/<(small|tt|cite|q|var|samp|dfn|abbr)>([\s\S]*?)<\/\1>/gi, function (m, t, x) {
          t = t.toLowerCase(); ctx.n++;
          if (t === 'tt') return put('<span style="font-family:' + MONO + '">') + x + put('</span>');
          return put('<' + t + '>') + x + put('</' + t + '>');
        });
      }
      go = s !== before;
    }
  })();
  // a safe subset of inline HTML (README files use these a lot)
  s = s.replace(/<br\s*\/?>/gi, function () { ctx.n++; return put('<br>'); });
  s = s.replace(/<img\b([^>]*)>/gi, function (m, a) {
    var u = safeUrl(attrOf(a, 'src'), true);
    if (!cfg.on.image || !u) return m;
    ctx.n++;
    return put(imgTag(u, attrOf(a, 'alt'), '', attrOf(a, 'width'), attrOf(a, 'height')));
  });
  s = s.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, function (m, a, t) {
    var u = safeUrl(attrOf(a, 'href'));
    if (!cfg.on.link || !u) return t;
    ctx.n++;
    return put(aTag(u, '', esc(emph(t))));
  });
  s = s.replace(/<(\/?)(b|strong|i|em|u|s|strike|del|ins|sub|sup|kbd|mark)\s*>/gi, function (m, sl, t) {
    ctx.n++;
    t = t.toLowerCase();
    t = { b: 'strong', i: 'em', strike: 'del', s: 'del', ins: 'u' }[t] || t;
    return put('<' + sl + t + '>');
  });
  // all kinds of HTML tags (safe subset, attributes cleaned)
  if (cfg.sp && cfg.sp.tags) {
    s = s.replace(H_STRUCT_RE_BEFORE, '').replace(H_STRUCT_RE_AFTER, '$1');
    s = s.replace(/<(\/?)([a-z][a-z0-9]*)((?:\s[^<>]*?)?)\s*(\/?)>/gi, function (m, sl, tg, a, selfc) {
      var t = tg.toLowerCase();
      if (!H_OK[t]) return m;
      ctx.n++;
      if (sl) return H_VOID[t] ? '' : put('</' + t + '>');
      if (t === 'hr') return put(HR_HTML);
      if (t === 'wbr') return put('<wbr>');
      return put('<' + t + cleanAttrs(t, a) + '>');
    });
  }
  s = s.replace(/<\/?(?:p|div|details|summary|center|picture|source|span|section|header|footer|article|nav|main|figure|figcaption|h[1-6]|hr|table|thead|tbody|tfoot|tr|td|th|ul|ol|li|dl|dt|dd)\b[^>]*>/gi, '');

  // images
  if (cfg.on.image) {
    s = s.replace(/!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"([^"]*)")?\s*\)/g, function (m, alt, url, title) {
      var u = safeUrl(url, true);
      if (!u) return m;
      ctx.n++;
      return put(imgTag(u, alt, title));
    });
    s = s.replace(/!\[([^\]]*)\]\[([^\]]*)\]/g, function (m, alt, ref) {
      var r = ctx.refs[(ref || alt).toLowerCase()];
      var u = r && safeUrl(r.url, true);
      if (!u) return m;
      ctx.n++;
      return put(imgTag(u, alt, r.title));
    });
  }
  // links
  if (cfg.on.link) {
    s = s.replace(/\[([^\[\]]+)\]\(\s*<?([^)\s>]+)>?(?:\s+"([^"]*)")?\s*\)/g, function (m, t, url, title) {
      var u = safeUrl(url);
      if (!u) return m;
      ctx.n++;
      return put(aTag(u, title, esc(emph(t))));
    });
    s = s.replace(/\[([^\[\]]+)\]\[([^\[\]]*)\]/g, function (m, t, ref) {
      var r = ctx.refs[(ref || t).toLowerCase()];
      var u = r && safeUrl(r.url);
      if (!u) return m;
      ctx.n++;
      return put(aTag(u, r.title, esc(emph(t))));
    });
    s = s.replace(/(^|[\s(>\u0002])((?:https?:\/\/|www\.)[^\s<>\u0001\u0002]*[^\s<>.,;:!?'")\]\u0001\u0002])/g, function (m, p, u) {
      ctx.n++;
      return p + put(aTag(/^www\./i.test(u) ? 'http://' + u : u, '', esc(u)));
    });
  }
  // emphasis
  s = emph(s);
  // line breaks
  var br = put('<br>');
  s = s.replace(/(?: {2,}|\\)\n/g, br);
  s = s.replace(/\n/g, cfg.breaks ? br : ' ');

  s = esc(s);
  while (/\u0001\d+\u0002/.test(s)) s = s.replace(/\u0001(\d+)\u0002/g, function (m, i) { return st[+i]; });
  return s;
}

/* ───────── blocks ───────── */
function listOK(mk) { return /\d/.test(mk) ? cfg.on.ol : cfg.on.ul; }

function cells(l) {
  l = l.trim();
  if (l.charAt(0) === '|') l = l.slice(1);
  if (l === '|' || /[^\\]\|$/.test(l)) l = l.slice(0, -1);
  var out = [], cur = '';
  for (var k = 0; k < l.length; k++) {
    var ch = l.charAt(k);
    if (ch === '\\' && l.charAt(k + 1) === '|') { cur += '|'; k++; }
    else if (ch === '|') { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}
function isTableStart(lines, i) {
  return cfg.on.table && lines[i].indexOf('|') >= 0 && i + 1 < lines.length && lines[i + 1].indexOf('|') >= 0 && TSEP_RE.test(lines[i + 1]) && cells(lines[i]).length === cells(lines[i + 1]).length;
}
function startsBlock(N, lines, i) {
  if (cfg.on.fence && FENCE_RE.test(N)) return true;
  if (cfg.on.size && (ATX_RE.test(N) || /^\s*<h[1-6]\b[^>]*>.*<\/h[1-6]>\s*$/i.test(N))) return true;
  if (cfg.on.hr && (HR_RE.test(N) || /^\s*<hr\s*\/?>\s*$/i.test(N))) return true;
  if (cfg.on.quote && /^ {0,3}>/.test(N)) return true;
  var m = LIST_RE.exec(N);
  if (m && listOK(m[2]) && (!/\d/.test(m[2]) || /^1[.)]$/.test(m[2]))) return true;
  if (isTableStart(lines, i)) return true;
  return false;
}

function parseList(lines, start, ctx) {
  var items = [], i = start, n = lines.length;
  while (i < n) {
    var L = lines[i], m = NLIST_RE.exec(L);
    if (m && listOK(m[2])) {
      items.push({ ind: m[1].length, ord: /\d/.test(m[2]), num: parseInt(m[2], 10), text: m[3] });
      i++; continue;
    }
    if (/^\s*$/.test(L)) {
      var j = i;
      while (j < n && /^\s*$/.test(lines[j])) j++;
      var mj = j < n ? NLIST_RE.exec(lines[j]) : null;
      if (j < n && ((mj && listOK(mj[2])) || /^ {2,}\S/.test(lines[j]))) { i = j; continue; }
      break;
    }
    if (items.length && /^ {2,}\S/.test(L)) { items[items.length - 1].text += '\n' + L.trim(); i++; continue; }
    if (items.length && !startsBlock(L, lines, i)) { items[items.length - 1].text += '\n' + L.trim(); i++; continue; }
    break;
  }
  var tops = [], stack = [];
  items.forEach(function (it) {
    while (stack.length && it.ind < stack[stack.length - 1].ind) stack.pop();
    var cur = stack[stack.length - 1];
    function mk() { return { ind: it.ind, ord: it.ord, start: it.num, items: [] }; }
    if (!cur) { cur = mk(); stack.push(cur); tops.push(cur); }
    else if (it.ind > cur.ind + 1 && cur.items.length) {
      var parent = cur.items[cur.items.length - 1], nl = mk();
      parent.kids.push(nl); stack.push(nl); cur = nl;
    } else if (cur.ord !== it.ord) {
      if (stack.length === 1) { cur = mk(); stack = [cur]; tops.push(cur); }
      else {
        stack.pop();
        var par = stack[stack.length - 1], pi = par.items[par.items.length - 1];
        cur = mk(); pi.kids.push(cur); stack.push(cur);
      }
    }
    cur.items.push({ text: it.text, kids: [] });
  });
  function rl(l) {
    var tag = l.ord ? 'ol' : 'ul';
    var h = '<' + tag + (l.ord && l.start !== 1 ? ' start="' + l.start + '"' : '') + '>';
    l.items.forEach(function (it) {
      var txt = it.text, sty = '';
      var tm = cfg.on.task && /^\[([ xX])\][ \t]+/.exec(txt);
      if (tm) { txt = (tm[1] === ' ' ? '\u2610 ' : '\u2611 ') + txt.slice(tm[0].length); sty = ' style="list-style:none"'; ctx.n++; }
      h += '<li' + sty + '>' + inline(txt, ctx) + it.kids.map(rl).join('') + '</li>';
    });
    return h + '</' + tag + '>';
  }
  return { html: tops.map(rl).join(''), next: i };
}

function blocks(lines, ctx) {
  var out = [], i = 0, n = lines.length, lastPara = false, gap = false;
  function emit(h, para) {
    if (gap && para && lastPara && cfg.breaks) out.push('<div><br></div>');
    out.push(h); lastPara = para; gap = false;
  }
  function heading(lv, text) {
    ctx.n++;
    emit('<h' + lv + (lv < 3 ? ' style="' + HB_CSS + '"' : '') + '>' + inline(text, ctx) + '</h' + lv + '>', false);
  }
  while (i < n) {
    var L = lines[i], m;
    if (/^\s*$/.test(L)) { gap = true; i++; continue; }

    if (/^\s*<!--/.test(L)) {                       // html comment block
      while (i < n && lines[i].indexOf('-->') < 0) i++;
      i++; continue;
    }
    if (cfg.on.fence && (m = FENCE_RE.exec(L))) {   // fenced code
      var fence = m[1], body = [], ch = fence.charAt(0) === '`' ? '`' : '~';
      var closeRe = new RegExp('^ {0,3}' + ch + '{' + fence.length + ',}[ \\t]*$');
      i++;
      while (i < n && !closeRe.test(lines[i])) body.push(lines[i++]);
      i++;
      ctx.n++;
      emit('<pre style="' + PRE_CSS + '"><code>' + (body.length ? esc(body.join('\n')) : '<br>') + '</code></pre>', false);
      continue;
    }
    if (cfg.on.size && (m = ATX_RE.exec(L))) { heading(m[1].length, m[2]); i++; continue; }
    if (cfg.on.size && (m = /^\s*<h([1-6])\b[^>]*>(.*?)<\/h\1>\s*$/i.exec(L))) { heading(+m[1], m[2]); i++; continue; }
    if (cfg.on.hr && (HR_RE.test(L) || /^\s*<hr\s*\/?>\s*$/i.test(L))) { ctx.n++; emit(HR_HTML, false); i++; continue; }

    if (cfg.on.quote && /^ {0,3}>/.test(L)) {       // block quote / GitHub alerts
      var q = [];
      while (i < n && /^ {0,3}>/.test(lines[i])) { q.push(lines[i].replace(/^ {0,3}> ?/, '')); i++; }
      var am = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i.exec(q[0]);
      ctx.n++;
      if (am) {
        var al = ALERTS[am[1].toUpperCase()];
        q.shift();
        emit('<blockquote style="margin:.6em 0;padding:.1em 1em;border-left:4px solid ' + al[0] + ';color:#59636e"><div style="color:' + al[0] + ';font-weight:700;margin:.4em 0 .2em">' + al[1] + '</div>' + blocks(q, ctx) + '</blockquote>', false);
      } else emit('<blockquote style="' + QUOTE_CSS + '">' + blocks(q, ctx) + '</blockquote>', false);
      continue;
    }
    if (isTableStart(lines, i)) {                   // table
      var hdr = cells(L), sep = cells(lines[i + 1]);
      var algn = sep.map(function (c) { var l = /^:/.test(c), r = /:$/.test(c); return l && r ? 'center' : r ? 'right' : l ? 'left' : ''; });
      var rows = [];
      i += 2;
      while (i < n && lines[i].indexOf('|') >= 0 && !/^\s*$/.test(lines[i])) { rows.push(cells(lines[i])); i++; }
      var th = '<table style="border-collapse:collapse;width:100%;margin:10px 0;border:1px solid #ccc"><tbody><tr>';
      hdr.forEach(function (c, k) { th += '<th style="' + TH_CSS + (algn[k] ? 'text-align:' + algn[k] + ';' : '') + '">' + inline(c, ctx) + '</th>'; });
      th += '</tr>';
      rows.forEach(function (r) {
        th += '<tr>';
        for (var k = 0; k < hdr.length; k++) th += '<td style="' + TD_CSS + (algn[k] ? 'text-align:' + algn[k] + ';' : '') + '">' + (r[k] ? inline(r[k], ctx) : '&nbsp;') + '</td>';
        th += '</tr>';
      });
      ctx.n++;
      emit(th + '</tbody></table>', false);
      continue;
    }
    var lm = LIST_RE.exec(L);
    if (lm && listOK(lm[2])) {                      // lists (nested, numbered, task)
      var pl = parseList(lines, i, ctx);
      ctx.n++;
      emit(pl.html, false); i = pl.next;
      continue;
    }
    // paragraph (or setext heading)
    var para = [L.replace(/^\s+/, '')], setext = 0;
    i++;
    while (i < n) {
      var N = lines[i];
      if (/^\s*$/.test(N)) break;
      if (cfg.on.size && /^ {0,3}(={2,}|-{2,})[ \t]*$/.test(N)) { setext = N.trim().charAt(0) === '=' ? 1 : 2; i++; break; }
      if (startsBlock(N, lines, i) || /^\s*<!--/.test(N)) break;
      para.push(N.replace(/^\s+/, '')); i++;
    }
    var txt = para.join('\n');
    if (setext) { heading(setext, txt.replace(/\n/g, ' ')); continue; }
    var h = inline(txt, ctx);
    if (!h.replace(/<br>|\s|&nbsp;/g, '')) continue;
    emit(cfg.breaks ? '<div>' + h + '</div>' : '<p style="margin:0 0 1em">' + h + '</p>', true);
  }
  return out.join('');
}

function convert(md, opts) {
  opts = opts || {};
  var ctx = { n: 0, refs: {} };
  md = String(md == null ? '' : md).replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').replace(/\t/g, '    ');
  if (opts.inlineOnly) return { html: inline(md.replace(/\n/g, ' '), ctx), n: ctx.n };
  var lines = md.split('\n').filter(function (l) {
    var m = /^ {0,3}\[([^\]]+)\]:\s*<?(\S+?)>?(?:\s+["'(]([^"')]*)["')])?\s*$/.exec(l);
    if (m && /^(https?:|mailto:|#|\/|\.|www\.)/i.test(m[2])) { ctx.refs[m[1].toLowerCase()] = { url: m[2], title: m[3] }; return false; }
    return true;
  });
  return { html: blocks(lines, ctx), n: ctx.n };
}
/*MD-CORE-END*/


  /* ── settings ── */
  var LS_KEY = 'sc_markdown_v1';
  try {
    var raw = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      if ('auto' in raw) cfg.auto = !!raw.auto;
      if ('breaks' in raw) cfg.breaks = !!raw.breaks;
      ['when', 'on', 'sp'].forEach(function (g) { if (raw[g]) for (var k in cfg[g]) if (k in raw[g]) cfg[g][k] = !!raw[g][k]; });
    }
  } catch (e) {}
  function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(cfg)); } catch (e) {} }

  /* ── helpers ── */
  var HOST_SEL = '#editorArea .page-content[contenteditable="true"]';
  var _ec = document.execCommand;
  var busy = false, zwPending = false;
  function $(id) { return document.getElementById(id); }
  function toast(m, t) { if (typeof showToast === 'function') showToast(m, t || 'info'); }
  function elOf(n) { return n && (n.nodeType === 1 ? n : n.parentNode); }
  function hostOf(n) { var e = elOf(n); return e && e.closest ? e.closest(HOST_SEL) : null; }
  function inCode(n) { var e = elOf(n); return !!(e && e.closest && e.closest('pre,code')); }
  function blocked() { var c = document.body.classList; return c.contains('viewing-mode') || c.contains('sc-view-only') || c.contains('converter-mode'); }
  function live(kind) { return cfg.auto && cfg.when[kind] && !blocked(); }
  function setSel(r) { var s = window.getSelection(); s.removeAllRanges(); s.addRange(r); }
  function caret() {
    var s = window.getSelection();
    if (!s || !s.rangeCount || !s.isCollapsed) return null;
    var r = s.getRangeAt(0);
    return { r: r, n: r.startContainer, o: r.startOffset };
  }
  function blockOf(n, host) {
    var e = elOf(n);
    while (e && e !== host) { if (/^(DIV|P|LI|H[1-6]|BLOCKQUOTE|TD|TH|PRE)$/.test(e.nodeName)) return e; e = e.parentNode; }
    return host;
  }

  /* editor DOM → plain text lines */
  function linesOf(nodes) {
    var out = [], cur = '';
    function walk(n) {
      if (n.nodeType === 3) { cur += n.nodeValue.replace(/\u00a0/g, ' ').replace(/[\u200b\ufeff]/g, ''); return; }
      if (n.nodeType !== 1) return;
      var t = n.nodeName;
      if (t === 'BR') { out.push(cur); cur = ''; return; }
      var blk = (t === 'DIV' || t === 'P');
      if (blk && cur !== '') { out.push(cur); cur = ''; }
      var before = out.length;
      for (var c = n.firstChild; c; c = c.nextSibling) walk(c);
      if (blk) { if (cur !== '') { out.push(cur); cur = ''; } else if (out.length === before) out.push(''); }
    }
    for (var i = 0; i < nodes.length; i++) walk(nodes[i]);
    if (cur !== '') out.push(cur);
    return out;
  }
  var INL = { SPAN: 1, B: 1, I: 1, U: 1, EM: 1, STRONG: 1, A: 1, FONT: 1, CODE: 1, S: 1, STRIKE: 1, SUB: 1, SUP: 1, MARK: 1, DEL: 1, SMALL: 1, KBD: 1, BR: 1 };
  var RICH = 'img,table,hr,ul,ol,li,pre,blockquote,h1,h2,h3,h4,h5,h6,video,audio,canvas,iframe,svg,input,button,select,textarea,figure';
  function isPlainUnit(n) {
    if (n.nodeType === 3) return true;
    if (n.nodeType !== 1) return false;
    var t = n.nodeName;
    if (t !== 'DIV' && t !== 'P' && !INL[t]) return false;
    return !n.querySelector(RICH);
  }
  function rangeLines(r) { return linesOf([].slice.call(r.cloneContents().childNodes)); }
  function atBlockStart(r) {
    var host = hostOf(r.startContainer);
    if (!host) return false;
    var b = blockOf(r.startContainer, host), p = document.createRange();
    p.setStart(b, 0); p.setEnd(r.startContainer, r.startOffset);
    return p.toString().replace(/[\s\u200b]/g, '') === '';
  }
  function unwrapSingle(html) {
    var m = /^<(div|p)(?: style="[^"]*")?>([\s\S]*)<\/\1>$/.exec(html);
    return (m && !/<(div|p|h[1-6]|ul|ol|pre|table|blockquote|hr)\b/.test(m[2])) ? m[2] : html;
  }

  /* apply HTML over a range (keeps undo working) */
  function wire() {
    [].forEach.call(document.querySelectorAll(HOST_SEL + ' img[data-md]'), function (i) {
      i.removeAttribute('data-md');
      try { if (typeof wireImg === 'function') wireImg(i); } catch (e) {}
    });
    [].forEach.call(document.querySelectorAll(HOST_SEL + ' hr[data-md]'), function (h) {
      h.removeAttribute('data-md');
      try { if (typeof wireHr === 'function') wireHr(h); } catch (e) {}
    });
  }
  function after(host) {
    wire();
    try { if (typeof scheduleAutoSave === 'function') scheduleAutoSave(); } catch (e) {}
    try {
      if (host && typeof PGN !== 'undefined' && PGN.mode === 'auto' && typeof autoReflow === 'function')
        setTimeout(function () { if (host.isConnected) autoReflow(host); }, 60);
    } catch (e) {}
  }
  function applyHtml(range, html, host) {
    var ok = false;
    busy = true;
    try { setSel(range); ok = _ec.call(document, 'insertHTML', false, html); } catch (e) { ok = false; }
    if (!ok) {
      try { range.deleteContents(); var t = document.createElement('template'); t.innerHTML = html; range.insertNode(t.content); } catch (e) {}
    }
    busy = false;
    after(host);
  }
  function run(fn, host) {
    busy = true;
    try { fn(); } catch (e) {}
    busy = false;
    after(host);
  }

  /* ── Convert Markdown button ── */
  function convertHost(host) {
    var groups = [], cur = [];
    [].slice.call(host.childNodes).forEach(function (nd) {
      if (nd.nodeType === 8) return;
      if (isPlainUnit(nd)) cur.push(nd); else { if (cur.length) groups.push(cur); cur = []; }
    });
    if (cur.length) groups.push(cur);
    var done = 0;
    for (var g = groups.length - 1; g >= 0; g--) {          // last → first keeps earlier nodes valid
      var grp = groups[g], lines = linesOf(grp);
      if (!lines.some(function (l) { return l.trim() !== ''; })) continue;
      var r = convert(lines.join('\n'));
      if (!r.n) continue;
      var rg = document.createRange();
      rg.setStartBefore(grp[0]); rg.setEndAfter(grp[grp.length - 1]);
      try { host.focus({ preventScroll: true }); } catch (e) {}
      applyHtml(rg, r.html, host);
      done++;
    }
    return done;
  }
  function convertNow() {
    if (blocked()) { toast('Markdown can’t be converted in this mode.', 'error'); return; }
    var sel = window.getSelection();
    if (sel && sel.rangeCount && !sel.isCollapsed) {
      var rg = sel.getRangeAt(0), host = hostOf(rg.commonAncestorContainer);
      if (host && !inCode(rg.commonAncestorContainer)) {
        var lines = rangeLines(rg), one = lines.length <= 1;
        var r = convert(lines.join('\n'), { inlineOnly: one && !atBlockStart(rg) });
        if (!r.n) { toast('No Markdown found in the selection', 'info'); return; }
        applyHtml(rg.cloneRange(), one ? unwrapSingle(r.html) : r.html, host);
        toast('Markdown converted', 'success');
        return;
      }
    }
    var total = 0;
    [].forEach.call(document.querySelectorAll(HOST_SEL), function (h) { total += convertHost(h); });
    toast(total ? 'Markdown converted' : 'No Markdown found in the document', total ? 'success' : 'info');
  }

  /* ── when pasted ── */
  ea.addEventListener('paste', function (e) {
    if (!live('paste')) return;
    var host = hostOf(e.target), cd = e.clipboardData;
    if (!host || !cd || inCode(e.target)) return;
    var items = cd.items || [];
    for (var i = 0; i < items.length; i++) if (items[i].type && items[i].type.indexOf('image/') === 0) return;
    var txt = cd.getData('text/plain');
    if (!txt || txt.length < 2) return;
    var html = cd.getData('text/html');
    if (html && /<(h[1-6]|ul|ol|li|table|strong|em|b|i|a|img|blockquote|pre)\b/i.test(html)) return;   // real rich content: leave it
    var s = window.getSelection(), rg = s && s.rangeCount ? s.getRangeAt(0) : null;
    var one = txt.replace(/\n+$/, '').indexOf('\n') < 0;
    var inl = one && rg && !atBlockStart(rg);
    var r = convert(txt, { inlineOnly: !!inl });
    if (!r.n) return;
    e.preventDefault();
    var h = one ? unwrapSingle(r.html) : r.html;
    busy = true;
    try { _ec.call(document, 'insertHTML', false, inl ? h + '&#8203;' : h); } catch (er) {}
    busy = false;
    if (inl) zwPending = true;
    after(host);
  }, true);

  /* ── when inserted (Dictation, snippets, prediction, paste menu …) ── */
  function startTrack(cmd, val) {
    if (typeof val !== 'string' || val.length < 2) return null;
    if (cmd === 'insertHTML' && /<(?!\/?(?:br|div|p|span)\b)[a-z]/i.test(val)) return null;
    var plain = cmd === 'insertHTML' ? val.replace(/<[^>]*>/g, '') : val;
    if (!/[#*_`~>|\[\]!\-+\d<]/.test(plain)) return null;
    var s = window.getSelection();
    if (!s || !s.rangeCount) return null;
    var r = s.getRangeAt(0), host = hostOf(r.startContainer);
    if (!host || inCode(r.startContainer)) return null;
    var st = r.cloneRange(); st.collapse(true);
    return { start: st, host: host };
  }
  function processInserted(rg, host) {
    if (!host.isConnected || blocked() || !cfg.auto || rg.collapsed) return;
    var lines = rangeLines(rg), text = lines.join('\n');
    if (!text.trim()) return;
    var one = lines.length <= 1;
    var r = convert(text, { inlineOnly: one && !atBlockStart(rg) });
    if (!r.n) return;
    applyHtml(rg, one ? unwrapSingle(r.html) : r.html, host);
  }
  document.execCommand = function (cmd, ui, val) {
    var t = null;
    if (!busy && (cmd === 'insertText' || cmd === 'insertHTML') && live('insert')) { try { t = startTrack(cmd, val); } catch (e) { t = null; } }
    var res = _ec.apply(document, arguments);
    if (t) {
      try {
        var s = window.getSelection();
        if (s && s.rangeCount) {
          var end = s.getRangeAt(0), rg = document.createRange();
          rg.setStart(t.start.startContainer, t.start.startOffset);
          rg.setEnd(end.endContainer, end.endOffset);
          setTimeout(function () { try { processInserted(rg, t.host); } catch (e) {} }, 0);
        }
      } catch (e) {}
    }
    return res;
  };

  /* ── when typed ── */
  function em(m) { return '<em>' + esc(m[2]) + '</em>'; }
  function strong(m) { return '<strong>' + esc(m[2]) + '</strong>'; }
  var RULES = [
    { c: '`', k: ['code'], re: /(^|[^`])`([^`]+)`$/, h: function (m) { return '<code style="' + CODE_CSS + '">' + esc(m[2]) + '</code>'; } },
    { c: '*', k: ['bold', 'italic'], re: /(^|[^*])\*\*\*([^\s*](?:[^*]*[^\s*])?)\*\*\*$/, h: function (m) { return '<strong><em>' + esc(m[2]) + '</em></strong>'; } },
    { c: '*', k: ['bold'], re: /(^|[^*])\*\*([^\s*](?:[^*]*[^\s*])?)\*\*$/, h: strong },
    { c: '_', k: ['bold'], re: /(^|[^\w])__([^\s_](?:[^_]*[^\s_])?)__$/, h: strong },
    { c: '*', k: ['italic'], re: /(^|[^*])\*([^\s*](?:[^*]*[^\s*])?)\*$/, h: em },
    { c: '_', k: ['italic'], re: /(^|[^\w])_([^\s_](?:[^_]*[^\s_])?)_$/, h: em },
    { c: '~', k: ['strike'], re: /(^|[^~])~~([^\s~](?:[^~]*[^\s~])?)~~$/, h: function (m) { return '<del>' + esc(m[2]) + '</del>'; } },
    { c: ')', k: ['image'], re: /()!\[([^\]]*)\]\(([^)\s]+)\)$/, img: true, h: function (m) { var u = safeUrl(m[3], true); return u ? imgTag(u, m[2], '') : ''; } },
    { c: ')', k: ['link'], re: /(^|[^!])\[([^\[\]]+)\]\(([^)\s]+)\)$/, h: function (m) { var u = safeUrl(m[3]); return u ? aTag(u, '', esc(m[2])) : ''; } }
  ];
  function typedInline(ch) {
    var c = caret();
    if (!c || c.n.nodeType !== 3) return;
    var host = hostOf(c.n);
    if (!host || inCode(c.n)) return;
    var before = c.n.nodeValue.slice(0, c.o).replace(/\u00a0/g, ' ');
    for (var i = 0; i < RULES.length; i++) {
      var R = RULES[i];
      if (R.c !== ch || !R.k.every(function (k) { return cfg.on[k]; })) continue;
      var m = R.re.exec(before);
      if (!m) continue;
      var html = R.h(m);
      if (!html) continue;
      var rg = document.createRange();
      rg.setStart(c.n, before.length - m[0].length + m[1].length); rg.setEnd(c.n, c.o);
      run(function () { setSel(rg); _ec.call(document, 'insertHTML', false, html + (R.img ? '' : '&#8203;')); }, host);
      if (!R.img) zwPending = true;
      return;
    }
  }
  function clearTo(r) { setSel(r); _ec.call(document, 'delete'); }
  function typedBlock() {
    var c = caret();
    if (!c) return;
    var host = hostOf(c.n);
    if (!host || inCode(c.n)) return;
    var blk = blockOf(c.n, host), nm = blk.nodeName;
    var pre = document.createRange(); pre.setStart(blk, 0); pre.setEnd(c.n, c.o);
    var t = pre.toString().replace(/\u00a0/g, ' ').replace(/\u200b/g, '');
    var post = document.createRange(); post.setStart(c.n, c.o); post.setEnd(blk, blk.childNodes.length);
    if (post.toString().replace(/[\s\u200b]/g, '') !== '') return;
    var m;
    if (nm === 'LI') {
      if (cfg.on.task && (m = /^\[([ xX])\] $/.exec(t)))
        run(function () { clearTo(pre); _ec.call(document, 'insertText', false, (m[1] === ' ' ? '\u2610' : '\u2611') + ' '); blk.style.listStyle = 'none'; }, host);
      return;
    }
    if (nm !== 'DIV' && nm !== 'P' && blk !== host) return;
    if (cfg.on.size && (m = /^(#{1,6}) $/.exec(t))) {
      run(function () { clearTo(pre); _ec.call(document, 'formatBlock', false, 'H' + m[1].length); }, host);
    } else if (cfg.on.ul && /^[-*+] $/.test(t)) {
      run(function () { clearTo(pre); _ec.call(document, 'insertUnorderedList'); }, host);
    } else if (cfg.on.ol && (m = /^(\d{1,9})[.)] $/.exec(t))) {
      run(function () {
        clearTo(pre); _ec.call(document, 'insertOrderedList');
        if (m[1] !== '1') {
          var s = window.getSelection(), li = s.anchorNode && elOf(s.anchorNode).closest('li'), ol = li && li.parentNode;
          if (ol && ol.nodeName === 'OL') ol.setAttribute('start', m[1]);
        }
      }, host);
    } else if (cfg.on.quote && /^> $/.test(t)) {
      run(function () {
        clearTo(pre); _ec.call(document, 'formatBlock', false, 'BLOCKQUOTE');
        var s = window.getSelection(), bq = s.anchorNode && elOf(s.anchorNode).closest('blockquote');
        if (bq) bq.setAttribute('style', QUOTE_CSS);
      }, host);
    }
  }
  function replaceNodes(a, b, html, cur, host) {
    var rg = document.createRange();
    rg.setStartBefore(a); rg.setEndAfter(b);
    applyHtml(rg, html, host);
    if (cur && cur.isConnected) { var r = document.createRange(); r.selectNodeContents(cur); r.collapse(true); setSel(r); }
  }
  function prevNode(n) { var p = n.previousSibling; while (p && p.nodeType === 8) p = p.previousSibling; return p; }
  function typedEnter() {
    var c = caret();
    if (!c) return;
    var host = hostOf(c.n);
    if (!host || inCode(c.n)) return;
    var cur = blockOf(c.n, host);
    if (cur === host || (cur.nodeName !== 'DIV' && cur.nodeName !== 'P')) return;
    var pb = prevNode(cur);
    if (!pb || !isPlainUnit(pb)) return;
    var ls = linesOf([pb]);
    if (ls.length > 1) return;
    var txt = ls[0] || '';
    if (cfg.on.hr && txt.trim().length >= 3 && HR_RE.test(txt)) { replaceNodes(pb, pb, HR_HTML, cur, host); return; }
    if (cfg.on.fence && /^ {0,3}(`{3,}|~{3,})[ \t]*$/.test(txt)) {
      var nodes = [pb], p = prevNode(pb), steps = 0, found = false;
      while (p && steps++ < 500) {
        nodes.unshift(p);
        if (!isPlainUnit(p)) break;
        var pl = linesOf([p]);
        if (pl.length === 1 && FENCE_RE.test(pl[0]) && pl[0].trim().charAt(0) === txt.trim().charAt(0)) { found = true; break; }
        p = prevNode(p);
      }
      if (found) {
        var r = convert(linesOf(nodes).join('\n'));
        if (r.n) replaceNodes(nodes[0], pb, r.html, cur, host);
      }
      return;
    }
    if (cfg.on.table && txt.trim() === '') {
      var rows = [], q = prevNode(pb);
      while (q && isPlainUnit(q)) {
        var ql = linesOf([q]);
        if (ql.length !== 1 || ql[0].indexOf('|') < 0) break;
        rows.unshift(q); q = prevNode(q);
      }
      if (rows.length >= 2) {
        var tl = rows.map(function (x) { return linesOf([x])[0]; });
        if (isTableStart(tl, 0)) {
          var tr = convert(tl.join('\n'));
          if (tr.n) replaceNodes(rows[0], rows[rows.length - 1], tr.html, cur, host);
        }
      }
    }
  }
  function cleanZw() {                       // drop the zero-width spacer left after an inline conversion
    zwPending = false;
    var s = window.getSelection();
    if (!s || !s.rangeCount) return;
    var n = s.anchorNode;
    if (!n || n.nodeType !== 3) return;
    var v = n.nodeValue;
    if (v.indexOf('\u200b') < 0 || v.length < 2) return;
    var o = s.anchorOffset, gone = v.slice(0, o).split('\u200b').length - 1;
    n.nodeValue = v.replace(/\u200b/g, '');
    var r = document.createRange(); r.setStart(n, Math.max(0, o - gone)); r.collapse(true); setSel(r);
  }
  ea.addEventListener('beforeinput', function (e) {
    if (zwPending && !busy && (e.inputType || '').indexOf('delete') === 0) cleanZw();
  }, true);
  ea.addEventListener('input', function (e) {
    if (busy || e.isComposing) return;
    var it = e.inputType || '';
    if (zwPending && it.indexOf('insert') === 0) cleanZw();
    if (!live('type') || !hostOf(e.target)) return;
    if (it === 'insertText' && e.data && e.data.length === 1) {
      if (e.data === ' ' || e.data === '\u00a0') typedBlock();
      else if ('*_~`)'.indexOf(e.data) >= 0) typedInline(e.data);
    } else if (it === 'insertParagraph') typedEnter();
  }, true);

  /* ── sidebar + settings modal ── */
  function syncUi() {
    var set = function (id, v) { var el = $(id); if (el) el.checked = !!v; };
    set('mdAuto', cfg.auto); set('mdBreaks', cfg.breaks);
    for (var k in cfg.when) set('mdw_' + k, cfg.when[k]);
    for (var j in cfg.on) set('mdo_' + j, cfg.on[j]);
    for (var q in cfg.sp) set('mds_' + q, cfg.sp[q]);
  }
  function toggleDropdown() {
    var d = $('mdDropdown'), c = $('mdChevron');
    if (!d) return;
    var open = !d.classList.contains('open');
    d.classList.toggle('open', open);
    if (c) c.classList.toggle('open', open);
  }
  function openSettings() { syncUi(); if (typeof openMdl === 'function') openMdl('mdMdl'); }
  function setAll(v) { for (var k in cfg.on) cfg.on[k] = !!v; save(); syncUi(); }
  function reset() {
    var a = cfg.auto;
    cfg.when = JSON.parse(JSON.stringify(DEF.when)); cfg.on = JSON.parse(JSON.stringify(DEF.on)); cfg.sp = JSON.parse(JSON.stringify(DEF.sp)); cfg.breaks = DEF.breaks; cfg.auto = a;
    save(); syncUi();
  }
  function initUi() {
    var a = $('mdAuto'), mdl = $('mdMdl');
    if (!a || !mdl) return;
    a.addEventListener('change', function () {
      cfg.auto = this.checked; save();
      toast(cfg.auto ? 'Auto Markdown is on' : 'Auto Markdown is off', 'info');
    });
    mdl.addEventListener('change', function (e) {
      var t = e.target, m;
      if (!t || !t.id) return;
      if ((m = /^mdw_(\w+)$/.exec(t.id))) cfg.when[m[1]] = t.checked;
      else if ((m = /^mdo_(\w+)$/.exec(t.id))) cfg.on[m[1]] = t.checked;
      else if ((m = /^mds_(\w+)$/.exec(t.id))) cfg.sp[m[1]] = t.checked;
      else if (t.id === 'mdBreaks') cfg.breaks = t.checked;
      else return;
      save();
    });
    syncUi();
  }
  initUi();

  /* ── Auto render: typing gets a priority queue, everything else is batched (max 5 pages per pass) ── */
  (function () {
    var dirty = [], timer = null, ptimer = null, typing = false, obs;
    var pend = new Map();                       // host -> Map(topLevelNode -> lastTouch)
    var IDLE = 3000;
    var VOID = { br: 1, hr: 1, col: 1, wbr: 1, img: 1 };

    function pageOf(n) { var e = elOf(n); return e && e.closest ? e.closest('#editorArea .page-content') : null; }
    function topOf(n, host) { while (n && n.parentNode !== host) n = n.parentNode; return n; }
    function mark(h) { if (h && dirty.indexOf(h) < 0) dirty.push(h); }

    /* regions = runs of text lines separated by blank lines (open code fences keep their region together) */
    function fenceOdd(nodes) {
      if (!cfg.on.fence) return false;
      return linesOf(nodes).filter(function (l) { return FENCE_RE.test(l); }).length % 2 === 1;
    }
    function regionsOf(host) {
      var runs = [], cur = [], out = [];
      [].slice.call(host.childNodes).forEach(function (nd) {
        if (nd.nodeType === 8) return;
        if (isPlainUnit(nd)) cur.push(nd); else { if (cur.length) runs.push(cur); cur = []; }
      });
      if (cur.length) runs.push(cur);
      runs.forEach(function (run) {
        var regs = [], st = -1;
        run.forEach(function (nd, i) {
          var blank = !linesOf([nd]).some(function (l) { return l.trim() !== ''; });
          if (blank) { if (st >= 0) { regs.push([st, i - 1]); st = -1; } } else if (st < 0) st = i;
        });
        if (st >= 0) regs.push([st, run.length - 1]);
        var k = 0;
        while (k < regs.length) {
          var x = regs[k][0], y = regs[k][1];
          while (k + 1 < regs.length && fenceOdd(run.slice(x, y + 1))) { k++; y = regs[k][1]; }
          out.push(run.slice(x, y + 1)); k++;
        }
      });
      return out;
    }
    /* every block that opens must have closed: tags, fences, ** ~~ ` */
    function closed(text) {
      var t = text.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*$/gm, function () { return '\u0000'; });
      if ((t.match(/\u0000/g) || []).length % 2) return false;
      var inFence = false, parts = t.split('\u0000'), plain = '';
      parts.forEach(function (x, i) { if (i % 2 === 0) plain += x + '\n'; });
      if ((plain.match(/\*\*/g) || []).length % 2) return false;
      if ((plain.match(/~~/g) || []).length % 2) return false;
      if ((plain.match(/`/g) || []).length % 2) return false;
      var cnt = {}, re = /<(\/?)([a-z][a-z0-9]*)(?:#[0-9a-f]{3,8}|\s[^<>]*)?\s*\/?>/gi, m;
      while ((m = re.exec(plain))) {
        var nm = m[2].toLowerCase();
        if (/^t\d+$/.test(nm)) nm = 't';
        if (VOID[nm]) continue;
        if (!(nm in cnt)) cnt[nm] = 0;
        cnt[nm] += m[1] ? -1 : 1;
      }
      for (var k in cnt) if (cnt[k] > 0) return false;
      return true;
    }
    function replaceRegion(nodes) {
      var text = linesOf(nodes).join('\n');
      if (!text.trim()) return false;
      var r = convert(text);
      if (!r.n) return false;
      var rg = document.createRange();
      rg.setStartBefore(nodes[0]); rg.setEndAfter(nodes[nodes.length - 1]);
      var t = document.createElement('template'); t.innerHTML = r.html;
      rg.deleteContents(); rg.insertNode(t.content);
      return true;
    }
    function isPending(host, region) {
      var p = pend.get(host);
      return !!p && region.some(function (nd) { return p.has(nd); });
    }
    function caretIn(host, region) {
      var s = window.getSelection();
      if (!s || !s.rangeCount || !host.contains(s.anchorNode)) return false;
      var n = s.anchorNode;
      return region.some(function (x) { return x === n || x.contains(n); });
    }
    function finish(host, changed) {
      busy = false;
      if (obs) obs.takeRecords();
      if (changed) after(host);
    }

    /* ── normal queue: bulk inserts and programmatic updates, skipping regions you are typing in ── */
    function pass() {
      timer = null;
      if (!cfg.auto || blocked()) { dirty.length = 0; return; }
      dirty.splice(0, 5).forEach(function (h) {
        if (!h.isConnected || h.getAttribute('contenteditable') !== 'true') return;
        var regs = regionsOf(h), ch = false;
        busy = true;
        for (var i = regs.length - 1; i >= 0; i--) {
          if (isPending(h, regs[i])) continue;
          try { if (replaceRegion(regs[i])) ch = true; } catch (e) {}
        }
        finish(h, ch);
      });
      if (dirty.length) timer = setTimeout(pass, 30);
    }

    /* ── priority queue: regions you typed in, applied after you left them, closed them and were idle 3 s ── */
    function ppass() {
      ptimer = null;
      if (!cfg.auto || blocked()) { pend.clear(); return; }
      var now = Date.now();
      pend.forEach(function (nodes, h) {
        if (!h.isConnected) { pend.delete(h); return; }
        nodes.forEach(function (ts, nd) { if (!nd.isConnected || nd.parentNode !== h) nodes.delete(nd); });
        if (!nodes.size) { pend.delete(h); return; }
        var regs = regionsOf(h), ch = false, seenNodes = new Set();
        busy = true;
        for (var i = regs.length - 1; i >= 0; i--) {
          var reg = regs[i], ts = 0, has = false;
          reg.forEach(function (nd) { if (nodes.has(nd)) { has = true; seenNodes.add(nd); ts = Math.max(ts, nodes.get(nd)); } });
          if (!has) continue;
          if (caretIn(h, reg) || now - ts < IDLE) continue;
          if (!closed(linesOf(reg).join('\n'))) continue;
          try { if (replaceRegion(reg)) ch = true; } catch (e) {}
          reg.forEach(function (nd) { nodes.delete(nd); });
        }
        nodes.forEach(function (ts, nd) { if (!seenNodes.has(nd)) nodes.delete(nd); });
        if (!nodes.size) pend.delete(h);
        finish(h, ch);
      });
      if (pend.size) ptimer = setTimeout(ppass, 500);
    }
    function touch(host, node) {
      var m = pend.get(host); if (!m) { m = new Map(); pend.set(host, m); }
      m.set(node, Date.now());
      if (!ptimer) ptimer = setTimeout(ppass, 500);
    }

    ea.addEventListener('beforeinput', function (e) {
      var it = e.inputType || '', d = e.data;
      if (it === 'insertCompositionText' || it === 'insertParagraph' || it === 'insertLineBreak' || it.indexOf('delete') === 0 || (it === 'insertText' && (d == null || d.length <= 1))) {
        typing = true; setTimeout(function () { typing = false; }, 0);
      }
    }, true);
    ea.addEventListener('input', function (e) {
      if (busy || !cfg.auto || blocked()) return;
      var host = hostOf(e.target); if (!host) return;
      var it = e.inputType || '', d = e.data;
      var key = it === 'insertCompositionText' || it === 'insertParagraph' || it === 'insertLineBreak' || it.indexOf('delete') === 0 || (it === 'insertText' && (d == null || d.length <= 1));
      var s = window.getSelection();
      if (key) {
        if (s && s.rangeCount) { var nd = topOf(s.anchorNode, host); if (nd) touch(host, nd); }
      } else if (!e.isComposing) { mark(host); if (!timer) timer = setTimeout(pass, 120); }
    }, true);
    document.addEventListener('selectionchange', function () {          // moving inside a region you typed in counts as interacting
      if (!pend.size) return;
      var s = window.getSelection();
      if (!s || !s.rangeCount) return;
      var n = s.anchorNode, now = Date.now();
      pend.forEach(function (nodes, h) {
        if (!h.contains(n)) return;
        var nd = topOf(n, h);
        if (nd && nodes.has(nd)) nodes.set(nd, now);
      });
    });

    obs = new MutationObserver(function (muts) {
      if (busy || typing || !cfg.auto || blocked()) return;               // keystrokes go to the priority queue instead
      muts.forEach(function (m) {
        if (m.type === 'childList' && (m.target === ea || (m.target.classList && m.target.classList.contains('page')))) {
          [].forEach.call(m.addedNodes, function (nd) {
            if (nd.nodeType !== 1) return;
            if (nd.matches && nd.matches('.page-content')) mark(nd);
            else if (nd.querySelectorAll) [].forEach.call(nd.querySelectorAll('.page-content'), mark);
          });
        } else mark(pageOf(m.target));
      });
      if (dirty.length) { clearTimeout(timer); timer = setTimeout(pass, 400); }
    });
    obs.observe(ea, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['contenteditable'] });
  })();

  window.SCMarkdown = {
    toggleDropdown: toggleDropdown,
    openSettings: openSettings,
    convert: convertNow,
    convertText: function (md, o) { return convert(md, o); },
    setAuto: function (v) { cfg.auto = !!v; save(); syncUi(); },
    isAuto: function () { return cfg.auto; },
    setAll: setAll,
    reset: reset
  };
})();

