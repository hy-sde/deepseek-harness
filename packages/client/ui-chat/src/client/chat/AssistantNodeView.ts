/** Streaming, settled, and interrupted Assistant states share one keyed renderer. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { Atom } from 'effect/reactivity'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { InjectFace, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { MarkdownDelegate } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  ChatFileMentions, ChatNodeViewProps, PresentationInjected, TurnTailOwnerProps,
} from '../contract/slots.ts'
import type { ChatPresentationPolicy } from '../presentation-policy.ts'
import type { ConversationTurnDataMap } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { AssistantMarkdown } from './AssistantMarkdown.ts'
import { markdownLabels } from '../markdown-labels.ts'

/** Business readers owned by the assistant renderer's Slot registration. */
export interface AssistantNodeInjected extends PresentationInjected {
  /** Resolve against the live Session directory. */
  resolveFilePath: (path: string) => string
  /** Resolve closing-Turn mentions with the supplied ordinary file gesture callback. */
  fileMentions: (
    owner: TurnTailOwnerProps,
    getFileTriggerProps: NonNullable<Parameters<ChatFileMentions['forClosing']>[2]>,
  ) => ReturnType<ChatFileMentions['forClosing']>
}

/** Props of the assistant keyed renderer. */
export type AssistantNodeViewProps = ChatNodeViewProps<'assistant-step'>
  & InjectFace<AssistantNodeInjected>
  & PropsRenderSlots<'conversation.chat.reasoning.body' | 'conversation.chat.message.images'>

const AbsentTurnData = Atom.make<undefined>(undefined)
const TailRead = atomRead('chat/assistant/turn-tail', (value: ConversationTurnDataMap['turn-tail'] | undefined) => value)
const PolicyRead = atomRead('chat/assistant/policy', (value: ChatPresentationPolicy) => value)

export const AssistantNodeView = Html.component({
  name: 'AssistantNodeView',
  props: componentProps<AssistantNodeViewProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: {
    policy: { owner: PolicyRead, select: (_model, props) => props.sources.presentation },
    tail: { owner: TailRead, select: (_model, props) => props.turnData('turn-tail') ?? AbsentTurnData },
  },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const data = props.node.data
    const turn = props.node.location.kind === 'turn' || props.node.location.kind === 'step'
      ? props.node.location.turn
      : undefined
    const tail = h.reads.tail
    const owner = (() => {
      if (turn?.status !== 'closed' || data.finalNode === undefined) return undefined
      if (tail?.closing?.finalNode.seq !== data.finalNode.seq) return undefined
      return { turn, seq: data.finalNode.seq, openFile: props.openFile } satisfies TurnTailOwnerProps
    })()
    const getFileTriggerProps = (path: string) => props.markdown?.getTriggerProps?.({
      kind: 'file', path: props.resolveFilePath(path),
    }) ?? {}
    const mentions = owner === undefined ? undefined : props.fileMentions(owner, getFileTriggerProps)
    const keepReplies = h.reads.policy.foldedReplies === 'all'
    const reasoningHidden = props.turnProcess !== undefined
      && props.turnProcess.foldable
      && (keepReplies
        ? props.groupPart !== 'reasoning'
        : props.turnProcess.spec.answerStep === data.step && props.turnProcess.spec.inlineReasoning)
      && !props.turnProcess.open
    const delegate: MarkdownDelegate = props.markdown ?? {}
    return AssistantMarkdown(h, {
      key: 'assistant-markdown',
      props: {
        blocks: data.blocks,
        groupPart: props.groupPart,
        streaming: data.status === 'running',
        textInteractionSource: data.status === 'settled' && data.finalNode?.messageId !== undefined,
        interrupted: data.status === 'interrupted',
        loadImage: props.loadImage,
        reset: props.disclosureReset,
        preview: h.reads.policy.settledReasoningPreview,
        reasoningHidden,
        fileMentions: mentions,
        revealProcess: () => { props.turnProcess?.setOpen(true) },
        delegate,
        labels: markdownLabels(props.t),
        renderSlot: props.renderSlot,
        t: props.t,
      },
    })
  },
})
