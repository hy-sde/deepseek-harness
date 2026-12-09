---
kind: upgrade-guide
description: "交付不再包含插件页、插件市场与推荐、`dsh plugin` 命令、文档站点，以及发布与组织流程。"
---

# 不再交付运行时插件管理与文档站点

[English](guide.md) | 中文

## 变更

这份交付不再包含运行时插件管理。会把参数转发到 profile 目录内 pnpm 的 `dsh plugin` 命令已移除；侧边栏中安装、启用、停用和移除 bundle 的插件页、插件市场、个性化推荐卡片，以及呈现它们的动作卡片，也一并移除。bundle 重新在 profile 的静态 Cordis YAML 中选择。插件页原先承载的 Shell、Agent loop 与 Subagent 设置，以及每个 MCP 连接器的账号，现在是设置面板中的页面。

文档站点（`website/`）以及把 Markdown 投影到站点的各项检查已移除；Markdown 文档保留。`.github/workflows` 只保留一个无需密钥的检查，不再有发布、沙箱、平台、issue 与过期 pull request 的流水线。

列出已移除包的 profile，或注册进已移除 slot（`plugins.item`、`plugins.bundle.config`、`plugins.row.config`、`plugins.detail.badge`、`plugins.bundle.activation`、`plugins.add.actions`）的客户端插件，加载时不再显示那部分界面。调用 `dsh plugin` 的脚本会以未知命令失败。

## 迁移

1. 增删包时编辑 profile 的 `cordis.patch.yml` 或 overlay 及其 `package.json`，然后在 profile 目录中运行 `pnpm install`。`dsh plugin add <package>` 与 `dsh plugin list` 已不存在；在 profile 目录中运行 `pnpm ls` 可以看到它能解析出什么。
2. 打开设置，修改 shell 命令超时与每路输出上限、agent loop 的并行工具调用上限，以及子智能体限额。每个已注册的 MCP 连接器账号都会在那里作为独立页面出现。
3. 把注册进 `plugins.item`、`plugins.bundle.config`、`plugins.row.config` 或 `plugins.bundle.activation` 的客户端插件改写为注册 `settings.section` 页面，并删除其中的 `plugins.detail.badge` 注册。
4. 删除本地的 `website/` 副本，以及运行已移除流水线的任何 workflow 或脚本；`pnpm run test:docs` 现在只检查 Markdown 文档。
5. 确认升级完成：`dsh web` 能启动，侧边栏没有插件页，设置中列出 Shell、Agent loop 与 Subagent 三节，`dsh plugin` 报未知命令。
