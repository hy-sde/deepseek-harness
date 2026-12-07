/** Refresh failure feedback hosted outside the Plugins panel's lifetime. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps, IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { PluginManagerFace, PluginManagerState } from './manager-store.ts'
import { noticeText } from './presentation.ts'

/** The controller's shared notice source and dismissal action. */
export type PluginRefreshToastFace = Pick<PluginManagerFace, 'dismissNotice'> & {
  sources: Pick<PluginManagerFace['sources'], 'pluginManager'>
}

/** Render inputs bound from the shared controller and plugin dictionary. */
export type PluginRefreshToastProps = ComposedProps<
  'shell.overlay', string, never, undefined, PluginRefreshToastFace, never, 'pluginManager'
>

const Manager = atomRead('PluginRefreshToast.manager', (value: PluginManagerState) => value)

/**
 * Display refresh failures even after navigation leaves the Plugins panel.
 * @param h - the owning view helper.
 * @returns the refresh failure toast, or null for other notices.
 */
export const PluginRefreshToast = Html.component({
  name: 'PluginRefreshToast',
  props: componentProps<PluginRefreshToastProps>(),
  model: Schema.Null,
  message: Schema.Struct({ _tag: Schema.Literal('Dismiss') }),
  reads: { manager: { owner: Manager, select: (_model, props) => props.sources.pluginManager } },
}).make({
  init: () => null,
  update: ($, message) => {
    if (message._tag === 'Dismiss') $.props.dismissNotice()
    return $.model
  },
  view: (h) => {
    const { t } = h.props
    const notice = h.reads.manager.notice
    if (notice?.kind !== 'refresh-failed') return h.span.attr('hidden', '')
    return Toast(h, {
      key: String(notice.seq),
      props: { text: noticeText(notice, t) },
      slots: { icon: IconWarningOutlineRegular(h, {}) },
      onEmit: { Done: () => ({ _tag: 'Dismiss' as const }) },
    })
  },
})
