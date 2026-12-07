// @vitest-environment jsdom
/** Native behavior specs for the shipped Session row actions and dialogs. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { en as commonEn } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import { en } from '../src/client/locales.ts'
import { PinSessionRowButton } from '../src/client/session-actions/PinSession.ts'
import { ArchiveSessionRowButton, SessionArchiveConfirmDialog } from '../src/client/session-actions/ArchiveSession.ts'
import { SessionRenameDialog } from '../src/client/session-actions/RenameSession.ts'
import type { SessionArchiveConfirmRequest, SessionRenameTarget } from '../src/client/contract/slots.ts'

const SID = brandString<SessionId>('one')
const t = makeTranslate(en, commonEn) as never

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  })
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {} })))
})

afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const set = (...ids: string[]): ReadonlySet<SessionId> => new Set(ids.map(id => brandString<SessionId>(id)))
const access = (allowed = true) => ({ sessionAccess: () => createSnapshotStore(allowed) })

function rowProps(extra: Record<string, unknown>) {
  return {
    sessionId: SID, t,
    sources: { pinned: createSnapshotStore(set()), archived: createSnapshotStore(set()) },
    keyedSources: access(),
    ...extra,
  }
}

function button(container: HTMLElement, name: string): HTMLButtonElement {
  const found = container.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)
  if (found === null) throw new Error(`no button ${name}: ${container.innerHTML}`)
  return found
}

describe('pin action', () => {
  it('toggles the pin and reflects membership', async () => {
    const pinSession = vi.fn(), unpinSession = vi.fn()
    const mount = await mountComponent(PinSessionRowButton as never, rowProps({ pinSession, unpinSession }) as never)
    button(mount.container, t('menu.pinSession')).click()
    expect(pinSession).toHaveBeenCalledWith(SID)
    await mount.setProps(rowProps({
      pinSession, unpinSession,
      sources: { pinned: createSnapshotStore(set('one')), archived: createSnapshotStore(set()) },
    }) as never)
    await settle()
    button(mount.container, t('menu.unpinSession')).click()
    expect(unpinSession).toHaveBeenCalledWith(SID)
    await mount.dispose()
  })

  it('offers nothing on archived rows or when access refuses the toggle', async () => {
    const archived = await mountComponent(PinSessionRowButton as never, rowProps({
      pinSession: vi.fn(), unpinSession: vi.fn(),
      sources: { pinned: createSnapshotStore(set()), archived: createSnapshotStore(set('one')) },
    }) as never)
    expect(archived.container.querySelector('button')).toBeNull()
    await archived.dispose()
    const refused = await mountComponent(PinSessionRowButton as never, rowProps({
      pinSession: vi.fn(), unpinSession: vi.fn(), keyedSources: access(false),
    }) as never)
    expect(refused.container.querySelector('button')).toBeNull()
    await refused.dispose()
  })
})

describe('archive action', () => {
  it('archives and restores according to membership', async () => {
    const archiveSession = vi.fn(), unarchiveSession = vi.fn()
    const mount = await mountComponent(ArchiveSessionRowButton as never, rowProps({ archiveSession, unarchiveSession }) as never)
    button(mount.container, t('menu.archiveSession')).click()
    expect(archiveSession).toHaveBeenCalledWith(SID)
    await mount.setProps(rowProps({
      archiveSession, unarchiveSession,
      sources: { pinned: createSnapshotStore(set()), archived: createSnapshotStore(set('one')) },
    }) as never)
    await settle()
    button(mount.container, t('menu.unarchiveSession')).click()
    expect(unarchiveSession).toHaveBeenCalledWith(SID)
    await mount.dispose()
  })

  it('checks restore access separately from archive access', async () => {
    const mount = await mountComponent(ArchiveSessionRowButton as never, rowProps({
      archiveSession: vi.fn(), unarchiveSession: vi.fn(),
      sources: { pinned: createSnapshotStore(set()), archived: createSnapshotStore(set()) },
      keyedSources: { sessionAccess: (_id: SessionId, action: string) => createSnapshotStore(action === 'workspace/unarchiveSession') },
    }) as never)
    expect(mount.container.querySelector('button')).toBeNull()
    await mount.dispose()
  })
})

describe('SessionRenameDialog', () => {
  const request = (title = 'Old name'): SessionRenameTarget => ({ sessionId: SID, currentTitle: title })

  function props(target: SessionRenameTarget | null, renameSession = vi.fn(async () => {}), settleSessionRename = vi.fn()) {
    return {
      t,
      sources: { renameRequest: createSnapshotStore(target) },
      renameSession, settleSessionRename,
    }
  }

  it('renders nothing until a request arrives and seeds the draft', async () => {
    const empty = await mountComponent(SessionRenameDialog as never, props(null) as never)
    expect(empty.container.querySelector('input')).toBeNull()
    await empty.dispose()
    const mount = await mountComponent(SessionRenameDialog as never, props(request()) as never)
    await settle()
    const input = mount.container.querySelector<HTMLInputElement>('input')
    expect(input?.value).toBe('Old name')
    await mount.dispose()
  })

  it('renames with the trimmed title and settles', async () => {
    const renameSession = vi.fn(async () => {}), settleSessionRename = vi.fn()
    const mount = await mountComponent(SessionRenameDialog as never, props(request(), renameSession, settleSessionRename) as never)
    const input = mount.container.querySelector<HTMLInputElement>('input')!
    input.value = '  New name  '
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    const confirm = [...mount.container.querySelectorAll('button')].find(candidate => candidate.textContent === t('rename'))
    confirm?.click()
    await settle()
    expect(renameSession).toHaveBeenCalledWith(SID, 'New name')
    expect(settleSessionRename).toHaveBeenCalled()
    await mount.dispose()
  })

  it('keeps the dialog open and surfaces a rejection', async () => {
    const renameSession = vi.fn(async () => { throw new Error('name taken') })
    const settleSessionRename = vi.fn()
    const mount = await mountComponent(SessionRenameDialog as never, props(request(), renameSession, settleSessionRename) as never)
    const confirm = [...mount.container.querySelectorAll('button')].find(candidate => candidate.textContent === t('rename'))
    confirm?.click()
    await settle()
    expect(mount.container.querySelector('[role="alert"]')?.textContent).toContain('name taken')
    expect(settleSessionRename).not.toHaveBeenCalled()
    await mount.dispose()
  })
})

describe('SessionArchiveConfirmDialog', () => {
  const request: SessionArchiveConfirmRequest = {
    sessionId: SID,
    displayTitle: 'Session title',
    activity: [{ kind: 'turn', items: [{ id: 'turn-1' }] }] as never,
  }

  function props(target: SessionArchiveConfirmRequest | null, stopAndArchiveSession = vi.fn(async () => {}),
    settleSessionArchive = vi.fn()) {
    return {
      t,
      sources: { archiveRequest: createSnapshotStore(target) },
      stopAndArchiveSession, settleSessionArchive,
    }
  }

  it('renders nothing until asked, then stops and archives on confirm', async () => {
    const stopAndArchiveSession = vi.fn(async () => {}), settleSessionArchive = vi.fn()
    const empty = await mountComponent(SessionArchiveConfirmDialog as never, props(null) as never)
    expect(empty.container.querySelector('[role="dialog"]')).toBeNull()
    await empty.dispose()
    const mount = await mountComponent(SessionArchiveConfirmDialog as never, props(request, stopAndArchiveSession,
      settleSessionArchive) as never)
    await settle()
    const action = [...mount.container.querySelectorAll('button')].find(candidate => candidate.textContent === t('archive.confirm.action'))
    action?.click()
    await settle()
    expect(stopAndArchiveSession).toHaveBeenCalledWith(SID)
    expect(settleSessionArchive).toHaveBeenCalled()
    await mount.dispose()
  })

  it('surfaces a rejection and settles on cancel', async () => {
    const stopAndArchiveSession = vi.fn(async () => { throw new Error('busy') })
    const settleSessionArchive = vi.fn()
    const mount = await mountComponent(SessionArchiveConfirmDialog as never, props(request, stopAndArchiveSession,
      settleSessionArchive) as never)
    const action = [...mount.container.querySelectorAll('button')].find(candidate => candidate.textContent === t('archive.confirm.action'))
    action?.click()
    await settle()
    expect(mount.container.querySelector('[role="alert"]')?.textContent).toContain('busy')
    const cancel = [...mount.container.querySelectorAll('button')].find(candidate => candidate.textContent === t('cancel'))
    cancel?.click()
    await settle()
    expect(settleSessionArchive).toHaveBeenCalled()
    await mount.dispose()
  })
})
