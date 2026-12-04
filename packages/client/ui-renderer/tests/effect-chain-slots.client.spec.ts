// @vitest-environment jsdom
/**
 * Effect chain-slot twins: the M6 Effect-native rendering path for chain slots
 * and Component Factories. Proves chain election with `options.select` (matched
 * spread, decliners skipped, selector crash containment), factory resolution
 * with the `renderFactorySlot` seat, keep-alive identity across re-renders, the
 * registry-mutation subscription re-render, and the key-change re-bind — against
 * a stub face and a real `SlotRegistry` (`slotFactoryOutletFace()`).
 */
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { StandardSourceBinding, StoredEntry, StoredFactory } from '@deepseek-ai/dsh-client-ui-slots'
import { BrowserHost, Html } from '@effect/ui/html'
import { Effect, Schema, Scope } from 'effect'
import { UiSchema } from '@effect/ui'
import { SlotRegistry } from '../src/client/registry.ts'
import {
  EffectChainSlotOutlet,
  EffectFactorySlotOutlet,
  effectChainElector,
  type EffectFactoryOutletFace,
  boundEffectFactoryRenderSeat,
} from '../src/client/scoped-slots.effect.ts'

// Test-only slot keys (merged so the typed face accepts them).
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    't.chain': { kind: 'chain'; scope: 'root' }
    't.plain': { kind: 'single'; scope: 'root' }
  }
}

const TwinMessage = UiSchema.TaggedEnum({
  Revalidated: {},
})

const ChainProbeProps = Schema.Struct({
  matched: Schema.Unknown,
  greeting: Schema.optional(Schema.String),
})

/** Mountable Effect chain-entry probe rendering the matched value it receives. */
const ChainProbe = Html.component({
  name: 'ChainProbe',
  model: Schema.Struct({}),
  message: TwinMessage,
  props: ChainProbeProps,
}).make({
  init: () => ({}),
  update: {
    Revalidated: $ => $.model,
  },
  view: h =>
    h.p.class('matched').children(`matched ${JSON.stringify(h.props.matched ?? null)}`),
})

interface FaceOptions {
  props?: Record<string, unknown>
  entries?: StoredEntry[]
  spec?: { kind: 'chain'; scope: 'root' } | undefined
  factories?: Map<string, StoredFactory>
}

function twinFace(options: FaceOptions = {}): EffectFactoryOutletFace {
  const binding: StandardSourceBinding = {
    key: undefined,
    hooks: {},
    keyedHooks: {},
    props: options.props ?? {},
  }
  const entries: StoredEntry[] = options.entries ?? []
  const factories = options.factories ?? new Map()
  let listeners: Array<() => void> = []
  let factoryListeners: Array<() => void> = []
  let version = 0
  const spec = 'spec' in options ? options.spec : ({ kind: 'chain', scope: 'root' } as const)
  const face: EffectFactoryOutletFace = {
    specOf: () => spec,
    entriesOfSlot: () => entries,
    rootBinding: () => binding,
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
    subscribe: (_key, listener) => {
      listeners.push(listener)
      return () => {
        listeners = listeners.filter(l => l !== listener)
      }
    },
    getVersion: () => version,
    factoryOf: name => factories.get(name) as StoredFactory | undefined,
    isFactoryLive: () => true,
    subscribeFactory: (_name, listener) => {
      factoryListeners.push(listener)
      return () => {
        factoryListeners = factoryListeners.filter(l => l !== listener)
      }
    },
    getFactoryVersion: () => version,
    retainFactoryOccurrence: () => () => {},
    factoryStoreOf: () => undefined,
  }
  ; (face as unknown as { bump: () => void }).bump = () => {
    version += 1
  }
  ; (face as unknown as { listeners: Array<() => void> }).listeners = listeners
  ; (face as unknown as { factoryListeners: Array<() => void> }).factoryListeners = factoryListeners
  return face
}

/** Emit one revalidation to all slot subscribers of the stub face. */
function notify(face: EffectFactoryOutletFace): void {
  ; (face as unknown as { bump?: () => void }).bump?.()
  for (const fn of (face as unknown as { listeners: Array<() => void> }).listeners) fn()
}

/** Emit one factory revalidation to all factory subscribers of the stub face. */
function notifyFactory(face: EffectFactoryOutletFace): void {
  ; (face as unknown as { bump?: () => void }).bump?.()
  for (const fn of (face as unknown as { factoryListeners: Array<() => void> }).factoryListeners) fn()
}

/** Mount one twin into a container under a dedicated scope. */
async function mountTwin(
  component: typeof EffectChainSlotOutlet | typeof EffectFactorySlotOutlet,
  props: Record<string, unknown>,
): Promise<{ container: HTMLDivElement; scope: Scope.Scope }> {
  const container = document.createElement('div')
  document.body.append(container)
  const scope = Scope.makeUnsafe()
  Effect.runFork(
    Effect.provideService(
      Effect.gen(function*() {
        yield* BrowserHost.mountEffect(component as never, props as never, container, {
          head: false,
          key: 'test-twin',
        })
        yield* Effect.never
      }) as Effect.Effect<void, never, Scope.Scope>,
      Scope.Scope,
      scope,
    ),
  )
  await new Promise(resolve => setTimeout(resolve, 60))
  expect(container.querySelector('[data-slot], [data-factory]')).not.toBeNull()
  return { container, scope }
}

type ErasedRegisterOptions = {
  name: string
  store?: unknown
  children?: Record<string, unknown>
  priority?: number
}
type ErasedRegister = {
  register: (options: ErasedRegisterOptions, component: unknown) => () => void
}
type ErasedRegisterFactory = {
  registerFactory: (options: ErasedRegisterOptions, component: unknown) => () => void
}

describe('effectChainElector', () => {
  const entry = (select: ((owner: Record<string, unknown>) => unknown) | undefined): StoredEntry => ({
    component: ChainProbe,
    options: {},
    select,
  })

  it('elects the first non-null selector and carries its matched value', () => {
    const elected = effectChainElector('t.chain', [
      entry(() => null),
      entry(owner => `picked:${String(owner['needle'])}`),
      entry(() => 'later'),
    ], { needle: 'x' })
    expect(elected?.matched).toBe('picked:x')
  })

  it('returns undefined when every selector declines', () => {
    expect(effectChainElector('t.chain', [entry(() => null), entry(() => null)], {})).toBeUndefined()
  })

  it('treats a thrown selector as declined and keeps the chain alive', () => {
    const consoleError = console.error
    const crashes: string[] = []
    console.error = (message: unknown) => {
      crashes.push(String(message))
    }
    try {
      const elected = effectChainElector('t.chain', [
        entry(() => {
          throw new Error('selector bug')
        }),
        entry(() => 'fallback'),
      ], {})
      expect(elected?.matched).toBe('fallback')
      expect(crashes.some(line => line.includes("chain selector crashed in 't.chain'"))).toBe(true)
    } finally {
      console.error = consoleError
    }
  })
})

describe('EffectChainSlotOutlet', () => {
  it('renders the chain of 3 entries with the elected match spread as matched', async () => {
    const entries: StoredEntry[] = [
      { component: ChainProbe, options: { key: 'a' }, select: () => null },
      { component: ChainProbe, options: { key: 'b' }, select: (owner: never) => (owner as { needle: string }).needle },
      { component: ChainProbe, options: { key: 'c' }, select: () => 'tail' },
    ]
    const face = twinFace({ props: { needle: 'hit', greeting: 'hi' }, entries })
    const { container } = await mountTwin(EffectChainSlotOutlet, { key: 't.chain', face })
    expect(container.querySelectorAll('[data-slot-entry]').length).toBe(1)
    expect(container.querySelector('[data-slot-entry="b"]')).not.toBeNull()
    expect(container.querySelector('[data-slot-elected]')?.getAttribute('data-slot-elected')).toBe('b')
    expect(container.querySelector('p.matched')?.textContent).toContain('matched "hit"')
  })

  it('renders the fallback state anchor when every selector declines', async () => {
    const face = twinFace({ entries: [{ component: ChainProbe, options: { key: 'a' }, select: () => null }] })
    const { container } = await mountTwin(EffectChainSlotOutlet, { key: 't.chain', face })
    expect(container.querySelector('[data-slot-elected=""]')).not.toBeNull()
    expect(container.querySelector('[data-slot-entry]')).toBeNull()
  })

  it('re-runs the election on registry mutation and re-binds when the key changes', async () => {
    const entries: StoredEntry[] = [
      { component: ChainProbe, options: { key: 'first' }, select: () => 'one' },
    ]
    const face = twinFace({ entries })
    const { container } = await mountTwin(EffectChainSlotOutlet, { key: 't.chain', face })
    expect(container.querySelector('[data-slot-entry="first"]')).not.toBeNull()

    // Registry mutation: the elected entry is replaced; the subscription fires
    // and the election re-runs against the new entry set.
    entries.length = 0
    entries.push({ component: ChainProbe, options: { key: 'second' }, select: () => 'two' })
    notify(face)
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(container.querySelector('[data-slot-entry="second"]')).not.toBeNull()
    expect(container.querySelector('[data-slot-entry="first"]')).toBeNull()

    // Key change: a second outlet mounted under a new key binds its own
    // subscription (the Subscription.make deps include the key), so a notify
    // re-renders both outlets independently.
    const other = await mountTwin(EffectChainSlotOutlet, { key: 't.plain', face })
    expect(other.container.querySelector('[data-slot="t.plain"]')).not.toBeNull()
    notify(face)
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(Number(container.querySelector('[data-slot-version]')?.getAttribute('data-slot-version'))).toBeGreaterThan(0)
    expect(Number(other.container.querySelector('[data-slot-version]')?.getAttribute('data-slot-version'))).toBeGreaterThan(0)
    // Live DOM re-query: the replaced winner is unmounted (its node is gone
    // from the document), not merely parked in a detached container — the
    // captured pre-move reference is never null, so it proves nothing.
    expect(container.querySelector('[data-slot-entry="first"]')).toBeNull()
  })

  it('keeps the elected child identity across unrelated re-renders', async () => {
    const face = twinFace({
      entries: [{ component: ChainProbe, options: { key: 'stable' }, select: () => 'same' }],
    })
    const { container } = await mountTwin(EffectChainSlotOutlet, { key: 't.chain', face })
    const entryEl = container.querySelector('[data-slot-entry="stable"]')
    expect(entryEl).not.toBeNull()
    notify(face)
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(container.querySelector('[data-slot-entry="stable"]')).toBe(entryEl)
  })

  it('marks an unknown spec with the unknown state', async () => {
    const face = twinFace({ spec: undefined })
    const { container } = await mountTwin(EffectChainSlotOutlet, { key: 't.chain', face })
    expect(container.querySelector('[data-slot-state="unknown"]')).not.toBeNull()
  })
})

describe('EffectFactorySlotOutlet', () => {
  it('resolves a factory definition and mounts its component with derived shares', async () => {
    const FactoredProbe = Html.component({
      name: 'FactoredProbe',
      model: Schema.Struct({}),
      message: TwinMessage,
      props: Schema.Struct({ greeting: Schema.optional(Schema.String) }),
    }).make({
      init: () => ({}),
      update: { Revalidated: $ => $.model },
      view: h => h.p.class('factored').children(`greeting ${String(h.props.greeting)}`),
    })
    const factories = new Map<string, StoredFactory>([
      ['hero', { name: 'hero', component: FactoredProbe, scope: 'root' }],
    ])
    const face = twinFace({ props: { greeting: 'from-root' }, factories })
    const { container } = await mountTwin(EffectFactorySlotOutlet, { name: 'hero', face })
    expect(container.querySelector('[data-factory="hero"]')).not.toBeNull()
    expect(container.querySelector('p.factored')?.textContent).toContain('greeting from-root')
  })

  it('renders nothing when the factory is absent', async () => {
    const face = twinFace({})
    const { container } = await mountTwin(EffectFactorySlotOutlet, { name: 'ghost', face })
    expect(container.querySelector('[data-factory="ghost"][data-factory-state="unknown"]')).not.toBeNull()
  })

  it('remounts the factory tree when the factory definition version bumps', async () => {
    const component: unknown = ChainProbe
    const factories = new Map<string, StoredFactory>([
      ['hero', { name: 'hero', component, scope: 'root' }],
    ])
    const face = twinFace({ factories })
    const { container } = await mountTwin(EffectFactorySlotOutlet, { name: 'hero', face })
    const before = container.querySelector('[data-factory-version]')?.getAttribute('data-factory-version')
    notifyFactory(face)
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(container.querySelector('[data-factory-version]')?.getAttribute('data-factory-version')).not.toBe(before)
  })

  it('re-renders when the real registry mutates the factory set', async () => {
    const ctx = new Context()
    await ctx.plugin(SlotRegistry)
    const slots = ctx.slots
    const erasedRegister = slots as unknown as ErasedRegister
    erasedRegister.register(
      { name: 'root', children: { 't.chain': { kind: 'chain', scope: 'root' } } },
      ChainProbe,
    )
    const disposeFactory = (erasedRegister as unknown as ErasedRegisterFactory).registerFactory(
      { name: 'hero' },
      ChainProbe,
    )
    const face = (slots as unknown as { slotFactoryOutletFace: () => EffectFactoryOutletFace }).slotFactoryOutletFace()
    const { container } = await mountTwin(EffectFactorySlotOutlet, { name: 'hero', face })
    const before = container.querySelector('[data-factory-version]')?.getAttribute('data-factory-version')
    // Definition swap: dispose then re-register; the live check flips and the
    // factory subscription fires on both edges.
    disposeFactory()
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(container.querySelector('[data-factory-state="unknown"]')).not.toBeNull()
    ;(slots as unknown as ErasedRegisterFactory).registerFactory({ name: 'hero' }, ChainProbe)
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(container.querySelector('[data-factory="hero"]')).not.toBeNull()
    expect(container.querySelector('[data-factory-version]')?.getAttribute('data-factory-version')).not.toBe(before)
  })

  it('ends the previous winner when the election moves to another entry', async () => {
    const entries: StoredEntry[] = [
      { component: ChainProbe, options: { key: 'first' }, select: () => 'one' },
      { component: ChainProbe, options: { key: 'second' }, select: () => null },
    ]
    const face = twinFace({ entries })
    const { container } = await mountTwin(EffectChainSlotOutlet, { key: 't.chain', face })
    expect(container.querySelector('[data-slot-entry="first"]')).not.toBeNull()

    // The election moves: 'second' now wins, so 'first' must END — its node
    // leaves the document and the keep-alive entry ends (no zombie parked
    // instance keeping subscriptions alive).
    entries[0]!.select = () => null
    entries[1]!.select = () => 'two'
    notify(face)
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(container.querySelector('[data-slot-entry="second"]')).not.toBeNull()
    expect(container.querySelector('[data-slot-entry="first"]')).toBeNull()
  })

  it('remounts the kept child when the factory definition swaps to a different component', async () => {
    const FactoredProbe = Html.component({
      name: 'FactoredProbe',
      model: Schema.Struct({}),
      message: TwinMessage,
      props: Schema.Struct({}),
    }).make({
      init: () => ({}),
      update: { Revalidated: $ => $.model },
      view: h => h.p.class('factored').children('old definition'),
    })
    const factories = new Map<string, StoredFactory>([
      ['hero', { name: 'hero', component: FactoredProbe, scope: 'root' }],
    ])
    const face = twinFace({ factories })
    const { container } = await mountTwin(EffectFactorySlotOutlet, { name: 'hero', face })
    expect(container.querySelector('p.factored')?.textContent).toContain('old definition')

    // Definition swap: a different component under the same name. The version
    // bump must end the kept child so the new definition remounts fresh —
    // writing the new component over the parked old instance would trip
    // keptRun's failTwice guard and fail the author.
    const consoleError = console.error
    const crashes: string[] = []
    console.error = (message: unknown) => {
      crashes.push(String(message))
    }
    try {
      factories.set('hero', { name: 'hero', component: ChainProbe, scope: 'root' })
      notifyFactory(face)
      await new Promise(resolve => setTimeout(resolve, 60))
      expect(container.querySelector('p.matched')?.textContent).toContain('matched null')
      expect(container.querySelector('p.factored')).toBeNull()
    } finally {
      console.error = consoleError
    }
    expect(crashes.some(line => line.includes('twice in one render'))).toBe(false)
  })

  it('throws when a caller prop collides with a framework share', () => {
    const FactoredProbe = Html.component({
      name: 'FactoredProbe',
      model: Schema.Struct({}),
      message: TwinMessage,
      props: Schema.Struct({}),
    }).make({
      init: () => ({}),
      update: { Revalidated: $ => $.model },
      view: h => h.p.class('factored').children('factored'),
    })
    const factories = new Map<string, StoredFactory>([
      ['hero', { name: 'hero', component: FactoredProbe, scope: 'root' }],
    ])
    const face = twinFace({ factories })
    // boundEffectFactoryRenderSeat is exported; a caller prop named after a
    // framework share is an assembly error, exactly like React's
    // assertNoPropOverlap.
    const seat = boundEffectFactoryRenderSeat(face)
    // `renderFactorySlot` is unconditionally in the share bundle; `store` is
    // only a share when the face resolves one, so collide on the guaranteed key.
    expect(() => seat('hero', { renderFactorySlot: () => null })).toThrow(/duplicate prop 'renderFactorySlot'/)
    // Non-colliding caller data props ride along under the shares.
    const bundle = seat('hero', { uri: 'https://example.test' }) as {
      component: unknown
      props: Record<string, unknown>
    }
    expect(bundle.props['uri']).toBe('https://example.test')
    expect(bundle.props['renderFactorySlot']).toBeDefined()
  })
})
