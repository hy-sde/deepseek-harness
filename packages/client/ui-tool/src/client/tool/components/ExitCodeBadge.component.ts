/**
 * Effect UI port of ExitCodeBadge: a neutral capsule carrying the failure dot
 * and a localized exit status, with the same DOM as the React
 * {@link ./ExitCodeBadge.tsx | ExitCodeBadge} — one `span` with the shared
 * `Tag` capsule classes plus the package-local position classes.
 *
 * Interop contract: the React badge stays on the React tool-row path; this
 * twin serves Effect-mounted tool trees (M5+ waves). The React badge renders
 * through Tag (single text child); the Effect Html children face takes a node
 * list, so this twin restates the capsule span directly while importing the
 * shared Tag capsule classes — the DOM output is identical.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import tagCss from '@deepseek-ai/dsh-client-ui-primitives/src/Tag.module.css'
import css from './ExitCodeBadge.module.css'

/** Props: the localized exit code or terminating signal label. */
export interface ExitCodeBadgeEffectProps {
  readonly label: string
}

/** Props schema for the badge: one localized label. */
export const ExitCodeBadgeEffectPropsSchema = Schema.Struct({
  label: Schema.String,
})

export const ExitCodeBadgeEffect = Html.component({
  name: 'ExitCodeBadge',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: ExitCodeBadgeEffectPropsSchema,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h =>
    h.span
      .class(tagCss.tag, css.badge)
      .attr('data-tone', 'neutral')
      .children(h.span.class(css.dot).attr('aria-hidden', 'true'), h.props.label),
})
