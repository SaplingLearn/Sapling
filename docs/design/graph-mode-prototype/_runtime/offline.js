/* Serve React, ReactDOM and Babel from this folder instead of unpkg, so the prototype plays offline. */
window.__resources = Object.assign(window.__resources || {}, {
  "https://unpkg.com/react@18.3.1/umd/react.production.min.js": "./_runtime/react.js",
  "https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js": "./_runtime/react-dom.js",
  "https://unpkg.com/@babel/standalone@7.29.0/babel.min.js": "./_runtime/babel.min.js"
});
