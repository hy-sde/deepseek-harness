import { Schema } from 'effect'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { IconPropsSchema } from './icons/props.ts'
import { CODE_FILE_TYPES } from './code-file-types.ts'
import {
  CODE_FILE_ARTWORK, CODE_FILE_ICON_ID_TOKEN, type CodeFileArtworkElement,
} from './code-file-icon-artwork.ts'

function artworkElement<Msg>(
  h: Html.H<Msg>, node: CodeFileArtworkElement | string, instanceId: string,
): View.Content<Msg> {
  if (typeof node === 'string') return h.text(node)
  let element = h.el(node.tag).attrs(node.attrs)
  for (const name in node.attrs) {
    const value = node.attrs[name]!
    if (value.includes(CODE_FILE_ICON_ID_TOKEN)) {
      element = element.attr(name, value.replaceAll(CODE_FILE_ICON_ID_TOKEN, instanceId))
    }
  }
  return element.children(node.children.map(child => artworkElement(h, child, instanceId)))
}

/** Native full-color code-file glyph with instance-local gradient and clip references. */
export const CodeFileIcon = Html.component({
  name: 'CodeFileIcon',
  props: Schema.Struct({ ...IconPropsSchema.fields, type: Schema.Literals(CODE_FILE_TYPES) }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => {
    const { type, size = 20, className } = h.props
    const instanceId = h.id('dsh-code-icon')
    return h.svg.attrs({
      width: String(size),
      height: String(size),
      class: className,
      viewBox: '0 0 20 20',
      xmlns: 'http://www.w3.org/2000/svg',
      'aria-hidden': 'true',
    }).children(CODE_FILE_ARTWORK[type].map(node => artworkElement(h, node, instanceId)))
  },
})
