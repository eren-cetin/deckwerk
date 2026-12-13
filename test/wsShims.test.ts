import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';

/**
 * The bundled bridge (`deckwerk-connect.mjs`) cannot carry `ws`'s optional
 * native add-ons, so vite.bridge.config.ts aliases them to these pure-JS
 * stand-ins. Vite's own placeholder for a missing optional dependency is an
 * empty object, which crashed the bridge on its first WebSocket frame of 48
 * bytes or more. They must compute exactly what the add-ons do.
 */

const require = createRequire(import.meta.url);
const bufferutil = require('../src/cli/wsShims/bufferutil.cjs') as {
  mask: (source: Buffer, mask: Buffer, output: Buffer, offset: number, length: number) => void;
  unmask: (buffer: Buffer, mask: Buffer) => void;
};
const isValidUTF8 = require('../src/cli/wsShims/utf-8-validate.cjs') as (buffer: Buffer) => boolean;

describe('ws add-on stand-ins for the bundled bridge', () => {
  it('masks into the output at an offset and unmasks back, for frames of any size', () => {
    for (const length of [0, 1, 47, 48, 4096, 70_000]) {
      const source = randomBytes(length);
      const key = randomBytes(4);
      const output = Buffer.alloc(length + 6);
      bufferutil.mask(source, key, output, 6, length);
      for (let i = 0; i < length; i++) expect(output[6 + i]).toBe(source[i] ^ key[i & 3]);
      const frame = output.subarray(6);
      bufferutil.unmask(frame, key);
      expect(frame.equals(source)).toBe(true);
    }
  });

  it('validates UTF-8 the way utf-8-validate does', () => {
    expect(isValidUTF8(Buffer.from('héllo, ✓ wörld '.repeat(10)))).toBe(true);
    expect(isValidUTF8(Buffer.from([0xc3, 0x28]))).toBe(false);
    expect(isValidUTF8(Buffer.alloc(0))).toBe(true);
  });
});
