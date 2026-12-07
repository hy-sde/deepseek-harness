// @vitest-environment jsdom
/** Progress precision, segmented detail, and accessible values. */
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatProgress, Progress } from '../src/client/Progress.ts'
import { en } from '../src/client/locales.ts'
import { patchSchema } from '../src/records.ts'
import { measureAll, patchTasks } from '../src/tasks.ts'
import { Screen } from './screen.ts'

const labels: Readonly<Record<string, string>> = en
const t: TranslateNS<'timeline'> = (key, params) =>
  (labels[key] ?? key).replace(/\{(\w+)\}/gu, (match: string, name: string) =>
    typeof params?.[name] === 'number' || typeof params?.[name] === 'string' ? `${params[name]}` : match,
  )

afterEach(() => { document.body.replaceChildren(); vi.useRealTimers() })

function activeTasks(count: number) {
  return patchTasks([], patchSchema.array().parse(Array.from({ length: count }, (_, index) => ({
    id: `work-${index}`, title: `Work ${index + 1}`, status: 'active',
  }))), 1, 20)
}

const progressProps = (value: number, status: 'pending' | 'active' | 'done', parts: unknown) => ({
  value, status, label: 'Progress', parts, t,
}) as never

describe('progress display precision', () => {
  it('ignores segment shortcuts for a single bar and starts at the first segment from an unfocused bar', async () => {
    const mount = await mountComponent(Progress, { value: 0, status: 'pending', label: 'Progress', t })
    const screen = new Screen(mount.container)
    const bar = screen.getByRole('progressbar')
    bar.focus()
    bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await settle()
    const parts = measureAll(activeTasks(1), true).get(null)?.parts
    mount.setProps(progressProps(0, 'active', parts))
    await settle()
    screen.getByRole('progressbar').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await settle()
    expect(screen.getByRole('progressbar').getAttribute('data-tooltip')).toBe('Active work: 1 (100.00%)')
  })

  it('formats zero to three decimal places and reserves 100 for completion', () => {
    expect(formatProgress(1 / 3)).toBe('33.33')
    expect([0, 1, 2, 3].map(decimals => formatProgress(1 / 3, decimals as 0 | 1 | 2 | 3)))
      .toEqual(['33', '33.3', '33.33', '33.333'])
    expect(formatProgress(0.99999, 0)).toBe('99')
    expect(formatProgress(0.99999, 3)).toBe('99.999')
    expect(formatProgress(1)).toBe('100.00')
  })

  it('exposes the configured precision through the accessible progress value', async () => {
    const mount = await mountComponent(Progress, { value: 1 / 3, decimals: 3, status: 'active', label: 'Review progress', t })
    const bar = new Screen(mount.container).getByRole('progressbar')
    expect(bar.getAttribute('aria-valuetext')).toBe('33.333%')
    expect(bar.getAttribute('aria-valuenow')).toBe('33.333')
  })

  it('keeps all four segments and exposes hover and keyboard details', async () => {
    const tasks = patchTasks([], patchSchema.array().parse([
      { id: 'done', title: 'Done', status: 'done', timeShare: 1 },
      { id: 'active', title: 'Active', done: [1, 2], timeShare: 2 },
      { id: 'pending', title: 'Pending', timeShare: 1 },
      { id: 'blocked', title: 'Blocked', status: 'blocked', timeShare: 1, note: 'Waiting for access.' },
    ]), 1, 10)
    const parts = measureAll(tasks, true).get(null)?.parts
    const mount = await mountComponent(Progress, progressProps(0.4, 'active', parts))
    const screen = new Screen(mount.container)
    const bar = screen.getByRole('progressbar')
    const segments = [...bar.querySelectorAll('[data-part]')]
    expect(bar.tabIndex).toBe(0)
    expect(bar.querySelector('[data-tip=true]')?.getAttribute('data-part')).toBe('active')
    expect((bar.querySelector('.timeline-progress-highlight') as HTMLElement).style.width).toBe('60%')
    expect(segments.map(node => node.getAttribute('data-part'))).toEqual(['done', 'active', 'pending', 'blocked'])
    expect(segments.map(node => (node as HTMLElement).style.width)).toEqual(['40%', '20%', '20%', '20%'])
    expect(bar.getAttribute('aria-valuetext')).toContain('Completed work: 1 (40.00%)')
    segments[3]?.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
    await settle()
    expect(screen.getByRole('progressbar').getAttribute('data-tooltip')).toBe('Blocked work: 1 (20.00%)')
    screen.getByRole('progressbar').focus()
    await settle()
    expect(screen.getByRole('progressbar').getAttribute('data-tooltip')).toBe('Completed work: 1 (40.00%)')
    const finished = measureAll(patchTasks(tasks, patchSchema.array().parse(
      tasks.map(task => ({ id: task.id, status: 'done', note: 'Verified.' })),
    ), 2, 10), true).get(null)?.parts
    mount.setProps(progressProps(1, 'done', finished))
    await settle()
    const nextBar = screen.getByRole('progressbar')
    for (const [index, node] of [...nextBar.querySelectorAll('[data-part]')].entries()) expect(node).toBe(segments[index])
    expect((segments[0] as HTMLElement).style.width).toBe('100%')
    expect((segments[3] as HTMLElement).style.width).toBe('0%')
    expect(nextBar.querySelector('[data-tip=true]')?.getAttribute('data-part')).toBe('done')
    expect(nextBar.querySelector('[data-flow]')).toBeNull()
    mount.setProps({ value: 1, status: 'done', label: 'Review', t } as never)
    await settle()
    expect(screen.getByRole('progressbar').hasAttribute('data-segmented')).toBe(false)
    expect(screen.getByRole('progressbar').tabIndex).toBe(-1)
    expect(screen.getByRole('progressbar').children).toHaveLength(1)
  })

  it('keeps an incomplete completed-work tooltip below 100 at low precision', async () => {
    const tasks = patchTasks([], patchSchema.array().parse([{ id: 'check', title: 'Check', status: 'active', done: [1, 1] }]), 1, 10)
    const measure = measureAll(tasks, true).get(null)
    const mount = await mountComponent(Progress, {
      value: measure?.progress ?? 0, status: 'active', label: 'Review', decimals: 0, parts: measure?.parts, t,
    } as never)
    const bar = new Screen(mount.container).getByRole('progressbar')
    expect(bar.getAttribute('aria-valuenow')).toBe('99')
    expect(bar.getAttribute('aria-valuetext')).toContain('Completed work: 0 (99%)')
  })
})
