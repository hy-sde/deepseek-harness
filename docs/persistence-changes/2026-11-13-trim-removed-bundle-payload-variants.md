---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-11-13-trim-removed-bundle-payload-variants

English | [中文](2026-11-13-trim-removed-bundle-payload-variants.zh.md)

## Summary

Removes the payload union variants contributed by the deleted LiveShare share-viewer client and the deleted session-titles bundle: the optional `principal` on `user`-kind message sources narrows to drop the `share-viewer` object, and the `session/title-llm-request` message list loses the bundle's request variant.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-11-13-trim-removed-bundle-payload-variants
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-19-cua-input-notices"
    after: "c1ecbfc1068813339e4deee0968a96d40119739cd3b5f5c9fab1f798ab3baafc"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-19-cua-input-notices"
    after: "8ddb37e8477457f30b5affdda09e8c59b2334cfe3e07fb2879e9ba98b68b64eb"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-19-cua-input-notices"
    after: "3552c1cab1a1757af878994a0410dcba9df5c4dd4628332127017eb74c0a6d75"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-19-cua-input-notices"
    after: "b796ac4cbe12c1c3078345af631804cfc04547c0771c97205c3736431b6b42cc"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

The change only narrows compile-time unions; runtime parsing of sources and title-llm message lists stays structural and does not enumerate principal kinds or message variants. A current reader of an older Session log that carries a `share-viewer` principal or the removed title-llm variant still loads the row unchanged: the source `kind` stays 'user' and the extra fields ride along as inert data. The only component that recognized the `share-viewer` principal (the deleted LiveShare client) and the only writer of the removed title-llm variant (the deleted session-titles bundle) are gone, so no current code path branches on the removed variants and no new log writes them. SESSION_FORMAT_VERSION does not change.

<a id="verification"></a>

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/session/session-format-v3-to-v4/tests packages/session/session-persistence/tests: 20 files, 405 tests passed, covering source and message round-tripping through the released format migrations. pnpm run persistence-changes --check confirms the four narrowed roots match this record and no other roots differ.

<a id="dev-note"></a>

<a id="dev-note"></a>
## Dev Note

None.
