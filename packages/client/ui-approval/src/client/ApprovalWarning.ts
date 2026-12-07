/** Formatted hover notice that keeps the pending approval unanswered. */
import type { Html } from '@effect/ui/html'
import { Button, HoverCard, IconWarningOutlineRegular, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ApprovalCardInput } from './contract/slots.ts'

/**
 * Present caller-owned risks on hover, keyboard focus, or touch activation.
 * @param h - the owning view helper.
 * @param warning - localized warning label, title, and paragraphs.
 * @returns the warning tag and its readable, nonmodal hover card.
 */
export function ApprovalWarning<Msg>(h: Html.H<Msg>, { warning }: {
  warning: NonNullable<ApprovalCardInput['warning']>
}) {
  const anchor = Button(h, { size: 'sm' }).attr('aria-haspopup', 'dialog').children(
    Tag(h, { tone: 'warning' }).children(
      IconWarningOutlineRegular(h, { props: { size: 12 } }),
      warning.label,
    ),
  )
  return HoverCard(h, {
    props: {},
    view: card => h.span.style({ display: 'contents' }).children(
      card.trigger(anchor),
      card.open
        ? card.popup(h.div).children(
          h.h3.children(warning.title),
          warning.detail.split('\n\n').map(paragraph => h.p.key(paragraph).children(paragraph)),
        )
        : null,
    ),
  })
}
