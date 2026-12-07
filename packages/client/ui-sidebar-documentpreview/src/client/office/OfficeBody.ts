import { propsFamily } from '@deepseek-ai/dsh-client-store'
/** Office presents retained conversion results and font notices around the shared PDF view. */
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { Atom } from 'effect/reactivity'
import { UiAtom } from '@effect/ui'
import { Button, FileTypeIcon, classifyFileType, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { pathPartsOf } from '@deepseek-ai/dsh-util-workspace-path'
import type { PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type { DocumentBodyOwner, DocumentPreviewProps } from '../contract/document.ts'
import { hostFileOf } from '../rpc.ts'
import { LoadingIndicator } from '@deepseek-ai/dsh-client-ui-primitives'
import type { OfficeLoadInjected } from './face.ts'
import type { OfficeStore } from './store.ts'
import common from '../TextPreview.module.css'
import css from './OfficeBody.module.css'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    /** PDF presentation supplied with Office-owned converted bytes. */
    'sidebar.right.tab.document.office.pdf': {
      kind: 'keyed'
      scope: 'session'
      owner: DocumentBodyOwner
    }
  }
}

/** Office loading callbacks supplied by the registration's services. */
export interface OfficeBodyInjected extends OfficeLoadInjected {
  /** @param tab - owning tab. @param signal - tab lifetime, including hidden bodies. */
  readonly retainTab: (tab: DocumentPreviewProps['tabId'], signal: AbortSignal) => void
}

/** Office body inputs and its private PDF child. */
export type OfficeBodyProps = DocumentPreviewProps & PropsStore<OfficeStore> & OfficeBodyInjected
  & PropsLocale<'sidebarOffice'> & PropsRenderSlots<'sidebar.right.tab.document.office.pdf'> & PropsRenderFactories

const OfficeViewRead = UiAtom.family(propsFamily((props: OfficeBodyProps) => Atom.map(props.store, state => state.byTab[props.tabId])), {
  name: 'sidebarOffice/view',
})

/** One conversion request; the retained result belongs to its revision. */
interface LoadArgs {
  readonly request: Extract<DocumentBodyOwner['content'], { kind: 'renderer' }> | undefined
  readonly resourceAddress: string
  readonly tabId: DocumentPreviewProps['tabId']
  readonly signal: AbortSignal
  readonly load: OfficeBodyInjected['load']
  readonly settled: boolean
}

const LoadOffice = Mount.make('OfficeBody.Load', {
  args: {
    value: componentProps<LoadArgs>(),
  },
}, (node: HTMLElement, rect: { readonly value: LoadArgs }, changes) => Effect.scoped(Effect.gen(function*() {
  const initial = rect.value
  void node
  let controller: AbortController | undefined
  const run = (args: LoadArgs): void => {
    controller?.abort()
    if (args.request === undefined || args.settled || args.signal.aborted) return
    const lifetime = new AbortController()
    controller = lifetime
    args.load(args.tabId, args.request.revision, hostFileOf(args.resourceAddress),
      AbortSignal.any([lifetime.signal, args.signal]), args.request.loaded, args.request.failed)
  }
  run(initial)
  yield* Effect.addFinalizer(() => Effect.sync(() => { controller?.abort() }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { run(next.value) }))
  return Component.noop
})))

const OfficeMessage = UiSchema.TaggedEnum({ Retry: {} })

/**
 * Load one Office revision and preserve its result while its tab remains open.
 */
export const OfficeBody = Html.component({
  name: 'OfficeBody',
  props: componentProps<OfficeBodyProps>(),
  model: Schema.Null,
  message: OfficeMessage,
  reads: {
    view: { owner: OfficeViewRead, select: (_model, props) => props },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const request = props.content.kind === 'renderer' ? props.content : undefined
    const held = h.reads.view
    const view = held?.revision === request?.revision ? held : undefined
    const settled = view?.file !== undefined || view?.failure !== undefined
    const file = view?.file
    const body = h.div
      .style({ display: 'contents' })
      .onMount(LoadOffice({ value: {
        request,
        resourceAddress: props.resourceAddress,
        tabId: props.tabId,
        signal: props.signal,
        load: props.load,
        settled,
      } }))
    if (request === undefined) return body
    if (view?.failure !== undefined) {
      const { name } = pathPartsOf(props.resourceAddress)
      return body.children(
        h.div.class(common.empty).attr('data-textpreview-failed', view.failure.code).children(
          FileTypeIcon(h, { props: { kind: classifyFileType(name), size: 36 } }),
          h.p.class(common.emptyLine).children(view.failure.message),
          Button(h, { size: 'sm' }).on('click', () => { request.reload() }).children(props.t('retry')),
        ),
      )
    }
    if (file === undefined) return body.children(LoadingIndicator(h, { label: props.t('loading') }))
    return body.children(
      h.div.class(css.body).children(
        props.renderSlot(h, 'sidebar.right.tab.document.office.pdf', {
          ...props,
          content: { kind: 'bytes', data: file.data },
        }, { entryKey: '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/office' }),
      ),
    )
  },
})
