'use strict';
// Pure-JavaScript stand-in for the optional native `bufferutil` add-on, for
// the bundled bridge (vite.bridge.config.ts aliases it here). Bundling cannot
// include a native add-on, and Vite's empty placeholder for a missing
// optional dependency makes `ws` call `bufferutil.mask` on undefined the
// first time it sends a frame of 48 bytes or more. These are the same loops
// `ws` falls back to without the add-on.

/** XOR `length` bytes of `source` with the 4-byte `mask` into `output` at `offset`. */
function mask(source, maskBytes, output, offset, length) {
  for (let i = 0; i < length; i++) output[offset + i] = source[i] ^ maskBytes[i & 3];
}

/** XOR `buffer` with the 4-byte `mask`, in place. */
function unmask(buffer, maskBytes) {
  for (let i = 0; i < buffer.length; i++) buffer[i] ^= maskBytes[i & 3];
}

module.exports = { mask, unmask };
