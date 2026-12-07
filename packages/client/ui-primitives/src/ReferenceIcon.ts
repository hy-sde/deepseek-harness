import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { IconPropsSchema } from './icons/props.ts'

import { ICON_MEDIUM_STROKE, ICON_REGULAR_STROKE } from './icons/index.ts'
import type { IconProps } from './icons/props.ts'
import {
  BrowseOutlineArtwork, ChatLinesOutlineArtwork, FolderCloseArtwork,
} from './icons/shared-artwork.ts'

/** Reference domains with distinct composer and transcript glyphs. */
export type ReferenceIconKind = 'session' | 'file' | 'folder'

/** Props shared by inline reference glyphs. */
export interface ReferenceIconProps extends IconProps {
  kind: ReferenceIconKind
}

const ReferenceIconPropsSchema = Schema.Struct({ ...IconPropsSchema.fields, kind: Schema.Literals(['session', 'file', 'folder']) })

interface WeightedReferenceIconProps extends ReferenceIconProps {
  strokeWidth: number
}

/**
 * Render the icon that identifies one inline reference domain.
 */
function ReferenceIconArtwork<Msg>(
  h: Html.H<Msg>, { kind, size = 16, className, strokeWidth }: WeightedReferenceIconProps,
): View.Content<Msg> {
  switch (kind) {
    case 'session': return ChatLinesOutlineArtwork(h, { size: size, className: className, strokeWidth: strokeWidth })
    case 'file': return BrowseOutlineArtwork(h, { size: size, className: className, strokeWidth: strokeWidth })
    case 'folder': return FolderCloseArtwork(h, { size: size, className: className, strokeWidth: strokeWidth })
  }
}

/**
 * Render a regular one-pixel reference icon.
 */
export const ReferenceIconRegular = Html.component({
  name: 'ReferenceIconRegular',
  props: ReferenceIconPropsSchema,
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    return ReferenceIconArtwork(h, { ...props, strokeWidth: ICON_REGULAR_STROKE })
  },
})

/**
 * Render a medium 1.3px reference icon.
 */
export const ReferenceIconMedium = Html.component({
  name: 'ReferenceIconMedium',
  props: ReferenceIconPropsSchema,
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    return ReferenceIconArtwork(h, { ...props, strokeWidth: ICON_MEDIUM_STROKE })
  },
})
