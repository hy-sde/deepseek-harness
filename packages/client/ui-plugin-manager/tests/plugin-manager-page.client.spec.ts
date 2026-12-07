// @vitest-environment jsdom
/** Native page behavior: shell, lists, details, dialogs, and contributed slots. */
import { Atom, AtomRegistry } from 'effect/reactivity'
import { Effect, Exit, Scope } from 'effect'
import { BrowserHost, Html } from '@effect/ui/html'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore, SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import type { SettingsMirrorSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { ClientEntryState } from '@deepseek-ai/dsh-client-modules/client'
import type { LocaleSnapshot } from '@deepseek-ai/dsh-client-locale/client'
import { en, INSTALL_GIT_EXAMPLE, type PluginManagerLocaleKey } from '../src/client/locales.ts'
import { MORE_BUNDLES } from '@deepseek-ai/dsh-official-bundles'
import type { ConfigLedger } from '../src/client/config-ledger.ts'
import type { BundleDetailsState } from '../src/client/detail-store.ts'
import type { PluginTab } from '../src/client/tab-ledger.ts'
import { PluginManagerPage } from '../src/client/PluginManagerPage.ts'
import type { PluginManagerPageProps } from '../src/client/PluginManagerPage.ts'
import type { PluginNavigationState, PluginNavigationView } from '../src/client/navigation-store.ts'
import type { InstallState, PackageRow, PackageView, PluginManagerState } from '../src/client/manager-store.ts'

if (!('ResizeObserver' in globalThis)) {
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe(): void { }
    unobserve(): void { }
    disconnect(): void { }
  }
}
if (!('scrollIntoView' in Element.prototype)) {
  ;(Element.prototype as { scrollIntoView?: () => void }).scrollIntoView = () => { }
}

const t = ((key: PluginManagerLocaleKey, params?: Record<string, string>): string =>
  Object.entries(params ?? {}).reduce(
    (text, [name, value]) => text.replaceAll(`{${name}}`, value),
    en[key],
  )) as PluginManagerPageProps['t']

const resolveText = (text: string | { readonly en: string; readonly [locale: string]: string }): string =>
  typeof text === 'string' ? text : text.en

const IDLE_INSTALL: InstallState = {
  open: false, spec: '', registries: null, registry: { kind: 'offered', registry: null }, registryOpen: false, registryError: false,
  attempts: null, phase: 'idle', inputError: null, subject: null, runs: [], detailsOpen: false, logPath: null,
  installed: null, installedVersion: null, restartRequired: false, failure: null, approvedBuilds: [], enabling: false,
}
const READY: PluginManagerState = {
  status: 'ready', refreshStatus: 'idle', packages: [], busy: [], notice: null, install: IDLE_INSTALL,
  versions: {}, update: null, confirm: null, highlight: null,
}
const NO_CONFIG: ConfigLedger = { items: [], bundles: new Set(), rows: new Set(), sections: [] }
const NO_TABS: readonly PluginTab[] = []
const NO_SYNC: ClientEntryState = { syncing: false, failures: [] }
const LOCALE: LocaleSnapshot = { active: 'en', locales: [], revision: 0 }
const CONFIGURATIONS: SettingsMirrorSnapshot = {
  status: 'ready', error: null, view: { writable: true, hasDocument: true, namespaces: [] },
}

function pkg(overrides: Partial<PackageView> = {}): PackageView {
  return {
    name: 'dsh-better-sidebar', official: false, availability: 'profile', version: '0.16.0', installed: true,
    optional: false, removable: true, enabled: true, rows: [], ...overrides,
  }
}
function row(overrides: Partial<PackageRow> = {}): PackageRow {
  return { entryId: 'include:sidebar' as never, rowId: 'sidebar', moduleName: 'dsh-better-sidebar', enabled: true, phase: 'active', ...overrides }
}

interface Mounted {
  readonly container: HTMLDivElement
  readonly root: HTMLElement
  readonly registry: AtomRegistry.AtomRegistry
  readonly store: ReturnType<typeof createSnapshotStore<PluginManagerState>>
  readonly ledger: ReturnType<typeof createSnapshotStore<ConfigLedger>>
  readonly tabs: ReturnType<typeof createSnapshotStore<readonly PluginTab[]>>
  readonly bundleDetails: ReturnType<typeof createSnapshotStore<BundleDetailsState>>
  readonly clientSync: ReturnType<typeof createSnapshotStore<ClientEntryState>>
  readonly actions: PluginManagerPageProps['actions']
  readonly callbacks: Record<string, ReturnType<typeof vi.fn>>
  readonly slots: { calls: string[] }
  readonly set: (next: Partial<PluginManagerState>) => void
  readonly setLedger: (next: ConfigLedger) => void
  readonly setTabs: (next: readonly PluginTab[]) => void
  readonly dispose: () => void
}

let scopes: Scope.Closeable[] = []

async function mount(input: {
  state?: Partial<PluginManagerState>
  ledger?: Partial<ConfigLedger>
  tabs?: readonly PluginTab[]
  slots?: (h: Html.H<unknown>, name: string, owner: unknown, opts: unknown) => unknown
} = {}): Promise<Mounted> {
  const container = document.createElement('div')
  document.body.append(container)
  const scope = Scope.makeUnsafe()
  scopes.push(scope)
  const registry = AtomRegistry.make()
  const atoms = new SnapshotAtoms()
  const store = createSnapshotStore<PluginManagerState>({ ...READY, ...input.state })
  const ledger = createSnapshotStore<ConfigLedger>({ ...NO_CONFIG, ...input.ledger })
  const tabs = createSnapshotStore<readonly PluginTab[]>(input.tabs ?? NO_TABS)
  const bundleDetails = createSnapshotStore<BundleDetailsState>({})
  const clientSync = createSnapshotStore<ClientEntryState>(NO_SYNC)
  const configurations = createSnapshotStore<SettingsMirrorSnapshot>(CONFIGURATIONS)
  const locale = createSnapshotStore<LocaleSnapshot>(LOCALE)
  let nav: PluginNavigationState = { view: { kind: 'list' }, tab: 'installed' }
  const navAtom = Atom.make(nav)
  const setNav = (next: PluginNavigationState): void => { nav = next; registry.set(navAtom, next) }
  const actions = {
    setView: (view: PluginNavigationView) => { setNav({ ...nav, view }) },
    setTab: (tab: string) => { setNav({ ...nav, tab }) },
  }
  const callbacks = {
    ensure: vi.fn(), refresh: vi.fn(), openInstall: vi.fn(), installFrom: vi.fn(), closeInstall: vi.fn(),
    editInstallSpec: vi.fn(), runInstall: vi.fn(), cancelInstall: vi.fn(), reconcileInstall: vi.fn(),
    toggleInstallDetails: vi.fn(), toggleRegistryOptions: vi.fn(), chooseRegistry: vi.fn(), changeRegistry: vi.fn(),
    useGithubMirror: vi.fn(), approveBuildsAndRetry: vi.fn(), enableInstalled: vi.fn(), clearHighlight: vi.fn(),
    setEnabled: vi.fn(), uninstall: vi.fn(), confirm: vi.fn(), cancelConfirm: vi.fn(), setRowEnabled: vi.fn(),
    dismissNotice: vi.fn(), checkVersions: vi.fn(), ensureVersions: vi.fn(), openUpdate: vi.fn(), openGitUpdate: vi.fn(),
    runUpdate: vi.fn(), closeUpdate: vi.fn(), toggleUpdateOutput: vi.fn(), retryDetail: vi.fn(), detailImage: vi.fn(() => undefined),
    loadDetail: vi.fn(), retryClient: vi.fn(), configForm: vi.fn(),
  }
  const slots = { calls: [] as string[] }
  const renderSlot = ((h: Html.H<unknown>, name: string, owner: Record<string, unknown>, opts?: { only?: string; entryKey?: string }) => {
    slots.calls.push(`${name}:${opts?.only ?? opts?.entryKey ?? ''}`)
    if (input.slots !== undefined) return input.slots(h, name, owner, opts)
    if (name === 'plugins.item') return h.span.children(`${'view' in owner ? String(owner.view) : ''} ${String(opts?.only ?? '')}`)
    if (name === 'plugins.detail.badge') return h.span.children('badge')
    if (name === 'plugins.detail.actions') return h.button.children('detail action')
    if (name === 'plugins.detail.section') return h.section.children('detail section')
    if (name === 'plugins.add.actions') return h.button.on('click', () => { (owner as { onDismiss: () => void }).onDismiss(); return undefined }).children('extra add')
    if (name === 'plugins.tab') return h.div.children(`tab body ${String(opts?.only ?? '')}`)
    if (name === 'plugins.bundle.activation') return h.div.children(`activation ${String((owner as { packageName: string }).packageName)}`)
    return h.div.children(`${name} page ${String(opts?.only ?? opts?.entryKey ?? '')}`)
  }) as never
  const renderFactorySlot = ((h: Html.H<unknown>, name: string, owner: { id: string }) => {
    slots.calls.push(`${name}:${owner.id}`)
    return h.section.children(`settings section ${owner.id}`)
  }) as never
  const props = {
    t,
    resolveText,
    ...callbacks,
    ...actions,
    sources: {
      pluginManager: atoms.of(store),
      configLedger: atoms.of(ledger),
      pluginTabs: atoms.of(tabs),
      bundleDetails: atoms.of(bundleDetails),
      configurations: atoms.of(configurations),
      locale: atoms.of(locale),
      clientSync: atoms.of(clientSync),
    },
    keyedSources: {},
    store: navAtom,
    actions,
    renderSlot,
    renderFactorySlot,
    createHeaderRef: () => () => { },
  }
  await new Promise<void>((resolve) => {
    Effect.runFork(
      Effect.provideService(
        Effect.gen(function*() {
          yield* BrowserHost.mountEffect(PluginManagerPage as never, props as never, container, { head: false, key: `page-${Math.random()}` })
          yield* Effect.never
        }) as Effect.Effect<void, never, Scope.Scope>,
        Scope.Scope,
        scope,
      ).pipe(Effect.provideService(AtomRegistry.AtomRegistry, registry)),
    )
    setTimeout(() => { resolve(undefined) }, 20)
  })
  for (let i = 0; i < 100 && container.firstElementChild === null; i++) {
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 10))
  }
  const root = container.firstElementChild as HTMLElement | null
  if (root === null) throw new Error('PluginManagerPage produced no root')
  return {
    container, root, registry, store, ledger, tabs, bundleDetails, clientSync, actions, callbacks, slots,
    set: (next) => { store.set({ ...store.getSnapshot(), ...next }) },
    setLedger: (next) => { ledger.set(next) },
    setTabs: (next) => { tabs.set(next) },
    dispose: () => { Effect.runSync(Scope.close(scope, Exit.void)); registry.dispose(); container.remove() },
  }
}

const settle = (): Promise<void> => new Promise(resolve => setTimeout(() => { resolve(undefined) }, 30))

describe('PluginManagerPage (native)', () => {
  beforeEach(() => { document.body.innerHTML = '' })
  afterEach(async () => {
    for (const scope of scopes) await Effect.runPromise(Scope.close(scope, Exit.void))
    scopes = []
    document.body.innerHTML = ''
  })

  it('renders the shell and asks the manager to load', async () => {
    const page = await mount()
    expect(page.root.getAttribute('data-plugin-panel')).toBe('')
    expect(page.root.querySelector('h1')?.textContent).toBe(en.title)
    expect(page.callbacks.ensure).toHaveBeenCalled()
    expect(page.root.querySelector('[data-plugin-toolbar]')).not.toBeNull()
  })

  it('forwards refresh and hides the toolbar while loading', async () => {
    const page = await mount({ state: { status: 'loading' } })
    expect(page.root.getAttribute('aria-busy')).toBe('true')
    expect(page.root.querySelector('[data-plugin-loading]')).not.toBeNull()
    page.set({ status: 'ready' })
    await settle()
    const refresh = page.root.querySelector<HTMLButtonElement>('button[aria-label="' + en.refresh + '"]')
    expect(refresh).not.toBeNull()
    refresh!.click()
    await settle()
    expect(page.callbacks.refresh).toHaveBeenCalled()
  })

  it('shows the unavailable and failed states with their recovery controls', async () => {
    const page = await mount({ state: { status: 'unavailable' } })
    expect(page.root.textContent).toContain(en.unavailable)
    page.set({ status: 'error', refreshStatus: 'failed' })
    await settle()
    expect(page.root.textContent).toContain(en.refreshError)
    expect(page.root.querySelector('button:not([aria-label])')?.textContent).toBeDefined()
  })

  it('lists installed bundles and hides default-hidden ones', async () => {
    const page = await mount({
      state: {
        packages: [
          pkg({ name: 'dsh-better-sidebar' }),
          pkg({ name: 'dsh-hidden', availability: 'profile', listedByDefault: false, enabled: false, installed: false }),
        ],
      },
    })
    expect(page.root.querySelector('[data-plugin-package="dsh-better-sidebar"]')).not.toBeNull()
    expect(page.root.querySelector('[data-plugin-package="dsh-hidden"]')).toBeNull()
  })

  it('opens a package page with rows, source, and the contributed sections', async () => {
    const page = await mount({ state: { packages: [pkg({ rows: [row()] })] } })
    page.root.querySelector<HTMLButtonElement>(`button[aria-label="${en.openDetail.replace('{name}', 'dsh-better-sidebar')}"]`)!.click()
    await settle()
    const detail = page.root.querySelector('[data-plugin-detail="dsh-better-sidebar"]')
    expect(detail).not.toBeNull()
    expect(detail!.textContent).toContain(en.sourceTitle)
    expect(detail!.textContent).toContain('sidebar')
    expect(detail!.textContent).toContain('detail section')
  })

  it('toggles a bundle and switches its rows through the injected actions', async () => {
    const page = await mount({ state: { packages: [pkg({ rows: [row()] })] } })
    const toggle = page.root.querySelector<HTMLButtonElement>('[data-plugin-package="dsh-better-sidebar"] [role="switch"]')
    expect(toggle?.getAttribute('aria-checked')).toBe('true')
    toggle!.click()
    await settle()
    expect(page.callbacks.setEnabled).toHaveBeenCalledWith('dsh-better-sidebar', false)
    page.root.querySelector<HTMLButtonElement>(`button[aria-label="${en.openDetail.replace('{name}', 'dsh-better-sidebar')}"]`)!.click()
    await settle()
    const rowSwitch = page.root.querySelector<HTMLButtonElement>('[data-plugin-row="include:sidebar"] [role="switch"]')
    rowSwitch!.click()
    await settle()
    expect(page.callbacks.setRowEnabled).toHaveBeenCalledWith('include:sidebar', false)
  })

  it('filters a long row list and opens a configured row page', async () => {
    const rows = Array.from({ length: 12 }, (_, index) => row({ rowId: `row-${index}`, entryId: `entry:${index}` as never }))
    const page = await mount({
      state: { packages: [pkg({ rows })] },
      ledger: { rows: new Set(['dsh-better-sidebar#row-7']) },
    })
    page.root.querySelector<HTMLButtonElement>(`button[aria-label="${en.openDetail.replace('{name}', 'dsh-better-sidebar')}"]`)!.click()
    await settle()
    const filter = page.root.querySelector<HTMLInputElement>('input[aria-label="' + en.partsFilter + '"]')
    expect(filter).not.toBeNull()
    filter!.value = 'row-7'
    filter!.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(page.root.querySelectorAll('[data-plugin-row]')).toHaveLength(1)
    page.root.querySelector<HTMLButtonElement>('[data-plugin-row="entry:7"] button[aria-label]')!.click()
    await settle()
    expect(page.root.querySelector('[data-plugin-row-detail="dsh-better-sidebar#row-7"]')).not.toBeNull()
  })

  it('shows a contributed tab and falls back to Installed when it leaves', async () => {
    const page = await mount({ tabs: [{ id: 'discover', label: 'Discover' }] })
    const tab = Array.from(page.root.querySelectorAll<HTMLElement>('[role="tab"]')).find(item => item.textContent === 'Discover')
    tab!.click()
    await settle()
    expect(page.root.textContent).toContain('tab body discover')
    page.setTabs([])
    await settle()
    expect(page.root.textContent).not.toContain('tab body discover')
    expect(page.root.textContent).toContain(en.empty)
  })

  it('opens the add menu, contributed actions, and the install dialog', async () => {
    const page = await mount()
    page.root.querySelector<HTMLButtonElement>(`button[aria-label="${en.chooseAddMethod}"]`)!.click()
    await settle()
    expect(page.root.textContent).toContain(en.installExisting)
    expect(page.root.textContent).toContain('extra add')
    page.root.querySelector<HTMLButtonElement>(`button[aria-label="${en.addPlugin}"]`)!.click()
    await settle()
    expect(page.callbacks.openInstall).toHaveBeenCalled()
  })

  it('walks the install spec, its guide, and its registry options', async () => {
    const page = await mount({
      state: {
        install: {
          ...IDLE_INSTALL, open: true, spec: INSTALL_GIT_EXAMPLE,
          registries: { registry: null, fallbackRegistries: [], resolved: 'https://registry.npmjs.org/' },
        },
      },
    })
    const guide = Array.from(page.root.querySelectorAll<HTMLButtonElement>('button')).find(item => item.textContent === en.installGuideToggle)
    guide!.click()
    await settle()
    expect(page.root.querySelector('[data-install-guide]')).not.toBeNull()
    const fill = page.root.querySelector<HTMLButtonElement>(`button[aria-label="${en.installGuideFillAria.replace('{example}', en.installGuideIdExample)}"]`)
    fill!.click()
    await settle()
    expect(page.callbacks.editInstallSpec).toHaveBeenCalledWith(en.installGuideIdExample)
    const registry = Array.from(page.root.querySelectorAll<HTMLButtonElement>('button'))
      .find(button => button.textContent?.includes(en.registryToggle))
    registry!.click()
    await settle()
    expect(page.callbacks.toggleRegistryOptions).toHaveBeenCalled()
  })

  it('shows an install failure with retry and its pending build approval', async () => {
    const page = await mount({
      state: {
        install: {
          ...IDLE_INSTALL, open: true, phase: 'failed', spec: 'dsh-x',
          subject: { kind: 'registry', spec: 'dsh-x', name: 'dsh-x', version: '1.0.0' },
          failure: { reason: 'blocked', kind: 'build-blocked', pendingBuilds: ['esbuild'], stage: 'install' },
        },
      },
    })
    expect(page.root.textContent).toContain(en.installApprovalTitle)
    expect(page.root.textContent).toContain('esbuild')
    const approve = Array.from(page.root.querySelectorAll<HTMLButtonElement>('button')).find(item => item.textContent === en.installApproveAndRetry)
    approve!.click()
    await settle()
    expect(page.callbacks.approveBuildsAndRetry).toHaveBeenCalled()
  })

  it('asks for uninstall confirmation by title', async () => {
    const page = await mount({ state: { packages: [pkg()] } })
    page.root.querySelector<HTMLButtonElement>(`button[aria-label="${en.openDetail.replace('{name}', 'dsh-better-sidebar')}"]`)!.click()
    await settle()
    page.root.querySelector<HTMLButtonElement>(`button[aria-label="${en.uninstallLabel.replace('{name}', 'dsh-better-sidebar')}"]`)!.click()
    await settle()
    expect(page.callbacks.uninstall).toHaveBeenCalledWith('dsh-better-sidebar')
    page.set({ confirm: { packageName: 'dsh-better-sidebar', action: 'uninstall' } as never })
    await settle()
    expect(document.body.textContent).toContain(en.confirmUninstallTitle.replace('{name}', 'dsh-better-sidebar'))
  })

  it('shows notices as a dismissible toast', async () => {
    const page = await mount({ state: { notice: { kind: 'cancelled', seq: 1 } } })
    expect(page.root.textContent).toContain(en.installCancelled)
    const toast = page.root.querySelector('[data-dsh-toast]')
    expect(toast).not.toBeNull()
    expect(toast!.getAttribute('role')).toBe('alert')
  })

  it('marks the package an install enabled', async () => {
    const page = await mount({ state: { packages: [pkg()], highlight: 'dsh-better-sidebar' } })
    expect(page.root.querySelector('[data-plugin-package="dsh-better-sidebar"]')?.hasAttribute('data-plugin-highlight')).toBe(true)
  })

  it('reports client synchronization and retries it', async () => {
    const page = await mount({ state: { status: 'ready' } })
    page.clientSync.set({ syncing: true, failures: [{ id: 'mod', message: 'boom' }] })
    await settle()
    expect(page.root.textContent).toContain(en.clientSyncFailed)
    const retry = page.root.querySelector<HTMLButtonElement>('button')!
    expect(retry).not.toBeNull()
  })


  it('opens an official item page with its contributed summary, form, and sections', async () => {
    const page = await mount({ ledger: { items: [{ id: 'shell', label: 'Shell' }] } })
    expect(page.root.textContent).toContain('summary shell')
    page.root.querySelector<HTMLButtonElement>(`button[aria-label="${en.openDetail.replace('{name}', 'Shell')}"]`)!.click()
    await settle()
    const detail = page.root.querySelector('[data-plugin-item-detail="shell"]')
    expect(detail).not.toBeNull()
    expect(detail!.textContent).toContain('badge')
    expect(detail!.textContent).toContain('page shell')
    expect(detail!.textContent).toContain('detail section')
  })

  it('offers held-back official bundles on the More list and returns to the main list', async () => {
    const held = MORE_BUNDLES[0]!
    const page = await mount({
      state: {
        packages: [pkg({ name: held, official: true, optional: true, installed: false, availability: 'installation', removable: false, enabled: false })],
      },
    })
    const more = Array.from(page.root.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.includes(en.moreAction))
    more!.click()
    await settle()
    expect(page.root.querySelector(`[data-plugin-package="${held}"]`)).not.toBeNull()
    const back = page.root.querySelector<HTMLButtonElement>(`button[aria-label="${en.backToList}"]`)
    back!.click()
    await settle()
    expect(page.root.querySelector(`[data-plugin-package="${held}"]`)).toBeNull()
  })

  it('renders contributed detail actions, badges, and sections for a bundle page', async () => {
    const page = await mount({ state: { packages: [pkg()] } })
    page.root.querySelector<HTMLButtonElement>(`button[aria-label="${en.openDetail.replace('{name}', 'dsh-better-sidebar')}"]`)!.click()
    await settle()
    expect(page.root.querySelector('[data-plugin-detail="dsh-better-sidebar"]')!.textContent).toContain('detail action')
    expect(page.root.querySelector('[data-plugin-detail="dsh-better-sidebar"]')!.textContent).toContain('badge')
    expect(page.root.querySelector('[data-plugin-detail="dsh-better-sidebar"]')!.textContent).toContain('detail section')
  })

  it('shows a confirmed spec by name and version, and runs its retry', async () => {
    const page = await mount({
      state: {
        install: {
          ...IDLE_INSTALL, open: true, spec: 'dsh-x@1.2.3', phase: 'idle',
          confirmed: { title: 'X', version: '1.2.3' }, inputError: { problem: 'not-found', reason: 'missing' },
        },
      },
    })
    expect(document.body.textContent).toContain(en.installConfirmedRefused)
    expect(document.body.textContent).toContain('X')
    const retry = Array.from(document.body.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent === en.retry)
    retry!.click()
    await settle()
    expect(page.callbacks.runInstall).toHaveBeenCalled()
  })

  it('words a failed install and retries it', async () => {
    const page = await mount({
      state: {
        install: {
          ...IDLE_INSTALL, open: true, phase: 'failed', spec: 'dsh-x',
          subject: { kind: 'registry', spec: 'dsh-x', name: 'dsh-x', version: '1.0.0' },
          failure: { reason: 'boom', kind: 'network', stage: 'install' },
        },
      },
    })
    expect(document.body.textContent).toContain(en.installFailureNetwork)
    const retry = Array.from(document.body.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent === en.installRetry)
    retry!.click()
    await settle()
    expect(page.callbacks.runInstall).toHaveBeenCalled()
  })

  it('shows client sync progress, failure, and its retry', async () => {
    const page = await mount()
    page.clientSync.set({ syncing: true, failures: [] })
    await settle()
    expect(page.root.textContent).toContain(en.clientSyncing)
    page.clientSync.set({ syncing: false, failures: [{ id: 'mod', message: 'boom' }] })
    await settle()
    expect(page.root.textContent).toContain(en.clientSyncFailed)
    const retry = Array.from(page.root.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent === en.clientSyncRetry)
    retry!.click()
    await settle()
    expect(page.callbacks.retryClient).toHaveBeenCalled()
  })

  it('offers the activation slot after a bundle is switched on', async () => {
    const page = await mount({ state: { packages: [pkg({ enabled: false })] } })
    const toggle = page.root.querySelector<HTMLButtonElement>('[data-plugin-package="dsh-better-sidebar"] [role="switch"]')
    toggle!.click()
    await settle()
    expect(page.callbacks.setEnabled).toHaveBeenCalledWith('dsh-better-sidebar', true)
    page.set({ packages: [pkg({ enabled: true })] })
    await settle()
    expect(page.root.textContent).toContain('activation dsh-better-sidebar')
  })


  it('summarizes the toolbar update check and checks a registry bundle on its page', async () => {
    const page = await mount({
      state: {
        packages: [pkg({ update: 'registry' })],
        versions: {
          'dsh-better-sidebar': {
            phase: 'done',
            checkedAt: Date.now(),
            list: {
              status: 'listed', installed: '0.16.0', registry: null, attempts: [{ registry: null }],
              versions: [{ version: '0.17.0', tags: ['latest'], prerelease: false, bundle: true }], omitted: 0,
            },
          },
        },
      },
    })
    expect(page.root.textContent).toContain(en.updatesAvailable.replace('{count}', '1'))
    page.root.querySelector<HTMLButtonElement>(`button[aria-label="${en.openDetail.replace('{name}', 'dsh-better-sidebar')}"]`)!.click()
    await settle()
    expect(page.callbacks.ensureVersions).toHaveBeenCalledWith('dsh-better-sidebar')
  })

  it('names an update package that left the list by its package name', async () => {
    await mount({
      state: {
        update: {
          packageName: 'dsh-gone', from: '1.0.0', to: '1.1.0',
          source: { kind: 'registry', registry: null }, phase: 'confirm', steps: [], result: null, outputOpen: false,
        },
      },
    })
    expect(document.body.textContent).toContain(en.updateTitle.replace('{name}', 'dsh-gone'))
  })

  it('renders the update dialog for a running update', async () => {
    const page = await mount({
      state: {
        update: {
          packageName: 'dsh-better-sidebar', from: '0.16.0', to: '0.17.0',
          source: { kind: 'registry', registry: null }, phase: 'confirm', steps: [], result: null, outputOpen: false,
        },
      },
    })
    expect(document.body.textContent).toContain('The update replaces 0.16.0 with 0.17.0')
    page.set({ update: null })
    await settle()
  })
})
