/** Composer statistics pills, each its own composer-dock list entry. */
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { Schema } from 'effect'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import { atomRead, shallowEqual } from '@deepseek-ai/dsh-client-store'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { TokenUsageProjection } from '@deepseek-ai/dsh-token-meter/client'
import type { SessionStatsProjection } from '@deepseek-ai/dsh-session-stats/client'
import {
  IconDatabaseOutlineRegular, IconGaugeOutlineRegular, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatViewSlotProps, PerformanceUsageInjected } from '../contract/slots.ts'
import type { ChatSnapshot } from '../contract/snapshot.ts'
import type { PerformanceUsageMode } from '../../chat-settings.ts'
import { formatTokensPerSecond } from './message-chrome.ts'
import { assistantStepReading } from '../contract/turn-metrics.ts'
import { StatDialog } from './stat-dialog.ts'
import { formatCacheHitPercent, formatExactTokens, formatTokens } from './token-format.ts'
import css from './StatsPills.module.css'
import dialogCss from './stat-dialog.module.css'

type Translate = ChatViewSlotProps['t']

/** Window-scoped display totals, mirroring the `sessionStats` projection. */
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
 * the fallback for assemblies without the `sessionStats` projection.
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

/** Compact duration: 45.2s under a minute, 2m42s from there on. */
export function formatDuration(ms: number, t: Translate): string {
  const s = ms / 1_000
  if (s < 60) return t('duration.compactSeconds', { seconds: Math.round(s * 10) / 10 })
  const whole = Math.round(s)
  return t('duration.compactMinutes', { minutes: Math.floor(whole / 60), seconds: whole % 60 })
}

/** Display-ready cache-hit share of prompt-side input over the whole durable log. */
export function cacheHitPercent(usage: TokenUsageProjection): string | null {
  return formatCacheHitPercent(usage.cacheReadTokens, billedInputTokens(usage))
}

/** Sum the three disjoint prompt-side billing buckets. */
export function billedInputTokens(usage: TokenUsageProjection): number {
  return usage.uncachedInputTokens + usage.cacheReadTokens + usage.cacheWriteTokens
}

/** Props shared by both composer stats pills. */
export type StatPillProps = PropsRuntime<'conversation.composer.dock'>
  & InjectFace<PerformanceUsageInjected>
  & PropsRenderSlots<never>
  & PropsLocale<'chat'>

/** Dock entry id carried as `data-composer-stat` on each pill. */
type StatId = 'activity' | 'usage'

interface PillContent<Msg = never> {
  readonly stat: StatId
  readonly icon: View.Input<Msg>
  readonly label: View.Input<Msg>
  /** Plain reading used as the accessible name and clipped-label tooltip. */
  readonly text: string
}

const ModeRead = atomRead('chat/stats/mode', (value: PerformanceUsageMode) => value)
const StatsRead = atomRead('chat/stats/projection', (value: SessionStatsProjection | undefined) => value, shallowEqual)
const UsageRead = atomRead('chat/stats/usage', (value: TokenUsageProjection | undefined) => value)
const NodesRead = atomRead('chat/stats/nodes', (snapshot: ChatSnapshot) => snapshot.legacy.nodes)

/** One or two reading segments joined by a separator glyph. */
function reading<Msg>(first: string, second: string | null, h: Html.H<Msg>): Pick<PillContent<Msg>, 'label' | 'text'> {
  if (second === null) return { label: first, text: first }
  return {
    label: h.span.style({ display: 'contents' }).children(first, h.span.class(css.sep).attr('aria-hidden', 'true').children('·'), second),
    text: `${first} · ${second}`,
  }
}

function exactCount(value: number, t: Translate): string {
  return t('message.turnUsage.count', { count: formatExactTokens(value, t) })
}

function decodeSpeed(stats: WindowStats, t: Translate): string {
  return t('message.tokensPerSecond', {
    tps: formatTokensPerSecond(stats.decodeTokens / (stats.decodeMs / 1_000)),
  })
}

/** A static reading, used when the pill has no dialog rows or the mode is Compact. */
function plainPill<Msg>(h: Html.H<Msg>, content: PillContent<Msg>) {
  return h.span.class(css.anchor).attr('data-composer-stat', content.stat).children(
    Tooltip(h, {
      props: { label: content.text, side: 'top', portal: true, delayMs: 200, onlyWhenClipped: true, openOnClick: true },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(h.span.class(css.pill)).children(
          h.span.key('pill-icon').style({ display: 'contents' }).children(content.icon),
          h.span.class(css.label).children(content.label),
        ),
        tip.open ? tip.popup(h.span) : null,
      ),
    }),
  )
}

/** A pill button opening its own dialog; each pill owns the open state. */
function dialogPill<Msg>(h: Html.H<Msg>, content: PillContent<Msg> & {
  readonly title: string
  readonly titleValue?: string | undefined
  readonly details: View.Input<Msg>
}) {
  const titleValue = content.titleValue === undefined
    ? undefined
    : h.span.class(dialogCss.titleValue).children(content.titleValue)
  return StatDialog(h, {
    props: { label: content.title },
    view: dialog => h.span.class(css.anchor).attr('data-composer-stat', content.stat).children(
      Tooltip(h, {
        props: { label: content.text, side: 'top', portal: true, delayMs: 200, onlyWhenClipped: true, disabled: dialog.open },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(dialog.trigger(h.button.class(css.pill))).children(
            h.span.key('trigger-icon').style({ display: 'contents' }).children(content.icon),
            h.span.class(css.label).children(content.label),
          ),
          tip.open ? tip.popup(h.span) : null,
        ),
      }),
      dialog.open
        ? dialog.panel(h.div).children(
          h.div.class(dialogCss.title).children(
            h.span.class(dialogCss.titleLabel).children(
              h.span.key('title-icon').style({ display: 'contents' }).children(content.icon), content.title),
            titleValue,
          ),
          h.div.class(dialogCss.titleRule).attr('aria-hidden', 'true'),
          content.details,
        )
        : undefined,
    ),
  })
}

/** Turn and step counts with whole-session speed, opening the time and speed dialog. */
export const ActivityPill = Html.component({
  name: 'ActivityPill',
  props: componentProps<StatPillProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: {
    mode: { owner: ModeRead, select: (_model, props) => props.sources.performanceUsage },
    projectedStats: { owner: StatsRead, select: (_model, props) => props.keyedSources.projection('sessionStats') },
    nodes: { owner: NodesRead, select: (_model, props) => props.sources.chat },
  },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const mode = h.reads.mode
    const stats: WindowStats = h.reads.projectedStats ?? deriveStats(h.reads.nodes)
    const t = h.props.t
    const speed = stats.decodeMs > 0 ? decodeSpeed(stats, t) : null
    const icon = IconGaugeOutlineRegular(h, { props: {} })
    if (mode === 'compact') {
      return speed === null ? h.span.attr('hidden', '') : plainPill(h, {
        stat: 'activity', icon, ...reading(speed, null, h),
      })
    }
    if (stats.steps === 0) return h.span.attr('hidden', '')
    const counts = t('stats.counts', { turns: stats.turns, steps: stats.steps })
    const content = { stat: 'activity' as const, icon, ...reading(counts, speed, h) }
    if (stats.llmMs <= 0 && stats.toolMs <= 0 && stats.ttftSteps <= 0 && speed === null) return plainPill(h, content)
    return dialogPill(h, {
      ...content,
      title: t('stats.dialog.title'),
      titleValue: counts,
      details: h.dl.class(dialogCss.details).attr('data-session-stats-details', '').children(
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
    })
  },
})

/** Whole-log token total and cache hit; Compact keeps only the cache hit. */
export const UsagePill = Html.component({
  name: 'UsagePill',
  props: componentProps<StatPillProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: {
    mode: { owner: ModeRead, select: (_model, props) => props.sources.performanceUsage },
    usage: { owner: UsageRead, select: (_model, props) => props.keyedSources.projection('tokenUsage') },
  },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const mode = h.reads.mode
    const usage = h.reads.usage
    const t = h.props.t
    if (usage === undefined || (billedInputTokens(usage) === 0 && usage.outputTokens === 0)) return h.span.attr('hidden', '')
    const cacheHit = cacheHitPercent(usage)
    const cacheHitText = cacheHit !== null ? t('stats.cacheHit', { percent: cacheHit }) : null
    const icon = IconDatabaseOutlineRegular(h, { props: {} })
    if (mode === 'compact') {
      return cacheHitText === null ? h.span.attr('hidden', '') : plainPill(h, {
        stat: 'usage', icon, ...reading(cacheHitText, null, h),
      })
    }
    const total = billedInputTokens(usage) + usage.outputTokens
    const totalText = t('message.turnUsage.count', { count: formatTokens(total, t) })
    return dialogPill(h, {
      stat: 'usage',
      icon,
      ...reading(totalText, cacheHitText, h),
      title: t('stats.dialog.usageTitle'),
      titleValue: exactCount(total, t),
      details: h.dl.class(dialogCss.details).attr('data-session-stats-usage', '').children(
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
    })
  },
})
