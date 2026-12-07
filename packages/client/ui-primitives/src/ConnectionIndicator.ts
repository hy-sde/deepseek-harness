/** Inline connection-recovery control with an exit transition. */
import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { IconCheckOutlineRegular, IconRefreshOutlineRegular } from './icons/index.ts'
import { StateDot } from './StateDot.tsx'
import { componentProps } from './props.ts'
import css from './ConnectionIndicator.module.css'

/** Visual state rendered by {@link ConnectionIndicator}. */
export type ConnectionIndicatorState =
  | 'disconnected'
  | 'connecting'
  | 'recovered'

/** Exit-transition length; keep equal to the `.leaving` transition duration in the stylesheet. */
const EXIT_MS = 150

/** Owner copy, the visible state, and the reconnect action. */
export interface ConnectionIndicatorProps {
  readonly state: ConnectionIndicatorState | undefined
  readonly disconnectedLabel: string
  readonly connectingLabel: string
  readonly recoveredLabel: string
  readonly reconnectActionLabel: string
  readonly restartActionLabel: string
  readonly onReconnect: () => void
}

const Message = UiSchema.TaggedEnum({
  Shown: { state: Schema.Literals(['disconnected', 'connecting', 'recovered']) },
  Left: {},
})

/**
 * Render an inline connection-recovery control. The outage and retry-attempt
 * states are one button whose static label already names the retry action;
 * clicking it requests an immediate reconnect. The indicator animates in on
 * appearance and fades out for {@link EXIT_MS} before unmounting.
 */
export const ConnectionIndicator = Html.component({
  name: 'ConnectionIndicator',
  props: componentProps<ConnectionIndicatorProps>(),
  model: Schema.Struct({ rendered: Schema.optional(Schema.Literals(['disconnected', 'connecting', 'recovered'])) }),
  message: Message,
}).make({
  init: () => ({}),
  update: (_$, message) => message._tag === 'Shown'
    ? { rendered: message.state }
    : { rendered: undefined },
  subscriptions: ({ model, props }) => {
    const subscriptions: Subscription.Subscription<typeof Message.Type>[] = []
    if (props.state !== undefined) {
      subscriptions.push(Subscription.make('shown', props.state, state => Stream.succeed(Message.Shown({ state }))))
    } else if (model.rendered !== undefined) {
      subscriptions.push(Subscription.make('leave', Stream.fromEffect(Effect.sleep(EXIT_MS).pipe(Effect.as(Message.Left())))))
    }
    return subscriptions
  },
  view: (h, model) => {
    const rendered = h.props.state ?? model.rendered
    if (rendered === undefined) return h.span.attr('hidden', '')
    const leaving = h.props.state === undefined ? css.leaving : undefined
    if (rendered === 'recovered') {
      return h.span.class(css.indicator, css.success, leaving ?? false).attr('role', 'status')
        .attr('aria-label', h.props.recoveredLabel)
        .children(
          h.span.class(css.icon).attr('aria-hidden', 'true').children(IconCheckOutlineRegular(h, { props: { size: 14 } })),
          h.span.class(css.label).children(h.props.recoveredLabel),
        )
    }
    const connecting = rendered === 'connecting'
    return h.button.class(css.indicator, css.warning, leaving ?? false).attr('type', 'button')
      .attr('data-phase', rendered)
      .attr('aria-label', connecting ? h.props.restartActionLabel : h.props.reconnectActionLabel)
      .on('click', () => { h.props.onReconnect(); return undefined })
      .children(
        h.span.class(css.icon).attr('aria-hidden', 'true').children(
          connecting
            ? StateDot(h, { props: { state: 'ongoing' } })
            : IconRefreshOutlineRegular(h, { props: { size: 14 } }),
        ),
        h.span.class(css.label).children(
          connecting
            ? [
              h.props.connectingLabel,
              h.span.class(css.dots).attr('aria-hidden', 'true').children(
                h.span.children('.'),
                h.span.class(css.secondDot).children('.'),
                h.span.class(css.thirdDot).children('.'),
              ),
            ]
            : h.props.disconnectedLabel,
        ),
      )
  },
})
