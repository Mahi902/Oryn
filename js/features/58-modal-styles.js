/* SCModals: how modals, the sidebar and the top bars look, for verified users. Default leaves the editor untouched, Blur frosts the
   modal, Glass is clear glass that bends what is behind its rim. The choice lives in SCTheme's prefs. */
window.SCModals = (function () {
  var LIST = [
    { id: 'default', name: 'Default', sub: 'Solid modals, menus and bars' },
    { id: 'blur', name: 'Blur', sub: 'Frosted modals, menus and bars' },
    { id: 'glass', name: 'Glass', sub: 'Clear, tinted glass everywhere' }
  ];
  var BOXES = '.modal .mbox,#scThemePanel .stp-box,#scTogglesPanel .stg-box,#scModalsPanel .stg-box,#scLoadersPanel .stg-box,#sidebar:not(.collapsed),.scctl-dialog>div,#scCtlBox,.ew-mbox';
  /* floating surfaces outside the modals that follow the same choice */
  var BANNERS = '#tipBox,#collabBanner,.sc-top-banner,.scctl-banner,.snippet-toolbar';
  /* menus and popups. PLATES have children that need their own material or must not be trapped, so theirs sits on ::before */
  var FLOATS = ['.wcm-submenu,.ctx-popup,#tableCtxMenu,#recCardDropdown,#recDocMenuSheet,:is(#hrNavMenu,#imgNavMenu,#tableNavMenu,#linkNavMenu,#textNavMenu,#bannerNavMenu,#formNavMenu,#latexNavMenu) .hrnav-panel', '.ew-pop', '#insertDropdown', '#formatBlockDropdown', '#pageIndicator', '.add-page-btn:not(.apb-open)', '.apb-choose button', '.sidebar.sb-fw', '#viewingFab', '#inkTraceFab', '#tbxPanel', '#inkTracePanel', '#grammarSugBox', '.sc-chat-float', '.snippet-panel'];
  var PLATES = ['.win-ctx-menu', '.ew'];
  var TOASTS = '#toastStack .toast';
  var FIT = [BOXES, BANNERS, TOASTS, '.expand-btn', '.sc-plate'].concat(FLOATS, PLATES).join(',');
  var NS = 'http://www.w3.org/2000/svg';
  /* only Chromium runs an SVG filter inside backdrop-filter; others get the glass without the bending */
  var CAN_BEND = /Chrome|Chromium/.test(navigator.userAgent);
  var panel = null, q = '', ro = null, mo = null, svg = null, made = {}, uid = 0;

  var reduced = window.matchMedia ? window.matchMedia('(prefers-reduced-transparency: reduce)') : { matches: false };
  function verified() { return !!(window.SCTheme && SCTheme.verified()); }
  function chosen() { var v = window.SCTheme && SCTheme.modalStyle(); return v === 'blur' || v === 'glass' ? v : 'default'; }
  function active() { return verified() && !reduced.matches ? chosen() : 'default'; }
  function byId(id) { return LIST.filter(function (s) { return s.id === id; })[0]; }
  function label() { return byId(chosen()).name; }

  function style() {
    if (document.getElementById('scModalsCss')) return;
    var B = 'body[data-sc-modal] ', G = 'body[data-sc-modal="glass"] ', F = 'body[data-sc-modal="blur"] ';
    var box = ':is(' + BOXES + ',#_sc)', veil = ':is(.modal,#scThemePanel,#scTogglesPanel,#scModalsPanel,#scLoadersPanel,#_sc)';
    /* bright lit edges on opposite corners, a soft inner glow and light pooling along the bottom */
    var rim = 'inset 1.5px 1.5px 1px -.5px rgba(255,255,255,.95),inset -1.5px -1.5px 1px -.5px rgba(255,255,255,.65),inset 0 0 0 .5px rgba(255,255,255,.35),inset 0 0 0 2px rgba(255,255,255,.1),inset -3px -4px 8px -4px rgba(40,60,100,.3),0 1px 1px rgba(0,0,0,.18),inset 0 0 16px rgba(255,255,255,.18),inset 0 -12px 26px -14px rgba(255,255,255,.5),0 2px 6px rgba(0,0,0,.14),0 18px 50px rgba(0,0,0,.35)';
    /* dark rim where the edge turns away, then a tight contact shadow and two softer, wider ones */
    var cast = ',inset 0 0 3px rgba(15,30,60,.28),calc(var(--sx,1) * 1px) 2px 3px rgba(10,25,55,.2),calc(var(--sx,1) * 6px) 10px 18px -8px rgba(10,25,55,.32),calc(var(--sx,1) * 16px) 30px 50px -20px rgba(10,25,55,.4)';
    var shine = 'linear-gradient(transparent,transparent)';   // no moving or sweeping reflection, only the lit edges
    var s = document.createElement('style'); s.id = 'scModalsCss';
    s.textContent =
      /* a blurred overlay would hide the page from the modal's own backdrop-filter, so only dim */
      B + veil + '{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}' +
      F + veil + '{background:rgba(8,12,22,.28)!important}' +
      F + box + '{background:rgba(255,255,255,.66)!important;-webkit-backdrop-filter:blur(22px) saturate(1.4);backdrop-filter:blur(22px) saturate(1.4)}' +
      'body.dark[data-sc-modal="blur"] ' + box + '{background:rgba(24,26,32,.64)!important}' +
      G + veil + '{background:rgba(8,12,22,.14)!important}' +
      'body.dark[data-sc-modal="glass"] ' + veil + '{background:rgba(0,0,0,.3)!important}' +
      G + box + '{background:' + shine + ',rgba(255,255,255,.3)!important;border:1px solid rgba(255,255,255,.45)!important;box-shadow:' + rim + cast + '!important;' +
        '-webkit-backdrop-filter:blur(7px) saturate(1.8);backdrop-filter:blur(2px) saturate(1.9) brightness(1.06) var(--sc-refract,)}' +
      'body.dark[data-sc-modal="glass"] ' + box + '{background:' + shine + ',rgba(16,18,24,.54)!important;border-color:rgba(255,255,255,.22)!important;--ui-muted:#d3d8e2}' +
      /* inner surfaces let the material through */
      B + box + '{--ui-card:rgba(255,255,255,.45);--ui-chip:rgba(120,130,150,.18);--ui-card-g:rgba(255,255,255,.3);--ui-divider:rgba(60,70,90,.18)}' +
      'body.dark[data-sc-modal] ' + box + '{--ui-card:rgba(255,255,255,.08);--ui-chip:rgba(255,255,255,.11);--ui-card-g:rgba(255,255,255,.06);--ui-divider:rgba(255,255,255,.14)}' +
      B + ':is(.split-modal-header,.split-modal-footer,.split-left,.split-right,#_sc){background:transparent!important}' +
      /* The sidebar follows the same choice. It normally sits beside the page, where glass would have nothing
         to show, so the canvas runs underneath it; the padding keeps the page itself clear of it. */
      B + '#sidebar.sidebar{position:relative;z-index:20}' +
      B + '#sidebar.sidebar:not(.collapsed)~.editor-area-wrapper{margin-left:-255px;padding-left:255px}' +
      B + '.editor-area-wrapper{background-image:linear-gradient(160deg,hsl(var(--sc-h,210) 75% 62% / .30),hsl(var(--sc-h,210) 60% 70% / .10) 48%,hsl(var(--sc-h,210) 75% 55% / .24))!important}' +
      F + '#sidebar.sidebar{background:rgba(255,255,255,.6)!important;-webkit-backdrop-filter:blur(22px) saturate(1.4);backdrop-filter:blur(22px) saturate(1.4)}' +
      'body.dark[data-sc-modal="blur"] #sidebar.sidebar{background:rgba(24,26,32,.62)!important}' +
      /* glass floats as its own pane, so the rim has edges to bend */
      G + '#sidebar.sidebar:not(.collapsed){margin:8px 0 8px 8px;width:247px;min-width:247px;border-radius:22px}' +
      G + '#sidebar.sidebar:not(.collapsed){background:' + shine + ',rgba(255,255,255,.4)!important;border:1px solid rgba(255,255,255,.55)!important;box-shadow:' + rim + '!important;-webkit-backdrop-filter:blur(7px) saturate(1.8);backdrop-filter:blur(2px) saturate(1.9) brightness(1.06) var(--sc-refract,)}' +
      'body.dark[data-sc-modal="glass"] #sidebar.sidebar:not(.collapsed){background:' + shine + ',rgba(16,18,24,.55)!important;border-color:rgba(255,255,255,.22)!important;--ui-muted:#d3d8e2}' +
      /* Top bar and toolbar: the material is a separate plate behind each bar. A backdrop-filter on the bar
         itself would trap and clip the fixed dropdowns inside it. --sc-chrome is the height of all the bars. */
      B + '.sc-chrome-bar{position:relative;z-index:197!important}' + B + '.sc-chrome-bar.top-bar{z-index:200!important}' +
      B + '.sc-chrome-bar.sc-plated{background:transparent!important;box-shadow:none!important;border-color:transparent!important}' +
      G + '.sc-chrome-bar.sc-plated{margin:4px 8px 0;border-radius:18px}' +
      B + '.main-content{margin-top:calc(-1 * var(--sc-chrome,0px))}' +
      B + '.editor-area-wrapper{padding-top:var(--sc-chrome,0px);scroll-padding-top:var(--sc-chrome,0px)}' +
      B + '#sidebar.sidebar:not(.collapsed){margin-top:var(--sc-chrome,0px)}' +
      G + '#sidebar.sidebar:not(.collapsed){margin-top:calc(var(--sc-chrome,0px) + 8px)}' +
      '.sc-plate{position:fixed;z-index:196;pointer-events:none;box-sizing:border-box}.sc-plate.sc-top{z-index:199}' +
      F + '.sc-plate{background:rgba(255,255,255,.62);border-bottom:1px solid rgba(120,130,150,.22);-webkit-backdrop-filter:blur(20px) saturate(1.5);backdrop-filter:blur(20px) saturate(1.5)}' +
      'body.dark[data-sc-modal="blur"] .sc-plate{background:rgba(24,26,32,.62)}' +
      G + '.sc-plate{border-radius:18px;background:' + shine + ',rgba(255,255,255,.55);border:1px solid rgba(255,255,255,.55);box-shadow:' + rim.replace('0 18px 50px rgba(0,0,0,.35)', '0 6px 18px rgba(0,0,0,.22)') + ';-webkit-backdrop-filter:blur(7px) saturate(1.8);backdrop-filter:blur(3px) saturate(1.8) brightness(1.04) var(--sc-refract,)}' +
      'body.dark[data-sc-modal="glass"] .sc-plate{background:' + shine + ',rgba(16,18,24,.68);border-color:rgba(255,255,255,.22)}' +
      /* the toolbar's scroll arrows fade into a solid colour that the plate no longer has */
      B + '.ew-tbarrow{z-index:198;background:linear-gradient(270deg,rgba(255,255,255,.92) 45%,transparent)!important;border-radius:0 18px 18px 0}' +
      B + '.ew-tbarrow.l{border-radius:18px 0 0 18px}' +
      'body.dark[data-sc-modal] .ew-tbarrow{background:linear-gradient(270deg,rgba(48,50,58,.94) 45%,transparent)!important}' +
      'body.dark[data-sc-modal] .ew-tbarrow.ew-tbarrow.l{background:linear-gradient(90deg,rgba(48,50,58,.94) 45%,transparent)!important}' +
      B + '.ew-tbarrow.l{background:linear-gradient(90deg,rgba(255,255,255,.92) 45%,transparent)!important}' +
      /* banners keep their accent colour, as tinted material */
      B + ':is(' + BANNERS + ',#_sc){background:hsl(var(--sc-h,210) calc(79% * var(--sc-s,1)) calc(36% + var(--sc-l,0%)) / .84)!important}' +
      F + ':is(' + BANNERS + ',#_sc){-webkit-backdrop-filter:blur(20px) saturate(1.5);backdrop-filter:blur(20px) saturate(1.5)}' +
      G + ':is(' + BANNERS + ',#_sc){margin:4px 8px 0;border-radius:16px;background-image:' + shine + '!important;background-color:hsl(var(--sc-h,210) calc(79% * var(--sc-s,1)) calc(36% + var(--sc-l,0%)) / .78)!important;box-shadow:' + rim.replace('0 18px 50px rgba(0,0,0,.35)', '0 6px 18px rgba(0,0,0,.22)') + '!important;-webkit-backdrop-filter:blur(8px) saturate(1.8);backdrop-filter:blur(8px) saturate(1.8) var(--sc-refract,)}' +
      floatCss(B, F, G, shine, rim) +
      /* a section pulled out of the sidebar is a floating pane (FLOATS); its header stays part of it */
      B + '.sidebar.sb-fw .aw-header{background:transparent!important;border-color:transparent!important;box-shadow:none!important}' +
      '@media (hover:hover){' + B + '.sidebar.sb-fw .aw-header:hover{background:var(--sc-well,rgba(90,105,130,.10))!important}}' +
      /* the Insert menu's sticky header and tabs are solid by default */
      B + '#insertDropdown :is(.ew-seg,.forms-dd-back,.dd-expand-sticky){background:var(--ui-card)!important;box-shadow:none!important;-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px)}' +
      /* notifications keep their accent or danger colour, as tinted material */
      B + '#toastStack .toast{--tint:var(--ui-accent);background:color-mix(in srgb,var(--tint) 82%,transparent)!important;border:1px solid rgba(255,255,255,.28)}' +
      B + '#toastStack .toast.error{--tint:var(--ui-danger)}' +
      F + '#toastStack .toast{-webkit-backdrop-filter:blur(20px) saturate(1.5);backdrop-filter:blur(20px) saturate(1.5)}' +
      G + '#toastStack .toast{background-image:' + shine + '!important;background-color:color-mix(in srgb,var(--tint) 74%,transparent)!important;box-shadow:' + rim.replace('0 18px 50px rgba(0,0,0,.35)', '0 6px 18px rgba(0,0,0,.22)') + '!important;-webkit-backdrop-filter:blur(8px) saturate(1.8);backdrop-filter:blur(8px) saturate(1.8) var(--sc-refract,)}' +
      /* Theme, Toggles and Modals panels: the parts that were still solid */
      B + ':is(#scThemePanel,#scTogglesPanel,#scModalsPanel) .stg-stage{background:var(--ui-card-g)!important}' +
      /* bars: fit inside their margins, and the top bar and toolbar read as one pane */
      G + '.sc-chrome-bar.sc-plated{width:auto!important;min-width:0;align-self:stretch;margin:0 8px}' +
      G + '.sc-chrome-bar.sc-plated.sc-first{margin-top:6px}' +
      G + '.sc-plate{border-radius:0;border-width:0 1px;box-shadow:0 8px 20px rgba(0,0,0,.14)}' +
      G + '.sc-plate.sc-first{border-radius:18px 18px 0 0;border-top-width:1px}' +
      G + '.sc-plate.sc-last{border-radius:0 0 18px 18px;border-bottom-width:1px}' +
      G + '.sc-plate.sc-first.sc-last{border-radius:18px}' +
      'body.dark[data-sc-modal="glass"] .sc-plate{background:rgba(22,25,33,.82);border-color:rgba(255,255,255,.14);box-shadow:0 8px 20px rgba(0,0,0,.3)}' +
      /* controls sit in the material instead of being solid boxes stuck on it */
      B + '.sc-chrome-bar :is(.font-chooser-btn,#fontSize){background:var(--sc-well,rgba(90,105,130,.10))!important;border-color:transparent!important}' +
      'body.dark[data-sc-modal]{--sc-well:rgba(255,255,255,.09)}' +
      B + '#sidebar .sb-section{margin:0!important;padding-top:2px;padding-bottom:2px;border-color:var(--ui-divider,rgba(90,105,130,.18))!important}' +
      B + '#sidebar#sidebar#sidebar .aw-header{background:transparent!important;border-color:transparent!important;box-shadow:none!important}' +
      '@media (hover:hover){' + B + '#sidebar#sidebar#sidebar .aw-header:hover{background:var(--sc-well,rgba(90,105,130,.10))!important}}' +
      /* the 8px pane margins must not push the last tool into overflow */
      G + '.toolbar.sc-plated{padding-left:4px!important;padding-right:4px!important;column-gap:2px!important}' +
      /* a lighter shadow: the pane floats just above the page */
      G + '#sidebar.sidebar:not(.collapsed){box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 8px 22px rgba(0,0,0,.16)!important}' +
      B + '#sidebar#sidebar .aw-header{background:transparent!important;border-color:transparent!important;box-shadow:none!important}' +
      '@media (hover:hover){' + B + '#sidebar#sidebar .aw-header:hover{background:var(--sc-well,rgba(90,105,130,.10))!important}}' +
      /* an expanded menu lives inside a bar: lift that bar over the menu's dim backdrop (9090) while it is open */
      B + '.sc-chrome-bar.sc-chrome-bar:has(.dd-modal){z-index:9095!important}' +
      /* widgets docked in the toolbar are ordinary tools: no pane, rim or shadow of their own */
      B + '#ewDock#ewDock#ewDock .ew.ew-docked::before{content:none}' +
      B + '#ewDock#ewDock#ewDock .ew.ew-docked .ew-pill{background:var(--sc-well,rgba(90,105,130,.10))}' +
      /* dialog headers and footers are part of the pane, not solid strips on top of it */
      B + ':is(.sc-um,.mbox,#_sc) :is(.sc-hdr,.sc-ftr,.mhdr,.mftr,.modal-header,.modal-footer){background:transparent!important}' +
      B + ':is(.sc-um,.mbox,#_sc) :is(.sc-ftr,.mftr,.modal-footer){border-top-color:var(--ui-divider)!important}' +
      /* action buttons are tinted glass in their own colour; secondary buttons and toolbar tools stay quiet */
      G + ':is(#exportBtn,.mbtn.primary,.mbtn.danger-btn,.mbtn.sc-ov.on,#_sc#_sc){--tint:hsl(var(--sc-h,210) calc(79% * var(--sc-s,1)) calc(46% + var(--sc-l,0%)));' +
        'background:linear-gradient(180deg,rgba(255,255,255,.3),rgba(255,255,255,.04) 48%,rgba(255,255,255,.12)),color-mix(in srgb,var(--tint) 76%,transparent)!important;border:1px solid rgba(255,255,255,.35)!important;' +
        'box-shadow:inset 0 1px 0 rgba(255,255,255,.55),inset 0 -1px 0 rgba(255,255,255,.18),0 4px 14px color-mix(in srgb,var(--tint) 34%,transparent)!important;color:var(--sc-on-a,#fff)!important}' +
      G + ':is(.mbtn.danger-btn,#_sc#_sc).danger-btn.danger-btn{--tint:#d93a40;color:#fff!important}' +
      G + ':is(#exportBtn,.mbtn):disabled{box-shadow:inset 0 1px 0 rgba(255,255,255,.3)!important}' +
      /* selected tabs, chips and tools wear the same tinted glass; the rim is inset so nothing shifts when the selection moves */
      G + ':is(.scf-seg-btn.on,.cpp-seg>.cpp-btn.active,.tbtn.active,.cpp-icon-btn.active,.sm-chip.active,.exp-chip.active,.exp-fmt-tab.active,.pgx-chip.on,.fmt-opt.selected,.fc-scope-btn.active,.link-type-btn.active,.scctl-tab.on,.vw-mode-btn.active,.olcust-chip.active:not(#ulBulletChips *),.vp-btn.active,.scale-chip.active,.icon-lib-chip.active,.icon-search-chip.active,.icon-mode-btn.active,.shape-cat-tab.active,.lx-chip.on,.qr-chip.on,.pn-pos-btn.active,.pn-fmt-btn.active,.rec-folder-tab.active,#_sc#_sc){--tint:hsl(var(--sc-h,210) calc(79% * var(--sc-s,1)) calc(46% + var(--sc-l,0%)));' +
        'background:linear-gradient(180deg,rgba(255,255,255,.3),rgba(255,255,255,.04) 48%,rgba(255,255,255,.12)),color-mix(in srgb,var(--tint) 76%,transparent)!important;border-color:rgba(255,255,255,.35)!important;' +
        'box-shadow:inset 0 0 0 1px rgba(255,255,255,.3),inset 0 1px 0 rgba(255,255,255,.55),0 2px 8px color-mix(in srgb,var(--tint) 34%,transparent)!important;color:var(--sc-on-a,#fff)!important}' +
      G + ':is(.scf-seg-btn.on,.tbtn.active,.cpp-icon-btn.active,.sm-chip.active,.exp-chip.active,.fmt-opt.selected,.link-type-btn.active,.vw-mode-btn.active,.vp-btn.active,.icon-lib-chip.active,.icon-mode-btn.active,.shape-cat-tab.active,#_sc#_sc) :is(.material-symbols-outlined,.dwi,.fsub,small,b){color:inherit!important}' +
      /* every other delete button is red glass too */
      G + ':is(.sc-btn.danger,.pgx-chip.danger,.cpp-btn.danger,.rec-bin-del,.rec-del-yes,.pgmgr-delete-btn,.rec-card-btn.danger,.sc-rm-del,.cmarg-remove-btn,.aw-ph-del,.fc-font-del,.scf-thumb-del,#_sc#_sc){--tint:#d93a40;' +
        'background:linear-gradient(180deg,rgba(255,255,255,.3),rgba(255,255,255,.04) 48%,rgba(255,255,255,.12)),color-mix(in srgb,var(--tint) 76%,transparent)!important;border-color:rgba(255,255,255,.35)!important;' +
        'box-shadow:inset 0 0 0 1px rgba(255,255,255,.3),inset 0 1px 0 rgba(255,255,255,.55),0 2px 8px color-mix(in srgb,var(--tint) 34%,transparent)!important;color:#fff!important}' +
      G + ':is(.sc-btn.danger,.cpp-btn.danger,.pgmgr-delete-btn,.rec-card-btn.danger,.sc-rm-del,.cmarg-remove-btn,.aw-ph-del,.fc-font-del,#_sc#_sc) *{color:#fff!important}' +
      G + '.sc-rm-del.holding::after{background:#fff!important;opacity:.35}' +
      /* the other buttons (Cancel, Lock, close and friends) are clear glass */
      G + ':is(.mbtn.sec:not(.sc-ov.on),.sc-btn.secondary,.rec-del-no,.mclose,#_sc#_sc){background:linear-gradient(180deg,rgba(255,255,255,.65),rgba(255,255,255,.2) 50%,rgba(255,255,255,.4))!important;border:1px solid rgba(255,255,255,.7)!important;' +
        'box-shadow:inset 0 1px 0 rgba(255,255,255,.9),0 2px 8px rgba(30,45,70,.18)!important}' +
      'body.dark[data-sc-modal="glass"] :is(.mbtn.sec:not(.sc-ov.on),.sc-btn.secondary,.rec-del-no,.mclose,#_sc#_sc){background:linear-gradient(180deg,rgba(255,255,255,.22),rgba(255,255,255,.07) 50%,rgba(255,255,255,.12))!important;border-color:rgba(255,255,255,.28)!important;' +
        'box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 2px 8px rgba(0,0,0,.28)!important;color:#eef1f6!important}' +
      /* unavailable buttons still read as glass, only dimmer */
      G + ':is(.mbtn,.sc-btn,#_sc#_sc):disabled{opacity:.6!important}' +
      fieldCss(B) +
      blurControls([buttonCss, chatCss, memberCss, panelCss, modalFieldCss, stashCss], G) +
      F + '.expand-btn{-webkit-backdrop-filter:blur(14px) saturate(1.4);backdrop-filter:blur(14px) saturate(1.4)}' +
      buttonCss(G) +
      /* buttons are cut from the same glass: the same lit corners and shaded thickness as the panes */
      G + ':is(.mbtn,.sc-btn,.snippet-panel-btn,.expand-btn,.scf-btn,#_sc#_sc#_sc){box-shadow:inset 1.5px 1.5px 1px -.5px rgba(255,255,255,.95),inset -1.5px -1.5px 1px -.5px rgba(255,255,255,.6),inset -2px -3px 6px -3px rgba(20,35,70,.35),0 1px 1px rgba(0,0,0,.18),0 4px 12px rgba(0,0,0,.18)!important}' +
      stashCss(G) +
      /* a dialog condenses into place: slightly small and soft, then past full size and back */
      '@keyframes scGlassIn{0%{scale:.86;opacity:0;filter:blur(7px)}55%{scale:1.025;opacity:1;filter:blur(0)}78%{scale:.992}100%{scale:1}}' +
      '@media (min-width:601px) and (prefers-reduced-motion:no-preference){' + G + ':is(.modal .mbox,#_sc){animation:scGlassIn .5s cubic-bezier(.25,.8,.35,1)}}' +
      /* pressed glass gives a little, lights up, and springs back */
      G + ':is(.mbtn,.sc-btn,.action-btn,.snippet-panel-btn,.expand-btn,.collapse-btn,.scf-btn,.tbtn,#_sc#_sc){transition:scale .45s cubic-bezier(.3,2.2,.5,1),filter .25s,background-color .2s,box-shadow .2s}' +
      G + ':is(.mbtn,.sc-btn,.action-btn,.snippet-panel-btn,.expand-btn,.collapse-btn,.scf-btn,.tbtn,#_sc#_sc):active:not(:disabled){scale:.94;filter:brightness(1.18) saturate(1.2);transition-duration:.08s}' +
      '@media (prefers-reduced-motion:reduce){' + G + ':is(.mbtn,.sc-btn,.action-btn,.expand-btn,.tbtn,#_sc#_sc):active{scale:none}}' +
      /* the sidebar's expand pill floats over the page, so it also blurs what is under it */
      G + '.expand-btn{border:1px solid rgba(255,255,255,.45);border-radius:999px;-webkit-backdrop-filter:blur(4px) saturate(1.8);backdrop-filter:blur(2px) saturate(1.9) brightness(1.06) var(--sc-refract,)}' +
      modalFieldCss(G) +
      panelCss(G) +
      memberCss(G) +
      chatCss(G) +
      /* picker panel previews */
      '.smd-stage{position:relative;height:92px;overflow:hidden;background:repeating-linear-gradient(115deg,#ff5f6d 0 14px,#ffc371 14px 28px,#47c6a8 28px 42px,#3b82f6 42px 56px);display:flex;align-items:center;justify-content:center}' +
      '.smd-pane{width:70%;height:56px;border-radius:18px;box-sizing:border-box}' +
      '.smd-default{background:var(--ui-shell);border:1px solid var(--ui-line)}' +
      '.smd-blur{background:rgba(255,255,255,.45);-webkit-backdrop-filter:blur(9px);backdrop-filter:blur(9px)}' +
      '.smd-glass{background:linear-gradient(135deg,rgba(255,255,255,.3),transparent 40%,rgba(255,255,255,.14));border:1px solid rgba(255,255,255,.55);box-shadow:' + rim + ';-webkit-backdrop-filter:blur(2px) saturate(1.6);backdrop-filter:blur(.5px) saturate(1.6) var(--sc-refract,)}';
    document.head.appendChild(s);
  }

  function floatCss(B, F, G, shine, rim) {
    var direct = ':is(' + FLOATS.join(',') + ',#_sc#_sc)', plate = ':is(' + PLATES.join(',') + ',#_sc#_sc)';
    var all = ':is(' + FLOATS.concat(PLATES).join(',') + ',#_sc#_sc)';
    var lift = rim.replace('0 18px 50px rgba(0,0,0,.35)', '0 10px 30px rgba(0,0,0,.26)');
    var D = function (v) { return 'body.dark[data-sc-modal="' + v + '"] '; };
    var each = function (pre, css) { return pre + direct + '{' + css + '}' + pre + plate + '::before{' + css + '}'; };
    return B + all + '{--ui-card:rgba(255,255,255,.45);--ui-chip:rgba(120,130,150,.18);--ui-card-g:rgba(255,255,255,.3);--ui-divider:rgba(60,70,90,.18)}' +
      'body.dark[data-sc-modal] ' + all + '{--ui-card:rgba(255,255,255,.08);--ui-chip:rgba(255,255,255,.11);--ui-card-g:rgba(255,255,255,.06);--ui-divider:rgba(255,255,255,.14);--ui-muted:#d3d8e2}' +
      B + plate + '{background:transparent!important;border-color:transparent!important;box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;isolation:isolate}' +
      B + plate + '::before{content:"";position:absolute;inset:0;z-index:-1;border-radius:inherit;pointer-events:none;box-sizing:border-box}' +
      each(F, 'background:rgba(255,255,255,.7)!important;border:1px solid rgba(120,130,150,.22);box-shadow:0 10px 30px rgba(0,0,0,.24);-webkit-backdrop-filter:blur(22px) saturate(1.4);backdrop-filter:blur(22px) saturate(1.4)') +
      each(D('blur'), 'background:rgba(24,26,32,.68)!important;border-color:rgba(255,255,255,.12)') +
      each(G, 'background:' + shine + ',rgba(255,255,255,.56)!important;border:1px solid rgba(255,255,255,.55)!important;box-shadow:' + lift + '!important;-webkit-backdrop-filter:blur(9px) saturate(1.8);backdrop-filter:blur(8px) saturate(1.8) brightness(1.04) var(--sc-refract,)') +
      each(D('glass'), 'background:' + shine + ',rgba(16,18,24,.68)!important;border-color:rgba(255,255,255,.22)!important') +
      /* headers and rows inside these menus let the material through */
      B + all + ' :is(.hrnav-header,.hrnav-footer,.rdms-titlebar){background:transparent!important;border-color:var(--ui-divider)!important}';
  }

  /* every other filled button, in the sidebar, bars, modals and panels. Colour swatches, menu rows and drop zones stay as they are */
  /* anything you type into or open a list from is see-through in both styles. Only the fill and border
     colour change, so arrows and icons drawn as background images stay. The document is left alone */
  function fieldCss(B) {
    var f = ':is(input:not([type="checkbox"],[type="radio"],[type="range"],[type="color"],[type="file"],[type="button"],[type="submit"],[type="hidden"]),select,textarea,' +
      '.font-chooser-btn,#formatBlockBtn,#fontSize,.sc-part-search-wrap,#_sc#_sc#_sc#_sc):not(#editorArea *,#docTitle,.fp-hidden)';
    return B + f + '{background-color:rgba(255,255,255,.34)!important;border-color:rgba(255,255,255,.65)!important}' +
      'body.dark[data-sc-modal] ' + f + '{background-color:rgba(255,255,255,.09)!important;border-color:rgba(255,255,255,.22)!important}' +
      'body.dark[data-sc-modal] :is(select option,select optgroup){background-color:#1c1f27}';
  }
  /* Blur restyles the same controls as Glass, so the choice covers the whole editor either way. The
     rules are Glass's own, flattened to frost: no sheen, no rim, no shadow */
  function blurControls(fns, G) {
    var css = fns.map(function (f) { return f(G); }).join('').split('data-sc-modal="glass"').join('data-sc-modal="blur"');
    var sheen = /linear-gradient\(180deg,rgba\(255,255,255,([\d.]+)\)(?:,rgba\(255,255,255,[\d.]+\)(?: \d+%)?)+\)(,?)/g;
    return css.replace(sheen, function (all, a, more) { return more ? '' : 'rgba(255,255,255,' + a + ')'; })
      .replace(/box-shadow:[^;}]+/g, 'box-shadow:none!important');
  }
  function buttonCss(G) {
    var clear = '.action-btn.secondary,.font-chooser-btn,.collapse-btn,.sb-eb-h,.sb-eb-v,.sb-eb-u,.zoom-btn,.vw-mode-btn,.vp-btn,.scale-chip,.cmarg-add-btn:not(.pgmgr-delete-btn),.fc-upload-btn,.fc-scope-btn,.pn-pos-btn,.pn-fmt-btn,.wc-pill,' +
      '.insert-box,.dd-expand-btn,.sc-ov-cfg,.mbtn:not(.primary):not(.danger-btn):not(.sec),.scf-btn:not(.pri),.scf-icon-btn,.scf-card,.sm-chip,.mm-chip,.tbl-spin-btn,.link-type-btn,' +
      '.fmt-opt,.fmt-wide,.fmt-print,.exp-chip,.fp-style-card,.icon-lib-chip,.icon-search-chip,.icon-reload-btn,.icon-mode-btn,.lx-mode,.shape-cat-tab,.shape-cell,.esx-tbtn,.esx-font,.esx-chip,.pgx-chip:not(.danger),' +
      '.rec-sort-circle-btn,.rec-user-btn,.rec-folder-tab,.rec-picker-close-btn,.rec-opt-action-btn,.auth-google-btn,.auth-onetap-btn,.auth-modal-cancel,.cls-close,.cls-tab,.cls-secondary-btn,' +
      '.popup-collapse-btn,.cpp-font-mini,.cpp-icon-btn,#tpSnippetBtn,.snippet-panel-close,.snippet-panel-btn:not(.primary),.hrnav-close,.hrnav-cancel,.mng-btn:not(.primary),#apiCopy,.stp-x,.stg-card,.itp-btn:not(.pause),.c-settings-fab,.c-tr-add-btn,.c-tr-scan-btn,.grad-chip,#mdMdl button[onclick*="setAll"],#scTogglesPanel button[data-c]';
    var main = '.expand-btn,.scf-btn.pri,.exp-do-btn,.cls-primary-btn,.aw-correct-btn,.drive-backup-btn,.sld-play-btn,#slidesFab,.itp-open-editor-btn,.itp-btn.pause,.vw-present-btn,.mng-btn.primary,.snippet-panel-btn.primary,.continue-sel-btn,' +
      '.fc-url-btn,.fc-url-upload-btn,#scAdminBox button[onclick*="verify"],.cpp-primary-btn,.sc-btn:not(.danger):not(.secondary),.sc-sa-btn,.c-btn-upload,.c-btn-primary,.c-btn-download,#recBulkExportOverlay button[style*="background"],#scAdminBox button[style*="background"]';
    var picked = ':is(' + clear + ',.hr-style-btn,.olcust-chip,#psTabs button,#esignMdl button,#scTogglesPanel button[data-c]):is(.active,.on,.selected):not(.stg-card)';
    var red = '.auth-signout-btn,.tbn-cancel,#hrNavConfirmYes,#imgNavConfirmYes,#tableNavConfirmYes,#linkNavConfirmYes,#textNavConfirmYes,#bannerNavConfirmYes,#formNavConfirmYes,#latexNavConfirmYes,#recBulkDeleteOverlay button[style*="background"]';
    var sheen = 'linear-gradient(180deg,rgba(255,255,255,.3),rgba(255,255,255,.04) 48%,rgba(255,255,255,.12))';
    var is = function (list) { return ':is(' + list + ',#_sc#_sc)'; };
    var tinted = function (sel, tint) {
      return G + sel + '{--tint:' + tint + ';background:' + sheen + ',color-mix(in srgb,var(--tint) 76%,transparent)!important;border-color:rgba(255,255,255,.35)!important;' +
        'box-shadow:inset 0 0 0 1px rgba(255,255,255,.3),inset 0 1px 0 rgba(255,255,255,.55),0 2px 8px color-mix(in srgb,var(--tint) 34%,transparent)!important;color:var(--sc-on-a,#fff)!important}' +
        G + sel + ' *{color:inherit!important}';
    };
    var accent = 'hsl(var(--sc-h,210) calc(79% * var(--sc-s,1)) calc(46% + var(--sc-l,0%)))';
    var quiet = is(clear) + ':not(.active):not(.on):not(.selected)';
    return G + quiet + ',' + G + '.stg-card' + is('.stg-card') + '{background:linear-gradient(180deg,rgba(255,255,255,.65),rgba(255,255,255,.2) 50%,rgba(255,255,255,.4))!important;border-color:rgba(255,255,255,.7)!important;' +
        'box-shadow:inset 0 0 0 1px rgba(255,255,255,.55),inset 0 1px 0 rgba(255,255,255,.9),0 2px 8px rgba(30,45,70,.16)!important}' +
      'body.dark[data-sc-modal="glass"] ' + quiet + ',body.dark[data-sc-modal="glass"] .stg-card' + is('.stg-card') + '{background:linear-gradient(180deg,rgba(255,255,255,.2),rgba(255,255,255,.06) 50%,rgba(255,255,255,.11))!important;border-color:rgba(255,255,255,.24)!important;' +
        'box-shadow:inset 0 0 0 1px rgba(255,255,255,.14),inset 0 1px 0 rgba(255,255,255,.3),0 2px 8px rgba(0,0,0,.26)!important;color:#eef1f6!important}' +
      'body.dark[data-sc-modal="glass"] ' + quiet + ' :is(b,small,span){color:inherit!important}' +
      tinted(is(main), accent) + tinted(picked + is(picked), accent) + tinted(is(red), '#d93a40') +
      /* buttons that already sit on a coloured banner only gain the rim */
      G + is('.snippet-toolbar-add,.snippet-toolbar-done,#collabBannerClose,.tip-btn,.itg-close-btn') + '{box-shadow:inset 0 0 0 1px rgba(255,255,255,.45),inset 0 1px 0 rgba(255,255,255,.6),0 2px 8px rgba(0,0,0,.18)!important}';
  }

  /* surfaces inside the sidebar: a lighter pane of the same glass, with no second blur */
  var PANE = 'background:linear-gradient(180deg,rgba(255,255,255,.55),rgba(255,255,255,.2) 50%,rgba(255,255,255,.34))!important;border:1px solid rgba(255,255,255,.65)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.8),0 3px 12px rgba(30,45,70,.16)!important';
  var PANE_DARK = 'background:linear-gradient(180deg,rgba(255,255,255,.15),rgba(255,255,255,.04) 50%,rgba(255,255,255,.08))!important;border-color:rgba(255,255,255,.22)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.28),0 3px 12px rgba(0,0,0,.26)!important';

  /* the docked collab chat (the floating window is handled with the other floats) */
  function chatCss(G) {
    var D = 'body.dark[data-sc-modal="glass"] ';
    return G + '#collabChatDock .sc-chat{' + PANE + '}' + D + '#collabChatDock .sc-chat{' + PANE_DARK + '}' +
      G + '#collabChatDock .sc-chat-inputrow{background:rgba(255,255,255,.14);border-top-color:rgba(255,255,255,.45)}' +
      D + '#collabChatDock .sc-chat-inputrow{background:rgba(255,255,255,.05);border-top-color:rgba(255,255,255,.18)}';
  }

  /* the owner's participant controls: card, search, arrows, fields, kick and ban */
  function memberCss(G) {
    var D = 'body.dark[data-sc-modal="glass"] ';
    var card = '.sc-config-participant', field = ':is(.sc-config-participant select,.sc-config-participant input[type="text"],.sc-cfg-page-list,.sc-part-search-wrap,.sc-part-arrow,#sidebar .sb-input,#_sc#_sc)';
    return G + card + '{color:var(--ui-text);' + PANE + '}' + D + card + '{' + PANE_DARK + '}' +
      G + field + '{background:rgba(255,255,255,.3)!important;border:1px solid rgba(255,255,255,.65)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.7)!important}' +
      D + field + '{background:rgba(255,255,255,.08)!important;border-color:rgba(255,255,255,.22)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.2)!important}' +
      G + '.sc-cfg-toggle{border-color:var(--ui-divider,rgba(90,105,130,.18))}' +
      G + '.sc-cfg-kick{' + PANE + '}' + D + '.sc-cfg-kick{' + PANE_DARK + '}' +
      G + '.sc-cfg-ban{background:linear-gradient(180deg,rgba(255,255,255,.3),rgba(255,255,255,.04) 48%,rgba(255,255,255,.12)),rgba(217,58,64,.76)!important;color:#fff!important;border:1px solid rgba(255,255,255,.35)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 2px 8px rgba(217,58,64,.34)!important}';
  }

  /* dictation, magic typing, transcription and suggestion panels: rows, pens and headers */
  function panelCss(G) {
    var D = 'body.dark[data-sc-modal="glass"] ';
    var inner = ':is(.snippet-panel .snippet-row,.snippet-panel .mg-pen,#_sc#_sc)';
    return G + inner + '{' + PANE + '}' + D + inner + '{' + PANE_DARK + '}' +
      G + '.snippet-panel .mg-pen.on{border-color:var(--ui-accent)!important;border-width:2px!important}' +
      G + '.snippet-panel :is(.snippet-panel-head,.snippet-panel-foot){border-color:var(--ui-divider)!important}';
  }

  /* fields in the settings modals (dictation, magic typing and the rest) */
  function modalFieldCss(G) {
    var f = '.modal .mbox :is(.finput,.ev-num)';
    return G + f + '{background:rgba(255,255,255,.3)!important;border:1px solid rgba(255,255,255,.65)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.7)}' +
      'body.dark[data-sc-modal="glass"] ' + f + '{background:rgba(255,255,255,.08)!important;border-color:rgba(255,255,255,.22)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.2)}' +
      'body.dark[data-sc-modal="glass"] ' + f + ' option{background:#1c1f27}';
  }

  /* the Stored tray and its dialogs: drop zones and destination cards are tinted glass, stored items a lighter tint */
  function stashCss(G) {
    var tint = 'hsl(var(--sc-h,210) calc(79% * var(--sc-s,1)) calc(46% + var(--sc-l,0%)))';
    var sheen = 'linear-gradient(180deg,rgba(255,255,255,.3),rgba(255,255,255,.04) 48%,rgba(255,255,255,.12))';
    var fill = function (n) { return 'background:' + sheen + ',color-mix(in srgb,' + tint + ' ' + n + '%,transparent)!important;'; };
    var rim = 'box-shadow:inset 0 1px 0 rgba(255,255,255,.6),inset 0 -1px 0 rgba(255,255,255,.2),0 3px 12px color-mix(in srgb,' + tint + ' 28%,transparent)!important;';
    var dz = '#scStash .sc-dz', cards = ':is(#scImpMdl .scf-card,#_sc#_sc#_sc)', items = ':is(#scStash .sc-chip,#scStashMdl .sc-rm-card)', tools = '#scStash :is(.sc-st-col,.sc-st-title,.sc-st-exp)';
    return G + dz + ',' + G + cards + '{' + fill(76) + rim + 'color:var(--sc-on-a,#fff)!important}' +
      G + dz + '{border:2px dashed rgba(255,255,255,.75)!important}' +
      G + dz + '.hot{' + fill(96) + 'border-style:solid!important}' +
      G + cards + '{border:1px solid rgba(255,255,255,.4)!important}' +
      G + cards + ' *{color:inherit!important}' +
      G + items + '{' + fill(18) + rim + 'border:1px solid rgba(255,255,255,.7)!important}' +
      G + '#scStashMdl .sc-rm-card :is(.rec-grid-card-cover,.rec-grid-card-bottom){background:transparent!important}' +
      G + '#scStashMdl .sc-rm-card.sel{outline:2px solid ' + tint + '}' +
      G + tools + '{' + fill(12) + rim + 'border:1px solid rgba(255,255,255,.55)!important}' +
      G + '#scStash .sc-st-clr{background:' + sheen + ',color-mix(in srgb,#d93a40 76%,transparent)!important;border-color:rgba(255,255,255,.35)!important;color:#fff!important}' +
      G + '#scStash .sc-st-clr *{color:#fff!important}' +
      'body.dark[data-sc-modal="glass"] ' + items + ',body.dark[data-sc-modal="glass"] ' + tools + '{border-color:rgba(255,255,255,.26)!important}';
  }

  /* how far a ray shifts through a rounded bevel of glass (index 1.5), t = 0 where the face turns
     flat and 1 at the very rim. The slope of the bevel gives the angle of incidence, Snell's law the
     angle inside, and the difference is the bend. Scaled so the rim is 1 */
  function snell(t) {
    var u = Math.min(.985, t), slope = Math.pow(u, 3) / Math.pow(1 - Math.pow(u, 4), .75);
    var i = Math.atan(slope), bend = Math.tan(i - Math.asin(Math.sin(i) / 1.5));
    return Math.min(1, bend / .85);
  }
  /* displacement map for a rounded rectangle: flat in the middle, bending harder towards the rim */
  function mapFor(w, h, rt, rb) {
    var k = w * h > 500000 ? .6 : 1, cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
    var c = document.createElement('canvas'); c.width = cw; c.height = ch;
    var x = c.getContext('2d'), img = x.createImageData(cw, ch), d = img.data;
    var bezel = Math.min(48, w / 3.2, h / 3.2);
    for (var j = 0; j < ch; j++) for (var i = 0; i < cw; i++) {
      var px = (i + .5) / k - w / 2, py = (j + .5) / k - h / 2;
      var r = Math.min(py < 0 ? rt : rb, w / 2, h / 2);
      var qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r), nx = 0, ny = 0, inside;
      if (qx > 0 && qy > 0) { var len = Math.hypot(qx, qy); nx = qx / len; ny = qy / len; inside = r - len; }
      else if (qx > qy) { nx = 1; inside = r - qx; }
      else { ny = 1; inside = r - qy; }
      var t = 1 - Math.min(1, Math.max(0, inside) / bezel), m = snell(t), o = (j * cw + i) * 4;
      d[o] = 128 - (px < 0 ? -nx : nx) * m * 127;
      d[o + 1] = 128 - (py < 0 ? -ny : ny) * m * 127;
      d[o + 2] = 128; d[o + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    var url = c.toDataURL();
    return { url: url, spec: specFor(w, h, rt, rb), bezel: bezel };
  }
  /* light caught on the curved edge: strongest where the edge faces the light (top left) or faces
     straight away from it, fading along the sides. Full resolution, so the line stays fine */
  function specFor(w, h, rt, rb) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var x = c.getContext('2d'), img = x.createImageData(w, h), d = img.data;
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) {
      var px = i + .5 - w / 2, py = j + .5 - h / 2;
      var r = Math.min(py < 0 ? rt : rb, w / 2, h / 2);
      var qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r), nx = 0, ny = 0, inside;
      if (qx > 0 && qy > 0) { var len = Math.hypot(qx, qy); nx = qx / len; ny = qy / len; inside = r - len; }
      else if (qx > qy) { nx = 1; inside = r - qx; }
      else { ny = 1; inside = r - qy; }
      if (inside < 0 || inside > 14) continue;
      var lit = (px < 0 ? -nx : nx) * -.6 + (py < 0 ? -ny : ny) * -.8;
      var face = Math.pow(Math.abs(lit), 3) * (lit > 0 ? 1 : .7);
      var line = Math.max(0, 1 - inside / 2), glow = Math.pow(1 - inside / 14, 3), o = (j * w + i) * 4;
      d[o] = d[o + 1] = d[o + 2] = 255;
      /* the pane has a back face too: it returns a fainter line, a little further in, on the far side */
      var back = Math.max(0, 1 - Math.abs(inside - 7) / 1.6) * Math.pow(Math.max(0, -lit), 2) * .5;
      d[o + 3] = 255 * Math.min(1, line * (.2 + .8 * face) + glow * face * .28 + back);
    }
    x.putImageData(img, 0, 0);
    return c.toDataURL();
  }
  function filterFor(w, h, rt, rb) {
    var key = [w, h, rt, rb].join('_');
    if (made[key]) return made[key];
    if (!svg) {
      svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('data-undo-ignore', ''); svg.style.cssText = 'position:absolute;pointer-events:none';
      document.body.appendChild(svg);
    }
    var map = mapFor(w, h, rt, rb), f = document.createElementNS(NS, 'filter'), id = 'scGlass' + (++uid);
    var set = function (e, a) { Object.keys(a).forEach(function (n) { e.setAttribute(n, a[n]); }); return e; };
    set(f, { id: id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
    f.appendChild(set(document.createElementNS(NS, 'feImage'), { href: map.url, x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map' }));
    /* dispersion: red, green and blue bend by slightly different amounts, so the rim splits light */
    var add = function (tag, a) { f.appendChild(set(document.createElementNS(NS, tag), a)); };
    [['r', 3.3, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0'], ['g', 3, '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0'], ['b', 2.7, '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0']].forEach(function (c) {
      add('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: Math.round(map.bezel * c[1]), xChannelSelector: 'R', yChannelSelector: 'G', result: 'd' + c[0] });
      add('feColorMatrix', { in: 'd' + c[0], type: 'matrix', values: c[2], result: c[0] });
    });
    add('feBlend', { in: 'r', in2: 'g', mode: 'screen', result: 'rg' });
    add('feBlend', { in: 'rg', in2: 'b', mode: 'screen', result: 'raw' });
    add('feGaussianBlur', { in: 'raw', stdDeviation: .7, result: 'lens' });
    add('feImage', { href: map.spec, x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'spec' });
    add('feBlend', { in: 'spec', in2: 'lens', mode: 'screen' });
    svg.appendChild(f);
    return (made[key] = 'url(#' + id + ')');
  }
  function fit(e) {
    var w = e.offsetWidth, h = e.offsetHeight;
    var wanted = e.classList.contains('smd-glass') || (document.body.getAttribute('data-sc-modal') === 'glass' && !e.classList.contains('smd-pane'));
    if (!CAN_BEND || !wanted || w < 8 || h < 8) { e.style.removeProperty('--sc-refract'); return; }
    var cs = getComputedStyle(e);
    e.style.setProperty('--sc-refract', filterFor(w, h, parseInt(cs.borderTopLeftRadius, 10) || 0, parseInt(cs.borderBottomLeftRadius, 10) || 0));
  }
  /* ResizeObserver also fires when a hidden modal opens, so each box is fitted at its real size */
  function observe(root) {
    if (!ro) ro = new ResizeObserver(function (list) { list.forEach(function (x) { fit(x.target); }); });
    (root || document).querySelectorAll(FIT + ',.smd-glass,#sidebar').forEach(function (e) { ro.observe(e); });
  }
  function refit() { observe(); document.querySelectorAll(FIT + ',.smd-glass,#sidebar').forEach(fit); }
  /* ── bars above the page ── */
  var PLATED = '.top-bar,#viewingTitleBar,.toolbar,#snippetToolbar', chromeRo = null, chromeMo = null, queued = 0;
  function mainEl() { return document.querySelector('#editorContainer .main-content'); }
  function bars() {
    var out = [], m = mainEl();
    for (var e = m && m.previousElementSibling; e; e = e.previousElementSibling)
      if (!e.classList.contains('sc-plate')) out.unshift(e);
    return out;
  }
  function layout() {
    queued = 0;
    var total = 0;
    bars().forEach(function (b) {
      var cs = getComputedStyle(b), shown = cs.display !== 'none' && cs.position !== 'fixed' && cs.position !== 'absolute' && b.offsetHeight > 0;
      b.classList.toggle('sc-chrome-bar', cs.display !== 'none' && cs.position !== 'fixed' && cs.position !== 'absolute');
      if (shown) total += b.offsetHeight + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom);
      if (!b.matches(PLATED)) return;
      b.classList.add('sc-plated');
      var p = b._scPlate;
      if (!p) {
        p = b._scPlate = document.createElement('div');
        p.className = 'sc-plate' + (b.classList.contains('top-bar') ? ' sc-top' : '');
        p.setAttribute('data-undo-ignore', ''); p.setAttribute('aria-hidden', 'true');
        b.parentNode.insertBefore(p, b.parentNode.firstChild);
        if (ro) ro.observe(p);
      }
      p.style.display = shown ? '' : 'none';
      if (!shown) return;
      var r = b.getBoundingClientRect();
      p.style.left = r.left + 'px'; p.style.top = r.top + 'px'; p.style.width = r.width + 'px'; p.style.height = r.height + 'px';
      fit(p);
    });
    var shownBars = bars().filter(function (b) { return b._scPlate && b._scPlate.style.display !== 'none'; });
    bars().forEach(function (b) {
      var first = b === shownBars[0], last = b === shownBars[shownBars.length - 1];
      [b, b._scPlate].forEach(function (e) { if (e) { e.classList.toggle('sc-first', first); e.classList.toggle('sc-last', last); } });
    });
    document.body.style.setProperty('--sc-chrome', total + 'px');
  }
  function later() { if (!queued) queued = requestAnimationFrame(layout); }
  function watchBars() {
    var m = mainEl();
    if (!m) return;
    if (!chromeRo) {
      chromeRo = new ResizeObserver(later);
      chromeMo = new MutationObserver(function (ms) {
        if (ms.some(function (x) { return x.type === 'attributes' || [].some.call(x.addedNodes, function (n) { return n.nodeType === 1 && !n.classList.contains('sc-plate'); }); })) { watchBars(); later(); }
      });
      window.addEventListener('resize', later);
    }
    chromeRo.observe(m.parentNode);
    chromeMo.observe(m.parentNode, { childList: true });
    bars().forEach(function (b) { chromeRo.observe(b); chromeMo.observe(b, { attributes: true, attributeFilter: ['style'] }); });
  }
  function dropBars() {
    if (chromeRo) { chromeRo.disconnect(); chromeMo.disconnect(); window.removeEventListener('resize', later); chromeRo = chromeMo = null; }
    bars().forEach(function (b) { b.classList.remove('sc-chrome-bar', 'sc-plated', 'sc-first', 'sc-last'); if (b._scPlate) { b._scPlate.remove(); b._scPlate = null; } });
    document.body.style.removeProperty('--sc-chrome');
  }
  /* ── everything else ──
     No list to keep up to date: any solid surface that is not the document gets the chosen material, so
     features added later follow the choice by themselves. The fill keeps its own colour, only see-through.
     To keep something solid, give it (or a parent) data-sc-solid */
  var KEEP = '#editorArea,#docTitle,.sc-page,[contenteditable="true"],.page-header,.page-footer,#slidesPageCanvas,#slidesCanvasWrap,.slides-thumb,.pgx-thumb,.c-page-thumb,.scf-thumb,.tbl-preview,.rdms-preview-canvas-wrap,.rdms-doc-preview,.rdms-preview-thumb,.link-preview-box,.olcust-preview-box,.fw-image-preview,.sm-preview-img,.smd-stage,.sc-plate,#toastStack,[data-sc-solid]';
  var SKIP = /^(HTML|BODY|IMG|CANVAS|VIDEO|IFRAME|SVG|PATH|OPTION|OPTGROUP|SCRIPT|STYLE|LINK|BR|HR|PROGRESS)$/i;
  var SMALL = /swatch|colou?r|knob|thumb|track|slider|switch|toggle|progress|(^|[-_ ])(dot|fill|sw)([-_ ]|$)/i;
  var autoMo = null, dirty = [], autoQueued = 0;

  function autoCss() {
    if (document.getElementById('scAutoCss')) return;
    var s = document.createElement('style'); s.id = 'scAutoCss';
    s.textContent = 'body[data-sc-modal] [data-sc-auto][data-sc-auto]{background-color:var(--sc-auto)!important}' +
      'body[data-sc-modal="blur"] [data-sc-auto="float"][data-sc-auto]{-webkit-backdrop-filter:blur(22px) saturate(1.4);backdrop-filter:blur(22px) saturate(1.4)}' +
      'body[data-sc-modal="glass"] [data-sc-auto="float"][data-sc-auto]{-webkit-backdrop-filter:blur(8px) saturate(1.8);backdrop-filter:blur(8px) saturate(1.8)}';
    document.head.appendChild(s);
  }
  function seeThrough(e) {
    if (SKIP.test(e.nodeName) || e.ownerSVGElement || e.closest(KEEP)) return null;
    if (e.matches('input[type="checkbox"],input[type="radio"],input[type="range"],input[type="color"]')) return null;
    if (e.style.backgroundColor && !e.firstElementChild && !e.textContent.trim()) return null;   // a colour swatch
    var w = e.offsetWidth, h = e.offsetHeight;
    if (w < 24 || h < 20 || SMALL.test((e.getAttribute('class') || '') + ' ' + e.id)) return null;
    var cs = getComputedStyle(e);
    if (cs.backgroundImage !== 'none') return null;
    var m = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/.exec(cs.backgroundColor);
    if (!m || (m[4] !== undefined && +m[4] < .85)) return null;                     // already see-through
    var lo = Math.min(m[1], m[2], m[3]), hi = Math.max(m[1], m[2], m[3]);
    var tinted = hi - lo > 60;                                                      // accent and danger colours stay strong
    var pos = cs.position, float = pos === 'fixed' || pos === 'absolute';
    /* a blur would trap fixed menus inside the element, so only add it where there are none */
    if (float && [].some.call(e.querySelectorAll('*'), function (c) { return getComputedStyle(c).position === 'fixed'; })) float = false;
    var a = tinted ? .78 : float ? .68 : pos === 'sticky' ? .82 : document.body.classList.contains('dark') ? .3 : .4;
    return { kind: float ? 'float' : 'flat', colour: 'rgba(' + m[1] + ',' + m[2] + ',' + m[3] + ',' + a + ')' };
  }
  function sweep() {
    autoQueued = 0;
    if (!autoMo) return;
    var list = [], seen = new Set();
    dirty.splice(0).forEach(function (d) {
      if (!d.node.isConnected) return;
      var add = function (e) { if (!seen.has(e)) { seen.add(e); list.push(e); } };
      add(d.node);
      if (d.deep) [].forEach.call(d.node.querySelectorAll('*'), add);
    });
    if (!list.length) return;
    /* read the colours as they are without this pass, with transitions held still */
    var still = document.createElement('style');
    still.textContent = '*,*::before,*::after{transition:none!important}';
    document.head.appendChild(still);
    list.forEach(function (e) { if (e.hasAttribute('data-sc-auto')) e.removeAttribute('data-sc-auto'); });
    var found = list.map(seeThrough);
    list.forEach(function (e, i) {
      var f = found[i];
      if (!f) return;
      e.style.setProperty('--sc-auto', f.colour);
      e.setAttribute('data-sc-auto', f.kind);
    });
    void document.body.offsetWidth;
    still.remove();
    autoMo.takeRecords();   // our own style writes are not changes to react to
  }
  function mark(node, deep) {
    if (node.nodeType !== 1 || (node !== document.body && node.closest(KEEP))) return;
    dirty.push({ node: node, deep: deep });
    if (!autoQueued) autoQueued = setTimeout(sweep, 60);
  }
  function autoStart() {
    autoCss();
    if (!autoMo) {
      autoMo = new MutationObserver(function (ms) {
        ms.forEach(function (m) {
          if (m.type === 'childList') [].forEach.call(m.addedNodes, function (n) { mark(n, true); });
          else mark(m.target, m.attributeName !== 'style');     // opening or selecting changes what is inside too
        });
      });
      autoMo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'open', 'hidden'] });
    }
    mark(document.body, true);
  }
  function autoStop() {
    if (autoMo) { autoMo.disconnect(); autoMo = null; }
    dirty.length = 0;
    document.querySelectorAll('[data-sc-auto]').forEach(function (e) { e.removeAttribute('data-sc-auto'); e.style.removeProperty('--sc-auto'); });
  }
  function sync() {
    if (!document.body) return;
    var v = active();
    if (v === 'default') document.body.removeAttribute('data-sc-modal');
    else { style(); document.body.setAttribute('data-sc-modal', v); }
    if (v === 'default') dropBars(); else { watchBars(); layout(); }
    if (v === 'default') autoStop(); else autoStart();
    if (v !== 'glass') { if (mo) { mo.disconnect(); mo = null; } document.querySelectorAll(FIT).forEach(fit); return; }
    refit();
    if (!mo) {
      /* modals and panels that are created later */
      mo = new MutationObserver(function (ms) {
        if (ms.some(function (m) { return [].some.call(m.addedNodes, function (n) { return n.nodeType === 1 && (n.matches(FIT) || n.querySelector(FIT)); }); })) observe();
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }
  }
  /* a touch sends light spreading through the pane. It is drawn over the pane, never inside it */
  function ripple(e) {
    if (document.body.getAttribute('data-sc-modal') !== 'glass' || !e.target.closest) return;
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var bar = e.target.closest('.sc-plated');
    var box = bar ? bar._scPlate : e.target.closest(FIT);
    if (!box || !box.animate) return;
    var r = box.getBoundingClientRect(), clip = document.createElement('div'), dot = document.createElement('div');
    clip.setAttribute('data-undo-ignore', ''); clip.setAttribute('aria-hidden', 'true');
    clip.style.cssText = 'position:fixed;overflow:hidden;pointer-events:none;z-index:2147483000;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px;border-radius:' + getComputedStyle(box).borderRadius;
    dot.style.cssText = 'position:absolute;width:220px;height:220px;border-radius:50%;left:' + (e.clientX - r.left - 110) + 'px;top:' + (e.clientY - r.top - 110) + 'px;background:radial-gradient(circle,rgba(255,255,255,.42),rgba(255,255,255,.16) 40%,transparent 70%)';
    clip.appendChild(dot); document.body.appendChild(clip);
    var a = dot.animate([{ transform: 'scale(.15)', opacity: 1 }, { transform: 'scale(1.5)', opacity: 0 }], { duration: 550, easing: 'cubic-bezier(.2,.7,.3,1)' });
    a.onfinish = a.oncancel = function () { clip.remove(); };
  }
  document.addEventListener('pointerdown', ripple, { passive: true });
  if (reduced.addEventListener) reduced.addEventListener('change', sync);

  function card(s) {
    var on = s.id === chosen();
    return '<button type="button" class="stg-card' + (on ? ' on' : '') + '" data-id="' + s.id + '" aria-pressed="' + on + '"><span class="stg-tick"><span class="material-symbols-outlined">check</span></span><span class="smd-stage"><span class="smd-pane smd-' + s.id + '"></span></span><span class="stg-meta"><b>' + s.name + '</b><small>' + s.sub + '</small></span></button>';
  }
  function render() {
    var box = panel.querySelector('.stg-scroll');
    var found = LIST.filter(function (s) { return (s.name + ' ' + s.sub).toLowerCase().indexOf(q) >= 0; });
    box.innerHTML = found.length ? '<div class="stg-grid">' + found.map(card).join('') + '</div>' : '<div class="stg-msg">No modal styles match.</div>';
    refit();
  }
  function build() {
    if (panel) return;
    if (window.SCToggles) SCToggles.css();   // same shell as the Toggles panel
    style();
    panel = document.createElement('div'); panel.id = 'scModalsPanel';
    panel.innerHTML = '<div class="stg-box" role="dialog" aria-label="Modals"><div class="stp-body" style="padding-bottom:12px"><div class="stp-head"><button class="stp-x" style="margin:0" data-a="back" aria-label="Back"><span class="material-symbols-outlined">arrow_back</span></button>Modals<button class="stp-x" data-a="close" aria-label="Close"><span class="material-symbols-outlined">close</span></button></div><input class="stg-q" type="search" placeholder="Search modal styles" autocomplete="off"></div><div class="stg-scroll"></div></div>';
    panel.addEventListener('mousedown', function (e) { if (e.target === panel) close(); });
    panel.addEventListener('click', function (e) {
      var a = e.target.closest('[data-a]');
      if (a) { close(); if (a.dataset.a === 'back') setTimeout(SCTheme.open, 230); return; }
      var k = e.target.closest('.stg-card');
      if (!k) return;
      SCTheme.setModalStyle(k.dataset.id); render();
      if (typeof showToast === 'function') showToast('Modals: ' + label(), 'info');
    });
    panel.querySelector('.stg-q').addEventListener('input', function (e) { q = e.target.value.trim().toLowerCase(); render(); });
    document.body.appendChild(panel);
  }
  function open() {
    if (!verified()) return;
    SCTheme.close(); build(); q = ''; panel.querySelector('.stg-q').value = '';
    panel.classList.add('open'); render();
    requestAnimationFrame(function () { requestAnimationFrame(function () { panel.classList.add('vis'); }); });
  }
  function close() {
    if (!panel || !panel.classList.contains('open')) return;
    panel.classList.remove('vis'); setTimeout(function () { panel.classList.remove('open'); }, 200);
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sync); else sync();
  return { open: open, close: close, sync: sync, label: label };
})();
