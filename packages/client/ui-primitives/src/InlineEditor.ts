/** Multi-line inline editor for short saved-on-Enter drafts such as queued messages and goals. */
import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { componentProps } from './props.ts'
import css from './InlineEditor.module.css'

/** Controlled draft, accessible name, and owner placement of one inline editor. */
export interface InlineEditorProps {
  /** Current draft text. */
  readonly value: string
  /** Localized accessible name. */
  readonly label: string
  /** Owner placement class. */
  readonly className?: string | undefined
}

/** Edits, commits, and cancellations the editor reports to its owner. */
const InlineEditorMessage = UiSchema.TaggedEnum({
  Changed: { value: Schema.String },
  Saved: {},
  Cancelled: {},
})

const EditorLifecycle = Mount.makeStream('InlineEditor.Lifecycle', { args: { value: Schema.String } }, (node, initial, changes) =>
  Stream.callback<typeof InlineEditorMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
    const editor = node as HTMLTextAreaElement
    const fit = (): void => {
      editor.style.height = 'auto'
      // scrollHeight excludes the border that the border-box height includes.
      editor.style.height = `${editor.scrollHeight + editor.offsetHeight - editor.clientHeight}px`
    }
    const keydown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        Queue.offerUnsafe(queue, InlineEditorMessage.Cancelled())
        return
      }
      // keyCode 229 is the legacy IME-composition signal engines emit without isComposing.
      const composing = event.isComposing || Reflect.get(event, 'keyCode') === 229
      if (event.key !== 'Enter' || event.shiftKey || composing) return
      event.preventDefault()
      Queue.offerUnsafe(queue, InlineEditorMessage.Saved())
    }
    editor.focus()
    fit()
    const input = (): void => { Queue.offerUnsafe(queue, InlineEditorMessage.Changed({ value: editor.value })) }
    editor.addEventListener('keydown', keydown)
    editor.addEventListener('input', input)
    let observer: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      // A width change rewraps the text; the refit height leaves the width unchanged.
      observer = new ResizeObserver(fit)
      observer.observe(editor)
    }
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      editor.removeEventListener('keydown', keydown)
      editor.removeEventListener('input', input)
      observer?.disconnect()
    }))
    yield* Stream.runForEach(changes, next => Effect.sync(() => {
      void next
      fit()
    })).pipe(Effect.forkScoped)
    void initial
    yield* Effect.never
  }))))

/**
 * An autofocused textarea that grows with its text up to six lines, then
 * scrolls. A textarea rather than an input: HTML strips newlines from
 * single-line input values. Enter saves, Shift+Enter breaks the line, Enter
 * during IME composition does nothing, and Escape cancels.
 */
export const InlineEditor = Html.component({
  name: 'InlineEditor',
  props: componentProps<InlineEditorProps>(),
  model: Schema.Struct({}),
  message: InlineEditorMessage,
  events: UiSchema.TaggedEnum({ Changed: { value: Schema.String }, Saved: {}, Cancelled: {} }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'Changed') return $.emit({ _tag: 'Changed', value: message.value })
    return message._tag === 'Saved' ? $.emit({ _tag: 'Saved' }) : $.emit({ _tag: 'Cancelled' })
  },
  view: h => h.textarea
    .attr('rows', '1')
    .attr('aria-label', h.props.label)
    .class(css.editor, h.props.className ?? false)
    .value(h.props.value)
    .onMount(EditorLifecycle({ value: h.props.value })),

})
