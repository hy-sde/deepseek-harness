/** Shared compact presentation for draft and sent text quotes. */
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { componentProps } from './props.ts'
import { IconCloseOutlineRegular } from './icons/index.ts'
import { HoverCard } from './HoverCard.tsx'
import css from './QuotePreview.module.css'

function quoteMark<Msg>(h: Html.H<Msg>, className: string) {
  return h.svg.attr('width', '16').attr('height', '16').class(className).attr('viewBox', '0 0 16 16')
    .attr('fill', 'none').attr('aria-hidden', 'true')
    .children(
      h.g.attr('transform', 'translate(6.8 2.4)').children(
        h.path.attr('d', 'M2.8125 0.583008L3.2002 1.16602C2.43912 1.6713 1.88491 2.41238 1.60547 3.25684H2.98926V6.70605H0V4.52148C1.96593e-05 2.70313 0.9109 1.00575 2.42578 0L2.8125 0.583008Z').attr('fill', 'currentColor'),
        h.path.attr('d', 'M7.50781 0.583008L7.89551 1.16602C7.13443 1.6713 6.58022 2.41238 6.30078 3.25684H7.68457V6.70605H4.69531V4.52148C4.69533 2.70313 5.60621 1.00575 7.12109 0L7.50781 0.583008Z').attr('fill', 'currentColor'),
      ),
    )
}

/** Optional whole-quote removal control supplied by an editable owner. */
export interface QuotePreviewRemoval {
  /** Localized accessible name for the removal button. */
  readonly label: string
  /** Remove the complete owning quote node. */
  readonly onRemove: () => void
}

/** Owner-supplied readable form of a quote whose exact text is long structured content. */
export interface QuoteSummary {
  /** Short inline label shown before `body` in place of the exact text; assistive technology reads `title` and `detail` instead. */
  readonly label: string
  /** First popover line, such as a file path; also the label's accessible text. */
  readonly title: string
  /** Secondary popover line, such as a line range. */
  readonly detail?: string | undefined
  /** Main text, such as a user's comment, shown inline after `label` and in full in the popover. */
  readonly body: string
}

/** Presentation inputs for one compact quote excerpt. */
export interface QuotePreviewProps {
  /** Exact selected text rendered inline and exposed in a popover while clipped, unless `summary` replaces it. */
  readonly text: string
  /** Readable replacement for `text`: its label renders inline and its popover opens on every hover. */
  readonly summary?: QuoteSummary | undefined
  /** Composer-only removal action; omit for inert sent quotes. */
  readonly removal?: QuotePreviewRemoval | undefined
}

const Message = UiSchema.TaggedEnum({ Measured: { truncated: Schema.Boolean } })


const RemoveQuote = Mount.make('QuotePreview.Remove', {
  args: { onRemove: componentProps<() => void>() },
}, (node, initial, changes) => Effect.scoped(Effect.gen(function*() {
  const button = node as HTMLButtonElement
  let current = initial
  const pointerdown = (event: Event): void => { event.preventDefault(); event.stopPropagation() }
  const keydown = (event: Event): void => { event.stopPropagation() }
  const click = (event: Event): void => {
    event.preventDefault()
    event.stopPropagation()
    current.onRemove()
  }
  button.addEventListener('pointerdown', pointerdown)
  button.addEventListener('keydown', keydown)
  button.addEventListener('click', click)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    button.removeEventListener('pointerdown', pointerdown)
    button.removeEventListener('keydown', keydown)
    button.removeEventListener('click', click)
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next }))
  return Component.noop
})))

const MeasureClip = Mount.makeStream('QuotePreview.Measure', { args: { text: Schema.String } }, (source: HTMLSpanElement, _initial, changes) =>
  Stream.callback<typeof Message.Type>(queue => Effect.scoped(Effect.gen(function*() {
    let observer: ResizeObserver | undefined
    const measure = (): void => {
      Queue.offerUnsafe(queue, Message.Measured({ truncated: source.scrollWidth > source.clientWidth }))
    }
    measure()
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure)
      observer.observe(source)
    }
    yield* Effect.addFinalizer(() => Effect.sync(() => { observer?.disconnect() }))
    yield* Stream.runForEach(changes, () => Effect.sync(measure)).pipe(Effect.forkScoped)
    yield* Effect.never
  }))))

/**
 * Render one width-capped quote preview shared by editable drafts and sent messages.
 * Clipped excerpts open a content-sized, scrollable popover that fits within the viewport.
 * @param h - The owning component's native HTML helper.
 * @returns a non-navigating quote preview with a full-text popover only while clipped, or a summary popover.
 */
export const QuotePreview = Html.component({
  name: 'QuotePreview',
  props: componentProps<QuotePreviewProps>(),
  model: Schema.Struct({ truncated: Schema.Boolean }),
  message: Message,
}).make({
  init: () => ({ truncated: false }),
  update: ($, message) => $.model.truncated === message.truncated ? $.model : { truncated: message.truncated },
  view: (h, model) => {
    const { text, summary, removal } = h.props
    // The visible label stands in for the exact text, which assistive technology still reads in full.
    const accessibleTitle = (value: QuoteSummary): string =>
      value.detail === undefined ? value.title : `${value.title} ${value.detail}`
    const source = summary === undefined
      ? text
      : [
        h.span.attr('aria-hidden', 'true').children(summary.label),
        h.span.class(css.visuallyHidden).children(accessibleTitle(summary)),
        ' ',
        h.span.class(css.inlineBody).children(summary.body),
      ]
    const detailLine = summary !== undefined && summary.detail !== undefined
      ? h.span.class(css.summaryDetail).children(summary.detail)
      : false
    const preview = h.span.class(css.quote).attr('data-quote-preview', '')
      .attr('data-removable', removal === undefined ? undefined : '')
      .children(
        removal === undefined
          ? h.span.class(css.marker).attr('aria-hidden', 'true').children(quoteMark(h, css.quoteMark ?? ''))
          : h.button.class(css.remove).attr('type', 'button').attr('aria-label', removal.label)
            .onMount(RemoveQuote({ onRemove: removal.onRemove }))
            .children(quoteMark(h, css.quoteMark ?? ''), IconCloseOutlineRegular(h, { props: { size: 12, className: css.closeMark } })),
        h.span.class(css.source).attr('data-quote-preview-text', '')
          .onMount(MeasureClip({ text }))
          .children(source),
      )
    const popover = summary === undefined
      ? h.div.class(css.popoverText).attr('data-quote-popover', '').attr('aria-hidden', 'true').children(text)
      : h.div.class(css.summary).attr('data-quote-popover', '').attr('aria-hidden', 'true').children(
        h.span.class(css.summaryTitle).children(summary.title),
        detailLine,
        h.span.class(css.summaryBody).children(summary.body),
      )
    return HoverCard(h, {
      props: {
        inline: true,
        grouped: true,
        fitContent: true,
        openDelayMs: 0,
        disabled: summary === undefined && !model.truncated,
      },
      view: card => h.span.style({ display: 'contents' }).children(
        card.trigger(preview),
        card.open ? card.popup(h.div).children(popover) : null,
      ),
    })
  },
})
