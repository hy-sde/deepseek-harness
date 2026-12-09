---
kind: upgrade-guide
description: "交付不再包含 ACP 编辑器集成、TypeScript SDK 及其服务端、未选用的实验性插件，以及托管 SaaS 连接器。"
---

# 不再交付编辑器集成、SDK 包与未选用的插件

[English](guide.md) | 中文

## 变更

这份交付保留更少的包。移除的内容：ACP 相关包（`dsh-acp`、`dsh-acp-app`）与 `acp` profile；SDK 相关包（`dsh-sdk-client`、`dsh-sdk-protocol`、`dsh-sdk-jsonrpc-server`、`dsh-sdk-app`、`dsh-sdk-minimal`、`dsh-subagent-dsh-sdk`）与 `sdk`、`sdk-minimal` profile；除 `dsh-experimental-webworker-runtime` 与 `dsh-experimental-webworker-packer` 之外的每一个实验性包；以及托管连接器 `dsh-feishu`、`dsh-dingtalk`、`dsh-wecom`、`dsh-linear`、`dsh-notion`、`dsh-tencent-docs`、`dsh-tencent-meeting`、`dsh-cli-account` 与 `dsh-upstream-skills`。因此按需 bundle 安装器不再提供任何 bundle。退役列表新增三个已移除的 profile 组合包（`dsh-acp-app`、`dsh-sdk-app`、`dsh-sdk-minimal`）、已移除的可选组合包（`dsh-cua-bundle`、`dsh-cua-mcp`、`dsh-timeline`、`dsh-experimental-badge-skill-bundle`、`dsh-experimental-session-titles-bundle`、`dsh-experimental-inspector-profile`、`dsh-deepseek-chat-import`、`dsh-experimental-auto-review`、`dsh-experimental-terminal-bundle`、`dsh-experimental-voice-input-bundle`、`dsh-experimental-plugin-market-bundle`、`dsh-experimental-cot-translation-bundle`、`dsh-experimental-session-search`、`dsh-experimental-ralph-bundle`、`dsh-experimental-liveshare`、`dsh-experimental-tool-worktree`、`dsh-experimental-forge-bundle`）与已移除的按需组合包（`dsh-subagent-codex`、`dsh-subagent-claude-code`）。插件管理器不再对本交付停止发布的组合包排序、加实验性标记或隐藏，因此它的页面不会列出无法加载的包。

大多数人无需迁移：应用启动时会重写它认得的 `web`、`headless` profile 模板，并删掉已退役的 bundle，所以既有 profile 在下次启动时丢掉这些行并照常启动。直接写出已移除包名的 profile，或导入了已移除入口点的客户端插件，会加载失败并由应用报告。

## 迁移

1. 从 profile 的 bundle 列表与插件表中删掉本交付不再包含的每一行。在 profile 目录中运行 `pnpm ls` 可以看到它仍能解析出什么。
2. 曾经使用 `acp` profile 的编辑器流程改用 headless profile：`dsh --profile headless "<task>"` 跑一个任务并打印其回合，`--json` 再加上外部工具需要的机器可读事件。
3. 曾经使用 TypeScript SDK 的集成改用 headless 运行，或改用 Web 主机自身的 HTTP API，Web 客户端正是用它。`dsh-sdk-client`、`dsh-sdk-protocol`、`dsh-sdk-jsonrpc-server` 已移除，`dsh-subagent-dsh-sdk` 与 `sdk`、`sdk-minimal` profile 也一并移除。
4. 厂商发布了 Model Context Protocol 服务端的托管连接器插件，改用该服务端；通用 MCP 客户端与 MCP 目录保留不变。
5. 重新构建你编写的客户端插件。`dsh-experimental-api-speech-to-text`、`dsh-experimental-badge-skill-bundle`、`dsh-experimental-inspector-profile` 以及其他被移除的实验性入口点在这里没有替代品。
6. 确认 profile 能启动：运行 `dsh web` 或 `dsh --profile headless "hi"`，检查插件列表没有因为已移除的包而报错。
