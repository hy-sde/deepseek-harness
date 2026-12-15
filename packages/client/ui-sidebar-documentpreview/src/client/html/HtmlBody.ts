/** Static or interactive HTML in an opaque iframe, without parent application access. */
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { atomRead, type ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { View } from '@effect/ui'
import type { DocumentPreviewProps } from '../contract/document.ts'
import { LoadingIndicator } from '@deepseek-ai/dsh-client-ui-primitives'
import { createHtmlDocument } from './bootstrap.ts'
import { createBasicHtmlDocument } from './basic-document.ts'
import { packHtml } from './pack.ts'
import { createReadHtmlRelative } from './read-relative.ts'
import type { ReadHtmlRelated } from './read-relative.ts'
import type {} from './locales.ts'
import css from './HtmlBody.module.css'

/** Related-file reader and accepted preview mode supplied by the plugin. */
export interface HtmlBodyInjected {
  readonly sources: { readonly interactivePreview: ObservableSnapshot<boolean> }
  /** Ordinary Remote callback bound by this renderer's Slot inject. */
  readonly readRelated: ReadHtmlRelated
}

/** Standard document inputs plus this renderer's dictionary. */
export type HtmlBodyProps = DocumentPreviewProps & PropsLocale<'documentHtml'> & InjectFace<HtmlBodyInjected>

const InteractivePreviewRead = atomRead('documentHtml/interactive', (value: boolean) => value)

const PackMessage = UiSchema.TaggedEnum({
  Ready: { data: componentProps<Uint8Array<ArrayBuffer>>(), url: Schema.String },
  Failed: { data: componentProps<Uint8Array<ArrayBuffer>>() },
})

const PackFrame = Mount.makeStream('HtmlBody.Pack', {
  args: {
    data: componentProps<Uint8Array<ArrayBuffer>>(),
    resourceAddress: Schema.String,
    readRelated: Schema.Unknown,
    addResource: Schema.Unknown,
    setResources: Schema.Unknown,
    signal: Schema.Unknown,
  },
}, (node: HTMLElement, initial, changes) => Stream.callback<typeof PackMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
  void node
  let url: string | undefined
  let controller = new AbortController()
  let resources = new Set<string>()
  let current: typeof initial = initial
  const open = (data: Uint8Array<ArrayBuffer>, readRelated: ReadHtmlRelated, resourceAddress: string): void => {
    controller.abort()
    controller = new AbortController()
    resources = new Set()
    if (url !== undefined) URL.revokeObjectURL(url)
    url = undefined
    const signal = current.signal as AbortSignal
    const setResources = current.setResources as (addresses: readonly string[]) => void
    const addResource = current.addResource as (address: string) => void
    const readRelative = createReadHtmlRelative(readRelated, resourceAddress, signal, (address) => {
      resources.add(address)
      addResource(address)
    })
    void (async () => {
      try {
        const bundle = await packHtml(data, readRelative, controller.signal)
        controller.signal.throwIfAborted()
        const html = createHtmlDocument(bundle)
        url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
        Queue.offerUnsafe(queue, PackMessage.Ready({ data, url }))
      } catch {
        if (!controller.signal.aborted) Queue.offerUnsafe(queue, PackMessage.Failed({ data }))
      } finally {
        if (!controller.signal.aborted && !signal.aborted) setResources([...resources])
      }
    })()
  }
  open(initial.data, initial.readRelated as ReadHtmlRelated, initial.resourceAddress)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    controller.abort()
    if (url !== undefined) URL.revokeObjectURL(url)
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const changed = next.data !== current.data || next.resourceAddress !== current.resourceAddress
        || next.readRelated !== current.readRelated
    current = next
    if (changed) open(next.data, next.readRelated as ReadHtmlRelated, next.resourceAddress)
  }))
  return Component.noop
}))))

const ClearResources = Mount.make('HtmlBody.ClearResources', { args: { setResources: componentProps<(addresses: readonly string[]) => void>() } },
  (_node: HTMLElement, initial: { setResources: (addresses: readonly string[]) => void }) => Effect.sync(() => {
    initial.setResources([])
    return Component.noop
  }))

/** Props of one packed interactive frame. */
interface InteractiveFrameProps {
  readonly data: Uint8Array<ArrayBuffer>
  readonly resourceAddress: string
  readonly readRelated: ReadHtmlRelated
  readonly addResource: (address: string) => void
  readonly setResources: (addresses: readonly string[]) => void
  readonly signal: AbortSignal
  readonly frameName: string
  readonly t: HtmlBodyProps['t']
}

const InteractiveFrame = Html.component({
  name: 'HtmlBody.Interactive',
  props: componentProps<InteractiveFrameProps>(),
  model: componentProps<{
    frame: { data: Uint8Array<ArrayBuffer>; url: string }
      | { data: Uint8Array<ArrayBuffer>; url: undefined } | undefined
  }>(),
  message: PackMessage,
}).make({
  init: () => ({ frame: undefined }),
  update: (_$, message) => {
    switch (message._tag) {
      case 'Ready': return { frame: { data: message.data, url: message.url } }
      case 'Failed': return { frame: { data: message.data, url: undefined } }
    }
  },
  view: (h, model) => {
    const props = h.props
    const frame = model.frame
    const body: View.Content<typeof PackMessage.Type> = (() => {
      if (frame === undefined || frame.data !== props.data) return LoadingIndicator(h, { label: props.t('loading') })
      if (frame.url === undefined) return h.p.class(css.status).attr('role', 'alert').children(props.t('failed'))
      return h.iframe
        .key(frame.url)
        .attr('name', props.frameName)
        .class(css.frame)
        .attr('src', frame.url)
        .attr('sandbox', 'allow-scripts')
        .attr('title', props.t('frame'))
        .attr('data-html-preview', '')
    })()
    return h.div.style({ display: 'contents' })
      .onMount(PackFrame({
        data: props.data,
        resourceAddress: props.resourceAddress,
        readRelated: props.readRelated,
        addResource: props.addResource,
        setResources: props.setResources,
        signal: props.signal,
      }))
      .children(body)
  },
})

/** Static preview mounts a separate browsing context so a mode change retires running scripts. */
function basicFrame<Msg>(h: Html.H<Msg>, data: Uint8Array<ArrayBuffer>, frameName: string, t: HtmlBodyProps['t']): View.Content<Msg> {
  let html: string | undefined
  try {
    html = createBasicHtmlDocument(data)
  } catch {
    // Malformed UTF-8 files cannot produce a document.
    html = undefined
  }
  if (html === undefined) return h.p.class(css.status).attr('role', 'alert').children(t('failed'))
  return h.iframe
    .attr('name', frameName)
    .class(css.frame)
    .attr('srcdoc', html)
    .attr('sandbox', '')
    .attr('title', t('frame'))
    .attr('data-html-preview', '')
}

/**
 * Render complete HTML with the standard file and tab hooks.
 */
export const HtmlBody = Html.component({
  name: 'HtmlBody',
  props: componentProps<HtmlBodyProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { interactive: { owner: InteractivePreviewRead, select: (_model, props) => props.sources.interactivePreview } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { content, resourceAddress, readRelated, addResource, setResources, signal, tabId, t } = h.props
    const interactive = h.reads.interactive
    if (content.kind !== 'bytes') return h.span.attr('hidden', '')
    const frameName = `dsh-sidebar-html-${tabId}`
    if (!interactive) {
      return h.div
        .style({ display: 'contents' })
        .onMount(ClearResources({ setResources }))
        .children(basicFrame(h, content.data, frameName, t))
    }
    return InteractiveFrame(h, {
      props: { data: content.data, resourceAddress, readRelated, addResource, setResources, signal, frameName, t },
    })
  },
})
