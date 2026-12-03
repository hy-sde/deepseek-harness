/**
 * Effect twins for the chain-slot machinery (`scoped-slots.tsx`): chain slot
 * composition and Component Factory resolution over the Effect vocabulary.
 *
 * The React machinery stays authoritative until the close-out flip wave; this
 * module is additive and shares the registry seams (`slotOutletFace()` plus the
 * factory face below) rather than touching `scoped-slots.tsx` / `bindings.tsx`.
 *
 * Scope (M6): chain election with `options.select` (first non-null matched wins,
 * thrown selectors decline their entry), Component Factory resolution with the
 * keep-alive identity discipline and registry-mutation re-renders, and the
 * `renderFactorySlot` render seat for factory-local composition. Strict/maybe
 * session scopes and the session store axes stay React-only until the session
 * binding seam gains an Effect face.
 */

import { Effect, Queue, Schema, Stream } from 'effect'
import { Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
  type StandardSourceBinding,
  type StoredEntry,
  type StoredFactory,
} from '@deepseek-ai/dsh-client-ui-slots'
import type { EffectOutletFace } from './effect-outlet.ts'

/**
 * Registry reads the chain/factory twins need — the M3 outlet face plus the
 * factory seams the React host face carries: definition lookup, live check,
 * factory-version subscription, occurrence retention, and per-occurrence store
 * resolution. Supplied by `SlotRegistry.slotFactoryOutletFace()`; tests may stub
 * it directly.
 */
export interface EffectFactoryOutletFace extends EffectOutletFace {
  factoryOf(name: string): StoredFactory | undefined
  isFactoryLive(definition: StoredFactory): boolean
  subscribeFactory(name: string, listener: () => void): () => void
  getFactoryVersion(name: string): number
  retainFactoryOccurrence(definition: StoredFactory, occurrence: object): () => void
  factoryStoreOf(
    definition: StoredFactory,
    scopeBinding: StandardSourceBinding | undefined,
    occurrence: object,
  ): { getSnapshot(): unknown } | undefined
}

// Re-exported so hosts can name the base face without importing two modules.
export type { EffectOutletFace } from './effect-outlet.ts'

/** Revalidation message: each emission re-evaluates the twin's view. */
const ChainMessage = UiSchema.TaggedEnum({
  Revalidated: {},
})
const FactoryMessage = UiSchema.TaggedEnum({
  Revalidated: {},
})

/**
 * Stream of revalidation messages driven by a registry subscription, shared by
 * both twins: the acquire-release disposer unbinds the listener when the
 * subscription closes.
 */
const twinRevalidationStream = <M>(
  subscribe: (key: string, listener: () => void) => () => void,
  key: string,
  message: () => M,
): Stream.Stream<M> =>
  Stream.callback(queue =>
    Effect.acquireRelease(
      Effect.sync(() => subscribe(key, () => Queue.offerUnsafe(queue, message()))),
      unsubscribe => Effect.sync(unsubscribe),
    ),
  )

/**
 * Chain election over the slot's priority-sorted entries: the first entry whose
 * `options.select` returns non-null wins, and its matched value becomes part of
 * the winner's props (the React outlet spreads `{...ownerProps, matched}`).
 * A throwing selector declines its entry — logged, never fatal — so one broken
 * registrant cannot take the whole chain down (the M2 chain containment rule).
 */
export const effectChainElector = (
  slotKey: string,
  entries: readonly StoredEntry[],
  ownerProps: Readonly<Record<string, unknown>>,
): { entry: StoredEntry; matched: unknown } | undefined => {
  for (const entry of entries) {
    const select = entry.select as ((owner: object) => unknown) | undefined
    if (select === undefined) continue
    let matched: unknown
    try {
      matched = select(ownerProps)
    } catch (error) {
      console.error(
        `chain selector crashed in '${slotKey}' (${entry.registrant ?? 'unknown registrant'}), treating as declined:`,
        error,
      )
      continue
    }
    if (matched !== null) return { entry, matched }
  }
  return undefined
}

/** Entry identity key, matching the React outlet's `options.key ?? entry-<index>` rule. */
const entryKeyOf = (entry: StoredEntry, index: number): string => entry.options.key ?? `entry-${index}`

/**
 * The Effect chain-slot twin. Props carry the slot key and the face; the model
 * tracks the elected entry key so the keep-alive identity follows the election:
 * a new winner remounts the child tree, the same winner keeps its children alive
 * across unrelated re-renders. The view resolves entries fresh each render, so
 * every registry mutation (revalidation message) re-runs the election.
 *
 * The strict-session guard matches the React outlet: a `session`-scoped spec
 * rendered through this twin is an assembly error, because the Effect face
 * carries no scope binding yet.
 */
export const EffectChainSlotOutlet = Html.component({
  name: '@dsh/ui-renderer/effect-chain-slot-outlet',
  props: Schema.Struct({
    key: Schema.String,
    face: Schema.Unknown,
  }),
  model: Schema.Struct({
    version: Schema.Number,
    elected: Schema.String,
  }),
  message: ChainMessage,
}).make({
  init: () => ({ version: 0, elected: '' }),
  subscriptions: $ => [
    Subscription.make(
      'effect-chain-outlet',
      $.props.key,
      key =>
        twinRevalidationStream(
          (subscribed, listener) => ($.props.face as EffectFactoryOutletFace).subscribe(subscribed, listener),
          key,
          () => ChainMessage.Revalidated(),
        ),
    ),
  ],
  update: {
    Revalidated: $ =>
      $.evolve({
        version: $.model.version + 1,
        elected: $.model.elected,
      }),
  },
  view: (h, model) => {
    const face = h.props.face as EffectFactoryOutletFace
    const key = h.props.key
    const spec = face.specOf(key)
    if (spec === undefined || spec.kind !== 'chain') {
      // Same anchor discipline as EffectSlotOutlet: an unresolved slot renders
      // the empty-state anchor instead of throwing, so a missing registration
      // is visible without taking the tree down.
      return h
        .el('span')
        .attr('data-slot', key)
        .attr('data-slot-state', spec === undefined ? 'unknown' : 'not-chain')
    }
    if (spec.scope === 'session') {
      throw new Error(`strict session slot '${key}' rendered without a scope binding`)
    }
    const entries = face.entriesOfSlot(key)
    const binding = face.rootBinding()
    const election = effectChainElector(key, entries, binding.props)
    const elected = election === undefined ? '' : entryKeyOf(election.entry, entries.indexOf(election.entry))
    return h
      .el('div')
      .attr('data-slot', key)
      .attr('data-slot-version', String(model.version))
      .attr('data-slot-elected', elected)
      .children(
        h.keepAlive(
          // The predicate must read the Model from its argument (keptRun.ts
          // rejects predicates that read nothing) and return true while the
          // child should be written: the model's elected key is `''` until the
          // first revalidation records the election, so the mount-time empty
          // state keeps the child, and a moved election (a different key in
          // the model) ends it.
          ({ model }) => { return model.elected === '' || model.elected === elected },
          (s) => {
            if (election === undefined) return null
            const { entry } = election
            const entryIndex = entries.indexOf(entry)
            const entryKey = entryKeyOf(entry, entryIndex)
            const store = face.storeSnapshotOf(entry)
            const t = entry.locale === undefined ? undefined : face.localeSeat(entry.locale)
            // Registered components are stored verbatim by the registry, so the
            // erased call is the only type-safe shape; the component's own prop
            // schema validates the payload at mount.
            const entryComponent = entry.component as Component.Any
            return h
              .el('div')
              .attr('data-slot-entry', entryKey)
              .children(
                entryComponent(s, {
                  key: entryKey,
                  props: {
                    ...binding.props,
                    // Chain composition: the winner receives the matched value
                    // as a prop, exactly like the React outlet's spread.
                    matched: election.matched,
                    ...(t === undefined ? {} : { t }),
                    ...(store === undefined ? {} : { store: store.getSnapshot() }),
                  },
                }),
              )
          },
        ),
      )
  },
})

/**
 * Per-face occurrence ledger: one stable occurrence object per factory name, so
 * exclusive stores keep one instance across re-renders (the React twin derives
 * the same stability from `useRef`). Retention is best-effort on this face: the
 * twin keeps the occurrence retained while the face lives, instead of pairing
 * retain/dispose per mount — the React path disposes on unmount, which the
 * Effect mount surface does not expose yet.
 */
const factoryOccurrences = new WeakMap<object, Map<string, object>>()

const occurrenceOf = (face: EffectFactoryOutletFace, definition: StoredFactory): object => {
  let occurrences = factoryOccurrences.get(face)
  if (occurrences === undefined) {
    occurrences = new Map()
    factoryOccurrences.set(face, occurrences)
  }
  let occurrence = occurrences.get(definition.name)
  if (occurrence === undefined) {
    occurrence = { factory: definition.name }
    face.retainFactoryOccurrence(definition, occurrence)
    occurrences.set(definition.name, occurrence)
  }
  return occurrence
}

/**
 * The Effect Component Factory twin. Props carry the factory name and the face;
 * the model tracks the factory definition version so a re-registered factory
 * remounts its tree (new definition identity) while an unchanged definition
 * keeps its children alive. The strict-session guard matches the React factory
 * outlet: `session`-scoped definitions need the scope-binding seam that stays
 * React-only for now.
 *
 * The render seat the factory component receives (`renderFactorySlot`) resolves
 * a named factory through the same face, so factory-local composition nests.
 */
export const EffectFactorySlotOutlet = Html.component({
  name: '@dsh/ui-renderer/effect-factory-slot-outlet',
  props: Schema.Struct({
    name: Schema.String,
    face: Schema.Unknown,
  }),
  model: Schema.Struct({
    version: Schema.Number,
  }),
  message: FactoryMessage,
}).make({
  init: () => ({ version: 0 }),
  subscriptions: $ => [
    Subscription.make(
      'effect-factory-outlet',
      $.props.name,
      name =>
        twinRevalidationStream(
          (subscribed, listener) => ($.props.face as EffectFactoryOutletFace).subscribeFactory(subscribed, listener),
          name,
          () => FactoryMessage.Revalidated(),
        ),
    ),
  ],
  update: {
    Revalidated: $ =>
      $.evolve({
        version: $.model.version + 1,
      }),
  },
  view: (h, model) => {
    const face = h.props.face as EffectFactoryOutletFace
    const name = h.props.name
    const definition = face.factoryOf(name)
    if (definition === undefined) return h.el('div').attr('data-factory', name).attr('data-factory-state', 'unknown').children()
    if (definition.scope === 'session') {
      throw new Error(`strict session factory '${definition.name}' rendered without a scope binding`)
    }
    const occurrence = occurrenceOf(face, definition)
    const store = face.factoryStoreOf(definition, undefined, occurrence)
    const t = definition.locale === undefined ? undefined : face.localeSeat(definition.locale)
    const renderFactorySlot = boundEffectFactoryRenderSeat(face)
    const factoryComponent = definition.component as Component.Any
    return h
      .el('div')
      .attr('data-factory', name)
      .attr('data-factory-version', String(model.version))
      .children(
        h.keepAlive(
          ({ model: kept }) => kept.version === model.version,
          s =>
            factoryComponent(s, {
              key: name,
              props: {
                ...face.rootBinding().props,
                ...(t === undefined ? {} : { t }),
                ...(store === undefined ? {} : { store: store.getSnapshot() }),
                renderFactorySlot,
              },
            }),
        ),
      )
  },
})

/** Erased render seat signature the factory component receives as `renderFactorySlot`. */
export interface EffectFactoryRenderSeat {
  (name: string, props: Readonly<Record<string, unknown>>): unknown
}

const factoryRenderSeats = new WeakMap<object, EffectFactoryRenderSeat>()

/**
 * Bind the `renderFactorySlot` seat for one face (the React twin caches one
 * bound seat per caller so identity stays stable across renders).
 */
export const boundEffectFactoryRenderSeat = (face: EffectFactoryOutletFace): EffectFactoryRenderSeat => {
  const cached = factoryRenderSeats.get(face)
  if (cached !== undefined) return cached
  const seat: EffectFactoryRenderSeat = (name, props) => {
    const definition = face.factoryOf(name)
    if (definition === undefined) {
      throw new Error(`factory '${name}' is not registered`)
    }
    if (definition.scope === 'session') {
      throw new Error(`strict session factory '${definition.name}' rendered without a scope binding`)
    }
    // The seat resolves the factory synchronously and returns its share bundle;
    // the caller's view closure mounts the component node itself (the Effect
    // view helper has no component-factory indirection like React's element
    // trees, so the seat mirrors the React kit's data-only contract).
    const occurrence = occurrenceOf(face, definition)
    const store = face.factoryStoreOf(definition, undefined, occurrence)
    const t = definition.locale === undefined ? undefined : face.localeSeat(definition.locale)
    return {
      component: definition.component,
      props: {
        ...face.rootBinding().props,
        ...(t === undefined ? {} : { t }),
        ...(store === undefined ? {} : { store: store.getSnapshot() }),
        renderFactorySlot: boundEffectFactoryRenderSeat(face),
      },
      ...props,
    }
  }
  factoryRenderSeats.set(face, seat)
  return seat
}
