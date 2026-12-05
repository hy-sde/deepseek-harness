---
description: "Native Atom and Slot adapters for Session Controller lists, interaction state, and per-session context."
kind: "package-reference"
---
# @deepseek-ai/dsh-client-ui-session

English | [中文](README.zh.md)

## Summary

Use this package to read the Session catalog and retain information through native Slot `sources` atoms and `keyedSources` atom families. Contributions declare those two compartments and plain `props`. The h-first `SessionArea(h, { owner, children, empty?, session? })` seat passes owner data and native scoped props to `children(h, props)`. Omitting `session` inherits the surrounding binding; an explicit `SessionReference` or `undefined` overrides that subtree without acquiring or releasing a reference. It owns process-local pending-interaction policy without owning Controller transport, history, or references.

Domain plugins publish requests awaiting the user through `ctx.uiSession.registerPendingInteraction(precedence)`, and `ctx.uiSession.pendingInteractions` exposes each Session's highest-precedence request read-only. The Session status table and `sources.sessionStatus` belong to [`dsh-client-ui-session-status`](../ui-session-status/README.md).

## Table of Contents

- [Access atoms](#access-atoms)
- [Sub-services](#sub-services)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="access-atoms"></a>
## Access atoms

The package injects the Client `remoteAccess` service and publishes access atoms over its `source()`: root `keyedSources.sessionAccess(sessionId, action)` answers for one Session resource, and scoped `keyedSources.access(action)` answers for the bound Session. `ctx.uiSession.whenAccess(sessionId, action, callback)` keeps effects installed while the current Peer may call that action, with the semantics of `ctx.remoteAccess.whenAccess`. A `session-maybe` access atom contains `undefined` without a Session; callers treat that as not allowed. Global-resource access remains separate. Snapshot semantics belong to [`dsh-api-remote-access`](../../api/remote-access/README.md#client-face).

<a id="sub-services"></a>
## Sub-services

`ctx.uiSession` has the type `UiSessionService`. A package that provides a sub-service `x` as the Cordis service `uiSession.x`, read as `ctx.uiSession.x`, merges the member `x` into that interface; [`dsh-client-ui-session-status`](../ui-session-status/README.md) provides `ctx.uiSession.sessionStatus` this way.

<a id="model-experience"></a>
## Model Experience

None, as this package adapts browser-side Session state and registers nothing model-facing.

#### KV Cache effect

None; Session atoms and Slot scopes do not assemble model requests.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Pending interactions are process-local projections** — the owning Remote waterfall must replay an outstanding request after a browser reconnect.


<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
