'use strict';
const path = require('node:path');
const fs = require('node:fs');
// The entire installed extension lives outside ASAR so Chrome can load it.
// The bridge and file installer must read exactly the same manifest/public key.
const bundle = process.versions.electron && require('electron').app.isPackaged
  ? path.join(process.resourcesPath, 'chrome-extension')
  : path.join(__dirname, '../extensions/chrome');
const manifest = JSON.parse(fs.readFileSync(path.join(bundle, 'manifest.json'), 'utf8'));
module.exports = { bundle, manifest };
