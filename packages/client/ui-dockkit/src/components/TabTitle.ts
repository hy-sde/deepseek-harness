/** Title content shared by strip chips and floating-panel headers. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import css from './dockkit.module.css'

/**
 * Wrap a tab's title content in the chip stylesheet's fading box.
 * @param h - the owning component's native HTML helper.
 * @param content - already-rendered title content.
 * @param className - optional extra class.
 * @returns the title span.
 */
export function TabTitle<Msg>(h: Html.H<Msg>, content: View.Content<Msg>, className?: string): View.Content<Msg> {
  return h.span.class(css.tabTitle, className ?? false).attr('data-dockkit-tab-title', '').children(content)
}
