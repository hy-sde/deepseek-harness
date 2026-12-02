/**
 * Effect UI port of the Turn-usage pill and details dialog, mirroring the
 * React {@link ./TurnUsagePanel.tsx | TurnUsagePanel}.
 *
 * Differences from React (documented for M6): the React panel opens its
 * details through `useStatDialog` — a `createPortal(document.body)` overlay
 * anchored to the trigger with CSS anchor positioning — and no Effect twin of
 * that dialog seam exists yet, so this twin keeps the trigger inline and
 * renders the same dialog DOM in the component tree (the dialog CSS uses
 * fixed positioning, and inline rendering keeps every consumer dispatch point
 * firing). The open state is the twin's model; format helpers are re-exported
 * unchanged from the shared module.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { TurnTokenUsage } from '../contract/chat-nodes.ts'
import { formatCacheHitPercent, formatExactTokens, formatTokens } from './token-format.ts'
import css from './TurnUsagePanel.module.css'
import dialogCss from './stat-dialog.module.css'

const DATABASE_ICON_ID = 'dsw-icon-database-outline-regular'

/** Props the Effect mount binds for the Turn-usage panel. */
export interface TurnUsagePanelEffectProps {
  readonly usage: TurnTokenUsage
  /** Locale reader. */
  readonly t: (key: string, values?: Record<string, unknown>) => string
}

function formatCompactCount(value: number, t: TurnUsagePanelEffectProps['t']): string {
  return t('message.turnUsage.count', { count: formatTokens(value, t) })
}

function formatExactCount(value: number, t: TurnUsagePanelEffectProps['t']): string {
  return t('message.turnUsage.count', { count: formatExactTokens(value, t) })
}

export const TurnUsagePanelEffect = Html.component({
  name: 'TurnUsagePanel',
  model: Schema.Struct({ open: Schema.optional(Schema.Boolean) }),
  message: Schema.Struct({ _tag: Schema.Literal('ToggleOpen') }),
  props: Schema.Struct({
    usage: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'ToggleOpen') return $.evolve({ open: $.model.open !== true })
    return $.model
  },
  view: (h, model) => {
    const usage = h.props.usage as TurnTokenUsage
    const t = h.props.t as TurnUsagePanelEffectProps['t']
    const open = model.open === true
    const cacheHit = usage.cacheReadTokens === undefined
      ? null
      : formatCacheHitPercent(usage.cacheReadTokens, usage.totalTokens - usage.outputTokens, 1)
    const total = formatCompactCount(usage.totalTokens, t)
    const routes = usage.routes?.map(route => `${route.provider}/${route.model}`).join(', ') ?? ''
    return h.span
      .class(css.root)
      .children(
        h.button
          .class(css.trigger)
          .attr('type', 'button')
          .attr('aria-haspopup', 'dialog')
          .attr('aria-expanded', open ? 'true' : 'false')
          .on('click', { _tag: 'ToggleOpen' })
          .children(
            h.svg
              .attr('data-icon', DATABASE_ICON_ID)
              .attr('aria-hidden', 'true')
              .attr('width', '14')
              .attr('height', '14')
              .children(h.use.attr('href', `#${DATABASE_ICON_ID}`)),
            h.span.class(css.label).children(t('message.turnUsage.consumed', { total })),
          ),
        open
          ? h.div
            .class(dialogCss.panel)
            .attr('role', 'dialog')
            .attr('aria-label', t('message.turnUsage.title'))
            .children(
              h.div
                .class(dialogCss.title)
                .children(
                  h.span
                    .class(dialogCss.titleLabel)
                    .children(
                      h.svg
                        .attr('data-icon', DATABASE_ICON_ID)
                        .attr('aria-hidden', 'true')
                        .attr('width', '14')
                        .attr('height', '14')
                        .children(h.use.attr('href', `#${DATABASE_ICON_ID}`)),
                      t('message.turnUsage.title'),
                    ),
                  h.span.class(dialogCss.titleValue).children(formatExactCount(usage.totalTokens, t)),
                ),
              h.div.class(dialogCss.titleRule).attr('aria-hidden', 'true'),
              h.dl
                .class(dialogCss.details)
                .attr('data-turn-usage-details', '')
                .children(
                  routes !== ''
                    ? [
                      h.dt.class('').children(t('message.turnUsage.model')),
                      h.dd.class(dialogCss.route).children(routes),
                    ]
                    : undefined,
                  cacheHit !== null
                    ? [
                      h.dt.class('').children(t('message.turnUsage.cacheHit')),
                      h.dd.class('').children(`${cacheHit}%`),
                    ]
                    : undefined,
                  h.dt.class('').children(t('message.turnUsage.input')),
                  h.dd.class('').children(formatExactCount(usage.uncachedInputTokens, t)),
                  usage.cacheReadTokens !== undefined
                    ? [
                      h.dt.class('').children(t('message.turnUsage.cacheRead')),
                      h.dd.class('').children(formatExactCount(usage.cacheReadTokens, t)),
                    ]
                    : undefined,
                  usage.cacheWriteTokens !== undefined
                    ? [
                      h.dt.class('').children(t('message.turnUsage.cacheWrite')),
                      h.dd.class('').children(formatExactCount(usage.cacheWriteTokens, t)),
                    ]
                    : undefined,
                  h.dt.class('').children(t('message.turnUsage.output')),
                  h.dd
                    .class('')
                    .children(
                      formatExactCount(usage.outputTokens, t),
                      usage.reasoningTokens !== undefined
                        ? h.span
                          .class(dialogCss.reasoning)
                          .children(t('message.turnUsage.reasoning', { tokens: formatExactCount(usage.reasoningTokens, t) }))
                        : undefined,
                    ),
                ),
            )
          : undefined,
      )
  },
})
