/**
 * Shared native harness for the body specs: a real store instance, a real
 * paged-read face, live source atoms, and composed props for one tab record.
 */
import { vi, onTestFinished } from 'vitest'
import type { Mock } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { ResourceRegistry } from '../../resources/src/client/resources.ts'
import { SnapshotAtoms, createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type { RemoteFailure, RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { WorkspaceFileStat, WorkspaceFileText } from '@deepseek-ai/dsh-api-workspace-files/types'
import type { SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ResourceSnapshot } from '@deepseek-ai/dsh-client-resources/client'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { TextPreviewProps } from '../src/client/document/TextPreview.ts'
import { textFace } from '../src/client/document/face.ts'
import type { TextInjected } from '../src/client/document/face.ts'
import type { DocumentFileBytes, ReadDocumentBytes, ReadWorkspaceFilePage, SessionFile } from '../src/client/rpc.ts'
import { createTextStore } from '../src/client/store.ts'
import type { TextStore } from '../src/client/store.ts'
import type { DocumentPreviewProps } from '../src/client/contract/document.ts'
import { TextBody } from '../src/client/text/TextBody.ts'
import { textBodyDefinition } from '../src/client/text/index.ts'
import type { DocumentPreviewDefinition } from '../src/client/contract/document.ts'
import type { TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import type { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'

export function createResources(): ResourceRegistry {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  return new ResourceRegistry(ctx)
}

export const TAB_ID = 'tab-1' as TabId
export const SESSION = 's-1' as SessionId
/** The path relative to the session's workspace root, as the Host receives it. */
export const PATH = 'work/notes.md'
export const ABSOLUTE_PATH = '/host/project/work/notes.md'
/** The tab's address: the file under this session's scope. */
export const ADDRESS = 'dsh-resource://file/session/s-1/work/notes.md'
/** What the address names, as the face receives it. */
export const FILE: SessionFile = { sessionId: SESSION, path: PATH }

/** One page the Host would return. */
export function page(offset: number, lines: readonly string[], eof: boolean, version = 'v1'): RemoteResult<WorkspaceFileText> {
  return { ok: true, value: { absolutePath: ABSOLUTE_PATH, version, offset, text: lines.join('\n'), lines: lines.length, eof, bytes: 100 } }
}

/** One failed page read. */
export function failure(code: string, details: Record<string, unknown> = {}): RemoteResult<WorkspaceFileText> {
  return { ok: false, error: { code, message: 'boom', details } as unknown as RemoteFailure }
}

/**
 * Type one spec's slot stub as the render seat the composed props declare: a
 * key the stub leaves out renders no child, an absence the seat's return type
 * cannot spell, so the cast sits here once instead of at every stub.
 * @param stub - renders one slot key, or null to leave that key unrendered.
 * @returns the renderSlot seat of {@link TextPreviewProps}.
 */
export function slotStub(
  stub: (h: Html.H<never>, key: string, owner: unknown, opts?: { readonly entryKey?: string }) => View.Content<never> | null,
): TextPreviewProps['renderSlot'] {
  return stub as TextPreviewProps['renderSlot']
}

/** Key-echoing translate that also shows its parameters. */
export function t(key: string, params?: Record<string, unknown>): string {
  return params === undefined ? key : `${key}(${Object.entries(params).map(([k, v]) => `${k}=${String(v)}`).join(',')})`
}

/** Flush native rendering, commands, and settled reads. */
export async function settle(ms = 30): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<undefined>()
  setTimeout(() => { resolve(undefined) }, ms)
  await promise
}

/** What one tab record's harness hands a spec. */
export interface Harness {
  instance: TextStore['create'] extends (...args: never[]) => infer R ? R : never
  face: TextInjected
  read: Mock<ReadWorkspaceFilePage>
  bytes: Mock<ReadDocumentBytes>
  controller: AbortController
  file: WorkspaceFileStat | undefined
  tabInfoSource: HostObservable<SidebarRightTabInfo | undefined>
  definitionsSource: HostObservable<readonly DocumentPreviewDefinition[]>
  setTabInfo(info: SidebarRightTabInfo | undefined): void
  setDefinitions(definitions: readonly DocumentPreviewDefinition[]): void
  props(overrides?: Partial<PropsInput>): TextPreviewProps
  script(offset: number, result: RemoteResult<WorkspaceFileText>): void
  setVersion(version: string | undefined): void
  setFailure(failure: RemoteFailure | undefined): void
}

interface PropsInput {
  navigation: { params?: unknown; revision: number }
  contentId: string
  title: string
  definitions: readonly DocumentPreviewDefinition[]
  renderSlot: TextPreviewProps['renderSlot']
  renderFactorySlot: TextPreviewProps['renderFactorySlot']
}

function meta(version: string | undefined, failure: RemoteFailure | undefined): ResourceSnapshot<WorkspaceFileStat> {
  const value = version === undefined ? undefined : { absolutePath: ABSOLUTE_PATH, version, bytes: 100 }
  return failure === undefined
    ? { status: version === undefined ? 'loading' : 'live', value, failure: undefined }
    : { status: 'failed', value, failure }
}

/**
 * One tab record's harness.
 * @param script - the page each offset resolves to; an unscripted offset fails `not-found`.
 * @param tabId - owning tab record.
 * @returns the store, scripted faces, live sources, and a props builder.
 */
export function harness(script: Record<number, RemoteResult<WorkspaceFileText>> = {}, tabId = TAB_ID): Harness {
  const instance = createTextStore().create()
  const atoms = new SnapshotAtoms()
  const mirror = createSnapshotStore(instance.getSnapshot(), { flush: 'sync' })
  const unsubscribeMirror = instance.subscribe(() => { mirror.set(instance.getSnapshot()) })
  onTestFinished(unsubscribeMirror)
  const pages: Record<number, RemoteResult<WorkspaceFileText>> = { ...script }
  const read = vi.fn<ReadWorkspaceFilePage>((_session, _path, offset) =>
    Promise.resolve(pages[offset] ?? failure('workspace-file/not-found', { path: PATH })))
  const bytes = vi.fn<ReadDocumentBytes>()
  const face = textFace(read, bytes, createResources())(SESSION, instance.actions)
  const current = { version: 'v1' as string | undefined, failure: undefined as RemoteFailure | undefined }
  const metaSource = createSnapshotStore(meta(current.version, undefined))
  const refresh = (): void => { metaSource.set(meta(current.version, current.failure)) }
  const controller = new AbortController()
  onTestFinished(() => { controller.abort() })
  const tabActions = { bindCommands: vi.fn(() => vi.fn()), openResource: vi.fn(), openTab: vi.fn(), close: vi.fn(), replace: vi.fn() }
  const definitions = [textBodyDefinition(() => t('viewer.text'))]
  const tabInfoSource = createSnapshotStore<SidebarRightTabInfo | undefined>(undefined)
  const definitionsSource = createSnapshotStore<readonly DocumentPreviewDefinition[]>(definitions)
  const info = (navigation: { params?: unknown; revision: number }, contentId: string, title: string): SidebarRightTabInfo => ({
    sidebar: { expanded: true, fullscreen: false },
    panel: { id: 'pane-1' as never, isFloating: false },
    tab: {
      id: tabId, kind: 'text', contentId, title, visible: true,
      navigation: { address: contentId, params: navigation.params, revision: navigation.revision } as never,
      signal: controller.signal,
      actions: tabActions as never,
    },
  })
  tabInfoSource.set(info({ revision: 1 }, ADDRESS, 'notes.md'))
  const defaultSlot = slotStub((h, key, owner) => {
    if (key === 'sidebar.right.tab.document') {
      return h.div.attr('data-body', '').children(TextBody(h, { props: { ...owner as DocumentPreviewProps } }))
    }
    if (key === 'sidebar.right.tab.document.action') return null
    return h.div.attr('data-slot', key).attr('data-slot-path', (owner as { absolutePath?: string }).absolutePath ?? '')
  })
  const props = (overrides: Partial<PropsInput> = {}): TextPreviewProps => {
    const navigation = overrides.navigation ?? { revision: 1 }
    const contentId = overrides.contentId ?? ADDRESS
    const title = overrides.title ?? 'notes.md'
    tabInfoSource.set(info(navigation, contentId, title))
    definitionsSource.set(overrides.definitions ?? definitions)
    const resource = (_address: string) => atoms.of(metaSource)
    return {
      sessionId: SESSION,
      sources: {
        tabInfo: atoms.of(tabInfoSource),
        documentPreviews: atoms.of(definitionsSource),
      },
      keyedSources: { resource, tabInfo: () => atoms.of(tabInfoSource) } as never,
      store: atoms.of(mirror),
      actions: instance.actions,
      loadPage: face.loadPage,
      reloadPages: face.reloadPages,
      prepareRenderer: face.prepareRenderer,
      loadAll: face.loadAll,
      reloadAll: face.reloadAll,
      addResource: face.addResource,
      setResources: face.setResources,
      renderSlot: overrides.renderSlot ?? defaultSlot,
      renderFactorySlot: overrides.renderFactorySlot ?? ((h: Html.H<never>, name: string) => h.div.attr('data-navigator-factory', name)),
      contextMenuPart: _target => builder => builder,
      t,
    } as TextPreviewProps
  }
  return {
    instance,
    face,
    read,
    bytes,
    controller,
    get file() { return metaSource.getSnapshot().value },
    tabInfoSource,
    definitionsSource,
    setTabInfo(value) { tabInfoSource.set(value) },
    setDefinitions(value) { definitionsSource.set(value) },
    props,
    script(offset, result) { pages[offset] = result },
    setVersion(version) { current.version = version; refresh() },
    setFailure(failure) { current.failure = failure; refresh() },
  }
}

/** Native byte result returned by the generated workspace Remote. */
export function byteResult(data = new Uint8Array([0, 1, 255])): RemoteResult<DocumentFileBytes> {
  return { ok: true, value: { absolutePath: '/host/notes', version: 'v1', offset: 0, eof: true, bytes: data.byteLength, data } }
}

/** The body-slot owner shape used by markers in fixtures. */
export type BodyOwner = Parameters<PropsRenderSlots<'sidebar.right.tab.document'>['renderSlot']>[2]

export type { View }
