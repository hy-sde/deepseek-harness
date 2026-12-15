// @vitest-environment jsdom
/**
 * Native chain and Component Factory outlets: chain election with `select`,
 * priority ordering, selector containment, overlay fallback persistence,
 * factory resolution, local Component seats, and definition-version remounts.
 */
import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { BrowserHost, Html } from '@effect/ui/html'
import { Effect, Exit, Schema, Scope } from 'effect'
import { Atom, AtomRegistry } from 'effect/reactivity'
import { UiSchema } from '@effect/ui'
import { SlotRegistry } from '../src/client/registry.ts'
import { FactoryOutlet, SlotOutlet, type NativeSlots } from '../src/client/scoped-slots.ts'
import { componentProps } from '../src/client/props.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    't.chain': { kind: 'chain'; scope: 'root' }
    't.plain': { kind: 'single'; scope: 'root' }
  }
  interface SlotFactoryMap {
    't.hero': { scope: 'root'; props: { label?: string }; slots: { icon: { scope: 'root' } } }
  }
}

const Empty = Schema.Struct({})
const Never = UiSchema.TaggedEnum({})
const HeroCount = atomRead('HeroCount', (value: { n: number }) => value.n)
const zeroCount = Atom.make({ n: 0 })

const PlainProbe = Html.component({
  name: 'ChainPlainProbe',
  props: componentProps<{ label?: string }>(),
  model: Empty,
  message: Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.b.class('label').children(String(h.props.label ?? '')),
})

const MatchProbe = Html.component({
  name: 'ChainMatchProbe',
  props: componentProps<{ matched?: unknown }>(),
  model: Empty,
  message: Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.b.class('matched').children(String(h.props.matched)),
})

const TakeoverProbe = Html.component({
  name: 'ChainTakeoverProbe',
  props: componentProps<object>(),
  model: Empty,
  message: Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.b.class('takeover').children('TAKEOVER'),
})

type ErasedRegisterOptions = {
  name: string
  children?: Record<string, unknown>
  priority?: number
  select?: (owner: never) => unknown
  key?: string
  scope?: string
  slots?: Record<string, { scope: string }>
  store?: unknown
}
type ErasedRegister = {
  register: (options: ErasedRegisterOptions, component: unknown) => () => void
  registerFactory: (options: ErasedRegisterOptions, component: unknown) => () => void
}
const C = Html.component({ name: 'ChainC', props: componentProps<object>(), model: Empty, message: Never })
  .make({ init: () => ({}), update: $ => $.model, view: h => h.el('div') })

async function boot(): Promise<{
  ctx: Context
  slots: SlotRegistry
  runtime: NativeSlots
  register: ErasedRegister['register']
  registerFactory: ErasedRegister['registerFactory']
}> {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry)
  return {
    ctx,
    slots: ctx.slots,
    runtime: ctx.slots.nativeSlots(),
    register: ctx.slots.register.bind(ctx.slots),
    registerFactory: ctx.slots.registerFactory.bind(ctx.slots) as ErasedRegister['registerFactory'],
  }
}

const tick = (): Promise<void> => new Promise(resolve => setTimeout(() => { resolve(undefined) }, 60))

async function mountComponent(
  component: unknown,
  props: Record<string, unknown>,
  container = document.createElement('div'),
): Promise<{ container: HTMLDivElement; scope: Scope.Closeable }> {
  if (container.parentElement === null) document.body.append(container)
  const scope = Scope.makeUnsafe()
  Effect.runFork(
    Effect.provideService(
      Effect.gen(function*() {
        const readers = yield* Effect.acquireRelease(
          Effect.sync(() => AtomRegistry.make()),
          registry => Effect.sync(() =>{  registry.dispose() }),
        )
        yield* BrowserHost.mountEffect(component as never, props as never, container, { head: false, key: 'test-native' })
          .pipe(Effect.provideService(AtomRegistry.AtomRegistry, readers))
        yield* Effect.never
      }) as Effect.Effect<void, never, Scope.Scope>,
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

describe('chain election', () => {
  it('elects the first non-null selector in priority order and spreads its match', async () => {
    const { register, runtime } = await boot()
    register({ name: 'root', children: { 't.chain': { kind: 'chain', scope: 'root' } } }, C)
    register({ name: 't.chain', priority: 1, select: () => null }, PlainProbe)
    register({ name: 't.chain', priority: 2, select: owner => `hit:${String((owner as { tag?: string }).tag)}` }, MatchProbe)
    const { container, scope } = await mountComponent(SlotOutlet, { runtime, key: 't.chain', owner: { tag: 'T' } })
    try {
      expect(container.querySelector('b.matched')?.textContent).toBe('hit:T')
    } finally {
      await close(scope, container)
    }
  })

  it('contains a throwing selector and still elects a later entry', async () => {
    const { register, runtime } = await boot()
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    register({ name: 'root', children: { 't.chain': { kind: 'chain', scope: 'root' } } }, C)
    register({ name: 't.chain', priority: 1, select: () => { throw new Error('selector boom') } }, PlainProbe)
    register({ name: 't.chain', priority: 2, select: () => 'OK' }, MatchProbe)
    const { container, scope } = await mountComponent(SlotOutlet, { runtime, key: 't.chain', owner: {} })
    try {
      consoleError.mockRestore()
      expect(container.querySelector('b.matched')?.textContent).toBe('OK')
    } finally {
      await close(scope, container)
    }
  })

  it('falls back when every selector declines and elects live once an entry registers', async () => {
    const { register, runtime } = await boot()
    let dispose: (() => void) | undefined
    const ChainDispatch = Html.component({
      name: 'ChainDispatchProbe',
      props: componentProps<{ renderSlotChain: (h: unknown, key: string, owner: object, options?: object) => unknown }>(),
      model: Empty,
      message: Never,
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: h => h.div.children(
        h.props.renderSlotChain(h, 't.chain', {}, { fallback: h.i.class('empty').children('none') }) as never,
      ),
    })
    register({ name: 'root', children: { 't.chain': { kind: 'chain', scope: 'root' } } }, ChainDispatch)
    const { container, scope } = await mountComponent(SlotOutlet, { runtime, key: 'root', owner: {} })
    try {
      expect(container.querySelector('i.empty')).not.toBeNull()
      dispose = register({ name: 't.chain', select: () => ({}) }, PlainProbe)
      await tick()
      expect(container.querySelector('b.label')).not.toBeNull()
      dispose()
      await tick()
      expect(container.querySelector('i.empty')).not.toBeNull()
    } finally {
      await close(scope, container)
    }
  })

  it('keeps the overlay fallback element mounted through a takeover and restores it', async () => {
    const { register, runtime } = await boot()
    const OverlayRoot = Html.component({
      name: 'ChainOverlayProbe',
      props: componentProps<{ renderSlotChain: (h: unknown, key: string, owner: object, options?: object) => unknown }>(),
      model: Empty,
      message: Never,
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: h => h.div.children(
        h.props.renderSlotChain(h, 't.chain', {}, {
          fallback: h.i.class('fallback').children('fallback'),
          overlay: true,
        }) as never,
      ),
    })
    register({ name: 'root', children: { 't.chain': { kind: 'chain', scope: 'root' } } }, OverlayRoot)
    const { container, scope } = await mountComponent(SlotOutlet, { runtime, key: 'root', owner: {} })
    try {
      const fallback = container.querySelector('i.fallback')
      expect(fallback?.textContent).toBe('fallback')
      const dispose = register({ name: 't.chain', select: () => ({}) }, TakeoverProbe)
      await tick()
      expect(container.querySelector('b.takeover')).not.toBeNull()
      expect(container.querySelector('i.fallback')).toBe(fallback)
      dispose()
      await tick()
      expect(container.querySelector('b.takeover')).toBeNull()
      expect(container.querySelector('i.fallback')).toBe(fallback)
    } finally {
      await close(scope, container)
    }
  })
})

describe('factory outlet', () => {
  interface HeroProps {
    readonly label?: string
    readonly store?: Atom.Atom<{ n: number }>
    readonly actions?: { bump: () => void }
    readonly factorySlot?: (h: unknown, name: string, fallback: unknown, owner: object) => unknown
  }

  const IconFallback = Html.component({
    name: 'HeroIconFallback',
    props: componentProps<object>(),
    model: Empty,
    message: Never,
  }).make({
    init: () => ({}),
    update: $ => $.model,
    view: h => h.i.class('icon-fallback').children('fallback'),
  })
  const IconSelected = Html.component({
    name: 'HeroIconSelected',
    props: componentProps<object>(),
    model: Empty,
    message: Never,
  }).make({
    init: () => ({}),
    update: $ => $.model,
    view: h => h.i.class('icon-selected').children('selected'),
  })

  const Hero = Html.component({
    name: 'HeroFactory',
    props: componentProps<HeroProps>(),
    model: Empty,
    message: Never,
    reads: { count: { owner: HeroCount, select: (_model, props) => props.store ?? zeroCount } },
  }).make({
    init: () => ({}),
    update: $ => $.model,
    view: h => h.div.class('hero').children(
      String(h.props.label ?? ''),
      h.b.class('count').children(String(h.reads.count)),
      h.props.factorySlot!(h, 'icon', IconFallback, {}) as never,
    ),
  })

  it('renders an absent factory as empty and mounts its definition when it appears', async () => {
    const { registerFactory, runtime } = await boot()
    const { container, scope } = await mountComponent(FactoryOutlet, {
      runtime, name: 't.hero', owner: { label: 'HERO' }, caller: {},
    })
    try {
      expect(container.textContent).toBe('')
      registerFactory({ name: 't.hero', scope: 'root', slots: { icon: { scope: 'root' } } }, Hero)
      await tick()
      expect(container.querySelector('div.hero')?.textContent).toContain('HERO')
      expect(container.querySelector('div.hero')?.parentElement).toBe(container)
      expect(container.querySelector('[data-slot-factory], [data-slot-factory-children]')).toBeNull()
      expect(container.querySelector('i.icon-fallback')).not.toBeNull()
    } finally {
      await close(scope, container)
    }
  })

  it('hands a selected local Component its own scope props', async () => {
    const { registerFactory, runtime } = await boot()
    registerFactory({ name: 't.hero', scope: 'root', slots: { icon: { scope: 'root' } } }, Hero)
    const { container, scope } = await mountComponent(FactoryOutlet, {
      runtime, name: 't.hero', owner: { label: 'H' }, caller: {}, slots: { icon: IconSelected },
    })
    try {
      expect(container.querySelector('i.icon-selected')).not.toBeNull()
      expect(container.querySelector('i.icon-fallback')).toBeNull()
    } finally {
      await close(scope, container)
    }
  })

  it('remounts the factory tree when the definition is replaced', async () => {
    const { registerFactory, runtime } = await boot()
    const dispose = registerFactory({ name: 't.hero', scope: 'root', slots: { icon: { scope: 'root' } } }, Hero)
    const { container, scope } = await mountComponent(FactoryOutlet, { runtime, name: 't.hero', owner: {}, caller: {} })
    try {
      expect(container.querySelector('div.hero')).not.toBeNull()
      dispose()
      const Replacement = Html.component({
        name: 'HeroReplacement',
        props: componentProps<{ label?: string }>(),
        model: Empty,
        message: Never,
      }).make({
        init: () => ({}),
        update: $ => $.model,
        view: h => h.div.class('hero-replacement').children('replacement'),
      })
      registerFactory({ name: 't.hero', scope: 'root', slots: { icon: { scope: 'root' } } }, Replacement)
      await tick()
      expect(container.querySelector('div.hero-replacement')).not.toBeNull()
      expect(container.querySelector('div.hero')).toBeNull()
    } finally {
      await close(scope, container)
    }
  })
})
