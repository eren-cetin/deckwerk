import type { ImageEl, Slide, SlideElement } from './deck.js';

/**
 * Copy as Image: the selected objects on a transparent background, cropped
 * to the selection, as a PNG on the OS clipboard.
 *
 * The ordinary copy carries the objects themselves under a private pasteboard
 * format, which only DeckWerk reads; PowerPoint, Keynote, Word and mail
 * clients find nothing they can paste. Electron cannot put that format and an
 * image on the pasteboard together (every write replaces the last), so the
 * picture is its own command.
 *
 * A selection that is one SVG picture also carries that picture's own file,
 * as `image/svg+xml` beside the PNG, so a drawing app (Affinity, Inkscape,
 * Illustrator) pastes editable vectors while every other app still finds the
 * PNG. The SVG travels as it is on disk: crop, mask, border and effects
 * belong to the deck's element and show only in the PNG.
 */

/** The clipboard type a vector drawing app pastes as editable shapes. */
export const SVG_MIME = 'image/svg+xml';

/** Transparent margin left around the selection, in canvas px: room for shadows and strokes. */
export const COPY_IMAGE_PADDING = 16;

/** The image's pixels per canvas px, so a pasted picture stays sharp when enlarged. */
export const COPY_IMAGE_SCALE = 3;

/** Longest side of the image, in px; keeps a whole-slide copy within GPU limits. */
export const COPY_IMAGE_MAX_SIDE = 6000;

export interface CopyImageRequest {
  /** The selection's slide, holding only the selected objects and no builds. */
  slide: Slide;
  canvas: { w: number; h: number };
  /** Deck-relative path of the selection's SVG file, when it is one SVG picture. */
  svgSrc?: string;
}

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A copy job as the hidden capture page receives it. */
export interface CopyImageJob extends CopyImageRequest {
  bounds: Bounds;
  /** CSS px per canvas px on the capture page; the display scale makes up the rest. */
  scale: number;
}

/** Result of a copy: the PNG's size in px. */
export interface CopyImageResult {
  width: number;
  height: number;
  /**
   * Objects left out because they could not be drawn: the browser client
   * cannot picture a PDF placed as an image or an embedded web page.
   */
  skipped?: number;
  /** Whether the picture's SVG file went onto the clipboard beside the PNG. */
  svg?: boolean;
}

/**
 * What the desktop's main process hands back for the page to finish: the
 * PNG is already on the pasteboard, and the page rewrites it together with
 * the SVG, which only the web clipboard can put there side by side.
 */
export interface DesktopCopyImageResult extends CopyImageResult {
  vector?: { png: Uint8Array; svg: string };
}

/**
 * Copy as SVG: the SVG file alone, with no PNG beside it. Some drawing apps
 * (Affinity) paste the bitmap whenever one is offered, so this command
 * offers none: the file goes as `image/svg+xml` and as its source text,
 * which is what apps that paste SVG code read.
 */
export interface CopySvgRequest {
  /** Deck-relative path of the SVG file. */
  src: string;
}

export interface CopySvgResult {
  /** The file's name, for the status line. */
  name: string;
}

/** The name an SVG's file goes by outside the deck. */
export function svgFileName(src: string): string {
  return src.split(/[\\/]/).pop() || 'picture.svg';
}

/** The picture whose SVG file a Copy as Image carries: the selection when it is exactly one SVG image. */
export function copyableSvg(selected: readonly SlideElement[]): ImageEl | null {
  const only = selected.length === 1 ? selected[0] : null;
  return only?.type === 'image' && /\.svg$/i.test(only.src) ? only : null;
}

/** Whether the deck shows `image` differently from how its file looks on its own. */
export function imageHasDeckOnlyEdits(image: ImageEl): boolean {
  return image.sourceBox !== null
    || image.maskShape === 'circle'
    || (image.effects?.length ?? 0) > 0
    || (image.borderWidth ?? 0) > 0
    || (image.borderRadius ?? 0) > 0
    || image.rot !== 0
    || image.opacity !== 1;
}

/**
 * The canvas region a picture of `elements` covers: the union of their
 * rotated boxes, padded, then kept on the canvas.
 */
export function selectionBounds(
  elements: readonly SlideElement[],
  canvas: { w: number; h: number },
  padding = COPY_IMAGE_PADDING,
): Bounds {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const element of elements) {
    const angle = (element.rot * Math.PI) / 180;
    const cos = Math.abs(Math.cos(angle));
    const sin = Math.abs(Math.sin(angle));
    const halfW = (element.w * cos + element.h * sin) / 2;
    const halfH = (element.w * sin + element.h * cos) / 2;
    const cx = element.x + element.w / 2;
    const cy = element.y + element.h / 2;
    left = Math.min(left, cx - halfW);
    top = Math.min(top, cy - halfH);
    right = Math.max(right, cx + halfW);
    bottom = Math.max(bottom, cy + halfH);
  }
  if (!Number.isFinite(left)) return { x: 0, y: 0, w: canvas.w, h: canvas.h };
  const x = Math.max(0, Math.floor(left - padding));
  const y = Math.max(0, Math.floor(top - padding));
  const w = Math.max(1, Math.min(canvas.w, Math.ceil(right + padding)) - x);
  const h = Math.max(1, Math.min(canvas.h, Math.ceil(bottom + padding)) - y);
  return { x, y, w, h };
}

/** How many image px per canvas px a picture of `bounds` is drawn at. */
export function copyImageScale(bounds: Bounds): number {
  return Math.min(COPY_IMAGE_SCALE, COPY_IMAGE_MAX_SIDE / Math.max(bounds.w, bounds.h));
}

/** The slide a picture of `selected` is drawn from: its layout and theme, those objects, no builds. */
export function copyImageSlide(slide: Slide, selected: readonly SlideElement[]): Slide {
  return { ...slide, elements: [...selected], timeline: [] };
}
