import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import css from './SegmentedControl.module.css'

/** One segment of a {@link SegmentedControl}. */
export interface SegmentedControlOption<Value extends string> {
  /** The value the owner receives when this segment is chosen. */
  value: Value
  /** Localized segment text. */
  label: string
  /** Whether the segment refuses selection. */
  disabled?: boolean
  /** Localized hover text, typically why the segment is locked. */
  title?: string
}

/** The keys that walk the tablist, per the WAI-ARIA tabs pattern. */
type WalkKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End'

function isWalkKey(key: string): key is WalkKey {
  return key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown'
    || key === 'Home' || key === 'End'
}

/**
 * The enabled option a walk key lands on from the selected one: arrows step
 * to the nearest enabled neighbour and wrap, Home and End jump to the first
 * and last enabled option.
 */
function walk<Value extends string>(
  options: readonly SegmentedControlOption<Value>[],
  from: number,
  key: WalkKey,
): SegmentedControlOption<Value> | undefined {
  const enabled = options.filter(option => option.disabled !== true)
  if (key === 'Home') return enabled[0]
  if (key === 'End') return enabled[enabled.length - 1]
  const step = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1
  const count = options.length
  for (let offset = 1; offset < count; offset += 1) {
    const candidate = options[((from + step * offset) % count + count) % count]
    if (candidate !== undefined && candidate.disabled !== true) return candidate
  }
  return undefined
}

const FollowSelection = Mount.make('SegmentedControl.FollowSelection', {
  args: { value: Schema.String },
}, (root: HTMLDivElement, _args, changes) => Stream.runForEach(changes, () => Effect.sync(() => {
  if (root.contains(root.ownerDocument.activeElement)) {
    root.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus()
  }
})).pipe(Effect.as(Component.noop)))

/** Controlled equal-width tabs; `Selected` requests a new owner-held value. */
export const SegmentedControl = Html.component({
  name: 'SegmentedControl',
  model: Schema.Struct({}),
  message: Schema.Struct({ _tag: Schema.Literal('Select'), value: Schema.String }),
  events: UiSchema.TaggedEnum({ Selected: { value: Schema.String } }),
  props: Schema.Struct({
    id: Schema.String,
    value: Schema.String,
    options: Schema.Array(Schema.Struct({
      value: Schema.String,
      label: Schema.String,
      disabled: Schema.optional(Schema.Boolean),
      title: Schema.optional(Schema.String),
    })),
    label: Schema.String,
    disabled: Schema.optional(Schema.Boolean),
    className: Schema.optional(Schema.String),
  }),
}).make({
  init: () => ({}),
  update: ($, message) => $.props.disabled === true || message.value === $.props.value
    || !$.props.options.some(option => option.value === message.value && option.disabled !== true)
    ? $.model
    : $.emit({ _tag: 'Selected', value: message.value }),
  view: (h) => {
    const { id, value, options, label, disabled = false, className } = h.props
    const selected = options.findIndex(option => option.value === value)
    return h.div.attr('role', 'tablist').attr('aria-label', label)
      .class(css.control, className ?? false)
      .style({ '--dsh-segment-count': String(options.length), '--dsh-segment-index': String(selected) })
      .onMount(FollowSelection({ value }))
      .children(
        h.span.attr('aria-hidden', 'true').class(css.indicator),
        ...options.map((option) => {
          const active = option.value === value
          return h.button.key(option.value).attr('id', `${id}-${option.value}`)
            .attr('type', 'button').attr('role', 'tab').attr('aria-selected', active ? 'true' : 'false')
            .attr('aria-controls', `${id}-${option.value}-panel`).prop('tabIndex', active ? 0 : -1)
            .prop('disabled', disabled || option.disabled === true).attr('title', option.title)
            .class(css.tab).on('click', () => active ? undefined : { _tag: 'Select', value: option.value })
            .on('keydown', ({ key }) => {
              if (!isWalkKey(key)) return undefined
              const target = walk(options as ReadonlyArray<SegmentedControlOption<string>>, selected, key)
              return target === undefined ? undefined : { _tag: 'Select', value: target.value }
            }, { preventDefault: true })
            .children(option.label)
        }),
      )
  },
})
