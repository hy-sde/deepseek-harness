/**
 * Effect UI port of the General Settings developer-tools row: the switch that
 * toggles shared developer-tool visibility, with the busy and failure states
 * the React peer keeps in local state. Same DOM shape as the React
 * {@link ./DeveloperToolsRow.tsx | DeveloperToolsRow} class-for-class so both
 * engines render identically.
 *
 * `enabled` arrives through the plain-data `enabled` prop (the owner projects
 * the {@link ObservableSnapshot} the React hook reads) and the write goes
 * through the owner's `setEnabled` callback. The component holds the busy and
 * failed display state as its model: `Toggle` enters busy and reports an
 * `EnableRequested` event; the owner performs the write and answers with
 * `SaveDone` or `SaveFailed`, mirroring the React promise catch/finally.
 * Locale copy arrives through the `t` reader prop.
 *
 * Interop contract: the React row stays registered on the
 * `settings.general.item` slot for the dual-runtime period; Effect trees
 * (M6+ wiring) mount this component with the same face.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { SwitchEffect } from '@deepseek-ai/dsh-client-ui-primitives/src/Switch.component.ts'
import styles from './DeveloperToolsRow.module.css'

/** Locale reader over the General Settings dictionary keys. */
export type GeneralRowRead = (key: string) => string

/** The write face the row's owner binds, mirroring {@link DeveloperToolsRowInjected}. */
export interface DeveloperToolsRowEffectFace {
  readonly setEnabled: (enabled: boolean) => Promise<void>
}

/** Props the Effect mount binds for the developer-tools row. */
export interface DeveloperToolsRowEffectProps {
  readonly enabled: boolean
  readonly face: DeveloperToolsRowEffectFace
  readonly t: GeneralRowRead
}

/** Messages the row's controls report. */
export type DeveloperToolsRowEffectMessage =
  | { readonly _tag: 'Toggle'; readonly next: boolean }
  | { readonly _tag: 'SaveDone' }
  | { readonly _tag: 'SaveFailed' }

/** Events the row reports to its owner, mirroring the React onChange writer. */
export type DeveloperToolsRowEffectEvent =
  | { readonly _tag: 'EnableRequested'; readonly next: boolean }

export const DeveloperToolsRowEffect = Html.component({
  name: 'DeveloperToolsRow',
  model: Schema.Struct({ busy: Schema.Boolean, failed: Schema.Boolean }),
  message: Schema.Struct({
    _tag: Schema.Literals(['Toggle', 'SaveDone', 'SaveFailed']),
    next: Schema.optional(Schema.Boolean),
  }),
  props: Schema.Struct({
    enabled: Schema.Boolean,
    face: Schema.Unknown,
    t: Schema.Unknown,
  }),
  events: Schema.Struct({
    _tag: Schema.Literals(['EnableRequested']),
    next: Schema.optional(Schema.Boolean),
  }),
}).make({
  init: () => ({ busy: false, failed: false }),
  update: ($, message) => {
    if (message._tag === 'Toggle') {
      return $.set({ busy: true, failed: false }).emit({ _tag: 'EnableRequested', next: message.next })
    }
    if (message._tag === 'SaveFailed') return $.set({ busy: false, failed: true })
    return $.set({ busy: false, failed: false })
  },
  view: (h, model) => {
    const enabled = h.props.enabled
    const t = h.props.t as GeneralRowRead
    return h.div.class(styles.row).children(
      h.div.children(
        h.div.class(styles.title).children(t('developerTools.title')),
        h.div.class(styles.description).children(t('developerTools.description')),
        model.failed && h.div.attr('role', 'alert').children(t('developerTools.error')),
      ),
      SwitchEffect(h, {
        key: 'developer-tools-switch',
        props: {
          checked: enabled,
          disabled: model.busy,
          label: t('developerTools.title'),
        },
        onEmit: event => ({ _tag: 'Toggle', next: event.checked }),
      }),
    )
  },
})
