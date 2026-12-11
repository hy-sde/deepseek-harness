/**
 * Mount the files page or a preview's navigator over a real store instance,
 * a real face, and a scripted listing.
 *
 * The components are native, so the harness composes the framework props a
 * Slot entry would: atom-bound standard sources, the injected face, the locale
 * seat, and the two slot renderers. Unused Factory framework props throw if
 * called. The row the navigator measures reports a width the spec sets,
 * because jsdom lays nothing out.
 */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { onTestFinished, vi } from 'vitest'
import type { Mock } from 'vitest'
import { within } from '@testing-library/dom'
import { SnapshotAtoms, createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { createContextMenuPart } from '@deepseek-ai/dsh-client-ui-context-menu/src/client/trigger.ts'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SidebarRightTabActions, SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { PaneId, TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import { act, cleanupMounts, mountInto } from './native-view.client.ts'
import { TreeFixture } from './tree-fixture.client.tsx'
import type { FileTreeInput } from '../src/client/FileTree.ts'
import { filesFace } from '../src/client/face.ts'
import type { FilesInjected } from '../src/client/face.ts'
import { FileNavigator } from '../src/client/FileNavigator.ts'
import { FilesBody } from '../src/client/FilesBody.ts'
import type { FilesBodyProps } from '../src/client/FilesBody.ts'
import { NavigatorToggle } from '../src/client/NavigatorToggle.ts'
import { zh } from '../src/client/locales.ts'
import type { WorkspaceSearchPreferenceBook } from '../src/client/search-preferences.ts'
import { createFilesStore } from '../src/client/store.ts'
import type { FilesStoreInstance } from '../src/client/store.ts'
import { scriptedList } from './scripted-list.client.ts'
import type { ScriptedList } from './scripted-list.client.ts'
import { memoryBook, scriptedSearch, type ScriptedSearch } from './search-fixture.client.ts'

// jsdom ships no `CSS.escape`, which tooltip placement uses to find its anchor
// by id; without it every anchored tooltip fails its mount in these specs.
globalThis.CSS ??= {
  escape: (value: string) => value.replace(/[^\w-]/g, character => `\\${character}`),
} as unknown as typeof CSS

export const SESSION = 's-test' as SessionId
export const ROOT = '/work/app'
export const TAB = 'tab-1' as TabId
export const PANE = 'pane-1' as PaneId

export { act, cleanupMounts }

/** The owner's tab actions as recording mocks. */
interface MockedTabActions {
  readonly bindCommands: Mock<SidebarRightTabActions['bindCommands']>
  readonly openResource: Mock<SidebarRightTabActions['openResource']>
  readonly openTab: Mock<SidebarRightTabActions['openTab']>
  readonly close: Mock<SidebarRightTabActions['close']>
}

/** What the tab and its pane look like to the components; a spec may change it and rerender. */
export interface Placement {
  contentId: string
  isFloating?: boolean
  /** The tab drawing; a spec changes it, with `signal`, to replace the tab in the same pane. */
  tabId: TabId
  /** The drawing tab's lifetime. */
  signal: AbortSignal
  refreshShortcut?: SidebarRightTabInfo['tab']['refreshShortcut']
  /** The session's working directory as `useSessions` reports it; `null` for a session without one. */
  cwd: string | null
}

/** The role and text queries a spec runs over one drawing. */
export interface ViewQueries {
  /** @param role - the accessible role. @param options - the accessible name to match. @returns the matching element. */
  getByRole(role: string, options?: { readonly name?: string | RegExp }): HTMLElement
  /** @param role - the accessible role. @param options - the accessible name to match. @returns the matching element, or null. */
  queryByRole(role: string, options?: { readonly name?: string | RegExp }): HTMLElement | null
  /** @param text - the text to match. @returns the matching element. */
  getByText(text: string | RegExp): HTMLElement
}

/** What a spec holds after mounting: the rendered view and every hand on the tree. */
export type Mounted =
  & ViewQueries
  & {
    readonly shared: ReturnType<typeof harness>['shared']
    /** The drawing, which a remount replaces. */
    readonly view: ViewQueries & {
      readonly container: HTMLElement
      /** Unmount this drawing, as a closing tab does. */
      unmount(): Promise<void>
    }
    /** The drawing's container, also reachable as `view.container`. */
    readonly container: HTMLElement
    /** Unmount this drawing, as a closing tab does. */
    unmount(): Promise<void>
    readonly instance: FilesStoreInstance
    readonly script: ScriptedList
    /** The search the face calls; it matches nothing until a spec gives it matches. */
    readonly search: ScriptedSearch['search']
    /** That search's script: the searches it started, and how it answers later ones. */
    readonly searches: ScriptedSearch
    /** The search preferences of every workspace, which another mount may share. */
    readonly book: WorkspaceSearchPreferenceBook
    readonly face: FilesInjected
    /** The first tab's lifetime. */
    readonly controller: AbortController
    /** Whether a registered tab type opens files; `set` it and every drawing hears it. */
    readonly viewers: { readonly set: (open: boolean) => void }
    readonly tabActions: MockedTabActions
    readonly onOpen: Mock<(address: string) => void>
    /** The tab's address and the pane's presentation, read on every render. */
    readonly placement: Placement
    /** The width the navigator's row reports. */
    readonly row: ReturnType<typeof measureRows>['row']
    /** The fullscreen media query, notified independently of row measurements. */
    readonly viewport: ReturnType<typeof measureRows>['viewport']
    /** Whether a navigator that can draw a tree has the face placed beside a tab's content. */
    readonly beside: (tabId: TabId) => boolean
    /** Draw again after changing `placement` or `row`. */
    readonly rerender: () => Promise<void>
    /** Draw a fresh tree over the same store and face, as a tab switch remounts it. */
    readonly remount: () => Promise<Mounted>
  }

/** The tab as the session's tab source reports it. */
function tabInfoOf(placement: Placement, tabActions: MockedTabActions): SidebarRightTabInfo {
  return {
    sidebar: { expanded: true, fullscreen: false },
    panel: { id: PANE, isFloating: placement.isFloating ?? false },
    tab: {
      id: placement.tabId, kind: 'files', contentId: placement.contentId, title: zh['type.label'], visible: true,
      navigation: { address: placement.contentId, params: undefined, revision: 1 },
      signal: placement.signal,
      actions: tabActions, refreshShortcut: placement.refreshShortcut,
    },
  }
}

/** The session list as `useSessions` reports it, for the session's working directory. */
function sessionsAt(cwd: string | null): SessionListState {
  return {
    ids: cwd === null ? [] : [SESSION],
    byId: cwd === null ? {} : { [SESSION]: { id: SESSION, displayTitle: 'files', running: false, retainedBy: {}, blank: false, updatedAt: 0, cwd } },
    phase: 'ready',
    projectionsBySession: {},
  }
}

/** One store instance, one face, one owner share. */
function harness(placement: Placement, controller: AbortController, book: WorkspaceSearchPreferenceBook) {
  const instance = createFilesStore().create()
  const script = scriptedList()
  const searches = scriptedSearch()
  const search = searches.search
  // Whether some tab type opens files: one predicate per answer, as registrations change it.
  const listeners = new Set<() => void>()
  let check = (_address: string): boolean => true
  const viewers = {
    set: (open: boolean): void => {
      check = () => open
      for (const listener of listeners) listener()
    },
  }
  const canOpen = {
    getSnapshot: () => check,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
  // The owner's count of drawings that placed the face beside each tab.
  const placed = new Map<TabId, number>()
  const navigation = createSnapshotStore({ address: placement.contentId, params: undefined, revision: 0 })
  const face = filesFace(script.list, script.watch, canOpen, () => navigation, search, book)(SESSION, instance, (tabId) => {
    placed.set(tabId, (placed.get(tabId) ?? 0) + 1)
    return () => { placed.set(tabId, placed.get(tabId)! - 1) }
  })
  const beside = (tabId: TabId): boolean => (placed.get(tabId) ?? 0) > 0
  onTestFinished(async () => {
    controller.abort()
    await script.dispose()
  })
  const tabActions: MockedTabActions = {
    bindCommands: vi.fn(() => vi.fn()),
    openResource: vi.fn<SidebarRightTabActions['openResource']>(),
    openTab: vi.fn<SidebarRightTabActions['openTab']>(),
    close: vi.fn<SidebarRightTabActions['close']>(),
  }
  const tabInfo = createSnapshotStore<SidebarRightTabInfo>(tabInfoOf(placement, tabActions))
  const sessions = createSnapshotStore<SessionListState>(sessionsAt(placement.cwd))
  // The renderer binds host observables to atoms; composing the props here does the same once.
  const atoms = new SnapshotAtoms()
  const { sources: faceSources, keyedSources: faceKeyed, ...members } = face
  const sources = {
    tabInfo: atoms.of(tabInfo),
    sessions: atoms.of(sessions),
    canOpen: atoms.of(faceSources.canOpen),
  }
  const keyedSources = {
    rowWidth: (paneId: string) => atoms.of(faceKeyed.rowWidth(paneId)),
    searchPreferences: (cwd: string) => atoms.of(faceKeyed.searchPreferences(cwd)),
  }
  const onOpen = vi.fn<(address: string) => void>()
  const openMenu = vi.fn<() => void>()
  const t = makeTranslate(zh)
  const shared = {
    onOpen,
    openMenu,
    // The navigator draws its tree through the Factory renderer, over the input it hands the occurrence.
    renderFactorySlot: (ih: never, name: string, input: object) => name === 'sidebar.files.tree'
      ? TreeFixture(ih, { props: { ...input as FileTreeInput, t } } as never)
      : (ih as unknown as Html.H<never>).text(''),
    sources,
    keyedSources,
    store: atoms.of(instance),
    actions: instance.actions,
    tabInfo: sources.tabInfo,
    sessionId: SESSION,
    contextMenuPart: createContextMenuPart(openMenu, () => true),
    // The seats every Slot entry composes; a component that reads none leaves them alone.
    useRemoteAccess: () => true,
    inputActions: unusedFactoryProps.inputActions,
    ...members,
    t,
  }
  return {
    instance, script, search, searches, book, face, controller, viewers, tabActions, onOpen, beside, shared,
    tabInfo, sessions, rewrite(placement: Placement): void {
      tabInfo.set(tabInfoOf(placement, tabActions))
      sessions.set(sessionsAt(placement.cwd))
    },
  }
}

/** The page body's props, which draw the real navigator through the Factory renderer. */
const PageRoot = Html.component({
  name: '@dsh/test/files-page-root',
  props: componentProps<{ readonly body: object; readonly navigator: object }>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => FilesBody(h, {
    key: 'page',
    props: {
      ...h.props.body,
      renderFactorySlot: (ih: never, name: string, input: object) => name === 'sidebar.files.navigator'
        ? FileNavigator(ih, { props: { ...h.props.navigator, ...input } } as never) as never
        : (ih as unknown as Html.H<never>).text(''),
    },
  } as never) as never,
})

/** A preview's navigator and its toggle, as the document preview draws their Factories. */
const NavigatorRoot = Html.component({
  name: '@dsh/test/files-navigator-root',
  props: componentProps<{ readonly toggle: object; readonly navigator: object }>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.div.style({ display: 'contents' }).children(
    NavigatorToggle(h, { key: 'toggle', props: h.props.toggle } as never),
    // The slot renderer wraps an occurrence without a box of its own.
    h.div.style({ display: 'contents' }).children(FileNavigator(h, { key: 'navigator', props: h.props.navigator } as never)),
  ) as never,
})

/**
 * Report the spec's row width for the rows a navigator measures: the
 * preview's row this harness draws, and the files page's content row.
 * @param recordObservers - capture navigator notifications; page specs may provide their own observers.
 * @returns independently controlled row measurements and fullscreen media changes.
 */
function measureRows(recordObservers: boolean) {
  const callbacks = new Set<() => void>()
  class RecordingResizeObserver implements ResizeObserver {
    private readonly report: () => void
    constructor(callback: ResizeObserverCallback) {
      this.report = () => { callback([], this) }
      callbacks.add(this.report)
    }
    observe(): void {}
    unobserve(): void {}
    disconnect(): void { callbacks.delete(this.report) }
  }
  const row = {
    width: 900,
    observers: callbacks,
    report(width: number): void {
      row.width = width
      for (const callback of callbacks) callback()
    },
  }
  const viewport = Object.assign(new EventTarget(), {
    matches: false,
    report(matches: boolean): void {
      viewport.matches = matches
      viewport.dispatchEvent(new Event('change'))
    },
  })
  if (recordObservers) {
    vi.stubGlobal('ResizeObserver', RecordingResizeObserver)
    vi.stubGlobal('matchMedia', () => viewport)
    onTestFinished(() => { vi.unstubAllGlobals() })
  }
  // jsdom lays nothing out, so every other box is empty as it would be anyway.
  const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const width = this.matches('[data-test-row], [data-files-content]') ? row.width : 0
    return { x: 0, y: 0, top: 0, left: 0, bottom: 0, right: width, width, height: 0, toJSON: () => ({}) }
  })
  onTestFinished(() => { spy.mockRestore() })
  return { row, viewport }
}

function unusedFrameworkProp(): never {
  throw new Error('Unexpected Factory framework prop call')
}

const unusedFactoryProps = {
  useFactorySlot: unusedFrameworkProp,
  useSession: unusedFrameworkProp,
  useProjection: unusedFrameworkProp,
  useAccess: unusedFrameworkProp,
  useSessionStatus: unusedFrameworkProp,
  useSessionRetainInfo: unusedFrameworkProp,
  useSessionAccess: unusedFrameworkProp,
  useWorkspaces: unusedFrameworkProp,
  useWorkspaceAccess: unusedFrameworkProp,
  usePanelInfo: unusedFrameworkProp,
  useResource: unusedFrameworkProp,
  useConversation: unusedFrameworkProp,
  useInput: unusedFrameworkProp,
  useChat: unusedFrameworkProp,
  useTrajectory: unusedFrameworkProp,
  inputActions: {
    insertQuote: unusedFrameworkProp,
    captureInsertion: unusedFrameworkProp,
    insertText: unusedFrameworkProp,
    setDraft: unusedFrameworkProp,
    persistDraft: unusedFrameworkProp,
    addAttachments: unusedFrameworkProp,
    removeAttachment: unusedFrameworkProp,
    pruneAttachments: unusedFrameworkProp,
    submit: unusedFrameworkProp,
  },
}

/**
 * Mount one drawing and wire its rerender and remount.
 * @param placement - the tab's address, the pane's presentation, and the session's working directory.
 * @param component - the native root that draws it.
 * @param compose - the root props over the harness hands.
 * @param recordObservers - capture navigator measurement notifications.
 * @param book - the search preferences, shared with another mount when given.
 * @returns the mounted hands.
 */
async function mount(
  given: Omit<Placement, 'tabId' | 'signal'>,
  component: unknown,
  compose: (hands: ReturnType<typeof harness>) => object,
  recordObservers = false,
  book: WorkspaceSearchPreferenceBook = memoryBook(),
  reused?: { readonly hands: ReturnType<typeof harness>; readonly placement: Placement },
): Promise<Mounted> {
  const controller = reused?.hands.controller ?? new AbortController()
  const placement: Placement = reused?.placement ?? { ...given, tabId: TAB, signal: controller.signal }
  const hands = reused?.hands ?? harness(placement, controller, book)
  const { row, viewport } = measureRows(recordObservers)
  const container = document.createElement('div')
  // The row the preview's own content sits in, as the sidebar-right host draws it.
  const host = document.createElement('div')
  host.setAttribute('data-test-row', '')
  container.append(host)
  document.body.append(container)
  const props = compose(hands)
  const mountHandle = await mountInto(component, props, host)
  const view = {
    ...within(mountHandle.container),
    container,
    unmount: () => mountHandle.dispose(),
  } as unknown as Mounted['view']
  const mounted: Mounted = {
    ...hands, ...view, shared: hands.shared, view, placement, row, viewport,
    rerender: async () => {
      hands.rewrite(placement)
      await settle()
    },
    // A remount keeps the store and the face, as a tab switch over a live pane
    // does, and reports the placement as it stands: the successor draws before
    // the task ends, so what the pane left for that same task is still open.
    remount: async () => {
      hands.rewrite(placement)
      const closed = mountHandle.dispose()
      container.remove()
      const next = await mount(given, component, compose, recordObservers, book, { hands, placement })
      await closed
      return next
    },
  }
  return mounted
}

/**
 * Mount the `files` page, whose Factory slot draws the real navigator.
 * @param cwd - the session's working directory; `null` for a session without one.
 * @param placement - the pane's presentation and the tab's refresh binding.
 * @returns the mounted hands.
 */
export async function mountBody(cwd: string | null = ROOT, placement: Partial<Placement> = {}): Promise<Mounted> {
  return await mount({ contentId: 'sidebar://files', ...placement, cwd }, PageRoot, hands => ({
    body: {
      ...hands.shared,
      // The page draws the tab's external actions through a slot this harness leaves empty.
      renderSlot: (ih: Html.H<never>) => ih.text(''),
    } as unknown as FilesBodyProps,
    navigator: hands.shared,
  }))
}

/**
 * Mount a preview's navigator and its toggle, as the document preview renders their Factories.
 * @param contentId - the previewed file's address.
 * @param placement - the pane's presentation.
 * @param cwd - the session's working directory; `null` for a session without one.
 * @param book - the search preferences, shared with another mount when given.
 * @returns the mounted hands.
 */
export async function mountNavigator(
  contentId: string,
  placement: Partial<Placement> = {},
  cwd: string | null = ROOT,
  book?: WorkspaceSearchPreferenceBook,
): Promise<Mounted> {
  return await mount({ contentId, ...placement, cwd }, NavigatorRoot, hands => ({
    toggle: hands.shared,
    navigator: { ...hands.shared, page: false },
  }), true, book)
}
