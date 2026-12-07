// @vitest-environment jsdom
/** Native Workspace picker flow: filtering, selection, and directory adoption. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Atom } from 'effect/reactivity'
import type { WorkspaceId, WorkspaceSnapshot, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { en as commonEn } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import { en } from '../src/client/locales.ts'
import { WorkspacePickFlow } from '../src/client/WorkspacePicker.ts'

const t = makeTranslate(en, commonEn) as never
const wid = (id: string) => id as WorkspaceId

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

const workspace = (id: string, title: string, path: string) => ({
  workspaceId: wid(id), path, title, sessionIds: [],
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
})

const snapshot = (items: ReturnType<typeof workspace>[], overrides: Partial<WorkspaceSnapshot> = {}): WorkspaceSnapshot => ({
  items, archivedSessionIds: [], pinnedSessionIds: [], state: 'idle', phase: 'ready', error: null, ...overrides,
})

const view = (id: string): WorkspaceView => ({ ...workspace(id, id, `/${id}`), sessionIds: [] })

function props(items: ReturnType<typeof workspace>[], extra: Record<string, unknown> = {}) {
  return {
    t, open: false, anchor: document.body, workspaces: Atom.make(snapshot(items)),
    createWorkspace: vi.fn(async (input: { path: string }) => view(input.path.split('/').pop()!)),
    directoryFlow: Atom.make(true), renderFlow: vi.fn(() => null),
    onPick: vi.fn(), onClose: vi.fn(),
    ...extra,
  }
}


describe('Workspace picker flow', () => {
  it('updates its query and selects an existing Workspace', async () => {
    const onPick = vi.fn()
    const mount = await mountComponent(WorkspacePickFlow as never, props([workspace('alpha', 'Alpha', '/projects/alpha')], { onPick }) as never)
    mount.send({ _tag: 'Query', value: 'alp' })
    await settle()
    mount.send({ _tag: 'Select', id: 'alpha' })
    await settle()
    expect(onPick).toHaveBeenCalledWith(wid('alpha'))
    await mount.dispose()
  })

  it('clears the query and closes on dismiss', async () => {
    const onClose = vi.fn()
    const mount = await mountComponent(WorkspacePickFlow as never, props([workspace('alpha', 'Alpha', '/a'), workspace('beta', 'Beta', '/b')], { onClose }) as never)
    mount.send({ _tag: 'Query', value: 'bet' })
    await settle()
    mount.send({ _tag: 'Dismiss' })
    await settle()
    expect(onClose).toHaveBeenCalledOnce()
    await mount.dispose()
  })

  it('opens the directory flow, adopts the picked path, and reports busy state', async () => {
    const owners: {
      open: boolean
      busy: boolean
      onPicked: (path: string) => void
      onCancel: () => void
      onError: (message: string) => void
    }[] = []
    const busy = vi.fn()
    const createWorkspace = vi.fn(async () => view('created'))
    const onPick = vi.fn(), onClose = vi.fn()
    const mount = await mountComponent(WorkspacePickFlow as never, props([], {
      createWorkspace, onPick, onClose, onBusyChange: busy,
      renderFlow: (_h: unknown, owner: typeof owners[number]) => { owners.push(owner); return null },
    }) as never)
    mount.send({ _tag: 'OpenFlow' })
    await settle()
    expect(onClose).toHaveBeenCalled()
    expect(owners.at(-1)?.open).toBe(true)
    owners.at(-1)!.onPicked('/work/new')
    await settle()
    expect(createWorkspace).toHaveBeenCalledWith({ path: '/work/new' })
    expect(onPick).toHaveBeenCalledWith(wid('created'))
    expect(busy).toHaveBeenCalledWith(true)
    expect(owners.at(-1)?.open).toBe(false)
    await mount.dispose()
  })

  it('withdraws the flow on cancel and surfaces adoption and picker errors', async () => {
    const owners: {
      open: boolean
      busy: boolean
      onPicked: (path: string) => void
      onCancel: () => void
      onError: (message: string) => void
    }[] = []
    const mount = await mountComponent(WorkspacePickFlow as never, props([], {
      renderFlow: (_h: unknown, owner: typeof owners[number]) => { owners.push(owner); return null },
    }) as never)
    mount.send({ _tag: 'OpenFlow' })
    await settle()
    owners.at(-1)!.onCancel()
    await settle()
    expect(owners.at(-1)?.open).toBe(false)
    mount.send({ _tag: 'OpenFlow' })
    await settle()
    owners.at(-1)!.onError('picker denied')
    await settle()
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('picker denied')
    await mount.dispose()
  })

  it('reports a failed adoption as the surfaced reason', async () => {
    const owners: {
      open: boolean
      busy: boolean
      onPicked: (path: string) => void
      onCancel: () => void
      onError: (message: string) => void
    }[] = []
    const mount = await mountComponent(WorkspacePickFlow as never, props([], {
      createWorkspace: vi.fn(async () => { throw new Error('directory gone') }),
      renderFlow: (_h: unknown, owner: typeof owners[number]) => { owners.push(owner); return null },
    }) as never)
    mount.send({ _tag: 'OpenFlow' })
    await settle()
    owners.at(-1)!.onPicked('/gone')
    await settle()
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('directory gone')
    await mount.dispose()
  })
})
