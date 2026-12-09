
var HRX_COLORS = ["#cccccc", "#888888", "#1f2937", "#e53935", "#fb8c00", "#43a047", "#1976d2", "#8e24aa"];
function hrxPaint(el, sp) {
  if (!el) return;
  const w = Math.max(1, +sp.width || 2);
  el.style.cssText = 'width:100%;opacity:' + (sp.opacity == null ? 1 : sp.opacity) + ';';
  if (sp.type === 'gradient') {
    el.style.height = w + 'px'; el.style.borderRadius = w + 'px';
    el.style.background = 'linear-gradient(' + (sp.angle || 90) + 'deg,' + sp.from + ',' + sp.to + ')';
  } else {
    el.style.height = '0'; el.style.borderTop = w + 'px ' + (sp.style || 'solid') + ' ' + sp.color;
  }
}
function hrxAccentHex() {
  try {
    var t = document.createElement('span'); t.style.color = 'var(--ui-link)'; t.style.display = 'none'; document.body.appendChild(t);
    var c = getComputedStyle(t).color; t.remove();
    var m = c.match(/[0-9.]+/g); if (!m || m.length < 3) return '#1976d2';
    return '#' + m.slice(0,3).map(function(n){ return Math.round(+n).toString(16).padStart(2,'0'); }).join('');
  } catch(e) { return '#1976d2'; }
}
function hrxSpecFromHr(hr) {
  const raw = hr.style.borderTopColor || hr.style.borderColor || '#cccccc';
  return {
    type: hr.dataset.hrColorType === 'gradient' ? 'gradient' : 'solid',
    color: (typeof rgbToHex === 'function' ? rgbToHex(raw) : raw) || '#cccccc',
    from: hr.dataset.hrGradFrom || hrxAccentHex(), to: hr.dataset.hrGradTo || '#cccccc', angle: hr.dataset.hrGradAngle || 90,
    style: hr.dataset.hrLineStyle || hr.style.borderTopStyle || 'solid',
    width: parseInt(hr.style.borderTopWidth) || 2,
    opacity: hr.style.opacity === '' ? 1 : parseFloat(hr.style.opacity)
  };
}
function hrxSyncPopup() {
  const hr = window._hrPopupTarget || (typeof _hrPopupTarget !== 'undefined' ? _hrPopupTarget : null);
  if (!hr) return;
  const sp = hrxSpecFromHr(hr);
  const ws = document.getElementById('hrWidthSlider'), wl = document.getElementById('hrWidthLbl');
  if (ws) ws.value = sp.width; if (wl) wl.textContent = sp.width + 'px';
  const colInp = document.getElementById('hrColorInp');
  if (colInp) sp.color = colInp.value;
  document.querySelectorAll('#hrPopup .hrx-sw').forEach(b => b.classList.toggle('active', b.dataset.c.toLowerCase() === sp.color.toLowerCase()));
  const fill = document.querySelector('#hrColorInp_btn .cc-swatch-fill'); if (fill) fill.style.background = sp.color;
  if (sp.type === 'gradient') {
    sp.from = document.getElementById('hrGradFrom').value; sp.to = document.getElementById('hrGradTo').value; sp.angle = document.getElementById('hrGradAngle').value;
  }
  const pill = document.getElementById('hrxPill');
  if (pill) pill.textContent = sp.type === 'gradient' ? 'Gradient' : sp.style.charAt(0).toUpperCase() + sp.style.slice(1);
  hrxPaint(document.getElementById('hrxPrevLine'), sp);
}
function hrxPickColor(c) {
  const inp = document.getElementById('hrColorInp'); if (!inp) return;
  inp.value = c; hrPopupApplyColor(); hrxSyncPopup();
}
function hrxApplyWidth(v) {
  const hr = _hrPopupTarget; document.getElementById('hrWidthLbl').textContent = v + 'px';
  if (!hr) return;
  if (!hr.style.borderTopStyle || hr.style.borderTopStyle === 'none') hr.style.borderTopStyle = hr.dataset.hrLineStyle || 'solid';
  hr.style.borderTopWidth = v + 'px';
  if (typeof scheduleAutoSave === 'function') scheduleAutoSave();
  hrxSyncPopup();
}
(function(){
  ['showHrPopup','hrPopupApplyColor','hrPopupApplyOpacity','setHrLineStyle','setHrColorType'].forEach(function(n){
    var f = window[n]; if (typeof f !== 'function') return;
    window[n] = function(){
      if (n === 'showHrPopup' && arguments[0] && !arguments[0].dataset.hrGradFrom) {
        var gf = document.getElementById('hrGradFrom'), fl = document.querySelector('#hrGradFrom_btn .cc-swatch-fill'), ac = hrxAccentHex();
        if (gf) gf.value = ac; if (fl) fl.style.background = ac;
      }
      var r = f.apply(this, arguments); try { hrxSyncPopup(); } catch(e){} return r; };
  });
})();
