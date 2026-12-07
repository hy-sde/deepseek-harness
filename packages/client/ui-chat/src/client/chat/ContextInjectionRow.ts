/** Logged non-user context with the Tool-call disclosure chrome. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import {
  DisclosureRow, IconBrowseOutlineRegular, IconContextInjectionOutlineRegular, ReferenceIconRegular,
  componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatViewSlotProps } from '../contract/slots.ts'
import type { ContextMessageNode } from '../contract/snapshot.ts'
import { ContextBody, contextBody } from './ContextBody.ts'
import css from './ContextInjectionRow.module.css'

/** Props for the logged non-user message presentation. */
export interface ContextInjectionRowProps {
  /** Durable content blocks as the model received them. */
  readonly content: ContextMessageNode['content']
  /** Durable source record backing the form. */
  readonly source: ContextMessageNode['source']
  /** Role and producer name projected from the durable source. */
  readonly producer: ContextMessageNode['producer']
  /** Producer-declared information form; null renders the opaque body. */
  readonly form: ContextMessageNode['form']
  /** The owning view's locale seat. */
  readonly t: ChatViewSlotProps['t']
}

/**
 * Render logged context. The header names the role and, beside it, the
 * producer the durable source identifies; the expanded body follows the
 * producer-declared form with the opaque fallback.
 */
export const ContextInjectionRow = Html.component({
  name: 'ContextInjectionRow',
  props: componentProps<ContextInjectionRowProps>(),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
}).make({
  init: () => ({ open: false }),
  update: ($, message) => message._tag === 'Toggle' ? $.set({ open: !$.model.open }) : $.model,
  view: (h, model) => {
    const props = h.props
    const { content, source, producer, form, t } = props
    // Resolved rather than declared: a form whose fields are unreadable renders
    // the opaque body, and the marker must say what the row actually shows.
    const resolved = contextBody(form, { content, source, t })
    const toolBlocks = content.length > 0
      && content.every(block => block.type === 'tool-addition' || block.type === 'tool-removal')
      ? content
      : undefined
    const added = toolBlocks?.flatMap(block => (block.type === 'tool-addition' ? [block.toolName] : [])) ?? []
    const removed = toolBlocks?.flatMap(block => (block.type === 'tool-removal' ? [block.toolName] : [])) ?? []
    const single = toolBlocks?.length === 1 ? toolBlocks[0] : undefined
    const toolSummary = toolBlocks === undefined || single !== undefined ? null
      : added.length > 0 && removed.length > 0
        ? t('message.toolsChanged', { added: added.length, removed: removed.length })
        : added.length > 0
          ? t('message.toolsAddedCount', { count: added.length })
          : t('message.toolsRemovedCount', { count: removed.length })
    const open = model.open && single === undefined
    const icon = toolBlocks !== undefined
      ? IconBrowseOutlineRegular(h, { props: { size: 14 } })
      : producer.role === 'recall'
        ? h.span.attr('data-context-recall-icon', '').children(ReferenceIconRegular(h, { props: { kind: 'session' } }))
        : IconContextInjectionOutlineRegular(h, { props: { size: 14 } })
    const sep = h.span.class(css.sep).attr('aria-hidden', 'true')
    const collapsedContent = toolSummary !== null
      ? [sep, h.span.class(css.summary).children(toolSummary)]
      : toolBlocks !== undefined || producer.label === null
        ? undefined
        : [
          sep,
          h.span.class(css.source).attr('data-context-source', '').children(producer.label),
          ...(resolved.summary !== null
            ? [sep, h.span.class(css.summary).attr('data-context-summary', '').children(resolved.summary)]
            : []),
        ]
    return DisclosureRow(h, {
      className: css.root,
      icon,
      chevronClassName: css.chevron,
      title: single !== undefined
        ? t(single.type === 'tool-addition' ? 'message.toolAdded' : 'message.toolRemoved', { name: single.toolName })
        : t(toolBlocks !== undefined
          ? 'message.toolsUpdated'
          : producer.role === 'recall' ? 'message.contextRecall' : 'message.contextInjection'),
      collapsedContent,
      keepContentWhenOpen: true,
      open,
      expandable: single === undefined,
      expandOnRowClick: true,
      onToggle: () => ({ _tag: 'Toggle' }),
    }, h.div
      .class(css.body)
      .attr('data-context-injection-body', '')
      .attr('data-context-form', resolved.rendered ?? undefined)
      .children(
        toolBlocks === undefined
          ? ContextBody(h, { key: 'context-body', props: { ...resolved.body.props, kind: resolved.body.kind } })
          : h.div.class(css.toolChanges).children(
            added.length > 0 ? h.div.children(t('message.toolsAdded', { names: added.join(', ') })) : undefined,
            removed.length > 0 ? h.div.children(t('message.toolsRemoved', { names: removed.join(', ') })) : undefined,
          ),
      ))
  },
})
