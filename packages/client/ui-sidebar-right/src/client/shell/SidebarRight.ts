/**
 * The Sidebar's seat in the frame, and the panel it draws.
 *
 * The frame owns the right column's geometry; this package owns one content tree
 * at the column width or spanning the viewport. Docked content stays mounted
 * while collapsed, translated off the frame's right edge. The panel has no
 * header of its own: its two controls ride the docking kit's chrome seat at the
 * end of the top-right pane's tab strip.
 */
import { Component, Mount } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { Tooltip, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ContextMenuTarget } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type {
  InjectFace, PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime, PropsStore,
} from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '../contract/slots.ts'
import {
  canSplit, dockPaneIds, DockLayout, findPaneContentTab,
} from '@deepseek-ai/dsh-client-ui-dockkit'
import type { DockIntents, HalvesFit, LayoutState, PaneId, TabId, TabRecord, TabRenderer, TabTriggerPartFactory } from '@deepseek-ai/dsh-client-ui-dockkit'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { GUIDE_KIND, isContentTab, pageAddress } from '../contract/seed.ts'
import { dockLabels } from '../labels.ts'
import type { SidebarRightFlash, SidebarRightOpenTabOptions } from '../service.ts'
import type { SidebarRightTabDefinition } from '../tab-registry.ts'
import type { createSidebarRightStore, SidebarRightState, SurfaceState } from '../stores.ts'
import { canCloseTab } from '../stores.ts'
import type { TabOccurrence } from '../tab-domain.ts'
import type { SidebarRightTabNavigation } from '../contract/slots.ts'
import type { TabContext } from '../tab-info.ts'
import { flashPane } from './flash.ts'
import css from './SidebarRight.module.css'

/** The store share the seat receives. */
type Store = PropsStore<ReturnType<typeof createSidebarRightStore>>

/** The child seats this component renders. */
type Children = PropsRenderSlots<'sidebar.right.pane.tab' | 'sidebar.right.pane.tab.title'>

/** What the panel reports to the frame: drawn or not, and whether it wants a track. */
export interface SidebarRightPresentation {
  readonly shown: boolean
  readonly track: boolean
  readonly fullscreen: boolean
}

/** What this package needs from its host beyond the framework shares. */
export interface SidebarRightInjected {
  readonly syncPresentation: (presentation: SidebarRightPresentation) => void
  readonly measureRoom: (canSplitPane: (paneId: PaneId) => boolean) => void
  readonly reportAutoFullscreen: (autoFullscreen: boolean) => void
  readonly openTab: (kind: string, options?: SidebarRightOpenTabOptions) => void
  readonly closeTab: (tabId: TabId) => void
  readonly splitPane: (paneId: PaneId) => void
  readonly toggleFullscreen: () => void
  readonly sources: {
    readonly contextMenuTarget: ObservableSnapshot<ContextMenuTarget | null>
    readonly shortcuts: ObservableSnapshot<readonly ShortcutCatalogEntry[]>
    readonly tabTypes: ObservableSnapshot<readonly SidebarRightTabDefinition[]>
    readonly flash: ObservableSnapshot<SidebarRightFlash | undefined>
  }
  /** The owning session's whole surface, undefined until committed. */
  readonly surface: (sessionId: SessionId) => ObservableSnapshot<SurfaceState | undefined>
  /** The occurrence's navigation source. */
  readonly navigation: (sessionId: SessionId, tabId: TabId) => ObservableSnapshot<SidebarRightTabNavigation | undefined>
  /** Read a committed record's lifetime; never creates an occurrence. */
  readonly occurrence: (tab: Pick<TabRecord, 'id'>) => TabOccurrence
}

/** The column seat's props: session scope, so the session arrives as a standard prop. */
export type RightbarSeatProps =
  & PropsRuntime<'rightbar.session'>
  & Children
  & Store
  & PropsLocale<'sidebarRight'>
  & PropsRenderFactories
  & InjectFace<SidebarRightInjected>

/** The guide tab one pane holds, if any: a pane holds at most one. */
function guideIn(layout: LayoutState, paneId: PaneId): TabId | undefined {
  return findPaneContentTab(layout, paneId, pageAddress(GUIDE_KIND), GUIDE_KIND)
}

/**
 * Build the kit's intent face for one session out of the store's actions.
 * @param sessionId - the session the seat draws; every action is bound to it.
 * @param actions - the seat's bound store actions.
 * @param openTab - the navigation face's `openTab`.
 * @param closeTab - owner close, defaulting to the store action.
 * @param splitPane - owner split, defaulting to the store action.
 * @returns the intents the kit reports gestures to.
 */
export function intentsFor(
  sessionId: SessionId, actions: Store['actions'], openTab: SidebarRightInjected['openTab'],
  closeTab?: SidebarRightInjected['closeTab'], splitPane?: SidebarRightInjected['splitPane'],
): DockIntents {
  return {
    focusTab: (tabId) => { actions.focusTab(sessionId, tabId) },
    focusPane: (paneId) => { actions.focusPane(sessionId, paneId) },
    splitPane: splitPane ?? ((paneId) => { actions.splitPane(sessionId, paneId) }),
    addTab: (paneId) => { openTab(GUIDE_KIND, { paneId, revealIfOpened: false }) },
    closeTab: closeTab ?? ((tabId) => { actions.closeTab(sessionId, tabId) }),
    duplicateTab: (tabId) => { actions.duplicateTab(sessionId, tabId) },
    floatTab: (tabId, rect) => { actions.floatTab(sessionId, tabId, rect) },
    unfloatPane: (paneId) => { actions.unfloatPane(sessionId, paneId) },
    placeTab: (tabId, toPaneId, index) => { actions.placeTab(sessionId, tabId, toPaneId, index) },
    dropTab: (tabId, paneId, zone) => { actions.dropTab(sessionId, tabId, paneId, zone) },
    moveFloat: (paneId, x, y) => { actions.moveFloat(sessionId, paneId, x, y) },
    resizeFloat: (paneId, rect) => { actions.resizeFloat(sessionId, paneId, rect) },
    resizeSplit: (splitId, sizes) => { actions.resizeSplit(sessionId, splitId, sizes) },
  }
}

/** Whether a type keeps its body mounted through hiding. */
function retainsBody(tab: TabRecord, definition: SidebarRightTabDefinition | undefined): boolean {
  return definition !== undefined && (definition.keepMounted === true || isContentTab(tab))
}

const shortcutsRead = atomRead('RightbarSeat.shortcuts', (value: readonly ShortcutCatalogEntry[]) => value)
const tabTypesRead = atomRead('RightbarSeat.tabTypes', (value: readonly SidebarRightTabDefinition[]) => value)
const targetRead = atomRead('RightbarSeat.contextTarget', (value: ContextMenuTarget | null) => value)
const flashRead = atomRead('RightbarSeat.flash', (value: SidebarRightFlash | undefined) => value)
const storeRead = atomRead('RightbarSeat.store', (value: SidebarRightState) => value)

/** One tab context cached by the seat so source identity stays stable across renders. */
interface CachedContext {
  readonly context: TabContext
  readonly fullscreen: boolean
  readonly active: boolean
  readonly title: boolean
  readonly shortcuts: readonly ShortcutCatalogEntry[]
  readonly signal: AbortSignal
  readonly actions: TabContext['actions']
}

interface SeatModel {
  readonly contexts: Map<string, CachedContext>
  readonly opening: boolean
}

const SeatMessage = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Opening'), value: Schema.Boolean }),
])

interface Config { readonly config: unknown }

/** Hold a retained body's View-owned reference while the body mounts. */
const RetainBody = Mount.make('RightbarRetainBody', { args: { config: Schema.Unknown } },
  (node: HTMLElement, initial: Config, changes: Stream.Stream<Config>) => Effect.scoped(Effect.gen(function*() {
    void node
    let current = initial.config as {
      readonly retained: boolean
      readonly tabId: TabId
      readonly signal: AbortSignal
      readonly retainTab: (tabId: TabId, signal: AbortSignal) => () => void
    }
    let release: (() => void) | undefined
    const apply = (): void => {
      if (current.retained && release === undefined) release = current.retainTab(current.tabId, current.signal)
      else if (!current.retained && release !== undefined) { release(); release = undefined }
    }
    apply()
    yield* Effect.addFinalizer(() => Effect.sync(() => { release?.() }))
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args.config as typeof current; apply() }))
    return Component.noop
  })))

/**
 * Report the panel's presentation on each change, and hand the track back on unmount.
 * A fullscreen entry leaves the previous column report in force until its own
 * slide finishes, so the frame never sizes the column to a panel that is still
 * moving; a zero-duration, finished or cancelled transition reports at once.
 */
const SyncPresentation = Mount.make('RightbarSyncPresentation', { args: { config: Schema.Unknown } },
  (node: HTMLElement, initial: Config, changes: Stream.Stream<Config>) => Effect.scoped(Effect.gen(function*() {
    let current = initial.config as {
      readonly shown: boolean
      readonly track: boolean
      readonly fullscreen: boolean
      readonly sync: SidebarRightInjected['syncPresentation']
    }
    let disposed = false
    let generation = 0
    const report = (): void => { current.sync({ shown: current.shown, track: current.track, fullscreen: current.fullscreen }) }
    const reportWhenCovered = (mine: number): void => {
      if (disposed || mine !== generation) return
      const entering = current.shown && current.fullscreen
        ? node.getAnimations({ subtree: true }).filter(animation => 'transitionProperty' in animation
          && animation.transitionProperty === 'transform'
          && animation.playState !== 'finished' && animation.playState !== 'idle')
        : []
      if (entering.length === 0) { report(); return }
      void Promise.allSettled(entering.map(animation => animation.finished)).then(() => { reportWhenCovered(mine) })
    }
    const request = (): void => { generation += 1; reportWhenCovered(generation) }
    request()
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      disposed = true
      current.sync({ shown: false, track: false, fullscreen: false })
    }))
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args.config as typeof current; request() }))
    return Component.noop
  })))

/** Report the auto-fullscreen rule on each change. */
const ReportAutoFullscreen = Mount.make('RightbarReportAutoFullscreen', { args: { config: Schema.Unknown } },
  (node: HTMLElement, initial: Config, changes: Stream.Stream<Config>) => Effect.scoped(Effect.gen(function*() {
    void node
    let current = initial.config as { readonly value: boolean; readonly report: (value: boolean) => void }
    const report = (): void => { current.report(current.value) }
    report()
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args.config as typeof current; report() }))
    return Component.noop
  })))

/** Materialize and open the surface once, while the seat is the on-screen session. */
const OpenSurface = Mount.make('RightbarOpenSurface', { args: { config: Schema.Unknown } },
  (node: HTMLElement, initial: Config) => Effect.sync(() => {
    void node
    const args = initial.config as { readonly active: boolean; readonly open: () => void }
    if (args.active) args.open()
    return Component.noop
  }))

/** Collapse a shown panel that cannot keep a track in a narrow frame, however the frame narrows. */
const GuardExpanded = Mount.make('RightbarGuardExpanded', { args: { config: Schema.Unknown } },
  (node: HTMLElement, initial: Config, changes: Stream.Stream<Config>) => Effect.scoped(Effect.gen(function*() {
    void node
    let current = initial.config as {
      readonly shown: boolean
      readonly fullscreen: boolean
      readonly canShow: boolean
      readonly collapse: () => void
    }
    const apply = (): void => { if (current.shown && !current.fullscreen && !current.canShow) current.collapse() }
    apply()
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args.config as typeof current; apply() }))
    return Component.noop
  })))

/**
 * Play one glow request, at most once, while the session is on screen. Hiding
 * the Session ends a glow in progress, so a later mount never replays it.
 */
const FlashPanel = Mount.make('RightbarFlashPanel', { args: { config: Schema.Unknown } },
  (node: HTMLElement, initial: Config, changes: Stream.Stream<Config>) => Effect.scoped(Effect.gen(function*() {
    let current = initial.config as { readonly flash: SidebarRightFlash | undefined; readonly active: boolean }
    let played = current.flash?.serial
    let clear: (() => void) | undefined
    const play = (): void => {
      clear?.()
      clear = undefined
      if (current.flash === undefined || current.flash.serial === played) return
      played = current.flash.serial
      if (current.active) clear = flashPane(node, current.flash)
    }
    play()
    yield* Effect.addFinalizer(() => Effect.sync(() => { clear?.() }))
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args.config as typeof current; play() }))
    return Component.noop
  })))

/** Mark the open transition while it plays. */
const OpeningWatcher = Mount.makeStream('RightbarOpeningWatcher', { args: { config: Schema.Unknown } },
  (node: HTMLElement, initial: Config, changes: Stream.Stream<Config>) =>
    Stream.callback<typeof SeatMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
      let current = initial.config as { readonly expanded: boolean; readonly active: boolean }
      let previous = current.expanded
      let marking = false
      let timer: number | undefined
      const view = node.ownerDocument.defaultView ?? window
      const set = (value: boolean): void => { Queue.offerUnsafe(queue, { _tag: 'Opening' as const, value }) }
      const stop = (): void => { view.clearTimeout(timer); timer = undefined }
      // The slide's own end clears the mark; the timer covers a panel whose
      // animation never reports one, such as a reduced-motion entry.
      const end = (): void => { if (!marking) return; marking = false; stop(); set(false) }
      const apply = (): void => {
        // The mark follows the column's own expansion, so returning from a global
        // panel redraws a panel already in place without replaying its slide.
        if (previous !== current.expanded) {
          previous = current.expanded
          marking = current.expanded && current.active
          stop()
          set(marking)
          if (marking) timer = view.setTimeout(end, 250)
          return
        }
        // Leaving the screen cancels the slide.
        if (marking && !current.active) { marking = false; stop(); set(false) }
      }
      apply()
      node.addEventListener('transitionend', end)
      yield* Effect.addFinalizer(() => Effect.sync(() => { stop(); node.removeEventListener('transitionend', end) }))
      yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args.config as typeof current; apply() }))
    }))))

/** Expand-to-viewport glyph. */
const fullscreenGlyph = (h: Html.H<never>, exit: boolean) => exit
  ? h.svg.attrs({ width: '16', height: '16', viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' }).children(
    h.path.attrs({ d: 'M9 2.5V6C9 6.26522 9.10536 6.51957 9.29289 6.70711C9.48043 6.89464 9.73478 7 10 7H13.5', stroke: 'currentColor' }),
    h.path.attrs({ d: 'M7 13.5V10C7 9.73478 6.89464 9.48043 6.70711 9.29289C6.51957 9.10536 6.26522 9 6 9H2.5', stroke: 'currentColor' }),
  )
  : h.svg.attrs({ width: '16', height: '16', viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' }).children(
    h.path.attrs({ d: 'M2.33203 10.4054V13.1681C2.33229 13.444 2.55605 13.6681 2.83203 13.6681H5.49512V14.6681H2.83203C2.00376 14.6681 1.33229 13.9963 1.33203 13.1681V10.4054H2.33203ZM14.6689 13.1681C14.6687 13.996 13.9968 14.6676 13.1689 14.6681H10.4951V13.6681H13.1689C13.4445 13.6676 13.6687 13.4437 13.6689 13.1681V10.4054H14.6689V13.1681ZM13.1689 1.33118C13.9969 1.33163 14.6688 2.00315 14.6689 2.83118V5.4054H13.6689V2.83118C13.6688 2.55544 13.4446 2.33162 13.1689 2.33118H10.4951V1.33118H13.1689ZM5.49512 2.33118H2.83203C2.55598 2.33118 2.33218 2.55516 2.33203 2.83118V5.4054H1.33203V2.83118C1.33218 2.00288 2.00369 1.33118 2.83203 1.33118H5.49512V2.33118Z', fill: 'currentColor' }),
  )

const panelLeftGlyph = (h: Html.H<never>, className: string) =>
  h.svg.class(className).attrs({ width: '16', height: '16', viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true', stroke: 'currentColor', 'stroke-width': '1' }).children(
    h.path.attrs({ 'vector-effect': 'non-scaling-stroke', d: 'M13.5 1.5H2.5C1.94772 1.5 1.5 1.94772 1.5 2.5V13.5C1.5 14.0523 1.94772 14.5 2.5 14.5H13.5C14.0523 14.5 14.5 14.0523 14.5 13.5V2.5C14.5 1.94772 14.0523 1.5 13.5 1.5Z', stroke: 'currentColor' }),
    h.path.attrs({ 'vector-effect': 'non-scaling-stroke', d: 'M5.5 1.5V14.5', stroke: 'currentColor' }),
  )

/** The panel's two controls, placed by the kit at the top-right pane's strip end. */
function PanelChrome<Msg>(h: Html.H<Msg>, options: {
  readonly fullscreen: boolean
  readonly toggleFullscreen: () => void
  readonly collapse: () => void
  readonly t: RightbarSeatProps['t']
  readonly shortcuts: readonly ShortcutCatalogEntry[]
}) {
  const { fullscreen, toggleFullscreen, collapse, t, shortcuts } = options
  const modeLabel = fullscreen ? t('chrome.exitFullscreen') : t('chrome.toFullscreen')
  const mode = shortcuts.find(entry => entry.id === 'pane.fullscreen.toggle')
  const toggle = shortcuts.find(entry => entry.id === 'sidebar.right.toggle')
  return [
    Tooltip(h, {
      key: 'mode',
      props: { label: modeLabel, side: 'bottom', delayMs: 500, ...(mode?.keys === undefined ? {} : { shortcutKeys: mode.keys }) },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(h.button.attr('type', 'button').class(css.iconButton).attr('aria-label', modeLabel)
          .attr('aria-keyshortcuts', mode?.aria).attr('data-sidebar-right-mode', fullscreen ? 'push' : 'fullscreen')
          .on('click', () => { toggleFullscreen(); return undefined })
          .children(fullscreenGlyph(h as Html.H<never>, fullscreen) as never)),
        tip.open ? tip.popup(h.span) : null,
      ),
    }),
    Tooltip(h, {
      key: 'collapse',
      props: { label: t('chrome.collapse'), side: 'bottom', delayMs: 500, ...(toggle?.keys === undefined ? {} : { shortcutKeys: toggle.keys }) },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(h.button.attr('type', 'button').class(css.iconButton).attr('aria-label', t('chrome.collapseAria'))
          .attr('aria-keyshortcuts', toggle?.aria).attr('data-sidebar-right-toggle', '')
          .on('click', () => { collapse(); return undefined })
          .children(panelLeftGlyph(h as Html.H<never>, css.collapseGlyph as string) as never)),
        tip.open ? tip.popup(h.span) : null,
      ),
    }),
  ]
}

/**
 * One chip's title seat. A strip draws a title outlet per tab, and the renderer
 * needs a component path of its own per outlet, so each chip keys this host by
 * its tab rather than sharing the strip's path.
 */
const TabTitleSeat = Html.component({
  name: 'RightbarTabTitleSeat',
  props: componentProps<{ readonly content: View.Content<never> }>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.props.content as never,
})

/** The right column's occupant: stable tab containers, docked or floating. */
export const RightbarSeat = Html.component({
  name: 'RightbarSeat',
  props: componentProps<RightbarSeatProps>(),
  model: componentProps<SeatModel>(),
  message: SeatMessage,
  reads: {
    shortcuts: { owner: shortcutsRead, select: (_model, props) => props.sources.shortcuts },
    tabTypes: { owner: tabTypesRead, select: (_model, props) => props.sources.tabTypes },
    contextTarget: { owner: targetRead, select: (_model, props) => props.sources.contextMenuTarget },
    flash: { owner: flashRead, select: (_model, props) => props.sources.flash },
    store: { owner: storeRead, select: (_model, props) => props.store },
  },
}).make({
  init: (): SeatModel => ({ contexts: new Map(), opening: false }),
  update: ($, message) => $.model.opening === message.value ? $.model : { ...$.model, opening: message.value },
  view: (h, model) => {
    const props = h.props
    const { sessionId, width, viewportWidth, canShow, active, t } = props
    const surface = h.reads.store.bySession[sessionId]
    const autoFullscreen = viewportWidth < 768
    const fullscreen = autoFullscreen || surface?.layout.mode === 'fullscreen'
    const shown = active && surface !== undefined && surface.layout.expanded
    const track = shown && !autoFullscreen
    if (surface === undefined) {
      return h.span.style({ display: 'none' }).onMount(OpenSurface({ config: { active, open: () => { props.actions.open(sessionId) } } }))
    }
    const layout = surface.layout
    const shortcutRows = h.reads.shortcuts
    const shortcuts = shortcutRows
    const tabTypes = h.reads.tabTypes
    const contextTarget = h.reads.contextTarget
    const tabMenuOpen = contextTarget?.kind === 'tab' && contextTarget.value.sessionId === sessionId
    // The tab menu is the shared context menu: each chip binds the target it
    // stands for, and its extension rows come from the overlay's own slot.
    const bindTabMenu = props.contextMenuPart
    const tabTrigger: TabTriggerPartFactory | undefined = bindTabMenu === undefined
      ? undefined
      : (tab, paneId) => bindTabMenu({ kind: 'tab', value: { sessionId, paneId, tab } })
    const intents = intentsFor(sessionId, props.actions, props.openTab, props.closeTab, props.splitPane)
    const labelRows = dockLabels(t, shortcuts.find(entry => entry.id === 'pane.split'), shortcuts.find(entry => entry.id === 'page.close'))

    const contextFor = (tab: TabRecord, title: boolean): TabContext => {
      const occurrence = props.occurrence(tab)
      const key = String(tab.id)
      const cached = model.contexts.get(key)
      if (cached !== undefined && cached.fullscreen === fullscreen && cached.active === active && cached.title === title
        && cached.shortcuts === shortcuts && cached.signal === occurrence.signal && cached.actions === occurrence.tabActions) {
        return cached.context
      }
      const context: TabContext = {
        tabId: tab.id, title, fullscreen, active,
        signal: occurrence.signal, actions: occurrence.tabActions, shortcuts,
        surface: props.surface(sessionId), navigation: props.navigation(sessionId, tab.id),
      }
      model.contexts.set(key, {
        context, fullscreen, active, title, shortcuts, signal: occurrence.signal, actions: occurrence.tabActions,
      })
      return context
    }

    const bodyRenderer: TabRenderer = (inner, tab) => {
      const definition = tabTypes.find(type => type.kind === tab.kind)
      const context = contextFor(tab, false)
      const retained = retainsBody(tab, definition)
      const occurrence = props.occurrence(tab)
      const content = props.renderSlot(inner, 'sidebar.right.pane.tab', {}, {
        entryKey: definition?.id ?? tab.kind,
        hookContext: context,
        fallback: inner.p.class(css.unavailable).attr('data-sidebar-right-unavailable', '').children(t('tab.unavailable')) as never,
      })
      return inner.div.class(css.tabBody).attr('data-sidebar-right-tab', tab.id).attr('data-sidebar-right-occurrence', occurrence.id)
        .onMount(RetainBody({ config: { retained, tabId: tab.id, signal: occurrence.signal, retainTab: props.retainTab } }))
        .children(content)
    }
    const titleRenderer: TabRenderer = (inner, tab) => {
      const definition = tabTypes.find(type => type.kind === tab.kind)
      const context = contextFor(tab, true)
      const occurrence = props.occurrence(tab)
      const content = props.renderSlot(inner, 'sidebar.right.pane.tab.title', {}, {
        entryKey: definition?.id ?? tab.kind,
        hookContext: context,
        fallback: tab.title as never,
      })
      return inner.span.class(css.tabTitle).attr('data-sidebar-right-tab', tab.id).attr('data-sidebar-right-occurrence', occurrence.id)
        .children(TabTitleSeat(inner, { key: `title:${tab.id}`, props: { content: content as View.Content<never> } }) as never)
    }

    const panel = h.div
      .class(css.panel)
      .style({ '--dsh-sidebar-right-panel-width': fullscreen ? 'calc(100vw + 1px)' : `${width}px` })
      .attr('data-sidebar-right-session', sessionId)
      .attr('data-sidebar-right-panel', fullscreen ? 'fullscreen' : 'push')
      .attr('data-sidebar-right-open', shown ? '' : undefined)
      .attr('data-sidebar-right-opening', model.opening ? '' : undefined)
      .attr('aria-hidden', !shown && layout.floats.length === 0 ? 'true' : undefined)
      .onMount(SyncPresentation({ config: { shown, track, fullscreen, sync: props.syncPresentation } }))
      .children(
        h.div.class(css.panelBody)
          .onMount(ReportAutoFullscreen({ config: { value: autoFullscreen, report: props.reportAutoFullscreen } }))
          .children(
            h.span.style({ display: 'contents' })
              .onMount(GuardExpanded({ config: { shown, fullscreen, canShow, collapse: () => { props.actions.setExpanded(sessionId,
                false) } } }))
              .children(
                h.span.style({ display: 'contents' })
                  .onMount(FlashPanel({ config: { flash: h.reads.flash, active } }))
                  .children(
                    h.span.style({ display: 'contents' })
                      .onMount(OpeningWatcher({ config: { expanded: layout.expanded, active } }))
                      .children(
                        DockLayout(h, {
                          state: layout,
                          canSplit: canSplit(layout) && dockPaneIds(layout).length < 2,
                          dropZones: 'horizontal',
                          minPaneFraction: 0.2,
                          canAddTab: paneId => guideIn(layout, paneId) === undefined,
                          canCloseTab: tabId => canCloseTab(surface, tabId),
                          intents,
                          labels: labelRows,
                          renderTab: bodyRenderer,
                          renderTabTitle: titleRenderer,
                          tabTrigger,
                          tabMenuOpen,
                          active,
                          keepMounted: tab => retainsBody(tab, tabTypes.find(type => type.kind === tab.kind)),
                          chrome: PanelChrome(h, {
                            fullscreen, t, shortcuts,
                            toggleFullscreen: props.toggleFullscreen,
                            collapse: () => { props.actions.toggleExpanded(sessionId) },
                          }) as never,
                          onRoom: (fits: ReadonlyMap<PaneId,
                            HalvesFit>) => { props.measureRoom(paneId => fits.get(paneId)?.row !== false) },
                        }),
                      ),
                  ),
              ),
          ),
      )
    return panel
  },
})
