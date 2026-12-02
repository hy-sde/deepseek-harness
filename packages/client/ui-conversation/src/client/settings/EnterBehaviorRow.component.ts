/**
 * Effect UI port of the busy-Enter preference row: same DOM shape as the React
 * {@link ./EnterBehaviorRow.tsx | EnterBehaviorRow} — `.row` label column plus a
 * `.selector` pill opening a `role=menu` list — with the preference bound as a
 * plain `behavior` prop instead of a store hook.
 *
 * Differences from React (documented for M6): the React row opens the shared
 * {@link ./node_modules/@deepseek-ai/dsh-client-ui-primitives | Menu} primitive
 * (portal + hover search + keyboard walk). No Effect twin of that primitive
 * exists yet, so this twin restates the open list inline — an absolutely
 * positioned `role=menu` list under the same `.selector` anchor with Escape to
 * close — and drops the portal/anchored-positioning layer. Outside clicks and
 * the full keyboard walk stay with the React twin until an Effect Menu lands.
 * The store hook arrives as a prop read by the owner; the write face stays a
 * callback prop (`onSelect`), so every consumer dispatch point keeps firing.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { BusyEnterBehavior } from '../contract/composer-submission.ts'
import type { ConversationKey } from '../locales.ts'
import css from './EnterBehaviorRow.module.css'

/** Locale reader over the conversation dictionary keys. */
export type EnterBehaviorRowEffectRead = (key: ConversationKey) => string

/** Props the Effect mount binds for the busy-Enter row. */
export interface EnterBehaviorRowEffectProps {
  /** Current persisted preference, projected by the owner. */
  readonly behavior: BusyEnterBehavior
  /** Change the busy-state plain-Enter behavior. */
  readonly onSelect: (behavior: BusyEnterBehavior) => void
  /** Locale reader. */
  readonly t: EnterBehaviorRowEffectRead
}

/** Messages the row's controls report. */
export type EnterBehaviorRowEffectMessage =
  | { readonly _tag: 'ToggleOpen' }
  | { readonly _tag: 'Close' }
  | { readonly _tag: 'Select'; readonly behavior: BusyEnterBehavior }

const OPTIONS: readonly BusyEnterBehavior[] = ['queue', 'steer']

const OPTION_LABEL_KEY: Record<BusyEnterBehavior, ConversationKey> = {
  queue: 'settings.enter.queue',
  steer: 'settings.enter.steer',
}

/** Chevron glyph rendered through the shared icon sprite. */
const CHEVRON_ID = 'dsw-icon-chevron-down-outline-regular'

/** Escape key message, shared by the keydown handler and the menu-item path. */
const CLOSE: EnterBehaviorRowEffectMessage = { _tag: 'Close' }

export const EnterBehaviorRowEffect = Html.component({
  name: 'EnterBehaviorRow',
  model: Schema.Struct({
    open: Schema.optional(Schema.Boolean),
  }),
  message: Schema.Struct({
    _tag: Schema.Literals(['ToggleOpen', 'Close', 'Select']),
    behavior: Schema.optional(Schema.Literals(['queue', 'steer'])),
  }),
  props: Schema.Struct({
    behavior: Schema.Literals(['queue', 'steer']),
    onSelect: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'ToggleOpen') return $.evolve({ open: $.model.open !== true })
    if (message._tag === 'Close') return $.set({ open: false })
    ;($.props.onSelect as (behavior: BusyEnterBehavior) => void)(message.behavior as BusyEnterBehavior)
    return $.set({ open: false })
  },
  view: (h, model) => {
    const behavior = h.props.behavior
    const t = h.props.t as EnterBehaviorRowEffectRead
    const open = model.open === true
    return h.div
      .class(css.row)
      .children(
        h.div
          .class(css.rowText)
          .children(
            h.div.class(css.title).children(t('settings.enter.title')),
            h.div.class(css.desc).children(t('settings.enter.description')),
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
                t(OPTION_LABEL_KEY[behavior]),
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
                .attr('aria-label', t('settings.enter.title'))
                .on('keydown', (event: { key: string }) => {
                  if (event.key === 'Escape') return CLOSE
                })
                .children(
                  OPTIONS.map(id =>
                    h.button
                      .key(id)
                      .class(css.option)
                      .attr('type', 'button')
                      .attr('role', 'menuitem')
                      .attr('aria-checked', id === behavior ? 'true' : 'false')
                      .on('click', () => ({ _tag: 'Select', behavior: id }))
                      .children(t(OPTION_LABEL_KEY[id])),
                  ),
                ),
          ),
      )
  },
})
