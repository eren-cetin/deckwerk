import type { CustomLayout, Deck, LayoutMaster, Slide, SlideElement, TextEl } from './deck.js';

/** The type a layout may set on a placeholder, outranking the theme on its slides. */
const LAYOUT_TYPE_PROPERTIES = [
  'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'color',
] as const;

export type FixedLayout = 'freeform' | 'standard' | 'title';

/** The three layouts every deck has; the author's own come after them. */
export const BUILT_IN_LAYOUTS: readonly FixedLayout[] = ['freeform', 'standard', 'title'];

/**
 * A placeholder slot: `title`, `subtitle`, `body` or `caption`, optionally
 * numbered (`body-2`) when a layout has several of one kind.
 */
export type LayoutSlot = string;
export type SlotKind = 'title' | 'subtitle' | 'body' | 'caption';

/** The kind of a slot, its number stripped. */
export function slotKind(slot: LayoutSlot): SlotKind {
  const kind = slot.replace(/-\d+$/, '');
  return kind === 'title' || kind === 'subtitle' || kind === 'caption' ? kind : 'body';
}

/** The theme role a slot's text takes: a subtitle reads as a heading. */
export function slotRoleClass(slot: LayoutSlot): string {
  return roleClass(slot);
}

function roleClass(slot: LayoutSlot): string {
  const kind = slotKind(slot);
  return `role-${kind === 'subtitle' ? 'heading' : kind}`;
}

/** The prompt copy a fresh placeholder of this slot holds. */
export function promptCopy(slot: LayoutSlot): string {
  const kind = slotKind(slot);
  const number = /-(\d+)$/.exec(slot)?.[1];
  const base = kind === 'title' ? 'Slide title' : kind === 'subtitle' ? 'Subtitle' : kind === 'caption' ? 'Caption' : 'Body text';
  return number ? `${base} ${number}` : base;
}

/** Deck fields a layout lookup needs; the full deck is fine too. */
export type LayoutSource = Pick<Deck, 'layoutMasters'> & { customLayouts?: Deck['customLayouts'] };

export function isBuiltInLayout(layout: string | undefined): layout is FixedLayout {
  return layout === 'freeform' || layout === 'standard' || layout === 'title';
}

/** The author's layout with this id, if the deck has one. */
export function customLayout(deck: LayoutSource, layout: string | undefined): CustomLayout | undefined {
  return layout === undefined ? undefined : deck.customLayouts?.find((candidate) => candidate.id === layout);
}

/**
 * The id a slide's layout resolves to: its own when the deck knows it,
 * freeform otherwise -- a slide left on a layout that no longer exists
 * places nothing rather than failing.
 */
export function resolvedLayoutId(deck: LayoutSource, layout: string | undefined): string {
  if (isBuiltInLayout(layout) || customLayout(deck, layout)) return layout!;
  return 'freeform';
}

/** The master for any layout id, built-in or the deck's own. */
export function resolveLayoutMaster(deck: LayoutSource, layout: string | undefined): LayoutMaster {
  const custom = customLayout(deck, layout);
  if (custom) return custom;
  const id = isBuiltInLayout(layout) ? layout : 'freeform';
  return deck.layoutMasters?.[id] ?? defaultLayoutMasters()[id];
}

/** Display names of the built-in layouts. */
export const BUILT_IN_LAYOUT_NAMES: Record<FixedLayout, string> = {
  freeform: 'Freeform',
  standard: 'Title + Body',
  title: 'Title',
};

export function layoutName(deck: LayoutSource, layout: string | undefined): string {
  const custom = customLayout(deck, layout);
  if (custom) return custom.name || 'Untitled layout';
  return BUILT_IN_LAYOUT_NAMES[isBuiltInLayout(layout) ? layout : 'freeform'];
}

/** Every layout the deck offers, built-ins first, as id and name. */
export function layoutChoices(deck: LayoutSource): Array<{ id: string; name: string; custom: boolean }> {
  return [
    ...BUILT_IN_LAYOUTS.map((id) => ({ id, name: BUILT_IN_LAYOUT_NAMES[id], custom: false })),
    ...(deck.customLayouts ?? []).map((layout) => ({ id: layout.id, name: layoutName(deck, layout.id), custom: true })),
  ];
}

/** Does a slide on this layout count as a title slide (no page number)? */
export function isTitleLayout(deck: LayoutSource, layout: string | undefined): boolean {
  return layout === 'title' || customLayout(deck, layout)?.titleSlide === true;
}

function placeholder(
  id: string,
  slot: 'title' | 'body',
  box: Pick<TextEl, 'x' | 'y' | 'w' | 'h' | 'align' | 'valign'>,
): TextEl {
  return {
    id,
    type: 'text',
    ...box,
    rot: 0,
    z: slot === 'title' ? 10 : 11,
    opacity: 1,
    class: [roleClass(slot), 'placeholder'],
    style: {},
    html: slot === 'title' ? 'Slide title' : 'Body text',
    autoFit: true,
    layoutPlaceholder: slot,
  };
}

/** Initial masters exactly match the legacy geometry, so installing them is visually neutral. */
export function defaultLayoutMasters(): NonNullable<Deck['layoutMasters']> {
  return {
    freeform: { background: { color: null, image: null }, elements: [] },
    standard: {
      background: { color: null, image: null },
      elements: [
        placeholder('master-standard-title', 'title', {
          x: 120, y: 58, w: 1680, h: 142, align: 'left', valign: 'middle',
        }),
        placeholder('master-standard-body', 'body', {
          x: 120, y: 252, w: 1680, h: 700, align: 'left', valign: 'top',
        }),
      ],
    },
    title: {
      background: { color: null, image: null },
      elements: [
        placeholder('master-title-title', 'title', {
          x: 180, y: 350, w: 1560, h: 300, align: 'center', valign: 'middle',
        }),
      ],
    },
  };
}

export function layoutMaster(
  deck: LayoutSource,
  layout: string,
): LayoutMaster {
  return resolveLayoutMaster(deck, layout);
}

/** Does this box still hold nothing but the prompt it was created with? */
function isUnwrittenPrompt(element: SlideElement, slot: LayoutSlot): boolean {
  if (element.type !== 'text') return false;
  const written = element.html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/[\s ​⁠]+/g, ' ')
    .trim();
  return written === '' || written === promptCopy(slot);
}

/**
 * The slide's box for a slot: the one recorded as standing in it, else -- for
 * the title and body of decks made before slots were recorded -- an unrecorded
 * box with that role.
 */
function textForSlot(slide: Slide, slot: LayoutSlot): TextEl | undefined {
  const recorded = slide.elements.find((element): element is TextEl => element.type === 'text'
    && element.layoutPlaceholder === slot);
  if (recorded || (slot !== 'title' && slot !== 'body')) return recorded;
  return slide.elements.find((element): element is TextEl => element.type === 'text'
    && !element.layoutPlaceholder && element.class.includes(roleClass(slot)));
}

function copyPlaceholderPresentation(
  target: TextEl,
  source: TextEl,
  replaceStyle: boolean,
): void {
  target.x = source.x;
  target.y = source.y;
  target.w = source.w;
  target.h = source.h;
  target.rot = source.rot;
  target.opacity = source.opacity;
  // Putting a slide on a layout is the author asking for that layout's look,
  // so it adopts the master's styling whole. Propagating a master edit is not:
  // there the master's declarations win and everything it is silent about
  // stays the slide's own, because that is where a theme applied to slides
  // lives. Replacing wholesale on this path meant merely opening the layout
  // editor and pressing Done dropped the deck's typography back to the
  // stylesheet's on every slide at once, as if the deck had changed theme.
  //
  // A master may carry type of its own -- a face, a weight, a size -- and
  // what it sets outranks the theme on its slides: a title slide's title is
  // larger than every other title because its layout says so. What a master
  // is silent about stays the theme's. A size a master stops setting is taken
  // back off its slides when the layouts are installed (see installLayouts),
  // so a layout's size is never left behind as if the slide had asked for it.
  const sourceStyle = structuredClone(source.style);
  const sourceContentStyle = source.contentStyle && Object.keys(source.contentStyle).length > 0
    ? structuredClone(source.contentStyle)
    : undefined;
  if (replaceStyle) {
    target.style = sourceStyle;
    target.contentStyle = sourceContentStyle;
  } else {
    target.style = { ...target.style, ...sourceStyle };
    if (sourceContentStyle) {
      target.contentStyle = { ...(target.contentStyle ?? {}), ...sourceContentStyle };
    }
  }
  target.align = source.align;
  target.valign = source.valign;
  target.autoFit = source.autoFit;
  target.noWrap = source.noWrap;
  target.noWrapMode = source.noWrapMode;
  target.paragraphSpacing = source.paragraphSpacing;
  target.listIndent = source.listIndent;
  // `placeholder` means "prompt copy the author has not replaced", and the
  // player, exports and rail thumbnails all hide such text (type.css). The
  // first real content commit retires it (see canvas.ts), so a master update
  // must never put it back: doing so blanked every authored title and body on
  // every slide the moment a layout was edited -- visibly, in the slide
  // picker, and on the projector.
  const stillPrompting = target.class.includes('placeholder');
  target.class = [
    ...source.class.filter((name) => name !== 'layout-master-element' && name !== 'placeholder'),
    roleClass(source.layoutPlaceholder ?? target.layoutPlaceholder ?? 'body'),
    ...(stillPrompting ? ['placeholder'] : []),
  ].filter((name, index, names) => names.indexOf(name) === index);
  target.layoutPlaceholder = source.layoutPlaceholder;
}

/** The type a layout sets for each of its slots: what outranks the theme there. */
function slotType(master: LayoutMaster): Map<LayoutSlot, Record<string, string>> {
  const bySlot = new Map<LayoutSlot, Record<string, string>>();
  for (const element of master.elements) {
    if (element.type !== 'text' || !element.layoutPlaceholder) continue;

    const own: Record<string, string> = {};
    for (const property of LAYOUT_TYPE_PROPERTIES) {
      const value = element.style[property] ?? element.contentStyle?.[property];
      if (value !== undefined) own[property] = value;
    }
    bySlot.set(element.layoutPlaceholder, own);
  }
  return bySlot;
}

/**
 * The type a slide's box takes from its layout rather than from the theme.
 *
 * Args:
 *     deck: The deck, for its layouts.
 *     slide: The slide the box is on.
 *     element: A text box of that slide.
 *
 * Returns:
 *     The declarations its layout sets for its slot; empty for a box that is
 *     in no slot, or on a layout that sets no type there.
 */
export function layoutTypeOf(deck: LayoutSource, slide: Slide, element: SlideElement): Record<string, string> {
  if (element.type !== 'text' || !element.layoutPlaceholder || !slide.layout) return {};

  return slotType(resolveLayoutMaster(deck, resolvedLayoutId(deck, slide.layout)))
    .get(element.layoutPlaceholder) ?? {};
}

function decorationCopy(slideId: string, source: SlideElement, order: number): SlideElement {
  const copy = structuredClone(source);
  copy.id = `${slideId}--master--${source.id}`;
  copy.layoutMasterId = source.id;
  copy.morphId = null;
  copy.lineageId = undefined;
  // Locked copies are never picked, so a master's groups mean nothing on a slide.
  delete copy.groups;
  copy.z = -10_000 + order;
  copy.class = [...copy.class.filter((name) => name !== 'placeholder'), 'layout-master-element']
    .filter((name, index, names) => names.indexOf(name) === index);
  if (copy.type === 'text') copy.layoutPlaceholder = undefined;
  return copy;
}

/**
 * Synchronize one concrete slide from its master.
 *
 * Placeholder content stays slide-owned; geometry and presentation come from
 * the master. Repeated master objects are concrete, read-only copies so every
 * renderer and exporter sees the exact same ordinary slide structure.
 */
export function syncSlideWithLayoutMaster(
  slide: Slide,
  layout: string,
  master: LayoutMaster,
  options: { forceBackground?: boolean; replaceStyle?: boolean; omitSlots?: ReadonlySet<LayoutSlot> } = {},
): void {
  slide.layout = layout;
  const retiredCopies = new Set(slide.elements
    .filter((element) => element.layoutMasterId)
    .map((element) => element.id));
  slide.elements = slide.elements.filter((element) => !element.layoutMasterId);

  for (const source of master.elements) {
    if (source.type !== 'text' || !source.layoutPlaceholder) continue;
    let target = textForSlot(slide, source.layoutPlaceholder);
    if (!target) {
      // A slot the author emptied on purpose is not handed back to them.
      if (options.omitSlots?.has(source.layoutPlaceholder)) continue;

      target = structuredClone(source);
      target.id = `text-${slide.id}-${source.layoutPlaceholder}`;
      target.html = promptCopy(source.layoutPlaceholder);
      slide.elements.push(target);
    }
    copyPlaceholderPresentation(target, source, options.replaceStyle === true);
  }

  // A prompt the new layout has no slot for, and that nobody has written
  // into, goes: switching a fresh slide from Title + body to Title slide used
  // to leave the empty body prompt standing on top of the title. Two
  // independent things must both say "unwritten" before a box is dropped --
  // the `placeholder` class the first content commit retires, and the text
  // itself still being the prompt copy or nothing at all. Either one alone
  // would eventually eat an author's words: a path that writes html without
  // clearing the class, or a title that genuinely reads "Slide title".
  const slots = new Set(master.elements
    .map((element) => (element.type === 'text' ? element.layoutPlaceholder : undefined))
    .filter((slot): slot is LayoutSlot => slot !== undefined));
  slide.elements = slide.elements.filter((element) => {
    const slot = layoutSlotOf(element);
    if (slot === null || slots.has(slot)) return true;
    return !element.class.includes('placeholder') || !isUnwrittenPrompt(element, slot);
  });

  const decorations = master.elements.filter((element) => (
    element.type !== 'text' || !element.layoutPlaceholder
  ));
  slide.elements.unshift(...decorations.map((element, index) => decorationCopy(slide.id, element, index)));

  // A decoration the author removed from the master takes its per-slide copies
  // with it, so any build step aimed at one of them must go the same way --
  // every other deletion path prunes the timeline, and a step whose target no
  // longer exists is a click that does nothing during the talk.
  for (const element of slide.elements) retiredCopies.delete(element.id);
  if (retiredCopies.size > 0) {
    slide.timeline = slide.timeline.filter((entry) => (
      !retiredCopies.has(entry.action.target)
      && !(entry.trigger.ref && retiredCopies.has(entry.trigger.ref))
    ));
  }

  const inheritedAlready = slide.layoutBackgroundInherited === true;
  const hasNoExplicitBackground = slide.background.color === null && slide.background.image === null;
  if (options.forceBackground || inheritedAlready || (
    slide.layoutBackgroundInherited === undefined && hasNoExplicitBackground
  )) {
    slide.background = structuredClone(master.background);
    slide.layoutBackgroundInherited = true;
  } else if (slide.layoutBackgroundInherited === undefined) {
    slide.layoutBackgroundInherited = false;
  }
}

/**
 * The slots of a layout that a slide on it has no box for.
 *
 * A slide is given every slot when it takes a layout, so a missing one was
 * deleted by its author.
 *
 * Args:
 *     slide: A slide already on the layout.
 *     master: That layout's master.
 *
 * Returns:
 *     The slots the master defines and the slide lacks.
 */
export function vacatedSlots(slide: Slide, master: LayoutMaster): Set<LayoutSlot> {
  const vacated = new Set<LayoutSlot>();
  for (const source of master.elements) {
    if (source.type !== 'text' || !source.layoutPlaceholder) continue;
    if (!textForSlot(slide, source.layoutPlaceholder)) vacated.add(source.layoutPlaceholder);
  }

  return vacated;
}

/** The layout slot a text box stands in, by its placeholder record or its role class. */
export function layoutSlotOf(element: SlideElement): LayoutSlot | null {
  if (element.type !== 'text') return null;
  if (element.layoutPlaceholder) return element.layoutPlaceholder;
  if (element.class.includes(roleClass('title'))) return 'title';
  if (element.class.includes(roleClass('body'))) return 'body';
  return null;
}

/**
 * Where the layout puts a text box of this role. Purely a function of the
 * role: every title-role box snaps to the title slot, every body-role box to
 * the body slot, whichever box on the slide it is. The slide's own layout
 * master answers first; a freeform slide, which places nothing, falls back to
 * the standard layout so the box still has a default to return to. Null when
 * the box has no role or no master defines the slot.
 */
export function layoutGeometryFor(
  slide: Slide,
  element: SlideElement,
  masters: Deck['layoutMasters'] = null,
  customLayouts: Deck['customLayouts'] = [],
): Pick<TextEl, 'x' | 'y' | 'w' | 'h' | 'rot' | 'align' | 'valign'> | null {
  const slot = layoutSlotOf(element);
  if (!slot) return null;
  const deck: LayoutSource = { layoutMasters: masters, customLayouts };
  const all = masters ?? defaultLayoutMasters();
  const slotIn = (master: LayoutMaster): TextEl | undefined => master.elements.find(
    (candidate): candidate is TextEl => candidate.type === 'text' && candidate.layoutPlaceholder === slot,
  );
  // The slide's own layout first; one of the deck's layouts then falls back
  // to the built-in it was made from, and anything else to Title + Body.
  const base = customLayout(deck, slide.layout)?.basedOn;
  const source = slotIn(resolveLayoutMaster(deck, slide.layout))
    ?? (base ? slotIn(all[base]) : undefined)
    ?? slotIn(all.standard);
  if (!source) return null;
  const { x, y, w, h, rot, align, valign } = source;
  return { x, y, w, h, rot, align, valign };
}

/** True when the box already sits exactly where its layout puts it. */
export function elementFollowsLayout(
  slide: Slide,
  element: SlideElement,
  masters: Deck['layoutMasters'] = null,
  customLayouts: Deck['customLayouts'] = [],
): boolean {
  const target = layoutGeometryFor(slide, element, masters, customLayouts);
  if (!target || element.type !== 'text') return false;
  return (['x', 'y', 'w', 'h', 'rot', 'align', 'valign'] as const)
    .every((key) => element[key] === target[key]);
}

/**
 * Put ONE text box back where its role's layout slot is: the per-box
 * counterpart of `realignSlideToLayout`, for the title that is a few pixels
 * off with no way to find the right spot but trial and error. Never touches
 * the rest of the slide; geometry and alignment only, styling and content
 * stay. Returns whether anything moved.
 */
export function realignElementToLayout(
  slide: Slide,
  elementId: string,
  masters: Deck['layoutMasters'] = null,
  customLayouts: Deck['customLayouts'] = [],
): boolean {
  const element = slide.elements.find((candidate) => candidate.id === elementId);
  if (!element || element.type !== 'text') return false;
  const target = layoutGeometryFor(slide, element, masters, customLayouts);
  if (!target) return false;
  if (elementFollowsLayout(slide, element, masters, customLayouts)) return false;
  Object.assign(element, target);
  return true;
}

/**
 * Synchronize every slide with its layout, built-in or the deck's own. A
 * deck still on the legacy built-ins (no masters, no layouts of its own) is
 * left alone, as before.
 */
export function syncDeckWithLayoutMasters(deck: Deck): void {
  if (!deck.layoutMasters && (deck.customLayouts?.length ?? 0) === 0) return;
  for (const slide of deck.slides) {
    if (!slide.layout && !deck.layoutMasters) continue;
    const layout = resolvedLayoutId(deck, slide.layout ?? 'freeform');
    syncSlideWithLayoutMaster(slide, layout, resolveLayoutMaster(deck, layout));
  }
}


/**
 * Put a slide's text boxes back where its layout puts them.
 *
 * This is "Apply layout": the geometric counterpart of "Apply theme". Only
 * position, size, rotation and alignment travel from the master to the slot's
 * text box -- no styling, no new boxes, no decorations, no background. A slide
 * on the freeform layout has nothing to align to. Returns how many boxes moved.
 */
export function realignSlideToLayout(
  slide: Slide,
  masters: Deck['layoutMasters'] = null,
  customLayouts: Deck['customLayouts'] = [],
): number {
  const master = resolveLayoutMaster({ layoutMasters: masters, customLayouts }, slide.layout);
  let moved = 0;
  for (const source of master.elements) {
    if (source.type !== 'text' || !source.layoutPlaceholder) continue;
    const target = textForSlot(slide, source.layoutPlaceholder);
    if (!target) continue;
    target.x = source.x;
    target.y = source.y;
    target.w = source.w;
    target.h = source.h;
    target.rot = source.rot;
    target.align = source.align;
    target.valign = source.valign;
    moved += 1;
  }
  return moved;
}

/** Apply layout geometry without consulting or mutating the installed theme. */
export function applySlideLayout(
  slide: Slide,
  layout: string,
  masters: Deck['layoutMasters'] = null,
  customLayouts: Deck['customLayouts'] = [],
): void {
  const source = { layoutMasters: masters, customLayouts };
  const id = resolvedLayoutId(source, layout);
  syncSlideWithLayoutMaster(slide, id, resolveLayoutMaster(source, id), {
    forceBackground: Boolean(masters) || customLayouts.some((custom) => custom.id === id),
    replaceStyle: true,
  });
}

/**
 * Install edited layouts into the real deck: slides on a layout that was
 * deleted move to the built-in it was based on (their content kept), then
 * every slide follows its layout.
 */
export function installLayouts(
  deck: Deck,
  masters: NonNullable<Deck['layoutMasters']>,
  customLayouts: CustomLayout[],
): void {
  const previous = new Map((deck.customLayouts ?? []).map((layout) => [layout.id, layout]));
  // What each layout set for its slots before this edit. A declaration a
  // layout has stopped making is still on every slide it was copied to, and
  // would otherwise stay there for good as though the slide had asked for it.
  const before = { layoutMasters: deck.layoutMasters, customLayouts: deck.customLayouts };
  const was = new Map<Slide, Map<LayoutSlot, Record<string, string>>>();
  for (const slide of deck.slides) {
    if (slide.layout) was.set(slide, slotType(resolveLayoutMaster(before, resolvedLayoutId(before, slide.layout))));
  }

  deck.layoutMasters = masters;
  deck.customLayouts = customLayouts;
  for (const [slide, slots] of was) {
    const now = slotType(resolveLayoutMaster(deck, resolvedLayoutId(deck, slide.layout)));
    for (const element of slide.elements) {
      if (element.type !== 'text' || !element.layoutPlaceholder) continue;

      const next = now.get(element.layoutPlaceholder) ?? {};
      for (const [property, value] of Object.entries(slots.get(element.layoutPlaceholder) ?? {})) {
        // Only the layout's own copy goes: a box that says something else for
        // the same property was changed on the slide and keeps it.
        if (next[property] !== undefined) continue;

        if (element.style[property] === value) delete element.style[property];
        if (element.contentStyle?.[property] === value) delete element.contentStyle[property];
      }
    }
  }

  const kept = new Set(customLayouts.map((layout) => layout.id));
  for (const slide of deck.slides) {
    const gone = slide.layout && !isBuiltInLayout(slide.layout) && !kept.has(slide.layout)
      ? previous.get(slide.layout)
      : undefined;
    if (gone) applySlideLayout(slide, gone.basedOn, masters, customLayouts);
  }
  syncDeckWithLayoutMasters(deck);
}
