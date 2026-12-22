// Android-only behaviour. Injected into every page of the APK by build-www.js.
(function () {
  const cap = window.Capacitor || (window.top && window.top.Capacitor);
  if (!cap || !cap.isNativePlatform()) return;
  const { App, Filesystem, Share } = cap.Plugins;

  // Back button: go back a step, leave the app only from the first screen.
  if (window === window.top) {
    App.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack) history.back(); else App.exitApp();
    });
  }

  // The WebView ignores <a download>, so write the file and open the share sheet.
  const toBase64 = blob => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result.slice(r.result.indexOf(',') + 1));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });

  async function save(blobPromise, name) {
    try {
      const data = await toBase64(await blobPromise);
      const { uri } = await Filesystem.writeFile({
        path: name.replace(/[\\/:*?"<>|]/g, '_'), data, directory: 'CACHE'
      });
      await Share.share({ title: name, files: [uri] });
    } catch (e) {
      if (!/cancel/i.test(e && e.message)) alert('Could not save ' + name + ': ' + e.message);
    }
  }

  function handle(a) {
    if (!a || !a.hasAttribute('download') || !/^(blob|data):/.test(a.href)) return false;
    // fetch starts now, before the page can revoke the blob URL.
    save(fetch(a.href).then(r => r.blob()), a.download || 'oryn-file');
    return true;
  }

  // Links created in code and clicked without being on the page.
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!handle(this)) click.call(this);
  };
  // Links the user taps (or that receive a dispatched click).
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a');
    if (handle(a)) e.preventDefault();
  }, true);
})();
