// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { AttachmentRail } from '../src/AttachmentRail.ts'
import type { AttachmentRailItem, AttachmentRailLabels } from '../src/AttachmentRail.ts'

// jsdom implements no ResizeObserver; the stub records instances so a test
// can drive the size-change recompute path.
const observers: { callback: ResizeObserverCallback; observed: Element[] }[] = []
beforeEach(() => {
  observers.length = 0
  vi.stubGlobal('ResizeObserver', class {
    observed: Element[] = []
    constructor(callback: ResizeObserverCallback) {
      observers.push({ callback, observed: this.observed })
    }

    observe(el: Element) { this.observed.push(el) }
    disconnect() { this.observed.length = 0 }
  })
})
afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

const labels: AttachmentRailLabels = {
  group: '待发送图片',
  scrollLeft: '向左滚动图片',
  scrollRight: '向右滚动图片',
}

function item(id: string): AttachmentRailItem {
  return { id }
}

/** Render one rail item as its id text; the spec reads only the rail's own structure. */
function renderItem(h: { span: { children(...items: string[]): unknown } }, entry: AttachmentRailItem): unknown {
  return h.span.children(entry.id)
}

async function mount(items: readonly AttachmentRailItem[]) {
  return mountComponent(AttachmentRail as never, { items, labels, renderItem } as never)
}

function rail(container: HTMLElement): HTMLElement {
  const found = container.querySelector<HTMLElement>('[role="group"]')
  if (found === null) throw new Error('rail is not rendered')
  return found
}

function arrow(container: HTMLElement, name: string): HTMLButtonElement | null {
  return container.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)
}

/** Stub the rail's scroll geometry (jsdom reports 0 for every metric). */
function stubGeometry(instance: HTMLElement, { scrollWidth, clientWidth }: { scrollWidth: number; clientWidth: number }) {
  Object.defineProperty(instance, 'scrollWidth', { value: scrollWidth, configurable: true })
  Object.defineProperty(instance, 'clientWidth', { value: clientWidth, configurable: true })
  let scrollLeft = 0
  Object.defineProperty(instance, 'scrollLeft', {
    configurable: true,
    get: () => scrollLeft,
    set: (value: number) => { scrollLeft = value },
  })
  const scrollBy = vi.fn((options: ScrollToOptions) => {
    scrollLeft = Math.max(0, Math.min(scrollWidth - clientWidth, scrollLeft + (options.left ?? 0)))
  })
  Object.defineProperty(instance, 'scrollBy', { value: scrollBy, configurable: true, writable: true })
  return { scrollBy, setScrollLeft: (value: number) => { scrollLeft = value } }
}

function scroll(instance: HTMLElement): void {
  instance.dispatchEvent(new Event('scroll'))
}

describe('AttachmentRail', () => {
  it('renders owner-provided attachment cards in order', async () => {
    const view = await mount([item('a'), item('b')])
    const group = rail(view.container)
    expect(group.getAttribute('aria-label')).toBe('待发送图片')
    expect([...group.children].map(child => child.textContent)).toEqual(['a', 'b'])
    await view.dispose()
  })

  it('shows edge arrows from scroll geometry and pages a viewport at a time', async () => {
    const view = await mount([item('a'), item('b'), item('c')])
    const instance = rail(view.container)
    const { scrollBy } = stubGeometry(instance, { scrollWidth: 400, clientWidth: 200 })
    // No arrows until geometry is observed (mount saw jsdom's zero metrics).
    expect(arrow(view.container, '向右滚动图片')).toBeNull()
    scroll(instance)
    await settle()
    // Same-edges scroll keeps the current state.
    scroll(instance)
    await settle()
    expect(arrow(view.container, '向左滚动图片')).toBeNull()
    const right = arrow(view.container, '向右滚动图片')!
    // clientWidth 200 - 64 < the 200 floor: pages by the floor.
    right.click()
    expect(scrollBy).toHaveBeenCalledWith({ left: 200, behavior: 'smooth' })
    scroll(instance)
    await settle()
    // Scrolled to the far edge: only the left arrow remains.
    expect(arrow(view.container, '向右滚动图片')).toBeNull()
    arrow(view.container, '向左滚动图片')!.click()
    expect(scrollBy).toHaveBeenCalledWith({ left: -200, behavior: 'smooth' })
    scroll(instance)
    await settle()
    expect(arrow(view.container, '向左滚动图片')).toBeNull()
    expect(arrow(view.container, '向右滚动图片')).not.toBeNull()
    await view.dispose()
  })

  it('shows both arrows mid-scroll and recomputes when the rail itself resizes', async () => {
    const view = await mount([item('a'), item('b'), item('c')])
    const instance = rail(view.container)
    const { setScrollLeft } = stubGeometry(instance, { scrollWidth: 400, clientWidth: 200 })
    setScrollLeft(100)
    // The component observes the rail element, not the window: a sidebar or
    // panel resize reaches it through the ResizeObserver callback.
    expect(observers.at(-1)?.observed).toContain(instance)
    observers.at(-1)!.callback([], undefined as never)
    await settle()
    expect(arrow(view.container, '向左滚动图片')).not.toBeNull()
    expect(arrow(view.container, '向右滚动图片')).not.toBeNull()
    await view.dispose()
  })

  it('keeps scrolling available when ResizeObserver is unavailable', async () => {
    vi.stubGlobal('ResizeObserver', undefined)
    const view = await mount([item('a')])
    expect(rail(view.container)).toBeTruthy()
    await view.dispose()
  })

  it('pans horizontally on a vertical wheel, consuming the event, with clamped normalized travel', async () => {
    const view = await mount([item('a'), item('b')])
    const instance = rail(view.container)
    const { scrollBy } = stubGeometry(instance, { scrollWidth: 400, clientWidth: 200 })
    const wheel = (init: WheelEventInit): boolean => {
      const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init })
      instance.dispatchEvent(event)
      return event.defaultPrevented
    }
    // Converted ticks are consumed (preventDefault).
    expect(wheel({ deltaY: 30 })).toBe(true)
    expect(scrollBy).toHaveBeenCalledWith({ left: 30, behavior: 'auto' })
    wheel({ deltaY: 500 })
    expect(scrollBy).toHaveBeenCalledWith({ left: 60, behavior: 'auto' })
    wheel({ deltaY: -500 })
    expect(scrollBy).toHaveBeenCalledWith({ left: -60, behavior: 'auto' })
    // Firefox notch wheels report lines; a page-mode wheel reports viewports.
    wheel({ deltaY: 2, deltaMode: WheelEvent.DOM_DELTA_LINE })
    expect(scrollBy).toHaveBeenCalledWith({ left: 32, behavior: 'auto' })
    wheel({ deltaY: -1, deltaMode: WheelEvent.DOM_DELTA_PAGE })
    expect(scrollBy).toHaveBeenCalledWith({ left: -60, behavior: 'auto' })
    // A diagonal pan is consumed too — nothing vertical may escape the rail —
    // and keeps its horizontal intent.
    expect(wheel({ deltaX: 12, deltaY: 30 })).toBe(true)
    expect(scrollBy).toHaveBeenCalledWith({ left: 12, behavior: 'auto' })
    // A purely horizontal pan and a zero-delta wheel keep native behavior.
    expect(wheel({ deltaX: 12, deltaY: 0 })).toBe(false)
    wheel({ deltaY: 0 })
    expect(scrollBy).toHaveBeenCalledTimes(6)
    await view.dispose()
  })

  it('pages instantly under a reduced-motion preference, smoothly otherwise', async () => {
    for (const [matches, behavior] of [[true, 'auto'], [false, 'smooth']] as const) {
      vi.stubGlobal('matchMedia', vi.fn(() => ({ matches }) as MediaQueryList))
      const view = await mount([item('a'), item('b'), item('c')])
      const instance = rail(view.container)
      const { scrollBy } = stubGeometry(instance, { scrollWidth: 400, clientWidth: 200 })
      scroll(instance)
      await settle()
      arrow(view.container, '向右滚动图片')!.click()
      expect(scrollBy).toHaveBeenCalledWith({ left: 200, behavior })
      await view.dispose()
    }
  })

  it('reveals the rail end when an item is added, not when one is removed', async () => {
    const first = [item('a'), item('b')]
    const view = await mount(first)
    const instance = rail(view.container)
    stubGeometry(instance, { scrollWidth: 400, clientWidth: 200 })
    view.setProps({ items: [...first, item('c')], labels, renderItem } as never)
    await settle()
    expect(instance.scrollLeft).toBe(200)
    view.setProps({ items: first, labels, renderItem } as never)
    // Removal keeps the position; only growth jumps to the end.
    await settle()
    expect(instance.scrollLeft).toBe(200)
    await view.dispose()
  })
})
