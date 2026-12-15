/** Shared 24px process row: tertiary text and icons, secondary on hover. */
import { Component, Mount } from '@effect/ui'
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Effect } from 'effect'
import { IconChevronDownOutlineRegular, IconChevronUpOutlineRegular } from './icons/index.ts'
import { TextShimmer } from './TextShimmer.ts'
import { ariaExpandedAttr } from './aria.ts'
import css from './DisclosureRow.module.css'

/** Visual content, controlled state, and interaction policy of one disclosure row. */
export interface DisclosureRowProps<Msg = never, R = never> {
  title: string
  open: boolean
  expandable: boolean
  /** Return the parent's disclosure message, or nothing when the press is ignored. */
  onToggle: () => Msg | undefined
  /** Leading content, already built or built from the caller's `h`. */
  icon?: View.Content<Msg, R> | ((h: Html.H<Msg>) => View.Content<Msg, R>) | undefined
  /** Animate the complete header while its owning operation is running. */
  running?: boolean | undefined
  /** Makes the title row the disclosure target; with an accessory, it shrinks to its content width. */
  expandOnRowClick?: boolean | undefined
  /** Replaces the collapsed icon with a chevron while the row is hovered. */
  previewChevron?: boolean | undefined
  /** Keeps `collapsedContent` inline while open. */
  keepContentWhenOpen?: boolean | undefined
  collapsedContent?: View.Input<Msg, R> | undefined
  /** Independent action beside the title, outside the disclosure target and shimmer. */
  headerAccessory?: View.Input<Msg, R> | undefined
  className?: string | undefined
  rowClassName?: string | undefined
  /** Stable per-instance prefix for the chevron component keys when several rows share one view. */
  chevronKey?: string | undefined
  /** Sizing class for the header text area, beside the leading icon. */
  contentClassName?: string | undefined
  /** Layout class shared by the header text and its decorative copy. */
  contentLayoutClassName?: string | undefined
  leadingClassName?: string | undefined
  chevronClassName?: string | undefined
  titleClassName?: string | undefined
}

const SyncAccessory = Mount.make('DisclosureRow.Accessory', {}, (header: HTMLDivElement) =>
  Effect.scoped(Effect.gen(function*() {
    const sync = (): void => {
      if (header.children.length > 1) header.setAttribute('data-has-accessory', '')
      else header.removeAttribute('data-has-accessory')
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(header, { childList: true })
    yield* Effect.addFinalizer(() => Effect.sync(() => { observer.disconnect() }))
    yield* Effect.never
  })).pipe(Effect.as(Component.noop)))

/**
 * Build one controlled disclosure header and its expanded content.
 * @param h - The owning component's native HTML helper.
 * @param props - Visual content, controlled state, and interaction policy.
 * @param children - The expanded body, rendered while `open`.
 * @returns The disclosure row.
 */
export function DisclosureRow<Msg, R = never>(
  h: Html.H<Msg>,
  props: DisclosureRowProps<Msg, R>,
  ...children: View.Children<Msg, R>
): View.Content<Msg, R> {
  const {
    title, open, expandable, onToggle, icon, running = false, expandOnRowClick = false,
    previewChevron = expandable, keepContentWhenOpen = false, collapsedContent, headerAccessory,
    className, rowClassName, contentClassName, contentLayoutClassName, leadingClassName,
    chevronClassName, titleClassName, chevronKey,
  } = props
  const rowExpands = expandable && expandOnRowClick
  const leadingContent = typeof icon === 'function' ? icon(h) : icon
  let leading
  if (open) {
    leading = IconChevronUpOutlineRegular(h, { ...chevronKey === undefined ? {} : { key: `${chevronKey}:open` }, props: { className: chevronClassName } })
  } else if (previewChevron) {
    leading = [
      h.span.class(css.iconIdle).children(leadingContent),
      IconChevronDownOutlineRegular(h, { ...chevronKey === undefined ? {} : { key: `${chevronKey}:closed` }, props: { className: [chevronClassName, css.chevronHover].filter(Boolean).join(' ') } }),
    ]
  } else {
    leading = leadingContent
  }
  // The row itself toggles when it expands, so only a nested control carries the state.
  const leadingButton = h.button.class(css.leading, leadingClassName ?? false).attr('type', 'button')
    .attr('aria-label', title).attr('aria-expanded', open ? 'true' : 'false')
    .on('click', () => onToggle())
    .children(leading)
  return h.div.class(css.root, className ?? false).attr('data-open', open ? '' : undefined).children(
    h.div.class(css.header).attr('data-disclosure-header', '').onMount(SyncAccessory()).children(
      h.div.class(css.row, rowClassName ?? false).attr('data-disclosure-row', '')
        .attr('data-expandable', rowExpands ? '' : undefined)
        .attr('role', rowExpands ? 'button' : undefined)
        .attr('tabindex', rowExpands ? '0' : undefined)
        .attr('aria-expanded', ariaExpandedAttr(rowExpands, open))
        .on('click', () => rowExpands ? onToggle() : undefined)
        .on('keydown', (event) => {
          if (!rowExpands || (event.key !== 'Enter' && event.key !== ' ')) return undefined
          return onToggle()
        })
        .children(
          expandable && !rowExpands
            ? leadingButton
            : h.span.class(css.leading, leadingClassName ?? false).children(leading),
          TextShimmer(h, { ...chevronKey === undefined ? {} : { key: `${chevronKey}:title` }, active: running, className: contentClassName, contentClassName: contentLayoutClassName },
            TextShimmer(h, { ...chevronKey === undefined ? {} : { key: `${chevronKey}:title-text` }, active: false, className: [css.title, titleClassName].filter(Boolean).join(' '), text: title }),
            keepContentWhenOpen || !open ? collapsedContent : false,
          ),
        ),
      headerAccessory,
    ),
    ...(open ? children : []),
  )
}
