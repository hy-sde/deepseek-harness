/** Read-only replacement for the composer of a subagent that takes no follow-ups. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRenderFactories, PropsRuntime, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { NS } from './locales.ts'
import css from './SubagentReadOnlyComposer.module.css'

/** Why a catalog-addressed conversation cannot accept human input. */
export interface SubagentReadOnlyMatch {
  reason: 'one-shot' | 'unknown'
}

/** Full chain props after the read-only subagent selector accepts the owner currency. */
export type SubagentReadOnlyComposerProps =
  PropsRuntime<'conversation.composer'> & PropsRenderSlots<never> & PropsRenderFactories

  & { matched: SubagentReadOnlyMatch }
  & PropsLocale<typeof NS>

/**
 * Explain why the normal composer is unavailable for an addressed child.
 * @returns A read-only composer replacement.
 */
export const SubagentReadOnlyComposer = Html.component({
  name: 'SubagentReadOnlyComposer',
  props: componentProps<SubagentReadOnlyComposerProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const oneShot = h.props.matched.reason === 'one-shot'
    return h.div.class(css.frame).attr('role', 'status').children(
      h.strong.children(h.props.t(oneShot ? 'readonly.oneShot.title' : 'readonly.title')),
      h.span.children(h.props.t(oneShot ? 'readonly.oneShot.body' : 'readonly.unknown.body')),
    )
  },
})
