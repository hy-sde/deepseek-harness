// @vitest-environment jsdom
import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { FontSizeRow } from '../src/client/FontSizeRow.ts'
import { createFontRowStore, type FontRowStore } from '../src/client/settings-store.ts'
import type { FontRole } from '../src/theme-settings.ts'
import { mount, settle } from './native-row.ts'

afterEach(() => { document.body.replaceChildren() })

const COPY: Record<string, string> = {
  'fontSize.text.title': 'Font size',
  'fontSize.text.description': 'Only affects conversation content',
  'fontSize.text.increase': 'Increase font size',
  'fontSize.text.decrease': 'Decrease font size',
  'fontSize.more': 'More font settings',
  'fontSize.terminal.increase': 'Increase terminal font size',
  'fontSize.terminal.decrease': 'Decrease terminal font size',
}

async function render(fontSize = 14, role: FontRole = 'text', expander?: { open: boolean; controls: string }) {
  const store = createFontRowStore().create()
  store.actions.sync({ text: 14, code: 11, terminal: 13, [role]: fontSize }, { text: '', code: '', terminal: '' }, 0)
  const setFontSize = vi.fn()
  const container = document.body.appendChild(document.createElement('div'))
  await mount(FontSizeRow, {
    store: new SnapshotAtoms().of(store),
    t: (key: string) => COPY[key] ?? key,
    role,
    setFontSize,
    expander,
  }, container)
  const arrow = (name: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find(item => item.getAttribute('aria-label') === name)!
  return { store, setFontSize, container, arrow }
}

type FontStoreInstance = ReturnType<FontRowStore['create']>

function sync(store: FontStoreInstance, sizes: { text: number; code: number; terminal: number }) {
  return Effect.runPromise(Effect.sync(() => {
    store.actions.sync(sizes, { text: '', code: '', terminal: '' }, 1)
  }))
}

describe('FontSizeRow', () => {
  it('renders the title and the current size with both arrows enabled mid-range', async () => {
    const { container, arrow } = await render(14)
    expect(container.textContent).toContain('Font size')
    expect(container.textContent).toContain('Only affects conversation content')
    expect(container.textContent).toContain('14')
    expect(arrow('Increase font size').disabled).toBe(false)
    expect(arrow('Decrease font size').disabled).toBe(false)
  })

  it('renders the group disclosure beside the decrease arrow when the expander is set', async () => {
    const { container } = await render(14, 'text', { open: true, controls: 'font-settings' })
    expect(container.textContent).toContain('Font size')
    const expander = container.querySelector<HTMLButtonElement>('button[aria-label="More font settings"]')!
    expect(expander.getAttribute('aria-expanded')).toBe('true')
    expect(expander.getAttribute('aria-controls')).toBe('font-settings')
    expect(container.querySelectorAll('svg[data-icon="dsw-icon-chevron-down-outline-regular"]')).toHaveLength(2)
  })

  it('arrow clicks step by 1; display follows the store mirror, not the click echo', async () => {
    const b = await render(14)
    b.arrow('Increase font size').click()
    await Effect.runPromise(settle)
    expect(b.setFontSize).toHaveBeenCalledWith(15)
    expect(b.container.textContent).toContain('14')
    await sync(b.store, { text: 15, code: 11, terminal: 13 })
    await Effect.runPromise(settle)
    expect(b.container.textContent).toContain('15')
    b.arrow('Decrease font size').click()
    expect(b.setFontSize).toHaveBeenCalledWith(14)
  })

  it('disables the outward arrow at each bound', async () => {
    const b = await render(21)
    b.arrow('Increase font size').click()
    expect(b.setFontSize).toHaveBeenCalledWith(22)
    await sync(b.store, { text: 22, code: 11, terminal: 13 })
    await Effect.runPromise(settle)
    expect(b.arrow('Increase font size').disabled).toBe(true)
    expect(b.arrow('Decrease font size').disabled).toBe(false)
    document.body.replaceChildren()
    const c = await render(11)
    c.arrow('Decrease font size').click()
    expect(c.setFontSize).toHaveBeenCalledWith(10)
    await sync(c.store, { text: 10, code: 11, terminal: 13 })
    await Effect.runPromise(settle)
    expect(c.arrow('Increase font size').disabled).toBe(false)
    expect(c.arrow('Decrease font size').disabled).toBe(true)
  })

  it('reads its own role and bounds from the shared store', async () => {
    const b = await render(20, 'terminal')
    expect(b.container.textContent).toContain('20')
    expect(b.arrow('Increase terminal font size').disabled).toBe(true)
    b.arrow('Decrease terminal font size').click()
    expect(b.setFontSize).toHaveBeenCalledWith(19)
  })
})
