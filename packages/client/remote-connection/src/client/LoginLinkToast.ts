/** Clipboard feedback that survives closing the settings panel. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps, IconWarningOutlineMedium, Toast } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { LoginLinkFace, LoginLinkState } from './login-link-controller.ts'

const ToastMessage = Schema.Union([Schema.Struct({ _tag: Schema.Literal('Dismissed') })])

/** Present successful and failed clipboard writes outside the settings panel. */
export const LoginLinkToast = Html.component({
  name: 'LoginLinkToast',
  props: componentProps<ComposedProps<'shell.overlay', string, never, undefined, LoginLinkFace, never, 'remoteConnection'>>(),
  model: Schema.Null,
  message: ToastMessage,
  reads: { link: { owner: atomRead('LoginLinkToast.state', (value: LoginLinkState) => value), select: (_model, props) => props.sources.loginLink } },
}).make({
  init: () => null,
  update: ($, message) => { if (message._tag === 'Dismissed') $.props.dismissCopyNotice($.reads.link.sequence)
    return $.model },
  view: (h) => {
    const state = h.reads.link
    if (state.notice === null) return h.span.attr('hidden', '')
    return Toast(h, {
      key: String(state.sequence),
      props: { text: h.props.t(state.notice), ...state.notice === 'linkCopied' ? { tone: 'success' as const } : {} },
      onEmit: { Done: () => ({ _tag: 'Dismissed' as const }) },
      ...state.notice === 'linkCopied' ? {} : { slots: { icon: IconWarningOutlineMedium(h, { props: {} }) } },
    })
  },
})
