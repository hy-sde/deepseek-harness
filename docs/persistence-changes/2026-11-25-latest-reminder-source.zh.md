---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-11-25-latest-reminder-source

[English](2026-11-25-latest-reminder-source.md) | 中文

## 概述

记录聊天模式在用户输入之后追加的日期、星期、平台和语言一行。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-11-25-latest-reminder-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-13-trim-removed-bundle-payload-variants"
    after: "ee68d7eb4735ef1deda3b2bfe168f4df9e304f8b318bb7fe486921611b8250de"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-13-trim-removed-bundle-payload-variants"
    after: "4a5e2656c2f25e600043fe6ca65a9d8576ce51f6ac317b7904c945e3905e0264"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-13-trim-removed-bundle-payload-variants"
    after: "d71c334469a881f9a1eaa31af2c4e25917c0bbe76c3410bcb584fb3010eadbd2"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-13-trim-removed-bundle-payload-variants"
    after: "0ecca6224adbaa3e586531069e707ae745b07c1d0baf86e58323c6051943aa5c"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

latest-reminder 来源新增一个判别变体，不改变已有消息载荷。已发布的 V4 读取方保留未知生产方的来源元数据和消息内容；当前读取方继续接受已有来源。这一行是建议性的 user 角色上下文，使用 time-context 已在使用的快照形式，不是新的控制事件，因此 Session 格式版本保持不变。

<a id="verification"></a>
## 验证

latest-reminder 的单元测试和 headless Loader 测试覆盖所记录的来源与文本：14 个单元测试和 1 个组合测试通过。chat-preset Web 快照重放了一个含有该记录的 Session：3 个测试通过。

<a id="dev-note"></a>
## 开发备注

无。
