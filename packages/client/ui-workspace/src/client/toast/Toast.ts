/** One presentation Factory and the adapters for keyed Workspace notices. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  IconWarningOutlineRegular, Toast, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { ArchiveToastEntryProps, ToastEntryProps, WorkspaceToastProps } from '../contract/toast.ts'

const storeRead = atomRead('WorkspaceToast.store', (value: { archivedFilter?: 'default' | 'show' | 'only' }) => value)

/**
 * Render one notice using the shared Factory.
 * @param props - Keyed payload, injected display mapping, locale, and Factory renderer.
 * @returns The shared Toast occurrence.
 */
export const ToastEntry = Html.component({
  name: 'WorkspaceToastEntry',
  props: componentProps<ToastEntryProps<PropsRuntime<'workspace.toast'>>>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { dismissToast, display, t, renderFactorySlot, seq } = h.props
    const props = h.props as unknown as PropsRuntime<'workspace.toast'>
    return renderFactorySlot(h, 'workspace.toast.content', {
      ...display(props, t, dismissToast), seq, onDone: dismissToast,
    })
  },
})

/**
 * Keep the archive filter action reactive without subscribing unrelated notices.
 * @param props - Archive notice, display mapping, and the existing viewing store.
 * @returns The shared Toast occurrence with its current actions.
 */
export const ArchiveToastEntry = Html.component({
  name: 'WorkspaceArchiveToastEntry',
  props: componentProps<ArchiveToastEntryProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { store: { owner: storeRead, select: (_model, props) => props.store } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { dismissToast, display, filterAction, t, renderFactorySlot, seq } = h.props
    const archivedVisible = (h.reads.store.archivedFilter ?? 'default') !== 'default'
    const fields = display(h.props, t, dismissToast)
    return renderFactorySlot(h, 'workspace.toast.content', {
      ...fields,
      actions: [...fields.actions ?? [], ...archivedVisible ? [] : [filterAction(t, dismissToast)]],
      seq,
      onDone: dismissToast,
    })
  },
})

/**
 * Present plain display data with the shared primitive's timing and portal.
 * @param props - Localized display fields, display identity, and dismissal.
 * @returns One Toast, remounted only for a new display identity.
 */
export const WorkspaceToast = Html.component({
  name: 'WorkspaceToast',
  props: componentProps<WorkspaceToastProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { seq, text, tone, holdMs, actions, onDone } = h.props
    return Toast(h, {
      key: `workspace-toast-${String(seq)}`,
      props: {
        text,
        ...tone === 'success' ? { tone: 'success' as const } : {},
        ...holdMs === undefined ? {} : { holdMs },
        ...actions === undefined ? {} : { actions },
      },
      onEmit: { Done: () => { onDone(); return undefined } },
      slots: {
        icon: tone === 'warning' ? IconWarningOutlineRegular(h, {}) : undefined,
      },
    })
  },
})
