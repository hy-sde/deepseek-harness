/** Native live composition. The registry owns authority; each mounted reader owns its atoms and effects. */
import { Component, Subscription, UiAtom, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { Atom } from 'effect/reactivity'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives/props'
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
  readonly options?: Options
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
const emptyBinding: StandardSourceBinding = { key: undefined, sources: {}, keyedSources: {}, props: {} }

/** Renderer-instance adaptation and authority caches. No business snapshot is mirrored. */
export class NativeSlots {
  readonly atoms = new SnapshotAtoms()
  private readonly identities = new WeakMap<object, string>()
  private nextIdentity = 0
  private readonly fixed = new WeakMap<object, Props>()
  private readonly keyed = new WeakMap<KeyedStandardSource, (key: string, member?: string) => Atom.Atom<unknown>>()
  private readonly injections = new WeakMap<Authority, WeakMap<object, Props>>()
  private readonly rootInjections = new WeakMap<Authority, Props>()
  private readonly selections = Atom.family((request: Request) => Atom.readable(get => {
    const host = this.host
    get(this.atoms.of(host.scopeRevision))
    get(this.atoms.of(this.version(request.key)))
    const root = get(this.atoms.of(host.root))
    const spec = host.specOf(request.key)
    const inherited = request.inherited ?? host.scope('session')?.current
    const binding = spec?.scope === 'root' || inherited === undefined ? undefined : get(this.atoms.of(inherited))
    const revision = host.locale === undefined ? 0 : get(this.atoms.of(host.locale)).revision
    return { spec, entries: host.entriesOfSlot(request.key), root, binding, inherited, revision } satisfies Selection
  }))
  private readonly factorySelections = Atom.family((request: FactoryRequest) => Atom.readable(get => {
    const host = this.host
    get(this.atoms.of(host.scopeRevision))
    get(this.atoms.of(this.factoryVersion(request.name)))
    const root = get(this.atoms.of(host.root))
    const definition = host.factoryOf(request.name)
    const inherited = request.inherited ?? host.scope('session')?.current
    const binding = definition?.scope === 'root' || inherited === undefined ? undefined : get(this.atoms.of(inherited))
    const revision = host.locale === undefined ? 0 : get(this.atoms.of(host.locale)).revision
    return { definition, root, binding, inherited, revision } satisfies FactorySelection
  }))
  private readonly versions = new Map<string, HostObservable<number>>()
  private readonly factoryVersions = new Map<string, HostObservable<number>>()
  constructor(readonly host: SlotRendererHost) {}
  id(value: object): string {
    let id = this.identities.get(value)
    if (id === undefined) { id = String(this.nextIdentity++); this.identities.set(value, id) }
    return id
  }
  selection(request: Request): Atom.Atom<Selection> { return this.selections(request) }
  factorySelection(request: FactoryRequest): Atom.Atom<FactorySelection> { return this.factorySelections(request) }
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
    bound = { ...binding.props, sources, keyedSources }
    this.fixed.set(binding, bound)
    return bound
  }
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
  capabilities(authority: Authority, inherited: ScopeSource | undefined): Props {
    const runtime = this
    return {
      renderSlot: <Msg>(h: Html.H<Msg>, key: string, owner: object, options?: Options) => {
        runtime.authorize(authority, key, false)
        return SlotOutlet(h, { key: `slot:${key}:${options?.entryKey ?? options?.only ?? ''}`, props: { runtime, key, owner, options, inherited } })
      },
      renderSlotChain: <Msg>(h: Html.H<Msg>, key: string, owner: object, options?: Options) => {
        runtime.authorize(authority, key, true)
        return SlotOutlet(h, { key: `chain:${key}`, props: { runtime, key, owner, options, inherited } })
      },
      renderFactorySlot: <Msg>(h: Html.H<Msg>, name: string, owner: object, options?: { key?: string; slots?: Record<string, Component.Any>; fallback?: View.Content<never> }) => {
        if (!runtime.live(authority)) throw new StaleAuthorizationError(`renderFactorySlot('${name}') from a disposed registration`)
        return FactoryOutlet(h, { key: options?.key ?? `factory:${name}`, props: { runtime, name, owner, caller: authority, inherited, slots: options?.slots, fallback: options?.fallback } })
      },
      SessionArea: <Msg>(h: Html.H<Msg>, area: SessionAreaProps<keyof SlotMap & string, object>) => {
        if (!runtime.live(authority)) throw new StaleAuthorizationError('SessionArea from a disposed registration')
        const adapter = runtime.host.scope('session')
        if (adapter?.renderArea === undefined) throw new Error('SessionArea requires a session scope adapter')
        const source = Object.hasOwn(area, 'session') ? adapter.bindingSource(area.session) : inherited ?? adapter.current
        return SessionAreaOutlet(h, { props: { runtime, authority, area, source } })
      },
    }
  }
  kit(authority: Authority, scope: SlotScope, root: StandardSourceBinding, binding: StandardSourceBinding | undefined, inherited: ScopeSource | undefined, occurrence?: object): Props {
    if (scope !== 'root' && binding === undefined) throw new Error(`${scope} slot requires a scope adapter`)
    const scoped = binding?.key === undefined ? undefined : binding as ScopedStandardSourceBinding
    const store = scope !== 'root' && scoped === undefined ? undefined : 'name' in authority
      ? this.host.factoryStoreOf(authority, scoped, occurrence as object)
      : this.host.storeOf(authority, scoped)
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
  common(spec: SlotSpec<SlotEntryDef>, standard: Props, context: unknown): Props {
    const face = spec.inject as Props | undefined
    if (face === undefined) return {}
    const { sources = {}, keyedSources = {}, ...plain } = face
    const resolved: Record<string, HostObservable<unknown>> = {}
    for (const [name, definition] of Object.entries(sources as Record<string, HostObservable<unknown> | ((standard: Props, context: unknown) => HostObservable<unknown>)>)) {
      resolved[name] = typeof definition === 'function' ? definition(standard, context) : definition
    }
    return merge(plain, this.bind({ key: undefined, sources: resolved, keyedSources: keyedSources as StandardSourceBinding['keyedSources'], props: {} }))
  }
}
function merge(...parts: Props[]): Props {
  const result = Object.assign({}, ...parts) as Props
  result.sources = Object.assign({}, ...parts.map(part => part.sources))
  result.keyedSources = Object.assign({}, ...parts.map(part => part.keyedSources))
  return result
}
const SelectionRead = UiAtom.family(Atom.family((request: Request) => request.runtime.selection(request)), { name: 'SlotSelection' })
const FactoryRead = UiAtom.family(Atom.family((request: FactoryRequest) => request.runtime.factorySelection(request)), { name: 'FactorySelection' })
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
export const SlotOutlet = Html.component({
  name: '@dsh/ui-renderer/slot-outlet', props: componentProps<Request>(),
  model: componentProps<Incarnation>(), message: Message,
  reads: { selection: { owner: SelectionRead, select: (_model, props) => props, onChange: selection => Message.BindingChanged({ binding: selection.binding }) } },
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
    const fallback = options.fallback ?? null
    if (spec === undefined) return h.el(tag).attr('data-slot', request.key).children(fallback)
    if (spec.kind === 'chain' && options.fallbackOnly === true) return h.el(tag).children(fallback)
    if (spec.scope === 'session' && binding?.key === undefined) return h.el(tag).attr('data-slot', request.key)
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
      entries = entries.filter(entry => {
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
    const render = (entry: StoredEntry, children?: View.Content<never>): View.Content<typeof Message.Type> => {
      const key = `${runtime.id(entry)}:${spec.scope === 'root' ? 'root' : spec.scope === 'session-maybe' ? model.epoch : binding?.key + ':' + (identity(binding) === undefined ? '' : runtime.id(identity(binding) as object))}`
      return EntryOutlet(h, {
        key, props: { request, selection, entry, common, ...(matched === undefined ? {} : { matched: (matched as { value: unknown }).value }), children },
        onFailure: failure => Message.Failed({ entry, error: failure }),
        fallback: () => h.el(tag).attr('data-slot-error', request.key),
      }) as View.Content<typeof Message.Type>
    }
    let body: View.Content<typeof Message.Type>
    if (spec.kind === 'hoc') {
      body = options.children ?? null
      for (const entry of [...entries].reverse()) body = render(entry, body as View.Content<never>)
    } else body = entries.length === 0 ? fallback : entries.map(entry => render(entry))
    if (spec.kind === 'chain' && options.overlay === true) {
      return h.el(tag).attr('data-slot', request.key).children(
        h.el(tag).attr('style', entries.length === 0 ? 'display:contents' : 'display:none').children(fallback),
        entries.length === 0 ? null : body,
      )
    }
    return h.el(tag).attr('data-slot', request.key).children(body)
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
  view: h => {
    const { request, entry, selection, common } = h.props
    const props = merge(request.runtime.kit(entry, selection.spec?.scope ?? 'root', selection.root, selection.binding, selection.inherited), common, request.owner as Props)
    if (selection.spec?.kind === 'chain') props.matched = h.props.matched
    if (selection.spec?.kind === 'hoc') props.children = h.props.children
    return (entry.component as Component.Any)(h, { props, onFailure: error => ({ _tag: 'Failed' as const, error }) }) as View.Content<never>
  },
})
const FactoryMessage = UiSchema.TaggedEnum({ BindingChanged: { binding: Schema.Unknown }, Failed: { error: Schema.Unknown, registration: Schema.Unknown } })
export const FactoryOutlet = Html.component({
  name: '@dsh/ui-renderer/factory', props: componentProps<FactoryRequest>(),
  model: componentProps<Incarnation & { readonly occurrence: object }>(), message: FactoryMessage,
  reads: { selection: { owner: FactoryRead, select: (_model, props) => props, onChange: selection => FactoryMessage.BindingChanged({ binding: selection.binding }) } },
}).make({
  init: () => ({ adopted: undefined, epoch: 0, occurrence: {} }),
  update: {
    BindingChanged: ($, message) => $.set({ ...adopt($.model, message.binding as StandardSourceBinding | undefined), occurrence: $.model.occurrence }),
    Failed: ($, message) => { $.props.runtime.host.reportFactoryError($.props.name, message.registration as Authority, message.error); return $.model },
  },
  subscriptions: $ => {
    const definition = $.reads.selection.definition
    if (definition === undefined) return []
    return [Subscription.make('factory-occurrence', { definition, occurrence: $.model.occurrence }, ({ definition, occurrence }) =>
      Stream.fromEffect(Effect.acquireRelease(
        Effect.sync(() => $.props.runtime.host.retainFactoryOccurrence(definition, occurrence)),
        release => Effect.sync(release),
      ).pipe(Effect.andThen(Effect.never), Effect.scoped)),
    )]
  },
  view: (h, model) => {
    const request = h.props
    const { runtime } = request
    const selection = h.reads.selection
    const { definition, binding } = selection
    if (definition === undefined) return request.fallback ?? null
    if (definition.scope === 'session' && binding?.key === undefined) return null
    const kit = runtime.kit(definition, definition.scope, selection.root, binding, selection.inherited, model.occurrence)
    const factorySlot = <Msg>(localH: Html.H<Msg>, name: string, fallback: Component.Any, owner: object): View.Content<Msg> => {
      if (!runtime.host.isFactoryLive(definition)) throw new StaleAuthorizationError('factorySlot from a disposed Factory')
      const local = definition.slots?.[name]
      if (local === undefined) throw new SlotOwnershipError(`Factory '${definition.name}' does not declare local slot '${name}'`)
      if (local.scope === 'session' && binding?.key === undefined) return null
      const selected = request.slots?.[name] ?? fallback
      const props = merge(kit, runtime.standard(selection.root, local.scope === 'root' ? undefined : binding), owner as Props)
      return selected(localH, {
        key: `${name}:${runtime.id(selected)}:${local.scope === 'root' ? 'root' : model.epoch}`,
        props,
        onFailure: error => FactoryMessage.Failed({ error, registration: request.slots?.[name] === undefined ? definition : request.caller }) as never,
      }) as View.Content<Msg>
    }
    const key = `${runtime.id(definition)}:${definition.scope === 'root' ? 'root' : definition.scope === 'session-maybe' ? model.epoch : binding?.key + ':' + runtime.id(identity(binding) as object)}`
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
const AreaRead = UiAtom.family(Atom.family((request: AreaRequest) => request.runtime.atoms.of(request.source)), { name: 'SessionArea' })
const RootRead = UiAtom.family(Atom.family((request: AreaRequest) => request.runtime.atoms.of(request.runtime.host.root)), { name: 'SessionAreaRoot' })
const SessionAreaOutlet = Html.component({
  name: '@dsh/ui-renderer/session-area', props: componentProps<AreaRequest>(), model: Schema.Null, message: Schema.Never,
  reads: { binding: { owner: AreaRead, select: (_model, props) => props }, root: { owner: RootRead, select: (_model, props) => props } },
}).make({
  init: () => null,
  view: h => {
    const { runtime, authority, area, source } = h.props
    const adapter = runtime.host.scope('session')
    if (adapter?.renderArea === undefined) throw new Error('SessionArea requires a session scope adapter')
    const props = merge(area.owner as Props, runtime.standard(h.reads.root, h.reads.binding), runtime.capabilities(authority, source))
    return adapter.renderArea(h, h.reads.binding, {
      children: bodyH => area.children(bodyH, props as Parameters<typeof area.children>[1]),
      ...(area.empty === undefined ? {} : { empty: <Msg>(bodyH: Html.H<Msg>) => area.empty?.(bodyH, area.owner) ?? null }),
    })
  },
})
