/**
 * Effect UI port of the command status row, mirroring the React
 * {@link ./CommandStatusRow.tsx | CommandStatusRow}: one 24px disclosure row
 * with a shimmer summary and optional multiline details.
 *
 * Differences from React (documented for M6): the React row composes the
 * shared DisclosureRow and TextShimmer primitives; no Effect twins of those
 * primitives exist yet, so this twin restates their DOM inline against the
 * primitives' own CSS modules — the `.root[data-shimmer]` text with an
 * `aria-hidden` decorative sweep while running, and the disclosure header row
 * with its leading icon and chevron swap. The expanded-body model is the
 * twin's own model (the React row holds `useState`), and the row click keeps
 * firing the same expand/collapse dispatch point.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import cssDisclosure from '@deepseek-ai/dsh-client-ui-primitives/src/DisclosureRow.module.css'
import cssShimmer from '@deepseek-ai/dsh-client-ui-primitives/src/TextShimmer.module.css'
import css from './CommandStatusRow.module.css'
import a11yCss from './accessibility.module.css'

/** Settled or running state reported by the owning command card. */
export type CommandStatusRowEffectState = 'running' | 'ok' | 'error'

/** Props the Effect mount binds for the command status row. */
export interface CommandStatusRowEffectProps {
  readonly title: string
  readonly state: CommandStatusRowEffectState
  readonly summary: string
  readonly body: string | null
  /** Locale reader. */
  readonly t: (key: string) => string
}

/** Messages the row's controls report. */
export type CommandStatusRowEffectMessage = { readonly _tag: 'Toggle' }


const API_ICON_ID = 'dsw-icon-api-outline-regular'
const CHEVRON_UP_ID = 'dsw-icon-chevron-up-outline-regular'



export const CommandStatusRowEffect = Html.component({
  name: 'CommandStatusRow',
  model: Schema.Struct({ expanded: Schema.optional(Schema.Boolean) }),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
  props: Schema.Struct({
    title: Schema.String,
    state: Schema.Literals(['running', 'ok', 'error']),
    summary: Schema.String,
    body: Schema.optional(Schema.String),
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'Toggle') return $.evolve({ expanded: $.model.expanded !== true })
    return $.model
  },
  view: (h, model) => {
    const props = h.props as unknown as CommandStatusRowEffectProps
    const state = props.state
    const body = h.props.body ?? null
    const t = h.props.t as CommandStatusRowEffectProps['t']
    const svgIcon = (id: string) =>
      h.svg
        .attr('data-icon', id)
        .attr('aria-hidden', 'true')
        .attr('width', '14')
        .attr('height', '14')
        .children(h.use.attr('href', `#${id}`))
    const shimmerText = (className: string, text: string, isRunning: boolean) =>
      h.span
        .attr('class', `${className} ${cssShimmer.text}`.trim())
        .attr('data-shimmer-text', isRunning ? text : undefined)
        .children(isRunning ? '' : text)
    const running = state === 'running'
    const expandable = body !== null
    const open = model.expanded === true && body !== null
    const leading = open ? svgIcon(CHEVRON_UP_ID) : h.span.class(cssDisclosure.iconIdle).children(svgIcon(API_ICON_ID))
    const summarySpan = h.span
      .class(css.summary)
      .attr('data-error', state === 'error' ? 'true' : undefined)
      .children(
        h.span.class(css.separator).attr('data-shimmer-decoration', '').attr('aria-hidden', 'true'),
        shimmerText('', props.summary, running),
      )
    return h.div
      .class(css.root)
      .attr('data-variant', 'others')
      .attr('data-state', state)
      .children(
        running ? h.span.class(a11yCss.visuallyHidden).children(t('row.running')) : undefined,
        state === 'error' ? h.span.class(a11yCss.visuallyHidden).children(t('row.failed')) : undefined,
        h.div
          .class(cssDisclosure.root)
          .attr('data-open', open ? 'true' : undefined)
          .children(
            h.div
              .class(cssDisclosure.header)
              .attr('data-disclosure-header', '')
              .children(
                h.div
                  .class(cssDisclosure.row)
                  .attr('data-disclosure-row', '')
                  .attr('data-expandable', expandable ? 'true' : undefined)
                  .attr('role', expandable ? 'button' : undefined)
                  .attr('tabindex', expandable ? '0' : undefined)
                  .attr('aria-expanded', expandable ? (open ? 'true' : 'false') : undefined)
                  .on('click', () => { if (expandable) return { _tag: 'Toggle' } })
                  .on('keydown', (event) => {
                    if (!expandable) return undefined
                    if (event.key !== 'Enter' && event.key !== ' ') return undefined
                    return { _tag: 'Toggle' }
                  })
                  .children(
                    h.span.class(`${cssDisclosure.leading} ${css.leading}`).children(leading),
                    h.span
                      .class(cssShimmer.root)
                      .attr('data-shimmer', running ? 'true' : '')
                      .children(
                        h.span
                          .class(cssShimmer.content)
                          .children(
                            shimmerText(css.title ?? '', props.title, running),
                            summarySpan,
                          ),
                        running
                          ? h.span
                            .class(cssShimmer.decoration)
                            .attr('aria-hidden', 'true')
                            .children(
                              h.span.class(cssShimmer.sweep).children(
                                h.span.class(`${cssShimmer.content} ${cssShimmer.highlight}`).children(
                                  shimmerText(css.title ?? '', props.title, true),
                                  h.span
                                    .class(css.summary)
                                    .attr('data-shimmer-decoration', '')
                                    .children(shimmerText('', props.summary, true)),
                                ),
                              ),
                            )
                          : undefined,
                      ),
                  ),
              ),
            open ? h.pre.class(css.body).attr('data-error', state === 'error' ? 'true' : undefined).children(body) : undefined,
          ),
      )
  },
})
