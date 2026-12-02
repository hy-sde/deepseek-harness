/**
 * Effect UI port of the General Settings current-version row: the installed
 * release label. Same DOM shape as the React
 * {@link ./CurrentVersionRow.tsx | CurrentVersionRow} class-for-class so both
 * engines render identically.
 *
 * The version arrives through the `version` prop so the twin stays a pure
 * render of owner data — the React peer reads the build-embedded
 * `process.env.DSH_CLIENT_VERSION` and omits the row when it is undefined;
 * the Effect owner applies the same gate when binding props. Locale copy
 * arrives through the `t` reader prop.
 *
 * Interop contract: the React row stays registered on the
 * `settings.general.item` slot for the dual-runtime period; Effect trees
 * (M6+ wiring) mount this component with the same face.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import styles from './CurrentVersionRow.module.css'

/** Locale reader over the General Settings dictionary keys. */
export type GeneralRowRead = (key: string, params?: Record<string, unknown>) => string

/** Props the Effect mount binds for the current-version row. */
export interface GeneralVersionRowEffectProps {
  /** Embedded release version; `undefined` renders nothing. */
  readonly version: string | undefined
  readonly t: GeneralRowRead
}

export const GeneralVersionRowEffect = Html.component({
  name: 'GeneralVersionRow',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    version: Schema.optional(Schema.Unknown),
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, _message) => $.model,
  view: (h, _model) => {
    const version = h.props.version as string | undefined
    const t = h.props.t as GeneralRowRead
    if (version === undefined) return h.el('span', '')
    return h.div.class(styles.row).children(t('general.currentVersion', { version }))
  },
})
