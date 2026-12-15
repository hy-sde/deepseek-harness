/**
 * Native decoration hosts: every Lexical decorator node's surface is mounted
 * into its own editor host element, keyed by NodeKey so text edits around a
 * chip never remount it. The hosts follow the editor's decorator stream
 * through the editor listener and reconcile by key.
 */
import { Component, Mount } from '@effect/ui'
import { BrowserHost, Html } from '@effect/ui/html'
import { Effect, Exit, Queue, Schema, Scope, Stream } from 'effect'
import type { LexicalEditor, NodeKey } from 'lexical'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReferenceChipProps } from './ReferenceChip.ts'
import { ReferenceChip } from './ReferenceChip.ts'
import type { CommandChipProps } from './CommandChip.ts'
import { CommandChip } from './CommandChip.ts'
import type { QuoteNodeViewProps } from './QuoteNode.ts'
import { QuoteNodeView } from './QuoteNode.ts'

/** One decorator node's native face, produced by its `decorate()` method. */
export type ComposerDecorator =
  | { readonly kind: 'reference'; readonly props: ReferenceChipProps }
  | { readonly kind: 'command'; readonly props: CommandChipProps }
  | { readonly kind: 'quote'; readonly props: QuoteNodeViewProps }

/** Native face of one decorator occurrence; `kind` dispatches its presentation. */
export const ComposerDecoration = Html.component({
  name: 'ComposerDecoration',
  props: componentProps<{ readonly decorator: ComposerDecorator }>(),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: (h) => {
    const decorator = h.props.decorator
    switch (decorator.kind) {
      case 'reference': return ReferenceChip(h, { props: decorator.props })
      case 'command': return CommandChip(h, { props: decorator.props })
      case 'quote': return QuoteNodeView(h, { props: decorator.props })
    }
  },
})

/** The mounted decoration root, reduced to the props-update face the reconciler needs. */
interface DecorationRoot {
  setProps(props: { readonly decorator: ComposerDecorator }): void
}

const mountDecoration = (decorator: ComposerDecorator, host: HTMLElement, scope: Scope.Closeable) =>
  BrowserHost.mountEffect(ComposerDecoration, { decorator }, host).pipe(Effect.provideService(Scope.Scope, scope))

interface MountedDecoration {
  readonly host: HTMLElement
  readonly scope: Scope.Closeable
  readonly root: DecorationRoot
  decorator: ComposerDecorator
}

/** Whether two decorator faces render the same view input. */
function sameDecorator(left: ComposerDecorator, right: ComposerDecorator): boolean {
  if (left.kind === 'reference' && right.kind === 'reference') {
    return left.props.label === right.props.label
      && left.props.appearance === right.props.appearance
      && left.props.invalid === right.props.invalid
  }
  if (left.kind === 'command' && right.kind === 'command') return left.props.token === right.props.token
  if (left.kind === 'quote' && right.kind === 'quote') {
    return left.props.editor === right.props.editor
      && left.props.nodeKey === right.props.nodeKey
      && left.props.text === right.props.text
      && left.props.summary === right.props.summary
      && left.props.labels.remove === right.props.labels.remove
  }
  return false
}

/** Keep the mounted decoration set in step with the editor's current decorators. */
function reconcile(mounted: Map<NodeKey, MountedDecoration>, editor: LexicalEditor | null) {
  return Effect.gen(function*() {
    const next = editor === null ? {} : editor.getDecorators<ComposerDecorator>()
    const seen = new Set<NodeKey>()
    for (const [key, decorator] of Object.entries(next)) {
      const host = editor?.getElementByKey(key) ?? null
      // A host element appears after Lexical commits the node; a later
      // decorator or update event retries it.
      if (host === null) continue
      seen.add(key)
      const current = mounted.get(key)
      if (current === undefined || current.host !== host) {
        if (current !== undefined) yield* Scope.close(current.scope, Exit.void)
        const scope = Scope.makeUnsafe('sequential')
        const root = yield* mountDecoration(decorator, host, scope)
        mounted.set(key, { host, scope, root, decorator })
      } else if (!sameDecorator(current.decorator, decorator)) {
        current.root.setProps({ decorator })
        current.decorator = decorator
      }
    }
    for (const [key, current] of mounted) {
      if (seen.has(key)) continue
      yield* Scope.close(current.scope, Exit.void)
      mounted.delete(key)
    }
  })
}

/**
 * Keep one editor's decorator hosts mounted for the caller's lifetime.
 * Listener events only enqueue a key; reconciliation runs in one fiber so a
 * burst of editor updates mounts each decorator once.
 * @param initial - the bound editor and its argument-change stream (editor swaps).
 * @returns an effect that runs until the surrounding scope closes.
 */
export function runComposerDecorations(initial: {
  readonly editor: LexicalEditor | null
  readonly changes: Stream.Stream<{ readonly editor: LexicalEditor | null }>
}): Effect.Effect<void, never, Scope.Scope> {
  return Effect.gen(function*() {
    const mounted = new Map<NodeKey, MountedDecoration>()
    const pending = yield* Queue.unbounded<void>()
    const refresh = (): void => { Queue.offerUnsafe(pending, undefined) }
    let editor = initial.editor
    yield* Effect.addFinalizer(() => Effect.gen(function*() {
      for (const current of mounted.values()) yield* Scope.close(current.scope, Exit.void)
      mounted.clear()
    }))
    const listen = ({ editor: next }: { readonly editor: LexicalEditor | null }) => Effect.sync(() => {
      editor = next
      refresh()
    })
    yield* listen(initial)
    refresh()
    yield* Stream.runForEach(initial.changes, listen).pipe(Effect.forkScoped)
    yield* Stream.runForEach(Stream.fromQueue(pending), () => reconcile(mounted, editor))
  })
}

/** One host element that owns an editor binding and its decorator hosts. */
const BindComposerEditorHost = Mount.make('ComposerEditorHost', {
  args: {
    input: componentProps<{
      readonly editor: LexicalEditor | null
      readonly editable: boolean
      readonly workspace?: boolean
      readonly onWorkspaceKeyDown?: ((event: KeyboardEvent) => void) | undefined
    }>(),
  },
}, (node: HTMLDivElement, initial, changes) => Effect.gen(function*() {
  const first = initial.input
  let editor = first.editor
  let editable = first.editable
  let workspace = first.workspace === true
  let keyDown = first.onWorkspaceKeyDown
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!workspace || keyDown === undefined) return
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    keyDown(event)
  }
  node.addEventListener('keydown', onKeyDown)
  const bindRoot = (next: LexicalEditor | null): void => {
    if (next === editor && editor?.getRootElement() === node) return
    if (editor !== null && editor.getRootElement() === node) editor.setRootElement(null)
    editor = next
    if (next !== null) next.setRootElement(node)
  }
  bindRoot(first.editor)
  editor?.setEditable(editable)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    node.removeEventListener('keydown', onKeyDown)
    if (editor !== null && editor.getRootElement() === node) editor.setRootElement(null)
  }))
  const follow = (next: { readonly input: {
    readonly editor: LexicalEditor | null
    readonly editable: boolean
    readonly workspace?: boolean
    readonly onWorkspaceKeyDown?: ((event: KeyboardEvent) => void) | undefined
  } }) => Effect.sync(() => {
    if (next.input.editor !== editor) bindRoot(next.input.editor)
    if (next.input.editable !== editable) {
      editable = next.input.editable
      editor?.setEditable(editable)
    }
    workspace = next.input.workspace === true
    keyDown = next.input.onWorkspaceKeyDown
  })
  yield* Stream.runForEach(changes, follow).pipe(Effect.forkScoped)
  yield* runComposerDecorations({
    editor: first.editor,
    changes: changes.pipe(Stream.map(next => ({ editor: next.input.editor }))),
  })
  return Component.noop
}))

/** Props every contenteditable host binds. */
export interface ComposerEditorHostProps {
  /** The shell-owned editor; null leaves the same element inert. */
  readonly editor: LexicalEditor | null
  /** Whether the user may edit. */
  readonly editable: boolean
  /** Called for Enter/Space while the surface is the inert workspace trigger. */
  readonly onWorkspaceKeyDown?: ((event: KeyboardEvent) => void) | undefined
  /** True while the surface acts as the inert workspace picker trigger. */
  readonly workspace?: boolean
}

/**
 * Build the composer's editable surface and bind the editor + decoration hosts to it.
 * @param h - the owning component's native HTML helper.
 * @param props - editor binding and editability.
 * @returns the resident contenteditable builder.
 */
export function ComposerEditorHost<Msg>(h: Html.H<Msg>, props: ComposerEditorHostProps): Html.Element<Msg, Scope.Scope, Html.Events, HTMLDivElement, 'div'> {
  return h.div
    // Lexical's setRootElement never writes contenteditable; the binding does.
    .attr('contenteditable', props.editor !== null && props.editable ? 'true' : 'false')
    .attr('role', 'textbox')
    .attr('aria-multiline', 'true')
    .attr('data-composer-input', '')
    .onMount(BindComposerEditorHost({ input: {
      editor: props.editor,
      editable: props.editable,
      workspace: props.workspace === true,
      onWorkspaceKeyDown: props.onWorkspaceKeyDown,
    } }))
}
