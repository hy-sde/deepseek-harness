/** Selectable command text with keyboard access while horizontally overflowing. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import css from './CommandText.module.css'

/** Display text and owner-localized identification for a command scrollport. */
export interface CommandTextProps {
  /** Original command or formatted command arguments, without truncation. */
  text: string
  /** Accessible name while the text can scroll horizontally. */
  label: string
  /** Owner typography and positioning. */
  className?: string | undefined
}

const MeasureOverflow = Mount.make('CommandText.MeasureOverflow', {
  args: { text: Schema.String, label: Schema.String },
}, (element: HTMLSpanElement, _args, changes) => Effect.gen(function* () {
  let label = _args.label
  const measure = () => {
    const overflow = element.scrollWidth > element.clientWidth
    if (overflow) {
      element.setAttribute('tabindex', '0')
      element.setAttribute('role', 'group')
      element.setAttribute('aria-label', label)
    } else {
      element.removeAttribute('tabindex')
      element.removeAttribute('role')
      element.removeAttribute('aria-label')
    }
  }
  yield* Effect.acquireRelease(Effect.sync(() => {
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(element)
    const fonts = 'fonts' in element.ownerDocument ? element.ownerDocument.fonts : undefined
    fonts?.addEventListener('loadingdone', measure)
    return () => {
      observer?.disconnect()
      fonts?.removeEventListener('loadingdone', measure)
    }
  }), release => Effect.sync(release))
  yield* Stream.runForEach(changes, args => Effect.sync(() => { label = args.label; measure() }))
  return Component.noop
}))

/** Native horizontal text scrollport, named and focusable only while overflowing. */
export const CommandText = Html.component({
  name: 'CommandText',
  props: Schema.Struct({ text: Schema.String, label: Schema.String, className: Schema.optional(Schema.String) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.span.class(css.text, h.props.className ?? false).attr('data-command-text', '')
    .onMount(MeasureOverflow({ text: h.props.text, label: h.props.label })).children(h.props.text),
})
