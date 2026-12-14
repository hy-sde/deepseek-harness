---
description: "The experimental group map: publicly installable pre-stable prototypes."
kind: "package-group"
---

# packages/experimental

English | [中文](README.zh.md)

## Summary

Install and compose experimental capabilities explicitly, without a product-support commitment. Package naming and publication follow the [experimental package policy](../../scripts/experimental-package-policy.ts). The [optional-bundle rule](../../.agents/notes/implemented/architecture/2026-09-21-experimental-capabilities-as-optional-bundles.md) determines which capabilities ship switched off with the installation for explicit selection in the GUI plugin manager’s Official group; the Liveshare owner bundle and its shared protocol package are among them. The plugin manager page owns which bundles appear by default and how to enable hidden ones.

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

Promotion requires a named product role, documented public behavior and limitations, current consumers, release contents, and test evidence. Move the package to its product group and update affected consumers together. The [subtree rules](AGENTS.md) govern package naming, dependency isolation, and publication.

-----

<a id="packages"></a>
## Packages

| Package | Role | ctx key |
|---|---|---|
| `office-frame-forwarding-bundle` | Optional Desktop native read-only Office preview | — |
| `client-ui-office-frame-forwarding` | Authorized native read-only Office viewing | `ctx.officePreview` |
| [`frame-forwarding`](frame-forwarding/README.md) | Native frame forwarding for Host plugins through Desktop shared textures | `ctx.frameForwarding` |
| `tool-session-query` | Workspace-authorized model session search, trace, and event reads | — |
| `session-search` | Optional experimental global session search tools | — |
| `session-auto-resume` | Optional resumption of the Sessions a Host restart interrupted, with a Web recovery card | `ctx.sessionAutoResume` |
| `ralph-bundle` | Optional repeated delegation with an isolated workflow engine | — |
| `terminal-bundle` | Optional global persistent terminal tools | — |
| `badge-skill-bundle` | Optional powered-by-dsh badge skill | — |
| `session-titles-bundle` | Optional titles following human prompts in a conversation | — |
| `hook-protocol` | Hook bridge wire types and durable events | — |
| `hooks-claude-code` | Claude Code hook bridge | — |
| `hooks-codex` | Codex hook bridge | — |
| `webhook` | Authenticated delivery dispatch and Workspace Session creation | `ctx.webhookRuntime` |
| `webhook-github` | Signed GitHub webhook ingress | — |
| `session-title-all-prompts-llm` | Session titles from all human prompts | — |
| [`llm-mock`](llm-mock/README.md) | Keyless mock model route with a fixed reply | — |
| `tool-terminal` | Persistent terminal tools | — |
| `terminal-panel` | Agent terminals in the Web sidebar and read-only user terminal tools | — |
| `tool-ralph` | Bounded repeated delegated tasks | — |
| `skill-badge` | The powered-by-dsh badge skill | — |
| `translator` | Anonymous Google and Bing text translation | `ctx.translator` |
| `client-ui-cot-translation` | Expanded reasoning translation and original-text controls | `ctx.cotTranslation` |
| `cot-translation-bundle` | Default-disabled reasoning translation composition | — |
| `speech-to-text` | Named speech recognition providers | `ctx.speechToText` |
| `speech-to-text-sensevoice` | Managed local SenseVoice inference | — |
| `api-speech-to-text` | Authenticated transient transcription Remote | `ctx.speechController` |
| `client-ui-voice-input` | Microphone capture and guarded draft insertion | — |
| `client-ui-connectors` | Default-disabled Connectors tab of the Plugins page: lists, installs, and opens the official connectors and manages custom MCP servers | — |
| `plugin-market-bundle` | Default-disabled optional custom plugin indexes: the index service and the Discover tab | — |
| `liveshare` | Opt-in LiveShare host bundle: Relay-backed Session sharing at the `view` or `write` tier, with forking and attachment uploads as independent switches | injects `connection`; serves the viewer page through the Host's web resources |
| `liveshare-protocol` | Wire frames and the identity contract shared by the owner bundle and the Relay | library and protocol — no ctx key |
| `voice-input-bundle` | Default-disabled optional voice input composition | — |
| [`text-to-speech`](text-to-speech/README.md) | Named speech synthesis providers | `ctx.textToSpeech` |
| `text-to-speech-deepseek` | DeepSeek cloud speech synthesis | — |
| [`read-aloud`](read-aloud/README.md) | Segment planning and paced synthesis Remote for assistant replies | `ctx.readAloud` |
| `client-ui-read-aloud` | Read aloud control in the message action row | — |
| [`read-aloud-bundle`](read-aloud-bundle/README.md) | Default-disabled optional read-aloud composition | — |
| `client-ui-stats` | Per-turn and per-step context, timing, cache, and tool cost for Web | — |
| `client-ui-sidechat` | `/side` forks the conversation into a side conversation in the right Sidebar | — |
| `auto-review` | Explicit Web layer for same-model review before each native or PTC inner tool call | — |
| `subagent-oar` | Run standalone external coding-agent tasks through OAR | `ctx.subagents` |
| `tool-subagent-oar` | Select a configured external agent for each delegated task | `ctx.tools` |
| `claude-code-mods` | Run Claude Code mods as plugins: their hook chains on harness extension points and a band above the prompt | `ctx.claudeCodeMods` |
| `client-ui-claude-code-mods` | The Web band that draws a mod's tree above the prompt and sends button clicks back | — |
| CUA | Application/window objects, authorized execution, and permission controls. | `ctx.cuaAccess` |
| macOS CUA | Swift native execution and platform preparation. | `ctx.computerUse` |
| Windows CUA | Native application and window operations through Windows UI Automation. | `ctx.computerUse` |
| `cua-bundle` | Optional Computer Use switch for PTC sessions | — |
| `cua-mcp` | Computer Use as an MCP stdio server for external agent harnesses, served by the `cua-mcp` profile | — |
| `timeline` | Task trees, progress bars, and interval reports for the current session | `ctx.timeline` |
| `computer-use-cua-driver-mcp` | Use an installed Cua Driver through MCP | `ctx.computerUse` |
| `computer-use-cua-driver-native` | Embed the Cua Driver native npm runtime | `ctx.computerUse` |
| `browser-use-playwright-mcp` | Playwright browser tools over MCP | `ctx.browserUse` |
| `browser-use-chrome-devtools-mcp` | Chrome DevTools inspection and browser control over MCP | `ctx.browserUse` |
| `browser-use-stagehand-native` | Stagehand browser operations with explicitly configured native models | `ctx.browserUse` |
| `browser-use-runtime` | Session-owned browser resources shared by experimental providers | — |
| `inspector` | Cross-realm CDP hub for Host debugging, Client Runtime inspection, network capture, and Cordis trees | `ctx.inspector` |
| `session-inspector` | Sidebar tables for raw Session logs and Chat nodes | — |
| `client-ui-slot-inspector` | Developer tools tab for the live Slot tree and page bound highlights | — |
| `inspector-profile` | Optional Web bundle for Session log and Chat node inspection | — |
| [`im`](im/README.md) | IM message admission, hosted sessions, the shared default session, and `im_*` tools | `ctx.im` |
| [`im-session-commands`](im-session-commands/README.md) | IM chat slash commands | — |
| [`im-telegram-store`](im-telegram-store/README.md) | Durable Telegram IM sessions | — |
| [`im-connector`](im-connector/README.md) | IM bots created at run time: platform registration, bot secrets, adapters and admission rules | `ctx.imConnector` |
| [`im-connector-lark`](im-connector-lark/README.md) | Feishu/Lark platform of the IM connector: QR-code app registration and readiness checks | — |
| [`im-connector-qq`](im-connector-qq/README.md) | QQ platform of the IM connector: QR-code bot binding and credential checks | — |
| `client-ui-im-connector` | IM bot page of the IM bundle: QR-code or credential creation, access and dispatcher editing, readiness checks | `ctx.imConnectorController` |
| [`im-bundle`](im-bundle/README.md) | Explicitly installed Feishu/Lark and QQ IM automation layer with run-time bots | — |
| `tool-worktree` | Optional bundle and model tool for creating and entering worktrees | `ctx.tools` |
| [`webworker-packer`](webworker-packer/README.md) | Builds the gzip-compressed VFS image consumed by the browser worker preview | library and CLI — no ctx key |
| [`webworker-runtime`](webworker-runtime/README.md) | Runs the harness plugin tree inside a dedicated browser worker | library and worker entry — no ctx key |
| `worktree` | Creates a named Git worktree and changes the calling Session directory | `ctx.worktrees` |
| [`sandbox-policy-git`](sandbox-policy-git/README.md) | Grants a Session in a linked worktree write access to its repository's Git directory | — |
| `exec-host-local` | Contributes a managed local execution process | registers on `ctx.execHosts` |
| `exec-host-ssh-config` | Contributes concrete OpenSSH aliases through the SSH provider | registers on `ctx.execHosts` |
| [`exec-host`](exec-host/README.md) | Runs tool-owned functions in a daemon on another machine, with calls back to host handlers | `ctx.execHosts` |
| `exec-host-ssh` | Reaches the execution host daemon over OpenSSH with strict host-key checking | registers on `ctx.execHosts` |
| `forge` | Code host provider registry with shared change request polling | `ctx.forge` |
| `forge-github` | GitHub provider that reads pull requests through the host GitHub CLI | registers a provider on `ctx.forge` |
| `forge-gitlab` | GitLab provider that reads and writes merge requests through the host GitLab CLI | registers a provider on `ctx.forge` |
| `forge-session` | Binds change requests to the Sessions that created, pushed, or tracked them | `ctx.forgeSession` |
| `client-ui-forge` | GUI panel for a Session's Git checkout, worktrees, and bound pull requests | `ctx.forgePanel` |
| `forge-bundle` | Default-disabled pull request and worktree panel composition | — |

-----

<a id="related-documentation"></a>
## Related documentation

- [Experimental publication reference](../../scripts/experimental-package-policy.ts) — public defaults and private exceptions.
- Worktrees — explicit branch and checkout creation.
- Forges — change request providers, status polling, Session bindings, and the panel.
- [Computer use](../../docs/subsystems/computer-use.md) — desktop provider choices.
- [Browser use](../../docs/subsystems/browser-use.md) — browser provider choices and Session ownership.
- [Agent Teams subsystem](../../docs/subsystems/agent-team.md) — durable Team types and the `ctx.agentTeams` service API.
- [Experimental subtree rules](AGENTS.md) — what experimental status does and does not relax.
- [Execution host subsystem](../../docs/subsystems/exec-host.md) — tool functions run in a remote daemon with host handler calls.

-----

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
