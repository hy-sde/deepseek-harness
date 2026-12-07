/** Chat's language layers for Markdown fences: display math and unified-diff rows. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { FenceCodeBlock, FenceMathBlock, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { HocShare, PropsLocale, PropsRuntime, SlotMap } from '@deepseek-ai/dsh-client-ui-slots'
import { markdownLabels } from '../markdown-labels.ts'

/** Props of the math layer: the fence and the next inner content. */
export type MathFenceLayerProps = PropsRuntime<'conversation.chat.markdown.fence'>
  & HocShare<SlotMap['conversation.chat.markdown.fence']>

/** Props of the diff layer: the fence and the Chat locale seat. */
export type DiffFenceLayerProps = PropsRuntime<'conversation.chat.markdown.fence'> & PropsLocale<'chat'>

/**
 * Show a `math` fence as display TeX once its document settles; while it
 * streams, the inner code block shows the source so a partial formula never
 * renders as an error.
 */
export const MathFenceLayer = Html.component({
  name: 'MathFenceLayer',
  props: componentProps<MathFenceLayerProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.span.style({ display: 'contents' }).children(
    h.props.streaming ? h.props.children : FenceMathBlock(h, { code: h.props.code }),
  ),
})

/** Show a `diff` or `patch` fence as unified-diff rows in place of the inner code block. */
export const DiffFenceLayer = Html.component({
  name: 'DiffFenceLayer',
  props: componentProps<DiffFenceLayerProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => FenceCodeBlock(h, {
    lang: h.props.lang,
    code: h.props.code,
    streaming: h.props.streaming,
    labels: markdownLabels(h.props.t).code,
    diff: true,
  }),
})
