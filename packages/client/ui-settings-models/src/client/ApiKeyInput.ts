/** Credential drafts can be revealed; saved keys are represented by a protected mask. */
import { Mount, UiSchema } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { en } from './locales.ts'
import styles from './ModelsSection.module.css'

const EYE_CONTOUR = 'M1.5 8C2.9 5.25 5.25 3.5 8 3.5C10.75 3.5 13.1 5.25 14.5 8C13.1 10.75 10.75 12.5 8 12.5C5.25 12.5 2.9 10.75 1.5 8Z'
const EYE_PATH = `${EYE_CONTOUR}M10 8C10 9.1 9.1 10 8 10C6.9 10 6 9.1 6 8C6 6.9 6.9 6 8 6C9.1 6 10 6.9 10 8Z`
const EYE_OFF_PATH = `${EYE_CONTOUR}M2.5 2.5L13.5 13.5`

/** Input attributes and section copy for the current credential draft. */
export interface ApiKeyInputProps {
  readonly value: string
  readonly saved?: { readonly masked: string } | undefined
  readonly t: (key: keyof typeof en) => string
  readonly id?: string | undefined
  readonly placeholder?: string | undefined
  readonly disabled?: boolean | undefined
  readonly autoFocus?: boolean | undefined
  readonly ariaLabel?: string | undefined
  readonly ariaInvalid?: boolean | undefined
  readonly ariaDescribedBy?: string | undefined
  readonly required?: boolean | undefined
}

const Events = UiSchema.TaggedEnum({
  Edited: { value: Schema.String },
  ClearSaved: {},
})

const GuardSaved = Mount.makeStream('ApiKeyInput.lifetime', {
  args: { saved: Schema.Boolean, focus: Schema.Boolean },
}, (node: HTMLInputElement, initial, changes) => Stream.callback<typeof Events.Type>(queue => Effect.scoped(Effect.gen(function*() {
  let current = initial
  if (initial.focus) node.focus()
  const guardCopy = (event: Event): void => {
    if (current.saved) event.preventDefault()
  }
  const stageRemoval = (event: KeyboardEvent): void => {
    if (!current.saved || (event.key !== 'Backspace' && event.key !== 'Delete')) return
    event.preventDefault()
    Queue.offerUnsafe(queue, Events.ClearSaved())
  }
  node.addEventListener('copy', guardCopy)
  node.addEventListener('cut', guardCopy)
  node.addEventListener('keydown', stageRemoval)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    node.removeEventListener('copy', guardCopy)
    node.removeEventListener('cut', guardCopy)
    node.removeEventListener('keydown', stageRemoval)
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next })).pipe(Effect.forkScoped)
  yield* Effect.never
}))))

const ApiKeyMessage = UiSchema.TaggedEnum({ Toggle: {}, Edited: { value: Schema.String }, ClearSaved: {} })

/**
 * Reveal only a nonempty draft. Saved keys allow whole replacement or deletion.
 * @param h - the owning view helper.
 * @returns a password input with an optional reveal button.
 */
export const ApiKeyInput = Html.component({
  name: 'ApiKeyInput',
  props: componentProps<ApiKeyInputProps>(),
  model: Schema.Struct({ revealedValue: Schema.NullOr(Schema.String) }),
  message: ApiKeyMessage,
  events: Events,
}).make({
  init: () => ({ revealedValue: null }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Toggle':
        return { revealedValue: $.model.revealedValue === $.props.value ? null : $.props.value }
      case 'Edited':
        return $.set({ revealedValue: null }).emit(Events.Edited({ value: message.value }))
      case 'ClearSaved':
        return $.emit(Events.ClearSaved())
    }
  },
  view: (h, model) => {
    const props = h.props
    const canReveal = props.saved === undefined && props.value.length > 0 && props.disabled !== true
    const revealed = canReveal && model.revealedValue === props.value
    let ariaInvalid: 'true' | 'false' | undefined
    if (props.ariaInvalid !== undefined) ariaInvalid = props.ariaInvalid ? 'true' : 'false'
    return h.div.class(styles['keyInput'], props.saved !== undefined && styles['savedKeyInput']).children(
      h.input.class(styles['input'], canReveal && styles['keyInputFilled'])
        .attr('id', props.id).attr('type', revealed ? 'text' : 'password')
        .attr('autocomplete', 'new-password').value(props.value)
        .attr('placeholder', props.saved === undefined ? props.placeholder : props.saved.masked)
        .attr('aria-label', props.ariaLabel)
        .attr('aria-invalid', ariaInvalid)
        .attr('aria-describedby', props.ariaDescribedBy)
        .attr('required', props.required === true ? '' : undefined)
        .prop('disabled', props.disabled === true)
        .onMount(GuardSaved({ saved: props.saved !== undefined, focus: props.autoFocus === true }).pipe(Mount.map(() => ({ _tag: 'ClearSaved' as const }))))
        .on('input', ({ value }: { readonly value: string }) => ({ _tag: 'Edited' as const, value })),
      canReveal && h.button.attr('type', 'button').class(styles['keyToggle'])
        .attr('aria-label', props.t(revealed ? 'keyHide' : 'keyReveal'))
        .attr('aria-pressed', revealed ? 'true' as const : 'false' as const)
        .on('click', { _tag: 'Toggle' as const }).children(
          h.svg.attr('width', '16').attr('height', '16').attr('viewBox', '0 0 16 16').attr('fill', 'none')
            .attr('stroke', 'currentColor').attr('stroke-width', '1.3').attr('stroke-linecap', 'round')
            .attr('aria-hidden', 'true').children(h.path.attr('d', revealed ? EYE_OFF_PATH : EYE_PATH)),
        ),
    )
  },
})
