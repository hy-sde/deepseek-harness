/** Selection and retention policy for independently owned Sidebar Session views. */
import type { ISessions, SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { defineEffectStore, identityEqual, type ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { SidebarSessionView } from './session-view.ts'

/** The reference is exclusively a framework SessionProvider target, not a business-component service. */
export interface SidebarSessionViewSnapshot {
  readonly sessionId: SessionId
  readonly reference: SessionReference
  readonly selected: boolean
  /** Stable for this View's lifetime, independently of Session injection bindings. */
  readonly retainTab: SidebarSessionView['retainTab']
}

/** The empty view list; the store keeps this identity between publishes of nothing. */
const NO_VIEWS: readonly SidebarSessionViewSnapshot[] = []
/** The views store's state: the selected and retained View targets. */
type SidebarSessionViewsState = { views: readonly SidebarSessionViewSnapshot[] }
/** The views store's actions: wholesale replacement is the only mutation. */
type SidebarSessionViewsActions = { setViews(draft: SidebarSessionViewsState, views: readonly SidebarSessionViewSnapshot[]): void }

/** The views store: the selected and retained View targets, replaced wholesale on every publish. */
const viewsStore = defineEffectStore<SidebarSessionViewsState, SidebarSessionViewsActions>({
  init: (): SidebarSessionViewsState => ({ views: NO_VIEWS }),
  actions: {
    setViews: (draft, views) => { draft.views = views },
  },
})

/** Selects and retires views; the Sidebar plugin's injected dependencies own global teardown. */
export class SidebarSessionViews {
  /** Selected and retained View targets observed by the root renderer. */
  readonly source: ObservableSnapshot<readonly SidebarSessionViewSnapshot[]>
  private readonly viewsInstance = viewsStore.create()
  private readonly views = new Map<SessionId, SidebarSessionView>()
  private readonly viewsByReference = new Map<SessionReference, SidebarSessionView>()
  private selected: SessionId | undefined
  private closed = false

  constructor(private readonly sessions: ISessions) {
    this.source = {
      getSnapshot: () => this.viewsInstance.getSnapshot().views,
      subscribe: listener => this.viewsInstance.subscribe(listener),
    }
  }

  /**
   * Change the foreground Session while preserving retained background Views.
   * @param sessionId - main selection, or absence.
   */
  select(sessionId: SessionId | undefined): void {
    if (this.closed || this.selected === sessionId) return
    this.selected = sessionId
    if (sessionId !== undefined && !this.views.has(sessionId)) {
      const view = new SidebarSessionView(sessionId, this.sessions, (disposed) => {
        this.viewsByReference.delete(disposed.reference)
      }, (released) => { this.prune(released) })
      this.views.set(sessionId, view)
      this.viewsByReference.set(view.reference, view)
    }
    for (const view of this.views.values()) this.prune(view)
    this.publish()
  }

  /**
   * Bind a committed root; release retired references after that root unmounts.
   * @param reference - framework target published by this owner.
   * @returns releases this committed mount.
   */
  mount(reference: SessionReference): () => void {
    const view = this.viewsByReference.get(reference)
    if (view === undefined) {
      if (this.closed) return () => {}
      throw new Error('Sidebar Session view reference is no longer owned')
    }
    return view.mount()
  }

  /** Plugin shutdown releases every view, including any awaiting a React unmount. */
  dispose(): void {
    this.closed = true
    this.views.clear()
    this.viewsInstance.actions.setViews(NO_VIEWS)
    for (const view of this.viewsByReference.values()) view.dispose()
  }

  private prune(view: SidebarSessionView): void {
    if (view.sessionId === this.selected || view.hasRetainedTabs || this.views.get(view.sessionId) !== view) return
    this.views.delete(view.sessionId)
    // Render targets must be withdrawn before an unmounted view can release its reference.
    this.publish()
    view.retire()
  }

  private publish(): void {
    // A snapshot holds the View's Session reference, and the renderer compares
    // published values structurally; marking each snapshot keeps that compare
    // out of the reference's Context graph.
    const ordered = [...this.views.values()].sort((a, b) => a.sessionId.localeCompare(b.sessionId))
    this.viewsInstance.actions.setViews(ordered.map(view => identityEqual({
      sessionId: view.sessionId, reference: view.reference, selected: view.sessionId === this.selected, retainTab: view.retainTab,
    })))
  }
}
