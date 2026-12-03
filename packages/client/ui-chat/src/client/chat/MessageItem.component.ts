/**
 * Effect UI port of the keyed Chat node-renderer row, mirroring the React
 * {@link ./MessageItem.tsx | MessageItem}: user/steering bubbles, the local
 * pending submissions, the injected-context disclosure, compaction chains,
 * retry chains, and the turn-terminal rows.
 *
 * Differences from React (documented for M6): the React file composes the
 * {@link ./MessageIconActions.tsx | MessageIconActions},
 * {@link ./CommandStatusRow.tsx | CommandStatusRow} and
 * {@link ./CompactionItem.tsx | CompactionItem} components; this twin mounts
 * their Effect twins directly so child updates stay inside each child and
 * re-emit upward. The React file resolves compaction availability through the
 * injected `useCompactionPreview` hook; the owner folds that into the
 * resolved `openCompaction` face (or `undefined`) the twin receives as plain
 * props. The React `ModelRetryItem` countdown drives a `setInterval` from
 * local state; no Effect timer seam exists yet, so the twin renders the
 * scheduled seconds from node props and refreshes on owner updates (M6
 * deviation). The internal {@link ContextInjectionRowEffect} restates the
 * shared DisclosureRow DOM like the CommandStatusRow twin does; its recall
 * icon keeps a static glyph placeholder until a reference-icon twin exists.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type {
  ChatNodeViewProps, ChatViewSlotProps, UserContentAttachment,
} from '../contract/slots.ts'
import type { FileAttachmentRef, ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { ContentBlock } from '@deepseek-ai/dsh-llm/types'
import type { ContextMessageNode, ModelRetryNode, TurnErrorNode } from '../contract/snapshot.ts'
import type { CompactionProgress } from '../conversation-nodes/compaction.ts'
import type { CompactionSummaryNode } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { StateDotEffect } from '@deepseek-ai/dsh-client-ui-primitives/src/StateDot.component.ts'
import { MessageIconActionsEffect } from './MessageIconActions.component.ts'
import { CommandStatusRowEffect } from './CommandStatusRow.component.ts'
import { CompactionItemEffect } from './CompactionItem.component.ts'
import { ContextBodyEffect, contextBodyEffect } from './ContextBody.component.ts'
import css from './MessageItem.module.css'
import cssContextInjection from './ContextInjectionRow.module.css'
import cssJson from '@deepseek-ai/dsh-client-ui-primitives/src/markdown/JsonBlock.module.css'
import cssShimmer from '@deepseek-ai/dsh-client-ui-primitives/src/TextShimmer.module.css'

type Translate = ChatViewSlotProps['t']


/** Model-facing payloads stay bounded at the disclosure, matching the JsonBlock primitive. */
const MAX_JSON_CHARS = 20_000

/** Retries are scheduled whole seconds from now, at least one. */
function retrySeconds(milliseconds: number): number {
  return Math.max(1, Math.ceil(milliseconds / 1_000))
}

/** Localized copy for a failed retry, mirroring the React helper. */
function failureMessage(message: string, code: string | undefined, t: Translate): string {
  if (code === 'INTERRUPTED') return t('message.failure.interrupted')
  if (code === 'QUOTA' || code === 'ACCOUNT_QUOTA') return t('message.failure.quota')
  return code === 'AUTH' ? t('message.failure.auth') : message
}

/** Pure splitter over the wire content blocks, mirroring the React helper. */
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

/** Props the Effect mount binds for the user/steering keyed renderer. */
export interface UserMessageNodeViewEffectProps {
  readonly node: ChatNodeViewProps<'user' | 'steering'>['node']
  readonly renderSlotChain: unknown
  readonly renderFactorySlot: unknown
  readonly loadImage: unknown
  readonly t: Translate
  readonly writeCopy: unknown
}

export const UserMessageNodeViewEffect = Html.component({
  name: 'UserMessageNodeView',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    node: Schema.Unknown,
    renderSlotChain: Schema.optional(Schema.Unknown),
    renderFactorySlot: Schema.Unknown,
    loadImage: Schema.Unknown,
    t: Schema.Unknown,
    writeCopy: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props as unknown as UserMessageNodeViewEffectProps
    const node = props.node as {
      kind: 'user' | 'steering'
      data: {
        content: readonly unknown[]
        time?: number
        batchStart?: boolean
        referenceLabels?: readonly string[]
        skillNames?: readonly string[]
        source: unknown
      }
    }
    const t = props.t
    const parts = contentParts(node.data.content)
    const prepared = {
      text: parts.text,
      attachments: parts.attachments,
      extraBlocks: parts.rest as readonly ContentBlock[],
      ...(node.data.referenceLabels === undefined ? {} : { referenceLabels: node.data.referenceLabels }),
    }
    const facts = {
      ...(node.data.referenceLabels === undefined ? {} : { sessionLabels: node.data.referenceLabels }),
      ...(node.data.skillNames === undefined ? {} : { skillNames: node.data.skillNames }),
    }
    const row = h.div
      .class(css.userRow)
      .attr('data-chat-steering-batch', node.kind === 'steering' && node.data.batchStart === true ? 'start' : undefined)
    const children: unknown[] = []
    const seat = (props.renderSlotChain as
        | ((name: string, input: unknown, options?: unknown) => unknown)
        | undefined)?.(
      'conversation.chat.user.before',
      { source: node.data.source, kind: node.kind },
      { fallback: null },
    )
    if (seat !== undefined) children.push(seat as never)
    children.push(
      ((props.renderFactorySlot as (name: string, input: unknown) => unknown)('conversation.chat.user.content', {
        content: prepared,
        loadImage: props.loadImage,
        facts,
        interactive: true,
      })) as never,
      MessageIconActionsEffect(h, {
        key: 'message-icon-actions',
        props: {
          text: parts.text,
          time: node.data.time,
          clock: 'start' as const,
          className: css.actions,
          onBranch: undefined,
          writeCopy: props.writeCopy as ((text: string) => void) | undefined,
          t,
        },
      }),
    )
    return row.children(...children as never)
  },
})

/** Props the Effect mount binds for the pending steering bubble. */
export interface PendingSteeringBubbleEffectProps {
  readonly content: readonly unknown[]
  readonly renderFactorySlot: unknown
  readonly loadImage: unknown
  readonly t: Translate
  readonly writeCopy: unknown
}

export const PendingSteeringBubbleEffect = Html.component({
  name: 'PendingSteeringBubble',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    content: Schema.Unknown,
    renderFactorySlot: Schema.Unknown,
    loadImage: Schema.Unknown,
    t: Schema.Unknown,
    writeCopy: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props as unknown as PendingSteeringBubbleEffectProps
    const t = props.t
    const content = props.content as readonly unknown[]
    const parts = contentParts(content)
    const prepared = {
      text: parts.text,
      attachments: parts.attachments,
      extraBlocks: parts.rest as readonly ContentBlock[],
    }
    const row = h.div
      .class(css.userRow)
      .attr('data-pending-steering', 'true')
    return row.children(
      ((props.renderFactorySlot as (name: string, input: unknown) => unknown)('conversation.chat.user.content', {
        content: prepared,
        loadImage: props.loadImage,
        facts: {},
        interactive: false,
      })) as never,
      MessageIconActionsEffect(h, {
        key: 'message-icon-actions',
        props: {
          text: parts.text,
          clock: 'start' as const,
          className: css.actions,
          onBranch: undefined,
          writeCopy: props.writeCopy as ((text: string) => void) | undefined,
          t,
        },
      }),
    )
  },
})

/** Attachment snapshot carried by a local submission, as the owner folds it. */
interface SubmissionAttachment {
  readonly type: 'image' | 'file'
  readonly value: {
    readonly previewUrl?: string
    readonly name?: string
    readonly width?: number
    readonly height?: number
  }
}

/** Props the Effect mount binds for the local submission echo bubble. */
export interface PendingSubmissionBubbleEffectProps {
  readonly submission: {
    readonly text: string
    readonly placement: 'last' | 'steering'
    readonly time: number
    readonly attachments: readonly SubmissionAttachment[]
  }
  readonly renderFactorySlot: unknown
  readonly loadImage: unknown
  readonly t: Translate
  readonly writeCopy: unknown
}

export const PendingSubmissionBubbleEffect = Html.component({
  name: 'PendingSubmissionBubble',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    submission: Schema.Unknown,
    renderFactorySlot: Schema.Unknown,
    loadImage: Schema.Unknown,
    t: Schema.Unknown,
    writeCopy: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props as unknown as PendingSubmissionBubbleEffectProps
    const submission = props.submission
    const previewAttachments: readonly UserContentAttachment[] = submission.attachments.map(
      (attachment): UserContentAttachment =>
        attachment.type === 'image'
          ? {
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
          : { type: 'file', file: attachment.value as FileAttachmentRef },
    )
    const row = h.div
      .class(css.userRow)
      .attr('data-pending-steering', submission.placement === 'steering' ? 'true' : undefined)
      .attr('data-submission-echo', 'true')
    return row.children(
      ((props.renderFactorySlot as (name: string, input: unknown) => unknown)('conversation.chat.user.content', {
        content: { text: submission.text, attachments: previewAttachments, extraBlocks: [] as readonly ContentBlock[] },
        loadImage: props.loadImage,
        facts: {},
        interactive: false,
      })) as never,
      MessageIconActionsEffect(h, {
        key: 'message-icon-actions',
        props: {
          text: submission.text,
          time: submission.time,
          clock: 'start' as const,
          className: css.actions,
          onBranch: undefined,
          writeCopy: props.writeCopy as ((text: string) => void) | undefined,
          t: props.t,
        },
      }),
    )
  },
})

/** Props the internal context-injection disclosure twin binds. */
export interface ContextInjectionRowEffectProps {
  readonly content: readonly unknown[]
  readonly source: unknown
  readonly producer: { readonly role: 'recall' | 'injection'; readonly label: string | null }
  readonly form: unknown
  readonly t: Translate
}

/**
 * Effect UI port of the injected-context disclosure, mirroring the React
 * {@link ./ContextInjectionRow.tsx | ContextInjectionRow}: one disclosure row
 * naming the producer role and label, with the form-specific body below.
 *
 * Differences from React (documented for M6): the React row composes the
 * shared DisclosureRow primitive; no Effect twin exists yet, so this twin
 * restates its DOM against the primitive's own CSS module. The recall-kind
 * icon keeps a static glyph placeholder until a reference-icon twin exists.
 */
export const ContextInjectionRowEffect = Html.component({
  name: 'ContextInjectionRow',
  model: Schema.Struct({ open: Schema.optional(Schema.Boolean) }),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
  props: Schema.Struct({
    content: Schema.Unknown,
    source: Schema.Unknown,
    producer: Schema.Unknown,
    form: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'Toggle') return $.evolve({ open: $.model.open !== true })
    return $.model
  },
  view: (h, model) => {
    const props = h.props as unknown as ContextInjectionRowEffectProps
    const t = props.t
    const content = props.content as ReadonlyArray<{ type: string; toolName?: string }>
    const producer = props.producer
    const resolved = contextBodyEffect(
      props.form as Parameters<typeof contextBodyEffect>[0],
      { content: props.content as ContextMessageNode['content'], source: props.source, t },
    )
    const toolBlocks = content.length > 0
      && content.every(block => block.type === 'tool-addition' || block.type === 'tool-removal')
      ? content
      : undefined
    const added = toolBlocks?.flatMap(block => (block.type === 'tool-addition' ? [block.toolName ?? ''] : [])) ?? []
    const removed = toolBlocks?.flatMap(block => (block.type === 'tool-removal' ? [block.toolName ?? ''] : [])) ?? []
    const single = toolBlocks?.length === 1 ? toolBlocks[0] : undefined
    const toolSummary = toolBlocks === undefined || single !== undefined ? null
      : added.length > 0 && removed.length > 0
        ? t('message.toolsChanged', { added: added.length, removed: removed.length })
        : added.length > 0
          ? t('message.toolsAddedCount', { count: added.length })
          : t('message.toolsRemovedCount', { count: removed.length })
    const open = model.open === true && single === undefined
    const expandable = single === undefined
    const title = single !== undefined
      ? t(single.type === 'tool-addition' ? 'message.toolAdded' : 'message.toolRemoved', { name: single.toolName })
      : t(toolBlocks !== undefined
        ? 'message.toolsUpdated'
        : producer.role === 'recall' ? 'message.contextRecall' : 'message.contextInjection')
    const svgIcon = (id: string) =>
      h.svg
        .attr('data-icon', id)
        .attr('aria-hidden', 'true')
        .attr('width', '14')
        .attr('height', '14')
        .children(h.use.attr('href', `#${id}`))
    const sep = () => h.span.class(cssContextInjection.sep).attr('aria-hidden', 'true')
    const collapsedContent = toolSummary !== null
      ? [sep(), h.span.class(cssContextInjection.summary).children(toolSummary)]
      : toolBlocks !== undefined || producer.label === null
        ? []
        : [
          sep(),
          h.span.class(cssContextInjection.source).attr('data-context-source', '').children(producer.label),
          ...(resolved.summary !== null
            ? [sep(), h.span.class(cssContextInjection.summary).attr('data-context-summary', '').children(resolved.summary)]
            : []),
        ]
    const body = toolBlocks === undefined
      ? ContextBodyEffect(h, { key: 'context-body', props: { ...resolved.body.props, kind: resolved.body.kind } })
      : h.div.class(cssContextInjection.toolChanges).children(
        ...(added.length > 0 ? [h.div.children(t('message.toolsAdded', { names: added.join(', ') }))] : []),
        ...(removed.length > 0 ? [h.div.children(t('message.toolsRemoved', { names: removed.join(', ') }))] : []),
      )
    return h.div
      .class(css.contextRow)
      .children(
        h.div
          .class(cssContextInjection.root)
          .attr('data-open', open ? 'true' : undefined)
          .children(
            h.div
              .class(cssContextInjection.header)
              .attr('data-disclosure-header', '')
              .children(
                h.div
                  .class(cssContextInjection.row)
                  .attr('data-disclosure-row', '')
                  .attr('data-expandable', expandable ? 'true' : undefined)
                  .attr('role', expandable ? 'button' : undefined)
                  .attr('tabindex', expandable ? '0' : undefined)
                  .attr('aria-expanded', expandable ? (open ? 'true' : 'false') : undefined)
                  .on('click', () => (expandable ? { _tag: 'Toggle' } : undefined))
                  .on('keydown', (event) => {
                    if (!expandable) return undefined
                    if (event.key !== 'Enter' && event.key !== ' ') return undefined
                    return { _tag: 'Toggle' }
                  })
                  .children(
                    h.span
                      .class(cssContextInjection.icon)
                      .children(
                        ...(toolBlocks !== undefined
                          ? [svgIcon('dsw-icon-browse-outline-regular')]
                          : producer.role === 'recall'
                            ? [h.span
                              .attr('data-context-recall-icon', '')
                              .children(svgIcon('dsw-icon-reference-session-outline-regular'))]
                            : [svgIcon('dsw-icon-context-injection-outline-regular')]),
                      ),
                    h.span.class(cssContextInjection.title).children(title),
                    ...collapsedContent,
                    expandable
                      ? h.svg
                        .class(cssContextInjection.chevron)
                        .attr('data-icon', 'dsw-icon-chevron-down-outline-regular')
                        .attr('aria-hidden', 'true')
                        .attr('width', '14')
                        .attr('height', '14')
                        .children(h.use.attr('href', '#dsw-icon-chevron-down-outline-regular'))
                      : undefined,
                  ),
              ),
            ...(open
              ? [h.div
                .class(cssContextInjection.body)
                .attr('data-context-injection-body', '')
                .attr('data-context-form', resolved.rendered ?? undefined)
                .children(body)]
              : []),
          ),
      )
  },
})

/** Props the Effect mount binds for the injected-context keyed renderer. */
export interface ContextMessageNodeViewEffectProps {
  readonly node: ChatNodeViewProps<'context'>['node']
  readonly t: Translate
}

export const ContextMessageNodeViewEffect = Html.component({
  name: 'ContextMessageNodeView',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    node: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props as unknown as ContextMessageNodeViewEffectProps
    const data = props.node.data as {
      content: readonly unknown[]
      source: unknown
      producer: ContextInjectionRowEffectProps['producer']
      form: unknown
    }
    return ContextInjectionRowEffect(h, {
      key: 'context-injection',
      props: { content: data.content, source: data.source, producer: data.producer, form: data.form, t: props.t },
    })
  },
})

/** Props the Effect mount binds for the compaction keyed renderer. */
export interface CompactionNodeViewEffectProps {
  readonly node: ChatNodeViewProps<'compaction'>['node']
  readonly openCompaction: ((seq: number, signal: AbortSignal) => Promise<string | null>) | undefined
  readonly t: Translate
}

export const CompactionNodeViewEffect = Html.component({
  name: 'CompactionNodeView',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    node: Schema.Unknown,
    openCompaction: Schema.optional(Schema.Unknown),
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props as unknown as CompactionNodeViewEffectProps
    const t = props.t
    const data = props.node.data as CompactionSummaryNode | CompactionProgress
    if (data.kind === 'compaction-progress') {
      const title = t('message.compaction.commandTitle')
      if (data.status === 'running') {
        return CommandStatusRowEffect(h, {
          key: 'compaction-progress-running',
          props: { title, state: 'running', summary: t('message.compaction.running'), body: undefined, t },
        })
      }
      const error = data.status === 'interrupted' ? t('message.taskStopped') : data.error
      return CommandStatusRowEffect(h, {
        key: 'compaction-progress-settled',
        props: {
          title,
          state: error === undefined ? 'ok' : 'error',
          summary: error ?? t('command.done'),
          body: error !== undefined && error.includes('\n') ? error : undefined,
          t,
        },
      })
    }
    return CompactionItemEffect(h, {
      key: `compaction-${String(data.seq ?? '')}`,
      props: {
        node: data,
        openCompaction: props.openCompaction,
        title: undefined,
        fallbackSummary: undefined,
        t,
      },
    })
  },
})

/** Props the Effect mount binds for the inherited-history separator. */
export interface InheritedHistoryNodeViewEffectProps {
  readonly node: ChatNodeViewProps<'inherited-history'>['node']
  readonly t: Translate
}

export const InheritedHistoryNodeViewEffect = Html.component({
  name: 'InheritedHistoryNodeView',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    node: Schema.optional(Schema.Unknown),
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props as unknown as InheritedHistoryNodeViewEffectProps
    const label = props.t('message.inheritedHistory')
    return h.div
      .class(css.inheritedHistoryRow)
      .attr('role', 'separator')
      .attr('aria-label', label)
      .children(
        h.span.class(css.inheritedHistoryLine).attr('aria-hidden', 'true'),
        h.span.class(css.inheritedHistoryCaption).attr('aria-hidden', 'true').children(
          h.svg
            .class(css.inheritedHistoryIcon)
            .attr('data-icon', 'dsw-icon-branch-outline-regular')
            .attr('aria-hidden', 'true')
            .attr('width', '14')
            .attr('height', '14')
            .children(h.use.attr('href', '#dsw-icon-branch-outline-regular')),
          h.span.class(css.inheritedHistoryLabel).children(label),
        ),
        h.span.class(css.inheritedHistoryLine).attr('aria-hidden', 'true'),
      )
  },
})

/** Props the Effect mount binds for the correlated retry-chain renderer. */
export interface RetryNodeViewEffectProps {
  readonly node: ChatNodeViewProps<'model-retry'>['node']
  readonly t: Translate
}

export const RetryNodeViewEffect = Html.component({
  name: 'RetryNodeView',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    node: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props as unknown as RetryNodeViewEffectProps
    const node = props.node.data.current as ModelRetryNode
    const t = props.t
    const active = node.retryState === 'scheduled'
    const label = active
      ? t('message.retry.active')
      : node.retryState === 'cancelled'
        ? t('message.retry.cancelled')
        : node.retryState === 'started'
          ? t('message.retry.started')
          : t('message.retry.scheduled')
    const seconds = active ? 0 : retrySeconds(node.delayMs)
    const maximum = node.mode === 'normal' ? String(node.maxRetries) : '∞'
    const statusText = t('message.retry.status', { label, retry: node.retry, maximum, seconds })
    const shimmerText = (className: string, text: string, isRunning: boolean) =>
      h.span
        .attr('class', `${className} ${cssShimmer.text}`.trim())
        .attr('data-shimmer-text', isRunning ? text : undefined)
        .children(isRunning ? '' : text)
    return h.details
      .class(css.retryRow)
      .attr('data-active', active ? 'true' : undefined)
      .children(
        h.summary.class(css.retrySummary).children(
          h.span.class(css.retryText).attr('role', 'status').children(
            h.span
              .class(cssShimmer.root)
              .attr('data-shimmer', active ? 'true' : '')
              .children(
                h.span.class(cssShimmer.content).children(active ? '' : statusText),
                ...(active
                  ? [h.span
                    .class(cssShimmer.decoration)
                    .attr('aria-hidden', 'true')
                    .children(
                      h.span.class(cssShimmer.sweep).children(
                        h.span.class(`${cssShimmer.content} ${cssShimmer.highlight}`).children(
                          shimmerText('', statusText, true),
                        ),
                      ),
                    )]
                  : []),
              ),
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

/** Props the Effect mount binds for the terminal turn-error renderer. */
export interface TurnErrorNodeViewEffectProps {
  readonly node: ChatNodeViewProps<'turn-error'>['node']
  readonly t: Translate
}

export const TurnErrorNodeViewEffect = Html.component({
  name: 'TurnErrorNodeView',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    node: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props as unknown as TurnErrorNodeViewEffectProps
    const node = props.node.data as TurnErrorNode
    const t = props.t
    return h.div
      .class(css.turnErrorRow)
      .attr('role', 'status')
      .children(
        StateDotEffect(h, { key: 'state-dot-error', props: { state: 'error' as const, className: css.turnErrorDot } }),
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

/** Props the Effect mount binds for the max-tokens turn-end notice. */
export interface TurnMaxTokensNodeViewEffectProps {
  readonly node: ChatNodeViewProps<'turn-max-tokens'>['node']
  readonly t: Translate
}

export const TurnMaxTokensNodeViewEffect = Html.component({
  name: 'TurnMaxTokensNodeView',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    node: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props as unknown as TurnMaxTokensNodeViewEffectProps
    const t = props.t
    return h.div
      .class(css.turnErrorRow)
      .attr('role', 'status')
      .children(
        StateDotEffect(h, { key: 'state-dot-warning', props: { state: 'warning' as const, className: css.turnErrorDot } }),
        h.div.class(css.turnErrorCopy).children(
          h.span.class(css.maxTokensTitle).children(t('message.maxTokens')),
          h.span.class(css.turnErrorMessage).children(t('message.maxTokens.hint')),
        ),
      )
  },
})

/** Props the Effect mount binds for the unknown-surface renderer. */
export interface UnknownNodeViewEffectProps {
  readonly node: ChatNodeViewProps<'unknown'>['node']
  readonly t: Translate
}

export const UnknownNodeViewEffect = Html.component({
  name: 'UnknownNodeView',
  model: Schema.Struct({ open: Schema.optional(Schema.Boolean) }),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
  props: Schema.Struct({
    node: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'Toggle') return $.evolve({ open: $.model.open !== true })
    return $.model
  },
  view: (h, model) => {
    const props = h.props as unknown as UnknownNodeViewEffectProps
    const data = props.node.data as { type: string; data: unknown }
    const t = props.t
    let body = ''
    try {
      body = JSON.stringify(data.data, null, 2) ?? String(data.data)
    } catch {
      // stringify throws only on cycles; the opaque string keeps the surface name visible.
      body = String(data.data)
    }
    if (body.length > MAX_JSON_CHARS) {
      body = `${body.slice(0, MAX_JSON_CHARS)}\n${t('json.truncated', { total: body.length })}`
    }
    const open = model.open === true
    return h.div.class(css.contextRow).children(
      h.div.class(cssJson.root).children(
        h.button
          .class(cssJson.toggle)
          .attr('type', 'button')
          .attr('data-json-block-toggle', '')
          .on('click', () => ({ _tag: 'Toggle' }))
          .children(`${open ? '▾' : '▸'} ${t('message.unknownSurface', { type: data.type })}`),
        open ? h.pre.class(cssJson.body).attr('data-json-block-open', '').children(body) : undefined,
      ),
    )
  },
})
