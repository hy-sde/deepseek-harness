// @vitest-environment jsdom
/**
 * Behavior specs for the M6 AppFrame close-out twins: DocumentTitleEffect
 * must write the same document title as the React twin's effect, and
 * AppFrameEffect must produce the same DOM shapes and owner faces as
 * AppFrame.tsx — grid template, state attributes, seat holes, and drag
 * handles forwarding dx to the owner callback.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Schema } from 'effect'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { EffectRenderer, type EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import cssFrame from '../src/client/AppFrame.module.css'
import { AppFrameEffect, AppFrameDragHandle } from '../src/client/AppFrame.component.ts'
import { DocumentTitleEffect } from '../src/client/DocumentTitle.component.ts'

function stubHost(component: unknown, props: Record<string, unknown>): EffectHostFace {
  const entry: { component: unknown; options: Record<string, never> } = { component, options: {} }
  return {
    entries: () => [entry],
    rootBinding: () => ({ key: undefined, sources: {}, keyedSources: {}, props }),
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
  }
}

async function mountEffect(container: HTMLElement, component: unknown, props: Record<string, unknown>) {
  const renderer = new EffectRenderer(stubHost(component, props))
  const mount = renderer.mount('ui-layout.effect.twins', container)
  await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
  return mount
}

afterEach(async () => {
  await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
  document.body.replaceChildren()
})

const pointer = (handle: Element, type: string, clientX: number, pointerId = 1): void => {
  handle.dispatchEvent(new PointerEvent(type, { pointerId, clientX, button: 0, bubbles: true }))
}

/** Stand-in for seat content that keeps its own editing state, such as a section
 * editor: only a remount resets the count. */
const SeatCounter = Html.component({
  name: 'FrameSeatCounter',
  props: Schema.Struct({}),
  model: Schema.Struct({ count: Schema.Number }),
  message: UiSchema.TaggedEnum({ Bump: {} }),
}).make({
  init: () => ({ count: 0 }),
  update: ($, message) => message._tag === 'Bump' ? $.set({ count: $.model.count + 1 }) : $.model,
  view: (h, model) => h.button.attr('type', 'button').attr('data-seat-counter', '')
    .on('click', () => ({ _tag: 'Bump' as const })).children(String(model.count)),
})

const seatProps = (overrides: Record<string, unknown> = {}): Record<string, unknown> => frameProps({
  renderSidebar: (h: Html.H<never>) => SeatCounter(h, { props: {} }),
  renderMain: (h: Html.H<never>) => h.div.attr('data-seat-main', ''),
  renderRightbar: (h: Html.H<never>) => h.div.attr('data-seat-rightbar', ''),
  ...overrides,
})

const seatsOf = (container: HTMLElement) => ({
  sidebar: container.querySelector(`.${cssFrame.sidebarCol}`),
  counter: container.querySelector('[data-seat-counter]'),
  main: container.querySelector('[data-seat-main]'),
  rightbar: container.querySelector('[data-seat-rightbar]'),
})

const frameProps = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  viewport: 1440,
  sidebarCollapsed: false,
  drawer: false,
  drawerOpen: false,
  centeredSidebar: false,
  windowsTitlebar: false,
  darwin: false,
  rightbarPreference: 380,
  sidebarWidth: 320,
  cols: { sidebar: 260, center: 900, rightbar: 280 },
  normal: { sidebar: 260, center: 880, rightbar: 300 },
  rightbarShown: true,
  rightbarFullscreen: false,
  rightbarInstant: false,
  sidebarInstant: false,
  dragging: false,
  animating: false,
  leadingMounted: false,
  panelId: null,
  productTitle: 'DeepSeek Harness',
  renderSidebar: () => 'sidebar-seat',
  renderMain: () => 'main-seat',
  renderRightbar: () => 'rightbar-seat',
  renderBottom: () => 'bottom-seat',
  renderOverlay: () => 'overlay-seat',
  renderLeading: () => 'leading-seat',
  onToggleSidebar: () => { },
  onSidebarDrag: () => { },
  onRightbarDrag: () => { },
  onSidebarStart: () => { },
  onRightbarStart: () => { },
  onDragEnd: () => { },
  ...overrides,
})

describe('DocumentTitleEffect', () => {
  it('writes "<session title> — <product title>" and restores via message', async () => {
    const mount = await mountEffect(document.createElement('div'), DocumentTitleEffect, {
      productTitle: 'DeepSeek Harness',
    })
    expect(document.title).toBe('DeepSeek Harness')
    mount.send({ _tag: 'SetTitle', title: 'Fix drag handles', productTitle: 'DeepSeek Harness' })
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(document.title).toBe('Fix drag handles — DeepSeek Harness')
    mount.send({ _tag: 'RestoreProductTitle', productTitle: 'DeepSeek Harness' })
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(document.title).toBe('DeepSeek Harness')
  })

  it('restores the product title when the mount goes away', async () => {
    document.title = 'before'
    const mount = await mountEffect(document.createElement('div'), DocumentTitleEffect, {
      productTitle: 'DeepSeek Harness',
    })
    mount.send({ _tag: 'SetTitle', title: 'Session lives longer', productTitle: 'DeepSeek Harness' })
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(document.title).toBe('Session lives longer — DeepSeek Harness')
    mount.dispose()
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(document.title).toBe('DeepSeek Harness')
  })
  it('restores the latest product title after the props changed', async () => {
    document.title = 'before'
    const mount = await mountEffect(document.createElement('div'), DocumentTitleEffect, {
      productTitle: 'DeepSeek Harness',
    })
    mount.setProps({ productTitle: 'DeepSeek Harness NL' })
    mount.send({ _tag: 'SetTitle', title: 'Session lives longer', productTitle: 'DeepSeek Harness NL' })
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(document.title).toBe('Session lives longer — DeepSeek Harness NL')
    mount.dispose()
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(document.title).toBe('DeepSeek Harness NL')
  })
})

describe('AppFrameEffect', () => {
  it('renders the frame grid with seat holes and state attributes', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AppFrameEffect, frameProps())
    const frame = container.querySelector(`.${cssFrame.frame}`)
    expect(frame).not.toBeNull()
    expect(frame?.hasAttribute('data-sidebar-collapsed')).toBe(false)
    expect(frame?.hasAttribute('data-sidebar-drawer')).toBe(false)
    expect(frame?.hasAttribute('data-rightbar-collapsed')).toBe(false)
    expect(frame?.hasAttribute('data-rightbar-fullscreen')).toBe(false)
    expect(frame?.hasAttribute('data-dragging')).toBe(false)
    expect(frame?.hasAttribute('data-animating')).toBe(false)
    expect((frame as HTMLElement | null)?.style.gridTemplateColumns).toMatch(/^260px minmax\(400px, 1fr\) minmax\(0px, 380px\)$/)
    expect(container.querySelector(`.${cssFrame.sidebarCol}`)?.textContent).toBe('sidebar-seat')
    expect(container.querySelector(`.${cssFrame.mainPanel}`)?.textContent).toBe('main-seat')
    expect(container.querySelector(`.${cssFrame.rightbarCol}`)?.textContent).toBe('rightbar-seat')
    expect(frame?.querySelector('[data-global-panel]')).toBeNull()
    expect(container.querySelector(`.${cssFrame.drawerMask}`)).toBeNull()
    expect(container.querySelector('[data-shell-bottom]')).not.toBeNull()
    expect(container.querySelector('[data-shell-overlay]')?.textContent).toBe('overlay-seat')
    expect(container.querySelector('[data-shell-leading]')).toBeNull()
    // M6 close-out: the effect seat is gone — the frame itself is the Effect tree.
    expect(container.querySelector('[data-shell-effect]')).toBeNull()
  })

  it('writes "true" on every frame flag its CSS and scenarios read by value', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AppFrameEffect, frameProps({
      sidebarCollapsed: true,
      drawer: true,
      sidebarInstant: true,
      rightbarFullscreen: true,
      rightbarInstant: true,
      dragging: true,
      animating: true,
      panelId: 'settings',
      cols: { sidebar: 0, center: 1440, rightbar: 0 },
      normal: { sidebar: 0, center: 1440, rightbar: 0 },
    }))
    const frame = container.querySelector(`.${cssFrame.frame}`)
    expect(frame?.getAttribute('data-sidebar-collapsed')).toBe('true')
    expect(frame?.getAttribute('data-sidebar-drawer')).toBe('true')
    expect(frame?.getAttribute('data-sidebar-instant')).toBe('true')
    expect(frame?.getAttribute('data-rightbar-collapsed')).toBe('true')
    expect(frame?.getAttribute('data-rightbar-fullscreen')).toBe('true')
    expect(frame?.getAttribute('data-rightbar-instant')).toBe('true')
    expect(frame?.getAttribute('data-dragging')).toBe('true')
    expect(frame?.getAttribute('data-animating')).toBe('true')
    expect(frame?.querySelector(`.${cssFrame.mainPanel}`)?.getAttribute('data-global-panel')).toBe('true')
  })

  it('hands the right seat its capacity rather than the track it currently holds', async () => {
    // A collapsed panel learns it may open only from this prop; reporting the
    // track it has not been given yet makes every opening collapse itself.
    const owners: unknown[] = []
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AppFrameEffect, frameProps({
      cols: { sidebar: 260, center: 1180, rightbar: 0 },
      normal: { sidebar: 260, center: 880, rightbar: 300 },
      rightbarShown: false,
      renderRightbar: (_h: unknown, _options: unknown, owner: unknown) => { owners.push(owner); return undefined },
    }))
    expect(owners.at(-1)).toEqual({ width: 300, viewportWidth: 1440, canShow: true })
  })

  it('tells the right seat it cannot be shown where the frame has no room for it', async () => {
    const owners: unknown[] = []
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AppFrameEffect, frameProps({
      cols: { sidebar: 260, center: 1180, rightbar: 0 },
      normal: { sidebar: 260, center: 1180, rightbar: 0 },
      rightbarShown: false,
      renderRightbar: (_h: unknown, _options: unknown, owner: unknown) => { owners.push(owner); return undefined },
    }))
    expect(owners.at(-1)).toEqual({ width: 0, viewportWidth: 1440, canShow: false })
  })

  it('marks the global panel and shows the drawer mask in drawer mode', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AppFrameEffect, frameProps({ panelId: 'settings', drawer: true, drawerOpen: true, sidebarCollapsed: true }))
    const frame = container.querySelector(`.${cssFrame.frame}`)
    expect(frame?.querySelector(`.${cssFrame.mainPanel}[data-global-panel]`)).not.toBeNull()
    const mask = container.querySelector(`.${cssFrame.drawerMask}`)
    expect(mask?.getAttribute('data-sidebar-mask')).toBe('')
    expect(mask?.getAttribute('aria-hidden')).toBe('true')
    // A dialog hosted inside the drawer (Settings) must stay usable: an inert column blocks hit
    // testing for top-layer descendants, so the collapsed drawer relies on visibility alone.
    expect(container.querySelector(`.${cssFrame.sidebarCol}`)?.hasAttribute('inert')).toBe(false)
  })

  it('mounts the DocumentTitle child and forwards the product title', async () => {
    document.title = 'before'
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AppFrameEffect, frameProps())
    expect(document.title).toBe('DeepSeek Harness')
  })

  it('mounts sidebar and rightbar drag handles with the React left positions', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AppFrameEffect, frameProps())
    const sidebarHandle = container.querySelector(`.${cssFrame.handle}[data-side="sidebar"]`)
    const rightbarHandle = container.querySelector(`.${cssFrame.handle}[data-side="rightbar"]`)
    expect(sidebarHandle).not.toBeNull()
    expect((sidebarHandle as HTMLElement).style.left).toBe('260px')
    expect(rightbarHandle).not.toBeNull()
    expect((rightbarHandle as HTMLElement).style.left).toBe('1140px')
  })

  it('hides both handles when collapsed, fullscreen, or in drawer mode', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AppFrameEffect, frameProps({ sidebarCollapsed: true, rightbarFullscreen: true }))
    expect(container.querySelector(`.${cssFrame.handle}`)).toBeNull()
  })

  it('forwards toggle clicks from the drawer mask to the owner callback', async () => {
    const onToggleSidebar = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AppFrameEffect, frameProps({ drawer: true, onToggleSidebar }))
    container.querySelector(`.${cssFrame.drawerMask}`)?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(onToggleSidebar).toHaveBeenCalledTimes(1)
  })

  it('forwards drag deltas and start/end boundaries to the owner callbacks', async () => {
    const onSidebarDrag = vi.fn()
    const onRightbarDrag = vi.fn()
    const onSidebarStart = vi.fn()
    const onRightbarStart = vi.fn()
    const onDragEnd = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AppFrameEffect, frameProps({ onSidebarDrag, onRightbarDrag, onSidebarStart, onRightbarStart, onDragEnd }))
    const sidebarHandle = container.querySelector(`.${cssFrame.handle}[data-side="sidebar"]`) as Element
    pointer(sidebarHandle, 'pointerdown', 260)
    pointer(sidebarHandle, 'pointermove', 320)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    pointer(sidebarHandle, 'pointermove', 380)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    pointer(sidebarHandle, 'pointerup', 380)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(onSidebarStart).toHaveBeenCalledTimes(1)
    expect(onSidebarDrag).toHaveBeenNthCalledWith(1, 60)
    expect(onSidebarDrag).toHaveBeenNthCalledWith(2, 120)
    expect(onSidebarDrag).toHaveBeenNthCalledWith(3, 120)
    expect(onDragEnd).toHaveBeenCalledTimes(1)
    const rightbarHandle = container.querySelector(`.${cssFrame.handle}[data-side="rightbar"]`) as Element
    pointer(rightbarHandle, 'pointerdown', 1140)
    pointer(rightbarHandle, 'pointermove', 1100)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    pointer(rightbarHandle, 'pointerup', 1100)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(onRightbarStart).toHaveBeenCalledTimes(1)
    expect(onRightbarDrag).toHaveBeenCalledWith(-40)
    expect(onDragEnd).toHaveBeenCalledTimes(2)
  })

  it('keeps every seat and its editing state when the drawer breakpoint flips', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, AppFrameEffect, seatProps())
    const click = async () => {
      container.querySelector('[data-seat-counter]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    }
    await click()
    await click()
    const wide = seatsOf(container)
    expect(wide.counter?.textContent).toBe('2')
    expect(wide.main).not.toBeNull()
    expect(wide.rightbar).not.toBeNull()
    mount.setProps({ drawer: true, drawerOpen: true, sidebarCollapsed: true, leadingMounted: true })
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    const narrow = seatsOf(container)
    expect(container.querySelector(`.${cssFrame.drawerMask}`)).not.toBeNull()
    expect(narrow.sidebar).toBe(wide.sidebar)
    expect(narrow.counter).toBe(wide.counter)
    expect(narrow.main).toBe(wide.main)
    expect(narrow.rightbar).toBe(wide.rightbar)
    expect(narrow.counter?.textContent).toBe('2')
    mount.setProps({ drawer: false, drawerOpen: false, sidebarCollapsed: false, leadingMounted: false })
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    const restored = seatsOf(container)
    expect(container.querySelector(`.${cssFrame.drawerMask}`)).toBeNull()
    expect(restored.sidebar).toBe(wide.sidebar)
    expect(restored.counter).toBe(wide.counter)
    expect(restored.main).toBe(wide.main)
    expect(restored.rightbar).toBe(wide.rightbar)
    expect(restored.counter?.textContent).toBe('2')
  })
})

describe('AppFrameDragHandle', () => {
  it('flags dragging between pointerdown and pointerup and forwards coalesced dx', async () => {
    const onDrag = vi.fn()
    const onStart = vi.fn()
    const onEnd = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, AppFrameDragHandle, { side: 'sidebar', left: 0, onDrag, onStart, onEnd })
    const handle = container.querySelector(`.${cssFrame.handle}`)
    expect(handle?.getAttribute('data-side')).toBe('sidebar')
    expect(handle?.hasAttribute('data-dragging')).toBe(false)
    pointer(handle as Element, 'pointerdown', 100)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(handle?.hasAttribute('data-dragging')).toBe(true)
    pointer(handle as Element, 'pointermove', 140)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(onDrag).toHaveBeenCalledWith(40)
    pointer(handle as Element, 'pointerup', 140)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(onDrag).toHaveBeenCalledTimes(2)
    expect(onStart).toHaveBeenCalledTimes(1)
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(handle?.hasAttribute('data-dragging')).toBe(false)
    expect(mount.model()).toEqual({ dragging: false, pointerId: null, origin: null, moved: false })
  })

  it('forwards no drag delta when a press never moves', async () => {
    const onDrag = vi.fn()
    const onStart = vi.fn()
    const onEnd = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, AppFrameDragHandle, { side: 'rightbar', left: 0, onDrag, onStart, onEnd })
    const handle = container.querySelector(`.${cssFrame.handle}`) as Element
    pointer(handle, 'pointerdown', 100)
    pointer(handle, 'pointermove', 100)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    pointer(handle, 'pointerup', 100)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(onStart).toHaveBeenCalledTimes(1)
    expect(onDrag).not.toHaveBeenCalled()
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(handle.hasAttribute('data-dragging')).toBe(false)
    expect(mount.model()).toEqual({ dragging: false, pointerId: null, origin: null, moved: false })
  })

  it('forwards a drag delta that first moves on pointerup', async () => {
    const onDrag = vi.fn()
    const onEnd = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AppFrameDragHandle, { side: 'rightbar', left: 0, onDrag, onEnd })
    const handle = container.querySelector(`.${cssFrame.handle}`) as Element
    pointer(handle, 'pointerdown', 100)
    pointer(handle, 'pointerup', 140)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(onDrag).toHaveBeenCalledWith(40)
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  it('resets the model without forwarding a delta on pointercancel', async () => {
    const onDrag = vi.fn()
    const onEnd = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, AppFrameDragHandle, { side: 'sidebar', left: 0, onDrag, onEnd })
    const handle = container.querySelector(`.${cssFrame.handle}`)
    pointer(handle as Element, 'pointerdown', 100)
    pointer(handle as Element, 'pointermove', 140)
    pointer(handle as Element, 'pointercancel', 140)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(onDrag).not.toHaveBeenCalled()
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(handle?.hasAttribute('data-dragging')).toBe(false)
    expect(mount.model()).toEqual({ dragging: false, pointerId: null, origin: null, moved: false })
  })

  it('ignores a second pointer while a drag is already active', async () => {
    const onDrag = vi.fn()
    const onStart = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, AppFrameDragHandle, { side: 'sidebar', left: 0, onDrag, onStart })
    const handle = container.querySelector(`.${cssFrame.handle}`)
    pointer(handle as Element, 'pointerdown', 100, 1)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    pointer(handle as Element, 'pointermove', 120, 1)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    pointer(handle as Element, 'pointerdown', 200, 2)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    pointer(handle as Element, 'pointermove', 260, 2)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    pointer(handle as Element, 'pointermove', 160, 1)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(onStart).toHaveBeenCalledTimes(1)
    expect(onDrag).toHaveBeenCalledTimes(2)
    expect(onDrag).toHaveBeenNthCalledWith(1, 20)
    expect(onDrag).toHaveBeenNthCalledWith(2, 60)
    expect(mount.model()).toEqual({ dragging: true, pointerId: 1, origin: 100, moved: true })
    expect(handle?.hasAttribute('data-dragging')).toBe(true)
  })

  it('ignores Start when no owner callbacks are provided beyond the guard', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, AppFrameDragHandle, { side: 'sidebar', left: 0 })
    const handle = container.querySelector(`.${cssFrame.handle}`)
    pointer(handle as Element, 'pointerdown', 100)
    pointer(handle as Element, 'pointerup', 140)
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 50))
    expect(handle?.hasAttribute('data-dragging')).toBe(false)
    expect(mount.model()).toEqual({ dragging: false, pointerId: null, origin: null, moved: false })
  })
})
