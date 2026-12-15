/** Argument-free Cordis tool prefix shared by its three card families. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { DisclosureRow } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'

/** Inputs of one non-expandable Cordis preparation row. */
export interface CordisPreparingRowProps<Msg = never> extends PropsLocale<'cordis'> {
  readonly toolName: ToolCallViewProps['toolName']
  readonly icon: (h: Html.H<Msg>) => View.Content<Msg>
  readonly title: string
  readonly className?: string | undefined
  readonly rowClassName?: string | undefined
  readonly titleClassName?: string | undefined
}

/**
 * Render a Cordis-owned prefix without disclosure.
 * @param h - the owning card's native HTML helper.
 * @param props - Cordis prefix, styling, and locale.
 * @returns the preparation row.
 */
export function CordisPreparingRow<Msg>(h: Html.H<Msg>, props: CordisPreparingRowProps<Msg>): View.Content<Msg> {
  const { toolName, t, icon, title, className, rowClassName, titleClassName } = props
  return h.div.attr('data-tool', toolName).attr('data-state', 'preparing').attr('aria-label', t('a11y.preparing')).children(
    DisclosureRow(h, {
      icon,
      title,
      className,
      rowClassName,
      titleClassName,
      open: false,
      expandable: false,
      onToggle: () => undefined,
      running: true,
    }),
  )
}
