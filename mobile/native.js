// Native behaviour for the Android app. Injected into every page by build-www.js.
(function () {
  var cap = window.Capacitor;
  try { cap = cap || window.top.Capacitor; } catch (e) {}
  if (!cap || !cap.isNativePlatform()) return;
  var P = cap.Plugins;

  // Android Back: go back inside Oryn, leave the app only from the first screen.
  if (window === window.top) {
    P.App.addListener('backButton', function (e) {
      if (e.canGoBack) history.back(); else P.App.exitApp();
    });
  }

  // WebView ignores <a download> for blob/data URLs, so hand the file to the share sheet.
  function save(a) {
    var name = (a.getAttribute('download') || 'oryn-file').replace(/[\\/:*?"<>|]/g, '_');
    fetch(a.href)
      .then(function (r) { return r.blob(); })
      .then(function (blob) {
        return new Promise(function (ok, no) {
          var reader = new FileReader();
          reader.onload = function () { ok(reader.result.split(',')[1]); };
          reader.onerror = no;
          reader.readAsDataURL(blob);
        });
      })
      .then(function (data) {
        return P.Filesystem.writeFile({ path: name, data: data, directory: 'CACHE' });
      })
      .then(function (file) {
        return P.Share.share({ title: name, files: [file.uri] })
          .catch(function () {}); // user closed the share sheet
      })
      .catch(function (err) { alert('Could not save ' + name + ': ' + (err.message || err)); });
  }
  function isFile(a) {
    return a && a.hasAttribute('download') && /^(blob|data):/.test(a.href);
  }

  // Scripted a.click() on a link that may not be in the page.
  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (isFile(this)) save(this); else click.call(this);
  };
  // Taps and dispatched click events.
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a');
    if (isFile(a)) { e.preventDefault(); save(a); }
  }, true);
  var dispatch = HTMLAnchorElement.prototype.dispatchEvent;
  HTMLAnchorElement.prototype.dispatchEvent = function (ev) {
    if (ev.type === 'click' && !this.isConnected && isFile(this)) { save(this); return false; }
    return dispatch.call(this, ev);
  };
})();
