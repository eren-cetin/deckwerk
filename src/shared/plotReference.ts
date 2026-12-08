import {
  PLOT_AXIS_SCALES, PLOT_BAR_PATTERNS, PLOT_LABEL_POSITIONS, PLOT_LEGEND_POSITIONS,
  PLOT_LINE_STYLES, PLOT_MARKERS, PlotSeriesSchema, PlotSpecSchema,
} from './deck.js';

/**
 * What an agent is told about plots, in one place.
 *
 * The brief every deck folder gets (`AGENTS.md`), `slide-agent plot --help`,
 * the mirror's `./deck plot --help` and the `plot` capability all print text
 * built here, from the schema's own keys, defaults and enums. A field added
 * to `PlotSpecSchema` without a line in these tables fails
 * `test/plotReference.test.ts`, so the documentation cannot fall behind the
 * build that prints it.
 */

/** One field of a plot description: what it accepts and what it does. */
export interface PlotField {
  name: string;
  /** What may be written, as an agent would read it. */
  accepts: string;
  does: string;
}

const oneOf = (values: readonly string[]): string => values.map((value) => `"${value}"`).join(' | ');

/** Every top-level field of a plot description, in the order worth reading. */
export const PLOT_FIELDS: PlotField[] = [
  { name: 'kind', accepts: '"line" | "bar"', does: 'Lines and markers, or bars.' },
  { name: 'xValues', accepts: 'numbers or strings', does: 'The shared x column. All numbers make a numeric axis; any string makes categories. Bars always read it as categories.' },
  { name: 'series', accepts: 'up to 24 series', does: 'The data and how each series is drawn; see the series fields.' },
  { name: 'stacked', accepts: 'boolean', does: 'Bars: pile the series into one bar per category. Same colour, same segment in every bar.' },
  { name: 'orientation', accepts: '"vertical" | "horizontal"', does: 'Bars: horizontal lists the categories top to bottom, first at the top.' },
  { name: 'totals', accepts: 'boolean', does: 'Bars: write each bar\'s value (a stack\'s total) at its end.' },
  { name: 'valueFormat', accepts: '{ decimals, prefix, suffix }', does: 'How totals are written: {"decimals":1,"suffix":" GFLOPs"} gives "17.8 GFLOPs". decimals null writes the shortest exact form.' },
  { name: 'title', accepts: 'string', does: 'Left-aligned over the plot. State the direction here ("FID (lower is better)").' },
  { name: 'xLabel', accepts: 'string', does: 'Title of the x (category) axis.' },
  { name: 'yLabel', accepts: 'string', does: 'Title of the value axis. On horizontal bars the value axis runs left to right and this sits under it.' },
  { name: 'yMin', accepts: 'number | null', does: 'Pins the lower end of the value axis; null fits the data to round ticks.' },
  { name: 'yMax', accepts: 'number | null', does: 'Pins the upper end of the value axis.' },
  { name: 'xMin', accepts: 'number | null', does: 'Pins the left end of a numeric x axis.' },
  { name: 'xMax', accepts: 'number | null', does: 'Pins the right end of a numeric x axis.' },
  { name: 'yScale', accepts: oneOf(PLOT_AXIS_SCALES), does: 'log spaces the value axis by ratio; values must be positive. Not for stacks.' },
  { name: 'xScale', accepts: oneOf(PLOT_AXIS_SCALES), does: 'The same for a numeric x axis.' },
  { name: 'yTicks', accepts: 'numbers | null', does: 'The exact tick values to draw, e.g. [10, 15, 20, 30, 50]; the axis stretches to hold them.' },
  { name: 'xTicks', accepts: 'numbers | null', does: 'The same for a numeric x axis.' },
  { name: 'legend', accepts: oneOf(PLOT_LEGEND_POSITIONS), does: 'A corner inside the plot area, or a row above ("top") or below ("bottom") it. Only named series are listed. Stacked bars default to "top".' },
  { name: 'grid', accepts: 'boolean', does: 'Hairlines at the value ticks. The floor line is always drawn.' },
  { name: 'markers', accepts: 'boolean', does: 'Lines: mark every point. Off, only series without a line, and single points, keep their markers.' },
  { name: 'lineWidth', accepts: '0.5 to 24', does: 'Lines: stroke width; markers scale with it.' },
  { name: 'textSize', accepts: '6 to 120', does: 'Tick-label size in canvas pixels. Every other measure scales with it.' },
  { name: 'colors', accepts: '{ title, axis, grid, halo }', does: 'Ink for everything that is not a series. Left out, each comes from the deck theme; null follows the slide\'s own text colour.' },
];

/** Every field of one series. */
export const PLOT_SERIES_FIELDS: PlotField[] = [
  { name: 'name', accepts: 'string', does: 'Shown in the legend. Leave it empty to keep a reference line out of the legend.' },
  { name: 'color', accepts: 'CSS colour', does: 'Left out, series take a built-in cycle.' },
  { name: 'values', accepts: 'numbers | null', does: 'One per xValues entry. null is a missing sample: a line bridges it, a bar is absent. Never write 0 for "no data".' },
  { name: 'points', accepts: '[[x, y], …] | null', does: 'Lines: the series\' own samples, drawn in the order written, instead of values. For series that do not share x values.' },
  { name: 'line', accepts: oneOf(PLOT_LINE_STYLES), does: 'Lines: the stroke. "none" leaves the markers alone (a scatter, a single reference point).' },
  { name: 'marker', accepts: oneOf(PLOT_MARKERS), does: 'Lines: the shape at each point.' },
  { name: 'hollow', accepts: 'boolean | booleans', does: 'Lines: outlined markers, for every point (true) or point by point ([false, true, …]). Reads as "not final".' },
  { name: 'gaps', accepts: 'boolean', does: 'Lines: break the line at a null instead of bridging it.' },
  { name: 'labels', accepts: 'strings | null', does: 'Lines: a short text beside each point, in the muted ink; null skips a point.' },
  { name: 'labelPosition', accepts: oneOf(PLOT_LABEL_POSITIONS), does: 'Lines: which side of the point its label sits on. A label that would leave the plot area there is put on the opposite side.' },
  { name: 'pattern', accepts: oneOf(PLOT_BAR_PATTERNS), does: 'Bars: "hatch" draws the series striped, for a segment that is not like the others (idle time among work).' },
];

/** A worked plot: what it is for, the box it suits, and its description. */
export interface PlotExample {
  id: string;
  title: string;
  /** One line on when this shape of plot is the right one. */
  when: string;
  size: { w: number; h: number };
  spec: Record<string, unknown>;
}

export const PLOT_EXAMPLES: PlotExample[] = [
  {
    id: 'line',
    title: 'Lines over a shared x',
    when: 'Series sampled at the same x values: training curves, sweeps. A dashed, unnamed series is a reference line.',
    size: { w: 780, h: 470 },
    spec: {
      title: 'FID (lower is better)',
      xLabel: 'CFG scale',
      xValues: [3, 3.5, 4, 4.5, 5],
      series: [
        { name: 'baseline', values: [8.91, 8.75, 9, 9.5, 10.05] },
        { name: 'ours', values: [9.86, 9.15, 8.88, 8.85, 8.99] },
        { name: '', color: '#989ca7', line: 'dashed', marker: 'none', values: [9.2, 9.2, 9.2, 9.2, 9.2] },
      ],
    },
  },
  {
    id: 'xy',
    title: 'Series with their own points',
    when: 'Each series has its own x values: cost against quality, a scatter, one reference point. Here on a log value axis with chosen ticks, a label per point, and hollow markers for results still pending.',
    size: { w: 900, h: 560 },
    spec: {
      title: 'FID vs. cost',
      xLabel: 'GFLOPs',
      yScale: 'log',
      yTicks: [10, 15, 20, 30, 50],
      series: [
        {
          name: 'ours',
          points: [[4.1, 46], [7.2, 29], [10.4, 21], [14.0, 16.5], [17.8, 13.9]],
          labels: ['b=0', 'b=0.25', 'b=0.5', 'b=0.75', 'b=1'],
          hollow: [false, false, false, true, true],
        },
        {
          name: 'pruned',
          points: [[5.0, 52], [8.9, 35], [12.1, 27], [15.6, 21], [19.5, 18.2]],
          labelPosition: 'bottom',
        },
        { name: 'Dense JiT-B/16', points: [[23.6, 12.4]], marker: 'diamond', line: 'none' },
      ],
    },
  },
  {
    id: 'stacked-bars',
    title: 'Stacked horizontal bars',
    when: 'How a total divides, row by row: a cost breakdown per configuration. Totals at the bar ends, one segment hatched.',
    size: { w: 1100, h: 520 },
    spec: {
      kind: 'bar',
      stacked: true,
      orientation: 'horizontal',
      totals: true,
      valueFormat: { decimals: 1, suffix: ' ms' },
      xValues: ['b = 0', 'b = 0.5', 'b = 1', 'Dense JiT-B/16'],
      series: [
        { name: 'attention', values: [6.1, 9.4, 12.8, 16.2] },
        { name: 'MLP', values: [4.2, 6.0, 8.1, 11.9] },
        { name: 'routing', values: [1.1, 1.3, 1.4, null] },
        { name: 'idle', pattern: 'hatch', values: [3.0, 2.1, 1.2, 6.7] },
      ],
    },
  },
  {
    id: 'bars',
    title: 'Grouped bars',
    when: 'A few series compared across categories: ablations, accuracy by dataset.',
    size: { w: 780, h: 470 },
    spec: {
      kind: 'bar',
      title: 'Accuracy by dataset',
      yLabel: 'Top-1 (%)',
      yMin: 0,
      yMax: 100,
      legend: 'top-left',
      xValues: ['CIFAR', 'ImageNet', 'Places'],
      series: [
        { name: 'baseline', values: [91, 76, 54] },
        { name: 'ours', values: [94, 81, 59] },
      ],
    },
  },
];

function defaultOf(schema: { parse(input: unknown): unknown }, name: string): string {
  const value = (schema.parse({}) as Record<string, unknown>)[name];
  return JSON.stringify(value);
}

function fieldLines(fields: PlotField[], schema: { parse(input: unknown): unknown }): string {
  return fields
    .map((field) => `  ${field.name}  (${field.accepts}; default ${defaultOf(schema, field.name)})\n      ${field.does}`)
    .join('\n');
}

function exampleMarkup(example: PlotExample): string {
  return `<div data-element="plot" data-plot='${JSON.stringify(example.spec)}'`
    + ` style="width:${example.size.w}px; height:${example.size.h}px;"></div>`;
}

/**
 * Return the full plot reference: every field with its default, and a worked
 * example of each kind of plot.
 *
 * Args:
 *     command: What the CLI is called where this is printed.
 */
export function plotReference(command = 'slide-agent'): string {
  return `Plots: a chart drawn from its own data, in the deck's plot style.

Place one in an authoring page as a box with a width and a height. The JSON in
data-plot is the whole plot; anything inside the div is redrawn.

  <div data-element="plot" data-plot='{"xValues":[1,2,3],"series":[{"name":"loss","values":[3,2,1]}]}'
       style="width:780px; height:470px;"></div>

  ${command} plot [deck] spec.json [--size WxH]
      checks a description and prints that markup with the drawing inside it,
      and "problems": what is valid but will not draw as written.

A field that is not listed here is an error, not ignored. Every field has a
default, so a plot is at least "series", plus "xValues" unless every series
has "points".

PLOT FIELDS

${fieldLines(PLOT_FIELDS, PlotSpecSchema)}

SERIES FIELDS

${fieldLines(PLOT_SERIES_FIELDS, PlotSeriesSchema)}

EXAMPLES

${PLOT_EXAMPLES.map((example) => `${example.title}. ${example.when}\n\n  ${exampleMarkup(example)}`).join('\n\n')}
`;
}

/**
 * Return the plot section of a deck folder's `AGENTS.md`: enough to place a
 * plot of each kind, and where the rest is.
 */
export function plotBriefSection(): string {
  const compact = (id: string): string => {
    const example = PLOT_EXAMPLES.find((item) => item.id === id);
    return example ? JSON.stringify(example.spec) : '{}';
  };
  return `## Plots

A chart of data is always a native plot, never an image or a hand-drawn SVG:
it wears the deck's style and stays editable. It is a box with a size, and
\`data-plot\` is its whole description, as single-quoted JSON:

    <div data-element="plot" data-plot='{…}' style="width:780px; height:470px;"></div>

- Lines over a shared x: \`xValues\`, and \`values\` per series (\`null\` = no sample).
  \`${compact('line')}\`
- Series with their own x (cost vs. quality, scatter): \`points\` per series.
  \`${compact('xy')}\`
- Bars: \`"kind":"bar"\`; \`stacked\`, \`"orientation":"horizontal"\`, \`totals\`.
  \`${compact('stacked-bars')}\`

Series: \`color\`, \`line\` (${PLOT_LINE_STYLES.join('/')}), \`marker\`
(${PLOT_MARKERS.join('/')}), \`hollow\`, \`labels\`, \`pattern\` (${PLOT_BAR_PATTERNS.join('/')}).
Plot: \`title\`, \`xLabel\`, \`yLabel\`, \`yMin\`/\`yMax\`, \`yScale\` (${PLOT_AXIS_SCALES.join('/')}),
\`yTicks\`, \`legend\` (${PLOT_LEGEND_POSITIONS.join('/')}). An unknown field is an error.
\`slide-agent plot . spec.json --size 780x470\` checks a description and prints
the markup with its drawing; \`slide-agent plot --help\` lists every field.
`;
}
