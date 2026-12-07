/** Official image gallery Factory and default image Slot adapter. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { FactoryComponentPropsOf, PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { ImageGallery } from '../MessageImage.ts'
import { messageImageLabels } from './labels.ts'

/**
 * Every domain position that shares this gallery. The intersection is
 * assignable to each slot's composed props, so one definition fills them all.
 */
type MessageImagesProps =
  & PropsRuntime<'conversation.chat.user.images'>
  & PropsRuntime<'conversation.chat.message.images'>
  & PropsRuntime<'conversation.trajectory.images'>
  & PropsRuntime<'tool.call.images'>
  & PropsRenderSlots<never>
  & PropsRenderFactories

/**
 * Render a gallery with an authorized loader and caller-owned or default labels.
 * The Factory owns presentation only; each domain keeps its own slot
 * declaration, and the shared root-scoped Factory binds the file-drag face.
 */
export const MessageImagesContent = Html.component({
  name: 'MessageImagesContent',
  props: componentProps<FactoryComponentPropsOf<'conversation.images.content'> & PropsRenderSlots<never>>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    return ImageGallery(h, {
      images: props.images,
      load: props.loadImage,
      align: props.align,
      compact: props.compact === true,
      thumbnail: props.thumbnail === true,
      labels: props.labels ?? messageImageLabels(props.t),
      fileDrag: props.fileDrag,
      contextMenuPart: props.contextMenuPart,
    })
  },
})

/**
 * Fill a message, trajectory, or tool image position through the shared
 * Content Factory. A lower-priority entry replaces only its own position.
 */
export const MessageImages = Html.component({
  name: 'MessageImages',
  props: componentProps<MessageImagesProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    return props.renderFactorySlot(h, 'conversation.images.content', {
      images: props.images,
      loadImage: props.loadImage,
      align: props.align,
      ...props.compact === undefined ? {} : { compact: props.compact },
      ...props.thumbnail === undefined ? {} : { thumbnail: props.thumbnail },
    })
  },
})
