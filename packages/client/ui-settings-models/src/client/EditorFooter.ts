/** The action row every provider card ends with: dismiss on the left, commit on the right. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { en } from './locales.ts'
import styles from './ModelsSection.module.css'

/** Props of {@link EditorFooter}. */
export interface EditorFooterProps<Msg = never> {
  t: (key: keyof typeof en) => string
  busy: boolean
  submitDisabled: boolean
  submitLabelKey: keyof typeof en
  submitBusyLabelKey: keyof typeof en
  cancelLabelKey?: keyof typeof en
  onCancel: () => Msg | undefined
  onSubmit: () => Msg | undefined
}

/**
 * Render one provider card's action row.
 * @param h - the owning view helper.
 * @param props - the labels, commit gating, and handlers the owning card supplies.
 * @returns the cancel/commit row.
 */
export function EditorFooter<Msg>(h: Html.H<Msg>, props: EditorFooterProps<Msg>): View.Content<Msg> {
  return h.div.class(styles['editorActions']).children(
    h.button.attr('type', 'button').class(styles['secondaryButton']).prop('disabled', props.busy)
      .on('click', () => props.onCancel())
      .children(props.t(props.cancelLabelKey ?? 'cancel')),
    h.button.attr('type', 'button').class(styles['primaryButton']).prop('disabled', props.submitDisabled)
      .on('click', () => props.onSubmit())
      .children(props.busy ? props.t(props.submitBusyLabelKey) : props.t(props.submitLabelKey)),
  )
}
