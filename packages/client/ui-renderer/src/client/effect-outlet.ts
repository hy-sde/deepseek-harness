/**
 * Effect slot outlet. Native Effect entries mount as Effect children; React
 * entries mount through the ordinary React slot providers and outlets so their
 * injected hooks, stores, child slots and registry subscriptions stay intact.
 */

import { Effect, Queue, Schema, Stream } from 'effect'
import { Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
  type SlotSpec,
  type StandardSourceBinding,
  type StoredEntry,
  type Translate,
} from '@deepseek-ai/dsh-client-ui-slots'

/**
 * Registry reads the Effect outlet needs — the same entries, spec, root binding,
 * locale seat, store resolution, and subscription seam the React renderer reads,
 * projected without React values. Supplied by hosts of the Effect renderer; the
 * registry adapter wraps `SlotRegistry` directly.
 */
export interface EffectOutletFace {
  specOf(key: string): SlotSpec<never> | { kind: string; scope: string } | undefined
  entriesOfSlot(key: string): readonly StoredEntry[]
  rootBinding(): StandardSourceBinding
  localeSeat(ns: string): Translate | undefined
  storeSnapshotOf(entry: StoredEntry): { getSnapshot(): unknown } | undefined
  subscribe(key: string, listener: () => void): () => void
  getVersion(key: string): number
  /** Mount a React slot with the registry's ordinary providers and derived props. */
  mountReactSlot?(container: HTMLElement, key: string, entryKey: string | undefined): () => void
}

/**
 * The entries the outlet renders: every entry of the slot, or — with an
 * `entryKey` — the single entry whose registered key matches.
 */
const visibleEntries = (
  face: EffectOutletFace,
  key: string,
  entryKey: string | undefined,
): readonly StoredEntry[] => {
  const entries = face.entriesOfSlot(key)
  if (entryKey === undefined) return entries
  return entries.filter(entry => entry.options.key === entryKey)
}

/** Revalidation message: each emission re-evaluates the outlet view. */
const OutletMessage = UiSchema.TaggedEnum({
  Revalidated: {},
})

/**
 * Stream of revalidation messages driven by the registry subscription. The
 * subscription fires (microtask-batched) on every manifest mutation of the slot;
 * the acquire-release disposer unbinds the listener when the subscription closes.
 */
const revalidationStream = (
  subscribe: EffectOutletFace['subscribe'],
  key: string,
): Stream.Stream<ReturnType<typeof OutletMessage.Revalidated>> =>
  Stream.callback(queue =>
    Effect.acquireRelease(
      Effect.sync(() => subscribe(key, () => Queue.offerUnsafe(queue, OutletMessage.Revalidated()))),
      unsubscribe => Effect.sync(unsubscribe),
    ),
  )

const ReactSlotMount = Mount.make(
  '@dsh/ui-renderer/react-slot',
  { args: { face: Schema.Unknown, key: Schema.String, entryKey: Schema.optional(Schema.String) } },
  (element: HTMLElement, _args, changes) =>
    changes.pipe(Stream.switchMap(next =>
      Stream.fromEffect(Effect.acquireRelease(
        Effect.sync(() => {
          const face = next.face as EffectOutletFace
          if (face.mountReactSlot === undefined) throw new Error('React slot requires a registry renderer host')
          return face.mountReactSlot(element, next.key, next.entryKey)
        }),
        dispose => Effect.sync(dispose),
      ).pipe(Effect.andThen(Effect.never), Effect.scoped)),
    ), Stream.runDrain, Effect.as(Component.noop)),
)

/**
 * Render one slot, optionally selecting a keyed entry. Each slot uses one
 * component runtime: native Effect entries receive root plain props, locale
 * and store snapshots; React entries use the registry's ordinary providers
 * and outlets for injection, hooks and child rendering. Registry changes
 * update both paths. Disposing the Effect scope releases the mounted subtree.
 *
 * Native keys: entries whose options key is set use it; otherwise the entry index keys the
 * child, so child identity survives re-renders while the entry set is stable. The
 * keep-alive predicate holds a child while its key is in the current entry set, so a
 * removed entry unmounts on the next render.
 */
export const EffectSlotOutlet = Html.component({
  name: '@dsh/ui-renderer/effect-slot-outlet',
  props: Schema.Struct({
    key: Schema.String,
    face: Schema.Unknown,
    // Optional keyed selection: when set, the outlet renders only the entry
    // whose registered key matches (the AppFrame renderMain contract).
    entryKey: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({
    version: Schema.Number,
    keys: Schema.Array(Schema.String),
  }),
  message: OutletMessage,
}).make({
  init: () => ({ version: 0, keys: [] }),
  update: {
    Revalidated: $ =>
      $.evolve({
        version: $.model.version + 1,
        keys: visibleEntries($.props.face as EffectOutletFace, $.props.key, $.props.entryKey).map(
          (entry, index) => entry.options.key ?? `entry-${index}`,
        ),
      }),
  },
  subscriptions: ($) => {
    const face = $.props.face as EffectOutletFace
    return [
      Subscription.make(
        'effect-outlet',
        $.props.key,
        key => revalidationStream((k, listener) => face.subscribe(k, listener), key),
      ),
    ]
  },
  view: (h, model) => {
    const face = h.props.face as EffectOutletFace
    const key = h.props.key
    const spec = face.specOf(key)
    const entries = visibleEntries(face, key, h.props.entryKey)

    if (entries.some(entry => !Component.isComponent(entry.component))) {
      return h.div
        .attr('style', 'display: contents')
        .onMount(ReactSlotMount({ face, key, ...(h.props.entryKey === undefined ? {} : { entryKey: h.props.entryKey }) }))
    }
    if (spec === undefined || entries.length === 0) {
      return h.el('span')
        .attr('data-slot', key)
        .attr('data-slot-state', spec === undefined ? 'unknown' : 'empty')
    }

    const binding = face.rootBinding()
    const entryKeys = new Set(model.keys)
    return h.el('div')
      .attr('data-slot', key)
      .attr('data-slot-version', String(model.version))
      .children(
        h.keepAlive(
          ({ model: kept }) =>
            kept.keys.length === entryKeys.size && kept.keys.every(k => entryKeys.has(k)),
          s =>
            entries.map((entry, index) => {
              const store = face.storeSnapshotOf(entry)
              const t = entry.locale === undefined ? undefined : face.localeSeat(entry.locale)
              const entryKey = entry.options.key ?? `entry-${index}`
              // Registered components are stored verbatim by the registry, so the
              // erased call is the only type-safe shape; the component's own prop
              // schema validates the payload at mount.
              const entryComponent = entry.component as Component.Any
              return h.el('div')
                .attr('data-slot-entry', entryKey)
                .children(
                  entryComponent(s, {
                    key: entryKey,
                    props: {
                      ...binding.props,
                      ...(t === undefined ? {} : { t }),
                      ...(store === undefined ? {} : { store: store.getSnapshot() }),
                    },
                  }),
                )
            }),
        ),
      )
  },
})
