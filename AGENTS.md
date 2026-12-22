# Working on a deck as an agent

This is the repository's full reference for agents. Read the part that matches
your task; the rest is lookup.

| Your task | Read |
| --- | --- |
| Change DeckWerk's code | [Changing this repository](#changing-this-repository) |
| Add or edit slides | [Authoring a deck](#authoring-a-deck) |
| Work on a deck hosted on another machine | [Connecting to a hosted deck](#connecting-to-a-hosted-deck-from-another-machine) |
| Look up a command or a rule | [The CLI](#the-cli), [Deck invariants](#deck-invariants) |

The one idea behind authoring: **you edit an HTML file; the editor watches it
and syncs what you saved into the presentation.** An agent never talks to the
Electron app directly and should almost never touch `deck.json`.

## Changing this repository

### Tests

- **Run only the targeted tests that cover your change**, unless the user or
  the task asks for broader coverage.
- Pure unit tests run inside a sandbox: `npx vitest run test/<name>.test.ts`.
- A single Electron suite runs with its tier's config, as CI does:
  `npx vitest run --config vitest.browser.config.ts test/<name>.test.ts`
  (or `vitest.serial.config.ts`). The default config also works.
- `npm test` runs three tiers and summarises them
  (`scripts/run-test-tiers.cjs`): `test:unit` (jsdom and Node, one worker per
  core), `test:browser` (suites that launch Electron, a few at a time) and
  `test:serial` (suites sharing machine-wide state such as the OS clipboard or
  presentation windows, one at a time). A file's tier is derived from its
  imports and the clipboard chords it sends (`test/testTiers.ts`), so a new
  Electron suite needs no registration.
- Run a full `npm test` only when explicitly required, and outside restricted
  sandboxes. The integration suites bind localhost and launch real
  Electron/Chromium, ffmpeg, importer, semaphore and filesystem-watcher
  processes; in a sandbox they fail as misleading `EPERM`, timeouts, `EMFILE`
  or null child-process exits. `npm test` has a fail-fast preflight for the
  localhost restriction.
- Desktop-app suites launch the real app from one shared electron-vite build
  (`test/support/desktopApp.ts`), cached under the OS temp directory by source
  hash, with every window hidden. **Never point a test at the checkout's
  `out/`** (it is whatever was last built by hand), and never leave a suite
  skipping itself when a build is missing.

### UI consistency

Every new UI element must match the rest of the application. Reuse the shared
chrome and established component styles for all controls: buttons, dropdowns,
text fields, text areas, toggles, colour pickers. Do not ship a browser-native
default or a one-off visual treatment. Check the control's normal, hover,
focus, disabled and open states against neighbouring UI before calling the
work complete.

### Long-running operation feedback

Any user-initiated operation that can take longer than roughly 500 ms must
show activity. This covers open, create, import, export, Save As, media
processing, rendering and similar filesystem or subprocess work.

- Delay the indicator 500 ms so fast operations stay quiet.
- Use the shared status/progress chrome, never a one-off loader.
- Prefer specific, changing phase text naming the file or resource being
  read, written, copied, rendered, uploaded or converted.
- Report determinate progress when totals are known, otherwise an
  indeterminate indicator.
- Clear the busy state on success, cancellation and failure, and leave a
  useful completion or error message.

### Reliability rules

The September 2026 reliability review confirmed 23 editing, selection, undo
and collaboration bugs, traced them to a handful of architectural seams, and
left guards. These rules keep the seams closed.

- **Comments are not invariants.** A rule another call site can silently
  violate (coalesce-key ordering, mode exclusivity, teardown symmetry) must be
  owned by a type or a single function, or asserted by a checker
  (`renderInvariants.ts`, `selectionInvariants.ts`). If you are writing "must
  not" or "must always" in a comment, add the assertion.
- **New interaction ⟹ new fuzz op.** A change that adds a gesture, panel
  control or editing mode adds an operation to the cross-context fuzz alphabet
  (`test/crossContextFuzzBrowser.test.ts`) or the relevant fuzz walk, in the
  same PR. Single-textbox fixtures hid cross-box selection bugs for months.
- **Bug fixes land red-to-green.** No fix merges without the failing
  real-input test that proves it. The `*Bugs.test.ts` suites show the
  conventions: real CDP key and pointer input, soundness controls, `// BUG:`
  markers while red.
- **Measurement is not an edit.** Renderer observations (auto-height fits)
  commit with `{ measurement: true }`: no undo slot, no dirty flag, no history
  churn, no broadcast.
- **Harness recoveries are findings.** Test helpers that repair lost
  selections or sessions must record it (`recordRecovery`); a silent retry
  hides exactly the bug class these suites exist to catch.
- **Text-edit sessions** (each guarded by a test):
  - Commit targets resolve by element id deck-wide, never through
    `slideIndex` at fire time.
  - A formatting, list or table commit *claims* the coalesce key
    (`advanceClaimedTextEditKey`).
  - Seals never run mid-IME-composition.
  - `authoredTextHtml` strips every piece of editor-only chrome the session
    stamps on the DOM.
  - Everything `beginTextEdit` sets on a node, `commitTextEdit` removes.
- **Collaborative editing:**
  - The element being edited adopts remote html when nothing local is unsent
    (`adoptRemoteEditedHtml`).
  - Commits never re-assert a stale DOM over a store that moved past the
    session's sync point.
  - Remote decks landing mid-transaction are rebased, not applied
    (`applyRemote`/`txnBase`).
  - A rebuild that ends an edit session re-enters it with the caret restored
    (`processEditReentry`).

**OS-event input smoke tier** (`npm run test:osinput`,
`test/osInputSmokeBrowser.test.ts`, `test/support/osInput.ts`). Every other
browser tier injects input through CDP, which exercises Chromium's pipeline
but nothing above it. This tier is macOS-only and opt-in
(`RUN_OS_INPUT_SMOKE=1`; it never runs in CI). It launches the real desktop
app in a visible frontmost window and sends genuine OS keystrokes and clicks
through System Events, covering native menu and accelerator routing (real
Cmd+B, Cmd+Z) and real inter-application focus loss. It needs Accessibility
permission for the terminal app (System Settings > Privacy & Security >
Accessibility); once opted in, a missing permission is a loud failure, never a
silent skip. It steals keyboard and focus while it runs.

### Code invariants

- **Plots have one description**, `PlotSpecSchema` in `src/shared/deck.ts`.
  Every surface reads it through `completePlotSpec` (`src/shared/plot.ts`):
  `data-plot`, `slide-agent plot`, a mirror's `./deck plot` and the plot
  dialog. Authored descriptions are strict (an unknown key is an error); decks
  on disk are read leniently so an older build opens a newer deck. Adding a
  field means: the schema; a line in `src/shared/plotReference.ts` (the brief,
  `plot --help` and the capability are generated from it, and
  `test/plotReference.test.ts` fails until the line exists); the drawing in
  `src/shared/plotSvg.ts`; and a case in `test/plotKinds.test.ts`. Axis
  arithmetic lives in `src/shared/plotScale.ts`. `plotProblems` is where
  "valid but will not draw" is said, once, for every surface.
- **The morph transition is named Morph** (it shipped as "Magic Move" until
  2026-09). Its fields are `morphId`, `morphFromPrevious`, `morphDuration` and
  `morphEasing`; its HTML attributes are `data-morph`,
  `data-morph-from-previous` and `data-morph-duration`. Retired spellings
  still load: `src/shared/fieldAliases.ts` maps them on the way in, for decks,
  authored HTML and agent requests alike. Renaming a field means adding a row
  there, never teaching a reader two names. Renaming what the user reads means
  editing `MORPH_NAME` in `src/shared/featureNames.ts`, which every label,
  tooltip and undo entry interpolates.

### Reporting bugs

When a bug in the editor, presenter, CLI, importers or exporters comes up
(the user describes one, or you hit one), offer to write it up. Follow the
`bug-report` skill in `.claude/skills/bug-report/SKILL.md`: pin the bug down,
collect the environment, search `vsitzmann/deckwerk` for duplicates, show the
user the exact title and body, and file with `gh` only after an explicit yes.
Agents in other harnesses can read that file directly.

## Authoring a deck

### The loop

```bash
slide-agent context                                    # 1. the outline
slide-agent inspect --html --selected > edit/work.html # 2. export a range
#                                                        3. edit and save it
```

There is no fourth step. With the editor open, saving `edit/work.html` updates
exactly those slides a moment later (a large file can take several seconds to
lay out), as one named, undoable change. Keep editing and keep saving.

1. **`context` is the map**: every slide in order with its id and title, the
   text roles the deck uses, and whether the editor is live. It takes no
   flags and always covers the whole deck. Use it to find "the middle of the
   talk" without reading the talk.
2. **`inspect --html` is the export**: a complete web page that, opened in a
   browser, *is* the slide at its true 1920×1080, with the deck's `theme.css`
   and real assets. It is the same document the editor measures, so what the
   browser shows is what the deck gets (checked slide by slide against the
   projector's renderer). Reload to see a change; save to put it in the deck.
3. **Edit it as a web page**: flexbox, grid, semantic HTML. The browser
   computes the geometry and the editor bakes it into ordinary draggable
   objects. Adding, deleting and reordering `<section>`s adds, deletes and
   reorders those slides. Slides outside the exported range are never touched.

**Naming a slide.** Wherever a command takes `--slide`, it takes the slide's
id *or* its 1-based number: the number the editor's rail shows, that `context`
and `comments` print, and that a person says aloud. "My slide 44 is ugly" is
`--slide 44`; with its neighbours, `--slide 43,44,45`.

Two rules about the file:

- **Keep it in `edit/`.** Its `<base href="../">` is what makes
  `assets/figure.png` and `theme.css` resolve; moved, the page stops looking
  like the slide.
- **Re-read it after each sync.** After every successful sync the editor
  rewrites the file in place: each new `<section>` gets the `data-slide-id`
  the compile assigned, and the scope marker is updated to what the file now
  governs. This makes the loop idempotent (saving the same file again replaces
  those slides rather than inserting them twice), and it means dropping a
  section deletes that slide on the next save. Do not edit a stale copy.

### Resolve the visual direction before creating slides

Treat the existing deck as the default style brief. When it has a coherent
visual language, match its typography, palette, spacing, density, composition,
imagery, diagram treatment and level of ornament, unless the user asks for a
restyle. New slides should feel native to the deck, not like a separate
template or a sales pitch. "Professional" does not mean elaborate: do not add
decorative cards, gradients, badges or oversized marketing copy to make a
slide look designed.

If neither the user's request nor clear examples in the deck constrain the
style (the deck is blank, inconsistent, or too sparse to set a precedent), ask
the user one brief question before authoring. Offer a few concrete directions,
including a basic, understated one. Never silently choose a more elaborate
aesthetic. If the style is constrained, proceed without asking.

### Adding slides vs. changing them

These are two different files, and picking the wrong one is how a slide gets
destroyed. Decide which you are doing *before* you open an editor.

| Intent | The file to write | What a save does |
| --- | --- | --- |
| Add slides | `slide-agent new > edit/add.html` | only ever inserts |
| Change, reorder or remove existing slides | `slide-agent inspect --html --slide … > edit/work.html` | replaces, inserts, deletes and reorders the range it names |

**Use `slide-agent new` to add.** It writes the same browser-openable skeleton
as an export (canvas box, `theme.css`, type rules, `<base>`) but with no slide
ids and no scope marker, so nothing in the deck is at risk however you edit
it. `--count <n>` gives n starter sections; `--layout <id>` writes sections
that already carry that layout's slots; `apply --after <slideId>` places them
somewhere other than the end. Untouched starter sections are ignored, so
redirecting `new` into `edit/` and editing in place is safe.

**Never copy an export to author new slides.** An export carries a
`slide-editor-scope` marker in its `<head>` recording the slides it governs,
and a copy inherits it. Replace the copy's contents with a new slide and
saving does not add a slide: it **deletes** every slide the original exported.

Inside an exported file three rules decide everything (the file states them in
a comment next to its marker):

- Editing inside a section that has a `data-slide-id` **replaces** that slide.
- A section with `class="slide"` and no `data-slide-id` **adds** a slide.
- Removing a section that was exported here **deletes** that slide.

To add a slide next to slide 44, keep slide 44's section where it is and put a
new id-less section beside it. If you duplicate slide 44's section as a
starting point, **delete the copy's `data-slide-id`**; left in, the file names
one slide twice, which is refused.

### Check what happened

- **Read `changes`.** Every `apply` reports `replaced`, `inserted`, `deleted`
  and `moved`, each naming ids; a watched save says the same in the editor's
  status message. If `deleted` is not empty and you did not mean to delete a
  slide, undo in the editor (the sync is one undo entry) before saving that
  file again.
- **Know when a save has landed.** The editor stamps the assigned ids into
  your file after each successful sync. Until then the save is still
  compiling; a page with much text or many sections can take ten seconds or
  more. Rather than poll, run `slide-agent apply . --html edit/work.html`
  after saving: with the editor open it hands the file to the editor, waits
  for that one compile, and prints `changes`. The editor compiles a given
  document once, so the watched save and the apply do not add up.
- **If `apply` times out, do not apply again.** The editor may still land the
  change. Check `slide-agent context` first; the id write-back makes a double
  apply harmless only once the file has been stamped.
- **With the editor closed** there is no watcher. `slide-agent apply . --html
  edit/work.html` does the identical thing explicitly.
- **Fix `overflows`.** `apply`'s reply lists every text element in the applied
  slides whose content still spills past its box after auto-fit has settled,
  with how far (`beyond`, in canvas pixels) and the size auto-fit reached. A
  non-empty list means clipped text: shorten the text, enlarge the box, reduce
  the size, or set `data-autofit="true"`. Do not render a PNG to look for it.
- **Name the change.** Every generated authoring page contains
  `<meta name="deckwerk-change-label" content="">`. Fill `content` with a
  concise description of the intent before saving, so History records the work
  and not the transport filename. Left empty, DeckWerk derives a structural
  label such as `Added 2 slides`.

`slide-agent validate` adds three checklists. Each also lists deliberate
cases, so an entry is a prompt to look, not an error.

- `overflows`: every element whose authored box extends past the canvas, from
  geometry alone (deliberate bleeds appear too).
- `themeDrift`: every text box the theme cannot fully style, because it names
  no role or sets a font, size, weight or colour of its own. An empty list
  means the slide follows the deck's design.
- `importGaps`: content that came in as a placeholder (see
  [Repair import gaps](#repair-import-gaps)).

Scope it to the slides you are editing with `--slide <id|number>` (repeatable
or comma-separated) or `--selected`; structural `errors` stay deck-wide.

Use `slide-agent capabilities` for the data attributes that carry builds,
Morph, crops, video trim and KaTeX. Use `render` only when you want a PNG to
look at.

### Layouts, slots and text roles

**Use the deck's layouts and text roles before anything else.** The layout
places each box and the theme styles it, so the slide follows every later
design change.

- **Name a layout on the `<section>`**: `data-layout="standard"`, `"title"`,
  or one of the deck's own from `style.layouts` in `context`. Pick the layout
  whose slots match the content; two columns are `body` and `body-2`. Use
  `data-layout="freeform"` when none fits.
- **Name a slot on each box**: `data-layout-slot="title"`, `body`, `body-2`,
  `caption`… Write everything a slot holds inside its one box: sub-headings,
  paragraphs and lists become that slot's single editable text box (a
  sub-heading arrives as a bold paragraph).
- **Do not leave a slot empty beside boxes of your own.** `apply` warns and
  lists the layouts that would fit.
- **Content that fits no slot** is a box of your own with a role class
  (`role-title`, `role-heading`, `role-body`, `role-caption`) and no font,
  size or colour set on it. Text that names no role is given one from its tag
  or size, and anything that differs from the role is kept as an override.
  Both are listed in `apply`'s `warnings` and under `themeDrift`, and the next
  theme change replaces such overrides.
- **A picture with a caption** is
  `<figure><img …><figcaption>…</figcaption></figure>`. The caption becomes
  the picture's attached caption box (the one the editor adds under a pasted
  picture), in the theme's caption type, kept against the picture as it moves.
  Write the `<figcaption>` before the picture, or lay the figure out as a row,
  and the caption stays above or beside it (`data-caption-side` on an exported
  caption says which: `top`, `left` or `right`). A caption written as a
  paragraph, or inside a column's slot, is attached to nothing.
- **Never push text about with a margin, padding or indent on the paragraphs
  inside a text box.** The editor has no control for them, so `apply` drops
  them and says so. The gap between paragraphs is `data-paragraph-spacing` on
  the box.
- **When a column holds text and a picture**, the text goes first in the slot
  and the picture is placed below it.
- A slot's text box is always painted behind the pictures, captions, tables
  and plots of its slide, so those stay easy to select. `apply` also warns
  when a page of your own names no layout, or sets text under a picture that
  is not its `<figcaption>`.

**Write semantic markup; put reusable classes in `theme.css`.** The compile
bakes layout from any CSS, keeps a dissolving container's paint (background,
border, radius) wherever it was styled, keeps a `<ul>`/`<ol>` as one list
object, and preserves a container that mixes prose with blocks verbatim. It
cannot carry a file-local `<style>` block into the deck: text colour and fonts
from such classes affect only the preview. Define them in `theme.css`, which
the deck loads.

**Edit style attributes as attributes, not as text.** The export
entity-escapes quotes inside `style="…"`, so a font stack reads
`font-family:&quot;Avenir&quot;, sans-serif`. A regex that scans for `;` stops
inside `&quot;` and leaves a truncated declaration. The failure is silent: the
browser's CSS parser treats the dangling quote as an unterminated string and
swallows every declaration after it, so the compile bakes defaults for
properties you never touched. Parse the file with a real HTML parser, or treat
`&quot;` and `&#39;` as atoms in any pattern that edits a style attribute.
Deck-wide restyles rarely need this: delete the inline declaration and put the
replacement in `theme.css`.

### What your markup becomes

Everything below arrives as an ordinary object you can drag, restyle and pair
with Morph. Write the markup you would write anyway.

- **Text**: any text-bearing tag (headings, `<p>`, `<blockquote>`, `<li>`,
  `<dt>`/`<dd>`, `<figcaption>`, `<small>`, `<cite>`) and its inline markup. A
  `<ul>`/`<ol>` stays one object, markers and all. A hand-written `<table>`
  becomes an editable deck table with the column widths the browser measured.
  The player draws an unstyled table as a plain 1px grid; a designed table
  resets that first (`.results th, .results td { border: 0 }` in `theme.css`)
  and then adds only the rules it wants.
- **Equations**: write every equation, symbol and formula as LaTeX inside the
  text it belongs to: `$…$` inline, `$$…$$` for a display equation on its own
  line, `\$` for a literal dollar sign. KaTeX renders it in the editor, the
  player and exports, and the source stays editable. Never build maths from
  `<sub>`/`<sup>`, Unicode symbols, positioned text boxes, an inline SVG or a
  picture of an equation. `slide-agent capabilities latex` has an example.
- **Media**: `<img>` and `<video>`. A border, radius, circular mask, ring
  shadow or backdrop colour on the media, *or on a frame that wraps only that
  media*, becomes the picture's own, so a framed photograph is one object. The
  deck paints a media border inside the box, so the frame lands on the
  picture's outer edge.
- **Crops**: `object-fit: cover/contain` with a non-default `object-position`
  is a crop, measured into the deck's own `sourceBox`, so the crop tool picks
  up the framing you chose. A circular mask always becomes a crop. Plain
  centred `cover` stays implicit, so the picture keeps re-covering when its
  box is resized.
- **Shapes**: a `<div>` with a background or border becomes a rect or ellipse
  behind its children. An inline `<svg>` that draws exactly *one* primitive
  (`rect`, `circle`, `ellipse`, `line`, `path`, `polygon`, `polyline`) becomes
  that shape: a `<line>` with `marker-end` is a real arrow, and a single
  `<path>` keeps its `d` and its viewBox.
- **Plots**: `<div data-element="plot" data-plot='{…}' style="width:780px;
  height:470px;">` is drawn from the JSON in `data-plot`, in the deck's plot
  style. It needs a width and a height; anything inside the div is scenery and
  is redrawn. One description covers lines over a shared x (`xValues` plus
  `values` per series), series with their own points (`points: [[x, y], …]`),
  and grouped, stacked, upright or sideways bars (`"kind":"bar"`, `stacked`,
  `orientation`, `totals`), with per-series `line`, `marker`, `hollow`,
  `labels` and `pattern`, and `yScale: "log"` and `yTicks` on the axes. An
  unknown field is an error. The plot stays an object: a human double-clicks
  it to edit data and colours. `slide-agent plot [deck] spec.json [--size
  WxH]` validates a description and prints the markup with its drawing;
  `slide-agent plot --help` lists every field with its default. **Use a plot
  instead of drawing a chart as an `<svg>`**, which imports as an inert
  region.
- **Decoration**: `::before`/`::after` come across too: solid paint as a
  shape; a gradient bar, a shadowed chip, a border-triangle arrowhead or a
  `content:"→"` as a styled text object, painted in front of or behind its
  owner as the CSS said.
- **Backgrounds**: a photograph or gradient on a container that dissolves is
  kept as a painted box underneath the words it was behind.

### What to avoid

These import as an inert `data-element="html"` region: movable and resizable,
but editable only by rewriting the markup. `validate` lists them as
`importGaps`.

- **A multi-primitive inline SVG.** A boxes-and-arrows diagram drawn as one
  `<svg>` is a picture to the deck. Build it from divs and one-primitive SVGs
  and every box, label and arrow stays editable.
- **`clip-path` and `mask-image`.** A clipped triangle or masked panel is
  preserved whole rather than flattened to the rectangle underneath.
- **`<canvas>`, `<iframe>`, form controls.**
- **A container that mixes loose prose with block children**, usually a block
  element inside a `<p>`, which the HTML parser closes early. Wrap the prose.

Two things are silently *lost*, so the compile reports them as warnings:

- `transform: scale()`/`skew()`. Only rotation survives; size the element
  directly.
- `backdrop-filter`. Use a translucent fill.

CSS columns are not lost, but each column becomes its own text box.

### Figures and media

**Generate figures as SVG, never as PNG.** Any figure you make yourself (a
diagram, a schematic, a chart from a script, an illustration) is an `.svg`
file placed with `<img src="assets/fig.<hash>.svg">`. An SVG stays sharp at
any size on the projector, and the user can take it out of the deck with Copy
as SVG and edit it in a drawing app; a PNG can do neither.

- Do not render a figure to PNG, JPEG or WebP, and do not rasterise a vector
  you already have. In matplotlib: `plt.savefig("fig.svg")`.
- **Keep the file self-contained and plain**: real shapes and `<text>` (never
  outlined text), no embedded bitmaps, scripts or links to outside files.
- **Group what belongs together** in `<g>` elements with a descriptive `id`,
  one per panel, axis, legend, series, or box with its label
  (`<g id="legend">`, `<g id="encoder-block">`), nested where the figure is. A
  drawing app shows each group as a named layer, so the user moves or restyles
  a whole part at once instead of picking through hundreds of loose shapes. In
  matplotlib, `artist.set_gid("…")` names the group an artist is written into.
- **Raster formats are for what is raster to begin with**: a photograph, a
  screenshot, a figure taken from a paper.
- This rule is about figures that are a single picture. A chart of data is
  better as a plot element, and a diagram whose boxes should stay individually
  editable as divs and one-primitive SVGs.

**To change a figure already on a slide, edit its SVG; never regenerate it.**
The user may have regrouped or restyled it in a drawing app, and a fresh
drawing throws that work away.

- Open the file its `<img src>` names before deciding anything. The alt text
  does not tell you whether it is a vector: a pasted SVG can be labelled
  "Pasted screenshot".
- Find parts by their text, change only what was asked, and keep the groups,
  positions, colours and fonts.
- Edit with an XML parser that preserves namespaces, including the drawing
  app's own.
- Import the result with `asset import`, point `src` at the new name, and
  leave the picture's box as it was.
- Tell the user which parts you changed.

**Import media with `asset import`**, not by copying files yourself:

```bash
slide-agent asset import ~/talks/millivid ~/Downloads/teaser.mov
```

It dedupes by content hash, probes dimensions and duration, keeps vectors and
PDFs as vectors, and transcodes video Chromium cannot decode (otherwise a
silent black box on the projector). It returns deck-relative `src` paths ready
to use. One unsupported file does not lose the rest of a batch; check
`failures`.

Research, figure extraction and citation lookup are yours, not the editor's. A
reference is an ordinary text element ("SIREN, Sitzmann et al."); there is no
bibliography system.

### Interactive pages: the `web` element

Everything above is static by design: the compile strips `<script>`,
`<iframe>` and event handlers before it measures a page. Content that needs
JavaScript (an interactive chart, a slider-driven demo, a page somebody
already built such as a Claude artifact) is a **web element**: a complete HTML
document shown live inside its box in a sandboxed frame.

**Keep only the interactive thing inside the box.** The title, caption and
takeaway are ordinary slide text: they follow the theme, read in the outline
and export to PDF. Author the page for *its box* (no heading of its own),
stage it, and place it in an authoring page beside real text:

```bash
slide-agent web add . chart.html --size 1680x780 --title "Training curves"
#  → { "src": "assets/web/chart.a1b2c3d4.html", "poster": "…poster.png",
#      "ok": true, "problems": [], "markup": "<div data-element=\"web\" …>" }
```

```html
<section class="slide" style="padding: 90px 120px; display: flex; flex-direction: column; gap: 28px;">
  <h1 class="role-heading">Five runs, five learning rates</h1>
  <div data-element="web" data-src="assets/web/chart.a1b2c3d4.html"
       data-poster="assets/web/chart.a1b2c3d4.poster.png" data-title="Training curves"
       style="width: 1680px; height: 780px;"></div>
  <p class="role-caption">Solid is training loss, dashed is validation. Hover for values.</p>
</section>
```

`web add` copies the page to `assets/web/<name>.<hash>.html`, writes a small
runtime into it, runs it once at the box size (the reply carries the same
`problems` as `web check`), and captures a poster for thumbnails and PDF. The
div's CSS box is its geometry like any element. `data-interactive="false"`
makes clicks on the page advance the deck instead of reaching the page.

- **A page that is a whole slide** (a finished artifact with its own title)
  goes in as one full-canvas slide:
  `slide-agent web import . page.html --after 12 --title "Papers per year"`.
- **To iterate, do not import again**; that is a second slide.
  `slide-agent web replace . 12 page.html` swaps the document behind slide
  12's web element (new hash, fresh poster at the element's size, old files
  removed). For a box you placed yourself, `web add` the new version and
  change `data-src`/`data-poster` in your authoring page.
- **Test the page before importing it.** `render` shows a page at rest and
  cannot tell you a script threw. `slide-agent web check page.html
  [--screenshot shot.png]` runs the page headlessly in a 1920×1080 frame with
  the bridge in place and reports script errors, content that does not fit
  the box, every network request it would make (refused, as an offline venue
  would refuse them), and whether it uses `window.deckwerk`. A non-zero exit
  lists the problems; fix, re-check, then import.
- **Write page files with a file-writing tool or a quoted heredoc**
  (`<<'EOF'`). An unquoted heredoc lets the shell expand `${…}` inside your
  JavaScript.

What the page can and cannot do:

- It runs with `sandbox="allow-scripts"` and nothing else: no access to the
  deck, the app, other slides, popups or navigation. Remote URLs as `src` are
  refused. Assume **no network while presenting**: inline data, images (data:
  URIs) and fonts, or accept the fallback font.
- Design it for its box, normally the 1920×1080 canvas, with no scrolling. A
  page authored for a browser window usually needs one fixed-size stage that
  it scales to the viewport.
- `window.deckwerk` (from the injected runtime) gives it `onActive(fn)`,
  `onInactive(fn)`, `onStep(fn)` with `fn({ step, steps })`, and `next()` /
  `prev()`, so a page can start an animation when its slide appears or drive
  the deck's builds. Navigation keys the page leaves unhandled are forwarded
  to the deck, so a focused page never traps the presenter; a page that wants
  the arrows calls `preventDefault`.
- Nothing inside is a slide object: no inspector restyling, Morph, auto-fit or
  overflow checks. When the *content* could be ordinary slides, make ordinary
  slides.
- On the editor canvas the page shows as its poster so it can be selected and
  dragged. A human double-clicks it (or uses Props → "Interact with page") to
  run it in place; Escape or a click elsewhere returns to editing. While
  presenting it is always live.
- The page does not load the deck's `theme.css`. Carry the deck's fonts and
  colours into the page yourself.

### What not to do

The JSON transaction API still works, and everything lands through it, but it
is **not the way to author slides**.

- **Do not compute geometry.** Absolute pixel arithmetic is the one thing a
  model is reliably bad at, and hand-placed boxes were the reason this
  interface was replaced. Write CSS and let the browser measure.
- **Do not read `deck.json`** to find out what is on a slide. `context` gives
  the outline; `inspect --html` gives the slide in a form you can edit.
- **Do not write `deck.json`.**
- **Do not build `insertSlides` / `replaceElement` transactions** for ordinary
  authoring. Insert, delete, reorder and restyle are a section added, removed,
  moved or edited in the HTML file.

Keep the JSON path for what HTML cannot say: a deck-wide setting via
`updateDeck`, or tooling of your own with no browser to lay a page out in.
`style.slideTemplate` from `context` exists for that case.

## The deck folder

```
my-talk/
  deck.json    content, geometry, builds — schema: src/shared/deck.ts (zod)
  theme.css    typography and colour; a marked block is theme-generated
  notes.md     speaker notes, one section per slide, separated by `---` lines;
               the editor mirrors it from deck.json and reads edits back
  AGENTS.md    the deck-facing brief (docs/deck-brief.md), regenerated by the
               editor on every open unless its marker line has been removed
  edit/        watched HTML authoring files
  assets/      media, referenced by deck-relative path
```

- **Saving `edit/*.html` syncs that slide range into the deck** within a few
  seconds, as one undoable entry named after your file. The file records its
  original ordered scope, so removing and moving sections is structural
  editing, not merely content replacement.
- The editor lays the page out itself, in the same engine that draws the
  slides, so geometry comes from your CSS and the deck's `theme.css`.
- **`theme.css` is yours to edit directly**; the running app reloads it. Do
  not edit inside the `/* >>> slide-editor theme (generated) */ … */` block:
  installing a theme replaces it wholesale. Agent transactions do not touch
  the theme.
- **Never write `deck.json` by hand.** If a tool of yours must change the deck
  without a browser, use `slide-agent transaction apply`: revision-checked,
  validated and atomic, and with the app running it lands in the undo history
  under your label.
- Geometry is absolute pixels on the deck's `canvas` (usually 1920×1080),
  origin top-left, width before height. `rot` is clockwise degrees about the
  element's centre; `z` is paint order.

### Getting this guide from a deck folder

Every deck the editor opens gets an `AGENTS.md` of its own: the text of
`docs/deck-brief.md`, written by `src/main/agentGuide.ts` with the absolute
path of this checkout's `bin/slide-agent` filled in. That brief is the
deck-facing guide; this document is the repository one, a command away:

```bash
slide-agent docs        # this document
slide-agent help        # the command list
```

If `slide-agent` is not on your PATH, run `bin/slide-agent` in the editor's
checkout by its full path. `npm run agent --silent -- <command>` also works,
but only from inside that checkout and only with an **absolute** deck path
(npm runs scripts from its own directory).

## Connecting to a hosted deck from another machine

A deck hosted by a collaboration server (Collaborate in the app, or
`npm run collab`) is worked on through a *mirror*: the server's bridge,
`deckwerk-connect.mjs`, copies the deck folder to the machine the agent runs
on and keeps both in sync. The Agent panel in the browser prints the commands
with the session filled in. Inside the mirror the loop is unchanged, with
`./deck` in place of `slide-agent`.

**Reach the server through an ssh Unix socket. It is the default the panel
prints, and the only route to use on a machine other people log in to.** The
server has no accounts: whoever can open its port can read and edit every deck
it hosts. A TCP port forwarded to a shared host (`ssh -R 5800:localhost:5800`)
is open to every user there, and any of them can also listen on that port
first and hand your `curl … && node …` a script of their own. A socket file is
its owner's alone.

```bash
# 1. on the machine that runs the server: open the tunnel
ssh <host> 'mkdir -p -m 700 ~/.deckwerk && rm -f ~/.deckwerk/tunnel.sock' \
  && ssh -N -R <remote-home>/.deckwerk/tunnel.sock:localhost:5800 <host>

# 2. on the machine the agent runs on: fetch the bridge and start it
curl -fsS --unix-socket ~/.deckwerk/tunnel.sock \
  http://localhost:5800/deckwerk-connect.mjs -o deckwerk-connect.mjs
DECKWERK_SESSION_URL='http://localhost:5800/?deck=<id>&agent=<participant>' \
  node deckwerk-connect.mjs --socket ~/.deckwerk/tunnel.sock
```

- **Spell out the remote socket path in step 1.** ssh does not expand `~` on
  the far side, and it will not replace a socket a previous tunnel left
  behind, which is why the first command removes it.
- **Download the bridge through the socket too** (`curl --unix-socket`). Then
  the script you run comes from your own server and nowhere else; there is no
  other integrity check on it.
- **Give the session URL in `DECKWERK_SESSION_URL`**, not as an argument.
  Arguments are visible to every user in the process list.
- **The URL names the session, not the route.** With `--socket` it is always
  `http://localhost:<the server's port>/…`, whatever address the browser
  shows.
- **Keep the socket in `~/.deckwerk/`.** The bridge refuses a socket that
  another user owns or can open, or that sits under a folder other users can
  rearrange.
- **The bridge needs Node 22 or newer.** Where `node` is not on the PATH (a
  login node), run it by full path, e.g. the one an editor's remote server
  ships.
- **The mirror** defaults to `~/.deckwerk/mirrors/<host>/<deck>`, created for
  its owner only. `--dir` puts it elsewhere; the bridge says so when a folder
  that already exists is readable by others.
- **The bridge reports on stderr**: `Deck mirrored at …`, then `Bridge
  running`. It starts no agent unless `--agent <command>` names one.

Connecting directly (`node deckwerk-connect.mjs '<url the panel prints>'`) is
for a machine that is yours alone and reaches the server's address itself:
your own computer, or a tailnet. `slide-agent connect <url> [--socket <path>]`
runs the same bridge from a checkout.

## The CLI

```bash
slide-agent <command> [options]
```

Everything on stdout is JSON except `docs`, `help` and `inspect --html`.
Diagnostics go to stderr. Exit codes: `0` ok, `1` error, `2` usage,
`3` revision conflict. The deck argument defaults to the current directory.

| Command | What it answers |
| --- | --- |
| `docs` | This guide |
| `capabilities [ids...]` | Every feature (or just the named ones), with a working example, screenshot and markup |
| `context [deck]` | What is selected, what revision is the deck, is the editor live |
| `new [deck] [--count <n>] [--layout <id>]` | A blank authoring page on one of the deck's layouts: no ids, no scope, so saving it only adds slides |
| `inspect [deck] [--selected\|--slide id\|number\|--all] [--html\|--dom]` | Editable HTML for the slides it names (saving it can replace and delete them), or computed inspection data |
| `apply [deck] --html <file>` | Explicitly compile and sync an HTML range |
| `render [deck] [--selected\|--slide id\|number\|--all] --output <dir> [--annotate] [--built] [--contact-sheet]` | Optional PNGs; `--contact-sheet` adds one tiled overview of everything rendered |
| `preview [deck] [--port n] [--open]` | Export through the real player and serve on localhost; prints its URL as JSON, then blocks. Run it in the background and give the user the URL |
| `validate [deck]` | Schema, duplicate ids, timeline references, missing assets |
| `asset import <deck> <paths...>` | Media copied into `assets/`, deduped, probed, transcoded |
| `plot [deck] <spec.json> [--size WxH]` | Checks a plot described as JSON and prints its authoring markup; writes nothing. `plot --help` is the field reference |
| `theme list\|show\|create\|delete\|choose\|apply [deck]` | The theme system: what is on offer, and writing, choosing and adopting one |
| `transaction apply <deck> <file.json>` | One atomic, named change |

### `context`

```bash
slide-agent context ~/talks/millivid
```

```json
{
  "live": true,
  "deckRevision": "8764d91c…",
  "activeSlideId": "slide-18",
  "selectedSlideIds": ["slide-18", "slide-19", "slide-20", "slide-21"],
  "selectedElementIds": ["equation-18"],
  "stale": false,
  "outline": [
    { "index": 17, "id": "slide-18", "title": "Scaling is the bitter lesson",
      "elements": { "text": 2, "image": 1 }, "builds": 1,
      "morphFromPrevious": false, "skipped": false }
  ],
  "style": {
    "canvas": { "w": 1920, "h": 1080 },
    "roles": [
      { "class": "role-title", "count": 42,
        "box": { "x": 160, "y": 120, "w": 1600, "h": 200 }, "align": "left" }
    ],
    "slideTemplate": { "…": "a slide in this deck's conventions" }
  }
}
```

The outline is the map: slide ids in order, each with the text that identifies
it. "Add three slides about MilliVid around the middle" is answered by
scanning it and picking the slide to insert after.

`live` tells you which world you are in:

- **`live: true`**: the editor is open. Its in-memory deck is the real
  document, `deckRevision` is that deck's hash (which may lead `diskRevision`
  by an autosave), and transactions are applied by the editor itself.
- **`live: false`**: no editor. `deck.json` is the document. Any selection
  shown is a *hint* recovered from the last session's sidecar, filtered to ids
  that still exist; `stale: true` means that sidecar was left behind by an app
  that never shut down cleanly.

The sidecar lives in `~/.deckwerk/runtime/<deck>-<hash>/`, never in the deck
folder: it is ephemeral state, not part of the document, and stays out of git.

### `inspect` without `--html`: computed scenes

Bare `inspect` returns a computed scene per slide: what the renderer produced,
not what the JSON says. Use it to *answer questions* (does this text overflow,
what size did auto-fit settle on), not to author.

```bash
slide-agent inspect ~/talks/millivid --selected
```

Each element carries:

- `authored`: the geometry in `deck.json` (`x, y, w, h, rot, z, opacity`).
- `rendered`: the measured box, relative to the slide's top-left.
- `computedStyle`: resolved typography and colour, merged across the element
  wrapper, its text body and its fitted content.
- `text`: `html`, `plain`, the size auto-fit settled on (`fittedFontSize`),
  and `overflowX` / `overflowY`.
- `media`: `src`, `fit`, `sourceBox` (the crop), `effects`, border, duration.
- `shape`: kind, stroke, fill, arrowheads, curve `control` point, `path`.
- `morphId` and `lineageId`: explicit pairing and duplication ancestry.
- `selected`: whether the user has it selected right now.

Offline, measurements are never guessed: `rendered` is `null`,
`computedStyle` is empty, and the overflow flags are `null`.

`--dom` is for debugging layout only. It returns the live rendered HTML with
every computed style inlined and the selection marked
`data-agent-selected="true"`, and needs the editor running.

### `render`

Screenshots are optional verification, not the primary view:

```bash
slide-agent render ~/talks/millivid --selected \
  --output /tmp/shots --annotate --built
```

`--annotate` outlines every object and labels it with its element id, marking
the selection in red. `--built` fires every build, so the finished slide is
captured rather than its opening state. Renders go through the same player the
projector runs, and need `npm run build:export` once.

### Themes

A theme is a *preset*: five font roles, a swatch palette, four ground colours.
Installing one is separate from applying it, as in the panel. Presets shipped
with the app are read-only; a theme you write is stored on the deck, offered
in the same gallery, and travels in the deck folder.

```bash
slide-agent theme list $DECK                      # what is on offer, and what the deck wears
slide-agent theme show $DECK --id almanac > /tmp/spec.json   # start from one that works
# edit /tmp/spec.json: new id, name, description, colours, fonts
slide-agent theme create $DECK --spec /tmp/spec.json
slide-agent theme apply  $DECK --id lab-night --scope deck
slide-agent render $DECK --all --output /tmp/shots   # look at it
```

- **`create` restyles nothing**; it changes what is *available*. `choose`
  makes it the deck's current theme, so new slides are born wearing it.
  `apply` restyles slides that already exist.
- Every `apply` and `choose` installs what it adopts into the deck's defaults
  and the generated block of `theme.css`; the slides it targets drop their
  inline copies and follow the stylesheet.
- **Scope**: `--scope deck` targets every slide. `--scope slides` with
  `--slide <id|number>` (repeatable) or `--all` targets only those, and pins
  every other slide at the values it rendered at, so nothing outside the scope
  changes visually (`deck.json` does).
- **Narrow what is taken** with `--roles title,heading,body,caption,base` and
  `--properties fonts,weights,scale,text-color,background,object-colors`. Both
  default to everything.
- **An apply reaches every text box by default.** Untagged text is tagged with
  a role by its size first, and a font, size, weight or colour set on a box by
  hand is replaced by the theme's. Emphasis on words inside a box (a bold or
  coloured term) is kept, and so is whatever the slide's layout sets for a
  slot. `--no-detect-roles` leaves untagged text alone; `--keep-overrides`
  leaves every inline declaration in place.
- Role detection reads the *inline* font size, so text sized by the stylesheet
  has nothing to classify by. The command says so rather than tagging
  everything `role-base` in silence.
- Append `-dark` or `-light` to any theme id for its counterpart: every colour
  keeps its hue and flips its lightness.
- **Ids** are lowercase, digits and dashes, may not shadow a built-in, and may
  not end in `-dark`/`-light`. `--replace` overwrites a deck theme you are
  iterating on.
- A deck-wide apply reports `warnings` when the deck's own CSS styles type or
  colour with a selector more specific than the theme's (two classes, an id,
  an attribute). The generated block is written last, so only those outrank
  it.

### Repair import gaps

`slide-agent validate` reports `importGaps` separately from structural errors.
For each gap, export its slide with `inspect --html --slide <id|number>`,
replace the conspicuous `data-element="unsupported"` placeholder with real
HTML, and save. The replacement becomes an editable text, media, shape or HTML
object on the way back. `importGaps: []` confirms the repair is complete.

### Transactions: the fallback path

**Use this only when HTML cannot express what you need**: a deck-wide setting,
or tooling with no browser. Saving an `edit/*.html` file becomes a transaction
anyway, so writing one yourself gains no atomicity and loses the browser.

A transaction is all-or-nothing, named, and refuses to run if the deck moved
after you read it:

```json
{
  "version": 1,
  "expectedRevision": "8764d91c…",
  "label": "Pair the equation across the derivation",
  "operations": [
    { "op": "replaceElement", "slideId": "slide-19", "elementId": "equation-19",
      "element": { "…": "the whole element, with morphId set" } },
    { "op": "replaceSlide", "slideId": "slide-19",
      "slide": { "…": "the whole slide, with morphFromPrevious: true" } }
  ]
}
```

```bash
slide-agent transaction apply ~/talks/millivid /tmp/pair.json
```

Operations, applied in array order:

| `op` | Effect |
| --- | --- |
| `insertSlides` | Insert slides after `afterSlideId` (`null` = at the start) |
| `replaceSlide` | Replace a slide wholesale, including its `timeline` |
| `deleteSlide` | Remove a slide (a deck must keep at least one) |
| `moveSlide` | Move a slide after `afterSlideId` (`null` = to the start) |
| `insertElements` | Append elements to a slide |
| `replaceElement` | Replace one element; its `id` must not change |
| `deleteElements` | Remove elements and any timeline entries referencing them |
| `updateDeck` | `title`, `morphEasing` |

- **Later operations see earlier ones.** A `replaceSlide` after a
  `replaceElement` on the same slide overwrites it. Order accordingly.
- **Ids are the addressing scheme.** Unknown ids, duplicate ids, an id changed
  by a replacement, a timeline pointing at a removed element, or an asset that
  is not on disk abort the whole transaction with the deck untouched.
- **A stale `expectedRevision` is a conflict, not an overwrite.** Exit code
  `3`, with the current revision in the response: re-read `context` and
  rebuild the transaction against it.
- With the editor **running**, the transaction is applied to the live document
  and appears as a single undo entry labelled with your `label`; the user's
  slide and object selection survive it. With the editor **closed**, it is
  applied to `deck.json` under an advisory lock, so two agents cannot
  interleave a read-modify-write.

### Seeing a deck without the app

```bash
npm run export -- path/to/my-talk /tmp/talk-web                      # balanced quality
npm run export -- path/to/my-talk /tmp/talk-web --quality original   # byte-for-byte media
npm run export -- path/to/my-talk /tmp/talk-web --quality compact    # smallest folder
```

`index.html#N` selects slide N (1-based). The export runs the identical player
the app uses, so what it shows is what the projector shows. Only media the
shown slides reference is copied, and skipped slides are dropped. Below
`original` quality, video is cut to the range the slides play (the elements'
in/out points are shifted to match) and re-encoded as VP9 WebM, stills as
WebP, both sized to how large the slide shows them. `thumbnail.jpg` is the
first slide (`--no-thumbnail` skips the Electron capture), and `export.json`
records the title, slide count and quality, for pages that list decks.

## Deck invariants

- Element `id`s are unique per deck; timeline entries reference them.
- **Videos**: `start`/`end` are the non-destructive trim (seconds; `end: null`
  = end of file). `sourceBox` is the CSS crop: the element box is the window,
  and `sourceBox` places the full frame inside it. The player honours both,
  including looping start→end.
- **Only H.264, VP8, VP9 and AV1 video plays.** Anything else must be
  transcoded before being referenced (`asset import` does this).
- **Text styling belongs in `theme.css`** via the `role-title`,
  `role-heading`, `role-body` and `role-caption` classes. Inline `style` on an
  element overrides the stylesheet; reserve it for deliberate one-offs.
- A role's default size lives in `themeStyle` in `deck.json` and is written
  into the generated block of `theme.css` (in the app under Design › Edit…;
  from the CLI through `theme create` and `theme apply`). Editing a theme in
  the app restyles every slide when Done is pressed.
- A layout master may set its own font, weight or size on a placeholder, which
  outranks the theme on every slide of the layout. A declaration a layout
  stops making is taken back off its slides.
- A deck may carry its own theme presets in `deck.json` (`customThemes`),
  which resolve everywhere a built-in preset id does. Write them with
  `slide-agent theme create`, never by hand.
