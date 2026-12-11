// Terminal-design compile-time samples: the five-share
// composed register constraint — children spec x SlotMap alignment, store share
// matching, inject face completeness — plus the full positive chain. Bodies that
// carry an expect-error site never run.
import { describe, expect, it } from 'vitest'
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { Atom } from 'effect/reactivity'
import type {
  BoundActions, DefineStore, FactoryComponentPropsOf, FactoryLocalComponentPropsOf,
  PropsRenderFactories, PropsRenderSlots, PropsRuntime, PropsStore, SessionIdOf, SlotMap, SlotSourceFactory,
} from '@deepseek-ai/dsh-client-ui-slots'
import { SlotCore } from '@deepseek-ai/dsh-client-ui-slots'
import { StandIn, stubComponent } from './native.ts'

// Only package-unique SlotMap keys are merged here. The standard-kit
// interfaces (SessionStandardProps/GlobalStandardProps) are NOT re-merged:
// the owning UI adapters provide the real members, and in the client aggregate
// program a toy merge would collide with them — samples below stay
// shape-agnostic about kit member payloads for the same reason.
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    'chain.frame': { kind: 'single'; scope: 'root' }
    'chain.side': { kind: 'single'; scope: 'root'; owner: { collapsed: boolean; width: number } }
    'chain.conv': { kind: 'single'; scope: 'session' }
    'chain.context': {
      kind: 'single'
      scope: 'session'
      hookContext: string
      inject: ContextInjected
    }
    'chain.tools': { kind: 'keyed'; scope: 'session' }
    'chain.takeover': { kind: 'chain'; scope: 'session'; owner: { items: readonly Item[] } }
    'chain.layer': { kind: 'hoc'; scope: 'root'; owner: { tone: string } }
  }

  interface LocaleNamespaceMap {
    'chain.factory': 'title'
  }

  interface SlotFactoryMap {
    'chain.factory': {
      scope: 'session'
      props: { tone: 'quiet' | 'loud' }
      children: { 'chain.side': { kind: 'single'; scope: 'root' } }
      store: ChatHandle
      inject: { send: (text: string) => void }
      locale: 'chain.factory'
      slots: { views: { scope: 'session'; props: { active: boolean } } }
    }
    'chain.factory.overlap': {
      scope: 'root'
      props: { renderFactorySlot: string }
    }
    'chain.factory.local-overlap': {
      scope: 'root'
      inject: { sessionId: string }
      slots: { views: { scope: 'session' } }
    }
    'chain.factory.bad-child': {
      scope: 'root'
      children: { 'chain.conv': { kind: 'single'; scope: 'root' } }
    }
    'chain.factory.factory-store': {
      scope: 'root'
      store: typeof createPanelStore
    }
  }
}

/** Chain-currency fixture: the owner share carries a union the selectors narrow. */
interface Item { kind: 'q' | 'a'; id: string }

declare const defineStore: DefineStore

/** Factory form (exclusive seat): module-level export, never a handle. */
function createPanelStore() {
  return defineStore({
    init: () => ({ sidebar: 280, details: 0 }),
    persist: 'test.panels',
    actions: {
      setSidebar: (d, px: number) => { d.sidebar = px },
      setDetails: (d, px: number) => { d.details = px },
    },
  })
}

const _chatStore = () => defineStore({
  init: () => ({ selection: null as { id: string } | null, draft: '' }),
  actions: {
    select: (d, t: { id: string }) => { d.selection = t },
    setDraft: (d, text: string) => { d.draft = text },
    clearDraft: (d) => { d.draft = '' },
  },
})
type ChatHandle = ReturnType<typeof _chatStore>
type ChatState = { selection: { id: string } | null; draft: string }

/**
 * The shares every registration site composes beyond the slot's own: the
 * child-dispatch share for the keys its entry declares, and the Factory seat.
 */
type FrameworkProps<Renders extends keyof SlotMap & string = never> =
  PropsRenderSlots<Renders> & PropsRenderFactories

type FrameProps =
  & PropsRuntime<'chain.frame'>
  & FrameworkProps<'chain.side' | 'chain.conv'>
  & PropsStore<ReturnType<typeof createPanelStore>>
  & { openSettings: () => void }

type ConvProps =
  & PropsRuntime<'chain.conv'>
  & FrameworkProps
  & PropsStore<ChatHandle>
  & { send: (t: string) => void }

/** Slot-level inject face: the contextual source the slot's occurrences share. */
interface ContextInjected {
  sources: {
    turnData: SlotSourceFactory<'chain.context', string | undefined>
  }
}

const CONTEXT_INJECT: ContextInjected = {
  sources: {
    // The renderer binds this factory per renderSlot occurrence and hands the
    // component the resulting atom, so the hookContext stays opaque to it.
    turnData: (_standard, hookContext) => ({
      getSnapshot: () => hookContext === '' ? undefined : `${hookContext}:tail`,
      subscribe: () => () => {},
    }),
  },
}

type ContextProps = PropsRuntime<'chain.context'> & FrameworkProps

// Component fixtures: native components that declare the composed shares their
// registration site passes, and render nothing (the register sites are the test).
const Frame = stubComponent<FrameProps>('chain/frame')
const Conv = stubComponent<ConvProps>('chain/conv')
const Details = stubComponent<PropsRuntime<'chain.conv'> & FrameworkProps & PropsStore<ChatHandle>>('chain/details')
const Tool = stubComponent<PropsRuntime<'chain.tools'> & FrameworkProps>('chain/tool')
const Blind = stubComponent<PropsRuntime<'chain.frame'> & FrameworkProps>('chain/blind')
const WrongStore = stubComponent<PropsRuntime<'chain.conv'> & FrameworkProps & PropsStore<ReturnType<typeof createPanelStore>>>('chain/wrong-store')
const Needs = stubComponent<PropsRuntime<'chain.conv'> & FrameworkProps & { send: (t: string) => void }>('chain/needs')
const ContextOwner = stubComponent<PropsRuntime<'chain.frame'> & FrameworkProps<'chain.context'>>('chain/context-owner')
const ContextReader = stubComponent<ContextProps>('chain/context-reader')
const Takeover = stubComponent<PropsRuntime<'chain.takeover'> & FrameworkProps & { matched: Item }>('chain/takeover')
const Layer = stubComponent<PropsRuntime<'chain.layer'> & FrameworkProps & { children: View.Content<never> }>('chain/layer')
const BadChildrenLayer = stubComponent<PropsRuntime<'chain.layer'> & FrameworkProps & { children: number }>('chain/layer-bad-children')
const FactoryBody = stubComponent<FactoryComponentPropsOf<'chain.factory'>>('chain/factory')
const FactoryViews = stubComponent<FactoryLocalComponentPropsOf<'chain.factory', 'views'>>('chain/factory-views')
const OverlappingFactory = stubComponent<FactoryComponentPropsOf<'chain.factory.overlap'>>('chain/factory-overlap')
const LocalOverlappingFactory = stubComponent<FactoryComponentPropsOf<'chain.factory.local-overlap'>>('chain/factory-local-overlap')
const BadChildFactory = stubComponent<FactoryComponentPropsOf<'chain.factory.bad-child'>>('chain/factory-bad-child')
const FactoryStoreBody = stubComponent<FactoryComponentPropsOf<'chain.factory.factory-store'>>('chain/factory-store')

describe('terminal-design type chain', () => {
  it('holds the positive chain and the compile-time negatives', () => {
    // Everything below is compile-time only.
    const samples = (core: SlotCore, chat: ChatHandle, fp: FrameProps, cp: ConvProps, acts: BoundActions<ChatHandle>) => {
      const h = null as never as Html.H<never>

      // ── positive chain ─────────────────────────────────────────────
      // Frame: children + factory store + inject; actions arrive baked.
      core.register({
        name: 'chain.frame',
        children: {
          'chain.side': { kind: 'single', scope: 'root' },
          'chain.conv': { kind: 'single', scope: 'session' },
        },
        store: createPanelStore,
        inject: (actions: BoundActions<ReturnType<typeof createPanelStore>>) => {
          actions.setSidebar(0)
          return { openSettings: () => {} }
        },
      }, Frame)

      // Conv: shared handle; inject params derive as (sessionId, actions).
      core.register({
        name: 'chain.conv',
        store: chat,
        inject: (sessionId: SessionIdOf, actions: BoundActions<ChatHandle>) => ({
          send: (text: string) => {
            const sid: string = sessionId
            actions.setDraft(text)
            void sid
          },
        }),
      }, Conv)

      // Pure reader: same handle, no inject.
      core.register({ name: 'chain.conv', store: chat }, Details)

      // Owner + store shares arrive typed on the component face. Standard-kit
      // member payloads are the owning adapters' property — not probed here
      // (their package tests cover them).
      fp.renderSlot(h, 'chain.side', { collapsed: false, width: 280 })
      const chatState: Atom.Atom<ChatState> = cp.store
      cp.actions.select({ id: 'm1' })
      void chatState

      // Keyed registration carries key.
      core.register({ name: 'chain.tools', key: 'bash' }, Tool)

      // Chain registration: select is mandatory, M (the component's matched
      // prop) infers from the selector's declared return, and priority is the
      // explicit chain position. The parameter is annotated because a
      // contextually-typed arrow cannot carry M.
      core.register({
        name: 'chain.takeover',
        select: ({ items }: { items: readonly Item[] }): Item | null => items.find(i => i.kind === 'q') ?? null,
        priority: 1,
      }, Takeover)

      // renderSlotChain share: chain keys dispatch with the fallback bag;
      // non-chain keys stay on renderSlot.
      const chainSlots: PropsRenderSlots<'chain.takeover' | 'chain.conv'> = null as never
      chainSlots.renderSlotChain(h, 'chain.takeover', { items: [] }, { fallback: h.el('div') })
      chainSlots.renderSlot(h, 'chain.conv', {})

      // hoc share: a layer component receives the owner props plus children; renderSlot takes optional
      // { children } for hoc keys.
      core.register({ name: 'chain.layer', id: 'frame', order: 1 }, Layer)
      const layerSlots: PropsRenderSlots<'chain.layer' | 'chain.conv'> = null as never
      layerSlots.renderSlot(h, 'chain.layer', { tone: 'calm' }, { children: h.el('div') })
      layerSlots.renderSlot(h, 'chain.layer', { tone: 'calm' })

      // A parent registration declares the Slot inject once; every child
      // entry receives the same contextual source, bound per render occurrence
      // to that occurrence's opaque context.
      core.register({
        name: 'chain.frame',
        children: {
          'chain.context': { kind: 'single', scope: 'session', inject: CONTEXT_INJECT },
        },
      }, ContextOwner)
      core.register({ name: 'chain.context' }, ContextReader)
      const contextProps: ContextProps = null as never
      const turnData: Atom.Atom<string | undefined> = contextProps.sources.turnData
      const contextSlots: PropsRenderSlots<'chain.context'> = null as never
      contextSlots.renderSlot(h, 'chain.context', {}, {
        hookContext: 'turn:1',
      })
      void turnData

      // ── negatives ──────────────────────────────────────────────────
      // children spec must match the SlotMap entry.
      core.register({
        name: 'chain.frame',
        // @ts-expect-error chain.conv is session-scoped in SlotMap
        children: { 'chain.conv': { kind: 'single', scope: 'root' } },
      }, StandIn)
      core.register({
        name: 'chain.frame',
        // @ts-expect-error chain.context requires its Slot-level inject declaration
        children: { 'chain.context': { kind: 'single', scope: 'session' } },
      }, ContextOwner)

      // store share mismatch.
      // @ts-expect-error component's store share doesn't match the declared handle
      core.register({ name: 'chain.conv', store: chat }, WrongStore)

      // children declared but component consumes no renderSlot.
      // @ts-expect-error children declared, component consumes no renderSlot
      core.register({ name: 'chain.frame', children: { 'chain.side': { kind: 'single', scope: 'root' } } }, Blind)

      // inject face incomplete for the component's business share.
      // @ts-expect-error inject face missing `send`
      core.register({ name: 'chain.conv', inject: () => ({ notSend: 1 }) }, Needs)

      // root-scope inject takes no sessionId.
      core.register({
        name: 'chain.side',
        // @ts-expect-error root-scope inject has no sessionId parameter
        inject: (sessionId: string) => ({ x: sessionId }),
      }, StandIn)

      // keyed registration without key.
      // @ts-expect-error keyed registration requires options.key
      core.register({ name: 'chain.tools' }, Tool)

      // chain registration without select.
      // @ts-expect-error chain registration requires options.select
      core.register({ name: 'chain.takeover' }, Takeover)

      // select must return M | null, never undefined (find() must be coalesced).
      core.register({
        name: 'chain.takeover',
        // @ts-expect-error select may not return undefined
        select: ({ items }: { items: readonly Item[] }): Item | null => items.find(i => i.kind === 'q'),
      }, Takeover)

      // Chain keys are not renderSlot-dispatchable (and vice versa).
      // @ts-expect-error chain keys dispatch through renderSlotChain only
      chainSlots.renderSlot(h, 'chain.takeover', { items: [] })
      // @ts-expect-error non-chain keys have no renderSlotChain dispatch
      chainSlots.renderSlotChain(h, 'chain.conv', {})
      // @ts-expect-error a children set without chain keys provides no renderSlotChain
      type _NoChainSeat = typeof fp.renderSlotChain

      // hoc keys take only { children }; other keys take no children; hoc registration requires an id.
      // @ts-expect-error hoc keys accept no fallback
      layerSlots.renderSlot(h, 'chain.layer', { tone: 'calm' }, { fallback: h.text('') })
      // @ts-expect-error non-hoc keys accept no children
      layerSlots.renderSlot(h, 'chain.conv', {}, { children: h.el('div') })
      // @ts-expect-error hoc registration requires options.id
      core.register({ name: 'chain.layer' }, Layer)
      // @ts-expect-error a hoc layer must accept children
      core.register({ name: 'chain.layer', id: 'no-children' }, BadChildrenLayer)

      // renderSlot owner share typed at the call site.
      // @ts-expect-error owner shape mismatch (width missing)
      fp.renderSlot(h, 'chain.side', { collapsed: false })
      // @ts-expect-error key not in this render share
      fp.renderSlot(h, 'chain.tools', {})

      // Contextual sources preserve both the injected key and the value type.
      // @ts-expect-error unknown Turn-data source
      void contextProps.sources.other
      // @ts-expect-error a contextual slot requires its occurrence context
      contextSlots.renderSlot(h, 'chain.context', {})
      // @ts-expect-error hookContext is the slot-declared string
      const _wrongContextFactory: SlotSourceFactory<'chain.context', string | undefined> =
        (_standard, _hookContext: number) => ({ getSnapshot: () => undefined, subscribe: () => () => {} })
      void _wrongContextFactory

      // baked actions strip the draft parameter.
      acts.setDraft('x')
      // @ts-expect-error wrong payload type
      acts.setDraft(1)

      // SessionArea seat: derives from a session-scope child declaration.
      fp.SessionArea(h, { owner: {}, children: bodyH => bodyH.el('div'), empty: emptyH => emptyH.el('span') })
      const sideOnly: PropsRenderSlots<'chain.side'> = null as never
      // @ts-expect-error only root-scope children declared → no SessionArea seat
      void sideOnly.SessionArea

      // Factory registration derives every supplied share from one map entry.
      core.registerFactory({
        name: 'chain.factory',
        scope: 'session',
        children: { 'chain.side': { kind: 'single', scope: 'root' } },
        store: chat,
        inject: (sessionId, actions) => ({
          send: (text: string) => {
            const sid: string = sessionId
            actions.setDraft(text)
            void sid
          },
        }),
        locale: 'chain.factory',
        slots: { views: { scope: 'session' } },
      }, FactoryBody)
      fp.renderFactorySlot(h, 'chain.factory', { tone: 'quiet' }, {
        slots: { views: FactoryViews },
      })

      const factoryProps = null as never as FactoryComponentPropsOf<'chain.factory'>
      const Views = factoryProps.factorySlot(h, 'views', FactoryViews, { active: true })
      void Views

      // @ts-expect-error unknown Factory name
      fp.renderFactorySlot(h, 'chain.missing', {})
      // @ts-expect-error occurrence input is required
      fp.renderFactorySlot(h, 'chain.factory', {})
      // @ts-expect-error occurrence input has no extra members
      fp.renderFactorySlot(h, 'chain.factory', { tone: 'quiet', extra: true })
      // @ts-expect-error unknown local slot name
      fp.renderFactorySlot(h, 'chain.factory', { tone: 'quiet' }, { slots: { other: FactoryViews } })
      core.registerFactory({
        name: 'chain.factory',
        // @ts-expect-error Factory scope must match the declaration
        scope: 'root',
        children: { 'chain.side': { kind: 'single', scope: 'root' } },
        store: chat,
        inject: (_sessionId, _actions) => ({ send: (_text: string) => {} }),
        locale: 'chain.factory',
        slots: { views: { scope: 'session' } },
      }, FactoryBody)
      // @ts-expect-error Factory input may not replace a framework-provided prop
      core.registerFactory({ name: 'chain.factory.overlap', scope: 'root' }, OverlappingFactory)
      // @ts-expect-error Factory registration props may not replace a local slot's scope props
      core.registerFactory({
        name: 'chain.factory.local-overlap',
        scope: 'root',
        inject: () => ({ sessionId: 'wrong owner' }),
        slots: { views: { scope: 'session' } },
      }, LocalOverlappingFactory)
      // @ts-expect-error Factory children must match their SlotMap declarations
      core.registerFactory({
        name: 'chain.factory.bad-child',
        scope: 'root',
        children: { 'chain.conv': { kind: 'single', scope: 'root' } },
      }, BadChildFactory)
      core.registerFactory({
        name: 'chain.factory.factory-store',
        scope: 'root',
        store: createPanelStore,
      }, FactoryStoreBody)
      core.registerFactory({
        name: 'chain.factory.factory-store',
        scope: 'root',
        // @ts-expect-error a StoreFactory declaration accepts a handle or one StoreFactory, not a nested factory
        store: () => createPanelStore,
      }, FactoryStoreBody)
    }
    expect(samples).toBeTypeOf('function')
  })
})
