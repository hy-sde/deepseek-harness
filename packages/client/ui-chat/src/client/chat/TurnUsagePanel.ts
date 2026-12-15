/** Completed-Turn token usage action and its accounting details dialog. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { IconDatabaseOutlineRegular, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { TurnTokenUsage } from '../contract/chat-nodes.ts'
import type { ChatViewSlotProps } from '../contract/slots.ts'
import { StatDialog } from './stat-dialog.ts'
import { formatCacheHitPercent, formatExactTokens, formatTokens } from './token-format.ts'
import css from './TurnUsagePanel.module.css'
import dialogCss from './stat-dialog.module.css'

/** Props of the Turn-usage pill. */
export interface TurnUsagePanelProps {
  /** Turn usage buckets. */
  readonly usage: TurnTokenUsage
  /** The owning view's locale seat. */
  readonly t: ChatViewSlotProps['t']
}

function compactCount(value: number, t: ChatViewSlotProps['t']): string {
  return t('message.turnUsage.count', { count: formatTokens(value, t) })
}

function exactCount(value: number, t: ChatViewSlotProps['t']): string {
  return t('message.turnUsage.count', { count: formatExactTokens(value, t) })
}

/**
 * Turn-usage IconActions pill with a click-open details dialog anchored above
 * the trigger; Escape and outside pointer presses dismiss it.
 */
export const TurnUsagePanel = Html.component({
  name: 'TurnUsagePanel',
  props: componentProps<TurnUsagePanelProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const { usage, t } = h.props
    const title = t('message.turnUsage.title')
    const cacheHit = usage.cacheReadTokens === undefined
      ? null
      : formatCacheHitPercent(usage.cacheReadTokens, usage.totalTokens - usage.outputTokens, 1)
    const total = compactCount(usage.totalTokens, t)
    const routes = usage.routes?.map(route => `${route.provider}/${route.model}`).join(', ') ?? ''
    const routeRow = routes !== ''
      ? [h.dt.class('').children(t('message.turnUsage.model')), h.dd.class(dialogCss.route).children(routes)]
      : undefined
    const cacheRow = cacheHit !== null
      ? [h.dt.class('').children(t('message.turnUsage.cacheHit')), h.dd.class('').children(`${cacheHit}%`)]
      : undefined
    const cacheReadRow = usage.cacheReadTokens !== undefined
      ? [h.dt.class('').children(t('message.turnUsage.cacheRead')), h.dd.class('').children(exactCount(usage.cacheReadTokens, t))]
      : undefined
    const cacheWriteRow = usage.cacheWriteTokens !== undefined
      ? [h.dt.class('').children(t('message.turnUsage.cacheWrite')), h.dd.class('').children(exactCount(usage.cacheWriteTokens, t))]
      : undefined
    const reasoning = usage.reasoningTokens !== undefined
      ? h.span.class(dialogCss.reasoning).children(
        t('message.turnUsage.reasoning', { tokens: exactCount(usage.reasoningTokens, t) }),
      )
      : undefined
    return StatDialog(h, {
      props: { label: title },
      view: dialog => dialog.anchor(h.span.class(css.root)).children(
        dialog.trigger(h.button.class(css.trigger)).children(
          IconDatabaseOutlineRegular(h, { key: 'trigger-icon', props: {} }),
          h.span.class(css.label).children(t('message.turnUsage.consumed', { total })),
        ),
        dialog.open
          ? dialog.panel(h.div).children(
            h.div.class(dialogCss.title).children(
              h.span.class(dialogCss.titleLabel).children(
                IconDatabaseOutlineRegular(h, { key: 'title-icon', props: {} }), title),
              h.span.class(dialogCss.titleValue).children(exactCount(usage.totalTokens, t)),
            ),
            h.div.class(dialogCss.titleRule).attr('aria-hidden', 'true'),
            h.dl.class(dialogCss.details).attr('data-turn-usage-details', '').children(
              routeRow,
              cacheRow,
              h.dt.class('').children(t('message.turnUsage.input')),
              h.dd.class('').children(exactCount(usage.uncachedInputTokens, t)),
              cacheReadRow,
              cacheWriteRow,
              h.dt.class('').children(t('message.turnUsage.output')),
              h.dd.class('').children(
                exactCount(usage.outputTokens, t),
                reasoning,
              ),
            ),
          )
          : undefined,
      ),
    })
  },
})
