// @vitest-environment jsdom
/** Chat preference rows: selector choices and browser-gated link destination. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Atom } from 'effect/reactivity'
import { PreferenceRow } from '../src/client/settings/PreferenceRow.ts'
import { LinkOpeningRow } from '../src/client/settings/LinkOpeningRow.ts'
import { click, mountNative, settle, text } from './native.ts'
import type { NativeMount } from './native.ts'

const t = (key: string) => {
  const table: Record<string, string> = {
    'settings.links.title': 'Link destination',
    'settings.links.description': 'Choose where links open.',
    'settings.links.sidebar': 'Sidebar',
    'settings.links.newTab': 'New tab',
  }
  return table[key] ?? key
}

let mounted: NativeMount | undefined
afterEach(async () => {
  await mounted?.dispose()
  mounted = undefined
  document.body.replaceChildren()
})

describe('PreferenceRow', () => {
  it('reports the picked option and closes the menu', async () => {
    const onSelect = vi.fn()
    mounted = await mountNative(PreferenceRow, {
      title: 'Mode',
      description: 'Pick one',
      value: 'compact',
      selectedLabel: 'Compact',
      options: [{ id: 'compact', label: 'Compact' }, { id: 'detailed', label: 'Detailed' }],
      onSelect,
      t,
    })
    expect(text(mounted.container)).toContain('Compact')
    click(mounted.container.querySelector('[aria-haspopup="menu"]'))
    await settle()
    const rows = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    const detailed = rows.find(row => row.textContent?.includes('Detailed'))
    click(detailed)
    await settle()
    expect(onSelect).toHaveBeenCalledWith('detailed')
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })
})

describe('LinkOpeningRow', () => {
  it('hides the destination row without a Browser tab kind', async () => {
    mounted = await mountNative(LinkOpeningRow, {
      sources: { linkOpening: Atom.make('new-tab'), browserAvailable: Atom.make(false) },
      setLinkOpening: () => {},
      t,
    })
    await settle()
    expect(text(mounted.container)).toBe('')
  })

  it('shows the accepted destination and reports a new one', async () => {
    const setLinkOpening = vi.fn()
    mounted = await mountNative(LinkOpeningRow, {
      sources: { linkOpening: Atom.make('new-tab'), browserAvailable: Atom.make(true) },
      setLinkOpening,
      t,
    })
    await settle()
    expect(text(mounted.container)).toContain('New tab')
    click(mounted.container.querySelector('[aria-haspopup="menu"]'))
    await settle()
    const rows = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    click(rows.find(row => row.textContent?.includes('Sidebar')))
    await settle()
    expect(setLinkOpening).toHaveBeenCalledWith('sidebar')
  })
})
