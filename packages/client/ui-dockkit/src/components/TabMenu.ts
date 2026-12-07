/**
 * The per-tab context menu, opened by a secondary press on the chip. It carries
 * the close gesture and whatever the embedder appends; the copy and float
 * gestures have no menu item — copying is an embedder API, floating is a drag
 * released clear of the surface. A menu that would hold no item at all renders
 * no popup, so a secondary press on a chip with nothing to offer shows nothing.
 */
import { Menu, MenuPopup } from '@deepseek-ai/dsh-client-ui-primitives'
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { DockLabels, TabMenuExtras } from '../contract/adapter.ts'
import type { TabRecord } from '../contract/types.ts'

/**
 * Render the kit's tab menu body.
 * @param h - the owning component's native HTML helper.
 * @param options.open - whether the menu is shown.
 * @param options.tab - the tab whose menu is open.
 * @param options.point - viewport anchor at the opening gesture.
 * @param options.labels - localized kit copy.
 * @param options.dismiss - message closing without acting.
 * @param options.close - message closing the tab; omit to drop the kit's item.
 * @param options.returnFocus - focus restored on dismissal.
 * @param options.extras - embedder rows, rendered after the kit's item.
 * @returns the menu, or nothing for an empty menu.
 */
export function TabMenu<Msg>(h: Html.H<Msg>, options: {
  readonly open: boolean
  readonly tab: TabRecord
  readonly point: { readonly x: number; readonly y: number }
  readonly labels: DockLabels
  readonly dismiss: Msg
  readonly close: Msg | undefined
  readonly returnFocus?: (() => HTMLElement | null) | undefined
  readonly extras?: TabMenuExtras | undefined
}): View.Content<Msg> {
  const { open, tab, point, labels, dismiss, close, returnFocus, extras } = options
  if (!open) return h.span.attr('hidden', '')
  const items = close === undefined ? [] : [{ id: 'close', label: labels.closeTab }]
  return Menu(h, {
    key: `tab-menu:${tab.id}`,
    props: {
      open: true, items, anchorPoint: point, portal: true, autoFocus: true, contextual: true, returnFocus,
      submenuBackLabel: labels.closeTab,
    },
    onEmit: {
      RequestedClose: () => dismiss,
      Selected: () => close ?? dismiss,
      SearchChanged: () => undefined,
    },
    view: parts => h.span.style({ display: 'contents' }).children(MenuPopup(h, parts, extras === undefined
      ? {}
      : { rows: extras(h, tab, () => dismiss) })),
  })
}
