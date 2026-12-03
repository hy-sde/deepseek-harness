import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import css from './ChatView.module.css'
import { TurnNavigatorEffect } from './TurnNavigator.component.ts'
import { AgentGraphItemEffect } from './AgentGraphItem.component.ts'

/**
 * Effect UI port of the root chat view, mirroring the React
 * `chat/ChatView.tsx` slot entry until the close-out wave swaps it in.
 *
 * The React entry derives its view model from live hooks (useChat,
 * useConversation, useChatScroll, useTextInteraction) and wraps the flow seat
 * in MarkdownDelegateProvider. Effect views cannot host React children or run
 * DOM-measurement hooks, so this twin is presentational: every derived fact
 * arrives through props and the slot seats arrive as opaque owner callbacks.
 * The reactive wiring stays in the React component until the close-out wave.
 */

/** The view helper type this component's body renders with; the vocabulary is component-internal. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ChatViewViewHelper = any

/** Props the Effect mount binds for the root chat view. */
export interface ChatViewEffectProps {
  /** Session identity carried through for seat payloads. */
  readonly sessionId: string
  /** Locale dictionary resolver, same table as the React entry. */
  readonly t: (key: string, values?: Record<string, unknown>) => string
  /** Whether the scroll controller finished initializing. */
  readonly scrollInitialized: boolean
  /** Whether the scroll controller is pinned to the tail. */
  readonly followingTail: boolean
  /** Currently active turn rail index, or null. */
  readonly activeTurn: number | null
  /** Turn currently loading after a rail jump, or null. */
  readonly busyTurn: number | null
  /** Rail items merged from navigation state and the turn outline. */
  readonly railItems: readonly unknown[]
  /** Turn rail navigation callback from the scroll controller. */
  readonly navigateToTurn: ((item: unknown) => void) | undefined
  /** Whether the aside slot has a contribution to seat. */
  readonly hasAside: boolean
  /** Opaque aside seat renderer (owner-supplied, React-side). */
  readonly renderAside: ((input: Record<string, never>) => unknown) | undefined
  /** Session open state. */
  readonly openState: 'loading' | 'open' | 'error'
  /** Last session-open failure, when openState is 'error'. */
  readonly openError: { readonly message: string; readonly code: string } | undefined
  /** Retry callback for a failed session open. */
  readonly retryOpen: (() => void) | undefined
  /** The session's `graph` projection: undefined when absent, null before the first publish. */
  readonly graph: unknown
  /** Whether older history remains loadable. */
  readonly hasMore: boolean
  /** Whether the current history window is partial. */
  readonly historyWasPartial: boolean
  /** History load status rendered on the history edge. */
  readonly historyLoadStatus: 'idle' | 'loading' | 'error' | 'complete'
  /** Whether an older-history request is in flight. */
  readonly loadingOlder: boolean
  /** Whether input arrival holds the history edge. */
  readonly historyInputHeld: boolean
  /** Whether background history processing is running. */
  readonly historyProcessing: boolean
  /** Load-earlier callback from the scroll controller. */
  readonly loadEarlier: (() => void) | undefined
  /** Return-to-tail callback from the scroll controller. */
  readonly returnToBottom: (() => void) | undefined
  /** Flow entries (grouped or flat) passed to the flow seat. */
  readonly entries: readonly unknown[]
  /** Pending submissions and steering items passed to the flow seat. */
  readonly pendingInputs: readonly unknown[]
  /** Last input turn number for fold decisions. */
  readonly lastInputTurn: number | undefined
  /** Whether completed turns collapse until the next input. */
  readonly deferCollapse: boolean
  /** Session working directory passed to the flow seat. */
  readonly cwd: string | undefined
  /** File-open callback threaded through the flow seat. */
  readonly openFile: ((path: string) => void) | undefined
  /** Inspect callback threaded through the flow seat. */
  readonly inspectCall: ((call: unknown) => void) | undefined
  /** Fork-at callback threaded through the flow seat. */
  readonly forkAt: ((location: unknown) => void) | undefined
  /** Image loader threaded through the flow seat. */
  readonly loadImage: ((ref: unknown) => unknown) | undefined
  /** Whether a selection interaction surface is active. */
  readonly interactionActive: boolean
  /** Whether completed-turn collapse motion is active (owner-computed). */
  readonly chatMotion: boolean
  /** Opaque flow seat renderer (owner-supplied, React-side). */
  readonly renderFlow:
  | ((input: {
    entries: readonly unknown[]
    pendingInputs: readonly unknown[]
    lastInputTurn: number | undefined
    deferCollapse: boolean
    cwd: string | undefined
    openFile: ((path: string) => void) | undefined
    inspectCall: ((call: unknown) => void) | undefined
    forkAt: ((location: unknown) => void) | undefined
    loadImage: ((ref: unknown) => unknown) | undefined
  }) => unknown)
  | undefined
}

const historySpans = [
  ['more', 'chat.loadOlder'],
  ['loading', 'chat.loadingOlder'],
  ['processing', 'chat.processingOlder'],
  ['error', 'chat.retryOlder'],
  ['start', 'chat.historyStart'],
] as const

/** Presentational Effect twin of the React root chat view. */
export const ChatViewEffect = Html.component({
  name: 'ChatViewEffect',
  model: Schema.Struct({}),
  message: Schema.Never,
  events: Schema.Never,
  props: Schema.Struct({
    sessionId: Schema.String,
    t: Schema.Unknown,
    scrollInitialized: Schema.Boolean,
    followingTail: Schema.Boolean,
    activeTurn: Schema.Unknown,
    busyTurn: Schema.Unknown,
    railItems: Schema.Array(Schema.Unknown),
    navigateToTurn: Schema.Unknown,
    hasAside: Schema.Boolean,
    renderAside: Schema.Unknown,
    openState: Schema.Literals(['loading', 'open', 'error']),
    openError: Schema.Unknown,
    retryOpen: Schema.Unknown,
    graph: Schema.Unknown,
    hasMore: Schema.Boolean,
    historyWasPartial: Schema.Boolean,
    historyLoadStatus: Schema.Literals(['idle', 'loading', 'error', 'complete']),
    loadingOlder: Schema.Boolean,
    historyInputHeld: Schema.Boolean,
    historyProcessing: Schema.Boolean,
    loadEarlier: Schema.Unknown,
    returnToBottom: Schema.Unknown,
    entries: Schema.Array(Schema.Unknown),
    pendingInputs: Schema.Array(Schema.Unknown),
    lastInputTurn: Schema.Unknown,
    deferCollapse: Schema.Boolean,
    cwd: Schema.Unknown,
    openFile: Schema.Unknown,
    inspectCall: Schema.Unknown,
    forkAt: Schema.Unknown,
    loadImage: Schema.Unknown,
    interactionActive: Schema.Boolean,
    chatMotion: Schema.Boolean,
    renderFlow: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const view = h as ChatViewViewHelper
    const props = h.props as unknown as ChatViewEffectProps
    const t = props.t
    const navigateToTurn = props.navigateToTurn as ((item: unknown) => void) | undefined

    const rail = props.scrollInitialized && navigateToTurn !== undefined
      ? TurnRailSeat(view, {
        key: 'turn-rail',
        props: {
          items: props.railItems,
          activeTurn: props.activeTurn,
          busyTurn: props.busyTurn,
          onNavigate: navigateToTurn,
          t,
        },
      })
      : undefined

    const aside = view.div.class(css.asideSlot).attr('data-chat-aside', '').children(
      props.hasAside && props.renderAside !== undefined ? (props.renderAside({}) as never) : undefined,
    )

    const openStateHint = props.openState === 'loading'
      ? view.div.class(css.hint).children(t('chat.loadingHistory'))
      : props.openState === 'error' && props.openError !== undefined
        ? view.div.class(css.openError).children(
          view.div.children(t('chat.loadError', { message: props.openError.message, code: props.openError.code })),
          view.div.class(css.openRetry).children(
            view.el('button')
              .attr('type', 'button')
              .on('click', () => props.retryOpen?.())
              .children(t('retry')),
          ),
        )
        : undefined

    const historyEdge = props.hasMore || props.historyWasPartial
      ? HistoryEdge(view, {
        key: 'history-edge',
        props: {
          hasMore: props.hasMore,
          historyLoadStatus: props.historyLoadStatus,
          loadingOlder: props.loadingOlder,
          historyInputHeld: props.historyInputHeld,
          historyProcessing: props.historyProcessing,
          loadEarlier: props.loadEarlier,
          t,
        },
      })
      : undefined

    const flowSeat = props.renderFlow === undefined
      ? undefined
      : view.div
        .attr('data-slot', 'conversation.chat.flow')
        .style({ display: 'contents' })
        .children(
          props.renderFlow({
            entries: props.entries,
            pendingInputs: props.pendingInputs,
            lastInputTurn: props.lastInputTurn,
            deferCollapse: props.deferCollapse,
            cwd: props.cwd,
            openFile: props.openFile,
            inspectCall: props.inspectCall,
            forkAt: props.forkAt,
            loadImage: props.loadImage,
          }) as never,
        )

    const interaction = props.interactionActive
      ? view.div
        .class(css.textInteraction)
        .attr('data-text-interaction-surface', '')
        .attr('aria-hidden', 'false')
      : view.div
        .class(css.textInteraction)
        .attr('data-text-interaction-surface', '')
        .attr('aria-hidden', 'true')

    const graphRow = props.graph === undefined
      ? undefined
      : AgentGraphItemEffect(h, {
        key: 'agent-graph',
        props: { graph: props.graph, t },
      })

    const column = view.div
      .class(css.column)
      .attr('data-chat-flow', '')
      .attr('data-chat-motion', props.chatMotion ? 'true' : undefined)
      .children([openStateHint, graphRow, historyEdge, flowSeat, interaction])

    const toBottom = props.followingTail
      ? undefined
      : view.div.class(css.toBottomSlot).children(
        view.el('button')
          .class(css.toBottom)
          .attr('type', 'button')
          .attr('aria-label', t('chat.toBottom'))
          .on('click', () => props.returnToBottom?.() ?? undefined)
          .children(
            view.svg.attr('width', '16').attr('height', '16').attr('aria-hidden', 'true').children(
              view.use.attr('href', '#dsw-icon-chevron-down-outline-regular'),
            ),
          ),
      )

    return view.div.class(css.frame).children(
      rail,
      aside,
      view.div
        .class(css.root)
        .attr('data-chat-following-tail', props.followingTail ? 'true' : undefined)
        .children(
          view.div.class(css.scroll).children(column, view.div.class(css.turnSpacer).attr('data-chat-turn-spacer', '').attr('aria-hidden', 'true')),
          toBottom,
        ),
    )
  },
})

/** History-edge subview restating the React five-state span row. */
const HistoryEdge = Html.component({
  name: 'ChatViewHistoryEdge',
  model: Schema.Struct({}),
  message: Schema.Never,
  events: Schema.Never,
  props: Schema.Struct({
    hasMore: Schema.Boolean,
    historyLoadStatus: Schema.Literals(['idle', 'loading', 'error', 'complete']),
    loadingOlder: Schema.Boolean,
    historyInputHeld: Schema.Boolean,
    historyProcessing: Schema.Boolean,
    loadEarlier: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const view = h as ChatViewViewHelper
    const props = h.props as unknown as {
      hasMore: boolean
      historyLoadStatus: 'idle' | 'loading' | 'error' | 'complete'
      loadingOlder: boolean
      historyInputHeld: boolean
      historyProcessing: boolean
      loadEarlier: (() => void) | undefined
      t: (key: string) => string
    }
    const current = !props.hasMore
      ? 'start'
      : props.loadingOlder
        ? 'loading'
        : props.historyLoadStatus === 'error'
          ? 'error'
          : props.historyInputHeld
            ? 'more'
            : props.historyProcessing
              ? 'processing'
              : 'more'
    return view.div
      .class(css.older)
      .attr('data-chat-history', props.historyLoadStatus)
      .children(
        view.el('button')
          .attr('type', 'button')
          .attr('disabled', props.hasMore ? undefined : '')
          .on('click', () => props.loadEarlier?.())
          .children(historySpans.map(([state, key]) =>
            view.span
              .attr('class', state === current ? undefined : css.historyHidden)
              .attr('aria-hidden', state === current ? undefined : 'true')
              .children(props.t(key)),
          )),
      )
  },
})

/** Turn rail seat wrapping the TurnNavigator twin mount. The seat forwards Navigate events to the owner's onNavigate callback. */
const TurnRailSeat = Html.component({
  name: 'ChatViewTurnRail',
  model: Schema.Struct({}),
  message: Schema.Never,
  events: Schema.Never,
  props: Schema.Struct({
    items: Schema.Array(Schema.Unknown),
    activeTurn: Schema.Unknown,
    busyTurn: Schema.Unknown,
    onNavigate: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props as unknown as {
      items: readonly unknown[]
      activeTurn: number | null
      busyTurn: number | null
      onNavigate: (item: unknown) => void
      t: (key: string) => string
    }
    return TurnNavigatorEffect(h, {
      key: 'turn-navigator',
      props: {
        items: props.items as never,
        activeTurn: props.activeTurn,
        busyTurn: props.busyTurn,
        t: props.t,
      },
      onEmit: (event) => {
        if (event._tag === 'Navigate') props.onNavigate(event.item)
        return undefined
      },
    })
  },
})
