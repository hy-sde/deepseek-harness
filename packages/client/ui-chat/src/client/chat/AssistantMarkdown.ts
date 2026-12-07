/** Assistant markdown body: text, reasoning disclosures, image galleries, unknown blocks, and the stopped marker. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { Atom } from 'effect/reactivity'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import { JsonBlock, MarkdownText, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { MarkdownDelegate, MarkdownFileMentions, MarkdownLabels } from '@deepseek-ai/dsh-client-ui-primitives'
import { fileMediaUrl } from '@deepseek-ai/dsh-util-workspace-path'
import type { ChatNodeOwnerProps, ChatViewSlotProps } from '../contract/slots.ts'
import type { AssistantBlock } from '../contract/snapshot.ts'
import { HiddenBox } from './hidden-box.ts'
import { ReasoningRow } from './ReasoningRow.ts'
import css from './AssistantMarkdown.module.css'

/**
 * Standalone fallback for image destinations (query/fragment suffixes are
 * ignored). Chat fileImages resolves decoded file references against cwd.
 */
function localPathMediaUrl(base: string, value: string): string | undefined {
  let path: string
  try { path = decodeURIComponent(value.split(/[?#]/u)[0] ?? '') }
  catch { return undefined } // Malformed URL escapes cannot identify a file.
  return fileMediaUrl(base, path)
}

/** Props of the assistant markdown body. */
export interface AssistantMarkdownProps {
  /** Rendered blocks of one Assistant message. */
  readonly blocks: readonly AssistantBlock[]
  /** Whether the producing Assistant run is still streaming. */
  readonly streaming: boolean
  /** Only finalized durable Assistant messages supply selection sources. */
  readonly textInteractionSource?: boolean | undefined
  /** Frozen partial of an aborted turn: rendered with a stopped marker. */
  readonly interrupted?: boolean | undefined
  /** Render only the requested business portion, preserving original block indexes. */
  readonly groupPart?: string | undefined
  /** Hide reasoning that belongs to the Turn-level process disclosure. */
  readonly reasoningHidden?: boolean | undefined
  /** Session-authorized image loader. */
  readonly loadImage: ChatNodeOwnerProps['loadImage']
  /** Enclosing-Turn disclosure reset generation. */
  readonly reset: Atom.Atom<number>
  /** Owner-resolved reasoning preview policy. */
  readonly preview: boolean
  /** Reveal the disclosure that hides this reasoning. */
  readonly revealProcess?: (() => void) | undefined
  /** Explicit native Markdown navigation and composition. */
  readonly delegate: MarkdownDelegate
  /** Resolved prose file mentions for this Assistant's closing turn. */
  readonly fileMentions?: MarkdownFileMentions | undefined
  /** Localized Markdown labels for this locale revision. */
  readonly labels: MarkdownLabels
  /** Declared child-slot renderer. */
  readonly renderSlot: PropsRenderSlots<'conversation.chat.reasoning.body' | 'conversation.chat.message.images'>['renderSlot']
  /** The owning view's locale seat. */
  readonly t: ChatViewSlotProps['t']
}



/**
 * Render one Assistant message body. A node that is only tool-call heads (or
 * empty) paints nothing; reasoning blocks mount independent disclosures.
 */
export const AssistantMarkdown = Html.component({
  name: 'AssistantMarkdown',
  props: componentProps<AssistantMarkdownProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const { blocks, streaming, groupPart, t } = props
    const last = blocks.length - 1
    const hasVisible = streaming
      || props.interrupted === true
      || blocks.some(block => block.kind !== 'tool-call')
    if (!hasVisible) return h.span.attr('hidden', '')
    const rendered = []
    for (let index = 0; index < blocks.length; index++) {
      const block = blocks.at(index)
      if (block === undefined) continue
      if (groupPart === 'reasoning' && block.kind !== 'reasoning') continue
      if (groupPart === 'response' && block.kind === 'reasoning') continue
      switch (block.kind) {
        case 'text':
          rendered.push(MarkdownText(h, {
            key: String(index),
            props: {
              text: block.text,
              streaming,
              labels: props.labels,
              fileMentions: props.fileMentions,
              pathImages: { resolve: value => localPathMediaUrl(document.baseURI, value) },
              textInteractionSource: props.textInteractionSource === true,
              delegate: props.delegate,
            },
          }))
          break
        case 'reasoning': {
          if (block.text.trim() === '') break
          const row = ReasoningRow(h, {
            key: String(index),
            props: {
              text: block.text,
              running: streaming && index === last,
              textInteractionSource: props.textInteractionSource === true,
              reset: props.reset,
              preview: props.preview,
              body: () => props.renderSlot(h, 'conversation.chat.reasoning.body', {
                rawText: block.text,
                text: block.text,
                running: streaming && index === last,
              }),
              t,
            },
          })
          rendered.push(h.div
            .key(`reasoning-${String(index)}`)
            .class(css.reasoning)
            .attr('data-turn-process-inline', props.reasoningHidden === true ? '' : undefined)
            .onMount(HiddenBox({ value: {
              motion: undefined, hidden: props.reasoningHidden === true, grow: true, member: false,
              onReveal: () => { props.revealProcess?.() },
            } }))
            .children(row))
          break
        }
        case 'image': {
          const start = index
          const group = [block]
          while (index + 1 < blocks.length) {
            const next = blocks.at(index + 1)
            if (next === undefined || next.kind !== 'image') break
            group.push(next)
            index += 1
          }
          rendered.push(h.span
            .key(`images-${String(start)}`)
            .style({ display: 'contents' })
            .children(props.renderSlot(h, 'conversation.chat.message.images', {
              images: group.map(({ attachment }) => ({ attachment })),
              loadImage: props.loadImage,
              align: 'start',
            })))
          break
        }
        case 'tool-call':
          break
        default:
          rendered.push(JsonBlock(h, {
            key: String(index),
            props: {
              label: t('message.unknownBlock'),
              payload: block.block,
              truncatedLabel: total => t('json.truncated', { total }),
            },
          }))
      }
    }
    return h.div.class(css.root).attr('data-streaming', streaming ? 'true' : undefined).children(
      h.div.class(css.body).children(
        rendered,
        props.interrupted === true
          && (groupPart === undefined || groupPart === 'response'
            || !blocks.some(block => block.kind !== 'reasoning' && block.kind !== 'tool-call'))
          ? h.span.class(css.stopped).children(t('message.stopped'))
          : undefined,
      ),
    )
  },
})
