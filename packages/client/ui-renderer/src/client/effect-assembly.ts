/**
 * Effect root assembly: renders the shell's child slots as Effect views.
 *
 * The close-out flip makes the Effect renderer own the whole application: the
 * 'root' slot registration passes `renderSidebar`/`renderMain`/… callbacks to
 * AppFrameEffect, and those callbacks resolve slot entries through this module —
 * the same entry mounting `effect-outlet.ts` performs for the Effect seat, driven
 * by the host component's subscriptions instead of an outlet component per slot.
 *
 * Scope: `single`, `keyed`, and `list` kinds resolve through the assembly;
 * `chain` entries and Component Factories stay React-only (the ports keep their
 * React chain machinery). Session-scoped bindings stay React-only here too.
 */
import { Component, View } from '@effect/ui'
import type {
  StandardSourceBinding,
  StoredEntry,
} from '@deepseek-ai/dsh-client-ui-slots'
import type { EffectOutletFace } from './effect-outlet.ts'

/**
 * The helper shape the assembly renderers receive: the shared element helpers
 * plus the `keepAlive` block overloads, typed structurally so the concrete
 * helper AppFrameEffect's view holds (bound to its own model) stays assignable
 * — method parameters are checked bivariantly.
 */
export interface AssemblyHelper extends View.HelperBase<unknown, unknown> {
  keepAlive<C>(content: (s: AssemblySelf<false>) => C): C
  keepAlive<C>(
    alive: ($: { readonly model: unknown; readonly props: unknown; readonly key: string }) => boolean,
    content: (s: AssemblySelf<true>) => C,
  ): C
}

/** The helper `h.keepAlive` hands its content: kept-alive branded. */
export type AssemblySelf<Ends extends boolean> =
  AssemblyHelper & View.KeepAlive<unknown, Ends>

/** A rendered slot subtree: element builders like the EffectSlotOutlet's view returns. */
type EffectView = ReturnType<View.HelperBase<unknown, unknown>['el']>

/**
 * Shared entry mounting, factored from the EffectSlotOutlet view: the root
 * binding's standard props, the entry's locale seat, and its store snapshot —
 * the same shares the Effect renderer passes at mount time. Must be given the
 * keep-alive self so keyed/dynamic entry keys keep their keep-alive predicate.
 */
const mountEntry = (
  s: AssemblySelf<true>,
  face: EffectOutletFace,
  entry: StoredEntry,
  entryKey: string,
): EffectView => {
  const store = face.storeSnapshotOf(entry)
  const t = entry.locale === undefined ? undefined : face.localeSeat(entry.locale)
  // Registered components are stored verbatim by the registry, so the erased
  // call is the only type-safe shape; the component's own prop schema validates
  // the payload at mount.
  const entryComponent = entry.component as Component.Any
  return s.el('div')
    .attr('data-slot-entry', entryKey)
    .children(
      entryComponent(s, {
        key: entryKey,
        props: {
          ...face.rootBinding().props,
          ...(t === undefined ? {} : { t }),
          ...(store === undefined ? {} : { store: store.getSnapshot() }),
        },
      }),
    )
}

/** The resolved entries' keep-alive keys, in registration order. */
const entryKeysOf = (entries: readonly StoredEntry[]): readonly string[] =>
  entries.map((entry, index) => entry.options.key ?? `entry-${index}`)

/**
 * A slot renderer the registration hands to AppFrameEffect. Returns the slot's
 * subtree for the current entries; re-run whenever AppFrameEffect re-renders
 * (its subscriptions cover the registry manifest, so entry sets refresh there).
 * `keyed` slots receive the selected entry's key; the others ignore it.
 */
export type EffectSlotRenderer = (
  h: AssemblyHelper,
  options?: { entryKey?: string },
) => EffectView

/**
 * Wrap the entries in the keep-alive block: each child survives while its key
 * is in the current key set (the predicate is asked on every render), so a
 * removed entry unmounts on the next render and identity survives stable sets.
 */
const keepAliveEntries = (
  h: AssemblyHelper,
  keys: readonly string[],
  children: (s: AssemblySelf<true>) => EffectView,
): EffectView =>
  h.el('div').children(
    h.keepAlive(
      ({ key }) => keys.includes(key),
      s => children(s),
    ),
  )

/**
 * The anchor a renderer writes when nothing resolves: the same
 * `data-slot`/`data-slot-state` pair the EffectSlotOutlet writes for unknown
 * specs and empty slots. Written outside the keep-alive block — there is no
 * child to keep.
 */
const missingAnchor = (h: AssemblyHelper, key: string, state: string): EffectView =>
  h.el('span')
    .attr('data-slot', key)
    .attr('data-slot-state', state)

/** Renderer for a `single` slot: first entry, or the missing-slot anchor. */
const renderSingle =
  (face: EffectOutletFace, key: string): EffectSlotRenderer =>
    (h) => {
      const spec = face.specOf(key)
      const entries = face.entriesOfSlot(key)
      if (spec === undefined || entries.length === 0) {
        return missingAnchor(h, key, spec === undefined ? 'unknown' : 'empty')
      }
      const entry = entries.at(0)
      if (entry === undefined) return missingAnchor(h, key, 'empty')
      const keys = entryKeysOf(entries)
      return keepAliveEntries(h, keys, s => mountEntry(s, face, entry, entry.options.key ?? ''))
    }

/** Renderer for the keyed 'main' slot: the entry whose key matches `entryKey`. */
const renderKeyed =
  (face: EffectOutletFace, key: string): EffectSlotRenderer =>
    (h, options) => {
      const spec = face.specOf(key)
      const entries = face.entriesOfSlot(key)
      if (spec === undefined) return missingAnchor(h, key, 'unknown')
      const entryKey = options?.entryKey
      const index = entryKey === undefined
        ? -1
        : entries.findIndex(entry => entry.options.key === entryKey)
      if (index === -1) return missingAnchor(h, key, 'empty')
      const entry = entries.at(index)
      if (entry === undefined) return missingAnchor(h, key, 'empty')
      return keepAliveEntries(h, [entry.options.key ?? ''], s =>
        mountEntry(s, face, entry, entry.options.key ?? ''),
      )
    }

/** Renderer for a `list` slot: every entry in registration order. */
const renderList =
  (face: EffectOutletFace, key: string): EffectSlotRenderer =>
    (h) => {
      const spec = face.specOf(key)
      const entries = face.entriesOfSlot(key)
      if (spec === undefined || entries.length === 0) {
        return missingAnchor(h, key, spec === undefined ? 'unknown' : 'empty')
      }
      const keys = entries.map(entry => entry.options.key ?? '')
      return keepAliveEntries(
        h,
        keys,
        s =>
          s.el('div').children(
            entries.map((entry, index) => mountEntry(s, face, entry, keys[index] ?? '')),
          ),
      )
    }

/** Slot keys AppFrameEffect renders, with their assembly kinds. */
export type AssembledSlotKey =
  | 'sidebar'
  | 'main'
  | 'rightbar'
  | 'shell.bottom'
  | 'shell.overlay'
  | 'shell.leading'

/**
 * Registry face + renderers for AppFrameEffect's registration face. The
 * subscription seam is the registry's manifest subscription (`subscribe`), the
 * same seam the EffectSlotOutlet revalidates on; AppFrameEffect's
 * subscriptions drive the whole assembly with it.
 */
export interface EffectAssembly {
  readonly face: EffectOutletFace
  readonly renderers: Record<AssembledSlotKey, EffectSlotRenderer>
}

/**
 * Assemble the shell renderers over a registry face. Pure data — the
 * registration wires `face.subscribe` into AppFrameEffect's subscriptions and
 * the renderers into its render callbacks.
 */
export const buildEffectAssembly = (face: EffectOutletFace): EffectAssembly => ({
  face,
  renderers: {
    sidebar: renderSingle(face, 'sidebar'),
    main: renderKeyed(face, 'main'),
    rightbar: renderSingle(face, 'rightbar'),
    'shell.bottom': renderSingle(face, 'shell.bottom'),
    'shell.overlay': renderList(face, 'shell.overlay'),
    'shell.leading': renderSingle(face, 'shell.leading'),
  },
})

// Re-exported so the registration imports the face and binding types alongside
// the assembly without reaching into effect-outlet.ts directly.
export type { EffectOutletFace, StandardSourceBinding }
