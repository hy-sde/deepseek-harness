/**
 * Effect UI port of the assistant markdown body, mirroring the React
 * {@link ./AssistantMarkdown.tsx | AssistantMarkdown}: the rendered block list
 * for one Assistant message with text, reasoning disclosures, image galleries,
 * unknown-block fallbacks, and the interrupted-turn marker.
 *
 * Differences from React (documented for M6): the React body composes the
 * MarkdownText and JsonBlock primitives through renderSlot seats; this twin
 * receives the same content through owner-supplied render callbacks
 * (`renderText` seats the MarkdownText element, `renderImages` seats the
 * message-images slot, `renderBody` seats the reasoning body slot with the
 * per-row payload React passes the slot) because an Effect view cannot host
 * React children. Reasoning blocks mount the
 * {@link ./ReasoningRow.component.ts | ReasoningRowEffect} child directly and
 * restate the process wrapper inline; unknown blocks restate the shared
 * JsonBlock DOM (same classes, toggle + truncation) as
 * {@link ./ContextBody.component.ts | ContextBodyEffect} does. The React
 * `useDisclosure` / `usePresentation` / `useGroupAction` seats arrive as
 * plain owner-resolved props. The process-hidden wrapper renders
 * `hidden="until-found"` (React parity at AssistantMarkdown.tsx:152); the
 * `beforematch` reveal listener that React wires through useSearchableHidden
 * stays owner-side: the current Html event vocabulary has no `beforematch`,
 * so the twin renders the attribute only and the owner flips
 * `reasoningHidden` when the browser finds the block.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { ReasoningRowEffect } from './ReasoningRow.component.ts'
import css from './AssistantMarkdown.module.css'

/** Locale reader face passed down from the mount-path props. */
type Translate = (key: string, values?: Record<string, unknown>) => string
import cssJson from '@deepseek-ai/dsh-client-ui-primitives/src/markdown/JsonBlock.module.css'
import { reasoningText } from '../reasoning-text.ts'

/** Per-row payload the reasoning body slot receives (React parity at ReasoningRow.tsx:80). */
export interface ReasoningBodyRow {
  readonly rawText: string
  readonly text?: string | undefined
  readonly running: boolean
}

/** Render the reasoning body slot children for one expanded row (owner composes the slot). */
export type AssistantMarkdownRenderBody = (
  row: ReasoningBodyRow,
) => View.Input<AssistantMarkdownEffectMessage, never> | undefined

/** Render one text block (owner seats the MarkdownText primitive). */
export type AssistantMarkdownRenderText = (
  text: string,
  index: number,
) => View.Input<AssistantMarkdownEffectMessage, never> | undefined

/** Render one consecutive image group (owner seats the message-images slot). */
export type AssistantMarkdownRenderImages = (
  attachments: readonly unknown[],
  firstIndex: number,
) => View.Input<AssistantMarkdownEffectMessage, never> | undefined

/** Props the Effect mount binds for the assistant markdown body. */
export interface AssistantMarkdownEffectProps {
  /** Whether the owner resolved this message as a select-to-ask target (React default false). */
  readonly textInteractionSource: boolean
  /** Rendered blocks of one Assistant message. */
  readonly blocks: readonly unknown[]
  /** Whether the producing Assistant run is still streaming. */
  readonly streaming: boolean
  /** Frozen partial of an aborted turn: rendered with a stopped marker. */
  readonly interrupted: boolean
  /** Render only the requested business portion, preserving original block indexes. */
  readonly groupPart: string | undefined
  /** Hide reasoning that belongs to the Turn-level process disclosure. */
  readonly reasoningHidden: boolean
  /** Owner-resolved disclosure state per reasoning block index (React reads the useDisclosure seat). */
  readonly expandedByIndex: Readonly<Record<number, boolean>>
  /** Owner-resolved preview policy (React reads the usePresentation seat). */
  readonly preview: boolean
  /** Reveal the disclosure that hides this reasoning (undefined keeps a no-op). */
  readonly revealProcess: (() => void) | undefined
  /** Seat the MarkdownText primitive for one text block. */
  readonly renderText: AssistantMarkdownRenderText
  /** Seat the reasoning body slot children for one expanded row. */
  readonly renderBody: AssistantMarkdownRenderBody
  /** Seat the message-images slot for one consecutive group. */
  readonly renderImages: AssistantMarkdownRenderImages
  /** Locale reader. */
  readonly t: Translate
}

/** Messages the body's controls report. */
export type AssistantMarkdownEffectMessage = { readonly _tag: 'ToggleReasoning'; readonly index: number }

/** Raw blocks arrive as wire data; narrowed against the AssistantBlock union. */
interface AssistantBlockLike {
  readonly kind: string
  readonly text?: unknown
  readonly attachment?: unknown
  readonly block?: unknown
}

const asBlocks = (raw: readonly unknown[]): readonly AssistantBlockLike[] =>
  raw.filter((entry): entry is AssistantBlockLike =>
    typeof entry === 'object' && entry !== null && typeof (entry as AssistantBlockLike).kind === 'string')

/** The view helper type this component's body renders with; the vocabulary is component-internal. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AssistantMarkdownViewHelper = any

/** Char cap before the JSON body truncates (shared with JsonBlock). */
const MAX_JSON_CHARS = 20_000

/** Build the unknown-block restatement (same classes and toggle behavior as the shared JsonBlock primitive). */
function unknownJsonBlock(
  h: AssistantMarkdownViewHelper,
  key: string,
  block: unknown,
  open: boolean,
  t: (key: string, values?: Record<string, unknown>) => string,
): View.Input<AssistantMarkdownEffectMessage> {
  let body: string
  try {
    body = JSON.stringify(block, null, 2) ?? String(block)
  } catch {
    body = String(block)
  }
  if (body.length > MAX_JSON_CHARS) {
    body = `${body.slice(0, MAX_JSON_CHARS)}
${t('json.truncated', { total: body.length })}`
  }
  return h.div.key(key).class(cssJson.root).children(
    h.button
      .class(cssJson.toggle)
      .attr('type', 'button')
      .attr('data-json-block-toggle', key)
      .on('click', () => ({ _tag: 'ToggleUnknownBlock', key }))
      .children(`${open ? '▾' : '▸'} ${t('message.unknownBlock')}`),
    open ? h.pre.class(cssJson.body).attr('data-json-block-open', key).children(body) : undefined,
  )
}

export const AssistantMarkdownEffect = Html.component({
  name: 'AssistantMarkdown',
  model: Schema.Struct({
    unknownOpen: Schema.optional(Schema.Unknown),
  }),
  message: Schema.Struct({
    _tag: Schema.Literals(['ToggleReasoning', 'ToggleUnknownBlock']),
    index: Schema.optional(Schema.Number),
    key: Schema.optional(Schema.String),
  }),
  events: Schema.Struct({
    _tag: Schema.Literal('ReasoningToggled'),
    index: Schema.Number,
  }),
  props: Schema.Struct({
    textInteractionSource: Schema.Boolean,
    blocks: Schema.Array(Schema.Unknown),
    interrupted: Schema.Boolean,
    groupPart: Schema.Unknown,
    reasoningHidden: Schema.Boolean,
    expandedByIndex: Schema.Unknown,
    preview: Schema.Boolean,
    revealProcess: Schema.Unknown,
    renderText: Schema.Unknown,
    renderBody: Schema.Unknown,
    renderImages: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'ToggleReasoning') {
      return message.index === undefined ? $.model : $.emit({ _tag: 'ReasoningToggled', index: message.index })
    }
    if (message._tag === 'ToggleUnknownBlock') {
      const key = message.key ?? ''
      const open = ($.model.unknownOpen as Record<string, boolean> | undefined)?.[key] === true
      return $.evolve({
        unknownOpen: { ...(($.model.unknownOpen ?? {}) as Record<string, boolean>), [key]: !open },
      })
    }
    return $.model
  },
  view: (h, model) => {
    const props = h.props as AssistantMarkdownEffectProps
    const { streaming, interrupted, groupPart, reasoningHidden, preview, t } = props
    const renderText = props.renderText as AssistantMarkdownRenderText
    const renderBody = props.renderBody as AssistantMarkdownRenderBody
    const renderImages = props.renderImages as AssistantMarkdownRenderImages
    const expandedByIndex = (props.expandedByIndex ?? {}) as Readonly<Record<number, boolean>>
    const blocks = asBlocks(props.blocks)
    const last = blocks.length - 1
    // Tool-call heads render as tool rows in the chat view's grouping pass, so
    // a node that is only those heads (or empty) would paint an empty root
    // between tool groups — skip the shell unless something visible remains.
    const hasVisible = streaming || interrupted || blocks.some(block => block.kind !== 'tool-call')
    if (!hasVisible) return h.span.attr('class', '')
    const rendered: View.Input<AssistantMarkdownEffectMessage>[] = []
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i]
      if (block === undefined) continue
      if (groupPart === 'reasoning' && block.kind !== 'reasoning') continue
      if (groupPart === 'response' && block.kind === 'reasoning') continue
      switch (block.kind) {
        case 'text': {
          const text = block.text
          if (typeof text !== 'string') break
          rendered.push(
            (h.div.key(`text-${i}`).children(renderText(text, i))) as View.Input<AssistantMarkdownEffectMessage>,
          )
          break
        }
        case 'reasoning': {
          const rawText = block.text
          if (typeof rawText !== 'string' || rawText.trim() === '') break
          rendered.push(
            h.div
              .key(`reasoning-${i}`)
              .class(css.reasoning)
              .attr('data-turn-process-inline', 'true')
              .attr('hidden', reasoningHidden ? 'until-found' : undefined)
              .children(
                ReasoningRowEffect(h, {
                  key: `reasoning-row-${i}`,
                  props: {
                    text: rawText,
                    running: streaming && i === last,
                    textInteractionSource: props.textInteractionSource,
                    expanded: expandedByIndex[i] === true,
                    preview,
                    renderBody: () =>
                      renderBody({ rawText, text: reasoningText(rawText), running: streaming && i === last }),
                    t,
                  },
                  onEmit: () => ({ _tag: 'ToggleReasoning', index: i }),
                }),
              ) as View.Input<AssistantMarkdownEffectMessage>,
          )
          break
        }
        case 'image': {
          // Consecutive image blocks share one gallery so several images tile
          // into rows instead of each opening a one-image group of its own.
          // Keyed by the group's FIRST block index: a streaming append that
          // extends the group then only grows `images` instead of remounting
          // the gallery under a shifted key.
          const start = i
          const group: unknown[] = []
          let next = block.attachment
          while (true) {
            group.push(next)
            const following = blocks[i + 1]
            if (following === undefined || following.kind !== 'image') break
            next = following.attachment
            i += 1
          }
          rendered.push(
            (h.div.key(`images-${start}`).children(renderImages(group, start))) as View.Input<AssistantMarkdownEffectMessage>,
          )
          break
        }
        // Grouped into tool rows by ChatView; hasVisible above skips an empty shell.
        case 'tool-call':
          break
        default: {
          const unknownKey = `unknown-${i}`
          const unknownOpen = (model.unknownOpen ?? {}) as Record<string, boolean>
          rendered.push(unknownJsonBlock(h, unknownKey, block.block, unknownOpen[unknownKey] === true, t))
        }
      }
    }
    const stopped = interrupted
      && (groupPart === undefined || groupPart === 'response'
        || !blocks.some(block => block.kind !== 'reasoning' && block.kind !== 'tool-call'))
    return h.div.class(css.root).attr('data-streaming', streaming ? 'true' : undefined).children(
      h.div.class(css.body).children(
        ...rendered,
        stopped ? h.span.class(css.stopped).children(t('message.stopped')) : undefined,
      ),
    )
  },
})
