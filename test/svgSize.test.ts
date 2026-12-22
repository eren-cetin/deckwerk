import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { importAsset } from '../src/main/deckStore.js';
import { svgIntrinsicSize } from '../src/shared/svgSize.js';

describe('the size an SVG states for itself', () => {
  it('reads width and height, with or without units', () => {
    expect(svgIntrinsicSize('<svg width="2322px" height="304px" version="1.1">')).toEqual({ width: 2322, height: 304 });
    expect(svgIntrinsicSize('<svg width="1560" height="400" viewBox="0 0 10 10">')).toEqual({ width: 1560, height: 400 });
    expect(svgIntrinsicSize("<svg width='1in' height='72pt'>")).toEqual({ width: 96, height: 96 });
  });

  it('falls back to the viewBox, keeping its aspect ratio', () => {
    expect(svgIntrinsicSize('<svg viewBox="0 0 800 200">')).toEqual({ width: 800, height: 200 });
    expect(svgIntrinsicSize('<svg width="100%" height="100%" viewBox="0,0,800,200">')).toEqual({ width: 800, height: 200 });
    expect(svgIntrinsicSize('<svg width="400" viewBox="0 0 800 200">')).toEqual({ width: 400, height: 100 });
  });

  it('skips the prolog and says null when no size is stated', () => {
    expect(svgIntrinsicSize('<?xml version="1.0"?>\n<!DOCTYPE svg>\n<svg width="5" height="7">')).toEqual({ width: 5, height: 7 });
    expect(svgIntrinsicSize('<svg xmlns="http://www.w3.org/2000/svg">')).toBeNull();
    expect(svgIntrinsicSize('not an svg')).toBeNull();
  });
});

describe('importing an SVG', () => {
  let dir = '';

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = '';
  });

  // BUG (fixed): ffprobe reports 0 × 0 for an SVG, and a pasted drawing was
  // placed with no area: invisible and impossible to select.
  it('reports the drawing\'s own size, never zero', async () => {
    dir = await mkdtemp(join(tmpdir(), 'deckwerk-svg-size-'));
    const source = join(dir, 'Figure.svg');
    await writeFile(source, '<svg xmlns="http://www.w3.org/2000/svg" width="2322px" height="304px"><rect width="10" height="10"/></svg>');
    const asset = await importAsset(join(dir, 'deck'), source);
    expect(asset.src).toMatch(/^assets\/Figure\.[0-9a-f]+\.svg$/);
    expect(asset).toMatchObject({ kind: 'image', width: 2322, height: 304 });
  });
});
