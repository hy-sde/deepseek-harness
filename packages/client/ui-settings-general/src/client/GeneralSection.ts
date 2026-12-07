/** The General section: one column rendering feature-owned item contributions. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import css from './GeneralSection.module.css'

/** Full component props: section owner share plus item render share. */
export type GeneralSectionComponentProps = ComposedProps<
  'settings.section', string, 'settings.general.item', undefined, object, never, 'settings'
>

/**
 * Render the General section content column.
 * @param h - the owning view helper.
 * @returns the section element tree.
 */
export const GeneralSection = Html.component({
  name: 'GeneralSection', props: componentProps<GeneralSectionComponentProps>(), model: Schema.Null, message: Schema.Never,
}).make({
  init: () => null, update: $ => $.model,
  view: h => h.div.class(css.section).children(h.props.renderSlot(h, 'settings.general.item', {})),
})
