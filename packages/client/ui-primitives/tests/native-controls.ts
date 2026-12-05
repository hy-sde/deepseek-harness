import { Effect } from 'effect'
import type { Scope } from 'effect'

/** Let native rendering, commands and controlled-property restoration settle. */
export const settle = Effect.promise(() => {
  const { promise, resolve } = Promise.withResolvers<void>()
  setTimeout(resolve, 30)
  return promise
})

/** Run a native DOM scenario with scoped mount and container ownership. */
export function nativeDOM(run: (container: HTMLDivElement) => Effect.Effect<void, never, Scope.Scope>): Promise<void> {
  return Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const container = yield* Effect.acquireRelease(
      Effect.sync(() => document.body.appendChild(document.createElement('div'))),
      node => Effect.sync(() => { node.remove() }),
    )
    yield* run(container)
  })))
}
