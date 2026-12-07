/** Session pin hover button over the workspace owner's shared callbacks. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { IconPinFillRegular, IconPinOutlineRegular, Tooltip, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { PinSessionInjected, SessionRowActionProps } from '../contract/slots.ts'
import css from '../rows/Rows.module.css'

const pinnedRead = atomRead('SessionPin.pinned', (value: ReadonlySet<SessionId>) => value)
const archivedRead = atomRead('SessionPin.archived', (value: ReadonlySet<SessionId>) => value)
const pinAllowedRead = atomRead('SessionPin.pinAllowed', (value: boolean) => value)
const unpinAllowedRead = atomRead('SessionPin.unpinAllowed', (value: boolean) => value)

const pinProps = componentProps<SessionRowActionProps<PinSessionInjected>>()

/**
 * Hover button (order 200), also visible without hover when pinned; absent on
 * archived rows and while the Session's access snapshot excludes that toggle.
 * Tooltip forwards the class to the button. Keep that button directly inside
 * the display-contents slot anchor so hoverless rows can retain the Unpin action.
 */
export const PinSessionRowButton = Html.component({
  name: 'WorkspacePinSessionButton',
  props: pinProps,
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    pinned: { owner: pinnedRead, select: (_model, props) => props.sources.pinned },
    archived: { owner: archivedRead, select: (_model, props) => props.sources.archived },
    pinAllowed: {
      owner: pinAllowedRead,
      select: (_model, props) => props.keyedSources.sessionAccess(props.sessionId, 'workspace/pinSession'),
    },
    unpinAllowed: {
      owner: unpinAllowedRead,
      select: (_model, props) => props.keyedSources.sessionAccess(props.sessionId, 'workspace/unpinSession'),
    },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { sessionId, pinSession, unpinSession, t } = h.props
    const pinned = h.reads.pinned.has(sessionId)
    const archived = h.reads.archived.has(sessionId)
    const allowed = pinned ? h.reads.unpinAllowed : h.reads.pinAllowed
    if (archived || !allowed) return h.span.attr('hidden', '')
    return Tooltip(h, { key: 'tooltip-PinSession-1',
      props: { label: t(pinned ? 'actions.unpin' : 'actions.pin'), side: 'bottom', align: 'end', delayMs: 500, portal: true },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(h.button
          .attr('type', 'button').class(css.iconButton, pinned && css.pinnedAction)
          .attr('aria-label', t(pinned ? 'menu.unpinSession' : 'menu.pinSession'))
          .on('click', () => { (pinned ? unpinSession : pinSession)(sessionId); return undefined })
          .children(pinned ? IconPinFillRegular(h, { props: { size: 14 } }) : IconPinOutlineRegular(h, { props: { size: 14 } }))),
        tip.open ? tip.popup(h.span) : null,
      ),
    })
  },
})
