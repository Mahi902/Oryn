
'use strict';
const SC_EDITOR_VERSION = 258; // editor release (not the saved-file format build below)

/* ═══════════════════════════════════════════════════════
   BUILD / VERSIONING
   APP_BUILD is stamped into every saved .scd as meta.lastLoaded, so a
   future build can tell how old an incoming file is without guessing
   from its content. MIGRATION_BUILD is the build a file must be at or
   past to skip the legacy-position migration — bump it whenever a new
   migration is added that all older files need.
═══════════════════════════════════════════════════════ */
const APP_BUILD = 71;
const MIGRATION_BUILD = 70;

/* ═══════════════════════════════════════════════════════
   STATE
═══════════════════════════════════════════════════════ */
const S = {
  pageCount: 1,
  zoom: 100,
  font: 'Default',
  fonts: {},
  imgData: null,
  selImg: null,
  selField: null,
  lastRange: null,
  isResizing: false,
  isDragging: false,
  dx: {},
  pdfBlob: null,
  hasContent: false,
  ctxTable: null,
  ctxCell: null,
  lockedImgs: new Set(),
  lockedFields: new Set(),
  exportPageFilter: null, // array of 1-based page numbers to export, or null for all (used by converter tools)
  exportSilent: false,    // when true, exportImgWithOpts stores result instead of downloading
  lastImgExport: null,
  currentContextPage: null, // page element right-clicked on
  pageNumbering: {
    enabled: false,
    pages: '',
    start: 1,
    position: 'top-center',
    formats: new Set(),
    size: 11,
    color: '#888888',
    highlight: '#ffffff',
  },
};

/* Page numbering config */
const PN = S.pageNumbering;

/* ═══════════════════════════════════════════════════════
   ASSISTIVE WRITING
═══════════════════════════════════════════════════════ */
const AW = {
  open: false,
  spellCheck: false,
  wordPred: false,
  dictionary: null,
  dictLoading: false,
  dictLoaded: false,
  predTimer: null,
  spellTimer: null,
};

function toggleAssistiveWriting() {
  AW.open = !AW.open;
  document.getElementById('awDropdown').classList.toggle('open', AW.open);
  document.getElementById('awChevron').classList.toggle('open', AW.open);
}

async function loadDictionary() {
  if (AW.dictLoaded || AW.dictLoading) return;
  AW.dictLoading = true;
  const statusEl = document.getElementById('awStatus');
  statusEl.style.display = 'block';
  statusEl.textContent = 'Loading dictionary…';
  try {
    const res = await fetch('https://mahi902.github.io/Oryn/data/text/words.txt');
    const text = await res.text();
    AW.dictionary = new Set(text.split('\n').map(w => w.trim().toLowerCase()).filter(Boolean));
    AW.dictLoaded = true;
    statusEl.textContent = `${AW.dictionary.size.toLocaleString()} words loaded`;
    setTimeout(() => { statusEl.style.display = 'none'; }, 2500);
  } catch (e) {
    statusEl.textContent = 'Could not load dictionary — check network settings.';
    AW.dictLoading = false;
  }
}

function toggleSpellCheck(on) {
  AW.spellCheck = on;
  if (on) {
    loadDictionary().then(() => { if (AW.dictLoaded) runSpellCheck(); });
  } else {
    clearSpellHighlights();
  }
}

function toggleWordPrediction(on) {
  AW.wordPred = on;
  if (!on) hideWordPredBox();
  else loadDictionary();
}

/* ── Spell Check ─────────────────────────────────────── */
function isValidWord(word) {
  if (!AW.dictionary) return true;
  const w = word.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, '');
  if (!w || /^\d+$/.test(w) || w.length < 2) return true;
  return AW.dictionary.has(w);
}

function clearSpellHighlights() {
  document.querySelectorAll('#editorArea .page-content .spell-error').forEach(el => {
    const parent = el.parentNode;
    if (parent) { parent.replaceChild(document.createTextNode(el.textContent), el); parent.normalize(); }
  });
  hideSpellSugBox();
}

function runSpellCheck() {
  if (!AW.spellCheck || !AW.dictLoaded) return;
  document.querySelectorAll('#editorArea .page-content').forEach(pc => spellCheckNode(pc));
}

/* Save cursor as {node, offset} path we can re-anchor after DOM changes */
function saveCursorPosition(container) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  // Walk text nodes to get a character offset from start of container
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
  let charCount = 0;
  let node;
  while (node = walker.nextNode()) {
    if (node === range.startContainer) {
      return { offset: charCount + range.startOffset };
    }
    charCount += node.length;
  }
  return null;
}

function restoreCursorPosition(container, saved) {
  if (!saved) return;
  const sel = window.getSelection();
  if (!sel) return;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
  let charCount = 0;
  let node;
  while (node = walker.nextNode()) {
    const nodeEnd = charCount + node.length;
    if (saved.offset <= nodeEnd) {
      try {
        const range = document.createRange();
        range.setStart(node, saved.offset - charCount);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      } catch(e) {}
      return;
    }
    charCount = nodeEnd;
  }
}

function spellCheckNode(container) {
  // Only run if the container is actually in the active page
  const savedCursor = saveCursorPosition(container);

  // Clear existing highlights without normalizing yet
  container.querySelectorAll('.spell-error').forEach(el => {
    const parent = el.parentNode;
    if (parent) parent.replaceChild(document.createTextNode(el.textContent), el);
  });
  // Normalize after all replacements done
  container.normalize();

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode: n => {
      const p = n.parentNode;
      if (!p) return NodeFilter.FILTER_REJECT;
      const tag = p.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE') return NodeFilter.FILTER_REJECT;
      if (p.classList && p.classList.contains('spell-error')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  const textNodes = [];
  let node;
  while (node = walker.nextNode()) textNodes.push(node);

  textNodes.forEach(tn => {
    const text = tn.nodeValue;
    const wordRe = /\b([a-zA-Z]{2,})\b/g;
    let match, lastIdx = 0, hasError = false;
    const frag = document.createDocumentFragment();

    while ((match = wordRe.exec(text)) !== null) {
      const word = match[1];
      if (lastIdx < match.index) frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
      if (!isValidWord(word)) {
        hasError = true;
        const span = document.createElement('span');
        span.className = 'spell-error';
        span.textContent = word;
        span.dataset.misspelled = word;
        span.addEventListener('click', e => { e.stopPropagation(); showSpellSuggestions(span, word, e.clientX, e.clientY); });
        frag.appendChild(span);
      } else {
        frag.appendChild(document.createTextNode(word));
      }
      lastIdx = match.index + word.length;
    }
    if (lastIdx < text.length) frag.appendChild(document.createTextNode(text.slice(lastIdx)));
    if (hasError && frag.childNodes.length) tn.parentNode.replaceChild(frag, tn);
  });

  // Restore cursor using character-offset method — unaffected by DOM restructuring
  restoreCursorPosition(container, savedCursor);
}

/* ── Levenshtein / closest words ─────────────────────── */
function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (m === 0) return n; if (n === 0) return m;
  const prev = Array.from({length: n+1}, (_, i) => i);
  const cur = new Array(n+1).fill(0);
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = a[i-1] === b[j-1] ? prev[j-1] : 1 + Math.min(prev[j], cur[j-1], prev[j-1]);
    }
    for (let j = 0; j <= n; j++) prev[j] = cur[j];
  }
  return prev[n];
}

function getClosestWords(word, count = 5) {
  if (!AW.dictionary) return [];
  const w = word.toLowerCase();
  const len = w.length;
  const candidates = [];
  for (const dw of AW.dictionary) {
    if (Math.abs(dw.length - len) <= 2) { candidates.push(dw); if (candidates.length >= 10000) break; }
  }
  return candidates
    .map(dw => ({ word: dw, dist: levenshtein(w, dw) }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, count)
    .map(s => s.word);
}

/* ── Spell Suggestions popup ─────────────────────────── */
function showSpellSuggestions(spanEl, word, x, y) {
  const box = document.getElementById('spellSugBox');
  const header = box.querySelector('.ss-header');
  while (box.lastChild !== header) box.removeChild(box.lastChild);

  const suggestions = getClosestWords(word, 5);
  if (!suggestions.length) {
    const el = document.createElement('div'); el.className = 'ss-item'; el.textContent = 'No suggestions'; box.appendChild(el);
  } else {
    suggestions.forEach(sug => {
      const el = document.createElement('div'); el.className = 'ss-item'; el.textContent = sug;
      el.addEventListener('click', () => {
        spanEl.replaceWith(document.createTextNode(sug));
        hideSpellSugBox();
        if (AW.spellCheck) setTimeout(() => runSpellCheck(), 50);
      });
      box.appendChild(el);
    });
  }
  box.classList.add('open');
  box.style.left = x + 'px'; box.style.top = (y + 8) + 'px';
  requestAnimationFrame(() => {
    const r = box.getBoundingClientRect();
    if (r.right > window.innerWidth - 8) box.style.left = Math.max(4, window.innerWidth - r.width - 8) + 'px';
    if (r.bottom > window.innerHeight - 8) box.style.top = Math.max(4, y - r.height - 8) + 'px';
  });
}

function hideSpellSugBox() { document.getElementById('spellSugBox').classList.remove('open'); }

/* ── Auto Correct All (button) ───────────────────────── */
async function runAutoCorrectAll() {
  const btn = document.getElementById('awAutoCorrectBtn');
  if (!AW.dictLoaded) {
    btn.disabled = true;
    btn.innerHTML = '<span class="material-symbols-outlined" style="font-size:13px;animation:spin 1s linear infinite">refresh</span>Loading…';
    await loadDictionary();
    btn.disabled = false;
    btn.innerHTML = '<span class="material-symbols-outlined" style="font-size:13px;">auto_fix_high</span>Fix All';
    if (!AW.dictLoaded) return;
  }

  const pages = document.querySelectorAll('#editorArea .page-content');
  let totalFixed = 0;
  const correctedSpans = [];

  pages.forEach(pc => {
    // Collect all text nodes
    const walker = document.createTreeWalker(pc, NodeFilter.SHOW_TEXT, {
      acceptNode: n => {
        const p = n.parentNode;
        if (!p) return NodeFilter.FILTER_REJECT;
        const tag = p.tagName;
        if (tag === 'SCRIPT' || tag === 'STYLE') return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const textNodes = [];
    let node;
    while (node = walker.nextNode()) textNodes.push(node);

    textNodes.forEach(tn => {
      const text = tn.nodeValue;
      const wordRe = /\b([a-zA-Z]{2,})\b/g;
      let match, lastIdx = 0, changed = false;
      const frag = document.createDocumentFragment();

      while ((match = wordRe.exec(text)) !== null) {
        const word = match[1];
        if (lastIdx < match.index) frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));

        if (!isValidWord(word)) {
          const suggestions = getClosestWords(word, 1);
          if (suggestions.length && suggestions[0] !== word) {
            changed = true;
            totalFixed++;
            const span = document.createElement('span');
            span.className = 'spell-corrected';
            span.textContent = suggestions[0];
            frag.appendChild(span);
            correctedSpans.push(span);
          } else {
            frag.appendChild(document.createTextNode(word));
          }
        } else {
          frag.appendChild(document.createTextNode(word));
        }
        lastIdx = match.index + word.length;
      }
      if (lastIdx < text.length) frag.appendChild(document.createTextNode(text.slice(lastIdx)));

      if (changed) tn.parentNode.replaceChild(frag, tn);
    });
  });

  // Flash corrected words, then unwrap spans after 1s
  if (totalFixed > 0) {
    showToast(`Fixed ${totalFixed} spelling mistake${totalFixed !== 1 ? 's' : ''}`, 'success');
    setTimeout(() => {
      correctedSpans.forEach(span => {
        if (span.parentNode) {
          span.parentNode.replaceChild(document.createTextNode(span.textContent), span);
        }
      });
      // Re-run spell check if active
      if (AW.spellCheck) setTimeout(() => runSpellCheck(), 50);
    }, 1100);
  } else {
    showToast('No spelling mistakes found', 'info');
  }
}

/* ── Word Prediction ─────────────────────────────────── */
function hideWordPredBox() { document.getElementById('wordPredBox').classList.remove('open'); }

function showWordPredBox(words, x, y) {
  const box = document.getElementById('wordPredBox');
  box.innerHTML = '';
  words.forEach(w => {
    const el = document.createElement('div'); el.className = 'wp-item'; el.textContent = w;
    el.addEventListener('mousedown', e => { e.preventDefault(); insertWordPrediction(w); hideWordPredBox(); });
    box.appendChild(el);
  });
  box.classList.add('open');
  box.style.left = x + 'px'; box.style.top = y + 'px';
  requestAnimationFrame(() => {
    const r = box.getBoundingClientRect();
    if (r.right > window.innerWidth - 8) box.style.left = Math.max(4, window.innerWidth - r.width - 8) + 'px';
    if (r.bottom > window.innerHeight - 8) box.style.top = Math.max(4, y - r.height - 8) + 'px';
  });
}

function getPredictionWords(partial, count = 5) {
  if (!AW.dictionary || partial.length < 2) return [];
  const p = partial.toLowerCase();
  const matches = [];
  for (const w of AW.dictionary) {
    if (w.startsWith(p) && w.length > p.length) { matches.push(w); if (matches.length >= count * 4) break; }
  }
  return matches.slice(0, count);
}

function insertWordPrediction(word) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  const node = range.startContainer;
  const offset = range.startOffset;
  if (node.nodeType !== Node.TEXT_NODE) return;
  const text = node.nodeValue;
  // Find start of current partial word
  let start = offset;
  while (start > 0 && /[a-zA-Z]/.test(text[start - 1])) start--;
  // Replace partial with full word + trailing space
  const newText = text.slice(0, start) + word + ' ' + text.slice(offset);
  node.nodeValue = newText;
  // Place cursor right after the space
  const cursorPos = start + word.length + 1;
  try {
    const r2 = document.createRange();
    r2.setStart(node, cursorPos);
    r2.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r2);
  } catch(e) {}
}

function onPageInputAW(e) {
  // Spell check (debounced)
  if (AW.spellCheck && AW.dictLoaded) {
    clearTimeout(AW.spellTimer);
    AW.spellTimer = setTimeout(() => {
      const pc = e.target && e.target.closest ? e.target.closest('.page-content') : null;
      if (pc) spellCheckNode(pc);
    }, 800);

  }

  // Word prediction (debounced)
  if (AW.wordPred && AW.dictLoaded) {
    clearTimeout(AW.predTimer);
    AW.predTimer = setTimeout(() => {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) { hideWordPredBox(); return; }
      const range = sel.getRangeAt(0);
      if (!range.collapsed) { hideWordPredBox(); return; }
      const node = range.startContainer;
      const offset = range.startOffset;
      if (node.nodeType !== Node.TEXT_NODE) { hideWordPredBox(); return; }
      const text = node.nodeValue;
      let start = offset;
      while (start > 0 && /[a-zA-Z]/.test(text[start - 1])) start--;
      const partial = text.slice(start, offset);
      if (partial.length < 2) { hideWordPredBox(); return; }
      const words = getPredictionWords(partial, 5);
      if (!words.length) { hideWordPredBox(); return; }
      try {
        const rect = range.getBoundingClientRect();
        if (rect.top > 0) showWordPredBox(words, rect.left, rect.top - (words.length * 30) - 10);
        else hideWordPredBox();
      } catch(err) { hideWordPredBox(); }
    }, 180);
  } else if (!AW.wordPred) {
    hideWordPredBox();
  }
// Grammar check (debounced)
  if (AW.grammarCheck && window.HarperEngine && window.HarperEngine.isLoaded) {
    clearTimeout(AW.grammarTimer);
    AW.grammarTimer = setTimeout(() => {
      runGrammarCheck();
    }, 800);
  }
}

/* ═══════════════════════════════════════════════════════
   INDEXEDDB RECENTS SYSTEM
═══════════════════════════════════════════════════════ */
const DB_NAME = 'SCEditorDB', DB_VER = 2, STORE = 'documents', BIN_STORE = 'recycleBin';
let _db = null;
let _currentDocId = null; // ID of the doc currently open in editor
let _recSort = 'modified'; // 'modified'|'opened'|'size'|'name'
let _recView = 'list';    // 'list'|'grid'
let _recPinned = new Set(JSON.parse(localStorage.getItem('sc_pinned') || '[]'));
let _defaultSaveLocation = localStorage.getItem('sc_default_save') || 'device'; // 'device'|'drive'
let _dontSaveEmpty = localStorage.getItem('sc_dont_save_empty') === '1'; // only relevant when drive is default

/* ── Grid card 3-second hold ─────────────────────────── */
const _recGridHoldTimers = {};

function recGridHoldStart(e, id) {
  // Don't trigger hold if clicking overlay buttons or del-confirm
  if (e.target.closest('.rec-grid-card-overlay') || e.target.closest('.rec-del-confirm')) return;
  _recGridHoldTimers[id] = setTimeout(() => {
    recGridShowOverlay(id);
  }, 3000);
}

function recGridHoldEnd(id) {
  clearTimeout(_recGridHoldTimers[id]);
  delete _recGridHoldTimers[id];
}

function recGridShowOverlay(id) {
  // Hide all other overlays first
  document.querySelectorAll('.rec-grid-card-overlay').forEach(el => { el.style.display = 'none'; });
  const overlay = document.getElementById('recGridOverlay-' + id);
  if (overlay) overlay.style.display = 'flex';
}

function recGridHideOverlay(id) {
  const overlay = document.getElementById('recGridOverlay-' + id);
  if (overlay) overlay.style.display = 'none';
}

function recGridCardClick(e, id) {
  // If overlay is visible, suppress the open-doc click
  const overlay = document.getElementById('recGridOverlay-' + id);
  if (overlay && overlay.style.display === 'flex') {
    e.stopPropagation();
    return;
  }
  recOpenDoc(id);
}

// Clicking outside any grid card hides all overlays
document.addEventListener('click', function(e) {
  if (!e.target.closest('.rec-grid-card')) {
    document.querySelectorAll('.rec-grid-card-overlay').forEach(el => { el.style.display = 'none'; });
  }
}, true);

/* Open / init DB */
function openDB() {
  return new Promise((res, rej) => {
    if (_db) return res(_db);
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, {keyPath:'id'});
        store.createIndex('modified','modified');
        store.createIndex('opened','lastOpened');
        store.createIndex('name','title');
      }
      if (!db.objectStoreNames.contains(BIN_STORE)) {
        db.createObjectStore(BIN_STORE, {keyPath:'id'});
      }
    };
    req.onsuccess = e => { _db = e.target.result; res(_db); };
    req.onerror = e => rej(e.target.error);
  });
}

/* Generate unique ID */
function genId() { return Date.now().toString(36) + Math.random().toString(36).slice(2); }

/* ── Unique title helper ─────────────────────────────── */
async function makeUniqueTitle(baseTitle, excludeId) {
  const all = await dbGetAll();
  const titles = new Set(all.filter(d => d.id !== excludeId).map(d => d.title));
  if (!titles.has(baseTitle)) return baseTitle;
  let i = 1;
  while (titles.has(`${baseTitle} (${i})`)) i++;
  return `${baseTitle} (${i})`;
}

/* ── Recycle Bin DB helpers ──────────────────────────── */
async function dbMoveToBin(id) {
  const db = await openDB();
  const doc = await new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(id);
    req.onsuccess = () => res(req.result);
    req.onerror = e => rej(e.target.error);
  });
  if (!doc) return;
  doc.deletedAt = Date.now();
  await new Promise((res, rej) => {
    const tx = db.transaction([STORE, BIN_STORE], 'readwrite');
    tx.objectStore(BIN_STORE).put(doc);
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = res;
    tx.onerror = e => rej(e.target.error);
  });
  // If this doc is live on Drive, delete the Drive file and remove the live entry
  await driveUnliveDoc(id, true);
}

async function dbGetBin() {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(BIN_STORE, 'readonly');
    const req = tx.objectStore(BIN_STORE).getAll();
    req.onsuccess = () => {
      const cutoff = Date.now() - 7 * 86400000;
      res((req.result || []).filter(d => d.deletedAt > cutoff));
    };
    req.onerror = e => rej(e.target.error);
  });
}

async function dbRestoreFromBin(id) {
  const db = await openDB();
  const doc = await new Promise((res, rej) => {
    const tx = db.transaction(BIN_STORE, 'readonly');
    const req = tx.objectStore(BIN_STORE).get(id);
    req.onsuccess = () => res(req.result);
    req.onerror = e => rej(e.target.error);
  });
  if (!doc) return;
  delete doc.deletedAt;
  await new Promise((res, rej) => {
    const tx = db.transaction([STORE, BIN_STORE], 'readwrite');
    tx.objectStore(STORE).put(doc);
    tx.objectStore(BIN_STORE).delete(id);
    tx.oncomplete = res;
    tx.onerror = e => rej(e.target.error);
  });
}

async function dbPermanentDelete(id) {
  const db = await openDB();
  // Also delete from Drive if somehow still live (edge case: restored then re-deleted)
  await driveUnliveDoc(id, true);
  return new Promise((res, rej) => {
    const tx = db.transaction(BIN_STORE, 'readwrite');
    tx.objectStore(BIN_STORE).delete(id);
    tx.oncomplete = res;
    tx.onerror = e => rej(e.target.error);
  });
}

/* Update lastOpened timestamp */
async function dbTouchOpened(id) {
  try {
    const db = await openDB();
    return new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        if (getReq.result) { getReq.result.lastOpened = Date.now(); store.put(getReq.result); }
        tx.oncomplete = res;
        tx.onerror = e => rej(e.target.error);
      };
    });
  } catch(e) {}
}

/* Get all docs */
async function dbGetAll() {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => res(req.result || []);
    req.onerror = e => rej(e.target.error);
  });
}

/* Delete a doc — moves to recycle bin */
async function dbDelete(id) {
  // Check pinned
  if (_recPinned.has(id)) { showToast('Cannot delete pinned documents.', 'error'); return; }
  await dbMoveToBin(id);
}

/* Rename a doc */
async function dbRename(id, newTitle) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      if (getReq.result) { getReq.result.title = newTitle; getReq.result.modified = Date.now(); store.put(getReq.result); }
      tx.oncomplete = res;
      tx.onerror = e => rej(e.target.error);
    };
  });
}

/* Auto-save debounced */
let _autoSaveTimer = null;

/* ═══════════════════════════════════════════════════════
   RECENTS SCREEN UI
═══════════════════════════════════════════════════════ */
function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024*1024)).toFixed(2) + ' MB';
}

function formatDate(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  const now = new Date();
  const diffMs = now - d;
  const diffM = Math.floor(diffMs / 60000);
  const diffH = Math.floor(diffMs / 3600000);
  const diffD = Math.floor(diffMs / 86400000);
  if (diffM < 1) return 'Just now';
  if (diffM < 60) return diffM + 'm ago';
  if (diffH < 24) return diffH + 'h ago';
  if (diffD === 1) return 'Yesterday';
  if (diffD < 7) return diffD + 'd ago';
  return d.toLocaleDateString(undefined, {month:'short',day:'numeric',year: d.getFullYear()!==now.getFullYear()?'numeric':undefined});
}

/* ═══════════════════════════════════════════════════════
   RECENTS PICKER
═══════════════════════════════════════════════════════ */
function recOpenPicker() {
  const overlay = document.getElementById('recPickerOverlay');
  const container = document.getElementById('recPickerOptions');
  const dark = document.body.classList.contains('dark');
  const sortOptions = [
    { label: 'Last Modified', value: 'modified' },
    { label: 'Last Opened',   value: 'opened' },
    { label: 'File Size',     value: 'size' },
    { label: 'Name',          value: 'name' },
  ];

  container.innerHTML = '';

  const mkLabel = t => {
    const d = document.createElement('div');
    d.style.cssText = `font-size:13px;font-weight:600;color:${dark?'#98989D':'#8E8E93'};text-transform:uppercase;letter-spacing:.5px;padding:8px 20px 8px;`;
    d.textContent = t;
    return d;
  };

  const mkGroup = (opts, getCurrentVal, onSelect) => {
    const g = document.createElement('div');
    g.style.cssText = `background:${dark?'#1C1C1E':'hsl(calc(var(--sc-h,210) + 30) calc(24% * var(--sc-s,1)) 96.1%)'};border-radius:12px;overflow:hidden;margin-bottom:12px;`;
    opts.forEach((opt, i) => {
      const el = document.createElement('div');
      el.className = 'rec-picker-option' + (getCurrentVal() === opt.value ? ' selected' : '');
      if (i === opts.length - 1) el.style.borderBottom = 'none';
      el.innerHTML = `<span>${opt.label}</span><span class="rec-picker-check dwi" style="font-size:20px;">check</span>`;
      el.onclick = () => { onSelect(opt.value); recClosePicker(); recRender(); };
      g.appendChild(el);
    });
    return g;
  };

  container.appendChild(mkLabel('Sort By'));
  container.appendChild(mkGroup(sortOptions, () => _recSort, v => _recSort = v));
  overlay.classList.add('open');
}

function recClosePicker() { document.getElementById('recPickerOverlay').classList.remove('open'); }

/* ═══════════════════════════════════════════════════════
   RECENTS OPTIONS MENU
═══════════════════════════════════════════════════════ */
function recOpenOptions()  { document.getElementById('recOptionsOverlay').classList.add('open'); }
function recCloseOptions() { document.getElementById('recOptionsOverlay').classList.remove('open'); }

/* ═══════════════════════════════════════════════════════
   BULK DELETE
═══════════════════════════════════════════════════════ */
async function recOpenBulkDelete() {
  const overlay = document.getElementById('recBulkDeleteOverlay');
  const list = document.getElementById('recBulkDeleteList');
  const docs = await dbGetAll();
  list.innerHTML = '';
  if (!docs.length) {
    list.innerHTML = '<p style="color:#8E8E93;padding:16px 4px;font-size:14px">No documents saved yet.</p>';
  } else {
    docs.sort((a,b) => b.modified - a.modified).forEach(doc => {
      const pinned = _recPinned.has(doc.id);
      const row = document.createElement('label');
      row.className = 'rec-bulk-item';
      row.style.cssText = pinned ? 'opacity:0.45;pointer-events:none;' : '';
      row.innerHTML = `<input type="checkbox" class="rec-bulk-chk" data-bulkdelid="${doc.id}" ${pinned?'disabled':''}/>
        <span class="rec-bulk-name">${escHtml(doc.title)}${pinned?' <span style="font-size:11px;color:hsl(calc(35.1 * var(--sc-hk,1) + var(--sc-rb,0)) calc(100.0% * var(--sc-rs,1)) calc(50.0% + var(--sc-rl,0%)))">(pinned)</span>':''}</span>
        <span style="font-size:12px;color:#8E8E93">${formatSize(doc.size)}</span>`;
      list.appendChild(row);
    });
  }
  overlay.classList.add('open');
}

function recBulkDeleteSelectAll() {
  document.querySelectorAll('#recBulkDeleteList .rec-bulk-chk:not(:disabled)').forEach(cb => { cb.checked = true; });
}

async function recDoBulkDelete() {
  const checked = [...document.querySelectorAll('#recBulkDeleteList .rec-bulk-chk:checked')];
  if (!checked.length) { showToast('No documents selected', 'error'); return; }
  const ids = checked.map(cb => cb.dataset.bulkdelid);
  const pinned = ids.filter(id => _recPinned.has(id));
  if (pinned.length) { showToast('Cannot delete pinned documents.', 'error'); return; }
  for (const id of ids) {
    await dbDelete(id);
    if (id === _currentDocId) _currentDocId = null;
  }
  document.getElementById('recBulkDeleteOverlay').classList.remove('open');
  showToast(`${ids.length} document(s) moved to Recycle Bin`, 'info');
  recRender();
}

/* ═══════════════════════════════════════════════════════
   PIN MANAGEMENT
═══════════════════════════════════════════════════════ */
function recSavePins() {
  localStorage.setItem('sc_pinned', JSON.stringify([..._recPinned]));
}

function recTogglePin(id, title) {
  if (_recPinned.has(id)) {
    _recPinned.delete(id);
    showToast(`"${title}" unpinned`, 'info');
  } else {
    _recPinned.add(id);
    showToast(`"${title}" pinned`, 'success');
  }
  recSavePins();
  recRender();
}

async function recOpenPinManager() {
  const overlay = document.getElementById('recPinManagerOverlay');
  const list = document.getElementById('recPinManagerList');
  const docs = await dbGetAll();
  list.innerHTML = '';
  if (!docs.length) { list.innerHTML = '<p style="color:#8E8E93;padding:16px 4px;font-size:14px">No documents saved yet.</p>'; }
  docs.forEach(doc => {
    const pinned = _recPinned.has(doc.id);
    const row = document.createElement('div');
    row.className = 'rec-bin-item';
    row.innerHTML = `
      <div class="rec-bin-info">
        <div class="rec-bin-name">${escHtml(doc.title)}</div>
        <div class="rec-bin-meta">${formatDate(doc.modified)}</div>
      </div>
      <button onclick="recTogglePin('${doc.id}','${escHtml(doc.title)}');recOpenPinManager()"
        style="padding:5px 12px;border:none;border-radius:7px;background:${pinned?'hsl(calc(35.1 * var(--sc-hk,1) + var(--sc-rb,0)) calc(100.0% * var(--sc-rs,1)) calc(50.0% + var(--sc-rl,0%)))':'var(--ui-accent)'};color:#fff;cursor:pointer;font-size:12px;font-weight:600;font-family:inherit;display:flex;align-items:center;gap:4px">
        <span class="material-symbols-outlined" style="font-size:14px">push_pin</span>${pinned ? 'Unpin' : 'Pin'}
      </button>`;
    list.appendChild(row);
  });
  overlay.classList.add('open');
}

/* ═══════════════════════════════════════════════════════
   RECYCLE BIN
═══════════════════════════════════════════════════════ */
async function recOpenRecycleBin() {
  const overlay = document.getElementById('recRecycleBinOverlay');
  const list = document.getElementById('recRecycleBinList');
  const docs = await dbGetBin();
  list.innerHTML = '';
  if (!docs.length) {
    list.innerHTML = '<p style="color:#8E8E93;padding:16px 4px;font-size:14px">Recycle bin is empty.</p>';
  } else {
    docs.sort((a,b) => b.deletedAt - a.deletedAt).forEach(doc => {
      const row = document.createElement('div');
      row.className = 'rec-bin-item';
      const expiresIn = Math.ceil((doc.deletedAt + 7*86400000 - Date.now()) / 86400000);
      row.innerHTML = `
        <div class="rec-bin-info">
          <div class="rec-bin-name">${escHtml(doc.title)}</div>
          <div class="rec-bin-meta">Deleted ${formatDate(doc.deletedAt)} · expires in ${expiresIn}d</div>
        </div>
        <button class="rec-bin-restore" onclick="dbRestoreFromBin('${doc.id}').then(()=>{showToast('Restored','success');recOpenRecycleBin();recRender()})">Restore</button>
        <button class="rec-bin-del" onclick="dbPermanentDelete('${doc.id}').then(()=>{showToast('Permanently deleted','info');recOpenRecycleBin()})">Delete</button>`;
      list.appendChild(row);
    });
  }
  overlay.classList.add('open');
}

/* ═══════════════════════════════════════════════════════
   BULK EXPORT
═══════════════════════════════════════════════════════ */
let _bulkSelected = new Set();

async function recOpenBulkExport() {
  const overlay = document.getElementById('recBulkExportOverlay');
  const list = document.getElementById('recBulkExportList');
  const docs = await dbGetAll();
  _bulkSelected = new Set(docs.map(d => d.id));
  list.innerHTML = '';
  docs.forEach(doc => {
    const row = document.createElement('label');
    row.className = 'rec-bulk-item';
    row.innerHTML = `<input type="checkbox" class="rec-bulk-chk" checked data-bulkid="${doc.id}" onchange="recBulkToggle('${doc.id}',this.checked)"/><span class="rec-bulk-name">${escHtml(doc.title)}</span><span style="font-size:12px;color:#8E8E93">${formatSize(doc.size)}</span>`;
    list.appendChild(row);
  });
  overlay.classList.add('open');
}

function recBulkToggle(id, checked) {
  if (checked) _bulkSelected.add(id);
  else _bulkSelected.delete(id);
}

async function recDoBulkExport(asZip) {
  if (!_bulkSelected.size) { showToast('No documents selected', 'error'); return; }
  const fmt = document.getElementById('recBulkFmt').value;
  const docs = await dbGetAll();
  const selected = docs.filter(d => _bulkSelected.has(d.id));
  const files = selected.map(doc => {
    const data = JSON.parse(doc.data || '{}');
    let content, mime, ext;
    if (fmt === 'scd') {
      content = doc.data; mime = 'application/x-sugarcane-document'; ext = 'scd';
    } else {
      const pages = (data.pages || []).map(h => { const d2 = document.createElement('div'); d2.innerHTML = h; return d2.textContent; });
      content = pages.join('\n\n---\n\n'); mime = 'text/plain'; ext = 'txt';
    }
    return { name: (doc.title || 'document').replace(/[^a-z0-9_\-. ]/gi,'_') + '.' + ext, content, mime };
  });

  if (asZip && window.JSZip) {
    const zip = new JSZip();
    files.forEach(f => zip.file(f.name, f.content));
    const blob = await zip.generateAsync({type:'blob'});
    dlBlob(blob, 'bulk_export.zip');
    showToast(`${files.length} documents exported as ZIP`, 'success');
  } else if (asZip) {
    showToast('JSZip not loaded — downloading individually', 'info');
    for (const f of files) { dlBlob(new Blob([f.content],{type:f.mime}), f.name); await new Promise(r=>setTimeout(r,80)); }
  } else {
    for (const f of files) { dlBlob(new Blob([f.content],{type:f.mime}), f.name); await new Promise(r=>setTimeout(r,80)); }
    showToast(`${files.length} file(s) downloaded`, 'success');
  }
  document.getElementById('recBulkExportOverlay').classList.remove('open');
}

/* ═══════════════════════════════════════════════════════
   RECENTS RENDER — local tab uses IDB, Drive tab uses _liveDocsList
═══════════════════════════════════════════════════════ */
async function recRender() {
  const q = (document.getElementById('recSearch')?.value || '').trim().toLowerCase();
  const isDriveTab = _googleUser && _recActiveTab === 'live';
  const container = document.getElementById('recListContainer');
  if (!container) return;

  // Show skeleton if Drive tab is selected but not loaded yet
  if (isDriveTab && !_driveLoaded) {
    _renderDriveSkeleton();
    return;
  }

  let docs;
  if (isDriveTab) {
    docs = _liveDocsList.slice();
    if (q) docs = docs.filter(d => d.title.toLowerCase().includes(q));
  } else {
    docs = await dbGetAll();
    if (q) docs = docs.filter(d => d.title.toLowerCase().includes(q));
  }

  const sortFns = {
    modified: (a,b) => b.modified - a.modified,
    opened:   (a,b) => (b.lastOpened||0) - (a.lastOpened||0),
    size:     (a,b) => b.size - a.size,
    name:     (a,b) => a.title.localeCompare(b.title),
  };
  docs.sort((a,b) => {
    if (!isDriveTab) {
      const ap = _recPinned.has(a.id), bp = _recPinned.has(b.id);
      if (ap !== bp) return ap ? -1 : 1;
    }
    return (sortFns[_recSort] || sortFns.modified)(a, b);
  });

  if (docs.length === 0) {
    const title = isDriveTab ? 'No Drive documents' : 'No documents yet';
    const sub   = isDriveTab
      ? 'Move a local document to Drive, or sign in on another device to see shared documents.'
      : (q ? 'Try a different search term.' : 'Create a new document and it will appear here.');
    container.innerHTML = `<div class="rec-empty">
      <i class="bi bi-${isDriveTab ? 'cloud' : 'journal-x'}"></i>
      <div class="rec-empty-title">${q ? 'No matching documents' : title}</div>
      <div class="rec-empty-sub">${sub}</div>
    </div>`;
    return;
  }

  if (_recView === 'grid') {
    container.innerHTML = '<div class="rec-grid">' + docs.map(d => recGridCardHTML(d, isDriveTab)).join('') + '</div>';
  } else {
    let html = '<div class="rec-list">';
    if (!isDriveTab) {
      const pinned = docs.filter(d => _recPinned.has(d.id));
      const rest   = docs.filter(d => !_recPinned.has(d.id));
      if (pinned.length) {
        html += `<div class="rec-section-label"><span class="material-symbols-outlined" style="font-size:13px;vertical-align:middle;margin-right:3px">push_pin</span>Pinned</div>`;
        pinned.forEach(d => { html += recCardHTML(d, false); });
      }
      if (rest.length) {
        if (_recSort === 'modified' || _recSort === 'opened') {
          const now = Date.now();
          const groups = [{label:'Today',items:[]},{label:'Yesterday',items:[]},{label:'This Week',items:[]},{label:'Older',items:[]}];
          rest.forEach(doc => {
            const ts = _recSort === 'modified' ? doc.modified : (doc.lastOpened||doc.modified);
            const diff = now - ts;
            if (diff < 86400000) groups[0].items.push(doc);
            else if (diff < 172800000) groups[1].items.push(doc);
            else if (diff < 604800000) groups[2].items.push(doc);
            else groups[3].items.push(doc);
          });
          groups.forEach(g => {
            if (!g.items.length) return;
            html += `<div class="rec-section-label">${g.label}</div>`;
            g.items.forEach(d => { html += recCardHTML(d, false); });
          });
        } else { rest.forEach(d => { html += recCardHTML(d, false); }); }
      }
    } else {
      // Drive tab — simple time groups
      const now = Date.now();
      const groups = [{label:'Today',items:[]},{label:'Yesterday',items:[]},{label:'This Week',items:[]},{label:'Older',items:[]}];
      docs.forEach(doc => {
        const diff = now - doc.modified;
        if (diff < 86400000) groups[0].items.push(doc);
        else if (diff < 172800000) groups[1].items.push(doc);
        else if (diff < 604800000) groups[2].items.push(doc);
        else groups[3].items.push(doc);
      });
      groups.forEach(g => {
        if (!g.items.length) return;
        html += `<div class="rec-section-label">${g.label}</div>`;
        g.items.forEach(d => { html += recCardHTML(d, true); });
      });
    }
    html += '</div>';
    container.innerHTML = html;
  }
}

function recCardHTML(doc, isLive) {
  const id = doc.id; // driveFileId for live, IDB id for local
  const isOpen = isLive ? (_currentDocIsLive && _currentDocDriveId === id) : (id === _currentDocId);
  const pinned = !isLive && _recPinned.has(id);
  const openBadge = isOpen ? ` <span style="font-size:11px;font-weight:600;color:var(--ui-link);background:hsl(calc(var(--sc-h,210) + 0) calc(100% * var(--sc-s,1)) 50% / .1);padding:2px 8px;border-radius:20px;margin-left:6px;">Open</span>` : '';
  const liveBadge = isLive ? `<span class="rec-live-badge">Live</span>` : '';
  const tEsc = escHtml(doc.title).replace(/'/g,"\\'");
  return `<div class="rec-card" id="recCard-${id}" onclick="${isLive ? `recOpenLiveDoc('${id}')` : `recOpenDoc('${id}')`}">
    <div class="rec-card-icon"><i class="bi bi-file-earmark-richtext"></i></div>
    <div class="rec-card-info">
      <div class="rec-card-name" id="recName-${id}">${escHtml(doc.title)}${openBadge}${liveBadge}</div>
      <div class="rec-card-meta">
        <span class="rec-card-date"><i class="bi bi-pencil" style="margin-right:3px;font-size:10px"></i>${formatDate(doc.modified)}</span>
        ${!isLive ? `<span class="rec-card-modified"><i class="bi bi-eye" style="margin-right:3px;font-size:10px"></i>${formatDate(doc.lastOpened)}</span>` : ''}
        <span class="rec-card-size">${formatSize(doc.size)}</span>
      </div>
    </div>
    ${pinned ? '<div class="rec-pin-badge" title="Pinned"><span class="material-symbols-outlined" style="font-size:13px">push_pin</span></div>' : ''}
    <div class="rec-card-actions" style="opacity:1">
      <button class="rec-card-dots-btn" title="Options"
        onclick="event.stopPropagation();recShowDropdown('${id}',this,'${tEsc}',${pinned},${isLive})">
        <span class="material-symbols-outlined" style="font-size:18px">more_vert</span>
      </button>
    </div>
    <div class="rec-del-confirm" id="recDel-${id}">
      <span class="rec-del-msg">${isLive ? 'Delete from Drive permanently?' : 'Move to Recycle Bin?'}</span>
      <button class="rec-del-yes" onclick="event.stopPropagation();${isLive ? `driveUnliveDoc('${id}',true).then(()=>{showToast('Deleted from Drive','info');recRender()})` : `recDoDelete('${id}')`}">Delete</button>
      <button class="rec-del-no" onclick="event.stopPropagation();recCancelDelete('${id}')">Cancel</button>
    </div>
  </div>`;
}

function recGridCardHTML(doc, isLive) {
  const id = doc.id;
  const isOpen = isLive ? (_currentDocIsLive && _currentDocDriveId === id) : (id === _currentDocId);
  const pinned = !isLive && _recPinned.has(id);
  const tEsc = escHtml(doc.title).replace(/'/g,"\'");

  // Extract first-page text preview
  let previewContent = '';
  try {
    if (!isLive && doc.data) {
      const d = JSON.parse(doc.data);
      const firstPage = (d.pages && d.pages[0]) || '';
      const tmp = document.createElement('div');
      tmp.innerHTML = firstPage;
      previewContent = escHtml(tmp.textContent.trim().slice(0, 200));
    }
  } catch(e) {}

  return `<div class="rec-grid-card" id="recCard-${id}"
      onclick="${isLive ? `recOpenLiveDoc('${id}')` : `recGridCardClick(event,'${id}')`}"
      onmousedown="${!isLive ? `recGridHoldStart(event,'${id}')` : ''}"
      onmouseup="${!isLive ? `recGridHoldEnd('${id}')` : ''}"
      onmouseleave="${!isLive ? `recGridHoldEnd('${id}')` : ''}"
      title="${escHtml(doc.title)}">
    <div class="rec-grid-card-cover">
      ${pinned ? '<div style="position:absolute;top:7px;left:8px;z-index:4" title="Pinned"><span class="material-symbols-outlined" style="font-size:13px;color:hsl(calc(35.1 * var(--sc-hk,1) + var(--sc-rb,0)) calc(100.0% * var(--sc-rs,1)) calc(50.0% + var(--sc-rl,0%)))">push_pin</span></div>' : ''}
      ${isLive ? '<div class="rec-grid-live-cloud" title="Live on Drive"><span class="material-symbols-outlined">cloud</span></div>' : ''}
      ${isOpen ? '<div style="position:absolute;bottom:7px;left:8px;z-index:4;font-size:10px;font-weight:700;color:var(--ui-link);background:hsl(calc(var(--sc-h,210) + 0) calc(100% * var(--sc-s,1)) 50% / .12);padding:2px 6px;border-radius:10px;font-family:-apple-system,sans-serif;">Open</div>' : ''}
      ${previewContent
        ? `<div class="rec-grid-cover-content">${previewContent}</div>`
        : `<div class="rec-grid-card-cover-lines">
            <div class="rec-grid-card-cover-line"></div>
            <div class="rec-grid-card-cover-line"></div>
            <div class="rec-grid-card-cover-line"></div>
            <div class="rec-grid-card-cover-line"></div>
          </div>`
      }
    </div>
    <div class="rec-grid-card-bottom">
      <div style="flex:1;min-width:0;">
        <div class="rec-grid-card-name" id="recName-${id}">${escHtml(doc.title)}</div>
        <div class="rec-grid-card-meta">${isOpen ? '' : formatDate(doc.modified)}</div>
      </div>
      <button class="rec-grid-card-dots" title="Options"
        onclick="event.stopPropagation();recShowDropdown('${id}',this,'${tEsc}',${pinned},${isLive})">
        <span class="material-symbols-outlined">more_horiz</span>
      </button>
    </div>
    ${!isLive ? `<div class="rec-grid-card-overlay" id="recGridOverlay-${id}" style="display:none">
      <button class="rec-grid-overlay-btn edit" onclick="event.stopPropagation();recGridHideOverlay('${id}');recStartRename('${id}')"><span class="material-symbols-outlined" style="font-size:18px">edit</span></button>
      <button class="rec-grid-overlay-btn del" onclick="event.stopPropagation();recGridHideOverlay('${id}');recConfirmDelete('${id}')"><span class="material-symbols-outlined" style="font-size:18px">delete</span></button>
    </div>` : ''}
    <div class="rec-del-confirm" id="recDel-${id}">
      <div class="rec-del-msg">Move to Bin?</div>
      <button class="rec-del-yes" onclick="event.stopPropagation();${isLive ? `driveUnliveDoc('${id}',true).then(()=>{showToast('Deleted from Drive','info');recRender()})` : `recDoDelete('${id}')`}">Delete</button>
      <button class="rec-del-no" onclick="event.stopPropagation();recCancelDelete('${id}')">Keep</button>
    </div>
  </div>`;
}

function escHtml(str) {
  return (str||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

async function recOpenDoc(id) {
  // ── Concurrency gate: one document opens at a time ──
  if (DOC.opening) { showToast('Please wait, document is loading…', 'info'); return; }
  DOC.opening = true;
  try {
    // Read from IDB first — bail early if record is missing
    const db = await openDB();
    const rec = await new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(id);
      req.onsuccess = () => res(req.result);
      req.onerror  = e => rej(e.target.error);
    });
    if (!rec || !rec.data) { showToast('Document not found', 'error'); return; }

    // Flush current document before switching
    await DOC.flush();

    // Stamp new identity synchronously BEFORE loadData fires
    _currentDocIsLive  = false;
    _currentDocDriveId = null;
    _currentDocId      = id;
    DOC.lockedTitle    = rec.title || 'Untitled Document';

    // Touch last-opened timestamp
    await new Promise((res) => {
      const tx2 = db.transaction(STORE, 'readwrite');
      const store = tx2.objectStore(STORE);
      const g = store.get(id);
      g.onsuccess = () => { if (g.result) { g.result.lastOpened = Date.now(); store.put(g.result); } };
      tx2.oncomplete = res;
    });

    closeRecentsScreen();
    document.getElementById('editorContainer').style.display = 'flex';

    // Parse and load — title is baked into the record so loadData will restore it
    const data = JSON.parse(rec.data);
    data.title = DOC.lockedTitle; // always honour the stored title, not whatever's in JSON
    loadData(data);

    // Re-stamp title after loadData (loadData's internal scheduleAutoSave will be suppressed by DOC.opening)
    document.getElementById('docTitle').value = DOC.lockedTitle;

    _openedFromRecents = true;
    const backBtn = document.getElementById('recBackBtn');
    if (backBtn) backBtn.style.display = 'flex';
    showToast('Document opened', 'success');
  } catch(e) {
    console.error('[recOpenDoc]', e);
    showToast('Failed to open document', 'error');
  } finally {
    DOC.opening = false;
  }
}

function recStartRename(id) {
  const nameEl = document.getElementById('recName-' + id);
  if (!nameEl) return;
  const currentText = nameEl.textContent.trim().replace(/ Open$/, '').trim();
  nameEl.innerHTML = `<input class="rec-rename-input" id="recRenameInput-${id}" value="${escHtml(currentText)}" onclick="event.stopPropagation()" onkeydown="recRenameKey(event,'${id}')"/>`;
  const inp = document.getElementById('recRenameInput-' + id);
  if (inp) { inp.focus(); inp.select(); inp.addEventListener('blur', () => recFinishRename(id)); }
}

async function recFinishRename(id) {
  const inp = document.getElementById('recRenameInput-' + id);
  if (!inp) return;
  let newTitle = inp.value.trim() || 'Untitled Document';
  newTitle = await makeUniqueTitle(newTitle, id);
  await dbRename(id, newTitle);
  if (id === _currentDocId) document.getElementById('docTitle').value = newTitle;
  recRender();
}

function recRenameKey(e, id) {
  if (e.key === 'Enter') { e.target.blur(); }
  if (e.key === 'Escape') { recRender(); }
}

function syncTitleToRecents() {
  const newTitle = document.getElementById('docTitle').value || 'Untitled Document';

  // Sync to local doc card if available
  if (_currentDocId) {
    const nameEl = document.getElementById('recName-' + _currentDocId);
    if (nameEl) {
      const badge = nameEl.querySelector('span');
      nameEl.textContent = newTitle;
      if (badge) nameEl.appendChild(badge);
    }
  }

  // Sync to Drive doc card name if live
  if (_currentDocIsLive && _currentDocDriveId) {
    const nameEl = document.getElementById('recName-' + _currentDocDriveId);
    if (nameEl) {
      const badge = nameEl.querySelector('span');
      nameEl.textContent = newTitle;
      if (badge) nameEl.appendChild(badge);
    }
    // Update local cache
    const entry = _liveDocsList.find(d => d.driveFileId === _currentDocDriveId);
    if (entry) entry.title = newTitle;
    const idx2 = getLiveIndex();
    if (idx2[_currentDocDriveId]) idx2[_currentDocDriveId].title = newTitle;
    saveLiveIndex(idx2);
  }
}

// Drive rename from docTitle input (debounced)
let _driveTitleRenameTimer = null;
function scheduleDriveTitleRename() {
  if (!_currentDocIsLive || !_currentDocDriveId) return;
  clearTimeout(_driveTitleRenameTimer);
  _driveTitleRenameTimer = setTimeout(async () => {
    const newTitle = document.getElementById('docTitle').value.trim();
    if (!newTitle || !_googleUser) return;
    const entry = _liveDocsList.find(d => d.driveFileId === _currentDocDriveId);
    const oldTitle = entry ? entry.title : '';
    if (newTitle === oldTitle) return;
    try {
      const token = await refreshAccessToken();
      const res = await fetch('https://www.googleapis.com/drive/v3/files/' + _currentDocDriveId + '?fields=id,name', {
        method: 'PATCH',
        headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newTitle + '.scd' })
      });
      if (!res.ok) return; // Silently fail on network issues
      if (entry) entry.title = newTitle;
      const idx2 = getLiveIndex();
      if (idx2[_currentDocDriveId]) idx2[_currentDocDriveId].title = newTitle;
      saveLiveIndex(idx2);
    } catch(e) {}
  }, 2000);
}

function recConfirmDelete(id) {
  if (_recPinned.has(id)) { showToast('Cannot delete pinned documents.', 'error'); return; }
  const el = document.getElementById('recDel-' + id);
  if (el) {
    // Check if this is a grid card (parent has rec-grid-card class)
    const isGridCard = el.closest('.rec-grid-card') !== null;
    if (isGridCard) {
      el.classList.add('grid-confirm');
    } else {
      el.classList.remove('grid-confirm');
    }
    el.classList.add('open');
  }
}

function recCancelDelete(id) {
  const el = document.getElementById('recDel-' + id);
  if (el) el.classList.remove('open');
}

async function recDoDelete(id) {
  if (_recPinned.has(id)) { showToast('Cannot delete pinned documents.', 'error'); return; }
  await dbDelete(id);
  if (id === _currentDocId) _currentDocId = null;
  recRender();
  showToast('Document moved to Recycle Bin', 'info');
}

function recCreateNew() {
  if (!_scGate('recCreateNew')) return;
  if (DOC.opening) { showToast('Please wait, a document is still loading…', 'info'); return; }
  // Fire-and-forget flush of current doc
  DOC.flush();

  // Clear identity immediately
  _currentDocIsLive  = false;
  _currentDocDriveId = null;
  _currentDocId      = null;
  DOC.lockedTitle    = 'Untitled Document';
  _openedFromRecents = false;

  const backBtn = document.getElementById('recBackBtn');
  if (backBtn) backBtn.style.display = 'none';
  closeRecentsScreen();
  document.getElementById('editorContainer').style.display = 'flex';
  resetPages();
  document.getElementById('docTitle').value = 'Untitled Document';

  // Async: assign ID, save, push to Drive if needed
  (async () => {
    _currentDocId = genId();
    DOC.lockedTitle = 'Untitled Document';
    document.getElementById('docTitle').value = 'Untitled Document';
    await DOC.saveLocal();
    if (_defaultSaveLocation === 'drive' && _googleUser) {
      await makeDocLive(_currentDocId);
    }
    showToast('New document created', 'success');
  })();
}
