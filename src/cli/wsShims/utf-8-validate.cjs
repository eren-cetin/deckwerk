'use strict';
// Pure-JavaScript stand-in for the optional native `utf-8-validate` add-on,
// for the bundled bridge; see bufferutil.cjs beside it. Node's own check.
const { isUtf8 } = require('node:buffer');

module.exports = function isValidUTF8(buffer) {
  return isUtf8(buffer);
};
