# Agent Note: Offer web_search and web_fetch only while the selected provider is ready

Status: implemented

English | [中文](2026-09-27-web-search-offered-by-provider-readiness.zh.md)

## Problem

`dsh-tool-web` registers `web_search` whenever search is enabled, and the [web capability seam decision](2026-06-24-web-capability-seam.md) keeps it visible while the selected provider cannot run. A provider may authenticate an operation with a credential the request's model route decides, so a Session on a route without a usable credential is offered a tool whose every call fails with `WEB_PROVIDER_CREDENTIAL_MISSING`. Sessions in one Host can use different routes, a Session can switch routes between requests, and the Web app registers `web_search` once per agent preset, so no registration decision matches every request. A fetch provider with the same dependency would be offered the same way and fail the same way.

## Decision

Each role of the web capability seam owns one part of a per-step check:

- **Service Definition.** `WebSearchProvider` and `WebFetchProvider` have an optional `ready(llmProvider)` that answers whether an operation made for a model request on that chat route has a credential to send. It checks configuration only and makes no network calls. `ctx.web.searchReady(llmProvider?)` and `ctx.web.fetchReady(llmProvider?)` resolve the provider with the same rules as `search()` and `fetch()` and return its answer. A provider without `ready()` counts as ready, and a selection failure answers true because the operation reports that failure as a structured `WebError`.
- **Service Provider.** No shipped provider implements `ready()`: the public search provider and local HTTP fetch need no credential, so both count as ready on every route. A provider that does implement it checks its own configuration in the order its operation resolves it, and names no tool or prompt section.
- **Consumer.** `dsh-tool-web` registers `web_search` and `web_fetch` with [step activation conditions](../../../../packages/core/tools/README.md#conditional-tools) that ask `ctx.web.searchReady()` and `ctx.web.fetchReady()` about the route of the step's model selection. The agent loop resolves conditions before it assembles the step, so the declared tools, the `tool:web_search` and `tool:web_fetch` prompt sections, PTC program bindings, and dispatch all read the same admitted set.

A provider that reads the route decides only what its own credential rule says; with the shipped providers, `public` and `http`, nothing depends on the route and both tools stay admitted in every conversation.

Only presence decides: no credential value is read and no endpoint is contacted, so a provider that answers true on a configured key still keeps the tool admitted when that key is wrong or its endpoint cannot serve the operation. A step that does not admit a web tool also refuses calls to it as `UNKNOWN_TOOL`, so a model that repeats an earlier call reaches no provider; an operation made outside a model step resolves its credential when it runs and fails with structured `WebError` when there is none.

The request header records the assembled tools, so the agent loop announces each change through tool-registry updates. A route switch, a stored credential, or a removed one changes the next request; a returning tool loads as a deferred addition where the route supports it, and routes without tool-update support receive the complete tool list.

## Alternatives considered

**Let the provider remove `web_search` in its own assemble listener.** The seam stays unchanged, but the provider then names another package's tool, prompt section, and PTC transport, and it removes the tool even when the deployment selects another search provider, such as one a plugin registers, whose searches would succeed.

**Extend `available()`.** It is synchronous and takes no request, while this check may read an asynchronous credential store and depends on the request's route. A route-dependent `available()` would also make provider selection depend on the conversation.

**Read the route from the Session's latest `request/context` event instead of passing it.** That event records the previous request, so a new Session's first request and the first request after a model switch would be decided for the wrong route or for none.

**Register or unregister `web_search` in `dsh-tool-web`.** Registration is shared by every Session of an agent preset, while credentials depend on each request's route. Unregistering would also make `toolOrder` entries and subagent `toolFilter` restrictions that name `web_search` fail.

**Remove `web_search` from the assembled request.** A `system-prompt/assemble` listener could drop the declaration and its section, but the tool would stay executable, so a model that repeats an earlier call would still run it, and PTC programs would still bind it. Prompt assembly also no longer carries tool declarations.

**Keep the tool offered and fail at execution.** The model spends a call on an operation that cannot authenticate, and the failure repeats on every attempt.

**Probe the credential or endpoint before offering the tool.** A network request per model request adds latency and cost; the user controls configuration, not its validity at that moment.

## Consequences

`dsh-web` gains public members: the optional `ready()` of both provider interfaces, `WebRuntime.searchReady()`, and `WebRuntime.fetchReady()`. Each readiness method is the smallest query its one consumer needs, which is how the [observation-surface decision](../../archived/simplification/2026-07-04-drop-unconsumed-web-observation-surface.md) lets a status query return; neither reports availability or selection failures. With the shipped providers implementing no `ready()`, both tools stay admitted in every step, so readiness changes nothing a person sees today; a plugin provider that implements it turns the check on for its own capability. A step that does not admit a web tool leaves it out of PTC program bindings too. Removing a tool on an unchanged route changes the declared tools and misses the prompt cache once; a model switch already invalidates it.

Unit tests pin each role: [web.spec.ts](../../../../packages/web/web/tests/web.spec.ts) covers which provider `searchReady()` and `fetchReady()` ask, the answer for a provider without `ready()`, and the answer on selection failure; [tool-web.spec.ts](../../../../packages/web/tool-web/tests/tool-web.spec.ts) resolves step admission of both tools through the real prompt, tool, and executor services, including the `UNKNOWN_TOOL` refusal of a call in a step that withheld the tool.
