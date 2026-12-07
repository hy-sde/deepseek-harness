/** Running Turn clock isolated from the transcript's render cycle. */
import { Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { TextShimmer, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { formatRunDuration, LIVE_RUN_CLOCK_INTERVAL_MS } from './message-chrome.ts'
import { RunningWhaleTail } from './RunningWhaleTail.ts'
import { IntervalTick } from './timers.ts'
import a11yCss from './accessibility.module.css'
import type { ChatViewSlotProps } from '../contract/slots.ts'
import css from './ChatView.module.css'

/** Props of the live running indicator. */
export interface RunningStatusProps {
  /** Turn start time; omission shows the un-timed label. */
  readonly startTime: number | undefined
  /** Freeze the shown duration while the Client cannot observe the Session. */
  readonly paused: boolean
  /** Keep the slot without showing or announcing the status. */
  readonly holding?: boolean | undefined
  /** The owning view's locale seat. */
  readonly t: ChatViewSlotProps['t']
}

/** Wall-clock message emitted by the status timer. */
interface RunningStatusMessage {
  readonly _tag: 'Tick'
  readonly now: number
}

/**
 * Show live elapsed time after the current Turn's content without announcing
 * ticks. Mounted while the Session runs, or holding its slot hidden until the
 * Turn's actions row replaces it.
 */
export const RunningStatus = Html.component({
  name: 'RunningStatus',
  props: componentProps<RunningStatusProps>(),
  model: Schema.Struct({ now: Schema.Number }),
  message: Schema.Struct({ _tag: Schema.Literal('Tick'), now: Schema.Number }),
  events: Schema.Never,
}).make({
  init: () => ({ now: Date.now() }),
  update: ($, message: RunningStatusMessage) => $.set({ now: message.now }),
  view: (h, model) => {
    const props = h.props
    const holding = props.holding === true
    const paused = props.paused || holding || props.startTime === undefined
    const label = props.startTime === undefined
      ? props.t('chat.deepDiving')
      : props.t('chat.deepDivingFor', {
        duration: formatRunDuration(Math.max(1000, model.now - props.startTime), props.t).map(part => part.text).join(''),
      })
    return h.div
      .class(css.running)
      .attr('data-chat-running', '')
      .attr('data-holding', holding ? '' : undefined)
      .attr('aria-hidden', holding ? 'true' : undefined)
      .onMount(IntervalTick({ value: { intervalMs: LIVE_RUN_CLOCK_INTERVAL_MS, paused } })
        .pipe(Mount.map((now: number): RunningStatusMessage => ({ _tag: 'Tick', now }))))
      .children(
        holding ? undefined : h.span.class(a11yCss.visuallyHidden).attr('role', 'status')
          .attr('aria-live', 'polite').attr('aria-atomic', 'true').children(props.t('chat.deepDiving')),
        h.span.class(css.runningDivider).attr('aria-hidden', 'true'),
        h.span.class(css.runningContent).children(
          RunningWhaleTail(h, {}),
          holding
            ? TextShimmer(h, { className: css.runningText }, label)
            : TextShimmer(h, { text: label, active: true, className: css.runningText }),
        ),
      )
  },
})
