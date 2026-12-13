// @vitest-environment jsdom
/**
 * PopupSelectView interaction spec: the search input takes
 * focus on desktop open; mobile search requires explicit focus. Typing filters
 * locally, ↑↓ move the filtered
 * highlight while ←→ stay native to the input, Enter and Tab select
 * single-flight, Escape and Shift+Tab dismiss back through focusComposer,
 * outside pointerdown dismisses
 * plainly, the submitting/failed states render pending text and a working
 * retry button, the highlighted row scrolls into view, and the card height
 * clamps to the space above the composer.
 */
import * as uiPrimitives from '@deepseek-ai/dsh-client-ui-primitives/client'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { SelectOption } from '../src/client/contract.ts'
import type { PopupSpec, TokenSegment } from '../src/client/popup.ts'
import type { PopupSelectViewProps } from '../src/client/PopupSelectView.ts'
import { PopupSelectController } from '../src/client/popup.ts'
import { PopupSelectView } from '../src/client/PopupSelectView.ts'
import { makeTranslate, mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { zh } from '../src/client/locales.ts'

// The framework-injected t seat, stubbed over the zh dictionaries (the default locale).
const t: PopupSelectViewProps['t'] = makeTranslate(zh, commonZh)

// jsdom has no scrollIntoView; the view calls it on the highlighted row.
const scrollIntoView = vi.fn()
beforeEach(() => {
  Element.prototype.scrollIntoView = scrollIntoView
  scrollIntoView.mockClear()
})

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

/** Yield one macrotask so the Effect scheduler runs its fibers. */
async function macrotask(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<undefined>()
  setTimeout(() => { resolve(undefined) }, 0)
  await promise
}

/** Let the popup's promise chain and the renderer's message queue both run. */
async function flush(): Promise<void> {
  for (let turn = 0; turn < 3; turn++) {
    await settle()
    await macrotask()
  }
  await settle()
}

const OPTIONS: SelectOption[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light', active: true },
  { id: 'sepia', label: 'Sepia', detail: 'warm' },
]

const SEGMENT: TokenSegment = { via: 'enter', token: '/theme' }

function spec(overrides: Partial<PopupSpec<string>> = {}): PopupSpec<string> {
  return {
    options: () => Promise.resolve(OPTIONS),
    onSelect: () => undefined,
    ...overrides,
  }
}

async function mountPopup(popup: PopupSelectController<string>): Promise<ComponentMount> {
  const view = await mountComponent(PopupSelectView as never, {
    popup, sources: { popupState: popup.state }, t,
  } as never)
  mounts.push(view)
  await flush()
  return view
}

function rows(view: ComponentMount): HTMLElement[] {
  return [...view.container.querySelectorAll<HTMLElement>('[role="option"]')]
}

function rowLabels(view: ComponentMount): (string | null)[] {
  return rows(view).map(option => option.querySelector('span')?.textContent ?? null)
}

/** The popup's search input while it is open. */
function searchInput(view: ComponentMount): HTMLInputElement | null {
  return view.container.querySelector<HTMLInputElement>('input')
}

function optionNamed(view: ComponentMount, name: string): HTMLElement | undefined {
  return rows(view).find(option => (option.getAttribute('aria-label') ?? option.textContent) === name)
}

function byText(view: ComponentMount, text: string): HTMLElement | undefined {
  return [...view.container.querySelectorAll<HTMLElement>('*')].filter(element => element.textContent === text).at(-1)
}

function key(target: Element, name: string, init: KeyboardEventInit = {}): boolean {
  return target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }))
}

function type(input: HTMLInputElement, value: string): void {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

async function mountOpen(overrides: Partial<PopupSpec<string>> = {}, consumeResult = true) {
  const consume = vi.fn((_segment: TokenSegment) => consumeResult)
  const focusComposer = vi.fn()
  const popup = new PopupSelectController<string>({ consume, focusComposer })
  const view = await mountPopup(popup)
  popup.open('theme', spec(overrides), 'ctx-A', SEGMENT)
  await flush()
  return { popup, view, consume, focusComposer, search: searchInput(view)! }
}

describe('PopupSelectView', () => {
  it('renders provider groups and selects the same fuzzy-ranked row the user sees', async () => {
    const alpha = { name: 'alpha', label: 'Alpha provider' }
    const beta = { name: 'beta', label: 'Beta provider' }
    const options: SelectOption[] = [
      { id: 'a-deep', label: 'DeepSeek Flash', group: alpha },
      { id: 'b-flash', label: 'Flash Beta', group: beta },
      { id: 'a-prefix', label: 'Flash Lite', group: alpha, active: true },
      { id: 'other', label: 'Unmatched', group: { name: 'other', label: 'Other provider' } },
    ]
    const onSelect = vi.fn()
    const { view, search } = await mountOpen({ options: () => Promise.resolve(options), onSelect })
    expect([...view.container.querySelectorAll('[role="group"]')]
      .map(group => group.querySelector('[data-menu-group-heading]')?.textContent))
      .toEqual(['Alpha provider', 'Beta provider', 'Other provider'])
    expect(rowLabels(view)).toEqual(['DeepSeek Flash', 'Flash Lite', 'Flash Beta', 'Unmatched'])
    type(search, 'flash')
    await flush()
    expect(rowLabels(view)).toEqual(['Flash Lite', 'DeepSeek Flash', 'Flash Beta'])
    expect(view.container.querySelector('[role="group"][aria-label="Other provider"]')).toBeNull()
    expect(document.activeElement).toBe(search)
    key(search, 'ArrowUp')
    await flush()
    expect(optionNamed(view, 'Flash Beta')?.getAttribute('aria-selected')).toBe('true')
    key(search, 'Enter')
    await flush()
    expect(onSelect).toHaveBeenCalledWith(options[1], 'ctx-A')
  })

  it('uses command-owned search copy and resets to generic copy for the next popup', async () => {
    const labels = { placeholder: '搜索模型…', empty: '没有可用的模型。', noResults: '没有匹配的模型。' }
    const searchLabels = vi.fn(() => labels)
    const { popup, view, search } = await mountOpen({ searchLabels })
    expect(search.getAttribute('placeholder')).toBe(labels.placeholder)
    type(search, 'no-match')
    await flush()
    expect(byText(view, labels.noResults)).toBeTruthy()
    expect(byText(view, labels.empty)).toBeUndefined()
    expect(searchLabels).toHaveBeenCalledTimes(1)
    popup.open('empty-models', spec({ searchLabels, options: () => Promise.resolve([]) }), 'ctx-A', SEGMENT)
    await flush()
    expect(byText(view, labels.empty)).toBeTruthy()
    expect(byText(view, labels.noResults)).toBeUndefined()
    popup.open('theme', spec(), 'ctx-A', SEGMENT)
    await flush()
    expect(searchInput(view)?.getAttribute('placeholder')).toBe(zh['search.placeholder'])
    type(searchInput(view)!, 'no-match')
    await flush()
    expect(byText(view, zh['status.empty'])).toBeTruthy()
    expect(popup.state.getSnapshot().searchLabels).toBeNull()
  })

  it('renders null while closed, opens with focus in the search input', async () => {
    const popup = new PopupSelectController<string>({ consume: () => true, focusComposer: () => {} })
    const view = await mountPopup(popup)
    expect(searchInput(view)).toBeNull()
    popup.open('theme', spec(), 'ctx-A', SEGMENT)
    await flush()
    const search = searchInput(view)!
    expect(document.activeElement).toBe(search)
    expect(rowLabels(view)).toEqual(['Dark', 'Light', 'Sepia'])
  })

  it.each([
    { name: 'iPhone', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 Version/18.6 Mobile/15E148 Safari/604.1', platform: 'iPhone', maxTouchPoints: 5, automatic: false },
    { name: 'Android phone', userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/119.0.0.0 Mobile Safari/537.36', platform: 'Linux armv8l', maxTouchPoints: 0, automatic: false },
    { name: 'Android tablet', userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/119.0.0.0 Safari/537.36', platform: 'Linux armv8l', maxTouchPoints: 5, automatic: false },
    { name: 'desktop-mode iPad', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.6 Safari/605.1.15', platform: 'MacIntel', maxTouchPoints: 5, automatic: false },
    { name: 'Mac', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.6 Safari/605.1.15', platform: 'MacIntel', maxTouchPoints: 0, automatic: true },
    { name: 'Windows touchscreen', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/119.0.0.0 Safari/537.36', platform: 'Win32', maxTouchPoints: 5, automatic: true },
  ])('automatic search focus respects device classification: $name', async ({ userAgent, platform, maxTouchPoints, automatic }) => {
    for (const [name, value] of Object.entries({ userAgent, platform, maxTouchPoints })) {
      const descriptor = Object.getOwnPropertyDescriptor(navigator, name)
      Object.defineProperty(navigator, name, { configurable: true, value })
      onTestFinished(() => {
        if (descriptor === undefined) Reflect.deleteProperty(navigator, name)
        else Object.defineProperty(navigator, name, descriptor)
      })
    }
    // Re-import the device detector so it reads the navigator values just installed;
    // a static import would keep the instance loaded with the previous test's globals.
    vi.resetModules()
    const detection = await import('@deepseek-ai/dsh-client-ui-primitives/src/client/focus.ts')
    const device = vi.spyOn(uiPrimitives, 'isMobileDevice').mockImplementation(detection.isMobileDevice)
    onTestFinished(() => { device.mockRestore() })
    const { popup, view, search } = await mountOpen()
    expect(document.activeElement === search).toBe(automatic)
    search.focus()
    type(search, 'dark')
    await flush()
    expect(document.activeElement).toBe(search)
    expect(rowLabels(view)).toEqual(['Dark'])
    popup.dismiss()
    await flush()
    popup.open('theme', spec(), 'ctx-A', SEGMENT)
    await flush()
    expect(document.activeElement === searchInput(view)).toBe(automatic)
  })

  it('renders an optional option badge as a superscript marker', async () => {
    const { view } = await mountOpen({
      options: () => Promise.resolve([{ id: 'auto', label: 'Auto review', badge: 'EXP' }]),
    })
    const row = optionNamed(view, 'Auto review EXP')
    expect(row?.querySelector('sup')?.textContent).toBe('EXP')
  })

  it('typing filters rows locally and rebases the highlight', async () => {
    const options = vi.fn(() => Promise.resolve(OPTIONS))
    const { view, search } = await mountOpen({ options })
    type(search, 'li')
    await flush()
    expect(rowLabels(view)).toEqual(['Light'])
    expect(rows(view)[0]?.getAttribute('aria-selected')).toBe('true')
    expect(options).toHaveBeenCalledTimes(1)
    type(search, 'zzz')
    await flush()
    expect(rows(view)).toHaveLength(0)
    expect(byText(view, '无选项')).toBeTruthy()
  })

  it('ArrowUp/Down move the filtered highlight; ArrowLeft/Right are left to the native caret', async () => {
    const { view, search } = await mountOpen()
    // Open parks the highlight on the current-value row (Light, index 1).
    expect(rows(view)[1]?.getAttribute('aria-selected')).toBe('true')
    key(search, 'ArrowDown')
    await flush()
    expect(rows(view)[2]?.getAttribute('aria-selected')).toBe('true')
    key(search, 'ArrowUp')
    await flush()
    expect(rows(view)[1]?.getAttribute('aria-selected')).toBe('true')
    // A dispatch returns false when preventDefault ran: arrow left/right must NOT be intercepted.
    expect(key(search, 'ArrowLeft')).toBe(true)
    expect(key(search, 'ArrowRight')).toBe(true)
  })

  it('Tab accepts the highlighted row like Enter; Shift+Tab dismisses like Escape', async () => {
    const onSelect = vi.fn()
    const leaving = await mountOpen({ onSelect })
    // false = preventDefault ran: the shell holds focus, so Tab may not fall through.
    // Shift+Tab leaves without settling: no pick, focus back to the composer.
    expect(key(leaving.search, 'Tab', { shiftKey: true })).toBe(false)
    await flush()
    expect(onSelect).not.toHaveBeenCalled()
    expect(leaving.focusComposer).toHaveBeenCalledTimes(1)
    expect(searchInput(leaving.view)).toBeNull()
    await leaving.view.dispose()
    mounts.splice(mounts.indexOf(leaving.view), 1)

    const settling = await mountOpen({ onSelect })
    // Tab settles the parked highlight — the current value — exactly like Enter.
    key(settling.search, 'Tab')
    await flush()
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(OPTIONS[1], 'ctx-A')
    expect(settling.consume).toHaveBeenCalledExactlyOnceWith(SEGMENT)
    expect(settling.focusComposer).toHaveBeenCalledTimes(1)
    expect(searchInput(settling.view)).toBeNull()
  })

  it('Tab stays the browser\'s while the rows are still loading: no pick, no escape', async () => {
    const popup = new PopupSelectController<string>({ consume: () => true, focusComposer: () => {} })
    const view = await mountPopup(popup)
    popup.open('theme', spec({ options: () => Promise.withResolvers<readonly SelectOption[]>().promise }), 'ctx-A', SEGMENT)
    await flush()
    const search = searchInput(view)!
    // Nothing is settleable yet, so the keystroke is not swallowed.
    expect(key(search, 'Tab')).toBe(true)
    expect(document.activeElement).toBe(search)
    expect(byText(view, '正在加载选项…')).toBeTruthy()
  })

  it('Tab stays the browser\'s on a failed load, so the retry stays reachable', async () => {
    const popup = new PopupSelectController<string>({ consume: () => true, focusComposer: () => {} })
    const view = await mountPopup(popup)
    popup.open('theme', spec({ options: () => Promise.reject(new Error('directory down')) }), 'ctx-A', SEGMENT)
    await flush()
    const search = searchInput(view)!
    expect(key(search, 'Tab')).toBe(true)
    expect([...view.container.querySelectorAll('button')].some(button => button.textContent === '重试')).toBe(true)
  })

  it('scrolls the highlighted row into view when the highlight moves', async () => {
    const { view, search } = await mountOpen()
    scrollIntoView.mockClear()
    key(search, 'ArrowDown')
    await flush()
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    expect(scrollIntoView.mock.instances.at(-1)).toBe(rows(view)[2])
  })

  it('caps the card height at the design maximum when the composer sits low enough', async () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ bottom: 800 } as DOMRect)
    const { view } = await mountOpen()
    expect(view.container.querySelector<HTMLElement>('[aria-label="/theme 选项"]')?.style.maxHeight).toBe('320px')
  })

  it('clamps the card height to the space above the composer minus the safe margin', async () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ bottom: 200 } as DOMRect)
    const { view } = await mountOpen()
    expect(view.container.querySelector<HTMLElement>('[aria-label="/theme 选项"]')?.style.maxHeight).toBe('188px')
  })

  it('Enter accepts the parked highlight — the current value on open — then consumes, closes, and refocuses', async () => {
    const seen: Array<{ option: SelectOption; context: string }> = []
    const { view, search, consume, focusComposer } = await mountOpen({
      onSelect: (option, context) => { seen.push({ option, context }) },
    })
    key(search, 'Enter')
    await flush()
    expect(seen).toEqual([{ option: OPTIONS[1], context: 'ctx-A' }])
    expect(consume).toHaveBeenCalledExactlyOnceWith(SEGMENT)
    expect(focusComposer).toHaveBeenCalledTimes(1)
    expect(searchInput(view)).toBeNull()
  })

  it('click selects a row; mouseenter moves the highlight', async () => {
    const seen: SelectOption[] = []
    const { view } = await mountOpen({ onSelect: (option) => { seen.push(option) } })
    rows(view)[2]!.dispatchEvent(new Event('pointerenter'))
    await flush()
    expect(rows(view)[2]?.getAttribute('aria-selected')).toBe('true')
    rows(view)[2]!.click()
    await flush()
    expect(seen).toEqual([OPTIONS[2]])
    expect(searchInput(view)).toBeNull()
  })

  it('submitting shows pending, locks the search input, and further Enter/click no-op', async () => {
    const gate = Promise.withResolvers<undefined>()
    const onSelect = vi.fn(() => gate.promise)
    const { view, search, consume } = await mountOpen({ onSelect })
    key(search, 'Enter')
    await flush()
    expect(byText(view, '正在应用…')).toBeTruthy()
    expect(searchInput(view)!.readOnly).toBe(true)
    key(searchInput(view)!, 'Enter')
    rows(view)[1]!.click()
    await flush()
    expect(onSelect).toHaveBeenCalledTimes(1)
    gate.resolve(undefined)
    await flush()
    expect(consume).toHaveBeenCalledTimes(1)
  })

  it('a failed options load shows the error with a retry button that reloads', async () => {
    let attempts = 0
    const { view } = await mountOpen({
      options: () => {
        attempts += 1
        return attempts === 1 ? Promise.reject(new Error('directory down')) : Promise.resolve(OPTIONS)
      },
    })
    expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('directory down')
    ;[...view.container.querySelectorAll('button')].find(button => button.textContent === '重试')!.click()
    await flush()
    expect(attempts).toBe(2)
    expect(rowLabels(view)).toEqual(['Dark', 'Light', 'Sepia'])
  })

  it('an onSelect failure keeps the shell open with the error strip and no retry button (re-select is the retry)', async () => {
    const { view, search, consume } = await mountOpen({ onSelect: () => Promise.reject(new Error('host rejected')) })
    key(search, 'Enter')
    await flush()
    expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('host rejected')
    expect([...view.container.querySelectorAll('button')].some(button => button.textContent === '重试')).toBe(false)
    expect(consume).not.toHaveBeenCalled()
    expect(rows(view)).toHaveLength(3)
  })

  it('Escape dismisses and restores composer focus', async () => {
    const { view, search, focusComposer } = await mountOpen()
    key(search, 'Escape')
    await flush()
    expect(searchInput(view)).toBeNull()
    expect(focusComposer).toHaveBeenCalledTimes(1)
  })

  it('an outside pointerdown dismisses without focusComposer; an inside one does not dismiss', async () => {
    const { view, focusComposer } = await mountOpen()
    rows(view)[0]!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await flush()
    expect(searchInput(view)).not.toBeNull()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await flush()
    expect(searchInput(view)).toBeNull()
    expect(focusComposer).not.toHaveBeenCalled()
  })
})
