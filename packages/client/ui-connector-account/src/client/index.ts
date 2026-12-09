/**
 * Connector account surfaces, browser half: follows the accounts CLI app plugins and MCP connectors register on the
 * Host and reports the notices of the operations this browser started. The surfaces read the shared copy from this
 * package's dictionary and each registrant's text from the Host.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { ConnectorAccountToastEntry } from './components.ts'
import { de, en, es, fr, ja, NS, pt, ru, zh } from './locales.ts'
import { BrowserAccounts } from './state.ts'
import type { ConnectorAccountFace } from './types.ts'

export type { ConnectorAccountKey } from './locales.ts'
export type {
  ConnectorAccountFace, ConnectorAccountNotice, ConnectorAccountsState, ConnectorBundleAccountFace,
} from './types.ts'

/** The `connectorAccounts` Remote that `dsh-api-remotes` mounts, and the services the slot registrations need. */
export const inject = ['remote', 'remote.connectorAccounts', 'slots', 'locale']

/**
 * Follow the registered connector accounts for one plugin lifetime and report their operation notices.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'connector-account: dictionaries')
  const remote = ctx.remote.connectorAccounts
  const browser = new BrowserAccounts(ctx, remote)
  ctx.effect(() => async () => { await browser.dispose() }, 'connector-account: stream')
  const face: ConnectorAccountFace = {
    sources: { connectorAccounts: browser.state },
    start: (key, operation) => remote.start(key, operation),
    cancel: (key, id) => remote.cancel(key, id),
    resolveText: text => ctx.locale.resolveText(text),
    follow: (key, id) => { browser.follow(key, id) },
    failed: () => { browser.failed() },
    dismissNotice: () => { browser.dismissNotice() },
  }
  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'connector-account.notice', locale: NS, inject: () => face,
  }, ConnectorAccountToastEntry)), 'connector-account: notice surface')
}
