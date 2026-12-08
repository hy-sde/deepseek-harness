/** Native component mount harness for Chat specs. */
import { BrowserHost } from '@effect/ui/html'
import { Effect, Exit, Scope } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import { SnapshotAtoms, type ObservableSnapshot } from '@deepseek-ai/dsh-client-store'

/** Root returned by `BrowserHost.mountEffect` for the untyped component parameter below. */
interface MountedRoot {
  setProps(props: unknown): void
  send(message: unknown): void
  model(): unknown
}

/** One live native mount. */
export interface NativeMount {
  /** Mount container; its subtree is the component's output. */
  readonly container: HTMLDivElement
  /** Replace data props without remounting. */
  setProps(props: Record<string, unknown>): void
  /** Deliver one message to the mounted root. */
  send(message: unknown): void
  /** Read the root's current model. */
  model(): unknown
  /** Unmount and release the AtomRegistry. */
  dispose(): void
}

/**
 * Mount one native component with a scoped AtomRegistry.
 * @param component - native component definition.
 * @param props - mount-time data props.
 * @returns the live mount.
 */
export function mountNative(
  component: Parameters<typeof BrowserHost.mountEffect>[0],
  props: Record<string, unknown>,
): NativeMount {
  const container = document.createElement('div')
  document.body.append(container)
  const scope = Scope.makeUnsafe()
  const registry = AtomRegistry.make()
  const mounted = BrowserHost.mountEffect(component, props, container, {
    head: false, key: 'native-spec',
  }) as Effect.Effect<MountedRoot, never, Scope.Scope>
  const root = Effect.runSync(
    Effect.provideService(
      Effect.provideService(mounted, AtomRegistry.AtomRegistry, registry),
      Scope.Scope,
      scope,
    ),
  )
  let current = props
  return {
    container,
    setProps(next) {
      current = { ...current, ...next }
      root.setProps(current)
    },
    send: (message) => { root.send(message) },
    model: () => root.model(),
    dispose() {
      const close = Scope.closeUnsafe(scope, Exit.void)
      if (close !== undefined) Effect.runSync(close)
      registry.dispose()
      container.remove()
    },
  }
}

/** Bind host observables into the atoms a native component reads. */
export function bindSources(sources: Record<string, ObservableSnapshot<unknown>>): Record<string, unknown> {
  const atoms = new SnapshotAtoms()
  return Object.fromEntries(Object.entries(sources).map(([name, source]) => [name, atoms.of(source)]))
}

/** Let native render, commands, and timers settle. */
export function settle(ms = 40): Promise<void> {
  return new Promise(resolve => setTimeout(() => { resolve(undefined) }, ms))
}

/** Dispatch a bubbling click on one element. */
export function click(element: Element | null | undefined): void {
  element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

/** Copy all text the container renders. */
export function text(container: HTMLElement): string {
  return container.textContent ?? ''
}
