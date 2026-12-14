---
kind: upgrade-guide
description: "`@deepseek-ai/dsh-session-store` 的包根入口不再导出日志折叠、日志读取、插件记录读取、准备包装器、请求头辅助函数与 `Session` 类；其中四项改由 `@deepseek-ai/dsh-session` 提供。"
---

# `@deepseek-ai/dsh-session-store` 的入口导出已缩减

[English](guide.md) | 中文

## 变更

在 0.2.3-alpha.4 中，`@deepseek-ai/dsh-session-store` 的包根入口除插件外还导出八个读取或构造 Session 日志的值：`foldSurface`、`validateSessionLog`、`pluginRecordOf`、`SessionPreparation`、`canonicalHeader`、`headerEquals`、`Session` 类与 `appendPluginRecord`。该入口现在只导出插件表面：默认导出的 `SessionStore` 与 `Session` 接口类型。

其中四项位于声明会话格式的库 `@deepseek-ai/dsh-session`：`foldSurface` 与 `SurfaceManager`、`validateSessionLog` 与 `replaySurfaceEvents`、`pluginRecordOf`，以及 `SessionPreparation` 与 `SessionPreparationOptions`。该包已是每个读取 Session 数据的包的 peer 依赖，因此多数导入只需更换模块说明符。

另外四项现在是 `@deepseek-ai/dsh-session-store` 的包内模块：`canonicalHeader` 与 `headerEquals` 位于 `src/request-header.ts`，`Session` 类位于 `src/session.ts`，`appendPluginRecord` 位于 `src/plugin-record.ts`。`Session` 仍以类型形式导出；用 `Session.fromData(data, options)` 构造独立 Session 的程序需改用其他方式获取 Session。`appendPluginRecord` 此前已仅限第一方实验性包调用，因此任何外部插件都不得调用它。

从 `@deepseek-ai/dsh-session-store` 导入这八个名字的外部插件在升级后无法加载或通过类型检查。只使用 `ctx.sessions` 的程序不受影响。

## 迁移

1. 把 `foldSurface`、`SurfaceManager`、`validateSessionLog`、`replaySurfaceEvents`、`pluginRecordOf`、`SessionPreparation` 与 `SessionPreparationOptions` 的导入说明符由 `@deepseek-ai/dsh-session-store` 改为 `@deepseek-ai/dsh-session`；当插件在运行时导入其中之一时，把 `@deepseek-ai/dsh-session` 加入其 `peerDependencies`。
2. 为插件行与 `ctx.sessions` 保留 `import SessionStore from '@deepseek-ai/dsh-session-store'`；`Session` 类型改从 `@deepseek-ai/dsh-session` 导入。
3. 只需要由 Store 拥有、尚未进入的 Session 时，用 `ctx.sessions.prepare(data, options)` 取代 `Session.fromData(data, options)`。在没有 Store 的测试中需要 Session 值时，改用 `@deepseek-ai/dsh-agent-loop-testkit` 的 `createSyntheticSession` 或 `createUnpublishedSession`。
4. 第一方代码从 `@deepseek-ai/dsh-session-store/src/request-header.ts` 导入 `canonicalHeader` 与 `headerEquals`；插件需要读取自己日志中的请求头时，直接读取当前的 `request/header` 事件。
5. 删除对 `appendPluginRecord` 的调用，改在 `SessionEventMap` 中声明插件写入的事件。
6. 运行 `pnpm run typecheck` 并启动加载该插件的 profile，确认每个替换后的导入都能解析，且 `ctx.sessions` 仍提供该服务。
