// @vitest-environment jsdom
import { BrowserHost } from '@effect/ui/html'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock, type MockInstance } from 'vitest'
import { AnimatedRows } from '../src/AnimatedRows.ts'
import { componentProps } from '../src/props.ts'
import { nativeDOM, settle } from './native-controls.ts'

interface RecordedAnimation {
  element: HTMLElement
  keyframes: Keyframe[]
  options: KeyframeAnimationOptions
  animation: Animation
  cancel: Mock<() => void>
}

const originalAnimate = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'animate')
let animations: RecordedAnimation[]
let reducedMotion: boolean
let measure: MockInstance<() => DOMRect>

beforeEach(() => {
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  animations = []
  reducedMotion = false
  vi.stubGlobal('matchMedia', () => ({ matches: reducedMotion }))
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    value(this: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation {
      const cancel = vi.fn<() => void>()
      const methods: Pick<Animation, 'onfinish' | 'cancel'> = { onfinish: null, cancel }
      const animation = methods as Animation
      animations.push({ element: this, keyframes, options, animation, cancel })
      return animation
    },
  })
  measure = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.dataset.rowKey === undefined) return new DOMRect(0, 0, 200, 102)
    const tree = this.closest('[role="tree"]') as HTMLElement
    const index = Array.from(tree.querySelectorAll('[data-row-key]')).indexOf(this)
    return new DOMRect(0, index * 34, 200, 32)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  if (originalAnimate === undefined) Reflect.deleteProperty(HTMLElement.prototype, 'animate')
  else Object.defineProperty(HTMLElement.prototype, 'animate', originalAnimate)
})

const Rows = Html.component({
  name: 'AnimatedRowsFixture',
  props: componentProps<{ keys: readonly string[]; ready: boolean; resetKey: string; suffix?: string | undefined }>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.div.style({ position: 'relative' }).children(
    AnimatedRows(h, {
      className: 'rows',
      role: 'tree',
      label: 'Sessions',
      rowKeys: h.props.keys,
      ready: h.props.ready,
      resetKey: h.props.resetKey,
    }, h.props.keys.map(key => h.div.key(key).attr('data-row-key', key).attr('role', 'treeitem')
      .style({ opacity: '1' }).children(`${key}${h.props.suffix ?? ''}`))),
  ),
})

function finish(animation: Animation): void {
  animation.onfinish?.call(animation, new Event('finish') as AnimationPlaybackEvent)
}

function naturalHeightRows(tree: HTMLElement, top = 0): void {
  measure.mockImplementation(function (this: HTMLElement) {
    const items = Array.from(tree.querySelectorAll('[data-row-key]'))
    if (this === tree) return new DOMRect(0, top, 200, items.length * 34)
    if (this.dataset.rowKey !== undefined) return new DOMRect(0, top + items.indexOf(this) * 34, 200, 32)
    return new DOMRect(0, top, 200, items.length * 34)
  })
}

function mountRows(container: HTMLElement, keys: readonly string[], options: { ready?: boolean; resetKey?: string; suffix?: string } = {}) {
  return Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(Rows, {
      keys,
      ready: options.ready ?? true,
      resetKey: options.resetKey ?? 'manual',
      suffix: options.suffix,
    }, container)
    yield* settle
    return root
  })
}

function arm(tree: HTMLElement): void {
  tree.dispatchEvent(new Event('pointerdown', { bubbles: true }))
}

describe('AnimatedRows', () => {
  it('settles initial arrivals and glides a subsequent pin reorder', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* mountRows(container, ['a'])
    root.setProps({ keys: ['a', 'b'], ready: true, resetKey: 'manual' })
    yield* settle
    expect(measure).not.toHaveBeenCalled()
    expect(animations).toEqual([])

    const tree = container.querySelector('[role="tree"]') as HTMLElement
    arm(tree)
    root.setProps({ keys: ['b', 'a'], ready: true, resetKey: 'manual' })
    yield* settle
    expect(animations.map(call => [call.element.textContent, call.options.duration])).toEqual([['b', 200], ['a', 200]])
    expect(animations[0]?.keyframes).toEqual([
      { transform: 'translate(0px, 34px)', opacity: 1 },
      { transform: 'translate(0, 0)', opacity: 1 },
    ])
    for (const call of animations) finish(call.animation)
  })))

  it('fades changed membership while surviving rows fill the gap', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* mountRows(container, ['a', 'b', 'c'])
    const tree = container.querySelector('[role="tree"]') as HTMLElement
    arm(tree)
    root.setProps({ keys: ['b', 'c', 'd'], ready: true, resetKey: 'manual' })
    yield* settle
    expect(tree.querySelector('[data-row-key="a"]')).toBeNull()
    expect(animations.map(call => [call.element.textContent, call.options.duration]))
      .toEqual([['b', 200], ['c', 200], ['d', 100], ['a', 100]])
    const leaving = animations[3] as RecordedAnimation
    expect(leaving.element.inert).toBe(true)
    expect(leaving.element.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(leaving.element.style.position).toBe('absolute')
    expect(leaving.keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }])
    finish(leaving.animation)
    expect(leaving.element.isConnected).toBe(false)
  })))

  it('fades the last row when the list becomes empty', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* mountRows(container, ['a'])
    arm(container.querySelector('[role="tree"]') as HTMLElement)
    root.setProps({ keys: [], ready: true, resetKey: 'manual' })
    yield* settle
    expect(animations).toHaveLength(1)
    expect(animations[0]?.options.duration).toBe(100)
    expect(animations[0]?.element.inert).toBe(true)
    finish(animations[0]!.animation)
    expect(animations[0]?.element.isConnected).toBe(false)
  })))

  it('does not measure content-only updates or scrolling, or interrupt their ongoing movement', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* mountRows(container, ['a', 'b'])
    const tree = container.querySelector('[role="tree"]') as HTMLElement
    arm(tree)
    root.setProps({ keys: ['b', 'a'], ready: true, resetKey: 'manual' })
    yield* settle
    measure.mockClear()
    root.setProps({ keys: ['b', 'a'], ready: true, resetKey: 'manual', suffix: ' updated' })
    yield* settle
    tree.dispatchEvent(new Event('scroll'))
    window.dispatchEvent(new Event('resize'))
    expect(measure).not.toHaveBeenCalled()
    expect(animations).toHaveLength(2)
    for (const call of animations) expect(call.cancel).not.toHaveBeenCalled()
  })))

  it.each(['loading', 'view change', 'reduced motion', 'unsupported browser'])('settles %s without measuring', mode => nativeDOM(container => Effect.gen(function*() {
    const root = yield* mountRows(container, ['a', 'b'])
    const tree = container.querySelector('[role="tree"]') as HTMLElement
    arm(tree)
    measure.mockClear()
    if (mode === 'reduced motion') reducedMotion = true
    if (mode === 'unsupported browser') Object.defineProperty(HTMLElement.prototype, 'animate', { value: undefined })
    root.setProps({
      keys: ['b', 'a'],
      ready: mode !== 'loading',
      resetKey: mode === 'view change' ? 'updated' : 'manual',
    })
    yield* settle
    expect(measure).not.toHaveBeenCalled()
    expect(animations).toEqual([])
  })))

  it('redirects interrupted movement from the current displayed position', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* mountRows(container, ['a', 'b'])
    const tree = container.querySelector('[role="tree"]') as HTMLElement
    arm(tree)
    root.setProps({ keys: ['b', 'a'], ready: true, resetKey: 'manual' })
    yield* settle
    const moving = animations[1] as RecordedAnimation
    vi.spyOn(moving.element, 'getBoundingClientRect').mockImplementation(() => new DOMRect(
      0, moving.cancel.mock.calls.length === 0 ? 12 : 0, 200, 32,
    ))
    root.setProps({ keys: ['a', 'b'], ready: true, resetKey: 'manual' })
    yield* settle
    expect(moving.cancel).toHaveBeenCalledOnce()
    expect(animations[2]?.keyframes[0]).toEqual({ transform: 'translate(0px, 12px)', opacity: 1 })
  })))

  it('removes an exit copy when its row returns and cancels owned animations on unmount', () => nativeDOM(container => Effect.gen(function*() {
    let leaving: RecordedAnimation | undefined
    let tree: HTMLElement | undefined
    yield* Effect.scoped(Effect.gen(function*() {
      const root = yield* mountRows(container, ['a', 'b'])
      tree = container.querySelector('[role="tree"]') as HTMLElement
      arm(tree)
      root.setProps({ keys: ['b'], ready: true, resetKey: 'manual' })
      yield* settle
      leaving = animations.find(call => call.element.textContent === 'a')
      root.setProps({ keys: ['a', 'b'], ready: true, resetKey: 'manual' })
      yield* settle
      expect(leaving?.element.isConnected).toBe(false)
      expect(tree.querySelectorAll('[data-row-key]')).toHaveLength(2)
      root.setProps({ keys: ['a'], ready: true, resetKey: 'manual' })
      yield* settle
    }))
    for (const call of animations) expect(call.cancel).toHaveBeenCalled()
  })))

  it('animates only rows inside the window when 300 natural-height rows reorder', () => nativeDOM(container => Effect.gen(function*() {
    vi.stubGlobal('innerHeight', 324)
    const keys = Array.from({ length: 300 }, (_, index) => String(index))
    const root = yield* mountRows(container, keys)
    const tree = container.querySelector('[role="tree"]') as HTMLElement
    naturalHeightRows(tree, 50 - 100 * 34)
    arm(tree)
    const reordered = keys.map((_, index) => String(index % 2 === 0 ? index + 1 : index - 1))
    root.setProps({ keys: reordered, ready: true, resetKey: 'manual' })
    yield* settle
    expect(animations.map(call => call.element.dataset.rowKey))
      .toEqual(['99', '98', '101', '100', '103', '102', '105', '104', '107', '106', '109', '108'])
    expect(animations.every(call => call.options.duration === 200)).toBe(true)
    expect(tree.querySelectorAll('[data-row-key]')).toHaveLength(300)
  })))

  it('fades entries and exits only inside the window', () => nativeDOM(container => Effect.gen(function*() {
    vi.stubGlobal('innerHeight', 68)
    const root = yield* mountRows(container, ['a', 'b', 'c', 'd', 'e'])
    const tree = container.querySelector('[role="tree"]') as HTMLElement
    naturalHeightRows(tree)
    arm(tree)
    root.setProps({ keys: ['x', 'y', 'z', 'w', 'v'], ready: true, resetKey: 'manual' })
    yield* settle
    expect(animations.map(call => [call.element.textContent, call.options.duration])).toEqual([
      ['x', 100], ['y', 100], ['a', 100], ['b', 100],
    ])
    expect(animations.filter(call => call.element.inert)).toHaveLength(2)
  })))

  it('compares previous positions with the window bounds measured before the commit', () => nativeDOM(container => Effect.gen(function*() {
    vi.stubGlobal('innerHeight', 102)
    const Shifted = Html.component({
      name: 'AnimatedRowsShiftFixture',
      props: componentProps<{ keys: readonly string[]; top: number }>(),
      model: Schema.Struct({}),
      message: Schema.Never,
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: h => h.div.attr('data-testid', 'shift').style({ top: `${h.props.top}px` }).children(
        AnimatedRows(h, {
          className: 'rows', role: 'tree', label: 'Sessions', rowKeys: h.props.keys, ready: true, resetKey: 'manual',
        }, h.props.keys.map(key => h.div.key(key).attr('data-row-key', key).attr('role', 'treeitem')
          .style({ opacity: '1' }).children(key))),
      ),
    })
    const root = yield* BrowserHost.mountEffect(Shifted, { keys: ['a', 'b', 'c', 'd', 'e', 'f'], top: 0 }, container)
    yield* settle
    const tree = container.querySelector('[role="tree"]') as HTMLElement
    const shift = container.querySelector('[data-testid="shift"]') as HTMLElement
    measure.mockImplementation(function (this: HTMLElement) {
      const items = Array.from(tree.querySelectorAll('[data-row-key]'))
      const top = Number.parseFloat(shift.style.top)
      if (this.dataset.rowKey !== undefined) return new DOMRect(0, top + items.indexOf(this) * 34, 200, 32)
      return new DOMRect(0, top, 200, items.length * 34)
    })
    arm(tree)
    root.setProps({ keys: ['b', 'a', 'c', 'd', 'f', 'e'], top: -136 })
    yield* settle
    expect(animations.map(call => call.element.dataset.rowKey)).toEqual(['b', 'a', 'c', 'f', 'e'])
  })))

  it('limits natural-height lists to the window', () => nativeDOM(container => Effect.gen(function*() {
    vi.stubGlobal('innerHeight', 68)
    const root = yield* mountRows(container, ['a', 'b', 'c', 'd'])
    const tree = container.querySelector('[role="tree"]') as HTMLElement
    naturalHeightRows(tree)
    arm(tree)
    root.setProps({ keys: ['b', 'a', 'd', 'c'], ready: true, resetKey: 'manual' })
    yield* settle
    expect(animations.map(call => call.element.dataset.rowKey)).toEqual(['b', 'a'])
  })))

  it('does not animate rows that stay outside the list viewport', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* mountRows(container, ['a', 'b', 'c', 'd', 'e'])
    const tree = container.querySelector('[role="tree"]') as HTMLElement
    arm(tree)
    root.setProps({ keys: ['a', 'b', 'c', 'e', 'd'], ready: true, resetKey: 'manual' })
    yield* settle
    expect(animations).toEqual([])
  })))
})
