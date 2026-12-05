// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountClient } from '../src/mount.ts'

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
})

/** Provide a fake `modules` service (DocumentStyles' face). */
function provideModules(ctx: Context): void {
  ctx.plugin({
    apply: (scope: Context) => {
      scope.reflect.provide('modules', {
        subscribeModules: () => () => {},
        activeRecords: () => [],
        resolveAsset: () => null,
      })
    },
  })
}

/** Provide a minimal `layout` fake: the mount reads the initial frame facts. */
function provideLayout(ctx: Context): void {
  ctx.plugin({
    apply: (scope: Context) => {
      scope.reflect.provide('layout', {
        frameProps: {
          getSnapshot: () => ({ }),
          subscribe: () => () => { },
        },
        setViewport: () => { },
      })
    },
  })
}
/** Provide a minimal `slots` fake: the mount closes over the outlet face. */
function provideSlots(ctx: Context): void {
  ctx.plugin({
    apply: (scope: Context) => {
      scope.reflect.provide('slots', { slotOutletFace: () => ({ }) })
    },
  })
}
/** Provide a fake `effectRenderer` whose mount mirrors the real contract. */
function provideEffectRenderer(
  ctx: Context,
  mount: (container: HTMLElement) => () => void,
  setProps: (props: unknown) => void = () => {},
  onMountProps: (props: unknown) => void = () => {},
) {
  return ctx.plugin({
    apply: (scope: Context) => {
      scope.reflect.provide('effectRenderer', {
        mount: (key: string, seat: HTMLElement, props: unknown) => {
          expect(key).toBe('root')
          onMountProps(props)
          return { dispose: mount(seat), setProps }
        },
        hasEntry: () => true,
      })
    },
  })
}

describe('mountClient', () => {
  it('mounts the effect root into the container and unmounts when the tree is disposed', async () => {
    const ctx = new Context()
    const unmount = vi.fn()
    const mount = vi.fn((_container: HTMLElement) => unmount)
    provideModules(ctx)
    provideEffectRenderer(ctx, mount)
    provideLayout(ctx)
    provideSlots(ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)

    await mountClient(ctx, container)

    expect(mount).toHaveBeenCalledExactlyOnceWith(container)
    expect(unmount).not.toHaveBeenCalled()
    await ctx.fiber.dispose()
    expect(unmount).toHaveBeenCalledOnce()
  })

  it('remounts when effectRenderer is replaced', async () => {
    const ctx = new Context()
    provideModules(ctx)
    provideSlots(ctx)
    provideLayout(ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const first = { unmount: vi.fn(), mount: vi.fn(() => first.unmount) }
    const second = { unmount: vi.fn(), mount: vi.fn(() => second.unmount) }
    await mountClient(ctx, container)
    expect(first.mount).not.toHaveBeenCalled()

    const renderer = provideEffectRenderer(ctx, first.mount)
    await vi.waitFor(() => { expect(first.mount).toHaveBeenCalledExactlyOnceWith(container) })

    await renderer.dispose()
    expect(first.unmount).toHaveBeenCalledOnce()

    provideEffectRenderer(ctx, second.mount)
    await vi.waitFor(() => { expect(second.mount).toHaveBeenCalledExactlyOnceWith(container) })
    await ctx.fiber.dispose()
    expect(second.unmount).toHaveBeenCalledOnce()
  })

  it('forwards layout frame facts to the mounted root as props', async () => {
    const ctx = new Context()
    provideModules(ctx)
    provideSlots(ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const setProps = vi.fn()
    const listeners = new Set<() => void>()
    const mountProps: Array<unknown> = []
    provideEffectRenderer(ctx, () => () => {}, setProps, (props) => { mountProps.push(props) })
    ctx.plugin({
      apply: (scope: Context) => {
        scope.reflect.provide('layout', {
          frameProps: {
            getSnapshot: () => ({ viewport: 800 }),
            subscribe: (listener: () => void) => {
              listeners.add(listener)
              return () => { listeners.delete(listener) }
            },
          },
          setViewport: vi.fn(),
        })
      },
    })

    await mountClient(ctx, container)
    expect(mountProps[0]).toMatchObject({ viewport: 800 })
    expect(listeners.size).toBe(1)
    for (const listener of [...listeners]) listener()
    expect(setProps).toHaveBeenCalledWith({ viewport: 800 })
    await ctx.fiber.dispose()
    expect(listeners.size).toBe(0)
  })
})
