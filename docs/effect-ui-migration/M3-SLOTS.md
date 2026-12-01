# Effect UI Migration — M3 Slot/Outlet Port Notes

Milestone M3 makes the slot-rendering layer Effect-native. The registry, the
manifest, and the five-shares contract are unchanged; a new Effect outlet
component renders slot entries as Effect components beside the React outlets,
and the `shell.effect` seat now mounts a real Effect subtree fed by the M2
store engine. React entries keep rendering through the untouched React path
until M6 removes it.

## What converted

- `packages/client/ui-renderer/src/client/effect-outlet.ts` (new):
  `EffectSlotOutlet` — the Effect-native slot outlet. Props carry the slot
  `key` and an `EffectOutletFace`; the view resolves entries fresh on every
  render (`entriesOfSlot`), mounts each entry through its component call
  signature with the shares the entry already carries (root standard props,
  locale `t` seat, `store` snapshot), and keeps child identity stable across
  re-renders through keep-alive keys (`options.key`, falling back to the entry
  index). Unknown spec and empty entry set render `data-slot-state` markers
  instead of children.
- `EffectOutletFace` (same file): the registry reads the outlet needs —
  `specOf`, `entriesOfSlot`, `rootBinding`, `localeSeat`, `storeSnapshotOf`,
  `subscribe`, `getVersion` — projected without React values. The outlet's
  revalidation rides a `Subscription` over `Stream.callback` bound to
  `subscribe(key, listener)`; each registry mutation re-renders the current
  entry set.
- `packages/client/ui-renderer/src/client/registry.ts`:
  `slotOutletFace()` — an adapter that projects `SlotRegistry` onto
  `EffectOutletFace` (winning-entry resolution via `entriesOfSlot`, spec
  lookup, root binding, locale seat, `resolveStore`-driven
  `storeSnapshotOf`, microtask-batched `subscribe`, paired `getVersion`).
  The registry seam itself is unchanged; `effectHostFace()` and the React
  faces are untouched.
- `packages/client/ui-renderer/src/client/effect-probe.ts` (new): `SlotProbe`
  — the M3 proof subtree, one real slot entry rendered as an Effect component.
- `packages/client/ui-renderer/src/client/index.ts`: the apply registers the
  probe into the `shell.effect` seat declared by ui-layout, through
  `ctx.slots.inject('shell.effect', ...)` so registration waits for the
  declaration, disposes with it, and reruns after redeclaration. The entry
  declares a probe-owned `defineEffectStore` handle, so the registry resolves
  the M2 engine's store instance and the mount passes its snapshot as the
  `store` data share — the same shares the M1 `EffectRenderer` passes at
  mount time (`storeProps` in `effect-renderer.ts`).
- `packages/client/ui-layout/src/client/index.ts`: seat JSDoc updated — the
  `shell.effect` seat no longer stays empty by design; the M3 probe subtree
  mounts there (later milestones replace the probe).

## What stays React, and why

- `bindings.tsx` (~201L, uSES adapters): still the React path's
  subscription machinery; every React entry and the React outlets read
  through it. Deleted only when the React path retires (M6).
- `scoped-slots.tsx` (~1591L): the React outlets. The Effect outlet ports
  single/list/keyed entry resolution; **chain slots and Component Factories
  stay React-only** — chain entries require `options.select` resolution and
  Factories render through `renderFactorySlot`, both currently React
  machinery. M5 bundle waves that use them must keep a React fallback entry
  until M6.
- `renderer.ts` / `app.tsx`: the React hydrate path and root render stay the
  default boot; `app.tsx` still renders `'root'` through the React
  renderer. `AppFrame` remains the default shell until M6.

The dual-runtime inventory is: Effect side — `effect-renderer.ts` (M1),
`effect-outlet.ts`, `effect-probe.ts` (M3); React side — everything above.
Both read the same registry seam.

## The probe end to end (why this subtree)

The probe exercises the full chain with the smallest possible surface:
ui-layout declares the seat → ui-renderer registers through `slots.inject`
(cross-package registrant pattern; no cross-plugin value import — the probe
lives in the renderer package that owns `@effect/ui`) → the outlet face
resolves entries → the entry's store handle resolves through `resolveStore`
→ the Effect component mounts with the store snapshot. The web boot's seat
mount (`mount.ts` `hasEntry('shell.effect')` gate) activates automatically
once the entry exists.

## Recipe for M5 bundle waves

1. Per bundle, register entries through `ctx.slots.inject(slotName, ...)`
   with the cross-package pattern the probe uses; keep a React fallback
   entry registered beside the Effect entry while M6 has not retired the
   React path.
2. Child components: Effect `Html.component` definitions whose props
   receive the derived shares (`store` snapshot, `t` seat, owner props).
   Consume M2 stores by declaring the handle in the entry's `store` option —
   `resolveStore` provides the instance, and the outlet/renderer pass the
   snapshot.
3. Nested composition: `EffectSlotOutlet` composes subtrees inside an Effect
   component; `effectHostFace()` + `EffectRenderer` mount top-level entries
   into a DOM container. Registry-driven revalidation is automatic through
   the outlet's subscription.
4. `SlotSpec` erasure: the outlet face takes plain string keys and
   `SlotSpec<never>` — bundle code never declares Effect-side `SlotMap`
   members.

## Risks

- The outlet's keep-alive predicate must read the Model (the runtime rejects
  key-only predicates); the outlet carries the entry-key set in its Model.
- Registry disposal on HMR: the probe's registration rides
  `ctx.slots.inject`, whose disposer removes the contribution when the
  declaration collapses — the HMR-safety registry tests cover the same
  lifecycle.
- Effect entries mounted beside React entries share the registry, so a
  mutation notifies both paths; React lanes must stay green while both run
  (verified below).

## M4 boundary notes

M3 touched no `packages/client/store` or `ui-primitives` files. The probe
consumes the store engine only through the declared `@deepseek-ai/dsh-client-store`
runtime dependency and the registry's `resolveStore` seam; no store-engine
changes were needed.

## Verification

- `tsc -b` (with `NODE_OPTIONS=--max-old-space-size=8192`) green for
  packages/client/ui-renderer and ui-layout (ui-layout's pre-existing
  workspace ClientRemote errors unchanged — stash-verified baseline).
- `pnpm vitest run packages/client/ui-renderer/tests/`: 205/205 (17 files,
  including the new 8-case Effect outlet lane).
- `pnpm vitest run packages/client/ui-layout/tests/`: 135/135.
- `pnpm vitest run packages/client/ui-slots/tests/`: 36/36.
- `pnpm vitest run packages/client/store/tests/`: 29/29 (M2 lane unchanged).
- oxlint clean on all touched files.
