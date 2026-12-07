/** Browser plugin owning ZIP download and Markdown copy state. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-commands/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps, IconCopyOutlineRegular, IconDownloadOutlineRegular, type IconComponent } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import { SessionLogDownloadController } from './controller.ts'
import { SessionMarkdownCopyController } from './copy-controller.ts'
import { SessionMarkdownCopyToast, type SessionMarkdownCopyToastInjected } from './CopyToast.ts'
import { SessionLogDownloadDialog, type SessionLogDownloadDialogInjected } from './Dialog.ts'
import { en, ja, es, fr, de, ru, pt, NS, zh, type SessionLogDownloadKey } from './locales.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    sessionLogDownload: SessionLogDownloadController
  }
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    'session-log-download': SessionLogDownloadKey
  }
}

export type { SessionLogDownloadEntry, SessionLogDownloadState } from './controller.ts'

/** One keyed menu glyph, ignoring the captured icon descriptor the owner passes. */
function contextMenuGlyph(name: string, glyph: IconComponent) {
  return Html.component({
    name,
    props: componentProps<ComposedProps<'contextMenu.icon', string, never, undefined, object>>(),
    model: Schema.Null,
    message: Schema.Never,
  }).make({
    init: () => null,
    update: $ => $.model,
    view: h => glyph(h, { props: {} }),
  })
}

export const inject = ['slots', 'locale', 'contextMenus']

/**
 * Provide the download controller and mount its modal, the Markdown copy
 * controller and its root toast, and the shared Session menu actions.
 * @param ctx - browser context carrying slots and locale services.
 */
export function apply(ctx: ClientContext): void {
  const controller = new SessionLogDownloadController()
  const copyController = new SessionMarkdownCopyController()
  ctx.provide('sessionLogDownload', controller)
  ctx.effect(() => async () => { await controller.dispose() }, 'session-log-download: browser download lifecycle')
  ctx.effect(() => async () => { await copyController.dispose() }, 'session-log-download: browser Markdown copy lifecycle')
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'session-log-download: browser dictionaries')
  const t = ctx.locale.bind(NS)
  ctx.slots.inject('contextMenu.icon', function* () {
    for (const [key, Icon] of Object.entries({
      'session-log-download.copy': IconCopyOutlineRegular,
      'session-log-download.download': IconDownloadOutlineRegular,
    })) yield ctx.slots.register({ name: 'contextMenu.icon', key }, contextMenuGlyph(key, Icon))
  })
  ctx.effect(() => ctx.contextMenus.register({
    id: 'session-log-download.export', target: 'sessionHeader', order: 100,
    observe: () => [controller.store, copyController.store, ctx.locale],
    resolve: ({ sessionId }) => [
      { id: 'copy', label: t('menu.copyMarkdown'), icon: { key: 'session-log-download.copy' },
        disabled: copyController.store.getSnapshot().copying, run: () => copyController.copy(sessionId) },
      { id: 'download', label: t('menu.download'), icon: { key: 'session-log-download.download' },
        disabled: controller.store.getSnapshot().bySession[sessionId]?.status === 'downloading',
        run: () => controller.download(sessionId) },
    ],
  }), 'session-log-download: Header exports')
  ctx.on('command/executed', (sessionId, commandName, result) => {
    if (commandName === 'export' && result.kind === 'success') void controller.download(sessionId)
  })
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'session-log-download.copy-toast',
    locale: NS,
    inject: (): SessionMarkdownCopyToastInjected => ({
      sources: { sessionMarkdownCopy: copyController.store },
      dismiss: () => { copyController.dismiss() },
    }),
  }, SessionMarkdownCopyToast))
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'session-log-download',
    locale: NS,
    inject: (): SessionLogDownloadDialogInjected => ({
      sources: { sessionLogDownload: controller.store },
      dismiss: (sessionId: SessionId) => { controller.dismiss(sessionId) },
    }),
  }, SessionLogDownloadDialog))
}

export type { SessionLogDownloadDialogInjected, SessionLogDownloadDialogProps } from './Dialog.ts'

export type { SessionMarkdownCopyToastInjected, SessionMarkdownCopyToastProps } from './CopyToast.ts'
