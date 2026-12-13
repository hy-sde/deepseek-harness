/** Fence presets retain the Markdown parser's synthetic trailing newline. */
import { Html } from '@effect/ui/html'
import { CodeBlock } from './CodeBlock.tsx'
import { renderTexToHtml } from './katex.tsx'
import type { MarkdownCodeLabels } from './render.tsx'

export interface FenceCodeBlockProps {
  /** The fence node's source identity, forwarded to the code component. */
  key?: string | undefined
  lang?: string | undefined
  code: string
  streaming: boolean
  labels: MarkdownCodeLabels
  diff?: boolean | undefined
}

export function FenceCodeBlock<Msg>(h: Html.H<Msg>, { key, lang, code, streaming, labels, diff }: FenceCodeBlockProps) {
  return CodeBlock(h, { key, props: {
    code: `${code}\n`, lang, streaming, diff, copyLabel: labels.copyLabel,
    copiedLabel: labels.copiedLabel, toolbarLabels: labels.toolbarLabels,
  } })
}

export function FenceMathBlock<Msg>(h: Html.H<Msg>, { code }: { code: string }) {
  return renderTexToHtml(h, `${code}\n`, true)
}
