/** Passive, contained image preview for Markdown image links. */
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { IconLoadingOutlineRegular } from './icons/index.ts'
import { componentProps } from './props.ts'
import css from './ImagePreview.module.css'

const ImagePreviewMessage = UiSchema.TaggedEnum({ Load: {}, Fail: {} })
type ImagePreviewMessage = typeof ImagePreviewMessage.Type

/**
 * Render an image without introducing a second activation target.
 * @param props - Source, accessible description, localized status.
 * @returns A contained preview with loading or failure status.
 */
export const ImagePreview = Html.component({
  name: 'ImagePreview',
  props: componentProps<{
    src: string
    alt: string
    loadingLabel: string
    failedLabel: string
  }>(),
  model: Schema.Literals(['loading', 'ready', 'failed']),
  message: ImagePreviewMessage,
}).make({
  init: () => 'loading' as const,
  update: {
    Load: () => 'ready' as const,
    Fail: () => 'failed' as const,
  },
  view: (h, state) => {
    const loading = state === 'loading'
    const image = h.img.attr('src', h.props.src).attr('alt', h.props.alt)
      .attr('loading', 'lazy').attr('decoding', 'async')
      .attr('referrerpolicy', 'no-referrer').class(css.image)
      .attr('data-ready', loading ? undefined : '')
      .on('load', () => ImagePreviewMessage.Load())
      .on('error', () => ImagePreviewMessage.Fail())
    const progress = h.span.class(css.status).attr('role', 'status').children(
      loading ? IconLoadingOutlineRegular(h, { props: { size: 16 } }) : undefined,
      h.span.children(loading ? h.props.loadingLabel : h.props.failedLabel),
    )
    return h.span.class(css.frame).children(state === 'failed' ? undefined : image, state === 'ready' ? undefined : progress)
  },
})
