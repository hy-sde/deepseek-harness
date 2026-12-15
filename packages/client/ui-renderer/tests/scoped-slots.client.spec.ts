// @vitest-environment jsdom
/**
 * Native composition core over a behavioral host: fixed and keyed standard
 * sources, inject compartments, session-scoped and session-optional bindings,
 * hoc layers, inline anchors, and entry error supervision.
 */
import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type {
  SlotEntryDef, SlotRendererHost, SlotScopeAdapter, SlotSpec, StandardSourceBinding, StoredEntry, StoreInstanceLike,
} from '@deepseek-ai/dsh-client-ui-slots'
import { BrowserHost, Html } from '@effect/ui/html'
import { Effect, Exit, Schema, Scope } from 'effect'
import { Atom, AtomRegistry } from 'effect/reactivity'
import { UiSchema } from '@effect/ui'
import { NativeSlots, SlotOutlet } from '../src/client/scoped-slots.ts'
import { componentProps } from '../src/client/props.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    'k.single': { kind: 'single'; scope: 'root' }
    'k.inline': { kind: 'single'; scope: 'root'; inline: true }
    'k.session': { kind: 'single'; scope: 'session' }
    'k.maybe': { kind: 'single'; scope: 'session-maybe' }
    'k.hoc': { kind: 'hoc'; scope: 'root' }
    'k.hoc.keyed': { kind: 'hoc'; scope: 'root' }
  }
}

const Empty = Schema.Struct({})
const Never = UiSchema.TaggedEnum({})

/** Bare observable source over a mutable value. */
function observable<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set: (next: T) => {
      value = next
      for (const listener of [...listeners]) listener()
    },
  }
}
type Source<T> = ReturnType<typeof observable<T>>

const absentBinding: StandardSourceBinding = { key: undefined, sources: {}, keyedSources: {}, props: {} }

function bindingOf(
  key: string,
  props: Record<string, unknown> = {},
  sources: Record<string, { getSnapshot: () => unknown; subscribe: (listener: () => void) => () => void }> = {},
): StandardSourceBinding & { ctx: Context } {
  return { key, ctx: new Context(), sources, keyedSources: {}, props }
}

/**
 * Behavioral host: registrations mutate entries and bump their key version
 * synchronously; error reports abdicate the entry. Store resolution caches per
 * (entry x scope key).
 */
function makeHost() {
  const entries = new Map<string, StoredEntry[]>()
  const specs = new Map<string, SlotSpec<SlotEntryDef>>()
  const versions = new Map<string, number>()
  const listeners = new Map<string, Set<() => void>>()
  const live = new Set<StoredEntry>()
  const abdicated = new Set<StoredEntry>()
  const storeCache = new Map<StoredEntry, Map<string, StoreInstanceLike>>()
  const root = observable(absentBinding)
  const scopeRevision = observable(0)
  let adapter: SlotScopeAdapter | undefined

  const bump = (key: string) => {
    versions.set(key, (versions.get(key) ?? 0) + 1)
    for (const listener of [...(listeners.get(key) ?? [])]) listener()
  }
  const host: SlotRendererHost = {
    subscribe: (key, listener) => {
      const set = listeners.get(key) ?? new Set()
      set.add(listener)
      listeners.set(key, set)
      return () => { set.delete(listener) }
    },
    getVersion: key => versions.get(key) ?? 0,
    entriesOf: key => entries.get(key) ?? [],
    entriesOfSlot: key => (entries.get(key) ?? []).filter(entry => !abdicated.has(entry)),
    reportEntryError: (_key, entry, _error, info) => {
      if (!info.abdicate || abdicated.has(entry)) return
      abdicated.add(entry)
      live.delete(entry)
      for (const [key, list] of entries) if (list.includes(entry)) bump(key)
    },
    reportFactoryError: () => {},
    specOf: key => specs.get(key),
    isLive: entry => live.has(entry),
    storeOf: (entry, scopeBinding) => {
      if (entry.store === undefined) return undefined
      let perScope = storeCache.get(entry)
      if (perScope === undefined) { perScope = new Map(); storeCache.set(entry, perScope) }
      const cacheKey = scopeBinding?.key ?? ''
      let instance = perScope.get(cacheKey)
      if (instance === undefined) {
        instance = (entry.store as { create(scopeKey?: string): StoreInstanceLike }).create(scopeBinding?.key)
        perScope.set(cacheKey, instance)
      }
      return instance
    },
    factoryStoreOf: () => undefined,
    retainFactoryOccurrence: () => () => {},
    subscribeFactory: () => () => {},
    getFactoryVersion: () => 0,
    factoryOf: () => undefined,
    isFactoryLive: () => false,
    root,
    scopeRevision,
    scope: () => adapter,
  }
  return {
    host,
    root,
    scopeRevision,
    replaceScope: (next: typeof adapter) => {
      adapter = next
      scopeRevision.set(scopeRevision.getSnapshot() + 1)
    },
    declare: (key: string, spec: SlotSpec<SlotEntryDef>) => { specs.set(key, spec); bump(key) },
    add: (key: string, entry: Omit<StoredEntry, 'options'> & { options?: StoredEntry['options'] }) => {
      const stored: StoredEntry = { options: {}, ...entry }
      entries.set(key, [...(entries.get(key) ?? []), stored])
      live.add(stored)
      bump(key)
      return () => {
        entries.set(key, (entries.get(key) ?? []).filter(item => item !== stored))
        live.delete(stored)
        bump(key)
      }
    },
  }
}

const tick = (): Promise<void> => new Promise(resolve => setTimeout(() => { resolve(undefined) }, 60))

async function mount(
  runtime: NativeSlots,
  key: string,
  options: {
    owner?: object
    renderOptions?: Record<string, unknown>
    inherited?: Source<StandardSourceBinding>
  } = {},
): Promise<{ container: HTMLDivElement; scope: Scope.Closeable }> {
  const container = document.createElement('div')
  document.body.append(container)
  const scope = Scope.makeUnsafe()
  const props: Record<string, unknown> = { runtime, key, owner: options.owner ?? {} }
  if (options.renderOptions !== undefined) props.options = options.renderOptions
  if (options.inherited !== undefined) props.inherited = options.inherited
  Effect.runFork(
    Effect.provideService(
      Effect.gen(function*() {
        const readers = yield* Effect.acquireRelease(
          Effect.sync(() => AtomRegistry.make()),
          registry => Effect.sync(() =>{  registry.dispose() }),
        )
        yield* BrowserHost.mountEffect(SlotOutlet, props as never, container, { head: false, key: 'test-core' })
          .pipe(Effect.provideService(AtomRegistry.AtomRegistry, readers))
        yield* Effect.never
      }),
      Scope.Scope,
      scope,
    ),
  )
  await tick()
  return { container, scope }
}

async function close(scope: Scope.Closeable, container?: HTMLDivElement): Promise<void> {
  await Effect.runPromise(Scope.close(scope, Exit.void))
  container?.remove()
}

const GreetingRead = atomRead('CoreGreeting', (value: { text: string }) => value.text)

describe('standard sources', () => {
  it('delivers fixed sources as atoms that re-render only on their selected value', async () => {
    const host = makeHost()
    const greeting = observable({ text: 'cold' })
    host.root.set({ key: undefined, sources: { greeting }, keyedSources: {}, props: {} })
    host.declare('k.single', { kind: 'single', scope: 'root' })
    let renders = 0
    const Probe = Html.component({
      name: 'CoreGreetingProbe',
      props: componentProps<{ sources: { greeting: Atom.Atom<{ text: string }> } }>(),
      model: Empty,
      message: Never,
      reads: { greeting: { owner: GreetingRead, select: (_model, props) => props.sources.greeting } },
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: (h) => {
        renders += 1
        return h.p.class('greeting').children(h.reads.greeting)
      },
    })
    host.add('k.single', { component: Probe })
    const { container, scope } = await mount(new NativeSlots(host.host), 'k.single')
    try {
      expect(container.querySelector('p.greeting')?.textContent).toBe('cold')
      expect(renders).toBe(1)
      greeting.set({ text: 'hot' })
      await tick()
      expect(container.querySelector('p.greeting')?.textContent).toBe('hot')
      greeting.set({ text: 'hot' })
      await tick()
      expect(renders).toBe(2)
    } finally {
      await close(scope, container)
    }
  })

  it('resolves keyed sources per key and member', async () => {
    const host = makeHost()
    const first = observable('cold')
    const second = observable('idle')
    const members = new Map([['first', observable('member-a')]])
    host.root.set({
      key: undefined,
      sources: {},
      keyedSources: {
        badges: (key: string) => {
          if (key === 'first') return first
          if (key === 'second') return second
          return undefined
        },
        names: (key: string, member?: string) => member === undefined ? undefined : members.get(key),
      },
      props: {},
    })
    host.declare('k.single', { kind: 'single', scope: 'root' })
    const BadgeFirst = atomRead('CoreBadgeFirst', (value: string | undefined) => value)
    const BadgeSecond = atomRead('CoreBadgeSecond', (value: string | undefined) => value)
    const NameRead = atomRead('CoreName', (value: string | undefined) => value)
    const Probe = Html.component({
      name: 'CoreKeyedProbe',
      props: componentProps<{
        keyedSources: {
          badges: (key: string, member?: string) => Atom.Atom<string | undefined>
          names: (key: string, member?: string) => Atom.Atom<string | undefined>
        }
      }>(),
      model: Empty,
      message: Never,
      reads: {
        first: { owner: BadgeFirst, select: (_model, props) => props.keyedSources.badges('first') },
        second: { owner: BadgeSecond, select: (_model, props) => props.keyedSources.badges('second') },
        name: { owner: NameRead, select: (_model, props) => props.keyedSources.names('first', 'tail') },
      },
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: h => h.p.class('badges').children(`${String(h.reads.first)}|${String(h.reads.second)}|${String(h.reads.name)}`),
    })
    host.add('k.single', { component: Probe })
    const { container, scope } = await mount(new NativeSlots(host.host), 'k.single')
    try {
      expect(container.querySelector('p.badges')?.textContent).toBe('cold|idle|member-a')
      second.set('ignored')
      await tick()
      expect(container.querySelector('p.badges')?.textContent).toBe('cold|ignored|member-a')
      first.set('hot')
      await tick()
      expect(container.querySelector('p.badges')?.textContent).toBe('hot|ignored|member-a')
    } finally {
      await close(scope, container)
    }
  })
})

describe('inject compartments', () => {
  it('binds injected sources to atoms without exposing the raw source', async () => {
    const host = makeHost()
    const badge = observable('cold')
    host.declare('k.single', { kind: 'single', scope: 'root' })
    const BadgeRead = atomRead('CoreInjectedBadge', (value: string) => value)
    let injected: Record<string, unknown> | undefined
    const Probe = Html.component({
      name: 'CoreInjectProbe',
      props: componentProps<{ plain?: string; sources: { badge: Atom.Atom<string> } }>(),
      model: Empty,
      message: Never,
      reads: { badge: { owner: BadgeRead, select: (_model, props) => props.sources.badge } },
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: (h) => {
        injected = h.props
        return h.p.class('injected').children(`${String(h.props.plain)}:${h.reads.badge}`)
      },
    })
    host.add('k.single', {
      component: Probe,
      inject: () => ({ plain: 'kept', sources: { badge } }),
    })
    const { container, scope } = await mount(new NativeSlots(host.host), 'k.single')
    try {
      expect(container.querySelector('p.injected')?.textContent).toBe('kept:cold')
      expect(injected?.['sources']).toBeDefined()
      expect((injected?.['sources'] as Record<string, unknown>)['badge']).not.toBe(badge)
      badge.set('hot')
      await tick()
      expect(container.querySelector('p.injected')?.textContent).toBe('kept:hot')
    } finally {
      await close(scope, container)
    }
  })
})

describe('session bindings', () => {
  it('delivers the sessionId prop and live session source under a session binding', async () => {
    const host = makeHost()
    const session = observable({ sid: 's1' })
    const binding = { ...bindingOf('s1', { sessionId: 's1' }, { session }), key: 's1' }
    const bindingSource = observable<StandardSourceBinding>(binding)
    host.declare('k.session', { kind: 'single', scope: 'session' })
    const SessionRead = atomRead('CoreSession', (value: { sid: string }) => value.sid)
    const Probe = Html.component({
      name: 'CoreSessionProbe',
      props: componentProps<{ sessionId?: string; sources: { session: Atom.Atom<{ sid: string }> } }>(),
      model: Empty,
      message: Never,
      reads: { session: { owner: SessionRead, select: (_model, props) => props.sources.session } },
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: h => h.p.class('session').children(`${String(h.props.sessionId)}:${h.reads.session}`),
    })
    host.add('k.session', { component: Probe })
    const { container, scope } = await mount(new NativeSlots(host.host), 'k.session', { inherited: bindingSource })
    try {
      expect(container.querySelector('p.session')?.textContent).toBe('s1:s1')
      session.set({ sid: 's1-updated' })
      await tick()
      expect(container.querySelector('p.session')?.textContent).toBe('s1:s1-updated')
    } finally {
      await close(scope, container)
    }
  })

  it('renders an empty anchor for a strict session slot with no current binding', async () => {
    const host = makeHost()
    host.declare('k.session', { kind: 'single', scope: 'session' })
    const { container, scope } = await mount(new NativeSlots(host.host), 'k.session', {
      inherited: observable(absentBinding),
    })
    try {
      expect(container.querySelector('[data-slot="k.session"]')?.textContent).toBe('')
    } finally {
      await close(scope, container)
    }
  })

  it('adopts the first session without remounting, then remounts on a switch and on loss', async () => {
    const host = makeHost()
    const s1 = bindingOf('s1', { sessionId: 's1' })
    const s2 = bindingOf('s2', { sessionId: 's2' })
    const bindingSource = observable<StandardSourceBinding>(absentBinding)
    host.declare('k.maybe', { kind: 'single', scope: 'session-maybe' })
    const mounts: string[] = []
    let incarnation = 0
    const Probe = Html.component({
      name: 'CoreMaybeProbe',
      props: componentProps<{ sessionId?: string }>(),
      model: Empty,
      message: Never,
    }).make({
      init: () => { incarnation += 1; return {} },
      update: $ => $.model,
      view: (h) => {
        const current = incarnation
        if (mounts.at(-1) !== String(current)) mounts.push(String(current))
        return h.p.class('maybe').children(`${String(h.props.sessionId ?? 'blank')}#${current}`)
      },
    })
    host.add('k.maybe', { component: Probe })
    const { container, scope } = await mount(new NativeSlots(host.host), 'k.maybe', { inherited: bindingSource })
    try {
      expect(container.querySelector('p.maybe')?.textContent).toBe('blank#1')
      bindingSource.set(s1)
      await tick()
      expect(container.querySelector('p.maybe')?.textContent).toBe('s1#1')
      bindingSource.set(s2)
      await tick()
      expect(container.querySelector('p.maybe')?.textContent).toBe('s2#2')
      bindingSource.set(absentBinding)
      await tick()
      expect(container.querySelector('p.maybe')?.textContent).toBe('blank#3')
      bindingSource.set(s2)
      await tick()
      expect(container.querySelector('p.maybe')?.textContent).toBe('s2#3')
      bindingSource.set(s2)
      await tick()
      expect(container.querySelector('p.maybe')?.textContent).toBe('s2#3')
    } finally {
      await close(scope, container)
    }
  })
})

describe('hoc layers', () => {
  const Layer = (name: string) => Html.component({
    name: `Hoc${name}`,
    props: componentProps<{ children?: unknown }>(),
    model: Empty,
    message: Never,
  }).make({
    init: () => ({}),
    update: $ => $.model,
    view: h => h.section.class('layer').attr('data-layer', name).children(
      h.props.children as never,
    ),
  })

  it('nests layers lowest order outermost and renders the owner content', async () => {
    const host = makeHost()
    host.declare('k.hoc', { kind: 'hoc', scope: 'root' })
    host.root.set({ key: undefined, sources: {}, keyedSources: {}, props: {} })
    host.add('k.hoc', { component: Layer('outer'), options: { id: 'a', order: 0 } })
    host.add('k.hoc', { component: Layer('inner'), options: { id: 'b', order: 1 } })
    const Doctrine = Html.component({
      name: 'HocContentProbe',
      props: componentProps<object>(),
      model: Empty,
      message: Never,
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: h => h.b.class('content').children('content'),
    })
    const Root = Html.component({
      name: 'HocRootProbe',
      props: componentProps<{ renderSlot: (h: unknown, key: string, owner: object, options?: object) => unknown }>(),
      model: Empty,
      message: Never,
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: h => h.div.children(
        h.props.renderSlot(h, 'k.hoc', {}, { children: Doctrine(h, { key: 'content', props: {} }) }) as never,
      ),
    })
    host.declare('root', { kind: 'single', scope: 'root' })
    host.add('root', { component: Root, children: { 'k.hoc': { kind: 'hoc', scope: 'root' } } })
    const { container, scope } = await mount(new NativeSlots(host.host), 'root')
    try {
      const outer = container.querySelector('[data-layer="outer"]')
      const inner = container.querySelector('[data-layer="inner"]')
      expect(outer).not.toBeNull()
      expect(inner).not.toBeNull()
      expect(container.querySelectorAll('[data-slot-children]')).toHaveLength(0)
      expect(container.querySelector('[data-slot="k.hoc"]')?.firstElementChild).toBe(outer)
      expect(outer!.contains(inner)).toBe(true)
      expect(outer!.firstElementChild).toBe(inner)
      expect(inner!.firstElementChild).toBe(container.querySelector('b.content'))
      expect(container.querySelector('b.content')?.textContent).toBe('content')
    } finally {
      await close(scope, container)
    }
  })

  it('applies wildcard layers to every key and exact-key layers only to their key', async () => {
    const host = makeHost()
    host.declare('k.hoc.keyed', { kind: 'hoc', scope: 'root' })
    host.add('k.hoc.keyed', { component: Layer('wild'), options: { id: 'w' } })
    host.add('k.hoc.keyed', { component: Layer('exact'), options: { id: 'e', key: 'goal' } })
    const Root = Html.component({
      name: 'HocKeyedRootProbe',
      props: componentProps<{ renderSlot: (h: unknown, key: string, owner: object, options?: object) => unknown }>(),
      model: Empty,
      message: Never,
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: h => h.div.children(
        h.props.renderSlot(h, 'k.hoc.keyed', {}, { entryKey: 'goal', children: h.text('x') }) as never,
      ),
    })
    host.declare('root', { kind: 'single', scope: 'root' })
    host.add('root', { component: Root, children: { 'k.hoc.keyed': { kind: 'hoc', scope: 'root' } } })
    const { container, scope } = await mount(new NativeSlots(host.host), 'root')
    try {
      expect(container.querySelector('[data-layer="wild"]')).not.toBeNull()
      expect(container.querySelector('[data-layer="exact"]')).not.toBeNull()
    } finally {
      await close(scope, container)
    }
  })
})

describe('session area', () => {
  it('renders the owner content for a present session and the empty branch otherwise', async () => {
    const host = makeHost()
    const session = observable({ sid: 's1' })
    const binding = bindingOf('s1', { sessionId: 's1' }, { session })
    const current = observable<StandardSourceBinding>(binding)
    const adapter: SlotScopeAdapter = {
      current,
      bindingSource: () => current,
      renderArea: (h, areaBinding, body) => areaBinding.key === undefined
        ? body.empty?.(h) ?? h.text('')
        : body.children(h),
    }
    host.replaceScope(adapter)
    const Root = Html.component({
      name: 'AreaRootProbe',
      props: componentProps<{
        SessionArea: (h: Html.H<never>, area: object) => unknown
      }>(),
      model: Empty,
      message: Never,
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: h => h.div.children(
        h.props.SessionArea(h as Html.H<never>, {
          owner: {},
          children: (bodyH: Html.H<never>, props: { sessionId?: string }) =>
            bodyH.div.class('area-content').children(String(props.sessionId)),
          empty: (bodyH: Html.H<never>) => bodyH.i.class('area-empty').children('none'),
        }) as never,
      ),
    })
    host.declare('root', { kind: 'single', scope: 'root' })
    host.add('root', { component: Root })
    const { container, scope } = await mount(new NativeSlots(host.host), 'root')
    try {
      expect(container.querySelector('div.area-content')?.textContent).toBe('s1')
      current.set(absentBinding)
      await tick()
      expect(container.querySelector('i.area-empty')?.textContent).toBe('none')
    } finally {
      await close(scope, container)
    }
  })

  it('renders one area per retained Session, each bound to its own scope', async () => {
    const host = makeHost()
    const bindings = new Map([
      ['s1', observable<StandardSourceBinding>(bindingOf('s1', { sessionId: 's1' }))],
      ['s2', observable<StandardSourceBinding>(bindingOf('s2', { sessionId: 's2' }))],
    ])
    const adapter: SlotScopeAdapter = {
      current: bindings.get('s1')!,
      bindingSource: (target: unknown) => bindings.get((target as { sessionId: string }).sessionId)!,
      renderArea: (h, areaBinding, body) => areaBinding.key === undefined
        ? body.empty?.(h) ?? h.text('')
        : body.children(h),
    }
    host.replaceScope(adapter)
    const Child = Html.component({
      name: 'AreaChildProbe',
      props: componentProps<{ sessionId?: string }>(),
      model: Empty,
      message: Never,
    }).make({
      init: () => ({}),
      update: () => ({}),
      view: h => h.span.class('area-session').children(String(h.props.sessionId)),
    })
    host.declare('k.area.child', { kind: 'single', scope: 'session' })
    host.add('k.area.child', { component: Child })
    const Root = Html.component({
      name: 'TwoAreasProbe',
      props: componentProps<{
        SessionArea: (h: Html.H<never>, area: object) => unknown
        renderSlot: (h: Html.H<never>, key: string, owner: object) => unknown
      }>(),
      model: Empty,
      message: Never,
    }).make({
      init: () => ({}),
      update: () => ({}),
      view: h => h.div.children(...['s1', 's2'].map(sessionId =>
        h.props.SessionArea(h as Html.H<never>, {
          session: { sessionId },
          owner: {},
          children: (bodyH: Html.H<never>, props: { readonly renderSlot: typeof h.props.renderSlot }) =>
            bodyH.div.class('area').children(props.renderSlot(bodyH, 'k.area.child', {}) as never),
        }) as never,
      )),
    })
    host.declare('root', { kind: 'single', scope: 'root' })
    host.add('root', { component: Root, children: { 'k.area.child': { kind: 'single', scope: 'session' } } })
    const { container, scope } = await mount(new NativeSlots(host.host), 'root')
    try {
      const sessions = [...container.querySelectorAll('span.area-session')].map(element => element.textContent)
      expect(sessions).toEqual(['s1', 's2'])
    } finally {
      await close(scope, container)
    }
  })

  it('fails loud when the session adapter omits its area renderer', async () => {
    const host = makeHost()
    host.replaceScope({ current: observable(absentBinding), bindingSource: () => observable(absentBinding) })
    const Root = Html.component({
      name: 'AreaMissingProbe',
      props: componentProps<{ SessionArea: (h: unknown, area: object) => unknown }>(),
      model: Empty,
      message: Never,
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: h => h.div.children(
        h.props.SessionArea(h, { owner: {}, children: (bodyH: Html.H<never>) => bodyH.div.children() }) as never,
      ),
    })
    host.declare('root', { kind: 'single', scope: 'root' })
    host.add('root', { component: Root })
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { container, scope } = await mount(new NativeSlots(host.host), 'root')
    consoleError.mockRestore()
    try {
      expect(container.querySelector('div.area-empty, .area-content')).toBeNull()
    } finally {
      await close(scope, container)
    }
  })
})

describe('inline anchors', () => {
  it('uses span anchors for inline slots and div anchors otherwise', async () => {
    const host = makeHost()
    host.declare('k.inline', { kind: 'single', scope: 'root', inline: true })
    host.declare('k.single', { kind: 'single', scope: 'root' })
    const Empty = Html.component({
      name: 'InlineEmptyProbe',
      props: componentProps<object>(),
      model: Schema.Struct({}),
      message: Never,
    }).make({ init: () => ({}), update: $ => $.model, view: h => h.el('div') })
    host.add('k.inline', { component: Empty })
    host.add('k.single', { component: Empty })
    const runtime = new NativeSlots(host.host)
    const inline = await mount(runtime, 'k.inline')
    const block = await mount(runtime, 'k.single')
    try {
      const inlineAnchor = inline.container.querySelector('[data-slot="k.inline"]') as HTMLElement
      const blockAnchor = block.container.querySelector('[data-slot="k.single"]') as HTMLElement
      expect(inlineAnchor.tagName).toBe('SPAN')
      expect(blockAnchor.tagName).toBe('DIV')
      expect(inlineAnchor.style.display).toBe('contents')
      expect(blockAnchor.style.display).toBe('contents')
    } finally {
      await close(inline.scope, inline.container)
      await close(block.scope, block.container)
    }
  })
})
