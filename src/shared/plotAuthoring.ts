import type { Deck, PlotSpec } from './deck.js';
import { plotAuthoringMarkup } from './htmlSlides.js';
import { PLOT_DEFAULT_SIZE, completePlotSpec, plotProblems } from './plot.js';

/** What `plot` answers, from `slide-agent` and from a mirror's `./deck` alike. */
export interface PlotCheck {
  /** False when the description is valid but will not draw as written. */
  ok: boolean;
  problems: string[];
  /** Whether a deck's theme supplied the colours the description left out. */
  themed: boolean;
  size: { w: number; h: number };
  /** The description with every default filled in. */
  spec: PlotSpec;
  /** The `data-element="plot"` box to paste into an authoring page. */
  markup: string;
}

/**
 * Parse a `--size` value.
 *
 * Args:
 *     text: `WIDTHxHEIGHT`, or nothing for the size a plot is inserted at.
 *
 * Returns:
 *     The size, or null when the text is not one.
 */
export function parsePlotSize(text: string | null | undefined): { w: number; h: number } | null {
  if (!text) return { ...PLOT_DEFAULT_SIZE };

  const match = /^(\d+)x(\d+)$/.exec(text);
  return match && Number(match[1]) > 0 && Number(match[2]) > 0
    ? { w: Number(match[1]), h: Number(match[2]) }
    : null;
}

/**
 * Check a plot description and draw it.
 *
 * Args:
 *     raw: The description as parsed JSON.
 *     size: The box to draw it in, in canvas pixels.
 *     deck: The deck whose theme fills in unset colours, when there is one.
 *
 * Returns:
 *     The completed description, its problems, and its authoring markup.
 *
 * Raises:
 *     ZodError: If the description is malformed or names an unknown field.
 */
export function checkPlot(raw: unknown, size: { w: number; h: number }, deck?: Deck): PlotCheck {
  const spec = completePlotSpec(raw, deck);
  const problems = plotProblems(spec);
  return {
    ok: problems.length === 0,
    problems,
    themed: Boolean(deck),
    size,
    spec,
    markup: plotAuthoringMarkup(spec, size),
  };
}

/** Write a schema error the way the plot commands report it: one field per line. */
export function plotIssueLines(issues: Array<{ path: Array<string | number>; message: string }>): string {
  return issues.map((issue) => `  ${issue.path.join('.') || '(root)'}: ${issue.message}`).join('\n');
}
