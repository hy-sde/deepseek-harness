// @vitest-environment jsdom
import { BrowserHost } from '@effect/ui/html'
import { Effect } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { LanguageRow } from '../src/client/LanguageRow.ts'
import { createLanguageRowStore } from '../src/client/settings-store.ts'

afterEach(() => { document.body.replaceChildren() })

const OPTIONS = [{ id: 'zh', label: '中文' }, { id: 'en', label: 'English' }]

const settle = Effect.promise(() => {
  const { promise, resolve } = Promise.withResolvers<undefined>()
  setTimeout(() => { resolve(undefined) }, 30)
  return promise
})

function mount(active = 'en') {
  const store = createLanguageRowStore().create()
  store.actions.sync(active, OPTIONS, 0)
  const setLocale = vi.fn()
  const container = document.body.appendChild(document.createElement('div'))
  const props = {
    store: new SnapshotAtoms().of(store),
    t: (key: string) => key === 'language.title' ? 'Language' : key,
    setLocale,
  }
  return Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(LanguageRow, props, container).pipe(Effect.provide(AtomRegistry.layer))
    return { store, setLocale, container, root }
  })))
}

describe('LanguageRow', () => {
  it('shows the title and the active locale label on the selector pill', async () => {
    const { container } = await mount('en')
    expect(container.textContent).toContain('Language')
    const trigger = container.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!
    expect(trigger.textContent).toContain('English')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })

  it('opens the menu, selects a locale, and closes', async () => {
    const { container, setLocale } = await mount('en')
    const trigger = container.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!
    trigger.click()
    await Effect.runPromise(settle)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const zh = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent === '中文')!
    zh.click()
    await Effect.runPromise(settle)
    expect(setLocale).toHaveBeenCalledWith('zh')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })

  it('closes on outside pointerdown without selecting', async () => {
    const { container, setLocale } = await mount('en')
    container.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!.click()
    await Effect.runPromise(settle)
    expect(document.querySelector('[role="menuitem"]')).not.toBeNull()
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    await Effect.runPromise(settle)
    expect(document.querySelector('[role="menuitem"]')).toBeNull()
    expect(setLocale).not.toHaveBeenCalled()
  })

  it('follows store changes; an unknown active id falls back to the id itself', async () => {
    const { store, container } = await mount('en')
    const trigger = () => container.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!
    await Effect.runPromise(Effect.sync(() => { store.actions.sync('zh', OPTIONS, 1) }))
    await Effect.runPromise(settle)
    expect(trigger().textContent).toContain('中文')
    await Effect.runPromise(Effect.sync(() => { store.actions.sync('fr', OPTIONS, 2) }))
    await Effect.runPromise(settle)
    expect(trigger().textContent).toContain('fr')
  })
})
