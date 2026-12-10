/** Composer context-occupancy meter: ring, percentage, and the breakdown panel. */
import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import type { SessionProjectionMap } from '@deepseek-ai/dsh-session-projection/types'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { componentProps, listenForOutsidePointer, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { contextOccupancy } from '../context-occupancy.ts'
import css from './ContextMeter.module.css'

/** Ring geometry: 14px viewBox, 2px stroke. */
const RADIUS = 5.5
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/**
 * Marker the localized occupancy sentence is split on, so the panel headline
 * keeps the reading in its own tone while each locale still owns the word
 * order (`45% of context used` / `上下文已用 45%`).
 */
const READING_SLOT = '\u0000'

/** Panel legend rows, in bar-segment order; each color class carries the shared swatch tint. */
const ROWS = [
  { key: 'systemTokens', label: 'context.system', color: css.colorSystem },
  { key: 'toolsTokens', label: 'context.tools', color: css.colorTools },
  { key: 'messageTokens', label: 'context.messages', color: css.colorMessages },
] as const

type ContextTranslate = PropsLocale<'conversation'>['t']

/** Meter inputs the owning bar resolves from its Session projections. */
export interface ContextMeterProps {
  readonly pressure: SessionProjectionMap['contextPressure'] | undefined
  readonly breakdown: SessionProjectionMap['contextBreakdown'] | undefined
  /** The owning bar's locale seat. */
  readonly t: ContextTranslate
}

const Message = UiSchema.TaggedEnum({ Toggle: {}, Close: {} })

/**
 * Format a token count for the compact context panel.
 * @param value - token count.
 * @param t - Conversation locale seat with shared compact-number templates.
 * @returns Compact localized count using K or M when needed.
 */
function formatTokens(value: number, t: ContextTranslate): string {
  const scaled = (candidate: number): string => candidate >= 100
    ? String(Math.round(candidate))
    : String(Math.round(candidate * 10) / 10)
  if (value < 1_000) return String(value)
  if (value < 1_000_000) return t('number.thousand', { value: scaled(value / 1_000) })
  return t('number.million', { value: scaled(value / 1_000_000) })
}

/** Outside-pointer and Escape dismissal while the panel is open. */
const DismissPanel = Mount.makeStream('ContextMeter.Dismiss', {
  args: { input: componentProps<{ readonly open: boolean; readonly unavailable: boolean }>() },
}, (node: HTMLElement, initial, changes) => Stream.callback<typeof Message.Type>(queue => Effect.gen(function*() {
  const close = (): void => { Queue.offerUnsafe(queue, Message.Close()) }
  let dispose: (() => void) | undefined
  let keyOff: (() => void) | undefined
  const disarm = (): void => {
    dispose?.()
    keyOff?.()
    dispose = undefined
    keyOff = undefined
  }
  const arm = (open: boolean): void => {
    disarm()
    if (!open) return
    dispose = listenForOutsidePointer(node, close)
    const document = node.ownerDocument
    const onKeyDown = (event: KeyboardEvent): void => { if (event.key === 'Escape') close() }
    document.addEventListener('keydown', onKeyDown)
    keyOff = () => { document.removeEventListener('keydown', onKeyDown) }
  }
  const apply = (next: { readonly open: boolean; readonly unavailable: boolean }): void => {
    if (next.unavailable && next.open) close()
    arm(next.open && !next.unavailable)
  }
  apply(initial.input)
  yield* Effect.addFinalizer(() => Effect.sync(disarm))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { apply(next.input) }))
})))

let anchorSeq = 0

/** Occupancy ring and the click-open breakdown panel. */
export const ContextMeter = Html.component({
  name: 'ContextMeter',
  props: componentProps<ContextMeterProps>(),
  model: Schema.Struct({ open: Schema.Boolean, anchor: Schema.String }),
  message: Message,
}).make({
  init: () => {
    anchorSeq += 1
    return { open: false, anchor: `--dsh-context-${anchorSeq}` }
  },
  update: ($, message) => {
    if (message._tag === 'Toggle') return $.evolve({ open: !$.model.open })
    return $.evolve({ open: false })
  },
  view: (h, model) => {
    const { pressure, breakdown, t } = h.props
    const context = contextOccupancy(pressure)
    if (context === null) return h.span.attr('style', 'display: contents').onMount(DismissPanel({ input: { open: model.open, unavailable: true } }))
    const percent = context.percent
    const reading = `${percent}%`
    const [headBefore = '', headAfter = ''] = t('context.aria', { percent: READING_SLOT })
      .split(READING_SLOT)
      .map(part => part.trim())
    // The bar's overall length stays the provider-exact percent; the heuristic
    // breakdown only proportions its colored parts.
    const breakdownTotal = breakdown === undefined
      ? 0
      : breakdown.systemTokens + breakdown.toolsTokens + breakdown.messageTokens
    const parts = breakdown === undefined || breakdownTotal === 0
      ? [{ key: 'total', color: undefined, width: percent }]
      : ROWS.map(row => ({ key: row.key, color: row.color, width: percent * breakdown[row.key] / breakdownTotal }))
    const segments = parts.filter(part => part.width > 0)
    return h.span.class(css.root).style({ anchorName: model.anchor }).onMount(DismissPanel({ input: { open: model.open,
      unavailable: false } }))
      .children(
        Tooltip(h, {
          props: { label: t('context.aria', { percent: reading }), side: 'top', delayMs: 200, disabled: model.open, portal: true },
          view: tip => h.span.style({ display: 'contents' }).children(
            tip.trigger(h.button.class(css.trigger).attr('type', 'button')
              .attr('aria-label', t('context.aria', { percent: reading }))
              .attr('aria-haspopup', 'dialog')
              .attr('aria-expanded', model.open ? 'true' : 'false')
              .on('click', Message.Toggle())
              .children(
                h.svg.attr('viewBox', '0 0 14 14').attr('width', '14').attr('height', '14').attr('aria-hidden', 'true').children(
                  h.circle.class(css.track).attr('cx', '7').attr('cy', '7').attr('r', String(RADIUS)),
                  h.circle.class(css.fill).attr('cx', '7').attr('cy', '7').attr('r', String(RADIUS))
                    .attr('stroke-dasharray', `${CIRCUMFERENCE * percent / 100} ${CIRCUMFERENCE}`)
                    .attr('transform', 'rotate(-90 7 7)'),
                ),
                h.span.children(reading),
              )),
            tip.open ? tip.popup(h.span) : null,
          ),
        }),
        model.open
          ? h.div.class(css.panel).style({ positionAnchor: model.anchor })
            .attr('role', 'dialog').attr('aria-label', t('context.used'))
            .children(
              h.div.class(css.header).children(
                // Empty sides collapse through `.headline:empty`.
                h.span.class(css.headline).children(headBefore),
                h.span.class(css.percent).children(reading),
                h.span.class(css.headline).children(headAfter),
                h.span.class(css.figures).children(
                  `~${formatTokens(context.usedTokens, t)} / ${formatTokens(context.contextWindow, t)}`,
                ),
              ),
              h.div.class(css.bar).children(segments.map(segment => h.div.key(segment.key)
                .class(css.segment, segment.color ?? false).style({ width: `${segment.width}%` }))),
              breakdown === undefined
                ? null
                : h.dl.class(css.rows).children(ROWS.map(row => h.div.key(row.key).class(css.row).children(
                  h.dt.children(
                    h.span.class(css.swatch, row.color).attr('aria-hidden', 'true'),
                    t(row.label),
                  ),
                  h.dd.children(`~${formatTokens(breakdown[row.key], t)}`),
                ))),
            )
          : null,
      )
  },
})
