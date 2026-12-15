// @vitest-environment jsdom
/**
 * Native slot outlet: entry resolution, per-kind dispatch, derived shares,
 * locale and store seats, error supervision, authorization, and live registry
 * mutations.
 */
import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { atomRead, defineStore } from '@deepseek-ai/dsh-client-store'
import {
  SlotOwnershipError, StaleAuthorizationError,
  type StandardSourceBinding, type Translate,
} from '@deepseek-ai/dsh-client-ui-slots'
import { BrowserHost, Html } from '@effect/ui/html'
import { Effect, Exit, Schema, Scope } from 'effect'
import { Atom, AtomRegistry } from 'effect/reactivity'
import { UiSchema } from '@effect/ui'
import { SlotRegistry } from '../src/client/registry.ts'
import { SlotOutlet, type NativeSlots } from '../src/client/scoped-slots.ts'
import { componentProps } from '../src/client/props.ts'

// Test-only slot keys (merged so the typed face accepts them).
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    't.outlet': { kind: 'single'; scope: 'root' }
    't.outlet.store': { kind: 'single'; scope: 'root' }
    't.outlet.list': { kind: 'list'; scope: 'root' }
    't.outlet.keyed': { kind: 'keyed'; scope: 'root' }
  }
}

const Empty = Schema.Struct({})
const Never = UiSchema.TaggedEnum({})
const StoreValue = atomRead('OutletStoreValue', (value: number) => value)
const zero = Atom.make(0)

interface ProbeProps {
  readonly greeting?: string
  readonly store?: Atom.Atom<number>
  readonly t?: Translate
}

/** Mountable probe rendering the derived shares it receives. */
const Probe = Html.component({
  name: 'OutletProbe',
  props: componentProps<ProbeProps>(),
  model: Empty,
  message: Never,
  reads: { value: { owner: StoreValue, select: (_model, props) => props.store ?? zero } },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.p.class('shares').children(
    `greeting ${String(h.props.greeting)} snapshot ${String(h.reads.value)} localized ${String(h.props.t?.('k'))}`,
  ),
})

const PlainProbe = Html.component({
  name: 'OutletPlainProbe',
  props: componentProps<{ label?: string }>(),
  model: Empty,
  message: Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.b.class('label').children(String(h.props.label ?? '')),
})

const CRASH = Html.component({
  name: 'OutletCrashProbe',
  props: componentProps<{ label?: string }>(),
  model: Empty,
  message: Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: () => { throw new Error('entry boom') },
})

const C = Html.component({ name: 'SlotC', props: componentProps<object>(), model: Empty, message: Never })
  .make({ init: () => ({}), update: $ => $.model, view: h => h.el('div') })

type ErasedRegisterOptions = {
  name: string
  store?: unknown
  children?: Record<string, unknown>
  locale?: string
  priority?: number
  order?: number
  id?: string
  key?: string
}
type ErasedRegister = {
  register: (options: ErasedRegisterOptions, component: unknown) => () => void
}

async function boot(): Promise<{ ctx: Context; slots: SlotRegistry; runtime: NativeSlots; register: ErasedRegister['register'] }> {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry)
  return { ctx, slots: ctx.slots, runtime: ctx.slots.nativeSlots(), register: ctx.slots.register.bind(ctx.slots) }
}

/** Mount one native outlet into a container under a dedicated scope. */
async function mountSlot(
  runtime: NativeSlots,
  key: string,
  options?: {
    owner?: object
    renderOptions?: Record<string, unknown>
    inherited?: StandardSourceBinding
    container?: HTMLDivElement
  },
): Promise<{ container: HTMLDivElement; scope: Scope.Closeable }> {
  const container = options?.container ?? document.createElement('div')
  if (options?.container === undefined) document.body.append(container)
  const scope = Scope.makeUnsafe()
  const props: Record<string, unknown> = { runtime, key, owner: options?.owner ?? {} }
  if (options?.renderOptions !== undefined) props.options = options.renderOptions
  if (options?.inherited !== undefined) {
    const binding = options.inherited
    props.inherited = { getSnapshot: () => binding, subscribe: () => () => {} }
  }
  Effect.runFork(
    Effect.provideService(
      Effect.gen(function*() {
        const readers = yield* Effect.acquireRelease(
          Effect.sync(() => AtomRegistry.make()),
          registry => Effect.sync(() =>{  registry.dispose() }),
        )
        yield* BrowserHost.mountEffect(SlotOutlet, props as never, container, { head: false, key: 'test-outlet' })
          .pipe(Effect.provideService(AtomRegistry.AtomRegistry, readers))
        yield* Effect.never
      }),
      Scope.Scope,
      scope,
    ),
  )
  await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 60))
  return { container, scope }
}

async function close(scope: Scope.Closeable): Promise<void> {
  await Effect.runPromise(Scope.close(scope, Exit.void))
}

describe('SlotOutlet', () => {
  it('renders registered entries with derived plain, locale, and store shares', async () => {
    const { slots, runtime, register } = await boot()
    const handle = defineStore<number, { bump: (draft: number, by: number) => void }>({
      init: () => 7,
      actions: { bump: (draft, by) => draft + by },
    })
    const locale = {
      getSnapshot: () => ({ revision: 0 }),
      subscribe: () => () => {},
      bind: (_ns: string): Translate => key => `localized:${key}`,
    }
    slots.installLocale(locale)
    register({ name: 'root', children: { 't.outlet': { kind: 'single', scope: 'root' } } }, C)
    register({ name: 't.outlet', store: handle, locale: 'test' }, Probe)
    const { container, scope } = await mountSlot(runtime, 't.outlet', { owner: { greeting: 'hi' } })
    try {
      const text = container.querySelector('p.shares')?.textContent ?? ''
      expect(text).toContain('greeting hi')
      expect(text).toContain('snapshot 7')
      expect(text).toContain('localized:k')
    } finally {
      await close(scope)
      container.remove()
    }
  })

  it('renders an empty anchor for an unknown spec', async () => {
    const { runtime } = await boot()
    const { container, scope } = await mountSlot(runtime, 't.outlet')
    try {
      expect(container.querySelector('[data-slot="t.outlet"]')?.textContent).toBe('')
    } finally {
      await close(scope)
      container.remove()
    }
  })

  it('renders an empty anchor for a declared slot with no entries', async () => {
    const { register, runtime } = await boot()
    register({ name: 'root', children: { 't.outlet': { kind: 'single', scope: 'root' } } }, C)
    const { container, scope } = await mountSlot(runtime, 't.outlet')
    try {
      expect(container.querySelector('[data-slot]')).not.toBeNull()
      expect(container.querySelector('[data-slot-entry]')).toBeNull()
    } finally {
      await close(scope)
      container.remove()
    }
  })

  it('appears when an entry registers after mount and disappears on disposal', async () => {
    const { register, runtime } = await boot()
    register({ name: 'root', children: { 't.outlet': { kind: 'single', scope: 'root' } } }, C)
    const { container, scope } = await mountSlot(runtime, 't.outlet')
    try {
      expect(container.querySelector('b.label')).toBeNull()
      const dispose = register({ name: 't.outlet' }, PlainProbe)
      await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 60))
      expect(container.querySelector('b.label')).not.toBeNull()
      dispose()
      await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 60))
      expect(container.querySelector('b.label')).toBeNull()
    } finally {
      await close(scope)
      container.remove()
    }
  })

  it('orders list entries, honors only-filter, and dispatches keyed entries by entryKey', async () => {
    const { register, runtime } = await boot()
    register({ name: 'root', children: {
      't.outlet.list': { kind: 'list', scope: 'root' },
      't.outlet.keyed': { kind: 'keyed', scope: 'root' },
    } }, C)
    register({ name: 't.outlet.list', id: 'b', order: 2 }, PlainProbe)
    register({ name: 't.outlet.list', id: 'a', order: 1 }, Probe)
    register({ name: 't.outlet.keyed', key: 'goal' }, PlainProbe)
    const listContainer = document.createElement('div')
    document.body.append(listContainer)
    const listScope = (await mountSlot(runtime, 't.outlet.list', { container: listContainer })).scope
    const onlyContainer = document.createElement('div')
    document.body.append(onlyContainer)
    const onlyScope = (await mountSlot(runtime, 't.outlet.list', { container: onlyContainer, renderOptions: { only: 'b' } })).scope
    const keyedContainer = document.createElement('div')
    document.body.append(keyedContainer)
    const keyedScope = (await mountSlot(runtime, 't.outlet.keyed', { container: keyedContainer, renderOptions: { entryKey: 'goal' } })).scope
    try {
      expect(listContainer.querySelectorAll('p.shares, b.label')).toHaveLength(2)
      expect(listContainer.querySelectorAll('[data-slot-item]')).toHaveLength(0)
      expect(listContainer.querySelector('[data-slot="t.outlet.list"]')?.children).toHaveLength(2)
      expect(onlyContainer.querySelectorAll('p.shares, b.label')).toHaveLength(1)
      expect(keyedContainer.querySelectorAll('p.shares, b.label')).toHaveLength(1)
    } finally {
      await close(listScope)
      await close(onlyScope)
      await close(keyedScope)
      listContainer.remove()
      onlyContainer.remove()
      keyedContainer.remove()
    }
  })

  it('keeps the child element identity across registry mutations', async () => {
    const { register, runtime } = await boot()
    register({ name: 'root', children: { 't.outlet': { kind: 'single', scope: 'root' } } }, C)
    register({ name: 't.outlet' }, PlainProbe)
    const { container, scope } = await mountSlot(runtime, 't.outlet')
    try {
      const first = container.querySelector('b.label')
      expect(first).not.toBeNull()
      const dispose = register({ name: 't.outlet', priority: 1 }, PlainProbe)
      await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 60))
      expect(container.querySelector('b.label')).toBe(first)
      dispose()
    } finally {
      await close(scope)
      container.remove()
    }
  })

  it('isolates a crashing entry without collapsing its siblings', async () => {
    const { register, runtime } = await boot()
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    register({ name: 'root', children: { 't.outlet.list': { kind: 'list', scope: 'root' } } }, C)
    register({ name: 't.outlet.list', id: 'bad', order: 1 }, CRASH)
    register({ name: 't.outlet.list', id: 'ok', order: 2 }, PlainProbe)
    const { container, scope } = await mountSlot(runtime, 't.outlet.list')
    try {
      consoleError.mockRestore()
      expect(container.querySelector('b.label')).not.toBeNull()
    } finally {
      await close(scope)
      container.remove()
    }
  })

  it('resolves the store snapshot from a registry entry declaring a store and follows actions', async () => {
    const { register, runtime } = await boot()
    const handle = defineStore<{ n: number }, { bump: (draft: { n: number }, by: number) => void }>({
      init: () => ({ n: 1 }),
      actions: { bump: (draft, by) => { draft.n += by } },
    })
    const CountValue = atomRead('OutletCountValue', (value: { n: number }) => value.n)
    let bump: (by: number) => void = () => {}
    const ActionProbe = Html.component({
      name: 'OutletActionProbe',
      props: componentProps<{ store: Atom.Atom<{ n: number }>; actions?: { bump: (by: number) => void } }>(),
      model: Empty,
      message: Never,
      reads: { value: { owner: CountValue, select: (_model, props) => props.store } },
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: (h) => {
        bump = (value) =>{  h.props.actions!.bump(value) }
        return h.p.class('value').children(String(h.reads.value))
      },
    })
    register({ name: 'root', children: { 't.outlet': { kind: 'single', scope: 'root' } } }, C)
    register({ name: 't.outlet', store: handle }, ActionProbe)
    const { container, scope } = await mountSlot(runtime, 't.outlet')
    try {
      expect(container.querySelector('p.value')?.textContent).toBe('1')
      bump(4)
      await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 60))
      expect(container.querySelector('p.value')?.textContent).toBe('5')
    } finally {
      await close(scope)
      container.remove()
    }
  })
})

describe('slot authorization', () => {
  async function captureDispatch(): Promise<{
    dispatch: (key: string) => unknown
    container: HTMLDivElement
    closeAll: () => Promise<void>
    register: ErasedRegister['register']
  }> {
    const { register, runtime } = await boot()
    let captured: ((h: unknown, key: string, owner: object, options?: object) => unknown) | undefined
    const Captured = Html.component({
      name: 'OutletCaptureProbe',
      props: componentProps<{ renderSlot: (h: unknown, key: string, owner: object, options?: object) => unknown }>(),
      model: Empty,
      message: Never,
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: (h) => {
        captured = h.props.renderSlot
        return h.div.children(captured(h, 't.outlet', {}) as never)
      },
    })
    register({ name: 'root', children: { 't.outlet': { kind: 'single', scope: 'root' } } }, Captured)
    register({ name: 't.outlet' }, PlainProbe)
    const { container, scope } = await mountSlot(runtime, 'root')
    if (captured === undefined) throw new Error('renderSlot capability was not delivered')
    return {
      dispatch: key => captured!({}, key, {}),
      container,
      register,
      closeAll: async () => {
        await close(scope)
        container.remove()
      },
    }
  }

  it('throws SlotOwnershipError for an undeclared child key', async () => {
    const { dispatch, closeAll } = await captureDispatch()
    try {
      expect(() => dispatch('t.undeclared')).toThrow(SlotOwnershipError)
    } finally {
      await closeAll()
    }
  })

  it('throws StaleAuthorizationError after the dispatching registration is disposed', async () => {
    const { register, runtime } = await boot()
    let captured: ((h: unknown, key: string, owner: object, options?: object) => unknown) | undefined
    const Captured = Html.component({
      name: 'OutletStaleProbe',
      props: componentProps<{ renderSlot: (h: unknown, key: string, owner: object, options?: object) => unknown }>(),
      model: Empty,
      message: Never,
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: (h) => {
        captured = h.props.renderSlot
        return h.div
      },
    })
    const disposeRoot = register({ name: 'root', children: { 't.outlet': { kind: 'single', scope: 'root' } } }, Captured)
    register({ name: 't.outlet' }, PlainProbe)
    const { container, scope } = await mountSlot(runtime, 'root')
    try {
      disposeRoot()
      expect(() => captured!({}, 't.outlet', {})).toThrow(StaleAuthorizationError)
    } finally {
      await close(scope)
      container.remove()
    }
  })

  it('passes root owner props into the root component', async () => {
    const { register, runtime } = await boot()
    const OwnerProbe = Html.component({
      name: 'OutletOwnerProbe',
      props: componentProps<{ tag?: string }>(),
      model: Empty,
      message: Never,
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: h => h.b.class('owner').children(String(h.props.tag ?? '')),
    })
    register({ name: 'root' }, OwnerProbe)
    const { container, scope } = await mountSlot(runtime, 'root', { owner: { tag: 'OWNER' } })
    try {
      expect(container.querySelector('b.owner')?.textContent).toBe('OWNER')
    } finally {
      await close(scope)
      container.remove()
    }
  })
})
