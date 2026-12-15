/**
 * Three-column clock picker for one staged Run time value.
 *
 * The picker owns only the panel: the row renders the read-only trigger that
 * shows the value, and its Escape guard closes the panel and hands focus back.
 */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import { PickerPopover } from './PickerPopover.ts'
import type { TaskManagerKey } from './task-manager-locales.ts'
import css from './ClockPicker.module.css'

/** Row copy of the task manager namespace. */
type Translate = TranslateNS<'schedule.manager'>

/** Padded two-digit clock values from zero through `count - 1`. */
function padded(count: number): readonly string[] {
  return Array.from({ length: count }, (_value, index) => String(index).padStart(2, '0'))
}

/** The picker's columns in display order, each with the label row copy names it by. */
const COLUMNS = [
  { label: 'timing.hour', options: padded(24) },
  { label: 'timing.minute', options: padded(60) },
  { label: 'timing.second', options: padded(60) },
] as const satisfies readonly { readonly label: TaskManagerKey; readonly options: readonly string[] }[]

/** Leading hour and minute of a clock, with its optional whole seconds. */
const CLOCK = /^(\d{2}):(\d{2})(?::(\d{2}))?/

/**
 * The `HH:MM:SS` clock a pick composes onto.
 *
 * A clock without seconds gains `:00`, and fractional seconds drop. A value
 * that states no clock at all starts from midnight, so the first pick still
 * submits one complete clock rather than leaving a row empty.
 * @param value - staged clock text.
 * @returns its whole-second clock, or midnight when it states none.
 */
function clockBase(value: string): string {
  const match = CLOCK.exec(value)
  return match === null ? '00:00:00' : `${match[1]}:${match[2]}:${match[3] ?? '00'}`
}

/** One column's position in display order. */
type ClockColumnIndex = 0 | 1 | 2

/** The picker's columns in display order, by position. */
const COLUMN_INDICES: readonly ClockColumnIndex[] = [0, 1, 2]

/**
 * Index of one column's option for one clock.
 * @param clock - whole-second clock text.
 * @param column - column index in display order.
 * @returns that column's option index, or the first option for a value the column does not list.
 */
function columnIndex(clock: string, column: ClockColumnIndex): number {
  const options = COLUMNS[column].options
  const start = column === 0 ? 0 : column * 3
  return Math.max(0, options.indexOf(clock.slice(start, start + 2)))
}

/** One option the panel shows as highlighted and holds the keyboard on. */
interface ClockCursor {
  /** Column the keyboard is in, in display order. */
  readonly column: number
  /** Option index inside that column. */
  readonly index: number
}

/** Inputs of the clock picker. */
export interface ClockPickerProps {
  /** CSS anchor name assigned to the row trigger. */
  readonly anchorName: string
  /** The staged clock text. */
  readonly value: string
  /**
   * Whether the panel offers the seconds column (default true). A daily rule
   * names only its hour and minute, so its form hides the column; a pick then
   * keeps the staged clock's own seconds.
   */
  readonly seconds?: boolean | undefined
  /** Row copy. */
  readonly t: Translate
}

const FocusCursor = Mount.make(
  'ClockPicker.FocusCursor',
  {
    args: {
      column: Schema.Number,
      index: Schema.Number,
      indices: Schema.Array(Schema.Number),
      scroll: Schema.Boolean,
    },
  },
  (element: HTMLElement, initial, changes) => Effect.gen(function*() {
    const focus = (column: number, index: number): void => {
      const option = element.querySelector<HTMLElement>(`[data-clock-column="${column}"][data-clock-index="${index}"]`)
      option?.focus()
      option?.scrollIntoView({ block: 'nearest' })
    }
    focus(initial.column, initial.index)
    yield* Stream.runForEach(changes, next => Effect.sync(() => { focus(next.column, next.index) }))
    return Component.noop
  }),
)

const Message = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Pick'), column: Schema.Number, index: Schema.Number }),
  Schema.Struct({ _tag: Schema.Literal('Move'), column: Schema.Number, index: Schema.Number }),
])

/**
 * Render the clock panel: hours, minutes, and optionally seconds, one scrolling
 * column each. Mounted by the row while its panel is open, so each opening
 * starts on the clock the row shows.
 */
export const ClockPicker = Html.component({
  name: 'ClockPicker',
  props: componentProps<ClockPickerProps>(),
  model: componentProps<ClockCursor & { base: string }>(),
  message: Message,
  events: Schema.Struct({ _tag: Schema.Literal('Picked'), time: Schema.String }),
}).make({
  init: ($) => {
    const base = clockBase($.props.value)
    return { base, column: 0, index: columnIndex(base, 0) }
  },
  update: ($, message) => {
    const columns = $.props.seconds === false ? COLUMNS.slice(0, 2) : COLUMNS
    const picked = $.model.base.split(':')
    if (message._tag === 'Pick') {
      const option = (columns[message.column] as (typeof COLUMNS)[number]).options[message.index] as string
      const next = [...picked]
      next[message.column] = option
      return $.evolve({ column: message.column, index: message.index })
        .emit({ _tag: 'Picked', time: next.join(':') })
    }
    const count = (columns[message.column] as (typeof COLUMNS)[number]).options.length
    return $.evolve({ column: message.column, index: Math.min(Math.max(message.index, 0), count - 1) })
  },
  view: (h, model) => {
    const { anchorName, seconds = true, t } = h.props
    const columns = seconds ? COLUMNS : COLUMNS.slice(0, 2)
    const picked = model.base.split(':')
    const columnIndices = COLUMN_INDICES.map(column => columnIndex(model.base, column))
    const cursorColumn = Math.min(model.column, columns.length - 1)
    const cursorIndex = Math.min(model.index, (columns[cursorColumn] as (typeof COLUMNS)[number]).options.length - 1)
    const activeIndex = (at: number): number => cursorColumn === at ? cursorIndex : (columnIndices[at] ?? 0)
    return PickerPopover(
      h,
      { anchorName, label: t('timing.time'), className: css.clock },
      h.div
        .style({ display: 'contents' })
        .onMount(FocusCursor({
          column: cursorColumn, index: cursorIndex, indices: [...columnIndices], scroll: true,
        }))
        .children(columns.map((column, at) => h.div
          .key(column.label)
          .attr('role', 'listbox')
          .attr('aria-label', t(column.label))
          .class(css.column ?? false)
          .children(column.options.map((option, index) => h.div
            .key(option)
            .attr('data-clock-column', String(at))
            .attr('data-clock-index', String(index))
            .attr('role', 'option')
            .attr('aria-selected', option === picked[at] ? 'true' : 'false')
            .attr('tabindex', activeIndex(at) === index ? '0' : '-1')
            .class(css.option ?? false)
            .class(option === picked[at] && (css.selected ?? false))
            .on('click', () => ({ _tag: 'Pick', column: at, index }))
            .on('keydown', ({ key }) => {
              if (key === 'Enter' || key === ' ') return { _tag: 'Pick', column: at, index }
              if (key === 'ArrowLeft' || key === 'ArrowRight') {
                const target = at + (key === 'ArrowRight' ? 1 : -1)
                if (columns[target] === undefined) return undefined
                const next = columns[target]
                return { _tag: 'Move', column: target, index: Math.min(index, next.options.length - 1) }
              }
              if (key === 'Home' || key === 'End') {
                return { _tag: 'Move', column: at, index: key === 'Home' ? 0 : column.options.length - 1 }
              }
              if (key !== 'ArrowDown' && key !== 'ArrowUp') return undefined
              return { _tag: 'Move', column: at, index: index + (key === 'ArrowDown' ? 1 : -1) }
            }, { preventDefault: true })
            .children(h.span.class(css.optionLabel ?? false).children(option)))),
        )),
    )
  },
})
