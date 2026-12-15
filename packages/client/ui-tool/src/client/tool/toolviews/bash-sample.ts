import { propsFamily } from '@deepseek-ai/dsh-client-store'
/** Standalone Bash conversation row. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { UiAtom } from '@effect/ui'
import { Atom } from 'effect/reactivity'
import type { Context } from '@deepseek-ai/cordis'
import {
  componentProps, IconApiOutlineRegular, IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, IconInspectOutlineRegular,
  CommandText, TerminalBlock, TextShimmer,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { ToolCallViewProps } from '../../contract/slots.ts'
import {
  isBackgroundShellCall, isSettledPersistentShellCall, isSpilledShellCall,
  localizeTerminalCardModel, terminalBlockLabels, terminalCardModel, terminalFailed, terminalExitLabel,
} from '../models/terminal-card-model.ts'
import { formatToolBody, toolRowModel, type ToolRowState } from '../models/tool-call-model.ts'
import { CONVERSATION_NS as NS } from '../../locale.ts'
import { ExitCodeBadge } from '../components/ExitCodeBadge.ts'
import css from './bash-sample.module.css'

/** Props of the bash row. */
export type BashRowProps = ToolCallViewProps & PropsRenderSlots<never> & PropsLocale<'conversation'>

/** Visually hidden status for the color-only running sweep and error tone. */
function stateStatus(state: ToolRowState, t: BashRowProps['t']): string | null {
  switch (state) {
    case 'preparing': return t('row.preparing')
    case 'running': return t('bash.running')
    case 'error': return t('bash.failed')
    case 'stopped': return t('bash.stopped')
    default: return null
  }
}

const CwdRead = UiAtom.family(propsFamily((props: BashRowProps) => Atom.readable(get =>
  get(props.sources.sessions).byId[props.sessionId]?.cwd,
)), { name: 'ui-tool/bash-cwd' })

/**
 * Render expandable Bash output with an accessible lifecycle label.
 */
export const BashRow = Html.component({
  name: 'BashRow',
  props: componentProps<BashRowProps>(),
  model: Schema.Struct({ expanded: Schema.optional(Schema.Boolean) }),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
  reads: { cwd: { owner: CwdRead, select: (_model, props) => props } },
}).make({
  init: () => ({}),
  update: $ => $.evolve({ expanded: current => current !== true }),
  view: (h, model) => {
    const { toolName, block, inspect, t } = h.props
    const cwd = h.reads.cwd
    const row = toolRowModel(toolName, block)
    const terminalModel = terminalCardModel(block, cwd)
    const terminal = terminalModel === null ? null : localizeTerminalCardModel(terminalModel, t)
    const labels = terminalBlockLabels(t)
    const state = row.state === 'ok' && terminalModel !== null && terminalFailed(terminalModel) ? 'error' : row.state
    const status = stateStatus(state, t)
    const background = isBackgroundShellCall(block)
    const genericBody = terminal === null
      && (row.state === 'error' || isSettledPersistentShellCall(block) || isSpilledShellCall(block) || background)
      && (row.bodyRaw !== null || row.output !== null)
    const expandable = terminal !== null || genericBody
    const open = model.expanded === true && expandable
    const body = open && genericBody && row.bodyRaw !== null ? formatToolBody(row.variant, row.bodyRaw) : null
    const normalSummary = terminal?.description ?? row.summary
    const exitLabel = terminalExitLabel(terminalModel, t)
    let settlementLine: string | null = null
    if (exitLabel === null) {
      if (state === 'error') settlementLine = row.errorSummary ?? normalSummary
      else if (state === 'stopped') settlementLine = t('bash.stopped')
    }
    const running = state === 'running' || state === 'preparing'
    const leading = (() => {
      if (open) return IconChevronUpOutlineRegular(h, { props: { className: css.chevron } })
      if (expandable) {
        return [
          h.span.class(css.iconIdle).children(IconApiOutlineRegular(h, { props: { size: 14 } })),
          IconChevronDownOutlineRegular(h, { props: { className: [css.chevron, css.chevronHover].join(' ') } }),
        ]
      }
      return IconApiOutlineRegular(h, { props: { size: 14 } })
    })()
    let ariaExpanded: 'true' | 'false' | undefined
    if (expandable) ariaExpanded = open ? 'true' : 'false'
    const openBody = (() => {
      if (!open) return undefined
      const outputErrorAttr = state === 'error' ? '' : undefined
      const inspectButton = inspect !== undefined
        ? h.button.class(css.inspectButton).attr('type', 'button').on('click', () => { inspect(); return undefined })
          .children(IconInspectOutlineRegular(h, {}), t('row.inspect'))
        : undefined
      if (terminal !== null) {
        return h.div.class(css.bodyWrap).children(
          TerminalBlock(h, { props: { ...terminal.card, maxLines: Number.POSITIVE_INFINITY, labels, className: css.terminal } }),
          inspectButton,
        )
      }
      const bodyContent = background
        ? CommandText(h, { props: { text: body ?? '', label: t('row.commandArguments'), className: css.commandInput } })
        : h.span.class(css.ioText).children(body ?? '')
      const bodySection = body !== null
        ? h.div.class(css.ioSection).children(
          h.span.class(css.ioLabel).children(t('row.input')),
          bodyContent,
        )
        : undefined
      const outputSection = row.output !== null
        ? h.div.class(css.ioSection).children(
          h.span.class(css.ioLabel).children(t('row.output')),
          h.span.class(css.ioText).attr('data-error', outputErrorAttr).children(row.output),
        )
        : undefined
      return h.div.class(css.bodyWrap).children(
        h.div.class(css.ioCard).children(
          bodySection,
          body !== null && row.output !== null ? h.span.class(css.ioDivider).attr('aria-hidden', 'true') : undefined,
          outputSection,
        ),
        inspectButton,
      )
    })()
    return h.div.class(css.card).children(
      h.div
        .class(css.root)
        .attr('data-sample', 'bash')
        .attr('data-variant', 'bash')
        .attr('data-state', state)
        .attr('data-expandable', expandable ? '' : undefined)
        .attr('role', expandable ? 'button' : undefined)
        .attr('tabindex', expandable ? '0' : undefined)
        .attr('aria-expanded', ariaExpanded)
        .on('click', () => expandable ? { _tag: 'Toggle' } as const : undefined)
        .on('keydown', (event) => {
          if (!expandable || (event.key !== 'Enter' && event.key !== ' ')) return undefined

          return { _tag: 'Toggle' } as const
        })
        .children(
          h.span.class(css.leading).children(leading),
          status !== null ? h.span.class(css.visuallyHidden).children(status) : undefined,
          TextShimmer(h, { active: running }, [
            TextShimmer(h, { active: running, className: css.title, text: t(row.titleKey) }),
            h.span.class(css.sep).attr('data-shimmer-decoration', '').attr('aria-hidden', 'true'),
            h.span
              .class(css.summary, exitLabel === null && state === 'error' && css.errorSummary, exitLabel === null && state === 'stopped' && css.stoppedSummary)
              .children(TextShimmer(h, { active: running, text: settlementLine ?? normalSummary })),
            exitLabel !== null ? ExitCodeBadge(h, { props: { label: exitLabel } }) : undefined,
          ]),
        ),
      openBody,
    )
  },
})

/** Registers the standalone Bash conversation-row sample. */
export const bashToolviewSample = {
  name: 'bash-toolview-sample',
  inject: ['slots'],
  apply(ctx: Context): void {
    ctx.slots.inject('tool.call.toolview', () =>
      ctx.slots.register({ name: 'tool.call.toolview', key: 'bash', locale: NS }, BashRow))
  },
}
