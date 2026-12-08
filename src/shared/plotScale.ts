/**
 * The arithmetic of a plot axis: which round numbers to tick, and where a
 * value falls between the ends of its axis. Nothing here knows about pixels
 * or SVG; `plotSvg.ts` turns the fractions these scales return into
 * positions.
 */

/**
 * Return the smallest step of the form 1, 2 or 5 × 10ⁿ that covers a span.
 *
 * Args:
 *     span: The length of the range to divide.
 *     target: The most intervals the range may be cut into.
 *
 * Returns:
 *     The step, or 1 when the span is not positive.
 */
export function niceStep(span: number, target = 5): number {
  if (!(span > 0) || !Number.isFinite(span)) return 1;

  const raw = span / Math.max(1, target);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / magnitude;
  // The tolerance keeps 0.5000000001 from being pushed up a whole step.
  const nice = fraction <= 1 + 1e-9 ? 1 : fraction <= 2 + 1e-9 ? 2 : fraction <= 5 + 1e-9 ? 5 : 10;
  return nice * magnitude;
}

/** Strip the float noise a multiple of a decimal step picks up. */
export function clean(value: number): number {
  return Number(value.toPrecision(12));
}

/**
 * Return round tick values that enclose a data range.
 *
 * Args:
 *     min: The smallest value to cover.
 *     max: The largest value to cover.
 *     target: The most intervals to produce.
 *
 * Returns:
 *     Evenly spaced ticks whose first and last values bracket the range.
 */
export function niceTicks(min: number, max: number, target = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];

  if (min > max) [min, max] = [max, min];

  if (min === max) {
    // A flat series still needs a band to sit in.
    const pad = min === 0 ? 1 : Math.abs(min) * 0.1;
    min -= pad;
    max += pad;
  }

  const step = niceStep(max - min, target);
  const first = Math.floor(min / step + 1e-9);
  const last = Math.ceil(max / step - 1e-9);
  const ticks: number[] = [];
  for (let i = first; i <= last; i += 1) ticks.push(clean(i * step));

  return ticks;
}

/** Return the multiples of a round step that fall inside a fixed range. */
function ticksWithin(min: number, max: number, target: number): number[] {
  const step = niceStep(max - min, target);
  const first = Math.ceil(min / step - 1e-9);
  const last = Math.floor(max / step + 1e-9);
  const ticks: number[] = [];
  for (let i = first; i <= last; i += 1) ticks.push(clean(i * step));

  return ticks;
}

/** Format a tick in its shortest form: `9`, `10.5`, `1e-7`. */
export function formatTick(value: number): string {
  const cleaned = clean(value);
  return String(Object.is(cleaned, -0) ? 0 : cleaned);
}

/**
 * Return the round values a log axis ticks between two positive ends.
 *
 * Up to two and a half decades are cut at 1, 2 and 5; a longer axis keeps
 * only the powers of ten, thinned until they fit.
 *
 * Args:
 *     min: The lower end; positive.
 *     max: The upper end; larger than `min`.
 *     target: The most intervals to produce.
 *     enclose: Whether the first and last tick may lie outside the ends, so
 *         that they bracket the range.
 */
export function logTicks(min: number, max: number, target = 5, enclose = false): number[] {
  const decades = Math.log10(max / min);
  const mantissas = decades <= 2.5 ? [1, 2, 5] : [1];
  const every = decades <= 2.5 ? 1 : Math.max(1, Math.ceil(decades / Math.max(1, target)));
  const first = Math.floor(Math.log10(min)) - 1;
  const last = Math.ceil(Math.log10(max)) + 1;
  const all: number[] = [];
  for (let exponent = first; exponent <= last; exponent += 1) {
    if ((exponent - first) % every !== 0) continue;

    for (const mantissa of mantissas) all.push(clean(mantissa * 10 ** exponent));
  }

  if (!enclose) return all.filter((tick) => tick >= min * (1 - 1e-9) && tick <= max * (1 + 1e-9));

  let from = 0;
  let to = all.length - 1;
  while (from + 1 < all.length && all[from + 1] <= min * (1 + 1e-9)) from += 1;
  while (to - 1 >= 0 && all[to - 1] >= max * (1 - 1e-9)) to -= 1;

  return all.slice(from, to + 1);
}

/** An axis fitted to its data: its ends, its ticks, and where a value falls. */
export interface AxisScale {
  min: number;
  max: number;
  ticks: number[];
  log: boolean;
  /** Return whether a value can be placed at all (a log axis has no zero). */
  holds(value: number): boolean;
  /** Return a value's position as a fraction of the axis, 0 at `min`. */
  at(value: number): number;
}

export interface ScaleRequest {
  /** The data the axis has to show. */
  values: number[];
  /** Pinned ends; `null` fits the data. */
  min: number | null;
  max: number | null;
  log?: boolean;
  /** Tick values to use as given instead of fitted ones. */
  ticks?: number[] | null;
  /** The most intervals fitted ticks may cut the axis into. */
  target: number;
  /**
   * How a free end is chosen. A value axis rounds outward to a tick, so the
   * data never touches the frame; an x axis ends exactly where its data does.
   */
  round: boolean;
  /** Bars measure from zero, so their axis has to contain it. */
  includeZero?: boolean;
  /** Extra steps past the data at the top of a rounded linear axis. */
  headroom?: number;
  /**
   * How far past the data a free end of an unrounded axis reaches, as a
   * share of the data's span. Points scattered over an axis need the margin
   * that a column of shared x values, running edge to edge, does not.
   */
  pad?: number;
}

function scale(min: number, max: number, ticks: number[], log: boolean): AxisScale {
  const inside = ticks.filter((tick) => (log
    ? tick >= min * (1 - 1e-9) && tick <= max * (1 + 1e-9)
    : tick >= min - 1e-9 && tick <= max + 1e-9));
  const span = log ? Math.log(max / min) : max - min;
  return {
    min, max, ticks: inside, log,
    holds: (value) => Number.isFinite(value) && (!log || value > 0),
    at: (value) => (log ? Math.log(value / min) : value - min) / (span || 1),
  };
}

/**
 * Fit an axis to data.
 *
 * Args:
 *     request: The data, the pinned ends, and how the free ends are chosen.
 *
 * Returns:
 *     The fitted scale. It always has a positive length, even for no data.
 */
export function fitScale(request: ScaleRequest): AxisScale {
  const log = request.log === true;
  const usable = (value: number | null): value is number =>
    value !== null && Number.isFinite(value) && (!log || value > 0);
  const given = (request.ticks ?? []).filter(usable).sort((a, b) => a - b);
  const explicit = given.length > 0;
  const values = [...request.values.filter(usable), ...given];
  const pinMin = usable(request.min) ? request.min : null;
  const pinMax = usable(request.max) ? request.max : null;
  let lo = values.length ? Math.min(...values) : log ? 1 : 0;
  let hi = values.length ? Math.max(...values) : log ? 10 : 1;

  if (request.includeZero && !log) {
    lo = Math.min(lo, 0);
    hi = Math.max(hi, 0);
  }

  if (pinMin !== null) lo = pinMin;

  if (pinMax !== null) hi = pinMax;

  if (lo > hi) [lo, hi] = [hi, lo];

  const bothPinned = pinMin !== null && pinMax !== null && pinMin < pinMax;

  if (log) {
    if (lo === hi) {
      lo /= 2;
      hi *= 2;
    }

    if (!request.round && request.pad) {
      const reach = (hi / lo) ** request.pad;

      if (pinMin === null) lo /= reach;

      if (pinMax === null) hi *= reach;
    }

    if (explicit || bothPinned || !request.round) {
      return scale(lo, hi, explicit ? given : logTicks(lo, hi, request.target), true);
    }

    const ticks = logTicks(lo, hi, request.target, true);
    return scale(pinMin ?? ticks[0], pinMax ?? ticks[ticks.length - 1], ticks, true);
  }

  if (!request.round) {
    if (lo === hi) {
      lo -= 1;
      hi += 1;
    }

    const reach = (hi - lo) * (request.pad ?? 0);

    if (pinMin === null) lo -= reach;

    if (pinMax === null) hi += reach;

    return scale(lo, hi, explicit ? given : ticksWithin(lo, hi, request.target), false);
  }

  if (explicit || bothPinned) {
    if (lo === hi) hi = lo + 1;

    return scale(lo, hi, explicit ? given : ticksWithin(lo, hi, request.target), false);
  }

  const ticks = niceTicks(lo, hi, request.target);

  if (pinMax === null && ticks.length > 1) {
    // Extra steps above the data, asked for when a legend needs the room.
    const step = ticks[1] - ticks[0];
    const last = ticks[ticks.length - 1];
    for (let i = 1; i <= (request.headroom ?? 0); i += 1) ticks.push(clean(last + i * step));
  }

  // A pinned end stays exactly where it was put; the free end rounds outward.
  return scale(pinMin ?? ticks[0], pinMax ?? ticks[ticks.length - 1], ticks, false);
}
