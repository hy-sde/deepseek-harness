/** Shared rule controls taken from the existing task detail. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import {
  IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, Pill,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import css from './TaskManagerPage.module.css'

type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const
const WEEKDAY_LABELS = {
  1: 'frequency.weekday.1', 2: 'frequency.weekday.2', 3: 'frequency.weekday.3', 4: 'frequency.weekday.4',
  5: 'frequency.weekday.5', 6: 'frequency.weekday.6', 7: 'frequency.weekday.7',
} as const

/** Inputs of the weekly rule's Weekday row. */
export interface RuleWeekdayRowProps {
  /** Weekdays the rule currently selects, as ISO weekday numbers (Monday is 1). */
  readonly weekdays: readonly number[]
  /** Whether the rule's controls are read-only. */
  readonly disabled: boolean
  /** Localized copy. */
  readonly t: TranslateNS<'schedule.manager'>
  /** Id builder for the row's label, which names the pill group. */
  readonly rowId: (name: string) => string
  /** Toggle one weekday in the rule being edited. */
  readonly onToggle: (weekday: Weekday) => void
}

/**
 * Render the weekly rule's Weekday row: one pill per weekday, named by the
 * row's label and toggled in the rule the caller is editing.
 * @param h - The owning component's native HTML helper.
 * @param props - Selected days, disabled state, copy, id builder, and toggle callback.
 * @returns The labelled Weekday row.
 */
export function RuleWeekdayRow<Msg>(h: Html.H<Msg>, props: RuleWeekdayRowProps): View.Content<Msg> {
  const { weekdays, disabled, t, rowId, onToggle } = props
  return h.div.class(css.ruleRow ?? false).children(
    h.span.id(rowId('weekday')).class(css.ruleLabel ?? false).children(t('rule.weekday')),
    h.div
      .class(css.ruleWeekdays ?? false)
      .class(css.ruleControl ?? false)
      .attr('role', 'group')
      .attr('aria-labelledby', rowId('weekday'))
      .children(WEEKDAYS.map((weekday) => {
        const selected = weekdays.includes(weekday)
        return Pill(h, { interactive: true, active: selected, className: css.ruleControl })
          .attr('type', 'button')
          .prop('disabled', disabled)
          .attr('aria-pressed', selected ? 'true' : 'false')
          .attr('aria-label', t('rule.weekdayOption', { weekday: t(WEEKDAY_LABELS[weekday]) }))
          .on('click', () => { onToggle(weekday) })
          .children(t(WEEKDAY_LABELS[weekday]))
      })),
  )
}

/** Inputs of one whole-number stepper of the task rule form. */
export interface RuleStepperProps {
  /** Id the row's label points at. */
  readonly id: string
  /** Smallest value the field accepts. */
  readonly min: number
  /** Largest value the field accepts. */
  readonly max: number
  /** Staged value. */
  readonly value: number
  /** Whether every edit is blocked. */
  readonly disabled: boolean
  /** Accessible name of the up arrow. */
  readonly increaseLabel: string
  /** Accessible name of the down arrow. */
  readonly decreaseLabel: string
  /** Stage one clamped whole value. */
  readonly onChange: (value: number) => void
}

/**
 * One whole-number stepper of the task rule form, such as the repeat interval
 * or the day of the month. Values clamp to the field's bounds, and an emptied
 * or fractional input stages nothing, so the staged rule stays valid on every
 * edit.
 * @param h - The owning component's native HTML helper.
 * @param props - Bounds, staged value, blocking state, arrow labels, and callback.
 * @returns The stepper pill.
 */
export function RuleStepper<Msg>(h: Html.H<Msg>, props: RuleStepperProps): View.Content<Msg> {
  const { id, min, max, value, disabled, increaseLabel, decreaseLabel, onChange } = props
  const clamp = (next: number): number => Math.min(max, Math.max(min, next))
  return h.span
    .class(css.ruleIntervalStepper ?? false)
    .style({ '--interval-digits': String(String(value).length) })
    .children(
      h.input
        .id(id)
        .class(css.ruleInput ?? false)
        .class(css.ruleControl ?? false)
        .class(css.ruleIntervalInput ?? false)
        .attrs({ type: 'number', min: String(min), max: String(max), step: '1' })
        .prop('disabled', disabled)
        .value(String(value))
        .on('input', ({ value: next }) => {
          const parsed = Number(next)
          if (next === '' || !Number.isSafeInteger(parsed)) return
          onChange(clamp(parsed))
        }),
      h.span.class(css.ruleIntervalArrows ?? false).children(
        h.button
          .attr('type', 'button')
          .class(css.ruleIntervalArrow ?? false)
          .attr('aria-label', increaseLabel)
          .prop('disabled', disabled || value >= max)
          .on('click', () => { onChange(clamp(value + 1)) })
          .children(IconChevronUpOutlineRegular(h, { props: { size: 9 } })),
        h.button
          .attr('type', 'button')
          .class(css.ruleIntervalArrow ?? false)
          .attr('aria-label', decreaseLabel)
          .prop('disabled', disabled || value <= min)
          .on('click', () => { onChange(clamp(value - 1)) })
          .children(IconChevronDownOutlineRegular(h, { props: { size: 9 } })),
      ),
    )
}
