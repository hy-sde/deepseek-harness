/** Native-open feedback that survives the initiating panel: mobile success and all failures. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead, createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, IconWarningOutlineRegular, isMobileDevice, Toast,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime, PropsRenderSlots, PropsRenderFactories } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import { NS } from './locales.ts'
import type { OpenInAppOutcome } from './outcome.ts'

/** One announced gesture; `seq` keys the banner so a repeat restarts it. */
export type OpenInAppToastState = Exclude<OpenInAppOutcome, { kind: 'skipped' }> & { readonly seq: number }

/** Store every contribution reports into and the overlay entry reads. */
export interface OpenInAppToastSource {
  /** Current notice for the overlay entry, or null while none shows. */
  readonly sources: { readonly toast: HostObservable<OpenInAppToastState | null> }
  /**
   * Announce failures on every device and acknowledged opens or reveals on mobile.
   * Desktop successes and skipped gestures leave the current notice unchanged.
   * @param outcome - settled native-open result.
   */
  readonly report: (outcome: OpenInAppOutcome) => void
  /** Clear the shown notice. */
  readonly dismiss: () => void
}

/**
 * Create the one outcome store the overlay entry shows.
 * @returns the observable notice with its report and dismiss actions.
 */
export function createOpenInAppToastSource(): OpenInAppToastSource {
  const store = createSnapshotStore<OpenInAppToastState | null>(null)
  let seq = 0
  return {
    sources: { toast: store },
    report: (outcome) => {
      if (outcome.kind === 'skipped') return
      if (outcome.kind !== 'failed' && !isMobileDevice()) return
      seq += 1
      store.set({ ...outcome, seq })
    },
    dismiss: () => { store.set(null) },
  }
}

/** Props of the `shell.overlay` entry: the notice store, its dismissal, and localized copy. */
export type OpenInAppToastProps = PropsRuntime<'shell.overlay'> & PropsRenderSlots<never> & PropsRenderFactories
  & PropsLocale<typeof NS>
  & InjectFace<Omit<OpenInAppToastSource, 'report'>>

const ToastRead = atomRead('open-in-app/toast', (toast: OpenInAppToastState | null) => toast)

/**
 * Render a mobile handoff confirmation or a native-open failure.
 * @returns the banner on display, or null.
 */
export const OpenInAppToast = Html.component({
  name: 'OpenInAppToast',
  props: componentProps<OpenInAppToastProps>(),
  model: Schema.Null,
  message: Schema.Struct({ _tag: Schema.Literal('Dismiss') }),
  reads: { toast: { owner: ToastRead, select: (_model, props) => props.sources.toast } },
}).make({
  init: () => null,
  update: ($) => {
    $.props.dismiss()
    return $.model
  },
  view: (h) => {
    const toast = h.reads.toast
    if (toast === null) return h.span.attr('hidden', '')
    const { t } = h.props
    const key = `open-in-app-${String(toast.seq)}`
    let textKey: 'path.revealError' | 'path.openError' | 'path.opened' | 'path.revealed'
    if (toast.kind === 'failed') textKey = toast.failure === 'revealError' ? 'path.revealError' : 'path.openError'
    else textKey = toast.kind === 'opened' ? 'path.opened' : 'path.revealed'
    return toast.kind === 'failed'
      ? Toast(h, {
        key,
        props: { text: t(textKey) },
        slots: { icon: IconWarningOutlineRegular(h, {}) },
        onEmit: { Done: () => ({ _tag: 'Dismiss' as const }) },
      })
      : Toast(h, {
        key,
        props: { text: t(textKey), tone: 'success' as const },
        onEmit: { Done: () => ({ _tag: 'Dismiss' as const }) },
      })
  },
})
