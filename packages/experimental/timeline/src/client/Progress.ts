/** Stable, determinate task progress with segmented hover detail. */
import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { Tooltip, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { Task } from '../records.ts'
import type { ProgressPrecision } from '../policy.ts'
import { progressStates } from '../tasks.ts'
import type { ProgressParts } from '../tasks.ts'

const partLabels = {
  done: 'completedWork',
  active: 'activeWork',
  pending: 'pendingWork',
  blocked: 'blockedWork',
} as const
type ProgressState = (typeof progressStates)[number]

/** Keep incomplete work below 100 at the chosen display precision. */
export function formatProgress(value: number, decimals: ProgressPrecision = 2): string {
  const percent = Math.max(0, Math.min(1, value)) * 100
  return Math.min(percent, value < 1 ? 100 - 10 ** -decimals : 100).toFixed(decimals)
}

/**
 * Show a task weight independently of the progress precision setting.
 * @param weight - the stored sibling weight.
 * @returns the weight rounded to at most two decimal places, without trailing zeros.
 */
export function formatWeight(weight: number): string {
  return String(Number(weight.toFixed(2)))
}

/** Props of one determinate progress bar. */
export interface ProgressProps extends PropsLocale<'timeline'> {
  value: number
  status: Task['status']
  label: string
  decimals?: ProgressPrecision
  parts?: ProgressParts | undefined
}

const Message = UiSchema.TaggedEnum({
  Hover: { part: Schema.String },
  Clear: {},
  Expand: {},
  Key: { key: Schema.String },
})

/** Hover dwell before a part's titles expand beside its summary. */
const EXPAND_DELAY_MS = 500

/** Determinate progress with quiet motion only while work is active. */
export const Progress = Html.component({
  name: 'TimelineProgress',
  props: componentProps<ProgressProps>(),
  model: Schema.Struct({
    hovered: Schema.NullOr(Schema.String),
    expanded: Schema.Boolean,
    dismissed: Schema.Boolean,
  }),
  message: Message,
}).make({
  init: () => ({ hovered: null, expanded: false, dismissed: false }),
  subscriptions: ($) => {
    const { hovered, expanded, dismissed } = $.model
    const segmented = $.props.parts !== undefined
    return [
      hovered !== null && !expanded && segmented && !dismissed
        ? Subscription.make('timeline-progress-expand', [hovered], () => Stream.fromEffect(
          Effect.sleep(EXPAND_DELAY_MS).pipe(Effect.as(Message.Expand())),
        ))
        : false,
    ]
  },
  update: ($, message) => {
    const { parts, decimals = 2 } = $.props
    if (message._tag === 'Clear') return { hovered: null, expanded: false, dismissed: false }
    if (message._tag === 'Expand') return $.model.hovered === null || $.model.expanded
      ? $.model
      : { ...$.model, expanded: true }
    if (message._tag === 'Hover') {
      const part = progressStates.find(state => state === message.part)
      return part === undefined ? $.model : { hovered: part, expanded: false, dismissed: false }
    }
    if (message.key === 'Escape' && parts !== undefined) {
      return { hovered: null, expanded: false, dismissed: true }
    }
    if (message.key !== 'ArrowLeft' && message.key !== 'ArrowRight') return $.model
    const visible = progressStates.filter(state => (parts?.[state].fraction ?? 0) > 0)
    if (visible.length === 0) return $.model
    const hovered = progressStates.find(state => state === $.model.hovered)
    const current = hovered === undefined ? -1 : visible.indexOf(hovered)
    const direction = message.key === 'ArrowRight' ? 1 : -1
    const index = current < 0
      ? direction === 1 ? 0 : visible.length - 1
      : (current + direction + visible.length) % visible.length
    void decimals
    return { hovered: visible[index] ?? null, expanded: false, dismissed: false }
  },
  view: (h, model) => {
    const { value, status, label, decimals = 2, parts, t } = h.props
    const describe = (state: ProgressState) => {
      const part = parts?.[state]
      if (part === undefined) return ''
      const percent = state === 'done'
        ? formatProgress(part.fraction, decimals)
        : (part.fraction * 100).toFixed(decimals)
      return t(partLabels[state], { count: part.leaves, percent })
    }
    const breakdown = progressStates.map(describe).join('\n')
    const hovered = model.hovered === null ? undefined : progressStates.find(state => state === model.hovered)
    const hoveredPart = hovered === undefined ? undefined : parts?.[hovered]
    const titles = hoveredPart?.titles
      .slice(0, hoveredPart.leaves > 6 ? 5 : 6)
      .map(title => `- ${title.replace(/\s+/gu, ' ').trim()}`) ?? []
    if (hoveredPart !== undefined && hoveredPart.leaves > 6) titles.push('- ...')
    const tooltip = hovered === undefined
      ? breakdown
      : [describe(hovered), ...(model.expanded ? titles : [])].join('\n')
    const work = (parts?.done.fraction ?? 0) + (parts?.active.fraction ?? 0)
    const tip = (parts?.active.fraction ?? 0) > 0 ? 'active' : 'done'
    const bar = h.div.class('timeline-progress').attr('data-status', status)
      .attr('data-segmented', parts === undefined ? undefined : 'true')
      .attr('role', 'progressbar').attr('aria-label', label)
      .attr('data-tooltip', parts !== undefined && !model.dismissed ? tooltip : undefined)
      .attr('aria-valuemin', '0').attr('aria-valuemax', '100')
      .attr('aria-valuenow', formatProgress(value, decimals))
      .attr('aria-valuetext', parts === undefined
        ? `${formatProgress(value, decimals)}%`
        : breakdown)
      .attr('tabindex', parts === undefined ? undefined : '0')
      .attr('aria-keyshortcuts', parts === undefined ? undefined : 'ArrowLeft ArrowRight')
      .on('pointerleave', Message.Clear())
      .on('blur', Message.Clear())
      .on('focus', () => {
        const part = progressStates.find(state => (parts?.[state].fraction ?? 0) > 0)
        return part === undefined ? undefined : Message.Hover({ part })
      })
      .on('keydown', event => Message.Key({ key: event.key }))
      .children(parts === undefined
        ? h.span.style({ width: `${Math.max(0, Math.min(1, value)) * 100}%` })
        : [
          ...progressStates.map(state => h.span.key(state).attr('data-part', state)
            .attr('data-tip', state === tip ? 'true' : undefined).attr('aria-hidden', 'true')
            .style({ width: `${parts[state].fraction * 100}%` })
            .on('pointerenter', Message.Hover({ part: state }))),
          h.span.class('timeline-progress-highlight')
            .attr('data-flow', status === 'active' && work > 0 ? 'true' : undefined)
            .attr('aria-hidden', 'true').style({ width: `${work * 100}%` }),
        ])
    if (parts === undefined) return bar
    return Tooltip(h, {
      props: { label: tooltip, disabled: model.dismissed, side: 'top', portal: true, maxWidth: 360 },
      view: tipView => h.span.style({ display: 'contents' }).children(
        tipView.trigger(bar),
        tipView.open ? tipView.popup(h.span) : null,
      ),
    })
  },
})
