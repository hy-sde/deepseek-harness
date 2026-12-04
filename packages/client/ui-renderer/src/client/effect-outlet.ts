/**
 * Effect slot-outlet component: the M3 port of the React slot-rendering layer.
 *
 * The React renderer resolves slot entries through `bindings.tsx` and the React
 * outlets (`scoped-slots.tsx`), and renders them into React trees. This module
 * carries the Effect path: a component that reads slot entries from a registry face
 * and mounts each resolved child as an Effect component, re-rendering whenever the
 * slot manifest changes.
 *
 * Scope (M3): `single`, `keyed`, and `list` kinds resolve through the outlet; `chain`
 * entries and Component Factories stay React-only until M5 (they need owner-share
 * routing and `select` dispatch that the Effect view helper does not carry yet).
 * Session-scoped bindings (strict/maybe session kinds) stay React-only here too.
 */

import { Effect, Queue, Schema, Stream } from 'effect'
import { Component, Subscription, UiSchema } from '@effect/ui'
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

/**
 * The Effect slot-outlet component. Props carry the slot key and the face; the view
 * resolves entries fresh on every render, so each registry mutation (revalidation
 * message) re-renders the current entry set. Resolved children mount through their
 * component call signature with the shares the entry already carries — the root
 * binding's standard props, the entry's locale seat, and its store snapshot — the
 * same shares the Effect renderer passes at mount time.
 *
 * Keys: entries whose options key is set use it; otherwise the entry index keys the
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
