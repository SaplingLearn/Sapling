/* Lets this project's pages open straight from a folder. It does nothing on a web server. */
(function () {
  if (location.protocol !== 'file:') return;
  var me = document.currentScript, dir = me.src.replace(/[^/]*$/, ''), root = new URL('../', dir).href, reads = Object.create(null);
  var TYPES = { html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', svg: 'image/svg+xml', xml: 'text/xml', csv: 'text/csv' };
  var pathOf = function (v) {
    var u;
    try { u = new URL(String(v), document.baseURI).href.split(/[?#]/)[0]; } catch (e) { return null; }
    return u.indexOf(root) === 0 && /\.(html?|m?js|jsx|tsx?|jsonc?|jsonl|ndjson|geojson|topojson|csv|tsv|xml|ya?ml|svg|md|txt|css|gltf|glsl|frag|vert)$/i.test(u) ? u.slice(root.length) : null;
  };
  var read = function (path) {
    return reads[path] || (reads[path] = new Promise(function (done) {
      var s = document.createElement('script');
      s.onload = s.onerror = function () { s.remove(); done(s.fileData === undefined ? null : new Blob([s.fileData], { type: TYPES[path.split('.').pop().toLowerCase()] || 'text/plain' })); };
      s.charset = 'utf-8';
      s.fileKey = me.getAttribute('data-key');
      s.src = dir + 'files/' + path + '.js';
      document.head.appendChild(s);
    }));
  };

  var nativeFetch = window.fetch;
  window.fetch = function (input, init) {
    var req = input instanceof Request, method = String((init && init.method) || (req && input.method) || 'GET').toUpperCase(), path = method === 'GET' || method === 'HEAD' ? pathOf(req ? input.url : input) : null;
    if (path === null) return nativeFetch.apply(window, arguments);
    return read(path).then(function (blob) { return blob ? new Response(method === 'HEAD' ? null : blob, { headers: { 'content-type': blob.type } }) : new Response('', { status: 404 }); });
  };
  var open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send, asked = new WeakMap();
  XMLHttpRequest.prototype.open = function (method, url, async) { asked.set(this, /^get$/i.test(method) && async !== false ? pathOf(url) : null); return open.apply(this, arguments); };
  var abort = XMLHttpRequest.prototype.abort;
  XMLHttpRequest.prototype.abort = function () { asked.delete(this); return abort.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () {
    var x = this, path = asked.get(x);
    if (!path) return send.apply(x, arguments);
    read(path).then(function (blob) { if (asked.get(x) !== path || x.readyState !== 1) return; if (blob) open.call(x, 'GET', URL.createObjectURL(blob), true); send.call(x); });
  };

  var fileOf = function (lib) { return dir + (lib === 'babel' ? 'babel.min' : lib) + '.js'; };
  var local = function (s) {
    var src = s.getAttribute('src') || '', m = /^(?:https:)?\/\/(?:(?:unpkg\.com|cdn\.jsdelivr\.net\/npm)\/(react|react-dom)@\^?18(?:\.[\dx]+){0,2}|cdnjs\.cloudflare\.com\/ajax\/libs\/(react|react-dom)\/18\.\d+\.\d+)\/umd\/\1\2\.(?:development|production)(?:\.min)?\.js$/.exec(src);
    var lib = m ? m[1] || m[2] : true && /^(?:https:)?\/\/(?:(?:unpkg\.com|cdn\.jsdelivr\.net\/npm)\/@babel\/standalone(?:@\^?7(?:\.[\dx]+){0,2})?(?:\/babel(?:\.min)?\.js)?|cdnjs\.cloudflare\.com\/ajax\/libs\/babel-standalone\/7\.\d+\.\d+\/babel(?:\.min)?\.js)$/.test(src) ? 'babel' : null;
    if (lib === null) return null;
    s.removeAttribute('integrity');
    s.removeAttribute('crossorigin');
    s.setAttribute('src', fileOf(lib));
    return lib;
  };
  /* each library in the markup loads from here first and keeps its global (window.React), so a later copy from the page's own tag changes nothing: Firefox reads a tag's address before an observer can change it */
  var spare = [], early = {}, NAMES = { react: 'React', 'react-dom': 'ReactDOM', babel: 'Babel' };
  (me.getAttribute('data-libraries') || '').split(' ').forEach(function (lib) {
    var kept;
    if (!NAMES[lib] || (lib === 'babel' && !true)) return;
    Object.defineProperty(window, NAMES[lib], { configurable: true, get: function () { return kept; }, set: function (v) { if (kept) spare.push(v); else kept = early[lib] = v; } });
    document.write('<script src="' + fileOf(lib) + '"><' + '/script>');
  });
  /* a tag whose library is here already is switched off, unless the page waits for it to load */
  new MutationObserver(function (records) { records.forEach(function (r) { r.addedNodes.forEach(function (n) { if (n.localName === 'script' && early[local(n)] && !n.hasAttribute('onload')) n.type = 'text/plain'; }); }); }).observe(document, { childList: true, subtree: true });
  /* a script that code adds starts loading at once, before the observer sees it */
  [[Node.prototype, 'appendChild insertBefore replaceChild'], [Element.prototype, 'append prepend before after replaceWith replaceChildren insertAdjacentElement']].forEach(function (p) {
    p[1].split(' ').forEach(function (m) {
      var native = p[0][m];
      if (native) p[0][m] = function () { Array.prototype.forEach.call(arguments, function (n) { if (n && n.localName === 'script' && !n.isConnected) local(n); }); return native.apply(this, arguments); };
    });
  });
  window.addEventListener('DOMContentLoaded', function () {
    spare.forEach(function (lib) { if (lib && lib.disableScriptTags) lib.disableScriptTags(); });
    var plugins = window.Babel && /^7\./.test(window.Babel.version) && window.Babel.availablePlugins;
    if (!plugins) return;
    var kept = [plugins['transform-class-properties'] ? 'transform-class-properties' : 'proposal-class-properties', 'transform-flow-strip-types'].filter(function (p) { return plugins[p]; }).join(',');
    var plain = function (preset) { return /^(react|flow|typescript|es2016|es2017|)$/.test(preset.trim()); };
    for (var s = document.querySelectorAll('script[data-presets]:not([data-plugins])'), i = 0; kept && i < s.length; i += 1) {
      if (/^text\/(babel|jsx)$/.test(s[i].type.split(';')[0]) && s[i].getAttribute('data-presets').split(',').every(plain)) s[i].setAttribute('data-plugins', kept);
    }
  });
})();
