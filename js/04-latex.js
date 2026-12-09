
// ══════════════════════════════════════════════════════
//  FULL LATEX FUNCTIONALITY  (KaTeX-based)
// ══════════════════════════════════════════════════════

/* ── Symbol Palette Data ── */
const LATEX_SYMBOLS = {
  'Greek': [
    ['\\alpha','α'],['\\beta','β'],['\\gamma','γ'],['\\delta','δ'],['\\epsilon','ε'],
    ['\\zeta','ζ'],['\\eta','η'],['\\theta','θ'],['\\iota','ι'],['\\kappa','κ'],
    ['\\lambda','λ'],['\\mu','μ'],['\\nu','ν'],['\\xi','ξ'],['\\pi','π'],
    ['\\rho','ρ'],['\\sigma','σ'],['\\tau','τ'],['\\upsilon','υ'],['\\phi','φ'],
    ['\\chi','χ'],['\\psi','ψ'],['\\omega','ω'],
    ['\\Gamma','Γ'],['\\Delta','Δ'],['\\Theta','Θ'],['\\Lambda','Λ'],['\\Xi','Ξ'],
    ['\\Pi','Π'],['\\Sigma','Σ'],['\\Phi','Φ'],['\\Psi','Ψ'],['\\Omega','Ω'],
  ],
  'Operators': [
    ['\\pm','±'],['\\mp','∓'],['\\times','×'],['\\div','÷'],['\\cdot','·'],
    ['\\circ','∘'],['\\bullet','•'],['\\oplus','⊕'],['\\otimes','⊗'],['\\ominus','⊖'],
    ['\\cap','∩'],['\\cup','∪'],['\\setminus','∖'],['\\subset','⊂'],['\\supset','⊃'],
    ['\\subseteq','⊆'],['\\supseteq','⊇'],['\\in','∈'],['\\notin','∉'],['\\emptyset','∅'],
    ['\\wedge','∧'],['\\vee','∨'],['\\neg','¬'],['\\forall','∀'],['\\exists','∃'],
  ],
  'Relations': [
    ['\\leq','≤'],['\\geq','≥'],['\\neq','≠'],['\\approx','≈'],['\\equiv','≡'],
    ['\\sim','∼'],['\\simeq','≃'],['\\cong','≅'],['\\propto','∝'],['\\perp','⊥'],
    ['\\parallel','∥'],['\\ll','≪'],['\\gg','≫'],['\\prec','≺'],['\\succ','≻'],
    ['\\vdash','⊢'],['\\models','⊨'],['\\mid','∣'],['\\nmid','∤'],['\\rightarrow','→'],
    ['\\leftarrow','←'],['\\Rightarrow','⇒'],['\\Leftrightarrow','⟺'],['\\mapsto','↦'],
  ],
  'Calculus': [
    ['\\int','∫'],['\\iint','∬'],['\\iiint','∭'],['\\oint','∮'],
    ['\\sum','∑'],['\\prod','∏'],['\\coprod','∐'],['\\lim','lim'],
    ['\\inf','inf'],['\\sup','sup'],['\\max','max'],['\\min','min'],
    ['\\partial','∂'],['\\nabla','∇'],['\\infty','∞'],['\\hbar','ℏ'],
    ['\\frac{d}{dx}','d/dx'],['\\frac{\\partial}{\\partial x}','∂/∂x'],
    ['\\sqrt{x}','√x'],['\\sqrt[n]{x}','ⁿ√x'],
  ],
  'Structures': [
    ['\\frac{a}{b}','a/b'],['\\dfrac{a}{b}','a/b'],['\\binom{n}{k}','C(n,k)'],
    ['\\overline{x}','x̄'],['\\hat{x}','x̂'],['\\vec{x}','x⃗'],['\\dot{x}','ẋ'],['\\ddot{x}','ẍ'],
    ['\\tilde{x}','x̃'],['\\bar{x}','x̄'],['\\acute{x}','x́'],['\\grave{x}','x̀'],
    ['x^{2}','x²'],['x_{i}','xᵢ'],['x^{n}_{i}','xᵢⁿ'],
    ['\\left(\\right)','( )'],['\\left[\\right]','[ ]'],['\\left\\{\\right\\}','{ }'],
    ['\\left|\\right|','| |'],['\\left\\|\\right\\|','‖ ‖'],
    ['\\begin{matrix}a&b\\\\c&d\\end{matrix}','matrix'],
    ['\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}','pmatrix'],
    ['\\begin{vmatrix}a&b\\\\c&d\\end{vmatrix}','vmatrix'],
  ],
  'Fonts': [
    ['\\mathbb{R}','ℝ'],['\\mathbb{C}','ℂ'],['\\mathbb{N}','ℕ'],['\\mathbb{Z}','ℤ'],['\\mathbb{Q}','ℚ'],
    ['\\mathcal{F}','𝓕'],['\\mathcal{L}','𝓛'],['\\mathcal{H}','𝓗'],['\\mathcal{O}','𝓞'],
    ['\\mathbf{v}','𝐯'],['\\mathit{x}','𝑥'],['\\mathrm{d}','d'],
    ['\\text{text}','text'],['\\boldsymbol{x}','𝒙'],
  ],
  'Misc': [
    ['\\ldots','…'],['\\cdots','⋯'],['\\vdots','⋮'],['\\ddots','⋱'],
    ['\\prime','′'],['\\dagger','†'],['\\ddagger','‡'],['\\star','⋆'],['\\ast','∗'],
    ['\\therefore','∴'],['\\because','∵'],['\\angle','∠'],['\\triangle','△'],
    ['\\square','□'],['\\Diamond','◇'],['\\langle','⟨'],['\\rangle','⟩'],
    ['\\ell','ℓ'],['\\wp','℘'],['\\Re','ℜ'],['\\Im','ℑ'],
    ['\\LaTeX','LaTeX'],['\\TeX','TeX'],
  ],
};

let _latexMode = 'inline';       // 'inline' | 'block'
let _latexEditEl = null;          // element being edited (click-to-edit)
let _latexSavedRange = null;      // saved caret before opening modal
let _latexCurrentPalCat = 'Greek';
let _latexColor = null;           // null = inherit (default black), or hex string

const LATEX_COLOR_PRESETS = [
  null,         // "none" / inherit
  '#000000',    // black
  '#1976d2',    // blue
  '#d32f2f',    // red
  '#388e3c',    // green
  '#f57c00',    // orange
  '#7b1fa2',    // purple
  '#0097a7',    // teal
  '#c2185b',    // pink
];

/* ── Save/restore caret ── */
function latexSaveRange() {
  const sel = window.getSelection();
  if (sel && sel.rangeCount) {
    _latexSavedRange = sel.getRangeAt(0).cloneRange();
  }
}
function latexRestoreRange() {
  if (!_latexSavedRange) return;
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(_latexSavedRange);
}

/* ── Open / close modal ── */
function openLatexModal(editEl) {
  _latexEditEl = editEl || null;
  if (!editEl) latexSaveRange();
  openMdl('latexMdl');
  // Populate palette tabs once
  _buildLatexPalette();
  // Build color presets once
  _buildLatexColorPresets();
  _buildLatexTemplates();
  const _ss = document.getElementById('latexSymSearch'); if (_ss) _ss.value = '';
  _showLatexPalCat(_latexCurrentPalCat);
  if (window.SCFlow) SCFlow.togglePreview('latexMdl', false);
  // Pre-fill if editing existing formula
  const inp = document.getElementById('latexInput');
  if (editEl) {
    const src = editEl.dataset.latexSrc || '';
    const isBlock = editEl.classList.contains('latex-block');
    setLatexMode(isBlock ? 'block' : 'inline');
    inp.value = src;
    // Restore color
    const savedColor = editEl.dataset.latexColor || null;
    setLatexColor(savedColor, savedColor);
  } else {
    inp.value = '';
    setLatexMode('inline');
    setLatexColor(null, null); // reset to default
  }
  renderLatexPreview();
  setTimeout(() => inp.focus(), 50);
}

function closeLatexModal() {
  closeMdl('latexMdl');
  _latexEditEl = null;
}

/* ── Small DOM helpers for the modal ── */
function _lxIcon(name) {
  const s = document.createElement('span');
  s.className = 'material-symbols-outlined';
  s.textContent = name;
  return s;
}

/* ── Example formulas ── */
const LATEX_TEMPLATES = [
  ['Fraction',  '\\frac{a}{b}'],
  ['Quadratic', 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}'],
  ['Integral',  '\\int_{a}^{b} f(x)\\,dx'],
  ['Sum',       '\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}'],
  ['Limit',     '\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1'],
  ['Matrix',    '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}'],
  ['Euler',     'e^{i\\pi} + 1 = 0'],
];

function _buildLatexTemplates() {
  const box = document.getElementById('latexTemplates');
  if (!box || box.children.length) return;
  LATEX_TEMPLATES.forEach(([label, src]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lx-chip';
    b.textContent = label;
    b.title = src;
    b.onclick = () => _insertLatexSymbol(src);
    box.appendChild(b);
  });
}

function latexClearInput() {
  const inp = document.getElementById('latexInput');
  inp.value = '';
  renderLatexPreview();
  inp.focus();
}

/* ── Colour ── */
function _buildLatexColorPresets() {
  const container = document.getElementById('latexColorPresets');
  if (container.children.length) return; // already built
  LATEX_COLOR_PRESETS.forEach(color => {
    const btn = document.createElement('button');
    btn.type = 'button';
    if (color === null) {
      btn.className = 'lx-sw none';
      btn.title = 'Default (inherit)';
    } else {
      btn.className = 'lx-sw';
      btn.style.background = color;
      btn.title = color;
    }
    btn.dataset.color = color || '';
    btn.onclick = () => setLatexColor(color, color);
    container.appendChild(btn);
  });
}

function setLatexColor(color, customInputVal) {
  _latexColor = color;
  document.querySelectorAll('#latexColorPresets .lx-sw').forEach(btn => {
    btn.classList.toggle('on', (btn.dataset.color || null) === (color || null));
  });
  const customInp = document.getElementById('latexCustomColor');
  if (customInp && color && color !== customInputVal) customInp.value = color;
  renderLatexPreview();
}

/* ── Display mode ── */
function setLatexMode(mode) {
  _latexMode = mode;
  document.getElementById('latexModeInline').classList.toggle('on', mode === 'inline');
  document.getElementById('latexModeBlock').classList.toggle('on', mode === 'block');
  renderLatexPreview();
}

/* ── Symbol palette (category tabs + search) ── */
function _buildLatexPalette() {
  const tabsEl = document.getElementById('latexPalTabs');
  if (tabsEl.children.length) return; // already built
  Object.keys(LATEX_SYMBOLS).forEach(cat => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lx-chip' + (cat === _latexCurrentPalCat ? ' on' : '');
    btn.textContent = cat;
    btn.dataset.cat = cat;
    btn.onclick = () => {
      const s = document.getElementById('latexSymSearch');
      if (s) s.value = '';
      _showLatexPalCat(cat);
    };
    tabsEl.appendChild(btn);
  });
  _showLatexPalCat(_latexCurrentPalCat);
}

function _renderLatexSyms(list) {
  const grid = document.getElementById('latexPalGrid');
  grid.innerHTML = '';
  if (!list.length) {
    const e = document.createElement('div');
    e.className = 'lx-empty';
    e.textContent = 'No matching symbols';
    grid.appendChild(e);
    return;
  }
  list.forEach(([cmd, preview]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lx-sym';
    btn.title = cmd;
    try {
      if (window.katex) {
        const span = document.createElement('span');
        katex.render(cmd.replace(/\\text\{.*?\}/, '\\text{abc}'), span, { throwOnError: false, displayMode: false });
        btn.appendChild(span);
      } else {
        btn.textContent = preview;
      }
    } catch (e) { btn.textContent = preview; }
    btn.onclick = () => _insertLatexSymbol(cmd);
    grid.appendChild(btn);
  });
}

function _showLatexPalCat(cat) {
  _latexCurrentPalCat = cat;
  document.querySelectorAll('#latexPalTabs .lx-chip').forEach(t => {
    t.classList.toggle('on', t.dataset.cat === cat);
  });
  _renderLatexSyms(LATEX_SYMBOLS[cat] || []);
}

function latexSymSearch(q) {
  q = (q || '').trim().toLowerCase();
  if (!q) { _showLatexPalCat(_latexCurrentPalCat); return; }
  document.querySelectorAll('#latexPalTabs .lx-chip').forEach(t => t.classList.remove('on'));
  const hits = [];
  Object.values(LATEX_SYMBOLS).forEach(list => list.forEach(item => {
    if (item[0].toLowerCase().includes(q) || String(item[1]).toLowerCase().includes(q)) hits.push(item);
  }));
  _renderLatexSyms(hits.slice(0, 90));
}

function _insertLatexSymbol(cmd) {
  const inp = document.getElementById('latexInput');
  const start = inp.selectionStart, end = inp.selectionEnd;
  inp.value = inp.value.slice(0, start) + cmd + inp.value.slice(end);
  const pos = start + cmd.length;
  inp.setSelectionRange(pos, pos);
  inp.focus();
  renderLatexPreview();
}

/* ── Live preview ── */
function renderLatexPreview() {
  const src = document.getElementById('latexInput').value.trim();
  const preview = document.getElementById('latexPreview');
  const errEl = document.getElementById('latexPreviewError');
  const label = document.getElementById('latexPreviewLabel');
  const isBlock = _latexMode === 'block';
  if (label) label.textContent = isBlock ? 'Block · centred on its own line' : 'Inline · sits within a line of text';

  const placeholder = (icon, text) => {
    preview.textContent = '';
    preview.style.color = '';
    const ph = document.createElement('span');
    ph.className = 'lx-ph';
    ph.appendChild(_lxIcon(icon));
    ph.appendChild(document.createTextNode(text));
    preview.appendChild(ph);
  };
  const showError = msg => {
    errEl.textContent = '';
    if (!msg) return;
    errEl.appendChild(_lxIcon('error'));
    const t = document.createElement('span');
    t.textContent = msg;
    errEl.appendChild(t);
  };

  if (!src) { placeholder('functions', 'Your formula will appear here'); showError(''); return; }
  if (!window.katex) {
    preview.textContent = src;
    showError('KaTeX not yet loaded — preview unavailable.');
    return;
  }
  try {
    katex.render(src, preview, {
      throwOnError: true,
      displayMode: isBlock,
      macros: { "\\RR": "\\mathbb{R}" },
    });
    preview.style.color = _latexColor || '';
    showError('');
  } catch (e) {
    placeholder('error', 'Invalid formula');
    showError(e.message.replace(/KaTeX parse error: /, '').slice(0, 140));
  }
}

/* Ctrl/Cmd + Enter inserts straight from the editor */
(function () {
  const inp = document.getElementById('latexInput');
  if (!inp) return;
  inp.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      insertLatexFormula();
    }
  });
})();

/* ── Insert formula into document ── */
function insertLatexFormula() {
  const src = document.getElementById('latexInput').value.trim();
  if (!src) { closeLatexModal(); return; }
  if (!window.katex) { showToast('KaTeX not loaded yet — please wait a moment', 'error'); return; }

  // Build wrapper element
  const wrapper = document.createElement(_latexMode === 'block' ? 'div' : 'span');
  wrapper.className = _latexMode === 'block' ? 'latex-block' : 'latex-inline';
  wrapper.dataset.latexSrc = src;
  wrapper.dataset.latexColor = _latexColor || '';
  if (_latexColor) wrapper.style.color = _latexColor;
  wrapper.contentEditable = 'false';
  wrapper.title = 'Click to edit formula';
  wrapper.addEventListener('click', (e) => {
    e.stopPropagation();
    openLatexModal(wrapper);
  });

  try {
    katex.render(src, wrapper, {
      throwOnError: false,
      displayMode: _latexMode === 'block',
      macros: { "\\RR": "\\mathbb{R}" },
    });
  } catch(e) {
    wrapper.textContent = src;
  }

  if (_latexEditEl) {
    // Replace existing formula
    _latexEditEl.parentNode.replaceChild(wrapper, _latexEditEl);
  } else {
    // Insert at caret
    latexRestoreRange();
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      if (_latexMode === 'block') {
        // For block, ensure it's on its own line
        range.insertNode(document.createElement('br'));
        range.insertNode(wrapper);
        range.insertNode(document.createElement('br'));
      } else {
        range.insertNode(wrapper);
        // Add a space after inline formula for easier typing
        const space = document.createTextNode('\u200B');
        wrapper.after(space);
        range.setStartAfter(space);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } else {
      // Fallback: append to last active page
      const pages = document.querySelectorAll('#editorArea .page-content');
      if (pages.length) pages[pages.length - 1].appendChild(wrapper);
    }
  }

  closeLatexModal();
  showToast('Formula inserted', 'success');
}

/* ── Auto-render any raw \( \) or $$ in pasted content ── */
function latexRenderAll() {
  if (!window.katex || !window.renderMathInElement) return;
  document.querySelectorAll('#editorArea .page-content').forEach(el => {
    renderMathInElement(el, {
      delimiters: [
        {left: '$$', right: '$$', display: true},
        {left: '\\[', right: '\\]', display: true},
        {left: '$', right: '$', display: false},
        {left: '\\(', right: '\\)', display: false},
      ],
      throwOnError: false,
    });
  });
  // Re-attach click handlers to any auto-rendered formulas
  document.querySelectorAll('.katex-display, .katex').forEach(el => {
    if (!el.closest('[data-latex-src]') && !el._latexClick) {
      el._latexClick = true;
      el.style.cursor = 'pointer';
      el.title = 'Click to edit formula';
    }
  });
}

/* ── Close on backdrop click ── */
document.getElementById('latexMdl').addEventListener('click', function(e) {
  if (e.target === this) closeLatexModal();
});

/* ── Keyboard shortcut: Ctrl+Shift+L ── */
document.addEventListener('keydown', function(e) {
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'L') {
    e.preventDefault();
    openLatexModal();
  }
});

/* ── Re-render after auto-render lib loads ── */
window.addEventListener('load', () => {
  setTimeout(latexRenderAll, 800);
});
