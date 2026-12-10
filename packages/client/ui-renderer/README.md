---
description: "Browser UI renderer: native Effect slot outlets, the ctx.effectRenderer mount face, and the assembled dsh web application root."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-renderer

English | [中文](README.zh.md)

## Summary

`dsh-client-ui-renderer` mounts the assembled dsh Web GUI after the client plugin roster settles. The application frame and every slot entry use Effect UI; components receive runtime sources as native atoms through typed `sources` and `keyedSources` props, plus authorized child renderers, without wiring subscriptions themselves. The Web boot kernel owns the loading-page handoff and document styles.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

This package is infrastructure for the Web GUI. `dsh-client-web` loads the roster, waits for the boot audit to accept it, then calls `ctx.effectRenderer.mount('root', container, props)`.

### What mounting does

`mount(key, container, props)` mounts the slot's registered Effect component and returns a handle for prop updates, messages and disposal. An empty slot waits for registration. One renderer instance rejects simultaneous mounts of the same slot; an old disposer cannot remove a later mount. Plugin disposal releases every mount. The Web boot kernel removes its loading page after mounting the application.

### For business plugins

A business plugin registers an ordinary Slot entry or a reusable Component Factory; the renderer exposes the runtime's session and workspace observable sources as atoms at the render position. The plugin receives standard scope props through its derived Component props — it never imports the renderer or touches framework internals. Every renderer-created Component can render a Factory occurrence, and a Factory can expose caller-selected local Components without sharing implementation values between packages.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The package realizes one boundary: the object layer (runtime, framework-free) owns business state; this renderer is the only place ctx-to-Effect integration happens — the native slot runtime, the `EffectRenderer` mount face, and the locale seat.

### Activation and mount

The plugin creates the Slot registry and publishes [`EffectRenderer`](src/client/effect-renderer.ts). The Web boot kernel owns [`DocumentStyles`](src/client/styles/document-styles.ts): explicit `mount()` subscribes to module-record changes and installs CSS. Later materialization, dependency changes and invalidation update installed resources synchronously. Metadata and per-file text caches are keyed by module records, so replacement records do not reuse old text.

For modules with `meta`, stylesheets are collected from its optional `stylesheets` record, keyed by each stylesheet's path within the owning package, with descriptors that expose `text(context)`. Each installed style element carries `data-plugin` with the owning package and `data-path` with that path. Loaded dependency resources precede consumers; within one package, identical paths share one style node. Component mount/unmount does not register styles. A failure affects only its own stylesheet: when a module's `meta()` or a descriptor's `text()` throws, or a path already carries different CSS from another module of the same package, the renderer leaves that stylesheet out, reports it once through `console.error`, and installs every other stylesheet. A path conflict keeps the text already installed. A failed producer runs again only for a replacement module record. During live replacement, the previous styles stay installed until the replaced plugin has been torn down.

### Slot bindings

The native runtime (`NativeSlots`) adapts bare registry sources into atoms once per renderer instance and resolves each slot's entries, standard sources, inject compartments, locale and store seats. Business plugins pass bare observable sources through typed `sources` and `keyedSources`; the outlet binds them as atoms at the render position. A Factory Store factory stays lazy until an occurrence first materializes; its exclusive handle rejects persistence, and an occurrence subscription retains only mounted occurrences while preserving identity across re-renders. Factory errors use the ordinary supervision channel without abdicating the shared definition: the definition and its fallback local Components report against the definition, while caller-selected local Components report against the caller.

`SlotOutlet`, `FactoryOutlet`, and the chain and hoc paths render every entry as native Effect children, including authorized `renderSlot`, `renderSlotChain`, `renderFactorySlot`, and `SessionArea` seats. Nested slot registrations remain live through the registry version subscriptions, and entry failures are contained by the outlet error channel. An entry dispatches only while its registration is live: a render that reaches it after the registrant disposed it renders nothing instead of the component.

### Identity

Cordis, ui-slots, and ui-primitives retain one browser identity through the web shell's static module table; this package arrives as a dynamic client bundle.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

These pages cover the surrounding machinery and the composition model.

- [ui-slots](../ui-slots/README.md) — the slot registry pure core this renderer realizes natively.
- [web](../web/README.md) — the shell that loads the roster and calls `mount`.
- [ui-session](../ui-session/README.md) — the adapter that declares the standard Session sources this renderer delivers as atoms.
- [Web client architecture](../../../docs/subsystems/web-client.md) — the loading chain, object layer, and layering red lines.
- [Slot system standard](../../../.agents/notes/implemented/architecture/2026-07-22-slot-type-chain-implementation.md) — the definitive composition model.
- [Component Factories](../../../.agents/notes/implemented/architecture/2026-09-10-component-factories-and-local-slots.md) — reusable definitions, local Component selection, and occurrence lifetimes.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package is a browser-side render assembly that registers nothing model-facing.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits define when the application frame appears and how far per-region readiness goes; they are current package constraints.

- **The first application frame waits for the whole client roster** — the boot kernel hands over the mount point only after the loader roster settles and the boot audit accepts it; per-region readiness remains deferred.
- **Only the main document is supported** — there is no Document Scope or Shadow DOM placement, and styles are retained at module rather than component granularity.
- **Slot rendering has no Suspense integration or per-entry lazy loading** — the complete plugin roster settles before the renderer mounts the root.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
