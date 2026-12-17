'use strict';
// Browser libraries served from node_modules (PLAN.md "Visualization templates"). Plotly's strict build runs under the
// CSP of http.js (no unsafe-eval), and no CDN is called. The sign-in gate covers /vendor/ like every other path.
//
// Self-test: node routes-vendor.js --selftest
const PLOTLY_FILE = require.resolve('plotly.js-strict-dist-min');

function register(app) {
  app.get('/vendor/plotly.js', (req, res, next) => {
    // private: kept by the signed-in browser only; the file changes only when the pinned version does
    res.sendFile(PLOTLY_FILE, { headers: { 'Cache-Control': 'private, max-age=86400' }, cacheControl: false, dotfiles: 'allow' }, err => { if (err) next(err); });
  });
}

module.exports = { register, PLOTLY_FILE };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert'), fs = require('fs');
  const pkg = require('./package.json').dependencies['plotly.js-strict-dist-min'];
  assert.ok(/^\d+\.\d+\.\d+$/.test(pkg), 'the Plotly version is pinned');
  assert.ok(fs.readFileSync(PLOTLY_FILE, 'utf8').includes('v' + pkg));
  console.log('routes-vendor self-test passed');
}
