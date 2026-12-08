/** Native component mount harness for attachment specs that render body portals. */
import { BrowserHost } from '@effect/ui/html'
import { Effect, Exit, Scope } from 'effect'
import { AtomRegistry } from 'effect/reactivity'

/** Root returned by `BrowserHost.mountEffect` for the untyped component parameter below. */
interface MountedRoot {
  setProps(props: unknown): void
  send(message: unknown): void
}

/** One live native mount. */
export interface NativeMount {
  /** The mount container; body, so portaled content shares the delegated event root. */
  readonly container: HTMLElement
  /** Replace data props without remounting. */
  setProps(props: Record<string, unknown>): void
  /** Deliver one message to the mounted root. */
  send(message: unknown): void
  /** Unmount and release the AtomRegistry. */
  dispose(): void
}

let sequence = 0

/**
 * Mount one native component into the document body.
 *
 * Portaled views (the image lightbox) move outside a detached container, and
 * the host delegates events from its own container, so specs that click into
 * a portal must mount at the body. Distinct keys keep the generated element
 * ids apart when a spec holds several mounts.
 * @param component - native component definition.
 * @param props - mount-time data props.
 * @param container - element the host delegates events from; body by default.
 * @returns the live mount.
 */
export function mountNative(
  component: Parameters<typeof BrowserHost.mountEffect>[0],
  props: Record<string, unknown>,
  container: HTMLElement = document.body,
): NativeMount {
  sequence += 1
  const scope = Scope.makeUnsafe()
  const registry = AtomRegistry.make()
  const mounted = BrowserHost.mountEffect(component, props as never, container, {
    head: false, key: `ui-attachment-spec-${String(sequence)}`,
  }) as Effect.Effect<MountedRoot, never, Scope.Scope>
  const root = Effect.runSync(
    Effect.provideService(
      Effect.provideService(mounted, AtomRegistry.AtomRegistry, registry),
      Scope.Scope,
      scope,
    ),
  )
  return {
    container,
    setProps: (next) =>{  root.setProps(next) },
    send: (message) => { root.send(message) },
    dispose() {
      const close = Scope.closeUnsafe(scope, Exit.void)
      if (close !== undefined) Effect.runSync(close)
      registry.dispose()
    },
  }
}
