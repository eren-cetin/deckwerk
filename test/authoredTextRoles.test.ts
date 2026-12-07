import { describe, expect, it } from 'vitest';
import { authoredTypeWarnings, settleAuthoredType } from '../src/shared/authoredTextRoles.js';
import { CAPTION_GAP } from '../src/shared/captions.js';
import { emptyDeck, type Deck, type SlideElement } from '../src/shared/deck.js';
import { slidesFromMeasured, type MeasuredNode, type MeasuredSlide } from '../src/shared/htmlSlides.js';
import { defaultLayoutMasters } from '../src/shared/layoutMasters.js';
import { THEMES, themeStyleOf } from '../src/shared/themes.js';

type TextEl = Extract<SlideElement, { type: 'text' }>;

/** A deck wearing a known theme: title 90px/700, body 40px/400. */
function themedDeck(): Deck {
  const deck = emptyDeck('Roles');
  const style = themeStyleOf(THEMES[0]);
  style.fonts.title = { family: 'Avenir, sans-serif', size: 90, weight: 700, lineHeight: 1, letterSpacing: '-0.02em', color: '#ffffff' };
  style.fonts.heading = { family: 'Avenir, sans-serif', size: 64, weight: 600, lineHeight: 1.1, letterSpacing: '0', color: '#ffffff' };
  style.fonts.body = { family: 'Avenir, sans-serif', size: 40, weight: 400, lineHeight: 1.35, letterSpacing: '0', color: '#ffffff' };
  style.fonts.caption = { family: 'Avenir, sans-serif', size: 28, weight: 500, lineHeight: 1.3, letterSpacing: '0.02em', color: '#9aa3ad' };
  deck.themePreset = THEMES[0].id;
  deck.themeStyle = style;
  return deck;
}

function text(classes: string[], style: Record<string, string>): TextEl {
  return {
    id: 't', type: 'text', x: 0, y: 0, w: 800, h: 100, rot: 0, z: 1, opacity: 1,
    class: classes, style, html: 'Words', align: 'left', valign: 'top',
  } as TextEl;
}

describe('settling the type of text from a standalone page', () => {
  it('drops everything that only repeats the role, in the browser’s units', () => {
    const el = text(['role-title'], {
      'font-family': '"Avenir", sans-serif', 'font-size': '90px', 'font-weight': '700',
      'font-style': 'normal', 'line-height': '90px', 'letter-spacing': '-1.8px',
      color: 'rgb(255, 255, 255)', 'text-transform': 'none',
    });
    const finding = settleAuthoredType(el, 'h1', themedDeck());
    expect(finding).toEqual({ inferred: null, untagged: false, overrides: [] });
    // What the theme does not decide is not its to drop.
    expect(el.style).toEqual({ 'text-transform': 'none' });
    expect(el.overrides).toBeUndefined();
  });

  it('keeps what differs from the role and records it as the box’s overrides', () => {
    const el = text(['role-body'], {
      'font-family': 'Avenir, sans-serif', 'font-size': '30px', 'font-weight': '400',
      'line-height': '40.5px', color: 'rgb(255, 0, 0)',
    });
    const finding = settleAuthoredType(el, 'p', themedDeck());
    // 40.5px is the role's 1.35 at the box's own 30px, so the leading follows.
    expect(el.style).toEqual({ 'font-size': '30px', color: 'rgb(255, 0, 0)' });
    expect(el.overrides).toEqual(['font-size', 'color']);
    expect(finding.overrides).toEqual(['font-size', 'color']);
  });

  it('gives untagged text a role from its tag, or from its size when it is prose', () => {
    const deck = themedDeck();
    const role = (tag: string, size: string) => {
      const el = text([], { 'font-size': size });
      const finding = settleAuthoredType(el, tag, deck);
      return [finding.inferred, finding.untagged, el.class];
    };
    expect(role('h1', '120px')).toEqual(['title', false, ['role-title']]);
    expect(role('h3', '50px')).toEqual(['heading', false, ['role-heading']]);
    expect(role('figcaption', '20px')).toEqual(['caption', false, ['role-caption']]);
    expect(role('p', '42px')).toEqual(['body', false, ['role-body']]);
    expect(role('div', '26px')).toEqual(['caption', false, ['role-caption']]);
    // A small label in a diagram is neither body nor caption: tagging it body
    // would hand it the body size on the next theme change.
    expect(role('div', '14px')).toEqual([null, true, []]);
  });

  it('words one line per kind of finding for a section', () => {
    expect(authoredTypeWarnings(2, [{ inferred: null, untagged: false, overrides: [] }])).toEqual([]);
    const warnings = authoredTypeWarnings(2, [
      { inferred: 'title', untagged: false, overrides: ['font-size'] },
      { inferred: null, untagged: true, overrides: [] },
    ]);
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toMatch(/^Section 2: 1 text box\(es\) named no role .*\(title\)/);
    expect(warnings[1]).toMatch(/have no role/);
    expect(warnings[2]).toMatch(/set their own font-size/);
  });
});

describe('compiling a standalone page onto the deck’s theme', () => {
  function node(tag: string, classes: string[], style: Record<string, string>, dataset: Record<string, string> = {}): MeasuredNode {
    return {
      tag, elementId: null, classes, dataset, rect: { x: 100, y: 100, w: 800, h: 120 },
      rotation: 0, opacity: 1, style, html: 'Words', attrs: {},
    } as MeasuredNode;
  }

  const page = (independent: boolean, nodes: MeasuredNode[]): MeasuredSlide => ({
    id: null, name: '', notes: '', background: { color: null, image: null },
    morphFromPrevious: false, nodes, ...(independent ? { independent: true } : {}),
  });

  it('keeps a tagged box on its role with no type of its own, and reports nothing', () => {
    const measured = [{ ...page(true, [node('h1', ['role-title'], {
      'font-family': 'Avenir, sans-serif', 'font-size': '90px', 'font-weight': '700',
      'line-height': '90px', 'letter-spacing': '-1.8px', color: 'rgb(255, 255, 255)',
    })]), layout: 'freeform' }];
    const [slide] = slidesFromMeasured(themedDeck(), measured);
    const title = slide.elements[0] as TextEl;
    expect(title.class).toEqual(['role-title']);
    expect(title.style).toEqual({});
    expect(measured[0].warnings ?? []).toEqual([]);
  });

  it('reports inferred roles and overrides through the compile’s warnings', () => {
    const measured = [{ ...page(true, [node('h1', [], { 'font-size': '120px', 'font-weight': '700' })]), layout: 'freeform' }];
    const [slide] = slidesFromMeasured(themedDeck(), measured);
    const title = slide.elements[0] as TextEl;
    expect(title.class).toEqual(['role-title']);
    expect(title.style).toEqual({ 'font-size': '120px' });
    expect(title.overrides).toEqual(['font-size']);
    expect(measured[0].warnings).toHaveLength(2);
  });

  it('leaves an exported page exactly as it was written', () => {
    const measured = [page(false, [node('div', ['role-body', 'lead'], { 'font-size': '40px' })])];
    const [slide] = slidesFromMeasured(themedDeck(), measured);
    const body = slide.elements[0] as TextEl;
    expect(body.class).toEqual(['role-body', 'lead']);
    expect(body.style).toEqual({ 'font-size': '40px' });
    expect(measured[0].warnings).toBeUndefined();
  });

  it('does not double a layout\u2019s repeated objects when an exported slide comes back', () => {
    const deck = themedDeck();
    deck.layoutMasters = defaultLayoutMasters();
    deck.layoutMasters.standard.elements.push({
      id: 'logo', type: 'shape', shape: 'rect', x: 1700, y: 40, w: 120, h: 60, rot: 0, z: 1, opacity: 1,
      class: [], style: {}, fill: '#3366ff', stroke: null, strokeWidth: 0, radius: 0,
      path: null, pathSize: null, arrowStart: false, arrowEnd: false,
    });
    const exported: MeasuredSlide = {
      ...page(false, [
        { ...node('div', ['layout-master-element'], { background: '#3366ff' }), elementId: 's1--master--logo' },
        node('h1', ['role-title'], {}, { layoutSlot: 'title' }),
      ]),
      id: 's1',
      layout: 'standard',
    };
    const [slide] = slidesFromMeasured(deck, [exported]);
    const ids = slide.elements.map((element) => element.id);
    expect(ids.filter((id) => id === 's1--master--logo')).toHaveLength(1);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('holds a slot\u2019s prose as one text box in the editor\u2019s own markup', () => {
    const deck = themedDeck();
    const body = {
      ...node('div', [], { 'font-size': '40px' }, { layoutSlot: 'body' }),
      html: '<h3 style="font-size: 46.8px; font-weight: 700; line-height: 60px;">What they show</h3>'
        + '<p style="margin-top: 12px">A <span style="color: rgb(255, 0, 0)">patch-wise</span> loss.</p>'
        + '<ul style="padding-left: 40px;"><li style="margin-top: 1.5px; margin-bottom: 1.5px;">One</li></ul>',
    };
    const measured = [{ ...page(true, [node('h1', [], {}, { layoutSlot: 'title' }), body]), layout: 'standard' }];
    const [slide] = slidesFromMeasured(deck, measured);
    const slot = slide.elements.find((element) => element.type === 'text' && element.layoutPlaceholder === 'body') as TextEl;
    // Sizes and spacing the page computed are the slot's and the theme's to
    // decide; a sub-heading is a bold paragraph; emphasis stays.
    expect(slot.html).toBe('<p><b>What they show</b></p>'
      + '<p>A <span style="color: rgb(255, 0, 0)">patch-wise</span> loss.</p><ul><li>One</li></ul>');
    expect(slide.elements.filter((element) => element.type === 'text')).toHaveLength(2);
    expect(measured[0].warnings ?? []).toEqual([]);
  });

  it('says so when a slide is built beside its layout instead of in it', () => {
    const deck = themedDeck();
    const measured = [{
      ...page(true, [
        node('h1', [], {}, { layoutSlot: 'title' }),
        node('p', ['role-body'], {}),
        { ...node('p', ['role-body'], {}), rect: { x: 1000, y: 300, w: 800, h: 120 } },
      ]),
      layout: 'title',
    }];
    slidesFromMeasured(deck, measured);
    // The title layout has no body slot, so nothing was left empty: no warning.
    expect((measured[0].warnings ?? []).some((warning) => /left empty/.test(warning))).toBe(false);

    const bypassed = [{
      ...page(true, [
        node('h1', [], {}, { layoutSlot: 'title' }),
        node('h3', ['role-heading'], {}),
        node('p', ['role-caption'], {}),
      ]),
      layout: 'standard',
    }];
    slidesFromMeasured(deck, bypassed);
    const warning = (bypassed[0].warnings ?? []).find((entry) => /left empty/.test(entry));
    expect(warning).toMatch(/^Section 1: the layout's body slot was left empty while 2 text box\(es\)/);
    expect(warning).toContain('standard (title, body)');
    expect(warning).toContain('freeform');
  });
  it('attaches a figcaption to its figure\u2019s picture as the caption box under it', () => {
    const picture = {
      ...node('img', [], {}, { figureMedia: '0' }),
      rect: { x: 200, y: 300, w: 600, h: 400 }, attrs: { src: 'assets/a.png' },
    };
    const words = {
      ...node('figcaption', [], { 'font-size': '19px', color: 'rgb(1, 2, 3)' }, { figureCaption: '0' }),
      rect: { x: 230, y: 760, w: 500, h: 40 },
    };
    const [slide] = slidesFromMeasured(themedDeck(), [page(true, [picture, words])]);
    const image = slide.elements.find((element) => element.type === 'image')!;
    const caption = slide.elements.find((element) => element.type === 'text') as TextEl;
    expect(caption.captionFor).toBe(image.id);
    expect(caption.class).toContain('role-caption');
    expect(caption).toMatchObject({ x: 200, y: 300 + 400 + CAPTION_GAP, w: 600 });
    // Whatever size the page gave it, a figure's caption is the theme's.
    expect(caption.style['font-size']).toBeUndefined();
    expect(caption.overrides).toBeUndefined();
  });
  it('keeps a figcaption on the side of the picture the page laid it out on', () => {
    const picture = {
      ...node('img', [], {}, { figureMedia: '0' }),
      rect: { x: 200, y: 300, w: 600, h: 400 }, attrs: { src: 'assets/a.png' },
    };
    const captioned = (rect: { x: number; y: number; w: number; h: number }, dataset = {}) => {
      const words = { ...node('figcaption', [], {}, { figureCaption: '0', ...dataset }), rect };
      const [slide] = slidesFromMeasured(themedDeck(), [page(true, [picture, words])]);
      return slide.elements.find((element) => element.type === 'text') as TextEl;
    };
    expect(captioned({ x: 200, y: 240, w: 600, h: 40 }))
      .toMatchObject({ captionSide: 'top', x: 200, y: 300 - CAPTION_GAP - 40, w: 600, h: 40 });
    expect(captioned({ x: 830, y: 460, w: 280, h: 80 }))
      .toMatchObject({ captionSide: 'right', x: 800 + CAPTION_GAP, y: 300, w: 280, h: 400 });
    // A side the box names outranks where the page happened to put it.
    expect(captioned({ x: 230, y: 760, w: 500, h: 40 }, { captionSide: 'top' }))
      .toMatchObject({ captionSide: 'top', y: 300 - CAPTION_GAP - 40 });
    expect(captioned({ x: 230, y: 760, w: 500, h: 40 }).captionSide).toBeUndefined();
  });
  it('says so when a page of its own names no layout, or captions a picture with loose text', () => {
    const picture = { ...node('img', [], {}), rect: { x: 200, y: 300, w: 600, h: 400 }, attrs: { src: 'assets/a.png' } };
    const under = { ...node('p', ['role-caption'], {}), rect: { x: 200, y: 716, w: 600, h: 40 } };
    const measured = [page(true, [picture, under])];
    slidesFromMeasured(themedDeck(), measured);
    const warnings = measured[0].warnings ?? [];
    expect(warnings.some((warning) => /names no layout/.test(warning))).toBe(true);
    expect(warnings.some((warning) => /<figcaption>/.test(warning))).toBe(true);

    // An export says what the slide already was, and a real figure is right.
    const exported = [page(false, [picture, under])];
    slidesFromMeasured(themedDeck(), exported);
    expect(exported[0].warnings).toBeUndefined();
    const figure = [{
      ...page(true, [
        { ...picture, dataset: { figureMedia: '0' } }, { ...under, tag: 'figcaption', dataset: { figureCaption: '0' } },
      ]),
      layout: 'freeform',
    }];
    slidesFromMeasured(themedDeck(), figure);
    expect(figure[0].warnings ?? []).toEqual([]);
  });
  it('paints a column\u2019s slot behind the picture and caption set inside it', () => {
    const picture = {
      ...node('img', [], {}, { figureMedia: '0' }),
      rect: { x: 200, y: 300, w: 600, h: 300 }, attrs: { src: 'assets/a.png' },
    };
    const words = { ...node('figcaption', [], {}, { figureCaption: '0' }), rect: { x: 200, y: 616, w: 600, h: 40 } };
    // Written first, the picture would otherwise lie under the slot's box.
    const measured = [{
      ...page(true, [picture, words, node('h1', [], {}, { layoutSlot: 'title' }), node('div', [], {}, { layoutSlot: 'body' })]),
      layout: 'standard',
    }];
    const [slide] = slidesFromMeasured(themedDeck(), measured);
    const z = (match: (element: SlideElement) => boolean) => slide.elements.find(match)!.z;
    const slots = slide.elements.filter((element) => element.type === 'text' && element.layoutPlaceholder);
    const front = Math.max(...slots.map((element) => element.z));
    expect(z((element) => element.type === 'image')).toBeGreaterThan(front);
    expect(z((element) => element.type === 'text' && !!element.captionFor)).toBeGreaterThan(front);
    expect(new Set(slide.elements.map((element) => element.z)).size).toBe(slide.elements.length);
  });
  it('drops spacers from the paragraphs inside a text box, and says so', () => {
    const spaced = {
      ...node('div', ['role-body'], {}, { layoutSlot: 'body' }),
      html: '<p style="margin: 549px 0 0; color: red">Pushed down</p>'
        + '<p style="padding-left: 40px; margin-bottom: 12px">Indented</p>',
    };
    const measured = [{ ...page(false, [node('h1', ['role-title'], {}, { layoutSlot: 'title' }), spaced]), layout: 'standard' }];
    const [slide] = slidesFromMeasured(themedDeck(), measured);
    const body = slide.elements.find((element) => element.type === 'text' && element.layoutPlaceholder === 'body') as TextEl;
    // The gap after a paragraph is the editor's own paragraph spacing.
    expect(body.html).toBe('<p style="color: red">Pushed down</p><p style="margin-bottom: 12px">Indented</p>');
    expect((measured[0].warnings ?? []).filter((warning) => /margins or padding/.test(warning))).toHaveLength(1);
  });
});
