/** The Chat view slot entry: scroll ownership, rail, aside, flow, text interaction, and file-open feedback. */
import { Command, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import type { PendingSubmission } from '@deepseek-ai/dsh-api-session-controller/client'
import type { InboxState } from '@deepseek-ai/dsh-agent/types'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-session-turn-outline/client'
import type {} from '@deepseek-ai/dsh-graph-projection/types'
import type { SessionProjectionMap, SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import { selectSessionDirectory } from '@deepseek-ai/dsh-api-session-controller/client/directories'
import {
  atomRead, createSnapshotStore, shallowEqual, SnapshotAtoms,
  type SnapshotStore,
} from '@deepseek-ai/dsh-client-store'
import {
  Modal, Button, IconChevronDownOutlineRegular, FenceCodeBlock, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  FenceCodeBlockProps, MarkdownDelegate, MarkdownMenuTarget,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { fileMediaUrl, resolveWorkspacePath, sessionFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import type { View } from '@effect/ui'
import type { NodeKey, RenderEntry } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ChatScrollInput, ChatScrollState } from './chat-scroll.ts'
import { ChatScrollController } from './chat-scroll.ts'
import { TextInteraction, type ActiveTextInteraction } from './text-interaction.ts'
import type { ChatViewSlotProps, FlowMotionRows, OpenFileOptions } from '../contract/slots.ts'
import type { ChatSnapshot } from '../contract/snapshot.ts'
import type { ChatPresentationPolicy } from '../presentation-policy.ts'
import { AgentGraphItem } from './AgentGraphItem.ts'
import { ChatAside } from './ChatAside.ts'
import { TurnNavigator } from './TurnNavigator.ts'
import { mergeTurnRailItems, type TurnRailItem } from './turn-rail-items.ts'
import { markdownLabels } from '../markdown-labels.ts'
import css from './ChatView.module.css'

/** How long fold transitions stay enabled after a Turn stops running. */
const MOTION_TAIL_MS = 800

/** Message-free fence content for callers whose own message union must stay untouched. */
const FenceCodeContent = Html.component({
  name: 'FenceCodeContent',
  props: componentProps<FenceCodeBlockProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => FenceCodeBlock(h, h.props),
})

/** Row transitions before the scroll controller mounts: visibility applies immediately. */
const FALLBACK_MOTION: FlowMotionRows = {
  collapse: (_element, done) => { done() },
  reveal: () => {},
  cancelMotion: () => {},
  hideNow: (_element, commit) => { commit() },
}

/** One file-open request queued by a Markdown link or resolver. */
export interface FileRequest {
  readonly seq: number
  readonly path: string
  readonly options?: OpenFileOptions | undefined
}

/** Local state of the in-page file-open failure dialog. */
interface FileOpenState {
  readonly seq: number
  readonly path: string
  readonly busy: boolean
  readonly error: string | null
}

/** Mutable native handles one Chat occurrence owns for its whole lifetime. */
interface ChatViewHandles {
  readonly holder: { controller: ChatScrollController | null }
  readonly interaction: TextInteraction
  readonly atoms: SnapshotAtoms
  readonly requests: SnapshotStore<FileRequest | null>
  requestSeq: number
}

interface ChatViewState {
  readonly handles: ChatViewHandles
  readonly scroll: ChatScrollState
  readonly file: FileOpenState
  readonly motionTail: boolean
}

const INITIAL_SCROLL: ChatScrollState = {
  initialized: false, followingTail: true, activeTurn: null, busyTurn: null,
  historyInputHeld: false, historyProcessing: false, historyPending: false,
}

const Noop = { _tag: 'Noop' } as const

const FileMessage = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Request'), seq: Schema.Number, path: Schema.String, options: Schema.optional(Schema.Unknown) }),
  Schema.Struct({ _tag: Schema.Literal('Settled'), seq: Schema.Number, error: Schema.optional(Schema.String) }),
  Schema.Struct({ _tag: Schema.Literal('Close') }),
])

const ChatMessage = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Scroll'), state: componentProps<ChatScrollState>() }),
  Schema.Struct({ _tag: Schema.Literal('MotionTail'), active: Schema.Boolean }),
  FileMessage,
  Schema.Struct({ _tag: Schema.Literal('Noop') }),
])

const ScrollArgs = Schema.Struct({ handles: componentProps<ChatViewHandles>(), input: componentProps<ChatScrollInput>() })

const ScrollBind = Mount.makeStream('ChatView.Scroll', { args: ScrollArgs }, (element: HTMLElement, initial, changes) =>
  Stream.callback<ChatScrollState>(queue => Effect.scoped(Effect.gen(function*() {
    const holder = initial.handles.holder
    let controller = holder.controller
    if (controller === null) {
      controller = new ChatScrollController(initial.input, (next) => { Queue.offerUnsafe(queue, next) })
      holder.controller = controller
      controller.listRef(element)
      controller.columnRef(element.querySelector<HTMLElement>('[data-chat-flow]'))
      controller.historyEdgeRef(element.querySelector<HTMLElement>('[data-chat-history-edge]'))
      const release = controller.mount()
      yield* Effect.addFinalizer(() => Effect.sync(() => {
        release()
        if (holder.controller === controller) holder.controller = null
      }))
      Queue.offerUnsafe(queue, controller.snapshot)
    }
    controller.commit(initial.input)
    yield* Stream.runForEach(changes, next => Effect.sync(() => { controller?.commit(next.input) }))
  }))),
)

const InteractionArgs = Schema.Struct({
  handles: componentProps<ChatViewHandles>(),
  input: componentProps<{ dispatchInteraction: ChatViewSlotProps['dispatchInteraction']; ids: readonly string[]; active: string | null }>(),
})

const InteractionBind = Mount.make('ChatView.Interaction', { args: InteractionArgs }, (element: HTMLElement, initial, changes) =>
  Effect.scoped(Effect.gen(function*() {
    const interaction = initial.handles.interaction
    const root = element.querySelector<HTMLElement>('[data-chat-flow]') ?? element
    const surface = element.querySelector<HTMLElement>('[data-text-interaction-surface]') ?? element
    interaction.attach(root, surface)
    interaction.commit({ dispatchInteraction: initial.input.dispatchInteraction, registeredIds: initial.input.ids })
    const release = interaction.mount()
    yield* Effect.addFinalizer(() => Effect.sync(() => { release() }))
    yield* Stream.runForEach(changes, next => Effect.sync(() => {
      interaction.commit({ dispatchInteraction: next.input.dispatchInteraction, registeredIds: next.input.ids })
      interaction.place()
    }))
    return undefined
  })),
)

const FileRequestArgs = Schema.Struct({ requests: componentProps<SnapshotStore<FileRequest | null>>() })

const FileRequestBind = Mount.makeStream('ChatView.FileRequests', { args: FileRequestArgs }, (_element: HTMLElement, initial) =>
  Stream.callback<FileRequest>(queue => Effect.scoped(Effect.gen(function*() {
    let seen = 0
    const publish = (): void => {
      const request = initial.requests.getSnapshot()
      if (request === null || request.seq === seen) return
      seen = request.seq
      Queue.offerUnsafe(queue, request)
    }
    const stop = initial.requests.subscribe(publish)
    yield* Effect.addFinalizer(() => Effect.sync(stop))
    publish()
    // The mount owns the request subscription for the Chat view's lifetime: an
    // effect that returns here closes its scope at once, which would run the
    // finalizer and leave every later file request unpublished.
    yield* Effect.never
  }))),
)

const MotionTailArgs = Schema.Struct({ running: Schema.Boolean, defer: Schema.Boolean })

const MotionTailBind = Mount.makeStream('ChatView.MotionTail', { args: MotionTailArgs }, (_element: HTMLElement, initial, changes) =>
  Stream.callback<boolean>(queue => Effect.scoped(Effect.gen(function*() {
    let current = initial
    let timer: ReturnType<typeof setTimeout> | undefined
    const sync = (): void => {
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
      if (!current.defer) { Queue.offerUnsafe(queue, false); return }
      if (current.running) { Queue.offerUnsafe(queue, true); return }
      timer = setTimeout(() => { timer = undefined; Queue.offerUnsafe(queue, false) }, MOTION_TAIL_MS)
    }
    yield* Effect.addFinalizer(() => Effect.sync(() => { if (timer !== undefined) clearTimeout(timer) }))
    sync()
    yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next; sync() }))
  }))),
)

interface ChatState {
  readonly order: readonly string[]
  readonly navigation: ReturnType<ChatSnapshot['navigation']['items']>
  readonly firstSeq: number | null
  readonly lastKey: string | null
  readonly lastIsUser: boolean
}

const ChatStateRead = atomRead('chat/view/state', (snapshot: ChatSnapshot): ChatState => {
  const order = snapshot.order
  const firstKey = order.at(0)
  const lastKey = order.at(-1) ?? null
  return {
    order,
    navigation: snapshot.navigation.items(),
    firstSeq: firstKey === undefined ? null : snapshot.nodes.get(firstKey)?.anchorSeq ?? null,
    lastKey,
    lastIsUser: lastKey !== null && snapshot.nodes.get(lastKey)?.kind === 'user',
  }
}, shallowEqual)

const SessionStateRead = atomRead('chat/view/session', (snapshot: SessionSnapshot) => ({
  openState: snapshot.openState,
  openError: snapshot.openError,
  hasMore: snapshot.hasMore,
  loadingOlder: snapshot.loadingOlder,
  historyLoadStatus: snapshot.historyLoadStatus,
  historyWasPartial: snapshot.historyWasPartial,
  running: snapshot.running,
  pendingSubmissions: snapshot.pendingSubmissions,
}), shallowEqual)

const PresentationRead = atomRead('chat/view/presentation', (policy: ChatPresentationPolicy) => policy)
const TextActiveRead = atomRead('chat/view/text-active', (active: ActiveTextInteraction | null) => active)
const GroupedRead = atomRead('chat/view/grouped', (snapshot: { views: { grouped: (target: 'chat') => { entries?: readonly RenderEntry[] } | undefined } }) =>
  snapshot.views.grouped('chat')?.entries)
const SessionsRead = atomRead('chat/view/sessions', (snapshot: SessionListState) => snapshot)
const InteractionIdsRead = atomRead('chat/view/interaction-ids', (ids: readonly string[]) => ids)
const GraphRead = atomRead('chat/view/graph', (value: SessionProjectionMap['graph'] | undefined) => value)
const InboxRead = atomRead('chat/view/inbox', (value: SessionProjectionMap['inbox'] | undefined) =>
  value as InboxState | undefined)
const TurnOutlineRead = atomRead('chat/view/turn-outline', (value: SessionProjectionMap['turnOutline'] | undefined) => value)

function observedInputs(order: readonly string[], nodes: ChatSnapshot['nodes']): { rpcIds: ReadonlySet<string>; lastInputTurn: number | undefined } {
  const rpcIds = new Set<string>()
  let lastInputTurn: number | undefined
  for (const key of order) {
    const node = nodes.get(key)
    if (node === undefined) continue
    if (node.kind === 'user' || node.kind === 'steering') {
      const source = node.data.source as { rpcId?: string } | null
      if (source?.rpcId !== undefined) rpcIds.add(source.rpcId)
      if (node.kind === 'user' && node.location.kind === 'turn') lastInputTurn = node.location.turn.turn
    } else if (node.kind === 'turn-trigger' && node.location.kind === 'turn') lastInputTurn = node.location.turn.turn
  }
  return { rpcIds, lastInputTurn }
}

const InputsRead = atomRead('chat/view/input-echoes', (snapshot: ChatSnapshot) =>
  observedInputs(snapshot.order, snapshot.nodes), shallowEqual)

/** Renderer content whose services the HOC children position cannot express. */
function serviceContent<Msg>(content: View.Input<Msg, unknown>): View.Content<never> {
  return content as never
}

/** Open one Host file path from a Markdown link; failures surface in the dialog. */
function openFailureMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message !== '') return error.message
  if (typeof error === 'string' && error !== '') return error
  return fallback
}

/**
 * The chat view slot entry: pure component over the composed props; each
 * ordered business Node crosses the keyed renderer seat.
 */
export const ChatView = Html.component({
  name: 'ChatView',
  props: componentProps<ChatViewSlotProps>(),
  model: componentProps<ChatViewState>(),
  message: ChatMessage,
  reads: {
    chat: { owner: ChatStateRead, select: (_model, props) => props.sources.chat },
    inputs: { owner: InputsRead, select: (_model, props) => props.sources.chat },
    session: { owner: SessionStateRead, select: (_model, props) => props.sources.session },
    presentation: { owner: PresentationRead, select: (_model, props) => props.sources.presentation },
    grouped: { owner: GroupedRead, select: (_model, props) => props.sources.conversation },
    sessions: { owner: SessionsRead, select: (_model, props) => props.sources.sessions },
    interactionIds: { owner: InteractionIdsRead, select: (_model, props) => props.sources.interactionIds },
    textActive: { owner: TextActiveRead, select: model => model.handles.atoms.of(model.handles.interaction.source) },
    graph: { owner: GraphRead, select: (_model, props) => props.keyedSources.projection('graph') },
    inbox: { owner: InboxRead, select: (_model, props) => props.keyedSources.projection('inbox') },
    turnOutline: { owner: TurnOutlineRead, select: (_model, props) => props.keyedSources.projection('turnOutline') },
  },
}).make({
  init: () => {
    const requests = createSnapshotStore<FileRequest | null>(null)
    return {
      handles: { holder: { controller: null }, interaction: new TextInteraction(), atoms: new SnapshotAtoms(), requests, requestSeq: 0 },
      scroll: INITIAL_SCROLL,
      file: { seq: 0, path: '', busy: false, error: null },
      motionTail: false,
    }
  },
  update: ($, message) => {
    if (message._tag === 'Noop') return $.model
    if (message._tag === 'Scroll') return $.set({ ...$.model, scroll: message.state })
    if (message._tag === 'MotionTail') return $.set({ ...$.model, motionTail: message.active })
    if (message._tag === 'Close') {
      return $.set({ ...$.model, file: { ...$.model.file, seq: $.model.file.seq + 1, error: null, busy: false } })
    }
    if (message._tag === 'Settled') {
      if (message.seq !== $.model.file.seq) return $.model
      return $.set({ ...$.model, file: { ...$.model.file, busy: false, error: message.error ?? null } })
    }
    const props = $.props as ChatViewSlotProps
    const options = message.options as OpenFileOptions | undefined
    const seq = message.seq
    const path = message.path
    const Run = Command.make('ChatView.OpenFile', { args: { seq: Schema.Number } }, ({ seq: current }) =>
      Effect.match(
        Effect.tryPromise(() => options === undefined ? props.openFile(path) : props.openFile(path, options)),
        {
          onFailure: (cause): { _tag: 'Settled'; seq: number; error: string } => ({
            _tag: 'Settled', seq: current, error: openFailureMessage(cause, props.t('fileOpen.unknown')),
          }),
          onSuccess: (): { _tag: 'Settled'; seq: number } => ({ _tag: 'Settled', seq: current }),
        },
      ))
    return $.set({
      ...$.model,
      file: { seq, path, busy: true, error: null },
    }).run(Run.make({ seq }))
  },
  view: (h, model) => {
    const props = h.props
    const state = model
    const chat = h.reads.chat
    const session = h.reads.session
    const policy = h.reads.presentation
    const t = props.t
    const sessionId = props.sessionId
    const directory = selectSessionDirectory(h.reads.sessions, sessionId)
    const deferCompletedTurns = policy.collapseTiming === 'next-input'
    const entries: readonly RenderEntry[] = h.reads.grouped
      ?? chat.order.map(key => ({ kind: 'node', key: key as NodeKey }))
    const turnOutline = h.reads.turnOutline
    const railItems: readonly TurnRailItem[] = mergeTurnRailItems(chat.navigation, turnOutline)
    const graph = h.reads.graph
    const inbox = h.reads.inbox
    const inboxSteering = (inbox?.['next-step'] ?? []).filter(message => message.source.kind === 'user')
    const pendingSubmissions = session.pendingSubmissions
    const observed = h.reads.inputs
    const visibleSubmissions = pendingSubmissions.length === 0
      ? pendingSubmissions
      : pendingSubmissions.filter(submission => submission.placement !== 'queued' && !observed.rpcIds.has(submission.requestId))
    const lastInputTurn = pendingSubmissions.length === 0 ? undefined : observed.lastInputTurn
    const local = new Map(visibleSubmissions.map(submission => [submission.requestId, submission]))
    const localIds = new Set(pendingSubmissions.filter(submission => submission.placement !== 'queued')
      .map(submission => submission.requestId))
    const pendingInputs = [
      ...inboxSteering.flatMap<PendingSubmission | InboxState['next-step'][number]>((item) => {
        const source = item.source
        if (source.kind !== 'user' || !('rpcId' in source)) return [item]
        const submission = local.get(source.rpcId)
        if (submission === undefined) return localIds.has(source.rpcId) ? [] : [item]
        local.delete(source.rpcId)
        return [submission]
      }),
      ...local.values(),
    ]
    const deferCollapse = deferCompletedTurns
      && !pendingInputs.some(item => 'requestId' in item && item.placement === 'transcript')
    const latestSteering = [...pendingInputs].reverse().find(item => 'source' in item)
    const steeringSource = latestSteering !== undefined && 'source' in latestSteering ? latestSteering.source : undefined
    const steeringRpcId = steeringSource?.kind === 'user' && 'rpcId' in steeringSource ? steeringSource.rpcId : undefined
    const steeringItemId = latestSteering !== undefined && 'id' in latestSteering ? latestSteering.id : undefined
    let steeringId: string | null = null
    if (typeof steeringRpcId === 'string') steeringId = steeringRpcId
    else if (typeof steeringItemId === 'string') steeringId = steeringItemId
    const lastSubmission = visibleSubmissions.at(-1)
    const scrollInput: ChatScrollInput = {
      isOpen: session.openState === 'open',
      order: chat.order,
      firstSeq: chat.firstSeq,
      lastKey: chat.lastKey,
      running: session.running,
      loadingOlder: session.loadingOlder,
      historyLoadStatus: session.historyLoadStatus,
      hasMore: session.hasMore,
      chatScroll: props.chatScroll,
      loadOlder: props.loadOlder,
      consumeOlder: props.consumeOlder,
      loadThrough: props.loadThrough,
      deferCompletedTurns,
      lastIsUser: chat.lastIsUser,
      steeringId,
      submissionId: lastSubmission?.requestId ?? null,
      submissionSteers: lastSubmission?.placement === 'steering',
      loadedTurns: chat.navigation,
      transcriptView: policy.mode,
    }
    const requestOpenFile = (path: string, options?: OpenFileOptions): void => {
      state.handles.requestSeq += 1
      state.handles.requests.set({ seq: state.handles.requestSeq, path, ...(options === undefined ? {} : { options }) })
    }
    const fileImages = {
      fileDrag: props.fileDrag,
      resolve: (path: string) => fileMediaUrl(document.baseURI, resolveWorkspacePath(directory, path)),
      resourceAddress: (path: string) => sessionFileAddress(sessionId, resolveWorkspacePath(directory, path)),
      labels: {
        open: t('image.open'), loading: t('image.loading'), failed: t('image.failed'),
        dialog: t('image.dialog'), close: t('image.close'),
      },
    }
    const codeLabels = markdownLabels(t).code
    const markdown: MarkdownDelegate = {
      getTriggerProps: (target: MarkdownMenuTarget) => ({
        tabIndex: 0,
        onContextMenu: (event: MouseEvent) => {
          event.preventDefault()
          props.openContextMenu(menuTarget(target, sessionId, props.resolveFilePath), { x: event.clientX, y: event.clientY })
        },
        onKeyDown: (event: KeyboardEvent) => {
          if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return
          event.preventDefault()
          const rect = event.target instanceof Element ? event.target.getBoundingClientRect() : undefined
          props.openContextMenu(menuTarget(target, sessionId, props.resolveFilePath),
            { x: rect?.left ?? 0, y: rect?.bottom ?? 0 })
        },
      }),
      openFile: requestOpenFile,
      openExternalLink: props.openExternalLink,
      fileImages,
      renderCode: (view, fence) => props.renderSlot(view, 'conversation.chat.markdown.fence', fence, {
        entryKey: fence.lang,
        children: serviceContent(FenceCodeContent(view, { props: {
          lang: fence.lang, code: fence.code, streaming: fence.streaming, labels: codeLabels, diff: false,
        } })),
      }),
    }
    const scroll = state.scroll
    const rail = scroll.initialized
      ? TurnNavigator(h, {
        key: 'turn-rail',
        props: {
          items: railItems,
          activeTurn: scroll.activeTurn,
          busyTurn: scroll.busyTurn,
          onNavigate: (item) => { state.handles.holder.controller?.navigateToTurn(item) },
          t,
        },
      })
      : undefined
    const openStateHint = (() => {
      if (session.openState === 'loading') return h.div.class(css.hint).children(t('chat.loadingHistory'))
      if (session.openState === 'error' && session.openError !== null) {
        return h.div.class(css.openError).children(
          h.div.children(t('chat.loadError', { message: session.openError.message, code: session.openError.code })),
          h.div.class(css.openRetry).children(
            h.button.attr('type', 'button').on('click', () => { props.retryOpen(); return undefined }).children(t('retry')),
          ),
        )
      }
      return undefined
    })()
    const historyEdge = session.hasMore || session.historyWasPartial
      ? HistoryEdge(h, {
        key: 'history-edge',
        props: {
          hasMore: session.hasMore,
          historyLoadStatus: session.historyLoadStatus,
          loadingOlder: session.loadingOlder,
          historyInputHeld: scroll.historyInputHeld,
          historyProcessing: scroll.historyProcessing,
          loadEarlier: () => { state.handles.holder.controller?.loadEarlier() },
          t,
        },
      })
      : undefined
    const flowSeat = h.div.attr('data-slot', 'conversation.chat.flow').style({ display: 'contents' }).children(
      props.renderSlot(h, 'conversation.chat.flow', {
        entries,
        pendingInputs,
        lastInputTurn,
        deferCollapse,
        cwd: h.reads.sessions.byId[sessionId]?.cwd,
        openFile: requestOpenFile,
        inspectCall: props.inspectCall,
        forkAt: props.forkAt,
        loadImage: props.loadImage,
        motion: FALLBACK_MOTION,
        markdown,
      }),
    )
    const textActive = h.reads.textActive
    const interaction = textActive === null
      ? undefined
      : props.renderSlot(h, 'conversation.chat.text-interaction', {
        trigger: textActive.trigger,
        readText: state.handles.interaction.readText,
        dismiss: state.handles.interaction.dismiss,
        clearSelection: state.handles.interaction.clearSelection,
      }, { entryKey: textActive.id })
    const column = h.div
      .class(css.column)
      .attr('data-chat-flow', '')
      .attr('data-chat-motion', deferCompletedTurns && scroll.initialized
        && (session.running || state.motionTail || pendingInputs.length > 0) ? '' : undefined)
      .onMount(MotionTailBind({ running: session.running, defer: deferCompletedTurns })
        .pipe(Mount.map((active: boolean) => ({ _tag: 'MotionTail' as const, active }))))
      .children(
        openStateHint,
        graph === undefined || graph === null ? undefined : AgentGraphItem(h, { key: 'agent-graph', props: { graph, t } }),
        historyEdge,
        flowSeat,
        h.div.class(css.textInteraction).attr('data-text-interaction-surface', '')
          .attr('aria-hidden', textActive === null ? 'true' : 'false').children(interaction),
      )
    const toBottom = scroll.followingTail
      ? undefined
      : h.div.class(css.toBottomSlot).children(
        h.button.class(css.toBottom).attr('type', 'button').attr('aria-label', t('chat.toBottom'))
          .on('click', () => { state.handles.holder.controller?.returnToBottom(); return undefined })
          .children(IconChevronDownOutlineRegular(h, { props: { size: 16 } })),
      )
    const busyAttr = state.file.busy ? 'true' : undefined
    const dialog = state.file.error === null
      ? undefined
      : Modal(h, {
        key: `file-open-${String(state.file.seq)}`,
        props: {
          open: true,
          title: t('fileOpen.title'),
          closeLabel: t('close'),
          description: state.file.error,
        },
        slots: {
          footer: [
            Button(h, { variant: 'outline', className: css.modalAction })
              .on('click', { _tag: 'Close' }).children(t('cancel')),
            Button(h, { variant: 'primary', className: css.modalAction })
              .attr('disabled', busyAttr)
              .on('click', () => { requestOpenFile(state.file.path) })
              .children(t('retry')),
          ],
        },
        onEmit: { RequestedClose: () => ({ _tag: 'Close' as const }) },
      })
    return h.div.class(css.frame)
      .onMount(InteractionBind({
        handles: state.handles,
        input: {
          dispatchInteraction: props.dispatchInteraction,
          ids: h.reads.interactionIds,
          active: textActive?.id ?? null,
        },
      }).pipe(Mount.map(() => Noop)))
      .children(
        rail,
        ChatAside(h, { key: 'chat-aside', props: { renderSlot: props.renderSlot } }),
        h.span.attr('hidden', '').onMount(FileRequestBind({ requests: state.handles.requests })
          .pipe(Mount.map((request: FileRequest) => ({
            _tag: 'Request' as const, seq: request.seq, path: request.path, options: request.options,
          })))),
        h.div.class(css.root).attr('data-chat-following-tail', scroll.followingTail ? '' : undefined).children(
          h.div.class(css.scroll)
            .onMount(ScrollBind({ handles: state.handles, input: scrollInput })
              .pipe(Mount.map((next: ChatScrollState) => ({ _tag: 'Scroll' as const, state: next }))))
            .children(
              column,
              h.div.class(css.turnSpacer).attr('data-chat-turn-spacer', '').attr('aria-hidden', 'true'),
            ),
          toBottom,
        ),
        dialog,
      )
  },
})

/** History-edge five-state span row. */
const HistoryEdge = Html.component({
  name: 'ChatViewHistoryEdge',
  props: componentProps<{
    hasMore: boolean
    historyLoadStatus: 'idle' | 'loading' | 'pendingConsumption' | 'error'
    loadingOlder: boolean
    historyInputHeld: boolean
    historyProcessing: boolean
    loadEarlier: () => void
    t: ChatViewSlotProps['t']
  }>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    let current: 'start' | 'loading' | 'error' | 'more' | 'processing'
    if (!props.hasMore) current = 'start'
    else if (props.loadingOlder) current = 'loading'
    else if (props.historyLoadStatus === 'error') current = 'error'
    else if (props.historyInputHeld) current = 'more'
    else if (props.historyProcessing) current = 'processing'
    else current = 'more'
    const spans = [
      ['more', 'chat.loadOlder'],
      ['loading', 'chat.loadingOlder'],
      ['processing', 'chat.processingOlder'],
      ['error', 'chat.retryOlder'],
      ['start', 'chat.historyStart'],
    ] as const
    return h.div.class(css.older).attr('data-chat-history-edge', '').attr('data-chat-history', props.historyLoadStatus).children(
      h.button.attr('type', 'button').attr('disabled', props.hasMore ? undefined : 'true')
        .on('click', () => { props.loadEarlier() })
        .children(spans.map(([key, label]) =>
          h.span.attr('class', key === current ? undefined : css.historyHidden)
            .attr('aria-hidden', key === current ? undefined : 'true')
            .children(props.t(label)))),
    )
  },
})

/** Translate one Markdown menu target into the shared context-menu target. */
function menuTarget(
  target: MarkdownMenuTarget,
  sessionId: ChatViewSlotProps['sessionId'],
  resolveFilePath: (path: string) => string,
) {
  switch (target.kind) {
    case 'file': return {
      kind: 'file' as const,
      value: { sessionId, path: resolveFilePath(target.path), ...(target.line === undefined ? {} : { line: target.line }) },
    }
    case 'url': return { kind: 'url' as const, value: { sessionId, url: target.url } }
    case 'image': return {
      kind: 'image' as const,
      value: {
        sessionId, url: target.url,
        ...(target.name === undefined ? {} : { name: target.name }),
        ...(target.mediaType === undefined ? {} : { mediaType: target.mediaType }),
        ...(target.path === undefined ? {} : { path: resolveFilePath(target.path) }),
      },
    }
  }
}
