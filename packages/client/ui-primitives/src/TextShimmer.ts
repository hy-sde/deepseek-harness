/** Text activity animation shared by a row and its nested text fragments. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import css from './TextShimmer.module.css'

/** Text, activity, and owner styling supplied by the owning row. */
export interface TextShimmerProps {
  /**
   * Complete text to animate. Calls with rich inline content omit it and
   * pass nested fragments as children; those fragments receive `active`
   * explicitly because native composition has no implicit React context.
   */
  readonly text?: string | undefined
  /** Whether to animate this fragment and its decoration. */
  readonly active?: boolean | undefined
  readonly className?: string | undefined
  /** Layout class applied equally to the base and decorative content. */
  readonly contentClassName?: string | undefined
}

/**
 * Build text with one shared highlight while retaining selectable content.
 * The `text` form keeps a single copy of the text in the accessible tree and
 * emits its decoration through `data-shimmer-text`; rich children are
 * duplicated into an inert decoration. Keep icons outside; mark decorative
 * separators with `data-shimmer-decoration` so their background follows the
 * highlight.
 * @param h - The owning component's native HTML helper.
 * @param props - Text or active state, plus owner styling.
 * @param children - Rich inline content when `text` is absent.
 * @returns The shimmer root, decorated while active.
 */
export function TextShimmer<Msg, R = never>(
  h: Html.H<Msg>,
  props: TextShimmerProps,
  ...children: View.Input<Msg, R>[]
): View.Content<Msg, R> {
  const { text, active = false, className, contentClassName } = props
  const content = (decorative: boolean): View.Content<Msg, R> => {
    if (text === undefined) return h.span.class(css.text).children(...children)
    return h.span.class(css.text).children(
      decorative ? h.span.attr('data-shimmer-text', text).children('') : text,
    )
  }
  return h.span.class(css.root, className ?? false).attr('data-shimmer', active ? 'true' : undefined).children(
    h.span.class(css.content, contentClassName ?? false).children(content(false)),
    active
      ? h.span.class(css.decoration).attr('aria-hidden', 'true').attr('inert', '').children(
        h.span.class(css.sweep).children(
          h.span.class(css.content, css.highlight, contentClassName ?? false).children(content(true)),
        ),
      )
      : false,
  )
}
