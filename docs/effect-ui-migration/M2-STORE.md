# Effect UI Migration — M2 Store Port Notes

Milestone M2 gives the store layer an Effect-native engine. Every store
declaration keeps its public shape — `defineStore`-family handles with
`create(scopeKey?)`, baked draft actions, `getSnapshot`/`subscribe` — so the
70+ React bundles keep working unchanged; the state machine behind one store
now runs as a headless owner Component instead of the React/zustand engine.
The ObservableSnapshot adapter over the Component's state is the only React
seam, and the five-shares contract stays frozen.

## What changed

- `packages/client/store/src/effect/store.component.ts` (new):
  `defineEffectStore(decl)` mirrors `defineStore`'s spec input (`init`,
  optional `persist`, `actions`) but builds a headless owner Component —
  Model = state (`Schema.Unknown`), messages = the action union
  (`UiSchema.TaggedEnum` with one `argN` field per parameter), update record
  = the declared draft bodies run over `$.model` — and returns a handle whose
  `create(scopeKey?)` adapts the Component's state to the
  `StoreInstance<T, A>` face (`EffectStoreInstance`). The instance also
  exposes `effect`, the owning Component definition, for Effect-native
  consumers (M3+).
- `packages/client/store/src/persist.ts` (new): `attachPersistence(source,
  name)` — the one whole-value JSON localStorage lane both engines share;
  rehydration writes through `set`, writes follow every state change, storage
  failures report and stay non-fatal. The React engine's identical local
  logic moved here; behavior is unchanged (same key suffixing, same
  non-fatal contract).
- `packages/client/store/src/index.ts` re-exports `defineEffectStore` and the
  Effect handle faces beside the React engine.
- Proof store: `packages/client/ui-shortcuts/src/client/store.ts` migrated
  from `defineStore` to `defineEffectStore` with zero changes to its
  consumers or tests. It was chosen because it exercises both registry faces
  (a registered store shared by three entries plus a root-scoped
  `props.useStore` consumer), it is small (3 actions), and its spec suite
  covers dialog behavior end to end — a transparent adapter must keep all 128
  tests green with no edits.
- Registry seam unchanged: `storeSnapshotOf(entry)` /
  `resolveStore(handle, scopeKey)` in ui-renderer's registry return the
  adapter instance; the mounted Effect subtree (M1) and React entries read
  the same state.

## Per-store port recipe

1. Replace the `defineStore` import with `defineEffectStore` /
   `EffectStoreHandle`; the rest of the file is mechanical.
2. Do not touch consumers: `props.useStore`, `props.actions.*`,
   `create()` call sites, and tests compile against the same faces.
3. Registry-driven stores need nothing else; the adapter sits under
   `resolveStore`. Persisting stores keep the `persist: 'key'` string.

## Remaining sites

24 `defineStore` call sites in 22 files and 32 `createSnapshotStore` call
sites in 25 files outside the store package itself. Migration is per-store
and mechanical; the dual-runtime coexistence (M2–M5) means React-engine
stores keep working beside Effect-engine stores indefinitely.

## Risks

- Persistence parity: both engines share `attachPersistence`, but an
  Effect-engine store does not yet write through the Component's update
  record alone — the adapter is the subscriber. Rehydration races between
  mount-time reads and the async rehydrate write are the same as the React
  engine's.
- Message payloads stay JSON data (`Schema.Unknown` fields): stores whose
  actions carry non-JSON values need a design note before porting (none
  found in the current 24 sites).
- The adapter publishes on Model identity change only (the runtime's gate);
  an action that writes the identical state notifies no one. The React
  engine had the same immer-identity behavior, so consumers see no change.

## Verification

- `tsc -b` (with `NODE_OPTIONS=--max-old-space-size=8192`) green for
  packages/client/store, ui-shortcuts, ui-slots, ui-renderer.
- `npx vitest run packages/client/store/tests/`: 28/28 (20 existing React
  engine tests unchanged + 8 new Effect-engine tests covering live instances,
  draft identity, per-create independence, the identity publish gate,
  persistence scope suffixing and cleanup, and storage-failure tolerance).
- `npx vitest run packages/client/ui-shortcuts/tests/`: 128/128 with zero
  test edits — the adapter is behaviorally transparent.
- ui-slots + ui-renderer lanes: 233/233.
- oxlint clean on all touched files.

## Handoff notes for M3 (slot/outlet conversion)

- M3 readers name the store owner in `reads` and receive the shared value
  through `Component.Shared`; the store Component publishes its whole Model
  via `shares: { value: ({ model }) => model }`. The registry's
  `storeSnapshotOf` face stays the seam for mounts that derive a `store`
  data prop.
- Actions cross into an Effect subtree as messages: dispatch the tagged
  message on the owner (`$.send` from a reader, or the adapter's baked
  actions when the caller is outside the Effect tree).
- The store Component definition is exposed as `instance.effect` for M3
  consumers that adopt the owner directly; the definition name is
  `'EffectStore'`.
- The M1 blockers "store actions" and "hooks/keyedHooks live delivery" are
  now answered by this engine: actions are the baked adapter face or owner
  messages, and live delivery rides the owner's shared value stream.
