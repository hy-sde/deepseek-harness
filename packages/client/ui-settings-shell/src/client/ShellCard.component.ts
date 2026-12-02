/**
 * Effect UI port of the shell executor's settings page: the per-command
 * timeout and output byte cap every agent command is bound by. Same DOM shape
 * as the React {@link ./ShellCard.tsx | ShellCard} class-for-class so both
 * engines render identically.
 *
 * State and actions arrive through plain-data props: `state` is the
 * {@link ShellCardState} projection the React peer reads through its bound
 * hook, and `actions` is the {@link ShellCardFace} write face. The component
 * holds no model of its own; every press translates into a call the owner's
 * actions object performs, and the owner re-renders with the new `state`
 * prop. Locale copy arrives through the `t` reader prop.
 *
 * Interop contract: the React ShellCard stays registered on the `plugins.item`
 * slot for the dual-runtime period; Effect trees (M6+ wiring) mount this
 * component with the same face. The React frame discards staged edits on
 * unmount; here the owner sends `Discard` when the page leaves — the
 * component has no unmount effect contract.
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
import type { ShellCardState } from './shell-card-controller.ts'

/** Locale reader over the page's dictionary keys. */
export type ShellCardRead = (key: string) => string

/** The write face the card's owner binds, mirroring {@link ShellCardState}. */
export interface ShellCardEffectActions {
  readonly edit: (field: string, text: string) => void
  readonly resetField: (field: string) => void
  readonly save: () => void
  readonly discard: () => void
}

/** Props the Effect mount binds for the shell page. */
export interface ShellCardEffectProps {
  /** `'summary'` renders the one-liner; otherwise the settings form. */
  readonly view?: 'summary' | 'page'
  readonly state: ShellCardState
  readonly actions: ShellCardEffectActions
  readonly t: ShellCardRead
}

/** Messages the page's controls report. */
export type ShellCardEffectMessage =
  | { readonly _tag: 'Edited'; readonly field: string; readonly text: string }
  | { readonly _tag: 'Reset'; readonly field: string }
  | { readonly _tag: 'Saved' }
  | { readonly _tag: 'Discarded' }

export const ShellCardEffect = Html.component({
  name: 'ShellCard',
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
    const actions = $.props.actions as ShellCardEffectActions
    if (message._tag === 'Edited') actions.edit(message.field as string, message.text as string)
    else if (message._tag === 'Reset') actions.resetField(message.field as string)
    else if (message._tag === 'Saved') actions.save()
    else actions.discard()
    return $.model
  },
  view: (h, _model) => {
    const state = h.props.state as ShellCardState
    const actions = h.props.actions as ShellCardEffectActions
    const t = h.props.t as ShellCardRead
    if (h.props.view === 'summary') return h.el('p', t('description'))
    const labels: SettingsFormLabelsEffect = formLabels(t)
    const disabled = !state.writable
    return settingsFormFrame(h, {
      labels,
      state,
      onSave: () => { actions.save() },
      children: [
        settingsValueField(h, {
          key: 'timeout',
          id: 'plugin-config-shell-timeout',
          label: t('timeoutMs'),
          hint: t('timeoutMsHint'),
          overriddenLabel: t('overridden'),
          resetLabel: t('reset'),
          invalidLabel: t('invalidNumber'),
          numeric: true,
          disabled,
          text: state.timeoutMs.text,
          overridden: state.timeoutMs.overridden,
          invalid: state.timeoutMs.invalid,
          onEdit: (text) => { actions.edit('timeoutMs', text) },
          onReset: () => { actions.resetField('timeoutMs') },
        }),
        settingsValueField(h, {
          key: 'output',
          id: 'plugin-config-shell-output',
          label: t('maxOutputBytes'),
          hint: t('maxOutputBytesHint'),
          overriddenLabel: t('overridden'),
          resetLabel: t('reset'),
          invalidLabel: t('invalidNumber'),
          numeric: true,
          disabled,
          text: state.maxOutputBytes.text,
          overridden: state.maxOutputBytes.overridden,
          invalid: state.maxOutputBytes.invalid,
          onEdit: (text) => { actions.edit('maxOutputBytes', text) },
          onReset: () => { actions.resetField('maxOutputBytes') },
        }),
      ],
    })
  },
})
