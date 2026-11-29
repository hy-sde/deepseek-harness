---
kind: upgrade-guide
description: "子代理委派工具的 `cwd` 参数被移除，目录变更记录为 `workspace-root/change`；`working_directory` 工具保留。"
---
# 子代理的 `cwd` 参数被移除

[English](guide.md) | 中文

## 变更

`@deepseek-ai/dsh-tool-subagent` 注册的委派工具以及 `subagent_oar` 不再接受 `cwd`：子代理从调用方的工作区目录启动。需要其他起始目录的 Host 把自己选定的路径传给 `ctx.subagents.start({ cwd })`。

目录变更记录为 `workspace-root/change`，早期版本存储的 `working-directory/change` 事件在恢复时被忽略：已存储的 Session 在原始项目中恢复，或留在最近一条 `workspace-root/change` 的目录。[持久化记录](../../../persistence-changes/2026-11-13-workspace-root-change.zh.md)说明已存储日志的读法和早期版本读者的行为。`working_directory` 工具仍然挂载，调用继续有效。

受影响的对象：向 `subagent` 或 `subagent_oar` 传 `cwd` 的提示词、技能与评测集；模型切换过目录或进入过工作树的已存储 Session。

## 迁移

1. 从 `subagent` 与 `subagent_oar` 调用中移除 `cwd`，把子目录写进任务。
2. 在原始项目中恢复的已存储 Session 里，通过 forge 面板的工作树控件或 Host 调用 `ctx.sessionWorktrees.enter` 回到它的工作树。
3. 确认：首个请求的工具列表中 `subagent` 没有 `cwd` 属性，且仍提供 `working_directory`。
