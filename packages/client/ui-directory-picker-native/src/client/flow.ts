/**
 * The native picking occupant (package-internal; the `./client` surface
 * exposes only the Loader exports).
 */
import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'

/** Injected face: the native chooser call the flow drives (bound in apply's closure). */
export interface NativeFlowInjected {
  /** Open the local desktop or Host single-directory chooser. */
  pick: () => Promise<string | null>
}

/** Props of the renderless flow occupant. */
export type NativeDirectoryFlowProps = ComposedProps<
  'conversation.hero.workspace.directoryFlow', string, never, undefined, NativeFlowInjected
>

const Message = UiSchema.TaggedEnum({
  Picked: { path: Schema.String },
  Cancelled: {},
  Failed: { message: Schema.String },
})

/**
 * Renderless flow occupant: each rising `open` edge runs exactly one pick and
 * reports exactly one outcome. The keyed Subscription lives only while the
 * owner asks for a pick, so re-renders and an adoption keeping `open` true
 * while `busy` never launch a second chooser; withdrawing `open` re-arms the
 * next request.
 */
export const NativeDirectoryFlow = Html.component({
  name: 'NativeDirectoryFlow',
  props: componentProps<NativeDirectoryFlowProps>(),
  model: Schema.Null,
  message: Message,
}).make({
  init: () => null,
  update: ($, message) => {
    if (message._tag === 'Picked') $.props.onPicked(message.path)
    else if (message._tag === 'Cancelled') $.props.onCancel()
    else $.props.onError(message.message)
    return $.model
  },
  subscriptions: ({ props }) => props.open
    ? [Subscription.make('pick', Stream.fromEffect(Effect.match(Effect.tryPromise(() => props.pick()), {
      onFailure: (error): typeof Message.Type => Message.Failed({ message: error instanceof Error ? error.message : String(error) }),
      onSuccess: (path): typeof Message.Type => path === null ? Message.Cancelled() : Message.Picked({ path }),
    })))]
    : [],
  view: h => h.span.attr('hidden', ''),
})
