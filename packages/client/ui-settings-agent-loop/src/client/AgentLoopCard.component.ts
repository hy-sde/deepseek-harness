/**
 * Effect UI port of the agent-loop settings page: the parallel tool-call cap
 * one step may run. Same DOM shape as the React
 * {@link ./AgentLoopCard.tsx | AgentLoopCard} class-for-class so both engines
 * render identically.
 *
 * State and actions arrive through plain-data props: `state` is the
 * {@link AgentLoopCardState} projection the React peer reads through its bound
 * hook, and `actions` is the {@link AgentLoopCardFace} write face. The
 * component holds no model of its own; every press translates into a call the
 * owner's actions object performs, and the owner re-renders with the new
 * `state` prop. Locale copy arrives through the `t` reader prop.
 *
 * Interop contract: the React AgentLoopCard stays registered on the
 * `plugins.item` slot for the dual-runtime period; Effect trees (M6+ wiring)
 * mount this component with the same face. The React frame discards staged
 * edits on unmount; here the owner sends `Discard` when the page leaves —
 * the component has no unmount effect contract.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import {
  settingsFormFrame, settingsValueField,
  type SettingsFormLabelsEffect,
} from '@deepseek-ai/dsh-client-ui-primitives/src/settings-form/view.ts'
import { formLabels } from './locales.ts'
import type { AgentLoopCardState } from './agent-loop-card-controller.ts'

/** Locale reader over the page's dictionary keys. */
export type AgentLoopCardRead = (key: string) => string

/** The write face the card's owner binds, mirroring {@link AgentLoopCardState}. */
export interface AgentLoopCardEffectActions {
  readonly edit: (field: string, text: string) => void
  readonly resetField: (field: string) => void
  readonly save: () => void
  readonly discard: () => void
}

/** Props the Effect mount binds for the agent-loop page. */
export interface AgentLoopCardEffectProps {
  /** `'summary'` renders the one-liner; otherwise the settings form. */
  readonly view?: 'summary' | 'page'
  readonly state: AgentLoopCardState
  readonly actions: AgentLoopCardEffectActions
  readonly t: AgentLoopCardRead
}

/** Messages the page's controls report. */
export type AgentLoopCardEffectMessage =
  | { readonly _tag: 'Edited'; readonly field: string; readonly text: string }
  | { readonly _tag: 'Reset'; readonly field: string }
  | { readonly _tag: 'Saved' }
  | { readonly _tag: 'Discarded' }

export const AgentLoopCardEffect = Html.component({
  name: 'AgentLoopCard',
  model: Schema.Struct({}),
  message: Schema.Struct({
    _tag: Schema.Literals(['Edited', 'Reset', 'Saved', 'Discarded']),
    field: Schema.optional(Schema.String),
    text: Schema.optional(Schema.String),
  }),
  props: Schema.Struct({
    view: Schema.optional(Schema.Literals(['summary', 'page'])),
    state: Schema.Unknown,
    actions: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    const actions = $.props.actions as AgentLoopCardEffectActions
    if (message._tag === 'Edited') actions.edit(message.field as string, message.text as string)
    else if (message._tag === 'Reset') actions.resetField(message.field as string)
    else if (message._tag === 'Saved') actions.save()
    else actions.discard()
    return $.model
  },
  view: (h, _model) => {
    const state = h.props.state as AgentLoopCardState
    const actions = h.props.actions as AgentLoopCardEffectActions
    const t = h.props.t as AgentLoopCardRead
    if (h.props.view === 'summary') return h.el('p', t('description'))
    const labels: SettingsFormLabelsEffect = formLabels(t)
    return settingsFormFrame(h, {
      labels,
      state,
      onSave: () => { actions.save() },
      children: [
        settingsValueField(h, {
          key: 'parallel',
          id: 'plugin-config-agent-loop-parallel',
          label: t('maxParallel'),
          hint: t('maxParallelHint'),
          overriddenLabel: t('overridden'),
          resetLabel: t('reset'),
          invalidLabel: t('invalidNumber'),
          numeric: true,
          disabled: !state.writable,
          text: state.maxParallelToolCalls.text,
          overridden: state.maxParallelToolCalls.overridden,
          invalid: state.maxParallelToolCalls.invalid,
          onEdit: (text) => { actions.edit('maxParallelToolCalls', text) },
          onReset: () => { actions.resetField('maxParallelToolCalls') },
        }),
      ],
    })
  },
})
