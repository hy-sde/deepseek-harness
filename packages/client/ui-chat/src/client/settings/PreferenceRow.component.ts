/**
 * Effect UI port of the localized two-column selector shared by the Chat
 * preference rows: same `.row` layout and `.selector` pill as the React
 * {@link ./PreferenceRow.tsx | PreferenceRow}, with the open state in the
 * component model and the choice reported twice for the two mount shapes:
 * the `onSelect` prop fires (standalone mounts and owner-parity with React),
 * and a `Picked` event carries the id to a parent that mounts this row as a
 * child with `onEmit`.
 *
 * Differences from React (documented for M6): the React row opens the shared
 * Menu primitive (portal + hover search + keyboard walk + focus restore). No
 * Effect twin of that primitive exists yet, so this twin restates the open
 * list inline — an absolutely positioned `role=menu` list under the same
 * `.selector` anchor with Escape to close — and drops the portal/anchored
 * positioning layer. Outside clicks and the full keyboard walk stay with the
 * React twin until an Effect Menu lands.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import css from './PreferenceRow.module.css'

/** Messages the row reports: menu toggling and a completed choice. */
export type PreferenceRowEffectMessage =
  | { readonly _tag: 'ToggleOpen' }
  | { readonly _tag: 'Close' }
  | { readonly _tag: 'Select'; readonly id: string }

/** Props the Effect mount binds for one preference row. */
export interface PreferenceRowEffectProps {
  /** Localized row heading. */
  readonly title: string
  /** Localized row description. */
  readonly description: string
  /** Current selection id; the open list marks it `aria-checked`. */
  readonly value: string
  /** Localized label shown in the closed pill. */
  readonly selectedLabel: string
  /** Reports the completed choice; the owner publishes it through its own face. */
  readonly onSelect: (value: string) => void
  /** Choices with localized labels. */
  readonly options: readonly { readonly id: string; readonly label: string }[]
}

const CHEVRON_ID = 'dsw-icon-chevron-down-outline-regular'

/** Close intent reused by the Escape arm and item selection. */
const CLOSE: PreferenceRowEffectMessage = { _tag: 'Close' }

export const PreferenceRowEffect = Html.component({
  name: 'PreferenceRow',
  model: Schema.Struct({
    open: Schema.optional(Schema.Boolean),
  }),
  message: Schema.Struct({
    _tag: Schema.Literals(['ToggleOpen', 'Close', 'Select']),
    id: Schema.optional(Schema.String),
  }),
  events: Schema.Struct({
    _tag: Schema.Literals(['Picked']),
    id: Schema.optional(Schema.String),
  }),
  props: Schema.Struct({
    title: Schema.String,
    description: Schema.String,
    value: Schema.String,
    selectedLabel: Schema.String,
    options: Schema.Unknown,
    onSelect: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'ToggleOpen') return $.evolve({ open: $.model.open !== true })
    if (message._tag === 'Select') {
      ;($.props.onSelect as (id: string) => void)(message.id ?? '')
      return $.emit({ _tag: 'Picked', id: message.id }).set({ open: false })
    }
    return $.set({ open: false })
  },
  view: (h, model) => {
    const options = h.props.options as readonly { readonly id: string; readonly label: string }[]
    const open = model.open ?? false
    return h.div
      .class(css.row)
      .children(
        h.div
          .class(css.rowText)
          .children(
            h.div.class(css.title).children(h.props.title),
            h.div.class(css.desc).children(h.props.description),
          ),
        h.div
          .class(css.selectorWrap)
          .attr('data-open', String(open))
          .children(
            h.button
              .class(css.selector)
              .attr('type', 'button')
              .attr('aria-haspopup', 'menu')
              .attr('aria-expanded', open ? 'true' : 'false')
              .on('click', { _tag: 'ToggleOpen' })
              .children(
                h.props.selectedLabel,
                h.svg
                  .class(css.chevron)
                  .attr('data-icon', CHEVRON_ID)
                  .attr('aria-hidden', 'true')
                  .attr('width', '14')
                  .attr('height', '14')
                  .children(h.use.attr('href', `#${CHEVRON_ID}`)),
              ),
            !open
              ? undefined
              : h.div
                .class(css.list)
                .attr('role', 'menu')
                .attr('aria-label', h.props.title)
                .on('keydown', (event: { key: string }) => {
                  if (event.key === 'Escape') return CLOSE
                })
                .children(
                  options.map(option =>
                    h.button
                      .key(option.id)
                      .class(css.option)
                      .attr('type', 'button')
                      .attr('role', 'menuitem')
                      .attr('aria-checked', option.id === h.props.value ? 'true' : 'false')
                      .on('click', () => ({ _tag: 'Select', id: option.id }))
                      .children(option.label),
                  ),
                ),
          ),
      )
  },
})
