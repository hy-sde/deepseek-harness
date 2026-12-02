# Effect UI Migration — M5 Workspace/Panel/Dockkit Port Notes

Milestone M5 wave "workspace/panel/dockkit": three feature packages port their UI-owned state to the M2 Effect store engine and their pure-leaf presentation to Effect Components, keeping every React surface working through the dual runtime until M6. The wave deliberately stops short of the gesture/portal components: their seams need the M5+ Effect tooltip, portal, and Subscription-timing story, matching the M4 `ConnectionIndicator` deferral.

Test evidence: the store engine spec and the `ui-workspace` Effect store spec run green beside the untouched React suites; the three `ui-dockkit` leaf components carry 8 mount tests asserting the twins' pinned DOM.

## Stores

- `packages/client/ui-workspace/src/client/stores.ts`: the view store factory now builds on `defineEffectStore` (M2 `EffectStore` engine). The `EffectStoreInstance` gains a `.store` face (`SnapshotStore`) in `packages/client/store`, so the established React peers reading snapshots through `handle.create().store` keep compiling while the engine runs Effect — the M2 ObservableSnapshot adapter in its engine-swap role.
- `packages/client/ui-plugin-manager/src/client/navigation-store.ts`: `createNavigationStore` swaps to `defineEffectStore`; navigation is the package's UI-owned state owner (MIGRATION-MAP "Navigation owner").
- `packages/client/ui-session-panel`: no port. All four stores (`sections.ts` section order, `visibility.ts` `SessionPanelState` pinned/overlay/room/fits plus the derived visibility snapshot) are object-layer adapters consumed by React peers — M6's engine swap, not a store port; no UI-owned Effect store candidate exists here.
- `packages/client/ui-plugin-manager` registry/detail stores: `manager-store.ts` and `detail-store.ts` keep class-field `createSnapshotStore` instances read by React peers; adapters for M6.
- Market list stays on its existing fetch path: MIGRATION-MAP routes it "via Query", but no Query service binding exists to consume in this wave; the store-lane notes above record the outcome rather than building new Query infrastructure.

## Dockkit leaf components

Three pure-leaf components port beside their React twins with identical DOM (same CSS module imports, same data attributes; `PANEL_FRAME`/`ZONE_FILL` SVG paths copied verbatim):

- `packages/client/ui-dockkit/src/components/TabTitle.component.ts`: `span.tabTitle[data-dockkit-tab-title]` with the title text; the React twin takes ReactNode children, so the Effect port takes a `title` string prop.
- `packages/client/ui-dockkit/src/components/DockHints.component.ts`: `DockHintsEffect` renders the dock scrim plus zone hint cards (`data-dockkit-dock-zone`, `data-dockkit-drop-active`) with the zone glyph SVG; branching (edge pairs under `horizontalDrops`) lives in the view.
- `packages/client/ui-dockkit/src/components/PaneTree.component.ts`: `PaneTreeEffect` renders the split-tree shells (`data-dockkit-split`, dividers, `data-dockkit-cell`, pane stubs) from a recursive props descriptor; divider presses emit `DividerPressed` messages with the split id and index. Preview gating (`previewSplitId`/`previewSizes`) mirrors the React surface's override.
- Each package's `src/index.ts` exports the Effect components and prop types beside the React ones; `ui-dockkit` adds the `@effect/ui` (link), `effect`, and test-only `ui-renderer`/`ui-slots` devDeps.

## Deferred and why

- `ui-dockkit` gesture components (`DockSurface`, `TabPanel`/`TabStrip`, `TabLayout`, `FloatLayer`): DOM-geometry imperative seams — ResizeObserver-driven fit measurement, chip-ref registries, tooltip/portal (`Tooltip`, `TabMenu`) machinery, and the ReactNode `chrome` prop an embedder fills. An Effect port needs the Effect tooltip/portal story and Subscription-timing idioms (M4 `ConnectionIndicator` precedent). The engine (`engine/*`) stays React-free and untouched per the MIGRATION-MAP row.
- `ui-workspace` table views and `useSessions` readers stay on the M2 ObservableSnapshot adapter until M6 rewires the React peers.
- Query-backed market list: deferred pending a Query service to bind (MIGRATION-MAP M5 "Query.Service where a feature fetched/cached data").

## Verification

- `npx vitest run packages/client/store/tests/*.spec.ts packages/client/ui-workspace/tests/effect-stores.client.spec.ts packages/client/ui-dockkit/tests/effect-leaves.client.spec.ts` — 604 tests green (store engine + workspace view store + 8 dockkit leaf mounts).
- `npx tsc -p packages/client/ui-dockkit/tsconfig.json --noEmit` and the `ui-workspace`/`store` client programs: clean.
- oxlint clean on all touched files.
