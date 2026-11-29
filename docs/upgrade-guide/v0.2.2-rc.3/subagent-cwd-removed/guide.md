---
kind: upgrade-guide
description: "The `cwd` parameter of the subagent delegation tools is removed, and directory changes record `workspace-root/change`; the `working_directory` tool remains."
---
# The subagent `cwd` parameter is removed

English | [中文](guide.zh.md)

## Change

The delegation tools registered by `@deepseek-ai/dsh-tool-subagent`, and `subagent_oar`, no longer accept `cwd`: a child starts in the caller's workspace directory. A Host that needs another start directory passes a path it chose itself to `ctx.subagents.start({ cwd })`.

Directory changes are recorded as `workspace-root/change`, and stored `working-directory/change` events of earlier releases are ignored on resume: a stored Session resumes in its original project, or in the directory of its last `workspace-root/change`. The [persistence record](../../../persistence-changes/2026-11-13-workspace-root-change.md) covers stored logs and readers of earlier releases. The `working_directory` tool remains mounted, and its calls keep working.

Who observes it: prompts, skills, and evaluation sets that pass `cwd` to `subagent` or `subagent_oar`; stored Sessions whose model had changed directory or entered a worktree.

## Migration

1. Remove `cwd` from `subagent` and `subagent_oar` calls and name the subdirectory in the task.
2. In a stored Session that resumed in its original project, return to its worktree through the forge panel's worktree controls or a Host call to `ctx.sessionWorktrees.enter`.
3. Confirm: the tool list of a first request has no `cwd` property on `subagent`, and `working_directory` is still offered.
