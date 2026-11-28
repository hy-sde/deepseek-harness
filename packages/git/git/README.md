---
description: "Host ctx.git service for bounded Git CLI operations and one configured durable worktree pool shared by tools and orchestration."
kind: "package-reference"
---

# @deepseek-ai/dsh-git

English | [中文](README.zh.md)

## Summary

The host `ctx.git` service gives the commit and review workflow a bounded wrapper around the `git` CLI through the `ctx.subprocess` seam, plus diff parsing, split-commit execution, and one configured durable worktree pool shared by model-facing tools and orchestration. It reads repository state and captured diffs, slices recorded `--cached` diffs back onto the index by hunk selection, and commits, pushes, and logs through that bounded subprocess path. Choose it when a composition needs Git plumbing for `@deepseek-ai/dsh-tool-git`; the model never consumes it directly. The boundary is the commit/review subset and pooled checkout lifecycle, with no interactive history rewriting or credential plumbing.

## Table of Contents

- [What it does](#what-it-does)
- [Execution model](#execution-model)
- [Partial-hunk staging](#partial-hunk-staging)
- [Worktree pool](#worktree-pool)
- [Configuration](#configuration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

The host `ctx.git` service for the agentic commit + review workflow (ported from omp / oh-my-pi): a bounded wrapper around the `git` CLI through the [`ctx.subprocess`](../../subprocess/subprocess/README.md) seam, plus diff parsing, split-commit execution, and configured pooled-worktree operations. [`@deepseek-ai/dsh-tool-git`](../tool-git/README.md) consumes it; the model does not call it directly.

## What it does

Registers one host service on the composition (`ctx.git`). The surface:

- **Repository state** — `isRepo`, `root`, `branch`, `status`, `hasStaged`.
- **Diff reads** — `diffText`, `fileDiffs`, and a `diff` namespace with the derived read shapes (`changedFiles`, `numstat`, `has`). Diffs are captured with `--binary` so binary changes survive staging round-trips.
- **Staging** — `addAll` (`git add -A`), `resetIndex` (`git reset`), and `stageHunks`: slices a recorded `--cached` diff back onto the index by hunk selection (omp `stage.hunks` port).
- **Commit / push / log** — `commit` (message via stdin), `push` (`--no-follow-tags`; optional `remote`/`branch`/`setUpstream` so a fresh named branch can record `origin/<branch>` tracking), `log`.

The `ctx.git.worktrees` namespace exposes a **worktree pool with durable leases** — the firstmate/treehouse `get --lease` model natively in TypeScript (per-repository pool of isolated worktrees under a configured root, default `~/.treehouse`, with restart-proof lease ownership, dry-run prune/destroy, and corrupt-state recovery). See [Worktree pool](#worktree-pool).

The diff vocabulary lives in [`types.ts`](src/types.ts)` and `diff.ts` (numstat with rename handling, hunk parsing/selection/validation); the split machinery mirrors omp (topological commit ordering, lock-file autoplacement).

## Execution model

Every git invocation runs through `ctx.subprocess`: its own wall-clock timeout (`timeoutMs`, default 120s), a `SIGTERM→SIGKILL` grace (`graceMs`, default 5s), bounded collected stdout/stderr (`maxStdoutBytes`/`maxStderrBytes`), and an abort signal forwarded to the spawned process. A non-zero exit is returned as data on `run` for probe commands and thrown as a readable [`GitCommandError`](src/service.ts) for everything else.

## Partial-hunk staging

`stageHunks` rebuilds a patch from the recorded diff and applies it with `git apply --cached` **without** `--binary` for text patches: with `--binary`, a header carrying `index <old>..<new>` makes `git apply` find both blobs and stage the *whole* new blob, silently defeating hunk granularity. Binary-embedding patches still apply with `--binary`.

## Worktree pool

`ctx.git.worktrees` is the configured per-repository pool of `git` worktrees modeled on treehouse (`get --lease`). Its operations are `acquire`, `acquireOwned`, `release`, `list`, `verify`, `prune`, `sweep`, `destroy`, and `compact`; consumers pass only the repository checkout and operation-specific arguments, never pool settings.

- **Pool layout** — `<root>/<repo>-<hash6>/<n>/<repo>` where `root` is configurable (`~/.treehouse` default) and the hash is sha256 over the canonical primary root (linked worktrees resolve to the main checkout via `--git-common-dir`, so one repository = one pool even after `realpath` differences).
- **Durable leases** — `acquire` returns a `path` + random `leaseId` persisted in a per-pool `treehouse-state.json` (atomic temp+rename commits, cross-process `withFileLock`, in-process `withRepoLock` keyed on the git common dir, so every checkout of one repository shares one queue); a leased slot is never handed out or pruned until `release` clears it with the matching id. `acquireOwned` additionally persists a stable branded owner key under the same lock, so concurrent retries and host restarts return the existing valid random lease without a list-then-acquire race; damaged or conflicting ownership is rejected.
- **Safety** — reuse only when unleased + clean (`--untracked-files=all`) + HEAD already merged into the exact reset target; release refuses dirty unless `force` (`git clean -fdqx`) and leaves the lease untouched when refused; prune/destroy are dry-runs — prune removes parked slots, trusting the persisted phase for the dry-run report (refresh it with `verify` first; the tool layer re-probes before every prune, and the destructive `yes` path live-probes every parked slot for dirtiness before removal), while destroy keeps live probes and refuses leased/dirty/unmerged slots without the explicit flags; corrupt/truncated state is rebuilt from `git worktree list --porcelain` as damaged-unverified.
- **Slot phases** — each slot persists a phase (`parked` / `leased` / `damaged`, plus a damage cause: `dirty`, `unmerged`, `missing`, or `state-corrupt`) in `treehouse-state.json`; `list` reads that state with no per-slot git forks, so external mutations surface only after `verify` re-probes each unleased slot and records the verdict (parked again, or damaged with a cause).
- **Named branches (D1)** — `acquire({ branch })` cuts `git worktree add -b <branch>` so `commit_apply --push`/PR flows have a branch HEAD (git rejects `--detach -b`); the slot is reusable only for the same branch name. Default remains detached (treehouse-compatible).
- **Copy-on-write cuts** — new slots default to `worktreeCoW: 'auto'`: clone-capable filesystems populate them from a persistent detached template at `<pool>/.template/<repo>`, so identical files share storage until written. Unsupported cloning, template failures, and repositories with submodules use the plain `git worktree add` path; `worktreeCoW: 'off'` or `DSH_WORKTREE_COW=0` disables CoW. `worktreeCoWShare` may warm selected gitignored repository-relative directories into the template; unsafe paths are rejected, symlinked paths are skipped, and `worktreeCoWWarmIntervalMs` controls the refresh interval. The template is visible to `git worktree list` but excluded from pool list/prune/destroy operations.
- **Offline APFS compaction** — `compact` is derived from git-twig's `adopt --compact`, not a treehouse verb. It previews matching same-path tracked files by default; execution requires `yes: true` plus `offline: true` after closing every agent, editor, build, shell, and server that can access the selected clean parked slots. On macOS/APFS it clones through native descriptors, copies and verifies target mode/owner/timestamps/flags/xattrs/ACLs, atomically swaps names, and retires the displaced original only through the busy-file guard; a post-swap failure retains both versions and a durable journal whose path is returned as `CompactionRecoveryRequired`. Leased, damaged, dirty, sparse, submodule, symlink, hardlinked, empty, divergent, unsupported-metadata, non-APFS, and non-macOS cases are refused rather than copied or replaced. Compaction never mutates pool state or the Git index, and logical byte counts do not promise reclaimed space.

Ownership is recorded by durable leases rather than PID: DSH children are host processes, so persisted random lease ids and optional stable owner keys are the restart authority. The engine never terminates processes. See `firstmate-worktree-scope.md` (workspace) for the full design record, deviations D1–D5, and safety invariants.

## Configuration

- `gitPath` — executable name (default `git`), resolved through the subprocess seam.
- `timeoutMs`, `guarded` by the cap above — per-command wall-clock budget.
- `maxStdoutBytes`, `maxStderrBytes` — collection caps.
- `graceMs` — process-tree termination grace.
- `worktrees.root`, `worktrees.baseBranch`, `worktrees.fetchBeforeAcquire`, `worktrees.lockWaitMs`, `worktrees.maxSlots` — shared pool location, cut/fetch behavior, lock wait, and repository slot cap.
- `worktrees.autoPrune`, `worktrees.maxIdleMs` — acquire-time parked-slot sweeping and its age threshold.
- `worktrees.worktreeCoW`, `worktrees.worktreeCoWShare`, `worktrees.worktreeCoWWarmIntervalMs` — copy-on-write cutting, warmed ignored directories, and refresh interval.

## Model Experience

Indirectly, through Consumers (`@deepseek-ai/dsh-tool-git` owns the `commit`/`commit_apply`/`review` schemas, the `git:` prompt section, and result rendering).

#### KV Cache effect

No direct invalidation; the named consumers own any request-prefix changes.

## Known Limitations and Deferred Work

- **Commit/review subset only** — no interactive rebase, amend, stash, bisect, or submodule verbs; editors and interactive history rewriting stay outside this seam.
- **Per-call shell-out** — no persistent git daemon or in-process index cache; each verb spawns `git` and collects bounded output.
- **No credential/store plumbing** — the service assumes ambient git auth (SSH agent, credential helper) and does not manage remotes, secrets, or signing keys.

**Runtime invariant:** No companion is published. This package owns no continuous runtime relation that a same-process invariant could observe; its behavior is enforced by its package test suites.

### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
