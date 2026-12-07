/** Installed release version in General Settings for Web and Desktop. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import css from './CurrentVersionRow.module.css'

/**
 * Render the version embedded by the client build; partial builds without metadata omit the row.
 * @param h - the owning view helper.
 * @returns the current release label, or nothing when build metadata is absent.
 */
export const CurrentVersionRow = Html.component({
  name: 'CurrentVersionRow',
  props: componentProps<ComposedProps<'settings.general.item', string, never, undefined, object, never, 'settings'>>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const version = process.env.DSH_CLIENT_VERSION
    if (version === undefined) return h.span.attr('hidden', '')
    return h.div.class(css.row).children(h.props.t('general.currentVersion', { version }))
  },
})
