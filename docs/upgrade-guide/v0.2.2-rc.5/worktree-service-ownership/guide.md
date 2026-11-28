---
kind: upgrade-guide
description: "Pooled worktree configuration moves to ctx.git, and the retained Session checkout service is now ctx.sessionWorktrees."
---

# Worktree services have explicit owners

English | [中文](guide.zh.md)

## Change

The pooled worktree engine is now configured once by `@deepseek-ai/dsh-git` and exposed as `ctx.git.worktrees`. `@deepseek-ai/dsh-tool-git` no longer accepts `worktreeRoot`, `worktreeBaseBranch`, `worktreeFetchBeforeAcquire`, `worktreeLockWaitMs`, `worktreeMaxSlots`, `worktreeAutoPrune`, `worktreeMaxIdleMs`, `worktreeCoW`, `worktreeCoWShare`, or `worktreeCoWWarmIntervalMs`. `@deepseek-ai/dsh-graph-host` no longer accepts `worktreeBaseBranch` or `worktreeMaxSlots`; tools and Graph orchestration use the same Git-service settings.

The experimental service that creates and restores a checkout retained by one Session has moved from `ctx.worktrees` to `ctx.sessionWorktrees`. Its package name, configuration, `plugin:worktree/created` Session records, `worktree/cleanup` events, and existing checkout directories are unchanged.

## Migration

1. Move every pooled setting from the `@deepseek-ai/dsh-tool-git` row, and `worktreeBaseBranch` or `worktreeMaxSlots` from the `@deepseek-ai/dsh-graph-host` row, into the host `@deepseek-ai/dsh-git` row under `config.worktrees`:

```yaml
- name: '@deepseek-ai/dsh-git'
  config:
    worktrees:
      root: /path/to/pools
      baseBranch: main
      fetchBeforeAcquire: true
      lockWaitMs: 30000
      maxSlots: 8
      autoPrune: true
      maxIdleMs: 604800000
      worktreeCoW: auto
      worktreeCoWShare: [node_modules]
      worktreeCoWWarmIntervalMs: 3600000
- name: '@deepseek-ai/dsh-tool-git'
- name: '@deepseek-ai/dsh-graph-host'
  config:
    worktreeRepoRoot: /path/to/repository
```

2. Replace direct `ctx.worktrees` and `Context['worktrees']` consumers with `ctx.sessionWorktrees` and `Context['sessionWorktrees']`. Do not rename persisted Session event types or existing worktree directories.
3. Replace direct pooled-operation imports such as `acquireWorktree` and `listWorktrees` with `ctx.git.worktrees.acquire(...)` and `ctx.git.worktrees.list(...)`. Orchestration that needs restart-safe idempotency should call `ctx.git.worktrees.acquireOwned(...)` with a stable `WorktreeOwnerKey`; the returned `leaseId` remains the pool's random durable lease id.
4. Restart the host. Confirm that the `worktree` tool and Graph operator provisioning create slots under the same configured root, then create or restore a retained Session checkout through the Forge panel and confirm that its existing Session history still projects normally.
