import type { PlotSeries, PlotSpec } from './deck.js';
import { clean, fitScale, formatTick, type AxisScale } from './plotScale.js';

export { formatTick, niceStep, niceTicks } from './plotScale.js';

/**
 * A plot as SVG markup.
 *
 * Built as a string, like `shapeSvg`, so that everything that shows a plot
 * shares one drawing: the player parses it into a live element, the HTML
 * exporter and the `slide-agent plot` command write it into a file, and the
 * plot dialog previews it. The drawing is laid out at the element's own
 * `w × h` — resizing a plot gives the data more room rather than stretching
 * the type — and every measure hangs off `textSize`, so one number scales the
 * whole thing.
 *
 * The style is fixed on purpose: a left-aligned title, hairlines across the
 * value axis only (the lowest one is the floor), muted tick labels with no
 * tick marks or axis lines, straight 3px series with haloed markers, and an
 * unboxed legend whose labels wear their series' colour. Text sets no font,
 * so it inherits the slide's.
 *
 * How it is put together, for whoever adds the next kind of plot:
 *
 *   1. `layoutVertical` / `layoutHorizontal` turn the box into a `Frame`:
 *      the plot area, the fitted value axis, and the legend strip's room.
 *   2. `lineMarks` / `barMarks` draw the data inside a frame and report what
 *      they drew (`Marks`), without knowing about titles or legends.
 *   3. `draw` adds the title, the axes and the legend around them.
 *
 * Axis arithmetic lives in `plotScale.ts`; what a spec may say lives in the
 * schema (`PlotSpecSchema` in `deck.ts`).
 */

/** Tick-label size every other measure is expressed against. */
const BASE_TEXT = 22;

/** Share of a category's band that its group of bars fills. */
const BAR_GROUP_FILL = 0.72;

/**
 * Estimate the width of a label without a DOM to measure it in.
 *
 * Only layout decisions lean on this (how wide the left margin is, where a
 * right-hand legend starts, whether category labels collide), so a
 * per-character-class average is enough.
 */
export function estimateTextWidth(text: string, size: number): number {
  let em = 0;
  for (const ch of text) {
    if (/[ilI.,:;'|!\s]/.test(ch) || ch === 'j' || ch === 't' || ch === 'f') em += 0.3;
    else if (/[mwMW@]/.test(ch)) em += 0.86;
    else if (/[A-Z]/.test(ch)) em += 0.68;
    else if (/[0-9]/.test(ch)) em += 0.56;
    else em += 0.54;
  }

  return em * size;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** One decimal is finer than a projector pixel and keeps the markup short. */
function px(value: number): string {
  return String(Number(value.toFixed(1)));
}

function isNumeric(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function domId(...parts: Array<string | number>): string {
  return parts.join('-').replace(/[^a-zA-Z0-9_-]/g, '-');
}

/** Return whether a plot's series are placed along a numeric x axis. */
export function hasNumericX(spec: Pick<PlotSpec, 'kind' | 'xValues' | 'series'>): boolean {
  if (spec.kind !== 'line') return false;

  return spec.series.some((series) => series.points)
    || (spec.xValues.length > 0 && spec.xValues.every(isNumeric));
}

/** Return whether a plot lists its categories top to bottom. */
function isHorizontal(spec: PlotSpec): boolean {
  return spec.kind === 'bar' && spec.orientation === 'horizontal';
}

function isStacked(spec: PlotSpec): boolean {
  return spec.kind === 'bar' && spec.stacked;
}

/**
 * Write a number the way a plot's `valueFormat` asks.
 *
 * Args:
 *     value: The number to write.
 *     format: Decimals (`null` for the shortest exact form), prefix, suffix.
 */
export function formatPlotValue(value: number, format: PlotSpec['valueFormat']): string {
  const digits = format.decimals === null ? formatTick(value) : value.toFixed(format.decimals);
  return `${format.prefix}${digits}${format.suffix}`;
}

// --- Ink and measures ------------------------------------------------------

/** Every size and colour of a drawing, resolved once from the spec. */
interface Style {
  /** The factor every measure is multiplied by. */
  s: number;
  tickSize: number;
  titleSize: number;
  axisTitleSize: number;
  labelSize: number;
  titleInk: string;
  axisInk: string;
  gridInk: string;
  /** Opacity attributes for the muted parts when they follow the slide's ink. */
  axisAlpha: string;
  gridAlpha: string;
}

function styleOf(spec: PlotSpec): Style {
  const s = spec.textSize / BASE_TEXT;
  return {
    s,
    tickSize: spec.textSize,
    titleSize: 28 * s,
    axisTitleSize: 20 * s,
    labelSize: 18 * s,
    titleInk: spec.colors.title ?? 'currentColor',
    axisInk: spec.colors.axis ?? 'currentColor',
    gridInk: spec.colors.grid ?? 'currentColor',
    // Without colours of their own, the muted parts are the slide's ink, thinned.
    axisAlpha: spec.colors.axis ? '' : ' fill-opacity="0.62"',
    gridAlpha: spec.colors.grid ? '' : ' stroke-opacity="0.14"',
  };
}

/** A piece of muted text: tick labels, axis titles, point labels. */
function mutedText(
  st: Style, x: number, y: number, text: string, anchor: 'start' | 'middle' | 'end',
  size = st.tickSize, extra = '',
): string {
  return `<text x="${px(x)}" y="${px(y)}" fill="${escapeXml(st.axisInk)}"${st.axisAlpha}`
    + ` font-size="${px(size)}" text-anchor="${anchor}"${extra}>${escapeXml(text)}</text>`;
}

function gridLine(st: Style, x1: number, x2: number, y1: number, y2: number): string {
  return `<line x1="${px(x1)}" x2="${px(x2)}" y1="${px(y1)}" y2="${px(y2)}"`
    + ` stroke="${escapeXml(st.gridInk)}"${st.gridAlpha} stroke-width="${px(Math.max(1, st.s))}"/>`;
}

// --- Frames ----------------------------------------------------------------

/** Where the data goes: the plot area and the value axis fitted to it. */
interface Frame {
  left: number;
  top: number;
  plotW: number;
  plotH: number;
  plotRight: number;
  plotBottom: number;
  /** The value axis; `valueAt` is a value's pixel along it. */
  value: AxisScale;
  valueAt(value: number): number;
  /** The centre line of each legend-strip row, when the legend is a row. */
  stripY: number[];
}

/** How many rows a `top` or `bottom` legend takes; zero for any other legend. */
type StripRows = number;

const STRIP_STEP = 34;

function valueSeries(spec: PlotSpec): number[] {
  const rows = spec.xValues.length;

  if (isStacked(spec)) return stacks(spec).flatMap((stack) => [stack.low, stack.high]);

  return spec.series.flatMap((series) => (series.points && spec.kind === 'line'
    ? series.points.map((point) => point[1])
    : series.values.slice(0, rows).filter(isNumeric)));
}

function valueScale(spec: PlotSpec, target: number, headroom: number): AxisScale {
  return fitScale({
    values: valueSeries(spec),
    min: spec.yMin,
    max: spec.yMax,
    // A stack adds lengths, which a log axis cannot show.
    log: spec.yScale === 'log' && !isStacked(spec),
    ticks: spec.yTicks,
    target,
    round: true,
    // A bar's length is its value, so the axis has to start where bars do.
    includeZero: spec.kind === 'bar',
    headroom,
  });
}

function layoutVertical(
  spec: PlotSpec, st: Style, w: number, h: number, headroom: number, strip: StripRows,
): Frame {
  const { s } = st;
  const above = spec.title ? 52 * s : 16 * s;
  const below = spec.xLabel ? 58 * s : 42 * s;
  const stripH = strip ? strip * STRIP_STEP * s + 8 * s : 0;
  // Totals stand on top of their bars, the tallest of which touches the top.
  const totalsH = spec.kind === 'bar' && spec.totals ? st.tickSize + 6 * s : 0;
  const top = above + (spec.legend === 'top' ? stripH : 0) + totalsH;
  const bottom = below + (spec.legend === 'bottom' ? stripH : 0);
  const right = 24 * s;
  const plotH = Math.max(1, h - top - bottom);
  const value = valueScale(spec, Math.max(2, Math.min(6, Math.floor(plotH / (70 * s)))), headroom);
  const widestTick = Math.max(
    0, ...value.ticks.map((tick) => estimateTextWidth(formatTick(tick), st.tickSize)),
  );
  const left = Math.max(78 * s, widestTick + 27 * s) + (spec.yLabel ? 30 * s : 0);
  const plotW = Math.max(1, w - left - right);
  const plotBottom = top + plotH;
  const stripTop = spec.legend === 'top' ? above - 6 * s + 14 * s : plotBottom + below + 12 * s;
  return {
    left, top, plotW, plotH, plotRight: left + plotW, plotBottom, value,
    valueAt: (v) => plotBottom - value.at(v) * plotH,
    stripY: Array.from({ length: strip }, (_, row) => stripTop + row * STRIP_STEP * s),
  };
}

function layoutHorizontal(
  spec: PlotSpec, st: Style, w: number, h: number, strip: StripRows,
): Frame {
  const { s } = st;
  const above = spec.title ? 52 * s : 16 * s;
  const below = spec.yLabel ? 58 * s : 42 * s;
  const stripH = strip ? strip * STRIP_STEP * s + 8 * s : 0;
  const top = above + (spec.legend === 'top' ? stripH : 0);
  const bottom = below + (spec.legend === 'bottom' ? stripH : 0);
  const plotH = Math.max(1, h - top - bottom);
  const widestCategory = Math.max(
    0, ...spec.xValues.map((label) => estimateTextWidth(String(label), st.tickSize)),
  );
  const left = Math.max(40 * s, widestCategory + 27 * s) + (spec.xLabel ? 30 * s : 0);
  const widest = Math.max(1, w - left - 24 * s);
  const value = valueScale(spec, Math.max(2, Math.min(8, Math.floor(widest / (110 * s)))), 0);
  let plotW = widest;

  if (spec.totals) {
    // Each total is written past the end of its bar; shorten the axis until
    // the longest of them still ends inside the box.
    for (const total of barTotals(spec)) {
      const reach = value.at(Math.min(Math.max(total.end, value.min), value.max));
      // The width is an estimate, so leave a tenth of it and a margin over.
      const room = w - 16 * s - left - 10 * s
        - 1.1 * estimateTextWidth(formatPlotValue(total.value, spec.valueFormat), st.tickSize);

      if (reach > 0) plotW = Math.min(plotW, room / reach);
    }

    plotW = Math.max(widest * 0.3, plotW);
  }

  const plotBottom = top + plotH;
  const stripTop = spec.legend === 'top' ? above - 6 * s + 14 * s : plotBottom + below + 12 * s;
  return {
    left, top, plotW, plotH, plotRight: left + plotW, plotBottom, value,
    valueAt: (v) => left + value.at(v) * plotW,
    stripY: Array.from({ length: strip }, (_, row) => stripTop + row * STRIP_STEP * s),
  };
}

// --- Bars ------------------------------------------------------------------

/** One category's stack: the span it covers and the pieces it is made of. */
interface Stack {
  row: number;
  /** The most negative and most positive value the stack reaches. */
  low: number;
  high: number;
  total: number;
  segments: Array<{ series: number; from: number; to: number }>;
}

/** Pile each category's values up from zero, negatives downward. */
function stacks(spec: PlotSpec): Stack[] {
  return spec.xValues.map((_, row) => {
    const stack: Stack = { row, low: 0, high: 0, total: 0, segments: [] };
    spec.series.forEach((series, index) => {
      const value = series.values[row];

      if (!isNumeric(value) || value === 0) return;

      const from = value > 0 ? stack.high : stack.low;
      stack.segments.push({ series: index, from, to: clean(from + value) });

      if (value > 0) stack.high = clean(from + value);
      else stack.low = clean(from + value);

      stack.total = clean(stack.total + value);
    });
    return stack;
  });
}

/** The number written at the end of a bar, and the value it is written at. */
interface BarTotal {
  row: number;
  /** Which bar of a group; always 0 in a stack. */
  slot: number;
  value: number;
  end: number;
}

function barTotals(spec: PlotSpec): BarTotal[] {
  if (isStacked(spec)) {
    return stacks(spec)
      .filter((stack) => stack.segments.length > 0)
      .map((stack) => ({
        row: stack.row, slot: 0, value: stack.total, end: stack.total < 0 ? stack.low : stack.high,
      }));
  }

  return spec.series.flatMap((series, slot) =>
    spec.xValues.flatMap((_, row) => {
      const value = series.values[row];
      return isNumeric(value) ? [{ row, slot, value, end: value }] : [];
    }));
}

/** What the marks of a plot leave behind for the rest of the drawing. */
interface Marks {
  /** Drawn inside the clip when axis limits are pinned. */
  clipped: string[];
  /** Drawn over everything, never clipped: labels and totals. */
  over: string[];
  defs: string[];
  /** The boxes bars occupy, for keeping a corner legend off them. */
  bars: Array<{ x0: number; x1: number; top: number }>;
}

/**
 * A bar from the baseline to its value, rounded only at the value end.
 *
 * `cat` runs along the category axis and `base`/`end` along the value axis;
 * `horizontal` says which of the two is x.
 */
function barPath(
  horizontal: boolean, cat: number, base: number, thickness: number, end: number,
  radius: number, fill: string,
): string {
  const r = Math.min(radius, thickness / 2, Math.abs(end - base));
  // The corners curl back toward the baseline, whichever side that is.
  const dir = end <= base ? 1 : -1;
  const at = (c: number, v: number): string => (horizontal ? `${px(v)},${px(c)}` : `${px(c)},${px(v)}`);
  const d = `M${at(cat, base)} L${at(cat, end + dir * r)}`
    + ` Q${at(cat, end)} ${at(cat + r, end)}`
    + ` L${at(cat + thickness - r, end)}`
    + ` Q${at(cat + thickness, end)} ${at(cat + thickness, end + dir * r)}`
    + ` L${at(cat + thickness, base)} Z`;
  return `<path d="${d}" fill="${fill}"/>`;
}

/** Diagonal strokes over a thin wash of the same colour. */
function hatchPattern(patternId: string, color: string, s: number): string {
  const size = 9 * s;
  return `<pattern id="${patternId}" width="${px(size)}" height="${px(size)}"`
    + ' patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
    + `<rect width="${px(size)}" height="${px(size)}" fill="${escapeXml(color)}" fill-opacity="0.22"/>`
    + `<line x1="0" y1="0" x2="0" y2="${px(size)}" stroke="${escapeXml(color)}"`
    + ` stroke-width="${px(4 * s)}"/></pattern>`;
}

/** Return the `fill` of each series' bars, registering the patterns they need. */
function barFills(spec: PlotSpec, id: string, s: number, defs: string[]): string[] {
  return spec.series.map((series, index) => {
    if (series.pattern !== 'hatch') return escapeXml(series.color);

    const patternId = domId('plot-hatch', id, index);
    defs.push(hatchPattern(patternId, series.color, s));
    return `url(#${patternId})`;
  });
}

function barMarks(spec: PlotSpec, st: Style, frame: Frame, fills: string[]): Marks {
  const { s } = st;
  const horizontal = isHorizontal(spec);
  const stacked = isStacked(spec);
  const rows = spec.xValues.length;
  const band = (horizontal ? frame.plotH : frame.plotW) / Math.max(1, rows);
  const origin = horizontal ? frame.top : frame.left;
  const group = band * BAR_GROUP_FILL;
  const count = stacked ? 1 : Math.max(1, spec.series.length);
  const gap = Math.min(2 * s, group / count / 4);
  const thickness = Math.max(0.5, (group - gap * (count - 1)) / count);
  const slotAt = (row: number, slot: number): number =>
    origin + band * (row + 0.5) - group / 2 + slot * (thickness + gap);
  const { value } = frame;
  const baseValue = value.log ? value.min : Math.min(Math.max(0, value.min), value.max);
  const base = frame.valueAt(baseValue);
  const marks: Marks = { clipped: [], over: [], defs: [], bars: [] };
  const note = (cat: number, end: number): void => {
    // Only upright bars can sit under a corner legend's headroom check.
    if (!horizontal) marks.bars.push({ x0: cat, x1: cat + thickness, top: Math.min(base, end) });
  };

  if (stacked) {
    // The surface shows through between segments, so same-coloured
    // neighbours in different rows still read as separate pieces.
    const seam = 3 * s;
    for (const stack of stacks(spec)) {
      const cat = slotAt(stack.row, 0);
      stack.segments.forEach((segment, index) => {
        const outward = segment.to > segment.from ? 1 : -1;
        const direction = (horizontal ? 1 : -1) * outward;
        const end = frame.valueAt(segment.to);
        let start = frame.valueAt(segment.from);
        const first = segment.from === 0;

        if (!first) start = Math.abs(end - start) > seam + 1 ? start + direction * seam : end - direction;

        const last = !stack.segments.slice(index + 1).some((next) => (next.to > next.from) === (outward > 0));
        marks.clipped.push(
          barPath(horizontal, cat, start, thickness, end, last ? 4 * s : 0, fills[segment.series]),
        );
      });

      if (stack.segments.length) note(cat, frame.valueAt(stack.high));
    }
  } else {
    spec.series.forEach((series, index) => {
      for (let row = 0; row < rows; row += 1) {
        const v = series.values[row];

        if (!isNumeric(v) || !value.holds(v)) continue;

        const cat = slotAt(row, index);
        marks.clipped.push(barPath(horizontal, cat, base, thickness, frame.valueAt(v), 4 * s, fills[index]));
        note(cat, frame.valueAt(v));
      }
    });
  }

  if (spec.totals) {
    for (const total of barTotals(spec)) {
      if (!value.holds(total.end)) continue;

      const text = escapeXml(formatPlotValue(total.value, spec.valueFormat));
      const centre = slotAt(total.row, total.slot) + thickness / 2;
      const end = frame.valueAt(Math.min(Math.max(total.end, value.min), value.max));
      const [x, y, anchor] = horizontal
        ? [end + 10 * s, centre + st.tickSize * 0.36, 'start']
        : [centre, end - 8 * s, 'middle'];
      marks.over.push(
        `<text x="${px(x)}" y="${px(y)}" fill="${escapeXml(st.titleInk)}"`
        + ` font-size="${px(st.tickSize)}" text-anchor="${anchor}">${text}</text>`,
      );
    }
  }

  return marks;
}

// --- Lines -----------------------------------------------------------------

/** A marker's reach from its centre, as a multiple of the line width. */
const MARKER_RADIUS = 2;

/**
 * Draw one point marker.
 *
 * Args:
 *     shape: Which marker; `none` draws nothing.
 *     cx: Centre x.
 *     cy: Centre y.
 *     r: The radius of the round marker; other shapes are sized to weigh the same.
 *     color: The series colour.
 *     hollow: Outlined instead of filled, for a value that is not final.
 *     halo: The slide's background colour, or null when unknown. A filled
 *         marker is ringed with it and a hollow one filled with it, so both
 *         punch through the line they sit on.
 *     lineWidth: The plot's line width.
 */
function markerSvg(
  shape: PlotSeries['marker'], cx: number, cy: number, r: number, color: string,
  hollow: boolean, halo: string | null, lineWidth: number,
): string {
  if (shape === 'none') return '';

  const stroke = lineWidth * 0.8;
  // A hollow marker's outline is centred on its edge; pull it in so both
  // kinds reach equally far.
  const reach = hollow ? r - stroke / 2 + lineWidth / 4 : r;
  const paint = hollow
    ? ` fill="${escapeXml(halo ?? 'none')}" stroke="${escapeXml(color)}" stroke-width="${px(stroke)}"`
    : ` fill="${escapeXml(color)}"`
      + (halo ? ` stroke="${escapeXml(halo)}" stroke-width="${px(lineWidth / 2)}"` : '');

  if (shape === 'circle') return `<circle cx="${px(cx)}" cy="${px(cy)}" r="${px(reach)}"${paint}/>`;

  if (shape === 'square') {
    const half = reach * 0.9;
    return `<rect x="${px(cx - half)}" y="${px(cy - half)}" width="${px(half * 2)}"`
      + ` height="${px(half * 2)}"${paint}/>`;
  }

  const big = reach * 1.3;
  const d = shape === 'diamond'
    ? `M${px(cx)},${px(cy - big)} L${px(cx + big)},${px(cy)} L${px(cx)},${px(cy + big)}`
      + ` L${px(cx - big)},${px(cy)} Z`
    : `M${px(cx)},${px(cy - big)} L${px(cx + big * 0.95)},${px(cy + big * 0.72)}`
      + ` L${px(cx - big * 0.95)},${px(cy + big * 0.72)} Z`;
  return `<path d="${d}"${paint}/>`;
}

/** The stroke attributes of a line style, beyond colour and width. */
function dashAttrs(line: PlotSeries['line'], lineWidth: number): string {
  if (line === 'dashed') return ` stroke-dasharray="${px(lineWidth * 3.5)} ${px(lineWidth * 2.5)}"`;

  if (line === 'dotted') return ` stroke-dasharray="0 ${px(lineWidth * 2.2)}" stroke-linecap="round"`;

  return '';
}

function isHollow(series: PlotSeries, index: number): boolean {
  return Array.isArray(series.hollow) ? series.hollow[index] === true : series.hollow;
}

/** Whether a series' points are marked, given the plot-wide switch. */
function showsMarkers(spec: PlotSpec, series: PlotSeries, drawn: number): boolean {
  // A series with no line, or a single sample, would otherwise be invisible.
  return series.marker !== 'none' && (spec.markers || series.line === 'none' || drawn === 1);
}

/** One sample of a series in data space; `index` is its place in the series. */
interface Sample {
  x: number;
  y: number;
  index: number;
}

/**
 * Return a series' samples in drawing order, with `null` where one is missing.
 *
 * Args:
 *     spec: The plot.
 *     series: The series to read.
 *     numericX: Whether x is a number axis; otherwise `x` is the row index.
 */
function samplesOf(spec: PlotSpec, series: PlotSeries, numericX: boolean): Array<Sample | null> {
  if (series.points) return series.points.map(([x, y], index) => ({ x, y, index }));

  // Text categories have no place on the number axis that points need.
  if (numericX && !spec.xValues.every(isNumeric)) return [];

  const rows = spec.xValues.map((x, index) => ({ x: numericX ? x as number : index, y: series.values[index], index }));

  // Rows are in the order they were typed; a line runs left to right.
  if (numericX) rows.sort((a, b) => a.x - b.x);

  return rows.map((row) => (isNumeric(row.y) ? { x: row.x, y: row.y, index: row.index } : null));
}

function lineMarks(
  spec: PlotSpec, st: Style, frame: Frame, xAt: (x: number) => number | null,
): Marks {
  const { s } = st;
  const numericX = hasNumericX(spec);
  const radius = spec.lineWidth * MARKER_RADIUS;
  const marks: Marks = { clipped: [], over: [], defs: [], bars: [] };
  const inside = (x: number, y: number): boolean =>
    x >= frame.left - 0.5 && x <= frame.plotRight + 0.5 && y >= frame.top - 0.5 && y <= frame.plotBottom + 0.5;

  // Labels sit among lines and markers; a ring of the surface colour behind
  // the letters keeps them legible where they cross one.
  const labelHalo = spec.colors.halo
    ? ` stroke="${escapeXml(spec.colors.halo)}" stroke-width="${px(5 * s)}" stroke-linejoin="round"`
      + ' paint-order="stroke"'
    : '';

  for (const series of spec.series) {
    // Runs of consecutive samples; a missing one ends a run only when the
    // series asks for gaps. Otherwise it is skipped: series sampled at
    // different x values share one column and must still read as lines.
    const runs: Array<Array<{ x: number; y: number; index: number }>> = [[]];
    for (const sample of samplesOf(spec, series, numericX)) {
      const x = sample && frame.value.holds(sample.y) ? xAt(sample.x) : null;

      if (sample && x !== null) runs[runs.length - 1].push({ x, y: frame.valueAt(sample.y), index: sample.index });
      else if (series.gaps && runs[runs.length - 1].length) runs.push([]);
    }

    const drawn = runs.flat();
    const color = escapeXml(series.color);

    if (series.line !== 'none') {
      for (const run of runs) {
        if (run.length < 2) continue;

        const d = run.map((p, i) => `${i ? 'L' : 'M'}${px(p.x)},${px(p.y)}`).join(' ');
        marks.clipped.push(
          `<path d="${d}" fill="none" stroke="${color}"`
          + ` stroke-width="${px(spec.lineWidth)}"${dashAttrs(series.line, spec.lineWidth)}/>`,
        );
      }
    }

    // An isolated sample between two gaps has no line to show it.
    const lonely = new Set(runs.filter((run) => run.length === 1).map((run) => run[0]));
    const marked = showsMarkers(spec, series, drawn.length);
    for (const point of drawn) {
      if (marked || (series.marker !== 'none' && lonely.has(point))) {
        marks.clipped.push(markerSvg(
          series.marker, point.x, point.y, radius, series.color,
          isHollow(series, point.index), spec.colors.halo, spec.lineWidth,
        ));
      }

      const label = series.labels[point.index];

      if (label && inside(point.x, point.y)) {
        const off = (series.marker === 'none' ? spec.lineWidth / 2 : radius * 1.3) + 7 * s;
        const width = estimateTextWidth(label, st.labelSize);
        const place = (side: PlotSeries['labelPosition']) => {
          const [x, y, anchor] = ({
            top: [point.x, point.y - off, 'middle'],
            bottom: [point.x, point.y + off + st.labelSize * 0.72, 'middle'],
            right: [point.x + off, point.y + st.labelSize * 0.35, 'start'],
            left: [point.x - off, point.y + st.labelSize * 0.35, 'end'],
          } as const)[side];
          const x0 = anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2;
          // Sideways a label may reach into the margin beside the plot area,
          // but not past the far edge, where the box ends, nor over the ticks.
          const fits = x0 >= frame.left && x0 + width <= frame.plotRight + 16 * s
            && y - st.labelSize * 0.8 >= frame.top - st.labelSize && y <= frame.plotBottom;
          return { x, y, anchor, fits };
        };
        // A label that would leave the plot area on its side goes to the
        // opposite one: the last point of a curve has no room on its right.
        const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const;
        const wanted = place(series.labelPosition);
        const flipped = wanted.fits ? wanted : place(opposite[series.labelPosition]);
        const { x, y, anchor } = flipped.fits ? flipped : wanted;
        marks.over.push(mutedText(st, x, y, label, anchor, st.labelSize, labelHalo));
      }
    }
  }

  return marks;
}

// --- Drawing ---------------------------------------------------------------

/**
 * Draw a plot at a given size.
 *
 * Args:
 *     spec: The plot's data and styling.
 *     w: The width of the box, in canvas pixels.
 *     h: The height of the box, in canvas pixels.
 *     id: A page-unique token for the clip path and fill patterns the
 *         drawing may define; the element id, normally.
 *
 * Returns:
 *     A complete `<svg>` element as markup.
 */
export function plotSvg(spec: PlotSpec, w: number, h: number, id = 'plot'): string {
  return draw(spec, w, h, id, 0);
}

/** `plotSvg`, with the number of spare value steps left above the data. */
function draw(spec: PlotSpec, w: number, h: number, id: string, headroom: number): string {
  const st = styleOf(spec);
  const { s } = st;
  const horizontal = isHorizontal(spec);
  const entries = legendEntries(spec);
  const stripped = entries.length > 0 && (spec.legend === 'top' || spec.legend === 'bottom');
  const layout = (strip: StripRows): Frame => (horizontal
    ? layoutHorizontal(spec, st, w, h, strip)
    : layoutVertical(spec, st, w, h, headroom, strip));
  let frame = layout(stripped ? 1 : 0);
  let strip = stripped ? stripLayout(spec, st, entries, frame) : null;

  // A strip that wraps needs more room than the one row it was given.
  if (strip && strip.rows > 1) {
    frame = layout(strip.rows);
    strip = stripLayout(spec, st, entries, frame);
  }

  const { left, top, plotW, plotH, plotRight, plotBottom, value } = frame;
  const rows = spec.xValues.length;
  const numericX = hasNumericX(spec);
  const out: string[] = [];

  if (spec.title) {
    out.push(
      `<text x="${px(left)}" y="${px(30 * s)}" fill="${escapeXml(st.titleInk)}"`
      + ` font-size="${px(st.titleSize)}" font-weight="600">${escapeXml(spec.title)}</text>`,
    );
  }

  // Rules across the value axis. The lowest is the floor and is drawn even
  // with the grid off, so the plot always has something to stand on.
  const floor = value.ticks.length ? value.ticks[0] : value.min;
  for (const tick of value.ticks) {
    const at = frame.valueAt(tick);

    if (spec.grid || tick === floor) {
      out.push(horizontal ? gridLine(st, at, at, top, plotBottom) : gridLine(st, left, plotRight, at, at));
    }

    out.push(horizontal
      ? mutedText(st, at, plotBottom + 34 * s, formatTick(tick), 'middle')
      : mutedText(st, left - 12 * s, at + 8 * s, formatTick(tick), 'end'));
  }

  // The other axis: categories, or numbers under a line plot.
  let xAt: (x: number) => number | null = () => null;
  let xLimited = false;

  if (horizontal) {
    const band = plotH / Math.max(1, rows);
    // Thin the labels rather than let neighbours run into each other.
    const every = Math.max(1, Math.ceil((st.tickSize + 4 * s) / Math.max(1, band)));
    spec.xValues.forEach((label, row) => {
      if (row % every !== 0) return;

      out.push(mutedText(st, left - 12 * s, top + band * (row + 0.5) + 8 * s, String(label), 'end'));
    });
  } else {
    const ticks: Array<{ x: number; label: string }> = [];
    const band = plotW / Math.max(1, rows);

    if (numericX) {
      const shared = spec.series.some((series) => !series.points) && spec.xValues.every(isNumeric);
      const x = fitScale({
        values: [
          ...(shared ? spec.xValues as number[] : []),
          ...spec.series.flatMap((series) => (series.points ?? []).map((point) => point[0])),
        ],
        min: spec.xMin,
        max: spec.xMax,
        log: spec.xScale === 'log',
        ticks: spec.xTicks,
        target: Math.max(2, Math.min(8, Math.floor(plotW / (90 * s)))),
        round: false,
        // A shared x column runs edge to edge, as a sweep should; points of
        // their own are scattered, and the outermost need room for a marker
        // and its label.
        pad: shared ? 0 : 0.05,
      });
      xAt = (v) => (x.holds(v) ? left + x.at(v) * plotW : null);
      xLimited = spec.xMin !== null || spec.xMax !== null;
      for (const tick of x.ticks) ticks.push({ x: left + x.at(tick) * plotW, label: formatTick(tick) });
    } else {
      xAt = spec.kind === 'bar'
        ? (row) => left + band * (row + 0.5)
        // Categories on a line plot run edge to edge, like a numeric axis does.
        : (row) => (rows > 1 ? left + (row / (rows - 1)) * plotW : left + plotW / 2);
      const labels = spec.xValues.map((label) => String(label));
      const widest = Math.max(0, ...labels.map((label) => estimateTextWidth(label, st.tickSize)));
      const room = spec.kind === 'bar' ? band : plotW / Math.max(1, rows - 1);
      // Thin the labels rather than let neighbours run into each other.
      const every = Math.max(1, Math.ceil((widest + 12 * s) / Math.max(1, room)));
      labels.forEach((label, row) => {
        if (row % every === 0) ticks.push({ x: xAt(row) as number, label });
      });
    }

    for (const tick of ticks) out.push(mutedText(st, tick.x, plotBottom + 34 * s, tick.label, 'middle'));
  }

  // Axis titles follow the data, not the screen: `yLabel` names the values
  // and `xLabel` the categories, whichever way the plot is turned.
  const under = horizontal ? spec.yLabel : spec.xLabel;
  const beside = horizontal ? spec.xLabel : spec.yLabel;

  if (under) {
    out.push(mutedText(st, left + plotW / 2, plotBottom + 57 * s, under, 'middle', st.axisTitleSize));
  }

  if (beside) {
    const cx = st.axisTitleSize;
    const cy = top + plotH / 2;
    out.push(mutedText(
      st, cx, cy, beside, 'middle', st.axisTitleSize, ` transform="rotate(-90 ${px(cx)} ${px(cy)})"`,
    ));
  }

  const defs: string[] = [];
  const fills = spec.kind === 'bar' ? barFills(spec, id, s, defs) : [];
  const marks = spec.kind === 'bar'
    ? barMarks(spec, st, frame, fills)
    : lineMarks(spec, st, frame, xAt);

  if (defs.length) out.push(`<defs>${defs.join('')}</defs>`);

  // Pinned limits can leave data outside the plot area; only then is a clip
  // worth the id it costs.
  if (spec.yMin !== null || spec.yMax !== null || xLimited) {
    // The clip is a marker's reach larger than the plot area, so a point
    // sitting exactly on a limit keeps its whole dot.
    const reach = spec.kind === 'bar' ? 0 : spec.lineWidth * 2.5;
    const clipId = domId('plot-clip', id);
    out.push(
      `<defs><clipPath id="${clipId}"><rect x="${px(left - reach)}" y="${px(top - reach)}"`
      + ` width="${px(plotW + reach * 2)}" height="${px(plotH + reach * 2)}"/></clipPath></defs>`
      + `<g clip-path="url(#${clipId})">${marks.clipped.join('')}</g>`,
    );
  } else {
    out.push(...marks.clipped);
  }

  out.push(...marks.over);

  if (strip) {
    out.push(...strip.items.map((item) => legendEntry(spec, st, item.entry, fills, item.x, item.y, strip.swatch)));
  } else {
    const key = cornerLegend(spec, entries, { left, top, plotRight, plotBottom, s });

    // A legend printed over filled bars is unreadable, and unlike a line a bar
    // cannot be seen through. With the top of the axis free, buy the legend its
    // room by adding steps above the data instead.
    if (
      key && spec.kind === 'bar' && spec.legend.startsWith('top-') && spec.yMax === null
      && spec.yTicks === null && !value.log && headroom < 8
      && marks.bars.some((bar) => bar.x1 > key.x0 && bar.x0 < key.x1 && bar.top < key.y1)
    ) {
      return draw(spec, w, h, id, headroom + 1);
    }

    if (key) {
      out.push(...entries.map((entry, index) =>
        legendEntry(spec, st, entry, fills, key.x0, key.y0 + index * key.step, key.swatch)));
    }
  }

  // Block layout, like a shape: an inline SVG would sit on a text baseline.
  return `<svg width="100%" height="100%" viewBox="0 0 ${px(w)} ${px(h)}"`
    + ' preserveAspectRatio="none" style="display:block; overflow:visible">'
    + `${out.join('')}</svg>`;
}

// --- Legend ----------------------------------------------------------------

interface LegendEntry {
  series: PlotSeries;
  /** The series' index in the spec, which its bar fill is filed under. */
  index: number;
}

/** Only named series are listed; an unnamed one is a reference line. */
function legendEntries(spec: PlotSpec): LegendEntry[] {
  if (spec.legend === 'none') return [];

  return spec.series
    .map((series, index) => ({ series, index }))
    .filter((entry) => entry.series.name.trim() !== '');
}

const LEGEND_LABEL_GAP = 10;

/** Lines are keyed by a stroke, bars by a chip of their fill. */
function swatchWidth(spec: PlotSpec, s: number): number {
  return (spec.kind === 'bar' ? 18 : 40) * s;
}

interface CornerLegend {
  /** Left edge of the swatches and the bounds of the whole block. */
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  swatch: number;
  step: number;
}

/** Place a legend in a corner of the plot area; null when it is not there. */
function cornerLegend(
  spec: PlotSpec,
  entries: LegendEntry[],
  area: { left: number; top: number; plotRight: number; plotBottom: number; s: number },
): CornerLegend | null {
  if (entries.length === 0) return null;

  const { s } = area;
  const swatch = swatchWidth(spec, s);
  const labelGap = LEGEND_LABEL_GAP * s;
  const step = 34 * s;
  const inset = 16 * s;
  const widest = Math.max(...entries.map((e) => estimateTextWidth(e.series.name, spec.textSize)));
  const x0 = spec.legend.endsWith('right')
    ? Math.max(area.left + inset, area.plotRight - inset - swatch - labelGap - widest)
    : area.left + inset;
  const y0 = spec.legend.startsWith('top')
    ? area.top + 28 * s
    : area.plotBottom - 28 * s - step * (entries.length - 1);
  return {
    x0, x1: x0 + swatch + labelGap + widest, y0,
    y1: y0 + step * (entries.length - 1) + 14 * s, swatch, step,
  };
}

interface StripLegend {
  rows: number;
  swatch: number;
  items: Array<{ entry: LegendEntry; x: number; y: number }>;
}

/** Flow the legend as a row along the plot area, wrapping where it must. */
function stripLayout(spec: PlotSpec, st: Style, entries: LegendEntry[], frame: Frame): StripLegend {
  const { s } = st;
  const swatch = swatchWidth(spec, s);
  const items: StripLegend['items'] = [];
  let row = 0;
  let x = frame.left;
  for (const entry of entries) {
    const width = swatch + LEGEND_LABEL_GAP * s + estimateTextWidth(entry.series.name, spec.textSize);

    if (x > frame.left && x + width > frame.left + frame.plotW) {
      row += 1;
      x = frame.left;
    }

    const y = frame.stripY[row] ?? (frame.stripY[0] ?? 0) + row * STRIP_STEP * s;
    items.push({ entry, x, y });
    x += width + 26 * s;
  }

  return { rows: row + 1, swatch, items };
}

/** One legend entry: the series' mark, then its name in its colour. */
function legendEntry(
  spec: PlotSpec, st: Style, entry: LegendEntry, fills: string[], x0: number, cy: number,
  swatch: number,
): string {
  const { s } = st;
  const { series } = entry;
  const color = escapeXml(series.color);
  let mark: string;

  if (spec.kind === 'bar') {
    mark = `<rect x="${px(x0)}" y="${px(cy - 9 * s)}" width="${px(swatch)}"`
      + ` height="${px(swatch)}" rx="${px(3 * s)}" fill="${fills[entry.index] ?? color}"/>`;
  } else {
    mark = series.line === 'none' ? '' : (
      `<line x1="${px(x0)}" x2="${px(x0 + swatch)}" y1="${px(cy)}" y2="${px(cy)}"`
      + ` stroke="${color}" stroke-width="${px(spec.lineWidth + 1)}"`
      + `${dashAttrs(series.line, spec.lineWidth + 1)}/>`
    );

    // A plain line is keyed by its stroke alone; a marker joins it only
    // when the marker is what tells this series from the next.
    if (series.marker !== 'none' && (series.line === 'none' || series.marker !== 'circle' || series.hollow === true)) {
      mark += markerSvg(
        series.marker, x0 + swatch / 2, cy, spec.lineWidth * MARKER_RADIUS, series.color,
        series.hollow === true, spec.colors.halo, spec.lineWidth,
      );
    }
  }

  return `${mark}<text x="${px(x0 + swatch + LEGEND_LABEL_GAP * s)}" y="${px(cy + 8 * s)}" fill="${color}"`
    + ` font-size="${px(spec.textSize)}">${escapeXml(series.name)}</text>`;
}
