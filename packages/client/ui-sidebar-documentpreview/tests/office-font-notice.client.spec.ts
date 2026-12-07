// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { makeTranslate } from './helpers.ts'
import { FontNotice, type FontNoticeProps } from '../src/client/office/FontNotice.ts'
import { en, zh } from '../src/client/office/locales.ts'
import { mountNative, settle } from './native.ts'

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
})
afterEach(() => { vi.unstubAllGlobals() })

function props(overrides: Partial<FontNoticeProps> = {}): FontNoticeProps {
  return { fonts: ['Consolas', 'Missing Serif'], t: makeTranslate(en), ...overrides }
}

const warning = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-office-font-warning] button')!
const dialog = (root: HTMLElement) => root.querySelector<HTMLElement>('[role="dialog"]')

it('opens details, restores focus on Escape or close, and dismisses outside without stealing focus', async () => {
  const view = await mountNative(FontNotice, props())
  const more = warning(view.container)
  more.click()
  await settle()
  const panel = dialog(view.container)!
  expect(panel.textContent).toContain('Consolas')
  expect(panel.textContent).toContain('Missing Serif')
  expect(document.activeElement).toBe(panel)
  panel.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }))
  expect(dialog(view.container)).toBe(panel)
  panel.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
  await settle()
  expect(dialog(view.container)).toBeNull()
  expect(document.activeElement).toBe(more)
  more.click()
  await settle()
  view.container.querySelector<HTMLButtonElement>(`button[aria-label="${en.closeDetails}"]`)!.click()
  await settle()
  expect(warning(view.container)).toBe(more)
  expect(view.container.querySelector('[role="status"]')).toBeNull()
  expect(document.activeElement).toBe(more)
  more.click()
  await settle()
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  await settle()
  expect(dialog(view.container)).toBeNull()
  more.click()
  await settle()
  more.click()
  await settle()
  expect(dialog(view.container)).toBeNull()
})

it('keeps details open while focus moves inside them and closes when focus leaves the notice', async () => {
  const view = await mountNative(FontNotice, props())
  const more = warning(view.container)
  more.click()
  await settle()
  const panel = dialog(view.container)!
  panel.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: view.container.querySelector(`button[aria-label="${en.closeDetails}"]`) }))
  await settle()
  expect(dialog(view.container)).toBe(panel)
  panel.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: more }))
  await settle()
  expect(dialog(view.container)).toBe(panel)
  panel.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }))
  await settle()
  expect(dialog(view.container)).toBeNull()
})

it('shows a warning without automatically opening details or remembering that they were viewed', async () => {
  const view = await mountNative(FontNotice, props())
  const more = warning(view.container)
  expect(more.getAttribute('aria-expanded')).toBe('false')
  expect(dialog(view.container)).toBeNull()
  more.click()
  await settle()
  view.container.querySelector<HTMLButtonElement>(`button[aria-label="${en.closeDetails}"]`)!.click()
  await settle()
  expect(warning(view.container)).toBe(more)
  view.setProps(props())
  await settle()
  expect(warning(view.container).getAttribute('aria-expanded')).toBe('false')
  expect(dialog(view.container)).toBeNull()
})

it('has localized copy and does not reserve a notice for fonts that are available', async () => {
  const view = await mountNative(FontNotice, props({ t: makeTranslate(zh) }))
  warning(view.container).click()
  await settle()
  expect(dialog(view.container)?.getAttribute('aria-labelledby')).toContain('-title')
  expect(view.container.textContent).toContain(zh.missingFontsTitle)
  view.setProps(props({ fonts: [], t: makeTranslate(zh) }))
  await settle()
  expect(view.container.querySelector('[data-office-font-warning]')).toBeNull()
  expect(dialog(view.container)).toBeNull()
})
