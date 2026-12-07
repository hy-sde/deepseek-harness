/** read_image toolview registrant. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { Context } from '@deepseek-ai/cordis'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import { toolFileInject } from '../file-menu.ts'
import { imageCardModel } from '../models/image-card-model.ts'
import { readFamilyRow, type ReadImageRowProps } from './read-family-row.ts'
import { CONVERSATION_NS as NS } from '../../locale.ts'

/**
 * read_image row: the read-family chrome with the durably committed image as
 * the row's collapsed-by-default card body.
 */
export const ReadImageRow = Html.component({
  name: 'ReadImageRow',
  props: componentProps<ReadImageRowProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => readFamilyRow(h, h.props, {
    image: imageCardModel(h.props.block),
    renderSlot: h.props.renderSlot,
    loadImage: h.props.loadImage,
  }),
})

/** Registers the read_image conversation row. */
export const readImageToolview = {
  name: 'read-image-toolview',
  inject: ['slots', 'sessions'],
  apply(ctx: Context): void {
    ctx.slots.inject('tool.call.toolview', () =>
      ctx.slots.register({
        name: 'tool.call.toolview',
        key: 'read_image',
        locale: NS,
        inject: toolFileInject(ctx),
        children: { 'tool.call.images': { kind: 'single', scope: 'session' } },
      }, ReadImageRow))
  },
}
