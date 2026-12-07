import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'

export const ActionMessage = UiSchema.TaggedEnum({ Run: { run: componentProps<() => void>() } })
export const run = (action: () => void): typeof ActionMessage.Type => ActionMessage.Run({ run: action })
export const ActionCommand = Command.make('Files.Action', { args: { run: componentProps<() => void>() } }, ({ run }) => Effect.sync(() => { run(); return Component.noop }))

/** Each drawing owns its registration, including replacements of the same DOM node. */
export const Drawn = Mount.make('Files.Drawn', { args: { key: Schema.String, register: componentProps<(element: HTMLElement) => () => void>() } }, (element: HTMLElement, initial, changes) => Effect.gen(function* () {
  let current = initial
  let release = current.register(element)
  yield* Effect.addFinalizer(() => Effect.sync(() => { release() }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.key !== current.key) { release(); release = next.register(element) }
    current = next
  }))
  return Component.noop
}))

export function lifetime(name: string, keys: readonly (string | number | boolean | null)[], acquire: () => () => void) {
  return Subscription.make(name, keys, () => Stream.fromEffect(
    Effect.acquireRelease(Effect.sync(acquire), release => Effect.sync(release))
      .pipe(Effect.andThen(Effect.never), Effect.scoped),
  ))
}
