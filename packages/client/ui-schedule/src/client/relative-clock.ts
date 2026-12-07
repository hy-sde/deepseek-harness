/**
 * Reference-clock period for relative "time remaining" text.
 *
 * The text names whole seconds, minutes, hours, or days, so a half-minute
 * period keeps it correct to its own granularity without re-rendering a mounted
 * page on every frame.
 */
export const RELATIVE_CLOCK_PERIOD_MS = 30_000
