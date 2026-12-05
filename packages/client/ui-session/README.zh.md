---
description: "面向 Session Controller 列表、交互状态与逐会话上下文的原生 Atom 与 Slot 适配器。"
kind: "package-reference"
---
# @deepseek-ai/dsh-client-ui-session

[English](README.md) | 中文

## 概述

使用本包可通过原生 Slot `sources` Atom 与 `keyedSources` Atom family 读取 Session catalog 与 retain 信息。贡献声明这两个分区及普通 `props`。h-first 的 `SessionArea(h, { owner, children, empty?, session? })` 席位把 owner 数据与原生作用域 props 传给 `children(h, props)`。省略 `session` 会继承外围 binding；显式 `SessionReference` 或 `undefined` 只覆盖该子树，不获取或释放 reference。它拥有进程本地的 pending-interaction 策略，但不拥有 Controller transport、历史或 reference。

领域插件通过 `ctx.uiSession.registerPendingInteraction(precedence)` 发布等待用户处理的请求，`ctx.uiSession.pendingInteractions` 以只读方式提供每个 Session 优先级最高的请求。会话状态表与 `sources.sessionStatus` 归 [`dsh-client-ui-session-status`](../ui-session-status/README.zh.md) 所有。

## 目录

- [访问 Atom](#access-atoms)
- [子服务](#sub-services)
- [模型体验](#model-experience)
- [已知限制与暂缓事项](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="access-atoms"></a>
## 访问 Atom

本包注入 Client `remoteAccess` 服务，并在其 `source()` 之上发布访问 Atom：根作用域的 `keyedSources.sessionAccess(sessionId, action)` 回答某一个 Session 资源上的访问，作用域内的 `keyedSources.access(action)` 回答所绑定 Session 的访问。`ctx.uiSession.whenAccess(sessionId, action, callback)` 在当前 Peer 能调用该 action 期间保持效果，语义同 `ctx.remoteAccess.whenAccess`。未绑定 Session 时，`session-maybe` 的访问 Atom 包含 `undefined`，调用方将其视为不允许。全局资源上的访问判断保持独立。快照语义归 [`dsh-api-remote-access`](../../api/remote-access/README.zh.md#client-face)。

<a id="sub-services"></a>
## 子服务

`ctx.uiSession` 的类型是 `UiSessionService`。以 Cordis 服务 `uiSession.x` 提供子服务 `x`、并以 `ctx.uiSession.x` 读取的包，把成员 `x` 声明合并进该接口；[`dsh-client-ui-session-status`](../ui-session-status/README.zh.md) 就以这种方式提供 `ctx.uiSession.sessionStatus`。

<a id="model-experience"></a>
## 模型体验

无，因为本包适配浏览器侧 Session 状态，不注册任何面向模型的内容。

#### KV Cache 影响

无；Session Atom 与 Slot scope 不会组装模型请求。

## 已知限制与暂缓事项

<a id="known-limitations-and-deferred-work"></a>

- **Pending interaction 是进程本地投影**——浏览器重连后，所属 Remote waterfall（瀑布式事件）必须重放仍未完成的请求。


<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
