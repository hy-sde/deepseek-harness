/**
 * Effect twin of {@link ../ExpandButton.tsx | ExpandButton}: the way into a
 * hidden panel, in the conversation header's corner seat.
 *
 * The React twin reads the shared per-session store and the shortcut catalog
 * through framework hooks; the twin receives the resolved facts as props.
 * The React twin wraps its button in a Tooltip portal — that stays
 * React-owned until close-out, so the twin renders the bare button with the
 * same label, shortcut, and disabled faces (documented deviation).
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { expandCss, panelLeftGlyph } from './shared.ts'

/** The button's resolved faces. */
export interface ExpandButtonEffectProps {
  readonly sessionId: string
  readonly expanded: boolean
  readonly onMobile: boolean
  readonly setExpanded: (expanded: boolean) => void
  readonly labels: { readonly expand: string; readonly expandAria: string }
  readonly shortcut: { readonly aria: string | undefined } | undefined
}

/** Hidden on desktop while the panel shows; renders nothing there, a disabled-expansion button otherwise. */
export const ExpandButtonEffect = Html.component({
  name: 'ExpandButtonEffect',
  props: Schema.Struct({
    sessionId: Schema.String,
    expanded: Schema.Boolean,
    onMobile: Schema.Boolean,
    setExpanded: Schema.Unknown,
    labels: Schema.Unknown,
    shortcut: Schema.Unknown,
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($, _message) => $.model,
  view: (h, _model) => {
    const props = h.props as unknown as ExpandButtonEffectProps
    const setExpanded = props.setExpanded
    const labels = props.labels
    if (props.expanded && !props.onMobile) return h.span
    return h.button
      .attr('type', 'button')
      .class(props.expanded ? `${expandCss.button} ${expandCss.expanded}` : expandCss.button)
      .attr('disabled', props.expanded ? 'disabled' : undefined)
      .attr('aria-label', labels.expandAria)
      .attr('aria-keyshortcuts', props.shortcut?.aria ?? undefined)
      .attr('data-sidebar-right-expand', '')
      .on('click', () => { setExpanded(true) })
      .children(panelLeftGlyph(h, expandCss.icon) as never)
  },
})
