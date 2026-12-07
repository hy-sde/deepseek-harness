/** Recorded Turn triggers and compact manual-continuation receipts. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import {
  IconAgentPresetOutlineRegular, IconBranchOutlineRegular, IconChevronDownOutlineRegular,
  IconClockOutlineRegular, IconContextInjectionOutlineRegular, IconCordisPluginOutlineRegular,
  IconGlobeOutlineRegular, IconGoalOutlineRegular, IconPaperPlaneOutlineRegular,
  IconPlayOutlineRegular, IconQueueOutlineRegular, IconUsersOutlineRegular, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatNodeViewProps } from '../contract/slots.ts'
import { ContextBody, contextBody } from './ContextBody.ts'
import { formatMessageClock } from './message-chrome.ts'
import { turnTriggerDetails, type TurnTriggerIcon } from './turn-trigger.ts'
import css from './TurnTriggerNodeView.module.css'

/** Props of the recorded trigger row. */
export type TurnTriggerNodeViewProps = ChatNodeViewProps<'turn-trigger'> & PropsRenderSlots<never>

function triggerIcon<Msg>(h: Html.H<Msg>, icon: TurnTriggerIcon) {
  switch (icon) {
    case 'continue': return IconPlayOutlineRegular(h, { props: {} })
    case 'request': return IconContextInjectionOutlineRegular(h, { props: {} })
    case 'goal': return IconGoalOutlineRegular(h, { props: {} })
    case 'agent': return IconPaperPlaneOutlineRegular(h, { props: {} })
    case 'team': return IconAgentPresetOutlineRegular(h, { props: {} })
    case 'subagent': return IconUsersOutlineRegular(h, { props: {} })
    case 'github': return IconBranchOutlineRegular(h, { props: {} })
    case 'webhook': return IconGlobeOutlineRegular(h, { props: {} })
    case 'schedule': return IconClockOutlineRegular(h, { props: {} })
    case 'job': return IconQueueOutlineRegular(h, { props: {} })
    case 'plugin': return IconCordisPluginOutlineRegular(h, { props: {} })
  }
}

/** Render recorded trigger attribution above the whole-Turn disclosure. */
export const TurnTriggerNodeView = Html.component({
  name: 'TurnTriggerNodeView',
  props: componentProps<TurnTriggerNodeViewProps>(),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
}).make({
  init: () => ({ open: false }),
  update: ($, message) => message._tag === 'Toggle' ? $.set({ open: !$.model.open }) : $.model,
  view: (h, model) => {
    const { node, t } = h.props
    const details = turnTriggerDetails(node.data)
    const icon = triggerIcon(h, details.icon)
    const bodyId = h.id('turn-trigger-body')
    if (details.compact) {
      return h.div.class(css.continuation).attr('data-generation-continuation', '').children(
        h.span.class(css.icon).attr('aria-hidden', 'true').children(icon),
        h.span.children(t(details.title)),
      )
    }
    const date = new Date(node.data.time)
    const time = formatMessageClock(node.data.time, t)
    const resolved = contextBody('relay', { content: node.data.content, source: node.data.source, t })
    const body = resolved.rendered === 'relay'
      ? ContextBody(h, { key: 'trigger-body', props: { ...resolved.body.props, kind: resolved.body.kind } })
      : undefined
    return h.section.class(css.root).attr('data-turn-trigger', '').children(
      h.button
        .class(css.header)
        .attr('type', 'button')
        .attr('aria-expanded', model.open ? 'true' : 'false')
        .attr('aria-controls', bodyId)
        .on('click', () => ({ _tag: 'Toggle' }))
        .children(
          h.span.class(css.icon).attr('aria-hidden', 'true').children(icon),
          h.span.class(css.title).children(t(details.title)),
          h.time.class(css.time).attr('dateTime', date.toISOString()).children(time),
          IconChevronDownOutlineRegular(h, {
            props: { size: 12, className: model.open ? css.openChevron : css.chevron },
          }),
        ),
      model.open
        ? h.div.attr('id', bodyId).class(css.body).children(
          h.p.class(css.explanation).children(t('message.trigger.explanation')),
          h.div.class(css.content).children(body),
        )
        : undefined,
    )
  },
})
