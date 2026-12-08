// Test-only native mount harness for ui-conversation specs.
import { BrowserHost } from '@effect/ui/html'
import { Effect, Scope } from 'effect'
import * as AtomRegistry from 'effect/reactivity/AtomRegistry'

/** Wait for native rendering, commands and controlled-property restoration. */
export function settle(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<undefined>()
  setTimeout(() => { resolve(undefined) }, 30)
  return promise
}

/** One mounted native component and its DOM container. */
export interface NativeMount {
  readonly container: HTMLDivElement
  readonly root: { model(): unknown; send(message: unknown): void; setProps(props: unknown): void }
  dispose(): Promise<void>
}

/**
 * Mount a native component with an owned AtomRegistry and Scope.
 * @param component - the component value.
 * @param props - its props.
 * @returns the container and updates face.
 */
export async function mountNative(component: unknown, props: Record<string, unknown>): Promise<NativeMount> {
  const container = document.createElement('div')
  document.body.append(container)
  const scope = Scope.makeUnsafe()
  let root: NativeMount['root'] | undefined
  void Effect.runFork(
    Effect.provideService(
      Effect.gen(function*() {
        root = yield* BrowserHost.mountEffect(component as never, props as never, container) as
          Effect.Effect<NativeMount['root'], never, Scope.Scope>
        yield* Effect.never
      }),
      Scope.Scope,
      scope,
    ).pipe(Effect.provide(AtomRegistry.layer)),
  )
  await settle()
  if (root === undefined) throw new Error('native mount produced no root')
  const mounted = root
  return {
    container,
    root: mounted,
    dispose: async () => {
      container.remove()
      container.remove()
    },
  }
}

/** Let the scheduler run one turn inside a mount effect. */
