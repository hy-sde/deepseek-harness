// @vitest-environment jsdom
/**
 * The settings nav renders one glyph per row, including every row that falls
 * back to the shared gear.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate, mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { SettingsRoot } from '../src/client/SettingsRoot.ts'
import { createSettingsShellStore } from '../src/client/shell-store.ts'
import { en } from '../src/client/locales.ts'

beforeEach(() => {
  // jsdom ships no CSS.escape; the tooltip id resolver needs one.
  vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
})

let mounted: ComponentMount<object> | undefined

afterEach(async () => {
  vi.unstubAllGlobals()
  await mounted?.dispose()
  mounted = undefined
})

type Row = { id: string; order: number; label: string }

/**
 * Mount the shell with two contributed sections whose ids have no glyph of
 * their own, so their rows and General share the fallback gear.
 * @returns the mounted shell.
 */
async function mountShell() {
  const rows: Row[] = [
    { id: 'general', order: 0, label: 'General' },
    { id: 'alpha', order: 10, label: 'Alpha' },
    { id: 'beta', order: 20, label: 'Beta' },
  ]
  const activeId = brandString<SessionId>('active-session')
  const sections = createSnapshotStore(rows)
  const onboardingSteps = createSnapshotStore([])
  const sessions = createSnapshotStore({
    phase: 'ready',
    byId: { [activeId]: { id: activeId, blank: true, retainedBy: { mainView: 1 } } },
  })
  const desktopUpdate = createSnapshotStore({ failed: false, opening: false })
  const connectionState = createSnapshotStore('connected')
  const shortcuts = createSnapshotStore([])
  // A seat with no stand-in renders its owner fallback inline, as the specs that
  // drive the shell's own slots do; that is where two gear glyphs meet.
  const renderSlot = (
    _h: unknown,
    name: string,
    _owner: { openSettings(): void },
    opts?: { fallback?: unknown },
  ) => {
    if (name === 'settings.trigger') return 'Settings'
    if (name === 'settings.launcher') return opts?.fallback
    if (name === 'settings.section.icon') return opts?.fallback
    return undefined
  }
  const shell = createSettingsShellStore().create()
  const props = {
    store: shell.store,
    actions: shell.actions,
    sources: { sections, onboardingSteps, sessions, shortcuts, desktopUpdate, connectionState },
    wide: true,
    reconnect: () => {},
    openDesktopUpdate: () => {},
    t: makeTranslate(en),
    renderSlot,
    renderFactorySlot: () => undefined,
  }
  mounted = await mountComponent(SettingsRoot as never, props as never)
  await settle()
}

it('gives every row that falls back to the gear its own glyph', async () => {
  await mountShell()
  const trigger = document.querySelector<HTMLButtonElement>('button[aria-label="Settings"]')
  if (trigger === null) throw new Error('the shell rendered no settings trigger')
  trigger.click()
  await settle()
  const labels = ['General', 'Alpha', 'Beta']
  const cells = [...document.querySelectorAll('nav button')]
  expect(cells.map(cell => cell.textContent)).toEqual(labels)
  for (const cell of cells) {
    expect(cell.querySelector('svg')?.getAttribute('data-icon')).toBe('dsw-icon-settings-outline-medium')
  }
})
