/**
 * Effect UI mount face: the web boot kernel mounts the application root
 * through `ctx.effectRenderer.mount(key, element)`. A mounted component
 * receives its derived data props — root standard props, the `t` seat, and
 * the entry's store snapshot — and reads runtime sources as atoms against the
 * mount's own `AtomRegistry`.
 * @module @deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts
 */
import { BrowserHost } from '@effect/ui/html'
import { AtomRegistry } from 'effect/reactivity'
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
  /** Unmount the subtree (or cancel a still-pending one) and release its scope. */
  dispose: () => void
}

/** The Effect-UI mount seam. */
export interface EffectRendererService {
  /**
   * Mount the registered entry of one declared slot into a container element.
   * With no registered entry yet, the mount parks as pending and completes
   * through the host's registration-change subscription
   * ({@link EffectHostFace.onEntryChange}); faces without that subscription
   * fail loud on an empty slot.
   * @param key - declared SlotMap key; mounts the first registered entry.
   * @param container - element the mounted Effect tree owns.
   * @param extraProps - props merged last over the derived ones, replacing a derived prop of the same name.
   * @returns mount handle, valid across the pending and mounted phases.
   */
  mount(key: string, container: HTMLElement, extraProps?: Readonly<Record<string, unknown>>): EffectMount
  /**
   * Whether the slot has a registered entry the Effect path could mount —
   * compositions without an Effect entry skip the mount silently.
   * @param key - declared SlotMap key.
   * @returns `true` when a registered entry exists for the key.
   */
  hasEntry(key: string): boolean
}

/** Registry reads the Effect path needs (erased view over SlotRegistry). */
export interface EffectHostFace {
  /** Registered entries for one key. */
  entries(key: string): readonly StoredEntry[]
  /** Current root standard binding (plain props plus the sources/keyedSources registry). */
  rootBinding(): StandardSourceBinding
  /** The installed locale face's namespace binder, or undefined when absent. */
  localeSeat(ns: string): Translate | undefined
  /** The entry's resolved store instance, or undefined without a store. */
  storeSnapshotOf(entry: StoredEntry): { getSnapshot(): unknown } | undefined
  /**
   * Registration-change subscription for one key (microtask-batched, safe
   * ahead of declaration). Completes pending mounts when an entry registers;
   * the registry face derives it from `SlotRegistry.subscribe`.
   */
  onEntryChange?(key: string, fn: () => void): () => void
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
  /** Mount-time data props; `setProps` merges caller updates over them. */
  props: Record<string, unknown>
  releasing: boolean
}

/** Validated mount inputs: the entry's component and its derived data props. */
interface PreparedMount {
  component: Parameters<typeof BrowserHost.mount>[0]
  props: Record<string, unknown>
}

/**
 * The mount path. Mounts run inside their own `Scope` (fork discipline:
 * `Effect.runFork` fibers are unparented, so teardown closes the scope, which
 * interrupts the mount fiber through its scope finalizers), keep their
 * `Root` for `setProps`/`send`, and are keyed per slot so a stale dispose
 * cannot affect a later mount. A mount whose slot has no entry yet parks as
 * pending and completes through the registry callback-ref, so boot ordering
 * between seat acquisition and composition registration cannot race.
 */
export class EffectRenderer implements EffectRendererService {
  private readonly mounts = new Map<string, MountRecord>()
  /** Parked mounts waiting for their slot's first entry (key → unsubscribe). */
  private readonly pending = new Map<string, () => void>()
  private disposed = false

  constructor(private readonly host: EffectHostFace) { }

  mount(key: string, container: HTMLElement, extraProps?: Readonly<Record<string, unknown>>): EffectMount {
    if (this.disposed) throw new Error('effect-renderer: cannot mount after dispose')
    if (this.mounts.has(key) || this.pending.has(key)) {
      throw new Error(`effect-renderer: slot "${key}" already has a live mount`)
    }
    if (this.host.entries(key)[0] === undefined) {
      return this.mountPending(key, container, extraProps)
    }
    // Fail loud before any record exists (missing locale face, empty slot).
    const prepared = this.prepare(key, extraProps)
    const record: MountRecord = {
      container,
      scope: undefined as never,
      fiber: undefined as never,
      root: undefined,
      props: prepared.props,
      releasing: false,
    }
    this.mounts.set(key, record)
    this.startMount(key, record, prepared)
    return this.mountHandle(key, () => record)
  }

  hasEntry(key: string): boolean {
    return this.host.entries(key).length > 0
  }

  /** Close the renderer and every live or pending mount. */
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
    for (const [key, unsubscribe] of [...this.pending]) {
      this.pending.delete(key)
      unsubscribe()
    }
    if (failures.length > 0) throw new AggregateError(failures, 'effect-renderer: dispose cleanup failed')
  }

  /**
   * Park the mount until the slot's first entry registers (boot ordering: the
   * seat mount can start before its composition registers). The registry
   * callback-ref completes it; the same handle serves both phases, so a
   * `dispose` captured before completion still tears down the live mount.
   */
  private mountPending(key: string, container: HTMLElement, extraProps?: Readonly<Record<string, unknown>>): EffectMount {
    // The face supplies closures bound at construction; the property read
    // keeps them this-safe (unbound-method suppressed for the local).
    // eslint-disable-next-line @typescript-eslint/unbound-method -- face closures are bound at construction
    const wait = this.host.onEntryChange
    if (wait === undefined) throw new Error(`effect-renderer: slot "${key}" has no registered entry`)
    // The pending handle binds to this completion's record only: `bound` is
    // written once by the completion, never re-read from the live map, so a
    // fiber self-death plus a later remount leaves the old handle stale —
    // disposeMount's identity guard keeps later mounts out of its reach.
    let bound: MountRecord | undefined
    const completion = this.completion(key, container, extraProps, (record) => {
      bound = record
    })
    const unsubscribe = wait(key, completion)
    this.pending.set(key, unsubscribe)
    return this.mountHandle(key, () => bound)
  }

  /**
   * The pending-mount completion: on the first notification that carries an
   * entry, park off and mount, then hand the record to `capture`. Churn
   * notifications without an entry return early, keeping the subscription for
   * later registrations.
   * @param key - pending slot key.
   * @param container - seat container shared with the handle's later phase.
   * @param capture - receives the completed record exactly once, binding the
   *   pending handle to this mount and to no later one.
   */
  private completion(
    key: string,
    container: HTMLElement,
    extraProps: Readonly<Record<string, unknown>> | undefined,
    capture: (record: MountRecord) => void,
  ): () => void {
    return () => {
      // Stay subscribed while the slot is still empty: registration churn can
      // fire notifications without an entry, and consuming the subscription on
      // one would strand the pending mount with no listener for later ones.
      if (this.host.entries(key)[0] === undefined) return
      const cancel = this.pending.get(key)
      if (cancel === undefined) return
      cancel()
      this.pending.delete(key)
      try {
        const prepared = this.prepare(key, extraProps)
        const record: MountRecord = {
          container,
          scope: undefined as never,
          fiber: undefined as never,
          root: undefined,
          props: prepared.props,
          releasing: false,
        }
        this.mounts.set(key, record)
        this.startMount(key, record, prepared)
        capture(record)
      } catch (error) {
        this.mounts.delete(key)
        console.error(`effect-renderer: pending mount of "${key}" failed`, error)
      }
    }
  }

  /**
   * One handle for both phases: reads the record through `current`, so a
   * handle captured while pending drives the live mount after completion.
   * @param key - mounted slot key (stale-dispose guard).
   * @param current - the record reader for this handle's phase.
   */
  private mountHandle(key: string, current: () => MountRecord | undefined): EffectMount {
    return {
      model: () => current()?.root?.model(),
      send: message => current()?.root?.send(message),
      setProps: (next) => {
        const record = current()
        record?.root?.setProps({ ...record.props, ...next })
      },
      dispose: () => {
        const record = current()
        if (record !== undefined) {
          this.disposeMount(key, record)
          return
        }
        // Still pending: park off and unsubscribe; a later registration
        // notification completes nothing.
        const cancel = this.pending.get(key)
        if (cancel !== undefined) {
          this.pending.delete(key)
          cancel()
        }
      },
    }
  }
  /**
   * Validate the slot's first entry and derive its mount-time props. All
   * failure modes throw here, before any record or scope exists.
   */
  private prepare(key: string, extraProps?: Readonly<Record<string, unknown>>): PreparedMount {
    const entry = this.host.entries(key)[0]
    if (entry === undefined) throw new Error(`effect-renderer: slot "${key}" has no registered entry`)
    const component = entry.component as Parameters<typeof BrowserHost.mount>[0]
    const binding = this.host.rootBinding()
    const props: Record<string, unknown> = {
      ...binding.props,
      ...(entry.locale === undefined ? {} : { t: this.requireLocaleSeat(entry.locale) }),
      ...storeProps(entry, this.host),
      ...extraProps,
    }
    return { component, props }
  }

  /** Start the live mount into `record`: scope, mount fiber, root tracking. */
  private startMount(key: string, record: MountRecord, prepared: PreparedMount): void {
    const scope = Scope.makeUnsafe()
    record.scope = scope
    record.props = prepared.props
    const fiber = Effect.runFork(
      Effect.provideService(
        (Effect.gen(function*() {
          record.root = undefined
          const readers = yield* Effect.acquireRelease(
            Effect.sync(() => AtomRegistry.make()),
            registry => Effect.sync(() =>{  registry.dispose() }),
          )
          const root = yield* BrowserHost.mountEffect(prepared.component, prepared.props, record.container, {
            head: false,
            key: `slot:${key}`,
          }).pipe(Effect.provideService(AtomRegistry.AtomRegistry, readers))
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
  }

  /**
   * Test-only observation of a slot's live mount record (the fiber, for
   * simulating a component crash in specs). Not part of the public mount
   * service; specs use it instead of reaching into the private record map.
   * @param key - mounted slot key.
   * @returns the live record, or undefined while the slot is pending.
   */
  /** @internal */
  mountRecord(key: string): { fiber: unknown } | undefined {
    return this.mounts.get(key)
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

/**
 * Store snapshot as a data prop (`store` key), when the entry declares one.
 * Resolution rides the host face: `entry.store` is a store declaration
 * (handle or factory) with no `getSnapshot`, so the instance comes from the
 * registry's store-instance axis.
 */
function storeProps(entry: StoredEntry, host: EffectHostFace): Record<string, unknown> {
  const instance = host.storeSnapshotOf(entry)
  return instance === undefined ? {} : { store: instance.getSnapshot() }
}
