/** Read-only historical /team failures and fallback output. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import {
  componentProps, DisclosureRow, IconUsersOutlineRegular, TextShimmer,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import { assertNever } from '@deepseek-ai/dsh-util-values'
import type { NS } from './locales.ts'
import css from './TeamCommandRow.module.css'

/** Framework command data and the owning Team dictionary. */
export type TeamCommandRowProps = PropsRuntime<'conversation.chat.commandview'> & PropsRenderSlots<never> & PropsRenderFactories & PropsLocale<typeof NS>

function commandSummary(node: TeamCommandRowProps['node'], t: TeamCommandRowProps['t']): string {
  const outcome = node.outcome
  if (outcome === null) return t('command.running')
  switch (outcome.kind) {
    case 'success':
      return outcome.text || t('command.done')
    case 'error': {
      const reason = outcome.text?.trim().split(/\r?\n/u)[0]
      return reason ? t('command.failedReason', { reason }) : t('command.failed')
    }
    /* v8 ignore next -- CommandNode restricts outcomes to success or error. */
    default: return assertNever(outcome.kind)
  }
}

/**
 * Render the recorded Team command with the shared agent glyph and disclosure.
 * @returns an outcome row; recorded failures and multiline output remain expandable.
 */
export const TeamCommandRow = Html.component({
  name: 'TeamCommandRow',
  props: componentProps<TeamCommandRowProps>(),
  model: Schema.Struct({ expanded: Schema.optional(Schema.Boolean) }),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
}).make({
  init: () => ({}),
  update: $ => $.evolve({ expanded: current => current !== true }),
  view: (h, model) => {
    const { node, t } = h.props
    const running = node.outcome === null
    const failed = node.outcome?.kind === 'error'
    const summary = commandSummary(node, t)
    const body = node.outcome?.text
    const expandable = body !== undefined && body !== '' && (failed || body.includes('\n'))
    let stateAttr: 'running' | 'error' | 'ok'
    if (running) stateAttr = 'running'
    else if (failed) stateAttr = 'error'
    else stateAttr = 'ok'
    return h.div
      .class(css.root)
      .attr('data-team-command', '')
      .attr('data-state', stateAttr)
      .attr('aria-busy', running ? 'true' : undefined)
      .children(
        DisclosureRow(
          h,
          {
            icon: iconH => IconUsersOutlineRegular(iconH, { props: { size: 14 } }),
            title: t('command.title'),
            titleClassName: css.title,
            running,
            open: model.expanded === true && expandable,
            expandable,
            expandOnRowClick: true,
            keepContentWhenOpen: true,
            onToggle: () => ({ _tag: 'Toggle' }),
            collapsedContent: [
              h.span.class(css.separator).attr('data-shimmer-decoration', '').attr('aria-hidden', 'true'),
              h.span.class(css.summary).attr('data-error', failed ? '' : undefined).children(
                TextShimmer(h, { active: running, text: summary }),
              ),
            ],
          },
          h.pre.class(css.body).attr('data-error', failed ? '' : undefined).children(body),
        ),
      )
  },
})
