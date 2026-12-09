# Agent Note: Web provider selection - independent menus over registered providers

Status: implemented

English | [中文](2026-10-29-web-provider-selection.zh.md)

## Problem

The web service selects search and fetch providers through two independent fields, `web.searchProvider` and `web.fetchProvider`. A settings control that writes both at once ties fetch billing and target access policy to the search choice, and a control that offers only the DeepSeek choices it knows cannot select a provider that another plugin registers. A picker over registered providers needs the Host to report them, and the [web capability seam](2026-06-24-web-capability-seam.md) has no availability observation for it to reuse.

## Decision

Users choose search and fetch providers independently from the Host's registered provider lists. The shipped composition pins `searchProvider: public` and `fetchProvider: http`, and those two providers are the only ones this branch ships; the per-route preference the service applies before a configured id names ids that no shipped provider registers, so the pin decides.

### Registered providers are observable; availability is not

`WebSearchProvider` and `WebFetchProvider` carry an optional `title`, the provider's display name, and an optional localized `description` of what the provider suits and what it costs or cannot do. `ctx.web.listProviders()` returns `{ search, fetch }`, each a registration-ordered list of `{ id, title?, description? }` entries, and the `web` Remote namespace exposes it as `web/listProviders`. Every registration and disposal emits the payload-free `web/providers-changed` event after the registry changes; the web service contains listener failures, so an observer cannot veto a registry change. [dsh-api-remotes](../../../../packages/api/remotes/README.md) mounts the namespace and forwards the event, and Clients re-read the list after each notification and reconnect.

The lists include providers whose `available()` answers false. A picker shows what can be pinned, including a provider whose credential the user has not configured yet, whereas availability depends on per-request facts such as the Session's model route and credential state. Availability therefore stays an execution result: `search()` and `fetch()` resolve the configured provider at call time and throw the structured `WebError`, as the seam note records. The tool layer still never enumerates providers.

### Independent selection

The Web search and fetch page writes `web.searchProvider` from its Search menu and `web.fetchProvider` from its Fetch menu. Each menu lists every registered provider for its capability by `title` (or `id` when `title` is absent), so plugin providers appear without page changes, and a selected id that the Host does not register stays visible as such. That page's fixed order for official providers, and the DeepSeek providers it names, described a composition this branch no longer ships: the public search provider (`public`) and local HTTP fetch (`http`) are the only shipped providers, and each registers no `title` either. Other providers follow in Host registration order. Selecting the deployment's composed provider clears the stored override instead of storing a duplicate value. The `settings page README` owns the page's controls.

Every registered provider is listed; a provider has no flag that keeps it out of the menus. This note supersedes the [Search and Fetch API decision](../../archived/feature/2026-10-15-deepseek-search-fetch-api.md)'s rejection of listing every registered provider in a settings dropdown. Independent menus must offer providers that other plugins register, and the display metadata that listing needs is only the optional `title` and `description`. The description lives on the registration rather than in the page's dictionaries so that official and plugin providers explain themselves through one field, and a new provider needs no page change to describe its trade-offs.

### Defaults and stored selections

The [base composition](../../../../packages/bundle/base/cordis.patch.yml) pins `searchProvider: public` and `fetchProvider: http`, so a shipped deployment never resolves a provider by route. The service still consults the route first: with no configured id it prefers the id mapped to the request's model route, and those ids — `deepseek-official` and `deepseek-search-api` — name the DeepSeek providers this branch no longer ships, so the preference matches no registered provider and selection falls through to the single usable one. `dsh-tool-web` passes the route of the calling Session's latest model request into each search request, and `searchReady()` selects with the route of the step being prepared, so readiness and execution name the same provider.

A stored selection, whether in the settings document or in a deployment's own composition, wins over the shipped default, and an upgrade does not rewrite it. A selection is never replaced at execution: when the selected provider is missing, unavailable, or fails, the operation fails with its structured error and does not fall back to another search or fetch provider. A fallback would send the query and credential to an endpoint the user did not choose and change billing without notice.

### The released Messages-search event

The Messages search provider is gone, and the session format keeps its `web/deepseek-search-llm-request` declaration so a Session recorded before the trim still decodes; nothing writes that event now.

## Alternatives considered

**Put the route-to-provider table in `dsh-web` configuration.** A profile patch replaces a row's whole `config`, so a stored provider selection would also store a copy of the table and stop following the shipped one, and the table is not a choice users need: fixing a provider already overrides it.

**Filter the lists by availability, or add availability to each entry.** A filtered list hides a provider while its credential is missing, right when the user needs to choose and configure it. Availability also depends on the request's model route and credential state, so a listed boolean could disagree with execution. The archived [observation-surface decision](../../archived/simplification/2026-07-04-drop-unconsumed-web-observation-surface.md) allows only the smallest signal a consumer reads; the menus read registration only.

**Keep a fixed provider catalog in the Client.** The Client would show ids the Host does not register as normal choices and would never show a provider that a plugin registers at runtime.

**Carry the provider list in the change event.** A payload-free event leaves one read path for initial load, notifications, and reconnects, so the Client never has to order an event payload against a concurrent read.

**Keep display names in the Client or in a separate Host registry.** The registering plugin knows its provider's name; a separate map would let a provider and its label register or dispose independently.

**Fall back to another provider when the selected one fails.** A fallback hides gateway and credential misconfiguration, sends the query to a second service, and changes what the request costs without the user choosing it.

## Consequences

A shipped deployment searches through `public` and fetches through `http` whatever model serves the conversation, because the base composition pins both ids and the route preference matches no registered provider. A deployment that clears the pin and registers another provider selects that provider only while it stays the single usable one; two usable providers and no pin fail with `WEB_PROVIDER_AMBIGUOUS`, and selection reports `WEB_PROVIDER_CONFIGURED_MISSING` when a stored id is not registered. The route preference keeps the service dependent on the two DeepSeek route ids and two provider ids it maps them to, none of which a shipped provider answers.

A plugin provider, including one written in creator mode, appears in the matching menu as soon as it registers, under its `title`. The menus can offer a provider that cannot run for the current request; the failure appears when a search or fetch runs. Each registry change costs one forwarded event and one list read in each Client that observes it.

## Verification

[web.spec.ts](../../../../packages/web/web/tests/web.spec.ts) covers list contents and order, titles, events after registration and disposal, no event for a rejected duplicate, contained listener failures, and the per-route preference with its fallbacks; [tool-web.spec.ts](../../../../packages/web/tool-web/tests/tool-web.spec.ts) covers the route `web_search` sends. Both capabilities and the selection rules are covered there alone, since the two DeepSeek provider packages and their `deepseek.spec.ts`, `transport.spec.ts` and `composition.spec.ts` are gone. [remote-events.host.spec.ts](../../../../packages/api/remotes/tests/remote-events.host.spec.ts) covers event forwarding, and [base.spec.ts](../../../../packages/bundle/base/tests/base.spec.ts) pins the shipped `public` and `http` defaults. The [plugin configuration browser scenario](../../../../apps/web/tests/plugin-config.e2e.ts) covers menu contents and the settings each provider keeps.
