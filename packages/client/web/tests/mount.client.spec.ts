// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountClient } from '../src/mount.ts'

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
})

/** Provide a fake `uiRenderer` from its own plugin fiber so it can be replaced. */
function provideRenderer(ctx: Context, mount: (container: HTMLElement) => () => void) {
  return ctx.plugin({ apply: (scope: Context) => { scope.reflect.provide('uiRenderer', { mount }) } })
}

/** Provide a fake `effectRenderer` whose mount mirrors the real contract. */
function provideEffectRenderer(ctx: Context, mount: (seat: HTMLElement) => () => void) {
  return ctx.plugin({
    apply: (scope: Context) => {
      scope.reflect.provide('effectRenderer', {
        mount: (key: string, seat: HTMLElement) => {
          expect(key).toBe('shell.effect')
          return { dispose: mount(seat) }
        },
        hasEntry: () => true,
      })
    },
  })
}

/** The seat element mountClient selects: the first `[data-shell-effect]` child. */
function seatElement(container: HTMLElement): HTMLElement {
  const seat = container.querySelector<HTMLElement>('[data-shell-effect]')
  if (seat === null) throw new Error('spec: seat element missing')
  return seat
}

describe('mountClient', () => {
  it('mounts into the container and unmounts when the tree is disposed', async () => {
    const ctx = new Context()
    const unmount = vi.fn()
    const mount = vi.fn((_container: HTMLElement) => unmount)
    provideRenderer(ctx, mount)
    provideEffectRenderer(ctx, mount)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const seat = document.createElement('div')
    seat.dataset.shellEffect = ''
    container.appendChild(seat)

    await mountClient(ctx, container)

    expect(mount).toHaveBeenCalledTimes(2)
    expect(mount).toHaveBeenNthCalledWith(1, container)
    expect(mount).toHaveBeenNthCalledWith(2, seat)
    expect(unmount).not.toHaveBeenCalled()
    await ctx.fiber.dispose()
    expect(unmount).toHaveBeenCalledTimes(2)
  })

  it('remounts when uiRenderer is replaced', async () => {
    // No seat element renders, so mountClient resolves once the seat wait
    // times out; fake timers jump past it without slowing the spec.
    vi.useFakeTimers()
    const ctx = new Context()
    const container = document.createElement('div')
    const first = { unmount: vi.fn(), mount: vi.fn(() => first.unmount) }
    const second = { unmount: vi.fn(), mount: vi.fn(() => second.unmount) }

    const mounted = mountClient(ctx, container)
    await vi.advanceTimersByTimeAsync(5_000)
    await mounted
    expect(first.mount).not.toHaveBeenCalled()

    const renderer = provideRenderer(ctx, first.mount)
    await vi.waitFor(() => { expect(first.mount).toHaveBeenCalledExactlyOnceWith(container) })

    await renderer.dispose()
    expect(first.unmount).toHaveBeenCalledOnce()

    provideRenderer(ctx, second.mount)
    await vi.waitFor(() => { expect(second.mount).toHaveBeenCalledExactlyOnceWith(container) })
    await ctx.fiber.dispose()
    expect(second.unmount).toHaveBeenCalledOnce()
  })

  it('mounts the effect seat when the seat element arrives after the React mount', async () => {
    const ctx = new Context()
    const unmount = vi.fn()
    const mount = vi.fn((_container: HTMLElement) => unmount)
    provideRenderer(ctx, mount)
    provideEffectRenderer(ctx, mount)
    const container = document.createElement('div')
    document.body.appendChild(container)

    // The seat element lands after mountClient's initial query misses — a
    // macrotask, not a microtask, so the MutationObserver branch resolves it.
    setTimeout(() => {
      const seat = document.createElement('div')
      seat.dataset.shellEffect = ''
      container.appendChild(seat)
    }, 0)

    await mountClient(ctx, container)

    expect(mount).toHaveBeenCalledTimes(2)
    expect(mount).toHaveBeenNthCalledWith(2, seatElement(container))
    await ctx.fiber.dispose()
    expect(unmount).toHaveBeenCalledTimes(2)
  })

  it('does not mount the effect seat without a seat element', async () => {
    const ctx = new Context()
    const unmount = vi.fn()
    const mount = vi.fn((_container: HTMLElement) => unmount)
    provideRenderer(ctx, mount)
    provideEffectRenderer(ctx, mount)
    const container = document.createElement('div')
    document.body.appendChild(container)

    // The React application mounted; the seat never appears, so the Effect
    // seat mount never starts. Fake timers jump past the seat-wait timeout.
    vi.useFakeTimers()
    const mounted = mountClient(ctx, container)
    await vi.advanceTimersByTimeAsync(5_000)
    await mounted

    expect(mount).toHaveBeenCalledTimes(1)
    await ctx.fiber.dispose()
    expect(unmount).toHaveBeenCalledOnce()
  })
})
