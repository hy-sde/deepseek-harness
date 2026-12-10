// Test-only native mount harness: real BrowserHost, owned Scope and AtomRegistry.
import { BrowserHost } from '@effect/ui/html'
import { Effect, Exit, Scope } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'

/** Wait for native rendering, commands, and controlled-property restoration. */
export function settle(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<undefined>()
  setTimeout(() => { resolve(undefined) }, 30)
  return promise
}

/** One mounted native component. */
export interface NativeMount<Props extends object = Record<string, unknown>> {
  readonly container: HTMLDivElement
  model(): unknown
  send(message: unknown): void
  setProps(props: Props): void
  dispose(): Promise<void>
}

/**
 * Whether a value is an observable snapshot source rather than a native Atom.
 * The two capabilities decide: a native Atom exposes `read` and no
 * `getSnapshot`, while a source may carry any other member beside the pair,
 * such as the Chat node collections' own `read` reader.
 */
function isSource(value: unknown): value is ObservableSnapshot<unknown> {
  if (typeof value !== 'object' || value === null) return false
  return 'getSnapshot' in value && 'subscribe' in value && typeof value.getSnapshot === 'function'
    && typeof value.subscribe === 'function'
}

/**
 * Bind observable `sources`/`keyedSources`/`store` props to renderer atoms.
 * @param props - caller-supplied props.
 * @param atoms - mount-owned source cache.
 * @returns props safe for a native component.
 */
function bindProps(props: object, atoms: SnapshotAtoms): object {
  const bind = (value: unknown): unknown => isSource(value) ? atoms.of(value) : value
  const bound: Record<string, unknown> = { ...props }
  if ('sources' in props && typeof props.sources === 'object' && props.sources !== null) {
    bound.sources = Object.fromEntries(Object.entries(props.sources).map(([name, value]) => [name, bind(value)]))
  }
  if ('keyedSources' in props && typeof props.keyedSources === 'object' && props.keyedSources !== null) {
    bound.keyedSources = Object.fromEntries(Object.entries(props.keyedSources).map(([name, resolver]) => [name,
      typeof resolver === 'function'
        ? (key: string, member?: string) => {
          const source = (resolver as (key: string, member?: string) => unknown)(key, member)
          return source === undefined ? atoms.of({ getSnapshot: () => undefined, subscribe: () => () => {} }) : bind(source)
        }
        : bind(resolver)]))
  }
  if ('store' in props) bound.store = bind(props.store)
  return bound
}

/**
 * Mount a native component with its own scope and AtomRegistry.
 * @param component - component value.
 * @param props - data props; observable source props are bound to atoms.
 * @returns the mount handle.
 */
export async function mountNative<Props extends object>(component: unknown, props: Props): Promise<NativeMount<Props>> {
  const container = document.createElement('div')
  document.body.append(container)
  const scope = Scope.makeUnsafe()
  const registry = AtomRegistry.make()
  const atoms = new SnapshotAtoms()
  let root!: { setProps(props: Props): void; model(): unknown; send(message: unknown): void }
  const program = Effect.gen(function*() {
    root = yield* BrowserHost.mountEffect(component as never, bindProps(props, atoms) as never, container, { head: false, key: 'component' })
    return undefined
  }) as Effect.Effect<void, never, Scope.Scope>
  Effect.runSync(Effect.provideService(program, Scope.Scope, scope).pipe(Effect.provideService(AtomRegistry.AtomRegistry, registry)))
  await settle()
  return {
    container,
    model: () => root.model(),
    send: (message) =>{  root.send(message) },
    setProps: (next) => { root.setProps(bindProps(next, atoms) as Props) },
    async dispose() {
      const close = Scope.closeUnsafe(scope, Exit.void)
      if (close !== undefined) Effect.runSync(close)
      registry.dispose()
      container.remove()
      await settle()
    },
  }
}
