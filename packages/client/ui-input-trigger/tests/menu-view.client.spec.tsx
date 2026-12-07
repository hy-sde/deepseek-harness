// @vitest-environment jsdom
/**
 * MenuView rendering spec, props-direct: closed store
 * renders nothing visible, groups render in roster order under localized title
 * rows (unknown sources fall back to the raw name) with pending rows as
 * skeleton placeholders, pointer picks route (source, index) back without
 * stealing focus, the highlight is exposed through aria-activedescendant +
 * aria-selected, and the list height clamps to the space above the composer.
 */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { componentProps, type IconComponent, type IconProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { makeTranslate, mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { zh } from '../src/client/locales.ts'
import type {
  InputTriggerCrumb, MenuState, TriggerHit,
} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import { MenuView } from '../src/client/MenuView.ts'

const hit: TriggerHit = {
  trigger: '/',
  query: 'g',
  quoted: false,
  position: 'leading',
  span: { start: 0, end: 2, draftRev: 1 },
}

const CLOSED: MenuState = { open: false, hit: null, generation: 0, groups: [], highlight: null }

function openState(partial?: Partial<MenuState>): MenuState {
  return {
    open: true,
    hit,
    generation: 1,
    groups: [
      { source: 'command', status: 'ready', items: [{ name: 'goal', description: 'Set up a goal', icon: 'file' }, { name: 'plan' }] },
      { source: 'skill', status: 'pending', items: [] },
    ],
    highlight: { source: 'command', index: 0 },
    ...partial,
  }
}

const Glyph: IconComponent = Html.component({
  name: 'TestGlyph',
  props: componentProps<IconProps>(),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => h.svg.attr('data-glyph', 'plan').attr('width', String(h.props.size ?? 16)),
})

// jsdom has no scrollIntoView; the view calls it on the highlighted option.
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

/** Let the menu store's read and the renderer's mount work both run. */
async function flush(): Promise<void> {
  await settle()
  await new Promise<void>((resolve) => { setTimeout(() => { resolve(undefined) }, 40) })
  await settle()
}

// The framework-injected t seat, stubbed over the zh dictionaries (the
// default locale); the stub mirrors the LocaleRuntime key fallback, so an
// unknown source comes back verbatim (its raw name).
const t = makeTranslate(zh, commonZh)

async function mount(
  state: MenuState,
  crumbs: ReadonlyMap<string, readonly InputTriggerCrumb[]> = new Map(),
  container?: HTMLElement,
) {
  const menu = createSnapshotStore<MenuState>(state)
  const headers = createSnapshotStore<ReadonlyMap<string, readonly InputTriggerCrumb[]>>(crumbs)
  const onPick = vi.fn()
  const onCrumb = vi.fn()
  const onHover = vi.fn()
  const onDismiss = vi.fn()
  const view = await mountComponent(MenuView as never, {
    sources: { menu, headers }, onPick, onCrumb, onHover, onDismiss, t,
  } as never, container === undefined ? {} : { container })
  mounts.push(view)
  await flush()
  return { menu, headers, onPick, onCrumb, onHover, onDismiss, view }
}

/** The bounded menu shell: it owns the height clamp, the listbox scrolls inside it. */
function menuShell(view: ComponentMount): HTMLElement {
  const shell = view.container.querySelector('[data-trigger-menu]')
  if (!(shell instanceof HTMLElement)) throw new Error('menu shell is not rendered')
  return shell
}

function listbox(view: ComponentMount): HTMLElement | null {
  return view.container.querySelector('[role="listbox"]')
}

function options(view: ComponentMount): HTMLElement[] {
  return [...view.container.querySelectorAll<HTMLElement>('[role="option"]')]
}

function byText(view: ComponentMount, text: string): HTMLElement | undefined {
  return [...view.container.querySelectorAll<HTMLElement>('*')].filter(element => element.textContent === text).at(-1)
}

/** The non-interactive group title rows (role=presentation), in document order. */
function titles(container: HTMLElement): string[] {
  return [...container.querySelectorAll('div[role="presentation"][data-source]')]
    .map(element => element.textContent ?? '')
}

describe('MenuView', () => {
  it('renders nothing visible while closed and appears when the store opens', async () => {
    const { menu, view } = await mount(CLOSED)
    expect(listbox(view)).toBeNull()
    menu.set(openState())
    await flush()
    expect(listbox(view)).not.toBeNull()
    menu.set(CLOSED)
    await flush()
    expect(listbox(view)).toBeNull()
  })

  it('renders ready groups as option rows and pending groups as two skeleton rows', async () => {
    const { view } = await mount(openState())
    expect(options(view).map(option => option.textContent)).toEqual(['goalSet up a goal', 'plan'])
    // The icon token renders as an SVG glyph, not text.
    expect(options(view)[0]?.querySelector('svg')).not.toBeNull()
    expect(options(view)[1]?.querySelector('svg')).toBeNull()
    const status = view.container.querySelector('[role="status"][aria-label="正在加载…"]')!
    expect(status.children).toHaveLength(2)
  })

  it('renders a localized label as the title with the name as its alias, an icon component, and the description', async () => {
    const { view } = await mount(openState({
      groups: [{
        source: 'command',
        status: 'ready',
        items: [
          { name: 'plan', label: '计划', description: '进入或退出计划模式', icon: Glyph, section: '添加' },
          { name: 'file', label: 'File', section: '添加' },
        ],
      }],
    }))
    expect(options(view).map(option => option.textContent))
      .toEqual(['计划plan进入或退出计划模式', 'File'])
    expect(options(view)[0]?.querySelector('[data-glyph="plan"]')?.getAttribute('width')).toBe('14')
    // A label that is the name in another letter case renders no alias.
    expect(options(view)[1]?.querySelectorAll('span')).toHaveLength(1)
    expect([...view.container.querySelectorAll('*')].filter(element => element.textContent === '添加')).toHaveLength(1)
  })

  it('keeps an opted-out source title hidden while its candidates are pending', async () => {
    const { view } = await mount(openState({
      groups: [{ source: 'reference', showGroupTitle: false, status: 'pending', items: [] }],
      highlight: null,
    }))
    expect(byText(view, 'reference')).toBeUndefined()
    expect(view.container.querySelector('[role="status"][aria-label="正在加载…"]')).not.toBeNull()
  })

  it('renders retained items instead of skeletons while a refinement is pending', async () => {
    const { view } = await mount(openState({
      groups: [{ source: 'command', status: 'pending', items: [{ name: 'goal' }] }],
      highlight: null,
    }))
    expect(options(view).map(option => option.textContent)).toEqual(['goal'])
    expect(view.container.querySelector('[role="status"]')).toBeNull()
  })

  it('titles each group with the localized source name, raw name for unknown sources, none for empty ready groups', async () => {
    const { view } = await mount(openState({
      groups: [
        { source: 'command', status: 'ready', items: [{ name: 'goal' }] },
        { source: 'hollow', status: 'ready', items: [] },
        { source: 'mystery', status: 'ready', items: [{ name: 'x' }] },
        { source: 'skill', status: 'pending', items: [] },
      ],
    }))
    expect(titles(view.container)).toEqual(['指令', 'mystery', '技能'])
  })

  it('renders contiguous candidate sections once without changing option indexes', async () => {
    const { view, onPick } = await mount(openState({
      groups: [{
        source: 'reference',
        status: 'ready',
        items: [
          { name: 'Folder · src/', section: '文件与文件夹' },
          { name: 'File · README.md', section: '文件与文件夹' },
          { name: 'Session · Research', section: '对话' },
        ],
      }],
      highlight: { source: 'reference', index: 0 },
    }))
    expect(byText(view, 'reference')).toBeUndefined()
    expect([...view.container.querySelectorAll('*')].filter(element => element.textContent === '文件与文件夹')).toHaveLength(1)
    expect([...view.container.querySelectorAll('*')].filter(element => element.textContent === '对话')).toHaveLength(1)
    expect(options(view).map(option => option.textContent)).toEqual([
      'Folder · src/',
      'File · README.md',
      'Session · Research',
    ])
    options(view)[2]!.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }))
    expect(onPick).toHaveBeenCalledWith('reference', 2)
  })

  it('renders the drill chevron only on drillable rows and routes its own action', async () => {
    const { view, onPick } = await mount(openState({
      groups: [{
        source: 'reference',
        status: 'ready',
        items: [
          { name: 'Folder · src/', drill: true },
          { name: 'File · README.md' },
        ],
      }],
      highlight: { source: 'reference', index: 0 },
    }))
    const chevrons = [...view.container.querySelectorAll<HTMLElement>('[role="button"][aria-label="进入目录"]')]
    expect(chevrons).toHaveLength(1)
    // The chevron drills; the row body still settles the pick untouched.
    chevrons[0]!.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }))
    expect(onPick).toHaveBeenCalledWith('reference', 0, 'drill')
    options(view)[0]!.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }))
    expect(onPick).toHaveBeenCalledWith('reference', 0)
  })

  it('exposes the highlight via aria-activedescendant and aria-selected', async () => {
    const { view } = await mount(openState({ highlight: { source: 'command', index: 1 } }))
    expect(options(view)[1]!.id).toBeTruthy()
    expect(listbox(view)!.getAttribute('aria-activedescendant')).toBe(options(view)[1]!.id)
    expect(options(view)[1]!.getAttribute('aria-selected')).toBe('true')
    expect(options(view)[0]!.getAttribute('aria-selected')).toBe('false')
  })

  it('omits aria-activedescendant without a highlight', async () => {
    const { view } = await mount(openState({ highlight: null }))
    expect(listbox(view)!.getAttribute('aria-activedescendant')).toBeNull()
  })

  it('scrolls the highlighted option into view when the highlight moves', async () => {
    const { menu, view } = await mount(openState())
    scrollIntoView.mockClear()
    menu.set(openState({ highlight: { source: 'command', index: 1 } }))
    await flush()
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    expect(scrollIntoView.mock.instances.at(-1)).toBe(options(view)[1])
  })

  it('caps the list height at the design maximum when the composer sits low enough', async () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ bottom: 800 } as DOMRect)
    const { view } = await mount(openState())
    expect(menuShell(view).style.maxHeight).toBe('400px')
  })

  it('clamps the list height to the space above the composer minus the header-clearing margin', async () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ bottom: 200 } as DOMRect)
    const { view } = await mount(openState())
    expect(menuShell(view).style.maxHeight).toBe('116px')
  })

  it('re-fits the height when the window resizes', async () => {
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect')
    rect.mockReturnValue({ bottom: 800 } as DOMRect)
    const { view } = await mount(openState())
    expect(menuShell(view).style.maxHeight).toBe('400px')
    rect.mockReturnValue({ bottom: 100 } as DOMRect)
    window.dispatchEvent(new Event('resize'))
    await flush()
    expect(menuShell(view).style.maxHeight).toBe('16px')
  })

  it('shows the bottom overflow hint until the list reaches its final row', async () => {
    const { view } = await mount(openState())
    const list = listbox(view)!
    Object.defineProperties(list, {
      clientHeight: { configurable: true, value: 320 },
      scrollHeight: { configurable: true, value: 392 },
      scrollTop: { configurable: true, value: 0, writable: true },
    })
    list.dispatchEvent(new Event('scroll'))
    await flush()
    expect(menuShell(view).hasAttribute('data-overflow-below')).toBe(true)
    list.scrollTop = 72
    list.dispatchEvent(new Event('scroll'))
    await flush()
    expect(menuShell(view).hasAttribute('data-overflow-below')).toBe(false)
  })

  it('pointerdown outside the menu (no composer card ancestor) dismisses', async () => {
    const { onDismiss } = await mount(openState())
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await flush()
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('pointerdown inside the list does not dismiss', async () => {
    const { view, onDismiss } = await mount(openState())
    options(view)[0]!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await flush()
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('pointerdown inside the surrounding composer card does not dismiss; outside it does', async () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    const button = document.createElement('button')
    button.textContent = 'composer'
    card.append(button)
    document.body.append(card)
    const { onDismiss } = await mount(openState(), new Map(), card)
    button.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await flush()
    expect(onDismiss).not.toHaveBeenCalled()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await flush()
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('ignores a pointerdown whose target is not a DOM node', async () => {
    const { onDismiss } = await mount(openState())
    const event = new Event('pointerdown', { bubbles: true })
    Object.defineProperty(event, 'target', { value: {} })
    document.dispatchEvent(event)
    await flush()
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('closing the menu removes the dismiss listener', async () => {
    const { menu, onDismiss } = await mount(openState())
    menu.set(CLOSED)
    await flush()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await flush()
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('pointerdown on a row picks (source, index) and prevents the focus steal', async () => {
    const { view, onPick } = await mount(openState())
    const event = new Event('pointerdown', { bubbles: true, cancelable: true })
    expect(options(view)[1]!.dispatchEvent(event)).toBe(false)
    expect(event.defaultPrevented).toBe(true)
    expect(onPick).toHaveBeenCalledWith('command', 1)
  })

  it('pointer motion over a row routes hover; the highlighted row stays silent', async () => {
    const { view, onHover } = await mount(openState())
    options(view)[1]!.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, bubbles: true }))
    await vi.waitFor(() => { expect(onHover).toHaveBeenCalledWith('command', 1) })
    onHover.mockClear()
    // Index 0 already holds the highlight: no hover round-trip.
    options(view)[0]!.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, bubbles: true }))
    await flush()
    expect(onHover).not.toHaveBeenCalled()
  })

  it('renders a source header as a breadcrumb above the list, current step last', async () => {
    const { view } = await mount(openState(), new Map([['command', [
      { label: 'Workspace', value: 'root' },
      { label: 'src', value: 'src' },
      { label: 'module1', value: 'module1', current: true },
    ]]]))
    const nav = view.container.querySelector('nav[aria-label="目录导航"]')!
    expect([...nav.querySelectorAll('button')].map(button => button.textContent))
      .toEqual(['Workspace', 'src', 'module1'])
    // The listbox holds options alone; the header is its sibling, not a row.
    expect(listbox(view)!.contains(nav)).toBe(false)
  })

  it('pointerdown on a crumb routes (source, index) without stealing focus; the current step is inert', async () => {
    const { view, onCrumb } = await mount(openState(), new Map([['command', [
      { label: 'Workspace', value: 'root' },
      { label: 'src', value: 'src', current: true },
    ]]]))
    const crumbs = view.container.querySelector('nav[aria-label="目录导航"]')!.querySelectorAll('button')
    const event = new Event('pointerdown', { bubbles: true, cancelable: true })
    expect(crumbs[0]!.dispatchEvent(event)).toBe(false)
    expect(onCrumb).toHaveBeenCalledWith('command', 0)
    onCrumb.mockClear()
    expect(crumbs[1]!.disabled).toBe(true)
    crumbs[1]!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(onCrumb).not.toHaveBeenCalled()
  })

  it('renders no header for a source that published no crumbs', async () => {
    const { view } = await mount(openState())
    expect(view.container.querySelector('nav')).toBeNull()
  })
})
