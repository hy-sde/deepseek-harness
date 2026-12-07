# Client component rules

English | [中文](client-components.zh.md)

Rules for client components, their state, and their live inputs. [packages/client/AGENTS.md](../../packages/client/AGENTS.md) carries the detailed discipline; [slots.md](../subsystems/slots.md) owns the Slot design and [web-styling.md](../web-styling.md) the styling rules. Each section below states the requirement, how a reviewer judges it, where its boundary and exception sit, and a correct and a wrong example.

## State arrives through derived props

A Slot component receives everything it renders through derived props: owner data and standard sources in `PropsRuntime`, business data and private atoms through its registration's inject face, shared view state through a declared store, and localized copy through the `t` seat. It never reads one large global snapshot at the top of the tree to hand values down, and it never subscribes itself: every live value is a `reads` entry whose `select` returns one atom, so the mounted tree's `AtomRegistry` subscribes exactly the atoms the view names. Without that narrowness any unrelated field change re-runs the subtree, which is how a long session under streaming events loses frames while the user scrolls or types.

- Judged by: at the registration and at its render site, the author must be able to name which atoms the component reads and which of its incoming props keep a stable identity across renders. Every `select` returns one projection, never a whole snapshot the view slices, and every source keeps the same object identity while its snapshot value changes.
- Not covered: the component's own model (a fold, a hover, a draft) is not injection content, and a component that reads nothing outside the tree needs no new read.
- Exception: a new standard source or read changes the Slot contract, so that change states its impact — which components read what — in review; using an existing source needs no per-component approval.
- Fix: narrow the injected source to what the view renders, declare one read per fact, and pass a narrow action set instead of a store or service handle. [Component inputs](../subsystems/slots.md#component-inputs) owns `reads`, the standard sources, and how each becomes a prop.

The registration carries plain data, a narrow action set, and one private source; the component declares one read for the value it renders:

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

The top-level component reads the whole snapshot and hands it down as one prop, so the render site can no longer answer either question above:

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

Every field change in that snapshot re-runs the whole sidebar subtree, and the child's read set is invisible to the site that bound it.

## Props carry data and callbacks, not views or nodes

A prop is data or a callback; markup travels through a declared child slot or a headless component's `view` closure. Passing a `View.Content`, a component definition, or a render function as a prop value or an injected member hides a second composition path that the Slot contract does not describe, moves render control from the registration surface to the call site, and lets one package assemble another package's markup. New node-valued props or injected members are never added; a location that needs host-supplied markup is declared as a child slot instead.

- Judged by: `View.Content`, `View.Input`, a component definition, or an `(h) => ...` closure in a component's props type, in an inject factory's return value, or in an owner-props object at a render site.
- Not covered: node-valued fields that already shipped keep working. The rule triggers when a change touches one, and that change converts it rather than extending it. A builder's own invocation options, such as `Modal`'s `slots`, are markup parameters of a function the caller runs in its own view, not props of a registered component.
- Exception: when the conversion cannot happen in the same change, the owning domain expert confirms the deferral and the change records that confirmation; the author never self-approves.
- Fix: declare the location in the parent registration's `children`, render it with `renderSlot(h, ...)`, and pass data through the child's props. [Extension rules](../subsystems/slots.md#extension-rules) own which package may declare and render which slot.

The header location is a declared child slot, so the host passes data and the registered component owns its markup:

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

A prebuilt node crosses the boundary as a prop value, so the composition path it travels is not declared anywhere:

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

The card's Slot contract stops describing what it renders, the call site keeps render control, and the badge's package becomes a runtime reference from whoever passes it.

## A slot registration is a stable component definition

The value registered into a slot is a module-scope `Html.component` definition. A definition built during an apply or render pass is a new identity on every pass, and the renderer treats a changed identity as a different component: it unmounts the subtree and mounts a fresh one, which resets expanded rows, input focus, scroll position, and the component's model. Registration-time parameters reach the component through props or the inject face rather than by closing over pass-local variables.

- Judged by: where the registered value is created. An `Html.component(...).make(...)` inside an apply closure or a render body, a definition created inside another component's closure, and a wrapper that rebuilds the definition each pass all fail; a module-scope `const` definition passes.
- Not covered: the rule constrains the identity of the registered value, not its complexity. A stable definition may still read props, declared reads, and callbacks.
- Exception: creating a definition during a pass is correct only when the caller wants the remount, and an ordinary change needs no separate approval; a change to the form of the Slot contract follows the injection-face review described under State arrives through derived props.
- Fix: move the definition to module scope, type its props from the registration's shares, and pass the varying value through the inject face instead of the closure.

The registration holds one stable reference to a module-scope definition, and the varying value arrives injected; the render site supplies the local definition:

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

An inline arrow at the render site creates a new definition whenever that render runs:

```ts ignore-check
// A new definition each time this render runs.
props.renderFactorySlot(h, 'panel', {}, {
  slots: { title: (h, { props }) => h.span.children(`${props.title} (${props.count})`) },
})
```

The renderer sees a different identity from the previous occurrence, remounts the seat, and resets its local state — expanded, focused, or scrolled position — on an otherwise unrelated update.

## Components never receive a Cordis context

`ctx` belongs to the apply world: the plugin body and the inject factories closed over it. A component never receives a Cordis context, never imports a service class to poke it, and never reads a renderer-owned context, because business components see zero contexts — the slot outlets' bindings are internal to `ui-renderer`. A bare observable reaches a component only through the inject face as a source prop, and a component that subscribes or snapshots directly owns a lifecycle that nothing on the inject face releases.

- Judged by: `ctx` or `Context` in a component's parameter or props type; a component body copying a source snapshot without a declared read, calling `subscribe`, or building a `Mount`/`Subscription` over a source the inject face already exposes; a service class imported into a component module.
- Not covered: a component-internal behavioral effect that subscribes to nothing outside the tree (a timer, a media query) is not injection content and stays in the component.
- Exception: none. A direct subscription still present in a component is remediation work owned by that entry's owner, not a precedent for new code.
- Fix: move the fact into the registration's `inject` — plain data and callbacks, with bare sources or Atoms in the reserved `sources`/`keyedSources` compartments — or into a declared store, and read it through a declared `reads` entry.

Injection binds the source, and the component reads one declared projection whose subscription the mount registry owns:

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

The component holds `ctx` and reads the source itself, so the subscription and its lifetime belong to the component:

```ts ignore-check
function TabView({ ctx }: { ctx: Context }) {
  const store = ctx.get('tabStore')                     // component holds the container
  return h.span.children(store.observable.getSnapshot().title)   // raw source read in render
}
```

No one releases that subscription, updates fire outside the renderer's scheduling, and the component is now bound to one store implementation.

## Context comes from the current scope

`session`, `panel`, `tab`, and the like come from the current scope — a standard source, an owner prop, a slot-level `inject` source, or the occurrence `hookContext`. A new global `current`, `active`, `selection`, or `viewId` is not a channel for reaching them, so the several composers and conversations of one session each work independently.

The judged condition is whether a component obtains its context through the scope, or through a global field. Multi-instance behavior is the test: two composers under one session must not cross. Where an object really is globally unique, a service or instance carries it and callers `inject` it explicitly.

```ts
// The injected factory closes over the scope's own session and panel.
interface Scope { readonly session: string; readonly panel: string }
const inject = (ctx: Scope) => ({ session: ctx.session, panel: ctx.panel })
```

```ts ignore-check
const activeTabId = globalThis.__activeTabId   // every tab reads the same value
```

The wrong form makes instances cross-talk, and ownership of state becomes unauditable.

## Resource consumers go through `keyedSources.resource`

An element that shows a resource reads it through the standard keyed source, addressed by the resource's protocol and address, and a domain projection composes over that Atom — a Tab, a panel, a domain-owned `UiAtom.family` — without rebuilding the fetch, cache, or subscription underneath. A second read path per protocol splits cache and invalidation policy, so one address can be live in one place and stale in another.

- Judged by: the read path. A `reads` entry selecting `props.keyedSources.resource<Protocol>(address)`, or a domain Atom whose body calls it, passes; a hand-built subscribe-and-cache, a copy of a provider's stream handling, or a flat generic source such as `tabStream(id)` fails.
- Not covered: non-resource local UI state — a collapse, a hover, a draft — stays in the model and gets no resource address. [Client resources](../subsystems/client-resources.md) owns the status values and what holds a resource open.
- Exception: reshaping the snapshot is free, but a projection that hides protocol differences behind conditional branches states its ownership in review, and a new protocol's source comes from that protocol's owner.
- Fix: select the resource Atom in one read, map its result onto what the component renders, and delete the bespoke cache.

The domain projection takes the standard source and only reshapes its result, so the bottom layer stays single:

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

A projection rebuilds subscription, cache, and invalidation under its own name, so the provider's lifecycle and the shared cache no longer apply:

```ts ignore-check
const cache = new Map<string, TabData>()   // bespoke cache

// A second stream path beside the resource registry.
subscriptions: $ => [Subscription.make('tab-data', [$.props.id], () =>
  Stream.fromEffect(Effect.promise(() => fetchTab($.props.id))).pipe(
    Stream.map(value => { cache.set($.props.id, value); return Message.TabData({ value }) })))]
```

Every protocol grows its own fetch and invalidation logic, cache entries and refresh policy cannot be unified, and consumers of one address disagree about its current value.

## Store usage is narrow and explicit

A front-end store carries shared viewing or interaction state. Its spec declares the initial state, the actions that mutate it, and — when the value should survive a reload — a persistence key the framework runs mechanically, with a session-scope instance suffixing that key so per-session instances persist independently. The store's attributes and the actions that mutate them are encapsulated and injected as a narrow interface: a component receives the `store` Atom and the action callbacks it uses, and reads a projection it declares, never the whole view store. Business data lives in the object layer rather than in a store, and a setting change goes through the settings interface, not through store state.

- Judged by: whether the injected face is a narrow interface or the store object itself, and whether the handle is built inside `apply` or at module level.
- Persistence: the spec's `persist` key is the whole mechanism, run by the framework; the engine instance exposes `getSnapshot`, `subscribe`, the baked actions, and `clearPersisted`, and nothing hydrates it by hand.
- Not covered: render state in a store is fine while it does not change a setting, and component-model state is not store content. [Component inputs](../subsystems/slots.md#component-inputs) own how a declared store becomes props, and [Web Client architecture](../subsystems/web-client.md) owns where business data lives.
- Exception: a store handle exported at module level is forbidden — module-cache identity is a disguised singleton across plugin reloads; restructuring an injection face into a narrow one needs no separate approval.
- Fix: replace the store handle in the inject return with the fields and action callbacks the component renders, and keep the handle inside `apply`.

One handle is built inside `apply` and passed to the registration, and the inject face carries only the action the view renders:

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

The whole view store is injected for the component to pick fields from, and a module-level handle takes instance lifecycle away from the framework:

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

The component's dependency face stops being auditable, and the shared module identity outlives every scope teardown: two panes end up on one instance instead of one each.

## Identity and initial state are deliberate

Switching state does not remount a control or replace its DOM node: the component instance and its DOM identity stay the same across a state change, so focus, selection, and an in-progress draft survive it. Initial state is ready when the first flow runs — `init` prepares the data and establishes the state — instead of being filled in later by a mount or a subscription. A component receives atoms and action callbacks rather than a whole service.

- Judged by: after a state change, whether the control instance and its DOM node keep their identity; an unmount followed by a mount is the violation. The initialization path is judged the same way: state established in `init` passes, state written from a mount or subscription fails.
- Dependency face: declared reads select a sub-state, and action callbacks write back. A whole service passed as a prop or an injected member fails.
- Scope: input and command controls that hold an internal instance and model state, and business views created by a factory.
- Exception: a genuinely required remount — switching to a data set whose instance state cannot migrate — is explained in review together with the state migration plan; the reviewer of a change that affects a control's instance lifetime accepts it.
- Fix: derive the initial value where `init` builds its state, keep the layout node mounted and vary its props, and replace a service prop with the three narrow shares.

The draft exists with the session and the composer node stays mounted while only its props change:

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

Initial state arrives one pass late, and the keyed control is rebuilt whenever the session changes:

```ts ignore-check
// The draft is filled in after the first mount.
init: () => ({ text: '' }),
subscriptions: $ => [Subscription.make('draft', [$.props.sessionId], () =>
  Stream.fromEffect(Effect.sync(() => $.send(ComposerMessage.DraftLoaded(draftOf($.props.sessionId))))))],

// The keyed composer unmounts on every session switch.
Composer(h, { key: String(sessionId), props: { sessionId } })
```

The first frame renders an empty draft, and every session switch drops focus, selection, and whatever the user had typed.

## Mounts and subscriptions are not state synchronizers

A `Mount` exists for work that needs an element's host node, and a `Subscription` exists for input the renderer does not dispatch. Neither records render-derivable state: a layout measurement first answers why it happens here, why CSS cannot express it, and why it must be a pixel measurement; only then does it become a mount with the owning domain expert's sign-off. Binding logic or mirroring props into the model belongs in the inject face, not in a mount or a subscription.

- Judged by purpose, not by API name: which measurement or which binding the mount or subscription exists for. A state-recording or logic-binding entry returns to the inject face; only a measurement that survived the three questions stays, and its result reaches the view through a message and the model.
- Not covered: the timing difference between a mount and a subscription is background fact and not a license to rewrite one as the other.
- Exception: any retained pixel measurement needs the owning domain expert's confirmation, and the change records that confirmation.
- Fix: express the layout in CSS — grid, `aspect-ratio`, a container query — or collect the measurement inside the mount and expose one value.

Layout is declared in CSS, and the one measurement that survived the questions is a mount whose result the model carries:

```ts ignore-check
// Fix 1 — express the layout in CSS and delete the measurement.
// .card { display: grid; grid-template-columns: minmax(0, 1fr) auto; aspect-ratio: 16 / 9; }

// Fix 2 — the approved measurement is one mount returning one value.
const MeasureGutter = Mount.make('Card.MeasureGutter', { args: Schema.Struct({}) }, node =>
  Effect.sync(() => node.getBoundingClientRect().width))

view: h => h.div.class(css.card).style({ '--gutter': `${h.model.gutter}px` })
  .onMount(MeasureGutter({}).pipe(Mount.map(gutter => CardMessage.Measured({ gutter }))))
```

Both of the first two entries below answer the wrong question — which API to use — and the third parks a binding in a mount:

```ts ignore-check
// A pixel measurement the design did not need.
onMount(MeasureGutter({}).pipe(Mount.map(gutter => CardMessage.Measured({ gutter }))))

// The same measurement through a subscription instead.
subscriptions: $ => [Subscription.make('gutter', [$.props.id], () => measureStream($.props.id))]

// Logic binding parked in a mount instead of the inject face.
onMount(Effect.sync(() => { document.addEventListener('keydown', handler) }).pipe(Effect.as(Component.noop)))
```

The rename leaves the layout problem in place, the measured height now depends on which API was chosen, and the shortcut binds one pass late instead of through the inject face.

## A component does not publish render-derived data upward

A component never calls a parent callback, or emits an event, from `init`, `update`, a mount, or a subscription when the payload is derivable from its own props or reads. Such a push costs a second parent render, leaves the parent without the value on its first frame, and turns any later state change into a render cascade. The value is decided during render where it already lives, the host takes it through a render-time channel, or a user gesture updates its own state in its handler.

- Judged by: a callback from props called inside `init`, `update`, a mount body, or a subscription callback, whose argument derives from the current props or reads, with no external event or subscription fact driving it.
- Consequences to name in review: the extra render pass; the parent's first frame missing the value; a subscription key that goes stale when a member is omitted; the callback → parent state → render cascade; and a child lifecycle entangled with parent state.
- Not covered: a callback that reacts to a genuine external event — a user gesture, a socket frame — is not this pattern, and an event handler may publish its own result.
- Exception: none by default; any exception needs the owning domain expert's confirmation.
- Fix, in order: render the UI where the state already lives; if the host must render it, hand the value over during render; if the state is shared across entries, move it to the inject face or a declared store.

The control is rendered where its state already lives, and the shared variant is read during render while the write stays in the gesture handler:

```ts ignore-check
// 1. Render it where the state already lives; no channel is needed.
h.button.on('click', () => { h.props.setShowOriginal(!h.props.showOriginal) })
  .children(h.props.showOriginal ? rendered : source)

// 2. The host renders it: the flag is a declared model read, written only from the gesture handler.
Button(h, {}).on('click', () => { h.props.toggleOriginal() })
  .children(h.model.showOriginal ? rendered : source)
```

`label` and `disabled` are render-derivable, so calling the parent's setter from a mount makes the parent render twice and still lack the header on its first frame:

```ts ignore-check
onMount(Effect.sync(() => { h.props.setHeaderAction({ label: h.props.label, disabled: h.props.disabled }) })
  .pipe(Effect.as(Component.noop)))
```

The parent renders twice for data it could have had on the first pass, the header appears a pass late or flashes, and the child's lifecycle decides when it is published.

## Build and style follow their owners

Every build adjustment for a client package goes through the tsdown plugin for that package, and a package does not grow its own build branch. Styling goes through CSS Modules, and only images, GIFs, and SVG are inlined — inlined into CSS rather than into a component module. Large text never appears inline in a TypeScript module, and a `style` object holds only runtime-computed values, because static values and style variants belong to CSS Module class names.

- Judged by: a new build branch inside a package instead of the tsdown plugin; a literal color, a component library, or Tailwind in feature styling; base64 data or large text in a component module; and a `style` object carrying static values or a variant switch.
- Not covered: a runtime-computed value such as a measured gutter or a progress percentage may enter `style`, and a component-local custom property may carry a layout value. [Component rules](../web-styling.md#component-rules) own the tokens, CSS Module, and class-name rules.
- Exception: a new build branch or a new inline form is explained in review before it lands, and the owning package's rules decide whether it stays.
- Fix: move the variant into a CSS Module class switched by `className`, keep base64 in CSS produced by the build chain, and delete the large text constant from the component module.

The component switches class names and data attributes, and the CSS Module owns the presentation:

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

Large text and inlined binary data enter the module, and the `style` object encodes a variant the theme cannot override:

```ts ignore-check
const HUGE = '...several KB of text...'   // large text inline in the module

// A variant switch and an inlined asset both sit in the style object.
h.div.style({ color: toneColor, backgroundImage: `url(${AVATAR_DATA_URL})` })
```

The bundle carries text and binary data that belong in CSS and assets, diffs carry unreadable blobs, and a theme override can no longer reach that colour.

<a id="keyed-selectors"></a>
## Selectors match through a class or attribute, not `:not`, `:empty`, or `:has`

A selector's rightmost compound names the element it styles through a class, an id, an attribute, or a type; the component sets that class or attribute for the state the design needs. Chromium files each rule under the key of that compound and tests it only against elements carrying the key. A rule without a key is tested against every element whose style it recalculates, and `:not()`, `:empty`, and `:has()` are evaluated in full on each of them; a `:has()` on an ancestor makes every change inside the ancestor restyle its subtree. In a long Session one such rule turns each streamed delta or scroll frame into whole-document work, and no single diff shows it. A visual requirement such as "the gap after a non-empty row" or "the label while the row is focused" has a structural answer: the component knows the state and names it.

- Judged by: [`verify-css-selectors`](../../scripts/verify-css-selectors.ts) in the hygiene gates rejects a rightmost compound without a key that matches through `:not()`, `:empty`, or `:has()` (`:empty:not([class])`, `.row > :not(.nav)`), a selector that names no class, id, or attribute anywhere (`*`, `body *`, `:hover`), and `:has()` outside the rightmost compound (`.row:has(.x) .label`). A reviewer also rejects a rule that works around the check by spelling the same condition differently.
- Not covered: a keyed compound may use `:not()` or `:empty` (`.reasoning:empty`, `.row:not([hidden])`), because the key limits the candidates; class-scoped universal and positional selectors (`.card *`, `.list > :first-child`, `.list > * + *`) and `:has()` on the styled element itself (`.row:has(> .icon)`) are allowed. The base stylesheets the gate lists are exempt from the first two rules. [Component rules](../web-styling.md#component-rules) own the remaining selector style.
- Exception: a rule that cannot be keyed states why in a `/* css-selector-gate: <reason> */` comment on the line directly above it, and review accepts the reason. Existing selectors are recorded in [the gate's baseline](../../scripts/css-selectors.baseline.json); it only shrinks, and a fix runs `pnpm run verify-css-selectors --prune`.
- Fix: before writing `:not`, `:empty`, or `:has`, ask which element and which state the design means, then name both. Put a class or `data-*` attribute on the element the rule styles; derive state such as "has a status", "expanded", or "empty" in the component and render it as a class, `aria-*`, or `data-*` attribute; express "after a visible row" with a sibling combinator between keyed compounds; when a parent must restyle a child, set a custom property on the parent and read it in the child's keyed rule.

The component names the state, and each rule's rightmost compound is keyed:

```css
/* The row renders data-has-status exactly when it renders the status. */
.heading[data-has-status] .text { flex-basis: auto; }
/* Visible members carry their key; the sibling combinator spaces them. */
.content > [data-chat-flow-key]:not([hidden]) ~ [data-chat-flow-key]:not([hidden]) { margin-top: 4px; }
```

The rules derive the state from the DOM, so Chromium evaluates them on every restyled element and restyles subtrees on unrelated changes:

```css
.body > :empty:not([class]) { margin-bottom: -4px; }
.heading:has(.statusText) .text { flex-basis: auto; }
.content > :not([hidden]) ~ :not([hidden]) { margin-top: 4px; }
```

Streaming into a 240-turn history spent about 3 s of main-thread style recalculation on one such rule (Issue #8790).

## A key states what it identifies

Pass a `key` only when the child call names which entity or instance it represents, and state that identity — a `turnId`, for example, is unique inside one session. Most lists already have a stable business id and need no extra key. A key invented to silence a diagnostic or to encode render order states an identity the data does not have, and an array index is never that identity, because an insert or delete shifts every following item onto a different instance.

- Judged by: whether the item's identity can be expressed by position or by a stable id. When a key is passed, the change states what makes it unique, and `key: String(index)` over a mutable list fails.
- Not covered: a list of one keyless child works until a second child of the same definition arrives; that key is the item's stable business id and not a second key beside it.
- Exception: none. An ordinary change needs no sign-off, while the key semantics of a shared component are stated in review.
- Fix: use the entity's stable id, and when two rows genuinely share one id, fix the id source instead of mixing an index into the key.

The key is the turn's own id, whose uniqueness inside a session is the identity the element represents:

```ts ignore-check
// turnId is unique inside a session; the id is the identity.
view: h => h.ol.children(...h.props.turns.map(turn =>
  TurnRow(h, { key: turn.turnId, props: { turn } })))
```

The index stands in for identity, so every following row changes identity when the list changes:

```ts ignore-check
// The index stands in for identity.
view: h => h.ul.children(...h.props.items.map((item, index) =>
  Row(h, { key: String(index), props: { item } })))
```

After an insert or a delete, each following row keeps its previous state on new data, so an expanded row or an in-progress edit appears on the wrong item.

## Each shared layer keeps its own isolation level

A feature absorbs its requirement in its own package, and how much separation it must keep from shared code depends on which shared layer that code belongs to. The violation to look for is a feature-specific concept placed in a shared layer, because every other consumer then has to understand a concept that is not theirs and the branch is hard to withdraw.

| Shared code | Isolation a feature keeps |
|---|---|
| `ui-primitives`, the catalogued controls | Consume the catalogued control. A new control starts in the feature package and is promoted into the shared catalog only when a second consumer needs it. |
| `ui-layout` and the shell layout | Consume it; adapt in the feature package with a wrapper, an overridden style, or an added layer. |
| `ui-renderer` and the other render machinery | No value dependency from business code; extend only through the documented registration seams — slots, provide/inject-standard sources, declared stores. |
| Another feature plugin | No runtime import and no re-export of its values. UI crosses through slots and behavior through injected services; shared runtime code lives in a narrow static owner such as `client/store`, `ui-primitives`, or a browser-safe utility package. |
| The data object layer (`client/connection`, `session-controller/client`, `client/store`) | Read through the documented surface; a feature's own concepts do not enter these objects or their stores. |
| The feature's own package | Unrestricted — the requirement is absorbed here, including its own rows, ordering, and presentation. |

- Judged by: whether the diff puts a feature-specific branch, field, or concept into any layer but the feature's own package.
- Not covered: code the feature owns, and a change to a shared layer that is genuinely general rather than one feature's need.
- Exception: a shared-layer change carries the owning domain expert's confirmation and regresses every consumer; a GUI change runs the minimum check in [packages/client/AGENTS.md](../../packages/client/AGENTS.md).
- Fix: absorb the requirement in the feature package, or, when the need is genuinely general, promote it to the shared layer in its own change with the owner's sign-off.

The feature owns its row rendering and its ordering rule, and the base component is consumed unchanged:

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

A base component learns one feature's ordering rule, so every consumer inherits a concept that is not theirs:

```ts ignore-check
// ui-layout: the base learns one feature's ordering rule.
view: h => h.ul.attrs(h.props.listAttributes).children(...[...h.props.rows]
  .sort((a, b) => Number(b.archived) - Number(a.archived))
  .map(row => Row(h, { key: row.id, props: { row } })))
```

Every other consumer of `ui-layout` now has to understand an archive concept that only one feature has, and withdrawing the branch means auditing all of them.
