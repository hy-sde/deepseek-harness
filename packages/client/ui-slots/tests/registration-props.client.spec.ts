// Compile-time samples for the registration seats: the props a site composes
// must satisfy the component's own declaration, so a component demanding a
// share its entry never declares, or rendering child keys its entry never
// declared, fails to typecheck. Bodies carrying an expect-error site never run.
import { describe, expect, it } from 'vitest'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type {
  ComposedProps, DefineStore, FactoryComponentPropsOf, FactoryLocalComponent, FactoryLocalComponentPropsOf,
  PropsRenderSlots,
} from '@deepseek-ai/dsh-client-ui-slots'
import { SlotCore } from '@deepseek-ai/dsh-client-ui-slots'

// Package-unique keys only: the client aggregate program compiles every
// package's specs into one SlotMap, and a duplicated key would merge two
// unrelated entries.
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    'seat.frame': { kind: 'single'; scope: 'root' }
    'seat.side': { kind: 'single'; scope: 'root'; owner: { collapsed: boolean } }
    'seat.conv': { kind: 'single'; scope: 'session' }
    'seat.takeover': { kind: 'chain'; scope: 'root'; owner: { items: readonly Item[] } }
    'seat.layer': { kind: 'hoc'; scope: 'root'; owner: { tone: string } }
  }

  interface SlotFactoryMap {
    'seat.factory': {
      scope: 'root'
      props: { tone: string }
      slots: { views: { scope: 'root'; props: { active: boolean } } }
    }
  }
}

/** Chain owner data: the selector narrows to one member. */
interface Item { kind: 'q' | 'a'; id: string }

declare const defineStore: DefineStore

/** Handle form only reaches the component props as a type: the thunk never runs. */
const chatHandle = () => defineStore({
  init: () => ({ draft: '' }),
  actions: { setDraft: (draft: { draft: string }, text: string) => { draft.draft = text } },
})
type ChatHandle = ReturnType<typeof chatHandle>

const panelHandle = () => defineStore({
  init: () => ({ width: 280 }),
  actions: { setWidth: (panel: { width: number }, px: number) => { panel.width = px } },
})
type PanelHandle = ReturnType<typeof panelHandle>

/**
 * Native Component stand-in: declares `P` and renders an empty element. A
 * component's props are readable at a registration seat only through the
 * definition, so the samples register real definitions rather than props
 * functions.
 * @param name - component name, shown in renderer diagnostics.
 * @returns the component definition, ready for a registration call.
 */
function standInComponent<P extends object>(name: string) {
  // Opaque schema: carries `P` to the compiler without validating members, the
  // same trade the product's own props schemas make for same-process props.
  const props = Schema.declare<P>((value): value is P => typeof value === 'object' && value !== null)
  return Html.component({ name, props, model: Schema.Null, message: Schema.Struct({}) })
    .make({ init: () => null, update: () => null, view: h => h.el('div') })
}

/** The business face the conversation samples mount through their inject factory. */
type ConvInjected = { send: (text: string) => void }

// Compositions, not hand-picked shares: a definition declares what the renderer
// hands it, exactly as product components do through `componentProps`.
type FrameProps = ComposedProps<'seat.frame', string, 'seat.side', undefined, object>
type ConvProps = ComposedProps<'seat.conv', string, never, ChatHandle, ConvInjected>
type ConvPanelProps = ComposedProps<'seat.conv', string, never, PanelHandle, ConvInjected>
type TakeoverProps = ComposedProps<'seat.takeover', string, never, undefined, object, Item>
type LayerProps = ComposedProps<'seat.layer', string, never, undefined, object>

const Frame = standInComponent<FrameProps>('seat/frame')
const FrameRequiringSend = standInComponent<FrameProps & { send: (text: string) => void }>('seat/frame-send')
const Conv = standInComponent<ConvProps>('seat/conv')
const ConvWithPanelStore = standInComponent<ConvPanelProps>('seat/conv-panel')
const Blind = standInComponent<ComposedProps<'seat.frame', string, never, undefined, object> & PropsRenderSlots<never>>('seat/blind')
const Takeover = standInComponent<TakeoverProps>('seat/takeover')
const TakeoverNarrow = standInComponent<
  ComposedProps<'seat.takeover', string, never, undefined, object, { kind: 'q'; id: string; extra: number }>
>('seat/takeover-narrow')
const Layer = standInComponent<LayerProps>('seat/layer')

const FactoryBody = standInComponent<FactoryComponentPropsOf<'seat.factory'>>('seat/factory')
const FactoryBodyExtra = standInComponent<FactoryComponentPropsOf<'seat.factory'> & { extra: boolean }>('seat/factory-extra')
const FactoryViews = standInComponent<FactoryLocalComponentPropsOf<'seat.factory', 'views'>>('seat/factory-views')
const NarrowFactoryViews = standInComponent<
  FactoryLocalComponentPropsOf<'seat.factory', 'views'> & { missing: boolean }
>('seat/factory-views-narrow')
/** The alias another package uses to type its own local Components. */
const SeatedViews: FactoryLocalComponent<'seat.factory', 'views'> = FactoryViews

describe('registration seats', () => {
  it('accepts the composed props and rejects components demanding more', () => {
    // Compile-time only: this body is never called.
    const samples = (core: SlotCore, chat: ChatHandle) => {
      const h = null as never as Html.H<never>

      // ── accepted: the site composes every share the component declares ──
      core.register({ name: 'seat.frame', children: { 'seat.side': { kind: 'single', scope: 'root' } } }, Frame)
      core.register({ name: 'seat.conv', store: chat, inject: () => ({ send: (_text: string) => {} }) }, Conv)
      core.register({
        name: 'seat.takeover',
        select: ({ items }: { items: readonly Item[] }): Item | null => items.find(item => item.kind === 'q') ?? null,
      }, Takeover)
      core.register({ name: 'seat.layer', id: 'frame' }, Layer)
      core.registerFactory({ name: 'seat.factory', scope: 'root', slots: { views: { scope: 'root' } } }, FactoryBody)

      const frameProps = null as never as FrameProps
      frameProps.renderFactorySlot(h, 'seat.factory', { tone: 'quiet' }, {
        slots: { views: FactoryViews },
      })
      frameProps.renderFactorySlot(h, 'seat.factory', { tone: 'quiet' }, {
        slots: { views: SeatedViews },
      })
      const factoryProps = null as never as FactoryComponentPropsOf<'seat.factory'>
      factoryProps.factorySlot(h, 'views', FactoryViews, { active: true })

      // ── rejected: props the site never composes ─────────────────────
      // A component demanding a prop no share provides.
      // @ts-expect-error component demands a prop the site never composes
      core.register({ name: 'seat.frame', children: { 'seat.side': { kind: 'single', scope: 'root' } } }, FrameRequiringSend)
      // The same demand through a business face no inject factory supplies.
      // @ts-expect-error no inject face provides `send`
      core.register({ name: 'seat.conv' }, Conv)
      // @ts-expect-error the inject face omits `send`
      core.register({ name: 'seat.conv', inject: () => ({ somethingElse: 1 }) }, Conv)
      // A chain component whose `matched` narrows the selector's return.
      // @ts-expect-error component matched prop narrows the select return
      core.register({
        name: 'seat.takeover',
        select: ({ items }: { items: readonly Item[] }): Item | null => items.find(item => item.kind === 'q') ?? null,
      }, TakeoverNarrow)
      // A component declaring a store the registration does not mount.
      // @ts-expect-error component's store share differs from the mounted handle
      core.register({ name: 'seat.conv', store: chat, inject: () => ({ send: (_text: string) => {} }) }, ConvWithPanelStore)

      // ── rejected: child keys the entry never declared ───────────────
      // @ts-expect-error component renders a key the entry never declares
      core.register({ name: 'seat.frame', children: { 'seat.conv': { kind: 'single', scope: 'session' } } }, Frame)
      // @ts-expect-error no children declaration authorizes rendering
      core.register({ name: 'seat.frame' }, Frame)
      // @ts-expect-error children declared but the component renders none
      core.register({ name: 'seat.frame', children: { 'seat.side': { kind: 'single', scope: 'root' } } }, Blind)

      // ── rejected: Factory seats hold the same rule ──────────────────
      // @ts-expect-error Factory component demands a prop the registration never composes
      core.registerFactory({ name: 'seat.factory', scope: 'root', slots: { views: { scope: 'root' } } }, FactoryBodyExtra)
      // @ts-expect-error selected local Component demands unsupported props
      frameProps.renderFactorySlot(h, 'seat.factory', { tone: 'quiet' }, { slots: { views: NarrowFactoryViews } })
      // @ts-expect-error the Factory declares no such local position
      frameProps.renderFactorySlot(h, 'seat.factory', { tone: 'quiet' }, { slots: { sidebar: FactoryViews } })
      // @ts-expect-error fallback local Component demands unsupported props
      factoryProps.factorySlot(h, 'views', NarrowFactoryViews, { active: true })
    }
    expect(samples).toBeTypeOf('function')
  })
})
