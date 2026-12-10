// @vitest-environment jsdom
/**
 * Model-menu detail panes on the native renderer: a contributed root option
 * opens its keyed pane under that pane's title, the pane and the root option
 * share the menu controls (locked while a model save is pending), and Escape,
 * Tab and an outside press leave the pane the way the menu closes.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { ModelMenuControls, ModelMenuOptions } from '../src/client/slots.ts'
import type { ModelDirectoryState } from '../src/client/directory.ts'
import { ModelSelect } from '../src/client/ModelSelect.ts'
import { en } from '../src/client/locales.ts'

const t = makeTranslate(en)

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

async function press(target: EventTarget, key: string, init: KeyboardEventInit = {}): Promise<boolean> {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  await settle()
  return event.defaultPrevented
}

const PANE_TITLE = 'Fixture settings'

/** The owner share each contributed seat received on its latest render. */
interface Shares {
  options?: ModelMenuOptions
  pane?: ModelMenuControls
  entryKey?: string | undefined
}

/**
 * Mount the seat with a contributed root option and its keyed pane.
 * @returns the mount, its directory store, and the latest owner shares.
 */
async function mountSeat() {
  const directory = createSnapshotStore<ModelDirectoryState>({
    current: { provider: 'fixture', model: 'fixture' }, routable: true,
    groups: [{ id: 'fixture', name: 'Fixture', models: [{ id: 'fixture', name: 'Fixture' }] }],
    failures: [], status: 'ready', pending: null, error: null,
  })
  const shares: Shares = {}
  const change = vi.fn()
  const select = vi.fn()
  const load = vi.fn()
  const view = await mountComponent(ModelSelect as never, {
    t,
    available: true,
    locked: false,
    sources: { directory },
    load,
    select,
    resolveText: (text: string | { en?: string }) => typeof text === 'string' ? text : text.en ?? '',
    renderSlot: (h: Html.H<never>, key: string, owner: object, opts?: { fallback?: View.Content<never>; entryKey?: string }) => {
      if (key === 'conversation.input.model.options') {
        shares.options = owner as ModelMenuOptions
        return h.button.attr('type', 'button').attr('role', 'menuitem')
          .attr('data-model-menu-pane', 'fixture').children(PANE_TITLE) as View.Content<never>
      }
      if (key === 'conversation.input.model.pane') {
        shares.pane = owner as ModelMenuControls
        shares.entryKey = opts?.entryKey
        return h.span.children(
          h.button.attr('type', 'button').attr('role', 'switch').attr('aria-checked', 'false')
            .children('Fixture setting'),
          h.p.children('Fixture explanation'),
        ) as View.Content<never>
      }
      return opts?.fallback ?? null
    },
  } as never)
  mounts.push(view)
  await settle()
  const open = async (): Promise<void> => {
    const trigger = view.container.querySelector('button')
    if (!(trigger instanceof HTMLButtonElement)) throw new Error('no trigger')
    trigger.click()
    await settle()
  }
  const openPane = async (): Promise<void> => {
    shares.options!.openPane({ key: 'fixture', title: PANE_TITLE })
    await settle()
  }
  return { view, directory, shares, change, select, load, open, openPane }
}

describe('model menu detail pane', () => {
  it('opens the keyed pane under its title and returns to the root menu on Escape', async () => {
    const seat = await mountSeat()
    await seat.open()
    expect(seat.view.container.querySelector('[data-model-menu-pane="fixture"]')?.textContent).toBe(PANE_TITLE)
    await seat.openPane()
    expect(seat.shares.entryKey).toBe('fixture')
    const surface = seat.view.container.querySelector<HTMLElement>('[data-model-menu][role="group"]')
    expect(surface).not.toBeNull()
    expect(surface!.querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('false')
    expect(surface!.textContent).toContain('Fixture explanation')

    await press(seat.view.container.querySelector('[role="switch"]')!, 'Escape')
    expect(seat.view.container.querySelector('[role="switch"]')).toBeNull()
    // The root menu is back: its model cell plus the contributed option.
    expect(seat.view.container.querySelectorAll('[role="menuitem"]')).toHaveLength(2)
    // A second Escape closes the menu itself.
    await press(seat.view.container.querySelector('[role="menuitem"]')!, 'Escape')
    expect(seat.view.container.querySelector('[data-model-menu]')).toBeNull()
    expect(seat.change).not.toHaveBeenCalled()
    expect(seat.select).not.toHaveBeenCalled()
  })

  it('closes the menu and returns focus to the trigger on Tab from a pane', async () => {
    const seat = await mountSeat()
    await seat.open()
    await seat.openPane()
    await press(seat.view.container.querySelector('[role="switch"]')!, 'Tab')
    expect(seat.view.container.querySelector('[data-model-menu]')).toBeNull()
    expect(document.activeElement).toBe(seat.view.container.querySelector('button'))
    expect(seat.change).not.toHaveBeenCalled()
  })

  it('closes a pane on an outside press and keeps it for a press inside', async () => {
    const seat = await mountSeat()
    await seat.open()
    await seat.openPane()
    const explanation = [...seat.view.container.querySelectorAll('p')]
      .find(node => node.textContent === 'Fixture explanation')
    expect(explanation).toBeDefined()
    explanation!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    await settle()
    expect(seat.view.container.querySelector('[role="switch"]')).not.toBeNull()
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    await settle()
    expect(seat.view.container.querySelector('[data-model-menu]')).toBeNull()
  })

  it('locks the contributed controls while a model save is pending', async () => {
    const seat = await mountSeat()
    await seat.open()
    expect(seat.shares.options!.locked).toBe(false)
    seat.directory.update((snapshot) => { snapshot.pending = { provider: 'fixture', model: 'fixture' } })
    await settle()
    expect(seat.shares.options!.locked).toBe(true)
    seat.directory.update((snapshot) => { snapshot.pending = null })
    await settle()
    await seat.openPane()
    expect(seat.shares.pane!.locked).toBe(false)
    seat.directory.update((snapshot) => { snapshot.pending = { provider: 'fixture', model: 'fixture' } })
    await settle()
    expect(seat.shares.pane!.locked).toBe(true)
  })
})
