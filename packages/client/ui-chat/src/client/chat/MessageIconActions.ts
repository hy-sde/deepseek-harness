/** Shared IconActions chrome for user and assistant messages: copy, optional branch wiring, and an optional date-aware clock. */
import { Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { Schema } from 'effect'
import {
  ClipboardCopy, IconBranchOutlineRegular, IconCheckOutlineRegular, IconCopyOutlineRegular, Tooltip,
  componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { formatMessageClock, startOfLocalDay } from './message-chrome.ts'
import { CalendarDayTick } from './timers.ts'
import type { ChatViewSlotProps } from '../contract/slots.ts'
import css from './MessageIconActions.module.css'

/** Locale reader passed down by the owning view. */
type Translate = ChatViewSlotProps['t']

/** Props the actions row binds. */
export interface MessageIconActionsProps {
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
  /** Slot-rendered actions owned by independent plugins, between the copy and branch controls. */
  readonly extraActions?: View.Input<never> | undefined
  /** Icon-row Turn-usage trigger seated at the end of the icon cluster. */
  readonly usageAction?: View.Input<never> | undefined
  /** The owning view's locale seat, passed down as a plain prop. */
  readonly t: Translate
}

/**
 * Copy / branch (/ clock) IconActions row shared by user and assistant chrome.
 */
export const MessageIconActions = Html.component({
  name: 'MessageIconActions',
  props: componentProps<MessageIconActionsProps>(),
  model: Schema.Struct({ day: Schema.Number }),
  message: Schema.Struct({ _tag: Schema.Literal('Day'), day: Schema.Number }),
}).make({
  init: () => ({ day: startOfLocalDay(Date.now()) }),
  update: ($, message) => $.set({ day: message.day }),
  view: (h, model) => {
    const props = h.props
    const t = props.t
    const clock = props.clock
    const branchUnavailable = props.branchUnavailable === true
    const reasonId = h.id('message-icon-actions-reason')
    const clockClass = clock === 'start' ? css.timeStart : css.timeEnd
    const clockEl = props.time === undefined
      ? undefined
      : h.span.class(clockClass)
        .onMount(CalendarDayTick({}).pipe(Mount.map((day: number) => ({ _tag: 'Day' as const, day }))))
        .children(formatMessageClock(props.time, t, model.day))
    const copyLabel = t('copy')
    const branchAction = (() => {
      if (props.onBranch === undefined) return undefined
      const branchLabel = branchUnavailable ? t('message.branchUnavailable') : t('message.branch')
      return Tooltip(h, {
        props: {
          label: branchLabel,
          side: 'bottom',
          openOnClick: branchUnavailable,
        },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(h.button
            .class(css.action)
            .attr('type', 'button')
            .attr('aria-label', t('message.branch'))
            .attr('aria-disabled', branchUnavailable ? 'true' : undefined)
            .attr('aria-describedby', branchUnavailable ? reasonId : undefined)
            .attr('data-unavailable', branchUnavailable ? 'true' : undefined)
            .on('click', () => {
              if (branchUnavailable) return undefined
              props.onBranch?.()
              return undefined
            }))
            .children(IconBranchOutlineRegular(h, { props: { size: 14 } })),
          tip.open ? tip.popup(h.span) : null,
        ),
      })
    })()
    return h.div
      .class(props.className === undefined ? css.actions : `${css.actions} ${props.className}`)
      .attr('data-clock', clock)
      .children(
        clock === 'start' ? clockEl : undefined,
        ClipboardCopy(h, {
          props: { text: props.text },
          view: ({ copied, trigger }) => {
            const label = copied ? t('copied') : copyLabel
            return Tooltip(h, {
              props: { label, side: 'bottom' },
              view: tip => h.span.style({ display: 'contents' }).children(
                trigger(h.button.class(css.action).attr('type', 'button').attr('aria-label', label))
                  .children(copied
                    ? IconCheckOutlineRegular(h, { props: { size: 14 } })
                    : IconCopyOutlineRegular(h, { props: { size: 14 } })),
                tip.open ? tip.popup(h.span) : null,
              ),
            })
          },
        }),
        props.extraActions,
        branchAction,
        props.onBranch !== undefined && branchUnavailable
          ? h.span.attr('id', reasonId).class(css.visuallyHidden).children(t('message.branchUnavailable'))
          : undefined,
        clock === 'end'
          ? h.span.class(css.endInfo).children(props.usageAction, clockEl)
          : props.usageAction,
      )
  },
})
