// @vitest-environment jsdom
/** Document controls share fitting, preset selection, gesture display, and focus-safe activation. */
import { BrowserHost } from '@effect/ui/html'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ZoomControls, createZoomControlsHandle } from '../src/ZoomControls.ts'
import type { ZoomControlsProps } from '../src/ZoomControls.ts'
import { nativeDOM, settle } from './native-controls.ts'

beforeEach(() => {
  const original = Object.getOwnPropertyDescriptor(EventTarget.prototype, 'addEventListener')!
    .value as EventTarget['addEventListener']
  vi.spyOn(EventTarget.prototype, 'addEventListener').mockImplementation(function (this: EventTarget, type, listener, options) {
    if (options !== null && typeof options === 'object' && 'signal' in options) {
      const { signal: _signal, ...rest } = options
      original.call(this, type, listener, rest); return
    }
    original.call(this, type, listener, options)
  })
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

const labels = { controls: 'Document zoom', menu: 'Choose zoom', into: 'Zoom in', out: 'Zoom out', value: (percent: number) => `${String(percent)}%` }

function mount(container: HTMLElement, props: Partial<ZoomControlsProps> & Pick<ZoomControlsProps, 'onZoom' | 'onActiveChange'>) {
  return Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(ZoomControls, {
      zoom: 1, visible: true, labels, ...props,
    }, container)
    yield* settle
    return root
  })
}

const button = (container: HTMLElement, name: string): HTMLButtonElement =>
  container.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!

describe('ZoomControls', () => {
  it('shows owner-specific fitting, changes scale, and follows gesture updates without a document rerender', () => nativeDOM(container => Effect.gen(function*() {
    const zoom = vi.fn()
    const fit = vi.fn()
    const active = vi.fn()
    const handle = createZoomControlsHandle()
    const root = yield* mount(container, {
      zoom: 1.13, visible: true, onZoom: zoom, onActiveChange: active,
      fit: { label: 'Fit page', selected: true, onSelect: fit },
      handle,
    })
    button(container, 'Choose zoom').click()
    yield* settle
    const fitItem = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent === 'Fit page')!
    fitItem.click()
    yield* settle
    expect(fit).toHaveBeenCalledOnce()
    button(container, 'Choose zoom').click()
    yield* settle
    const preset = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent === '150%')!
    preset.click()
    yield* settle
    expect(zoom).toHaveBeenLastCalledWith(1.5)
    handle.showZoom(0.8)
    yield* settle
    expect(button(container, 'Choose zoom').textContent).toContain('80%')
    button(container, 'Zoom out').click()
    yield* settle
    expect(zoom).toHaveBeenLastCalledWith(0.75)
    button(container, 'Zoom in').click()
    yield* settle
    expect(zoom).toHaveBeenLastCalledWith(1)
    root.setProps({ zoom: 4, visible: true, labels, onZoom: zoom, onActiveChange: active, fit: { label: 'Fit page', selected: true, onSelect: fit }, handle })
    yield* settle
    expect(button(container, 'Zoom in').disabled).toBe(true)
    root.setProps({ zoom: 0.25, visible: true, labels, onZoom: zoom, onActiveChange: active, fit: { label: 'Fit page', selected: true, onSelect: fit }, handle })
    yield* settle
    expect(button(container, 'Zoom out').disabled).toBe(true)
  })))

  it('without fit, lists only presets and keeps the toolbar active during pointer, focus, and menu interaction', () => nativeDOM(container => Effect.gen(function*() {
    const active = vi.fn()
    const zoom = vi.fn()
    const root = yield* mount(container, { zoom: 1, visible: false, onZoom: zoom, onActiveChange: active })
    const panel = container.querySelector('[role="toolbar"]') as HTMLElement
    const percent = button(container, 'Choose zoom')
    expect(panel.hasAttribute('data-document-zoom-visible')).toBe(false)
    panel.dispatchEvent(new Event('pointerenter'))
    yield* settle
    expect(active).toHaveBeenLastCalledWith(true)
    panel.dispatchEvent(new Event('pointerleave'))
    yield* settle
    expect(active).toHaveBeenLastCalledWith(false)
    percent.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    yield* settle
    expect(active).toHaveBeenLastCalledWith(true)
    percent.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: button(container, 'Zoom in') }))
    yield* settle
    expect(active).toHaveBeenLastCalledWith(true)
    percent.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }))
    yield* settle
    expect(active).toHaveBeenLastCalledWith(false)
    const canCancel = new Event('mousedown', { cancelable: true })
    percent.dispatchEvent(canCancel)
    expect(canCancel.defaultPrevented).toBe(true)
    percent.click()
    yield* settle
    expect([...document.querySelectorAll('[role="menuitem"]')].map(item => item.textContent))
      .toEqual(['25%', '50%', '100%', '150%', '200%'])
    expect(active).toHaveBeenLastCalledWith(true)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    yield* settle
    expect(document.querySelector('[role="menu"]')).toBeNull()
    root.setProps({ zoom: 1, visible: false, labels, onZoom: zoom, onActiveChange: active })
    yield* settle
  })))

  it('without fit, marks the matching preset and no row for an unlisted scale', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* mount(container, { zoom: 1, visible: true, onZoom: vi.fn(), onActiveChange: vi.fn() })
    button(container, 'Choose zoom').click()
    yield* settle
    expect([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .filter(item => item.querySelector('svg') !== null).map(item => item.textContent)).toEqual(['100%'])
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    yield* settle
    root.setProps({ zoom: 1.13, visible: true, labels, onZoom: vi.fn(), onActiveChange: vi.fn() })
    yield* settle
    expect(button(container, 'Choose zoom').textContent).toContain('113%')
    button(container, 'Choose zoom').click()
    yield* settle
    expect([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .filter(item => item.querySelector('svg') !== null)).toEqual([])
  })))

  it('drops a shown scale once the committed zoom changes, even when it later returns', () => nativeDOM(container => Effect.gen(function*() {
    const zoom = vi.fn()
    const handle = createZoomControlsHandle()
    const props = { visible: true, labels, onZoom: zoom, onActiveChange: vi.fn(), handle }
    const root = yield* mount(container, { ...props, zoom: 1 })
    handle.showZoom(0.8)
    yield* settle
    root.setProps({ ...props, zoom: 2 })
    yield* settle
    root.setProps({ ...props, zoom: 1 })
    yield* settle
    expect(button(container, 'Choose zoom').textContent).toContain('100%')
    button(container, 'Zoom in').click()
    yield* settle
    expect(zoom).toHaveBeenLastCalledWith(1.25)
  })))
})
