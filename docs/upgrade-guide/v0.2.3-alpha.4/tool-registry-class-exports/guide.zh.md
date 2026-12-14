---
kind: upgrade-guide
description: "原生与 PTC 工具注册表插件入口不再导出各自的注册表类。"
---

# 从 `dsh-tools/pipeline` 导入 `NativeToolRegistry`，并在需要程序根注册表时挂载 PTC 插件

English | [中文](guide.md)

## 变更

`@deepseek-ai/dsh-tool-registry-native` 与 `@deepseek-ai/dsh-tool-registry-ptc` 现在只导出 Loader 读取的内容：`name`、`inject`、`apply`，PTC 包另有 `Config` schema 及其错误类型。

- `@deepseek-ai/dsh-tool-registry-native` 不再转发导出 `NativeToolRegistry`。该类本身未变，仍从定义它的模块 `@deepseek-ai/dsh-tools/pipeline` 发布。
- `@deepseek-ai/dsh-tool-registry-ptc` 不再导出 `PtcToolRegistry`，该类成为该包内部实现。挂载插件仍会安装 `run_code` 根注册表，`Config` 仍可导出，用于校验调用额度。
- 组合不再能构造第二个具名 PTC 注册表并用 `ctx.tools.include()` 引入它，只剩插件安装的 `run_code` 根注册表。

受影响对象：从这两个包入口导入上述类的插件与宿主集成。

## 迁移

1. 把 `import { NativeToolRegistry } from '@deepseek-ai/dsh-tool-registry-native'` 改为 `import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'`。构造、注册条目以及传给 `ctx.tools.setRoot()` 的方式不变。
2. 把 `new PtcToolRegistry(ctx, { name, ... })` 加 `ctx.tools.include(...)` 改为 `@deepseek-ai/dsh-tool-registry-ptc` 行，它在挂载作用域中安装 `run_code` 根注册表；`config` 保留在该行上。自定义 `name`、`description` 或固定 `runtime` 没有已发布的替代：根注册表通过 `ctx.ptcRuntime` 解析运行时。
3. 校验调用额度时保留 `import { Config } from '@deepseek-ai/dsh-tool-registry-ptc'`；`PtcToolRegistry.Config` 随该类一起移除。
4. 运行 `pnpm run typecheck`，确认不再引用已被移除的导出。
