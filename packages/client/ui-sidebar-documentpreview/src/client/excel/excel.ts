/** Read-only spreadsheet surface backed by browser-parsed workbook data. */
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'
import type { Cell, Sheet } from '@fortune-sheet/core'
import { Button, IconWarningTriangleOutlineRegular, Tooltip, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { LoadingIndicator } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ExcelFormat } from './format.ts'
import type { ExcelLimits, ExcelPreview } from './model.ts'
import type { LoadedExcelBodyProps } from './LazyExcelBody.ts'
import { parseExcel } from './parse.ts'
import css from './ExcelBody.module.css'

type State = { data: Uint8Array<ArrayBuffer>; format: ExcelFormat } & ({ value: ExcelPreview } | { error: string })

const Message = UiSchema.TaggedEnum({
  Parsed: { data: componentProps<Uint8Array<ArrayBuffer>>(), format: Schema.String, value: componentProps<ExcelPreview>() },
  Failed: { data: componentProps<Uint8Array<ArrayBuffer>>(), format: Schema.String, error: Schema.String },
  Retry: {},
  Sheet: { index: Schema.Number },
})

const ParseWorkbook = Mount.makeStream('ExcelBody.Parse', {
  args: {
    data: componentProps<Uint8Array<ArrayBuffer>>(),
    format: Schema.String,
    limits: componentProps<ExcelLimits>(),
    attempt: Schema.Number,
  },
}, (node: HTMLElement, initial, changes) => Stream.callback<typeof Message.Type>(queue => Effect.scoped(Effect.gen(function*() {
  void node
  let controller: AbortController | undefined
  const run = (data: Uint8Array<ArrayBuffer>, format: ExcelFormat, limits: ExcelLimits): void => {
    controller?.abort()
    const lifetime = new AbortController()
    controller = lifetime
    void parseExcel(data, format, limits, lifetime.signal).then(
      (value) => { if (!lifetime.signal.aborted) Queue.offerUnsafe(queue, Message.Parsed({ data, format, value })) },
      (error: unknown) => {
        if (lifetime.signal.aborted) return
        Queue.offerUnsafe(queue, Message.Failed({ data, format, error: error instanceof Error ? error.message : 'invalid' }))
      },
    )
  }
  run(initial.data, initial.format as ExcelFormat, initial.limits)
  yield* Effect.addFinalizer(() => Effect.sync(() => { controller?.abort() }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.data !== initial.data || next.format !== initial.format || next.attempt !== initial.attempt) {
      run(next.data, next.format as ExcelFormat, next.limits)
    }
  }))
  return Component.noop
}))))

const columns = (count: number): readonly string[] => Array.from({ length: count }, (_, index) => columnName(index))

function columnName(index: number): string {
  let value = index
  let name = ''
  do {
    name = String.fromCharCode(65 + (value % 26)) + name
    value = Math.floor(value / 26) - 1
  } while (value >= 0)
  return name
}

interface Merge {
  readonly r: number
  readonly c: number
  readonly rs: number
  readonly cs: number
}

function gridOf(sheet: Sheet): {
  readonly rows: number
  readonly cols: number
  readonly cells: ReadonlyMap<string, Cell>
  readonly merges: ReadonlyMap<string, Merge>
} {
  const cells = new Map<string, Cell>()
  let rows = 1
  let cols = 1
  for (const cell of sheet.celldata ?? []) {
    cells.set(`${cell.r}_${cell.c}`, cell.v as Cell)
    rows = Math.max(rows, cell.r + 1)
    cols = Math.max(cols, cell.c + 1)
  }
  const merges = new Map<string, Merge>()
  for (const merge of Object.values(sheet.config?.merge ?? {})) {
    if (merge === undefined) continue
    merges.set(`${merge.r}_${merge.c}`, merge)
    rows = Math.max(rows, merge.r + merge.rs)
    cols = Math.max(cols, merge.c + merge.cs)
  }
  for (const row of Object.keys(sheet.config?.rowlen ?? {})) rows = Math.max(rows, Number(row) + 1)
  for (const col of Object.keys(sheet.config?.columnlen ?? {})) cols = Math.max(cols, Number(col) + 1)
  return { rows, cols, cells, merges }
}

function cellStyle(cell: Cell | undefined): string | undefined {
  if (cell === undefined) return undefined
  const declarations: string[] = []
  const horizontal = cell.ht
  if (horizontal === 0) declarations.push('text-align:center')
  else if (horizontal === 1) declarations.push('text-align:left')
  else if (horizontal === 2) declarations.push('text-align:right')
  else if (typeof cell.v === 'number') declarations.push('text-align:right')
  else if (typeof cell.v === 'boolean') declarations.push('text-align:center')
  if (cell.bl === 1) declarations.push('font-weight:600')
  if (cell.it === 1) declarations.push('font-style:italic')
  if (cell.fc !== undefined) declarations.push(`color:${String(cell.fc)}`)
  if (cell.bg !== undefined) declarations.push(`background:${String(cell.bg)}`)
  if (cell.fs !== undefined) declarations.push(`font-size:${String(cell.fs)}px`)
  return declarations.length === 0 ? undefined : declarations.join(';')
}

function displayOf(cell: Cell | undefined): string {
  if (cell === undefined) return ''
  if (cell.m !== undefined) return String(cell.m)
  if (cell.v === undefined || cell.v === null) return ''
  return String(cell.v)
}

/** Render one worksheet as a native, read-only table. */
function sheetGrid<Msg>(h: Html.H<Msg>, sheet: Sheet): View.Content<Msg> {
  const { rows, cols, cells, merges } = gridOf(sheet)
  const covered = new Set<string>()
  for (const merge of merges.values()) {
    for (let row = merge.r; row < merge.r + merge.rs; row += 1) {
      for (let col = merge.c; col < merge.c + merge.cs; col += 1) {
        if (row !== merge.r || col !== merge.c) covered.add(`${row}_${col}`)
      }
    }
  }
  const config = sheet.config
  const width = (col: number): number => config?.colhidden?.[col] === 0 ? 0 : config?.columnlen?.[col] ?? 100
  const height = (row: number): number => config?.rowhidden?.[row] === 0 ? 0 : config?.rowlen?.[row] ?? 24
  const body = Array.from({ length: rows }, (_, row) => h.tr.key(String(row)).style({ height: `${height(row)}px` }).children(
    h.th.key('index').class(css.rowIndex).children(String(row + 1)),
    Array.from({ length: cols }, (_, col) => {
      const key = `${row}_${col}`
      if (covered.has(key)) return null
      const merge = merges.get(key)
      const cell = cells.get(key)
      return h.td
        .key(String(col))
        .class(css.cell)
        .attr('rowspan', merge === undefined ? undefined : String(merge.rs))
        .attr('colspan', merge === undefined ? undefined : String(merge.cs))
        .attr('style', cellStyle(cell))
        .children(displayOf(cell))
    }),
  ))
  return h.div.class(css.gridViewport).attr('data-excel-grid', '').children(
    h.table.class(css.grid).children(
      h.colgroup.children(
        h.col.style({ width: '44px' }),
        columns(cols).map((_, col) => h.col.key(String(col)).style({ width: `${width(col)}px` })),
      ),
      h.thead.children(h.tr.children(
        h.th.class(css.corner),
        columns(cols).map((name, col) => h.th.key(String(col)).class(css.colIndex).children(name)),
      )),
      h.tbody.children(body),
    ),
  )
}

/**
 * Display stored spreadsheet values and formats without editing or recalculation.
 */
export const ExcelBody = Html.component({
  name: 'ExcelBody',
  props: componentProps<LoadedExcelBodyProps>(),
  model: componentProps<{ state: State | undefined; attempt: number; sheet: number }>(),
  message: Message,
}).make({
  init: () => ({ state: undefined, attempt: 0, sheet: 0 }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Parsed': return { ...$.model, state: { data: message.data, format: message.format as ExcelFormat, value: message.value } }
      case 'Failed': return { ...$.model, state: { data: message.data, format: message.format as ExcelFormat, error: message.error } }
      case 'Retry': return { ...$.model, attempt: $.model.attempt + 1, state: undefined }
      case 'Sheet': return { ...$.model, sheet: message.index }
    }
  },
  view: (h, model) => {
    const props = h.props
    const data = props.content.kind === 'bytes' ? props.content.data : undefined
    if (data === undefined) return h.p.class(css.status).attr('role', 'alert').children(props.t('invalid'))
    const state = model.state
    if (state === undefined || state.data !== data || state.format !== props.format) {
      return h.div
        .style({ display: 'contents' })
        .onMount(ParseWorkbook({ data, format: props.format, limits: props.limits, attempt: model.attempt }))
        .children(LoadingIndicator(h, { label: props.t('loading') }))
    }
    if ('error' in state) {
      const key = state.error === 'tooLarge' || state.error === 'timeout' || state.error === 'encoding' ? state.error : 'invalid'
      return h.div.class(css.status).attr('role', 'alert').children(
        h.span.children(props.t(key)),
        Button(h, { size: 'sm' }).on('click', Message.Retry()).children(props.t('retry')),
      )
    }
    const sheets = state.value.sheets.filter(sheet => sheet.hide !== 1)
    const active = Math.min(model.sheet, Math.max(0, sheets.length - 1))
    const sheet = sheets[active] ?? state.value.sheets[0]
    if (sheet === undefined) return h.p.class(css.status).attr('role', 'alert').children(props.t('invalid'))
    const hasFormulas = state.value.sheets.some(sheet => sheet.celldata?.some(cell => cell.v?.f !== undefined))
    const notice = state.value.unsupportedFeatures.length > 0
      ? h.div.class(css.notice).attr('role', 'note').attr('data-excel-unsupported-notice', '').children(
        IconWarningTriangleOutlineRegular(h, { props: { size: 16 } }),
        h.span.children(props.t('unsupportedNotice', {
          features: state.value.unsupportedFeatures.map(feature => props.t(feature)).join(props.t('featureSeparator')),
        })),
      )
      : null
    return h.section.class(css.body).attr('data-excel-preview', '').attr('aria-label', props.t('title')).children(
      notice,
      h.div.class(css.workbook, hasFormulas && css.withFormulaWarning).children(
        hasFormulas
          ? Tooltip(h, {
            props: { portal: true, openOnClick: true, label: props.t('formulaWarning'), side: 'bottom', delayMs: 500 },
            view: tip => h.span.style({ display: 'contents' }).children(
              tip.trigger(
                h.button.attr('type', 'button').class(css.formulaWarning).attr('aria-label', props.t('formulaWarning'))
                  .attr('data-excel-formula-warning', '').children(IconWarningTriangleOutlineRegular(h, { props: { size: 14 } })),
              ),
              tip.open ? tip.popup(h.span) : null,
            ),
          })
          : null,
        sheetGrid(h, sheet),
        h.div.class(css.tabs).attr('role', 'tablist').children(
          sheets.map((tab, index) => h.button
            .key(tab.id ?? String(index))
            .attr('type', 'button')
            .attr('role', 'tab')
            .attr('aria-selected', index === active ? ('true' as const) : ('false' as const))
            .class(css.tab, index === active && css.tabActive)
            .on('click', Message.Sheet({ index }))
            .children(tab.name ?? '')),
        ),
      ),
    )
  },
})
