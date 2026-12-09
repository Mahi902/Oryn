
'use strict';
const SC_EDITOR_VERSION = 257; // editor release (not the saved-file format build below)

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
    const res = await fetch('https://mahi902.github.io/Oryn/words.txt');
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

/* ═══════════════════════════════════════════════════════
   CONVERTER TOOLS (scd2pdf / scd2jpg / old2new / scd2translate)
   Hash variants:
     #scd2pdfl / #scd2pdfd  -> SCD to PDF, light/dark
     #scd2jpgl / #scd2jpgd  -> SCD to JPG, light/dark
     #old2newl / #old2newd  -> Update old .scd to latest version, light/dark
   Theme is one-time (via URL only), never saved.
═══════════════════════════════════════════════════════ */
let _convMode = null; // 'pdf' | 'jpg' | 'update'

async function checkConverterHash() {
  const hash = location.hash.toLowerCase();
  const map = {
    '#scd2pdfl': {mode:'pdf', theme:'light'},
    '#scd2pdfd': {mode:'pdf', theme:'dark'},
    '#scd2jpgl': {mode:'jpg', theme:'light'},
    '#scd2jpgd': {mode:'jpg', theme:'dark'},
    '#old2newl': {mode:'update', theme:'light'},
    '#old2newd': {mode:'update', theme:'dark'},
    '#scd2translatel': {mode:'translate', theme:'light'},
    '#scd2translated': {mode:'translate', theme:'dark'},
  };
  const cfg = map[hash];
  if (!cfg) return false;

  _convMode = cfg.mode;

  // One-time theme for the converter UI only — not saved anywhere.
  const app = document.getElementById('converterApp');
  app.setAttribute('data-theme', cfg.theme);

  // Hide loading screen, keep editor mounted off-screen so its
  // export functions can operate on real DOM, but invisible to user.
  await waitForSugarcaneAddons();
  document.getElementById('loadingScreen').style.display = 'none';
  document.body.classList.add('converter-mode');
  document.getElementById('editorContainer').style.display = 'flex';
  initEditor();
  if (!_currentDocId) { _currentDocId = genId(); }
  // Converter sessions never touch Recents/IndexedDB.
  _currentDocIsLive = true;

  history.replaceState(null, '', location.pathname);
  app.classList.add('active');
  initConverterUI(cfg.mode);
  return true;
}

/* ═══════════════════════════════════════════════════════
   OPEN / CLOSE RECENTS SCREEN
═══════════════════════════════════════════════════════ */
let _openedFromRecents = false;
/* Extension points (set by the collaboration module; nothing is monkey-patched) */
var SCHooks = window.SCHooks = { gate: null, onFontLoaded: null, onPageNumbers: null };
function _scGate(name) { const h = window.SCHooks; return !h || !h.gate || h.gate(name) !== false; }
var _mgReady = false;   // margin-barrier module initialised
let _isLoadingData = false; // true during loadData to suppress auto-saves

function openRecentsScreen() {
  document.getElementById('recentsScreen').classList.add('visible');
  recRender();
}

function closeRecentsScreen() {
  document.getElementById('recentsScreen').classList.remove('visible');
}

/* Check URL hash for recents variants:
   #recents/#recentsl/#recentsd         = auto/light/dark theme, list view (default)
   #recentslg/#recentsdg               = light/dark theme, grid view
   #recentsll/#recentsdl               = light/dark theme, list view (explicit)
*/
async function checkRecentsHash() {
  const hash = location.hash.toLowerCase();
  const recHashes = ['#recents','#recentsl','#recentsd','#recentslg','#recentsdg','#recentsll','#recentsdl'];
  if (!recHashes.includes(hash)) return false;

  // Theme
  if (hash === '#recentsl' || hash === '#recentslg' || hash === '#recentsll') {
    document.body.classList.remove('dark');
    document.documentElement.classList.remove('dark');
    document.cookie = 'toolsuite_theme=light;path=/;max-age=31536000;SameSite=Lax';
  } else if (hash === '#recentsd' || hash === '#recentsdg' || hash === '#recentsdl') {
    document.body.classList.add('dark');
    document.documentElement.classList.add('dark');
    document.cookie = 'toolsuite_theme=dark;path=/;max-age=31536000;SameSite=Lax';
  }

  // View mode
  if (hash === '#recentslg' || hash === '#recentsdg') {
    _recView = 'grid';
  } else {
    _recView = 'list';
  }

  // Load enabled add-ons before revealing the app shell, just like normal editor startup.
  await waitForSugarcaneAddons();
  // Show recents instead of editor
  document.getElementById('loadingScreen').style.display = 'none';
  document.getElementById('editorContainer').style.display = 'none';
  openRecentsScreen();
  history.replaceState(null, '', location.pathname);
  setTimeout(() => { initEditor(); }, 100);
  return true;
}

/* ═══════════════════════════════════════════════════════
   COLLAB LANDING SCREEN (#collabl / #collabd)
   Opens straight to a create/join screen instead of the
   editor. The editor is mounted off-screen underneath (same
   pattern as #recents*) so a "base .scd" can be imported and
   SCCollab.startSession() can capture real page content the
   moment a room is created. Theme is one-time via the hash,
   same convention as #recents* / #scd2pdf* etc.
═══════════════════════════════════════════════════════ */
async function checkCollabHash() {
  const hash = location.hash.toLowerCase();
  if (hash !== '#collabl' && hash !== '#collabd') return false;

  if (hash === '#collabl') {
    document.body.classList.remove('dark');
    document.documentElement.classList.remove('dark');
    document.cookie = 'toolsuite_theme=light;path=/;max-age=31536000;SameSite=Lax';
  } else {
    document.body.classList.add('dark');
    document.documentElement.classList.add('dark');
    document.cookie = 'toolsuite_theme=dark;path=/;max-age=31536000;SameSite=Lax';
  }

  await waitForSugarcaneAddons();
  document.getElementById('loadingScreen').style.display = 'none';
  document.getElementById('editorContainer').style.display = 'none';
  openCollabLandingScreen(false);
  history.replaceState(null, '', location.pathname);
  setTimeout(() => {
    initEditor();
    if (!_currentDocId) _currentDocId = genId();
  }, 100);
  return true;
}

function openCollabLandingScreen(closable) {
  collabLandingSwitchTab('create');
  document.getElementById('collabCreateStatus').textContent = '';
  document.getElementById('collabJoinStatus').textContent = '';
  document.getElementById('collabCreateBtn').disabled = false;
  document.getElementById('collabJoinBtn').disabled = false;
  document.getElementById('collabWaitingBox').style.display = 'none';
  document.getElementById('collabImportStatus').textContent = '';
  document.getElementById('collabImportBadge').style.display = 'none';
  document.getElementById('collabLandingCloseBtn').style.display = closable ? 'flex' : 'none';
  renderCollabLandingIdentity();
  document.getElementById('collabLandingScreen').classList.add('visible');
}

// Same identity — Google profile if signed in, otherwise an editable
// guest name + color — shown here as it is in the in-editor collab
// dropdown, so this screen doesn't need to open the editor first.
function renderCollabLandingIdentity() {
  const box = document.getElementById('collabLandingIdentity');
  if (!box || typeof window.SCCollab === 'undefined') return;
  const id = window.SCCollab.getIdentity();
  let html = window.SCCollab.pfpHtml(id, 38) + '<div style="flex:1;min-width:0;">';
  if (id.source === 'google') {
    html += `<div class="cls-id-name">${esc(id.name)}</div><div class="cls-id-sub">Signed in with Google</div>`;
  } else {
    html += `<input type="text" class="cls-id-input" id="collabLandingNameInput" maxlength="24" placeholder="Your name" value="${esc(id.name)}" oninput="collabLandingNameChanged(this.value)"/><div class="cls-id-sub">Guest — <button class="cc-swatch-btn cc-sm" id="collabLandingColorSwatch_btn" title="Change color" style="vertical-align:middle;margin-left:2px;" onclick="openColorChooser('collabLandingColorSwatch', this)"><span class="cc-swatch-fill" style="background:${id.color}"></span></button><input type="color" id="collabLandingColorSwatch" value="${id.color}" style="display:none" onchange="SCCollab._onGuestColorChanged(this.value)"/></div>`;
  }
  html += '</div>';
  box.innerHTML = html;
}
function collabLandingNameChanged(v) {
  window.SCCollab._onGuestNameInput(v);
  const avatar = document.querySelector('#collabLandingIdentity .sc-avatar');
  if (avatar && !avatar.querySelector('img')) avatar.textContent = (v || '?').slice(0, 1).toUpperCase();
}
window._collabLandingOnIdentityChange = function () {
  const scr = document.getElementById('collabLandingScreen');
  if (scr && scr.classList.contains('visible')) renderCollabLandingIdentity();
};

function closeCollabLandingScreen() {
  document.getElementById('collabLandingScreen').classList.remove('visible');
  document.getElementById('editorContainer').style.display = 'flex';
  if (!_currentDocId) { _currentDocId = genId(); scheduleAutoSave(); }
}

function closeCollabBanner() {
  if (window.SCCollab && typeof window.SCCollab.dismissBanner === 'function') window.SCCollab.dismissBanner();
}

function collabLandingSwitchTab(tab) {
  const isCreate = tab === 'create';
  document.getElementById('collabTabCreate').classList.toggle('active', isCreate);
  document.getElementById('collabTabJoin').classList.toggle('active', !isCreate);
  document.getElementById('collabPanelCreate').style.display = isCreate ? 'flex' : 'none';
  document.getElementById('collabPanelJoin').style.display = isCreate ? 'none' : 'flex';
}

// Import a base .scd before creating a room — same parsing as the
// normal Import tool, minus the Recents-specific bookkeeping.
function collabImportBase(file) {
  if (!file) return;
  const status = document.getElementById('collabImportStatus');
  const badge  = document.getElementById('collabImportBadge');
  badge.style.display = 'none';
  if (!file.name.toLowerCase().endsWith('.scd')) {
    status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Only .scd files can be imported.';
    return;
  }
  status.style.color = 'var(--ui-link)'; status.textContent = 'Reading file…';
  const r = new FileReader();
  r.onload = async e => {
    try {
      let data = JSON.parse(e.target.result);
      if (data && data.scdEnc) { status.textContent = 'Locked — waiting for key image…'; data = await scdUnlockIfNeeded(data, file.name); }
      if (!data.pages) throw new Error('Not a valid SCD file');
      status.textContent = 'Loading…';
      await DOC.flush();
      const newId = genId();
      const importTitle = data.title || file.name.replace(/\.scd$/i, '') || 'Imported Document';
      data.title = importTitle;
      _currentDocIsLive = false;
      _currentDocDriveId = null;
      _currentDocId = newId;
      DOC.lockedTitle = importTitle;
      loadData(data);
      document.getElementById('docTitle').value = importTitle;
      await DOC.saveLocal();
      status.textContent = '';
      document.getElementById('collabImportBadgeName').textContent = importTitle;
      badge.style.display = 'flex';
    } catch (err) {
      status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Error: ' + err.message;
    }
  };
  r.onerror = () => { status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Failed to read file.'; };
  r.readAsText(file);
}

function collabLandingCreate() {
  const btn = document.getElementById('collabCreateBtn');
  const status = document.getElementById('collabCreateStatus');
  const passwordEnabled = document.getElementById('collabLPassToggle').checked;
  const password = passwordEnabled ? document.getElementById('collabLPassInput').value.replace(/\D/g, '').slice(0, 4) : '';
  const requireApproval = document.getElementById('collabLApprovalToggle').checked;
  if (passwordEnabled && password.length !== 4) {
    status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Enter a 4-digit password, or turn the password toggle off.';
    return;
  }
  status.style.color = 'var(--ui-link)'; status.textContent = 'Creating room…';
  btn.disabled = true;
  window.SCCollab.startSession({ passwordEnabled, password, requireApproval });
}

function collabLandingJoin() {
  const status = document.getElementById('collabJoinStatus');
  status.style.color = '';
  const code = document.getElementById('collabLJoinCode').value.trim();
  const password = document.getElementById('collabLJoinPassword').value.trim();
  if (!code) { status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Enter a room code first.'; return; }
  status.style.color = 'var(--ui-link)'; status.textContent = 'Connecting…';
  document.getElementById('collabJoinBtn').disabled = true;
  window.SCCollab.joinSession(code, password);
}

function collabLandingCancelJoin() {
  window.SCCollab.cancelJoin();
  window._collabLandingOnAwaitingCancelled();
}

// Hooks called by SCCollab (window.SCCollab) on state changes so this
// landing screen — a separate entry point from the in-editor sidebar
// dropdown — can react without polling.
window._collabLandingOnConnected = function (info) {
  const scr = document.getElementById('collabLandingScreen');
  if (scr && scr.classList.contains('visible')) {
    scr.classList.remove('visible');
    document.getElementById('editorContainer').style.display = 'flex';
    if (typeof showToast === 'function') {
      showToast(info.isHost ? `Room created — code ${info.roomCode}` : `Joined room ${info.roomCode}`, 'success');
    }
  }
};
window._collabLandingOnAwaitingApproval = function () {
  document.getElementById('collabJoinBtn').disabled = true;
  document.getElementById('collabJoinStatus').textContent = '';
  document.getElementById('collabWaitingBox').style.display = 'block';
};
// A join that was refused for a fixable reason (currently: the room
// doesn't allow add-ons) needs to say so in the panel, not only in a
// toast that scrolls away before it's read.
window._collabLandingOnJoinError = function (message) {
  const status = document.getElementById('collabJoinStatus');
  if (status) { status.textContent = message; status.style.color = 'hsl(calc(1.4 * var(--sc-hk,1) + var(--sc-rb,0)) calc(77.2% * var(--sc-rs,1)) calc(55.3% + var(--sc-rl,0%)))'; }
  const btn = document.getElementById('collabJoinBtn');
  if (btn) btn.disabled = false;
  const wait = document.getElementById('collabWaitingBox');
  if (wait) wait.style.display = 'none';
};
window._collabLandingOnAwaitingCancelled = function () {
  document.getElementById('collabWaitingBox').style.display = 'none';
  document.getElementById('collabCreateBtn').disabled = false;
  document.getElementById('collabJoinBtn').disabled = false;
};

/* ═══════════════════════════════════════════════════════
   INIT
═══════════════════════════════════════════════════════ */
window.addEventListener('load', async () => {
  // Init DB early
  openDB().catch(e => console.warn('DB init error', e));
  // Add-ons must finish before the editor becomes visible.
  // Check converter hashes first (scd2pdf / scd2jpg / old2new)
  try { await scBackfillDocIds(); } catch(e) { console.warn('[docId backfill]', e); }
  if (await checkConverterHash()) return;
  if (await checkApiHash()) return;
  if (await checkManageHash()) return;
  if (await checkImportHash()) return;
  // Check hash before showing editor
  if (await checkRecentsHash()) return;
  if (await checkCollabHash()) return;
  await waitForSugarcaneAddons();
  setTimeout(() => {
    document.getElementById('loadingScreen').style.display = 'none';
    document.getElementById('editorContainer').style.display = 'flex';
    initEditor();
    // Create an initial doc ID for the blank document
    if (!_currentDocId) {
      _currentDocId = genId();
      scheduleAutoSave();
    }
  }, 900);
});

function initEditor() {
  bindPages();
  updatePageIndicator();
  updateWordCount();
  startOverflowCheck();
  initTheme();
  initTips();
  certResyncAll();
  certStartWatching();
  loadTemplateFromHash();
  loadPopupCollapseStates();
  document.getElementById('editorAreaWrapper').addEventListener('scroll', updatePageIndicator);
  document.addEventListener('click', onDocClick);
  document.addEventListener('scroll', syncResizeHandle, true);
  // Suppress browser default context menu everywhere (we use our own)
  document.addEventListener('contextmenu', e => { e.preventDefault(); }, true);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      closeAllMdl();
      closeFontChooser();
      hideTextPopup(); hideHrPopup(); hideImgPopup(); hideBannerPopup();
      closeWinMenu();
      if (window.SCTheme) SCTheme.close();
      closeRecentsScreen();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'p') {
      e.preventDefault();
      openExportModal();
    }
    // Block Ctrl+S as native save (no-op but prevent dialog)
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
      e.preventDefault();
      dbSaveCurrent().then(() => showToast('Saved to Recents', 'success'));
    }
  });
  document.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('beforeprint', e => e.stopImmediatePropagation(), true);

  // Prevent native cut/copy/paste from browser bar interference
  // (We use custom popups, not disabling keyboard shortcuts for accessibility)
}

/* ═══════════════════════════════════════════════════════
   POPUP COLLAPSE (cookie-persisted)
═══════════════════════════════════════════════════════ */
const POPUP_COLLAPSE_KEYS = {
  textPopup: 'tpCollapsed',
  imgPopup: 'imgCollapsed',
  hrPopup: 'hrCollapsed',
  tableCtxMenu: 'tblCollapsed',
};

/* ════════════════════════════════════════════════════════════════
   COLOR CHOOSER  — ColorLabs colorchooser1.html integration
   ════════════════════════════════════════════════════════════════ */
(function(){
  const CC_URL = 'https://mahi902.github.io/Oryn/ColorLabs/colorchooser1.html';
  let _ccTargetId = null;  // ID of the hidden <input type="color"> we're controlling
  let _ccCallback = null;  // optional extra callback after color applied

  /* Theme helper */
  function _ccTheme(){
    return document.body.classList.contains('dark') ? 'dark' : 'light';
  }

  /* Build iframe URL */
  function _ccBuildUrl(currentColor){
    let hash = 'theme='+_ccTheme();
    if(currentColor) hash += '|currentcolor='+encodeURIComponent(currentColor);
    return CC_URL + '#' + hash;
  }

  /* Open overlay */
  window.openColorChooser = function(inputId, triggerBtn){
    _ccTargetId = inputId;
    _ccCallback = null;
    const inp = document.getElementById(inputId);
    const current = inp ? inp.value : null;
    const frame = document.getElementById('ccFrame');
    frame.src = _ccBuildUrl(current);
    document.getElementById('ccOverlay').classList.add('open');
  };

  /* Open for dynamic cmarg items (template-generated) */
  window.openColorChooserDynamic = function(btn, callbackFnName, index){
    _ccTargetId = null;
    const fill = btn.querySelector('.cc-swatch-fill');
    const current = fill ? fill.style.background : null;
    _ccCallback = function(hex){
      // update the swatch button fill
      if(fill) fill.style.background = hex;
      // fire the original callback
      const fn = window[callbackFnName];
      if(typeof fn === 'function') fn(index, hex);
    };
    const frame = document.getElementById('ccFrame');
    frame.src = _ccBuildUrl(current||'#000000');
    document.getElementById('ccOverlay').classList.add('open');
  };

  /* Close overlay */
  function _ccClose(){
    document.getElementById('ccOverlay').classList.remove('open');
    document.getElementById('ccFrame').src = '';
    _ccTargetId = null;
    _ccCallback = null;
  }

  /* Click backdrop to cancel */
  window.ccOverlayClick = function(e){
    if(e.target === document.getElementById('ccOverlay')) _ccClose();
  };

  /* Apply chosen color to the hidden input & fire its events */
  function _ccApply(hex){
    if(_ccCallback){
      _ccCallback(hex);
      _ccClose();
      return;
    }
    if(!_ccTargetId) return;
    const inp = document.getElementById(_ccTargetId);
    if(!inp) return;
    inp.value = hex;
    // Update swatch button fill
    const btn = document.getElementById(_ccTargetId+'_btn');
    if(btn){
      const fill = btn.querySelector('.cc-swatch-fill');
      if(fill) fill.style.background = hex;
    }
    // Fire events so existing handlers run
    inp.dispatchEvent(new Event('input', {bubbles:true}));
    inp.dispatchEvent(new Event('change', {bubbles:true}));
    _ccClose();
  }

  /* Listen for postMessage from iframe */
  window.addEventListener('message', function(ev){
    const d = ev.data;
    if(!d) return;
    /* ColorLabs versions use object messages; accept the common aliases too
       so the integration remains compatible if the chooser's event label
       changes without changing its actual color payload. */
    if(typeof d === 'object'){
      const type = String(d.type || d.action || '').toLowerCase();
      const color = d.color || d.hex || d.value || d.currentcolor;
      if(/^(cc-)?(applied|apply|selected|picked|done)$/.test(type) || /color/.test(type) && /(appl|select|pick|done)/.test(type)){
        if(typeof color === 'string') _ccApply(color);
      } else if(type === 'cc-cancelled' || type === 'cancelled' || type === 'cancel'){
        _ccClose();
      }
    } else if(typeof d === 'string' && /^#[0-9a-f]{6}$/i.test(d.trim())){
      _ccApply(d.trim());
    }
  });

  /* Also watch iframe hash changes as fallback */
  const frame = document.getElementById('ccFrame');
  if(frame){
    frame.addEventListener('load', function(){
      try{
        const h = frame.contentWindow.location.hash;
        if(h.startsWith('#applied')){
          const hex = h.replace('#applied','');
          if(/^#[0-9a-fA-F]{6}$/.test(hex)) _ccApply(hex);
        } else if(h === '#cancelled'){
          _ccClose();
        }
      }catch(e){}
    });
  }

  /* Keyboard: Escape closes */
  document.addEventListener('keydown', function(e){
    if(e.key==='Escape' && document.getElementById('ccOverlay').classList.contains('open')){
      _ccClose();
    }
  });
})();

/* ════════════════════════════════════════════════════════════════
   GLOBAL COLOR INPUT BRIDGE — route every <input type="color">
   through the ColorLabs chooser instead of the browser's native picker.
   Existing ColorLabs swatches are preserved; newly-created/dynamic color
   inputs are automatically converted too.
   ════════════════════════════════════════════════════════════════ */
(function(){
  let colorSeq = 0;

  function ensureColorId(inp){
    if(!inp.id){
      colorSeq++;
      inp.id = 'clColorInput_' + Date.now().toString(36) + '_' + colorSeq;
    }
    return inp.id;
  }

  function makeSwatch(inp){
    if(!inp || inp.type !== 'color') return;
    if(inp.dataset.colorlabsManaged === '1') return;

    const id = ensureColorId(inp);
    inp.dataset.colorlabsManaged = '1';
    inp.style.setProperty('display', 'none', 'important');
    inp.setAttribute('aria-hidden', 'true');
    inp.tabIndex = -1;

    // If an existing ColorLabs button already controls this input, just mark it.
    let btn = document.getElementById(id + '_btn');
    if(btn){
      inp.dataset.colorlabsButton = id + '_btn';
      const fill = btn.querySelector('.cc-swatch-fill');
      if(fill) fill.style.background = inp.value || '#000000';
      return;
    }

    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cc-swatch-btn';
    btn.id = id + '_btn';
    btn.title = inp.title || 'Choose color';
    btn.setAttribute('aria-label', btn.title);
    btn.innerHTML = '<span class="cc-swatch-fill"></span>';
    btn.querySelector('.cc-swatch-fill').style.background = inp.value || '#000000';
    btn.addEventListener('click', function(e){
      e.preventDefault();
      e.stopPropagation();
      window.openColorChooser(id, btn);
    });
    inp.insertAdjacentElement('afterend', btn);
    inp.dataset.colorlabsButton = btn.id;

    // Keep the ColorLabs swatch synchronized with existing handlers.
    const sync = function(){
      const fill = btn.querySelector('.cc-swatch-fill');
      if(fill) fill.style.background = inp.value || '#000000';
    };
    inp.addEventListener('input', sync);
    inp.addEventListener('change', sync);
  }

  function scanColorInputs(root){
    if(!root) return;
    if(root.nodeType === 1 && root.matches && root.matches('input[type="color"]')) makeSwatch(root);
    const list = root.querySelectorAll ? root.querySelectorAll('input[type="color"]') : [];
    for(const inp of list) makeSwatch(inp);
  }

  function init(){
    /* Hard-block the browser's native color picker.  Some controls are created
       by other modules before/after this bridge runs, and some browsers can
       still open the native picker from a programmatic label/control click.
       Route every color-input interaction to ColorLabs in the capture phase. */
    function blockNativeColorInput(e){
      const inp = e.target && e.target.closest ? e.target.closest('input[type=\"color\"]') : null;
      if(!inp) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const id = ensureColorId(inp);
      const btn = document.getElementById(id + '_btn');
      window.openColorChooser(id, btn || null);
    }
    document.addEventListener('pointerdown', blockNativeColorInput, true);
    document.addEventListener('mousedown', blockNativeColorInput, true);
    document.addEventListener('click', function(e){
      const inp = e.target && e.target.closest ? e.target.closest('input[type=\"color\"]') : null;
      if(!inp) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);

    scanColorInputs(document);
    const observer = new MutationObserver(function(mutations){
      for(const m of mutations){
        for(const node of m.addedNodes){
          if(node.nodeType === 1) scanColorInputs(node);
        }
      }
    });
    observer.observe(document.documentElement, {childList:true, subtree:true});
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
/* ════════════════════════════════════════════════════════════════ */

/* ════════════════════════════════════════════════════════════════
   ACTION CONFIRMATION  — ColorLabs actionconfirmation1.html integration
   ════════════════════════════════════════════════════════════════ */
(function(){
  const AC_URL = 'https://mahi902.github.io/Oryn/ColorLabs/actionconfirmation1.html';
  let _acCallback = null;

  /* Theme helper */
  function _acTheme(){
    return document.body.classList.contains('dark') ? 'dark' : 'light';
  }

  /* Build iframe URL from options */
  function _acBuildUrl(opts){
    const parts = ['theme=' + _acTheme()];
    if (opts.confirmation)
      parts.push('confirmation=' + encodeURIComponent(opts.confirmation));
    if (opts.continuetxt)
      parts.push('continuetxt=' + encodeURIComponent(opts.continuetxt));
    if (opts.confirmationrequirement)
      parts.push('confirmationrequirement=' + encodeURIComponent(opts.confirmationrequirement));
    if (opts.actioncomplete)
      parts.push('actioncomplete=' + encodeURIComponent(opts.actioncomplete));
    if (opts.donebtntxt)
      parts.push('donebtntxt=' + encodeURIComponent(opts.donebtntxt));
    return AC_URL + '#' + parts.join('|');
  }

  /* Open overlay */
  window.openActionConfirmation = function(opts){
    _acCallback = opts.onConfirmed || null;
    const frame = document.getElementById('acFrame');
    frame.src = _acBuildUrl(opts);
    document.getElementById('acOverlay').classList.add('open');
  };

  /* Close overlay */
  function _acClose(){
    document.getElementById('acOverlay').classList.remove('open');
    // Slight delay before clearing src to let the close animation finish
    setTimeout(() => { document.getElementById('acFrame').src = ''; }, 200);
    _acCallback = null;
  }

  /* Backdrop click closes */
  window.acOverlayClick = function(e){
    if (e.target === document.getElementById('acOverlay')) _acClose();
  };

  /* Listen for postMessage from iframe */
  window.addEventListener('message', function(ev){
    if (!ev.data || typeof ev.data !== 'object') return;
    if (ev.data.type === 'ac-confirmed'){
      const cb = _acCallback;
      _acClose();
      if (typeof cb === 'function') cb();
    } else if (ev.data.type === 'ac-cancelled'){
      _acClose();
    }
  });

  /* Hash-change fallback (same-origin) */
  const frame = document.getElementById('acFrame');
  if (frame){
    frame.addEventListener('load', function(){
      try {
        const h = frame.contentWindow.location.hash;
        if (h === '#action'){
          const cb = _acCallback;
          _acClose();
          if (typeof cb === 'function') cb();
        } else if (h === '#cancel'){
          _acClose();
        }
      } catch(e) {}
    });
  }

  /* Escape key closes */
  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape' && document.getElementById('acOverlay').classList.contains('open')){
      _acClose();
    }
  });
})();
/* ════════════════════════════════════════════════════════════════ */

/* ════════════════════════════════════════════════════════════════
   INSERT DRAW  — ColorLabs draw1.html integration
   ════════════════════════════════════════════════════════════════ */
(function(){
  const DRAW_URL = 'https://mahi902.github.io/Oryn/ColorLabs/draw1.html';

  function _drawTheme(){
    return document.body.classList.contains('dark') ? 'dark' : 'light';
  }

  /* Open — save caret with the standard saveRange() */
  window.openDrawOverlay = function(){
    saveRange();
    const frame = document.getElementById('drawFrame');
    frame.src = DRAW_URL + '#theme=' + _drawTheme() + '|title=Insert+Draw';
    openMdl('drawOverlay');
  };

  /* Close — shared closeMdl, plus unload the iframe once the close animation finishes */
  window.closeDrawOverlay = function(){
    closeMdl('drawOverlay');
    setTimeout(() => { document.getElementById('drawFrame').src = ''; }, 200);
  };

  /* Insert the drawing — same pipeline as insertImage() */
  function _drawInsert(dataUrl){
    const img = makeImg(dataUrl);
    img.style.maxWidth = '100%';
    img.style.height = 'auto';
    restoreRange();
    insertAtCursor(img);
    closeDrawOverlay();
    scheduleAutoSave();
  }

  /* postMessage from iframe */
  window.addEventListener('message', function(ev){
    if (!ev.data || typeof ev.data !== 'object') return;
    if (ev.data.type === 'draw-done'){
      _drawInsert(ev.data.dataUrl);
    } else if (ev.data.type === 'draw-cancelled'){
      closeDrawOverlay();
    }
  });

  /* Escape key */
  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape' && document.getElementById('drawOverlay').classList.contains('open')){
      closeDrawOverlay();
    }
  });
})();
/* ════════════════════════════════════════════════════════════════ */

/* ════ INSERT MIND MAP ════ */
(function(){
  const $=id=>document.getElementById(id), ROOT='n1';
  let S, hist=[], fut=[], pan={x:0,y:0}, z=1, sel=null, editing=false, inited=false, linking=null, AC='#2563eb';
  const stage=$('mmStage'), svg=$('mmSvg'), tools=$('mmTools'), hint=$('mmHint'), HINT0=hint.textContent;
  const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  /* solid accent colour (--ui-accent is a gradient, so resolve a real colour for SVG / canvas) */
  function accent(){try{const p=document.createElement('i');p.style.cssText='position:fixed;left:-99px;color:var(--ui-link)';document.body.appendChild(p);const c=getComputedStyle(p).color;p.remove();if(c&&!/^rgba\(0, 0, 0, 0\)$/.test(c))AC=c}catch(e){}return AC}
  function ink(c){const m=/^#?([0-9a-f]{6})$/i.exec((c||'').trim());if(!m)return '#1e293b';const v=parseInt(m[1],16),r=v>>16,g=(v>>8)&255,b=v&255;return (0.299*r+0.587*g+0.114*b)>150?'#1e293b':'#ffffff'}
  const hasL=(a,b)=>S.l.findIndex(p=>(p[0]===a&&p[1]===b)||(p[0]===b&&p[1]===a));
  function lpath(a,b){let sx,sy,ex,ey,c1x,c1y,c2x,c2y;
    if(Math.abs(b.x-a.x)>=(a.w+b.w)/2){const d=b.x>=a.x?1:-1;sx=a.x+d*a.w/2;sy=a.y;ex=b.x-d*b.w/2;ey=b.y;const mx=(sx+ex)/2;c1x=mx;c1y=sy;c2x=mx;c2y=ey}
    else{const d=b.y>=a.y?1:-1;sx=a.x;sy=a.y+d*a.h/2;ex=b.x;ey=b.y-d*b.h/2;const my=(sy+ey)/2;c1x=sx;c1y=my;c2x=ex;c2y=my}
    return {sx,sy,ex,ey,c1x,c1y,c2x,c2y}}
  const wrap=t=>{const w=(t||' ').split(/\s+/),L=[];let c='';w.forEach(x=>{if((c+' '+x).trim().length>20&&c){L.push(c);c=x}else c=(c+' '+x).trim()});L.push(c);return L};
  function meas(n){n.l=wrap(n.t);const m=Math.max(...n.l.map(s=>s.length));n.w=Math.max(96,m*8.2+34);n.h=n.l.length*19+22}
  function reset(){S={n:{n1:{id:'n1',t:'Central idea',x:0,y:0,p:null,c:''}},id:1,l:[]};meas(S.n.n1);hist=[];fut=[];sel=ROOT;stopLink()}
  const snap=()=>{hist.push(JSON.stringify(S));if(hist.length>60)hist.shift();fut=[];btns()};
  function restore(j){S=JSON.parse(j);S.l=S.l||[];Object.values(S.n).forEach(meas);if(!S.n[sel])sel=ROOT;stopLink()}
  function btns(){$('mmUndo').disabled=!hist.length;$('mmRedo').disabled=!fut.length}
  const kids=(id,side)=>Object.values(S.n).filter(k=>k.p===id).filter((k,i)=>side==null||((i%2===0)===(side>0)));
  const H=id=>{const k=kids(id);return Math.max(S.n[id].h+16,k.reduce((a,c)=>a+H(c.id),0))};
  function place(id,list,dir){const n=S.n[id];let y=n.y-list.reduce((a,c)=>a+H(c.id),0)/2;list.forEach(k=>{const h=H(k.id);k.x=n.x+dir*(n.w/2+56+k.w/2);k.y=y+h/2;y+=h;place(k.id,kids(k.id),dir)})}
  function layout(){const r=S.n[ROOT];r.x=0;r.y=0;place(ROOT,kids(ROOT,1),1);place(ROOT,kids(ROOT,-1),-1)}
  function fit(){const a=Object.values(S.n);let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;a.forEach(n=>{x0=Math.min(x0,n.x-n.w/2);x1=Math.max(x1,n.x+n.w/2);y0=Math.min(y0,n.y-n.h/2);y1=Math.max(y1,n.y+n.h/2)});
    const W=stage.clientWidth,Hh=stage.clientHeight;z=Math.max(.2,Math.min(1.2,(W-60)/(x1-x0),(Hh-60)/(y1-y0)));pan.x=W/2-(x0+x1)/2*z;pan.y=Hh/2-(y0+y1)/2*z;draw()}
  function draw(){
    let s='<g transform="translate('+pan.x+' '+pan.y+') scale('+z+')">';
    const A=Object.values(S.n);
    A.forEach(n=>{if(!n.p)return;const p=S.n[n.p],d=n.x>=p.x?1:-1,sx=p.x+d*p.w/2,ex=n.x-d*n.w/2,mx=(sx+ex)/2;
      s+='<path d="M'+sx+' '+p.y+'C'+mx+' '+p.y+' '+mx+' '+n.y+' '+ex+' '+n.y+'" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>'});
    const ac=accent();
    S.l.forEach(p=>{const a=S.n[p[0]],b=S.n[p[1]];if(!a||!b)return;const q=lpath(a,b);
      s+='<path d="M'+q.sx+' '+q.sy+'C'+q.c1x+' '+q.c1y+' '+q.c2x+' '+q.c2y+' '+q.ex+' '+q.ey+'" fill="none" stroke="'+ac+'" stroke-width="2" stroke-dasharray="7 5" stroke-linecap="round" opacity=".85"/>'});
    A.forEach(n=>{const root=!n.p,f=n.c||(root?ac:'var(--ui-shell)'),tc=n.c?ink(n.c):(root?'#fff':'var(--ui-text)'),on=n.id===sel||n.id===linking;
      s+='<g data-id="'+n.id+'"><rect x="'+(n.x-n.w/2)+'" y="'+(n.y-n.h/2)+'" width="'+n.w+'" height="'+n.h+'" rx="14" style="fill:'+f+';stroke:'+(on?ac:'#cbd5e1')+'" stroke-width="'+(on?3:1.5)+'" filter="drop-shadow(0 2px 4px rgba(0,0,0,.1))"/>';
      n.l.forEach((l,i)=>{s+='<text x="'+n.x+'" y="'+(n.y-(n.l.length-1)*9.5+i*19+5)+'" text-anchor="middle" style="fill:'+tc+'">'+esc(l)+'</text>'});s+='</g>'});
    svg.innerHTML=s+'</g>';
    stage.style.backgroundSize=(22*z)+'px '+(22*z)+'px';stage.style.backgroundPosition=pan.x+'px '+pan.y+'px';
    $('mmZv').textContent=Math.round(z*100)+'%';place_tools()}
  function place_tools(){const n=sel&&S.n[sel];if(!n||editing||linking){tools.classList.remove('on');return}
    tools.classList.add('on');const W=stage.clientWidth,tw=tools.offsetWidth||190,sx=n.x*z+pan.x,top=(n.y-n.h/2)*z+pan.y-48;
    tools.style.left=Math.max(6,Math.min(W-tw-6,sx-tw/2))+'px';tools.style.top=(top<6?(n.y+n.h/2)*z+pan.y+10:top)+'px';
    tools.querySelector('[data-a=del]').style.display=sel===ROOT?'none':''}
  function add(parent,startEdit){snap();const id='n'+(++S.id),n={id,t:'New idea',x:0,y:0,p:parent,c:''};meas(n);S.n[id]=n;layout();sel=id;draw();if(startEdit)edit()}
  function del(){if(!sel||sel===ROOT)return;snap();const go=i=>Object.values(S.n).filter(k=>k.p===i).forEach(k=>go(k.id));const rm=i=>{Object.values(S.n).filter(k=>k.p===i).forEach(k=>rm(k.id));delete S.n[i]};const p=S.n[sel].p;rm(sel);S.l=S.l.filter(q=>S.n[q[0]]&&S.n[q[1]]);sel=p;layout();draw()}
  function edit(){const n=S.n[sel];if(!n)return;stopLink();editing=true;tools.classList.remove('on');
    const i=document.createElement('input');i.className='mm-input';i.value=n.t;i.style.left=(n.x*z+pan.x)+'px';i.style.top=(n.y*z+pan.y)+'px';i.style.width=Math.max(150,n.w*z)+'px';stage.appendChild(i);i.focus();i.select();
    let done=false;const fin=ok=>{if(done)return;done=true;const v=i.value.trim();if(ok&&v&&v!==n.t){snap();n.t=v;meas(n);layout()}i.remove();editing=false;draw()};
    i.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter')fin(true);else if(e.key==='Escape')fin(false)};i.onblur=()=>fin(true)}
  function startLink(){if(!sel||!S.n[sel])return;linking=sel;tools.classList.remove('on');hint.textContent='Tap another node to link it · tap a linked node to unlink · tap empty space to cancel';draw()}
  function stopLink(){if(linking===null)return;linking=null;hint.textContent=HINT0}
  function toggleLink(to){const a=linking,i=hasL(a,to);snap();if(i>=0)S.l.splice(i,1);else S.l.push([a,to]);stopLink();sel=to;draw()}
  function pickColor(){const n=S.n[sel];if(!n)return;const id=sel,cur=n.c||'#fde68a';
    window.__mmColor=(i,hex)=>{if(!S.n[id])return;snap();S.n[id].c=hex;draw()};
    const fake={querySelector:()=>({style:{background:cur}})};
    if(typeof window.openColorChooserDynamic==='function')window.openColorChooserDynamic(fake,'__mmColor',0)}
  /* pointers: mouse + touch + pen */
  const P=new Map();let drag=null,pinch=null,moved=false,lastTap={id:null,t:0};
  svg.addEventListener('pointerdown',e=>{if(editing)return;svg.setPointerCapture(e.pointerId);P.set(e.pointerId,{x:e.clientX,y:e.clientY});moved=false;
    if(P.size===2){const[a,b]=[...P.values()];pinch={d:Math.hypot(a.x-b.x,a.y-b.y),z};drag=null;return}
    const g=e.target.closest('[data-id]'),r=stage.getBoundingClientRect();
    if(linking){const to=g&&g.dataset.id;P.clear();drag=null;if(to&&to!==linking)toggleLink(to);else{stopLink();draw()}return}
    if(g){sel=g.dataset.id;const n=S.n[sel];drag={k:'node',ox:(e.clientX-r.left-pan.x)/z-n.x,oy:(e.clientY-r.top-pan.y)/z-n.y,snapped:false}}
    else drag={k:'pan',sx:e.clientX-pan.x,sy:e.clientY-pan.y};draw()});
  svg.addEventListener('pointermove',e=>{if(!P.has(e.pointerId))return;const r=stage.getBoundingClientRect();P.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pinch&&P.size===2){const[a,b]=[...P.values()],nz=Math.max(.2,Math.min(3,pinch.z*Math.hypot(a.x-b.x,a.y-b.y)/pinch.d)),mx=(a.x+b.x)/2-r.left,my=(a.y+b.y)/2-r.top,wx=(mx-pan.x)/z,wy=(my-pan.y)/z;z=nz;pan.x=mx-wx*z;pan.y=my-wy*z;moved=true;draw();return}
    if(!drag)return;
    if(drag.k==='node'){const n=S.n[sel],nx=(e.clientX-r.left-pan.x)/z-drag.ox,ny=(e.clientY-r.top-pan.y)/z-drag.oy;
      if(!moved&&Math.hypot(nx-n.x,ny-n.y)*z<5)return;if(!drag.snapped){snap();drag.snapped=true}moved=true;n.x=nx;n.y=ny}
    else{const nx=e.clientX-drag.sx,ny=e.clientY-drag.sy;if(!moved&&Math.hypot(nx-pan.x,ny-pan.y)<4)return;moved=true;pan.x=nx;pan.y=ny}
    draw()});
  const up=e=>{if(!P.has(e.pointerId))return;P.delete(e.pointerId);if(P.size<2)pinch=null;
    if(!moved&&drag&&P.size===0){if(drag.k==='node'){const t=Date.now();if(lastTap.id===sel&&t-lastTap.t<350){lastTap.id=null;edit();return}lastTap={id:sel,t}}else{sel=null;draw()}}
    if(!P.size)drag=null};
  svg.addEventListener('pointerup',up);svg.addEventListener('pointercancel',up);
  svg.addEventListener('wheel',e=>{e.preventDefault();const r=stage.getBoundingClientRect(),mx=e.clientX-r.left,my=e.clientY-r.top,nz=Math.max(.2,Math.min(3,z*(e.deltaY<0?1.1:.91))),wx=(mx-pan.x)/z,wy=(my-pan.y)/z;z=nz;pan.x=mx-wx*z;pan.y=my-wy*z;draw()},{passive:false});
  /* toolbars */
  tools.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(!b)return;const a=b.dataset.a;
    if(a==='child')add(sel,true);else if(a==='sib')add(S.n[sel].p||sel,true);else if(a==='edit')edit();else if(a==='del')del();
    else if(a==='link')startLink();
    else if(a==='color')pickColor()});
  $('mmUndo').onclick=()=>{if(!hist.length)return;fut.push(JSON.stringify(S));restore(hist.pop());btns();draw()};
  $('mmRedo').onclick=()=>{if(!fut.length)return;hist.push(JSON.stringify(S));restore(fut.pop());btns();draw()};
  $('mmLayout').onclick=()=>{snap();layout();fit()};$('mmFit').onclick=fit;
  const zoomC=f=>{const W=stage.clientWidth/2,Hh=stage.clientHeight/2,wx=(W-pan.x)/z,wy=(Hh-pan.y)/z;z=Math.max(.2,Math.min(3,z*f));pan.x=W-wx*z;pan.y=Hh-wy*z;draw()};
  $('mmZi').onclick=()=>zoomC(1.2);$('mmZo').onclick=()=>zoomC(1/1.2);
  $('mmClear').onclick=()=>{if(Object.keys(S.n).length>1&&!confirm('Start over with an empty mind map?'))return;reset();layout();fit();btns()};
  document.addEventListener('keydown',e=>{if(!$('mindmapOverlay').classList.contains('open')||editing||!sel)return;if(linking){if(e.key==='Escape'){e.stopImmediatePropagation();stopLink();draw()}return}
    if(e.key==='Tab'){e.preventDefault();add(sel,true)}else if(e.key==='Enter'){e.preventDefault();add(S.n[sel].p||sel,true)}
    else if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();del()}else if(e.key==='F2'){edit()}
    else if((e.ctrlKey||e.metaKey)&&e.key==='z'){e.preventDefault();$('mmUndo').click()}else if((e.ctrlKey||e.metaKey)&&e.key==='y'){e.preventDefault();$('mmRedo').click()}});
  new ResizeObserver(()=>{if($('mindmapOverlay').classList.contains('open'))draw()}).observe(stage);
  /* export to PNG (transparent) */
  function png(){const A=Object.values(S.n);let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;A.forEach(n=>{x0=Math.min(x0,n.x-n.w/2);x1=Math.max(x1,n.x+n.w/2);y0=Math.min(y0,n.y-n.h/2);y1=Math.max(y1,n.y+n.h/2)});
    const pd=30,sc=2,c=document.createElement('canvas');c.width=(x1-x0+pd*2)*sc;c.height=(y1-y0+pd*2)*sc;const g=c.getContext('2d');g.scale(sc,sc);g.translate(pd-x0,pd-y0);
    const ac=accent();
    g.lineWidth=2;g.lineCap='round';g.strokeStyle='#94a3b8';
    A.forEach(n=>{if(!n.p)return;const p=S.n[n.p],d=n.x>=p.x?1:-1,sx=p.x+d*p.w/2,ex=n.x-d*n.w/2,mx=(sx+ex)/2;g.beginPath();g.moveTo(sx,p.y);g.bezierCurveTo(mx,p.y,mx,n.y,ex,n.y);g.stroke()});
    g.setLineDash([7,5]);g.strokeStyle=ac;
    S.l.forEach(p=>{const a=S.n[p[0]],b=S.n[p[1]];if(!a||!b)return;const q=lpath(a,b);g.beginPath();g.moveTo(q.sx,q.sy);g.bezierCurveTo(q.c1x,q.c1y,q.c2x,q.c2y,q.ex,q.ey);g.stroke()});
    g.setLineDash([]);g.strokeStyle='#94a3b8';
    g.font='500 14px '+getComputedStyle(document.body).fontFamily;g.textAlign='center';g.textBaseline='middle';
    A.forEach(n=>{g.save();g.shadowColor='rgba(0,0,0,.12)';g.shadowBlur=6;g.shadowOffsetY=2;g.fillStyle=n.c||(n.p?'#fff':ac);g.beginPath();g.roundRect(n.x-n.w/2,n.y-n.h/2,n.w,n.h,14);g.fill();g.restore();
      g.strokeStyle='#cbd5e1';g.lineWidth=1.5;g.stroke();g.fillStyle=n.c?ink(n.c):(n.p?'#1e293b':'#fff');n.l.forEach((l,i)=>g.fillText(l,n.x,n.y-(n.l.length-1)*9.5+i*19))});
    return c.toDataURL('image/png')}
  $('mmInsert').onclick=()=>{sel=null;const url=png();restoreRange();const img=makeImg(url);img.style.maxWidth='100%';img.style.height='auto';insertAtCursor(img);window.closeMindmapOverlay();reset();scheduleAutoSave()};
  window.openMindmapOverlay=function(){saveRange();if(!S)reset();accent();openMdl('mindmapOverlay');if(!inited){inited=true;layout()}setTimeout(()=>{fit();btns()},60)};
  window.closeMindmapOverlay=function(){editing=false;stopLink();closeMdl('mindmapOverlay')};
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!editing&&!linking&&$('mindmapOverlay').classList.contains('open'))window.closeMindmapOverlay()});
  reset();
})();

/* ════ INSERT GRAPH ════ */
(function(){
  const $=id=>document.getElementById(id);
  const stage=$('gmStage'),cv=$('gmCanvas'),ctx=cv.getContext('2d'),tip=$('gmTip');
  const BASE=20;
  let pts=[],col={line:'#2563eb',pt:'#2563eb',fill:'#2563eb'};const CIN={line:'gmCLine',pt:'gmCPt',fill:'gmCFill'};
  let V={ox:0,oy:0,s:BASE},W=0,H=0,hover=-1,ready=false,ar='auto';
  const O=()=>({conn:$('gmConn').checked,fill:$('gmFill').checked,lbl:$('gmPtLbl').checked,grid:$('gmGrid').checked,nums:$('gmNums').checked,
    px:$('gmPX').checked,nx:$('gmNX').checked,py:$('gmPY').checked,ny:$('gmNY').checked,
    mpx:num('gmMPX'),mnx:num('gmMNX'),mpy:num('gmMPY'),mny:num('gmMNY'),freq:num('gmFreq'),
    lw:Math.max(1,num('gmLw')||2.5),ps:Math.max(2,num('gmPs')||5),xl:$('gmXl').value.trim()||'x',yl:$('gmYl').value.trim()||'y'});
  function num(id){const v=parseFloat($(id).value);return isFinite(v)?Math.abs(v):null}
  const fmt=n=>{const r=Math.round(n*1e6)/1e6;return String(r)};
  const rgba=(h,a)=>{const m=/^#?([0-9a-f]{6})$/i.exec(h||'');if(!m)return 'rgba(37,99,235,'+a+')';const v=parseInt(m[1],16);return 'rgba('+(v>>16)+','+((v>>8)&255)+','+(v&255)+','+a+')'};
  function nice(minUnits){const p=Math.pow(10,Math.floor(Math.log10(minUnits))),f=minUnits/p;return (f<=1?1:f<=2?2:f<=5?5:10)*p}
  const toX=x=>V.ox+x*V.s,toY=y=>V.oy-y*V.s,fromX=c=>(c-V.ox)/V.s,fromY=c=>(V.oy-c)/V.s;

  /* ── core renderer (used for the live view and the export) ── */
  function render(c,w,h,o,exporting){
    c.clearRect(0,0,w,h);
    const xmin=fromX(0),xmax=fromX(w),ymax=fromY(0),ymin=fromY(h);
    const xhi=o.mpx!=null?Math.min(xmax,o.mpx):xmax, xlo=o.mnx!=null?Math.max(xmin,-o.mnx):xmin;
    const yhi=o.mpy!=null?Math.min(ymax,o.mpy):ymax, ylo=o.mny!=null?Math.max(ymin,-o.mny):ymin;
    const g=nice(26/V.s), lstep=o.freq?o.freq:nice(54/V.s);
    c.save();c.beginPath();
    const cx0=toX(xlo),cx1=toX(xhi),cy0=toY(yhi),cy1=toY(ylo);
    c.rect(cx0,cy0,cx1-cx0,cy1-cy0);c.clip();
    /* grid */
    if(o.grid){c.strokeStyle='rgba(148,163,184,.30)';c.lineWidth=1;c.beginPath();
      for(let i=Math.ceil(xlo/g);i<=Math.floor(xhi/g);i++){if(!i)continue;const x=Math.round(toX(i*g))+.5;c.moveTo(x,cy0);c.lineTo(x,cy1)}
      for(let i=Math.ceil(ylo/g);i<=Math.floor(yhi/g);i++){if(!i)continue;const y=Math.round(toY(i*g))+.5;c.moveTo(cx0,y);c.lineTo(cx1,y)}
      c.stroke()}
    /* fill + line */
    if(o.conn&&o.fill&&pts.length>=3){c.beginPath();pts.forEach((p,i)=>i?c.lineTo(toX(p.x),toY(p.y)):c.moveTo(toX(p.x),toY(p.y)));c.closePath();c.fillStyle=rgba(col.fill,.25);c.fill()}
    c.restore();
    /* axes */
    c.strokeStyle='#64748b';c.lineWidth=2;c.lineCap='round';c.beginPath();
    if(o.px&&xhi>0){c.moveTo(toX(Math.max(0,xlo)),V.oy);c.lineTo(toX(xhi),V.oy)}
    if(o.nx&&xlo<0){c.moveTo(toX(Math.min(0,xhi)),V.oy);c.lineTo(toX(xlo),V.oy)}
    if(o.py&&yhi>0){c.moveTo(V.ox,toY(Math.max(0,ylo)));c.lineTo(V.ox,toY(yhi))}
    if(o.ny&&ylo<0){c.moveTo(V.ox,toY(Math.min(0,yhi)));c.lineTo(V.ox,toY(ylo))}
    c.stroke();
    /* arrowheads + axis titles */
    c.fillStyle='#64748b';c.font='600 12px Inter,system-ui,sans-serif';
    const ar=(x,y,a)=>{c.save();c.translate(x,y);c.rotate(a);c.beginPath();c.moveTo(0,0);c.lineTo(-8,-4);c.lineTo(-8,4);c.closePath();c.fill();c.restore()};
    if(o.px&&xhi>0&&toX(xhi)<=w+1){ar(toX(xhi),V.oy,0);c.textAlign='right';c.textBaseline='bottom';c.fillText(o.xl,Math.min(w-6,toX(xhi)-12),Math.min(h-4,Math.max(14,V.oy-8)))}
    if(o.py&&yhi>0&&toY(yhi)>=-1){ar(V.ox,toY(yhi),-Math.PI/2);c.textAlign='left';c.textBaseline='top';c.fillText(o.yl,Math.max(4,Math.min(w-30,V.ox+10)),Math.max(4,toY(yhi)+10))}
    /* numbers + ticks */
    if(o.nums){c.fillStyle='#64748b';c.font='11px Inter,system-ui,sans-serif';c.strokeStyle='#64748b';c.lineWidth=1.5;
      const ly=Math.min(h-14,Math.max(6,V.oy)),lx=Math.min(w-4,Math.max(32,V.ox));
      c.textAlign='center';c.textBaseline='top';
      for(let i=Math.ceil(xlo/lstep);i<=Math.floor(xhi/lstep);i++){if(!i)continue;const v=i*lstep;if((v>0&&!o.px)||(v<0&&!o.nx))continue;const x=toX(v);if(x<4||x>w-4)continue;
        c.beginPath();c.moveTo(x,V.oy-3);c.lineTo(x,V.oy+3);c.stroke();c.fillText(fmt(v),x,ly+6)}
      c.textAlign='right';c.textBaseline='middle';
      for(let i=Math.ceil(ylo/lstep);i<=Math.floor(yhi/lstep);i++){if(!i)continue;const v=i*lstep;if((v>0&&!o.py)||(v<0&&!o.ny))continue;const y=toY(v);if(y<8||y>h-8)continue;
        c.beginPath();c.moveTo(V.ox-3,y);c.lineTo(V.ox+3,y);c.stroke();c.fillText(fmt(v),lx-7,y)}
      c.textAlign='right';c.textBaseline='top';if(V.ox>0&&V.ox<w&&V.oy>0&&V.oy<h)c.fillText('0',V.ox-6,V.oy+6)}
    /* connecting line */
    if(o.conn&&pts.length>1){c.beginPath();c.strokeStyle=col.line;c.lineWidth=o.lw;c.lineJoin='round';c.lineCap='round';
      pts.forEach((p,i)=>i?c.lineTo(toX(p.x),toY(p.y)):c.moveTo(toX(p.x),toY(p.y)));c.stroke()}
    /* points */
    pts.forEach((p,i)=>{const x=toX(p.x),y=toY(p.y);c.beginPath();c.arc(x,y,o.ps+(!exporting&&i===hover?2:0),0,Math.PI*2);
      c.fillStyle=(!exporting&&i===hover)?'#dc2626':col.pt;c.fill();c.strokeStyle='#fff';c.lineWidth=2;c.stroke();
      if(o.lbl){c.fillStyle='#475569';c.font='11px Inter,system-ui,sans-serif';c.textAlign='left';c.textBaseline='bottom';c.fillText('('+fmt(p.x)+', '+fmt(p.y)+')',x+o.ps+3,y-o.ps)}});
  }
  function draw(){if(!W||!H)return;render(ctx,W,H,O(),false)}
  function ratio(){if(ar==='auto')return 0;if(ar==='custom'){const a=parseFloat($('gmRw').value),b=parseFloat($('gmRh').value);return a>0&&b>0?a/b:0}const[a,b]=ar.split(':').map(Number);return a/b}
  let lastKey='';
  function size(){const fr=stage,cs=getComputedStyle(fr),pl=parseFloat(cs.paddingLeft)||0,pr=parseFloat(cs.paddingRight)||0;
    const aw=fr.clientWidth-pl-pr;if(aw<40)return;
    const mob=matchMedia('(max-width:720px),(orientation:portrait)').matches,mh=mob?Math.min(innerHeight*.32,260):Math.min(innerHeight*.58,440),q=ratio();
    let w=aw,h=mh;if(q){w=Math.min(aw,mh*q);h=w/q}
    w=Math.max(80,Math.floor(w));h=Math.max(60,Math.floor(h));
    const key=w+'x'+h+'|'+ar+'|'+q;if(key===lastKey)return;lastKey=key;
    const d=window.devicePixelRatio||1,ow=W,oh=H;
    cv.style.width=w+'px';cv.style.height=h+'px';
    W=w;H=h;cv.width=Math.round(W*d);cv.height=Math.round(H*d);ctx.setTransform(d,0,0,d,0,0);
    if(!ready||!ow){V.ox=W/2;V.oy=H/2;ready=true}else{V.ox+=(W-ow)/2;V.oy+=(H-oh)/2}
    $('gmSizeNote').textContent=q?(ar==='custom'?($('gmRw').value+':'+$('gmRh').value):ar):'fills preview';draw()}
  new ResizeObserver(()=>{if($('graphMdl').classList.contains('open'))size()}).observe(stage);

  /* ── points ── */
  function list(){const L=$('gmList');$('gmCount').textContent=pts.length?pts.length:'';
    if(!pts.length){L.innerHTML='<div class="gm-empty">No points yet.</div>';return}
    L.innerHTML=pts.map((p,i)=>'<div class="gm-pt"><input type="number" class="gm-in" data-i="'+i+'" data-k="x" value="'+fmt(p.x)+'" step="any"><input type="number" class="gm-in" data-i="'+i+'" data-k="y" value="'+fmt(p.y)+'" step="any"><button type="button" data-d="'+i+'" title="Remove"><span class="material-symbols-outlined">close</span></button></div>').join('')}
  $('gmList').addEventListener('input',e=>{const t=e.target;if(!t.dataset.k)return;const v=parseFloat(t.value);if(isFinite(v)){pts[+t.dataset.i][t.dataset.k]=v;draw()}});
  $('gmList').addEventListener('click',e=>{const b=e.target.closest('[data-d]');if(!b)return;pts.splice(+b.dataset.d,1);list();draw()});
  function addPt(x,y){pts.push({x,y});list();draw();const L=$('gmList');L.scrollTop=L.scrollHeight}
  $('gmAdd').onclick=()=>{const x=parseFloat($('gmX').value),y=parseFloat($('gmY').value);if(!isFinite(x)||!isFinite(y))return;addPt(x,y);$('gmX').value='';$('gmY').value='';$('gmX').focus()};
  [$('gmX'),$('gmY')].forEach(i=>i.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();if(i===$('gmX')&&$('gmY').value==='')$('gmY').focus();else $('gmAdd').click()}}));
  $('gmInvert').onclick=()=>{pts=pts.map(p=>({x:-p.x,y:-p.y}));list();draw()};
  $('gmClear').onclick=()=>{if(pts.length>2&&!confirm('Remove all points?'))return;pts=[];list();draw()};

  /* ── settings ── */
  const SIDE=document.querySelector('#graphMdl .scf-ed-panel');SIDE.addEventListener('input',draw);SIDE.addEventListener('change',draw);
  SIDE.addEventListener('keydown',e=>e.stopPropagation());
  Object.keys(CIN).forEach(k=>$(CIN[k]).addEventListener('input',e=>{col[k]=e.target.value;const sw=$(CIN[k]+'_btn');if(sw)sw.querySelector('.cc-swatch-fill').style.background=e.target.value;draw()}));

  /* ── view: pan / pinch / wheel / dbl-tap ── */
  const P=new Map();let pan=null,pinch=null,moved=false,lastTap=0,lastTapPos=null;
  const rel=e=>{const r=cv.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}};
  function zoomAt(mx,my,f){const wx=fromX(mx),wy=fromY(my);V.s=Math.max(2,Math.min(4000,V.s*f));V.ox=mx-wx*V.s;V.oy=my+wy*V.s;draw()}
  cv.addEventListener('pointerdown',e=>{cv.setPointerCapture(e.pointerId);const p=rel(e);P.set(e.pointerId,p);moved=false;
    if(P.size===2){const[a,b]=[...P.values()];pinch={d:Math.hypot(a.x-b.x,a.y-b.y),s:V.s};pan=null;return}
    pan={x:p.x-V.ox,y:p.y-V.oy};cv.classList.add('drag')});
  cv.addEventListener('pointermove',e=>{const p=rel(e);
    if(P.has(e.pointerId)){P.set(e.pointerId,p);
      if(pinch&&P.size===2){const[a,b]=[...P.values()],ns=Math.max(2,Math.min(4000,pinch.s*Math.hypot(a.x-b.x,a.y-b.y)/pinch.d)),mx=(a.x+b.x)/2,my=(a.y+b.y)/2,wx=fromX(mx),wy=fromY(my);V.s=ns;V.ox=mx-wx*ns;V.oy=my+wy*ns;moved=true;draw();return}
      if(pan){const nx=p.x-pan.x,ny=p.y-pan.y;if(!moved&&Math.hypot(nx-V.ox,ny-V.oy)<4)return;moved=true;V.ox=nx;V.oy=ny;draw();return}}
    if(e.pointerType==='mouse'){tip.style.display='block';tip.style.left=Math.min(stage.clientWidth-110,cv.offsetLeft+p.x+14)+'px';tip.style.top=Math.min(stage.clientHeight-28,cv.offsetTop+p.y+14)+'px';tip.textContent='('+fmt(Math.round(fromX(p.x)*100)/100)+', '+fmt(Math.round(fromY(p.y)*100)/100)+')';
      let f=-1;for(let i=0;i<pts.length;i++)if(Math.hypot(p.x-toX(pts[i].x),p.y-toY(pts[i].y))<9){f=i;break}
      if(f!==hover){hover=f;draw()}}});
  const up=e=>{if(!P.has(e.pointerId))return;const p=P.get(e.pointerId);P.delete(e.pointerId);if(P.size<2)pinch=null;
    if(!P.size){pan=null;cv.classList.remove('drag');
      if(!moved){const t=Date.now();if(t-lastTap<350&&lastTapPos&&Math.hypot(p.x-lastTapPos.x,p.y-lastTapPos.y)<22){lastTap=0;addPt(Math.round(fromX(p.x)*10)/10,Math.round(fromY(p.y)*10)/10)}else{lastTap=t;lastTapPos=p}}}};
  cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
  cv.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse'){tip.style.display='none';if(hover!==-1){hover=-1;draw()}}});
  cv.addEventListener('wheel',e=>{e.preventDefault();const p=rel(e);zoomAt(p.x,p.y,e.deltaY<0?1.12:1/1.12)},{passive:false});
  $('gmZi').onclick=()=>zoomAt(W/2,H/2,1.25);$('gmZo').onclick=()=>zoomAt(W/2,H/2,1/1.25);
  function fit(){if(!W)return;if(!pts.length){V.s=BASE;V.ox=W/2;V.oy=H/2;draw();return}
    let x0=Math.min(0,...pts.map(p=>p.x)),x1=Math.max(0,...pts.map(p=>p.x)),y0=Math.min(0,...pts.map(p=>p.y)),y1=Math.max(0,...pts.map(p=>p.y));
    if(x1===x0){x0-=1;x1+=1}if(y1===y0){y0-=1;y1+=1}
    const s=Math.max(2,Math.min(4000,Math.min((W-90)/(x1-x0),(H-90)/(y1-y0))));V.s=s;V.ox=W/2-(x0+x1)/2*s;V.oy=H/2+(y0+y1)/2*s;draw()}
  $('gmFit').onclick=fit;
  $('gmChips').addEventListener('click',e=>{const b=e.target.closest('[data-r]');if(!b)return;ar=b.dataset.r;$('gmChips').querySelectorAll('.sm-chip').forEach(c=>c.classList.toggle('active',c===b));$('gmCust').style.display=ar==='custom'?'flex':'none';size()});
  $('gmRw').addEventListener('input',size);$('gmRh').addEventListener('input',size);

  /* ── export (transparent PNG, fixed 2× resolution) ── */
  function png(){const ow=Math.max(120,Math.min(2400,parseFloat($('gmOw').value)||720)),k=ow/W,w=W*k,hh=H*k,c=document.createElement('canvas');c.width=Math.round(w*2);c.height=Math.round(hh*2);
    const g=c.getContext('2d'),sv={...V};g.scale(2*k,2*k);render(g,W,H,O(),true);V=sv;return {url:c.toDataURL('image/png'),w:Math.round(w)}}
  function reset(){pts=[];col={line:'#2563eb',pt:'#2563eb',fill:'#2563eb'};lastKey='';Object.keys(CIN).forEach(k=>{$(CIN[k]).value='#2563eb';const f=$(CIN[k]+'_btn');if(f)f.querySelector('.cc-swatch-fill').style.background='#2563eb'});
    ['gmX','gmY','gmMPX','gmMNX','gmMPY','gmMNY','gmFreq','gmXl','gmYl'].forEach(i=>$(i).value='');
    ['gmConn','gmFill','gmPtLbl'].forEach(i=>$(i).checked=false);['gmGrid','gmNums','gmPX','gmNX','gmPY','gmNY'].forEach(i=>$(i).checked=true);
    $('gmLw').value='2.5';$('gmPs').value='5';ar='auto';$('gmRw').value='3';$('gmRh').value='6';$('gmOw').value='720';$('gmCust').style.display='none';
    $('gmChips').querySelectorAll('.sm-chip').forEach(c=>c.classList.toggle('active',c.dataset.r==='auto'));list();ready=false}
  $('gmInsert').onclick=()=>{if(!W)return;const r=png();restoreRange();const img=makeImg(r.url);img.style.width=r.w+'px';img.style.maxWidth='100%';img.style.height='auto';insertAtCursor(img);window.closeGraphModal();reset();scheduleAutoSave()};
  window.openGraphModal=function(){saveRange();SCFlow.togglePreview('graphMdl',false);openMdl('graphMdl');setTimeout(()=>{size();if(pts.length)fit()},60)};
  window.closeGraphModal=function(){closeMdl('graphMdl')};
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('graphMdl').classList.contains('open')&&!document.getElementById('ccOverlay').classList.contains('open'))window.closeGraphModal()});
  reset();
})();

/* ════ INSERT QR / BARCODE ════ */
(function(){
  const $=id=>document.getElementById(id),Q=sel=>[...document.querySelectorAll(sel)];
  const stage=$('qrStage'),cv=$('qrCanvas'),ctx=cv.getContext('2d');
  const ST={kind:'qr',ct:'text',shape:'square',ef:'square',eb:'square',ec:'M',fill:'solid',ws:'WPA'};
  let logo=null,logoName='',ow0=true,raf=0;
  const BC=['c128','c39','ean13','ean8','upca','itf','codabar'];
  const isBC=()=>ST.kind!=='qr';
  /* ── barcode encoders → '0/1' module strings ── */
  const C128=('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');
  const wd=(w)=>{let b='',bar=1;for(const ch of w){b+=(bar?'1':'0').repeat(+ch);bar^=1}return b};
  function enc128(v){if(!v)throw'Enter a value';for(const ch of v)if(ch.charCodeAt(0)<32||ch.charCodeAt(0)>126)throw'Code 128 supports plain ASCII characters only';
    const codes=[];if(/^\d{2,}$/.test(v)&&v.length%2===0){codes.push(105);for(let i=0;i<v.length;i+=2)codes.push(+v.substr(i,2))}else{codes.push(104);for(const ch of v)codes.push(ch.charCodeAt(0)-32)}
    let sum=codes[0];for(let i=1;i<codes.length;i++)sum+=codes[i]*i;codes.push(sum%103,106);return codes.map(c=>wd(C128[c])).join('')}
  const C39={'0':'000110100','1':'100100001','2':'001100001','3':'101100000','4':'000110001','5':'100110000','6':'001110000','7':'000100101','8':'100100100','9':'001100100','A':'100001001','B':'001001001','C':'101001000','D':'000011001','E':'100011000','F':'001011000','G':'000001101','H':'100001100','I':'001001100','J':'000011100','K':'100000011','L':'001000011','M':'101000010','N':'000010011','O':'100010010','P':'001010010','Q':'000000111','R':'100000110','S':'001000110','T':'000010110','U':'110000001','V':'011000001','W':'111000000','X':'010010001','Y':'110010000','Z':'011010000','-':'010000101','.':'110000100',' ':'011000100','$':'010101000','/':'010100010','+':'010001010','%':'000101010','*':'010010100'};
  const wbits=(pat)=>{let b='',bar=1;for(const ch of pat){b+=(bar?'1':'0').repeat(ch==='1'?3:1);bar^=1}return b};
  function enc39(v){v=v.toUpperCase();if(!v)throw'Enter a value';for(const ch of v)if(!C39[ch]||ch==='*')throw'Code 39 supports 0-9, A-Z and - . space $ / + %';return ('*'+v+'*').split('').map(c=>wbits(C39[c])).join('0')}
  const L=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'],G=['0100111','0110011','0011011','0100001','0011101','0111001','0000101','0010001','0001001','0010111'],R=L.map(x=>x.replace(/./g,c=>c==='1'?'0':'1'));
  const PAR=['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
  const chk=(body)=>{let sm=0,w=3;for(let i=body.length-1;i>=0;i--){sm+=+body[i]*w;w=4-w}return (10-sm%10)%10};
  function digits(v,a,b,name){v=v.replace(/\s/g,'');if(!/^\d+$/.test(v))throw name+' needs digits only';if(v.length!==a&&v.length!==b)throw name+' needs '+a+' or '+b+' digits';if(v.length===a)v+=chk(v);else if(chk(v.slice(0,-1))!==+v.slice(-1))throw'Check digit should be '+chk(v.slice(0,-1));return v}
  function ean13bits(d){const p=PAR[+d[0]];let b='101';for(let i=1;i<7;i++)b+=(p[i-1]==='L'?L:G)[+d[i]];b+='01010';for(let i=7;i<13;i++)b+=R[+d[i]];return b+'101'}
  const IT=['00110','10001','01001','11000','00101','10100','01100','00011','10010','01010'];
  function encItf(v){v=v.replace(/\s/g,'');if(!/^\d+$/.test(v))throw'ITF needs digits only';if(v.length%2)v='0'+v;let b='1010';for(let i=0;i<v.length;i+=2){const a=IT[+v[i]],c=IT[+v[i+1]];for(let k=0;k<5;k++){b+=(a[k]==='1'?'111':'1')+(c[k]==='1'?'000':'0')}}return {bits:b+'11101',text:v}}
  const CB={'0':'0000011','1':'0000110','2':'0001001','3':'1100000','4':'0010010','5':'1000010','6':'0100001','7':'0100100','8':'0110000','9':'1001000','-':'0001100','$':'0011000',':':'1000101','/':'1010001','.':'1010100','+':'0010101','A':'0011010','B':'0101001','C':'0001011','D':'0001110'};
  function encCb(v){v=v.toUpperCase();if(!v)throw'Enter a value';if(!/^[A-D]/.test(v))v='A'+v+'A';for(const ch of v)if(!CB[ch])throw'Codabar supports 0-9 - $ : / . + and A-D';return v.split('').map(c=>wbits(CB[c])).join('0')}
  function barcode(){const v=$('bcVal').value,k=ST.kind;
    if(k==='c128')return{bits:enc128(v),text:v};if(k==='c39')return{bits:enc39(v),text:v.toUpperCase()};if(k==='codabar')return{bits:encCb(v),text:v.toUpperCase()};if(k==='itf')return encItf(v);
    if(k==='ean13'){const d=digits(v,12,13,'EAN-13');return{bits:ean13bits(d),text:d[0]+' '+d.slice(1,7)+' '+d.slice(7)}}
    if(k==='upca'){const d=digits(v,11,12,'UPC-A');return{bits:ean13bits('0'+d),text:d[0]+' '+d.slice(1,6)+' '+d.slice(6,11)+' '+d[11]}}
    const d=digits(v,7,8,'EAN-8');let b='101';for(let i=0;i<4;i++)b+=L[+d[i]];b+='01010';for(let i=4;i<8;i++)b+=R[+d[i]];return{bits:b+'101',text:d.slice(0,4)+' '+d.slice(4)}}
  /* ── QR content ── */
  const esc=t=>String(t).replace(/([\\;,:"])/g,'\\$1'),g=id=>$(id).value.trim();
  function qrText(){switch(ST.ct){
    case 'text':return $('qTxt').value;
    case 'wifi':return g('qWn')?'WIFI:T:'+ST.ws+';S:'+esc(g('qWn'))+';'+(ST.ws==='nopass'?'':'P:'+esc($('qWp').value)+';')+($('qWh').checked?'H:true;':'')+';':'';
    case 'email':return g('qEa')?'mailto:'+g('qEa')+((g('qEs')||g('qEb'))?'?'+[g('qEs')?'subject='+encodeURIComponent(g('qEs')):'',g('qEb')?'body='+encodeURIComponent($('qEb').value.trim()):''].filter(Boolean).join('&'):''):'';
    case 'phone':return g('qPh')?'tel:'+g('qPh').replace(/\s/g,''):'';
    case 'sms':return g('qSn')?'SMSTO:'+g('qSn').replace(/\s/g,'')+':'+$('qSm').value:'';
    case 'vcard':{if(!(g('qVf')||g('qVl')||g('qVo')))return '';return ['BEGIN:VCARD','VERSION:3.0','N:'+g('qVl')+';'+g('qVf')+';;;','FN:'+(g('qVf')+' '+g('qVl')).trim(),g('qVo')&&'ORG:'+g('qVo'),g('qVt')&&'TEL:'+g('qVt'),g('qVe')&&'EMAIL:'+g('qVe'),g('qVu')&&'URL:'+g('qVu'),'END:VCARD'].filter(Boolean).join('\n')}
    case 'geo':return (g('qGa')!==''&&g('qGo')!=='')?'geo:'+g('qGa')+','+g('qGo'):''}return ''}
  function matrix(text,ec){if(typeof qrcode!=='function')throw'QR library (vendor/qrcode.js) did not load';let q;try{q=qrcode(0,ec);q.addData(unescape(encodeURIComponent(text)));q.make()}catch(e){throw'Too much data for a QR code — shorten it or lower error correction'}return{n:q.getModuleCount(),get:(r,c)=>q.isDark(r,c)}}
  /* ── drawing helpers ── */
  function rrp(c,x,y,w,h,r){const[a,b,d,e]=Array.isArray(r)?r:[r,r,r,r];c.moveTo(x+a,y);c.lineTo(x+w-b,y);c.arcTo(x+w,y,x+w,y+b,b);c.lineTo(x+w,y+h-d);c.arcTo(x+w,y+h,x+w-d,y+h,d);c.lineTo(x+e,y+h);c.arcTo(x,y+h,x,y+h-e,e);c.lineTo(x,y+a);c.arcTo(x,y,x+a,y,a);c.closePath()}
  function shp(c,x,y,sz,t,inner){const k=inner?.82:1;
    if(t==='square')c.rect(x,y,sz,sz);else if(t==='rounded')rrp(c,x,y,sz,sz,sz*.28*k);else if(t==='circle'){c.moveTo(x+sz,y+sz/2);c.arc(x+sz/2,y+sz/2,sz/2,0,Math.PI*2)}
    else if(t==='leaf')rrp(c,x,y,sz,sz,[sz*.45*k,0,sz*.45*k,0]);else if(t==='diamond'){c.moveTo(x+sz/2,y);c.lineTo(x+sz,y+sz/2);c.lineTo(x+sz/2,y+sz);c.lineTo(x,y+sz/2);c.closePath()}}
  function QO(){return{shape:ST.shape,ef:ST.ef,eb:ST.eb,fill:ST.fill,c1:$('qrC1').value,c2:$('qrC2').value,eyeOn:$('qrEyeOn').checked,ce:$('qrCE').value,bg:$('qrBg').value,trans:$('qrTrans').checked,
    mg:Math.max(0,Math.min(10,parseInt($('qrMg').value)||0)),logoPct:Math.max(8,Math.min(35,parseFloat($('qrLogoSz').value)||22)),clr:$('qrLogoClr').checked}}
  function drawQR(c,S,m,o){const n=m.n,cell=S/(n+2*o.mg),off=o.mg*cell,inner=S-2*off;
    c.clearRect(0,0,S,S);if(!o.trans){c.fillStyle=o.bg;c.fillRect(0,0,S,S)}
    let fs=o.c1;if(o.fill!=='solid'){const gr=o.fill==='linear'?c.createLinearGradient(off,off,S-off,S-off):c.createRadialGradient(S/2,S/2,0,S/2,S/2,inner*.62);gr.addColorStop(0,o.c1);gr.addColorStop(1,o.c2);fs=gr}
    const lb=logo?inner*o.logoPct/100:0,lx=(S-lb)/2,ly=lb?(S-lb)/2:0;
    const inLogo=(r,k)=>logo&&o.clr&&(off+(k+.5)*cell>lx-cell*.3&&off+(k+.5)*cell<lx+lb+cell*.3&&off+(r+.5)*cell>ly-cell*.3&&off+(r+.5)*cell<ly+lb+cell*.3);
    const eye=(r,k)=>(r<7&&k<7)||(r<7&&k>=n-7)||(r>=n-7&&k<7);
    const dk=(r,k)=>r>=0&&k>=0&&r<n&&k<n&&m.get(r,k)&&!eye(r,k)&&!inLogo(r,k);
    c.fillStyle=fs;c.beginPath();
    if(o.shape==='vbars'||o.shape==='hbars'){const v=o.shape==='vbars';for(let a=0;a<n;a++){let b=0;while(b<n){const r=v?b:a,k=v?a:b;if(!dk(r,k)){b++;continue}let e=b;while(e<n&&dk(v?e:a,v?a:e))e++;const len=(e-b)*cell,t=cell*.78,pa=(cell-t)/2;if(v)rrp(c,off+a*cell+pa,off+b*cell,t,len,t/2);else rrp(c,off+b*cell,off+a*cell+pa,len,t,t/2);b=e}}}
    else for(let r=0;r<n;r++)for(let k=0;k<n;k++){if(!dk(r,k))continue;const x=off+k*cell,y=off+r*cell;
      if(o.shape==='square')c.rect(x-.2,y-.2,cell+.4,cell+.4);
      else if(o.shape==='rounded')rrp(c,x+cell*.04,y+cell*.04,cell*.92,cell*.92,cell*.3);
      else if(o.shape==='dots'){c.moveTo(x+cell/2+cell*.44,y+cell/2);c.arc(x+cell/2,y+cell/2,cell*.44,0,Math.PI*2)}
      else if(o.shape==='diamond'){c.moveTo(x+cell/2,y);c.lineTo(x+cell,y+cell/2);c.lineTo(x+cell/2,y+cell);c.lineTo(x,y+cell/2);c.closePath()}
      else if(o.shape==='classy')rrp(c,x+cell*.03,y+cell*.03,cell*.94,cell*.94,[cell*.5,0,cell*.5,0])}
    c.fill();
    c.fillStyle=o.eyeOn?o.ce:fs;
    [[0,0],[0,n-7],[n-7,0]].forEach(([r,k])=>{const x=off+k*cell,y=off+r*cell;c.beginPath();shp(c,x,y,7*cell,o.ef,false);shp(c,x+cell,y+cell,5*cell,o.ef,true);c.fill('evenodd');c.beginPath();shp(c,x+2*cell,y+2*cell,3*cell,o.eb,false);c.fill()});
    if(logo){if(o.clr&&!o.trans){c.fillStyle=o.bg;c.beginPath();rrp(c,lx-cell*.2,ly-cell*.2,lb+cell*.4,lb+cell*.4,lb*.12);c.fill()}
      const pad=lb*.06,bw=lb-pad*2,sc=Math.min(bw/logo.naturalWidth,bw/logo.naturalHeight),dw=logo.naturalWidth*sc,dh=logo.naturalHeight*sc;c.drawImage(logo,lx+(lb-dw)/2,ly+(lb-dh)/2,dw,dh)}}
  function drawBC(c,sc,b,o){const mw=o.mw,mg=o.mg,W=(b.bits.length+2*mg)*mw,tx=o.txt?22:0,H=o.h+tx+16;
    c.save();c.scale(sc,sc);c.clearRect(0,0,W,H);if(!o.trans){c.fillStyle=o.bg;c.fillRect(0,0,W,H)}
    c.fillStyle=o.c;let i=0;while(i<b.bits.length){if(b.bits[i]==='1'){let j=i;while(j<b.bits.length&&b.bits[j]==='1')j++;c.fillRect((mg+i)*mw,8,(j-i)*mw,o.h);i=j}else i++}
    if(o.txt&&b.text){c.font='600 '+Math.round(Math.max(11,Math.min(18,o.h*.16)))+'px Inter,system-ui,monospace';c.textAlign='center';c.textBaseline='middle';c.fillText(b.text,W/2,8+o.h+tx/2+2)}
    c.restore();return{W,H}}
  const BO=()=>({mw:Math.max(1,parseFloat($('bcMw').value)||2),h:Math.max(30,parseFloat($('bcH').value)||100),mg:Math.max(0,parseInt($('bcMg').value)||0),txt:$('bcTxt').checked,c:$('bcC').value,bg:$('qrBg').value,trans:$('qrTrans').checked});
  /* ── preview ── */
  function hint(t,err){const h=$('qrHint');h.textContent=t;h.classList.toggle('err',!!err)}
  function ecEff(){return logo?'H':ST.ec}
  function build(){ // returns {draw(ctx,pxW,pxH)->, w,h} or throws
    if(!isBC()){const t=qrText();if(!t)throw'';const m=matrix(t,ecEff()),o=QO();return{w:1,h:1,sq:true,paint:(c,S)=>drawQR(c,S,m,o)}}
    const b=barcode(),o=BO(),W=(b.bits.length+2*o.mg)*o.mw,H=o.h+(o.txt?22:0)+16;return{w:W,h:H,paint:(c,S,sc)=>drawBC(c,sc,b,o)}}
  function update(){raf=0;
    Q('#qrMdl .qr-only').forEach(e=>e.style.display=isBC()?'none':'');Q('#qrMdl .bc-only').forEach(e=>e.style.display=isBC()?'':'none');
    Q('#qrMdl .qr-pane').forEach(e=>e.classList.toggle('on',e.dataset.p===ST.ct));
    $('qrC2w').style.display=ST.fill==='solid'?'none':'';$('qrCEw').style.display=$('qrEyeOn').checked?'':'none';
    $('qrLogoBtn').firstChild.nextSibling.textContent=logo?'Change image':'Choose image';$('qrLogoRm').style.display=logo?'':'none';$('qrLogoNote').textContent=logo?('Logo: '+logoName+' · error correction set to High'):'Placed in the centre. Error correction is raised to High automatically.';
    const HT={c128:'Any plain text (digits-only values are packed compactly)',c39:'0-9, A-Z and - . space $ / + %',ean13:'12 digits (check digit added) or 13',ean8:'7 digits (check digit added) or 8',upca:'11 digits (check digit added) or 12',itf:'Digits only, even count (a leading 0 is added if odd)',codabar:'0-9 and - $ : / . +  (A–D start/stop optional)'};
    $('bcHintTxt').textContent=HT[ST.kind]||'';
    const dpr=window.devicePixelRatio||1,cs=getComputedStyle(stage),aw=stage.clientWidth-(parseFloat(cs.paddingLeft)||0)-(parseFloat(cs.paddingRight)||0);if(aw<40)return;
    const mob=matchMedia('(max-width:720px),(orientation:portrait)').matches,mh=mob?Math.min(innerHeight*.32,260):Math.min(innerHeight*.58,440);
    let B;try{B=build();hint(isBC()?'Barcode ready':'Code ready')}catch(e){B=null;hint(e||(isBC()?'Enter a value to generate a barcode':'Type something to generate a code'),!!e)}
    let w,h,sc=1;if(!B){w=Math.min(aw,mh,220);h=w}else if(B.sq){w=h=Math.floor(Math.min(aw,mh))}else{sc=Math.min(aw/B.w,mh/B.h,4);w=Math.floor(B.w*sc);h=Math.floor(B.h*sc)}
    cv.style.width=w+'px';cv.style.height=h+'px';cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    if(B){if(B.sq)B.paint(ctx,w);else B.paint(ctx,w,sc)}}
  const sched=()=>{if(!raf)raf=requestAnimationFrame(update)};
  new ResizeObserver(()=>{if($('qrMdl').classList.contains('open'))sched()}).observe(stage);
  /* ── wiring ── */
  function chipGroup(id,key,cb){const el=$(id);el.addEventListener('click',e=>{const b=e.target.closest('[data-v]');if(!b)return;ST[key]=b.dataset.v;el.querySelectorAll('.sm-chip').forEach(c=>c.classList.toggle('active',c===b));if(cb)cb();sched()})}
  chipGroup('qrKind','kind',()=>{if(ow0)$('qrOw').value=isBC()?360:220});chipGroup('qrCT','ct');chipGroup('qrShape','shape');chipGroup('qrEF','ef');chipGroup('qrEB','eb');chipGroup('qrEC','ec');chipGroup('qrFill','fill');chipGroup('qWs','ws');
  $('qrOw').addEventListener('input',()=>{ow0=false});
  const PANEL=document.querySelector('#qrMdl .scf-ed-panel');PANEL.addEventListener('input',sched);PANEL.addEventListener('change',sched);PANEL.addEventListener('keydown',e=>e.stopPropagation());
  ['qrC1','qrC2','qrCE','qrCBg','qrBg','bcC'].forEach(id=>{const el=$(id);if(!el)return;el.addEventListener('input',()=>{const f=$(id+'_btn');if(f)f.querySelector('.cc-swatch-fill').style.background=el.value;sched()})});
  $('qrLogoBtn').onclick=()=>$('qrLogoFile').click();
  $('qrLogoFile').addEventListener('change',e=>{const f=e.target.files[0];if(!f)return;const rd=new FileReader();rd.onload=()=>{const im=new Image();im.onload=()=>{logo=im;logoName=f.name.length>24?f.name.slice(0,21)+'…':f.name;sched()};im.src=rd.result};rd.readAsDataURL(f);e.target.value=''});
  $('qrLogoRm').onclick=()=>{logo=null;logoName='';sched()};
  $('qrInsert').onclick=()=>{let B;try{B=build()}catch(e){return}if(!B)return;const c=document.createElement('canvas'),x=c.getContext('2d');let ratio;
    if(B.sq){c.width=c.height=1200;B.paint(x,1200);ratio=1}else{const sc=Math.max(1,Math.ceil(1200/B.w));c.width=Math.round(B.w*sc);c.height=Math.round(B.h*sc);B.paint(x,c.width,sc)}
    const ow=Math.max(60,Math.min(1200,parseFloat($('qrOw').value)||220)),url=c.toDataURL('image/png');
    restoreRange();const img=makeImg(url);img.style.width=ow+'px';img.style.maxWidth='100%';img.style.height='auto';img.alt=isBC()?'Barcode':'QR code';insertAtCursor(img);window.closeQrModal();reset();scheduleAutoSave()};
  function reset(){logo=null;logoName='';ow0=true;Object.assign(ST,{kind:'qr',ct:'text',shape:'square',ef:'square',eb:'square',ec:'M',fill:'solid',ws:'WPA'});
    Q('#qrMdl input[type=text],#qrMdl input[type=email],#qrMdl input[type=tel],#qrMdl input[type=url],#qrMdl textarea,#qrMdl #bcVal,#qGa,#qGo').forEach(e=>e.value='');
    $('qrOw').value=220;$('qrMg').value=2;$('qrLogoSz').value=22;$('qrLogoClr').checked=true;$('qrEyeOn').checked=false;$('qrTrans').checked=false;$('qWh').checked=false;
    const defs={qrC1:'#111827',qrC2:'#2563eb',qrCE:'#2563eb',qrBg:'#ffffff',bcC:'#111827'};Object.keys(defs).forEach(id=>{$(id).value=defs[id];const f=$(id+'_btn');if(f)f.querySelector('.cc-swatch-fill').style.background=defs[id]});
    const act={qrKind:'qr',qrCT:'text',qrShape:'square',qrEF:'square',qrEB:'square',qrEC:'M',qrFill:'solid',qWs:'WPA'};Object.keys(act).forEach(id=>$(id).querySelectorAll('.sm-chip').forEach(c=>c.classList.toggle('active',c.dataset.v===act[id])))}
  window.openQrModal=function(){saveRange();SCFlow.togglePreview('qrMdl',false);openMdl('qrMdl');setTimeout(update,60)};
  window.closeQrModal=function(){closeMdl('qrMdl')};
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('qrMdl').classList.contains('open')&&!document.getElementById('ccOverlay').classList.contains('open'))window.closeQrModal()});
  reset();
})();

/* ════════════════════════════════════════════════════════════════
   INSERT CHART  — ColorLabs chartmaker1.html integration
   ════════════════════════════════════════════════════════════════ */
(function(){
  const CHART_URL = 'https://mahi902.github.io/Oryn/ColorLabs/chartmaker1.html';

  function _chartTheme(){
    return document.body.classList.contains('dark') ? 'dark' : 'light';
  }

  /* Open — save caret with the standard saveRange() */
  window.openChartOverlay = function(){
    saveRange();
    const frame = document.getElementById('chartFrame');
    frame.src = CHART_URL + '#theme=' + _chartTheme() + '|title=Insert+Chart';
    openMdl('chartOverlay');
  };

  /* Close — shared closeMdl, plus unload the iframe once the close animation finishes */
  window.closeChartOverlay = function(){
    closeMdl('chartOverlay');
    setTimeout(() => { document.getElementById('chartFrame').src = ''; }, 200);
  };

  /* Insert the chart — same pipeline as insertImage() */
  function _chartInsert(dataUrl){
    const img = makeImg(dataUrl);
    img.style.maxWidth = '100%';
    img.style.height = 'auto';
    restoreRange();
    insertAtCursor(img);
    closeChartOverlay();
    scheduleAutoSave();
  }

  /* postMessage from iframe */
  window.addEventListener('message', function(ev){
    if (!ev.data || typeof ev.data !== 'object') return;
    if (ev.data.type === 'chart-done'){
      _chartInsert(ev.data.dataUrl);
    } else if (ev.data.type === 'chart-cancelled'){
      closeChartOverlay();
    }
  });

  /* Escape key */
  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape' && document.getElementById('chartOverlay').classList.contains('open')){
      closeChartOverlay();
    }
  });
})();
/* ════════════════════════════════════════════════════════════════ */

function getCookie(name) {
  const m = document.cookie.match('(?:^|;)\\s*' + name + '=([^;]*)');
  return m ? decodeURIComponent(m[1]) : null;
}

function setCookie(name, value) {
  document.cookie = name + '=' + encodeURIComponent(value) + ';path=/;max-age=31536000';
}

function loadPopupCollapseStates() {
  Object.entries(POPUP_COLLAPSE_KEYS).forEach(([popupId, key]) => {
    if (getCookie(key) === '1') {
      document.getElementById(popupId).classList.add('collapsed-popup');
      buildCollapsedRow(popupId);
    }
  });
}

function _syncCollapseIcon(pop) {
  const b = pop && pop.querySelector(':scope > .popup-collapse-btn');
  if (!b) return;
  const collapsed = pop.classList.contains('collapsed-popup');
  const ic = b.querySelector('.material-symbols-outlined');
  if (ic) ic.textContent = collapsed ? 'unfold_more' : 'unfold_less';
  b.title = collapsed ? 'Expand popup' : 'Collapse popup';
}
// Keeps a floating popup fully inside the window (desktop) — used after it
// opens and after collapse/expand changes its width, so the pill can never
// run past the page edge.
function _clampPopupInViewport(pop) {
  if (!pop || window.innerWidth <= 768 || pop.classList.contains('bottom-sheet')) return;
  const m = 8, r = pop.getBoundingClientRect();
  if (!r.width) return;
  let left = parseFloat(pop.style.left); if (isNaN(left)) left = r.left;
  let top = parseFloat(pop.style.top); if (isNaN(top)) top = r.top;
  const maxL = window.innerWidth - r.width - m, maxT = window.innerHeight - r.height - m;
  left = Math.max(m, Math.min(left, maxL));
  top = Math.max(m, Math.min(top, maxT));
  pop.style.left = left + 'px'; pop.style.top = top + 'px';
}
function togglePopupCollapse(popupId, cookieKey) {
  const pop = document.getElementById(popupId);
  const isNowCollapsed = !pop.classList.contains('collapsed-popup');
  pop.classList.toggle('collapsed-popup', isNowCollapsed);
  setCookie(cookieKey, isNowCollapsed ? '1' : '0');
  if (isNowCollapsed) buildCollapsedRow(popupId);
  _syncCollapseIcon(pop);
  requestAnimationFrame(() => _clampPopupInViewport(pop));
}

function buildCollapsedRow(popupId) {
  // For text popup, build collapsed row of icon buttons only
  const rowMap = { textPopup: 'tpCollapsedRow', imgPopup: 'imgCollapsedRow', hrPopup: 'hrCollapsedRow', tableCtxMenu: 'tblCollapsedRow' };
  const rowId = rowMap[popupId];
  if (!rowId) return;
  const row = document.getElementById(rowId);
  if (!row) return;
  row.innerHTML = '';
  const pop = document.getElementById(popupId);
  // Popups with a hand-picked minimized set (horizontal line + table menu):
  // only controls tagged data-cm are cloned, in order, with ids stripped so
  // nothing ends up duplicated. data-cm-gap puts a thin divider before it.
  const curated = pop.querySelectorAll('[data-cm]');
  if (curated.length) {
    curated.forEach(btn => {
      if (btn.hasAttribute('data-cm-gap') && row.children.length) {
        const sep = document.createElement('span');
        sep.className = 'cm-sep';
        row.appendChild(sep);
      }
      const clone = btn.cloneNode(true);
      clone.removeAttribute('id');
      clone.removeAttribute('data-cm'); clone.removeAttribute('data-cm-gap');
      clone.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
      clone.classList.remove('wide');
      clone.title = btn.getAttribute('data-cm-title') || btn.title || '';
      row.appendChild(clone);
    });
    return;
  }
  // Clone all cpp-icon-btn and cpp-btn from popup
  pop.querySelectorAll('.cpp-btn, .cpp-icon-btn').forEach(btn => {
    const clone = btn.cloneNode(true);
    clone.onclick = btn.onclick;
    row.appendChild(clone);
  });
}

/* ═══════════════════════════════════════════════════════
   CONTENT TRACKING
═══════════════════════════════════════════════════════ */
function checkContent() {
  const found = [...document.querySelectorAll('#editorArea .page-content')].some(p => p.textContent.trim() || p.querySelector('img,table,svg'));
  S.hasContent = found;
  const btn = document.getElementById('importBtn');
  btn.disabled = found;
  btn.title = found ? 'Importing is disabled while you have content.' : 'Import .scd file';
}

/* ═══════════════════════════════════════════════════════
   PAGE BINDING
═══════════════════════════════════════════════════════ */

/* ───────── Pagination: Manual (default) / Auto ───────── */
const PGN = { mode: 'manual', busy: false };
function setPagination(m, silent) {
  PGN.mode = m === 'auto' ? 'auto' : 'manual';
  document.querySelectorAll('#pgnRow .vw-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.pgn === PGN.mode));
  if (!silent) { try { localStorage.setItem('sc_pagination', PGN.mode); } catch (e) {} }
  if (PGN.mode === 'auto') autoPaginateAll();
}
window.addEventListener('load', () => {
  let m = 'manual'; try { m = localStorage.getItem('sc_pagination') === 'auto' ? 'auto' : 'manual'; } catch (e) {}
  if (m === 'auto') setPagination('auto', true);
});
function _pgnOverflows(c) { return c.scrollHeight > c.clientHeight + 1; }
function _pgnNextContent(c, create) {
  const outer = c.closest('.page-outer');
  let nx = outer && outer.nextElementSibling;
  while (nx && !nx.classList.contains('page-outer')) nx = nx.nextElementSibling;
  if (nx) return nx.querySelector('.page-content');
  if (!create) return null;
  const uid = Date.now() + '_' + Math.floor(Math.random() * 9999);
  const no = _buildPageOuter(uid);
  pgInherit(no.querySelector('.page'), c.closest('.page'));
  outer.after(no);
  certMintForPage(no.querySelector('.page'));
  _refreshPageState();
  return no.querySelector('.page-content');
}
function _pgnSplitText(c, blk) {
  /* split a text-only block so the part that fits stays; returns the overflow remainder block or null */
  if (!blk || blk.nodeType !== 1 || ![...blk.childNodes].every(n => n.nodeType === 3)) return null;
  const full = blk.textContent, words = full.split(/(\s+)/);
  if (words.length < 3) return null;
  let lo = 0, hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    blk.textContent = words.slice(0, mid).join('');
    if (_pgnOverflows(c)) hi = mid - 1; else lo = mid;
  }
  if (lo <= 0) { blk.textContent = full; return null; }
  const rest = words.slice(lo).join('').replace(/^\s+/, '');
  blk.textContent = words.slice(0, lo).join('').replace(/\s+$/, '');
  if (!rest) return null;
  const nb = blk.cloneNode(false); nb.removeAttribute('id'); nb.textContent = rest;
  return nb;
}
function autoPaginate(c) {
  if (PGN.mode !== 'auto' || PGN.busy || !c || !_pgnOverflows(c)) return;
  PGN.busy = true;
  const sel = window.getSelection();
  let an = sel && sel.rangeCount ? sel.anchorNode : null, ao = sel && sel.rangeCount ? sel.anchorOffset : 0;
  const hadFocus = an && c.contains(an);
  let touched = [];
  try {
    let guard = 400;
    while (_pgnOverflows(c) && guard--) {
      const last = c.lastChild;
      if (!last) break;
      const next = _pgnNextContent(c, true);
      if (!next) break;
      if (c.childNodes.length === 1 || !c.firstChild || c.firstChild === last) {
        const rest = _pgnSplitText(c, last);
        if (!rest) break;
        next.insertBefore(rest, next.firstChild);
        /* caret was at the end of the split text */
        if (hadFocus && an && last.contains(an)) { an = rest.firstChild; ao = Math.min(ao, rest.textContent.length); }
      } else {
        next.insertBefore(last, next.firstChild);
      }
      if (touched.indexOf(next) < 0) touched.push(next);
    }
  } finally { PGN.busy = false; }
  bindPages();
  touched.forEach(t => autoPaginate(t));
  if (hadFocus && an && document.contains(an)) {
    const host = (an.nodeType === 1 ? an : an.parentElement).closest('.page-content');
    if (host && host !== c) {
      host.focus();
      try { const r = document.createRange(); r.setStart(an, Math.min(ao, an.nodeType === 3 ? an.length : an.childNodes.length)); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); } catch (e) {}
      try { host.closest('.page-outer').scrollIntoView({ block: 'nearest' }); } catch (e) {}
    }
  }
  try { updatePageIndicator(); renderPageNumbers(); } catch (e) {}
}
function autoPaginateAll() {
  if (PGN.mode !== 'auto') return;
  document.querySelectorAll('#editorArea .page-content').forEach(c => autoPaginate(c));
}

function _pgnIsEmpty(c) { return !c.querySelector('img,table,hr,canvas,svg,iframe,video,.fw-field') && !c.textContent.trim(); }
function _pgnPrevContent(c) {
  const outer = c.closest('.page-outer');
  let pv = outer && outer.previousElementSibling;
  while (pv && !pv.classList.contains('page-outer')) pv = pv.previousElementSibling;
  return pv ? pv.querySelector('.page-content') : null;
}
function _pgnRemovePage(c) {
  const outer = c.closest('.page-outer');
  if (!outer || document.querySelectorAll('#editorArea .page-outer').length < 2) return false;
  outer.remove();
  S.pageCount = document.querySelectorAll('#editorArea .page').length;
  try { _refreshPageState(); } catch (e) {}
  return true;
}
function _pgnPullText(cur, f) {
  if (f.nodeType !== 1 || ![...f.childNodes].every(n => n.nodeType === 3)) return false;
  const words = f.textContent.split(/(\s+)/);
  if (words.length < 3) return false;
  const nb = f.cloneNode(false); nb.removeAttribute('id'); cur.appendChild(nb);
  let lo = 0, hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    nb.textContent = words.slice(0, mid).join('');
    if (_pgnOverflows(cur)) hi = mid - 1; else lo = mid;
  }
  if (lo <= 0) { nb.remove(); return false; }
  nb.textContent = words.slice(0, lo).join('').replace(/\s+$/, '');
  const rest = words.slice(lo).join('').replace(/^\s+/, '');
  if (rest) f.textContent = rest; else f.remove();
  return true;
}
function autoPull(c) {
  if (PGN.mode !== 'auto' || PGN.busy) return;
  PGN.busy = true;
  let changed = false;
  try {
    let cur = c, guard = 200;
    while (cur && guard--) {
      if (_pgnOverflows(cur)) break;
      const next = _pgnNextContent(cur, false);
      if (!next) break;
      let moved = false, full = false;
      while (next.firstChild) {
        const f = next.firstChild;
        if (f.nodeType === 3 && !f.textContent.trim()) { f.remove(); continue; }
        cur.appendChild(f);
        if (_pgnOverflows(cur)) {
          cur.removeChild(f); next.insertBefore(f, next.firstChild);
          if (_pgnPullText(cur, f)) moved = true;
          full = true; break;
        }
        moved = true;
      }
      if (moved) changed = true;
      if (_pgnIsEmpty(next)) { if (_pgnRemovePage(next)) { changed = true; if (full) break; continue; } }
      if (!moved) break;
      cur = next;
    }
  } finally { PGN.busy = false; }
  if (changed) { try { bindPages(); updatePageIndicator(); renderPageNumbers(); scheduleAutoSave(); } catch (e) {} }
}
function autoReflow(c) { autoPaginate(c); if (c.isConnected) autoPull(c); }
function autoBackspace(e, c) {
  if (PGN.mode !== 'auto' || e.key !== 'Backspace' || e.ctrlKey || e.metaKey || e.altKey) return;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed || !c.contains(sel.anchorNode)) return;
  const r = document.createRange(); r.selectNodeContents(c); r.setEnd(sel.anchorNode, sel.anchorOffset);
  if (r.toString() !== '' || r.cloneContents().querySelector('img,table,hr,.fw-field')) return;
  const prev = _pgnPrevContent(c);
  if (!prev) return;
  e.preventDefault();
  const place = (node, off) => { prev.focus(); const rg = document.createRange(); rg.setStart(node, off); rg.collapse(true); sel.removeAllRanges(); sel.addRange(rg); };
  if (_pgnIsEmpty(c)) {
    _pgnRemovePage(c);
    const end = document.createRange(); end.selectNodeContents(prev); end.collapse(false);
    prev.focus(); sel.removeAllRanges(); sel.addRange(end);
  } else {
    const lastP = prev.lastChild, first = c.firstChild;
    const textOnly = n => n && n.nodeType === 1 && [...n.childNodes].every(x => x.nodeType === 3 || (x.nodeName === 'BR'));
    if (textOnly(lastP) && textOnly(first) && lastP.tagName === first.tagName) {
      const len = lastP.textContent.length;
      const txt = first.textContent;
      lastP.querySelectorAll('br').forEach(b => b.remove());
      const tn = document.createTextNode(lastP.textContent + txt);
      lastP.textContent = ''; lastP.appendChild(tn); first.remove();
      place(tn, Math.min(len, tn.length));
    } else {
      const end = document.createRange(); end.selectNodeContents(prev); end.collapse(false);
      prev.focus(); sel.removeAllRanges(); sel.addRange(end);
    }
  }
  autoReflow(prev);
  try { scheduleAutoSave(); updateWordCount(); } catch (er) {}
}

/* Insert-menu switch labels: scroll only when the full text doesn't fit */
(function () {
  function fit() {
    document.querySelectorAll('#insertDropdown .sc-ov-row .sc-ov-t').forEach(t => {
      const sp = t.firstElementChild; if (!sp) return;
      if (!t.dataset.txt) t.dataset.txt = sp.textContent.split('\u2003')[0];
      const txt = t.dataset.txt;
      t.classList.add('fit'); sp.textContent = txt;
      if (!t.clientWidth) return;
      if (sp.scrollWidth > t.clientWidth) { t.classList.remove('fit'); sp.textContent = txt + '\u2003\u2003' + txt + '\u2003\u2003'; }
    });
  }
  function watch() {
    const dd = document.getElementById('insertDropdown'); if (!dd) return;
    new MutationObserver(() => { if (dd.style.display !== 'none') requestAnimationFrame(fit); }).observe(dd, { attributes: true, attributeFilter: ['style', 'class'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
  window.addEventListener('resize', () => { try { fit(); } catch (e) {} });
})();

function bindPages() {
  document.querySelectorAll('#editorArea .page-content').forEach(el => {
    if (el._bound) return;
    el._bound = true;
    el.addEventListener('input', (e) => {
      updateWordCount();
      checkContent();
      document.querySelectorAll('#editorArea .page-content hr').forEach(wireHr);
      if (AW.spellCheck || AW.wordPred) onPageInputAW(e);
      scheduleAutoSave();
      _pgmgrRefreshStats();
      if (PGN.mode === 'auto') autoReflow(el);
    });
    el.addEventListener('keydown', e => autoBackspace(e, el));
    el.addEventListener('paste', e => { onPaste(e); if (PGN.mode === 'auto') setTimeout(() => autoReflow(el), 60); });
    el.addEventListener('keyup', syncFontSz);
    el.addEventListener('mouseup', syncFontSz);
    el.querySelectorAll('img').forEach(wireImg);
    el.querySelectorAll('.fw-field').forEach(wireFormField);
  });
  // Also bind header/footer areas
  document.querySelectorAll('#editorArea .page-header-area, #editorArea .page-footer-area').forEach(el => {
    if (el._bound) return;
    el._bound = true;
    el.contentEditable = 'false'; // Not editable by default; only via modal
  });
  initHoldDetection();
}

/* ═══════════════════════════════════════════════════════
   OVERFLOW CHECK
═══════════════════════════════════════════════════════ */
function startOverflowCheck() {
  setInterval(() => {
    const over = [...document.querySelectorAll('#editorArea .page-content')].some(p => _lazyCheck(p) && p.scrollHeight > p.clientHeight + 6);
    document.getElementById('overflowAlert').style.display = over ? 'block' : 'none';
    checkOverlappingPages();
    _pgmgrRefreshStats();
  }, 900);
}

/* =========================================================
   OVERLAPPING PAGES
   ========================================================= */
const OP = { _panelOpen: false };

function checkOverlappingPages() {
  const pages = [...document.querySelectorAll('#editorArea .page-content')];
  const overflowPages = pages
    .map((pc, idx) => ({ el: pc, index: idx, pageNum: idx + 1 }))
    .filter(p => _lazyCheck(p.el) && p.el.scrollHeight > p.el.clientHeight + 6);
  const section = document.getElementById('opSection');
  const badge   = document.getElementById('opBadge');
  if (!section) return;
  if (overflowPages.length > 0) {
    section.style.display = 'block';
    if (badge) badge.textContent = overflowPages.length;
    if (OP._panelOpen) _renderOPList(overflowPages);
  } else {
    section.style.display = 'none';
    if (OP._panelOpen) {
      OP._panelOpen = false;
      const panel   = document.getElementById('opPanel');
      const chevron = document.getElementById('opChevron');
      if (panel)   panel.style.display = 'none';
      if (chevron) chevron.style.transform = '';
    }
  }
}

function toggleOverlappingPages() {
  OP._panelOpen = !OP._panelOpen;
  const panel   = document.getElementById('opPanel');
  const chevron = document.getElementById('opChevron');
  if (!panel) return;
  panel.style.display = OP._panelOpen ? 'block' : 'none';
  if (chevron) chevron.style.transform = OP._panelOpen ? 'rotate(180deg)' : '';
  if (OP._panelOpen) {
    const pages = [...document.querySelectorAll('#editorArea .page-content')];
    const over = pages.map((pc, idx) => ({ el: pc, index: idx, pageNum: idx + 1 }))
                      .filter(p => _lazyCheck(p.el) && p.el.scrollHeight > p.el.clientHeight + 6);
    _renderOPList(over);
  }
}

function _renderOPList(overflowPages) {
  const list = document.getElementById('opPageList');
  if (!list) return;
  list.innerHTML = '';
  if (overflowPages.length === 0) {
    list.innerHTML = '<div style="font-size:12px;color:#8E8E93;padding:6px 4px;text-align:center;">No overlapping pages</div>';
    return;
  }
  overflowPages.forEach(p => {
    const overflow = p.el.scrollHeight - p.el.clientHeight;
    const item = document.createElement('div');
    item.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:7px 10px;background:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)) / .07);border:1px solid hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)) / .2);border-radius:8px;cursor:pointer;transition:background .12s;';
    item.onmouseover = () => { item.style.background = 'rgba(211,47,47,.15)'; };
    item.onmouseout  = () => { item.style.background = 'rgba(211,47,47,.07)'; };
    item.innerHTML =
      '<span style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)));">' +
        '<span class="material-symbols-outlined" style="font-size:14px;">article</span>' +
        'Page ' + p.pageNum +
        ' <span style="font-size:10px;font-weight:400;color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(68.7% * var(--sc-rs,1)) calc(67.5% + var(--sc-rl,0%)));">+' + Math.round(overflow) + 'px overflow</span>' +
      '</span>' +
      '<span class="material-symbols-outlined" style="font-size:14px;color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)));">my_location</span>';
    item.addEventListener('click', () => {
      const outer = p.el.closest('.page-outer') || p.el.closest('.page') || p.el;
      outer.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    list.appendChild(item);
  });
}


/* ═══════════════════════════════════════════════════════
   FONT CHOOSER
═══════════════════════════════════════════════════════ */
const FC = {
  scope: 'document',
  selected: 'Default',
  fonts: [],
  savedRange: null,
};

function openFontChooser(scope) {
  const sel = window.getSelection();
  FC.savedRange = (sel && sel.rangeCount) ? sel.getRangeAt(0).cloneRange() : null;
  FC.scope = scope || 'document';
  const scopeRow = document.getElementById('fcScopeRow');
  if (scope === 'selection' && FC.savedRange && !FC.savedRange.collapsed) {
    scopeRow.style.display = 'block';
    document.getElementById('fcScopeDoc').classList.remove('active');
    document.getElementById('fcScopeSel').classList.add('active');
    FC.scope = 'selection';
  } else {
    scopeRow.style.display = 'none';
    FC.scope = 'document';
  }
  _closeAllOverlays('fontChooserModal');
  { const _fm = document.getElementById('fontChooserModal');
    clearTimeout(_fm._scCloseT);
    if (window.scUndockIn) window.scUndockIn(_fm);
    _fm.classList.remove('modal-closing');
    _fm.classList.add('open');
    requestAnimationFrame(() => requestAnimationFrame(() => _fm.classList.add('modal-visible'))); }
  hideTextPopup();
  // Reset to fonts tab
  switchFcTab('fonts');
}

function closeFontChooser() {
  closeMdl('fontChooserModal');
}

function setFcScope(scope) {
  FC.scope = scope;
  document.getElementById('fcScopeDoc').classList.toggle('active', scope === 'document');
  document.getElementById('fcScopeSel').classList.toggle('active', scope === 'selection');
}

function fcSelectFont(name) {
  FC.selected = name;
  const fontPanel = document.getElementById('fcPanelFonts');
  fontPanel.querySelectorAll('.fc-font-item').forEach(el => el.classList.toggle('selected', el.dataset.font === name));
  const family = name === 'Default' ? '' : name;
  if (FC.scope === 'document') {
    S.font = name;
    document.getElementById('selectedFont').textContent = name;
    document.querySelectorAll('#editorArea .page-content').forEach(p => p.style.fontFamily = family);
  } else {
    if (FC.savedRange) {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(FC.savedRange);
      if (family) {
        _applyStyleToRange(FC.savedRange, 'fontFamily', family);
        syncSnippetStyle(FC.savedRange, 'fontFamily', family);
      } else {
        document.execCommand('removeFormat');
      }
    }
  }
  closeFontChooser();
}

function addFcFontOption(name) { _addFcFontOptionCore(name); try { hfPopulateFonts(); } catch (e) {} try { wmPopulateFonts(); } catch (e) {} }
function _addFcFontOptionCore(name) {
  const list = document.getElementById('fcPanelFonts');
  if (!list) return;
  if ([...list.querySelectorAll('.fc-font-item')].some(el => el.dataset.font === name)) return;
  const item = document.createElement('div');
  item.className = 'fc-font-item';
  item.dataset.font = name;
  item.onclick = () => fcSelectFont(name);
  // Delete button (not shown for Default)
  const delBtn = document.createElement('button');
  delBtn.className = 'fc-font-del';
  delBtn.title = 'Remove font';
  delBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:16px">close</span>';
  delBtn.onclick = (e) => { e.stopPropagation(); deleteFcFont(name, item); };
  item.innerHTML = `<span class="fc-font-name" style="font-family:'${name}'">${name}</span><span class="fc-font-preview" style="font-family:'${name}'">Aa</span>`;
  item.appendChild(delBtn);
  list.appendChild(item);
}

function deleteFcFont(name, item) {
  // Remove from S.fonts (uploaded) if present
  if (S.fonts && S.fonts[name]) delete S.fonts[name];
  // Remove from loaded online fonts set
  if (_fcLoadedOnlineFonts) {
    for (const url of _fcLoadedOnlineFonts) {
      if (extractFontNameFromUrl(url) === name) { _fcLoadedOnlineFonts.delete(url); break; }
    }
    localStorage.setItem('sc_loaded_online_fonts', JSON.stringify([..._fcLoadedOnlineFonts]));
  }
  item.remove();
  // If this was the selected font, revert to Default
  if (FC.selected === name) fcSelectFont('Default');
  showToast(`Font "${name}" removed`, 'info');
}

function filterFcFonts(query) {
  const list = document.getElementById('fcPanelFonts');
  if (!list) return;
  const q = query.trim().toLowerCase();
  list.querySelectorAll('.fc-font-item').forEach(item => {
    const font = (item.dataset.font || '').toLowerCase();
    item.style.display = (!q || font.includes(q)) ? '' : 'none';
  });
}

function filterFcOnlineFonts(query) {
  const list = document.getElementById('fcOnlineFontsList');
  if (!list) return;
  const q = query.trim().toLowerCase();
  list.querySelectorAll('.fc-online-item').forEach(item => {
    const name = (item.dataset.fontname || '').toLowerCase();
    item.style.display = (!q || name.includes(q)) ? '' : 'none';
  });
}

async function loadFcCustomUrl() {
  const inp = document.getElementById('fcUrlInp');
  if (!inp) return;
  let url = inp.value.trim();
  if (!url) { showToast('Enter a Google Fonts URL', 'warning'); return; }
  // Accept both embed and CSS2 URLs — normalise to CSS2 API form
  if (url.includes('fonts.google.com/specimen/')) {
    const fam = url.split('/specimen/')[1].split('?')[0].replace(/\+/g,' ');
    url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(fam)}&display=swap`;
  }
  if (!url.startsWith('https://fonts.googleapis.com/')) {
    showToast('Please use a fonts.googleapis.com URL', 'warning'); return;
  }
  const fontName = extractFontNameFromUrl(url);
  if (!fontName) { showToast('Could not detect font name from URL', 'warning'); return; }
  // Check if already loaded
  if ([...(_fcLoadedOnlineFonts || [])].some(u => extractFontNameFromUrl(u) === fontName)) {
    showToast(`"${fontName}" already loaded`, 'info'); return;
  }
  const btn = document.querySelector('.fc-url-btn');
  if (btn) { btn.textContent = '…'; btn.disabled = true; }
  try {
    await injectOnlineFontLink(url, fontName);
    addFcFontOption(fontName);
    if (!_fcLoadedOnlineFonts) _fcLoadedOnlineFonts = new Set();
    _fcLoadedOnlineFonts.add(url);
    localStorage.setItem('sc_loaded_online_fonts', JSON.stringify([..._fcLoadedOnlineFonts]));
    inp.value = '';
    showToast(`Font "${fontName}" loaded`, 'success');
    // If the font is in our online list, refresh to show loaded state
    if (_fcOnlineFonts) renderFcOnlineFonts();
  } catch(e) {
    showToast('Failed to load font', 'error');
  }
  if (btn) { btn.textContent = 'Load'; btn.disabled = false; }
}

function handleFontUpload(input) { const f = input.files[0]; if (f) _loadFontFile(f); input.value = ''; }
function handleFontUploadFc(input) { const f = input.files[0]; if (f) _loadFontFile(f, true); input.value = ''; }

function _loadFontFile(file, autoSelect) { const r = __loadFontFileCore(file, autoSelect); if (SCHooks.onFontLoaded) SCHooks.onFontLoaded(); return r; }
function __loadFontFileCore(file, autoSelect) {
  const reader = new FileReader();
  reader.onload = e => {
    const name = file.name.replace(/\.[^.]+$/, '');
    const face = new FontFace(name, `url(${e.target.result})`);
    const finish = () => {
      S.fonts[name] = e.target.result;
      addFcFontOption(name);
      if (autoSelect) fcSelectFont(name);
      showToast(`Font "${name}" loaded`, 'success');
    };
    face.load().then(f => { document.fonts.add(f); finish(); }).catch(() => finish());
  };
  reader.readAsDataURL(file);
}

function selectFont(name) {
  S.font = name;
  document.getElementById('selectedFont').textContent = name;
  document.querySelectorAll('#editorArea .page-content').forEach(p => p.style.fontFamily = name === 'Default' ? '' : name);
}
function addFontOption(name) { addFcFontOption(name); }

/* ═══════════════════════════════════════════════════════
   FORMAT BLOCK CUSTOM DROPDOWN
═══════════════════════════════════════════════════════ */
let _fbSavedRange = null;


/* ── Scroll assist: up/down buttons just outside the open modal (desktop) ── */
(function(){
  if (window.__scScrollAssist) return; window.__scScrollAssist = true;
  const GAP = 12, W = 34;
  const mk = (dir, ic) => {
    const b = document.createElement('button'); b.type='button'; b.className='sc-sa-btn';
    b.setAttribute('aria-label', dir<0 ? 'Scroll up' : 'Scroll down');
    b.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+ic+'"/></svg>';
    b.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); });
    let hold=0, raf=0, did=false;
    const step = () => { if (cur.sc) cur.sc.scrollTop += dir*18; raf = requestAnimationFrame(step); };
    const stop = () => { clearTimeout(hold); hold=0; if (raf){ cancelAnimationFrame(raf); raf=0; } };
    b.addEventListener('pointerdown', e => { if (e.button>0) return; did=false; try{b.setPointerCapture(e.pointerId);}catch(err){} hold=setTimeout(()=>{ did=true; step(); },220); });
    ['pointerup','pointercancel','pointerleave'].forEach(t => b.addEventListener(t, stop));
    b.addEventListener('click', () => { if (did){ did=false; return; } if (cur.sc) cur.sc.scrollBy({top: dir*Math.round(cur.sc.clientHeight*.7), behavior:'smooth'}); });
    document.body.appendChild(b); return b;
  };
  const up = mk(-1,'M6 14.5l6-6 6 6'), dn = mk(1,'M6 9.5l6 6 6-6');
  const cur = {sc:null};
  const shown = el => { const cs = getComputedStyle(el); return cs.display!=='none' && cs.visibility!=='hidden' && parseFloat(cs.opacity||'1')>0.05; };
  function findTarget(){
    if (window.innerWidth <= 768) return null;
    // dropdown-as-modal first (sits above regular modals)
    for (const id of ['insertDropdown','formatBlockDropdown']) {
      const dd = document.getElementById(id);
      if (dd && dd.classList.contains('dd-modal') && dd.style.display==='block') {
        let sc = dd;
        if (id==='insertDropdown') sc = [...dd.querySelectorAll('.insert-dd-list')].find(l => l.style.display!=='none') || dd;
        return {box:dd, sc, z:9101};
      }
    }
    let best=null, bz=-1;
    document.querySelectorAll('.modal').forEach(m => {
      if (!shown(m)) return;
      const z = parseInt(getComputedStyle(m).zIndex,10) || 0;
      if (z >= bz) { bz=z; best=m; }
    });
    if (!best) return null;
    const box = best.querySelector('.mbox') || best.firstElementChild;
    if (!box || !shown(box)) return null;
    return {box, sc:box, z:bz+1};
  }
  function update(){
    const t = findTarget();
    cur.sc = t && t.sc;
    if (!t) { up.style.display = dn.style.display = 'none'; return; }
    const r = t.box.getBoundingClientRect(), sc = t.sc;
    const canUp = sc.scrollTop > 1, canDn = sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1;
    // keep the left gap equal to the button gutter so the modal looks balanced
    let left = r.right + GAP;
    if (left + W > window.innerWidth - 4) left = window.innerWidth - W - 4;
    up.style.left = dn.style.left = left + 'px';
    // stacked pair, centred on the modal's side (each keeps its own slot so nothing jumps)
    const mid = Math.max(r.top, 0) + (Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0)) / 2;
    up.style.top = Math.round(mid - W - 3) + 'px';
    dn.style.top = Math.round(mid + 3) + 'px';
    up.style.zIndex = dn.style.zIndex = t.z;
    up.style.display = canUp ? 'flex' : 'none';
    dn.style.display = canDn ? 'flex' : 'none';
  }
  let q=0; const sched = () => { if (q) return; q = requestAnimationFrame(() => { q=0; update(); }); };
  document.addEventListener('scroll', sched, true);
  window.addEventListener('resize', sched);
  document.addEventListener('click', () => setTimeout(sched, 60), true);
  setInterval(update, 300);
})();

/* ── Desktop: dropdown ⇄ modal (remembered) ── */
const DD_MODAL_KEYS = {formatBlockDropdown:'fbDdModal', insertDropdown:'insDdModal'};
function _ddPrefGet(id){
  const k = DD_MODAL_KEYS[id];
  try { const v = localStorage.getItem('sc-'+k); if (v !== null) return v === '1'; } catch(e) {}
  return getCookie(k) === '1';
}
function _ddPrefSet(id, on){
  const k = DD_MODAL_KEYS[id];
  try { localStorage.setItem('sc-'+k, on ? '1' : '0'); } catch(e) {}
  setCookie(k, on ? '1' : '0');
}
function _ddBackdrop(){
  let b=document.getElementById('ddModalBackdrop');
  if(!b){b=document.createElement('div');b.id='ddModalBackdrop';document.body.appendChild(b);}
  return b;
}
function _ddSyncModal(dd){
  const modal = dd.classList.contains('dd-modal');
  const ic = dd.querySelector('.dd-expand-btn .material-symbols-outlined');
  const b = dd.querySelector('.dd-expand-btn');
  if(ic) ic.textContent = modal ? 'unfold_less' : 'unfold_more';
  if(b) b.title = modal ? 'Collapse to dropdown' : 'Expand to modal';
  _ddBackdrop().classList.toggle('open', modal && dd.style.display==='block');
}
function _ddPlaceDesktop(dd, btn){
  const modal = _ddPrefGet(dd.id);
  dd.classList.toggle('dd-modal', modal);
  if(!modal){
    const r = btn.getBoundingClientRect();
    dd.style.left = r.left + 'px';
    dd.style.top = (r.bottom + 4) + 'px';
  }
  dd.style.display = 'block';
  _ddSyncModal(dd);
}
function toggleDdModal(id){
  const dd = document.getElementById(id);
  const btn = document.getElementById(id==='insertDropdown' ? 'insertDdBtn' : 'formatBlockBtn');
  const toModal = !dd.classList.contains('dd-modal');
  _ddPrefSet(id, toModal);
  dd.classList.toggle('dd-modal', toModal);
  if(!toModal){
    const r = btn.getBoundingClientRect();
    dd.style.left = r.left + 'px';
    dd.style.top = (r.bottom + 4) + 'px';
  }
  _ddSyncModal(dd);
}

function toggleFormatBlockDropdown() {
  const dd = document.getElementById('formatBlockDropdown');
  const isOpen = dd.style.display === 'block';
  if (!isOpen) {
    // Save selection before the dropdown might steal focus
    const sel = window.getSelection();
    _fbSavedRange = (sel && sel.rangeCount) ? sel.getRangeAt(0).cloneRange() : null;
    const btn = document.getElementById('formatBlockBtn');
    if (window.innerWidth <= 768) {
      // Small screens: popup from the bottom, same as the Insert menu
      dd.classList.add('bottom-sheet');
      dd.style.left = ''; dd.style.top = ''; dd.style.right = ''; dd.style.bottom = '';
      dd.style.display = 'block';
      showMobileSheetBackdrop();
    } else {
      // Bigger screens: slides down from the button (or modal if the user expanded it)
      dd.classList.remove('bottom-sheet');
      _ddPlaceDesktop(dd, btn);
    }
    setTimeout(() => {
      const close = (e) => {
        if (!dd.contains(e.target) && e.target !== btn) {
          closeFormatBlockDropdown();
          document.removeEventListener('mousedown', close);
        }
      };
      document.addEventListener('mousedown', close);
    }, 10);
  } else {
    closeFormatBlockDropdown();
  }
}
function closeFormatBlockDropdown() {
  const dd = document.getElementById('formatBlockDropdown');
  dd.style.display = 'none';
  dd.classList.remove('bottom-sheet','dd-modal');
  _ddBackdrop().classList.remove('open');
  hideMobileSheetBackdrop();
}

function applyFormatBlock(tag, label) {
  closeFormatBlockDropdown();
  document.getElementById('formatBlockLabel').textContent = label;
  // Restore selection (toolbar click blurs editor)
  if (_fbSavedRange) {
    try {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(_fbSavedRange);
    } catch(e) {}
  }
  document.execCommand('formatBlock', false, tag);
  // Sync size input to reflect the heading's rendered font size
  setTimeout(() => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      let el = sel.getRangeAt(0).startContainer;
      if (el.nodeType === 3) el = el.parentElement;
      if (el) {
        const fs = parseInt(getComputedStyle(el).fontSize);
        const szEl = document.getElementById('fontSize');
        if (!isNaN(fs) && szEl) szEl.value = _pxToPt(fs);
      }
    }
  }, 30);
  scheduleAutoSave();
}

function removeBlockStyle() {
  closeFormatBlockDropdown();
  document.getElementById('formatBlockLabel').textContent = 'Paragraph';
  if (_fbSavedRange) {
    try {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(_fbSavedRange);
    } catch(e) {}
  }
  // Unwrap heading/blockquote/pre back to paragraph
  const sel = window.getSelection();
  if (sel && sel.rangeCount) {
    let block = sel.getRangeAt(0).startContainer;
    while (block && block.nodeType !== 1) block = block.parentNode;
    if (block) {
      const target = block.closest('h1,h2,h3,h4,h5,h6,blockquote,pre');
      if (target) {
        const p = document.createElement('p');
        p.innerHTML = target.innerHTML;
        target.replaceWith(p);
        // Move caret into p
        const range = document.createRange();
        range.selectNodeContents(p);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
        // Sync size to the now-paragraph font size
        setTimeout(() => {
          const fs = parseInt(getComputedStyle(p).fontSize);
          const szEl = document.getElementById('fontSize');
          if (!isNaN(fs) && szEl) szEl.value = _pxToPt(fs);
        }, 30);
      }
    }
  }
  scheduleAutoSave();
}

/* ── Clear (inline) Formatting ─────────────────────────────────────────
   document.execCommand('removeFormat') is notoriously unreliable: browsers
   only strip a fixed, small list of properties, don't always split
   partially-selected elements correctly, and never touch the custom
   inline spans this editor creates itself — e.g. the font-size spans from
   _doApplyFontSize() and the font-family spans from _applyStyleToRange()
   both set style properties directly via JS rather than execCommand, and
   removeFormat can leave those completely untouched. That's why the
   toolbar button looked like it "did nothing" for a lot of real content.

   This reimplements it manually: extract exactly the selected content
   (the browser correctly splits any partially-selected elements for us),
   strip every inline formatting element/attribute from that extracted
   copy, then put the cleaned copy back. Widgets that aren't "formatting"
   (images, tables, banners, form fields, LaTeX, etc.) are left completely
   untouched even if they happen to be inside the selection. */
const _SC_CLEAR_FMT_PROTECTED = 'img,table,.sc-banner,.fw-field,.katex,.katex-display,svg,canvas,.sc-chart,.sc-shape,[contenteditable]';
const _SC_CLEAR_FMT_INLINE_TAGS = new Set(['B','STRONG','I','EM','U','S','STRIKE','FONT','MARK','SUP','SUB','SPAN','A','CODE','TT','BIG','SMALL','INS','ACRONYM','ABBR','Q','BDI','BDO']);

function _scClearFormatStrip(node) {
  if (!node || node.nodeType !== 1) return;
  if (node.matches && node.matches(_SC_CLEAR_FMT_PROTECTED)) return; // leave widgets alone entirely
  [...node.childNodes].forEach(_scClearFormatStrip);
  if (_SC_CLEAR_FMT_INLINE_TAGS.has(node.tagName)) {
    // Unwrap: this drops bold/italic/underline/strike/links/colors/fonts/
    // sizes/highlights — anything that was riding on an inline element.
    const parent = node.parentNode;
    if (!parent) return;
    while (node.firstChild) parent.insertBefore(node.firstChild, node);
    parent.removeChild(node);
  } else if (node.hasAttribute && node.hasAttribute('style')) {
    // A block-level element (p/div/li/etc.) that picked up inline style
    // (e.g. a leftover font-size/color) — keep the element, drop the style.
    node.removeAttribute('style');
  }
}

function clearFormatting() {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return; // nothing selected — matches native no-op
  const range = sel.getRangeAt(0);
  const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
  const root = startEl && startEl.closest('.page-content,.page-header-area,.page-footer-area,[contenteditable="true"]');
  if (!root) return;
  const sourceWrapper = _scActiveSnippetWrapper();

  let frag, nodesToReselect;
  try {
    frag = range.extractContents();
    nodesToReselect = [...frag.childNodes];
    [...frag.childNodes].forEach(_scClearFormatStrip);
    range.insertNode(frag);
  } catch (e) {
    // Unexpected selection shape (e.g. spans a table boundary) — fall back
    // to the browser command rather than leaving the document half-edited.
    try { document.execCommand('removeFormat'); document.execCommand('unlink'); } catch(e2) {}
    return;
  }

  // Re-select the now-plain content so the user can see the result and
  // keep typing, and notify the app the same way a normal edit would.
  if (nodesToReselect.length) {
    try {
      const newRange = document.createRange();
      newRange.setStartBefore(nodesToReselect[0]);
      newRange.setEndAfter(nodesToReselect[nodesToReselect.length - 1]);
      sel.removeAllRanges();
      sel.addRange(newRange);
    } catch(e) {}
  }
  root.dispatchEvent(new Event('input', { bubbles: true }));
  if (sourceWrapper) syncSnippetClearFormat(sourceWrapper);
  scheduleAutoSave();
}

/* ═══════════════════════════════════════════════════════
   INSERT DROPDOWN — groups Image/Table/Link/LaTeX/Chart/
   Icon/Shape/Draw behind one toolbar button
═══════════════════════════════════════════════════════ */
function toggleInsertDropdown() {
  const dd = document.getElementById('insertDropdown');
  const isOpen = dd.style.display === 'block';
  if (!isOpen) {
    const btn = document.getElementById('insertDdBtn');
    if (window.innerWidth <= 768) {
      // Small screens: popup from the bottom
      dd.classList.add('bottom-sheet');
      dd.style.left = ''; dd.style.top = ''; dd.style.right = ''; dd.style.bottom = '';
      dd.style.display = 'block';
      showMobileSheetBackdrop();
    } else {
      // Bigger screens: slides down from the Insert button (or modal if the user expanded it)
      dd.classList.remove('bottom-sheet');
      _ddPlaceDesktop(dd, btn);
    }
    setTimeout(() => {
      const close = (e) => {
        if (!dd.contains(e.target) && e.target !== btn) {
          closeInsertDropdown();
          document.removeEventListener('mousedown', close);
        }
      };
      document.addEventListener('mousedown', close);
    }, 10);
  } else {
    closeInsertDropdown();
  }
}
function closeInsertDropdown() {
  const dd = document.getElementById('insertDropdown');
  dd.style.display = 'none';
  dd.classList.remove('bottom-sheet','dd-modal');
  _ddBackdrop().classList.remove('open');
  hideMobileSheetBackdrop();
  closeFormsMenu();
}

/* ═══════════════════════════════════════════════════════
   FORMS — Insert → Forms submenu + Field Properties modal
═══════════════════════════════════════════════════════ */
const FIELD_TYPES = [
  {id:'text', label:'Text Field', icon:'short_text', block:false},
  {id:'multiline', label:'Multiline Text', icon:'notes', block:true},
  {id:'checkbox', label:'Checkbox', icon:'check_box', block:false},
  {id:'radio', label:'Radio Button', icon:'radio_button_checked', block:false},
  {id:'dropdown', label:'Dropdown List', icon:'arrow_drop_down_circle', block:false},
  {id:'combobox', label:'Combo Box', icon:'unfold_more', block:false},
  {id:'listbox', label:'List Box', icon:'list', block:true},
  {id:'multiselect', label:'Multi-Select List', icon:'checklist', block:true},
  {id:'date', label:'Date Field', icon:'calendar_month', block:false},
  {id:'time', label:'Time Field', icon:'schedule', block:false},
  {id:'number', label:'Number Field', icon:'tag', block:false},
  {id:'currency', label:'Currency Field', icon:'paid', block:false},
  {id:'percentage', label:'Percentage Field', icon:'percent', block:false},
  {id:'password', label:'Password Field', icon:'password', block:false},
  {id:'richtext', label:'Rich-Text Field', icon:'format_color_text', block:true},
  {id:'actionButton', label:'Action Button', icon:'smart_button', block:false},
];
let fpEditTarget = null; // element being edited, or null for new insert
let _lastFwUid = null; // id of the most recently built field chip, for post-insert wiring

function openFormsMenu() {
  const list = document.getElementById('formsDdList');
  if (!list.dataset.built) {
    FIELD_TYPES.forEach(t => {
      const b = document.createElement('button');
      b.className = 'insert-box';
      b.title = 'Insert ' + t.label;
      b.innerHTML = `<span class="material-symbols-outlined">${t.icon}</span><span class="insert-box-label">${t.label}</span>`;
      b.onclick = () => { closeInsertDropdown(); openFieldPropsModal(t.id); };
      list.appendChild(b);
    });
    list.dataset.built = '1';
  }
  document.getElementById('insertDdListMain').style.display = 'none';
  list.style.display = 'grid';
}
function closeFormsMenu() {
  const list = document.getElementById('formsDdList');
  if (list) list.style.display = 'none';
  const main = document.getElementById('insertDdListMain');
  if (main) main.style.display = 'grid';
}


function fpApplyVisibility(type) {
  document.querySelectorAll('#fieldPropsMdl [data-types]').forEach(el => {
    const types = el.dataset.types.split(',');
    el.style.display = (types.includes('all') || types.includes(type)) ? '' : 'none';
  });
  const t = FIELD_TYPES.find(x => x.id === type);
  document.getElementById('fpTitle').textContent = (fpEditTarget ? 'Edit ' : 'Insert ') + (t ? t.label : 'Field');
  document.getElementById('fpFormatLbl').textContent = type === 'barcode' ? 'Barcode Value Format' : 'Format';
  fpOnActionChange();
  // a section with nothing to show for this field type disappears entirely
  document.querySelectorAll('#fieldPropsMdl .fp-sec[data-auto]').forEach(sec => {
    sec.style.display = [...sec.querySelectorAll('[data-types]')].some(k => k.style.display !== 'none') ? '' : 'none';
  });
}
function fpOnActionChange() {
  const type = document.getElementById('fieldPropsMdl').dataset.type;
  const actionRow = document.getElementById('fpActionValueRow');
  const pageRow = document.getElementById('fpActionPageRow');
  const actionSel = document.getElementById('fpAction');
  if (['actionButton','button','submitButton','resetButton','printButton'].includes(type)) {
    const a = actionSel.value;
    if (pageRow) pageRow.style.display = a === 'page' ? '' : 'none';
    actionRow.style.display = (a === 'js' || a === 'url') ? '' : 'none';
    document.getElementById('fpActionValueLbl').textContent = a === 'js' ? 'JavaScript Code' : 'URL';
  } else {
    if (pageRow) pageRow.style.display = 'none';
    actionRow.style.display = 'none';
  }
}

function fpPopulateActionPages(selected) {
  const sel = document.getElementById('fpActionPage');
  if (!sel) return;
  const count = document.querySelectorAll('#editorArea .page').length || 1;
  sel.innerHTML = '';
  for (let i=1;i<=count;i++) {
    const o=document.createElement('option'); o.value=String(i); o.textContent='Page '+i;
    if (String(i)===String(selected)) o.selected=true;
    sel.appendChild(o);
  }
}

let fpTargetPage = null;
let fpSavedRange = null;
function openFieldPropsModal(type, editEl) {
  fpEditTarget = editEl || null;
  fpTargetPage = (editEl && editEl.closest('.page')) || S.currentContextPage || _dwPageFromRange(_dwGetCursorRange()) || getCurrentPageEl();
  fpSavedRange = null;
  const _sel = window.getSelection();
  if (_sel && _sel.rangeCount) { const _r = _sel.getRangeAt(0); if (fpTargetPage && fpTargetPage.contains(_r.commonAncestorContainer)) fpSavedRange = _r.cloneRange(); }
  const m = document.getElementById('fieldPropsMdl');
  m.dataset.type = type;
  const t = FIELD_TYPES.find(x => x.id === type);
  const cfg = editEl ? JSON.parse(decodeURIComponent(editEl.dataset.fw || '%7B%7D')) : {};
  document.getElementById('fpLabel').value = cfg.label || (t ? t.label : '');
  document.getElementById('fpName').value = cfg.name || '';
  document.getElementById('fpPlaceholder').value = cfg.placeholder || '';
  document.getElementById('fpDefault').value = cfg.defaultValue || '';
  document.getElementById('fpOptions').value = (cfg.options || []).join('\n');
  document.getElementById('fpMin').value = cfg.min || '';
  document.getElementById('fpMax').value = cfg.max || '';
  document.getElementById('fpMaxLen').value = cfg.maxLen || '';
  document.getElementById('fpMinLen').value = cfg.minLen || '';
  document.getElementById('fpAllowNumbers').checked = !!cfg.allowNumbers;
  document.getElementById('fpAllowUpper').checked = !!cfg.allowUpper;
  document.getElementById('fpAllowLower').checked = !!cfg.allowLower;
  document.getElementById('fpAllowSpecial').checked = !!cfg.allowSpecial;
  document.getElementById('fpPattern').value = cfg.pattern || '';
  document.getElementById('fpFormat').value = cfg.format || '';
  document.getElementById('fpAction').value = cfg.action || 'reset';
  document.getElementById('fpActionValue').value = cfg.actionValue || '';
  fpPopulateActionPages(cfg.actionPage || getCurrentPageNum());
  document.getElementById('fpTooltip').value = cfg.tooltip || '';
  document.getElementById('fpStyle').value = cfg.style || 'box';
  document.getElementById('fpTextColor').value = cfg.textColor || '#607d8b';
  document.getElementById('fpLabelColor').value = cfg.labelColor || '#1a1a2e';
  document.getElementById('fpBorderColor').value = cfg.borderColor || '#9e9e9e';
  document.getElementById('fpBoxBg').value = cfg.boxBg || '#ffffff';
  document.getElementById('fpBold').checked = !!cfg.bold;
  document.getElementById('fpLabelBold').checked = !!cfg.labelBold;
  document.getElementById('fpLabelSize').value = cfg.labelSize || '';
  document.getElementById('fpAnswerSize').value = cfg.answerSize || '';
  document.getElementById('fpNoLabel').checked = !!cfg.noLabel;
  document.getElementById('fpWidth').value = cfg.width || '';
  document.getElementById('fpHeight').value = cfg.height || '';
  document.getElementById('fpLines').value = cfg.lines || (type === 'multiline' || type === 'richtext' ? 4 : '');
  document.getElementById('fpTabIndex').value = cfg.tabIndex || '';
  document.getElementById('fpRequired').checked = !!cfg.required;
  document.getElementById('fpReadonly').checked = !!cfg.readonly;
  document.getElementById('fpAutoFormat').checked = !!cfg.autoFormat;
  document.getElementById('fpSingleUse').checked = !!cfg.singleUse;
  fpApplyVisibility(type);
  fpUpdateStyleControlState();
  fpSyncControls();
  fpRefreshPreview();
  SCFlow.togglePreview('fieldPropsMdl', false);
  const _fpBody = m.querySelector('.sc-body'); if (_fpBody) _fpBody.scrollTop = 0;
  _closeAllOverlays('fieldPropsMdl');
  m.classList.remove('modal-closing');
  m.classList.add('open');
  requestAnimationFrame(() => requestAnimationFrame(() => m.classList.add('modal-visible')));
}

// Builds a regex from the "Allowed Characters" checkboxes + min/max length,
// so most validation needs are point-and-click instead of hand-written
// regex. Leaves the advanced "Custom Pattern" field free to fully override
// this whenever something more specific is typed into it directly.
function fpBuildAutoPattern(checkedFn, valFn) {
  const checked = checkedFn || (id => !!document.getElementById(id)?.checked);
  const val = valFn || (id => document.getElementById(id)?.value ?? '');
  const numbers = checked('fpAllowNumbers');
  const upper = checked('fpAllowUpper');
  const lower = checked('fpAllowLower');
  const special = checked('fpAllowSpecial');
  if (!numbers && !upper && !lower && !special) return '';
  let cls = '';
  if (upper) cls += 'A-Z';
  if (lower) cls += 'a-z';
  if (numbers) cls += '0-9';
  if (special) cls += '!@#$%^&*()_\\-+=\\[\\]{}|;:\'",.<>\\/?~`';
  const minLen = parseInt(val('fpMinLen'), 10);
  const maxLen = parseInt(val('fpMaxLen'), 10);
  let quant;
  if (!isNaN(minLen) || !isNaN(maxLen)) quant = `{${isNaN(minLen) ? 0 : minLen},${isNaN(maxLen) ? '' : maxLen}}`;
  else quant = '+';
  return `^[${cls}]${quant}$`;
}


const SINGLE_USE_TYPES = ['actionButton','checkbox','radio','dropdown','combobox','listbox','multiselect'];
function fpGatherConfig(type) {
  const val = id => document.getElementById(id)?.value ?? '';
  const checked = id => !!document.getElementById(id)?.checked;
  const autoPattern = fpBuildAutoPattern(checked, val);
  return {
    type,
    label: val('fpLabel').trim(),
    name: val('fpName').trim(),
    placeholder: val('fpPlaceholder'),
    defaultValue: val('fpDefault'),
    options: val('fpOptions').split('\n').map(s=>s.trim()).filter(Boolean),
    min: val('fpMin'),
    max: val('fpMax'),
    maxLen: val('fpMaxLen'),
    minLen: val('fpMinLen'),
    allowNumbers: checked('fpAllowNumbers'),
    allowUpper: checked('fpAllowUpper'),
    allowLower: checked('fpAllowLower'),
    allowSpecial: checked('fpAllowSpecial'),
    pattern: autoPattern || val('fpPattern'),
    format: val('fpFormat'),
    action: val('fpAction'),
    actionValue: val('fpActionValue'),
    actionPage: parseInt(document.getElementById('fpActionPage')?.value || '1', 10) || 1,
    tooltip: val('fpTooltip'),
    style: val('fpStyle'),
    textColor: val('fpTextColor'),
    labelColor: val('fpLabelColor'),
    labelBold: checked('fpLabelBold'),
    labelSize: (type === 'text' || type === 'multiline' || type === 'actionButton') ? val('fpLabelSize') : '',
    answerSize: (type === 'text' || type === 'multiline' || type === 'actionButton') ? val('fpAnswerSize') : '',
    noLabel: (type === 'text' || type === 'multiline') ? checked('fpNoLabel') : false,
    borderColor: val('fpBorderColor'),
    boxBg: val('fpBoxBg'),
    bold: checked('fpBold'),
    width: val('fpWidth'),
    height: val('fpHeight'),
    lines: Math.max(1, parseInt(val('fpLines'), 10) || 4),
    tabIndex: val('fpTabIndex'),
    required: checked('fpRequired'),
    readonly: checked('fpReadonly'),
    autoFormat: checked('fpAutoFormat'),
    singleUse: SINGLE_USE_TYPES.includes(type) ? checked('fpSingleUse') : false,
  };
}

function fpPreviewText(cfg) {
  switch (cfg.type) {
    case 'text': case 'password': case 'richtext':
      return cfg.placeholder || cfg.defaultValue || '(empty)';
    case 'multiline': return cfg.placeholder || 'multi-line text…';
    case 'checkbox': case 'radio': case 'dropdown': case 'combobox': case 'listbox': case 'multiselect':
      return cfg.options.length ? cfg.options.join(', ') : 'no options set';
    case 'date': return cfg.format || 'MM/DD/YYYY';
    case 'time': return cfg.format || 'HH:mm';
    case 'number': return (cfg.min || cfg.max) ? `${cfg.min||'−∞'} – ${cfg.max||'∞'}` : '0';
    case 'currency': return (cfg.format || '$') + ' 0.00';
    case 'percentage': return '0%';
    case 'signature': return 'Sign here';
    case 'digitalSignature': return 'Digitally sign';
    case 'initials': return cfg.defaultValue || 'Init.';
    case 'fileAttachment': return cfg.accept || 'Choose file…';
    case 'image': return 'Click to upload image';
    case 'barcode': return cfg.defaultValue || (cfg.barcodeType || 'code128').toUpperCase();
    case 'actionButton': case 'button': case 'submitButton': case 'resetButton': case 'printButton': return '';
    default: return '';
  }
}

function _fwEncodeCfg(el, cfg) {
  try { el.dataset.fw = encodeURIComponent(JSON.stringify(cfg)); } catch(e) {}
}
function _fwGetCfg(el) {
  try { return JSON.parse(decodeURIComponent(el.dataset.fw || '%7B%7D')); } catch(e) { return {}; }
}
function _fwFieldValue(field) {
  const ctrl = field && field.querySelector('.fw-live-ctrl');
  if (ctrl) {
    if (field && (field.classList.contains('fw-choice-field'))) {
      const choices=[...field.querySelectorAll('.fw-choice-input')];
      return choices.filter(i=>i.checked).map(i=>i.value).join(', ');
    }
    if (ctrl.type === 'checkbox') return ctrl.checked ? '1' : '0';
    if (ctrl.type === 'file') return field.dataset.fwFileName || '';
    if (ctrl.tagName === 'SELECT' && ctrl.multiple) return [...ctrl.selectedOptions].map(o=>o.value).join(',');
    return String(ctrl.value ?? '');
  }
  const cfg = _fwGetCfg(field);
  return String(cfg.defaultValue ?? '');
}
function _fwAllValues() {
  const out = {};
  document.querySelectorAll('#editorArea .fw-field').forEach(f => {
    const c = _fwGetCfg(f), value = _fwFieldValue(f);
    if (c.name) out[c.name] = value;
    if (c.label && out[c.label] === undefined) out[c.label] = value;
  });
  return out;
}
function _fwMakeInput(cfg, type='text') {
  const i = document.createElement(type === 'textarea' ? 'textarea' : 'input');
  i.className = 'fw-live-ctrl';
  if (type !== 'textarea') i.type = type;
  if (cfg.placeholder) i.placeholder = cfg.placeholder;
  if (cfg.defaultValue) i.value = cfg.defaultValue;
  if (cfg.required) i.required = true;
  if (cfg.readonly) i.readOnly = true;
  if (cfg.maxLen) i.maxLength = Math.max(0, parseInt(cfg.maxLen,10)||0);
  if (cfg.minLen) i.minLength = Math.max(0, parseInt(cfg.minLen,10)||0);
  if (cfg.min !== '') i.min = cfg.min;
  if (cfg.max !== '') i.max = cfg.max;
  if (cfg.tabIndex !== '') i.tabIndex = parseInt(cfg.tabIndex,10) || 0;
  return i;
}
function _fwChoiceValues(cfg){
  return String(cfg.defaultValue || '').split(/\s*[,|]\s*/).map(v=>v.trim()).filter(Boolean);
}
function _fwSelectMarkup(cfg){
  const escA = v => esc(String(v ?? ''));
  const opts=(cfg.options&&cfg.options.length?cfg.options:['Option 1']);
  const locked=!!(cfg.singleUse && cfg.usedOnce);
  const disabled=(cfg.readonly||locked)?' disabled':'';
  if (cfg.type === 'combobox') {
    // A combo box is a dropdown you can also type into — a native input
    // wired to a datalist of the configured options gives that for free.
    const listId='fw_dl_'+Math.random().toString(36).slice(2,8);
    const opts_html=opts.map(o=>'<option value="'+escA(o)+'">').join('');
    return `<input class="fw-live-ctrl fw-combobox-ctrl" type="text" list="${listId}" value="${escA(cfg.defaultValue)}" placeholder="${escA(cfg.placeholder)}"${disabled}><datalist id="${listId}">${opts_html}</datalist>`;
  }
  const multiple = cfg.type === 'multiselect';
  const selected = multiple ? _fwChoiceValues(cfg) : [String(cfg.defaultValue||'')];
  const size = cfg.type === 'listbox' || multiple ? ' size="'+Math.min(8,Math.max(3,opts.length))+'"' : '';
  const opts_html = opts.map(o=>{
    const val=String(o);
    const sel = selected.includes(val) ? ' selected' : '';
    return '<option value="'+escA(val)+'"'+sel+'>'+escA(val)+'</option>';
  }).join('');
  return `<select class="fw-live-ctrl fw-select-ctrl"${multiple?' multiple':''}${size}${disabled}>${opts_html}</select>`;
}
function _fwWireSelect(field,cfg){
  const ctrl=field.querySelector('.fw-select-ctrl,.fw-combobox-ctrl');
  if(!ctrl || field._fwSelectBound) return;
  field._fwSelectBound=true;
  ctrl.addEventListener('mousedown',e=>e.stopPropagation());
  ctrl.addEventListener('click',e=>e.stopPropagation());
  const sync=()=>{
    if(ctrl.tagName==='SELECT' && ctrl.multiple) cfg.defaultValue=[...ctrl.selectedOptions].map(o=>o.value).join(', ');
    else cfg.defaultValue=ctrl.value;
    if(cfg.singleUse && !cfg.usedOnce){
      // First real choice on a single-use chooser: lock it so it can
      // never be changed again, instead of leaving it open to editing.
      cfg.usedOnce=true;
      _fwEncodeCfg(field,cfg);
      field.classList.add('fw-used-locked');
      ctrl.disabled=true;
      scheduleAutoSave();
      return;
    }
    _fwEncodeCfg(field,cfg); scheduleAutoSave();
  };
  ctrl.addEventListener('change',sync);
}
function _fwChoiceMarkup(cfg){
  const opts=(cfg.options&&cfg.options.length?cfg.options:['Option 1']);
  const selected=_fwChoiceValues(cfg);
  const radio=cfg.type==='radio';
  const locked=!!(cfg.singleUse && cfg.usedOnce);
  const group='fw_choice_'+Math.random().toString(36).slice(2,8);
  return '<span class=\"fw-choice-list\">'+opts.map((opt,i)=>{
    const val=String(opt);
    const checked=selected.includes(val) || (!selected.length && i===0 && String(cfg.defaultValue||'')==='__first__');
    return '<label class=\"fw-choice-item\"><input class=\"fw-choice-input fw-live-ctrl\" type=\"'+(radio?'radio':'checkbox')+'\" name=\"'+group+'\" value=\"'+esc(val)+'\" '+(checked?'checked':'')+' '+((cfg.readonly||locked)?'disabled':'')+'><span class=\"fw-choice-text\">'+esc(val)+'</span></label>';
  }).join('')+'</span>';
}
function _fwWireChoices(field,cfg){
  const inputs=[...field.querySelectorAll('.fw-choice-input')];
  if(!inputs.length || field._fwChoicesBound) return;
  field._fwChoicesBound=true;
  const sync=()=>{
    if(cfg.type==='radio'){ const hit=inputs.find(i=>i.checked); cfg.defaultValue=hit?hit.value:''; }
    else cfg.defaultValue=inputs.filter(i=>i.checked).map(i=>i.value).join(', ');
    if(cfg.singleUse && !cfg.usedOnce){
      // First choice made on a single-use field: lock it in place so it
      // can never be re-picked, instead of leaving it live and editable.
      cfg.usedOnce=true;
      _fwEncodeCfg(field,cfg);
      field.classList.add('fw-used-locked');
      inputs.forEach(i=>{ i.disabled=true; });
      scheduleAutoSave();
      return;
    }
    _fwEncodeCfg(field,cfg); scheduleAutoSave();
  };
  inputs.forEach(i=>{i.addEventListener('mousedown',e=>e.stopPropagation());i.addEventListener('click',e=>e.stopPropagation());i.addEventListener('change',sync);});
}
function _fwInteractiveMarkup(cfg) {
  const escA = v => esc(String(v ?? ''));
  switch (cfg.type) {
    case 'text': case 'password': {
      const type = cfg.type === 'password' ? 'password' : 'text';
      return `<input class="fw-live-ctrl" type="${type}" value="${escA(cfg.defaultValue)}" placeholder="${escA(cfg.placeholder)}">`;
    }
    case 'date':
      return `<input class="fw-live-ctrl fw-date-ctrl" type="date" value="${escA(cfg.defaultValue)}">`;
    case 'time':
      return `<input class="fw-live-ctrl fw-time-ctrl" type="time" value="${escA(cfg.defaultValue)}">`;
    case 'number': case 'currency': case 'percentage': {
      return `<input class="fw-live-ctrl fw-number-validated" type="text" inputmode="decimal" value="${escA(cfg.defaultValue)}" placeholder="${escA(cfg.placeholder)}">`;
    }
    case 'multiline': case 'richtext': {
      const rows = Math.max(1, parseInt(cfg.lines, 10) || 4);
      return `<textarea class="fw-live-ctrl" rows="${rows}" placeholder="${escA(cfg.placeholder)}">${escA(cfg.defaultValue)}</textarea>`;
    }
    case 'checkbox': case 'radio': return _fwChoiceMarkup(cfg);
    case 'dropdown': case 'combobox': case 'listbox': case 'multiselect': return _fwSelectMarkup(cfg);
    case 'signature':
      return `<span class="fw-sign-wrap"><canvas class="fw-sign-canvas" width="260" height="90"></canvas><span class="fw-sign-actions"><button type="button" class="fw-mini-btn fw-sign-clear">Clear</button><span class="fw-sign-status">Draw your signature</span></span></span>`;
    case 'digitalSignature':
      return `<span class="fw-dsig-wrap"><button type="button" class="fw-mini-btn fw-dsig-btn">${cfg.digitalSignature?.valid?'Re-sign':'Sign'}</button><span class="fw-dsig-badge${cfg.digitalSignature?.valid?' signed':''}">${cfg.digitalSignature?.valid?'Signed ✓':'Not signed'}</span></span>`;
    case 'initials':
      return `<input class="fw-live-ctrl" type="text" maxlength="6" placeholder="Initials" value="${escA(cfg.defaultValue)}">`;
    case 'fileAttachment':
      return `<span class="fw-file-wrap"><input class="fw-live-ctrl fw-file-input" type="file" accept="${escA(cfg.accept)}"><span class="fw-file-name">No file selected</span></span>`;
    case 'image':
      return `<span class="fw-image-wrap"><input class="fw-live-ctrl fw-image-input" type="file" accept="image/*"><span class="fw-image-holder"></span></span>`;
    case 'barcode':
      return `<span class="fw-barcode-wrap"><input class="fw-live-ctrl fw-barcode-input" type="text" value="${escA(cfg.defaultValue)}" placeholder="Barcode value"><span class="fw-barcode-holder"></span></span>`;
    default: return '';
  }
}
function _fwCanvasRestore(field, cfg, canvas) {
  if (!canvas || !cfg.signatureData) return;
  const img = new Image();
  img.onload = () => canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
  img.src = cfg.signatureData;
}
function _fwWireSignature(field, cfg) {
  const canvas = field.querySelector('.fw-sign-canvas');
  const clear = field.querySelector('.fw-sign-clear');
  const status = field.querySelector('.fw-sign-status');
  if (!canvas || canvas._fwSigBound) return;
  canvas._fwSigBound = true;
  const ctx = canvas.getContext('2d'); ctx.lineWidth=2; ctx.lineCap='round'; ctx.strokeStyle='#1a1a1a';
  let drawing=false, last=null;
  const pos=e=>{const r=canvas.getBoundingClientRect(); const t=e.touches?.[0]||e; return {x:(t.clientX-r.left)*canvas.width/r.width,y:(t.clientY-r.top)*canvas.height/r.height};};
  const down=e=>{e.preventDefault();drawing=true;last=pos(e);ctx.beginPath();ctx.moveTo(last.x,last.y);};
  const move=e=>{if(!drawing)return;e.preventDefault();const p=pos(e);ctx.lineTo(p.x,p.y);ctx.stroke();last=p;};
  const up=()=>{if(!drawing)return;drawing=false;cfg.signatureData=canvas.toDataURL('image/png');_fwEncodeCfg(field,cfg);if(status)status.textContent='Signature captured';scheduleAutoSave();};
  canvas.addEventListener('mousedown',down); canvas.addEventListener('mousemove',move); window.addEventListener('mouseup',up);
  canvas.addEventListener('touchstart',down,{passive:false}); canvas.addEventListener('touchmove',move,{passive:false}); canvas.addEventListener('touchend',up);
  if(clear) clear.addEventListener('click',e=>{e.stopPropagation();ctx.clearRect(0,0,canvas.width,canvas.height);delete cfg.signatureData;_fwEncodeCfg(field,cfg);if(status)status.textContent='Draw your signature';scheduleAutoSave();});
  _fwCanvasRestore(field,cfg,canvas);
}
async function _fwWireDigitalSignature(field,cfg){
  const btn=field.querySelector('.fw-dsig-btn'), badge=field.querySelector('.fw-dsig-badge');
  if(!btn||btn._fwBound)return; btn._fwBound=true;
  btn.addEventListener('click',async e=>{
    e.preventDefault();e.stopPropagation();
    try{
      if(!window.crypto?.subtle) throw new Error('Web Crypto unavailable');
      const kp=await crypto.subtle.generateKey({name:'RSA-PSS',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
      const payload=new TextEncoder().encode(JSON.stringify({name:cfg.name||'',label:cfg.label||'',time:new Date().toISOString(),document:document.title}));
      const sig=await crypto.subtle.sign({name:'RSA-PSS',saltLength:32},kp.privateKey,payload);
      const ok=await crypto.subtle.verify({name:'RSA-PSS',saltLength:32},kp.publicKey,sig,payload);
      cfg.digitalSignature={timestamp:new Date().toISOString(),valid:!!ok}; _fwEncodeCfg(field,cfg);
      badge.textContent=ok?'Signed ✓':'Signature invalid';badge.classList.toggle('signed',ok);btn.textContent='Re-sign';scheduleAutoSave();
    }catch(err){badge.textContent='Signing unavailable';showToast('Digital signature could not be created','error');}
  });
}
function _fwBarcodeRender(field,cfg,value){
  const holder=field.querySelector('.fw-barcode-holder'); if(!holder)return;
  holder.innerHTML=''; const text=String(value||''); if(!text)return;
  if(cfg.barcodeType==='qr'){
    const img=document.createElement('img'); img.alt='QR code'; img.width=92;img.height=92;img.style.background='#fff';
    try{ if(typeof qrcode==='function'){ const _q=qrcode(0,'M'); _q.addData(text); _q.make(); img.src=_q.createDataURL(4,2); } else { throw 0; } }catch(_e){ img.src='https://api.qrserver.com/v1/create-qr-code/?size=120x120&data='+encodeURIComponent(text); } holder.appendChild(img); return;
  }
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'); svg.classList.add('fw-barcode-svg'); svg.setAttribute('viewBox','0 0 260 58');
  let x=3; const chars=[...text]; chars.forEach((ch,i)=>{const code=ch.charCodeAt(0); for(let j=0;j<7 && x<257;j++){const on=((code>>(j%7))&1) ^ ((i+j)&1); const w=on?2.2:1.1; if(on){const r=document.createElementNS('http://www.w3.org/2000/svg','rect');r.setAttribute('x',x);r.setAttribute('y',2);r.setAttribute('width',w);r.setAttribute('height',42);r.setAttribute('fill','#111');svg.appendChild(r);}x+=w;}x+=1;});
  const t=document.createElementNS('http://www.w3.org/2000/svg','text');t.setAttribute('x','130');t.setAttribute('y','56');t.setAttribute('text-anchor','middle');t.setAttribute('font-size','8');t.textContent=text.slice(0,36);svg.appendChild(t);holder.appendChild(svg);
}
function _fwWireInputValidation(field,cfg){
  const inputs=[...field.querySelectorAll('.fw-live-ctrl')].filter(i=>i.matches('input:not([type=checkbox]):not([type=radio]),textarea'));
  if(!inputs.length) return;
  const intrinsicNumeric = ['number','currency','percentage'].includes(cfg.type);
  // "Number of lines" doubles as a hard cap on multiline/richtext fields —
  // the box shows N lines and the writer can never exceed N, not just N
  // visible rows with the rest scrolling out of sight.
  const isMultiline = cfg.type==='multiline' || cfg.type==='richtext';
  const maxLines = isMultiline ? Math.max(1, parseInt(cfg.lines,10) || 4) : 0;
  inputs.forEach(inp=>{
    if(inp._fwValidationBound) return;
    inp._fwValidationBound=true;
    const enforce=()=>{
      let v=String(inp.value||'');
      const hasCharRules=!!(intrinsicNumeric||cfg.allowNumbers||cfg.allowUpper||cfg.allowLower||cfg.allowSpecial||cfg.pattern);
      if(hasCharRules){
        const pattern=cfg.pattern||'';
        if(pattern || intrinsicNumeric){
          // For live typing, filter by progressively testing each character.
          // This also handles pasted text rather than only key presses.
          const allowChar=(ch)=>{
            if(intrinsicNumeric && /[0-9.\-]/.test(ch)) return true;
            if(cfg.allowNumbers && /[0-9]/.test(ch)) return true;
            if(cfg.allowUpper && /[A-Z]/.test(ch)) return true;
            if(cfg.allowLower && /[a-z]/.test(ch)) return true;
            if(cfg.allowSpecial && /[!@#$%^&*()_\-+=[\]{}|;:\'",.<>\/?~`]/.test(ch)) return true;
            return false;
          };
          if(intrinsicNumeric||cfg.allowNumbers||cfg.allowUpper||cfg.allowLower||cfg.allowSpecial) v=[...v].filter(allowChar).join('');
        }
      }
      if(cfg.maxLen) v=v.slice(0,Math.max(0,parseInt(cfg.maxLen,10)||0));
      if(maxLines){
        // Catches anything beforeinput's key-press guard can't — paste,
        // drag-drop, IME composition, autofill — by trimming back down to
        // the allowed number of lines after the fact.
        const parts=v.split('\n');
        if(parts.length>maxLines) v=parts.slice(0,maxLines).join('\n');
      }
      if(inp.value!==v) inp.value=v;
      cfg.defaultValue=v; _fwEncodeCfg(field,cfg); scheduleAutoSave();
    };
    inp.addEventListener('beforeinput',e=>{
      if(maxLines){
        const addsNewline = e.inputType==='insertLineBreak' || e.inputType==='insertParagraph' || (typeof e.data==='string' && e.data.includes('\n'));
        if(addsNewline){
          const atCap = String(inp.value||'').split('\n').length >= maxLines;
          if(atCap){ e.preventDefault(); return; }
        }
      }
      if(!e.data) return;
      if(intrinsicNumeric||cfg.allowNumbers||cfg.allowUpper||cfg.allowLower||cfg.allowSpecial){
        const ok=[...e.data].every(ch=>{
          if(intrinsicNumeric && /[0-9.\-]/.test(ch)) return true;
          if(cfg.allowNumbers&&/[0-9]/.test(ch)) return true;
          if(cfg.allowUpper&&/[A-Z]/.test(ch)) return true;
          if(cfg.allowLower&&/[a-z]/.test(ch)) return true;
          if(cfg.allowSpecial&&/[!@#$%^&*()_\-+=[\]{}|;:\'",.<>\/?~`]/.test(ch)) return true;
          return false;
        });
        if(!ok) e.preventDefault();
      }
    });
    inp.addEventListener('input',enforce);
    inp.addEventListener('paste',()=>setTimeout(enforce,0));
  });
}

function _fwWireAdvanced(field,cfg){
  _fwWireInputValidation(field,cfg);
  const type=cfg.type;
  if(type==='signature')_fwWireSignature(field,cfg);
  if(type==='digitalSignature')_fwWireDigitalSignature(field,cfg);
  if(type==='fileAttachment'){
    const wrap=field.querySelector('.fw-file-wrap');
    if(wrap && cfg.fileData){let a=wrap.querySelector('.fw-file-download');if(!a){a=document.createElement('a');a.className='fw-file-download fw-mini-btn';a.textContent='Open';a.target='_blank';wrap.appendChild(a);}a.href=String(cfg.fileData);}
    const inp=field.querySelector('.fw-file-input'); if(inp&&!inp._fwBound){inp._fwBound=true;inp.addEventListener('click',e=>e.stopPropagation());inp.addEventListener('change',()=>{const f=inp.files?.[0];if(!f)return;field.dataset.fwFileName=f.name;const n=field.querySelector('.fw-file-name');if(n)n.textContent=f.name;cfg.fileName=f.name;cfg.fileSize=f.size;
      const finish=()=>{_fwEncodeCfg(field,cfg);scheduleAutoSave();};
      if(f.size<=5*1024*1024){const rd=new FileReader();rd.onload=()=>{cfg.fileData=rd.result;const wrap=field.querySelector('.fw-file-wrap');if(wrap){let a=wrap.querySelector('.fw-file-download');if(!a){a=document.createElement('a');a.className='fw-file-download fw-mini-btn';a.textContent='Open';a.target='_blank';wrap.appendChild(a);}a.href=String(rd.result);}finish();};rd.readAsDataURL(f);}else{delete cfg.fileData;finish();showToast('Large attachment selected; only its filename will be saved','info');}});}
  }
  if(type==='image'){
    const inp=field.querySelector('.fw-image-input'); if(inp&&!inp._fwBound){inp._fwBound=true;inp.addEventListener('click',e=>e.stopPropagation());inp.addEventListener('change',()=>{const f=inp.files?.[0];if(!f)return;const rd=new FileReader();rd.onload=()=>{cfg.imageData=rd.result;_fwEncodeCfg(field,cfg);const h=field.querySelector('.fw-image-holder');h.innerHTML=`<img class="fw-image-preview" src="${esc(String(rd.result))}" alt="Uploaded image">`;scheduleAutoSave();};rd.readAsDataURL(f);});}
    if(cfg.imageData){const h=field.querySelector('.fw-image-holder');if(h)h.innerHTML=`<img class="fw-image-preview" src="${esc(String(cfg.imageData))}" alt="Uploaded image">`;}
  }
  if(type==='barcode'){
    const inp=field.querySelector('.fw-barcode-input');if(inp&&!inp._fwBound){inp._fwBound=true;inp.addEventListener('mousedown',e=>e.stopPropagation());inp.addEventListener('input',()=>{cfg.defaultValue=inp.value;_fwEncodeCfg(field,cfg);_fwBarcodeRender(field,cfg,inp.value);scheduleAutoSave();});}
    _fwBarcodeRender(field,cfg,inp?.value||cfg.defaultValue);
  }
}
function buildFieldMarkup(cfg) {
  const t = FIELD_TYPES.find(x => x.id === cfg.type) || {block:false};
  const uid = 'fw_' + Math.random().toString(36).slice(2,9);
  _lastFwUid = uid;
  const isBtn = ['actionButton','button','submitButton','resetButton','printButton'].includes(cfg.type);
  const interactiveTypes=['text','password','multiline','richtext','number','currency','percentage','checkbox','radio','date','time','dropdown','combobox','listbox','multiselect'];
  const interactive=interactiveTypes.includes(cfg.type);
  const data = encodeURIComponent(JSON.stringify(cfg));
  const flags = [];
  if (cfg.required) flags.push('Required');
  if (cfg.readonly) flags.push('Read-only');
  if (cfg.pattern) flags.push('Validated');
  const tip = cfg.tooltip ? esc(cfg.tooltip) : (flags.length ? esc(flags.join(' · ')) : '');
  const sizeDecls=[];
  if(cfg.width){const w=Math.max(1,parseInt(cfg.width,10)||60);sizeDecls.push(`width:${w}px!important`);}
  if(cfg.height){const h=Math.max(1,parseInt(cfg.height,10)||24);sizeDecls.push(`height:${h}px!important`);}
  const customStyle=`--fw-text:${esc(cfg.textColor||'#607d8b')};--fw-label:${esc(cfg.labelColor||'#1a1a2e')};--fw-border:${esc(cfg.borderColor||'#9e9e9e')};--fw-box-bg:${esc(cfg.boxBg||'#ffffff')};`;
  const sizeStyle=` style="${[customStyle,...sizeDecls].filter(Boolean).join('')}"`;
  const answerSizeDecl = cfg.answerSize ? `font-size:${Math.max(6,parseInt(cfg.answerSize,10)||13)}px;` : '';
  const ctrlStyle = ` style="${[customStyle,answerSizeDecl,...sizeDecls].filter(Boolean).join('')}"`;
  const usedLocked = !!(cfg.singleUse && cfg.usedOnce);
  let inner;
  if (isBtn) {
    const actionText = cfg.label || t.label || 'Action Button';
    const btnStyleClass = 'fw-style-' + (cfg.style === 'underline' || cfg.style === 'none' ? cfg.style : 'box');
    const btnFs = parseInt(cfg.answerSize || cfg.labelSize, 10);
    const btnSizeStyle = ` style="${[customStyle, (btnFs>0 ? `font-size:${Math.max(6,btnFs)}px;` : ''), ...sizeDecls].filter(Boolean).join('')}"`;
    inner = `<button type="button" class="fw-action-control ${btnStyleClass}" contenteditable="false"${usedLocked?' disabled':''}${btnSizeStyle}>${esc(actionText)}</button>`;
  } else {
    const styleClass = 'fw-style-' + (cfg.style === 'underline' || cfg.style === 'none' ? cfg.style : 'box');
    if (cfg.noLabel) {
      inner = '';
    } else {
      const labelSizeDecl = cfg.labelSize ? ` style="font-size:${Math.max(6,parseInt(cfg.labelSize,10)||13)}px"` : '';
      inner=`<span class="fw-label${cfg.labelBold?' fw-label-bold':''}"${labelSizeDecl}>${esc(cfg.label||cfg.type)}${cfg.required?'<span class="fw-req">*</span>':''}</span>`;
    }
    if(interactive) inner+=`<span class="fw-ctrl ${styleClass}"${ctrlStyle}>${_fwInteractiveMarkup(cfg)}</span>`;
    else inner+=`<span class="fw-ctrl ${styleClass}"${ctrlStyle}>${esc(fpPreviewText(cfg))}</span>`;
  }
  const cls='fw-field'+(t.block?' fw-block':'')+(cfg.bold?' fw-custom-bold':'')+(interactive?' fw-interactive':'')+((cfg.type==='checkbox'||cfg.type==='radio')?' fw-choice-field':'')+(usedLocked?' fw-used-locked':'');
  const fieldStyle=`--fw-text:${esc(cfg.textColor||'#607d8b')};--fw-label:${esc(cfg.labelColor||'#1a1a2e')};--fw-border:${esc(cfg.borderColor||'#9e9e9e')};--fw-box-bg:${esc(cfg.boxBg||'#ffffff')};`;
  return `<span class="${cls}" id="${uid}" contenteditable="false" title="${tip}" data-fw="${data}" style="${fieldStyle}">${inner}</span>`;
}

function fpUpdateStyleControlState() {
  const style = document.getElementById('fpStyle')?.value || 'box';
  const bg = document.getElementById('fpBoxBgRow');
  if (bg) { bg.style.opacity = style === 'box' ? '1' : '.45'; bg.style.pointerEvents = style === 'box' ? '' : 'none'; }
  const bgInput = document.getElementById('fpBoxBg');
  if (bgInput) bgInput.disabled = style !== 'box';
  document.querySelectorAll('#fpStyleCards .fp-style-card').forEach(c => c.classList.toggle('on', c.dataset.v === style));
}

// Chip / card pickers that front a hidden <select>: set it, fire its own change handlers.
function fpPick(selectId, value) {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  sel.value = value;
  sel.dispatchEvent(new Event('change', {bubbles: true}));
  fpSyncControls();
}
// Re-syncs everything that mirrors a value which was set from code rather than by the user.
function fpSyncControls() {
  ['fpTextColor', 'fpLabelColor', 'fpBorderColor', 'fpBoxBg'].forEach(id => {
    const inp = document.getElementById(id);
    const fill = document.getElementById(id + '_btn')?.querySelector('.cc-swatch-fill');
    if (inp && fill) fill.style.background = inp.value;
  });
  const act = document.getElementById('fpAction')?.value;
  document.querySelectorAll('#fpActionChips .sm-chip').forEach(c => c.classList.toggle('active', c.dataset.v === act));
}

// Live preview: the exact markup fpSave() would insert, shown inert inside the modal.
function fpRefreshPreview() {
  const m = document.getElementById('fieldPropsMdl');
  const host = document.getElementById('fpPreview');
  const type = m && m.dataset.type;
  if (!host || !type) return;
  const keepUid = _lastFwUid;
  let cfg = null;
  try {
    cfg = fpGatherConfig(type);
    host.innerHTML = buildFieldMarkup(cfg);
  } catch (err) { host.innerHTML = ''; }
  _lastFwUid = keepUid;
  const f = host.firstElementChild;
  if (f) ['id', 'contenteditable', 'data-fw', 'title'].forEach(a => f.removeAttribute(a));
  const t = FIELD_TYPES.find(x => x.id === type);
  const flags = [t ? t.label : 'Field'];
  if (cfg && cfg.required) flags.push('Required');
  if (cfg && cfg.readonly) flags.push('Read-only');
  if (cfg && cfg.singleUse) flags.push('Single use');
  document.getElementById('fpPreviewLabel').textContent = flags.join(' · ');
}
(function () {
  const m = document.getElementById('fieldPropsMdl');
  if (!m) return;
  let raf = 0;
  const go = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fpRefreshPreview); };
  m.addEventListener('input', go);
  m.addEventListener('change', go);
})();

function fpSave() {
  const type = document.getElementById('fieldPropsMdl').dataset.type;
  const cfg = fpGatherConfig(type);
  if (fpEditTarget) {
    const oldCfg = _fwGetCfg(fpEditTarget);
    // Once a single-use field has been clicked/chosen, re-opening its
    // Field Properties to tweak something else must not silently unlock
    // it again — carry the used flag forward regardless of what the
    // Single Use checkbox is set to right now.
    if (oldCfg.usedOnce) cfg.usedOnce = true;
  }
  const html = buildFieldMarkup(cfg);
  let newEl = null;

  if (fpEditTarget && fpEditTarget.parentNode) {
    const wasFree = fpEditTarget.style.position === 'absolute';
    const savedPos = wasFree ? {left: fpEditTarget.style.left, top: fpEditTarget.style.top} : null;
    const wasLocked = S.lockedFields.has(fpEditTarget);
    S.lockedFields.delete(fpEditTarget);
    if (S.selField === fpEditTarget) S.selField = null;
    fpEditTarget.outerHTML = html;
    newEl = document.getElementById(_lastFwUid);
    if (newEl && savedPos) {
      // Keep the field at the same spot on the page, but let its size
      // recompute from the (possibly just-changed) width/height/content —
      // pinning the old pixel width here is what silently blocked edits
      // to the answer size from ever showing up.
      newEl.style.position = 'absolute';
      newEl.style.left = savedPos.left; newEl.style.top = savedPos.top;
      newEl.style.zIndex = '1000'; newEl.style.margin = '0';
    }
    if (newEl && wasLocked) { S.lockedFields.add(newEl); newEl.classList.add('fw-locked'); }
  } else {
    const dest = (fpTargetPage && fpTargetPage.querySelector('.page-content')) || getCurrentPageEl()?.querySelector('.page-content');
    if (dest) {
      dest.focus();
      const sel = window.getSelection();
      if (fpSavedRange && dest.contains(fpSavedRange.commonAncestorContainer)) { sel.removeAllRanges(); sel.addRange(fpSavedRange); }
      else { const r = document.createRange(); r.selectNodeContents(dest); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); }
      document.execCommand('insertHTML', false, html);
      newEl = document.getElementById(_lastFwUid);
    }
  }
  if (newEl) { wireFormField(newEl); _fwApplyExactSize(newEl); }
  checkContent(); scheduleAutoSave();
  closeMdl('fieldPropsMdl');
  showToast('Field inserted', 'success');
}

function editFormField(el) {
  const cfg = JSON.parse(decodeURIComponent(el.dataset.fw || '%7B%7D'));
  openFieldPropsModal(cfg.type, el);
}
document.addEventListener('dblclick', (e) => {
  const f = e.target.closest && e.target.closest('.fw-field');
  if (f) { e.preventDefault(); editFormField(f); }
});

/* ═══════════════════════════════════════════════════════
   FORM FIELDS — free positioning (drag like an image) +
   hold/right-click context popup (Edit, Lock, Delete)
═══════════════════════════════════════════════════════ */
let _fwPopupTarget = null;

function _fwExecuteAction(field) {
  const cfg = _fwGetCfg(field);
  const action = String(cfg.action || '').toLowerCase();
  if (!['actionbutton','button','submitbutton','resetbutton','printbutton'].includes(String(cfg.type||'').toLowerCase())) return;
  if (cfg.singleUse && cfg.usedOnce) return; // single-use button already fired — stays locked
  if (action === 'page') {
    const n = Math.max(1, parseInt(cfg.actionPage,10) || 1);
    const page = getPageElByIndex(n);
    if (page) {
      page.scrollIntoView({behavior:'smooth', block:'start'});
      S.currentContextPage = page;
      if (typeof updatePageIndicator === 'function') updatePageIndicator();
    } else showToast('Page '+n+' does not exist','error');
  } else if (action === 'url') {
    const url=String(cfg.actionValue||'').trim();
    if (url) window.open(url,'_blank','noopener');
  } else if (action === 'js') {
    try { Function(String(cfg.actionValue||''))(); } catch(e) { showToast('Button JavaScript error','error'); }
  } else if (action === 'reset') {
    document.querySelectorAll('#editorArea .fw-field').forEach(f=>{
      const c=_fwGetCfg(f), ctrl=f.querySelector('.fw-live-ctrl');
      if (!ctrl) return;
      if (ctrl.type==='checkbox') ctrl.checked=!!c.defaultValue;
      else if (ctrl.tagName==='SELECT') { [...ctrl.options].forEach(o=>o.selected=(o.value===String(c.defaultValue||''))); }
      else ctrl.value=c.defaultValue||'';
    });
    scheduleAutoSave();
  } else if (action === 'print') {
    window.print();
  }
  if (cfg.singleUse && !cfg.usedOnce) {
    // First click on a single-use button: lock it so it can never be
    // triggered again, instead of leaving it live and clickable.
    cfg.usedOnce = true;
    _fwEncodeCfg(field, cfg);
    field.classList.add('fw-used-locked');
    const btn = field.querySelector('.fw-action-control');
    if (btn) btn.disabled = true;
    scheduleAutoSave();
  }
}

/* Keep every form-field answer area synchronized with its saved width/height.
   Some editor operations re-wrap/reflow .fw-ctrl elements after insertion. */
function _fwApplyExactSize(field) {
  if (!field || !field.isConnected) return;
  const cfg = _fwGetCfg(field);
  const ctrl = field.querySelector(':scope > .fw-ctrl');
  if (!ctrl) return;
  const w = parseInt(cfg.width, 10);
  const h = parseInt(cfg.height, 10);
  ctrl.style.display = 'inline-flex';
  ctrl.style.boxSizing = 'border-box';
  ctrl.style.flex = '0 0 auto';
  if (Number.isFinite(w) && w > 0) ctrl.style.setProperty('width', w + 'px', 'important');
  else ctrl.style.removeProperty('width');
  if (Number.isFinite(h) && h > 0) ctrl.style.setProperty('height', h + 'px', 'important');
  else ctrl.style.removeProperty('height');

  const live = ctrl.querySelector('.fw-live-ctrl');
  if (live) {
    live.style.setProperty('width', '100%', 'important');
    if (Number.isFinite(h) && h > 0) live.style.setProperty('height', '100%', 'important');
    else live.style.removeProperty('height');
    live.style.setProperty('min-width', '0', 'important');
    live.style.setProperty('min-height', '0', 'important');
    live.style.boxSizing = 'border-box';
  }
  const lines = Math.max(1, parseInt(cfg.lines,10) || 4);
  if (live && live.tagName === 'TEXTAREA') live.rows = lines;
}

function _fwApplyAllSizes() {
  document.querySelectorAll('#editorArea .fw-field').forEach(_fwApplyExactSize);
}
let _fwSizeObserver = null;
function _fwStartSizeWatcher() {
  if (_fwSizeObserver) return;
  const root = document.getElementById('editorArea');
  if (!root) return;
  _fwSizeObserver = new MutationObserver(() => {
    // Defer so DOM replacements from the editor finish first.
    requestAnimationFrame(_fwApplyAllSizes);
  });
  _fwSizeObserver.observe(root, {subtree:true, childList:true, attributes:true, attributeFilter:['style','data-fw','class']});
  setInterval(_fwApplyAllSizes, 250);
  requestAnimationFrame(_fwApplyAllSizes);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _fwStartSizeWatcher);
else _fwStartSizeWatcher();

function wireFormField(field) {
  if (!field || field._fwBound) return;
  field._fwBound = true;
  field.addEventListener('mousedown', e => {
    if (S.lockedFields.has(field)) return;
    if (e.target.closest('.fw-live-ctrl,.fw-sign-canvas,.fw-mini-btn,.fw-dsig-btn')) return;
    startFieldDrag(e, field);
  });
  field.addEventListener('touchstart', e => {
    clearTimeout(_tpHoldTimer);
    const t = e.touches[0];
    _tpHoldTimer = setTimeout(() => { e.preventDefault(); showFieldPopup(field, t.clientX, t.clientY - 10); }, 500);
    if (!S.lockedFields.has(field) && !e.target.closest('.fw-live-ctrl,.fw-sign-canvas,.fw-mini-btn,.fw-dsig-btn')) startFieldDrag(e, field);
  }, {passive:false});
  field.addEventListener('touchend', () => clearTimeout(_tpHoldTimer));
  field.addEventListener('touchmove', () => clearTimeout(_tpHoldTimer));
  field.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); showFieldPopup(field, e.clientX, e.clientY); });
  field.addEventListener('click', e => {
    if (field._fwDragged) { field._fwDragged = false; e.preventDefault(); e.stopPropagation(); return; }
    if (e.target.closest('.fw-action-control')) { e.preventDefault(); e.stopPropagation(); _fwExecuteAction(field); return; }
    if (e.target.closest('.fw-live-ctrl,.fw-sign-canvas,.fw-mini-btn,.fw-dsig-btn')) return;
    e.stopPropagation(); pickField(field);
  });
  if (['checkbox','radio'].includes(_fwGetCfg(field).type)) _fwWireChoices(field, _fwGetCfg(field));
  if (['dropdown','combobox','listbox','multiselect'].includes(_fwGetCfg(field).type)) _fwWireSelect(field, _fwGetCfg(field));
  _fwWireAdvanced(field, _fwGetCfg(field));
}

function pickField(field) {
  if (S.selField && S.selField !== field) S.selField.classList.remove('selected');
  S.selField = field;
  field.classList.add('selected');
}
function depickField() {
  if (S.selField) { S.selField.classList.remove('selected'); S.selField = null; }
}

function startFieldDrag(e, field) {
  const isActionPress = !!(e.target && e.target.closest && e.target.closest('.fw-action-control'));
  if (!isActionPress) e.preventDefault();
  e.stopPropagation();
  field._fwDragged = false;
  pickField(field);
  S.isDragging = true;
  const t = e.touches ? e.touches[0] : e;
  const z0 = (S.zoom || 100) / 100;
  let pageContent = field.closest('.page-content');
  const startRect = pageContent.getBoundingClientRect();
  let ol, ot;
  if (field.style.position === 'absolute') {
    // Already free-positioned: its style values are the true local coords.
    // Re-deriving them from the zoomed bounding rect is what made the field
    // creep upward a little on every grab.
    ol = parseFloat(field.style.left) || 0;
    ot = parseFloat(field.style.top) || 0;
  } else {
    field.style.width = field.offsetWidth + 'px';
    const fRect = field.getBoundingClientRect();
    ol = (fRect.left - startRect.left) / z0;
    ot = (fRect.top - startRect.top) / z0;
  }
  S.dx = {sx: t.clientX, sy: t.clientY, ol, ot};
  field.style.position = 'absolute'; field.style.left = ol + 'px'; field.style.top = ot + 'px'; field.style.zIndex = '1000'; field.style.margin = '0';
  const move = ev => {
    if (!S.isDragging) return; ev.preventDefault();
    const z = (S.zoom || 100) / 100;
    const t2 = ev.touches ? ev.touches[0] : ev;
    const dxScreen = t2.clientX - S.dx.sx, dyScreen = t2.clientY - S.dx.sy;
    if (Math.abs(dxScreen) > 4 || Math.abs(dyScreen) > 4) field._fwDragged = true;
    if (!field._fwDragged) return;
    const prevPE = field.style.pointerEvents;
    field.style.pointerEvents = 'none';
    const under = document.elementFromPoint(t2.clientX, t2.clientY);
    field.style.pointerEvents = prevPE;
    const nextPage = scPageContentAt(t2.clientX, t2.clientY) || under?.closest?.('.page-content');
    if (nextPage && nextPage !== pageContent) {
      const curRect = pageContent.getBoundingClientRect();
      const absLeft = curRect.left + (S.dx.ol * z) + dxScreen;
      const absTop = curRect.top + (S.dx.ot * z) + dyScreen;
      nextPage.appendChild(field);
      pageContent = nextPage;
      const newr = nextPage.getBoundingClientRect();
      S.dx.ol = (absLeft - newr.left) / z; S.dx.ot = (absTop - newr.top) / z; S.dx.sx = t2.clientX; S.dx.sy = t2.clientY;
      field.style.left = S.dx.ol + 'px'; field.style.top = S.dx.ot + 'px';
      return;
    }
    field.style.left = (S.dx.ol + dxScreen / z) + 'px'; field.style.top = (S.dx.ot + dyScreen / z) + 'px';
  };
  const end = () => {
    S.isDragging = false;
    document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', end); document.removeEventListener('touchmove', move); document.removeEventListener('touchend', end);
    checkContent(); scheduleAutoSave();
  };
  document.addEventListener('mousemove', move); document.addEventListener('mouseup', end); document.addEventListener('touchmove', move, {passive:false}); document.addEventListener('touchend', end);
}

function showFieldPopup(field, x, y) {
  _fwPopupTarget = field;
  const pop = document.getElementById('formFieldPopup');
  const isLocked = S.lockedFields.has(field);
  const lockBtn = document.getElementById('fwLockBtn');
  const delBtn = document.getElementById('fwDeleteBtn');
  lockBtn.innerHTML = `<span class="material-symbols-outlined">${isLocked ? 'lock_open' : 'lock'}</span>${isLocked ? 'Unlock' : 'Lock'}`;
  delBtn.style.opacity = isLocked ? '0.4' : '1';
  delBtn.style.pointerEvents = isLocked ? 'none' : 'auto';
  pop.classList.add('open');
  positionPopup(pop, x, y);
}
function hideFieldPopup() {
  const p = document.getElementById('formFieldPopup');
  if (p) p.classList.remove('open', 'bottom-sheet');
  hideMobileSheetBackdrop();
  _fwPopupTarget = null;
}

function toggleFieldLock() {
  const field = _fwPopupTarget;
  if (!field) return;
  if (S.lockedFields.has(field)) {
    S.lockedFields.delete(field);
    field.classList.remove('fw-locked');
    showToast('Field unlocked', 'info');
  } else {
    S.lockedFields.add(field);
    field.classList.add('fw-locked');
    showToast('Field locked', 'info');
  }
  hideFieldPopup();
}

function formFieldPopupDelete() {
  if (!_fwPopupTarget) return;
  if (S.lockedFields.has(_fwPopupTarget)) { showToast('Field is locked — unlock first', 'error'); return; }
  S.lockedFields.delete(_fwPopupTarget);
  _fwPopupTarget.remove();
  checkContent();
  hideFieldPopup();
  depickField();
}

function formFieldPopupEdit() {
  if (!_fwPopupTarget) return;
  const field = _fwPopupTarget;
  hideFieldPopup();
  editFormField(field);
}

// Sync both the heading label and font-size input whenever selection changes
document.addEventListener('selectionchange', () => {
  // Interacting with the size/format-block toolbar controls themselves fires
  // a selectionchange (focus leaves the editor), which would otherwise stomp
  // the value the user is trying to set. Ignore those.
  const active = document.activeElement;
  if (active && active.id === 'fontSize') return;

  // Applying a font-size wraps text in a new span, which itself fires an
  // async selectionchange as the browser's selection re-settles — often
  // onto the generic editor container rather than the styled text. Ignore
  // that self-inflicted noise so it can't stomp the value we just set.
  if (_fsApplying) return;

  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  let node = sel.getRangeAt(0).startContainer;
  if (node.nodeType === 3) node = node.parentElement;
  if (!node) return;

  // Ignore selection changes that land outside the editable page content
  // (e.g. the browser collapsing selection onto a toolbar/wrapper element) —
  // keep showing the last real value instead of syncing to unrelated markup.
  if (!node.closest('.page-content[contenteditable="true"]')) return;

  // A genuine move away from the span we were resizing — stop tracking it.
  if (_fsActiveSpan && node !== _fsActiveSpan && !_fsActiveSpan.contains(node)) {
    _fsActiveSpan = null;
  }

  // --- Heading label ---
  const block = node.closest('h1,h2,h3,h4,h5,h6,blockquote,pre,p');
  const tagMap = {H1:'Heading 1',H2:'Heading 2',H3:'Heading 3',H4:'Heading 4',H5:'Heading 5',H6:'Heading 6',P:'Paragraph',BLOCKQUOTE:'Blockquote',PRE:'Preformatted'};
  const lblEl = document.getElementById('formatBlockLabel');
  if (lblEl) lblEl.textContent = block ? (tagMap[block.tagName] || 'Paragraph') : 'Paragraph';

  // --- Font size input ---
  const fsSrc = node.closest('[style*="font-size"]') || block || node;
  const fs = fsSrc ? parseInt(getComputedStyle(fsSrc).fontSize) : NaN;
  const szEl = document.getElementById('fontSize');
  if (szEl && !isNaN(fs)) szEl.value = _pxToPt(fs);
});

/* ═══════════════════════════════════════════════════════
   INDENT POPUP
═══════════════════════════════════════════════════════ */
let _indentSavedRange = null;

function openIndentPopup(e) {
  e.stopPropagation();
  // Save selection BEFORE the popup steals focus
  const sel = window.getSelection();
  _indentSavedRange = (sel && sel.rangeCount) ? sel.getRangeAt(0).cloneRange() : null;
  const popup = document.getElementById('indentPopup');
  popup.style.display = 'block';
  const r = e.target.closest('.cpp-btn').getBoundingClientRect();
  popup.style.left = r.left + 'px';
  popup.style.top = (r.bottom + 6) + 'px';
  requestAnimationFrame(() => {
    const pr = popup.getBoundingClientRect();
    if (pr.right > window.innerWidth - 8) popup.style.left = Math.max(4, window.innerWidth - pr.width - 8) + 'px';
    if (pr.bottom > window.innerHeight - 8) popup.style.top = Math.max(4, r.top - pr.height - 6) + 'px';
  });
  setTimeout(() => {
    const close = (ev) => {
      if (!popup.contains(ev.target)) {
        popup.style.display = 'none';
        document.removeEventListener('mousedown', close);
      }
    };
    document.addEventListener('mousedown', close);
  }, 10);
}

function applyIndentStyle(style) {
  document.getElementById('indentPopup').style.display = 'none';
  // Restore saved selection (popup click steals focus)
  const range = _indentSavedRange;
  if (!range) return;
  try {
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  } catch(e) {}
  let block = range.startContainer;
  while (block && block.nodeType !== 1) block = block.parentNode;
  while (block && block.classList && !block.classList.contains('page-content') &&
         !['P','H1','H2','H3','H4','H5','H6','DIV','LI'].includes(block.tagName)) {
    block = block.parentNode;
  }
  if (!block || block.classList && block.classList.contains('page-content')) return;

  // Clear previous indent styles
  block.style.textIndent = '';
  block.style.paddingLeft = '';
  block.style.marginLeft = '';
  // Remove any bullet markers inserted
  if (block._indentMarker) { block._indentMarker.remove(); delete block._indentMarker; }

  switch(style) {
    case 'firstline':
      block.style.textIndent = '2em';
      break;
    case 'hanging':
      block.style.textIndent = '-2em';
      block.style.paddingLeft = '2em';
      break;
    case 'triangle-out': {
      block.style.paddingLeft = '2em';
      const m = document.createElement('span');
      m.style.cssText = 'display:inline-block;width:0;height:0;border-top:6px solid transparent;border-bottom:6px solid transparent;border-left:10px solid var(--ui-link);margin-right:6px;vertical-align:middle;';
      block.insertBefore(m, block.firstChild);
      block._indentMarker = m;
      break;
    }
    case 'circle-out': {
      block.style.paddingLeft = '2em';
      const m = document.createElement('span');
      m.style.cssText = 'display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--ui-accent);margin-right:6px;vertical-align:middle;';
      block.insertBefore(m, block.firstChild);
      block._indentMarker = m;
      break;
    }
    case 'triangle-in': {
      block.style.paddingLeft = '2em';
      const m = document.createElement('span');
      m.style.cssText = 'display:inline-block;width:0;height:0;border-top:6px solid transparent;border-bottom:6px solid transparent;border-right:10px solid var(--ui-link);margin-right:6px;vertical-align:middle;';
      block.insertBefore(m, block.firstChild);
      block._indentMarker = m;
      break;
    }
    case 'circle-in': {
      block.style.paddingLeft = '2em';
      const m = document.createElement('span');
      m.style.cssText = 'display:inline-block;width:10px;height:10px;border-radius:50%;border:2px solid var(--ui-link);margin-right:6px;vertical-align:middle;';
      block.insertBefore(m, block.firstChild);
      block._indentMarker = m;
      break;
    }
  }
  scheduleAutoSave();
}

/* ═══════════════════════════════════════════════════════
   FONT CHOOSER TABS + STYLES + ONLINE FONTS
═══════════════════════════════════════════════════════ */
let _fcTextStyles = null;      // loaded text styles
let _fcOnlineFonts = null;     // all online fonts from textfonts.txt
let _fcPinnedFonts = new Set(JSON.parse(localStorage.getItem('sc_pinned_fonts') || '[]'));
let _fcLoadedOnlineFonts = new Set(JSON.parse(localStorage.getItem('sc_loaded_online_fonts') || '[]'));
let _fcFancyFonts = null;      // loaded fancy (unicode) fonts from ffonts.json

function switchFcTab(tab) {
  // Hide all panels
  const panels = {
    fonts: document.getElementById('fcPanelFontsWrap'),
    styles: document.getElementById('fcPanelStyles'),
    online: document.getElementById('fcPanelOnlineWrap'),
    fancy: document.getElementById('fcPanelFancyWrap'),
  };
  Object.entries(panels).forEach(([t, el]) => {
    if (!el) return;
    if (t === tab) {
      el.style.display = (t === 'fonts' || t === 'online' || t === 'fancy') ? 'flex' : '';
      el.style.flexDirection = 'column';
      el.style.flex = '1';
      el.style.overflow = (t === 'styles') ? 'auto' : 'hidden';
      el.style.minHeight = '0';
    } else {
      el.style.display = 'none';
    }
  });
  ['fonts','styles','online','fancy'].forEach(t => {
    const btn = document.getElementById('fcTab' + t.charAt(0).toUpperCase() + t.slice(1));
    if (btn) {
      btn.style.borderBottomColor = t === tab ? 'var(--ui-link)' : 'transparent';
      btn.style.color = t === tab ? 'var(--ui-link)' : '#888';
    }
  });
  const uploadRow = document.getElementById('fcUploadRow');
  if (uploadRow) uploadRow.style.display = tab === 'fonts' ? '' : 'none';

  if (tab === 'styles' && !_fcTextStyles) loadFcStyles();
  if (tab === 'online' && !_fcOnlineFonts) loadFcOnlineFonts();
  if (tab === 'fancy' && !_fcFancyFonts) loadFcFancyFonts();
}

async function loadFcStyles() {
  try {
    const resp = await fetch('https://mahi902.github.io/Oryn/textstyles.json');
    _fcTextStyles = await resp.json();
    // Load Google Fonts for all styles
    const families = [...new Set(_fcTextStyles.map(s => s.font).filter(Boolean))];
    families.forEach(f => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f).replace(/%20/g,'+')}:wght@400;700&display=swap`;
      document.head.appendChild(link);
    });
    renderFcStyles();
  } catch(e) {
    document.getElementById('fcStylesList').innerHTML = '<div style="text-align:center;padding:16px;color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)));font-size:13px">Failed to load styles</div>';
  }
}

function renderFcStyles() {
  const container = document.getElementById('fcStylesList');
  if (!_fcTextStyles || !container) return;
  container.innerHTML = '';
  _fcTextStyles.forEach((style, i) => {
    const item = document.createElement('div');
    item.className = 'fc-style-item';
    const previewStyle = [
      style.font ? `font-family:'${style.font}',sans-serif` : '',
      style.size ? `font-size:${style.size}px` : 'font-size:16px',
      style.bold ? 'font-weight:700' : '',
      style.italic ? 'font-style:italic' : '',
      style.underline ? 'text-decoration:underline' : '',
      style.strikethrough ? 'text-decoration:line-through' : '',
      style.color ? `color:${style.color}` : '',
      style.highlight ? `background:${style.highlight}` : '',
    ].filter(Boolean).join(';');
    item.innerHTML = `
      <div class="fc-style-preview">
        <div class="fc-style-name">${escHtml(style.name || 'Style ' + (i+1))}</div>
        <div style="${previewStyle};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">The quick brown fox</div>
      </div>`;
    item.onclick = () => applyFcStyle(style);
    container.appendChild(item);
  });
}

function applyFcStyle(style) {
  // Load the Google Font first if needed
  if (style.font) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(style.font).replace(/%20/g,'+')}:wght@400;700&display=swap`;
    document.head.appendChild(link);
  }
  // Apply to selection or document
  const family = style.font || '';
  if (FC.scope === 'selection' && FC.savedRange && !FC.savedRange.collapsed) {
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(FC.savedRange);
    // Build a style object and walk text nodes to apply
    const styleProps = {};
    if (family) styleProps.fontFamily = `'${family}', sans-serif`;
    if (style.size) styleProps.fontSize = style.size + 'px';
    if (style.bold) styleProps.fontWeight = '700';
    if (style.italic) styleProps.fontStyle = 'italic';
    if (style.color) styleProps.color = style.color;
    if (style.highlight) styleProps.background = style.highlight;
    const textDec = [];
    if (style.underline) textDec.push('underline');
    if (style.strikethrough) textDec.push('line-through');
    if (textDec.length) styleProps.textDecoration = textDec.join(' ');

    // Use tree-walk for each prop (multi-prop: wrap once with all)
    const range = FC.savedRange;
    if (!range.collapsed) {
      const textNodes = [];
      const root = range.commonAncestorContainer;
      const walker = document.createTreeWalker(
        root.nodeType === 3 ? root.parentNode : root,
        NodeFilter.SHOW_TEXT,
        { acceptNode: n => range.intersectsNode(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT }
      );
      let wn;
      while ((wn = walker.nextNode())) textNodes.push(wn);
      textNodes.forEach(tn => {
        let start = 0, end = tn.length;
        if (tn === range.startContainer) start = range.startOffset;
        if (tn === range.endContainer)   end   = range.endOffset;
        if (start >= end) return;
        if (start > 0) { tn = tn.splitText(start); end -= start; }
        if (end < tn.length) tn.splitText(end);
        const span = document.createElement('span');
        Object.assign(span.style, styleProps);
        tn.parentNode.insertBefore(span, tn);
        span.appendChild(tn);
      });
    }
  } else {
    // Apply to whole document
    if (family) {
      S.font = family;
      document.getElementById('selectedFont').textContent = family;
      document.querySelectorAll('#editorArea .page-content').forEach(p => p.style.fontFamily = `'${family}', sans-serif`);
    }
    if (style.size) document.querySelectorAll('#editorArea .page-content').forEach(p => p.style.fontSize = style.size + 'px');
  }
  closeFontChooser();
  showToast(`Style "${style.name}" applied`, 'success');
}

async function loadFcOnlineFonts() {
  try {
    const resp = await fetch('https://mahi902.github.io/Oryn/textfonts.txt');
    const text = await resp.text();
    _fcOnlineFonts = text.split('\n').map(l => l.trim()).filter(Boolean);
    // Auto-load pinned fonts
    await loadPinnedOnlineFonts();
    renderFcOnlineFonts();
  } catch(e) {
    document.getElementById('fcOnlineFontsList').innerHTML = '<div style="text-align:center;padding:16px;color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)));font-size:13px">Failed to load online fonts</div>';
  }
}

/* ═══════════════════════════════════════════════════════
   FANCY FONTS — unicode look-alike character substitution
   (𝕕𝕠𝕦𝕓𝕝𝕖-𝕤𝕥𝕣𝕦𝕔𝕜, 𝓼𝓬𝓻𝓲𝓹𝓽, etc). Loaded from ffonts.json:
   [{ name:"𝔻𝕠𝕦𝕓𝕝𝕖-𝕤𝕥𝕣𝕦𝕔𝕜", base:"a,b,c,...", fancy:"𝕒,𝕓,𝕔,..." }, ...]
   Unlike regular/online fonts (a CSS font-family), these swap the
   actual characters, so they apply the same everywhere the text
   goes — other apps, exports, PDFs — not just inside this editor.
═══════════════════════════════════════════════════════ */
async function loadFcFancyFonts() {
  const custom = _fcLoadPersistedCustomFonts();
  try {
    const resp = await fetch('https://mahi902.github.io/Oryn/ffonts.json');
    const base = await resp.json();
    const baseNames = new Set(base.map(f => f.name));
    _fcFancyFonts = base.concat(custom.filter(f => !baseNames.has(f.name)));
    renderFcFancyFonts();
  } catch(e) {
    if (custom.length) {
      _fcFancyFonts = custom;
      renderFcFancyFonts();
    } else {
      const list = document.getElementById('fcFancyFontsList');
      if (list) list.innerHTML = '<div style="text-align:center;padding:16px;color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)));font-size:13px">Failed to load fancy fonts</div>';
    }
  }
}

function _fcBuildFancyMap(fontDef) {
  if (fontDef._map) return fontDef._map;
  const bases  = String(fontDef.base  || '').split(',').map(s => s.trim());
  const fancies = String(fontDef.fancy || '').split(',').map(s => s.trim());
  const map = new Map();
  bases.forEach((b, i) => { if (b && fancies[i]) map.set(b, fancies[i]); });
  fontDef._map = map; // cache on the def so repeated use/preview is instant
  return map;
}

function fcFancyTransform(text, map) {
  return [...text].map(ch => map.get(ch) || map.get(ch.toLowerCase()) || ch).join('');
}

function renderFcFancyFonts() {
  const container = document.getElementById('fcFancyFontsList');
  if (!_fcFancyFonts || !container) return;
  container.innerHTML = '';
  _fcFancyFonts.forEach((fontDef, i) => {
    const map = _fcBuildFancyMap(fontDef);
    const item = document.createElement('div');
    item.className = 'fc-style-item';
    item.dataset.name = (fontDef.name || '').toLowerCase();
    const sample = fcFancyTransform('The quick brown fox', map);
    item.innerHTML = `
      <div class="fc-style-preview">
        <div class="fc-style-name">${escHtml(fontDef.name || 'Fancy ' + (i+1))}</div>
        <div style="font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escHtml(sample)}</div>
      </div>`;
    item.onclick = () => fcApplyFancyFont(fontDef);
    container.appendChild(item);
  });
}

function filterFcFancyFonts(query) {
  const list = document.getElementById('fcFancyFontsList');
  if (!list) return;
  const q = query.trim().toLowerCase();
  list.querySelectorAll('.fc-style-item').forEach(item => {
    item.style.display = (!q || (item.dataset.name || '').includes(q)) ? '' : 'none';
  });
}

/* Find the "true" original text behind a text node: if it (or its exact
   parent span) was already fancified, pull the stored base back out
   instead of transforming the already-fancy glyphs a second time. */
function _fcGetBaseForNode(tn) {
  const parent = tn.parentElement;
  if (parent && parent.classList && parent.classList.contains('fc-fancy-text') &&
      parent.hasAttribute('data-fc-base') && parent.textContent === tn.data) {
    return parent.getAttribute('data-fc-base');
  }
  return tn.data;
}

function fcApplyFancyFont(fontDef) {
  const map = _fcBuildFancyMap(fontDef);
  if (FC.scope === 'selection' && FC.savedRange && !FC.savedRange.collapsed) {
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(FC.savedRange);
    const range = FC.savedRange;
    // Walk every text node touched by the selection and recover each one's
    // true base characters (not whatever fancy glyphs are currently shown).
    const root = range.commonAncestorContainer;
    const walker = document.createTreeWalker(
      root.nodeType === 3 ? root.parentNode : root,
      NodeFilter.SHOW_TEXT,
      { acceptNode: n => range.intersectsNode(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT }
    );
    const nodes = [];
    let wn;
    while ((wn = walker.nextNode())) nodes.push(wn);
    let baseText = '';
    nodes.forEach(tn => {
      let start = 0, end = tn.length;
      if (tn === range.startContainer) start = range.startOffset;
      if (tn === range.endContainer)   end   = range.endOffset;
      if (start >= end) return;
      baseText += _fcGetBaseForNode(tn).slice(start, end);
    });
    const transformed = fcFancyTransform(baseText, map);
    range.deleteContents();
    const span = document.createElement('span');
    span.className = 'fc-fancy-text';
    span.setAttribute('data-fc-base', baseText);
    span.textContent = transformed;
    range.insertNode(span);
    sel.removeAllRanges();
  } else {
    // Whole document: walk every text node on every page, recover each
    // one's base characters, and re-wrap with the new font's glyphs.
    document.querySelectorAll('#editorArea .page-content').forEach(page => {
      const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT, null);
      const nodes = [];
      let n;
      while ((n = walker.nextNode())) nodes.push(n);
      nodes.forEach(tn => {
        if (!tn.data) return;
        const parent = tn.parentElement;
        const oldSpan = (parent && parent.classList && parent.classList.contains('fc-fancy-text') &&
                          parent.hasAttribute('data-fc-base') && parent.textContent === tn.data) ? parent : null;
        const base = _fcGetBaseForNode(tn);
        const span = document.createElement('span');
        span.className = 'fc-fancy-text';
        span.setAttribute('data-fc-base', base);
        span.textContent = fcFancyTransform(base, map);
        if (oldSpan) oldSpan.replaceWith(span);
        else tn.parentNode.replaceChild(span, tn);
      });
    });
  }
  closeFontChooser();
  scheduleAutoSave();
  showToast(`"${fontDef.name}" applied`, 'success');
}

/* ── Custom Fancy Fonts: load your own {name,base,fancy} JSON, either by
   URL or by uploading a file (revealed by swiping the URL bar). Custom
   fonts persist in localStorage so they're still there next visit. ── */
function _fcNormalizeFancyList(raw) {
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter(f => f && f.name && f.base && f.fancy).map(f => ({ name: String(f.name), base: String(f.base), fancy: String(f.fancy) }));
}

function _fcLoadPersistedCustomFonts() {
  try { return JSON.parse(localStorage.getItem('sc_custom_fancy_fonts') || '[]'); }
  catch { return []; }
}

function _fcAddCustomFonts(newFonts, sourceLabel) {
  const valid = _fcNormalizeFancyList(newFonts);
  if (!valid.length) { showToast('No valid fancy fonts found in that JSON', 'warning'); return; }
  if (!_fcFancyFonts) _fcFancyFonts = [];
  const existingNames = new Set(_fcFancyFonts.map(f => f.name));
  const added = valid.filter(f => !existingNames.has(f.name));
  _fcFancyFonts.push(...added);
  const persisted = _fcLoadPersistedCustomFonts();
  const persistedNames = new Set(persisted.map(f => f.name));
  added.forEach(f => { if (!persistedNames.has(f.name)) persisted.push(f); });
  localStorage.setItem('sc_custom_fancy_fonts', JSON.stringify(persisted));
  renderFcFancyFonts();
  showToast(added.length ? `${added.length} fancy font${added.length===1?'':'s'} added${sourceLabel ? ' from ' + sourceLabel : ''}` : 'Already added', added.length ? 'success' : 'info');
}

async function loadFcFancyCustomUrl() {
  const inp = document.getElementById('fcFancyUrlInp');
  if (!inp) return;
  const url = inp.value.trim();
  if (!url) { showToast('Enter a fancy fonts JSON URL', 'warning'); return; }
  const btn = document.getElementById('fcFancyUrlBtn');
  if (btn) { btn.textContent = '…'; btn.disabled = true; }
  try {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error('Request failed');
    const data = await resp.json();
    _fcAddCustomFonts(data, 'URL');
    inp.value = '';
  } catch (e) {
    showToast('Could not load that JSON URL', 'error');
  } finally {
    if (btn) { btn.textContent = 'Load'; btn.disabled = false; }
  }
}

function handleFcFancyJsonUpload(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      _fcAddCustomFonts(data, file.name);
    } catch (e) {
      showToast('That file isn\'t valid JSON', 'error');
    }
  };
  reader.onerror = () => showToast('Could not read that file', 'error');
  reader.readAsText(file);
  input.value = '';
  // Snap the swipe row back closed after upload
  _fcCloseSwipeReveal();
}

/* Swipe-to-reveal binder: drag the front row left to reveal the hidden
   "Upload JSON" action behind it, like a mobile list-item swipe action. */
let _fcSwipeState = null;
function bindFcSwipeReveal(wrapId, frontId, revealSel, handleSel) {
  function bind() {
    const wrap = document.getElementById(wrapId);
    const front = document.getElementById(frontId);
    if (!wrap || !front) { setTimeout(bind, 300); return; }
    const reveal = wrap.querySelector(revealSel);
    const handle = handleSel ? front.querySelector(handleSel) : front;
    if (!reveal || !handle) { setTimeout(bind, 300); return; }
    let startX = 0, baseX = 0, dragging = false, open = false;
    const maxReveal = () => Math.min(reveal.scrollWidth + 14, 170);
    const setX = (x) => { front.style.transform = `translateX(${x}px)`; };
    const start = (x) => { startX = x; baseX = open ? -maxReveal() : 0; dragging = true; front.classList.add('dragging'); };
    const move = (x) => {
      if (!dragging) return;
      const dx = Math.min(0, Math.max(-maxReveal(), baseX + (x - startX)));
      setX(dx);
    };
    const end = (x) => {
      if (!dragging) return;
      dragging = false;
      front.classList.remove('dragging');
      const dx = Math.min(0, Math.max(-maxReveal(), baseX + (x - startX)));
      if (dx < -maxReveal() / 2) { setX(-maxReveal()); open = true; }
      else { setX(0); open = false; }
    };
    // Drag can only be started from the chevron handle — the input and Load
    // button underneath stay normally clickable/focusable at all times.
    handle.addEventListener('touchstart', e => start(e.touches[0].clientX), { passive: true });
    handle.addEventListener('mousedown', e => { start(e.clientX); e.preventDefault(); });
    // Once started, track movement/release anywhere (finger/mouse can wander off the handle).
    document.addEventListener('touchmove', e => { if (dragging) move(e.touches[0].clientX); }, { passive: true });
    document.addEventListener('touchend', e => { if (dragging) end(e.changedTouches[0].clientX); });
    document.addEventListener('mousemove', e => move(e.clientX));
    document.addEventListener('mouseup', e => end(e.clientX));
    _fcSwipeState = { close: () => { setX(0); open = false; } };
  }
  bind();
}
function _fcCloseSwipeReveal() { if (_fcSwipeState) _fcSwipeState.close(); }
bindFcSwipeReveal('fcFancyUrlSwipeWrap', 'fcFancyUrlFront', '.fc-url-swipe-reveal', '.fc-url-swipe-hint');

async function loadPinnedOnlineFonts() {
  if (!_fcOnlineFonts) return;
  for (const url of _fcOnlineFonts) {
    const fontName = extractFontNameFromUrl(url);
    if (!fontName) continue;
    if (_fcPinnedFonts.has(url) || _fcLoadedOnlineFonts.has(url)) {
      await injectOnlineFontLink(url, fontName);
    }
  }
}

function extractFontNameFromUrl(url) {
  // Handle Google Fonts URLs: .../css2?family=FontName:wght@...
  try {
    const u = new URL(url);
    const family = u.searchParams.get('family');
    if (family) return family.split(':')[0].replace(/\+/g, ' ');
    // Fallback: extract from path
    const parts = u.pathname.split('/');
    return parts[parts.length - 1].split('.')[0].replace(/-/g,' ');
  } catch {
    // Plain name
    return url.split('/').pop().split('?')[0].replace(/\.(css2?|woff2?)$/, '').replace(/-/g,' ');
  }
}

async function injectOnlineFontLink(url, fontName) {
  // Build a stable ID from the font name — just injects the CSS link for preview/use
  const safeId = 'online-font-' + (fontName || '').replace(/[^a-zA-Z0-9]/g,'_');
  if (!document.getElementById(safeId)) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = url;
    link.id = safeId;
    document.head.appendChild(link);
    // Brief wait so the font starts loading and previews render
    await new Promise(r => setTimeout(r, 300));
  }
  return fontName;
}

function renderFcOnlineFonts() {
  const container = document.getElementById('fcOnlineFontsList');
  if (!_fcOnlineFonts || !container) return;
  container.innerHTML = '';
  _fcOnlineFonts.forEach((url, idx) => {
    const fontName = extractFontNameFromUrl(url);
    if (!fontName) return;
    const isPinned = _fcPinnedFonts.has(url);
    const isLoaded = _fcLoadedOnlineFonts.has(url);
    const item = document.createElement('div');
    item.className = 'fc-online-item' + (isPinned ? ' pinned' : '') + (isLoaded ? ' loaded' : '');
    item.dataset.url = url;
    item.dataset.fontname = fontName;

    const nameDiv = document.createElement('div');
    nameDiv.style.cssText = 'flex:1;min-width:0;';
    const nameEl = document.createElement('div');
    nameEl.style.cssText = `font-size:14px;color:var(--ui-text);font-family:'${fontName}',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis`;
    nameEl.textContent = fontName;
    const statusEl = document.createElement('div');
    statusEl.className = 'fc-online-status';
    statusEl.style.cssText = 'font-size:11px;color:var(--ui-muted);margin-top:2px';
    statusEl.textContent = isPinned ? 'Pinned · auto-loads' : (isLoaded ? 'Loaded' : 'Click to apply');
    nameDiv.appendChild(nameEl);
    nameDiv.appendChild(statusEl);

    const pinBtn = document.createElement('button');
    pinBtn.className = 'fc-online-pin-btn' + (isPinned ? ' pinned' : '');
    pinBtn.title = isPinned ? 'Unpin font' : 'Pin font (auto-loads next time)';
    pinBtn.innerHTML = `<span class="material-symbols-outlined" style="font-size:18px">${isPinned ? 'push_pin' : 'keep'}</span>`;
    pinBtn.onclick = (e) => { e.stopPropagation(); toggleOnlineFontPin(url, idx); };

    const delBtn = document.createElement('button');
    delBtn.className = 'fc-online-pin-btn';
    delBtn.title = 'Remove from list';
    delBtn.style.display = (isLoaded || isPinned) ? 'flex' : 'none';
    delBtn.innerHTML = `<span class="material-symbols-outlined" style="font-size:16px;color:#ccc">close</span>`;
    delBtn.onclick = (e) => {
      e.stopPropagation();
      _fcLoadedOnlineFonts.delete(url);
      _fcPinnedFonts.delete(url);
      localStorage.setItem('sc_loaded_online_fonts', JSON.stringify([..._fcLoadedOnlineFonts]));
      localStorage.setItem('sc_pinned_fonts', JSON.stringify([..._fcPinnedFonts]));
      // Remove from font list panel too
      const flist = document.getElementById('fcPanelFonts');
      if (flist) {
        const el = flist.querySelector(`.fc-font-item[data-font="${fontName}"]`);
        if (el) el.remove();
      }
      showToast(`"${fontName}" removed`, 'info');
      renderFcOnlineFonts();
    };

    item.appendChild(nameDiv);
    item.appendChild(pinBtn);
    item.appendChild(delBtn);

    item.addEventListener('click', async () => {
      if (!_fcLoadedOnlineFonts.has(url)) {
        statusEl.textContent = 'Loading…';
        await injectOnlineFontLink(url, fontName);
        addFcFontOption(fontName);
        _fcLoadedOnlineFonts.add(url);
        localStorage.setItem('sc_loaded_online_fonts', JSON.stringify([..._fcLoadedOnlineFonts]));
        item.classList.add('loaded');
        statusEl.textContent = 'Loaded';
        delBtn.style.display = 'flex';
        showToast(`Font "${fontName}" loaded`, 'success');
      }
      fcSelectFont(fontName);
    });
    container.appendChild(item);

    // Auto-inject for preview (only pinned/loaded — others lazy on click)
    if (isLoaded || isPinned) {
      injectOnlineFontLink(url, fontName).then(() => addFcFontOption(fontName));
    }
  });
}

function toggleOnlineFontPin(url, idx) {
  if (_fcPinnedFonts.has(url)) {
    _fcPinnedFonts.delete(url);
    showToast('Font unpinned', 'info');
  } else {
    _fcPinnedFonts.add(url);
    showToast('Font pinned — will auto-load next time', 'success');
    // Load it now too
    const fontName = extractFontNameFromUrl(url);
    injectOnlineFontLink(url, fontName);
    addFcFontOption(fontName);
  }
  localStorage.setItem('sc_pinned_fonts', JSON.stringify([..._fcPinnedFonts]));
  // Re-render
  renderFcOnlineFonts();
}

// Load pinned fonts on startup
(function() {
  const pinned = JSON.parse(localStorage.getItem('sc_pinned_fonts') || '[]');
  const loaded = JSON.parse(localStorage.getItem('sc_loaded_online_fonts') || '[]');
  _fcPinnedFonts = new Set(pinned);
  _fcLoadedOnlineFonts = new Set(loaded);
  // Load immediately
  [...pinned, ...loaded].forEach(url => {
    const fontName = extractFontNameFromUrl(url);
    if (!fontName) return;
    injectOnlineFontLink(url, fontName);
  });
})();

// Store font links in document (for recents, drive, template, scd)
function getImportedFontLinks() {
  const links = [];
  _fcLoadedOnlineFonts.forEach(url => links.push(url));
  _fcPinnedFonts.forEach(url => { if (!links.includes(url)) links.push(url); });
  return links;
}

/* ═══════════════════════════════════════════════════════
   FONT SELF-HEAL: scan the doc for fonts actually in use and
   auto-load any that aren't available yet.
   This is a safety net on top of the importedFontLinks restore
   in loadData(): it catches fonts referenced by inline
   font-family styles in the content (per-selection font runs,
   the document-wide font, header/footer/watermark fonts) whose
   link never made it into (or was dropped from) the saved
   importedFontLinks list — including documents saved before this
   fix, where that list could end up incomplete.
   ═══════════════════════════════════════════════════════ */
const _SC_SYSTEM_FONTS = new Set([
  'default','inherit','initial','unset','serif','sans-serif','monospace',
  'cursive','fantasy','system-ui','ui-sans-serif','ui-serif','ui-monospace',
  'arial','helvetica','helvetica neue','segoe ui','tahoma','verdana','geneva',
  'times new roman','times','georgia','courier new','courier','trebuchet ms',
  'comic sans ms','impact','calibri','cambria','consolas','lucida console',
  'lucida sans unicode','palatino linotype','book antiqua','arial black',
  'material symbols outlined','material icons','bootstrap-icons'
]);

// Fonts currently known/available to the editor by any means: embedded
// (uploaded) fonts, fonts already loaded via an online link, and anything
// that already has a matching stylesheet/@font-face tag in <head>.
function _scKnownFontNames() {
  const known = new Set();
  Object.keys(S.fonts || {}).forEach(n => known.add(n.toLowerCase()));
  (_fcLoadedOnlineFonts || new Set()).forEach(url => {
    const n = extractFontNameFromUrl(url);
    if (n) known.add(n.toLowerCase());
  });
  (_fcPinnedFonts || new Set()).forEach(url => {
    const n = extractFontNameFromUrl(url);
    if (n) known.add(n.toLowerCase());
  });
  document.querySelectorAll('link[id^="online-font-"], style[data-efont]').forEach(el => {
    const raw = el.dataset && el.dataset.efont ? el.dataset.efont
      : (el.id || '').replace(/^online-font-/, '').replace(/_/g, ' ');
    if (raw) known.add(raw.toLowerCase());
  });
  return known;
}

// Pull the primary font-family name out of a CSS font-family value,
// e.g. "'Playfair Display', serif" → "Playfair Display".
function _scPrimaryFontName(fontFamilyValue) {
  if (!fontFamilyValue) return null;
  const first = fontFamilyValue.split(',')[0].trim().replace(/^["']|["']$/g, '').trim();
  return first || null;
}

// Scan the loaded document for every font-family actually referenced,
// across content, headers/footers, watermark and page containers.
function _scCollectDocumentFontNames() {
  const names = new Set();
  const consider = (val) => {
    const name = _scPrimaryFontName(val);
    if (name && !_SC_SYSTEM_FONTS.has(name.toLowerCase())) names.add(name);
  };
  document.querySelectorAll(
    '#editorArea .page-content, #editorArea .page-content *, ' +
    '#editorArea .page-header-area, #editorArea .page-header-area *, ' +
    '#editorArea .page-footer-area, #editorArea .page-footer-area *, ' +
    '#editorArea .watermark'
  ).forEach(el => {
    if (el.style && el.style.fontFamily) consider(el.style.fontFamily);
    const fAttr = el.getAttribute && el.getAttribute('face');
    if (fAttr) consider(fAttr);
  });
  // The document-wide selected font (applied to .page-content containers).
  if (S.font && S.font !== 'Default') consider(S.font);
  return names;
}

// Best-effort auto-load of a font we don't recognise yet, via Google Fonts.
async function _scAutoLoadFont(name) {
  try {
    const url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, '+')}:wght@400;500;600;700&display=swap`;
    await injectOnlineFontLink(url, name);
    // Confirm the font actually resolved before registering it as "loaded" —
    // an unknown/misspelled name still returns a (near-empty) stylesheet.
    let resolved = true;
    if (document.fonts && document.fonts.check) {
      try { await document.fonts.load(`16px "${name}"`); resolved = document.fonts.check(`16px "${name}"`); } catch { resolved = true; }
    }
    if (!resolved) return false;
    addFcFontOption(name);
    if (!_fcLoadedOnlineFonts) _fcLoadedOnlineFonts = new Set();
    if (!_fcLoadedOnlineFonts.has(url)) {
      _fcLoadedOnlineFonts.add(url);
      localStorage.setItem('sc_loaded_online_fonts', JSON.stringify([..._fcLoadedOnlineFonts]));
    }
    return true;
  } catch {
    return false;
  }
}

// Double-checks that every font used in the currently loaded document is
// actually available, and silently auto-loads anything that's missing.
// Safe to call repeatedly — already-known fonts are skipped.
async function verifyAndAutoLoadDocumentFonts() {
  const used = _scCollectDocumentFontNames();
  if (used.size === 0) return;
  const known = _scKnownFontNames();
  const missing = [...used].filter(n => !known.has(n.toLowerCase()));
  if (missing.length === 0) return;
  let recovered = 0;
  for (const name of missing) {
    if (await _scAutoLoadFont(name)) recovered++;
  }
  if (recovered > 0 && typeof scheduleAutoSave === 'function') {
    // Persist the recovered font link(s) so they survive the next reload too.
    scheduleAutoSave();
  }
}

/* ═══════════════════════════════════════════════════════
   TEXT POPUP
═══════════════════════════════════════════════════════ */
let _tpHoldTimer = null, _hrPopupTarget = null, _imgPopupTarget = null;
let _tpPeekMode = false;

function showTextPopup(x, y) { _showTextPopupCore(x, y); aedCheckTextPopup(); }
function _showTextPopupCore(x, y) {
  const pop = document.getElementById('textPopup');
  pop.classList.add('open');
  pop.classList.remove('peek-mode');
  _tpPeekMode = false;
  // Position BELOW selection, never covering it
  const sel = window.getSelection();
  let posY = y + 18;
  if (sel && sel.rangeCount) {
    try {
      const r = sel.getRangeAt(0).getBoundingClientRect();
      if (r && r.bottom) posY = r.bottom + 10;
    } catch(e) {}
  }
  positionPopup(pop, x, posY);
  const selEl = sel && sel.rangeCount ? sel.getRangeAt(0).startContainer.parentElement : null;
  if (selEl) { const fs = parseInt(getComputedStyle(selEl).fontSize); if (!isNaN(fs)) document.getElementById('tpSizeInp').value = _pxToPt(fs); }
  checkTextPopupForLink();
  checkTextPopupSingleWord();
  ceCheckTextPopup();
  sumCheckTextPopup();
  syncSnippetButtonState();
}

function hideTextPopup() { const p=document.getElementById('textPopup'); p.classList.remove('open','bottom-sheet','peek-mode'); _tpPeekMode = false; hideMobileSheetBackdrop(); }

/* ── Continue Selection (mobile peek mode) ───────────────────────────
   Lets the user shrink the bottom-sheet down to a small pull-tab so they
   can make a fresh text selection underneath, then tap the tab to bring
   the toolbar back for the new selection. */
function continueSelectionMode() {
  const pop = document.getElementById('textPopup');
  if (!pop.classList.contains('bottom-sheet')) return;
  pop.classList.add('peek-mode');
  _tpPeekMode = true;
  hideMobileSheetBackdrop();
}

function resumeFromPeek() {
  const pop = document.getElementById('textPopup');
  pop.classList.remove('peek-mode');
  _tpPeekMode = false;
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed && sel.toString().trim()) {
    const r = sel.getRangeAt(0).getBoundingClientRect();
    showTextPopup(r.left, r.bottom - 10);
  } else {
    showMobileSheetBackdrop();
  }
}

/* ═══════════════════════════════════════════════════════
   MULTI-SNIPPET SELECTION
   "Select another snippet" captures the current text selection (up to 10
   at a time), visually marks it so it stays visible even after the user
   selects something else (the Selection API can only show one live range
   at a time), and lists every captured snippet in a floating panel where
   each one can be crossed out individually.
   ═══════════════════════════════════════════════════════ */
const SNIP = { items: [], max: 10 }; // items: [{ num, wrapper, text }]

function syncSnippetButtonState() {
  const btn = document.getElementById('tpSnippetBtn');
  const atMax = SNIP.items.length >= SNIP.max;
  if (btn) {
    btn.classList.toggle('at-max', atMax);
    btn.title = atMax ? `Maximum ${SNIP.max} snippets` : 'Select another snippet';
  }
  const toolbarAddBtn = document.getElementById('snippetToolbarAddBtn');
  if (toolbarAddBtn) {
    toolbarAddBtn.classList.toggle('at-max', atMax);
    toolbarAddBtn.title = atMax ? `Maximum ${SNIP.max} snippets` : 'Select another snippet';
  }
  const badge = document.getElementById('tpSnippetBadge');
  if (badge) {
    if (SNIP.items.length > 0) {
      badge.textContent = SNIP.items.length;
      badge.classList.add('show');
    } else {
      badge.classList.remove('show');
    }
  }
}

function addSnippetFromSelection() {
  if (SNIP.items.length >= SNIP.max) {
    showToast(`You can select up to ${SNIP.max} snippets at once`, 'warning');
    return;
  }
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) { hideTextPopup(); return; }
  const range = sel.getRangeAt(0);
  const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
  const root = startEl && startEl.closest('.page-content,.page-header-area,.page-footer-area,[contenteditable="true"]');
  if (!root) { hideTextPopup(); return; }

  let wrapper;
  try {
    const frag = range.extractContents();
    wrapper = document.createElement('span');
    wrapper.className = 'sc-snippet-mark';
    wrapper.appendChild(frag);
    range.insertNode(wrapper);
  } catch (e) {
    hideTextPopup();
    return;
  }

  const text = wrapper.textContent || '';
  const num = SNIP.items.length + 1;
  wrapper.dataset.snippetNum = num;
  SNIP.items.push({ num, wrapper, text });

  // Collapse the selection to just after the new marker so the browser
  // doesn't keep highlighting text that now belongs to the snippet mark.
  sel.removeAllRanges();
  const collapseRange = document.createRange();
  collapseRange.setStartAfter(wrapper);
  collapseRange.collapse(true);
  sel.addRange(collapseRange);

  // On the mobile bottom-sheet, this button doubles as "Continue
  // Selection": peek the sheet down to its pull-tab instead of fully
  // closing it, so the user can go straight into picking the next
  // snippet. On desktop there's no peek concept, so just close normally.
  const pop = document.getElementById('textPopup');
  if (pop && pop.classList.contains('bottom-sheet') && SNIP.items.length < SNIP.max) {
    pop.classList.add('peek-mode');
    _tpPeekMode = true;
    hideMobileSheetBackdrop();
  } else {
    hideTextPopup();
  }

  renderSnippetPanel();
  showToast(
    SNIP.items.length >= SNIP.max
      ? `Snippet ${num} added — limit reached (${SNIP.max}/${SNIP.max})`
      : `Snippet ${num} added — select more text to add another`,
    'success'
  );
}

// Scrolls a captured snippet into view and briefly flashes it, so tapping
// it in either the floating panel or the toolbar bar shows exactly where
// it is in the document.
function _scFlashSnippet(wrapper) {
  if (!wrapper || !wrapper.isConnected) return;
  wrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });
  try {
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(wrapper);
    sel.removeAllRanges();
    sel.addRange(r);
  } catch (e) {}
  wrapper.classList.remove('sc-snippet-flash');
  void wrapper.offsetWidth; // restart the CSS animation even if still flashing
  wrapper.classList.add('sc-snippet-flash');
  setTimeout(() => wrapper.classList.remove('sc-snippet-flash'), 1000);
}

function renderSnippetPanel() {
  const panel = document.getElementById('snippetPanel');
  const list = document.getElementById('snippetPanelList');
  const count = document.getElementById('snippetPanelCount');
  const hint = document.getElementById('snippetPanelHint');
  const toolbar = document.getElementById('snippetToolbar');
  const chips = document.getElementById('snippetToolbarChips');

  const hasItems = SNIP.items.length > 0;
  if (toolbar) toolbar.classList.toggle('open', hasItems);
  document.body.classList.toggle('sc-snippet-bar-on', hasItems);
  if (!hasItems) {
    if (panel) panel.classList.remove('open');
    if (list) list.innerHTML = '';
    if (chips) chips.innerHTML = '';
    syncSnippetButtonState();
    return;
  }

  // Floating panel (desktop/wide screens)
  if (panel && list) {
    panel.classList.add('open');
    if (count) count.textContent = `${SNIP.items.length}/${SNIP.max}`;
    if (hint) hint.style.display = SNIP.items.length >= SNIP.max ? 'none' : '';
    list.innerHTML = '';
    SNIP.items.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'snippet-row';
      row.title = 'Click to jump to this snippet';
      row.onclick = () => _scFlashSnippet(item.wrapper);
      const numEl = document.createElement('span');
      numEl.className = 'snippet-row-num';
      numEl.textContent = idx + 1;
      const textEl = document.createElement('span');
      textEl.className = 'snippet-row-text';
      const preview = item.text.trim().replace(/\s+/g, ' ');
      textEl.textContent = preview.length > 60 ? preview.slice(0, 60) + '…' : (preview || '(empty)');
      textEl.title = preview;
      const xBtn = document.createElement('button');
      xBtn.className = 'snippet-row-x';
      xBtn.title = 'Remove this snippet';
      xBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:16px">close</span>';
      xBtn.onclick = (e) => { e.stopPropagation(); removeSnippetItem(idx); };
      row.appendChild(numEl); row.appendChild(textEl); row.appendChild(xBtn);
      list.appendChild(row);
    });
  }

  // Third toolbar row (small screens)
  if (chips) {
    chips.innerHTML = '';
    SNIP.items.forEach((item, idx) => {
      const chip = document.createElement('div');
      chip.className = 'snippet-chip';
      chip.title = 'Tap to jump to this snippet';
      chip.onclick = () => _scFlashSnippet(item.wrapper);
      const numEl = document.createElement('span');
      numEl.className = 'snippet-chip-num';
      numEl.textContent = idx + 1;
      const textEl = document.createElement('span');
      textEl.className = 'snippet-chip-text';
      const preview = item.text.trim().replace(/\s+/g, ' ');
      textEl.textContent = preview.length > 24 ? preview.slice(0, 24) + '…' : (preview || '(empty)');
      const xBtn = document.createElement('button');
      xBtn.className = 'snippet-chip-x';
      xBtn.title = 'Remove this snippet';
      xBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:14px">close</span>';
      xBtn.onclick = (e) => { e.stopPropagation(); removeSnippetItem(idx); };
      chip.appendChild(numEl); chip.appendChild(textEl); chip.appendChild(xBtn);
      chips.appendChild(chip);
    });
  }

  // The page indicator ("1/1") is fixed-position and doesn't shrink to make
  // room for this bar on its own — push it down by the bar's real height
  // (see the .sc-snippet-bar-on rules), the same trick used for the collab
  // room banner.
  if (toolbar) {
    requestAnimationFrame(() => {
      document.documentElement.style.setProperty('--sc-snippet-h', (toolbar.offsetHeight || 32) + 'px');
    });
  }

  syncSnippetButtonState();
}


// Removes a single snippet: unwraps its highlight mark (keeping the text
// in the document intact) and renumbers the rest.
function removeSnippetItem(idx) {
  const item = SNIP.items[idx];
  if (!item) return;
  _scUnwrapSnippet(item.wrapper);
  SNIP.items.splice(idx, 1);
  SNIP.items.forEach((it, i) => { it.num = i + 1; if (it.wrapper && it.wrapper.isConnected) it.wrapper.dataset.snippetNum = i + 1; });
  renderSnippetPanel();
  scheduleAutoSave();
}

function _scUnwrapSnippet(wrapper) {
  if (!wrapper || !wrapper.isConnected) return;
  const parent = wrapper.parentNode;
  if (!parent) return;
  while (wrapper.firstChild) parent.insertBefore(wrapper.firstChild, wrapper);
  parent.removeChild(wrapper);
  parent.normalize && parent.normalize();
}

// Finish: unwrap every remaining snippet mark, clear state, hide the panel.
function snippetPanelDone() {
  SNIP.items.forEach(item => _scUnwrapSnippet(item.wrapper));
  // Belt-and-suspenders: an in-between edit (an overlapping selection split
  // a wrapper, an undo, a collaborator's change landing mid-edit) can leave
  // a highlight our per-item wrapper reference no longer points to. Sweep
  // for any leftovers so "Done" always actually clears every highlight.
  document.querySelectorAll('#editorArea .sc-snippet-mark').forEach(_scUnwrapSnippet);
  SNIP.items = [];
  renderSnippetPanel();
  scheduleAutoSave();
}

function snippetPanelCopyAll() {
  if (SNIP.items.length === 0) return;
  const combined = SNIP.items.map(it => it.text.trim()).join('\n\n');
  navigator.clipboard.writeText(combined)
    .then(() => showToast('All snippets copied', 'success'))
    .catch(() => showToast('Could not copy — try selecting and copying manually', 'error'));
}

/* ── Linked editing across snippets ───────────────────────────────────
   Once 2+ snippets are captured, they act as a linked group: formatting
   applied while the selection is inside any one snippet (bold, italic,
   underline, strike, color, highlight, font, size, clear formatting) is
   mirrored onto every other snippet automatically, so you can format a
   scattered set of occurrences identically in one action. */
function _scSnippetWrapperOf(node) {
  if (!node) return null;
  const el = node.nodeType === 1 ? node : node.parentElement;
  return el ? el.closest('.sc-snippet-mark') : null;
}

// Returns the snippet wrapper the current selection is inside, or null if
// the selection isn't inside any captured snippet (or there's <2 snippets,
// in which case there's nothing to sync to anyway).
function _scActiveSnippetWrapper() {
  if (SNIP.items.length < 2) return null;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  return _scSnippetWrapperOf(sel.getRangeAt(0).startContainer);
}

// Runs `applyFn(range)` against the full contents of every OTHER snippet
// (not sourceWrapper), restoring the original selection afterwards.
function _scSyncToOtherSnippets(sourceWrapper, applyFn) {
  if (!sourceWrapper || SNIP.items.length < 2) return;
  const sel = window.getSelection();
  const savedRange = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;

  SNIP.items.forEach(item => {
    const w = item.wrapper;
    if (!w || w === sourceWrapper || !w.isConnected) return;
    const r = document.createRange();
    r.selectNodeContents(w);
    try { applyFn(r); } catch (e) {}
  });

  if (savedRange) {
    try { sel.removeAllRanges(); sel.addRange(savedRange); } catch (e) {}
  }
  scheduleAutoSave();
}

// Wrapper for the simple execCommand-based toolbar actions (bold, italic,
// underline, strikeThrough, foreColor, hiliteColor, ...). Toolbar buttons
// should call this instead of document.execCommand directly so the sync
// can capture "which snippet was this edit made in" before the selection
// changes.
function applyFormatCmd(cmd, value) {
  const sourceWrapper = _scActiveSnippetWrapper();
  document.execCommand(cmd, false, value);
  if (sourceWrapper) {
    _scSyncToOtherSnippets(sourceWrapper, (r) => {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      document.execCommand(cmd, false, value);
    });
  }
}

// Same idea, but for the editor's own custom style-setting helpers (font
// family / font size) which set a CSS property directly via a wrapping
// span (_applyStyleToRange) rather than going through execCommand.
function syncSnippetStyle(sourceRange, cssProp, cssVal) {
  const sourceWrapper = _scSnippetWrapperOf(sourceRange && sourceRange.startContainer);
  if (!sourceWrapper) return;
  _scSyncToOtherSnippets(sourceWrapper, (r) => _applyStyleToRange(r, cssProp, cssVal));
}

// Mirrors clearFormatting()'s effect onto every other snippet.
function syncSnippetClearFormat(sourceWrapper) {
  if (!sourceWrapper) return;
  _scSyncToOtherSnippets(sourceWrapper, (r) => {
    const frag = r.extractContents();
    [...frag.childNodes].forEach(_scClearFormatStrip);
    r.insertNode(frag);
  });
}

function textPopupAction(action) {
  hideTextPopup();
  if (action === 'cut') document.execCommand('cut');
  else if (action === 'copy') document.execCommand('copy');
  else if (action === 'paste') navigator.clipboard.readText().then(t => document.execCommand('insertText', false, t)).catch(() => document.execCommand('paste'));
  else if (action === 'selectAll') document.execCommand('selectAll');
  else if (action === 'delete') document.execCommand('delete');
}

function textPopupFormat(cmd) { applyFormatCmd(cmd); }

function textPopupStepSize(d) {
  const inp = document.getElementById('tpSizeInp');
  const v = Math.min(144, Math.max(8, (+inp.value || 12) + d));
  inp.value = v;
  textPopupApplySize(v);
}

function textPopupApplySize(size) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  _fsSavedRange = sel.getRangeAt(0).cloneRange();
  _doApplyFontSize(size);
}

/* ═══════════════════════════════════════════════════════
   HR POPUP
═══════════════════════════════════════════════════════ */
function showHrPopup(hr, x, y) {
  _hrPopupTarget = hr;
  const pop = document.getElementById('hrPopup');

  // Sync colour fields
  const rawColor = hr.style.borderTopColor || hr.style.borderColor || '#cccccc';
  const hexColor = rgbToHex(rawColor) || '#cccccc';
  const colInp = document.getElementById('hrColorInp');
  const colInpC = document.getElementById('hrColorInpCollapsed');
  if (colInp) colInp.value = hexColor;
  if (colInpC) colInpC.value = hexColor;

  // Sync opacity
  const op = Math.round((parseFloat(hr.style.opacity)||1)*100);
  const opSlider = document.getElementById('hrOpacitySlider');
  const opLbl = document.getElementById('hrOpacityLbl');
  if (opSlider) opSlider.value = op;
  if (opLbl) opLbl.textContent = op + '%';

  // Sync color type
  const isGrad = !!(hr.dataset.hrColorType === 'gradient');
  setHrColorType(isGrad ? 'gradient' : 'solid', true);

  // Sync line style
  const lineStyle = hr.dataset.hrLineStyle || 'solid';
  ['solid','dotted','dashed'].forEach(s => {
    const map = {solid:'hrStyleSolid',dotted:'hrStyleDotted',dashed:'hrStyleDashed'};
    const b = document.getElementById(map[s]);
    if (b) b.classList.toggle('active', s === lineStyle);
  });

  // Sync gradient fields if applicable
  if (isGrad) {
    const gf = document.getElementById('hrGradFrom');
    const gt = document.getElementById('hrGradTo');
    const ga = document.getElementById('hrGradAngle');
    const gl = document.getElementById('hrGradAngleLbl');
    if (hr.dataset.hrGradFrom && gf) gf.value = hr.dataset.hrGradFrom;
    if (hr.dataset.hrGradTo && gt) gt.value = hr.dataset.hrGradTo;
    if (hr.dataset.hrGradAngle && ga) { ga.value = hr.dataset.hrGradAngle; if(gl) gl.textContent = hr.dataset.hrGradAngle+'°'; }
  }

  pop.classList.add('open');
  positionPopup(pop, x, y);
}
function hideHrPopup() { if (_hrPopupSuppressHide) return; const p=document.getElementById('hrPopup'); p.classList.remove('open','bottom-sheet'); hideMobileSheetBackdrop(); _hrPopupTarget = null; }

function setHrColorType(type, silent) {
  const solidRow = document.getElementById('hrSolidRow');
  const gradRow = document.getElementById('hrGradRow');
  const btnSolid = document.getElementById('hrColTypeSolid');
  const btnGrad = document.getElementById('hrColTypeGrad');
  if (solidRow) solidRow.style.display = type === 'solid' ? 'flex' : 'none';
  if (gradRow) gradRow.style.display = type === 'gradient' ? 'flex' : 'none';
  if (btnSolid) btnSolid.classList.toggle('active', type === 'solid');
  if (btnGrad) btnGrad.classList.toggle('active', type === 'gradient');
  if (_hrPopupTarget) _hrPopupTarget.dataset.hrColorType = type;
  if (!silent) hrPopupApplyColor();
}

function hrPopupApplyColor() {
  const hr = _hrPopupTarget;
  if (!hr) return;
  const type = hr.dataset.hrColorType || 'solid';
  if (type === 'solid') {
    const color = document.getElementById('hrColorInp')?.value || '#cccccc';
    const lineStyle = hr.dataset.hrLineStyle || 'solid';
    const bw = hr.style.borderTopWidth || '2px';
    hr.style.borderTop = `${bw} ${lineStyle} ${color}`;
    hr.style.borderColor = color;
    hr.style.backgroundImage = '';
    const colInpC = document.getElementById('hrColorInpCollapsed');
    if (colInpC) colInpC.value = color;
  } else {
    const from = document.getElementById('hrGradFrom')?.value || '#1976d2';
    const to = document.getElementById('hrGradTo')?.value || '#cccccc';
    const angle = document.getElementById('hrGradAngle')?.value || '90';
    hr.dataset.hrGradFrom = from;
    hr.dataset.hrGradTo = to;
    hr.dataset.hrGradAngle = angle;
    // Apply as border-image gradient
    hr.style.borderImage = `linear-gradient(${angle}deg, ${from}, ${to}) 1`;
    hr.style.borderTop = hr.style.borderTop || '2px solid';
  }
  scheduleAutoSave();
}

function hrPopupApplyOpacity() {
  const hr = _hrPopupTarget;
  if (!hr) return;
  const val = (document.getElementById('hrOpacitySlider')?.value || 100) / 100;
  hr.style.opacity = val;
  scheduleAutoSave();
}

function hrPopupAction(action) {
  const hr = _hrPopupTarget;
  if (action === 'delete') {
    hideHrPopup();
    if (!hr) return;
    hr.remove(); checkContent();
    return;
  }
  if (action === 'cursorAbove') {
    hideHrPopup();
    if (!hr) return;
    const range = document.createRange();
    range.setStartBefore(hr); range.collapse(true);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    hr.closest('[contenteditable]').focus();
    return;
  }
  if (action === 'cursorBelow') {
    hideHrPopup();
    if (!hr) return;
    const range = document.createRange();
    range.setStartAfter(hr); range.collapse(false);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    hr.closest('[contenteditable]').focus();
    return;
  }
  if (action === 'moveAbove') {
    if (!hr) return;
    const parent = hr.parentNode;
    let prev = hr.previousSibling;
    while (prev && prev.nodeType === 3 && prev.textContent.trim() === '') prev = prev.previousSibling;
    if (!prev) return;
    parent.insertBefore(hr, prev);
    scheduleAutoSave();
    return;
  }
  if (action === 'moveBelow') {
    if (!hr) return;
    const parent = hr.parentNode;
    let next = hr.nextSibling;
    while (next && next.nodeType === 3 && next.textContent.trim() === '') next = next.nextSibling;
    if (!next) return;
    parent.insertBefore(hr, next.nextSibling);
    scheduleAutoSave();
    return;
  }
}

function setHrLineStyle(style) {
  const btns = ['hrStyleSolid','hrStyleDotted','hrStyleDashed'];
  btns.forEach(id => { const b = document.getElementById(id); if(b) b.classList.remove('active'); });
  const map = {solid:'hrStyleSolid', dotted:'hrStyleDotted', dashed:'hrStyleDashed'};
  const btn = document.getElementById(map[style]);
  if (btn) btn.classList.add('active');
  const hr = _hrPopupTarget;
  if (!hr) return;
  hr.dataset.hrLineStyle = style;
  // Apply: use border-top style
  const currentBorderWidth = hr.style.borderTopWidth || '2px';
  const currentColor = hr.style.borderTopColor || hr.style.borderColor || '#ccc';
  // Clear border-image if switching to non-solid so native border renders
  if (style !== 'solid') {
    hr.style.borderImage = '';
    hr.dataset.hrColorType = 'solid'; // gradient incompatible with dotted/dashed border
    setHrColorType('solid', true);
  }
  hr.style.borderTop = `${currentBorderWidth} ${style} ${currentColor}`;
  scheduleAutoSave();
}

// Legacy alias
function hrPopupSetColor(color) {
  if (_hrPopupTarget) { _hrPopupTarget.style.borderTopColor = color; _hrPopupTarget.style.borderColor = color; }
}

/* ═══════════════════════════════════════════════════════
   IMAGE POPUP
═══════════════════════════════════════════════════════ */
function showImgPopup(img, x, y) {
  _imgPopupTarget = img;
  const pop = document.getElementById('imgPopup');
  const isLocked = S.lockedImgs.has(img);
  const lockBtn = document.getElementById('imgLockBtn');
  const delBtn = document.getElementById('imgDeleteBtn');
  lockBtn.innerHTML = `<span class="material-symbols-outlined">${isLocked ? 'lock_open' : 'lock'}</span>${isLocked ? 'Unlock' : 'Lock'}`;
  delBtn.style.opacity = isLocked ? '0.4' : '1';
  delBtn.style.pointerEvents = isLocked ? 'none' : 'auto';
  pop.classList.add('open');
  positionPopup(pop, x, y);
}
function hideImgPopup() { const p=document.getElementById('imgPopup'); p.classList.remove('open','bottom-sheet'); hideMobileSheetBackdrop(); _imgPopupTarget = null; }

function toggleImgLock() {
  const img = _imgPopupTarget;
  if (!img) return;
  if (S.lockedImgs.has(img)) {
    S.lockedImgs.delete(img);
    img.classList.remove('img-locked');
    img.draggable = false;
    showToast('Image unlocked', 'info');
  } else {
    S.lockedImgs.add(img);
    img.classList.add('img-locked');
    showToast('Image locked', 'info');
  }
  hideImgPopup();
}

function imgPopupDelete() {
  if (!_imgPopupTarget) return;
  if (S.lockedImgs.has(_imgPopupTarget)) { showToast('Image is locked — unlock first', 'error'); return; }
  _imgPopupTarget.remove();
  checkContent();
  hideImgPopup();
  depickImg();
}

/* ── Popup positioning ────────────────────────────────────────────── */
function positionPopup(pop, x, y) {
  if (window.innerWidth <= 768) {
    pop.classList.remove('collapsed-popup');
    pop.classList.add('bottom-sheet');
    pop.style.left = ''; pop.style.top = ''; pop.style.right = ''; pop.style.bottom = '';
    showMobileSheetBackdrop();
    return;
  }
  pop.classList.remove('bottom-sheet');
  pop.style.left = x + 'px'; pop.style.top = y + 'px';
  requestAnimationFrame(() => {
    const r = pop.getBoundingClientRect();
    if (r.right > window.innerWidth - 10) pop.style.left = Math.max(4, window.innerWidth - r.width - 10) + 'px';
    if (r.bottom > window.innerHeight - 10) pop.style.top = Math.max(4, y - r.height - 10) + 'px';
    _syncCollapseIcon(pop);
    _clampPopupInViewport(pop);
  });
}

/* ── Mobile sheet backdrop ───────────────────────────────────────────── */
function showMobileSheetBackdrop() {
  document.getElementById('mobileSheetBackdrop').classList.add('open');
}
function hideMobileSheetBackdrop() {
  document.getElementById('mobileSheetBackdrop').classList.remove('open');
}
function hideAllMobileSheets() {
  hideMobileSheetBackdrop();
  hideTextPopup();
  hideHrPopup();
  hideImgPopup();
  hideCtxMenu();
  closeInsertDropdown();
  const hrs = document.getElementById('hrInsertSheet');
  if (hrs) hrs.classList.remove('open','bottom-sheet');
}


function rgbToHex(rgb) {
  if (!rgb || rgb.startsWith('#')) return rgb || '#cccccc';
  const m = rgb.match(/\d+/g);
  if (!m || m.length < 3) return '#cccccc';
  return '#' + m.slice(0,3).map(n => parseInt(n).toString(16).padStart(2,'0')).join('');
}

/* ── Hold detection ───────────────────────────────────────────────── */
function initHoldDetection() {
  document.querySelectorAll('#editorArea .page-content').forEach(pc => {
    if (pc._holdBound) return;
    pc._holdBound = true;

    pc.addEventListener('touchstart', e => {
      clearTimeout(_tpHoldTimer);
      const t = e.touches[0];
      const target = e.target;
      if (target.tagName === 'HR') {
        _tpHoldTimer = setTimeout(() => showHrPopup(target, t.clientX, t.clientY - 10), 500);
        return;
      }
      if (target.tagName === 'IMG' || target.tagName === 'svg' || target.closest('svg[data-shape-type]')) {
        const img = target.tagName === 'IMG' ? target : (target.closest('svg[data-shape-type]') || target);
        _tpHoldTimer = setTimeout(() => showImgPopup(img, t.clientX, t.clientY - 10), 500);
        return;
      }
      _tpHoldTimer = setTimeout(() => {
        const sel = window.getSelection();
        if (_tpPeekMode) return; // stay peeked — user resumes via pull tab
        if (sel && !sel.isCollapsed) showTextPopup(t.clientX, t.clientY - 10);
      }, 500);
    }, {passive:true});

    pc.addEventListener('touchend', () => clearTimeout(_tpHoldTimer));
    pc.addEventListener('touchmove', () => clearTimeout(_tpHoldTimer));

    pc.addEventListener('mouseup', e => {
      setTimeout(() => {
        if (_tpPeekMode) return; // stay peeked — user resumes via pull tab
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed && sel.toString().trim()) {
          showTextPopup(e.clientX, e.clientY + 10);
        } else {
          hideTextPopup();
        }
      }, 10);
    });
  });

  document.querySelectorAll('#editorArea .page-content hr').forEach(hr => wireHr(hr));
}

function wireHr(hr) {
  if (hr._hrBound) return; hr._hrBound = true;
  hr.style.cursor = 'pointer';
  hr.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); showHrPopup(hr, e.clientX, e.clientY); });
  hr.addEventListener('touchstart', e => {
    clearTimeout(_tpHoldTimer);
    const t = e.touches[0];
    _tpHoldTimer = setTimeout(() => showHrPopup(hr, t.clientX, t.clientY - 10), 500);
  }, {passive:true});
  hr.addEventListener('touchend', () => clearTimeout(_tpHoldTimer));
  hr.addEventListener('touchmove', () => clearTimeout(_tpHoldTimer));
}

/* ═══════════════════════════════════════════════════════
   HR NAVIGATOR — "Select Horizontal Line" blue button
═══════════════════════════════════════════════════════ */
let _hrNavHoldTimer = null;
let _hrNavSelectedHr = null;
let _hrNavFlashTimer = null;

// Hold the toolbar HR button for 600ms to open the navigator
(function() {
  function bindHrToolbarHold() {
    const btn = document.getElementById('tbHrBtn');
    if (!btn) { setTimeout(bindHrToolbarHold, 300); return; }
    let holdTimer = null;
    let didHold = false;

    btn.addEventListener('mousedown', e => {
      didHold = false;
      holdTimer = setTimeout(() => {
        didHold = true;
        openHrNavigator();
      }, 600);
    });
    btn.addEventListener('mouseup', () => clearTimeout(holdTimer));
    btn.addEventListener('mouseleave', () => clearTimeout(holdTimer));
    // Block the click from firing insertHR if we held
    btn.addEventListener('click', e => { if (didHold) { e.stopImmediatePropagation(); didHold = false; } }, true);

    // Touch support
    btn.addEventListener('touchstart', e => {
      didHold = false;
      holdTimer = setTimeout(() => {
        didHold = true;
        e.preventDefault();
        openHrNavigator();
      }, 600);
    }, { passive: false });
    btn.addEventListener('touchend', () => clearTimeout(holdTimer));
    btn.addEventListener('touchmove', () => clearTimeout(holdTimer));
  }
  bindHrToolbarHold();
})();

function openHrNavigator() {
  const hrs = [...document.querySelectorAll('#editorArea .page-content hr')];
  const list = document.getElementById('hrNavList');
  const confirm = document.getElementById('hrNavConfirm');
  confirm.style.display = 'none';
  _hrNavSelectedHr = null;
  list.innerHTML = '';

  if (hrs.length === 0) {
    list.innerHTML = '<div style="padding:16px;text-align:center;color:#aaa;font-size:13px;">No horizontal lines in this document.</div>';
  } else {
    hrs.forEach((hr, i) => {
      const div = document.createElement('div');
      div.className = 'hrnav-item';
      div.style.cssText = 'padding:9px 12px;border-radius:9px;cursor:pointer;display:flex;align-items:center;gap:10px;transition:background .12s;';
      div.onmouseenter = () => div.style.background = document.body.classList.contains('dark') ? '#2a2a2a' : 'hsl(calc(var(--sc-h,210) + -4.6) calc(86.7% * var(--sc-s,1)) 94.1%)';
      div.onmouseleave = () => div.style.background = 'transparent';
      // Mini preview of the HR style
      const bColor = hr.style.borderTopColor || hr.style.borderColor || '#ccc';
      const bStyle = hr.dataset.hrLineStyle || hr.style.borderTopStyle || 'solid';
      div.innerHTML = `
        <div style="width:60px;height:14px;flex-shrink:0;border-radius:3px;overflow:hidden;display:flex;align-items:center;">
          <div style="width:100%;border-top:3px ${bStyle} ${bColor};"></div>
        </div>
        <span class="hrnav-item-label" style="font-size:12px;color:#333;font-weight:500;">Line ${i + 1}</span>
        <span class="hrnav-item-hint" style="font-size:11px;color:#aaa;margin-left:auto;">↕ scroll</span>`;
      div.onclick = () => previewHrNavigate(hr, i + 1);
      list.appendChild(div);
    });
  }

  _closeAllOverlays('hrNavMenu');
  const menu = document.getElementById('hrNavMenu');
  menu.style.display = 'flex';
  /* Animate the inner panel as a bottom sheet */
  const panel = menu.querySelector('.hrnav-panel');
  if (panel) panel.style.animation = 'sheetSlideUp .22s cubic-bezier(.4,0,.2,1)';
}

function previewHrNavigate(hr, num) {
  const menu = document.getElementById('hrNavMenu');
  // Hide menu for 2 seconds, scroll & flash, then bring back with confirm
  menu.style.display = 'none';
  _hrNavSelectedHr = hr;
  clearTimeout(_hrNavFlashTimer);

  hr.scrollIntoView({ behavior: 'smooth', block: 'center' });

  // Flash red
  const origOutline = hr.style.outline;
  const origOutlineOffset = hr.style.outlineOffset;
  let flashes = 0;
  const flash = () => {
    hr.style.outline = flashes % 2 === 0 ? '3px solid var(--ui-link)' : 'none';
    hr.style.outlineOffset = '4px';
    flashes++;
    if (flashes < 6) _hrNavFlashTimer = setTimeout(flash, 220);
    else { hr.style.outline = origOutline; hr.style.outlineOffset = origOutlineOffset; }
  };
  flash();

  // Reopen menu with confirm panel after 2s
  _hrNavFlashTimer = setTimeout(() => {
    menu.style.display = 'flex';
    document.getElementById('hrNavConfirm').style.display = 'block';
  }, 2000);
}

function closeHrNavigator() {
  document.getElementById('hrNavMenu').style.display = 'none';
  clearTimeout(_hrNavFlashTimer);
  _hrNavSelectedHr = null;
}

let _hrPopupSuppressHide = false;

function confirmHrSelect() {
  const hr = _hrNavSelectedHr;
  closeHrNavigator();
  if (hr) {
    _hrPopupSuppressHide = true;
    const r = hr.getBoundingClientRect();
    showHrPopup(hr, r.left + 20, r.bottom + 6);
    setTimeout(() => { _hrPopupSuppressHide = false; }, 200);
  }
}

function cancelHrConfirm() {
  _hrNavSelectedHr = null;
  document.getElementById('hrNavConfirm').style.display = 'none';
  // Re-render list without confirm
  openHrNavigator();
}

/* ═══════════════════════════════════════════════════════
   HOLD-TO-FILL-TO-NAVIGATE — shared helper for Insert grid
   boxes that have an "existing items" browser (Image/Table/Link).
   Press and hold: after 500ms a fill bar starts animating across
   the box over 1500ms. Keep holding until it completes (~2s total)
   and the selection menu opens. Release early (quick tap, or a
   hold that's let go before the bar finishes) and it's just a
   normal insert click instead.
═══════════════════════════════════════════════════════ */
function bindInsertHoldNav(btnId, openFn) {
  const DELAY = 500, FILL = 1500;
  function bind() {
    const btn = document.getElementById(btnId);
    if (!btn) { setTimeout(bind, 300); return; }
    const fill = btn.querySelector('.hold-fill');
    let delayTimer = null, fillTimer = null, holding = false, completed = false;
    const resetFill = () => { if (fill) { fill.style.transition = 'none'; fill.style.width = '0%'; } };
    const start = () => {
      holding = true; completed = false;
      clearTimeout(delayTimer); clearTimeout(fillTimer);
      resetFill();
      delayTimer = setTimeout(() => {
        if (!holding) return;
        btn.classList.add('filling');
        if (fill) {
          void fill.offsetWidth; // force reflow so the transition below actually animates
          fill.style.transition = `width ${FILL}ms linear`;
          fill.style.width = '100%';
        }
        fillTimer = setTimeout(() => {
          if (!holding) return;
          completed = true;
          holding = false;
          btn.classList.remove('filling');
          resetFill();
          openFn();
        }, FILL);
      }, DELAY);
    };
    const cancel = () => {
      holding = false;
      clearTimeout(delayTimer); clearTimeout(fillTimer);
      btn.classList.remove('filling');
      resetFill();
    };
    btn.addEventListener('mousedown', start);
    btn.addEventListener('mouseup', cancel);
    btn.addEventListener('mouseleave', cancel);
    btn.addEventListener('touchstart', e => { start(); }, { passive: true });
    btn.addEventListener('touchend', cancel);
    btn.addEventListener('touchcancel', cancel);
    btn.addEventListener('touchmove', cancel);
    btn.addEventListener('click', e => { if (completed) { e.stopImmediatePropagation(); completed = false; } }, true);
  }
  bind();
}

/* ═══════════════════════════════════════════════════════
   IMAGE NAVIGATOR — hold the Image insert box to browse existing
═══════════════════════════════════════════════════════ */
let _imgNavSelected = null, _imgNavFlashTimer = null;

bindInsertHoldNav('tbImgBtn', () => openImgNavigator());

function openImgNavigator() {
  const imgs = [...document.querySelectorAll('#editorArea .page-content img')].filter(img => !img.dataset.shapeType && !img.closest('[data-shape-type]'));
  const list = document.getElementById('imgNavList');
  const confirm = document.getElementById('imgNavConfirm');
  confirm.style.display = 'none';
  _imgNavSelected = null;
  list.innerHTML = '';
  if (imgs.length === 0) {
    list.innerHTML = '<div style="padding:16px;text-align:center;color:#aaa;font-size:13px;">No images in this document.</div>';
  } else {
    imgs.forEach((img, i) => {
      const div = document.createElement('div');
      div.className = 'hrnav-item';
      div.style.cssText = 'padding:9px 12px;border-radius:9px;cursor:pointer;display:flex;align-items:center;gap:10px;transition:background .12s;';
      div.onmouseenter = () => div.style.background = document.body.classList.contains('dark') ? '#2a2a2a' : 'hsl(calc(var(--sc-h,210) + -4.6) calc(86.7% * var(--sc-s,1)) 94.1%)';
      div.onmouseleave = () => div.style.background = 'transparent';
      const thumb = document.createElement('img');
      thumb.src = img.src;
      thumb.style.cssText = 'width:40px;height:32px;object-fit:cover;border-radius:4px;flex-shrink:0;border:1px solid #e0e0e0;';
      const isDark = document.body.classList.contains('dark');
      const lbl = document.createElement('span');
      lbl.className = 'hrnav-item-label';
      lbl.style.cssText = `font-size:12px;font-weight:500;color:${isDark?'#ccc':'#333'};`;
      lbl.textContent = `Image ${i + 1}`;
      const hint = document.createElement('span');
      hint.className = 'hrnav-item-hint';
      hint.style.cssText = 'font-size:11px;color:#aaa;margin-left:auto;';
      hint.textContent = '↕ scroll';
      div.appendChild(thumb); div.appendChild(lbl); div.appendChild(hint);
      div.onclick = () => previewImgNavigate(img, i + 1);
      list.appendChild(div);
    });
  }
  _closeAllOverlays('imgNavMenu');
  const menu = document.getElementById('imgNavMenu');
  menu.style.display = 'flex';
  const panel = menu.querySelector('.hrnav-panel');
  if (panel) panel.style.animation = 'sheetSlideUp .22s cubic-bezier(.4,0,.2,1)';
}

function previewImgNavigate(img, num) {
  const menu = document.getElementById('imgNavMenu');
  menu.style.display = 'none';
  _imgNavSelected = img;
  clearTimeout(_imgNavFlashTimer);
  img.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const origOutline = img.style.outline;
  const origOutlineOffset = img.style.outlineOffset;
  let flashes = 0;
  const flash = () => {
    img.style.outline = flashes % 2 === 0 ? '3px solid var(--ui-link)' : 'none';
    img.style.outlineOffset = '4px';
    flashes++;
    if (flashes < 6) _imgNavFlashTimer = setTimeout(flash, 220);
    else { img.style.outline = origOutline; img.style.outlineOffset = origOutlineOffset; }
  };
  flash();
  _imgNavFlashTimer = setTimeout(() => {
    menu.style.display = 'flex';
    document.getElementById('imgNavConfirm').style.display = 'block';
  }, 2000);
}

function closeImgNavigator() {
  const m = document.getElementById('imgNavMenu');
  if (m) m.style.display = 'none';
  clearTimeout(_imgNavFlashTimer);
  _imgNavSelected = null;
}

function confirmImgSelect() {
  const img = _imgNavSelected;
  closeImgNavigator();
  if (!img) return;
  // Simulate _imgPopupTarget so openEditImgAttrs works
  _imgPopupTarget = img;
  openEditImgAttrs();
}

function cancelImgConfirm() {
  _imgNavSelected = null;
  document.getElementById('imgNavConfirm').style.display = 'none';
  openImgNavigator();
}

/* ═══════════════════════════════════════════════════════
   TABLE NAVIGATOR — hold the Table insert box to browse existing
═══════════════════════════════════════════════════════ */
let _tableNavSelected = null, _tableNavFlashTimer = null;

bindInsertHoldNav('tbTableBtn', () => openTableNavigator());

function openTableNavigator() {
  const tables = [...document.querySelectorAll('#editorArea .page-content table')];
  const list = document.getElementById('tableNavList');
  const confirm = document.getElementById('tableNavConfirm');
  confirm.style.display = 'none';
  _tableNavSelected = null;
  list.innerHTML = '';
  if (tables.length === 0) {
    list.innerHTML = '<div style="padding:16px;text-align:center;color:#aaa;font-size:13px;">No tables in this document.</div>';
  } else {
    tables.forEach((tbl, i) => {
      const rows = tbl.querySelectorAll('tr').length;
      const cols = (tbl.querySelector('tr')?.querySelectorAll('td,th').length) || 0;
      const div = document.createElement('div');
      div.className = 'hrnav-item';
      div.style.cssText = 'padding:9px 12px;border-radius:9px;cursor:pointer;display:flex;align-items:center;gap:10px;transition:background .12s;';
      div.onmouseenter = () => div.style.background = document.body.classList.contains('dark') ? '#2a2a2a' : 'hsl(calc(var(--sc-h,210) + -4.6) calc(86.7% * var(--sc-s,1)) 94.1%)';
      div.onmouseleave = () => div.style.background = 'transparent';
      const isDark = document.body.classList.contains('dark');
      // Mini grid preview
      const preview = document.createElement('div');
      preview.style.cssText = 'width:40px;height:32px;flex-shrink:0;display:grid;gap:1px;overflow:hidden;border-radius:3px;border:1px solid #ccc;';
      const previewCols = Math.min(cols, 4), previewRows = Math.min(rows, 3);
      preview.style.gridTemplateColumns = `repeat(${previewCols},1fr)`;
      for (let r = 0; r < previewRows; r++) for (let c = 0; c < previewCols; c++) {
        const cell = document.createElement('div');
        cell.style.cssText = `background:${isDark?'#2a2a2a':'hsl(calc(var(--sc-h,210) + -4.6) calc(86.7% * var(--sc-s,1)) 94.1%)'};`;
        preview.appendChild(cell);
      }
      const lbl = document.createElement('span');
      lbl.className = 'hrnav-item-label';
      lbl.style.cssText = `font-size:12px;font-weight:500;color:${isDark?'#ccc':'#333'};`;
      lbl.textContent = `Table ${i + 1}`;
      const sub = document.createElement('span');
      sub.style.cssText = 'font-size:11px;color:#aaa;';
      sub.textContent = `${rows}×${cols}`;
      const hint = document.createElement('span');
      hint.className = 'hrnav-item-hint';
      hint.style.cssText = 'font-size:11px;color:#aaa;margin-left:auto;';
      hint.textContent = '↕ scroll';
      const lblWrap = document.createElement('div');
      lblWrap.style.cssText = 'display:flex;flex-direction:column;gap:1px;';
      lblWrap.appendChild(lbl); lblWrap.appendChild(sub);
      div.appendChild(preview); div.appendChild(lblWrap); div.appendChild(hint);
      div.onclick = () => previewTableNavigate(tbl, i + 1);
      list.appendChild(div);
    });
  }
  _closeAllOverlays('tableNavMenu');
  const menu = document.getElementById('tableNavMenu');
  menu.style.display = 'flex';
  const panel = menu.querySelector('.hrnav-panel');
  if (panel) panel.style.animation = 'sheetSlideUp .22s cubic-bezier(.4,0,.2,1)';
}

function previewTableNavigate(tbl, num) {
  const menu = document.getElementById('tableNavMenu');
  menu.style.display = 'none';
  _tableNavSelected = tbl;
  clearTimeout(_tableNavFlashTimer);
  tbl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const origOutline = tbl.style.outline;
  const origOutlineOffset = tbl.style.outlineOffset;
  let flashes = 0;
  const flash = () => {
    tbl.style.outline = flashes % 2 === 0 ? '3px solid var(--ui-link)' : 'none';
    tbl.style.outlineOffset = '4px';
    flashes++;
    if (flashes < 6) _tableNavFlashTimer = setTimeout(flash, 220);
    else { tbl.style.outline = origOutline; tbl.style.outlineOffset = origOutlineOffset; }
  };
  flash();
  _tableNavFlashTimer = setTimeout(() => {
    menu.style.display = 'flex';
    document.getElementById('tableNavConfirm').style.display = 'block';
  }, 2000);
}

function closeTableNavigator() {
  const m = document.getElementById('tableNavMenu');
  if (m) m.style.display = 'none';
  clearTimeout(_tableNavFlashTimer);
  _tableNavSelected = null;
}

function confirmTableSelect() {
  const tbl = _tableNavSelected;
  closeTableNavigator();
  if (!tbl) return;
  // Set S.ctxTable so openEditTableAttrs works
  S.ctxTable = tbl;
  S.ctxCell = tbl.querySelector('td,th') || null;
  openEditTableAttrs();
}

function cancelTableConfirm() {
  _tableNavSelected = null;
  document.getElementById('tableNavConfirm').style.display = 'none';
  openTableNavigator();
}

/* ═══════════════════════════════════════════════════════
   LINK NAVIGATOR — hold the Link insert box to browse existing
═══════════════════════════════════════════════════════ */
let _linkNavSelected = null, _linkNavFlashTimer = null;

bindInsertHoldNav('tbLinkBtn', () => openLinkNavigator());

function openLinkNavigator() {
  const anchors = [...document.querySelectorAll('#editorArea .page-content a[href]')];
  const list = document.getElementById('linkNavList');
  const confirm = document.getElementById('linkNavConfirm');
  confirm.style.display = 'none';
  _linkNavSelected = null;
  list.innerHTML = '';
  if (anchors.length === 0) {
    list.innerHTML = '<div style="padding:16px;text-align:center;color:#aaa;font-size:13px;">No links in this document.</div>';
  } else {
    anchors.forEach((a, i) => {
      const div = document.createElement('div');
      div.className = 'hrnav-item';
      div.style.cssText = 'padding:9px 12px;border-radius:9px;cursor:pointer;display:flex;align-items:center;gap:10px;transition:background .12s;';
      div.onmouseenter = () => div.style.background = document.body.classList.contains('dark') ? '#2a2a2a' : 'hsl(calc(var(--sc-h,210) + -4.6) calc(86.7% * var(--sc-s,1)) 94.1%)';
      div.onmouseleave = () => div.style.background = 'transparent';
      const isDark = document.body.classList.contains('dark');
      const isBtn = !!(a.style.padding || a.style.background);
      const iconWrap = document.createElement('div');
      iconWrap.style.cssText = 'width:32px;height:32px;flex-shrink:0;border-radius:6px;background:hsl(calc(var(--sc-h,210) + -4.6) calc(86.7% * var(--sc-s,1)) 94.1%);display:flex;align-items:center;justify-content:center;';
      iconWrap.innerHTML = `<span class="material-symbols-outlined" style="font-size:16px;color:var(--ui-link);">${isBtn ? 'smart_button' : 'link'}</span>`;
      const txtNode = a.textContent.trim() || a.getAttribute('href') || '';
      const urlNode = a.getAttribute('href') || '';
      const lbl = document.createElement('div');
      lbl.style.cssText = 'display:flex;flex-direction:column;gap:1px;min-width:0;';
      lbl.innerHTML = `<span class="hrnav-item-label" style="font-size:12px;font-weight:500;color:${isDark?'#ccc':'#333'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:200px;">${esc(txtNode) || `Link ${i+1}`}</span>
        <span style="font-size:10px;color:#aaa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:200px;">${esc(urlNode)}</span>`;
      const hint = document.createElement('span');
      hint.className = 'hrnav-item-hint';
      hint.style.cssText = 'font-size:11px;color:#aaa;margin-left:auto;flex-shrink:0;';
      hint.textContent = '↕ scroll';
      div.appendChild(iconWrap); div.appendChild(lbl); div.appendChild(hint);
      div.onclick = () => previewLinkNavigate(a, i + 1);
      list.appendChild(div);
    });
  }
  _closeAllOverlays('linkNavMenu');
  const menu = document.getElementById('linkNavMenu');
  menu.style.display = 'flex';
  const panel = menu.querySelector('.hrnav-panel');
  if (panel) panel.style.animation = 'sheetSlideUp .22s cubic-bezier(.4,0,.2,1)';
}

function previewLinkNavigate(a, num) {
  const menu = document.getElementById('linkNavMenu');
  menu.style.display = 'none';
  _linkNavSelected = a;
  clearTimeout(_linkNavFlashTimer);
  a.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const origOutline = a.style.outline;
  const origOutlineOffset = a.style.outlineOffset;
  let flashes = 0;
  const flash = () => {
    a.style.outline = flashes % 2 === 0 ? '3px solid var(--ui-link)' : 'none';
    a.style.outlineOffset = '4px';
    flashes++;
    if (flashes < 6) _linkNavFlashTimer = setTimeout(flash, 220);
    else { a.style.outline = origOutline; a.style.outlineOffset = origOutlineOffset; }
  };
  flash();
  _linkNavFlashTimer = setTimeout(() => {
    menu.style.display = 'flex';
    document.getElementById('linkNavConfirm').style.display = 'block';
  }, 2000);
}

function closeLinkNavigator() {
  const m = document.getElementById('linkNavMenu');
  if (m) m.style.display = 'none';
  clearTimeout(_linkNavFlashTimer);
  _linkNavSelected = null;
}

function confirmLinkSelect() {
  const a = _linkNavSelected;
  closeLinkNavigator();
  if (!a) return;
  // Select the anchor text so openEditLinkAttrs can find it via selection
  const range = document.createRange();
  range.selectNodeContents(a);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  saveRange();
  _linkEditTarget = a;
  document.getElementById('linkText').value = a.textContent || '';
  document.getElementById('linkUrl').value = a.getAttribute('href') || '';
  const isBtn = !!(a.style.padding || a.style.background);
  if (isBtn) {
    switchLinkType('button');
    loadCustomLinkPresets().then(() => renderBtnPresets());
  } else {
    switchLinkType('link');
    const color = rgbToHex(a.style.color) || '#1976d2';
    document.getElementById('lnkColor').value = color;
    const td = a.style.textDecoration;
    lnkChipSelById('lnkUnderline', td === 'none' ? 'none' : 'underline');
  }
  updateLinkPreview();
  SCFlow.togglePreview('linkMdl', false); openMdl('linkMdl');
  document.getElementById('lnkPrimaryBtn').onclick = applyEditLinkAttrs;
}

function cancelLinkConfirm() {
  _linkNavSelected = null;
  document.getElementById('linkNavConfirm').style.display = 'none';
  openLinkNavigator();
}

/* ═══════════════════════════════════════════════════════
   LIST CUSTOMISER — hold UL/OL toolbar buttons
═══════════════════════════════════════════════════════ */

// ── Hold binding helper ──
function bindListHold(btnId, holdFn) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  let holdTimer = null, didHold = false;
  const start = () => { didHold = false; holdTimer = setTimeout(() => { didHold = true; holdFn(); }, 600); };
  const cancel = () => clearTimeout(holdTimer);
  btn.addEventListener('mousedown', start);
  btn.addEventListener('mouseup', cancel);
  btn.addEventListener('mouseleave', cancel);
  btn.addEventListener('click', e => { if (didHold) { e.stopImmediatePropagation(); didHold = false; } }, true);
  btn.addEventListener('touchstart', e => { didHold = false; holdTimer = setTimeout(() => { didHold = true; e.preventDefault(); holdFn(); }, 600); }, { passive: false });
  btn.addEventListener('touchend', cancel);
  btn.addEventListener('touchmove', cancel);
}

// ── State ──
let _olCustomType = 'custom';
let _olCustomDigits = { '0':'0','1':'1','2':'2','3':'3','4':'4','5':'5','6':'6','7':'7','8':'8','9':'9' };
let _ulCustomBullet = '•';
let _ulCustomColor  = '#333333';
let _olAllLists = [];
let _ulAllLists = [];
let _olSelectedLists = [];
let _ulSelectedLists = [];

// ─────────────────────────────────────────────
// STEP 1: PICKER — list all OLs / ULs
// ─────────────────────────────────────────────
function openOlCustomModal() {
  const ols = [...document.querySelectorAll('#editorArea .page-content ol')];
  const container = document.getElementById('olPickerList');
  container.innerHTML = '';
  if (ols.length === 0) {
    // Show navigator sheet with empty state — consistent with other navigators
    container.innerHTML = '<div style="padding:20px 8px;text-align:center;color:#aaa;font-size:13px;">No numbered lists in this document.</div>';
    _olAllLists = [];
    _olSelectedLists = [];
    openMdl('olPickerMdl');
    return;
  }
  ols.forEach((ol, i) => {
    const items = [...ol.querySelectorAll(':scope > li')].map(li => li.innerText.trim().slice(0, 40)).filter(Boolean);
    const preview = items.slice(0, 3).join(', ') || 'Empty list';
    const row = document.createElement('label');
    row.className = 'hrx-pickrow';
    
    row.innerHTML = `
      <input type="checkbox" data-idx="${i}" style="width:16px;height:16px;accent-color:var(--ui-link);flex-shrink:0;">
      <div style="min-width:0;">
        <div class="olcust-picker-title" style="font-size:12px;font-weight:600;">Numbered List ${i + 1}</div>
        <div class="olcust-picker-sub" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(preview)}</div>
      </div>`;
    row.querySelector('input').addEventListener('change', () => {
      row.classList.toggle('sel', row.querySelector('input').checked);
    });
    container.appendChild(row);
  });
  // store for next step
  _olAllLists = ols;
  openMdl('olPickerMdl');
}

function olPickerNext() {
  const container = document.getElementById('olPickerList');
  const ols = _olAllLists;
  _olSelectedLists = [...document.getElementById('olPickerList').querySelectorAll('input[type=checkbox]:checked')]
    .map(cb => ols[parseInt(cb.dataset.idx)]).filter(Boolean);
  if (_olSelectedLists.length === 0) {
    // nothing ticked — treat as "create new"
    _olSelectedLists = [];
  }
  closeMdl('olPickerMdl');
  setTimeout(() => openOlStyleModal(), 180);
}

function openOlStyleModal() {
  if (_olSelectedLists.length > 0) {
    const ol = _olSelectedLists[0];
    try { _olCustomDigits = JSON.parse(ol.getAttribute('data-cust-digits') || '{}'); } catch(e) {}
  }
  buildDigitGrid();
  document.getElementById('olStartNum').value = 1;
  updateOlPreview();
  openMdl('olCustomMdl');
}

function openUlCustomModal() {
  const uls = [...document.querySelectorAll('#editorArea .page-content ul')];
  const container = document.getElementById('ulPickerList');
  container.innerHTML = '';
  if (uls.length === 0) {
    // Show navigator sheet with empty state — consistent with other navigators
    container.innerHTML = '<div style="padding:20px 8px;text-align:center;color:#aaa;font-size:13px;">No bullet lists in this document.</div>';
    _ulAllLists = [];
    _ulSelectedLists = [];
    openMdl('ulPickerMdl');
    return;
    _ulAllLists = [];
    _ulSelectedLists = [];
    openMdl('ulPickerMdl');
    return;
  }
  uls.forEach((ul, i) => {
    const items = [...ul.querySelectorAll(':scope > li')].map(li => li.innerText.trim().slice(0, 40)).filter(Boolean);
    const preview = items.slice(0, 3).join(', ') || 'Empty list';
    const bullet = ul.getAttribute('data-cust-bullet') || '•';
    const row = document.createElement('label');
    row.className = 'hrx-pickrow';
    
    row.innerHTML = `
      <input type="checkbox" data-idx="${i}" style="width:16px;height:16px;accent-color:var(--ui-link);flex-shrink:0;">
      <span style="font-size:1.2em;flex-shrink:0;">${esc(bullet)}</span>
      <div style="min-width:0;">
        <div class="olcust-picker-title" style="font-size:12px;font-weight:600;">Bullet List ${i + 1}</div>
        <div class="olcust-picker-sub" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(preview)}</div>
      </div>`;
    row.querySelector('input').addEventListener('change', () => {
      row.classList.toggle('sel', row.querySelector('input').checked);
    });
    container.appendChild(row);
  });
  _ulAllLists = uls;
  openMdl('ulPickerMdl');
}

function ulPickerNext() {
  const container = document.getElementById('ulPickerList');
  const uls = _ulAllLists;
  _ulSelectedLists = [...document.getElementById('ulPickerList').querySelectorAll('input[type=checkbox]:checked')]
    .map(cb => uls[parseInt(cb.dataset.idx)]).filter(Boolean);
  closeMdl('ulPickerMdl');
  setTimeout(() => openUlStyleModal(), 180);
}

function openUlStyleModal() {
  if (_ulSelectedLists.length > 0) {
    const ul = _ulSelectedLists[0];
    _ulCustomBullet = ul.getAttribute('data-cust-bullet') || '•';
    _ulCustomColor  = ul.getAttribute('data-cust-color')  || '#333333';
  }
  const presets = ['•','◦','▪','➤','–'];
  document.getElementById('ulBulletColor').value = _ulCustomColor;
  document.getElementById('ulBulletColorHex').textContent = _ulCustomColor;
  document.querySelectorAll('#ulBulletChips .olcust-chip').forEach(c => {
    const isCustomChip = c.dataset.bullet === 'custom';
    c.classList.toggle('active', isCustomChip ? !presets.includes(_ulCustomBullet) : c.dataset.bullet === _ulCustomBullet);
  });
  const isCustom = !presets.includes(_ulCustomBullet);
  document.getElementById('ulCustomBulletSection').style.display = isCustom ? '' : 'none';
  document.getElementById('ulCustomBulletChar').value = isCustom ? _ulCustomBullet : '';
  updateUlPreview();
  openMdl('ulCustomMdl');
}

// ─────────────────────────────────────────────
// STYLE MODAL HELPERS
// ─────────────────────────────────────────────
function buildDigitGrid() {
  const grid = document.getElementById('olDigitGrid');
  grid.innerHTML = '';
  for (let d = 0; d <= 9; d++) {
    const cell = document.createElement('div');
    cell.className = 'olcust-digit-cell';
    cell.innerHTML = `<div class="olcust-digit-lbl">${d} =</div>
      <input class="olcust-digit-inp" maxlength="4" value="${esc(_olCustomDigits[d] ?? String(d))}" data-digit="${d}" oninput="onDigitInput(this)">`;
    grid.appendChild(cell);
  }
}

function onDigitInput(inp) {
  _olCustomDigits[inp.dataset.digit] = inp.value || String(inp.dataset.digit);
  updateOlPreview();
}

function digitToCustom(n) {
  return String(n).split('').map(ch => _olCustomDigits[ch] ?? ch).join('');
}

function updateOlPreview() {
  const ol = document.getElementById('olPreviewList');
  const start = parseInt(document.getElementById('olStartNum').value);
  const s = isNaN(start) ? 1 : start;
  ol.innerHTML = '';
  ol.style.cssText = 'margin:0;padding-left:0;font-size:14px;line-height:2;list-style:none;';
  for (let i = 0; i < 3; i++) {
    const li = document.createElement('li');
    li.style.cssText = 'display:flex;align-items:center;gap:8px;';
    li.innerHTML = `<span style="min-width:28px;text-align:right;font-weight:600;">${digitToCustom(s + i)}.</span><span>List item ${i + 1}</span>`;
    ol.appendChild(li);
  }
}

function ulChipSel(chip) {
  document.querySelectorAll('#ulBulletChips .olcust-chip').forEach(c => c.classList.remove('active'));
  chip.classList.add('active');
  if (chip.dataset.bullet === 'custom') {
    document.getElementById('ulCustomBulletSection').style.display = '';
  } else {
    _ulCustomBullet = chip.dataset.bullet;
    document.getElementById('ulCustomBulletSection').style.display = 'none';
  }
  updateUlPreview();
}

function updateUlPreview() {
  _ulCustomColor = document.getElementById('ulBulletColor').value;
  document.getElementById('ulBulletColorHex').textContent = _ulCustomColor;
  if (document.getElementById('ulCustomBulletSection').style.display !== 'none') {
    _ulCustomBullet = document.getElementById('ulCustomBulletChar').value || '•';
  }
  const ul = document.getElementById('ulPreviewList');
  ul.innerHTML = '';
  for (let i = 0; i < 3; i++) {
    const li = document.createElement('li');
    li.style.cssText = 'display:flex;align-items:center;gap:8px;';
    li.innerHTML = `<span style="color:${_ulCustomColor};font-size:1.1em;flex-shrink:0;">${esc(_ulCustomBullet)}</span><span>List item ${i + 1}</span>`;
    ul.appendChild(li);
  }
}

// ─────────────────────────────────────────────
// APPLY — only to selected lists (or new one)
// ─────────────────────────────────────────────
function applyOlCustom() {
  const start = parseInt(document.getElementById('olStartNum').value);
  const s = isNaN(start) ? 1 : start;
  let targets = _olSelectedLists.length > 0 ? _olSelectedLists : null;
  if (!targets) {
    // Insert a new OL at cursor
    document.execCommand('insertOrderedList');
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      let node = sel.getRangeAt(0).commonAncestorContainer;
      while (node && node.tagName !== 'OL') node = node.parentElement;
      if (node) targets = [node];
    }
  }
  if (!targets) { closeMdl('olCustomMdl'); return; }
  targets.forEach(ol => {
    ol.setAttribute('start', s);
    ol.style.listStyle = 'none';
    ol.style.paddingLeft = '0';
    ol.setAttribute('data-cust-type', 'custom');
    ol.setAttribute('data-cust-digits', JSON.stringify(_olCustomDigits));
    applyCustomOlToLis(ol);
  });
  closeMdl('olCustomMdl');
  scheduleAutoSave();
}

function applyCustomOlToLis(ol) {
  const start = parseInt(ol.getAttribute('start')) || 1;
  const digits = JSON.parse(ol.getAttribute('data-cust-digits') || '{}');
  [...ol.querySelectorAll(':scope > li')].forEach((li, i) => {
    li.style.display = 'flex';
    li.style.alignItems = 'center';
    li.style.gap = '8px';
    li.style.listStyle = 'none';
    let cspan = li.querySelector('.cust-counter');
    if (!cspan) {
      cspan = document.createElement('span');
      cspan.className = 'cust-counter';
      cspan.style.cssText = 'min-width:28px;text-align:right;font-weight:600;flex-shrink:0;';
      li.insertBefore(cspan, li.firstChild);
    }
    cspan.textContent = String(start + i).split('').map(ch => digits[ch] ?? ch).join('') + '.';
  });
}

function applyUlCustom() {
  let targets = _ulSelectedLists.length > 0 ? _ulSelectedLists : null;
  if (!targets) {
    document.execCommand('insertUnorderedList');
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      let node = sel.getRangeAt(0).commonAncestorContainer;
      while (node && node.tagName !== 'UL') node = node.parentElement;
      if (node) targets = [node];
    }
  }
  if (!targets) { closeMdl('ulCustomMdl'); return; }
  targets.forEach(ul => {
    ul.style.listStyle = 'none';
    ul.style.paddingLeft = '0';
    ul.setAttribute('data-cust-bullet', _ulCustomBullet);
    ul.setAttribute('data-cust-color', _ulCustomColor);
    [...ul.querySelectorAll(':scope > li')].forEach(li => {
      li.style.display = 'flex';
      li.style.alignItems = 'center';
      li.style.gap = '8px';
      let bspan = li.querySelector('.cust-bullet');
      if (!bspan) {
        bspan = document.createElement('span');
        bspan.className = 'cust-bullet';
        li.insertBefore(bspan, li.firstChild);
      }
      bspan.style.cssText = `color:${_ulCustomColor};font-size:1.1em;flex-shrink:0;`;
      bspan.textContent = _ulCustomBullet;
    });
  });
  closeMdl('ulCustomMdl');
  scheduleAutoSave();
}

// ── Bind holds + dark theme for picker rows ──
document.addEventListener('DOMContentLoaded', () => {
  bindListHold('tbOlBtn', openOlCustomModal);
  bindListHold('tbUlBtn', openUlCustomModal);
  document.getElementById('olStartNum')?.addEventListener('input', updateOlPreview);
  document.getElementById('ulBulletColor')?.addEventListener('input', updateUlPreview);
});






/* ═══════════════════════════════════════════════════════
   WINDOWS-STYLE CONTEXT MENU
═══════════════════════════════════════════════════════ */
const WIN_MENU = {
  openSubs: new Set(),
  hideTimers: {},
};

function onContextMenu(e) {
  // Block in viewing mode
  if (VW.mode === 'viewing') { e.preventDefault(); return; }
  // Banner UI element
  const bannerTarget = e.target.closest('.sc-banner');
  if (bannerTarget && bannerTarget.closest('#editorArea')) {
    e.preventDefault(); e.stopPropagation();
    showBannerPopup(bannerTarget, e.clientX, e.clientY);
    return;
  }
  // HR
  if (e.target.tagName === 'HR') return;
  // IMG or SVG shape — show img popup
  if (e.target.tagName === 'IMG' || e.target.closest('svg[data-shape-type]')) return;
  // Table cell
  const cell = e.target.closest('td,th');
  const table = e.target.closest('table');
  if (cell && table) {
    S.ctxTable = table; S.ctxCell = cell;
    const tbl = document.getElementById('tableCtxMenu');
    tbl.style.display = 'block';
    if (window.innerWidth <= 768) {
      tbl.classList.remove('collapsed-popup');
      tbl.classList.add('bottom-sheet');
      tbl.style.left = ''; tbl.style.top = '';
      showMobileSheetBackdrop();
    } else {
      tbl.classList.remove('bottom-sheet');
      let x = e.clientX, y = e.clientY;
      tbl.style.left = x + 'px';
      tbl.style.top = y + 'px';
      _syncCollapseIcon(tbl);
      requestAnimationFrame(() => {
        const rect = tbl.getBoundingClientRect();
        if (rect.right > window.innerWidth) tbl.style.left = (x - rect.width) + 'px';
        if (rect.bottom > window.innerHeight) tbl.style.top = (y - rect.height) + 'px';
        _clampPopupInViewport(tbl);
      });
    }
    e.preventDefault();
    return;
  }
  // Check if click is in a page-content (over text/nothing)
  const pc = e.target.closest('.page-content');
  if (!pc) return;

  // Check if there's a selection - don't show win menu over selected text
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed && sel.toString().trim()) return;

  e.preventDefault();
  // Track which page was right-clicked
  S.currentContextPage = e.target.closest('.page');
  // If the editor has somehow lost its only caret (for example after a form
  // insertion), immediately create a safe caret on this page.
  _dwEnsureCursorOnCurrentPage();
  // Save current caret/selection so paste can restore it
  const _sel = window.getSelection();
  S.savedPasteRange = (_sel && _sel.rangeCount) ? _sel.getRangeAt(0).cloneRange() : null;

  showWinMenu(e.clientX, e.clientY);
}

function showWinMenu(x, y) {
  hideAllSubmenus();
  const menu = document.getElementById('winCtxMenu');
  menu.classList.add('open');
  menu.style.left = x + 'px';
  menu.style.top = y + 'px';
  requestAnimationFrame(() => {
    const r = menu.getBoundingClientRect();
    if (r.right > window.innerWidth - 4) menu.style.left = Math.max(4, window.innerWidth - r.width - 4) + 'px';
    if (r.bottom > window.innerHeight - 4) menu.style.top = Math.max(4, y - r.height) + 'px';
  });
}

function closeWinMenu() {
  document.getElementById('winCtxMenu').classList.remove('open');
  hideAllSubmenus();
  closeInlinePanel();
}

function openInlinePanel(panelId) {
  // Only activate on narrow screens — on wide viewports the fly-out submenu handles it
  if (window.innerWidth > 768) return;
  hideAllSubmenus();
  const menu = document.getElementById('winCtxMenu');
  menu.classList.add('panel-open');
  document.querySelectorAll('.wcm-inline-panel').forEach(p => p.classList.remove('open'));
  const panel = document.getElementById(panelId);
  if (panel) panel.classList.add('open');
}

function closeInlinePanel() {
  document.getElementById('winCtxMenu').classList.remove('panel-open');
  document.querySelectorAll('.wcm-inline-panel').forEach(p => p.classList.remove('open'));
}

function showSubmenu(id, parentItem) {
  clearTimeout(WIN_MENU.hideTimers[id]);
  // Hide other submenus
  ['submenuPaste','submenuCursor','submenuInsert','submenuAdd','submenuFind','submenuWarp','submenuDelete'].forEach(sid => {
    if (sid !== id) hideSubmenu(sid);
  });

  const sub = document.getElementById(id);
  const menuRect = document.getElementById('winCtxMenu').getBoundingClientRect();
  const itemRect = parentItem.getBoundingClientRect();

  sub.classList.add('open');
  let left = menuRect.right + 2;
  let top = itemRect.top;

  // Check right overflow — flip left
  if (left + 220 > window.innerWidth - 4) {
    left = menuRect.left - 220;
  }
  sub.style.left = left + 'px';
  sub.style.top = top + 'px';

  requestAnimationFrame(() => {
    const r = sub.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 4) sub.style.top = Math.max(4, window.innerHeight - r.height - 4) + 'px';
  });
}

function hideSubmenu(id) {
  WIN_MENU.hideTimers[id] = setTimeout(() => {
    const sub = document.getElementById(id);
    if (sub) sub.classList.remove('open');
  }, 120);
}

function keepSubmenu(id) {
  clearTimeout(WIN_MENU.hideTimers[id]);
}

function checkSubmenuLeave(id) {
  hideSubmenu(id);
}

function hideAllSubmenus() {
  ['submenuPaste','submenuCursor','submenuInsert','submenuAdd','submenuFind','submenuWarp','submenuDelete'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.remove('open');
  });
}

/* ── Cursor recovery / locator ─────────────────────────────────────── */
function _dwRangeInEditor(r) {
  if (!r || !r.startContainer || !r.startContainer.isConnected) return false;
  const el = r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer;
  return !!(el && el.closest && el.closest('#editorArea .page-content[contenteditable="true"]'));
}

function _dwGetCursorRange() {
  const sel = window.getSelection();
  if (sel && sel.rangeCount && _dwRangeInEditor(sel.getRangeAt(0))) {
    return sel.getRangeAt(0).cloneRange();
  }
  if (_dwRangeInEditor(S.lastRange)) return S.lastRange.cloneRange();
  return null;
}

function _dwPageFromRange(r) {
  if (!r) return null;
  const n = r.startContainer;
  const el = n.nodeType === 3 ? n.parentElement : n;
  return el?.closest?.('.page') || null;
}

function _dwStartRange(page) {
  if (!page) return null;
  const pc = page.querySelector('.page-content[contenteditable="true"]');
  if (!pc) return null;
  const range = document.createRange();
  const walker = document.createTreeWalker(pc, NodeFilter.SHOW_TEXT);
  let firstText = walker.nextNode();
  // Do not place the caret inside a non-editable form/widget. Find the first
  // editable text node, otherwise use the page-content container itself.
  while (firstText && firstText.parentElement?.closest?.('[contenteditable="false"]')) firstText = walker.nextNode();
  if (firstText) {
    range.setStart(firstText, 0);
    range.collapse(true);
  } else {
    range.selectNodeContents(pc);
    range.collapse(true);
  }
  return range;
}

function summonCursor(page) {
  page = page || S.currentContextPage || _dwPageFromRange(_dwGetCursorRange()) || document.querySelector('#editorArea .page');
  if (!page) return false;
  const range = _dwStartRange(page);
  if (!range) return false;
  const sel = window.getSelection();
  try {
    sel.removeAllRanges();
    sel.addRange(range);
    S.lastRange = range.cloneRange();
    S.savedPasteRange = range.cloneRange();
    const pc = page.querySelector('.page-content[contenteditable="true"]');
    if (pc) pc.focus({preventScroll:true});
    // Re-apply after focus because some browsers replace the selection on focus.
    requestAnimationFrame(() => {
      try {
        const s = window.getSelection(); s.removeAllRanges(); s.addRange(range.cloneRange());
        S.lastRange = range.cloneRange();
      } catch(e) {}
    });
    return true;
  } catch (e) { return false; }
}

function _dwEnsureCursorOnCurrentPage() {
  const r = _dwGetCursorRange();
  if (r) return r;
  summonCursor(S.currentContextPage || document.querySelector('#editorArea .page'));
  return _dwGetCursorRange();
}

function locateCursor() {
  const range = _dwGetCursorRange();
  if (!range) {
    showToast('No cursor position to locate', 'info');
    return false;
  }
  const page = _dwPageFromRange(range);
  if (!page) return false;
  const pc = page.querySelector('.page-content[contenteditable="true"]');
  if (!pc) return false;

  // Scroll directly to the page containing the real caret, then restore the
  // actual selection so the browser draws its normal blinking caret.
  page.scrollIntoView({behavior:'smooth', block:'center', inline:'nearest'});
  pc.classList.add('dw-cursor-target');

  const restore = () => {
    try {
      pc.focus({preventScroll:true});
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range.cloneRange());
      S.lastRange = range.cloneRange();
      S.savedPasteRange = range.cloneRange();
    } catch (e) {}
  };
  requestAnimationFrame(restore);
  setTimeout(restore, 180);
  setTimeout(restore, 420);
  setTimeout(() => pc.classList.remove('dw-cursor-target'), 1800);
  return true;
}

function wcmAction(action) {
  closeWinMenu();
  if (action === 'paste') {
    navigator.clipboard.readText().then(t => document.execCommand('insertText', false, t)).catch(() => document.execCommand('paste'));
  } else if (action === 'pastePlain') {
    navigator.clipboard.readText().then(t => {
      const sel = window.getSelection();
      if (sel && sel.rangeCount) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        range.insertNode(document.createTextNode(t));
      }
    }).catch(() => showToast('Could not access clipboard', 'error'));
  } else if (action === 'locateCursor') {
    locateCursor();
  } else if (action === 'summonCursor') {
    summonCursor();
  } else if (action === 'selectAll') {
    const focused = document.activeElement;
    const pc = (focused && focused.classList && focused.classList.contains('page-content')) ? focused : document.querySelector('.page-content');
    if (pc) {
      pc.focus();
      const range = document.createRange();
      range.selectNodeContents(pc);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } else {
      document.execCommand('selectAll');
    }
  }
}

/* ═══════════════════════════════════════════════════════
   FONT SIZE
═══════════════════════════════════════════════════════ */
// Saved range for toolbar font-size (toolbar click blurs editor)
let _fsSavedRange = null;

// getComputedStyle always normalizes font-size to px, regardless of the unit
// it was set with. Our size inputs/steppers speak in points (like Word/Docs),
// so convert px -> pt (96px = 72pt) whenever we read a size back for display.
function _pxToPt(px) { return Math.round(px * 0.75); }

// Called on mousedown of the size input, before the click hands it focus
// (which would otherwise clear/move the editor's live selection).
function saveFsRange() {
  const sel = window.getSelection();
  if (sel && sel.rangeCount) _fsSavedRange = sel.getRangeAt(0).cloneRange();
}

function stepFont(d) {
  // The stepper buttons preventDefault their mousedown, so the live
  // selection is still intact here — save it for _doApplyFontSize.
  const sel = window.getSelection();
  if (sel && sel.rangeCount) _fsSavedRange = sel.getRangeAt(0).cloneRange();
  const el = document.getElementById('fontSize');
  const v = Math.min(144, Math.max(8, (+el.value || 12) + d));
  el.value = v;
  _doApplyFontSize(v);
}

function applyFontSizeInstant(size) {
  if (!size || size < 8 || size > 144) return;
  // Save current selection if we have one, else use last saved
  const sel = window.getSelection();
  if (sel && sel.rangeCount && !sel.getRangeAt(0).collapsed) {
    _fsSavedRange = sel.getRangeAt(0).cloneRange();
  }
  _doApplyFontSize(size);
  // Overwrite heading label to reflect manual size override
  const lblEl = document.getElementById('formatBlockLabel');
  if (lblEl) lblEl.textContent = 'Paragraph';
}

// Keep legacy name working
function applyFontSize(size) { applyFontSizeInstant(size); }

// Generic helper: walk all text nodes in a range and wrap each with a span carrying a CSS property.
// Avoids surroundContents which throws on cross-element selections.
// Returns the set of span elements touched, so callers can track the exact
// element they just styled instead of re-deriving it from selection later.
function _applyStyleToRange(range, cssProp, cssVal) {
  if (!range || range.collapsed) return [];
  const textNodes = [];
  const touched = [];
  const root = range.commonAncestorContainer;
  const walker = document.createTreeWalker(
    root.nodeType === 3 ? root.parentNode : root,
    NodeFilter.SHOW_TEXT,
    { acceptNode: n => range.intersectsNode(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT }
  );
  let n;
  while ((n = walker.nextNode())) textNodes.push(n);

  textNodes.forEach(tn => {
    let start = 0, end = tn.length;
    if (tn === range.startContainer) start = range.startOffset;
    if (tn === range.endContainer)   end   = range.endOffset;
    if (start >= end) return;
    if (start > 0) { tn = tn.splitText(start); end -= start; }
    if (end < tn.length) tn.splitText(end);

    // Reuse existing single-prop span if possible
    const par = tn.parentElement;
    if (par && par.tagName === 'SPAN' && par.childNodes.length === 1) {
      par.style[cssProp] = cssVal;
      touched.push(par);
      return;
    }
    const span = document.createElement('span');
    span.style[cssProp] = cssVal;
    tn.parentNode.insertBefore(span, tn);
    span.appendChild(tn);
    touched.push(span);
  });
  return touched;
}

// True if a range's start container is still a live node inside the editor
// (as opposed to a stale reference, or one pointing at toolbar markup).
function _fsRangeUsable(r) {
  if (!r || !r.startContainer || !r.startContainer.isConnected) return false;
  const el = r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer;
  return !!(el && el.closest && el.closest('.page-content[contenteditable="true"]'));
}

let _fsApplying = false;
// The exact span/element currently being resized across a run of repeated
// steps or keystrokes. Re-deriving the target from selection on every call
// is unreliable (the browser's selection often re-settles onto an outer
// ancestor after each DOM mutation) — so once we know the real element,
// we keep updating that same one directly until the user genuinely
// selects something else.
let _fsActiveSpan = null;

function _doApplyFontSize(size) {
  if (!size || size < 8 || size > 144) return;
  const sel = window.getSelection();

  // Continue resizing the element we were already resizing, unless the
  // user has made a fresh, genuine (non-collapsed) selection elsewhere.
  if (_fsActiveSpan && _fsActiveSpan.isConnected) {
    const live = (sel && sel.rangeCount) ? sel.getRangeAt(0) : null;
    const freshSelectionElsewhere = live && !live.collapsed && _fsRangeUsable(live) &&
      !_fsActiveSpan.contains(live.commonAncestorContainer) && _fsActiveSpan !== live.commonAncestorContainer;
    if (!freshSelectionElsewhere) {
      _fsApplying = true;
      _fsActiveSpan.style.fontSize = size + 'pt';
      try {
        const r = document.createRange();
        r.selectNodeContents(_fsActiveSpan);
        r.collapse(false);
        sel.removeAllRanges();
        sel.addRange(r);
        _fsSavedRange = r.cloneRange();
      } catch(e) {}
      setTimeout(() => { _fsApplying = false; }, 50);
      scheduleAutoSave();
      return;
    }
  }

  const liveRange = (sel && sel.rangeCount) ? sel.getRangeAt(0) : null;
  let range = null;

  // Prefer a genuine, current, non-collapsed selection in the editor.
  if (liveRange && !liveRange.collapsed && _fsRangeUsable(liveRange)) {
    range = liveRange.cloneRange();
  // Otherwise fall back to whatever we saved right before focus left the
  // editor (covers both collapsed carets and highlighted text — clicking
  // the size input/stepper always collapses or discards the live selection,
  // so this is the only reliable source once that's happened).
  } else if (_fsRangeUsable(_fsSavedRange)) {
    try {
      sel.removeAllRanges();
      sel.addRange(_fsSavedRange);
      range = _fsSavedRange.cloneRange();
    } catch(e) {}
  // Last resort: whatever the live selection currently is, even collapsed.
  } else if (liveRange && _fsRangeUsable(liveRange)) {
    range = liveRange.cloneRange();
  }
  if (!range) return;

  _fsApplying = true;
  if (range.collapsed) {
    // Caret only — apply to the containing block
    let node = range.startContainer;
    if (node.nodeType === 3) node = node.parentElement;
    if (node) { node.style.fontSize = size + 'pt'; _fsActiveSpan = node; }
  } else {
    const touched = _applyStyleToRange(range, 'fontSize', size + 'pt');
    _fsActiveSpan = (touched.length === 1) ? touched[0] : null;
    syncSnippetStyle(range, 'fontSize', size + 'pt');
  }

  // Re-save a fresh range so the *next* step/keystroke (which will again
  // collapse or lose the live selection) still knows where to apply.
  try {
    const sel2 = window.getSelection();
    if (sel2 && sel2.rangeCount) _fsSavedRange = sel2.getRangeAt(0).cloneRange();
  } catch(e) {}
  // Let the browser's post-mutation selectionchange noise pass before
  // trusting selection-driven syncing again.
  setTimeout(() => { _fsApplying = false; }, 50);

  scheduleAutoSave();
}

function syncFontSz() {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  let el = sel.getRangeAt(0).startContainer;
  if (el.nodeType === 3) el = el.parentElement;
  if (el) { const fs = parseInt(getComputedStyle(el).fontSize); if (!isNaN(fs)) document.getElementById('fontSize').value = _pxToPt(fs); }
}

function insertHR() {
  if (window.innerWidth <= 768) {
    // On mobile, show a lightweight bottom-sheet instead of inserting blindly
    _showHrInsertSheet();
    return;
  }
  _doInsertHR();
}

function _doInsertHR() {
  const hr = document.createElement('hr');
  hr.style.cssText = 'border:none;border-top:2px solid #ccc;margin:12px 0';
  document.execCommand('insertHTML', false, hr.outerHTML);
  document.querySelectorAll('#editorArea .page-content hr').forEach(wireHr);
}

function _showHrInsertSheet() {
  let sheet = document.getElementById('hrInsertSheet');
  if (!sheet) {
    sheet = document.createElement('div');
    sheet.id = 'hrInsertSheet';
    sheet.className = 'ctx-popup';
    const sw = HRX_COLORS.map(c => '<button class="hrx-sw" data-c="'+c+'" style="background:'+c+'" onclick="hrxInsPick(\''+c+'\')"></button>').join('');
    sheet.innerHTML = `
      <div class="popup-inner-scroll">
        <div class="hrx-head"><div class="hrx-title"><span class="material-symbols-outlined">horizontal_rule</span>New horizontal line</div></div>
        <div class="hrx-prev"><div class="hrx-line" id="hrxInsPrev"></div></div>
        <div class="cpp-section hrx-stylepick">
          <div class="cpp-section-label">Style</div>
          <div class="cpp-tiles c3">
            <button class="cpp-btn" data-st="solid" onclick="_hrInsertStyle('solid')"><svg width="32" height="4"><rect width="32" height="2" y="1" fill="currentColor"/></svg>Solid</button>
            <button class="cpp-btn" data-st="dotted" onclick="_hrInsertStyle('dotted')"><svg width="32" height="4"><line x1="1" y1="2" x2="31" y2="2" stroke="currentColor" stroke-width="2.5" stroke-dasharray="2,3" stroke-linecap="round"/></svg>Dotted</button>
            <button class="cpp-btn" data-st="dashed" onclick="_hrInsertStyle('dashed')"><svg width="32" height="4"><line x1="0" y1="2" x2="32" y2="2" stroke="currentColor" stroke-width="2" stroke-dasharray="7,4"/></svg>Dashed</button>
          </div>
        </div>
        <div class="cpp-section">
          <div class="cpp-section-label">Colour &amp; thickness</div>
          <div class="hrx-swatches">${sw}</div>
          <div class="cpp-field">
            <span class="cpp-color-label">Custom</span>
            <button class="cc-swatch-btn cc-sm" id="hrInsertColorInp_btn" title="HR color" onclick="openColorChooser('hrInsertColorInp',this)"><span class="cc-swatch-fill" style="background:#cccccc"></span></button>
            <input type="color" class="cpp-color-inp" id="hrInsertColorInp" value="#cccccc" style="display:none" oninput="hrxInsSync()">
          </div>
          <div class="cpp-field">
            <span class="cpp-color-label" style="width:52px">Thick</span>
            <input type="range" id="hrInsertWidth" min="1" max="10" value="2" oninput="document.getElementById('hrInsertWidthLbl').textContent=this.value+'px';hrxInsSync()">
            <span class="cpp-val" id="hrInsertWidthLbl">2px</span>
          </div>
        </div>
        <button class="cpp-primary-btn" onclick="_hrInsertConfirm()"><span class="material-symbols-outlined">add</span>Insert line</button>
      </div>`;
    document.body.appendChild(sheet);
  }
  sheet._selectedStyle = 'solid';
  document.getElementById('hrInsertColorInp').value = '#cccccc';
  document.getElementById('hrInsertWidth').value = 2;
  document.getElementById('hrInsertWidthLbl').textContent = '2px';
  const fill = sheet.querySelector('#hrInsertColorInp_btn .cc-swatch-fill'); if (fill) fill.style.background = '#cccccc';
  hrxInsSync();
  positionPopup(sheet, 0, 0);
  sheet.classList.add('open');
  showMobileSheetBackdrop();
}

function hrxInsPick(c) {
  const inp = document.getElementById('hrInsertColorInp'); if (!inp) return;
  inp.value = c;
  const fill = document.querySelector('#hrInsertColorInp_btn .cc-swatch-fill'); if (fill) fill.style.background = c;
  hrxInsSync();
}
function hrxInsSync() {
  const sheet = document.getElementById('hrInsertSheet'); if (!sheet) return;
  const st = sheet._selectedStyle || 'solid';
  const color = document.getElementById('hrInsertColorInp').value;
  const w = +document.getElementById('hrInsertWidth').value;
  sheet.querySelectorAll('[data-st]').forEach(b => b.classList.toggle('active', b.dataset.st === st));
  sheet.querySelectorAll('.hrx-sw').forEach(b => b.classList.toggle('active', b.dataset.c.toLowerCase() === color.toLowerCase()));
  hrxPaint(document.getElementById('hrxInsPrev'), {type:'solid', color, style:st, width:w, opacity:1});
}

function _hrInsertStyle(style) {
  const sheet = document.getElementById('hrInsertSheet');
  if (!sheet) return;
  sheet._selectedStyle = style;
  hrxInsSync();
}

function _hrInsertConfirm() {
  const sheet = document.getElementById('hrInsertSheet');
  const style = (sheet && sheet._selectedStyle) || 'solid';
  const color = document.getElementById('hrInsertColorInp')?.value || '#cccccc';
  const w = document.getElementById('hrInsertWidth')?.value || 2;
  sheet.classList.remove('open','bottom-sheet');
  hideMobileSheetBackdrop();
  const hr = document.createElement('hr');
  hr.style.cssText = `border:none;border-top:${w}px ${style} ${color};margin:12px 0;`;
  if (style !== 'solid') hr.dataset.hrLineStyle = style;
  document.execCommand('insertHTML', false, hr.outerHTML);
  document.querySelectorAll('#editorArea .page-content hr').forEach(wireHr);
}

/* ═══════════════════════════════════════════════════════
   BANNER — UI element / split-panel modal
   Banners are stored as semantic HTML with data-* action metadata.
   They are never converted to an image inside the editor/SCD.
═══════════════════════════════════════════════════════ */
let _bannerImageData = null;
let _editingBanner = null;
let _bannerSavedRange = null;

const BANNER_COPY_BASE = 'https://mahi902.github.io/Oryn/copy.html';
const BANNER_TEXT_LIMIT = 1500;
const BANNER_LINK_LIMIT = 2000;

function _bannerEl(id){ return document.getElementById(id); }
function _bannerActive(groupId){ return document.querySelector('#'+groupId+' .sm-chip.active, #'+groupId+' .bnr-layout-chip.active')?.dataset.v || 'none'; }
function _bannerTheme(groupId){ return 'auto'; }
function _bannerPlain(el){ return (el?.innerText || el?.textContent || '').replace(/\u00a0/g,' ').trim(); }
function _bannerLimitText(v){
  v = String(v ?? '');
  return v.length > BANNER_TEXT_LIMIT ? v.slice(0, BANNER_TEXT_LIMIT - 3) + '...' : v;
}
function _bannerLimitInput(el){
  if (!el) return '';
  if (el.value.length > BANNER_TEXT_LIMIT) el.value = _bannerLimitText(el.value);
  return el.value;
}
function _bannerCopyUrl(text){
  const content = String(text ?? '').slice(0, BANNER_TEXT_LIMIT);
  return BANNER_COPY_BASE + '#lcopy=' + encodeURIComponent(content);
}
function _bannerActionUrl(url, redir){
  const dest = _normalizeUrl(String(url || '').trim()).slice(0, BANNER_LINK_LIMIT);
  if (!dest) return '';
  return redir ? ((typeof REDIR !== 'undefined' && REDIR.enabled) ? REDIR_BASE + '#to=' + encodeURIComponent(dest) : dest) : dest;
}
function _bannerReadAction(zone, el, actionGroup, urlId, redirId, copyThemeId, copyText){
  const action = _bannerActive(actionGroup);
  const data = { action };
  if (action === 'link') {
    const raw = (_bannerEl(urlId)?.value || '').trim();
    data.url = raw.slice(0, BANNER_LINK_LIMIT);
    data.redir = !!_bannerEl(redirId)?.checked;
  } else if (action === 'copy') {
    data.theme = _bannerTheme(copyThemeId);
    if (copyText !== undefined) data.text = String(copyText).slice(0, BANNER_TEXT_LIMIT);
  }
  return data;
}
function _bannerSetAction(actionGroup, value){ imgChipSelById(actionGroup, value || 'none'); }
function _bannerSetTheme(groupId, value){ /* Copy theme controls removed; keep old saved data compatible. */ }

function _bannerResetControls(){
  _editingBanner = null;
  _bannerImageData = null;
  _bannerSavedRange = null;
  const f = _bannerEl('bnrImageFile'); if (f) f.value = '';
  const craft = _bannerEl('bnrCraftUrl'); if (craft) craft.value = '';
  const title = _bannerEl('bnrTitleField'); if (title) title.innerHTML = '';
  const desc = _bannerEl('bnrDescField'); if (desc) desc.innerHTML = '';
  const img = _bannerEl('bnrPreviewImg'); if (img){ img.src=''; img.style.display='none'; }
  const ph = _bannerEl('bnrImgPlaceholder'); if (ph) ph.style.display='flex';
  const lab = _bannerEl('bnrImgUploadLabel'); if (lab) lab.textContent = 'Click or drag to upload';
  const status = _bannerEl('bnrCraftStatus'); if (status) status.textContent = "Pulls the page's title & description and available preview image. You can edit anything after.";
  const border = _bannerEl('bnrBorderToggle'); if (border) border.checked = false;
  const bg = _bannerEl('bnrTextBg'); if (bg) bg.value = '#ffffff';
  const color = _bannerEl('bnrTextColor'); if (color) color.value = '#000000';
  const fs = _bannerEl('bnrFontSize'); if (fs) fs.value = '16';
  _bannerEl('bnrTextBg_btn')?.querySelector('.cc-swatch-fill')?.style.setProperty('background','#ffffff');
  _bannerEl('bnrTextColor_btn')?.querySelector('.cc-swatch-fill')?.style.setProperty('background','#000000');
  _bannerSetLayout('top');
  imgChipSelById('bnrTransitionRow','solid');
  [['bnrImgActionRow','none'],['bnrTitleActionRow','none'],['bnrDescActionRow','none'],
   ['bnrImgCopyThemeRow','auto'],['bnrTitleCopyThemeRow','auto'],['bnrDescCopyThemeRow','auto']].forEach(([g,v])=>_bannerSetTheme(g,v));
  ['bnrImgUrl','bnrTitleUrl','bnrDescUrl','bnrImgCopyText'].forEach(id=>{ const e=_bannerEl(id); if(e)e.value=''; });
  ['bnrImgRedir','bnrTitleRedir','bnrDescRedir'].forEach(id=>{ const e=_bannerEl(id); if(e)e.checked=true; });
  ['img','title','desc'].forEach(bnrZoneActionChange);
  bnrCharCount('bnrImgCopyText','bnrImgCopyCount');
  bnrRenderPreview();
  bnrTitleInput(); bnrDescInput();
}

function openBannerModal(){
  saveRange();
  _bannerSavedRange = S.lastRange ? S.lastRange.cloneRange() : null;
  _bannerResetControls();
  _editingBanner = null;
  const title = _bannerEl('bannerMdlTitle'); if(title) title.textContent='Insert Banner';
  const btn = _bannerEl('bnrInsertBtn'); if(btn) btn.innerHTML='<span class="material-symbols-outlined" style="font-size:16px;vertical-align:middle;margin-right:4px;">view_carousel</span>Insert Banner';
  _bnrFrom='start'; _bnrSyncBack();
  const _cp=_bannerEl('bnrChoosePreview'); if(_cp) _cp.textContent='';
  _bnrGo('start');
  setupBannerDZ();
  openMdl('bannerMdl');
}

function setupBannerDZ(){
  const z=_bannerEl('bnrImgUploadBtn'); const inp=_bannerEl('bnrImageFile');
  if(!z||!inp||z._bnrDzBound) return;
  z._bnrDzBound=true;
  z.ondragover=e=>{e.preventDefault();z.style.background='hsl(calc(var(--sc-h,210) + -4.6) calc(86.7% * var(--sc-s,1)) 94.1%)';};
  z.ondragleave=()=>{z.style.background='';};
  z.ondrop=e=>{e.preventDefault();z.style.background='';const f=e.dataTransfer.files[0];if(f) readBannerImage(f);};
}
function bnrPreviewImg(input){ if(input?.files?.[0]) readBannerImage(input.files[0]); }
function readBannerImage(file){
  if(!file.type.startsWith('image/')){showToast('Please choose an image file','error');return;}
  const r=new FileReader();
  r.onload=e=>{
    _bannerImageData=e.target.result;
    const img=_bannerEl('bnrPreviewImg'), ph=_bannerEl('bnrImgPlaceholder');
    if(img){img.src=_bannerImageData;img.style.display='block';}
    if(ph)ph.style.display='none';
    const lab=_bannerEl('bnrImgUploadLabel'); if(lab)lab.textContent=file.name||'Image loaded';
    bnrRenderPreview();
  };
  r.onerror=()=>showToast('Could not read image','error');
  r.readAsDataURL(file);
}
function bnrLayoutSel(btn){ if(!btn)return; _bannerSetLayout(btn.dataset.v||'top'); }
function _bannerSetLayout(layout){
  document.querySelectorAll('#bnrLayoutRow .bnr-layout-chip').forEach(b=>b.classList.toggle('active',b.dataset.v===layout));
  const p=_bannerEl('bnrPreview'); if(p)p.dataset.bannerLayout=layout;
}
function bnrCharCount(inputId,countId){
  const el=_bannerEl(inputId), out=_bannerEl(countId); if(!el||!out)return;
  if(el.value.length>BANNER_TEXT_LIMIT) el.value=_bannerLimitText(el.value);
  out.textContent=el.value.length+' / '+BANNER_TEXT_LIMIT;
  out.classList.toggle('warn',el.value.length>=BANNER_TEXT_LIMIT);
}
function bnrTitleInput(){
  const e=_bannerEl('bnrTitleField'); if(!e)return;
  const text=_bannerPlain(e); if(text.length>BANNER_TEXT_LIMIT){
    const clipped=_bannerLimitText(text); e.textContent=clipped; placeCaretEnd(e);
  }
  const c=_bannerEl('bnrTitleCount'); if(c)c.textContent='Title: '+_bannerPlain(e).length+' / '+BANNER_TEXT_LIMIT;
  if(c)c.classList.toggle('warn',_bannerPlain(e).length>=BANNER_TEXT_LIMIT);
}
function bnrDescInput(){
  const e=_bannerEl('bnrDescField'); if(!e)return;
  const text=_bannerPlain(e); if(text.length>BANNER_TEXT_LIMIT){
    const clipped=_bannerLimitText(text); e.textContent=clipped; placeCaretEnd(e);
  }
  const c=_bannerEl('bnrDescCount'); if(c)c.textContent='Description: '+_bannerPlain(e).length+' / '+BANNER_TEXT_LIMIT;
  if(c)c.classList.toggle('warn',_bannerPlain(e).length>=BANNER_TEXT_LIMIT);
}
function placeCaretEnd(el){
  try{const r=document.createRange(),s=window.getSelection();r.selectNodeContents(el);r.collapse(false);s.removeAllRanges();s.addRange(r);}catch(e){}
}
function bnrSaveSelRange(){
  saveRange();
}
function bnrApplyFontSize(size){
  const v=Math.max(8,Math.min(96,Number(size)||16));
  restoreRange();
  document.execCommand('fontSize',false,'7');
  const root=_bannerEl('bnrPreview');
  root?.querySelectorAll('font[size="7"]').forEach(n=>{n.removeAttribute('size');n.style.fontSize=v+'pt';});
  _bannerEl('bnrFontSize').value=v;
  _bannerEl('bnrFontSize').blur();
}
function bnrApplyTextColor(color){ restoreRange(); document.execCommand('foreColor',false,color); }
function bnrZoneActionChange(zone){
  const map={img:['bnrImgActionRow','bnrImgLinkSub','bnrImgCopySub'],title:['bnrTitleActionRow','bnrTitleLinkSub','bnrTitleCopySub'],desc:['bnrDescActionRow','bnrDescLinkSub','bnrDescCopySub']};
  const m=map[zone]; if(!m)return;
  const v=_bannerActive(m[0]);
  _bannerEl(m[1])?.classList.toggle('show',v==='link');
  _bannerEl(m[2])?.classList.toggle('show',v==='copy');
  if(zone==='img' && v==='copy') bnrCharCount('bnrImgCopyText','bnrImgCopyCount');
}
function bnrRenderPreview(){
  const p=_bannerEl('bnrPreview'); if(!p)return;
  const layout=_bannerActive('bnrLayoutRow');
  p.dataset.bannerLayout=layout||'top';
  p.classList.toggle('sc-banner-bordered',!!_bannerEl('bnrBorderToggle')?.checked);
  p.classList.toggle('sc-banner-fade',_bannerActive('bnrTransitionRow')==='fade');
  p.style.setProperty('--sc-banner-text-bg',_bannerEl('bnrTextBg')?.value||'#fff');
}
function _bannerReadPreviewAction(kind){
  const cfg={img:{g:'bnrImgActionRow',u:'bnrImgUrl',r:'bnrImgRedir',t:'bnrImgCopyThemeRow',c:_bannerEl('bnrImgCopyText')?.value||''},title:{g:'bnrTitleActionRow',u:'bnrTitleUrl',r:'bnrTitleRedir',t:'bnrTitleCopyThemeRow',c:_bannerPlain(_bannerEl('bnrTitleField'))},desc:{g:'bnrDescActionRow',u:'bnrDescUrl',r:'bnrDescRedir',t:'bnrDescCopyThemeRow',c:_bannerPlain(_bannerEl('bnrDescField'))}}[kind];
  const out=_bannerReadAction(kind,null,cfg.g,cfg.u,cfg.r,cfg.t,cfg.c); return out;
}
/* ── Banner guided flow: start → (link → choose) → edit ── */
let _bnrFrom = 'start';   // where Back in the editor goes: 'start' | 'choose' | 'none' (editing an existing banner)
function _bnrGo(stage) {
  if (!window.SCFlow) return;
  SCFlow.go('bannerMdl', stage);
  if (stage === 'edit') SCFlow.togglePreview('bannerMdl', false);
}
function _bnrSyncBack() {
  const b = _bannerEl('bnrEdBack'); if (!b) return;
  b.style.display = _bnrFrom === 'none' ? 'none' : '';
  const l = b.querySelector('.bn-back-l');
  if (l) l.textContent = _bnrFrom === 'choose' ? 'Back' : 'Change how to craft';
}
function bnrEdBack() {
  if (_bnrFrom === 'choose') { bnrSetChoosePreview(); _bnrGo('choose'); }
  else _bnrGo('start');
}
function bnrStart(mode) {
  if (mode === 'link') { _bnrGo('link'); setTimeout(() => _bannerEl('bnrCraftUrl')?.focus(), 80); return; }
  _bnrFrom = 'start'; _bnrSyncBack();
  _bnrGo('edit'); bnrRenderPreview();
}
function bnrSetChoosePreview() {
  const host = _bannerEl('bnrChoosePreview'), src = _bannerEl('bnrPreview');
  if (!host || !src) return;
  host.textContent = '';
  const c = src.cloneNode(true);
  c.removeAttribute('id');
  c.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
  c.querySelectorAll('[contenteditable]').forEach(e => e.setAttribute('contenteditable', 'false'));
  c.querySelectorAll('[onclick]').forEach(e => e.removeAttribute('onclick'));
  host.appendChild(c);
}
function bnrAfterCraft() {
  _bnrFrom = 'choose'; _bnrSyncBack();
  bnrSetChoosePreview();
  _bnrGo('choose');
}
function bnrChoose(mode) {
  if (mode === 'insert') { insertBanner(); return; }
  _bnrFrom = 'choose'; _bnrSyncBack();
  _bnrGo('edit'); bnrRenderPreview();
}

function craftBanner(){
  const raw=(_bannerEl('bnrCraftUrl')?.value||'').trim();
  const url=_normalizeUrl(raw).slice(0,BANNER_LINK_LIMIT);
  if(!url){showToast('Enter a page link first','error');return;}
  const btn=_bannerEl('bnrCraftBtn'),status=_bannerEl('bnrCraftStatus');
  if(btn){btn.disabled=true;btn.textContent='Crafting…';}
  if(status)status.textContent='Reading page metadata…';
  const readDirect=()=>fetch(url,{method:'GET',mode:'cors',redirect:'follow',credentials:'omit',cache:'no-store'}).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.text();});
  const readFallback=()=>fetch('https://api.allorigins.win/raw?url='+encodeURIComponent(url),{mode:'cors',cache:'no-store'}).then(r=>{if(!r.ok)throw new Error('Fallback HTTP '+r.status);return r.text();});
  readDirect().catch(()=>readFallback())
    .then(html=>{
      const doc=new DOMParser().parseFromString(html,'text/html');
      const firstMeta=(names)=>{for(const n of names){const q=doc.querySelector('meta[property="'+n+'"],meta[name="'+n+'"]');if(q?.content)return q.content.trim();}return '';};
      const title=(firstMeta(['og:title','twitter:title'])||doc.title||url).trim();
      const desc=(firstMeta(['og:description','twitter:description','description'])||'').trim();
      const image=firstMeta(['og:image','twitter:image','twitter:image:src']);
      const te=_bannerEl('bnrTitleField'),de=_bannerEl('bnrDescField');
      if(te)te.textContent=_bannerLimitText(title); if(de)de.textContent=_bannerLimitText(desc);
      if(image){_bannerImageData=new URL(image,url).href;const im=_bannerEl('bnrPreviewImg'),ph=_bannerEl('bnrImgPlaceholder');if(im){im.src=_bannerImageData;im.style.display='block';}if(ph)ph.style.display='none';}
      ['bnrImgActionRow','bnrTitleActionRow','bnrDescActionRow'].forEach(g=>_bannerSetAction(g,'link'));
      ['bnrImgUrl','bnrTitleUrl','bnrDescUrl'].forEach(id=>{const e=_bannerEl(id);if(e)e.value=url;});
      ['bnrImgRedir','bnrTitleRedir','bnrDescRedir'].forEach(id=>{const e=_bannerEl(id);if(e)e.checked=true;});
      ['img','title','desc'].forEach(bnrZoneActionChange);
      bnrTitleInput();bnrDescInput();bnrRenderPreview();
      if(status)status.textContent='Crafted from page metadata. Image used when the page exposes a preview image.';
      showToast('Banner crafted','success');
      bnrAfterCraft();
    })
    .catch(err=>{console.warn('[Sugarcane] craftBanner',err);if(status)status.textContent='Could not read that page directly. The site may block browser requests (CORS).';showToast('Could not craft from that link — try setting the fields manually','error');})
    .finally(()=>{if(btn){btn.disabled=false;btn.textContent='Craft Banner';}});
}

function _bannerApplyToPreview(data){
  const img=_bannerEl('bnrPreviewImg'),ph=_bannerEl('bnrImgPlaceholder');
  if(data.image){if(img){img.src=data.image;img.style.display='block';}if(ph)ph.style.display='none';_bannerImageData=data.image;}
  else {if(img){img.src='';img.style.display='none';}if(ph)ph.style.display='flex';_bannerImageData=null;}
  const t=_bannerEl('bnrTitleField'),d=_bannerEl('bnrDescField');
  if(t)t.innerHTML=data.titleHtml||''; if(d)d.innerHTML=data.descHtml||'';
  _bannerSetLayout(data.layout||'top');
  const border=_bannerEl('bnrBorderToggle');if(border)border.checked=!!data.border;
  const bg=_bannerEl('bnrTextBg');if(bg){bg.value=data.textBg||'#fff';_bannerEl('bnrTextBg_btn')?.querySelector('.cc-swatch-fill')?.style.setProperty('background',bg.value);}
  imgChipSelById('bnrTransitionRow',data.transition||'solid');
  const setZone=(kind,a)=>{
    const m={img:['bnrImgActionRow','bnrImgUrl','bnrImgRedir','bnrImgCopyThemeRow'],title:['bnrTitleActionRow','bnrTitleUrl','bnrTitleRedir','bnrTitleCopyThemeRow'],desc:['bnrDescActionRow','bnrDescUrl','bnrDescRedir','bnrDescCopyThemeRow']}[kind];
    _bannerSetAction(m[0],a?.action||'none'); if(_bannerEl(m[1]))_bannerEl(m[1]).value=a?.url||''; if(_bannerEl(m[2]))_bannerEl(m[2]).checked=a?.redir!==false; _bannerSetTheme(m[3],'auto');
    if(kind==='img' && _bannerEl('bnrImgCopyText'))_bannerEl('bnrImgCopyText').value=a?.text||'';
    bnrZoneActionChange(kind);
  };
  setZone('img',data.imgAction);setZone('title',data.titleAction);setZone('desc',data.descAction);
  bnrTitleInput();bnrDescInput();bnrCharCount('bnrImgCopyText','bnrImgCopyCount');bnrRenderPreview();
}
function openEditBanner(){
  const target=window._bannerPopupTarget;
  if(!target)return;
  hideBannerPopup();
  _editingBanner=target;
  _bannerImageData=target.querySelector('.sc-banner-img-wrap img')?.getAttribute('src')||null;
  _bannerApplyToPreview({
    titleHtml:target.querySelector('.sc-banner-title')?.innerHTML||'',
    descHtml:target.querySelector('.sc-banner-desc')?.innerHTML||'',
    image:_bannerImageData,
    layout:target.dataset.bannerLayout||'top',
    border:target.classList.contains('sc-banner-bordered'),
    textBg:target.style.getPropertyValue('--sc-banner-text-bg')||'#fff',
    transition:target.classList.contains('sc-banner-fade')?'fade':'solid',
    imgAction:{action:target.querySelector('.sc-banner-img-wrap')?.dataset.bannerAction||'none',url:target.querySelector('.sc-banner-img-wrap')?.dataset.bannerUrl||'',redir:target.querySelector('.sc-banner-img-wrap')?.dataset.bannerRedir!=='false',theme:target.querySelector('.sc-banner-img-wrap')?.dataset.bannerCopyTheme||'auto',text:target.querySelector('.sc-banner-img-wrap')?.dataset.bannerCopyText||''},
    titleAction:{action:target.querySelector('.sc-banner-title')?.dataset.bannerAction||'none',url:target.querySelector('.sc-banner-title')?.dataset.bannerUrl||'',redir:target.querySelector('.sc-banner-title')?.dataset.bannerRedir!=='false',theme:target.querySelector('.sc-banner-title')?.dataset.bannerCopyTheme||'auto'},
    descAction:{action:target.querySelector('.sc-banner-desc')?.dataset.bannerAction||'none',url:target.querySelector('.sc-banner-desc')?.dataset.bannerUrl||'',redir:target.querySelector('.sc-banner-desc')?.dataset.bannerRedir!=='false',theme:target.querySelector('.sc-banner-desc')?.dataset.bannerCopyTheme||'auto'}
  });
  const title=_bannerEl('bannerMdlTitle');if(title)title.textContent='Edit Banner';
  const btn=_bannerEl('bnrInsertBtn');if(btn)btn.innerHTML='<span class="material-symbols-outlined" style="font-size:16px;vertical-align:middle;margin-right:4px;">save</span>Save Banner';
  _bnrFrom='none'; _bnrSyncBack(); _bnrGo('edit');
  setupBannerDZ();openMdl('bannerMdl');
}
function _bannerApplyAction(el,cfg,fallbackText){
  el.dataset.bannerAction=cfg.action||'none';
  if(cfg.action==='link'){
    el.dataset.bannerUrl=(cfg.url||'').slice(0,BANNER_LINK_LIMIT);
    el.dataset.bannerRedir=cfg.redir===false?'false':'true';
    delete el.dataset.bannerCopyTheme; delete el.dataset.bannerCopyText;
  }else if(cfg.action==='copy'){
    el.dataset.bannerCopyTheme=cfg.theme||'auto';
    if(cfg.text!==undefined)el.dataset.bannerCopyText=String(cfg.text).slice(0,BANNER_TEXT_LIMIT);
    else delete el.dataset.bannerCopyText;
    delete el.dataset.bannerUrl; delete el.dataset.bannerRedir;
  }else{
    delete el.dataset.bannerUrl;delete el.dataset.bannerRedir;delete el.dataset.bannerCopyTheme;delete el.dataset.bannerCopyText;
  }
  const actionable = cfg.action && cfg.action !== 'none';
  el.style.cursor = actionable ? 'pointer' : '';
  el.style.pointerEvents = actionable ? 'auto' : 'none';
  if(!el.dataset.bannerBound)_wireBannerPart(el);
}
function _wireBannerPart(el){
  if(!el||el.dataset.bannerBound)return; el.dataset.bannerBound='1';
  el.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();handleBannerPartClick(el,e);});
  el.addEventListener('mousedown',e=>{if(e.button===0)e.stopPropagation();});
  el.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();showBannerPopup(el.closest('.sc-banner'),e.clientX,e.clientY);});
}
function _bannerActionText(el){return el.dataset.bannerCopyText!==undefined?el.dataset.bannerCopyText:_bannerPlain(el);}
function handleBannerPartClick(el,e){
  const action=el.dataset.bannerAction||'none';
  if(action==='link'){
    const raw=el.dataset.bannerUrl||'';if(!raw)return;
    const href=_bannerActionUrl(raw,el.dataset.bannerRedir!=='false');if(href)window.open(href,'_blank','noopener,noreferrer');
  }else if(action==='copy'){
    const url=_bannerCopyUrl(_bannerActionText(el));
    if(url) window.location.assign(url);
  }
}
function showBannerPopup(banner,x,y){
  if(!banner)return; window._bannerPopupTarget=banner;
  const lb=_bannerEl('bannerLockBtn'); if(lb){ const locked=isBannerLocked(banner); lb.innerHTML='<span class=\"material-symbols-outlined\">'+(locked?'lock':'lock_open')+'</span>'+(locked?'Unlock':'Lock'); }
  banner.classList.add('selected');
  const pop=_bannerEl('bannerPopup'); if(!pop)return;
  pop.classList.add('open');positionPopup(pop,x,y);
}
function hideBannerPopup(){const p=_bannerEl('bannerPopup');if(p)p.classList.remove('open','bottom-sheet');hideMobileSheetBackdrop();if(window._bannerPopupTarget)window._bannerPopupTarget.classList.remove('selected');window._bannerPopupTarget=null;}
function bannerPopupDelete(){const b=window._bannerPopupTarget;if(!b)return;const host=b.parentElement&&b.parentElement.classList.contains('sc-banner-shield')?b.parentElement:b;host.remove();hideBannerPopup();checkContent();scheduleAutoSave();}
function isBannerLocked(banner){ return banner?.dataset.bannerLocked==='true'; }
function setBannerLocked(banner, locked){
  if(!banner)return;
  banner.dataset.bannerLocked=locked?'true':'false';
  banner.classList.toggle('sc-banner-locked',!!locked);
  if(locked) S.lockedImgs.add(banner); else S.lockedImgs.delete(banner);
  if(S.selImg===banner) { if(locked) hideResizeH(); else showResizeH(banner); }
  scheduleAutoSave();
}
function toggleBannerLock(){ const b=window._bannerPopupTarget;if(!b)return;setBannerLocked(b,!isBannerLocked(b));showBannerPopup(b,Math.max(10,b.getBoundingClientRect().left),Math.max(10,b.getBoundingClientRect().top)); }
function _bannerCaretToPageStart(banner){
  const pc = banner && banner.closest ? banner.closest('.page-content') : null;
  if(!pc) return;
  try{
    pc.focus({preventScroll:true});
    const sel=window.getSelection();
    const r=document.createRange();
    r.selectNodeContents(pc);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  }catch(e){ try{pc.focus();}catch(_){} }
}

/*
 * BANNER INPUT MODEL
 * ------------------
 * A banner is NOT an image drag target on mousedown/touchstart.
 * The old code called startImgDrag() immediately, and startImgDrag()
 * calls preventDefault(), so the browser never got a chance to place
 * a caret/focus the contenteditable page.  A simple click was therefore
 * treated as the beginning of a drag.
 *
 * Banners are now click-through for editing purposes:
 *   - press/tap = select banner, but do NOT cancel the browser gesture
 *   - movement past a small threshold = start the existing image drag
 *   - click/tap without movement = caret goes to the start of the page
 *   - banner contents are protected by beforeinput/keydown rather than
 *     a contenteditable=false island, which avoids Chrome's nested
 *     contenteditable focus bug.
 */
function wireBanner(banner){
  if(!banner || banner.dataset.bannerBound) return;
  banner.dataset.bannerBound='1';
  banner.classList.remove('selected');

  // Remove any old non-editable wrapper. It is the source of the
  // nested-contenteditable focus problem. Keep the banner as a normal
  // child of the editable page instead.
  const shield=banner.parentElement;
  if(shield && shield.classList.contains('sc-banner-shield')){
    shield.removeAttribute('contenteditable');
    const parent=shield.parentNode;
    if(parent){
      parent.insertBefore(banner,shield);
      shield.remove();
    }
  }

  // Never leave contenteditable=false on the banner or its editable-looking
  // descendants. Protection is handled by the event guards below.
  banner.removeAttribute('contenteditable');
  banner.querySelectorAll('[contenteditable]').forEach(el=>el.removeAttribute('contenteditable'));
  banner.style.userSelect='none';
  banner.style.webkitUserSelect='none';
  banner.style.touchAction='pan-y';

  banner.querySelectorAll('.sc-banner-img-wrap,.sc-banner-title,.sc-banner-desc').forEach(el=>{
    const actionable=el.dataset.bannerAction && el.dataset.bannerAction!=='none';
    el.style.pointerEvents=actionable?'auto':'none';
  });

  if(isBannerLocked(banner)) S.lockedImgs.add(banner);

  let down=null;
  let dragging=false;

  const isActionPart = target => !!(target && target.closest &&
    target.closest('.sc-banner-img-wrap,.sc-banner-title,.sc-banner-desc')?.dataset.bannerAction &&
    target.closest('.sc-banner-img-wrap,.sc-banner-title,.sc-banner-desc').dataset.bannerAction !== 'none');

  banner.addEventListener('pointerdown', e=>{
    if(e.button!==0) return;
    if(isActionPart(e.target)) return;

    down={x:e.clientX,y:e.clientY,original:e};
    dragging=false;
    pickImg(banner);

    // Do NOT preventDefault here. The browser must be allowed to start
    // the normal editable-page focus/keyboard gesture.
    requestAnimationFrame(()=>_bannerCaretToPageStart(banner));
  }, {capture:true});

  banner.addEventListener('pointermove', e=>{
    if(!down || dragging || e.pointerId!==down.original.pointerId) return;
    const dx=e.clientX-down.x, dy=e.clientY-down.y;
    if(Math.hypot(dx,dy)<7) return;

    dragging=true;
    const original=down.original;
    down=null;

    // Only now is this a drag. The existing drag engine may consume the
    // gesture because the user has actually moved the banner.
    try{ startImgDrag(original,banner); }catch(_){}
  }, {capture:true});

  const finishPointer=e=>{
    if(!down) return;
    if(e.pointerId!==undefined && e.pointerId!==down.original.pointerId) return;
    const wasDrag=dragging;
    down=null;
    dragging=false;
    if(!wasDrag) _bannerCaretToPageStart(banner);
  };
  banner.addEventListener('pointerup',finishPointer,{capture:true});
  banner.addEventListener('pointercancel',()=>{down=null;dragging=false;},{capture:true});

  // Protect the banner from actual editing if the caret ever lands inside
  // it due to browser selection quirks. Immediately move the caret out.
  banner.addEventListener('beforeinput',e=>{
    if(e.inputType && e.inputType!=='historyUndo' && e.inputType!=='historyRedo'){
      e.preventDefault();
      _bannerCaretToPageStart(banner);
    }
  },true);
  banner.addEventListener('keydown',e=>{
    if(e.key==='Tab') return;
    e.preventDefault();
    _bannerCaretToPageStart(banner);
  },true);

  // Actionable banner zones still perform their configured action.
  banner.addEventListener('click',e=>{
    const part=e.target.closest?.('.sc-banner-img-wrap,.sc-banner-title,.sc-banner-desc');
    if(part && part.dataset.bannerAction && part.dataset.bannerAction!=='none'){
      e.preventDefault();
      e.stopPropagation();
      handleBannerPartClick(part,e);
      return;
    }

    // Ordinary banner click: focus the page, place caret at page start.
    e.preventDefault();
    e.stopPropagation();
    pickImg(banner);
    _bannerCaretToPageStart(banner);
  });

  banner.addEventListener('contextmenu',e=>{
    e.preventDefault();
    e.stopPropagation();
    pickImg(banner);
    showBannerPopup(banner,e.clientX,e.clientY);
  });
}
function insertBanner(){
  const title=_bannerEl('bnrTitleField'),desc=_bannerEl('bnrDescField');
  const titleText=_bannerPlain(title),descText=_bannerPlain(desc);
  if(titleText.length>BANNER_TEXT_LIMIT||descText.length>BANNER_TEXT_LIMIT){showToast('Banner title and description must be 1500 characters or less','error');return;}
  const layout=_bannerActive('bnrLayoutRow')||'top';
  const banner=_bannerEl('bnrPreview')?.cloneNode(true);
  if(!banner){showToast('Banner preview unavailable','error');return;}
  banner.removeAttribute('id');
  banner.querySelectorAll('[id]').forEach(e=>e.removeAttribute('id'));
  banner.querySelectorAll('[contenteditable]').forEach(e=>e.setAttribute('contenteditable','false'));
  banner.querySelectorAll('img').forEach(e=>{e.draggable=false;e.removeAttribute('onclick');});
  banner.querySelectorAll('.sc-banner-img-wrap').forEach(e=>e.removeAttribute('onclick'));
  banner.dataset.bannerLayout=layout;
  banner.classList.toggle('sc-banner-bordered',!!_bannerEl('bnrBorderToggle')?.checked);
  banner.classList.toggle('sc-banner-fade',_bannerActive('bnrTransitionRow')==='fade');
  banner.style.setProperty('--sc-banner-text-bg',_bannerEl('bnrTextBg')?.value||'#fff');
  const actions={
    img:_bannerReadPreviewAction('img'),
    title:_bannerReadPreviewAction('title'),
    desc:_bannerReadPreviewAction('desc')
  };
  if(_bannerActive('bnrImgActionRow')==='copy')actions.img.text=_bannerEl('bnrImgCopyText')?.value||'';
  _bannerApplyAction(banner.querySelector('.sc-banner-img-wrap'),actions.img,'');
  _bannerApplyAction(banner.querySelector('.sc-banner-title'),actions.title,titleText);
  _bannerApplyAction(banner.querySelector('.sc-banner-desc'),actions.desc,descText);
  const liveImg=banner.querySelector('.sc-banner-img-wrap img');
  if(liveImg && liveImg.getAttribute('src')) liveImg.style.pointerEvents='none';
  if(_editingBanner){
    _editingBanner.replaceWith(banner);
    _editingBanner=null;
  }else{
    restoreRange();
    insertAtCursor(banner);
  }
  banner.style.maxWidth='100%'; banner.style.width='min(100%, 520px)'; banner.style.height='auto'; banner.style.boxSizing='border-box'; banner.style.display='flex';
  wireBanner(banner);
  closeMdl('bannerMdl');
  _bannerImageData=null;
  if(_bannerEl('bnrImageFile'))_bannerEl('bnrImageFile').value='';
  checkContent();scheduleAutoSave();
}

/* ═══════════════════════════════════════════════════════
   SCFlow — tiny stage engine for guided (multi-step) modals.
   Markup: .mbox.scf-box[data-stage] > … > .scf-stage[data-stage="name"]
   Use:    SCFlow.go('someMdl','stageName')  /  SCFlow.stage('someMdl')
   Pair with a SCModal CFG entry (gate / label) so the universal footer follows the stage.
═══════════════════════════════════════════════════════ */
const SCFlow = {
  box(id) { return document.querySelector('#' + id + ' .scf-box'); },
  stage(id) { const b = this.box(id); return b ? b.dataset.stage : null; },
  togglePreview(id, force) {
    const m = document.getElementById(id); const v = m && m.querySelector('.scf-ed-view'); if (!v) return;
    const c = force !== undefined ? !!force : !v.classList.contains('collapsed');
    v.classList.toggle('collapsed', c);
    const b = v.querySelector('.scf-prev-toggle');
    if (b) { b.title = c ? 'Expand preview' : 'Collapse preview'; b.firstElementChild.innerHTML = c ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 9l4-4 4 4M8 15l4 4 4-4"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6l4 4 4-4M8 18l4-4 4 4"/></svg>'; }
  },
  go(id, name) {
    const b = this.box(id); if (!b) return;
    b.dataset.stage = name;
    b.querySelectorAll('.scf-stage').forEach(s => s.classList.toggle('on', s.dataset.stage === name));
    const body = b.querySelector('.sc-body'); if (body) body.scrollTop = 0;
    const m = document.getElementById(id); if (m && m._scRefresh) m._scRefresh();
  }
};
window.SCFlow = SCFlow;

/* ═══════════════════════════════════════════════════════
   IMAGE — guided modal (source → choose → edit)
═══════════════════════════════════════════════════════ */
let _fabricCanvas = null, _croppedImgData = null, _editingImg = null, _imgName = '', _imgDriveLoaded = false;

function _imgEl(id) { return document.getElementById(id); }
function _imgRefresh() { const m = _imgEl('imageMdl'); if (m && m._scRefresh) m._scRefresh(); }

function openImageModal() {
  saveRange();
  _imgCfgMode = false; imgCfgLock(false);
  _editingImg = null; _croppedImgData = null; S.imgData = null; _imgName = ''; _imgDriveLoaded = false;
  imgResetControls();
  if (imgDefOn()) imgDefApplyToControls(imgDefGet());
  _imgEl('imageFile').value = '';
  _imgEl('imgUrlInput').value = '';
  _imgEl('imgUrlGrid').innerHTML = '';
  _imgEl('imgDriveGrid').innerHTML = '';
  imgUrlStatus('Paste a direct image link, or a web page to pick from all of its images.');
  imgGenReset();
  imgSetPreview(null);
  imgRenderPicked();
  imgTogglePreview(false);
  _imgEl('imgEdBack').style.display = '';
  const dt = _imgEl('imgSrcDriveTab');
  if (dt) dt.style.display = (typeof _googleUser !== 'undefined' && _googleUser) ? '' : 'none';
  const wt = _imgEl('imgSrcWebTab'); if (wt) wt.style.display = navigator.onLine ? '' : 'none';
  _imgWeb = { q: '', page: 1, more: false, busy: false };
  _imgEl('imgWebInput').value = ''; _imgEl('imgWebGrid').innerHTML = ''; _imgEl('imgWebMore').style.display = 'none'; imgWebStatus('Search free photos from Openverse.');
  imgSrcTab('upload', true);
  SCFlow.go('imageMdl', 'source');
  setupImgDZ();
  openMdl('imageMdl');
  imgGenCheck();
}

function imgResetControls() {
  _imgEl('imgOpacity').value = 100; _imgEl('imgOpacityVal').textContent = '100%';
  _imgEl('imgRadius').value = 0; _imgEl('imgRadiusVal').textContent = '0%';
  _imgEl('imgBorderSize').value = 2; _imgEl('imgBorderSizeVal').textContent = '2px';
  imgChipSelById('imgBorderStyle', 'none');
  resetImgOnClickFields();
  imgChipSelById('imgProperty', (typeof solidImgDefault === 'function' && solidImgDefault()) ? 'solid' : 'image');
  _imgEl('imgAltText').value = '';
  _imgEl('imgCropPreviewNote').style.display = 'none';
  const p = _imgEl('imagePreview'); p.style.opacity = ''; p.style.border = ''; p.style.borderRadius = '';
}

function imgTogglePreview(force) { SCFlow.togglePreview('imageMdl', force); }

function imgSetPreview(src) {
  ['imagePreview', 'imgChoosePreview'].forEach(id => {
    const el = _imgEl(id); if (!el) return;
    if (src) { el.src = src; el.style.display = 'block'; }
    else { el.removeAttribute('src'); el.style.display = 'none'; }
  });
  const lb = _imgEl('imgPreviewLabel'); if (lb) lb.textContent = src ? (_imgName || 'Image loaded') : 'No image loaded yet';
}

function imgRenderPicked() {
  const box = _imgEl('imgPicked');
  if (!S.imgData) { box.classList.remove('show'); return; }
  _imgEl('imgPickedThumb').src = S.imgData;
  _imgEl('imgPickedName').textContent = _imgName || 'Image selected';
  box.classList.add('show');
}

/* single entry point for "an image was chosen" — from upload, URL or Drive */
function imgSetImage(src, name) {
  S.imgData = src; _croppedImgData = null; _imgName = name || 'Image';
  _imgEl('imgCropPreviewNote').style.display = 'none';
  imgSetPreview(src); imgRenderPicked(); imgCtrlPreview(); _imgRefresh();
}
function imgClearPick() {
  S.imgData = null; _croppedImgData = null; _imgName = '';
  _imgEl('imageFile').value = '';
  document.querySelectorAll('#imageMdl .scf-thumb.on').forEach(b => b.classList.remove('on'));
  imgSetPreview(null); imgRenderPicked(); _imgRefresh();
}

function imgSrcTab(name, silent) {
  document.querySelectorAll('#imgSrcSeg .scf-seg-btn').forEach(b => b.classList.toggle('on', b.dataset.src === name));
  document.querySelectorAll('#imageMdl .scf-pane').forEach(p => p.classList.toggle('on', p.dataset.pane === name));
  if (name === 'drive' && !silent) imgLoadDrive();
  if (name === 'url' && !silent) setTimeout(() => _imgEl('imgUrlInput').focus(), 60);
if (name === 'web' && !silent) setTimeout(() => _imgEl('imgWebInput').focus(), 60);
try { const ab = document.querySelector('#imgSrcSeg .scf-seg-btn.on'); if (ab) ab.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {}
  if (name === 'gen' && !silent) setTimeout(() => _imgEl('imgGenPrompt').focus(), 60);
}

function setupImgDZ() {
  const btn = _imgEl('imgUploadBtn');
  btn.ondragover = e => { e.preventDefault(); btn.classList.add('drag'); };
  btn.ondragleave = () => btn.classList.remove('drag');
  btn.ondrop = e => { e.preventDefault(); btn.classList.remove('drag'); const f = e.dataTransfer.files[0]; if (f) readImgFile(f); };
}

function previewImg(input) { if (input.files[0]) readImgFile(input.files[0]); }
function readImgFile(file) {
  if (!file.type || !file.type.startsWith('image/')) { showToast('Please choose an image file', 'error'); return; }
  const r = new FileReader();
  r.onload = e => imgSetImage(e.target.result, file.name || 'Image');
  r.onerror = () => showToast('Could not read that file', 'error');
  r.readAsDataURL(file);
}

/* ── Generate source: on-device text-to-image (SDXS one-step). Tab appears only when AI Features + Sugarcane are on AND the image model is downloaded. ── */
let _igWorker = null, _igBusy = false, _igTimer = null, _igId = 0;
function imgGenStatus(t) { const s = _imgEl('imgGenStatus'); if (s) s.textContent = t; }
function imgGenLoadHelper() {
  if (window.AIImage) return Promise.resolve();
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = SP_AI + 'aiimage.js?v=225'; s.onload = res; s.onerror = () => rej(new Error('helper')); document.head.appendChild(s); });
}
async function imgGenCheck() {
  const tab = _imgEl('imgSrcGenTab'); if (tab) tab.style.display = 'none';
  if (typeof spGatingOk !== 'function' || !spGatingOk()) return;
  try { await imgGenLoadHelper(); if (await AIImage.installed() && tab) tab.style.display = ''; } catch (e) {}
}
function imgGenEnd() {
  _igBusy = false; clearInterval(_igTimer); _igTimer = null;
  if (_igWorker) { _igWorker.terminate(); _igWorker = null; }   // frees all model memory
  const l = _imgEl('imgGenGoLbl'); if (l) l.textContent = 'Generate';
  const p = _imgEl('imgGenPrompt'); if (p) p.disabled = false;
}
function imgGenReset() {
  if (_igBusy) imgGenEnd();
  const p = _imgEl('imgGenPrompt'); if (p) p.value = '';
  imgGenStatus('A fun, low-quality picture made on this device. It can take a while.');
}
function imgGenStart() {
  if (_igBusy) { imgGenEnd(); imgGenStatus('Cancelled.'); return; }
  const prompt = _imgEl('imgGenPrompt').value.trim();
  if (!prompt) { imgGenStatus('Type what you want to see.'); return; }
  _igBusy = true;
  _imgEl('imgGenGoLbl').textContent = 'Cancel'; _imgEl('imgGenPrompt').disabled = true;
  const id = ++_igId, t0 = Date.now();
  let stage = 'Loading the model…';
  const tick = () => imgGenStatus(stage + ' ' + Math.round((Date.now() - t0) / 1000) + 's');
  tick(); _igTimer = setInterval(tick, 500);
  const names = { text: 'Reading your prompt…', draw: 'Drawing…', decode: 'Finishing the picture…' };
  try {
    const w = new Worker(SP_AI + 'imgworker2.js?v=225', { type: 'module' }); _igWorker = w;
    w.onmessage = e => {
      const m = e.data; if (m.id !== id) return;
      if (m.type === 'stage') { stage = names[m.name] || stage; tick(); }
      else if (m.type === 'result') {
        const cv = document.createElement('canvas'); cv.width = m.w; cv.height = m.h;
        cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(m.rgba), m.w, m.h), 0, 0);
        const secs = Math.round((Date.now() - t0) / 1000);
        imgGenEnd();
        imgSetImage(cv.toDataURL('image/png'), 'AI: ' + prompt.slice(0, 40));
        imgGenStatus('Done in ' + secs + 's. Press Next, or change the prompt and generate again.');
      } else if (m.type === 'error') {
        imgGenEnd(); imgGenStatus(m.message === 'Cancelled' ? 'Cancelled.' : 'Could not generate: ' + m.message);
        if (m.message !== 'Cancelled') showToast('Image generation failed', 'error');
      }
    };
    w.onerror = e => { imgGenEnd(); imgGenStatus('Could not start the image model. Open the app once online to finish setup.'); console.error('[imgGen]', e); };
    w.postMessage({ type: 'generate', id, prompt });
  } catch (err) { imgGenEnd(); imgGenStatus('Could not start the image model.'); }
}

/* ── URL source: direct image link OR a web page whose images are listed ── */
function imgUrlStatus(t) { const s = _imgEl('imgUrlStatus'); if (s) s.textContent = t; }

function imgIsDirect(url) {
  if (/^data:image\//i.test(url) || /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)(\?|#|$)/i.test(url)) return Promise.resolve(true);
  return new Promise(res => {
    const i = new Image(); let done = false;
    const end = v => { if (!done) { done = true; res(v); } };
    i.onload = () => end(true); i.onerror = () => end(false);
    setTimeout(() => end(false), 7000);
    i.referrerPolicy = 'no-referrer'; i.src = url;
  });
}

async function imgToDataURL(url, headers) {
  if (/^data:/i.test(url)) return url;
  const get = async u => { const r = await fetch(u, { mode: 'cors', credentials: 'omit', headers }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); };
  let blob;
  try { blob = await get(url); }
  catch (e) { try { blob = await get('https://api.allorigins.win/raw?url=' + encodeURIComponent(url)); } catch (e2) { return url; } }
  if (!blob.type || !blob.type.startsWith('image/')) return url;
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
}

async function imgFetchHtml(url) {
  try {
    const r = await fetch(url, { mode: 'cors', redirect: 'follow', credentials: 'omit', cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } catch (e) {
    const r = await fetch('https://api.allorigins.win/raw?url=' + encodeURIComponent(url), { mode: 'cors', cache: 'no-store' });
    if (!r.ok) throw new Error('Fallback HTTP ' + r.status);
    return await r.text();
  }
}

function imgExtractUrls(html, base) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = [], seen = new Set();
  const add = raw => {
    if (!raw) return;
    try {
      const u = new URL(String(raw).trim(), base).href;
      if (!/^https?:/i.test(u) || seen.has(u)) return;
      seen.add(u); out.push(u);
    } catch (e) {}
  };
  doc.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"],meta[property="og:image:url"]').forEach(m => add(m.content));
  const fromSet = s => { if (!s) return; const parts = s.split(',').map(x => x.trim().split(/\s+/)[0]).filter(Boolean); add(parts[parts.length - 1]); };
  doc.querySelectorAll('img').forEach(i => {
    add(i.getAttribute('src')); add(i.getAttribute('data-src')); add(i.getAttribute('data-lazy-src')); add(i.getAttribute('data-original'));
    fromSet(i.getAttribute('srcset'));
  });
  doc.querySelectorAll('source[srcset]').forEach(s => fromSet(s.getAttribute('srcset')));
  return out.slice(0, 80);
}

function imgRenderGrid(grid, items, onPick, onDelete) {
  grid.innerHTML = '';
  items.forEach(item => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'scf-thumb'; b.title = item.name || '';
    const ph = () => { b.classList.add('ph'); b.innerHTML = '<span class="material-symbols-outlined">image</span><small></small>'; b.lastChild.textContent = item.name || ''; };
    if (item.thumb) {
      const im = document.createElement('img'); im.loading = 'lazy'; im.referrerPolicy = 'no-referrer'; im.alt = '';
      im.onerror = () => { if (item.dropOnError) b.remove(); else ph(); };
      im.src = item.thumb; b.appendChild(im);
    } else ph();
    b.onclick = () => { grid.querySelectorAll('.scf-thumb.on').forEach(x => x.classList.remove('on')); b.classList.add('on'); onPick(item); };
    if (onDelete) {
      const del = document.createElement('span');
      del.className = 'scf-thumb-del'; del.setAttribute('role', 'button'); del.title = 'Remove from Drive (moves to Trash)';
      del.innerHTML = '<span class="material-symbols-outlined">delete</span>';
      let armed = false, timer = null;
      const disarm = () => { armed = false; del.classList.remove('armed'); del.innerHTML = '<span class="material-symbols-outlined">delete</span>'; };
      del.onclick = async (ev) => {
        ev.stopPropagation(); ev.preventDefault();
        if (!armed) { armed = true; del.classList.add('armed'); del.textContent = 'Delete?'; timer = setTimeout(disarm, 3000); return; }
        clearTimeout(timer); del.classList.add('busy');
        const ok = await onDelete(item);
        if (ok) { b.remove(); } else { del.classList.remove('busy'); disarm(); }
      };
      b.appendChild(del);
    }
    grid.appendChild(b);
  });
}

async function imgFetchUrl() {
  const raw = _imgEl('imgUrlInput').value.trim();
  if (!raw) { showToast('Enter a link first', 'error'); return; }
  const url = _normalizeUrl(raw), grid = _imgEl('imgUrlGrid'), btn = _imgEl('imgUrlGo');
  grid.innerHTML = ''; btn.disabled = true; imgUrlStatus('Checking link…');
  try {
    if (await imgIsDirect(url)) {
      imgUrlStatus('Loading image…');
      const d = await imgToDataURL(url);
      imgSetImage(d, decodeURIComponent((url.split('?')[0].split('/').pop()) || 'Image'));
      imgUrlStatus('Image ready — press Next.');
      return;
    }
    imgUrlStatus('Looking for images on that page…');
    const urls = imgExtractUrls(await imgFetchHtml(url), url);
    if (!urls.length) { imgUrlStatus('No images found on that page.'); return; }
    imgRenderGrid(grid, urls.map(u => ({ src: u, thumb: u, dropOnError: true, name: decodeURIComponent(u.split('?')[0].split('/').pop() || 'image') })), imgPickRemote);
    imgUrlStatus(urls.length + ' images found — tap one to select it.');
  } catch (e) {
    console.warn('[Sugarcane] image url', e);
    imgUrlStatus('Could not read that link. The site may block browser requests.');
    showToast('Could not read that link', 'error');
  } finally { btn.disabled = false; }
}

async function imgPickRemote(item) {
  imgUrlStatus('Loading image…');
  try { imgSetImage(await imgToDataURL(item.src), item.name); imgUrlStatus('Image selected — press Next.'); }
  catch (e) { imgUrlStatus('Could not load that image.'); showToast('Could not load that image', 'error'); }
}

/* ── Web source: Openverse (free, no key) ── */
let _imgWeb = { q: '', page: 1, more: false, busy: false };
function imgWebStatus(t) { const s = _imgEl('imgWebStatus'); if (s) s.textContent = t; }
async function imgWebOpenverse(q, page) {
  const r = await fetch('https://api.openverse.org/v1/images/?q=' + encodeURIComponent(q) + '&page_size=20&page=' + page + '&mature=false');
  if (!r.ok) throw new Error('Openverse HTTP ' + r.status);
  const j = await r.json();
  return { more: page < (j.page_count || 0), items: (j.results || []).map(p => ({ id: p.id, name: (p.title || 'Image').slice(0, 60), thumb: p.thumbnail || p.url, src: p.url, alt: p.thumbnail || '', credit: (p.creator ? 'By ' + p.creator + ' \u00b7 ' : '') + (p.license ? 'CC ' + String(p.license).toUpperCase() + ' \u00b7 ' : '') + 'Openverse', from: 'openverse' })) };
}
async function imgWebSearch(more) {
  if (_imgWeb.busy) return;
  const inp = _imgEl('imgWebInput'), grid = _imgEl('imgWebGrid'), btn = _imgEl('imgWebGo'), moreBtn = _imgEl('imgWebMore');
  const q = more ? _imgWeb.q : inp.value.trim();
  if (!q) { showToast('Type what to search for', 'error'); return; }
  if (!navigator.onLine) { imgWebStatus('You are offline. Web search needs an internet connection.'); return; }
  const page = more ? _imgWeb.page + 1 : 1;
  _imgWeb.busy = true; btn.disabled = true; moreBtn.disabled = true;
  if (!more) { grid.innerHTML = ''; moreBtn.style.display = 'none'; }
  imgWebStatus('Searching\u2026');
  let res = null;
  try { res = await imgWebOpenverse(q, page); }
  catch (e) { console.warn('[Sugarcane] web images', e); }
  _imgWeb.busy = false; btn.disabled = false; moreBtn.disabled = false;
  if (!res) {
    imgWebStatus('Image search is unavailable right now. Try again later, or use Upload / URL.');
    showToast('Image search is unavailable', 'error'); return;
  }
  _imgWeb.q = q; _imgWeb.page = page; _imgWeb.more = res.more;
  if (!res.items.length && !more) { imgWebStatus('No photos found for \u201c' + q + '\u201d.'); return; }
  const tmp = document.createElement('div');
  imgRenderGrid(tmp, res.items, imgWebPick);
  while (tmp.firstChild) grid.appendChild(tmp.firstChild);
  moreBtn.style.display = res.more ? '' : 'none';
  imgWebStatus('Photos from Openverse \u2014 tap one to select it.');
}
async function imgWebPick(item) {
  imgWebStatus('Loading image\u2026');
  try {
    let d = await imgToDataURL(item.src);
    if (d === item.src && item.alt && item.alt !== item.src) d = await imgToDataURL(item.alt);
    imgSetImage(d, item.name);
    imgWebStatus('Image selected \u2014 press Next. ' + (item.credit || ''));
  } catch (e) { imgWebStatus('Could not load that image.'); showToast('Could not load that image', 'error'); }
}

/* ── Google Drive source (only offered while signed in) ── */
async function imgLoadDrive(force) {
  if (_imgDriveLoaded && !force) return;
  const grid = _imgEl('imgDriveGrid'), st = _imgEl('imgDriveStatus');
  st.textContent = 'Loading your Drive images…'; grid.innerHTML = '';
  try {
    const q = "mimeType contains 'image/' and trashed=false";
    const r = await driveRequest('files?q=' + encodeURIComponent(q) + '&fields=' + encodeURIComponent('files(id,name,mimeType,thumbnailLink)') + '&pageSize=60&orderBy=' + encodeURIComponent('modifiedTime desc'));
    const files = (await r.json()).files || [];
    _imgDriveLoaded = true;
    if (!files.length) { st.textContent = 'No images yet. Tap Browse Drive to pick one.'; return; }
    st.textContent = files.length + ' images — tap one to select it.';
    imgRenderGrid(grid, files.map(f => ({ id: f.id, name: f.name, thumb: f.thumbnailLink || '' })), imgPickDrive, imgDeleteDrive);
  } catch (e) {
    console.warn('[Sugarcane] drive images', e);
    st.textContent = 'Could not load Drive images.';
  }
}
/* Google Picker: lets the user grant this app access to any Drive image (drive.file scope) */
let _pickerReady = null;
function _loadPicker() {
  if (_pickerReady) return _pickerReady;
  _pickerReady = new Promise((res, rej) => {
    if (!window.gapi) { _pickerReady = null; return rej(new Error('Picker library not loaded')); }
    gapi.load('picker', { callback: res, onerror: () => { _pickerReady = null; rej(new Error('Picker failed to load')); } });
  });
  return _pickerReady;
}
async function imgOpenDrivePicker() {
  const st = _imgEl('imgDriveStatus');
  try {
    await _loadPicker();
    const token = await _getToken();
    const view = new google.picker.DocsView(google.picker.ViewId.DOCS_IMAGES)
      .setIncludeFolders(true)
      .setMimeTypes('image/png,image/jpeg,image/gif,image/webp');
    new google.picker.PickerBuilder()
      .addView(view)
      .addView(new google.picker.DocsUploadView())
      .setOAuthToken(token)
      .setDeveloperKey(GOOGLE_API_KEY)
      .setAppId(GOOGLE_CLIENT_ID.split('-')[0])
      .setOrigin(window.location.protocol + '//' + window.location.host)
      .setCallback(d => {
        if (d.action !== google.picker.Action.PICKED) return;
        const f = d.docs[0];
        imgPickDrive({ id: f.id, name: f.name });
        _imgDriveLoaded = false;
      })
      .build()
      .setVisible(true);
  } catch (e) {
    console.warn('[Sugarcane] picker', e);
    st.textContent = 'Could not open the Drive picker.';
    showToast('Could not open the Drive picker', 'error');
  }
}
/* Drive picker for video / audio: downloads the chosen file and hands it to the normal upload handler */
async function scDrivePickMedia(kind, statusId, onFile) {
  const st = document.getElementById(statusId);
  const idle = kind === 'audio' ? 'Pick an audio file from your Drive' : 'Pick a video from your Drive';
  try {
    await _loadPicker();
    const token = await _getToken();
    const view = kind === 'video'
      ? new google.picker.DocsView(google.picker.ViewId.DOCS_VIDEOS).setIncludeFolders(true)
      : new google.picker.DocsView(google.picker.ViewId.DOCS).setIncludeFolders(true)
          .setMimeTypes('audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/flac,audio/x-flac,audio/webm');
    new google.picker.PickerBuilder()
      .addView(view)
      .addView(new google.picker.DocsUploadView())
      .setOAuthToken(token)
      .setDeveloperKey(GOOGLE_API_KEY)
      .setAppId(GOOGLE_CLIENT_ID.split('-')[0])
      .setOrigin(window.location.protocol + '//' + window.location.host)
      .setCallback(async d => {
        if (d.action !== google.picker.Action.PICKED) return;
        const f = d.docs[0];
        if (st) st.textContent = 'Downloading \u201c' + f.name + '\u201d\u2026';
        try {
          const blob = await (await driveRequest('files/' + encodeURIComponent(f.id) + '?alt=media')).blob();
          const file = new File([blob], f.name, { type: f.mimeType || blob.type || '' });
          if (st) st.textContent = idle;
          onFile({ files: [file], value: '' });
        } catch (e) {
          console.warn('[Sugarcane] drive ' + kind, e);
          if (st) st.textContent = 'Could not load that file.';
          showToast('Could not load that ' + kind, 'error');
        }
      })
      .build()
      .setVisible(true);
  } catch (e) {
    console.warn('[Sugarcane] picker', e);
    if (st) st.textContent = 'Could not open the Drive picker.';
    showToast('Could not open the Drive picker', 'error');
  }
}
async function imgDeleteDrive(item) {
  const st = _imgEl('imgDriveStatus');
  try {
    await driveRequest('files/' + encodeURIComponent(item.id), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true })
    });
    const left = _imgEl('imgDriveGrid').querySelectorAll('.scf-thumb').length - 1;
    st.textContent = left > 0 ? 'Moved to Drive Trash. ' + left + ' images left.' : 'No images yet. Tap Browse Drive to pick one.';
    showToast('Moved to Drive Trash');
    return true;
  } catch (e) {
    console.warn('[Sugarcane] drive delete', e);
    showToast('Could not delete that image', 'error');
    return false;
  }
}
async function imgPickDrive(item) {
  const st = _imgEl('imgDriveStatus'); st.textContent = 'Loading “' + item.name + '”…';
  try {
    const blob = await (await driveRequest('files/' + encodeURIComponent(item.id) + '?alt=media')).blob();
    const d = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
    imgSetImage(d, item.name); st.textContent = 'Image selected — press Next.';
  } catch (e) { st.textContent = 'Could not load that image.'; showToast('Could not load that image', 'error'); }
}

/* ── Flow control (the universal footer's primary button calls imgPrimary) ── */
function imgPrimary() {
  const st = SCFlow.stage('imageMdl');
  if (st === 'source') {
    if (!S.imgData) { showToast('Choose an image first', 'error'); return; }
    imgSetPreview(_croppedImgData || S.imgData);
    SCFlow.go('imageMdl', 'choose'); return;
  }
  if (_imgCfgMode) { saveImgDefaults(); return; }
  if (_editingImg) applyEditImgAttrs(); else insertImage();
}
function imgChoose(mode) {
  if (mode === 'insert') { _imgEl('imgPrimaryBtn').click(); return; }
  imgSetPreview(_croppedImgData || S.imgData);
  imgCtrlPreview();
  SCFlow.go('imageMdl', 'edit');
}

function imgChipSel(btn, groupId) {
  document.getElementById(groupId).querySelectorAll('.sm-chip').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
}
function imgChipSelById(groupId, val) {
  document.getElementById(groupId).querySelectorAll('.sm-chip').forEach(b => {
    b.classList.toggle('active', b.dataset.v === val);
  });
}

function imgCtrlPreview() {
  const opacity = _imgEl('imgOpacity').value;
  _imgEl('imgOpacityVal').textContent = opacity + '%';
  const borderStyle = document.querySelector('#imgBorderStyle .sm-chip.active')?.dataset.v || 'none';
  const borderSize = _imgEl('imgBorderSize').value;
  const borderColor = _imgEl('imgBorderColor').value;
  const radius = _imgEl('imgRadius').value;
  const prev = _imgEl('imagePreview');
  if (!prev.getAttribute('src')) return;
  prev.style.opacity = opacity / 100;
  prev.style.border = borderStyle === 'none' ? 'none' : `${borderSize}px ${borderStyle} ${borderColor}`;
  prev.style.borderRadius = radius + '%';
}

function getImgStyleFromControls() {
  const opacity = document.getElementById('imgOpacity').value;
  const borderStyle = document.querySelector('#imgBorderStyle .sm-chip.active')?.dataset.v || 'none';
  const borderSize = document.getElementById('imgBorderSize').value;
  const borderColor = document.getElementById('imgBorderColor').value;
  const radius = document.getElementById('imgRadius').value;
  let style = `max-width:100%;height:auto;opacity:${opacity/100};border-radius:${radius}%;`;
  if (borderStyle !== 'none') style += `border:${borderSize}px ${borderStyle} ${borderColor};`;
  else style += 'border:none;';
  return style;
}

/* Image property: Image (free, draggable) or Solid (flows inline with the text) */
function solidImgDefault() { try { return localStorage.getItem('sc_img_solid') === '1'; } catch (e) { return false; } }
function setSolidImgDefault(on) { try { localStorage.setItem('sc_img_solid', on ? '1' : '0'); } catch (e) {} }
window.addEventListener('load', () => { const c = document.getElementById('insSolidImg'); if (c) c.checked = solidImgDefault(); });
function applyImgProperty(img) {
  const solid = document.querySelector('#imgProperty .sm-chip.active')?.dataset.v === 'solid';
  if (solid) {
    img.dataset.solid = '1';
    img.style.position = 'static'; img.style.left = ''; img.style.top = ''; img.style.zIndex = '';
    img.style.display = 'inline-block'; img.style.verticalAlign = 'bottom';
  } else {
    delete img.dataset.solid;
    if (img.style.display === 'inline-block') img.style.display = '';
    img.style.verticalAlign = '';
  }
  try { if (S.selImg === img) showResizeH(img); } catch (e) {}
}

/* ───────── Custom default properties for NEW images ───────── */
const IMGDEF_KEY = 'sc_img_defaults';
let _imgCfgMode = false, _imgCfgAdj = null;
function imgDefGet() { try { return JSON.parse(localStorage.getItem(IMGDEF_KEY)) || {}; } catch (e) { return {}; } }
function imgDefSet(c) { try { localStorage.setItem(IMGDEF_KEY, JSON.stringify(c)); } catch (e) {} }
function imgDefOn() { return !!imgDefGet().on; }
function imgDefSyncUI() {
  const on = imgDefOn(), cb = document.getElementById('insImgDef'), bt = document.getElementById('imgDefCfgBtn');
  if (cb) cb.checked = on; if (bt) bt.style.display = on ? 'flex' : 'none';
  try { window.dispatchEvent(new Event('resize')); } catch (e) {}
}
function setImgDefOn(on) { const c = imgDefGet(); c.on = !!on; imgDefSet(c); imgDefSyncUI(); }
window.addEventListener('load', imgDefSyncUI);
function imgDefApplyToControls(c) {
  if (!c || !c.saved) return;
  _imgEl('imgOpacity').value = c.opacity; _imgEl('imgOpacityVal').textContent = c.opacity + '%';
  _imgEl('imgRadius').value = c.radius; _imgEl('imgRadiusVal').textContent = c.radius + '%';
  _imgEl('imgBorderSize').value = c.borderSize; _imgEl('imgBorderSizeVal').textContent = c.borderSize + 'px';
  _imgEl('imgBorderColor').value = c.borderColor;
  imgChipSelById('imgBorderStyle', c.borderStyle);
  imgChipSelById('imgProperty', c.property);
  imgChipSelById('imgOnClickType', c.onclick);
  _imgEl('imgOnClickUrl').value = c.url || ''; _imgEl('imgOnClickRedir').checked = c.redir !== false;
  _imgEl('imgAltText').value = c.alt || '';
  imgOnClickTypeChange();
}
function imgDefSample() {
  const c = document.createElement('canvas'); c.width = 480; c.height = 320;
  const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 320);
  g.addColorStop(0, '#5aa9e6'); g.addColorStop(1, '#cfe8ff'); x.fillStyle = g; x.fillRect(0, 0, 480, 320);
  x.fillStyle = '#ffd34d'; x.beginPath(); x.arc(370, 90, 44, 0, 7); x.fill();
  x.fillStyle = '#4c9a63'; x.beginPath(); x.moveTo(0, 320); x.lineTo(0, 220); x.quadraticCurveTo(130, 130, 260, 230); x.quadraticCurveTo(360, 170, 480, 240); x.lineTo(480, 320); x.fill();
  x.fillStyle = '#2f6f47'; x.beginPath(); x.moveTo(0, 320); x.lineTo(0, 270); x.quadraticCurveTo(160, 220, 300, 290); x.lineTo(340, 320); x.fill();
  return c.toDataURL('image/png');
}
async function imgBakeAdj(src, adj) {
  try {
    const im = await _imgLoadEl(src), w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
    const k = Math.min(1, 4096 / Math.max(w, h));
    const a = document.createElement('canvas'); a.width = Math.max(1, Math.round(w * k)); a.height = Math.max(1, Math.round(h * k));
    a.getContext('2d').drawImage(im, 0, 0, a.width, a.height);
    const o = document.createElement('canvas'); o.width = a.width; o.height = a.height;
    pedDrawAdj(o.getContext('2d'), a, Object.assign({}, PED_DEF, adj));
    return o.toDataURL('image/png');
  } catch (e) { return src; }
}
let _imgCfgHooked = false;
function _imgCfgHook() {
  if (_imgCfgHooked || typeof pedCommit !== 'function') return; _imgCfgHooked = true;
  const orig = pedCommit;
  pedCommit = function () {
    if (_imgCfgMode && !pedIsDef()) {
      const acc = _imgCfgAdj || (_imgCfgAdj = {});
      Object.keys(PED_DEF).forEach(k => { acc[k] = (acc[k] || 0) + (PED.adj[k] || 0); });
    }
    return orig.apply(this, arguments);
  };
}
function imgCfgLock(on) {
  const b = document.getElementById('imgEditBtn'); if (!b) return;
  b.disabled = !!on; b.style.opacity = on ? '.45' : ''; b.style.pointerEvents = on ? 'none' : '';
  b.title = on ? 'The photo editor is per image, so it is not available when setting defaults' : '';
}
function configureNewImages() {
  _imgCfgHook();
  imgCfgLock(true);
  _imgCfgMode = true; _imgCfgAdj = null;
  _editingImg = null; _croppedImgData = null; _imgName = 'Sample image';
  imgResetControls();
  imgDefApplyToControls(imgDefGet());
  const sample = imgDefSample();
  S.imgData = sample;
  imgSetPreview(sample); imgRenderPicked();
  _imgEl('imgEdBack').style.display = 'none';
  imgTogglePreview(false);
  imgCtrlPreview();
  SCFlow.go('imageMdl', 'edit');
  setupImgDZ();
  openMdl('imageMdl');
  const pb = _imgEl('imgPrimaryBtn'); const lab = () => { if (pb && _imgCfgMode) pb.textContent = 'Save as default'; };
  lab(); setTimeout(lab, 60); setTimeout(lab, 300);
}

/* Hold the "Sample image" label: 0.5 s accident check, then a 2.5 s fill; when it completes the defaults revert to original */
(function () {
  const CHECK_MS = 500, FILL_MS = 2500;
  let tCheck = null, tDone = null, raf = 0, fill = null, sx = 0, sy = 0, down = false, lab = null;
  function stop() {
    clearTimeout(tCheck); clearTimeout(tDone); cancelAnimationFrame(raf); tCheck = tDone = null; down = false;
    if (lab) lab.classList.remove('imgcfg-hold');
    if (fill) { const f = fill; fill = null; f.remove(); }
  }
  function revert() {
    stop();
    const c = imgDefGet(); imgDefSet({ on: !!c.on });
    imgResetControls(); try { imgCtrlPreview(); } catch (e) {}
    try { showToast('Image properties reverted to original', 'info'); } catch (e) {}
  }
  function bind() {
    lab = document.getElementById('imgPreviewLabel'); if (!lab || lab._holdBound) return; lab._holdBound = true;
    lab.addEventListener('pointerdown', e => {
      if (!_imgCfgMode) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      stop(); down = true; sx = e.clientX; sy = e.clientY;
      lab.classList.add('imgcfg-hold');
      tCheck = setTimeout(() => {
        if (!down || !_imgCfgMode) { stop(); return; }   /* released or moved away: it was accidental */
        fill = document.createElement('span'); fill.className = 'imgcfg-hold-fill'; lab.insertBefore(fill, lab.firstChild);
        /* drive the width from the clock, so no theme/transition override (e.g. dark mode) can make it jump to full */
        const t0 = performance.now();
        const step = now => {
          if (!fill) return;
          const k = Math.min(1, (now - t0) / FILL_MS);
          fill.style.setProperty('width', (k * 100).toFixed(1) + '%', 'important');
          if (k >= 1) revert(); else raf = requestAnimationFrame(step);
        };
        fill.style.setProperty('width', '0%', 'important');
        raf = requestAnimationFrame(step);
      }, CHECK_MS);
    });
    lab.addEventListener('pointermove', e => { if (down && !fill && Math.hypot(e.clientX - sx, e.clientY - sy) > 8) stop(); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => lab.addEventListener(t, stop));
    lab.addEventListener('contextmenu', e => { if (_imgCfgMode) e.preventDefault(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
function saveImgDefaults() {
  const c = imgDefGet();
  c.saved = true;
  c.opacity = +_imgEl('imgOpacity').value; c.radius = +_imgEl('imgRadius').value;
  c.borderStyle = document.querySelector('#imgBorderStyle .sm-chip.active')?.dataset.v || 'none';
  c.borderSize = +_imgEl('imgBorderSize').value; c.borderColor = _imgEl('imgBorderColor').value;
  c.property = document.querySelector('#imgProperty .sm-chip.active')?.dataset.v || 'image';
  c.onclick = document.querySelector('#imgOnClickType .sm-chip.active')?.dataset.v || 'none';
  c.url = _imgEl('imgOnClickUrl').value.trim(); c.redir = _imgEl('imgOnClickRedir').checked;
  c.alt = _imgEl('imgAltText').value.trim();
  if (_imgCfgAdj) { c.adj = _imgCfgAdj; }
  imgDefSet(c);
  _imgCfgMode = false; _imgCfgAdj = null; imgCfgLock(false);
  S.imgData = null; _croppedImgData = null;
  const pb = _imgEl('imgPrimaryBtn'); if (pb) pb.textContent = 'Next';
  closeMdl('imageMdl');
  try { showToast('Saved. Every new image will start with these properties', 'success'); } catch (e) {}
}
async function insertImage() {
  let src = _croppedImgData || S.imgData;
  if (!src) { showToast('Choose an image first', 'error'); return; }
  restoreRange();
  const img = makeImg(src);
  img.style.cssText = getImgStyleFromControls();
  img.alt = _imgEl('imgAltText').value.trim();
  applyImgProperty(img);
  applyImgOnClick(img);
  insertAtCursor(img);
  S.imgData = null; _croppedImgData = null;
  _imgEl('imageFile').value = '';
  resetImgOnClickFields();
  closeMdl('imageMdl');
  scheduleAutoSave();
}

/* Edit Attributes — open the modal straight on the edit stage for an existing img */
function openEditImgAttrs() {
  _imgCfgMode = false; imgCfgLock(false);
  const img = _imgPopupTarget;   // save BEFORE hiding (hideImgPopup nulls _imgPopupTarget)
  hideImgPopup();
  if (!img) return;
  _editingImg = img; _croppedImgData = null; S.imgData = img.src; _imgName = 'Editing existing image';
  imgResetControls();
  _imgEl('imgAltText').value = img.alt || '';
  imgSetPreview(img.src); imgRenderPicked();
  const cs = img.style;
  const op = Math.round((parseFloat(cs.opacity) || 1) * 100);
  _imgEl('imgOpacity').value = op; _imgEl('imgOpacityVal').textContent = op + '%';
  const br = cs.borderRadius ? parseInt(cs.borderRadius) : 0;
  _imgEl('imgRadius').value = br; _imgEl('imgRadiusVal').textContent = br + '%';
  const bParts = cs.border ? cs.border.split(' ') : [];
  const bSize = bParts.length ? parseInt(bParts[0]) || 2 : 2;
  const bStyle = bParts.length >= 2 ? bParts[1] : 'none';
  const bColor = cs.borderColor || '#1976d2';
  _imgEl('imgBorderSize').value = bSize; _imgEl('imgBorderSizeVal').textContent = bSize + 'px';
  _imgEl('imgBorderColor').value = rgbToHex(bColor);
  imgChipSelById('imgBorderStyle', ['solid','dashed','dotted'].includes(bStyle) ? bStyle : 'none');
  imgChipSelById('imgProperty', img.dataset.solid === '1' ? 'solid' : 'image');
  const oc = img.dataset.imgOnclick || 'none';
  imgChipSelById('imgOnClickType', oc);
  _imgEl('imgOnClickUrl').value = img.dataset.imgLink || '';
  _imgEl('imgOnClickRedir').checked = img.dataset.imgRedir !== 'false';
  imgOnClickTypeChange();
  _imgEl('imgEdBack').style.display = 'none';
  imgTogglePreview(false);
  imgCtrlPreview();
  SCFlow.go('imageMdl', 'edit');
  setupImgDZ();
  openMdl('imageMdl');
}

function applyEditImgAttrs() {
  const img = _editingImg;
  if (!img) { insertImage(); return; }
  const src = _croppedImgData || S.imgData;
  if (src) img.src = src;
  img.style.cssText = getImgStyleFromControls();
  img.alt = _imgEl('imgAltText').value.trim();
  applyImgProperty(img);
  applyImgOnClick(img);
  closeMdl('imageMdl');
  _editingImg = null;
  scheduleAutoSave();
}

/* ═══════════════════════════════════════════════════════
   FABRIC.JS CROP — opens STACKED on top of the image modal
   (the old code closed the image modal, so the crop was lost)
═══════════════════════════════════════════════════════ */
function openFabricCrop() {
  const src = _croppedImgData || S.imgData;
  if (!src) return;
  openMdl('fabricCropMdl', { stack: true });
  setTimeout(() => {
    const canvas = document.getElementById('fabricCropCanvas');
    const container = canvas.parentElement;
    const w = Math.max(220, (canvas.closest('.mbox') || container).clientWidth - 72);
    const h = Math.min(340, Math.round(window.innerHeight * 0.45));
    if (_fabricCanvas) { _fabricCanvas.dispose(); _fabricCanvas = null; }
    _fabricCanvas = new fabric.Canvas('fabricCropCanvas', { width: w, height: h, selection: true });
    fabric.Image.fromURL(src, fImg => {
      const scale = Math.min(w / fImg.width, h / fImg.height, 1);
      fImg.set({ left: 0, top: 0, scaleX: scale, scaleY: scale, selectable: false, evented: false });
      _fabricCanvas.add(fImg);
      const rect = new fabric.Rect({
        left: 0, top: 0, width: fImg.getScaledWidth(), height: fImg.getScaledHeight(),
        fill: 'rgba(0,0,0,0)', stroke: _scAcc(), strokeWidth: 2, strokeDashArray: [6,3],
        transparentCorners: false, cornerColor: _scAcc(), cornerSize: 10
      });
      _fabricCanvas.add(rect);
      _fabricCanvas.setActiveObject(rect);
      Object.assign(_fabricCanvas, { _cropRect: rect, _bgImg: fImg, _scale: scale, _base: src, _nw: fImg.width, _nh: fImg.height });
      _fabricCanvas.renderAll();
    }, src.startsWith('data:') ? undefined : { crossOrigin: 'anonymous' });
  }, 120);
}

function applyFabricCrop() {
  const fc = _fabricCanvas;
  if (!fc) return;
  const rect = fc._cropRect, bgImg = fc._bgImg, scale = fc._scale;
  if (!rect || !bgImg) { closeMdl('fabricCropMdl'); return; }
  let left = Math.max(0, (rect.left - bgImg.left) / scale);
  let top = Math.max(0, (rect.top - bgImg.top) / scale);
  let width = Math.min(rect.getScaledWidth() / scale, fc._nw - left);
  let height = Math.min(rect.getScaledHeight() / scale, fc._nh - top);
  if (width < 1 || height < 1) { showToast('Crop area is empty', 'error'); return; }
  const tmpImg = new Image();
  if (!/^data:/i.test(fc._base)) tmpImg.crossOrigin = 'anonymous';
  tmpImg.onload = () => {
    try {
      const c = document.createElement('canvas');
      c.width = Math.round(width); c.height = Math.round(height);
      c.getContext('2d').drawImage(tmpImg, left, top, width, height, 0, 0, c.width, c.height);
      _croppedImgData = c.toDataURL('image/png');
    } catch (e) { showToast('This image cannot be cropped (blocked by its site)', 'error'); return; }
    imgSetPreview(_croppedImgData);
    imgCtrlPreview();
    _imgEl('imgCropPreviewNote').style.display = 'flex';
    closeMdl('fabricCropMdl');
    if (_fabricCanvas) { _fabricCanvas.dispose(); _fabricCanvas = null; }
  };
  tmpImg.onerror = () => showToast('Could not apply crop', 'error');
  tmpImg.src = fc._base;
}

function cancelFabricCrop() {
  if (_fabricCanvas) { _fabricCanvas.dispose(); _fabricCanvas = null; }
  closeMdl('fabricCropMdl');
}

function resetImgCrop() {
  _croppedImgData = null;
  imgSetPreview(S.imgData); imgCtrlPreview();
  _imgEl('imgCropPreviewNote').style.display = 'none';
}

/* ═══════════════════════════════════════════════════════
   ENLARGE — the image is encoded into a link to enlimg.html (a blank page that only
   shows the image). The link is never stored on the image: it is derived from the image's
   current src, so editing/cropping the image changes the link automatically. Images whose
   link would exceed ENL_MAX_URL (after re-encoding a smaller copy) cannot use Enlarge.
═══════════════════════════════════════════════════════ */
const ENL_PAGE = 'https://mahi902.github.io/Oryn/enlimg.html';
const ENL_MAX_URL = 100000;                       // max characters in the encoded link
const _enlCache = new Map(), _enlPending = new Map();
let _enlWebpOk = null;

function _imgLoadEl(src) {
  return new Promise((res, rej) => {
    const i = new Image();
    if (!/^data:/i.test(src)) i.crossOrigin = 'anonymous';
    i.onload = () => res(i); i.onerror = () => rej(new Error('Image load failed'));
    i.src = src;
  });
}
function _enlB64u(b64) { return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function _enlFrag(mime, b64) { return ENL_PAGE + '#m=' + encodeURIComponent(mime) + '&d=' + _enlB64u(b64); }
function _enlWebp() {
  if (_enlWebpOk === null) { try { _enlWebpOk = document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp'); } catch (e) { _enlWebpOk = false; } }
  return _enlWebpOk;
}

async function _enlCompute(src) {
  if (/^https?:/i.test(src)) { const u = ENL_PAGE + '#u=' + encodeURIComponent(src); return u.length <= ENL_MAX_URL ? u : null; }
  const m = /^data:([^;,]+)(;base64)?,([\s\S]*)$/.exec(src);
  if (!m) return null;
  const mime = m[1];
  if (m[2]) { const u = _enlFrag(mime, m[3]); if (u.length <= ENL_MAX_URL) return u; }
  else if (mime === 'image/svg+xml') {
    try { const u = _enlFrag(mime, btoa(unescape(encodeURIComponent(decodeURIComponent(m[3]))))); if (u.length <= ENL_MAX_URL) return u; } catch (e) {}
  }
  /* too big as-is: try progressively smaller / lower-quality copies */
  let im; try { im = await _imgLoadEl(src); } catch (e) { return null; }
  const w0 = im.naturalWidth || im.width, h0 = im.naturalHeight || im.height;
  if (!w0 || !h0) return null;
  const fmt = _enlWebp() ? 'image/webp' : 'image/jpeg';
  for (const maxD of [1600, 1200, 900, 700, 500, 350]) {
    const k = Math.min(1, maxD / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d');
    if (fmt === 'image/jpeg') { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); }
    x.drawImage(im, 0, 0, w, h);
    for (const q of [0.85, 0.7, 0.55, 0.4, 0.3]) {
      let d; try { d = c.toDataURL(fmt, q); } catch (e) { return null; }
      const u = _enlFrag(fmt, d.split(',')[1]);
      if (u.length <= ENL_MAX_URL) return u;
    }
  }
  return null;
}

/* Promise<string|null> — the enlimg.html link for this src, or null when it is too big */
function imgEnlUrl(src) {
  if (!src) return Promise.resolve(null);
  if (_enlCache.has(src)) return Promise.resolve(_enlCache.get(src));
  if (!_enlPending.has(src)) _enlPending.set(src, _enlCompute(src).catch(() => null).then(u => { _enlCache.set(src, u); _enlPending.delete(src); return u; }));
  return _enlPending.get(src);
}

function imgEnlDisable(img) {
  img.dataset.imgOnclick = 'none';
  img.style.cursor = '';
  showToast('Enlarge was disabled for this image — it is too big to encode in a link', 'error');
  scheduleAutoSave();
}

/* run before every export: makes sure each Enlarge image has its link ready, disables the ones that outgrew the limit */
async function scEnlargePrep() {
  const imgs = [...document.querySelectorAll('img[data-img-onclick="enlarge"]')];
  for (const img of imgs) {
    const u = await imgEnlUrl(img.src);
    if (!u && img.dataset.imgOnclick === 'enlarge') imgEnlDisable(img);
  }
}

function imgEnlargeOpen(img) {
  /* open the tab synchronously (inside the tap/click) so popup blockers allow it */
  let win = null;
  try { win = window.open('', '_blank'); } catch (e) {}
  const nav = u => {
    if (win && !win.closed) { try { win.location.replace(u); return; } catch (e) {} }
    const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
  };
  imgEnlUrl(img.src).then(u => {
    if (!u) { try { if (win) win.close(); } catch (e) {} imgEnlDisable(img); return; }
    nav(u);
  });
}

function rgbToHex(rgb) {
  if (!rgb || rgb.startsWith('#')) return rgb || '#000000';
  const m = rgb.match(/(\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return '#000000';
  return '#' + [m[1],m[2],m[3]].map(v => parseInt(v).toString(16).padStart(2,'0')).join('');
}

function makeImg(src) {
  const img = document.createElement('img');
  img.src = src; img.style.maxWidth = '100%'; img.style.height = 'auto'; img.draggable = false;
  wireImg(img); return img;
}

/* ═══════════════════════════════════════════════════════
   IMAGE ON-CLICK BEHAVIOUR
═══════════════════════════════════════════════════════ */
function imgOnClickTypeChange() {
  const v = document.querySelector('#imgOnClickType .sm-chip.active')?.dataset.v || 'none';
  document.getElementById('imgOnClickLinkWrap').style.display = v === 'link' ? '' : 'none';
  const en = document.getElementById('imgOnClickEnlargeNote'); if (en) en.style.display = v === 'enlarge' ? 'flex' : 'none';
  const nt = document.getElementById('imgEnlNoteText');
  if (v === 'enlarge' && nt) {
    nt.textContent = 'Checking image size…';
    imgEnlUrl(_croppedImgData || S.imgData).then(u => {
      if ((document.querySelector('#imgOnClickType .sm-chip.active')?.dataset.v || '') !== 'enlarge') return;
      nt.textContent = u ? 'Opens the image on its own blank page.' : 'This image is too big — Enlarge will be disabled for it.';
    });
  }
}

function applyImgOnClick(img) {
  const v = document.querySelector('#imgOnClickType .sm-chip.active')?.dataset.v || 'none';
  img.dataset.imgOnclick = v;
  if (v === 'link') {
    img.dataset.imgLink  = _normalizeUrl(document.getElementById('imgOnClickUrl').value.trim()) || '';
    img.dataset.imgRedir = document.getElementById('imgOnClickRedir').checked ? 'true' : 'false';
  } else {
    delete img.dataset.imgLink;
    delete img.dataset.imgRedir;
  }
  /* Cursor hint */
  img.style.cursor = v === 'none' ? '' : 'pointer';
  if (v === 'enlarge') imgEnlUrl(img.src).then(u => { if (!u && img.dataset.imgOnclick === 'enlarge') imgEnlDisable(img); });
}

function resetImgOnClickFields() {
  imgChipSelById('imgOnClickType', 'none');
  document.getElementById('imgOnClickUrl').value = '';
  document.getElementById('imgOnClickRedir').checked = true;
  document.getElementById('imgOnClickLinkWrap').style.display = 'none';
  const en = document.getElementById('imgOnClickEnlargeNote'); if (en) en.style.display = 'none';
}

/* Returns the href string to use for this image in exports, or null if none.
   For Enlarge: the raw image src (data-URI or URL) opens the image directly.
   For Open Link: the configured URL, routed through red.html if redir is on. */
/* Returns the URL to embed in a PDF link annotation — routes through
   red.html when redirect-preview is enabled, exactly like the in-editor
   click handler does. Uses getAttribute('href') raw value (not a.href)
   so the browser doesn't resolve relative paths against the editor origin. */
function _pdfLinkHref(raw, noRedir) {
  const dest = _normalizeUrl(raw);
  if (noRedir) return dest;
  return (REDIR && REDIR.enabled) ? (REDIR_BASE + '#to=' + encodeURIComponent(dest)) : dest;
}

/* Map pins -> real clickable PDF link annotations (one per pin). Pin rects are stored as
   fractions of the map image, so they are rebuilt from the image's rendered rect. geo: URLs
   are swapped for a Google Maps https URL because PDF viewers rarely handle geo:. */
function addMapPinLinksToPDF(pdf, root, CR, sx, sy) {
  root.querySelectorAll('img[data-img-onclick="map"]').forEach(img => {
    let pins = []; try { pins = JSON.parse(img.dataset.mapPins || '[]'); } catch (_) {}
    if (!pins.length) return;
    try {
      const r = img.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      pins.forEach(p => {
        let url = p.u || '';
        const g = /^geo:(-?[\d.]+),(-?[\d.]+)/.exec(url);
        if (g) url = 'https://www.google.com/maps/search/?api=1&query=' + g[1] + ',' + g[2];
        if (!url) return;
        const relX = r.left + (p.x - p.hw) * r.width - CR.left, relY = r.top + (p.y - p.hh) * r.height - CR.top;
        if (relX < -2 || relY < -2) return;
        pdf.link(relX * sx, relY * sy, p.hw * 2 * r.width * sx, p.hh * r.height * sy, { url });
      });
    } catch (e) {}
  });
}

function imgExportHref(img) {
  const oc = img.dataset.imgOnclick;
  if (!oc || oc === 'none') return null;
  if (oc === 'enlarge') return _enlCache.get(img.src) || null;   /* link is derived from the current src; filled by scEnlargePrep() */
  if (oc === 'link') {
    const href = img.dataset.imgLink || '';
    if (!href) return null;
    const useRedir = img.dataset.imgRedir !== 'false';
    return useRedir ? (REDIR_BASE + '#to=' + encodeURIComponent(href)) : href;
  }
  return null;
}

/* Wraps images that have onclick behaviour in invisible <a> tags so links
   survive HTML/DOCX/Print export. Mutates the clone in-place. */
function wrapImgsForExport(clone) {
  clone.querySelectorAll('img[data-img-onclick="map"]').forEach(img => {
    let pins = []; try { pins = JSON.parse(img.dataset.mapPins || '[]'); } catch (_) {}
    if (!pins.length) return;
    const wrap = document.createElement('span');
    wrap.style.cssText = 'position:relative;display:inline-block;line-height:0;';
    img.parentNode.insertBefore(wrap, img); wrap.appendChild(img);
    pins.forEach(p => {
      const a = document.createElement('a'); a.href = p.u; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.style.cssText = 'position:absolute;display:block;left:' + ((p.x - p.hw) * 100) + '%;top:' + ((p.y - p.hh) * 100) + '%;width:' + (p.hw * 200) + '%;height:' + (p.hh * 100) + '%;';
      wrap.appendChild(a);
    });
  });
  clone.querySelectorAll('img[data-img-onclick]').forEach(img => {
    if (img.dataset.imgOnclick === 'map') return;
    const href = imgExportHref(img);
    if (!href) return;
    if (img.closest('a')) { img.closest('a').href = href; return; }
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.cssText = 'display:inline-block;line-height:0;border:none;text-decoration:none;';
    img.parentNode.insertBefore(a, img);
    a.appendChild(img);
  });
}

function handleImgOnClick(img, e) {
  const oc = img.dataset.imgOnclick;
  if (!oc || oc === 'none') return;
  e.preventDefault(); e.stopPropagation();
  if (oc === 'map') { if (window.scMapImgClick) window.scMapImgClick(img, e); return; }
  if (oc === 'enlarge') {
    imgEnlargeOpen(img);   /* opens the encoded enlimg.html link in a new tab */
    return;
  }
  if (oc === 'link') {
    const href = img.dataset.imgLink || '';
    if (!href) return;
    const useRedir = img.dataset.imgRedir !== 'false';
    if (useRedir && typeof REDIR !== 'undefined' && REDIR.enabled) {
      window.open(REDIR_BASE + '#to=' + encodeURIComponent(href), '_blank', 'noopener,noreferrer');
    } else {
      window.open(href, '_blank', 'noopener,noreferrer');
    }
  }
}

/* Tap detection: startImgDrag() calls preventDefault() on mousedown/touchstart, which makes
   touch browsers drop the synthesized click — so On Click (Enlarge / Open Link) never fired.
   A short, nearly-motionless press-and-release is therefore treated as the click itself. */
function _imgTapStart(img, e) { const t = e.touches ? e.touches[0] : e; img._tap = { x: t.clientX, y: t.clientY, t: Date.now() }; }
function _imgTapEnd(img, e) {
  const tp = img._tap; img._tap = null; if (!tp) return;
  const t = (e.changedTouches && e.changedTouches[0]) || e;
  if (Math.hypot(t.clientX - tp.x, t.clientY - tp.y) > 8 || Date.now() - tp.t > 450) return;
  const oc = img.dataset.imgOnclick; if (!oc || oc === 'none') return;
  img._tapAt = Date.now();
  handleImgOnClick(img, e);
}

function wireImg(img) {
  if (img._imgBound) return; img._imgBound = true;
  if (img.dataset.imgOnclick === 'enlarge' && img.src) imgEnlUrl(img.src);
  img.addEventListener('mousedown', e => {
    _imgTapStart(img, e);
    document.addEventListener('mouseup', ev => _imgTapEnd(img, ev), { once: true });
    if (document.body.classList.contains('viewing-mode')) return;   /* read-only: tap only, no drag */
    if (S.lockedImgs.has(img)) return;
    startImgDrag(e, img);
  });
  img.addEventListener('touchstart', e => {
    _imgTapStart(img, e);
    clearTimeout(_tpHoldTimer);
    const t = e.touches[0];
    if (document.body.classList.contains('viewing-mode')) return;   /* read-only: tap only, no drag/popup */
    _tpHoldTimer = setTimeout(() => { e.preventDefault(); showImgPopup(img, t.clientX, t.clientY - 10); }, 500);
    if (!S.lockedImgs.has(img)) startImgDrag(e, img);
  }, {passive:false});
  img.addEventListener('touchend', e => { clearTimeout(_tpHoldTimer); _imgTapEnd(img, e); });
  img.addEventListener('touchmove', () => clearTimeout(_tpHoldTimer));
  img.addEventListener('click', e => {
    e.stopPropagation();
    if (img._tapAt && Date.now() - img._tapAt < 700) { e.preventDefault(); return; }   /* tap already handled */
    if (img.dataset.imgOnclick && img.dataset.imgOnclick !== 'none') {
      handleImgOnClick(img, e);
    } else {
      pickImg(img);
    }
  });
  img.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); if (document.body.classList.contains('viewing-mode')) return; showImgPopup(img, e.clientX, e.clientY); });
}

function pickImg(img) {
  if (S.selImg) S.selImg.classList.remove('selected');
  S.selImg = img; img.classList.add('selected');
  if (!S.lockedImgs.has(img)) showResizeH(img);
  else hideResizeH();
}

function depickImg() {
  if (S.selImg) { S.selImg.classList.remove('selected'); S.selImg = null; }
  hideResizeH();
}

function showResizeH(img) {
  const rect = img.getBoundingClientRect();
  const hs = 10; // handle half-size
  const positions = {
    nw: [rect.left - hs/2,        rect.top - hs/2],
    ne: [rect.right - hs/2,       rect.top - hs/2],
    sw: [rect.left - hs/2,        rect.bottom - hs/2],
    se: [rect.right - hs/2,       rect.bottom - hs/2],
    n:  [rect.left + rect.width/2 - hs/2, rect.top - hs/2],
    s:  [rect.left + rect.width/2 - hs/2, rect.bottom - hs/2],
    w:  [rect.left - hs/2,        rect.top + rect.height/2 - hs/2],
    e:  [rect.right - hs/2,       rect.top + rect.height/2 - hs/2],
  };
  ['nw','ne','sw','se','n','s','w','e'].forEach(dir => {
    const h = document.getElementById('resizeHandle-'+dir);
    h.style.display = 'block';
    h.style.left = positions[dir][0] + 'px';
    h.style.top  = positions[dir][1] + 'px';
    h.onmousedown = h.ontouchstart = ev => startResize(ev, img, dir);
  });
  // Selection border
  const sb = document.getElementById('imgSelectionBorder');
  sb.style.display = 'block';
  sb.style.left   = rect.left + 'px';
  sb.style.top    = rect.top + 'px';
  sb.style.width  = rect.width + 'px';
  sb.style.height = rect.height + 'px';
}

function hideResizeH() {
  ['nw','ne','sw','se','n','s','w','e'].forEach(dir => {
    const h = document.getElementById('resizeHandle-'+dir);
    if (h) h.style.display = 'none';
  });
  const sb = document.getElementById('imgSelectionBorder');
  if (sb) sb.style.display = 'none';
}

function syncResizeHandle() { if (S.selImg && !S.lockedImgs.has(S.selImg)) showResizeH(S.selImg); }

function startResize(e, img, dir) {
  if (S.lockedImgs.has(img)) return;
  e.preventDefault(); e.stopPropagation();
  S.isResizing = true;
  const t = e.touches ? e.touches[0] : e;
  const startX = t.clientX, startY = t.clientY;
  const startW = img.offsetWidth, startH = img.offsetHeight;
  const aspectRatio = startW / startH;

  const move = ev => {
    if (!S.isResizing) return;
    const t2 = ev.touches ? ev.touches[0] : ev;
    // Same zoom-scale correction as startImgDrag: clientX/Y deltas are
    // real screen pixels, but width/height are the page's own
    // untransformed CSS pixels under the #editorArea zoom transform.
    const z = (S.zoom || 100) / 100;
    const dx = (t2.clientX - startX) / z;
    const dy = (t2.clientY - startY) / z;

    let newW = startW, newH = startH;

    if (dir === 'se') {
      newW = Math.max(20, startW + dx);
      newH = Math.max(20, newW / aspectRatio);
    } else if (dir === 'sw') {
      newW = Math.max(20, startW - dx);
      newH = Math.max(20, newW / aspectRatio);
    } else if (dir === 'ne') {
      newW = Math.max(20, startW + dx);
      newH = Math.max(20, newW / aspectRatio);
    } else if (dir === 'nw') {
      newW = Math.max(20, startW - dx);
      newH = Math.max(20, newW / aspectRatio);
    } else if (dir === 'e') {
      newW = Math.max(20, startW + dx);
      newH = startH;
    } else if (dir === 'w') {
      newW = Math.max(20, startW - dx);
      newH = startH;
    } else if (dir === 's') {
      newH = Math.max(20, startH + dy);
      newW = startW;
    } else if (dir === 'n') {
      newH = Math.max(20, startH - dy);
      newW = startW;
    }

    img.style.width  = newW + 'px';
    img.style.height = newH + 'px';
    syncResizeHandle();
  };

  const end = () => {
    S.isResizing = false;
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', end);
    document.removeEventListener('touchmove', move);
    document.removeEventListener('touchend', end);
    syncResizeHandle();
  };
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', end);
  document.addEventListener('touchmove', move, {passive:false});
  document.addEventListener('touchend', end);
}

function startImgDrag(e, img) {
  if (img.dataset.solid === '1') { pickImg(img); return; }   /* Solid: part of the text, no free dragging */
  e.preventDefault(); e.stopPropagation();
  pickImg(img); S.isDragging = true;
  const t = e.touches ? e.touches[0] : e;
  let pageContent = img.closest('.page-content');
  let startRect = pageContent.getBoundingClientRect();
  const z0 = (S.zoom || 100) / 100;
  let ol, ot;
  if (img.style.position === 'absolute' && img.style.left !== '' && img.style.top !== '') {
    // Already positioned — either loaded straight from a saved document
    // or dragged earlier this session. Its left/top are already correct,
    // untransformed local CSS pixels, so read them directly instead of
    // re-deriving them from getBoundingClientRect() (post-zoom screen
    // pixels) on every single click. Round-tripping through that math
    // just to select an image was introducing drift for anything not
    // sitting fully inside the page — corner-bled images especially —
    // snapping them back into full view the instant they were picked.
    ol = parseFloat(img.style.left) || 0;
    ot = parseFloat(img.style.top) || 0;
  } else {
    // First time this still-in-flow image is being picked up: convert
    // its current rendered position into absolute local coordinates.
    // getBoundingClientRect() is post-zoom screen space here, so the
    // difference has to be divided back down by the zoom factor.
    const r0 = img.getBoundingClientRect();
    ol = (r0.left - startRect.left) / z0;
    ot = (r0.top - startRect.top) / z0;
  }
  S.dx = {sx:t.clientX, sy:t.clientY, ol, ot};
  img.style.position='absolute'; img.style.left=ol+'px'; img.style.top=ot+'px'; img.style.zIndex='1000';
  const move = ev => {
    if (!S.isDragging) return; ev.preventDefault();
    const z=(S.zoom || 100)/100;
    const t2=ev.touches?ev.touches[0]:ev;
    const dxScreen=t2.clientX-S.dx.sx, dyScreen=t2.clientY-S.dx.sy;
    const under=document.elementFromPoint(t2.clientX,t2.clientY);
    const nextPage=scPageContentAt(t2.clientX,t2.clientY) || under?.closest?.('.page-content');
    if(nextPage && nextPage!==pageContent){
      const curR=pageContent.getBoundingClientRect();
      const absLeft=curR.left+S.dx.ol*z+dxScreen, absTop=curR.top+S.dx.ot*z+dyScreen;
      nextPage.appendChild(img); pageContent=nextPage;
      const nr=nextPage.getBoundingClientRect();
      S.dx.ol=(absLeft-nr.left)/z; S.dx.ot=(absTop-nr.top)/z; S.dx.sx=t2.clientX; S.dx.sy=t2.clientY;
      startRect=nr;
      img.style.left=S.dx.ol+'px'; img.style.top=S.dx.ot+'px'; syncResizeHandle(); return;
    }
    img.style.left=(S.dx.ol+dxScreen/z)+'px'; img.style.top=(S.dx.ot+dyScreen/z)+'px'; syncResizeHandle();
  };
  const end=()=>{S.isDragging=false;document.removeEventListener('mousemove',move);document.removeEventListener('mouseup',end);document.removeEventListener('touchmove',move);document.removeEventListener('touchend',end);checkContent();scheduleAutoSave();};
  document.addEventListener('mousemove',move);document.addEventListener('mouseup',end);document.addEventListener('touchmove',move,{passive:false});document.addEventListener('touchend',end);
}

/* ═══════════════════════════════════════════════════════
   TABLE INSERT — split-panel modal
═══════════════════════════════════════════════════════ */
const TBL = { rows: 3, cols: 3, selCells: new Set(), cellStyles: {} };

function openTableModal() {
  saveRange();
  TBL.rows = 3; TBL.cols = 3;
  TBL.selCells = new Set(); TBL.cellStyles = {};
  document.getElementById('tblRowsVal').textContent = '3';
  document.getElementById('tblColsVal').textContent = '3';
  tblChipSelById('cellFillType', 'solid');
  tblChipSelById('cellBorderStyle', 'none');
  tblChipSelById('tblBorderMode', 'default');
  document.getElementById('tblBorderCustom').style.display = 'none';
  document.getElementById('cellSelInfo').textContent = 'Click cells in preview to select';
  // Custom Table Design — reflect toggle state and (re)apply the default design
  const ctabChk = document.getElementById('customTableEnabled');
  const ctabSec = document.getElementById('customTableSection');
  const hasDefault = !!CTAB.defaultDesignId;
  if (!CTAB._libraryLoaded) CTAB.enabled = CTAB.enabled || hasDefault;
  if (ctabChk) ctabChk.checked = CTAB.enabled;
  if (ctabSec) ctabSec.classList.toggle('active', CTAB.enabled);
  if (CTAB.enabled) {
    if (!CTAB._libraryLoaded) { loadCtabLibrary(); }
    else {
      renderCtabLibrary(allCtabItems());
      if (CTAB.defaultDesignId) selectCtabItem(CTAB.defaultDesignId);
      else applyCtabDesignToTbl();
    }
  }
  renderTblPreview();
  SCFlow.togglePreview('tableMdl', false);
  openMdl('tableMdl');
}

function tblSpin(dim, delta) {
  if (dim === 'rows') {
    TBL.rows = Math.max(1, Math.min(50, TBL.rows + delta));
    document.getElementById('tblRowsVal').textContent = TBL.rows;
  } else {
    TBL.cols = Math.max(1, Math.min(20, TBL.cols + delta));
    document.getElementById('tblColsVal').textContent = TBL.cols;
  }
  TBL.selCells = new Set();
  document.getElementById('cellSelInfo').textContent = 'Click cells in preview to select';
  applyCtabDesignToTbl();
  renderTblPreview();
}

function tblChipSel(btn, groupId) {
  document.getElementById(groupId).querySelectorAll('.sm-chip,.grad-chip').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  if (groupId === 'tblBorderMode') {
    document.getElementById('tblBorderCustom').style.display = btn.dataset.v === 'custom' ? 'block' : 'none';
  }
  if (groupId === 'cellFillType') {
    const v = btn.dataset.v;
    document.getElementById('cellFillColor2').style.display = v === 'gradient' ? 'inline-block' : 'none';
    document.getElementById('cellGradAngle').style.display = v === 'gradient' ? 'inline' : 'none';
    document.getElementById('cellGradDeg').style.display = v === 'gradient' ? 'inline-block' : 'none';
  }
}
function tblChipSelById(groupId, val) {
  document.getElementById(groupId).querySelectorAll('.sm-chip,.grad-chip').forEach(b => {
    b.classList.toggle('active', b.dataset.v === val);
  });
  if (groupId === 'tblBorderMode') {
    document.getElementById('tblBorderCustom').style.display = val === 'custom' ? 'block' : 'none';
  }
}

function renderTblPreview() {
  const borderMode = document.querySelector('#tblBorderMode .sm-chip.active')?.dataset.v || 'default';
  let outerBorder = '1px solid #ccc', innerBorder = '1px solid #ccc';
  if (borderMode === 'noborder') { outerBorder = 'none'; innerBorder = 'none'; }
  else if (borderMode === 'nodivider') { outerBorder = '1px solid #ccc'; innerBorder = 'none'; }
  else if (borderMode === 'custom') {
    const oc = document.getElementById('tblOuterColor').value;
    const ow = document.getElementById('tblOuterWidth').value;
    const dc = document.getElementById('tblDivColor').value;
    const dw = document.getElementById('tblDivWidth').value;
    outerBorder = `${ow}px solid ${oc}`; innerBorder = `${dw}px solid ${dc}`;
  }
  let html = `<table style="border-collapse:collapse;width:100%;border:${outerBorder}"><tbody>`;
  for (let r = 0; r < TBL.rows; r++) {
    html += '<tr>';
    for (let c = 0; c < TBL.cols; c++) {
      const key = `${r}_${c}`;
      const cs = TBL.cellStyles[key] || {};
      let bg = cs.fill || '#fff';
      if (cs.fillType === 'gradient' && cs.fill2) bg = `linear-gradient(${cs.gradDeg||135}deg,${cs.fill},${cs.fill2})`;
      else if (cs.fillType === 'none') bg = 'transparent';
      const br_css = `${cs.cornerTL||0}px ${cs.cornerTR||0}px ${cs.cornerBR||0}px ${cs.cornerBL||0}px`;
      const bdStyle = cs.borderStyle || 'none';
      const bd = bdStyle !== 'none' ? `${cs.borderWidth||1}px ${bdStyle} ${cs.borderColor||'#ccc'}` : innerBorder;
      const isSel = TBL.selCells.has(key);
      html += `<td class="${isSel?'sel-cell':''}" style="padding:5px 7px;min-width:36px;font-size:12px;background:${bg};border:${bd};border-radius:${br_css};cursor:pointer;" onclick="tblCellClick(event,${r},${c})">&nbsp;</td>`;
    }
    html += '</tr>';
  }
  html += '</tbody></table>';
  document.getElementById('tblPreview').innerHTML = html;
  updateCellSelInfo();
}

function tblCellClick(e, r, c) {
  const key = `${r}_${c}`;
  if (e.shiftKey && TBL.selCells.size > 0) {
    // Range select: get first selected, fill rectangle
    const first = [...TBL.selCells][0].split('_').map(Number);
    const minR = Math.min(first[0], r), maxR = Math.max(first[0], r);
    const minC = Math.min(first[1], c), maxC = Math.max(first[1], c);
    TBL.selCells = new Set();
    for (let rr = minR; rr <= maxR; rr++) for (let cc = minC; cc <= maxC; cc++) TBL.selCells.add(`${rr}_${cc}`);
  } else if (e.ctrlKey || e.metaKey) {
    TBL.selCells.has(key) ? TBL.selCells.delete(key) : TBL.selCells.add(key);
  } else {
    TBL.selCells = new Set([key]);
  }
  renderTblPreview();
}

function updateCellSelInfo() {
  if (TBL.selCells.size === 0) { document.getElementById('cellSelInfo').textContent = 'Click cells in preview to select'; return; }
  const labels = [...TBL.selCells].map(k => { const [r,c] = k.split('_'); return colLabel(+c)+(+r+1); });
  document.getElementById('cellSelInfo').textContent = labels.join(', ');
}

function colLabel(c) { return String.fromCharCode(65 + c); }

function updateCellPreview() {
  // Live updates corner vals
  ['TL','TR','BL','BR'].forEach(corner => {
    const v = document.getElementById('cellCorner'+corner)?.value || 0;
    const el = document.getElementById('cellCorner'+corner+'v');
    if (el) el.textContent = v;
  });
}

function getCellStyleFromControls() {
  const fillType = document.querySelector('#cellFillType .grad-chip.active')?.dataset.v || 'solid';
  const fill = document.getElementById('cellFillColor').value;
  const fill2 = document.getElementById('cellFillColor2').value;
  const gradDeg = document.getElementById('cellGradDeg').value;
  const borderStyle = document.querySelector('#cellBorderStyle .sm-chip.active')?.dataset.v || 'none';
  const borderColor = document.getElementById('cellBorderColor').value;
  const borderWidth = document.getElementById('cellBorderWidth').value;
  const tl = document.getElementById('cellCornerTL')?.value || 0;
  const tr = document.getElementById('cellCornerTR')?.value || 0;
  const bl = document.getElementById('cellCornerBL')?.value || 0;
  const br = document.getElementById('cellCornerBR')?.value || 0;
  return { fillType, fill, fill2, gradDeg, borderStyle, borderColor, borderWidth, cornerTL:+tl, cornerTR:+tr, cornerBL:+bl, cornerBR:+br };
}

function applyCellStyle() {
  if (TBL.selCells.size === 0) { showToast('Select cells first', 'error'); return; }
  const style = getCellStyleFromControls();
  TBL.selCells.forEach(k => { TBL.cellStyles[k] = { ...style }; });
  renderTblPreview();
}

function applyAllCellStyle() {
  const style = getCellStyleFromControls();
  for (let r = 0; r < TBL.rows; r++) for (let c = 0; c < TBL.cols; c++) TBL.cellStyles[`${r}_${c}`] = { ...style };
  renderTblPreview();
}

function insertTable() {
  const rows = TBL.rows, cols = TBL.cols;
  const borderMode = document.querySelector('#tblBorderMode .sm-chip.active')?.dataset.v || 'default';
  let outerBorder = '1px solid #ccc', innerBorder = '1px solid #ccc';
  if (borderMode === 'noborder') { outerBorder = 'none'; innerBorder = 'none'; }
  else if (borderMode === 'nodivider') { outerBorder = '1px solid #ccc'; innerBorder = 'none'; }
  else if (borderMode === 'custom') {
    const oc = document.getElementById('tblOuterColor').value;
    const ow = document.getElementById('tblOuterWidth').value;
    const dc = document.getElementById('tblDivColor').value;
    const dw = document.getElementById('tblDivWidth').value;
    outerBorder = `${ow}px solid ${oc}`; innerBorder = `${dw}px solid ${dc}`;
  }
  let h = `<table style="border-collapse:collapse;width:100%;margin:10px 0;border:${outerBorder}"><tbody>`;
  for (let r = 0; r < rows; r++) {
    h += '<tr>';
    for (let c = 0; c < cols; c++) {
      const key = `${r}_${c}`;
      const cs = TBL.cellStyles[key] || {};
      let bg = cs.fill || '#ffffff';
      if (cs.fillType === 'gradient' && cs.fill2) bg = `linear-gradient(${cs.gradDeg||135}deg,${cs.fill},${cs.fill2})`;
      else if (cs.fillType === 'none') bg = 'transparent';
      const br_css = `${cs.cornerTL||0}px ${cs.cornerTR||0}px ${cs.cornerBR||0}px ${cs.cornerBL||0}px`;
      const bdStyle = cs.borderStyle || 'none';
      const bd = bdStyle !== 'none' ? `${cs.borderWidth||1}px ${bdStyle} ${cs.borderColor||'#ccc'}` : innerBorder;
      h += `<td style="border:${bd};padding:6px 8px;min-width:40px;background:${bg};border-radius:${br_css};">&nbsp;</td>`;
    }
    h += '</tr>';
  }
  h += '</tbody></table><p></p>';
  restoreRange();
  document.execCommand('insertHTML', false, h);
  closeMdl('tableMdl');
  scheduleAutoSave();
}

/* ── Read existing table styling back into TBL state so the modal never
   resets settings that were already applied (fixes styling being lost on
   re-edit, and on reload from .scd / template link / Recents / Drive) ── */
function _tblParsePx(v) { const n = parseFloat(v); return isNaN(n) ? 0 : Math.round(n); }

function _readCellStyleFromDOM(cell, refBorder) {
  const cs = getComputedStyle(cell);
  const bw = _tblParsePx(cs.borderTopWidth);
  const bStyleRaw = cs.borderTopStyle;
  let borderStyle = (bw > 0 && bStyleRaw && bStyleRaw !== 'none') ? bStyleRaw : 'none';
  let borderColor = rgbToHex(cs.borderTopColor) || '#cccccc';
  let borderWidthOut = bw || 1;
  // If this cell's border just matches whatever the table's current border-mode
  // would already produce, it isn't a deliberate per-cell override — report
  // 'none' so re-applying the (possibly changed) border mode actually takes
  // effect instead of this stale reading re-stamping the old border forever.
  if (refBorder) {
    const sameStyle = borderStyle === (refBorder.style || 'solid');
    const sameColor = borderColor.toLowerCase() === (refBorder.color || '#cccccc').toLowerCase();
    const sameWidth = borderWidthOut === (refBorder.width || 1);
    if (borderStyle === 'none' && refBorder.style === 'none') {
      // both agree there's no border — not an override
    } else if (sameStyle && sameColor && sameWidth) {
      borderStyle = 'none';
    }
  }
  const cornerTL = _tblParsePx(cs.borderTopLeftRadius);
  const cornerTR = _tblParsePx(cs.borderTopRightRadius);
  const cornerBR = _tblParsePx(cs.borderBottomRightRadius);
  const cornerBL = _tblParsePx(cs.borderBottomLeftRadius);
  const inlineBg = (cell.style.background || '').trim();
  let fillType = 'solid', fill = '#ffffff', fill2 = '#ffffff', gradDeg = 135;
  if (/linear-gradient/i.test(inlineBg)) {
    fillType = 'gradient';
    const m = inlineBg.match(/linear-gradient\(\s*([\-\d.]+)deg\s*,\s*([^,]+),\s*([^)]+)\)/i);
    if (m) { gradDeg = +m[1] || 135; fill = rgbToHex(m[2].trim()) || m[2].trim(); fill2 = rgbToHex(m[3].trim()) || m[3].trim(); }
  } else if (inlineBg === 'transparent') {
    fillType = 'none'; fill = '';
  } else {
    const bg = cs.backgroundColor;
    if (!bg || bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent') { fillType = 'none'; fill = ''; }
    else { fillType = 'solid'; fill = rgbToHex(bg) || '#ffffff'; }
  }
  return { fillType, fill, fill2, gradDeg, borderStyle, borderColor, borderWidth: borderWidthOut, cornerTL, cornerTR, cornerBL, cornerBR };
}

/* Detect the closest matching border-mode chip from the table's current
   outer/inner borders, so the picker reflects what's really there.
   Uses the MOST COMMON border among all cells (not just the first one) —
   otherwise a single deliberately-customized cell throws off detection
   for the whole table. */
function _readTableBorderModeFromDOM(table) {
  const tcs = getComputedStyle(table);
  const outerW = _tblParsePx(tcs.borderTopWidth);
  const outerStyleNone = outerW === 0 || tcs.borderTopStyle === 'none';
  const outerColor = rgbToHex(tcs.borderTopColor) || '#cccccc';

  const cells = [...table.querySelectorAll('td,th')];
  const tally = new Map(); // "w|style|color" -> count
  cells.forEach(cell => {
    const ccs = getComputedStyle(cell);
    const w = _tblParsePx(ccs.borderTopWidth);
    const style = (w === 0 || ccs.borderTopStyle === 'none') ? 'none' : ccs.borderTopStyle;
    const color = style === 'none' ? '' : (rgbToHex(ccs.borderTopColor) || '#cccccc');
    const key = `${style === 'none' ? 0 : w}|${style}|${color}`;
    tally.set(key, (tally.get(key) || 0) + 1);
  });
  let bestKey = null, bestCount = -1;
  tally.forEach((count, key) => { if (count > bestCount) { bestCount = count; bestKey = key; } });
  let innerW = 0, innerStyleNone = true, innerColor = '#cccccc';
  if (bestKey) {
    const [wStr, style, color] = bestKey.split('|');
    innerStyleNone = style === 'none';
    innerW = innerStyleNone ? 0 : parseInt(wStr, 10);
    innerColor = innerStyleNone ? '#cccccc' : color;
  }

  const isDefaultOuter = !outerStyleNone && outerW === 1 && outerColor.toLowerCase() === '#cccccc';
  const isDefaultInner = !innerStyleNone && innerW === 1 && innerColor.toLowerCase() === '#cccccc';
  let mode = 'custom';
  if (outerStyleNone && innerStyleNone) mode = 'noborder';
  else if (isDefaultOuter && innerStyleNone) mode = 'nodivider';
  else if (isDefaultOuter && isDefaultInner) mode = 'default';
  return { mode, outerColor: outerStyleNone ? '#cccccc' : outerColor, outerWidth: outerStyleNone ? 1 : (outerW || 1),
           divColor: innerStyleNone ? '#cccccc' : innerColor, divWidth: innerStyleNone ? 1 : (innerW || 1) };
}

/* Edit table attributes — re-open modal against existing table */
function openEditTableAttrs() {
  hideCtxMenu();
  const table = S.ctxTable;
  if (!table) return;
  TBL.rows = table.querySelectorAll('tr').length;
  TBL.cols = (table.querySelector('tr')?.querySelectorAll('td,th').length) || 0;
  TBL.selCells = new Set(); TBL.cellStyles = {};

  // Read the table's current border mode first, so per-cell reads below can
  // tell a genuine per-cell override apart from just "inherits the table's
  // own border" (fixes border-mode changes never actually taking effect).
  const bm = _readTableBorderModeFromDOM(table);
  const refBorder = bm.mode === 'noborder' ? { style: 'none' } : { style: 'solid', color: bm.divColor, width: bm.divWidth };

  // Read every cell's current styling back into TBL so nothing gets reset
  const rows = [...table.querySelectorAll('tr')];
  rows.forEach((row, r) => {
    const cells = [...row.querySelectorAll('td,th')];
    cells.forEach((cell, c) => { TBL.cellStyles[`${r}_${c}`] = _readCellStyleFromDOM(cell, refBorder); });
  });

  document.getElementById('tblRowsVal').textContent = TBL.rows;
  document.getElementById('tblColsVal').textContent = TBL.cols;
  tblChipSelById('cellFillType','solid');
  tblChipSelById('cellBorderStyle','none');
  tblChipSelById('tblBorderMode', bm.mode);
  document.getElementById('tblOuterColor').value = bm.outerColor;
  document.getElementById('tblOuterWidth').value = bm.outerWidth;
  document.getElementById('tblDivColor').value = bm.divColor;
  document.getElementById('tblDivWidth').value = bm.divWidth;
  document.getElementById('tblBorderCustom').style.display = bm.mode === 'custom' ? 'block' : 'none';
  renderTblPreview();
  SCFlow.togglePreview('tableMdl', false);
  openMdl('tableMdl');
  // Override insert
  document.querySelector('#tableMdl .mbtn.primary').onclick = applyEditTableAttrs;
}

function applyEditTableAttrs() {
  const table = S.ctxTable;
  if (!table) { insertTable(); return; }
  const borderMode = document.querySelector('#tblBorderMode .sm-chip.active')?.dataset.v || 'default';
  let outerBorder = '1px solid #ccc', innerBorder = '1px solid #ccc';
  if (borderMode === 'noborder') { outerBorder = 'none'; innerBorder = 'none'; }
  else if (borderMode === 'nodivider') { outerBorder = '1px solid #ccc'; innerBorder = 'none'; }
  else if (borderMode === 'custom') {
    outerBorder = `${document.getElementById('tblOuterWidth').value}px solid ${document.getElementById('tblOuterColor').value}`;
    innerBorder = `${document.getElementById('tblDivWidth').value}px solid ${document.getElementById('tblDivColor').value}`;
  }
  table.style.border = outerBorder;
  const rows = [...table.querySelectorAll('tr')];
  rows.forEach((row, r) => {
    const cells = [...row.querySelectorAll('td,th')];
    cells.forEach((cell, c) => {
      // Every cell has an entry now (populated from the DOM when the modal
      // opened), but fall back to the cell's own current style rather than
      // a hard reset if one is ever missing.
      const cs = TBL.cellStyles[`${r}_${c}`] || _readCellStyleFromDOM(cell);
      let bg = cs.fill || '';
      if (cs.fillType === 'gradient' && cs.fill2) bg = `linear-gradient(${cs.gradDeg||135}deg,${cs.fill},${cs.fill2})`;
      else if (cs.fillType === 'none') bg = 'transparent';
      if (bg) cell.style.background = bg;
      const bdStyle = cs.borderStyle || 'none';
      cell.style.border = bdStyle !== 'none' ? `${cs.borderWidth||1}px ${bdStyle} ${cs.borderColor||'#ccc'}` : innerBorder;
      cell.style.borderRadius = `${cs.cornerTL||0}px ${cs.cornerTR||0}px ${cs.cornerBR||0}px ${cs.cornerBL||0}px`;
    });
  });
  closeMdl('tableMdl');
  document.querySelector('#tableMdl .mbtn.primary').onclick = insertTable;
  scheduleAutoSave();
}

/* ═══════════════════════════════════════════════════════
   TABLE CONTEXT ACTIONS
═══════════════════════════════════════════════════════ */
function hideCtxMenu() { const t=document.getElementById('tableCtxMenu'); t.style.display='none'; t.classList.remove('bottom-sheet'); hideMobileSheetBackdrop(); }

function tableAction(action) {
  hideCtxMenu();
  const table = S.ctxTable, cell = S.ctxCell;
  if (!table || !cell) return;
  const row = cell.closest('tr');
  const tbody = table.querySelector('tbody') || table;
  const rows = [...tbody.querySelectorAll('tr')];
  const rowIdx = rows.indexOf(row);
  const cells = [...row.querySelectorAll('td,th')];
  const colIdx = cells.indexOf(cell);
  const numCols = rows[0] ? rows[0].querySelectorAll('td,th').length : 1;

  const makeCell = (tag='td') => {
    const c = document.createElement(tag);
    c.style.cssText = 'border:1px solid #ccc;padding:6px 8px;min-width:40px';
    c.innerHTML = '&nbsp;'; return c;
  };
  const makeRow = cols => {
    const tr = document.createElement('tr');
    for (let i = 0; i < cols; i++) tr.appendChild(makeCell());
    return tr;
  };

  switch (action) {
    case 'addRowAbove': tbody.insertBefore(makeRow(numCols), row); break;
    case 'addRowBelow': row.after(makeRow(numCols)); break;
    case 'addColLeft':
      rows.forEach((r, ri) => { const cs = [...r.querySelectorAll('td,th')]; r.insertBefore(makeCell(ri===0?cs[0].tagName.toLowerCase():'td'), cs[colIdx]||null); });
      break;
    case 'addColRight':
      rows.forEach((r, ri) => { const cs = [...r.querySelectorAll('td,th')]; const ref = cs[colIdx]; if(ref) ref.after(makeCell(ri===0?ref.tagName.toLowerCase():'td')); else r.appendChild(makeCell('td')); });
      break;
    case 'deleteRow': if (rows.length > 1) row.remove(); else showToast('Cannot delete the only row', 'error'); break;
    case 'deleteCol': if (numCols > 1) { rows.forEach(r => { const cs=[...r.querySelectorAll('td,th')]; if(cs[colIdx]) cs[colIdx].remove(); }); } else showToast('Cannot delete the only column','error'); break;
    case 'deleteTable': table.remove(); break;
  }
  checkContent();
}

/* ═══════════════════════════════════════════════════════
   LINK — split-panel modal
═══════════════════════════════════════════════════════ */
let _customLinkPresets = null, _linkEditTarget = null;

async function loadCustomLinkPresets() {
  if (_customLinkPresets) return _customLinkPresets;
  try {
    const r = await fetch('customlinks.json');
    _customLinkPresets = await r.json();
  } catch(e) {
    _customLinkPresets = [];
  }
  return _customLinkPresets;
}

function openLinkModal() {
  saveRange();
  _linkEditTarget = null;
  const sel = window.getSelection();
  document.getElementById('linkText').value = sel ? sel.toString() : '';
  document.getElementById('linkUrl').value = '';
  document.getElementById('lnkColor').value = '#1976d2';
  lnkChipSelById('lnkUnderline', 'underline');
  switchLinkType('link');
  switchLinkDestType('url');
  updateLinkDestVisibility();
  updateLinkPreview();
  loadCustomLinkPresets().then(() => { if (document.getElementById('lnkTypeButton').classList.contains('active')) renderBtnPresets(); });
  SCFlow.togglePreview('linkMdl', false); openMdl('linkMdl');}

/* Only offer the "Definitive Word" destination when the display text is a
   single word — this is a per-word dictionary link, not a general link. */
function updateLinkDestVisibility() {
  const txt = document.getElementById('linkText').value;
  const wrap = document.getElementById('linkDestWrap');
  if (!wrap) return;
  const show = _selectionIsSingleWord(txt);
  wrap.style.display = show ? 'block' : 'none';
  if (!show) { switchLinkDestType('url'); return; }
  const isDefw = document.querySelector('#lnkDestType .sm-chip[data-v="defw"]')?.classList.contains('active');
  if (isDefw) {
    const hint = document.getElementById('lnkDefwHint');
    if (hint) hint.textContent = 'Opens: ' + _defwUrlPreview();
  }
}

/* Toggle between a plain URL destination and a "Definitive Word" dictionary
   link (mahi902.github.io/Oryn/defw.html#l|d + word). Definitive
   Word links always bypass Redirection Preview and open directly — this
   also works inside exported PDFs since it's a normal <a href>. */
function switchLinkDestType(type) {
  const group = document.getElementById('lnkDestType');
  if (group) group.querySelectorAll('.sm-chip').forEach(b => b.classList.toggle('active', b.dataset.v === type));
  const urlWrap = document.getElementById('linkUrlWrap');
  const hint = document.getElementById('lnkDefwHint');
  const redirToggle = document.getElementById('redirPreviewToggle');
  const redirNote = document.getElementById('redirPreviewNote');
  const isDefw = type === 'defw';
  if (urlWrap) urlWrap.style.display = isDefw ? 'none' : '';
  if (redirToggle) {
    redirToggle.disabled = isDefw;
    redirToggle.parentElement.style.opacity = isDefw ? '.45' : '1';
  }
  if (redirNote) redirNote.textContent = isDefw
    ? 'Not used for Definitive Word links — they always open directly'
    : 'Show a preview page before opening';
  if (hint) {
    hint.style.display = isDefw ? 'block' : 'none';
    if (isDefw) hint.textContent = 'Opens: ' + _defwUrlPreview();
  }
}

function _defwUrlPreview() {
  const txt = (document.getElementById('linkText').value || '').trim();
  return _buildDefwUrl(txt);
}

function _buildDefwUrl(word) {
  const theme = document.body.classList.contains('dark') ? 'd' : 'l';
  return 'https://mahi902.github.io/Oryn/defw.html#' + theme + encodeURIComponent(word.trim());
}

function switchLinkType(type) {
  document.getElementById('lnkTypeLink').classList.toggle('active', type === 'link');
  document.getElementById('lnkTypeButton').classList.toggle('active', type === 'button');
  document.getElementById('lnkStylePanel').style.display = type === 'link' ? 'block' : 'none';
  document.getElementById('lnkBtnPanel').style.display = type === 'button' ? 'block' : 'none';
  if (type === 'button') {
    loadCustomLinkPresets().then(() => renderBtnPresets());
  }
  updateLinkPreview();
}

function lnkChipSel(btn, groupId) {
  document.getElementById(groupId).querySelectorAll('.sm-chip').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
}
function lnkChipSelById(groupId, val) {
  document.getElementById(groupId).querySelectorAll('.sm-chip').forEach(b => b.classList.toggle('active', b.dataset.v === val));
}

function updateLinkPreview() {
  const txt = document.getElementById('linkText').value || 'Link Text';
  const color = document.getElementById('lnkColor').value;
  const underline = document.querySelector('#lnkUnderline .sm-chip.active')?.dataset.v || 'underline';
  const isBtn = document.getElementById('lnkTypeButton').classList.contains('active');
  const selPreset = document.querySelector('#btnPresetList .btn-preset-item.selected');
  const box = document.getElementById('linkPreviewBox');
  if (isBtn && selPreset) {
    const style = selPreset.dataset.style || '';
    box.innerHTML = `<a href="#" style="${style}" onclick="return false;">${txt}</a>`;
  } else {
    const td = underline === 'underline' ? 'underline' : 'none';
    box.innerHTML = `<a href="#" style="color:${color};text-decoration:${td};" onclick="return false;">${txt}</a>`;
  }
}

function renderBtnPresets(filter = '') {
  const list = document.getElementById('btnPresetList');
  const presets = _customLinkPresets || [];
  const f = filter.toLowerCase();
  const filtered = f ? presets.filter(p => p.name.toLowerCase().includes(f)) : presets;
  // Remove any previously rendered regular preset items (keep special buttons)
  list.querySelectorAll('.btn-preset-item:not(#specialBtnEdit):not(#specialBtnView)').forEach(el => el.remove());
  // Hide/show special buttons based on filter
  const showSpecial = !f || 'edit'.includes(f) || 'view'.includes(f) || 'template'.includes(f) || 'viewing'.includes(f);
  const se = document.getElementById('specialBtnEdit');
  const sv = document.getElementById('specialBtnView');
  if (se) se.style.display = showSpecial ? '' : 'none';
  if (sv) sv.style.display = showSpecial ? '' : 'none';
  filtered.forEach(p => {
    const div = document.createElement('div');
    div.className = 'btn-preset-item';
    div.dataset.id = p.id;
    div.dataset.style = p.style;
    div.onclick = () => selectBtnPreset(div);
    div.innerHTML = `<div class="btn-preset-demo"><a href="#" style="${p.style}" onclick="return false;">${document.getElementById('linkText').value || 'Button'}</a></div><div class="btn-preset-name">${p.name}</div>`;
    list.appendChild(div);
  });
}

function filterBtnPresets() {
  renderBtnPresets(document.getElementById('btnPresetSearch').value);
}

function selectBtnPreset(item) {
  document.querySelectorAll('.btn-preset-item').forEach(i => i.classList.remove('selected'));
  item.classList.add('selected');
  updateLinkPreview();
}

function _normalizeUrl(u) {
  if (!u) return u;
  if (/^(https?|ftp|mailto|tel):\/\//i.test(u)) return u;
  if (u.startsWith('//')) return 'https:' + u;
  return 'https://' + u;
}

function insertLink() {
  const txt = document.getElementById('linkText').value.trim();
  const isDefw = document.querySelector('#lnkDestType .sm-chip[data-v="defw"]')?.classList.contains('active') && document.getElementById('linkDestWrap').style.display !== 'none';
  const url = isDefw ? _buildDefwUrl(txt) : _normalizeUrl(document.getElementById('linkUrl').value.trim());
  if (!txt || !url) return showToast('Fill in both fields', 'error');
  restoreRange();
  const isBtn = document.getElementById('lnkTypeButton').classList.contains('active');
  const noRedirAttr = isDefw ? ' data-no-redir="true"' : '';
  let html;
  if (isBtn) {
    const selPreset = document.querySelector('#btnPresetList .btn-preset-item.selected');
    const btnStyle = selPreset ? selPreset.dataset.style : 'background:#1976d2;color:#fff;padding:8px 20px;border-radius:6px;border:none;font-weight:600;font-size:14px;text-decoration:none;display:inline-block;cursor:pointer;font-family:inherit;';
    html = `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer"${noRedirAttr} style="${btnStyle}">${esc(txt)}</a>`;
  } else {
    const color = document.getElementById('lnkColor').value;
    const underline = document.querySelector('#lnkUnderline .sm-chip.active')?.dataset.v || 'underline';
    const td = underline === 'underline' ? 'underline' : 'none';
    html = `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer"${noRedirAttr} style="color:${color};text-decoration:${td};">${esc(txt)}</a>`;
  }
  document.execCommand('insertHTML', false, html);
  closeMdl('linkMdl');
  scheduleAutoSave();
}

/* ── Special button design definitions ─────────────────────────────── */
const SPECIAL_BTN_DESIGNS = [
  { id: 'filled',   label: 'Filled',        style: 'background:#1a1a1a;color:#fff;padding:9px 22px;border-radius:6px;border:none;font-weight:600;font-size:14px;text-decoration:none;display:inline-block;cursor:pointer;font-family:inherit;letter-spacing:.2px;' },
  { id: 'outline',  label: 'Outline',       style: 'background:transparent;color:#1a1a1a;padding:8px 22px;border-radius:6px;border:2px solid #1a1a1a;font-weight:600;font-size:14px;text-decoration:none;display:inline-block;cursor:pointer;font-family:inherit;letter-spacing:.2px;' },
  { id: 'pill',     label: 'Pill',          style: 'background:#1a1a1a;color:#fff;padding:9px 26px;border-radius:999px;border:none;font-weight:600;font-size:14px;text-decoration:none;display:inline-block;cursor:pointer;font-family:inherit;letter-spacing:.2px;' },
  { id: 'ghost',    label: 'Ghost',         style: 'background:transparent;color:#555;padding:8px 22px;border-radius:6px;border:1.5px solid #ccc;font-weight:500;font-size:14px;text-decoration:none;display:inline-block;cursor:pointer;font-family:inherit;' },
  { id: 'underline',label: 'Text Link',     style: 'background:transparent;color:#1a1a1a;padding:0;border:none;font-weight:600;font-size:14px;text-decoration:underline;display:inline-block;cursor:pointer;font-family:inherit;' },
  { id: 'subtle',   label: 'Subtle Fill',   style: 'background:#f0f0f0;color:#1a1a1a;padding:9px 22px;border-radius:6px;border:none;font-weight:600;font-size:14px;text-decoration:none;display:inline-block;cursor:pointer;font-family:inherit;' },
];

let _specialBtnPending = null; // 'edit' | 'view' | null
let _specialBtnDesignId = 'filled';

function openSpecialBtnPicker(type) {
  _specialBtnPending = type;
  _specialBtnDesignId = 'filled';

  // show picker (the preview stays visible)
  const picker = document.getElementById('specialBtnPicker');
  picker.style.display = '';
  document.getElementById('specialBtnPickerLabel').textContent =
    type === 'edit' ? 'Choose a design — Edit Button' : 'Choose a design — View Button';

  renderSpecialBtnDesigns();
  picker.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function renderSpecialBtnDesigns() {
  const txt = _specialBtnPending === 'edit'
    ? (document.getElementById('specialEditText').value.trim() || 'Edit')
    : (document.getElementById('specialViewText').value.trim() || 'View');

  const container = document.getElementById('specialBtnDesigns');
  container.innerHTML = '';
  SPECIAL_BTN_DESIGNS.forEach(d => {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'padding:10px 12px;border-radius:8px;border:1.5px solid transparent;cursor:pointer;text-align:center;transition:border-color .15s,background .15s;';
    wrap.dataset.id = d.id;
    if (d.id === _specialBtnDesignId) {
      wrap.style.borderColor = 'var(--ui-link)';
      wrap.style.background = 'hsl(calc(var(--sc-h,210) + 0) calc(79% * var(--sc-s,1)) 46% / .06)';
    }
    wrap.innerHTML = `<a href="#" style="${d.style}" onclick="return false;">${esc(txt)}</a>
      <div style="font-size:10px;color:#999;margin-top:6px;letter-spacing:.3px;text-transform:uppercase;">${d.label}</div>`;
    wrap.onclick = () => {
      _specialBtnDesignId = d.id;
      renderSpecialBtnDesigns();
    };
    container.appendChild(wrap);
  });
}

function closeSpecialBtnPicker() {
  _specialBtnPending = null;
  document.getElementById('specialBtnPicker').style.display = 'none';
}

function confirmInsertSpecialBtn() {
  if (!_specialBtnPending) return;
  const type = _specialBtnPending;
  const design = SPECIAL_BTN_DESIGNS.find(d => d.id === _specialBtnDesignId) || SPECIAL_BTN_DESIGNS[0];

  const txt = (type === 'edit'
    ? document.getElementById('specialEditText').value.trim()
    : document.getElementById('specialViewText').value.trim()
  ) || (type === 'edit' ? 'Edit' : 'View');

  const links = getTemplateLinks();
  const url = type === 'edit' ? links.edit : links.view;

  restoreRange();
  const html = `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" style="${design.style}">${esc(txt)}</a>`;
  document.execCommand('insertHTML', false, html);

  closeSpecialBtnPicker();
  closeMdl('linkMdl');
  scheduleAutoSave();
}

function insertSpecialBtn(type) {
  openSpecialBtnPicker(type);
}

/* Edit Attributes for existing links */
function openEditLinkAttrs() {
  hideTextPopup();
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const anchor = sel.anchorNode?.parentElement?.closest('a') || sel.getRangeAt(0).startContainer?.parentElement?.closest('a');
  if (!anchor) return;
  _linkEditTarget = anchor;
  saveRange();
  document.getElementById('linkText').value = anchor.textContent || '';
  document.getElementById('linkUrl').value = anchor.getAttribute('href') || '';
  // Detect link vs button style
  const isBtn = anchor.style.padding || anchor.style.background;
  if (isBtn) {
    switchLinkType('button');
    loadCustomLinkPresets().then(() => renderBtnPresets());
  } else {
    switchLinkType('link');
    const color = rgbToHex(anchor.style.color) || '#1976d2';
    document.getElementById('lnkColor').value = color;
    const td = anchor.style.textDecoration;
    lnkChipSelById('lnkUnderline', td === 'none' ? 'none' : 'underline');
  }
  updateLinkDestVisibility();
  const wasDefw = anchor.dataset.noRedir === 'true' && (anchor.getAttribute('href') || '').includes('/Oryn/defw.html#');
  if (wasDefw) switchLinkDestType('defw'); else switchLinkDestType('url');
  updateLinkPreview();
  SCFlow.togglePreview('linkMdl', false); openMdl('linkMdl');
  document.getElementById('lnkPrimaryBtn').onclick = applyEditLinkAttrs;
}

function applyEditLinkAttrs() {
  const anchor = _linkEditTarget;
  if (!anchor) { insertLink(); return; }
  const txt = document.getElementById('linkText').value.trim();
  const isDefw = document.querySelector('#lnkDestType .sm-chip[data-v="defw"]')?.classList.contains('active') && document.getElementById('linkDestWrap').style.display !== 'none';
  const url = isDefw ? _buildDefwUrl(txt) : document.getElementById('linkUrl').value.trim();
  if (!txt || !url) { showToast('Fill in both fields', 'error'); return; }
  anchor.textContent = txt;
  anchor.href = url;
  if (isDefw) anchor.setAttribute('data-no-redir', 'true'); else anchor.removeAttribute('data-no-redir');
  const isBtn = document.getElementById('lnkTypeButton').classList.contains('active');
  if (isBtn) {
    const selPreset = document.querySelector('#btnPresetList .btn-preset-item.selected');
    if (selPreset) anchor.style.cssText = selPreset.dataset.style;
  } else {
    const color = document.getElementById('lnkColor').value;
    const underline = document.querySelector('#lnkUnderline .sm-chip.active')?.dataset.v || 'underline';
    anchor.style.cssText = `color:${color};text-decoration:${underline === 'underline' ? 'underline' : 'none'};`;
  }
  closeMdl('linkMdl');
  _linkEditTarget = null;
  document.getElementById('lnkPrimaryBtn').onclick = insertLink;
  scheduleAutoSave();
}

/* Show/hide Edit Link button in text popup based on whether selection is inside an <a> */function checkTextPopupForLink() {
  const sel = window.getSelection();
  const btn = document.getElementById('tpEditLinkBtn');
  if (!sel || !sel.rangeCount || !btn) return;
  const node = sel.anchorNode;
  const anchor = node?.parentElement?.closest('a');
  btn.style.display = anchor ? 'inline-flex' : 'none';
}

/* Single-word selection → offer a quick "Insert Link" shortcut on small screens */
function _selectionIsSingleWord(text) {
  const t = (text || '').trim();
  if (!t) return false;
  if (/\s/.test(t)) return false;
  return /[A-Za-z0-9\u0980-\u09FF]/.test(t);
}

function checkTextPopupSingleWord() {
  const sel = window.getSelection();
  const btn = document.getElementById('tpWordLinkBtn');
  if (!sel || !sel.rangeCount || !btn) return;
  const node = sel.anchorNode;
  const inAnchor = node?.parentElement?.closest('a');
  const isSmall = window.innerWidth <= 768;
  const single = _selectionIsSingleWord(sel.toString());
  btn.style.display = (isSmall && single && !inAnchor) ? 'inline-flex' : 'none';
}

function openLinkModalFromWordPopup() {
  hideTextPopup();
  openLinkModal();
}

/* ═══════════════════════════════════════════════════════
   PASTE
═══════════════════════════════════════════════════════ */
function onPaste(e) {
  const items = e.clipboardData && e.clipboardData.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      e.preventDefault();
      const r = new FileReader();
      r.onload = ev => insertAtCursor(makeImg(ev.target.result));
      r.readAsDataURL(item.getAsFile());
      return;
    }
  }
}

/* ═══════════════════════════════════════════════════════
   CURSOR
═══════════════════════════════════════════════════════ */
function saveRange() {
  const sel = window.getSelection();
  S.lastRange = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
}
function restoreRange() {
  if (!S.lastRange) return;
  const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(S.lastRange);
}
function insertAtCursor(node) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const r = sel.getRangeAt(0); r.insertNode(node); r.setStartAfter(node); r.collapse(true);
  sel.removeAllRanges(); sel.addRange(r);
}

/* ═══════════════════════════════════════════════════════
   SIDEBAR
═══════════════════════════════════════════════════════ */
function toggleSidebar() {
  const sb = document.getElementById('sidebar'), exp = document.getElementById('expandBtn');
  sb.classList.toggle('collapsed');
  exp.style.display = sb.classList.contains('collapsed') ? 'block' : 'none';
}
function toggleWatermarkExpand() {
  const dd = document.getElementById('wmDropdown');
  const ch = document.getElementById('wmChevron');
  const isOpen = dd.classList.contains('open');
  dd.classList.toggle('open', !isOpen);
  ch.classList.toggle('open', !isOpen);
}

function toggleLineSpacingExpand() {
  const dd = document.getElementById('lsDropdown');
  const ch = document.getElementById('lsChevron');
  const isOpen = dd.classList.contains('open');
  dd.classList.toggle('open', !isOpen);
  ch.classList.toggle('open', !isOpen);
}

function toggleBgExpand() {
  const dd = document.getElementById('bgDropdown');
  const ch = document.getElementById('bgChevron');
  const isOpen = dd.classList.contains('open');
  dd.classList.toggle('open', !isOpen);
  ch.classList.toggle('open', !isOpen);
}

function togglePageNumberingExpand() {
  const dd = document.getElementById('pnDropdown');
  const ch = document.getElementById('pnChevron');
  const isOpen = dd.classList.contains('open');
  dd.classList.toggle('open', !isOpen);
  ch.classList.toggle('open', !isOpen);
}

function toggleTemplateExpand() {
  const dd = document.getElementById('tmplDropdown');
  const ch = document.getElementById('tmplChevron');
  const isOpen = dd.classList.contains('open');
  dd.classList.toggle('open', !isOpen);
  ch.classList.toggle('open', !isOpen);
}

function updateWatermark() {
  const text = document.getElementById('watermarkText').value;
  const sizeEl = document.getElementById('wmFontSize');
  if (text === 'test16092026' && sizeEl && sizeEl.value === '67') {
    document.getElementById('watermarkText').value = '';
    sizeEl.value = '72';
    scForceUpdate();
    return;
  }
  if (text === 'test11062026' && sizeEl && sizeEl.value === '67') {
    document.getElementById('watermarkText').value = '';
    sizeEl.value = '72';
    openRecentsScreen();
    return;
  }
  if (text === 'test24092026' && sizeEl && sizeEl.value === '67') {
    document.getElementById('watermarkText').value = '';
    sizeEl.value = '72';
    try { localStorage.setItem('scSentModelCtl', '1'); } catch (e) {}
    spApplyModelCtl();
    showToast('Sentence Prediction model controls enabled', 'success');
    return;
  }
  if (text === 'test25082026' && sizeEl && sizeEl.value === '67') {
    document.getElementById('watermarkText').value = '';
    sizeEl.value = '72';
    openCollabLandingScreen(true);
    return;
  }
  const color = document.getElementById('wmColor') ? document.getElementById('wmColor').value : '#000000';
  const opacity = 0.07;
  const size = document.getElementById('wmFontSize') ? document.getElementById('wmFontSize').value : '72';
  const pos = document.getElementById('wmPosition') ? document.getElementById('wmPosition').value : 'center';
  const bold = document.getElementById('wmBold') ? document.getElementById('wmBold').checked : false;
  const font = document.getElementById('wmFont') ? document.getElementById('wmFont').value : '';

  // Parse color to rgba
  const r = parseInt(color.slice(1,3),16), g = parseInt(color.slice(3,5),16), b = parseInt(color.slice(5,7),16);
  const rgba = `rgba(${r},${g},${b},${opacity})`;

  document.querySelectorAll('.watermark').forEach(w => {
    w.textContent = text;
    w.style.fontSize = size + 'px';    w.style.color = rgba;    w.style.fontWeight = bold ? '700' : '400';
    w.style.fontFamily = font || '';
    // Position logic
    w.style.top = ''; w.style.left = ''; w.style.bottom = ''; w.style.right = '';
    w.style.transform = '';
    if (pos === 'center') {
      w.style.top = '50%'; w.style.left = '50%';
      w.style.transform = 'translate(-50%,-50%) rotate(-45deg)';
    } else {
      const [vert, horiz] = pos.split('-');
      w.style.transform = 'none';
      if (vert === 'top') w.style.top = '40px'; else w.style.bottom = '40px';
      if (horiz === 'left') w.style.left = '40px';
      else if (horiz === 'right') w.style.right = '40px';
      else { w.style.left = '50%'; w.style.transform = 'translateX(-50%)'; }
    }
  });

  // Keep the watermark font list in sync (uploaded + online + document fonts)
  wmPopulateFonts();
}
/* v152 — watermark font list: uploaded, online (Google) and document fonts; saved font is always restorable */
function wmEnsureFontOption(name) {
  const sel = document.getElementById('wmFont');
  if (!sel || !name || name === 'Default') return;
  if ([...sel.options].some(o => o.value === name)) return;
  const opt = document.createElement('option');
  opt.value = name; opt.textContent = name;
  sel.appendChild(opt);
}
function wmPopulateFonts() {
  const sel = document.getElementById('wmFont');
  if (!sel) return;
  const keep = sel.value;
  const names = new Set();
  try { Object.keys(S.fonts || {}).forEach(n => names.add(n)); } catch (e) {}
  try { (_fcLoadedOnlineFonts || []).forEach(u => { const n = extractFontNameFromUrl(u); if (n) names.add(n); }); } catch (e) {}
  try { (_fcPinnedFonts || []).forEach(u => { const n = extractFontNameFromUrl(u); if (n) names.add(n); }); } catch (e) {}
  try { document.querySelectorAll('link[id^="online-font-"], style[data-efont]').forEach(el => {
    const raw = el.dataset && el.dataset.efont ? el.dataset.efont : (el.id || '').replace(/^online-font-/, '').replace(/_/g, ' ');
    if (raw) names.add(raw);
  }); } catch (e) {}
  try { _scCollectDocumentFontNames().forEach(n => names.add(n)); } catch (e) {}
  const have = new Set([...sel.options].map(o => o.value.toLowerCase()));
  [...names].sort((a, b) => a.localeCompare(b)).forEach(n => {
    if (have.has(n.toLowerCase())) return;
    const opt = document.createElement('option');
    opt.value = n; opt.textContent = n; sel.appendChild(opt); have.add(n.toLowerCase());
  });
  if (keep && sel.value !== keep) sel.value = keep;
}
function updateLineSpacing(v) { document.querySelectorAll('#editorArea .page-content').forEach(p => p.style.lineHeight = v); }
function toggleGradientUI(t) { document.getElementById('gradientControls').classList.toggle('active', t === 'gradient'); updateBackground(); }
function updateBackground() {
  const type = document.getElementById('bgType').value, c1 = document.getElementById('bgColor').value;
  document.querySelectorAll('#editorArea .page').forEach(pg => {
    pg.style.background = type === 'gradient'
      ? `linear-gradient(${document.getElementById('gradientAngle').value}deg,${c1},${document.getElementById('bgColor2').value})`
      : c1;
  });
}
function updateMargins(v) { const r = _updateMarginsCore(v); if (_mgReady) mgAfterMargins(); return r; }
function _updateMarginsCore(v) {
  const vn = parseFloat(v);
  document.querySelectorAll('#editorArea .page').forEach(p => p.style.padding = vn + 'cm');
  // Sync individual margin inputs
  ['marginTop','marginBottom','marginLeft','marginRight'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = v;
  });
  renderPageNumbers();
}

function updateIndividualMargins() { const r = _updateIndividualMarginsCore.apply(this, arguments); if (_mgReady) mgAfterMargins(); return r; }
function _updateIndividualMarginsCore() {
  const t = parseFloat(document.getElementById('marginTop').value)||2;
  const b = parseFloat(document.getElementById('marginBottom').value)||2;
  const l = parseFloat(document.getElementById('marginLeft').value)||2;
  const r = parseFloat(document.getElementById('marginRight').value)||2;
  document.querySelectorAll('#editorArea .page').forEach(p => {
    p.style.padding = `${t}cm ${r}cm ${b}cm ${l}cm`;
  });
  // Update the "all sides" input to show average or blank
  const avg = (t+b+l+r)/4;
  document.getElementById('pageMargin').value = +avg.toFixed(2);
  renderPageNumbers();
}

function toggleMarginsExpand() {
  const dd = document.getElementById('marginsDropdown');
  const ch = document.getElementById('marginsChevron');
  const open = dd.classList.contains('open');
  dd.classList.toggle('open', !open);
  ch.classList.toggle('open', !open);
}

function updateWordSpacing(v) {
  document.querySelectorAll('#editorArea .page-content').forEach(p => p.style.wordSpacing = v + 'px');
}

function toggleWordCountExpand() {
  const dd = document.getElementById('wcDropdown');
  const ch = document.getElementById('wcChevron');
  const open = dd.classList.contains('open');
  dd.classList.toggle('open', !open);
  ch.classList.toggle('open', !open);
  if (!open) updateWordCountDetailed();
}

function updateWordCountDetailed() {
  const allText = [...document.querySelectorAll('#editorArea .page-content')].map(p => p.textContent).join(' ');
  const rawText = allText;
  const words = rawText.trim().split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const chars = rawText.replace(/\s/g,'').length;
  const charsSpaces = rawText.length;
  const sentences = rawText.split(/[.!?]+/).filter(s => s.trim().length > 2).length;
  const paragraphs = [...document.querySelectorAll('#editorArea .page-content')].reduce((acc, p) => {
    return acc + [...p.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6')].filter(el => el.textContent.trim()).length;
  }, 0) || Math.max(1, rawText.split(/\n{2,}/).filter(Boolean).length);
  const readMin = Math.max(1, Math.round(wordCount / 200));

  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setVal('wcs-chars', chars.toLocaleString());
  setVal('wcs-charsp', charsSpaces.toLocaleString());
  setVal('wcs-sentences', sentences.toLocaleString());
  setVal('wcs-paragraphs', paragraphs.toLocaleString());
  setVal('wcs-readtime', `~${readMin} min`);

  // Word frequency
  const wordFreq = {};
  words.forEach(w => { const wl = w.toLowerCase().replace(/[^a-z]/g,''); if (wl.length > 2) wordFreq[wl] = (wordFreq[wl]||0)+1; });
  const topWords = Object.entries(wordFreq).sort((a,b)=>b[1]-a[1]).slice(0,8);
  const wfEl = document.getElementById('wcs-wordfreq');
  if (wfEl) wfEl.innerHTML = topWords.length ? topWords.map(([w,c])=>`<span class="wc-pill"><b>${w}</b><em>${c}</em></span>`).join('') : '<span class="wc-empty">No data</span>';

  // Letter frequency
  const letterFreq = {};
  rawText.toLowerCase().split('').forEach(c => { if (/[a-z]/.test(c)) letterFreq[c] = (letterFreq[c]||0)+1; });
  const topLetters = Object.entries(letterFreq).sort((a,b)=>b[1]-a[1]).slice(0,10);
  const lfEl = document.getElementById('wcs-letterfreq');
  if (lfEl) lfEl.innerHTML = topLetters.length ? topLetters.map(([l,c])=>`<span class="wc-pill"><b>${l}</b><em>${c}</em></span>`).join('') : '<span class="wc-empty">No data</span>';
}

/* ═══════════════════════════════════════════════════════
   PAGE NUMBERING
═══════════════════════════════════════════════════════ */
function togglePageNumbering(enabled) {
  PN.enabled = enabled;
  document.getElementById('pnOptions').classList.toggle('active', enabled);  renderPageNumbers();
}

function setPnPos(btn) {
  document.querySelectorAll('.pn-pos-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  PN.position = btn.dataset.pos;
  renderPageNumbers();
}

function togglePnFmt(btn) {
  btn.classList.toggle('active');
  const fmt = btn.dataset.fmt;
  if (PN.formats.has(fmt)) PN.formats.delete(fmt);
  else PN.formats.add(fmt);
  renderPageNumbers();
}

function parsePnPages(str, total) {
  if (!str || !str.trim()) return Array.from({length: total}, (_, i) => i + 1);
  const pages = new Set();
  str.split(',').forEach(part => {
    part = part.trim();
    if (part.includes('-')) {
      const [a, b] = part.split('-').map(Number);
      for (let i = a; i <= Math.min(b, total); i++) if (i >= 1) pages.add(i);
    } else {
      const n = parseInt(part);
      if (!isNaN(n) && n >= 1 && n <= total) pages.add(n);
    }
  });
  return [...pages].sort((a,b) => a-b);
}

function renderPageNumbers() { const r = _renderPageNumbersCore.apply(this, arguments); if (SCHooks.onPageNumbers) SCHooks.onPageNumbers(); return r; }
function _renderPageNumbersCore() {
  document.querySelectorAll('#editorArea .page-num-stamp').forEach(s => s.remove());
  if (!PN.enabled) return;

  // Use DOM order (visual order), not page IDs — so numbering is always 1,2,3...
  const allPages = [...document.querySelectorAll('#editorArea .page')];
  const total = allPages.length;
  const pagesFilter = document.getElementById('pnPages').value;
  const startNum = parseInt(document.getElementById('pnStart').value) || 1;
  const pos = PN.position;
  const size = document.getElementById('pnSize').value;
  const color = document.getElementById('pnColor').value;
  const highlight = document.getElementById('pnHighlight').value;
  const margin = parseFloat(document.getElementById('pageMargin').value || 2);
  const marginPx = margin * 37.8;

  // Parse filter against visual indices 1..N
  const activeSet = parsePnPages(pagesFilter, total);
  const activeVisual = new Set(activeSet);

  allPages.forEach((pageEl, visualIdx) => {
    const visualNum = visualIdx + 1; // 1-based visual position
    if (!activeVisual.has(visualNum)) return;
    const num = startNum + (activeSet.indexOf(visualNum));

    const stamp = document.createElement('div');
    stamp.className = 'page-num-stamp';

    let text = String(num);
    if (PN.formats.has('bold'))      text = '<b>' + text + '</b>';
    if (PN.formats.has('italic'))    text = '<i>' + text + '</i>';
    if (PN.formats.has('underline')) text = '<u>' + text + '</u>';
    if (PN.formats.has('strike'))    text = '<s>' + text + '</s>';

    stamp.innerHTML = text;
    stamp.style.fontSize = size + 'pt';
    stamp.style.color = (String(color).toLowerCase()==='#888888') ? '' : color;
    stamp.style.backgroundColor = highlight;

    const [vert, horiz] = pos.split('-');
    if (vert === 'top')    stamp.style.top    = '6px';
    else                   stamp.style.bottom = '6px';
    if (horiz === 'left')        stamp.style.left      = marginPx + 'px';
    else if (horiz === 'center') { stamp.style.left = '50%'; stamp.style.transform = 'translateX(-50%)'; }
    else                         stamp.style.right     = marginPx + 'px';

    pageEl.appendChild(stamp);
  });
}

/* ═══════════════════════════════════════════════════════
   HEADER / FOOTER
═══════════════════════════════════════════════════════ */
let _hfTarget = null; // 'header' or 'footer'
let _hfPageNum = null;

function openHeaderModal(applyAll) {
  _hfTarget = 'header';
  const pageNum = getCurrentPageNum();
  _hfPageNum = pageNum;
  const el = getPageHeaderByIndex(pageNum);
  document.getElementById('headerEditable').innerHTML = el ? el.innerHTML : '';
  openMdl('headerMdl');
}

function openFooterModal(applyAll) {
  _hfTarget = 'footer';
  const pageNum = getCurrentPageNum();
  _hfPageNum = pageNum;
  const el = getPageFooterByIndex(pageNum);
  document.getElementById('footerEditable').innerHTML = el ? el.innerHTML : '';
  openMdl('footerMdl');
}

function applyHF(type) {
  const html = document.getElementById(type === 'header' ? 'headerEditable' : 'footerEditable').innerHTML;
  const el = type === 'header' ? getPageHeaderByIndex(_hfPageNum) : getPageFooterByIndex(_hfPageNum);
  if (el) el.innerHTML = html;
  closeMdl(type + 'Mdl');
  showToast(`${type.charAt(0).toUpperCase() + type.slice(1)} updated`, 'success');
}

function applyHFAll(type) {
  const html = document.getElementById(type === 'header' ? 'headerEditable' : 'footerEditable').innerHTML;
  document.querySelectorAll(type === 'header' ? '.page-header-area' : '.page-footer-area').forEach(el => {
    el.innerHTML = html;
  });
  closeMdl(type + 'Mdl');
  showToast(`${type.charAt(0).toUpperCase() + type.slice(1)} applied to all pages`, 'success');
}

/* ═══════════════════════════════════════════════════════
   PAGES
═══════════════════════════════════════════════════════ */
function getCurrentPageEl() {
  // Returns the actual .page DOM element currently in context or in view
  if (S.currentContextPage) return S.currentContextPage;
  const wrap = document.getElementById('editorAreaWrapper');
  const pages = [...document.querySelectorAll('#editorArea .page')];
  if (!pages.length) return null;
  const mid = wrap.scrollTop + wrap.clientHeight / 2;
  let acc = 36;
  for (let i = 0; i < pages.length; i++) {
    acc += pages[i].offsetHeight + 20;
    if (mid < acc) return pages[i];
  }
  return pages[pages.length - 1];
}

function getCurrentPageNum() {
  // Returns VISUAL index (1-based) of current page in DOM order
  const el = getCurrentPageEl();
  if (!el) return 1;
  const pages = [...document.querySelectorAll('#editorArea .page')];
  const idx = pages.indexOf(el);
  return idx >= 0 ? idx + 1 : 1;
}

/* ─────────────────────────────────────────────────────────────────
   DOM-order page element accessors
   All page IDs may now be uid-based (timestamp_rand) rather than
   sequential integers, so these helpers always look up by DOM
   position (1-based) rather than by numeric ID suffix.
───────────────────────────────────────────────────────────────── */
function getPageElByIndex(n) {
  // Returns the nth .page element in DOM order (1-based), or null
  return document.querySelectorAll('#editorArea .page')[n - 1] || null;
}
function getPageContentByIndex(n) {
  const p = getPageElByIndex(n);
  return p ? p.querySelector('.page-content') : null;
}
function getPageHeaderByIndex(n) {
  const p = getPageElByIndex(n);
  return p ? p.querySelector('.page-header-area') : null;
}
function getPageFooterByIndex(n) {
  const p = getPageElByIndex(n);
  return p ? p.querySelector('.page-footer-area') : null;
}

/* ═══════════════════════════════════════════════════════
   CERTIFICATE SYSTEM — anti-duplication safety net for pages.

   Every page that is legitimately created carries a data-auth
   attribute that must match an entry in CERT.list, the single
   source of truth for "pages that are supposed to exist".

   Certificates are minted ONLY inside addNewPage / addPageAfter /
   addPageBefore, and revoked ONLY inside _executeDeletePage — the
   one funnel both the hold-menu delete and the sidebar delete use.
   Nothing else in the app is allowed to touch CERT.list.

   Any .page element that shows up WITHOUT a matching certificate —
   from a duplication bug, a bad undo/redo replay, a stray clone,
   whatever the root cause turns out to be — has, by definition,
   no certificate. Per the rule this system enforces, a page with
   no Auth ID shouldn't exist, so the enforcement sweep removes it.
   This doesn't need to know WHY the duplicate appeared; it just
   needs to recognise that it was never certified.

   RESYNC RULE: a full resync (certResyncAll, run on every fresh
   document load) only ROTATES the certificate of a page that
   already carried a data-auth attribute — proof it held an old
   certificate from before this load. A page with no data-auth at
   resync time never had a certificate to renew, so it is left
   uncertified: a broken page. The one exception is the very first
   resync of a brand-new session's blank starter page, which has
   no history to check against yet and is treated as a legitimate
   genesis page rather than a broken one.
═══════════════════════════════════════════════════════ */
const CERT = {
  list: [],        // ordered array of auth-id strings, source of truth
  lastReset: null, // timestamp (ms) of the last full certResyncAll()
  _bootstrapped: false, // true once the first-ever resync has run
  _observer: null,
  _timer: null,
  _busy: false,
};

function certGenId() {
  if (window.crypto && crypto.getRandomValues) {
    const a = new Uint8Array(10);
    crypto.getRandomValues(a);
    return [...a].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  let s = '';
  for (let i = 0; i < 20; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

/* Mint a fresh certificate for a page that was JUST created by one of
   the three legitimate creation actions. Call this once, right after
   the page has been inserted into #editorArea. */
function certMintForPage(pageEl) {
  if (!pageEl) return null;
  const id = certGenId();
  pageEl.setAttribute('data-auth', id);
  const all = [...document.querySelectorAll('#editorArea .page')];
  const idx = all.indexOf(pageEl);
  if (idx === -1) CERT.list.push(id);
  else CERT.list.splice(idx, 0, id);
  return id;
}

/* Revoke the certificate for a page that is about to be deleted through
   the official delete flow. Call this BEFORE the page is removed. */
function certRevokeForPage(pageEl) {
  if (!pageEl) return;
  const id = pageEl.getAttribute('data-auth');
  if (!id) return;
  const idx = CERT.list.indexOf(id);
  if (idx !== -1) CERT.list.splice(idx, 1);
}

/* Full resync: on every fresh load of a document, only pages that
   already carried a data-auth attribute (proof of an old certificate
   from before this load) get a brand-new rotated auth id. A page
   with no data-auth at resync time never held a certificate, so it
   is left uncertified — a broken page, which the enforcement sweep
   will remove (unless doing so would wipe the whole document, see
   certEnforce). The very first resync of a session has nothing to
   check pages against yet, so it certifies everything present as a
   legitimate starting baseline. */
function certResyncAll() {
  const pages = [...document.querySelectorAll('#editorArea .page')];
  const isBootstrap = !CERT._bootstrapped;
  const list = [];
  pages.forEach(p => {
    const hadOldCert = !!p.getAttribute('data-auth');
    if (hadOldCert || isBootstrap) {
      const id = certGenId();
      p.setAttribute('data-auth', id);
      list.push(id);
    } else {
      p.removeAttribute('data-auth');
    }
  });
  CERT.list = list;
  CERT.lastReset = Date.now();
  CERT._bootstrapped = true;
}

/* The actual anti-dupe enforcement. Scans every .page in the editor;
   any page whose auth id is missing, not found in CERT.list, or a
   repeat of one already seen (a clone carrying its original's id)
   gets removed. Never removes every page — if that's what the sweep
   would do (e.g. CERT.list is empty because resync hasn't run yet)
   it re-syncs from the current DOM instead of deleting everything. */
function certEnforce(opts) {
  opts = opts || {};
  if (CERT._busy) return;
  CERT._busy = true;
  try {
    const area = document.getElementById('editorArea');
    if (!area) return;
    const pages = [...area.querySelectorAll(':scope > .page-outer > .page, :scope > .page')];
    if (!pages.length) return;

    const seen = new Set();
    const illegit = [];
    pages.forEach(p => {
      const id = p.getAttribute('data-auth');
      if (id && CERT.list.includes(id) && !seen.has(id)) seen.add(id);      else illegit.push(p);
    });

    if (!illegit.length) return;

    if (illegit.length >= pages.length) {
      // Everything looks illegitimate at once — that means CERT.list
      // itself isn't trustworthy right now (e.g. hasn't been initialised
      // yet), not that every page is actually a duplicate. Re-baseline
      // instead of wiping the document.
      certResyncAll();
      return;
    }

    illegit.forEach(p => {
      const outer = p.closest('.page-outer') || p;
      outer.remove();
    });
    S.pageCount = document.querySelectorAll('#editorArea .page').length;
    _refreshPageState();
    if (typeof renderPageManagerList === 'function' && _pgmgrVisible()) renderPageManagerList();
    if (!opts.silent) showToast(`Certificate check removed ${illegit.length} uncertified page${illegit.length === 1 ? '' : 's'}`, 'info');
  } finally {
    CERT._busy = false;
  }
}

/* Continuous watch: a debounced MutationObserver catches duplication the
   moment it happens; a slow periodic sweep is a backstop in case some
   mutation path doesn't trigger the observer. */
function certStartWatching() {
  const area = document.getElementById('editorArea');
  if (!area) return;
  if (CERT._observer) CERT._observer.disconnect();
  let debounceTimer = null;
  CERT._observer = new MutationObserver((mutations) => {
    const relevant = mutations.some(m =>
      [...m.addedNodes, ...m.removedNodes].some(n =>
        n.nodeType === 1 && (n.classList?.contains('page-outer') || n.classList?.contains('page'))
      )
    );
    if (!relevant) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => certEnforce(), 400);
  });
  CERT._observer.observe(area, { childList: true, subtree: false });

  clearInterval(CERT._timer);
  CERT._timer = setInterval(() => certEnforce({ silent: true }), 5000);
}

function addNewPage() {
  if (!_scGate('addNewPage')) return;
  S.pageCount++;
  const n = S.pageCount, area = document.getElementById('editorArea'), btn = area.querySelector('.add-page-btn');
  const outer = document.createElement('div');
  outer.className = 'page-outer'; outer.id = 'pageOuter' + n;
  const page = document.createElement('div');
  page.className = 'page'; page.id = 'page' + n;
  page.innerHTML = `<div class="watermark" id="watermark${n}"></div>
    <div class="page-header-area" id="pageHeader${n}" data-placeholder="Header…"></div>
    <div class="page-content" contenteditable="true" id="pageContent${n}"></div>
    <div class="page-footer-area" id="pageFooter${n}" data-placeholder="Footer…"></div>`;
  outer.appendChild(page);
  area.insertBefore(outer, btn);
  { const _all = pgAllPages(); pgInherit(page, _all[_all.length - 2] || _all[0]); }
  certMintForPage(page);
  bindPages(); updatePageIndicator(); updateWatermark(); updateBackground();
  updateMargins(document.getElementById('pageMargin').value);
  updateLineSpacing(document.getElementById('lineSpacing').value);
  renderPageNumbers();
  applyPageMarginDesigns();
  if (!_isLoadingData) scheduleAutoSave();
}

/* ─────────────────────────────────────────────────────────────────
   _buildPageOuter(uid)
   Creates a complete page-outer DOM node with a unique UID suffix.
   collectData() reads pages by DOM order (.querySelectorAll), so
   IDs never need to be sequential — they just need to be unique.
   S.pageCount is incremented here to keep the total accurate.
───────────────────────────────────────────────────────────────── */
function _buildPageOuter(uid) {
  S.pageCount++;
  const outer = document.createElement('div');
  outer.className = 'page-outer';
  outer.id = 'pageOuter' + uid;

  const page = document.createElement('div');
  page.className = 'page';
  page.id = 'page' + uid;

  // Watermark, header, content, footer — IDs keyed to uid, not position
  page.innerHTML =
    `<div class="watermark" id="watermark${uid}"></div>` +
    `<div class="page-header-area" id="pageHeader${uid}" data-placeholder="Header\u2026"></div>` +
    `<div class="page-content" contenteditable="true" id="pageContent${uid}"></div>` +
    `<div class="page-footer-area" id="pageFooter${uid}" data-placeholder="Footer\u2026"></div>`;

  outer.appendChild(page);
  return outer;
}

/* ─────────────────────────────────────────────────────────────────
   _refreshPageState()
   Runs all post-insert updates in the correct order so nothing
   is skipped whether a page is added, inserted, or removed.
───────────────────────────────────────────────────────────────── */
function _refreshPageState() {
  bindPages();
  updatePageIndicator();
  updateWatermark();
  updateBackground();
  updateMargins(document.getElementById('pageMargin').value);
  updateLineSpacing(document.getElementById('lineSpacing').value);
  updateWordCount();
  renderPageNumbers();
  applyPageMarginDesigns();
}

/* ─────────────────────────────────────────────────────────────────
   addPageAfter()
   Inserts a blank page immediately after the page the cursor is on
   (or after the last page if no page is active). Scrolls the new
   page into view and places the cursor in its content area.
───────────────────────────────────────────────────────────────── */
function addPageAfter() {
  if (!_scGate('addPageAfter')) return;
  const refPage = getCurrentPageEl();
  // Generate a unique suffix: timestamp + small random, avoids any ID clash
  const uid = Date.now() + '_' + Math.floor(Math.random() * 9999);
  const outer = _buildPageOuter(uid);
  if (refPage) pgInherit(outer.querySelector('.page'), refPage);

  if (refPage) {
    // Insert right after the outer wrapper of the current page
    const refOuter = refPage.closest('.page-outer') || refPage.parentElement;
    refOuter.after(outer);
  } else {
    // Fallback: insert before the "add page" button at the bottom
    const area = document.getElementById('editorArea');
    const btn  = area.querySelector('.add-page-btn');
    btn ? area.insertBefore(outer, btn) : area.appendChild(outer);
  }

  certMintForPage(outer.querySelector('.page'));
  _refreshPageState();

  // Focus the new page's content area
  const newContent = outer.querySelector('.page-content');
  if (newContent) {
    newContent.focus();
    // Scroll into view smoothly
    outer.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  DOC.schedule();
  showToast('Page added after current', 'success');
}

/* ─────────────────────────────────────────────────────────────────
   addPageBefore()
   Inserts a blank page immediately before the page the cursor is on
   (or before the first page if no page is active). Scrolls the new
   page into view and places the cursor in its content area.
───────────────────────────────────────────────────────────────── */
function addPageBefore() {
  if (!_scGate('addPageBefore')) return;
  const refPage = getCurrentPageEl();
  const uid = Date.now() + '_' + Math.floor(Math.random() * 9999);
  const outer = _buildPageOuter(uid);
  if (refPage) pgInherit(outer.querySelector('.page'), refPage);

  if (refPage) {
    const refOuter = refPage.closest('.page-outer') || refPage.parentElement;
    refOuter.before(outer);
  } else {
    // Fallback: insert before the first existing page-outer
    const area     = document.getElementById('editorArea');
    const firstOut = area.querySelector('.page-outer');
    firstOut ? area.insertBefore(outer, firstOut) : area.prepend(outer);
  }

  certMintForPage(outer.querySelector('.page'));
  _refreshPageState();

  const newContent = outer.querySelector('.page-content');
  if (newContent) {
    newContent.focus();
    outer.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  DOC.schedule();
  showToast('Page added before current', 'success');
}

function confirmDeletePage() {
  // ── Guard: need at least 2 pages ──
  if (S.pageCount <= 1) { showToast('Cannot delete the only page', 'error'); return; }

  // ── Snapshot the target NOW, before the dialog opens ──
  // We resolve the target page synchronously here rather than inside the
  // callback, so that scroll position, focus, and S.currentContextPage
  // all reflect the user's actual intent at the moment they triggered the
  // action. By the time the async confirmation resolves, focus will be
  // on the iframe and getCurrentPageEl() would give the wrong answer.
  const targetPage = _resolveTargetPage();
  if (!targetPage) { showToast('No page to delete', 'error'); return; }

  openActionConfirmation({
    confirmation: "Are you sure you want to **delete the current page**? This cannot be undone.",
    continuetxt: 'Continue',
    confirmationrequirement: "Type **`DELETE`** to confirm you want to permanently delete this page.",
    actioncomplete: 'DELETE',
    donebtntxt: 'Delete Page',
    onConfirmed: () => _executeDeletePage(targetPage),
  });
}

/* ── Resolve which .page element the delete action targets ──────────
   Always uses live DOM state (isConnected check) so a stale
   S.currentContextPage never causes a ghost deletion.
──────────────────────────────────────────────────────────────────── */
function _resolveTargetPage() {
  // 1. Prefer the right-click context page — but only if it is still in the document.
  if (S.currentContextPage && S.currentContextPage.isConnected) {
    return S.currentContextPage;
  }
  // 2. Clear stale reference.
  S.currentContextPage = null;
  // 3. Fall back to the page currently in the viewport centre.
  const wrap  = document.getElementById('editorAreaWrapper');
  const pages = [...document.querySelectorAll('#editorArea .page')];
  if (!pages.length) return null;
  const mid = wrap.scrollTop + wrap.clientHeight / 2;
  let acc = 36;
  for (let i = 0; i < pages.length; i++) {
    acc += pages[i].offsetHeight + 20;
    if (mid < acc) return pages[i];
  }
  return pages[pages.length - 1];
}

/* ── Actually remove the given .page element ────────────────────────
   Receives the element snapshotted before the dialog opened.
   Re-validates it is still connected so a double-confirm or a race
   with another operation can never remove a ghost node.
──────────────────────────────────────────────────────────────────── */
function _executeDeletePage(pageEl) {
  if (!_scGate('_executeDeletePage')) return;
  // Re-check page count (user could have deleted another page in a parallel
  // flow, though that's unlikely — this is a safety net).
  const livePages = [...document.querySelectorAll('#editorArea .page')];
  if (livePages.length <= 1) { showToast('Cannot delete the only page', 'error'); return; }

  // Re-validate the snapshot is still in the document.
  if (!pageEl || !pageEl.isConnected) {
    showToast('Page no longer exists', 'error'); return;
  }

  const outer = pageEl.closest('.page-outer');
  certRevokeForPage(pageEl);
  if (outer) {
    outer.remove();
  } else {
    // Bare .page without a .page-outer wrapper (shouldn't happen, but handle it).
    pageEl.remove();
  }

  // Derive the authoritative page count from the DOM — never trust the
  // stale S.pageCount counter after an async confirmation flow.
  S.pageCount = document.querySelectorAll('#editorArea .page').length;

  // Clear context reference so it can't point at the removed node.
  if (S.currentContextPage === pageEl) S.currentContextPage = null;

  _refreshPageState();
  DOC.schedule();
  showToast('Page deleted', 'info');
}

/* Page-number FAB: hold to enter drag mode, drop anywhere inside the viewport.
   Position is remembered; dropping it outside the viewport snaps it back to its default spot. */
(function initPageIndicatorDrag() {
  const KEY = 'sc_pageind_pos', HOLD = 450, SLOP = 8;
  const setup = () => {
    const el = document.getElementById('pageIndicator');
    if (!el || el._dragInit) return; el._dragInit = true;
    let timer = 0, drag = null, sx = 0, sy = 0, suppress = false;
    const inView = r => r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight;
    const place = (x, y) => { el.style.right = 'auto'; el.style.left = x + 'px'; el.style.top = y + 'px'; };
    const clear = () => { el.style.left = el.style.top = el.style.right = ''; };
    const forget = () => { try { localStorage.removeItem(KEY); } catch (e) {} };
    const restore = () => {
      let p = null;
      try { p = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
      if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') return;
      place(p.x * window.innerWidth, p.y * window.innerHeight);
      if (!inView(el.getBoundingClientRect())) { clear(); forget(); }
    };
    const snapBack = () => {
      const cur = el.getBoundingClientRect();
      clear(); const d = el.getBoundingClientRect();          // default position
      place(cur.left, cur.top); void el.offsetWidth;          // start from where it was dropped
      el.classList.add('pi-snap'); place(d.left, d.top);
      setTimeout(() => { el.classList.remove('pi-snap'); clear(); }, 320);
      forget();
    };
    el.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      sx = e.clientX; sy = e.clientY;
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = 0;
        const r = el.getBoundingClientRect();
        drag = { dx: sx - r.left, dy: sy - r.top };
        suppress = true;
        el.classList.add('pi-drag');
        try { el.setPointerCapture(e.pointerId); } catch (err) {}
        if (navigator.vibrate) { try { navigator.vibrate(15); } catch (err) {} }
        place(r.left, r.top);
      }, HOLD);
    });
    el.addEventListener('pointermove', e => {
      if (!drag) {
        if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > SLOP) { clearTimeout(timer); timer = 0; }
        return;
      }
      e.preventDefault();
      place(e.clientX - drag.dx, e.clientY - drag.dy);
    });
    const finish = e => {
      clearTimeout(timer); timer = 0;
      if (!drag) return;
      drag = null;
      try { el.releasePointerCapture(e.pointerId); } catch (err) {}
      el.classList.remove('pi-drag');
      const r = el.getBoundingClientRect();
      if (inView(r)) {
        try { localStorage.setItem(KEY, JSON.stringify({ x: r.left / window.innerWidth, y: r.top / window.innerHeight })); } catch (err) {}
      } else snapBack();
      setTimeout(() => { suppress = false; }, 350);
    };
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
    el.addEventListener('contextmenu', e => { if (timer || drag) e.preventDefault(); });
    // a hold/drag must not also count as a tap on the "view all pages" button
    el.addEventListener('click', e => { if (suppress) { e.stopImmediatePropagation(); e.preventDefault(); suppress = false; } }, true);
    window.addEventListener('resize', () => { if (!drag && el.style.left) restore(); });
    restore();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();
})();

function updatePageIndicator() {
  const wrap = document.getElementById('editorAreaWrapper');
  if (typeof LAZY !== 'undefined' && LAZY && LAZY.enabled) {
    // O(1): pages are fixed-size, so index = scroll position / page pitch
    const first = document.querySelector('#editorArea .page');
    if (first) {
      if (!LAZY._pageH) LAZY._pageH = first.offsetHeight + 20;
      const total = S.pageCount || LAZY.pageCount();
      const mid = wrap.scrollTop + wrap.clientHeight / 2 - 36;
      const cur = Math.min(total, Math.max(1, Math.floor(mid / LAZY._pageH) + 1));
      document.getElementById('pageIndicator').textContent = `${cur}/${total}`;
      return;
    }
  }
  const pages = document.querySelectorAll('#editorArea .page');
  const mid = wrap.scrollTop + wrap.clientHeight / 2;
  let cur = 1, acc = 36;
  for (let i = 0; i < pages.length; i++) {
    acc += pages[i].offsetHeight + 20;
    if (mid < acc) { cur = i + 1; break; }  }
  document.getElementById('pageIndicator').textContent = `${cur}/${S.pageCount}`;
}

function updateWordCount() {
  if (typeof LAZY !== 'undefined' && LAZY && LAZY.enabled && !LAZY._wcNow) {
    clearTimeout(LAZY._wcT);
    LAZY._wcT = setTimeout(() => {
      const run = () => { LAZY._wcNow = true; try { updateWordCount(); } finally { LAZY._wcNow = false; } };
      (window.requestIdleCallback || ((f) => f()))(run);
    }, 350);
    return;
  }
  const t = [...document.querySelectorAll('#editorArea .page-content')].map(p => p.textContent).join(' ');
  const w = t.trim().split(/\s+/).filter(Boolean).length;
  document.getElementById('wordCount').textContent = `${w} word${w !== 1 ? 's' : ''}`;
  const pcEl = document.getElementById('pageCount');
  if (pcEl) pcEl.textContent = `${S.pageCount} page${S.pageCount !== 1 ? 's' : ''}`;
  // Update detailed if expanded
  const wcDd = document.getElementById('wcDropdown');
  if (wcDd && wcDd.classList.contains('open')) updateWordCountDetailed();
}

/* ═══════════════════════════════════════════════════════
   FIND & REPLACE
═══════════════════════════════════════════════════════ */
function openFindModal() { document.getElementById('findCount').textContent = ''; openMdl('findMdl'); }
function openFindReplaceModal() { document.getElementById('frCount').textContent = ''; openMdl('findReplaceMdl'); }

function getPagesForSearch(pagesStr) {
  return parsePnPages(pagesStr, S.pageCount);
}

function doFind() {
  lazyHydrateAll(false);
  const term = document.getElementById('findInput').value.trim();
  if (!term) return showToast('Enter a search term', 'error');
  const pagesStr = document.getElementById('findPages').value;
  const pageNums = getPagesForSearch(pagesStr);
  let total = 0;
  pageNums.forEach(n => {
    const pc = getPageContentByIndex(n);
    if (pc) {
      const text = pc.textContent;
      let idx = 0, count = 0;
      while ((idx = text.indexOf(term, idx)) !== -1) { count++; idx += term.length; }
      total += count;
    }
  });
  document.getElementById('findCount').textContent = total
    ? `Found ${total} occurrence${total !== 1 ? 's' : ''} across pages ${pageNums.join(', ')}`
    : 'Not found.';
}

function doFindReplace(doReplace) {
  lazyHydrateAll(false);
  const find = document.getElementById('frFindInput').value;
  const replace = document.getElementById('frReplaceInput').value;
  if (!find) return showToast('Enter a search term', 'error');
  const pagesStr = document.getElementById('frPages').value;
  const pageNums = getPagesForSearch(pagesStr);
  let total = 0;
  pageNums.forEach(n => {
    const pc = getPageContentByIndex(n);
    if (!pc) return;
    const text = pc.textContent;
    let idx = 0, count = 0;
    while ((idx = text.indexOf(find, idx)) !== -1) { count++; idx += find.length; }
    total += count;
    if (doReplace && count > 0) {
      pc.innerHTML = pc.innerHTML.split(esc(find)).join(esc(replace));
    }
  });
  if (doReplace) {
    document.getElementById('frCount').textContent = `Replaced ${total} occurrence${total !== 1 ? 's' : ''}.`;
    showToast(`Replaced ${total} occurrence(s)`, 'success');
  } else {
    document.getElementById('frCount').textContent = total
      ? `Found ${total} occurrence${total !== 1 ? 's' : ''} across pages ${pageNums.join(', ')}`
      : 'Not found.';
  }
}

/* ═══════════════════════════════════════════════════════
   WARP
═══════════════════════════════════════════════════════ */
function openWarpTitleModal() {
  const list = document.getElementById('warpTitleList');
  list.innerHTML = '';
  const headings = ['H1','H2','H3','H4','H5','H6'];
  let found = false;

  document.querySelectorAll('#editorArea .page-content').forEach((pc, idx) => {
    const pageNum = idx + 1;
    pc.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach(h => {
      found = true;
      const item = document.createElement('div');
      item.className = 'warp-item';
      item.innerHTML = `<span class="warp-tag">${h.tagName} · P${pageNum}</span><span>${h.textContent.slice(0,60) || '(empty)'}</span>`;
      item.onclick = () => {
        h.scrollIntoView({behavior:'smooth', block:'center'});
        closeMdl('warpTitleMdl');
      };
      list.appendChild(item);
    });
  });

  if (!found) list.innerHTML = '<div class="warp-empty">No headings found in document.</div>';
  openMdl('warpTitleMdl');
}

function openWarpPageModal() {
  const total = document.querySelectorAll('#editorArea .page').length || 1;
  const inp = document.getElementById('warpPageInput');
  inp.max = total;
  inp.value = Math.min(total, (typeof getCurrentPageNum === 'function' && getCurrentPageNum()) || 1);
  openMdl('warpPageMdl');
  setTimeout(() => { inp.focus(); inp.select(); }, 90);
}

function doWarpPage() {
  // Page ids are unique per page (only the first is "page1"), so look pages up by position.
  const pages = [...document.querySelectorAll('#editorArea .page')];
  if (!pages.length) { closeMdl('warpPageMdl'); return; }
  const n = Math.max(1, Math.min(pages.length, parseInt(document.getElementById('warpPageInput').value) || 1));
  closeMdl('warpPageMdl');
  pages[n - 1].scrollIntoView({behavior:'smooth', block:'start'});
}

/* ═══════════════════════════════════════════════════════
   ZOOM
═══════════════════════════════════════════════════════ */
function adjustZoom(d) { zoomAt(S.zoom + d); }
function resetZoom() { zoomAt(100); }
/* Zoom keeping a screen point (fx,fy, relative to the editor viewport) fixed, so you can move anywhere on the page */
function zoomAt(nz, fx, fy, noAnim) {
  const wrap = document.getElementById('editorAreaWrapper');
  const z0 = (S.zoom || 100) / 100;
  nz = Math.max(30, Math.min(200, Math.round(nz)));
  if (!wrap) { S.zoom = nz; applyZoom(); return; }
  if (fx == null) { fx = wrap.clientWidth / 2; fy = wrap.clientHeight / 2; }
  const ml0 = parseFloat(document.getElementById('editorArea').style.marginLeft) || 0;
  const cx = (wrap.scrollLeft + fx - ml0) / z0, cy = (wrap.scrollTop + fy) / z0;
  S.zoom = nz;
  const area = document.getElementById('editorArea');
  if (noAnim) area.classList.add('zooming');
  applyZoom();
  const z1 = nz / 100, ml1 = parseFloat(area.style.marginLeft) || 0;
  wrap.scrollLeft = cx * z1 + ml1 - fx;
  wrap.scrollTop = cy * z1 - fy;
  showZoomMiniMap();
}
function _zoomBox() {
  const area = document.getElementById('editorArea'), wrap = document.getElementById('editorAreaWrapper');
  if (!area || !wrap) return;
  const z = (S.zoom || 100) / 100;
  /* top-left origin + margins that match the scaled size => the whole page is reachable by scrolling */
  area.style.transformOrigin = '0 0';
  area.style.alignSelf = 'flex-start';
  wrap.style.justifyContent = 'flex-start';
  area.style.marginLeft = '0px'; area.style.marginRight = '0px'; area.style.marginBottom = '0px';
  const W = area.offsetWidth, H = area.offsetHeight;
  area.style.marginRight = ((z - 1) * W) + 'px';
  area.style.marginBottom = ((z - 1) * H) + 'px';
  area.style.marginLeft = Math.max(0, (wrap.clientWidth - W * z) / 2) + 'px';
}
function applyZoom() {
  document.getElementById('editorArea').style.transform = `scale(${S.zoom / 100})`;
  _zoomBox();
  const zStr = S.zoom + '%';
  const zd = document.getElementById('zoomDisplay');
  if (zd) zd.textContent = zStr;
  const vpZd = document.getElementById('vpZoomDisplay');
  if (vpZd) vpZd.textContent = zStr;
  syncResizeHandle();
}
window.addEventListener('resize', () => { try { if (S.zoom !== 100) _zoomBox(); } catch (e) {} });

/* Mini-map (bottom right): pages in grey, current view in blue */
let _zmmTimer = null, _zmmRaf = 0;
function toggleViewPreview(on) {
  try { localStorage.setItem('sc_view_preview', on ? '1' : '0'); } catch (e) {}
  if (!on) { const mm = document.getElementById('zoomMiniMap'); if (mm) mm.classList.remove('show'); }
}
window.addEventListener('load', () => {
  let on = true; try { on = localStorage.getItem('sc_view_preview') !== '0'; } catch (e) {}
  const c = document.getElementById('viewPreviewEnabled'); if (c) c.checked = on;
});
function showZoomMiniMap() {
  { const c = document.getElementById('viewPreviewEnabled'); if (c && !c.checked) return; }
  cancelAnimationFrame(_zmmRaf);
  _zmmRaf = requestAnimationFrame(() => {
    const area = document.getElementById('editorArea'), wrap = document.getElementById('editorAreaWrapper');
    if (!area || !wrap) return;
    let mm = document.getElementById('zoomMiniMap');
    if (!mm) { mm = document.createElement('div'); mm.id = 'zoomMiniMap'; mm.innerHTML = '<div class="zmm-box"></div>'; document.body.appendChild(mm); }
    const z = (S.zoom || 100) / 100;
    const wr = wrap.getBoundingClientRect();
    /* current page = the one most visible in the viewport */
    let best = null, bestA = -1;
    area.querySelectorAll(':scope > .page-outer').forEach(o => {
      const r = o.getBoundingClientRect();
      const ov = Math.max(0, Math.min(r.right, wr.right) - Math.max(r.left, wr.left)) * Math.max(0, Math.min(r.bottom, wr.bottom) - Math.max(r.top, wr.top));
      if (ov > bestA) { bestA = ov; best = o; }
    });
    if (!best) return;
    const pg = best.querySelector('.page') || best;
    const pr = pg.getBoundingClientRect();
    const PW = pr.width / z, PH = pr.height / z;
    if (!PW || !PH) return;
    const sc = Math.min(90 / PW, 120 / PH);
    const box = mm.firstChild;
    box.style.width = PW * sc + 'px'; box.style.height = PH * sc + 'px';
    box.innerHTML = '';
    const clone = pg.cloneNode(true);
    clone.removeAttribute('id');
    clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    clone.querySelectorAll('[contenteditable]').forEach(el => el.removeAttribute('contenteditable'));
    clone.style.cssText += ';position:absolute;left:0;top:0;margin:0;transform-origin:0 0;pointer-events:none;width:' + PW + 'px;height:' + PH + 'px;transform:scale(' + sc + ')';
    box.appendChild(clone);
    const x0 = Math.max(0, (wr.left - pr.left) / z), y0 = Math.max(0, (wr.top - pr.top) / z);
    const x1 = Math.min(PW, (wr.right - pr.left) / z), y1 = Math.min(PH, (wr.bottom - pr.top) / z);
    const vp = document.createElement('div');
    vp.className = 'zmm-vp';
    vp.style.cssText = `left:${x0 * sc}px;top:${y0 * sc}px;width:${Math.max(3, (x1 - x0) * sc)}px;height:${Math.max(3, (y1 - y0) * sc)}px`;
    box.appendChild(vp);
    mm.classList.add('show');
    clearTimeout(_zmmTimer);
    _zmmTimer = setTimeout(() => mm.classList.remove('show'), 1400);
  });
}
(function () {
  const bind = () => {
    const wrap = document.getElementById('editorAreaWrapper'), area = document.getElementById('editorArea');
    if (!wrap || wrap._pz) return; wrap._pz = true;
    wrap.addEventListener('scroll', () => { if (!wrap._pinching) showZoomMiniMap(); }, { passive: true });
    wrap.addEventListener('wheel', e => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const r = wrap.getBoundingClientRect();
      zoomAt((S.zoom || 100) * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    let pin = null;
    const d2 = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    wrap.addEventListener('touchstart', e => {
      if (e.touches.length === 2) {
        wrap._pinching = true; area.classList.add('zooming');
        pin = { d: d2(e.touches), z: S.zoom || 100 };
      }
    }, { passive: true });
    wrap.addEventListener('touchmove', e => {
      if (!pin || e.touches.length !== 2) return;
      e.preventDefault();
      const r = wrap.getBoundingClientRect(), t = e.touches;
      const mx = (t[0].clientX + t[1].clientX) / 2 - r.left, my = (t[0].clientY + t[1].clientY) / 2 - r.top;
      /* anchor = content under the previous centre; moving two fingers also pans */
      zoomAt(pin.z * d2(t) / pin.d, mx, my, true);
    }, { passive: false });
    const end = e => {
      if (e.touches.length < 2 && pin) { pin = null; wrap._pinching = false; area.classList.remove('zooming'); showZoomMiniMap(); }
    };
    wrap.addEventListener('touchend', end, { passive: true });
    wrap.addEventListener('touchcancel', end, { passive: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();

/* ═══════════════════════════════════════════════════════
   VIEWING DROPDOWN (SIDEBAR)
═══════════════════════════════════════════════════════ */
const VW = { open: false, mode: 'editing', layout: '1-single', panelOpen: false, orient: 'v' };

/* Page under a screen point (any part of the page, margins included).
   Rect-based, so the element being dragged, selection overlays or handles
   sitting on top of the cursor can't hide the page underneath. */
function scPageContentAt(x, y) {
  const pages = document.querySelectorAll('#editorArea .page');
  for (const pg of pages) {
    const r = pg.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
      const pc = pg.querySelector(':scope > .page-content');
      if (pc) return pc;
    }
  }
  return null;
}

/* Page layout: how many pages sit side by side (1 = default, 2, 3, 4) */
function setPageLayout(n, silent) {
  n = Math.max(1, Math.min(4, parseInt(n, 10) || 1));
  const area = document.getElementById('editorArea');
  const changed = VW.layout !== n;
  // FLIP: remember where each page is, re-flow, then glide pages from old to new spot
  let first = null;
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const outers = area ? [...area.querySelectorAll(':scope > .page-outer')] : [];
  if (changed && !silent && !reduce && outers.length && outers.length <= 60) {
    first = outers.map(o => o.getBoundingClientRect());
  }
  VW.layout = n;
  if (area) {
    const _h = VW.orient === 'h';
    area.classList.toggle('pl-h', _h);
    area.classList.toggle('pl-cols', n > 1 || _h);
    if (n > 1 || _h) area.style.setProperty('--pl-cols', n); else area.style.removeProperty('--pl-cols');
  }
  document.body.classList.toggle('pl-on', n > 1 || VW.orient === 'h');
  document.querySelectorAll('#vwLayoutRow .vw-mode-btn').forEach(b =>
    b.classList.toggle('active', parseInt(b.dataset.cols, 10) === n));
  const row = document.getElementById('vwLayoutRow');
  if (row) row.classList.remove('open');
  if (!silent) { try { localStorage.setItem('sc_page_layout', String(n)); } catch (e) {} }
  if (first) {
    const z = (S.zoom || 100) / 100;
    outers.forEach((o, i) => {
      const r = o.getBoundingClientRect();
      const dx = (first[i].left - r.left) / z, dy = (first[i].top - r.top) / z;
      if (!dx && !dy) return;
      try {
        o.animate([{ transform: `translate(${dx}px,${dy}px)`, opacity: .85 }, { transform: 'none', opacity: 1 }],
          { duration: 460, easing: 'cubic-bezier(.22,1,.36,1)', delay: Math.min(i, 8) * 18 });
      } catch (e) {}
    });
  }
  try { syncResizeHandle(); } catch (e) {}
  try { updatePageIndicator(); } catch (e) {}
  try { applyZoom(); } catch (e) {}
}
function setPageOrient(o, silent) {
  VW.orient = (o === 'h') ? 'h' : 'v';
  document.querySelectorAll('#vwOrientRow .vw-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.orient === VW.orient));
  if (!silent) { try { localStorage.setItem('sc_page_orient', VW.orient); } catch (e) {} }
  setPageLayout(VW.layout, silent);
}
/* Touch devices have no hover: first tap opens the picker, next tap chooses */
document.addEventListener('click', e => {
  const row = document.getElementById('vwLayoutRow');
  if (!row) return;
  const inRow = row.contains(e.target);
  if (!inRow) { row.classList.remove('open'); return; }
  /* touch: all layouts are always visible (see CSS), so one tap picks */
}, true);
window.addEventListener('load', () => {
  let n = 1;
  try { n = parseInt(localStorage.getItem('sc_page_layout'), 10) || 1; } catch (e) {}
  let o = 'v';
  try { o = localStorage.getItem('sc_page_orient') === 'h' ? 'h' : 'v'; } catch (e) {}
  if (o === 'h') { VW.orient = 'h'; setPageOrient('h', true); }
  if (n > 1) setPageLayout(n, true);
});

function toggleViewingDropdown() {
  VW.open = !VW.open;
  document.getElementById('vwDropdown').classList.toggle('open', VW.open);
  document.getElementById('vwChevron').classList.toggle('open', VW.open);
  if (VW.open) {
    renderPageManagerList();
  } else {
    // Closing just hides the panel via CSS — the thumbnail clones built by
    // renderPageManagerList() (full .page clones incl. .page-content /
    // .page-header-area / .page-footer-area) stay attached to #pgmgrList
    // otherwise, sitting outside #editorArea. All page queries are now
    // #editorArea-scoped so this can no longer corrupt exports, but the
    // clones would still be dead weight in the DOM — clear them anyway.
    const list = document.getElementById('pgmgrList');
    if (list) list.innerHTML = '';
  }
}

/* ── Editor Mode: editing / viewing ─────────────────── */
function setEditorMode(mode) {
  VW.mode = mode;
  const isViewing = mode === 'viewing';

  // Sidebar mode buttons
  const editBtn = document.getElementById('modeEditBtn');
  const viewBtn = document.getElementById('modeViewBtn');
  if (editBtn) editBtn.classList.toggle('active', !isViewing);
  if (viewBtn) viewBtn.classList.toggle('active', isViewing);

  // Panel mode buttons (FAB panel)
  const vpEdit = document.getElementById('vpEditBtn');
  const vpView = document.getElementById('vpViewBtn');
  if (vpEdit) vpEdit.classList.toggle('active', !isViewing);
  if (vpView) vpView.classList.toggle('active', isViewing);

  const toolbar = document.querySelector('.toolbar');
  const topBar = document.querySelector('.top-bar');
  const sidebar = document.getElementById('sidebar');
  const expandBtn = document.getElementById('expandBtn');
  const addPageBtn = document.querySelector('.add-page-btn');
  const importBtn = document.getElementById('importBtn');
  const exportBtn = document.querySelector('.action-btn:not(.secondary)');
  const viewingTitleBar = document.getElementById('viewingTitleBar');
  const viewingDocTitle = document.getElementById('viewingDocTitle');
  const docTitle = document.getElementById('docTitle');

  if (isViewing) {
    // Lock all pages: no editing, no selection, no right-click/hold
    document.body.classList.add('viewing-mode');
    document.querySelectorAll('#editorArea .page-content').forEach(pc => {
      pc.contentEditable = 'false';
    });
    // Sync title to viewing bar
    if (viewingDocTitle && docTitle) {
      viewingDocTitle.value = docTitle.value;
      viewingDocTitle.oninput = () => { docTitle.value = viewingDocTitle.value; };
    }
    // Hide toolbar, top-bar, sidebar, add page, import/export
    if (toolbar) { toolbar.style.transition = 'opacity .3s,max-height .35s'; toolbar.style.opacity = '0'; toolbar.style.maxHeight = toolbar.offsetHeight + 'px'; setTimeout(() => { toolbar.style.maxHeight = '0'; toolbar.style.overflow = 'hidden'; }, 0); }
    if (topBar) { topBar.style.transition = 'opacity .3s,max-height .35s'; topBar.style.opacity = '0'; topBar.style.maxHeight = topBar.offsetHeight + 'px'; setTimeout(() => { topBar.style.maxHeight = '0'; topBar.style.overflow = 'hidden'; }, 280); }
    if (sidebar) { sidebar.style.transition = 'transform .35s,width .35s,min-width .35s,padding .35s,opacity .3s'; sidebar.style.opacity = '0'; setTimeout(() => { sidebar.classList.add('collapsed'); }, 300); }
    if (expandBtn) expandBtn.style.display = 'none';
    if (addPageBtn) { addPageBtn.style.transition = 'opacity .3s'; addPageBtn.style.opacity = '0'; setTimeout(() => addPageBtn.style.display = 'none', 300); }
    // Show viewing title bar
    if (viewingTitleBar) { viewingTitleBar.classList.add('visible'); }
    // Show FAB
    const fab = document.getElementById('viewingFab');
    if (fab) { fab.style.display = 'flex'; setTimeout(() => fab.style.opacity = '1', 10); }
    showToast('Viewing mode — tap eye icon for options', 'info');
  } else {
    // Restore editing
    document.body.classList.remove('viewing-mode');
    document.querySelectorAll('#editorArea .page-content').forEach(pc => {
      pc.contentEditable = 'true';
    });
    // Sync title back
    if (viewingDocTitle && docTitle) docTitle.value = viewingDocTitle.value;
    // Restore everything
    if (topBar) { topBar.style.overflow = ''; topBar.style.maxHeight = '200px'; topBar.style.opacity = '1'; setTimeout(() => { topBar.style.maxHeight = ''; }, 360); }
    if (toolbar) { toolbar.style.maxHeight = '200px'; toolbar.style.opacity = '1'; setTimeout(() => { toolbar.style.overflow = ''; toolbar.style.maxHeight = ''; }, 360); }
    if (sidebar) { sidebar.style.opacity = '1'; sidebar.classList.remove('collapsed'); }
    if (addPageBtn) { addPageBtn.style.display = ''; setTimeout(() => addPageBtn.style.opacity = '1', 10); }
    // Hide viewing title bar
    if (viewingTitleBar) { viewingTitleBar.classList.remove('visible'); }
    // Hide FAB and panel
    const fab = document.getElementById('viewingFab');
    if (fab) { fab.style.opacity = '0'; setTimeout(() => fab.style.display = 'none', 300); }
    hideViewingPanel();
    showToast('Editing mode', 'info');
  }
}

/* ── Viewing FAB Panel ───────────────────────────────── */
function toggleViewingPanel() {
  const panel = document.getElementById('viewingPanel');
  if (!panel) return;
  VW.panelOpen = !VW.panelOpen;
  if (VW.panelOpen) {
    panel.style.display = 'flex';
    requestAnimationFrame(() => requestAnimationFrame(() => panel.classList.add('open')));
  } else {
    hideViewingPanel();
  }
}

function hideViewingPanel() {
  const panel = document.getElementById('viewingPanel');
  if (!panel) return;
  VW.panelOpen = false;
  panel.classList.remove('open');
  setTimeout(() => { if (!panel.classList.contains('open')) panel.style.display = 'none'; }, 280);
}

/* ═══════════════════════════════════════════════════════
   CLICKS
═══════════════════════════════════════════════════════ */
function onDocClick(e) {
  // While peeked (see "Continue Selection"), the popup is deliberately
  // reduced to a pull tab so the user can interact with the rest of the UI
  // — e.g. the snippet bar's own "add" button — without that outside click
  // being treated as "dismiss the popup" and silently clearing peek state.
  if (!_tpPeekMode && !e.target.closest('#textPopup') && !e.target.closest('.page-content')) hideTextPopup();
  if (!e.target.closest('#hrPopup') && e.target.tagName !== 'HR' && !e.target.closest('#hrNavMenu')) hideHrPopup();
  if (!e.target.closest('#hrInsertSheet') && !e.target.closest('#tbHrBtn')) { const _his = document.getElementById('hrInsertSheet'); if (_his) { _his.classList.remove('open','bottom-sheet'); hideMobileSheetBackdrop(); } }
  if (!e.target.closest('#imgPopup') && e.target.tagName !== 'IMG' && !e.target.closest('svg[data-shape-type]')) hideImgPopup();
  if (!e.target.closest('#bannerPopup') && !e.target.closest('.sc-banner')) hideBannerPopup();
  if (e.target.tagName !== 'IMG' && !e.target.closest('.sc-banner') && !e.target.closest('.image-resize-handle') && !e.target.closest('#imgSelectionBorder') && !e.target.closest('svg[data-shape-type]')) depickImg();
  if (!e.target.closest('#formFieldPopup') && !e.target.closest('.fw-field')) hideFieldPopup();
  if (!e.target.closest('.fw-field')) depickField();
  if (!e.target.closest('#tableCtxMenu')) hideCtxMenu();
  if (!e.target.closest('#winCtxMenu') && !e.target.closest('.wcm-submenu')) closeWinMenu();
  if (!e.target.closest('#spellSugBox') && !e.target.closest('.spell-error')) hideSpellSugBox();
  if (!e.target.closest('#wordPredBox') && !e.target.closest('.page-content')) hideWordPredBox();
  if (!e.target.closest('#fontChooserModal')) { /* font chooser stays open */ }
  if (!e.target.closest('#viewingPanel') && !e.target.closest('#viewingFab')) hideViewingPanel();
if (!e.target.closest('#grammarSugBox') && !e.target.closest('.grammar-error')) {
    hideGrammarSugBox();
  }
}

/* ═══════════════════════════════════════════════════════
   MODALS
═══════════════════════════════════════════════════════ */
function openMdl(id, opts) {
  const m = document.getElementById(id);
  if (!m) return;
  if (!(opts && opts.stack)) _closeAllOverlays(id);   // stack:true keeps the modal underneath open
  clearTimeout(m._scCloseT);
  if (window.scUndockIn) window.scUndockIn(m);
  m.classList.remove('modal-closing');
  m.classList.add('open');
  requestAnimationFrame(() => requestAnimationFrame(() => m.classList.add('modal-visible')));
  splitTab(id, 'edit');
}
function splitTab(mdlId, tab) {
  const body = document.querySelector('#' + mdlId + ' .split-modal-body');
  if (!body) return;
  body.classList.remove('tab-edit', 'tab-preview');
  body.classList.add('tab-' + tab);
  document.querySelectorAll('#' + mdlId + ' .split-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.tab === tab);
  });
}
function closeMdl(id) {
  const m = document.getElementById(id);
  if (!m || !m.classList.contains('open')) return;
  if (id === 'linkMdl') closeSpecialBtnPicker();
  if (id === 'translateMdl' && typeof _translateActive !== 'undefined' && _translateActive) {
    showTranslateBgNotice();
  }
  m.classList.add('modal-closing');
  m.classList.remove('modal-visible');
  clearTimeout(m._scCloseT);
  m._scCloseT = setTimeout(() => {
    m.classList.remove('open', 'modal-closing');
  }, 300);
}
function closeAllMdl() { document.querySelectorAll('.modal').forEach(m => closeMdl(m.id)); }

/* Close every overlay except the one about to open (pass null to close all) */
function _closeAllOverlays(exceptId) {
  document.querySelectorAll('.modal').forEach(m => { if (m.id !== exceptId) closeMdl(m.id); });
  if (exceptId !== 'fontChooserModal') closeFontChooser();
  if (exceptId !== 'scThemePanel' && window.SCTheme) SCTheme.close();
  if (window.SCToggles) SCToggles.close();
  if (exceptId !== 'hrNavMenu') closeHrNavigator();
  if (exceptId !== 'imgNavMenu') closeImgNavigator();
  if (exceptId !== 'tableNavMenu') closeTableNavigator();
  if (exceptId !== 'linkNavMenu') closeLinkNavigator();
  if (exceptId !== 'drawOverlay') closeDrawOverlay();
  if (exceptId !== 'chartOverlay') closeChartOverlay();
  if (exceptId !== 'mindmapOverlay') closeMindmapOverlay();
  if (exceptId !== 'graphMdl') closeGraphModal();
  if (exceptId !== 'qrMdl') closeQrModal();
}

function setupDZ(zoneId, inputId, onFile) {
  const z = document.getElementById(zoneId), inp = document.getElementById(inputId);
  if (!z || !inp) return;
  z.onclick = () => inp.click();
  z.ondragover = e => { e.preventDefault(); z.classList.add('dragover'); };
  z.ondragleave = () => z.classList.remove('dragover');
  z.ondrop = e => { e.preventDefault(); z.classList.remove('dragover'); const f = e.dataTransfer.files[0]; if (f) onFile(f); };
}

/* ═══════════════════════════════════════════════════════
   EXPORT OPTIONS STATE
═══════════════════════════════════════════════════════ */
const EXP = {
  pdfTech: 'scanned',    // 'scanned' | 'native' | 'structured'
  pdfQuality: 100,
  pdfPassword: '',
  pdfPwOn: false,        // password toggle (off by default)
  pdfExpiry: '',         // datetime-local string, used only when pdfExpOn
  pdfExpOn: false,       // expiration toggle (off by default)
  scdQuality: 100,
  scdPwOn: false,        // lock .scd with a generated key image (off by default)
  scdPassOn: false,      // also require a typed passphrase
  scdPass: '',
  docxQuality: 100,
  txtFmt: 'txt',         // 'txt' | 'md'
  jpgFmt: 'jpg',         // 'jpg' | 'png' | 'webp'
  jpgBundle: true,
};

function openExpOptions() {
  const main = document.getElementById('expMainPanel');
  const opts = document.getElementById('expOptionsPanel');
  if (!main || !opts) return;
  main.style.display = 'none';
  opts.style.display = 'block';
  // Ensure active tab's section is visible, others hidden
  const allTabs = opts.querySelectorAll('.exp-fmt-tab');
  let activeFmt = 'pdf';
  allTabs.forEach(t => { if (t.classList.contains('active')) activeFmt = t.dataset.fmt; });
  document.querySelectorAll('.exp-opt-section').forEach(s => {
    s.style.display = s.id === 'expOpts-' + activeFmt ? 'flex' : 'none';
  });
}

function closeExpOptions() {
  const main = document.getElementById('expMainPanel');
  const opts = document.getElementById('expOptionsPanel');
  opts.style.display = 'none';
  main.style.display = 'block';
}

function switchExpOptTab(fmt, btn) {
  document.querySelectorAll('.exp-fmt-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  document.querySelectorAll('.exp-opt-section').forEach(s => s.style.display = 'none');
  const sec = document.getElementById('expOpts-' + fmt);
  if (sec) sec.style.display = 'flex';
}

function setExpOpt(key, val, btn) {
  EXP[key] = val;
  const parent = btn.closest('.exp-opt-btns');  if (parent) parent.querySelectorAll('.exp-chip').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  // Show/hide PDF technology hints
  if (key === 'pdfTech') {
    const hint = document.getElementById('pdfNativeHint');
    if (hint) hint.style.display = val === 'native' ? 'flex' : 'none';
    const shint = document.getElementById('pdfStructuredHint');
    if (shint) shint.style.display = val === 'structured' ? 'flex' : 'none';
  }
}

function updateQualityDisplay(fmt, val) {
  EXP[fmt + 'Quality'] = parseInt(val);
  const el = document.getElementById(fmt + 'QualityVal');
  if (el) el.textContent = val + '%';
}

function updateTxtBtnLabel() {
  const btn = document.getElementById('txtExportBtn');
  if (btn) {
    const isMd = EXP.txtFmt === 'md';
    btn.innerHTML = `<span class="material-symbols-outlined">${isMd ? 'fmt_md' : 'fmt_txt'}</span>${isMd ? 'Export Markdown' : 'Export TXT'}`;
  }
}

function updateJpgBtnLabel() {
  const btn = document.getElementById('jpgExportBtn');
  if (btn) {
    const fmt = EXP.jpgFmt;
    const labels = {jpg: 'JPG Images', png: 'PNG Images', webp: 'WebP Images'};
    const icons = {jpg: 'fmt_jpg', png: 'fmt_png', webp: 'fmt_webp'};
    btn.innerHTML = `<span class="material-symbols-outlined">${icons[fmt]}</span>${labels[fmt]}`;
  }
}


/* ── Optional PDF password (standard security handler, RC4 128-bit) ───────
   Applied only when a password was typed in Export Options → PDF.
   Runs on the finished PDF bytes via pdf-lib, so it works for all three
   PDF technologies (and keeps fillable form fields intact). */
function _pwMD5(input) {
  const K = new Int32Array(64), R = [7,12,17,22,5,9,14,20,4,11,16,23,6,10,15,21];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
  const n = input.length, total = (((n + 8) >> 6) + 1) << 6;
  const buf = new Uint8Array(total); buf.set(input); buf[n] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, (n << 3) >>> 0, true); dv.setUint32(total - 4, Math.floor(n / 536870912), true);
  let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
  const M = new Int32Array(16);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) M[i] = dv.getInt32(off + i * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15; }
      else { F = C ^ (B | ~D); g = (7 * i) & 15; }
      F = (F + A + K[i] + M[g]) | 0;
      A = D; D = C; C = B;
      const r = R[((i >> 4) << 2) | (i & 3)];
      B = (B + ((F << r) | (F >>> (32 - r)))) | 0;
    }
    a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
  }
  const out = new Uint8Array(16), ov = new DataView(out.buffer);
  ov.setInt32(0, a0, true); ov.setInt32(4, b0, true); ov.setInt32(8, c0, true); ov.setInt32(12, d0, true);
  return out;
}
function _pwRC4(key, data) {
  const S = new Uint8Array(256); for (let i = 0; i < 256; i++) S[i] = i;
  for (let i = 0, j = 0; i < 256; i++) { j = (j + S[i] + key[i % key.length]) & 255; const t = S[i]; S[i] = S[j]; S[j] = t; }
  const out = new Uint8Array(data.length);
  for (let k = 0, i = 0, j = 0; k < data.length; k++) {
    i = (i + 1) & 255; j = (j + S[i]) & 255; const t = S[i]; S[i] = S[j]; S[j] = t;
    out[k] = data[k] ^ S[(S[i] + S[j]) & 255];
  }
  return out;
}
function _pwCat() {
  let n = 0; for (const a of arguments) n += a.length;
  const o = new Uint8Array(n); let p = 0; for (const a of arguments) { o.set(a, p); p += a.length; }
  return o;
}
async function encryptPdfBytes(bytes, password) {
  const PDFLib = window.PDFLib;
  if (!PDFLib) throw new Error('pdf-lib failed to load');
  const { PDFDocument, PDFName, PDFNumber, PDFHexString, PDFString, PDFArray, PDFDict, PDFRawStream, PDFRef } = PDFLib;
  const PAD = Uint8Array.from([0x28,0xBF,0x4E,0x5E,0x4E,0x75,0x8A,0x41,0x64,0x00,0x4E,0x56,0xFF,0xFA,0x01,0x08,0x2E,0x2E,0x00,0xB6,0xD0,0x68,0x3E,0x80,0x2F,0x0C,0xA9,0xFE,0x64,0x53,0x69,0x7A]);
  const padPw = pw => { const b = new TextEncoder().encode(pw).slice(0, 32); const o = new Uint8Array(32); o.set(b); o.set(PAD.slice(0, 32 - b.length), b.length); return o; };
  const hex = u => Array.from(u, x => x.toString(16).padStart(2, '0')).join('');
  const rnd = n => crypto.getRandomValues(new Uint8Array(n));

  const userPad = padPw(password);
  const ownerPad = padPw(password + '\u0000owner'); // owner key kept distinct from user password
  const id = rnd(16);

  // /O
  let h = _pwMD5(ownerPad); for (let i = 0; i < 50; i++) h = _pwMD5(h);
  const okey = h.slice(0, 16);
  let O = _pwRC4(okey, userPad);
  for (let i = 1; i <= 19; i++) O = _pwRC4(okey.map(b => b ^ i), O);

  // file key
  const P = -4;
  const pb = new Uint8Array(4); new DataView(pb.buffer).setInt32(0, P, true);
  let k = _pwMD5(_pwCat(userPad, O, pb, id));
  for (let i = 0; i < 50; i++) k = _pwMD5(k.slice(0, 16));
  const fileKey = k.slice(0, 16);

  // /U
  let U = _pwRC4(fileKey, _pwMD5(_pwCat(PAD, id)));
  for (let i = 1; i <= 19; i++) U = _pwRC4(fileKey.map(b => b ^ i), U);
  U = _pwCat(U, rnd(16));

  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context;
  const objKey = (num, gen) => _pwMD5(_pwCat(fileKey, Uint8Array.from([num & 255, (num >> 8) & 255, (num >> 16) & 255, gen & 255, (gen >> 8) & 255]))).slice(0, 16);

  const encVal = (v, key) => {
    if (v instanceof PDFString || v instanceof PDFHexString) return PDFHexString.of(hex(_pwRC4(key, v.asBytes())));
    if (v instanceof PDFArray) { for (let i = 0; i < v.size(); i++) { const n = encVal(v.get(i), key); if (n !== v.get(i)) v.set(i, n); } return v; }
    if (v instanceof PDFDict) { encDict(v, key); return v; }
    return v;
  };
  const encDict = (d, key) => { for (const [name, val] of Array.from(d.entries())) { const n = encVal(val, key); if (n !== val) d.set(name, n); } };

  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    const key = objKey(ref.objectNumber, ref.generationNumber);
    if (obj instanceof PDFRawStream) {
      const type = obj.dict.get(PDFName.of('Type'));
      if (type && type.toString() === '/XRef') continue;
      encDict(obj.dict, key);
      obj.contents = _pwRC4(key, obj.contents);
    } else if (obj instanceof PDFDict) {
      encDict(obj, key);
    } else if (obj instanceof PDFArray) {
      encVal(obj, key);
    }
  }

  const enc = ctx.obj({ Filter: 'Standard', V: 2, R: 3, Length: 128, P: P, O: PDFHexString.of(hex(O)), U: PDFHexString.of(hex(U)) });
  ctx.trailerInfo.Encrypt = ctx.register(enc);
  ctx.trailerInfo.ID = ctx.obj([PDFHexString.of(hex(id)), PDFHexString.of(hex(id))]);
  return await doc.save({ useObjectStreams: false });
}
/* ── Optional PDF expiration (OpenAction JavaScript) ─────────────────────
   Embeds a script that runs on open: if now > expiry it alerts "expired"
   and closes the document. Runs before encryption so it is encrypted too. */
async function applyPdfExpiry(bytes, expMs) {
  const PDFLib = window.PDFLib;
  if (!PDFLib) throw new Error('pdf-lib failed to load');
  const { PDFDocument, PDFName, PDFString, PDFArray, PDFDict } = PDFLib;
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context;
  const N = (x) => PDFName.of(x);

  /* 1) Put ALL page content + annotations on one layer (OCG). When expired,
        the script switches the layer off, so nothing is visible after "OK". */
  const ocg = ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of('Content') }));
  const ocProps = doc.catalog.lookupMaybe(N('OCProperties'), PDFDict);
  if (ocProps) {
    let arr = ocProps.lookupMaybe(N('OCGs'), PDFArray);
    if (!arr) { arr = ctx.obj([]); ocProps.set(N('OCGs'), arr); }
    arr.push(ocg);
    let d = ocProps.lookupMaybe(N('D'), PDFDict);
    if (!d) { d = ctx.obj({}); ocProps.set(N('D'), d); }
    let lk = d.lookupMaybe(N('Locked'), PDFArray);
    if (!lk) { lk = ctx.obj([]); d.set(N('Locked'), lk); }
    lk.push(ocg);
  } else {
    doc.catalog.set(N('OCProperties'), ctx.obj({
      OCGs: [ocg],
      D: { Order: [ocg], Locked: [ocg], ON: [ocg] }
    }));
  }
  const snapJs = "if(new Date().getTime()>" + Math.floor(expMs) + "){try{if(this.pageNum!==0){this.pageNum=0;}}catch(e){}}";
  /* Visible notice on every page (works in every viewer) */
  let stampFont = null;
  try {
    stampFont = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
    const stamp = 'Valid until ' + new Date(expMs).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    for (const pg of doc.getPages()) {
      pg.drawText(stamp, { x: 12, y: 8, size: 8, font: stampFont, color: PDFLib.rgb(0.45, 0.45, 0.45) });
    }
  } catch (e) { console.warn('[expiry stamp]', e); }
  /* "Expired" banner layer: hidden by default, switched ON by the open script
     only when expired, so it never shows before the expiry date. */
  const ocgBan = ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of('Expired') }));
  {
    const ocp = doc.catalog.lookupMaybe(N('OCProperties'), PDFDict);
    const oa = ocp.lookupMaybe(N('OCGs'), PDFArray); if (oa) oa.push(ocgBan);
    const dd = ocp.lookupMaybe(N('D'), PDFDict);
    for (const k of ['Order', 'Locked', 'OFF']) {
      let ar = dd.lookupMaybe(N(k), PDFArray);
      if (!ar && k === 'OFF') { ar = ctx.obj([]); dd.set(N('OFF'), ar); }
      if (ar) ar.push(ocgBan);
    }
  }
  let firstPage = true;
  const open = ctx.register(ctx.stream('/OC /ocExp BDC\n'));
  const close = ctx.register(ctx.stream('\nEMC\n'));
  for (const page of doc.getPages()) {
    const node = page.node;
    let res = node.Resources();
    if (!res) { res = ctx.obj({}); node.set(N('Resources'), res); }
    let props = res.lookupMaybe(N('Properties'), PDFDict);
    if (!props) { props = ctx.obj({}); res.set(N('Properties'), props); }
    props.set(N('ocExp'), ocg);
    const c = node.get(N('Contents'));
    let items = [];
    const cv = c && ctx.lookup(c);
    if (cv instanceof PDFArray) items = cv.asArray();
    else if (c) items = [c];
    const parts = [open, ...items, close];
    if (firstPage && stampFont) {
      firstPage = false;
      const { width: bw, height: bh } = page.getSize();
      const fs = Math.max(10, Math.min(22, bw / 16));
      parts.push(ctx.register(ctx.stream(
        '/OC /ocBan BDC q 1 1 1 rg 0 0 ' + bw + ' ' + bh + ' re f 0.75 0.1 0.1 rg BT /FBan ' + fs +
        ' Tf ' + (bw * 0.06) + ' ' + (bh / 2) + ' Td (This document has expired) Tj ET Q EMC\n')));
      let bres = node.Resources();
      let bprops = bres.lookupMaybe(N('Properties'), PDFDict);
      bprops.set(N('ocBan'), ocgBan);
      let bf = bres.lookupMaybe(N('Font'), PDFDict);
      if (!bf) { bf = ctx.obj({}); bres.set(N('Font'), bf); }
      bf.set(N('FBan'), stampFont.ref);
    }
    node.set(N('Contents'), ctx.obj(parts));
    const annots = node.lookupMaybe(N('Annots'), PDFArray);
    if (annots) {
      for (let i = 0; i < annots.size(); i++) {
        const an = annots.lookupMaybe(i, PDFDict);
        if (an) an.set(N('OC'), ocg);
      }
    }
    /* Fallback for viewers that ignore layers/closeDoc (e.g. Firefox pdf.js):
       page-open action that snaps back to page 1 once expired. Fires on every
       page visit, so the reader keeps getting teleported to page 1. */
    const pageAct = ctx.register(ctx.obj({ Type: 'Action', S: 'JavaScript', JS: PDFString.of(snapJs) }));
    let aa = node.lookupMaybe(N('AA'), PDFDict);
    if (!aa) { aa = ctx.obj({}); node.set(N('AA'), aa); }
    const prevO = aa.get(N('O'));
    if (prevO) ctx.lookup(pageAct).set(N('Next'), prevO);
    aa.set(N('O'), pageAct);
  }

  /* 2) Open script: if expired -> hide layer first, remove pages, alert, close. */
  const when = new Date(expMs).toString().replace(/[\\'"\r\n]/g, ' ');
  const js =
    "var __x=" + Math.floor(expMs) + ";" +
    "if(new Date().getTime()>__x){" +
      "try{this.pageNum=0;}catch(e){}" +
      "try{var __o=this.getOCGs();if(__o){for(var __i=0;__i<__o.length;__i++){__o[__i].state=(__o[__i].name==='Expired');}}}catch(e){}" +
      "try{this.zoomType=zoomtype.fitP;}catch(e){}" +
      "try{app.alert({cType:0,nIcon:0,cTitle:'Document expired',cMsg:'This PDF expired on " + when + " and can no longer be viewed.'});}catch(e){}" +
      "try{var __n=this.numPages;if(__n>1){this.deletePages({nStart:1,nEnd:__n-1});}}catch(e){}" +
      "try{this.closeDoc(true);}catch(e){}" +
    "}";
  const action = { Type: 'Action', S: 'JavaScript', JS: PDFString.of(js) };
  const cat = doc.catalog;
  const prev = cat.get(N('OpenAction'));
  if (prev) action.Next = prev;
  cat.set(N('OpenAction'), ctx.register(ctx.obj(action)));
  return await doc.save({ useObjectStreams: false });
}
async function _pdfApplyPassword() {
  const pw = window._pdfPwd;
  const expMs = window._pdfExpMs;
  if ((!pw && !expMs) || !S.pdfBlob) return;
  try {
    let raw = new Uint8Array(await S.pdfBlob.arrayBuffer());
    if (expMs) {
      document.getElementById('pdfStatus').textContent = 'Setting expiration\u2026';
      await delay(20);
      try { raw = await applyPdfExpiry(raw, expMs); }
      catch (e) { console.error(e); showToast('Expiration failed — PDF exported without an expiration date', 'error'); }
    }
    if (pw) {
      document.getElementById('pdfStatus').textContent = 'Encrypting with password\u2026';
      await delay(20);
      try { raw = await encryptPdfBytes(raw, pw); }
      catch (e) { console.error(e); showToast('Password protection failed — PDF exported without a password', 'error'); }
    }
    S.pdfBlob = new Blob([raw], { type: 'application/pdf' });
  } catch (e) {
    console.error(e);
    showToast('PDF post-processing failed', 'error');
  }
}

async function doExportWithOpts(fmt) {
  refreshSpecialBtns();
  if (fmt === 'pdf') {
    /* validate first so the dialog stays open if a toggled option is incomplete */
    window._pdfPwd = EXP.pdfPwOn ? (EXP.pdfPassword || '') : '';
    window._pdfExpMs = 0;
    if (EXP.pdfPwOn && !window._pdfPwd) { window._pdfPwd = ''; showToast('Enter a password or turn Password off', 'error'); return; }
    if (EXP.pdfExpOn) {
      const t = EXP.pdfExpiry ? new Date(EXP.pdfExpiry).getTime() : NaN;
      if (isNaN(t)) { window._pdfPwd = ''; showToast('Choose an expiration date or turn Expiration Date off', 'error'); return; }
      if (t <= Date.now()) { window._pdfPwd = ''; showToast('Expiration must be in the future', 'error'); return; }
      window._pdfExpMs = t;
    }
  }
  if (fmt === 'scd' && EXP.scdPwOn && EXP.scdPassOn && !EXP.scdPass) { showToast('Enter a passphrase or turn it off', 'error'); return; }
  closeMdl('exportMdl');
  await scEnlargePrep();
  if (fmt === 'pdf') {
    try {
      if (EXP.pdfTech === 'native') {
        await exportPDFNative();
      } else if (EXP.pdfTech === 'structured') {
        await exportPDFStructured();
      } else {
        await exportPDF();
      }
    } finally { window._pdfPwd = ''; window._pdfExpMs = 0; }
  } else if (fmt === 'scd') {
    exportSCDWithOpts();
  } else if (fmt === 'docx') {
    await exportDOCX();
  } else if (fmt === 'txt') {
    exportTXTWithOpts();
  } else if (fmt === 'jpg') {
    await exportImgWithOpts();
  }
}


// Add real PDF hyperlink annotations for Aura/Oryn banner action zones.
// These annotations sit over the exact exported image/title/description area.
function addBannerActionLinks(pdfDoc, pageEl, pageRect, sx, sy) {
  pageEl.querySelectorAll('.sc-banner-img-wrap,.sc-banner-title,.sc-banner-desc').forEach(part => {
    const action = part.dataset.bannerAction || 'none';
    if (action !== 'link' && action !== 'copy') return;
    let href = '';
    if (action === 'link') {
      const raw = part.dataset.bannerUrl || '';
      href = raw ? _bannerActionUrl(raw, part.dataset.bannerRedir !== 'false') : '';
    } else {
      href = _bannerCopyUrl(_bannerActionText(part));
    }
    if (!href) return;
    try {
      [...part.getClientRects()].forEach(r => {
        if (r.width < 1 || r.height < 1) return;
        const relX = r.left - pageRect.left, relY = r.top - pageRect.top;
        if (relX < -2 || relY < -2 || relX > pageRect.width + 2 || relY > pageRect.height + 2) return;
        pdfDoc.link(relX * sx, relY * sy, r.width * sx, r.height * sy, { url: href });
      });
    } catch(e) {}
  });
}

// Add real clickable PDF links for buttons configured specifically as URL
// links. Interactive form controls are added later by
// buildRealPdfFormFields() using the bundled pdf-lib AcroForm implementation.
function addFormFieldLinksToPDF(pdfDoc, pageEl, pageRect, sx, sy) {
  pageEl.querySelectorAll('.fw-field').forEach(el => {
    let cfg;
    try { cfg = JSON.parse(decodeURIComponent(el.dataset.fw || '%7B%7D')); } catch (e) { return; }
    if (!cfg) return;
    const isLinkable = ['actionButton','button','submitButton','resetButton','printButton'].includes(cfg.type) && cfg.action === 'url';
    if (!isLinkable) return;
    const url = (cfg.actionValue || '').trim();
    if (!url) return;
    try {
      const r = el.getBoundingClientRect();
      if (!r || r.width < 1 || r.height < 1) return;
      const relX = r.left - pageRect.left, relY = r.top - pageRect.top;
      if (relX < -2 || relY < -2 || relX > pageRect.width + 2 || relY > pageRect.height + 2) return;
      pdfDoc.link(relX * sx, relY * sy, r.width * sx, r.height * sy, { url });
    } catch (e) {}
  });
}

// ── Real, fillable PDF form fields (AcroForm) via pdf-lib ────────────────
// jsPDF renders the visual PDF (image + text layers) as before. Once that's
// done, pdf-lib — a library whose AcroForm API is documented and verified
// against the exact bundled version (1.17.1) — re-opens those same bytes
// and adds genuine AcroForm widgets on top, at the same spot each field
// chip sat. AcroForm is the PDF spec's own interactive-form mechanism, so
// these are real clickable/typeable fields in Chrome, Firefox, Preview,
// Acrobat, etc. — not a custom viewer-side trick.
// Types with no AcroForm equivalent (signature capture, digital signature,
// file/image upload, and true button actions) are intentionally skipped —
// PDF has no interactive widget for those that any of these viewers
// support, so faking one would just be another broken promise.
const PDF_ACROFORM_SKIP_TYPES = ['image'];
// Scanned PDFs are intentionally flattened: only genuine chooser/select
// controls remain interactive. Everything else is captured exactly as it
// looks in the editor and becomes part of the page image.
const SCANNED_PDF_INTERACTIVE_TYPES = new Set([
  'checkbox', 'radio', 'dropdown', 'combobox', 'listbox', 'multiselect'
]);

function _pdfHexRgb(PDFLib, hex, fallback) {
  const { rgb } = PDFLib;
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function _pdfSetWidgetAction(PDFLib, pdfDoc, widget, actionDict) {
  try {
    const { PDFName } = PDFLib;
    widget.dict.set(PDFName.of('A'), actionDict);
    return true;
  } catch (e) { return false; }
}

function _pdfAddKeystrokeValidation(PDFLib, pdfDoc, field, cfg) {
  // Acrobat-style keystroke validation prevents disallowed characters while
  // typing or pasting into exported AcroForm text fields. Empty input is
  // allowed so minimum-length rules can still be completed normally.
  const allowed = [];
  if (['number','currency','percentage'].includes(cfg.type)) allowed.push('0-9.\\-');
  if (cfg.allowNumbers) allowed.push('0-9');
  if (cfg.allowUpper) allowed.push('A-Z');
  if (cfg.allowLower) allowed.push('a-z');
  if (cfg.allowSpecial) allowed.push("!@#$%^&*()_+=[\\]{}|;:'\",.<>/?~`-");
  if (!allowed.length) return false;
  const { PDFName, PDFString } = PDFLib;
  const cls = allowed.join('');
  const js = `var c=event.change||""; event.rc=/^[${cls}]*$/.test(c);`;
  try {
    const action = pdfDoc.context.obj({S:PDFName.of('JavaScript'),JS:PDFString.of(js)});
    const aa = pdfDoc.context.obj({K:action});
    field.acroField.dict.set(PDFName.of('AA'), aa);
    return true;
  } catch (e) { return false; }
}

function _pdfMakeAction(PDFLib, pdfDoc, cfg) {
  const { PDFName, PDFString, PDFNumber } = PDFLib;
  const action = String(cfg.action || '').toLowerCase();
  const value = String(cfg.actionValue || '').trim();
  if (action === 'page') {
    const pageNum = Math.max(1, parseInt(cfg.actionPage, 10) || 1);
    const js = 'try { this.pageNum = ' + (pageNum - 1) + '; } catch(e) {}';
    return pdfDoc.context.obj({ S: PDFName.of('JavaScript'), JS: PDFString.of(js) });
  }
  if (action === 'url' && value) {
    return pdfDoc.context.obj({ S: PDFName.of('URI'), URI: PDFString.of(value) });
  }
  if (action === 'reset') {
    return pdfDoc.context.obj({ S: PDFName.of('ResetForm'), Flags: PDFNumber.of(0) });
  }
  if (action === 'print') {
    const js = 'this.print({bUI:true,bSilent:false,bShrinkToFit:true});';
    return pdfDoc.context.obj({ S: PDFName.of('JavaScript'), JS: PDFString.of(js) });
  }
  if (action === 'js' && value) {
    return pdfDoc.context.obj({ S: PDFName.of('JavaScript'), JS: PDFString.of(value) });
  }
  return null;
}

function _pdfAddSignatureField(PDFLib, pdfDoc, form, page, name, xPt, yPt, wPt, hPt, cfg) {
  try {
    const { PDFName, PDFString, PDFArray } = PDFLib;
    const ctx = pdfDoc.context;
    const fieldDict = ctx.obj({ FT: PDFName.of('Sig'), T: PDFString.of(name), Kids: PDFArray.withContext(ctx) });
    const fieldRef = ctx.register(fieldDict);
    const widgetDict = ctx.obj({
      Type: PDFName.of('Annot'), Subtype: PDFName.of('Widget'),
      Rect: ctx.obj([xPt, yPt, xPt + wPt, yPt + hPt]),
      Parent: fieldRef, FT: PDFName.of('Sig'),
      F: 4, T: PDFString.of(name),
      TU: PDFString.of(cfg.tooltip || 'Digital signature field')
    });
    const widgetRef = ctx.register(widgetDict);
    fieldDict.get(PDFName.of('Kids')).push(widgetRef);
    form.acroForm.addField(fieldRef);
    page.node.addAnnot(widgetRef);
    return true;
  } catch (e) { console.warn('Signature field export failed', e); return false; }
}

function collectFillableFields(pageIndex, pageEl, pageRect, sx, sy, allowedTypes = null) {
  pageEl.querySelectorAll('.fw-field').forEach(el => {
    let cfg;
    try { cfg = JSON.parse(decodeURIComponent(el.dataset.fw || '%7B%7D')); } catch (e) { return; }
    if (!cfg || PDF_ACROFORM_SKIP_TYPES.includes(cfg.type)) return;
    if (allowedTypes && !allowedTypes.has(cfg.type)) return;

    // Checkbox/radio fields are special: the option text is part of the
    // scanned page image, while the little controls are overlaid later as
    // real AcroForm widgets. Capture each input's exact rectangle so the
    // widget sits precisely over the control that was visible in the editor.
    if (cfg.type === 'checkbox' || cfg.type === 'radio') {
      const inputs = [...el.querySelectorAll('.fw-choice-input')];
      const choiceRects = inputs.map(input => {
        const r = input.getBoundingClientRect();
        if (!r || r.width < 2 || r.height < 2) return null;
        const x = r.left - pageRect.left, y = r.top - pageRect.top;
        if (x < -2 || y < -2 || x > pageRect.width + 2 || y > pageRect.height + 2) return null;
        return { xMM:x*sx, yMM:y*sy, wMM:r.width*sx, hMM:r.height*sy };
      }).filter(Boolean);
      if (!choiceRects.length) return;
      const cr = el.getBoundingClientRect();
      window._pdfFormFieldQueue.push({
        pageIndex, cfg,
        xMM:(cr.left-pageRect.left)*sx, yMM:(cr.top-pageRect.top)*sy,
        wMM:cr.width*sx, hMM:cr.height*sy,
        choiceRects
      });
      return;
    }

    const ctrlEl = el.querySelector('.fw-ctrl') || el;
    let r;
    try { r = ctrlEl.getBoundingClientRect(); } catch (e) { return; }
    if (!r || r.width < 2 || r.height < 2) return;
    const relX = r.left - pageRect.left, relY = r.top - pageRect.top;
    if (relX < -2 || relY < -2 || relX > pageRect.width + 2 || relY > pageRect.height + 2) return;
    window._pdfFormFieldQueue.push({ pageIndex, cfg, xMM: relX * sx, yMM: relY * sy, wMM: r.width * sx, hMM: r.height * sy });
  });
}

function prepFieldsForAcroFormCapture(root, allowedTypes = null) {
  const restore = [];
  const scope = root || document;
  const sel = root ? '.fw-field' : '#editorArea .fw-field';
  scope.querySelectorAll(sel).forEach(el => {
    let cfg;
    try { cfg = JSON.parse(decodeURIComponent(el.dataset.fw || '%7B%7D')); } catch (e) { return; }
    if (!cfg || PDF_ACROFORM_SKIP_TYPES.includes(cfg.type)) return;
    if (allowedTypes && !allowedTypes.has(cfg.type)) return;
    const ctrlEl = el.querySelector('.fw-ctrl');
    if (!ctrlEl) return;

    if (cfg.type === 'checkbox' || cfg.type === 'radio') {
      // IMPORTANT: keep the option names in the rasterized page. Only hide
      // the native HTML inputs and remove the decorative field box. The PDF
      // widgets are added later at the exact input rectangles.
      const state = {
        el: ctrlEl,
        style: ctrlEl.getAttribute('style'),
        inputStates: [...ctrlEl.querySelectorAll('.fw-choice-input')].map(i => ({
          el:i, visibility:i.style.visibility, opacity:i.style.opacity
        }))
      };
      restore.push({type:'choices', ...state});
      ctrlEl.style.border = '0';
      ctrlEl.style.background = 'transparent';
      ctrlEl.style.boxShadow = 'none';
      ctrlEl.style.outline = 'none';
      ctrlEl.querySelectorAll('.fw-choice-input').forEach(i => {
        i.style.visibility = 'hidden';
        i.style.opacity = '0';
      });
      return;
    }

    // Other interactive controls are replaced by their native PDF widgets,
    // so their HTML preview is intentionally removed from the raster image.
    restore.push({ type:'html', el:ctrlEl, html:ctrlEl.innerHTML });
    ctrlEl.innerHTML = '';
  });
  return restore;
}

function restoreFieldsAfterAcroFormCapture(restoreList) {
  (restoreList || []).forEach(item => {
    if (!item || !item.el) return;
    if (item.type === 'html') item.el.innerHTML = item.html;
    else if (item.type === 'choices') {
      if (item.style == null) item.el.removeAttribute('style');
      else item.el.setAttribute('style', item.style);
      (item.inputStates || []).forEach(st => {
        if (!st.el) return;
        st.el.style.visibility = st.visibility;
        st.el.style.opacity = st.opacity;
      });
    }
  });
}
function _pdfEscapeJsString(s) {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\"/g, '\\"');
}
function _pdfMakeWidgetBorderless(PDFLib, widget) {
  /* pdf-lib's borderWidth:0 normally removes the widget border, but a number
     of PDF viewers reconstruct a default annotation border when the /BS
     entry is absent. Explicitly write a zero-width border so an underline
     field cannot turn into a rectangular box in the exported native PDF. */
  try {
    const { PDFName } = PDFLib;
    const ctx = widget.doc || null;
    const dict = widget.dict;
    if (!dict) return;
    const c = dict.context || (widget.acroField && widget.acroField.dict && widget.acroField.dict.context);
    if (c) dict.set(PDFName.of('BS'), c.obj({ W: 0 }));
    else dict.set(PDFName.of('BS'), dict.context?.obj ? dict.context.obj({ W: 0 }) : dict.get(PDFName.of('BS')));
    /* Remove every widget-side visual border. addToPage() can leave a cached
       /AP appearance, so changing only /BS is not enough in some viewers.
       The editor's underline is already part of the native PDF page; the
       AcroForm widget itself must therefore be visually transparent. */
    try { dict.delete(PDFName.of('AP')); } catch(e) {}
    try { dict.delete(PDFName.of('Border')); } catch(e) {}
    const mk = dict.get(PDFName.of('MK'));
    if (mk && mk.set && c) {
      try { mk.set(PDFName.of('BC'), c.obj([])); } catch(e) {}
      try { mk.set(PDFName.of('BG'), c.obj([])); } catch(e) {}
    }
  } catch(e) {}
}

function _pdfBorderlessLastWidget(PDFLib, field) {
  try {
    const widgets = field && field.acroField && field.acroField.getWidgets ? field.acroField.getWidgets() : [];
    const w = widgets && widgets[widgets.length - 1];
    if (w) _pdfMakeWidgetBorderless(PDFLib, w);
  } catch(e) {}
}

async function buildRealPdfFormFields(rawArrayBuffer, queue) {
  const PDFLib = window.PDFLib;
  if (!PDFLib) { showToast('pdf-lib failed to load — form fields could not be embedded', 'error'); return rawArrayBuffer; }
  const { PDFDocument, StandardFonts, rgb, PDFName, PDFString } = PDFLib;
  const pdfLibDoc = await PDFDocument.load(rawArrayBuffer);
  const form = pdfLibDoc.getForm();
  const font = await pdfLibDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfLibDoc.getPages();
  const MM_TO_PT = 72 / 25.4;
  let n = 0;
  const appearanceFor = (style, cfg) => {
    const border = _pdfHexRgb(PDFLib, cfg.borderColor, rgb(0.6,0.6,0.6));
    const bg = _pdfHexRgb(PDFLib, cfg.boxBg, rgb(1,1,1));
    const text = _pdfHexRgb(PDFLib, cfg.textColor, rgb(0.38,0.49,0.55));
    if (style === 'underline' || style === 'none') return { borderWidth: 0, backgroundColor: style === 'none' ? rgb(1,1,1) : undefined, textColor: text };
    return { borderWidth: 1, borderColor: border, backgroundColor: bg, textColor: text };
  };
  const orderedQueue = [...queue].sort((a,b) => {
    const pa = parseInt(a.cfg.tabIndex,10), pb = parseInt(b.cfg.tabIndex,10);
    if (isNaN(pa) && isNaN(pb)) return 0; if (isNaN(pa)) return 1; if (isNaN(pb)) return -1; return pa-pb;
  });
  // Keep editor field names available for collision-safe AcroForm export.
  const pdfNameMap = {};
  let pdfNameCounter = 0;
  const pdfItemsWithNames = [];
  orderedQueue.forEach(item => {
    const cfg = item.cfg || {};
    const logical = String(cfg.name || cfg.label || cfg.type || 'field').trim();
    const safeName = logical.replace(/[^\w]/g, '_').slice(0, 24) || 'field';
    const pdfName = 'fw_' + (pdfNameCounter++) + '_' + safeName;
    pdfItemsWithNames.push({item, pdfName});
    if (cfg.name) pdfNameMap[String(cfg.name).trim()] = pdfName;
    if (cfg.label && pdfNameMap[String(cfg.label).trim()] === undefined) pdfNameMap[String(cfg.label).trim()] = pdfName;
  });
  const sourceFields = [];

  for (const namedItem of pdfItemsWithNames) {
    const item = namedItem.item;
    const page = pages[item.pageIndex];
    if (!page) continue;
    const cfg = item.cfg;
    const pageHpt = page.getHeight();
    const xPt = item.xMM * MM_TO_PT;
    const wPt = Math.max(item.wMM * MM_TO_PT, 8);
    const hPt = Math.max(item.hMM * MM_TO_PT, 8);
    const yPt = pageHpt - (item.yMM * MM_TO_PT) - hPt;
    const name = namedItem.pdfName;
    const appearance = appearanceFor(cfg.style, cfg);

    try {
      if (cfg.style === 'underline') {
        page.drawLine({ start: { x: xPt, y: yPt }, end: { x: xPt + wPt, y: yPt }, thickness: 1, color: _pdfHexRgb(PDFLib, cfg.borderColor, rgb(0.35,0.35,0.35)) });
      }

      switch (cfg.type) {
        case 'signature':
        case 'digitalSignature':
          _pdfAddSignatureField(PDFLib, pdfLibDoc, form, page, name, xPt, yPt, wPt, hPt, cfg);
          break;

        case 'fileAttachment': {
          // PDF's file-selection flag is a real AcroForm text field feature.
          // PDF viewers that support it expose a native file picker and store
          // the selected file with the field value.
          const ff = form.createTextField(name);
          try { ff.enableFileSelection(); } catch (e) {}
          if (cfg.required) ff.enableRequired();
          if (cfg.readonly) ff.enableReadOnly();
          ff.addToPage(page, { x: xPt, y: yPt, width: wPt, height: hPt, font, ...appearance });
          if (cfg.style === 'underline' || cfg.style === 'none') _pdfBorderlessLastWidget(PDFLib, ff);
          break;
        }

        case 'actionButton':
        case 'button':
        case 'submitButton':
        case 'resetButton':
        case 'printButton': {
          const btn = form.createButton(name);
          const label = String(cfg.label || 'Action Button');
          btn.addToPage(label, page, { x: xPt, y: yPt, width: wPt, height: hPt, font, ...appearance });
          if (cfg.style === 'underline' || cfg.style === 'none') _pdfBorderlessLastWidget(PDFLib, btn);
          const widgets = btn.acroField && btn.acroField.getWidgets ? btn.acroField.getWidgets() : [];
          const widget = widgets[widgets.length - 1];
          const action = _pdfMakeAction(PDFLib, pdfLibDoc, cfg);
          if (widget && action) _pdfSetWidgetAction(PDFLib, pdfLibDoc, widget, action);
          break;
        }

        case 'checkbox': {
          const opts = (cfg.options && cfg.options.length) ? cfg.options : ['Option 1'];
          const selected = String(cfg.defaultValue || '').split(/\s*[,|]\s*/).map(v=>v.trim()).filter(Boolean);
          const rects = Array.isArray(item.choiceRects) ? item.choiceRects : [];
          const rowH = Math.max(16, Math.min(24, hPt / Math.max(opts.length,1)));
          const box = Math.min(13, rowH - 3);
          opts.forEach((opt, i) => {
            const optName = name + '_' + (i + 1);
            const cb = form.createCheckBox(optName);
            const rr = rects[i];
            const xx = rr ? rr.xMM * MM_TO_PT : xPt;
            const yyTop = rr ? rr.yMM * MM_TO_PT : (item.yMM + (i * rowH / (72/25.4)));
            const ww = rr ? Math.max(8, rr.wMM * MM_TO_PT) : box;
            const hh = rr ? Math.max(8, rr.hMM * MM_TO_PT) : box;
            const yy = rr ? pageHpt - yyTop - hh : yPt + hPt - (i + 1) * rowH + (rowH - box) / 2;
            cb.addToPage(page, { x: xx, y: yy, width: ww, height: hh });
            if (selected.includes(String(opt))) cb.check();
            if (cfg.readonly) cb.enableReadOnly();
          });
          break;
        }
        case 'radio': {
          const rg = form.createRadioGroup(name);
          const opts = (cfg.options && cfg.options.length) ? cfg.options : ['Option 1'];
          const rects = Array.isArray(item.choiceRects) ? item.choiceRects : [];
          const rowH = Math.max(16, Math.min(24, hPt / Math.max(opts.length,1)));
          opts.forEach((opt, i) => {
            const rr = rects[i];
            const xx = rr ? rr.xMM * MM_TO_PT : xPt;
            const yyTop = rr ? rr.yMM * MM_TO_PT : (item.yMM + (i * rowH / (72/25.4)));
            const ww = rr ? Math.max(8, rr.wMM * MM_TO_PT) : Math.min(14, rowH - 2);
            const hh = rr ? Math.max(8, rr.hMM * MM_TO_PT) : Math.min(14, rowH - 2);
            const yy = rr ? pageHpt - yyTop - hh : yPt + hPt - (i + 1) * rowH + 1;
            rg.addOptionToPage(opt || ('Option ' + (i + 1)), page, { x: xx, y: yy, width: ww, height: hh });
          });
          if (cfg.defaultValue) { try { rg.select(cfg.defaultValue); } catch (e) {} }
          if (cfg.required) rg.enableRequired();
          if (cfg.readonly) rg.enableReadOnly();
          sourceFields.push({ field: rg, cfg, pdfName: name });
          break;
        }
        case 'dropdown': case 'combobox': {
          const dd = form.createDropdown(name);
          dd.setOptions((cfg.options && cfg.options.length) ? cfg.options : ['Option 1']);
          if (cfg.defaultValue) { try { dd.select(cfg.defaultValue); } catch (e) {} }
          if (cfg.required) dd.enableRequired();
          if (cfg.readonly) dd.enableReadOnly();
          dd.addToPage(page, { x: xPt, y: yPt, width: wPt, height: hPt, font, ...appearance });
          if (cfg.style === 'underline' || cfg.style === 'none') _pdfBorderlessLastWidget(PDFLib, dd);
          sourceFields.push({ field: dd, cfg, pdfName: name });
          break;
        }
        case 'listbox': case 'multiselect': {
          const ol = form.createOptionList(name);
          ol.addOptions((cfg.options && cfg.options.length) ? cfg.options : ['Option 1']);
          if (cfg.type === 'multiselect') ol.enableMultiselect();
          if (cfg.required) ol.enableRequired();
          if (cfg.readonly) ol.enableReadOnly();
          ol.addToPage(page, { x: xPt, y: yPt, width: wPt, height: hPt, font, ...appearance });
          if (cfg.style === 'underline' || cfg.style === 'none') _pdfBorderlessLastWidget(PDFLib, ol);
          sourceFields.push({ field: ol, cfg, pdfName: name });
          break;
        }
        case 'barcode': {
          // Keep a real fillable value field. Barcode rendering is handled as
          // a visual layer by the editor; PDF viewers cannot universally
          // regenerate a barcode when a user edits the AcroForm value.
          const tf = form.createTextField(name);
          if (cfg.defaultValue) tf.setText(String(cfg.defaultValue));
          if (cfg.readonly) tf.enableReadOnly();
          tf.addToPage(page, { x: xPt, y: yPt, width: wPt, height: hPt, font, ...appearance });
          if (cfg.style === 'underline' || cfg.style === 'none') _pdfBorderlessLastWidget(PDFLib, tf);
          sourceFields.push({ field: tf, cfg, pdfName: name });
          break;
        }
        default: {
          const tf = form.createTextField(name);
          if (cfg.defaultValue) tf.setText(String(cfg.defaultValue));
          if (cfg.maxLen) { try { tf.setMaxLength(parseInt(cfg.maxLen, 10)); } catch (e) {} }
          if (cfg.type === 'multiline' || cfg.type === 'richtext') tf.enableMultiline();
          if (cfg.type === 'password') tf.enablePassword();
          if (cfg.readonly) tf.enableReadOnly();
          if (cfg.required) tf.enableRequired();
          tf.addToPage(page, { x: xPt, y: yPt, width: wPt, height: hPt, font, ...appearance });
          if (cfg.style === 'underline' || cfg.style === 'none') _pdfBorderlessLastWidget(PDFLib, tf);
          _pdfAddKeystrokeValidation(PDFLib, pdfLibDoc, tf, cfg);
          sourceFields.push({ field: tf, cfg, pdfName: name });
        }
      }
    } catch (e) {
      console.warn('PDF form field export skipped', cfg.type, e);
    }
  }
  form.updateFieldAppearances(font);
  return await pdfLibDoc.save();
}

async function exportPDFNative() {
  lazyHydrateAll(false);
  window._pdfFormFieldQueue = []; window._pdfVideoQueue = [];
  openMdl('pdfMdl');
  document.getElementById('pdfTitle').textContent = 'Building Native PDF\u2026';
  document.getElementById('pdfStatus').textContent = 'Preparing\u2026';
  document.getElementById('pdfFill').style.width = '5%';
  document.getElementById('pdfActions').style.display = 'none';
  const dlBtn = document.getElementById('pdfDlBtn');
  dlBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:16px">download</span>Download PDF';
  dlBtn.style.display = '';

  // Hide selection UI via a temporary stylesheet rather than editing a
  // detached clone — see note below on why we no longer clone at all.
  const _pdfHideStyle = document.createElement('style');
  _pdfHideStyle.textContent =
    '.image-resize-handle{display:none !important;}' +
    'img.selected{outline:none !important;border-color:transparent !important;}' +
    '.fw-field.selected{outline:none !important;}' +
    '.sc-banner-locked::after,.img-locked::after,.fw-field.fw-locked::after{display:none !important;}';
  document.head.appendChild(_pdfHideStyle);

  try {
    if (!window.jspdf || !window.jspdf.jsPDF) throw new Error('PDF library not loaded.');
    if (!window.html2canvas) throw new Error('html2canvas not loaded.');

    const { jsPDF } = window.jspdf;
    const imgQuality = Math.min(1, Math.max(0.1, (EXP.pdfQuality || 100) / 100));
    let pageEls = [...document.querySelectorAll('#editorArea .page')];
    if (Array.isArray(S.exportPageFilter)) pageEls = pageEls.filter((_, idx) => S.exportPageFilter.includes(idx + 1));

    const origZ = S.zoom; S.zoom = 100; applyZoom();
    await delay(200);
    try { await document.fonts.ready; } catch(e) {}

    let A4_W_MM = pgOf(pageEls[0]).w * 10, A4_H_MM = pgOf(pageEls[0]).h * 10;
    const pdf = new jsPDF({ unit: 'mm', format: pgPdfFormat(pgOf(pageEls[0])), orientation: pgOf(pageEls[0]).w > pgOf(pageEls[0]).h ? 'landscape' : 'portrait', compress: true });

    // Measure every fillable field's position BEFORE blanking its preview
    // text — blanking first would collapse each box to ~0 width, since
    // nothing sets an explicit width on it. Then blank, so the rasterized
    // page doesn't show stale preview text sitting underneath the real,
    // interactive AcroForm widget that will occupy that same spot.
    pageEls.forEach((pageEl, pi) => {
      const CRm = pageEl.getBoundingClientRect();
      collectFillableFields(pi, pageEl, CRm, pgOf(pageEl).w * 10 / CRm.width, pgOf(pageEl).h * 10 / CRm.height);
    });
    const _fieldRestore = prepFieldsForAcroFormCapture();

    // ── Helpers ─────────────────────────────────────────────────────────
    const safeStr = (s) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ');

    // Split [start,end) into one entry per VISUAL line fragment. Normally
    // a "word" (whitespace-delimited token) renders as a single fragment —
    // but a hyphenated word like "almond-shaped," can legally line-wrap
    // right after the hyphen, splitting it across two lines. Treating that
    // as one atomic rect (as we used to) meant drawing the *whole* string
    // at only one fragment's position, corrupting that word and everything
    // after it on the line. Binary-searching for the exact character where
    // the line changes and drawing each fragment separately fixes that.
    const getWordFragments = (textNode, start, end) => {
      if (end <= start) return [];
      try {
        const r = document.createRange();
        r.setStart(textNode, start);
        r.setEnd(textNode, end);
        const rects = [...r.getClientRects()].filter(rc => rc.width > 0.1 && rc.height > 0.1);
        if (!rects.length) return [];
        if (rects.length === 1) return [{ start, end, rect: rects[0] }];

        const topAt = (idx) => {
          const rr = document.createRange();
          rr.setStart(textNode, idx);
          rr.setEnd(textNode, idx + 1);
          const rc = rr.getClientRects()[0];
          return rc ? rc.top : null;
        };
        const firstTop = topAt(start);
        let lo = start, hi = end;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          const t = topAt(mid);
          if (t === null || Math.abs(t - firstTop) < 0.5) lo = mid + 1; else hi = mid;
        }
        if (lo <= start || lo >= end) {
          rects.sort((a, b) => (b.width * b.height) - (a.width * a.height));
          return [{ start, end, rect: rects[0] }];
        }
        return [...getWordFragments(textNode, start, lo), ...getWordFragments(textNode, lo, end)];
      } catch(e) { return []; }
    };

    let SCALE = Math.max(2, Math.min(4, Math.round(imgQuality * 4)));
    const _big = pageEls.length > 12;
    if (pageEls.length > 40) SCALE = Math.min(SCALE, 2); else if (_big) SCALE = Math.min(SCALE, 3);

    for (let pi = 0; pi < pageEls.length; pi++) {
      { const _d = pgOf(pageEls[pi]); A4_W_MM = _d.w * 10; A4_H_MM = _d.h * 10; if (pi > 0) pdf.addPage(pgPdfFormat(_d), _d.w > _d.h ? 'landscape' : 'portrait'); }
      document.getElementById('pdfStatus').textContent =
        'Rendering page ' + (pi+1) + ' of ' + pageEls.length + '\u2026';
      document.getElementById('pdfFill').style.width = (8 + (pi / pageEls.length) * 80) + '%';
      if (pi % 4 === 0) await delay(16);

      // ── Measure and capture the LIVE page directly — no clone ─────────
      // We used to clone each page into a detached, repositioned copy
      // before measuring/screenshotting it. Even with width/height left
      // alone, a detached clone is still a *second* layout the browser has
      // to compute, and there's no hard guarantee it resolves identically
      // to the one currently on screen (fonts, reflow timing, etc.) — the
      // only way to guarantee the export matches the editor exactly is to
      // read positions straight off the actual on-screen element. html2canvas
      // fully supports capturing an attached, currently-visible element
      // directly, so there's no reason to hand-roll a copy anymore.
      const pageEl = pageEls[pi];
      const CR = pageEl.getBoundingClientRect();
      const sx = A4_W_MM / CR.width;
      const sy = A4_H_MM / CR.height;

      // ── Layer 1: Pixel-perfect PNG visual ─────────────────────────────
      const canvas = await h2c(pageEl, {
        scale: SCALE,
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#ffffff',
        logging: false,
        width: CR.width,
        height: CR.height,
        x: 0,
        y: 0,
        scrollX: -window.scrollX,
        scrollY: -window.scrollY,
      });

      pdf.addImage(
        _big ? canvas.toDataURL('image/jpeg', Math.max(0.85, imgQuality)) : canvas.toDataURL('image/png'),
        _big ? 'JPEG' : 'PNG', 0, 0, A4_W_MM, A4_H_MM, 'pg' + pi, 'FAST'
      );
      canvas.width = canvas.height = 0;

      // ── Layer 2: Word-accurate invisible text for selection ────────────
      // Strategy: emit each WORD individually with its own exact rect.
      // We use char-level Range to measure each word — this gives pixel-
      // perfect selection boxes that match the visual layer exactly,
      // including justified text where word spacing varies per line.
      document.getElementById('pdfStatus').textContent =
        'Text layer ' + (pi+1) + ' of ' + pageEls.length + '\u2026';
      const sources = [
        pageEl.querySelector('.page-header-area'),
        pageEl.querySelector('.page-content'),
        pageEl.querySelector('.page-footer-area'),
        pageEl.querySelector('.page-num-stamp'),
      ].filter(Boolean);

      // We'll collect all (text, x, y, size) tuples then emit in one pass
      // to minimise jsPDF state-change overhead.
      const runs = [];

      const processTextNode = (node) => {
        const full = node.textContent;
        if (!full.trim()) return;
        const par = node.parentElement;
        if (!par) return;
        const cs = window.getComputedStyle(par);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return;
        if (par.closest('.watermark,.image-resize-handle')) return;

        const fsPx = parseFloat(cs.fontSize) || 16;
        // Font size in mm proportional to page height, then convert to pt for jsPDF
        const fsPt = (fsPx / CR.height) * A4_H_MM * (72 / 25.4);
        const fw   = parseInt(cs.fontWeight) || 400;
        const isB  = fw >= 600;
        const isI  = cs.fontStyle === 'italic';
        const fs   = isB && isI ? 'bolditalic' : isB ? 'bold' : isI ? 'italic' : 'normal';

        // Split text into words + spaces, preserving positions
        // Regex: capture runs of non-whitespace (words) and whitespace separately
        const tokenRegex = /(\S+|\s+)/g;
        let match;
        while ((match = tokenRegex.exec(full)) !== null) {
          const token = match[0];
          const tokenStart = match.index;
          const tokenEnd   = tokenStart + token.length;

          if (!token.trim()) continue; // skip pure whitespace tokens

          // Get the exact screen rect(s) for this token — usually one, but
          // a hyphenated word can wrap mid-token into more than one.
          const fragments = getWordFragments(node, tokenStart, tokenEnd);
          for (const frag of fragments) {
            const rect = frag.rect;
            const relX = rect.left - CR.left;
            const relY = rect.top  - CR.top;
            if (relX < -2 || relY < -2 || relX > CR.width + 2 || relY > CR.height + 2) continue;

            const xMm = relX * sx;
            const wMm = rect.width * sx;
            // Baseline: top of rect + 80% of font size (ascender ratio)
            const baselineMm = Math.min(A4_H_MM - 0.1, Math.max(0.1,
              (relY + fsPx * 0.8) * sy));

            runs.push({ text: safeStr(full.slice(frag.start, frag.end)), x: xMm, y: baselineMm, size: fsPt, font: 'helvetica', style: fs, w: wMm });
          }
        }
      };

      const walkTree = (node) => {
        if (node.nodeType === Node.TEXT_NODE) {
          processTextNode(node);
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const tag = node.tagName.toLowerCase();
          if (tag === 'script' || tag === 'style') return;
          for (const child of node.childNodes) walkTree(child);
        }
      };

      for (const src of sources) walkTree(src);

      // Emit all text runs as invisible (0.001pt = sub-pixel, physically invisible)
      // We set size to actual font size for correct selection box size,
      // but use renderingMode 'invisible' so nothing paints.
      // jsPDF 2.5.1 supports renderingMode option in text().
      let lastFont = '', lastStyle = '';
      for (const run of runs) {
        if (run.font !== lastFont || run.style !== lastStyle) {
          pdf.setFont(run.font, run.style);
          lastFont = run.font; lastStyle = run.style;
        }
        pdf.setFontSize(run.size);
        // The page image is the authoritative visible text layer. Only add
        // an invisible searchable layer for WinAnsi-safe text; sending
        // unsupported Unicode through jsPDF's Base-14 fonts corrupts the
        // PDF text stream in some viewers. Unsupported text remains
        // perfectly visible in the raster page image.
        if (!_tokenNeedsRaster(run.text)) {
          try { pdf.text(run.text, run.x, run.y, { renderingMode: 'invisible' }); } catch(e) {}
        }
      }

      // ── Layer 3: Link annotations ─────────────────────────────────────
      pageEl.querySelectorAll('a[href]').forEach(a => {
        const raw = a.getAttribute('href') || '';
        if (!raw || raw.startsWith('javascript') || raw === '#' || raw.startsWith('#')) return;
        const dest = _pdfLinkHref(raw, a.dataset.noRedir === 'true');
        try {
          [...a.getClientRects()].forEach(r => {
            if (r.width < 1 || r.height < 1) return;
            const relX = r.left - CR.left, relY = r.top - CR.top;
            if (relX < -2 || relY < -2) return;
            pdf.link(relX * sx, relY * sy, r.width * sx, r.height * sy, { url: dest });
          });
        } catch(e) {}
      });

      // ── Layer 4: Image onclick annotations ───────────────────────────
      pageEl.querySelectorAll('img[data-img-onclick]').forEach(img => {
        const href = imgExportHref(img);
        if (!href) return;
        try {
          const r = img.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) return;
          const relX = r.left - CR.left, relY = r.top - CR.top;
          if (relX < -2 || relY < -2) return;
          pdf.link(relX * sx, relY * sy, r.width * sx, r.height * sy, { url: href });
        } catch(e) {}
      });
      addMapPinLinksToPDF(pdf, pageEl, CR, sx, sy);
      addBannerActionLinks(pdf, pageEl, CR, sx, sy);
      addFormFieldLinksToPDF(pdf, pageEl, CR, sx, sy); scVideoPdfQueue(pdf, pageEl, CR, sx, sy);
    }

    S.zoom = origZ; applyZoom();
    restoreFieldsAfterAcroFormCapture(_fieldRestore);
    _pdfHideStyle.remove();

    document.getElementById('pdfStatus').textContent = 'Saving\u2026';
    document.getElementById('pdfFill').style.width = '97%';
    await delay(30);

    if (window._pdfFormFieldQueue.length) {
      document.getElementById('pdfStatus').textContent = 'Adding fillable form fields\u2026';
      const rawBytes = pdf.output('arraybuffer');
      const filledBytes = await buildRealPdfFormFields(rawBytes, window._pdfFormFieldQueue);
      S.pdfBlob = new Blob([filledBytes], { type: 'application/pdf' });
    } else {
      S.pdfBlob = pdf.output('blob');
    }
    await _pdfApplyVideos();
    await _pdfApplyPassword();
    document.getElementById('pdfFill').style.width = '100%';
    document.getElementById('pdfStatus').textContent =
      'Done! Pixel-perfect with word-accurate text selection.';
    document.getElementById('pdfActions').style.display = 'flex';
    dlBtn.onclick = () => {
      dlBlob(S.pdfBlob, safeFile(getTitle()) + '.pdf');
      closeMdl('pdfMdl');
      showToast('Native PDF downloaded', 'success');
    };

  } catch(err) {
    try { applyZoom(); } catch(e) {}
    try { restoreFieldsAfterAcroFormCapture(_fieldRestore); } catch(e) {}
    try { _pdfHideStyle.remove(); } catch(e) {}
    document.getElementById('pdfStatus').textContent = 'Error: ' + err.message;
    document.getElementById('pdfFill').style.background = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))';
    document.getElementById('pdfFill').style.width = '100%';
    document.getElementById('pdfActions').style.display = 'flex';
    dlBtn.style.display = 'none';
    showToast('Native PDF failed: ' + err.message, 'error');
    console.error('[Native PDF]', err);
  }
}


/* ═══════════════════════════════════════════════════════
   STRUCTURED PDF — actually built, not screenshotted.
   No html2canvas raster layer at all: every word is drawn
   as real vector text, images are embedded as real image
   objects, and borders/fills are drawn as real vector
   shapes. Result is fully searchable/selectable, scales
   crisply, and is typically far smaller than a raster PDF.
   Limitation: only base-14 PDF fonts are available, so only
   Latin-alphabet text renders correctly (same constraint as
   Native PDF's font handling) — non-Latin scripts should use
   Scanned PDF instead.
═══════════════════════════════════════════════════════ */
function _cssColorToRgb(str) {
  if (!str) return [0, 0, 0];
  const m = str.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return [0, 0, 0];
  return [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3])];
}
function _cssAlpha(str) {
  if (!str) return 0;
  const m = str.match(/rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return 0;
  return m[1] === undefined ? 1 : +m[1];
}
function _mapPdfFont(fontFamily) {
  const ff = (fontFamily || '').toLowerCase();
  if (/courier|mono|consolas|menlo|"lucida console"/.test(ff)) return 'courier';
  if (/times|georgia|serif|cambria|garamond/.test(ff) && !/sans/.test(ff)) return 'times';
  return 'helvetica';
}
function _imgToDataURL(imgEl, targetCssW, targetCssH) {
  try {
    // Render into a canvas sized to the DISPLAYED box (not the source's
    // native pixel size) with smoothing on — otherwise a small source
    // icon stretched up by the PDF viewer comes out blocky, since PDF
    // viewers don't reliably interpolate embedded raster images the way
    // a browser does for a plain <img> on screen.
    const OVERSAMPLE = 3; // extra density so it stays crisp when the PDF is zoomed in
    const w = imgEl.naturalWidth || imgEl.width || 1;
    const h = imgEl.naturalHeight || imgEl.height || 1;
    const outW = Math.max(1, Math.round((targetCssW || w) * OVERSAMPLE));
    const outH = Math.max(1, Math.round((targetCssH || h) * OVERSAMPLE));
    const c = document.createElement('canvas');
    c.width = outW; c.height = outH;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(imgEl, 0, 0, outW, outH);
    const src = imgEl.currentSrc || imgEl.src || '';
    const wasJpeg = /^data:image\/jpe?g/i.test(src);
    return wasJpeg
      ? { url: c.toDataURL('image/jpeg', 0.92), jpeg: true }
      : { url: c.toDataURL('image/png'), jpeg: false };
  } catch(e) { return null; }
}

// ── Glyph-safety for real vector text ──────────────────────────────────
// jsPDF's standard 14 fonts only understand WinAnsi (~Windows-1252).
// Anything outside that — emoji, icon-font ligature glyphs from the
// Private Use Area, Bengali/other non-Latin scripts — gets silently
// mangled if handed to pdf.text() (bytes get reinterpreted 1:1, which is
// exactly the "Ø=Ý9"-style garbage this produces). Common WinAnsi
// punctuation (smart quotes, en/em dash, bullet, ellipsis, €, ™...) is
// safe and stays real vector text; anything else for a given token gets
// individually rasterized at that token's exact position instead, so it
// renders correctly rather than as mojibake or a missing glyph.
const _WINANSI_EXTRA = new Set([0x20AC,0x201A,0x0192,0x201E,0x2026,0x2020,0x2021,0x02C6,0x2030,
  0x0160,0x2039,0x0152,0x017D,0x2018,0x2019,0x201C,0x201D,0x2022,0x2013,0x2014,0x02DC,0x2122,
  0x0161,0x203A,0x0153,0x017E,0x0178]);
function _tokenNeedsRaster(token) {
  for (const ch of token) {
    const cp = ch.codePointAt(0);
    if (cp <= 0xFF) continue;
    if (_WINANSI_EXTRA.has(cp)) continue;
    return true;
  }
  return false;
}
function _rasterizeToken(token, cs, rectWpx, rectHpx) {
  try {
    const SCALE = 4; // oversample for crisp text at print/zoom resolution
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(rectWpx * SCALE));
    c.height = Math.max(1, Math.ceil(rectHpx * SCALE));
    const ctx = c.getContext('2d');
    ctx.scale(SCALE, SCALE);
    ctx.textBaseline = 'alphabetic';
    const fw = parseInt(cs.fontWeight) || 400;
    // Canvas's `font` shorthand requires multi-word family names to be
    // quoted (e.g. "Kalpurush Bold" needs quotes) or the whole value can
    // fail to parse and canvas silently falls back to a default font with
    // no glyphs for the script we're trying to draw — quote any family
    // name that isn't already quoted and contains a space.
    const families = cs.fontFamily.split(',').map(f => {
      f = f.trim();
      if (!f) return f;
      const bare = f.replace(/^["']|["']$/g, '');
      return /\s/.test(bare) && !/^["']/.test(f) ? '"' + bare + '"' : f;
    }).join(', ');
    ctx.font = (cs.fontStyle === 'italic' ? 'italic ' : '') + (fw >= 600 ? 'bold ' : '') +
      parseFloat(cs.fontSize) + 'px ' + families;
    ctx.fillStyle = cs.color;
    ctx.fillText(token, 0, rectHpx * 0.8);
    return c.toDataURL('image/png');
  } catch(e) { return null; }
}

async function exportPDFStructured() {
  lazyHydrateAll(false);
  window._pdfFormFieldQueue = []; window._pdfVideoQueue = [];
  openMdl('pdfMdl');
  document.getElementById('pdfTitle').textContent = 'Building Structured PDF\u2026';
  document.getElementById('pdfStatus').textContent = 'Preparing\u2026';
  document.getElementById('pdfFill').style.width = '5%';
  document.getElementById('pdfActions').style.display = 'none';
  const dlBtn = document.getElementById('pdfDlBtn');
  dlBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:16px">download</span>Download PDF';
  dlBtn.style.display = '';

  const _pdfHideStyle = document.createElement('style');
  _pdfHideStyle.textContent =
    '.image-resize-handle{display:none !important;}' +
    'img.selected{outline:none !important;border-color:transparent !important;}' +
    '.fw-field.selected{outline:none !important;}' +
    '.sc-banner-locked::after,.img-locked::after,.fw-field.fw-locked::after{display:none !important;}';
  document.head.appendChild(_pdfHideStyle);

  try {
    if (!window.jspdf || !window.jspdf.jsPDF) throw new Error('PDF library not loaded.');

    const { jsPDF } = window.jspdf;
    let pageEls = [...document.querySelectorAll('#editorArea .page')];
    if (Array.isArray(S.exportPageFilter)) pageEls = pageEls.filter((_, idx) => S.exportPageFilter.includes(idx + 1));

    const origZ = S.zoom; S.zoom = 100; applyZoom();
    await delay(200);
    // Fonts (especially custom-uploaded ones for non-Latin scripts) must be
    // FULLY loaded before <canvas> text rendering can use them — unlike
    // normal DOM text, canvas fillText() doesn't implicitly wait for a
    // font to finish loading, so a word rasterized too early can silently
    // fall back to a font with no glyphs for that script.
    try { await document.fonts.ready; } catch(e) {}

    let A4_W_MM = pgOf(pageEls[0]).w * 10, A4_H_MM = pgOf(pageEls[0]).h * 10;
    const pdf = new jsPDF({ unit: 'mm', format: pgPdfFormat(pgOf(pageEls[0])), orientation: pgOf(pageEls[0]).w > pgOf(pageEls[0]).h ? 'landscape' : 'portrait', compress: true });

    // Measure every fillable field's position BEFORE blanking its preview
    // text — blanking first would collapse each box to ~0 width, since
    // nothing sets an explicit width on it. Then blank, so the rasterized
    // page doesn't show stale preview text sitting underneath the real,
    // interactive AcroForm widget that will occupy that same spot.
    pageEls.forEach((pageEl, pi) => {
      const CRm = pageEl.getBoundingClientRect();
      collectFillableFields(pi, pageEl, CRm, pgOf(pageEl).w * 10 / CRm.width, pgOf(pageEl).h * 10 / CRm.height);
    });
    const _fieldRestore = prepFieldsForAcroFormCapture();

    const safeStr = (s) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ');
    // Split [start,end) into one entry per VISUAL line fragment — see the
    // matching comment in exportPDFNative for why this matters (hyphenated
    // words like "almond-shaped," can legally wrap mid-token).
    const getWordFragments = (textNode, start, end) => {
      if (end <= start) return [];
      try {
        const r = document.createRange();
        r.setStart(textNode, start);
        r.setEnd(textNode, end);
        const rects = [...r.getClientRects()].filter(rc => rc.width > 0.1 && rc.height > 0.1);
        if (!rects.length) return [];
        if (rects.length === 1) return [{ start, end, rect: rects[0] }];

        const topAt = (idx) => {
          const rr = document.createRange();
          rr.setStart(textNode, idx);
          rr.setEnd(textNode, idx + 1);
          const rc = rr.getClientRects()[0];
          return rc ? rc.top : null;
        };
        const firstTop = topAt(start);
        let lo = start, hi = end;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          const t = topAt(mid);
          if (t === null || Math.abs(t - firstTop) < 0.5) lo = mid + 1; else hi = mid;
        }
        if (lo <= start || lo >= end) {
          rects.sort((a, b) => (b.width * b.height) - (a.width * a.height));
          return [{ start, end, rect: rects[0] }];
        }
        return [...getWordFragments(textNode, start, lo), ...getWordFragments(textNode, lo, end)];
      } catch(e) { return []; }
    };

    let imgOk = 0, imgSkip = 0;

    for (let pi = 0; pi < pageEls.length; pi++) {
      { const _d = pgOf(pageEls[pi]); A4_W_MM = _d.w * 10; A4_H_MM = _d.h * 10; if (pi > 0) pdf.addPage(pgPdfFormat(_d), _d.w > _d.h ? 'landscape' : 'portrait'); }
      document.getElementById('pdfStatus').textContent =
        'Building page ' + (pi+1) + ' of ' + pageEls.length + '\u2026';
      document.getElementById('pdfFill').style.width = (8 + (pi / pageEls.length) * 85) + '%';
      if (typeof pi === 'undefined' || pi % 4 === 0) await delay(16);

      const pageEl = pageEls[pi];

      // Measure directly off the live, on-screen page — no clone. A
      // detached clone is a second layout the browser resolves separately;
      // reading positions straight from what's actually on screen is the
      // only way to guarantee the export can never diverge from the editor.
      const CR = pageEl.getBoundingClientRect();
      const sx = A4_W_MM / CR.width;
      const sy = A4_H_MM / CR.height;

      // Page background: honor the user's actual page background (solid
      // color or gradient, set via updateBackground()) instead of always
      // forcing plain white — Structured PDF used to hardcode white here
      // and silently discard any custom background.
      const bgValue = (pageEl.style.background || '').replace(/\s/g, '').toLowerCase();
      const bgIsDefaultWhite = !bgValue || bgValue === '#ffffff' || bgValue === 'rgb(255,255,255)';
      if (bgIsDefaultWhite) {
        pdf.setFillColor(255, 255, 255);
        pdf.rect(0, 0, A4_W_MM, A4_H_MM, 'F');
      } else {
        try {
          const bgClone = document.createElement('div');
          bgClone.style.cssText = `position:absolute;left:-9999px;top:0;width:${pageEl.offsetWidth}px;height:${pageEl.offsetHeight}px;background:${pageEl.style.background};`;
          document.body.appendChild(bgClone);
          const bgCanvas = await h2c(bgClone, { scale: 1, backgroundColor: null, logging: false });
          bgClone.remove();
          pdf.addImage(bgCanvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, A4_W_MM, A4_H_MM, undefined, 'FAST');
        } catch (e) {
          pdf.setFillColor(255, 255, 255);
          pdf.rect(0, 0, A4_W_MM, A4_H_MM, 'F');
        }
      }

      let lastFont = '', lastStyle = '', lastSize = -1, lastColor = '';

      const drawWords = (node) => {
        const full = node.textContent;
        if (!full.trim()) return;
        const par = node.parentElement;
        if (!par) return;
        const cs = window.getComputedStyle(par);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return;
        if (par.closest('.watermark,.image-resize-handle')) return;

        const fsPx = parseFloat(cs.fontSize) || 16;
        const fsPt = (fsPx / CR.height) * A4_H_MM * (72 / 25.4);
        const fw   = parseInt(cs.fontWeight) || 400;
        const isB  = fw >= 600;
        const isI  = cs.fontStyle === 'italic';
        const style = isB && isI ? 'bolditalic' : isB ? 'bold' : isI ? 'italic' : 'normal';
        const font = _mapPdfFont(cs.fontFamily);
        const [r, g, b] = _cssColorToRgb(cs.color);
        const colorKey = r + ',' + g + ',' + b;
        const deco = cs.textDecorationLine || '';
        const lhPx = parseFloat(cs.lineHeight) || fsPx * 1.3;
        let lastLineRelY = null;

        const tokenRegex = /(\S+|\s+)/g;
        let match;
        while ((match = tokenRegex.exec(full)) !== null) {
          const token = match[0];
          if (!token.trim()) continue;
          const tokenStart = match.index, tokenEnd = tokenStart + token.length;

          // Usually one fragment. A hyphenated word that wraps mid-token
          // produces more than one — handle each as its own line-fragment
          // so the position state below is always seeded from a fragment
          // that's actually on the line it claims to be on.
          const fragments = getWordFragments(node, tokenStart, tokenEnd);
          for (const frag of fragments) {
          const rect = frag.rect;
          if (!rect) continue;
          const relX = rect.left - CR.left;
          let relY = rect.top - CR.top;
          if (relX < -2 || relY < -2 || relX > CR.width + 2 || relY > CR.height + 2) continue;
          // Same defensive backstop as above: a word shouldn't land above
          // the previous word within the same run of text (LTR flow only
          // moves down or stays on the same line). If a mismeasured rect
          // sneaks through anyway, snap it back onto the current line
          // instead of letting it overlap the line above.
          if (lastLineRelY !== null && relY < lastLineRelY - lhPx * 0.35 && Math.abs(relY-lastLineRelY) < lhPx*2) relY = lastLineRelY;
          lastLineRelY = relY;

          const xMm = relX * sx, wMm = rect.width * sx;
          const baselineMm = Math.min(A4_H_MM - 0.1, Math.max(0.1, (relY + fsPx * 0.8) * sy));

          if (font !== lastFont || style !== lastStyle) { pdf.setFont(font, style); lastFont = font; lastStyle = style; }
          if (Math.abs(fsPt - lastSize) > 0.01) { pdf.setFontSize(fsPt); lastSize = fsPt; }
          if (colorKey !== lastColor) { pdf.setTextColor(r, g, b); lastColor = colorKey; }

          const fragText = full.slice(frag.start, frag.end);
          if (_tokenNeedsRaster(fragText)) {
            // Emoji / icon glyphs / non-Latin script this token's font can't
            // encode — rasterize just this fragment in place instead of
            // corrupting it as text.
            const png = _rasterizeToken(fragText, cs, rect.width, rect.height);
            if (png) { try { pdf.addImage(png, 'PNG', xMm, relY * sy, wMm, rect.height * sy, undefined, 'FAST'); } catch(e) {} }
          } else {
            // Draw glyph-by-glyph, each pinned to its OWN browser-measured
            // position, instead of drawing the whole word at its left edge.
            // jsPDF's standard fonts (Helvetica/Times/Courier) are stand-ins
            // for whatever font the document actually uses (Segoe UI, Arial,
            // a custom upload...) and their character widths don't exactly
            // match. Drawing a full word at one x and letting jsPDF lay out
            // its own (usually wider) glyphs from there is what let text run
            // past the margin even though the browser had already wrapped
            // that word onto a line it fit on. Positioning every character
            // independently means a width mismatch can only ever affect
            // that one glyph, never accumulate across a word or push
            // anything past where the browser actually placed it.
            for (let ci = frag.start; ci < frag.end; ci++) {
              const cFrags = getWordFragments(node, ci, ci + 1);
              const cRect = cFrags.length ? cFrags[0].rect : null;
              if (!cRect) continue;
              const cRelX = cRect.left - CR.left;
              let cRelY = cRect.top - CR.top;
              if (cRelX < -2 || cRelY < -2 || cRelX > CR.width + 2 || cRelY > CR.height + 2) continue;
              if (lastLineRelY !== null && cRelY < lastLineRelY - lhPx * 0.35) cRelY = lastLineRelY;
              lastLineRelY = cRelY;
              const cxMm = cRelX * sx;
              const cBaselineMm = Math.min(A4_H_MM - 0.1, Math.max(0.1, (cRelY + fsPx * 0.8) * sy));
              try { pdf.text(safeStr(full[ci]), cxMm, cBaselineMm); } catch(e) {}
            }
          }

          if (deco.includes('underline')) {
            const lineY = Math.min(A4_H_MM - 0.05, baselineMm + fsPt * 0.035 * (25.4/72));
            pdf.setDrawColor(r, g, b);
            pdf.setLineWidth(Math.max(0.05, fsPt * 0.04 * (25.4/72)));
            pdf.line(xMm, lineY, xMm + wMm, lineY);
          } else if (deco.includes('line-through')) {
            const lineY = baselineMm - fsPt * 0.28 * (25.4/72);
            pdf.setDrawColor(r, g, b);
            pdf.setLineWidth(Math.max(0.05, fsPt * 0.04 * (25.4/72)));
            pdf.line(xMm, lineY, xMm + wMm, lineY);
          }
          }
        }
      };

      const drawBgAndBorder = (el, cs) => {
        const rect = el.getBoundingClientRect();
        if (rect.width < 0.5 || rect.height < 0.5) return;
        const relX = rect.left - CR.left, relY = rect.top - CR.top;
        if (relX > CR.width || relY > CR.height || relX + rect.width < 0 || relY + rect.height < 0) return;
        const xMm = relX * sx, yMm = relY * sy, wMm = rect.width * sx, hMm = rect.height * sy;

        const bgA = _cssAlpha(cs.backgroundColor);
        if (bgA > 0.02) {
          const [br, bg, bb] = _cssColorToRgb(cs.backgroundColor);
          pdf.setFillColor(br, bg, bb);
          pdf.rect(xMm, yMm, wMm, hMm, 'F');
        }

        const sides = [
          ['borderTopWidth', 'borderTopColor', 'borderTopStyle', xMm, yMm, xMm + wMm, yMm],
          ['borderBottomWidth', 'borderBottomColor', 'borderBottomStyle', xMm, yMm + hMm, xMm + wMm, yMm + hMm],
          ['borderLeftWidth', 'borderLeftColor', 'borderLeftStyle', xMm, yMm, xMm, yMm + hMm],
          ['borderRightWidth', 'borderRightColor', 'borderRightStyle', xMm + wMm, yMm, xMm + wMm, yMm + hMm],
        ];
        for (const [wProp, cProp, sProp, x1, y1, x2, y2] of sides) {
          const bw = parseFloat(cs[wProp]);
          if (!bw || cs[sProp] === 'none') continue;
          if (_cssAlpha(cs[cProp]) < 0.02) continue; // transparent border — nothing to draw
          const [lr, lg, lb] = _cssColorToRgb(cs[cProp]);
          pdf.setDrawColor(lr, lg, lb);
          pdf.setLineWidth(Math.max(0.05, bw * sx));
          if (cs[sProp] === 'dashed' || cs[sProp] === 'dotted') pdf.setLineDashPattern([bw * sx * (cs[sProp]==='dotted'?0.5:2)], 0);
          else pdf.setLineDashPattern([], 0);
          pdf.line(x1, y1, x2, y2);
        }
        pdf.setLineDashPattern([], 0);
      };

      const walk = (node) => {
        if (node.nodeType === Node.TEXT_NODE) { drawWords(node); return; }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const tag = node.tagName.toLowerCase();
        if (tag === 'script' || tag === 'style') return;
        if (node.classList && (node.classList.contains('watermark') || node.classList.contains('image-resize-handle'))) return;
        const cs = window.getComputedStyle(node);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return;

        if (tag === 'img') {
          const rect = node.getBoundingClientRect();
          const relX = rect.left - CR.left, relY = rect.top - CR.top;
          if (rect.width > 1 && rect.height > 1 && relX < CR.width && relY < CR.height && relX + rect.width > 0 && relY + rect.height > 0) {
            const data = _imgToDataURL(node, rect.width, rect.height);
            if (data) {
              try {
                pdf.addImage(data.url, data.jpeg ? 'JPEG' : 'PNG',
                  relX * sx, relY * sy, rect.width * sx, rect.height * sy, undefined, 'FAST');
                imgOk++;
              } catch(e) { imgSkip++; }
            } else imgSkip++;
          }
          return; // images have no text/element children to walk
        }

        if (tag === 'hr') { drawBgAndBorder(node, cs); return; }

        drawBgAndBorder(node, cs);
        for (const child of node.childNodes) walk(child);
      };

      const sources = [
        pageEl.querySelector('.page-header-area'),
        pageEl.querySelector('.page-content'),
        pageEl.querySelector('.page-footer-area'),
        pageEl.querySelector('.page-num-stamp'),
      ].filter(Boolean);
      for (const src of sources) walk(src);

      // Link annotations
      pageEl.querySelectorAll('a[href]').forEach(a => {
        const raw = a.getAttribute('href') || '';
        if (!raw || raw.startsWith('javascript') || raw === '#' || raw.startsWith('#')) return;
        const dest = _pdfLinkHref(raw, a.dataset.noRedir === 'true');
        try {
          [...a.getClientRects()].forEach(r => {
            if (r.width < 1 || r.height < 1) return;
            const relX = r.left - CR.left, relY = r.top - CR.top;
            if (relX < -2 || relY < -2) return;
            pdf.link(relX * sx, relY * sy, r.width * sx, r.height * sy, { url: dest });
          });
        } catch(e) {}
      });
      pageEl.querySelectorAll('img[data-img-onclick]').forEach(img => {
        const href = imgExportHref(img);
        if (!href) return;
        try {
          const r = img.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) return;
          const relX = r.left - CR.left, relY = r.top - CR.top;
          if (relX < -2 || relY < -2) return;
          pdf.link(relX * sx, relY * sy, r.width * sx, r.height * sy, { url: href });
        } catch(e) {}
      });
      addMapPinLinksToPDF(pdf, pageEl, CR, sx, sy);
      addBannerActionLinks(pdf, pageEl, CR, sx, sy);
      addFormFieldLinksToPDF(pdf, pageEl, CR, sx, sy); scVideoPdfQueue(pdf, pageEl, CR, sx, sy);

      // Custom page-margin designs (CMARG) are decorative SVG overlays with
      // no direct vector-PDF equivalent here, so rasterize just that
      // overlay (transparent background) and composite it as a full-page
      // image on top of the real vector text/content — Structured PDF used
      // to skip these entirely even when enabled and visible in the editor.
      const marginOverlay = pageEl.querySelector('.page-margin-overlay');
      if (marginOverlay) {
        try {
          const ovCanvas = await h2c(marginOverlay, {
            scale: 2, backgroundColor: null, useCORS: true, allowTaint: true, logging: false,
            width: marginOverlay.offsetWidth || pageEl.offsetWidth,
            height: marginOverlay.offsetHeight || pageEl.offsetHeight,
          });
          pdf.addImage(ovCanvas.toDataURL('image/png'), 'PNG', 0, 0, A4_W_MM, A4_H_MM, undefined, 'FAST');
        } catch (e) {}
      }
    }

    S.zoom = origZ; applyZoom();
    restoreFieldsAfterAcroFormCapture(_fieldRestore);
    _pdfHideStyle.remove();

    document.getElementById('pdfStatus').textContent = 'Saving\u2026';
    document.getElementById('pdfFill').style.width = '97%';
    await delay(30);

    if (window._pdfFormFieldQueue.length) {
      document.getElementById('pdfStatus').textContent = 'Adding fillable form fields\u2026';
      const rawBytes = pdf.output('arraybuffer');
      const filledBytes = await buildRealPdfFormFields(rawBytes, window._pdfFormFieldQueue);
      S.pdfBlob = new Blob([filledBytes], { type: 'application/pdf' });
    } else {
      S.pdfBlob = pdf.output('blob');
    }
    await _pdfApplyVideos();
    await _pdfApplyPassword();
    document.getElementById('pdfFill').style.width = '100%';
    document.getElementById('pdfStatus').textContent =
      'Done! Built ' + pageEls.length + ' page' + (pageEls.length===1?'':'s') +
      ' — real text & vector PDF' + (imgSkip ? (' (' + imgSkip + ' image' + (imgSkip===1?'':'s') + ' skipped)') : '') + '.';
    document.getElementById('pdfActions').style.display = 'flex';
    dlBtn.onclick = () => {
      dlBlob(S.pdfBlob, safeFile(getTitle()) + '.pdf');
      closeMdl('pdfMdl');
      showToast('Structured PDF downloaded', 'success');
    };

  } catch(err) {
    try { applyZoom(); } catch(e) {}
    try { restoreFieldsAfterAcroFormCapture(_fieldRestore); } catch(e) {}
    try { _pdfHideStyle.remove(); } catch(e) {}
    document.getElementById('pdfStatus').textContent = 'Error: ' + err.message;
    document.getElementById('pdfFill').style.background = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))';
    document.getElementById('pdfFill').style.width = '100%';
    document.getElementById('pdfActions').style.display = 'flex';
    dlBtn.style.display = 'none';
    showToast('Structured PDF failed: ' + err.message, 'error');
    console.error('[Structured PDF]', err);
  }
}



/* ═══════════════════════════════════════════════════════
   SCD LOCK — browser layer (key image I/O, export + unlock UI)
═══════════════════════════════════════════════════════ */
/* ═══════════════════════════════════════════════════════
   SCD LOCK — AES-256-GCM, key carried by a 1:1 "key image"
   The image holds a random 256-bit master key (plus a check tag),
   spread with heavy redundancy over a scrambled grid of dark cells
   among decoy noise. Four corner arches carry known reference colours
   so a recoloured / rotated / flipped / lightly-cropped copy can be
   calibrated back. Security rests on AES-256-GCM + a random 256-bit
   key, not on the image format being secret.
═══════════════════════════════════════════════════════ */
(function (root) {
  'use strict';
  const N = 1024, CELL = 16, G = N / CELL;
  const LV = [10, 20, 30, 40];                 // dark data levels
  const GRAY = [0, 1, 3, 2];                   // level index <-> 2-bit gray (self-inverse)
  const R0 = 16, RW = 24, RB = 8, EXCL = 224;  // arch inner radius, band width, bands, data exclusion radius
  const PAL = [[220,40,40],[40,220,40],[50,60,230],[230,220,40],[40,220,220],[220,50,220],[60,14,14],[14,60,14],[14,14,60],[60,60,14],[14,60,60],[60,14,60]]; // bright + dim refs (dim ones survive heavy brightening)
  const SEQ = [[0,1],[3,5],[6,7],[9,11]];       // per-corner palette walk (all distinct => orientation is unambiguous)
  const CORN = [[0,0,1,1],[N,0,-1,1],[N,N,-1,-1],[0,N,1,-1]];
  const KEYB = 64, TAGB = 8, PBITS = (KEYB + TAGB) * 8; // 576-bit payload (512-bit key + check tag)
  const enc = s => new TextEncoder().encode(s);
  const subtle = () => (root.crypto || globalThis.crypto).subtle;
  const rnd = n => { const a = new Uint8Array(n); for (let i = 0; i < n; i += 65536) (root.crypto || globalThis.crypto).getRandomValues(a.subarray(i, Math.min(n, i + 65536))); return a; };

  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const gradAt = (x, y, c) => 6 + 3 * Math.sin(x / N * 5.1 + 1.3 + c) + 3 * Math.cos(y / N * 4.3 + 0.4 + c * 0.7);

  /* ── public, deterministic layout (not secret) ── */
  let _L = null;
  function layout() {
    if (_L) return _L;
    const cells = [];
    for (let cy = 0; cy < G; cy++) for (let cx = 0; cx < G; cx++) {
      const mx = cx * CELL + CELL / 2, my = cy * CELL + CELL / 2;
      let ok = true;
      for (const [kx, ky] of CORN) if (Math.hypot(mx - kx, my - ky) < EXCL) { ok = false; break; }
      if (ok) cells.push(cy * G + cx);
    }
    const total = cells.length * 6;
    const pos = new Uint32Array(total); for (let i = 0; i < total; i++) pos[i] = i;
    const r = mulberry32(0x5CD1A5E);
    for (let i = total - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = pos[i]; pos[i] = pos[j]; pos[j] = t; }
    const slots = Math.floor(total / PBITS) * PBITS;
    const w = mulberry32(0x0DDC0DE), wh = new Uint8Array(slots);
    for (let i = 0; i < slots; i++) wh[i] = w() < 0.5 ? 0 : 1;
    return (_L = { cells, total, pos, slots, wh });
  }

  async function sha(bytes) { return new Uint8Array(await subtle().digest('SHA-256', bytes)); }
  async function tagOf(key) { const m = new Uint8Array(7 + KEYB); m.set(enc('SCDKEY1')); m.set(key, 7); return (await sha(m)).subarray(0, TAGB); }

  /* ── render the key image (RGBA pixels, N×N) ── */
  async function renderPixels(master) {
    const L = layout();
    const payload = new Uint8Array(KEYB + TAGB); payload.set(master); payload.set(await tagOf(master), KEYB);
    const fill = rnd(L.total), bits = new Uint8Array(L.total);
    for (let i = 0; i < L.total; i++) bits[i] = fill[i] & 1;                // decoy bits
    for (let s = 0; s < L.slots; s++) { const k = s % PBITS; bits[L.pos[s]] = ((payload[k >> 3] >> (7 - (k & 7))) & 1) ^ L.wh[s]; }
    const lvl = new Uint8Array(G * G * 3), rl = rnd(G * G * 3);
    for (let i = 0; i < lvl.length; i++) lvl[i] = rl[i] & 3;                // decoy levels (also under arches)
    for (let ci = 0; ci < L.cells.length; ci++) for (let ch = 0; ch < 3; ch++) {
      const g = (bits[ci * 6 + ch * 2 + 1] << 1) | bits[ci * 6 + ch * 2];
      lvl[L.cells[ci] * 3 + ch] = GRAY[g];
    }
    const px = new Uint8ClampedArray(N * N * 4), noise = rnd(N * N * 3);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const ci = (y >> 4) * G + (x >> 4), o = (y * N + x) * 4, no = (y * N + x) * 3;
      const hf = 2 * Math.sin(x * 2.1 + y * 1.3);                           // high-pitched pattern
      for (let c = 0; c < 3; c++) px[o + c] = LV[lvl[ci * 3 + c]] + gradAt(x, y, c) + ((noise[no + c] - 128) / 128) * 6 + hf;
      px[o + 3] = 255;
    }
    for (let k = 0; k < 4; k++) {                                           // corner arches
      const [kx, ky, sx, sy] = CORN[k], [s0, st] = SEQ[k];
      for (let dy = 0; dy < R0 + RW * RB; dy++) for (let dx = 0; dx < R0 + RW * RB; dx++) {
        const d = Math.hypot(dx, dy); if (d < R0 || d >= R0 + RW * RB) continue;
        const col = PAL[(s0 + st * Math.floor((d - R0) / RW)) % PAL.length];
        const x = sx > 0 ? kx + dx : kx - 1 - dx, y = sy > 0 ? ky + dy : ky - 1 - dy, o = (y * N + x) * 4;
        px[o] = col[0]; px[o + 1] = col[1]; px[o + 2] = col[2];
      }
    }
    return px;
  }

  /* ── decode helpers ── */
  function orient(src, t) {
    if (t === 0) return src;
    const dst = new Uint8ClampedArray(src.length), M = N - 1;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let sx, sy;
      switch (t) { case 1: sx = y; sy = M - x; break; case 2: sx = M - x; sy = M - y; break; case 3: sx = M - y; sy = x; break;
        case 4: sx = M - x; sy = y; break; case 5: sx = x; sy = M - y; break; case 6: sx = y; sy = x; break; default: sx = M - y; sy = M - x; }
      const si = (sy * N + sx) * 4, di = (y * N + x) * 4; dst[di] = src[si]; dst[di + 1] = src[si + 1]; dst[di + 2] = src[si + 2]; dst[di + 3] = 255;
    }
    return dst;
  }
  function srcIdx(t, x, y) {
    const M = N - 1; let sx, sy;
    switch (t) { case 0: sx = x; sy = y; break; case 1: sx = y; sy = M - x; break; case 2: sx = M - x; sy = M - y; break; case 3: sx = M - y; sy = x; break;
      case 4: sx = M - x; sy = y; break; case 5: sx = x; sy = M - y; break; case 6: sx = y; sy = x; break; default: sx = M - y; sy = M - x; }
    return (sy * N + sx) * 4;
  }
  function archObs(data, t) {
    const obs = [], ref = [], angs = [20, 35, 50, 65, 80];
    for (let k = 0; k < 4; k++) {
      const [kx, ky, sx, sy] = CORN[k], [s0, st] = SEQ[k];
      for (let b = 0; b < RB; b++) {
        const r = R0 + RW * (b + 0.5); let a0 = 0, a1 = 0, a2 = 0, n = 0;
        for (const a of angs) {
          const cx = Math.round(kx + sx * r * Math.cos(a * Math.PI / 180)), cy = Math.round(ky + sy * r * Math.sin(a * Math.PI / 180));
          for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
            const x = Math.min(N - 1, Math.max(0, cx + i)), y = Math.min(N - 1, Math.max(0, cy + j)), o = srcIdx(t, x, y);
            a0 += data[o]; a1 += data[o + 1]; a2 += data[o + 2]; n++;
          }
        }
        obs.push([a0 / n, a1 / n, a2 / n]); ref.push(PAL[(s0 + st * b) % PAL.length]);
      }
    }
    return { obs, ref };
  }
  const feat = (o, deg) => { const r = o[0] / 255, g = o[1] / 255, b = o[2] / 255, f = [r, g, b, 1]; if (deg === 2) f.push(r * r, g * g, b * b, r * g, g * b, r * b); return f; };
  function solve(A, B) {
    const n = B.length; for (let i = 0; i < n; i++) A[i] = A[i].concat([B[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      const d = A[c][c] || 1e-12;
      for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / d; if (f) for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
    }
    return A.map((row, i) => row[n] / (row[i] || 1e-12));
  }
  function fit(obs, ref, deg) {
    const F = obs.map(o => feat(o, deg)), m = F[0].length, W = [];
    for (let c = 0; c < 3; c++) {
      const A = Array.from({ length: m }, () => new Array(m).fill(0)), B = new Array(m).fill(0);
      for (let i = 0; i < F.length; i++) for (let p = 0; p < m; p++) { B[p] += F[i][p] * ref[i][c] / 255; for (let q = 0; q < m; q++) A[p][q] += F[i][p] * F[i][q]; }
      for (let p = 0; p < m; p++) A[p][p] += 1e-4;
      W.push(solve(A, B));
    }
    const T = { W, deg, res: 0 }; let e = 0;
    for (let i = 0; i < F.length; i++) { const p = applyT(T, obs[i]); for (let c = 0; c < 3; c++) e += (p[c] - ref[i][c]) ** 2; }
    T.res = e / (F.length * 3); return T;
  }
  function applyT(T, o) { const f = feat(o, T.deg), out = [0, 0, 0]; for (let c = 0; c < 3; c++) { let s = 0; for (let i = 0; i < f.length; i++) s += T.W[c][i] * f[i]; out[c] = s * 255; } return out; }

  function readPayload(a, T) {
    const L = layout(), bits = new Uint8Array(L.total);
    for (let ci = 0; ci < L.cells.length; ci++) {
      const idx = L.cells[ci], cx = idx % G, cy = (idx / G) | 0; let s0 = 0, s1 = 0, s2 = 0;
      for (let j = 3; j < 13; j++) for (let i = 3; i < 13; i++) { const o = ((cy * CELL + j) * N + cx * CELL + i) * 4; s0 += a[o]; s1 += a[o + 1]; s2 += a[o + 2]; }
      const m = applyT(T, [s0 / 100, s1 / 100, s2 / 100]), mx = cx * CELL + 8, my = cy * CELL + 8;
      for (let ch = 0; ch < 3; ch++) {
        const v = m[ch] - gradAt(mx, my, ch), li = Math.min(3, Math.max(0, Math.round((v - 10) / 10))), g = GRAY[li];
        bits[ci * 6 + ch * 2 + 1] = g >> 1; bits[ci * 6 + ch * 2] = g & 1;
      }
    }
    const votes = new Int32Array(PBITS);
    for (let s = 0; s < L.slots; s++) votes[s % PBITS] += (bits[L.pos[s]] ^ L.wh[s]) ? 1 : -1;
    const out = new Uint8Array(KEYB + TAGB);
    for (let k = 0; k < PBITS; k++) if (votes[k] > 0) out[k >> 3] |= 1 << (7 - (k & 7));
    return out;
  }
  async function verify(p) {
    const key = p.slice(0, KEYB), tag = await tagOf(key); let d = 0;
    for (let i = 0; i < TAGB; i++) d |= tag[i] ^ p[KEYB + i];
    return d === 0 ? key : null;
  }
  /* Robust fit: ignore clipped (saturated) reference samples, then trim the worst quarter and refit. */
  function fitRobust(obs, ref, deg) {
    let idx = obs.map((_, i) => i).filter(i => obs[i].every(v => v < 250 && v > 1));
    if (idx.length < 14) idx = obs.map((_, i) => i);
    let T = fit(idx.map(i => obs[i]), idx.map(i => ref[i]), deg);
    const errs = idx.map((i, k) => { const p = applyT(T, obs[i]); let e = 0; for (let c = 0; c < 3; c++) e += (p[c] - ref[i][c]) ** 2; return [e, i]; }).sort((a, b) => a[0] - b[0]);
    const keep = errs.slice(0, Math.max(12, Math.ceil(errs.length * 0.75))).map(x => x[1]);
    return fit(keep.map(i => obs[i]), keep.map(i => ref[i]), deg);
  }
  /* Try all 8 orientations (best-fitting first) x several colour models on one N×N RGBA buffer. */
  async function decodePixels(data) {
    const cand = [];
    for (let t = 0; t < 8; t++) { const { obs, ref } = archObs(data, t); cand.push({ t, obs, ref, res: fitRobust(obs, ref, 1).res }); }
    cand.sort((a, b) => a.res - b.res);
    for (const c of cand) {
      const a = orient(data, c.t);
      for (const [deg, rob] of [[1, 0], [2, 0], [1, 1], [2, 1]]) {
        const T = rob ? fitRobust(c.obs, c.ref, deg) : fit(c.obs, c.ref, deg);
        const key = await verify(readPayload(a, T)); if (key) return key;
      }
    }
    return null;
  }

  /* ── envelope: PBKDF2-HMAC-SHA-512 (calibrated, + optional passphrase) -> HKDF-SHA-256 -> AES-256-GCM ── */
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
  async function pbkdf2(ikm, salt, iters) {
    const base = await subtle().importKey('raw', ikm, 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-512', salt, iterations: iters }, base, 512));
  }
  async function aesKey(master, pass, salt, iters, use) {
    const p = enc((pass || '').normalize('NFKC'));
    const stretched = await pbkdf2(cat(master, enc('|pp|'), p), salt, iters);
    const base = await subtle().importKey('raw', stretched, 'HKDF', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: enc('SCD-ENC-v2/aes-256-gcm') }, base, { name: 'AES-GCM', length: 256 }, false, [use]);
  }
  const aad = (z, iters, pp, salt) => cat(enc('SCDX2|' + z + '|' + iters + '|' + (pp ? 1 : 0) + '|'), salt);
  async function pipe(u8, Ctor, fmt) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new Ctor(fmt))).arrayBuffer()); }
  /* iterations that take ~targetMs on THIS device (clamped), so import on a similar device takes about as long */
  async function calibrate(targetMs) {
    const t0 = performance.now(), probe = 300000; await pbkdf2(rnd(32), rnd(16), probe);
    const ms = Math.max(1, performance.now() - t0);
    return Math.min(40000000, Math.max(1000000, Math.round(probe * targetMs / ms / 1000) * 1000));
  }

  async function seal(jsonString, master, opts) {
    opts = opts || {};
    let data = enc(jsonString), z = '';
    if (typeof CompressionStream !== 'undefined') { try { data = await pipe(data, CompressionStream, 'deflate-raw'); z = 'deflate-raw'; } catch (e) { data = enc(jsonString); z = ''; } }
    const total = Math.ceil((4 + data.length) / 4096) * 4096, body = new Uint8Array(total);
    body.set(rnd(total)); new DataView(body.buffer).setUint32(0, data.length); body.set(data, 4);   // random padding hides exact size
    const iters = opts.iters || 1000000, pp = !!opts.pass, salt = rnd(32), iv = rnd(12);
    const key = await aesKey(master, opts.pass, salt, iters, 'encrypt');
    const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aad(z, iters, pp, salt), tagLength: 128 }, key, body));
    return JSON.stringify({ scdEnc: 2, alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA512+HKDF-SHA256', it: iters, pp: pp ? 1 : 0, z, salt: b64(salt), iv: b64(iv), ct: b64(ct) });
  }
  async function open(env, master, pass) {
    if (!env || env.scdEnc !== 2 || env.alg !== 'AES-256-GCM') throw new Error('Unsupported locked-file format (re-export it with this editor version)');
    if (env.pp && !pass) { const e = new Error('This file also needs its passphrase.'); e.needPass = true; throw e; }
    const salt = unb64(env.salt), iv = unb64(env.iv), ct = unb64(env.ct), z = env.z || '', iters = env.it | 0;
    if (iters < 100000 || iters > 100000000) throw new Error('Invalid locked-file header');
    let body;
    try { body = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: aad(z, iters, !!env.pp, salt), tagLength: 128 }, await aesKey(master, env.pp ? pass : '', salt, iters, 'decrypt'), ct)); }
    catch (e) { const err = new Error(env.pp ? 'Wrong key image or passphrase (or the file was altered).' : 'This key image doesn’t match the file (or the file was altered).'); err.wrongKey = true; throw err; }
    const len = new DataView(body.buffer, body.byteOffset).getUint32(0);
    let data = body.subarray(4, 4 + len);
    if (z) data = await pipe(data, DecompressionStream, z);
    return JSON.parse(new TextDecoder().decode(data));
  }

  root.SCDX = { N, newMaster: () => rnd(KEYB), renderPixels, decodePixels, seal, open, calibrate, orient, _fit: fit, _layout: layout };
})(typeof window !== 'undefined' ? window : globalThis);


async function scdKeyFromFile(file, onProg, ctl) {
  let bmp;
  try { bmp = await createImageBitmap(file, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); }
  catch (e) { try { bmp = await createImageBitmap(file); } catch (e2) { throw new Error('That file isn’t an image this browser can read.'); } }
  const w = bmp.width, h = bmp.height, N = SCDX.N;
  if (Math.abs(w - h) / Math.max(w, h) > 0.01) throw new Error('The key image must be square (1:1) and uncropped.');
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, N, N);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, N, N);                       // any size: re-sampled to the 1024 grid
  if (onProg) onProg(0.5);
  await new Promise(r => setTimeout(r, 0));
  if (ctl && ctl.cancel) throw new Error('Unlock cancelled');
  const key = await SCDX.decodePixels(ctx.getImageData(0, 0, N, N).data);
  if (key) return key;
  throw new Error('Couldn’t reconstruct a key from this image. It may be the wrong image, or edited too heavily (cropped, redrawn or very low quality).');
}

function scdBusyStart(label, expectMs) {
  let el = document.getElementById('scdBusy');
  if (!el) {
    el = document.createElement('div'); el.id = 'scdBusy';
    el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:30000;background:#222;color:#fff;padding:14px 18px;border-radius:12px;font:13px/1.4 system-ui,sans-serif;width:min(92vw,340px);box-shadow:0 6px 24px rgba(0,0,0,.35)';
    el.innerHTML = '<div id="scdBusyLbl" style="margin-bottom:8px"></div><div style="height:6px;background:#555;border-radius:3px;overflow:hidden"><div id="scdBusyFill" style="height:100%;width:2%;background:#7cc4ff;transition:width .4s"></div></div>';
    document.body.appendChild(el);
  }
  el.style.display = 'block'; document.getElementById('scdBusyLbl').textContent = label;
  const t0 = Date.now(), fill = document.getElementById('scdBusyFill');
  const iv = setInterval(() => { fill.style.width = Math.round(4 + 91 * (1 - Math.exp(-(Date.now() - t0) / (expectMs || 12000)))) + '%'; }, 300);
  return () => { clearInterval(iv); el.style.display = 'none'; };
}

async function scdExportEncrypted(json) {
  const pass = EXP.scdPassOn ? EXP.scdPass : '';
  let stop = scdBusyStart('Generating key image…', 3000);
  let master, keyBlob, env;
  try {
    await new Promise(r => setTimeout(r, 40));
    master = SCDX.newMaster();
    const px = await SCDX.renderPixels(master);
    const cv = document.createElement('canvas'); cv.width = cv.height = SCDX.N;
    cv.getContext('2d').putImageData(new ImageData(px, SCDX.N, SCDX.N), 0, 0);
    keyBlob = await new Promise((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error('Could not create the key image')), 'image/png'));
    // Self-test through the exact path an import takes, so a bad key image can never be exported.
    let back = null; try { back = await scdKeyFromFile(keyBlob, null, null); } catch (e) {}
    if (!back || back.length !== master.length || back.some((v, i) => v !== master[i]))
      throw new Error('This browser changes images when reading them back (canvas/privacy protection). Nothing was exported.');
    stop(); stop = scdBusyStart('Stretching the key (about 12 seconds, longer on slow devices)…', 14000);
    const iters = await SCDX.calibrate(12000);
    env = await SCDX.seal(json, master, { iters, pass });
  } finally { stop(); }
  const name = safeFile(getTitle());
  dlBlob(new Blob([env], { type: 'application/x-sugarcane-document' }), name + '.scd');
  setTimeout(() => dlBlob(keyBlob, name + '-key.png'), 700);
  window._scKeyBlob = keyBlob; window._scKeyName = name;
  document.getElementById('scKeyDoneName').textContent = name;
  document.getElementById('scKeyDoneName2').textContent = name;
  setTimeout(() => openMdl('scKeyDoneMdl'), 900);
}
function scdKeyDoneDownload() { if (window._scKeyBlob) dlBlob(window._scKeyBlob, window._scKeyName + '-key.png'); }
function scdKeyDoneClose() { window._scKeyBlob = null; closeMdl('scKeyDoneMdl'); }

let _scKeySt = null;
function scdUnlockIfNeeded(data, fileName) {
  if (!(data && data.scdEnc)) return Promise.resolve(data);
  return new Promise((resolve, reject) => {
    if (_scKeySt) { try { _scKeySt.reject(new Error('Unlock cancelled')); } catch (e) {} }
    _scKeySt = { data, resolve, reject, busy: false, ctl: { cancel: false } };
    document.getElementById('scKeyStatus').textContent = '';
    document.getElementById('scKeyPassRow').style.display = data.pp ? 'block' : 'none';
    document.getElementById('scKeyPass').value = '';
    document.getElementById('scKeyProg').style.display = 'none';
    document.getElementById('scKeyFill').style.width = '0%';
    const inp = document.getElementById('scKeyFile'); inp.value = '';
    inp.onchange = () => { const f = inp.files && inp.files[0]; inp.value = ''; if (f) scdKeyPicked(f); };
    setupDZ('scKeyDZ', 'scKeyFile', scdKeyPicked);
    openMdl('scKeyMdl');   // closes the Import dialog so only the key prompt is visible
  });
}
async function scdKeyPicked(file) {
  const st = _scKeySt; if (!st || st.busy || !file) return;
  const stat = document.getElementById('scKeyStatus'), prog = document.getElementById('scKeyProg'), fill = document.getElementById('scKeyFill');
  const pass = document.getElementById('scKeyPass').value;
  if (st.data.pp && !pass) { stat.style.color = '#d93025'; stat.textContent = 'Enter the passphrase first, then choose the key image.'; return; }
  st.busy = true;
  stat.style.color = 'var(--ui-link)'; stat.textContent = 'Reconstructing key…'; prog.style.display = 'block'; fill.style.width = '2%';
  let iv = null;
  try {
    const key = await scdKeyFromFile(file, null, st.ctl);
    stat.textContent = 'Stretching the key — this can take up to a minute…';
    const t0 = Date.now(); iv = setInterval(() => { fill.style.width = Math.round(4 + 91 * (1 - Math.exp(-(Date.now() - t0) / 14000))) + '%'; }, 300);
    const plain = await SCDX.open(st.data, key, pass);
    clearInterval(iv); iv = null;
    if (!plain || !Array.isArray(plain.pages)) throw new Error('Not a valid SCD file');
    if (_scKeySt === st) _scKeySt = null;
    closeMdl('scKeyMdl');
    st.resolve(plain);
  } catch (e) {
    if (iv) clearInterval(iv);
    if (_scKeySt !== st) return;
    st.busy = false; prog.style.display = 'none';
    stat.style.color = '#d93025'; stat.textContent = e.message || 'Could not unlock';
  }
}
function scdKeyCancel() {
  const st = _scKeySt; _scKeySt = null;
  if (st) { st.ctl.cancel = true; st.reject(new Error('Unlock cancelled')); }
  closeMdl('scKeyMdl');
}

async function exportSCDWithOpts() {
  lazyHydrateAll(false);
  if (!_scGate('exportSCDWithOpts')) return;
  try {
    const quality      = EXP.scdQuality / 100;
    const lockImages   = !!(document.getElementById('scdLockImages')   && document.getElementById('scdLockImages').checked);
    const globalFonts  = !!(document.getElementById('scdGlobalFonts')  && document.getElementById('scdGlobalFonts').checked);
    const data         = collectData();
    data.meta.lockImages = lockImages;

    // Embed uploaded fonts if Global Fonts is enabled
    if (globalFonts && Object.keys(S.fonts || {}).length > 0) {
      const ef = {};
      Object.entries(S.fonts).forEach(([n, d]) => ef[n] = { type: 'file', data: d });
      data.embeddedFonts = ef;
    }

    // Compress images in page HTML
    const compressedPages = await Promise.all(data.pages.map(async pageHtml => {
      const div = document.createElement('div');
      div.innerHTML = pageHtml;
      for (const img of [...div.querySelectorAll('img')]) {
        try { img.src = await compressImgToDataUrl(img.src, quality); } catch(e) {}
      }
      return div.innerHTML;
    }));
    data.pages = compressedPages;
    const exportJson = JSON.stringify(data, null, 2);
    const _locked = !!EXP.scdPwOn;
    if (_locked) await scdExportEncrypted(exportJson);
    else dlBlob(new Blob([exportJson], {type:'application/x-sugarcane-document'}), safeFile(getTitle()) + '.scd');
    // Keep the periodic-save cache in sync with what was just exported
    // Cache in DOC so periodic saver stays in sync with what was exported
    DOC._lastJson  = JSON.stringify(data);
    DOC._lastTitle = getTitle() || 'Untitled Document';
    // Trigger a save so Recents entry matches the exported file exactly
    DOC.schedule();
    showToast(_locked ? 'Exported as locked .scd' : 'Exported as .scd', 'success');
  } catch(err) { showToast('Export failed: ' + err.message, 'error'); }
}

/* ═══════════════════════════════════════════════════════
   uSCD — Ultra Compressed Sugarcane Document (.uscd)
   Binary: "USCD" | fmtVer(1) | flags(1: bit0=deflate) | crc32(4) | rawLen(4) | payload
   Payload = UTF-8 JSON of a packed doc: short keys, defaults omitted,
   repeated HTML/text snippets replaced by one private-use Unicode char.
   SK / META / TOP lists are APPEND-ONLY (short keys depend on order).
═══════════════════════════════════════════════════════ */
/* ── CM: tiny integer-only context-mixing compressor (orders 1-4,6 + word + match, mixer, 2 APMs). Deterministic across browsers. ── */
const CM = (() => {
  const SQ = [1,2,3,6,10,16,27,45,73,120,194,310,488,747,1101,1546,2047,2549,2994,3348,3607,3785,3901,3975,4022,4050,4068,4079,4085,4089,4092,4093,4094];
  const squash = d => { if (d > 2047) return 4095; if (d < -2047) return 0; const w = d & 127, i = (d >> 7) + 16; return (SQ[i] * (128 - w) + SQ[i + 1] * w + 64) >> 7; };
  const ST = new Int16Array(4096);
  for (let x = -2047, pi = 0; x <= 2047; x++) { const v = squash(x); for (let i = pi; i <= v; i++) ST[i] = x; pi = v + 1; }
  const RT = new Int32Array(256); for (let i = 0; i < 256; i++) RT[i] = Math.floor(32768 / (i + 1.6));
  const NC = 10, NI = NC * 2 + 3;
  function Model(len) {
    let bits = 16; while (bits < 22 && (1 << bits) < len * 6) bits++;
    const SH = 32 - bits, T = [], N = [];
    for (let i = 0; i < NC; i++) { T.push(new Uint16Array(1 << bits).fill(32768)); N.push(new Uint8Array(1 << bits)); }
    const o0p = new Uint16Array(256).fill(32768), o0n = new Uint8Array(256);
    const buf = new Uint8Array(len + 8), MB = Math.min(22, bits + 1), MT = new Int32Array(1 << MB);
    const W = new Int32Array(3 * 256 * NI).fill(7000), W2 = new Int32Array(40 * NI).fill(7000), X = new Int32Array(NI), idx = new Int32Array(NC), H = new Int32Array(NC);
    const mp = new Uint16Array(64).fill(49152), mn = new Uint8Array(64);
    const a1 = new Uint16Array(256 * 33), a2 = new Uint16Array(65536 * 33);
    for (let i = 0; i < 33; i++) { const v = squash((i - 16) * 128) * 16; for (let j = 0; j < 256; j++) a1[j * 33 + i] = v; for (let j = 0; j < 65536; j++) a2[j * 33 + i] = v; }
    let tok = 0, ptok = 0, c0 = 1, pos = 0, wsel2 = 0, pm1 = 2048, pm2 = 2048, c4 = 0, c8 = 0, word = 0, mptr = 0, mlen = 0, mbit = -1, mctx = 0, wsel = 0, pr = 2048, pm = 2048, pa = 0, pb = 0, ia = 0, ib = 0, lim = 255;
    function bytectx() {
      const c = buf[pos - 1];
      if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c >= 128) word = Math.imul(word + c + 1, 0x2F0B4A27) | 0; else word = 0;
      H[0] = Math.imul(c4 & 0xff, 0x9E3779B1) + 1;
      H[1] = Math.imul(c4 & 0xffff, 0x85EBCA6B) + 2;
      H[2] = Math.imul(c4 & 0xffffff, 0xC2B2AE35) + 3;
      H[3] = Math.imul(c4, 0x27D4EB2F) + 4;
      H[4] = Math.imul(Math.imul(c4, 0x165667B1) ^ Math.imul(c8 & 0xffff, 0x9E3779B1), 0x85EBCA6B) + 5;
      H[5] = Math.imul(word, 0xD2511F53) + 6;
      H[6] = Math.imul(Math.imul(word, 0x2545F491) ^ Math.imul(c4 >>> 24 | 0, 0x9E3779B1), 0xC2B2AE35) + 7;
      H[7] = Math.imul(Math.imul(c4, 0x1B873593) ^ Math.imul(buf[pos - 5] || 0, 0x9E3779B1), 0x85EBCA6B) + 8;
      if (c === 60 || c === 62 || c === 32 || c === 34 || c === 59 || c === 58 || c === 61 || c === 10) { if (tok) ptok = tok; tok = Math.imul(c + 1, 0x3C6EF372) | 0; } else tok = Math.imul(tok + c + 1, 0x2F0B4A27) | 0;
      H[8] = Math.imul(tok, 0xA54FF53A) + 9;
      H[9] = Math.imul(Math.imul(tok, 0x510E527F) ^ Math.imul(ptok, 0x9B05688C), 0x1F83D9AB) + 10;
      // match model
      if (mlen > 0 && buf[mptr] === c) { mlen++; mptr++; } else mlen = 0;
      if (pos >= 5) {
        const h = (Math.imul(c4, 0x9E3779B1) ^ Math.imul(buf[pos - 5], 0x85EBCA6B)) >>> (32 - MB);
        if (mlen === 0) { const p = MT[h]; if (p > 0) { let l = 0; while (l < 32 && p - 1 - l >= 0 && buf[p - 1 - l] === buf[pos - 1 - l]) l++; if (l >= 5) { mlen = l; mptr = p; } } }
        MT[h] = pos;
      }
    }
    function predict() {
      let n = 0;
      for (let i = 0; i < NC; i++) {
        const j = (Math.imul(H[i] ^ Math.imul(c0, 0x2F0B4A27), 0x9E3779B1) >>> SH); idx[i] = j;
        const pp = T[i][j]; X[n++] = ST[pp >> 4]; X[n++] = N[i][j] === 0 ? 0 : (pp - 32768) >> 5;
      }
      X[n++] = ST[o0p[c0] >> 4];
      mbit = -1; mctx = 0;
      if (mlen > 0 && mptr < pos) {
        const pb8 = buf[mptr] | 256, bc = 32 - Math.clz32(c0) - 1; // bits seen
        if ((pb8 >> (8 - bc)) === c0) { mbit = (pb8 >> (7 - bc)) & 1; mctx = Math.min(mlen, 31) * 2 + (bc === 0 ? 0 : 1); const s = ST[mp[mctx] >> 4]; X[n++] = mbit ? s : -s; } else X[n++] = 0;
      } else X[n++] = 0;
      X[n++] = 256;
      wsel = ((mbit < 0 ? 0 : mlen < 16 ? 1 : 2) * 256 + c0) * NI;
      wsel2 = (mbit < 0 ? 0 : Math.min(mlen, 31) + 1) * NI;
      let dot = 0, dot2 = 0; for (let i = 0; i < NI; i++) { dot += X[i] * W[wsel + i]; dot2 += X[i] * W2[wsel2 + i]; }
      pm1 = squash(Math.floor(dot / 65536)); pm2 = squash(Math.floor(dot2 / 65536));
      pm = pm1;
      ia = c0 * 33; ib = (((c4 & 0xff) << 8 | c0) & 0xffff) * 33;
      const s = ST[pm] + 2048, lo = s >> 7, w = s & 127;
      ia += lo; ib += lo; pa = (a1[ia] * (128 - w) + a1[ia + 1] * w) >> 11; pb = (a2[ib] * (128 - w) + a2[ib + 1] * w) >> 11; 
      
      let p = (pm * 2 + pa + pb + 2) >> 2; if (p < 1) p = 1; else if (p > 4095) p = 4095;
      return (pr = p);
    }
    
    function update(y) {
      const e1 = ((y << 12) - pm1) * 9, e2 = ((y << 12) - pm2) * 9;
      for (let i = 0; i < NI; i++) { W[wsel + i] += ((X[i] * e1 + 32768) >> 16); W2[wsel2 + i] += ((X[i] * e2 + 32768) >> 16); }
      const g = (y << 16) + (y << 6) - y - y;
      a1[ia] += (g - a1[ia]) >> 6; a1[ia + 1] += (g - a1[ia + 1]) >> 6; a2[ib] += (g - a2[ib]) >> 6; a2[ib + 1] += (g - a2[ib + 1]) >> 6;
      const tgt = y << 16;
      for (let i = 0; i < NC; i++) { const t = T[i], nn = N[i], j = idx[i], k = nn[j]; t[j] += (((tgt - t[j]) * RT[k]) >> 15); if (k < 30) nn[j] = k + 1; }
      { const k = o0n[c0]; o0p[c0] += (((tgt - o0p[c0]) * RT[k]) >> 15); if (k < 60) o0n[c0] = k + 1; }
      if (mbit >= 0) { const hit = mbit === y ? 1 : 0, k = mn[mctx]; mp[mctx] += ((((hit << 16) - mp[mctx]) * RT[k]) >> 15); if (k < 250) mn[mctx] = k + 1; if (!hit) mlen = 0; }
      c0 = (c0 << 1) | y;
      if (c0 >= 256) { const c = c0 & 255; buf[pos++] = c; c8 = (c8 << 8) | (c4 >>> 24); c4 = ((c4 << 8) | c) | 0; c0 = 1; bytectx(); }
    }
    bytectx();
    return { predict, update };
  }

  async function compress(src, onP) {
    const n = src.length, m = Model(n), out = []; let x1 = 0, x2 = 0xFFFFFFFF;
    for (let i = 0; i < n; i++) {
      const c = src[i];
      for (let b = 7; b >= 0; b--) {
        const y = (c >> b) & 1, p = m.predict(), xm = (x1 + Math.floor((x2 - x1) / 4096) * p) >>> 0;
        if (y) x2 = xm; else x1 = (xm + 1) >>> 0;
        m.update(y);
        while (((x1 ^ x2) & 0xff000000) === 0) { out.push(x2 >>> 24); x1 = (x1 << 8) >>> 0; x2 = ((x2 << 8) | 255) >>> 0; }
      }
      if ((i & 0xFFFF) === 0xFFFF && onP) { onP(i / n); await new Promise(r => setTimeout(r, 0)); }
    }
    out.push(x1 >>> 24, (x1 >>> 16) & 255, (x1 >>> 8) & 255, x1 & 255);
    return Uint8Array.from(out);
  }
  async function decompress(src, n, onP) {
    const m = Model(n), out = new Uint8Array(n); let x1 = 0, x2 = 0xFFFFFFFF, x = 0, ip = 0;
    for (let i = 0; i < 4; i++) x = ((x << 8) | (src[ip++] || 0)) >>> 0;
    for (let i = 0; i < n; i++) {
      let c = 0;
      for (let b = 0; b < 8; b++) {
        const p = m.predict(), xm = (x1 + Math.floor((x2 - x1) / 4096) * p) >>> 0, y = x <= xm ? 1 : 0;
        if (y) x2 = xm; else x1 = (xm + 1) >>> 0;
        m.update(y); c = (c << 1) | y;
        while (((x1 ^ x2) & 0xff000000) === 0) { x1 = (x1 << 8) >>> 0; x2 = ((x2 << 8) | 255) >>> 0; x = ((x << 8) | (src[ip++] || 0)) >>> 0; }
      }
      out[i] = c;
      if ((i & 0xFFFF) === 0xFFFF && onP) { onP(i / n); await new Promise(r => setTimeout(r, 0)); }
    }
    return out;
  }
  return { compress, decompress };
})();

const CM2 = (() => {
  const SQ = [1,2,3,6,10,16,27,45,73,120,194,310,488,747,1101,1546,2047,2549,2994,3348,3607,3785,3901,3975,4022,4050,4068,4079,4085,4089,4092,4093,4094];
  const squash = d => { if (d > 2047) return 4095; if (d < -2047) return 0; const w = d & 127, i = (d >> 7) + 16; return (SQ[i] * (128 - w) + SQ[i + 1] * w + 64) >> 7; };
  const ST = new Int16Array(4096);
  for (let x = -2047, pi = 0; x <= 2047; x++) { const v = squash(x); for (let i = pi; i <= v; i++) ST[i] = x; pi = v + 1; }
  const RT = new Int32Array(256); for (let i = 0; i < 256; i++) RT[i] = Math.floor(32768 / (i + 1.6));
  const NC = 14, NI = NC * 2 + 3;
  function Model(len) {
    let bits = 16; while (bits < 24 && (1 << bits) < len * 8) bits++;
    const SH = 32 - bits, T = [], N = [];
    for (let i = 0; i < NC; i++) { T.push(new Uint16Array(1 << bits).fill(32768)); N.push(new Uint8Array(1 << bits)); }
    const o0p = new Uint16Array(256).fill(32768), o0n = new Uint8Array(256);
    const buf = new Uint8Array(len + 8), MB = Math.min(22, bits + 1), MT = new Int32Array(1 << MB);
    const W = new Int32Array(3 * 256 * NI).fill(7000), W2 = new Int32Array(40 * NI).fill(7000), X = new Int32Array(NI), idx = new Int32Array(NC), H = new Int32Array(NC);
    const W3 = new Int32Array(256 * NI).fill(7000), FW = new Int32Array(256 * 4).fill(21845); let pm3 = 2048, wsel3 = 0, fsel = 0, pf = 2048, f1 = 0, f2 = 0, f3 = 0;
    const mp = new Uint16Array(64).fill(49152), mn = new Uint8Array(64);
    const a1 = new Uint16Array(256 * 33), a2 = new Uint16Array(65536 * 33);
    for (let i = 0; i < 33; i++) { const v = squash((i - 16) * 128) * 16; for (let j = 0; j < 256; j++) a1[j * 33 + i] = v; for (let j = 0; j < 65536; j++) a2[j * 33 + i] = v; }
    let tagH = 0, attH = 0, inTag = 0, inQ = 0, stg = 0, pword = 0, tok = 0, ptok = 0, c0 = 1, pos = 0, wsel2 = 0, pm1 = 2048, pm2 = 2048, c4 = 0, c8 = 0, word = 0, mptr = 0, mlen = 0, mbit = -1, mctx = 0, wsel = 0, pr = 2048, pm = 2048, pa = 0, pb = 0, ia = 0, ib = 0, lim = 255;
    function bytectx() {
      const c = buf[pos - 1];
      if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c >= 128) word = Math.imul(word + c + 1, 0x2F0B4A27) | 0; else { if (word) pword = word; word = 0; }
      H[0] = Math.imul(c4 & 0xff, 0x9E3779B1) + 1;
      H[1] = Math.imul(c4 & 0xffff, 0x85EBCA6B) + 2;
      H[2] = Math.imul(c4 & 0xffffff, 0xC2B2AE35) + 3;
      H[3] = Math.imul(c4, 0x27D4EB2F) + 4;
      H[4] = Math.imul(Math.imul(c4, 0x165667B1) ^ Math.imul(c8 & 0xffff, 0x9E3779B1), 0x85EBCA6B) + 5;
      H[5] = Math.imul(word, 0xD2511F53) + 6;
      H[6] = Math.imul(Math.imul(word, 0x2545F491) ^ Math.imul(c4 >>> 24 | 0, 0x9E3779B1), 0xC2B2AE35) + 7;
      H[7] = Math.imul(Math.imul(c4, 0x1B873593) ^ Math.imul(buf[pos - 5] || 0, 0x9E3779B1), 0x85EBCA6B) + 8;
      if (c === 60 || c === 62 || c === 32 || c === 34 || c === 59 || c === 58 || c === 61 || c === 10) { if (tok) ptok = tok; tok = Math.imul(c + 1, 0x3C6EF372) | 0; } else tok = Math.imul(tok + c + 1, 0x2F0B4A27) | 0;
      H[8] = Math.imul(tok, 0xA54FF53A) + 9;
      H[9] = Math.imul(Math.imul(tok, 0x510E527F) ^ Math.imul(ptok, 0x9B05688C), 0x1F83D9AB) + 10;
      if (c === 60) { inTag = 1; tagH = 0; attH = 0; inQ = 0; stg = 0; }
      else if (inTag) {
        if (inQ) { if (c === inQ) inQ = 0; }
        else if (c === 34 || c === 39) inQ = c;
        else if (c === 62) inTag = 0;
        else if (c === 32) { stg = 1; attH = 0; }
        else if (c !== 61) { if (stg === 0) tagH = Math.imul(tagH + c + 1, 0x2F0B4A27) | 0; else attH = Math.imul(attH + c + 1, 0x2F0B4A27) | 0; }
      }
      H[10] = Math.imul(Math.imul(c4, 0x3D4D51CB) ^ Math.imul(c8, 0x9E3779B1), 0xB5297A4D) + 11;
      H[11] = Math.imul((c4 >>> 8) & 0xffff, 0xCC9E2D51) + 12;
      H[12] = Math.imul(Math.imul(tagH, 0x7FEB352D) ^ Math.imul(attH + (inQ << 8) + (inTag << 16), 0x846CA68B) ^ Math.imul(c4 & 0xff, 0x9E3779B1), 0x85EBCA6B) + 13;
      H[13] = Math.imul(Math.imul(word, 0x1B873593) ^ Math.imul(pword, 0xE6546B64), 0xC2B2AE35) + 14;
      // match model
      if (mlen > 0 && buf[mptr] === c) { mlen++; mptr++; } else mlen = 0;
      if (pos >= 5) {
        const h = (Math.imul(c4, 0x9E3779B1) ^ Math.imul(buf[pos - 5], 0x85EBCA6B)) >>> (32 - MB);
        if (mlen === 0) { const p = MT[h]; if (p > 0) { let l = 0; while (l < 32 && p - 1 - l >= 0 && buf[p - 1 - l] === buf[pos - 1 - l]) l++; if (l >= 5) { mlen = l; mptr = p; } } }
        MT[h] = pos;
      }
    }
    function predict() {
      let n = 0;
      for (let i = 0; i < NC; i++) {
        const j = (Math.imul(H[i] ^ Math.imul(c0, 0x2F0B4A27), 0x9E3779B1) >>> SH); idx[i] = j;
        const pp = T[i][j]; X[n++] = ST[pp >> 4]; X[n++] = N[i][j] === 0 ? 0 : (pp - 32768) >> 5;
      }
      X[n++] = ST[o0p[c0] >> 4];
      mbit = -1; mctx = 0;
      if (mlen > 0 && mptr < pos) {
        const pb8 = buf[mptr] | 256, bc = 32 - Math.clz32(c0) - 1; // bits seen
        if ((pb8 >> (8 - bc)) === c0) { mbit = (pb8 >> (7 - bc)) & 1; mctx = Math.min(mlen, 31) * 2 + (bc === 0 ? 0 : 1); const s = ST[mp[mctx] >> 4]; X[n++] = mbit ? s : -s; } else X[n++] = 0;
      } else X[n++] = 0;
      X[n++] = 256;
      wsel = ((mbit < 0 ? 0 : mlen < 16 ? 1 : 2) * 256 + c0) * NI;
      wsel2 = (mbit < 0 ? 0 : Math.min(mlen, 31) + 1) * NI;
      wsel3 = (c4 & 0xff) * NI; let dot = 0, dot2 = 0, dot3 = 0; for (let i = 0; i < NI; i++) { const xi = X[i]; dot += xi * W[wsel + i]; dot2 += xi * W2[wsel2 + i]; dot3 += xi * W3[wsel3 + i]; }
      f1 = Math.max(-2047, Math.min(2047, Math.floor(dot / 65536))); f2 = Math.max(-2047, Math.min(2047, Math.floor(dot2 / 65536))); f3 = Math.max(-2047, Math.min(2047, Math.floor(dot3 / 65536)));
      pm1 = squash(f1); pm2 = squash(f2); pm3 = squash(f3);
      fsel = (mbit < 0 ? 0 : 1) * 4 * 128 + (c0 & 127) * 4;
      pm = squash(Math.floor((f1 * FW[fsel] + f2 * FW[fsel + 1] + f3 * FW[fsel + 2]) / 65536)); pf = pm;
      ia = c0 * 33; ib = (((c4 & 0xff) << 8 | c0) & 0xffff) * 33;
      const s = ST[pm] + 2048, lo = s >> 7, w = s & 127;
      ia += lo; ib += lo; pa = (a1[ia] * (128 - w) + a1[ia + 1] * w) >> 11; pb = (a2[ib] * (128 - w) + a2[ib + 1] * w) >> 11; 
      
      let p = (pm * 3 + pa + 2) >> 2; if (p < 1) p = 1; else if (p > 4095) p = 4095;
      return (pr = p);
    }
    
    function update(y) {
      const e1 = ((y << 12) - pm1) * 24, e2 = ((y << 12) - pm2) * 24, e3 = ((y << 12) - pm3) * 24, ef = ((y << 12) - pf) * 2;
      FW[fsel] += (f1 * ef + 32768) >> 16; FW[fsel + 1] += (f2 * ef + 32768) >> 16; FW[fsel + 2] += (f3 * ef + 32768) >> 16;
      for (let i = 0; i < NI; i++) { W[wsel + i] += ((X[i] * e1 + 32768) >> 16); W2[wsel2 + i] += ((X[i] * e2 + 32768) >> 16); W3[wsel3 + i] += ((X[i] * e3 + 32768) >> 16); }
      const g = (y << 16) + (y << 6) - y - y;
      a1[ia] += (g - a1[ia]) >> 6; a1[ia + 1] += (g - a1[ia + 1]) >> 6; a2[ib] += (g - a2[ib]) >> 6; a2[ib + 1] += (g - a2[ib + 1]) >> 6;
      const tgt = y << 16;
      for (let i = 0; i < NC; i++) { const t = T[i], nn = N[i], j = idx[i], k = nn[j]; t[j] += (((tgt - t[j]) * RT[k]) >> 15); if (k < 30) nn[j] = k + 1; }
      { const k = o0n[c0]; o0p[c0] += (((tgt - o0p[c0]) * RT[k]) >> 15); if (k < 60) o0n[c0] = k + 1; }
      if (mbit >= 0) { const hit = mbit === y ? 1 : 0, k = mn[mctx]; mp[mctx] += ((((hit << 16) - mp[mctx]) * RT[k]) >> 15); if (k < 250) mn[mctx] = k + 1; if (!hit) mlen = 0; }
      c0 = (c0 << 1) | y;
      if (c0 >= 256) { const c = c0 & 255; buf[pos++] = c; c8 = (c8 << 8) | (c4 >>> 24); c4 = ((c4 << 8) | c) | 0; c0 = 1; bytectx(); }
    }
    bytectx();
    return { predict, update };
  }

  async function compress(src, onP) {
    const n = src.length, m = Model(n), out = []; let x1 = 0, x2 = 0xFFFFFFFF;
    for (let i = 0; i < n; i++) {
      const c = src[i];
      for (let b = 7; b >= 0; b--) {
        const y = (c >> b) & 1, p = m.predict(), xm = (x1 + Math.floor((x2 - x1) / 4096) * p) >>> 0;
        if (y) x2 = xm; else x1 = (xm + 1) >>> 0;
        m.update(y);
        while (((x1 ^ x2) & 0xff000000) === 0) { out.push(x2 >>> 24); x1 = (x1 << 8) >>> 0; x2 = ((x2 << 8) | 255) >>> 0; }
      }
      if ((i & 0xFFFF) === 0xFFFF && onP) { onP(i / n); await new Promise(r => setTimeout(r, 0)); }
    }
    out.push(x1 >>> 24, (x1 >>> 16) & 255, (x1 >>> 8) & 255, x1 & 255);
    return Uint8Array.from(out);
  }
  async function decompress(src, n, onP) {
    const m = Model(n), out = new Uint8Array(n); let x1 = 0, x2 = 0xFFFFFFFF, x = 0, ip = 0;
    for (let i = 0; i < 4; i++) x = ((x << 8) | (src[ip++] || 0)) >>> 0;
    for (let i = 0; i < n; i++) {
      let c = 0;
      for (let b = 0; b < 8; b++) {
        const p = m.predict(), xm = (x1 + Math.floor((x2 - x1) / 4096) * p) >>> 0, y = x <= xm ? 1 : 0;
        if (y) x2 = xm; else x1 = (xm + 1) >>> 0;
        m.update(y); c = (c << 1) | y;
        while (((x1 ^ x2) & 0xff000000) === 0) { x1 = (x1 << 8) >>> 0; x2 = ((x2 << 8) | 255) >>> 0; x = ((x << 8) | (src[ip++] || 0)) >>> 0; }
      }
      out[i] = c;
      if ((i & 0xFFFF) === 0xFFFF && onP) { onP(i / n); await new Promise(r => setTimeout(r, 0)); }
    }
    return out;
  }
  return { compress, decompress };
})();

const USCD = (() => {
  const SK = [['margin','2'],['marginTop','2'],['marginBottom','2'],['marginLeft','2'],['marginRight','2'],['allowMarginOverride',true],
    ['bgType','solid'],['bgColor','#ffffff'],['bgColor2','#e3f0ff'],['angle','135'],['spacing','1.5'],['font','Default'],['zoom',100],['wordSpacing','0'],
    ['watermark',''],['wmColor','#000000'],['wmFontSize','72'],['wmPosition','center'],['wmBold',false],['wmFont',''],
    ['pnEnabled',false],['pnPages',''],['pnStart','1'],['pnPosition','top-center'],['pnFormats',[]],['pnSize','11'],['pnColor','#888888'],['pnHighlight','#ffffff'],
    ['customMarginsEnabled',false],['activeMargins',[]],['customMargins',[]],
    ['scalingEnabled',false],['lazyPagesEnabled',false],['lazyPagesManual',false],['scaleUnit','cm'],['scaleInterval',1],['scaleRulerSize','28'],
    ['awSpellCheck',false],['awWordPred',false],['awAutoAssist',false],['awGrammarCheck',false],['awOffensive',false],['awPlaceholder',false],
    ['editorMode','editing'],['latexCustomColor','#1976d2'],['lockedImageSrcs',[]],['redirPreview',true],['awSentPred',false]];
  const TOP = {title:'t', settings:'s', embeddedFonts:'ef', importedFontLinks:'fl', meta:'m'};
  const J = JSON.stringify;
  const LO = 0xE000, HI = 0xF8FF;
  const yieldUI = () => new Promise(r => setTimeout(r, 0));

  function crc32(b) {
    let t = crc32._t;
    if (!t) { t = crc32._t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } }
    let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = t[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  // escape: PUA range + \0 (separator) + \2 \3 (blob markers)
  const esc = s => s.replace(/[\uE000-\uF8FF\u0000\u0002\u0003]/g, c => '\uE000' + c);
  function b64ToBytes(b64) { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function bytesToB64(u) { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
  // tags are split into name + attribute pieces so repeated style="…"/class="…" dedupe across different tags
  function tokenize(s) {
    const out = [], re = /<[^>]*>|[^<]+|</g; let m;
    while ((m = re.exec(s))) {
      const t = m[0];
      if (t[0] === '<') { if (t.length > 12) for (const x of t.match(/<[\w!\/-]*|\s+[^\s=>]+(?:=(?:"[^"]*"|'[^']*'|[^\s>]*))?|[\s\S]/g)) out.push(x); else out.push(t); }
      else if (t.length < 60) out.push(t);
      else for (const x of (t.match(/[^.!?\n]+[.!?]*\s*|[.!?\n]+\s*/g) || [t])) out.push(x);
    }
    return out;
  }
  function decStr(s, dict, blobStr) {
    const parts = []; let st = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c === 2) {
        const j = s.indexOf('\u0003', i); parts.push(s.slice(st, i)); parts.push(blobStr(parseInt(s.slice(i + 1, j), 36))); i = j; st = j + 1;
      } else if (c >= LO && c <= HI) {
        parts.push(s.slice(st, i));
        if (c === LO) { parts.push(s[i + 1]); i++; } else parts.push(dict[c - LO - 1]);
        st = i + 1;
      }
    }
    parts.push(s.slice(st)); return parts.join('');
  }
  async function streamBytes(bytes, Ctor, fmt) {
    const s = new Blob([bytes]).stream().pipeThrough(new Ctor(fmt));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }

  function pack(data) {
    const o = {}, blobs = [], bidx = new Map();
    const extract = str => str.replace(/data:([\w.+\/-]+);base64,([A-Za-z0-9+\/]+={0,2})/g, (m, mime, b64) => {
      if (b64.length < 64) return m;
      const key = mime + '|' + b64; let id = bidx.get(key);
      if (id === undefined) {
        let u; try { u = b64ToBytes(b64); if (bytesToB64(u) !== b64) return m; } catch (_) { return m; }
        id = blobs.length; blobs.push({ mime, u }); bidx.set(key, id);
      }
      return '\u0002' + id.toString(36) + '\u0003';
    });
    const prep = s => extract(esc(s));
    if (data.title) o.t = data.title;
    const s = {}, src = data.settings || {};
    SK.forEach(([k, d], i) => { if (k in src && J(src[k]) !== J(d)) s[i.toString(36)] = src[k]; });
    const known = new Set(SK.map(x => x[0]));
    Object.keys(src).forEach(k => { if (!known.has(k) && src[k] !== undefined) s['~' + k] = src[k]; });
    if (Object.keys(s).length) o.s = s;
    if (data.embeddedFonts) {
      const ef = {};
      Object.entries(data.embeddedFonts).forEach(([n, v]) => ef[n] = (v && v.type === 'file' && Object.keys(v).length === 2 && typeof v.data === 'string') ? prep(v.data) : v);
      o.ef = ef;
    }
    if (data.importedFontLinks && data.importedFontLinks.length) o.fl = data.importedFontLinks;
    const m = data.meta || {}, mo = {};
    if (m.exportedAt) { const ms = Date.parse(m.exportedAt); mo.ea = (!isNaN(ms) && new Date(ms).toISOString() === m.exportedAt) ? ms.toString(36) : m.exportedAt; }
    if (m.version && m.version !== '3.1') mo.v = m.version;
    if (m.app && m.app !== 'Sugarcane Editor') mo.a = m.app;
    if (m.pageCount !== undefined && m.pageCount !== data.pages.length) mo.pc = m.pageCount;
    if (m.lastLoaded !== undefined) mo.ll = m.lastLoaded;
    if (m.lockImages) mo.li = 1;
    Object.keys(m).forEach(k => { if (!['exportedAt','version','app','pageCount','lastLoaded','lockImages'].includes(k)) mo['~' + k] = m[k]; });
    if (Object.keys(mo).length) o.m = mo;
    Object.keys(data).forEach(k => { if (!(k in TOP) && !['pages','headers','footers'].includes(k) && data[k] !== undefined) o['~' + k] = data[k]; });

    const heads = data.headers || [], foots = data.footers || [];
    const all = [...data.pages, ...heads, ...foots].map(prep);
    const toks = all.map(tokenize), cnt = new Map();
    toks.forEach(a => a.forEach(t => cnt.set(t, (cnt.get(t) || 0) + 1)));
    const cands = [];
    cnt.forEach((c, t) => { if (c > 1) { const sv = (t.length - 1) * c - (t.length + 1); if (sv > 0) cands.push([t, sv]); } });
    cands.sort((a, b) => b[1] - a[1]);
    const list = []; // CM models repeats itself; a dictionary only hurts it (~3.5% bigger)
    const map = new Map(list.map((t, i) => [t, String.fromCharCode(LO + 1 + i)]));
    const enc = toks.map(a => a.map(t => map.get(t) || t).join(''));
    const np = data.pages.length, nh = heads.length;
    o.d = list;
    o.p = enc.slice(0, np);
    const h = enc.slice(np, np + nh), f = enc.slice(np + nh);
    if (h.some(x => x)) o.h = h; else if (nh) o.hn = nh;
    if (f.some(x => x)) o.f = f; else if (foots.length) o.fn = foots.length;
    return { o, blobs };
  }

  async function unpack(o, onProgress, blobs) {
    const bc = [];
    const blobStr = i => bc[i] !== undefined ? bc[i] : (bc[i] = 'data:' + blobs[i].mime + ';base64,' + bytesToB64(blobs[i].u));
    const dict = (o.d || []).map(e => decStr(e, [], blobStr));
    const total = (o.p || []).reduce((a, x) => a + x.length, 0) + (o.h || []).reduce((a, x) => a + x.length, 0) + (o.f || []).reduce((a, x) => a + x.length, 0) || 1;
    let done = 0, last = performance.now();
    const dec = async arr => {
      const out = [];
      for (const s of arr) {
        out.push(decStr(s, dict, blobStr)); done += s.length;
        if (performance.now() - last > 30) { last = performance.now(); onProgress && onProgress(done / total); await yieldUI(); }
      }
      return out;
    };
    const pages = await dec(o.p || []);
    const headers = o.h ? await dec(o.h) : Array(o.hn || 0).fill('');
    const footers = o.f ? await dec(o.f) : Array(o.fn || 0).fill('');
    onProgress && onProgress(1);
    const settings = {};
    SK.forEach(([k, d]) => settings[k] = JSON.parse(J(d)));
    const sv = o.s || {};
    Object.keys(sv).forEach(k => { if (k[0] === '~') settings[k.slice(1)] = sv[k]; else { const e = SK[parseInt(k, 36)]; if (e) settings[e[0]] = sv[k]; } });
    const m = o.m || {};
    const meta = { exportedAt: m.ea ? (/^[0-9a-z]+$/.test(m.ea) && !/T/.test(m.ea) ? new Date(parseInt(m.ea, 36)).toISOString() : m.ea) : undefined,
      version: m.v || '3.1', app: m.a || 'Sugarcane Editor', pageCount: m.pc !== undefined ? m.pc : pages.length };
    if (m.ll !== undefined) meta.lastLoaded = m.ll;
    if (m.li) meta.lockImages = true;
    Object.keys(m).forEach(k => { if (k[0] === '~') meta[k.slice(1)] = m[k]; });
    const data = { title: o.t || '', settings, pages, headers, footers, meta };
    if (o.ef) { data.embeddedFonts = {}; Object.entries(o.ef).forEach(([n, v]) => data.embeddedFonts[n] = typeof v === 'string' ? { type: 'file', data: decStr(v, dict, blobStr) } : v); }
    if (o.fl) data.importedFontLinks = o.fl;
    Object.keys(o).forEach(k => { if (k[0] === '~') data[k.slice(1)] = o[k]; });
    return data;
  }

  const u32 = n => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b; };
  function serialize(o, blobs) {
    const nd = (o.d || []).length, np = o.p.length, nh = o.h ? o.h.length : 0, nf = o.f ? o.f.length : 0;
    const text = [...(o.d || []), ...o.p, ...(o.h || []), ...(o.f || [])].join('\u0000');
    const meta = {}; Object.keys(o).forEach(k => { if (!['d','p','h','f'].includes(k)) meta[k] = o[k]; });
    meta.n = [nd, np, nh, nf]; meta.b = blobs.map(b => [b.mime, b.u.length]);
    const mb = new TextEncoder().encode(J(meta)), tb = new TextEncoder().encode(text);
    const parts = [u32(mb.length), mb, u32(tb.length), tb, ...blobs.map(b => b.u)];
    const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let off = 0;
    parts.forEach(p => { out.set(p, off); off += p.length; });
    return out;
  }
  function deserialize(body) {
    const dv = new DataView(body.buffer, body.byteOffset, body.length), td = new TextDecoder();
    const ml = dv.getUint32(0), meta = JSON.parse(td.decode(body.subarray(4, 4 + ml)));
    const tl = dv.getUint32(4 + ml), arr = td.decode(body.subarray(8 + ml, 8 + ml + tl)).split('\u0000');
    let off = 8 + ml + tl; const blobs = meta.b.map(([mime, len]) => { const u = body.subarray(off, off + len); off += len; return { mime, u }; });
    const [nd, np, nh, nf] = meta.n; delete meta.n; delete meta.b;
    let i = 0; meta.d = arr.slice(i, i += nd); meta.p = arr.slice(i, i += np);
    if (nh) meta.h = arr.slice(i, i += nh); if (nf) meta.f = arr.slice(i, i += nf);
    return { o: meta, blobs };
  }

  async function encode(data, onProgress) {
    const P = (p, t) => onProgress && onProgress(p, t);
    P(0.1, 'Extracting images & fonts…'); await yieldUI();
    P(0.3, 'Finding repeated snippets…'); await yieldUI();
    const { o, blobs } = pack(data);
    P(0.5, 'Verifying round-trip…'); await yieldUI();
    const back = await unpack(o, null, blobs);
    const same = back.pages.every((p, i) => p === data.pages[i]) && (data.headers || []).every((p, i) => p === back.headers[i]) && (data.footers || []).every((p, i) => p === back.footers[i]) &&
      (!data.embeddedFonts || J(back.embeddedFonts) === J(data.embeddedFonts));
    if (!same) throw new Error('uSCD verification failed — nothing exported');
    P(0.7, 'Deflating…'); await yieldUI();
    const raw = serialize(o, blobs);
    let body = raw, flags = 0, ver = 2;
    if (typeof CompressionStream !== 'undefined') {
      try { const z = await streamBytes(raw, CompressionStream, 'deflate-raw'); if (z.length < raw.length) { body = z; flags = 1; } } catch (_) {}
    }
    // v3: context-mixing on text part (~25% smaller than deflate), deflate on binary tail
    try {
      const hl = headLen(raw), isP = m => /png|jpe?g|webp|gif|avif|heic|woff|video|audio|zip|mp4|webm/i.test(m);
      if (hl < 48e6) {
        const cmP = [raw.subarray(0, hl)], stP = []; let off = hl;
        blobs.forEach(bl => { const seg = raw.subarray(off, off + bl.u.length); off += bl.u.length; (isP(bl.mime) ? stP : cmP).push(seg); });
        const cat = ps => { const r = new Uint8Array(ps.reduce((x, q) => x + q.length, 0)); let o2 = 0; ps.forEach(q => { r.set(q, o2); o2 += q.length; }); return r; };
        const cmRaw = cat(cmP); let tail = cat(stP), tf = 0;
        const cmb = await CM2.compress(cmRaw, f => P(0.72 + f * 0.25, 'Squeezing…'));
        if (tail.length && typeof CompressionStream !== 'undefined') { try { const z = await streamBytes(tail, CompressionStream, 'deflate-raw'); if (z.length < tail.length) { tail = z; tf = 1; } } catch (_) {} }
        const v3 = new Uint8Array(9 + cmb.length + tail.length), d3 = new DataView(v3.buffer);
        d3.setUint32(0, cmRaw.length); v3[4] = tf; d3.setUint32(5, cmb.length); v3.set(cmb, 9); v3.set(tail, 9 + cmb.length);
        if (v3.length < body.length) {
          let ok = true;
          if (cmRaw.length < 6e6) { const back = await CM2.decompress(cmb, cmRaw.length); ok = crc32(back) === crc32(cmRaw); }
          if (ok) { body = v3; flags = 6; ver = 4; }
        }
      }
    } catch (_) {}
    const out = new Uint8Array(14 + body.length), dv = new DataView(out.buffer);
    out.set([0x55, 0x53, 0x43, 0x44, ver, flags], 0);
    dv.setUint32(6, crc32(raw)); dv.setUint32(10, raw.length);
    out.set(body, 14);
    P(1, 'Done');
    return out;
  }
  function headLen(raw) { const dv = new DataView(raw.buffer, raw.byteOffset, raw.length), ml = dv.getUint32(0); return 8 + ml + dv.getUint32(4 + ml); }

  async function decode(buf, onStage) {
    const b = new Uint8Array(buf);
    if (b.length < 14 || b[0] !== 0x55 || b[1] !== 0x53 || b[2] !== 0x43 || b[3] !== 0x44) throw new Error('Not a valid uSCD file');
    if (b[4] > 4) throw new Error('uSCD format v' + b[4] + ' is newer than this editor supports');
    const flags = b[5], dv = new DataView(b.buffer, b.byteOffset), crc = dv.getUint32(6), rawLen = dv.getUint32(10);
    let body = b.subarray(14);
    if (flags & 2) {
      const d3 = new DataView(body.buffer, body.byteOffset), hl0 = d3.getUint32(0), tf = body[4], cl = d3.getUint32(5);
      onStage && onStage('Unsqueezing…');
      const head = await (b[4] >= 4 ? CM2 : CM).decompress(body.subarray(9, 9 + cl), hl0, f => onStage && onStage('Unsqueezing… ' + Math.round(f * 100) + '%'));
      let tail = body.subarray(9 + cl);
      if (tf) tail = await streamBytes(tail, DecompressionStream, 'deflate-raw');
      if (flags & 4) {
        const isP = m => /png|jpe?g|webp|gif|avif|heic|woff|video|audio|zip|mp4|webm/i.test(m);
        const hl = headLen(head), dh = new DataView(head.buffer, head.byteOffset, head.length), ml = dh.getUint32(0);
        const meta = JSON.parse(new TextDecoder().decode(head.subarray(4, 4 + ml)));
        const parts = [head.subarray(0, hl)]; let cp = hl, sp = 0;
        meta.b.forEach(([mime, len]) => { if (isP(mime)) { parts.push(tail.subarray(sp, sp + len)); sp += len; } else { parts.push(head.subarray(cp, cp + len)); cp += len; } });
        body = new Uint8Array(parts.reduce((x, q) => x + q.length, 0)); let o2 = 0; parts.forEach(q => { body.set(q, o2); o2 += q.length; });
      } else { body = new Uint8Array(hl0 + tail.length); body.set(head, 0); body.set(tail, hl0); }
    } else if (flags & 1) {
      if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot decompress uSCD files');
      onStage && onStage('Inflating…'); body = await streamBytes(body, DecompressionStream, 'deflate-raw');
    }
    if (body.length !== rawLen || crc32(body) !== crc) throw new Error('uSCD file is corrupted (integrity check failed)');
    if (b[4] === 1) return { o: JSON.parse(new TextDecoder().decode(body)), blobs: [], rawLen, packedLen: b.length, flags };
    const { o, blobs } = deserialize(body);
    return { o, blobs, rawLen, packedLen: b.length, flags };
  }
  return { encode, decode, unpack, pack };
})();

function _uscdProgUI(label, pct) {
  let el = document.getElementById('uscdExpProg');
  if (!el) {
    el = document.createElement('div'); el.id = 'uscdExpProg';
    el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:100000;background:#222;color:#fff;padding:12px 16px;border-radius:12px;font:13px system-ui,sans-serif;min-width:240px;box-shadow:0 6px 24px rgba(0,0,0,.35)';
    el.innerHTML = '<div id="uscdExpLbl" style="margin-bottom:8px"></div><div style="height:6px;background:#555;border-radius:3px;overflow:hidden"><div id="uscdExpFill" style="height:100%;width:0;background:hsl(calc(122.4 * var(--sc-hk,1) + var(--sc-rb,0)) calc(39.4% * var(--sc-rs,1)) calc(49.2% + var(--sc-rl,0%)));transition:width .15s"></div></div>';
    document.body.appendChild(el);
  }
  document.getElementById('uscdExpLbl').textContent = 'uSCD: ' + label;
  document.getElementById('uscdExpFill').style.width = Math.round(pct * 100) + '%';
  if (pct >= 1) setTimeout(() => el.remove(), 600);
}

async function exportUSCD() {
  closeMdl('exportMdl');
  if (!_scGate('exportUSCD')) return;
  try {
    lazyHydrateAll(false);
    _uscdProgUI('Collecting…', 0.02);
    const quality = EXP.scdQuality / 100;
    const lockImages = !!(document.getElementById('scdLockImages') && document.getElementById('scdLockImages').checked);
    const data = collectData();
    data.meta.lockImages = lockImages;
    if (quality < 1) {
      data.pages = await Promise.all(data.pages.map(async pageHtml => {
        const div = document.createElement('div'); div.innerHTML = pageHtml;
        for (const img of [...div.querySelectorAll('img')]) { try { img.src = await compressImgToDataUrl(img.src, quality); } catch (e) {} }
        return div.innerHTML;
      }));
    }
    const bytes = await USCD.encode(data, (p, t) => _uscdProgUI(t, p));
    dlBlob(new Blob([bytes], { type: 'application/x-sugarcane-uscd' }), safeFile(getTitle()) + '.uscd');
    const full = new Blob([J0(data)]).size;
    showToast('Exported .uscd — ' + Math.round(bytes.length / 1024) + ' KB (' + Math.round(100 - bytes.length / full * 100) + '% smaller than .scd)', 'success');
  } catch (err) { _uscdProgUI('Failed', 1); showToast('uSCD export failed: ' + err.message, 'error'); }
}
function J0(d) { return JSON.stringify(d, null, 2); }

/* ── uSCD import screen ── */
async function handleUSCDImport(file) {
  const status = document.getElementById('uscdStatus'), fill = document.getElementById('uscdFill'), panel = document.getElementById('uscdPanel'), det = document.getElementById('uscdDetails');
  document.getElementById('importDZ').style.display = 'none';
  panel.style.display = 'block'; fill.style.background = 'var(--ui-accent)'; fill.style.width = '5%';
  document.getElementById('uscdName').textContent = file.name;
  det.innerHTML = '';
  const row = (k, v) => { det.insertAdjacentHTML('beforeend', '<div style="color:#888">' + k + '</div><div id="" style="font-weight:500;word-break:break-all">' + String(v).replace(/</g, '&lt;') + '</div>'); };
  const kb = n => n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : Math.round(n / 1024 * 10) / 10 + ' KB';
  try {
    status.style.color = 'var(--ui-link)'; status.textContent = 'Reading file…';
    const buf = await file.arrayBuffer(); await delay(0);
    fill.style.width = '15%'; status.textContent = 'Decompressing & verifying…';
    const { o, blobs, rawLen, packedLen, flags } = await USCD.decode(buf, t => { status.textContent = t; });
    fill.style.width = '30%';
    const nPages = (o.p || []).length;
    row('Title', o.t || '(untitled)'); row('File size', kb(packedLen));
    row('Compression', (flags & 2) ? 'Context mixing (lossless)' : (flags & 1) ? 'Deflate + snippets' : 'Snippets only'); row('Packed payload', kb(rawLen));
    row('Pages', nPages); row('Snippet dictionary', (o.d || []).length + ' entries');
    row('Embedded fonts', o.ef ? Object.keys(o.ef).length : 0); row('Extracted images/fonts', blobs.length);
    if (o.m && o.m.ea) { try { row('Exported', new Date(parseInt(o.m.ea, 36)).toLocaleString()); } catch (_) {} }
    row('Integrity', '✓ checksum OK');
    status.textContent = 'Translating…';
    const data = await USCD.unpack(o, p => { fill.style.width = (30 + p * 60) + '%'; status.textContent = 'Translating… ' + Math.round(p * 100) + '%'; }, blobs);
    if (!data.pages || !data.pages.length) throw new Error('Not a valid uSCD document');
    row('Expands to', kb(new Blob([JSON.stringify(data)]).size));
    fill.style.width = '95%'; status.textContent = 'Loading…';
    const ip = document.getElementById('importProg'); ip.style.display = 'block'; document.getElementById('importFill').style.width = '90%';
    if (isLegacyFile(data)) {
      _pendingImport = { data, file }; panel.style.display = 'none'; ip.style.display = 'none'; status.textContent = ''; showImportChoice(file); return;
    }
    await finishImport(data, file, false);
    panel.style.display = 'none';
  } catch (err) {
    fill.style.background = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; fill.style.width = '100%';
    status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Error: ' + err.message;
  }
}

function exportTXTWithOpts() {
  lazyHydrateAll(false);
  const isMd = EXP.txtFmt === 'md';
  if (isMd) {
    // Convert HTML to basic Markdown
    const parts = [...document.querySelectorAll('#editorArea .page-content')].map(p => htmlToMarkdown(p));
    dlBlob(new Blob([parts.join('\n\n---\n\n')], {type:'text/markdown;charset=utf-8'}), safeFile(getTitle()) + '.md');
    showToast('Exported as .md', 'success');
  } else {
    exportTXT();
  }
}

function htmlToMarkdown(el) {
  // Basic HTML-to-Markdown converter
  let md = '';
  const processNode = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    const tag = node.tagName ? node.tagName.toLowerCase() : '';
    const inner = [...node.childNodes].map(processNode).join('');
    switch(tag) {
      case 'h1': return `# ${inner}\n\n`;
      case 'h2': return `## ${inner}\n\n`;
      case 'h3': return `### ${inner}\n\n`;
      case 'h4': return `#### ${inner}\n\n`;
      case 'h5': return `##### ${inner}\n\n`;
      case 'h6': return `###### ${inner}\n\n`;
      case 'p': return `${inner}\n\n`;
      case 'br': return '\n';
      case 'strong': case 'b': return `**${inner}**`;
      case 'em': case 'i': return `*${inner}*`;
      case 'u': return `<u>${inner}</u>`;
      case 's': case 'strike': return `~~${inner}~~`;
      case 'a': return `[${inner}](${node.href || ''})`;
      case 'img': return `![${node.alt || ''}](${node.src || ''})`;
      case 'ul': return inner + '\n';
      case 'ol': return inner + '\n';
      case 'li': return `- ${inner}\n`;
      case 'blockquote': return inner.split('\n').map(l => `> ${l}`).join('\n') + '\n\n';
      case 'pre': case 'code': return `\`\`\`\n${inner}\n\`\`\`\n\n`;
      case 'hr': return '\n---\n\n';
      case 'table': return inner + '\n\n';
      case 'tr': return '| ' + inner.trim().replace(/\|$/, '') + '\n';
      case 'td': case 'th': return `${inner} | `;
      default: return inner;
    }
  };
  return [...el.childNodes].map(processNode).join('').trim();
}

async function exportImgWithOpts() {
  lazyHydrateAll(false);
  if (!_scGate('exportImgWithOpts')) return;
  const fmt = EXP.jpgFmt;
  const bundleEl = document.getElementById('jpgBundle');
  const bundle = bundleEl ? bundleEl.checked : !!EXP.jpgBundle;
  const mimeMap = {jpg:'image/jpeg', png:'image/png', webp:'image/webp'};
  const extMap  = {jpg:'jpg', png:'png', webp:'webp'};
  const mime = mimeMap[fmt] || 'image/jpeg';
  const ext  = extMap[fmt] || 'jpg';
  const quality = fmt === 'png' ? 1 : 0.92;

  let pages = [...document.querySelectorAll('#editorArea .page')];
  if (Array.isArray(S.exportPageFilter)) pages = pages.filter((_, idx) => S.exportPageFilter.includes(idx + 1));
  const title = safeFile(getTitle());
  const origZ = S.zoom; S.zoom = 100; applyZoom();
  hideRulersForExport();
  await delay(120);

  const blobs = [];
  for (let i = 0; i < pages.length; i++) {
    const clone = pages[i].cloneNode(true);
    clone.style.cssText += ';position:absolute;left:-9999px;top:0';
    document.body.appendChild(clone);
    try {
      await delay(80);
      const canvas = await h2c(clone, {scale:3,useCORS:true,allowTaint:true,backgroundColor:'#fff',logging:false});
      const blob = await new Promise(res => canvas.toBlob(res, mime, quality));
      blobs.push({blob, name: `${title}_page${i+1}.${ext}`});
      await delay(50);
    } finally {
      // Always detach the off-screen clone, even if html2canvas throws —
      // otherwise a failed render permanently orphans a full .page clone
      // in document.body, which every unscoped page-selector (including
      // the .scd exporter) will then count as a real, extra page.
      clone.remove();
    }
  }
  S.zoom = origZ; applyZoom();
  restoreRulersAfterExport();

  if (S.exportSilent) {
    S.lastImgExport = {blobs, bundle, ext, title};
    return;
  }

  if (bundle && blobs.length > 1) {
    // Bundle as ZIP using JSZip if available, else fall back to one-by-one
    if (window.JSZip) {
      const zip = new JSZip();
      blobs.forEach(({blob, name}) => zip.file(name, blob));
      const zipBlob = await zip.generateAsync({type:'blob'});
      dlBlob(zipBlob, title + '_pages.zip');
      showToast(`${blobs.length} pages bundled as ZIP`, 'success');
    } else {
      // No JSZip — download individually
      for (const {blob, name} of blobs) { dlBlob(blob, name); await delay(50); }
      showToast(`${blobs.length} ${ext.toUpperCase()} file(s) downloaded`, 'success');
    }
  } else {
    for (const {blob, name} of blobs) { dlBlob(blob, name); await delay(50); }
    showToast(`${blobs.length} ${ext.toUpperCase()} file(s) downloaded`, 'success');
  }
}


/* ═══════════════════════════════════════════════════════
   PAGE SCALING RULERS
═══════════════════════════════════════════════════════ */
const SCALE_STATE = {
  enabled: false,
  unit: 'cm',       // 'cm'|'mm'|'inch'|'px'
  interval: 1,      // tick interval in selected unit
  rulerSize: 28,    // ruler width/height in px
};

// Page size, per page. A page keeps its own size in --pg-w / --pg-h (cm) on the .page element; no variables = A4 portrait.
const PG_SIZES = {
  a3: ['A3', 29.7, 42], a4: ['A4', 21, 29.7], a5: ['A5', 14.8, 21], a6: ['A6', 10.5, 14.8], b5: ['B5', 17.6, 25],
  letter: ['Letter', 21.59, 27.94], legal: ['Legal', 21.59, 35.56], tabloid: ['Tabloid', 27.94, 43.18], executive: ['Executive', 18.41, 26.67],
  custom: ['Custom', 0, 0]
};
const PG_PX = 37.7953;
const PGUI = { sel: null, q: '' };
function pgOf(el) {
  var st = el && el.style, w = st ? parseFloat(st.getPropertyValue('--pg-w')) : 0, h = st ? parseFloat(st.getPropertyValue('--pg-h')) : 0;
  if (!(w > 0) || !(h > 0)) return { key: 'a4', orient: 'portrait', w: 21, h: 29.7 };
  var key = (el.dataset && el.dataset.pgKey) || 'custom';
  if (!PG_SIZES[key]) key = 'custom';
  return { key: key, orient: w > h ? 'landscape' : 'portrait', w: w, h: h };
}
const pgPdfFormat = d => [Math.min(d.w, d.h) * 10, Math.max(d.w, d.h) * 10];
function pgCompute(key, orient, cw, ch) {
  if (!PG_SIZES[key]) key = 'a4';
  var w, h;
  if (key === 'custom') {
    w = Math.min(100, Math.max(5, parseFloat(cw) || 21)); h = Math.min(100, Math.max(5, parseFloat(ch) || 29.7));
    orient = w > h ? 'landscape' : 'portrait';
  } else {
    orient = orient === 'landscape' ? 'landscape' : 'portrait';
    w = PG_SIZES[key][1]; h = PG_SIZES[key][2];
    if (orient === 'landscape') { var t = w; w = h; h = t; }
  }
  return { key: key, orient: orient, w: Math.round(w * 100) / 100, h: Math.round(h * 100) / 100 };
}
function pgApplyEl(el, d) {
  if (!el) return;
  if (!d || (d.key === 'a4' && d.orient === 'portrait')) { el.style.removeProperty('--pg-w'); el.style.removeProperty('--pg-h'); delete el.dataset.pgKey; if (!el.getAttribute('style')) el.removeAttribute('style'); return; }
  el.style.setProperty('--pg-w', d.w + 'cm'); el.style.setProperty('--pg-h', d.h + 'cm'); el.dataset.pgKey = d.key;
}
function pgInherit(page, ref) { if (page && ref) pgApplyEl(page, pgOf(ref)); }
const pgAllPages = () => [...document.querySelectorAll('#editorArea .page')];
function pgTargets() {
  var all = pgAllPages(), el = document.getElementById('pgPages');
  return [...parseCmargPages(el ? el.value : 'all', all.length)].sort((a, b) => a - b).map(n => all[n - 1]).filter(Boolean);
}
function pgLabel(d) { return d.key === 'custom' ? d.w + ' \u00d7 ' + d.h + ' cm' : PG_SIZES[d.key][0] + (d.orient === 'landscape' ? ' Landscape' : ''); }
function pgRuns(onlyCustomised) {
  var runs = [];
  pgAllPages().forEach(function (p, i) {
    var d = pgOf(p), l = pgLabel(d), r = runs[runs.length - 1];
    if (r && r.l === l) r.to = i + 1; else runs.push({ l: l, d: d, from: i + 1, to: i + 1 });
  });
  return onlyCustomised ? runs.filter(function (r) { return !(r.d.key === 'a4' && r.d.orient === 'portrait'); }) : runs;
}
function pgSummaryText() {
  var runs = pgRuns(false);
  if (runs.length <= 1) return runs.length ? runs[0].l : '';
  return runs.map(function (r) { return (r.from === r.to ? 'p. ' + r.from : 'pp. ' + r.from + '\u2013' + r.to) + ': ' + r.l; }).join(' \u00b7 ');
}
function pgItems() {
  var out = [];
  ['a4', 'a3', 'a5', 'a6', 'b5', 'letter', 'legal', 'tabloid', 'executive'].forEach(function (k) {
    ['portrait', 'landscape'].forEach(function (o) {
      var d = pgCompute(k, o);
      out.push({ id: k + '-' + o[0], key: k, orient: o, name: PG_SIZES[k][0] + (o === 'landscape' ? ' Landscape' : ''), sub: d.w + ' \u00d7 ' + d.h + ' cm', w: d.w, h: d.h });
    });
  });
  return out;
}
function pgThumb(w, h) {
  var s = Math.min(22 / w, 30 / h), rw = w * s, rh = h * s;
  return '<svg viewBox="0 0 28 36" xmlns="http://www.w3.org/2000/svg"><rect x="' + ((28 - rw) / 2).toFixed(1) + '" y="' + ((36 - rh) / 2).toFixed(1) + '" width="' + rw.toFixed(1) + '" height="' + rh.toFixed(1) + '" rx="1" fill="#e8f0f8" stroke="#8aa4bd" stroke-width="1"/></svg>';
}
function pgFilter(q) { PGUI.q = q || ''; pgRenderList(); }
function pgRenderList() {
  var list = document.getElementById('pgList'); if (!list) return;
  var lq = PGUI.q.toLowerCase(), items = pgItems().filter(function (m) { return !lq || (m.name + ' ' + m.sub + ' ' + m.key).toLowerCase().indexOf(lq) > -1; });
  var showCustom = !lq || 'custom size'.indexOf(lq) > -1;
  list.innerHTML = '';
  items.forEach(function (m) {
    var div = document.createElement('div');
    div.className = 'cmarg-item' + (PGUI.sel === m.id ? ' selected' : '');
    div.innerHTML = '<div class="cmarg-item-thumb">' + pgThumb(m.w, m.h) + '</div><div class="cmarg-item-info"><div class="cmarg-item-name">' + esc(m.name) + '</div><div class="cmarg-item-id">' + esc(m.sub) + '</div></div><span class="material-symbols-outlined cmarg-item-check">check_circle</span>';
    div.onclick = function () { pgSelect(m.id); };
    list.appendChild(div);
  });
  if (showCustom) {
    var c = document.createElement('div');
    c.className = 'cmarg-item' + (PGUI.sel === 'custom' ? ' selected' : '');
    c.innerHTML = '<div class="cmarg-item-thumb" style="display:flex;align-items:center;justify-content:center;"><span class="material-symbols-outlined" style="font-size:18px;color:#aaa">straighten</span></div><div class="cmarg-item-info"><div class="cmarg-item-name">Custom size</div><div class="cmarg-item-id">Enter your own width and height</div></div><span class="material-symbols-outlined cmarg-item-check">check_circle</span>';
    c.onclick = function () { pgSelect('custom'); };
    list.appendChild(c);
  }
  if (!items.length && !showCustom) list.innerHTML = '<div class="cmarg-empty">No page sizes found.</div>';
}
function pgSelect(id) {
  PGUI.sel = id;
  var g = function (x) { return document.getElementById(x); };
  g('pgSelectionRow').style.display = 'block';
  g('pgCustomForm').style.display = id === 'custom' ? 'grid' : 'none';
  if (id === 'custom') { var t = pgTargets()[0], d = t ? pgOf(t) : { w: 21, h: 29.7 }; g('pgCustomW').value = d.w; g('pgCustomH').value = d.h; }
  pgRenderList();
}
function pgRenderActive() {
  var sec = document.getElementById('pgActiveSection'), list = document.getElementById('pgActiveList'); if (!sec || !list) return;
  var runs = pgRuns(true);
  if (!runs.length) { sec.style.display = 'none'; list.innerHTML = ''; return; }
  sec.style.display = 'block'; list.innerHTML = '';
  runs.forEach(function (r) {
    var div = document.createElement('div'); div.className = 'cmarg-active-item';
    div.innerHTML = '<div style="width:18px;height:24px;border:1px solid #ddd;border-radius:2px;overflow:hidden;flex-shrink:0;background:#fff;">' + pgThumb(r.d.w, r.d.h) + '</div><div class="cmarg-active-item-name">' + esc(r.l) + '</div><div class="cmarg-active-pages">pg: ' + (r.from === r.to ? r.from : r.from + '-' + r.to) + '</div><button class="cmarg-remove-btn" title="Back to A4" onclick="pgResetRange(' + r.from + ',' + r.to + ')"><span class="material-symbols-outlined" style="font-size:15px;">close</span></button>';
    list.appendChild(div);
  });
}
function pgRefreshUI() { pgRenderList(); pgRenderActive(); }
function pgAfter() {
  try { applyZoom(); } catch (e) {}
  try { renderPageNumbers(); } catch (e) {}
  try { if (window.mgAfterMargins) window.mgAfterMargins(); } catch (e) {}
  try { if (typeof _isLoadingData === 'undefined' || !_isLoadingData) scheduleAutoSave(); } catch (e) {}
  pgRefreshUI();
}
function setPageSize(key, orient, cw, ch) {
  var T = pgTargets();
  if (!T.length) { try { showToast('No pages match \u2014 check the page numbers', 'error'); } catch (e) {} return; }
  var d = pgCompute(key, orient, cw, ch);
  T.forEach(function (el) { pgApplyEl(el, d); });
  pgAfter();
  try { showToast(pgLabel(d) + ' applied to ' + (T.length === 1 ? 'page ' + (pgAllPages().indexOf(T[0]) + 1) : T.length + ' pages'), 'success'); } catch (e) {}
}
function pgApplyChosen() {
  if (!PGUI.sel) { try { showToast('Select a page size from the list first', 'info'); } catch (e) {} return; }
  if (PGUI.sel === 'custom') { setPageSize('custom', null, document.getElementById('pgCustomW').value, document.getElementById('pgCustomH').value); return; }
  var m = pgItems().find(function (x) { return x.id === PGUI.sel; });
  if (m) setPageSize(m.key, m.orient);
}
function pgResetRange(from, to) {
  var all = pgAllPages();
  for (var i = from; i <= to; i++) pgApplyEl(all[i - 1], null);
  pgAfter();
}
function togglePageSizeExpand() {
  var dd = document.getElementById('pgDropdown'), ch = document.getElementById('pgChevron'), open = dd.classList.contains('open');
  dd.classList.toggle('open', !open); ch.classList.toggle('open', !open);
  if (!open) pgRefreshUI();
}

const UNIT_TO_PX = { cm: 37.7953, mm: 3.77953, inch: 96, px: 1 };
const UNIT_LABELS = { cm: 'cm', mm: 'mm', inch: '″', px: 'px' };

function togglePageScaling(enabled) {
  SCALE_STATE.enabled = enabled;
  const opts = document.getElementById('scaleOptions');
  if (opts) opts.classList.toggle('visible', enabled);
  renderPageRulers();
  renderPageManagerList();
}

/* ═══════════════════════════════════════════════════════
   LAZY PAGES — the super optimizer
   • Browser-native render culling (content-visibility:auto) on every
     page: off-screen pages cost ~nothing to style/layout/paint, yet stay
     in the DOM so find, save, export, collab and undo all keep working.
   • Rulers are built only for pages near the viewport (IntersectionObserver)
   • Pages-panel thumbnails are cloned only when scrolled into view
   • Page indicator uses O(1) math instead of measuring every page
   • Word count is deferred to idle time
   • Auto-enabled once a document passes LAZY.threshold pages
═══════════════════════════════════════════════════════ */
var LAZY = {
  enabled: false,
  manual: false,          // user flipped the switch themselves
  threshold: 50,
  rulerIO: null,
  panelIO: null,
  _checkT: null, _wcT: null, _wcNow: false, _pageH: 0,
  _sig: '', bg: false, pinned: false, viewIO: null, keepIO: null, near: new Set(), keep: new Set(), _trimT: 0, _viewReady: false,
  total: 0, pend: 0, totalBytes: 0, pendBytes: 0, queue: [], _qi: 0, _gen: 0, _pumping: false, _stT: 0,
  _lockSrcs: null, _globalLock: false,
  pageCount() {
    const a = document.getElementById('editorArea');
    return a ? a.querySelectorAll(':scope > .page-outer').length || a.querySelectorAll('.page').length : 0;
  },
  isOn() { return !!LAZY.enabled; },
};

function _lazyStatus(auto) {
  clearTimeout(LAZY._stT); LAZY._stT = 0;
  const el = document.getElementById('lazyPagesStatus');
  const card = document.getElementById('lzCard');
  if (!el) return;
  const n = LAZY.pageCount();
  const mb = b => (b / 1048576).toFixed(b < 10485760 ? 1 : 0);
  if (LAZY.enabled && card) {
    const pend = Math.min(LAZY.pend, n), loaded = n - pend;
    const tb = LAZY.totalBytes, lb = Math.max(0, tb - LAZY.pendBytes);
    el.style.display = 'none'; card.classList.add('on');
    const $ = id => document.getElementById(id);
    $('lzNum').textContent = loaded.toLocaleString();
    $('lzTot').textContent = n.toLocaleString();
    $('lzPct').textContent = (n ? Math.round(loaded / n * 100) : 100) + '%';
    $('lzSub').textContent = LAZY.pinned ? 'all pages pinned for export/find' : (auto ? 'auto-enabled · loads as you scroll' : 'loads as you scroll');
    $('lzNear').textContent = LAZY.near.size.toLocaleString();
    $('lzMB').textContent = tb ? mb(lb) + ' / ' + mb(tb) : '0';
    const btn = $('lzBtn');
    btn.hidden = !(pend || LAZY.pinned);
    btn.textContent = LAZY.pinned ? 'Unload far' : 'Load all';
    _lazyDrawMap();
  } else {
    el.style.display = ''; if (card) card.classList.remove('on');
    el.textContent = 'Only loads pages near your viewport. Auto-on above ' + LAZY.threshold + ' pages.';
  }
}
function _lazyCardBtn() { if (LAZY.pinned) lazyUnpin(); else lazyHydrateAll(true); }

function _lazyDrawMap() {
  const cv = document.getElementById('lzMap');
  if (!cv || !cv.offsetWidth) return;
  const dpr = window.devicePixelRatio || 1, W = cv.offsetWidth, H = cv.offsetHeight;
  if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const pcs = document.querySelectorAll('#editorArea .page-content'), n = pcs.length;
  if (!n) return;
  const dark = document.body.classList.contains('dark');
  const bins = Math.max(1, Math.min(n, Math.floor(W / 4)));
  const cw = W / bins, per = n / bins;
  for (let b = 0; b < bins; b++) {
    const i0 = Math.floor(b * per), i1 = Math.max(i0 + 1, Math.floor((b + 1) * per));
    let ld = 0;
    for (let i = i0; i < i1 && i < n; i++) if (pcs[i]._lz == null) ld++;
    const f = ld / (i1 - i0);
    g.fillStyle = dark ? '#2b394a' : '#cfdceb';
    g.fillRect(b * cw, 0, Math.ceil(cw) - 1, H);
    if (f > 0) { g.globalAlpha = 0.35 + 0.65 * f; g.fillStyle = _scAcc(); g.fillRect(b * cw, 0, Math.ceil(cw) - 1, H); g.globalAlpha = 1; }
  }
  const wrap = document.getElementById('editorAreaWrapper'), pitch = LAZY._pageH || 0;
  if (wrap && pitch) {
    const a = Math.max(0, (wrap.scrollTop - 36) / pitch), z = Math.min(n, (wrap.scrollTop + wrap.clientHeight - 36) / pitch);
    const x0 = a / n * W, x1 = Math.max(x0 + 3, z / n * W);
    g.fillStyle = '#f5a623'; g.globalAlpha = .9; g.fillRect(x0, 0, x1 - x0, H); g.globalAlpha = 1;
  }
}
(function () {
  const bind = () => {
    const cv = document.getElementById('lzMap'), wrap = document.getElementById('editorAreaWrapper');
    if (!cv || !wrap || cv._b) return; cv._b = 1;
    cv.addEventListener('click', e => {
      const r = cv.getBoundingClientRect(), n = LAZY.pageCount();
      const idx = Math.min(n - 1, Math.max(0, Math.floor((e.clientX - r.left) / r.width * n)));
      if (!LAZY._pageH) { const f = document.querySelector('#editorArea .page'); if (f) LAZY._pageH = f.offsetHeight + 20; }
      wrap.scrollTo({ top: idx * (LAZY._pageH || 0), behavior: 'auto' });
    });
    let t = 0;
    wrap.addEventListener('scroll', () => { if (!LAZY.enabled || t) return; t = setTimeout(() => { t = 0; _lazyDrawMap(); }, 120); }, { passive: true });
    // redraw whenever the card becomes visible / resized (sidebar collapse, tab switch)
    if (window.ResizeObserver) new ResizeObserver(() => { if (LAZY.enabled && cv.offsetWidth) _lazyDrawMap(); }).observe(cv);
    // live refresh: catches page add/remove, unloads, scroll, anything an event missed
    setInterval(() => {
      if (!LAZY.enabled || !cv.offsetWidth) return;
      const sig = [LAZY.pend, LAZY.near.size, LAZY.pageCount(), LAZY.pinned ? 1 : 0, Math.round(wrap.scrollTop / 40)].join();
      if (sig !== LAZY._sig) { LAZY._sig = sig; _lazyStatus(!LAZY.manual); }
    }, 250);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
function _lazyStatusSoon() { if (!LAZY._stT) LAZY._stT = setTimeout(() => _lazyStatus(!LAZY.manual), 150); }

/* is this page-content worth measuring right now? (lazy → only pages near the viewport) */
function _lazyCheck(pc) {
  if (!LAZY.enabled || !LAZY._viewReady) return true;
  return LAZY.near.has(pc);
}

function _lazyWirePc(pc) {
  try {
    const set = LAZY._lockSrcs;
    pc.querySelectorAll('img').forEach(img => {
      wireImg(img);
      if (LAZY._globalLock || (set && set.has(img.src))) {
        S.lockedImgs.add(img); img.classList.add('img-locked'); img.title = 'Image locked — hold to unlock';
      }
    });
    pc.querySelectorAll('.fw-field').forEach(wireFormField);
    pc.querySelectorAll('.sc-banner').forEach(wireBanner);
    pc.querySelectorAll('table').forEach(t => {
      t.style.borderCollapse = 'collapse';
      t.querySelectorAll('td,th').forEach(c => { c.style.border = '1px solid #ccc'; c.style.padding = '6px 8px'; });
    });
    if (S.font && S.font !== 'Default') pc.style.fontFamily = S.font;
  } catch (e) {}
}

function _lazyHydrate(pc) {
  const html = pc && pc._lz;
  if (html == null) return false;
  pc._lz = null;
  LAZY.pend = Math.max(0, LAZY.pend - 1);
  LAZY.pendBytes = Math.max(0, LAZY.pendBytes - html.length);
  const hasMG = (typeof MG !== 'undefined');
  const prev = hasMG ? MG.busy : false;
  if (hasMG) MG.busy = true;
  try {
    pc.innerHTML = html;
    _lazyWirePc(pc);
  } finally {
    if (hasMG) { try { mgObs.takeRecords(); } catch (e) {} MG.busy = prev; }
  }
  _lazyStatusSoon();
  if (!LAZY.pinned) _lazyTrimSoon(1500);
  return true;
}

function _lazyUnload(pc) {
  if (pc._lz != null || !pc.isConnected) return false;
  const sel = window.getSelection();
  const ae = document.activeElement;
  if (pc === ae || pc.contains(ae) || (sel && sel.rangeCount && pc.contains(sel.anchorNode))) return false;
  const html = pc.innerHTML;
  const hasMG = (typeof MG !== 'undefined'), prev = hasMG ? MG.busy : false;
  if (hasMG) MG.busy = true;
  try {
    if (!LAZY._lockSrcs) LAZY._lockSrcs = new Set();
    pc.querySelectorAll('img').forEach(img => {
      LAZY._lockSrcs.delete(img.src);
      if (S.lockedImgs.has(img)) { LAZY._lockSrcs.add(img.src); S.lockedImgs.delete(img); }
    });
    pc._lz = html; pc.innerHTML = '';
    LAZY.pend++; LAZY.pendBytes += html.length;
  } finally {
    if (hasMG) { try { mgObs.takeRecords(); } catch (e) {} MG.busy = prev; }
  }
  return true;
}

function _lazyTrim() {
  LAZY._trimT = 0;
  if (!LAZY.enabled || LAZY.pinned || !LAZY._viewReady) return;
  document.querySelectorAll('#editorArea .page-content').forEach(pc => {
    if (pc._lz == null && !LAZY.keep.has(pc)) _lazyUnload(pc);
  });
  _lazyStatus(!LAZY.manual);
}
function _lazyTrimSoon(ms) { if (!LAZY._trimT) LAZY._trimT = setTimeout(_lazyTrim, ms || 600); }
function lazyUnpin() { LAZY.pinned = false; _lazyTrim(); }

function lazyHydrateAll(toast) {
  LAZY.pinned = true;
  if (!LAZY.pend) { _lazyStatus(!LAZY.manual); return; }
  const pcs = document.querySelectorAll('#editorArea .page-content');
  for (const pc of pcs) if (pc._lz != null) _lazyHydrate(pc);
  LAZY.queue = []; LAZY._qi = 0;
  _lazyDone(toast);
}

function _lazyDone(toast) {
  LAZY._pumping = false;
  LAZY.pend = 0; LAZY.pendBytes = 0;
  _lazyStatus(!LAZY.manual);
  try { updateWordCount(); } catch (e) {}
  try { if (typeof _pgmgrVisible === 'function' && _pgmgrVisible()) renderPageManagerList(); } catch (e) {}
  if (toast && typeof showToast === 'function') showToast('All pages loaded', 'success');
}

function _lazyPump() {
  if (LAZY._pumping || !LAZY.pend || !LAZY.bg) return;
  LAZY._pumping = true;
  const gen = LAZY._gen;
  const idle = window.requestIdleCallback ? (f => requestIdleCallback(f, { timeout: 300 })) : (f => setTimeout(f, 16));
  const step = () => {
    if (gen !== LAZY._gen) return;
    if (!LAZY.bg) { LAZY._pumping = false; return; }
    const t0 = performance.now();
    while (LAZY._qi < LAZY.queue.length && performance.now() - t0 < 12) {
      const pc = LAZY.queue[LAZY._qi++];
      if (pc && pc.isConnected && pc._lz != null) _lazyHydrate(pc);
    }
    if (LAZY._qi < LAZY.queue.length && LAZY.pend > 0) { idle(step); return; }
    LAZY.queue = []; LAZY._qi = 0;
    _lazyDone(false);
  };
  idle(step);
}

function _lazyObserve() {
  if (LAZY.viewIO) { LAZY.viewIO.disconnect(); LAZY.viewIO = null; }
  if (LAZY.keepIO) { LAZY.keepIO.disconnect(); LAZY.keepIO = null; }
  LAZY.near.clear(); LAZY.keep.clear(); LAZY._viewReady = false;
  if (!LAZY.enabled) return;
  const wrap = document.getElementById('editorAreaWrapper');
  if (!wrap || !window.IntersectionObserver) return;
  LAZY.viewIO = _lazyIO(wrap, '900px 0px', (e) => {
    const pc = e.target;
    if (e.isIntersecting) {
      LAZY.near.add(pc);
      if (pc._lz != null) _lazyHydrate(pc);
    } else LAZY.near.delete(pc);
    _lazyStatusSoon();
  });
  LAZY.keepIO = _lazyIO(wrap, '3200px 0px', (e) => {
    if (e.isIntersecting) LAZY.keep.add(e.target);
    else { LAZY.keep.delete(e.target); _lazyTrimSoon(700); }
  });
  document.querySelectorAll('#editorArea .page-content').forEach(pc => { LAZY.viewIO.observe(pc); LAZY.keepIO.observe(pc); });
  LAZY._viewReady = true;
}

/* Fast page builder used by loadData: builds every page shell in ONE pass
   (no per-page re-render of everything), then fills page content either
   immediately or — in lazy mode — on demand / in idle-time slices. */
function _lazyBuildPages(data) {
  LAZY._gen++; LAZY.pinned = false; LAZY._pumping = false; LAZY.queue = []; LAZY._qi = 0;
  LAZY.pend = 0; LAZY.pendBytes = 0; LAZY.totalBytes = 0;
  const pages = (data.pages && Array.isArray(data.pages)) ? data.pages : [];
  const heads = data.headers || [], foots = data.footers || [];
  const n = pages.length;
  LAZY._lockSrcs = new Set((data.settings && data.settings.lockedImageSrcs) || []);
  LAZY._globalLock = !!(data.meta && data.meta.lockImages);

  const useLazy = n > 8 && (LAZY.enabled || (n > LAZY.threshold && !LAZY.manual));
  if (useLazy && !LAZY.enabled) toggleLazyPages(true, false, true);
  else if (!useLazy && LAZY.enabled && n <= LAZY.threshold && !LAZY.manual) { /* keep user's mode */ }

  const area = document.getElementById('editorArea');
  const btn = area.querySelector('.add-page-btn');

  if (n > 1) {
    let html = '';
    for (let k = 2; k <= n; k++) {
      html += '<div class="page-outer" id="pageOuter' + k + '"><div class="page" id="page' + k + '" data-auth="ld' + k + '">' +
        '<div class="watermark" id="watermark' + k + '"></div>' +
        '<div class="page-header-area" id="pageHeader' + k + '" data-placeholder="Header\u2026"></div>' +
        '<div class="page-content" contenteditable="true" id="pageContent' + k + '"></div>' +
        '<div class="page-footer-area" id="pageFooter' + k + '" data-placeholder="Footer\u2026"></div></div></div>';
    }
    const tmp = document.createElement('template');
    tmp.innerHTML = html;
    area.insertBefore(tmp.content, btn);
  }
  S.pageCount = Math.max(1, n);
  const first = area.querySelector('.page-outer .page');
  if (first) first.setAttribute('data-auth', 'ld1');

  { const _pgs = [...area.querySelectorAll('.page-outer .page')], _sz = data.pageSizes || [];
    _pgs.forEach((pg, i) => { const z = _sz[i]; pgApplyEl(pg, z ? { key: z[0], orient: z[1] > z[2] ? 'landscape' : 'portrait', w: z[1], h: z[2] } : null); });
    pgRefreshUI(); }
  const pcs = area.querySelectorAll('.page-content');
  const hds = area.querySelectorAll('.page-header-area');
  const fts = area.querySelectorAll('.page-footer-area');
  for (let i = 0; i < n; i++) {
    if (heads[i] && hds[i]) hds[i].innerHTML = heads[i];
    if (foots[i] && fts[i]) fts[i].innerHTML = foots[i];
    const h = pages[i];
    if (typeof h === 'string') LAZY.totalBytes += h.length;
  }
  // apply document-wide margin / spacing once (addNewPage used to do this per page)
  try { updateMargins(document.getElementById('pageMargin').value); updateLineSpacing(document.getElementById('lineSpacing').value); } catch (e) {}

  const eager = useLazy ? Math.min(n, 6) : n;
  const prevMG = (typeof MG !== 'undefined') ? MG.busy : false;
  if (typeof MG !== 'undefined') MG.busy = true;
  try {
    for (let i = 0; i < n; i++) {
      const pc = pcs[i]; if (!pc) continue;
      const h = (typeof pages[i] === 'string') ? pages[i] : '';
      if (i < eager) { pc.innerHTML = h; }
      else { pc._lz = h; LAZY.pend++; LAZY.pendBytes += h.length; LAZY.queue.push(pc); }
    }
  } finally {
    if (typeof MG !== 'undefined') { try { mgObs.takeRecords(); } catch (e) {} MG.busy = prevMG; }
  }
  LAZY.total = n;
  _lazyObserve();
  _lazyStatus(!LAZY.manual);
  if (LAZY.pend) _lazyPump();
}

function toggleLazyPages(on, manual, auto) {
  on = !!on;
  if (manual) LAZY.manual = true;
  LAZY.enabled = on;
  document.body.classList.toggle('lazy-pages', on);
  const cb = document.getElementById('lazyPagesEnabled');
  if (cb && cb.checked !== on) cb.checked = on;
  LAZY._pageH = 0;
  if (!on && LAZY.rulerIO) { LAZY.rulerIO.disconnect(); LAZY.rulerIO = null; }
  if (!on && LAZY.pend) lazyHydrateAll(false);
  _lazyObserve();
  _lazyStatus(!!auto);
  // rebuild the parts whose strategy depends on the mode
  if (SCALE_STATE.enabled) renderPageRulers();
  if (typeof _pgmgrVisible === 'function' && _pgmgrVisible()) renderPageManagerList();
  if (typeof updatePageIndicator === 'function') updatePageIndicator();
  if (manual && typeof showToast === 'function') showToast(on ? 'Lazy Pages on' : 'Lazy Pages off', 'info');
  try { if (DOC && DOC.schedule) DOC.schedule(); } catch (e) {}
}

function lazyAutoCheck() {
  const n = LAZY.pageCount();
  if (n <= LAZY.threshold) {
    LAZY.manual = false;          // small doc again → default behaviour re-arms
    _lazyStatus(false);
    return;
  }
  if (!LAZY.enabled && !LAZY.manual) {
    toggleLazyPages(true, false, true);
    if (typeof showToast === 'function') showToast('Lazy Pages enabled automatically for large document', 'info');
  } else {
    _lazyStatus(LAZY.enabled && !LAZY.manual);
  }
}

function _lazyIO(root, margin, cb) {
  return new IntersectionObserver(entries => { for (const e of entries) cb(e); },
    { root, rootMargin: margin, threshold: 0 });
}

window.addEventListener('beforeprint', () => { try { lazyHydrateAll(false); } catch (e) {} });

/* html2canvas that never clones the other pages of the document (O(n^2) on big files) */
function h2c(el, opts) {
  opts = Object.assign({}, opts || {});
  const prev = opts.ignoreElements;
  opts.ignoreElements = function (n) {
    try { if (n.classList && n.classList.contains('page-outer') && !n.contains(el)) return true; } catch (e) {}
    return prev ? prev(n) : false;
  };
  return window.html2canvas(el, opts);
}

function _lazyWatchDoc() {
  const area = document.getElementById('editorArea');
  if (!area || area._lazyWatched) return;
  area._lazyWatched = true;
  new MutationObserver(() => {
    clearTimeout(LAZY._checkT);
    LAZY._checkT = setTimeout(lazyAutoCheck, 200);
  }).observe(area, { childList: true });
  lazyAutoCheck();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _lazyWatchDoc);
else setTimeout(_lazyWatchDoc, 0);
window.addEventListener('load', () => setTimeout(lazyAutoCheck, 300));

/* ═══════════════════════════════════════════════════════
   PAGES PANEL — Viewing > Scaling > Pages
   A live thumbnail list of every page. Tap a page for its stats
   and a Warp/Delete shortcut. Hold a page to enter multi-select;
   tapping elsewhere cancels it; while selecting, pages can be
   spun off into a brand-new document.
═══════════════════════════════════════════════════════ */
const PGMGR = { selected: null, multiMode: false, multiSelected: new Set() };
const PGMGR_THUMB_W = 32;      // px, matches .pgmgr-item-thumb width
let PGMGR_PAGE_W  = 793.8;   // px, A4 @ 96dpi (21cm)
let PGMGR_PAGE_H  = 1122.9;  // px, A4 @ 96dpi (29.7cm)

function _pgmgrVisible() {
  const dd = document.getElementById('vwDropdown');
  return !!(dd && dd.classList.contains('open'));
}

function renderPageManagerList() {
  const list = document.getElementById('pgmgrList');
  if (!list) return;
  const pages = [...document.querySelectorAll('#editorArea .page')];

  if (!pages.length) {
    list.innerHTML = '<div class="cmarg-empty" id="pgmgrEmpty">No pages yet</div>';
    return;
  }

  list.innerHTML = '';
  if (LAZY.panelIO) { LAZY.panelIO.disconnect(); LAZY.panelIO = null; }
  const scale = PGMGR_THUMB_W / PGMGR_PAGE_W;

  const _buildItem = (pageEl, n) => {
    const pc = pageEl.querySelector('.page-content');
    const text = (pc ? pc.textContent : '').replace(/\s+/g, ' ').trim();
    const preview = text.slice(0, 40) || '(empty page)';

    const item = document.createElement('div');
    item.className = 'cmarg-item pgmgr-item';
    item.dataset.page = n;
    const isSelected = PGMGR.multiMode ? PGMGR.multiSelected.has(n) : PGMGR.selected === n;
    if (isSelected) item.classList.add('selected');

    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'cmarg-item-thumb pgmgr-item-thumb';
    const clone = pageEl.cloneNode(true);
    clone.removeAttribute('id');
    clone.removeAttribute('data-auth');
    clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    clone.querySelectorAll('[contenteditable]').forEach(el => el.removeAttribute('contenteditable'));
    clone.classList.add('pgmgr-thumb-clone');
    const _pd = pgOf(pageEl), _pw = _pd.w * PG_PX, _ph = _pd.h * PG_PX, _sc = PGMGR_THUMB_W / _pw;
    clone.style.width = _pw + 'px';
    clone.style.height = _ph + 'px';
    clone.style.transform = `scale(${_sc})`;
    if (_pd.key !== 'a4' || _pd.orient !== 'portrait') thumbWrap.style.height = (_ph * _sc) + 'px';
    thumbWrap.appendChild(clone);

    const info = document.createElement('div');
    info.className = 'cmarg-item-info';
    info.innerHTML = `<div class="cmarg-item-name">Page ${n}</div><div class="cmarg-item-id">${esc(preview)}</div>`;

    const check = document.createElement('span');
    check.className = 'material-symbols-outlined cmarg-item-check';
    check.textContent = 'check_circle';

    item.appendChild(thumbWrap);
    item.appendChild(info);
    item.appendChild(check);

    /* Swipe: pull left = page options (single tap actions), pull right = select, back to centre = deselect */
    const TH = 46;
    let sx = null, sy = 0, zone = 'c', dragged = false, pid = null, enteredMulti = false;
    const setZone = (nz) => {
      if (nz === zone) return;
      const prev = zone; zone = nz;
      const detail = document.getElementById('pgmgrDetail'), bar = document.getElementById('pgmgrMultiBar');
      item.classList.toggle('swipe-l', zone === 'l');
      item.classList.toggle('swipe-r', zone === 'r');
      if (navigator.vibrate) { try { navigator.vibrate(10); } catch (e) {} }
      if (prev === 'l') { PGMGR.selected = null; if (detail) detail.style.display = 'none'; item.classList.remove('selected'); }
      if (prev === 'r') {
        PGMGR.multiSelected.delete(n);
        if (enteredMulti && !PGMGR.multiSelected.size) { PGMGR.multiMode = false; if (bar) bar.style.display = 'none'; }
        else updatePageManagerMultiCount();
        item.classList.remove('selected');
      }
      if (zone === 'l') {
        if (PGMGR.multiMode) { PGMGR.multiMode = false; PGMGR.multiSelected = new Set(); if (bar) bar.style.display = 'none'; }
        PGMGR.selected = n; if (detail) detail.style.display = 'block'; item.classList.add('selected'); _pgmgrRefreshStats();
      } else if (zone === 'r') {
        if (!PGMGR.multiMode) { enteredMulti = true; PGMGR.multiMode = true; PGMGR.selected = null; PGMGR.multiSelected = new Set(); if (detail) detail.style.display = 'none'; }
        PGMGR.multiSelected.add(n); if (bar) bar.style.display = 'block'; item.classList.add('selected'); updatePageManagerMultiCount();
      }
    };
    item.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      sx = e.clientX; sy = e.clientY; zone = 'c'; dragged = false; pid = e.pointerId; enteredMulti = false;
    });
    item.addEventListener('pointermove', e => {
      if (sx === null || e.pointerId !== pid) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!dragged) {
        if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
        dragged = true; item.classList.add('swiping');
        try { item.setPointerCapture(pid); } catch (er) {}
      }
      item.style.transform = `translateX(${Math.max(-70, Math.min(70, dx * 0.6))}px)`;
      setZone(dx <= -TH ? 'l' : dx >= TH ? 'r' : 'c');
    });
    const endSwipe = () => {
      if (sx === null) return;
      sx = null;
      if (!dragged) return;
      item.style.transform = ''; item.classList.remove('swiping');
      setTimeout(() => { dragged = false; }, 0);
      renderPageManagerList();
    };
    ['pointerup', 'pointercancel'].forEach(ev => item.addEventListener(ev, endSwipe));
    item.addEventListener('click', () => {
      if (dragged) return;
      if (PGMGR.multiMode) togglePageManagerMultiSelect(n);
    });

    return item;
  };

  if (!LAZY.enabled) {
    pages.forEach((pageEl, i) => list.appendChild(_buildItem(pageEl, i + 1)));
    return;
  }
  // Lazy: cheap placeholders now; real thumbnail built only when scrolled into view.
  const frag = document.createDocumentFragment();
  const phMap = new WeakMap();
  pages.forEach((pageEl, i) => {
    const ph = document.createElement('div');
    ph.className = 'cmarg-item pgmgr-item pgmgr-lazy-ph';
    ph.dataset.page = i + 1;
    phMap.set(ph, pageEl);
    frag.appendChild(ph);
  });
  list.appendChild(frag);
  LAZY.panelIO = _lazyIO(list, '240px 0px', (e) => {
    if (!e.isIntersecting) return;
    const ph = e.target;
    LAZY.panelIO && LAZY.panelIO.unobserve(ph);
    const pageEl = phMap.get(ph);
    if (!pageEl || !pageEl.isConnected || !ph.isConnected) return;
    try { const _pc = pageEl.querySelector('.page-content'); if (_pc && _pc._lz != null) _lazyHydrate(_pc); } catch (e) {}
    ph.replaceWith(_buildItem(pageEl, +ph.dataset.page));
  });
  list.querySelectorAll('.pgmgr-lazy-ph').forEach(ph => LAZY.panelIO.observe(ph));
}

function _pgmgrRefreshStats() {
  const n = PGMGR.selected;
  const wordsEl = document.getElementById('pgmgrWords');
  if (!n || !wordsEl) return;
  const pageEl = [...document.querySelectorAll('#editorArea .page')][n - 1];
  if (!pageEl) return;
  const pc = pageEl.querySelector('.page-content');
  const text = pc ? pc.textContent.trim() : '';
  const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
  const images = pc ? pc.querySelectorAll('img').length : 0;
  const tables = pc ? pc.querySelectorAll('table').length : 0;
  const links = pc ? pc.querySelectorAll('a[href]').length : 0;
  wordsEl.textContent = words;
  document.getElementById('pgmgrImages').textContent = images;
  document.getElementById('pgmgrTables').textContent = tables;
  document.getElementById('pgmgrLinks').textContent = links;
}

function selectPageManagerPage(n) {
  PGMGR.selected = n;
  const multiBar = document.getElementById('pgmgrMultiBar');
  const detail = document.getElementById('pgmgrDetail');
  if (multiBar) multiBar.style.display = 'none';
  if (detail) detail.style.display = 'block';

  _pgmgrRefreshStats();
  renderPageManagerList();
}

function warpToPageManagerPage() {
  if (!PGMGR.selected) return;
  const pageEl = [...document.querySelectorAll('#editorArea .page')][PGMGR.selected - 1];
  if (!pageEl) { showToast('Page no longer exists', 'error'); return; }
  pageEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  showToast(`Warped to Page ${PGMGR.selected}`, 'success');
}

function deletePageManagerPage() {
  if (!_scGate('deletePageManagerPage')) return;
  const n = PGMGR.selected;
  if (!n) return;
  const pages = [...document.querySelectorAll('#editorArea .page')];
  if (pages.length <= 1) { showToast('Cannot delete the only page', 'error'); return; }
  const pageEl = pages[n - 1];
  if (!pageEl) { showToast('Page no longer exists', 'error'); return; }
  openActionConfirmation({
    confirmation: `Are you sure you want to **delete page ${n}**? This cannot be undone.`,
    continuetxt: 'Continue',
    confirmationrequirement: "Type **`DELETE`** to confirm you want to permanently delete this page.",
    actioncomplete: 'DELETE',
    donebtntxt: 'Delete Page',
    onConfirmed: () => {
      _executeDeletePage(pageEl);
      PGMGR.selected = null;
      document.getElementById('pgmgrDetail').style.display = 'none';
      renderPageManagerList();
    },
  });
}

/* ── View Certificate — press-and-hold for 3s to open the popup ── */
const PGMGR_CERT_HOLD_MS = 3000;
let _pgmgrCertTimer = null;

function _pgmgrCertStart(e) {
  if (e.type === 'mousedown' && e.button !== 0) return;
  if (!PGMGR.selected) return;
  const btn = document.getElementById('pgmgrCertBtn');
  const fill = document.getElementById('pgmgrCertFill');
  if (!btn || !fill) return;
  btn.classList.add('holding');
  fill.style.transition = 'none';
  fill.style.width = '0%';
  requestAnimationFrame(() => {
    fill.style.transition = `width ${PGMGR_CERT_HOLD_MS}ms linear`;
    fill.style.width = '100%';
  });
  clearTimeout(_pgmgrCertTimer);
  _pgmgrCertTimer = setTimeout(() => {
    _pgmgrCertReset();
    openPageCertificate();
  }, PGMGR_CERT_HOLD_MS);
}

function _pgmgrCertReset() {
  clearTimeout(_pgmgrCertTimer);
  _pgmgrCertTimer = null;
  const btn = document.getElementById('pgmgrCertBtn');
  const fill = document.getElementById('pgmgrCertFill');
  if (btn) btn.classList.remove('holding');
  if (fill) {
    fill.style.transition = 'width .15s ease';
    fill.style.width = '0%';
  }
}

function openPageCertificate() {
  const n = PGMGR.selected;
  if (!n) return;
  const pageEl = [...document.querySelectorAll('#editorArea .page')][n - 1];
  if (!pageEl) { showToast('Page no longer exists', 'error'); return; }
  const authId = pageEl.getAttribute('data-auth') || '';
  const valid = !!authId && CERT.list.includes(authId);

  document.getElementById('certPageNum').textContent = 'Page ' + n;
  document.getElementById('certAuthId').textContent = authId || 'None';
  const statusEl = document.getElementById('certStatus');
  statusEl.textContent = valid ? 'Certified' : 'Uncertified';
  statusEl.className = 'cert-status-badge' + (valid ? '' : ' cert-invalid');
  document.getElementById('certLastReset').textContent = CERT.lastReset ? new Date(CERT.lastReset).toLocaleString() : 'Unknown';

  openMdl('certMdl');
}

document.addEventListener('DOMContentLoaded', () => {
  const btn = document.getElementById('pgmgrCertBtn');
  if (!btn) return;
  btn.addEventListener('mousedown', _pgmgrCertStart);
  btn.addEventListener('touchstart', _pgmgrCertStart, { passive: true });
  ['mouseup', 'mouseleave', 'touchend', 'touchcancel'].forEach(ev => btn.addEventListener(ev, _pgmgrCertReset));
});

/* ── Multi-select (hold a page to enter, tap outside to cancel) ── */
function enterPageManagerMultiMode(startPage) {
  PGMGR.multiMode = true;
  PGMGR.selected = null;
  PGMGR.multiSelected = new Set([startPage]);
  document.getElementById('pgmgrDetail').style.display = 'none';
  document.getElementById('pgmgrMultiBar').style.display = 'block';
  updatePageManagerMultiCount();
  renderPageManagerList();
  if (navigator.vibrate) { try { navigator.vibrate(15); } catch(e) {} }
}

function togglePageManagerMultiSelect(n) {
  if (PGMGR.multiSelected.has(n)) PGMGR.multiSelected.delete(n);
  else PGMGR.multiSelected.add(n);
  if (!PGMGR.multiSelected.size) { exitPageManagerMultiMode(); return; }
  updatePageManagerMultiCount();
  renderPageManagerList();
}

function updatePageManagerMultiCount() {
  const c = PGMGR.multiSelected.size;
  const el = document.getElementById('pgmgrMultiCount');
  if (el) el.textContent = c === 1 ? '1 page selected' : `${c} pages selected`;
}

function exitPageManagerMultiMode() {
  if (!PGMGR.multiMode) return;
  PGMGR.multiMode = false;
  PGMGR.multiSelected = new Set();
  const bar = document.getElementById('pgmgrMultiBar');
  if (bar) bar.style.display = 'none';
  renderPageManagerList();
}

// Clicking anywhere outside the pages list (or its action bar) cancels multi-select.
document.addEventListener('mousedown', (e) => {
  if (!PGMGR.multiMode) return;
  const list = document.getElementById('pgmgrList');
  const bar = document.getElementById('pgmgrMultiBar');
  if ((list && list.contains(e.target)) || (bar && bar.contains(e.target))) return;
  exitPageManagerMultiMode();
});

/* ── Create a new document from the selected pages ── */
async function createDocFromPageManagerSelection() {
  if (!_scGate('createDocFromPageManagerSelection')) return;
  const selected = [...PGMGR.multiSelected].sort((a, b) => a - b);
  if (!selected.length) { showToast('Select at least one page first', 'error'); return; }

  const full = collectData();
  const idxs = selected.map(n => n - 1);
  const newTitle = (getTitle() || 'Untitled Document') + ' (Pages ' + selected.join(',') + ')';
  const newData = {
    ...full,
    title: newTitle,
    pages: idxs.map(i => full.pages[i] ?? ''),
    headers: idxs.map(i => full.headers[i] ?? ''),
    footers: idxs.map(i => full.footers[i] ?? ''),
    meta: { ...full.meta, pageCount: selected.length, exportedAt: new Date().toISOString() },
  };

  showToast('Creating new document\u2026', 'info');
  try {
    const newId = genId();
    const now = Date.now();
    const db = await openDB();
    await new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ id: newId, title: newTitle, data: JSON.stringify(newData), created: now, modified: now, lastOpened: now });
      tx.oncomplete = res;
      tx.onerror = e => rej(e.target.error);
    });
    window.open(location.pathname + '#OPENLOCAL=' + newId, '_blank');
    exitPageManagerMultiMode();
    showToast(`New document created with ${selected.length} page${selected.length === 1 ? '' : 's'}`, 'success');
  } catch(e) {
    console.error(e);
    showToast('Could not create new document: ' + e.message, 'error');
  }
}

function setScaleUnit(btn) {
  document.querySelectorAll('#scaleUnitChips .scale-chip').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  SCALE_STATE.unit = btn.dataset.val;
  renderPageRulers();
}

function setScaleInterval(btn) {
  document.querySelectorAll('#scaleIntervalChips .scale-chip').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  SCALE_STATE.interval = parseFloat(btn.dataset.val);
  renderPageRulers();
}

function renderPageRulers() {
  // Remove all existing rulers
  document.querySelectorAll('#editorArea .page-scale-ruler, #editorArea .ruler-corner').forEach(e => e.remove());
  if (LAZY.rulerIO) { LAZY.rulerIO.disconnect(); LAZY.rulerIO = null; }

  if (!SCALE_STATE.enabled) return;

  const rulerSize = parseInt(document.getElementById('scaleRulerSize')?.value || 28);
  SCALE_STATE.rulerSize = rulerSize;

  const pages = document.querySelectorAll('#editorArea .page');
  const isDark = document.body.classList.contains('dark');
  const bgColor = isDark ? '#1a2535' : '#e8f0f8';
  const lineColor = isDark ? '#3a5070' : '#b0c4d8';
  const textColor = isDark ? '#8ab4d4' : '#5a7a9a';
  const tickColor = isDark ? '#4a6a8a' : '#8aaac0';

  const _buildRulersFor = (page) => {
    // Attach rulers to page-outer if available, otherwise fall back to page itself
    const container = (page.parentElement && page.parentElement.classList.contains('page-outer'))
      ? page.parentElement : page;
    // Ensure page-outer has position:relative
    if (container !== page) container.style.position = 'relative';

    const pw = page.offsetWidth;
    const ph = page.offsetHeight;
    const unitPx = UNIT_TO_PX[SCALE_STATE.unit];
    const interval = SCALE_STATE.interval;
    const label = UNIT_LABELS[SCALE_STATE.unit];
    const rs = rulerSize;

    // -- TOP RULER --
    const topRuler = document.createElement('div');
    topRuler.className = 'page-scale-ruler ruler-top';
    topRuler.style.cssText = `height:${rs}px;left:0;right:0;background:${bgColor};border-bottom:1px solid ${lineColor};`;
    const topCanvas = document.createElement('canvas');
    topCanvas.className = 'ruler-canvas';
    topCanvas.width = pw; topCanvas.height = rs;
    topCanvas.style.cssText = 'display:block;width:100%;height:100%;';
    drawHorizRuler(topCanvas, pw, rs, unitPx, interval, label, tickColor, textColor, bgColor);
    topRuler.appendChild(topCanvas);
    container.appendChild(topRuler);

    // -- BOTTOM RULER --
    const botRuler = document.createElement('div');
    botRuler.className = 'page-scale-ruler ruler-bottom';
    botRuler.style.cssText = `height:${rs}px;left:0;right:0;background:${bgColor};border-top:1px solid ${lineColor};`;
    const botCanvas = document.createElement('canvas');
    botCanvas.className = 'ruler-canvas';
    botCanvas.width = pw; botCanvas.height = rs;
    botCanvas.style.cssText = 'display:block;width:100%;height:100%;';
    drawHorizRuler(botCanvas, pw, rs, unitPx, interval, label, tickColor, textColor, bgColor);
    botRuler.appendChild(botCanvas);
    container.appendChild(botRuler);

    // -- LEFT RULER --
    const leftRuler = document.createElement('div');
    leftRuler.className = 'page-scale-ruler ruler-left';
    leftRuler.style.cssText = `width:${rs}px;top:0;bottom:0;background:${bgColor};border-right:1px solid ${lineColor};`;
    const leftCanvas = document.createElement('canvas');
    leftCanvas.className = 'ruler-canvas';
    leftCanvas.width = rs; leftCanvas.height = ph;
    leftCanvas.style.cssText = 'display:block;width:100%;height:100%;';
    drawVertRuler(leftCanvas, rs, ph, unitPx, interval, label, tickColor, textColor, bgColor);
    leftRuler.appendChild(leftCanvas);
    container.appendChild(leftRuler);

    // -- RIGHT RULER --
    const rightRuler = document.createElement('div');
    rightRuler.className = 'page-scale-ruler ruler-right';
    rightRuler.style.cssText = `width:${rs}px;top:0;bottom:0;background:${bgColor};border-left:1px solid ${lineColor};`;
    const rightCanvas = document.createElement('canvas');
    rightCanvas.className = 'ruler-canvas';
    rightCanvas.width = rs; rightCanvas.height = ph;
    rightCanvas.style.cssText = 'display:block;width:100%;height:100%;';
    drawVertRuler(rightCanvas, rs, ph, unitPx, interval, label, tickColor, textColor, bgColor);
    rightRuler.appendChild(rightCanvas);
    container.appendChild(rightRuler);

    // -- CORNERS (small squares where rulers would meet) -- only for visual completeness
    [
      `top:0;left:-${rs}px;transform:translateX(-100%)translateY(-100%);`,
      `top:0;right:-${rs}px;transform:translateX(100%)translateY(-100%);`,
      `bottom:0;left:-${rs}px;transform:translateX(-100%)translateY(100%);`,
      `bottom:0;right:-${rs}px;transform:translateX(100%)translateY(100%);`,
    ].forEach(pos => {
      const c = document.createElement('div');
      c.className = 'ruler-corner';
      c.style.cssText = `position:absolute;${pos}width:${rs}px;height:${rs}px;background:${bgColor};z-index:6;box-sizing:border-box;border:1px solid ${lineColor};`;
      container.appendChild(c);
    });
  };

  if (!LAZY.enabled) {
    pages.forEach(_buildRulersFor);
    return;
  }
  // Lazy: build rulers only for pages near the viewport, drop them when far away.
  if (LAZY.rulerIO) LAZY.rulerIO.disconnect();
  const wrap = document.getElementById('editorAreaWrapper');
  LAZY.rulerIO = _lazyIO(wrap, '1400px 0px', (e) => {
    const page = e.target;
    const container = (page.parentElement && page.parentElement.classList.contains('page-outer')) ? page.parentElement : page;
    const has = container.querySelector(':scope > .page-scale-ruler');
    if (e.isIntersecting) {
      if (!has) _buildRulersFor(page);
    } else if (has) {
      container.querySelectorAll(':scope > .page-scale-ruler, :scope > .ruler-corner').forEach(x => x.remove());
    }
  });
  pages.forEach(pg => LAZY.rulerIO.observe(pg));
}

function drawHorizRuler(canvas, width, height, unitPx, interval, label, tickColor, textColor, bgColor) {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.scale(dpr, dpr);
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = tickColor;
  ctx.fillStyle = textColor;
  ctx.font = `${Math.max(8, Math.round(height * 0.38))}px 'Segoe UI',sans-serif`;
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'center';

  const stepPx = unitPx * interval;
  const totalUnits = width / unitPx;
  for (let u = 0; u <= totalUnits; u += interval) {
    const x = u * unitPx;
    const isMainTick = Math.round(u) === u;
    const tickH = isMainTick ? height * 0.55 : height * 0.3;
    ctx.beginPath();
    ctx.moveTo(x, height);
    ctx.lineTo(x, height - tickH);
    ctx.stroke();
    if (isMainTick && x > 4) {
      ctx.fillText(u + label, x, height - tickH - 1);
    }
    // half-tick
    const halfX = x + stepPx / 2;
    if (halfX < width) {
      ctx.beginPath();
      ctx.moveTo(halfX, height);
      ctx.lineTo(halfX, height - height * 0.2);
      ctx.stroke();
    }
  }
}

function drawVertRuler(canvas, width, height, unitPx, interval, label, tickColor, textColor, bgColor) {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.scale(dpr, dpr);
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = tickColor;
  ctx.fillStyle = textColor;
  ctx.font = `${Math.max(7, Math.round(width * 0.36))}px 'Segoe UI',sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';

  const totalUnits = height / unitPx;
  const stepPx = unitPx * interval;
  for (let u = 0; u <= totalUnits; u += interval) {
    const y = u * unitPx;
    const isMainTick = Math.round(u) === u;
    const tickW = isMainTick ? width * 0.55 : width * 0.3;
    ctx.beginPath();
    ctx.moveTo(width, y);
    ctx.lineTo(width - tickW, y);
    ctx.stroke();
    if (isMainTick && y > 6) {
      ctx.save();
      ctx.translate(width - tickW - 2, y);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(u + label, 0, 0);
      ctx.restore();
    }
    const halfY = y + stepPx / 2;
    if (halfY < height) {
      ctx.beginPath();
      ctx.moveTo(width, halfY);
      ctx.lineTo(width - width * 0.2, halfY);
      ctx.stroke();
    }
  }
}

/* ═══════════════════════════════════════════════════════
   RULER HIDE / RESTORE HELPERS (used by every export)
═══════════════════════════════════════════════════════ */
function hideRulersForExport() {
  // Fully disable scaling during export so rulers don't appear in cloned DOM
  SCALE_STATE._wasEnabled = SCALE_STATE.enabled;
  SCALE_STATE.enabled = false;
  document.querySelectorAll('#editorArea .page-scale-ruler, #editorArea .ruler-corner').forEach(el => {
    el.dataset.exportHidden = '1';
    el.style.display = 'none';
  });
  // Margin overlays stay (they are document design) but hide rulers
}
function restoreRulersAfterExport() {
  SCALE_STATE.enabled = SCALE_STATE._wasEnabled || false;
  document.querySelectorAll('#editorArea .page-scale-ruler, #editorArea .ruler-corner').forEach(el => {
    el.style.display = '';
    delete el.dataset.exportHidden;
  });
  // Restore the toggle UI state
  const cb = document.getElementById('scalingEnabled');
  if (cb) cb.checked = SCALE_STATE.enabled;
}

/* ═══════════════════════════════════════════════════════
   CUSTOM PAGE MARGIN DESIGNS (CMARG)
═══════════════════════════════════════════════════════ */
const CMARG = {
  enabled: false,
  library: [],       // fetched from pmarg.json
  custom: [],        // user-defined custom margins
  active: [],        // [{id, name, color, pages, source, svg}]
  _selectedId: null, // id currently highlighted in library list
  _libraryLoaded: false,
};

function toggleCustomMargins(enabled) {
  CMARG.enabled = enabled;
  const sec = document.getElementById('customMarginsSection');
  if (sec) sec.classList.toggle('active', enabled);
  if (enabled && !CMARG._libraryLoaded) loadCmargLibrary();
  applyPageMarginDesigns();
  if (typeof pushCustomMarginsState === 'function') pushCustomMarginsState();
}

async function loadCmargLibrary() {
  CMARG._libraryLoaded = true;
  try {
    const r = await fetch('https://mahi902.github.io/Oryn/pmarg.json');
    if (!r.ok) throw new Error('Network error');
    const data = await r.json();
    CMARG.library = Array.isArray(data) ? data : (data.margins || []);
  } catch(e) {
    CMARG.library = [];
    const empty = document.getElementById('cmargLibraryEmpty');
    if (empty) empty.textContent = 'Could not load library. Add custom margins below.';
    console.warn('[CMARG] Could not load pmarg.json:', e.message);
  }
  renderCmargLibrary(allCmargItems());
}

function allCmargItems() {
  const ids = new Set();
  const all = [];
  [...CMARG.library, ...CMARG.custom].forEach(item => {
    if (!ids.has(item.id)) { ids.add(item.id); all.push(item); }
  });
  return all;
}

function filterCmargLibrary(q) {
  const lq = q.toLowerCase();
  const items = allCmargItems().filter(m =>
    !lq || m.name.toLowerCase().includes(lq) || m.id.toLowerCase().includes(lq)
  );
  renderCmargLibrary(items);
}

function renderCmargLibrary(items) {
  const list = document.getElementById('cmargLibraryList');
  if (!list) return;
  list.innerHTML = '';

  // Always show "No Margin" as the first item
  const noMargDiv = document.createElement('div');
  noMargDiv.className = 'cmarg-item' + (CMARG._selectedId === '__none__' ? ' selected' : '');
  noMargDiv.dataset.id = '__none__';
  noMargDiv.innerHTML = `<div class="cmarg-item-thumb" style="background:#fafafa;display:flex;align-items:center;justify-content:center;">
      <span class="material-symbols-outlined" style="font-size:18px;color:#aaa">block</span>
    </div>
    <div class="cmarg-item-info">
      <div class="cmarg-item-name">No Margin</div>
      <div class="cmarg-item-id">Clears margin design from selected pages</div>
    </div>
    <span class="material-symbols-outlined cmarg-item-check">check_circle</span>`;
  noMargDiv.onclick = () => selectCmargItem('__none__');
  list.appendChild(noMargDiv);

  if (!items || items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'cmarg-empty';
    empty.textContent = 'No margins found.';
    list.appendChild(empty);
    return;
  }
  items.forEach(item => {
    const div = document.createElement('div');
    div.className = 'cmarg-item' + (CMARG._selectedId === item.id ? ' selected' : '');
    div.dataset.id = item.id;
    const svgThumb = item.svg
      ? `<div class="cmarg-item-thumb">${item.svg}</div>`
      : `<div class="cmarg-item-thumb" style="background:#e8f0f8;color:#bbb;font-size:14px;display:flex;align-items:center;justify-content:center;">⬜</div>`;
    div.innerHTML = `${svgThumb}
      <div class="cmarg-item-info">
        <div class="cmarg-item-name">${esc(item.name)}</div>
        <div class="cmarg-item-id">${esc(item.id)}</div>
      </div>
      <span class="material-symbols-outlined cmarg-item-check">check_circle</span>`;
    div.onclick = () => selectCmargItem(item.id);
    list.appendChild(div);
  });
}

function selectCmargItem(id) {
  CMARG._selectedId = id;
  filterCmargLibrary(document.getElementById('cmargSearch')?.value || '');
  const row = document.getElementById('cmargSelectionRow');
  if (row) row.style.display = 'block';
  // Hide colour row for "No Margin" since it has no colour
  const colorRow = document.querySelector('.cmarg-color-row');
  if (colorRow) colorRow.style.display = id === '__none__' ? 'none' : '';
  // Update the apply button label
  const applyBtn = document.querySelector('.cmarg-add-btn[onclick="addSelectedCmarg()"]');
  if (applyBtn) {
    if (id === '__none__') {
      applyBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:14px;">block</span>Clear Margin from Pages';
      applyBtn.style.borderColor = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))';
      applyBtn.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))';
      applyBtn.style.background = 'hsl(calc(340.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(80.0% * var(--sc-rs,1)) calc(94.1% + var(--sc-rl,0%)))';
    } else {
      applyBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:14px;">add_circle</span>Add to Document';
      applyBtn.style.borderColor = '';
      applyBtn.style.color = '';
      applyBtn.style.background = '';
    }
  }
}

function addSelectedCmarg() {
  if (!CMARG._selectedId) { showToast('Select a margin from the library first', 'info'); return; }
  const pages = document.getElementById('cmargPages')?.value?.trim() || 'all';
  const totalPages = document.querySelectorAll('#editorArea .page').length;
  const newPageSet = parseCmargPages(pages, totalPages);

  // "No Margin" — clear any active margin designs from the selected pages
  if (CMARG._selectedId === '__none__') {
    CMARG.active = CMARG.active.filter(a => {
      const existing = parseCmargPages(a.pages, totalPages);
      const remaining = new Set([...existing].filter(p => !newPageSet.has(p)));
      if (remaining.size === 0) return false;
      if (remaining.size !== existing.size) {
        a.pages = [...remaining].sort((x,y)=>x-y).join(',');
      }
      return true;
    });
    renderCmargActiveList();
    applyPageMarginDesigns();
    showToast('Margin cleared from selected pages', 'success');
    if (typeof pushCustomMarginsState === 'function') pushCustomMarginsState();
    return;
  }

  const all = allCmargItems();
  const item = all.find(m => m.id === CMARG._selectedId);
  if (!item) return;
  const color = document.getElementById('cmargColor')?.value || '#1976d2';

  // Enforce one margin per page: remove/trim any existing active margins that overlap
  CMARG.active = CMARG.active.filter(a => {
    const existing = parseCmargPages(a.pages, totalPages);
    const remaining = new Set([...existing].filter(p => !newPageSet.has(p)));
    if (remaining.size === 0) return false;
    if (remaining.size !== existing.size) {
      a.pages = [...remaining].sort((x,y)=>x-y).join(',');
    }
    return true;
  });
  CMARG.active.push({
    id: item.id,
    name: item.name,
    color: color,
    pages: pages,
    source: 'pmarg',
    svg: item.svg || '',
  });
  renderCmargActiveList();
  applyPageMarginDesigns();
  showToast(`Margin "${item.name}" applied`, 'success');
  if (typeof pushCustomMarginsState === 'function') pushCustomMarginsState();
}

function removeCmarg(idx) {
  CMARG.active.splice(idx, 1);
  renderCmargActiveList();
  applyPageMarginDesigns();
  if (typeof pushCustomMarginsState === 'function') pushCustomMarginsState();
}

function changeCmargColor(idx, color) {
  if (CMARG.active[idx]) {
    CMARG.active[idx].color = color;
    applyPageMarginDesigns();
    renderCmargActiveList();
    if (typeof pushCustomMarginsState === 'function') pushCustomMarginsState();
  }
}

function renderCmargActiveList() {
  const sec = document.getElementById('cmargActiveSection');
  const list = document.getElementById('cmargActiveList');
  if (!sec || !list) return;
  if (CMARG.active.length === 0) { sec.style.display = 'none'; list.innerHTML = ''; return; }
  sec.style.display = 'block';
  list.innerHTML = '';
  CMARG.active.forEach((a, i) => {
    const div = document.createElement('div');
    div.className = 'cmarg-active-item';
    const thumbSvg = a.svg ? `<svg viewBox="0 0 210 297" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:100%;">${recolorSvgContent(a.svg, a.color)}</svg>` : '';
    div.innerHTML = `<div style="width:18px;height:24px;border:1px solid #ddd;border-radius:2px;overflow:hidden;flex-shrink:0;background:#fff;">${thumbSvg}</div>
      <div class="cmarg-active-item-name">${esc(a.name)}</div>
      <div class="cmarg-active-pages">pg: ${esc(a.pages)}</div>
      <button class="cc-swatch-btn cc-sm" title="Change colour" onclick="openColorChooserDynamic(this,'changeCmargColor',${i})"><span class="cc-swatch-fill" style="background:${a.color}"></span></button>
      <input type="color" value="${a.color}" style="display:none;" oninput="changeCmargColor(${i},this.value)"/>
      <button class="cmarg-remove-btn" onclick="removeCmarg(${i})" title="Remove">
        <span class="material-symbols-outlined" style="font-size:15px;">close</span>
      </button>`;
    list.appendChild(div);
  });
}




function parseCmargPages(str, totalPages) {
  if (!str || str.trim() === 'all' || str.trim() === '') {
    return new Set(Array.from({length: totalPages}, (_, i) => i + 1));
  }
  const set = new Set();
  str.split(',').forEach(part => {
    part = part.trim();
    if (part.includes('-')) {
      const [a, b] = part.split('-').map(Number);
      for (let i = a; i <= b; i++) if (i >= 1 && i <= totalPages) set.add(i);
    } else {
      const n = parseInt(part);
      if (!isNaN(n) && n >= 1 && n <= totalPages) set.add(n);
    }
  });
  return set;
}

function recolorSvgContent(svgStr, color) {
  // Strip outer <svg> tag to get inner content only
  const inner = svgStr.replace(/<svg[^>]*>/i, '').replace(/<\/svg>\s*$/i, '');
  let result = inner
    .replace(/fill="(?!none)[^"]*"/gi, `fill="${color}"`)
    .replace(/stroke="(?!none)[^"]*"/gi, `stroke="${color}"`)
    .replace(/fill:\s*(?!none)[^;}"]+/gi, `fill:${color}`)
    .replace(/stroke:\s*(?!none)[^;}"]+/gi, `stroke:${color}`)
    .replace(/fill="currentColor"/gi, `fill="${color}"`)
    .replace(/stroke="currentColor"/gi, `stroke="${color}"`);
  // If nothing was colored, inject fill on all shape elements
  if (!result.match(/fill="/i) && !result.match(/stroke="/i)) {
    result = result.replace(/(<(?:path|rect|circle|ellipse|polygon|polyline|line)[^>]*?)(\/?>)/gi,
      (m, pre, end) => pre + ` fill="${color}"` + end);
  }
  return result;
}

function applyPageMarginDesigns() {
  document.querySelectorAll('#editorArea .page-margin-overlay').forEach(el => el.remove());
  if (!CMARG.enabled || CMARG.active.length === 0) return;

  const pages = document.querySelectorAll('#editorArea .page');
  const total = pages.length;

  pages.forEach((page, idx) => {
    const pageNum = idx + 1;
    const applicable = CMARG.active.filter(a => parseCmargPages(a.pages, total).has(pageNum));
    if (applicable.length === 0) return;

    const overlay = document.createElement('div');
    overlay.className = 'page-margin-overlay';

    applicable.forEach(a => {
      if (!a.svg) return;
      const vbMatch = a.svg.match(/viewBox="([^"]+)"/i);
      const vb = vbMatch ? vbMatch[1] : '0 0 210 297';
      const recolored = recolorSvgContent(a.svg, a.color);
      const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svgEl.setAttribute('viewBox', vb);
      svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      svgEl.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
      svgEl.innerHTML = recolored;
      overlay.appendChild(svgEl);
    });

    page.appendChild(overlay);
  });
}

/* ═══════════════════════════════════════════════════════
   CUSTOM TABLE DESIGNS (CTAB)
   Fetches design presets from ctab.json. Each design maps a
   colour code to one or more spreadsheet-style cell refs, e.g.:
   { "id":"ocean", "name":"Ocean Blue",
     "cells": { "#1976d2":"A1-C1,A3", "#e3f2fd":"A2-C2" } }
   Refs support single cells (A1), row ranges (A1-C1), column
   ranges (A1-A3) and rectangular ranges (A1-B2). Cells outside
   the current table's rows/cols are simply skipped, and the
   design is re-applied whenever the table is resized so it
   always renders whatever it has.
═══════════════════════════════════════════════════════ */
const CTAB = {
  enabled: false,
  library: [],          // fetched from ctab.json
  custom: [],           // reserved for future user-defined designs
  activeDesign: null,    // {id, name, cells, map}
  defaultDesignId: (function(){ try { return localStorage.getItem('sc_ctab_default') || null; } catch(e){ return null; } })(),
  _libraryLoaded: false,
  _selectedId: null,
};

/* ── Spreadsheet-style cell reference parsing ── */
function ctabColToIndex(letters) {
  let n = 0;
  const s = String(letters).toUpperCase();
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i) - 64; // 'A' -> 1
    if (code < 1 || code > 26) return -1;
    n = n * 26 + code;
  }
  return n - 1; // 0-indexed
}
function ctabParseRef(ref) {
  const m = String(ref).trim().match(/^([A-Za-z]+)(\d+)$/);
  if (!m) return null;
  const c = ctabColToIndex(m[1]);
  const r = parseInt(m[2], 10) - 1;
  if (c < 0 || r < 0 || isNaN(r)) return null;
  return { r, c };
}
// "A1" -> [{r,c}]; "A1-C1" / "A1-A3" / "A1-B2" -> full rectangle between the two corners
function ctabParseRange(part) {
  const bits = String(part).trim().split('-').map(s => s.trim()).filter(Boolean);
  if (bits.length === 1) {
    const a = ctabParseRef(bits[0]);
    return a ? [a] : [];
  }
  if (bits.length === 2) {
    const a = ctabParseRef(bits[0]), b = ctabParseRef(bits[1]);
    if (!a || !b) return [];
    const out = [];
    for (let r = Math.min(a.r, b.r); r <= Math.max(a.r, b.r); r++) {
      for (let c = Math.min(a.c, b.c); c <= Math.max(a.c, b.c); c++) out.push({ r, c });
    }
    return out;
  }
  return [];
}
// "A1-A3,B1,C2-C3" -> flattened list of {r,c}, accepts an array of ref strings too
function ctabParseCellList(strOrArr) {
  const str = Array.isArray(strOrArr) ? strOrArr.join(',') : String(strOrArr || '');
  const out = [];
  str.split(',').forEach(part => { if (part.trim()) out.push(...ctabParseRange(part)); });
  return out;
}
// Build a flat "{r}_{c}" -> colour map from a design's { colour: refString } cells object
function ctabBuildMap(design) {
  const map = {};
  const cells = (design && design.cells) || {};
  Object.keys(cells).forEach(color => {
    ctabParseCellList(cells[color]).forEach(({ r, c }) => { map[`${r}_${c}`] = color; });
  });
  return map;
}

function allCtabItems() {
  const ids = new Set();
  const all = [];
  [...CTAB.library, ...CTAB.custom].forEach(item => {
    if (!ids.has(item.id)) { ids.add(item.id); all.push(item); }
  });
  return all;
}

function toggleCustomTableDesign(enabled) {
  CTAB.enabled = enabled;
  const sec = document.getElementById('customTableSection');
  if (sec) sec.classList.toggle('active', enabled);
  if (enabled && !CTAB._libraryLoaded) loadCtabLibrary();
  if (!enabled) {
    CTAB.activeDesign = null;
    CTAB._selectedId = null;
    renderTblPreview();
  }
}

async function loadCtabLibrary() {
  CTAB._libraryLoaded = true;
  try {
    const r = await fetch('https://mahi902.github.io/Oryn/ctab.json');
    if (!r.ok) throw new Error('Network error');
    const data = await r.json();
    CTAB.library = Array.isArray(data) ? data : (data.tables || data.designs || []);
  } catch (e) {
    CTAB.library = [];
    console.warn('[CTAB] Could not load ctab.json:', e.message);
  }
  renderCtabLibrary(allCtabItems());
  const empty = document.getElementById('ctabLibraryEmpty');
  if (empty && CTAB.library.length === 0 && CTAB.custom.length === 0) empty.textContent = 'Could not load library.';
  // Auto-apply the saved default design (e.g. on a freshly opened table modal)
  if (CTAB.defaultDesignId && !CTAB.activeDesign) {
    const found = allCtabItems().find(d => d.id === CTAB.defaultDesignId);
    if (found) selectCtabItem(found.id);
  }
}

function filterCtabLibrary(q) {
  const lq = q.toLowerCase();
  const items = allCtabItems().filter(m => !lq || m.name.toLowerCase().includes(lq) || m.id.toLowerCase().includes(lq));
  renderCtabLibrary(items);
}

function ctabThumbSvg(item) {
  const map = ctabBuildMap(item);
  let maxR = 3, maxC = 3; // sensible minimum so tiny designs still look like a table
  Object.keys(map).forEach(k => {
    const [r, c] = k.split('_').map(Number);
    if (r > maxR) maxR = r;
    if (c > maxC) maxC = c;
  });
  const rows = Math.min(maxR + 1, 50); // numbers: 1-50
  const cols = Math.min(maxC + 1, 20); // letters: A-T
  let cells = '';
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    cells += `<div class="ctab-thumb-cell" style="background:${map[`${r}_${c}`] || '#fff'}"></div>`;
  }
  return `<div class="ctab-thumb-grid" style="grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr);">${cells}</div>`;
}
function ctabPlainThumb() {
  const rows = 5, cols = 6;
  let cells = '';
  for (let i = 0; i < rows * cols; i++) cells += `<div class="ctab-thumb-cell"></div>`;
  return `<div class="ctab-thumb-grid" style="grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr);">${cells}</div>`;
}

function renderCtabLibrary(items) {
  const list = document.getElementById('ctabLibraryList');
  if (!list) return;
  list.innerHTML = '';

  // "Plain" section — always shown first, mirrors the built-in Table Borders options
  const plainTitle = document.createElement('div');
  plainTitle.className = 'ctab-gallery-title';
  plainTitle.textContent = 'Plain';
  list.appendChild(plainTitle);

  const plainGrid = document.createElement('div');
  plainGrid.className = 'ctab-gallery';
  const noneBtn = document.createElement('button');
  noneBtn.type = 'button';
  noneBtn.className = 'ctab-swatch' + (CTAB._selectedId === '__none__' ? ' selected' : '');
  noneBtn.title = 'No Design';
  noneBtn.dataset.id = '__none__';
  noneBtn.innerHTML = ctabPlainThumb();
  noneBtn.onclick = () => selectCtabItem('__none__');
  plainGrid.appendChild(noneBtn);
  list.appendChild(plainGrid);

  if (!items || items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'cmarg-empty';
    empty.id = 'ctabLibraryEmpty';
    empty.textContent = 'No styles found.';
    list.appendChild(empty);
    return;
  }

  // Group into sections by an optional "category" field (defaults to one bucket)
  const groups = {};
  items.forEach(item => {
    const g = item.category || 'Table Styles';
    (groups[g] = groups[g] || []).push(item);
  });
  Object.keys(groups).forEach(groupName => {
    const title = document.createElement('div');
    title.className = 'ctab-gallery-title';
    title.textContent = groupName;
    list.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'ctab-gallery';
    groups[groupName].forEach(item => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ctab-swatch' + (CTAB._selectedId === item.id ? ' selected' : '');
      btn.title = item.name;
      btn.dataset.id = item.id;
      btn.innerHTML = ctabThumbSvg(item);
      btn.onclick = () => selectCtabItem(item.id);
      grid.appendChild(btn);
    });
    list.appendChild(grid);
  });
}

function selectCtabItem(id) {
  CTAB._selectedId = id;
  filterCtabLibrary(document.getElementById('ctabSearch')?.value || '');
  if (id === '__none__') {
    CTAB.activeDesign = null;
  } else {
    const item = allCtabItems().find(d => d.id === id);
    if (!item) return;
    CTAB.activeDesign = { ...item, map: ctabBuildMap(item) };
  }
  applyCtabDesignToTbl();
  renderTblPreview();
  const defRow = document.getElementById('ctabDefaultRow');
  if (defRow) defRow.style.display = id === '__none__' ? 'none' : 'flex';
  const defChk = document.getElementById('ctabSetDefault');
  if (defChk) defChk.checked = CTAB.defaultDesignId === id;
}

// Colours every cell the active design has a ref for, as long as that cell
// exists within the table's current rows/cols. Safe to call repeatedly —
// e.g. after every resize — since it only ever fills in matching cells.
function applyCtabDesignToTbl() {
  if (!CTAB.activeDesign) return;
  const map = CTAB.activeDesign.map;
  Object.keys(map).forEach(key => {
    const [r, c] = key.split('_').map(Number);
    if (r < TBL.rows && c < TBL.cols) {
      TBL.cellStyles[key] = { ...(TBL.cellStyles[key] || {}), fillType: 'solid', fill: map[key] };
    }
  });
}

function toggleCtabSetDefault(checked) {
  try {
    if (checked && CTAB.activeDesign) {
      CTAB.defaultDesignId = CTAB.activeDesign.id;
      localStorage.setItem('sc_ctab_default', CTAB.activeDesign.id);
      showToast('Set as default table design', 'success');
    } else {
      CTAB.defaultDesignId = null;
      localStorage.removeItem('sc_ctab_default');
    }
  } catch (e) { /* localStorage unavailable — default just won't persist */ }
}

/* ═══════════════════════════════════════════════════════
   EXPORT
═══════════════════════════════════════════════════════ */
function openExportModal() {
  if (!_scGate('openExportModal')) return;
  if (window._exportBlocked) { showToast('The document contains offensive word(s).', 'error'); return; }
  openMdl('exportMdl');
}
async function doExport(fmt) {
  refreshSpecialBtns();
  closeMdl('exportMdl');
  await scEnlargePrep();
  if (fmt === 'pdf') { exportPDF(); }
  else if (fmt === 'scd') { exportSCDWithOpts(); }
  else if (fmt === 'docx') { exportDOCX(); }
  else if (fmt === 'txt') { exportTXTWithOpts(); }
  else if (fmt === 'jpg') { exportImgWithOpts(); }
}

async function exportPDF() {
  lazyHydrateAll(false);
  openMdl('pdfMdl');
  document.getElementById('pdfTitle').textContent = 'Generating PDF…';
  document.getElementById('pdfStatus').textContent = 'Preparing…';
  document.getElementById('pdfFill').style.width = '5%';
  document.getElementById('pdfActions').style.display = 'none';
  // Reset download button label
  const dlBtn = document.getElementById('pdfDlBtn');
  dlBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:16px">download</span>Download PDF';

  try {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      throw new Error('PDF library not loaded. Please check your internet connection and reload.');
    }
    const {jsPDF} = window.jspdf;
    const pdf = new jsPDF({ unit: 'mm', format: pgPdfFormat(pgOf(document.querySelector('#editorArea .page'))), orientation: pgOf(document.querySelector('#editorArea .page')).w > pgOf(document.querySelector('#editorArea .page')).h ? 'landscape' : 'portrait' });
    window._pdfFormFieldQueue = []; window._pdfVideoQueue = [];
    let pages = [...document.querySelectorAll('#editorArea .page')];
    if (Array.isArray(S.exportPageFilter)) pages = pages.filter((_, idx) => S.exportPageFilter.includes(idx + 1));
    const quality = Math.min(1, Math.max(0.1, (EXP.pdfQuality || 100) / 100));
    const origZ = S.zoom; S.zoom = 100; applyZoom();
    hideRulersForExport();
    await delay(150);

    for (let i = 0; i < pages.length; i++) {
      document.getElementById('pdfStatus').textContent = `Rendering page ${i+1} of ${pages.length}…`;
      document.getElementById('pdfFill').style.width = (10 + (i / pages.length) * 85) + '%';
      if (i % 4 === 0) await delay(20); // let DOM update

      const clone = pages[i].cloneNode(true);
      // BUGFIX: this used to blow away the clone's entire style attribute
      // with a hardcoded 'background:#fff', which wiped out any custom page
      // background (color/gradient) the user had set via updateBackground()
      // — that's set as inline style on the very same .page element. Only
      // set the properties needed to position the clone off-screen for
      // rasterization; leave whatever background/padding cloneNode already
      // copied over untouched. html2canvas's own backgroundColor option
      // below still guarantees a solid (non-transparent) canvas either way.
      clone.style.position = 'absolute';
      clone.style.left = '-9999px';
      clone.style.top = '0';
      clone.style.width = '794px';
      // Lock indicators are editor controls, not document content. Remove
      // the class from the export-only clone so the pseudo-element is never
      // painted into the PDF image. The live editor is untouched.
      clone.querySelectorAll('.sc-banner.sc-banner-locked').forEach(b => b.classList.remove('sc-banner-locked'));
      document.body.appendChild(clone);
      try {
        await delay(pages.length > 12 ? 10 : 100);

        // Measure fillable fields (and blank their preview text) BEFORE
        // rasterizing, so the screenshot doesn't capture stale preview
        // text sitting underneath the real, interactive AcroForm widget
        // that will later occupy that same spot. The clone is disposable,
        // so there's nothing to restore afterward.
        const PW2 = clone.offsetWidth, PH2 = clone.offsetHeight;
        const sx2 = 210 / PW2, sy2 = 297 / PH2;
        const CR2 = clone.getBoundingClientRect();
        collectFillableFields(i, clone, CR2, sx2, sy2, SCANNED_PDF_INTERACTIVE_TYPES);
        prepFieldsForAcroFormCapture(clone, SCANNED_PDF_INTERACTIVE_TYPES);

        const canvas = await h2c(clone, {
          scale: 2,
          useCORS: true,
          allowTaint: true,
          backgroundColor: '#ffffff',
          logging: false,
          width: clone.offsetWidth,
          height: clone.offsetHeight,
        });

        const _d = pgOf(pages[i]), _o = _d.w > _d.h ? 'landscape' : 'portrait';
        if (i > 0) pdf.addPage(pgPdfFormat(_d), _o);
        else if (Math.abs(_d.w * 10 - pdf.internal.pageSize.getWidth()) > .5 || Math.abs(_d.h * 10 - pdf.internal.pageSize.getHeight()) > .5) { pdf.addPage(pgPdfFormat(_d), _o); pdf.deletePage(1); }
        const imgData = canvas.toDataURL('image/jpeg', quality);
        pdf.addImage(imgData, 'JPEG', 0, 0, _d.w * 10, _d.h * 10, '', 'FAST');

        // Link & button annotations (a[href] elements)
        clone.querySelectorAll('a[href]').forEach(a => {
          const raw = a.getAttribute('href') || '';
          if (!raw || raw.startsWith('javascript') || raw === '#' || raw.startsWith('#')) return;
          const dest = _pdfLinkHref(raw, a.dataset.noRedir === 'true');
          try {
            [...a.getClientRects()].forEach(r => {
              if (r.width < 1 || r.height < 1) return;
              const relX = r.left - CR2.left, relY = r.top - CR2.top;
              if (relX < -2 || relY < -2) return;
              pdf.link(relX * sx2, relY * sy2, r.width * sx2, r.height * sy2, { url: dest });
            });
          } catch(e) {}
        });

        // Image onclick link annotations
        clone.querySelectorAll('img[data-img-onclick]').forEach(img => {
          const href = imgExportHref(img);
          if (!href) return;
          try {
            const r = img.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) return;
            const relX = r.left - CR2.left, relY = r.top - CR2.top;
            if (relX < -2 || relY < -2) return;
            pdf.link(relX * sx2, relY * sy2, r.width * sx2, r.height * sy2, { url: href });
          } catch(e) {}
        });

        addMapPinLinksToPDF(pdf, clone, CR2, sx2, sy2);

        // Banner actions use the same real PDF hyperlink annotations as
        // ordinary document buttons/links. The banner is rasterized for the
        // visual layer, so its editor JavaScript cannot carry into the PDF.
        addBannerActionLinks(pdf, clone, CR2, sx2, sy2);
        addFormFieldLinksToPDF(pdf, clone, CR2, sx2, sy2); scVideoPdfQueue(pdf, clone, CR2, sx2, sy2);
      } finally {
        // Always detach — an exception above (e.g. html2canvas) must not
        // leave this .page clone stuck in document.body, where it would
        // get counted as a real extra page by later unscoped queries.
        clone.remove();
      }
    }

    S.zoom = origZ; applyZoom();
    restoreRulersAfterExport();
    if (window._pdfFormFieldQueue.length) {
      document.getElementById('pdfStatus').textContent = 'Adding fillable form fields\u2026';
      const rawBytes = pdf.output('arraybuffer');
      const filledBytes = await buildRealPdfFormFields(rawBytes, window._pdfFormFieldQueue);
      S.pdfBlob = new Blob([filledBytes], { type: 'application/pdf' });
    } else {
      S.pdfBlob = pdf.output('blob');
    }
    await _pdfApplyVideos();
    await _pdfApplyPassword();
    document.getElementById('pdfFill').style.width = '100%';
    document.getElementById('pdfStatus').textContent = 'Done! Your PDF is ready.';
    document.getElementById('pdfActions').style.display = 'flex';
    dlBtn.onclick = () => {
      dlBlob(S.pdfBlob, safeFile(getTitle()) + '.pdf');
      closeMdl('pdfMdl');
      showToast('PDF downloaded', 'success');
    };
  } catch(err) {
    restoreRulersAfterExport();
    document.getElementById('pdfStatus').textContent = 'Error: ' + err.message;
    document.getElementById('pdfFill').style.background = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))';
    document.getElementById('pdfFill').style.width = '100%';
    document.getElementById('pdfActions').style.display = 'flex';
    dlBtn.style.display = 'none';
    showToast('PDF export failed: ' + err.message, 'error');
    console.error('[PDF Export]', err);
  }
}

function exportSCD() {
  lazyHydrateAll(false);
  if (!_scGate('exportSCD')) return;
  try {
    const data = collectData();
    const json = JSON.stringify(data, null, 2);
    dlBlob(new Blob([json], {type:'application/x-sugarcane-document'}), safeFile(getTitle()) + '.scd');
    DOC._lastJson  = JSON.stringify(data);
    DOC._lastTitle = getTitle() || 'Untitled Document';
    DOC.schedule();
    showToast('Exported as .scd', 'success');
  } catch(err) { showToast('Export failed: ' + err.message, 'error'); }
}

/* ═══════════════════════════════════════════════════════
   DOCX EXPORT — native OOXML writer (no HTML-as-Word).
   Produces a real .docx package (zip: [Content_Types].xml,
   _rels, word/document.xml, styles, numbering, settings,
   per-page header/footer parts, media) readable by Word,
   LibreOffice, Google Docs, Pages, OnlyOffice, WPS, etc.
═══════════════════════════════════════════════════════ */
const DX = (() => {
  const enc = new TextEncoder();
  /* ---- ZIP (store) ---- */
  const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) {
    const parts = [], central = []; let off = 0;
    const d = new Date(), dt = ((d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate()) & 0xFFFF, tm = (d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1) & 0xFFFF;
    for (const f of files) {
      const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30)); lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, tm, true); lh.setUint16(12, dt, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, data);
      const ch = new DataView(new ArrayBuffer(46)); ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint16(12, tm, true); ch.setUint16(14, dt, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
      central.push(new Uint8Array(ch.buffer), name);
      off += 30 + name.length + data.length;
    }
    let cs = 0; central.forEach(c => cs += c.length);
    const end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cs, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }
  /* ---- helpers ---- */
  const X = s => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const px2tw = v => Math.round((parseFloat(v) || 0) * 15);
  const EMU = 9525;
  const hex = c => {
    if (!c) return null; const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null;
    const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(parseFloat); if (p.length > 3 && p[3] === 0) return null; if (p.length > 3 && p[3] < 0.15) return null;
    return p.slice(0, 3).map(n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('').toUpperCase();
  };
  const dataToBytes = url => { const b = atob(url.split(',')[1]); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  const loadImg = src => new Promise(res => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  const LIST_FMT = { decimal: 'decimal', 'decimal-leading-zero': 'decimalZero', 'lower-alpha': 'lowerLetter', 'lower-latin': 'lowerLetter', 'upper-alpha': 'upperLetter', 'upper-latin': 'upperLetter', 'lower-roman': 'lowerRoman', 'upper-roman': 'upperRoman', 'lower-greek': 'lowerLetter' };
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w10="urn:schemas-microsoft-com:office:word"';

  /* ---- builder state ---- */
  function Builder(quality) {
    const B = { media: [], mediaN: 0, nums: [], docPr: 1, quality, linkCache: new Map(), imgCache: new Map() };
    B.newNum = (fmt) => { const id = B.nums.length + 1; B.nums.push(fmt); return id; };
    B.docPrId = () => B.docPr++;
    return B;
  }
  function Part(B, maxW) { return { B, rels: [], rid: 1, maxW, addRel(type, target, ext) { const id = 'rId' + (this.rid++); this.rels.push({ id, type, target, ext }); return id; } }; }

  async function rasterEl(B, el, w, h) {
    /* returns {bytes, ext, w, h} from IMG / SVG / CANVAS */
    const tag = el.tagName.toLowerCase();
    let img = null, tw = w, th = h;
    if (tag === 'canvas') { const u = el.toDataURL('image/png'); return { bytes: dataToBytes(u), ext: 'png', w: w || el.width, h: h || el.height }; }
    if (tag === 'img') {
      const src = el.currentSrc || el.src; if (!src) return null;
      const key = src.length < 300 ? src : src.length + src.slice(-120) + src.slice(0, 120);
      img = await loadImg(src); if (!img) return null;
      if (!tw) tw = img.naturalWidth; if (!th) th = img.naturalHeight;
    } else {
      /* inline SVG */
      const c = el.cloneNode(true); c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); c.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
      if (!tw) tw = parseFloat(el.getAttribute('width')) || el.viewBox?.baseVal?.width || 300; if (!th) th = parseFloat(el.getAttribute('height')) || el.viewBox?.baseVal?.height || 150;
      if (!c.getAttribute('viewBox')) c.setAttribute('viewBox', `0 0 ${tw} ${th}`);
      c.setAttribute('width', tw); c.setAttribute('height', th);
      const cc = getComputedStyle(el).color || '#000';
      let s = new XMLSerializer().serializeToString(c).replace(/currentColor/g, cc);
      img = await loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s)); if (!img) return null;
    }
    const sc = Math.min(2, 3000 / Math.max(tw, th, 1)), cv = document.createElement('canvas');
    const nw = img.naturalWidth || tw, nh = img.naturalHeight || th;
    const k = tag === 'img' ? Math.min(1, 3000 / Math.max(nw, nh)) : sc;
    cv.width = Math.max(1, Math.round((tag === 'img' ? nw : tw) * k)); cv.height = Math.max(1, Math.round((tag === 'img' ? nh : th) * k));
    const ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0, cv.width, cv.height);
    const src = tag === 'img' ? (el.currentSrc || el.src) : '';
    const alpha = tag !== 'img' || /png|webp|gif|svg/i.test(src);
    let ext = 'png', url;
    if (!alpha && B.quality < 1) { const c2 = document.createElement('canvas'); c2.width = cv.width; c2.height = cv.height; const x2 = c2.getContext('2d'); x2.fillStyle = '#fff'; x2.fillRect(0, 0, c2.width, c2.height); x2.drawImage(cv, 0, 0); url = c2.toDataURL('image/jpeg', B.quality); ext = 'jpeg'; }
    else url = cv.toDataURL('image/png');
    return { bytes: dataToBytes(url), ext, w: tw, h: th };
  }
  function drawingXml(B, rid, w, h, alt, anchor) {
    const cx = Math.round(w * EMU), cy = Math.round(h * EMU), id = B.docPrId();
    const g = `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
    if (anchor) return `<w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="0" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="Overlay ${id}" descr="${X(alt)}"/><wp:cNvGraphicFramePr/>${g}</wp:anchor></w:drawing>`;
    return `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${id}" name="Picture ${id}" descr="${X(alt)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>${g}</wp:inline></w:drawing>`;
  }
  async function imageRun(part, el, w, h, hrefRid, anchor) {
    const B = part.B;
    const r = await rasterEl(B, el, w, h); if (!r) return '';
    let sw = w || r.w, sh = h || r.h; if (!sw || !sh) { sw = r.w; sh = r.h; }
    if (!anchor && sw > part.maxW) { sh = sh * part.maxW / sw; sw = part.maxW; }
    const n = ++B.mediaN, name = `media/image${n}.${r.ext}`; B.media.push({ name: 'word/' + name, data: r.bytes });
    const rid = part.addRel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', name);
    const d = drawingXml(B, rid, sw, sh, el.getAttribute?.('alt') || '', anchor);
    return `<w:r>${d}</w:r>`;
  }

  /* ---- style → run props ---- */
  function runPr(cs, el, extra) {
    let p = '';
    const fam = (cs.fontFamily || '').split(',')[0].replace(/["']/g, '').trim();
    if (fam) p += `<w:rFonts w:ascii="${X(fam)}" w:hAnsi="${X(fam)}" w:cs="${X(fam)}" w:eastAsia="${X(fam)}"/>`;
    const fw = parseInt(cs.fontWeight) || (cs.fontWeight === 'bold' ? 700 : 400);
    if (fw >= 600) p += '<w:b/><w:bCs/>';
    if (cs.fontStyle === 'italic' || cs.fontStyle === 'oblique') p += '<w:i/><w:iCs/>';
    if (cs.fontVariantCaps === 'small-caps' || /small-caps/.test(cs.fontVariant || '')) p += '<w:smallCaps/>';
    const col = hex(cs.color); if (col) p += `<w:color w:val="${col}"/>`;
    const ls = parseFloat(cs.letterSpacing); if (ls) p += `<w:spacing w:val="${Math.round(ls * 15)}"/>`;
    const fs = parseFloat(cs.fontSize); if (fs) p += `<w:sz w:val="${Math.max(2, Math.round(fs * 1.5))}"/><w:szCs w:val="${Math.max(2, Math.round(fs * 1.5))}"/>`;
    const td = (cs.textDecorationLine || cs.textDecoration || '');
    const spell = el && el.classList && el.classList.contains('spell-error');
    if (!spell && /underline/.test(td)) p += '<w:u w:val="single"/>';
    if (/line-through/.test(td)) p += '<w:strike/>';
    const bg = hex(cs.backgroundColor); if (bg) p += `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>`;
    const va = cs.verticalAlign; if (va === 'super') p += '<w:vertAlign w:val="superscript"/>'; else if (va === 'sub') p += '<w:vertAlign w:val="subscript"/>';
    return p + (extra || '');
  }
  const isBlockDisp = d => d && !/^(inline|inline-block|inline-flex|inline-grid|contents|ruby|none)/.test(d) && !/^table-(cell|row)/.test(d) ? true : false;
  const INLINE_TAGS = new Set(['span', 'a', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'ins', 'sub', 'sup', 'code', 'mark', 'small', 'big', 'font', 'abbr', 'cite', 'q', 'kbd', 'samp', 'var', 'label', 'time', 'img', 'br', 'input', 'select', 'textarea', 'button', 'svg', 'canvas', 'wbr']);
  const SKIP_TAGS = new Set(['script', 'style', 'template', 'noscript', 'link', 'meta', 'head', 'iframe', 'object', 'embed', 'audio', 'video']);
  const isSkippable = el => {
    if (SKIP_TAGS.has(el.tagName.toLowerCase())) return true;
    const c = el.classList; if (!c) return false;
    if (c.contains('watermark') || c.contains('resize-handle') || c.contains('sc-remote-caret') || c.contains('page-break-ui') || c.contains('sc-page-restricted-overlay')) return true;
    if (el.getAttribute('data-export') === 'skip' || el.hasAttribute('data-no-export')) return true;
    return false;
  };

  /* ---- paragraph building ---- */
  function ParaCtx(part, cs) { return { part, runs: [], cs, forced: null }; }
  function alignOf(cs) { const a = cs.textAlign; return a === 'center' ? 'center' : a === 'right' || a === 'end' ? 'right' : a === 'justify' ? 'both' : null; }
  function pPr(cs, o) {
    o = o || {}; let p = '';
    if (o.style) p += `<w:pStyle w:val="${o.style}"/>`;
    if (o.keepNext) p += '<w:keepNext/>';
    if (o.numId) p += `<w:numPr><w:ilvl w:val="${o.ilvl || 0}"/><w:numId w:val="${o.numId}"/></w:numPr>`;
    let bd = '';
    if (o.borders) bd = o.borders;
    if (bd) p += `<w:pBdr>${bd}</w:pBdr>`;
    const bg = o.shade !== undefined ? o.shade : hex(cs.backgroundColor); if (bg) p += `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>`;
    const mt = px2tw(cs.marginTop), mb = px2tw(cs.marginBottom);
    p += `<w:spacing w:before="${o.before ?? mt}" w:after="${o.after ?? mb}"`;
    const lh = parseFloat(cs.lineHeight), fs = parseFloat(cs.fontSize);
    if (lh && fs && !isNaN(lh)) p += ` w:line="${Math.max(120, Math.round(lh / fs * 240))}" w:lineRule="auto"`;
    p += '/>';
    let left = o.left ?? (px2tw(cs.paddingLeft) + px2tw(cs.marginLeft)); const right = o.right ?? (px2tw(cs.paddingRight) + px2tw(cs.marginRight));
    const ti = o.hanging ? `w:hanging="${o.hanging}"` : (parseFloat(cs.textIndent) ? `w:firstLine="${px2tw(cs.textIndent)}"` : '');
    if (left > 0 || right > 0 || ti) p += `<w:ind w:left="${Math.max(0, left)}" w:right="${Math.max(0, right)}" ${ti}/>`;
    const al = alignOf(cs); if (al) p += `<w:jc w:val="${al}"/>`;
    if (o.sect) p += o.sect;
    return `<w:pPr>${p}</w:pPr>`;
  }
  const textRun = (cs, el, text, pre, extraRPr) => {
    if (!text) return '';
    let t = text; const tt = cs.textTransform; if (tt === 'uppercase') t = t.toUpperCase(); else if (tt === 'lowercase') t = t.toLowerCase(); else if (tt === 'capitalize') t = t.replace(/\b(\p{L})/gu, m => m.toUpperCase());
    const rp = `<w:rPr>${runPr(cs, el, extraRPr)}</w:rPr>`;
    if (!pre) return `<w:r>${rp}<w:t xml:space="preserve">${X(t)}</w:t></w:r>`;
    return t.split(/(\n|\t)/).map(seg => seg === '\n' ? `<w:r>${rp}<w:br/></w:r>` : seg === '\t' ? `<w:r>${rp}<w:tab/></w:r>` : seg ? `<w:r>${rp}<w:t xml:space="preserve">${X(seg)}</w:t></w:r>` : '').join('');
  };

  const NS_ = n => getComputedStyle(n && n.nodeType === 1 && !n._proxy ? n : (n.parentElement || document.body));
  /* ---- main DOM → blocks walker ---- */
  async function blocks(part, root, ctx) {
    /* ctx: {listStack, inPre, quote} ; returns xml string of block elements */
    let out = '', cur = null;
    const flush = (cs, o) => { if (cur && cur.runs.length) { out += `<w:p>${pPr(cur.cs, Object.assign({}, cur.o, o))}${cur.runs.join('')}</w:p>`; } cur = null; };
    const ensure = (cs, o) => { if (!cur) cur = { runs: [], cs, o: Object.assign({}, ctx.pOpts || {}, o || {}) }; return cur; };
    const walk = async (node, inh) => {
      for (const ch of [...node.childNodes]) {
        if (ch.nodeType === 3) {
          const par = ch.parentElement || node; const cs = getComputedStyle(par);
          const pre = /^pre/.test(cs.whiteSpace);
          let t = ch.nodeValue.replace(/\u200B/g, '');
          if (!pre) { t = t.replace(/[ \t\r\n\f]+/g, ' '); if (!cur || !cur.runs.length) t = t.replace(/^ /, ''); }
          if (!t || (!pre && !t.trim() && (!cur || !cur.runs.length))) continue;
          const blk = ensure(NS_(node), {});
          blk.runs.push(textRun(cs, par, t, pre, inh.rExtra));
          continue;
        }
        if (ch.nodeType !== 1) continue;
        const el = ch, tag = el.tagName.toLowerCase();
        if (isSkippable(el)) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' && tag !== 'img') continue;
        if (cs.position === 'absolute' && tag !== 'img' && !el.querySelector('img,svg')) continue;
        /* hyperlink wrapper */
        if (tag === 'a' && el.getAttribute('href') && !isBlockDisp(cs.display)) {
          const href = el.getAttribute('href'); const startLen = (cur && cur.runs.length) || 0;
          const before = cur ? cur.runs.length : 0;
          await walk(el, Object.assign({}, inh, { link: href }));
          if (cur && cur.runs.length > before && /^(https?:|mailto:|tel:)/i.test(href)) {
            const rid = part.addRel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink', href, true);
            const seg = cur.runs.splice(before); cur.runs.push(`<w:hyperlink r:id="${rid}" w:history="1">${seg.join('').replace(/<w:rPr>/g, '<w:rPr>')}</w:hyperlink>`);
          } else if (cur && cur.runs.length > before && /^#/.test(href)) { /* internal anchor: keep text */ }
          continue;
        }
        if (tag === 'br') { const blk = ensure(cs, {}); blk.runs.push('<w:r><w:br/></w:r>'); continue; }
        if (tag === 'wbr') continue;
        if (tag === 'img' || tag === 'svg' || tag === 'canvas') {
          if (tag === 'svg' && el.closest('svg') !== el) continue;
          let w = el.offsetWidth || parseFloat(cs.width) || 0, h = el.offsetHeight || parseFloat(cs.height) || 0;
          if (tag === 'svg') { const r = el.getBoundingClientRect(); w = r.width || w; h = r.height || h; }
          if (tag === 'img' && (!w || !h)) { w = el.naturalWidth; h = el.naturalHeight; }
          if (!w || !h) continue;
          const blk = ensure(NS_(node), {});
          let xml = await imageRun(part, el, w, h);
          if (xml) {
            const href = tag === 'img' ? (typeof imgExportHref === 'function' ? imgExportHref(el) : null) : null;
            const lk = href || (inh.link && /^https?:/i.test(inh.link) ? inh.link : null);
            if (lk) { const rid = part.addRel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink', lk, true); xml = `<w:hyperlink r:id="${rid}" w:history="1">${xml}</w:hyperlink>`; }
            blk.runs.push(xml);
          }
          continue;
        }
        if (tag === 'input') {
          const type = (el.type || 'text').toLowerCase(); const blk = ensure(NS_(node), {});
          if (type === 'checkbox' || type === 'radio') blk.runs.push(textRun(cs, el, (el.checked ? (type === 'radio' ? '\u25C9' : '\u2612') : (type === 'radio' ? '\u25CB' : '\u2610')) + ' ', false));
          else if (type === 'password') blk.runs.push(textRun(cs, el, '\u2022'.repeat((el.value || '').length || 8), false));
          else if (type === 'hidden') { }
          else { const v = el.value || el.placeholder || '\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0'; blk.runs.push(textRun(cs, el, v, false, !el.value ? '<w:color w:val="9E9E9E"/>' : '<w:u w:val="single"/>')); }
          continue;
        }
        if (tag === 'select') { const blk = ensure(NS_(node), {}); const sel = [...el.selectedOptions].map(o => o.textContent).join(', ') || '\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0'; blk.runs.push(textRun(cs, el, sel + ' \u25BE', false, '<w:u w:val="single"/>')); continue; }
        if (tag === 'textarea') { const blk = ensure(NS_(node), {}); blk.runs.push(textRun(cs, el, el.value || el.placeholder || '\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0', true, '<w:u w:val="single"/>')); continue; }
        if (tag === 'button') { const blk = ensure(NS_(node), {}); blk.runs.push(textRun(cs, el, '[ ' + (el.textContent || '').trim() + ' ]', false, '<w:b/>')); continue; }
        if (tag === 'hr') { flush(); out += `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="8" w:space="1" w:color="${hex(cs.borderTopColor) || 'CCCCCC'}"/></w:pBdr><w:spacing w:before="120" w:after="120"/></w:pPr></w:p>`; continue; }
        if (tag === 'table') { flush(); out += await tableXml(part, el, ctx); continue; }
        if (tag === 'ul' || tag === 'ol') { flush(); out += await listXml(part, el, ctx, inh); continue; }
        const headLvl = /^h([1-6])$/.test(tag) ? +tag[1] : 0;
        const blockish = isBlockDisp(cs.display) || /^(p|div|section|article|header|footer|aside|nav|main|blockquote|pre|figure|figcaption|li|dd|dt|dl|address|fieldset|form|details|summary|center)$/.test(tag) || headLvl;
        if (blockish) {
          flush();
          const bd = bdrXml(cs);
          const sub = { pOpts: Object.assign({}, ctx.pOpts || {}), listStack: ctx.listStack };
          const isPre = tag === 'pre' || /^pre/.test(cs.whiteSpace) && tag !== 'div' && tag !== 'span';
          const hasBlockKids = [...el.children].some(c => { const d = getComputedStyle(c).display; return !isSkippable(c) && d !== 'none' && (isBlockDisp(d) && c.tagName.toLowerCase() !== 'img' && c.tagName.toLowerCase() !== 'svg') || /^(table|ul|ol|hr|p|h[1-6]|div|pre|blockquote)$/.test(c.tagName.toLowerCase()); });
          const o = {};
          if (headLvl) { o.style = 'Heading' + headLvl; o.keepNext = true; }
          if (bd.p) o.borders = bd.p;
          if (tag === 'blockquote' && !bd.p) o.borders = `<w:left w:val="single" w:sz="24" w:space="8" w:color="1976D2"/>`;
          if (hasBlockKids) {
            /* container: padding/border carried to children as indent */
            const padL = px2tw(cs.paddingLeft) + px2tw(cs.marginLeft) + (tag === 'blockquote' ? 0 : 0), padR = px2tw(cs.paddingRight) + px2tw(cs.marginRight);
            const base = ctx.pOpts || {}; const sub2 = Object.assign({}, base, { left: (base.left || 0) + padL, right: (base.right || 0) + padR });
            if (o.borders) sub2.borders = o.borders; if (o.shade === undefined && hex(cs.backgroundColor)) sub2.shade = hex(cs.backgroundColor);
            if (px2tw(cs.marginTop) && !flushedSpacing) { }
            const inner = await blocks(part, el, { listStack: ctx.listStack, pOpts: sub2 });
            out += inner;
          } else {
            const inner = await blocksInline(part, el, ctx, o, headLvl, isPre, inh);
            out += inner;
          }
          continue;
        }
        /* inline container */
        await walk(el, inh);
      }
    };
    const flushedSpacing = false;
    await walk(root, ctx.inh || {});
    flush();
    return out;
  }
  /* A block element whose children are only inline content → a single paragraph */
  async function blocksInline(part, el, ctx, o, headLvl, isPre, inh) {
    const cs = getComputedStyle(el); const base = ctx.pOpts || {};
    const po = Object.assign({}, base, o);
    po.left = (base.left || 0) + px2tw(cs.paddingLeft) + px2tw(cs.marginLeft);
    po.right = (base.right || 0) + px2tw(cs.paddingRight) + px2tw(cs.marginRight);
    if (/^pre/.test(cs.whiteSpace) || isPre) po.shade = po.shade ?? 'F5F5F5';
    const tmp = await blocks(part, el, { listStack: ctx.listStack, pOpts: po, inh: inh });
    if (tmp) return tmp;
    /* empty block → keep blank line when it was an intentional empty paragraph */
    if (/^(p|div|h[1-6])$/.test(el.tagName.toLowerCase()) && (el.innerHTML.trim() === '' || /^<br\s*\/?>$/i.test(el.innerHTML.trim()))) return `<w:p>${pPr(cs, po)}</w:p>`;
    return '';
  }
  function bdrXml(cs) {
    const side = (n, k) => { const w = parseFloat(cs['border' + n + 'Width']) || 0, st = cs['border' + n + 'Style']; if (!w || st === 'none' || st === 'hidden') return ''; const c = hex(cs['border' + n + 'Color']) || '000000'; const v = st === 'dashed' ? 'dashed' : st === 'dotted' ? 'dotted' : st === 'double' ? 'double' : 'single'; return `<w:${k} w:val="${v}" w:sz="${Math.max(2, Math.min(96, Math.round(w * 6)))}" w:space="${Math.min(31, Math.round((parseFloat(cs['padding' + n]) || 0) * 0.75))}" w:color="${c}"/>`; };
    const t = side('Top', 'top'), l = side('Left', 'left'), b = side('Bottom', 'bottom'), r = side('Right', 'right');
    return { p: t + l + b + r };
  }

  /* ---- lists ---- */
  async function listXml(part, el, ctx, inh) {
    const B = part.B, ordered = el.tagName.toLowerCase() === 'ol'; const cs = getComputedStyle(el);
    const lst = cs.listStyleType; let fmt = ordered ? (LIST_FMT[lst] || 'decimal') : (lst === 'none' ? 'none' : (lst === 'circle' ? 'circle' : lst === 'square' ? 'square' : 'bullet'));
    const depth = ctx.listStack ? ctx.listStack.length : 0;
    const start = ordered ? (parseInt(el.getAttribute('start')) || 1) : 1;
    const numId = B.newNum({ fmt, start, ordered });
    let out = '', idx = start;
    const stack = (ctx.listStack || []).concat([{ numId }]);
    for (const li of el.children) {
      if (li.tagName.toLowerCase() !== 'li') { continue; }
      const lcs = getComputedStyle(li); if (lcs.display === 'none') continue;
      /* split li: leading inline content = list paragraph; nested lists/blocks follow */
      const lvl = Math.min(8, depth);
      const nested = [...li.children].filter(c => /^(ul|ol)$/i.test(c.tagName));
      const clone = li.cloneNode(true); /* build the item text paragraph from a clone w/o nested lists */
      const ownXml = await liOwn(part, li, ctx, { numId: fmt === 'none' ? 0 : numId, ilvl: lvl, ordered });
      out += ownXml;
      for (const n of nested) out += await listXml(part, n, { listStack: stack, pOpts: ctx.pOpts }, inh);
      idx++;
    }
    return out;
  }
  async function liOwn(part, li, ctx, np) {
    /* walk li but stop at nested lists/tables: render inline children as numbered paragraph, other blocks plain */
    const cs = getComputedStyle(li); let out = '', first = true, cur = [];
    const tmpHost = li;
    const kids = [...li.childNodes]; let group = [];
    const emitGroup = async () => {
      if (!group.length) return; const frag = document.createElement('div'); frag.style.cssText = 'position:absolute;visibility:hidden;'; /* use a lightweight proxy walker */
      const runsXml = await inlineNodes(part, group, li, {});
      group = [];
      if (!runsXml.trim()) return;
      const o = { before: 40, after: 40 };
      if (first && np.numId) { o.numId = np.numId; o.ilvl = np.ilvl; first = false; }
      else { o.left = (np.ilvl + 1) * 720 + 360; first = false; }
      out += `<w:p>${pPr(cs, Object.assign({ shade: null }, o, np.numId ? {} : {}))}${runsXml}</w:p>`;
    };
    for (const ch of kids) {
      if (ch.nodeType === 1 && /^(ul|ol)$/i.test(ch.tagName)) { await emitGroup(); continue; }
      if (ch.nodeType === 1 && (/^(table|p|div|h[1-6]|pre|blockquote)$/i.test(ch.tagName))) { await emitGroup(); const inner = await blocks(part, wrapProxy(ch), { listStack: ctx.listStack, pOpts: { left: (np.ilvl + 1) * 720 + 360 } }); out += inner; continue; }
      group.push(ch);
    }
    await emitGroup();
    if (first && np.numId) out += `<w:p>${pPr(cs, { numId: np.numId, ilvl: np.ilvl, before: 40, after: 40 })}</w:p>`;
    return out;
  }
  function wrapProxy(el) { const h = document.createElement('div'); h.__proxyChild = el; return { childNodes: [el], nodeType: 1, parentElement: el.parentElement, _isProxy: true, tagName: 'DIV', classList: { contains: () => false }, children: [el] }; }
  async function inlineNodes(part, nodes, parent, inh) {
    /* run `blocks`' inline logic over a list of sibling nodes by using a thin proxy container */
    const proxy = { childNodes: nodes, nodeType: 1, parentElement: parent, tagName: 'LI', _proxy: true };
    const xml = await blocks(part, proxy, { listStack: [], pOpts: {}, inh: inh, runsOnly: true });
    /* blocks() wraps in <w:p>; strip wrapper(s) and keep only runs */
    return xml.replace(/<w:p>(?:<w:pPr>.*?<\/w:pPr>)?/g, '').replace(/<\/w:p>/g, '');
  }

  /* ---- tables ---- */
  async function tableXml(part, tbl, ctx) {
    const rowsEls = [...tbl.rows]; if (!rowsEls.length) return '';
    const cs = getComputedStyle(tbl);
    const tbRect = tbl.getBoundingClientRect(); const tw = Math.min(part.maxW, tbl.offsetWidth || part.maxW);
    /* grid via column x-edges */
    const edges = new Set([0]); rowsEls.forEach(r => [...r.cells].forEach(c => { const l = c.offsetLeft, rr = c.offsetLeft + c.offsetWidth; edges.add(Math.round(l)); edges.add(Math.round(rr)); }));
    const xs = [...edges].sort((a, b) => a - b).filter((v, i, a) => i === 0 || v - a[i - 1] > 2);
    const cols = xs.length - 1; const gridW = []; for (let i = 0; i < cols; i++) gridW.push(Math.max(120, px2tw(xs[i + 1] - xs[i])));
    const colIdx = x => { let best = 0, bd = 1e9; xs.forEach((v, i) => { const d = Math.abs(v - x); if (d < bd) { bd = d; best = i; } }); return best; };
    const occupied = rowsEls.map(() => new Array(cols).fill(null));
    let xml = `<w:tbl><w:tblPr><w:tblW w:w="${px2tw(tw)}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr><w:tblGrid>${gridW.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
    for (let ri = 0; ri < rowsEls.length; ri++) {
      const row = rowsEls[ri]; const rcs = getComputedStyle(row);
      xml += `<w:tr><w:trPr>${row.offsetHeight ? `<w:trHeight w:val="${px2tw(Math.min(row.offsetHeight, 900))}" w:hRule="atLeast"/>` : ''}${row.parentElement.tagName === 'THEAD' ? '<w:tblHeader/>' : ''}<w:cantSplit/></w:trPr>`;
      let ci = 0;
      for (const cell of row.cells) {
        const c0 = colIdx(cell.offsetLeft), c1 = Math.max(c0 + 1, colIdx(cell.offsetLeft + cell.offsetWidth));
        const span = c1 - c0; const rs = cell.rowSpan || 1; const ccs = getComputedStyle(cell);
        /* pad skipped columns occupied by earlier rowspans */
        const need = []; for (let k = 0; k < cols; k++) if (occupied[ri][k] === 'merge' && k >= ci && k < c0) need.push(k);
        for (let k = ci; k < c0; k++) { if (occupied[ri][k] === 'merge') xml += `<w:tc><w:tcPr><w:tcW w:w="${gridW[k]}" w:type="dxa"/><w:vMerge/></w:tcPr><w:p/></w:tc>`; }
        let tcPr = `<w:tcW w:w="${gridW.slice(c0, c1).reduce((a, b) => a + b, 0)}" w:type="dxa"/>`;
        if (span > 1) tcPr += `<w:gridSpan w:val="${span}"/>`;
        if (rs > 1) { tcPr += '<w:vMerge w:val="restart"/>'; for (let k = 1; k < rs && ri + k < rowsEls.length; k++) for (let q = c0; q < c1; q++) occupied[ri + k][q] = 'merge'; }
        const tb = ['Top', 'Left', 'Bottom', 'Right'].map(n => { const w = parseFloat(ccs['border' + n + 'Width']) || 0, st = ccs['border' + n + 'Style']; const k = n.toLowerCase().replace('left', 'left').replace('right', 'right'); if (!w || st === 'none') return `<w:${k.replace('left', 'left')} w:val="nil"/>`; return `<w:${k} w:val="single" w:sz="${Math.max(2, Math.round(w * 6))}" w:space="0" w:color="${hex(ccs['border' + n + 'Color']) || 'CCCCCC'}"/>`; }).join('');
        tcPr += `<w:tcBorders>${tb}</w:tcBorders>`;
        const bg = hex(ccs.backgroundColor) || hex(rcs.backgroundColor); if (bg) tcPr += `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>`;
        const va = ccs.verticalAlign; tcPr += `<w:vAlign w:val="${va === 'middle' ? 'center' : va === 'bottom' ? 'bottom' : 'top'}"/>`;
        let inner = await blocks(part, cell, { listStack: [], pOpts: { before: 0, after: 0 } });
        if (!/<w:p[ >]/.test(inner) || !/<\/w:p>\s*$/.test(inner)) inner += '<w:p/>';
        xml += `<w:tc><w:tcPr>${tcPr}</w:tcPr>${inner}</w:tc>`;
        ci = c1;
      }
      for (let k = ci; k < cols; k++) if (occupied[ri][k] === 'merge') xml += `<w:tc><w:tcPr><w:tcW w:w="${gridW[k]}" w:type="dxa"/><w:vMerge/></w:tcPr><w:p/></w:tc>`;
      xml += '</w:tr>';
    }
    return xml + '</w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="60"/></w:pPr></w:p>';
  }

  /* ---- main ---- */
  async function build(opts) {
    const B = Builder(opts.quality);
    const pages = [...document.querySelectorAll('#editorArea .page')];
    const files = [], docParts = [], hfFiles = [];
    const first = pages[0]; const pcs0 = getComputedStyle(first.querySelector('.page-content'));
    let body = '';
    const wmByPage = i => { const w = pages[i].querySelector('.watermark'); return w && w.textContent.trim() ? w : null; };
    for (let i = 0; i < pages.length; i++) {
      const pg = pages[i], pc = pg.querySelector('.page-content'), hd = pg.querySelector('.page-header-area'), ft = pg.querySelector('.page-footer-area');
      const pgs = getComputedStyle(pg);
      const pw = pg.offsetWidth || 794, ph = pg.offsetHeight || 1123;
      const mt = parseFloat(pgs.paddingTop) || 76, mb = parseFloat(pgs.paddingBottom) || 76, ml = parseFloat(pgs.paddingLeft) || 76, mr = parseFloat(pgs.paddingRight) || 76;
      const cw = pw - ml - mr;
      const mainPart = Part(B, cw);
      const inner = await blocks(mainPart, pc, { listStack: [], pOpts: {} });
      /* header/footer part (always generate: watermark + overlays + header text) */
      const hPart = Part(B, cw), fPart = Part(B, cw);
      let hxml = hd && hd.textContent.trim() || hd && hd.querySelector('img,svg') ? await blocks(hPart, hd, { listStack: [], pOpts: {} }) : '';
      let fxml = ft && ft.textContent.trim() || ft && ft.querySelector('img,svg') ? await blocks(fPart, ft, { listStack: [], pOpts: {} }) : '';
      const wm = wmByPage(i);
      let over = '';
      for (const c of pg.children) {
        if (c === pc || c === hd || c === ft || c.classList.contains('watermark')) continue;
        if (getComputedStyle(c).display === 'none') continue;
        const t = c.matches('svg,img,canvas') ? c : c.querySelector('svg,img,canvas'); if (!t) continue;
        const r = await imageRun(hPart, t.tagName.toLowerCase() === 'svg' ? t : t, t.tagName.toLowerCase() === 'svg' ? pw : (c.offsetWidth || pw), t.tagName.toLowerCase() === 'svg' ? ph : (c.offsetHeight || ph), null, true);
        if (r) over += r;
      }
      if (wm) {
        const wcs = getComputedStyle(wm), fs = Math.round(parseFloat(wcs.fontSize) * 0.75 * 100) / 100 || 54, txt = wm.textContent.trim();
        const wmW = Math.max(120, Math.min(560, txt.length * fs * 0.62)), wmH = fs * 1.4;
        over += `<w:r><w:rPr><w:noProof/></w:rPr><w:pict><v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e"><v:formulas><v:f eqn="sum #0 0 10800"/><v:f eqn="prod #0 2 1"/><v:f eqn="sum 21600 0 @1"/><v:f eqn="sum 0 0 @2"/><v:f eqn="sum 21600 0 @3"/><v:f eqn="if @0 @3 0"/><v:f eqn="if @0 21600 @1"/><v:f eqn="if @0 0 @2"/><v:f eqn="if @0 @4 21600"/><v:f eqn="mid @5 @6"/><v:f eqn="mid @8 @5"/><v:f eqn="mid @7 @8"/><v:f eqn="mid @6 @7"/><v:f eqn="sum @6 0 @5"/></v:formulas><v:path textpathok="t" o:connecttype="custom" o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800" o:connectangles="270,180,90,0"/><v:textpath on="t" fitshape="t"/><o:lock v:ext="edit" text="t" shapetype="t"/></v:shapetype><v:shape id="PowerPlusWaterMarkObject${i + 1}" o:spid="_x0000_s${2049 + i}" type="#_x0000_t136" style="position:absolute;margin-left:0;margin-top:0;width:${wmW}pt;height:${wmH}pt;rotation:315;z-index:-251658752;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin" o:allowincell="f" fillcolor="silver" stroked="f"><v:fill opacity=".35"/><v:textpath style="font-family:&quot;Arial&quot;;font-size:1pt" string="${X(txt)}"/></v:shape></w:pict></w:r>`;
      }
      const hHas = !!(hxml || over), fHas = !!fxml;
      const wrapHF = (tag, content, extra) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:${tag} ${NS}>${extra ? `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr>${extra}</w:p>` : ''}${content || '<w:p/>'}</w:${tag}>`;
      let refs = '';
      const addHF = (kind, part, xml, extra) => {
        const nm = `${kind}${i + 1}.xml`; hfFiles.push({ name: 'word/' + nm, data: wrapHF(kind, xml, extra), part, rel: nm, kind });
        return nm;
      };
      let hRid = '', fRid = '';
      if (hHas) { const nm = addHF('header', hPart, hxml, over); hRid = mainPart.addRel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/header', nm); refs += `<w:headerReference w:type="default" r:id="${hRid}"/>`; }
      if (fHas) { const nm = addHF('footer', fPart, fxml); fRid = mainPart.addRel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer', nm); refs += `<w:footerReference w:type="default" r:id="${fRid}"/>`; }
      const sect = `<w:sectPr>${refs}<w:type w:val="nextPage"/><w:pgSz w:w="${px2tw(pw)}" w:h="${px2tw(ph)}"/><w:pgMar w:top="${px2tw(mt)}" w:right="${px2tw(mr)}" w:bottom="${px2tw(mb)}" w:left="${px2tw(ml)}" w:header="${px2tw(Math.min(mt, 40))}" w:footer="${px2tw(Math.min(mb, 40))}" w:gutter="0"/></w:sectPr>`;
      /* page rels are per document: merge main-part rels into doc rels (ids must be unique across parts) */
      docParts.push({ inner, mainPart, sect, last: i === pages.length - 1 });
    }
    /* assemble document.xml with globally unique rIds */
    const docRels = []; let rid = 1; const idMap = [];
    let docXml = '';
    for (const dp of docParts) {
      const map = {}; dp.mainPart.rels.forEach(r => { const nid = 'rId' + (100 + rid++); map[r.id] = nid; docRels.push(Object.assign({}, r, { id: nid })); });
      const remap = s => s.replace(/r:(embed|id)="(rId\d+)"/g, (m, a, id) => `r:${a}="${map[id] || id}"`);
      const sect = remap(dp.sect);
      let inner = remap(dp.inner);
      /* section break lives in a paragraph's pPr; the last page uses body-level sectPr */
      if (!dp.last) docXml += inner + `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/>${sect}</w:pPr></w:p>`;
      else docXml += inner + sect;
    }
    docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${docXml}</w:body></w:document>`;
    /* header/footer files + rels */
    for (const h of hfFiles) {
      files.push({ name: h.name, data: h.data });
      if (h.part.rels.length) files.push({ name: `word/_rels/${h.rel}.rels`, data: relsXml(h.part.rels) });
    }
    /* numbering */
    const absXml = [['bullet', 0], ['circle', 0], ['square', 0], ['decimal', 1], ['decimalZero', 1], ['lowerLetter', 1], ['upperLetter', 1], ['lowerRoman', 1], ['upperRoman', 1]].map(([f], ai) => {
      let lv = ''; const bch = { bullet: ['\u2022', 'o', '\u25AA'], circle: ['o', 'o', 'o'], square: ['\u25AA', '\u25AA', '\u25AA'] };
      for (let l = 0; l < 9; l++) {
        const isB = f in bch; const txt = isB ? (f === 'bullet' ? bch.bullet[l % 3] : bch[f][l % 3]) : `%${l + 1}.`;
        lv += `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="${isB ? 'bullet' : f}"/><w:lvlText w:val="${isB ? txt : txt}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(l + 1) * 720}" w:hanging="360"/></w:pPr>${isB ? `<w:rPr><w:rFonts w:ascii="${txt === 'o' ? 'Courier New' : 'Arial'}" w:hAnsi="${txt === 'o' ? 'Courier New' : 'Arial'}" w:hint="default"/></w:rPr>` : ''}</w:lvl>`;
      }
      return `<w:abstractNum w:abstractNumId="${ai}"><w:multiLevelType w:val="hybridMultilevel"/>${lv}</w:abstractNum>`;
    }).join('');
    const absIdx = { bullet: 0, circle: 1, square: 2, decimal: 3, decimalZero: 4, lowerLetter: 5, upperLetter: 6, lowerRoman: 7, upperRoman: 8 };
    const numInst = B.nums.map((n, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${absIdx[n.fmt] ?? (n.ordered ? 3 : 0)}"/>${n.ordered ? `<w:lvlOverride w:ilvl="0"><w:startOverride w:val="${n.start}"/></w:lvlOverride>` : ''}</w:num>`).join('');
    const numXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering ${NS}>${absXml}${numInst}</w:numbering>`;
    /* styles */
    const bf = (getComputedStyle(first.querySelector('.page-content')).fontFamily || 'Arial').split(',')[0].replace(/["']/g, '').trim() || 'Arial';
    const bsz = Math.round((parseFloat(pcs0.fontSize) || 16) * 1.5);
    let hs = '';
    const hdef = [[1, 48], [2, 40], [3, 32], [4, 28], [5, 24], [6, 22]];
    hdef.forEach(([l, s]) => { hs += `<w:style w:type="paragraph" w:styleId="Heading${l}"><w:name w:val="heading ${l}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${l - 1}"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="${s}"/><w:szCs w:val="${s}"/></w:rPr></w:style>`; });
    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${X(bf)}" w:hAnsi="${X(bf)}" w:eastAsia="${X(bf)}" w:cs="${X(bf)}"/><w:sz w:val="${bsz}"/><w:szCs w:val="${bsz}"/><w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>${hs}</w:styles>`;
    const settings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings ${NS}><w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;
    /* rels */
    docRels.push({ id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles', target: 'styles.xml' }, { id: 'rId2', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering', target: 'numbering.xml' }, { id: 'rId3', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings', target: 'settings.xml' });
    const exts = new Set(B.media.map(m => m.name.split('.').pop()));
    const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...exts].map(e => `<Default Extension="${e}" ContentType="image/${e}"/>`).join('')}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>${hfFiles.map(h => `<Override PartName="/${h.name}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${h.kind}+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;
    const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${X(opts.title)}</dc:title><dc:creator>Sugarcane</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`;
    const app = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Sugarcane</Application><Pages>${pages.length}</Pages></Properties>`;
    const root = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`;
    return zip([{ name: '[Content_Types].xml', data: ct }, { name: '_rels/.rels', data: root }, { name: 'docProps/core.xml', data: core }, { name: 'docProps/app.xml', data: app }, { name: 'word/document.xml', data: docXml }, { name: 'word/_rels/document.xml.rels', data: relsXml(docRels) }, { name: 'word/styles.xml', data: stylesXml }, { name: 'word/numbering.xml', data: numXml }, { name: 'word/settings.xml', data: settings }, ...files, ...B.media]);
  }
  function relsXml(rels) { return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.map(r => `<Relationship Id="${r.id}" Type="${r.type}" Target="${X(r.target)}"${r.ext ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`; }
  return { build };
})();

async function exportDOCX() {
  lazyHydrateAll(false);
  const origZ = S.zoom;
  try {
    showToast('Building DOCX…', 'info');
    S.zoom = 100; applyZoom(); await delay(150);
    const blob = await DX.build({ title: getTitle(), quality: (EXP.docxQuality || 100) / 100 });
    dlBlob(blob, safeFile(getTitle()) + '.docx');
    showToast('Exported as .docx', 'success');
  } catch (err) { console.error(err); showToast('Export failed: ' + err.message, 'error'); }
  finally { S.zoom = origZ; applyZoom(); }
}

async function compressImgToDataUrl(src, quality) {
  return new Promise((resolve, reject) => {
    if (!src || src.startsWith('data:image/svg')) { resolve(src); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      // Detect if source is a format that supports transparency
      const isPng  = src.startsWith('data:image/png')  || src.includes('.png');
      const isWebp = src.startsWith('data:image/webp') || src.includes('.webp');
      const isGif  = src.startsWith('data:image/gif')  || src.includes('.gif');
      const hasAlpha = isPng || isWebp || isGif;
      if (hasAlpha) {
        // Keep background transparent — draw image directly
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        // PNG preserves transparency; use quality=1 since PNG is lossless
        resolve(canvas.toDataURL('image/png'));
      } else {
        // JPEG-safe: fill white then draw
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL('image/jpeg', quality));
      }
    };
    img.onerror = () => resolve(src); // keep original on error
    img.src = src;
  });
}

function exportTXT() {
  lazyHydrateAll(false);
  const text = [...document.querySelectorAll('#editorArea .page-content')].map(p => p.innerText).join('\n\n---\n\n');
  dlBlob(new Blob([text], {type:'text/plain;charset=utf-8'}), safeFile(getTitle()) + '.txt');
  showToast('Exported as .txt', 'success');
}

async function exportJPG() {
  lazyHydrateAll(false);
  const pages = document.querySelectorAll('#editorArea .page');
  const title = safeFile(getTitle());
  const origZ = S.zoom; S.zoom = 100; applyZoom();
  await delay(120);
  showToast(`Exporting ${pages.length} page(s) as JPG…`, 'info');
  for (let i = 0; i < pages.length; i++) {
    const clone = pages[i].cloneNode(true);
    clone.style.cssText += ';position:absolute;left:-9999px;top:0';
    document.body.appendChild(clone);
    try {
      await delay(80);
      const canvas = await h2c(clone, {scale:3,useCORS:true,allowTaint:true,backgroundColor:'#fff',logging:false});
      const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.92));
      dlBlob(blob, `${title}_page${i+1}.jpg`);
      await delay(50);
    } finally {
      // Same leak class fixed in exportImgWithOpts(): an html2canvas
      // failure must not orphan this .page clone in document.body.
      clone.remove();
    }
  }
  S.zoom = origZ; applyZoom();
  showToast(`${pages.length} JPG(s) downloaded`, 'success');
}

function printDoc() {
  lazyHydrateAll(false);
  refreshSpecialBtns();
  closeMdl('exportMdl');
  const pages = [...document.querySelectorAll('#editorArea .page')];
  const origZ = S.zoom; S.zoom = 100; applyZoom();

  const pageHTMLs = pages.map(p => {
    const clone = p.cloneNode(true);
    clone.querySelectorAll('.image-resize-handle, #imgSelectionBorder, .page-num-stamp-editor').forEach(el => el.remove());
    clone.querySelectorAll('img').forEach(img => { img.style.maxWidth = '100%'; });
    // inline font styles from custom fonts
    if (S.font && S.font !== 'Default') clone.querySelectorAll('.page-content,[contenteditable]').forEach(el => { if (!el.style.fontFamily) el.style.fontFamily = S.font; });
    wrapImgsForExport(clone);
    return clone.outerHTML;
  });

  // Build font @font-face declarations for embedded fonts
  let fontFaceCSS = '';
  Object.entries(S.fonts || {}).forEach(([name, dataUrl]) => {
    fontFaceCSS += `@font-face{font-family:'${name}';src:url('${dataUrl}');}`;
  });

  const htmlDoc = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>${esc(getTitle())}</title>
  <style>
    ${fontFaceCSS}
    *{margin:0;padding:0;box-sizing:border-box;}
    body{background:#fff;font-family:Arial,sans-serif;}
    .page{width:var(--pg-w,21cm);min-width:var(--pg-w,21cm);max-width:var(--pg-w,21cm);min-height:var(--pg-h,29.7cm);background:#fff;padding:2cm;page-break-after:always;overflow:hidden;position:relative;margin:0 auto;}
    .page:last-child{page-break-after:avoid;}
    .page-content{font-size:16px;line-height:1.6;word-wrap:break-word;min-height:calc(var(--pg-h,29.7cm) - 4.7cm);}
    .page-header-area,.page-footer-area{position:absolute;left:0;right:0;padding:0 2cm;display:flex;align-items:center;font-size:12px;color:#555;}
    .page-header-area{top:8px;border-bottom:1px solid #eee;padding-bottom:4px;}
    .page-footer-area{bottom:8px;border-top:1px solid #eee;padding-top:4px;}
    .watermark{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-45deg);font-size:72px;pointer-events:none;white-space:nowrap;z-index:0;}
    .page-content{position:relative;z-index:1;}
    table{border-collapse:collapse;width:100%;}
    td,th{border:1px solid #ccc;padding:6px 8px;}
    hr{border:none;border-top:2px solid #ccc;margin:12px 0;}
    img{max-width:100%;height:auto;}
    h1{font-size:24px;margin:14px 0 7px;}h2{font-size:20px;margin:12px 0 6px;}
    h3{font-size:17px;margin:10px 0 5px;}h4,h5,h6{font-size:14px;margin:8px 0 4px;}
    p{margin:0 0 8px;}ul,ol{padding-left:20px;margin:6px 0;}
    blockquote{border-left:4px solid #1976d2;padding:6px 12px;color:#555;margin:8px 0;}
    .page-num-stamp{position:absolute;font-size:11px;color:#888;}
    @media print{body{background:#fff;}.page{box-shadow:none;margin:0;page-break-after:always;}.page:last-child{page-break-after:avoid;}}
    @media screen{body{padding:20px;background:#e0e0e0;}.page{box-shadow:0 2px 16px rgba(0,0,0,.2);margin:0 auto 20px;}}
  
/* Base form-field layout (mirrors the editor's own stylesheet) — this
   print window is a separate document with no access to the main
   stylesheet, so without these rules labels/answers/checkbox options
   lose their layout and print running together on one line. */
.fw-field{display:inline-flex;align-items:baseline;gap:5px;vertical-align:middle;max-width:100%;box-sizing:border-box;font-family:inherit;font-size:13px;color:#1a1a2e;position:relative;}
.fw-field.fw-block{display:flex;width:100%;margin:4px 0;}
.fw-field .fw-label{font-weight:600;white-space:nowrap;color:var(--fw-label,#1a1a2e);}
.fw-field .fw-label.fw-label-bold{font-weight:700;}
.fw-field.fw-custom-bold .fw-label,.fw-field.fw-custom-bold .fw-ctrl{font-weight:700;}
.fw-field .fw-req{color:#e53935;margin-left:2px;}
.fw-field .fw-ctrl{color:#607d8b;font-size:13px;white-space:nowrap;box-sizing:border-box;padding:1px 4px;min-width:0;min-height:0;display:inline-flex;align-items:stretch;vertical-align:middle;flex:0 0 auto;}
.fw-field .fw-ctrl.fw-style-box{background:var(--fw-box-bg,#fff);border:1px solid var(--fw-border,#9e9e9e);border-radius:3px;color:var(--fw-text,#607d8b);}
.fw-field .fw-ctrl.fw-style-underline{border:none;border-bottom:1px solid var(--fw-border,#555);border-radius:0;padding-left:2px;padding-right:2px;background:transparent;color:var(--fw-text,#607d8b);}
.fw-field .fw-ctrl.fw-style-none{border:none;background:transparent;color:var(--fw-text,#607d8b);}
.fw-field.fw-choice-field{align-items:flex-start;}
.fw-field.fw-choice-field .fw-ctrl{white-space:normal;overflow:visible;min-width:0;padding:3px 6px;align-items:flex-start;}
.fw-field.fw-choice-field.fw-style-underline .fw-ctrl{border-bottom:0;}
.fw-field.fw-choice-field.fw-style-none .fw-ctrl{border:0;}
.fw-choice-list{display:flex;flex-direction:column;align-items:flex-start;gap:6px;min-width:0;width:100%;height:100%;padding:2px 0;box-sizing:border-box;}
.fw-choice-item{display:flex;align-items:center;gap:6px;line-height:1.25;white-space:normal;color:var(--fw-text,#607d8b);}
.fw-choice-input{width:1.1em;height:1.1em;flex:0 0 1.1em;margin:0;accent-color:#1976d2;}
.fw-choice-text{font-size:1em;font-weight:500;line-height:1.1;}
.fw-live-ctrl{display:block;width:100%!important;height:100%!important;min-width:0!important;min-height:0!important;flex:1 1 auto;box-sizing:border-box;margin:0;padding:4px 6px;font:inherit;line-height:normal;color:var(--fw-text,#607d8b);background:transparent!important;border:0!important;border-radius:0!important;outline:none;box-shadow:none!important;}
.fw-action-control{border:1px solid var(--fw-border,#9e9e9e);background:var(--fw-box-bg,#fff);color:var(--fw-text,#607d8b);border-radius:5px;padding:5px 12px;font:inherit;font-weight:600;min-width:0;box-sizing:border-box;}
.fw-action-control.fw-style-underline{background:transparent;border:none;border-bottom:2px solid var(--fw-border,#555);border-radius:0;}
.fw-action-control.fw-style-none{background:transparent;border:none;}

/* FORM FIELD SIZE ENFORCEMENT — answer area is the single sizing shell */
.fw-field.fw-interactive > .fw-ctrl,
.fw-field > .fw-ctrl {
  display:inline-flex !important;
  flex:0 0 auto !important;
  box-sizing:border-box !important;
  vertical-align:middle;
  min-width:0 !important;
  max-width:none !important;
}
.fw-field.fw-choice-field > .fw-ctrl{
  overflow:visible !important;
  align-items:flex-start !important;
}
.fw-field > .fw-ctrl > .fw-live-ctrl {
  width:100% !important;
  min-width:0 !important;
  max-width:none !important;
  box-sizing:border-box !important;
  margin:0 !important;
}
.fw-field > .fw-ctrl > textarea.fw-live-ctrl {
  display:block !important;
  resize:none;
}
.fw-field > .fw-ctrl > input.fw-live-ctrl {
  display:block !important;
}
</style>
</head>
<body>
  ${pageHTMLs.join('\n')}
  <script>
    window.onload = function() {
      setTimeout(function() { window.focus(); window.print(); }, 400);
    };
  <\/script>
</body>
</html>`;

  S.zoom = origZ; applyZoom();

  // Use hidden iframe to avoid popup blocker
  let printFrame = document.getElementById('_scPrintFrame');
  if (printFrame) printFrame.remove();
  printFrame = document.createElement('iframe');
  printFrame.id = '_scPrintFrame';
  printFrame.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;border:none;opacity:0;';
  document.body.appendChild(printFrame);
  const frameDoc = printFrame.contentDocument || printFrame.contentWindow.document;
  frameDoc.open();
  frameDoc.write(htmlDoc);
  frameDoc.close();
  showToast('Opening print dialog…', 'info');
}

/* ═══════════════════════════════════════════════════════
   IMPORT
═══════════════════════════════════════════════════════ */
function openImportModal() {
  if (!_scGate('openImportModal')) return;
  document.getElementById('importStatus').textContent = '';
  document.getElementById('importProg').style.display = 'none';
  document.getElementById('importFill').style.width = '0%';
  document.getElementById('importFill').style.background = 'var(--ui-accent)';
  _pendingImport = null;
  document.getElementById('importChoice').style.display = 'none';
  document.getElementById('uscdPanel').style.display = 'none';
  document.getElementById('importDZ').style.display = '';
  setupDZ('importDZ', 'importFile', f => handleImport(f));
  openMdl('importMdl');
}

// A file is "legacy" if it predates the migration this build knows about —
// either it has no lastLoaded tag at all (pre-versioning file, could be
// anywhere from v1 up) or it's tagged below MIGRATION_BUILD.
function isLegacyFile(data) {
  return !(data && data.meta && typeof data.meta.lastLoaded === 'number' && data.meta.lastLoaded >= MIGRATION_BUILD);
}

let _pendingImport = null; // {data, file} awaiting the user's update/import-direct choice

function handleImport(file) {
  if (!file) return;
  const status = document.getElementById('importStatus');
  const prog   = document.getElementById('importProg');
  const fill   = document.getElementById('importFill');
  const _isU = file.name.toLowerCase().endsWith('.uscd');
  if (!_isU && !file.name.toLowerCase().endsWith('.scd')) {
    status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Only .scd and .uscd files can be imported.'; return;
  }
  if (DOC.opening) { status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Please wait for the current document to finish loading.'; return; }
  if (_isU) { handleUSCDImport(file); return; }
  prog.style.display = 'block'; fill.style.width = '20%';
  status.style.color = 'var(--ui-link)'; status.textContent = 'Reading file…';
  const r = new FileReader();
  r.onload = async e => {
    fill.style.width = '70%';
    try {
      let data = JSON.parse(e.target.result);
      if (data && data.scdEnc) { status.textContent = 'Locked — waiting for key image…'; data = await scdUnlockIfNeeded(data, file.name); }
      if (!data.pages) throw new Error('Not a valid SCD file');

      if (isLegacyFile(data)) {
        _pendingImport = { data, file };
        fill.style.width = '100%';
        status.textContent = '';
        showImportChoice(file);
        return;
      }

      fill.style.width = '90%'; status.textContent = 'Loading…';
      await finishImport(data, file, false);
    } catch(err) {
      fill.style.background = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; fill.style.width = '100%';
      status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Error: ' + err.message;
    }
  };
  r.onerror = () => { status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Failed to read file.'; };
  r.readAsText(file);
}

function showImportChoice(file) {
  document.getElementById('importDZ').style.display = 'none';
  document.getElementById('importProg').style.display = 'none';
  document.getElementById('importChoiceName').textContent = file.name;
  document.getElementById('importChoice').style.display = 'block';
}

function hideImportChoice() {
  document.getElementById('importChoice').style.display = 'none';
  document.getElementById('importDZ').style.display = '';
}

async function importChoiceUpdate() {
  if (!_pendingImport) return;
  const { data, file } = _pendingImport;
  _pendingImport = null;
  hideImportChoice();
  const status = document.getElementById('importStatus');
  const prog   = document.getElementById('importProg');
  prog.style.display = 'block'; prog.querySelector('.prog-fill').style.width = '90%';
  status.style.color = 'var(--ui-link)'; status.textContent = 'Updating & loading…';
  try {
    await finishImport(data, file, true);
  } catch(err) {
    document.getElementById('importFill').style.background = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))';
    status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Error: ' + err.message;
  }
}

async function importChoiceDirect() {
  if (!_pendingImport) return;
  const { data, file } = _pendingImport;
  _pendingImport = null;
  hideImportChoice();
  const status = document.getElementById('importStatus');
  const prog   = document.getElementById('importProg');
  prog.style.display = 'block'; prog.querySelector('.prog-fill').style.width = '90%';
  status.style.color = 'var(--ui-link)'; status.textContent = 'Loading…';
  try {
    await finishImport(data, file, false);
  } catch(err) {
    document.getElementById('importFill').style.background = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))';
    status.style.color = 'hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)))'; status.textContent = 'Error: ' + err.message;
  }
}

// Shared tail end of import, used whether the file went through the
// legacy-position migration or was loaded as-is. `migrate` runs
// migrateLegacyAbsPositions against the now-rendered DOM before the doc
// is persisted, so the correction is baked into what gets saved to Recents.
async function finishImport(data, file, migrate) {
  const status = document.getElementById('importStatus');
  const fill   = document.getElementById('importFill');

  // Flush current doc before switching
  await DOC.flush();

  // Assign brand-new identity BEFORE loadData so any triggered save hits the right slot
  const newId = genId();
  const importTitle = data.title || file.name.replace(/\.u?scd$/i, '') || 'Imported Document';
  data.title = importTitle;

  _currentDocIsLive  = false;
  _currentDocDriveId = null;
  _currentDocId      = newId;
  DOC.lockedTitle    = importTitle;

  loadData(data);
  if (migrate) {
    await delay(300); // let loadData's rendering (header/margins) settle first
    migrateLegacyAbsPositions(data);
  }
  document.getElementById('docTitle').value = importTitle;

  // Save immediately so it appears in Recents with the correct title
  await DOC.saveLocal();

  if (_defaultSaveLocation === 'drive' && _googleUser) {
    await makeDocLive(_currentDocId);
  }

  _openedFromRecents = true;
  const backBtn = document.getElementById('recBackBtn');
  if (backBtn) backBtn.style.display = 'flex';

  fill.style.width = '100%'; fill.style.background = 'var(--ui-accent)';
  status.style.color = 'var(--ui-link)'; status.textContent = 'Import successful!';
  setTimeout(() => { closeMdl('importMdl'); showToast('Document imported — saved to Recents', 'success'); }, 1200);
}

/* ═══════════════════════════════════════════════════════
   SCD DATA
═══════════════════════════════════════════════════════ */
function collectData() {
  // ── Locked image src list ──
  const lockedSrcs = [];
  S.lockedImgs.forEach(img => { if (img && img.src) lockedSrcs.push(img.src); });
  if (typeof LAZY !== 'undefined' && LAZY._lockSrcs) LAZY._lockSrcs.forEach(u => { if (!lockedSrcs.includes(u)) lockedSrcs.push(u); });

  // ── Embedded fonts ──
  const embeddedFonts = {};
  Object.entries(S.fonts || {}).forEach(([name, dataUrl]) => {
    embeddedFonts[name] = { type: 'file', data: dataUrl };
  });

  return {
    title: getTitle(),
    settings: {
      // ── Margins ──
      margin: (document.getElementById('pageMargin')||{value:'2'}).value,
      marginTop: (document.getElementById('marginTop')||{value:'2'}).value,
      marginBottom: (document.getElementById('marginBottom')||{value:'2'}).value,
      marginLeft: (document.getElementById('marginLeft')||{value:'2'}).value,
      marginRight: (document.getElementById('marginRight')||{value:'2'}).value,
      allowMarginOverride: (typeof MG !== 'undefined') ? MG.allowOverride : true,
      // ── Page background ──
      bgType: (document.getElementById('bgType')||{value:'solid'}).value,
      bgColor: (document.getElementById('bgColor')||{value:'#ffffff'}).value,
      bgColor2: (document.getElementById('bgColor2')||{value:'#e3f0ff'}).value,
      angle: (document.getElementById('gradientAngle')||{value:'135'}).value,
      // ── Typography ──
      spacing: (document.getElementById('lineSpacing')||{value:'1.5'}).value,
      font: S.font || 'Default',
      zoom: S.zoom || 100,
      wordSpacing: (document.getElementById('wordSpacing')||{value:'0'}).value,
      // ── Watermark ──
      watermark: (document.getElementById('watermarkText')||{value:''}).value,
      wmColor: (document.getElementById('wmColor')||{value:'#000000'}).value,
      wmFontSize: (document.getElementById('wmFontSize')||{value:'72'}).value,
      wmPosition: (document.getElementById('wmPosition')||{value:'center'}).value,
      wmBold: !!(document.getElementById('wmBold') && document.getElementById('wmBold').checked),
      wmFont: (document.getElementById('wmFont')||{value:''}).value,
      // ── Page numbering ──
      pnEnabled: !!PN.enabled,
      pnPages: (document.getElementById('pnPages')||{value:''}).value,
      pnStart: (document.getElementById('pnStart')||{value:'1'}).value,
      pnPosition: PN.position || 'top-center',
      pnFormats: [...PN.formats],
      pnSize: (document.getElementById('pnSize')||{value:'11'}).value,
      pnColor: (document.getElementById('pnColor')||{value:'#888888'}).value,
      pnHighlight: (document.getElementById('pnHighlight')||{value:'#ffffff'}).value,
      // ── Custom margins ──
      customMarginsEnabled: !!CMARG.enabled,
      activeMargins: CMARG.active.map(a => ({
        id: a.id, name: a.name, color: a.color,
        pages: a.pages, source: a.source, svg: a.svg,
      })),
      customMargins: CMARG.custom,
      // ── Page ruler / scaling ──
      scalingEnabled: !!(document.getElementById('scalingEnabled') && document.getElementById('scalingEnabled').checked),
      lazyPagesEnabled: !!(typeof LAZY !== 'undefined' && LAZY.enabled),
      lazyPagesManual: !!(typeof LAZY !== 'undefined' && LAZY.manual),
      scaleUnit: SCALE_STATE.unit || 'cm',
      scaleInterval: SCALE_STATE.interval || 1,
      scaleRulerSize: (document.getElementById('scaleRulerSize')||{value:'28'}).value,
      // ── Assistive writing ──
      awSpellCheck: !!(document.getElementById('awSpellCheck') || {checked:false}).checked,
      awWordPred: !!(document.getElementById('awWordPred') || {checked:false}).checked,
      awSentPred: !!(document.getElementById('awSentPred') || {checked:false}).checked,
      awAutoAssist: !!(document.getElementById('awAutoAssist') || {checked:false}).checked,
      awGrammarCheck: !!(document.getElementById('awGrammarCheck') || {checked:false}).checked,
      awOffensive: !!(document.getElementById('awOffensive') || {checked:false}).checked,
      awPlaceholder: !!(document.getElementById('awPlaceholder') || {checked:false}).checked,
      // ── Editor mode ──
      editorMode: VW.mode || 'editing',
      // ── LaTeX color ──
      latexCustomColor: (document.getElementById('latexCustomColor')||{value:'#1976d2'}).value,
      // ── Image locks (by src) ──
      lockedImageSrcs: lockedSrcs,
      // ── Link behaviour ──
      redirPreview: !!(document.getElementById('redirPreviewToggle') || {checked:true}).checked,
    },
    // Scoped to #editorArea on purpose: unscoped document.querySelectorAll here
    // would also pick up any stray .page-content/.page-header-area/.page-footer-area
    // clones left behind elsewhere in the DOM (page-manager thumbnails, orphaned
    // export-render clones), silently duplicating pages in the exported .scd.
    pages: [...document.querySelectorAll('#editorArea .page-content')].map(p => (p._lz != null ? p._lz : p.innerHTML)),
    headers: [...document.querySelectorAll('#editorArea .page-header-area')].map(h => h.innerHTML),
    footers: [...document.querySelectorAll('#editorArea .page-footer-area')].map(f => f.innerHTML),
    pageSizes: pgAllPages().map(p => { const d = pgOf(p); return (d.w === 21 && d.h === 29.7) ? 0 : [d.key, d.w, d.h]; }),
    embeddedFonts: Object.keys(embeddedFonts).length > 0 ? embeddedFonts : undefined,
    importedFontLinks: getImportedFontLinks().length > 0 ? getImportedFontLinks() : undefined,
    meta: {
      exportedAt: new Date().toISOString(),
      version: '3.1',
      app: 'Sugarcane Editor',
      pageCount: S.pageCount,
      // Which build last saved this file. Read on import to decide whether
      // the file needs to go through migration before it's safe to load.
      lastLoaded: APP_BUILD,
    },
  };
}

// Free-floating elements (drag-placed images, form fields) are saved with
// left/top relative to their nearest positioned ancestor at save time. That
// used to be .page; it's been .page-content since the layout change that
// added `position:relative` there (MIGRATION_BUILD). A file saved under the
// old anchor will render those elements offset by whatever .page-content is
// inset from .page (header height, margins, etc) — same symptom on any
// pre-change file regardless of how old it is. Detect via meta.lastLoaded
// rather than trying to enumerate every historical build's quirks.
// Must run after loadData() has rendered the page (so offsets reflect the
// real header/margin layout) and before collectData() re-serializes it.
function migrateLegacyAbsPositions(data) {
  if (data && data.meta && typeof data.meta.lastLoaded === 'number' && data.meta.lastLoaded >= MIGRATION_BUILD) return;
  document.querySelectorAll('#editorArea .page').forEach(pageEl => {
    const pc = pageEl.querySelector(':scope > .page-content');
    if (!pc) return;
    const dx = pc.offsetLeft, dy = pc.offsetTop;
    if (!dx && !dy) return;
    pc.querySelectorAll('[style*="position: absolute"],[style*="position:absolute"]').forEach(el => {
      const left = parseFloat(el.style.left) || 0;
      const top  = parseFloat(el.style.top)  || 0;
      el.style.left = (left - dx) + 'px';
      el.style.top  = (top  - dy) + 'px';
    });
  });
}

function loadData(data) {
  if (_mgReady) MG.loading = true;      // loading a document must never be "blocked" by the margin barrier
  try { return _loadDataCore(data); }
  finally { if (_mgReady) queueMicrotask(() => { MG.loading = false; mgSnapAll(); mgScheduleGuides(); }); }
}
function _loadDataCore(data) {
  _isLoadingData = true;
  // Reset any in-progress multi-snippet selection from a previous document —
  // the old wrapper elements are about to be discarded along with the page
  // content, so there's nothing to unwrap, just clear the tracking state.
  if (typeof SNIP !== 'undefined') {
    SNIP.items = [];
    document.getElementById('snippetPanel')?.classList.remove('open');
    document.getElementById('snippetToolbar')?.classList.remove('open');
    document.body.classList.remove('sc-snippet-bar-on');
    const chipsEl = document.getElementById('snippetToolbarChips');
    if (chipsEl) chipsEl.innerHTML = '';
  }
  // ── Restore embedded fonts first so they are available when content renders ──
  if (data.embeddedFonts && typeof data.embeddedFonts === 'object') {
    Object.entries(data.embeddedFonts).forEach(([name, font]) => {
      if (font.type === 'file' && font.data) {
        // Inject @font-face into the document head
        if (!document.querySelector(`style[data-efont="${CSS.escape(name)}"]`)) {
          const style = document.createElement('style');
          style.dataset.efont = name;
          style.textContent = `@font-face { font-family: '${name}'; src: url('${font.data}'); }`;
          document.head.appendChild(style);
        }
        // Register with FontFace API so browser knows about it
        if (!S.fonts[name]) {
          const face = new FontFace(name, `url(${font.data})`);
          face.load().then(f => { document.fonts.add(f); }).catch(() => {});
          S.fonts[name] = font.data;
          addFcFontOption(name);
        }
      }
    });
  }

  // ── Restore imported online font links ──
  // BUGFIX: this used to only call injectOnlineFontLink(), which drops a
  // <link> into <head> so the font renders — but never registered the font
  // in _fcLoadedOnlineFonts or the font-chooser list. That caused two bugs:
  //   1) The font visibly worked but was missing from the font list (it was
  //      never added via addFcFontOption).
  //   2) Worse: collectData()/getImportedFontLinks() read the document's
  //      importedFontLinks straight from the global _fcLoadedOnlineFonts
  //      set. Since restoring never populated that set, the autosave that
  //      fires ~200ms after load (see bottom of this function) re-saved the
  //      document WITHOUT the font link at all — so the next time the doc
  //      was opened, there was nothing left to restore and it silently fell
  //      back to the default font.
  // Fix: register each restored link the same way the "load a font" UI does.
  if (data.importedFontLinks && Array.isArray(data.importedFontLinks)) {
    data.importedFontLinks.forEach(url => {
      const fontName = extractFontNameFromUrl(url);
      if (!fontName) return;
      injectOnlineFontLink(url, fontName);
      addFcFontOption(fontName);
      if (!_fcLoadedOnlineFonts) _fcLoadedOnlineFonts = new Set();
      if (!_fcLoadedOnlineFonts.has(url)) {
        _fcLoadedOnlineFonts.add(url);
        localStorage.setItem('sc_loaded_online_fonts', JSON.stringify([..._fcLoadedOnlineFonts]));
      }
    });
  }

  if (data.title) document.getElementById('docTitle').value = data.title;

  // ── Restore all settings ──
  if (data.settings) {
    const s = data.settings;
    const el = id => document.getElementById(id);
    const set = (id, val) => { const e = el(id); if (e && val !== undefined && val !== null) e.value = val; };
    const chk = (id, val) => { const e = el(id); if (e && val !== undefined) e.checked = !!val; };

    // ── Margins ──
    if (s.margin !== undefined) { set('pageMargin', s.margin); updateMargins(s.margin); }
    if (s.marginTop !== undefined) set('marginTop', s.marginTop);
    if (s.marginBottom !== undefined) set('marginBottom', s.marginBottom);
    if (s.marginLeft !== undefined) set('marginLeft', s.marginLeft);
    if (s.marginRight !== undefined) set('marginRight', s.marginRight);
    if (s.marginTop !== undefined || s.marginLeft !== undefined) updateIndividualMargins();
    if (s.allowMarginOverride !== undefined && typeof mgSetOverride === 'function') mgSetOverride(s.allowMarginOverride, true);

    // ── Page background ──
    if (s.bgType !== undefined) { set('bgType', s.bgType); toggleGradientUI(s.bgType); }
    if (s.bgColor !== undefined) set('bgColor', s.bgColor);
    if (s.bgColor2 !== undefined) set('bgColor2', s.bgColor2);
    if (s.angle !== undefined) set('gradientAngle', s.angle);

    // ── Typography ──
    if (s.spacing !== undefined) { set('lineSpacing', s.spacing); updateLineSpacing(s.spacing); }
    if (s.wordSpacing !== undefined) { set('wordSpacing', s.wordSpacing); updateWordSpacing(s.wordSpacing); }
    if (s.font) {
      S.font = s.font;
      const sfEl = el('selectedFont');
      if (sfEl) sfEl.textContent = s.font;
      if (s.font !== 'Default') {
        setTimeout(() => {
          document.querySelectorAll('#editorArea .page-content').forEach(p => { p.style.fontFamily = s.font; });
        }, 200);
      }
    }
    if (s.zoom !== undefined) { S.zoom = s.zoom; applyZoom(); }

    // ── Watermark ──
    if (s.watermark !== undefined) set('watermarkText', s.watermark);
    if (s.wmColor !== undefined) set('wmColor', s.wmColor);
    if (s.wmFontSize !== undefined) set('wmFontSize', s.wmFontSize);
    if (s.wmPosition !== undefined) set('wmPosition', s.wmPosition);
    if (s.wmBold !== undefined) chk('wmBold', s.wmBold);
    if (s.wmFont !== undefined) { wmEnsureFontOption(s.wmFont); set('wmFont', s.wmFont); }

    // ── Page numbering ──
    if (s.pnEnabled !== undefined) {
      const pnOn = s.pnEnabled === true || s.pnEnabled === 'true';
      chk('pnEnabled', pnOn);
      togglePageNumbering(pnOn);
    }
    if (s.pnPages !== undefined) set('pnPages', s.pnPages);
    if (s.pnStart !== undefined) set('pnStart', s.pnStart);
    if (s.pnPosition) {
      PN.position = s.pnPosition;
      document.querySelectorAll('.pn-pos-btn').forEach(b => b.classList.toggle('active', b.dataset.pos === s.pnPosition));
    }
    if (s.pnFormats) {
      PN.formats = new Set(s.pnFormats);
      document.querySelectorAll('.pn-fmt-btn').forEach(b => b.classList.toggle('active', s.pnFormats.includes(b.dataset.fmt)));
    }
    if (s.pnSize !== undefined) set('pnSize', s.pnSize);
    if (s.pnColor !== undefined) set('pnColor', s.pnColor);
    if (s.pnHighlight !== undefined) set('pnHighlight', s.pnHighlight);

    // ── Custom margins ──
    if (s.customMargins && Array.isArray(s.customMargins)) {
      s.customMargins.forEach(cm => { if (!CMARG.custom.find(c => c.id === cm.id)) CMARG.custom.push(cm); });
    }
    if (s.customMarginsEnabled) {
      CMARG.enabled = true;
      chk('customMarginsEnabled', true);
      const sec = el('customMarginsSection');
      if (sec) sec.classList.add('active');
    }
    if (s.activeMargins && Array.isArray(s.activeMargins)) {
      CMARG.active = s.activeMargins;
      renderCmargActiveList();
    }

    // ── Page ruler / scaling ──
    if (s.scalingEnabled !== undefined) {
      chk('scalingEnabled', s.scalingEnabled);
      if (typeof togglePageScaling === 'function') togglePageScaling(!!s.scalingEnabled);
    }
    if (s.lazyPagesEnabled !== undefined && typeof toggleLazyPages === 'function') {
      LAZY.manual = !!s.lazyPagesManual;
      toggleLazyPages(!!s.lazyPagesEnabled, false);
      setTimeout(lazyAutoCheck, 0);
    }
    if (s.scaleUnit) {
      SCALE_STATE.unit = s.scaleUnit;
      document.querySelectorAll('#scaleUnitChips .scale-chip').forEach(b => b.classList.toggle('active', b.dataset.val === s.scaleUnit));
    }
    if (s.scaleInterval !== undefined) {
      SCALE_STATE.interval = s.scaleInterval;
      document.querySelectorAll('#scaleIntervalChips .scale-chip').forEach(b => b.classList.toggle('active', String(b.dataset.val) === String(s.scaleInterval)));
    }
    if (s.scaleRulerSize !== undefined) {
      set('scaleRulerSize', s.scaleRulerSize);
      SCALE_STATE.rulerSize = parseInt(s.scaleRulerSize) || 28;
    }

    // ── Assistive writing (guarded — only apply if AW state object exists) ──
    if (typeof AW !== 'undefined') {
      if (s.awSpellCheck !== undefined) { chk('awSpellCheck', s.awSpellCheck); if (s.awSpellCheck && typeof toggleSpellCheck === 'function') try { toggleSpellCheck(true); } catch(e) {} }
      if (s.awWordPred !== undefined) { chk('awWordPred', s.awWordPred); if (s.awWordPred && typeof toggleWordPrediction === 'function') try { toggleWordPrediction(true); } catch(e) {} }
      if (s.awSentPred && typeof spRestore === 'function') try { spRestore(); } catch(e) {}
      if (s.awAutoAssist !== undefined) { chk('awAutoAssist', s.awAutoAssist); if (typeof toggleAutoAssist === 'function') try { toggleAutoAssist(!!s.awAutoAssist); } catch(e) {} }
      if (s.awGrammarCheck !== undefined) { chk('awGrammarCheck', s.awGrammarCheck); if (typeof toggleGrammarCheck === 'function') try { toggleGrammarCheck(!!s.awGrammarCheck); } catch(e) {} }
      if (s.awOffensive !== undefined) { chk('awOffensive', s.awOffensive); if (typeof toggleOffensiveCheck === 'function') try { toggleOffensiveCheck(!!s.awOffensive); } catch(e) {} }
      if (s.awPlaceholder !== undefined) { chk('awPlaceholder', s.awPlaceholder); if (typeof togglePlaceholderBlocks === 'function') try { togglePlaceholderBlocks(!!s.awPlaceholder); } catch(e) {} }
    }

    // ── Editor mode ──
    if (s.editorMode && typeof setEditorMode === 'function') setEditorMode(s.editorMode);

    // ── LaTeX color ──
    if (s.latexCustomColor !== undefined) {
      set('latexCustomColor', s.latexCustomColor);
      if (typeof setLatexColor === 'function') setLatexColor(s.latexCustomColor, null);
    }
    if (s.redirPreview !== undefined) {
      chk('redirPreviewToggle', s.redirPreview);
      REDIR.enabled = !!s.redirPreview;
    }
  }
  resetPages();
  _lazyBuildPages(data);
  _isLoadingData = false;
  certResyncAll();
  certStartWatching();
  // Apply background and page numbers AFTER all pages exist
  updateBackground();
  bindPages(); updatePageIndicator(); updateWordCount(); updateWatermark(); renderPageNumbers();
  setTimeout(() => applyPageMarginDesigns(), 100);
  // Double-check every font actually used in the document is loaded, and
  // auto-load anything missing (covers fonts whose link failed to restore,
  // or documents saved before the importedFontLinks fix above existed).
  // Runs before the autosave below so any recovered font gets persisted.
  setTimeout(() => { verifyAndAutoLoadDocumentFonts(); }, 120);
  // Trigger a save so all restored settings are persisted (e.g. after version restore)
  setTimeout(() => scheduleAutoSave(), 200);
  // Restore per-image locks from saved src list
  const _lockedSrcs = new Set((data.settings && data.settings.lockedImageSrcs) || []);
  // Also support legacy global lock flag
  const _globalLock = !!(data.meta && data.meta.lockImages);
  if (_lockedSrcs.size > 0 || _globalLock) {
    setTimeout(() => {
      S.lockedImgs.clear();
      document.querySelectorAll('#editorArea .page-content img').forEach(img => {
        if (_globalLock || _lockedSrcs.has(img.src)) {
          S.lockedImgs.add(img);
          img.classList.add('img-locked');
          img.title = 'Image locked — hold to unlock';
        }
      });
    }, 250);
  } else {
    S.lockedImgs.clear();
  }
  setTimeout(() => {
    document.querySelectorAll('#editorArea .page-content img').forEach(wireImg);
    document.querySelectorAll('#editorArea .page-content .fw-field').forEach(wireFormField);
    document.querySelectorAll('#editorArea .page-content .sc-banner').forEach(wireBanner);
    document.querySelectorAll('#editorArea .page-content table').forEach(t => {
      t.style.borderCollapse = 'collapse';
      t.querySelectorAll('td,th').forEach(c => { c.style.border = '1px solid #ccc'; c.style.padding = '6px 8px'; });
    });
  }, 100);
  checkContent();
  scheduleAutoSave();
}

function resetPages() {
  const area = document.getElementById('editorArea');
  const btn  = area.querySelector('.add-page-btn');

  // ── Remove every page-outer except the first ──
  const outers = [...area.querySelectorAll('.page-outer')];
  outers.forEach((o, i) => { if (i > 0) o.remove(); });

  // ── Also remove any bare .page not wrapped in a .page-outer ──
  [...area.querySelectorAll('.page')].forEach((p, i) => {
    if (i > 0 && !p.closest('.page-outer')) p.remove();
  });

  // ── Ensure exactly one page-outer exists (re-create if page 1 was deleted) ──
  const remaining = area.querySelector('.page-outer');
  if (!remaining) {
    const outer = document.createElement('div');
    outer.className = 'page-outer'; outer.id = 'pageOuter1';
    const page = document.createElement('div');
    page.className = 'page'; page.id = 'page1';
    page.innerHTML =
      '<div class="watermark" id="watermark1"></div>' +
      '<div class="page-header-area" id="pageHeader1" data-placeholder="Header\u2026"></div>' +
      '<div class="page-content" contenteditable="true" id="pageContent1"></div>' +
      '<div class="page-footer-area" id="pageFooter1" data-placeholder="Footer\u2026"></div>';
    outer.appendChild(page);
    btn ? area.insertBefore(outer, btn) : area.prepend(outer);
  }

  // ── Clear the first page's content using DOM-order accessors (no hardcoded IDs) ──
  const firstPage = area.querySelector('.page-outer .page');
  if (firstPage) {
    const pc = firstPage.querySelector('.page-content');
    const ph = firstPage.querySelector('.page-header-area');
    const pf = firstPage.querySelector('.page-footer-area');
    if (pc) pc.innerHTML = '';
    if (ph) ph.innerHTML = '';
    if (pf) pf.innerHTML = '';
    pgApplyEl(firstPage, null);
  }

  S.pageCount = 1;
  const ind = document.getElementById('pageIndicator');
  if (ind) ind.textContent = '1/1';
}

/* ═══════════════════════════════════════════════════════
   TEMPLATE SHARING
═══════════════════════════════════════════════════════ */
function shareTemplate(mode) {
  const data = collectData();
  const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(data))));
  const url = `${location.origin}${location.pathname}#TMP=${encoded}`;
  if (url.length > 8000) showToast('Warning: link may be too large for some browsers', 'info');
  if (mode === 'open') { window.open(url, '_blank'); }
  else { navigator.clipboard.writeText(url).then(() => showToast('Link copied!', 'success')).catch(() => showToast('Could not copy link', 'error')); }
}

function getTemplateLinks() {
  const data = collectData();
  const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(data))));
  const base = `${location.origin}${location.pathname}`;
  return {
    edit: base + '#TMP=' + encoded,
    view: base + '#VIEW=' + encoded,
  };
}

/* Re-encodes all #TMP= and #VIEW= links in the live document so they
   reflect the current document state before any export or print. */
function refreshSpecialBtns() {
  const anchors = [...document.querySelectorAll('#editorArea .page-content a[href], #editorArea .page-header-area a[href], #editorArea .page-footer-area a[href]')];
  const hasTmp  = anchors.some(a => a.getAttribute('href').includes('#TMP='));
  const hasView = anchors.some(a => a.getAttribute('href').includes('#VIEW='));
  if (!hasTmp && !hasView) return; // nothing to update
  const links = getTemplateLinks();
  anchors.forEach(a => {
    const href = a.getAttribute('href') || '';
    if (href.includes('#TMP='))  a.setAttribute('href', links.edit);
    if (href.includes('#VIEW=')) a.setAttribute('href', links.view);
  });
}

function loadTemplateFromHash() {
  const hash = location.hash;
  if (hash.startsWith('#TMP=')) {
    try {
      const data = JSON.parse(decodeURIComponent(escape(atob(hash.slice(5)))));
      const title = data.title || data.meta?.title || 'Untitled Document';
      data.title = title;
      setTimeout(() => {
        loadData(data);
        document.getElementById('docTitle').value = title; // re-stamp — loadData won't fire if data.title was missing
        history.replaceState(null, '', ' ');
        showToast('Template loaded!', 'success');
      }, 300);
    } catch(e) { console.error(e); showToast('Failed to load template', 'error'); }
  } else if (hash.startsWith('#VIEW=')) {
    const payload = hash.slice(6);
    if (/^https?:\/\//i.test(payload)) {
      // #VIEW=<url> — fetch a document from a URL and open it read-only,
      // same fetch path as #SRC=<url> but forced into viewing mode.
      history.replaceState(null, '', ' ');
      showToast('Loading document from URL\u2026', 'info');
      fetch(payload)
        .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
        .then(async text => {
          let data = JSON.parse(text);
          if (data && data.scdEnc) data = await scdUnlockIfNeeded(data, 'document.scd');
          if (!data.pages) throw new Error('Not a valid SCD file');
          let name;
          try { name = decodeURIComponent(payload.split('/').pop().split('?')[0].replace(/\.scd$/i, '')); } catch(_) { name = ''; }
          const title = data.title || data.meta?.title || name || 'Untitled Document';
          data.title = title;
          setTimeout(() => {
            loadData(data);
            document.getElementById('docTitle').value = title;
            setEditorMode('viewing');
            showToast('Opened in viewing mode', 'success');
          }, 300);
        })
        .catch(e => { console.error(e); showToast('Failed to load document from URL: ' + e.message, 'error'); });
    } else {
      try {
        const data = JSON.parse(decodeURIComponent(escape(atob(payload))));
        const title = data.title || data.meta?.title || 'Untitled Document';
        data.title = title;
        setTimeout(() => {
          loadData(data);
          document.getElementById('docTitle').value = title; // re-stamp — loadData won't fire if data.title was missing
          history.replaceState(null, '', ' ');
          setEditorMode('viewing');
          showToast('Opened in viewing mode', 'success');
        }, 300);
      } catch(e) { console.error(e); showToast('Failed to load template', 'error'); }
    }
  } else if (hash.startsWith('#OPENLOCAL=')) {
    const localId = hash.slice('#OPENLOCAL='.length);
    if (!localId) { showToast('No document ID provided', 'error'); return; }
    history.replaceState(null, '', ' ');
    showToast('Opening new document\u2026', 'info');
    (async () => {
      try {
        await DOC.flush();
        const db = await openDB();
        const rec = await new Promise((res, rej) => {
          const tx = db.transaction(STORE, 'readonly');
          const req = tx.objectStore(STORE).get(localId);
          req.onsuccess = () => res(req.result);
          req.onerror = e => rej(e.target.error);
        });
        if (!rec || !rec.data) throw new Error('Document not found');
        const data = JSON.parse(rec.data);
        _currentDocId      = localId;
        _currentDocIsLive  = false;
        _currentDocDriveId = null;
        DOC.lockedTitle     = rec.title || data.title || 'Untitled Document';
        data.title          = DOC.lockedTitle; // always honour the stored title, not whatever's in JSON
        setTimeout(() => {
          loadData(data);
          document.getElementById('docTitle').value = DOC.lockedTitle; // re-stamp after loadData
          showToast('Document created!', 'success');
        }, 300);
      } catch(e) {
        console.error(e);
        showToast('Failed to open new document: ' + e.message, 'error');
      }
    })();
  } else if (hash.startsWith('#SRC=drive:')) {
    const fileId = hash.slice('#SRC=drive:'.length);
    if (!fileId) { showToast('No Drive file ID provided', 'error'); return; }
    history.replaceState(null, '', ' ');
    showToast('Loading shared document\u2026', 'info');
    (async () => {
      try {
        await DOC.flush(); // save/settle whatever was already open first
        const text = await driveFetchPublicContent(fileId);
        const data = JSON.parse(text);
        if (!data.pages) throw new Error('Not a valid SCD file');
        // Stamp identity BEFORE loadData, same pattern as opening a live Drive doc —
        // if the viewer is the owner, edits will save straight back to this file;
        // if not, Drive will simply reject the save (403) since they're a Viewer.
        _currentDocId      = null;
        _currentDocIsLive  = true;
        _currentDocDriveId = fileId;
        const title = data.title || data.meta?.title || 'Untitled Document';
        data.title         = title; // bake it in so loadData restores it
        DOC.lockedTitle    = title;
        setTimeout(() => {
          loadData(data);
          document.getElementById('docTitle').value = title; // re-stamp — loadData won't fire if data.title was missing
          showToast('Shared document loaded!', 'success');
        }, 300);
      } catch(e) {
        console.error(e);
        showToast('Failed to load shared document: ' + e.message, 'error');
      }
    })();
  } else if (hash.startsWith('#SRC=')) {
    const srcUrl = hash.slice(5);
    if (!srcUrl) { showToast('No URL provided for #SRC', 'error'); return; }
    history.replaceState(null, '', ' ');
    showToast('Loading document from URL\u2026', 'info');
    fetch(srcUrl)
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .then(async text => {
        let data = JSON.parse(text);
        if (data && data.scdEnc) data = await scdUnlockIfNeeded(data, 'document.scd');
        if (!data.pages) throw new Error('Not a valid SCD file');
        let name;
        try { name = decodeURIComponent(srcUrl.split('/').pop().split('?')[0].replace(/\.scd$/i, '')); } catch(_) { name = ''; }
        const title = data.title || data.meta?.title || name || 'Untitled Document';
        data.title = title;
        setTimeout(() => {
          loadData(data);
          document.getElementById('docTitle').value = title; // re-stamp — loadData won't fire if data.title was missing
          showToast('Document loaded from URL!', 'success');
        }, 300);
      })
      .catch(e => { console.error(e); showToast('Failed to load document from URL: ' + e.message, 'error'); });
  }
}

/* ═══════════════════════════════════════════════════════
   THEME
═══════════════════════════════════════════════════════ */
function initTheme() {
  const btn = document.getElementById('themeBtn');
  const icon = btn.querySelector('.material-symbols-outlined');
  const isVer = () => !!(window.SCTheme && SCTheme.verified());
  const iconName = dark => isVer() ? 'brush' : (dark ? 'light_mode' : 'dark_mode');
  window._scThemeIcon = () => { icon.textContent = iconName(document.body.classList.contains('dark')); btn.title = isVer() ? 'Theme panel' : 'Toggle dark mode'; };
  const apply = dark => {
    document.body.classList.toggle('dark', dark);
    document.documentElement.classList.toggle('dark', dark);
    icon.textContent = iconName(dark);
  };
  apply(getCookie('toolsuite_theme') === 'dark');
  btn.addEventListener('click', () => {
    if (isVer()) { SCTheme.open(); return; }
    const d = document.body.classList.toggle('dark');
    document.documentElement.classList.toggle('dark', d);
    document.cookie = 'toolsuite_theme=' + (d ? 'dark' : 'light') + ';path=/;max-age=31536000;SameSite=Lax';
    if (typeof vhFixSelectStyle === 'function') vhFixSelectStyle();
    icon.textContent = iconName(d);
  });
}

/* ═══════════════════════════════════════════════════════
   TIPS
═══════════════════════════════════════════════════════ */
const TIPS = [
  'Welcome to Sugarcane Editor! A focused A4 document editor.',
  'Right-click on a blank area to access Insert, Add, Find, Warp, and Delete options — just like Windows!',
  'Page numbering is now available in the sidebar — choose position, style, color, and which pages to number.',
  'Import Images to better your document.',
  'Lock images in their right-click popup to prevent accidental moves or deletions.',
  'Text popup always appears below your selection — never covering what you\'re editing.',
  'Add page headers and footers via the right-click menu — apply to current page or all pages.',
  'Use Find and Replace to update text across specific pages or the entire document.',
  'Warp to any heading or jump to a specific page number using the right-click Warp menu.',
  'The toolbar popups can be collapsed to a single scrollable row — saved between sessions.',
  'Export to PDF, SCD, DOCX, TXT, or JPG. Import only accepts .scd re-editable files.',
];

function initTips() {
  if (document.body.classList.contains('converter-mode')) return;
  const KEY = 'sc-tips-v3';
  if (localStorage.getItem(KEY)) return;
  let idx = 0;
  const box = document.getElementById('tipBox');
  const render = () => {
    document.getElementById('tipText').textContent = TIPS[idx];
    document.getElementById('tipBar').style.width = `${((idx+1)/TIPS.length)*100}%`;
    document.getElementById('tipPrev').style.visibility = idx === 0 ? 'hidden' : 'visible';
    document.getElementById('tipNext').textContent = idx === TIPS.length - 1 ? 'Got it' : 'Next';
  };
  window.tipNav = dir => {
    if (dir === 1 && idx === TIPS.length - 1) {
      localStorage.setItem(KEY, '1'); box.classList.add('hide');
      setTimeout(() => box.remove(), 350); return;
    }
    idx = Math.max(0, Math.min(TIPS.length-1, idx+dir)); render();
  };
  render();
  setTimeout(() => box.classList.add('show'), 1500);
}

/* ═══════════════════════════════════════════════════════
   TOAST
═══════════════════════════════════════════════════════ */
function showToast(msg, type = 'info', ms) {
  if (type === 'warning') type = 'info';
  const stack = document.getElementById('toastStack');
  // Max 3 toasts; remove oldest (bottom of stack = index 0 = top visually since flex-col) if over limit
  while (stack.children.length >= 3) stack.removeChild(stack.children[0]);

  const t = document.createElement('div');
  t.className = `toast ${type}`;
  const icons = {success:'check_circle', error:'error', info:'info'};
  t.innerHTML = `<span class="material-symbols-outlined" style="font-size:17px">${icons[type]||'info'}</span><span>${esc(msg)}</span>`;
  stack.appendChild(t);
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('show')));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 350); }, ms || 3300);
}

/* ═══════════════════════════════════════════════════════
   UTILS
═══════════════════════════════════════════════════════ */
function getTitle() { return document.getElementById('docTitle').value || 'Untitled'; }
function safeFile(n) { return n.replace(/[<>:"/\\|?*]/g,'_').replace(/\s+/g,'_').slice(0,80); }
function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function delay(ms) { return new Promise(r => setTimeout(r, ms)); }
function dlBlob(blob, name) {
  const u = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = u; a.download = name; document.body.appendChild(a); a.click();
  document.body.removeChild(a); setTimeout(() => URL.revokeObjectURL(u), 500);
}

window.addEventListener('error', e => console.error('[Sugarcane]', e.message));

/* ═══════════════════════════════════════════════════════
   INSERT TIME / DATE
═══════════════════════════════════════════════════════ */
const DT_FORMATS = [
  { group: '12-Hour Time', formats: ['h','hh','h:mm','hh:mm','h:mm:ss','hh:mm:ss','h:mm A','hh:mm A','h:mm:ss A','hh:mm:ss A','h:mm a','hh:mm a','h:mm:ss a','hh:mm:ss a'] },
  { group: '24-Hour Time', formats: ['H','HH','H:mm','HH:mm','H:mm:ss','HH:mm:ss','H:mm:ss.SSS','HH:mm:ss.SSS'] },
  { group: 'Extra Time', formats: ['HHmm','HHmmss','HHmmssSSS','HH:mm:ss Z','HH:mm:ss ZZ','HH:mm:ss.SSS Z'] },
  { group: 'Day-Month-Year', formats: ['d-M-yyyy','dd-MM-yyyy','d/MM/yyyy','dd/MM/yyyy','d MMM yyyy','dd MMM yyyy','d MMMM yyyy','dd MMMM yyyy','d/M/yy','dd/MM/yy'] },
  { group: 'Month-Day-Year', formats: ['M-d-yyyy','MM-dd-yyyy','M/d/yyyy','MM/dd/yyyy','MMM d, yyyy','MMMM d, yyyy','MMM dd, yyyy','MMMM dd, yyyy'] },
  { group: 'Year-Month-Day (ISO)', formats: ['yyyy-M-d','yyyy-MM-dd','yyyy/MM/dd','yyyyMMdd'] },
  { group: 'Week', formats: ["YYYY-ww","YYYY-'W'ww","YYYY-'W'ww-e"] },
  { group: 'Ordinal', formats: ['yyyy-DDD','yyyy-DDDD'] },
  { group: 'Full Date-Time', formats: ['dd-MM-yyyy HH:mm','dd-MM-yyyy HH:mm:ss','dd/MM/yyyy HH:mm:ss','yyyy-MM-dd HH:mm','yyyy-MM-dd HH:mm:ss','MM/dd/yyyy hh:mm a','MM/dd/yyyy hh:mm:ss a','yyyy/MM/dd HH:mm:ss'] },
  { group: 'With Timezone', formats: ["yyyy-MM-dd'T'HH:mm:ssZ","yyyy-MM-dd'T'HH:mm:ss.SSSZ","yyyy-MM-dd HH:mm:ss Z","yyyy-MM-dd'T'HH:mmZ","EEE, dd MMM yyyy HH:mm:ss Z","EEE, dd MMM yyyy HH:mm:ss GMT"] },
  { group: 'Named Weekdays', formats: ['EEEE, dd MMMM yyyy','EEE, dd MMM yyyy','EEEE, d MMM yyyy HH:mm:ss','EEEE, d MMM yyyy hh:mm a'] },
  { group: 'Machine Formats', formats: ['Unix timestamp seconds','Unix timestamp ms','ISO 8601','RFC 3339'] },
  { group: 'Weird Formats', formats: ["yyyy.MM.dd G 'at' HH:mm:ss z","EEE MMM dd HH:mm:ss z yyyy","dd-MMM-yy","dd-MMM-yyyy","yyMMdd","ddMMyyyy","MMddyyyy"] },
];

let dtSelectedFmt = null;

function formatDateWithPattern(pattern, now) {
  const pad = (n,l=2) => String(n).padStart(l,'0');
  const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const MONTHS_LONG  = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const DAYS_SHORT   = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const DAYS_LONG    = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const Y=now.getFullYear(), M=now.getMonth()+1, D=now.getDate();
  const H=now.getHours(), Min=now.getMinutes(), Sec=now.getSeconds(), ms=now.getMilliseconds();
  const h12=H%12||12, ampm=H<12?'AM':'PM';
  const tzo=now.getTimezoneOffset(), tzS=(tzo<=0?'+':'-')+pad(Math.abs(Math.floor(tzo/60)))+':'+pad(Math.abs(tzo%60));
  const tzSNoColon=tzS.replace(':','');
  const dayOfYear=Math.floor((now-new Date(Y,0,0))/(1000*60*60*24));
  const getWeekNum=d=>{const s=new Date(d.getFullYear(),0,1);return Math.ceil(((d-s)/86400000+s.getDay()+1)/7);};
  const ww=pad(getWeekNum(now));
  const dow=now.getDay(); // 0=Sun

  if(pattern==='Unix timestamp seconds') return String(Math.floor(now.getTime()/1000));
  if(pattern==='Unix timestamp ms') return String(now.getTime());
  if(pattern==='ISO 8601') return now.toISOString();
  if(pattern==='RFC 3339') return now.toISOString().replace('T',' ').replace(/\.\d+Z$/,'+00:00');

  let s=pattern;
  // Escape quoted literals first
  const literals=[];
  s=s.replace(/'([^']*)'/g,(_,g)=>{literals.push(g);return `\x00${literals.length-1}\x00`;});

  // Longest tokens first
  s=s.replace(/EEEE/g,DAYS_LONG[dow]);
  s=s.replace(/EEE/g,DAYS_SHORT[dow]);
  s=s.replace(/MMMM/g,MONTHS_LONG[M-1]);
  s=s.replace(/MMM/g,MONTHS_SHORT[M-1]);
  s=s.replace(/yyyy/g,Y).replace(/YYYY/g,Y);
  s=s.replace(/yy/g,String(Y).slice(-2));
  s=s.replace(/MM/g,pad(M));
  s=s.replace(/M/g,M);
  s=s.replace(/dd/g,pad(D));
  s=s.replace(/d/g,D);
  s=s.replace(/HH/g,pad(H));
  s=s.replace(/H/g,H);
  s=s.replace(/hh/g,pad(h12));
  s=s.replace(/h/g,h12);
  s=s.replace(/mm/g,pad(Min));
  s=s.replace(/ss/g,pad(Sec));
  s=s.replace(/SSS/g,pad(ms,3));
  s=s.replace(/A/g,ampm);
  s=s.replace(/a/g,ampm.toLowerCase());
  s=s.replace(/ZZ/g,tzSNoColon);
  s=s.replace(/Z/g,tzS);
  s=s.replace(/z/g,tzS);
  s=s.replace(/G/g,'AD');
  s=s.replace(/ww/g,ww);
  s=s.replace(/e/g,dow);
  s=s.replace(/DDDD/g,pad(dayOfYear,4));
  s=s.replace(/DDD/g,pad(dayOfYear,3));
  // Restore literals
  s=s.replace(/\x00(\d+)\x00/g,(_,i)=>literals[+i]);
  return s;
}

function openDateTimeModal() {
  dtSelectedFmt = null;
  document.getElementById('dtInsertBtn').disabled = true;
  document.getElementById('dtSearch').value = '';
  document.getElementById('dtPreview').textContent = '—';
  renderDtList('');
  const m = document.getElementById('dateTimeMdl');
  _closeAllOverlays('dateTimeMdl');
  m.classList.remove('modal-closing');
  m.classList.add('open');
  requestAnimationFrame(() => requestAnimationFrame(() => m.classList.add('modal-visible')));
}

function renderDtList(query) {
  const list = document.getElementById('dtList');
  list.innerHTML = '';
  const q = query.trim().toLowerCase();
  const now = new Date();
  DT_FORMATS.forEach(grp => {
    const matches = grp.formats.filter(f => !q || f.toLowerCase().includes(q) || grp.group.toLowerCase().includes(q));
    if (!matches.length) return;
    const lbl = document.createElement('div');
    lbl.className = 'dt-group-label';
    lbl.textContent = grp.group;
    list.appendChild(lbl);
    matches.forEach(fmt => {
      const preview = formatDateWithPattern(fmt, now);
      const row = document.createElement('div');
      row.className = 'dt-item' + (dtSelectedFmt===fmt?' selected':'');
      row.innerHTML = `<div style="font-size:12px;font-family:'Courier New',monospace;color:#555;flex-shrink:0">${esc(fmt)}</div><div style="font-size:13px;font-weight:600;color:hsl(calc(var(--sc-h,210) + 30) calc(27.8% * var(--sc-s,1)) 14.1%)">${esc(preview)}</div>`;
      row.onclick = () => {
        dtSelectedFmt = fmt;
        document.querySelectorAll('.dt-item').forEach(x=>x.classList.remove('selected'));
        row.classList.add('selected');
        document.getElementById('dtPreview').textContent = formatDateWithPattern(fmt, new Date());
        document.getElementById('dtInsertBtn').disabled = false;
      };
      list.appendChild(row);
    });
  });
  if (!list.children.length) {
    list.innerHTML = '<div style="text-align:center;padding:24px;color:#aaa;font-size:13px">No formats found</div>';
  }
}

function dtFilter(q) { renderDtList(q); }

function insertDateTime() {
  if (!dtSelectedFmt) return;
  const text = formatDateWithPattern(dtSelectedFmt, new Date());
  focusActivePageContent();
  document.execCommand('insertText', false, text);
  closeMdl('dateTimeMdl');
  showToast('Date/time inserted', 'success');
}

/* ═══════════════════════════════════════════════════════
   INSERT ICONS
   Each library is fetched straight from its own official GitHub repo
   (git tree listing for the names, raw.githubusercontent.com for the
   actual SVG bytes). Only the icon *names* are fetched up front —
   the SVG body for a given icon is lazy-loaded via IntersectionObserver
   the moment its grid cell scrolls into view, and cached after that.
═══════════════════════════════════════════════════════ */
const ICON_LIBS = {
  bi:              { label:'Bootstrap',  repo:'twbs/icons',            branch:'main',   dir:'icons/',                    suffix:'.svg' },
  tabler:          { label:'Tabler',     repo:'tabler/tabler-icons',   branch:'main',   dir:'icons/outline/',            suffix:'.svg' },
  ph:              { label:'Phosphor',   repo:'phosphor-icons/core',   branch:'main',   dir:'assets/regular/',           suffix:'.svg' },
  lucide:          { label:'Lucide',     repo:'lucide-icons/lucide',   branch:'main',   dir:'icons/',                    suffix:'.svg' },
  heroicons:       { label:'Heroicons',  repo:'tailwindlabs/heroicons',branch:'master', dir:'src/24/outline/',           suffix:'.svg' },
  'radix-icons':   { label:'Radix',      repo:'radix-ui/icons',        branch:'master', dir:'packages/radix-icons/icons/', suffix:'.svg' }
  // 'material-symbols' is handled separately below (google/material-design-icons
  // is far too large for a recursive tree listing, so it uses the Contents API
  // on just the symbols/web folder instead).
};

let iconLibState = {};       // prefix -> {allNames, filtered, loaded, loading, error, renderOffset, rawUrl(name)}
let iconSvgCache = {};       // rawUrl -> normalized svg text (currentColor-templated)
let activeIconTab = 'recents';
let iconSelected = null;     // {source:'custom'|'recent'|<prefix>, name, raw}
let iconColorMode = 'solid';
let _iconGridObs = null;

function libState(prefix) {
  if (!iconLibState[prefix]) iconLibState[prefix] = {allNames:[], filtered:[], loaded:false, loading:false, error:false, renderOffset:0, rawUrl:null};
  return iconLibState[prefix];
}

function openIconModal() {
  saveRange();
  iconSelected = null;
  document.getElementById('iconInsertBtn').disabled = true;
  document.getElementById('customSvgInput').value = '';
  document.getElementById('iconStylePanel').style.display = 'none';
  document.getElementById('iconStylePreview').innerHTML = '';
  document.getElementById('iconPickedLabel').textContent = 'No icon selected';
  if (window.SCFlow) SCFlow.togglePreview('iconMdl', false);
  iconColorMode = 'solid';
  setIconColorMode('solid', true);
  switchIconTab('recents');
  const m = document.getElementById('iconMdl');
  _closeAllOverlays('iconMdl');
  m.classList.remove('modal-closing');
  m.classList.add('open');
  requestAnimationFrame(() => requestAnimationFrame(() => m.classList.add('modal-visible')));
}

function switchIconTab(tab) {
  activeIconTab = tab;
  document.querySelectorAll('.icon-lib-chip').forEach(c => c.classList.toggle('active', c.dataset.lib === tab));
  document.getElementById('iconPanelRecents').style.display = tab === 'recents' ? 'block' : 'none';
  document.getElementById('iconPanelSearch').style.display  = tab === 'search'  ? 'block' : 'none';
  document.getElementById('iconPanelCustom').style.display  = tab === 'custom'  ? 'block' : 'none';
  document.getElementById('iconPanelLibrary').style.display = (tab !== 'recents' && tab !== 'search' && tab !== 'custom') ? 'block' : 'none';

  if (tab === 'recents') {
    renderRecentsGrid();
  } else if (tab === 'search') {
    runIconSearch();
  } else if (tab !== 'custom') {
    document.getElementById('iconLibSearch').value = '';
    document.getElementById('iconLibSearch').placeholder = `Search ${(ICON_LIBS[tab]||{label:'Material'}).label} icons…`;
    const st = libState(tab);
    if (st.loaded) {
      showLibraryGrid(tab);
    } else {
      document.getElementById('iconLibStatus').innerHTML = '<div class="spinner" style="margin:0 auto 10px"></div>Loading icons…';
      document.getElementById('iconLibStatus').style.display = 'block';
      document.getElementById('iconLibGrid').style.display = 'none';
      ensureLibLoaded(tab);
    }
  }
}

/* ── loading the icon NAME list from each library's own GitHub repo ──
   Pure data fetch, safe to call from any tab (Search included) — it only
   touches the Library-panel DOM when that library's own tab is the one
   actually showing. Concurrent callers share one in-flight promise. */
let _libLoadPromises = {};
function ensureLibLoaded(prefix) {
  const st = libState(prefix);
  if (st.loaded) return Promise.resolve();
  if (_libLoadPromises[prefix]) return _libLoadPromises[prefix];
  const p = (async () => {
    // 1) saved copy from a previous session — instant, no network, no API quota
    const cached = await iconDbGet('names:' + prefix);
    if (cached && Array.isArray(cached.names) && cached.names.length) {
      applyLibData(prefix, cached);
      if (activeIconTab === prefix) showLibraryGrid(prefix);
      return;
    }
    // 2) nothing saved yet — fetch from GitHub
    await loadIconLibrary(prefix);
  })().finally(() => { delete _libLoadPromises[prefix]; });
  _libLoadPromises[prefix] = p;
  return p;
}

/* ── persistent icon storage (IndexedDB) ──
   'names:<lib>' -> {names, branch, ts}     'svg:<url>' -> normalized svg text
   Every icon list and every icon SVG that loads is saved automatically, so it
   keeps working after a refresh, offline, or once GitHub's API quota runs out. */
const ICON_DB = {db: null};
function iconDbOpen() {
  return new Promise(res => {
    if (ICON_DB.db) return res(ICON_DB.db);
    try {
      const r = indexedDB.open('sc_icon_cache', 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv'); };
      r.onsuccess = () => { ICON_DB.db = r.result; res(r.result); };
      r.onerror = () => res(null);
      r.onblocked = () => res(null);
    } catch (e) { res(null); }
  });
}
async function iconDbGet(key) {
  const db = await iconDbOpen();
  if (!db) return null;
  return new Promise(res => {
    try {
      const rq = db.transaction('kv', 'readonly').objectStore('kv').get(key);
      rq.onsuccess = () => res(rq.result === undefined ? null : rq.result);
      rq.onerror = () => res(null);
    } catch (e) { res(null); }
  });
}
async function iconDbPut(key, val) {
  const db = await iconDbOpen();
  if (!db) return false;
  return new Promise(res => {
    try {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(val, key);
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
      tx.onabort = () => res(false);
    } catch (e) { res(false); }
  });
}

/* ── loading the icon NAME list from each library's own GitHub repo ── */
function iconRawUrlBuilder(prefix, branch) {
  if (prefix === 'material-symbols') {
    return (name) => `https://raw.githubusercontent.com/google/material-design-icons/master/symbols/web/${name}/materialsymbolsoutlined/${name}_24px.svg`;
  }
  const cfg = ICON_LIBS[prefix];
  return (name) => `https://raw.githubusercontent.com/${cfg.repo}/${branch || cfg.branch}/${cfg.dir}${name}${cfg.suffix}`;
}

function githubHttpError(res) {
  const rateLimited = res.status === 403 || res.status === 429;
  const err = new Error(rateLimited ? 'GitHub rate limit reached' : 'HTTP ' + res.status);
  err.rateLimited = rateLimited;
  return err;
}

/* Pure fetch — returns {names, branch}, touches no UI and no state. */
async function fetchIconNamesFromGitHub(prefix) {
  if (prefix === 'material-symbols') {
    const res = await fetch('https://api.github.com/repos/google/material-design-icons/contents/symbols/web');
    if (!res.ok) throw githubHttpError(res);
    const data = await res.json();
    return {names: data.filter(e => e.type === 'dir').map(e => e.name).sort(), branch: 'master'};
  }
  const cfg = ICON_LIBS[prefix];
  let branch = cfg.branch;
  let res = await fetch(`https://api.github.com/repos/${cfg.repo}/git/trees/${branch}?recursive=1`);
  if (!res.ok && res.status !== 403 && res.status !== 429) {
    // official default branch may differ from what we assumed — try the other common one
    branch = branch === 'main' ? 'master' : 'main';
    res = await fetch(`https://api.github.com/repos/${cfg.repo}/git/trees/${branch}?recursive=1`);
  }
  if (!res.ok) throw githubHttpError(res);
  const data = await res.json();
  const files = data.tree.filter(f =>
    f.path.startsWith(cfg.dir) &&
    f.path.endsWith(cfg.suffix) &&
    f.path.slice(cfg.dir.length).indexOf('/') === -1
  );
  const names = files.map(f => f.path.slice(cfg.dir.length, -cfg.suffix.length)).sort();
  if (!names.length) throw new Error('Empty icon list');
  return {names, branch};
}

function applyLibData(prefix, data) {
  const st = libState(prefix);
  st.allNames = data.names;
  st.rawUrl = iconRawUrlBuilder(prefix, data.branch);
  st.branch = data.branch;
  st.loaded = true;
  st.loading = false;
  st.error = false;
  const q = (activeIconTab === prefix ? (document.getElementById('iconLibSearch').value || '') : '').trim().toLowerCase();
  st.filtered = q ? st.allNames.filter(n => n.toLowerCase().includes(q)) : st.allNames;
}

function showIconLibError(prefix, err) {
  if (activeIconTab !== prefix) return;
  const detail = err && err.rateLimited
    ? 'GitHub is limiting requests from your network right now. Try again in a while.'
    : 'Check your connection and try again.';
  const status = document.getElementById('iconLibStatus');
  status.style.display = 'block';
  document.getElementById('iconLibGrid').style.display = 'none';
  status.innerHTML =
    '<span class="material-symbols-outlined" style="font-size:34px;color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)));display:block;margin-bottom:6px">cloud_off</span>' +
    '<div style="color:hsl(calc(0.0 * var(--sc-hk,1) + var(--sc-rb,0)) calc(65.1% * var(--sc-rs,1)) calc(50.6% + var(--sc-rl,0%)));font-weight:600;font-size:14px;margin-bottom:4px">Failed to load icons</div>' +
    '<div style="color:#888;font-size:12px;margin-bottom:14px">' + detail + '</div>' +
    '<button class="mbtn primary icon-retry-btn" onclick="reloadIconLibrary()">' +
    '<span class="material-symbols-outlined" style="font-size:17px">refresh</span>Retry</button>';
}

async function loadIconLibrary(prefix) {
  const st = libState(prefix);
  st.loading = true;
  try {
    const data = await fetchIconNamesFromGitHub(prefix);
    iconDbPut('names:' + prefix, {names: data.names, branch: data.branch, ts: Date.now()});
    applyLibData(prefix, data);
    if (activeIconTab === prefix) showLibraryGrid(prefix);
  } catch (e) {
    st.loading = false;
    st.error = true;
    showIconLibError(prefix, e);
    console.error('Icon library load error:', prefix, e);
  }
}

/* Reload button / Retry button.
   Success  -> saved list is replaced with the fresh one and the grid updates.
   Failure  -> if a saved list exists it simply stays on screen (no error state). */
async function reloadIconLibrary() {
  const prefix = activeIconTab;
  if (prefix === 'recents' || prefix === 'search' || prefix === 'custom') return;
  const btn = document.getElementById('iconReloadBtn');
  if (btn && btn.classList.contains('spinning')) return;
  const st = libState(prefix);
  if (btn) btn.classList.add('spinning');
  if (!st.loaded) {
    const status = document.getElementById('iconLibStatus');
    status.innerHTML = '<div class="spinner" style="margin:0 auto 10px"></div>Loading icons…';
    status.style.display = 'block';
    document.getElementById('iconLibGrid').style.display = 'none';
  }
  try {
    const data = await fetchIconNamesFromGitHub(prefix);
    await iconDbPut('names:' + prefix, {names: data.names, branch: data.branch, ts: Date.now()});
    applyLibData(prefix, data);
    if (activeIconTab === prefix) showLibraryGrid(prefix);
    showToast(`Icons updated · ${data.names.length} icons`, 'success');
  } catch (e) {
    console.error('Icon reload error:', prefix, e);
    if (st.loaded) {
      showToast('Couldn\u2019t refresh right now \u2014 using saved icons', 'info');
    } else {
      st.error = true;
      showIconLibError(prefix, e);
    }
  } finally {
    if (btn) btn.classList.remove('spinning');
  }
}

function showLibraryGrid(prefix) {
  document.getElementById('iconLibStatus').style.display = 'none';
  const grid = document.getElementById('iconLibGrid');
  grid.style.display = 'grid';
  document.getElementById('iconLibCount').textContent = `${libState(prefix).filtered.length} icons`;
  renderLibraryGrid(prefix);
}

function iconLibFilter(query) {
  const st = libState(activeIconTab);
  const q = query.trim().toLowerCase();
  st.filtered = q ? st.allNames.filter(n => n.toLowerCase().includes(q)) : st.allNames;
  document.getElementById('iconLibCount').textContent = `${st.filtered.length} icons`;
  renderLibraryGrid(activeIconTab);
}

function renderLibraryGrid(prefix) {
  const st = libState(prefix);
  const grid = document.getElementById('iconLibGrid');
  grid.innerHTML = '';
  st.renderOffset = 0;
  if (_iconGridObs) _iconGridObs.disconnect();
  _iconGridObs = new IntersectionObserver(iconObsCallback, {root: grid, rootMargin: '300px 0px'});
  iconAppendBatch(prefix, 300);
  if (!grid.dataset.scrollBound) {
    grid.dataset.scrollBound = '1';
    grid.addEventListener('scroll', () => {
      if (grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 120) {
        iconAppendBatch(activeIconTab, 300);
      }
    });
  }
}

function iconAppendBatch(prefix, count) {
  const st = libState(prefix);
  const grid = document.getElementById('iconLibGrid');
  const slice = st.filtered.slice(st.renderOffset, st.renderOffset + count);
  st.renderOffset += slice.length;
  slice.forEach(name => {
    const item = document.createElement('div');
    item.className = 'icon-grid-item';
    item.title = name;
    item.innerHTML = `<div class="icon-ph" style="width:22px;height:22px"></div><span>${name.replace(/[-_]/g,' ')}</span>`;
    item.onclick = () => selectLibraryIcon(prefix, name, item);
    grid.appendChild(item);
    _iconGridObs.observe(item);
    item._iconUrl = st.rawUrl(name);
  });
  if (!grid.children.length) {
    grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:24px;color:#aaa">No icons found</div>';
  }
}

function iconObsCallback(entries) {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      _iconGridObs.unobserve(entry.target);
      lazyLoadIconThumb(entry.target);
    }
  });
}

async function lazyLoadIconThumb(item) {
  const url = item._iconUrl;
  if (!url) return;
  try {
    const svg = await fetchIconSvg(url);
    const ph = item.querySelector('.icon-ph');
    if (ph) ph.outerHTML = svg.replace('<svg', '<svg width="22" height="22" ');
  } catch(e) {
    // leave the placeholder box — a failed single icon shouldn't break the grid
  }
}

async function fetchIconSvg(url) {
  if (iconSvgCache[url]) return iconSvgCache[url];
  const saved = await iconDbGet('svg:' + url);      // previously loaded -> straight from storage
  if (saved) { iconSvgCache[url] = saved; return saved; }
  const r = await fetch(url);
  if (!r.ok) throw new Error('icon fetch failed');
  const svg = normalizeSvgColor(await r.text());
  iconSvgCache[url] = svg;
  iconDbPut('svg:' + url, svg);                     // autosave every icon the moment it loads
  return svg;
}

/* Most icon-set repos already use currentColor for their fill/stroke, but a
   few export flat black paths — normalize those too so recoloring always works. */
function normalizeSvgColor(svg) {
  return svg
    .replace(/(fill|stroke)="#000000"/gi, '$1="currentColor"')
    .replace(/(fill|stroke)="#000"/gi, '$1="currentColor"')
    .replace(/(fill|stroke)="black"/gi, '$1="currentColor"');
}

async function selectLibraryIcon(prefix, name, itemEl) {
  document.querySelectorAll('.icon-grid-item.selected').forEach(x => x.classList.remove('selected'));
  itemEl.classList.add('selected');
  try {
    const svg = await fetchIconSvg(itemEl._iconUrl);
    iconSelected = {source: prefix, name, raw: svg};
    document.getElementById('iconInsertBtn').disabled = false;
    openIconStylePanel();
  } catch(e) {
    showToast('Could not load icon SVG', 'error');
  }
}

/* ── Recents ── */
function getRecentIcons() {
  try { return JSON.parse(localStorage.getItem('sc_recent_icons') || '[]'); } catch(e) { return []; }
}
function saveRecentIcon(entry) {
  let list = getRecentIcons().filter(e => !(e.source === entry.source && e.name === entry.name));
  list.unshift(entry);
  list = list.slice(0, 24);
  try { localStorage.setItem('sc_recent_icons', JSON.stringify(list)); } catch(e) {}
}
function renderRecentsGrid() {
  const list = getRecentIcons();
  const grid = document.getElementById('iconRecentsGrid');
  const empty = document.getElementById('iconRecentsEmpty');
  grid.innerHTML = '';
  empty.style.display = list.length ? 'none' : 'block';
  list.forEach(entry => {
    const item = document.createElement('div');
    item.className = 'icon-grid-item';
    item.title = entry.name;
    item.innerHTML = entry.raw.replace('<svg', '<svg width="22" height="22" ') + `<span>${entry.name.replace(/[-_]/g,' ')}</span>`;
    item.onclick = () => {
      document.querySelectorAll('.icon-grid-item.selected').forEach(x => x.classList.remove('selected'));
      item.classList.add('selected');
      iconSelected = {source: entry.source, name: entry.name, raw: entry.raw};
      document.getElementById('iconInsertBtn').disabled = false;
      openIconStylePanel();
    };
    grid.appendChild(item);
  });
}

/* ── Search tab: one query across Recents + any subset of providers ── */
const SEARCH_PROVIDER_IDS = ['bi','tabler','ph','lucide','heroicons','material-symbols','radix-icons'];
let iconSearchSource = 'all';         // 'recents' | 'exclude' | 'all'
let iconSearchProviders = new Set(SEARCH_PROVIDER_IDS);
let iconSearchResults = [];
let iconSearchRenderOffset = 0;
let _iconSearchObs = null;
let _iconSearchDebounce = null;
let _iconSearchToken = 0;

function setIconSearchSource(src) {
  iconSearchSource = src;
  document.querySelectorAll('#iconSearchSourceGroup .icon-search-chip').forEach(c => c.classList.toggle('active', c.dataset.source === src));
  document.getElementById('iconSearchProviderRow').style.display = src === 'recents' ? 'none' : 'flex';
  runIconSearch();
}

function toggleIconSearchProvider(prov) {
  if (prov === '__all__') {
    iconSearchProviders = new Set(SEARCH_PROVIDER_IDS);
  } else {
    if (iconSearchProviders.has(prov)) iconSearchProviders.delete(prov); else iconSearchProviders.add(prov);
  }
  document.querySelectorAll('#iconSearchProviderGroup .icon-search-chip').forEach(c => {
    if (c.dataset.prov === '__all__') c.classList.toggle('active', iconSearchProviders.size === SEARCH_PROVIDER_IDS.length);
    else c.classList.toggle('active', iconSearchProviders.has(c.dataset.prov));
  });
  runIconSearch();
}

function iconSearchDebounced() {
  clearTimeout(_iconSearchDebounce);
  _iconSearchDebounce = setTimeout(runIconSearch, 220);
}

async function runIconSearch() {
  const token = ++_iconSearchToken;
  const q = document.getElementById('iconSearchInput').value.trim().toLowerCase();
  const status = document.getElementById('iconSearchStatus');
  const grid = document.getElementById('iconSearchGrid');

  let results = [];

  // Recents — small/local, always cheap to include (with or without a query)
  if (iconSearchSource !== 'exclude') {
    getRecentIcons().forEach(r => {
      if (!q || r.name.toLowerCase().includes(q)) results.push({source: 'recents', name: r.name, raw: r.raw});
    });
  }

  // Providers — only worth searching once there's an actual query, otherwise
  // "all names of every selected provider" would be tens of thousands of rows
  if (iconSearchSource !== 'recents' && q) {
    const provs = [...iconSearchProviders];
    if (provs.length) {
      status.innerHTML = '<div class="spinner" style="margin:0 auto 10px"></div>Searching…';
      status.style.display = 'block';
      grid.style.display = 'none';
      await Promise.all(provs.map(ensureLibLoaded));
      if (token !== _iconSearchToken) return; // a newer search superseded this one
      provs.forEach(p => {
        const s = libState(p);
        if (!s.allNames) return;
        s.allNames.filter(n => n.toLowerCase().includes(q)).forEach(n => results.push({source: p, name: n, rawUrl: s.rawUrl(n)}));
      });
    }
  }

  if (token !== _iconSearchToken) return;
  iconSearchResults = results.slice(0, 1200); // sane cap on how many cells we render
  renderIconSearchGrid();
}

function renderIconSearchGrid() {
  const status = document.getElementById('iconSearchStatus');
  const grid = document.getElementById('iconSearchGrid');
  grid.innerHTML = '';
  iconSearchRenderOffset = 0;

  if (!iconSearchResults.length) {
    grid.style.display = 'none';
    status.style.display = 'block';
    const q = document.getElementById('iconSearchInput').value.trim();
    if (!q && iconSearchSource === 'recents') status.textContent = 'No recent icons yet.';
    else if (!q) status.textContent = 'Type to search across every provider.';
    else status.textContent = 'No icons found.';
    return;
  }

  status.style.display = 'none';
  grid.style.display = 'grid';
  if (_iconSearchObs) _iconSearchObs.disconnect();
  _iconSearchObs = new IntersectionObserver(iconSearchObsCallback, {root: grid, rootMargin: '300px 0px'});
  iconSearchAppendBatch(300);
  if (!grid.dataset.scrollBound) {
    grid.dataset.scrollBound = '1';
    grid.addEventListener('scroll', () => {
      if (grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 120) iconSearchAppendBatch(300);
    });
  }
}

function iconSearchAppendBatch(count) {
  const grid = document.getElementById('iconSearchGrid');
  const slice = iconSearchResults.slice(iconSearchRenderOffset, iconSearchRenderOffset + count);
  iconSearchRenderOffset += slice.length;
  slice.forEach(res => {
    const item = document.createElement('div');
    const libLabel = res.source === 'recents' ? 'Recents' : (ICON_LIBS[res.source] || {label: 'Material'}).label;
    item.className = 'icon-grid-item';
    item.title = `${res.name} — ${libLabel}`;
    if (res.raw) {
      item.innerHTML = res.raw.replace('<svg', '<svg width="22" height="22" ') + `<span>${res.name.replace(/[-_]/g,' ')}</span>`;
    } else {
      item.innerHTML = `<div class="icon-ph" style="width:22px;height:22px"></div><span>${res.name.replace(/[-_]/g,' ')}</span>`;
      item._iconUrl = res.rawUrl;
      _iconSearchObs.observe(item);
    }
    item.onclick = () => selectSearchResult(res, item);
    grid.appendChild(item);
  });
}

function iconSearchObsCallback(entries) {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      _iconSearchObs.unobserve(entry.target);
      lazyLoadIconThumb(entry.target);
    }
  });
}

async function selectSearchResult(res, itemEl) {
  document.querySelectorAll('.icon-grid-item.selected').forEach(x => x.classList.remove('selected'));
  itemEl.classList.add('selected');
  try {
    const raw = res.raw || await fetchIconSvg(res.rawUrl);
    iconSelected = {source: res.source, name: res.name, raw};
    document.getElementById('iconInsertBtn').disabled = false;
    openIconStylePanel();
  } catch(e) {
    showToast('Could not load icon SVG', 'error');
  }
}

/* ── Custom SVG paste ── */
function previewCustomSvg() {
  const val = document.getElementById('customSvgInput').value.trim();
  if (val.startsWith('<svg')) {
    iconSelected = {source: 'custom', name: 'custom-icon', raw: val};
    document.getElementById('iconInsertBtn').disabled = false;
    openIconStylePanel();
  } else {
    iconSelected = null;
    document.getElementById('iconInsertBtn').disabled = true;
    document.getElementById('iconStylePanel').style.display = 'none';
    document.getElementById('iconStylePreview').innerHTML = '';
    document.getElementById('iconPickedLabel').textContent = 'No icon selected';
  }
}

/* ── Color / gradient styling ── */
function openIconStylePanel() {
  document.getElementById('iconStylePanel').style.display = 'flex';
  updateIconStylePreview();
}

function setIconColorMode(mode, silent) {
  iconColorMode = mode;
  document.getElementById('iconModeSolidBtn').classList.toggle('active', mode === 'solid');
  document.getElementById('iconModeGradBtn').classList.toggle('active', mode === 'gradient');
  document.getElementById('iconColorRowSolid').style.display = mode === 'solid' ? 'flex' : 'none';
  document.getElementById('iconColorRowGrad').style.display = mode === 'gradient' ? 'flex' : 'none';
  document.getElementById('iconAngleRow').style.display = mode === 'gradient' ? 'flex' : 'none';
  if (!silent) updateIconStylePreview();
}

function angleToGradCoords(deg) {
  const rad = (deg - 90) * Math.PI / 180;
  const x1 = (50 - 50 * Math.cos(rad)).toFixed(1), y1 = (50 - 50 * Math.sin(rad)).toFixed(1);
  const x2 = (50 + 50 * Math.cos(rad)).toFixed(1), y2 = (50 + 50 * Math.sin(rad)).toFixed(1);
  return {x1: x1+'%', y1: y1+'%', x2: x2+'%', y2: y2+'%'};
}

function applyIconColor(rawSvg) {
  if (iconColorMode === 'solid') {
    const color = document.getElementById('iconColor1').value;
    return rawSvg.replace(/currentColor/g, color);
  }
  const a = document.getElementById('iconColorA').value;
  const b = document.getElementById('iconColorB').value;
  const angle = +document.getElementById('iconGradAngle').value;
  const gid = 'iconGrad' + Date.now();
  const c = angleToGradCoords(angle);
  const defs = `<defs><linearGradient id="${gid}" x1="${c.x1}" y1="${c.y1}" x2="${c.x2}" y2="${c.y2}"><stop offset="0%" stop-color="${a}"/><stop offset="100%" stop-color="${b}"/></linearGradient></defs>`;
  let out = rawSvg.replace(/currentColor/g, `url(#${gid})`);
  out = out.replace(/(<svg[^>]*>)/, `$1${defs}`);
  return out;
}

function updateIconStylePreview() {
  document.getElementById('iconAngleVal').textContent = document.getElementById('iconGradAngle').value + '°';
  if (!iconSelected) return;
  const styled = applyIconColor(iconSelected.raw);
  document.getElementById('iconStylePreview').innerHTML = styled;
  const _il = document.getElementById('iconPickedLabel');
  if (_il) { const lib = (typeof ICON_LIBS !== 'undefined' && ICON_LIBS[iconSelected.source]) ? ICON_LIBS[iconSelected.source].label : (iconSelected.source === 'custom' ? 'Custom SVG' : iconSelected.source); _il.textContent = (iconSelected.source === 'custom' ? 'Custom SVG' : iconSelected.name.replace(/[-_]/g, ' ') + ' · ' + lib); }
}

/* ── Insert ── */
function insertSelectedIcon() {
  if (!iconSelected) return;

  // Restore the caret exactly where it was when the modal opened (same
  // proven saveRange()/restoreRange()/insertAtCursor() pipeline every other
  // insert flow uses) — this is what keeps the icon landing on whichever
  // page/position the user's cursor was actually on.
  restoreRange();

  const svgStr = applyIconColor(iconSelected.raw);
  const b64 = btoa(unescape(encodeURIComponent(svgStr)));
  const dataUrl = 'data:image/svg+xml;base64,' + b64;
  const img = makeImg(dataUrl);   // makeImg → wireImg → full drag + resize
  img.alt = iconSelected.name || 'icon';
  img.style.width  = '40px';
  img.style.height = '40px';
  img.style.maxWidth = 'none';
  img.style.cursor  = 'move';
  img.style.display = 'inline-block';
  img.style.verticalAlign = 'middle';

  if (iconSelected.source !== 'custom') {
    saveRecentIcon({source: iconSelected.source, name: iconSelected.name, raw: iconSelected.raw});
  }

  insertAtCursor(img);
  pickImg(img);
  closeMdl('iconMdl');
  scheduleAutoSave();
  showToast('Icon inserted — drag to move, handles to resize', 'success');
}

function focusActivePageContent() {
  const target = S.currentContextPage
    ? S.currentContextPage.querySelector('.page-content')
    : (document.querySelector('.page-content:focus') || document.querySelector('#editorArea .page-content'));
  if (target) target.focus();
}

