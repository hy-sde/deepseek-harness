---
kind: upgrade-guide
description: "Partial code-review fan-out now returns reject instead of ship, and orchestration terminates bounded review cycles."
---

# Partial code reviews fail closed

English | [中文](guide.zh.md)

## Change

The `review` tool previously could return `ship` when one reviewer completed successfully and another assigned reviewer failed. It now returns `reject` whenever any assigned reviewer fails, so `ship` always represents complete fan-out.

The orchestration policy now starts with a full staged review, uses verify mode after blocking findings are fixed, and treats `ship` as terminal. The review tool refuses another staged review after `ship` or after `reviewGate.maxReviewPasses` calls for the current repository HEAD (default `3`). Non-blocking P3 findings become follow-up work instead of reopening the delivery review.

## Migration

1. Remove automation that accepts a `review` result with `verdict: "ship"` while `errors` is non-empty. Handle the new `reject` as incomplete review evidence.
2. If the default three-pass review cycle is unsuitable, set the positive integer `reviewGate.maxReviewPasses` in the `@deepseek-ai/dsh-orchestration-policy` Cordis row.
3. Confirm the migration by causing one assigned reviewer to fail: `review` must return `verdict: "reject"` with the failed slice in `errors`. Then configure a two-pass limit and confirm that the third staged review on the same HEAD is refused.
