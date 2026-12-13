---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-13-feedback-vocabulary-restored

English | [中文](2026-12-13-feedback-vocabulary-restored.zh.md)

## Summary

Restores the three frozen feedback event types to the Session event vocabulary: `feedback/record`, `feedback/message-put`, and `feedback/message-delete`. The harness no longer writes them; the declarations stay so that Session logs written by earlier releases remain readable.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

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
## Compatibility

The format version does not change. The persistence read path refuses an event type outside `SessionEventMap` unless the record carries the `ignorable` marker, so removing the declarations made earlier logs unreadable. The payloads keep their last committed shape and nothing new is written.

<a id="verification"></a>
## Verification

`gen-persistence-catalog --check` reports the generated vocabulary, the schema, and the persistence documents up to date, and the suites that restore released artifacts pass: `session-format-catalog`, `session-format-v0-to-v1`, `session-format-v3-to-v4`, and `session-persistence-jsonl`.

<a id="dev-note"></a>
## Dev Note

None.
