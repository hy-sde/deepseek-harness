/** Catalog query states shared by the task list, the detail, and the task tab. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Button, IconWarningOutlineRegular, StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import css from './TaskManagerPage.module.css'

/** Props of the catalog states: query state, shown content, and the retry action. */
export interface CatalogFeedbackProps {
  /** Catalog query state; loading and a failed read each render their own state. */
  readonly status: 'loading' | 'ready' | 'error'
  /**
   * Whether catalog content is on screen: shown content keeps a compact
   * failure notice beside it, while an empty panel centers its states.
   */
  readonly populated: boolean
  /** Reload the catalog after a query failure. */
  readonly onRetry: () => Promise<void>
  /** Localized copy. */
  readonly t: TranslateNS<'schedule.manager'>
}

/**
 * Render the catalog's loading and query-failure states.
 *
 * An empty panel centers a bare spinner while loading and the failure with its
 * retry; a panel that already shows content keeps a compact notice for a failed
 * refresh, and stays silent while a refresh loads, so the retained rows remain
 * readable. Deletion outcomes are not catalog states: the app-wide toast
 * announces them.
 * @param h - The owning component's native HTML helper.
 * @param props - Query state, whether content is shown, the retry action, and localized copy.
 * @returns The applicable states, or nothing while the catalog is ready.
 */
export function CatalogFeedback<Msg>(h: Html.H<Msg>, props: CatalogFeedbackProps): View.Content<Msg> {
  const { status, populated, onRetry, t } = props
  const failure = (() => {
    if (status !== 'error') return null
    if (populated) {
      return h.div.class(css.notice ?? false).children(
        h.p.attr('role', 'alert').children(t('list.error')),
        Button(h, { variant: 'outline', size: 'sm' }).on('click', () => { void onRetry() }).children(t('list.retry')),
      )
    }
    return h.div.class(css.empty ?? false).children(
      IconWarningOutlineRegular(h, { props: { size: 24, className: css.emptyGlyph } }),
      h.p.attr('role', 'alert').class(css.emptyTitle ?? false).children(t('list.error')),
      Button(h, { variant: 'outline', className: css.emptyAction })
        .on('click', () => { void onRetry() }).children(t('list.retry')),
    )
  })()
  return h.span.style({ display: 'contents' }).children(
    status === 'loading' && !populated
      ? h.div.class(css.empty ?? false).attr('role', 'status').attr('aria-label', t('list.loading'))
        .children(StateDot(h, { props: { state: 'ongoing' } }))
      : null,
    failure,
  )
}
