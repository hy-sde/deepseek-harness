// @vitest-environment jsdom
import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { FontSettingsGroup } from '../src/client/FontSettingsGroup.ts'
import { createFontRowStore } from '../src/client/settings-store.ts'
import { mount, settle } from './native-row.ts'

afterEach(() => { document.body.replaceChildren() })

const COPY: Record<string, string> = {
  'fontSize.more': 'More font settings',
  'fontSize.text.title': 'Font size',
  'fontFamily.code.title': 'Code font',
  'fontFamily.terminal.title': 'Terminal font',
  'fontSize.code.increase': 'Increase code font size',
  'fontSize.terminal.decrease': 'Decrease terminal font size',
}

async function render() {
  const store = createFontRowStore().create()
  store.actions.sync({ text: 14, code: 11, terminal: 13 }, { text: '', code: '"Iosevka"', terminal: '' }, 0)
  const setFontFamily = vi.fn()
  const setFontSize = vi.fn()
  const container = document.body.appendChild(document.createElement('div'))
  await mount(FontSettingsGroup, {
    store: new SnapshotAtoms().of(store),
    t: (key: string) => COPY[key] ?? key,
    setFontFamily,
    setFontSize,
  }, container)
  const header = [...container.querySelectorAll<HTMLButtonElement>('button')]
    .find(item => item.getAttribute('aria-label') === 'More font settings')!
  return { setFontFamily, setFontSize, container, header }
}

describe('FontSettingsGroup', () => {
  it('starts collapsed and toggles the font rows from the font-size row', async () => {
    const g = await render()
    expect(g.container.textContent).toContain('Font size')
    expect(g.header.getAttribute('aria-expanded')).toBe('false')
    expect(g.container.querySelector('input')).toBeNull()
    g.header.click()
    await Effect.runPromise(settle)
    const opened = g.container.querySelector<HTMLButtonElement>('button[aria-label="More font settings"]')!
    expect(opened.getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById(opened.getAttribute('aria-controls')!)).not.toBeNull()
    const fields = [...g.container.querySelectorAll<HTMLInputElement>('input')]
    expect(fields).toHaveLength(3)
    expect(fields.find(field => field.getAttribute('aria-label') === 'Code font')!.value).toBe('"Iosevka"')
    opened.click()
    await Effect.runPromise(settle)
    expect(g.container.querySelector('input')).toBeNull()
  })

  it('routes each row write to its role', async () => {
    const g = await render()
    g.header.click()
    await Effect.runPromise(settle)
    const terminal = [...g.container.querySelectorAll<HTMLInputElement>('input')]
      .find(field => field.getAttribute('aria-label') === 'Terminal font')!
    terminal.value = 'Hack'
    terminal.dispatchEvent(new FocusEvent('blur'))
    expect(g.setFontFamily).toHaveBeenCalledWith('terminal', '"Hack"')
    const increase = [...g.container.querySelectorAll<HTMLButtonElement>('button')]
      .find(item => item.getAttribute('aria-label') === 'Increase code font size')!
    increase.click()
    await Effect.runPromise(settle)
    expect(g.setFontSize).toHaveBeenCalledWith('code', 12)
    const decrease = [...g.container.querySelectorAll<HTMLButtonElement>('button')]
      .find(item => item.getAttribute('aria-label') === 'Decrease terminal font size')!
    decrease.click()
    await Effect.runPromise(settle)
    expect(g.setFontSize).toHaveBeenCalledWith('terminal', 12)
  })
})
