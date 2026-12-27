(function(){var R=new Set(["map", "location_on", "open_with", "close", "expand_more", "chevron_left", "chevron_right", "add", "remove", "check", "delete", "delete_forever", "delete_sweep", "search", "zoom_in", "push_pin", "edit", "draw", "auto_fix_high", "auto_awesome", "download", "upload", "upload_file", "note_add", "description", "text_snippet", "picture_as_pdf", "check_circle", "add_circle", "cancel", "block", "info", "warning", "play_circle", "image", "link", "refresh", "tune", "cloud", "cloud_upload", "cloud_off", "view_carousel", "article", "format_bold", "format_italic", "format_underlined", "strikethrough_s", "format_align_left", "format_align_center", "format_align_right", "format_align_justify", "format_list_bulleted", "format_list_numbered", "text_fields", "title", "table", "translate", "my_location", "lock", "lock_open", "category", "visibility", "spellcheck", "content_paste", "content_copy", "content_cut", "groups", "person", "undo", "redo", "format_clear", "functions", "more_horiz", "more_vert", "print", "save", "palette", "menu", "arrow_back", "play_arrow", "pause", "schedule", "history", "open_in_new", "dark_mode", "code", "select_all", "find_replace", "highlight", "close_fullscreen", "progress_activity", "slideshow", "add_box", "logout", "chat", "south", "vertical_align_top", "vertical_align_bottom", "grid_view", "smartphone", "align_flex_start", "align_flex_end", "bar_chart", "border_top", "border_bottom", "cancel_presentation", "crop", "drive_file_move", "dynamic_form", "eco", "electric_bolt", "extension", "format_color_text", "format_indent_increase", "format_indent_decrease", "format_size", "ink_eraser", "interests", "layers_clear", "library_add", "playlist_add", "verified", "view_agenda", "widgets", "arrow_drop_down_circle", "calendar_month", "check_box", "checklist", "notes", "paid", "percent", "radio_button_checked", "short_text", "smart_button", "tag", "unfold_more", "password", "error", "light_mode", "link_off", "keep", "horizontal_rule", "arrow_back_ios", "rotate_right", "edit_document", "edit_note", "post_add", "pageview", "add_photo_alternate", "photo_library", "unfold_less", "fit_screen", "center_focus_strong", "adjust", "ink_highlighter", "emoji_symbols", "flare", "preview", "cloud_sync", "list","brush"]);var S='.dwi,.material-symbols-outlined,.rec-search-icon';function ic(e){var t=(e.textContent||'').trim();if(R.has(t)){if(e.getAttribute('data-dwi')!==t)e.setAttribute('data-dwi',t)}else if(e.hasAttribute('data-dwi'))e.removeAttribute('data-dwi')}function scan(n){if(n.nodeType===3){var p=n.parentElement;if(p&&p.matches(S))ic(p);return}if(n.nodeType!==1)return;if(n.matches(S))ic(n);n.querySelectorAll(S).forEach(ic)}new MutationObserver(function(ms){for(var i=0;i<ms.length;i++){var m=ms[i];if(m.type==='characterData'){var p=m.target.parentElement;if(p&&p.matches(S))ic(p)}else{m.addedNodes.forEach(scan);if(m.target.matches&&m.target.matches(S))ic(m.target)}}}).observe(document.documentElement,{childList:true,subtree:true,characterData:true});window.DWI={register:function(n,d){R.add(n)},has:function(n){return R.has(n)}}})();
try{window.DWI&&DWI.register('mindmap')}catch(e){}
try{window.DWI&&DWI.register('graph')}catch(e){}
try{window.DWI&&DWI.register('qrcode')}catch(e){}
try{window.DWI&&DWI.register('esign')}catch(e){}
try{if(window.DWI)["add_column_right", "add_column_left", "add_row_below", "add_row_above", "arrow_upward", "arrow_downward", "arrow_forward", "aspect_ratio", "badge", "calculate", "compress", "data_object", "drag_indicator", "fullscreen", "grid_on", "height", "help", "hourglass_top", "import_export", "inventory_2", "keep_off", "layers", "layers_clear", "left_panel_close", "match_case", "move_to_inbox", "qr_code", "restart_alt", "restore_from_trash", "rule", "settings", "shapes", "show_chart", "sticky_note_2", "straighten", "summarize", "superscript", "swap_horiz", "swap_vert", "timer", "touch_app", "forum", "calendar_today", "flag", "fingerprint", "analytics", "database", "auto_stories", "dashboard_customize", "font_download", "abc"].forEach(function(n){DWI.register(n)})}catch(e){}
window.DWI&&DWI.register('videocam')
window.DWI&&DWI.register('audiotrack')

window.DWI&&['mic','volume_up'].forEach(function(n){DWI.register(n)});
window.DWI&&['repeat','square_foot'].forEach(function(n){DWI.register(n)});
window.DWI&&['toggle_on','fullscreen_exit'].forEach(function(n){DWI.register(n)});
window.DWI&&['public','visibility_off'].forEach(function(n){DWI.register(n)});
window.DWI&&['ads_click','bolt'].forEach(function(n){DWI.register(n)});
window.DWI&&['circle','crop_square'].forEach(function(n){DWI.register(n)});
window.DWI&&['desktop_windows','emoji_emotions'].forEach(function(n){DWI.register(n)});
window.DWI&&['fiber_manual_record','key'].forEach(function(n){DWI.register(n)});
window.DWI&&['keyboard','keyboard_arrow_down'].forEach(function(n){DWI.register(n)});
window.DWI&&['keyboard_arrow_up','looks_3'].forEach(function(n){DWI.register(n)});
window.DWI&&['menu_open','mouse'].forEach(function(n){DWI.register(n)});
window.DWI&&['movie','near_me'].forEach(function(n){DWI.register(n)});
window.DWI&&['photo_size_select_large','picture_in_picture'].forEach(function(n){DWI.register(n)});
window.DWI&&['send','smart_toy'].forEach(function(n){DWI.register(n)});
window.DWI&&['speed','sync'].forEach(function(n){DWI.register(n)});
window.DWI&&['verified_user','front_hand'].forEach(function(n){DWI.register(n)});
window.DWI&&['back_hand','pan_tool'].forEach(function(n){DWI.register(n)});
window.DWI&&DWI.register('stop_circle');
window.DWI&&['subscript','toggle_off'].forEach(function(n){DWI.register(n)});

window.DWI&&DWI.register('signpost');
