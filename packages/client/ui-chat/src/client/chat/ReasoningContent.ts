/** Official reasoning content and its default Body Slot adapter. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import {
  MarkdownText, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { FactoryComponentPropsOf, PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { markdownLabels } from '../markdown-labels.ts'

/**
 * Render compact reasoning with caller-supplied labels or Chat's defaults.
 * Supplied labels are used unchanged; only their omission derives defaults.
 */
export const ReasoningContent = Html.component({
  name: 'ReasoningContent',
  props: componentProps<FactoryComponentPropsOf<'conversation.chat.reasoning.content'>>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => MarkdownText(h, {
    props: {
      text: h.props.text,
      streaming: h.props.running,
      labels: h.props.labels ?? markdownLabels(h.props.t),
      variant: 'compact',
    },
  }),
})

/** Props of the standard reasoning Body occupant. */
export type DefaultReasoningBodyProps = PropsRuntime<'conversation.chat.reasoning.body'> & PropsRenderFactories & PropsRenderSlots<never>

/** Render the default Body through the same Factory available to third-party wrappers. */
export const DefaultReasoningBody = Html.component({
  name: 'DefaultReasoningBody',
  props: componentProps<DefaultReasoningBodyProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.props.renderFactorySlot(h, 'conversation.chat.reasoning.content', {
    text: h.props.text,
    running: h.props.running,
  }),
})
