---
description: "The experimental group map: publicly installable pre-stable prototypes."
kind: "package-group"
---

# packages/experimental

English | [中文](README.zh.md)

## Summary

Install and compose experimental capabilities explicitly, without a product-support commitment. Package naming and publication follow the [experimental package policy](../../scripts/experimental-package-policy.ts). The [optional-bundle rule](../../.agents/notes/implemented/architecture/2026-09-21-experimental-capabilities-as-optional-bundles.md) determines which capabilities ship switched off with the installation for explicit selection in the GUI plugin manager’s Official group; the Liveshare owner bundle and its shared protocol package are among them. The [plugin manager page](../client/ui-plugin-manager/README.md#use-this-package) owns which bundles appear by default and how to enable hidden ones.

## Table of Contents

- [Experimental, optional, and Official](#status)
- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="status"></a>
## Experimental, optional, and Official

**Experimental** means the complete public capability remains under evaluation and is not a product-support commitment. Its behavior or API may change, and the capability may be withdrawn; engineering, security, documentation, testing, and released-data obligations still apply. A package belongs here only when its entire public contract is experimental or internal-only; an experimental option inside a product package stays with that product role.

**Optional** means a user explicitly selects the capability. **Official** means the project maintains and lists the package in the Plugins page. Neither describes maturity; publication, default installation, and GUI visibility do not determine maturity either. Product packages outside this group have maintained product roles, while their public APIs still follow the repository's pre-stable policy.

Promotion requires a named product role, documented public behavior and limitations, current consumers, release contents, and test evidence. Move the package to its product group, apply that group's naming rules, and update affected consumers together. The [subtree rules](AGENTS.md) govern dependency isolation and publication.

-----

<a id="packages"></a>
## Packages

| Package | Role | ctx key |
|---|---|---|
| ``tool-session-query`` | Workspace-authorized model session search, trace, and event reads | — |
| ``hook-protocol`` | Hook bridge wire types and durable events | — |
| ``hooks-claude-code`` | Claude Code hook bridge | — |
| ``hooks-codex`` | Codex hook bridge | — |
| ``session-title-all-prompts-llm`` | Session titles from all human prompts | — |
| ``session-titles-bundle`` | Optional titles following human prompts in a conversation | — |
| ``deepseek-chat-import`` | Optional upload of DeepSeek website chat exports as Sessions in a chosen Workspace | `ctx.deepseekChatImport` |
| ``tool-terminal`` | Persistent terminal tools | — |
| ``tool-ralph`` | Bounded repeated delegated tasks | — |
| ``skill-badge`` | The powered-by-dsh badge skill | — |
| ``badge-skill-bundle`` | Optional powered-by-dsh badge skill | — |
| ``speech-to-text`` | Named speech recognition providers | `ctx.speechToText` |
| ``speech-to-text-sensevoice`` | Managed local SenseVoice inference | — |
| ``api-speech-to-text`` | Authenticated transient transcription Remote | `ctx.speechController` |
| ``client-ui-stats`` | Per-turn and per-step context, timing, cache, and tool cost for Web | — |
| ``subagent-oar`` | Run standalone external coding-agent tasks through OAR | `ctx.subagents` |
| ``tool-subagent-oar`` | Select a configured external agent for each delegated task | `ctx.tools` |
| ``claude-code-mods`` | Run Claude Code mods as plugins: their hook chains on harness extension points and a band above the prompt | `ctx.claudeCodeMods` |
| `client-ui-claude-code-mods` | The Web band that draws a mod's tree above the prompt and sends button clicks back | — |
| `CUA` | Application/window objects, authorized execution, and permission controls. | `ctx.cuaAccess` |
| Windows CUA | Native application and window operations through Windows UI Automation. | `ctx.computerUse` |
| ``cua-bundle`` | Optional Computer Use switch for PTC sessions | — |
| ``cua-mcp`` | Computer Use as an MCP stdio server for external agent harnesses, served by the `cua-mcp` profile | — |
| ``timeline`` | Task trees, progress bars, and interval reports for the current session | `ctx.timeline` |
| ``computer-use-cua-driver-mcp`` | Use an installed Cua Driver through MCP | `ctx.computerUse` |
| ``computer-use-cua-driver-native`` | Embed the Cua Driver native npm runtime | `ctx.computerUse` |
| ``browser-use-playwright-mcp`` | Playwright browser tools over MCP | `ctx.browserUse` |
| ``browser-use-chrome-devtools-mcp`` | Chrome DevTools inspection and browser control over MCP | `ctx.browserUse` |
| ``browser-use-stagehand-native`` | Stagehand browser operations with explicitly configured native models | `ctx.browserUse` |
| ``browser-use-runtime`` | Session-owned browser resources shared by experimental providers | — |
| ``inspector`` | Cross-realm CDP hub for Host debugging, Client Runtime inspection, network capture, and Cordis trees | `ctx.inspector` |
| ``session-inspector`` | Sidebar tables for raw Session logs and Chat nodes | — |
| ``inspector-profile`` | Optional Web bundle for Session log and Chat node inspection | — |
| [`webworker-packer`](webworker-packer/README.md) | Builds the gzip-compressed VFS image consumed by the browser worker preview | library and CLI — no ctx key |
| [`webworker-runtime`](webworker-runtime/README.md) | Runs the harness plugin tree inside a dedicated browser worker | library and worker entry — no ctx key |
| ``forge`` | Code host provider registry with shared change request polling | `ctx.forge` |
| ``forge-github`` | GitHub provider that reads pull requests through the host GitHub CLI | registers a provider on `ctx.forge` |
| ``forge-gitlab`` | GitLab provider that reads and writes merge requests through the host GitLab CLI | registers a provider on `ctx.forge` |
| ``forge-session`` | Binds change requests to the Sessions that created, pushed, or tracked them | `ctx.forgeSession` |

-----

<a id="related-documentation"></a>
## Related documentation

- [Experimental publication reference](../../scripts/experimental-package-policy.ts) — public defaults and private exceptions.
- [Computer use](../../docs/subsystems/computer-use.md) — desktop provider choices.
- [Browser use](../../docs/subsystems/browser-use.md) — browser provider choices and Session ownership.
- [Agent Teams subsystem](../../docs/subsystems/agent-team.md) — durable Team types and the `ctx.agentTeams` service API.
- [Experimental subtree rules](AGENTS.md) — what experimental status does and does not relax.

-----

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
