/**
 * Effect-side store engine: headless owner Components implementing the store
 * contract semantics, with the {@link ObservableSnapshot} adapter over the
 * Component's state as the only React-visible seam.
 *
 * A store's Model IS its state, its messages ARE its action union, and the
 * update record runs the declared draft bodies over the Model — the same
 * pure-draft state machine as the snapshot engine — so the state machine
 * lives in the Component; the adapter keeps React consumers behaviorally
 * identical during coexistence (M2–M5, MIGRATION-MAP).
 *
 * The adapter drives the component definition's own `init`/`update` with the
 * runtime's model-identity publish gate (kernel equivalence): a message whose
 * update leaves the Model identical publishes nothing and notifies no one.
 *
 * @module
 */
import { Component, UiSchema } from '@effect/ui'
import { Schema } from 'effect'
import { produce } from 'immer'
import { attachPersistence } from '../persist.ts'
import { notifySubscribers } from '../index.ts'
import type { SnapshotStore } from '../index.ts'
import type {
  ActionsDecl,
  BakedActions,
  StoreHandle,
  StoreInstance,
  StoreSpec,
} from '../contract.ts'

/** The Component's message face: one tag per declared action plus `argN` params. */
interface StoreMessage {
  _tag: string
  [param: string]: unknown
}

/**
 * The adapter's read face: what a registry store seat hands to consumers.
 * `effect` exposes the owning Component definition for an Effect-side
 * consumer (M3+) that wants to adopt or read the store's shared value.
 */
export interface EffectStoreInstance<T, A extends ActionsDecl<T>> extends StoreInstance<T, A> {
  /** The owning Component definition — the Effect-native state machine face. */
  readonly effect: Component.Headless.Any
  /** The underlying engine store (framework/test API; components never see it). */
  readonly store: SnapshotStore<T>
  /**
   * Replace the state wholesale (the persistence rehydration path).
   * @param next - next state.
   */
  set(next: T): void
}

/** The Effect-engine handle: create() narrowed to the Effect instance. */
export interface EffectStoreHandle<T, A extends ActionsDecl<T>> extends StoreHandle<T, A> {
  /**
   * Construct a live engine instance (see the contract JSDoc on
   * {@link StoreHandle.create} for scopeKey/persist semantics).
   * @param scopeKey - session id for session-scope instances; omitted for root scope.
   * @returns the Effect-engine instance.
   */
  create(scopeKey?: string): EffectStoreInstance<T, A>
}

/**
 * The Component message Schema derives from the declared actions table: one
 * tag per action, one field per action parameter (`arg0`…), all
 * `Schema.Unknown` — message payloads stay JSON data under the UI-domains
 * rule, and `TaggedEnum` gives unchecked `{_tag, ...}` construction.
 */
const messageSchemaFor = (actions: ActionsDecl<never>): Schema.Codec<StoreMessage> => {
  const casesByTag: Record<string, Record<string, Schema.Unknown>> = {}
  for (const [name, action] of Object.entries(actions)) {
    const fields: Record<string, Schema.Unknown> = {}
    for (let i = 0; i < action.length - 1; i++) fields[`arg${i}`] = Schema.Unknown
    casesByTag[name] = fields
  }
  // The declared table is closed (see StoreSpec), so the never position only
  // states "no message cases beyond the table"; consumers use StoreMessage.
  return UiSchema.TaggedEnum(casesByTag)
}

/** Run one declared draft body over a state via immer, the snapshot engine's path. */
const applyAction = <T>(
  state: T,
  action: (draft: T, ...params: never[]) => void,
  msg: StoreMessage,
): T => produce(state, (draft) => {
  ; (action as (draft: T, ...params: unknown[]) => void)(draft as T, ...actionParams(msg))
})

/** Action parameters from a message: the `argN` fields, in declaration order. */
const actionParams = (msg: StoreMessage): readonly unknown[] => {
  const params: unknown[] = []
  for (let i = 0; ; i++) {
    const value = msg[`arg${i}`]
    if (value === undefined && !Object.hasOwn(msg, `arg${i}`)) return params
    params.push(value)
  }
}

/** Erased update-call face of a made headless component (the host-side face). */
type StoreUpdateFace = (model: unknown, msg: StoreMessage, props: undefined) => { readonly model: unknown }
/** Erased init-call face of a made headless component. */
type StoreInitFace = (props: undefined) => { readonly model: unknown }

/**
 * Declare a store under Effect semantics: same spec input as
 * {@link defineStore} (init/persist/actions), same public handle face, but
 * the state machine is a headless owner Component whose update record runs
 * the declared draft bodies over the Model, and each instance adapts the
 * Component's state to the {@link ObservableSnapshot} read face.
 *
 * Persistence stays the snapshot engine's lane until the persistence lane
 * moves behind an Effect service (MIGRATION-MAP M2): the spec carries
 * `persist` unchanged and instance clearPersisted() clears the same storage
 * key as the React engine's.
 * @param decl - init lambda (fresh state per instance), optional persist key, actions table.
 * @returns the Effect-engine store handle.
 */
export function defineEffectStore<T, A extends ActionsDecl<T>>(
  decl: StoreSpec<T, A> & { actions: A & ActionsDecl<T> },
): EffectStoreHandle<T, A> {
  const actions: A = decl.actions
  const tags = Object.keys(actions)
  // The update record keys are the declared tags; handlers run the declared
  // draft body over the current Model ($.model) — the same pure-draft
  // transition the snapshot engine runs, now the Component's update record.
  const updateRecord: Record<string, ($: { readonly model: unknown }, msg: StoreMessage) => unknown> = {}
  for (const tag of tags) {
    updateRecord[tag] = ($, msg) => applyAction($.model as T, actions[tag] as (draft: T, ...params: never[]) => void, msg)
  }
  // The component face is erased because the store keeps T/A at the handle:
  // the declared draft bodies, not a Schema, define the legal transitions
  // (parity with the snapshot engine); Schema.Unknown holds the Model
  // position for the wire.
  const component = Component.define({
    name: 'EffectStore',
    model: Schema.Unknown,
    message: messageSchemaFor(actions),
    // The store owner shares its whole Model as the store value; M3 readers
    // name this component (or its SharedKey) in reads to subscribe.
    shares: { value: ({ model }) => model },
  }).make({
    init: () => decl.init(),
    update: updateRecord,
  }) as Component.Headless.Any

  return {
    spec: decl,
    create(scopeKey?: string): EffectStoreInstance<T, A> {
      return new EffectSnapshotStore(decl, tags, component, scopeKey)
    },
  }
}

/**
 * Adapter: {@link StoreInstance} semantics over the Component's state machine.
 * Seeding runs the component's own `init`; writes run its update record and
 * publish on a Model identity change (the runtime's publish gate); listeners
 * dispatch through {@link notifySubscribers}. The `store` member mirrors the
 * React engine's `EngineStoreInstance.store`: a raw {@link SnapshotStore} view
 * over the same state for framework/test reads.
 */
class EffectSnapshotStore<T, A extends ActionsDecl<T>> implements StoreInstance<T, A> {
  readonly effect: Component.Headless.Any

  readonly actions: BakedActions<T, A>

  readonly store: SnapshotStore<T>

  #listeners = new Set<() => void>()
  #model: T
  #update: StoreUpdateFace
  #persistKey: string | undefined

  constructor(
    spec: StoreSpec<T, A>,
    tags: ReadonlyArray<string>,
    effect: Component.Headless.Any,
    scopeKey: string | undefined,
  ) {
    this.effect = effect
    const update = effect.update
    this.#update = (model, msg, props) => update(model, msg as never, props)
    // Seed through the component's own init face — the Effect-native lane.
    this.#model = (effect.init as StoreInitFace)(undefined).model as T
    this.#persistKey = (() => {
      if (spec.persist === undefined) return undefined
      if (scopeKey === undefined) return spec.persist
      return `${spec.persist}.${scopeKey}`
    })()
    const baked = {} as Record<string, (...params: unknown[]) => void>
    for (const tag of tags) {
      baked[tag] = (...params: unknown[]) => {
        const msg: StoreMessage = { _tag: tag }
        for (const [i, param] of params.entries()) msg[`arg${i}`] = param
        this.dispatch(msg)
      }
    }
    this.actions = baked as BakedActions<T, A>
    this.store = {
      getSnapshot: () => this.getSnapshot(),
      subscribe: fn => this.subscribe(fn),
      update: (mutator) => {
        // Same produce path as the actions lane (immer freezes in dev); an
        // identity-preserving mutator publishes nothing, like dispatch().
        const next = produce(this.#model, (draft) => { mutator(draft as T) })
        if (next !== this.#model) {
          this.#model = next
          notifySubscribers(this.#listeners, '[effect-store]')
        }
      },
      set: (next) => { this.set(next) },
    }
    if (this.#persistKey !== undefined) attachPersistence(this, this.#persistKey)
  }

  // Method-reference safe: React faces pass getSnapshot/subscribe as bare
  // values (useSyncExternalStore), so they bind through closure fields.
  readonly getSnapshot = (): T => this.#model

  /** Wholesale state replacement (the persistence rehydration path). */
  readonly set = (next: T): void => {
    this.#model = next
    notifySubscribers(this.#listeners, '[effect-store]')
  }

  readonly subscribe = (fn: () => void): (() => void) => {
    this.#listeners.add(fn)
    return () => { this.#listeners.delete(fn) }
  }

  /**
   * Dispatch one action message through the component's update record and
   * publish on a Model identity change (kernel equivalence).
   * @param msg - the `{_tag, argN}` message.
   */
  dispatch = (msg: StoreMessage): void => {
    const state = this.#model
    const next = this.#update(state, msg, undefined).model
    if (next !== state) {
      this.#model = next as T
      notifySubscribers(this.#listeners, '[effect-store]')
    }
  }

  clearPersisted = (): void => {
    if (this.#persistKey === undefined || typeof localStorage === 'undefined') return
    try {
      localStorage.removeItem(this.#persistKey)
    } catch (_storageUnavailable) {
      // Storage failures (private mode, quota teardown races) only skip
      // cleanup — the same non-fatal contract as attachPersistence.
    }
  }
}
