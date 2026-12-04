# Effect UI migration map

A plan for migrating the DSH web client from React 18 + zustand/immer to Effect UI (@effect/ui), grounded in the real Effect UI sources at the local checkout `/Users/hui/Documents/github/ui` (Effect-TS/ui) and the verified DSH client stack in this repository. Facts sourced from files read at specific paths; anything not read is marked UNVERIFIED.

Scope: knowledge/plan only. No production code changes belong to this document.

## Target library summary (read from Effect-TS/ui sources)

- `packages/ui/src/Component.ts` (4954 lines): components are mini Elm programs. `Component.define({ name, props, model, message, events, reads?, subscriptions? }).make({ init, update, view })` (Component.ts:3811). `update($, message)` mutates the Model with `$.set` / `$.evolve({ field: fn })` (Component.ts:848), runs `Command`s via `$.run`, emits `Events` via `$.emit`; no-op updates end `Component.noop` / `Command.asNoop`. Headless components (no view) own shared state; readers declare `reads: [Owner]` and carry `Component.Shared<"Owner">` (Component.ts:352), and `$.send(Owner, message)` writes up-tree. Providers are owners mounted above readers; a reader with no owner above it fails to compile.
- `packages/ui/src/Command.ts` (2009 lines): `Command.make(name, { args }, body)` for non-failing effects; `Command.Service<Self>()(key, { args, success, error, invalidates, optimistic, writes })` + `toLayer` for stateful command services.
- `packages/ui/src/Query.ts` (7146 lines): `Query.Service<X>()("name", { args, success, error, staleTime })` + `X.toLayer(fn)`; `Query.layer()` provides the shared cache; staleTime is Clock-driven; in-flight fetches are shared; `makeSignal` / `makeSnapshot` / `makeSnapshotMap` / `makeCache` expose cache views (Query.ts:2409-4340); dehydration omits Redacted values.
- `packages/ui/src/Subscription.ts` (318 lines): `Subscription.make(key, arg, fn)` and keyed Streams, re-diffed per update; the "while ..." lifecycle rule ties subscriptions to mount lifetime.
- `packages/ui/src/Router.ts` (2460 lines): host service with `Router.memory` / `Router.static` / `BrowserRouter.layer` (+ hash variant); nav Commands (Push/Replace/PatchSearch/Back/Forward/Load); the root Model holds the route via `Router.props(AppRoute)` and a Router subscription; pages key on `AppRoute.printPath(route)`.
- `packages/ui/src/Mount.ts` (625 lines): `Mount.make(name, { args }, body)` for one-shot/stream mounts (`Mount.ts:442` / `makeStream` at Mount.ts:517).
- `packages/ui/src/Renderer.ts` (980 lines): bounded virtual-DOM renderer with per-instance diffing and dirty flush ordered parents-before-children; `Renderer.Host` is the public interface for third-party hosts — the browser host implements it, and a custom host can too.
- `packages/ui/src/html/Html.ts` (2210 lines): `Html.component = Component.withElements(vocabulary)` (Html.ts:2209-2210) gives typed element vocabulary with typed events carrying plain payloads, controlled `value/checked/selected/open`, and `class(...)`/`attr(...)` styling. `html/BrowserHost.ts` mounts via `BrowserHost.mount(Component, props, element)` under `Layer.launch`; `html/HtmlServer*`, `HtmlHydrate`, `HtmlKeyboard`, `HtmlSubscription`, `HtmlCommand`, `Markdown`, and `testing/` (TestHost, Play/Story/Scene, Locator, TestQuery) complete the package.
- `packages/ui-kit/src`: 58 headless modules (Accordion, Dialog, Menu, Popover, Select, Tabs, Toast, Tooltip, ScrollArea, VirtualList, ...). `packages/ui-devtools`: DevTools, DevToolsHeadless, Inspector, plus an MCP server (`internal/mcp.ts`, `internal/webmcp.ts`).
- Dependency face: `packages/ui/package.json` declares no runtime dependencies and a single peer `effect ^4.1.4`. All exported artifacts carry `@stability experimental` (0.1.x era).
- Native/terminal targets exist (`ui-native`, `ui-opentui`) but are out of scope for the web client.

## Current DSH client stack (verified facts)

- Boot: the Host writes the `WebBootGraph` to `window.__DSH_BOOT__`; `packages/client/web/src/boot.ts` (135 lines, `AppWebEntry`) creates the module system, prefetches `immediately` entries, boots Cordis, and mounts via `packages/client/web/src/mount.ts` (24 lines — `mountClient` injects the `uiRenderer` dependency fiber, so replacing that service remounts the client). `packages/client/web/src/platform.ts` (29 lines) declares `PLATFORM_MODULES`: `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, `@deepseek-ai/cordis`, `@deepseek-ai/zod`, `@tanstack/react-virtual`, and the static client libraries (`dsh-client-store`, `ui-slots`, `ui-primitives`, `ui-dockkit`); `PRELOADED_CLIENT_EXTERNALS` is empty. `apps/web/index.html` gates desktop boot through `src/main.ts` and `window.__DSH_BOOT_READY__`.
- Composition: `packages/client/ui-slots/src/index.ts` (1752 lines) owns the pure slot core — `SlotMap` / `SlotFactoryMap`, `SlotKind = 'single' | 'list' | 'keyed' | 'chain' | 'hoc'` (index.ts:101), `SlotScope = 'root' | 'session-maybe' | 'session'`, the five derived prop shares (`PropsRuntime`, `PropsRenderSlots`, `PropsRenderFactories`, `PropsStore`, inject face), and the reserved `hooks` compartment. `packages/client/ui-renderer/src/client/` (2826 lines total) binds it to React: `app.tsx` (22 lines) renders `renderSlot('root')`, `renderer.ts` (115 lines) hydrates the boot DOM or creates a root with `flushSync`, `bindings.tsx` (201 lines) adapts bare observables to React hooks (`observableHook` with a per-source WeakMap cache, `maybeObservableHook`, keyed snapshot hooks), `scoped-slots.tsx` (1591 lines) materializes entries (`runInject`, `bindInjectSources`, locale seat → `Translate` + revision subscription, `SessionProviderComponent`, `standardProps`, `standardKit`), and `registry.ts` (790 lines) is the Cordis `SlotRegistry` service over the pure core with refcounted store instances keyed by handle × scopeKey.
- State: `packages/client/store/src/contract.ts` (143 lines) defines `ObservableSnapshot<T> { getSnapshot, subscribe }`, `SnapshotSelectorHook<T> = <S>(sel, eq?) => S`, `ActionsDecl<T> = Record<string, (draft: T, ...params) => void>` (pure immer drafts), `StoreSpec { init, persist?, actions }`, and the handle/props faces. `packages/client/store/src/index.ts` (250 lines) implements the engine on zustand vanilla + immer + `subscribeWithSelector` + raf/sync flushing and hand-rolled whole-value JSON `localStorage` persistence (`attachPersistence`), with `defineStore(decl)` baking handles and `create(scopeKey?)` suffixing the persist key.
- Live data channels: `useSession` (15 production files), `useSessions`/`useWorkspaces` (24 files), `useResource` (`packages/client/resources/src/client/contract.ts`), locale seat, inject `hooks` compartment. Stores: 20 `defineStore` call sites and 30 `createSnapshotStore` users in production src (listed per bundle in the table below).
- Plugins: 70 `dsh.client` rows in `packages/bundle/web-app/cordis.patch.yml`; `immediately: true` for connection, file-upload, hmr, locale, modules, ui-renderer, ui-theme. Module requests resolve through `PLATFORM_MODULES` or dynamic rows; cycles are rejected.
- Tests: 737 `*.client.spec.ts` files under `packages/client`; `apps/web/tests` holds 183 files / ~48k lines including 161 `*.e2e.ts` Playwright files that assert against rendered DOM and, in some cases, read CSS module files directly.
- The client has zero `effect` imports today (verified by grep across `packages/client/*/src`).

## Target-state mapping

| DSH today | Effect UI target |
|---|---|
| `defineStore` / `createSnapshotStore` (zustand+immer, `ActionsDecl` pure drafts) | Headless owner Components with `shares`; actions become `Message`s; `update` uses `$.evolve` |
| `useStore` selector hook | Owner `reads` + derived view functions over the shared Model |
| `ObservableSnapshot` sources (`SessionManager`, workspace mirrors, theme) | Owner Components or `Subscription.make` streams; `Query.Service` for fetch/cache domains |
| `useResource` | `Query.Service` per resource protocol with `staleTime` |
| `SessionProvider` / scope area | Scope-area owner Component providing session sources down-tree |
| React slot outlets (`renderSlot`) | Effect slot-outlet Components; same `SlotMap` kinds and five shares |
| `bindings.tsx` uSES adapter | Deleted; owners/subscriptions replace observable-to-hook binding |
| CSS Modules + `clsx` | Retained via `class(...)`/`attr(...)` on `Html.component` elements until an Effect-native styling story is chosen (see risks) |
| `@tanstack/react-virtual` (ui-chat TurnNavigator, ui-trajectory TrajectoryTable) | `ui-kit` `VirtualList` (parity-gated) |
| Playwright e2e + jsdom component specs | Play/Story/Scene with `TestHost` + `TestClock`; e2e stays Playwright against the mounted DOM |
| Cordis HMR plugin events | Cordis events → `Subscription.make` streams into the running Components |

## Milestones

### M0 — Preparation

- Packages: none move; infrastructure only.
- Work: pin `effect` + `@effect/ui` (vendored per `vendor/README.md` policy or as workspace deps — decision needed); add both to `PLATFORM_MODULES` (`packages/client/web/src/platform.ts`); build a dual-runtime CI gate (grep gate asserting React imports shrink per milestone; `pnpm run test:gui` stays green throughout); stand up a scratch story slot that mounts one Effect component inside the React shell to prove the mount seam before any porting.
- Order: first.
- Breaks: bundle size grows by the effect baseline; module-table materialization order must be verified.
- Exit criterion: an Effect component renders inside the live shell via a hidden slot, HMR-safe, with `test:gui` and `DSH_SNAPSHOT=replay test:web` green.

### M1 — Boot/mount seam

- Packages in order: `web` (boot graph passes Effect module rows through unchanged), `ui-renderer` (second renderer path: `EffectRenderer.mount` per slot alongside the React hydrate path in `renderer.ts`), `ui-theme` (settings-store → owner component; style sheets unchanged), `locale` (t seat re-bound onto a locale `Subscription`), `resources` (`useResource` → `Query.Service` per protocol), `ui-session` (SessionProvider → scope-area owner Component).
- Target shape: mount boundary at the renderer; React still owns `'root'`; Effect subtrees mount at declared slots.
- Breaks: none visible if the five-share props contract is preserved verbatim.
- Exit criterion: `renderSlot('root')` renders the React tree; a declared slot mounts an Effect component receiving derived props; locale/resource/session seats available to Effect readers.

### M2 — Store port

- Packages: `store` first (new Effect-native contract beside the old one), then the 20 `defineStore` bundles and 30 `createSnapshotStore` users in the order given in the package table.
- Target shape: each store becomes a headless owner Component; `ActionsDecl` action tables map 1:1 onto Message unions; `update` handlers call `$.evolve`; persistence stays on the existing `localStorage` service behind an Effect service until `Query` persistence is adopted. The `ObservableSnapshot` face is kept as an adapter so React consumers keep working during coexistence.
- Breaks: cross-store coordination moves from apply-closure wiring into owner `update` handlers; store spec tests rewrite to owner tests.
- Exit criterion: every production store flows through the owner/adapter face; `test:gui` green; React components unchanged in behavior.

### M3 — Renderer/slots

- Packages: `ui-renderer` (`bindings.tsx` deleted; `scoped-slots.tsx` rewritten as Effect slot-outlet Components reading owners and rendering child slots), `ui-slots` (core unchanged — kinds, five shares, registry stay), `ui-layout` (AppFrame becomes the first full Effect subtree at `'root'`).
- What stays: the manifest graph (`cordis.patch.yml` rows), the module table and `window.__DSH_BOOT__` consumers (`boot.ts`, module loader), slot names/kinds/scopes, the five-shares boundary contract, the HMR receiver.
- What is rewritten: React binding machinery (uSES adapter, hydrate path), slot outlets, `SessionProviderComponent`, the locale seat's React binding.
- Breaks: `bindings.tsx` consumers (components never import it directly — verified); any spec that renders through the React adapter rewrites to the Effect harness.
- Exit criterion: `'root'` mounts through the Effect renderer; the full slot graph composes mixed React/Effect children; HMR dispose/remount passes the registry disposal tests.

### M4 — Primitives

- Packages in order: `ui-primitives` (largest surface: 112 src files, 50 CSS module files, 69 tsx), then `ui-secret-mask`, `ui-action-cards`, `ui-context-menu` (menu surfaces → ui-kit Menu/Popover mapping).
- Target shape: `Html.component` element vocabulary with `ui-kit` modules (Button/Menu/Modal/Toast/Tooltip/Dialog/Select/Tabs/ScrollArea) behind the existing slots; CSS Modules retained through `class(...)`; label props keep satisfying the locale-owned copy gate.
- Breaks: DOM structure changes where ui-kit elements replace hand-rolled markup — e2e selectors must be re-verified per component.
- Exit criterion: the primitives catalog renders through Effect versions behind the same slots; `verify-client-ui-i18n` green; snapshot-replay e2e updated where DOM changed.

### M5 — Feature bundles

- Order within the milestone (waves, see wave plan): settings family → sidebar family → tool/trajectory/schedule → workspace/panel/dockkit → remaining small bundles. `ui-conversation` and `ui-chat` port last inside M5 or open M6, since they own the conversation shell.
- Target shape: each feature keeps its slot registrations and store owners; components rewrite from React function components to Effect Components consuming the five shares; `Query.Service` where a feature fetched/cached data.
- Breaks: per-feature spec rewrites; DOM changes flow into e2e.
- Exit criterion: every feature bundle's `./client` entry exports Effect components only.

### M6 — Shell + React removal

- Packages: `ui-conversation` (conversation shell), `ui-chat` (final port incl. TurnNavigator virtualization swap), `web` (`react`/`react-dom` removed from `PLATFORM_MODULES`), `ui-renderer` (React hydrate path deleted).
- Breaks: removal of the uSES adapter and `@tanstack/react-virtual`; any straggler React import fails the grep gate.
- Close-out state: the shell flip landed — `AppFrameEffect` owns the root, `mount.ts` mounts through `effectRenderer.mount('root', …)`, and the React renderer machinery (`renderer.ts`, `app.tsx`, `bindings.tsx`, `scoped-slots.tsx`, the React `AppFrame.tsx`/`DocumentTitle.tsx`) is deleted; the web platform rows left the module table. Root-child registrations and `@tanstack/react-virtual` consumers stay React until their twins land (test-only adapter residue keeps them running); the grep gate tracks the remaining 343 files.
- Exit criterion: zero React imports under `packages/client` and `apps/web` (grep-gated); bundles rebuilt; `test:gui` + replay e2e green.
### M7 — e2e and spec adaptation

- Packages: `apps/web/tests`, per-package `tests/`.
- Work: client specs move to Play/Story/Scene + `TestHost` (737 spec files, ported per-package as their bundles land in M5); e2e selectors re-anchored where DOM changed (161 files, ~42k lines); coverage gate (`test:coverage` per-file 100%) re-based onto the Effect harness.
- Exit criterion: full suite green under the new harness; coverage gate enforced on ported packages.

## Package-by-package table

Src = production `src` files (tests excluded), counted by grep this session. Store = files importing `dsh-client-store`. Risk tiers: high = deep store/session coupling, reactive machinery, or rendering-core rewrite; med = store or session-hook coupling or ≥5 React files without heavy machinery; low = declarative/small surface. M# = target milestone.

Infrastructure half (no UI, stays outside the component port; touched only where the contract crosses):

| Bundle | Src | State / coupling | Effect UI target | Risk | M# |
|---|---|---|---|---|---|
| store | 2 | Owns the engine | Contract replaced by owner Components + adapter during coexistence | med | M2 |
| web | 12 | Boot, platform modules | Boot graph unchanged; React rows removed in M6 | high | M0/M6 |
| modules | 14 | Module table | Unchanged; gains effect rows | low | M0 |
| hmr | 4 | Plugin events | Events → Subscription streams | low | M3 |
| locale | 17 | settings-store, 1 css | t seat on locale Subscription | low | M1 |
| resources | 4 | useResource contract | Query.Service per protocol | low | M1 |
| connection | 19 | Transport | Unchanged (React-free) | low | — |
| file-upload | 7 | Transport | Unchanged | low | — |
| config | 3 | Config | Unchanged | low | — |
| product-analytics | 5 | Analytics | Unchanged | low | — |
| remote-connection | 30 | 4 store files, 2 css | Port its view stores with M2 wave | med | M5 |
| shortcuts | 13 | 2 store files | Keyboard service unchanged; store ports | med | M5 |
| script-realm / script-realm-iframe | 3+3 | Realm host | Unchanged | low | — |

UI bundles:

| Bundle | Src | State / coupling | Effect UI target | Risk | M# |
|---|---|---|---|---|---|
| ui-renderer | 11 | React binding core | Rewritten: slot outlets, owners, EffectRenderer | high | M3 |
| ui-slots | 3 | Pure core | Core stays; face types only | high | M3 |
| ui-layout | 10 | store, responsive concessions | AppFrame = first Effect subtree at 'root'; layout store owner | high | M3 |
| ui-primitives | 112 | 1 store file, 50 css, 69 tsx, hook machinery (11 files) | Html.component + ui-kit behind same slots | high | M4 |
| ui-chat | 110 | store×15, useSession×2, react-virtual, 18 css | Conversation target Components; ChatStore owner; VirtualList | high | M5→M6 |
| ui-conversation | 88 | store×19, useSession×6, 7 reactive-machinery files | Conversation shell owner; assembly/submission-policy owners | high | M5→M6 |
| ui-schedule | 48 | store, useSession, calendar/clock pickers, 9 css | Editor owner; pickers as Components | high | M5 |
| ui-sidebar-documentpreview | 84 | store×11, 12 css, format dirs (pdf/office/code/excel...) | Preview owners per format; engines stay React-free | high | M5 |
| ui-trajectory | 33 | store×4, react-virtual | TrajectoryTable → VirtualList; duration/string-wrapping owners | high | M5 |
| ui-settings-models | 29 | store×5, 15 react files, 4 css | Settings form owners over settings mirror | high | M5 |
| ui-workspace | 27 | store×6, useSessions×3 | Workspace view-state owner; table views | high | M5 |
| ui-dockkit | 24 | engine React-free; 11 react component files | Engine untouched; components port to Effect | med | M5 |
| ui-sidebar-right | 30 | store×9, tab-domain | Tab-domain owner; panel Components | med | M5 |
| ui-plugin-manager | 20 | store×4 | Navigation owner; market list via Query | med | M5 |
| ui-settings-general | 20 | store×6, 9 css | Shell-store owner; settings-document owner | med | M5 |
| ui-agent-preset | 14 | store×7, 5 css | Preset editor owner | med | M5 |
| ui-session-panel | 14 | store×4 | Panel state owner | med | M5 |
| ui-sidebar-terminal | 14 | TerminalBlock usage, 7 react files | Terminal blocks keep engines; face ports | med | M5 |
| ui-input-trigger | 13 | store×2, trigger machinery | Trigger owner + Subscription for triggers | med | M5 |
| ui-plan | 13 | store×2, review-store | Review owner | med | M5 |
| ui-context-menu | 12 | store×5 | Menu surfaces → ui-kit Menu/Popover | med | M4 |
| ui-commands | 12 | store×1, palette | Command palette Component over shortcuts service | med | M5 |
| ui-shortcuts | 10 | store×2 | Shortcut store owner | med | M5 |
| ui-settings | 10 | store×3, settings mirror | SettingsDescribeMirror → Query with staleTime | med | M2 |
| ui-sidebar | 10 | store×3 | Sidebar state owner | med | M5 |
| ui-subagent | 11 | store×1, useSession×2 | Subagents store owner | med | M5 |
| ui-tool | 44 | useSession×1, tool view tree | Tool call tree Components; models unchanged | med | M5 |
| ui-user-questions | 10 | store×1, 3 css | Draft store owner | med | M5 |
| ui-open-in-app | 17 | store×6 | Open-target store owner | med | M5 |
| ui-model-selection | 10 | store×3 | Catalog owner (Query) | med | M5 |
| ui-deliverables | 21 | store×5, review-store | Review owner | med | M5 |
| ui-agent-team | 10 | store×2, useSession | Team board owner | med | M5 |
| ui-sidebar-files | 20 | store×4 | Files store owner | med | M5 |
| ui-sidebar-browser | 23 | store×4, BrowserController | Controller stays; view owners port | med | M5 |
| ui-permission-presets | 9 | store×3 | Catalog + settings owners | med | M5 |
| ui-theme | 13 | store×1, 4 css | Appearance mirror owner | med | M1 |
| ui-workflow-run | 6 | store×1 | Run view owner | med | M5 |
| ui-approval | 8 | 2 react files | Direct Component port | low | M5 |
| ui-attachment | 11 | 5 css | Direct Component port | low | M5 |
| ui-action-cards | 8 | 2 css | Card Components | low | M4 |
| ui-secret-mask | 10 | 1 css | Mask Component | low | M4 |
| ui-brand-official | 8 | useSession×1 | Brand Component | low | M5 |
| ui-connector-account | 8 | store×1 | Account store owner | low | M5 |
| ui-jobs | 6 | store×1 | Jobs store owner | low | M5 |
| ui-goal | 11 | 2 css | Goal display Components | low | M5 |
| ui-entry-customization | 5 | store×1 | Entry state owner | low | M5 |
| ui-creation-recommendations | 7 | store×2 | Info store owner | low | M5 |
| ui-file-actions | 6 | Menu actions | Direct Component port | low | M5 |
| ui-file-drag | 5 | store×2 | Drag state owner | low | M5 |
| ui-directory-picker-browse | 5 | 1 css | Direct Component port | low | M5 |
| ui-directory-picker-native | 3 | — | Direct Component port | low | M5 |
| ui-skill | 7 | 1 css | Direct Component port | low | M5 |
| ui-reference | 7 | — | Direct Component port | low | M5 |
| ui-wiki | 10 | 3 css | Direct Component port | low | M5 |
| ui-session-status | 8 | store×2 | Status store owner | low | M5 |
| ui-settings-account | 7 | 1 css | Settings card Component | low | M5 |
| ui-settings-agent-loop | 6 | store×1 | Settings card owner | low | M5 |
| ui-settings-session-log | 6 | store×2 | Settings card owner | low | M5 |
| ui-settings-shell | 6 | store×1 | Settings card owner | low | M5 |
| ui-settings-subagent | 10 | store×2 | Card controller owner | low | M5 |
| ui-settings-web-search | 6 | store×1 | Card controller owner | low | M5 |
| ui-plugin-recommendations | 6 | store×2 | Recommendation list | low | M5 |
| ui-session | 3 | Provider seam | Scope-area owner Component | med | M1 |

Totals: 79 packages/client directories (from directory listing this session): 12 high, 26 med, 41 low. 70 Cordis `dsh.client` rows in `packages/bundle/web-app/cordis.patch.yml`.

## Store port design

### ActionsDecl → Component update

Today `ActionsDecl<T> = Record<string, (draft: T, ...params) => void>` — pure immer draft functions, baked by `defineStore` into `BoundActions` and reached by components through `props.useStore` (read) and `props.actions.*` (write). The Effect UI equivalent:

- The store spec's `init` becomes the owner Component's `model`.
- Each action name becomes a Message case carrying the action params. An `ActionsDecl` table `setDraft(text)`, `openView(v)`, `completeViewRequest()` (e.g. `packages/client/ui-conversation/src/client/stores.ts`) maps to a Message union with one variant per action.
- The owner's `update($, msg)` implements each case with `$.evolve({ draft: () => msg.text })` — the immer draft function body transfers almost verbatim because `$.evolve` field functions receive the previous field value and return the next.
- Components read via `reads: [Owner]` (the `Component.Shared` requirement) plus derived view functions — the role of selector hooks like `storedTurnProcessEntry` / `turnProcessOpen` in `packages/client/ui-chat/src/client/stores.ts` (pure functions over the snapshot) transfers directly as pure functions over the Model.
- Components write via `$.send(Owner, msg)` — the role of `props.actions.*`.
- `StoreHandle.create(scopeKey?)` (per-scope instances, e.g. per-Session Chat stores) maps to keyed owners: one owner Component instance per scope key, provided by the scope area; the registry's handle × scopeKey instance axis (`packages/client/ui-renderer/src/client/registry.ts`) keeps doing the bookkeeping.

### Snapshot/selector hook contract

`ObservableSnapshot<T> { getSnapshot, subscribe }` and `SnapshotSelectorHook` remain the adapter face during coexistence (M2–M5): a thin adapter wraps owner state into an `ObservableSnapshot` so React components keep consuming `useStore` unchanged. After M6 the adapter and `bindings.tsx` go away; reads become owner `reads` + derived Model fields. Where a bare observable today reaches React through `observableHook` (`packages/client/ui-renderer/src/client/bindings.tsx`), the Effect equivalent is `Subscription.make` re-diffed per update — the inject `hooks` compartment (`HooksSources` in `packages/client/ui-slots/src/index.ts`) keeps exposing bare sources; only their consumption changes.

### Cross-store coordination

Today stores are independent snapshots; cross-store flows go through inject callbacks closed over ctx in `apply` (e.g. `ui-layout` binding layout actions to `ctx.layout`). Under Effect: coordination becomes messages to the owning component (or a shared parent owner) inside `update`, and Commands for side effects. The apply-closure wiring shrinks to owner construction; the five-share props contract keeps delivering plain data + callbacks, so component code does not learn about owners it should not see.

### Persistence

`attachPersistence` (whole-value JSON `localStorage`, key-suffixed per scope) stays as-is behind an Effect service during M2. Migration to `Query` persistence (`QueryPersistence` in Effect-TS/ui) is a later, optional step — not an M2 exit criterion.

## Slot/renderer port design

### Stays

- The `SlotMap` declaration model: kinds (`single`/`list`/`keyed`/`chain`/`hoc`), scopes, `children` declaration-as-authorization, slot names mirroring composition paths. `packages/client/ui-slots/src/index.ts` is React-free today and stays.
- The five derived prop shares (`PropsRuntime`, `PropsRenderSlots`, `PropsRenderFactories`, `PropsStore`, inject face) — the boundary contract between composition and components. Effect Components receive the same plain-data props; only the component body changes from React to Effect.
- The Cordis manifest graph (`packages/bundle/web-app/cordis.patch.yml` rows, `dsh.client` manifests, `inject` edges) and the module graph (`PLATFORM_MODULES`, dynamic rows, `verify-client-packages`).
- `window.__DSH_BOOT__` consumers: `packages/client/web/src/boot.ts` reads the graph, materializes module rows, boots Cordis. Factories now produce Effect Components; the graph shape does not change. `apps/web/index.html` / `main.ts` are untouched.
- The HMR receiver and cordis plugin-event disposal semantics; `registry.ts` keeps refcounting store instances and proving disposal (HMR-safety tests).

### Rewritten

- `packages/client/ui-renderer/src/client/bindings.tsx` (201 lines): the observable-to-hook adapter disappears; owners and subscriptions replace it.
- `packages/client/ui-renderer/src/client/scoped-slots.tsx` (1591 lines): React slot-outlet components become Effect slot-outlet Components; `runInject`/`bindInjectSources` become owner/subscription wiring; the locale seat binds through a locale Subscription; `SessionProviderComponent` becomes the scope-area owner providing session sources down-tree; `standardProps`/`standardKit` keep deriving the same prop values.
- `packages/client/ui-renderer/src/client/renderer.ts` (115 lines): the React hydrate/`createRoot` path is replaced by `Renderer` + browser-host mounting per slot (M1 adds the second path; M6 removes the React one).
- `packages/client/ui-session/src/client/session-provider.tsx` (19 lines): the React provider face becomes the scope-area owner's view face.

### Effect UI runtime placement

The Effect runtime (Layer/Fiber runtime) lives inside the renderer package, which already owns mount/unmount and the resource lifecycle; `Mount.ts` covers one-shot/stream mounts. A custom `Renderer.Host` is available if the browser host's DOM assumptions (element vocabulary) ever conflict with DSH's CSS-module styling — UNVERIFIED how far BrowserHost styling deviates; treat custom-host work as contingency, not plan-of-record.

## Risk register

1. **Two runtimes in one tree across M1–M5.** React and Effect components interleave at slot boundaries; prop contracts must stay byte-identical or subtrees remount. Mitigation: freeze the five-shares contract at M1; mount-boundary discipline (Effect mounts only at declared slots); dual-runtime CI gate with a grep gate per milestone.
2. **CSS Modules story is unproven in Effect UI.** 200+ CSS module files (50 in `ui-primitives` alone); `Html.component` styling via `class(...)` needs a stable class-name pipeline. Mitigation: keep the CSS-module pipeline (Vite + tsdown client preset) and pass class names through `class(...)`; decide an Effect-native styling story only after M4 evidence. e2e files that read CSS module files directly (`apps/web/tests/anchored-panels.e2e.ts`) must be checked per change.
3. **e2e suite scale: 161 files, ~42k lines** asserting rendered DOM. Mitigation: keep DOM structure stable per milestone; adapt selectors incrementally; run `DSH_SNAPSHOT=replay pnpm run test:web` per merge.
4. **Per-file 100% coverage gate on all client src.** Effect components need the Effect test harness (Play/Story/Scene, `TestHost`) which is new infrastructure here. Mitigation: bring up `test-support` wrappers per package as its bundle ports; keep the gate enforced per-package so unported packages keep React harness coverage.
5. **react-virtual replacement** (`ui-chat` TurnNavigator, `ui-trajectory` TrajectoryTable): ui-kit `VirtualList` windowing semantics differ. Mitigation: parity fixtures with fixed measurements before swapping; keep the virtualizer seam isolated.
6. **Store contract swap touches ~50 production call sites + 737 spec files.** Mitigation: adapter face first (M2 keeps `ObservableSnapshot`), mechanical port per bundle table order, codemod for action-table → Message unions.
7. **HMR during transition.** Cordis HMR disposes plugin fibers and remounts; Effect Layers must dispose matching resources (fibers, subscriptions, store instances). Mitigation: registry disposal tests per mount site (HMR-safety test policy already required); owner Components dispose via their Layer scope.
8. **Boot/bundle weight.** `effect` + `@effect/ui` enter `PLATFORM_MODULES`; zero runtime deps helps but baseline grows and module-table order must stay acyclic and materializable before boot. Mitigation: measure baseline delta in M0; lazy-mount the Effect host module until the first Effect slot mounts.
9. **Imperative hot paths** (terminal blocks, dockkit drag engine, pdf/office preview, animation frames) may fit Effect's declarative update loop poorly. Mitigation: engines stay React-free/Effect-free (dockkit engine already is); port only component faces; measure regressions with `dsh-speed-up-perf` before merge.
10. **Upstream maturity: Effect UI is experimental 0.1.x** (`@stability experimental` throughout; peer `effect ^4.1.4`). Mitigation: pin exact versions; vendor the source per `vendor/README.md` so fixes are local; reassess at each milestone whether the API surface moved.

## Wave plan

- Serialize: M0 → M1 → M2 (each rewrites the seam the next builds on), and M6 → M7 (removal before suite re-base).
- M3 can start after M1 merges (binding rewrite under the frozen five-shares contract) and runs parallel to M2.
- M4 (primitives) starts after M1, parallel to M3, because components consume only the five-share contract; merge after M3 so the new binding engine is in place.
- M5 parallelizes as isolated per-family waves once M2 + M3 merge: settings family, sidebar family, tool/schedule/trajectory, workspace/panel/dockkit, small-bundle tail. Each wave is one task lane in its own working copy; merge order is leaf bundles before the conversation shell (`ui-conversation`, `ui-chat` last).
- M6 is a single serial close-out; M7's e2e adaptation trickles per milestone (each merge keeps e2e green) with a final re-base pass.
- Every merge keeps `pnpm run test:gui` and `DSH_SNAPSHOT=replay pnpm run test:web` green; the dual-runtime grep gate enforces the React-import reduction per milestone.
