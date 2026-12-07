// @vitest-environment jsdom
/** Native component mount harness for this package's specs. */
import { Effect, Exit, Scope } from 'effect'
import { BrowserHost } from '@effect/ui/html'
import { Atom, AtomRegistry } from 'effect/reactivity'

// jsdom omits these browser APIs; components observe layout without requiring a real engine.
if (!('ResizeObserver' in globalThis)) {
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe(): void { }
    unobserve(): void { }
    disconnect(): void { }
  }
}
if (!('scrollIntoView' in Element.prototype)) {
  ;(Element.prototype as { scrollIntoView?: () => void }).scrollIntoView = () => { }
}

/** One mounted native component and the registry that evaluates its reads. */
export interface NativeMount {
  readonly container: HTMLDivElement
  readonly root: HTMLElement
  readonly registry: AtomRegistry.AtomRegistry
  readonly dispose: () => Promise<void>
}

/** A writable atom exposed as a component source. */
export interface TestSource<T> {
  readonly atom: Atom.Atom<T>
  set(value: T): void
}

/**
 * Mount a native component in jsdom with its own AtomRegistry and scope.
 * @param component - Component definition to mount.
 * @param props - Opaque props payload; the component's schema owns validation.
 * @param key - Mount identity for repeated mounts in one document.
 * @returns the mounted root, registry, and idempotent disposal.
 */
export async function mountNative(
  component: unknown,
  props: unknown,
  key = 'native',
): Promise<NativeMount> {
  const container = document.createElement('div')
  document.body.append(container)
  const scope = Scope.makeUnsafe()
  const registry = AtomRegistry.make()
  await new Promise<void>((resolve) => {
    Effect.runFork(
      Effect.provideService(
        Effect.gen(function*() {
          yield* BrowserHost.mountEffect(component as never, props as never, container, {
            head: false,
            key: `${key}-${Math.random().toString(36).slice(2)}`,
          })
          yield* Effect.never
        }) as Effect.Effect<void, never, Scope.Scope>,
        Scope.Scope,
        scope,
      ).pipe(Effect.provideService(AtomRegistry.AtomRegistry, registry)),
    )
    setTimeout(() => { resolve(undefined) }, 20)
  })
  for (let i = 0; i < 100 && container.firstElementChild === null; i++) {
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 10))
  }
  const root = container.firstElementChild ?? container
  let disposed = false
  return {
    container,
    root: root as HTMLElement,
    registry,
    dispose: async () => {
      if (disposed) return
      disposed = true
      await Effect.runPromise(Scope.close(scope, Exit.void))
      registry.dispose()
      container.remove()
    },
  }
}

/**
 * Create a writable atom a component reads through its props.
 * @param registry - the mount's registry, which receives updates.
 * @param initial - first source value.
 * @returns the atom and a setter that flushes readers.
 */
export function testSource<T>(registry: AtomRegistry.AtomRegistry, initial: T): TestSource<T> {
  const atom = Atom.make(initial)
  return { atom, set: (value) => { registry.set(atom, value) } }
}

/** Dispatch one input event with a new value. */
export function input(element: Element, value: string): void {
  const target = element as HTMLInputElement | HTMLTextAreaElement
  target.value = value
  target.dispatchEvent(new Event('input', { bubbles: true }))
}

/** Dispatch one click. */
export function click(element: Element): void {
  ;(element as HTMLElement).click()
}

/** Dispatch one keydown. */
export function key(element: Element, value: string): void {
  element.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true }))
}

/** Wait for DOM work scheduled after one interaction. */
export function settle(): Promise<void> {
  return new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
}
