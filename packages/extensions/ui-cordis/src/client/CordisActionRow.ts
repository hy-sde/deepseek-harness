/** Localized cards for `cordis_stop` and `cordis_undefine`. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import {
  componentProps, IconInspectOutlineRegular, IconStopFillRegular, IconTrashOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import { cordisActionCard } from './card-model.ts'
import css from './CordisRunRow.module.css'
import { CordisPreparingRow } from './CordisPreparingRow.ts'

/** Full action-card props composed by the keyed Tool slot. */
export type CordisActionRowProps =
  ComposedProps<'tool.call.toolview', string, never, undefined, object, never, 'cordis'>

/** Render one Stop or Remove call with Cordis-owned localized copy. */
export const CordisActionRow = Html.component({
  name: 'CordisActionRow',
  props: componentProps<CordisActionRowProps>(),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: (h) => {
    const { toolName, t } = h.props
    const remove = toolName === 'cordis_undefine'
    const props = h.props
    if (props.phase === 'preparing') {
      return CordisPreparingRow(h, {
        toolName,
        t,
        icon: target => remove
          ? IconTrashOutlineRegular(target, { props: { size: 14 } })
          : IconStopFillRegular(target, { props: { size: 14 } }),
        title: t(remove ? 'row.removeTitle' : 'row.stopTitle'),
        className: css.card,
        rowClassName: css.row,
        titleClassName: css.title,
      })
    }
    const card = cordisActionCard(props.block)
    const summary = card.errorSummary ?? card.pluginId ?? props.callId
    return h.div.class(css.card).attr('data-tool', toolName).attr('data-state', card.state).children(
      h.div.class(css.row).children(
        h.span.class(css.icon).children(remove
          ? IconTrashOutlineRegular(h, { props: { size: 14 } })
          : IconStopFillRegular(h, { props: { size: 14 } })),
        h.span.class(css.title).children(t(remove ? 'row.removeTitle' : 'row.stopTitle')),
        h.span.class(css.separator).attr('aria-hidden', 'true'),
        h.span.class(card.errorSummary === null ? css.summary : css.error).children(summary),
        props.inspect === undefined
          ? null
          : h.button.attr('type', 'button').class(css.inspect).attr('aria-label', t('action.inspect'))
            .on('click', () => { props.inspect?.() })
            .children(IconInspectOutlineRegular(h, {})),
      ),
      card.output !== null ? h.pre.class(css.output).children(card.output) : null,
    )
  },
})
