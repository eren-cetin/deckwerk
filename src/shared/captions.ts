import type { Deck, SlideElement, TextEl } from './deck.js';
import { makeId } from './geometry.js';

/**
 * Figure captions: a caption-role text box attached to a picture or video.
 *
 * The caption names its media in `captionFor` and the side it sits on in
 * `captionSide` (below, unless it says otherwise). It keeps a fixed gap from
 * that edge of the media however the media is moved or resized:
 * `syncCaptions` re-places every attached caption on every commit, so no
 * gesture, panel field or key has to remember to. Above or below, it is as
 * wide as the media and its height is the author's, so a two-line caption can
 * be made taller. Beside the media it is as tall, and its width is the
 * author's.
 *
 * A new caption holds prompt text and the `placeholder` class, which hides it
 * when presenting, exporting and in thumbnails until someone writes in it.
 */

/** The gap between a picture's edge and its caption, in canvas px. */
export const CAPTION_GAP = 16;

/** The sides of its media a caption can sit on, in the order the panel offers them. */
export const CAPTION_SIDES = ['top', 'bottom', 'left', 'right'] as const;
export type CaptionSide = typeof CAPTION_SIDES[number];

/** How wide a caption beside its media starts out, before the author resizes it. */
const SIDE_CAPTION_WIDTH = { min: 240, max: 480 };

/** The prompt a new, unwritten caption shows in the editor. */
export const CAPTION_PROMPT = 'Add a caption';

type Media = Extract<SlideElement, { type: 'image' | 'video' }>;

export function isCaptionable(element: SlideElement): element is Media {
  return element.type === 'image' || element.type === 'video';
}

/** The caption attached to `mediaId` among `elements`, if any. */
export function captionOf(elements: readonly SlideElement[], mediaId: string): TextEl | null {
  return elements.find((element): element is TextEl =>
    element.type === 'text' && element.captionFor === mediaId) ?? null;
}

type Box = Pick<SlideElement, 'x' | 'y' | 'w' | 'h'>;

/** Whether a caption on `side` sits beside its media rather than above or below it. */
function isBeside(side: CaptionSide): boolean {
  return side === 'left' || side === 'right';
}

/**
 * Where a caption belongs against its media.
 *
 * Args:
 *     media: The picture or video's box.
 *     caption: The caption's own box and side. The dimension that runs away
 *         from the media (height above or below, width beside) is kept.
 *
 * Returns:
 *     The caption's whole box.
 */
export function captionPlacement(
  media: Box, caption: Pick<TextEl, 'w' | 'h' | 'captionSide'>,
): Box {
  switch (caption.captionSide ?? 'bottom') {
    case 'top': return { x: media.x, y: media.y - CAPTION_GAP - caption.h, w: media.w, h: caption.h };
    case 'left': return { x: media.x - CAPTION_GAP - caption.w, y: media.y, w: caption.w, h: media.h };
    case 'right': return { x: media.x + media.w + CAPTION_GAP, y: media.y, w: caption.w, h: media.h };
    default: return { x: media.x, y: media.y + media.h + CAPTION_GAP, w: media.w, h: caption.h };
  }
}

/**
 * The side of `media` a box laid out by a page sits on, for a figure whose
 * caption was written before, after or beside its picture.
 */
export function captionSideOf(media: Box, caption: Box): CaptionSide {
  const [cx, cy] = [caption.x + caption.w / 2, caption.y + caption.h / 2];
  if (cy >= media.y && cy <= media.y + media.h) {
    if (cx < media.x) return 'left';
    if (cx > media.x + media.w) return 'right';
  }

  return cy < media.y + media.h / 2 ? 'top' : 'bottom';
}

/** One line of caption-role text, from the deck's theme sizes. */
function captionHeight(deck: Pick<Deck, 'themeStyle'>): number {
  const caption = deck.themeStyle?.fonts?.caption;
  const size = caption?.size ?? 26;
  const lineHeight = caption?.lineHeight ?? 1.3;
  return Math.ceil(size * lineHeight) + 8;
}

/**
 * A new caption for `media`, placed under it. When the canvas has no room
 * below, the media is lifted (mutated) just far enough for the caption to
 * fit, rather than letting the caption hang off the slide.
 */
export function createCaption(media: Media, deck: Pick<Deck, 'canvas' | 'themeStyle'>): TextEl {
  const h = captionHeight(deck);
  const overflow = media.y + media.h + CAPTION_GAP + h - deck.canvas.h;
  if (overflow > 0) media.y = Math.max(0, media.y - overflow);
  return {
    id: makeId('caption'),
    type: 'text',
    ...captionPlacement(media, { w: media.w, h }),
    rot: 0,
    z: media.z + 1,
    opacity: 1,
    class: ['role-caption', 'placeholder'],
    style: {},
    html: `<p>${CAPTION_PROMPT}</p>`,
    align: 'left',
    valign: 'top',
    captionFor: media.id,
  };
}

/**
 * Move an attached caption to another side of its media.
 *
 * Going between above/below and beside swaps which dimension the caption owns,
 * so it is given that side's starting size; between opposite sides it keeps
 * the size the author gave it. The text is set against the media's edge. When
 * the canvas has no room on that side the media is moved (mutated) just far
 * enough to make some, as a new caption does.
 *
 * Args:
 *     media: The caption's picture or video.
 *     caption: The caption; changed in place.
 *     side: The side to put it on.
 *     deck: The deck, for its canvas and caption type size.
 */
export function setCaptionSide(
  media: Media, caption: TextEl, side: CaptionSide, deck: Pick<Deck, 'canvas' | 'themeStyle'>,
): void {
  const from = caption.captionSide ?? 'bottom';
  if (isBeside(side) && !isBeside(from)) {
    caption.w = Math.round(Math.min(SIDE_CAPTION_WIDTH.max, Math.max(SIDE_CAPTION_WIDTH.min, media.w / 2)));
  }

  if (!isBeside(side) && isBeside(from)) caption.h = captionHeight(deck);

  // Bottom is what an unset side means, so a deck never says it.
  if (side === 'bottom') delete caption.captionSide;
  else caption.captionSide = side;

  caption.valign = side === 'top' ? 'bottom' : side === 'bottom' ? 'top' : 'middle';
  const room = CAPTION_GAP + (isBeside(side) ? caption.w : caption.h);
  if (side === 'top') media.y = Math.max(media.y, Math.min(room, deck.canvas.h - media.h));
  if (side === 'left') media.x = Math.max(media.x, Math.min(room, deck.canvas.w - media.w));
  if (side === 'bottom') media.y = Math.min(media.y, Math.max(0, deck.canvas.h - room - media.h));
  if (side === 'right') media.x = Math.min(media.x, Math.max(0, deck.canvas.w - room - media.w));
  Object.assign(caption, captionPlacement(media, caption), { rot: 0 });
}

/**
 * Re-place every attached caption on the slides that changed between
 * `previous` and `next`. Copy-on-write: slides, element arrays and captions
 * are replaced rather than edited, since unchanged ones are shared with
 * `previous`. A caption whose media is gone keeps its text and simply stops
 * being attached; deleting the media deletes its caption (see
 * `withoutCaptionsOf`), so this only meets media that left another way, such
 * as an import that renamed it.
 */
export function syncCaptions<T extends Pick<Deck, 'slides'>>(previous: T | null, next: T): T {
  let slides: T['slides'] | null = null;
  next.slides.forEach((slide, index) => {
    if (previous && previous.slides[index] === slide) return;
    if (!slide.elements.some((element) => element.type === 'text' && element.captionFor)) return;
    const media = new Map(slide.elements.filter(isCaptionable).map((element) => [element.id, element]));
    let changed = false;
    const elements = slide.elements.map((element) => {
      if (element.type !== 'text' || !element.captionFor) return element;
      const owner = media.get(element.captionFor);
      if (!owner) {
        changed = true;
        const { captionFor: _gone, ...unattached } = element;
        return unattached;
      }
      const place = captionPlacement(owner, element);
      if (element.x === place.x && element.y === place.y && element.w === place.w && element.h === place.h
        && element.rot === 0) {
        return element;
      }
      changed = true;
      return { ...element, ...place, rot: 0 };
    });
    if (!changed) return;
    slides ??= next.slides.slice();
    slides[index] = { ...slide, elements };
  });
  return slides ? { ...next, slides } : next;
}

/** The ids of the captions attached to any of `mediaIds`. */
export function captionsOf(elements: readonly SlideElement[], mediaIds: ReadonlySet<string>): string[] {
  return elements
    .filter((element) => element.type === 'text' && element.captionFor && mediaIds.has(element.captionFor))
    .map((element) => element.id);
}

/**
 * Give copied captions the new ids of their copied media. A caption copied
 * without its media is no longer anyone's caption.
 */
export function remapCaptions(elements: SlideElement[], remap: ReadonlyMap<string, string>): void {
  for (const element of elements) {
    if (element.type !== 'text' || !element.captionFor) continue;
    const id = remap.get(element.captionFor);
    if (id) element.captionFor = id;
    else delete element.captionFor;
  }
}
