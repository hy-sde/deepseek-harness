/** Shared user-message background, typography, and content inset. */
import type { Html } from '@effect/ui/html'
import css from './UserMessageBubble.module.css'

/** Placement overrides for the message surface; content and attributes stay on the builder. */
export interface UserMessageBubbleProps {
  readonly className?: string | undefined
}

/**
 * Build user-style message content without row placement or actions.
 * @param h - The owning component's native HTML helper.
 * @param props - Optional placement class for the message surface.
 * @returns A themed div builder; append content and native attributes on it.
 */
export function UserMessageBubble<Msg>(h: Html.H<Msg>, props: UserMessageBubbleProps = {}): Html.Element<Msg, never, Html.Events, HTMLDivElement, 'div'> {
  const { className } = props
  return h.div.class(css.bubble, className ?? false)
}
