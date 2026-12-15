/** Atomic composer quote node and whole-node removal command. */

import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposerDecorator } from './DecoratorPortals.ts'
import { QuotePreview } from '@deepseek-ai/dsh-client-ui-primitives'
import { formatQuoteText } from '@deepseek-ai/dsh-client-ui-primitives'
import type { QuoteSummary } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  EditorConfig, LexicalEditor, LexicalNode, NodeKey, SerializedLexicalNode, Spread,
} from 'lexical'
import { createCommand, DecoratorNode } from 'lexical'

/** Localized non-persisted labels applied by the owning input shell. */
export interface QuoteNodeLabels {
  readonly remove: string
}

const EMPTY_LABELS: QuoteNodeLabels = { remove: '' }

/** JSON form used only by Lexical's editor-state APIs, not browser persistence. */
export type SerializedQuoteNode = Spread<{
  text: string
  summary?: QuoteSummary
}, SerializedLexicalNode>

/** Remove one quote occurrence by its Lexical identity. */
export const REMOVE_QUOTE_COMMAND = createCommand<NodeKey>('REMOVE_QUOTE_COMMAND')

/** Native presentation inputs of one quote occurrence. */
export interface QuoteNodeViewProps {
  readonly editor: LexicalEditor
  readonly nodeKey: NodeKey
  readonly text: string
  readonly summary?: QuoteSummary | undefined
  readonly labels: QuoteNodeLabels
}

/** Effect UI view of one quote occurrence inside the composer. */
export const QuoteNodeView = Html.component({
  name: 'QuoteNodeView', props: componentProps<QuoteNodeViewProps>(),
  model: Schema.Void, message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => QuotePreview(h, { props: {
    text: h.props.text,
    summary: h.props.summary,
    removal: {
      label: h.props.labels.remove,
      onRemove: () => { h.props.editor.dispatchCommand(REMOVE_QUOTE_COMMAND, h.props.nodeKey) },
    },
  } }),
})

/** One selected transcript range represented as an atomic inline decorator. */
export class QuoteNode extends DecoratorNode<ComposerDecorator> {
  /** Selected quote text. */
  __text: string
  /** Readable display shown instead of the text, when supplied. */
  __summary: QuoteSummary | undefined
  /** Runtime-only localized labels applied by the owning input shell. */
  __labels: QuoteNodeLabels

  /** Lexical node registry type tag. */
  static override getType(): string {
    return 'quote'
  }

  /** @param node - node to clone. @returns a copy carrying the same NodeKey. */
  static override clone(node: QuoteNode): QuoteNode {
    return new QuoteNode(
      node.__text,
      node.__labels,
      node.__summary,
      node.__key,
    )
  }

  /** @param json - serialized editor node. @returns a fresh node with default runtime labels. */
  static override importJSON(json: SerializedQuoteNode): QuoteNode {
    return new QuoteNode(json.text, EMPTY_LABELS, json.summary)
  }

  /**
   * @param text - selected text.
   * @param labels - runtime-only localized labels.
   * @param summary - readable display shown instead of the text.
   * @param key - Lexical clone-path key; absent for fresh nodes.
   */
  constructor(
    text: string,
    labels: QuoteNodeLabels = EMPTY_LABELS,
    summary?: QuoteSummary,
    key?: NodeKey,
  ) {
    super(key)
    this.__text = text
    this.__summary = summary
    this.__labels = labels
  }

  /** Serialize the quote data without its runtime presentation state. */
  override exportJSON(): SerializedQuoteNode {
    return {
      ...super.exportJSON(),
      type: 'quote',
      version: 1,
      text: this.__text,
      ...(this.__summary === undefined ? {} : { summary: this.__summary }),
    }
  }

  /** Mount one non-editable inline host. */
  override createDOM(_config: EditorConfig): HTMLElement {
    const element = document.createElement('span')
    element.setAttribute('data-composer-quote', '')
    element.setAttribute('contenteditable', 'false')
    return element
  }

  /** Updates reuse the existing host element. */
  override updateDOM(): boolean {
    return false
  }

  /** Quotes flow with draft text and wrap at their own text boundary. */
  override isInline(): boolean {
    return true
  }

  /** Arrow movement crosses the quote without entering a NodeSelection. */
  override isKeyboardSelectable(): boolean {
    return false
  }

  /** Clipboard text is the exact model-visible Markdown blockquote. */
  override getTextContent(): string {
    return formatQuoteText(this.__text)
  }

  /**
   * Selected visible quote text.
   * @returns the quote text.
   */
  getQuoteText(): string {
    return this.getLatest().__text
  }

  /**
   * Readable display the inserting owner supplied, if any.
   * @returns the readable display, or undefined when none was supplied.
   */
  getQuoteSummary(): QuoteSummary | undefined {
    return this.getLatest().__summary
  }

  /**
   * Update the localized remove label without changing persisted quote data.
   * @param labels - current localized labels.
   */
  setLabels(labels: QuoteNodeLabels): void {
    if (this.getLatest().__labels.remove !== labels.remove) this.getWritable().__labels = labels
  }

  /** Render the quote body and its independent close control. */
  override decorate(editor: LexicalEditor): ComposerDecorator {
    return {
      kind: 'quote',
      props: { editor, nodeKey: this.__key, text: this.__text, summary: this.__summary, labels: this.__labels },
    }
  }
}

/**
 * Create a fresh quote decorator node.
 * @param text - selected quote text.
 * @param labels - runtime labels.
 * @param summary - readable display shown instead of the text.
 * @returns a fresh node.
 */
export function $createQuoteNode(text: string, labels: QuoteNodeLabels, summary?: QuoteSummary): QuoteNode {
  return new QuoteNode(text, labels, summary)
}

/**
 * Check whether a Lexical node is a QuoteNode.
 * @param node - possible Lexical node.
 * @returns true when the node is a QuoteNode.
 */
export function $isQuoteNode(node: LexicalNode | null | undefined): node is QuoteNode {
  return node instanceof QuoteNode
}
