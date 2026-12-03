import { Effect, Schema } from 'effect'
import { Command, Component } from '@effect/ui'
import { Html } from '@effect/ui/html'

/**
 * Effect twin of {@link ./DocumentTitle.tsx | DocumentTitle} for the M6
 * close-out: same title contract, modeled as a component.
 *
 * The React twin derives the session title from the session and panel stores
 * through framework hooks and writes `document.title` in a `useEffect`. An
 * Effect component cannot host those hooks, so the resolved title arrives as a
 * prop (the owner-side wiring subscribes the same stores) and the twin owns
 * only the side effect: writing `document.title` and restoring the product
 * title when the mount goes away.
 *
 * The write happens in `update` via {@link writeTitle}, a fire-and-forget
 * Command, so the DOM mutation is an explicit message-driven side effect
 * instead of a render read. The view renders an empty span — a headless
 * component cannot mount as a root, and the mount itself carries no head
 * ownership (the renderer mounts with `head: false`), which keeps the twin
 * additive beside the React twin until the close-out flip.
 */
export interface DocumentTitleEffectProps {
  /** Resolved session title; `undefined` when no main-panel session is retained. */
  readonly title?: string | undefined
  /** Product title shown when no session title applies. */
  readonly productTitle: string
}

export type DocumentTitleEffectMessage =
  | { readonly _tag: 'SetTitle'; readonly title: string | undefined; readonly productTitle: string }
  | { readonly _tag: 'RestoreProductTitle'; readonly productTitle: string }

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
    const next =
      message._tag === 'SetTitle'
        ? message.title === undefined
          ? message.productTitle
          : `${message.title} — ${message.productTitle}`
        : message.productTitle
    return $.set({ applied: message._tag === 'SetTitle' ? next : undefined }).run(writeTitle(next))
  },
  view: h => h.span.attr('class', '').children(),
})
