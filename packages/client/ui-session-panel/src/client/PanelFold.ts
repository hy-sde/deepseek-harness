/** The fold control of a Session panel list. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { FactoryComponentPropsOf } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from './slots.ts'

/** A panel row whose body folds or reveals the rest of its list. */
export const PanelFold = Html.component({
  name: 'SessionPanelFold',
  props: componentProps<FactoryComponentPropsOf<'conversation.session.panel.fold'>>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.div.attr('data-session-panel-row', 'fold').children(
    h.button.attr('type', 'button').attr('data-row-part', 'body')
      .attr('aria-expanded', h.props.expanded ? 'true' : 'false').attr('aria-label', h.props.name)
      .on('click', () => { h.props.onToggle(); return undefined })
      .children(
        h.span.attr('data-row-part', 'icon').attr('aria-hidden', 'true').children(
          h.props.expanded ? IconChevronUpOutlineRegular(h, { props: { size: 14 } }) : IconChevronDownOutlineRegular(h,
            { props: { size: 14 } }),
        ),
        h.span.attr('data-row-part', 'content').children(h.props.label),
      ),
  ),
})
