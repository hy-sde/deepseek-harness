# Effect UI Migration — M1 Boot/Mount Seam Notes

Milestone M1 opens the second mount path: React keeps `'root'`, and a declared
slot mounts an Effect UI component through a new `effectRenderer` service. The
five-shares props contract stays frozen; the mount derives the same shares as
plain data. No React consumer changed behavior.

## What mounted where

The composition declares an additive `'shell.effect'` slot row
(`packages/client/ui-layout/src/client/index.ts`, root children include it),
and `AppFrame` renders an empty `<div ref={effectSeatRef} data-shell-effect />`
(`AppFrame.tsx:335`) that React never mounts into. After the React root mounts,
`packages/client/web/src/mount.ts` resolves the seat element and mounts the
slot's first registered entry through `ctx.effectRenderer.mount('shell.effect',
container)` inside a boot-fiber `ctx.inject(['effectRenderer'], …)` effect.
Compositions without an Effect entry at that slot skip the mount
(`EffectRendererService.hasEntry`).

The mount proof registers an Effect `Counter` component (click-counting,
`Schema.Struct` model, `UiSchema.TaggedEnum` message — same shape as the M0
spike) into `'shell.effect'`, so the live shell exercises the seam end to end:
React renders the tree, the seat element receives an Effect subtree, and the
subtree receives derived props.

## Mount API path

- `EffectRenderer` (`packages/client/ui-renderer/src/client/effect-renderer.ts`)
  is provided as the `effectRenderer` Cordis service in ui-renderer's `apply`,
  beside the existing `uiRenderer`.
- `mount(key, container)` resolves the slot's registered entry, derives props
  from the five shares — root standard props (`rootBinding().props`), the `t`
  seat for the entry's declared locale namespace, and the entry's store
  snapshot as a `store` data prop — then runs
  `BrowserHost.mountEffect(component, props, container, { head: false, key:
  'slot:' + key })` inside `Effect.runFork` with an explicit
  `Scope.makeUnsafe()` provided as `Scope.Scope`. `head: false` keeps the
  mount from touching `document.head`; distinct keys prevent id collisions.
- Teardown: `Scope.closeUnsafe(scope, Exit.void)` runs the mount finalizers
  (the returned effect must be executed or the DOM unmount is skipped), then
  `fiber.interruptUnsafe()`. A mount fiber that dies on its own drops its
  record so the slot can remount. `renderer.dispose()` closes every live mount.
- The mount handle exposes `model()` / `send()` / `setProps()` / `dispose()`;
  `setProps` merges over the mount-time props.

## Adapter faces kept

Every existing React-facing export keeps its signature. The four seat domains
gained Effect-reader adapters (each an `effect-seat.ts` beside the React face),
mapped onto the `ObservableSnapshot` face Effect readers consume:

- ui-theme: `themeSource(theme, ctx)` — snapshot identity is the runtime's own;
  notification rides the `theme/change` Cordis event.
- locale: `localeSource(locale)` — `{ snapshot, bind(ns) }` projecting the
  installed `LocaleFace`; `bind` returns the same `t` closures React
  consumers receive.
- resources: `resourceSource<P>(resources, address)` — the registry's
  per-address source typed by protocol; the first subscription or `pin` opens
  the provider stream.
- ui-session: `sessionBindingSource(uiSession)` — the scope area's current
  standard binding source (the same face React scope areas render from).

`renderSlot` and factory seats stay React-only in M1; a React consumer of the
same slot keeps the ordinary contract because the Effect path never touches the
React renderer.

## Deviations from the map

- The map's "mount an Effect UI Component into a slot element" is realized as
  a Cordis service (`effectRenderer`) rather than a direct `BrowserHost` call
  in the boot graph, so plugins and tests can resolve and replace the mount
  seam through the normal dependency-fiber discipline.
- The web platform module table needed no new rows: the Effect UI runtime
  modules materialize through the linked `@effect/ui` package import inside
  ui-renderer's client bundle, not through `PLATFORM_MODULES` (the M0 note's
  candidate row was not needed).
- Store sharing is one-way for now: the mounted component receives the store
  snapshot as a data prop; actions back into the declared store are an M2
  (store port) concern.
- The mount proof Counter is registered by the M1 wiring itself (scratch
  component), not yet a production entry.

## Verification

- `pnpm --filter @deepseek-ai/dsh-client-web exec tsc -b` (with
  `NODE_OPTIONS=--max-old-space-size=8192`): exit 0.
- `tsc -p tsconfig.json --noEmit` inside ui-renderer, ui-theme, locale,
  resources, ui-session: exit 0 each.
- `npx vitest run packages/client/ui-renderer/tests/` from the repo root:
  196/196 across 16 files, including the new
  `tests/effect-renderer.client.spec.ts` (7 tests: mount/dispose DOM, derived
  props, `t` seat, duplicate-mount rejection, missing-entry rejection, stale
  dispose safety, `Effect.runPromise` launch discipline).
- oxlint clean on all touched files.

## Blockers / notes for M2

1. **Store actions.** The mounted component reads `store` snapshot data only;
   M2's port must decide how `actions` cross into the Effect subtree (callback
   prop vs a shared-value seat).
2. **Hooks/keyedHooks.** Root standard `hooks` and `keyedHooks` (live
   observables) are resolved per declaration but delivered as plain data
   props; live re-render on source changes needs the M2 shared-value design.
3. **Bundler.** If a static bundle (not the linked-source tsconfig paths) needs
   `@effect/ui` at bundle time, add the Vite alias row per the M0 note.

## Review fixes (range review round 1)

The range review rejected the first pass with two blockers and one P3; all
three are fixed in this milestone's final state.

- **Store share resolution (P1).** `storeProps` read `entry.store` directly and
  called `getSnapshot()` on it, but an entry's `store` is a store declaration
  (`StoreHandle | StoreFactory`, `packages/client/store/src/contract.ts:117`)
  whose handle face carries no `getSnapshot` (instance face only,
  `contract.ts:72`). The fix routes resolution through the registry's
  `effectHostFace().storeSnapshotOf(entry)` (`registry.ts:433`), which
  resolves the registered handle to its instance via `resolveStore`; the mount
  then calls `.getSnapshot()` on the returned instance. The host face's return
  type is now `{ getSnapshot(): unknown } | undefined` so the compiler holds
  both sides to the instance contract. The previously dead-code
  `storeSnapshotOf` is now the only store-share path.
- **Seat element acquisition (P1).** `mountEffectSeat` queried
  `document.querySelector('[data-shell-effect]')` immediately after the mount
  fiber resolved, but React 18 hydration commits on a Scheduler macrotask
  while the fiber settles in microtasks — in production boot (hydrating over
  BootPage DOM) the seat did not exist yet and the Effect mount silently never
  ran. The fix waits across macrotasks
  (`SEAT_WAIT_MACROTASKS = 20` in `packages/client/web/src/mount.ts`) until
  the element exists; after the cap it reports
  `web boot: effect seat element [data-shell-effect] not found after 20
  macrotasks` and skips. **Chosen option:** the bounded macrotask wait, not
  the callback-ref handoff — a handoff needs a new standard-prop channel
  (GlobalStandardProps merge + AppFrame prop + framework binding machinery),
  three additive contract surfaces beyond M1's budget, while the wait is
  contract-free, resolves on the first macrotask after the hydration commit,
  and fails loud at the cap instead of silently skipping.
- **Props-delivery test (P3).** The derived-props test asserted only that the
  mount produced a model, masking the store-share defect. The scratch Counter
  now declares `props: Schema.Struct({ greeting: …, store: Schema.Unknown })`
  and renders both, and the test asserts the rendered text carries the root
  prop (`greeting hello`) and the snapshot (`snapshot {"selection":"a"}`). A
  second case registers a real `SlotRegistry` entry declaring a
  `defineStore` handle and asserts the registry-resolved instance snapshot
  (`snapshot 7`) reaches the view, exercising `storeSnapshotOf` end to end.
  The spec is now 8 tests, all green.

Re-verification after the fixes: effect-renderer.client.spec.ts 8/8;
registry.client.spec.ts + mount.client.spec.ts 47/47; full ui-renderer lane
197/197 (16 files); `tsc -b` web exit 0; per-package `tsc --noEmit` exit 0
across ui-renderer, ui-theme, locale, resources, ui-session.
