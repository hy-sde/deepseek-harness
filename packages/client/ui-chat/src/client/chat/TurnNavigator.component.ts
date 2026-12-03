/**
 * Effect UI port of the turn rail, mirroring the React
 * {@link ./TurnNavigator.tsx | TurnNavigator}: the vertical rail of turn marks
 * with hover/focus previews and navigation dispatch.
 *
 * Differences from React (documented for M6): the React component virtualizes
 * the rail with `@tanstack/react-virtual`, owns a follow-active-mark scroll
 * effect, and exposes an imperative handle (`activateTurn` / `scrollToTurn`).
 * This twin renders every mark plainly (windowing is deferred to the
 * close-out wave), keeps the hover/focus preview state as component-local
 * model state, and reports navigation through the `Navigate` event — the
 * owner owns scrolling.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import css from './TurnNavigator.module.css'
import type { TurnRailItem } from './turn-rail-items.ts'

/** Locale reader face passed down from the mount-path props. */
type Translate = (key: string, values?: Record<string, unknown>) => string

/** Props the Effect mount binds for the turn rail. */
export interface TurnNavigatorEffectProps {
  /** Merged rail ladder (loaded window + host outline), ascending by turn. */
  readonly items: readonly TurnRailItem[]
  /** Turn currently being streamed (null when idle). */
  readonly activeTurn: number | null
  /** Turn waiting on a history page (null when none). */
  readonly busyTurn: number | null
  /** Locale reader. */
  readonly t: Translate
}

/** Fixed pitch between neighbouring marks, matching the React rail. */
const TURN_MARK_SPACING_PX = 10
/** Top inset of the mark ladder inside the rail, matching the React rail. */
const TURN_MARK_INSET_PX = 6

/** DOM-driven updates the rail's handlers send. */
export type TurnNavigatorEffectMessage =
  | { readonly _tag: 'Preview'; readonly turn: number | null }
  | { readonly _tag: 'Navigate'; readonly item: TurnRailItem }

/** Events the rail reports to its owner. */
export type TurnNavigatorEffectEvent =
  | { readonly _tag: 'Navigate'; readonly item: TurnRailItem }

export const TurnNavigatorEffect = Html.component({
  name: 'TurnNavigator',
  model: Schema.Struct({ previewTurn: Schema.NullOr(Schema.Number) }),
  message: Schema.Union([
    Schema.Struct({ _tag: Schema.Literal('Preview'), turn: Schema.NullOr(Schema.Number) }),
    Schema.Struct({ _tag: Schema.Literal('Navigate'), item: Schema.Unknown }),
  ]),
  events: Schema.Struct({ _tag: Schema.Literal('Navigate'), item: Schema.Unknown }),
  props: Schema.Struct({
    items: Schema.Array(Schema.Unknown),
    activeTurn: Schema.Unknown,
    busyTurn: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({ previewTurn: null }),
  update: ($, message) => {
    if (message._tag === 'Navigate') {
      return $.emit({ _tag: 'Navigate', item: message.item })
    }
    return $.set({ previewTurn: message.turn })
  },
  view: (h, model) => {
    const props = h.props as TurnNavigatorEffectProps
    const { items, activeTurn, busyTurn, t } = props
    if (items.length < 2) return h.span.attr('class', '')
    const previewTurn = (model.previewTurn as number | null | undefined) ?? null
    const marks = items.map((item, index) => {
      const unloaded = item.anchor.kind === 'unloaded'
      const previewed = item.turn === previewTurn
      return h.button
        .key(`turn-${item.turn}`)
        .class(
          [
            css.mark,
            unloaded ? css.markUnloaded : undefined,
            item.turn === activeTurn ? css.markActive : previewed ? css.markPreview : undefined,
            item.turn === busyTurn ? css.markBusy : undefined,
          ]
            .filter((value): value is string => value !== undefined)
            .join(' '),
        )
        .attr('data-index', String(index))
        .attr('aria-label', unloaded ? t('chat.turnNavigation.jumpLoad', { turn: item.turn }) : t('chat.turnNavigation.jump', { turn: item.turn }))
        .attr('aria-current', item.turn === activeTurn ? 'true' : undefined)
        .attr('aria-busy', item.turn === busyTurn ? 'true' : undefined)
        .attr('aria-describedby', previewed ? 'turn-navigator-preview' : undefined)
        .on('click', { _tag: 'Navigate', item })
        .on('pointermove', { _tag: 'Preview', turn: item.turn })
        .on('focus', { _tag: 'Preview', turn: item.turn })
        .on('blur', { _tag: 'Preview', turn: null })
        .children('')
    })
    const preview = items.find(item => item.turn === previewTurn)
    // The preview is a sibling of the scroller under the frame (React parity):
    // the scroller clips overflow, so a nested tooltip would never be visible.
    // Marks render at a fixed pitch, so the hovered mark's center offset is
    // index * spacing + inset from the marks origin.
    const previewIndex = preview === undefined ? undefined : items.indexOf(preview)
    const previewTooltip = preview === undefined || previewIndex === undefined
      ? undefined
      : h.div
        .key('preview')
        .id('turn-navigator-preview')
        .class(css.preview)
        .attr('role', 'tooltip')
        .style({
          '--turn-preview-center': `${String(previewIndex * TURN_MARK_SPACING_PX + TURN_MARK_INSET_PX)}px`,
        })
        .children(
          h.div.class(css.previewPrompt).children(
            preview.prompt === '' ? t('chat.turnNavigation.turn', { turn: preview.turn }) : preview.prompt,
          ),
          preview.response === '' ? undefined : h.div.class(css.previewResponse).children(preview.response),
        )
    return h.div
      .class(css.slot)
      .children(
        h.nav
          .class(css.frame)
          .attr('aria-label', t('chat.turnNavigation.label'))
          .on('pointerleave', { _tag: 'Preview', turn: null })
          .children(
            h.div.class(css.scroller).children(h.div.class(css.marks).children(...marks)),
            previewTooltip,
          ),
      )
  },
})
