/** Native live composition. The registry owns authority; each mounted reader owns its atoms and effects. */
import { Component, Subscription, UiAtom, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { Atom } from 'effect/reactivity'
import { SnapshotAtoms, identityEqual, identityValue } from '@deepseek-ai/dsh-client-store'
import { componentProps } from './props.ts'
import {
  SlotOwnershipError, StaleAuthorizationError,
  type ChainRenderOpts, type HocRenderOpts, type HostObservable, type KeyedStandardSource,
  type RenderOpts, type ScopedStandardSourceBinding, type SessionAreaProps,
  type SlotEntryDef, type SlotMap, type SlotRendererHost, type SlotScope,
  type SlotSpec, type StandardSourceBinding, type StoredEntry, type StoredFactory,
} from '@deepseek-ai/dsh-client-ui-slots'

type Props = Record<string, unknown>
type Authority = StoredEntry | StoredFactory
type ScopeSource = HostObservable<StandardSourceBinding>
type Options = RenderOpts & ChainRenderOpts & Partial<HocRenderOpts>
interface Request {
  readonly runtime: NativeSlots
  readonly key: string
  readonly owner: object
  readonly options?: Options | undefined
  readonly inherited?: ScopeSource | undefined
}
interface Selection {
  readonly spec: SlotSpec<SlotEntryDef> | undefined
  readonly entries: readonly StoredEntry[]
  readonly root: StandardSourceBinding
  readonly binding: StandardSourceBinding | undefined
  readonly inherited: ScopeSource | undefined
  readonly revision: number
}
interface FactoryRequest {
  readonly runtime: NativeSlots
  readonly name: string
  readonly owner: object
  readonly caller: Authority
  readonly inherited?: ScopeSource | undefined
  readonly slots?: Readonly<Record<string, Component.Any>> | undefined
  readonly fallback?: View.Content<never> | undefined
}
interface FactorySelection {
  readonly definition: StoredFactory | undefined
  readonly root: StandardSourceBinding
  readonly binding: StandardSourceBinding | undefined
  readonly inherited: ScopeSource | undefined
  readonly revision: number
}
const absent = Atom.make<undefined>(undefined)

/** Renderer-instance adaptation and authority caches. No business snapshot is mirrored. */
export class NativeSlots {
  /** Snapshot atom cache shared by standard-source readers and locale revisions. */
  readonly atoms: SnapshotAtoms = new SnapshotAtoms()
  private readonly identities = new WeakMap<object, string>()
  private nextIdentity = 0
  private readonly fixed = new WeakMap<object, Props>()
  private readonly keyed = new WeakMap<KeyedStandardSource, (key: string, member?: string) => Atom.Atom<unknown>>()
  private readonly injections = new WeakMap<Authority, WeakMap<object, Props>>()
  private readonly rootInjections = new WeakMap<Authority, Props>()
  private readonly selectionAtoms = new Map<string, Atom.Atom<Selection>>()
  private readonly selectionRequests = new Map<string, Request>()
  private readonly factoryAtoms = new Map<string, Atom.Atom<FactorySelection>>()
  private readonly factoryRequests = new Map<string, FactoryRequest>()
  private readonly versions = new Map<string, HostObservable<number>>()
  private readonly factoryVersions = new Map<string, HostObservable<number>>()
  constructor(readonly host: SlotRendererHost) {}
  /**
   * Stable identifier of one object identity within this renderer instance.
   * @param value - object to identify.
   * @returns the object's renderer-local id.
   */
  id(value: object): string {
    let id = this.identities.get(value)
    if (id === undefined) { id = String(this.nextIdentity++); this.identities.set(value, id) }
    return id
  }
  /**
   * Cached atom of the live slot selection for one request signature.
   * @param request - slot key, owner, and option signature.
   * @returns the selection atom.
   */
  selection(request: Request): Atom.Atom<Selection> {
    const signature = `${request.key}\u0000${request.options?.entryKey ?? ''}\u0000${scopeSignature(request.inherited)}`
    this.selectionRequests.set(signature, request)
    let atom = this.selectionAtoms.get(signature)
    if (atom === undefined) {
      atom = Atom.readable((get) => {
        const current = this.selectionRequests.get(signature) as Request
        const host = this.host
        get(this.atoms.of(host.scopeRevision))
        get(this.atoms.of(this.version(current.key)))
        // A binding carries a Context and atoms, so a scope read marks it: the
        // reader compares a selection's fields, and a structural compare of one
        // would walk that graph.
        const root = identityValue(get(this.atoms.of(host.root)))
        const spec = host.specOf(current.key)
        const inherited = identityValue(current.inherited ?? host.scope('session')?.current)
        const binding = spec?.scope === 'root' || inherited === undefined ? undefined : identityValue(get(this.atoms.of(inherited)))
        const revision = host.locale === undefined ? 0 : get(this.atoms.of(host.locale)).revision
        return { spec, entries: host.entriesOfSlot(current.key), root, binding, inherited, revision } satisfies Selection
      })
      this.selectionAtoms.set(signature, atom)
    }
    return atom
  }
  /**
   * Cached atom of the live factory definition and binding for one request signature.
   * @param request - factory name, caller, and options.
   * @returns the factory selection atom.
   */
  factorySelection(request: FactoryRequest): Atom.Atom<FactorySelection> {
    const signature = `${request.name}\u0000${scopeSignature(request.inherited)}`
    this.factoryRequests.set(signature, request)
    let atom = this.factoryAtoms.get(signature)
    if (atom === undefined) {
      atom = Atom.readable((get) => {
        const current = this.factoryRequests.get(signature) as FactoryRequest
        const host = this.host
        get(this.atoms.of(host.scopeRevision))
        get(this.atoms.of(this.factoryVersion(current.name)))
        const root = identityValue(get(this.atoms.of(host.root)))
        const definition = host.factoryOf(current.name)
        const inherited = identityValue(current.inherited ?? host.scope('session')?.current)
        const binding = definition?.scope === 'root' || inherited === undefined ? undefined : identityValue(get(this.atoms.of(inherited)))
        const revision = host.locale === undefined ? 0 : get(this.atoms.of(host.locale)).revision
        return { definition, root, binding, inherited, revision } satisfies FactorySelection
      })
      this.factoryAtoms.set(signature, atom)
    }
    return atom
  }
  private version(key: string): HostObservable<number> {
    let source = this.versions.get(key)
    if (source === undefined) {
      source = { getSnapshot: () => this.host.getVersion(key), subscribe: listener => this.host.subscribe(key, listener) }
      this.versions.set(key, source)
    }
    return source
  }
  private factoryVersion(name: string): HostObservable<number> {
    let source = this.factoryVersions.get(name)
    if (source === undefined) {
      source = { getSnapshot: () => this.host.getFactoryVersion(name), subscribe: listener => this.host.subscribeFactory(name, listener) }
      this.factoryVersions.set(name, source)
    }
    return source
  }
  /**
   * Bind one standard source binding into cached atoms and keyed resolvers.
   * @param binding - source binding to adapt.
   * @returns the bound props carrying source atoms.
   */
  bind(binding: StandardSourceBinding): Props {
    let bound = this.fixed.get(binding)
    if (bound !== undefined) return bound
    const sources: Record<string, Atom.Atom<unknown>> = {}
    const keyedSources: Record<string, (key: string, member?: string) => Atom.Atom<unknown>> = {}
    for (const [name, source] of Object.entries(binding.sources)) sources[name] = source === undefined ? absent : this.atoms.of(source)
    for (const [name, resolver] of Object.entries(binding.keyedSources)) {
      if (resolver === undefined) { keyedSources[name] = () => absent; continue }
      let read = this.keyed.get(resolver)
      if (read === undefined) {
        read = (key, member) => { const source = resolver(key, member); return source === undefined ? absent : this.atoms.of(source) }
        this.keyed.set(resolver, read)
      }
      keyedSources[name] = read
    }
    bound = identityEqual({ ...binding.props, sources: identityEqual(sources), keyedSources: identityEqual(keyedSources) })
    this.fixed.set(binding, bound)
    return bound
  }
  /**
   * Merge root standard sources with an optional scoped binding.
   * @param root - root source binding.
   * @param binding - scoped source binding; omitted for root scope.
   * @returns the combined props.
   */
  standard(root: StandardSourceBinding, binding: StandardSourceBinding | undefined): Props {
    return merge(this.bind(root), binding === undefined ? {} : this.bind(binding))
  }
  private inject(authority: Authority, binding: StandardSourceBinding | undefined, actions: object | undefined): Props {
    const cached = binding === undefined ? this.rootInjections.get(authority) : this.injections.get(authority)?.get(binding)
    if (cached !== undefined) return cached
    const args: unknown[] = []
    if (binding !== undefined) args.push(binding.key)
    if (actions !== undefined) args.push(actions)
    const raw = authority.inject === undefined ? {} : (authority.inject as (...args: unknown[]) => Props)(...args)
    const { sources = {}, keyedSources = {}, ...plain } = raw
    const bound = merge(plain, this.bind({ key: undefined, sources: sources as StandardSourceBinding['sources'], keyedSources: keyedSources as StandardSourceBinding['keyedSources'], props: {} }))
    if (binding === undefined) this.rootInjections.set(authority, bound)
    else {
      let cache = this.injections.get(authority)
      if (cache === undefined) { cache = new WeakMap(); this.injections.set(authority, cache) }
      cache.set(binding, bound)
    }
    return bound
  }
  private live(authority: Authority): boolean {
    return 'name' in authority ? this.host.isFactoryLive(authority) : this.host.isLive(authority)
  }
  private authorize(authority: Authority, key: string, chain: boolean): void {
    if (!this.live(authority)) throw new StaleAuthorizationError(`renderSlot('${key}') from a disposed registration`)
    const spec = authority.children?.[key]
    if (spec === undefined) throw new SlotOwnershipError(`slot '${key}' is not declared by this registration's children`)
    if ((spec.kind === 'chain') !== chain) throw new SlotOwnershipError(`slot '${key}' requires ${spec.kind === 'chain' ? 'renderSlotChain' : 'renderSlot'}`)
  }
  /**
   * Build slot-render capabilities authorized by one registration.
   * @param authority - owning entry or factory.
   * @param inherited - session scope source inherited from the parent, when present.
   * @returns the capability props.
   */
  capabilities(authority: Authority, inherited: ScopeSource | undefined): Props {
    // oxlint-disable-next-line typescript/no-this-alias -- capability closures capture the renderer instance
    const runtime = this
    return {
      renderSlot: <Msg>(h: Html.H<Msg>, key: string, owner: object, options?: Options) => {
        runtime.authorize(authority, key, false)
        return SlotOutlet(h, { key: `slot:${key}:${options?.entryKey ?? options?.only ?? ''}`, props: identityEqual({ runtime, key, owner: identityValue(owner), options: options === undefined ? undefined : identityValue(options), inherited }) })
      },
      renderSlotChain: <Msg>(h: Html.H<Msg>, key: string, owner: object, options?: Options) => {
        runtime.authorize(authority, key, true)
        return SlotOutlet(h, { key: `chain:${key}`, props: identityEqual({ runtime, key, owner: identityValue(owner), options: options === undefined ? undefined : identityValue(options), inherited }) })
      },
      renderFactorySlot: <Msg>(
        h: Html.H<Msg>, name: string, owner: object,
        options?: { key?: string; slots?: Record<string, Component.Any>; fallback?: View.Content<never> },
      ) => {
        if (!runtime.live(authority)) throw new StaleAuthorizationError(`renderFactorySlot('${name}') from a disposed registration`)
        return FactoryOutlet(h, { key: options?.key ?? `factory:${name}`, props: identityEqual({ runtime, name, owner: identityValue(owner), caller: authority, inherited, slots: options?.slots === undefined ? undefined : identityValue(options.slots), fallback: options?.fallback === undefined ? undefined : identityValue(options.fallback) }) })
      },
      SessionArea: <Msg>(h: Html.H<Msg>, area: SessionAreaProps<keyof SlotMap & string, object>) => {
        if (!runtime.live(authority)) throw new StaleAuthorizationError('SessionArea from a disposed registration')
        const adapter = runtime.host.scope('session')
        if (adapter?.renderArea === undefined) throw new Error('SessionArea requires a session scope adapter')
        const source = Object.hasOwn(area, 'session') ? adapter.bindingSource(area.session) : inherited ?? adapter.current
        // Each area is its own child path; a plain element between them adds no
        // segment, so the area itself carries the key of the scope it binds.
        return SessionAreaOutlet(h, { key: `area:${sourceId(source)}`, props: identityEqual({ runtime, authority, area: identityValue(area), source }) })
      },
    }
  }
  /**
   * Assemble the standard, injected, store, locale, and capability props one entry renders with.
   * @param authority - owning entry or factory.
   * @param scope - slot scope kind.
   * @param root - root source binding.
   * @param binding - scoped binding, when the slot has one.
   * @param inherited - inherited session scope source.
   * @param occurrence - optional component occurrence identity.
   * @returns the merged entry props.
   */
  kit(
    authority: Authority, scope: SlotScope, root: StandardSourceBinding,
    binding: StandardSourceBinding | undefined, inherited: ScopeSource | undefined, occurrence?: object,
  ): Props {
    if (scope !== 'root' && binding === undefined) throw new Error(`${scope} slot requires a scope adapter`)
    const scoped = binding?.key === undefined ? undefined : binding as ScopedStandardSourceBinding
    let store
    if (scope !== 'root' && scoped === undefined) store = undefined
    else if ('name' in authority) store = this.host.factoryStoreOf(authority, scoped, occurrence as object)
    else store = this.host.storeOf(authority, scoped)
    const standard = this.standard(root, scope === 'root' ? undefined : binding)
    let props = merge(standard, this.inject(authority, scope === 'root' ? undefined : binding, store?.actions), this.capabilities(authority, inherited))
    if (store !== undefined) props = { ...props, store: this.atoms.of(store), actions: store.actions }
    if (authority.locale !== undefined) {
      const face = this.host.locale
      if (face === undefined) throw new Error(`locale namespace '${authority.locale}' rendered without a locale face`)
      const translate = face.bind(authority.locale)
      props = { ...props, t: (key: string, params?: Record<string, unknown>) => translate(key, params) }
    }
    return props
  }
  /**
   * Resolve the spec's injected face and observable sources around the standard props.
   * @param spec - slot definition supplying the injected face.
   * @param standard - standard props already bound for the entry.
   * @param context - hook context passed to selector-style sources.
   * @returns the common injected props.
   */
  common(spec: SlotSpec<SlotEntryDef>, standard: Props, context: unknown): Props {
    const face = spec.inject as Props | undefined
    if (face === undefined) return {}
    const { sources = {}, keyedSources = {}, ...plain } = face
    const resolved: Record<string, HostObservable<unknown>> = {}
    const sourceEntries = Object.entries(
      sources as Record<string, HostObservable<unknown> | ((standard: Props, context: unknown) => HostObservable<unknown>)>,
    )
    for (const [name, definition] of sourceEntries) {
      resolved[name] = typeof definition === 'function' ? definition(standard, context) : definition
    }
    return merge(plain, this.bind({ key: undefined, sources: resolved, keyedSources: keyedSources as StandardSourceBinding['keyedSources'], props: {} }))
  }
}
function merge(...parts: Props[]): Props {
  const result = identityEqual(Object.assign({}, ...parts) as Props)
  result.sources = identityEqual(Object.assign({}, ...parts.map(part => part.sources)))
  result.keyedSources = identityEqual(Object.assign({}, ...parts.map(part => part.keyedSources)))
  return result
}

/**
 * Families key their members by what identifies a logical read, never by a
 * fresh props object: a per-render props identity would mint a new atom every
 * render and keep the reader invalidating itself. Each token carries only a
 * cheap id; the request it stands for lives in a WeakMap.
 */
const requestTokens = new WeakMap<object, Request | FactoryRequest | AreaRequest>()
const tokenCaches = new WeakMap<NativeSlots, Map<string, { readonly id: string }>>()
let tokenSeq = 0
function requestToken(request: Request | FactoryRequest | AreaRequest, signature: string): { readonly id: string } {
  let cache = tokenCaches.get(request.runtime)
  if (cache === undefined) {
    cache = new Map()
    tokenCaches.set(request.runtime, cache)
  }
  let token = cache.get(signature)
  if (token === undefined) {
    token = { id: `${++tokenSeq}:${signature}` }
    cache.set(signature, token)
  }
  requestTokens.set(token, request)
  return token
}
const runtimeIds = new WeakMap<object, number>()
function runtimeId(runtime: object): number {
  let id = runtimeIds.get(runtime)
  if (id === undefined) { id = ++tokenSeq; runtimeIds.set(runtime, id) }
  return id
}
const sourceIds = new WeakMap<object, number>()
function sourceId(source: object): number {
  let id = sourceIds.get(source)
  if (id === undefined) {
    id = ++tokenSeq
    sourceIds.set(source, id)
  }
  return id
}

/**
 * The scope a slot site renders under. One slot key can render once per
 * retained Session area, and each of those sites resolves its own binding.
 */
const scopeSignature = (inherited: object | undefined): string =>
  inherited === undefined ? '' : String(sourceId(inherited))
const slotToken = (request: Request): { readonly id: string } =>
  requestToken(request, `slot:${request.key}:${request.options?.entryKey ?? ''}`)
const factoryToken = (request: FactoryRequest): { readonly id: string } =>
  requestToken(request, `factory:${request.name}`)
const areaBindingToken = (request: AreaRequest): { readonly id: string } =>
  requestToken(request, `area:${runtimeId(request.runtime)}:${sourceId(request.source)}`)
const areaRootToken = (request: AreaRequest): { readonly id: string } =>
  requestToken(request, `root:${runtimeId(request.runtime)}`)
const SelectionRead = UiAtom.family((token: { readonly id: string }) => {
  const request = requestTokens.get(token) as Request
  return request.runtime.selection(request)
}, { name: 'SlotSelection' })
const FactoryRead = UiAtom.family((token: { readonly id: string }) => {
  const request = requestTokens.get(token) as FactoryRequest
  return request.runtime.factorySelection(request)
}, { name: 'FactorySelection' })
const Message = UiSchema.TaggedEnum({
  BindingChanged: { binding: Schema.Unknown },
  Failed: { entry: Schema.Unknown, error: Schema.Unknown },
})
interface Incarnation { readonly adopted: object | undefined; readonly epoch: number }
function identity(binding: StandardSourceBinding | undefined): object | undefined {
  return binding?.key === undefined ? undefined : (binding as ScopedStandardSourceBinding).ctx
}
function adopt(previous: Incarnation, binding: StandardSourceBinding | undefined): Incarnation {
  const next = identity(binding)
  if (previous.adopted === next) return previous
  return { adopted: next, epoch: previous.adopted === undefined && next !== undefined ? previous.epoch : previous.epoch + 1 }
}
/** Effect component that renders one slot key's live elected entry or fallback. */
export const SlotOutlet = Html.component({
  name: '@dsh/ui-renderer/slot-outlet', props: componentProps<Request>(),
  model: componentProps<Incarnation>(), message: Message,
  reads: {
    selection: {
      owner: SelectionRead,
      select: (_model, props) => slotToken(props),
      onChange: selection => Message.BindingChanged({ binding: selection.binding }),
    },
  },
}).make({
  init: () => ({ adopted: undefined, epoch: 0 }),
  update: {
    BindingChanged: ($, message) => $.set(adopt($.model, message.binding as StandardSourceBinding | undefined)),
    Failed: ($, message) => {
      const spec = $.props.runtime.host.specOf($.props.key)
      $.props.runtime.host.reportEntryError($.props.key, message.entry as StoredEntry, message.error, { abdicate: spec?.kind !== 'chain' && spec?.kind !== 'hoc' })
      return $.model
    },
  },
  view: (h, model) => {
    const request = h.props
    const { runtime, options = {} } = request
    const selection = h.reads.selection
    const { spec, binding } = selection
    const tag = spec?.inline === true ? 'span' : 'div'
    const fallback = options.fallback ?? h.text('')
    // Anchor contract: every slot render site exposes a stable
    // `[data-slot="<key>"]` wrapper and `display:contents` keeps that wrapper
    // out of layout, so grid and flex parents see the slot's own children. The
    // anchor rides the outlet, not the dispatch outcome: fallback, empty, and
    // crash states all render inside it.
    if (spec === undefined) return h.el(tag).attr('data-slot', request.key).attr('style', 'display: contents').children(fallback)
    if (spec.kind === 'chain' && options.fallbackOnly === true) return h.el(tag).children(fallback)
    if (spec.scope === 'session' && binding?.key === undefined) return h.el(tag).attr('data-slot', request.key).attr('style', 'display: contents')
    if (spec.scope !== 'root' && binding === undefined) throw new Error(`slot '${request.key}' requires a session scope adapter`)
    let entries = selection.entries
    if (spec.kind === 'keyed') entries = entries.filter(entry => entry.options.key === options.entryKey)
    if (spec.kind === 'single') entries = entries.slice(0, 1)
    if (spec.kind === 'list' && options.only !== undefined) entries = entries.filter(entry => entry.options.id === options.only)
    if (spec.kind === 'hoc') {
      const byId = new Map<string | undefined, StoredEntry>()
      for (const entry of entries) {
        if (entry.options.key === undefined || entry.options.key === options.entryKey) {
          const old = byId.get(entry.options.id)
          if (old === undefined || entry.options.key !== undefined) byId.set(entry.options.id, entry)
        }
      }
      entries = [...byId.values()].sort((a, b) => (a.options.order ?? 0) - (b.options.order ?? 0))
    }
    let matched: unknown
    if (spec.kind === 'chain') {
      entries = entries.filter((entry) => {
        if (matched !== undefined) return false
        try {
          const result = (entry.select as (owner: object) => unknown)(request.owner)
          if (result === null) return false
          matched = { value: result }
          return true
        } catch (error) {
          console.error(`chain selector crashed in '${request.key}' (${entry.registrant ?? 'unknown registrant'}), treating as declined:`, error)
          return false
        }
      })
    }
    const standard = runtime.standard(selection.root, spec.scope === 'root' ? undefined : binding)
    const common = runtime.common(spec, standard, options.hookContext)
    // The election stores its result in a wrapper so `undefined` can mean "no
    // entry claimed the chain"; the child receives the selector's own value.
    const matchedValue = matched === undefined ? undefined : (matched as { readonly value: unknown }).value
    const render = (entry: StoredEntry, children?: View.Content<never>): View.Content<typeof Message.Type> => {
      const scopeKey = (() => {
        if (spec.scope === 'root') return 'root'
        if (spec.scope === 'session-maybe') return String(model.epoch)
        const bindingIdentity = identity(binding)
        return `${binding?.key}:${bindingIdentity === undefined ? '' : runtime.id(bindingIdentity as object)}`
      })()
      const key = `${runtime.id(entry)}:${scopeKey}`
      return EntryOutlet(h, {
        key,
        props: identityEqual({
          request: identityValue(request),
          selection: identityValue(selection),
          entry: identityValue(entry),
          common: identityValue(common),
          ...(matched === undefined ? {} : { matched: identityValue(matchedValue) }),
          ...(children === undefined ? {} : { children: identityValue(children) }),
        }),
        onFailure: failure => Message.Failed({ entry, error: failure }),
        fallback: () => h.el(tag).attr('data-slot-error', request.key),
      }) as View.Content<typeof Message.Type>
    }
    let body: View.Input<typeof Message.Type>
    if (spec.kind === 'hoc') {
      body = options.children ?? h.text('')
      for (const entry of [...entries].reverse()) body = render(entry, body as View.Content<never>)
    } else body = entries.length === 0 ? fallback : entries.map(entry => render(entry))
    if (spec.kind === 'chain' && options.overlay === true) {
      return h.el(tag).attr('data-slot', request.key).attr('style', 'display: contents').children(
        h.el(tag).attr('style', entries.length === 0 ? 'display:contents' : 'display:none').children(fallback),
        entries.length === 0 ? null : body,
      )
    }
    return h.el(tag).attr('data-slot', request.key).attr('style', 'display: contents').children(body)
  },
})
interface EntryRequest {
  readonly request: Request
  readonly selection: Selection
  readonly entry: StoredEntry
  readonly common: Props
  readonly matched?: unknown
  readonly children?: View.Content<never> | undefined
}
const EntryOutlet = Html.component({
  name: '@dsh/ui-renderer/entry', props: componentProps<EntryRequest>(), model: Schema.Null,
  message: UiSchema.TaggedEnum({ Failed: { error: Schema.Unknown } }),
}).make({
  init: () => null,
  update: { Failed: ($, message) => {
    const { request, entry, selection } = $.props
    request.runtime.host.reportEntryError(request.key, entry, message.error, { abdicate: selection.spec?.kind !== 'chain' && selection.spec?.kind !== 'hoc' })
    return $.model
  } },
  view: (h) => {
    const { request, entry, selection, common } = h.props
    // The outlet's projection is a snapshot from its last notification, and a
    // render can still reach this entry after its registrant was disposed. Check
    // the live ledger instead: rendering a dead registration hands the component
    // capabilities whose renderSlot() authorization already expired.
    if (!request.runtime.host.isLive(entry)) return h.text('')
    const props = merge(request.runtime.kit(entry, selection.spec?.scope ?? 'root', selection.root, selection.binding, selection.inherited), common, request.owner as Props)
    if (selection.spec?.kind === 'chain') props.matched = h.props.matched
    if (selection.spec?.kind === 'hoc') props.children = h.props.children
    return (entry.component as Component.Any)(h, { props, onFailure: error => ({ _tag: 'Failed' as const, error }) }) as View.Content<never>
  },
})
const FactoryMessage = UiSchema.TaggedEnum({
  BindingChanged: { binding: Schema.Unknown },
  Failed: { error: Schema.Unknown, registration: Schema.Unknown },
})
/** Effect component that renders one factory slot from its live definition. */
export const FactoryOutlet = Html.component({
  name: '@dsh/ui-renderer/factory', props: componentProps<FactoryRequest>(),
  model: componentProps<Incarnation & { readonly occurrence: object }>(), message: FactoryMessage,
  reads: {
    selection: {
      owner: FactoryRead,
      select: (_model, props) => factoryToken(props),
      onChange: selection => FactoryMessage.BindingChanged({ binding: selection.binding }),
    },
  },
}).make({
  init: () => ({ adopted: undefined, epoch: 0, occurrence: {} }),
  update: {
    BindingChanged: ($, message) => $.set({
      ...adopt($.model, message.binding as StandardSourceBinding | undefined),
      occurrence: $.model.occurrence,
    }),
    Failed: ($, message) => {
      $.props.runtime.host.reportFactoryError($.props.name, message.registration as Authority, message.error)
      return $.model
    },
  },
  subscriptions: ($) => {
    const definition = $.props.runtime.host.factoryOf($.props.name)
    if (definition === undefined) return []
    const runtime = $.props.runtime
    const occurrence = $.model.occurrence
    return [Subscription.make('factory-occurrence', [runtime.id(definition), runtime.id(occurrence)], () =>
      Stream.fromEffect(Effect.acquireRelease(
        Effect.sync(() => runtime.host.retainFactoryOccurrence(definition, occurrence)),
        release => Effect.sync(release),
      ).pipe(Effect.andThen(Effect.never), Effect.scoped)),
    )]
  },
  view: (h, model) => {
    const request = h.props
    const { runtime } = request
    const selection = h.reads.selection
    const { definition, binding } = selection
    if (definition === undefined) return request.fallback ?? h.text('')
    if (definition.scope === 'session' && binding?.key === undefined) return h.text('')
    const kit = runtime.kit(definition, definition.scope, selection.root, binding, selection.inherited, model.occurrence)
    const factorySlot = <Msg>(localH: Html.H<Msg>, name: string, fallback: Component.Any, owner: object): View.Content<Msg> => {
      if (!runtime.host.isFactoryLive(definition)) throw new StaleAuthorizationError('factorySlot from a disposed Factory')
      const local = definition.slots?.[name]
      if (local === undefined) throw new SlotOwnershipError(`Factory '${definition.name}' does not declare local slot '${name}'`)
      if (local.scope === 'session' && binding?.key === undefined) return localH.text('')
      const selected = request.slots?.[name] ?? fallback
      const props = merge(kit, runtime.standard(selection.root, local.scope === 'root' ? undefined : binding), owner as Props)
      return selected(localH, {
        key: `${name}:${runtime.id(selected)}:${local.scope === 'root' ? 'root' : model.epoch}`,
        props,
        onFailure: error => FactoryMessage.Failed({
          error,
          registration: request.slots?.[name] === undefined ? definition : request.caller,
        }) as never,
      }) as View.Content<Msg>
    }
    const definitionScopeKey = (() => {
      if (definition.scope === 'root') return 'root'
      if (definition.scope === 'session-maybe') return String(model.epoch)
      return `${binding?.key}:${runtime.id(identity(binding) as object)}`
    })()
    const key = `${runtime.id(definition)}:${definitionScopeKey}`
    return (definition.component as Component.Any)(h, {
      key, props: merge(kit, request.owner as Props, { factorySlot }),
      onFailure: error => FactoryMessage.Failed({ error, registration: definition }),
      fallback: () => h.div.attr('data-factory-error', request.name),
    }) as View.Content<never>
  },
})
interface AreaRequest {
  readonly runtime: NativeSlots
  readonly authority: Authority
  readonly area: SessionAreaProps<keyof SlotMap & string, object>
  readonly source: ScopeSource
}
const AreaRead = UiAtom.family((token: { readonly id: string }) => {
  const request = requestTokens.get(token) as AreaRequest
  return request.runtime.atoms.of(request.source)
}, { name: 'SessionArea' })
const RootRead = UiAtom.family((token: { readonly id: string }) => {
  const request = requestTokens.get(token) as AreaRequest
  return request.runtime.atoms.of(request.runtime.host.root)
}, { name: 'SessionAreaRoot' })
const SessionAreaOutlet = Html.component({
  name: '@dsh/ui-renderer/session-area', props: componentProps<AreaRequest>(), model: Schema.Null, message: Schema.Never,
  reads: {
    binding: { owner: AreaRead, select: (_model, props) => areaBindingToken(props) },
    root: { owner: RootRead, select: (_model, props) => areaRootToken(props) },
  },
}).make({
  init: () => null,
  update: () => null,
  view: (h) => {
    const { runtime, authority, area, source } = h.props
    const adapter = runtime.host.scope('session')
    if (adapter?.renderArea === undefined) throw new Error('SessionArea requires a session scope adapter')
    const props = merge(area.owner as Props, runtime.standard(h.reads.root, h.reads.binding), runtime.capabilities(authority, source))
    return adapter.renderArea(h, h.reads.binding, {
      children: bodyH => area.children(bodyH, props as Parameters<typeof area.children>[1]),
      ...(area.empty === undefined ? {} : { empty: <Msg>(bodyH: Html.H<Msg>) => area.empty?.(bodyH, area.owner) ?? bodyH.text('') }),
    })
  },
})
