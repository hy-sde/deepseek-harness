import { Component, Mount, UiSchema } from '@effect/ui'
import { Html, HtmlCommand } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { Pill } from './Pill.tsx'
import css from './SegmentedTabs.module.css'

/** A tab links its localized label to a caller-owned panel. */
export interface SegmentedTab<Value extends string = string> {
  value: Value
  label: string
  id: string
  panelId: string
}

/** Keys whose handling belongs to the tablist and must not reach ancestor key listeners. */
const TAB_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End'])

/**
 * Keep handled tab keydowns inside the tablist: the native event options carry
 * `preventDefault` only, so the element mount stops propagation of the keys the
 * tab row consumes. Unhandled keys, such as Tab, still bubble.
 */
const StopTabKeys = Mount.make('SegmentedTabs.stopKeys', {}, (node: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const listener = (event: KeyboardEvent): void => {
        if (TAB_KEYS.has(event.key)) event.stopPropagation()
      }
      node.addEventListener('keydown', listener)
      return listener
    }),
    listener => Effect.sync(() => { node.removeEventListener('keydown', listener) }),
  ).pipe(Effect.as(Component.noop)))

/** Controlled equal-width tabs; `Selected` reports click and keyboard selections. */
export const SegmentedTabs = Html.component({
  name: 'SegmentedTabs',
  model: Schema.Struct({}),
  message: Schema.Struct({ _tag: Schema.Literal('Select'), value: Schema.String, focus: Schema.Boolean }),
  events: UiSchema.TaggedEnum({ Selected: { value: Schema.String } }),
  props: Schema.Struct({
    items: Schema.Array(Schema.Struct({
      value: Schema.String, label: Schema.String, id: Schema.String, panelId: Schema.String,
    })),
    value: Schema.String,
    label: Schema.String,
    className: Schema.optional(Schema.String),
    size: Schema.optional(Schema.Literals(['sm', 'md'])),
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    const result = $.emit({ _tag: 'Selected', value: message.value })
    return message.focus
      ? result.run(HtmlCommand.focus(Html.ref(message.value, 'button'), () => Component.noop))
      : result
  },
  view: (h) => {
    const { items, value, label, className, size = 'md' } = h.props
    const selectedIndex = items.findIndex(item => item.value === value)
    return h.div.attr('role', 'tablist').attr('data-size', size).attr('aria-label', label)
      .class(css.tabs, className ?? false)
      .style({ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }).children(
        h.span.class(css.indicator).attr('aria-hidden', 'true').style({
          width: `calc((100% - 2 * var(--segmented-tabs-inset)) / ${items.length})`,
          transform: `translateX(${selectedIndex * 100}%)`,
        }),
        ...items.map((item, index) => Pill(h, { interactive: true, className: css.tab })
          .key(item.value).ref(Html.ref(item.value, 'button')).attr('id', item.id).attr('role', 'tab').attr('aria-controls', item.panelId)
          .attr('aria-selected', value === item.value ? 'true' : 'false')
          .prop('tabIndex', value === item.value ? 0 : -1)
          .onMount(StopTabKeys())
          .on('click', { _tag: 'Select', value: item.value, focus: false })
          .on('keydown', ({ key }) => {
            let next: number
            switch (key) {
              case 'ArrowLeft': next = (index + items.length - 1) % items.length; break
              case 'ArrowRight': next = (index + 1) % items.length; break
              case 'Home': next = 0; break
              case 'End': next = items.length - 1; break
              default: return undefined
            }
            const target = items[next]
            return target === undefined ? undefined : { _tag: 'Select', value: target.value, focus: true }
          }, { preventDefault: true })
          .children(item.label)),
      )
  },
})
