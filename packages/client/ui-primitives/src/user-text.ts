/** Inline text and reference presentation; business rules supply resolved JSON data and actions. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { ReferenceIconRegular, type ReferenceIconKind } from './ReferenceIcon.ts'
import css from './user-text.module.css'
import markdownCss from './markdown/MarkdownText.module.css'

/** Plain text follows the wrapping and typography of its host. */
export interface UserTextRunProps {
  readonly text: string
}

/**
 * Build an uninterpreted inline text run.
 * @param h - The owning component's native HTML helper.
 * @param props - Text retained verbatim from the caller's document.
 * @returns One inline run without Markdown or reference recognition.
 */
export function UserTextRun<Msg>(h: Html.H<Msg>, props: UserTextRunProps): View.Content<Msg> {
  const { text } = props
  return h.span.class(css.plainRun).children(text)
}

/** Presentation selected by a reference renderer, independent of its matching grammar. */
export interface ReferenceChipProps {
  readonly appearance: ReferenceIconKind | 'skill' | 'command'
  readonly label: string
  readonly title: string
  /** Absent for display-only references and previews. */
  readonly onActivate?: (() => void) | undefined
}

/**
 * Build a reference label or its explicitly supplied activation action.
 * Text selection and repeated pointer clicks do not activate the reference.
 *
 * Activation is a click handler rather than a mount: an element takes one
 * mount, and owners decorate a reference button with a context-menu trigger,
 * so keeping activation off the mount leaves that seat available.
 * @param h - The owning component's native HTML helper.
 * @param props - Resolved visual fields and optional action from the owning renderer.
 * @returns An inline label, or a keyboard-accessible button when activation is supplied.
 */
export function ReferenceChip<Msg>(h: Html.H<Msg>, props: ReferenceChipProps): View.Content<Msg> {
  const { appearance, label, title, onActivate } = props
  const slash = appearance === 'skill' || appearance === 'command'
  const className = slash ? [css.refChip, css.slashChip].filter(Boolean).join(' ') : css.refChip
  const contents = [
    !slash ? ReferenceIconRegular(h, { props: { kind: appearance, size: 16, className: css.refIcon } }) : false,
    label,
  ] as const
  if (onActivate === undefined) {
    return h.span.class(className).attr('title', title).attr('data-ref-chip', appearance).children(...contents)
  }
  return h.button.class(className, markdownCss.fileMention).attr('type', 'button')
    .attr('title', title).attr('data-ref-chip', appearance)
    .on('click', () => {
      const event = window.event
      const detail = event instanceof MouseEvent ? event.detail : 0
      if (detail > 1 || (detail !== 0 && window.getSelection()?.isCollapsed === false)) return undefined
      onActivate()
      return undefined
    })
    .children(...contents)
}
