---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-11-13-trim-removed-bundle-payload-variants

English | [中文](2026-11-13-trim-removed-bundle-payload-variants.zh.md)

## Summary

Records the trimmed payload unions — the LiveShare share-viewer principal and the session-titles request variant — together with the four roots this tree's chain carried no record for: the three feedback event roots the fork's feedback-backend removal took out, and the subagent decision event the harvested upstream range added.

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
## Compatibility

The payload narrowing only touches compile-time unions; runtime parsing of sources and title-llm message lists stays structural and does not enumerate principal kinds or message variants. A current reader of an older Session log that carries a share-viewer principal or the removed title-llm variant still loads the row unchanged: the source kind stays 'user' and the extra fields ride along as inert data. The feedback backend is not shipped by this tree, so no current writer emits the three feedback events, and no component branches on them. The subagent decision event is additive and only new writers produce it. SESSION_FORMAT_VERSION does not change.

<a id="verification"></a>
## Verification

pnpm run persistence-changes --check reports 67 roots matching 39 history records, with the single chain ending at this tree. pnpm exec vitest run packages/session/session-format-v3-to-v4/tests packages/session/session-persistence/tests covers source and message round-tripping through the released format migrations.

<a id="dev-note"></a>
## Dev Note

None.
