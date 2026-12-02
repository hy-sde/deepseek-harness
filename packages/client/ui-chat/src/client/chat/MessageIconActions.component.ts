/**
 * Effect UI port of the shared copy/branch/clock IconActions row, mirroring
 * the React {@link ./MessageIconActions.tsx | MessageIconActions}.
 *
 * Differences from React (documented for M6): the React row wraps each action
 * in the shared {@link @deepseek-ai/dsh-client-ui-primitives!Tooltip | Tooltip}
 * primitive and reads `useClipboardCopy` / `useCalendarDay` / `useId`; no
 * Effect twins exist yet, so this twin renders the bare action buttons
 * (tooltip labels stay in the locale surface via `aria-label`), resolves the
 * calendar day through a plain prop, and reports `Copy` / `Branch` messages
 * for the owner to dispatch (the owner supplies the write-to-clipboard and
 * fork faces, mirroring the React hook faces). Slot-rendered `extraActions`
 * and the Turn-usage `usageAction` arrive as pre-rendered elements and seat
 * exactly where React seats them: between the copy and branch controls, and
 * inside the end-clock cluster. The React row clears its copied state after
 * one second through `useClipboardCopy`; no Effect timer seam exists yet, so
 * this twin keeps the copied state until the owner re-renders with changed
 * props (M6 deviation).
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { formatMessageClock } from './message-chrome.ts'
import css from './MessageIconActions.module.css'

const COPY_ICON_ID = 'dsw-icon-copy-outline-regular'
const CHECK_ICON_ID = 'dsw-icon-check-outline-regular'
const BRANCH_ICON_ID = 'dsw-icon-branch-outline-regular'

/** Props the Effect mount binds for the actions row. */
export interface MessageIconActionsEffectProps {
  /** Plain text the copy action writes. */
  readonly text: string
  /** Unix epoch ms for the clock label; omitted for transient messages. */
  readonly time?: number | undefined
  /** Clock before icons (user) or after (assistant). */
  readonly clock: 'start' | 'end'
  /** Fork the session at this message; omission hides the branch action. */
  readonly onBranch?: (() => void) | undefined
  /** The message is not a completed transcript tail, so branch stays visible but unavailable. */
  readonly branchUnavailable?: boolean | undefined
  /** Parent layout class composed onto the actions row. */
  readonly className?: string | undefined
  /** Slot-rendered actions seated between the copy and branch controls. */
  readonly extraActions?: View.Input<never, never> | undefined
  /** Turn-usage pill seated inside the end-clock cluster. */
  readonly usageAction?: View.Input<never, never> | undefined
  /** Today's local calendar day number for the clock label. */
  readonly day?: number | undefined
  /** Write the copy text; owner face for the React `useClipboardCopy` hook. */
  readonly writeCopy?: ((text: string) => void) | undefined
  /** The owning view's locale seat, passed down as a plain prop. */
  readonly t: (key: string, values?: Record<string, unknown>) => string
}

/** Messages the row's controls report. */
export type MessageIconActionsEffectMessage =
  | { readonly _tag: 'Copy' }
  | { readonly _tag: 'Branch' }

export const MessageIconActionsEffect = Html.component({
  name: 'MessageIconActions',
  model: Schema.Struct({ copied: Schema.optional(Schema.Boolean) }),
  message: Schema.Struct({ _tag: Schema.Literals(['Copy', 'Branch']) }),
  props: Schema.Struct({
    text: Schema.String,
    time: Schema.optional(Schema.Number),
    clock: Schema.Literals(['start', 'end']),
    onBranch: Schema.Unknown,
    branchUnavailable: Schema.optional(Schema.Boolean),
    className: Schema.optional(Schema.String),
    extraActions: Schema.optional(Schema.Unknown),
    usageAction: Schema.optional(Schema.Unknown),
    day: Schema.optional(Schema.Number),
    writeCopy: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'Copy') return $.evolve({ copied: true })
    return $.model
  },
  view: (h, model) => {
    const props = h.props as unknown as MessageIconActionsEffectProps
    const t = props.t
    const time = props.time
    const clock = props.clock
    const onBranch = props.onBranch as (() => void) | undefined
    const branchUnavailable = props.branchUnavailable === true
    const copied = model.copied === true
    const clockEl = time === undefined
      ? undefined
      : h.span.class(clock === 'start' ? css.timeStart : css.timeEnd).children(formatMessageClock(time, t, props.day))
    const copyLabel = copied ? t('copied') : t('copy')
    const copyIconId = copied ? CHECK_ICON_ID : COPY_ICON_ID
    return h.div
      .class(props.className === undefined ? css.actions : `${css.actions} ${props.className}`)
      .attr('data-clock', clock)
      .children(
        clock === 'start' ? clockEl : undefined,
        h.button
          .class(css.action)
          .attr('type', 'button')
          .attr('aria-label', copyLabel)
          .attr('title', copyLabel)
          .on('click', () => {
            props.writeCopy?.(props.text)
            return { _tag: 'Copy' }
          })
          .children(
            h.svg
              .attr('data-icon', copyIconId)
              .attr('aria-hidden', 'true')
              .attr('width', '14')
              .attr('height', '14')
              .children(h.use.attr('href', `#${copyIconId}`)),
          ),
        h.props.extraActions === undefined ? undefined : h.props.extraActions as MessageIconActionsEffectProps['extraActions'],
        onBranch !== undefined
          ? h.button
            .class(css.action)
            .attr('type', 'button')
            // Native disabled buttons do not deliver the hover/focus events a
            // Tooltip needs, so the React twin keeps the button enabled with
            // aria-disabled; the twin keeps that shape.
            .attr('aria-label', t('message.branch'))
            .attr('aria-disabled', branchUnavailable ? 'true' : undefined)
            .attr('aria-describedby', branchUnavailable ? 'message-icon-actions-branch-reason' : undefined)
            .attr('data-unavailable', branchUnavailable ? 'true' : undefined)
            .on('click', () => {
              if (branchUnavailable) return undefined
              onBranch()
              return { _tag: 'Branch' }
            })
            .children(
              h.svg
                .attr('data-icon', BRANCH_ICON_ID)
                .attr('aria-hidden', 'true')
                .attr('width', '14')
                .attr('height', '14')
                .children(h.use.attr('href', `#${BRANCH_ICON_ID}`)),
            )
          : undefined,
        onBranch !== undefined && branchUnavailable
          ? h.span
            .attr('id', 'message-icon-actions-branch-reason')
            .class(css.visuallyHidden)
            .children(t('message.branchUnavailable'))
          : undefined,
        clock === 'end'
          ? h.span.class(css.endInfo).children(
            h.props.usageAction === undefined ? undefined : h.props.usageAction as MessageIconActionsEffectProps['usageAction'],
            clockEl,
          )
          : h.props.usageAction === undefined ? undefined : h.props.usageAction as MessageIconActionsEffectProps['usageAction'],
      )
  },
})
