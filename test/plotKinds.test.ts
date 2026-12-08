import { describe, expect, it } from 'vitest';
import { PlotSpecSchema, parseDeck, emptyDeck } from '../src/shared/deck.js';
import {
  completePlotSpec, plotDataFromGrid, plotGrid, plotPointsEditing, plotPointsFromGrid, plotProblems,
  plotSeriesStyle,
} from '../src/shared/plot.js';
import { checkPlot, parsePlotSize } from '../src/shared/plotAuthoring.js';
import { fitScale, logTicks } from '../src/shared/plotScale.js';
import { formatPlotValue, plotSvg } from '../src/shared/plotSvg.js';

/** Every tag of one kind in a drawing, as attribute maps. */
function tags(svg: string, tag: string): Array<Record<string, string>> {
  return [...svg.matchAll(new RegExp(`<${tag}\\b([^>]*)>`, 'g'))].map((match) =>
    Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])));
}

function texts(svg: string): Array<{ text: string } & Record<string, string>> {
  return [...svg.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)].map((match) => ({
    ...Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])),
    text: match[2],
  }));
}

/** The corner points of a bar path, as `[x, y]` pairs. */
function corners(d: string): number[][] {
  return [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((pair) => [Number(pair[1]), Number(pair[2])]);
}

function extent(d: string): { x0: number; x1: number; y0: number; y1: number } {
  const points = corners(d);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

const INK = { title: '#e7e7e6', axis: '#989ca7', grid: '#22252f', halo: '#0a0b0f' };

describe('plot scales', () => {
  it('ticks a log axis at 1, 2 and 5 and rounds its free ends out to them', () => {
    expect(logTicks(10, 50)).toEqual([10, 20, 50]);
    const scale = fitScale({ values: [13.9, 46], min: null, max: null, log: true, target: 5, round: true });
    expect([scale.min, scale.max]).toEqual([10, 50]);
    expect(scale.at(10)).toBe(0);
    expect(scale.at(50)).toBeCloseTo(1);
    // Equal ratios are equal distances.
    expect(scale.at(20) - scale.at(10)).toBeCloseTo(scale.at(40) - scale.at(20));
  });

  it('keeps only the powers of ten on a long log axis', () => {
    expect(logTicks(1, 1e6, 6)).toEqual([1, 10, 100, 1000, 10000, 100000, 1000000]);
  });

  it('uses the ticks it is given and stretches to hold them', () => {
    const scale = fitScale({
      values: [13.9, 46], min: null, max: null, log: true, ticks: [10, 15, 20, 30, 50], target: 5, round: true,
    });
    expect(scale.ticks).toEqual([10, 15, 20, 30, 50]);
    expect([scale.min, scale.max]).toEqual([10, 50]);
  });

  it('cannot place zero or a negative on a log axis, and says so', () => {
    const scale = fitScale({ values: [0, -3, 4, 40], min: null, max: null, log: true, target: 5, round: true });
    expect(scale.holds(0)).toBe(false);
    expect(scale.holds(4)).toBe(true);
    expect(scale.min).toBeGreaterThan(0);
  });

  it('has a length even with no data at all', () => {
    for (const log of [false, true]) {
      for (const round of [false, true]) {
        const scale = fitScale({ values: [], min: null, max: null, log, target: 5, round });
        expect(scale.max).toBeGreaterThan(scale.min);
        expect(Number.isFinite(scale.at(scale.max))).toBe(true);
      }
    }
  });

  it('pads the free ends of an unrounded axis only when asked', () => {
    const tight = fitScale({ values: [4, 24], min: null, max: null, target: 5, round: false });
    const padded = fitScale({ values: [4, 24], min: null, max: 24, target: 5, round: false, pad: 0.05 });
    expect([tight.min, tight.max]).toEqual([4, 24]);
    expect([padded.min, padded.max]).toEqual([3, 24]);
  });
});

describe('stacked bars', () => {
  const stacked = (extra: Record<string, unknown> = {}) => completePlotSpec({
    kind: 'bar', stacked: true, orientation: 'horizontal', totals: true,
    valueFormat: { decimals: 1, suffix: ' ms' },
    xValues: ['b = 0', 'b = 1', 'Dense JiT-B/16'],
    series: [
      { name: 'attention', color: '#5b6cf5', values: [6, 12, 16] },
      { name: 'routing', color: '#2ca300', values: [2, 4, null] },
      { name: 'idle', color: '#f5a35c', pattern: 'hatch', values: [2, 4, 4] },
    ],
    colors: INK,
    ...extra,
  });

  it('lays each row out as one bar whose segments follow each other along x', () => {
    const svg = plotSvg(stacked(), 1100, 420, 'p');
    const bars = tags(svg, 'path').filter((path) => !path.d.includes('NaN') && path.fill !== 'none');
    // Three rows; the last has a missing segment, which leaves no bar at all.
    expect(bars).toHaveLength(8);
    const first = bars.slice(0, 3).map((bar) => extent(bar.d));
    // One row: the same band, top to bottom.
    expect(new Set(first.map((box) => `${box.y0}:${box.y1}`)).size).toBe(1);
    // Segments follow each other with the surface showing through between.
    expect(first[1].x0).toBeGreaterThan(first[0].x1);
    expect(first[1].x0 - first[0].x1).toBeLessThan(6);
    expect(first[2].x0).toBeGreaterThan(first[1].x1);
    // Rows are listed top to bottom in the order written.
    const rows = [0, 3, 6].map((index) => extent(bars[index].d).y0);
    expect(rows).toEqual([...rows].sort((a, b) => a - b));
    // A segment is as long as its value: 6 against 12 in the next row.
    expect(extent(bars[3].d).x1 - extent(bars[3].d).x0).toBeCloseTo(2 * (first[0].x1 - first[0].x0), 0);
  });

  it('writes each row total past the end of its bar, inside the box', () => {
    const svg = plotSvg(stacked(), 1100, 420, 'p');
    const totals = texts(svg).filter((text) => text.text.endsWith(' ms'));
    expect(totals.map((text) => text.text)).toEqual(['10.0 ms', '20.0 ms', '20.0 ms']);
    const bars = tags(svg, 'path').filter((path) => path.fill !== 'none');
    expect(Number(totals[0].x)).toBeGreaterThan(extent(bars[2].d).x1);
    // The muted ink is for the axes; a total is data and takes the text colour.
    expect(totals[0].fill).toBe(INK.title);
    for (const total of totals) expect(Number(total.x) + total.text.length * 12).toBeLessThan(1100);
  });

  it('fills a hatched series with a pattern, in the bars and in the legend', () => {
    const svg = plotSvg(stacked(), 1100, 420, 'p');
    expect(svg).toContain('<pattern id="plot-hatch-p-2"');
    expect(tags(svg, 'path').filter((path) => path.fill === 'url(#plot-hatch-p-2)')).toHaveLength(3);
    expect(tags(svg, 'rect').filter((rect) => rect.fill === 'url(#plot-hatch-p-2)' && rect.rx)).toHaveLength(1);
    // Two plots on one page must not share a pattern.
    expect(plotSvg(stacked(), 1100, 420, 'q')).toContain('plot-hatch-q-2');
  });

  it('lists the segments once, in a row above the plot', () => {
    const spec = stacked();
    expect(spec.legend).toBe('top');
    const svg = plotSvg(spec, 1100, 420, 'p');
    const names = texts(svg).filter((text) => ['attention', 'routing', 'idle'].includes(text.text));
    expect(names).toHaveLength(3);
    expect(new Set(names.map((name) => name.y)).size).toBe(1);
    const bars = tags(svg, 'path').filter((path) => path.fill !== 'none');
    expect(Number(names[0].y)).toBeLessThan(Math.min(...bars.map((bar) => extent(bar.d).y0)));
    // An explicit choice is still the author's.
    expect(stacked({ legend: 'none' }).legend).toBe('none');
  });

  it('wraps a legend row that is wider than the plot and makes room for it', () => {
    const one = plotSvg(stacked(), 1100, 420, 'p');
    const narrow = plotSvg(stacked(), 420, 420, 'p');
    const rowsOf = (svg: string) =>
      new Set(texts(svg).filter((text) => ['attention', 'routing', 'idle'].includes(text.text)).map((t) => t.y)).size;
    const topOf = (svg: string) =>
      Math.min(...tags(svg, 'path').filter((path) => path.fill !== 'none').map((bar) => extent(bar.d).y0));
    expect(rowsOf(one)).toBe(1);
    expect(rowsOf(narrow)).toBeGreaterThan(1);
    expect(topOf(narrow)).toBeGreaterThan(topOf(one));
  });

  it('stands the same stack upright, totals on top', () => {
    const svg = plotSvg(stacked({ orientation: 'vertical' }), 780, 470, 'p');
    const bars = tags(svg, 'path').filter((path) => path.fill !== 'none').map((bar) => extent(bar.d));
    // One column: the same band left to right, pieces piled upward.
    expect(bars[0].x0).toBe(bars[1].x0);
    expect(bars[1].y1).toBeLessThan(bars[0].y0);
    const total = texts(svg).find((text) => text.text === '10.0 ms')!;
    expect(Number(total.y)).toBeLessThan(bars[2].y0);
    expect(total['text-anchor']).toBe('middle');
  });

  it('piles negative values the other way from zero', () => {
    const svg = plotSvg(completePlotSpec({
      kind: 'bar', stacked: true, xValues: ['a'],
      series: [{ name: 'up', values: [4] }, { name: 'down', values: [-2] }],
    }), 780, 470);
    const [up, down] = tags(svg, 'path').filter((path) => path.fill !== 'none').map((bar) => extent(bar.d));
    expect(down.y0).toBeCloseTo(up.y1, 0);
    expect(down.y1).toBeGreaterThan(up.y1);
  });

  it('turns grouped bars sideways too', () => {
    const svg = plotSvg(completePlotSpec({
      kind: 'bar', orientation: 'horizontal', xValues: ['a', 'b'],
      series: [{ name: 'one', values: [1, 2] }, { name: 'two', values: [3, 4] }],
    }), 780, 470);
    const bars = tags(svg, 'path').filter((path) => path.fill !== 'none').map((bar) => extent(bar.d));
    expect(bars).toHaveLength(4);
    // All start at the same baseline and differ in length.
    expect(new Set(bars.map((bar) => bar.x0)).size).toBe(1);
    expect(bars[2].x1).toBeGreaterThan(bars[0].x1);
  });

  it('formats a value with decimals, prefix and suffix', () => {
    expect(formatPlotValue(17.84, { decimals: 1, prefix: '', suffix: ' GFLOPs' })).toBe('17.8 GFLOPs');
    expect(formatPlotValue(0.1 + 0.2, { decimals: null, prefix: '~', suffix: '' })).toBe('~0.3');
  });
});

describe('series with their own points', () => {
  const xy = (extra: Record<string, unknown> = {}) => completePlotSpec({
    yScale: 'log', yTicks: [10, 15, 20, 30, 50],
    series: [
      {
        name: 'ours', color: '#c9cad1', points: [[4, 46], [7, 29], [10, 21]],
        labels: ['b=0', null, 'b=0.5'], hollow: [false, false, true],
      },
      { name: 'pruned', color: '#5b6cf5', points: [[5, 50], [9, 35]] },
      { name: 'dense', color: '#2ca300', points: [[24, 12.4]], marker: 'diamond', line: 'none' },
    ],
    colors: INK,
    ...extra,
  });

  it('needs no xValues and places each series at its own x', () => {
    const spec = xy();
    expect(plotProblems(spec)).toEqual([]);
    const svg = plotSvg(spec, 900, 560);
    const lines = tags(svg, 'path').filter((path) => path.fill === 'none');
    expect(lines).toHaveLength(2);
    const [ours, pruned] = lines.map((line) => corners(line.d));
    expect(ours).toHaveLength(3);
    expect(pruned).toHaveLength(2);
    // x = 5 lies between x = 4 and x = 7, though it is in another series.
    expect(pruned[0][0]).toBeGreaterThan(ours[0][0]);
    expect(pruned[0][0]).toBeLessThan(ours[1][0]);
    // Equal y in different series is the same height: one value axis.
    const valueTicks = texts(svg).filter((text) => text['text-anchor'] === 'end').map((text) => text.text);
    expect(valueTicks).toEqual(['10', '15', '20', '30', '50']);
  });

  it('keeps the outermost points off the edges of the plot area', () => {
    const svg = plotSvg(xy(), 900, 560);
    const grid = tags(svg, 'line').filter((line) => line.y1 === line.y2)[0];
    const xs = tags(svg, 'circle').map((circle) => Number(circle.cx));
    expect(Math.min(...xs)).toBeGreaterThan(Number(grid.x1) + 5);
    const diamond = tags(svg, 'path').find((path) => path.fill === '#2ca300')!;
    expect(extent(diamond.d).x1).toBeLessThan(Number(grid.x2));
  });

  it('draws points in the order written, not sorted by x', () => {
    const svg = plotSvg(completePlotSpec({ series: [{ name: 'loop', points: [[3, 1], [1, 2], [2, 3]] }] }), 780, 470);
    const xs = corners(tags(svg, 'path').find((path) => path.fill === 'none')!.d).map((p) => p[0]);
    expect(xs[0]).toBeGreaterThan(xs[2]);
    expect(xs[2]).toBeGreaterThan(xs[1]);
  });

  it('marks a pending point hollow: outlined in its colour, filled with the surface', () => {
    const circles = tags(plotSvg(xy(), 900, 560), 'circle').filter((circle) =>
      circle.fill === '#c9cad1' || circle.stroke === '#c9cad1');
    expect(circles.map((circle) => circle.fill)).toEqual(['#c9cad1', '#c9cad1', INK.halo]);
    expect(circles[2].stroke).toBe('#c9cad1');
    // `true` is every point of the series.
    const all = tags(plotSvg(completePlotSpec({
      series: [{ name: 'a', color: '#ff0000', points: [[1, 1], [2, 2]], hollow: true }], colors: INK,
    }), 780, 470), 'circle').filter((circle) => circle.stroke === '#ff0000' && circle.cx !== undefined);
    expect(all.length).toBeGreaterThanOrEqual(2);
  });

  it('draws a single reference point as its marker, with no line, and keys it by that marker', () => {
    const svg = plotSvg(xy(), 900, 560);
    const diamonds = tags(svg, 'path').filter((path) => path.fill === '#2ca300');
    // One on the plot, one in the legend.
    expect(diamonds).toHaveLength(2);
    expect(corners(diamonds[0].d)).toHaveLength(4);
    expect(tags(svg, 'line').filter((line) => line.stroke === '#2ca300')).toHaveLength(0);
  });

  it('labels points in the muted ink, beside the point, skipping the nulls', () => {
    const svg = plotSvg(xy(), 900, 560);
    const labels = texts(svg).filter((text) => text.text.startsWith('b='));
    expect(labels.map((label) => label.text)).toEqual(['b=0', 'b=0.5']);
    expect(labels[0].fill).toBe(INK.axis);
    const first = tags(svg, 'circle')[0];
    expect(Number(labels[0].x)).toBe(Number(first.cx));
    expect(Number(labels[0].y)).toBeLessThan(Number(first.cy));
    const right = texts(plotSvg(xy({
      series: [{ name: 'a', points: [[1, 2], [3, 4]], labels: ['one', 'two'], labelPosition: 'right' }],
      yScale: 'linear', yTicks: null,
    }), 900, 560)).find((text) => text.text === 'one')!;
    expect(right['text-anchor']).toBe('start');
  });

  it('moves a label to the other side of its point rather than out of the plot area', () => {
    const svg = plotSvg(completePlotSpec({
      xMin: 1, xMax: 5,
      series: [{
        name: 'a', points: [[1, 2], [3, 3], [5, 4]], labels: ['first', 'middle', 'last'], labelPosition: 'right',
      }],
      colors: INK,
    }), 780, 470);
    const anchors = Object.fromEntries(
      texts(svg).filter((text) => ['first', 'middle', 'last'].includes(text.text)).map((t) => [t.text, t]),
    );
    expect(anchors.first['text-anchor']).toBe('start');
    expect(anchors.middle['text-anchor']).toBe('start');
    // No room right of the last point: its label goes left of it.
    expect(anchors.last['text-anchor']).toBe('end');
    const grid = tags(svg, 'line').filter((line) => line.y1 === line.y2)[0];
    expect(Number(anchors.last.x)).toBeLessThan(Number(grid.x2));
    // And a label under a point on the floor would sit on the tick labels.
    const floorSvg = plotSvg(completePlotSpec({
      yMin: 0, yMax: 4, xValues: [1, 2, 3],
      series: [{ name: 'a', values: [4, 0, 2], labels: ['hi', 'lo', 'mid'], labelPosition: 'bottom' }],
    }), 780, 470);
    const lowestRule = Math.max(...tags(floorSvg, 'line').filter((line) => line.y1 === line.y2).map((l) => Number(l.y1)));
    expect(Number(texts(floorSvg).find((text) => text.text === 'lo')!.y)).toBeLessThan(lowestRule);
  });

  it('rings label text with the surface colour so it stays legible over a line', () => {
    const label = (colors: Record<string, string | null>) => texts(plotSvg(completePlotSpec({
      series: [{ name: 'a', points: [[1, 2], [3, 3]], labels: ['one', null] }], colors,
    }), 780, 470)).find((text) => text.text === 'one')!;
    expect(label(INK)).toMatchObject({ stroke: INK.halo, 'paint-order': 'stroke' });
    // With no surface colour known there is nothing to ring it with.
    expect(label({ title: null, axis: null, grid: null, halo: null }).stroke).toBeUndefined();
  });

  it('strokes a dashed or dotted series accordingly, in the plot and in its key', () => {
    const svg = plotSvg(completePlotSpec({
      xValues: [1, 2, 3],
      series: [
        { name: 'data', color: '#111111', values: [1, 2, 3] },
        { name: 'y = x', color: '#222222', line: 'dashed', marker: 'none', values: [1, 2, 3] },
        { name: 'bound', color: '#333333', line: 'dotted', values: [3, 3, 3] },
      ],
    }), 780, 470);
    const stroke = (color: string) => tags(svg, 'path').find((path) => path.stroke === color)!;
    expect(stroke('#111111')['stroke-dasharray']).toBeUndefined();
    expect(stroke('#222222')['stroke-dasharray']).toMatch(/^[\d.]+ [\d.]+$/);
    expect(stroke('#333333')['stroke-linecap']).toBe('round');
    expect(tags(svg, 'line').find((line) => line.stroke === '#222222')!['stroke-dasharray']).toBeDefined();
    // `marker: none` leaves the dashed series without dots.
    expect(tags(svg, 'circle').filter((circle) => circle.fill === '#222222')).toHaveLength(0);
  });

  it('bridges a missing sample by default and breaks the line when asked', () => {
    const lines = (gaps: boolean) => tags(plotSvg(completePlotSpec({
      xValues: [1, 2, 3, 4, 5],
      series: [{ name: 'a', color: '#123456', gaps, values: [1, 2, null, 4, 5] }],
    }), 780, 470), 'path').filter((path) => path.stroke === '#123456');
    expect(lines(false)).toHaveLength(1);
    expect(corners(lines(false)[0].d)).toHaveLength(4);
    expect(lines(true)).toHaveLength(2);
  });

  it('never treats a missing sample as zero', () => {
    const svg = plotSvg(completePlotSpec({
      kind: 'bar', xValues: ['a', 'b'], series: [{ name: 's', values: [null, 5] }],
    }), 780, 470);
    expect(tags(svg, 'path').filter((path) => path.fill !== 'none')).toHaveLength(1);
  });

  it('leaves out what a log axis cannot place instead of drawing it at the floor', () => {
    const spec = completePlotSpec({
      yScale: 'log', xValues: [1, 2, 3], series: [{ name: 'a', color: '#123456', values: [0, 10, 100] }],
    });
    expect(plotProblems(spec).join(' ')).toMatch(/log/);
    const svg = plotSvg(spec, 780, 470);
    expect(svg).not.toMatch(/NaN|Infinity/);
    expect(tags(svg, 'circle').filter((circle) => circle.fill === '#123456')).toHaveLength(2);
  });
});

describe('a plot description is checked, not guessed at', () => {
  it('rejects a field it does not know, at every depth', () => {
    const issue = (input: unknown): string => {
      try {
        completePlotSpec(input);
        return '';
      } catch (error) {
        return JSON.stringify((error as { issues: unknown }).issues);
      }
    };
    expect(issue({ yscale: 'log', series: [] })).toContain('yscale');
    expect(issue({ series: [{ name: 'a', value: [1] }] })).toContain('value');
    expect(issue({ colors: { text: '#fff' } })).toContain('text');
    expect(issue({ valueFormat: { unit: 'ms' } })).toContain('unit');
    expect(issue({ series: [{ points: [[1, 2, 3]] }] })).not.toBe('');
    expect(issue({ series: [{ marker: 'star' }] })).toContain('marker');
  });

  it('still opens a deck written by a newer build, dropping what it does not know', () => {
    const deck = parseDeck({
      ...emptyDeck('t'),
      slides: [{
        id: 's', elements: [{
          id: 'p', type: 'plot', x: 0, y: 0, w: 100, h: 100, futureField: true,
          series: [{ name: 'a', values: [1], futureStyle: 'x' }],
        }],
      }],
    });
    const plot = deck.slides[0].elements[0];
    expect(plot.type === 'plot' && plot.series[0].line).toBe('solid');
  });

  it('reads a plot saved before these fields existed as the plot it was', () => {
    const old = PlotSpecSchema.parse({
      kind: 'bar', xValues: ['a'], series: [{ name: 's', color: '#fff', values: [1] }], legend: 'top-left',
    });
    expect(old).toMatchObject({ stacked: false, orientation: 'vertical', totals: false, yScale: 'linear', yTicks: null });
    expect(old.series[0]).toMatchObject({ points: null, marker: 'circle', hollow: false, line: 'solid', pattern: 'solid' });
  });

  it('names what is valid but will not draw as written', () => {
    const problems = (input: unknown) => plotProblems(completePlotSpec(input)).join('\n');
    expect(problems({ series: [] })).toMatch(/no series/);
    expect(problems({ series: [{ name: 'a', values: [1, 2] }] })).toMatch(/no xValues/);
    expect(problems({ kind: 'bar', xValues: ['a'], series: [{ points: [[1, 2]] }] })).toMatch(/points belong to line plots/);
    expect(problems({ xValues: ['a', 'b'], series: [{ values: [1, 2] }, { points: [[1, 2]] }] })).toMatch(/numeric x axis/);
    expect(problems({ xValues: [1], stacked: true, series: [{ values: [1] }] })).toMatch(/bar plots only/);
    expect(problems({ series: [{ points: [[1, 2]], labels: ['a', 'b'] }] })).toMatch(/2 labels for 1 points/);
    expect(problems({ series: [{ points: [[1, 2], [2, 3]] }] })).toBe('');
  });

  it('answers a check with the completed spec, its problems and its markup', () => {
    const checked = checkPlot({ series: [{ name: 'a', points: [[1, 2], [2, 3]] }] }, { w: 600, h: 400 });
    expect(checked).toMatchObject({ ok: true, problems: [], themed: false, size: { w: 600, h: 400 } });
    expect(checked.markup).toMatch(/^<div data-element="plot" data-plot='/);
    expect(checked.markup).toContain('width:600px; height:400px;');
    expect(parsePlotSize('1680x780')).toEqual({ w: 1680, h: 780 });
    expect(parsePlotSize(undefined)).toEqual({ w: 780, h: 470 });
    expect(parsePlotSize('wide')).toBeNull();
  });

  it('gives two pasted plots different ids for their patterns', () => {
    const one = checkPlot({ kind: 'bar', xValues: ['a'], series: [{ name: 'x', pattern: 'hatch', values: [1] }] }, { w: 400, h: 300 });
    const two = checkPlot({ kind: 'bar', xValues: ['a'], series: [{ name: 'y', pattern: 'hatch', values: [2] }] }, { w: 400, h: 300 });
    const id = (markup: string) => /pattern id="([^"]+)"/.exec(markup)![1];
    expect(id(one.markup)).not.toBe(id(two.markup));
  });
});

describe('the data grid keeps what it does not show', () => {
  it('hands a series its style back after its numbers were edited', () => {
    const spec = completePlotSpec({
      xValues: [1, 2],
      series: [{ name: 'ref', color: '#abcdef', line: 'dashed', marker: 'diamond', labels: ['a', 'b'], values: [1, 2] }],
    });
    const grid = plotGrid(spec);
    grid.rows[0][1] = '9';
    const data = plotDataFromGrid(grid, spec.series.map(plotSeriesStyle));
    expect(data.series[0]).toMatchObject({
      name: 'ref', color: '#abcdef', line: 'dashed', marker: 'diamond', labels: ['a', 'b'], values: [9, 2],
    });
  });

  it('lays series with their own points out three columns each, and reads them back unchanged', () => {
    const spec = completePlotSpec({
      series: [
        { name: 'ours', points: [[4, 46], [7, 29], [3, 21]], labels: ['a', null, 'c'], hollow: [false, true, false] },
        { name: 'dense', points: [[24, 12.4]], marker: 'diamond', line: 'none', hollow: true },
      ],
    });
    const { grid, styles } = plotPointsEditing(spec);
    expect(grid.names).toEqual(['ours', 'dense']);
    // In the order written, not sorted: the third point is left of the first.
    expect(grid.rows).toEqual([
      ['4', '46', 'a', '24', '12.4', ''],
      ['7', '29', '', '', '', ''],
      ['3', '21', 'c', '', '', ''],
    ]);
    expect(plotPointsFromGrid(grid, styles)).toEqual({ xValues: [], series: spec.series });
  });

  it('drops a row without both numbers, together with its label and its hollow flag', () => {
    const spec = completePlotSpec({
      series: [{ name: 'a', points: [[1, 1], [2, 2], [3, 3]], labels: ['one', 'two', 'three'], hollow: [true, false, true] }],
    });
    const { grid, styles } = plotPointsEditing(spec);
    grid.rows[1][1] = '';
    expect(plotPointsFromGrid(grid, styles).series[0]).toMatchObject({
      points: [[1, 1], [3, 3]], labels: ['one', 'three'], hollow: [true, true],
    });
  });

  it('lists a series drawn against the shared x as the points it amounts to', () => {
    const spec = completePlotSpec({
      xValues: [3, 1, 2],
      series: [
        { name: 'shared', values: [30, 10, null], labels: ['c', 'a', 'b'], hollow: [true, false, false] },
        { name: 'own', points: [[5, 5]] },
      ],
    });
    const { grid, styles } = plotPointsEditing(spec);
    // Left to right, as it was drawn, with what belongs to each point.
    expect(grid.rows.map((row) => row.slice(0, 3))).toEqual([['1', '10', 'a'], ['3', '30', 'c']]);
    expect(plotPointsFromGrid(grid, styles).series[0]).toMatchObject({
      points: [[1, 10], [3, 30]], values: [], labels: ['a', 'c'], hollow: [false, true],
    });
  });
});
