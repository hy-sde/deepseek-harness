/** The details of one Session panel row, shown in the row's HoverCard. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { IconClockOutlineRegular, IconDatabaseOutlineRegular, StateDot, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { FactoryComponentPropsOf } from '@deepseek-ai/dsh-client-ui-slots'
import type { PanelDetailsFact } from './slots.ts'
import css from './PanelDetails.module.css'

/** A row's hover-card body: title, lines, state and measures. */
export const PanelDetails = Html.component({
  name: 'SessionPanelDetails',
  props: componentProps<FactoryComponentPropsOf<'conversation.session.panel.details'>>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { title, lines = [], status, facts = [] } = h.props
    return h.div.class(css.details).attr('data-session-panel-details', '').children(
      title === undefined ? null : h.div.class(css.title).children(title),
      ...lines.map((line, index) => h.div.key(String(index)).class(css.line).children(line)),
      status === undefined ? null : h.div.class(css.status).children(StateDot(h, { props: { state: status.state } }),
        h.span.children(status.label)),
      facts.length === 0 ? null : h.div.class(css.facts).children(...facts.map((fact: PanelDetailsFact) => h.span.key(fact.kind).class(css.fact).attr('data-fact', fact.kind).children(
        h.span.class(css.factIcon).attr('aria-hidden', 'true').children(
          fact.kind === 'tokens' ? IconDatabaseOutlineRegular(h, { props: {} }) : IconClockOutlineRegular(h, { props: {} }),
        ),
        fact.label,
      ))),
    )
  },
})
