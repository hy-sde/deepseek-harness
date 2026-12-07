import { propsFamily } from '@deepseek-ai/dsh-client-store'
/** Session-owned Agent Teams summary and settings inside the model menu. */
import { Effect, Schema } from 'effect'
import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { UiAtom } from '@effect/ui'
import { Atom } from 'effect/reactivity'
import { componentProps, IconChevronRightOutlineRegular, Switch } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type {} from '@deepseek-ai/dsh-agent-team/client'
import type {} from '@deepseek-ai/dsh-agent'
import type { NS } from './locales.ts'
import css from './TeamModeToggle.module.css'

/** Session selection callbacks supplied to the Team settings pane. */
export interface TeamModePaneInjected {
  /** Save the selection; null means success, otherwise the string describes the failure. */
  selectTeamMode: (enabled: boolean) => Promise<string | null>
  /** Open a Session-targeted confirmation outside this menu. */
  requestDisableConfirmation: () => void
}

/** Full props of the model-menu Team summary. */
export type TeamModeToggleProps = PropsRuntime<'conversation.input.model.options'> & PropsRenderSlots<never> & PropsRenderFactories & PropsLocale<typeof NS>

/** Full props of the model-menu Team settings pane. */
export type TeamModePaneProps = PropsRuntime<'conversation.input.model.pane'> & PropsRenderSlots<never> & PropsRenderFactories


  & PropsLocale<typeof NS> & TeamModePaneInjected

type TeamModeMessage =
  | { readonly _tag: 'Toggle'; readonly enabled: boolean }
  | { readonly _tag: 'Settled'; readonly failure: string | null }

interface TeamChildFacts {
  readonly child: boolean
  readonly mode: { readonly enabled: boolean } | undefined
}

const SummaryRead = UiAtom.family(propsFamily((props: TeamModeToggleProps) => Atom.readable((get) => {
  const child = get(props.sources.session).subagent !== null
    || get(props.sources.sessions).byId[props.sessionId]?.origin === 'subagent'
  return {
    child,
    mode: child ? undefined : get(props.keyedSources.projection('agentTeam')),
  } satisfies TeamChildFacts
})), { name: 'agent-team/mode-summary' })

const PaneRead = UiAtom.family(propsFamily((props: TeamModePaneProps) => Atom.readable((get) => {
  const child = get(props.sources.session).subagent !== null
    || get(props.sources.sessions).byId[props.sessionId]?.origin === 'subagent'
  return {
    child,
    mode: child ? undefined : get(props.keyedSources.projection('agentTeam')),
    modelSelection: child ? undefined : get(props.keyedSources.projection('modelSelection')),
  }
})), { name: 'agent-team/mode-pane' })

/**
 * Show the saved Team state and open its settings without changing the mode.
 * @returns the summary when Team mode is available on a root Session.
 */
export const TeamModeToggle = Html.component({
  name: 'TeamModeToggle',
  props: componentProps<TeamModeToggleProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { facts: { owner: SummaryRead, select: (_model, props) => props } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { facts } = h.reads
    if (facts.child || facts.mode === undefined) return h.el('span').attr('style', 'display: contents')
    const { locked, openPane, t } = h.props
    const mode = facts.mode
    return h.button
      .class(css.summary)
      .attr('type', 'button')
      .attr('role', 'menuitem')
      .attr('data-model-menu-pane', 'agent-team')
      .attr('disabled', locked ? 'true' : undefined)
      .on('click', () => {
        if (locked) return undefined
        openPane({ key: 'agent-team', title: t('command.title') })
        return undefined
      })
      .children(
        h.span.class(css.summaryLabel).children(t('command.title')),
        h.span.class(css.state).children(t(mode.enabled ? 'mode.on' : 'mode.off')),
        IconChevronRightOutlineRegular(h, { props: { className: css.chevron } }),
      )
  },
})

/**
 * Present the explanation and persisted Team switch for a root Session.
 * @returns the Team settings content when its projection is available.
 */
export const TeamModePane = Html.component({
  name: 'TeamModePane',
  props: componentProps<TeamModePaneProps>(),
  model: Schema.Struct({ pending: Schema.Boolean }),
  message: UiSchema.TaggedEnum({
    Toggle: { enabled: Schema.Boolean },
    Settled: { failure: Schema.NullOr(Schema.String) },
  }),
  reads: { facts: { owner: PaneRead, select: (_model, props) => props } },
}).make({
  init: () => ({ pending: false }),
  update: ($, message: TeamModeMessage) => {
    const { selectTeamMode, reportFailure, t } = $.props
    if (message._tag === 'Settled') {
      if (message.failure !== null && message.failure !== undefined) {
        reportFailure(t('mode.failed', { message: message.failure }))
      }
      return $.evolve({ pending: () => false })
    }
    if ($.props.locked ||  $.model.pending) return $.model
    const Select = Command.make(
      'agent-team/select',
      { args: { enabled: Schema.Boolean }, mode: 'switch' as const },
      ({ enabled }) => Effect.match(
        Effect.tryPromise({ try: () => selectTeamMode(enabled), catch: cause => cause }),
        {
          onFailure: (cause): TeamModeMessage => ({
            _tag: 'Settled',
            failure: cause instanceof Error ? cause.message : String(cause),
          }),
          onSuccess: (failure): TeamModeMessage => ({ _tag: 'Settled', failure }),
        },
      ),
    )
    return $.evolve({ pending: () => true }).run(Select.make({ enabled:  message.enabled }))
  },
  view: (h, model) => {
    const { facts } = h.reads
    if (facts.child || facts.mode === undefined) return h.el('span').attr('style', 'display: contents')
    const { locked, dismiss, requestDisableConfirmation, t } = h.props
    const mode = facts.mode
    const modelSelection = facts.modelSelection
    const pending =  model.pending
    const descriptionId = h.id('agent-team-mode-description')
    return h.div.class(css.pane).children(
      h.div.class(css.row).children(
        h.span.class(css.label).children(t('mode.label')),
        Switch(h, {
          className: css.toggle ?? '',
          checked: mode.enabled,
          disabled: locked || pending || modelSelection === undefined,
          label: t('mode.label'),
          autoFocus: true,
          describedBy: descriptionId,
        }).on('click', () => {
          if (locked || pending || modelSelection === undefined) return undefined
          if (mode.enabled && modelSelection.lastUsed !== null) {
            dismiss()
            requestDisableConfirmation()
            return undefined
          }
          return { _tag: 'Toggle', enabled: !mode.enabled }
        }),
      ),
      h.p.id(descriptionId).class(css.description).children(t('mode.description')),
    )
  },
})
