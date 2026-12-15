/**
 * Transient outcome notice for schedule deletions.
 *
 * Every deletion — the Tasks page detail, the session task tab, the
 * Session-header popover, and the Tasks page's removal of every ended task —
 * reports its settled outcome into one store, and one `shell.overlay` entry
 * renders it as the app-wide banner. The surfaces keep no in-place deletion
 * notice of their own, so an outcome outlives the panel or tab that asked for
 * it.
 */
import { Command, Component } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  IconWarningOutlineRegular, Toast, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import { assertNever } from '@deepseek-ai/dsh-util-values'
import type { CatalogDeleteOutcome } from './catalog-source.ts'
import type { ClearEndedOutcome } from './clear-ended.ts'

/** One reported outcome; `seq` keys the banner so a re-show restarts it. */
export type DeleteToastState =
  | { readonly kind: 'deleted' | 'deleteFailed'; readonly seq: number }
  | { readonly kind: 'cleared'; readonly count: number; readonly seq: number }
  | { readonly kind: 'clearFailed'; readonly seq: number }

/** Store the deletion wiring reports into and the overlay entry reads. */
export interface DeleteToastSource {
  /** Current notice for the overlay entry, or null while none shows. */
  readonly hooks: { readonly toast: HostObservable<DeleteToastState | null> }
  /**
   * Show the notice of one settled deletion; 'pending' raises nothing because
   * the deletion already in flight reports its own outcome.
   * @param outcome - resolution of `CatalogInjected.onDelete`.
   */
  readonly report: (outcome: CatalogDeleteOutcome) => void
  /**
   * Show the notice of one settled bulk removal.
   * @param outcome - resolution of the management page's bulk removal callback.
   */
  readonly reportClear: (outcome: ClearEndedOutcome) => void
  /** Clear the shown notice. */
  readonly dismiss: () => void
}

/**
 * Create the one deletion-outcome store the overlay entry shows.
 * @returns the observable notice with its report and dismiss actions.
 */
export function createDeleteToastSource(): DeleteToastSource {
  let state: DeleteToastState | null = null
  let seq = 0
  const listeners = new Set<() => void>()
  const publish = (next: DeleteToastState | null): void => {
    state = next
    for (const listener of listeners) listener()
  }
  return {
    hooks: {
      toast: {
        getSnapshot: () => state,
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
      },
    },
    report: (outcome) => {
      if (outcome === 'pending') return
      publish({ kind: outcome === 'deleted' ? 'deleted' : 'deleteFailed', seq: ++seq })
    },
    reportClear: (outcome) => {
      publish(outcome.cleared
        ? { kind: 'cleared', count: outcome.count, seq: ++seq }
        : { kind: 'clearFailed', seq: ++seq })
    },
    dismiss: () => { publish(null) },
  }
}

/** Injected share of the overlay entry: the notice source and its dismissal. */
export interface ScheduleDeleteToastInjected {
  readonly sources: { readonly toast: HostObservable<DeleteToastState | null> }
  readonly dismiss: () => void
}

/** Props of the `shell.overlay` entry: the notice source and localized copy. */
export type ScheduleDeleteToastProps = ComposedProps<'shell.overlay', string, never, undefined, ScheduleDeleteToastInjected, never, 'schedule.manager'>

const StoredToast = atomRead('ScheduleDeleteToast.state', (value: DeleteToastState | null) => value)

const Dismiss = Command.make(
  'ScheduleDeleteToast.Dismiss',
  { args: { dismiss: componentProps<() => void>() } },
  ({ dismiss }) => Effect.sync(() => { dismiss(); return Component.noop }),
)

/**
 * Render the current deletion notice: a success banner for a confirmed deletion
 * or settled bulk removal, a warning for one that could not be confirmed, or
 * nothing.
 */
export const ScheduleDeleteToast = Html.component({
  name: 'ScheduleDeleteToast',
  props: componentProps<ScheduleDeleteToastProps>(),
  model: Schema.Null,
  message: Schema.Literal('Done'),
  reads: {
    toast: { owner: StoredToast, select: (_model, props) => props.sources.toast },
  },
}).make({
  init: () => null,
  update: $ => $.run(Dismiss.make({ dismiss: $.props.dismiss })),
  view: (h) => {
    const toast = h.reads.toast
    if (toast === null) return h.text('')
    const { t } = h.props
    const key = `schedule-delete-${String(toast.seq)}`
    const icon = () => IconWarningOutlineRegular(h, {})
    const done = () => 'Done' as const
    switch (toast.kind) {
      case 'deleted':
        return Toast(h, {
          key, props: { text: t('toast.deleted'), tone: 'success' }, onEmit: { Done: done },
        })
      case 'deleteFailed':
        return Toast(h, {
          key, props: { text: t('toast.deleteFailed') }, slots: { icon: icon() }, onEmit: { Done: done },
        })
      case 'cleared': {
        // A removal that found nothing states that instead of a zero count, and
        // without the success tone: the ended rows can leave between the
        // confirmation and the request.
        const countKey = toast.count === 1 ? 'toast.cleared.one' : 'toast.cleared.other'
        if (toast.count === 0) {
          return Toast(h, { key, props: { text: t('toast.clearedNone') }, onEmit: { Done: done } })
        }
        return Toast(h, {
          key,
          props: { text: t(countKey, { count: toast.count }), tone: 'success' },
          onEmit: { Done: done },
        })
      }
      case 'clearFailed':
        return Toast(h, {
          key, props: { text: t('toast.clearFailed') }, slots: { icon: icon() }, onEmit: { Done: done },
        })
      default:
        return assertNever(toast)
    }
  },
})
