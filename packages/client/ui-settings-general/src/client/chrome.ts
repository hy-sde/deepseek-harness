/**
 * Shell chrome content registered into the shell's trigger/header seats: the
 * trigger row icon + label and the panel title text.
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps, IconSettingsOutlineMedium } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import css from './chrome.module.css'

/** Trigger content props: the sidebar column state + the standard locale seat. */
export type TriggerContentProps = ComposedProps<'settings.trigger', string, never, undefined, object, never, 'settings'>

/** Header content props: the standard locale seat only. */
export type HeaderContentProps = ComposedProps<'settings.header', string, never, undefined, object, never, 'settings'>

/**
 * Render the trigger row content (icon; label only in the wide column).
 * @param h - the owning view helper.
 * @returns the trigger content fragment.
 */
export const TriggerContent = Html.component({
  name: 'TriggerContent', props: componentProps<TriggerContentProps>(), model: Schema.Null, message: Schema.Never,
}).make({
  init: () => null, update: $ => $.model,
  view: (h) => {
    const { wide, t } = h.props
    return h.span.style({ display: 'contents' }).children(
      IconSettingsOutlineMedium(h, { props: { size: wide ? 16 : 18 } }),
      wide && h.span.class(css.triggerLabel).children(t('trigger')),
    )
  },
})

/**
 * Render the panel title text.
 * @param h - the owning view helper.
 * @returns the title text.
 */
export const HeaderContent = Html.component({
  name: 'HeaderContent', props: componentProps<HeaderContentProps>(), model: Schema.Null, message: Schema.Never,
}).make({
  init: () => null, update: $ => $.model,
  view: h => h.span.style({ display: 'contents' }).children(h.props.t('title')),
})

/** Close-button label text props: the standard locale seat only. */
export type CloseLabelProps = ComposedProps<'settings.close', string, never, undefined, object, never, 'settings'>

/**
 * Render the close button's visually-hidden label text.
 * @param h - the owning view helper.
 * @returns the label text.
 */
export const CloseLabel = Html.component({
  name: 'CloseLabel', props: componentProps<CloseLabelProps>(), model: Schema.Null, message: Schema.Never,
}).make({
  init: () => null, update: $ => $.model,
  view: h => h.span.style({ display: 'contents' }).children(h.props.t('close')),
})
