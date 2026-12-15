/** Settled Turn duration and process disclosure above its content. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import { IconChevronDownOutlineRegular, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatNodeViewProps } from '../contract/slots.ts'
import { turnProcessAlwaysOpen } from '../contract/turn-process.ts'
import { formatRunDuration } from './message-chrome.ts'
import a11yCss from './accessibility.module.css'
import css from './TurnProcessNodeView.module.css'

/** Render the settled Turn process row. */
export const TurnProcessNodeView = Html.component({
  name: 'TurnProcessNodeView',
  props: componentProps<ChatNodeViewProps<'turn-process'> & PropsRenderSlots<never>>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const { node, turnProcess, t } = h.props
    if (turnProcess === undefined) throw new Error('turn-process node requires Turn process owner state')
    const open = !turnProcess.foldable || turnProcess.open
    const turn = node.location.kind === 'turn' || node.location.kind === 'step' ? node.location.turn : undefined
    if (turn?.status !== 'closed') return h.span.attr('hidden', '')
    const canCollapse = turnProcess.foldable && turnProcess.hasContent && !turnProcessAlwaysOpen(node)
    const reason = turn.end?.data.reason.kind
    const stopped = reason === 'aborted' || reason === 'interrupted'
    const elapsedMs = turn.start === undefined || turn.end === undefined ? undefined
      : Math.max(1000, turn.end.time - turn.start.time)
    const duration = elapsedMs === undefined || stopped || reason === 'error' ? undefined
      : formatRunDuration(elapsedMs, t)
    // Other end reasons retain elapsed time; only stops and failure replace it.
    let label: string
    if (stopped) label = t('message.stopped')
    else if (reason === 'error') label = t('message.turnProcess.failed')
    else if (duration === undefined) label = t('message.turnProcess.worked')
    else label = t('message.turnProcess.took')
    let announcement: string
    if (stopped) announcement = t('message.stopped')
    else if (reason === 'error') announcement = t('message.turnProcess.failed')
    else announcement = t('message.turnProcess.worked')
    let ariaExpanded: 'true' | 'false' | undefined
    if (turnProcess.hasContent) ariaExpanded = open ? 'true' : 'false'
    return h.span.style({ display: 'contents' }).children(
      h.span.class(a11yCss.visuallyHidden).attr('role', 'status').attr('aria-live', 'polite')
        .attr('aria-atomic', 'true').children(announcement),
      h.button
        .class(css.root)
        .attr('type', 'button')
        .attr('data-open', open ? 'true' : undefined)
        .attr('data-turn-process', String(node.data.turn))
        .attr('data-turn-process-messages', String(node.data.messageCount))
        .attr('data-turn-process-tool-calls', String(node.data.toolCallCount))
        .attr('data-turn-process-subagents', String(node.data.subagentCount))
        .attr('disabled', canCollapse ? undefined : 'true')
        .attr('aria-expanded', ariaExpanded)
        .on('click', () => {
          turnProcess.setOpen(!open)
          return undefined
        })
        .children(
          h.span.class(css.label).children(
            label,
            ...(duration ?? []).map(part => h.span.class(part.numeric ? css.durationNumber : '').children(part.text)),
          ),
          canCollapse
            ? IconChevronDownOutlineRegular(h, { props: { className: css.chevron } })
            : undefined,
        ),
    )
  },
})
