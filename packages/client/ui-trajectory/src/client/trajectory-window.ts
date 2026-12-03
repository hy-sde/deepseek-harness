/**
 * Shared windowed-ledger math for the trajectory table: the React original
 * runs `@tanstack/react-virtual` over these rows; the Effect twin runs the
 * same math from this helper so both engines agree on which rows render and
 * where the spacers sit.
 *
 * The helper mirrors the virtual-core range algorithm — binary search over
 * row starts for the first row covering the scroll offset, walk forward to
 * the last row ending within the viewport, then expand the overscan window
 * and clamp to the ledger.
 *
 * @module
 */

/** Cumulative ladder layout over the grouped virtual rows. */
export interface TrajectoryLedger {
  /** Start offset of every row; `starts[i]` pairs with `rows[i]`. */
  readonly starts: readonly number[]
  /** Total ladder height (virtual-core `getTotalSize`). */
  readonly totalSize: number
}

/**
 * Preact cut of virtual-core's `getMeasurements`: reads only the grouped
 * rows' measured heights, never cell DOM.
 * @param rows - Grouped virtual rows in ledger order.
 * @returns Cumulative row starts and the total ladder height.
 */
export function trajectoryLedger(rows: readonly { readonly height: number }[]): TrajectoryLedger {
  const starts: number[] = []
  let offset = 0
  for (const row of rows) {
    starts.push(offset)
    offset += row.height
  }
  return { starts, totalSize: offset }
}

/** Row window the twin renders, computed from the scroll offset. */
export interface LedgerWindow {
  /** First rendered row index. */
  readonly startIndex: number
  /** Last rendered row index (inclusive). */
  readonly endIndex: number
}

/**
 * Rows visible at one scroll offset, mirroring virtual-core
 * `calculateRangeImpl` (binary search + forward walk) with the React
 * component's overscan applied on both sides.
 * @param ledger - Cumulative layout from {@link trajectoryLedger}.
 * @param scrollTop - Scroll offset into the ladder.
 * @param viewportHeight - Visible pane height.
 * @param rowCount - Total row count in the ledger.
 * @returns The window indexes after overscan expansion, clamped to the ledger.
 */
export function trajectoryLedgerWindow(
  ledger: TrajectoryLedger,
  scrollTop: number,
  viewportHeight: number,
  rowCount: number,
): LedgerWindow {
  if (rowCount === 0) return { startIndex: 0, endIndex: -1 }
  const { starts } = ledger
  const lastIndex = rowCount - 1
  // virtual-core findNearestBinarySearch over row starts: the loop returns the
  // row at the offset when it lands exactly on a row start, else the row above.
  let low = 0
  let high = lastIndex
  let exact = false
  while (low <= high) {
    const middle = (low + high) / 2 | 0
    const value = starts[middle] ?? 0
    if (value < scrollTop) {
      low = middle + 1
    } else if (value > scrollTop) {
      high = middle - 1
    } else {
      exact = true
      low = middle
      break
    }
  }
  const baseIndex = low > 0 && !exact ? low - 1 : low
  const limit = scrollTop + viewportHeight
  // virtual-core forward walk: the last row ending within the viewport.
  let endIndex = baseIndex
  while (
    endIndex < lastIndex
    && (starts[endIndex] ?? 0) + rowHeight(ledger, endIndex) < limit
  ) {
    endIndex++
  }
  // React rangeExtractor: expand the overscan on both sides, clamp to bounds.
  const startIndex = Math.max(baseIndex - VIRTUAL_OVERSCAN_ROWS, 0)
  endIndex = Math.min(endIndex + VIRTUAL_OVERSCAN_ROWS, lastIndex)
  return { startIndex, endIndex }
}

/**
 * Height of one row from the cumulative layout: the gap between neighbours,
 * closed by the total size for the last row.
 * @param ledger - Cumulative layout.
 * @param index - Row index.
 * @returns The row's height in pixels.
 */
function rowHeight(ledger: TrajectoryLedger, index: number): number {
  const next = ledger.starts[index + 1]
  const start = ledger.starts[index] ?? 0
  return next === undefined ? ledger.totalSize - start : next - start
}

/** React component's overscan rows (`VIRTUAL_OVERSCAN_ROWS`). */
const VIRTUAL_OVERSCAN_ROWS = 12
