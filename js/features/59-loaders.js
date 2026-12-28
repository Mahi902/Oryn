/* SCLoaders: pick the loading screen animation (verified users). Default is baked into the editor;
   the others come from data/json/loaders.json and are applied at boot by the script in sceditor.html */
window.SCLoaders = (function () {
  var KEY = 'sc-loader-design', URL_ = 'data/json/loaders.json';
  var list = null, panel = null, failed = false, cur = '';
  try { cur = localStorage.getItem(KEY) || ''; } catch (e) {}
  var svg = function (d) { return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>'; };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  function card(id, name) {
    return '<button class="stg-card' + (id === cur ? ' on' : '') + '" data-id="' + esc(id) + '"><span class="stg-tick">' + svg('M5 12l5 5 9-10') + '</span>' +
      '<span class="stg-stage"><span class="sl-prev" data-l="' + esc(id) + '"><span class="loader-container"><span class="loader-beam"></span></span></span></span>' +
      '<span class="stg-meta"><b>' + esc(name) + '</b></span></button>';
  }
  function styleFor(d) {
    var at = '.sl-prev[data-l="' + d.id + '"]';
    return d.css.split('$dark').join('html.dark ' + at).split('$').join(at);
  }
  function render() {
    var s = document.getElementById('scLoaderPrev');
    if (!s) { s = document.createElement('style'); s.id = 'scLoaderPrev'; document.head.appendChild(s); }
    s.textContent = '.sl-prev{width:100%;display:flex;justify-content:center;padding:0 16px}.sl-prev .loader-container,.sl-prev .loader-beam{display:block}' +
      '.sl-prev[data-l="optical-fiber"] .loader-container{zoom:.45}' + (list || []).map(styleFor).join('\n');
    panel.querySelector('.stg-scroll').innerHTML = '<div class="stg-grid">' + card('', 'Default') +
      (list || []).map(function (d) { return card(d.id, d.name); }).join('') + '</div>' +
      (list ? '' : '<div class="stg-msg">' + (failed ? 'Could not load more animations.<br><button data-a="retry">Retry</button>' : 'Loading animations…') + '</div>');
  }
  function load() {
    failed = false;
    fetch(URL_).then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (j) { list = j.designs; }, function () { failed = true; })
      .then(function () { if (panel.classList.contains('open')) render(); });
  }
  function set(id) {
    cur = id;
    try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch (e) {}
    render();
    var d = (list || []).filter(function (x) { return x.id === id; })[0];
    if (typeof showToast === 'function') showToast('Loading screen: ' + (d ? d.name : 'Default'), 'info');
  }
  function build() {
    if (panel) return;
    if (window.SCToggles) SCToggles.css();   // same shell as the Toggles panel
    panel = document.createElement('div'); panel.id = 'scLoadersPanel';
    panel.innerHTML = '<div class="stg-box" role="dialog" aria-label="Loading animation"><div class="stp-body"><div class="stp-head">' +
      '<button class="stp-x" style="margin:0" data-a="back" aria-label="Back">' + svg('M19 12H5M11 18l-6-6 6-6') + '</button>Loading animation' +
      '<button class="stp-x" data-a="close" aria-label="Close">' + svg('M6 6l12 12M18 6L6 18') + '</button></div></div><div class="stg-scroll"></div></div>';
    panel.addEventListener('click', function (e) {
      if (e.target === panel) return close();
      var a = e.target.closest('[data-a]');
      if (a) {
        if (a.dataset.a === 'retry') { load(); render(); return; }
        close(); if (a.dataset.a === 'back' && window.SCTheme) setTimeout(SCTheme.open, 230); return;
      }
      var k = e.target.closest('.stg-card'); if (k) set(k.dataset.id);
    });
    document.body.appendChild(panel);
  }
  function open() {
    if (!window.SCTheme || !SCTheme.verified()) return;
    SCTheme.close(); build(); render(); if (!list) load();
    panel.classList.add('open'); requestAnimationFrame(function () { requestAnimationFrame(function () { panel.classList.add('vis'); }); });
  }
  function close() {
    if (!panel || !panel.classList.contains('open')) return;
    panel.classList.remove('vis'); setTimeout(function () { panel.classList.remove('open'); }, 200);
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  return { open: open, close: close };
})();
