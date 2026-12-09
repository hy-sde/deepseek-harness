---
kind: upgrade-guide
description: "The distribution no longer ships the Plugins page, the plugin market and recommendations, the `dsh plugin` command, the documentation website, or the release and organization workflows."
---

# Runtime plugin management and the documentation website are no longer shipped

English | [中文](guide.zh.md)

## Change

This distribution keeps no runtime plugin management. The `dsh plugin` command, which forwarded to pnpm inside a profile, is gone; so are the sidebar Plugins page that installed, enabled, disabled, and removed bundles, the plugin market, the personalized recommendation cards, and the action cards that presented them. Bundles are selected in the profile's static Cordis YAML again. The Shell, Agent loop and Subagent settings that the Plugins page hosted, and each MCP connector's account, are now pages in the Settings panel.

The documentation website (`website/`) and the gates that projected Markdown into it are removed; the Markdown documentation stays. `.github/workflows` holds one keyless gate instead of the release, sandbox, platform, issue, and stale-pull-request lanes.

A profile that lists a removed package, or a client plugin that registers into one of the removed slots (`plugins.item`, `plugins.bundle.config`, `plugins.row.config`, `plugins.detail.badge`, `plugins.bundle.activation`, `plugins.add.actions`), now loads without that surface. A script that calls `dsh plugin` fails with an unknown command.

## Migration

1. Add or remove a package by editing the profile's `cordis.patch.yml` or overlay and its `package.json`, then run `pnpm install` in the profile directory. `dsh plugin add <package>` and `dsh plugin list` no longer exist; `pnpm ls` in the profile directory lists what it resolves.
2. Open Settings to change the shell command timeout and per-stream output cap, the agent loop's parallel tool-call cap, and the subagent limits. Each registered MCP connector account appears there as its own page.
3. Rewrite a client plugin that registered into `plugins.item`, `plugins.bundle.config`, `plugins.row.config`, or `plugins.bundle.activation` to register a `settings.section` page instead, and delete its `plugins.detail.badge` registration.
4. Delete a local copy of `website/` and any workflow or script that ran a removed lane; `pnpm run test:docs` now covers the Markdown documentation alone.
5. Confirm the upgrade: `dsh web` starts, the sidebar shows no Plugins row, Settings lists the Shell, Agent loop and Subagent sections, and `dsh plugin` reports an unknown command.
