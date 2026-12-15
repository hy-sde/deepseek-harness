/**
 * Font-size preference row: title + role description + stepper pill (centered value; hover
 * reveals the up/down arrow column anchored to the pill's right edge) + a px
 * unit label after the pill. The text row is registered into the General
 * section item slot; the code and terminal rows render inside the font
 * settings group. The displayed value follows the persisted setting, never the
 * click echo.
 */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { UiSchema } from '@effect/ui'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, IconChevronDownOutlineRegular, IconChevronUpOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import { FONT_SIZE_SPECS, type FontRole } from '../theme-settings.ts'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { FontRowState, FontRowStore } from './settings-store.ts'
import css from './FontSizeRow.module.css'

/** Injected business face: the row's font role and its write (t rides the standard locale seat). */
export interface FontSizeRowInjected {
  /** Font role this row edits. */
  role: FontRole
  /** Change this role's font size (integer px within its FONT_SIZE_SPECS range). */
  setFontSize: (px: number) => void
}

/** Full component props: runtime share + store share + locale seat + injected face. */
export type FontSizeRowComponentProps = ComposedProps<
  'settings.general.item', string, never, FontRowStore, FontSizeRowInjected, never, 'settings.theme'
> & {
  /** Disclosure button after the unit label; the font settings group passes it for the text row. */
  expander?: FontSizeRowExpander | undefined
}

/** Controlled disclosure state for the button that expands more font settings. */
export interface FontSizeRowExpander {
  /** Whether the controlled region is shown. */
  open: boolean
  /** Id of the controlled region. */
  controls: string
}

/** The expander press, reported to the owning group. */
export const FontSizeRowEvents = UiSchema.TaggedEnum({ ToggleExpand: {} })

const SizesRead = atomRead('FontSizeRow.sizes', (state: FontRowState) => state.fontSizes)

const Message = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Increase') }),
  Schema.Struct({ _tag: Schema.Literal('Decrease') }),
  Schema.Struct({ _tag: Schema.Literal('ToggleExpand') }),
])

/**
 * Render the font-size row.
 */
export const FontSizeRow = Html.component({
  name: 'FontSizeRow',
  props: componentProps<FontSizeRowComponentProps>(),
  model: Schema.Null,
  message: Message,
  events: FontSizeRowEvents,
  reads: { sizes: { owner: SizesRead, select: (_model, props) => props.store } },
}).make({
  init: () => null,
  update: ($, message) => {
    if (message._tag === 'ToggleExpand') return $.emit(FontSizeRowEvents.ToggleExpand())
    const { role, setFontSize } = $.props
    const { min, max } = FONT_SIZE_SPECS[role]
    const size = $.reads.sizes[role]
    if (message._tag === 'Increase' && size < max) setFontSize(size + 1)
    if (message._tag === 'Decrease' && size > min) setFontSize(size - 1)
    return $.model
  },
  view: (h) => {
    const { t, role, expander } = h.props
    const expanderExpanded = expander?.open === true ? 'true' : 'false'
    const fontSize = h.reads.sizes[role]
    const { min, max } = FONT_SIZE_SPECS[role]
    return h.div.class(css.row).children(
      h.div.class(css.rowText).children(
        h.div.class(css.title).children(t(`fontSize.${role}.title`)),
        h.div.class(css.desc).children(t(`fontSize.${role}.description`)),
      ),
      h.div.class(css.control).children(
        h.div.class(css.stepper).children(
          h.span.class(css.value).children(String(fontSize)),
          h.span.class(css.arrows).children(
            h.button.attr('type', 'button').class(css.arrow)
              .attr('aria-label', t(`fontSize.${role}.increase`))
              .prop('disabled', fontSize >= max)
              .on('click', { _tag: 'Increase' })
              .children(IconChevronUpOutlineRegular(h, { key: 'increase', props: { size: 9 } })),
            h.button.attr('type', 'button').class(css.arrow)
              .attr('aria-label', t(`fontSize.${role}.decrease`))
              .prop('disabled', fontSize <= min)
              .on('click', { _tag: 'Decrease' })
              .children(IconChevronDownOutlineRegular(h, { key: 'decrease', props: { size: 9 } })),
          ),
        ),
        h.span.class(css.unit).children(t('fontSize.unit')),
        expander !== undefined
          ? h.button.attr('type', 'button').class(css.expander)
            .attr('aria-label', t('fontSize.more')).attr('title', t('fontSize.more'))
            .attr('aria-expanded', expanderExpanded)
            .attr('aria-controls', expander.controls)
            .on('click', { _tag: 'ToggleExpand' })
            .children(IconChevronDownOutlineRegular(h, { key: 'expander', props: { size: 12 } }))
          : null,
      ),
    )
  },
})
