---
kind: upgrade-guide
description: "Web client plugins author native Effect UI components instead of React components, and slot registration uses native sources."
---

# Web client plugins render native Effect UI components

English | [中文](guide.zh.md)

## Change

The Web client no longer ships React. The shell module table shares `effect`, `effect/reactivity`, and `@effect/ui`, and every built-in UI package registers native Effect UI components into slots. Published client plugin entry points changed with it: a slot component is a `Component.Mountable` or a native builder, its registration `inject` face declares `sources`/`keyedSources` instead of `hooks`/`keyedHooks`, derived props expose those sources as `Atom` values, a declared `store` prop is an `Atom` with its baked `actions`, and child slots render through `h`-first calls. Registration compares props in one direction: the props a site composes must satisfy the component's own declaration, so a component demanding a share its entry never declares (an inject face it is not given, a `matched` narrower than its chain selector's return) or rendering a child key its entry never declared fails to compile. Plugins that still import `react`, `react-dom`, or `@tanstack/react-virtual`, render JSX, or call `use<Name>` hook seats fail to load: the module table has no React factory and the slot renderer mounts only native components.

## Migration

1. Rebuild each browser half against the current packages. Replace React function components with `Html.component(...)`/`.make({ init, update, view })` or native builder functions; delete JSX and every `react`/`react-dom` import.
2. Rewrite `ctx.slots.register`/`registerFactory` faces: `inject: () => ({ hooks: { x } })` becomes `inject: () => ({ sources: { x } })` where `x` is a `HostObservable`; `keyedHooks` becomes `keyedSources` returning `(key, member?) => HostObservable | undefined`.
3. Read live data from the derived props: `props.sources.x`/`props.keyedSources.y(key)` are atoms. Bind a narrowed read with `atomRead(name, select, equal?)` from `@deepseek-ai/dsh-client-store` and list it in the component's `reads`; replace `props.useStore(sel)` with `props.store` plus the declared `actions`.
4. Replace child rendering calls with their native forms: `renderSlot(h, key, owner, opts?)`, `renderSlotChain(h, key, owner, opts?)`, and `renderFactorySlot(h, name, input, { key?, slots?, fallback? })`; replace the `SessionProvider` seat with `SessionArea(h, { session?, owner, children, empty? })`.
5. Replace React primitives and icons: `Button(h, { variant, size })`, `ButtonIcon(h)`, `IconGlyph(h, { props: { size, className } })`, `Menu`/`MenuPopup`, `Modal`, `Toast`, `Tooltip`, `DisclosureRow`, `SettingsForm`, and the rest of `@deepseek-ai/dsh-client-ui-primitives`. Decorate a real trigger with `props.contextMenuPart(target)(builder)` instead of `useContextMenu`.
6. Keep your dynamic bundle's externals external and rebuild `lib/client.js`. Confirm the migration by loading `dsh web`, checking that your plugin appears as active on the Plugins page, and exercising the slots it registers.
