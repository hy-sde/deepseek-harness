// @vitest-environment jsdom
/** Saved task receipt rendering and navigation. */
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TaskCard } from '../src/client/TaskCard.ts'
import { en, dictionaries } from '../src/client/locales.ts'
import { taskReceiptSchema } from '../src/records.ts'
import { Screen } from './screen.ts'

afterEach(() => { document.body.replaceChildren() })

const receipt = taskReceiptSchema.parse({
  version: 1, tree: 'plan', title: 'Saved work', branch: 'Save and recover',
  at: Date.parse('2026-10-31T00:04:00+08:00'), previousAt: Date.parse('2026-10-30T23:58:00+08:00'),
  before: 0.435, after: 0.61, total: 2,
  tasks: [
    { id: 'save', title: 'Save changes', note: 'Changes survive reopening.', status: 'done', before: 0.8, after: 1 },
    { id: 'recover', title: 'Recover changes', note: 'Waiting for an older backup sample.', status: 'blocked', before: 0, after: 0 },
  ],
})
const { zh } = dictionaries
const openTask = vi.fn()

const source = <T>(value: T) => ({ getSnapshot: () => value, subscribe: () => () => {} })

function props(meta: unknown = { timeline: receipt }, language: 'en' | 'zh' = 'en') {
  const dict = language === 'zh' ? zh : en
  return {
    phase: 'result', block: { isError: false, meta, content: [{ type: 'text', text: '{"tree":"plan"}' }] },
    openTask,
    sources: { locale: source({ active: 'en' }), settings: source({ value: { progressDecimals: 2 } }) },
    t: (key: keyof typeof dict, params?: Record<string, unknown>) => Object.entries(params ?? {}).reduce(
      (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), dict[key],
    ),
  } as never
}

async function mount(value: unknown) {
  const mounted = await mountComponent(TaskCard, value as never)
  await settle()
  return { view: mounted, screen: new Screen(mounted.container) }
}

function expand(container: HTMLElement) {
  container.querySelector<HTMLElement>('[data-disclosure-row]')?.click()
}

describe('conversation task cards', () => {
  it('shows a whole-hour gap and an active task without an empty description reference', async () => {
    const updated = { ...receipt, previousAt: receipt.at - 7200000, tasks: receipt.tasks.map(task => ({ ...task, status: 'active', note: '' })) }
    const { view, screen } = await mount(props({ timeline: updated }))
    expand(view.container)
    await settle()
    expect(view.container.textContent).toContain('2 hour')
    expect(view.container.textContent).toContain('since')
    expect(view.container.querySelector('[aria-describedby]')).toBeNull()
    const inspect = vi.fn()
    view.setProps({ ...(props() as object), inspect, block: { ...(props() as { block: object }).block, meta: {} } } as never)
    await settle()
    screen.getByRole('button', { name: en.details }).click()
    await settle()
    expect(inspect).toHaveBeenCalledOnce()
    view.setProps({ ...(props() as object), phase: 'start', block: {} } as never)
    await settle()
    expect(view.container.querySelector('[data-disclosure-row]')?.getAttribute('role')).toBeNull()
  })

  it('uses fixed recorded progress, inline notes, parent context and elapsed time', async () => {
    const { view, screen } = await mount(props({ timeline: receipt }, 'zh'))
    expect(screen.queryByRole('region')).toBeNull()
    expand(view.container)
    await settle()
    expect(screen.getByRole('region', { name: 'Saved work' })).toBeTruthy()
    expect(screen.getByLabelText(`${zh.progress}: 43.50% → 61.00%`)).toBeTruthy()
    expect(view.container.textContent).toContain('Save and recover')
    expect(view.container.textContent).toContain('Changes survive reopening.')
    expect(view.container.textContent).toContain('Waiting for an older backup sample.')
    expect(view.container.textContent).toContain('距离上次更新任务树 6 分钟')
    expect(view.container.querySelector('time')?.getAttribute('datetime')).toBe(new Date(receipt.at).toISOString())
    expect(view.container.querySelector('.timeline-card-progress')?.textContent).toBe('43.50%61.00%')
  })

  it('opens the correct tree or task, and keeps a larger batch bounded', async () => {
    const { view, screen } = await mount(props({ timeline: { ...receipt, total: 20 } }))
    screen.getByRole('button', { name: en.openTaskTree }).click()
    await settle()
    expect(openTask).toHaveBeenLastCalledWith(receipt.tree)
    expand(view.container)
    await settle()
    screen.getByRole('button', { name: /Save changes · Done/ }).click()
    await settle()
    expect(openTask).toHaveBeenLastCalledWith(receipt.tree, 'save')
    screen.getByRole('button', { name: /18 more changes/ }).click()
    await settle()
    expect(openTask).toHaveBeenLastCalledWith(receipt.tree)
  })

  it('shows one value when a change is too small to alter the displayed progress', async () => {
    const { view, screen } = await mount(props({ timeline: { ...receipt, before: 0.00001, after: 0.00004 } }))
    expect(view.container.querySelector('.timeline-tool-summary')?.textContent).toBe('Saved work0.00%')
    expand(view.container)
    await settle()
    expect(screen.getByLabelText(`${en.progress}: 0.00%`)).toBeTruthy()
    expect(view.container.querySelector('.timeline-card-progress')?.textContent).toBe('0.00%')
    expect(screen.getByRole('button', { name: `Recover changes · ${en.blocked} · 0.00%` })).toBeTruthy()
    expect(screen.getByRole('button', { name: `Save changes · ${en.done} · 80.00% → 100.00%` })).toBeTruthy()
  })

  it.each([undefined, { timeline: null }, { timeline: { ...receipt, version: 99 } }, { timeline: { ...receipt, after: 7 } }])(
    'preserves generic details for old, unchanged or unsupported metadata %j',
    async (meta) => {
      const value = props() as { block: object }
      const { view, screen } = await mount({ ...(props() as object), block: { ...value.block, meta } })
      expand(view.container)
      await settle()
      expect(screen.queryByRole('region')).toBeNull()
      expect(view.container.textContent).toContain('{"tree":"plan"}')
    },
  )

  it('does not show a success receipt on a rejected call, or while arguments are still preparing', async () => {
    const value = props() as { block: object }
    const { view, screen } = await mount({ ...(props() as object), block: { ...value.block, isError: true } })
    expand(view.container)
    await settle()
    expect(screen.queryByRole('region')).toBeNull()
    expect(screen.queryByRole('button', { name: en.openTaskTree })).toBeNull()
    view.setProps({ ...(props() as object), phase: 'preparing', block: {} } as never)
    await settle()
    expect(screen.queryByRole('region')).toBeNull()
    expect(view.container.querySelector('[data-disclosure-row]')?.getAttribute('role')).toBeNull()
  })

  it('omits a missing or backward-clock interval', async () => {
    const { view } = await mount(props({ timeline: { ...receipt, previousAt: null } }))
    expand(view.container)
    await settle()
    expect(view.container.textContent).not.toMatch(/since the last task tree update/)
    view.setProps(props({ timeline: { ...receipt, previousAt: receipt.at + 1 } }))
    await settle()
    expect(view.container.textContent).not.toMatch(/since the last task tree update/)
  })
})
