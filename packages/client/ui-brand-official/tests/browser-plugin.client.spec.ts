// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BrowserHost, Html } from '@effect/ui/html'
import { Effect, Exit, Schema, Scope } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { apply, inject } from '../src/client/index.ts'
import { OfficialBrandMark, OfficialBrandName } from '../src/client/Brand.ts'
import { apply as hostApply } from '../src/index.ts'

afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const HOLES = [
  'sidebar.brand.mark',
  'sidebar.brand.name',
  'conversation.hero.frame',
] as const

const HERO_HOLE = 'conversation.hero.brand.mark'

/**
 * The declaration owner: the registry needs a native occupant for the holes, and this frame renders nothing.
 * It composes no slot props, so the registration casts it into the composed-props seat.
 */
const EmptyFrame = Html.component({
  name: 'BrandPluginTestFrame', model: Schema.Struct({}), message: Schema.Struct({}),
}).make({ init: () => ({}), update: {}, view: h => h.el('div') })

/** One directly mounted native component: where it renders, its prop updates, and its unmount. */
interface NativeMount {
  readonly container: HTMLElement
  setProps(props: object): void
  dispose(): void
}

/**
 * Mount one native component with the renderer's own Scope and AtomRegistry. The shared test runtime's
 * `mountComponent` is not a dependency of this package, and importing it undeclared fails the workspace
 * dependency gate, so this copy keeps the same mount.
 * @param component - native component definition.
 * @param props - its data props.
 * @returns the live mount.
 */
function mount(component: unknown, props: object): NativeMount {
  const container = document.body.appendChild(document.createElement('div'))
  const scope = Scope.makeUnsafe()
  const registry = AtomRegistry.make()
  let root!: { setProps(props: object): void }
  const program = Effect.gen(function*() {
    root = yield* BrowserHost.mountEffect(component as never, props as never, container, { head: false, key: 'brand-plugin' })
      .pipe(Effect.provideService(AtomRegistry.AtomRegistry, registry))
    return undefined
  }) as Effect.Effect<void, never, Scope.Scope>
  Effect.runSync(Effect.provideService(program, Scope.Scope, scope))
  return {
    container,
    setProps: (next) => { root.setProps(next) },
    dispose: () => {
      Effect.runSync(Scope.close(scope, Exit.void))
      registry.dispose()
    },
  }
}

/** Let the renderer flush its commands. */
function settle(): Promise<void> {
  return new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
}

async function bench(declare = true) {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  // The plugin injects `theme` because the whale reads the `useTheme` standard prop that service's owner publishes.
  ctx.provide('theme', {} as never)
  const slots = ctx.get('slots') as SlotRegistry
  const declareHoles = () => slots.register({
    name: 'root',
    children: Object.fromEntries([...HOLES, HERO_HOLE].map(name => [name, {
      kind: name === 'conversation.hero.frame' ? 'hoc' : 'single',
      scope: 'root',
    }])),
  } as never, EmptyFrame as never)
  const disposeHoles = declare ? declareHoles() : undefined
  return { ctx, slots, declareHoles, disposeHoles }
}

describe('official browser-brand plugin', () => {
  it('keeps the host Loader entry inert', () => {
    expect(hostApply).not.toThrow()
  })

  it('declares the slot registry and the theme owner of the useTheme prop', () => {
    expect(inject).toEqual(['slots', 'theme'])
  })

  it('keeps local sidebar branding and provides the same blank-home feedback', async () => {
    vi.stubEnv('DSH_CLIENT_BUILD_PROFILE', 'local')
    const subject = await bench()
    await subject.ctx.plugin({ inject: [...inject], apply }).await()
    expect(subject.slots.entries('sidebar.brand.mark')).toHaveLength(0)
    expect(subject.slots.entries('sidebar.brand.name')).toHaveLength(0)
    expect(subject.slots.entries('conversation.hero.frame')).toHaveLength(1)
  })

  it('fills declarations before or after apply and removes every occupant on teardown', async () => {
    vi.stubEnv('DSH_CLIENT_BUILD_PROFILE', 'official')
    const before = await bench()
    const fiber = before.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    for (const hole of HOLES) expect(before.slots.entries(hole)).toHaveLength(1)

    before.disposeHoles?.()
    for (const hole of HOLES) expect(before.slots.entries(hole)).toHaveLength(0)
    before.declareHoles()
    await Promise.resolve()
    for (const hole of HOLES) expect(before.slots.entries(hole)).toHaveLength(1)

    await fiber.dispose()
    for (const hole of HOLES) expect(before.slots.entries(hole)).toHaveLength(0)

    const after = await bench(false)
    await after.ctx.plugin({ inject: [...inject], apply }).await()
    for (const hole of HOLES) expect(after.slots.entries(hole)).toHaveLength(0)
    after.declareHoles()
    await Promise.resolve()
    for (const hole of HOLES) expect(after.slots.entries(hole)).toHaveLength(1)
  })

  it('leaves the conversation hero on its declaring fallback even in official builds', async () => {
    vi.stubEnv('DSH_CLIENT_BUILD_PROFILE', 'official')
    const subject = await bench()
    await subject.ctx.plugin({ inject: [...inject], apply }).await()
    expect(subject.slots.entries(HERO_HOLE)).toHaveLength(0)
  })

  it('registers the whale as a self-contained frame layer without replacing the hero mark', async () => {
    vi.stubEnv('DSH_CLIENT_BUILD_PROFILE', 'official')
    const subject = await bench()
    const fiber = subject.ctx.plugin({ inject: [...inject], apply })
    try {
      await fiber.await()
      const [entry] = subject.slots.entries('conversation.hero.frame')
      expect(entry?.options.id).toBe('pixel-whale')
      expect(entry?.inject).toBeUndefined()
      expect(subject.slots.entries(HERO_HOLE)).toHaveLength(0)
    } finally {
      await fiber.dispose()
    }
  })

  it('renders the official name independently from both requested mark sizes', async () => {
    const name = mount(OfficialBrandName, {})
    await settle()
    expect(name.container.querySelector('svg')?.getAttribute('viewBox')).toBe('26 0 156 24')

    const mark = mount(OfficialBrandMark, { size: 34 })
    await settle()
    expect(mark.container.querySelector('svg')?.getAttribute('width')).toBe('34')
    mark.setProps({ size: 24 })
    await settle()
    expect(mark.container.querySelector('svg')?.getAttribute('width')).toBe('24')
    name.dispose()
    mark.dispose()
  })
})
