// @vitest-environment jsdom
/** Authorized file routes use the same application menu and outcome reporting as previews. */
import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest'
import { fireEvent, screen } from '@testing-library/dom'
import { makeTranslate, mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { FileRouteAction, type FileRouteActionProps } from '../src/client/FileRouteAction.ts'
import { FileApplications, queryRoute } from '../src/client/file-applications.ts'
import { en } from '../src/client/locales.ts'
import type { OpenInAppOutcome } from '../src/client/outcome.ts'

beforeEach(() => {
  // jsdom has neither CSS.escape nor ResizeObserver, and the menu surface needs both.
  vi.stubGlobal('CSS', {
    supports: (property: string) => property === '-webkit-backdrop-filter',
    escape: (value: string) => value,
  })
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element): void {
      const size = { inlineSize: 160, blockSize: 30 }
      this.callback([{
        target, borderBoxSize: [size], contentBoxSize: [size], devicePixelContentBoxSize: [size], contentRect: new DOMRect(),
      }], this)
    }
    unobserve(): void {}
    disconnect(): void {}
  })
})

const mounts: ComponentMount[] = []

async function dispose(...views: ComponentMount[]): Promise<void> {
  for (const view of views) {
    mounts.splice(mounts.indexOf(view), 1)
    await view.dispose()
  }
}

afterEach(async () => {
  await dispose(...mounts.splice(0).reverse())
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const ACTION_URL = 'api/present.open?sessionId=s&seq=2&index=0'
const apps = [{ id: 'music', name: 'Music', default: true, icon: null }]

interface Bench {
  props: FileRouteActionProps
  onAction: Mock<(action: 'open' | 'reveal', application?: string) => Promise<OpenInAppOutcome>>
  report: Mock<(outcome: OpenInAppOutcome) => void>
}

/** The route reader production composes: one ref-counted association read per target. */
function bench(over: {
  available?: boolean
  pending?: boolean
  onAction?: Bench['onAction']
} = {}): Bench {
  const applications = new FileApplications({ path: async () => [], route: queryRoute })
  const onAction = over.onAction ?? vi.fn(async (): Promise<OpenInAppOutcome> => ({ kind: 'opened' }))
  const report = vi.fn<(outcome: OpenInAppOutcome) => void>()
  const props = {
    actionUrl: ACTION_URL,
    available: over.available ?? true,
    pending: over.pending ?? false,
    keyedSources: { fileApplications: (target: string) => applications.source('route', target) },
    refreshFileApplications: (target: string) => { applications.refresh('route', target) },
    onAction,
    report,
    t: makeTranslate(en),
  } as FileRouteActionProps
  return { props, onAction, report }
}

async function mount(props: FileRouteActionProps): Promise<ComponentMount> {
  const view = await mountComponent(FileRouteAction as never, props as never)
  mounts.push(view)
  return view
}

/** The control's split button element, whatever its state. */
const split = (view: ComponentMount): HTMLElement | null => view.container.querySelector<HTMLElement>('[data-open-target]')

/** The control's primary button. */
const main = (view: ComponentMount): HTMLElement | null => split(view)?.querySelector<HTMLElement>('button:first-child') ?? null

/** The menu chevron, present whenever the control offers more than one way to open. */
const chevron = (view: ComponentMount): HTMLElement | null =>
  split(view)?.querySelector<HTMLElement>(`button[aria-label="${en['path.more']}"]`) ?? null

/** Open menu rows, queried by role because the surface is hidden from the accessibility tree until placed. */
const items = (view: ComponentMount): HTMLElement[] => [...view.container.querySelectorAll<HTMLElement>('[role="menuitem"]')]

/** One open menu row by its label. */
const item = (view: ComponentMount, label: string): HTMLElement | undefined => items(view).find(row => row.textContent === label)

it('queries the authorized route, selects a handler, and keeps reveal last', async () => {
  const fetcher = vi.fn(async () => Response.json(apps))
  vi.stubGlobal('fetch', fetcher)
  const b = bench()
  const view = await mount(b.props)
  await vi.waitFor(() => { expect(main(view)?.getAttribute('aria-label')).toBe(en['open.title'].replace('{app}', 'Music')) })
  expect(fetcher).toHaveBeenCalledWith(ACTION_URL, { signal: expect.any(AbortSignal) as AbortSignal })
  fireEvent.pointerEnter(main(view)!)
  expect(await screen.findByText(en['open.title'].replace('{app}', 'Music'))).toBeTruthy()
  fireEvent.click(chevron(view)!)
  await settle()
  expect(items(view).map(row => row.textContent)).toEqual(['Music (default)', 'Show file location'])
  fireEvent.click(item(view, 'Music (default)')!)
  await settle()
  expect(b.onAction).toHaveBeenLastCalledWith('open', 'music')
  expect(b.report).toHaveBeenLastCalledWith({ kind: 'opened' })
  fireEvent.click(main(view)!)
  await settle()
  expect(b.onAction).toHaveBeenLastCalledWith('open', undefined)
})

it.each(['http', 'transport', 'invalid'] as const)('keeps reveal available after a %s query failure', async (failure) => {
  vi.stubGlobal('fetch', vi.fn(async () => {
    if (failure === 'transport') throw new Error('offline')
    return failure === 'http' ? new Response(null, { status: 404 }) : Response.json({ invalid: true })
  }))
  const b = bench()
  const view = await mount(b.props)
  await vi.waitFor(() => { expect(main(view)?.getAttribute('aria-label')).toBe(en['path.reveal']) })
  fireEvent.click(main(view)!)
  await settle()
  expect(b.onAction).toHaveBeenCalledWith('reveal', undefined)
})

it('does not query without a desktop and honors another pending gesture', async () => {
  const fetcher = vi.fn(async () => Response.json(apps))
  vi.stubGlobal('fetch', fetcher)
  const absent = bench({ available: false })
  const absentView = await mount(absent.props)
  expect(absentView.container.querySelector('button')).toBeNull()
  expect(fetcher).not.toHaveBeenCalled()
  await dispose(absentView)

  const b = bench({ pending: true })
  const view = await mount(b.props)
  await vi.waitFor(() => { expect(main(view)?.getAttribute('aria-label')).toBe(en['open.title'].replace('{app}', 'Music')) })
  expect(main(view)?.hasAttribute('disabled')).toBe(true)
})

it('reports failure and deliberate silence, and never renders a banner of its own', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(apps)))
  const failed = bench({ onAction: vi.fn(async (): Promise<OpenInAppOutcome> => ({ kind: 'failed', failure: 'openError' })) })
  const failedView = await mount(failed.props)
  await vi.waitFor(() => { expect(main(failedView)?.getAttribute('aria-label')).toBe(en['open.title'].replace('{app}', 'Music')) })
  fireEvent.click(main(failedView)!)
  await settle()
  expect(failed.report).toHaveBeenCalledWith({ kind: 'failed', failure: 'openError' })
  // The banner belongs to ui-open-in-app's frame-wide overlay entry, not to this card control.
  expect(screen.queryByRole('alert')).toBeNull()
  await dispose(failedView)

  const dropped = bench({ onAction: vi.fn(async (): Promise<OpenInAppOutcome> => ({ kind: 'skipped' })) })
  const droppedView = await mount(dropped.props)
  await vi.waitFor(() => { expect(main(droppedView)?.getAttribute('aria-label')).toBe(en['open.title'].replace('{app}', 'Music')) })
  fireEvent.click(main(droppedView)!)
  await settle()
  expect(dropped.report).toHaveBeenCalledWith({ kind: 'skipped' })
  expect(screen.queryByRole('alert')).toBeNull()
})
