/**
 * Font-family preference row rendered inside the font settings group, once
 * per font role: title + role description + a text field holding the
 * comma-separated family list. Blur or Enter normalizes and commits the list;
 * an empty field restores the built-in stack. The field shows the persisted
 * list and resets whenever that list changes.
 */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import { normalizeFontFamily, type FontRole } from '../theme-settings.ts'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { FontRowState, FontRowStore } from './settings-store.ts'
import rowCss from './FontSizeRow.module.css'
import css from './FontFamilyRow.module.css'

/** Injected business face: the row's font role and its write. */
export interface FontFamilyRowInjected {
  /** Font role this row edits. */
  role: FontRole
  /** Change this role's font list (normalized by the theme service). */
  setFontFamily: (value: string) => void
}

/** Full component props: runtime share + store share + locale seat + injected face. */
export type FontFamilyRowComponentProps = ComposedProps<
  'settings.general.item', string, never, FontRowStore, FontFamilyRowInjected, never, 'settings.theme'
>

const FamiliesRead = atomRead('FontFamilyRow.families', (state: FontRowState) => state.fontFamilies)

interface FieldArgs {
  readonly value: string
  readonly commit: (value: string) => void
}

/** Keep the field on the persisted list, normalize on blur, and let Enter end the edit. */
const BindField = Mount.make('FontFamilyRow.field', {
  args: { value: Schema.String, commit: componentProps<FieldArgs['commit']>() },
}, (element: HTMLInputElement, initial: FieldArgs, changes: Stream.Stream<FieldArgs>) => Effect.gen(function*() {
  let current = initial
  const field = element
  const commit = (): void => {
    const normalized = normalizeFontFamily(field.value)
    if (field.value !== normalized) field.value = normalized
    current.commit(normalized)
  }
  const keyDown = (event: KeyboardEvent): void => {
    // oxlint-disable-next-line typescript/no-deprecated -- Some IMEs report composition only through keyCode 229.
    if (event.isComposing || event.keyCode === 229 || event.key !== 'Enter') return
    field.blur()
  }
  field.addEventListener('blur', commit)
  field.addEventListener('keydown', keyDown)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    field.removeEventListener('blur', commit)
    field.removeEventListener('keydown', keyDown)
  }))
  yield* Stream.runForEach(changes, args => Effect.sync(() => {
    if (args.value !== current.value) field.value = args.value
    current = args
  }))
  return Component.noop
}))

/**
 * Render one font-family row.
 */
export const FontFamilyRow = Html.component({
  name: 'FontFamilyRow',
  props: componentProps<FontFamilyRowComponentProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { families: { owner: FamiliesRead, select: (_model, props) => props.store } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { t, role, setFontFamily } = h.props
    const value = h.reads.families[role]
    const title = t(`fontFamily.${role}.title`)
    return h.div.class(rowCss.row, rowCss.stacked).children(
      h.div.class(rowCss.rowText).children(
        h.div.class(rowCss.title).children(title),
        h.div.class(rowCss.desc).children(t(`fontFamily.${role}.description`)),
      ),
      Input(h, { className: css.field as string })
        .prop('defaultValue', value)
        .attr('placeholder', t('fontFamily.placeholder'))
        .attr('aria-label', title)
        .prop('spellcheck', false)
        .attr('autocomplete', 'off')
        .attr('maxlength', '200')
        .onMount(BindField({ value, commit: setFontFamily })),
    )
  },
})
