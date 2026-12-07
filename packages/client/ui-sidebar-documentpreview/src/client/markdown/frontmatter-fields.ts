/**
 * Field list for a Markdown document's leading YAML frontmatter. The Markdown
 * body loads this module lazily so the YAML parser stays out of the startup
 * chunk.
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { isMap, isNode, isScalar, parseDocument } from 'yaml'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './frontmatter-fields.module.css'

/** One top-level entry; `block` marks the authored YAML of a collection or alias value. */
interface FrontmatterField {
  key: string
  value: string
  block: boolean
}

/** Field list inputs. */
export interface FrontmatterFieldsProps {
  /** YAML between the frontmatter delimiters. */
  source: string
  /** Class for the verbatim block shown for invalid YAML and non-mapping documents. */
  verbatimClass: string
}

/**
 * Resolve top-level mapping fields from the YAML syntax tree.
 * @param source - YAML between the frontmatter delimiters.
 * @returns the fields, `[]` for a document without content, or `undefined` for invalid YAML and non-mapping documents.
 */
function parseFields(source: string): readonly FrontmatterField[] | undefined {
  const parsed = parseDocument(source)
  if (parsed.errors.length > 0) return undefined
  if (parsed.contents === null) return []
  if (!isMap(parsed.contents)) return undefined
  return parsed.contents.items.map(({ key, value }) => ({
    key: nodeText(source, key),
    value: nodeText(source, value),
    block: isNode(value) && !isScalar(value),
  }))
}

// Strings show their resolved value, so folded and multiline text reads as prose; other
// nodes keep their authored text, so `1.0` stays `1.0` and aliases stay unexpanded.
function nodeText(source: string, node: unknown): string {
  if (isScalar(node) && typeof node.value === 'string') return node.value.trimEnd()
  if (!isNode(node)) return ''
  /* v8 ignore next -- parsed nodes always carry their source range. */
  const [start, end] = node.range ?? [0, 0]
  const indent = start - source.lastIndexOf('\n', start - 1) - 1
  return source.slice(start, end).replace(new RegExp(`\\n {0,${indent}}`, 'gu'), '\n').trimEnd()
}

/** Render frontmatter fields, or the verbatim source when the YAML is not a mapping. */
export const FrontmatterFields = Html.component({
  name: 'FrontmatterFields',
  props: componentProps<FrontmatterFieldsProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const fields = parseFields(h.props.source)
    if (fields === undefined) return h.pre.class(h.props.verbatimClass).children(h.props.source)
    if (fields.length === 0) return h.span.attr('hidden', '')
    return h.dl.class(css.fields).children(
      fields.map((field, index) => h.div.key(String(index)).class(css.field).children(
        h.dt.class(css.key).children(field.key),
        h.dd.class(field.block ? css.block : css.value).children(field.value),
      )),
    )
  },
})
