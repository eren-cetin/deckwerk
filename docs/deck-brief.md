# Working on this deck

This folder is a DeckWerk presentation. You make a slide by writing an
ordinary HTML page and importing it; DeckWerk turns what the browser draws
into editable slide objects. Don't read or edit `deck.json`.

## CLI
{{LAUNCHER_HINT}}
## 1. Look at the slides around yours

    slide-agent render . --slide 8,9,10 --output /tmp/ctx     # PNGs
    slide-agent inspect . --html-body --slide 8,9,10          # their markup

Slides are numbered as in the editor's rail. Match the neighbours by using
the same layouts and text roles they use, not by copying their fonts or sizes.
`slide-agent comments . --unresolved` shows requests people left on slides.

## Use the deck's layouts and text roles first

A layout places the boxes and the theme styles them. Pick the layout whose
slots match your content (`style.layouts` in `slide-agent context .`; two
columns are `body` + `body-2`), put `data-layout="<id>"` on the `<section>`
and `data-layout-slot` on its boxes. A slot is ONE editable text box: write
all of that column's text inside it (sub-headings, paragraphs, lists) and
leave position and type to DeckWerk. Never leave a slot empty beside boxes of
your own; if none fits, use `data-layout="freeform"`. Caption a picture with
`<figure><img><figcaption>…</figcaption></figure>`, never in a slot. Margins
and padding on paragraphs are dropped: text goes first in a column, pictures
below. A box of your own takes a `role-title`/`-heading`/`-body`/`-caption`
class and no font, size or colour; `slide-agent validate .` lists what strays.

## 2. Write your slide as a normal web page

Create `drafts/slide.html` — not in `edit/`, which the editor watches:

    <!doctype html>
    <html><head>
    <base href="../">
    <link rel="stylesheet" href="theme.css">
    <style> /* your CSS */ </style>
    </head><body>
    <section class="slide" data-layout="standard" style="width:1920px;height:1080px;position:relative;overflow:hidden">
      <h1 data-layout-slot="title">…</h1>
      <div data-layout-slot="body"><p><b>Finding</b></p><p>…</p><ul><li>…</li></ul></div>
    </section>
    </body></html>

Beside the slots, use any HTML and CSS: flex/grid, `<img>`, `object-fit`,
`border-radius`, gradients, SVG. Put images in `assets/` (or run
`slide-agent asset import . <file>`) and refer to them as `assets/<name>`.
Figures you generate yourself (diagrams, schematics, charts from a script)
are SVG files, never PNG: they stay sharp and the user can copy them out and
edit them. Group the parts of a figure in `<g>` elements with a descriptive
`id` (a panel, a legend, a box with its label), so a drawing app shows them
as named layers. Keep text as `<text>`, never outlines. Raster files are only
for photographs, screenshots and figures taken from elsewhere.
**To change a figure already on a slide, edit the SVG its `<img src>` names;
never regenerate it.** The user may have regrouped it in a drawing app. Find
parts by their text, change only what was asked, and keep the groups, positions,
colours and fonts (use an XML parser that preserves namespaces). Import the
result with `slide-agent asset import` and point `src` at the new name.
Iterate in a browser, e.g. `chromium --headless --screenshot=/tmp/s.png
--window-size=1920,1080 drafts/slide.html`. Nothing here involves DeckWerk.

For JavaScript (a live chart, a demo) write a self-contained page, then
`slide-agent web add . chart.html --size 1680x620` and paste the printed
`<div data-element="web" …>` beside a normal title; no network on stage.
A data chart is a native plot, never an image: see **Plots** below.
Maths is always LaTeX in the text, `$…$` inline or `$$…$$` displayed (`\$` is a
dollar): never sub/superscripts, Unicode symbols, placed boxes or a picture.

## 3. Put it in the deck

    slide-agent apply . --html drafts/slide.html --after 8    # insert after slide 8
    slide-agent apply . --html drafts/slide.html              # append

The first apply stamps `data-slide-id` into your file; applying it again
replaces that slide, so start each *new* slide from a fresh file. To **replace an existing slide** with your page, copy
its id (from `inspect --html-body`) onto your `<section>` before applying.
To delete or reorder slides, `slide-agent inspect . --html --slide 8,9 >
edit/work.html`, then remove or reorder the `<section>`s there and save.
Check apply's `changes`: a `deleted` you did not intend means undo in the editor.

## 4. Check and iterate

    slide-agent render . --slide 9 --output /tmp/final

Compare that with your browser screenshot. If something is off, fix your HTML
and apply again. If DeckWerk draws valid HTML/CSS differently from the
browser, that is a DeckWerk bug: say so rather than working around it.

{{PLOT_SECTION}}
## About this file

DeckWerk regenerates this `AGENTS.md` when the deck opens; delete the marker on
its first line to keep a custom copy. Longer references: `slide-agent docs`.
