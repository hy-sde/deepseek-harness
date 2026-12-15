/**
 * The docked surface: the split tree or the horizontal layout, plus the tab and
 * divider gestures over it. This is the whole kit as far as an embedder's layout
 * column is concerned — chrome around it belongs to the embedder.
 *
 * A gesture only previews until it ends, then leaves through one intent, so the
 * embedder's operation sequence stays the single source of truth. Releasing a
 * tab clear of this surface floats it; releasing inside it without an effective
 * drop target changes nothing.
 */
import { Command, Component, Mount } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { DockIntents, DockLabels, TabMenuExtras, TabRenderer, TabTriggerPartFactory } from '../contract/adapter.ts'
import type { LayoutState, PaneId, SplitId, TabId, TabRecord } from '../contract/types.ts'
import { clampSizes, FLOAT_DEFAULT_SIZE, MIN_PANE_FRACTION } from '../engine/constraints.ts'
import { getSplit, topRightPaneId, findTabPane } from '../engine/tree.ts'
import type { DropTarget, HalvesFit } from '../engine/geometry.ts'
import {
  containsPoint, dividerSizes, floatRectAt, insertionIndex, passedThreshold, zoneInRect,
} from '../engine/geometry.ts'
import { fitOf, measurePaneFits, paneElements, sameFits } from './measure.ts'
import type { SizePreview } from './PaneTree.ts'
import { PaneTree } from './PaneTree.ts'
import { TabLayout } from './TabLayout.ts'
import { TabMenu } from './TabMenu.ts'
import type { PaneCallbacks, SplitBlock } from './render.ts'
import css from './dockkit.module.css'

/** What the docked surface needs: the layout, its limits, and the outward contracts. */
export interface DockSurfaceProps {
  readonly state: LayoutState
  /** Whether another pane may still be created: the pane budget. */
  readonly canSplit: boolean
  /** Hide a blocked split control instead of rendering it disabled; defaults to false. */
  readonly hideSplitWhenBlocked?: boolean
  /** Body drop geometry: all edge bands, or left/right halves with whole-pane moves once splitting is unavailable. */
  readonly dropZones?: 'edges' | 'horizontal'
  /** Smallest share a divider may leave a pane; defaults to the kit's fraction. */
  readonly minPaneFraction?: number
  readonly canAddTab?: (paneId: PaneId) => boolean
  readonly canCloseTab?: (tabId: TabId) => boolean
  readonly intents: DockIntents
  readonly labels: DockLabels
  readonly renderTab: TabRenderer
  /** What a tab's chip shows as its title; omit to show the record's `title` text. */
  readonly renderTabTitle?: TabRenderer | undefined
  /** Whether the embedder popup is preparing or visible; suppresses tab tooltips. */
  readonly tabMenuOpen?: boolean | undefined
  /** Embedder part binding a chip's explicit menu target; replaces the kit menu. */
  readonly tabTrigger?: TabTriggerPartFactory | undefined
  /** Extra rows for the kit popup; ignored when `tabTrigger` is supplied. */
  readonly renderTabMenuItems?: TabMenuExtras | undefined
  /** Surface-wide controls, drawn at the far end of the top-right pane's tab strip. */
  readonly chrome?: View.Content<never> | undefined
  /** Called with the room rule's latest readings whenever they change. */
  readonly onRoom?: ((fits: ReadonlyMap<PaneId, HalvesFit>) => void) | undefined
}

/** Horizontal layout with stable tab containers across docking and floating. */
export interface DockLayoutProps extends DockSurfaceProps {
  readonly keepMounted?: ((tab: TabRecord) => boolean) | undefined
  readonly active?: boolean | undefined
}

/** A divider drag: the split it moves and the fractions it started from. */
interface DividerDrag {
  readonly splitId: SplitId
  readonly index: number
  readonly axis: 'row' | 'column'
  readonly origin: number
  readonly extent: number
  readonly sizes: readonly number[]
}

interface Preview {
  readonly draggingTabId: TabId | undefined
  readonly dropTarget: DropTarget | undefined
  readonly sizes: SizePreview | undefined
}

interface SurfaceModel {
  readonly preview: Preview
  readonly fits: ReadonlyMap<PaneId, HalvesFit>
  readonly menu: { readonly tabId: TabId; readonly point: { readonly x: number; readonly y: number } } | undefined
}

const NO_PREVIEW: Preview = { draggingTabId: undefined, dropTarget: undefined, sizes: undefined }
const NO_FITS: ReadonlyMap<PaneId, HalvesFit> = new Map()

const SurfaceMessage = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Preview'), preview: Schema.Unknown }),
  Schema.Struct({ _tag: Schema.Literal('Fits'), fits: Schema.Unknown }),
  Schema.Struct({ _tag: Schema.Literal('MenuOpened'), tabId: Schema.Unknown, point: Schema.Unknown }),
  Schema.Struct({ _tag: Schema.Literal('MenuDismissed') }),
  Schema.Struct({ _tag: Schema.Literal('MenuCloseTab'), tabId: Schema.Unknown }),
])

/** Runs a void owner callback as a silent side-effect Command. */
const forwardVoid = (name: string, run: () => void) =>
  Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})

interface ControllerArgs {
  readonly state: LayoutState
  readonly fits: ReadonlyMap<PaneId, HalvesFit>
  readonly canSplit: boolean
  readonly hideSplitWhenBlocked: boolean
  readonly dropZones: 'edges' | 'horizontal'
  readonly minPaneFraction: number
  readonly intents: DockIntents
  readonly canCloseTab: (tabId: TabId) => boolean
  readonly canAddTab: (paneId: PaneId) => boolean
  readonly menuEnabled: boolean
  readonly tabMenuOpen: boolean
}

/** Resolve where a pointer sits inside the docked surface. */
function hitTest(
  root: HTMLElement, x: number, y: number, tabId: TabId, canSplit: boolean,
  fits: ReadonlyMap<PaneId, HalvesFit>, dropZones: 'edges' | 'horizontal',
): DropTarget | undefined {
  for (const [paneId, pane] of paneElements(root)) {
    const rect = pane.getBoundingClientRect()
    if (!containsPoint(rect, x, y)) continue
    const strip = pane.querySelector<HTMLElement>('[data-dockkit-strip]')
    if (strip !== null && containsPoint(strip.getBoundingClientRect(), x, y)) {
      const tabs = [...strip.querySelectorAll<HTMLElement>('[data-dockkit-tab]')]
      const index = insertionIndex(tabs.map(tab => tab.getBoundingClientRect()), x)
      const sourceIndex = tabs.findIndex(tab => tab.dataset.dockkitTab === tabId)
      if (sourceIndex >= 0 && (index === sourceIndex || index === sourceIndex + 1)) return undefined
      return { kind: 'strip', paneId, index }
    }
    const zone = (() => {
      if (dropZones !== 'horizontal') return zoneInRect(rect, x, y)
      if (canSplit && fitOf(fits, paneId).row) return x < rect.x + rect.width / 2 ? 'left' : 'right'
      return 'center'
    })()
    if (zone !== 'center') {
      const fit = fitOf(fits, paneId)
      const room = zone === 'left' || zone === 'right' ? fit.row : fit.column
      if (!canSplit || !room) return undefined
    }
    return { kind: 'zone', paneId, zone }
  }
  return undefined
}

/** Fractions a divider drag has reached, clamped to the pane minimum. */
function draggedSizes(drag: DividerDrag, x: number, y: number, minimum: number): readonly number[] {
  const moved = (drag.axis === 'row' ? x : y) - drag.origin
  const delta = drag.extent > 0 ? moved / drag.extent : 0
  return clampSizes(dividerSizes(drag.sizes, drag.index, delta), minimum)
}

/** Fractions closer than this are the same split: renormalizing recorded sizes moves them by no more. */
const SIZE_TOLERANCE = 1e-9

/** Whether two fraction lists describe the same split. */
function sameSizes(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((size, index) => {
    const other = b[index]
    return other !== undefined && Math.abs(size - other) < SIZE_TOLERANCE
  })
}

/** Whether a key moves focus between chips, and where to. */
function chipToFocus(key: string, tabs: readonly TabId[], tabId: TabId): TabId | undefined {
  const count = tabs.length
  const index = tabs.indexOf(tabId)
  switch (key) {
    case 'ArrowLeft': return tabs[(index - 1 + count) % count]
    case 'ArrowRight': return tabs[(index + 1) % count]
    case 'Home': return tabs[0]
    case 'End': return tabs.at(-1)
    default: return undefined
  }
}

/** Which sides of the chip box hold chips scrolled out of view. */
function hiddenSides(box: HTMLElement): 'start' | 'end' | 'start end' | undefined {
  const start = box.scrollLeft > 1
  const end = box.scrollLeft + box.clientWidth < box.scrollWidth - 1
  if (start && end) return 'start end'
  if (start) return 'start'
  if (end) return 'end'
  return undefined
}

/** Width of the chip box's fade at a hidden side; mirrors the stylesheet's 24px. */
const STRIP_FADE = 24

/** Direct-DOM strip chrome: edge fades and keeping the active chip in view. */
function syncStrips(root: HTMLElement): void {
  for (const box of root.querySelectorAll<HTMLElement>('[data-dockkit-strip-tabs]')) {
    const sides = hiddenSides(box)
    if (sides === undefined) delete box.dataset.dockkitStripScroll
    else box.dataset.dockkitStripScroll = sides
    const strip = box.closest<HTMLElement>('[data-dockkit-strip]')
    const active = strip?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
    if (active === null || active === undefined) continue
    const bounds = box.getBoundingClientRect()
    const rect = active.getBoundingClientRect()
    if (rect.left < bounds.left) box.scrollLeft += rect.left - bounds.left - STRIP_FADE
    else if (rect.right > bounds.right) box.scrollLeft += rect.right - bounds.right + STRIP_FADE
  }
}

/** One delegated controller: gestures, measurement, and strip chrome for the whole surface. */
const SurfaceController = Mount.makeStream('DockSurfaceController', {
  args: { state: Schema.Unknown, fits: Schema.Unknown, canSplit: Schema.Boolean, hideSplitWhenBlocked: Schema.Boolean,
    dropZones: Schema.Unknown, minPaneFraction: Schema.Number, intents: Schema.Unknown,
    canCloseTab: Schema.Unknown, canAddTab: Schema.Unknown, menuEnabled: Schema.Boolean, tabMenuOpen: Schema.Boolean },
}, (root: HTMLElement, initial: unknown, changes: Stream.Stream<unknown>) =>
  Stream.callback<typeof SurfaceMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
    let current = initial as ControllerArgs
    const view = root.ownerDocument.defaultView ?? window
    const emit = (message: typeof SurfaceMessage.Type): void => { Queue.offerUnsafe(queue, message) }
    const focusChip = (tabId: TabId): void => {
      view.requestAnimationFrame?.(() => {
        root.querySelector<HTMLElement>(`[data-dockkit-tab="${String(tabId)}"]`)?.focus({ preventScroll: true })
      })
    }
    const activate = (tabId: TabId): void => {
      const pane = findTabPane(current.state, tabId)
      if (current.state.activePaneId === pane.id && pane.activeTabId === tabId) return
      current.intents.focusTab(tabId)
      focusChip(tabId)
    }
    const measure = (): void => {
      const fits = measurePaneFits(root, current.hideSplitWhenBlocked)
      emit({ _tag: 'Fits', fits })
      syncStrips(root)
    }
    const tabDrag = (chip: HTMLElement, event: PointerEvent): void => {
      const tabId = chip.dataset.dockkitTab as TabId | undefined
      if (tabId === undefined) return
      const startX = event.clientX
      const startY = event.clientY
      const controller = new AbortController()
      let dragging = false
      const move = (moved: PointerEvent): void => {
        if (moved.pointerId !== event.pointerId) return
        if (!dragging) {
          if (!passedThreshold(startX, startY, moved.clientX, moved.clientY)) return
          dragging = true
        }
        emit({ _tag: 'Preview', preview: {
          draggingTabId: tabId,
          dropTarget: hitTest(root, moved.clientX, moved.clientY, tabId, current.canSplit, current.fits, current.dropZones),
          sizes: undefined,
        } })
      }
      const up = (released: PointerEvent): void => {
        if (released.pointerId !== event.pointerId) return
        controller.abort()
        if (!dragging) { emit({ _tag: 'Preview', preview: NO_PREVIEW }); return }
        const target = hitTest(root, released.clientX, released.clientY, tabId, current.canSplit, current.fits, current.dropZones)
        emit({ _tag: 'Preview', preview: NO_PREVIEW })
        if (target === undefined) {
          if (containsPoint(root.getBoundingClientRect(), released.clientX, released.clientY)) return
          current.intents.floatTab(tabId, floatRectAt(released.clientX, released.clientY, FLOAT_DEFAULT_SIZE))
          return
        }
        if (target.kind === 'strip') current.intents.placeTab(tabId, target.paneId, target.index)
        else current.intents.dropTab(tabId, target.paneId, target.zone)
      }
      const cancel = (): void => {
        controller.abort()
        emit({ _tag: 'Preview', preview: NO_PREVIEW })
      }
      view.addEventListener('pointermove', move, { signal: controller.signal })
      view.addEventListener('pointerup', up, { signal: controller.signal })
      view.addEventListener('pointercancel', cancel, { signal: controller.signal })
    }
    const dividerDrag = (divider: HTMLElement, event: PointerEvent): void => {
      const [splitIdRaw, indexRaw] = (divider.dataset.dockkitDivider ?? '').split(':')
      if (splitIdRaw === undefined || indexRaw === undefined) return
      const splitId = splitIdRaw as SplitId
      const index = Number(indexRaw)
      const split = getSplit(current.state, splitId)
      const container = divider.parentElement
      if (container === null) return
      const box = container.getBoundingClientRect()
      const drag: DividerDrag = {
        splitId, index, axis: split.axis,
        origin: split.axis === 'row' ? event.clientX : event.clientY,
        extent: split.axis === 'row' ? box.width : box.height,
        sizes: split.sizes,
      }
      const controller = new AbortController()
      const move = (moved: PointerEvent): void => {
        if (moved.pointerId !== event.pointerId) return
        emit({ _tag: 'Preview', preview: {
          ...NO_PREVIEW,
          sizes: { splitId, sizes: draggedSizes(drag, moved.clientX, moved.clientY, current.minPaneFraction) },
        } })
      }
      const up = (released: PointerEvent): void => {
        if (released.pointerId !== event.pointerId) return
        controller.abort()
        const sizes = draggedSizes(drag, released.clientX, released.clientY, current.minPaneFraction)
        emit({ _tag: 'Preview', preview: NO_PREVIEW })
        if (sameSizes(sizes, drag.sizes)) return
        current.intents.resizeSplit(splitId, sizes)
      }
      view.addEventListener('pointermove', move, { signal: controller.signal })
      view.addEventListener('pointerup', up, { signal: controller.signal })
      view.addEventListener('pointercancel', () => {
        controller.abort()
        emit({ _tag: 'Preview', preview: NO_PREVIEW })
      }, { signal: controller.signal })
    }
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (target.closest('[data-dockkit-tab-close]') !== null) return
      const divider = target.closest<HTMLElement>('[data-dockkit-divider]')
      if (divider !== null) { dividerDrag(divider, event); return }
      const chip = target.closest<HTMLElement>('[data-dockkit-tab]')
      if (chip !== null && event.button === 0) tabDrag(chip, event)
    }
    const onClick = (event: MouseEvent): void => {
      const target = event.target
      if (!(target instanceof Element)) return
      const close = target.closest<HTMLElement>('[data-dockkit-tab-close]')
      if (close !== null) {
        const tabId = close.dataset.dockkitTabClose as TabId | undefined
        if (tabId !== undefined) current.intents.closeTab(tabId)
        return
      }
      const add = target.closest<HTMLElement>('[data-dockkit-add-tab]')
      if (add !== null) {
        const paneId = add.dataset.dockkitAddTab as PaneId | undefined
        if (paneId !== undefined) current.intents.addTab(paneId)
        return
      }
      const split = target.closest<HTMLElement>('[data-dockkit-split-button]')
      if (split !== null) {
        const paneId = split.dataset.dockkitSplitButton as PaneId | undefined
        if (paneId !== undefined) current.intents.splitPane(paneId)
        return
      }
      const chip = target.closest<HTMLElement>('[data-dockkit-tab]')
      if (chip !== null) {
        const tabId = chip.dataset.dockkitTab as TabId | undefined
        if (tabId !== undefined) activate(tabId)
        return
      }
      const pane = target.closest<HTMLElement>('[data-dockkit-pane]')
      if (pane !== null) {
        const paneId = pane.dataset.dockkitPane as PaneId | undefined
        if (paneId !== undefined && current.state.activePaneId !== paneId) current.intents.focusPane(paneId)
      }
    }
    const onAuxClick = (event: MouseEvent): void => {
      if (event.button !== 1) return
      const target = event.target
      if (!(target instanceof Element)) return
      const chip = target.closest<HTMLElement>('[data-dockkit-tab]')
      if (chip === null) return
      const tabId = chip.dataset.dockkitTab as TabId | undefined
      if (tabId === undefined || !current.canCloseTab(tabId) || event.buttons !== 0) return
      event.preventDefault()
      event.stopPropagation()
      current.intents.closeTab(tabId)
    }
    const onContextMenu = (event: MouseEvent): void => {
      if (!current.menuEnabled) return
      const target = event.target
      if (!(target instanceof Element)) return
      const chip = target.closest<HTMLElement>('[data-dockkit-tab]')
      if (chip === null) return
      const tabId = chip.dataset.dockkitTab as TabId | undefined
      if (tabId === undefined) return
      event.preventDefault()
      event.stopPropagation()
      const rect = chip.getBoundingClientRect()
      emit({ _tag: 'MenuOpened', tabId, point: { x: rect.left, y: rect.bottom } })
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target
      if (!(target instanceof HTMLElement) || !target.matches('[data-dockkit-tab]')) return
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return
      const tabId = target.dataset.dockkitTab as TabId | undefined
      if (tabId === undefined) return
      const strip = target.closest('[data-dockkit-strip-tabs]')
      if (strip === null) return
      const tabs = [...strip.querySelectorAll<HTMLElement>('[data-dockkit-tab]')]
        .map(chip => chip.dataset.dockkitTab as TabId)
      const next = chipToFocus(event.key, tabs, tabId)
      if (next !== undefined) {
        event.preventDefault()
        focusChip(next)
        return
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        activate(tabId)
      }
    }
    root.addEventListener('pointerdown', onPointerDown)
    root.addEventListener('click', onClick)
    root.addEventListener('auxclick', onAuxClick)
    root.addEventListener('contextmenu', onContextMenu)
    root.addEventListener('keydown', onKeyDown)
    const onScroll = (): void => { syncStrips(root) }
    root.addEventListener('scroll', onScroll, { capture: true, passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => { measure() })
    observer?.observe(root)
    measure()
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      root.removeEventListener('pointerdown', onPointerDown)
      root.removeEventListener('click', onClick)
      root.removeEventListener('auxclick', onAuxClick)
      root.removeEventListener('contextmenu', onContextMenu)
      root.removeEventListener('keydown', onKeyDown)
      root.removeEventListener('scroll', onScroll, { capture: true })
      observer?.disconnect()
    }))
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args as ControllerArgs; measure() }))
  }))))

interface RoomArgs {
  readonly fits: ReadonlyMap<PaneId, HalvesFit>
  readonly onRoom: ((fits: ReadonlyMap<PaneId, HalvesFit>) => void) | undefined
}

/** Report each distinct room reading once. */
const ReportRoom = Mount.make('DockSurfaceRoom', { args: { fits: Schema.Unknown, onRoom: Schema.Unknown } },
  (_node: HTMLElement, initial: unknown, changes: Stream.Stream<unknown>) => Effect.scoped(Effect.gen(function*() {
    let current = initial as RoomArgs
    let previous: ReadonlyMap<PaneId, HalvesFit> | undefined
    const report = (): void => {
      if (current.onRoom === undefined || previous === current.fits) return
      previous = current.fits
      current.onRoom(current.fits)
    }
    report()
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args as RoomArgs; report() }))
    return Component.noop
  })))

interface SurfaceProps extends DockSurfaceProps {
  readonly mode: 'tree' | 'tabs'
  readonly keepMounted?: ((tab: TabRecord) => boolean) | undefined
  readonly active?: boolean | undefined
}

const ALWAYS = (): boolean => true

/** The split tree or horizontal layout and the gestures over it. */
const Surface = Html.component({
  name: 'DockSurface',
  props: componentProps<SurfaceProps>(),
  model: componentProps<SurfaceModel>(),
  message: SurfaceMessage,
}).make({
  init: (): SurfaceModel => ({ preview: NO_PREVIEW, fits: NO_FITS, menu: undefined }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Preview': return { ...$.model, preview: message.preview as Preview }
      case 'Fits': {
        const fits = message.fits as ReadonlyMap<PaneId, HalvesFit>
        return sameFits($.model.fits, fits) ? $.model : { ...$.model, fits }
      }
      case 'MenuOpened': return {
        ...$.model,
        menu: { tabId: message.tabId as TabId, point: message.point as { x: number; y: number } },
      }
      case 'MenuDismissed': return { ...$.model, menu: undefined }
      case 'MenuCloseTab': {
        const tabId = message.tabId as TabId
        return $.run(forwardVoid('DockSurface.closeTab', () => { $.props.intents.closeTab(tabId) }))
      }
    }
  },
  view: (h, model) => {
    const props = h.props
    const { state, intents, labels } = props
    const preview = model.preview
    const canAddTab = props.canAddTab ?? ALWAYS
    const canCloseTab = props.canCloseTab ?? ALWAYS
    const callbacks: PaneCallbacks = {
      onFocusTab: intents.focusTab,
      onFocusPane: intents.focusPane,
      onSplitPane: intents.splitPane,
      onAddTab: intents.addTab,
      onCloseTab: intents.closeTab,
      splitBlock: (paneId): SplitBlock | undefined => {
        if (!props.canSplit) return 'budget'
        return fitOf(model.fits, paneId).row ? undefined : 'width'
      },
      hideSplitWhenBlocked: props.hideSplitWhenBlocked,
      canAddTab,
      canCloseTab,
      dropTarget: preview.dropTarget,
      horizontalDrops: (props.dropZones ?? 'edges') === 'horizontal',
      draggingTabId: preview.draggingTabId,
      labels,
      renderTab: props.renderTab,
      renderTabTitle: props.renderTabTitle,
      renderTabMenuItems: props.renderTabMenuItems,
      tabMenuOpen: props.tabMenuOpen,
      tabTrigger: props.tabTrigger,
      chromePaneId: topRightPaneId(state),
      chrome: props.chrome,
    }
    const menu = model.menu
    const menuTab = menu === undefined ? undefined : state.tabs[menu.tabId]
    const body = props.mode === 'tabs'
      ? TabLayout(h, { state, callbacks, preview: preview.sizes, intents, keepMounted: props.keepMounted, active: props.active ?? true })
      : PaneTree(h, state, state.rootId, callbacks, preview.sizes)
    return h.div
      .class(css.surface)
      .attr('data-dockkit-surface', '')
      .attr('data-dockkit-drop-zones', props.dropZones ?? 'edges')
      .onMount(SurfaceController({
        state, fits: model.fits, canSplit: props.canSplit, hideSplitWhenBlocked: props.hideSplitWhenBlocked === true,
        dropZones: props.dropZones ?? 'edges', minPaneFraction: props.minPaneFraction ?? MIN_PANE_FRACTION,
        intents, canCloseTab, canAddTab,
        menuEnabled: props.renderTabMenuItems !== undefined && props.tabTrigger === undefined,
        tabMenuOpen: props.tabMenuOpen === true,
      }))
      .children(
        h.span.style({ display: 'contents' })
          .onMount(ReportRoom({ fits: model.fits, onRoom: props.onRoom }))
          .children(
            body,
            (() => {
              if (menuTab === undefined || menu === undefined) return null
              const closeAction = canCloseTab(menuTab.id) ? { _tag: 'MenuCloseTab' as const, tabId: menuTab.id } : undefined
              return TabMenu(h, {
                open: true,
                tab: menuTab,
                point: menu.point,
                labels,
                dismiss: { _tag: 'MenuDismissed' as const },
                close: closeAction,
                returnFocus: () => rootChip(menuTab.id),
                extras: props.renderTabMenuItems,
              })
            })(),
          ),
      )
  },
})

/** The chip element for one tab, as the menu's focus return. */
function rootChip(tabId: TabId): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-dockkit-tab="${String(tabId)}"]`)
}

/**
 * Recursive docked layout; floating content renders in the same surface.
 * @param h - the owning component's native HTML helper.
 * @param props - layout, gestures, and limits.
 * @returns the docked surface.
 */
export function DockSurface<Msg>(h: Html.H<Msg>, props: DockSurfaceProps): View.Content<Msg> {
  return Surface(h, { key: 'dock-surface', props: { ...props, mode: 'tree' } })
}

/**
 * Horizontal Sidebar layout with stable tab containers across docking and floating.
 * @param h - the owning component's native HTML helper.
 * @param props - layout, gestures, and body-retention policy.
 * @returns the horizontal surface; the containing ancestors must not establish a fixed-position containing block.
 */
export function DockLayout<Msg>(h: Html.H<Msg>, props: DockLayoutProps): View.Content<Msg> {
  return Surface(h, { key: 'dock-layout', props: { ...props, mode: 'tabs' } })
}
