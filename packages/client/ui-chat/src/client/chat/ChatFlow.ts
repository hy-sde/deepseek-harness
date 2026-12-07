/** Ordered Chat rows, local echoes, and the running status share the flow slot's parent. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { PendingSubmission } from '@deepseek-ai/dsh-api-session-controller/client'
import { atomRead, shallowEqual } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { assertNever } from '@deepseek-ai/dsh-util-values'
import type { ChatFlowSlotProps } from '../contract/slots.ts'
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ConnectionState } from '@deepseek-ai/dsh-client-connection/client'
import type { ChatSnapshot } from '../contract/snapshot.ts'
import { ChatNodeSeat } from './ChatNodeSeat.ts'
import { ChatGroupSeat } from './ChatGroupSeat.ts'
import { PendingSteeringBubble, PendingSubmissionBubble } from './MessageItem.ts'
import { chatRenderKey } from './render-entry.ts'
import { RunningStatus } from './RunningStatus.ts'

/** A local submission echo, or a Host-pending steering item without a local submission. */
type PendingInput = ChatFlowSlotProps['pendingInputs'][number]

/** Whether the echo is a local submission rather than a Host-pending steering item. */
function isLocalSubmission(item: PendingInput): item is PendingSubmission {
  return 'requestId' in item
}

/** Whether the echo is a local submission that opens a new Turn. */
function isTranscriptEcho(item: PendingInput): boolean {
  return isLocalSubmission(item) && item.placement === 'transcript'
}

type ChatFlowSessionSource = SessionSnapshot

interface LatestTurnState {
  readonly startTime: number | undefined
  readonly open: boolean
}

const LatestRead = atomRead(
  'chat/flow/latest-turn',
  (snapshot: ChatSnapshot): LatestTurnState => {
    const anchor = snapshot.navigation.items().at(-1)?.anchorKey
    const location = anchor === undefined ? undefined : snapshot.nodes.get(anchor)?.location
    if (location?.kind !== 'turn' && location?.kind !== 'step') return { startTime: undefined, open: false }
    return {
      startTime: location.turn.status === 'open' ? location.turn.start?.time : undefined,
      open: location.turn.status === 'open',
    }
  },
  shallowEqual,
)

interface TailState {
  readonly kind: string | undefined
  readonly openTurn: number | undefined
}

const TailRead = atomRead('chat/flow/tail', (snapshot: ChatSnapshot): TailState => {
  const key = snapshot.order.at(-1)
  const node = key === undefined ? undefined : snapshot.nodes.get(key)
  if (node === undefined) return { kind: undefined, openTurn: undefined }
  const location = node.location
  return {
    kind: node.kind,
    openTurn: location.kind === 'turn' && location.turn.status === 'open' ? location.turn.turn : undefined,
  }
}, shallowEqual)

const RunningRead = atomRead('chat/flow/running', (snapshot: ChatFlowSessionSource) => snapshot.running)
const DisconnectedRead = atomRead('chat/flow/disconnected', (state: ConnectionState | undefined) =>
  state === 'disconnected' || state === 'connecting')

/** Render the flow without adding a DOM parent or changing keyed row positions. */
export const ChatFlow = Html.component({
  name: 'ChatFlow',
  props: componentProps<ChatFlowSlotProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: {
    tail: { owner: TailRead, select: (_model, props) => props.sources.chat },
    latest: { owner: LatestRead, select: (_model, props) => props.sources.chat },
    running: { owner: RunningRead, select: (_model, props) => props.sources.session },
    disconnected: { owner: DisconnectedRead, select: (_model, props) => props.sources.connectionState },
  },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const { entries, pendingInputs, lastInputTurn, deferCollapse, t } = props
    const latest = h.reads.latest
    const holding = !h.reads.running && latest.open
    const seat = {
      sources: props.sources,
      keyedSources: props.keyedSources,
      store: props.store,
      actions: props.actions,
      renderSlot: props.renderSlot,
      renderFactorySlot: props.renderFactorySlot,
      t,
      deferCollapse,
      cwd: props.cwd,
      openFile: props.openFile,
      inspectCall: props.inspectCall,
      forkAt: props.forkAt,
      loadImage: props.loadImage,
      motion: props.motion,
      markdown: props.markdown,
    }
    const rows = entries.map((entry) => {
      switch (entry.kind) {
        case 'node':
          return ChatNodeSeat(h, {
            key: chatRenderKey(entry),
            props: {
              ...seat,
              nodeKey: entry.key,
              ...(entry.groupPart === undefined ? {} : { groupPart: entry.groupPart }),
            },
          })
        case 'group':
          return ChatGroupSeat(h, {
            key: chatRenderKey(entry),
            props: { ...seat, groupKey: entry.key },
          })
        default:
          return assertNever(entry)
      }
    })
    // Transcript echoes open the running Turn and precede the status; steering
    // and Inbox echoes follow it, so the status stays on the running Turn's tail.
    const firstTranscript = pendingInputs.findIndex(isTranscriptEcho)
    const leadingRows: typeof rows = []
    const openingRows: typeof rows = []
    const pendingRows: typeof rows = []
    for (const [index, item] of pendingInputs.entries()) {
      const row = isLocalSubmission(item)
        ? PendingSubmissionBubble(h, {
          key: item.requestId,
          props: { submission: item, loadImage: props.loadImage, renderFactorySlot: props.renderFactorySlot, t },
        })
        : PendingSteeringBubble(h, {
          key: item.id,
          props: { content: item.content, loadImage: props.loadImage, renderFactorySlot: props.renderFactorySlot, t },
        })
      if (index <= firstTranscript) leadingRows.push(row)
      else if (isTranscriptEcho(item)) openingRows.push(row)
      else pendingRows.push(row)
    }
    const tail = h.reads.tail
    // An empty opening control follows the echoes that lead its Turn. All rows
    // share this keyed list so inserting the control keeps the echoes mounted.
    if (tail.kind === 'turn-process' && tail.openTurn !== undefined && tail.openTurn !== lastInputTurn) {
      rows.splice(rows.length - 1, 0, ...leadingRows.splice(0))
    }
    return h.div.style({ display: 'contents' }).children(
      ...rows,
      ...leadingRows,
      ...openingRows,
      ...(h.reads.running || holding
        ? [RunningStatus(h, {
          key: 'running',
          props: { startTime: latest.startTime, paused: h.reads.disconnected, holding, t },
        })]
        : []),
      ...pendingRows,
    )
  },
})
