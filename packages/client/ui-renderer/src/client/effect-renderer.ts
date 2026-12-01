/**
 * Effect UI mount path: the second renderer, beside the React hydrate path in
 * `renderer.ts`. React keeps 'root'; an Effect subtree mounts at a declared
 * slot through `ctx.effectRenderer.mount(key, element)`.
 *
 * Five-shares mapping (contract frozen in ui-slots): the React owner site
 * stays the composition authority — the mounted component receives
 * owner-derived plain data, root standard props, the `t` seat, and the
 * entry's store snapshot as data props. `renderSlot` and factory seats stay
 * React-only in M1; a React consumer of the same slot keeps the ordinary
 * contract because this path never touches the React renderer.
 * @module @deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts
 */
import { BrowserHost } from '@effect/ui/html'
import { Effect, Exit, Scope } from 'effect'
import type { Effect as EffectType } from 'effect/Effect'
import type { Fiber } from 'effect/Fiber'
import type { StandardSourceBinding, StoredEntry, Translate } from '@deepseek-ai/dsh-client-ui-slots'

/** Unmount face for one mounted Effect subtree. */
export interface EffectMount {
  /** Read the mounted root's current model, or undefined before init. */
  model: () => unknown
  /** Send one message to the mounted root, as if from outside the tree. */
  send: (message: unknown) => void
  /** Give the mounted root new data props without remounting. */
  setProps: (props: Readonly<Record<string, unknown>>) => void
  /** Unmount the subtree and release its scope. */
  dispose: () => void
}

/** The Effect-UI mount seam beside the React renderer. */
export interface EffectRendererService {
  /**
   * Mount the registered entry of one declared slot into a container element.
   * @param key - declared SlotMap key; mounts the first registered entry.
   * @param container - element the Effect tree owns; the React tree must keep
   * this element out of its own render output.
   * @returns mount handle.
   */
  mount(key: string, container: HTMLElement): EffectMount
  /**
   * Whether the slot has a registered entry the Effect path could mount —
   * compositions without an Effect entry skip the mount silently.
   * @param key - declared SlotMap key.
   */
  hasEntry(key: string): boolean
}

/** Registry reads the Effect path needs (erased view over SlotRegistry). */
export interface EffectHostFace {
  /** Registered entries for one key. */
  entries(key: string): readonly StoredEntry[]
  /** Current root standard binding (props + hooks/keyedHooks source registry). */
  rootBinding(): StandardSourceBinding
  /** The installed locale face's namespace binder, or undefined when absent. */
  localeSeat(ns: string): Translate | undefined
  /** The entry's resolved store instance snapshot, or undefined without a store. */
  storeSnapshotOf(entry: StoredEntry): unknown
}

/** Type-erased view of one mounted BrowserHost root. */
interface EffectRootLike {
  model: () => unknown
  send: (message: unknown) => void
  setProps: (props: unknown) => void
}

/** Mount record so a stale dispose cannot tear down a later mount of the same slot. */
interface MountRecord {
  container: HTMLElement
  scope: Scope.Closeable
  fiber: Fiber<void>
  root: EffectRootLike | undefined
  releasing: boolean
}

/**
 * The second renderer. Mounts run inside their own `Scope` (fork discipline:
 * `Effect.runFork` fibers are unparented, so teardown closes the scope, which
 * interrupts the mount fiber through its scope finalizers), keep their
 * `Root` for `setProps`/`send`, and are keyed per slot so a stale dispose
 * cannot affect a later mount.
 */
export class EffectRenderer implements EffectRendererService {
  private readonly mounts = new Map<string, MountRecord>()
  private disposed = false

  constructor(private readonly host: EffectHostFace) { }

  mount(key: string, container: HTMLElement): EffectMount {
    if (this.disposed) throw new Error('effect-renderer: cannot mount after dispose')
    const previous = this.mounts.get(key)
    if (previous !== undefined) throw new Error(`effect-renderer: slot "${key}" already has a live mount`)
    const entries = this.host.entries(key)
    const entry = entries[0]
    if (entry === undefined) throw new Error(`effect-renderer: slot "${key}" has no registered entry`)
    const component = entry.component as Parameters<typeof BrowserHost.mount>[0]
    const binding = this.host.rootBinding()
    const props: Record<string, unknown> = {
      ...binding.props,
      ...(entry.locale === undefined ? {} : { t: this.requireLocaleSeat(entry.locale) }),
      ...storeProps(entry),
    }
    const scope = Scope.makeUnsafe()
    const record: MountRecord = {
      container,
      scope,
      fiber: undefined as never,
      root: undefined,
      releasing: false,
    }
    this.mounts.set(key, record)
    const fiber = Effect.runFork(
      Effect.provideService(
        (Effect.gen(function*() {
          record.root = undefined
          const root = yield* BrowserHost.mountEffect(component, props, container, {
            head: false,
            key: `slot:${key}`,
          })
          record.root = root
          // Hold the mount open for the record's lifetime; teardown closes the
          // record scope, which interrupts this fiber through its scope finalizer.
          yield* Effect.never
        }) as EffectType<void, never, Scope.Scope>),
        Scope.Scope,
        record.scope,
      ),
    )
    record.fiber = fiber
    fiber.addObserver(() => {
      if (this.mounts.get(key) === record && !record.releasing) {
        // The mount fiber died on its own (component crash): drop the record
        // so the slot can be mounted again.
        this.mounts.delete(key)
      }
    })
    return {
      model: () => record.root?.model(),
      send: message => record.root?.send(message),
      setProps: next => record.root?.setProps({ ...props, ...next }),
      dispose: () => {
        this.disposeMount(key, record)
      },
    }
  }

  hasEntry(key: string): boolean {
    return this.host.entries(key).length > 0
  }

  /** Close the renderer and every live mount. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    const failures: unknown[] = []
    for (const [key, record] of [...this.mounts]) {
      try {
        this.disposeMount(key, record)
      } catch (error) {
        failures.push(error)
      }
    }
    if (failures.length > 0) throw new AggregateError(failures, 'effect-renderer: dispose cleanup failed')
  }

  /** Close one mount's scope and drop its record; safe against stale handles. */
  private disposeMount(key: string, record: MountRecord): void {
    if (this.mounts.get(key) !== record || record.releasing) return
    record.releasing = true
    this.mounts.delete(key)
    record.root = undefined
    // `closeUnsafe` returns the finalizer-running effect; discarding it would
    // skip the DOM unmount, so the closer always runs. The mount fiber is
    // interrupted after its scope is closed.
    const close = Scope.closeUnsafe(record.scope, Exit.void)
    if (close !== undefined) {
      try {
        Effect.runSync(close)
      } catch (error) {
        throw new AggregateError([error], `effect-renderer: mount "${key}" finalizer failed`)
      }
    }
    record.fiber.interruptUnsafe()
  }

  /** The locale binder for a declared namespace; missing face fails loud. */
  private requireLocaleSeat(ns: string): Translate {
    const seat = this.host.localeSeat(ns)
    if (seat === undefined) throw new Error(`effect-renderer: locale namespace "${ns}" has no installed locale face`)
    return seat
  }
}

/** Store snapshot as a data prop (`store` key), when the entry declares one. */
function storeProps(entry: StoredEntry): Record<string, unknown> {
  const instance = storeInstanceOf(entry)
  return instance === undefined ? {} : { store: instance.getSnapshot() }
}

/** Erased store resolution: the renderer host resolves instances at mount time. */
function storeInstanceOf(entry: StoredEntry): { getSnapshot(): unknown } | undefined {
  const declared = entry.store as { getSnapshot(): unknown } | undefined
  return declared
}
