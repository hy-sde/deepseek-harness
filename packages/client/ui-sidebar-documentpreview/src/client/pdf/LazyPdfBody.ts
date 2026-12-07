/** Load the PDF renderer only after a PDF body is mounted. */
import { Component } from '@effect/ui'
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { LoadingIndicator } from '@deepseek-ai/dsh-client-ui-primitives'
import { ZoomViewport } from '../contract/zoom/ZoomViewport.ts'
import type { PdfBodyProps } from './pdf.ts'

/** Props without the viewport this eager wrapper supplies. */
type LazyPdfBodyProps = Omit<PdfBodyProps, 'ZoomViewport'>

const LoadedPdfBody = Component.lazy('PdfBody', () => import('./pdf.ts').then(module => module.PdfBody))

/**
 * Suspend while the package-local PDF chunk arrives.
 */
export const LazyPdfBody = Html.component({
  name: 'LazyPdfBody',
  props: componentProps<LazyPdfBodyProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => LoadedPdfBody(h, {
    props: { ...h.props, ZoomViewport },
    fallback: () => LoadingIndicator(h, { label: h.props.t('loading') }),
  }),
})
