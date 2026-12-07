import type { SlideElement, TimelineEntry } from './deck.js';
import { MORPH_NAME } from './featureNames.js';

/**
 * What this editor can do, as copy-pasteable JSON.
 *
 * An agent that does not know a feature exists reimplements it badly — it
 * hardcodes an equation as text because it never learned that `$…$` renders
 * through KaTeX, or it re-encodes a video to crop it because it never learned
 * about `sourceBox`. This is the antidote: every capability with a minimal,
 * valid example element beside it.
 *
 * `scripts/build-agent-reference.mts` builds a real deck out of these entries,
 * so the reference deck an agent can render and the cookbook it reads are the
 * same source and cannot drift apart.
 */

export interface Capability {
  id: string;
  /** One line: what this is. */
  what: string;
  /** One line: when to reach for it. */
  when: string;
  /** Gotchas worth knowing before using it. */
  notes?: string[];
  /** Valid elements demonstrating the feature, on a 1920×1080 canvas. */
  elements: SlideElement[];
  timeline?: TimelineEntry[];
  /** Slide-level fields the feature needs, e.g. a background or Morph. */
  slide?: {
    background?: { color: string | null; image: string | null };
    morphFromPrevious?: boolean;
    morphDuration?: number;
  };
}

const text = (
  id: string,
  html: string,
  box: { x: number; y: number; w: number; h: number },
  over: Partial<Extract<SlideElement, { type: 'text' }>> = {},
): SlideElement => ({
  id, type: 'text', ...box, rot: 0, z: 1, opacity: 1,
  class: ['role-body'], style: {}, html, align: 'left', valign: 'top', ...over,
});

const CAPTION = { x: 160, y: 900, w: 1600, h: 90 };
const TITLE = { x: 160, y: 90, w: 1600, h: 150 };

export function capabilities(): Capability[] {
  return [
    {
      id: 'text-roles',
      what: 'Text styled by theme class, never by inline font sizes.',
      when: 'Every piece of text. Pick the role; let theme.css size it.',
      notes: [
        'role-title, role-heading, role-body, role-caption are the vocabulary.',
        'An inline `style` overrides the theme and should be a deliberate one-off: the next theme change replaces a font, size, weight or colour set on a box, keeping only emphasis on words inside it.',
        'In a standalone authoring page, text without a role class is given one from its tag (h1 title, h2–h6 heading, figcaption caption) or, for prose, from a size near the body or caption role; what differs from the role is kept as an override and listed in apply’s `warnings` and in `themeDrift` from `validate`.',
        'contentStyle applies CSS to the inner text content rather than the positioned box; use it for glyph paint such as gradient text, text strokes and shadows.',
        'html may contain inline markup: <b>, <i>, <br>, <span>.',
        'paragraphSpacing (px) sets the gap between paragraphs and between bullets; unset keeps the theme default.',
        'Margins, padding and indents on the paragraphs inside a text box are dropped on apply, with a warning: nobody can see or change them in the editor. Put text first in a column and the picture or table below it rather than pushing text down with a margin.',
        'A figure caption is a role-caption text box with captionFor (data-caption-for in HTML) naming its picture or video; the editor keeps it 16px from the media, below it at its width unless captionSide (data-caption-side: top, bottom, left, right) says another side. A <figcaption> written before or beside its picture lands on that side.',
        'A layout slot’s text box is painted behind the slide’s pictures, captions, tables and plots whatever order the page wrote them in, so a click on a figure selects the figure.',
        'Write a captioned picture as <figure><img><figcaption>…</figcaption></figure> (one picture, one figcaption): the caption is attached for you and takes the theme’s caption type. Do not put a caption in a body slot or set its size.',
        "align sets the horizontal setting of the type — 'left', 'center', 'right' or 'justify'.",
        "valign places the text inside its box — 'top', 'middle' or 'bottom' — which is what keeps a caption sitting against a figure rather than floating.",
      ],
      elements: [
        text('cap-roles-title', 'A title in the deck’s own type', TITLE, { class: ['role-title'] }),
        text('cap-roles-body', 'Body text carries <b>bold</b> and <i>italic</i> inline.', { x: 160, y: 300, w: 1600, h: 200 }),
        text('cap-roles-caption', 'A caption, for figure credits and asides.', CAPTION, { class: ['role-caption'] }),
      ],
    },
    {
      id: 'latex',
      what: 'LaTeX maths, rendered by KaTeX at present time.',
      when: 'Any equation. Never hand-build maths out of positioned text.',
      notes: [
        '$…$ is inline and stays in the sentence flow; $$…$$ is display.',
        'A literal dollar sign is written \\$.',
        'The equation is part of the text element’s html — not a separate element.',
      ],
      elements: [
        text('cap-latex-title', 'Maths is text, not layout', TITLE, { class: ['role-title'] }),
        text(
          'cap-latex-inline',
          'A rendering is a function $f_\\theta(\\mathbf{x}) \\rightarrow (\\mathbf{c}, \\sigma)$ of position.',
          { x: 160, y: 320, w: 1600, h: 120 },
        ),
        text(
          'cap-latex-display',
          'Volume rendering integrates along the ray: $$C(\\mathbf{r}) = \\int_{t_n}^{t_f} T(t)\\,\\sigma(\\mathbf{r}(t))\\,\\mathbf{c}(t)\\,dt$$',
          { x: 160, y: 470, w: 1600, h: 300 },
        ),
      ],
    },
    {
      id: 'lists',
      what: 'Bulleted lists as real <ul><li> markup inside a text element.',
      when: 'Any list of points. Never type literal "•" or "-" characters — the theme styles real list markers, paragraphSpacing controls the gap between items, and by-paragraph builds reveal them one at a time.',
      notes: [
        'One <li> per point; inline markup (<b>, <i>) works inside items.',
        'The whole list is one text element; the editor’s "Bulleted list" checkbox toggles the same markup.',
        'paragraphSpacing (px) spaces the items; unset keeps the theme default.',
        'listIndent (px), data-list-indent in HTML, is the space before the markers; unset keeps the stylesheet indent, flush with the box edge by default.',
      ],
      elements: [
        text('cap-lists-title', 'Lists are markup, not characters', { x: 160, y: 90, w: 1600, h: 150 }, { class: ['role-title'] }),
        text(
          'cap-lists-body',
          '<ul><li>Real <b>list items</b>, styled by the theme</li><li>Spaced by paragraphSpacing</li><li>Revealed one at a time by a byParagraph build</li></ul>',
          { x: 160, y: 320, w: 1600, h: 500 },
          { paragraphSpacing: 24 },
        ),
      ],
    },
    {
      id: 'auto-fit',
      what: 'Text that shrinks to stay inside its box.',
      when: 'Titles and quotes whose length you cannot predict.',
      notes: [
        'autoFit never grows text past its authored size; it only shrinks.',
        'inspect reports the size it settled on as text.fittedFontSize.',
        'noWrap: true disables automatic line wrapping — lines break only where the author wrote one — and implies the auto-fit shrink for overlong lines.',
        "noWrapMode picks how a no-wrap line is compressed: 'shrink' (default) reduces the font size uniformly; 'condense' keeps the size and squeezes the type horizontally.",
      ],
      elements: [
        text('cap-fit-title', 'Auto-fit', TITLE, { class: ['role-title'] }),
        text(
          'cap-fit-body',
          'This sentence is far longer than its box would normally allow, and is shrunk to fit rather than spilling over the edge of the slide.',
          { x: 160, y: 320, w: 1600, h: 200 },
          { autoFit: true, class: ['role-title'] },
        ),
        text(
          'cap-fit-condensed',
          'One line, never wrapped — squeezed horizontally instead.',
          { x: 160, y: 560, w: 1600, h: 160 },
          { noWrap: true, noWrapMode: 'condense', class: ['role-title'] },
        ),
      ],
    },
    {
      id: 'image',
      what: 'An image, fitted inside its box.',
      when: 'Figures, screenshots, diagrams. PDFs and SVGs stay vector.',
      notes: [
        'fit: contain preserves the whole figure; cover crops to the box; fill stretches to it, distorting the picture — reach for it only deliberately.',
        'Import media with `slide-agent asset import` — never reference a path outside the deck.',
      ],
      elements: [
        text('cap-image-title', 'Images', TITLE, { class: ['role-title'] }),
        {
          id: 'cap-image', type: 'image', x: 560, y: 300, w: 800, h: 500, rot: 0, z: 2,
          opacity: 1, class: [], style: {}, src: 'assets/swatch.png', fit: 'contain',
          alt: 'A figure', sourceBox: null,
        },
      ],
    },
    {
      id: 'crop',
      what: 'A non-destructive crop, on images and video alike.',
      when: 'Showing part of a figure. Never re-encode or re-export to crop.',
      notes: [
        'The element box is the window; sourceBox places the *whole* image relative to it.',
        'A sourceBox larger than the box, with negative x/y, is a zoom-in on the middle.',
        'Reversible and editable later: the original file is untouched.',
      ],
      elements: [
        text('cap-crop-title', 'Cropping with sourceBox', TITLE, { class: ['role-title'] }),
        {
          id: 'cap-crop', type: 'image', x: 660, y: 300, w: 600, h: 400, rot: 0, z: 2,
          opacity: 1, class: [], style: {}, src: 'assets/swatch.png', fit: 'cover',
          alt: 'A cropped figure',
          sourceBox: { x: -300, y: -200, w: 1200, h: 800 },
        },
        text('cap-crop-caption', 'The box is the window; the source is placed behind it.', CAPTION, { class: ['role-caption'] }),
      ],
    },
    {
      id: 'mask',
      what: 'Circular masks on images and video.',
      when: 'Headshots, logos, any figure that should read as a disc rather than a rectangle. Never fake it with a cropped image file.',
      notes: [
        "maskShape: 'circle' clips the element box to its inscribed ellipse, so pair it with a square box and a sourceBox to get a true circle rather than an oval.",
        "maskShape: 'rect', or leaving the field off, is the ordinary rectangular box.",
        'Images and video behave identically here.',
        'Combine with sourceBox to move and scale the picture behind the mask; the element box is the mask itself.',
        'For merely rounded corners, use borderRadius (px) instead.',
      ],
      elements: [
        text('cap-mask-title', 'Circular masks', TITLE, { class: ['role-title'] }),
        {
          id: 'cap-mask-image', type: 'image', x: 420, y: 320, w: 440, h: 440, rot: 0, z: 2,
          opacity: 1, class: [], style: {}, src: 'assets/swatch.png', fit: 'cover', alt: 'A masked figure',
          sourceBox: null, maskShape: 'circle',
        },
        {
          id: 'cap-mask-video', type: 'video', x: 1060, y: 320, w: 440, h: 440, rot: 0, z: 2,
          opacity: 1, class: [], style: {}, src: 'assets/testclip.mp4', fit: 'cover',
          autoplay: true, loop: true, muted: true, controls: false,
          start: 0, end: null, poster: null, sourceBox: null, maskShape: 'circle',
        },
        text('cap-mask-caption', 'An image and a video, same mask.', CAPTION, {
          class: ['role-caption'], align: 'center', valign: 'middle',
        }),
      ],
    },
    {
      id: 'media-frame',
      what: 'Borders, rounded corners and visual effects on images and video.',
      when: 'Setting a figure off from the background, or de-emphasising it.',
      notes: [
        'effects apply in array order: blur (radius px), posterize (levels), grayscale (amount 0–1), and gaussianNoise (amount 0–1, frequencyCutoff 0.001–1).',
        'effects are a media control: images and video only. Do not filter text — style type through theme.css instead.',
        'borderWidth/borderColor/borderRadius work on both images and video.',
      ],
      elements: [
        text('cap-frame-title', 'Framed and filtered media', TITLE, {
          class: ['role-title'],
        }),
        {
          id: 'cap-frame-plain', type: 'image', x: 200, y: 320, w: 700, h: 440, rot: 0, z: 2,
          opacity: 1, class: [], style: {}, src: 'assets/swatch.png', fit: 'cover', alt: '',
          sourceBox: null, borderColor: '#ff3366', borderWidth: 10, borderRadius: 18,
        },
        {
          id: 'cap-frame-effect', type: 'image', x: 1020, y: 320, w: 700, h: 440, rot: 0, z: 2,
          opacity: 1, class: [], style: {}, src: 'assets/swatch.png', fit: 'cover', alt: '',
          sourceBox: null,
          effects: [
            { type: 'blur', radius: 6 },
            { type: 'posterize', levels: 6 },
            { type: 'grayscale', amount: 0.8 },
            { type: 'gaussianNoise', amount: 0.3, frequencyCutoff: 0.18 },
          ],
        },
      ],
    },
    {
      id: 'video',
      what: 'Video as a first-class object, with a non-destructive trim.',
      when: 'Any result clip. This editor exists for this.',
      notes: [
        'start/end are seconds; end: null means the end of the file. Looping honours them.',
        'autoplay/loop/muted default to true — a slide video normally plays itself. Set autoplay: false when a build starts it on a click instead.',
        'controls: true hands the audience a scrubber; normally leave it off.',
        'poster is a still shown before playback begins; null lets the first frame stand in.',
        'Only H.264/VP8/VP9/AV1 decode; `asset import` transcodes anything else.',
        'A video can be cropped, masked and framed exactly like an image.',
      ],
      elements: [
        text('cap-video-title', 'Video, trimmed and framed', TITLE, { class: ['role-title'] }),
        {
          id: 'cap-video', type: 'video', x: 460, y: 300, w: 1000, h: 500, rot: 0, z: 2,
          opacity: 1, class: [], style: {}, src: 'assets/testclip.mp4', fit: 'contain',
          autoplay: false, loop: true, muted: true, controls: false,
          start: 1, end: 5, poster: null, sourceBox: null,
          borderColor: '#111111', borderWidth: 6, borderRadius: 12,
        },
        text('cap-video-caption', 'Seconds 1–5 of the source, looping, untouched on disk.', CAPTION, { class: ['role-caption'] }),
      ],
      timeline: [
        {
          id: 'cap-video-t1',
          trigger: { on: 'click', ref: null, delay: 0 },
          action: { type: 'play', target: 'cap-video', value: null },
        },
        {
          id: 'cap-video-t2',
          trigger: { on: 'mediaEnd', ref: 'cap-video', delay: 0 },
          action: { type: 'appear', target: 'cap-video-caption', value: null },
        },
      ],
    },
    {
      id: 'shapes',
      what: 'Rectangles, ellipses, lines and arrows, including curved ones.',
      when: 'Callouts, connectors, emphasis boxes.',
      notes: [
        'An arrow’s `control` is an absolute canvas-space point making it a quadratic curve.',
        'shape: "path" carries real SVG path data, scaled from pathSize to the element box — this is how imported vector art keeps its geometry.',
        'arrowStart/arrowEnd put heads on a line or arrow at either end, or both.',
      ],
      elements: [
        text('cap-shape-title', 'Shapes and connectors', TITLE, { class: ['role-title'] }),
        {
          id: 'cap-shape-box', type: 'shape', x: 200, y: 330, w: 460, h: 240, rot: 0, z: 2,
          opacity: 1, class: [], style: {}, shape: 'rect', fill: null, stroke: '#2563eb',
          strokeWidth: 4, radius: 16, path: null, pathSize: null, arrowStart: false, arrowEnd: false,
        },
        {
          id: 'cap-shape-arrow', type: 'shape', x: 700, y: 330, w: 500, h: 240, rot: 0, z: 2,
          opacity: 1, class: [], style: {}, shape: 'arrow', fill: null, stroke: '#111111',
          strokeWidth: 6, radius: 0, path: null, pathSize: null, arrowStart: false, arrowEnd: true,
          control: { x: 950, y: 260 },
        },
        {
          id: 'cap-shape-ellipse', type: 'shape', x: 1260, y: 330, w: 460, h: 240, rot: 0, z: 2,
          opacity: 1, class: [], style: {}, shape: 'ellipse', fill: '#fde68a', stroke: null,
          strokeWidth: 2, radius: 0, path: null, pathSize: null, arrowStart: false, arrowEnd: false,
        },
        {
          id: 'cap-shape-line', type: 'shape', x: 200, y: 660, w: 700, h: 2, rot: 0, z: 2,
          opacity: 1, class: [], style: {}, shape: 'line', fill: null, stroke: '#94a3b8',
          strokeWidth: 2, radius: 0, path: null, pathSize: null, arrowStart: false, arrowEnd: false,
        },
        {
          id: 'cap-shape-path', type: 'shape', x: 1000, y: 620, w: 720, h: 160, rot: 0, z: 2,
          opacity: 1, class: [], style: {}, shape: 'path', fill: null, stroke: '#16a34a',
          strokeWidth: 5, radius: 0, arrowStart: false, arrowEnd: false,
          path: 'M0,140 C120,10 240,10 360,80 S600,150 720,20',
          pathSize: { w: 720, h: 160 },
        },
        text('cap-shape-caption', 'A rule, and real SVG path data scaled to its box.', CAPTION, { class: ['role-caption'] }),
      ],
    },
    {
      id: 'builds',
      what: 'Timeline builds: reveal objects on click or after the previous step.',
      when: 'Walking an audience through a slide one point at a time.',
      notes: [
        'An entry is a trigger (click / afterPrev / withPrev / mediaEnd) plus an action.',
        'Every timeline entry must target an element id on the same slide.',
        'Objects with no build are visible from the start.',
        "An appear with value: 'byParagraph' on a text element reveals it one paragraph (or list item) at a time, in document order — one click each, or a cascade when triggered afterPrev/withPrev.",
        'withPrev fires together with the step before it; afterPrev fires on its own after that step, with an optional delay in ms.',
        "The other actions are disappear, play/pause (media), seek (value: seconds) and addClass/removeClass (value: the class name) — the last two are the hook for anything theme.css can animate.",
      ],
      elements: [
        text('cap-build-title', 'Builds', TITLE, { class: ['role-title'] }),
        text('cap-build-1', 'First this appears with the slide, then leaves.', { x: 160, y: 320, w: 1600, h: 100 }),
        text('cap-build-2', 'Then this, on a click.', { x: 160, y: 440, w: 1600, h: 100 }),
        text('cap-build-3', 'And this, half a second later.', { x: 160, y: 560, w: 1600, h: 100 }),
        text(
          'cap-build-list',
          '<ul><li>Then these list items,</li><li>one click at a time,</li><li>from a single build entry.</li></ul>',
          { x: 160, y: 680, w: 1600, h: 260 },
          { paragraphSpacing: 16 },
        ),
      ],
      timeline: [
        {
          id: 'cap-build-t1',
          trigger: { on: 'click', ref: null, delay: 0 },
          action: { type: 'appear', target: 'cap-build-2', value: null },
        },
        {
          id: 'cap-build-t2',
          trigger: { on: 'withPrev', ref: null, delay: 0 },
          action: { type: 'disappear', target: 'cap-build-1', value: null },
        },
        {
          id: 'cap-build-t3',
          trigger: { on: 'afterPrev', ref: null, delay: 500 },
          action: { type: 'appear', target: 'cap-build-3', value: null },
        },
        {
          id: 'cap-build-t4',
          trigger: { on: 'click', ref: null, delay: 0 },
          action: { type: 'appear', target: 'cap-build-list', value: 'byParagraph' },
        },
      ],
    },
    {
      id: 'morph',
      what: 'Animated transitions between slides, pairing objects by identity.',
      when: 'A derivation, a growing diagram, a figure that moves and scales.',
      notes: [
        'Give the same morphId to the objects that are "the same thing" on both slides.',
        'Set morphFromPrevious: true on the *later* slide.',
        'Unpaired objects cross-fade; morphDuration on the later slide sets the timing.',
        "deck.morphEasing picks the motion curve: 'ease-in-out' (default), 'ease-out' (snappy start, soft landing), or 'linear'.",
      ],
      elements: [
        text('cap-morph-title', MORPH_NAME, TITLE, { class: ['role-title'] }),
        text('cap-morph-term', '$E = mc^2$', { x: 260, y: 420, w: 700, h: 200 }, {
          class: ['role-title'], morphId: 'cap-morph-equation',
        }),
      ],
    },
    {
      id: 'morph-target',
      what: 'The second half of the pair: same identity, new position.',
      when: 'Always authored together with the slide before it.',
      notes: ['This slide carries morphFromPrevious: true and its own morphDuration.'],
      slide: { morphFromPrevious: true, morphDuration: 1000 },
      elements: [
        text('cap-morph2-title', 'The same object, moved', TITLE, { class: ['role-title'] }),
        text('cap-morph2-term', '$E = mc^2$', { x: 1000, y: 640, w: 700, h: 200 }, {
          class: ['role-title'], morphId: 'cap-morph-equation',
        }),
      ],
    },
    {
      id: 'groups',
      what: 'Objects grouped so they select, move, resize and rotate as one.',
      when: 'A labelled box, an icon with its caption, a diagram node: pieces that belong together.',
      notes: [
        'groups lists the ids of the groups an element belongs to, outermost first; every element naming a group is in it. In authored HTML it is data-groups="outer inner".',
        'A group needs two or more pieces. Group ids are any unique word; groups nest by listing more than one.',
        'Members are still ordinary elements: builds, Morph and styling address them one by one.',
      ],
      elements: [
        text('cap-groups-title', 'Pieces that move together', TITLE, { class: ['role-title'] }),
        {
          id: 'cap-groups-box', type: 'shape', x: 660, y: 400, w: 600, h: 260, rot: 0, z: 2,
          opacity: 1, class: [], style: {}, shape: 'rect', fill: '#dbeafe', stroke: '#2563eb',
          strokeWidth: 4, radius: 16, path: null, pathSize: null, arrowStart: false, arrowEnd: false,
          groups: ['cap-groups-node'],
        },
        text('cap-groups-label', 'Encoder', { x: 700, y: 470, w: 520, h: 120 }, {
          class: ['role-heading'], align: 'center', valign: 'middle', z: 3, groups: ['cap-groups-node'],
        }),
      ],
    },
    {
      id: 'layouts',
      what: 'A slide built on one of the deck’s layouts: the layout places the boxes and the theme styles them.',
      when: 'Whenever a layout fits, which is most slides. A slide made of slots follows every later change to the layout or the theme; a slide of hand-placed boxes does not.',
      notes: [
        'On the `<section>`: `data-layout="standard"` (title + body), `"title"`, or the id of one of the deck’s own layouts. `style.layouts` in `slide-agent context` lists every layout with its slots.',
        'On each box: `data-layout-slot` — `title`, `subtitle`, `body`, `caption`, numbered like `body-2` for columns. Write the words; the position, box, font, size and colour come from the layout and the theme, whatever the page’s own CSS says.',
        'A slot is one text box. Everything written inside it — sub-headings, paragraphs, lists, bold or coloured words — is that box’s content: `<div data-layout-slot="body"><p><b>Finding</b></p><p>…</p><ul><li>…</li></ul></div>`. A sub-heading tag arrives as a bold paragraph, and sizes set on blocks inside a slot are dropped. A slot that holds a picture or a table is not one text box and is split into objects.',
        'Choose the layout whose slots match the content, and put a second column in `body-2` rather than building columns by hand. A slot left empty while the page adds text boxes of its own is reported in apply’s `warnings` with the layouts that would fit; when none does, use `data-layout="freeform"`.',
        '`slide-agent new [--layout <id>]` writes a page whose sections already carry the layout’s slots, each where the layout puts it.',
        'A slot left out of the page is added as an empty prompt, which is hidden when presenting. Content that fits no slot is an ordinary box beside them: give it a role class, not inline type.',
        'A layout may set its own font, weight or size on a placeholder (in the layout editor); that outranks the theme on every slide of the layout.',
      ],
      elements: [
        text('cap-layout-title', 'Placed by the layout', TITLE, { class: ['role-title'], layoutPlaceholder: 'title' }),
        text('cap-layout-body', 'The body slot: written as words, styled by the theme.', { x: 120, y: 252, w: 1680, h: 700 }, {
          class: ['role-body'], layoutPlaceholder: 'body',
        }),
      ],
    },
    {
      id: 'background',
      what: 'A slide background colour, and the other slide-level properties.',
      when: 'Section dividers; hiding a slide; picking a geometry preset.',
      notes: [
        'A background image covers the canvas; text on it needs contrast.',
        "layout is a geometry preset — 'freeform' (default), 'standard' (title + body), 'title', or the id of one of the deck's own layouts (deck.customLayouts, made in the layout editor) — and themes may decorate it but never own its positions.",
        "layoutMasterId and layoutPlaceholder are the links between layout masters and their placeholders; in authored HTML name a layout and its slots instead (see the layouts capability) and never write these fields yourself.",
        'skipped: true keeps a slide in the deck and editable but steps over it when presenting. Use it instead of deleting a slide you may want back.',
        'notes is the presenter-view script for the slide; name is the label in the slide rail.',
        "sections group slides under named, foldable headers in the rail: deck.sections lists { id, name } (set with updateDeck), and a slide's section names the one it is in; a slide without one is in the section of the slide before it. An entry with a parent (a section's id) is a subsection of that section, and a slide names it the same way. In authored HTML a slide's section is data-section=\"<id>\"; outline entries in context name it.",
      ],
      slide: { background: { color: '#0f172a', image: null } },
      elements: [
        text('cap-bg-title', 'Section divider', TITLE, {
          class: ['role-title'], style: { color: '#f8fafc' },
        }),
      ],
    },
    {
      id: 'background-image',
      what: 'A full-bleed background photograph behind the whole slide.',
      when: 'Title slides and section openers with an image behind the type.',
      notes: [
        'background.image is deck-relative, covers the canvas, and sits behind every element.',
        'Type over a photograph needs its own contrast: set an explicit light colour, or lay a translucent shape between the picture and the text.',
      ],
      slide: { background: { color: null, image: 'assets/swatch.png' } },
      elements: [
        text('cap-bgimage-title', 'Full-bleed', TITLE, {
          class: ['role-title'], style: { color: '#ffffff' },
        }),
      ],
    },
    {
      id: 'comments',
      what: 'Review comments, on a slide or on a single object.',
      when: 'Humans leave you instructions here. Read them first, reply, resolve what you finish.',
      notes: [
        'comments: [{id, author, text, ts, resolved}] lives on a slide and on any element.',
        'CLI: `slide-agent comments <deck>` lists every comment with its 1-based slide number; --resolve <id> marks one done; --add <text> --slide/--element <id> replies.',
        'In a live collaboration session: await window.agent.seeComments() and await window.agent.resolveComment(id); GET /api/comments serves the same rows.',
        'Resolve what you acted on. Never delete a human’s comment.',
      ],
      elements: [
        text('cap-comments-title', 'Comments are instructions', TITLE, { class: ['role-title'] }),
        text(
          'cap-comments-body',
          'This paragraph carries a comment asking for a rewrite.',
          { x: 160, y: 320, w: 1600, h: 200 },
          {
            comments: [{
              id: 'cap-comment-1',
              author: 'vincent',
              text: 'Tighten this to one line.',
              ts: '2026-01-01T09:00:00.000Z',
              resolved: false,
            }],
          },
        ),
      ],
    },
    {
      id: 'web-element',
      what: 'A sandboxed web page — an interactive chart, a demo, a Claude artifact — running live inside its box.',
      when: 'Content that needs JavaScript: hover states driven by script, sliders, live simulations, a page somebody already built. Static markup should be ordinary slide objects instead.',
      notes: [
        'Import a complete HTML document with `slide-agent web import <deck> page.html [--after <slideId>] [--title <text>]`; it lands in assets/web/, content-hashed, as a full-canvas slide. The JSON reply names the src.',
        'In an authoring page, `<div data-element="web" data-src="assets/web/page.a1b2c3d4.html" data-title="…" style="width:…;height:…"></div>` places one anywhere; its CSS box is its geometry like any element.',
        'The page runs in an iframe with sandbox="allow-scripts": scripts yes, but no access to the deck, the app, other slides, the network at presentation time (author with inlined data and assets), popups or navigation. Remote URLs are refused.',
        'The import writes a small runtime that exposes window.deckwerk — onActive(fn), onInactive(fn), onStep(fn), next(), prev() — and forwards unhandled arrow/space keys so a focused page never traps the presenter.',
        'Design for the element box (usually the 1920×1080 canvas) with no scrolling. Clicks inside the page go to the page while `interactive` is true; set it false to have them advance the deck.',
        'Nothing inside the page is a slide object: it cannot be restyled with the inspector, Morphed, or auto-fitted. Set `poster` to a still for PDF export and thumbnails.',
      ],
      elements: [
        text('cap-web-title', 'A live web page, sandboxed', TITLE, { class: ['role-title'] }),
        {
          id: 'cap-web', type: 'web', x: 160, y: 300, w: 1600, h: 640, rot: 0, z: 2,
          opacity: 1, class: [], style: {},
          src: 'assets/web/chart.a1b2c3d4.html', poster: null, interactive: true, title: 'Papers per year',
        },
      ],
    },
    {
      id: 'plot',
      what: 'A line or grouped-bar plot drawn from its own data, in one fixed, quiet style.',
      when: 'Numbers across a numeric axis or across categories: training curves, sweeps, ablation bars. The plot stays an editable object — a human double-clicks it to change data, colours and axes — so prefer it to a hand-drawn SVG or a screenshot of a chart.',
      notes: [
        'In an authoring page: `<div data-element="plot" data-plot=\'{"title":"…","xValues":[…],"series":[{"name":"…","values":[…]}]}\' style="width:780px; height:470px;"></div>`. The box needs a width and a height; its CSS box is its geometry like any element. Whatever is inside the div is ignored and redrawn.',
        '`slide-agent plot [deck] spec.json [--size WxH]` validates a description and prints that markup with the drawing inside it, so the authoring page shows the real plot in a browser.',
        'Every field but the data has a default: kind "line", legend "top-right", grid and markers on, lineWidth 3, textSize 22. Series without a color take a built-in cycle, and `colors` (title, axis, grid, halo) left out come from the deck theme; an explicit null follows the slide’s own ink instead.',
        '`xValues` is the shared x column: all numbers gives a numeric axis, any string makes it categories. A bar plot always treats it as categories and starts its y axis at zero.',
        'Each series’ `values` align with `xValues`; null is a missing sample, which is how series sampled at different x values share one column (the line skips the gap).',
        '`yMin`/`yMax`/`xMin`/`xMax` pin an axis end; null fits the data to round ticks. `legend` is top-right, top-left, bottom-right, bottom-left or none, and only named series appear in it. `xLabel` and `yLabel` are optional axis titles; state the direction in `title` ("FID (lower is better)") rather than adding a y title.',
        'The drawing is laid out for the element box: resizing gives the data more room and leaves the type alone. `textSize` scales every measure at once. Text inherits the slide font.',
      ],
      elements: [
        text('cap-plot-title', 'Plots from data, in the deck’s style', TITLE, { class: ['role-title'] }),
        {
          id: 'cap-plot-line', type: 'plot', x: 160, y: 320, w: 780, h: 470, rot: 0, z: 2,
          opacity: 1, class: [], style: {},
          kind: 'line', title: 'FID (lower is better)', xLabel: 'CFG scale', yLabel: '',
          xValues: [3, 3.25, 3.5, 3.75, 4, 4.25, 4.5, 4.75, 5],
          series: [
            { name: 'baseline', color: '#c9cad1', values: [8.91, null, 8.75, null, 9, null, 9.5, null, 10.05] },
            { name: 'ours', color: '#2ca300', values: [9.86, 9.44, 9.15, 8.94, 8.88, 8.85, 8.85, 8.89, 8.99] },
          ],
          yMin: null, yMax: null, xMin: null, xMax: null,
          legend: 'top-right', grid: true, markers: true, lineWidth: 3, textSize: 22,
          colors: { title: '#e7e7e6', axis: '#989ca7', grid: '#22252f', halo: '#0a0b0f' },
        },
        {
          id: 'cap-plot-bar', type: 'plot', x: 980, y: 320, w: 780, h: 470, rot: 0, z: 3,
          opacity: 1, class: [], style: {},
          kind: 'bar', title: 'Accuracy by dataset', xLabel: '', yLabel: 'Top-1 (%)',
          xValues: ['CIFAR', 'ImageNet', 'Places'],
          series: [
            { name: 'baseline', color: '#c9cad1', values: [91, 76, 54] },
            { name: 'ours', color: '#5b6cf5', values: [94, 81, 59] },
          ],
          yMin: 0, yMax: 100, xMin: null, xMax: null,
          legend: 'top-left', grid: true, markers: false, lineWidth: 3, textSize: 22,
          colors: { title: null, axis: null, grid: null, halo: null },
        },
      ],
    },
    {
      id: 'html-element',
      what: 'An escape hatch element holding arbitrary markup.',
      when: 'A small structure the object model has no vocabulary for — for example a tight two-column flow inside one box. Reach for real text, table, image, and shape elements first.',
      notes: [
        'The markup renders as-is inside the element box. Nothing measures it, so overflow is yours to catch — render or screenshot the slide.',
        'It is one opaque object to the editor: a human cannot select or restyle its parts with the inspector, and auto-fit does not apply.',
        'theme.css applies to it like any other element, so use the deck’s own classes inside the markup.',
        'Hybrid imports can set sandboxed, css, and fallbackReason. These fields isolate captured author styles and explain why the region stayed HTML.',
      ],
      elements: [
        text('cap-html-title', 'Raw markup, when nothing else fits', TITLE, { class: ['role-title'] }),
        {
          id: 'cap-html-table', type: 'html', x: 160, y: 320, w: 1600, h: 400, rot: 0, z: 2,
          opacity: 1, class: ['role-body'], style: {},
          html: '<table style="width:100%;border-collapse:collapse">'
            + '<tr><th style="text-align:left">Model</th><th style="text-align:left">FVD</th></tr>'
            + '<tr><td>Ours</td><td>112</td></tr>'
            + '<tr><td>Baseline</td><td>289</td></tr></table>',
        },
      ],
    },
  ];
}
