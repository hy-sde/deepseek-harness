---
description: "浏览器 UI 渲染器：原生 Effect slot outlet、ctx.effectRenderer 挂载面，以及组装后的 dsh Web 应用根。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-renderer

[English](README.md) | 中文

## 概述

`dsh-client-ui-renderer` 在客户端插件名册稳定后挂载组装完成的 dsh Web GUI。应用框架与每个 slot entry 都使用 Effect UI；组件通过类型化的 `sources` 与 `keyedSources` props 接收运行时 source 对应的原生 atom，以及已授权的子 slot 渲染函数，无需自行接线订阅。Web 启动内核拥有加载页交接与文档样式。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

本包是 Web GUI 的基础设施。`dsh-client-web` 加载名册，等待启动审计通过，然后调用 `ctx.effectRenderer.mount('root', container, props)`。

### 挂载做什么

`mount(key, container, props)` 挂载 slot 中注册的 Effect 组件，并返回用于更新 props、发送消息与销毁的 handle。空 slot 会等待注册。同一 renderer 实例拒绝同时挂载同一 slot；旧 disposer 不会移除后续挂载。插件销毁会释放所有挂载。Web 启动内核在应用挂载后移除自己的加载页。

### 对业务插件

业务插件注册普通 Slot entry 或可复用 Component Factory；渲染器在渲染位置把运行时的会话与 Workspace observable source 暴露为 atom。插件通过推导出的 Component props 收到标准 scope props——它绝不导入渲染器，也不触碰框架内部机制。每个由 renderer 创建的 Component 都能渲染 Factory occurrence，Factory 也能暴露由调用方选择的局部 Component，而无需在包之间共享实现值。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

本包实现一条边界：对象层（运行时，与框架无关）拥有业务状态；这里是 ctx 到 Effect 集成唯一发生的位置——原生 slot 运行时、`EffectRenderer` 挂载面与 locale seat。

### 激活与挂载

插件创建 Slot 注册表并发布 [`EffectRenderer`](src/client/effect-renderer.ts)。Web 启动内核拥有 [`DocumentStyles`](src/client/styles/document-styles.ts)：显式 `mount()` 订阅模块记录变化并安装 CSS。后续物化、依赖变化和失效会同步更新已安装资源。元信息及逐文件文本缓存以模块记录为键，替换后的记录不会复用旧文本。

对于带有 `meta` 的模块，样式来自其可选的 `stylesheets` 字典：以样式在所属包内的路径为键，每份描述提供 `text(context)`。安装的每个 style 元素以 `data-plugin` 携带所属包名，以 `data-path` 携带该路径。已加载依赖的资源先于消费者；同一包内相同路径共用一个 style 节点。组件挂载和卸载不登记样式。失败只影响其自身的样式：模块的 `meta()` 或某份描述的 `text()` 抛错，或某路径已有同一包内另一模块提供的不同 CSS 时，renderer 不安装该样式，通过 `console.error` 报告一次，并照常安装其余样式。路径冲突时保留已安装的文本。失败的生产函数只会在替换后的模块记录上重新运行。实时替换期间，旧样式保留到被替换的插件完成卸载。

### Slot 绑定

原生运行时（`NativeSlots`）把注册表的裸 source 按渲染器实例适配为 atom，并解析每个 slot 的 entry、标准 source、inject 分区、locale 与 store seat。业务插件通过带类型的 `sources` 与 `keyedSources` 传递裸 observable source；outlet 在渲染位置把它们绑定为 atom。Factory Store factory 保持 lazy，直到 occurrence 首次物化时才创建 handle；其 exclusive handle 拒绝持久化，occurrence 订阅仅强引用 mounted occurrences，并在重渲染期间保留 identity。Factory 错误使用普通监督通道且不会 abdicate 共享 definition：definition 及其 fallback 局部 Component 的失败归属 definition，调用方所选局部 Component 的失败归属调用方。

`SlotOutlet`、`FactoryOutlet` 以及 chain 与 hoc 路径把每个 entry 渲染为原生 Effect 子节点，包括已授权的 `renderSlot`、`renderSlotChain`、`renderFactorySlot` 与 `SessionArea` seat。嵌套 slot 注册通过注册表版本订阅保持实时更新，entry 失败由 outlet 错误通道隔离。entry 仅在其注册存活期间派发：注册方销毁之后才到达的渲染不渲染该组件，而是渲染空内容。

### 身份

Cordis、ui-slots 与 ui-primitives 通过 Web 外壳的静态模块表保持同一浏览器身份；本包则以动态客户端 bundle 的形式加载。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

以下页面覆盖周边机制与组合模型。

- [ui-slots](../ui-slots/README.zh.md)——本渲染器以原生方式实现的 slot 注册表纯核心。
- [web](../web/README.zh.md)——加载名册并调用 `mount` 的外壳。
- [ui-session](../ui-session/README.zh.md)——声明本渲染器以 atom 形式交付的标准会话 source 的适配器。
- [Web 客户端架构](../../../docs/subsystems/web-client.zh.md)——加载链、对象层与分层红线。
- [slot 系统标准](../../../.agents/notes/implemented/architecture/2026-07-22-slot-type-chain-implementation.zh.md)——权威组合模型。
- [Component Factory](../../../.agents/notes/implemented/architecture/2026-09-10-component-factories-and-local-slots.zh.md)——可复用 definitions、局部 Component 选择与 occurrence 生命周期。

-----

<a id="model-experience"></a>
## 模型体验

无。该包是浏览器端渲染组装层，不注册任何面向模型的内容。

#### KV Cache 影响

无；该包既不组装也不发送提供方请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>


这些限制说明应用首帧何时出现、按区域就绪能走多远；它们是当前包约束。

- **应用首帧会等待整个客户端名册**：启动内核只在 loader 名册稳定且启动审计通过后交出挂载点；按区域就绪仍属暂缓事项。
- **仅支持主文档**：没有 Document Scope 或 Shadow DOM 放置，样式按模块而不是组件粒度保留。
- **slot 渲染没有 Suspense 集成或逐 entry 惰性加载**：完整插件名册稳定后，渲染器才挂载根节点。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
