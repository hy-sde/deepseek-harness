/**
 * One pane: its tab strip (drag source, drop target, split control) and the
 * active tab's body with the dock preview overlay. Presentational; every gesture
 * is handled by the surface controller through the kit's own data attributes,
 * and the body itself comes from `renderTab`.
 */
import { IconCloseFillRegular, IconPlusOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { LayoutState, PaneNode } from '../contract/types.ts'
import { getTab } from '../engine/tree.ts'
import type { PaneCallbacks, SplitBlock } from './render.ts'
import { DockHints } from './DockHints.ts'
import { TabTitle } from './TabTitle.ts'
import css from './dockkit.module.css'

/** The split control's glyph from the shared product artwork. */
const splitGlyph = <Msg>(h: Html.H<Msg>) =>
  h.svg.attrs({ width: '16', height: '16', viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' }).children(
    h.path.attrs({ d: 'M13.5 1.5H2.5C1.94772 1.5 1.5 1.94772 1.5 2.5V13.5C1.5 14.0523 1.94772 14.5 2.5 14.5H13.5C14.0523 14.5 14.5 14.0523 14.5 13.5V2.5C14.5 1.94772 14.0523 1.5 13.5 1.5Z', stroke: 'currentColor' }),
    h.path.attrs({ d: 'M8 1.5V14.5', stroke: 'currentColor' }),
  )

/** Why the split control cannot act right now. */
function splitBlockedTitle(labels: PaneCallbacks['labels'], block: SplitBlock): string {
  switch (block) {
    case 'budget': return labels.splitPaneDisabled
    case 'width': return labels.splitPaneNarrow
  }
}

/** The chip-box drop caret slot, or nothing. */
const caret = <Msg>(h: Html.H<Msg>, index: number | undefined) =>
  index === undefined ? null : h.div.class(css.slot, css.slotCaret).attr('data-dockkit-caret', String(index))

/**
 * Render one pane's tab strip without a content container.
 * @param h - the owning component's native HTML helper.
 * @param state - committed layout.
 * @param pane - the pane whose strip this is.
 * @param callbacks - settled callbacks and live preview.
 * @returns the strip; the surface controller binds its gestures.
 */
export function TabStrip<Msg>(h: Html.H<Msg>, state: LayoutState, pane: PaneNode, callbacks: PaneCallbacks): View.Content<Msg> {
  const block = callbacks.splitBlock(pane.id)
  const target = callbacks.dropTarget
  const stripIndex = target !== undefined && target.kind === 'strip' && target.paneId === pane.id ? target.index : undefined
  const splitLabel = block === undefined ? callbacks.labels.splitPane : splitBlockedTitle(callbacks.labels, block)
  const splitKeysProp = callbacks.labels.splitPaneKeys === undefined ? {} : { shortcutKeys: callbacks.labels.splitPaneKeys }
  const splitOpenOnClickProp = block === undefined ? {} : { openOnClick: true }
  const splitTabindex = block === undefined ? undefined : '0'
  const splitAria = block === undefined ? undefined : splitBlockedTitle(callbacks.labels, block)
  const chips = pane.tabs.map((tabId, index) => {
    const tab = getTab(state, tabId)
    const selected = tabId === pane.activeTabId
    const closable = callbacks.canCloseTab(tabId)
    const quiet = !closable && pane.tabs.length === 1
    const closeKeysProp = callbacks.labels.closeTabKeys === undefined ? {} : { shortcutKeys: callbacks.labels.closeTabKeys }
    const tabMenuOpenProp = callbacks.tabMenuOpen === true ? { disabled: true } : {}
    const closeControl = closable
      ? Tooltip(h, {
        key: `close:${tabId}`,
        props: {
          label: callbacks.labels.closeTab, side: 'bottom', delayMs: 500,
          ...closeKeysProp,
          ...tabMenuOpenProp,
        },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(h.button
            .attr('type', 'button').class(css.tabClose)
            .attr('aria-label', callbacks.labels.closeTab)
            .attr('aria-keyshortcuts', callbacks.labels.closeTabShortcut)
            .attr('data-dockkit-tab-close', tabId)
            .children(IconCloseFillRegular(h, { props: { size: 14 } }))),
          tip.open ? tip.popup(h.span) : null,
        ),
      })
      : null
    let chip = h.div
      .attr('role', 'tab')
      .attr('aria-selected', selected ? 'true' : 'false')
      .attr('tabindex', selected ? '0' : '-1')
      .class(css.tab, selected && css.tabActive, quiet && css.tabQuiet, callbacks.draggingTabId === tabId && css.tabDragging)
      .attr('data-dockkit-tab', tabId)
      .attr('data-dockkit-tab-quiet', quiet ? '' : undefined)
      .children(
        TabTitle(h, callbacks.renderTabTitle === undefined ? h.text(tab.title) : callbacks.renderTabTitle(h, tab)),
        closeControl,
      )
    chip = callbacks.tabTrigger?.(tab, pane.id)?.(chip) ?? chip
    const caretIndex = stripIndex === index ? index : undefined
    return [
      ...(index > 0 || stripIndex === index ? [caret(h, caretIndex)] : []),
      chip,
    ]
  })
  return h.div
    .class(css.tabStrip)
    .attr('role', 'tablist')
    .attr('data-dockkit-strip', pane.id)
    .attr('data-window-drag', state.floats.length === 0 ? 'true' : undefined)
    .children(
      h.div.class(css.stripTabs).attr('role', 'presentation').attr('data-dockkit-strip-tabs', pane.id).attr('data-window-drag-exclude', '')
        .children(...chips, caret(h, stripIndex === pane.tabs.length ? stripIndex : undefined)),
      callbacks.canAddTab(pane.id)
        ? Tooltip(h, {
          key: `add-tab:${pane.id}`,
          props: { label: callbacks.labels.addTab, side: 'bottom', delayMs: 500 },
          view: tip => h.span.style({ display: 'contents' }).children(
            tip.trigger(h.button
              .attr('type', 'button').class(css.addTab).attr('aria-label', callbacks.labels.addTab)
              .attr('data-dockkit-add-tab', pane.id)
              .children(IconPlusOutlineRegular(h, { props: { size: 14 } }))),
            tip.open ? tip.popup(h.span) : null,
          ),
        })
        : null,
      h.div.class(css.stripFill).attr('data-dockkit-strip-fill', ''),
      callbacks.hideSplitWhenBlocked && block !== undefined
        ? null
        : Tooltip(h, {
          key: `split:${pane.id}`,
          props: {
            label: splitLabel,
            side: 'bottom', delayMs: 500,
            ...splitKeysProp,
            ...splitOpenOnClickProp,
          },
          view: tip => h.span.style({ display: 'contents' }).children(
            tip.trigger(h.span
              .attr('data-dockkit-split-control', '')
              .attr('tabindex', splitTabindex)
              .attr('aria-label', splitAria)
              .children(h.button
                .attr('type', 'button').class(css.iconButton)
                .attr('aria-label', callbacks.labels.splitPane)
                .attr('aria-keyshortcuts', callbacks.labels.splitPaneShortcut)
                .prop('disabled', block !== undefined)
                .attr('data-dockkit-split-button', pane.id)
                .attr('data-dockkit-split-blocked', block)
                .children(splitGlyph(h)))),
            tip.open ? tip.popup(h.span) : null,
          ),
        }),
      pane.id === callbacks.chromePaneId && callbacks.chrome !== undefined
        ? h.div.class(css.stripChrome).attr('data-dockkit-strip-chrome', '').children(callbacks.chrome)
        : null,
    )
}

/**
 * Body-local drop feedback for the targeted pane.
 * @param h - the owning component's native HTML helper.
 * @param pane - the pane whose body this is.
 * @param callbacks - live drop preview.
 * @returns the hints, or nothing.
 */
export function PaneDropHints<Msg>(h: Html.H<Msg>, pane: PaneNode, callbacks: PaneCallbacks): View.Content<Msg> | null {
  const target = callbacks.dropTarget
  const zone = target?.kind === 'zone' && target.paneId === pane.id ? target.zone : undefined
  if (zone === undefined) return null
  return DockHints(h, { zone, ...(callbacks.horizontalDrops === undefined ? {} : { horizontalDrops: callbacks.horizontalDrops }),
    dropZone: callbacks.labels.dropZone })
}

/**
 * Render one pane in the recursive, visibility-mounted layout.
 * @param h - the owning component's native HTML helper.
 * @param state - committed layout.
 * @param pane - the pane to draw.
 * @param callbacks - settled callbacks and live preview.
 * @returns the pane section.
 */
export function TabPanel<Msg>(h: Html.H<Msg>, state: LayoutState, pane: PaneNode, callbacks: PaneCallbacks): View.Content<Msg> {
  const active = pane.activeTabId === undefined ? undefined : getTab(state, pane.activeTabId)
  return h.section
    .class(css.pane)
    .attr('data-dockkit-pane', pane.id)
    .attr('tabindex', '-1')
    .attr('data-dockkit-pane-active', state.activePaneId === pane.id ? '' : undefined)
    .children(
      TabStrip(h, state, pane, callbacks),
      h.div.class(css.paneBody).attr('data-dockkit-pane-body', '').children(
        active === undefined
          ? h.p.class(css.empty).children(callbacks.labels.emptyPane)
          : callbacks.renderTab(h, active),
        PaneDropHints(h, pane, callbacks),
      ),
    )
}
