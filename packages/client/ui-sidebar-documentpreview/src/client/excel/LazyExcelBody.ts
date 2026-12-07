/** Load the spreadsheet renderer only when a supported workbook is opened. */
import { Component } from '@effect/ui'
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { DocumentPreviewProps } from '../contract/document.ts'
import { excelFormat, type ExcelFormat } from './format.ts'
import type { ExcelLimits } from './model.ts'
import { hostFileOf } from '../rpc.ts'
import { LoadingIndicator } from '@deepseek-ai/dsh-client-ui-primitives'

/** Document input plus parser limits and localized copy. */
export type ExcelBodyProps = DocumentPreviewProps & PropsLocale<'sidebarExcel'> & { readonly limits: ExcelLimits }

/** Renderer input with the resolved parser choice. */
export type LoadedExcelBodyProps = ExcelBodyProps & { readonly format: ExcelFormat }

const LoadedExcelBody = Component.lazy('ExcelBody', () => import('./excel.ts').then(module => module.ExcelBody))

/**
 * Load the browser spreadsheet renderer for every registered format.
 */
export const LazyExcelBody = Html.component({
  name: 'LazyExcelBody',
  props: componentProps<ExcelBodyProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const format = excelFormat(hostFileOf(h.props.resourceAddress).path)
    return LoadedExcelBody(h, {
      props: { ...h.props, format },
      fallback: () => LoadingIndicator(h, { label: h.props.t('loading') }),
    })
  },
})
