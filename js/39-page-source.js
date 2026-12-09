
/* ── Page Source (v218): edit pages / .scd / .uscd as text and apply in place ── */
var psCur = 'pages';
(function () {
  const $ = id => document.getElementById(id);
  const HINTS = {
    pages: 'Raw HTML of every page. Pages are separated by the “PAGE n” comment lines — keep them to add/remove pages. Headers, footers and settings are kept.',
    scd: 'The full .scd JSON (title, settings, pages, headers, footers, meta). Paste a whole generated document here.',
    uscd: 'The .uscd file as Base64 text. Paste Base64 of a .uscd to load it; it is generated from the current document when opened.'
  };
  const PG = n => '<!-- ===== PAGE ' + n + ' ===== -->';
  const st = (t, bad) => { const e = $('psStatus'); e.textContent = t || ''; e.style.color = bad ? '#d64545' : ''; };
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = t => { t = t.replace(/^\s*data:[^,]*,/, '').replace(/\s+/g, ''); const bin = atob(t), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };

  window.openPageSource = async function () { if(!(window.SCAdmin && await SCAdmin.require())) return; openMdl('pageSrcMdl'); psMode('pages', true); };

  window.psMode = async function (m, force) {
    psCur = m;
    document.querySelectorAll('#psTabs button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    $('psHint').textContent = HINTS[m];
    const ta = $('psText'); ta.value = ''; st('Loading…');
    try {
      try { lazyHydrateAll(false); } catch (_) {}
      const data = collectData();
      if (m === 'pages') ta.value = data.pages.map((p, i) => PG(i + 1) + '\n' + p).join('\n\n');
      else if (m === 'scd') ta.value = JSON.stringify(data, null, 2);
      else {
        st('Compressing…'); await new Promise(r => setTimeout(r, 30));
        const u = await USCD.encode(data, (p, t) => st('uSCD: ' + t + ' ' + Math.round(p * 100) + '%'));
        ta.value = b64(u);
      }
      st(m === 'uscd' ? 'Current document: ' + Math.round(ta.value.length * 0.75 / 1024) + ' KB' : '');
    } catch (e) { st('Could not read the document: ' + e.message, true); }
  };

  function parsePages(t) {
    const re = /^[ \t]*<!--\s*={3,}\s*PAGE\s+\d+\s*={3,}\s*-->[ \t]*\r?\n?/gm;
    const idx = []; let m;
    while ((m = re.exec(t))) idx.push([m.index, re.lastIndex]);
    if (!idx.length) return [t.trim()];
    return idx.map((a, i) => t.slice(a[1], i + 1 < idx.length ? idx[i + 1][0] : t.length).replace(/\s+$/, ''));
  }

  window.psApply = async function () {
    const btn = $('psApplyBtn'); btn.disabled = true;
    try {
      const t = $('psText').value;
      if (!t.trim()) throw new Error('Nothing to apply');
      let data;
      if (psCur === 'scd') {
        data = JSON.parse(t);
      } else if (psCur === 'uscd') {
        st('Decoding…');
        const u = unb64(t), d = await USCD.decode(u.buffer.slice(u.byteOffset, u.byteOffset + u.length), x => st(x));
        data = await USCD.unpack(d.o, null, d.blobs);
      } else {
        try { lazyHydrateAll(false); } catch (_) {}
        data = collectData();
        const pages = parsePages(t), n = pages.length, fit = a => { a = (a || []).slice(0, n); while (a.length < n) a.push(''); return a; };
        data.pages = pages; data.headers = fit(data.headers); data.footers = fit(data.footers);
        if (data.meta) data.meta.pageCount = n;
      }
      if (!data || !Array.isArray(data.pages) || !data.pages.length) throw new Error('No pages found');
      st('Applying…'); await new Promise(r => setTimeout(r, 20));
      loadData(data);
      const ti = document.getElementById('docTitle'); if (ti && data.title) ti.value = data.title;
      try { DOC.schedule(); } catch (_) {}
      closeMdl('pageSrcMdl');
      showToast('Page source applied', 'success');
    } catch (e) { st('Error: ' + e.message, true); }
    btn.disabled = false;
  };
})();
