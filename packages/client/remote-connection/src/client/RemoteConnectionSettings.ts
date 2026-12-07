/** One settings navigation entry owning the Remote connection panel and appended options. */
import { Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from './slots.ts'
import css from './RemoteConnectionSection.module.css'

type Props = ComposedProps<
  'settings.section', string,
  'settings.remoteConnection.content' | 'settings.remoteConnection.extensions',
  undefined, object
> & { onLeave: () => void }

/** Run page-leave cleanup when the settings panel unmounts. */
const LeaveOnUnmount = Mount.make('RemoteConnectionSettings.leave', { args: { onLeave: componentProps<() => void>() } },
  (_element: HTMLElement, args: { onLeave: () => void }) => Effect.acquireRelease(
    Effect.sync(() => args.onLeave),
    leave => Effect.sync(leave),
  ).pipe(Effect.as({ name: 'noop' } as never)))

/** Render the selected panel followed by independently registered options. */
export const RemoteConnectionSettings = Html.component({
  name: 'RemoteConnectionSettings',
  props: componentProps<Props>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.div.class(css.settings).onMount(LeaveOnUnmount({ onLeave: h.props.onLeave })).children(
    h.props.renderSlot(h, 'settings.remoteConnection.content', { close: h.props.close }),
    h.props.renderSlot(h, 'settings.remoteConnection.extensions', { close: h.props.close }),
  ),
})
