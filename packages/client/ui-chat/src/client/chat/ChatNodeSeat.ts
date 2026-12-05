import { Component, Mount, UiAtom } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { Atom } from 'effect/reactivity'
import { atomRead, createSnapshotStore, SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { componentProps, JsonBlock } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatNodeOwnerProps, ChatFlowSlotProps } from '../contract/slots.ts'
import type { ChatNode } from '../contract/chat-nodes.ts'
import type { ChatSnapshot, ChatTurnProcessPresentation } from '../contract/snapshot.ts'
import type { ChatPresentationPolicy } from '../presentation-policy.ts'
import { hasAssistantReplyContent } from '../contract/assistant-content.ts'
import { isAtOrOutside } from '../contract/group-tree.ts'
import { turnProcessAlwaysOpen } from '../contract/turn-process.ts'
import { turnProcessOpen } from '../stores.ts'
import { FlowHiddenController, hiddenOrCollapsing } from './flow-motion.ts'
import css from './ChatView.module.css'

export type ChatNodeSeatProps = Pick<ChatFlowSlotProps, 'sources' | 'keyedSources' | 'store' | 'actions' | 'renderSlot' | 'renderFactorySlot' | 't' | 'deferCollapse'>
  & ChatNodeOwnerProps & { readonly nodeKey: string; readonly nodeStore: ChatSnapshot['nodes'] }

const NodeRead = atomRead('ChatNodeSeat.node', (node: ChatNode | undefined) => node)
const BottomRead = atomRead('ChatNodeSeat.bottom', (bottom: boolean) => bottom)
const ProcessRead = atomRead('ChatNodeSeat.process', (process: ChatTurnProcessPresentation | undefined) => process)
const PolicyRead = atomRead('ChatNodeSeat.policy', (policy: ChatPresentationPolicy) => policy)
const StoredOpen = UiAtom.family(Atom.family((props: ChatNodeSeatProps) => Atom.make(get => {
  const presentation = get(props.keyedSources.chatNodeProcess(props.nodeKey))
  const spec = presentation?.spec
  return spec !== undefined && turnProcessOpen(get(props.store), spec,
    get(props.keyedSources.chatNodeBottom(props.nodeKey)) && props.deferCollapse)
})), { name: 'ChatNodeSeat.storedOpen' })

const HideNode = Mount.make('ChatNodeSeat.hide', { args: componentProps<{
  motion: ChatNodeSeatProps['motion']; hidden: boolean; member: boolean; reveal: () => void
  reset: ReturnType<typeof createSnapshotStore<number>>
}>() }, (element: HTMLDivElement, _args, changes) => Effect.gen(function*() {
  let controller: FlowHiddenController | undefined
  let motion: ChatNodeSeatProps['motion']
  let hidden = false
  yield* Effect.addFinalizer(() => Effect.sync(() => { controller?.dispose() }))
  yield* Stream.runForEach(changes, args => Effect.sync(() => {
    if (controller === undefined || motion !== args.motion) {
      controller?.dispose(); motion = args.motion
      controller = new FlowHiddenController(motion)
      controller.ref(element)
    }
    controller.commit(args.hidden, args.reveal)
    if (!hidden && args.hidden && args.member && hiddenOrCollapsing(element)) args.reset.set(args.reset.getSnapshot() + 1)
    hidden = args.hidden
  }))
  return Component.noop
}))

type RoutedOwner = { [Kind in ChatNode['kind']]: ChatNodeOwnerProps & { readonly node: ChatNode<Kind> } }[ChatNode['kind']]

export const ChatNodeSeat = Html.component({
  name: 'ChatNodeSeat', props: componentProps<ChatNodeSeatProps>(),
  model: componentProps<{ reset: ReturnType<typeof createSnapshotStore<number>>; resetAtom: Atom.Atom<number>; atoms: SnapshotAtoms }>(),
  message: Schema.Never,
  reads: {
    node: { owner: NodeRead, select: (_model, props) => props.keyedSources.chatNode(props.nodeKey) },
    bottom: { owner: BottomRead, select: (_model, props) => props.keyedSources.chatNodeBottom(props.nodeKey) },
    process: { owner: ProcessRead, select: (_model, props) => props.keyedSources.chatNodeProcess(props.nodeKey) },
    policy: { owner: PolicyRead, select: (_model, props) => props.sources.presentation },
    storedOpen: { owner: StoredOpen, select: (_model, props) => props },
  },
}).make({
  init: () => {
    const reset = createSnapshotStore(0)
    const atoms = new SnapshotAtoms()
    return { reset, resetAtom: atoms.of(reset), atoms }
  },
  update: $ => $.model,
  view: h => {
    const props = h.props
    const { node, process, policy, storedOpen } = h.reads
    if (node === undefined) return null
    const spec = process?.spec
    const live = process !== undefined && !process.turnClosed
    const interleaved = process?.hasInterleavedInput === true
    const alwaysOpen = live || interleaved || turnProcessAlwaysOpen(node)
    const open = alwaysOpen || storedOpen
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
    const owner = {
      ...props, node,
      turnProcess: spec === undefined ? undefined : { spec, foldable, open, setOpen,
        hasContent: !interleaved && (spec.inlineReasoning || (policy.foldedReplies === 'all'
          ? process?.hasNonReplyProcess === true : process?.hasExternalProcess === true)) },
      disclosureReset: h.model.resetAtom,
      turnData: <K extends keyof import('@deepseek-ai/dsh-client-ui-conversation/client').ConversationTurnDataMap>(key: K) => {
        const source = turn?.data.source(key)
        return source === undefined ? undefined : h.model.atoms.of(source)
      },
    } as RoutedOwner
    const flowKey = props.groupPart === undefined || props.groupPart === 'response' ? node.key : JSON.stringify([node.key, props.groupPart])
    return h.div.class(css.flowItem).attr('data-chat-anchor-key', flowKey).attr('data-chat-flow-key', flowKey)
      .attr('data-chat-paging-anchor', node.kind !== 'turn-process' ? '' : undefined)
      .attr('data-chat-node-key', node.key).attr('data-chat-group-part', props.groupPart).attr('data-chat-flow-kind', node.kind)
      .attr('data-chat-turn', turn === undefined ? undefined : String(turn.turn))
      .attr('data-turn-process-member', member ? '' : undefined).attr('data-turn-process-hidden', hidden ? '' : undefined)
      .onMount(HideNode({ motion: props.motion, hidden, member, reveal: () => { if (member) setOpen(true) }, reset: h.model.reset }))
      .children(props.renderSlot(h, 'conversation.chat.node', owner, { entryKey: node.kind,
        fallback: JsonBlock(h, { props: { label: props.t('message.unknownSurface', { type: node.kind }), payload: node.data,
          truncatedLabel: total => props.t('json.truncated', { total }) } }),
      }))
  },
})
