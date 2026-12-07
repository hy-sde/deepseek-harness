// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { DatePicker } from '../src/client/DatePicker.ts'
import { ClockPicker } from '../src/client/ClockPicker.ts'
import { mountNative, settle } from './native.ts'

const t = (key: string): string => key === 'time.locale' ? 'en' : key
let dispose: (() => void) | undefined
afterEach(async () => { await dispose?.(); dispose = undefined; document.body.innerHTML = '' })

describe('DatePicker', () => {
  it('opens on the stored day and moves that selection with a pick', async () => {
    const mounted = await mountNative(DatePicker, {
      anchorName: '--date', value: '2026-03-11', t, anchor: () => null, onPick: () => { }, onClose: () => { },
    })
    dispose = mounted.dispose
    await settle()
    expect(mounted.container.querySelector('[data-picker-day="11"]')?.getAttribute('tabindex')).toBe('0')
    const next = mounted.container.querySelector('[data-picker-day="12"]')
    ;(next as HTMLElement).click()
    await settle()
    expect(mounted.container.querySelector('[data-picker-day="12"]')?.getAttribute('tabindex')).toBe('0')
  })

  it('changes months with the navigation controls', async () => {
    const mounted = await mountNative(DatePicker, {
      anchorName: '--date', value: '2026-03-11', t, anchor: () => null, onPick: () => { }, onClose: () => { },
    })
    dispose = mounted.dispose
    await settle()
    const nextMonth = mounted.container.querySelector('[aria-label="timing.nextMonth"]')
    ;(nextMonth as HTMLElement).click()
    await settle()
    expect(mounted.container.querySelector('[data-picker-day="11"]')?.getAttribute('aria-selected')).toBe('false')
  })
})

describe('ClockPicker', () => {
  it('selects one hour option and keeps the rest of the clock', async () => {
    const mounted = await mountNative(ClockPicker, {
      anchorName: '--clock', value: '09:30:15', t, anchor: () => null, onPick: () => { }, onClose: () => { },
    })
    dispose = mounted.dispose
    await settle()
    expect(mounted.container.querySelector('[data-clock-column="0"][data-clock-index="9"]')?.getAttribute('tabindex')).toBe('0')
    const eleven = mounted.container.querySelector('[data-clock-column="0"][data-clock-index="11"]')
    ;(eleven as HTMLElement).click()
    await settle()
    expect(mounted.container.querySelector('[data-clock-column="0"][data-clock-index="11"]')?.getAttribute('tabindex')).toBe('0')
  })

  it('hides the seconds column when the rule has no seconds', async () => {
    const mounted = await mountNative(ClockPicker, {
      anchorName: '--clock', value: '09:30:00', seconds: false, t, anchor: () => null, onPick: () => { }, onClose: () => { },
    })
    dispose = mounted.dispose
    await settle()
    expect(mounted.container.querySelectorAll('[role="listbox"]')).toHaveLength(2)
  })
})
