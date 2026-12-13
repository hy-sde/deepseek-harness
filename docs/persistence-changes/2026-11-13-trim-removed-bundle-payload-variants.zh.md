---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-11-13-trim-removed-bundle-payload-variants

[English](2026-11-13-trim-removed-bundle-payload-variants.md) | 中文

## 概述

记录裁剪后的载荷联合类型——LiveShare 的 share-viewer principal 与 session-titles 的请求变体——以及本树历史链上此前没有对应记录的四个根：fork 移除反馈后端时去掉的三个反馈事件根，以及本次上游区间新增的 subagent decision 事件。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-11-13-trim-removed-bundle-payload-variants
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-24-session-auto-resume-source"
    after: "963739ed27a9562e59dbac2250b5943da005ab94305dbf55495d9cc73b7a1d09"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-24-session-auto-resume-source"
    after: "d2d3f7500681523831d4079b9b1f344bdb1b3763e7cd3103ec7e5114b15876a2"
    decision: same-version
  - root: "event:feedback/message-delete"
    previous: "2026-09-11-initial"
    after: null
    decision: same-version
  - root: "event:feedback/message-put"
    previous: "2026-09-11-initial"
    after: null
    decision: same-version
  - root: "event:feedback/record"
    previous: "2026-09-11-initial"
    after: null
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-24-session-auto-resume-source"
    after: "19792ba7f5391f4c1b5e8c442613df9e89e7fa4c00300417ea24bcd440392bdd"
    decision: same-version
  - root: "event:subagent/decision"
    previous: null
    after: "a9a2c36e52f30a77046d717349b884d55cae1e12406000c5a00956da6eeb4419"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-24-session-auto-resume-source"
    after: "f47fedbe305b27f0a31713eb7ccf1017d344a00e425da91b68b52ad853cad2f9"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

载荷收窄只影响编译期联合类型；运行时对来源与 title-llm 消息列表的解析保持结构化，不枚举 principal 种类或消息变体。带有 share-viewer principal 或已移除的 title-llm 变体的旧会话日志仍按原样载入：来源 kind 仍为 'user'，多余字段作为惰性数据随行。本树不发布反馈后端，因此没有任何现有写入方产生这三个反馈事件，也没有组件依据它们分支。subagent decision 事件是新增的，只有新的写入方会产生它。SESSION_FORMAT_VERSION 不变。

<a id="verification"></a>
## 验证

pnpm run persistence-changes --check 报告 67 个根与 39 条历史记录相符，且唯一链路终止于本树。pnpm exec vitest run packages/session/session-format-v3-to-v4/tests packages/session/session-persistence/tests 覆盖已发布格式迁移下的来源与消息往返。

<a id="dev-note"></a>
## 开发备注

无。
