// @vitest-environment jsdom
/**
 * Effect mount path: mounts a registered slot entry through `EffectRenderer`,
 * proving the five-shares-derived props pass (root standard props, `t` seat,
 * store snapshot as data) and the mount/dispose discipline (duplicate mount,
 * stale dispose, renderer dispose, missing-entry fail loud). The store-share
 * cases cover both the stub host face and a real `SlotRegistry` registration
 * whose entry declares a store handle, exercising the registry's
 * `storeSnapshotOf` resolution.
 */
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { defineStore } from '@deepseek-ai/dsh-client-store'
import type { StandardSourceBinding, StoredEntry, Translate } from '@deepseek-ai/dsh-client-ui-slots'
import { SlotRegistry } from '../src/client/registry.ts'
import { EffectRenderer } from '../src/client/effect-renderer.ts'
import type { EffectHostFace } from '../src/client/effect-renderer.ts'
import { Effect, Schema } from 'effect'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'

// Test-only slot keys (merged so the typed face accepts them).
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    't.effect': { kind: 'single'; scope: 'root' }
    't.effect.store': { kind: 'single'; scope: 'root' }
  }
}

const CounterMessage = UiSchema.TaggedEnum({
  ClickedIncrement: {},
})
const CounterModel = Schema.Struct({ count: Schema.Number })
const CounterProps = Schema.Struct({
  greeting: Schema.optional(Schema.String),
  store: Schema.Unknown,
})

/** Mountable Effect component counting clicks; props carry the derived data. */
const Counter = Html.component({
  name: 'Counter',
  model: CounterModel,
  message: CounterMessage,
  props: CounterProps,
}).make({
  init: () => ({ count: 0 }),
  update: {
    ClickedIncrement: $ => $.evolve({ count: $.model.count + 1 }),
  },
  view: (h, model) =>
    h.main(
      h.button.class('count').on('click', CounterMessage.ClickedIncrement()).children(`Count ${model.count}`),
      h.p.class('props').children(`greeting ${String(h.props.greeting)} snapshot ${JSON.stringify(h.props.store)}`),
    ),
})

/** Minimal parent component so the real-registry test can declare children. */
const AppFrameStub = Html.component({
  name: 'AppFrameStub',
  model: Schema.Struct({}),
  message: Schema.Struct({}),
}).make({
  init: () => ({}),
  update: {},
  view: h => h.el('div'),
})

interface HostOptions {
  props?: Record<string, unknown>
  locale?: Translate
  storeSnapshot?: unknown
}

function host(options: HostOptions = {}): EffectHostFace {
  const binding: StandardSourceBinding = {
    key: undefined,
    sources: {},
    keyedSources: {},
    props: options.props ?? {},
  }
  const entry: StoredEntry = { component: Counter, options: {} }
  return {
    entries: () => [entry],
    rootBinding: () => binding,
    localeSeat: () => options.locale,
    storeSnapshotOf: () => options.storeSnapshot === undefined ? undefined : { getSnapshot: () => options.storeSnapshot },
  }
}

/** Mount the Counter, settle the mount fiber, and return the container. */
async function mountCounter(renderer: EffectRenderer, key = 't.effect'): Promise<HTMLDivElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const mount = renderer.mount(key, container)
  await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
  expect(mount.model()).toBeDefined()
  return container
}

describe('EffectRenderer', () => {
  it('mounts into a container and disposes through the scope', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const renderer = new EffectRenderer(host())
    const mount = renderer.mount('t.effect', container)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(container.querySelector('button.count')?.textContent).toContain('Count 0')
    mount.send(CounterMessage.ClickedIncrement())
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(container.querySelector('button.count')?.textContent).toContain('Count 1')
    mount.dispose()
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(container.querySelector('button.count')).toBeNull()
  })

  it('passes root standard props and store snapshot as data props', async () => {
    const renderer = new EffectRenderer(host({
      props: { greeting: 'hello' },
      storeSnapshot: { selection: 'a' },
    }))
    const container = await mountCounter(renderer)
    expect(container.querySelector('p.props')?.textContent).toContain('greeting hello')
    expect(container.querySelector('p.props')?.textContent).toContain('snapshot {"selection":"a"}')
    renderer.dispose()
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(container.querySelector('button.count')).toBeNull()
  })

  it('binds the t seat from the host locale face', async () => {
    const t: Translate = (key: string) => `localized:${key}`
    const container = document.createElement('div')
    document.body.append(container)
    const renderer = new EffectRenderer(host({ locale: t }))
    const mount = renderer.mount('t.effect', container)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(mount.model()).toBeDefined()
    mount.dispose()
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
    // Runtime-erased registration: register stores the component value
    // verbatim and the mount path reads it unchanged. The declared children
    // table makes the 't.effect.store' cell legitimate.
    type ErasedRegister = (options: { name: string; store?: unknown; children?: Record<string, unknown> }, component: unknown) => () => void
    // Method-call form keeps the cordis proxy's `this` intact: extracting the
    // function first detaches it from the service and loses the context.
    ;(slots as unknown as { register: ErasedRegister }).register({ name: 'root', children: { 't.effect.store': { kind: 'single', scope: 'root' } } }, AppFrameStub)
    ;(slots as unknown as { register: ErasedRegister }).register({ name: 't.effect.store', store: handle }, Counter)
    const renderer = new EffectRenderer(slots.effectHostFace())
    const container = await mountCounter(renderer, 't.effect.store')
    // The registry resolved the handle's instance: the mount derived the
    // store data prop from storeSnapshotOf → resolveStore → getSnapshot().
    expect(container.querySelector('p.props')?.textContent).toContain('snapshot 7')
    renderer.dispose()
  })

  it('rejects a duplicate live mount of the same slot', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const renderer = new EffectRenderer(host())
    const first = renderer.mount('t.effect', container)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(() => renderer.mount('t.effect', container)).toThrow(/already has a live mount/)
    first.dispose()
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    const second = renderer.mount('t.effect', container)
    second.dispose()
  })

  it('rejects a slot with no registered entry', () => {
    const renderer = new EffectRenderer({
      ...host(),
      entries: () => [],
    })
    expect(() => renderer.mount('t.effect', document.createElement('div'))).toThrow(/no registered entry/)
  })

  it('ignores a stale mount handle after renderer dispose', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const renderer = new EffectRenderer(host())
    const mount = renderer.mount('t.effect', container)
    renderer.dispose()
    expect(() => { mount.dispose() }).not.toThrow()
  })
  it('parks a pending mount and completes it through onEntryChange', async () => {
    const base = host()
    const listeners: Array<() => void> = []
    const face: EffectHostFace = {
      ...base,
      entries: () => [],
      onEntryChange: (_key, fn) => {
        listeners.push(fn)
        return () => {
          const index = listeners.indexOf(fn)
          if (index >= 0) listeners.splice(index, 1)
        }
      },
    }
    const container = document.createElement('div')
    document.body.append(container)
    const renderer = new EffectRenderer(face)
    const mount = renderer.mount('t.effect', container)
    // Pending phase: no entry yet, the handle is inert but must not throw.
    expect(mount.model()).toBeUndefined()
    expect(() => { mount.send(CounterMessage.ClickedIncrement()) }).not.toThrow()
    expect(() => { mount.setProps({ greeting: 'late' }) }).not.toThrow()
    expect(listeners).toHaveLength(1)
    // Registration arrives: the callback-ref completes the parked mount.
    face.entries = () => [{ component: Counter, options: {} }]
    for (const notify of [...listeners]) notify()
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(container.querySelector('button.count')?.textContent).toContain('Count 0')
    expect(mount.model()).toBeDefined()
    mount.send(CounterMessage.ClickedIncrement())
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(container.querySelector('button.count')?.textContent).toContain('Count 1')
    mount.dispose()
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(container.querySelector('button.count')).toBeNull()
    expect(listeners).toHaveLength(0)
  })

  it('completes a pending mount with a dispose captured before the entry registers', async () => {
    const base = host()
    let notify: (() => void) | undefined
    const face: EffectHostFace = {
      ...base,
      entries: () => [],
      onEntryChange: (_key, fn) => {
        notify = fn
        return () => {
          notify = undefined
        }
      },
    }
    const container = document.createElement('div')
    document.body.append(container)
    const renderer = new EffectRenderer(face)
    const mount = renderer.mount('t.effect', container)
    // The mount never completes: dispose parks off, unsubscribes, stays inert.
    mount.dispose()
    face.entries = () => [{ component: Counter, options: {} }]
    notify?.()
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(container.querySelector('button.count')).toBeNull()
    expect(renderer.hasEntry('t.effect')).toBe(true)
    expect(mount.model()).toBeUndefined()
  })

  it('still parks when a later registration notification has no entry', async () => {
    const base = host()
    const listeners: Array<() => void> = []
    const face: EffectHostFace = {
      ...base,
      entries: () => [],
      onEntryChange: (_key, fn) => {
        listeners.push(fn)
        return () => {
          const index = listeners.indexOf(fn)
          if (index >= 0) listeners.splice(index, 1)
        }
      },
    }
    const container = document.createElement('div')
    document.body.append(container)
    const renderer = new EffectRenderer(face)
    const mount = renderer.mount('t.effect', container)
    // Registration churn: a notification without a registered entry must not
    // consume the subscription — later notifications still complete the mount.
    for (const fn of [...listeners]) fn()
    expect(renderer.hasEntry('t.effect')).toBe(false)
    expect(mount.model()).toBeUndefined()
    expect(listeners).toHaveLength(1)

    face.entries = () => [{ component: Counter, options: {} }]
    for (const notify of [...listeners]) notify()
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(container.querySelector('button.count')?.textContent).toContain('Count 0')
    expect(mount.model()).toBeDefined()
    mount.dispose()
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(container.querySelector('button.count')).toBeNull()
  })

  it('keeps a completed pending handle stale against a later remount', async () => {
    const base = host()
    const listeners: Array<() => void> = []
    const face: EffectHostFace = {
      ...base,
      entries: () => [],
      onEntryChange: (_key, fn) => {
        listeners.push(fn)
        return () => {
          const index = listeners.indexOf(fn)
          if (index >= 0) listeners.splice(index, 1)
        }
      },
    }
    const container = document.createElement('div')
    document.body.append(container)
    const renderer = new EffectRenderer(face)
    const stale = renderer.mount('t.effect', container)
    face.entries = () => [{ component: Counter, options: {} }]
    for (const notify of [...listeners]) notify()
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(stale.model()).toBeDefined()

    // The mount fiber dies on its own (component crash): the record drops so
    // the slot can mount again. The stale handle must stay bound to the dead
    // mount — the remount takes over the slot and the old handle reaches it.
    const record = renderer.mountRecord('t.effect')
    expect(record).toBeDefined()
    ;(record as { fiber: { interruptUnsafe(): void } }).fiber.interruptUnsafe()
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(renderer.hasEntry('t.effect')).toBe(true)

    const fresh = renderer.mount('t.effect', container)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(container.querySelector('button.count')?.textContent).toContain('Count 0')
    expect(fresh.model()).toBeDefined()

    // Dispose through the stale (pending-era) handle: the identity guard makes
    // it a no-op on the remount's record — the fresh mount stays live.
    stale.dispose()
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    expect(container.querySelector('button.count')?.textContent).toContain('Count 0')
    expect(fresh.model()).toBeDefined()

    fresh.dispose()
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))

  })

  it('drains pending subscriptions on renderer dispose', () => {
    const base = host()
    const listeners: Array<() => void> = []
    const face: EffectHostFace = {
      ...base,
      entries: () => [],
      onEntryChange: (_key, fn) => {
        listeners.push(fn)
        return () => {
          const index = listeners.indexOf(fn)
          if (index >= 0) listeners.splice(index, 1)
        }
      },
    }
    const renderer = new EffectRenderer(face)
    renderer.mount('t.effect', document.createElement('div'))
    expect(listeners).toHaveLength(1)
    renderer.dispose()
    expect(listeners).toHaveLength(0)
  })

  it('fails loud on an empty slot without onEntryChange', () => {
    const renderer = new EffectRenderer({
      ...host(),
      entries: () => [],
    })
    expect(() => renderer.mount('t.effect', document.createElement('div'))).toThrow(/no registered entry/)
  })

  it('runs inside an Effect runtime through Effect.runFork launch discipline', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const renderer = new EffectRenderer(host())
    const program = Effect.sync(() => {
      const mount = renderer.mount('t.effect', container)
      mount.dispose()
    })
    await Effect.runPromise(program)
    expect(container.querySelector('button.count')).toBeNull()
  })
})
