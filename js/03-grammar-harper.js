
/* ═══════════════════════════════════════════════════════
   HARPER GRAMMAR CHECKER
═══════════════════════════════════════════════════════ */
AW.grammarCheck = false;
AW.grammarTimer = null;

async function toggleGrammarCheck(on) {
  AW.grammarCheck = on;
  const fixBtn = document.getElementById('awFixGrammarBtn');
  
  if (on) {
    fixBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:13px;animation:spin 1s linear infinite">refresh</span>Loading engine...';
    await window.HarperEngine.init();
    fixBtn.disabled = false;
    fixBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:13px;">spellcheck</span>Fix All';
    runGrammarCheck();
  } else {
    clearGrammarHighlights();
    fixBtn.disabled = true;
  }
}

function clearGrammarHighlights() {
  document.querySelectorAll('#editorArea .page-content .grammar-error').forEach(el => {
    const parent = el.parentNode;
    if (parent) { parent.replaceChild(document.createTextNode(el.textContent), el); parent.normalize(); }
  });
  hideGrammarSugBox();
}

async function runGrammarCheck() {
  if (!AW.grammarCheck || !window.HarperEngine || !window.HarperEngine.isLoaded) return;

  // When assistive writing panel is open, auto-fix immediately after highlighting
  const autoFix = AW.autoAssist;

  const pages = [...document.querySelectorAll('#editorArea .page-content')];
  for (const pc of pages) {
    // Save cursor context
    const savedCursor = saveCursorPosition(pc);
    
    // Clear existing to prevent infinite wrapping
    pc.querySelectorAll('.grammar-error').forEach(el => {
      const parent = el.parentNode;
      if (parent) parent.replaceChild(document.createTextNode(el.textContent), el);
    });
    pc.normalize();

    // Only scan raw text nodes to avoid destroying HTML structure
    const walker = document.createTreeWalker(pc, NodeFilter.SHOW_TEXT, {
      acceptNode: n => {
        const p = n.parentNode;
        if (!p || p.tagName === 'SCRIPT' || p.tagName === 'STYLE') return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const textNodes = [];
    let node;
    while (node = walker.nextNode()) textNodes.push(node);

    for (const tn of textNodes) {
      const text = tn.nodeValue;
      if (!text.trim() || text.length < 3) continue;
      
      try {
        const lints = await window.HarperEngine.linter.lint(text);
        if (lints && lints.length > 0) {
          const frag = document.createDocumentFragment();
          const sortedLints = [...lints].sort((a, b) => a.span().start - b.span().start);
          
          let lastIdx = 0;
          for (const lint of sortedLints) {
            const span = lint.span();
            if (span.start >= lastIdx) {
              frag.appendChild(document.createTextNode(text.substring(lastIdx, span.start)));
              
              const errSpan = document.createElement('span');
              errSpan.className = 'grammar-error';
              errSpan.textContent = text.substring(span.start, span.end);
              
              const suggestions = Array.from(lint.suggestions()).map(s => s.get_replacement_text() || '(Remove)');
              errSpan.dataset.message = lint.message();
              errSpan.dataset.suggestions = JSON.stringify(suggestions);
              
              errSpan.addEventListener('click', e => { 
                e.stopPropagation(); 
                showGrammarSuggestions(errSpan, e.clientX, e.clientY); 
              });
              
              frag.appendChild(errSpan);
              lastIdx = span.end;
            }
          }
          if (lastIdx < text.length) frag.appendChild(document.createTextNode(text.substring(lastIdx)));
          tn.parentNode.replaceChild(frag, tn);
        }
      } catch(e) { console.error('Lint error:', e); }
    }

    restoreCursorPosition(pc, savedCursor);
  }

  // Auto-fix: immediately apply top suggestion to every highlighted error
  if (autoFix) {
    const errSpans = document.querySelectorAll('#editorArea .page-content .grammar-error');
    let fixCount = 0;
    errSpans.forEach(span => {
      const suggestions = JSON.parse(span.dataset.suggestions || '[]');
      if (suggestions.length > 0) {
        const fix = suggestions[0] === '(Remove)' ? '' : suggestions[0];
        span.replaceWith(document.createTextNode(fix));
        fixCount++;
      } else {
        span.replaceWith(document.createTextNode(span.textContent));
      }
    });
    if (fixCount > 0) {
      scheduleAutoSave();
    }
  }
}

function showGrammarSuggestions(spanEl, x, y) {
  let box = document.getElementById('grammarSugBox');
  if (!box) {
    box = document.createElement('div');
    box.id = 'grammarSugBox';
    document.body.appendChild(box);
  }
  box.innerHTML = '';
  
  const message = spanEl.dataset.message;
  const suggestions = JSON.parse(spanEl.dataset.suggestions || "[]");
  
  const header = document.createElement('div');
  header.className = 'gs-header';
  header.innerHTML = `<i class="bi bi-info-circle"></i> ${esc(message)}`;
  box.appendChild(header);

  if (suggestions.length === 0) {
    const el = document.createElement('div');
    el.className = 'gs-item';
    el.style.color = '#888';
    el.textContent = 'No quick fixes available';
    box.appendChild(el);
  } else {
    suggestions.forEach(sugText => {
      const el = document.createElement('div');
      el.className = 'gs-item';
      el.innerHTML = `<i class="bi bi-stars"></i> ${esc(sugText)}`;
      el.addEventListener('click', () => {
        spanEl.replaceWith(document.createTextNode(sugText === "(Remove)" ? "" : sugText));
        hideGrammarSugBox();
        if (AW.grammarCheck) setTimeout(() => runGrammarCheck(), 50);
        scheduleAutoSave();
      });
      box.appendChild(el);
    });
  }
  
  box.classList.add('open');
  positionPopup(box, x, y + 12); // Using your existing safe positioning logic
}

function hideGrammarSugBox() {
  const box = document.getElementById('grammarSugBox');
  if (box) box.classList.remove('open');
}

async function runGrammarFixAll() {
  if (!window.HarperEngine || !window.HarperEngine.isLoaded) return;
  
  const errSpans = document.querySelectorAll('#editorArea .page-content .grammar-error');
  if (errSpans.length === 0) {
    showToast('No grammar issues found', 'info');
    return;
  }

  let fixCount = 0;
  errSpans.forEach(span => {
    const suggestions = JSON.parse(span.dataset.suggestions || "[]");
    if (suggestions.length > 0) {
      const firstSug = suggestions[0];
      span.replaceWith(document.createTextNode(firstSug === "(Remove)" ? "" : firstSug));
      fixCount++;
    } else {
      // Un-wrap ones that have no automated fix available
      span.replaceWith(document.createTextNode(span.textContent));
    }
  });
  
  if (fixCount > 0) {
    showToast(`Fixed ${fixCount} grammar/style issues`, 'success');
    scheduleAutoSave();
    if (AW.grammarCheck) setTimeout(() => runGrammarCheck(), 100);
  } else {
    showToast('Could not auto-fix issues. Manual review required.', 'info');
  }
}
