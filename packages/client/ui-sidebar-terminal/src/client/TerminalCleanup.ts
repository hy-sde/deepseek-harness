/** Failed background cleanup remains actionable after the originating tab disappears. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { TerminalCloseFailure } from '@deepseek-ai/dsh-api-terminal-controller/client'
import type { WebTerminalId } from '@deepseek-ai/dsh-api-terminal-controller/types'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from './locales.ts'
import css from './TerminalCleanup.module.css'

/** The model owns cleanup; this seat shows failures and requests retries. */
export interface TerminalCleanupInjected {
  readonly sources: { readonly closeFailures: ObservableSnapshot<readonly TerminalCloseFailure[]> }
  readonly retryClose: (id: WebTerminalId) => void
}

const failuresRead = atomRead('TerminalCleanup.failures', (value: readonly TerminalCloseFailure[]) => value)

/** Render failed cleanup tasks without recreating or blocking any sidebar tab. */
export const TerminalCleanup = Html.component({
  name: 'TerminalCleanup',
  props: componentProps<PropsRuntime<'shell.overlay'> & PropsLocale<'sidebarTerminal'> & InjectFace<TerminalCleanupInjected>>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { failures: { owner: failuresRead, select: (_model, props) => props.sources.closeFailures } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const failures = h.reads.failures
    if (failures.length === 0) return h.text('')
    return h.div.class(css.stack).children(...failures.map(failure => h.div.key(failure.id).class(css.notice).attr('role', 'alert').children(
      h.span.children(h.props.t('cleanupFailed', { title: failure.title, message: failure.message })),
      h.button.attr('type', 'button').on('click', () => { h.props.retryClose(failure.id); return undefined }).children(h.props.t('retry')),
    )))
  },
})
