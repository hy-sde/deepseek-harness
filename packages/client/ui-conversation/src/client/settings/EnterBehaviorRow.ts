/** General Settings row for the Composer's busy-state Enter preference. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { UiSchema } from '@effect/ui'
import { atomRead, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { componentProps, IconChevronDownOutlineRegular, Menu, MenuPopup } from '@deepseek-ai/dsh-client-ui-primitives'
import type { BusyEnterBehavior } from '../contract/composer-submission.ts'
import css from './EnterBehaviorRow.module.css'

/** Registration-side persisted preference and mutation capability. */
export interface EnterBehaviorRowInjected {
  sources: { busyEnter: SnapshotStore<BusyEnterBehavior> }
  setBusyEnter: (behavior: BusyEnterBehavior) => void
}
export type EnterBehaviorRowProps = PropsRuntime<'settings.general.item'> & PropsLocale<'conversation'> & InjectFace<EnterBehaviorRowInjected>
const Behavior = atomRead('EnterBehaviorRow.behavior', (value: BusyEnterBehavior) => value)
const Message = UiSchema.TaggedEnum({ Toggle: {}, Close: {}, Select: { behavior: Schema.Literals(['queue', 'steer']) } })

/** Shared Menu owns positioning, focus, keyboard navigation, and dismissal. */
export const EnterBehaviorRow = Html.component({
  name: 'EnterBehaviorRow', props: componentProps<EnterBehaviorRowProps>(), model: Schema.Boolean, message: Message,
  reads: { behavior: { owner: Behavior, select: (_model, props) => props.sources.busyEnter } },
}).make({
  init: () => false,
  update: $ => {
    if ($.message._tag === 'Toggle') return !$.model
    if ($.message._tag === 'Select') $.props.setBusyEnter($.message.behavior)
    return false
  },
  view: (h, open) => {
    const { t } = h.props
    return h.div.class(css.row).children(
      h.div.class(css.rowText).children(
        h.div.class(css.title).children(t('settings.enter.title')),
        h.div.class(css.desc).children(t('settings.enter.description')),
      ),
      Menu(h, {
        props: { open, items: [
          { id: 'queue', label: t('settings.enter.queue') },
          { id: 'steer', label: t('settings.enter.steer') },
        ], selectedId: h.reads.behavior, align: 'end', portal: true },
        onEmit: {
          Selected: ({ id }) => Message.Select({ behavior: id as BusyEnterBehavior }),
          RequestedClose: () => Message.Close(),
        },
        view: menu => [menu.trigger(h.button.attr('type', 'button').class(css.selector)
          .attr('aria-haspopup', 'menu').attr('aria-expanded', String(open))
          .on('click', Message.Toggle()).children(
            t(h.reads.behavior === 'queue' ? 'settings.enter.queue' : 'settings.enter.steer'),
            IconChevronDownOutlineRegular(h, { props: { className: css.chevron } }),
          )), MenuPopup(h, menu)],
      }),
    )
  },
})
