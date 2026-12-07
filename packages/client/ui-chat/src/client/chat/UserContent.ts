/** Reusable user contents inside a caller-owned message row. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { FactoryComponentPropsOf } from '@deepseek-ai/dsh-client-ui-slots'
import {
  FileTypeIcon, JsonBlock, UserMessageBubble, componentProps, fileExtension, fileSizeText,
} from '@deepseek-ai/dsh-client-ui-primitives'
import css from './MessageItem.module.css'

const EMPTY_LABELS: readonly string[] = []

/**
 * Render prepared text, ordered attachments, and references without message
 * chrome. The caller owns row identity, pending/echo state, time, and actions.
 */
export const UserContent = Html.component({
  name: 'UserContent',
  props: componentProps<FactoryComponentPropsOf<'conversation.chat.user.content'>>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const { text, attachments, extraBlocks, referenceLabels = EMPTY_LABELS } = props.content
    const compactImages = attachments.length > 1
    const truncated = (total: number): string => props.t('json.truncated', { total })
    const showBubble = text !== '' || extraBlocks.length > 0
    return h.div.class(css.userStack).children(
      attachments.length > 0
        ? h.div.class(css.attachmentRow).attr('data-message-attachments', '').children(
          attachments.map((attachment, index) => attachment.type === 'image'
            ? h.span.key(`image:${String(index)}`).style({ display: 'contents' }).children(
              props.renderSlot(h, 'conversation.chat.user.images', {
                images: [attachment.image], loadImage: props.loadImage, align: 'end', compact: compactImages,
              }),
            )
            : h.span.key(`file:${String(index)}`).class(css.fileCard).attr('title', attachment.file.name).children(
              FileTypeIcon(h, { props: { path: attachment.file.name, className: css.fileIcon } }),
              h.span.class(css.fileContent).children(
                h.span.class(css.fileName).children(attachment.file.name),
                h.span.class(css.fileMeta).children(
                  [fileExtension(attachment.file.name).toUpperCase().slice(0, 8), fileSizeText(attachment.file.bytes)]
                    .filter(Boolean).join(' '),
                ),
              ),
            )),
        )
        : undefined,
      showBubble
        ? UserMessageBubble(h, {}).attr('data-message-bubble', '').attr('data-text-interaction-source', '').children(
          props.renderFactorySlot(h, 'conversation.user.text', {
            text, facts: props.facts, interactive: props.interactive === true, ellipsis: props.ellipsis === true,
          }),
          extraBlocks.map((block, index) => JsonBlock(h, {
            key: String(index),
            props: { label: props.t('message.extraBlock'), payload: block, truncatedLabel: truncated },
          })),
        )
        : undefined,
      referenceLabels.length > 0
        ? h.div.class(css.referenceSummary).children(
          props.t('message.referenceSummary', { labels: referenceLabels.join(props.t('message.referenceSeparator')) }),
        )
        : undefined,
    )
  },
})
