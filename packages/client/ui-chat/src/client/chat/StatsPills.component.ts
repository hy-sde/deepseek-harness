/**
 * Effect UI port of the composer statistics pills, mirroring the React
 * {@link ./StatsPills.tsx | StatsPills}: each pill is its own
 * 'conversation.composer.dock' list entry (activity, usage) so a plugin can
 * replace or add one pill by id.
 *
 * Differences from React (documented for M6):
 * - The React pills read their figures live through `useChat` hooks inside
 *   `DialogPill`; here every live input (mode, stats, usage) arrives as a
 *   mount prop the owner rebinds on change — the store-driven value swap
 *   happens at the wiring wave.
 * - The React `DialogPill` opens `useStatDialog`'s portaled overlay (CSS
 *   anchor positioning plus outside-pointer/Escape close); no Effect twin of
 *   that dialog seam exists yet, so this twin renders the same dialog DOM
 *   inline in the component tree (the dialog CSS uses fixed positioning and
 *   inline rendering keeps every consumer dispatch point firing), the same
 *   deviation the {@link ./TurnUsagePanel.component.ts | TurnUsagePanelEffect}
 *   twin documents. Escape/outside-pointer close is not replicated.
 * - The React pills wrap trigger and dialog button in the shared Tooltip
 *   primitive; no Effect twin of that primitive exists yet, so the hover
 *   tooltip layer is dropped.
 *
 * @module
 */
import { Schema } from 'effect'
import type { ChatViewSlotProps } from '../contract/slots.ts'
import { Html } from '@effect/ui/html'
import type { ChatSnapshot } from '../contract/snapshot.ts'
import type { TokenUsageProjection } from '@deepseek-ai/dsh-token-meter/client'
import { formatTokensPerSecond } from './message-chrome.ts'
import { assistantStepReading } from '../contract/turn-metrics.ts'
import { formatCacheHitPercent, formatExactTokens, formatTokens } from './token-format.ts'
import css from './StatsPills.module.css'
import dialogCss from './stat-dialog.module.css'

const GAUGE_ICON_ID = 'dsw-icon-gauge-outline-regular'
const DATABASE_ICON_ID = 'dsw-icon-database-outline-regular'

/** Window-scoped display totals mirrored from the `sessionStats` projection. */
export interface WindowStats {
  turns: number
  steps: number
  /** Summed request wall time (step/start → assistant/message); 0 when no node carries timing. */
  llmMs: number
  /** Summed tool wall time (tool/call → tool/result); 0 when no pair is in-window. */
  toolMs: number
  /** Summed first-token latency over `ttftSteps`; 0 when no step records it. */
  ttftMs: number
  /** Steps carrying a recorded TTFT. */
  ttftSteps: number
  /** Summed decode wall time over steps that also report output tokens. */
  decodeMs: number
  /** Summed output tokens over the same decode-timed steps. */
  decodeTokens: number
}

/**
 * Fold assistant and tool-result nodes into window-scoped display totals —
 * the FALLBACK for assemblies without the `sessionStats` projection.
 *
 * Every displayed figure rides that durable whole-log projection (and token
 * accounting rides `tokenUsage`) because the window is paged and compaction
 * rewrites it; this fold answers "what is on screen" only when no projection
 * value is served. Its field names deliberately mirror the projection's so
 * the two swap wholesale.
 * @param nodes - snapshot nodes.
 * @returns fallback counts and summed wall times.
 */
export function deriveStats(nodes: ChatSnapshot['legacy']['nodes']): WindowStats {
  const turns = new Set<number>()
  let steps = 0
  let llmMs = 0
  let toolMs = 0
  let ttftMs = 0
  let ttftSteps = 0
  let decodeMs = 0
  let decodeTokens = 0
  for (const node of nodes) {
    if (node.kind === 'tool-result') {
      if (node.callTime !== null) toolMs += Math.max(0, node.time - node.callTime)
      continue
    }
    if (node.kind !== 'assistant') continue
    turns.add(node.turn)
    steps += 1
    if (node.timing !== undefined && node.timing.stepStartTime !== null) {
      llmMs += Math.max(0, node.timing.completedTime - node.timing.stepStartTime)
    }
    const reading = assistantStepReading(node)
    if (reading.ttftMs !== null) {
      ttftMs += reading.ttftMs
      ttftSteps += 1
    }
    if (reading.decodeMs !== null && reading.outputTokens !== null) {
      decodeMs += reading.decodeMs
      decodeTokens += reading.outputTokens
    }
  }
  return { turns: turns.size, steps, llmMs, toolMs, ttftMs, ttftSteps, decodeMs, decodeTokens }
}

/**
 * Compact duration: 45.2s under a minute, 2m42s from there on.
 * @param ms - duration in milliseconds.
 * @param t - Chat locale seat.
 * @returns display string.
 */
export function formatDuration(ms: number, t: Translate): string {
  const s = ms / 1_000
  if (s < 60) return t('duration.compactSeconds', { seconds: Math.round(s * 10) / 10 })
  const whole = Math.round(s)
  return t('duration.compactMinutes', {
    minutes: Math.floor(whole / 60),
    seconds: whole % 60,
  })
}

/**
 * Display-ready cache-hit share of prompt-side input over the whole durable log.
 * @param usage - the session's token-usage projection value.
 * @returns integer text when integer rounding stays below 100, otherwise the
 * minimum decimal precision that still rounds below 100; a full hit returns
 * 100, and no billed input returns null.
 */
export function cacheHitPercent(usage: TokenUsageProjection): string | null {
  return formatCacheHitPercent(usage.cacheReadTokens, billedInputTokens(usage))
}

/**
 * Sum the three disjoint prompt-side billing buckets.
 * @param usage - the session's token-usage projection value.
 * @returns billed input tokens.
 */
export function billedInputTokens(usage: TokenUsageProjection): number {
  return usage.uncachedInputTokens + usage.cacheReadTokens + usage.cacheWriteTokens
}

/** Props the Effect mount binds for either composer stats pill. */
export interface StatsPillsEffectProps {
  /** Current persisted performance mode (owner reads the hook at mount). */
  readonly mode: 'compact' | 'detailed'
  /** Window stats (the `sessionStats` projection value or the deriveStats fallback). */
  readonly stats: WindowStats
  /** Whole-log token-usage projection; undefined while no value is served. */
  readonly usage: TokenUsageProjection | undefined
  readonly t: ChatViewSlotProps['t']
}

/** Locale-reader type shared by the pill helpers: the framework seat's real type. */
type Translate = ChatViewSlotProps['t']

function exactCount(value: number, t: Translate): string {
  return t('message.turnUsage.count', { count: formatExactTokens(value, t) })
}

/**
 * Effect UI port of the activity pill: turn/step counts plus whole-session
 * decode speed, opening the time/speed dialog; Compact keeps only the speed
 * reading.
 */
export const ActivityPillEffect = Html.component({
  name: 'ActivityPill',
  model: Schema.Struct({ open: Schema.optional(Schema.Boolean) }),
  message: Schema.Struct({ _tag: Schema.Literal('ToggleOpen') }),
  props: Schema.Struct({
    mode: Schema.String,
    stats: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'ToggleOpen') return $.evolve({ open: $.model.open !== true })
    return $.model
  },
  view: (h, model) => {
    const mode = h.props.mode as StatsPillsEffectProps['mode']
    const stats = h.props.stats as WindowStats
    const t = h.props.t as Translate
    const open = model.open === true
    const speed = stats.decodeMs > 0 ? decodeSpeed(stats, t) : null
    if (mode === 'compact') {
      return speed === null
        ? h.span.attr('class', '')
        : h.span
          .class(css.anchor)
          .attr('data-composer-stat', 'activity')
          .children(
            h.span.class(css.pill).children(
              h.svg
                .attr('data-icon', GAUGE_ICON_ID)
                .attr('aria-hidden', 'true')
                .attr('width', '14')
                .attr('height', '14')
                .children(h.use.attr('href', `#${GAUGE_ICON_ID}`)),
              h.span.class(css.label).children(speed),
            ),
          )
    }
    if (stats.steps === 0) return h.span.attr('class', '')
    const counts = t('stats.counts', { turns: stats.turns, steps: stats.steps })
    const labelChildren = speed === null
      ? [counts]
      : [counts, h.span.class(css.sep).attr('aria-hidden', 'true').children('·'), speed]
    const icon = h.svg
      .attr('data-icon', GAUGE_ICON_ID)
      .attr('aria-hidden', 'true')
      .attr('width', '14')
      .attr('height', '14')
      .children(h.use.attr('href', `#${GAUGE_ICON_ID}`))
    // A window without one timed figure has no dialog rows to show, so the
    // pill stays a plain reading instead of a button opening an empty dialog.
    if (stats.llmMs <= 0 && stats.toolMs <= 0 && stats.ttftSteps <= 0 && speed === null) {
      return h.span
        .class(css.anchor)
        .attr('data-composer-stat', 'activity')
        .children(h.span.class(css.pill).children(icon, h.span.class(css.label).children(...labelChildren)))
    }
    // The counts head the dialog, so a cut-off reading stays complete once the dialog opens.
    return h.span
      .class(css.anchor)
      .attr('data-composer-stat', 'activity')
      .children(
        h.button
          .class(css.pill)
          .attr('type', 'button')
          .attr('aria-haspopup', 'dialog')
          .attr('aria-expanded', open ? 'true' : 'false')
          .attr('aria-label', speed === null ? counts : `${counts} · ${speed}`)
          .on('click', { _tag: 'ToggleOpen' })
          .children(icon, h.span.class(css.label).children(...labelChildren)),
        open
          ? h.div
            .class(dialogCss.panel)
            .attr('role', 'dialog')
            .attr('aria-label', t('stats.dialog.title'))
            .children(
              h.div
                .class(dialogCss.title)
                .children(
                  h.span
                    .class(dialogCss.titleLabel)
                    .children(
                      h.svg
                        .attr('data-icon', GAUGE_ICON_ID)
                        .attr('aria-hidden', 'true')
                        .attr('width', '14')
                        .attr('height', '14')
                        .children(h.use.attr('href', `#${GAUGE_ICON_ID}`)),
                      t('stats.dialog.title'),
                    ),
                  h.span.class(dialogCss.titleValue).children(counts),
                ),
              h.div.class(dialogCss.titleRule).attr('aria-hidden', 'true'),
              h.dl
                .class(dialogCss.details)
                .attr('data-session-stats-details', '')
                .children(
                  stats.llmMs > 0
                    ? [h.dt.class('').children(t('stats.dialog.llmTime')), h.dd.class('').children(formatDuration(stats.llmMs, t))]
                    : undefined,
                  stats.toolMs > 0
                    ? [h.dt.class('').children(t('stats.dialog.toolTime')), h.dd.class('').children(formatDuration(stats.toolMs, t))]
                    : undefined,
                  stats.ttftSteps > 0
                    ? [h.dt.class('').children(t('stats.dialog.ttft')), h.dd.class('').children(formatDuration(stats.ttftMs / stats.ttftSteps, t))]
                    : undefined,
                  speed !== null
                    ? [h.dt.class('').children(t('stats.dialog.speed')), h.dd.class('').children(speed)]
                    : undefined,
                ),
            )
          : undefined,
      )
  },
})

/**
 * Effect UI port of the usage pill: whole-log token total and cache hit;
 * Compact keeps only the cache hit. Gated on actual token activity: a
 * session whose steps all settled without billing shows no usage pill.
 */
export const UsagePillEffect = Html.component({
  name: 'UsagePill',
  model: Schema.Struct({ open: Schema.optional(Schema.Boolean) }),
  message: Schema.Struct({ _tag: Schema.Literal('ToggleOpen') }),
  props: Schema.Struct({
    mode: Schema.String,
    usage: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'ToggleOpen') return $.evolve({ open: $.model.open !== true })
    return $.model
  },
  view: (h, model) => {
    const mode = h.props.mode as StatsPillsEffectProps['mode']
    const usage = h.props.usage as TokenUsageProjection | undefined
    const t = h.props.t as Translate
    const open = model.open === true
    if (usage === undefined || (billedInputTokens(usage) === 0 && usage.outputTokens === 0)) {
      return h.span.attr('class', '')
    }
    const cacheHit = cacheHitPercent(usage)
    const cacheHitText = cacheHit !== null ? t('stats.cacheHit', { percent: cacheHit }) : null
    if (mode === 'compact') {
      return cacheHitText === null
        ? h.span.attr('class', '')
        : h.span
          .class(css.anchor)
          .attr('data-composer-stat', 'usage')
          .children(
            h.span.class(css.pill).children(
              h.svg
                .attr('data-icon', DATABASE_ICON_ID)
                .attr('aria-hidden', 'true')
                .attr('width', '14')
                .attr('height', '14')
                .children(h.use.attr('href', `#${DATABASE_ICON_ID}`)),
              h.span.class(css.label).children(cacheHitText),
            ),
          )
    }
    // Same aggregate as the Turn pill's totalTokens: every prompt-side billing bucket plus output.
    const total = billedInputTokens(usage) + usage.outputTokens
    const totalText = t('message.turnUsage.count', { count: formatTokens(total, t) })
    const labelChildren = cacheHitText === null
      ? [totalText]
      : [totalText, h.span.class(css.sep).attr('aria-hidden', 'true').children('·'), cacheHitText]
    // The session-total bucket rows deliberately mirror TurnUsagePanel's
    // per-turn dl: same skin, different data contract (the buckets are
    // always present here; per-turn fields are optional). A session that
    // never wrote cache drops the row, as the per-turn panel drops its
    // absent fields.
    return h.span
      .class(css.anchor)
      .attr('data-composer-stat', 'usage')
      .children(
        h.button
          .class(css.pill)
          .attr('type', 'button')
          .attr('aria-haspopup', 'dialog')
          .attr('aria-expanded', open ? 'true' : 'false')
          .attr('aria-label', cacheHitText === null ? totalText : `${totalText} · ${cacheHitText}`)
          .on('click', { _tag: 'ToggleOpen' })
          .children(
            h.svg
              .attr('data-icon', DATABASE_ICON_ID)
              .attr('aria-hidden', 'true')
              .attr('width', '14')
              .attr('height', '14')
              .children(h.use.attr('href', `#${DATABASE_ICON_ID}`)),
            h.span.class(css.label).children(...labelChildren),
          ),
        open
          ? h.div
            .class(dialogCss.panel)
            .attr('role', 'dialog')
            .attr('aria-label', t('stats.dialog.usageTitle'))
            .children(
              h.div
                .class(dialogCss.title)
                .children(
                  h.span
                    .class(dialogCss.titleLabel)
                    .children(
                      h.svg
                        .attr('data-icon', DATABASE_ICON_ID)
                        .attr('aria-hidden', 'true')
                        .attr('width', '14')
                        .attr('height', '14')
                        .children(h.use.attr('href', `#${DATABASE_ICON_ID}`)),
                      t('stats.dialog.usageTitle'),
                    ),
                  h.span.class(dialogCss.titleValue).children(exactCount(total, t)),
                ),
              h.div.class(dialogCss.titleRule).attr('aria-hidden', 'true'),
              h.dl
                .class(dialogCss.details)
                .attr('data-session-stats-usage', '')
                .children(
                  cacheHit !== null
                    ? [h.dt.class('').children(t('message.turnUsage.cacheHit')), h.dd.class('').children(`${cacheHit}%`)]
                    : undefined,
                  h.dt.class('').children(t('message.turnUsage.input')),
                  h.dd.class('').children(exactCount(usage.uncachedInputTokens, t)),
                  h.dt.class('').children(t('message.turnUsage.cacheRead')),
                  h.dd.class('').children(exactCount(usage.cacheReadTokens, t)),
                  usage.cacheWriteTokens !== 0
                    ? [h.dt.class('').children(t('message.turnUsage.cacheWrite')), h.dd.class('').children(exactCount(usage.cacheWriteTokens, t))]
                    : undefined,
                  h.dt.class('').children(t('message.turnUsage.output')),
                  h.dd.class('').children(exactCount(usage.outputTokens, t)),
                ),
            )
          : undefined,
      )
  },
})

/** Local shorthand used above for readability. */
function decodeSpeed(stats: WindowStats, t: Translate): string {
  return t('message.tokensPerSecond', {
    tps: formatTokensPerSecond(stats.decodeTokens / (stats.decodeMs / 1_000)),
  })
}
