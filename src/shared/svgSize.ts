/**
 * The size an SVG file draws at on its own, read from its root element.
 *
 * ffprobe reports 0 × 0 for an SVG, and an importer that believed it placed
 * a picture with no area: invisible, and impossible to click. Keep this
 * module DOM-free; the main process and the collaboration server use it.
 */

/** CSS px per unit, for the absolute lengths an SVG's width and height use. */
const PX_PER_UNIT: Record<string, number> = {
  '': 1, px: 1, pt: 96 / 72, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6,
};

/** An absolute length in CSS px, or null for a relative one (`%`, `em`) or none. */
function lengthPx(value: string | undefined): number | null {
  const match = /^\s*([+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z]*)\s*$/i.exec(value ?? '');
  const perUnit = match ? PX_PER_UNIT[match[2].toLowerCase()] : undefined;
  if (!match || perUnit === undefined) return null;

  const px = Number(match[1]) * perUnit;
  return Number.isFinite(px) && px > 0 ? px : null;
}

/**
 * Read the intrinsic size of an SVG document, in CSS px.
 *
 * The root's `width` and `height` win; a side they leave out, or give
 * relative to a container, comes from the `viewBox`, keeping its aspect
 * ratio against the side that is known.
 *
 * Args:
 *     source: The SVG file's text.
 *
 * Returns:
 *     The rounded size, or null when the file states none.
 */
export function svgIntrinsicSize(source: string): { width: number; height: number } | null {
  const root = /<svg\b[^>]*>/i.exec(source)?.[0];
  if (!root) return null;

  const attribute = (name: string): string | undefined =>
    new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(root)?.slice(1).find((v) => v !== undefined);
  const box = (attribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const boxW = box.length === 4 && box[2] > 0 ? box[2] : null;
  const boxH = box.length === 4 && box[3] > 0 ? box[3] : null;
  let width = lengthPx(attribute('width'));
  let height = lengthPx(attribute('height'));
  if (width === null && height !== null && boxW && boxH) width = (height * boxW) / boxH;
  if (height === null && width !== null && boxW && boxH) height = (width * boxH) / boxW;
  width ??= boxW;
  height ??= boxH;
  if (width === null || height === null) return null;

  return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
}
