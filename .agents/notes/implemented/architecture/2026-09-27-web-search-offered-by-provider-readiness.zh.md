# Agent Note: 仅在选中的提供方就绪时提供 web_search 与 web_fetch

Status: implemented

[English](2026-09-27-web-search-offered-by-provider-readiness.md) | 中文

## Problem

`dsh-tool-web` 在启用搜索时总会注册 `web_search`，而 [web 能力 seam 决策](2026-06-24-web-capability-seam.zh.md)让它在选中的提供方无法运行时仍然可见。提供方可能用由请求模型路由决定的凭据为操作鉴权，因此处于没有可用凭据的路由上的会话会获得一个每次调用都以 `WEB_PROVIDER_CREDENTIAL_MISSING` 失败的工具。同一 Host 中的会话可以使用不同路由，一个会话可以在请求之间切换路由，而 Web 应用按 agent preset 只注册一次 `web_search`，因此任何注册层面的决定都无法与每个请求相符。具有同样依赖的抓取提供方也会被同样提供，并同样失败。

## Decision

web 能力 seam 的每个角色各负责逐步骤检查的一部分：

- **Service Definition。** `WebSearchProvider` 与 `WebFetchProvider` 有一个可选的 `ready(llmProvider)`，回答为该对话路由上的模型请求发起的操作是否有可发送的凭据。它只检查配置，不发起网络调用。`ctx.web.searchReady(llmProvider?)` 与 `ctx.web.fetchReady(llmProvider?)` 按与 `search()`、`fetch()` 相同的规则解析提供方并返回其回答。没有 `ready()` 的提供方视为就绪；选择失败时回答 true，因为对应操作会把该失败报告为结构化 `WebError`。
- **Service Provider。** 随附提供方都不实现 `ready()`：公共搜索提供方与本地 HTTP 抓取都不需要凭据，因此在每条路由上都视为就绪。实现它的提供方按自身操作解析的顺序检查自己的配置，并且不点名任何工具或提示词段落。
- **Consumer。** `dsh-tool-web` 注册 `web_search` 与 `web_fetch` 时各带一个[步骤激活条件](../../../../packages/core/tools/README.zh.md#conditional-tools)，以该步骤模型选择的路由询问 `ctx.web.searchReady()` 与 `ctx.web.fetchReady()`。agent loop 在组装该步骤之前解析各条件，因此声明的工具、`tool:web_search` 与 `tool:web_fetch` 提示词段落、PTC 程序绑定与派发都读取同一个准入集合。

读取路由的提供方只按其自身的凭据规则决定；在随附的 `public` 与 `http` 下，没有任何东西依赖路由，两个工具在每个对话中都被准入。

只有存在与否决定结果：既不读取凭据值，也不访问任何端点，因此对已配置密钥回答 true 的提供方，在该密钥错误或其端点无法完成该操作时仍会让工具保持准入。未准入某个网页工具的步骤，也会以 `UNKNOWN_TOOL` 拒绝对该工具的调用，因此重复先前调用的模型触达不到任何提供方；在模型步骤之外发起的操作在运行时解析其凭据，没有凭据时以结构化 `WebError` 失败。

请求头会记录组装后的工具，因此 agent loop 通过工具注册表更新来通告每次变化。路由切换、保存或移除凭据都会改变下一次请求；重新出现的工具在支持工具更新的路由上作为延迟新增加载，不支持的路由则收到完整工具列表。

## 考虑过的替代方案

**让提供方在自己的 assemble 监听器里移除 `web_search`。** seam 保持不变，但提供方从此点名另一个包的工具、提示词段落与 PTC 传输，而且即使部署选择了其他搜索提供方（例如插件注册的、其搜索能够成功的提供方），它也会移除该工具。

**扩展 `available()`。** 它是同步的且不接受请求，而该检查可能读取异步凭据库并依赖请求的路由。依赖路由的 `available()` 还会让提供方选择取决于对话。

**改为从会话最近的 `request/context` 事件读取路由，而不是传入。** 该事件记录的是上一次请求，因此新会话的第一次请求以及模型切换后的第一次请求都会按错误的路由、或没有路由来判定。

**在 `dsh-tool-web` 中注册或注销 `web_search`。** 注册由同一 agent preset 的所有会话共享，而凭据取决于每个请求的路由。注销还会让点名 `web_search` 的 `toolOrder` 条目与子代理 `toolFilter` 限制失败。

**从组装后的请求中移除 `web_search`。** `system-prompt/assemble` 监听器可以去掉声明及其段落，但工具仍然可执行，因此重复先前调用的模型仍会运行它，PTC 程序也仍会绑定它。提示词组装也已不再携带工具声明。

**保留工具提供并在执行时失败。** 模型会把一次调用花在无法鉴权的操作上，而且每次尝试都会重复该失败。

**在提供工具之前探测凭据或端点。** 每次模型请求都发起网络请求会增加延迟和费用；用户控制的是配置，而不是那一时刻配置的有效性。

## 影响

`dsh-web` 新增公开成员：两个提供方接口的可选 `ready()`、`WebRuntime.searchReady()` 与 `WebRuntime.fetchReady()`。每个就绪方法都是其唯一消费方所需的最小查询，这正是已归档的[观察面决策](../../archived/simplification/2026-07-04-drop-unconsumed-web-observation-surface.md)允许状态查询返回的形式；两者都不报告可用性或选择失败。随附提供方都不实现 `ready()`，因此两个工具在每个步骤中都被准入，就绪检查今天并不改变用户看到的结果；实现它的插件提供方会为其自身能力开启该检查。未准入某个网页工具的步骤也不会把它放进 PTC 程序绑定。在路由不变时移除工具会改变声明的工具并造成一次提示词缓存未命中；模型切换本来就会使其失效。

单元测试固定每个角色：[web.spec.ts](../../../../packages/web/web/tests/web.spec.ts) 覆盖 `searchReady()` 与 `fetchReady()` 询问哪个提供方、没有 `ready()` 的提供方的回答，以及选择失败时的回答；[tool-web.spec.ts](../../../../packages/web/tool-web/tests/tool-web.spec.ts) 通过真实的提示词、工具与执行器服务解析两个工具的步骤准入，包括未准入工具的步骤以 `UNKNOWN_TOOL` 拒绝调用。
