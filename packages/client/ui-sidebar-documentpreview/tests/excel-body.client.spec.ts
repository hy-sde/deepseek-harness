// @vitest-environment jsdom
/** Excel preview lifecycle, read-only grid, and error states. */
import { afterEach, expect, it, vi } from 'vitest'
import type { TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import { EXCEL_DEFAULTS } from '../src/defaults.ts'
import type { DocumentContent } from '../src/client/contract/document.ts'
import type { ExcelPreview } from '../src/client/excel/model.ts'
import { en, zh } from '../src/client/excel/locales.ts'
import { ExcelBody } from '../src/client/excel/excel.ts'
import { LazyExcelBody } from '../src/client/excel/LazyExcelBody.ts'
import { makeTranslate } from './helpers.ts'
import { mountNative, settle, until } from './native.ts'

const mocked = vi.hoisted(() => ({ parse: vi.fn() }))
vi.mock('../src/client/excel/parse.ts', () => ({ parseExcel: mocked.parse }))

afterEach(() => { mocked.parse.mockReset() })

const t = makeTranslate(en)
/** The fields the grid reads; the seat's framework shares stay unbuilt, as this body never asks for them. */
const props = (data = new Uint8Array([1])) => {
  return {
    content: { kind: 'bytes', data } as DocumentContent, limits: EXCEL_DEFAULTS, t,
    resourceAddress: 'dsh-resource://file/session/s1/book.xlsx', format: 'xlsx' as const, wrap: false,
    tabId: 'tab-1' as TabId, signal: new AbortController().signal,
    navigation: { address: '', params: undefined, revision: 1 }, absolutePath: undefined,
    addResource: () => {}, setResources: () => {}, scrollportRef: () => {},
    sources: {}, keyedSources: {}, sessionId: 's1',
  }
}
const value: ExcelPreview = {
  sheets: [{ name: 'Budget', celldata: [{ r: 0, c: 0, v: { v: 'Total', m: 'Total', bl: 1 } }, { r: 1, c: 0, v: { v: 42, m: '42' } }] }],
  missingResults: 0, unsupportedFeatures: [],
}
const formulaValue: ExcelPreview = {
  sheets: [{ name: 'Budget', celldata: [{ r: 0, c: 0, v: { f: '=SUM(1,2)', m: '' } }] }],
  missingResults: 1, unsupportedFeatures: [],
}

it('shows loading then a read-only grid with local formula and unsupported notices', async () => {
  mocked.parse.mockResolvedValue(formulaValue)
  const view = await mountNative(ExcelBody, props())
  await until(() => { expect(view.container.querySelector('[data-excel-preview]')).not.toBeNull() })
  expect(view.container.querySelector('[data-excel-preview]')?.getAttribute('aria-label')).toBe(en.title)
  expect(view.container.textContent).toContain('Budget')
  expect(view.container.querySelector('[data-excel-formula-warning]')).not.toBeNull()
  expect(view.container.querySelector('[role="note"]')).toBeNull()
  const signal = mocked.parse.mock.calls[0]?.[3] as AbortSignal
  await view.unmount()
  expect(signal.aborted).toBe(true)
})

it.each([en, zh])('lists only detected unsupported content', async (dictionary) => {
  mocked.parse.mockResolvedValueOnce({ ...value, unsupportedFeatures: ['charts', 'images'] })
  const view = await mountNative(ExcelBody, { ...props(), t: makeTranslate(dictionary) })
  await until(() => { expect(view.container.querySelector('[role="note"]')).not.toBeNull() })
  const translate = makeTranslate(dictionary)
  expect(view.container.querySelector('[role="note"]')?.textContent).toContain(translate('unsupportedNotice', {
    features: [dictionary.charts, dictionary.images].join(dictionary.featureSeparator),
  }))
})

it.each(['invalid', 'tooLarge', 'timeout', 'encoding', 'unexpected'])('shows localized %s errors and retries explicitly', async (error) => {
  mocked.parse.mockRejectedValueOnce(new Error(error)).mockResolvedValueOnce(value)
  const view = await mountNative(ExcelBody, props())
  const key = error === 'tooLarge' || error === 'timeout' || error === 'encoding' ? error : 'invalid'
  await until(() => { expect(view.container.textContent).toContain(en[key]) })
  view.container.querySelector<HTMLButtonElement>('button')!.click()
  await until(() => { expect(view.container.querySelector('[data-excel-grid]')).not.toBeNull() })
  expect(mocked.parse).toHaveBeenCalledTimes(2)
})

it('rejects non-byte content without allocating a parser', async () => {
  const view = await mountNative(ExcelBody, { ...props(), content: { kind: 'text', text: '', pages: [], eof: true } })
  await settle()
  expect(view.container.querySelector('[role="alert"]')?.textContent).toBe(en.invalid)
  expect(mocked.parse).not.toHaveBeenCalled()
})

it('ignores a retired file result and cancels parsing when the bytes change', async () => {
  const first = Promise.withResolvers<ExcelPreview>()
  mocked.parse.mockReturnValueOnce(first.promise).mockResolvedValueOnce(value)
  const view = await mountNative(ExcelBody, props())
  const signal = mocked.parse.mock.calls[0]?.[3] as AbortSignal
  view.setProps(props(new Uint8Array([2])))
  await until(() => { expect(view.container.querySelector('[data-excel-grid]')).not.toBeNull() })
  expect(signal.aborted).toBe(true)
  first.resolve(value)
  await settle()
  expect(view.container.querySelectorAll('[data-excel-grid]')).toHaveLength(1)
})

it.each(['xlsx', 'xls', 'csv', 'tsv'] as const)('loads the spreadsheet chunk for %s', async (format) => {
  mocked.parse.mockResolvedValue(value)
  const view = await mountNative(LazyExcelBody, { ...props(), resourceAddress: `dsh-resource://file/session/s1/book.${format}` })
  await until(() => { expect(view.container.querySelector('[data-excel-grid]')).not.toBeNull() })
  expect(mocked.parse.mock.calls[0]?.[1]).toBe(format)
})
