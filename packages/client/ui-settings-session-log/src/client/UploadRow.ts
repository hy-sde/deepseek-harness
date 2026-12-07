/** General settings row and persistent shell notice for API log uploads. */

import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead, type ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { componentProps, Switch, Toast } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { UploadMutation, UploadSettings } from './upload-preference.ts'
import css from './UploadRow.module.css'

/** Accepted settings and mutation callbacks supplied by the plugin. */
export interface UploadInjected {
  sources: {
    upload: ObservableSnapshot<ConfigFormSnapshot<UploadSettings>>
    mutation: ObservableSnapshot<UploadMutation>
  }
  setEnabled(enabled: boolean): Promise<void>
  dismiss(): void
}

const Upload = atomRead('UploadRow.upload', (value: ConfigFormSnapshot<UploadSettings>) => value)
const Mutation = atomRead('UploadRow.mutation', (value: UploadMutation) => value)

const RowMessage = Schema.Struct({ _tag: Schema.Literal('SetEnabled'), enabled: Schema.Boolean })

/**
 * Render the accepted API upload state.
 * @param h - the native view helper.
 * @returns the bottom preference row.
 */
export const UploadRow = Html.component({
  name: 'UploadRow',
  props: componentProps<ComposedProps<'settings.general.item', string, never, undefined, UploadInjected, never, 'settings.sessionLog'>>(),
  model: Schema.Null,
  message: RowMessage,
  reads: {
    upload: { owner: Upload, select: (_model, props) => props.sources.upload },
    mutation: { owner: Mutation, select: (_model, props) => props.sources.mutation },
  },
}).make({
  init: () => null,
  update: ($, message) => {
    void $.props.setEnabled(message.enabled)
    return $.model
  },
  view: (h) => {
    const { t } = h.props
    const upload = h.reads.upload
    const busy = h.reads.mutation.busy
    return h.div.class(css.row).children(
      h.div.children(
        h.div.class(css.title).children(t('title')),
        h.div.class(css.description).children(t('description')),
      ),
      Switch(h, {
        checked: upload.value?.enabled === true,
        label: t('title'),
        disabled: busy || upload.status !== 'ready' || !upload.writable,
      }).on('click', { _tag: 'SetEnabled', enabled: upload.value?.enabled !== true }),
    )
  },
})

const ToastMessage = Schema.Struct({ _tag: Schema.Literal('Dismiss') })

/**
 * Keep the save outcome visible after settings closes.
 * @param h - the native view helper.
 * @returns the current toast, or nothing.
 */
export const UploadToast = Html.component({
  name: 'UploadToast',
  props: componentProps<ComposedProps<'shell.overlay', string, never, undefined, UploadInjected, never, 'settings.sessionLog'>>(),
  model: Schema.Null,
  message: ToastMessage,
  reads: { mutation: { owner: Mutation, select: (_model, props) => props.sources.mutation } },
}).make({
  init: () => null,
  update: ($, message) => {
    if (message._tag === 'Dismiss') $.props.dismiss()
    return $.model
  },
  view: (h) => {
    const { t } = h.props
    const state = h.reads.mutation
    return state.notice === null ? h.span.attr('hidden', '') : Toast(h, {
      key: String(state.sequence),
      props: {
        text: t(state.notice),
        ...state.notice === 'saved' ? { tone: 'success' as const } : {},
      },
      onEmit: { Done: () => ({ _tag: 'Dismiss' as const }) },
    })
  },
})
