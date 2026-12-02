/**
 * Effect UI port of the settled Turn process disclosure, mirroring the React
 * {@link ./TurnProcessNodeView.tsx | TurnProcessNodeView}: one disabled-when
 * non-collapsible button with the elapsed-time label and chevron.
 *
 * Differences from React (documented for M6): the shared Turn-process owner
 * state (`turnProcess`) arrives as plain owner props with the same `setOpen`
 * face; the click keeps calling it through the owner's dispatch. The label,
 * duration parts, and announcements are pure functions re-exported from the
 * React module's helpers, so both twins stay in lockstep.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { ChatNodeViewProps, TurnProcessOwnerProps } from '../contract/slots.ts'
import { turnProcessAlwaysOpen } from '../contract/turn-process.ts'
import { formatRunDuration } from './message-chrome.ts'
import a11yCss from './accessibility.module.css'
import css from './TurnProcessNodeView.module.css'

const CHEVRON_DOWN_ID = 'dsw-icon-chevron-down-outline-regular'

/** Props the Effect mount binds for the Turn-process row. */
export interface TurnProcessNodeViewEffectProps {
  readonly node: ChatNodeViewProps<'turn-process'>['node']
  readonly turnProcess: TurnProcessOwnerProps | undefined
  /** Locale reader. */
  readonly t: (key: string) => string
}

export const TurnProcessNodeViewEffect = Html.component({
  name: 'TurnProcessNodeView',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    node: Schema.Unknown,
    turnProcess: Schema.optional(Schema.Unknown),
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props as unknown as TurnProcessNodeViewEffectProps
    const node = props.node as ChatNodeViewProps<'turn-process'>['node']
    const turnProcess = props.turnProcess
    if (turnProcess === undefined) throw new Error('turn-process node requires Turn process owner state')
    const open = !turnProcess.foldable || turnProcess.open
    const turn = node.location.kind === 'turn' || node.location.kind === 'step'
      ? node.location.turn
      : undefined
    if (turn?.status !== 'closed') return h.el('span').attr('class', '')
    const canCollapse = turnProcess.foldable && turnProcess.hasContent && !turnProcessAlwaysOpen(node)
    const reason = turn.end?.data.reason.kind
    const stopped = reason === 'aborted' || reason === 'interrupted'
    const elapsedMs = turn.start === undefined || turn.end === undefined ? undefined
      : Math.max(1000, turn.end.time - turn.start.time)
    const duration = elapsedMs === undefined || stopped || reason === 'error' ? undefined
      : formatRunDuration(elapsedMs, props.t)
    // Other end reasons retain elapsed time; only stops and failure replace it.
    const label = stopped ? props.t('message.stopped')
      : reason === 'error' ? props.t('message.turnProcess.failed')
        : duration === undefined ? props.t('message.turnProcess.worked')
          : props.t('message.turnProcess.took')
    const announcement = stopped ? props.t('message.stopped')
      : reason === 'error' ? props.t('message.turnProcess.failed')
        : props.t('message.turnProcess.worked')
    return h.div
      .children(
        h.span
          .class(a11yCss.visuallyHidden)
          .attr('role', 'status')
          .attr('aria-live', 'polite')
          .attr('aria-atomic', 'true')
          .children(announcement),
        h.button
          .class(css.root)
          .attr('type', 'button')
          .attr('data-open', open ? 'true' : undefined)
          .attr('data-turn-process', String(node.data.turn))
          .attr('data-turn-process-messages', String(node.data.messageCount))
          .attr('data-turn-process-tool-calls', String(node.data.toolCallCount))
          .attr('data-turn-process-subagents', String(node.data.subagentCount))
          .attr('disabled', !canCollapse ? 'true' : undefined)
          .attr('aria-expanded', turnProcess.hasContent ? (open ? 'true' : 'false') : undefined)
          .on('click', () => {
            turnProcess.setOpen(!open)
            return undefined
          })
          .children(
            h.span
              .class(css.label)
              .children(
                label,
                ...(duration ?? []).map(part =>
                  h.span.class(part.numeric ? css.durationNumber : '').children(part.text),
                ),
              ),
            canCollapse
              ? h.svg
                .class(css.chevron)
                .attr('data-icon', CHEVRON_DOWN_ID)
                .attr('aria-hidden', 'true')
                .attr('width', '14')
                .attr('height', '14')
                .children(h.use.attr('href', `#${CHEVRON_DOWN_ID}`))
              : undefined,
          ),
      )
  },
})
