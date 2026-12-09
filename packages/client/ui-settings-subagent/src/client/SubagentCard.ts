/** One settings card for Subagent delegation limits and model authorization. */

// Type-only: the settings shell's SlotMap merge (the 'settings.section' entry).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { Component, Mount } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, settingsFormFrame, settingsValueField, Switch,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import { formLabels } from './locales.ts'
import { subagentCardShell, type SubagentCardFace } from './subagent-card-controller.ts'
import type { SubagentLimitsCardState } from './subagent-limits-card-controller.ts'
import type {
  SubagentModelCandidate, SubagentModelSelectionCardState,
} from './subagent-model-selection-card-controller.ts'
import css from './SubagentCard.module.css'
import fieldsStyles from './SubagentModelSelectionFields.module.css'
import limitsStyles from './SubagentLimitsFields.module.css'

/** Framework-derived props for the shared Subagent settings card. */
export type SubagentCardProps = ComposedProps<'settings.section', string, never, undefined, SubagentCardFace, never, 'settings.subagent'>

const LimitsState = atomRead('SubagentCard.limits', (state: SubagentLimitsCardState) => state)
const ModelsState = atomRead('SubagentCard.models', (state: SubagentModelSelectionCardState) => state)

/** The page's staged edits leave with it: closing the page drops every draft. */
const DiscardOnLeave = Mount.make('SubagentCard.discardOnLeave', {
  args: Schema.Struct({
    discard: Schema.declare<() => void>((value): value is () => void => typeof value === 'function'),
  }),
}, (_element, initial, changes) => Effect.gen(function*() {
  let current = initial
  yield* Effect.addFinalizer(() => Effect.sync(() => { current.discard() }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next }))
  return Component.noop
}))

const CardMessage = Schema.Struct({
  _tag: Schema.Literals(['ToggleHelp', 'EditLimit', 'ResetLimit', 'ToggleEnabled', 'ToggleModel', 'RetryCatalog']),
  field: Schema.optional(Schema.String),
  text: Schema.optional(Schema.String),
  key: Schema.optional(Schema.String),
})

interface ModelGroups {
  readonly availableGroups: Map<string, { providerName: string; candidates: readonly SubagentModelCandidate[] }>
  readonly unavailable: readonly SubagentModelCandidate[]
}

/** Group candidates by provider, with unavailable routes in their own group. */
function groupCandidates(candidates: readonly SubagentModelCandidate[]): ModelGroups {
  const availableGroups = new Map<string, { providerName: string; candidates: SubagentModelCandidate[] }>()
  const unavailable: SubagentModelCandidate[] = []
  for (const candidate of candidates) {
    if (!candidate.available) {
      unavailable.push(candidate)
      continue
    }
    let group = availableGroups.get(candidate.provider)
    if (group === undefined) {
      group = { providerName: candidate.providerName, candidates: [] }
      availableGroups.set(candidate.provider, group)
    }
    group.candidates.push(candidate)
  }
  return { availableGroups, unavailable }
}

/**
 * Render the available Subagent settings with one configuration page and save footer.
 * @param h - the native view helper.
 * @param model - the help-region open state.
 * @returns The summary or the available settings form.
 */
export const SubagentCard = Html.component({
  name: 'SubagentCard',
  props: componentProps<SubagentCardProps>(),
  model: Schema.Struct({ depthHelpOpen: Schema.Boolean, capacityHelpOpen: Schema.Boolean }),
  message: CardMessage,
  reads: {
    limits: { owner: LimitsState, select: (_model, props) => props.sources.subagentLimitsCard },
    models: { owner: ModelsState, select: (_model, props) => props.sources.subagentModelSelectionCard },
  },
}).make({
  init: () => ({ depthHelpOpen: false, capacityHelpOpen: false }),
  update: ($, message) => {
    if (message._tag === 'ToggleHelp') {
      return message.field === 'depth'
        ? $.evolve({ depthHelpOpen: !$.model.depthHelpOpen })
        : $.evolve({ capacityHelpOpen: !$.model.capacityHelpOpen })
    }
    if (message._tag === 'EditLimit') $.props.editLimit(message.field as string, message.text as string)
    else if (message._tag === 'ResetLimit') $.props.resetLimit(message.field as string)
    else if (message._tag === 'ToggleEnabled') $.props.toggleEnabled()
    else if (message._tag === 'ToggleModel') $.props.toggleModel(message.key as string)
    else if (message._tag === 'RetryCatalog') $.props.retryCatalog()
    return $.model
  },
  view: (h, model) => {
    const { t } = h.props
    const limits = h.reads.limits
    const models = h.reads.models
    if (h.props.view === 'summary') return h.span.children(t('subagentDescription'))
    const disabled = !limits.writable || limits.saving

    const limitFields = h.div.class(limitsStyles.limits).children(
      h.div.class(limitsStyles.limit).children(
        settingsValueField(h, {
          key: 'depth',
          id: 'plugin-config-subagent-depth',
          label: t('subagentMaxDepth'),
          help: {
            label: t('subagentDepthHelpLabel'),
            content: (help: Html.H<never>) => help.div.children(
              help.p.children(t('subagentDepthHelp')),
              help.table.class(limitsStyles.depthTable).attr('aria-label', t('subagentDepthHelpLabel')).children(
                help.tbody.children(
                  help.tr.children(help.th.attr('scope', 'row').children('0'), help.td.children(t('subagentDepthZero'))),
                  help.tr.children(help.th.attr('scope', 'row').children('1'), help.td.children(t('subagentDepthOne'))),
                ),
              ),
              help.p.children(t('subagentDepthOverride')),
            ),
          },
          helpOpen: model.depthHelpOpen,
          onToggleHelp: () => ({ _tag: 'ToggleHelp', field: 'depth' }),
          overriddenLabel: t('overridden'),
          resetLabel: t('reset'),
          invalidLabel: t('subagentDepthInvalid'),
          numeric: true,
          disabled,
          text: limits.maxDepth.text,
          overridden: limits.maxDepth.overridden,
          invalid: limits.maxDepth.invalid,
          onEdit: (text) => { h.props.editLimit('maxDepth', text) },
          onReset: () => { h.props.resetLimit('maxDepth') },
        }),
      ),
      h.div.class(limitsStyles.limit).children(
        settingsValueField(h, {
          key: 'capacity',
          id: 'plugin-config-subagent-capacity',
          label: t('subagentMaxActive'),
          help: {
            label: t('subagentCapacityHelpLabel'),
            content: (help: Html.H<never>) => help.div.children(help.p.children(t('subagentCapacityHelp'))),
          },
          helpOpen: model.capacityHelpOpen,
          onToggleHelp: () => ({ _tag: 'ToggleHelp', field: 'capacity' }),
          overriddenLabel: t('overridden'),
          resetLabel: t('reset'),
          invalidLabel: t('subagentCapacityInvalid'),
          numeric: true,
          disabled,
          text: limits.maxActiveSubagents.text,
          overridden: limits.maxActiveSubagents.overridden,
          invalid: limits.maxActiveSubagents.invalid,
          onEdit: (text) => { h.props.editLimit('maxActiveSubagents', text) },
          onReset: () => { h.props.resetLimit('maxActiveSubagents') },
        }),
      ),
    )

    const { availableGroups, unavailable } = groupCandidates(models.candidates)
    const candidateRow = (candidate: SubagentModelCandidate) =>
      h.label.key(candidate.key).class(fieldsStyles.model).children(
        h.input
          .attr('type', 'checkbox')
          .checked(candidate.selected)
          .prop('disabled', !models.writable || models.saving)
          .on('click', { _tag: 'ToggleModel', key: candidate.key }),
        h.span.children(
          h.span.class(fieldsStyles.modelName).children(candidate.modelName),
          h.span.class(fieldsStyles.route).children(`${candidate.providerName} · ${candidate.provider}/${candidate.model}`),
          !candidate.available && h.span.class(fieldsStyles.unavailable).children(t('subagentModelSelectionUnavailable')),
        ),
      )

    const modelSections = models.enabled && h.div.class(fieldsStyles.selection).children(
      models.catalogStatus === 'loading' &&
      h.p.class(fieldsStyles.notice).attr('role', 'status').children(t('subagentModelSelectionLoading')),
      models.catalogStatus === 'error' &&
      h.div.class(fieldsStyles.catalogError).attr('role', 'alert').children(
        h.span.children(t('subagentModelSelectionLoadFailed')),
        h.button
          .attr('type', 'button')
          .prop('disabled', models.saving)
          .on('click', { _tag: 'RetryCatalog' })
          .children(t('subagentModelSelectionRetry')),
      ),
      models.catalogPartial && h.p.class(fieldsStyles.notice).children(t('subagentModelSelectionPartial')),
      models.candidates.length > 0 &&
      h.fieldset.class(fieldsStyles.models).children(
        h.legend.children(t('subagentModelSelectionAllowed')),
        [...availableGroups].map(([provider, group]) =>
          h.div.key(provider).class(fieldsStyles.modelGroup).children(
            h.div.class(fieldsStyles.providerName).children(group.providerName),
            ...group.candidates.map(candidateRow),
          ),
        ),
        unavailable.length > 0 &&
        h.div.class(fieldsStyles.modelGroup).children(
          h.div.class(fieldsStyles.providerName).children(t('subagentModelSelectionUnavailableGroup')),
          ...unavailable.map(candidateRow),
        ),
      ),
      models.candidates.length === 0 && models.catalogStatus === 'ready' &&
      h.p.class(fieldsStyles.notice).children(t('subagentModelSelectionEmpty')),
      models.invalid && h.p.class(fieldsStyles.invalid).children(t('subagentModelSelectionRequired')),
    )

    return settingsFormFrame(h, {
      labels: formLabels(t),
      state: subagentCardShell(limits, models),
      onSave: () => { h.props.save() },
      children: [
        limits.available && h.section.class(css.section).attr('aria-labelledby', 'subagent-card-limits').children(
          h.h3.class(css.heading).attr('id', 'subagent-card-limits').children(t('subagentLimitsTitle')),
          limitFields,
        ),
        models.available && h.section.class(css.section).attr('aria-labelledby', 'subagent-card-models').children(
          h.h3.class(css.heading).attr('id', 'subagent-card-models').children(t('subagentModelSelectionTitle')),
          h.div.class(fieldsStyles.permission).children(
            h.div.class(fieldsStyles.toggleRow).children(
              h.span.class(fieldsStyles.toggleLabel).children(t('subagentModelSelectionToggle')),
              Switch(h, {
                checked: models.enabled,
                label: t('subagentModelSelectionToggle'),
                disabled: !models.writable || models.saving,
              }).on('click', { _tag: 'ToggleEnabled' }),
            ),
            h.p.class(fieldsStyles.hint).children(models.enabled ? t('subagentModelSelectionChoose') : t('subagentModelSelectionOff')),
            modelSections,
            models.conflicted && h.p.class(fieldsStyles.conflict).attr('role', 'status').children(t('subagentModelSelectionConflict')),
          ),
        ),
      ],
    }).onMount(DiscardOnLeave({ discard: () => { h.props.discard() } }))
  },
})
