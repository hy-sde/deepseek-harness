import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps, FishLogo } from '@deepseek-ai/dsh-client-ui-primitives'
// The wordmark value is being retitled by the primitives owner; its module is the stable implementation path.
import { BrandWordmark } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'

/**
 * Render the official mark with the presentation requested by its host surface.
 */
export const OfficialBrandMark = Html.component({
  name: 'OfficialBrandMark',
  props: componentProps<ComposedProps<'sidebar.brand.mark', string, never, undefined, object>>(),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => FishLogo(h, { props: { size: h.props.size } }),
})

/**
 * Render the official name artwork without its independently slotted mark.
 */
export const OfficialBrandName = Html.component({
  name: 'OfficialBrandName',
  props: componentProps<ComposedProps<'sidebar.brand.name', string, never, undefined, object>>(),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => BrandWordmark(h, { props: { includeMark: false } }),
})
