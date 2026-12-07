/** Complete system prompt as one collapsed disclosure. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import {
  DisclosureRow, IconBrowseOutlineRegular, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatNodeViewProps, ChatViewSlotProps } from '../contract/slots.ts'
import { ContextBody } from './ContextBody.ts'
import css from './ContextInjectionRow.module.css'

/** Props of one complete system prompt disclosure. */
export interface SystemPromptRowProps {
  /** Complete model-visible prompt text. */
  readonly text: string
  /** True when the prompt replaced an earlier one from this position in the history. */
  readonly update?: boolean | undefined
  /** The owning view's locale seat. */
  readonly t: ChatViewSlotProps['t']
}

/**
 * Render one complete system prompt as a collapsed disclosure whose expanded
 * body is the shared opaque context chrome.
 */
export const SystemPromptRow = Html.component({
  name: 'SystemPromptRow',
  props: componentProps<SystemPromptRowProps>(),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
}).make({
  init: () => ({ open: false }),
  update: ($, message) => message._tag === 'Toggle' ? $.set({ open: !$.model.open }) : $.model,
  view: (h, model) => DisclosureRow(h, {
    className: css.root,
    icon: IconBrowseOutlineRegular(h, { props: { size: 14 } }),
    chevronClassName: css.chevron,
    title: h.props.t(h.props.update === true ? 'message.systemPromptUpdate' : 'message.systemPrompt'),
    open: model.open,
    expandable: true,
    expandOnRowClick: true,
    onToggle: () => ({ _tag: 'Toggle' }),
  }, model.open
    ? h.div.class(css.body).attr('data-system-prompt-body', '').children(
      ContextBody(h, {
        props: {
          kind: 'opaque',
          content: [{ type: 'text', text: h.props.text }],
          source: null,
          t: h.props.t,
        },
      }),
    )
    : undefined),
})

/** System-prompt keyed Chat renderer. */
export const SystemPromptNodeView = Html.component({
  name: 'SystemPromptNodeView',
  props: componentProps<ChatNodeViewProps<'system-prompt'> & PropsRenderSlots<never>>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => SystemPromptRow(h, {
    key: 'system-prompt',
    props: { text: h.props.node.data.text, update: h.props.node.data.update === true, t: h.props.t },
  }),
})
