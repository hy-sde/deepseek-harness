// @vitest-environment jsdom
/**
 * Local DOM snapshots of the native sidebar shell through the real assembly
 * path: SlotTestRuntime mounts the package apply on its own fiber, the auto
 * frame supplies the layout owner share, and the snapshot captures exactly the
 * 'sidebar' slot's output. The child holes have no registrant here.
 */
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { en as commonEn } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { SidebarRoot } from '../src/client/SidebarRoot.ts'
import { en as sidebarEn } from '../src/client/locales.ts'
import { zh as sidebarZh } from '../src/client/locales.ts'
import { getAllByRole, getByRole, mountComponent, settle } from './native.ts'

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} })
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {} })))
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  vi.stubEnv('DSH_CLIENT_COMMIT_HASH', 'abc1234')
  vi.stubEnv('DSH_CLIENT_GIT_DIRTY', 'true')
  vi.stubEnv('DSH_CLIENT_VERSION', '1.2.3-rc.4')
})

afterEach(() => {
  document.body.replaceChildren()
  document.documentElement.removeAttribute('data-windows-titlebar')
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function bench(options: { locale?: 'en' } = {}) {
  const locale = options.locale === 'en' ? 'en' : 'zh'
  const dictionary = locale === 'en' ? sidebarEn : sidebarZh
  const t = makeTranslate({ ...commonEn, ...(locale === 'en' ? commonEn : commonZh), ...dictionary })
  const sources = {
    panels: createSnapshotStore([]), shortcuts: createSnapshotStore([]), entryPins: createSnapshotStore([]),
    entryActions: createSnapshotStore(false), panelInfo: createSnapshotStore({ activePanelId: null }),
    canStartSession: createSnapshotStore(true),
  }
  const props = {
    collapsed: false, width: 300, drawer: false,
    startSession: vi.fn(), toggleSidebar: vi.fn(), selectPanel: vi.fn(), setPinned: vi.fn(), trackEntryClick: vi.fn(),
    sources, t,
    renderSlot: (_h: unknown, _key: string, _owner: unknown, opts?: { fallback?: unknown }) => opts?.fallback ?? null,
    renderFactorySlot: () => null,
  }
  const mount = await mountComponent(SidebarRoot as never, props as never)
  return {
    container: mount.container,
    async show(next: Partial<typeof props>) { mount.setProps({ ...props, ...next } as never); await settle() },
    dispose: () => mount.dispose(),
  }
}


describe('sidebar shell snapshots', () => {
  it('renders the expanded column in the default locale (zh)', async () => {
    const shell = await bench()
    expect(getAllByRole(shell.container, 'button', '新建会话')).toHaveLength(2)
    expect(shell.container).toMatchSnapshot()
    await shell.dispose()
  })

  it('renders the expanded column (wordmark, capsule, empty holes)', async () => {
    const shell = await bench({ locale: 'en' })
    expect(getAllByRole(shell.container, 'button', 'New session')).toHaveLength(2)
    expect(shell.container).toMatchSnapshot()
    await shell.dispose()
  })

  it('renders the collapsed rail in place', async () => {
    const shell = await bench({ locale: 'en' })
    const root = shell.container.firstElementChild
    await shell.show({ collapsed: true, width: 56, drawer: false })
    await new Promise((resolve) => { setTimeout(resolve, 160) })
    expect(getAllByRole(shell.container, 'button', 'New session')).toHaveLength(1)
    expect(shell.container).toMatchSnapshot()
    expect(shell.container.firstElementChild).toBe(root)
    await shell.dispose()
  })

  it('renders Windows caption controls in expanded and collapsed states', async () => {
    document.documentElement.setAttribute('data-windows-titlebar', '')
    const shell = await bench({ locale: 'en' })
    expect(shell.container).toMatchSnapshot('windows expanded')
    await shell.show({ collapsed: true, width: 0, drawer: false })
    await new Promise((resolve) => { setTimeout(resolve, 160) })
    expect(getAllByRole(shell.container, 'button', 'New session')).toHaveLength(1)
    expect(shell.container).toMatchSnapshot('windows collapsed')
    getByRole(shell.container, 'button', 'Open sidebar')
    await shell.dispose()
  })
})
