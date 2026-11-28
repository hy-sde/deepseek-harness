---
kind: upgrade-guide
description: "池化工作树配置迁移到 ctx.git，保留 Session 检出服务改名为 ctx.sessionWorktrees。"
---

# 工作树服务现在有明确的所有者

[English](guide.md) | 中文

## 变更

池化工作树引擎现在只由 `@deepseek-ai/dsh-git` 配置一次，并通过 `ctx.git.worktrees` 暴露。`@deepseek-ai/dsh-tool-git` 不再接受 `worktreeRoot`、`worktreeBaseBranch`、`worktreeFetchBeforeAcquire`、`worktreeLockWaitMs`、`worktreeMaxSlots`、`worktreeAutoPrune`、`worktreeMaxIdleMs`、`worktreeCoW`、`worktreeCoWShare` 或 `worktreeCoWWarmIntervalMs`。`@deepseek-ai/dsh-graph-host` 不再接受 `worktreeBaseBranch` 或 `worktreeMaxSlots`；工具与 Graph 编排使用同一份 Git 服务设置。

为一个 Session 创建并恢复保留检出目录的实验性服务从 `ctx.worktrees` 改为 `ctx.sessionWorktrees`。包名、配置、`plugin:worktree/created` Session 记录、`worktree/cleanup` 事件及已有检出目录均不变。

## 迁移

1. 把 `@deepseek-ai/dsh-tool-git` 行中的全部池设置，以及 `@deepseek-ai/dsh-graph-host` 行中的 `worktreeBaseBranch` 或 `worktreeMaxSlots`，移到宿主 `@deepseek-ai/dsh-git` 行的 `config.worktrees` 下：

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

2. 把直接消费方中的 `ctx.worktrees` 与 `Context['worktrees']` 分别替换为 `ctx.sessionWorktrees` 与 `Context['sessionWorktrees']`。不要改名持久化 Session 事件类型或已有工作树目录。
3. 把 `acquireWorktree`、`listWorktrees` 等池化操作的直接导入改为 `ctx.git.worktrees.acquire(...)`、`ctx.git.worktrees.list(...)`。需要重启安全幂等性的编排应使用稳定的 `WorktreeOwnerKey` 调用 `ctx.git.worktrees.acquireOwned(...)`；返回的 `leaseId` 仍是池生成的随机持久租约 id。
4. 重启宿主。确认 `worktree` 工具与 Graph 算子供应在同一个已配置根目录下创建槽位，然后通过 Forge 面板创建或恢复保留 Session 检出目录，并确认其已有 Session 历史仍能正常投影。
