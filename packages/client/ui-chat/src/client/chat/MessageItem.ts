/** Keyed Chat node renderers: user/steering bubbles, pending echoes, context, compaction, retry, and turn-terminal rows. */
import { Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { PendingSubmission } from '@deepseek-ai/dsh-api-session-controller/client'
import type { PropsRenderFactories, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import {
  IconBranchOutlineRegular, JsonBlock, StateDot, TextShimmer, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { FileAttachmentRef, ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { ContentBlock } from '@deepseek-ai/dsh-llm/types'
import type { UserTextFacts } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {
  ChatNodeOwnerProps, ChatNodeViewProps, ChatViewSlotProps, UserContentAttachment,
} from '../contract/slots.ts'
import type { ModelRetryNode, TurnErrorNode } from '../contract/snapshot.ts'
import type { CompactionChatData } from '../contract/chat-nodes.ts'
import { CommandStatusRow } from './CommandStatusRow.ts'
import { CompactionItem } from './CompactionItem.ts'
import { ContextInjectionRow } from './ContextInjectionRow.ts'
import { MessageIconActions } from './MessageIconActions.ts'
import { IntervalTick } from './timers.ts'
import css from './MessageItem.module.css'

type Translate = ChatViewSlotProps['t']

/** Retry countdown updates at this interval while a retry is scheduled. */
const RETRY_TICK_MS = 250

/** Retries are scheduled whole seconds from now, at least one. */
function retrySeconds(milliseconds: number): number {
  return Math.max(1, Math.ceil(milliseconds / 1_000))
}

/** Localized copy for a failed retry. */
function failureMessage(message: string, code: string | undefined, t: Translate): string {
  if (code === 'INTERRUPTED') return t('message.failure.interrupted')
  if (code === 'QUOTA' || code === 'ACCOUNT_QUOTA') return t('message.failure.quota')
  return code === 'AUTH' ? t('message.failure.auth') : message
}

/** Pure splitter over the wire content blocks. */
function contentParts(content: readonly unknown[]): {
  text: string
  attachments: UserContentAttachment[]
  rest: unknown[]
} {
  const texts: string[] = []
  const attachments: UserContentAttachment[] = []
  const rest: unknown[] = []
  for (const block of content) {
    const typed = block as { type?: string; text?: string; attachment?: ImageAttachmentRef | FileAttachmentRef | null }
    if (typed.type === 'text' && typeof typed.text === 'string') texts.push(typed.text)
    else if (typed.type === 'image' && typed.attachment !== undefined && typed.attachment !== null) {
      attachments.push({ type: 'image', image: { attachment: typed.attachment as ImageAttachmentRef } })
    } else if (typed.type === 'file' && typed.attachment !== undefined && typed.attachment !== null) {
      attachments.push({ type: 'file', file: typed.attachment as FileAttachmentRef })
    } else rest.push(block)
  }
  return { text: texts.join(''), attachments, rest }
}

type UserBeforeSeat = PropsRenderSlots<'conversation.chat.user.before'>['renderSlotChain']

/** Props of the user/steering keyed renderer. */
export type UserMessageNodeViewProps = ChatNodeViewProps<'user' | 'steering'> & PropsRenderSlots<'conversation.chat.user.before'> & {
  /** Bound by the `user` keyed registration, the only entry that declares the seat. */
  readonly renderSlotChain?: UserBeforeSeat | undefined
}

interface UserMessageNodeData {
  readonly content: readonly unknown[]
  readonly time?: number | undefined
  readonly batchStart?: boolean | undefined
  readonly referenceLabels?: readonly string[] | undefined
  readonly skillNames?: readonly string[] | undefined
  readonly source: unknown
}

/**
 * Official user and admitted-steering keyed Chat renderer. The message-source
 * chain seat renders directly above the bubble.
 */
export const UserMessageNodeView = Html.component({
  name: 'UserMessageNodeView',
  props: componentProps<UserMessageNodeViewProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const node = props.node as { kind: 'user' | 'steering'; data: UserMessageNodeData }
    const parts = contentParts(node.data.content)
    const facts: Readonly<Partial<UserTextFacts>> = {
      ...(node.data.referenceLabels === undefined ? {} : { sessionLabels: node.data.referenceLabels }),
      ...(node.data.skillNames === undefined ? {} : { skillNames: node.data.skillNames }),
    }
    return h.div
      .class(css.userRow)
      .attr('data-chat-steering-batch', node.kind === 'steering' && node.data.batchStart === true ? 'start' : undefined)
      .children(
        props.renderSlotChain?.(h, 'conversation.chat.user.before',
          { source: node.data.source, kind: node.kind }),
        props.renderFactorySlot(h, 'conversation.chat.user.content', {
          content: {
            text: parts.text,
            attachments: parts.attachments,
            extraBlocks: parts.rest,
            ...(node.data.referenceLabels === undefined ? {} : { referenceLabels: node.data.referenceLabels }),
          },
          loadImage: props.loadImage,
          facts,
          interactive: true,
        }),
        MessageIconActions(h, {
          key: 'message-icon-actions',
          props: { text: parts.text, time: node.data.time, clock: 'start', className: css.actions, t: props.t },
        }),
      )
  },
})

/** Props of the pending steering bubble. */
export interface PendingSteeringBubbleProps {
  readonly content: readonly unknown[]
  readonly renderFactorySlot: PropsRenderFactories['renderFactorySlot']
  readonly loadImage: ChatNodeOwnerProps['loadImage']
  readonly t: Translate
}

/** Host-authoritative pending steering bubble with the durable row's visual language. */
export const PendingSteeringBubble = Html.component({
  name: 'PendingSteeringBubble',
  props: componentProps<PendingSteeringBubbleProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const parts = contentParts(props.content)
    return h.div.class(css.userRow).attr('data-pending-steering', 'true').children(
      props.renderFactorySlot(h, 'conversation.chat.user.content', {
        content: { text: parts.text, attachments: parts.attachments, extraBlocks: parts.rest },
        loadImage: props.loadImage,
        facts: {},
        interactive: false,
      }),
      MessageIconActions(h, {
        key: 'message-icon-actions',
        props: { text: parts.text, clock: 'start', className: css.actions, t: props.t },
      }),
    )
  },
})

/** Attachment snapshot carried by a local submission. */
interface SubmissionAttachment {
  readonly type: 'image' | 'file'
  readonly value: {
    readonly previewUrl?: string
    readonly name?: string
    readonly width?: number
    readonly height?: number
  }
}

/** Props of the local submission echo bubble. */
export interface PendingSubmissionBubbleProps {
  readonly submission: PendingSubmission
  readonly renderFactorySlot: PropsRenderFactories['renderFactorySlot']
  readonly loadImage: ChatNodeOwnerProps['loadImage']
  readonly t: Translate
}

/** Local transcript or steering submission echo replaced by the durable occurrence. */
export const PendingSubmissionBubble = Html.component({
  name: 'PendingSubmissionBubble',
  props: componentProps<PendingSubmissionBubbleProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const submission = props.submission as PendingSubmission & { attachments: readonly SubmissionAttachment[] }
    const previewAttachments: readonly UserContentAttachment[] = submission.attachments.map(
      (attachment): UserContentAttachment => {
        if (attachment.type !== 'image') return { type: 'file', file: attachment.value as FileAttachmentRef }
        return {
          type: 'image',
          image: {
            preview: {
              url: attachment.value.previewUrl ?? '',
              ...(attachment.value.name === undefined ? {} : { name: attachment.value.name }),
              ...(attachment.value.width === undefined ? {} : { width: attachment.value.width }),
              ...(attachment.value.height === undefined ? {} : { height: attachment.value.height }),
            },
          },
        }
      },
    )
    return h.div
      .class(css.userRow)
      .attr('data-pending-steering', submission.placement === 'steering' ? 'true' : undefined)
      .attr('data-submission-echo', 'true')
      .children(
        props.renderFactorySlot(h, 'conversation.chat.user.content', {
          content: { text: submission.text, attachments: previewAttachments, extraBlocks: [] as readonly ContentBlock[] },
          loadImage: props.loadImage,
          facts: {},
          interactive: false,
        }),
        MessageIconActions(h, {
          key: 'message-icon-actions',
          props: { text: submission.text, time: submission.time, clock: 'start', className: css.actions, t: props.t },
        }),
      )
  },
})

/** Props of the context keyed renderer. */
export type ContextMessageNodeViewProps = ChatNodeViewProps<'context'> & PropsRenderSlots<never>

/** Injected-context keyed Chat renderer. */
export const ContextMessageNodeView = Html.component({
  name: 'ContextMessageNodeView',
  props: componentProps<ContextMessageNodeViewProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const data = h.props.node.data
    return ContextInjectionRow(h, {
      key: 'context-injection',
      props: { content: data.content, source: data.source, producer: data.producer, form: data.form, t: h.props.t },
    })
  },
})

/** Props of the compaction keyed renderer. */
export type CompactionNodeViewProps = ChatNodeViewProps<'compaction'> & PropsRenderSlots<never> & {
  readonly openCompaction?: ((seq: number, signal: AbortSignal) => Promise<string | null>) | undefined
}

/** Automatic compaction keyed Chat renderer. */
export const CompactionNodeView = Html.component({
  name: 'CompactionNodeView',
  props: componentProps<CompactionNodeViewProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const t = props.t
    const data = props.node.data as CompactionChatData
    if (data.kind === 'compaction-progress') {
      const title = t('message.compaction.commandTitle')
      if (data.status === 'running') {
        return CommandStatusRow(h, {
          key: 'compaction-progress-running',
          props: { title, state: 'running', summary: t('message.compaction.running'), body: null, t },
        })
      }
      const error = data.status === 'interrupted' ? t('message.taskStopped') : data.error
      return CommandStatusRow(h, {
        key: 'compaction-progress-settled',
        props: {
          title,
          state: error === undefined ? 'ok' : 'error',
          summary: error ?? t('command.done'),
          body: error !== undefined && error.includes('\n') ? error : null,
          t,
        },
      })
    }
    return CompactionItem(h, {
      key: `compaction-${String(data.seq)}`,
      props: { node: data, openCompaction: props.openCompaction, t },
    })
  },
})

/** Props of the inherited-history separator. */
export type InheritedHistoryNodeViewProps = ChatNodeViewProps<'inherited-history'> & PropsRenderSlots<never>

/** Divider between a forked Session's inherited history and its own messages. */
export const InheritedHistoryNodeView = Html.component({
  name: 'InheritedHistoryNodeView',
  props: componentProps<InheritedHistoryNodeViewProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const label = h.props.t('message.inheritedHistory')
    return h.div.class(css.inheritedHistoryRow).attr('role', 'separator').attr('aria-label', label).children(
      h.span.class(css.inheritedHistoryLine).attr('aria-hidden', 'true'),
      h.span.class(css.inheritedHistoryCaption).attr('aria-hidden', 'true').children(
        IconBranchOutlineRegular(h, { props: { size: 14, className: css.inheritedHistoryIcon } }),
        h.span.class(css.inheritedHistoryLabel).children(label),
      ),
      h.span.class(css.inheritedHistoryLine).attr('aria-hidden', 'true'),
    )
  },
})

/** Props of the retry-chain renderer. */
export type RetryNodeViewProps = ChatNodeViewProps<'model-retry'> & PropsRenderSlots<never>

/** Correlated retry-chain keyed Chat renderer with a live countdown. */
export const RetryNodeView = Html.component({
  name: 'RetryNodeView',
  props: componentProps<RetryNodeViewProps>(),
  model: Schema.Struct({ deadline: Schema.Number, now: Schema.Number }),
  message: Schema.Struct({ _tag: Schema.Literal('Tick'), now: Schema.Number }),
}).make({
  init: ($) => {
    const node = ($.props as RetryNodeViewProps).node.data.current as ModelRetryNode
    const now = Date.now()
    return { deadline: now + node.delayMs, now }
  },
  update: ($, message) => $.set({ deadline: $.model.deadline, now: message.now }),
  view: (h, model) => {
    const props = h.props
    const node = props.node.data.current as ModelRetryNode
    const t = props.t
    const active = node.retryState === 'scheduled'
    const remaining = retrySeconds(model.deadline - model.now)
    let label: string
    if (active) label = t('message.retry.active')
    else if (node.retryState === 'cancelled') label = t('message.retry.cancelled')
    else if (node.retryState === 'started') label = t('message.retry.started')
    else label = t('message.retry.scheduled')
    const maximum = node.mode === 'normal' ? String(node.maxRetries) : '∞'
    const statusText = t('message.retry.status', {
      label, retry: node.retry, maximum, seconds: active ? remaining : retrySeconds(node.delayMs),
    })
    return h.details
      .class(css.retryRow)
      .attr('data-active', active ? 'true' : undefined)
      .onMount(IntervalTick({ value: { intervalMs: RETRY_TICK_MS, paused: !active || remaining <= 1 } })
        .pipe(Mount.map((now: number) => ({ _tag: 'Tick', now }) as const)))
      .children(
        h.summary.class(css.retrySummary).children(
          h.span.class(css.retryText).attr('role', 'status').children(
            TextShimmer(h, { text: statusText, active }),
          ),
        ),
        h.div.class(css.retryDetails).children(
          h.div.children(
            h.span.class(css.retryDetailLabel).children(t('message.retry.delay')),
            t('duration.milliseconds', { milliseconds: Math.round(node.delayMs) }),
          ),
          h.div.children(
            h.span.class(css.retryDetailLabel).children(t('message.retry.failure')),
            failureMessage(node.failure.message, node.failure.code, t),
          ),
        ),
      )
  },
})

/** Props of the terminal turn-error renderer. */
export type TurnErrorNodeViewProps = ChatNodeViewProps<'turn-error'> & PropsRenderSlots<never>

/** Persistent, turn-positioned feedback for a terminal failure. */
export const TurnErrorNodeView = Html.component({
  name: 'TurnErrorNodeView',
  props: componentProps<TurnErrorNodeViewProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const node = h.props.node.data as TurnErrorNode
    const t = h.props.t
    return h.div.class(css.turnErrorRow).attr('role', 'status').children(
      StateDot(h, { key: 'state-dot-error', props: { state: 'error', className: css.turnErrorDot } }),
      h.div.class(css.turnErrorCopy).children(
        h.span.class(css.turnErrorTitle).children(node.code === 'INTERRUPTED' ? t('message.taskStopped') : t('message.turnError')),
        h.span.class(css.turnErrorMessage).children(failureMessage(node.message, node.code, t)),
      ),
      node.code !== undefined && node.code !== 'INTERRUPTED'
        ? h.code.class(css.turnErrorCode).children(node.code)
        : undefined,
    )
  },
})

/** Props of the max-tokens turn-end notice. */
export type TurnMaxTokensNodeViewProps = ChatNodeViewProps<'turn-max-tokens'> & PropsRenderSlots<never>

/** Persistent notice for a turn ended at the output-token cap. */
export const TurnMaxTokensNodeView = Html.component({
  name: 'TurnMaxTokensNodeView',
  props: componentProps<TurnMaxTokensNodeViewProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.div.class(css.turnErrorRow).attr('role', 'status').children(
    StateDot(h, { key: 'state-dot-warning', props: { state: 'warning', className: css.turnErrorDot } }),
    h.div.class(css.turnErrorCopy).children(
      h.span.class(css.maxTokensTitle).children(h.props.t('message.maxTokens')),
      h.span.class(css.turnErrorMessage).children(h.props.t('message.maxTokens.hint')),
    ),
  ),
})

/** Props of the explicit unknown-surface renderer. */
export type UnknownNodeViewProps = ChatNodeViewProps<'unknown'> & PropsRenderSlots<never>

/** Explicit unknown-surface keyed Chat renderer. */
export const UnknownNodeView = Html.component({
  name: 'UnknownNodeView',
  props: componentProps<UnknownNodeViewProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const data = h.props.node.data as { type: string; data: unknown }
    return h.div.class(css.contextRow).children(
      JsonBlock(h, {
        props: {
          label: h.props.t('message.unknownSurface', { type: data.type }),
          payload: data.data,
          truncatedLabel: total => h.props.t('json.truncated', { total }),
        },
      }),
    )
  },
})
