import { z } from 'zod';
import {
  PLOT_LEGEND_POSITIONS, PlotSeriesSchema, PlotSpecSchema, type Deck, type PlotSeries, type PlotSpec,
} from './deck.js';
import { effectiveThemeStyle, hexToRgb } from './themes.js';

/**
 * Everything about a plot that is not drawing it: the colours a new plot is
 * born with, and the conversion between a plot's data and the grid of cells
 * people type and paste it as.
 */

/** The order series take their colours in until someone picks their own. */
export const PLOT_SERIES_COLORS = [
  '#c9cad1', '#5b6cf5', '#2ca300', '#f5a35c', '#e57fb8', '#4fc3d9', '#d9c04f', '#b08cf5',
] as const;

/** What each legend position is called in the editor. */
export const PLOT_LEGEND_LABELS: Record<(typeof PLOT_LEGEND_POSITIONS)[number], string> = {
  'top-right': 'Top right',
  'top-left': 'Top left',
  'bottom-right': 'Bottom right',
  'bottom-left': 'Bottom left',
  top: 'Row above',
  bottom: 'Row below',
  none: 'Hidden',
};

/** The size a plot is inserted at, in canvas pixels. */
export const PLOT_DEFAULT_SIZE = { w: 780, h: 470 } as const;

/** Return the colour the nth series of a plot starts with. */
export function plotSeriesColor(index: number): string {
  return PLOT_SERIES_COLORS[index % PLOT_SERIES_COLORS.length];
}

function mix(from: string, to: string, amount: number): string | null {
  const a = hexToRgb(from);
  const b = hexToRgb(to);

  if (!a || !b) return null;

  const channel = (i: number): string =>
    Math.round(a[i] + (b[i] - a[i]) * amount).toString(16).padStart(2, '0');
  return `#${channel(0)}${channel(1)}${channel(2)}`;
}

/**
 * Resolve the non-series ink of a plot from the deck's theme.
 *
 * Args:
 *     deck: The deck the plot will live in.
 *
 * Returns:
 *     Title in the theme's text colour, tick and axis labels in its muted
 *     colour, hairlines a step off the background, and a marker halo in the
 *     background itself so points punch through the lines they sit on.
 */
export function plotThemeColors(deck: Deck): PlotSpec['colors'] {
  const { colors } = effectiveThemeStyle(deck);
  return {
    title: colors.text,
    axis: colors.muted,
    grid: mix(colors.background, colors.muted, 0.17),
    halo: colors.background,
  };
}

/**
 * The plot schema as authors meet it: a key the schema does not know is an
 * error, at any depth, so a misspelt option is reported instead of silently
 * dropped. Decks on disk are read with the lenient `PlotSpecSchema`, which
 * lets an older build open a newer deck.
 */
const AuthoredPlotSpecSchema = PlotSpecSchema.extend({
  series: z.array(PlotSeriesSchema.strict()).max(24).default([]),
  valueFormat: PlotSpecSchema.shape.valueFormat.removeDefault().strict().default({}),
  colors: PlotSpecSchema.shape.colors.removeDefault().strict().default({}),
}).strict();

/**
 * Parse a plot description, filling whatever it leaves out.
 *
 * Args:
 *     input: A plot spec as parsed JSON.
 *     deck: When given, colours the spec does not set come from its theme
 *         and series without a colour take the default cycle.
 *
 * Returns:
 *     A complete spec.
 *
 * Raises:
 *     ZodError: If a field has the wrong type or is not a field at all.
 */
export function completePlotSpec(input: unknown, deck?: Deck): PlotSpec {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const rawSeries = Array.isArray(raw.series) ? raw.series : [];
  const spec: PlotSpec = AuthoredPlotSpecSchema.parse(raw);
  spec.series.forEach((series, index) => {
    const given = rawSeries[index] as { color?: unknown } | undefined;

    if (typeof given?.color !== 'string') series.color = plotSeriesColor(index);
  });

  // A corner legend would sit on the bars of a stack; the row is the one
  // place a list of segments always fits.
  if (!('legend' in raw) && spec.kind === 'bar' && spec.stacked) spec.legend = 'top';

  if (deck) {
    const theme = plotThemeColors(deck);
    const given = (raw.colors && typeof raw.colors === 'object' ? raw.colors : {}) as
      Record<string, unknown>;
    for (const key of ['title', 'axis', 'grid', 'halo'] as const) {
      if (!(key in given)) spec.colors[key] = theme[key];
    }
  }

  return spec;
}

/** Return whether a series draws from its own `[x, y]` pairs. */
export function seriesHasPoints(series: Pick<PlotSeries, 'points'>): boolean {
  return series.points !== null;
}

/** Return whether any series of a plot carries its own x values. */
export function plotHasOwnPoints(spec: Pick<PlotSpec, 'series'>): boolean {
  return spec.series.some(seriesHasPoints);
}

/**
 * List what is valid in a plot description but will not draw as written.
 *
 * The schema rejects what is malformed; this names what is well-formed and
 * still wrong, so every surface that accepts a plot can say the same thing.
 *
 * Args:
 *     spec: A complete plot spec.
 *
 * Returns:
 *     One sentence per problem; empty when the plot draws as described.
 */
export function plotProblems(spec: PlotSpec): string[] {
  const problems: string[] = [];
  const rows = spec.xValues.length;
  const numericX = rows > 0 && spec.xValues.every((x) => typeof x === 'number');
  const own = plotHasOwnPoints(spec);
  const shared = spec.series.filter((series) => !seriesHasPoints(series));

  if (spec.series.length === 0) problems.push('no series: nothing will be drawn');

  if (rows === 0 && shared.length > 0) {
    problems.push('no xValues: series without points have nothing to be drawn against');
  }

  const longest = Math.max(0, ...shared.map((series) => series.values.length));

  if (rows > 0 && longest > rows) {
    problems.push(`a series has ${longest} values but there are ${rows} xValues; the extra values are not drawn`);
  }

  if (spec.kind === 'bar' && own) {
    problems.push('points belong to line plots: a bar plot draws only values against xValues');
  }

  if (spec.kind === 'line' && own && shared.length > 0 && rows > 0 && !numericX) {
    problems.push('series with points need a numeric x axis, so series drawn against text xValues are left out');
  }

  if (spec.kind === 'line' && (spec.stacked || spec.orientation === 'horizontal' || spec.totals)) {
    problems.push('stacked, orientation and totals apply to bar plots only');
  }

  if (spec.kind === 'bar' && spec.stacked && spec.yScale === 'log') {
    problems.push('a stack has no meaning on a log axis; it is drawn linear');
  }

  if (spec.xScale === 'log' && (spec.kind === 'bar' || !(own || numericX))) {
    problems.push('xScale "log" needs a numeric x axis; it is ignored for categories');
  }

  const ys = spec.series.flatMap((series) =>
    (series.points ? series.points.map((point) => point[1]) : series.values.slice(0, rows)));
  const xs = [
    ...spec.series.flatMap((series) => (series.points ?? []).map((point) => point[0])),
    ...(numericX && shared.length > 0 ? spec.xValues as number[] : []),
  ];

  if (spec.yScale === 'log' && ys.some((y) => typeof y === 'number' && y <= 0)) {
    problems.push('yScale "log" cannot place zero or negative values; they are left out');
  }

  if (spec.kind === 'line' && spec.xScale === 'log' && xs.some((x) => x <= 0)) {
    problems.push('xScale "log" cannot place zero or negative x values; they are left out');
  }

  spec.series.forEach((series, index) => {
    const size = series.points ? series.points.length : Math.min(rows, series.values.length);
    const name = series.name || `series ${index + 1}`;

    if (series.labels.length > size) {
      problems.push(`${name} has ${series.labels.length} labels for ${size} points; the extra labels are not drawn`);
    }
  });
  return problems;
}

/** Return the plot a fresh dialog opens on: a little data to type over. */
export function defaultPlotSpec(deck: Deck, kind: PlotSpec['kind'] = 'line'): PlotSpec {
  return completePlotSpec({
    kind,
    xValues: kind === 'bar' ? ['A', 'B', 'C', 'D'] : [1, 2, 3, 4, 5],
    series: [
      { name: 'Series 1', values: kind === 'bar' ? [4, 6.5, 5, 8] : [8, 6, 5, 4.4, 4.1] },
      { name: 'Series 2', values: kind === 'bar' ? [3, 5, 6, 6.5] : [7, 4.6, 3.6, 3.1, 2.9] },
    ],
  }, deck);
}

/** A plot's data as text cells: a header row, then one row per x value. */
export interface PlotGrid {
  /** Series names, one per data column. */
  names: string[];
  /** `rows[r][0]` is the x cell; `rows[r][c + 1]` belongs to series `c`. */
  rows: string[][];
}

function cellText(value: number | string | null | undefined): string {
  return value === null || value === undefined ? '' : String(value);
}

/** Parse a typed number; blank or unreadable cells are missing samples. */
export function parsePlotNumber(cell: string): number | null {
  const text = cell.trim().replace(/−/g, '-');

  if (text === '') return null;

  // A lone decimal comma is how half the world's spreadsheets write 3.5.
  const value = Number(/^-?\d+,\d+$/.test(text) ? text.replace(',', '.') : text);
  return Number.isFinite(value) ? value : null;
}

/** Lay a plot's data out as the grid the dialog edits. */
export function plotGrid(spec: Pick<PlotSpec, 'xValues' | 'series'>): PlotGrid {
  return {
    names: spec.series.map((series) => series.name),
    rows: spec.xValues.map((x, row) => [
      cellText(x),
      ...spec.series.map((series) => cellText(series.values[row])),
    ]),
  };
}

/** Everything about a series that the data grid does not hold. */
export type PlotSeriesStyle = Partial<Omit<PlotSeries, 'name' | 'values' | 'points'>>;

/** Return what `plotDataFromGrid` needs to give a series back its looks. */
export function plotSeriesStyle(series: PlotSeries): PlotSeriesStyle {
  const { name: _name, values: _values, points: _points, ...style } = structuredClone(series);
  return style;
}

/**
 * Read a grid of cells back into plot data.
 *
 * Rows with nothing in them are dropped. The x column stays numeric only when
 * every x cell is a number; one label makes the whole axis categorical.
 *
 * Args:
 *     grid: The cells as edited.
 *     styles: How each series is drawn, by column; a series without one is
 *         a plain line or bar in the next colour of the default cycle.
 *
 * Returns:
 *     The `xValues` and `series` of a plot spec.
 */
export function plotDataFromGrid(
  grid: PlotGrid,
  styles: Array<PlotSeriesStyle | undefined> = [],
): Pick<PlotSpec, 'xValues' | 'series'> {
  const rows = grid.rows.filter((row) => row.some((cell) => cell.trim() !== ''));
  const numbers = rows.map((row) => parsePlotNumber(row[0] ?? ''));
  const numeric = rows.length > 0 && numbers.every((value) => value !== null);
  return {
    xValues: rows.map((row, index) => (numeric ? numbers[index] as number : (row[0] ?? '').trim())),
    series: grid.names.map((name, column) => PlotSeriesSchema.parse({
      ...styles[column],
      name,
      color: styles[column]?.color ?? plotSeriesColor(column),
      values: rows.map((row) => parsePlotNumber(row[column + 1] ?? '')),
    })),
  };
}

/** The cells a series takes in a points grid: its x, its y, and a label. */
export const POINT_COLUMNS = ['x', 'y', 'label'] as const;

/**
 * Lay out a plot whose series have their own points as a grid.
 *
 * There is no shared x column to put first, so each series gets three
 * columns of its own (`POINT_COLUMNS`) and as many rows as it has points:
 * `rows[r][c * 3 + k]` is cell `k` of series `c`. A series still drawn
 * against the shared `xValues` is listed as the points it amounts to, since
 * the grid can hold only one kind of series.
 *
 * Args:
 *     spec: The plot to lay out.
 *
 * Returns:
 *     The grid, and each series' style with whatever it holds per point
 *     (`hollow` written point by point) lined up with the grid's rows. Labels
 *     live in the grid, not in the style.
 */
export function plotPointsEditing(
  spec: Pick<PlotSpec, 'xValues' | 'series'>,
): { grid: PlotGrid; styles: PlotSeriesStyle[] } {
  const numericX = spec.xValues.every((x) => typeof x === 'number');
  const samples = spec.series.map((series) => {
    if (series.points) return series.points.map(([x, y], index) => ({ x, y, index }));

    // Drawn left to right, so listed left to right; text categories have no
    // place on a number axis and were not drawn in the first place.
    return numericX
      ? spec.xValues
        .map((x, index) => ({ x: x as number, y: series.values[index], index }))
        .filter((sample): sample is { x: number; y: number; index: number } => typeof sample.y === 'number')
        .sort((a, b) => a.x - b.x)
      : [];
  });
  const length = Math.max(0, ...samples.map((list) => list.length));
  return {
    grid: {
      names: spec.series.map((series) => series.name),
      rows: Array.from({ length }, (_, row) => samples.flatMap((list, column) => {
        const sample = list[row];
        return sample
          ? [cellText(sample.x), cellText(sample.y), spec.series[column].labels[sample.index] ?? '']
          : ['', '', ''];
      })),
    },
    styles: spec.series.map((series, column) => {
      const { labels: _labels, ...style } = plotSeriesStyle(series);
      const { hollow } = series;
      return Array.isArray(hollow)
        ? { ...style, hollow: samples[column].map((sample) => hollow[sample.index] === true) }
        : style;
    }),
  };
}

/**
 * Read a points grid back into plot data.
 *
 * A row counts for a series when both its x and its y are numbers; anything
 * else in those cells leaves that row out of that series.
 *
 * Args:
 *     grid: The cells as edited, three per series (`POINT_COLUMNS`).
 *     styles: How each series is drawn, by position; a `hollow` array is
 *         indexed by grid row, as `plotPointsEditing` returns it.
 *
 * Returns:
 *     `series` that each carry `points`, and an empty `xValues`, which such a
 *     plot does not use.
 */
export function plotPointsFromGrid(
  grid: PlotGrid,
  styles: Array<PlotSeriesStyle | undefined> = [],
): Pick<PlotSpec, 'xValues' | 'series'> {
  const span = POINT_COLUMNS.length;
  return {
    xValues: [],
    series: grid.names.map((name, column) => {
      const kept = grid.rows.flatMap((row, index) => {
        const x = parsePlotNumber(row[column * span] ?? '');
        const y = parsePlotNumber(row[column * span + 1] ?? '');
        return x === null || y === null
          ? []
          : [{ point: [x, y] as [number, number], label: (row[column * span + 2] ?? '').trim(), index }];
      });
      const hollow = styles[column]?.hollow;
      return PlotSeriesSchema.parse({
        ...styles[column],
        name,
        color: styles[column]?.color ?? plotSeriesColor(column),
        values: [],
        points: kept.map((row) => row.point),
        labels: kept.some((row) => row.label) ? kept.map((row) => row.label || null) : [],
        hollow: Array.isArray(hollow) ? kept.map((row) => hollow[row.index] === true) : hollow ?? false,
      });
    }),
  };
}

/**
 * Interpret pasted or imported rows as a whole plot grid.
 *
 * Args:
 *     cells: Rows of cell text, as a spreadsheet or CSV file gives them.
 *
 * Returns:
 *     The grid, with the first row taken as series names when any of its data
 *     cells is not a number; `null` when there is no data column.
 */
export function plotGridFromCells(cells: string[][]): PlotGrid | null {
  const rows = cells.filter((row) => row.some((cell) => cell.trim() !== ''));
  const columns = Math.max(0, ...rows.map((row) => row.length));

  if (rows.length === 0 || columns < 2) return null;

  const padded = rows.map((row) =>
    Array.from({ length: columns }, (_, i) => (row[i] ?? '').trim()));
  const header = padded[0].slice(1).some((cell) => cell !== '' && parsePlotNumber(cell) === null);
  return {
    names: header
      ? padded[0].slice(1)
      : Array.from({ length: columns - 1 }, (_, i) => `Series ${i + 1}`),
    rows: header ? padded.slice(1) : padded,
  };
}

/** Guess the separator of pasted text: tabs from spreadsheets, else commas. */
export function plotDelimiter(text: string): string {
  if (text.includes('\t')) return '\t';

  return text.includes(';') && !text.includes(',') ? ';' : ',';
}

const PLOT_SPEC_KEYS = Object.keys(PlotSpecSchema.shape) as Array<keyof PlotSpec>;

/** Return just the plot description carried by a plot element. */
export function plotSpecOf(element: PlotSpec): PlotSpec {
  const spec: Partial<Record<keyof PlotSpec, unknown>> = {};
  for (const key of PLOT_SPEC_KEYS) spec[key] = element[key];

  return structuredClone(spec) as PlotSpec;
}
