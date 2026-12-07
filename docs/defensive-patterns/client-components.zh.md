# 客户端组件规则

[English](client-components.md) | 中文

客户端组件、其状态与其实时输入的规则。[packages/client/AGENTS.md](../../packages/client/AGENTS.md) 承载详细纪律；[slots.md](../subsystems/slots.zh.md) 正家负责 Slot 设计，[web-styling.md](../web-styling.zh.md) 正家负责样式规则。下面每一节都给出要求、评审者如何判断、边界与例外在哪里，以及一个正确示例和一个错误示例。

## 状态经派生的 props 到达

Slot 组件渲染所需的一切都经派生的 props 到达：`PropsRuntime` 中的 owner 数据与标准 source，注册项 inject face 中的业务数据与私有 Atom，声明 store 中的共享视图状态，以及 `t` 席位提供的本地化文案。它绝不在树顶读取一份巨大的全局快照再层层下传，也绝不自己订阅：每个实时值都是一条 `reads` 条目，其 `select` 返回一个 Atom，因此已挂载树的 `AtomRegistry` 只订阅视图真正点名的 Atom。缺少这种收窄时，任何无关字段变化都会重跑整棵子树，长会话在流式事件下滚动或输入时掉帧正是这样发生的。

- 判断依据：在注册处与渲染处，作者都必须能说出组件读取哪些 Atom，以及哪些入参在多次渲染之间保持稳定身份。每个 `select` 只返回一个投影，绝不让视图再去切整份快照；每个 source 在快照值变化时保持同一对象身份。
- 不在范围内：组件自己的 model（折叠、悬停、草稿）不是注入内容；不读取树外任何东西的组件也不需要新的读取项。
- 例外：新增标准 source 或读取项会改变 Slot 契约，因此该变更必须在评审中说明影响——哪些组件读取什么；使用既有 source 无需逐组件批准。
- 修法：把注入收窄到该视图真正渲染的内容，每个事实声明一条读取项，用窄 action 集合取代 store 或 service 句柄。[组件输入](../subsystems/slots.zh.md#component-inputs) 正家负责 `reads`、标准 source，以及它们各自如何成为 prop。

注册项携带普通数据、窄 action 集合和一个私有 source；组件为自己渲染的值声明一条读取项：

```ts ignore-check
// The inject factory returns plain data, callbacks, and a private source.
ctx.slots.register({
  name: 'sidebar.right',
  inject: () => ({ rename, sources: { info: infoSource } }),
}, SidebarRight)

const TitleRead = atomRead('SidebarRight.title', (info: SidebarInfo) => info.title)

const SidebarRight = Html.component({
  name: 'SidebarRight',
  props: componentProps<Props>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { title: { owner: TitleRead, select: (_model, props) => props.sources.info } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => Button(h, { variant: 'ghost', size: 'sm' })
    .on('click', () => { h.props.rename(h.props.id) })
    .children(h.reads.title),
})
```

顶层组件读取整份快照并作为一个 prop 下传，渲染处便再也无法回答上面两个问题：

```ts ignore-check
const SessionRead = atomRead('Sidebar.session', (session: SessionSnapshot) => session)

const Sidebar = Html.component({
  name: 'Sidebar',
  props: componentProps<Props>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { session: { owner: SessionRead, select: (_model, props) => props.sources.session } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => SidebarRight(h, { props: { session: h.reads.session } }),
})

const SidebarRight = Html.component({
  name: 'SidebarRight',
  props: componentProps<{ session: SessionSnapshot }>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.span.children(String(h.props.session.pendingSubmissions.length)),
})
```

快照中任何字段变化都会重跑整个侧栏子树，而子组件的读取集合对绑定它的位置不可见。

## props 承载数据与 callback，不承载视图或节点

prop 是数据或 callback；标记内容经声明的 child slot 或无头组件的 `view` closure 传递。把 `View.Content`、组件定义或渲染函数作为 prop 值或注入成员传入，会隐藏 Slot 契约未描述的第二条组合路径，把渲染控制权从注册面移到调用点，并让一个包组装另一个包的标记。绝不新增节点值 prop 或注入成员；需要宿主提供标记的位置应声明为 child slot。

- 判断依据：组件 props 类型、inject 工厂返回值或渲染处 owner props 对象中出现 `View.Content`、`View.Input`、组件定义或 `(h) => ...` closure。
- 不在范围内：已经上线的节点值字段继续可用。规则在该变更触碰它时触发，而该变更应把它转换掉，而不是继续扩展。构建器自己的调用选项（例如 `Modal` 的 `slots`）是调用方在自己视图中运行的函数的标记参数，不是已注册组件的 props。
- 例外：同一变更内无法完成转换时，由所属领域专家确认延后，并在变更中记录该确认；作者绝不自行批准。
- 修法：在父级注册的 `children` 中声明该位置，用 `renderSlot(h, ...)` 渲染它，数据经子组件的 props 传入。[扩展规则](../subsystems/slots.zh.md#extension-rules) 正家负责哪个包可以声明和渲染哪个 slot。

标题位置是声明的 child slot，因此宿主只传数据，已注册组件拥有自己的标记：

```ts ignore-check
// The card declares the header location; the host passes data only.
ctx.slots.register({
  name: 'tool.call.toolview',
  key: 'archive',
  children: { header: { kind: 'single', scope: 'session' } },
}, ToolCard)

const ToolCard = Html.component({
  name: 'ToolCard',
  props: componentProps<Props>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.article.children(h.props.renderSlot(h, 'header', { title: h.props.title })),
})
```

预构建节点作为 prop 值跨过边界，因此它经过的组合路径没有在任何地方声明：

```ts ignore-check
interface ToolCardInvocation {
  props: {
    title: string
    header?: View.Content<never>
    footer?: View.Content<never>
  }
}

// The call site assembles another package's markup.
ToolCard(h, { props: { title, header: ArchiveBadge(h, { props: {} }) } })
```

卡片的 Slot 契约不再描述它渲染什么，调用点保留渲染控制权，徽标所属包成为传值者的运行时引用。

## Slot 注册项是稳定的组件定义

注册进 slot 的值是模块作用域的 `Html.component` 定义。在 apply 或渲染过程中构建的定义每趟都是新身份，渲染器把变化的身份视为另一个组件：它会卸载该子树并挂载新的实例，从而重置展开行、输入焦点、滚动位置与组件 model。注册期参数经 props 或 inject face 到达组件，而不是闭包捕获当趟局部变量。

- 判断依据：注册值的创建位置。`Html.component(...).make(...)` 出现在 apply closure 或渲染体内、定义创建在另一组件的 closure 内、以及每趟重建定义的包装都失败；模块作用域的 `const` 定义通过。
- 不在范围内：规则约束的是注册值的身份，不是它的复杂度。稳定定义仍可读取 props、声明的读取项与 callback。
- 例外：只有调用方确实需要重新挂载时，才在过程中创建设计定义；普通变更无需单独批准；Slot 契约形式的变更遵循“状态经派生的 props 到达”下描述的注入面评审。
- 修法：把定义移到模块作用域，从注册项的各个 share 推导 props 类型，并让变化的值经 inject face 而不是闭包传入。

注册项持有对模块作用域定义的唯一稳定引用，变化的值经注入到达；渲染处提供局部定义：

```ts ignore-check
const PanelTitle = Html.component({
  name: 'PanelTitle',
  props: componentProps<{ title: string; count: number }>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.span.children(`${h.props.title} (${h.props.count})`),
})

// Registration: the local slot's scope is declared, never a definition.
ctx.slots.registerFactory(
  {
    name: 'panel',
    scope: 'root',
    slots: { title: { scope: 'root' } },
    inject: () => ({ title: 'Sessions', count: 3 }),
  },
  Panel,
)

// The render site passes the local definition, keeping its identity stable.
props.renderFactorySlot(h, 'panel', {}, { slots: { title: PanelTitle } })
```

渲染处的内联箭头每次渲染都会创建新定义：

```ts ignore-check
// A new definition each time this render runs.
props.renderFactorySlot(h, 'panel', {}, {
  slots: { title: (h, { props }) => h.span.children(`${props.title} (${props.count})`) },
})
```

渲染器看到与上一次出现不同的身份，重新挂载该席位，并在一次无关更新中重置局部状态——展开、聚焦或滚动位置。

## 组件绝不会收到 Cordis context

`ctx` 属于 apply 世界：插件主体与闭包捕获它的 inject 工厂。组件绝不收到 Cordis context，绝不导入 service 类去操作它，也绝不读取渲染器拥有的 context，因为业务组件看不到任何 context——slot outlet 的绑定是 `ui-renderer` 内部实现。裸 observable 只通过 inject face 作为 source prop 到达组件；自行订阅或读取快照的组件拥有一个 inject face 不会释放的生命周期。

- 判断依据：组件参数或 props 类型中出现 `ctx` 或 `Context`；组件体在没有声明读取项时复制 source 快照、调用 `subscribe`，或对 inject face 已暴露的 source 构建 `Mount`/`Subscription`；组件模块导入了 service 类。
- 不在范围内：组件内部行为效果若不订阅树外任何东西（定时器、媒体查询），就不是注入内容，留在组件内。
- 例外：无。组件中仍存在的直接订阅是该 entry 所有者负责的整改工作，不是新代码的先例。
- 修法：把该事实移入注册项的 `inject`——普通数据与 callback，裸 source 或 Atom 放进保留的 `sources`/`keyedSources` compartment——或移入声明的 store，再通过声明的 `reads` 条目读取。

注入绑定 source，组件读取一个声明的投影，其订阅由挂载注册表拥有：

```ts ignore-check
// The inject factory is the only place that closes over ctx.
const inject = () => ({
  sources: { tab: tabStore.observable },
  action: { openTab },
})

const LoadedRead = atomRead('TabView.loaded', (tab: TabState) => tab.loaded)

const TabView = Html.component({
  name: 'TabView',
  props: componentProps<Props>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { loaded: { owner: LoadedRead, select: (_model, props) => props.sources.tab } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.button.attr('hidden', h.reads.loaded)
    .on('click', () => { h.props.action.openTab('files') }),
})
```

组件持有 `ctx` 并自行读取 source，因此订阅及其生命周期归组件所有：

```ts ignore-check
function TabView({ ctx }: { ctx: Context }) {
  const store = ctx.get('tabStore')                     // component holds the container
  return h.span.children(store.observable.getSnapshot().title)   // raw source read in render
}
```

没有人释放该订阅，更新在渲染器的调度之外触发，组件从此绑定到某一个 store 实现。

## context 来自当前 scope

`session`、`panel`、`tab` 之类的值来自当前 scope——标准 source、owner prop、slot 级 `inject` source，或本次出现的 `hookContext`。新的全局 `current`、`active`、`selection` 或 `viewId` 不是抵达它们的通道，因此同一会话的多个作曲器与会话视图各自独立工作。

判断条件是组件通过 scope 还是全局字段获取自己的 context。多实例行为就是检验：同一会话下的两个作曲器不得互相串扰。确实全局唯一的对象由 service 或实例承载，调用方显式 `inject` 它。

```ts
// The injected factory closes over the scope's own session and panel.
interface Scope { readonly session: string; readonly panel: string }
const inject = (ctx: Scope) => ({ session: ctx.session, panel: ctx.panel })
```
```ts ignore-check
const activeTabId = globalThis.__activeTabId   // every tab reads the same value
```

错误形式让实例互相串扰，状态的所有权也变得无法审计。

## 资源消费者通过 `keyedSources.resource` 读取

展示资源的元素通过标准 keyed source 读取，以资源的协议与地址寻址，并由领域投影在该 Atom 之上组合——一个 Tab、一个面板、领域自有的 `UiAtom.family`——而不重建下层的抓取、缓存或订阅。每个协议出现第二条读取路径就会分裂缓存与失效策略，同一地址可能在一处是实时值、在另一处是过期值。

- 判断依据：读取路径。`reads` 条目选择 `props.keyedSources.resource<Protocol>(address)`，或领域 Atom 的主体调用它，都通过；手写订阅加缓存、复制 provider 的流处理，或 `tabStream(id)` 这类扁平通用 source 都失败。
- 不在范围内：非资源的局部 UI 状态——折叠、悬停、草稿——留在 model 中，不分配资源地址。[客户端资源](../subsystems/client-resources.zh.md) 正家负责状态值与谁持有资源。
- 例外：重塑快照是免费的，但用条件分支隐藏协议差异的投影必须在评审中说明所有权；新协议的 source 来自该协议的所有者。
- 修法：在一条读取项中选择资源 Atom，把结果映射为组件渲染的内容，并删除自建缓存。

领域投影接收标准 source，只重塑其结果，因此底层保持单一：

```ts ignore-check
// The bottom layer is the standard keyed source, reached through the component's props.
const MessagesRead = UiAtom.family(Atom.family((props: ChatBodyProps) => Atom.readable(get => {
  const resource = get(props.keyedSources.resource<'chat'>(props.address))
  return resource.status === 'live' && resource.value !== undefined
    ? { messages: resource.value.messages, loading: false }
    : { messages: [], loading: true }
})), { name: 'ChatBody.messages' })

const ChatBody = Html.component({
  name: 'ChatBody',
  props: componentProps<ChatBodyProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { body: { owner: MessagesRead, select: (_model, props) => props } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.ol.children(...h.reads.body.messages.map(message => h.li.children(message.text))),
})
```

投影以自己的名义重建订阅、缓存与失效逻辑，因此 provider 的生命周期与共享缓存不再适用：

```ts ignore-check
const cache = new Map<string, TabData>()   // bespoke cache

// A second stream path beside the resource registry.
subscriptions: $ => [Subscription.make('tab-data', [$.props.id], () =>
  Stream.fromEffect(Effect.promise(() => fetchTab($.props.id))).pipe(
    Stream.map(value => { cache.set($.props.id, value); return Message.TabData({ value }) })))]
```

每个协议都长出各自的抓取与失效逻辑，缓存条目与刷新策略无法统一，同一地址的消费者对其当前值各执一词。

## store 的使用窄而明确

前端 store 承载共享的查看或交互状态。其 spec 声明初始状态、修改它的 actions，以及值需要跨刷新保留时的持久化 key——由框架机械执行，会话作用域实例会给该 key 加后缀，使各会话实例独立持久化。store 的属性与修改它们的 actions 被封装并以窄接口注入：组件收到 `store` Atom 与它使用的 action callback，读取自己声明的投影，绝不接收整个视图 store。业务数据住在对象层而不是 store，设置变更走设置接口而不是 store 状态。

- 判断依据：注入面是窄接口还是 store 对象本身，以及句柄是在 `apply` 内还是在模块层构建。
- 持久化：spec 的 `persist` key 就是全部机制，由框架执行；引擎实例暴露 `getSnapshot`、`subscribe`、烘焙后的 actions 与 `clearPersisted`，没有任何代码手工灌入状态。
- 不在范围内：不改变设置时，渲染状态放 store 没问题；组件 model 状态不是 store 内容。[组件输入](../subsystems/slots.zh.md#component-inputs) 正家负责声明的 store 如何变成 props，[Web 客户端架构](../subsystems/web-client.zh.md) 正家负责业务数据住在哪里。
- 例外：模块层导出 store 句柄被禁止——模块缓存身份会在插件重载之间变成伪单例；把注入面重构为窄接口无需单独批准。
- 修法：把 inject 返回中的 store 句柄换回组件渲染的字段与 action callback，并把句柄留在 `apply` 内。

一个句柄在 `apply` 内构建并传给注册项，inject face 只携带视图使用的 action：

```ts ignore-check
// The handle is built in apply; persistence is the spec's own key.
const sidebarStore = createSidebarStore()   // defineStore({ init, actions, persist: 'sidebar' })

ctx.slots.register(
  { name: 'sidebar.header', store: sidebarStore, inject: () => ({ onSelect: selectPanel }) },
  SidebarHeader,
)

const TitleRead = atomRead('SidebarHeader.title', (state: SidebarState) => state.title)

// The component reads one projection of the store Atom and writes through an action.
const SidebarHeader = Html.component({
  name: 'SidebarHeader',
  props: componentProps<Props>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { title: { owner: TitleRead, select: (_model, props) => props.store } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => Button(h, { variant: 'ghost', size: 'sm' })
    .on('click', () => { h.props.onSelect() })
    .children(h.reads.title),
})
```

整个视图 store 被注入供组件自行挑字段，模块层句柄则把实例生命周期从框架手中拿走：

```ts ignore-check
// The component receives the store itself and picks its own fields.
const inject = () => ({ viewStore })

const SidebarHeader = Html.component({
  name: 'SidebarHeader',
  props: componentProps<{ viewStore: SidebarStoreHandle }>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.button.on('click', () => { h.props.viewStore.actions.select() })
    .children(h.props.viewStore.getSnapshot().activePanel.title),
})

// Module-level handle: one identity shared by every plugin load.
export const paneStore = createPaneStore()
```

组件的依赖面不再可审计，共享模块身份活过每一次 scope 拆除：两个面板最终落到同一个实例上，而不是各有一个。

## 身份与初始状态是有意设计的

切换状态不会重新挂载控件或替换其 DOM 节点：组件实例与其 DOM 身份在同一次状态变化中保持，因此焦点、选区和进行中的草稿都能存活。初始状态在首个流程运行时即已就绪——`init` 准备数据并建立状态——而不是稍后由 mount 或 subscription 填充。组件收到的是 Atom 与 action callback，而不是整个 service。

- 判断依据：状态变化后，控件实例及其 DOM 节点是否保持身份；先卸载再挂载就是违规。初始化路径按同一方式判断：在 `init` 中建立的状态通过，由 mount 或 subscription 写入的状态失败。
- 依赖面：声明的读取项选择子状态，action callback 写回。把整个 service 作为 prop 或注入成员传入即失败。
- 范围：持有内部实例与 model 状态的输入和命令控件，以及由 factory 创建的业务视图。
- 例外：确实必需的重新挂载——切到实例状态无法迁移的数据集——必须在评审中连同状态迁移方案一起解释；影响控件实例生命周期的变更由评审者接受。
- 修法：在 `init` 构建状态之处推导初始值，保持布局节点挂载并只改变 props，用三个窄 share 取代 service prop。

草稿随会话存在，作曲器节点保持挂载，只有 props 改变：

```ts ignore-check
const Composer = Html.component({
  name: 'Composer',
  props: componentProps<ComposerProps>(),
  model: composerModel,
  message: ComposerMessage,
}).make({
  // The draft is built by the first flow; nothing fills it in later.
  init: $ => ({ text: draftOf($.props.sessionId), canSend: false }),
  update: $ => $.model,
  view: h => h.div.class(css.composer).attr('data-ready', h.props.canSend ? '' : undefined)
    .children(h.model.text),
})
```

初始状态晚一趟到达，带 key 的控件在每次会话切换时被重建：

```ts ignore-check
// The draft is filled in after the first mount.
init: () => ({ text: '' }),
subscriptions: $ => [Subscription.make('draft', [$.props.sessionId], () =>
  Stream.fromEffect(Effect.sync(() => $.send(ComposerMessage.DraftLoaded(draftOf($.props.sessionId))))))],

// The keyed composer unmounts on every session switch.
Composer(h, { key: String(sessionId), props: { sessionId } })
```

首帧渲染空草稿，每次会话切换都丢掉焦点、选区以及用户已经输入的内容。

## Mount 与 Subscription 不是状态同步器

`Mount` 用于需要元素宿主节点的工作，`Subscription` 用于渲染器不分派的输入。两者都不记录可由渲染推导的状态：布局测量必须先回答为什么在这里发生、为什么 CSS 表达不了、为什么必须是像素测量；只有通过之后它才成为 mount，并获得所属领域专家的确认。绑定逻辑或把 props 镜像进 model 属于 inject face，不属于 mount 或 subscription。

- 判断依据是目的而不是 API 名：mount 或 subscription 究竟为哪个测量、哪个绑定而存在。记录状态或绑定逻辑的条目要回到 inject face；只有通过三个问题的测量才留下，其结果经 message 进入 model 再由视图读取。
- 不在范围内：mount 与 subscription 的时机差异是背景事实，不是把其中一个改写成另一个的许可。
- 例外：保留任何像素测量都需要所属领域专家确认，并在变更中记录该确认。
- 修法：用 CSS 表达布局——grid、`aspect-ratio`、容器查询——或在 mount 中收集测量并只暴露一个值。

布局由 CSS 声明，唯一通过问题的测量是一个 mount，其结果由 model 携带：

```ts ignore-check
// Fix 1 — express the layout in CSS and delete the measurement.
// .card { display: grid; grid-template-columns: minmax(0, 1fr) auto; aspect-ratio: 16 / 9; }

// Fix 2 — the approved measurement is one mount returning one value.
const MeasureGutter = Mount.make('Card.MeasureGutter', { args: Schema.Struct({}) }, node =>
  Effect.sync(() => node.getBoundingClientRect().width))

view: h => h.div.class(css.card).style({ '--gutter': `${h.model.gutter}px` })
  .onMount(MeasureGutter({}).pipe(Mount.map(gutter => CardMessage.Measured({ gutter }))))
```

下面前两个条目回答的是错误的问题——该用哪个 API——第三个则把绑定停在 mount 里：

```ts ignore-check
// A pixel measurement the design did not need.
onMount(MeasureGutter({}).pipe(Mount.map(gutter => CardMessage.Measured({ gutter }))))

// The same measurement through a subscription instead.
subscriptions: $ => [Subscription.make('gutter', [$.props.id], () => measureStream($.props.id))]

// Logic binding parked in a mount instead of the inject face.
onMount(Effect.sync(() => { document.addEventListener('keydown', handler) }).pipe(Effect.as(Component.noop)))
```

改名并没有解决布局问题，测到的高度现在取决于选了哪个 API，快捷键也晚一趟绑定，而不是经 inject face 绑定。

## 组件不向上发布可由渲染推导的数据

组件绝不在 `init`、`update`、mount 或 subscription 中调用父级 callback 或发出 event，而载荷可由自身 props 或读取项推导。这样的推送要多花一次父级渲染，父级首帧仍拿不到该值，并让之后任何状态变化变成渲染级联。值应在它已经存在的渲染处决定，由宿主经渲染期通道接收，或由用户手势在自己的 handler 中更新自己的状态。

- 判断依据：在 `init`、`update`、mount 主体或 subscription callback 中调用来自 props 的 callback，其参数源自当前 props 或读取项，且没有外部事件或订阅事实驱动。
- 评审中要指出的后果：多一次渲染；父级首帧缺值；省略成员时订阅 key 过期；callback → 父级状态 → 渲染级联；子组件生命周期与父级状态纠缠。
- 不在范围内：响应真实外部事件的 callback——用户手势、socket 帧——不属于此模式，事件 handler 可以发布自己的结果。
- 例外：默认没有；任何例外都需要所属领域专家确认。
- 修法（按顺序）：在状态已经存在的地方渲染 UI；宿主必须渲染时，在渲染期把值交出去；状态跨 entry 共享时，移到 inject face 或声明的 store。

控件渲染在状态已经存在的地方，共享变体在渲染期读取，写入留在手势 handler 中：

```ts ignore-check
// 1. Render it where the state already lives; no channel is needed.
h.button.on('click', () => { h.props.setShowOriginal(!h.props.showOriginal) })
  .children(h.props.showOriginal ? rendered : source)

// 2. The host renders it: the flag is a declared model read, written only from the gesture handler.
Button(h, {}).on('click', () => { h.props.toggleOriginal() })
  .children(h.model.showOriginal ? rendered : source)
```

`label` 与 `disabled` 可由渲染推导，因此从 mount 调用父级 setter 会让父级渲染两次，首帧仍然没有标题：

```ts ignore-check
onMount(Effect.sync(() => { h.props.setHeaderAction({ label: h.props.label, disabled: h.props.disabled }) })
  .pipe(Effect.as(Component.noop)))
```

父级为本可在第一趟拿到的数据渲染两次，标题晚一趟出现或闪烁，而发布时机由子组件生命周期决定。

## 构建与样式各归其主

客户端包的每项构建调整都经该包的 tsdown 插件完成，包不新增自己的构建分支。样式经 CSS Modules，只有图片、GIF 与 SVG 被内联——内联进 CSS 而不是组件模块。大段文本绝不内联在 TypeScript 模块中，`style` 对象只承载运行时计算的值，因为静态值与样式变体属于 CSS Module 类名。

- 判断依据：包内新增构建分支而不走 tsdown 插件；功能样式出现字面颜色、组件库或 Tailwind；组件模块中出现 base64 数据或大段文本；`style` 对象携带静态值或变体切换。
- 不在范围内：测量出的 gutter 或进度百分比等运行时计算值可以进入 `style`，组件局部自定义属性可以携带布局值。[组件规则](../web-styling.zh.md#component-rules) 正家负责 token、CSS Module 与类名规则。
- 例外：新增构建分支或新的内联形式必须在落地前的评审中解释，由所属包的规则决定是否保留。
- 修法：把变体移进由 `className` 切换的 CSS Module 类，把 base64 留在构建链生成的 CSS 里，并从组件模块删除大段文本常量。

组件切换类名与 data 属性，CSS Module 拥有表现：

```ts ignore-check
import css from './Card.module.css'

// Style variants are class names, not style-object branches.
const Card = Html.component({
  name: 'Card',
  props: componentProps<CardProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.div.class(css.card, h.props.active ? css.active : false)
    .attr('data-tone', h.props.tone)
    .children(h.props.children),
})
```

大段文本与内联二进制数据进入模块，`style` 对象编码了主题无法覆盖的变体：

```ts ignore-check
const HUGE = '...several KB of text...'   // large text inline in the module

// A variant switch and an inlined asset both sit in the style object.
h.div.style({ color: toneColor, backgroundImage: `url(${AVATAR_DATA_URL})` })
```
打包产物携带了本应属于 CSS 与资源的文本和二进制数据，diff 里是不可读的二进制块，主题覆盖再也触不到那个颜色。

<a id="keyed-selectors"></a>
## 选择器通过类或属性匹配，而不是 `:not`、`:empty` 或 `:has`

选择器最右侧的复合选择器通过类、id、属性或标签类型点名它要设置样式的元素；组件为设计所需的状态设置该类或属性。Chromium 把每条规则归到该复合选择器的 key 下，只对携带该 key 的元素求值。没有 key 的规则要对每个重算样式的元素求值，`:not()`、`:empty` 与 `:has()` 还会在每个元素上完整计算；祖先上的 `:has()` 会让祖先内任何变化都重设其子树样式。长会话中一条这样的规则就能把每个流式增量或滚动帧变成整文档工作，而单个 diff 看不出来。诸如“非空行之后的间距”或“行获得焦点时的标签”这样的视觉要求有结构性的答案：组件知道状态，并把它点名出来。

- 判断依据：卫生门禁中的 [`verify-css-selectors`](../../scripts/verify-css-selectors.ts) 会拒绝最右侧复合选择器没有 key 却通过 `:not()`、`:empty` 或 `:has()` 匹配的情况（`:empty:not([class])`、`.row > :not(.nav)`），拒绝任何地方都没有点名类、id 或属性的选择器（`*`、`body *`、`:hover`），以及最右侧复合选择器之外的 `:has()`（`.row:has(.x) .label`）。评审者也会拒绝用另一种写法绕开该检查的规则。
- 不在范围内：带 key 的复合选择器可以使用 `:not()` 或 `:empty`（`.reasoning:empty`、`.row:not([hidden])`），因为 key 限定了候选范围；类作用域的通配与位置选择器（`.card *`、`.list > :first-child`、`.list > * + *`）以及作用于被样式元素自身的 `:has()`（`.row:has(> .icon)`）允许。门禁列出的基础样式表豁免前两条规则。[组件规则](../web-styling.zh.md#component-rules) 正家负责其余选择器风格。
- 例外：无法带 key 的规则在其上一行的 `/* css-selector-gate: <reason> */` 注释中说明原因，由评审接受该理由。既有选择器记录在[门禁基线](../../scripts/css-selectors.baseline.json)中；基线只收缩，修复时运行 `pnpm run verify-css-selectors --prune`。
- 修法：写 `:not`、`:empty` 或 `:has` 之前，先问设计指的是哪个元素、哪种状态，再把两者都命名出来。把类或 `data-*` 属性放在规则设置样式的元素上；在组件中推导“有状态”“已展开”“为空”等状态，并渲染为类、`aria-*` 或 `data-*` 属性；用带 key 的复合选择器之间的兄弟组合器表达“可见行之后”；父级必须重设子级样式时，在父级设置自定义属性，并在子级的带 key 规则中读取。

组件点名状态，每条规则的最右侧复合选择器都带 key：

```css
/* The row renders data-has-status exactly when it renders the status. */
.heading[data-has-status] .text { flex-basis: auto; }
/* Visible members carry their key; the sibling combinator spaces them. */
.content > [data-chat-flow-key]:not([hidden]) ~ [data-chat-flow-key]:not([hidden]) { margin-top: 4px; }
```

规则从 DOM 推导状态，于是 Chromium 对每个重算样式的元素求值，并在无关变化时重设子树样式：

```css
.body > :empty:not([class]) { margin-bottom: -4px; }
.heading:has(.statusText) .text { flex-basis: auto; }
.content > :not([hidden]) ~ :not([hidden]) { margin-top: 4px; }
```
在 240 轮历史的流式场景中，一条这样的规则花了约 3 秒主线程样式重算（Issue #8790）。

## key 说明它标识什么

只有 child 调用点名它代表哪个实体或哪个实例时才传 `key`，并说明该身份——例如 `turnId` 在单个会话内唯一。多数列表已有稳定业务 id，无需额外 key。为压下诊断或编码渲染顺序而发明的 key 声称了数据并不具备的身份，数组下标永远不是那种身份，因为插入或删除会把后续每一项移到不同实例上。

- 判断依据：条目身份能否由位置或稳定 id 表达。传 key 时，变更说明它为何唯一；可变列表上的 `key: String(index)` 失败。
- 不在范围内：只含一个无 key 子组件的列表在第二个同定义子组件出现前可用；该 key 是条目的稳定业务 id，不是它旁边的第二个 key。
- 例外：无。普通变更无需签字，共享组件的 key 语义在评审中说明。
- 修法：使用实体的稳定 id；两行确实共享一个 id 时，修复 id 来源，而不是把下标混进 key。

key 是轮次自己的 id，其在会话内的唯一性正是元素代表的身份：

```ts ignore-check
// turnId is unique inside a session; the id is the identity.
view: h => h.ol.children(...h.props.turns.map(turn =>
  TurnRow(h, { key: turn.turnId, props: { turn } })))
```

下标冒充身份，列表变化时后续每一行都换了身份：

```ts ignore-check
// The index stands in for identity.
view: h => h.ul.children(...h.props.items.map((item, index) =>
  Row(h, { key: String(index), props: { item } })))
```
插入或删除之后，后续每一行都在新数据上保留旧状态，于是展开行或进行中的编辑出现在错误的条目上。

## 每个共享层保持自己的隔离级别

功能在自己的包内吸收需求，它需要与共享代码保持多大分离，取决于该代码属于哪个共享层。要找的违规是把功能特有概念放进共享层，因为其他每个消费者此后都得理解不属于自己的概念，而且该分支很难撤回。

| 共享代码 | 功能保持的隔离 |
|---|---|
| `ui-primitives`，编目的控件 | 消费编目控件。新控件先在功能包内起步，只有第二个消费者需要时才提升进共享目录。 |
| `ui-layout` 与外壳布局 | 消费它；在功能包内用包装、覆盖样式或新增层适配。 |
| `ui-renderer` 与其他渲染机制 | 业务代码不产生值依赖；只通过有文档的注册缝扩展——slot、provide/inject 标准 source、声明 store。 |
| 另一个功能插件 | 不运行时导入、不转发它的值。UI 经 slot 跨越，行为经注入 service 跨越；共享运行时代码只放在窄静态所有者中，如 `client/store`、`ui-primitives` 或浏览器安全工具包。 |
| 数据对象层（`client/connection`、`session-controller/client`、`client/store`） | 通过有文档的表面读取；功能自己的概念不进入这些对象或其 store。 |
| 功能自己的包 | 不受限——需求在这里吸收，包括自己的行、排序与呈现。 |

- 判断依据：diff 是否把功能特有的分支、字段或概念放进功能包之外的任何层。
- 不在范围内：功能自己拥有的代码，以及确实通用而非某个功能所需的共享层变更。
- 例外：共享层变更需要所属领域专家确认，并对每个消费者回归；GUI 变更运行 [packages/client/AGENTS.md](../../packages/client/AGENTS.md) 中的最低检查。
- 修法：在功能包内吸收需求；需求确实通用时，在独立变更中提升到共享层并取得所有者签字。

功能拥有自己的行渲染与排序规则，基础组件原样消费：

```ts ignore-check
// The feature owns its rows; the base is consumed, not edited.
// packages/client/ui-workspace/src/client/rows/WorkspaceBrowser.ts
export const WorkspaceBrowser = Html.component({
  name: 'WorkspaceBrowser',
  props: componentProps<WorkspaceBrowserProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.ul.children(...[...h.props.rows]
    .sort((a, b) => Number(b.archived) - Number(a.archived))
    .map(row => WorkspaceRow(h, { key: row.id, props: { row, onArchive: h.props.onArchive } }))),
})
```
基础组件学会了一个功能的排序规则，于是每个消费者都继承不属于自己的概念：

```ts ignore-check
// ui-layout: the base learns one feature's ordering rule.
view: h => h.ul.attrs(h.props.listAttributes).children(...[...h.props.rows]
  .sort((a, b) => Number(b.archived) - Number(a.archived))
  .map(row => Row(h, { key: row.id, props: { row } })))
```
`ui-layout` 的其他每个消费者从此都得理解只有某个功能才有的归档概念，撤回该分支意味着审计所有消费者。
