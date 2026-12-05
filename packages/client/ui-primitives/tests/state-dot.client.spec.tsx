// @vitest-environment jsdom
import { BrowserHost } from '@effect/ui/html'
import { Effect } from 'effect'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { StateDot } from '../src/StateDot.tsx'
import type { StateDotState } from '../src/StateDot.tsx'
import { nativeDOM, settle } from './native-controls.ts'

describe('StateDot', () => {
  it.each(['done', 'warning', 'ongoing', 'error', 'idle'] as const)('renders state %s with hidden decorative semantics', state => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(StateDot, { state }, container)
    expect(container.firstElementChild?.getAttribute('data-state')).toBe(state)
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true')
  })))

  it('uses solid spans and an inline two-ring loading spinner', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(StateDot, { state: 'done' }, container)
    expect(container.firstElementChild?.tagName).toBe('SPAN')
    root.setProps({ state: 'ongoing' })
    yield* settle
    const spinner = container.querySelector('svg')!
    expect(spinner.getAttribute('viewBox')).toBe('0 0 24 24')
    expect(spinner.querySelector('g')).not.toBeNull()
    expect(spinner.querySelectorAll('rect')).toHaveLength(0)
    expect([...spinner.querySelectorAll('circle')].map(ring => ring.getAttribute('r'))).toEqual(['9.5', '9.5'])
  })))

  it('preserves explicit sizes and defaults in both shapes', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(StateDot, { state: 'done', size: 12 }, container)
    expect(container.querySelector('span')?.style.width).toBe('12px')
    expect(container.querySelector('span')?.style.height).toBe('12px')
    root.setProps({ state: 'ongoing', size: 12 })
    yield* settle
    expect(container.querySelector('svg')?.getAttribute('width')).toBe('12')
    expect(container.querySelector('svg')?.getAttribute('height')).toBe('12')
    root.setProps({ state: 'done' })
    yield* settle
    expect(container.querySelector('span')?.style.width).toBe('10px')
    expect(container.querySelector('span')?.style.height).toBe('10px')
    root.setProps({ state: 'ongoing' })
    yield* settle
    expect(container.querySelector('svg')?.getAttribute('width')).toBe('14')
    expect(container.querySelector('svg')?.getAttribute('height')).toBe('14')
  })))

  it('rejects unknown states at the type level', () => {
    const state = (value: StateDotState) => value
    // @ts-expect-error paused is not a lifecycle state
    expect(state('paused')).toBe('paused')
  })

  it('renders completed step checks and leaves pending steps hollow', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(StateDot, { state: 'done', appearance: 'step', size: 16 }, container)
    expect(container.querySelector('[data-state="done"] svg')).not.toBeNull()
    root.setProps({ state: 'idle', appearance: 'step', size: 16 })
    yield* settle
    expect(container.querySelector('[data-state="idle"] svg')).toBeNull()
    expect(container.firstElementChild?.className).toContain('step')
  })))
})

describe('StateDot ongoing phase', () => {
  it('pins animations on mount and restart, and releases the restart listener on unmount', () => {
    const animations = [{ startTime: 42 }, { startTime: 7 }]
    const getAnimations = vi.fn(() => animations)
    const descriptor = Object.getOwnPropertyDescriptor(SVGElement.prototype, 'getAnimations')
    Object.defineProperty(SVGElement.prototype, 'getAnimations', { configurable: true, value: getAnimations })
    onTestFinished(() => {
      if (descriptor) Object.defineProperty(SVGElement.prototype, 'getAnimations', descriptor)
      else Reflect.deleteProperty(SVGElement.prototype, 'getAnimations')
    })
    return nativeDOM(container => Effect.gen(function*() {
      const root = yield* BrowserHost.mountEffect(StateDot, { state: 'ongoing' }, container)
      yield* settle
      expect(getAnimations).toHaveBeenCalledWith({ subtree: true })
      expect(animations.map(animation => animation.startTime)).toEqual([0, 0])
      const circle = container.querySelector('circle')!
      animations[0]!.startTime = 438
      circle.dispatchEvent(new Event('animationstart', { bubbles: true }))
      expect(animations[0]!.startTime).toBe(0)
      root.setProps({ state: 'done' })
      yield* settle
      getAnimations.mockClear()
      circle.dispatchEvent(new Event('animationstart', { bubbles: true }))
      expect(getAnimations).not.toHaveBeenCalled()
    }))
  })
})
