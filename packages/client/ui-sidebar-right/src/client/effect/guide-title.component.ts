/**
 * Effect twin of {@link ../GuideTitle.tsx | GuideTitle}: a guide tab's title
 * seat, compass glyph beside the tab title.
 *
 * The React twin reads the tab through the `useTabInfo` hook context; the
 * twin receives the resolved title as a prop.
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { compassGlyph, guideCss } from './shared.ts'

/** The title seat's resolved faces. */
export interface GuideTitleEffectProps {
  readonly title: string
  readonly hookContext: unknown
}

/** A guide tab's title: compass glyph, then the tab title text. */
export const GuideTitleEffect = Html.component({
  name: 'GuideTitleEffect',
  props: Schema.Struct({
    title: Schema.String,
    hookContext: Schema.Unknown,
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($, _message) => $.model,
  view: (h, _model) => {
    const { title } = h.props as { readonly title: string }
    return h.span.children(
      compassGlyph(h, 16, guideCss.titleIcon) as never,
      title,
    )
  },
})
