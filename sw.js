// ============================================================
//  Oryn — Service Worker  v5.8.0
//  Strategies:
//    SHELL_CACHE  → Cache-first  (own .html pages, app shell)
//    LIB_CACHE    → Stale-while-revalidate  (CDN / third-party libs)
//    NEVER_CACHE  → Network-only (live data endpoints)
// ============================================================

const SHELL_CACHE = 'dwp-shell-v6040';
const LIB_CACHE   = 'dwp-libs-v5800';
// On-device sentence-prediction runtime (vendor/ai/*, ~30 MB). Kept in its own cache that is NOT
// versioned with the shell, so a shell version bump never forces users to re-download it.
const AI_CACHE   = 'dwp-ai-runtime-v1';

// ── Own-origin pages to pre-cache on install ─────────────────
const OWN_ORIGIN = 'https://mahi902.github.io';
const BASE_PATH  = '/Oryn/';

// Every tool page extracted from toolsDB (including onlineOnly —
// their HTML shell is still useful offline even if features need net).
const PRECACHE_PAGES = [
  // App shell
  'app.html',
  'js/desktop-layout.js?v=5.9.60',
  'manifest.json',

  // Document Editing
  'tools/document-writer.html',
  'tools/viewer.html',
  'tools/markup.html',
  'tools/word-description-finder.html',
  'tools/translator.html',
  'tools/document-signer.html',
  'tools/findandreplacer.html',
  'tools/page-number-adder.html',
  'tools/spreadsheet.html',
  'tools/rm.html',
  'tools/fe.html',
  'tools/chart-maker.html',
  'tools/graphmaker.html',
  'tools/whiteboard.html',
  'tools/mmm.html',
  'tools/table-maker.html',
  'tools/watermarker.html',
  'tools/email-writer.html',
  'tools/spell-checker.html',
  'tools/file-extractor.html',
  'tools/qr-code-maker.html',
  'tools/id-card-maker.html',
  'tools/file-zipper.html',
  'tools/converters.html',
  'tools/mtools.html2pdf.html',
  'tools/mtools.jpg2pdf.html',
  'tools/mtools.md2pdf.html',
  'tools/mtools.old2new.html',
  'tools/mtools.pdf2jpg.html',
  'tools/mtools.scd2jpg.html',
  'tools/mtools.scd2pdf.html',
  'tools/mtools.url2pdf.html',
  'tools/pdfcompressor.html',
  'tools/context-field.html',
  'tools/metadatainspector.html',
  'tools/gift-card-maker.html',
  'tools/docudrop.html',
  'tools/text-extractor.html',
  'tools/keyboard-click-test.html',

  // Code Editing
  'tools/frontend-ide.html',
  'tools/code-playground.html',
  'tools/html.html',
  'tools/mdeditor.html',
  'tools/button-designer.html',
  'tools/html-splitter.html',
  'tools/goto-code.html',
  'tools/code-snipper.html',

  // Image Editing
  'tools/image-editor.html',
  'tools/atbedt.html',
  'tools/draw.html',

  // Collaboration
  'apps/collab-document-editor.html',
  'pages/connect1.html',
  'pages/connect.html',

  // Other key pages
  'sceditor.html',
  'tools/dynote.html',
  'tools/scanner.html',
  'pages/welcome.html',
  'pages/aboutapp.html',
  'pages/instapp.html',
].map(p => BASE_PATH + p);

// ── Offline assets for the editor (sceditor.html) + its tools ─
// Self-hosted libraries, fonts, data files, sub-pages and the ColorLabs
// iframe tools. Everything here is pre-cached on install so every
// editor feature that does not need a server works with no connection.
// Paths are URL-encoded exactly as the browser requests them.
const OFFLINE_ASSETS = [
  'misc/copy.html',
  'misc/defw.html',
  'misc/enlimg.html',
  'misc/red.html',
  'misc/temp.html',
  'data/json/customlinks.json',
  'data/json/textstyles.json',
  'data/text/textfonts.txt',
  'data/json/ffonts.json',
  'data/json/pmarg.json',
  'data/json/ctab.json',
  'data/json/uib.json',
  'data/json/loaders.json',
  'data/text/aed.txt',
  'data/text/spterm.txt',
  'data/text/sceditortips.txt',
  'data/text/newyearwish.txt',
  'data/text/bsa.txt',
  'img/1024appicon.png',
  'img/Icon.png',
  'img/verifiedonlybottomright.png',
  'vendor/fonts/MaterialSymbolsOutlined%5BFILL%2CGRAD%2Copsz%2Cwght%5D.woff2',
  'tools/colorlabs/actionconfirmation1.html',
  'tools/colorlabs/asset/000.txt',
  'tools/colorlabs/asset/001.png',
  'tools/colorlabs/asset/002.png',
  'tools/colorlabs/chartmaker1.html',
  'tools/colorlabs/colorchooser1.html',
  'tools/colorlabs/draw1.html',
  'vendor/bootstrap-icons/font/bootstrap-icons.min.css',
  'vendor/bootstrap-icons/font/fonts/bootstrap-icons.woff',
  'vendor/bootstrap-icons/font/fonts/bootstrap-icons.woff2',
  'vendor/chart.umd.min.js',
  'vendor/fabric.min.js',
  'vendor/fonts/MaterialSymbolsRounded.woff2',
  'vendor/fonts/files/barlow-latin-400-normal.woff2',
  'vendor/fonts/files/barlow-latin-700-normal.woff2',
  'vendor/fonts/files/caveat-latin-400-normal.woff2',
  'vendor/fonts/files/caveat-latin-700-normal.woff2',
  'vendor/fonts/files/cormorant-garamond-latin-400-normal.woff2',
  'vendor/fonts/files/cormorant-garamond-latin-700-normal.woff2',
  'vendor/fonts/files/crimson-text-latin-400-normal.woff2',
  'vendor/fonts/files/crimson-text-latin-700-normal.woff2',
  'vendor/fonts/files/dancing-script-latin-400-normal.woff2',
  'vendor/fonts/files/dancing-script-latin-700-normal.woff2',
  'vendor/fonts/files/dm-mono-latin-400-normal.woff2',
  'vendor/fonts/files/dm-mono-latin-500-normal.woff2',
  'vendor/fonts/files/dm-sans-latin-300-italic.woff2',
  'vendor/fonts/files/dm-sans-latin-300-normal.woff2',
  'vendor/fonts/files/dm-sans-latin-400-normal.woff2',
  'vendor/fonts/files/dm-sans-latin-500-normal.woff2',
  'vendor/fonts/files/dm-sans-latin-600-normal.woff2',
  'vendor/fonts/files/dm-sans-latin-700-normal.woff2',
  'vendor/fonts/files/eb-garamond-latin-400-normal.woff2',
  'vendor/fonts/files/eb-garamond-latin-700-normal.woff2',
  'vendor/fonts/files/exo-2-latin-400-normal.woff2',
  'vendor/fonts/files/exo-2-latin-700-normal.woff2',
  'vendor/fonts/files/figtree-latin-400-normal.woff2',
  'vendor/fonts/files/figtree-latin-700-normal.woff2',
  'vendor/fonts/files/fira-code-latin-400-normal.woff2',
  'vendor/fonts/files/fira-code-latin-700-normal.woff2',
  'vendor/fonts/files/great-vibes-latin-400-normal.woff2',
  'vendor/fonts/files/hind-siliguri-bengali-400-normal.woff2',
  'vendor/fonts/files/hind-siliguri-bengali-700-normal.woff2',
  'vendor/fonts/files/hind-siliguri-latin-400-normal.woff2',
  'vendor/fonts/files/hind-siliguri-latin-700-normal.woff2',
  'vendor/fonts/files/ibm-plex-mono-latin-400-normal.woff2',
  'vendor/fonts/files/ibm-plex-mono-latin-700-normal.woff2',
  'vendor/fonts/files/jetbrains-mono-latin-400-normal.woff2',
  'vendor/fonts/files/jetbrains-mono-latin-700-normal.woff2',
  'vendor/fonts/files/josefin-sans-latin-400-normal.woff2',
  'vendor/fonts/files/josefin-sans-latin-700-normal.woff2',
  'vendor/fonts/files/karla-latin-400-normal.woff2',
  'vendor/fonts/files/karla-latin-700-normal.woff2',
  'vendor/fonts/files/lato-latin-400-normal.woff2',
  'vendor/fonts/files/lato-latin-700-normal.woff2',
  'vendor/fonts/files/lexend-latin-400-normal.woff2',
  'vendor/fonts/files/lexend-latin-700-normal.woff2',
  'vendor/fonts/files/libre-baskerville-latin-400-normal.woff2',
  'vendor/fonts/files/libre-baskerville-latin-700-normal.woff2',
  'vendor/fonts/files/lora-latin-400-normal.woff2',
  'vendor/fonts/files/lora-latin-700-normal.woff2',
  'vendor/fonts/files/manrope-latin-400-normal.woff2',
  'vendor/fonts/files/manrope-latin-700-normal.woff2',
  'vendor/fonts/files/merriweather-latin-400-normal.woff2',
  'vendor/fonts/files/merriweather-latin-700-normal.woff2',
  'vendor/fonts/files/montserrat-latin-400-normal.woff2',
  'vendor/fonts/files/montserrat-latin-700-normal.woff2',
  'vendor/fonts/files/noto-sans-bengali-bengali-400-normal.woff2',
  'vendor/fonts/files/noto-sans-bengali-bengali-700-normal.woff2',
  'vendor/fonts/files/noto-sans-bengali-latin-400-normal.woff2',
  'vendor/fonts/files/noto-sans-bengali-latin-700-normal.woff2',
  'vendor/fonts/files/noto-sans-latin-400-normal.woff2',
  'vendor/fonts/files/noto-sans-latin-700-normal.woff2',
  'vendor/fonts/files/noto-serif-bengali-bengali-400-normal.woff2',
  'vendor/fonts/files/noto-serif-bengali-bengali-700-normal.woff2',
  'vendor/fonts/files/noto-serif-bengali-latin-400-normal.woff2',
  'vendor/fonts/files/noto-serif-bengali-latin-700-normal.woff2',
  'vendor/fonts/files/noto-serif-latin-400-normal.woff2',
  'vendor/fonts/files/noto-serif-latin-700-normal.woff2',
  'vendor/fonts/files/nunito-latin-400-normal.woff2',
  'vendor/fonts/files/nunito-latin-700-normal.woff2',
  'vendor/fonts/files/open-sans-latin-400-normal.woff2',
  'vendor/fonts/files/open-sans-latin-700-normal.woff2',
  'vendor/fonts/files/oswald-latin-400-normal.woff2',
  'vendor/fonts/files/oswald-latin-700-normal.woff2',
  'vendor/fonts/files/outfit-latin-400-normal.woff2',
  'vendor/fonts/files/outfit-latin-700-normal.woff2',
  'vendor/fonts/files/pacifico-latin-400-normal.woff2',
  'vendor/fonts/files/playfair-display-latin-400-normal.woff2',
  'vendor/fonts/files/playfair-display-latin-700-normal.woff2',
  'vendor/fonts/files/plus-jakarta-sans-latin-400-normal.woff2',
  'vendor/fonts/files/plus-jakarta-sans-latin-700-normal.woff2',
  'vendor/fonts/files/poppins-latin-400-normal.woff2',
  'vendor/fonts/files/poppins-latin-700-normal.woff2',
  'vendor/fonts/files/pt-serif-latin-400-normal.woff2',
  'vendor/fonts/files/pt-serif-latin-700-normal.woff2',
  'vendor/fonts/files/quicksand-latin-400-normal.woff2',
  'vendor/fonts/files/quicksand-latin-500-normal.woff2',
  'vendor/fonts/files/quicksand-latin-600-normal.woff2',
  'vendor/fonts/files/quicksand-latin-700-normal.woff2',
  'vendor/fonts/files/raleway-latin-400-normal.woff2',
  'vendor/fonts/files/raleway-latin-700-normal.woff2',
  'vendor/fonts/files/roboto-latin-400-normal.woff2',
  'vendor/fonts/files/roboto-latin-700-normal.woff2',
  'vendor/fonts/files/roboto-mono-latin-400-normal.woff2',
  'vendor/fonts/files/roboto-mono-latin-700-normal.woff2',
  'vendor/fonts/files/rubik-latin-400-normal.woff2',
  'vendor/fonts/files/rubik-latin-700-normal.woff2',
  'vendor/fonts/files/sacramento-latin-400-normal.woff2',
  'vendor/fonts/files/satisfy-latin-400-normal.woff2',
  'vendor/fonts/files/sora-latin-400-normal.woff2',
  'vendor/fonts/files/sora-latin-700-normal.woff2',
  'vendor/fonts/files/source-code-pro-latin-400-normal.woff2',
  'vendor/fonts/files/source-code-pro-latin-700-normal.woff2',
  'vendor/fonts/files/source-serif-4-latin-400-normal.woff2',
  'vendor/fonts/files/source-serif-4-latin-700-normal.woff2',
  'vendor/fonts/files/spectral-latin-400-normal.woff2',
  'vendor/fonts/files/spectral-latin-700-normal.woff2',
  'vendor/fonts/files/titillium-web-latin-400-normal.woff2',
  'vendor/fonts/files/titillium-web-latin-700-normal.woff2',
  'vendor/fonts/files/ubuntu-latin-400-normal.woff2',
  'vendor/fonts/files/ubuntu-latin-700-normal.woff2',
  'vendor/fonts/fonts.css',
  'vendor/fonts/material.css',
  'vendor/franc-min.min.js',
  'vendor/harper.js',
  'vendor/html2canvas.min.js',
  'vendor/jspdf.umd.min.js',
  'vendor/katex/auto-render.min.js',
  'vendor/katex/fonts/KaTeX_AMS-Regular.woff2',
  'vendor/katex/fonts/KaTeX_Caligraphic-Bold.woff2',
  'vendor/katex/fonts/KaTeX_Caligraphic-Regular.woff2',
  'vendor/katex/fonts/KaTeX_Fraktur-Bold.woff2',
  'vendor/katex/fonts/KaTeX_Fraktur-Regular.woff2',
  'vendor/katex/fonts/KaTeX_Main-Bold.woff2',
  'vendor/katex/fonts/KaTeX_Main-BoldItalic.woff2',
  'vendor/katex/fonts/KaTeX_Main-Italic.woff2',
  'vendor/katex/fonts/KaTeX_Main-Regular.woff2',
  'vendor/katex/fonts/KaTeX_Math-BoldItalic.woff2',
  'vendor/katex/fonts/KaTeX_Math-Italic.woff2',
  'vendor/katex/fonts/KaTeX_SansSerif-Bold.woff2',
  'vendor/katex/fonts/KaTeX_SansSerif-Italic.woff2',
  'vendor/katex/fonts/KaTeX_SansSerif-Regular.woff2',
  'vendor/katex/fonts/KaTeX_Script-Regular.woff2',
  'vendor/katex/fonts/KaTeX_Size1-Regular.woff2',
  'vendor/katex/fonts/KaTeX_Size2-Regular.woff2',
  'vendor/katex/fonts/KaTeX_Size3-Regular.woff2',
  'vendor/katex/fonts/KaTeX_Size4-Regular.woff2',
  'vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2',
  'vendor/katex/katex.min.css',
  'vendor/katex/katex.min.js',
  'vendor/marked.min.js',
  'vendor/pdf-lib.min.js',
  'vendor/peerjs.min.js',
  'vendor/qrcode.js',
  'vendor/yjs.mjs',
  'docs/whatsnew.md',
  'docs/mit.md',
  'docs/tos.md',
  'docs/privacypolicy.md',
  'docs/tpn.md',
  'vendor/conv/crypto-js-4.2.0.js',
  'vendor/conv/jszip-3.10.1.min.js',
  'vendor/conv/marked-13.0.2.min.js',
  'vendor/conv/marked-4.3.0.min.js',
  'vendor/conv/papaparse-5.4.1.min.js',
  'vendor/conv/pdf-3.11.174.min.js',
  'vendor/conv/pdf.worker-3.11.174.min.js',
  'vendor/dynote/tailwind.css',
  'vendor/fonts/extra.css',
  'vendor/fonts/files/inter-latin-400-normal.woff2',
  'vendor/fonts/files/inter-latin-500-normal.woff2',
  'vendor/fonts/files/inter-latin-600-normal.woff2',
  'vendor/fonts/files/inter-latin-700-normal.woff2',
  'vendor/fonts/files/roboto-latin-500-normal.woff2',
  'vendor/fonts/files/open-sans-latin-600-normal.woff2',
  'vendor/fonts/files/montserrat-latin-600-normal.woff2',
  'vendor/fonts/files/poppins-latin-600-normal.woff2',
  'data/text/words.txt',
  // sceditor.html stylesheets (split out of the single file)
  'css/dwi/01-dwi-css.css',
  'css/dwi/02-dwi-mindmap.css',
  'css/dwi/03-dwi-graph.css',
  'css/dwi/04-dwi-qrcode.css',
  'css/dwi/05-dwi-esign.css',
  'css/dwi/06-dwi-extra.css',
  'css/dwi/07-dwi-videocam.css',
  'css/dwi/08-dwi-audiotrack.css',
  'css/dwi/09-dwi-rest.css?v=327',
  'css/base/09-main.css',
  'css/features/10-collab-ui.css',
  'css/features/11-format-icons.css',
  'css/features/12-text-popup-desktop.css',
  'css/features/13-fw-action-style-fix.css',
  'css/features/14-fw-size-final-fix.css',
  'css/features/15-mobile-sheets.css',
  'css/features/16-page-navigator.css',
  'css/features/17-photo-editor.css',
  'css/features/18-hr-nav-menus-table.css',
  'css/features/19-map.css',
  'css/features/20-ask-chat.css',
  'css/features/21-hr-insert-sheet.css',
  'css/features/22-collab-permissions.css',
  'css/features/23-manage-import-screens.css',
  'css/features/24-json-api-screen.css',
  'css/features/25-editor-widgets.css',
  'css/features/26-editor-widgets-menu.css',
  'css/features/27-admin.css',
  'css/features/28-theme-panel-motion.css',
  'css/features/29-unified-modals.css',
  'css/features/30-split-modal.css',
  'css/features/31-textbox-overlay.css',
  'css/features/32-sc-um-style.css',
  'css/features/33-scf-style.css',
  'css/features/34-scf-table-style.css',
  'css/features/35-scf-link-style.css',
  'css/features/36-scf-latex-style.css',
  'css/features/37-scf-iconshape-style.css',
  'css/features/38-scf-banner-style.css',
  'css/features/39-scf-banner-flow-style.css',
  'css/features/40-scf-field-style.css',
  'css/features/41-overlap-hitbox.css',
  'css/features/42-storage-tray.css',
  'css/features/43-storage-tray-2.css',
  'css/features/44-hr-nav-menus-text.css',
  'css/features/45-sc-dictate-style.css',
  'css/features/46-sc-magic-style.css',
  'css/features/47-sc-painter-style.css',
  'css/features/48-echo-words.css',
  'css/features/49-rhythm-bars.css',
  'css/features/50-toolbar-dwi-icons.css?v=327',
  'css/features/51-aud-card-style.css',
  'css/features/52-sc-md-style.css',
  'css/features/53-sc-ev-style.css',
  // sceditor.html scripts (split out of the single file)
  'js/boot/01-dwi-icon-runtime.js?v=327',
  'js/boot/02-early-theme.js',
  'js/core/00-addon-runtime.js',
  'js/core/01-state-spellcheck-prediction.js',
  'js/core/02-recents-collab-landing.js',
  'js/core/03-pagination-insert-menu.js',
  'js/core/04-form-fields.js',
  'js/core/05-snippets-formatting.js',
  'js/core/06-list-styles-context-menu.js',
  'js/core/07-image-modal.js',
  'js/core/08-table-modal.js',
  'js/core/09-certificates-pages.js',
  'js/core/10-pdf-export-acroform.js',
  'js/core/11-scd-compress-encrypt.js',
  'js/core/12-lazy-pages-multiselect.js',
  'js/core/13-table-designs-export.js',
  'js/core/14-load-data-init-utils.js?v=403',
  'js/data/oryn-icons.json',
  'js/features/02-context-menu-paste.js',
  'js/features/03-grammar-harper.js',
  'js/features/04-latex.js',
  'js/features/05-harper-engine.js',
  'js/features/06-grammar-autocheck.js',
  'js/features/07-header-footer-assistive.js',
  'js/features/08-quality-report.js',
  'js/features/09-slides-inktrace-views.js',
  'js/features/10-converter-ui.js',
  'js/features/11-collab-sccollab.js',
  'js/features/12-collab-permissions.js',
  'js/features/13-margin-barrier.js',
  'js/features/14-document-ids-hashes.js',
  'js/features/15-json-api.js',
  'js/features/16-companion-api.js',
  'js/features/17-format-icons.js',
  'js/features/18-mobile-sheets.js',
  'js/features/19-page-navigator.js',
  'js/features/20-editor-widgets.js',
  'js/features/21-admin-google-login.js',
  'js/features/22-accent-and-toggles.js?v=403',
  'js/features/58-modal-styles.js?v=403',
  'oryn-chooser/oryn-chooser.js?v=402',
  'js/features/59-loaders.js?v=403',
  'js/features/60-newyear.js?v=403',
  'js/features/23-textbox-overlay.js',
  'js/features/24-insert-modal-shell.js',
  'js/features/25-overlap-hitbox.js',
  'js/features/26-storage-tray.js',
  'js/features/27-modular-sidebar.js',
  'js/features/28-hr-helpers.js',
  'js/features/29-insert-hold-nav.js',
  'js/features/30-dictation.js',
  'js/features/31-magic-typing.js',
  'js/features/32-format-painter.js',
  'js/features/33-sw-register.js',
  'js/features/34-map.js',
  'js/features/35-image-dblclick.js',
  'js/features/36-add-page-button.js',
  'js/features/37-universal-history.js',
  'js/features/38-photo-editor.js',
  'js/features/39-page-source.js',
  'js/features/40-echo-words.js',
  'js/features/41-rhythm-bars.js',
  'js/features/42-extended-analysis-toggle.js',
  'js/features/43-find-replace-regex.js',
  'js/features/44-table-actions.js',
  'js/features/45-case-cycle.js',
  'js/features/46-transcription-tts.js',
  'js/features/47-image-caption.js',
  'js/features/48-image-coordinates.js',
  'js/features/49-warp-to-last-edit.js',
  'js/features/50-insert-video.js',
  'js/features/51-insert-audio.js',
  'js/features/52-markdown-renderer.js',
  'js/features/53-elegant-variation.js',
  'js/features/54-watermark-presets.js',
  'js/features/55-remake.js',
  'js/features/56-toc.js',
  'js/features/57-command-palette.js?v=327'
].map(p => BASE_PATH + p);

// Files that never change without a cache-version bump: serve straight
// from cache and never re-download in the background (harper.js ~5.6 MB,
// words.txt ~4.8 MB, fonts, vendor libs).
const IMMUTABLE_RE = /\/(vendor|tools\/colorlabs\/asset)\/|\/data\/text\/words\.txt$|MaterialSymbols.*\.woff2$|\.woff2?$/;

// ── Live-data URLs — always fetch from network, never cache ──
const NEVER_CACHE_PATTERNS = [
  /\/current\.txt/,
  /\/su\.json/,
  /\/temp\.json/,          // template list (changes often)
  /accounts\.google\.com/, // Google auth
  /\/gsi\/client/,
];

// Release notes: network first so "What's New" is current; cached copy is the offline fallback.
const NETWORK_FIRST_RE = /\/(whatsnew\.md|data\/text\/spterm\.txt)(\?|$)/;   // fresh when online, cached copy offline

// ── CDN / third-party host patterns → LIB_CACHE ──────────────
const LIB_HOST_PATTERNS = [
  /cdnjs\.cloudflare\.com/,
  /unpkg\.com/,
  /cdn\.jsdelivr\.net/,
  /fonts\.googleapis\.com/,
  /fonts\.gstatic\.com/,
  /cdn\.tailwindcss\.com/,
  /buttons\.github\.io/,
  /mozilla\.github\.io/,    // pdf.js
];

// ─────────────────────────────────────────────────────────────
//  INSTALL — pre-cache the app shell + all tool pages
// ─────────────────────────────────────────────────────────────
const PRECACHE_SIZES = {"app.html":652644,"manifest.json":3510,"js/desktop-layout.js?v=5.9.60":80795,"tools/document-writer.html":195154,"tools/viewer.html":36199,"tools/markup.html":59490,"tools/word-description-finder.html":28458,"tools/translator.html":28906,"tools/document-signer.html":60961,"tools/findandreplacer.html":30715,"tools/page-number-adder.html":44936,"tools/spreadsheet.html":72617,"tools/rm.html":43603,"tools/fe.html":35435,"tools/chart-maker.html":43360,"tools/graphmaker.html":47752,"tools/whiteboard.html":50038,"tools/mmm.html":68446,"tools/table-maker.html":41653,"tools/watermarker.html":64394,"tools/email-writer.html":95394,"tools/spell-checker.html":46085,"tools/file-extractor.html":75569,"tools/qr-code-maker.html":81254,"tools/id-card-maker.html":55362,"tools/file-zipper.html":25568,"tools/converters.html":33893,"tools/mtools.html2pdf.html":38172,"tools/mtools.jpg2pdf.html":31497,"tools/mtools.md2pdf.html":43179,"tools/mtools.old2new.html":1389,"tools/mtools.pdf2jpg.html":28483,"tools/mtools.scd2jpg.html":1389,"tools/mtools.scd2pdf.html":1389,"tools/mtools.url2pdf.html":42753,"tools/pdfcompressor.html":47261,"tools/context-field.html":32527,"tools/metadatainspector.html":68713,"tools/gift-card-maker.html":89092,"tools/docudrop.html":87086,"tools/text-extractor.html":86626,"tools/keyboard-click-test.html":29785,"tools/frontend-ide.html":65212,"tools/code-playground.html":36484,"tools/html.html":41311,"tools/mdeditor.html":55980,"tools/button-designer.html":84204,"tools/html-splitter.html":31755,"tools/goto-code.html":26518,"tools/code-snipper.html":26281,"tools/image-editor.html":79728,"tools/atbedt.html":43731,"tools/draw.html":93474,"apps/collab-document-editor.html":1301,"pages/connect1.html":58424,"pages/connect.html":53280,"sceditor.html":430096,"tools/dynote.html":102665,"tools/scanner.html":49464,"pages/welcome.html":42506,"pages/aboutapp.html":17540,"pages/instapp.html":19815,"misc/copy.html":4546,"misc/defw.html":13990,"misc/enlimg.html":1635,"misc/red.html":4852,"misc/temp.html":42196,"data/json/customlinks.json":167945,"data/json/textstyles.json":5072,"data/text/textfonts.txt":3819,"data/json/ffonts.json":9311,"data/json/pmarg.json":38290,"data/json/ctab.json":10525,"data/json/uib.json":30668,"data/text/aed.txt":187510,"data/text/sceditortips.txt":44003,"data/text/bsa.txt":111359,"img/1024appicon.png":367406,"img/Icon.png":803369,"img/verifiedonlybottomright.png":1392928,"vendor/fonts/MaterialSymbolsOutlined%5BFILL%2CGRAD%2Copsz%2Cwght%5D.woff2":3752276,"tools/colorlabs/actionconfirmation1.html":14623,"tools/colorlabs/asset/000.txt":602,"tools/colorlabs/asset/001.png":1084508,"tools/colorlabs/asset/002.png":2140097,"tools/colorlabs/chartmaker1.html":28717,"tools/colorlabs/colorchooser1.html":28875,"tools/colorlabs/draw1.html":25610,"vendor/bootstrap-icons/font/bootstrap-icons.min.css":85875,"vendor/bootstrap-icons/font/fonts/bootstrap-icons.woff":176032,"vendor/bootstrap-icons/font/fonts/bootstrap-icons.woff2":130396,"vendor/chart.umd.min.js":205363,"vendor/fabric.min.js":311096,"vendor/fonts/MaterialSymbolsRounded.woff2":5397756,"vendor/fonts/files/barlow-latin-400-normal.woff2":22196,"vendor/fonts/files/barlow-latin-700-normal.woff2":22788,"vendor/fonts/files/caveat-latin-400-normal.woff2":48836,"vendor/fonts/files/caveat-latin-700-normal.woff2":51020,"vendor/fonts/files/cormorant-garamond-latin-400-normal.woff2":22876,"vendor/fonts/files/cormorant-garamond-latin-700-normal.woff2":22340,"vendor/fonts/files/crimson-text-latin-400-normal.woff2":25184,"vendor/fonts/files/crimson-text-latin-700-normal.woff2":25540,"vendor/fonts/files/dancing-script-latin-400-normal.woff2":23816,"vendor/fonts/files/dancing-script-latin-700-normal.woff2":25444,"vendor/fonts/files/dm-mono-latin-400-normal.woff2":14820,"vendor/fonts/files/dm-mono-latin-500-normal.woff2":14988,"vendor/fonts/files/dm-sans-latin-300-italic.woff2":14800,"vendor/fonts/files/dm-sans-latin-300-normal.woff2":13708,"vendor/fonts/files/dm-sans-latin-400-normal.woff2":14200,"vendor/fonts/files/dm-sans-latin-500-normal.woff2":14304,"vendor/fonts/files/dm-sans-latin-600-normal.woff2":14144,"vendor/fonts/files/dm-sans-latin-700-normal.woff2":14348,"vendor/fonts/files/eb-garamond-latin-400-normal.woff2":23820,"vendor/fonts/files/eb-garamond-latin-700-normal.woff2":25292,"vendor/fonts/files/exo-2-latin-400-normal.woff2":16720,"vendor/fonts/files/exo-2-latin-700-normal.woff2":17220,"vendor/fonts/files/figtree-latin-400-normal.woff2":11384,"vendor/fonts/files/figtree-latin-700-normal.woff2":11376,"vendor/fonts/files/fira-code-latin-400-normal.woff2":23312,"vendor/fonts/files/fira-code-latin-700-normal.woff2":23040,"vendor/fonts/files/great-vibes-latin-400-normal.woff2":42800,"vendor/fonts/files/hind-siliguri-bengali-400-normal.woff2":71076,"vendor/fonts/files/hind-siliguri-bengali-700-normal.woff2":72956,"vendor/fonts/files/hind-siliguri-latin-400-normal.woff2":14472,"vendor/fonts/files/hind-siliguri-latin-700-normal.woff2":14480,"vendor/fonts/files/ibm-plex-mono-latin-400-normal.woff2":14708,"vendor/fonts/files/ibm-plex-mono-latin-700-normal.woff2":14908,"vendor/fonts/files/jetbrains-mono-latin-400-normal.woff2":21168,"vendor/fonts/files/jetbrains-mono-latin-700-normal.woff2":21908,"vendor/fonts/files/josefin-sans-latin-400-normal.woff2":12372,"vendor/fonts/files/josefin-sans-latin-700-normal.woff2":12072,"vendor/fonts/files/karla-latin-400-normal.woff2":13140,"vendor/fonts/files/karla-latin-700-normal.woff2":13304,"vendor/fonts/files/lato-latin-400-normal.woff2":23580,"vendor/fonts/files/lato-latin-700-normal.woff2":23040,"vendor/fonts/files/lexend-latin-400-normal.woff2":14476,"vendor/fonts/files/lexend-latin-700-normal.woff2":14808,"vendor/fonts/files/libre-baskerville-latin-400-normal.woff2":20108,"vendor/fonts/files/libre-baskerville-latin-700-normal.woff2":20436,"vendor/fonts/files/lora-latin-400-normal.woff2":21148,"vendor/fonts/files/lora-latin-700-normal.woff2":21044,"vendor/fonts/files/manrope-latin-400-normal.woff2":14108,"vendor/fonts/files/manrope-latin-700-normal.woff2":14212,"vendor/fonts/files/merriweather-latin-400-normal.woff2":49168,"vendor/fonts/files/merriweather-latin-700-normal.woff2":48660,"vendor/fonts/files/montserrat-latin-400-normal.woff2":18780,"vendor/fonts/files/montserrat-latin-700-normal.woff2":18824,"vendor/fonts/files/noto-sans-bengali-bengali-400-normal.woff2":44352,"vendor/fonts/files/noto-sans-bengali-bengali-700-normal.woff2":47788,"vendor/fonts/files/noto-sans-bengali-latin-400-normal.woff2":10352,"vendor/fonts/files/noto-sans-bengali-latin-700-normal.woff2":10408,"vendor/fonts/files/noto-sans-latin-400-normal.woff2":13120,"vendor/fonts/files/noto-sans-latin-700-normal.woff2":13464,"vendor/fonts/files/noto-serif-bengali-bengali-400-normal.woff2":58720,"vendor/fonts/files/noto-serif-bengali-bengali-700-normal.woff2":71628,"vendor/fonts/files/noto-serif-bengali-latin-400-normal.woff2":11096,"vendor/fonts/files/noto-serif-bengali-latin-700-normal.woff2":11804,"vendor/fonts/files/noto-serif-latin-400-normal.woff2":14400,"vendor/fonts/files/noto-serif-latin-700-normal.woff2":15232,"vendor/fonts/files/nunito-latin-400-normal.woff2":16316,"vendor/fonts/files/nunito-latin-700-normal.woff2":16228,"vendor/fonts/files/open-sans-latin-400-normal.woff2":18640,"vendor/fonts/files/open-sans-latin-700-normal.woff2":18204,"vendor/fonts/files/oswald-latin-400-normal.woff2":12248,"vendor/fonts/files/oswald-latin-700-normal.woff2":12672,"vendor/fonts/files/outfit-latin-400-normal.woff2":14032,"vendor/fonts/files/outfit-latin-700-normal.woff2":14060,"vendor/fonts/files/pacifico-latin-400-normal.woff2":32280,"vendor/fonts/files/playfair-display-latin-400-normal.woff2":21856,"vendor/fonts/files/playfair-display-latin-700-normal.woff2":23224,"vendor/fonts/files/plus-jakarta-sans-latin-400-normal.woff2":11816,"vendor/fonts/files/plus-jakarta-sans-latin-700-normal.woff2":12244,"vendor/fonts/files/poppins-latin-400-normal.woff2":7884,"vendor/fonts/files/poppins-latin-700-normal.woff2":7816,"vendor/fonts/files/pt-serif-latin-400-normal.woff2":33116,"vendor/fonts/files/pt-serif-latin-700-normal.woff2":29588,"vendor/fonts/files/quicksand-latin-400-normal.woff2":15776,"vendor/fonts/files/quicksand-latin-500-normal.woff2":15788,"vendor/fonts/files/quicksand-latin-600-normal.woff2":15864,"vendor/fonts/files/quicksand-latin-700-normal.woff2":15124,"vendor/fonts/files/raleway-latin-400-normal.woff2":22408,"vendor/fonts/files/raleway-latin-700-normal.woff2":22696,"vendor/fonts/files/roboto-latin-400-normal.woff2":21884,"vendor/fonts/files/roboto-latin-700-normal.woff2":22240,"vendor/fonts/files/roboto-mono-latin-400-normal.woff2":12680,"vendor/fonts/files/roboto-mono-latin-700-normal.woff2":12696,"vendor/fonts/files/rubik-latin-400-normal.woff2":18936,"vendor/fonts/files/rubik-latin-700-normal.woff2":19112,"vendor/fonts/files/sacramento-latin-400-normal.woff2":23708,"vendor/fonts/files/satisfy-latin-400-normal.woff2":22724,"vendor/fonts/files/sora-latin-400-normal.woff2":14724,"vendor/fonts/files/sora-latin-700-normal.woff2":15128,"vendor/fonts/files/source-code-pro-latin-400-normal.woff2":11656,"vendor/fonts/files/source-code-pro-latin-700-normal.woff2":11540,"vendor/fonts/files/source-serif-4-latin-400-normal.woff2":20088,"vendor/fonts/files/source-serif-4-latin-700-normal.woff2":21716,"vendor/fonts/files/spectral-latin-400-normal.woff2":21696,"vendor/fonts/files/spectral-latin-700-normal.woff2":23036,"vendor/fonts/files/titillium-web-latin-400-normal.woff2":12344,"vendor/fonts/files/titillium-web-latin-700-normal.woff2":11732,"vendor/fonts/files/ubuntu-latin-400-normal.woff2":34924,"vendor/fonts/files/ubuntu-latin-700-normal.woff2":29844,"vendor/fonts/fonts.css":37572,"vendor/fonts/material.css":1300,"vendor/franc-min.min.js":174835,"vendor/harper.js":5664932,"vendor/html2canvas.min.js":198689,"vendor/jspdf.umd.min.js":364463,"vendor/katex/auto-render.min.js":3481,"vendor/katex/fonts/KaTeX_AMS-Regular.woff2":28076,"vendor/katex/fonts/KaTeX_Caligraphic-Bold.woff2":6912,"vendor/katex/fonts/KaTeX_Caligraphic-Regular.woff2":6908,"vendor/katex/fonts/KaTeX_Fraktur-Bold.woff2":11348,"vendor/katex/fonts/KaTeX_Fraktur-Regular.woff2":11316,"vendor/katex/fonts/KaTeX_Main-Bold.woff2":25324,"vendor/katex/fonts/KaTeX_Main-BoldItalic.woff2":16780,"vendor/katex/fonts/KaTeX_Main-Italic.woff2":16988,"vendor/katex/fonts/KaTeX_Main-Regular.woff2":26272,"vendor/katex/fonts/KaTeX_Math-BoldItalic.woff2":16400,"vendor/katex/fonts/KaTeX_Math-Italic.woff2":16440,"vendor/katex/fonts/KaTeX_SansSerif-Bold.woff2":12216,"vendor/katex/fonts/KaTeX_SansSerif-Italic.woff2":12028,"vendor/katex/fonts/KaTeX_SansSerif-Regular.woff2":10344,"vendor/katex/fonts/KaTeX_Script-Regular.woff2":9644,"vendor/katex/fonts/KaTeX_Size1-Regular.woff2":5468,"vendor/katex/fonts/KaTeX_Size2-Regular.woff2":5208,"vendor/katex/fonts/KaTeX_Size3-Regular.woff2":3624,"vendor/katex/fonts/KaTeX_Size4-Regular.woff2":4928,"vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2":13568,"vendor/katex/katex.min.css":23197,"vendor/katex/katex.min.js":275309,"vendor/marked.min.js":36054,"vendor/pdf-lib.min.js":525099,"vendor/peerjs.min.js":92865,"vendor/qrcode.js":56694,"vendor/yjs.mjs":92384,"docs/whatsnew.md":6961,"docs/mit.md":1202,"docs/tos.md":5413,"docs/privacypolicy.md":8725,"docs/tpn.md":52239,"vendor/conv/crypto-js-4.2.0.js":219092,"vendor/conv/jszip-3.10.1.min.js":97630,"vendor/conv/marked-13.0.2.min.js":38704,"vendor/conv/marked-4.3.0.min.js":49718,"vendor/conv/papaparse-5.4.1.min.js":19469,"vendor/conv/pdf-3.11.174.min.js":320004,"vendor/conv/pdf.worker-3.11.174.min.js":1087212,"vendor/dynote/tailwind.css":13627,"vendor/fonts/extra.css":2808,"vendor/fonts/files/inter-latin-400-normal.woff2":23664,"vendor/fonts/files/inter-latin-500-normal.woff2":24272,"vendor/fonts/files/inter-latin-600-normal.woff2":24452,"vendor/fonts/files/inter-latin-700-normal.woff2":24356,"vendor/fonts/files/roboto-latin-500-normal.woff2":22200,"vendor/fonts/files/open-sans-latin-600-normal.woff2":18620,"vendor/fonts/files/montserrat-latin-600-normal.woff2":18688,"vendor/fonts/files/poppins-latin-600-normal.woff2":8000,"data/text/words.txt":4862985,"css/dwi/01-dwi-css.css":70563,"css/dwi/02-dwi-mindmap.css":624,"css/dwi/03-dwi-graph.css":569,"css/dwi/04-dwi-qrcode.css":559,"css/dwi/05-dwi-esign.css":629,"css/dwi/06-dwi-extra.css":22531,"css/dwi/07-dwi-videocam.css":330,"css/dwi/08-dwi-audiotrack.css":429,"css/dwi/09-dwi-rest.css":15095,"css/base/09-main.css":325992,"css/features/10-collab-ui.css":30797,"css/features/11-format-icons.css":877,"css/features/12-text-popup-desktop.css":10622,"css/features/13-fw-action-style-fix.css":1091,"css/features/14-fw-size-final-fix.css":1431,"css/features/15-mobile-sheets.css":9434,"css/features/16-page-navigator.css":12050,"css/features/17-photo-editor.css":2738,"css/features/18-hr-nav-menus-table.css":5410,"css/features/19-map.css":2134,"css/features/20-ask-chat.css":2050,"css/features/21-hr-insert-sheet.css":1721,"css/features/22-collab-permissions.css":7289,"css/features/23-manage-import-screens.css":9228,"css/features/24-json-api-screen.css":1136,"css/features/25-editor-widgets.css":14263,"css/features/26-editor-widgets-menu.css":493,"css/features/27-admin.css":2805,"css/features/28-theme-panel-motion.css":15064,"css/features/29-unified-modals.css":4593,"css/features/30-split-modal.css":1580,"css/features/31-textbox-overlay.css":3034,"css/features/32-sc-um-style.css":1899,"css/features/33-scf-style.css":10081,"css/features/34-scf-table-style.css":1296,"css/features/35-scf-link-style.css":888,"css/features/36-scf-latex-style.css":4781,"css/features/37-scf-iconshape-style.css":8455,"css/features/38-scf-banner-style.css":4508,"css/features/39-scf-banner-flow-style.css":568,"css/features/40-scf-field-style.css":4518,"css/features/41-overlap-hitbox.css":1357,"css/features/42-storage-tray.css":17909,"css/features/43-storage-tray-2.css":10477,"css/features/44-hr-nav-menus-text.css":3470,"css/features/45-sc-dictate-style.css":1149,"css/features/46-sc-magic-style.css":2098,"css/features/47-sc-painter-style.css":1225,"css/features/48-echo-words.css":397,"css/features/49-rhythm-bars.css":351,"css/features/50-toolbar-dwi-icons.css":1260,"css/features/51-aud-card-style.css":2080,"css/features/52-sc-md-style.css":877,"css/features/53-sc-ev-style.css":901,"js/core/01-state-spellcheck-prediction.js":55931,"js/core/02-recents-collab-landing.js":84115,"js/core/03-pagination-insert-menu.js":75002,"js/core/04-form-fields.js":59464,"js/core/05-snippets-formatting.js":56401,"js/core/06-list-styles-context-menu.js":58889,"js/core/07-image-modal.js":62538,"js/core/08-table-modal.js":58527,"js/core/09-certificates-pages.js":60064,"js/core/10-pdf-export-acroform.js":72382,"js/core/11-scd-compress-encrypt.js":77827,"js/core/12-lazy-pages-multiselect.js":57128,"js/core/13-table-designs-export.js":86811,"js/core/14-load-data-init-utils.js":67568,"js/features/02-context-menu-paste.js":2305,"js/features/03-grammar-harper.js":7324,"js/features/04-latex.js":16638,"js/features/05-harper-engine.js":546,"js/features/06-grammar-autocheck.js":97,"js/features/07-header-footer-assistive.js":229740,"js/features/08-quality-report.js":80346,"js/features/09-slides-inktrace-views.js":82949,"js/features/10-converter-ui.js":35081,"js/features/11-collab-sccollab.js":104560,"js/features/12-collab-permissions.js":62496,"js/features/13-margin-barrier.js":11390,"js/features/14-document-ids-hashes.js":25107,"js/features/15-json-api.js":4480,"js/features/16-companion-api.js":8182,"js/features/17-format-icons.js":3330,"js/features/18-mobile-sheets.js":11136,"js/features/19-page-navigator.js":23112,"js/features/20-editor-widgets.js":53446,"js/features/21-admin-google-login.js":12428,"js/features/22-accent-and-toggles.js":38797,"js/features/23-textbox-overlay.js":22733,"js/features/24-insert-modal-shell.js":10673,"js/features/25-overlap-hitbox.js":5946,"js/features/26-storage-tray.js":49255,"js/features/27-modular-sidebar.js":13567,"js/features/28-hr-helpers.js":3953,"js/features/29-insert-hold-nav.js":7333,"js/features/30-dictation.js":27154,"js/features/31-magic-typing.js":37324,"js/features/32-format-painter.js":11216,"js/features/33-sw-register.js":158,"js/features/34-map.js":21756,"js/features/35-image-dblclick.js":191,"js/features/36-add-page-button.js":4565,"js/features/37-universal-history.js":17931,"js/features/38-photo-editor.js":40618,"js/features/39-page-source.js":4019,"js/features/40-echo-words.js":4189,"js/features/41-rhythm-bars.js":2475,"js/features/42-extended-analysis-toggle.js":664,"js/features/43-find-replace-regex.js":1900,"js/features/44-table-actions.js":1550,"js/features/45-case-cycle.js":2530,"js/features/46-transcription-tts.js":10737,"js/features/47-image-caption.js":3626,"js/features/48-image-coordinates.js":6583,"js/features/49-warp-to-last-edit.js":1048,"js/features/50-insert-video.js":17497,"js/features/51-insert-audio.js":28855,"js/features/52-markdown-renderer.js":51733,"js/features/60-newyear.js":4098,"data/text/newyearwish.txt":4586,"js/features/53-elegant-variation.js":11235,"js/boot/01-dwi-icon-runtime.js":4178,"js/boot/02-early-theme.js":215};

// ── Pre-cache with progress reporting ─────────────────────────
// Posts PRECACHE_PROGRESS / PRECACHE_DONE to every open window so the
// app can show a download screen. Re-running only fetches what is missing.
async function broadcast(msg) {
  const cs = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
  cs.forEach(c => c.postMessage(msg));
}
const PREFIX_LEN = (OWN_ORIGIN + BASE_PATH).length;
const sizeOf = u => PRECACHE_SIZES[u.slice(PREFIX_LEN)] || 2000;

// Converters are published as mtools.<from>2<to>.html in the tools/ folder, and new ones
// can appear without an app update. Ask GitHub for the live list so they are
// downloaded too; the static list above is the fallback when GitHub is unreachable.
async function discoverConverters() {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);   // never stall the download on a slow GitHub
  try {
    const r = await fetch('https://api.github.com/repos/mahi902/Oryn/contents/tools', { cache: 'no-cache', signal: ctl.signal });
    clearTimeout(timer);
    if (!r.ok) return [];
    const files = await r.json();
    return files.map(f => f.name).filter(n => /^mtools\.[a-z0-9]+2[a-z0-9]+\.html$/i.test(n))
                .map(n => OWN_ORIGIN + BASE_PATH + 'tools/' + n);
  } catch (e) { clearTimeout(timer); return []; }
}

// Pull the CDN files a freshly downloaded page/stylesheet refers to (scripts, stylesheets,
// and the font files inside Google Fonts CSS) so pages that are not self-hosted yet still
// work offline.
const REF_HOST_RE = /^https:\/\/(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com|cdn\.tailwindcss\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;
async function cacheRefsOf(text, baseUrl) {
  const found = new Set();
  const re = /(?:src|href)\s*=\s*["']([^"']+)["']|url\(\s*["']?([^"')]+)["']?\s*\)|@import\s+["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(text))) {
    const raw = m[1] || m[2] || m[3];
    if (!raw || /^(data:|blob:|#)/.test(raw)) continue;
    try { const u = new URL(raw, baseUrl).href; if (REF_HOST_RE.test(u)) found.add(u); } catch (e) {}
  }
  const lib = await caches.open(LIB_CACHE);
  for (const u of found) {
    try {
      if (await lib.match(u)) continue;
      const res = await fetch(u);
      if (!res.ok) continue;
      const clean = new Response(await res.clone().blob(), { status: 200, headers: res.headers });
      await lib.put(u, clean);
      if (/fonts\.googleapis\.com|\.css(\?|$)/.test(u)) await cacheRefsOf(await res.text(), u);
    } catch (e) { /* best effort */ }
  }
}

// Cache an arbitrary list of URLs on request (add-on files, etc.).
async function cacheUrls(urls) {
  const shell = await caches.open(SHELL_CACHE);
  const failed = [];
  for (const u of urls) {
    try {
      const res = await fetch(new Request(u, { cache: 'reload' }));
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const copy = res.clone();
      if (LIB_HOST_PATTERNS.some(re => re.test(u))) await (await caches.open(LIB_CACHE)).put(u, res);
      else await shell.put(u, res);
      const type = copy.headers.get('content-type') || '';
      if (/html|css/.test(type) || /\.(html|css)(\?|$)/.test(u)) await cacheRefsOf(await copy.text(), u);
    } catch (e) { failed.push(u); }
  }
  return failed;
}

async function runPrecache() {
  const cache = await caches.open(SHELL_CACHE);
  const staticUrls = PRECACHE_PAGES.concat(OFFLINE_ASSETS).map(p => OWN_ORIGIN + p);
  const dynamicUrls = (await discoverConverters()).filter(u => !staticUrls.includes(u));
  const urls = staticUrls.concat(dynamicUrls);
  let total = 0, doneBytes = 0, doneFiles = 0;
  const todo = [];
  for (const u of urls) {
    const sz = sizeOf(u); total += sz;
    if (await cache.match(u)) { doneBytes += sz; doneFiles++; } else todo.push(u);
  }
  const failed = [];
  let next = 0;
  const report = file => broadcast({ type: 'PRECACHE_PROGRESS', done: doneBytes, total,
                                     files: doneFiles, fileTotal: urls.length, file });
  await report('');
  async function worker() {
    while (next < todo.length) {
      const u = todo[next++];
      try {
        const res = await fetch(new Request(u, { cache: 'reload' }));
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const copy = dynamicUrls.includes(u) ? res.clone() : null;
        await cache.put(u, res);
        if (copy) await cacheRefsOf(await copy.text(), u);
      } catch (err) {
        failed.push(u);
        console.warn('[SW] Pre-cache miss:', u, err);
      }
      doneBytes += sizeOf(u); doneFiles++;
      await report(decodeURIComponent(u.slice(PREFIX_LEN)).split('/').pop());
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  await broadcast({ type: 'PRECACHE_DONE', ok: failed.length === 0, failed: failed.length,
                    total, fileTotal: urls.length, version: SHELL_CACHE });
}

self.addEventListener('install', event => {
  event.waitUntil(runPrecache().catch(e => console.warn('[SW] precache error', e)).then(() => self.skipWaiting()));
});

// ─────────────────────────────────────────────────────────────
//  ACTIVATE — delete stale caches from old versions
// ─────────────────────────────────────────────────────────────
self.addEventListener('activate', event => {
  const KEEP = [SHELL_CACHE, LIB_CACHE, AI_CACHE];
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => !KEEP.includes(k)).map(k => {
          console.log('[SW] Deleting old cache:', k);
          return caches.delete(k);
        })
      ))
      .then(() => self.clients.claim())
  );
});

// ─────────────────────────────────────────────────────────────
//  FETCH — route each request to the right strategy
// ─────────────────────────────────────────────────────────────
// Old root URL -> current location (kept so old links / bookmarks / apps keep working)
const LEGACY_PATHS = {"ctab.json": "data/json/ctab.json", "customlinks.json": "data/json/customlinks.json", "ffonts.json": "data/json/ffonts.json", "pmarg.json": "data/json/pmarg.json", "textstyles.json": "data/json/textstyles.json", "uib.json": "data/json/uib.json", "aed.txt": "data/text/aed.txt", "bsa.txt": "data/text/bsa.txt", "sceditortips.txt": "data/text/sceditortips.txt", "spterm.txt": "data/text/spterm.txt", "textfonts.txt": "data/text/textfonts.txt", "words.txt": "data/text/words.txt", "mit.md": "docs/mit.md", "privacypolicy.md": "docs/privacypolicy.md", "tos.md": "docs/tos.md", "tpn.md": "docs/tpn.md", "scaguide.md": "docs/scaguide.md", "whatsnew.md": "docs/whatsnew.md", "ColorLabs/actionconfirmation1.html": "tools/colorlabs/actionconfirmation1.html", "ColorLabs/asset/000.txt": "tools/colorlabs/asset/000.txt", "ColorLabs/asset/001.png": "tools/colorlabs/asset/001.png", "ColorLabs/asset/002.png": "tools/colorlabs/asset/002.png", "ColorLabs/chartmaker1.html": "tools/colorlabs/chartmaker1.html", "ColorLabs/colorchooser1.html": "tools/colorlabs/colorchooser1.html", "ColorLabs/draw1.html": "tools/colorlabs/draw1.html", "current.txt": "data/text/current.txt", "su.json": "data/json/su.json", "conv.json": "data/json/conv.json", "aidata.json": "data/json/aidata.json", "dppack.js": "apps/dppack.js", "Vurminal.apk": "apps/Vurminal.apk"};

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = request.url;

  // Only handle GET; let POST/PUT pass through untouched
  if (request.method !== 'GET') return;

  // ── Optional on-device AI model: bypass the SW completely ───
  // ~130 MB of weights are cached by Transformers.js in its own Cache API
  // store ('transformers-cache'); don't double-cache them in SHELL_CACHE.
  if (/^https:\/\/([^/]*\.)?(huggingface\.co|hf\.co)\//i.test(url)) return;

  // ── Sentence-prediction runtime: cache-first, stored in AI_CACHE ──
  if (url.startsWith(OWN_ORIGIN + BASE_PATH + 'vendor/ai/')) {
    event.respondWith(aiRuntime(request));
    return;
  }

  // ── Legacy root URLs (data files moved into data/): serve from the new location ──
  if (url.startsWith(OWN_ORIGIN + BASE_PATH)) {
    const legacyTarget = LEGACY_PATHS[decodeURIComponent(new URL(url).pathname.slice(BASE_PATH.length))];
    if (legacyTarget) {
      event.respondWith(cacheFirst(new Request(OWN_ORIGIN + BASE_PATH + legacyTarget), SHELL_CACHE));
      return;
    }
  }

  // ── Never-cache: live data / auth ──────────────────────────
  if (NEVER_CACHE_PATTERNS.some(re => re.test(url))) {
    event.respondWith(fetch(request));
    return;
  }

  // ── Third-party CDN libs: stale-while-revalidate ───────────
  if (LIB_HOST_PATTERNS.some(re => re.test(url))) {
    event.respondWith(staleWhileRevalidate(request, LIB_CACHE));
    return;
  }

  // ── Release notes: network first, cached copy offline ──────
  if (url.startsWith(OWN_ORIGIN) && NETWORK_FIRST_RE.test(url)) {
    event.respondWith(networkWithCacheFallback(request, SHELL_CACHE));
    return;
  }

  // ── Own origin, immutable assets: cache-first, no bg refresh ─
  if (url.startsWith(OWN_ORIGIN) && IMMUTABLE_RE.test(url)) {
    event.respondWith(cacheOnly(request, SHELL_CACHE));
    return;
  }

  // app.html: network first, so a new version shows at once; cached copy when offline
  if (url.startsWith(OWN_ORIGIN + BASE_PATH + 'app.html')) {
    event.respondWith(fetch(url, { cache: 'no-cache' }).then(async res => {
      if (!res.ok) throw new Error(res.status);
      await (await caches.open(SHELL_CACHE)).put(OWN_ORIGIN + BASE_PATH + 'app.html', res.clone());
      return res;
    }).catch(() => cacheFirst(request, SHELL_CACHE)));
    return;
  }

  // ── Own origin: cache-first (serve from cache, update bg) ──
  if (url.startsWith(OWN_ORIGIN)) {
    event.respondWith(cacheFirst(request, SHELL_CACHE));
    return;
  }

  // ── Everything else: network with cache fallback ───────────
  event.respondWith(networkWithCacheFallback(request, SHELL_CACHE));
});

// ─────────────────────────────────────────────────────────────
//  Strategy helpers
// ─────────────────────────────────────────────────────────────

/** vendor/ai runtime: look in every cache (ignoring ?v=), else fetch once and keep in AI_CACHE */
async function aiRuntime(request) {
  const hit = await caches.match(request, { ignoreSearch: true });
  if (hit) return hit;
  try {
    const res = await fetch(request);
    if (res && res.ok && res.status === 200) {
      const cache = await caches.open(AI_CACHE);
      cache.put(request, res.clone());
    }
    return res;
  } catch (e) {
    return new Response('', { status: 503 });
  }
}

/** Cache-first: serve cached copy instantly; revalidate in background */
async function cacheFirst(request, cacheName) {
  const cache  = await caches.open(cacheName);
  // A ?v= asset must match its version exactly, or a new page can run with an old script.
  // Offline, any cached version is still better than nothing (see the last resort below).
  const versioned = new URL(request.url).searchParams.has('v');
  const cached = await cache.match(request, { ignoreSearch: !versioned });
  if (cached) {
    // Background refresh so next visit gets the latest version
    fetch(request).then(res => {
      if (res && res.ok) cache.put(request, res);
    }).catch(() => {});
    return cached;
  }
  // Not in cache yet — fetch, store, and return
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const older = await cache.match(request, { ignoreSearch: true });
    if (older) return older;
    return new Response('Offline — this page has not been cached yet.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain' },
    });
  }
}

/** Immutable assets: cache first; fetch + store once if missing */
async function cacheOnly(request, cacheName) {
  const cache  = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(request, response.clone());
    return response;
  } catch {
    return new Response('', { status: 503 });
  }
}

/** Stale-while-revalidate: return cache immediately AND update it */
async function staleWhileRevalidate(request, cacheName) {
  const cache  = await caches.open(cacheName);
  const cached = await cache.match(request);

  const fetchPromise = fetch(request).then(res => {
    if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone());
    return res;
  }).catch(() => null);

  return cached || await fetchPromise || new Response('', { status: 503 });
}

/** Network-first with cache fallback (for unknown third-party fetches) */
async function networkWithCacheFallback(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(request, response.clone());
    return response;
  } catch {
    const cached = await cache.match(request);
    return cached || new Response('', { status: 503 });
  }
}

// ─────────────────────────────────────────────────────────────
//  MESSAGE — allow the app to trigger a manual cache refresh
//  Usage: navigator.serviceWorker.controller.postMessage({ type: 'SKIP_WAITING' })
// ─────────────────────────────────────────────────────────────
/* ── Quick update (secret) ───────────────────────────────────────────────
   Adds any missing precache files, then revalidates every cached file with its stored
   ETag / Last-Modified. Unchanged files answer 304 with no body; only files that really
   changed are downloaded and replaced in the cache. Files without validators are
   compared by content hash and only replaced when different. */
async function quickUpdate() {
  try { await runPrecache(); } catch (e) { console.warn('[SW] quick update: precache step failed', e); }
  const cache = await caches.open(SHELL_CACHE);
  const reqs = await cache.keys();
  const total = reqs.length, updated = [], failed = [];
  let next = 0, done = 0;
  const digest = async buf => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf))).map(b => b.toString(16).padStart(2, '0')).join('');
  const send = file => broadcast({ type: 'QUICK_UPDATE_PROGRESS', done, total, file });
  async function worker() {
    while (next < reqs.length) {
      const req = reqs[next++];
      try {
        const old = await cache.match(req);
        const et = old && old.headers.get('etag'), lm = old && old.headers.get('last-modified');
        const headers = {};
        if (et) headers['If-None-Match'] = et; else if (lm) headers['If-Modified-Since'] = lm;
        const res = await fetch(req.url, { headers, cache: 'no-store' });
        if (res.status === 304) { /* unchanged */ }
        else if (res.ok) {
          let changed = true;
          if (!et && !lm && old) {
            const [a, b] = await Promise.all([old.clone().arrayBuffer(), res.clone().arrayBuffer()]);
            changed = (await digest(a)) !== (await digest(b));
          }
          if (changed) { await cache.put(req, res); updated.push(decodeURIComponent(req.url.slice(PREFIX_LEN))); }
        }
      } catch (err) { failed.push(req.url); }
      done++;
      if (done % 8 === 0 || done === total) await send('');
    }
  }
  await send('');
  await Promise.all(Array.from({ length: 6 }, worker));
  await broadcast({ type: 'QUICK_UPDATE_DONE', updated: updated.length, files: updated.slice(0, 50), failed: failed.length, total });
}

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'QUICK_UPDATE') {
    event.waitUntil(quickUpdate());
  }
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  // App asks us to cache extra files (e.g. an add-on's files) and reports back when done.
  if (event.data && event.data.type === 'CACHE_URLS' && Array.isArray(event.data.urls)) {
    const id = event.data.id;
    const src = event.source;
    event.waitUntil(cacheUrls(event.data.urls).then(failed => {
      const msg = { type: 'CACHE_URLS_DONE', id, ok: failed.length === 0, failed };
      return src ? src.postMessage(msg) : broadcast(msg);
    }));
  }
  // App asks for a status check / retry: fetches only what is missing
  if (event.data && (event.data.type === 'PRECACHE_STATUS' || event.data.type === 'RETRY_PRECACHE')) {
    event.waitUntil(runPrecache());
  }
});
