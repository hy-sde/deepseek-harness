// @vitest-environment jsdom
/** Turn rail virtualization, fades, previews, follow, and jump dispatch. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionSeq } from '@deepseek-ai/dsh-session/types'
import type { TurnRailItem } from '../src/client/chat/turn-rail-items.ts'
import { TurnNavigator } from '../src/client/chat/TurnNavigator.ts'
import { mountNative, settle } from './native.ts'
import type { NativeMount } from './native.ts'
import css from '../src/client/chat/TurnNavigator.module.css'

const t = (key: string, values?: Record<string, unknown>) =>
  key === 'chat.turnNavigation.jump' || key === 'chat.turnNavigation.jumpLoad'
    ? `Jump to turn ${String(values?.turn)}`
    : key

const items: readonly TurnRailItem[] = Array.from({ length: 100 }, (_, index) => ({
  turn: index + 1,
  prompt: `Prompt ${String(index + 1)}`,
  response: `Response ${String(index + 1)}`,
  anchor: { kind: 'loaded', key: `node-${String(index + 1)}` },
}))

let mounted: NativeMount | undefined
let height: PropertyDescriptor | undefined
beforeEach(() => {
  height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 100 })
})
afterEach(async () => {
  await mounted?.dispose()
  mounted = undefined
  if (height === undefined) delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight
  else Object.defineProperty(HTMLElement.prototype, 'clientHeight', height)
  document.body.replaceChildren()
})

describe('TurnNavigator', () => {
  it('renders a virtual window and follows the active turn', async () => {
    mounted = await mountNative(TurnNavigator, { items, activeTurn: 50, busyTurn: 50, onNavigate: () => {}, t })
    await settle()
    const marks = [...mounted.container.querySelectorAll<HTMLElement>(`.${css.mark}`)]
    expect(marks.length).toBeGreaterThan(0)
    expect(marks.length).toBeLessThan(items.length)
    const indexes = marks.map(mark => Number(mark.dataset.index))
    expect(indexes).toContain(49)
    expect(indexes).toContain(50)
    expect(mounted.container.querySelector(`.${css.markActive}`)?.getAttribute('aria-current')).toBe('true')
    expect(mounted.container.querySelector(`.${css.markBusy}`)?.getAttribute('aria-busy')).toBe('true')
    expect(mounted.container.querySelector(`.${css.scroller}.${css.fadeTop}`)).not.toBeNull()
    expect(mounted.container.querySelector(`.${css.scroller}.${css.fadeBottom}`)).not.toBeNull()
  })

  it('shows pointer previews and dispatches the clicked turn', async () => {
    const onNavigate = vi.fn()
    mounted = await mountNative(TurnNavigator, { items, activeTurn: 1, busyTurn: null, onNavigate, t })
    await settle()
    const mark = mounted.container.querySelector<HTMLElement>('[data-index="3"]')
    mark?.focus()
    await settle()
    expect(mounted.container.querySelector('[role=tooltip]')?.textContent).toContain('Prompt 4')
    mark?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(onNavigate).toHaveBeenCalledWith(items[3])
    mark?.blur()
    await settle()
    expect(mounted.container.querySelector('[role=tooltip]')).toBeNull()
  })

  it('renders no rail for fewer than two turns', async () => {
    mounted = await mountNative(TurnNavigator, { items: items.slice(0, 1), activeTurn: null, busyTurn: null, onNavigate: () => {}, t })
    expect(mounted.container.querySelector(`.${css.frame}`)).toBeNull()
  })

  it('marks unloaded turns as history jumps', async () => {
    mounted = await mountNative(TurnNavigator, {
      items: [
        { turn: 1, prompt: '', response: '', anchor: { kind: 'unloaded', seq: SessionSeq(10) } },
        { turn: 2, prompt: '', response: '', anchor: { kind: 'loaded', key: 'k' } },
      ],
      activeTurn: null,
      busyTurn: null,
      onNavigate: () => {},
      t,
    })
    await settle()
    expect(mounted.container.querySelector(`.${css.markUnloaded}`)?.getAttribute('aria-label')).toBe('Jump to turn 1')
  })
})
