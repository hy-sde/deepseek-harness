---
kind: upgrade-guide
description: "The distribution no longer ships the ACP editor integration, the TypeScript SDK and its server, the unselected experimental plugins, or the hosted SaaS connectors."
---

# Editor integration, SDK packages, and unselected plugins are no longer shipped

English | [中文](guide.zh.md)

## Change

This distribution keeps a smaller set of packages. Removed: the ACP packages (`dsh-acp`, `dsh-acp-app`) with the `acp` profile, the SDK packages (`dsh-sdk-client`, `dsh-sdk-protocol`, `dsh-sdk-jsonrpc-server`, `dsh-sdk-app`, `dsh-sdk-minimal`, `dsh-subagent-dsh-sdk`) with the `sdk` and `sdk-minimal` profiles, every experimental package except `dsh-experimental-webworker-runtime` and `dsh-experimental-webworker-packer`, and the hosted connectors `dsh-feishu`, `dsh-dingtalk`, `dsh-wecom`, `dsh-linear`, `dsh-notion`, `dsh-tencent-docs`, `dsh-tencent-meeting`, `dsh-cli-account`, and `dsh-upstream-skills`. The on-demand bundle installer therefore offers no bundle. The retired list now covers the three removed profile bundles (`dsh-acp-app`, `dsh-sdk-app`, `dsh-sdk-minimal`), the removed optional ones (`dsh-cua-bundle`, `dsh-cua-mcp`, `dsh-timeline`, `dsh-experimental-badge-skill-bundle`, `dsh-experimental-session-titles-bundle`, `dsh-experimental-inspector-profile`, `dsh-deepseek-chat-import`, `dsh-experimental-auto-review`, `dsh-experimental-terminal-bundle`, `dsh-experimental-voice-input-bundle`, `dsh-experimental-plugin-market-bundle`, `dsh-experimental-cot-translation-bundle`, `dsh-experimental-session-search`, `dsh-experimental-ralph-bundle`, `dsh-experimental-liveshare`, `dsh-experimental-tool-worktree`, `dsh-experimental-forge-bundle`), and the removed on-demand ones (`dsh-subagent-codex`, `dsh-subagent-claude-code`). The plugin manager ranks, badges, and hides no bundle this distribution stopped shipping, so its page lists no package that cannot load.

Most people need no migration: app boot rewrites a shipped `web` or `headless` profile template it recognizes and drops retired bundles, so an existing profile loses those rows on the next launch and keeps starting. A profile that names a removed package directly, or a client plugin that imports one of the removed entry points, fails to load that plugin and reports it.

## Migration

1. Remove every row for a package this distribution no longer carries from your profile's bundle list and plugin table. Run `pnpm ls` in the profile directory to see what it still resolves.
2. Replace an editor workflow that used the `acp` profile with the headless profile: `dsh --profile headless "<task>"` runs one task and prints its turn, and `--json` adds the machine-readable events an external tool needs.
3. Replace a TypeScript SDK integration with a headless run or with the Web host's HTTP API, which the Web client itself uses. `dsh-sdk-client`, `dsh-sdk-protocol`, and `dsh-sdk-jsonrpc-server` are gone, along with `dsh-subagent-dsh-sdk` and the `sdk`/`sdk-minimal` profiles.
4. Replace a hosted connector plugin with its Model Context Protocol server where the vendor publishes one; the generic MCP client and the MCP catalog stay.
5. Rebuild each client plugin you wrote against the current packages. `dsh-experimental-api-speech-to-text`, `dsh-experimental-badge-skill-bundle`, `dsh-experimental-inspector-profile`, and the other removed experimental entry points have no replacement here.
6. Confirm the profile starts: launch `dsh web` or `dsh --profile headless "hi"` and check that the plugin list shows no error for a removed package.
