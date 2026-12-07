/**
 * Sidebar Session-row clock mark: one Session's active scheduled-task
 * indicator, seated in the row's leading 16px cell before the title.
 *
 * The row offers that cell to this seat only while its own primary state is
 * idle, so an approval request, a new message, or live activity keeps the
 * row's state dot in the same cell and never mounts the mark. The mark
 * projects the one shared Host task catalog onto this Session; it activates,
 * retains, and unarchives nothing, and it never reads a Session log.
 */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { IconClockOutlineRegular, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { ScheduleCatalogEntry } from '@deepseek-ai/dsh-schedule/client'
import type { CatalogSnapshot } from './catalog-source.ts'
import { selectSessionScheduleFacts } from './session-schedule-state.ts'
import css from './SessionScheduleMark.module.css'

/** Injected share of the Session-row clock mark: the shared Host task catalog. */
export interface SessionScheduleMarkInjected {
  /** One catalog shared by every row, bound to the renderer's source atoms. */
  readonly sources: { readonly catalog: HostObservable<CatalogSnapshot<ScheduleCatalogEntry>> }
}

/** Full props of the Session-row clock mark. */
export type SessionScheduleMarkProps = ComposedProps<'sidebar.session.row.leading', string, never, undefined, SessionScheduleMarkInjected, never, 'schedule.catalog'>

const StoredCatalog = atomRead('SessionScheduleMark.catalog', (value: CatalogSnapshot<ScheduleCatalogEntry>) => value)

/** Keep a press on the mark from activating the Session through the row's own click target. */
const StopPress = Mount.make('SessionScheduleMark.StopPress', { args: {} }, (element: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const stop = (event: Event): void => { event.stopPropagation() }
      element.addEventListener('click', stop)
      return () => { element.removeEventListener('click', stop) }
    }),
    release => Effect.sync(release),
  ).pipe(Effect.as(Component.noop)),
)

/** Render the clock mark while this Session's active tasks are non-empty. */
export const SessionScheduleMark = Html.component({
  name: 'SessionScheduleMark',
  props: componentProps<SessionScheduleMarkProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: {
    catalog: { owner: StoredCatalog, select: (_model, props) => props.sources.catalog },
  },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const facts = selectSessionScheduleFacts(h.reads.catalog, h.props.sessionId)
    if (!facts.hasActive) return h.text('')
    return h.span
      .class(css.mark ?? false)
      .attr('data-session-schedule-mark', '')
      .onMount(StopPress({}))
      .children(
        IconClockOutlineRegular(h, { props: { size: 14 } }),
        // The glyph is aria-hidden, so the count reaches assistive technology
        // only through this label, as the row's status dots do.
        h.span.class(css.visuallyHidden ?? false)
          .children(h.props.t('mark.aria', { count: facts.records.length })),
      )
  },
})
