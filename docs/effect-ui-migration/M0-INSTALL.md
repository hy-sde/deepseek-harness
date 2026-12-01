# Effect UI Migration — M0 Foundation Install Notes

Milestone M0 adds the Effect UI dependency surface to the client stack and
proves the pipeline compiles end to end with a spike component. No React code
is converted yet; `boot.ts` / `mount.ts` are untouched (M1 owns the boot-graph
mount seam).

## Install mechanism

`@effect/ui` and `@effect/ui-kit` are consumed from the local Effect UI
checkout at `/Users/hui/Documents/github/ui` via pnpm `link:` dependencies in
the devDependencies of the two packages that will consume them first
(`packages/client/web`, `packages/client/ui-renderer`):

```jsonc
// packages/client/web/package.json (and ui-renderer, same entries)
"@effect/ui": "link:/Users/hui/Documents/github/ui/packages/ui",
"@effect/ui-kit": "link:/Users/hui/Documents/github/ui/packages/ui-kit"
```

Why this shape:

- Both packages publish source-only exports (`"."` → `./src/index.ts`,
  `"./html"` → `./src/html/index.ts`); there is no build step to run, so a
  plain `link:` to the package dir is sufficient. (During bring-up the two
  packages were also built once with `tsc -b` in their own repo, producing
  `dist/` used for the tsconfig paths below — but the linked dependency itself
  serves `src/` TS directly.)
- `link:` was chosen over `file:` because pnpm creates a real symlink, so
  edits in the Effect UI checkout are picked up without reinstalling.
- **Relative link paths resolve from the dependent package directory**, not
  the repo root (`link:../../../ui` from `packages/client/web` points at a
  nonexistent `<repo-root>/ui`), so the paths are absolute. This is fine for
  this self-use fork; a checkout-portable variant (a pnpm override or a
  vendored copy) is deferred to a later milestone if the migration continues.
- `apps/web` and `packages/client/store` / `ui-primitives` get only the
  `effect` dependency for now; the linked UI packages are added per package
  when they start importing `@effect/ui`.

## Versions resolved

- `effect`: **4.1.6** (npm registry, satisfies the `^4.1.4` peer of
  `@effect/ui`; pinned exact in all five manifests). Note the repo also
  vendors an effect copy under `vendor/effect` linked as
  `@hy-sde-org/effect`; the migration uses the npm effect v4 line, not the
  vendored copy.
- `@effect/ui`: 0.0.0 (local checkout, `packages/ui`), peer
  `effect: ^4.1.4` satisfied.
- `@effect/ui-kit`: 0.0.0 (local checkout, `packages/ui-kit`).

## Spike component

`packages/client/web/src/effect-spike/Counter.component.ts` — a minimal
`Html.component` Counter proving the pipeline compiles:

- `UiSchema.TaggedEnum` messages (`ClickedIncrement`, `TickObserved`)
- `Schema.Struct` model (`count`, `ticks`)
- `init` / `update` handlers with `$.evolve` (one issues a Command via
  `.run(ObserveTick.make({}))`)
- `Command.make('ObserveTick', …)` whose body sleeps one second then emits
  `TickObserved`
- `Subscription.make` over `Stream.fromSchedule(Schedule.spaced('5 seconds'))`
  mapped to `TickObserved`

The component is exported but not mounted: wiring it into the boot graph
(`boot.ts` / `mount.ts` / platform module table) is exactly the M1 milestone
and was deliberately left out of M0.

## Typecheck

Command (the repo's own gate):

```
pnpm run typecheck
```

Result: 4 of 5 gates pass — Host Typert, host compiler, client compiler, and
client aggregate check all PASS, which covers all touched packages including
the spike (`packages/client/web/src/effect-spike/Counter.component.ts` has
zero DSH-side errors; a narrow `tsc -b` of `packages/client/web` exits 0 with
the spike included).

The fifth gate, the host aggregate check (`tsc -b tsconfig.host.json`),
fails with one error in
`packages/subagent/subagent/tests/manager-internals.ts(40,9)` (TS2322,
`LocalActivation` literal vs `ActivationBase & {...}`). This failure is
**pre-existing on master at the same commit** (`3b6ba4aabc`, verified by
running the same `tsc -b tsconfig.host.json` in the master checkout at
`/Users/hui/Documents/github/deepseek-harness`, which produces the identical
error) and is unrelated to this milestone.

Also note: running `tsc -b` aggregates directly requires
`NODE_OPTIONS=--max-old-space-size=8192` (the default 4 GB heap OOMs on this
worktree), and it emits build artifacts next to sources in
`packages/client/web/src/` (root `.gitignore` covers `lib/` but not these);
clean them before committing.

## Install proof

`pnpm install` after wiping `node_modules` (lockfile kept) exits 0; the
re-install with the lockfile in place also exits 0. Peer-dependency warnings
are pre-existing (loader/openai), unrelated to effect or @effect/ui.

A full no-lockfile fresh resolution (`rm pnpm-lock.yaml && pnpm install`)
fails with `ERR_PNPM_UNUSED_PATCH` on
`@earendil-works/pi-ai@1.3.0` and
`mdast-util-gfm-autolink-literal@2.0.1` — pre-existing repo behavior
(`pnpm-workspace.yaml` pins those patches to exact versions that fresh
resolution does not reselect), reproducible without this milestone's
changes; restore the lockfile to install.

## Blockers / notes for M1

1. **Mount seam.** The spike exports `Counter`, but nothing mounts it. M1
   needs a boot-graph change: either a new module-table row (see
   `packages/client/web/src/platform.ts` `PLATFORM_MODULES`) that loads the
   Effect UI runtime, or a direct `BrowserHost.mountEffect` call behind a
   slot. The Effect UI mount API observed from its browser tests is
   `Effect.runFork(... BrowserHost.mountEffect(Scene, {}, rootEl) ...)`.
2. **Bundler resolution.** The `@effect/ui` exports map points at TS source
   with no bundler-friendly conditions, so `packages/client/web/tsconfig.json`
   carries absolute paths for `@effect/ui` / `@effect/ui-kit` (full map,
   because tsconfig `paths` does not merge with the base config), and Vite
   will need the matching resolve.alias entries when the component is actually
   imported by a bundle (not needed while nothing imports it).
3. **Type quality.** The library's own `.d.ts` has strictness issues under
   DSH flags when compiled from source (nullish checks in markdown internals,
   deep instantiations); consuming built `dist` `.d.ts` via `skipLibCheck`
   avoids them. If M1+ imports the runtime `.js` source through Vite, expect
   to keep `skipLibCheck` behavior for the library face.
4. **Version pinning.** `effect` is pinned exact (4.1.6) in five manifests.
   If the vendored `@hy-sde-org/effect` and npm effect v4 ever need to
   coexist, module identity (TypeId branding) is same-version tolerant but
   dual-runtime instantiation should be avoided.
