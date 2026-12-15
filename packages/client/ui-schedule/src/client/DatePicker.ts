/**
 * Month calendar for one staged one-shot date.
 *
 * The picker owns only the panel: the row renders the read-only trigger, whose
 * text exposes the date as `YYYY/MM/DD` while the draft it stages keeps the ISO
 * text this panel writes back and the Host receives. The row's Escape guard
 * closes the panel and hands focus back.
 */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import {
  IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import { PickerPopover } from './PickerPopover.ts'
import type { TaskManagerKey } from './task-manager-locales.ts'
import css from './DatePicker.module.css'

/** Row copy of the task manager namespace. */
type Translate = TranslateNS<'schedule.manager'>

/** ISO calendar date, the only text this row stores. */
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** Weekday column headings, Monday first as the weekly choice orders them. */
const WEEKDAY_KEYS = [
  'frequency.weekday.1', 'frequency.weekday.2', 'frequency.weekday.3', 'frequency.weekday.4',
  'frequency.weekday.5', 'frequency.weekday.6', 'frequency.weekday.7',
] as const satisfies readonly TaskManagerKey[]

/** Arrow key to the number of days it moves the focused cell. */
const STEP_BY_KEY: Readonly<Record<string, number>> = {
  ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7,
}

/** One month and the day the keyboard is on, as the panel shows them. */
interface MonthView {
  /** Four-digit year. */
  readonly year: number
  /** Zero-based month. */
  readonly month: number
  /** Day of that month, 1 through its last day. */
  readonly day: number
}

/**
 * The month and day one stored date opens on.
 * @param date - staged ISO date text.
 * @returns its own year, month, and day, or today when it is not an ISO calendar date.
 */
function viewOf(date: string): MonthView {
  const match = ISO_DATE.exec(date)
  if (match === null) {
    const today = new Date()
    return { year: today.getFullYear(), month: today.getMonth(), day: today.getDate() }
  }
  return { year: Number(match[1]), month: Number(match[2]) - 1, day: Number(match[3]) }
}

/** Zero-padded two-digit field. */
function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/**
 * Last day of one month.
 * @param view - year and zero-based month.
 * @returns that month's length in days.
 */
function daysIn(view: Pick<MonthView, 'year' | 'month'>): number {
  return new Date(Date.UTC(view.year, view.month + 1, 0)).getUTCDate()
}

/**
 * The same day in another month, clamped to that month's length.
 * @param view - current month and day.
 * @param step - months to move, negative for earlier.
 * @returns the moved view.
 */
function shiftMonth(view: MonthView, step: number): MonthView {
  const months = view.year * 12 + view.month + step
  const moved = { year: Math.floor(months / 12), month: months % 12 }
  return { ...moved, day: Math.min(view.day, daysIn(moved)) }
}

/**
 * ISO text of one day in a shown month.
 * @param view - shown year and month.
 * @param day - day of that month.
 * @returns `YYYY-MM-DD`.
 */
function isoOf(view: Pick<MonthView, 'year' | 'month'>, day: number): string {
  return `${view.year}-${pad(view.month + 1)}-${pad(day)}`
}

/** Inputs of the date picker. */
export interface DatePickerProps {
  /** CSS anchor name assigned to the row trigger. */
  readonly anchorName: string
  /** The staged ISO date. */
  readonly value: string
  /** Row copy. */
  readonly t: Translate
}

const FocusDay = Mount.make(
  'DatePicker.FocusDay',
  { args: { day: Schema.Number } },
  (element: HTMLElement, initial, changes) => Effect.gen(function*() {
    const focus = (day: number): void => {
      element.querySelector<HTMLElement>(`[data-picker-day="${day}"]`)?.focus()
    }
    focus(initial.day)
    yield* Stream.runForEach(changes, next => Effect.sync(() => { focus(next.day) }))
    return Component.noop
  }),
)

const Message = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Pick'), day: Schema.Number }),
  Schema.Struct({ _tag: Schema.Literal('Shift'), step: Schema.Number }),
  Schema.Struct({ _tag: Schema.Literal('Move'), day: Schema.Number }),
])

/**
 * Render the month panel: one localized heading row over weeks of day cells.
 * Mounted by the row while its panel is open, so each opening starts on the
 * stored day.
 */
export const DatePicker = Html.component({
  name: 'DatePicker',
  props: componentProps<DatePickerProps>(),
  model: componentProps<MonthView>(),
  message: Message,
  events: Schema.Struct({ _tag: Schema.Literal('Picked'), date: Schema.String }),
}).make({
  init: $ => viewOf($.props.value),
  update: ($, message) => {
    switch (message._tag) {
      case 'Pick': {
        const day = message.day
        return $.evolve({ day }).emit({ _tag: 'Picked', date: isoOf($.model, day) })
      }
      case 'Shift': return shiftMonth($.model, message.step)
      case 'Move': return { ...$.model, day: message.day }
    }
  },
  view: (h, model) => {
    const { anchorName, value, t } = h.props
    const today = new Date()
    const todayIso = isoOf({ year: today.getFullYear(), month: today.getMonth() }, today.getDate())
    const first = new Date(Date.UTC(model.year, model.month, 1)).getUTCDay()
    const offset = (first + 6) % 7
    const total = daysIn(model)
    const cellCount = Math.ceil((offset + total) / 7) * 7
    const weeks = Array.from({ length: cellCount / 7 }, (_value, week) => week)
    const monthTitle = new Intl.DateTimeFormat(t('time.locale'), {
      month: 'long', year: 'numeric', timeZone: 'UTC',
    }).format(Date.UTC(model.year, model.month, 1))
    return PickerPopover(
      h,
      { anchorName, label: t('timing.date'), className: css.calendar },
      h.div.class(css.head ?? false).children(
        h.button
          .attr('type', 'button')
          .class(css.nav ?? false)
          .attr('aria-label', t('timing.prevMonth'))
          .on('click', () => ({ _tag: 'Shift', step: -1 }))
          .children(IconChevronLeftOutlineRegular(h, {})),
        h.span.class(css.title ?? false).attr('aria-live', 'polite').children(monthTitle),
        h.button
          .attr('type', 'button')
          .class(css.nav ?? false)
          .attr('aria-label', t('timing.nextMonth'))
          .on('click', () => ({ _tag: 'Shift', step: 1 }))
          .children(IconChevronRightOutlineRegular(h, {})),
      ),
      h.div
        .class(css.grid ?? false)
        .attr('role', 'grid')
        .attr('aria-label', monthTitle)
        .onMount(FocusDay({ day: model.day }))
        .children(
          h.div.attr('role', 'row').class(css.week ?? false).children(
            WEEKDAY_KEYS.map(key => h.div.attr('role', 'columnheader').class(css.weekday ?? false).children(t(key))),
          ),
          weeks.map((week) => {
            const days = Array.from({ length: 7 }, (_value, column) => week * 7 + column - offset + 1)
            return h.div.attr('role', 'row').class(css.week ?? false).children(
              days.map((day) => {
                if (day < 1 || day > total) {
                  return h.div.key(`blank-${week}-${day}`).attr('role', 'gridcell').attr('aria-hidden', 'true')
                    .class(css.blank ?? false)
                }
                return h.div
                  .key(String(day))
                  .attr('data-picker-day', String(day))
                  .attr('role', 'gridcell')
                  .attr('aria-selected', isoOf(model, day) === value ? 'true' : 'false')
                  .attr('aria-current', isoOf(model, day) === todayIso ? 'date' : undefined)
                  .attr('tabindex', day === model.day ? '0' : '-1')
                  .class(css.cell ?? false)
                  .class(isoOf(model, day) === value && (css.selected ?? false))
                  .on('click', () => ({ _tag: 'Pick', day }))
                  .on('keydown', ({ key }) => {
                    if (key === 'Enter' || key === ' ') return { _tag: 'Pick', day }
                    const step = STEP_BY_KEY[key] ?? 0
                    if (step === 0) return undefined
                    return { _tag: 'Move', day: Math.min(Math.max(day + step, 1), total) }
                  }, { preventDefault: true })
                  .children(String(day))
              }),
            )
          }),
        ),
    )
  },
})
