// Copies the Oryn web files into mobile/www so the APK works offline.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '../..');
const out = path.resolve(__dirname, '../www');
const skip = new Set(['.git', '.github', 'mobile', 'archive']);

// Assets are already inside the APK, so the service worker is switched off.
const native = fs.readFileSync(path.resolve(__dirname, '../native.js'), 'utf8');
const head = '<script>try{delete Navigator.prototype.serviceWorker}catch(e){}\n' + native + '</script>';

function copy(from, to) {
  if (fs.statSync(from).isDirectory()) {
    fs.mkdirSync(to, { recursive: true });
    for (const name of fs.readdirSync(from)) {
      if (from === root && skip.has(name)) continue;
      copy(path.join(from, name), path.join(to, name));
    }
  } else if (from.endsWith('.apk')) {
    return;
  } else if (from.endsWith('.html')) {
    const html = fs.readFileSync(from, 'utf8');
    fs.writeFileSync(to, html.replace(/<head[^>]*>/i, m => m + head));
  } else {
    fs.copyFileSync(from, to);
  }
}

fs.rmSync(out, { recursive: true, force: true });
copy(root, out);
// The app opens straight into app.html, not the website landing page.
fs.copyFileSync(path.join(out, 'app.html'), path.join(out, 'index.html'));
fs.copyFileSync(path.resolve(__dirname, '../native.js'), path.join(out, 'native.js'));
console.log('Built', out);
