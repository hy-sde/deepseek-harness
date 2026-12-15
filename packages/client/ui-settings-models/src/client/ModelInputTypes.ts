/** Input-type declarations shared by the DeepSeek and pi-ai catalog editors. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { DeepSeekModelDraft } from './DeepSeekModelsEditor.ts'
import type { ModelsKey } from './locales.ts'
import styles from './ModelsSection.module.css'

/** Props of {@link ModelInputTypes}. */
export interface ModelInputTypesProps<Msg = never> {
  model: DeepSeekModelDraft
  field: 'inputModalities' | 'input'
  position: number
  disabled: boolean
  fallback?: readonly string[] | undefined
  t: (key: ModelsKey) => string
  onChange: (model: DeepSeekModelDraft) => Msg | undefined
}

/**
 * Edit a nonempty set of input types, displaying inherited types before an override exists.
 * @param h - the owning view helper.
 * @param props - model declaration and row replacement action.
 * @returns the labeled text and image checkboxes.
 */
export function ModelInputTypes<Msg>(h: Html.H<Msg>, props: ModelInputTypesProps<Msg>): View.Content<Msg> {
  const modalities = props.model[props.field]
  const selected = Array.isArray(modalities) && modalities.length > 0 ? modalities : props.fallback ?? ['text']
  return h.fieldset.class(styles['modelInputTypes']).attr('aria-label', `${props.t('modelInputTypes')} ${String(props.position)}`).children(
    h.legend.class(styles['modelFieldLabel']).children(props.t('modelInputTypes')),
    h.div.class(styles['modelInputChoices']).children(
      (['text', 'image'] as const).map(modality => h.label.key(modality).class(styles['modelInputChoice']).children(
        h.input.attr('type', 'checkbox')
          .checked(selected.includes(modality))
          .prop('disabled', props.disabled || (selected.length === 1 && selected.includes(modality)))
          .on('change', ({ checked }: { readonly checked: boolean }) => {
            const nextSelected = (['text', 'image'] as const).filter(value =>
              value === modality ? checked : selected.includes(value))
            const next = { ...props.model, [props.field]: nextSelected }
            if (props.field === 'inputModalities' && !nextSelected.includes('image')) {
              Reflect.deleteProperty(next, 'imagePixelBudget')
              Reflect.deleteProperty(next, 'imageTargetBytes')
            }
            return props.onChange(next)
          }),
        h.span.children(props.t(modality === 'text' ? 'modelInputText' : 'modelInputImage')),
      )),
    ),
  )

}
