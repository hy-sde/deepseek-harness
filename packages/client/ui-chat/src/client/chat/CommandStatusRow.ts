/** Running or settled command status with optional multiline details. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import {
  DisclosureRow, IconApiOutlineRegular, TextShimmer, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatViewSlotProps } from '../contract/slots.ts'
import css from './CommandStatusRow.module.css'
import a11yCss from './accessibility.module.css'

/** Settled or running state reported by the owning command card. */
export type CommandStatusRowState = 'running' | 'ok' | 'error'

/** Props of one command status row. */
export interface CommandStatusRowProps {
  /** Localized command title. */
  readonly title: string
  /** Lifecycle state; `running` animates the header. */
  readonly state: CommandStatusRowState
  /** One-line summary shown beside the title. */
  readonly summary: string
  /** Multiline details revealed by the disclosure; absent when the command has none. */
  readonly body: string | null
  /** The owning view's locale seat. */
  readonly t: ChatViewSlotProps['t']
}

/** Message the row's disclosure reports. */
export interface CommandStatusRowMessage {
  readonly _tag: 'Toggle'
}

/**
 * Render a running or settled status with optional multiline details.
 */
export const CommandStatusRow = Html.component({
  name: 'CommandStatusRow',
  props: componentProps<CommandStatusRowProps>(),
  model: Schema.Struct({ expanded: Schema.Boolean }),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
}).make({
  init: () => ({ expanded: false }),
  update: ($, message) => message._tag === 'Toggle' ? $.set({ expanded: !$.model.expanded }) : $.model,
  view: (h, model) => {
    const props = h.props
    const running = props.state === 'running'
    const expandable = props.body !== null
    const open = model.expanded && props.body !== null
    return h.div.class(css.root).attr('data-variant', 'others').attr('data-state', props.state).children(
      running ? h.span.class(a11yCss.visuallyHidden).children(props.t('row.running')) : undefined,
      props.state === 'error' ? h.span.class(a11yCss.visuallyHidden).children(props.t('row.failed')) : undefined,
      DisclosureRow(h, {
        title: props.title,
        open,
        expandable,
        running,
        expandOnRowClick: true,
        keepContentWhenOpen: true,
        leadingClassName: css.leading,
        titleClassName: css.title,
        icon: IconApiOutlineRegular(h, { props: { size: 14 } }),
        onToggle: () => ({ _tag: 'Toggle' }),
        collapsedContent: [
          h.span.class(css.separator).attr('data-shimmer-decoration', '').attr('aria-hidden', 'true'),
          h.span.class(css.summary).attr('data-error', props.state === 'error' ? 'true' : undefined).children(
            TextShimmer(h, { text: props.summary, active: running }),
          ),
        ],
      }, open
        ? h.pre.class(css.body).attr('data-error', props.state === 'error' ? 'true' : undefined).children(props.body ?? '')
        : undefined),
    )
  },
})
