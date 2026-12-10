// @vitest-environment jsdom
/** The sidebar settings launcher: items, shortcut keycap, and menu behavior. */
import { afterEach, expect, it, vi } from 'vitest'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots'
import { cleanup, fireEvent, keyDown, mountNative, screen, settle } from './native-mount.ts'
import { AccountMenu, type AccountMenuProps } from '../src/client/AccountMenu.ts'
import type {} from '../src/client/index.ts'
import { en, ja, zh, type AccountKey } from '../src/client/locales.ts'

afterEach(cleanup)
const globals = {} as GlobalStandardProps

function propsOf(copy: typeof en | typeof zh | typeof ja, overrides: Partial<AccountMenuProps> = {}): AccountMenuProps {
  return {
    ...globals, wide: true, openSettings: vi.fn(),
    t: (key: string) => copy[key as AccountKey], ...overrides,
  } as never as AccountMenuProps
}

async function mountMenu(props: AccountMenuProps) {
  await mountNative(AccountMenu, props)
  await settle()
}

it.each([en, zh, ja])('offers only Settings from the launcher menu', async (copy) => {
  const openSettings = vi.fn()
  await mountMenu(propsOf(copy, { openSettings }))
  const trigger = screen.getByRole('button', { name: copy.menu })
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(trigger)
  await settle()
  const items = screen.getAllByRole('menuitem')
  expect(items).toHaveLength(1)
  expect(screen.getByRole('menu').style.visibility).not.toBe('hidden')
  expect(items[0]!.textContent).toBe(copy.settings)
  expect(screen.getByRole('button', { name: copy.menu }).getAttribute('aria-expanded')).toBe('true')
  fireEvent.click(items[0]!)
  await settle()
  expect(openSettings).toHaveBeenCalledOnce()
  expect(screen.getByRole('button', { name: copy.menu }).getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(screen.getByRole('button', { name: copy.menu }))
})

it('hands focus back to the launcher before it opens Settings', async () => {
  // The panel records the launcher as the focus it restores when it closes, so a
  // selection that opens the panel must move focus first and open second.
  const focusedAtOpen: (Element | null)[] = []
  const openSettings = vi.fn(() => { focusedAtOpen.push(document.activeElement) })
  await mountMenu(propsOf(en, { openSettings }))
  fireEvent.click(screen.getByRole('button', { name: en.menu }))
  await settle()
  fireEvent.click(screen.getAllByRole('menuitem')[0]!)
  await settle()
  expect(openSettings).toHaveBeenCalledOnce()
  expect(focusedAtOpen).toHaveLength(1)
  expect(focusedAtOpen[0]).toBe(screen.getByRole('button', { name: en.menu }))
})

it.each([false, true])('keeps the rail flag on the icon-only trigger (wide: %s)', async (wide) => {
  await mountMenu(propsOf(en, { wide }))
  const trigger = screen.getByRole('button', { name: en.menu })
  expect(trigger.dataset.collapsed).toBe(String(!wide))
  expect(trigger.textContent).toBe('')
})

it('shows the settings shortcut as a keycap', async () => {
  await mountMenu(propsOf(en, { settingsShortcut: { keys: ['⌘', ','] } }))
  fireEvent.click(screen.getByRole('button', { name: en.menu }))
  await settle()
  expect(screen.getByRole('menuitem', { name: en.settings }).textContent).toContain('⌘')
})

it('omits the shortcut keycap when none is configured', async () => {
  await mountMenu(propsOf(en))
  fireEvent.click(screen.getByRole('button', { name: en.menu }))
  await settle()
  expect(screen.getByRole('menuitem', { name: en.settings }).textContent).toBe(en.settings)
})

it('dismisses on Escape without opening settings', async () => {
  const openSettings = vi.fn()
  await mountMenu(propsOf(en, { openSettings }))
  fireEvent.click(screen.getByRole('button', { name: en.menu }))
  await settle()
  expect(screen.getAllByRole('menuitem')).toHaveLength(1)
  keyDown(document, { key: 'Escape' })
  await settle()
  expect(screen.queryByRole('menuitem')).toBeNull()
  expect(openSettings).not.toHaveBeenCalled()
})
