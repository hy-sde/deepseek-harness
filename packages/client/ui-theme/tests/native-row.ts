import { BrowserHost } from '@effect/ui/html'
import { Effect, Exit, Scope } from 'effect'
import { AtomRegistry } from 'effect/reactivity'

/** Root returned by `BrowserHost.mountEffect` for the untyped component parameter below. */
interface MountedRoot {
  setProps(props: unknown): void
}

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
  const registry = AtomRegistry.make()
  const mounted = BrowserHost.mountEffect(component as never, props as never, container, {
    key: String(Math.random()),
  }) as Effect.Effect<MountedRoot, never, Scope.Scope>
  return Effect.runPromise(mounted.pipe(
    Scope.provide(scope),
    Effect.provideService(AtomRegistry.AtomRegistry, registry),
  )).then(root => ({
    ...root,
    dispose: async () => {
      await Effect.runPromise(Scope.close(scope, Exit.void))
      registry.dispose()
    },
  }))
}
