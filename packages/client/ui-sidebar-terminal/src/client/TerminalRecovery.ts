/** A Session header lifetime restores retained Host terminals without saving sidebar layout. */
import { Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'



/** The plugin coordinates recovery; the component owns only an error notice. */
export interface TerminalRecoveryInjected {
  readonly restore: () => Promise<void>
}

const RecoveryMessage = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Failed'), message: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('Retry') }),
])

/** Restore terminals when a Session is displayed, with a retry action on failure. */
export const TerminalRecovery = Html.component({
  name: 'TerminalRecovery',
  props: componentProps<PropsRuntime<'conversation.session.header.actions'> & PropsLocale<'sidebarTerminal'> & TerminalRecoveryInjected>(),
  model: componentProps<{ error: string | undefined }>(),
  message: RecoveryMessage,
}).make({
  init: () => ({ error: undefined }),
  update: (_$, message) => message._tag === 'Retry'
    ? { error: undefined }
    : { error: message.message },
  view: (h, model) => model.error === undefined
    ? h.span.style({ display: 'none' }).onMount(Restore({ config: h.props.restore }))
    : h.button.attr('type', 'button').attr('title', h.props.t('recoveryFailed', { message: model.error }))
      .on('click', () => ({ _tag: 'Retry' as const })).children(h.props.t('retryRecovery')),
})

const Restore = Mount.makeStream('TerminalRecoveryRestore', { args: { config: Schema.Unknown } },
  (node: HTMLElement, raw: { readonly config: unknown }, changes: Stream.Stream<{ readonly config: unknown }>) =>
    Stream.callback<typeof RecoveryMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
      void node
      let current = raw
      let attempt = 0
      const start = (): void => {
        const id = ++attempt
        void (current.config as () => Promise<void>)().catch((error: unknown) => {
          if (id === attempt) Queue.offerUnsafe(queue, { _tag: 'Failed' as const, message: error instanceof Error ? error.message : String(error) })
        })
      }
      start()
      yield* Stream.runForEach(changes, next => Effect.sync(() => {
        const replaced = next.config !== current.config
        current = next
        if (replaced) start()
      }))
    }))))
