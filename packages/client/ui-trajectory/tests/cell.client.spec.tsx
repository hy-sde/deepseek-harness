// @vitest-environment jsdom
/**
 * TrajectoryCell presentation: kind tags, ellipsis-hosting text, Message
 * metric columns, own-duration formatting, and selected ring marker.
 */
import { describe, expect, it } from 'vitest'
import { within } from '@testing-library/dom'
import type { TrajectoryCellViewProps } from '../src/client/TrajectoryCell.ts'
import {
  formatElapsedSeconds as formatElapsedSecondsWithLocale,
  TrajectoryCell,
  type TrajectoryCellKind,
} from '../src/client/TrajectoryCell.ts'
import { formatDurationMillis as formatDurationMillisWithLocale } from '../src/client/trajectory-record.ts'
import { t } from './locale.client.ts'
import { mountView } from './native-mount.client.ts'

const formatDurationMillis = (value: number | null) => formatDurationMillisWithLocale(value, t)
const formatElapsedSeconds = (value: number | null) => formatElapsedSecondsWithLocale(value, t)

function mountCell(props: Omit<TrajectoryCellViewProps, 't'>) {
  return mountView<TrajectoryCellViewProps>({ ...props, t }, (h, cellProps) => TrajectoryCell(h, cellProps))
}

describe('formatDurationMillis', () => {
  it('formats exact millisecond labels with thousands separators', () => {
    expect(formatDurationMillis(0)).toBe('0 ms')
    expect(formatDurationMillis(29)).toBe('29 ms')
    expect(formatDurationMillis(500)).toBe('500 ms')
    expect(formatDurationMillis(1_500)).toBe('1,500 ms')
    expect(formatDurationMillis(235_200)).toBe('235,200 ms')
    expect(formatDurationMillis(null)).toBe('—')
    expect(formatDurationMillis(Number.NaN)).toBe('—')
  })
})

describe('formatElapsedSeconds', () => {
  it('formats known durations and uses an em dash when absent', () => {
    expect(formatElapsedSeconds(null)).toBe('—')
    expect(formatElapsedSeconds(235)).toBe('235,000 ms')
    expect(formatElapsedSeconds(235.0)).toBe('235,000 ms')
    expect(formatElapsedSeconds(235.2)).toBe('235,200 ms')
    expect(formatElapsedSeconds(235.25)).toBe('235,250 ms')
    expect(formatElapsedSeconds(0)).toBe('0 ms')
    expect(formatElapsedSeconds(0.029)).toBe('29 ms')
    expect(formatElapsedSeconds(0.5)).toBe('500 ms')
    expect(formatElapsedSeconds(1.5)).toBe('1,500 ms')
    expect(formatElapsedSeconds(Number.NaN)).toBe('—')
  })
})

describe('TrajectoryCell', () => {
  it('renders index, kind tag, text, and time for a Tool row', async () => {
    const view = await mountCell({
      index: 6,
      kind: 'tool',
      text: 'bash · Read src/index.ts',
      timeSeconds: 5,
    })
    const ui = within(view.container)
    expect(ui.getByText('#6')).toBeTruthy()
    expect(ui.getByText('TOOL')).toBeTruthy()
    expect(ui.getByText('bash · Read src/index.ts')).toBeTruthy()
    expect(ui.getByText('5,000 ms')).toBeTruthy()
  })

  it('Message rows expose Input / Output / Think metric columns before time', async () => {
    const view = await mountCell({
      index: 3,
      kind: 'message',
      text: 'Let me now read the actual source files to understa...',
      timeSeconds: 235.2,
      input: 136,
      output: 381,
      think: 155,
    })
    const ui = within(view.container)
    expect(ui.getByText('Message')).toBeTruthy()
    expect(ui.getByText('136')).toBeTruthy()
    expect(ui.getByText('381')).toBeTruthy()
    expect(ui.getByText('155')).toBeTruthy()
    expect(ui.getByText('235,200 ms')).toBeTruthy()
    const texts = [...view.container.querySelectorAll('span')].map(el => el.textContent)
    expect(texts.indexOf('136')).toBeLessThan(texts.indexOf('381'))
    expect(texts.indexOf('381')).toBeLessThan(texts.indexOf('155'))
    expect(texts.indexOf('155')).toBeLessThan(texts.indexOf('235,200 ms'))
  })

  it('selected marks the row for the brand-primary inset ring', async () => {
    const view = await mountCell({ index: 15, kind: 'message', text: 'pictur...', timeSeconds: 123.6, selected: true })
    expect(view.container.firstElementChild?.hasAttribute('data-selected')).toBe(true)
  })

  it.each([
    ['user', 'USER'],
    ['tool', 'TOOL'],
  ] as const)('kind %s shows the %s tag and no metric columns', async (kind: TrajectoryCellKind, label: string) => {
    const view = await mountCell({
      index: 1, kind, text: 'summary', timeSeconds: kind === 'user' ? 0 : null, input: 1, output: 2, think: 3,
    })
    const ui = within(view.container)
    expect(ui.getByText(label)).toBeTruthy()
    expect(view.container.querySelector('[data-kind]')?.getAttribute('data-kind')).toBe(kind)
    expect(ui.queryByText('1')).toBeNull()
    expect(ui.queryByText('2')).toBeNull()
    expect(ui.queryByText('3')).toBeNull()
  })
})
