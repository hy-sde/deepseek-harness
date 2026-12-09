/**
 * Connector account surfaces, browser half: follows the accounts CLI app plugins and MCP connectors register on the
 * Host, shows each account's section as a Settings page, and reports the notices of the operations this browser
 * started. The surfaces read the shared copy from this package's dictionary and each registrant's text from the Host.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
// Type-only: the settings shell's SlotMap merge (the 'settings.section' entry).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { ConnectorAccountSectionEntry, ConnectorAccountToastEntry } from './components.ts'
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
 * Follow the registered connector accounts for one plugin lifetime: one Settings page per account, and the notices of
 * their operations.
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
  // One Settings page per account, following the registry: an account the Host withdraws takes its page with it.
  ctx.effect(() => {
    const shown = new Map<string, () => void>()
    const sync = (): void => {
      const accounts = browser.state.getSnapshot().accounts
      for (const [key, withdraw] of shown) {
        if (accounts.has(key)) continue
        withdraw()
        shown.delete(key)
      }
      for (const entry of accounts.values()) {
        if (shown.has(entry.key)) continue
        shown.set(entry.key, ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: `connector-account:${entry.key}`, order: 60, locale: NS,
          label: () => face.resolveText(entry.copy.title),
          inject: () => ({ ...face, account: entry.key }),
        }, ConnectorAccountSectionEntry)))
      }
    }
    sync()
    const stop = browser.state.subscribe(sync)
    return () => {
      stop()
      for (const withdraw of shown.values()) withdraw()
    }
  }, 'connector-account: account sections')
}
