// @vitest-environment jsdom
/**
 * Composer model seat on the native renderer: the trigger's name and effort,
 * the two-level menu, catalog badges, the label contribution's three
 * placements, the search filter, the pending spinners, and the failure toast.
 * Mounts go through `mountComponent`; every assertion reads the rendered DOM.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ModelSelection } from '@deepseek-ai/dsh-api-remotes/client'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { makeTranslate, mountComponent, RemoteError, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import type { ModelDirectoryState } from '../src/client/directory.ts'
import type { ModelLabelOwner, ModelMenuOptions } from '../src/client/slots.ts'
import { ModelSelect } from '../src/client/ModelSelect.ts'
import { zh } from '../src/client/locales.ts'

/** The framework-injected translate seat, stubbed over the package and common dictionaries. */
const t = makeTranslate(zh, commonZh)

/** Read a badge's text in English, as the seat's default resolver does. */
const resolveText = (text: string | { en?: string; zh?: string }): string => typeof text === 'string' ? text : text.en ?? ''

/** Read a badge's text in the Chinese dictionary, as a zh-locale seat does. */
const chinese = (text: string | { en?: string; zh?: string }): string => typeof text === 'string' ? text : text.zh ?? text.en ?? ''

const reasoning = {
  efforts: [
    { id: 'off', name: 'Off' },
    { id: 'high', name: 'High' },
    { id: 'max', name: 'Max', description: 'Largest budget' },
  ],
  defaultEffort: 'high',
}

function state(overrides: Partial<ModelDirectoryState> = {}): ModelDirectoryState {
  return {
    current: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
    routable: true,
    groups: [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [{
        id: 'deepseek-v4-flash',
        name: 'DeepSeek-V4-Flash',
        description: 'Fast catalog description',
        reasoning,
      }],
    }],
    failures: [],
    status: 'ready',
    pending: null,
    error: null,
    ...overrides,
  }
}

function modelGroups(count: number): ModelDirectoryState['groups'] {
  const group = state().groups[0]!
  return [{ ...group, models: [
    ...group.models,
    ...Array.from({ length: Math.max(0, count - 1) }, (_, index) => ({
      id: `model-${index + 2}`, name: `Model ${index + 2}`,
    })),
  ].slice(0, count) }]
}

/** One contributed child seat: the fallback body, or a stub built on the seat's own helper. */
type SlotStub = (h: Html.H<never>, key: string, owner: object,
  opts?: { fallback?: View.Content<never>; entryKey?: string }) => View.Content<never> | null

/** Render whatever fallback the seat offers, as an absent contribution does. */
const fallbackOnly: SlotStub = (_h, _key, _owner, opts) => opts?.fallback ?? null

const scrollIntoView = vi.fn()
beforeEach(() => {
  scrollIntoView.mockClear()
  Element.prototype.scrollIntoView = scrollIntoView
})

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

interface SeatOptions {
  state?: Partial<ModelDirectoryState>
  available?: boolean
  locked?: boolean
  resolveText?: (text: string | { en?: string; zh?: string }) => string
  renderSlot?: SlotStub
  load?: () => void
  select?: (selection: ModelSelection) => Promise<unknown>
}

interface Seat {
  view: ComponentMount
  directory: SnapshotStore<ModelDirectoryState>
  load: ReturnType<typeof vi.fn>
  select: ReturnType<typeof vi.fn>
  container: HTMLElement
}

/** Mount the seat with the props its owner supplies. */
async function mountSeat(options: SeatOptions = {}): Promise<Seat> {
  const directory = createSnapshotStore(state(options.state))
  const load = vi.fn(options.load ?? (() => {}))
  const select = vi.fn(options.select ?? (async () => ({ ok: true as const, value: undefined })))
  const view = await mountComponent(ModelSelect as never, {
    t,
    available: options.available ?? true,
    locked: options.locked ?? false,
    sources: { directory },
    load,
    select,
    resolveText: options.resolveText ?? resolveText,
    renderSlot: options.renderSlot ?? fallbackOnly,
  } as never)
  mounts.push(view)
  await settle()
  return { view, directory, load, select, container: view.container }
}

/** Mount the seat and open its root menu. */
async function mountOpen(options: SeatOptions = {}): Promise<Seat> {
  const seat = await mountSeat(options)
  await click(trigger(seat))
  return seat
}

function trigger(seat: Seat): HTMLButtonElement {
  const button = seat.container.querySelector('button')
  if (!(button instanceof HTMLButtonElement)) throw new Error('the seat rendered no trigger')
  return button
}

function menu(seat: Seat): HTMLElement | null {
  return seat.container.querySelector<HTMLElement>('[data-model-menu]')
}

/** The root pane's cells: the model and effort drill-ins, in that order. */
function cells(seat: Seat): HTMLElement[] {
  return [...seat.container.querySelectorAll<HTMLElement>('[role="menuitem"]')]
}

/** Model or effort rows of the drilled pane. */
function rows(seat: Seat): HTMLElement[] {
  return [...seat.container.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
}

function search(seat: Seat): HTMLInputElement | null {
  return seat.container.querySelector<HTMLInputElement>('input[role="searchbox"]')
}

function byLabel(seat: Seat, label: string): HTMLElement | null {
  return [...seat.container.querySelectorAll<HTMLElement>('*')]
    .find(element => element.getAttribute('aria-label') === label) ?? null
}

function headings(seat: Seat): (string | null)[] {
  return [...seat.container.querySelectorAll<HTMLElement>('[data-menu-group-heading]')]
    .map(heading => heading.textContent)
}

async function click(element: Element | null | undefined): Promise<void> {
  if (element === null || element === undefined) throw new Error('nothing to click')
  ;(element as HTMLElement).click()
  await settle()
}

async function press(target: EventTarget, key: string, init: KeyboardEventInit = {}): Promise<boolean> {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  await settle()
  return event.defaultPrevented
}

async function type(input: HTMLInputElement, value: string): Promise<void> {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
}

describe('ModelSelect label slot', () => {
  it('replaces the default name in every placement and restores it when the contribution leaves', async () => {
    const labelled: SlotStub = (h, key, owner, opts) => {
      if (key !== 'conversation.input.model.label') return opts?.fallback ?? null
      const share = owner as ModelLabelOwner
      return h.span.attr('data-testid', `${share.placement}-${share.provider.id}`)
        .attr('data-selected', String(share.selected))
        .attr('title', share.provider.name)
        .children(`${share.provider.id}: ${share.model.name}`) as View.Content<never>
    }
    const groups = ['trusted', 'external'].map(id => ({
      id, name: `${id} gateway`, models: [{ id: 'same-model', name: 'Same model' }],
    }))
    const seat = await mountSeat({
      state: { groups, current: { provider: 'trusted', model: 'same-model' } },
      renderSlot: labelled,
    })
    const placed = (placement: string, provider: string): HTMLElement | null =>
      seat.container.querySelector<HTMLElement>(`[data-testid="${placement}-${provider}"]`)
    expect(trigger(seat).getAttribute('aria-label')).toBe('选择模型，当前 Same model')
    expect(placed('trigger', 'trusted')?.textContent).toBe('trusted: Same model')
    expect(placed('trigger', 'trusted')?.getAttribute('title')).toBe('trusted gateway')

    await click(trigger(seat))
    expect(placed('menu', 'trusted')?.textContent).toBe('trusted: Same model')
    await click(cells(seat)[0])
    expect(placed('option', 'trusted')?.textContent).toBe('trusted: Same model')
    expect(placed('option', 'trusted')?.getAttribute('data-selected')).toBe('true')
    expect(placed('option', 'external')?.getAttribute('data-selected')).toBe('false')

    // The contribution goes away: the seat falls back to the catalog names.
    seat.view.setProps({
      t,
      available: true,
      locked: false,
      sources: { directory: seat.directory },
      load: seat.load,
      select: seat.select,
      resolveText,
      renderSlot: fallbackOnly,
    } as never)
    await settle()
    expect(seat.container.querySelector('[data-provider-id]')).not.toBeNull()
    expect(seat.container.querySelector('[data-testid^="option-"]')).toBeNull()
    await press(rows(seat)[0]!, 'Escape')
    expect(trigger(seat).textContent).toBe('Same model')
  })

  it('does not decorate a loading or missing selection with a stale provider', async () => {
    const renderSlot = vi.fn(fallbackOnly)
    const seat = await mountSeat({ state: { groups: [], status: 'loading' }, renderSlot })
    expect(renderSlot).not.toHaveBeenCalled()
    expect(trigger(seat).getAttribute('aria-label')).toBe('正在加载模型…')
    expect(seat.container.querySelector('[data-provider-id]')).toBeNull()
    seat.directory.set(state({ groups: [] }))
    await settle()
    expect(trigger(seat).textContent).toBe('请选择模型')
    expect(renderSlot).not.toHaveBeenCalled()
  })
})

describe('ModelSelect catalog badges', () => {
  const BADGE = { text: { en: 'New', zh: '新' }, tone: 'info' } as const
  const badged = (): Partial<ModelDirectoryState> => ({
    current: { provider: 'deepseek-official', model: 'deepseek-flash' },
    groups: [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [
        { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', badge: BADGE },
        { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
      ],
    }],
  })

  it('places the badge before the trigger name and after names in the menus', async () => {
    const seat = await mountSeat({ state: badged(), resolveText: chinese })
    expect(trigger(seat).getAttribute('aria-label')).toBe('选择模型，当前 DeepSeek-V4.1-Flash')
    expect(trigger(seat).textContent).toBe('新 DeepSeek-V4.1-Flash')
    expect(seat.container.querySelector('[data-tone="info"]')?.textContent).toBe('新')
    await click(trigger(seat))
    const current = cells(seat)[0]!
    expect(current.textContent).toContain('DeepSeek-V4.1-Flash 新')
    await click(current)
    expect(rows(seat).map(row => row.textContent)).toEqual(['DeepSeek-V4.1-Flash 新', 'DeepSeek-V4-Pro'])
  })

  it('hands the badge to a label contribution, which replaces the default rendering', async () => {
    const seat = await mountSeat({
      state: badged(),
      resolveText: chinese,
      renderSlot: (h, key, owner, opts) => {
        if (key !== 'conversation.input.model.label') return opts?.fallback ?? null
        const share = owner as ModelLabelOwner
        return h.span.children(`${share.model.name} [${share.model.badge?.tone ?? 'none'}]`) as View.Content<never>
      },
    })
    expect(trigger(seat).textContent).toBe('DeepSeek-V4.1-Flash [info]')
    expect(seat.container.querySelector('[data-tone="info"]')).toBeNull()
  })
})

describe('ModelSelect reasoning effort', () => {
  it('renders effort names without descriptions and submits the effort as part of the session selection', async () => {
    const seat = await mountSeat({
      select: async (selection: ModelSelection) => {
        seat.directory.set(state({ current: selection }))
        return { ok: true as const, value: undefined }
      },
    })
    expect(trigger(seat).getAttribute('aria-label')).toBe('选择模型，当前 DeepSeek-V4-Flash，推理等级 High')

    await click(trigger(seat))
    await click(cells(seat)[1])
    expect(rows(seat).map(row => row.textContent)).toEqual(['Off', 'High', 'Max'])
    expect(seat.container.textContent).not.toContain('Largest budget')

    await click(rows(seat)[2])
    expect(seat.select).toHaveBeenCalledWith({
      provider: 'deepseek-official',
      model: 'deepseek-v4-flash',
      reasoningEffort: 'max',
    })
    expect(trigger(seat).getAttribute('aria-label')).toBe('选择模型，当前 DeepSeek-V4-Flash，推理等级 Max')
    expect(document.activeElement).toBe(trigger(seat))
  })

  it('offers provider default only when the adapter does not configure a model default', async () => {
    const seat = await mountSeat({
      state: {
        groups: [{
          id: 'provider',
          name: 'Provider',
          models: [{ id: 'model', name: 'Model', reasoning: { efforts: [{ id: 'standard', name: 'Standard' }] } }],
        }],
        current: { provider: 'provider', model: 'model' },
      },
    })
    expect(trigger(seat).getAttribute('aria-label')).toBe('选择模型，当前 Model，推理等级 Default')
    await click(trigger(seat))
    await click(cells(seat)[1])
    expect(rows(seat).map(row => row.textContent)).toEqual(['Default', 'Standard'])
  })

  it('opens model choices without exposing a saved route absent from the catalog', async () => {
    const seat = await mountSeat({ state: { current: { provider: 'deepseek-official', model: 'removed-model' } } })
    expect(trigger(seat).getAttribute('aria-label')).toBe('请选择模型')
    expect(trigger(seat).textContent).toBe('请选择模型')
    await click(trigger(seat))
    await click(cells(seat)[0])
    expect(rows(seat).map(row => row.textContent)).toEqual(['DeepSeek-V4-Flash'])
    expect(seat.container.textContent).not.toContain('Fast catalog description')
    expect(seat.select).not.toHaveBeenCalled()
    expect(seat.directory.getSnapshot().current).toEqual({ provider: 'deepseek-official', model: 'removed-model' })
  })

  it.each(['model', 'provider'])('hides the saved id and effort when the selected %s disappears', async (removed) => {
    const seat = await mountSeat({ state: { retainedEffort: 'High' } })
    expect(trigger(seat).textContent).toContain('DeepSeek-V4-Flash')
    seat.directory.update((snapshot) => {
      snapshot.groups = removed === 'provider' ? [] : snapshot.groups.map(group => ({ ...group, models: [] }))
      snapshot.routable = false
    })
    await settle()
    expect(trigger(seat).textContent).toBe('请选择模型')
    expect(seat.directory.getSnapshot().current).toEqual(state().current)
    await click(trigger(seat))
    await click(cells(seat)[0])
    expect(seat.container.querySelector('[role="status"]')?.textContent).toBe(zh['empty.models'])
    // Escape steps back to the root menu, then closes it.
    await press(menu(seat)!, 'Escape')
    await press(cells(seat)[0]!, 'Escape')
    expect(menu(seat)).toBeNull()
  })

  it.each([null, state().current])('shows loading until the catalog and Session projection are both ready (%j)', async (current) => {
    const seat = await mountSeat({ state: { current, routable: null, groups: [], status: 'loading' } })
    expect(trigger(seat).getAttribute('aria-label')).toBe('正在加载模型…')
    seat.directory.set(state())
    await settle()
    expect(trigger(seat).getAttribute('aria-label')).toBe('选择模型，当前 DeepSeek-V4-Flash，推理等级 High')
  })

  it.each([false, true])('announces rejected selections with ownership guidance only for held writers (%s)', async (sessionInUse) => {
    const groups = [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [
        { id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', reasoning },
        { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
      ],
    }]
    const seat = await mountSeat({
      state: { groups },
      select: async () => {
        const error = sessionInUse
          ? new RemoteError('session/writer-held', 'writer held', { sessionId: brandString<SessionId>('owned') })
          : new RemoteError('session/model-unavailable', 'session already contains images', { provider: 'deepseek-official', model: 'deepseek-v4-pro' })
        seat.directory.set(state({ groups, status: 'error', error: 'unrelated catalog refresh' }))
        return { ok: false as const, error }
      },
    })
    await click(trigger(seat))
    await click(cells(seat)[0])
    await click(rows(seat)[1])
    const toast = await vi.waitFor(() => {
      const element = seat.container.querySelector('[role="alert"]')
      if (element === null) throw new Error('no toast yet')
      return element
    })
    expect(toast.textContent).toBe(sessionInUse
      ? zh['error.sessionInUse']
      : '模型操作失败：session/model-unavailable: session already contains images')
    // A selection failure does not render the in-menu load strip (no Retry).
    expect([...seat.container.querySelectorAll('button')].some(button => button.textContent === '重新加载')).toBe(false)
  })

  it('spins on the trigger and the chosen model row until the selection settles', async () => {
    const groups = [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [
        { id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', reasoning },
        { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
      ],
    }]
    let finish!: () => void
    const settled = new Promise<void>((resolve) => { finish = resolve })
    const seat = await mountSeat({
      state: { groups },
      select: async (selection: ModelSelection) => {
        seat.directory.set(state({ groups, status: 'selecting', pending: selection }))
        await settled
        seat.directory.set(state({ groups, current: selection }))
        return { ok: true as const, value: undefined }
      },
    })
    const spinners = () => seat.container.querySelectorAll('[data-state="ongoing"]')
    await click(trigger(seat))
    await click(cells(seat)[0])
    await click(rows(seat)[1])
    expect(spinners()).toHaveLength(2)
    expect(trigger(seat).getAttribute('aria-busy')).toBe('true')

    // Leaving the pane unmounts the row; the trigger keeps the feedback.
    await press(rows(seat)[0]!, 'Escape')
    expect(rows(seat)).toHaveLength(0)
    expect(spinners()).toHaveLength(1)
    finish()
    await settle()
    await settle()
    expect(spinners()).toHaveLength(0)
    expect(trigger(seat).getAttribute('aria-busy')).toBe('false')
  })

  it('spins on the chosen effort row only', async () => {
    const seat = await mountSeat({
      select: async (selection: ModelSelection) => {
        seat.directory.set(state({ status: 'selecting', pending: selection }))
        return new Promise(() => {})
      },
    })
    await click(trigger(seat))
    await click(cells(seat)[1])
    await click(rows(seat)[2])
    expect(rows(seat).filter(row => row.querySelector('[data-state="ongoing"]') !== null).map(row => row.textContent))
      .toEqual(['Max'])
  })

  it('keeps the menu open for a press inside it and closes it on an outside press', async () => {
    const seat = await mountOpen()
    expect(menu(seat)).not.toBeNull()
    menu(seat)!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    trigger(seat).dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await settle()
    expect(menu(seat)).not.toBeNull()
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await settle()
    expect(menu(seat)).toBeNull()
  })

  it('renders no Agent-bound control for an addressed subagent session', async () => {
    const seat = await mountSeat({ available: false })
    expect(seat.container.querySelector('button')).toBeNull()
    expect(seat.container.textContent).toBe('')
    expect(seat.load).not.toHaveBeenCalled()
  })
})

describe('ModelSelect keyboard walk', () => {
  it('↑↓ walk the rows of the shown pane, wrapping, and stay open', async () => {
    const seat = await mountOpen()
    const rootCells = cells(seat)
    // The walk enters at the first row and wraps around both ends.
    expect(await press(rootCells[0]!, 'ArrowDown')).toBe(true)
    expect(document.activeElement).toBe(rootCells[0])
    await press(rootCells[0]!, 'ArrowDown')
    expect(document.activeElement).toBe(rootCells[1])
    await press(rootCells[1]!, 'ArrowDown')
    expect(document.activeElement).toBe(rootCells[0])

    await click(rootCells[1])
    const efforts = rows(seat)
    expect(efforts.map(row => row.textContent)).toEqual(['Off', 'High', 'Max'])
    await press(efforts[0]!, 'ArrowDown')
    expect(document.activeElement).toBe(efforts[0])
    await press(efforts[0]!, 'ArrowDown')
    expect(document.activeElement).toBe(efforts[1])
    await press(efforts[1]!, 'ArrowDown')
    expect(document.activeElement).toBe(efforts[2])
    await press(efforts[2]!, 'ArrowDown')
    expect(document.activeElement).toBe(efforts[0])
    await press(efforts[0]!, 'ArrowUp')
    expect(document.activeElement).toBe(efforts[2])
    expect(menu(seat)).not.toBeNull()
  })

  it('Tab settles the focused row like Enter and closes the menu', async () => {
    const seat = await mountOpen()
    await click(cells(seat)[1])
    const efforts = rows(seat)
    await press(efforts[0]!, 'ArrowDown')
    await press(efforts[0]!, 'ArrowDown')
    await press(efforts[1]!, 'ArrowDown')
    expect(document.activeElement).toBe(efforts[2])
    expect(await press(efforts[2]!, 'Tab')).toBe(true)
    expect(seat.select).toHaveBeenCalledWith({
      provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'max',
    })
    await vi.waitFor(() => { expect(menu(seat)).toBeNull() })
  })

  it('Shift+Tab leaves a drilled pane and then closes, like Escape', async () => {
    const seat = await mountOpen()
    await click(cells(seat)[1])
    const efforts = rows(seat)
    expect(await press(efforts[0]!, 'Tab', { shiftKey: true })).toBe(true)
    expect(cells(seat)).toHaveLength(2)
    expect(menu(seat)).not.toBeNull()
    await press(cells(seat)[1]!, 'Tab', { shiftKey: true })
    expect(menu(seat)).toBeNull()
  })

  it('a backward step from outside the list enters at the last row', async () => {
    const seat = await mountOpen()
    const [modelCell, effortCell] = cells(seat)
    expect(await press(modelCell!, 'ArrowUp')).toBe(true)
    expect(document.activeElement).toBe(effortCell)
    await press(modelCell!, 'Escape')
    expect(menu(seat)).toBeNull()
    // The closed menu leaves Tab to the browser.
    expect(await press(trigger(seat), 'Tab')).toBe(false)
  })

  it('marks the effort in use as the checked row of a drilled pane', async () => {
    const seat = await mountOpen()
    await click(cells(seat)[1])
    const efforts = rows(seat)
    expect(efforts.map(row => row.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false'])
    await press(efforts[0]!, 'ArrowUp')
    expect(document.activeElement).toBe(efforts[2])
  })

  it('keeps the card navigable when a pane has no rows, and leaves a retry its Tab', async () => {
    const seat = await mountSeat({ state: { groups: [], failures: [], status: 'error', error: 'catalog down' } })
    await click(trigger(seat))
    await click(cells(seat)[0])
    expect(search(seat)).toBeNull()
    expect(menu(seat)).not.toBeNull()

    const retry = [...seat.container.querySelectorAll('button')].find(button => button.textContent === '重试')
    expect(retry).toBeDefined()
    // Opening the menu loaded once; Retry loads again.
    expect(seat.load).toHaveBeenCalledTimes(1)
    await click(retry)
    expect(seat.load).toHaveBeenCalledTimes(2)
    expect(menu(seat)).not.toBeNull()
    await press(menu(seat)!, 'Escape')
    await press(cells(seat)[0]!, 'Escape')
    expect(menu(seat)).toBeNull()
  })

  it('marks the checked model and walks to it in a small catalog', async () => {
    const seat = await mountOpen()
    await click(cells(seat)[0])
    const models = rows(seat)
    expect(models[0]!.getAttribute('aria-checked')).toBe('true')
    expect(search(seat)).toBeNull()
    await press(models[0]!, 'ArrowDown')
    expect(document.activeElement).toBe(models[0])
  })

  it('Escape returns to the root pane, and a second Escape closes it', async () => {
    const seat = await mountOpen()
    await click(cells(seat)[1])
    await press(rows(seat)[0]!, 'Escape')
    expect(cells(seat)).toHaveLength(2)
    expect(menu(seat)).not.toBeNull()
    await press(cells(seat)[1]!, 'Escape')
    expect(menu(seat)).toBeNull()
  })

  it('Escape from the model list lands back on the root cells', async () => {
    const seat = await mountOpen()
    await click(cells(seat)[0])
    await press(rows(seat)[0]!, 'Escape')
    expect(cells(seat)).toHaveLength(2)
    expect(menu(seat)).not.toBeNull()
  })

  it('marks no model when the saved route is absent from a small catalog', async () => {
    const seat = await mountOpen({ state: { current: { provider: 'gone', model: 'gone' } } })
    await click(cells(seat)[0])
    const models = rows(seat)
    expect(models.every(row => row.getAttribute('aria-checked') === 'false')).toBe(true)
    expect(search(seat)).toBeNull()
    await press(models[0]!, 'ArrowDown')
    expect(document.activeElement).toBe(models[0])
  })
})

describe('ModelSelect catalog size', () => {
  it.each([0, 1, 4, 5])('shows search only above four models (%i models)', async (count) => {
    const current = { provider: 'deepseek-official', model: count > 1 ? 'model-2' : 'deepseek-v4-flash' }
    const seat = await mountOpen({ state: { groups: modelGroups(count), current } })
    await click(cells(seat)[0])
    const models = rows(seat)
    expect(models).toHaveLength(count)
    const field = search(seat)
    if (count > 4) {
      expect(field).toBeInstanceOf(HTMLInputElement)
      expect(field!.getAttribute('aria-activedescendant')).toBe(models[1]!.id)
      expect(models.every(row => row.tabIndex === -1)).toBe(true)
    } else {
      expect(field).toBeNull()
      expect(models.every(row => row.tabIndex === 0)).toBe(true)
    }
    if (count > 0 && count <= 4) {
      await press(models[0]!, 'ArrowDown')
      expect(document.activeElement).toBe(models[0])
    }
    if (count === 0) expect(seat.container.querySelector('[role="status"]')?.textContent).toBe(zh['empty.models'])
  })

  it.each([0, 1, 4, 5])('opens an unselected %i-model catalog on search or its first row', async (count) => {
    const seat = await mountOpen({ state: { groups: modelGroups(count), current: null } })
    await click(cells(seat)[0])
    const models = rows(seat)
    expect(models).toHaveLength(count)
    expect(models.every(row => row.getAttribute('aria-checked') === 'false')).toBe(true)
    if (count > 4) expect(search(seat)).not.toBeNull()
    else {
      expect(search(seat)).toBeNull()
      if (count > 0) {
        await press(models[0]!, 'ArrowDown')
        expect(document.activeElement).toBe(models[0])
      }
    }
  })

  it.each([true, false])('keeps the typed query across a catalog that shrinks below the search threshold (checked: %s)', async (checked) => {
    const current = { provider: 'deepseek-official', model: checked ? 'model-3' : 'removed' }
    const seat = await mountOpen({ state: { groups: modelGroups(5), current } })
    await click(cells(seat)[0])
    const field = search(seat)!
    await type(field, 'Model 5')
    expect(rows(seat)).toHaveLength(1)

    seat.directory.set(state({ groups: modelGroups(4), current }))
    await settle()
    expect(search(seat)).toBeNull()
    expect(byLabel(seat, '清除搜索')).toBeNull()
    const models = rows(seat)
    expect(models).toHaveLength(4)

    seat.directory.set(state({ groups: modelGroups(5), current }))
    await settle()
    const restored = search(seat)!
    // The typed query outlives the pane that hid the field.
    expect(restored.value).toBe('Model 5')
    expect(rows(seat)).toHaveLength(1)
    expect(restored.getAttribute('aria-activedescendant'))
      .toBe(rows(seat)[0]!.id)
  })

  it('moves actual row focus with arrows, leaves Enter native, and selects with Tab in a small catalog', async () => {
    const seat = await mountOpen({
      state: { groups: modelGroups(4), current: { provider: 'deepseek-official', model: 'model-2' } },
    })
    await click(cells(seat)[0])
    const models = () => rows(seat)
    // The walk enters at the top of the list, then wraps around both ends.
    expect(await press(models()[0]!, 'ArrowDown')).toBe(true)
    expect(document.activeElement).toBe(models()[0])
    await press(models()[0]!, 'ArrowDown')
    expect(document.activeElement).toBe(models()[1])
    await press(models()[1]!, 'ArrowDown')
    expect(document.activeElement).toBe(models()[2])
    await press(models()[2]!, 'ArrowDown')
    expect(document.activeElement).toBe(models()[3])
    await press(models()[3]!, 'ArrowDown')
    expect(document.activeElement).toBe(models()[0])
    await press(models()[0]!, 'ArrowUp')
    expect(document.activeElement).toBe(models()[3])
    await press(models()[3]!, 'ArrowUp')
    expect(document.activeElement).toBe(models()[2])
    expect(models()[2]!.hasAttribute('data-highlighted')).toBe(true)
    expect(await press(models()[2]!, 'Enter')).toBe(false)
    expect(await press(models()[2]!, 'ArrowLeft')).toBe(false)
    expect(document.activeElement).toBe(models()[2])
    expect(seat.select).not.toHaveBeenCalled()
    expect(await press(models()[2]!, 'Tab')).toBe(true)
    expect(seat.select).toHaveBeenCalledWith({ provider: 'deepseek-official', model: 'model-3' })
    await vi.waitFor(() => { expect(document.activeElement).toBe(trigger(seat)) })
    expect(menu(seat)).toBeNull()
  })

  it.each(['Escape', 'Tab'])('leaves a small model pane with %s and returns to its root cells', async (key) => {
    const seat = await mountOpen({ state: { groups: modelGroups(4) } })
    await click(cells(seat)[0])
    const row = rows(seat)[0]!
    expect(await press(row, key, { shiftKey: key === 'Tab' })).toBe(true)
    expect(cells(seat)).toHaveLength(2)
    expect(seat.select).not.toHaveBeenCalled()
    await press(cells(seat)[0]!, key, { shiftKey: key === 'Tab' })
    expect(menu(seat)).toBeNull()
  })
})

describe('ModelSelect search', () => {
  it('clears search when reopening an unselected large catalog', async () => {
    const seat = await mountOpen({ state: { groups: modelGroups(5), current: null } })
    await click(cells(seat)[0])
    const field = search(seat)!
    await type(field, 'zzzz')
    // The pane steps back to the root menu, and the menu closes.
    await press(field, 'Escape')
    expect(cells(seat)).toHaveLength(1)
    await press(cells(seat)[0]!, 'Escape')
    expect(menu(seat)).toBeNull()
    await click(trigger(seat))
    await click(cells(seat)[0])
    expect(search(seat)!.value).toBe('')
    expect(rows(seat)).toHaveLength(5)
  })

  it('hides empty provider headings and announces an empty catalog', async () => {
    const seat = await mountOpen({
      state: { groups: [...state().groups, { id: 'empty', name: 'Empty Provider', models: [] }] },
    })
    await click(cells(seat)[0])
    expect(headings(seat)).toEqual(['DeepSeek'])
    seat.directory.set(state({ groups: [] }))
    await settle()
    expect(seat.container.querySelector('[role="status"]')?.textContent).toBe(zh['empty.models'])
  })

  it.each(['Enter', 'Tab'])('keeps typing focus while arrows wrap across groups and %s accepts the highlight', async (key) => {
    const seat = await mountOpen({
      state: {
        current: { provider: 'deepseek-official', model: 'beta' },
        groups: [
          { id: 'deepseek-official', name: 'DeepSeek', models: [{ id: 'alpha', name: 'Alpha' }, { id: 'beta', name: 'Beta' }] },
          { id: 'other', name: 'Other', models: [
            { id: 'delta', name: 'Delta' }, { id: 'epsilon', name: 'Epsilon' }, { id: 'gamma', name: 'Gamma' },
          ] },
        ],
      },
    })
    await click(cells(seat)[0])
    const field = search(seat)!
    expect(field).toBeInstanceOf(HTMLInputElement)
    // The catalog opens unfiltered, so the pane starts on the checked row.
    expect(field.getAttribute('aria-activedescendant')).toBe(rows(seat)[1]!.id)
    await press(field, 'ArrowDown')
    expect(field.getAttribute('aria-activedescendant')).toBe(rows(seat)[2]!.id)
    await press(field, 'ArrowDown')
    expect(field.getAttribute('aria-activedescendant')).toBe(rows(seat)[3]!.id)
    await press(field, 'ArrowDown')
    expect(field.getAttribute('aria-activedescendant')).toBe(rows(seat)[4]!.id)
    await press(field, 'ArrowDown')
    expect(field.getAttribute('aria-activedescendant')).toBe(rows(seat)[4]!.id)
    // The highlight stops at the last row instead of wrapping.
    await press(field, 'ArrowDown')
    expect(field.getAttribute('aria-activedescendant')).toBe(rows(seat)[4]!.id)
    await press(field, 'ArrowUp')
    expect(field.getAttribute('aria-activedescendant')).toBe(rows(seat)[3]!.id)
    expect(rows(seat)[3]!.hasAttribute('data-highlighted')).toBe(true)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    expect(await press(field, 'ArrowLeft')).toBe(false)
    expect(await press(field, 'ArrowRight')).toBe(false)
    await press(field, 'ArrowDown', { isComposing: true })
    expect(field.getAttribute('aria-activedescendant')).toBe(rows(seat)[3]!.id)
    await type(field, 'alp')
    expect(field.getAttribute('aria-activedescendant')).toBe(rows(seat)[0]!.id)
    await type(field, 'zzzz')
    expect(rows(seat)).toHaveLength(0)
    // The highlight names no rendered row.
    expect(seat.container.querySelector(`[id="${field.getAttribute('aria-activedescendant')}"]`)).toBeNull()
    await press(field, 'Enter')
    expect(seat.select).not.toHaveBeenCalled()
    await click(byLabel(seat, '清除搜索'))
    expect(field.getAttribute('aria-activedescendant')).toBe(rows(seat)[1]!.id)
    // Walk the highlight across the group boundary onto the last model.
    await press(field, 'ArrowDown')
    await press(field, 'ArrowDown')
    await press(field, 'ArrowDown')
    expect(field.getAttribute('aria-activedescendant')).toBe(rows(seat)[4]!.id)
    await press(field, key)
    expect(seat.select).toHaveBeenCalledWith({ provider: 'other', model: 'gamma' })
    await vi.waitFor(() => { expect(menu(seat)).toBeNull() })
  })

  it('filters model names fuzzily, hides empty groups, clears on reopening, and selects a result', async () => {
    const seat = await mountOpen({
      state: {
        groups: [
          ...modelGroups(4),
          { id: 'other', name: 'Other', models: [{ id: 'gemini', name: 'Gemini Flash' }] },
        ],
      },
    })
    await click(cells(seat)[0])
    const field = search(seat)!
    await type(field, '  GMFL  ')
    expect(rows(seat).map(row => row.textContent)).toEqual(['Gemini Flash'])
    expect(headings(seat)).toEqual(['Other'])
    expect(trigger(seat).textContent).toContain('DeepSeek-V4-Flash')
    await type(field, 'zzzz')
    expect(seat.container.querySelector('[role="status"]')?.textContent).toBe('没有匹配的模型。')
    expect(rows(seat)).toHaveLength(0)
    expect(await press(field, 'ArrowDown')).toBe(true)
    await click(byLabel(seat, '清除搜索'))
    expect(field.value).toBe('')
    expect(byLabel(seat, '清除搜索')).toBeNull()
    expect(rows(seat)).toHaveLength(5)
    await type(field, 'gmfl')
    await press(field, 'Escape')
    await click(cells(seat)[0])
    expect(search(seat)!.value).toBe('')
    const reopened = search(seat)!
    await type(reopened, 'gmfl')
    const row = rows(seat)[0]!
    expect(row.textContent).toBe('Gemini Flash')
    await press(reopened, 'ArrowDown')
    expect(reopened.getAttribute('aria-activedescendant')).toBe(row.id)
    await press(reopened, 'Tab')
    await vi.waitFor(() => { expect(menu(seat)).toBeNull() })
    expect(seat.select).toHaveBeenCalledWith({ provider: 'other', model: 'gemini' })
  })
})

it('hides the inherited effort until a listed model is selected', async () => {
  const seat = await mountSeat({ state: { current: null, routable: false, retainedEffort: 'High' } })
  expect(trigger(seat).getAttribute('aria-label')).toBe('请选择模型')
  expect(trigger(seat).hasAttribute('disabled')).toBe(false)
  await expect(`${trigger(seat).textContent}\n`).toMatchFileSnapshot('./expected/unselected-model.txt')
  expect(trigger(seat).textContent).not.toContain('High')
  await click(trigger(seat))
  await click(cells(seat)[0])
  expect(rows(seat).map(row => row.textContent)).toEqual(['DeepSeek-V4-Flash'])
  expect(search(seat)).toBeNull()
  const row = rows(seat)[0]!
  await press(row, 'Escape')
  expect(cells(seat)).toHaveLength(1)
  await press(cells(seat)[0]!, 'Escape')
  expect(menu(seat)).toBeNull()
  await click(trigger(seat))
  await click(cells(seat)[0])
  expect(search(seat)).toBeNull()
  await press(rows(seat)[0]!, 'ArrowDown')
  expect(document.activeElement).toBe(rows(seat)[0])
})

it('places official models before third-party models', async () => {
  const groups = ['custom', 'deepseek-official', 'another'].map(id => ({
    id, name: id, models: [1, 2].map(index => ({ id: `${id}-${index}`, name: `${id}-${index}` })),
  }))
  const seat = await mountOpen({ state: { current: null, groups } })
  await click(cells(seat)[0])
  const names = rows(seat).map(row => row.textContent)
  expect(names).toEqual([
    'deepseek-official-1', 'deepseek-official-2',
    'custom-1', 'custom-2', 'another-1', 'another-2',
  ])
  expect(groups.map(group => group.id)).toEqual(['custom', 'deepseek-official', 'another'])
  await expect(`${names.join('\n')}\n`).toMatchFileSnapshot('./expected/official-first.txt')
})

it('restores the model name after the directory drops and regains its provider', async () => {
  const groups = [{ id: 'gateway', name: 'My Gateway', models: [{ id: 'gateway-flash', name: 'Gateway Flash', reasoning }] }]
  const selected = { provider: 'gateway', model: 'gateway-flash', reasoningEffort: 'high' }
  const seat = await mountSeat({ state: { current: selected, groups, retainedEffort: 'High' } })
  expect(trigger(seat).textContent).toBe('Gateway FlashHigh')
  seat.directory.update((snapshot) => { snapshot.groups = []; snapshot.routable = false })
  await settle()
  expect(trigger(seat).textContent).toBe('请选择模型')
  seat.directory.update((snapshot) => { snapshot.groups = groups; snapshot.routable = true })
  await settle()
  expect(trigger(seat).textContent).toBe('Gateway FlashHigh')
  expect(seat.directory.getSnapshot().current).toEqual(selected)
})

it('closes the menu when a contributed option dismisses it', async () => {
  const dismissed: ModelMenuOptions[] = []
  const seat = await mountSeat({
    renderSlot: (_h, key, owner, opts) => {
      if (key !== 'conversation.input.model.options') return opts?.fallback ?? null
      dismissed.push(owner as ModelMenuOptions)
      return null
    },
  })
  await click(trigger(seat))
  expect(menu(seat)).not.toBeNull()
  expect(dismissed.at(-1)?.dismiss).toBeTypeOf('function')
  dismissed.at(-1)!.dismiss()
  await settle()
  expect(menu(seat)).toBeNull()
})
