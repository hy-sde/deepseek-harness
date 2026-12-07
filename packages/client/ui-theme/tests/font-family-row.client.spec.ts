// @vitest-environment jsdom
import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { FontFamilyRow } from '../src/client/FontFamilyRow.ts'
import { createFontRowStore, type FontRowStore } from '../src/client/settings-store.ts'
import { normalizeFontFamily, type FontRole } from '../src/theme-settings.ts'
import { mount, settle } from './native-row.ts'

afterEach(() => { document.body.replaceChildren() })

const COPY: Record<string, string> = {
  'fontFamily.code.title': 'Code font',
  'fontFamily.code.description': 'Used for code',
  'fontFamily.placeholder': 'Default',
}

type FontStoreInstance = ReturnType<FontRowStore['create']>

async function render(kind: FontRole = 'code', code = '') {
  const store = createFontRowStore().create()
  store.actions.sync({ text: 14, code: 11, terminal: 13 }, { text: '', code, terminal: '' }, 0)
  const setFontFamily = vi.fn()
  const container = document.body.appendChild(document.createElement('div'))
  await mount(FontFamilyRow, {
    store: new SnapshotAtoms().of(store),
    t: (key: string) => COPY[key] ?? key,
    role: kind,
    setFontFamily,
  }, container)
  const field = container.querySelector<HTMLInputElement>('input')!
  return { store, setFontFamily, container, field }
}

function fireEnter(field: HTMLInputElement, init: KeyboardEventInit & { keyCode?: number } = {}) {
  const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init })
  if (init.keyCode !== undefined) Object.defineProperty(event, 'keyCode', { value: init.keyCode })
  field.dispatchEvent(event)
}

function sync(store: FontStoreInstance, families: { text: string; code: string; terminal: string }, revision = 1) {
  return Effect.runPromise(Effect.sync(() => {
    store.actions.sync({ text: 14, code: 11, terminal: 13 }, families, revision)
  }))
}

describe('normalizeFontFamily', () => {
  it('quotes family names, keeps generic keywords, and drops empty names', () => {
    expect(normalizeFontFamily(" 'JetBrains Mono' ,, MONOSPACE, ui-monospace ")).toBe('"JetBrains Mono", MONOSPACE, ui-monospace')
    expect(normalizeFontFamily(' , ')).toBe('')
  })

  it('removes characters that could escape the string or the boot script, and is idempotent', () => {
    const list = normalizeFontFamily('Fira\\"Code</style>\u0007, Sarasa  Mono SC')
    expect(list).toBe('"FiraCode/style", "Sarasa Mono SC"')
    expect(normalizeFontFamily(list)).toBe(list)
  })
})

describe('FontFamilyRow', () => {
  it('shows the role copy and the persisted list, with a default placeholder', async () => {
    const { container, field } = await render('code', '"Iosevka"')
    expect(container.textContent).toContain('Used for code')
    expect(field.value).toBe('"Iosevka"')
    expect(field.placeholder).toBe('Default')
  })

  it('commits the normalized list on blur and shows it in the field', async () => {
    const b = await render()
    b.field.value = 'Fira Code, monospace'
    b.field.dispatchEvent(new FocusEvent('blur'))
    expect(b.setFontFamily).toHaveBeenCalledWith('"Fira Code", monospace')
    expect(b.field.value).toBe('"Fira Code", monospace')
  })

  it('ignores Enter while an input method is composing', async () => {
    const b = await render()
    b.field.value = '思源'
    fireEnter(b.field, { isComposing: true })
    fireEnter(b.field, { keyCode: 229 })
    expect(b.setFontFamily).not.toHaveBeenCalled()
    expect(b.field.value).toBe('思源')
  })

  it('commits on Enter and follows later store changes', async () => {
    const b = await render('code', '"Iosevka"')
    b.field.focus()
    b.field.value = ''
    fireEnter(b.field)
    expect(b.setFontFamily).toHaveBeenCalledWith('')
    fireEnter(b.field, { key: 'a' })
    expect(b.setFontFamily).toHaveBeenCalledOnce()
    await sync(b.store, { text: '', code: '"Hack"', terminal: '' })
    await Effect.runPromise(settle)
    expect(b.field.value).toBe('"Hack"')
    await sync(b.store, { text: '', code: '"Stale"', terminal: '' })
    await Effect.runPromise(settle)
    expect(b.field.value).toBe('"Hack"')
  })
})
