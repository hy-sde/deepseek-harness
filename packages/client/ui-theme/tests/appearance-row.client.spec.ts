// @vitest-environment jsdom
import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { AppearanceRow } from '../src/client/AppearanceRow.ts'
import { createAppearanceRowStore } from '../src/client/settings-store.ts'
import type { ThemePreference } from '../src/client/index.ts'
import { mount, settle } from './native-row.ts'

afterEach(() => { document.body.replaceChildren() })

const COPY: Record<string, string> = {
  'appearance.title': 'Appearance',
  'appearance.light': 'Light',
  'appearance.dark': 'Dark',
  'appearance.system': 'System',
}

async function render(preference: ThemePreference = 'system') {
  const store = createAppearanceRowStore().create()
  store.actions.sync(preference, 0)
  const setTheme = vi.fn()
  const container = document.body.appendChild(document.createElement('div'))
  await mount(AppearanceRow, {
    store: new SnapshotAtoms().of(store),
    t: (key: string) => COPY[key] ?? key,
    setTheme,
  }, container)
  const button = (name: RegExp) => [...container.querySelectorAll<HTMLButtonElement>('button')].find(item => name.test(item.textContent ?? ''))!
  return { store, setTheme, container, button }
}

describe('AppearanceRow', () => {
  it('renders the title and three cubes with the preference cube selected', async () => {
    const { container, button } = await render('dark')
    expect(container.textContent).toContain('Appearance')
    expect(button(/Dark/).getAttribute('aria-pressed')).toBe('true')
    expect(button(/Light/).getAttribute('aria-pressed')).toBe('false')
    expect(button(/System/).getAttribute('aria-pressed')).toBe('false')
  })

  it('click drives setTheme; selection follows the store mirror, not the click echo', async () => {
    const b = await render('dark')
    b.button(/Light/).click()
    await Effect.runPromise(settle)
    expect(b.setTheme).toHaveBeenCalledWith('light')
    expect(b.button(/Dark/).getAttribute('aria-pressed')).toBe('true')
    await Effect.runPromise(Effect.sync(() => { b.store.actions.sync('light', 1) }))
    await Effect.runPromise(settle)
    expect(b.button(/Light/).getAttribute('aria-pressed')).toBe('true')
    expect(b.button(/Dark/).getAttribute('aria-pressed')).toBe('false')
  })
})
