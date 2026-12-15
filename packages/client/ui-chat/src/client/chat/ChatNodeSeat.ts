/** One ordered Chat row: process visibility plus the keyed node renderer at its position. */
import { UiAtom } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { Atom } from 'effect/reactivity'
import { atomRead, createSnapshotStore, SnapshotAtoms, propsFamily } from '@deepseek-ai/dsh-client-store'
import { componentProps, JsonBlock } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatNodeOwnerProps, ChatFlowSlotProps } from '../contract/slots.ts'
import type { ChatNode } from '../contract/chat-nodes.ts'
import type { ChatTurnProcessPresentation } from '../contract/snapshot.ts'
import type { ConversationTurnDataMap } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ChatPresentationPolicy } from '../presentation-policy.ts'
import { hasAssistantReplyContent } from '../contract/assistant-content.ts'
import { isAtOrOutside } from '../contract/group-tree.ts'
import { turnProcessAlwaysOpen } from '../contract/turn-process.ts'
import { turnProcessOpen } from '../stores.ts'
import { HiddenBox } from './hidden-box.ts'
import css from './ChatView.module.css'

/** Props the flow binds for one node row. */
export type ChatNodeSeatProps = Pick<
  ChatFlowSlotProps,
  'sources' | 'keyedSources' | 'renderSlot' | 'renderFactorySlot' | 'store' | 'actions' | 't'
> & Pick<ChatNodeOwnerProps, 'cwd' | 'openFile' | 'inspectCall' | 'forkAt' | 'loadImage' | 'motion' | 'markdown'> & {
  readonly nodeKey: string
  readonly groupPart?: string | undefined
  readonly deferCollapse: boolean
}

const NodeRead = atomRead('ChatNodeSeat.node', (node: ChatNode | undefined) => node)
const BottomRead = atomRead('ChatNodeSeat.bottom', (bottom: boolean | undefined) => bottom)
const ProcessRead = atomRead('ChatNodeSeat.process', (process: ChatTurnProcessPresentation | undefined) => process)
const PolicyRead = atomRead('ChatNodeSeat.policy', (policy: ChatPresentationPolicy) => policy)
const StoredOpen = UiAtom.family(propsFamily((props: ChatNodeSeatProps) => Atom.make((get) => {
  const presentation = get(props.keyedSources.chatNodeProcess(props.nodeKey))
  const spec = presentation?.spec
  return spec !== undefined && turnProcessOpen(get(props.store), spec,
    get(props.keyedSources.chatNodeBottom(props.nodeKey)) === true && props.deferCollapse)
})), { name: 'ChatNodeSeat.storedOpen' })

type RoutedOwner = { [Kind in ChatNode['kind']]: ChatNodeOwnerProps & { readonly node: ChatNode<Kind> } }[ChatNode['kind']]



/**
 * One row of the ordered Chat flow. Visibility and disclosure resets follow
 * the owning viewport's fold clock; the keyed renderer never remounts when
 * only its visibility changes.
 */
export const ChatNodeSeat = Html.component({
  name: 'ChatNodeSeat',
  props: componentProps<ChatNodeSeatProps>(),
  model: componentProps<{ reset: ReturnType<typeof createSnapshotStore<number>>; atoms: SnapshotAtoms }>(),
  message: Schema.Never,
  reads: {
    storedOpen: { owner: StoredOpen, select: (_model, props) => props },
    node: { owner: NodeRead, select: (_model, props) => props.keyedSources.chatNode(props.nodeKey) },
    bottom: { owner: BottomRead, select: (_model, props) => props.keyedSources.chatNodeBottom(props.nodeKey) },
    process: { owner: ProcessRead, select: (_model, props) => props.keyedSources.chatNodeProcess(props.nodeKey) },
    policy: { owner: PolicyRead, select: (_model, props) => props.sources.presentation },
  },
}).make({
  init: () => {
    const reset = createSnapshotStore(0)
    return { reset, atoms: new SnapshotAtoms() }
  },
  update: $ => $.model,
  view: (h, model) => {
    const props = h.props
    const { node, process, policy } = h.reads
    if (node === undefined) return h.span.attr('hidden', '')
    const spec = process?.spec
    const live = process !== undefined && !process.turnClosed
    const interleaved = process?.hasInterleavedInput === true
    const alwaysOpen = live || interleaved || turnProcessAlwaysOpen(node)
    const open = alwaysOpen || h.reads.storedOpen
    const setOpen = (value: boolean) => {
      if (spec !== undefined && !alwaysOpen) props.actions.setTurnProcessOpen(spec.turn, spec.answerStep ?? 0, value)
    }
    const ready = spec !== undefined && process !== undefined && policy.foldCompletedTurns
      && process.turn === spec.turn && (process.turnStarted || process.turnClosed)
    const reply = policy.foldedReplies === 'all' && node.kind === 'assistant-step'
      && props.groupPart !== 'reasoning' && hasAssistantReplyContent(node.data.blocks)
    const member = ready && !reply && !isAtOrOutside(node, 'turn') && node.anchorSeq >= spec.processStartSeq
      && (live || spec.answerAnchorSeq === null || node.anchorSeq < spec.answerAnchorSeq
        || (props.groupPart === 'reasoning' && node.kind === 'assistant-step' && node.data.step === spec.answerStep))
    const answer = ready && !live && props.groupPart !== 'reasoning' && node.kind === 'assistant-step' && node.data.step === spec.answerStep
    const foldable = ready && (live || member || node.kind === 'turn-process' || answer || reply)
    const hidden = (node.kind === 'turn-process' && policy.foldCompletedTurns && !foldable) || (foldable && member && !open)
    const location = node.location
    const turn = location.kind === 'turn' || location.kind === 'step' ? location.turn : undefined
    let hasProcess: boolean
    if (policy.foldedReplies === 'all') hasProcess = process?.hasNonReplyProcess === true
    else hasProcess = process?.hasExternalProcess === true
    const hasContent = spec !== undefined && !interleaved && (spec.inlineReasoning || hasProcess)
    const owner: RoutedOwner = {
      groupPart: props.groupPart,
      cwd: props.cwd,
      openFile: props.openFile,
      inspectCall: props.inspectCall,
      forkAt: props.forkAt,
      loadImage: props.loadImage,
      motion: props.motion,
      disclosureReset: model.atoms.of(model.reset),
      turnData: <Key extends Extract<keyof ConversationTurnDataMap, string>>(key: Key) => {
        const source = turn?.data.source(key)
        return source === undefined ? undefined : model.atoms.of(source)
      },
      markdown: props.markdown,
      node,
      turnProcess: spec === undefined ? undefined : {
        spec, foldable, open, setOpen, hasContent,
      },
    } as RoutedOwner
    const flowKey = props.groupPart === undefined || props.groupPart === 'response' ? node.key : JSON.stringify([node.key, props.groupPart])
    return h.div.class(css.flowItem)
      .attr('data-chat-anchor-key', flowKey)
      .attr('data-chat-flow-key', flowKey)
      .attr('data-chat-paging-anchor', node.kind !== 'turn-process' ? '' : undefined)
      .attr('data-chat-node-key', node.key)
      .attr('data-chat-group-part', props.groupPart)
      .attr('data-chat-flow-kind', node.kind)
      .attr('data-chat-turn', turn === undefined ? undefined : String(turn.turn))
      .attr('data-turn-process-member', member ? '' : undefined)
      .attr('data-turn-process-hidden', hidden ? '' : undefined)
      .onMount(HiddenBox({ value: {
        motion: props.motion, hidden, grow: false, member,
        onReveal: () => { if (member) setOpen(true) },
        onCollapsed: () => {
          const reset = model.reset
          reset.set(reset.getSnapshot() + 1)
        },
      } }))
      .children(props.renderSlot(h, 'conversation.chat.node', owner, {
        entryKey: node.kind,
        fallback: JsonBlock(h, {
          props: {
            label: props.t('message.unknownSurface', { type: node.kind }),
            payload: node.data,
            truncatedLabel: total => props.t('json.truncated', { total }),
          },
        }),
      }))
  },
})
