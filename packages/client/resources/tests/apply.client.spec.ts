// @vitest-environment jsdom
/** The real slot registry publishes resource sources; native readers share their registry-owned lifetime. */
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { AtomRegistry } from 'effect/reactivity'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { apply, inject } from '../src/client/index.ts'
import { apply as hostApply } from '../src/index.ts'
import { ResourceRegistry } from '../src/client/resources.ts'
import type { ResourceProvider } from '../src/client/contract.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface ResourceProtocolMap {
    feed: string
  }
}

const A = 'dsh-resource://feed/one'

async function boot() {
  const ctx = new Context()
  const slots = ctx.plugin(SlotRegistry)
  await slots.await()
  let handle = ctx.plugin({ inject: [...inject], apply })
  await handle.await()
  const atoms = new SnapshotAtoms()
  const readers = AtomRegistry.make()
  onTestFinished(async () => {
    readers.dispose()
    await handle.dispose()
    await slots.dispose()
  })
  const binding = () => ctx.slots.slotOutletFace().rootBinding()
  const resource = (address = A) => {
    const source = binding().keyedSources.resource?.(address)
    expect(source).toBeDefined()
    return atoms.of(source!)
  }
  return {
    ctx, atoms, readers, binding, resource,
    dispose: () => handle.dispose(),
    remount: async () => {
      handle = ctx.plugin({ inject: [...inject], apply })
      await handle.await()
    },
  }
}

function provider() {
  let push: ((value: string) => void) | undefined
  let signal: AbortSignal | undefined
  const open = vi.fn<ResourceProvider<'feed'>['open']>((_address, context) => {
    signal = context.signal
    return {
      [Symbol.asyncIterator]: () => ({
        next: () => {
          const { promise, resolve } = Promise.withResolvers<IteratorResult<{ ok: true; value: string }>>()
          if (context.signal.aborted) {
            resolve({ done: true, value: undefined })
          } else {
            const abort = () => { resolve({ done: true, value: undefined }) }
            context.signal.addEventListener('abort', abort, { once: true })
            push = (value) => {
              context.signal.removeEventListener('abort', abort)
              resolve({ done: false, value: { ok: true, value } })
            }
          }
          return promise
        },
      }),
    }
  })
  return {
    protocol: 'feed' as const,
    open,
    push: (value: string) => { expect(push).toBeDefined(); push!(value) },
    signal: () => signal!,
  }
}

describe('client-resources native wiring', () => {
  it('keeps the host Loader entry inert', () => {
    expect(hostApply).not.toThrow()
  })

  it('publishes the shared resource source and follows provider arrival through a native atom', async () => {
    const rt = await boot()
    expect(rt.ctx.resources).toBeInstanceOf(ResourceRegistry)
    const atom = rt.resource()
    expect(atom).toBe(rt.atoms.of(rt.ctx.resources.source(A)))
    const release = rt.readers.mount(atom)
    expect(rt.readers.get(atom)).toMatchObject({ status: 'none', value: undefined })

    const feed = provider()
    rt.ctx.resources.register(feed)
    expect(rt.readers.get(atom)).toMatchObject({ status: 'loading' })
    expect(feed.open).toHaveBeenCalledExactlyOnceWith(A, { signal: feed.signal() })
    feed.push('v1')
    await expect.poll(() => rt.readers.get(atom)).toMatchObject({ status: 'live', value: 'v1' })
    expect(rt.readers.get(atom)).toBe(rt.ctx.resources.source(A).getSnapshot())
    release()
  })

  it('withdraws the service and keyed source on disposal and publishes a fresh service on remount', async () => {
    const rt = await boot()
    const source = rt.ctx.resources.source(A)
    const atom = rt.resource()
    rt.readers.mount(atom)
    const feed = provider()
    rt.ctx.resources.register(feed)
    await rt.dispose()
    expect(rt.ctx.get('resources')).toBeUndefined()
    expect(rt.binding().keyedSources.resource).toBeUndefined()
    expect(feed.signal().aborted).toBe(true)
    expect(rt.readers.get(atom)).toMatchObject({ status: 'none' })

    await rt.remount()
    expect(rt.ctx.resources).toBeInstanceOf(ResourceRegistry)
    expect(rt.ctx.resources.source(A)).not.toBe(source)
    expect(rt.resource()).not.toBe(atom)
  })

  it('shares one address across native reader registries and keeps its identity when root props change', async () => {
    const rt = await boot()
    const otherReaders = AtomRegistry.make()
    onTestFinished(() => { otherReaders.dispose() })
    const feed = provider()
    rt.ctx.resources.register(feed)
    const source = rt.ctx.resources.source(A)
    const atom = rt.resource()
    const first = rt.readers.mount(atom)
    const second = rt.readers.mount(rt.resource())
    otherReaders.mount(rt.resource())
    feed.push('shared data')
    await expect.poll(() => rt.readers.get(atom)).toMatchObject({ status: 'live', value: 'shared data' })
    await expect.poll(() => otherReaders.get(atom)).toBe(source.getSnapshot())
    expect(feed.open).toHaveBeenCalledTimes(1)

    const withdraw = rt.ctx.slots.provideRoot({ props: { resourceProbe: 'changed' } })
    expect(rt.binding().props.resourceProbe).toBe('changed')
    expect(rt.resource()).toBe(atom)
    withdraw()
    expect(rt.resource()).toBe(atom)
    expect(rt.readers.get(atom)).toBe(source.getSnapshot())
    first()
    second()
    rt.readers.dispose()
    expect(feed.signal().aborted).toBe(false)
    otherReaders.dispose()
    expect(feed.signal().aborted).toBe(true)
    expect(source.getSnapshot()).toMatchObject({ status: 'loading', value: undefined })
  })
})
