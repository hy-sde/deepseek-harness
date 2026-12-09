# Agent Note: Web 提供方选择——基于已注册提供方的独立下拉框

Status: implemented

[English](2026-10-29-web-provider-selection.md) | 中文

## 问题

Web 服务通过 `web.searchProvider` 和 `web.fetchProvider` 两个独立字段分别选择搜索与抓取提供方。用一个设置控件同时写入两者，会把抓取的计费和目标访问策略绑在搜索选择上；只提供已知 DeepSeek 选项的控件，也无法选用其他插件注册的提供方。基于已注册提供方的选择器需要 Host 报告这些提供方，而 [Web 能力 seam](2026-06-24-web-capability-seam.zh.md) 没有可供复用的可用性观察接口。

## 决策

用户从 Host 已注册的提供方列表中分别选择搜索和抓取提供方。随附组合固定 `searchProvider: public` 与 `fetchProvider: http`，而这两个提供方是本分支仅有的随附提供方；服务在应用已配置 id 之前所走的按路由优先规则指向的 id，没有任何随附提供方注册，因此最终由固定值决定。

### 已注册的提供方可观察，可用性不可观察

`WebSearchProvider` 和 `WebFetchProvider` 带有可选的 `title`（提供方的显示名称）和可选的多语言 `description`（说明该提供方适合什么、有什么代价或做不到什么）。`ctx.web.listProviders()` 返回 `{ search, fetch }`，二者均为按注册顺序排列的 `{ id, title?, description? }` 列表，`web` Remote namespace 将其暴露为 `web/listProviders`。每次注册和注销都会在注册表变更后触发无载荷的 `web/providers-changed` 事件；Web 服务会隔离监听器异常，因此观察者无法阻断注册表变更。[dsh-api-remotes](../../../../packages/api/remotes/README.zh.md) 挂载该 namespace 并转发该事件，Client 在收到通知和重连后重新读取列表。

列表包含 `available()` 返回 false 的提供方。选择器展示的是可固定选用的项，包括用户尚未配置凭据的提供方；而可用性取决于会话的模型路由、凭据状态等单次请求条件。因此可用性仍是执行期结果：`search()` 和 `fetch()` 在调用时解析所配置的提供方并抛出结构化 `WebError`，与 seam 记录一致。工具层仍从不枚举提供方。

### 分别选择

「网页搜索与获取」页由 Search 下拉框写入 `web.searchProvider`，由 Fetch 下拉框写入 `web.fetchProvider`。每个下拉框以 `title`（缺省时用 `id`）列出该能力的所有已注册提供方，因此插件提供方无需修改页面即可出现，且 Host 未注册的已选 id 仍会照常显示。页面为官方提供方设定的固定顺序及其命名的 DeepSeek 提供方，描述的是本分支不再随附的组合：公共搜索提供方（`public`）与本地 HTTP 抓取（`http`）是仅有的随附提供方，两者也都不注册 `title`。其他提供方按 Host 注册顺序排列。选择部署组合的默认提供方会清除已保存的覆盖值，而非冗余保存一份副本。`设置页 README` 负责页面控件说明。

所有已注册的提供方都会列出；提供方没有可以把自己排除在下拉框之外的标志。本 Note 取代了 [Search 与 Fetch API 决策](../../archived/feature/2026-10-15-deepseek-search-fetch-api.md)对「在设置页用下拉框列出所有已注册的提供方」的否决。独立的下拉框必须提供其他插件注册的提供方，而列出提供方所需的展示元数据只是可选的 `title` 和 `description`。说明放在注册信息里而不是页面词典里，这样官方与插件提供方都通过同一个字段说明自己，新提供方无需修改页面即可说明其取舍。

### 默认值与已保存的选择

[base 组合](../../../../packages/bundle/base/cordis.patch.yml)固定 `searchProvider: public` 与 `fetchProvider: http`，因此随附部署从不按路由解析提供方。服务仍先看路由：在没有已配置 id 时，它优先选择映射到该请求模型路由的 id，而 `deepseek-official` 与 `deepseek-search-api` 这两个 id 指向本分支已不再随附的 DeepSeek 提供方，因此该偏好匹配不到任何已注册提供方，选择落到唯一可用的那个提供方上。`dsh-tool-web` 把调用会话最近一次模型请求的路由写入每次搜索请求，`searchReady()` 使用正在准备的步骤的路由，因此就绪判断与执行指向同一提供方。

已保存的选择，无论在设置文档中还是在部署自身的组合中，都优先于随附默认值，升级不会改写它。执行时永不替换选择：所选提供方缺失、不可用或失败时，操作以其结构化错误失败，不回退到其他搜索或抓取提供方。回退会把查询和凭据发往用户未选择的端点，并在用户不知情的情况下改变计费。

### 已发布的 Messages 搜索事件

Messages 搜索提供方已移除，会话格式保留其 `web/deepseek-search-llm-request` 声明，使裁剪之前记录的会话仍可解码；现已没有任何代码写入该事件。

## 考虑过的替代方案

**把路由到提供方的表放进 `dsh-web` 配置。** profile patch 会替换整行 `config`，因此已保存的提供方选择也会顺带存下一份该表并停止跟随随附版本，而这张表并不是用户需要做的选择：固定一个提供方就已经覆盖了它。

**按可用性过滤列表，或在每个条目中加入可用性。** 过滤后的列表恰好会在凭据缺失时隐藏提供方，而这正是用户需要选择并配置它的时候。可用性还取决于请求的模型路由和凭据状态，列表中的布尔值可能与实际执行结果不一致。已归档的[观察面决策](../../archived/simplification/2026-07-04-drop-unconsumed-web-observation-surface.md)只允许引入消费方实际读取的最小信号；下拉框只读取注册情况。

**在 Client 中维护固定的提供方目录。** Client 会把 Host 未注册的 id 当作正常选项展示，且永远无法展示插件在运行时注册的提供方。

**在变更事件中携带提供方列表。** 无载荷事件让初次加载、变更通知和断线重连共用同一条读取路径，Client 无需为事件载荷与并发读取结果排序。

**把显示名称放在 Client 或单独的 Host 注册表中。** 注册插件最清楚自身提供方的名称；拆成独立映射会让提供方与其标签各自独立注册或注销。

**所选提供方失败时回退到其他提供方。** 回退会掩盖网关和凭据的配置错误，将查询发往第二个服务，并在未经用户选择的情况下改变请求的费用。

## 影响

随附部署无论对话由哪个模型服务，都通过 `public` 搜索、通过 `http` 抓取，因为 base 组合固定了这两个 id，而按路由的偏好匹配不到任何已注册提供方。清除固定值并注册其他提供方的部署，只有在那个提供方保持为唯一可用者时才会选中它；两个可用提供方且无固定值时以 `WEB_PROVIDER_AMBIGUOUS` 失败，而已保存的 id 未注册时选择报告 `WEB_PROVIDER_CONFIGURED_MISSING`。按路由的偏好让服务持续依赖两条 DeepSeek 路由 id 以及它映射到的两个提供方 id，而随附提供方都不响应这些 id。

插件提供方（包括在创作模式下编写的提供方）一经注册，就会以其 `title` 出现在对应的下拉框中。下拉框可能提供在当前请求中无法运行的提供方；失败会在执行搜索或抓取时出现。每次注册表变更会在每个观察它的 Client 中产生一次转发事件和一次列表读取。

## 验证

[web.spec.ts](../../../../packages/web/web/tests/web.spec.ts) 覆盖列表内容与顺序、标题、注册与撤销后的事件、重复注册被拒绝时不触发事件、监听器失败的隔离，以及按路由的优先规则及其回退；[tool-web.spec.ts](../../../../packages/web/tool-web/tests/tool-web.spec.ts) 覆盖 `web_search` 发送的路由。两种能力与选择规则只由这些测试覆盖，因为两个 DeepSeek 提供方包及其 `deepseek.spec.ts`、`transport.spec.ts` 与 `composition.spec.ts` 已删除。[remote-events.host.spec.ts](../../../../packages/api/remotes/tests/remote-events.host.spec.ts) 覆盖事件转发，[base.spec.ts](../../../../packages/bundle/base/tests/base.spec.ts) 固定随附的 `public` 与 `http` 默认值。[插件配置浏览器场景](../../../../apps/web/tests/plugin-config.e2e.ts)覆盖下拉框内容以及各提供方保留的设置。
