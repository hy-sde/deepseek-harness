import { BrowserHost } from '@effect/ui/html'
import { Effect, Exit, Scope } from 'effect'
import { AtomRegistry } from 'effect/reactivity'

/** Let native rendering, commands and property restoration settle. */
export const settle = Effect.promise(() => {
  const { promise, resolve } = Promise.withResolvers<undefined>()
  setTimeout(() => { resolve(undefined) }, 30)
  return promise
})

/** Run a native DOM scenario with a fresh container removed afterwards. */
export function nativeDOM(run: (container: HTMLDivElement) => Effect.Effect<void>): Promise<void> {
  return Effect.runPromise(Effect.gen(function*() {
    const container = document.body.appendChild(document.createElement('div'))
    try {
      yield* run(container)
    } finally {
      container.remove()
    }
  }))
}

/** Mount one component in a test container and return its root handle. */
export function mount<Props extends object>(component: unknown, props: Props, container: HTMLElement) {
  const scope = Effect.runSync(Scope.make())
  return Effect.runPromise(BrowserHost.mountEffect(component as never, props as never, container, { key: String(Math.random()) }).pipe(
    Scope.provide(scope),
    Effect.provide(AtomRegistry.layer),
  )).then(root => ({ ...root, dispose: async () => { await Effect.runPromise(Scope.close(scope, Exit.void)) } }))
}
