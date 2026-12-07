// @vitest-environment jsdom
import { BrowserHost } from '@effect/ui/html'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { SegmentedControl } from '../src/SegmentedControl.tsx'
import { nativeDOM, settle } from './native-controls.ts'

const options = [
  { value: 'catalog', label: 'Catalog' }, { value: 'custom', label: 'Custom' }, { value: 'import', label: 'Import' },
]
const props = { id: 'add', value: 'catalog', options, label: 'Add mode', className: 'placed' }

describe('SegmentedControl', () => {
  it('preserves named tablist, roving tab stops, panel links and sliding indicator placement', () => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(SegmentedControl, { ...props, value: 'import' }, container)
    const list = container.querySelector<HTMLElement>('[role="tablist"]')!
    expect(list.getAttribute('aria-label')).toBe('Add mode')
    expect(list.classList.contains('placed')).toBe(true)
    expect(list.classList.length).toBeGreaterThan(1)
    expect(list.style.getPropertyValue('--dsh-segment-count')).toBe('3')
    expect(list.style.getPropertyValue('--dsh-segment-index')).toBe('2')
    expect(list.querySelectorAll('[role="tab"]')).toHaveLength(3)
    for (const option of options) {
      const tab = container.querySelector<HTMLButtonElement>(`#add-${option.value}`)!
      expect(tab.getAttribute('aria-selected')).toBe(String(option.value === 'import'))
      expect(tab.tabIndex).toBe(option.value === 'import' ? 0 : -1)
      expect(tab.getAttribute('aria-controls')).toBe(`add-${option.value}-panel`)
    }
  })))

  it('requests clicked options without changing owner-held selection and ignores an already selected option', () => nativeDOM(container => Effect.gen(function*() {
    const selected: string[] = []
    yield* BrowserHost.mountEffect(SegmentedControl, props, container, { onEmit: (event) => { selected.push(event.value) } })
    container.querySelector<HTMLButtonElement>('#add-custom')!.click()
    yield* settle
    expect(selected).toEqual(['custom'])
    container.querySelector<HTMLButtonElement>('#add-catalog')!.click()
    yield* settle
    expect(selected).toEqual(['custom'])
    expect(container.querySelector('[aria-selected="true"]')?.id).toBe('add-catalog')
  })))

  it('refuses disabled options, preserves their reason and locks every segment when disabled', () => nativeDOM(container => Effect.gen(function*() {
    const selected: string[] = []
    const root = yield* BrowserHost.mountEffect(SegmentedControl, {
      ...props, options: [options[0]!, { value: 'custom', label: 'Custom', disabled: true, title: 'No protocol is mounted' }],
    }, container, { onEmit: (event) => { selected.push(event.value) } })
    const locked = container.querySelector<HTMLButtonElement>('#add-custom')!
    expect(locked.disabled).toBe(true)
    expect(locked.title).toBe('No protocol is mounted')
    locked.click()
    yield* settle
    expect(selected).toEqual([])
    root.setProps({ ...props, disabled: true })
    yield* settle
    for (const tab of container.querySelectorAll<HTMLButtonElement>('[role="tab"]')) expect(tab.disabled).toBe(true)
    container.querySelector<HTMLButtonElement>('#add-custom')!.click()
    yield* settle
    expect(selected).toEqual([])
  })))

  it.each([
    ['ArrowRight', 'catalog'], ['ArrowDown', 'catalog'], ['ArrowLeft', 'custom'], ['ArrowUp', 'custom'],
    ['Home', 'catalog'], ['End', undefined], ['Enter', undefined], ['a', undefined],
  ] as const)('walks or ignores %s from the selected tab', (key, expected) => nativeDOM(container => Effect.gen(function*() {
    const selected: string[] = []
    yield* BrowserHost.mountEffect(SegmentedControl, { ...props, value: 'import' }, container, {
      onEmit: (event) => { selected.push(event.value) },
    })
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    container.querySelector('#add-import')!.dispatchEvent(event)
    yield* settle
    expect(selected).toEqual(expected === undefined ? [] : [expected])
    expect(event.defaultPrevented).toBe(key !== 'Enter' && key !== 'a')
  })))

  it('skips locked options for arrows, Home and End, and ignores walks with only the selected option enabled', () => nativeDOM(container => Effect.gen(function*() {
    const selected: string[] = []
    const root = yield* BrowserHost.mountEffect(SegmentedControl, {
      ...props, options: [options[0]!, { value: 'custom', label: 'Custom', disabled: true }, options[2]!],
    }, container, { onEmit: (event) => { selected.push(event.value) } })
    for (const key of ['ArrowRight', 'End']) {
      container.querySelector('#add-catalog')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      yield* settle
    }
    expect(selected).toEqual(['import', 'import'])
    selected.length = 0
    root.setProps({ ...props, value: 'import', options: [{ value: 'catalog', label: 'Catalog', disabled: true }, options[1]!, options[2]!] })
    yield* settle
    container.querySelector('#add-import')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    yield* settle
    expect(selected).toEqual(['custom'])
    selected.length = 0
    root.setProps({ ...props, value: 'custom', options: [
      { value: 'catalog', label: 'Catalog', disabled: true }, options[1]!, { value: 'import', label: 'Import', disabled: true },
    ] })
    yield* settle
    for (const key of ['Home', 'End', 'ArrowRight']) {
      container.querySelector('#add-custom')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      yield* settle
    }
    expect(selected).toEqual([])
  })))

  it('moves focus after the owner adopts a selection without stealing focus from outside', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(SegmentedControl, props, container)
    const catalog = container.querySelector<HTMLButtonElement>('#add-catalog')!
    catalog.focus()
    catalog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    yield* settle
    expect(document.activeElement).toBe(catalog)
    root.setProps({ ...props, value: 'custom' })
    yield* settle
    expect(document.activeElement).toBe(container.querySelector('#add-custom'))
    const outside = document.createElement('button')
    container.append(outside)
    outside.focus()
    root.setProps({ ...props, value: 'import' })
    yield* settle
    expect(document.activeElement).toBe(outside)
  })))

  it('never submits a surrounding form', () => nativeDOM(container => Effect.gen(function*() {
    const form = document.createElement('form')
    container.append(form)
    let submits = 0
    form.addEventListener('submit', (event) => { event.preventDefault(); submits += 1 })
    yield* BrowserHost.mountEffect(SegmentedControl, props, form)
    form.querySelector<HTMLButtonElement>('#add-custom')!.click()
    yield* settle
    expect(submits).toBe(0)
  })))
})
