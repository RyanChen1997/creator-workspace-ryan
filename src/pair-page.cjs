'use strict';
const { createHash } = require('node:crypto');
const { bundle, manifest: { key } } = require('./extension-bundle.cjs');
const extensionId = createHash('sha256')
  .update(Buffer.from(key, 'base64'))
  .digest('hex')
  .slice(0, 32)
  .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
// Fixed assets only; never resolve request paths on disk or embed a pairing grant.
const { readFileSync } = require('node:fs'),
  { join } = require('node:path');
const asset = (name) => readFileSync(join(__dirname, name), 'utf8');
const assets = new Map([
  [
    '/pair',
    [
      'text/html',
      asset('pairing/index.html').replace('EXTENSION_ID', extensionId),
    ],
  ],
  ['/pair.js', ['application/javascript', asset('pairing/page.js')]],
  ['/install.css', ['text/css', asset('pairing/install.css')]],
  ['/pair.css', ['text/css', readFileSync(join(bundle, 'pair.css'), 'utf8')]],
]);
function servePair(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  );
  if (
    req.headers.host !== `127.0.0.1:${req.socket.localPort}` ||
    req.method !== 'GET' ||
    !assets.has(req.url)
  ) {
    res.writeHead(404);
    return res.end();
  }
  const [type, body] = assets.get(req.url);
  res.setHeader('Content-Type', type + '; charset=utf-8');
  res.end(body);
}
module.exports = { servePair, extensionId };
