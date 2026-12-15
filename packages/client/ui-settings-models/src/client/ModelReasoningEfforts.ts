/** Reasoning-level declarations for a model on a pi-ai route. */

import { UiSchema } from '@effect/ui'
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import {
  IconPlusOutlineRegular, IconTrashOutlineRegular, Switch, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { DeepSeekModelDraft } from './DeepSeekModelsEditor.ts'
import { modelDrafts } from './DeepSeekModelsEditor.ts'
import type { ModelsKey } from './locales.ts'
import styles from './ModelsSection.module.css'

/** Declared levels in stored order, each with the value stored for it, whatever a hand edit left there. */
type Entries = readonly (readonly [string, unknown])[]

/** Levels a model offers when the switch is turned on, where the schema lists them: Off plus the common OpenAI-compatible trio. */
const INITIAL_LEVELS: readonly string[] = ['off', 'low', 'medium', 'high']

/** The wire value a level sends unless its row says otherwise; `null` is the Off entry that sends nothing. */
function defaultValue(level: string): string | null {
  return level === 'off' ? null : level
}

/**
 * Whether pi-ai accepts a stored value: a non-empty string, or nothing for Off.
 * @param level - the declared level.
 * @param wire - the value stored for it.
 * @returns whether the adapter would resolve the entry.
 */
function acceptedValue(level: string, wire: unknown): boolean {
  return typeof wire === 'string' ? wire.length > 0 : wire === null && level === 'off'
}

/**
 * Read the declared levels from a row in their stored order, including a key
 * the offered levels do not name, so an edit never drops it.
 * @param model - model row as drafted.
 * @returns the entries; empty for a valueless field, which pi-ai refuses, and
 * `undefined` when the field is absent or `false`.
 */
function readEfforts(model: DeepSeekModelDraft): Entries | undefined {
  const value = model['reasoningEfforts']
  if (value === null) return []
  if (typeof value !== 'object' || Array.isArray(value)) return undefined
  return Object.entries(value)
}

/**
 * Replace a row's declared levels, preserving every other field.
 * @param model - model row as drafted.
 * @param entries - the levels to write in row order, or `undefined` to remove the field.
 * @returns the replacement row.
 */
function withEfforts(model: DeepSeekModelDraft, entries: Entries | undefined): DeepSeekModelDraft {
  const next = { ...model }
  if (entries === undefined) {
    // Absent keeps the installed catalog's levels; a model the catalog does not describe then does not reason.
    Reflect.deleteProperty(next, 'reasoningEfforts')
    return next
  }
  next['reasoningEfforts'] = Object.fromEntries(entries)
  return next
}

/** A reasoning-level failure the Models cards name by row. */
export interface ReasoningEffortsFailure {
  /** Zero-based model position. */
  index: number
  /** Message key owned by the Models settings section. */
  key: 'modelReasoningValueRequired' | 'modelReasoningNeedsLevel' | 'modelReasoningLevelsOnly'
}

/**
 * Whether an entry breaks a protocol that accepts only its offered levels,
 * each sent under its own name.
 * @param only - the accepted levels.
 * @param level - the declared level.
 * @param wire - the value stored for it.
 * @returns whether the entry is outside the accepted levels.
 */
function outsideLevels(only: readonly string[], level: string, wire: unknown): boolean {
  return !only.includes(level) || wire !== level
}

/**
 * Mirror the pi-ai refusals of a model's `reasoningEfforts`, so a card
 * names the row instead of failing at the write.
 * @param value - drafted `models` value, or `undefined` while inherited.
 * @param only - the levels the route's protocol accepts, each sent under its
 * own name, or `undefined` when the protocol accepts any declared value.
 * @returns the first refused row, or `undefined` when the adapter will accept every row.
 */
export function validateReasoningEfforts(value: unknown, only?: readonly string[]): ReasoningEffortsFailure | undefined {
  for (const [index, model] of modelDrafts(value).entries()) {
    const entries = readEfforts(model)
    if (entries === undefined) continue
    if (only !== undefined && entries.some(([level, wire]) => outsideLevels(only, level, wire))) {
      return { index, key: 'modelReasoningLevelsOnly' }
    }
    if (entries.some(([level, wire]) => !acceptedValue(level, wire))) return { index, key: 'modelReasoningValueRequired' }
    if (!entries.some(([level]) => level !== 'off')) return { index, key: 'modelReasoningNeedsLevel' }
  }
  return undefined
}

/** Props of {@link ModelReasoningEfforts}. */
export interface ModelReasoningEffortsProps {
  /** Effective model row, including fields outside the curated editor. */
  model: DeepSeekModelDraft
  /** Levels the adapter's schema accepts as `reasoningEfforts` keys, in escalation order. */
  levels: readonly string[]
  /** Whether the route's protocol accepts only {@link levels}, each sent under its own name. */
  levelsOnly: boolean
  /** One-based row position for accessible names. */
  position: number
  /** Prevent changes while read-only or saving. */
  disabled: boolean
  /** Section copy. */
  t: (key: ModelsKey) => string
}

const Events = UiSchema.TaggedEnum({ Changed: { model: componentProps<DeepSeekModelDraft>() } })

const Message = UiSchema.TaggedEnum({
  Toggle: {},
  ChangeLevel: { index: Schema.Number, to: Schema.String },
  Add: {},
  EditValue: { index: Schema.Number, level: Schema.String, text: Schema.String },
  LeaveValue: { index: Schema.Number, level: Schema.String },
  Remove: { index: Schema.Number },
})

/**
 * Build the reasoning-level group for one model row.
 * @param h - the owning view helper.
 * @param props - model declaration and row replacement action.
 * @returns the reasoning-level group.
 */
export const ModelReasoningEfforts = Html.component({
  name: 'ModelReasoningEfforts',
  props: componentProps<ModelReasoningEffortsProps>(),
  model: componentProps<{ typing: { readonly level: string; readonly text: string } | undefined }>(),
  message: Message,
  events: Events,
}).make({
  init: () => ({ typing: undefined }),
  update: ($, message) => {
    const props = $.props
    const entries = readEfforts(props.model)
    const write = (next: Entries | undefined) => $.emit(Events.Changed({ model: withEfforts(props.model, next) }))
    const replaceAt = (current: Entries, index: number, entry: readonly [string, unknown]): Entries =>
      current.map((existing, at) => at === index ? entry : existing)
    switch (message._tag) {
      case 'Toggle':
        return write(entries === undefined
          ? INITIAL_LEVELS.filter(level => props.levels.includes(level))
            .map(level => [level, defaultValue(level)] as const)
          : undefined)
      case 'ChangeLevel': {
        if (entries === undefined) return $.model
        const [from, wire] = entries[message.index] ?? []
        /* v8 ignore next -- rows are read from the same entries the view renders */
        if (from === undefined) return $.model
        // Only a custom spelling between two thinking levels carries over; a value
        // still spelled as its old level, or one crossing to or from Off, resets.
        // A protocol accepting only its offered levels sends each under its own name, so nothing carries.
        const carried = !props.levelsOnly && typeof wire === 'string' && wire.length > 0
          && wire !== from && from !== 'off' && message.to !== 'off'
        return write(replaceAt(entries, message.index, [message.to, carried ? wire : defaultValue(message.to)]))
      }
      case 'Add': {
        if (entries === undefined) return $.model
        const used = entries.map(([level]) => level)
        const highest = Math.max(-1, ...used.map(level => props.levels.indexOf(level)))
        const level = props.levels.find((candidate, index) => index > highest && !used.includes(candidate))
          ?? props.levels.find(candidate => !used.includes(candidate))
        /* v8 ignore next -- the add button is disabled once every level has a row */
        if (level === undefined) return $.model
        return write([...entries, [level, defaultValue(level)]])
      }
      case 'EditValue': {
        if (entries === undefined) return $.model
        const trimmed = message.text.trim()
        return $.set({ typing: { level: message.level, text: message.text } }).emit(Events.Changed({
          model: withEfforts(props.model, replaceAt(entries, message.index, [
            message.level, trimmed.length === 0 ? defaultValue(message.level) : trimmed,
          ])),
        }))
      }
      case 'LeaveValue': {
        if (entries === undefined) return { typing: undefined }
        const wire = entries[message.index]?.[1]
        // Leaving a field whose stored value the adapter refuses repairs it with the level name.
        if (!acceptedValue(message.level, wire)) {
          return $.set({ typing: undefined }).emit(Events.Changed({
            model: withEfforts(props.model, replaceAt(entries, message.index, [message.level, defaultValue(message.level)])),
          }))
        }
        return { typing: undefined }
      }
      case 'Remove': {
        if (entries === undefined) return $.model
        return write(entries.filter((_entry, at) => at !== message.index))
      }
    }
  },
  view: (h, model) => {
    const { levels, levelsOnly, position, disabled, t } = h.props
    const entries = readEfforts(h.props.model)
    const label = `${t('modelReasoning')} ${String(position)}`
    const used = entries?.map(([level]) => level) ?? []
    // A stored key the offered levels do not name stays selectable in its own row.
    const choicesFor = (level: string): readonly string[] => [
      ...levels.includes(level) ? [] : [level],
      ...levels.filter(choice => choice === level || !used.includes(choice)),
    ]
    const refused = entries?.some(([level, wire]) => !acceptedValue(level, wire)) === true
    const missingLevel = entries !== undefined && !used.some(level => level !== 'off')
    const outside = levelsOnly && entries?.some(([level, wire]) => outsideLevels(levels, level, wire)) === true
    const entriesSection = (() => {
      if (entries === undefined) return null
      const header = entries.length > 0
        ? h.div.class(styles['modelReasoningRow']).attr('aria-hidden', 'true').children(
          h.span.class(styles['modelFieldLabel']).children(t('modelReasoningLevel')),
          h.span.class(styles['modelFieldLabel']).children(t('modelReasoningValue')),
        )
        : null
      const rows = entries.map(([level, wire], index) => {
        let shownValue = ''
        if (model.typing?.level === level) shownValue = model.typing.text
        else if (typeof wire === 'string') shownValue = wire
        return h.div.class(styles['modelReasoningRow']).children(
          h.select.class(styles['input'], styles['selectInput'])
            .value(level)
            .attr('aria-label', `${t('modelReasoningLevel')} ${String(index + 1)}`)
            .prop('disabled', disabled)
            .on('change', ({ value }) => Message.ChangeLevel({ index, to: value }))
            .children(choicesFor(level).map(choice =>
              h.option.key(choice).attr('value', choice).children(choice))),
          h.input.class(styles['input'], styles['modelReasoningValueInput'])
            .attr('type', 'text')
            .value(shownValue)
            .attr('placeholder', level === 'off' ? t('modelReasoningOffValuePlaceholder') : level)
            .attr('aria-label', `${level} ${t('modelReasoningValue')}`)
            .attr('aria-invalid', acceptedValue(level, wire) ? 'false' : 'true')
            // Off only turns reasoning off; a value stored in cordis.patch.yml is shown and kept.
            // A protocol accepting only its offered levels sends each under its own name.
            .prop('disabled', disabled || level === 'off' || levelsOnly)
            .on('input', ({ value }) => Message.EditValue({ index, level, text: value }))
            .on('blur', () => Message.LeaveValue({ index, level })),
          h.button.attr('type', 'button').class(styles['iconButton'], styles['iconButtonDanger'])
            .attr('aria-label', `${t('modelReasoningRemove')} ${level}`)
            .attr('title', t('modelReasoningRemove'))
            .prop('disabled', disabled)
            .on('click', Message.Remove({ index }))
            .children(IconTrashOutlineRegular(h, { key: level, props: { size: 14 } })),
        )
      })
      let errorCopy: string | undefined
      if (outside) errorCopy = t('modelReasoningLevelsOnly')
      else if (refused) errorCopy = t('modelReasoningValueRequired')
      else if (missingLevel) errorCopy = t('modelReasoningNeedsLevel')
      return [
        header,
        ...rows,
        errorCopy === undefined ? null : h.p.class(styles['error']).children(errorCopy),
        h.button.attr('type', 'button').class(styles['addModelButton'])
          .prop('disabled', disabled || levels.every(level => used.includes(level)))
          .on('click', Message.Add())
          .children(IconPlusOutlineRegular(h, { props: { size: 14 } }), t('modelReasoningAdd')),
      ]
    })()
    return h.div.class(styles['modelReasoning']).attr('role', 'group').attr('aria-label', label).children(
      h.div.class(styles['modelReasoningHead']).children(
        h.span.class(styles['modelFieldLabel'], styles['modelReasoningLabel']).children(
          t('modelReasoning'),
          Tooltip(h, {
            props: {
              label: t('modelReasoningHelpText'), side: 'right', delayMs: 0, focusDelayMs: 0, portal: true, openOnClick: true,
            },
            view: tip => h.span.style({ display: 'contents' }).children(
              tip.trigger(h.button.attr('type', 'button').class(styles['helpButton'])
                .attr('aria-label', t('modelReasoningHelp')).children('?')),
              tip.open ? tip.popup(h.span) : null,
            ),
          }),
        ),
        Switch(h, {
          checked: entries !== undefined,
          label,
          disabled,
        }).on('click', Message.Toggle()),
      ),
      entriesSection,
    )
  },
})
