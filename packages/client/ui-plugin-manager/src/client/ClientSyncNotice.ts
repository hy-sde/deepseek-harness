/** This page's client plugin synchronization: an ongoing line while it runs, and the failures with a retry. */
import type { Html } from '@effect/ui/html'
import { Button, StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ClientEntryState } from '@deepseek-ai/dsh-client-modules/client'
import type { Translate } from './presentation.ts'
import css from './PluginManagerPage.module.css'

/**
 * Show what the page's module system reports; it is independent of the Host's bundle list.
 * @param h - the owning view helper.
 * @param props - the latest synchronization state, the page copy, and the retry.
 * @returns the status line, the failure notice, both, or nothing.
 */
export function ClientSyncNotice<Msg>(h: Html.H<Msg>, { sync, t, retry }: {
  readonly sync: ClientEntryState
  readonly t: Translate
  readonly retry: () => void
}) {
  return h.span.style({ display: 'contents' }).children(
    sync.syncing && h.p.class(css.status, css.statusWithDot).attr('role', 'status').children(
      StateDot(h, { key: 'syncing', props: { state: 'ongoing' } }),
      t('clientSyncing'),
    ),
    sync.failures.length === 0 ? null : h.div.class(css.failure).attr('data-client-sync-failure', '').children(
      h.p.class(css.statusWithDot).attr('role', 'alert').children(
        StateDot(h, { key: 'sync-failure', props: { state: 'error' } }),
        t('clientSyncFailed'),
      ),
      h.ul.children(sync.failures.map(failure => h.li.key(failure.id).children(`${failure.id}: ${failure.message}`))),
      Button(h, { variant: 'outline', size: 'sm' }).prop('disabled', sync.syncing)
        .on('click', () => { retry() }).children(t('clientSyncRetry')),
    ),
  )
}
