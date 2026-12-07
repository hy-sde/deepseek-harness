/** Legacy external Session contributions shared by the row, header, and More trigger. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'

/** Owner share of the open context menu plus the legacy extension position. */
type Props = Pick<PropsRuntime<'contextMenu.content'>, 'target' | 'dismiss'> & PropsRenderSlots<'sidebar.workspaces.session.menu.item'>

/**
 * Render the legacy Session menu contributions for the captured Session.
 * @returns the existing extension position, or nothing for another target kind.
 */
export const SessionMenu = Html.component({
  name: 'WorkspaceSessionMenu',
  props: componentProps<Props>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { target, dismiss } = h.props
    if (target.kind !== 'session') return h.span.attr('hidden', '')
    // The menu's entries only render while it is open, so the occurrence pair
    // reports open and dismissing closes the captured menu.
    const hookContext: readonly [boolean, (open: boolean) => void] = [true, (open) => { if (!open) dismiss() }]
    return h.props.renderSlot(h, 'sidebar.workspaces.session.menu.item', target.value, { hookContext })
  },
})
