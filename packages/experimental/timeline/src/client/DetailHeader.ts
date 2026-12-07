/** Compact back control beside a detail title. */
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { Button, IconChevronLeftOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'

/**
 * Render the back control, title, and optional trailing content.
 * @param h - the owning view helper.
 * @param props - title, back action, locale seat, and trailing content.
 * @returns the detail header.
 */
export function DetailHeader<Msg>(h: Html.H<Msg>, { title, back, children, t }: {
  title: string
  back: () => void
  children?: View.Content<Msg> | undefined
} & PropsLocale<'timeline'>): View.Content<Msg> {
  return h.header.class('timeline-detail-header').children(
    Button(h, { className: 'timeline-icon-button' })
      .attr('aria-label', t('back')).attr('title', t('back')).attr('data-detail-back', '')
      .on('click', () => { back() })
      .children(IconChevronLeftOutlineRegular(h, { props: { size: 18 } })),
    h.h2.children(title),
    children,
  )
}
