// @vitest-environment jsdom
import { BrowserHost } from '@effect/ui/html'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QuotePreview, type QuotePreviewProps } from '../src/QuotePreview.ts'
import { POINTER_GRACE_MS } from '../src/pointer-grace.ts'
import { nativeDOM, settle } from './native-controls.ts'

class NoopResizeObserver {
  observe = vi.fn()
  unobserve = vi.fn()
  disconnect = vi.fn()
}

beforeEach(() => {
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  vi.stubGlobal('ResizeObserver', NoopResizeObserver)
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(any-hover: hover)' }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function pointer(type: string, pointerType = 'mouse'): Event {
  const event = new Event(type)
  Object.defineProperty(event, 'pointerType', { value: pointerType })
  return event
}

function mount(container: HTMLElement, props: QuotePreviewProps) {
  return Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(QuotePreview, props, container)
    yield* settle
    return root
  })
}

function wait(ms: number) {
  return Effect.promise(() => new Promise<void>((resolve) => { window.setTimeout(() => { resolve(undefined) }, ms) }))
}

describe('QuotePreview', () => {
  it('measures clipping without a ResizeObserver implementation', () => nativeDOM(container => Effect.gen(function*() {
    vi.stubGlobal('ResizeObserver', undefined)
    yield* mount(container, { text: 'static excerpt' })
    expect(container.querySelector('[data-quote-preview-text]')?.textContent).toBe('static excerpt')
  })))

  it('renders the 16-pixel quote mark with its inherited fill color', () => nativeDOM(container => Effect.gen(function*() {
    yield* mount(container, { text: 'icon text' })
    const icon = container.querySelector('svg')
    expect(icon?.getAttribute('viewBox')).toBe('0 0 16 16')
    expect(icon?.getAttribute('width')).toBe('16')
    expect(icon?.getAttribute('height')).toBe('16')
    const paths = [...container.querySelectorAll('svg path')]
    expect(paths).toHaveLength(2)
    expect(paths.map(path => path.getAttribute('stroke'))).toEqual([null, null])
    expect(paths.map(path => path.getAttribute('fill'))).toEqual(['currentColor', 'currentColor'])
  })))

  it('renders the same inert preview without a removal action', () => nativeDOM(container => Effect.gen(function*() {
    yield* mount(container, { text: 'selected text' })
    const quote = container.querySelector<HTMLElement>('[data-quote-preview]')!
    expect(quote.getAttribute('data-quote-preview')).toBe('')
    expect(quote.getAttribute('role')).toBeNull()
    expect(quote.getAttribute('tabindex')).toBeNull()
    expect(quote.getAttribute('title')).toBeNull()
    expect(container.querySelector('button')).toBeNull()
    quote.dispatchEvent(pointer('pointerenter'))
    quote.dispatchEvent(new Event('focusin'))
    yield* settle
    expect(document.querySelector('[data-quote-popover]')).toBeNull()
  })))

  it('uses the shared hover card only while the excerpt is clipped', () => nativeDOM(container => Effect.gen(function*() {
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(200)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100)
    yield* mount(container, { text: 'a complete clipped excerpt' })
    const quote = container.querySelector<HTMLElement>('[data-quote-preview]')!
    quote.dispatchEvent(pointer('pointerenter'))
    yield* settle
    expect(document.querySelector('[data-quote-popover]')?.textContent).toBe('a complete clipped excerpt')
  })))

  it('remeasures clipping and disconnects its resize observers', () => {
    let clipped = true
    const observers: { callback: ResizeObserverCallback; observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = []
    vi.stubGlobal('ResizeObserver', class {
      observe = vi.fn()
      disconnect = vi.fn()
      constructor(callback: ResizeObserverCallback) { observers.push({ callback, observe: this.observe, disconnect: this.disconnect }) }
    })
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(() => clipped ? 200 : 100)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100)
    return nativeDOM(container => Effect.gen(function*() {
      yield* Effect.scoped(Effect.gen(function*() {
        yield* mount(container, { text: 'resized excerpt' })
        const quote = container.querySelector<HTMLElement>('[data-quote-preview]')!
        quote.dispatchEvent(pointer('pointerenter'))
        yield* settle
        expect(document.querySelector('[data-quote-popover]')).not.toBeNull()
        const source = quote.querySelector('[data-quote-preview-text]')!
        const measure = observers.find(observer => observer.observe.mock.calls.some(([target]) => target === source))!
        clipped = false
        measure.callback([], {} as ResizeObserver)
        yield* settle
        expect(document.querySelector('[data-quote-popover]')).toBeNull()
      }))
      expect(observers.every(observer => observer.disconnect.mock.calls.length > 0)).toBe(true)
    }))
  })

  it('keeps the clipped popover open while the pointer moves onto it', () => nativeDOM(container => Effect.gen(function*() {
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(200)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100)
    yield* mount(container, { text: 'a hoverable clipped excerpt' })
    const quote = container.querySelector<HTMLElement>('[data-quote-preview]')!
    quote.dispatchEvent(pointer('pointerenter'))
    yield* settle
    const popover = document.querySelector<HTMLElement>('[data-quote-popover]')!.parentElement!
    const portal = popover.parentElement!

    quote.dispatchEvent(pointer('pointerleave'))
    yield* wait(20)
    portal.dispatchEvent(pointer('pointerover'))
    yield* wait(POINTER_GRACE_MS)
    expect(document.querySelector('[data-quote-popover]')).not.toBeNull()

    portal.dispatchEvent(pointer('pointerout'))
    yield* wait(POINTER_GRACE_MS + 30)
    expect(document.querySelector('[data-quote-popover]')).toBeNull()
  })))

  it('shows an owner summary inline and in a popover that opens without clipping', () => nativeDOM(container => Effect.gen(function*() {
    const text = '## User Comment 1\nFile: src/index.ts\nComment:\nrename this'
    const root = yield* mount(container, { text, summary: { label: 'index.ts L78', title: 'src/index.ts', detail: 'L78', body: 'rename this' } })
    const quote = container.querySelector<HTMLElement>('[data-quote-preview]')!
    const inline = quote.querySelector('[data-quote-preview-text]')!
    expect([...inline.children].map(part => [part.textContent, part.getAttribute('aria-hidden')]))
      .toEqual([['index.ts L78', 'true'], ['src/index.ts L78', null], ['rename this', null]])
    expect(container.textContent).not.toContain(text)
    quote.dispatchEvent(pointer('pointerenter'))
    yield* settle
    expect([...document.querySelector('[data-quote-popover]')!.children].map(line => line.textContent))
      .toEqual(['src/index.ts', 'L78', 'rename this'])
    root.setProps({ text, summary: { label: 'index.ts', title: 'src/index.ts', body: 'rename this' } })
    yield* settle
    expect(container.querySelector('[data-quote-preview-text]')?.children[1]?.textContent).toBe('src/index.ts')
  })))

  it('contains keyboard and pointer removal events inside the editable preview', () => nativeDOM(container => Effect.gen(function*() {
    const onRemove = vi.fn()
    const onPointerDown = vi.fn()
    const onKeyDown = vi.fn()
    container.addEventListener('pointerdown', onPointerDown)
    container.addEventListener('keydown', onKeyDown)
    yield* mount(container, { text: 'selected text', removal: { label: 'Remove quote', onRemove } })
    const button = container.querySelector('button') as HTMLButtonElement
    expect(button.getAttribute('aria-label')).toBe('Remove quote')
    button.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    button.click()
    yield* settle
    expect(onPointerDown).not.toHaveBeenCalled()
    expect(onKeyDown).not.toHaveBeenCalled()
    expect(onRemove).toHaveBeenCalledTimes(1)
    container.removeEventListener('pointerdown', onPointerDown)
    container.removeEventListener('keydown', onKeyDown)
  })))
})
