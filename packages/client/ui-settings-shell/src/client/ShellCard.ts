/** The shell executor's settings page: the limits every command the agent runs is bound by. */

// Type-only: the settings shell's SlotMap merge (the 'settings.section' entry).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { Component, Mount } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead, type ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, settingsFormFrame, settingsValueField,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import { formLabels } from './locales.ts'
import type { ShellCardState } from './shell-card-controller.ts'

/** Registration-side form snapshot and the page's write face. */
export interface ShellCardInjected {
  /** The staged form projection, rebound through the framework source atoms. */
  sources: { shellCard: ObservableSnapshot<ShellCardState> }
  /** Stage one field's draft text. */
  edit: (field: string, text: string) => void
  /** Stage a clear so one field re-inherits the composition layer. */
  resetField: (field: string) => void
  /** Write every staged edit. */
  save: () => void
  /** Drop every staged edit. */
  discard: () => void
}

/** Props the renderer binds for the shell page. */
export type ShellCardProps = ComposedProps<'settings.section', string, never, undefined, ShellCardInjected, never, 'settings.shell'>

const ShellState = atomRead('ShellCard.state', (state: ShellCardState) => state)

/** The page's staged edits leave with it: closing the page drops every draft, as the React frame did on unmount. */
const DiscardOnLeave = Mount.make('ShellCard.discardOnLeave', {
  args: Schema.Struct({
    discard: Schema.declare<() => void>((value): value is () => void => typeof value === 'function'),
  }),
}, (_element, initial, changes) => Effect.gen(function*() {
  let current = initial
  yield* Effect.addFinalizer(() => Effect.sync(() => { current.discard() }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next }))
  return Component.noop
}))

export const ShellCard = Html.component({
  name: 'ShellCard',
  props: componentProps<ShellCardProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { state: { owner: ShellState, select: (_model, props) => props.sources.shellCard } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { t } = h.props
    const state = h.reads.state
    if (h.props.view === 'summary') return h.span.children(t('description'))
    const disabled = !state.writable
    return settingsFormFrame(h, {
      labels: formLabels(t),
      state,
      onSave: () => { h.props.save() },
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
          onEdit: (text) => { h.props.edit('timeoutMs', text) },
          onReset: () => { h.props.resetField('timeoutMs') },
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
          onEdit: (text) => { h.props.edit('maxOutputBytes', text) },
          onReset: () => { h.props.resetField('maxOutputBytes') },
        }),
      ],
    }).onMount(DiscardOnLeave({ discard: () => { h.props.discard() } }))
  },
})
