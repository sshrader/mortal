'use strict';
// Mortal's icon (apple-touch-icon and favicon.ico): a star-and-stripes shield, pre-rendered into assets/.
const fs = require('fs'), path = require('path');
const cache = new Map();
function brandPng(size) {
  size = size >= 128 ? 180 : 64;
  if (!cache.has(size)) cache.set(size, fs.readFileSync(path.join(__dirname, 'assets', 'icon-' + size + '.png')));
  return cache.get(size);
}
module.exports = { brandPng };
