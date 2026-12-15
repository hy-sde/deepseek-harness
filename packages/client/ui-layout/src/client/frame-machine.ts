import { HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import {
  RIGHTBAR_DEFAULT_RATIO,
  SIDEBAR_AUTO_COLLAPSE,
  SIDEBAR_COLLAPSED,
  SIDEBAR_DEFAULT,
  SIDEBAR_DRAWER_BREAKPOINT,
  computeColumns,
} from './columns.ts'
import type { AppFrameEffectColumns } from './AppFrame.component.ts'

/**
 * The owner-side frame facts the {@link AppFrameEffect} twin consumes: the React
 * `AppFrame.tsx` derivations (viewport, drawer/transition/animation state
 * machines, drag bases) lifted out of the component into the layout owner, so
 * the component stays a pure props view.
 */
export interface FrameFacts {
  readonly viewport: number
  readonly sidebarCollapsed: boolean
  readonly drawer: boolean
  readonly drawerOpen: boolean
  readonly centeredSidebar: boolean
  readonly windowsTitlebar: boolean
  readonly darwin: boolean
  readonly sidebarWidth: number
  readonly rightbarPreference: number
  readonly cols: AppFrameEffectColumns
  readonly normal: AppFrameEffectColumns
  readonly rightbarShown: boolean
  readonly rightbarFullscreen: boolean
  readonly rightbarInstant: boolean
  readonly sidebarInstant: boolean
  readonly dragging: boolean
  readonly animating: boolean
  readonly leadingMounted: boolean
  readonly panelId: string | null
  readonly productTitle: string
}

/** Callbacks the machine exposes in its facts; the frame view forwards gestures. */
export interface FrameFactsCallbacks {
  readonly onToggleSidebar: () => void
  readonly onSidebarDrag: (dx: number) => void
  readonly onRightbarDrag: (dx: number) => void
  readonly onSidebarStart: () => void
  readonly onRightbarStart: () => void
  readonly onDragEnd: () => void
  /** Fast-path settle for the view's `transitionend` on the frame grid. */
  readonly onSettled: () => void
}

/** Layout store panel actions the machine drives during drag gestures. */
export interface FrameMachinePanels {
  readonly toggleSidebar: () => void
  readonly setSidebarWidth: (px: number) => void
  readonly setRightbarWidth: (px: number) => void
}

/** Timer fallback duration for the track-animation settle (React parity). */
const SETTLE_FALLBACK_MS = 600

/**
 * Derives the frame facts from the layout store snapshot, the folded-landscape
 * observable, and document flags, and republishes on every input change. Owns
 * the drag bases, the sidebar-instant and track-animation state machines, and
 * the panel callbacks; the mounting shell feeds viewport widths in.
 */
export class FrameMachine {
  private readonly panels: FrameMachinePanels
  private readonly layoutInfo: HostObservable<LayoutInfoSnapshot>
  private readonly panelId: () => string | null
  private readonly foldedLandscape: HostObservable<boolean>
  private readonly productTitle: () => string
  private readonly listeners = new Set<() => void>()
  private viewport = 0
  private dragging = false
  private sidebarBase: number | null = null
  private rightbarBase: number | null = null
  /** Previous transition inputs for the sidebar-instant machine. */
  private previousCollapsed = false
  /** Previous toggle signature for the animation machine; `-1` = unchanged viewport. */
  private previousViewport = -1
  private trackToggle = ''
  private animating = 0
  private settleTimer: ReturnType<typeof setTimeout> | undefined

  constructor(options: {
    readonly panels: FrameMachinePanels
    readonly layoutInfo: HostObservable<LayoutInfoSnapshot>
    readonly panelId: () => string | null
    readonly foldedLandscape: HostObservable<boolean>
    readonly productTitle: () => string
  }) {
    this.panels = options.panels
    this.layoutInfo = options.layoutInfo
    this.panelId = options.panelId
    this.foldedLandscape = options.foldedLandscape
    this.productTitle = options.productTitle
  }

  /**
   * Reads the current facts without subscribing.
   * @returns the layout facts computed from the current inputs.
   */
  snapshot(): FrameFacts {
    const layoutInfo = this.layoutInfo.getSnapshot()
    const viewport = this.viewport
    const windowsTitlebar = document.documentElement.hasAttribute('data-windows-titlebar')
    const darwin = document.documentElement.dataset.platform === 'darwin'
    const foldedLandscape = this.foldedLandscape.getSnapshot()
    const drawer = viewport < SIDEBAR_DRAWER_BREAKPOINT && !windowsTitlebar
    const centeredSidebar = foldedLandscape && viewport >= SIDEBAR_DRAWER_BREAKPOINT
    const narrow = viewport < SIDEBAR_AUTO_COLLAPSE
    const sidebarCollapsed = narrow ? !layoutInfo.narrowExpanded : layoutInfo.sidebar === 0
    const drawerOpen = drawer && !sidebarCollapsed
    const sidebarInstant = drawer && sidebarCollapsed && this.previousCollapsed
    const rightbarShown = layoutInfo.rightbarShown
    const rightbarFullscreen = layoutInfo.rightbarFullscreen
    const rightbarInstant = layoutInfo.rightbarInstant
    const sidebarBase = layoutInfo.sidebar === 0 ? SIDEBAR_DEFAULT : layoutInfo.sidebar
    const sidebarPreference = sidebarCollapsed ? 0 : sidebarBase
    const rightbarPreference = layoutInfo.rightbar ?? Math.round(viewport * RIGHTBAR_DEFAULT_RATIO)
    const collapsedWidth = drawer || darwin || windowsTitlebar ? 0 : SIDEBAR_COLLAPSED
    const normal = computeColumns(
      viewport,
      !rightbarShown && narrow ? 0 : sidebarPreference,
      rightbarPreference,
      collapsedWidth,
      centeredSidebar,
    )
    const cols = computeColumns(
      viewport,
      drawer ? 0 : sidebarPreference,
      layoutInfo.rightbarTrack ? rightbarPreference : 0,
      collapsedWidth,
      centeredSidebar,
    )
    const sidebarWidth = drawer
      ? Math.min(layoutInfo.sidebar || SIDEBAR_DEFAULT, Math.max(0, viewport - 48))
      : cols.sidebar
    return {
      viewport,
      sidebarCollapsed,
      drawer,
      drawerOpen,
      centeredSidebar,
      windowsTitlebar,
      darwin,
      sidebarWidth,
      rightbarPreference,
      cols,
      normal,
      rightbarShown,
      rightbarFullscreen,
      rightbarInstant,
      sidebarInstant,
      dragging: this.dragging,
      animating: this.animating > 0,
      leadingMounted: drawer || (darwin && sidebarCollapsed),
      panelId: this.panelId(),
      productTitle: this.productTitle(),
    }
  }

  /**
   * Subscribes to fact changes; the listener also fires once at subscribe.
   * @param listener - called on every fact change and once immediately.
   * @returns disposer that removes the subscription.
   */
  subscribe(listener: () => void): () => void {
    const offLayout = this.layoutInfo.subscribe(listener)
    const offFolded = this.foldedLandscape.subscribe(listener)
    this.listeners.add(listener)
    listener()
    return () => {
      offLayout()
      offFolded()
      this.listeners.delete(listener)
    }
  }

  /**
   * Feeds a measured frame-box width from the mounting shell's resize observer.
   * @param width - measured frame width in CSS pixels.
   */
  setViewport(width: number): void {
    this.previousViewport = this.viewport
    this.viewport = width
    this.republish()
  }

  /** Fast-path settle from the view's `transitionend` on the frame grid. */
  settle(): void {
    if (this.animating > 0) {
      this.animating = 0
      clearTimeout(this.settleTimer)
      this.settleTimer = undefined
      this.republish()
    }
  }

  /** Stops the settle timer and forgets every subscriber. */
  dispose(): void {
    clearTimeout(this.settleTimer)
    this.settleTimer = undefined
    this.listeners.clear()
  }

  private republish(): void {
    const facts = this.snapshot()
    // The animation machine arms when the column toggle signature changed while
    // the viewport stayed put (React parity: same-viewport layout toggles animate).
    const toggle = `${facts.sidebarCollapsed}:${this.layoutInfo.getSnapshot().rightbarTrack}:${facts.centeredSidebar}`
    if (this.previousViewport === this.viewport && (this.animating > 0 || this.trackToggle !== toggle) && this.viewport > 0) {
      this.animating += 1
      clearTimeout(this.settleTimer)
      this.settleTimer = setTimeout(() => {
        this.animating = 0
        this.settleTimer = undefined
        this.republish()
      }, SETTLE_FALLBACK_MS)
      this.previousViewport = -1
    }
    this.trackToggle = toggle
    this.previousCollapsed = facts.sidebarCollapsed
    for (const listener of this.listeners) listener()
  }

  /**
   * Callbacks that apply bar widths and sidebar toggles to the layout panels.
   * @returns the callback set consumed by the frame view.
   */
  callbacks(): FrameFactsCallbacks {
    return {
      onToggleSidebar: () => { this.panels.toggleSidebar() },
      onSidebarStart: () => { this.sidebarBase = this.snapshot().cols.sidebar },
      onSidebarDrag: (dx: number) => {
        if (this.sidebarBase !== null) {
          this.dragging = true
          this.panels.setSidebarWidth(this.sidebarBase + dx)
        }
      },
      onRightbarStart: () => { this.rightbarBase = this.snapshot().normal.rightbar },
      onRightbarDrag: (dx: number) => {
        if (this.rightbarBase !== null) {
          this.dragging = true
          this.panels.setRightbarWidth(this.rightbarBase - dx)
        }
      },
      onDragEnd: () => {
        this.dragging = false
        this.sidebarBase = null
        this.rightbarBase = null
        this.republish()
      },
      onSettled: () => { this.settle() },
    }
  }
}

/** Snapshot read by the machine; shape mirrors the layout store's `layoutInfo`. */
export interface LayoutInfoSnapshot {
  readonly sidebar: number
  readonly narrowExpanded: boolean
  readonly rightbar: number | null
  readonly rightbarShown: boolean
  readonly rightbarTrack: boolean
  readonly rightbarFullscreen: boolean
  readonly rightbarInstant: boolean
}
