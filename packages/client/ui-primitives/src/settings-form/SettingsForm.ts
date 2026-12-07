/**
 * One plugin's settings form as its page on the Plugins page shows it: the
 * read-only notice when the deployment stores settings read-only, the
 * plugin's controls, and the save that writes every staged edit. The page
 * draws the plugin's title and one-liner itself.
 *
 * Only a save writes. Leaving the page drops every staged edit, so the form
 * discards on unmount and offers no discard control. A form whose namespace
 * the Host stopped serving says so in place of its controls rather than
 * showing fields nothing would accept.
 */

import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { SettingsFormShell } from './form-model.ts'
import { settingsFormFrame, type SettingsFormLabelsEffect } from './view.ts'
import { componentProps } from '../props.ts'

/** The copy the form frame renders, from the owning plugin's dictionary. */
export type SettingsFormLabels = SettingsFormLabelsEffect

/** Form chrome shared by every settings page; the plugin's controls are the `content` slot. */
export interface SettingsFormProps {
  /** The frame's copy. */
  labels: SettingsFormLabels
  /** The form state: availability, writability, and what a save would do. */
  state: SettingsFormShell
  /** Write every staged edit. */
  onSave: () => void
  /** Drop every staged edit; the form calls it when it leaves the page. */
  onDiscard: () => void
}

/**
 * Render one plugin's settings form.
 * The `content` slot carries the plugin's controls between the read-only
 * notice and the footer.
 */
export const SettingsForm = Html.component({
  name: 'SettingsForm',
  props: componentProps<SettingsFormProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  slots: ['content'],
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => settingsFormFrame(h, {
    labels: h.props.labels,
    state: h.props.state,
    onSave: h.props.onSave,
    discard: h.props.onDiscard,
    children: h.slots.content,
  }),
})
