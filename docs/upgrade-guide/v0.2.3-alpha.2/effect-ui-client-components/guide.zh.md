---
kind: upgrade-guide
description: "Web 客户端插件改为编写原生 Effect UI 组件，slot 注册改用原生 source。"
---

# Web 客户端插件改为渲染原生 Effect UI 组件

[English](guide.md) | 中文

## 变更

Web 客户端不再内置 React。外壳模块表共享 `effect`、`effect/reactivity` 与 `@effect/ui`，所有内置 UI 包都向 slot 注册原生 Effect UI 组件。已发布的客户端插件入口随之变化：slot 组件是 `Component.Mountable` 或原生 builder；注册的 `inject` 面用 `sources`/`keyedSources` 取代 `hooks`/`keyedHooks`；派生 props 把这些 source 以 `Atom` 暴露；声明的 `store` prop 是 `Atom` 加烘焙后的 `actions`；子 slot 通过 `h` 优先的调用渲染。注册只单向比较 props：注册点组合出的 props 必须满足组件自身的声明，因此要求注册从未声明的份额（未提供的 inject 面、比链选择器返回值更窄的 `matched`）或渲染注册从未声明的子键的组件无法通过编译。仍导入 `react`、`react-dom`、`@tanstack/react-virtual`，仍写 JSX，或仍调用 `use<Name>` 钩子座位的插件无法加载：模块表没有 React 工厂，slot 渲染器只挂载原生组件。

## 迁移

1. 用当前包重新构建每个浏览器半侧。把 React 函数组件改为 `Html.component(...)`/`.make({ init, update, view })` 或原生 builder 函数；删除 JSX 及所有 `react`/`react-dom` 导入。
2. 改写 `ctx.slots.register`/`registerFactory` 的注入面：`inject: () => ({ hooks: { x } })` 改为 `inject: () => ({ sources: { x } })`，其中 `x` 是 `HostObservable`；`keyedHooks` 改为返回 `(key, member?) => HostObservable | undefined` 的 `keyedSources`。
3. 从派生 props 读取实时数据：`props.sources.x`/`props.keyedSources.y(key)` 是 atom。用 `@deepseek-ai/dsh-client-store` 的 `atomRead(name, select, equal?)` 绑定收窄的读取并列入组件的 `reads`；把 `props.useStore(sel)` 改为 `props.store` 加声明的 `actions`。
4. 子内容渲染改用原生形式：`renderSlot(h, key, owner, opts?)`、`renderSlotChain(h, key, owner, opts?)`、`renderFactorySlot(h, name, input, { key?, slots?, fallback? })`；用 `SessionArea(h, { session?, owner, children, empty? })` 取代 `SessionProvider` 座位。
5. 替换 React 原语与图标：`Button(h, { variant, size })`、`ButtonIcon(h)`、`IconGlyph(h, { props: { size, className } })`、`Menu`/`MenuPopup`、`Modal`、`Toast`、`Tooltip`、`DisclosureRow`、`SettingsForm` 以及 `@deepseek-ai/dsh-client-ui-primitives` 的其余组件。用 `props.contextMenuPart(target)(builder)` 装饰真实触发元素，替代 `useContextMenu`。
6. 让动态 bundle 的 external 保持 external 并重新构建 `lib/client.js`。加载 `dsh web`，确认插件在插件页面显示为已激活，并实际操作它注册的 slot 来验证迁移。
