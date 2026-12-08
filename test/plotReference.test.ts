import { describe, expect, it } from 'vitest';
import { PlotSeriesSchema, PlotSpecSchema } from '../src/shared/deck.js';
import { completePlotSpec, plotProblems } from '../src/shared/plot.js';
import {
  PLOT_EXAMPLES, PLOT_FIELDS, PLOT_SERIES_FIELDS, plotBriefSection, plotReference,
} from '../src/shared/plotReference.js';
import { plotSvg } from '../src/shared/plotSvg.js';

/**
 * The plot documentation is generated, and these tests are what keep it
 * honest: a schema field nobody described, or an example the build cannot
 * draw, fails here rather than in front of an agent.
 */
describe('the plot reference', () => {
  it('describes every field of the schema, and no field the schema lacks', () => {
    expect(PLOT_FIELDS.map((field) => field.name).sort()).toEqual(Object.keys(PlotSpecSchema.shape).sort());
    expect(PLOT_SERIES_FIELDS.map((field) => field.name).sort())
      .toEqual(Object.keys(PlotSeriesSchema.shape).sort());
  });

  it('names every value an enumerated field accepts', () => {
    const enumerated = (shape: Record<string, unknown>, fields: typeof PLOT_FIELDS) => {
      for (const [name, schema] of Object.entries(shape)) {
        const inner = (schema as { _def: { innerType?: { options?: string[] } } })._def.innerType;

        // A union also has `options`; only an enum's are strings.
        if (!Array.isArray(inner?.options) || typeof inner.options[0] !== 'string') continue;

        const accepts = fields.find((field) => field.name === name)!.accepts;
        for (const option of inner.options) expect(accepts, `${name}: ${option}`).toContain(`"${option}"`);
      }
    };
    enumerated(PlotSpecSchema.shape, PLOT_FIELDS);
    enumerated(PlotSeriesSchema.shape, PLOT_SERIES_FIELDS);
  });

  it.each(PLOT_EXAMPLES)('draws its "$id" example without problems', (example) => {
    const spec = completePlotSpec(example.spec);
    expect(plotProblems(spec)).toEqual([]);
    expect(plotSvg(spec, example.size.w, example.size.h)).not.toMatch(/NaN|Infinity|undefined/);
  });

  it('prints each field with the default the schema gives it', () => {
    const text = plotReference();
    expect(text).toContain('legend  ("top-right" | "top-left" | "bottom-right" | "bottom-left" | "top" | "bottom" | "none"; default "top-right")');
    expect(text).toContain('lineWidth  (0.5 to 24; default 3)');
    expect(text).toContain('marker  ("circle" | "diamond" | "square" | "triangle" | "none"; default "circle")');
    expect(plotReference('./deck')).toContain('./deck plot [deck] spec.json');
  });

  it('gives the brief one example per shape of plot and a pointer to the rest', () => {
    const brief = plotBriefSection();
    expect(brief.startsWith('## Plots')).toBe(true);
    expect(brief).toContain('data-element="plot"');
    for (const id of ['line', 'xy', 'stacked-bars']) {
      expect(brief).toContain(JSON.stringify(PLOT_EXAMPLES.find((example) => example.id === id)!.spec));
    }
    expect(brief).toContain('slide-agent plot --help');
    expect(brief.split('\n').length).toBeLessThan(30);
  });
});
