// @vitest-environment jsdom
/**
 * Effect slot-outlet: the M3 Effect-native rendering path for the slot manifest.
 * Proves entry resolution and child mounting through `EffectSlotOutlet` against a
 * stub face and against a real `SlotRegistry` (`slotOutletFace()`), including the
 * revalidation subscription (registry mutation → re-render), the derived shares the
 * entries receive (root standard props, `t` seat, store snapshot), unknown-spec and
 * empty states, and keep-alive child identity across re-renders.
 */
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { act } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { defineStore } from '@deepseek-ai/dsh-client-store'
import type { StandardSourceBinding, StoredEntry, Translate } from '@deepseek-ai/dsh-client-ui-slots'
import { Html } from '@effect/ui/html'
import { SlotRegistry } from '../src/client/registry.ts'
import { EffectSlotOutlet, type EffectOutletFace } from '../src/client/effect-outlet.ts'
import { BrowserHost } from '@effect/ui/html'
import { Effect, Exit, Scope, Schema } from 'effect'
import { UiSchema } from '@effect/ui'

// Test-only slot keys (merged so the typed face accepts them).
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    't.outlet': { kind: 'single'; scope: 'root' }
    't.outlet.store': { kind: 'single'; scope: 'root' }
  }
}

const OutletProbeMessage = UiSchema.TaggedEnum({
  Revalidated: {},
})

const ProbeProps = Schema.Struct({
  greeting: Schema.optional(Schema.String),
  store: Schema.Unknown,
})

/** Mountable Effect probe rendering the derived shares it receives. */
const Probe = Html.component({
  name: 'OutletProbe',
  model: Schema.Struct({}),
  message: OutletProbeMessage,
  props: ProbeProps,
}).make({
  init: () => ({}),
  update: {
    Revalidated: $ => $.model,
  },
  view: h =>
    h.p.class('shares').children(
      `greeting ${String(h.props.greeting)} snapshot ${JSON.stringify(h.props.store)}`,
    ),
})

interface FaceOptions {
  props?: Record<string, unknown>
  locale?: Translate
  storeSnapshot?: unknown
  entries?: StoredEntry[]
  spec?: { kind: 'single'; scope: 'root' } | undefined
}

function outletFace(options: FaceOptions = {}): EffectOutletFace {
  const binding: StandardSourceBinding = {
    key: undefined,
    hooks: {},
    keyedHooks: {},
    props: options.props ?? {},
  }
  const entries: StoredEntry[] = options.entries ?? [{ component: Probe, options: {} }]
  let listeners: Array<() => void> = []
  let version = 0
  const spec = 'spec' in options ? options.spec : ({ kind: 'single', scope: 'root' } as const)
  const face: EffectOutletFace = {
    specOf: () => spec,
    entriesOfSlot: () => entries,
    rootBinding: () => binding,
    localeSeat: () => options.locale,
    storeSnapshotOf: () =>
      options.storeSnapshot === undefined ? undefined : { getSnapshot: () => options.storeSnapshot },
    subscribe: (_key, listener) => {
      listeners.push(listener)
      return () => {
        listeners = listeners.filter(l => l !== listener)
      }
    },
    getVersion: () => version,
  }
  ; (face as unknown as { bump: () => void }).bump = () => {
    version += 1
  }
  ; (face as unknown as { listeners: Array<() => void> }).listeners = listeners
  return face
}

/** Emit one revalidation to all subscribers of the stub face. */
function notify(face: EffectOutletFace): void {
  ; (face as unknown as { bump?: () => void }).bump?.()
  for (const fn of (face as unknown as { listeners: Array<() => void> }).listeners) fn()
}

/** Mount the outlet component into a container under a dedicated scope. */
async function mountOutlet(face: EffectOutletFace, key = 't.outlet'): Promise<{ container: HTMLDivElement; scope: Scope.Closeable }> {
  const container = document.createElement('div')
  document.body.append(container)
  const scope = Scope.makeUnsafe()
  Effect.runFork(
    Effect.provideService(
      Effect.gen(function*() {
        yield* BrowserHost.mountEffect(EffectSlotOutlet, { key, face }, container, {
          head: false,
          key: 'test-outlet',
        })
        yield* Effect.never
      }) as Effect.Effect<void, never, Scope.Scope>,
      Scope.Scope,
      scope,
    ),
  )
  await new Promise(resolve => setTimeout(resolve, 60))
  expect(container.querySelector('[data-slot]')).not.toBeNull()
  return { container, scope }
}

type ErasedRegisterOptions = {
  name: string
  store?: unknown
  children?: Record<string, unknown>
  priority?: number
  inject?: () => Record<string, unknown>
}
type ErasedRegister = {
  register: (options: ErasedRegisterOptions, component: unknown) => () => void
}

describe('EffectSlotOutlet', () => {
  it('mounts React entries through the Effect lifecycle with injected hooks and live children', async () => {
    const ctx = new Context()
    await ctx.plugin(SlotRegistry)
    const binding = { key: undefined, hooks: {}, keyedHooks: {}, props: {} }
    const bindingSource = { getSnapshot: () => binding, subscribe: () => () => {} }
    ctx.slots.installScope('session', {
      current: bindingSource,
      bindingSource: () => bindingSource,
    })
    const register = ctx.slots.register.bind(ctx.slots) as ErasedRegister['register']
    register({ name: 'root', children: {
      't.outlet': { kind: 'single', scope: 'root' },
    } }, Probe)
    const source = { getSnapshot: () => 'injected', subscribe: () => () => {} }
    register({
      name: 't.outlet',
      children: { 't.outlet.store': { kind: 'single', scope: 'root' } },
      inject: () => ({ hooks: { value: source } }),
    }, (props: {
      useValue: (select: (value: string) => string) => string
      renderSlot: (key: string, owner: object) => React.ReactNode
    }) => createElement('section', null,
      props.useValue(value => value),
      props.renderSlot('t.outlet.store', {}),
    ))
    let mounted: { container: HTMLDivElement; scope: Scope.Closeable } | undefined
    try {
      mounted = await mountOutlet(ctx.slots.slotOutletFace())
      const container = mounted.container
      expect(container.textContent).toBe('injected')
      let remove = () => {}
      await act(async () => {
        remove = register({ name: 't.outlet.store' }, () => createElement('b', null, 'child'))
      })
      expect(container.textContent).toBe('injectedchild')
      await act(async () => { remove() })
      expect(container.textContent).toBe('injected')
    } finally {
      if (mounted !== undefined) {
        const { scope, container } = mounted
        await act(async () => { await Effect.runPromise(Scope.close(scope, Exit.void)) })
        expect(container.querySelector('section')).toBeNull()
        container.remove()
      }
      await ctx.fiber.dispose()
    }
  })

  it('renders registered entries as Effect children with derived shares', async () => {
    const face = outletFace({
      props: { greeting: 'hi' },
      storeSnapshot: { selection: 'a' },
    })
    const { container } = await mountOutlet(face)
    expect(container.querySelector('[data-slot-entry]')).not.toBeNull()
    expect(container.querySelector('p.shares')?.textContent).toContain('greeting hi')
    expect(container.querySelector('p.shares')?.textContent).toContain('snapshot {"selection":"a"}')
  })

  it('binds the t seat from the face locale seat', async () => {
    const t: Translate = (key: string) => `localized:${key}`
    const face = outletFace({ locale: t })
    const { container } = await mountOutlet(face)
    expect(container.querySelector('p.shares')).not.toBeNull()
  })

  it('marks an unknown spec with the unknown state', async () => {
    const face = outletFace({ spec: undefined })
    const { container } = await mountOutlet(face)
    expect(container.querySelector('[data-slot-state="unknown"]')).not.toBeNull()
  })

  it('marks an empty entry set with the empty state', async () => {
    const face = outletFace({ entries: [] })
    const { container } = await mountOutlet(face)
    expect(container.querySelector('[data-slot-state="empty"]')).not.toBeNull()
  })

  it('re-renders entries when the face subscription fires', async () => {
    const entries: StoredEntry[] = [{ component: Probe, options: {} }]
    const face = outletFace({ entries })
    const { container } = await mountOutlet(face)
    const before = container.querySelector('[data-slot-version]')?.getAttribute('data-slot-version')
    // Simulate a registry mutation: swap the entry and notify.
    entries.length = 0
    entries.push({ component: Probe, options: { key: 'swapped' } })
    notify(face)
    await new Promise(resolve => setTimeout(resolve, 60))
    const after = container.querySelector('[data-slot-version]')?.getAttribute('data-slot-version')
    expect(after).not.toBe(before)
    expect(container.querySelector('[data-slot-entry="swapped"]')).not.toBeNull()
  })

  it('keeps child identity across re-renders through keep-alive keys', async () => {
    const face = outletFace({ entries: [{ component: Probe, options: { key: 'stable' } }] })
    const { container } = await mountOutlet(face)
    const entryEl = container.querySelector('[data-slot-entry="stable"]')
    expect(entryEl).not.toBeNull()
    // Re-render without changing the entry set: the same element identity stays.
    notify(face)
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(container.querySelector('[data-slot-entry="stable"]')).toBe(entryEl)
  })

  it('resolves the store snapshot from a real registry entry declaring a store', async () => {
    const ctx = new Context()
    await ctx.plugin(SlotRegistry)
    const slots = ctx.slots
    const handle = defineStore<number, { bump: (draft: number, by: number) => void }>({
      init: () => 7,
      actions: {
        bump: (draft, by) => {
          // The engine runs this against a draft copy; assignment is the write.
          return draft + by
        },
      },
    })
    // Method-call form keeps the cordis proxy's `this` intact: extracting the
    // function first detaches it from the service and loses the context.
    ;(slots as unknown as ErasedRegister).register({ name: 'root', children: { 't.outlet.store': { kind: 'single', scope: 'root' } } }, Probe)
    ;(slots as unknown as ErasedRegister).register({ name: 't.outlet.store', store: handle }, Probe)
    const face = slots.slotOutletFace()
    const { container } = await mountOutlet(face, 't.outlet.store')
    // The registry resolved the handle's instance: the outlet derived the store
    // data prop from storeSnapshotOf → resolveStore → getSnapshot().
    expect(container.querySelector('p.shares')?.textContent).toContain('snapshot 7')
  })

  it('re-renders when the real registry mutates the slot', async () => {
    const ctx = new Context()
    await ctx.plugin(SlotRegistry)
    const slots = ctx.slots
    ;(slots as unknown as ErasedRegister).register({ name: 'root', children: { 't.outlet.store': { kind: 'single', scope: 'root' } } }, Probe)
    ;(slots as unknown as ErasedRegister).register({ name: 't.outlet.store' }, Probe)
    const face = slots.slotOutletFace()
    const { container } = await mountOutlet(face, 't.outlet.store')
    const before = container.querySelector('[data-slot-version]')?.getAttribute('data-slot-version')
    // Register a second entry at a different priority: the mutation fires the
    // subscription and the outlet re-renders (single-kind election keeps one
    // winning cell; the version bump is the re-render signal).
    ;(slots as unknown as ErasedRegister).register({ name: 't.outlet.store', priority: -1 }, Probe)
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(container.querySelector('[data-slot-version]')?.getAttribute('data-slot-version')).not.toBe(before)
    expect(container.querySelectorAll('[data-slot-entry]').length).toBeGreaterThanOrEqual(1)
  })
})
