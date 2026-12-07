// @vitest-environment jsdom
/** The import action: gated trigger, workspace and file choice, progress, then the summary. */
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { Schema } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import type { SessionListState, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceId, WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { PropsRenderFactories } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspacePickerInput } from '@deepseek-ai/dsh-client-ui-workspace/client'
import { ImportSessionsAction } from '../src/client/ImportSessions.ts'
import type {
  DeepseekChatImportOutcome, DeepseekChatImportInjected, ImportSessionsActionProps,
} from '../src/client/ImportSessions.ts'
import type { UploadProgress } from '../src/client/upload.ts'
import { en } from '../src/client/locales.ts'
import type { DeepseekChatImportResult } from '../src/types.ts'
import { mountNative, Screen, settle } from './native.ts'

const W1 = 'w1' as WorkspaceId
const W2 = 'w2' as WorkspaceId
const sid = (id: string) => id as SessionId

const view = (id: string, title: string, sessionIds: SessionId[]) => ({
  workspaceId: id as WorkspaceId, title, path: `/home/a/${title}`, sessionIds,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
})
const workspaces: WorkspaceSnapshot = {
  items: [view('w1', 'project-one', [sid('s-current')]), view('w2', 'project-two', [])],
  archivedSessionIds: [], pinnedSessionIds: [], state: 'idle', phase: 'ready', error: null,
}

function sessions(current: string): SessionListState {
  const summary = (id: string, mainView: boolean): SessionSummary => ({
    id: sid(id), displayTitle: id, running: false, blank: false, updatedAt: 1, retainedBy: mainView ? { mainView: 1 } : {},
  })
  return {
    ids: [sid('other'), sid(current)],
    byId: { [sid('other')]: summary('other', false), [sid(current)]: summary(current, true) },
    phase: 'ready', projectionsBySession: {},
  }
}

const RESULT: DeepseekChatImportResult = {
  workspaceId: W2, workspacePath: '/home/a/project-two', sessionIds: ['s1', 's2'],
  conversationCount: 4, omittedByLimit: 1, skipped: [{ conversationId: 'c4', title: null, reason: 'conversation has no messages' }],
}

type ImportArchive = DeepseekChatImportInjected['importArchive']

const source = <T>(value: T) => ({
  getSnapshot: () => value,
  subscribe: () => () => {},
})

/** Harness props: the action's own props minus the HOC content the fixture supplies. */
interface HarnessProps {
  readonly action: Omit<ImportSessionsActionProps, 'children'>
  readonly wide: boolean
  readonly content: string
}

const Harness = Html.component({
  name: 'ImportSessionsHarness',
  props: componentProps<HarnessProps>(),
  model: Schema.Void,
  message: Schema.Never,
})

type Translate = ImportSessionsActionProps['t']

function makeTranslate(dictionary: Record<string, string>): Translate {
  return ((key: string, params?: Record<string, string>) => {
    let text = dictionary[key] ?? key
    for (const [name, value] of Object.entries(params ?? {})) text = text.replaceAll(`{${name}}`, value)
    return text
  }) as Translate
}

const enDictionary: Record<string, string> = { ...en }

async function bench(
  options: { allowed?: boolean; wide?: boolean; current?: string; importArchive?: ImportArchive } = {},
) {
  let picker: WorkspacePickerInput | undefined
  const renderFactorySlot: PropsRenderFactories['renderFactorySlot'] = ((h: Html.H<never>, name: string, input: WorkspacePickerInput) => {
    if (name !== 'workspace.picker') throw new Error(`Unexpected Factory: ${name}`)
    picker = input
    return input.open ? h.div.attr('role', 'menu').attr('aria-label', 'workspace menu') : null
  }) as PropsRenderFactories['renderFactorySlot']
  const importArchive = options.importArchive ?? vi.fn<ImportArchive>()
  const atoms = new SnapshotAtoms()
  const sources = {
    allowed: atoms.of(source(options.allowed ?? true)),
    sessions: atoms.of(source(sessions(options.current ?? 's-current'))),
    workspaces: atoms.of(source(workspaces)),
  }
  const action = {
    sources,
    importArchive,
    renderFactorySlot,
    t: makeTranslate(enDictionary),
    keyedSources: {},
    wide: options.wide ?? true,
  } as unknown as Omit<ImportSessionsActionProps, 'children'>
  const Fixture = Harness.make({
    init: () => undefined,
    update: $ => $.model,
    view: h => ImportSessionsAction(h as never, {
      props: {
        ...(h.props.action),
        children: h.span.attr('data-testid', 'new-session-content').children(h.props.content),
      },
    }),
  })
  const mounted = await mountNative(Fixture as never, {
    action,
    wide: options.wide ?? true,
    content: 'New session',
  } as never)
  await settle()
  const screen = new Screen(mounted.container)
  return {
    view: mounted, screen, importArchive,
    click: (element: Element) => { (element as HTMLElement).click() },
    choose: (file = new File([new Uint8Array(2048)], 'deepseek_data-2026-11-11.zip', { type: 'application/zip' })) => {
      const input = screen.getByLabelText('Export file') as HTMLInputElement
      Object.defineProperty(input, 'files', { value: [file], configurable: true })
      input.dispatchEvent(new Event('change', { bubbles: true }))
      return file
    },
    open: async () => {
      screen.getByRole('button', { name: 'Import DeepSeek chats' }).click()
      await settle()
      return screen
    },
    picker: () => {
      if (picker === undefined) throw new Error('workspace picker not rendered')
      return picker
    },
  }
}

afterEach(() => { document.body.replaceChildren() })

describe('ImportSessionsAction', () => {
  it('keeps the New-session row content and adds no trigger for a Peer without import access', async () => {
    const b = await bench({ allowed: false })
    expect(b.screen.getByTestId('new-session-content')).toBeTruthy()
    expect(b.screen.queryByRole('button', { name: 'Import DeepSeek chats' })).toBeNull()
    expect(b.screen.queryByRole('dialog')).toBeNull()
  })

  it('renders the row content before its trigger', async () => {
    const b = await bench()
    const content = b.screen.getByTestId('new-session-content')
    expect(content.nextElementSibling?.querySelector('button')).toBe(b.screen.getByRole('button', { name: 'Import DeepSeek chats' }))
  })

  it('uploads the chosen file into the chosen workspace and summarizes the result', async () => {
    const pending = Promise.withResolvers<DeepseekChatImportOutcome>()
    let report: ((progress: UploadProgress) => void) | undefined
    const importArchive = vi.fn<ImportArchive>((_file, _workspace, onProgress) => { report = onProgress; return pending.promise })
    const b = await bench({ importArchive, wide: false })
    const screen = await b.open()
    expect(screen.getByRole('dialog', { name: 'Import DeepSeek chat history' })).toBeTruthy()
    const submit = () => [...screen.getByRole('dialog').querySelectorAll('button')]
      .find(button => /^(Import|Uploading|Importing)/.test(button.textContent ?? ''))!
    expect(submit()).toHaveProperty('disabled', true)
    expect(screen.getByRole('button', { name: /project-one/ })).toBeTruthy()
    expect(b.picker()).toMatchObject({ open: false, selectedId: W1 })
    const file = b.choose()
    await settle()
    expect(screen.getByRole('dialog').textContent).toContain('deepseek_data-2026-11-11.zip')
    expect(screen.getByRole('dialog').textContent).toContain('2.0KB')
    expect(screen.getByRole('button', { name: 'Change' })).toBeTruthy()
    screen.getByRole('button', { name: /project-one/ }).click()
    await settle()
    expect(b.picker().open).toBe(true)
    expect(screen.getByRole('menu', { name: 'workspace menu' })).toBeTruthy()
    b.picker().onPick(W2)
    await settle()
    expect(b.picker()).toMatchObject({ open: false, selectedId: W2 })
    expect(screen.getByRole('button', { name: /project-two/ })).toBeTruthy()
    submit().click()
    await settle()
    expect(importArchive).toHaveBeenCalledWith(file, W2, expect.any(Function), expect.any(AbortSignal))
    expect(screen.getByRole('button', { name: 'Uploading 0%' })).toHaveProperty('disabled', true)
    const bar = () => screen.getByRole('progressbar') as HTMLProgressElement
    report?.({ phase: 'uploading', fraction: 0.375 })
    await settle()
    expect(screen.getByRole('button', { name: 'Uploading 37%' })).toBeTruthy()
    expect([bar().getAttribute('value'), bar().getAttribute('max'), bar().getAttribute('aria-label')]).toEqual(['0.375', '1', 'Uploading 37%'])
    report?.({ phase: 'reading' })
    await settle()
    expect(screen.getByRole('button', { name: 'Importing…' })).toBeTruthy()
    expect(bar().hasAttribute('value')).toBe(false)
    report?.({ phase: 'importing', done: 1, total: 3 })
    await settle()
    expect(screen.getByRole('button', { name: 'Importing 1/3' })).toBeTruthy()
    expect([bar().getAttribute('value'), bar().getAttribute('max')]).toEqual(['1', '3'])
    pending.resolve({ ok: true, result: RESULT })
    await settle(60)
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe([
      'Imported 2 sessions into the project-two workspace.',
      '1 older conversation exceeded the import limit and was not imported.',
      '1 conversation could not be imported.',
    ].join(''))
    screen.getByRole('button', { name: 'Done' }).click()
    await settle()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('chooses plural forms by count', async () => {
    const skip = { conversationId: 'c', title: null, reason: 'conversation has no messages' }
    const importArchive = vi.fn(() => Promise.resolve<DeepseekChatImportOutcome>({
      ok: true, result: { ...RESULT, sessionIds: ['s1'], omittedByLimit: 2, skipped: [skip, skip] },
    }))
    const b = await bench({ importArchive })
    const screen = await b.open()
    b.choose()
    await settle()
    screen.getByRole('button', { name: 'Import' }).click()
    await settle(60)
    expect(screen.getByRole('status').textContent).toBe([
      'Imported 1 session into the project-one workspace.',
      '2 older conversations exceeded the import limit and were not imported.',
      '2 conversations could not be imported.',
    ].join(''))
  })

  it('shows a thrown import error and ignores one after the dialog closed', async () => {
    const importArchive = vi.fn<ImportArchive>()
      .mockRejectedValueOnce(new Error('limits unavailable'))
      .mockRejectedValueOnce('offline')
    const b = await bench({ importArchive })
    const screen = await b.open()
    b.choose()
    await settle()
    screen.getByRole('button', { name: 'Import' }).click()
    await settle(60)
    expect(screen.getByRole('alert').textContent).toBe('Import failed: limits unavailable')
    screen.getByRole('button', { name: 'Import' }).click()
    await settle(60)
    expect(screen.getByRole('alert').textContent).toBe('Import failed: offline')
    const pending = Promise.withResolvers<DeepseekChatImportOutcome>()
    importArchive.mockReturnValueOnce(pending.promise)
    screen.getByRole('button', { name: 'Import' }).click()
    await settle()
    screen.getByRole('button', { name: 'Cancel' }).click()
    await settle()
    pending.reject(new Error('aborted'))
    await settle(60)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('omits empty summary lines and toggles and closes the workspace menu', async () => {
    const importArchive = vi.fn(() => Promise.resolve<DeepseekChatImportOutcome>({
      ok: true, result: { ...RESULT, omittedByLimit: 0, skipped: [] },
    }))
    const b = await bench({ importArchive })
    const screen = await b.open()
    screen.getByRole('button', { name: /project-one/ }).click()
    await settle()
    screen.getByRole('button', { name: /project-one/ }).click()
    await settle()
    expect(b.picker().open).toBe(false)
    screen.getByRole('button', { name: /project-one/ }).click()
    await settle()
    b.picker().onClose()
    await settle()
    expect(b.picker().open).toBe(false)
    b.choose()
    await settle()
    screen.getByRole('button', { name: 'Import' }).click()
    await settle(60)
    expect(screen.getByRole('status').textContent).toBe('Imported 2 sessions into the project-one workspace.')
  })

  it('starts without a workspace when the current Session belongs to none', async () => {
    const b = await bench({ current: 'loose' })
    const screen = await b.open()
    expect(screen.getByRole('button', { name: /Choose workspace/ })).toBeTruthy()
    expect(b.picker().selectedId).toBeUndefined()
    b.choose()
    await settle()
    expect(screen.getByRole('button', { name: 'Import' })).toHaveProperty('disabled', true)
  })

  it('opens the browser file chooser and ignores an empty selection', async () => {
    const b = await bench()
    const screen = await b.open()
    const input = screen.getByLabelText('Export file') as HTMLInputElement
    const click = vi.spyOn(input, 'click')
    screen.getByRole('button', { name: 'Choose file…' }).click()
    expect(click).toHaveBeenCalledOnce()
    expect(input.accept).toBe('.zip,application/zip')
    Object.defineProperty(input, 'files', { value: [], configurable: true })
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(screen.getByRole('button', { name: 'Choose file…' })).toBeTruthy()
  })

  it.each([
    [{ reason: 'too-large', limit: 512 * 1024 * 1024 }, 'The file is too large: the limit is 512MB.'],
    // A Host failure knows its own limit, so its message is shown instead of the pre-check one.
    [{ reason: 'too-large' }, 'gateway closed'],
    [{ reason: 'unreadable-archive' }, 'The file is not a readable ZIP archive.'],
    [{ reason: 'missing-manifest' }, 'This is not a DeepSeek export: manifest.json is missing.'],
    [{ reason: 'missing-index' }, 'This is not a DeepSeek export: chat_session_index.json is missing or unreadable.'],
    [{ reason: 'unsupported-version' }, 'This export format version is not supported.'],
    [{ reason: 'no-conversations' }, 'The export contains no conversations that can be imported.'],
    [{ reason: 'workspace-not-found' }, 'The chosen workspace no longer exists. Choose another one.'],
    [{ reason: 'busy' }, 'Another import is running. Try again later.'],
    [{ reason: 'upload-failed' }, 'Upload failed: gateway closed'],
    [{ reason: 'unknown' }, 'Import failed: gateway closed'],
  ] as const)('explains a %o failure and clears it on a new choice', async (failure, text) => {
    const importArchive = vi.fn(() => Promise.resolve<DeepseekChatImportOutcome>({ ok: false, message: 'gateway closed', ...failure }))
    const b = await bench({ importArchive })
    const screen = await b.open()
    const choose = b.choose()
    expect(choose).toBeTruthy()
    await settle()
    screen.getByRole('button', { name: 'Import' }).click()
    await settle(60)
    expect(screen.getByRole('alert').textContent).toBe(text)
    expect(screen.getByRole('button', { name: 'Import' })).toHaveProperty('disabled', false)
    b.choose()
    await settle()
    expect(screen.queryByRole('alert')).toBeNull()
    screen.getByRole('button', { name: 'Import' }).click()
    await settle(60)
    b.picker().onPick(W2)
    await settle()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('aborts the running import when the dialog closes and ignores its late progress and outcome', async () => {
    const pending = Promise.withResolvers<DeepseekChatImportOutcome>()
    let report: ((progress: UploadProgress) => void) | undefined
    const importArchive = vi.fn<ImportArchive>((_file, _workspace, onProgress) => { report = onProgress; return pending.promise })
    const b = await bench({ importArchive })
    const screen = await b.open()
    b.choose()
    await settle()
    screen.getByRole('button', { name: 'Import' }).click()
    await settle()
    screen.getByRole('button', { name: 'Cancel' }).click()
    await settle()
    expect(importArchive.mock.calls[0]?.[3].aborted).toBe(true)
    report?.({ phase: 'importing', done: 1, total: 2 })
    pending.resolve({ ok: true, result: RESULT })
    await settle(60)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('aborts the running import when the action unmounts', async () => {
    const importArchive = vi.fn<ImportArchive>(() => new Promise(() => {}))
    const b = await bench({ importArchive })
    const screen = await b.open()
    b.choose()
    await settle()
    screen.getByRole('button', { name: 'Import' }).click()
    await settle()
    await b.view.unmount()
    expect(importArchive.mock.calls[0]?.[3].aborted).toBe(true)
  })
})
