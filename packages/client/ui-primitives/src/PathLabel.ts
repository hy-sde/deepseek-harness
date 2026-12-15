/** A single-line file path whose trailing characters remain visible in narrow toolbars. */
import { Component, Mount } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { pathPartsOf } from '@deepseek-ai/dsh-util-workspace-path'
import css from './PathLabel.module.css'

/** The path to label and the placement class its owner supplies. */
export interface PathLabelProps {
  /** Complete path; the last segment is the primary filename. */
  readonly path: string
  /** Owner placement and sizing class. */
  readonly className?: string | undefined
}

const MeasurePath = Mount.make('PathLabel.Measure', { args: { path: Schema.String } }, (element: HTMLSpanElement, _initial, changes) =>
  Effect.scoped(Effect.gen(function*() {
    const text = element.firstElementChild as HTMLSpanElement
    const apply = (): void => {
      element.toggleAttribute('data-path-clipped', text.offsetWidth > element.clientWidth)
    }
    let observer: ResizeObserver | undefined
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        apply()
        if (typeof ResizeObserver === 'undefined') return
        observer = new ResizeObserver(apply)
        observer.observe(element)
        observer.observe(text)
      }),
      () => Effect.sync(() => { observer?.disconnect() }),
    )
    yield* Stream.runForEach(changes, () => Effect.sync(apply))
    return Component.noop
  })))

/**
 * Build a subdued directory prefix and primary filename with the complete path on hover.
 * Fitting text stays left-aligned; overflowing text clips and fades at its left edge.
 * @param h - The owning component's native HTML helper.
 * @param props - The path and optional placement class.
 * @returns The path label builder; native attributes may be chained on it.
 */
export function PathLabel<Msg>(h: Html.H<Msg>, props: PathLabelProps): Html.Element<Msg, never, Html.Events, HTMLSpanElement, 'span'> {
  const { path, className } = props
  const { directory, name } = pathPartsOf(path)
  return h.span.class(css.path, className ?? false).attr('title', path).attr('data-path-label', '')
    .onMount(MeasurePath({ path }))
    .children(
      h.span.class(css.text).children(
        directory !== '' ? h.span.class(css.directory).children(directory) : false,
        h.span.class(css.name).children(name),
      ),
    )
}
