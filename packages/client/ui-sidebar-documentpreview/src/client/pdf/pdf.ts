/** PDF page presentation; binary content and tab information come from the document owner. */
import { Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Atom } from 'effect/reactivity'
import { UiAtom } from '@effect/ui'
import { SnapshotAtoms, atomRead, createSnapshotStore, type SnapshotStore, propsFamily } from '@deepseek-ai/dsh-client-store'
import { Button, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type { DocumentPreviewProps } from '../contract/document.ts'
import type { PdfStore, PdfView } from './store.ts'
import { renderPdfPage, type PdfDocument } from './document.ts'
import { openPdf } from './runtime.ts'
import { PdfWorkerFailure } from './errors.ts'
import { pdfTextRenderer } from './text.ts'
import type * as ZoomViewportModule from '../contract/zoom/ZoomViewport.ts'
import type { ZoomLabels, ZoomPreference } from '../contract/zoom/types.ts'
import type {} from './locales.ts'
import css from './PdfBody.module.css'

/** A record's viewing preferences survive body unmounts and leave with the tab. */
export interface PdfBodyInjected {
  /**
   * Retain viewing preferences until the tab record ends.
   * @param tabId - owning tab.
   * @param signal - tab-record lifetime, not body visibility.
   */
  readonly retainTab: (tabId: DocumentPreviewProps['tabId'], signal: AbortSignal) => void
}

/**
 * Standard document props plus the PDF entry's locale, viewing store, lifetime
 * callback, and zoom viewport. The eager registration supplies the viewport so
 * the lazy PDF chunk shares no module with the entry chunk.
 */
export type PdfBodyProps = DocumentPreviewProps & PropsLocale<'sidebarPdf'> & PropsStore<PdfStore> & PdfBodyInjected & {
  readonly ZoomViewport: typeof ZoomViewportModule.ZoomViewport
}

/** One tab's last visible page and zoom, or the initial page. */
const PdfViewRead = UiAtom.family(propsFamily((props: PdfBodyProps) => Atom.map(props.store,
  state => state.byTab[props.tabId] ?? { page: 1 })), {
  name: 'sidebarPdf/view',
})

/** Local rendering facts shared by the scrollport and its pages. */
const LiveRead = atomRead('sidebarPdf/live', (live: { pageWidth: number | undefined; renderZoom: number }) => live)

type LoadState =
  | { readonly kind: 'loaded'; readonly data: Uint8Array<ArrayBuffer>; readonly document: PdfDocument }
  | { readonly kind: 'failed'; readonly data: Uint8Array<ArrayBuffer>; readonly error: unknown }

const DEFAULT_PDF_VIEW: PdfView = { page: 1 }
const FIT_WIDTH: ZoomPreference = { kind: 'fit-width' }

const PdfMessage = UiSchema.TaggedEnum({
  Loaded: { data: componentProps<Uint8Array<ArrayBuffer>>(), document: componentProps<PdfDocument>() },
  Failed: { data: componentProps<Uint8Array<ArrayBuffer>>(), error: Schema.Unknown },
  Retry: {},
})

const OpenPdf = Mount.makeStream('PdfBody.Open', {
  args: {
    data: componentProps<Uint8Array<ArrayBuffer>>(),
    signal: Schema.Unknown,
    attempt: Schema.Number,
  },
}, (node: HTMLElement, initial, changes) => Stream.callback<typeof PdfMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
  void node
  let controller: AbortController | undefined
  let dispose: (() => Promise<void>) | undefined
  const start = (data: Uint8Array<ArrayBuffer>, signal: AbortSignal): void => {
    controller?.abort()
    if (signal.aborted) return
    void dispose?.()
    const lifetime = new AbortController()
    controller = lifetime
    const renderSignal = AbortSignal.any([lifetime.signal, signal])
    const session = openPdf(data, renderSignal, (error) => {
      if (!renderSignal.aborted) Queue.offerUnsafe(queue, PdfMessage.Failed({ data, error }))
    })
    dispose = session.dispose
    void session.document.then(
      (document) => { if (!renderSignal.aborted) Queue.offerUnsafe(queue, PdfMessage.Loaded({ data, document })) },
      (error: unknown) => { if (!renderSignal.aborted) Queue.offerUnsafe(queue, PdfMessage.Failed({ data, error })) },
    )
  }
  let current = initial
  start(initial.data, initial.signal as AbortSignal)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    controller?.abort()
    void dispose?.()
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const changed = next.data !== current.data || next.attempt !== current.attempt
    current = next
    if (changed) start(next.data, next.signal as AbortSignal)
  }))
  return Component.noop
}))))

/**
 * Present a PDF with tab-local viewing preferences and component-owned rendering resources.
 */
export const PdfBody = Html.component({
  name: 'PdfBody',
  props: componentProps<PdfBodyProps>(),
  model: componentProps<{
    load: LoadState | undefined
    attempt: number
    pageWidth: SnapshotStore<number | undefined>
    renderZoom: SnapshotStore<number>
    live: Atom.Atom<{ pageWidth: number | undefined; renderZoom: number }>
  }>(),
  message: PdfMessage,
  reads: {
    view: { owner: PdfViewRead, select: (_model, props) => props },
    live: { owner: LiveRead, select: (model, _props) => model.live },
  },
}).make({
  init: () => {
    const pageWidth = createSnapshotStore<number | undefined>(undefined, { flush: 'sync' })
    const renderZoom = createSnapshotStore(1, { flush: 'sync' })
    const atoms = new SnapshotAtoms()
    return {
      load: undefined,
      attempt: 0,
      pageWidth,
      renderZoom,
      live: Atom.readable(get => ({ pageWidth: get(atoms.of(pageWidth)), renderZoom: get(atoms.of(renderZoom)) })),
    }
  },
  update: ($, message) => {
    switch (message._tag) {
      case 'Loaded': return { ...$.model, load: { kind: 'loaded', data: message.data, document: message.document } }
      case 'Failed': return { ...$.model, load: { kind: 'failed', data: message.data, error: message.error } }
      case 'Retry': return { ...$.model, attempt: $.model.attempt + 1, load: undefined }
    }
  },
  subscriptions: $ => [
    Subscription.make('retain', $.props.tabId, () => Stream.fromEffect(
      Effect.sync(() => { $.props.retainTab($.props.tabId, $.props.signal) }),
    ).pipe(Stream.drain)),
  ],
  view: (h, model) => {
    const props = h.props
    const { t } = props
    const view = h.reads.view ?? DEFAULT_PDF_VIEW
    const live = h.reads.live
    const data = props.content.kind === 'bytes' ? props.content.data : undefined
    const preference = view.zoom ?? FIT_WIDTH
    const labels: ZoomLabels = {
      controls: t('zoomControls'), menu: t('zoomMenu'), out: t('zoomOut'), into: t('zoomIn'),
      fitWidth: t('zoomFitWidth'), value: percent => t('zoomValue', { percent }),
    }
    if (data === undefined) return h.p.class(css.status).attr('role', 'alert').children(t('unsupported'))
    if (model.load === undefined || model.load.data !== data) {
      return h.div
        .attr('data-pdf-loading', '')
        .onMount(OpenPdf({ data, signal: props.signal, attempt: model.attempt }))
        .children(t('loading'))
    }
    if (model.load.kind === 'failed') {
      return h.div.class(css.status).attr('role', 'alert').children(
        h.span.children(failureText(model.load.error, t)),
        Button(h, { size: 'sm' }).on('click', PdfMessage.Retry()).children(t('retry')),
      )
    }
    const document = model.load.document
    const pages = h.section.class(css.body).attr('data-pdf-preview', '').children(
      Array.from({ length: document.numPages }, (_, index) => PdfPage(h, {
        key: String(index),
        props: {
          document,
          page: index + 1,
          requested: index === 0 || view.page === index + 1,
          onVisible: (page) => { props.actions.page(props.tabId, page) },
          signal: props.signal,
          onWidth: index === 0 ? (width) => { model.pageWidth.set(width) } : undefined,
          zoom: live.renderZoom,
          t,
        },
      })),
    )
    return props.ZoomViewport(h, {
      props: {
        preference,
        intrinsicWidth: live.pageWidth,
        horizontalInset: 24,
        labels,
        signal: props.signal,
        scrollportRef: props.scrollportRef,
        onPreference: (value) => { props.actions.zoom(props.tabId, value) },
        onRenderZoom: (zoom) => { model.renderZoom.set(zoom) },
      },
      slots: { content: pages as never },
    })
  },
})

const PdfPageMessage = UiSchema.TaggedEnum({
  Visible: { visible: Schema.Boolean },
  Requested: {},
  Width: { width: Schema.Number },
  Ready: {},
  Failed: { error: Schema.Unknown },
  Retry: {},
})

const ObservePage = Mount.makeStream('PdfPage.Observe', {
  args: { page: Schema.Number, ready: Schema.Boolean },
}, (node: HTMLElement, _initial, _changes) => Stream.callback<typeof PdfPageMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
  if (typeof IntersectionObserver === 'undefined') {
    Queue.offerUnsafe(queue, PdfPageMessage.Visible({ visible: true }))
    Queue.offerUnsafe(queue, PdfPageMessage.Requested())
    return
  }
  let disposed = false
  const observer = new IntersectionObserver((entries) => {
    if (disposed) return
    const intersects = entries.some(entry => entry.isIntersecting)
    Queue.offerUnsafe(queue, PdfPageMessage.Visible({ visible: intersects }))
    if (intersects) Queue.offerUnsafe(queue, PdfPageMessage.Requested())
  }, { rootMargin: '100% 0px' })
  observer.observe(node)
  yield* Effect.addFinalizer(() => Effect.sync(() => { disposed = true; observer.disconnect() }))
  yield* Effect.never
  return Component.noop
}))))

const RenderPage = Mount.makeStream('PdfPage.Render', {
  args: {
    document: componentProps<PdfDocument>(),
    page: Schema.Number,
    requested: Schema.Boolean,
    visible: Schema.Boolean,
    zoom: Schema.Number,
    signal: Schema.Unknown,
    attempt: Schema.Number,
  },
}, (node: HTMLElement, initial, changes) => Stream.callback<typeof PdfPageMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
  const canvas = node.querySelector<HTMLCanvasElement>('[data-pdf-canvas]')
  const text = node.querySelector<HTMLDivElement>('[data-pdf-text]')
  if (canvas === null) return
  let renderedZoom: number | undefined
  let pending: Promise<void> = Promise.resolve()
  let lifetime: AbortController | undefined
  let textTask: ReturnType<ReturnType<typeof pdfTextRenderer>> | undefined
  const render = (args: typeof initial): void => {
    if (!args.requested) return
    if (renderedZoom !== undefined && (!args.visible || renderedZoom === args.zoom)) return
    lifetime?.abort()
    const controller = new AbortController()
    lifetime = controller
    const renderSignal = AbortSignal.any([controller.signal, args.signal as AbortSignal])
    let newText: typeof textTask
    pending = pending.then(async () => {
      renderSignal.throwIfAborted()
      const buffer = canvas.ownerDocument.createElement('canvas')
      try {
        const size = await renderPdfPage(args.document, args.page, buffer, renderSignal, window.devicePixelRatio * args.zoom,
          textTask === undefined && text !== null ? (pdfPage, viewport) => {
            newText = pdfTextRenderer(text)(pdfPage, viewport)
            return newText
          } : undefined)
        renderSignal.throwIfAborted()
        const context = canvas.getContext('2d')
        if (context === null) throw new Error('PDF canvas has no 2D context')
        canvas.width = buffer.width
        canvas.height = buffer.height
        canvas.style.setProperty('--pdf-page-width', `${size.width}px`)
        canvas.style.setProperty('--pdf-page-height', `${size.height}px`)
        context.drawImage(buffer, 0, 0)
        textTask ??= newText
        newText = undefined
        renderedZoom = args.zoom
        Queue.offerUnsafe(queue, PdfPageMessage.Width({ width: size.width }))
        Queue.offerUnsafe(queue, PdfPageMessage.Ready())
      } finally {
        buffer.width = 0
        buffer.height = 0
        newText?.cancel()
      }
    }).catch((error: unknown) => {
      if (!renderSignal.aborted) Queue.offerUnsafe(queue, PdfPageMessage.Failed({ error }))
    })
  }
  render(initial)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    lifetime?.abort()
    textTask?.cancel()
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { render(next) }))
  return Component.noop
}))))

/**
 * One PDF page: lazy observation, cancellable rendering, and its text layer.
 */
const PdfPage = Html.component({
  name: 'PdfPage',
  props: componentProps<{
    readonly document: PdfDocument
    readonly page: number
    readonly requested: boolean
    readonly onVisible: (page: number) => void
    readonly signal: AbortSignal
    readonly onWidth: ((width: number) => void) | undefined
    readonly zoom: number
  } & PropsLocale<'sidebarPdf'>>(),
  model: Schema.Struct({
    width: Schema.UndefinedOr(Schema.Number),
    requested: Schema.Boolean,
    visible: Schema.Boolean,
    state: Schema.Literals(['loading', 'ready']),
    failure: Schema.UndefinedOr(Schema.Unknown),
    attempt: Schema.Number,
  }),
  message: PdfPageMessage,
}).make({
  init: $ => ({
    width: undefined,
    requested: $.props.requested,
    visible: $.props.requested,
    state: 'loading' as const,
    failure: undefined,
    attempt: 0,
  }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Visible': return { ...$.model, visible: message.visible, ...(message.visible ? { requested: true } : {}) }
      case 'Requested': {
        if (!$.model.requested) return { ...$.model, requested: true }
        $.props.onVisible($.props.page)
        return $.model
      }
      case 'Width': {
        $.props.onWidth?.(message.width)
        return { ...$.model, width: message.width }
      }
      case 'Ready': return { ...$.model, state: 'ready', failure: undefined }
      case 'Failed': return { ...$.model, failure: message.error }
      case 'Retry': return { ...$.model, attempt: $.model.attempt + 1, failure: undefined }
    }
  },
  view: (h, model) => {
    const { page, t } = h.props
    const showCanvas = model.failure === undefined && model.state === 'ready'
    const requestedRole = model.requested ? 'status' : undefined
    const requestedAria = model.requested ? t('rendering') : undefined
    return h.div.class(css.page).attr('data-pdf-page', String(page)).children(
      h.div.attr('data-pdf-observer', '').onMount(ObservePage({ page, ready: model.state === 'ready' })),
      model.failure === undefined && model.state !== 'ready'
        ? h.div.class(css.placeholder)
          .attr('role', requestedRole)
          .attr('aria-label', requestedAria)
        : null,
      model.failure !== undefined
        ? h.div.class(css.status).attr('role', 'alert').children(
          h.span.children(failureText(model.failure, t)),
          Button(h, { size: 'sm' }).on('click', PdfPageMessage.Retry()).children(t('retry')),
        )
        : null,
      h.div
        .class(css.surface)
        .attr('data-document-zoom-surface', '')
        .style({ '--document-zoom-width': `${model.width ?? 0}px` })
        .attr('hidden', showCanvas ? undefined : 'hidden')
        .onMount(RenderPage({
          document: h.props.document,
          page,
          requested: model.requested,
          visible: model.visible,
          zoom: h.props.zoom,
          signal: h.props.signal,
          attempt: model.attempt,
        }))
        .children(
          h.canvas.class(css.canvas).attr('data-pdf-canvas', '').attr('role', 'img').attr('aria-label', t('pageImage', { page })),
          h.div.class(css.text).attr('data-pdf-text', ''),
        ),
    )
  },
})

function failureText(error: unknown, t: PropsLocale<'sidebarPdf'>['t']): string {
  if (error instanceof PdfWorkerFailure) return t('workerFailed')
  if (error instanceof Error && error.name === 'PasswordException') return t('password')
  return t('failed', { message: error instanceof Error ? error.message : String(error) })
}
