import { Effect, Schema, Stream } from 'effect'
import { Command, Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'

/**
 * Effect twin of {@link ./DocumentTitle.tsx | DocumentTitle} for the M6
 * close-out: same title contract, modeled as a component.
 *
 * The React twin derives the session title from the session and panel stores
 * through framework hooks and writes `document.title` in a `useEffect` whose
 * cleanup restores the product title. An Effect component cannot host those
 * hooks, so the resolved title arrives as a prop (the owner-side wiring
 * subscribes the same stores) and the twin owns the side effect: writing
 * `document.title` in `update` through {@link writeTitle}, and restoring the
 * product title through {@link RestoreTitle}, an element mount on the span
 * whose release finalizer runs when the element leaves the DOM (the React
 * twin's effect-cleanup parity).
 *
 * The view renders an empty span because a headless component cannot mount
 * as a root, and the mount itself carries no head ownership (the renderer
 * mounts with `head: false`), which keeps the twin additive beside the React
 * twin until the close-out flip.
 */
export interface DocumentTitleEffectProps {
  /** Resolved session title; `undefined` when no main-panel session is retained. */
  readonly title?: string | undefined
  /** Product title shown when no session title applies. */
  readonly productTitle: string
}

/** Title updates the DocumentTitle twin writes to `document.title`. */
export type DocumentTitleEffectMessage =
  | { readonly _tag: 'SetTitle'; readonly title: string | undefined; readonly productTitle: string }
  | { readonly _tag: 'RestoreProductTitle'; readonly productTitle: string }

/** Title state the DocumentTitle twin currently applies. */
export interface DocumentTitleEffectModel {
  /** Title text currently applied to `document.title`; `undefined` when the product title is shown. */
  readonly applied: string | undefined
}

/**
 * Fire-and-forget write of `document.title`; the assignment matches the React
 * twin's effect, and `Component.noop` keeps the settled run silent.
 */
const writeTitle = (text: string) =>
  Command.make('WriteDocumentTitle', { args: { text: Schema.String } }, ({ text: value }) =>
    Effect.as(Effect.sync(() => { document.title = value }), Component.noop)).make({ text })

/**
 * Element mount on the twin's span: its scope releases when the span leaves
 * the DOM, and the release writes the product title back — the React twin's
 * effect-cleanup parity. A fiber tracked in the mount scope follows the
 * changes stream into a mutable holder (the renderer closes the scope
 * synchronously, so the reader must not suspend the closing fiber) so a
 * re-render that updates the args — for example a locale change of the
 * product title — restores the latest title, not the initial one.
 */
const RestoreTitle = Mount.make(
  'RestoreTitle',
  { args: { productTitle: Schema.String } },
  (_node, initial, changes) => {
    let latest = initial
    return Effect.as(
      Effect.acquireRelease(
        Effect.forkScoped(Stream.runForEach(changes, next => Effect.sync(() => { latest = next }))),
        () => Effect.sync(() => { document.title = latest.productTitle }),
      ),
      Component.noop,
    )
  })

/** Effect twin of DocumentTitle; renders an empty span, owns the title side effect. */
export const DocumentTitleEffect = Html.component({
  name: 'DocumentTitle',
  props: Schema.Struct({
    title: Schema.optional(Schema.String),
    productTitle: Schema.String,
  }),
  model: Schema.Struct({
    applied: Schema.optional(Schema.String),
  }),
  message: Schema.Union([
    Schema.Struct({ _tag: Schema.Literals(['SetTitle']), title: Schema.optional(Schema.String), productTitle: Schema.String }),
    Schema.Struct({ _tag: Schema.Literals(['RestoreProductTitle']), productTitle: Schema.String }),
  ]),
}).make({
  init: ($) => { const { productTitle, title } = $.props; return $.set({ applied: title === undefined ? productTitle : `${title} — ${productTitle}` }).run(writeTitle(title === undefined ? productTitle : `${title} — ${productTitle}`)) },
  update: ($, message) => {
    let next: string
    if (message._tag === 'SetTitle') {
      if (message.title === undefined) next = message.productTitle
      else next = `${message.title} — ${message.productTitle}`
    } else next = message.productTitle
    return $.set({ applied: message._tag === 'SetTitle' ? next : undefined }).run(writeTitle(next))
  },
  view: h =>
    h.span.attr('class', '').onMount(RestoreTitle({ productTitle: h.props.productTitle })).children(),
})
