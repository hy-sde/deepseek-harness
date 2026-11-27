---
kind: upgrade-guide
description: "代码评审部分扇出现在返回 reject 而非 ship，编排也会终止有界评审循环。"
---

# 部分代码评审采用 fail-closed

[English](guide.md) | 中文

## 变更

`review` 工具过去可能在一个评审者成功完成、另一个已分配评审者失败时返回 `ship`。现在，只要任何已分配评审者失败，它就返回 `reject`，因此 `ship` 始终代表完整扇出。

编排策略现在先执行完整的暂存评审，在修复阻塞性 findings 后使用验证模式，并把 `ship` 视为终态。评审工具在得到 `ship` 后，或对当前仓库 HEAD 调用达到 `reviewGate.maxReviewPasses`（默认 `3`）后，会拒绝再次执行暂存评审。非阻塞 P3 findings 转为后续工作，不再重启本次交付评审。

## 迁移

1. 删除在 `errors` 非空时仍接受 `verdict: "ship"` 的自动化逻辑。把新的 `reject` 作为评审证据不完整处理。
2. 如果默认三次评审循环不合适，请在 `@deepseek-ai/dsh-orchestration-policy` 的 Cordis 配置行中把 `reviewGate.maxReviewPasses` 设为正整数。
3. 通过让一个已分配评审者失败来确认迁移：`review` 必须返回 `verdict: "reject"`，并在 `errors` 中列出失败切片。然后配置两次调用上限，确认同一 HEAD 上的第三次暂存评审被拒绝。
