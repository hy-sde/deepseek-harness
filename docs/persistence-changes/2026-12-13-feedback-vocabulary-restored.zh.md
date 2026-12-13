---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-13-feedback-vocabulary-restored

[English](2026-12-13-feedback-vocabulary-restored.md) | 中文

## 概述

把三个冻结的反馈事件类型恢复到 Session 事件词表：`feedback/record`、`feedback/message-put` 与 `feedback/message-delete`。Harness 不再写入这些事件，保留声明是为了让早期版本写入的 Session 日志仍然可读。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-13-feedback-vocabulary-restored
baseline: false
changes:
  - root: "event:feedback/message-delete"
    previous: "2026-11-13-trim-removed-bundle-payload-variants"
    after: "3ee93b06f3a125850337602bcdf155d2538c43a5c944ec55b1b3c365152d6796"
    decision: same-version
  - root: "event:feedback/message-put"
    previous: "2026-11-13-trim-removed-bundle-payload-variants"
    after: "b5086d249e8502e9ead1d39156bb8d559bde7951cac0f14ce150345b4e42a2bf"
    decision: same-version
  - root: "event:feedback/record"
    previous: "2026-11-13-trim-removed-bundle-payload-variants"
    after: "b54940ff095c17e874c5be03815f4c2145a256cf3a1d34dae4ab2f7769dfffe8"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

格式版本不变。持久化读取路径会拒绝不在 `SessionEventMap` 中的事件类型，除非该记录带有 `ignorable` 标记，因此删除这些声明会让早期日志无法读取。各负载保持上次提交的形状，不写入任何新数据。

<a id="verification"></a>
## 验证

`gen-persistence-catalog --check` 报告生成的词表、模式与持久化文档均为最新；恢复已发布产物的测试套件全部通过：`session-format-catalog`、`session-format-v0-to-v1`、`session-format-v3-to-v4` 与 `session-persistence-jsonl`。

<a id="dev-note"></a>
## 开发备注

无。
