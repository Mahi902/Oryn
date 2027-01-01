/* New Year loading screen: January 1-3 of any year (device date) shows a random wish above the
   loader, with fireworks behind it. Wishes live in data/text/newyearwish.txt, one per line.
   Loaded right after #loadingScreen so it appears with the first paint. */
(function () {
  var now = new Date(), screen = document.getElementById('loadingScreen');
  if (!screen || now.getMonth() !== 0 || now.getDate() > 3) return;
  if (document.documentElement.classList.contains('sc-fast')) return;

  var css = document.createElement('style');
  css.textContent =
    '#scWish{position:relative;margin:0;max-width:480px;min-height:1.4em;text-align:center;font-size:20px;font-weight:700;line-height:1.4;color:#1a2230;opacity:0;transition:opacity .4s ease}' +
    '#scWish.show{opacity:1}html.dark #scWish{color:#fff}' +
    '#scFireworks{position:absolute;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none}';
  document.head.appendChild(css);

  var wish = document.createElement('p');
  wish.id = 'scWish';
  screen.insertBefore(wish, screen.querySelector('.loader-container'));
  function show(text) { wish.textContent = text; wish.classList.add('show'); }
  fetch('data/text/newyearwish.txt')
    .then(function (r) { if (!r.ok) throw 0; return r.text(); })
    .then(function (t) {
      var list = t.split(/\r?\n/).map(function (x) { return x.trim(); }).filter(function (x) { return x && x[0] !== '#'; });
      if (!list.length) throw 0;
      show(list[Math.floor(Math.random() * list.length)]);
    })
    .catch(function () { show('Happy New Year, friend'); });

  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var canvas = document.createElement('canvas');
  canvas.id = 'scFireworks';
  canvas.setAttribute('aria-hidden', 'true');
  screen.appendChild(canvas);
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var HUES = [4, 38, 48, 145, 205, 265, 325];
  var sparks = [], rockets = [], next = 0, last = 0, w = 0, h = 0;
  function size() {
    var d = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * d; canvas.height = h * d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
  }
  function launch() {
    /* burst in the top or bottom third, so the wish and loader stay readable */
    var y = Math.random() < .75 ? h * (.1 + Math.random() * .25) : h * (.68 + Math.random() * .14);
    rockets.push({ x: w * (.15 + Math.random() * .7), y: h, ty: y, hue: HUES[Math.floor(Math.random() * HUES.length)] });
  }
  function burst(r) {
    for (var i = 0; i < 46; i++) {
      var a = i / 46 * Math.PI * 2, v = 60 + Math.random() * 110;
      sparks.push({ x: r.x, y: r.ty, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, hue: r.hue });
    }
  }
  function line(x1, y1, x2, y2, color) {
    ctx.strokeStyle = color; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  function frame(t) {
    if (screen.style.display === 'none' || !screen.isConnected) { window.removeEventListener('resize', size); return; }
    var dt = Math.min((t - (last || t)) / 1000, .05);
    last = t;
    var light = document.documentElement.classList.contains('dark') ? 65 : 48;
    ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    if (t >= next) { launch(); next = t + 320 + Math.random() * 300; }
    rockets = rockets.filter(function (r) {
      r.y -= h * 1.9 * dt;
      if (r.y <= r.ty) { burst(r); return false; }
      line(r.x, r.y, r.x, r.y + 14, 'hsl(' + r.hue + ',90%,' + light + '%)');
      return true;
    });
    sparks = sparks.filter(function (p) {
      p.life -= dt * .9;
      if (p.life <= 0) return false;
      p.vx *= 1 - 1.6 * dt; p.vy = p.vy * (1 - 1.6 * dt) + 90 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      line(p.x, p.y, p.x - p.vx * .06, p.y - p.vy * .06, 'hsla(' + p.hue + ',90%,' + light + '%,' + p.life + ')');
      return true;
    });
    requestAnimationFrame(frame);
  }
  size();
  window.addEventListener('resize', size);
  launch(); launch();
  requestAnimationFrame(frame);
})();
