// @vitest-environment jsdom
/** Native versions and update dialogs: checks, refusals, confirmations, steps, and outcomes. */
import { AtomRegistry } from 'effect/reactivity'
import { Effect, Exit, Scope } from 'effect'
import { BrowserHost } from '@effect/ui/html'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PluginUpdateResult, PluginVersion, PluginVersionList } from '@deepseek-ai/dsh-api-remotes/client'
import { en, type PluginManagerLocaleKey } from '../src/client/locales.ts'
import type { PackageView, UpdateState, VersionCheck } from '../src/client/manager-store.ts'
import type { PluginManagerPageProps } from '../src/client/PluginManagerPage.ts'
import { UpdateDialog, VersionSection } from '../src/client/versions.ts'

if (!('ResizeObserver' in globalThis)) {
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe(): void { }
    unobserve(): void { }
    disconnect(): void { }
  }
}

const t = ((key: PluginManagerLocaleKey, params?: Record<string, string>): string =>
  Object.entries(params ?? {}).reduce(
    (text, [name, value]) => text.replaceAll(`{${name}}`, value),
    en[key],
  )) as PluginManagerPageProps['t']

const PKG: PackageView = {
  name: 'dsh-better-sidebar', official: false, availability: 'profile', version: '1.0.0', installed: true,
  optional: false, removable: true, enabled: true, rows: [], update: 'registry',
}

const VERSION: PluginVersion = { version: '1.1.0', tags: ['latest'], prerelease: false, bundle: true }
const PRERELEASE: PluginVersion = { version: '1.2.0-beta.1', tags: [], prerelease: true, bundle: true }
const LISTED: PluginVersionList = {
  status: 'listed', installed: '1.0.0', registry: null, attempts: [{ registry: null }],
  versions: [VERSION, PRERELEASE], omitted: 0,
}
const REFUSED: PluginVersionList = {
  status: 'refused', problem: 'network', reason: 'offline',
  attempts: [
    { registry: null, problem: 'network', reason: 'offline' },
    { registry: 'https://registry.npmmirror.com/', problem: 'network', reason: 'offline' },
  ],
}

let scopes: Scope.Closeable[] = []
let containers: HTMLDivElement[] = []

async function mount(component: unknown, props: unknown): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  containers.push(container)
  const scope = Scope.makeUnsafe()
  scopes.push(scope)
  const registry = AtomRegistry.make()
  await new Promise<void>((resolve) => {
    Effect.runFork(
      Effect.provideService(
        Effect.gen(function*() {
          yield* BrowserHost.mountEffect(component as never, props as never, container, { head: false, key: `versions-${Math.random()}` })
          yield* Effect.never
        }) as Effect.Effect<void, never, Scope.Scope>,
        Scope.Scope,
        scope,
      ).pipe(Effect.provideService(AtomRegistry.AtomRegistry, registry)),
    )
    setTimeout(() => { resolve(undefined) }, 20)
  })
  const root = container.firstElementChild
  if (root === null) throw new Error('versions component produced no root')
  return root as HTMLElement
}

const settle = (): Promise<void> => new Promise(resolve => setTimeout(() => { resolve(undefined) }, 30))

function section(check: VersionCheck | undefined, callbacks: {
  onEnsure?: () => void
  onCheck?: () => void
  onUpdate?: (version: string) => void
  busy?: boolean
  pkg?: Partial<PackageView>
} = {}): Promise<HTMLElement> {
  return mount(VersionSection, {
    pkg: { ...PKG, ...callbacks.pkg },
    check,
    t,
    busy: callbacks.busy ?? false,
    onEnsure: callbacks.onEnsure ?? vi.fn(),
    onCheck: callbacks.onCheck ?? vi.fn(),
    onUpdate: callbacks.onUpdate ?? vi.fn(),
  })
}

function update(state: Partial<UpdateState>, callbacks: {
  title?: string
  onRun?: () => void
  onClose?: () => void
  onToggleOutput?: () => void
} = {}): Promise<HTMLElement> {
  return mount(UpdateDialog, {
    update: {
      packageName: 'dsh-better-sidebar', from: '1.0.0', to: '1.1.0',
      source: { kind: 'registry', registry: null }, phase: 'confirm', steps: [], result: null, outputOpen: false,
      ...state,
    },
    title: callbacks.title ?? 'dsh-better-sidebar',
    t,
    onRun: callbacks.onRun ?? vi.fn(),
    onClose: callbacks.onClose ?? vi.fn(),
    onToggleOutput: callbacks.onToggleOutput ?? vi.fn(),
  })
}

function clickText(root: ParentNode, text: string): void {
  const button = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(item => item.textContent === text)
  if (button === undefined) throw new Error(`no button ${text}`)
  button.click()
}

const RESULT = (overrides: Partial<PluginUpdateResult['result']> = {}): PluginUpdateResult => ({
  from: '1.0.0', to: '1.1.0', step: 'install',
  result: { changed: true, application: 'applied', stage: 'install', target: 'dsh-better-sidebar', ...overrides },
})

describe('native versions and updates', () => {
  beforeEach(() => { document.body.innerHTML = '' })
  afterEach(async () => {
    for (const scope of scopes) await Effect.runPromise(Scope.close(scope, Exit.void))
    scopes = []
    for (const container of containers) container.remove()
    containers = []
    document.body.innerHTML = ''
  })

  it('checks once on opening and reports a running check', async () => {
    const onEnsure = vi.fn()
    const root = await section({ phase: 'checking' }, { onEnsure })
    expect(root.textContent).toContain(en.versionsChecking)
    expect(onEnsure).toHaveBeenCalledWith('dsh-better-sidebar')
    onEnsure.mockClear()
    await settle()
    expect(onEnsure).not.toHaveBeenCalled()
  })

  it('offers the newest installable version and unfolds newer ones', async () => {
    const onUpdate = vi.fn()
    const root = await section({ phase: 'done', list: LISTED, checkedAt: Date.now() }, { onUpdate })
    expect(root.textContent).toContain(en.versionsAvailable.replace('{version}', '1.1.0'))
    const unfold = root.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')
    unfold!.click()
    await settle()
    expect(root.textContent).toContain(en.versionsInstalledTag)
    expect(root.textContent).toContain(en.versionsShowPrerelease)
    root.querySelector<HTMLButtonElement>(`button[aria-label="${en.versionsUpdateLabel.replace('{version}', '1.1.0')}"]`)!.click()
    await settle()
    expect(onUpdate).toHaveBeenCalledWith('1.1.0')
  })

  it('words a refused check, lists the registries asked, and retries', async () => {
    const onCheck = vi.fn()
    const root = await section({ phase: 'done', list: REFUSED, checkedAt: Date.now() }, { onCheck })
    expect(root.textContent).toContain(en.versionsFailedNetwork)
    clickText(root, en.versionsDetails)
    await settle()
    expect(root.textContent).toContain(en.registryNpmmirror)
    clickText(root, en.retry)
    await settle()
    expect(onCheck).toHaveBeenCalled()
  })

  it('confirms an update with its versions, source, and actions', async () => {
    const onRun = vi.fn()
    const root = await update({}, { onRun })
    expect(root.textContent).toContain('1.0.0')
    expect(root.textContent).toContain('1.1.0')
    expect(root.textContent).toContain('The update replaces 1.0.0 with 1.1.0')
    clickText(root, en.update)
    await settle()
    expect(onRun).toHaveBeenCalled()
  })

  it('names a Git target by its repository', async () => {
    const root = await update({ source: { kind: 'git', spec: 'git+https://github.com/acme/plugin.git#abc123' } })
    expect(root.textContent).toContain('github.com/acme/plugin')
    expect(root.textContent).not.toContain('git+')
  })

  it('follows the running steps and keeps the dialog open on dismiss', async () => {
    const onClose = vi.fn()
    const root = await update({ phase: 'running', steps: ['checking', 'removing'] }, { onClose })
    expect(root.textContent).toContain(en.updateStepChecking.replace('{version}', '1.1.0'))
    expect(root.textContent).toContain(en.updateStepRemoving.replace('{version}', '1.0.0'))
    expect(root.textContent).toContain(en.updateRunning)
    root.querySelector<HTMLButtonElement>(`button[aria-label="${en.close}"]`)!.click()
    await settle()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('reports a finished update and closes from it', async () => {
    const onClose = vi.fn()
    const root = await update({ phase: 'done', result: RESULT() }, { onClose })
    expect(root.textContent).toContain(en.updateDone.replace('{version}', '1.1.0'))
    clickText(root, en.updateFinish)
    await settle()
    expect(onClose).toHaveBeenCalled()
  })

  it('keeps the installed version on a failed update and folds its output', async () => {
    const onToggleOutput = vi.fn()
    const root = await update({
      phase: 'done',
      result: RESULT({
        application: 'failed', stage: 'install',
        packageResult: { exitCode: 1, output: 'pnpm exploded', truncated: false, logPath: '/tmp/log' },
      }),
    }, { onToggleOutput })
    expect(root.textContent).toContain(en.updateKept.replace('{version}', '1.1.0'))
    clickText(root, en.updateOutput)
    await settle()
    expect(onToggleOutput).toHaveBeenCalled()
  })

  it('shows the folded output once the update is unfolded', async () => {
    const root = await update({
      phase: 'done', outputOpen: true,
      result: RESULT({
        application: 'failed', stage: 'install',
        packageResult: { exitCode: 1, output: 'pnpm exploded', truncated: false, logPath: '/tmp/log' },
      }),
    })
    expect(root.textContent).toContain('pnpm exploded')
  })
})
