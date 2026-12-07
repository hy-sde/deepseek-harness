/** A displayed Session's header watches its terminals and opens the ones its Agent starts. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'

/** The plugin owns tab placement; the component only ties the watch to the displayed Session. */
export interface AgentTerminalOpenerInjected {
  readonly watchAgentTerminals: () => () => void
}

/** Watch Agent terminals while the Session header is displayed. */
export const AgentTerminalOpener = Html.component({
  name: 'AgentTerminalOpener',
  props: componentProps<PropsRuntime<'conversation.session.header.actions'> & AgentTerminalOpenerInjected>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.span.style({ display: 'none' }).onMount(Watch({ config: h.props.watchAgentTerminals })),
})

const Watch = Mount.make('AgentTerminalWatch', { args: { config: Schema.Unknown } },
  (node: HTMLElement, raw: { readonly config: unknown }) => Effect.scoped(Effect.gen(function*() {
    void node
    const release = (raw.config as () => () => void)()
    yield* Effect.addFinalizer(() => Effect.sync(release))
    return Component.noop
  })))
