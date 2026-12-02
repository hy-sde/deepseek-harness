/**
 * Effect UI port of the Subagent settings page: recursion depth and active
 * Subagent limits plus the model-selection seat. Same DOM shape as the React
 * {@link ./SubagentCard.tsx | SubagentCard} class-for-class so both engines
 * render identically.
 *
 * State and actions arrive through plain-data props: `limits` is the
 * {@link SubagentLimitsCardState} projection, `models` the
 * {@link SubagentModelSelectionCardState} projection the React peer reads
 * through its bound hooks, and `actions` is the {@link SubagentCardFace}
 * write face. The component holds no model of its own; every press
 * translates into a call the owner's actions object performs, and the owner
 * re-renders with the new state props. Locale copy arrives through the `t`
 * reader prop.
 *
 * Interop contract: the React SubagentCard stays registered on the
 * `plugins.item` slot for the dual-runtime period; Effect trees (M6+ wiring)
 * mount this component with the same face. The React frame discards staged
 * edits on unmount; here the owner sends `Discard` when the page leaves —
 * the component has no unmount effect contract. Section heading ids are
 * fixed (`subagent-card-limits` / `subagent-card-models`) instead of the
 * React `useId` values, so the aria-labelledby pairing stays stable without
 * a stateful id generator.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import {
  settingsFormFrame, settingsValueField,
  type SettingsFormLabelsEffect,
} from '@deepseek-ai/dsh-client-ui-primitives/src/settings-form/view.ts'
import { SwitchEffect } from '@deepseek-ai/dsh-client-ui-primitives/src/Switch.component.ts'
import { formLabels } from './locales.ts'
import styles from './SubagentCard.module.css'
import fieldsStyles from './SubagentModelSelectionFields.module.css'
import type { SubagentLimitsCardState } from './subagent-limits-card-controller.ts'
import type { SubagentModelSelectionCardState } from './subagent-model-selection-card-controller.ts'

/** Locale reader over the page's dictionary keys. */
export type SubagentCardRead = (key: string) => string

/** The write face the card's owner binds, mirroring the controller faces. */
export interface SubagentCardEffectActions {
  readonly editLimit: (field: string, text: string) => void
  readonly resetLimit: (field: string) => void
  readonly toggleEnabled: () => void
  readonly toggleModel: (key: string) => void
  readonly retryCatalog: () => void
  readonly save: () => void
  readonly discard: () => void
}

/** Props the Effect mount binds for the Subagent page. */
export interface SubagentCardEffectProps {
  /** `'summary'` renders the one-liner; otherwise the settings form. */
  readonly view?: 'summary' | 'page'
  readonly limits: SubagentLimitsCardState
  readonly models: SubagentModelSelectionCardState
  readonly actions: SubagentCardEffectActions
  readonly t: SubagentCardRead
}

/** Messages the page's controls report. */
export type SubagentCardEffectMessage =
  | { readonly _tag: 'EditLimit'; readonly field: string; readonly text: string }
  | { readonly _tag: 'ResetLimit'; readonly field: string }
  | { readonly _tag: 'ToggleEnabled' }
  | { readonly _tag: 'ToggleModel'; readonly key: string }
  | { readonly _tag: 'RetryCatalog' }
  | { readonly _tag: 'Saved' }
  | { readonly _tag: 'Discarded' }

interface ModelCandidate {
  readonly key: string
  readonly provider: string
  readonly providerName: string
  readonly modelName: string
  readonly model: string
  readonly available: boolean
  readonly selected: boolean
}

interface ModelGroups {
  readonly availableGroups: Map<string, { providerName: string; candidates: ModelCandidate[] }>
  readonly unavailable: readonly ModelCandidate[]
}

/** Groups candidates by provider, mirroring the React fields component. */
const groupCandidates = (candidates: readonly ModelCandidate[]): ModelGroups => {
  const availableGroups = new Map<string, { providerName: string; candidates: ModelCandidate[] }>()
  const unavailable: ModelCandidate[] = []
  for (const candidate of candidates) {
    if (!candidate.available) {
      unavailable.push(candidate)
      continue
    }
    let group: { providerName: string; candidates: ModelCandidate[] } | undefined = availableGroups.get(candidate.provider)
    if (group === undefined) {
      group = { providerName: candidate.providerName, candidates: [] }
      availableGroups.set(candidate.provider, group)
    }
    group.candidates.push(candidate)
  }
  return { availableGroups, unavailable }
}

export const SubagentCardEffect = Html.component({
  name: 'SubagentCard',
  model: Schema.Struct({
    depthHelpOpen: Schema.optional(Schema.Boolean),
    capacityHelpOpen: Schema.optional(Schema.Boolean),
  }),
  message: Schema.Struct({
    _tag: Schema.Literals([
      'EditLimit', 'ResetLimit', 'ToggleEnabled', 'ToggleModel', 'ToggleHelp', 'RetryCatalog', 'Saved', 'Discarded',
    ]),
    field: Schema.optional(Schema.String),
    text: Schema.optional(Schema.String),
    key: Schema.optional(Schema.String),
  }),
  props: Schema.Struct({
    view: Schema.optional(Schema.Literals(['summary', 'page'])),
    limits: Schema.Unknown,
    models: Schema.Unknown,
    actions: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    const actions = $.props.actions as SubagentCardEffectActions
    if (message._tag === 'ToggleHelp') {
      return $.evolve(message.field === 'depth'
        ? { depthHelpOpen: $.model.depthHelpOpen !== true }
        : { capacityHelpOpen: $.model.capacityHelpOpen !== true })
    }
    if (message._tag === 'EditLimit') actions.editLimit(message.field as string, message.text as string)
    else if (message._tag === 'ResetLimit') actions.resetLimit(message.field as string)
    else if (message._tag === 'ToggleEnabled') actions.toggleEnabled()
    else if (message._tag === 'ToggleModel') actions.toggleModel(message.key as string)
    else if (message._tag === 'RetryCatalog') actions.retryCatalog()
    else if (message._tag === 'Saved') actions.save()
    else actions.discard()
    return $.model
  },
  view: (h, model) => {
    const limits = h.props.limits as SubagentLimitsCardState
    const models = h.props.models as SubagentModelSelectionCardState
    const actions = h.props.actions as SubagentCardEffectActions
    const t = h.props.t as SubagentCardRead
    if (h.props.view === 'summary') return h.el('p', t('subagentDescription'))
    const labels: SettingsFormLabelsEffect = formLabels(t)
    const disabled = !limits.writable || limits.saving

    const limitFields = h.div.class(styles.limits).children(
      h.div.class(styles.limit).children(
        settingsValueField(h, {
          key: 'depth',
          id: 'plugin-config-subagent-depth',
          label: t('subagentMaxDepth'),
          help: {
            label: t('subagentDepthHelpLabel'),
            content: (h: Html.H<never>) =>
              h.div.children([
                h.p.children(t('subagentDepthHelp')),
                h.table
                  .class(fieldsStyles.depthTable)
                  .attr('aria-label', t('subagentDepthHelpLabel'))
                  .children(h.tbody.children(h.tr.children(h.th.attr('scope', 'row').children('0'), h.td.children(t('subagentDepthZero'))), h.tr.children(h.th.attr('scope', 'row').children('1'), h.td.children(t('subagentDepthOne'))))),
                h.p.children(t('subagentDepthOverride')),
              ]),
          },
          helpOpen: model.depthHelpOpen === true,
          onToggleHelp: () => ({ _tag: 'ToggleHelp', field: 'depth' }),
          overriddenLabel: t('overridden'),
          resetLabel: t('reset'),
          invalidLabel: t('subagentDepthInvalid'),
          numeric: true,
          disabled,
          text: limits.maxDepth.text,
          overridden: limits.maxDepth.overridden,
          invalid: limits.maxDepth.invalid,
          onEdit: (text) => { actions.editLimit('maxDepth', text) },
          onReset: () => { actions.resetLimit('maxDepth') },
        }),
      ),
      h.div.class(styles.limit).children(
        settingsValueField(h, {
          key: 'capacity',
          id: 'plugin-config-subagent-capacity',
          label: t('subagentMaxActive'),
          help: {
            label: t('subagentCapacityHelpLabel'),
            content: (h: Html.H<never>) => h.div.children(h.p.children(t('subagentCapacityHelp'))),
          },
          helpOpen: model.capacityHelpOpen === true,
          onToggleHelp: () => ({ _tag: 'ToggleHelp', field: 'capacity' }),
          overriddenLabel: t('overridden'),
          resetLabel: t('reset'),
          invalidLabel: t('subagentCapacityInvalid'),
          numeric: true,
          disabled,
          text: limits.maxActiveSubagents.text,
          overridden: limits.maxActiveSubagents.overridden,
          invalid: limits.maxActiveSubagents.invalid,
          onEdit: (text) => { actions.editLimit('maxActiveSubagents', text) },
          onReset: () => { actions.resetLimit('maxActiveSubagents') },
        }),
      ),
    )

    const { availableGroups, unavailable } = groupCandidates(models.candidates)
    const candidateRow = (candidate: ModelCandidate) =>
      h.label
        .key(candidate.key)
        .class(fieldsStyles.model)
        .children(
          h.input
            .attr('type', 'checkbox')
            .prop('checked', candidate.selected)
            .prop('disabled', !models.writable || models.saving)
            .on('click', () => ({ _tag: 'ToggleModel', key: candidate.key })),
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
          h.div
            .key(provider)
            .class(fieldsStyles.modelGroup)
            .children(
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
      labels,
      state: {
        available: limits.available,
        writable: limits.writable,
        dirty: limits.dirty,
        invalid: limits.invalid,
        saving: limits.saving,
        failed: limits.failed,
      },
      onSave: () => { actions.save() },
      children: [
        limits.available && h.section
          .class(styles.section)
          .attr('aria-labelledby', 'subagent-card-limits')
          .children(
            h.h3.class(styles.heading).attr('id', 'subagent-card-limits').children(t('subagentLimitsTitle')),
            limitFields,
          ),
        models.available && h.section
          .class(styles.section)
          .attr('aria-labelledby', 'subagent-card-models')
          .children(
            h.h3.class(styles.heading).attr('id', 'subagent-card-models').children(t('subagentModelSelectionTitle')),
            h.div.class(fieldsStyles.permission).children(
              h.div.class(fieldsStyles.toggleRow).children(
                h.span.class(fieldsStyles.toggleLabel).children(t('subagentModelSelectionToggle')),
                SwitchEffect(h, {
                  key: 'model-toggle',
                  props: {
                    checked: models.enabled,
                    label: t('subagentModelSelectionToggle'),
                    disabled: !models.writable || models.saving,
                  },
                  onEmit: () => ({ _tag: 'ToggleEnabled' }),
                }),
              ),
              h.p.class(fieldsStyles.hint).children(models.enabled ? t('subagentModelSelectionChoose') : t('subagentModelSelectionOff')),
              modelSections,
              models.conflicted && h.p.class(fieldsStyles.conflict).attr('role', 'status').children(t('subagentModelSelectionConflict')),
            ),
          ),
      ],
    })
  },
})
