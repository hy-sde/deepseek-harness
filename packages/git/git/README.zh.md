---
description: "宿主 ctx.git 服务：提供有界 Git CLI 操作，以及供工具与编排共享的一份已配置持久工作树池。"
kind: "package-reference"
---

# @deepseek-ai/dsh-git

[English](README.md) | 中文

## 概述

宿主 `ctx.git` 服务为提交与评审工作流提供经 `ctx.subprocess` 通道的有界 `git` CLI 包装，外加 diff 解析、拆分提交执行，以及供模型工具与编排共享的一份已配置持久工作树池。它读取仓库状态与捕获的 diff，按 hunk 选择把记录的 `--cached` diff 切回索引，并通过该有界子进程路径提交、推送与记录日志。组合需要 Git 管线时选用它来支撑 `@deepseek-ai/dsh-tool-git`；模型不直接消费它。其范围是提交／评审子集和池化检出生命周期，不含交互式 history 重写或凭据管线。

## 目录

- [功能](#what-it-does)
- [执行模型](#execution-model)
- [部分 hunk 暂存](#partial-hunk-staging)
- [工作树池](#worktree-pool)
- [配置](#configuration)
- [Model Experience](#model-experience)
- [已知限制与待办](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

agent 化提交＋评审工作流（移植自 omp / oh-my-pi）的宿主 `ctx.git` 服务：经 [`ctx.subprocess`](../../subprocess/subprocess/README.zh.md) seam 对 `git` CLI 的有界包装，外加 diff 解析、拆分提交执行与已配置的池化工作树操作。由 [`@deepseek-ai/dsh-tool-git`](../tool-git/README.zh.md) 消费，模型不直接调用。

<a id="what-it-does"></a>
## 功能

在组合上注册一个宿主服务（`ctx.git`）。其面：

- **仓库状态** — `isRepo`、`root`、`branch`、`status`、`hasStaged`。
- **Diff 读取** — `diffText`、`fileDiffs`，以及包含派生读形状（`changedFiles`、`numstat`、`has`）的 `diff` 命名空间。diff 以 `--binary` 捕获，因此二进制变更能安然通过暂存往返。
- **暂存** — `addAll`（`git add -A`）、`resetIndex`（`git reset`）、以及 `stageHunks`：把记录的 `--cached` diff 按 hunk 选择切回索引（omp `stage.hunks` 移植）。
- **提交／推送／日志** — `commit`（消息经 stdin）、`push`（`--no-follow-tags`；可选 `remote`／`branch`／`setUpstream`，让新命名分支能够记录 `origin/<branch>` 上游跟踪）、`log`。

`ctx.git.worktrees` 命名空间提供带**持久租约的工作树池** — 用 TypeScript 原生实现 firstmate／treehouse 的 `get --lease` 模型（每仓库的隔离工作树池，池根已配置且默认 `~/.treehouse`，租约所有权重启安全，prune／destroy 默认 dry-run，损坏状态可恢复）。见[工作树池](#worktree-pool)。

diff 词汇位于 [`types.ts`](src/types.ts) 与 `diff.ts`（带重命名处理的 numstat、hunk 解析／选择／校验）；拆分机制对应 omp（拓扑提交排序、锁文件自动归位）。

<a id="execution-model"></a>
## 执行模型

每条 git 调用都经 `ctx.subprocess`：独立的 wall-clock 超时（`timeoutMs`，默认 120 秒）、`SIGTERM→SIGKILL` 宽限（`graceMs`，默认 5 秒）、有界收集的 stdout／stderr（`maxStdoutBytes`／`maxStderrBytes`），以及转发给所派生进程的中止信号。非零退出对 probe 命令作为数据返回，对其他命令以可读的 [`GitCommandError`](src/service.ts) 抛出。

<a id="partial-hunk-staging"></a>
## 部分 hunk 暂存

`stageHunks` 依据记录的 diff 重建补丁，并以 `git apply --cached` **不加** `--binary` 的方式应用于文本补丁：对携带 `index <old>..<new>` 的头部传入 `--binary`，会使 `git apply` 找到两个 blob 并暂存*整个*新 blob，静默破坏 hunk 粒度。内嵌二进制的补丁仍以 `--binary` 应用。

<a id="worktree-pool"></a>
## 工作树池

`ctx.git.worktrees` 是仿照 treehouse（`get --lease`）且已经配置的每仓库 `git` 工作树池。操作包括 `acquire`、`acquireOwned`、`release`、`list`、`verify`、`prune`、`sweep`、`destroy` 与 `compact`；消费方只传仓库检出路径和操作参数，不再逐次传池设置。

- **池布局** — `<root>/<repo>-<hash6>/<n>/<repo>`，其中 `root` 可配置（默认 `~/.treehouse`），hash 为规范主仓库根的 sha256（链接工作树经 `--git-common-dir` 解析到主检出，因此一个仓库 = 一个池，即使 `realpath` 不同）。
- **持久租约** — `acquire` 返回 `path` 与随机 `leaseId`，持久化到每池的 `treehouse-state.json`（原子 temp+rename 提交、跨进程 `withFileLock`、进程内 `withRepoLock` 以 git common dir 为键，同一仓库的所有 checkout 共享一个队列）；已租借槽位在 `release` 以匹配 id 清除前绝不再次分配或被 prune。`acquireOwned` 还会在同一把锁内持久化稳定的 branded owner key，因此并发重试与宿主重启都会返回现有有效的随机租约，而不会产生先 list 后 acquire 的竞态；损坏或冲突的所有权会被拒绝。
- **安全** — 仅在未租借＋干净（`--untracked-files=all`）＋HEAD 已并入精确重置目标时复用；release 在非 `force`（`git clean -fdqx`）时拒绝脏工作树；prune／destroy 默认 dry-run，无显式标志时拒绝租借／脏／未并入槽位；损坏／截断状态从 `git worktree list --porcelain` 重建并标记为损坏（未验证）。
- **槽位阶段** — 每个槽位在 `treehouse-state.json` 中持久化阶段（`parked`／`leased`／`damaged`，外加损坏原因：`dirty`、`unmerged`、`missing`、`state-corrupt`）；`list` 只读该状态、不做逐槽位 git fork，外部变更只有在 `verify` 重新探测每个未租借槽位并记录结论（重新 parked，或损坏＋原因）后才会显现。
- **命名分支（D1）** — `acquire({ branch })` 以 `git worktree add -b <branch>` 切出分支 HEAD，使 `commit_apply --push`／PR 流程有分支可取（git 拒绝 `--detach -b`）；该槽位仅对同名分支可复用。默认仍为 detached（与 treehouse 兼容）。
- **写时复制切出** — 新槽位默认使用 `worktreeCoW: 'auto'`：支持克隆的文件系统从 `<pool>/.template/<repo>` 下的持久 detached 模板填充槽位，因此相同文件在首次写入前共享存储。克隆不受支持、模板操作失败或仓库含 submodule 时改用普通 `git worktree add` 路径；`worktreeCoW: 'off'` 或 `DSH_WORKTREE_COW=0` 会禁用 CoW。`worktreeCoWShare` 可把选定的、相对于仓库根目录且被 gitignore 的目录预热进模板；不安全路径会被拒绝，符号链接路径会被跳过，`worktreeCoWWarmIntervalMs` 控制刷新间隔。模板对 `git worktree list` 可见，但池的 list／prune／destroy 操作不会管理它。
- **离线 APFS 压实** — `compact` 源自 git-twig 的 `adopt --compact`，并非 treehouse 动词。它默认只预览同路径、已跟踪的匹配文件；执行要求 `yes: true` 与 `offline: true`，且须先关闭所有可访问所选干净 parked 槽位的 agent、编辑器、构建、shell 与服务器。在 macOS／APFS 上，它通过原生描述符克隆，复制并校验目标的 mode／owner／时间戳／flags／xattrs／ACL，以原子方式交换名称，并且只通过 busy-file 守护淘汰被替换的原件；交换后的失败会保留两个版本及持久 journal，并以 `CompactionRecoveryRequired` 返回其路径。租借、损坏、脏、稀疏、submodule、符号链接、硬链接、空、内容不同、不支持的元数据、非 APFS 与非 macOS 场景均会被拒绝，而非复制或替换。压实从不修改池状态或 Git index，逻辑字节数也不代表已回收空间。

所有权以持久租约而不是 PID 记录：DSH 子进程是宿主进程，因此持久随机租约 id 与可选稳定 owner key 才是重启权威。引擎从不终止进程。完整设计记录、偏差 D1–D5 与安全恒等式见 `firstmate-worktree-scope.md`（workspace）。

<a id="configuration"></a>
## 配置

- `gitPath` — 可执行文件名（默认 `git`），经 subprocess seam 解析。
- `timeoutMs`，受上述上限保护 — 每条命令的 wall-clock 预算。
- `maxStdoutBytes`、`maxStderrBytes` — 收集上限。
- `graceMs` — 进程树终止宽限。
- `worktrees.root`、`worktrees.baseBranch`、`worktrees.fetchBeforeAcquire`、`worktrees.lockWaitMs`、`worktrees.maxSlots` — 共享的池位置、切出／fetch 行为、锁等待与仓库槽位上限。
- `worktrees.autoPrune`、`worktrees.maxIdleMs` — acquire 时的 parked 槽位清理及其年龄阈值。
- `worktrees.worktreeCoW`、`worktrees.worktreeCoWShare`、`worktrees.worktreeCoWWarmIntervalMs` — 写时复制切出、预热的忽略目录与刷新间隔。

<a id="model-experience"></a>
## Model Experience

间接，经消费方（`@deepseek-ai/dsh-tool-git` 拥有 `commit`／`commit_apply`／`review` schema、`git:` 提示词 section 与结果渲染）。

#### KV Cache effect

无直接失效；已命名的消费方拥有各自的请求前缀变更。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与待办

- **仅提交／评审子集** — 无交互式 rebase、amend、stash、bisect 或 submodule 动词；编辑器与交互式历史改写留在此 seam 之外。
- **每次调用都 shell-out** — 无持久 git daemon 或进程内索引缓存；每个动词派生 `git` 并收集有界输出。
- **无凭据／存储管线** — 服务假定环境提供 git 认证（SSH agent、credential helper），不管理 remote、密钥或签名。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
