// @vitest-environment jsdom
import { BrowserHost } from '@effect/ui/html'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { SegmentedTabs } from '../src/SegmentedTabs.tsx'
import { nativeDOM, settle } from './native-controls.ts'

const items = [
  { value: 'details', label: 'Details', id: 'details-tab', panelId: 'details-panel' },
  { value: 'examples', label: 'Examples', id: 'examples-tab', panelId: 'examples-panel' },
  { value: 'limits', label: 'Limits', id: 'limits-tab', panelId: 'limits-panel' },
] as const

describe('SegmentedTabs', () => {
  it('requests a selection while the caller owns value, panels and tab identity', () => nativeDOM(container => Effect.gen(function*() {
    const selected: string[] = []
    const root = yield* BrowserHost.mountEffect(SegmentedTabs, { items, value: 'details', label: 'Help' }, container, {
      onEmit: (event) => { selected.push(event.value) },
    })
    const examples = container.querySelector<HTMLButtonElement>('#examples-tab')!
    examples.click()
    yield* settle
    expect(selected).toEqual(['examples'])
    expect(container.querySelector('[aria-selected="true"]')?.textContent).toBe('Details')
    expect(container.querySelector('[role="tabpanel"]')).toBeNull()
    root.setProps({ items, value: 'examples', label: 'Help' })
    yield* settle
    expect(container.querySelector('#examples-tab')).toBe(examples)
    expect(examples.getAttribute('aria-selected')).toBe('true')
    expect(examples.getAttribute('aria-controls')).toBe('examples-panel')
    expect(examples.tabIndex).toBe(0)
    expect(container.querySelector<HTMLButtonElement>('#details-tab')!.tabIndex).toBe(-1)
    expect(container.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe('Help')
  })))

  it.each(['sm', 'md'] as const)('%s moves focus and selection with arrows, Home and End while leaving Tab alone', size => nativeDOM(container => Effect.gen(function*() {
    const selected: string[] = []
    const root = yield* BrowserHost.mountEffect(SegmentedTabs, { items, value: 'details', label: 'Help', size }, container, {
      onEmit: (event) => { selected.push(event.value) },
    })
    const bubbled: string[] = []
    container.addEventListener('keydown', (event) => { bubbled.push(event.key) })
    container.querySelector<HTMLButtonElement>('#details-tab')!.focus()
    for (const [from, key, to] of [
      ['details', 'ArrowLeft', 'limits'], ['limits', 'ArrowRight', 'details'],
      ['details', 'ArrowRight', 'examples'], ['examples', 'End', 'limits'], ['limits', 'Home', 'details'],
    ] as const) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      container.querySelector(`#${from}-tab`)!.dispatchEvent(event)
      yield* settle
      expect(event.defaultPrevented).toBe(true)
      expect(selected.at(-1)).toBe(to)
      expect(document.activeElement).toBe(container.querySelector(`#${to}-tab`))
      root.setProps({ items, value: to, label: 'Help', size })
      yield* settle
      expect(container.querySelector(`#${to}-tab`)?.getAttribute('aria-selected')).toBe('true')
      expect(container.querySelector<HTMLButtonElement>(`#${to}-tab`)!.tabIndex).toBe(0)
    }
    expect(bubbled).toEqual([])
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    container.querySelector('#details-tab')!.dispatchEvent(tab)
    yield* settle
    expect(tab.defaultPrevented).toBe(false)
    expect(bubbled).toEqual(['Tab'])
    expect(container.querySelector('[aria-selected="true"]')?.id).toBe('details-tab')
  })))
})
