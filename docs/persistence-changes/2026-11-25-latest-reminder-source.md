---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-11-25-latest-reminder-source

English | [中文](2026-11-25-latest-reminder-source.zh.md)

## Summary

Records the date, weekday, platform, and language line that the chat preset appends behind user input.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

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
## Compatibility

The latest-reminder source adds a discriminator variant without changing existing message payloads. Released V4 readers preserve unknown producer source metadata and message content; current readers continue to accept existing sources. The line is advisory user-role context in the snapshot form that time-context already uses, not a new control event, so the Session format version remains unchanged.

<a id="verification"></a>
## Verification

The latest-reminder unit and headless Loader tests cover the recorded source and text: 14 unit tests and 1 composition test passed. The chat-preset Web snapshot replays a Session that holds one such record: 3 tests passed.

<a id="dev-note"></a>
## Dev Note

None.
