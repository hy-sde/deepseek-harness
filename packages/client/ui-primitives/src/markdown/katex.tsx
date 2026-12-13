/** KaTeX's trusted static vocabulary rendered as native HTML/MathML/SVG nodes. */
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import katex from 'katex'
function domToHtml<Msg>(h: Html.H<Msg>, node: ChildNode, key: number): View.Children<Msg>[number] | null {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (node.nodeType !== Node.ELEMENT_NODE) return null
  const element = node as Element
  let builder = h.el(element.localName).key(String(key))
  for (const attribute of element.attributes) builder = builder.attr(attribute.name, attribute.value)
  return builder.children(...[...element.childNodes].map((child, index) => domToHtml(h, child, index)))
}

/** Preserve the strict render, permissive retry, and literal error fallback. */
export function renderTexToHtml<Msg>(h: Html.H<Msg>, value: string, displayMode: boolean): View.Children<Msg> {
  let html: string
  try {
    html = katex.renderToString(value, { displayMode, throwOnError: true })
  } catch {
    try {
      html = katex.renderToString(value, { displayMode, strict: 'ignore', throwOnError: false })
    } catch (retry) {
      return [h.span.class('katex-error').style({ color: '#cc0000' }).attr('title', String(retry)).children(value)]
    }
  }
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  const rendered: Array<View.Children<Msg>[number]> = []
  for (const [index, node] of [...parsed.body.childNodes].entries()) {
    const converted = domToHtml(h, node, index)
    if (converted !== null) rendered.push(converted)
  }
  return rendered
}
