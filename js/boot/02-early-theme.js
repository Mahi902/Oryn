(function(){
  var m = document.cookie.split('; ').find(function(r){return r.startsWith('toolsuite_theme=');});
  if (m && m.split('=')[1] === 'dark') {
    document.documentElement.classList.add('dark');
  }
})();
