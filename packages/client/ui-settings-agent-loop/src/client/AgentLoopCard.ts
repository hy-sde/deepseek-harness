/** The agent loop's settings page: how many tool calls one step may run at once. */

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
import type { AgentLoopCardState } from './agent-loop-card-controller.ts'

/** Registration-side form snapshot and the page's write face. */
export interface AgentLoopCardInjected {
  /** The staged form projection, rebound through the framework source atoms. */
  sources: { agentLoopCard: ObservableSnapshot<AgentLoopCardState> }
  /** Stage one field's draft text. */
  edit: (field: string, text: string) => void
  /** Stage a clear so one field re-inherits the composition layer. */
  resetField: (field: string) => void
  /** Write every staged edit. */
  save: () => void
  /** Drop every staged edit. */
  discard: () => void
}

/** Props the renderer binds for the agent-loop page. */
export type AgentLoopCardProps = ComposedProps<'settings.section', string, never, undefined, AgentLoopCardInjected, never, 'settings.agentLoop'>

const CardState = atomRead('AgentLoopCard.state', (state: AgentLoopCardState) => state)

/** The page's staged edits leave with it: closing the page drops every draft. */
const DiscardOnLeave = Mount.make('AgentLoopCard.discardOnLeave', {
  args: Schema.Struct({
    discard: Schema.declare<() => void>((value): value is () => void => typeof value === 'function'),
  }),
}, (_element, initial, changes) => Effect.gen(function*() {
  let current = initial
  yield* Effect.addFinalizer(() => Effect.sync(() => { current.discard() }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next }))
  return Component.noop
}))

export const AgentLoopCard = Html.component({
  name: 'AgentLoopCard',
  props: componentProps<AgentLoopCardProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { state: { owner: CardState, select: (_model, props) => props.sources.agentLoopCard } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { t } = h.props
    const state = h.reads.state
    if (h.props.view === 'summary') return h.span.children(t('description'))
    return settingsFormFrame(h, {
      labels: formLabels(t),
      state,
      onSave: () => { h.props.save() },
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
          onEdit: (text) => { h.props.edit('maxParallelToolCalls', text) },
          onReset: () => { h.props.resetField('maxParallelToolCalls') },
        }),
      ],
    }).onMount(DiscardOnLeave({ discard: () => { h.props.discard() } }))
  },
})
